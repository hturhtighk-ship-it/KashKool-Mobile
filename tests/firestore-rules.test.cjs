'use strict';

/*
 * KashKool — Firestore rules tests
 * ---------------------------------
 * These tests run against the Firestore emulator, which needs Java.
 * On a developer machine:
 *
 *   npx firebase emulators:exec --only firestore "node --test tests/firestore-rules.test.cjs"
 *
 * In continuous integration the same command runs automatically.
 *
 * The rules are the wall between two accounts. Every case below says what
 * a signed in user may and may not touch.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let rulesUnitTesting = null;
try {
  rulesUnitTesting = require('@firebase/rules-unit-testing');
} catch (e) {
  rulesUnitTesting = null;
}

const RULES = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
const PROJECT_ID = 'kashkool-rules-test';

function manifest(overrides) {
  return Object.assign(
    {
      key: 'kashkool.data.v1.user-a',
      value: 'hello',
      deleted: false,
      updatedAt: 1700000000000,
      deviceId: 'device-a',
      chunked: false,
      chunkCount: 0,
      chunkVersion: '',
    },
    overrides || {},
  );
}

if (!rulesUnitTesting) {
  test('the rules test needs @firebase/rules-unit-testing', () => {
    assert.fail(
      'Install the test dependencies first: npm install --no-save @firebase/rules-unit-testing firebase-tools',
    );
  });
} else {
  const { initializeTestEnvironment, assertFails, assertSucceeds } = rulesUnitTesting;

  let testEnv = null;

  test.before(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: RULES,
        host: '127.0.0.1',
        port: 8080,
      },
    });
  });

  test.after(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  /* The signed in user and the owner of the path are two different
     things. The first argument is who is making the request, the second
     is whose collection is being touched — when they differ, the rules
     have to refuse. */
  function records(uid, ownerId) {
    return testEnv
      .authenticatedContext(uid)
      .firestore()
      .collection('kashkoolUsers')
      .doc(ownerId || uid)
      .collection('records');
  }

  test('a signed out visitor cannot read anything', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(db.collection('kashkoolUsers').doc('user-a').collection('records').doc('any').get());
  });

  test('a signed out visitor cannot write anything', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(
      db.collection('kashkoolUsers').doc('user-a').collection('records').doc('x').set(manifest()),
    );
  });

  test('a user can write and read their own record', async () => {
    const col = records('user-a');
    await assertSucceeds(col.doc('kashkool.data.v1.user-a').set(manifest()));
    await assertSucceeds(col.doc('kashkool.data.v1.user-a').get());
  });

  test('a user cannot read the record of another user', async () => {
    await assertSucceeds(records('user-a').doc('kashkool.data.v1.user-a').set(manifest()));
    await assertFails(records('user-b', 'user-a').doc('kashkool.data.v1.user-a').get());
  });

  test('a user cannot write into the collection of another user', async () => {
    await assertFails(records('user-b', 'user-a').doc('kashkool.data.v1.user-a').set(manifest()));
  });

  test('a user cannot list the records of another user', async () => {
    await assertFails(records('user-b', 'user-a').get());
  });

  test('a record with a key outside the KashKool namespace is refused', async () => {
    await assertFails(records('user-a').doc('other').set(manifest({ key: 'someone-else.data' })));
  });

  test('a record with an oversized value is refused', async () => {
    await assertFails(
      records('user-a').doc('big').set(manifest({ value: 'x'.repeat(100001) })),
    );
  });

  test('a synced theme key with the legacy hyphen prefix is accepted', async () => {
    const col = records('user-a');
    await assertSucceeds(
      col.doc('kashkool-custom-theme').set(manifest({ key: 'kashkool-custom-theme' })),
    );
  });

  test('a record cannot smuggle extra fields into the account collection', async () => {
    await assertFails(
      records('user-a').doc('extra').set(manifest({ internalNote: 'unexpected field' })),
    );
  });

  test('a normal manifest cannot claim it has chunks', async () => {
    await assertFails(records('user-a').doc('bad-chunks').set(manifest({ chunkCount: 1 })));
  });

  test('a valid chunked manifest points to a non-empty versioned chunk set', async () => {
    await assertSucceeds(
      records('user-a').doc('large').set(
        manifest({ value: null, chunked: true, chunkCount: 1, chunkVersion: 'v1' }),
      ),
    );
  });

  test('a tombstone cannot keep old chunk references', async () => {
    await assertFails(
      records('user-a').doc('bad-tombstone').set(
        manifest({ deleted: true, value: null, chunked: true, chunkCount: 1, chunkVersion: 'v1' }),
      ),
    );
  });

  test('a timestamp far in the future is refused', async () => {
    await assertFails(
      records('user-a').doc('future').set(manifest({ updatedAt: Date.now() + 60 * 60 * 1000 })),
    );
  });

  test('a record without a timestamp is refused', async () => {
    const broken = manifest();
    delete broken.updatedAt;
    await assertFails(records('user-a').doc('broken').set(broken));
  });

  test('a record without the deleted flag is refused', async () => {
    const broken = manifest();
    delete broken.deleted;
    await assertFails(records('user-a').doc('broken').set(broken));
  });

  test('a deleted record may hold no value', async () => {
    await assertSucceeds(
      records('user-a')
        .doc('gone')
        .set(manifest({ deleted: true, value: null })),
    );
  });

  test('a chunk of a large record is accepted', async () => {
    await assertSucceeds(
      records('user-a').doc('kashkool.data.v1.user-a__chunk__v1__0').set({
        key: 'kashkool.data.v1.user-a',
        chunkedPart: true,
        chunkVersion: 'v1',
        chunkIndex: 0,
        chunkValue: 'x'.repeat(1000),
        updatedAt: 1700000000000,
        deviceId: 'device-a',
      }),
    );
  });

  test('a chunk that claims to be larger than allowed is refused', async () => {
    await assertFails(
      records('user-a').doc('kashkool.data.v1.user-a__chunk__v1__1').set({
        key: 'kashkool.data.v1.user-a',
        chunkedPart: true,
        chunkVersion: 'v1',
        chunkIndex: 1,
        chunkValue: 'x'.repeat(100001),
        updatedAt: 1700000000000,
        deviceId: 'device-a',
      }),
    );
  });

  test('a chunk cannot contain fields outside its storage schema', async () => {
    await assertFails(
      records('user-a').doc('kashkool.data.v1.user-a__chunk__v1__2').set({
        key: 'kashkool.data.v1.user-a',
        chunkedPart: true,
        chunkVersion: 'v1',
        chunkIndex: 2,
        chunkValue: 'payload',
        updatedAt: 1700000000000,
        deviceId: 'device-a',
        ownerOverride: 'user-b',
      }),
    );
  });

  test('a chunk index must stay inside the allowed range', async () => {
    await assertFails(
      records('user-a').doc('kashkool.data.v1.user-a__chunk__v1__2000').set({
        key: 'kashkool.data.v1.user-a',
        chunkedPart: true,
        chunkVersion: 'v1',
        chunkIndex: 2000,
        chunkValue: 'payload',
        updatedAt: 1700000000000,
        deviceId: 'device-a',
      }),
    );
  });

  test('a user can delete their own record', async () => {
    const col = records('user-a');
    await assertSucceeds(col.doc('kashkool.data.v1.user-a').set(manifest()));
    await assertSucceeds(col.doc('kashkool.data.v1.user-a').delete());
  });

  test('a user cannot delete the record of another user', async () => {
    await assertSucceeds(records('user-a').doc('kashkool.data.v1.user-a').set(manifest()));
    await assertFails(records('user-b', 'user-a').doc('kashkool.data.v1.user-a').delete());
  });

  test('no path outside the account records is open', async () => {
    const db = testEnv.authenticatedContext('user-a').firestore();
    await assertFails(db.collection('kashkoolUsers').doc('user-a').get());
    await assertFails(db.collection('kashkoolUsers').doc('user-a').set({ hacked: true }));
    await assertFails(db.collection('anything').doc('x').set({ a: 1 }));
  });
}
