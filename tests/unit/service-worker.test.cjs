'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '..', '..', 'kashkool-sw.js'), 'utf8');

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
    keys: async () => (options.cacheNames || ['kashkool-shell-old', 'unrelated-cache', 'kashkool-shell-1.0.0']).slice(),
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
