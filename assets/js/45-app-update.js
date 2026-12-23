'use strict';

/*
 * KashKool update notice.
 * -----------------------
 * A new build replaces the offline shell, so the browser installs a new
 * service worker and precaches the current files. The open page keeps running
 * the code it started with, so it needs a reload to see the new build.
 *
 * A reload nobody asked for can destroy a half written homework, an open
 * dialog or a running timer. This module therefore never reloads on its own.
 * It shows a small notice and reloads only when the learner presses the
 * button, and only when the page is quiet enough to reload.
 */

(function () {
  var UPDATE_SIGNAL = 'kashkool:update-ready';
  var NOTICE_ID = 'kashkool-update-notice';
  var CHECK_EVERY_MS = 30 * 60 * 1000;
  var RELOAD_WATCH_MS = 1200;
  var reloadWanted = false;
  var watchTimer = null;

  /* Service workers do not exist on file:// pages and some embedded browsers
     do not have them at all. The notice is simply absent there. */
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;

  /* The first installation replaces the controller as well. That is not an
     update: the page is already running the current build. */
  var hadController = !!navigator.serviceWorker.controller;

  function language() {
    try {
      if (localStorage.getItem('kashkool.lang') === 'en') return 'en';
    } catch (e) {}
    return document.documentElement.lang === 'en' ? 'en' : 'ar';
  }

  function text(arabic, english) {
    return language() === 'en' ? english : arabic;
  }

  /* The same rule the cloud sync uses before it reloads: an open dialog or a
     field that is being typed in means the learner is busy right now. */
  function busyNow() {
    try {
      if (document.querySelector('dialog[open]')) return true;
    } catch (e) {}
    var active = document.activeElement;
    if (!active) return false;
    if (/^(?:INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return true;
    return !!active.isContentEditable;
  }

  function showNotice() {
    try {
      if (document.getElementById(NOTICE_ID)) return;
      if (!document.body) return;

      var box = document.createElement('div');
      box.id = NOTICE_ID;
      box.className = 'notice';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      /* The notice floats above the app and never blocks it. */
      box.style.position = 'fixed';
      box.style.insetBlockEnd = '18px';
      box.style.insetInlineStart = '18px';
      box.style.zIndex = '9500';
      box.style.maxWidth = 'min(420px, calc(100vw - 36px))';
      box.style.boxShadow = '0 12px 28px -18px rgba(10, 14, 24, 0.75)';

      var message = document.createElement('span');
      message.textContent = text(
        'وصل نسخة جديدة من كشكول. حدّث الصفحة عندما تنتهي من شغلك.',
        'A new version of KashKool is ready. Reload the page when you are done.'
      );
      box.appendChild(message);

      var reload = document.createElement('button');
      reload.type = 'button';
      reload.className = 'add';
      reload.textContent = text('تحديث', 'Reload');
      reload.addEventListener('click', requestReload);
      box.appendChild(reload);

      var close = document.createElement('button');
      close.type = 'button';
      close.className = 'ghost';
      close.textContent = '✕';
      close.setAttribute('aria-label', text('إغلاق', 'Close'));
      close.addEventListener('click', dismissNotice);
      box.appendChild(close);

      document.body.appendChild(box);
    } catch (e) {}
  }

  function dismissNotice() {
    reloadWanted = false;
    stopWatching();
    try {
      var box = document.getElementById(NOTICE_ID);
      if (box) box.remove();
    } catch (e) {}
  }

  function requestReload() {
    reloadWanted = true;
    tryReload();
  }

  /* The reload happens only because the learner asked for it. If a dialog is
     open or a field is being typed in, the notice waits and tries again. */
  function tryReload() {
    if (!reloadWanted) return;
    if (busyNow()) {
      watchBusy();
      return;
    }
    reloadWanted = false;
    stopWatching();
    location.reload();
  }

  function watchBusy() {
    if (watchTimer) return;
    watchTimer = setInterval(tryReload, RELOAD_WATCH_MS);
  }

  function stopWatching() {
    if (!watchTimer) return;
    clearInterval(watchTimer);
    watchTimer = null;
  }

  function onControllerChange() {
    if (!hadController) {
      /* The worker only took over the page for the first time. */
      hadController = true;
      return;
    }
    showNotice();
  }

  function onMessage(event) {
    if (!event || !event.data || event.data.type !== UPDATE_SIGNAL) return;
    showNotice();
  }

  /* A desktop window can stay open for days and the browser only looks for a
     new worker on a navigation. Asking for a check is harmless: it never
     reloads anything by itself. */
  function checkForUpdate(registration) {
    try {
      if (!registration || typeof registration.update !== 'function') return;
      var result = registration.update();
      if (result && typeof result.catch === 'function') result.catch(function () {});
    } catch (e) {}
  }

  function watchForUpdates() {
    try {
      navigator.serviceWorker.ready.then(function (registration) {
        if (!registration) return;
        checkForUpdate(registration);
        setInterval(function () {
          checkForUpdate(registration);
        }, CHECK_EVERY_MS);
      }).catch(function () {});
    } catch (e) {}
  }

  function start() {
    try {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
      navigator.serviceWorker.addEventListener('message', onMessage);
      watchForUpdates();
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
