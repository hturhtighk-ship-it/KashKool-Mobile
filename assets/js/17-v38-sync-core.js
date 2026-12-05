'use strict';

/*
 * Pure cloud-sync decisions shared by the browser engine and its tests.
 * A missing local value is not automatically a deletion: it is a deletion
 * only when this device has a newer persisted version stamp for that key.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolSyncCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isScopedKey(key, uid, snapshotPrefix, globalKeys) {
    if (typeof key !== 'string' || !key) return false;
    if (snapshotPrefix && key.indexOf(snapshotPrefix) === 0) return false;
    if (globalKeys && globalKeys[key]) return true;
    if (key.indexOf('kashkool.') !== 0) return false;
    return !!uid && key.slice(-(String(uid).length + 1)) === '.' + uid;
  }

  function compare(localValue, localStamp, remoteValue, remoteStamp) {
    var localVersion = Math.max(0, Number(localStamp) || 0);
    var remoteVersion = Math.max(0, Number(remoteStamp) || 0);
    var different = localValue !== remoteValue;
    var localWins = different && localVersion > 0 && localVersion > remoteVersion;

    return {
      localWins: localWins,
      localDeleted: localValue === null,
      remoteDeleted: remoteValue === null,
      localStamp: localVersion,
      remoteStamp: remoteVersion,
    };
  }

  function makeLocalWrite(key, value, remoteStamp, localStamp, now) {
    var clock = Number(now);
    if (!Number.isFinite(clock) || clock <= 0) clock = Date.now();
    var floor = Math.max(0, Number(remoteStamp) || 0, Number(localStamp) || 0);

    return {
      key: String(key),
      value: value === null ? null : String(value),
      deleted: value === null,
      updatedAt: Math.max(clock, floor + 1),
    };
  }

  return Object.freeze({
    isScopedKey: isScopedKey,
    compare: compare,
    makeLocalWrite: makeLocalWrite,
  });
});
