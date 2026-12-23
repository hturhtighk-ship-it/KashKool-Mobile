'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const validator = require('../../assets/js/00-v1-backup-validation.js');

test('accepts a complete KashKool v3 backup envelope', () => {
  const result = validator.validate({
    version: 3,
    data: { subjects: [], entries: [], homework: [], links: [], notes: [], exams: [] },
    studySystems: [],
    prefs: {},
    pomo: {},
    studyStats: [],
    store: {},
    pomoSubject: '',
    flashcards: [],
    track: {},
    learningOS: { events: [] },
  });
  assert.equal(result.ok, true);
  assert.equal(result.version, 3);
});

test('accepts older partial backups without clearing collections they do not contain', () => {
  assert.equal(validator.validate({ data: { subjects: [] } }).ok, true);
});

test('rejects arrays where the backup envelope object is expected', () => {
  assert.equal(validator.validate([]).ok, false);
  assert.equal(validator.validate({ data: [] }).ok, false);
});

test('rejects backups that contain no recognized data collection', () => {
  assert.equal(validator.validate({ data: { unexpected: [] } }).reason, 'empty-data-envelope');
});

test('rejects a collection with the wrong type before importing anything', () => {
  assert.equal(
    validator.validate({ data: { subjects: [], homework: 'not-an-array' } }).reason,
    'invalid-collection-homework',
  );
});

test('rejects unknown future backup versions', () => {
  assert.equal(validator.validate({ version: 4, data: { subjects: [] } }).reason, 'unsupported-version');
});

test('rejects malformed optional sections', () => {
  assert.equal(validator.validate({ data: { subjects: [] }, flashcards: {} }).reason, 'invalid-flashcards');
  assert.equal(validator.validate({ data: { subjects: [] }, prefs: [] }).reason, 'invalid-prefs');
});

test('rejects non-string timer subject identifiers', () => {
  assert.equal(validator.validate({ data: { subjects: [] }, pomoSubject: 123 }).reason, 'invalid-pomo-subject');
});
