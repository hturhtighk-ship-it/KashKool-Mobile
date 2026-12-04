/* ==============================================================
   JS 39/v78 · Focus intelligence · session logic
   --------------------------------------------------------------
   Every function in this file is deterministic and free of DOM
   access, so the browser and the Node test suite run the exact
   same rules.

   A focus session records what was planned, what actually
   happened, and how focused it was. The rules are:

     score = 100
              - up to 25 points for finishing earlier than planned
              - up to 20 points for pausing more than once
              - up to 20 points for study-system steps left open
              - 15 points when the stated goal was not reached
              - 5 points when the goal was never answered

   The last two lines are why answering the goal question at the end
   of a round matters: the score moves when the learner says whether
   the goal was reached.

   A session counts as unproductive when it produced no real
   progress: no closed step, a missed goal, and far less time than
   planned.
   ============================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolFocusIntel = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_SHORTFALL_PENALTY = 25;
  var MAX_PAUSE_PENALTY = 20;
  var MAX_STEP_PENALTY = 20;
  var GOAL_PENALTY = 15;
  var GOAL_UNANSWERED_PENALTY = 5;
  var PAUSE_COST = 5;
  var UNPRODUCTIVE_RATIO = 0.25;
  var UNPRODUCTIVE_TIME_RATIO = 0.5;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function round1(value) {
    return Math.round(Number(value || 0) * 10) / 10;
  }

  function toNumber(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function dateKey(timestamp) {
    var d = new Date(timestamp);
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  /* The plan is captured when a work round starts. */
  function createPlan(input) {
    input = input || {};
    return {
      goal: String(input.goal == null ? '' : input.goal).trim(),
      subjectId: String(input.subjectId || ''),
      systemId: String(input.systemId || ''),
      plannedMinutes: round1(toNumber(input.plannedMinutes)),
      stepsPlanned: Math.max(0, Math.round(toNumber(input.stepsPlanned))),
      startedAt: toNumber(input.startedAt) || Date.now(),
    };
  }

  function scoreSession(session) {
    session = session || {};
    var planned = toNumber(session.plannedMinutes);
    var actual = toNumber(session.actualMinutes);
    var pauses = Math.max(0, Math.round(toNumber(session.pauses)));
    var stepsPlanned = Math.max(0, Math.round(toNumber(session.stepsPlanned)));
    var stepsDone = Math.max(0, Math.round(toNumber(session.stepsDone)));

    var shortfall = 0;
    if (planned > 0 && actual < planned) {
      shortfall = Math.min(MAX_SHORTFALL_PENALTY, Math.round(MAX_SHORTFALL_PENALTY * (1 - actual / planned)));
    }

    var pausePenalty = Math.min(MAX_PAUSE_PENALTY, PAUSE_COST * Math.max(0, pauses - 1));

    var stepPenalty = 0;
    if (stepsPlanned > 0) {
      stepPenalty = Math.min(MAX_STEP_PENALTY, Math.round(MAX_STEP_PENALTY * (1 - clamp(stepsDone / stepsPlanned, 0, 1))));
    }

    var goalPenalty = 0;
    if (session.goalHit === false) goalPenalty = GOAL_PENALTY;
    else if (session.goalHit !== true) goalPenalty = GOAL_UNANSWERED_PENALTY;

    var score = clamp(
      100 - shortfall - pausePenalty - stepPenalty - goalPenalty,
      0,
      100,
    );

    return {
      score: score,
      penalties: {
        shortfall: shortfall,
        pauses: pausePenalty,
        steps: stepPenalty,
        goal: goalPenalty,
      },
    };
  }

  /* Close a session. `outcome` carries what really happened. */
  function finishSession(plan, outcome) {
    outcome = outcome || {};
    var base = createPlan(plan);
    var session = {
      id: String(outcome.id || 'fs-' + base.startedAt + '-' + Math.floor(Math.random() * 1e6).toString(36)),
      goal: base.goal,
      subjectId: base.subjectId,
      systemId: base.systemId,
      plannedMinutes: base.plannedMinutes,
      stepsPlanned: base.stepsPlanned,
      startedAt: base.startedAt,
      endedAt: toNumber(outcome.endedAt) || Date.now(),
      actualMinutes: round1(toNumber(outcome.actualMinutes)),
      stepsDone: Math.max(0, Math.round(toNumber(outcome.stepsDone))),
      pauses: Math.max(0, Math.round(toNumber(outcome.pauses))),
      goalHit: outcome.goalHit === true ? true : outcome.goalHit === false ? false : null,
      state: 'done',
    };
    session.score = scoreSession(session).score;
    session.unproductive = isUnproductive(session);
    return session;
  }

  /* Re-score a session after the goal answer arrives. */
  function rescore(session) {
    if (!session) return session;
    var scored = scoreSession(session);
    session.score = scored.score;
    session.unproductive = isUnproductive(session);
    return session;
  }

  function isUnproductive(session) {
    session = session || {};
    var planned = toNumber(session.plannedMinutes);
    var actual = toNumber(session.actualMinutes);
    var stepsDone = Math.max(0, Math.round(toNumber(session.stepsDone)));
    var goalHit = session.goalHit;

    if (planned > 0 && actual < planned * UNPRODUCTIVE_RATIO) return true;
    if (stepsDone === 0 && goalHit !== true && planned > 0 && actual < planned * UNPRODUCTIVE_TIME_RATIO) return true;
    if (planned > 0 && actual <= 0 && stepsDone === 0) return true;
    return false;
  }

  function summarize(sessions, options) {
    options = options || {};
    var now = toNumber(options.now) || Date.now();
    var days = Math.max(1, Math.round(toNumber(options.days) || 14));
    var list = Array.isArray(sessions) ? sessions.filter(Boolean) : [];
    var from = now - days * 24 * 60 * 60 * 1000;

    var window = list.filter(function (s) {
      return toNumber(s.startedAt) >= from;
    });

    var planned = 0;
    var actual = 0;
    var scoreSum = 0;
    var unproductive = 0;
    var goalAnswered = 0;
    var goalHit = 0;
    var byDay = {};

    window.forEach(function (s) {
      planned += toNumber(s.plannedMinutes);
      actual += toNumber(s.actualMinutes);
      scoreSum += toNumber(s.score);
      if (s.unproductive) unproductive++;
      if (s.goalHit === true || s.goalHit === false) {
        goalAnswered++;
        if (s.goalHit === true) goalHit++;
      }
      var key = dateKey(toNumber(s.startedAt) || now);
      if (!byDay[key]) byDay[key] = { date: key, sessions: 0, planned: 0, actual: 0, scoreSum: 0 };
      byDay[key].sessions++;
      byDay[key].planned += toNumber(s.plannedMinutes);
      byDay[key].actual += toNumber(s.actualMinutes);
      byDay[key].scoreSum += toNumber(s.score);
    });

    var days_ = Object.keys(byDay)
      .sort()
      .map(function (key) {
        var d = byDay[key];
        return {
          date: d.date,
          sessions: d.sessions,
          planned: round1(d.planned),
          actual: round1(d.actual),
          score: d.sessions ? Math.round(d.scoreSum / d.sessions) : 0,
        };
      });

    return {
      days: days,
      sessions: window.length,
      plannedMinutes: round1(planned),
      actualMinutes: round1(actual),
      ratio: planned > 0 ? round1(actual / planned) : 0,
      averageScore: window.length ? Math.round(scoreSum / window.length) : 0,
      unproductive: unproductive,
      productive: window.length - unproductive,
      goalAnswered: goalAnswered,
      goalHit: goalHit,
      goalHitRate: goalAnswered ? round1(goalHit / goalAnswered) : 0,
      byDay: days_,
    };
  }

  /* ---- browser side ---------------------------------------------------- */

  var $ = function (id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
  };

  function accountId() {
    try {
      return localStorage.getItem('kashkool.active.account.v1') || 'default';
    } catch (e) {
      return 'default';
    }
  }

  function loadSessions() {
    try {
      var raw = localStorage.getItem('kashkool.focus.sessions.v1.' + accountId());
      var list = JSON.parse(raw || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function language() {
    return typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ar';
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function renderInsights() {
    var host = $('kkFocusStats');
    if (!host) return;
    var lang = language();
    var en = lang === 'en';
    var summary = summarize(loadSessions(), { days: 14, now: Date.now() });

    function cell(value, note) {
      return '<div class="kk-sync-cell"><b data-sync-value>' + esc(value) + '</b><span data-sync-note>' + esc(note) + '</span></div>';
    }

    if (!summary.sessions) {
      host.innerHTML =
        '<div class="kk-sync-empty">' +
        (en
          ? 'No focus round recorded yet. Start a session and the analysis appears here.'
          : 'لسه مفيش جلسة تركيز متسجلة. ابدأ جلسة وهيتظهر التحليل هنا.') +
        '</div>';
      var empty = $('kkFocusDays');
      if (empty) empty.innerHTML = '';
      return;
    }

    host.innerHTML =
      cell(String(summary.sessions), en ? 'focus rounds' : 'جلسة تركيز') +
      cell(String(summary.plannedMinutes), en ? 'minutes planned' : 'دقيقة مخططة') +
      cell(String(summary.actualMinutes), en ? 'minutes actually spent' : 'دقيقة فعلية') +
      cell(String(summary.averageScore), en ? 'average focus score' : 'متوسط تقييم التركيز') +
      cell(
        String(summary.unproductive),
        en ? 'rounds without real progress' : 'جلسة بدون تقدم فعلي',
      ) +
      cell(
        summary.goalHitRate ? Math.round(summary.goalHitRate * 100) + '%' : '—',
        en ? 'goal reached' : 'نسبة تحقيق الهدف',
      );

    var days = $('kkFocusDays');
    if (!days) return;
    var rows = summary.byDay.slice(-7);
    if (!rows.length) {
      days.innerHTML = '';
      return;
    }
    days.innerHTML = rows
      .map(function (day) {
        var percent = day.planned > 0 ? Math.max(2, Math.min(100, Math.round((day.actual / day.planned) * 100))) : 0;
        return (
          '<div class="kk-focus-day"><span class="kk-focus-day__date">' +
          esc(day.date) +
          '</span><span class="kk-focus-day__bar"><i style="width:' +
          percent +
          '%"></i></span><span class="kk-focus-day__value">' +
          esc(day.actual + '/' + day.planned) +
          '</span><span class="kk-focus-day__score">' +
          esc(day.score) +
          '</span></div>'
        );
      })
      .join('');
  }

  function bindInsights() {
    var view = $('view-settings');
    if (view && typeof MutationObserver === 'function') {
      new MutationObserver(function () {
        if (!view.hidden) renderInsights();
      }).observe(view, { attributes: true, attributeFilter: ['hidden'] });
    }
    try {
      new MutationObserver(function (changes) {
        if (changes.some(function (change) { return change.attributeName === 'lang'; })) renderInsights();
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    } catch (e) {}
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindInsights);
    else bindInsights();
    document.addEventListener('kashkool:focus-session', renderInsights);
  }

  return {
    createPlan: createPlan,
    scoreSession: scoreSession,
    finishSession: finishSession,
    rescore: rescore,
    isUnproductive: isUnproductive,
    summarize: summarize,
    dateKey: dateKey,
    renderInsights: renderInsights,
    loadSessions: loadSessions,
    limits: {
      MAX_SHORTFALL_PENALTY: MAX_SHORTFALL_PENALTY,
      MAX_PAUSE_PENALTY: MAX_PAUSE_PENALTY,
      MAX_STEP_PENALTY: MAX_STEP_PENALTY,
      GOAL_PENALTY: GOAL_PENALTY,
      GOAL_UNANSWERED_PENALTY: GOAL_UNANSWERED_PENALTY,
    },
  };
});
