/* KashKool offline shell. Local timers continue in the desktop tray build. */
/* The cache identity carries a content stamp of the shell. The web build and
   the desktop server replace the placeholder below with a hash of index.html,
   the styles, the scripts, the manifest and this file, so every build that
   changes the shell installs a new worker, precaches the current shell and
   drops the old cache. The placeholder is only valid for an unbuilt tree. */
const CACHE_NAME = 'kashkool-shell-1.0.0-BUILDSTAMP';
const SHELL_FILES = [
  './',
  './index.html',
  './kashkool.webmanifest',
  './assets/css/kashkool.css',
  './assets/css/kashkool-v71.css',
  './assets/css/kashkool-v72.css',
  './assets/css/kashkool-v73.css',
  './assets/css/kashkool-v74.css',
  './assets/css/kashkool-v75.css',
  './assets/css/kashkool-v76.css',
  './assets/css/kashkool-v77.css',
  './assets/css/kashkool-v78.css',
  './assets/css/kashkool-advisor.css',
  './assets/css/kashkool-mind.css',
  './assets/css/kashkool-mind-v82.css',
  './assets/css/kashkool-mind-v83.css',
  './assets/css/kashkool-mind-v84.css',
  './assets/css/kashkool-mind-v85.css',
  './assets/css/kashkool-brain.css',
  './assets/css/kashkool-mind-v88.css',
  './assets/css/kashkool-v81-hardening.css',
  './assets/css/kashkool-v89-responsive.css',
  './assets/js/00-bootstrap.js',
  './assets/js/00-v1-backup-validation.js',
  './assets/js/01-app-core.js',
  './assets/js/02-motion-v2-js.js',
  './assets/js/03-motion-v3-js.js',
  './assets/js/04-motion-v4-js.js',
  './assets/js/05-goal-v5-js.js',
  './assets/js/06-visual-v6-js.js',
  './assets/js/07-visual-v7-js.js',
  './assets/js/08-visual-v8-js.js',
  './assets/js/09-visual-v9-js.js',
  './assets/js/10-v25-js.js',
  './assets/js/11-v27-js.js',
  './assets/js/12-theme-studio-js.js',
  './assets/js/13-v29-search-language.js',
  './assets/js/14-theme-motion-v33.js',
  './assets/js/15-v35-motion-studio-js.js',
  './assets/js/16-v36-structural-theme-controller.js',
  './assets/js/17-v37-complete.js',
  './assets/js/17-v38-sync-core.js',
  './assets/js/45-v81-sync-outbox.js',
  './assets/js/18-cloud-accounts-v1.js',
  './assets/js/19-v42-theme-interactions.js',
  './assets/js/20-v43-theme-motion-js.js',
  './assets/js/21-v44-focus-js.js',
  './assets/js/22-theme-secrets-js.js',
  './assets/js/23-learning-os-v50-js.js',
  './assets/js/24-frost-theme-v2-js.js',
  './assets/js/25-v53-frost-ember-cinematic-js.js',
  './assets/js/26-v55-fire-anime-overhaul-js.js',
  './assets/js/27-v56-anime-skybreaker-js.js',
  './assets/js/28-v61-emberfire-laheeb-js.js',
  './assets/js/29-v64-desktop-theme-motion-bridge.js',
  './assets/js/30-v65-secret-manga-js.js',
  './assets/js/31-v69-focus-multi-comments-js.js',
  './assets/js/32-v68-official-image-fallback.js',
  './assets/js/33-v71-cinematic-themes.js',
  './assets/js/34-v72-signature-press.js',
  './assets/js/35-v74-page-transitions.js',
  './assets/js/36-v75-signature-places.js',
  './assets/js/37-v76-motion-director.js',
  './assets/js/38-v77-onboarding.js',
  './assets/js/39-v78-focus-intelligence.js',
  './assets/js/40-v78-reminder-scheduler.js',
  './assets/js/41-v78-sync-center.js',
  './assets/js/42-v78-advisor.js',
  './assets/js/43-v79-brain.js',
  './assets/js/45-v86-cognitive-engine.js',
  './assets/js/44-v80-mind.js',
  './assets/js/46-v87-mind-experience.js',
  './assets/js/45-app-update.js',
  './assets/js/99-notifications.js',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => {
    /* Only the KashKool shell caches belong to this worker. Anything else in
       the browser stays untouched. */
    const stale = keys.filter(key => key.startsWith('kashkool-shell-') && key !== CACHE_NAME);
    return Promise.all(stale.map(key => caches.delete(key)))
      .then(() => self.clients.claim())
      /* A replaced shell means the open page still runs the older code. The
         page is told about it, but it decides when to reload. */
      .then(() => (stale.length ? announceUpdate() : null));
  }));
});

/* Tell every open page that a newer shell is waiting. The notice is only a
   message; the page never reloads because of it. */
function announceUpdate() {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(clients => {
      clients.forEach(client => {
        try {
          client.postMessage({ type: 'kashkool:update-ready' });
        } catch (postError) {}
      });
    });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        // Keep the response even when storage is full or the cache write fails.
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        } catch (cacheError) {}
      }
      return response;
    } catch (networkError) {
      const cached = await caches.match(request);
      if (cached) return cached;

      // Only document navigations may fall back to the application shell.
      // Returning index.html for a missing JS/CSS file causes confusing MIME
      // errors and can leave a half-loaded screen, so other misses are explicit.
      if (request.mode === 'navigate' || request.destination === 'document') {
        const shell = await caches.match('./index.html');
        if (shell) return shell;
      }

      return new Response('KashKool is offline. Connect to the internet and try again.', {
        status: 503,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store'
        }
      });
    }
  })());
});

/* A real push message can wake the app even when every tab is closed. The
   payload is optional, so a plain message still produces a useful notice. */
self.addEventListener('push', event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const title = String(payload.title || 'KashKool').slice(0, 100);
  const body = String(payload.body || '').slice(0, 400);
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: String(payload.tag || 'kashkool-push'),
      icon: './assets/icons/kashkool.png',
      badge: './assets/icons/kashkool.png',
      lang: payload.lang || 'ar',
      dir: payload.dir || 'rtl',
      data: { url: './' }
    })
  );
});

/* Opening a notification brings the app back to the front. */
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow(target);
    })
  );
});
