'use strict';

/*
 * KashKool — sync centre tests
 * ----------------------------
 * The sync centre only reads the state the cloud engine already
 * keeps. These tests pin the wording and the states, so a change in
 * the panel cannot quietly say "connected" while the app is offline.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const SyncCenter = require('../../assets/js/41-v78-sync-center.js');

const NOW = new Date(2026, 2, 10, 12, 0, 0).getTime();

test('a time that never happened reads as never', () => {
  assert.equal(SyncCenter.formatRelative(0, NOW, 'ar'), 'لم تحدث بعد');
  assert.equal(SyncCenter.formatRelative(0, NOW, 'en'), 'Never');
});

test('recent times are described in plain words', () => {
  assert.equal(SyncCenter.formatRelative(NOW - 20000, NOW, 'en'), 'Just now');
  assert.equal(SyncCenter.formatRelative(NOW - 5 * 60000, NOW, 'en'), '5 min ago');
  assert.equal(SyncCenter.formatRelative(NOW - 3 * 3600000, NOW, 'en'), '3 h ago');
  assert.equal(SyncCenter.formatRelative(NOW - 2 * 86400000, NOW, 'en'), '2 d ago');
  assert.equal(SyncCenter.formatRelative(NOW - 5 * 60000, NOW, 'ar'), 'منذ 5 دقيقة');
});

test('without an account the centre reports a local only state', () => {
  const info = SyncCenter.describeStatus({ signedIn: false }, NOW, 'ar');
  assert.equal(info.state, 'local');
  assert.equal(info.label, 'حساب محلي فقط');
  assert.equal(info.pending, 0);
  assert.equal(info.conflicts, 0);
});

test('a signed in account that is offline never reads as connected', () => {
  const info = SyncCenter.describeStatus(
    { signedIn: true, connected: true, online: false },
    NOW,
    'en',
  );
  assert.equal(info.state, 'offline');
  assert.equal(info.label, 'Offline');
});

test('the four useful states are told apart', () => {
  const connected = SyncCenter.describeStatus({ signedIn: true, connected: true }, NOW, 'en');
  assert.equal(connected.state, 'online');

  const syncing = SyncCenter.describeStatus(
    { signedIn: true, connected: true, syncing: true },
    NOW,
    'en',
  );
  assert.equal(syncing.state, 'syncing');

  const idle = SyncCenter.describeStatus({ signedIn: true, connected: false }, NOW, 'en');
  assert.equal(idle.state, 'idle');
});

test('the waiting writes and the conflicts are counted', () => {
  const info = SyncCenter.describeStatus(
    {
      signedIn: true,
      connected: true,
      pendingWrites: 7,
      conflicts: [{ id: 'c1' }, { id: 'c2' }],
      retries: 2,
      lastSyncAt: NOW - 120000,
      lastSyncError: 'offline',
      username: 'mahmoud',
    },
    NOW,
    'en',
  );
  assert.equal(info.pending, 7);
  assert.equal(info.conflicts, 2);
  assert.equal(info.retries, 2);
  assert.equal(info.lastSyncText, '2 min ago');
  assert.equal(info.error, 'offline');
  assert.equal(info.username, 'mahmoud');
});

test('a conflict says which side is newer', () => {
  const conflict = SyncCenter.describeConflict(
    { id: 'c1', key: 'kashkool.data.v1.uid', winner: 'remote', detectedAt: NOW - 60000 },
    'ar',
  );
  assert.equal(conflict.winnerText, 'نسخة السحابة أحدث');
  assert.equal(conflict.shortKey.length <= 43, true);

  const local = SyncCenter.describeConflict({ id: 'c2', key: 'kashkool.theme', winner: 'local' }, 'en');
  assert.equal(local.winnerText, 'This device is newer');
});
