'use strict';

/*
 * KashKool — the advisor mind tests
 * ----------------------------------
 * The advisor is not a model, it is a set of rules. These tests pin
 * the rules that decide what matters and what the day should look
 * like, because a change here changes the advice the learner reads.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const Advisor = require('../../assets/js/43-v79-advisor.js');

// Tuesday 10 March 2026, 09:00 local time.
const NOW = new Date(2026, 2, 10, 9, 0, 0);
const TUESDAY = (NOW.getDay() + 1) % 7;
const TODAY = '2026-03-10';

test('the day index follows the KashKool week, where Saturday is day 0', () => {
  assert.equal(Advisor.dayIndex(new Date(2026, 2, 14, 10, 0, 0)), 0);
  assert.equal(Advisor.dayIndex(NOW), TUESDAY);
});

test('the advisor reads lessons, homework and exams, and skips finished homework', () => {
  const data = {
    subjects: [{ id: 's1', name: 'الرياضيات' }],
    entries: [{ id: 'e1', day: TUESDAY, from: '10:00', to: '11:00', title: 'رياضيات', subjectId: 's1' }],
    homework: [
      { id: 'h1', due: TODAY, title: 'واجب صفحة 12', subjectId: 's1' },
      { id: 'h2', due: TODAY, title: 'واجب تم', subjectId: 's1', done: true },
    ],
    exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-12', subjectId: 's1' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  assert.equal(tasks.length, 3);
  assert.equal(tasks.filter((task) => task.type === 'lesson').length, 1);
  assert.equal(tasks.filter((task) => task.type === 'homework').length, 1);
  assert.equal(tasks.filter((task) => task.type === 'exam').length, 1);
  assert.equal(tasks[0].minutes, 60);
  assert.equal(tasks[0].subjectName, 'الرياضيات');
});

test('a piece of homework that is already late scores higher than one due next week', () => {
  const late = Advisor.scoreTask({ type: 'homework', title: 'واجب', date: '2026-03-01', minutes: 45 }, { now: NOW });
  const later = Advisor.scoreTask({ type: 'homework', title: 'واجب', date: '2026-03-20', minutes: 45 }, { now: NOW });
  assert.ok(late.score > later.score);
  assert.equal(late.urgency, 100);
  assert.equal(late.reasons[0].code, 'overdue');
});

test('an exam counts more than a lesson, and the reason is written down', () => {
  const exam = Advisor.scoreTask({ type: 'exam', title: 'امتحان', date: '2026-03-11', minutes: 60 }, { now: NOW });
  const lesson = Advisor.scoreTask(
    { type: 'lesson', title: 'درس', day: TUESDAY, from: '16:00', to: '17:00', minutes: 60 },
    { now: NOW },
  );
  assert.ok(exam.weight > lesson.weight);
  assert.ok(exam.reasons.some((reason) => reason.code === 'exam-soon'));
});

test('the ranking puts the most important work first', () => {
  const tasks = [
    { id: 'a', type: 'homework', title: 'متأخر', date: '2026-03-01', minutes: 45 },
    { id: 'b', type: 'homework', title: 'بكرة', date: '2026-03-11', minutes: 45 },
    { id: 'c', type: 'homework', title: 'بعد اسبوع', date: '2026-03-20', minutes: 45 },
  ];
  const ranked = Advisor.rankTasks(tasks, { now: NOW });
  assert.deepEqual(ranked.map((item) => item.task.id), ['a', 'b', 'c']);
});

test('the comparison names the more important task and explains the gap', () => {
  const first = { id: 'a', type: 'homework', title: 'واجب مهم', date: TODAY, minutes: 45 };
  const second = { id: 'b', type: 'homework', title: 'واجب بعدين', date: '2026-03-25', minutes: 45 };
  const result = Advisor.compareTasks(first, second, { now: NOW, language: 'ar' });
  assert.equal(result.winner.id, 'a');
  assert.equal(result.loser.id, 'b');
  assert.ok(result.margin > 0);
  assert.ok(result.why.length > 0);
  assert.match(result.verdict, /واجب مهم/);
});

test('the plan keeps the fixed hours and fills the gaps around them', () => {
  const data = {
    subjects: [{ id: 's1', name: 'الرياضيات' }],
    entries: [{ id: 'e1', day: TUESDAY, from: '10:00', to: '11:00', title: 'رياضيات', subjectId: 's1' }],
    homework: [{ id: 'h1', due: TODAY, title: 'واجب صفحة 12', subjectId: 's1' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240, workMinutes: 25, breakMinutes: 5 });

  const lesson = plan.blocks.find((block) => block.kind === 'lesson');
  assert.equal(lesson.start, '10:00');
  assert.equal(lesson.end, '11:00');

  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.equal(study.length, 2);
  assert.equal(study[0].start, '09:05');
  assert.equal(study[0].end, '09:30');
  assert.equal(study[1].start, '09:35');
  assert.equal(study[1].end, '09:55');
  assert.equal(plan.totals.study, 45);
  assert.equal(plan.deferred.length, 0);

  const overlaps = plan.blocks.some((block) => block.kind === 'study' && block.endMinutes > 600 && block.startMinutes < 660);
  assert.equal(overlaps, false);
});

test('the plan never offers a time that already passed today', () => {
  const data = {
    entries: [{ id: 'e1', day: TUESDAY, from: '08:00', to: '09:00', title: 'درس خلاص' }],
    homework: [{ id: 'h1', due: TODAY, title: 'واجب' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240, workMinutes: 25, breakMinutes: 5 });
  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.ok(study.length > 0);
  study.forEach((block) => {
    assert.ok(block.startMinutes >= 9 * 60 + 5, block.start + ' is earlier than the current time');
  });
});

test('a short timer still produces short rounds instead of an empty plan', () => {
  const data = { homework: [{ id: 'h1', due: TODAY, title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240, workMinutes: 5, breakMinutes: 5 });
  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.equal(study.length, 9);
  assert.equal(study[0].minutes, 5);
  assert.equal(plan.totals.study, 45);
  assert.equal(plan.deferred.length, 0);
});

test('a timer of one minute still produces a plan of real rounds', () => {
  const data = { homework: [{ id: 'h1', due: TODAY, title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240, workMinutes: 1, breakMinutes: 5 });
  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.ok(study.length > 0);
  assert.ok(study[0].minutes >= 5);
  assert.equal(plan.deferred.length, 0);
});

test('a long task is split into rounds that match the timer', () => {
  const data = {
    homework: [{ id: 'h1', due: TODAY, title: 'واجب طويل' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240, workMinutes: 25, breakMinutes: 5 });
  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.equal(study.length, 2);
  assert.equal(study[0].part, 1);
  assert.equal(study[0].parts, 2);
  assert.equal(study[1].part, 2);
});

test('the plan never writes more than the capacity of the day', () => {
  const homework = [];
  for (let index = 0; index < 6; index += 1) {
    homework.push({ id: 'h' + index, due: TODAY, title: 'واجب ' + index });
  }
  const tasks = Advisor.collectTasks({ homework: homework }, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 30, workMinutes: 25, breakMinutes: 5 });
  assert.equal(plan.totals.study, 25);
  assert.equal(plan.deferred.length, 6);
  assert.equal(plan.deferred[0].minutes, 20);
  assert.equal(plan.deferred[1].minutes, 45);
});

test('the advisor reports two appointments that sit on top of each other', () => {
  const data = {
    entries: [
      { id: 'e1', day: TUESDAY, from: '10:00', to: '11:00', title: 'رياضيات' },
      { id: 'e2', day: TUESDAY, from: '10:30', to: '11:30', title: 'فيزياء' },
    ],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY });
  const advice = Advisor.advise({ tasks: tasks, plan: plan, now: NOW, language: 'ar' });
  const conflict = advice.find((item) => item.code === 'conflict');
  assert.ok(conflict);
  assert.equal(conflict.severity, 'high');
  assert.match(conflict.body, /رياضيات/);
  assert.match(conflict.body, /فيزياء/);
});

test('the advisor reports homework that is already late', () => {
  const data = { homework: [{ id: 'h1', due: '2026-03-01', title: 'واجب قديم' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY });
  const advice = Advisor.advise({ tasks: tasks, plan: plan, now: NOW, language: 'ar' });
  assert.ok(advice.some((item) => item.code === 'overdue'));
});

test('an exam that is close gets a review block, and the advisor stays quiet about it', () => {
  const data = { exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-11', time: '09:00' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 240 });
  const tomorrow = week.days[1];
  assert.equal(tomorrow.date, '2026-03-11');
  const review = tomorrow.plan.blocks.find((block) => block.type === 'exam-prep');
  assert.ok(review);
  assert.equal(review.sourceId, 'exam:x1');

  const advice = Advisor.advise({
    tasks: tasks,
    plan: week.days[0].plan,
    week: week,
    now: NOW,
    language: 'ar',
  });
  assert.equal(advice.some((item) => item.code === 'exam-unplanned'), false);
});

test('the review of an exam is placed before the exam on the day of the exam', () => {
  const data = {
    homework: [{ id: 'h1', due: TODAY, title: 'واجب' }],
    exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-10', time: '14:00' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  const exam = plan.blocks.find((block) => block.kind === 'exam');
  const review = plan.blocks.find((block) => block.type === 'exam-prep');
  assert.ok(exam);
  assert.ok(review);
  assert.ok(review.endMinutes <= exam.startMinutes, 'the review must end before the exam starts');
  const homework = plan.blocks.find((block) => block.kind === 'study' && block.type === 'homework');
  assert.ok(homework);
  assert.ok(
    review.startMinutes < homework.startMinutes,
    'the review of an exam comes before the ordinary homework',
  );
});

test('an exam that already started is not reviewed after the fact', () => {
  const data = { exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-10', time: '09:00' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  assert.equal(plan.blocks.some((block) => block.type === 'exam-prep'), false);
});

test('an exam that already happened is never reviewed again', () => {
  const data = { exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-01', time: '09:00' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  assert.equal(plan.blocks.some((block) => block.type === 'exam-prep'), false);
});

test('an exam with no room for a review is reported', () => {
  const data = { exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-11', time: '09:00' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 0 });
  const advice = Advisor.advise({
    tasks: tasks,
    plan: week.days[0].plan,
    week: week,
    now: NOW,
    language: 'ar',
  });
  const unplanned = advice.find((item) => item.code === 'exam-unplanned');
  assert.ok(unplanned);
  assert.equal(unplanned.severity, 'high');
});

test('an app with nothing in it says so, and does not pretend everything is fine', () => {
  const tasks = Advisor.collectTasks({}, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY });
  const advice = Advisor.advise({ tasks: tasks, plan: plan, now: NOW, language: 'en' });
  assert.equal(advice.length, 1);
  assert.equal(advice[0].code, 'no-tasks');
  assert.match(advice[0].body, /subject/);
});

test('an app that has subjects but no homework asks for the first piece of work', () => {
  const data = { subjects: [{ id: 's1', name: 'الرياضيات' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY });
  const advice = Advisor.advise({ tasks: tasks, plan: plan, now: NOW, language: 'en', data: data });
  assert.equal(advice.length, 1);
  assert.equal(advice[0].code, 'no-tasks');
  assert.match(advice[0].title, /homework/i);
});

test('a day that is truly clear says everything is in order', () => {
  const data = {
    entries: [{ id: 'e1', day: TUESDAY, from: '10:00', to: '11:00', title: 'رياضيات' }],
    homework: [{ id: 'h1', due: TODAY, title: 'واجب', subjectId: 's1' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  const advice = Advisor.advise({ tasks: tasks, plan: plan, now: NOW, language: 'en' });
  assert.equal(advice.length, 1);
  assert.equal(advice[0].code, 'all-clear');
});

test('the weekly goal is measured against the minutes that were really studied', () => {
  const tasks = Advisor.collectTasks({}, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY });
  const behind = Advisor.advise({
    tasks: tasks,
    plan: plan,
    now: NOW,
    language: 'ar',
    weeklyGoal: 600,
    minutesThisWeek: 120,
  });
  assert.ok(behind.some((item) => item.code === 'goal-gap'));

  const done = Advisor.advise({
    tasks: tasks,
    plan: plan,
    now: NOW,
    language: 'ar',
    weeklyGoal: 600,
    minutesThisWeek: 640,
  });
  assert.ok(done.some((item) => item.code === 'goal-hit'));
});

test('the week summary counts the lessons, the exams and the homework of every day', () => {
  const data = {
    entries: [{ id: 'e1', day: TUESDAY, from: '10:00', to: '11:00', title: 'رياضيات' }],
    homework: [{ id: 'h1', due: TODAY, title: 'واجب' }],
    exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-12' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.summarizeWeek(tasks, { now: NOW });
  assert.equal(week.length, 7);
  const tuesday = week.find((day) => day.day === TUESDAY);
  assert.equal(tuesday.lessons, 1);
  assert.equal(tuesday.lessonMinutes, 60);
  assert.equal(tuesday.homeworkDue, 1);
  assert.equal(week[0].date, '2026-03-10');
});

test('the clock helpers read and write the twenty four hour day', () => {
  assert.equal(Advisor.parseClock('09:30', 0), 570);
  assert.equal(Advisor.parseClock('', 480), 480);
  assert.equal(Advisor.formatClock(570), '09:30');
  assert.equal(Advisor.formatClock(0), '00:00');
});

/* --- v79: the advisor that knows your day ------------------------------- */

