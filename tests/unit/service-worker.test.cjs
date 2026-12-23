'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..');
const SOURCE = fs.readFileSync(path.join(root, 'kashkool-sw.js'), 'utf8');
const UPDATE_SOURCE = fs.readFileSync(path.join(root, 'assets', 'js', '45-app-update.js'), 'utf8');
const buildScript = require(path.join(root, 'scripts', 'collect-web-assets.cjs'));

/* The source worker is not stamped yet: the build and the desktop server give
   it a real identity. The tests read it from the source. */
const CURRENT_CACHE = (SOURCE.match(/const CACHE_NAME = '([^']+)'/) || [])[1] || 'kashkool-shell-1.0.0';

function createHarness(options = {}) {
  const listeners = Object.create(null);
  const memory = new Map();
  const calls = {
    precached: [],
    deleted: [],
    opened: [],
    notifications: [],
    skipWaiting: 0,
    claims: 0,
  };

  function cacheKey(request) {
    return typeof request === 'string' ? request : request.url;
  }

  const cache = {
    addAll: async files => { calls.precached = files.slice(); },
    put: async (request, response) => {
      if (options.cachePutFailure) throw new Error('cache storage is full');
      memory.set(cacheKey(request), response);
    },
    match: async request => memory.get(cacheKey(request)),
  };

  const caches = {
    open: async () => cache,
    match: async request => memory.get(cacheKey(request)),
    keys: async () => (options.cacheNames || ['kashkool-shell-old', 'unrelated-cache', CURRENT_CACHE]).slice(),
    delete: async name => { calls.deleted.push(name); return true; },
  };

  const self = {
    location: { origin: 'https://app.example' },
    registration: {
      showNotification: async (title, details) => {
        calls.notifications.push({ title, details });
      },
    },
    clients: {
      claim: async () => { calls.claims += 1; },
      matchAll: async () => options.clients || [],
      openWindow: async url => { calls.opened.push(url); },
    },
    skipWaiting: async () => { calls.skipWaiting += 1; },
    addEventListener: (name, handler) => { listeners[name] = handler; },
  };

  const networkFetch = options.fetch || (async () => new Response('network response', { status: 200 }));
  vm.runInNewContext(SOURCE, {
    self,
    caches,
    fetch: networkFetch,
    URL,
    Response,
    console,
  });

  return { listeners, memory, calls, caches, self };
}

function dispatchFetch(handler, request) {
  let responsePromise = null;
  handler({
    request,
    respondWith(promise) { responsePromise = Promise.resolve(promise); },
  });
  return responsePromise;
}

test('install precaches the page shell before taking control', async () => {
  const app = createHarness();
  let installation;
  app.listeners.install({ waitUntil(promise) { installation = Promise.resolve(promise); } });
  await installation;

  assert.ok(app.calls.precached.includes('./index.html'));
  assert.ok(app.calls.precached.includes('./assets/js/01-app-core.js'));
  assert.ok(app.calls.precached.includes('./assets/css/kashkool.css'));
  assert.ok(app.calls.precached.includes('./assets/css/kashkool-v81-hardening.css'));
  assert.ok(app.calls.precached.includes('./assets/js/45-v81-sync-outbox.js'));
  assert.equal(app.calls.skipWaiting, 1);
});

test('activation removes only old KashKool caches', async () => {
  const app = createHarness();
  let activation;
  app.listeners.activate({ waitUntil(promise) { activation = Promise.resolve(promise); } });
  await activation;

  assert.deepEqual(app.calls.deleted, ['kashkool-shell-old']);
  assert.equal(app.calls.claims, 1);
});

test('a successful same-origin response is returned and cached', async () => {
  const app = createHarness();
  const request = { url: 'https://app.example/assets/app.js', method: 'GET', mode: 'cors' };
  const response = await dispatchFetch(app.listeners.fetch, request);

  assert.equal(await response.text(), 'network response');
  assert.ok(app.memory.has(request.url));
});

test('a cache storage failure does not discard a successful network response', async () => {
  const app = createHarness({ cachePutFailure: true });
  const request = { url: 'https://app.example/assets/app.js', method: 'GET', mode: 'cors' };
  const response = await dispatchFetch(app.listeners.fetch, request);

  assert.equal(await response.text(), 'network response');
  assert.equal(response.status, 200);
  assert.equal(app.memory.has(request.url), false);
});

