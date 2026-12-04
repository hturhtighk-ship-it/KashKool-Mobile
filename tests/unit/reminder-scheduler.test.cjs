'use strict';

/*
 * KashKool — reminder scheduler tests
 * ------------------------------------
 * The scheduler decides when the app has to wake up. These tests
 * pin the windows it uses, because a change here decides which
 * notifications reach the learner.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const Schedule = require('../../assets/js/40-v78-reminder-scheduler.js');

// Tuesday 10 March 2026, 09:00 local time.
const NOW = new Date(2026, 2, 10, 9, 0, 0);
const TUESDAY_INDEX = (NOW.getDay() + 1) % 7;

test('the day index follows the KashKool week, where Saturday is day 0', () => {
  const saturday = new Date(2026, 2, 14, 10, 0, 0);
  assert.equal((saturday.getDay() + 1) % 7, 0);
  assert.equal(TUESDAY_INDEX, 3);
});

test('a lesson inside the ten minute window is due now', () => {
  const data = {
    entries: [{ id: 'e1', day: TUESDAY_INDEX, from: '09:05', title: 'رياضيات', subjectId: 's1' }],
    subjects: [{ id: 's1', name: 'الرياضيات' }],
  };
  const result = Schedule.collectReminders(data, NOW, { language: 'ar' });
  assert.equal(result.due.length, 1);
  assert.equal(result.due[0].key, 'lesson:e1:2026-03-10');
  assert.match(result.due[0].body, /الرياضيات/);
});

test('a lesson later than ten minutes away is not due, but its wake-up time is known', () => {
  const data = {
    entries: [{ id: 'e2', day: TUESDAY_INDEX, from: '09:20', title: 'فيزياء' }],
  };
  const result = Schedule.collectReminders(data, NOW, { language: 'en' });
  assert.equal(result.due.length, 0);
  assert.equal(result.upcoming.length, 1);
  assert.equal(result.upcoming[0].at, new Date(2026, 2, 10, 9, 10, 0).getTime());
});

test('a lesson on another day is ignored', () => {
  const data = {
    entries: [{ id: 'e3', day: (TUESDAY_INDEX + 1) % 7, from: '09:05' }],
  };
  const result = Schedule.collectReminders(data, NOW, { language: 'ar' });
  assert.equal(result.due.length, 0);
  assert.equal(result.upcoming.length, 0);
});

test('homework due today is reported after eight in the morning', () => {
  const data = { homework: [{ id: 'h1', due: '2026-03-10', title: 'واجب صفحة 12' }] };
  const result = Schedule.collectReminders(data, NOW, { language: 'ar' });
  assert.equal(result.due.length, 1);
  assert.equal(result.due[0].key, 'homework:today:h1:2026-03-10');

  const early = Schedule.collectReminders(data, new Date(2026, 2, 10, 7, 0, 0), { language: 'ar' });
  assert.equal(early.due.length, 0);
  assert.equal(early.upcoming[0].at, new Date(2026, 2, 10, 8, 0, 0).getTime());
});

test('homework due tomorrow waits until the evening', () => {
  const data = { homework: [{ id: 'h2', due: '2026-03-11' }] };
  const morning = Schedule.collectReminders(data, NOW, { language: 'ar' });
  assert.equal(morning.due.length, 0);

  const evening = Schedule.collectReminders(data, new Date(2026, 2, 10, 19, 0, 0), { language: 'ar' });
  assert.equal(evening.due.length, 1);
  assert.equal(evening.due[0].key, 'homework:tomorrow:h2:2026-03-11');
});

test('an exam inside the hour before it starts is due', () => {
  const data = { exams: [{ id: 'x1', date: '2026-03-10', time: '09:30', title: 'اختبار' }] };
  const result = Schedule.collectReminders(data, NOW, { language: 'ar' });
  assert.equal(result.due.length, 1);
  assert.equal(result.due[0].key, 'exam:hour:x1:2026-03-10');

  const later = Schedule.collectReminders(data, new Date(2026, 2, 10, 9, 20, 0), { language: 'ar' });
  assert.equal(later.due.length, 1);
  assert.equal(later.due[0].key, 'exam:hour:x1:2026-03-10');

  const tooLate = Schedule.collectReminders(data, new Date(2026, 2, 10, 9, 40, 0), { language: 'ar' });
  assert.equal(tooLate.due.length, 0);
});

test('the next wake-up is the earliest future moment', () => {
  const data = {
    entries: [
      { id: 'late', day: TUESDAY_INDEX, from: '18:00' },
      { id: 'soon', day: TUESDAY_INDEX, from: '09:20' },
    ],
    exams: [{ id: 'x1', date: '2026-03-10', time: '17:00' }],
  };
  const result = Schedule.collectReminders(data, NOW, { language: 'ar' });
  const next = Schedule.nextWakeUp(result, NOW.getTime());
  assert.equal(next, new Date(2026, 2, 10, 9, 10, 0).getTime());
});

test('there is no wake-up when nothing is scheduled', () => {
  const result = Schedule.collectReminders({}, NOW, { language: 'ar' });
  assert.equal(result.due.length, 0);
  assert.equal(result.upcoming.length, 0);
  assert.equal(Schedule.nextWakeUp(result, NOW.getTime()), null);
});

test('the language decides the wording of the notice', () => {
  const data = { entries: [{ id: 'e1', day: TUESDAY_INDEX, from: '09:05' }] };
  const arabic = Schedule.collectReminders(data, NOW, { language: 'ar' });
  const english = Schedule.collectReminders(data, NOW, { language: 'en' });
  assert.equal(arabic.due[0].title, 'ميعاد درس قريب');
  assert.equal(english.due[0].title, 'Lesson coming up');
});

test('a broken schedule never throws', () => {
  const data = {
    entries: [null, { day: 'x', from: 'zz:zz' }],
    homework: [{ id: 'h1' }],
    exams: [{ id: 'x1', date: 'not-a-date' }],
  };
  const result = Schedule.collectReminders(data, NOW, { language: 'ar' });
  assert.ok(Array.isArray(result.due));
  assert.ok(Array.isArray(result.upcoming));
});
