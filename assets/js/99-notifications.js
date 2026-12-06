/*
 * KashKool notifications
 * ----------------------
 * Handles system alerts for timer sessions, lessons, homework and exams.
 *
 * The previous engine asked "is anything due?" every 30 seconds, which kept
 * the page busy and still could not fire after the tab was closed. This
 * version asks the scheduler when the next reminder is due, sleeps until
 * that exact moment, and re-arms itself whenever the device wakes up.
 *
 * Delivery depends on the platform:
 *   - Electron: the reminder is scheduled inside the main process, so it
 *     fires even when the window is hidden in the tray.
 *   - Web / PWA: the service worker shows the notification, so it survives a
 *     hidden tab.
 *   - Plain browser: the Notification API is used while the page is open.
 *
 * Preferences are stored on this device because operating-system permission
 * is device-specific.
 */
(function () {
  'use strict';

  var ENABLED_KEY = 'kashkool.notifications.enabled.v1';
  var SEEN_KEY = 'kashkool.notifications.seen.v1';
  var SAFETY_POLL_MS = 5 * 60 * 1000;
  var MAX_SLEEP_MS = 6 * 60 * 60 * 1000;

  var $ = function (id) { return document.getElementById(id); };
  var language = function () {
    return document.documentElement.lang === 'en' ? 'en' : 'ar';
  };
  var isEnglish = function () { return language() === 'en'; };
  var say = function (ar, en) { return isEnglish() ? en : ar; };

  var wakeTimer = null;
  var desktopScheduledKeys = Object.create(null);

  function accountId() {
    try {
      return localStorage.getItem('kashkool.active.account.v1') || 'default';
    } catch (e) {
      return 'default';
    }
  }

  function preferenceKey() {
    return ENABLED_KEY + '.' + accountId();
  }

  function getEnabled() {
    try { return localStorage.getItem(preferenceKey()) === '1'; }
    catch (e) { return false; }
  }

  function setEnabled(value) {
    try { localStorage.setItem(preferenceKey(), value ? '1' : '0'); }
    catch (e) {}
    if (!value) clearDesktopReminders();
    syncControls();
  }

  function getSeen() {
    try {
      var value = JSON.parse(localStorage.getItem(SEEN_KEY + '.' + accountId()) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (e) {
      return [];
    }
  }

  function hasSeen(key) {
    return getSeen().indexOf(key) !== -1;
  }

  function markSeen(key) {
    try {
      var list = getSeen();
      list.push(key);
      localStorage.setItem(SEEN_KEY + '.' + accountId(), JSON.stringify(list.slice(-500)));
    } catch (e) {}
  }

  function scheduler() {
    return window.KashKoolReminderSchedule || null;
  }

  function showSystemNotification(title, body, tag) {
    if (!getEnabled()) return false;

    var payload = {
      title: String(title || 'KashKool'),
      body: String(body || ''),
      tag: String(tag || 'kashkool-notice')
    };

    // Electron keeps the app alive in the tray and shows notifications through Windows.
    if (window.kashkoolDesktop && typeof window.kashkoolDesktop.notify === 'function') {
      try {
        return Promise.resolve(window.kashkoolDesktop.notify(payload)).then(function (shown) {
          return shown !== false;
        }).catch(function () { return false; });
      } catch (e) {
        return false;
      }
    }

    // A service worker can show the notification while the tab is hidden.
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      try {
        return navigator.serviceWorker.ready
          .then(function (registration) {
            if (!registration || typeof registration.showNotification !== 'function') return false;
            return registration.showNotification(payload.title, {
              body: payload.body,
              tag: payload.tag,
              icon: './assets/icons/kashkool.png',
              badge: './assets/icons/kashkool.png',
              lang: isEnglish() ? 'en' : 'ar',
              dir: isEnglish() ? 'ltr' : 'rtl'
            });
          })
          .then(function () { return true; })
          .catch(function () { return showInPageNotification(payload); });
      } catch (e) {
        return showInPageNotification(payload);
      }
    }

    return showInPageNotification(payload);
  }

  function showInPageNotification(payload) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    try {
      var notification = new Notification(payload.title, {
        body: payload.body,
        tag: payload.tag,
        icon: './assets/icons/kashkool.png'
      });
      notification.onclick = function () { window.focus(); };
      return true;
    } catch (e) {
      return false;
    }
  }

  function sendOnce(key, title, body) {
    if (!getEnabled() || hasSeen(key) || desktopScheduledKeys[key]) return;
    var result = showSystemNotification(title, body, key);
    Promise.resolve(result).then(function (shown) {
      if (shown) markSeen(key);
    });
  }

  function getAppData() {
    try {
      var id = accountId();
      var raw = localStorage.getItem('kashkool.data.v1.' + id);
      if (!raw && id === 'default') raw = localStorage.getItem('kashkool.data.v1');
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function currentSchedule(now) {
    var plan = scheduler();
    if (!plan) return null;
    var data = getAppData();
    if (!data) return null;
    try {
      return plan.collectReminders(data, now, { language: language() });
    } catch (e) {
      return null;
    }
  }

  function clearDesktopReminders() {
    if (!window.kashkoolDesktop || typeof window.kashkoolDesktop.scheduleReminders !== 'function') return;
    desktopScheduledKeys = Object.create(null);
    try { window.kashkoolDesktop.scheduleReminders([]); } catch (e) {}
  }

  function scheduleDesktopReminders(now, result) {
    if (!window.kashkoolDesktop || typeof window.kashkoolDesktop.scheduleReminders !== 'function') return null;
    var nowAt = now.getTime();
    var list = [];
    var nextKeys = Object.create(null);
    var due = result && Array.isArray(result.due) ? result.due : [];
    var upcoming = result && Array.isArray(result.upcoming) ? result.upcoming : [];

    due.forEach(function (item) {
      if (!item || !item.key || hasSeen(item.key)) return;
      var tag = String(item.key);
      if (nextKeys[tag]) return;
      nextKeys[tag] = true;
      list.push({ tag: tag, title: item.title, body: item.body, at: nowAt });
    });
    upcoming.forEach(function (item) {
      if (!item || !item.key || hasSeen(item.key)) return;
      var tag = String(item.key);
      if (nextKeys[tag]) return;
      nextKeys[tag] = true;
      list.push({ tag: tag, title: item.title, body: item.body, at: Number(item.at) || nowAt });
    });

    desktopScheduledKeys = nextKeys;
    try {
      return Promise.resolve(window.kashkoolDesktop.scheduleReminders(list)).then(function (count) {
        return count !== false;
      });
    } catch (e) {
      desktopScheduledKeys = Object.create(null);
      return Promise.reject(e);
    }
  }

  /* The Electron main process owns every due and upcoming reminder. */
  function checkReminders() {
    if (!getEnabled()) {
      clearDesktopReminders();
      return;
    }
    var now = new Date();
    var result = currentSchedule(now);
    var desktopSchedule = scheduleDesktopReminders(now, result);

    if (result && result.due && result.due.length) {
      function fallbackDueNotifications() {
        desktopScheduledKeys = Object.create(null);
        result.due.forEach(function (reminder) {
          sendOnce(reminder.key, reminder.title, reminder.body);
        });
      }
      if (desktopSchedule) {
        desktopSchedule.then(function (scheduled) {
          if (!scheduled) fallbackDueNotifications();
        }).catch(fallbackDueNotifications);
      } else {
        result.due.forEach(function (reminder) {
          sendOnce(reminder.key, reminder.title, reminder.body);
        });
      }
    }
    scheduleNextWake(now, result);
  }

  function scheduleNextWake(now, result) {
    clearTimeout(wakeTimer);
    wakeTimer = null;
    if (!getEnabled()) return;

    var plan = scheduler();
    var next = plan && result ? plan.nextWakeUp(result, now.getTime()) : null;
    var delay = next ? Math.max(1000, Math.min(next - now.getTime(), MAX_SLEEP_MS)) : SAFETY_POLL_MS;

    wakeTimer = setTimeout(function () {
      wakeTimer = null;
      checkReminders();
    }, delay);

    /* Electron already owns every reminder in the full schedule above. */
  }

  /* The desktop build schedules the reminder inside the Electron main
     process, so the notification still fires when the window is in the tray
     and the renderer is not painting. */
  function scheduleDesktopReminder(next, nowAt, result) {
    if (!window.kashkoolDesktop || typeof window.kashkoolDesktop.scheduleReminder !== 'function') return;
    if (!next) return;
    var delay = next - nowAt;
    if (delay < 500 || delay > MAX_SLEEP_MS) return;

    var payload = { title: '', body: '', tag: 'kashkool-scheduled-reminder' };
    var upcoming = result && Array.isArray(result.upcoming) ? result.upcoming : [];
    for (var i = 0; i < upcoming.length; i++) {
      if (upcoming[i].at === next) {
        payload.title = upcoming[i].title;
        payload.body = upcoming[i].body;
        payload.tag = upcoming[i].key;
        break;
      }
    }
    if (!payload.title) {
      payload.title = say('تذكير الكشكول', 'KashKool reminder');
      payload.body = say('فيه موعد قادم في جدولك.', 'You have something coming up in your schedule.');
    }

    try {
      window.kashkoolDesktop.scheduleReminder(delay, payload);
    } catch (e) {}
  }

  function timerFinished(mode) {
    var title = mode === 'work'
      ? say('انتهت جلسة المذاكرة', 'Study session finished')
      : say('انتهت الاستراحة', 'Break finished');
    var body = mode === 'work'
      ? say('أحسنت. خذ استراحتك أو ابدأ الجولة التالية.', 'Nice work. Take a break or start the next round.')
      : say('وقت الرجوع للمذاكرة لما تكون جاهز.', 'It is time to get back to studying when you are ready.');
    showSystemNotification(title, body, 'pomodoro:' + Date.now());
  }

  function setStatus(message) {
    var status = $('notificationsStatus');
    if (status) status.textContent = message;
  }

  function syncLanguage() {
    var labels = {
      settingsNotificationsSection: ['الإشعارات', 'Notifications'],
      notificationsTitle: ['إشعارات الكشكول', 'KashKool notifications'],
      notificationsDesc: [
        'استقبل تنبيهًا عند انتهاء المؤقّت، وقبل مواعيد الدروس، وعند اقتراب تسليم الواجبات.',
        'Get alerts when a timer ends, before scheduled lessons, and when homework deadlines are near.'
      ],
      notificationsToggleLabel: ['تشغيل إشعارات النظام', 'Enable system notifications'],
      testNotificationBtn: ['إرسال إشعار تجريبي', 'Send a test notification']
    };
    Object.keys(labels).forEach(function (id) {
      var element = $(id);
      if (element) element.textContent = labels[id][isEnglish() ? 1 : 0];
    });
    syncControls();
  }

  function syncControls() {
    var toggle = $('notificationsToggle');
    if (toggle) toggle.checked = getEnabled();
    if (getEnabled()) {
      setStatus(say('الإشعارات مفعّلة على هذا الجهاز.', 'Notifications are enabled on this device.'));
      return;
    }
    if (!window.kashkoolDesktop && 'Notification' in window && Notification.permission === 'denied') {
      setStatus(say(
        'المتصفح منع الإشعارات. اسمح بها من إعدادات الموقع في المتصفح.',
        'Notifications are blocked by the browser. Allow them in this site’s browser settings.'
      ));
      return;
    }
    setStatus(say('الإشعارات متوقفة حاليًا.', 'Notifications are currently off.'));
  }

  async function enableNotifications() {
    if (window.kashkoolDesktop) {
      try {
        var supported = await window.kashkoolDesktop.notificationsSupported();
        if (!supported) {
          setEnabled(false);
          setStatus(say('إشعارات النظام غير مدعومة على هذا الجهاز.', 'System notifications are not supported on this device.'));
          return;
        }
        setEnabled(true);
        showSystemNotification(say('تم تفعيل الإشعارات', 'Notifications enabled'),
          say('سيظل الكشكول يعمل في الخلفية عند تصغير النافذة إلى شريط النظام.', 'KashKool will keep running when its window is hidden to the system tray.'),
          'notifications-enabled');
        checkReminders();
        return;
      } catch (e) {
        setStatus(say('تعذّر تفعيل الإشعارات. أعد المحاولة.', 'Could not enable notifications. Please try again.'));
        return;
      }
    }

    if (!('Notification' in window)) {
      setEnabled(false);
      setStatus(say('هذا المتصفح لا يدعم إشعارات النظام.', 'This browser does not support system notifications.'));
      return;
    }
    try {
      var permission = Notification.permission;
      if (permission !== 'granted') permission = await Notification.requestPermission();
      if (permission === 'granted') {
        setEnabled(true);
        showSystemNotification(say('تم تفعيل الإشعارات', 'Notifications enabled'),
          say('سيصلك تنبيه بالمواعيد المهمة.', 'You will receive reminders for important events.'),
          'notifications-enabled');
        checkReminders();
      } else {
        setEnabled(false);
        syncControls();
      }
    } catch (e) {
      setEnabled(false);
      setStatus(say('تعذّر طلب إذن الإشعارات.', 'Could not request notification permission.'));
    }
  }

  function bindControls() {
    var toggle = $('notificationsToggle');
    var test = $('testNotificationBtn');
    if (toggle) toggle.addEventListener('change', function () {
      if (toggle.checked) enableNotifications();
      else { setEnabled(false); clearDesktopReminders(); }
    });
    if (test) test.addEventListener('click', function () {
      if (!getEnabled()) {
        enableNotifications();
        return;
      }
      showSystemNotification(say('إشعار تجريبي', 'Test notification'),
        say('كده الإشعارات شغالة تمام.', 'Your system notifications are working.'),
        'notification-test:' + Date.now());
    });
  }

  if (window.kashkoolDesktop && typeof window.kashkoolDesktop.onReminderFired === 'function') {
    window.kashkoolDesktop.onReminderFired(function (tag) {
      if (!tag) return;
      markSeen(tag);
      delete desktopScheduledKeys[tag];
      checkReminders();
    });
  }

  window.KashKoolNotifications = {
    timerFinished: timerFinished,
    checkNow: checkReminders,
    scheduleNext: function () { checkReminders(); }
  };
  bindControls();
  syncLanguage();
  try {
    new MutationObserver(function (changes) {
      if (changes.some(function (change) { return change.attributeName === 'lang'; })) syncLanguage();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  } catch (e) {}

  checkReminders();
  /* A slow safety net in case the schedule could not be computed (for example
     when the schedule changed while the app was closed). */
  window.setInterval(checkReminders, SAFETY_POLL_MS);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkReminders(); });
  window.addEventListener('focus', checkReminders);
  window.addEventListener('online', checkReminders);
  window.addEventListener('storage', function (event) {
    if (event && event.key && event.key.indexOf('kashkool.data.v1') === 0) checkReminders();
  });
})();
