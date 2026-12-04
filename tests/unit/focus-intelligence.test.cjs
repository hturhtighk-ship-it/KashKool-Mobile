'use strict';

/*
 * KashKool — focus intelligence tests
 * -----------------------------------
 * These run on the Node test runner that ships with Node, so they
 * work on a fresh checkout with no install step:
 *
 *   npm test
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const FocusIntel = require('../../assets/js/39-v78-focus-intelligence.js');

test('a completed round with nothing against it scores 100', () => {
  const scored = FocusIntel.scoreSession({
    plannedMinutes: 25,
    actualMinutes: 25,
    stepsPlanned: 4,
    stepsDone: 4,
    pauses: 0,
    goalHit: true,
  });
  assert.equal(scored.score, 100);
  assert.equal(scored.penalties.shortfall, 0);
  assert.equal(scored.penalties.pauses, 0);
  assert.equal(scored.penalties.steps, 0);
  assert.equal(scored.penalties.goal, 0);
});

test('finishing early costs points, and never more than the cap', () => {
  const half = FocusIntel.scoreSession({ plannedMinutes: 20, actualMinutes: 10, goalHit: true });
  assert.equal(half.penalties.shortfall, 13);
  assert.equal(half.score, 87);

  const almostNothing = FocusIntel.scoreSession({ plannedMinutes: 40, actualMinutes: 0, goalHit: true });
  assert.equal(almostNothing.penalties.shortfall, 25);
  assert.equal(almostNothing.score, 75);
});

test('the first pause is free, later pauses are not', () => {
  const one = FocusIntel.scoreSession({ plannedMinutes: 25, actualMinutes: 25, pauses: 1 });
  assert.equal(one.penalties.pauses, 0);

  const four = FocusIntel.scoreSession({ plannedMinutes: 25, actualMinutes: 25, pauses: 4 });
  assert.equal(four.penalties.pauses, 15);

  const many = FocusIntel.scoreSession({ plannedMinutes: 25, actualMinutes: 25, pauses: 30 });
  assert.equal(many.penalties.pauses, 20);
});

test('open steps lower the score, up to the cap', () => {
  const half = FocusIntel.scoreSession({
    plannedMinutes: 25,
    actualMinutes: 25,
    stepsPlanned: 4,
    stepsDone: 2,
    goalHit: true,
  });
  assert.equal(half.penalties.steps, 10);
  assert.equal(half.score, 90);

  const none = FocusIntel.scoreSession({
    plannedMinutes: 25,
    actualMinutes: 25,
    stepsPlanned: 8,
    stepsDone: 0,
    goalHit: true,
  });
  assert.equal(none.penalties.steps, 20);
});

test('a missed goal costs 15 points, an unanswered goal costs 5', () => {
  assert.equal(
    FocusIntel.scoreSession({ plannedMinutes: 25, actualMinutes: 25, goalHit: false }).penalties.goal,
    15,
  );
  assert.equal(
    FocusIntel.scoreSession({ plannedMinutes: 25, actualMinutes: 25, goalHit: null }).penalties.goal,
    5,
  );
  assert.equal(
    FocusIntel.scoreSession({ plannedMinutes: 25, actualMinutes: 25, goalHit: true }).penalties.goal,
    0,
  );
});

test('a short round with no closed step counts as unproductive', () => {
  assert.equal(
    FocusIntel.isUnproductive({ plannedMinutes: 30, actualMinutes: 4, stepsDone: 0, goalHit: null }),
    true,
  );
  assert.equal(
    FocusIntel.isUnproductive({ plannedMinutes: 30, actualMinutes: 25, stepsDone: 3, goalHit: true }),
    false,
  );
  assert.equal(
    FocusIntel.isUnproductive({ plannedMinutes: 30, actualMinutes: 25, stepsDone: 0, goalHit: true }),
    false,
  );
});

test('finishing a session records what was planned and what happened', () => {
  const plan = FocusIntel.createPlan({
    goal: '  finish chapter three  ',
    subjectId: 'math',
    systemId: 'exam-prep',
    plannedMinutes: 25,
    stepsPlanned: 5,
    startedAt: 1000,
  });
  assert.equal(plan.goal, 'finish chapter three');

  const session = FocusIntel.finishSession(plan, {
    id: 'fs-1000',
    actualMinutes: 24,
    stepsDone: 4,
    pauses: 2,
    endedAt: 2000,
  });

  assert.equal(session.id, 'fs-1000');
  assert.equal(session.plannedMinutes, 25);
  assert.equal(session.actualMinutes, 24);
  assert.equal(session.stepsDone, 4);
  assert.equal(session.pauses, 2);
  assert.equal(session.goalHit, null);
  assert.equal(session.state, 'done');
  assert.ok(session.score < 100 && session.score > 50);
});

test('answering the goal question re-scores the stored session', () => {
  const session = FocusIntel.finishSession(
    FocusIntel.createPlan({ plannedMinutes: 25, startedAt: 1 }),
    { actualMinutes: 25, stepsDone: 2, stepsPlanned: 2, endedAt: 2 },
  );
  const before = session.score;
  assert.equal(before, 95); // everything was done, but the goal was never answered

  session.goalHit = false;
  FocusIntel.rescore(session);
  assert.equal(session.score, 85); // the missed goal costs the full 15 points

  session.goalHit = true;
  FocusIntel.rescore(session);
  assert.equal(session.score, 100); // reaching the goal clears the goal penalty
  assert.equal(session.score, before + 5);
});

test('the summary separates planned time from real time', () => {
  const now = new Date(2026, 2, 10, 20, 0, 0).getTime();
  const sessions = [
    {
      startedAt: now - 3600000,
      plannedMinutes: 25,
      actualMinutes: 25,
      score: 90,
      unproductive: false,
      goalHit: true,
    },
    {
      startedAt: now - 7200000,
      plannedMinutes: 50,
      actualMinutes: 20,
      score: 55,
      unproductive: true,
      goalHit: false,
    },
  ];

  const summary = FocusIntel.summarize(sessions, { days: 14, now });
  assert.equal(summary.sessions, 2);
  assert.equal(summary.plannedMinutes, 75);
  assert.equal(summary.actualMinutes, 45);
  assert.equal(summary.ratio, 0.6);
  assert.equal(summary.averageScore, 73);
  assert.equal(summary.unproductive, 1);
  assert.equal(summary.productive, 1);
  assert.equal(summary.goalHitRate, 0.5);
  assert.equal(summary.byDay.length, 1);
  assert.equal(summary.byDay[0].planned, 75);
  assert.equal(summary.byDay[0].actual, 45);
});

test('sessions older than the window are left out of the summary', () => {
  const now = new Date(2026, 2, 10, 20, 0, 0).getTime();
  const old = { startedAt: now - 30 * 24 * 3600000, plannedMinutes: 25, actualMinutes: 25, score: 100 };
  const summary = FocusIntel.summarize([old], { days: 14, now });
  assert.equal(summary.sessions, 0);
  assert.equal(summary.averageScore, 0);
});

test('the date key follows the local calendar', () => {
  assert.equal(FocusIntel.dateKey(new Date(2026, 0, 5, 23, 30).getTime()), '2026-01-05');
  assert.equal(FocusIntel.dateKey(new Date(2026, 11, 31, 0, 1).getTime()), '2026-12-31');
});
