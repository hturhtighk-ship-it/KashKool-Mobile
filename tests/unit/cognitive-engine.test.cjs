'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../../assets/js/45-v86-cognitive-engine.js');

test('aggregates every supported local information source', () => {
  const result = Engine.aggregate({
    subjects: [{ id: 'math', name: 'Math' }], entries: [{}],
    homework: [{ subjectId: 'math', done: false }, { subjectId: 'math', done: true }],
    exams: [{ subjectId: 'math' }], notes: [{}], links: [{}], flashcards: [{}],
    sessions: [{ subjectId: 'math', actualMinutes: 45, score: 80, startedAt: 1000 }],
    studyStats: [{ minutes: 45, at: 1000 }], promises: [{}],
  }, { now: 1000 });
  assert.equal(result.totals.records, 11);
  assert.equal(result.totals.studyMinutes, 45);
  assert.equal(result.bySubject[0].averageScore, 80);
});

test('robust mean resists a single extreme outlier', () => {
  assert.equal(Engine.robustMean([70, 72, 74, 73, 1000]), 72.25);
});

test('linear trend returns direction and fit strength', () => {
  const trend = Engine.linearTrend([{ x: 1, y: 50 }, { x: 2, y: 60 }, { x: 3, y: 70 }]);
  assert.equal(trend.slope, 10);
  assert.equal(trend.strength, 1);
});

test('calculation produces bounded readiness and probability', () => {
  const data = {
    homework: [{ done: true }, { done: true }, { done: false }],
    sessions: [
      { plannedMinutes: 30, actualMinutes: 35, score: 75, goalHit: true, startedAt: 1000 },
      { plannedMinutes: 30, actualMinutes: 30, score: 85, goalHit: true, startedAt: 2000 },
      { plannedMinutes: 30, actualMinutes: 40, score: 80, goalHit: false, startedAt: 3000 },
    ],
  };
  const result = Engine.build(data, { now: 3000 }).analytics;
  assert.ok(result.readiness >= 0 && result.readiness <= 100);
  assert.ok(result.goalProbability >= 0 && result.goalProbability <= 1);
  assert.equal(result.completion.done, 2);
  assert.equal(result.completion.open, 1);
});

test('empty data never emits NaN or Infinity', () => {
  const result = Engine.build({}, { now: 1 });
  const text = JSON.stringify(result);
  assert.equal(text.includes('NaN'), false);
  assert.equal(text.includes('Infinity'), false);
});
