'use strict';

/* Main-process reminder engine. Each reminder owns its own timer; replacing
 * the complete schedule is safe and cannot silently cancel unrelated events.
 */
function createReminderEngine(options = {}) {
  const timers = new Map();
  const scheduleTimer = options.setTimeout || setTimeout;
  const cancelTimer = options.clearTimeout || clearTimeout;
  const now = options.now || Date.now;
  const onFire = typeof options.onFire === 'function' ? options.onFire : () => {};
  const maxTimeoutMs = Math.max(1000, Number(options.maxTimeoutMs) || 2147483647);
  const maxItems = Math.max(1, Math.min(500, Number(options.maxItems) || 500));

  function normalize(item) {
    if (!item || typeof item !== 'object') return null;
    const tag = String(item.tag || '').trim().slice(0, 120);
    const title = String(item.title || 'KashKool').slice(0, 100);
    const body = String(item.body || '').slice(0, 400);
    const at = Number(item.at);
    if (!tag || !Number.isFinite(at) || at <= 0) return null;
    return { tag, title, body, at };
  }

  function same(a, b) {
    return a && b && a.tag === b.tag && a.title === b.title &&
      a.body === b.body && a.at === b.at;
  }

  function cancel(tag) {
    const existing = timers.get(tag);
    if (!existing) return;
    cancelTimer(existing.handle);
    timers.delete(tag);
  }

  function arm(item) {
    const delay = Math.max(0, Math.min(item.at - now(), maxTimeoutMs));
    const handle = scheduleTimer(() => {
      const current = timers.get(item.tag);
      if (!current || current.item !== item) return;
      if (item.at > now()) {
        arm(item);
        return;
      }
      timers.delete(item.tag);
      try { onFire(item); } catch (error) {}
    }, delay);
    timers.set(item.tag, { item, handle });
  }

  function replace(list) {
    const next = new Map();
    (Array.isArray(list) ? list : []).slice(0, maxItems).forEach(raw => {
      const item = normalize(raw);
      if (item) next.set(item.tag, item);
    });

    for (const [tag, existing] of timers) {
      const replacement = next.get(tag);
      if (!replacement || !same(existing.item, replacement)) cancel(tag);
    }
    for (const [tag, item] of next) {
      if (!timers.has(tag)) arm(item);
    }
    return { scheduled: timers.size };
  }

  function upsert(raw) {
    const item = normalize(raw);
    if (!item) return false;
    cancel(item.tag);
    arm(item);
    return true;
  }

  function clear() {
    for (const tag of Array.from(timers.keys())) cancel(tag);
    return 0;
  }

  return Object.freeze({
    replace,
    upsert,
    clear,
    size: () => timers.size
  });
}

module.exports = { createReminderEngine };
