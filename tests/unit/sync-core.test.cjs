'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sync = require('../../assets/js/17-v38-sync-core.js');

const globals = {
  'kashkool.theme': true,
  'kashkool-custom-theme': true,
};

test('account records are scoped to their owner', () => {
  assert.equal(sync.isScopedKey('kashkool.data.v1.user-a', 'user-a', 'kashkool.autosnapshots.v1.', globals), true);
  assert.equal(sync.isScopedKey('kashkool.data.v1.user-b', 'user-a', 'kashkool.autosnapshots.v1.', globals), false);
  assert.equal(sync.isScopedKey('unrelated.data.user-a', 'user-a', 'kashkool.autosnapshots.v1.', globals), false);
});

test('global settings sync even when their key uses the legacy hyphen prefix', () => {
  assert.equal(sync.isScopedKey('kashkool-custom-theme', 'user-a', 'kashkool.autosnapshots.v1.', globals), true);
  assert.equal(sync.isScopedKey('kashkool.theme', 'user-a', 'kashkool.autosnapshots.v1.', globals), true);
});

test('local autosnapshots never enter the cloud sync scope', () => {
  assert.equal(sync.isScopedKey('kashkool.autosnapshots.v1.user-a', 'user-a', 'kashkool.autosnapshots.v1.', globals), false);
});

test('a newer local deletion wins over an older cloud record', () => {
  const decision = sync.compare(null, 200, 'old content', 100);
  assert.equal(decision.localWins, true);
  assert.equal(decision.localDeleted, true);
  assert.equal(decision.remoteDeleted, false);
});

test('a newer remote record wins over an older local deletion', () => {
  const decision = sync.compare(null, 100, 'new content', 200);
  assert.equal(decision.localWins, false);
});

test('a local deletion without a persisted version is not treated as intentional', () => {
  const decision = sync.compare(null, 0, 'cloud content', 200);
  assert.equal(decision.localWins, false);
});

test('matching local and cloud values do not create a conflict', () => {
  const decision = sync.compare('same', 200, 'same', 100);
  assert.equal(decision.localWins, false);
});

test('local updates are stamped later than both versions', () => {
  const update = sync.makeLocalWrite('kashkool.data.v1.user-a', 'new', 200, 250, 300);
  assert.deepEqual(update, {
    key: 'kashkool.data.v1.user-a',
    value: 'new',
    deleted: false,
    updatedAt: 300,
  });
});

test('a local deletion becomes a cloud tombstone rather than an empty record', () => {
  const deletion = sync.makeLocalWrite('kashkool.data.v1.user-a', null, 200, 250, 300);
  assert.deepEqual(deletion, {
    key: 'kashkool.data.v1.user-a',
    value: null,
    deleted: true,
    updatedAt: 300,
  });
});
