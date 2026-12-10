'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../../assets/js/45-v86-cognitive-engine.js');

test('aggregates all local study sources without changing their contents', () => {
  const source = {
    subjects: [{ id: 'math', name: 'Math' }],
    entries: [{}],
    homework: [
      { subjectId: 'math', done: false },
      { subjectId: 'math', done: true }
    ],
    exams: [{ subjectId: 'math' }],
    notes: [{}],
    links: [{}],
    flashcards: [{}],
    sessions: [{ subjectId: 'math', actualMinutes: 45, score: 80, startedAt: 1000 }],
    studyStats: [{ minutes: 45, at: 1000 }],
    promises: [{}]
  };
  const before = JSON.stringify(source);
  const result = Engine.aggregate(source, { now: 1000 });
  assert.equal(result.totals.records, 11);
  assert.equal(result.totals.studyMinutes, 45);
  assert.equal(result.totals.openHomework, 1);
  assert.equal(result.totals.completedHomework, 1);
  assert.equal(result.bySubject[0].averageScore, 80);
  assert.equal(JSON.stringify(source), before, 'aggregation must not mutate app data');
});

test('robust mean resists one extreme focus-score outlier', () => {
  assert.equal(Engine.robustMean([70, 72, 74, 73, 1000]), 72.25);
});

test('linear trend uses session order rather than raw millisecond timestamps', () => {
  const trend = Engine.linearTrend([
    { x: 0, y: 50 },
    { x: 1, y: 60 },
    { x: 2, y: 70 }
  ]);
  assert.equal(trend.slope, 10);
  assert.equal(trend.strength, 1);
});

test('analytics returns bounded study, consistency and goal measurements', () => {
  const now = new Date(2026, 2, 10, 12, 0).getTime();
  const data = {
    homework: [{ done: true }, { done: true }, { done: false }],
    sessions: [
      { plannedMinutes: 30, actualMinutes: 35, score: 75, goalHit: true, startedAt: now - 2 * 86400000 },
      { plannedMinutes: 30, actualMinutes: 30, score: 85, goalHit: true, startedAt: now - 86400000 },
      { plannedMinutes: 30, actualMinutes: 40, score: 80, goalHit: false, startedAt: now }
    ]
  };
  const result = Engine.build(data, { now }).analytics;
  assert.ok(Number.isFinite(result.readiness) && result.readiness >= 0 && result.readiness <= 100);
  assert.ok(result.consistency.activeDays7 >= 1 && result.consistency.activeDays7 <= 7);
  assert.equal(result.consistency.sessions7, 3);
  assert.equal(result.completion.done, 2);
  assert.equal(result.completion.open, 1);
  assert.equal(result.goals.answered, 3);
  assert.ok(result.goals.probability >= 0 && result.goals.probability <= 1);
  assert.equal(result.focus.samples, 3);
  assert.equal(result.focus.trend.slope, 2.5);
});

test('goal probability stays finite with very large histories', () => {
  const value = Engine.betaProbability(20000, 16000, 0.6);
  assert.ok(Number.isFinite(value));
  assert.ok(value >= 0 && value <= 1);
});

test('empty or malformed data never leaks NaN or Infinity', () => {
  const result = Engine.build({
    sessions: [null, { score: 'broken', actualMinutes: Infinity, startedAt: 'not-a-date' }],
    homework: [null, { done: false }]
  }, { now: 1 });
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('NaN'), false);
  assert.equal(serialized.includes('Infinity'), false);
  assert.ok(result.analytics.confidence >= 0 && result.analytics.confidence <= 1);
});
