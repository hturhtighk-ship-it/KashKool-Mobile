'use strict';

/*
 * KashKool — the mind tests
 * --------------------------
 * The mind is a set of rules that read the recorded focus rounds, the
 * schedule and the homework. These tests pin the numbers it claims,
 * because a plan that promises the wrong hour is worse than no plan.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const Mind = require('../../assets/js/44-v80-mind.js');
const Advisor = require('../../assets/js/42-v78-advisor.js');

// Tuesday 10 March 2026, 09:00 local time.
const NOW = new Date(2026, 2, 10, 9, 0, 0);
const TUESDAY = (NOW.getDay() + 1) % 7;
const TODAY = '2026-03-10';

function session(overrides) {
  return Object.assign(
    {
      id: 's1',
      subjectId: 's1',
      plannedMinutes: 25,
      actualMinutes: 25,
      score: 80,
      startedAt: NOW.getTime(),
      endedAt: NOW.getTime() + 25 * 60000,
    },
    overrides || {},
  );
}

test('the pace model reads how much longer the learner really takes', () => {
  const sessions = [
    session({ actualMinutes: 40 }),
    session({ actualMinutes: 35 }),
    session({ actualMinutes: 30 }),
  ];
  const pace = Mind.paceModel(sessions, { now: NOW, days: 30 });
  assert.ok(pace.factor > 1.2, 'the pace factor is above one');
  assert.equal(pace.slow, true);
  assert.equal(pace.sessions, 3);
  assert.ok(pace.actual > pace.planned);
  assert.equal(pace.confidence.level, 'low');
});

test('a learner who finishes early is measured as fast, not as a mistake', () => {
  const sessions = [session({ actualMinutes: 15 }), session({ actualMinutes: 20 })];
  const pace = Mind.paceModel(sessions, { now: NOW, days: 30 });
  assert.ok(pace.factor < 1);
  assert.equal(pace.fast, true);
  assert.equal(pace.slow, false);
});

test('the pace is per subject, so one heavy material does not rule the day', () => {
  const sessions = [
    session({ subjectId: 's1', actualMinutes: 50 }),
    session({ subjectId: 's1', actualMinutes: 50 }),
    session({ subjectId: 's2', actualMinutes: 20 }),
    session({ subjectId: 's2', actualMinutes: 20 }),
  ];
  const pace = Mind.paceModel(sessions, { now: NOW, days: 30 });
  assert.ok(pace.bySubject.s1.factor > pace.bySubject.s2.factor);
  assert.equal(pace.bySubject.s1.sessions, 2);
});

test('a task is given the time it really takes, not the time the app assumes', () => {
  const pace = { factor: 1.5, bySubject: { s1: { factor: 2, sessions: 4 } } };
  const task = { type: 'homework', subjectId: 's1', minutes: 45 };
  assert.equal(Mind.estimateMinutes(task, pace, {}), 90);
  const other = { type: 'homework', subjectId: 's9', minutes: 45 };
  assert.equal(Mind.estimateMinutes(other, pace, {}), 68);
});

test('the attention cost of a revision is heavier than the cost of the same homework', () => {
  const pace = { factor: 1, bySubject: {} };
  const homework = { type: 'homework', subjectId: '', minutes: 60 };
  const revision = { type: 'exam-prep', subjectId: '', minutes: 60 };
  assert.ok(Mind.attentionCost(revision, pace, {}) > Mind.attentionCost(homework, pace, {}));
  const lesson = { type: 'lesson', subjectId: '', minutes: 60 };
  assert.ok(Mind.attentionCost(lesson, pace, {}) < Mind.attentionCost(homework, pace, {}));
});

test('the hour map finds the hours the head is actually sharp', () => {
  const morning = new Date(2026, 2, 10, 9, 0, 0).getTime();
  const evening = new Date(2026, 2, 10, 21, 0, 0).getTime();
  const sessions = [
    session({ startedAt: morning, score: 95 }),
    session({ startedAt: morning, score: 90 }),
    session({ startedAt: evening, score: 88 }),
    session({ startedAt: evening, score: 85 }),
    session({ startedAt: new Date(2026, 2, 10, 14, 0, 0).getTime(), score: 40 }),
  ];
  const hours = Mind.hourProfile(sessions, { now: NOW, days: 30 });
  assert.ok(hours.peakHours.includes(9), 'nine in the morning is a peak hour');
  assert.ok(!hours.peakHours.includes(14), 'two in the afternoon is not');
  assert.equal(hours.hours[9].sessions, 2);
  assert.equal(hours.hours[9].score, 93);
  assert.equal(hours.best[0].hour, 9);
});

test('the hour map says when it has too little data to be sure', () => {
  const hours = Mind.hourProfile([session({ score: 90 })], { now: NOW, days: 30 });
  assert.equal(hours.confidence.level, 'low');
  assert.equal(hours.sessions, 1);
  assert.deepEqual(hours.peakHours, [], 'one scored round cannot establish a peak hour');
});


test('the learning memory keeps honest focus, goal, step and per-subject signals', () => {
  const sessions = [
    session({
      id: 'm1',
      subjectId: 's1',
      plannedMinutes: 30,
      actualMinutes: 30,
      score: 90,
      goalHit: true,
      stepsPlanned: 2,
      stepsDone: 2,
    }),
    session({
      id: 'm2',
      subjectId: 's1',
      startedAt: NOW.getTime() + 1000,
      plannedMinutes: 30,
      actualMinutes: 45,
      score: 70,
      goalHit: false,
      stepsPlanned: 2,
      stepsDone: 1,
    }),
    session({
      id: 'm3',
      subjectId: 's2',
      startedAt: NOW.getTime() + 2000,
      plannedMinutes: 20,
      actualMinutes: 20,
      score: 100,
      goalHit: true,
      stepsPlanned: 1,
      stepsDone: 1,
    }),
    session({
      id: 'old',
      startedAt: NOW.getTime() - 45 * 86400000,
      score: 10,
    }),
  ];

  const profile = Mind.learningProfile(sessions, { now: NOW, days: 30 });
  assert.equal(profile.overall.sessions, 3);
  assert.equal(profile.overall.averageScore, 87);
  assert.equal(profile.overall.goalHitRate, 67);
  assert.equal(profile.overall.stepCompletion, 80);
  assert.equal(profile.overall.plannedMinutes, 80);
  assert.equal(profile.overall.actualMinutes, 95);
  assert.equal(profile.bySubject.s1.averageScore, 80);
  assert.equal(profile.bySubject.s1.goalHitRate, 50);
  assert.equal(profile.bySubject.s1.stepCompletion, 75);
  assert.equal(profile.bySubject.s2.sessions, 1);
});

test('invalid focus scores do not bias the hour map or create a peak', () => {
  const hours = Mind.hourProfile(
    [
      session({ score: 95 }),
      session({ id: 'missing-score', score: null, startedAt: NOW.getTime() + 1000 }),
    ],
    { now: NOW, days: 30 },
  );
  assert.equal(hours.sessions, 2);
  assert.equal(hours.scoredSessions, 1);
  assert.deepEqual(hours.peakHours, []);
});

test('the plan waits for the peak hour when the work can wait', () => {
  const data = { homework: [{ id: 'h1', due: '2026-03-12', title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, {
    now: NOW,
    day: TUESDAY,
    capacityMinutes: 240,
    workMinutes: 25,
    breakMinutes: 5,
    peakHours: [10],
  });
  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.ok(study.length > 0);
  assert.equal(study[0].start, '10:00', 'the round waits for the sharp hour');
  assert.ok(study[0].reasons.some((reason) => reason.code === 'peak-hour'));
});

test('the plan does not waste the whole day waiting for a far away peak hour', () => {
  const data = { homework: [{ id: 'h1', due: '2026-03-12', title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, {
    now: NOW,
    day: TUESDAY,
    capacityMinutes: 240,
    workMinutes: 25,
    breakMinutes: 5,
    peakHours: [21],
  });
  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.ok(study.length > 0);
  assert.equal(study[0].start, '09:05', 'the day is not thrown away for a peak twelve hours away');
});

test('urgent work never waits for the peak hour', () => {
  const data = { homework: [{ id: 'h1', due: TODAY, title: 'واجب مستعجل' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, {
    now: NOW,
    day: TUESDAY,
    capacityMinutes: 240,
    workMinutes: 25,
    breakMinutes: 5,
    peakHours: [21],
  });
  const study = plan.blocks.filter((block) => block.kind === 'study');
  assert.ok(study.length > 0);
  assert.notEqual(study[0].start, '21:00', 'the urgent task starts at once');
});

test('the attention budget keeps a heavy day from carrying two heavy subjects', () => {
  const data = {
    subjects: [{ id: 's1', name: 'رياضيات' }, { id: 's2', name: 'فيزياء' }],
    homework: [
      { id: 'h1', due: TODAY, title: 'واجب 1', subjectId: 's1' },
      { id: 'h2', due: TODAY, title: 'واجب 2', subjectId: 's2' },
    ],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  tasks.forEach((task) => {
    task.attention = 90;
  });
  const plan = Advisor.planDay(tasks, {
    now: NOW,
    day: TUESDAY,
    capacityMinutes: 240,
    workMinutes: 25,
    breakMinutes: 5,
    attentionBudget: 120,
  });
  assert.equal(plan.attention.budget, 120);
  assert.ok(plan.attention.used <= 120, 'the day never goes over its attention budget');
  assert.ok(plan.deferred.length >= 1, 'the second heavy task moves to another day');
});

test('the subject load shows which material is falling behind', () => {
  const data = {
    subjects: [{ id: 's1', name: 'رياضيات' }, { id: 's2', name: 'فيزياء' }],
    homework: [
      { id: 'h1', due: TODAY, title: 'واجب 1', subjectId: 's1' },
      { id: 'h2', due: TODAY, title: 'واجب 2', subjectId: 's1' },
      { id: 'h3', due: TODAY, title: 'واجب 3', subjectId: 's2' },
    ],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const sessions = [session({ subjectId: 's2', actualMinutes: 40 })];
  const load = Mind.subjectLoad(tasks, sessions, { now: NOW, days: 7 });
  assert.equal(load.rows[0].subjectId, 's1', 'the subject with the biggest gap comes first');
  assert.equal(load.rows[0].items, 2);
  assert.equal(load.rows[0].studied, 0);
  assert.equal(load.rows[1].studied, 40);
  assert.equal(load.rows[1].gap, load.rows[1].minutes, 'general study time must not mark a specific homework item as completed');
});

test('the forecast says the hour a task will really be finished', () => {
  const data = { homework: [{ id: 'h1', due: TODAY, title: 'واجب صفحة 12' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 240, workMinutes: 25, breakMinutes: 5 });
  const result = Mind.forecast(tasks, week, { pace: null });
  const item = result.items[0];
  assert.equal(item.title, 'واجب صفحة 12');
  assert.equal(item.ready, true);
  assert.equal(item.readyOn, '2026-03-10');
  assert.equal(item.readyAt, '09:55');
  assert.equal(result.ready, 1);
  assert.equal(result.late, 0);
});

test('the forecast marks the work that does not fit the week', () => {
  const homework = [];
  for (let index = 0; index < 8; index += 1) {
    homework.push({ id: 'h' + index, due: TODAY, title: 'واجب ' + index });
  }
  const tasks = Advisor.collectTasks({ homework: homework }, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 60, workMinutes: 25, breakMinutes: 5 });
  const result = Mind.forecast(tasks, week, { pace: null });
  assert.ok(result.late >= 1, 'at least one task does not fit the week');
});

test('the readiness of an exam counts the planned sessions and the coverage', () => {
  const data = {
    subjects: [{ id: 's1', name: 'رياضيات' }],
    homework: [{ id: 'h1', due: '2026-03-11', title: 'واجب', subjectId: 's1' }],
    exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-12', time: '10:00', subjectId: 's1' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 240, workMinutes: 25, breakMinutes: 5 });
  const readiness = Mind.examReadiness(tasks, week, { now: NOW, workMinutes: 25, examPrepMinutes: 60 });
  assert.equal(readiness.length, 1);
  const exam = readiness[0];
  assert.equal(exam.daysLeft, 2);
  assert.equal(exam.sessionsNeeded, 3);
  assert.ok(exam.sessionsPlanned >= 1, 'the week plans at least one review');
  assert.ok(exam.readiness > 0);
  assert.equal(exam.ready, true, 'the corrected readiness score recognizes fully planned revision and covered homework');
});


test('exam readiness is a true percentage from zero to one hundred', () => {
  const tasks = [{ id: 'x1', type: 'exam', title: 'Math', date: '2026-03-12', subjectId: 's1' }];
  function readinessFor(minutes) {
    const blocks = minutes > 0
      ? [{ kind: 'study', type: 'exam-prep', sourceId: 'x1', minutes }]
      : [];
    const week = { days: [{ date: TODAY, offset: 0, plan: { blocks } }] };
    return Mind.examReadiness(tasks, week, { now: NOW, examPrepMinutes: 60 })[0].readiness;
  }
  assert.equal(readinessFor(0), 0);
  assert.equal(readinessFor(30), 50);
  assert.equal(readinessFor(60), 100);
});

test('an exam in the past is not measured', () => {
  const data = { exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-01', time: '10:00' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 240 });
  assert.equal(Mind.examReadiness(tasks, week, { now: NOW }).length, 0);
});

test('the clash finder offers the nearest free window for the second appointment', () => {
  const data = {
    entries: [
      { id: 'e1', day: TUESDAY, from: '10:00', to: '11:00', title: 'رياضيات' },
      { id: 'e2', day: TUESDAY, from: '10:30', to: '11:30', title: 'فيزياء' },
    ],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const fixes = Mind.conflictFix(tasks, { dayStart: '07:00', dayEnd: '23:00' });
  assert.equal(fixes.length, 1);
  const fix = fixes[0];
  assert.equal(fix.title, 'فيزياء');
  assert.equal(fix.with, 'رياضيات');
  assert.notEqual(fix.moveTo, fix.moveFrom);
  assert.ok(fix.moveTo >= '07:00' && fix.moveTo <= '23:00');
});

test('two appointments that do not clash are left alone', () => {
  const data = {
    entries: [
      { id: 'e1', day: TUESDAY, from: '10:00', to: '11:00', title: 'رياضيات' },
      { id: 'e2', day: TUESDAY, from: '14:00', to: '15:00', title: 'فيزياء' },
    ],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  assert.equal(Mind.conflictFix(tasks, { dayStart: '07:00', dayEnd: '23:00' }).length, 0);
});

test('the mind keeps the promises and notices the ones that were missed', () => {
  const tasks = [
    { id: 'h1', refId: 'h1', type: 'homework', title: 'واجب', done: false },
    { id: 'h2', refId: 'h2', type: 'homework', title: 'واجب تاني', done: true },
  ];
  const promises = [
    { id: 'p1', taskId: 'h1', title: 'واجب', day: '2026-03-08', status: 'open' },
    { id: 'p2', taskId: 'h2', title: 'واجب تاني', day: '2026-03-09', status: 'open' },
  ];
  const state = Mind.promiseState(promises, tasks, { now: NOW });
  assert.equal(state.rows[0].status, 'broken', 'the promise whose day passed is missed');
  assert.equal(state.rows[1].status, 'kept', 'the finished one is kept');
  assert.equal(state.broken, 1);
  assert.equal(state.kept, 1);
});

test('the mind answers the question about the time it has', () => {
  const data = { homework: [{ id: 'h1', due: TODAY, title: 'واجب' }] };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const plan = Advisor.planDay(tasks, { now: NOW, day: TUESDAY, capacityMinutes: 240 });
  const answer = Mind.answer('معاي كام وقت؟', { plan: plan, language: 'ar' });
  assert.equal(answer.code, 'time');
  assert.ok(answer.body.length > 0);
  assert.ok(answer.confidence);
});

test('the mind answers the question about the exam with its readiness', () => {
  const data = {
    subjects: [{ id: 's1', name: 'رياضيات' }],
    exams: [{ id: 'x1', title: 'امتحان رياضيات', date: '2026-03-12', time: '10:00', subjectId: 's1' }],
  };
  const tasks = Advisor.collectTasks(data, { now: NOW });
  const week = Advisor.planWeek(tasks, { now: NOW, capacityMinutes: 240 });
  const readiness = Mind.examReadiness(tasks, week, { now: NOW, workMinutes: 25 });
  const answer = Mind.answer('امتحاني بكرة أعمل إيه؟', {
    tasks: tasks,
    week: week,
    readiness: readiness,
    language: 'ar',
  });
  assert.equal(answer.code, 'exam');
  assert.match(answer.title, /امتحان رياضيات/);
});

test('the mind answers the question about the best hour from its own map', () => {
  const morning = new Date(2026, 2, 10, 9, 0, 0).getTime();
  const sessions = [
    session({ startedAt: morning, score: 95 }),
    session({ startedAt: morning, score: 92 }),
  ];
  const hours = Mind.hourProfile(sessions, { now: NOW, days: 30 });
  const answer = Mind.answer('امتى أحسن وقت أذاكر فيه؟', { hours: hours, language: 'ar' });
  assert.equal(answer.code, 'hours');
  assert.match(answer.title, /09:00/);
});

test('the mind normalizes hamza and Arabic spelling when reading questions', () => {
  const hours = Mind.hourProfile([
    session({ startedAt: new Date(2026, 2, 10, 9, 0, 0).getTime(), score: 95 }),
    session({ startedAt: new Date(2026, 2, 10, 9, 0, 0).getTime(), score: 92 }),
  ], { now: NOW, days: 30 });
  const answer = Mind.answer('أحسن وقت أذاكر فيه إمتى؟', { hours: hours, language: 'ar' });
  assert.equal(answer.code, 'hours');
});

test('overdue answers use the supplied reference date, not the device wall clock', () => {
  const answer = Mind.answer('هل عندي واجبات متأخرة؟', {
    tasks: [{ type: 'homework', title: 'واجب قريب', date: '2026-03-11' }],
    now: NOW,
    language: 'ar',
  });
  assert.equal(answer.code, 'no-late');
});

test('the mind says it has too little data instead of guessing', () => {
  const hours = Mind.hourProfile([], { now: NOW, days: 30 });
  const answer = Mind.answer('امتى أحسن وقت أذاكر فيه؟', { hours: hours, language: 'ar' });
  assert.equal(answer.code, 'no-hours');
  assert.equal(answer.confidence.level, 'low');
});

test('the default answer is the state of the day', () => {
  const answer = Mind.answer('عايز أعرف أعمل إيه', {
    advice: [{ title: 'واجب فات موعده' }],
    forecast: { items: [{}] },
    readiness: [],
    language: 'ar',
  });
  assert.equal(answer.code, 'summary');
  assert.match(answer.body, /واجب فات موعده/);
});

test('the confidence grows with the amount of evidence behind it', () => {
  assert.equal(Mind.confidenceFor(0).level, 'low');
  assert.equal(Mind.confidenceFor(5).level, 'medium');
  assert.equal(Mind.confidenceFor(30).level, 'high');
  assert.equal(Mind.confidenceLabel({ level: 'high' }, 'ar'), 'مؤكد');
});

test('a quick-start action is allowed only from an idle work timer', () => {
  assert.deepEqual(Mind.studySessionGate(null), { ok: true, reason: 'ready' });
  assert.deepEqual(Mind.studySessionGate({
    running: false, mode: 'work', total: 1500, remaining: 1500, loggedSec: 0,
  }), { ok: true, reason: 'ready' });
});

test('quick-start preserves a running timer instead of replacing it', () => {
  assert.deepEqual(Mind.studySessionGate({
    running: true, mode: 'work', total: 1500, remaining: 900, loggedSec: 600,
  }), { ok: false, reason: 'running' });
});

test('quick-start preserves a paused session that already has progress', () => {
  assert.deepEqual(Mind.studySessionGate({
    running: false, mode: 'work', total: 1500, remaining: 900, loggedSec: 600,
  }), { ok: false, reason: 'paused' });
});

test('quick-start does not replace the timer break phase', () => {
  assert.deepEqual(Mind.studySessionGate({
    running: false, mode: 'break', total: 300, remaining: 300, loggedSec: 0,
  }), { ok: false, reason: 'break' });
});

test('one box, two minds: questions stay questions even when they mention dates', () => {
  const route = Mind.routeQuestion('معاي كام وقت؟', { now: NOW, language: 'ar', subjects: [] });
  assert.equal(route.kind, 'question');
  const hour = Mind.routeQuestion('امتى أحسن وقت أذاكر فيه؟', { now: NOW, language: 'ar', subjects: [] });
  assert.equal(hour.kind, 'question');
  const priority = Mind.routeQuestion('ايه أهم حاجة دلوقتي؟', { now: NOW, language: 'ar', subjects: [] });
  assert.equal(priority.kind, 'question');
  const examQuestion = Mind.routeQuestion('امتحاني بكرة أعمل إيه؟', { now: NOW, language: 'ar', subjects: [] });
  assert.equal(examQuestion.kind, 'question');
  const existingExam = Mind.routeQuestion('عندي امتحان فيزياء الخميس', { now: NOW, language: 'ar', subjects: [] });
  assert.equal(existingExam.kind, 'question');
  const freeTime = Mind.routeQuestion('عندي كام وقت فاضي؟', { now: NOW, language: 'ar', subjects: [] });
  assert.equal(freeTime.kind, 'question');
});

test('one box, two minds: a sentence that writes goes to the command brain', () => {
  const subjects = [{ id: 's1', name: 'الفيزياء' }];
  const exam = Mind.routeQuestion('ضيف امتحان فيزياء الخميس الساعة 5', { now: NOW, language: 'ar', subjects });
  assert.equal(exam.kind, 'command');
  assert.equal(exam.intent, 'add-exam');
  const homework = Mind.routeQuestion('ضيف واجب رياضيات بكرة', { now: NOW, language: 'ar', subjects });
  assert.equal(homework.kind, 'command');
  assert.equal(homework.intent, 'add-homework');
  const prep = Mind.routeQuestion('جهزلي للامتحان', { now: NOW, language: 'ar', subjects });
  assert.equal(prep.kind, 'command');
  assert.equal(prep.intent, 'prep');
});

test('one box, two minds: an empty sentence asks nothing', () => {
  assert.equal(Mind.routeQuestion('', { now: NOW, language: 'ar' }).kind, 'none');
  assert.equal(Mind.routeQuestion('   ', { now: NOW, language: 'ar' }).kind, 'none');
});
