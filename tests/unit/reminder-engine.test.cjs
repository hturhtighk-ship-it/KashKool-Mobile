'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createReminderEngine } = require('../../desktop/reminder-engine.cjs');

function fakeClock() {
  let time = 1000;
  let nextId = 1;
  const queue = new Map();
  return {
    now: () => time,
    setTimeout(fn, delay) {
      const id = nextId++;
      queue.set(id, { at: time + delay, fn });
      return id;
    },
    clearTimeout(id) { queue.delete(id); },
    advance(ms) {
      time += ms;
      let ran = true;
      while (ran) {
        ran = false;
        for (const [id, task] of Array.from(queue)) {
          if (task.at <= time) {
            queue.delete(id);
            task.fn();
            ran = true;
            break;
          }
        }
      }
    },
    pending: () => queue.size
  };
}

test('multiple reminders keep independent timers', () => {
  const clock = fakeClock();
  const fired = [];
  const engine = createReminderEngine({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onFire: item => fired.push(item.tag)
  });
  engine.replace([
    { tag: 'lesson-a', title: 'Lesson A', at: 2000 },
    { tag: 'exam-b', title: 'Exam B', at: 3000 }
  ]);
  clock.advance(1000);
  assert.deepEqual(fired, ['lesson-a']);
  assert.equal(engine.size(), 1);
  clock.advance(1000);
  assert.deepEqual(fired, ['lesson-a', 'exam-b']);
  assert.equal(engine.size(), 0);
});

test('updating one reminder does not cancel the others', () => {
  const clock = fakeClock();
  const fired = [];
  const engine = createReminderEngine({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onFire: item => fired.push(item.tag)
  });
  engine.replace([{ tag: 'one', at: 2000 }, { tag: 'two', at: 3000 }]);
  engine.upsert({ tag: 'one', title: 'Updated', at: 2500 });
  assert.equal(engine.size(), 2);
  clock.advance(1500);
  assert.deepEqual(fired, ['one']);
  clock.advance(500);
  assert.deepEqual(fired, ['one', 'two']);
});

test('replacing a schedule removes cancelled items but preserves unchanged timers', () => {
  const clock = fakeClock();
  const fired = [];
  const engine = createReminderEngine({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    onFire: item => fired.push(item.tag)
  });
  engine.replace([{ tag: 'keep', at: 3000 }, { tag: 'cancel', at: 4000 }]);
  engine.replace([{ tag: 'keep', at: 3000 }, { tag: 'new', at: 3500 }]);
  assert.equal(clock.pending(), 2);
  clock.advance(2000);
  assert.deepEqual(fired, ['keep']);
  clock.advance(500);
  assert.deepEqual(fired, ['keep', 'new']);
});

test('a long delay is re-armed rather than firing early at the timeout limit', () => {
  const clock = fakeClock();
  const fired = [];
  const engine = createReminderEngine({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    maxTimeoutMs: 2000,
    onFire: item => fired.push(item.tag)
  });
  engine.replace([{ tag: 'long', at: 6000 }]);
  clock.advance(2000);
  assert.deepEqual(fired, []);
  assert.equal(engine.size(), 1);
  clock.advance(3000);
  assert.deepEqual(fired, ['long']);
});

test('invalid and duplicate reminder records are bounded safely', () => {
  const clock = fakeClock();
  const engine = createReminderEngine({
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    maxItems: 2
  });
  const result = engine.replace([
    { tag: 'a', at: 2000 },
    { tag: 'b', at: 3000 },
    { tag: '', at: 4000 },
    { tag: 'c', at: 5000 }
  ]);
  assert.deepEqual(result, { scheduled: 2 });
});