test('an offline request can use its exact cached response', async () => {
  const cachedResponse = new Response('cached script', { status: 200 });
  const app = createHarness({ fetch: async () => { throw new Error('offline'); } });
  app.memory.set('https://app.example/assets/app.js', cachedResponse);

  const response = await dispatchFetch(app.listeners.fetch, {
    url: 'https://app.example/assets/app.js', method: 'GET', mode: 'cors',
  });

  assert.equal(await response.text(), 'cached script');
  assert.equal(response.status, 200);
});

test('an offline navigation falls back to the cached app shell', async () => {
  const app = createHarness({ fetch: async () => { throw new Error('offline'); } });
  app.memory.set('./index.html', new Response('<main>KashKool</main>', { status: 200 }));

  const response = await dispatchFetch(app.listeners.fetch, {
    url: 'https://app.example/today', method: 'GET', mode: 'navigate', destination: 'document',
  });

  assert.match(await response.text(), /KashKool/);
  assert.equal(response.status, 200);
});

test('a missing offline script does not receive HTML with a success status', async () => {
  const app = createHarness({ fetch: async () => { throw new Error('offline'); } });

  const response = await dispatchFetch(app.listeners.fetch, {
    url: 'https://app.example/assets/missing.js', method: 'GET', mode: 'cors', destination: 'script',
  });

  assert.equal(response.status, 503);
  assert.match(response.headers.get('content-type'), /text\/plain/);
});

test('cross-origin requests and non-GET methods are left to the browser', () => {
  const app = createHarness();
  let responseWasHandled = false;

  app.listeners.fetch({
    request: { url: 'https://api.example/data', method: 'GET' },
    respondWith() { responseWasHandled = true; },
  });
  app.listeners.fetch({
    request: { url: 'https://app.example/write', method: 'POST' },
    respondWith() { responseWasHandled = true; },
  });

  assert.equal(responseWasHandled, false);
});

test('a push message is rendered as a bounded system notification', async () => {
  const app = createHarness();
  let delivery;
  app.listeners.push({
    data: { json: () => ({ title: 'Revision reminder', body: 'Start reviewing', tag: 'revision' }) },
    waitUntil(promise) { delivery = Promise.resolve(promise); },
  });
  await delivery;

  assert.equal(app.calls.notifications.length, 1);
  assert.equal(app.calls.notifications[0].title, 'Revision reminder');
  assert.equal(app.calls.notifications[0].details.body, 'Start reviewing');
});

test('clicking a notification focuses an existing app window', async () => {
  let focused = 0;
  const app = createHarness({ clients: [{ focus: async () => { focused += 1; } }] });
  let action;
  app.listeners.notificationclick({
    notification: { data: { url: './today' }, close() {} },
    waitUntil(promise) { action = Promise.resolve(promise); },
  });
  await action;

  assert.equal(focused, 1);
  assert.deepEqual(app.calls.opened, []);
});

/* --- the shell identity -------------------------------------------------- */

test('the source worker waits for the build stamp', () => {
  assert.match(CURRENT_CACHE, /^kashkool-shell-1\.0\.0-BUILDSTAMP$/);
});

test('the shell stamp is stable for one shell and changes with the content', () => {
  const entries = [
    { path: 'index.html', content: '<html lang="ar"></html>' },
    { path: 'assets/js/app.js', content: 'console.log(1);' },
  ];
  const stamp = buildScript.computeShellStamp(entries);

  assert.match(stamp, /^[0-9a-f]{8}$/);
  assert.equal(buildScript.computeShellStamp(entries.slice().reverse()), stamp);
  assert.notEqual(
    buildScript.computeShellStamp([{ path: 'index.html', content: '<html lang="ar"> </html>' }, entries[1]]),
    stamp
  );
  assert.notEqual(
    buildScript.computeShellStamp(entries.concat([{ path: 'assets/js/extra.js', content: '' }])),
    stamp
  );
});

