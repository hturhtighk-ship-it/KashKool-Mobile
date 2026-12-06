/* Durable outbox metadata for KashKool cloud sync.
 * Payloads stay in localStorage; this queue only records which local keys
 * still need to be uploaded, including deletion tombstones.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolSyncOutbox = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function normalize(entries, isAllowed) {
    var latest = Object.create(null);
    (Array.isArray(entries) ? entries : []).forEach(function (entry) {
      if (!entry || typeof entry.key !== 'string' || !entry.key ||
          (typeof isAllowed === 'function' && !isAllowed(entry.key))) return;
      var stamp = Number(entry.updatedAt);
      if (!Number.isFinite(stamp) || stamp <= 0 || typeof entry.deleted !== 'boolean') return;
      var previous = latest[entry.key];
      if (!previous || stamp >= previous.updatedAt) {
        latest[entry.key] = { key: entry.key, updatedAt: stamp, deleted: entry.deleted };
      }
    });
    return Object.keys(latest).map(function (key) { return latest[key]; });
  }

  function upsert(entries, item, isAllowed) {
    if (!item || typeof item.key !== 'string') return normalize(entries, isAllowed);
    var next = normalize(entries, isAllowed).filter(function (entry) {
      return entry.key !== item.key;
    });
    next.push(item);
    return normalize(next, isAllowed);
  }

  function restore(entries, readLocalValue, isAllowed) {
    var normalized = normalize(entries, isAllowed);
    var writes = [];
    var missingKeys = [];
    normalized.forEach(function (entry) {
      if (entry.deleted) {
        writes.push({ key: entry.key, value: null, deleted: true, updatedAt: entry.updatedAt });
        return;
      }
      var value = null;
      try {
        value = typeof readLocalValue === 'function' ? readLocalValue(entry.key) : null;
      } catch (error) {}
      if (value === null || value === undefined) {
        missingKeys.push(entry.key);
        return;
      }
      writes.push({
        key: entry.key,
        value: String(value),
        deleted: false,
        updatedAt: entry.updatedAt
      });
    });
    return { writes: writes, missingKeys: missingKeys, entries: normalized };
  }

  function acknowledge(entries, sentBatch, isAllowed) {
    var sent = Object.create(null);
    (Array.isArray(sentBatch) ? sentBatch : []).forEach(function (item) {
      if (!item || typeof item.key !== 'string') return;
      sent[item.key] = {
        updatedAt: Number(item.updatedAt) || 0,
        deleted: !!item.deleted
      };
    });
    return normalize(entries, isAllowed).filter(function (entry) {
      var ack = sent[entry.key];
      return !ack || ack.updatedAt !== entry.updatedAt || ack.deleted !== entry.deleted;
    });
  }

  return Object.freeze({
    normalize: normalize,
    upsert: upsert,
    restore: restore,
    acknowledge: acknowledge
  });
});