test('the advisor reads the end of the last focus round of today', () => {
  const sessions = [
    { endedAt: new Date(2026, 2, 10, 8, 30, 0).getTime(), actualMinutes: 25 },
    { endedAt: new Date(2026, 2, 10, 10, 15, 0).getTime(), actualMinutes: 25 },
    { endedAt: new Date(2026, 2, 9, 21, 0, 0).getTime(), actualMinutes: 25 },
  ];
  assert.equal(Advisor.busyUntilToday(sessions, NOW), 10 * 60 + 15);
  assert.equal(Advisor.busyUntilToday([], NOW), 0);
});

test('the plan never offers a time the learner already spent studying', () => {
  const data = { homework: [{ id: 'h1', due: TODAY, title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, {
    now: NOW,
    day: TUESDAY,
    capacityMinutes: 240,
    workMinutes: 25,
    breakMinutes: 5,
    busyUntil: 600,
  });
  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.ok(study.length > 0);
  study.forEach((block) => {
    assert.ok(block.startMinutes >= 605, block.start + ' is inside the time already spent');
  });
});

test('a task that does not fit the free time of the day scores lower', () => {
  const long = { id: 'a', type: 'homework', title: 'واجب طويل', date: TODAY, minutes: 120 };
  const roomy = Advisor.scoreTask(long, { now: NOW, freeMinutes: 240 });
  const tight = Advisor.scoreTask(long, { now: NOW, freeMinutes: 30 });
  assert.ok(tight.fit < roomy.fit);
  assert.ok(tight.score < roomy.score);
  assert.ok(tight.reasons.some((reason) => reason.code === 'no-room'));
  assert.equal(roomy.reasons.some((reason) => reason.code === 'no-room'), false);
});

test('an exam belongs to its own date and not to the same weekday of another week', () => {
  const data = { exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-17', time: '10:00' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  assert.equal(plan.blocks.some((block) => block.kind === 'exam'), false);
});

test('the plan of another day is built on its own date', () => {
  const data = { homework: [{ id: 'h1', due: '2026-03-12', title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, {
    now: NOW,
    day: (TUESDAY + 2) % 7,
    dayOffset: 2,
    capacityMinutes: 240,
  });
  assert.equal(plan.date, '2026-03-12');
  assert.equal(plan.dayOffset, 2);
  assert.ok(plan.blocks.some((block) => block.kind === 'study'));
});

test('the week plan gives every day its own plan', () => {
  const data = { homework: [{ id: 'h1', due: TODAY, title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 240 });
  assert.equal(week.days.length, 7);
  assert.equal(week.days[0].offset, 0);
  assert.equal(week.days[0].date, '2026-03-10');
  assert.equal(week.days[6].date, '2026-03-16');
  week.days.forEach((day) => {
    assert.ok(day.plan);
    assert.equal(day.plan.date, day.date);
  });
});

test('the review of an exam is placed on the day of the exam inside the week', () => {
  const data = { exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-12', time: '10:00' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 240 });
  const thursday = week.days[2];
  assert.equal(thursday.date, '2026-03-12');
  assert.ok(thursday.plan.blocks.some((block) => block.type === 'exam-prep'));
  assert.equal(thursday.plan.blocks.some((block) => block.kind === 'exam'), true);

  const advice = Advisor.advise({
    tasks: tasks,
    plan: week.days[0].plan,
    week: week,
    now: NOW,
    language: 'en',
  });
  assert.equal(advice.some((item) => item.code === 'exam-unplanned'), false);
});

test('the work that did not fit is given the next free window', () => {
  const data = { homework: [{ id: 'h1', due: TODAY, title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const slot = Advisor.suggestNextSlot(tasks, { minutes: 45, date: TODAY }, { now: NOW });
  assert.ok(slot);
  assert.equal(slot.date, '2026-03-10');
  assert.equal(slot.dayOffset, 0);
  assert.equal(slot.start, '09:05');
  assert.equal(slot.end, '09:50');
});

test('the work that did not fit moves to the next day when today is full', () => {
  const data = {
    entries: [{ id: 'e1', day: TUESDAY, from: '07:00', to: '23:00', title: 'مدرسة' }],
    homework: [{ id: 'h1', due: TODAY, title: 'واجب' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const slot = Advisor.suggestNextSlot(tasks, { minutes: 45, date: '2026-03-12' }, { now: NOW });
  assert.ok(slot);
  assert.equal(slot.dayOffset, 1);
  assert.equal(slot.date, '2026-03-11');
  assert.equal(slot.start, '07:00');
});

test('the plan does not study one material while another is waiting', () => {
  const data = {
    subjects: [{ id: 's1', name: 'رياضيات' }, { id: 's2', name: 'فيزياء' }],
    homework: [
      { id: 'h1', due: TODAY, title: 'واجب رياضيات', subjectId: 's1' },
      { id: 'h2', due: TODAY, title: 'واجب فيزياء', subjectId: 's2' },
    ],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, {
    now: NOW,
    day: TUESDAY,
    capacityMinutes: 240,
    workMinutes: 25,
    breakMinutes: 5,
  });
  const subjects = plan.blocks.filter((block) => block.kind === 'study').map((block) => block.subjectId);
  assert.ok(subjects.includes('s1'));
  assert.ok(subjects.includes('s2'));
  assert.notEqual(subjects[0], subjects[1], 'two materials are studied one after the other');
});

test('the plan says what is running now and what comes after it', () => {
  const data = {
    entries: [{ id: 'e1', day: TUESDAY, from: '08:45', to: '09:45', title: 'رياضيات' }],
    homework: [{ id: 'h1', due: TODAY, title: 'واجب' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  assert.ok(plan.live);
  assert.equal(plan.live.kind, 'lesson');
  assert.equal(plan.live.now, true);
  assert.ok(plan.next);
  assert.equal(plan.next.now, undefined);
});

test('study planned after an exam on the same day is reported', () => {
  const data = {
    homework: [{ id: 'h1', due: TODAY, title: 'واجب' }],
    exams: [{ id: 'x1', title: 'امتحان', date: TODAY, time: '09:00' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  const advice = Advisor.advise({ tasks: tasks, plan: plan, now: NOW, language: 'ar' });
  assert.ok(advice.some((item) => item.code === 'exam-after'));
});

test('homework that has no room on its day is reported', () => {
  const data = {
    entries: [{ id: 'e1', day: TUESDAY, from: '07:00', to: '23:00', title: 'مدرسة' }],
    homework: [{ id: 'h1', due: TODAY, title: 'واجب' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  const advice = Advisor.advise({ tasks: tasks, plan: plan, now: NOW, language: 'ar' });
  const risk = advice.find((item) => item.code === 'risk-miss');
  assert.ok(risk);
  assert.equal(risk.severity, 'high');
});

test('the advice is ordered by severity, and the worst one comes first', () => {
  const data = {
    homework: [{ id: 'h1', due: '2026-03-01', title: 'واجب قديم' }],
    entries: [{ id: 'e1', day: TUESDAY, from: '07:00', to: '23:00', title: 'مدرسة' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  const advice = Advisor.advise({ tasks: tasks, plan: plan, now: NOW, language: 'en' });
  assert.ok(advice.length > 1);
  assert.equal(advice[0].severity, 'high');
  const order = { high: 0, mid: 1, low: 2 };
  advice.forEach((item, index) => {
    if (index === 0) return;
    assert.ok(order[advice[index - 1].severity] <= order[item.severity]);
  });
});