test('the published worker carries a real content stamp', () => {
  const build = spawnSync(process.execPath, [path.join(root, 'scripts', 'collect-web-assets.cjs')], {
    encoding: 'utf8',
  });
  assert.equal(build.status, 0, build.stderr || build.stdout);

  const published = fs.readFileSync(path.join(root, 'web', 'kashkool-sw.js'), 'utf8');
  assert.doesNotMatch(published, /BUILDSTAMP/);
  assert.match(published, /const CACHE_NAME = 'kashkool-shell-1\.0\.0-[0-9a-f]{8}';/);
});

test('the desktop app stamps the worker with the same rule', () => {
  const desktop = loadDesktopMain();
  assert.ok(desktop, 'the desktop main process can be read without Electron');

  const entries = buildScript.shellStampEntries();
  assert.equal(desktop.computeShellStamp(entries), buildScript.computeShellStamp(entries));
  assert.deepEqual(
    desktop.shellStampEntries().map((entry) => entry.path),
    entries.map((entry) => entry.path)
  );
  assert.match(desktop.stampedServiceWorker(), /const CACHE_NAME = 'kashkool-shell-1\.0\.0-[0-9a-f]{8}';/);
});

test('a replaced shell tells the open pages that a new build is waiting', async () => {
  const posted = [];
  const app = createHarness({ clients: [{ postMessage(message) { posted.push(message); } }] });
  let activation;
  app.listeners.activate({ waitUntil(promise) { activation = Promise.resolve(promise); } });
  await activation;

  assert.equal(posted.length, 1);
  assert.equal(posted[0].type, 'kashkool:update-ready');
});

test('an old stamped shell cache is dropped as well', async () => {
  const app = createHarness({
    cacheNames: ['kashkool-shell-1.0.0-oldstamp', 'kashkool-shell-1.0.0', 'other-cache'],
  });
  let activation;
  app.listeners.activate({ waitUntil(promise) { activation = Promise.resolve(promise); } });
  await activation;

  assert.deepEqual(app.calls.deleted.slice().sort(), ['kashkool-shell-1.0.0', 'kashkool-shell-1.0.0-oldstamp']);
});

/* --- the update notice --------------------------------------------------- */

function loadDesktopMain() {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const stub = {
    app: {
      setAppUserModelId() {},
      on() {},
      quit() {},
      isPackaged: false,
      requestSingleInstanceLock: () => true,
      whenReady: () => new Promise(() => {}),
      setLoginItemSettings() {},
      getLoginItemSettings: () => ({ openAtLogin: false }),
    },
    BrowserWindow: function () {},
    Tray: function () {},
    Menu: { buildFromTemplate: () => ({}) },
    Notification: { isSupported: () => false },
    ipcMain: { handle() {}, on() {} },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }), createEmpty: () => ({}) },
    shell: { openExternal: () => Promise.resolve() },
    dialog: { showErrorBox() {} },
  };
  Module._load = function (request) {
    if (request === 'electron') return stub;
    return originalLoad.apply(this, arguments);
  };
  try {
    return require(path.join(root, 'desktop', 'main.cjs'));
  } finally {
    Module._load = originalLoad;
  }
}

/* A tiny page: the update notice only needs a body, a service worker and a
   way to tell whether the learner is busy right now. */
