/* KashKool v86: pure on-device aggregation and cognitive analytics. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolCognitiveEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function number(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : (fallback == null ? 0 : fallback);
  }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function round(value, digits) {
    var p = Math.pow(10, digits == null ? 2 : digits);
    return Math.round(number(value) * p) / p;
  }
  function mean(values, weights) {
    var total = 0, weight = 0;
    (values || []).forEach(function (value, i) {
      var n = Number(value), w = weights ? Math.max(0, number(weights[i])) : 1;
      if (!isFinite(n) || !w) return;
      total += n * w; weight += w;
    });
    return weight ? total / weight : 0;
  }
  function variance(values, weights) {
    var m = mean(values, weights), total = 0, weight = 0;
    (values || []).forEach(function (value, i) {
      var n = Number(value), w = weights ? Math.max(0, number(weights[i])) : 1;
      if (!isFinite(n) || !w) return;
      total += Math.pow(n - m, 2) * w; weight += w;
    });
    return weight ? total / weight : 0;
  }
  function median(values) {
    var list = (values || []).map(Number).filter(isFinite).sort(function (a, b) { return a - b; });
    if (!list.length) return 0;
    var m = Math.floor(list.length / 2);
    return list.length % 2 ? list[m] : (list[m - 1] + list[m]) / 2;
  }
  function robustMean(values) {
    var list = (values || []).map(Number).filter(isFinite);
    if (list.length < 4) return mean(list);
    var center = median(list);
    var deviations = list.map(function (v) { return Math.abs(v - center); });
    var mad = median(deviations) || 1;
    var clean = list.filter(function (v) { return Math.abs(v - center) <= 3 * mad; });
    return mean(clean.length ? clean : list);
  }
  function linearTrend(points) {
    var list = (points || []).filter(function (p) { return p && isFinite(Number(p.x)) && isFinite(Number(p.y)); });
    if (list.length < 2) return { slope: 0, intercept: list.length ? number(list[0].y) : 0, strength: 0, samples: list.length };
    var xs = list.map(function (p) { return number(p.x); });
    var ys = list.map(function (p) { return number(p.y); });
    var mx = mean(xs), my = mean(ys), covariance = 0, spread = 0;
    list.forEach(function (p) { covariance += (number(p.x) - mx) * (number(p.y) - my); spread += Math.pow(number(p.x) - mx, 2); });
    var slope = spread ? covariance / spread : 0;
    var predicted = xs.map(function (x) { return my + slope * (x - mx); });
    var residual = ys.reduce(function (s, y, i) { return s + Math.pow(y - predicted[i], 2); }, 0);
    var total = ys.reduce(function (s, y) { return s + Math.pow(y - my, 2); }, 0);
    return { slope: round(slope, 4), intercept: round(my - slope * mx, 2), strength: round(total ? clamp(1 - residual / total, 0, 1) : 0, 3), samples: list.length };
  }
  function entropy(counts) {
    var values = (counts || []).map(function (v) { return Math.max(0, number(v)); });
    var total = values.reduce(function (s, v) { return s + v; }, 0);
    if (!total) return 0;
    return round(values.reduce(function (s, v) { if (!v) return s; var p = v / total; return s - p * (Math.log(p) / Math.log(2)); }, 0), 3);
  }
  function betaProbability(successes, failures, threshold) {
    var a = Math.max(0, number(successes)) + 1;
    var b = Math.max(0, number(failures)) + 1;
    var target = clamp(number(threshold, 0.5), 0, 1);
    var samples = 240, area = 0, total = 0;
    for (var i = 0; i <= samples; i++) {
      var x = i / samples;
      var density = Math.pow(Math.max(x, 1e-9), a - 1) * Math.pow(Math.max(1 - x, 1e-9), b - 1);
      var w = (i === 0 || i === samples) ? 0.5 : 1;
      total += density * w;
      if (x >= target) area += density * w;
    }
    return round(total ? area / total : 0, 4);
  }
  function timestamp(row) { return number(row && (row.startedAt || row.at || row.createdAt || row.updatedAt)); }
  function asArray(value) { return Array.isArray(value) ? value.filter(Boolean) : []; }

  function aggregate(data, options) {
    data = data && typeof data === 'object' ? data : {};
    options = options || {};
    var now = number(options.now, Date.now());
    var subjects = asArray(data.subjects), entries = asArray(data.entries), homework = asArray(data.homework);
    var exams = asArray(data.exams), notes = asArray(data.notes), links = asArray(data.links);
    var cards = asArray(data.flashcards || data.cards), sessions = asArray(data.sessions || data.focusSessions);
    var stats = asArray(data.studyStats || data.stats), promises = asArray(data.promises);
    var subjectMap = {};
    subjects.forEach(function (s) { subjectMap[String(s.id || '')] = { id: String(s.id || ''), name: s.name || s.title || '', homework: 0, exams: 0, sessions: 0, actualMinutes: 0, scores: [] }; });
    function bucket(id) {
      id = String(id || '');
      if (!subjectMap[id]) subjectMap[id] = { id: id, name: '', homework: 0, exams: 0, sessions: 0, actualMinutes: 0, scores: [] };
      return subjectMap[id];
    }
    homework.forEach(function (x) { bucket(x.subjectId).homework += x.done ? 0 : 1; });
    exams.forEach(function (x) { bucket(x.subjectId).exams += 1; });
    sessions.forEach(function (x) {
      var b = bucket(x.subjectId); b.sessions += 1; b.actualMinutes += Math.max(0, number(x.actualMinutes || x.minutes));
      var score = Number(x.score); if (isFinite(score) && score >= 0 && score <= 100) b.scores.push(score);
    });
    var allTimestamps = [].concat(sessions, stats, notes, homework, exams).map(timestamp).filter(function (x) { return x > 0; });
    var latestAt = allTimestamps.length ? Math.max.apply(Math, allTimestamps) : 0;
    var freshnessDays = latestAt ? Math.max(0, (now - latestAt) / 86400000) : null;
    return {
      generatedAt: now,
      sources: { subjects: subjects.length, entries: entries.length, homework: homework.length, exams: exams.length, notes: notes.length, links: links.length, cards: cards.length, sessions: sessions.length, stats: stats.length, promises: promises.length },
      totals: {
        records: subjects.length + entries.length + homework.length + exams.length + notes.length + links.length + cards.length + sessions.length + stats.length + promises.length,
        openHomework: homework.filter(function (x) { return !x.done; }).length,
        completedHomework: homework.filter(function (x) { return !!x.done; }).length,
        studyMinutes: round(sessions.reduce(function (s, x) { return s + Math.max(0, number(x.actualMinutes || x.minutes)); }, 0), 1),
      },
      bySubject: Object.keys(subjectMap).map(function (key) { var b = subjectMap[key]; b.averageScore = b.scores.length ? round(robustMean(b.scores), 1) : null; delete b.scores; return b; }),
      freshness: { latestAt: latestAt, days: freshnessDays == null ? null : round(freshnessDays, 2) },
      raw: { subjects: subjects, entries: entries, homework: homework, exams: exams, notes: notes, links: links, cards: cards, sessions: sessions, stats: stats, promises: promises },
    };
  }

  function calculate(snapshot, options) {
    options = options || {};
    var raw = snapshot.raw || {}, sessions = raw.sessions || [], homework = raw.homework || [];
    var scores = [], ratios = [], points = [], success = 0, failure = 0;
    sessions.forEach(function (s, index) {
      var score = Number(s.score); if (isFinite(score) && score >= 0 && score <= 100) { scores.push(score); points.push({ x: timestamp(s) || index, y: score }); }
      var planned = number(s.plannedMinutes), actual = number(s.actualMinutes || s.minutes);
      if (planned > 0 && actual > 0) ratios.push(clamp(actual / planned, 0.25, 4));
      if (s.goalHit === true) success += 1; else if (s.goalHit === false) failure += 1;
    });
    var open = homework.filter(function (x) { return !x.done; }).length;
    var done = homework.filter(function (x) { return !!x.done; }).length;
    var completion = done + open ? done / (done + open) : 0;
    var focus = scores.length ? robustMean(scores) / 100 : 0.5;
    var pace = ratios.length ? median(ratios) : 1;
    var reliability = 1 - clamp(Math.sqrt(variance(scores)) / 50, 0, 1);
    var recency = snapshot.freshness.days == null ? 0.25 : Math.exp(-snapshot.freshness.days / 30);
    var readiness = clamp(mean([completion, focus, 1 / Math.max(1, pace), reliability, recency], [0.27, 0.28, 0.17, 0.13, 0.15]), 0, 1);
    return {
      readiness: round(readiness * 100, 1),
      focus: { robustAverage: round(focus * 100, 1), variance: round(variance(scores), 2), reliability: round(reliability, 3), trend: linearTrend(points) },
      pace: { factor: round(pace, 2), variability: round(Math.sqrt(variance(ratios)), 3), samples: ratios.length },
      completion: { rate: round(completion * 100, 1), done: done, open: open },
      goalProbability: betaProbability(success, failure, options.goalThreshold == null ? 0.6 : options.goalThreshold),
      informationEntropy: entropy(snapshot.bySubject.map(function (b) { return b.sessions + b.homework + b.exams; })),
      confidence: round(1 - Math.exp(-(scores.length + ratios.length + done + open) / 18), 3),
    };
  }

  function build(data, options) { var snapshot = aggregate(data, options); return { snapshot: snapshot, analytics: calculate(snapshot, options) }; }
  return { aggregate: aggregate, calculate: calculate, build: build, mean: mean, variance: variance, median: median, robustMean: robustMean, linearTrend: linearTrend, entropy: entropy, betaProbability: betaProbability };
});
