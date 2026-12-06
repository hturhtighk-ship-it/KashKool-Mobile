'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Outbox = require('../../assets/js/45-v81-sync-outbox.js');

const allowed = key => key.startsWith('kashkool.data.v1.user-a');

test('upsert keeps only the newest pending change for a key', () => {
  const first = Outbox.upsert([], {
    key: 'kashkool.data.v1.user-a', updatedAt: 10, deleted: false
  }, allowed);
  const second = Outbox.upsert(first, {
    key: 'kashkool.data.v1.user-a', updatedAt: 20, deleted: true
  }, allowed);
  assert.deepEqual(second, [{
    key: 'kashkool.data.v1.user-a', updatedAt: 20, deleted: true
  }]);
});

test('a deletion tombstone survives restart even though the value is absent locally', () => {
  const restored = Outbox.restore([{
    key: 'kashkool.data.v1.user-a', updatedAt: 25, deleted: true
  }], () => null, allowed);
  assert.deepEqual(restored.writes, [{
    key: 'kashkool.data.v1.user-a', value: null, deleted: true, updatedAt: 25
  }]);
  assert.deepEqual(restored.missingKeys, []);
});

test('a non-deleted pending write reads its payload from local storage', () => {
  const restored = Outbox.restore([{
    key: 'kashkool.data.v1.user-a', updatedAt: 30, deleted: false
  }], () => '{"subjects":[]}', allowed);
  assert.equal(restored.writes[0].value, '{"subjects":[]}');
  assert.equal(restored.writes[0].deleted, false);
});

test('a missing payload is reported rather than turned into an accidental deletion', () => {
  const restored = Outbox.restore([{
    key: 'kashkool.data.v1.user-a', updatedAt: 30, deleted: false
  }], () => null, allowed);
  assert.deepEqual(restored.writes, []);
  assert.deepEqual(restored.missingKeys, ['kashkool.data.v1.user-a']);
});

test('acknowledging an older batch does not erase a newer edit', () => {
  const queue = [{
    key: 'kashkool.data.v1.user-a', updatedAt: 42, deleted: false
  }];
  const remaining = Outbox.acknowledge(queue, [{
    key: 'kashkool.data.v1.user-a', updatedAt: 41, deleted: false
  }], allowed);
  assert.deepEqual(remaining, queue);
});

test('acknowledging the exact write removes it', () => {
  const queue = [{
    key: 'kashkool.data.v1.user-a', updatedAt: 42, deleted: true
  }];
  assert.deepEqual(Outbox.acknowledge(queue, queue, allowed), []);
});

test('records outside the active account scope are discarded', () => {
  assert.deepEqual(Outbox.normalize([
    { key: 'kashkool.data.v1.user-b', updatedAt: 10, deleted: false },
    { key: 'kashkool.data.v1.user-a', updatedAt: 0, deleted: false },
    { key: 'kashkool.data.v1.user-a', updatedAt: 11, deleted: false }
  ], allowed), [{
    key: 'kashkool.data.v1.user-a', updatedAt: 11, deleted: false
  }]);
});