function createPageHarness(options = {}) {
  const created = [];
  const reloads = [];
  const intervals = [];
  const state = {
    dialogOpen: Boolean(options.dialogOpen),
    activeElement: options.activeElement || null,
  };

  function createElement(tag) {
    const element = {
      tagName: String(tag).toUpperCase(),
      children: [],
      style: {},
      attributes: {},
      handlers: Object.create(null),
      id: '',
      className: '',
      textContent: '',
      removed: false,
      appendChild(child) { this.children.push(child); child.parent = this; return child; },
      addEventListener(name, handler) {
        (this.handlers[name] = this.handlers[name] || []).push(handler);
      },
      setAttribute(name, value) { this.attributes[name] = value; },
      remove() {
        this.removed = true;
        if (this.parent) this.parent.children = this.parent.children.filter((item) => item !== this);
      },
      click() { (this.handlers.click || []).forEach((handler) => handler({ type: 'click' })); },
    };
    created.push(element);
    return element;
  }

  const body = createElement('body');
  const page = {
    readyState: 'complete',
    documentElement: { lang: options.lang || 'ar' },
    body,
    get activeElement() { return state.activeElement; },
    createElement,
    getElementById(id) {
      return created.find((element) => element.id === id && !element.removed) || null;
    },
    querySelector(selector) {
      return state.dialogOpen && selector === 'dialog[open]' ? { tagName: 'DIALOG' } : null;
    },
    addEventListener() {},
  };

  const serviceWorker = {
    controller: options.controller || null,
    handlers: Object.create(null),
    addEventListener(name, handler) {
      (this.handlers[name] = this.handlers[name] || []).push(handler);
    },
    ready: Promise.resolve({ update: async () => {} }),
  };

  vm.runInNewContext(UPDATE_SOURCE, {
    navigator: options.withoutServiceWorker ? {} : { serviceWorker },
    location: { protocol: options.protocol || 'https:', reload() { reloads.push(true); } },
    document: page,
    localStorage: { getItem: () => options.lang || 'ar' },
    setInterval(handler, delay) { intervals.push({ handler, delay }); return intervals.length; },
    clearInterval() {},
    setTimeout() { return 0; },
    clearTimeout() {},
    console,
  });

  function fire(name) {
    (serviceWorker.handlers[name] || []).forEach((handler) => {
      handler({ data: { type: 'kashkool:update-ready' } });
    });
  }

  function notice() {
    return page.getElementById('kashkool-update-notice');
  }

  function button(className) {
    const box = notice();
    if (!box) return null;
    return box.children.find((child) => child.className === className) || null;
  }

  return { page, serviceWorker, reloads, intervals, state, fire, notice, button };
}

test('a new worker shows a notice and never reloads the page', () => {
  const page = createPageHarness({ controller: { name: 'old worker' } });

  page.fire('controllerchange');

  assert.ok(page.notice(), 'the notice is shown');
  assert.equal(page.reloads.length, 0);
});

test('the first worker that takes over the page is not an update', () => {
  const page = createPageHarness({ controller: null });

  page.fire('controllerchange');

  assert.equal(page.notice(), null);
  assert.equal(page.reloads.length, 0);
});

test('the worker message shows the same notice', () => {
  const page = createPageHarness({ controller: { name: 'old worker' } });

  page.fire('message');

  assert.ok(page.notice());
  assert.equal(page.reloads.length, 0);
});

test('the page reloads only when the learner presses the button', () => {
  const page = createPageHarness({ controller: { name: 'old worker' } });
  page.fire('controllerchange');

  page.button('add').click();

  assert.equal(page.reloads.length, 1);
});

test('a reload waits while a dialog is open', () => {
  const page = createPageHarness({ controller: { name: 'old worker' }, dialogOpen: true });
  page.fire('controllerchange');

  page.button('add').click();
  assert.equal(page.reloads.length, 0, 'the page is not reloaded while a dialog is open');

  page.state.dialogOpen = false;
  const watcher = page.intervals[page.intervals.length - 1];
  assert.ok(watcher, 'the notice waits for a quiet moment');
  watcher.handler();

  assert.equal(page.reloads.length, 1);
});

test('a reload waits while a field is being typed in', () => {
  const field = { tagName: 'INPUT', isContentEditable: false };
  const page = createPageHarness({ controller: { name: 'old worker' }, activeElement: field });
  page.fire('controllerchange');

  page.button('add').click();
  assert.equal(page.reloads.length, 0, 'the page is not reloaded while the learner types');

  page.state.activeElement = null;
  page.intervals[page.intervals.length - 1].handler();

  assert.equal(page.reloads.length, 1);
});

test('the notice can be dismissed without reloading', () => {
  const page = createPageHarness({ controller: { name: 'old worker' } });
  page.fire('controllerchange');

  page.button('ghost').click();

  assert.equal(page.notice(), null);
  assert.equal(page.reloads.length, 0);
});

test('the update notice stays silent without a service worker', () => {
  const page = createPageHarness({ withoutServiceWorker: true });

  assert.equal(page.notice(), null);
  assert.equal(page.reloads.length, 0);
});

test('the update notice stays silent on a file page', () => {
  const page = createPageHarness({ protocol: 'file:', controller: { name: 'old worker' } });

  page.fire('controllerchange');

  assert.equal(page.notice(), null);
  assert.equal(page.reloads.length, 0);
});

