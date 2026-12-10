/* KashKool v87: privacy-first study intelligence and robust learning analytics. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolCognitiveEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DAY_MS = 86400000;

  function number(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : (fallback == null ? 0 : fallback);
  }
  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }
  function round(value, digits) {
    var p = Math.pow(10, digits == null ? 2 : digits);
    return Math.round(number(value) * p) / p;
  }
  function mean(values, weights) {
    var total = 0, weight = 0;
    (values || []).forEach(function (value, index) {
      var n = Number(value);
      var w = weights ? Math.max(0, number(weights[index])) : 1;
      if (!isFinite(n) || !w) return;
      total += n * w;
      weight += w;
    });
    return weight ? total / weight : 0;
  }
  function variance(values, weights) {
    var average = mean(values, weights);
    var total = 0, weight = 0;
    (values || []).forEach(function (value, index) {
      var n = Number(value);
      var w = weights ? Math.max(0, number(weights[index])) : 1;
      if (!isFinite(n) || !w) return;
      total += Math.pow(n - average, 2) * w;
      weight += w;
    });
    return weight ? total / weight : 0;
  }
  function median(values) {
    var list = (values || []).map(Number).filter(isFinite).sort(function (a, b) { return a - b; });
    if (!list.length) return 0;
    var middle = Math.floor(list.length / 2);
    return list.length % 2 ? list[middle] : (list[middle - 1] + list[middle]) / 2;
  }
  function robustMean(values) {
    var list = (values || []).map(Number).filter(isFinite);
    if (list.length < 4) return mean(list);
    var center = median(list);
    var deviations = list.map(function (value) { return Math.abs(value - center); });
    var mad = median(deviations) || 1;
    var filtered = list.filter(function (value) { return Math.abs(value - center) <= 3 * mad; });
    return mean(filtered.length ? filtered : list);
  }
  function linearTrend(points) {
    var list = (points || []).filter(function (point) {
      return point && isFinite(Number(point.x)) && isFinite(Number(point.y));
    });
    if (list.length < 2) {
      return {
        slope: 0,
        intercept: list.length ? number(list[0].y) : 0,
        strength: 0,
        samples: list.length
      };
    }
    var xs = list.map(function (point) { return number(point.x); });
    var ys = list.map(function (point) { return number(point.y); });
    var mx = mean(xs), my = mean(ys), covariance = 0, spread = 0;
    list.forEach(function (point) {
      covariance += (number(point.x) - mx) * (number(point.y) - my);
      spread += Math.pow(number(point.x) - mx, 2);
    });
    var slope = spread ? covariance / spread : 0;
    var predicted = xs.map(function (x) { return my + slope * (x - mx); });
    var residual = ys.reduce(function (sum, y, index) {
      return sum + Math.pow(y - predicted[index], 2);
    }, 0);
    var total = ys.reduce(function (sum, y) { return sum + Math.pow(y - my, 2); }, 0);
    return {
      slope: round(slope, 3),
      intercept: round(my - slope * mx, 2),
      strength: round(total ? clamp(1 - residual / total, 0, 1) : 0, 3),
      samples: list.length
    };
  }
  function entropy(counts) {
    var values = (counts || []).map(function (value) { return Math.max(0, number(value)); });
    var total = values.reduce(function (sum, value) { return sum + value; }, 0);
    if (!total) return 0;
    return round(values.reduce(function (sum, value) {
      if (!value) return sum;
      var probability = value / total;
      return sum - probability * (Math.log(probability) / Math.log(2));
    }, 0), 3);
  }

  /* Integrate a Beta posterior in log space to avoid overflow on long histories. */
  function betaProbability(successes, failures, threshold) {
    var a = Math.max(0, number(successes)) + 1;
    var b = Math.max(0, number(failures)) + 1;
    var target = clamp(number(threshold, 0.6), 0, 1);
    var samples = 240, logs = [], maxLog = -Infinity;
    for (var i = 0; i <= samples; i++) {
      var x = i / samples;
      var logDensity = (a - 1) * Math.log(Math.max(x, 1e-9)) +
        (b - 1) * Math.log(Math.max(1 - x, 1e-9));
      logs.push(logDensity);
      if (logDensity > maxLog) maxLog = logDensity;
    }
    var area = 0, total = 0;
    for (var j = 0; j <= samples; j++) {
      var weight = (j === 0 || j === samples) ? 0.5 : 1;
      var density = Math.exp(logs[j] - maxLog) * weight;
      total += density;
      if (j / samples >= target) area += density;
    }
    return round(total ? clamp(area / total, 0, 1) : 0, 4);
  }

  function timestamp(row) {
    var value = row && (row.startedAt || row.at || row.createdAt || row.updatedAt);
    if (value instanceof Date) return value.getTime();
    var numeric = Number(value);
    if (isFinite(numeric) && numeric > 0) return numeric;
    var parsed = Date.parse(value);
    return isFinite(parsed) ? parsed : 0;
  }
  function asArray(value) {
    return Array.isArray(value) ? value.filter(Boolean) : [];
  }
  function dayKey(timestampValue) {
    var date = new Date(timestampValue);
    return date.getFullYear() + '-' +
      String(date.getMonth() + 1).padStart(2, '0') + '-' +
      String(date.getDate()).padStart(2, '0');
  }

  function aggregate(data, options) {
    data = data && typeof data === 'object' ? data : {};
    options = options || {};
    var now = number(options.now, Date.now());
    var subjects = asArray(data.subjects);
    var entries = asArray(data.entries);
    var homework = asArray(data.homework);
    var exams = asArray(data.exams);
    var notes = asArray(data.notes);
    var links = asArray(data.links);
    var cards = asArray(data.flashcards || data.cards);
    var sessions = asArray(data.sessions || data.focusSessions);
    var stats = asArray(data.studyStats || data.stats);
    var promises = asArray(data.promises);
    var subjectMap = Object.create(null);

    subjects.forEach(function (subject) {
      var id = String(subject.id || '');
      subjectMap[id] = {
        id: id,
        name: subject.name || subject.title || '',
        homework: 0,
        exams: 0,
        sessions: 0,
        actualMinutes: 0,
        scores: []
      };
    });
    function bucket(subjectId) {
      var id = String(subjectId || '');
      if (!subjectMap[id]) {
        subjectMap[id] = {
          id: id, name: '', homework: 0, exams: 0,
          sessions: 0, actualMinutes: 0, scores: []
        };
      }
      return subjectMap[id];
    }
    homework.forEach(function (item) {
      if (!item.done) bucket(item.subjectId).homework += 1;
    });
    exams.forEach(function (exam) { bucket(exam.subjectId).exams += 1; });
    sessions.forEach(function (session) {
      var row = bucket(session.subjectId);
      row.sessions += 1;
      row.actualMinutes += Math.max(0, number(session.actualMinutes || session.minutes));
      var score = Number(session.score);
      if (isFinite(score) && score >= 0 && score <= 100) row.scores.push(score);
    });

    var allTimestamps = [].concat(sessions, stats, notes, homework, exams)
      .map(timestamp).filter(function (value) { return value > 0; });
    var latestAt = allTimestamps.length ? Math.max.apply(Math, allTimestamps) : 0;
    var freshnessDays = latestAt ? Math.max(0, (now - latestAt) / DAY_MS) : null;
    var bySubject = Object.keys(subjectMap).map(function (key) {
      var row = subjectMap[key];
      row.averageScore = row.scores.length ? round(robustMean(row.scores), 1) : null;
      delete row.scores;
      return row;
    });

    return {
      generatedAt: now,
      sources: {
        subjects: subjects.length,
        entries: entries.length,
        homework: homework.length,
        exams: exams.length,
        notes: notes.length,
        links: links.length,
        cards: cards.length,
        sessions: sessions.length,
        stats: stats.length,
        promises: promises.length
      },
      totals: {
        records: subjects.length + entries.length + homework.length + exams.length +
          notes.length + links.length + cards.length + sessions.length + stats.length + promises.length,
        openHomework: homework.filter(function (item) { return !item.done; }).length,
        completedHomework: homework.filter(function (item) { return !!item.done; }).length,
        studyMinutes: round(sessions.reduce(function (sum, session) {
          return sum + Math.max(0, number(session.actualMinutes || session.minutes));
        }, 0), 1)
      },
      bySubject: bySubject,
      freshness: { latestAt: latestAt, days: freshnessDays == null ? null : round(freshnessDays, 2) },
      raw: {
        subjects: subjects, entries: entries, homework: homework, exams: exams,
        notes: notes, links: links, cards: cards, sessions: sessions,
        stats: stats, promises: promises
      }
    };
  }

  function calculate(snapshot, options) {
    options = options || {};
    snapshot = snapshot || {};
    var raw = snapshot.raw || {};
    var sessions = asArray(raw.sessions);
    var homework = asArray(raw.homework);
    var scores = [], ratios = [], points = [];
    var success = 0, failure = 0, actualMinutes = 0;
    var now = number(options.now, number(snapshot.generatedAt, Date.now()));
    var activeDays = Object.create(null);
    var sessions7 = 0;
    var ordered = sessions.map(function (session, index) {
      return { session: session, index: index, at: timestamp(session) };
    }).sort(function (a, b) {
      if (a.at !== b.at) return a.at - b.at;
      return a.index - b.index;
    });

    ordered.forEach(function (entry, index) {
      var session = entry.session;
      var score = Number(session.score);
      if (isFinite(score) && score >= 0 && score <= 100) {
        scores.push(score);
        points.push({ x: points.length, y: score });
      }
      var planned = number(session.plannedMinutes);
      var actual = Math.max(0, number(session.actualMinutes || session.minutes));
      actualMinutes += actual;
      if (planned > 0 && actual > 0) ratios.push(clamp(actual / planned, 0.25, 4));
      if (session.goalHit === true) success += 1;
      else if (session.goalHit === false) failure += 1;
      if (entry.at && entry.at <= now + 60 * 60 * 1000 && entry.at >= now - 7 * DAY_MS) {
        activeDays[dayKey(entry.at)] = true;
        sessions7 += 1;
      }
    });

    var open = homework.filter(function (item) { return !item.done; }).length;
    var done = homework.filter(function (item) { return !!item.done; }).length;
    var totalHomework = done + open;
    var completion = totalHomework ? done / totalHomework : null;
    var focusAverage = scores.length ? robustMean(scores) : null;
    var focusVariance = scores.length ? variance(scores) : 0;
    var pace = ratios.length ? median(ratios) : null;
    var reliability = scores.length >= 2
      ? 1 - clamp(Math.sqrt(focusVariance) / 50, 0, 1)
      : null;
    var freshness = snapshot.freshness || {};
    var recency = freshness.days == null ? null : Math.exp(-Math.max(0, number(freshness.days)) / 30);
    var components = [], weights = [];
    if (completion != null) { components.push(completion); weights.push(0.24); }
    if (focusAverage != null) { components.push(focusAverage / 100); weights.push(0.34); }
    if (pace != null) { components.push(1 / Math.max(1, pace)); weights.push(0.18); }
    if (reliability != null) { components.push(reliability); weights.push(0.12); }
    if (recency != null) { components.push(recency); weights.push(0.12); }
    var indexScore = components.length ? mean(components, weights) : 0;
    var answeredGoals = success + failure;
    var confidenceSamples = scores.length + ratios.length + totalHomework + sessions7;
    var confidence = round(1 - Math.exp(-confidenceSamples / 18), 3);
    var focusTrend = linearTrend(points);

    return {
      readiness: round(indexScore * 100, 1),
      hasReadinessData: components.length > 0,
      focus: {
        robustAverage: focusAverage == null ? null : round(focusAverage, 1),
        variance: round(focusVariance, 2),
        reliability: reliability == null ? null : round(reliability, 3),
        samples: scores.length,
        trend: focusTrend
      },
      pace: {
        factor: pace == null ? null : round(pace, 2),
        variability: ratios.length ? round(Math.sqrt(variance(ratios)), 3) : null,
        samples: ratios.length,
        actualMinutes: round(actualMinutes, 1)
      },
      completion: {
        rate: completion == null ? null : round(completion * 100, 1),
        done: done,
        open: open,
        total: totalHomework
      },
      consistency: {
        activeDays7: Object.keys(activeDays).length,
        sessions7: sessions7,
        rate7: round(Object.keys(activeDays).length / 7 * 100, 1)
      },
      goals: {
        answered: answeredGoals,
        hit: success,
        missed: failure,
        hitRate: answeredGoals ? round(success / answeredGoals * 100, 1) : null,
        probability: answeredGoals ? betaProbability(success, failure, options.goalThreshold == null ? 0.6 : options.goalThreshold) : null
      },
      informationEntropy: entropy((snapshot.bySubject || []).map(function (row) {
        return row.sessions + row.homework + row.exams;
      })),
      confidence: confidence
    };
  }

  function build(data, options) {
    var snapshot = aggregate(data, options);
    return { snapshot: snapshot, analytics: calculate(snapshot, options) };
  }

  return {
    aggregate: aggregate,
    calculate: calculate,
    build: build,
    mean: mean,
    variance: variance,
    median: median,
    robustMean: robustMean,
    linearTrend: linearTrend,
    entropy: entropy,
    betaProbability: betaProbability
  };
});
