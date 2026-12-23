'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function cleanText(value, fallback, limit) {
  return String(value == null ? fallback : value).slice(0, limit);
}

contextBridge.exposeInMainWorld('kashkoolDesktop', Object.freeze({
  isDesktop: true,

  notify(message) {
    const safeMessage = {
      title: cleanText(message && message.title, 'KashKool', 100),
      body: cleanText(message && message.body, '', 400),
      tag: cleanText(message && message.tag, 'kashkool-notice', 120)
    };
    return ipcRenderer.invoke('kashkool:notification', safeMessage);
  },

  notificationsSupported() {
    return ipcRenderer.invoke('kashkool:notifications-supported');
  },

  /* Hands the reminder to the main process so the notification is owned by
     the application, not by the page timer. */
  scheduleReminder(delayMs, message) {
    const delay = Math.max(500, Math.min(Number(delayMs) || 0, 6 * 60 * 60 * 1000));
    const safeMessage = {
      title: cleanText(message && message.title, 'KashKool', 100),
      body: cleanText(message && message.body, '', 400),
      tag: cleanText(message && message.tag, 'kashkool-reminder', 120)
    };
    return ipcRenderer.invoke('kashkool:schedule-reminder', delay, safeMessage);
  },

  scheduleReminders(reminders) {
    const safeList = (Array.isArray(reminders) ? reminders : []).slice(0, 500).map(item => ({
      title: cleanText(item && item.title, 'KashKool', 100),
      body: cleanText(item && item.body, '', 400),
      tag: cleanText(item && item.tag, '', 120),
      at: Number(item && item.at)
    }));
    return ipcRenderer.invoke('kashkool:schedule-reminders', safeList);
  },

  onReminderFired(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, tag) => callback(cleanText(tag, '', 120));
    ipcRenderer.on('kashkool:reminder-fired', listener);
    return () => ipcRenderer.removeListener('kashkool:reminder-fired', listener);
  },

  getStartupEnabled() {
    return ipcRenderer.invoke('kashkool:get-startup');
  },

  setStartupEnabled(enabled) {
    return ipcRenderer.invoke('kashkool:set-startup', Boolean(enabled));
  },

  showWindow() {
    ipcRenderer.send('kashkool:show');
  }
}));
