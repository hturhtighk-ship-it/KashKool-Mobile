'use strict';

/*
 * Validates KashKool backup files before any application state is changed.
 * This module intentionally checks the envelope and collection types rather
 * than trusting imported JSON as live application state.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolBackupValidator = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var COLLECTIONS = ['subjects', 'entries', 'homework', 'links', 'notes', 'exams'];
  var ARRAY_FIELDS = ['studySystems', 'studyStats', 'flashcards'];
  var OBJECT_FIELDS = ['prefs', 'pomo', 'store', 'track', 'learningOS'];

  function isRecord(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function validate(backup) {
    if (!isRecord(backup)) return { ok: false, reason: 'not-an-object' };
    if (backup.version !== undefined &&
        (!Number.isInteger(backup.version) || backup.version < 1 || backup.version > 3)) {
      return { ok: false, reason: 'unsupported-version' };
    }
    if (!isRecord(backup.data)) return { ok: false, reason: 'missing-data' };

    var foundCollection = false;
    for (var i = 0; i < COLLECTIONS.length; i++) {
      var key = COLLECTIONS[i];
      if (!hasOwn(backup.data, key)) continue;
      foundCollection = true;
      if (!Array.isArray(backup.data[key])) {
        return { ok: false, reason: 'invalid-collection-' + key };
      }
    }
    if (!foundCollection) return { ok: false, reason: 'empty-data-envelope' };

    for (var j = 0; j < ARRAY_FIELDS.length; j++) {
      var arrayField = ARRAY_FIELDS[j];
      if (hasOwn(backup, arrayField) && !Array.isArray(backup[arrayField])) {
        return { ok: false, reason: 'invalid-' + arrayField };
      }
    }

    for (var k = 0; k < OBJECT_FIELDS.length; k++) {
      var objectField = OBJECT_FIELDS[k];
      if (hasOwn(backup, objectField) && backup[objectField] !== null && !isRecord(backup[objectField])) {
        return { ok: false, reason: 'invalid-' + objectField };
      }
    }

    if (hasOwn(backup, 'pomoSubject') && typeof backup.pomoSubject !== 'string') {
      return { ok: false, reason: 'invalid-pomo-subject' };
    }

    return { ok: true, reason: '', version: backup.version || 1 };
  }

  return Object.freeze({ validate: validate });
});
