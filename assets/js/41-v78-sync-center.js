/* ==============================================================
   JS 41/v78 · Cloud sync centre
   --------------------------------------------------------------
   One place that answers the questions the account dialog used to
   leave scattered: when did the last sync happen, is the app
   online, how many writes are still waiting, and which conflicts
   need a decision.

   The status helpers are pure so the same wording can be checked
   by the test suite.
   ============================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolSyncCenter = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isEnglish(lang) {
    return lang === 'en';
  }

  function formatRelative(timestamp, now, lang) {
    var en = isEnglish(lang);
    var ts = Number(timestamp) || 0;
    if (!ts) return en ? 'Never' : 'لم تحدث بعد';
    var diff = Math.max(0, (Number(now) || Date.now()) - ts);
    var minutes = Math.floor(diff / 60000);
    if (minutes < 1) return en ? 'Just now' : 'الآن';
    if (minutes < 60) return en ? minutes + ' min ago' : 'منذ ' + minutes + ' دقيقة';
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return en ? hours + ' h ago' : 'منذ ' + hours + ' ساعة';
    var days = Math.floor(hours / 24);
    return en ? days + ' d ago' : 'منذ ' + days + ' يوم';
  }

  function describeStatus(status, now, lang) {
    var en = isEnglish(lang);
    status = status || {};
    var signedIn = !!status.signedIn;
    var online = status.online !== false;
    var connected = !!status.connected;
    var syncing = !!status.syncing;
    var conflicts = Array.isArray(status.conflicts) ? status.conflicts : [];

    var state = 'local';
    var label = en ? 'Local account only' : 'حساب محلي فقط';
    if (signedIn && !online) {
      state = 'offline';
      label = en ? 'Offline' : 'غير متصل';
    } else if (signedIn && syncing) {
      state = 'syncing';
      label = en ? 'Syncing…' : 'جاري المزامنة…';
    } else if (signedIn && connected) {
      state = 'online';
      label = en ? 'Connected' : 'متصل';
    } else if (signedIn) {
      state = 'idle';
      label = en ? 'Ready' : 'جاهز';
    }

    return {
      state: state,
      label: label,
      signedIn: signedIn,
      online: online,
      pending: Number(status.pendingWrites) || 0,
      conflicts: conflicts.length,
      retries: Number(status.retries) || 0,
      lastSyncAt: Number(status.lastSyncAt) || 0,
      lastSyncText: formatRelative(status.lastSyncAt, now, lang),
      error: String(status.lastSyncError || ''),
      username: String(status.username || ''),
    };
  }

  function describeConflict(conflict, lang) {
    var en = isEnglish(lang);
    conflict = conflict || {};
    var key = String(conflict.key || '');
    var shortKey = key.length > 42 ? key.slice(0, 42) + '…' : key;
    return {
      id: String(conflict.id || ''),
      key: key,
      shortKey: shortKey,
      winner: conflict.winner === 'remote' ? 'remote' : 'local',
      winnerText:
        conflict.winner === 'remote'
          ? en
            ? 'Cloud copy is newer'
            : 'نسخة السحابة أحدث'
          : en
            ? 'This device is newer'
            : 'النسخة على الجهاز أحدث',
      detectedAt: Number(conflict.detectedAt) || 0,
      detectedText: formatRelative(conflict.detectedAt, Date.now(), lang),
    };
  }

  /* ---- browser side ---------------------------------------------------- */

  var $ = function (id) {
    return document.getElementById(id);
  };

  function status() {
    if (window.KashKoolCloudStatus && typeof window.KashKoolCloudStatus.getStatus === 'function') {
      try {
        return window.KashKoolCloudStatus.getStatus() || {};
      } catch (e) {
        return {};
      }
    }
    return {};
  }

  function snapshotCount() {
    try {
      var account = localStorage.getItem('kashkool.active.account.v1') || 'default';
      var list = JSON.parse(localStorage.getItem('kashkool.autosnapshots.v1.' + account) || '[]');
      return Array.isArray(list) ? list.length : 0;
    } catch (e) {
      return 0;
    }
  }

  function language() {
    return document.documentElement.lang === 'en' ? 'en' : 'ar';
  }

  function renderCell(id, value, note) {
    var cell = $(id);
    if (!cell) return;
    var valueEl = cell.querySelector('[data-sync-value]');
    var noteEl = cell.querySelector('[data-sync-note]');
    if (valueEl) valueEl.textContent = value;
    if (noteEl) noteEl.textContent = note || '';
  }

  function render() {
    var lang = language();
    var en = lang === 'en';
    var info = describeStatus(status(), Date.now(), lang);

    renderCell(
      'kkSyncLast',
      info.lastSyncAt ? info.lastSyncText : en ? 'Never' : 'لم تحدث بعد',
      info.lastSyncAt
        ? new Date(info.lastSyncAt).toLocaleString(lang === 'en' ? 'en-US' : 'ar-EG')
        : en
          ? 'No cloud write yet'
          : 'لم يتم رفع أي بيانات بعد',
    );

    renderCell('kkSyncConnection', info.label, info.username ? info.username : en ? 'Local data only' : 'بيانات محلية فقط');

    renderCell(
      'kkSyncPending',
      String(info.pending),
      info.pending
        ? en
          ? 'Waiting to be uploaded'
          : 'في انتظار الرفع'
        : en
          ? 'Everything is uploaded'
          : 'كل البيانات مرفوعة',
    );

    renderCell(
      'kkSyncConflicts',
      String(info.conflicts),
      info.conflicts
        ? en
          ? 'Need your decision'
          : 'محتاجة قرار منك'
        : en
          ? 'No conflicts'
          : 'لا يوجد تعارض',
    );

    var note = $('kkSyncNote');
    if (note) {
      var parts = [];
      parts.push(en ? 'Local snapshots: ' + snapshotCount() : 'النسخ المحلية: ' + snapshotCount());
      if (info.retries) parts.push(en ? 'Retries: ' + info.retries : 'إعادات المحاولة: ' + info.retries);
      if (info.error) parts.push(en ? 'Last error: ' + info.error : 'آخر خطأ: ' + info.error);
      note.textContent = parts.join(' · ');
    }

    renderConflicts(info);
  }

  function renderConflicts(info) {
    var host = $('kkSyncConflictList');
    if (!host) return;
    var conflicts = Array.isArray(status().conflicts) ? status().conflicts : [];
    var lang = language();
    var en = lang === 'en';

    if (!conflicts.length) {
      host.innerHTML = '<p class="kk-sync-empty">' + (en ? 'No conflicts to resolve.' : 'لا يوجد تعارضات تحتاج حلًا.') + '</p>';
      return;
    }

    host.innerHTML = conflicts
      .map(function (conflict) {
        var view = describeConflict(conflict, lang);
        return (
          '<div class="kk-sync-conflict" data-conflict-id="' +
          escapeAttr(view.id) +
          '"><div class="kk-sync-conflict__text"><b>' +
          escapeHtml(view.shortKey) +
          '</b><span>' +
          escapeHtml(view.winnerText) +
          ' · ' +
          escapeHtml(view.detectedText) +
          '</span></div><div class="kk-sync-conflict__actions">' +
          '<button type="button" class="ghost" data-conflict-choice="local">' +
          (en ? 'Keep this device' : 'احتفظ بنسخة الجهاز') +
          '</button>' +
          '<button type="button" class="primary" data-conflict-choice="remote">' +
          (en ? 'Keep the cloud' : 'احتفظ بنسخة السحابة') +
          '</button>' +
          '</div></div>'
        );
      })
      .join('');
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/'/g, '&#39;');
  }

  function bind() {
    var now = $('kkSyncNow');
    if (now) {
      now.addEventListener('click', function () {
        now.disabled = true;
        try {
          if (window.KashKoolCloudStatus && typeof window.KashKoolCloudStatus.syncNow === 'function') {
            window.KashKoolCloudStatus.syncNow();
          }
        } finally {
          window.setTimeout(function () {
            now.disabled = false;
            render();
          }, 900);
        }
      });
    }

    var refresh = $('kkSyncRefresh');
    if (refresh) refresh.addEventListener('click', render);

    var host = $('kkSyncConflictList');
    if (host) {
      host.addEventListener('click', function (event) {
        var button = event.target.closest ? event.target.closest('[data-conflict-choice]') : null;
        if (!button) return;
        var row = button.closest('[data-conflict-id]');
        if (!row) return;
        var id = row.getAttribute('data-conflict-id');
        var choice = button.getAttribute('data-conflict-choice');
        if (
          window.KashKoolCloudStatus &&
          typeof window.KashKoolCloudStatus.resolveConflict === 'function'
        ) {
          window.KashKoolCloudStatus.resolveConflict(id, choice);
        }
        render();
      });
    }

    /* The settings screen is a view, not a dialog, so it is refreshed when it
       becomes visible instead of on a timer that would run in the background. */
    var view = $('view-settings');
    if (view && typeof MutationObserver === 'function') {
      new MutationObserver(function () {
        if (!view.hidden) {
          render();
          window.setTimeout(render, 1200);
        }
      }).observe(view, { attributes: true, attributeFilter: ['hidden'] });
    }

    try {
      new MutationObserver(function (changes) {
        if (changes.some(function (change) { return change.attributeName === 'lang'; })) render();
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    } catch (e) {}
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bind);
    } else {
      bind();
    }
    document.addEventListener('kashkool:sync-state', render);
    document.addEventListener('kashkool:lang', render);
  }

  return {
    formatRelative: formatRelative,
    describeStatus: describeStatus,
    describeConflict: describeConflict,
    render: render,
    bind: bind,
  };
});
