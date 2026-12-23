'use strict';

/*
 * KashKool — the brain tests
 * --------------------------
 * The brain reads one sentence and proposes a change. These tests pin
 * what it understands, what it calculates, and the promise that it
 * never writes anything by itself.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const Advisor = require('../../assets/js/42-v78-advisor.js');
const Brain = require('../../assets/js/43-v79-brain.js');

// Tuesday 10 March 2026, 09:00 local time.
const NOW = new Date(2026, 2, 10, 9, 0, 0);
const TUESDAY = Advisor.dayIndex(NOW);
const SUBJECTS = [
  { id: 's1', name: 'الفيزياء' },
  { id: 's2', name: 'الرياضيات' },
];

function parse(text) {
  return Brain.parseCommand(text, { now: NOW, subjects: SUBJECTS });
}

function emptyData(extra) {
  return Object.assign({ subjects: SUBJECTS, entries: [], homework: [], exams: [] }, extra || {});
}

test('an exam sentence becomes a dated exam with its subject and hour', () => {
  const command = parse('ضيف امتحان فيزياء الخميس الساعة 5');
  assert.equal(command.intent, 'add-exam');
  assert.equal(command.date, '2026-03-12');
  assert.equal(command.from, '17:00');
  assert.equal(command.subjectId, 's1');
  assert.equal(command.title, 'امتحان فيزياء');
  assert.deepEqual(command.missing, []);
});

test('an hour with no period is read by the school day and flagged as a guess', () => {
  assert.equal(parse('ضيف امتحان فيزياء الخميس الساعة 5').ambiguousTime, true);
  const sure = parse('اضف اجتماع الساعة 9 صباحا بعد بكرة ساعتين');
  assert.equal(sure.from, '09:00');
  assert.equal(sure.to, '11:00');
  assert.equal(sure.date, '2026-03-12');
  assert.equal(sure.ambiguousTime, false);
});

test('Arabic-Indic digits, ranges and the spoken ways to say a day are understood', () => {
  const range = parse('عندي حصة من ٤ ل ٦ يوم الأحد');
  assert.equal(range.intent, 'add-appointment');
  assert.equal(range.from, '16:00');
  assert.equal(range.to, '18:00');
  assert.equal(range.date, '2026-03-15');
  assert.equal(range.dayIndex, 1);
  assert.equal(parse('ضيف واجب رياضيات بكرة').date, '2026-03-11');
  assert.equal(parse('ضيف واجب رياضيات بعد بكرة').date, '2026-03-12');
  assert.equal(parse('عندي امتحان فيزياء بعد 3 ايام').date, '2026-03-13');
  assert.equal(parse('ضيف امتحان الرياضيات 15/3').date, '2026-03-15');
});

test('the same weekday is today, and "الجاي" means the next one', () => {
  assert.equal(parse('ضيف واجب رياضيات الثلاثاء').date, '2026-03-10');
  assert.equal(parse('ضيف واجب رياضيات الثلاثاء الجاي').date, '2026-03-17');
});

test('a dated "add" sentence with a prep word is an appointment, not a checklist', () => {
  assert.equal(parse('ضيف مراجعة الثلاثاء الجاي الساعة 7 مساء').intent, 'add-appointment');
  assert.equal(parse('جهزلي للامتحان').intent, 'prep');
});

test('questions are routed to the right answer', () => {
  assert.equal(parse('ايه أهم حاجة دلوقتي؟').intent, 'priority');
  assert.equal(parse('وقتي فاضي امتى؟').intent, 'free-time');
  assert.equal(parse('عندي كام وقت فاضي؟').intent, 'free-time');
  assert.equal(parse('الأسبوع زحمة؟').intent, 'forecast');
  assert.equal(parse('خطة النهارده').intent, 'plan-day');
  assert.equal(parse('بلا بلا بلا').intent, 'unknown');
  assert.equal(parse('').intent, 'unknown');
});

test('having an exam is not the same as asking the brain to create one', () => {
  const existing = parse('عندي امتحان فيزياء الخميس');
  assert.equal(existing.intent, 'unknown');
  assert.equal(existing.date, '2026-03-12');
  const answer = Brain.ask('عندي امتحان فيزياء الخميس', { data: emptyData(), now: NOW });
  assert.equal(answer.proposal, null);
  assert.equal(parse('ضيف امتحان فيزياء الخميس').intent, 'add-exam');
  assert.equal(parse('عندي حصة من 4 ل 6 يوم الأحد').intent, 'add-appointment');
});

test('invalid ISO dates are not silently rolled into a different calendar day', () => {
  const command = parse('ضيف واجب رياضيات 2026-02-31');
  assert.equal(command.intent, 'add-homework');
  assert.equal(command.date, '');
  assert.deepEqual(command.missing, ['date']);
});

test('a task with no date says what is missing instead of guessing', () => {
  const command = parse('ضيف واجب فيزياء');
  assert.equal(command.intent, 'add-homework');
  assert.deepEqual(command.missing, ['date']);
  const answer = Brain.ask('ضيف واجب فيزياء', { data: emptyData(), now: NOW });
  assert.equal(answer.ok, false);
  assert.equal(answer.proposal, null);
});

test('the grade calculator says what the rest of the course must bring', () => {
  const tooFar = Brain.gradeNeeded({ components: [{ score: 70, max: 100, weight: 40 }], target: 90 });
  assert.equal(tooFar.earned, 28);
  assert.equal(tooFar.remainingWeight, 60);
  assert.equal(tooFar.needed, 103.3);
  assert.equal(tooFar.status, 'impossible');

  const hard = Brain.gradeNeeded({ components: [{ score: 80, max: 100, weight: 40 }], target: 90 });
  assert.equal(hard.needed, 96.7);
  assert.equal(hard.status, 'hard');

  const fine = Brain.gradeNeeded({ components: [{ score: 90, max: 100, weight: 40 }], target: 70 });
  assert.equal(fine.needed, 56.7);
  assert.equal(fine.status, 'reachable');

  const secured = Brain.gradeNeeded({ components: [{ score: 100, max: 100, weight: 100 }], target: 90 });
  assert.equal(secured.status, 'secured');
  assert.equal(Brain.gradeNeeded({ components: [{ score: 10, max: 20, weight: 100 }], target: 90 }).status, 'impossible');
});

test('a mark above the maximum cannot buy more than its weight', () => {
  const result = Brain.gradeNeeded({ components: [{ score: 150, max: 100, weight: 50 }], target: 60 });
  assert.equal(result.earned, 50);
});

test('the grade sentence is understood and answered', () => {
  const answer = Brain.ask('جبت 80 من 100 وزنها 40 وعايز 90', { data: emptyData(), now: NOW });
  assert.equal(answer.intent, 'grade-target');
  assert.equal(answer.grade.status, 'hard');
  assert.equal(answer.proposal, null);
});

test('the forecast puts homework and exam preparation on the right days', () => {
  const tasks = Advisor.collectTasks(
    emptyData({
      homework: [
        { id: 'h1', due: '2026-03-12', title: 'واجب أ', subjectId: 's1' },
        { id: 'h2', due: '2026-03-12', title: 'واجب ب', subjectId: 's2' },
        { id: 'h3', due: '2026-03-12', title: 'واجب ج', subjectId: 's2' },
        { id: 'h4', due: '2026-03-12', title: 'واجب د', subjectId: 's2' },
      ],
      exams: [{ id: 'x1', title: 'امتحان', date: '2026-03-13', subjectId: 's1' }],
    }),
    { now: NOW },
  );
  const week = Brain.forecastWeek(tasks, { now: NOW, capacityMinutes: 180 });
  assert.equal(week.days.length, 7);
  const thursday = week.days[2];
  assert.equal(thursday.date, '2026-03-12');
  assert.equal(thursday.due, 180);
  assert.ok(thursday.prep > 0, 'the day before the exam carries preparation');
  assert.equal(week.days[3].fixed, 60, 'the exam itself is a fixed block');
  assert.ok(['heavy', 'overloaded'].includes(thursday.level));
  assert.equal(week.heaviest.date, '2026-03-12');
});

test('work on a heavy day is offered an earlier, lighter day, and never a day that has passed', () => {
  const tasks = Advisor.collectTasks(
    emptyData({
      homework: [
        { id: 'h1', due: '2026-03-12', title: 'واجب أ' },
        { id: 'h2', due: '2026-03-12', title: 'واجب ب' },
        { id: 'h3', due: '2026-03-12', title: 'واجب ج' },
      ],
    }),
    { now: NOW },
  );
  const week = Brain.forecastWeek(tasks, { now: NOW, capacityMinutes: 120 });
  assert.ok(week.moves.length > 0);
  week.moves.forEach((move) => {
    assert.ok(move.toOffset >= 0 && move.toOffset < move.fromOffset);
    assert.ok(move.toDate < '2026-03-12');
  });
});

test('an exam gets a checklist spread over the days that are left, ending the day before', () => {
  const prep = Brain.prepChecklist({ id: 'x1', type: 'exam', title: 'امتحان فيزياء', date: '2026-03-17' }, { now: NOW });
  assert.equal(prep.daysLeft, 7);
  assert.ok(prep.steps.length >= 6);
  assert.equal(prep.steps[0].dayOffset, 0);
  assert.equal(prep.steps[prep.steps.length - 1].date, '2026-03-16');
  prep.steps.forEach((step) => assert.ok(step.dayOffset >= 0 && step.dayOffset < prep.daysLeft));
  assert.equal(prep.total, prep.steps.reduce((sum, step) => sum + step.minutes, 0));
});

test('an exam tomorrow keeps only the quick review, and an exam that passed gets nothing', () => {
  const tight = Brain.prepChecklist({ id: 'x1', type: 'exam', title: 'امتحان', date: '2026-03-11' }, { now: NOW });
  assert.equal(tight.status, 'tight');
  assert.deepEqual(tight.steps.map((step) => step.stepId), ['mistakes', 'cards', 'final']);
  assert.equal(Brain.prepChecklist({ id: 'x2', type: 'exam', title: 'مضى', date: '2026-03-01' }, { now: NOW }).status, 'passed');
  assert.equal(Brain.prepChecklist({ id: 'x3', type: 'exam', title: 'بلا تاريخ' }, { now: NOW }).status, 'no-date');
});

test('free slots sit between the lessons, and never start before now', () => {
  const tasks = Advisor.collectTasks(
    emptyData({
      entries: [
        { id: 'e1', day: TUESDAY, from: '10:00', to: '11:00', title: 'رياضيات' },
        { id: 'e2', day: TUESDAY, from: '14:00', to: '15:30', title: 'فيزياء' },
      ],
    }),
    { now: NOW },
  );
  const slots = Brain.freeSlots(tasks, { now: NOW, minutes: 60 });
  assert.deepEqual(slots[0], { from: '09:00', to: '10:00', minutes: 60 });
  assert.deepEqual(slots[1], { from: '11:00', to: '14:00', minutes: 180 });
  assert.deepEqual(slots[2], { from: '15:30', to: '23:00', minutes: 450 });
  const late = Brain.freeSlots(tasks, { now: new Date(2026, 2, 10, 12, 10, 0), minutes: 60 });
  assert.equal(late[0].from, '12:15');
});

test('an appointment that overlaps a lesson is flagged, and a free slot is offered instead', () => {
  const data = emptyData({
    entries: [{ id: 'e1', day: TUESDAY, from: '16:00', to: '17:00', title: 'رياضيات' }],
  });
  const answer = Brain.ask('عندي حصة من 4 ل 6 النهارده', { data, now: NOW });
  assert.equal(answer.intent, 'add-appointment');
  assert.ok(answer.warnings.some((w) => w.includes('رياضيات')));
  assert.ok(answer.lines.length > 0);
  assert.equal(answer.proposal.actions.length, 1, 'the proposal is still there for the learner to decide');
});

test('the brain never writes by itself: ask returns a proposal, execute is a separate step', () => {
  const written = [];
  const core = {
    addExam: (payload) => (written.push(['exam', payload]), true),
    addHomework: (payload) => (written.push(['homework', payload]), true),
    addScheduleEntry: (payload) => (written.push(['entry', payload]), true),
  };
  const answer = Brain.ask('ضيف امتحان فيزياء الخميس الساعة 5', { data: emptyData(), now: NOW });
  assert.equal(written.length, 0);
  assert.deepEqual(answer.proposal.actions[0], {
    type: 'add-exam',
    payload: { title: 'امتحان فيزياء', subjectId: 's1', date: '2026-03-12', time: '17:00' },
  });
  assert.equal(Brain.execute(answer.proposal, core), 1);
  assert.equal(written.length, 1);
  assert.equal(Brain.execute(null, core), 0);
  assert.equal(Brain.execute(answer.proposal, null), 0);
});

test('a record that already exists is not proposed twice', () => {
  const data = emptyData({ exams: [{ id: 'x1', title: 'امتحان فيزياء', date: '2026-03-12', subjectId: 's1' }] });
  const answer = Brain.ask('ضيف امتحان فيزياء الخميس الساعة 5', { data, now: NOW });
  assert.equal(answer.proposal, null);
  assert.ok(answer.warnings.length > 0);
});

test('the prep sentence proposes dated homework for the nearest exam of the subject', () => {
  const data = emptyData({
    exams: [
      { id: 'x1', title: 'امتحان فيزياء', date: '2026-03-17', subjectId: 's1' },
      { id: 'x2', title: 'امتحان رياضيات', date: '2026-03-12', subjectId: 's2' },
    ],
  });
  const answer = Brain.ask('جهزلي لامتحان الفيزياء', { data, now: NOW });
  assert.equal(answer.intent, 'prep');
  assert.ok(answer.headline.includes('فيزياء'));
  assert.ok(answer.proposal.actions.length >= 6);
  answer.proposal.actions.forEach((action) => {
    assert.equal(action.type, 'add-homework');
    assert.ok(action.payload.due >= '2026-03-10' && action.payload.due < '2026-03-17');
  });
});

test('the priority answer names the most important task and why', () => {
  const data = emptyData({
    homework: [
      { id: 'h1', due: '2026-03-20', title: 'واجب بعيد', subjectId: 's1' },
      { id: 'h2', due: '2026-03-09', title: 'واجب فات', subjectId: 's2' },
    ],
  });
  const answer = Brain.ask('ايه أهم حاجة دلوقتي؟', { data, now: NOW });
  assert.ok(answer.headline.includes('واجب فات'));
  assert.ok(answer.lines[0].reason.length > 0);
});

test('English sentences work for the basics', () => {
  const command = Brain.parseCommand('add exam physics friday', { now: NOW, subjects: [] });
  assert.equal(command.intent, 'add-exam');
  assert.equal(command.date, '2026-03-13');
  const answer = Brain.ask('what is most important', { data: emptyData(), now: NOW, language: 'en' });
  assert.equal(typeof answer.headline, 'string');
});

test('garbage input never throws', () => {
  ['', '   ', '؟؟؟', '12345', '5/99', 'من ل', null, undefined].forEach((input) => {
    assert.doesNotThrow(() => Brain.ask(input, { data: emptyData(), now: NOW }));
  });
  assert.doesNotThrow(() => Brain.ask('ضيف امتحان بكرة', {}));
});

test('a guessed hour is always shown to the learner, for exams as well as appointments', () => {
  const guessed = Brain.ask('ضيف امتحان فيزياء الخميس الساعة 5', { data: emptyData(), now: NOW });
  assert.ok(guessed.warnings.some((w) => w.includes('17:00')));
  const sure = Brain.ask('ضيف امتحان فيزياء الخميس الساعة 5 مساء', { data: emptyData(), now: NOW });
  assert.equal(sure.warnings.length, 0);
});
