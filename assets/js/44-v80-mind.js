/* ==============================================================
   JS 44/v80 · The KashKool mind
   --------------------------------------------------------------
   The mind is not a model. It is a set of honest rules that read
   what is already inside the app — the schedule, the homework, the
   exams, the recorded focus rounds and the revision cards — and
   then it does five things a good tutor does:

     1. it learns how fast you really work (the pace model), so the
        time it gives a task is the time it really takes you;
     2. it learns the hours your head is actually awake (the hour
        map), so the hard work lands where you are sharpest;
     3. it prices every piece of work in attention, not only in
        minutes, so a heavy day is never stacked twice;
     4. it forecasts the hour each task will really be finished, and
        how ready you are for every coming exam;
     5. it answers your questions from its own numbers, and it
        remembers the promises you make to it.

   Nothing leaves the device, nothing is sent to a service, and every
   number it shows carries the reason and the confidence behind it.

   The first half of this file is pure: no DOM, no clock, no
   randomness, so the browser and the Node test suite run exactly the
   same rules.
   ============================================================== */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolMind = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var Advisor =
    (typeof module === 'object' && module.exports)
      ? require('./42-v78-advisor.js')
      : (root && root.KashKoolAdvisor) || null;

  var Brain =
    (typeof module === 'object' && module.exports)
      ? require('./43-v79-brain.js')
      : (root && root.KashKoolBrain) || null;

  /* ==============================================================
     ONE DOOR, TWO MINDS
     --------------------------------------------------------------
     The room has one question box. A sentence that asks goes to the
     models of the day (how much time, when to study, how ready you
     are). A sentence that commands goes to the command brain, which
     understands "add an exam on Thursday at five" and proposes it.

     The split is decided by one pure function, so the same rule
     runs in the browser and in the tests.
     ============================================================== */

  /* The intents that mean "write something", not "tell me something". */
  var COMMAND_INTENTS = {
    'add-exam': 1,
    'add-homework': 1,
    'add-appointment': 1,
    prep: 1,
    'grade-target': 1,
  };

  function routeQuestion(text, options) {
    options = options || {};
    var question = String(text == null ? '' : text).trim();
    if (!question) return { kind: 'none', intent: 'unknown' };
    if (!Brain || typeof Brain.parseCommand !== 'function') {
      return { kind: 'question', intent: 'unknown' };
    }
    var command = Brain.parseCommand(question, {
      now: options.now,
      language: options.language,
      subjects: options.subjects || [],
    });
    var intent = command && command.intent ? command.intent : 'unknown';
    if (COMMAND_INTENTS[intent]) return { kind: 'command', intent: intent, command: command };
    return { kind: 'question', intent: intent, command: command };
  }

  /* ---- small helpers ---------------------------------------------------- */

  function toNumber(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function round1(value) {
    return Math.round(toNumber(value) * 10) / 10;
  }

  function say(language, ar, en) {
    return language === 'en' ? en : ar;
  }

  function median(list) {
    var values = (Array.isArray(list) ? list : []).slice().sort(function (a, b) {
      return a - b;
    });
    if (!values.length) return 0;
    var middle = Math.floor(values.length / 2);
    if (values.length % 2) return values[middle];
    return (values[middle - 1] + values[middle]) / 2;
  }

  function dateKey(date) {
    var d = date instanceof Date ? date : new Date(date);
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function parseYmd(value) {
    if (!value) return null;
    var parts = String(value).split('-');
    if (parts.length !== 3) return null;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(d.getTime()) ? null : d;
  }

  function dayIndex(date) {
    var d = date instanceof Date ? date : new Date(date);
    return (d.getDay() + 1) % 7;
  }

  function dayDistance(from, to) {
    var a = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
    var b = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
    return Math.round((b - a) / 86400000);
  }

  /* How sure the mind is about a number. It says so, because a rule
     that hides how thin its evidence is is just a guess with a
     decimal point. */
  function confidenceFor(samples) {
    var n = Math.max(0, Math.round(toNumber(samples)));
    if (n >= 12) return { level: 'high', samples: n };
    if (n >= 4) return { level: 'medium', samples: n };
    return { level: 'low', samples: n };
  }

  function confidenceLabel(confidence, language) {
    var level = confidence && confidence.level ? confidence.level : 'low';
    if (level === 'high') return say(language, 'مؤكد', 'high confidence');
    if (level === 'medium') return say(language, 'تقديري', 'estimated');
    return say(language, 'ضعيف', 'thin data');
  }

  /* A quick-start action must never replace a session that is already
     running, paused with progress, or in its break phase. */
  function studySessionGate(timer) {
    timer = timer && typeof timer === 'object' ? timer : {};
    if (timer.running) return { ok: false, reason: 'running' };
    if (timer.mode && timer.mode !== 'work') return { ok: false, reason: 'break' };

    var total = Math.max(0, toNumber(timer.total));
    var remaining = Math.max(0, toNumber(timer.remaining));
    var logged = Math.max(0, toNumber(timer.loggedSec));
    var hasProgress = logged > 0 || (total > 0 && remaining < total - 1);
    if (hasProgress) return { ok: false, reason: 'paused' };

    return { ok: true, reason: 'ready' };
  }

  /* ==============================================================
     1. THE PACE — how long things really take you
     --------------------------------------------------------------
     Every recorded focus round carries the minutes that were planned
     and the minutes that were really spent. The ratio between them is
     the honest cost of a task: someone who always overruns needs
     more time than the app assumes.
     ============================================================== */
  function paceModel(sessions, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var days = Math.max(1, Math.round(toNumber(options.days) || 30));
    var from = now.getTime() - days * 86400000;
    var list = (Array.isArray(sessions) ? sessions : []).filter(function (session) {
      return session && toNumber(session.startedAt) >= from;
    });

    var ratios = [];
    var planned = 0;
    var actual = 0;
    var scoreSum = 0;
    var scored = 0;
    var bySubject = {};

    list.forEach(function (session) {
      var p = toNumber(session.plannedMinutes);
      var a = toNumber(session.actualMinutes);
      if (p > 0 && a > 0) {
        var ratio = clamp(a / p, 0.25, 4);
        ratios.push(ratio);
        planned += p;
        actual += a;
        var subjectId = String(session.subjectId || '');
        if (!bySubject[subjectId]) {
          bySubject[subjectId] = { ratios: [], planned: 0, actual: 0, sessions: 0 };
        }
        bySubject[subjectId].ratios.push(ratio);
        bySubject[subjectId].planned += p;
        bySubject[subjectId].actual += a;
        bySubject[subjectId].sessions += 1;
      }
      var score = Number(session.score);
      if (isFinite(score)) {
        scoreSum += score;
        scored += 1;
      }
    });

    var factor = ratios.length ? round1(median(ratios)) : 1;
    var subjects = {};
    Object.keys(bySubject).forEach(function (subjectId) {
      var row = bySubject[subjectId];
      subjects[subjectId] = {
        factor: row.ratios.length >= 2 ? round1(median(row.ratios)) : factor,
        sessions: row.sessions,
        planned: Math.round(row.planned),
        actual: Math.round(row.actual),
      };
    });

    return {
      factor: factor,
      sessions: list.length,
      planned: Math.round(planned),
      actual: Math.round(actual),
      overrun: Math.round(actual - planned),
      slow: factor > 1.15,
      fast: factor < 0.85,
      bySubject: subjects,
      averageScore: scored ? Math.round(scoreSum / scored) : 0,
      confidence: confidenceFor(ratios.length),
    };
  }

  /* The real minutes a task needs, for this learner, today. */
  function estimateMinutes(task, pace, options) {
    task = task || {};
    var base = Math.max(5, Math.round(toNumber(task.minutes) || 45));
    var factor = 1;
    if (pace) {
      var row = pace.bySubject && pace.bySubject[String(task.subjectId || '')];
      factor = row && row.sessions >= 2 ? row.factor : pace.factor;
    }
    var max = options && options.maxFactor ? toNumber(options.maxFactor) : 2.4;
    return Math.max(5, Math.round(base * clamp(factor, 0.6, max)));
  }

  /* The price of a piece of work in attention points. One point is one
     minute of ordinary work; a revision for an exam costs more, and a
     lesson that is already on the table costs less. */
  function attentionCost(task, pace, options) {
    task = task || {};
    var minutes = estimateMinutes(task, pace, options);
    var factor = 1;
    if (task.type === 'exam') factor = 2;
    else if (task.type === 'exam-prep') factor = 1.6;
    else if (task.type === 'lesson') factor = 0.6;
    return Math.max(5, Math.round(minutes * factor));
  }

  /* ==============================================================
     2. THE HOUR MAP — the hours your head is actually awake
     ============================================================== */
  function hourProfile(sessions, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var days = Math.max(1, Math.round(toNumber(options.days) || 30));
    var from = now.getTime() - days * 86400000;
    var buckets = {};

    (Array.isArray(sessions) ? sessions : []).forEach(function (session) {
      if (!session) return;
      var started = toNumber(session.startedAt);
      if (!started || started < from) return;
      var hour = new Date(started).getHours();
      if (!buckets[hour]) {
        buckets[hour] = { hour: hour, sessions: 0, scoreSum: 0, scoredSessions: 0, minutes: 0 };
      }
      var bucket = buckets[hour];
      bucket.sessions += 1;
      bucket.minutes += toNumber(session.actualMinutes);

      /* Missing or out-of-range scores are not evidence of focus quality. */
      var rawScore = session.score;
      var score = Number(rawScore);
      var hasScore =
        rawScore !== null &&
        rawScore !== undefined &&
        String(rawScore).trim() !== '' &&
        isFinite(score) &&
        score >= 0 &&
        score <= 100;
      if (hasScore) {
        bucket.scoreSum += score;
        bucket.scoredSessions += 1;
      }
    });

    var hours = [];
    var used = [];
    for (var h = 0; h < 24; h++) {
      var bucket = buckets[h];
      if (!bucket) {
        hours.push({ hour: h, sessions: 0, scoredSessions: 0, score: 0, minutes: 0 });
        continue;
      }
      var row = {
        hour: h,
        sessions: bucket.sessions,
        scoredSessions: bucket.scoredSessions,
        score: bucket.scoredSessions ? Math.round(bucket.scoreSum / bucket.scoredSessions) : 0,
        minutes: Math.round(bucket.minutes),
      };
      hours.push(row);
      used.push(row);
    }

    var ranked = used
      .filter(function (row) {
        return row.scoredSessions > 0;
      })
      .sort(function (a, b) {
        return b.score - a.score || b.scoredSessions - a.scoredSessions || a.hour - b.hour;
      });
    var top = ranked.length ? ranked[0].score : 0;
    var peakHours = ranked
      .filter(function (row) {
        /* One good session is a hint, not a reliable personal peak. */
        return row.scoredSessions >= 2 && top > 0 && row.score >= top * 0.85;
      })
      .map(function (row) {
        return row.hour;
      });
    var totalSessions = used.reduce(function (sum, row) {
      return sum + row.sessions;
    }, 0);
    var scoredSessions = used.reduce(function (sum, row) {
      return sum + row.scoredSessions;
    }, 0);

    return {
      hours: hours,
      peakHours: peakHours,
      best: ranked.slice(0, 3),
      worst: ranked.slice(-3).reverse(),
      sessions: totalSessions,
      scoredSessions: scoredSessions,
      totalMinutes: used.reduce(function (sum, row) {
        return sum + row.minutes;
      }, 0),
      confidence: confidenceFor(scoredSessions),
    };
  }

  /* ==============================================================
     3. THE LOAD — what each subject still owes you
     ============================================================== */
  function subjectLoad(tasks, sessions, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var days = Math.max(1, Math.round(toNumber(options.days) || 7));
    var from = now.getTime() - days * 86400000;
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];

    var studied = {};
    (Array.isArray(sessions) ? sessions : []).forEach(function (session) {
      if (!session) return;
      var started = toNumber(session.startedAt);
      if (!started || started < from) return;
      var subjectId = String(session.subjectId || '');
      studied[subjectId] = (studied[subjectId] || 0) + toNumber(session.actualMinutes);
    });

    var pending = {};
    list.forEach(function (task) {
      if (task.type !== 'homework') return;
      var subjectId = String(task.subjectId || '');
      if (!pending[subjectId]) {
        pending[subjectId] = {
          subjectId: subjectId,
          name: task.subjectName || '',
          minutes: 0,
          items: 0,
          overdue: 0,
        };
      }
      pending[subjectId].minutes += toNumber(task.minutes);
      pending[subjectId].items += 1;
      var due = parseYmd(task.date);
      if (due && dayDistance(now, due) < 0) pending[subjectId].overdue += 1;
    });

    var rows = Object.keys(pending).map(function (subjectId) {
      var row = pending[subjectId];
      row.studied = Math.round(studied[subjectId] || 0);
      /* Studying a subject does not prove that a specific homework item is done. */
      row.gap = row.minutes;
      return row;
    });
    rows.sort(function (a, b) {
      if (b.gap !== a.gap) return b.gap - a.gap;
      return b.overdue - a.overdue;
    });

    return {
      rows: rows,
      pendingMinutes: rows.reduce(function (sum, row) {
        return sum + row.minutes;
      }, 0),
      studiedMinutes: Math.round(
        Object.keys(studied).reduce(function (sum, key) {
          return sum + studied[key];
        }, 0),
      ),
      confidence: confidenceFor(
        (Array.isArray(sessions) ? sessions : []).filter(function (session) {
          return session && toNumber(session.startedAt) >= from;
        }).length,
      ),
    };
  }

  /* ==============================================================
     3A. THE LEARNING MEMORY — patterns from real focus rounds
     --------------------------------------------------------------
     This is an on-device summary, not a claim to know the learner.
     It keeps measurable signals separate: focus scores, goal outcomes,
     completed study steps, and actual time versus planned time.
     ============================================================== */
  function learningProfile(sessions, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var days = Math.max(1, Math.round(toNumber(options.days) || 30));
    var from = now.getTime() - days * 86400000;
    var overall = createLearningBucket();
    var bySubject = {};

    (Array.isArray(sessions) ? sessions : []).forEach(function (session) {
      if (!session) return;
      var started = toNumber(session.startedAt);
      if (!started || started < from) return;

      addLearningSample(overall, session);
      var subjectId = String(session.subjectId || '').trim();
      if (subjectId) {
        if (!bySubject[subjectId]) bySubject[subjectId] = createLearningBucket();
        addLearningSample(bySubject[subjectId], session);
      }
    });

    var subjects = {};
    Object.keys(bySubject).forEach(function (subjectId) {
      subjects[subjectId] = summarizeLearningBucket(bySubject[subjectId]);
    });

    return {
      days: days,
      overall: summarizeLearningBucket(overall),
      bySubject: subjects,
    };
  }

  function createLearningBucket() {
    return {
      sessions: 0,
      scoreSum: 0,
      scoredSessions: 0,
      plannedMinutes: 0,
      actualMinutes: 0,
      goalAnswered: 0,
      goalHit: 0,
      stepsDone: 0,
      stepsPlanned: 0,
    };
  }

  function addLearningSample(bucket, session) {
    bucket.sessions += 1;

    var score = Number(session.score);
    if (
      session.score !== null &&
      session.score !== undefined &&
      String(session.score).trim() !== '' &&
      isFinite(score) &&
      score >= 0 &&
      score <= 100
    ) {
      bucket.scoreSum += score;
      bucket.scoredSessions += 1;
    }

    var planned = Math.max(0, toNumber(session.plannedMinutes));
    var actual = Math.max(0, toNumber(session.actualMinutes));
    if (planned > 0) {
      bucket.plannedMinutes += planned;
      bucket.actualMinutes += actual;
    }

    if (session.goalHit === true || session.goalHit === false) {
      bucket.goalAnswered += 1;
      if (session.goalHit === true) bucket.goalHit += 1;
    }

    var stepsPlanned = Math.max(0, Math.round(toNumber(session.stepsPlanned)));
    if (stepsPlanned > 0) {
      var stepsDone = Math.max(0, Math.round(toNumber(session.stepsDone)));
      bucket.stepsPlanned += stepsPlanned;
      bucket.stepsDone += Math.min(stepsDone, stepsPlanned);
    }
  }

  function summarizeLearningBucket(bucket) {
    return {
      sessions: bucket.sessions,
      scoredSessions: bucket.scoredSessions,
      averageScore: bucket.scoredSessions ? Math.round(bucket.scoreSum / bucket.scoredSessions) : null,
      plannedMinutes: round1(bucket.plannedMinutes),
      actualMinutes: round1(bucket.actualMinutes),
      goalAnswered: bucket.goalAnswered,
      goalHit: bucket.goalHit,
      goalHitRate: bucket.goalAnswered ? Math.round((bucket.goalHit / bucket.goalAnswered) * 100) : null,
      stepsDone: bucket.stepsDone,
      stepsPlanned: bucket.stepsPlanned,
      stepCompletion: bucket.stepsPlanned ? Math.round((bucket.stepsDone / bucket.stepsPlanned) * 100) : null,
      confidence: confidenceFor(bucket.sessions),
    };
  }

  /* ==============================================================
     4. THE FORECAST — when will this really be finished
     --------------------------------------------------------------
     The plan already knows how many minutes each task gets. The
     forecast walks the week and says the hour the task is actually
     done, and what it costs to finish the ones that are not.
     ============================================================== */
  function forecast(tasks, week, options) {
    options = options || {};
    var pace = options.pace || null;
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    var days = week && Array.isArray(week.days) ? week.days : [];

    var need = {};
    list.forEach(function (task) {
      if (task.type !== 'homework' && task.type !== 'exam-prep') return;
      need[task.id] = {
        task: task,
        minutes: estimateMinutes(task, pace, options),
        done: 0,
        readyOn: '',
        readyAt: '',
        dayOffset: -1,
      };
    });

    days.forEach(function (day) {
      var plan = day && day.plan;
      if (!plan) return;
      plan.blocks.forEach(function (block) {
        if (block.kind !== 'study') return;
        var row = need[block.taskId];
        if (!row) return;
        row.done += toNumber(block.minutes);
        if (!row.readyOn && row.done >= row.minutes) {
          row.readyOn = day.date;
          row.readyAt = block.end;
          row.dayOffset = day.offset;
        }
      });
    });

    var items = Object.keys(need).map(function (key) {
      var row = need[key];
      var ready = row.done >= row.minutes;
      return {
        taskId: key,
        refId: row.task.refId || '',
        title: row.task.title || '',
        subjectId: row.task.subjectId || '',
        subjectName: row.task.subjectName || '',
        type: row.task.type,
        minutes: row.minutes,
        done: row.done,
        ready: ready,
        readyOn: row.readyOn || '',
        readyAt: row.readyAt || '',
        dayOffset: row.readyOn ? row.dayOffset : -1,
        late: !ready,
      };
    });

    items.sort(function (a, b) {
      if (a.ready !== b.ready) return a.ready ? 1 : -1;
      if (a.dayOffset !== b.dayOffset) return a.dayOffset - b.dayOffset;
      return b.minutes - a.minutes;
    });

    return {
      items: items,
      ready: items.filter(function (item) {
        return item.ready;
      }).length,
      late: items.filter(function (item) {
        return item.late;
      }).length,
    };
  }

  /* ==============================================================
     5. THE READINESS — how ready you are for each coming exam
     ============================================================== */
  function examReadiness(tasks, week, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var pace = options.pace || null;
    var work = Math.max(5, Math.round(toNumber(options.workMinutes) || 25));
    var prep = Math.max(15, Math.round(toNumber(options.examPrepMinutes) || 60));
    var lead = Math.max(1, Math.round(toNumber(options.examLeadDays) || 14));
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    var days = week && Array.isArray(week.days) ? week.days : [];

    var subjectPending = {};
    list.forEach(function (task) {
      if (task.type !== 'homework') return;
      var subjectId = String(task.subjectId || '');
      subjectPending[subjectId] = (subjectPending[subjectId] || 0) + toNumber(task.minutes);
    });

    var exams = list
      .filter(function (task) {
        return task.type === 'exam' && task.date;
      })
      .map(function (exam) {
        var examDate = parseYmd(exam.date);
        if (!examDate) return null;
        var daysLeft = dayDistance(now, examDate);
        if (daysLeft < 0 || daysLeft > lead) return null;

        var factor = 1;
        if (pace) {
          var row = pace.bySubject && pace.bySubject[String(exam.subjectId || '')];
          factor = row && row.sessions >= 2 ? row.factor : pace.factor;
        }
        var neededMinutes = Math.round(prep * clamp(factor, 0.7, 2));
        var sessionsNeeded = Math.max(1, Math.ceil(neededMinutes / work));

        var blocks = [];
        days.forEach(function (day) {
          var plan = day && day.plan;
          if (!plan) return;
          plan.blocks.forEach(function (block) {
            if (block.kind === 'study' && block.type === 'exam-prep' && block.sourceId === exam.id) {
              blocks.push({
                date: day.date,
                offset: day.offset,
                start: block.start,
                end: block.end,
                minutes: toNumber(block.minutes),
              });
            }
          });
        });

        var plannedMinutes = blocks.reduce(function (sum, block) {
          return sum + block.minutes;
        }, 0);
        var pending = subjectPending[String(exam.subjectId || '')] || 0;
        var coverage = pending > 0 ? clamp(plannedMinutes / pending, 0, 1) : clamp(plannedMinutes / neededMinutes, 0, 1);
        var readiness = Math.round(
          (clamp(plannedMinutes / neededMinutes, 0, 1) * 0.6 + coverage * 0.4) * 100,
        );

        return {
          id: exam.id,
          title: exam.title || '',
          subjectId: exam.subjectId || '',
          subjectName: exam.subjectName || '',
          date: exam.date,
          daysLeft: daysLeft,
          neededMinutes: neededMinutes,
          sessionsNeeded: sessionsNeeded,
          sessionsPlanned: blocks.length,
          plannedMinutes: plannedMinutes,
          pendingMinutes: Math.round(pending),
          coverage: Math.round(coverage * 100),
          readiness: readiness,
          blocks: blocks,
          ready: readiness >= 80,
        };
      })
      .filter(Boolean);

    exams.sort(function (a, b) {
      return a.daysLeft - b.daysLeft;
    });
    return exams;
  }

  /* ==============================================================
     6. THE CLASH — where two appointments sit on top of each
        other, and the nearest free window that can take one of them
     ============================================================== */
  function conflictFix(tasks, options) {
    options = options || {};
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    var lessons = list.filter(function (task) {
      return task.type === 'lesson' && task.fixed;
    });
    var fixes = [];

    for (var i = 0; i < lessons.length; i++) {
      for (var j = i + 1; j < lessons.length; j++) {
        var first = lessons[i];
        var second = lessons[j];
        if (Number(first.day) !== Number(second.day)) continue;
        var aStart = Advisor.parseClock(first.from, 0);
        var aEnd = Advisor.parseClock(first.to, 0);
        var bStart = Advisor.parseClock(second.from, 0);
        var bEnd = Advisor.parseClock(second.to, 0);
        if (!(aStart < bEnd && bStart < aEnd)) continue;

        var duration = Math.max(15, bEnd - bStart);
        var windows = Advisor.freeWindows(list, Number(second.day), {
          dayStart: options.dayStart,
          dayEnd: options.dayEnd,
        });
        var fit = null;
        for (var w = 0; w < windows.length; w++) {
          if (windows[w].end - windows[w].start >= duration) {
            fit = windows[w];
            break;
          }
        }
        if (!fit) continue;

        fixes.push({
          id: 'fix:' + second.id,
          taskId: second.id,
          title: second.title || '',
          day: Number(second.day),
          from: second.from,
          to: second.to,
          with: first.title || '',
          moveFrom: Advisor.formatClock(bStart),
          moveTo: Advisor.formatClock(fit.start),
          moveEnd: Advisor.formatClock(fit.start + duration),
          minutes: duration,
        });
      }
    }
    return fixes;
  }

  /* ==============================================================
     7. THE PROMISES — the mind remembers what you said you would do
     ============================================================== */
  function promiseState(promises, tasks, options) {
    options = options || {};
    var now = options.now ? new Date(options.now) : new Date();
    var list = Array.isArray(promises) ? promises.filter(Boolean) : [];
    var done = {};
    (Array.isArray(tasks) ? tasks : []).forEach(function (task) {
      if (task && task.done) done[String(task.refId || task.id || '')] = true;
    });

    var rows = list.map(function (promise) {
      var promised = parseYmd(promise.day);
      var past = promised ? dayDistance(now, promised) < 0 : false;
      var status = promise.status || 'open';
      if (status === 'open') {
        if (done[String(promise.taskId || '')]) status = 'kept';
        else if (past) status = 'broken';
      }
      return {
        id: promise.id,
        taskId: promise.taskId || '',
        title: promise.title || '',
        day: promise.day || '',
        at: promise.at || '',
        status: status,
      };
    });

    var streak = 0;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].status === 'kept') streak += 1;
      else if (rows[i].status === 'broken') break;
    }

    return {
      rows: rows,
      open: rows.filter(function (row) {
        return row.status === 'open';
      }),
      kept: rows.filter(function (row) {
        return row.status === 'kept';
      }).length,
      broken: rows.filter(function (row) {
        return row.status === 'broken';
      }).length,
      streak: streak,
    };
  }

  /* ==============================================================
     8. THE ANSWERS — the mind answers from its own numbers
     ============================================================== */
  function answer(question, context) {
    context = context || {};
    var language = context.language === 'en' ? 'en' : 'ar';
    var q = String(question || '').trim().toLowerCase();
    var plan = context.plan || null;
    var week = context.week || null;
    var pace = context.pace || null;
    var hours = context.hours || null;
    var load = context.load || null;
    var readiness = context.readiness || [];
    var forecast = context.forecast || null;
    var advice = context.advice || [];

    function build(code, title, body, reasons, confidence, data) {
      return {
        code: code,
        title: title,
        body: body,
        reasons: reasons || [],
        confidence: confidence || confidenceFor(0),
        data: data || [],
      };
    }

    /* The sharpest hour comes before the general question about time,
       because "when should I study" is not the same as "how much time
       do I have". */
    var wantsHour =
      /(احسن|افضل|أفضل|امتى|متى|ينفع|best|when should|which hour|sharpest)/.test(q) &&
      /(وقت|ساع|ساعة|hour|time|ذاكر|study)/.test(q);

    if (/امتحان|امتحاني|exam|اختبار/.test(q)) {
      var exam = readiness[0];
      if (!exam) {
        return build(
          'no-exam',
          say(language, 'مفيش امتحان قدام', 'No exam is coming'),
          say(language, 'لسه مفيش امتحان مسجّل في الفترة الجاية.', 'There is no exam registered in the coming days.'),
          [],
          confidenceFor(0),
          [],
        );
      }
      return build(
        'exam',
        say(language, 'امتحان «' + exam.title + '» بعد ' + exam.daysLeft + ' يوم', 'Exam "' + exam.title + '" in ' + exam.daysLeft + ' day(s)'),
        say(
          language,
          'جاهزيتك ' + exam.readiness + '٪. محتاج ' + exam.sessionsNeeded + ' جلسة مراجعة، متخططة ' +
            exam.sessionsPlanned + ' جلسة، وكلّف ' + exam.neededMinutes + ' دقيقة.',
          'You are ' + exam.readiness + '% ready. It needs ' + exam.sessionsNeeded + ' revision sessions, ' +
            exam.sessionsPlanned + ' are planned, and it costs ' + exam.neededMinutes + ' minutes.',
        ),
        [
          say(
            language,
            exam.sessionsPlanned >= exam.sessionsNeeded
              ? 'عدد الجلسات كافي — بس التغطية ناقصة'
              : 'ناقص ' + (exam.sessionsNeeded - exam.sessionsPlanned) + ' جلسة مراجعة',
            exam.sessionsPlanned >= exam.sessionsNeeded
              ? 'The sessions are enough, but the coverage is thin'
              : 'Missing ' + (exam.sessionsNeeded - exam.sessionsPlanned) + ' revision session(s)',
          ),
        ],
        confidenceFor(exam.sessionsPlanned + 2),
        [
          { label: say(language, 'التغطية', 'coverage'), value: exam.coverage + '%' },
          { label: say(language, 'المتبقي', 'pending'), value: exam.pendingMinutes + ' ' + say(language, 'دقيقة', 'min') },
        ],
      );
    }

    if (wantsHour) {
      if (!hours || !hours.peakHours.length) {
        return build(
          'no-hours',
          say(language, 'لسه مفيش بيانات تكفي', 'There is not enough data yet'),
          say(
            language,
            'سجّل كذا جلسة تركيز وأنا أعرف أحسن ساعة عندك. دلوقتي التقدير بيكون عام.',
            'Record a few focus rounds and I will know your best hour. For now the guess is general.',
          ),
          [],
          hours ? hours.confidence : confidenceFor(0),
          [],
        );
      }
      var list = hours.peakHours.slice(0, 3);
      return build(
        'hours',
        say(language, 'أحسن وقت عندك: ' + list.map(function (hour) { return String(hour).padStart(2, '0') + ':00'; }).join(' و '), 'Your best hours: ' + list.map(function (hour) { return String(hour).padStart(2, '0') + ':00'; }).join(' and ')),
        say(
          language,
          'تركيزك بيكون أعلى في الساعات دي حسب ' + hours.sessions + ' جلسة مسجّلة، فأنا بحط الشغل المهم هنا.',
          'Your focus scores highest in these hours across ' + hours.sessions + ' recorded rounds, so I put the heavy work there.',
        ),
        [say(language, 'الوزن بياخد من تقييمات تركيزك المسجّلة', 'this comes from your recorded focus scores')],
        hours.confidence,
        [],
      );
    }

    if (/كام|كم|قد ايه|فاضي|متاح|how much|how many|free time/.test(q) || (!wantsHour && /وقت|ساع|دقيق|minutes/.test(q))) {
      var left = plan ? Math.round(plan.totals.left || 0) : 0;
      var busy = plan ? Math.round(plan.totals.study || 0) : 0;
      return build(
        'time',
        say(language, 'عندك ' + left + ' دقيقة فاضية النهارده', 'You have ' + left + ' free minutes today'),
        say(
          language,
          'المخططة ' + busy + ' دقيقة من سعة ' + (plan ? plan.capacity : 0) + ' دقيقة، والوقت الفاضي ' + left + ' دقيقة.',
          'The plan uses ' + busy + ' minutes of a ' + (plan ? plan.capacity : 0) + ' minute capacity, and ' + left + ' minutes stay free.',
        ),
        [say(language, 'السعة اليومية من الإعدادات', 'the daily capacity comes from the settings')],
        confidenceFor(2),
        [
          { label: say(language, 'مخططة', 'planned'), value: busy + ' ' + say(language, 'دقيقة', 'min') },
          { label: say(language, 'فاضية', 'free'), value: left + ' ' + say(language, 'دقيقة', 'min') },
        ],
      );
    }

    if (/ماده|موضوع|subject|any subject/.test(q)) {
      var row = load && load.rows && load.rows[0];
      if (!row) {
        return build(
          'no-subjects',
          say(language, 'مفيش مواد عليها شغل', 'No subject has work waiting'),
          say(language, 'مفيش واجبات مفتوحة على أي مادة.', 'There is no open homework on any subject.'),
          [],
          confidenceFor(1),
          [],
        );
      }
      return build(
        'subject',
        say(language, 'أكثر مادة محتاجة: ' + (row.name || 'واجب'), 'The subject that needs you most: ' + (row.name || 'homework')),
        say(
          language,
          'عليها ' + row.minutes + ' دقيقة واجبات وشغل مستنيك، وذاكرت المادة ' + row.studied + ' دقيقة آخر ' + (load.days || 7) + ' يوم.',
          'It has ' + row.minutes + ' minutes of pending homework, and you studied the subject for ' + row.studied + ' minutes in the last days.',
        ),
        [say(language, 'الفرق = قدر ما تأخرت', 'the gap is how far behind you are')],
        load.confidence,
        [{ label: say(language, 'الفرق', 'gap'), value: row.gap + ' ' + say(language, 'دقيقة', 'min') }],
      );
    }

    if (/تاخر|فات|متاخر|late|overdue/.test(q)) {
      var late = (context.tasks || []).filter(function (task) {
        if (task.type !== 'homework' || !task.date) return false;
        var due = parseYmd(task.date);
        return due && dayDistance(new Date(), due) < 0;
      });
      if (!late.length) {
        return build(
          'no-late',
          say(language, 'مفيش حاجة فاتت موعدها', 'Nothing is late'),
          say(language, 'كل الواجبات لسه في موعدها.', 'Every homework is still inside its deadline.'),
          [],
          confidenceFor(1),
          [],
        );
      }
      return build(
        'late',
        say(language, late.length + ' واجب فات موعده', late.length + ' homework item(s) are late'),
        late
          .slice(0, 3)
          .map(function (task) {
            return '«' + (task.title || 'واجب') + '» — ' + task.date;
          })
          .join(' · '),
        [say(language, 'الوقت اللي فات مش هيرجع', 'the lost time does not come back')],
        confidenceFor(late.length),
        [],
      );
    }

    if (/طاقه|انتباه|تعب|احم|attention|energy|tired/.test(q)) {
      var attention = plan && plan.attention ? plan.attention : { used: 0, budget: 0 };
      var percent = attention.budget ? Math.round((attention.used / attention.budget) * 100) : 0;
      return build(
        'attention',
        say(language, 'انتباهك النهارده: ' + percent + '٪ من الميزانية', 'Your attention today: ' + percent + '% of the budget'),
        say(
          language,
          'اللي اتخطّط بيستهلك ' + attention.used + ' نقطة انتباه من ' + attention.budget + '، وكل نقطة معناها دقيقة شغل عادي.',
          'The plan spends ' + attention.used + ' attention points of ' + attention.budget + '; one point is one minute of ordinary work.',
        ),
        [say(language, 'المواد الصعبة بتاخد نقطة ونص', 'heavy material costs more than one point per minute')],
        confidenceFor(4),
        [],
      );
    }

    if (/اول|اهم|ابدأ|شغل اول|start|first|priority/.test(q)) {
      var top = plan && plan.candidates && plan.candidates[0];
      if (!top) {
        return build(
          'nothing',
          say(language, 'مفيش حاجة تستنى', 'Nothing is waiting'),
          say(language, 'جدولك فاضي النهارده.', 'Your day is empty.'),
          [],
          confidenceFor(0),
          [],
        );
      }
      return build(
        'priority',
        say(language, 'ابدأ بـ«' + (top.task.title || 'مهمة') + '»', 'Start with "' + (top.task.title || 'a task') + '"'),
        say(
          language,
          'أهميته ' + top.score + ' نقطة، وأسبابه: ' + (top.reasons || []).map(function (item) { return item.text; }).join('، '),
          'It scores ' + top.score + ' points, and the reasons are: ' + (top.reasons || []).map(function (item) { return item.text; }).join(', '),
        ),
        (top.reasons || []).map(function (item) {
          return item.text;
        }),
        confidenceFor(top.score),
        [],
      );
    }

    /* The default answer is the state of the day, in three lines. */
    var summary = advice.slice(0, 3).map(function (item) {
      return item.title;
    });
    return build(
      'summary',
      say(language, 'ملخص النهارده', 'Your day in short'),
      summary.length
        ? summary.join(' · ')
        : say(language, 'مفيش تحذيرات النهارده.', 'Nothing needs attention today.'),
      [
        say(
          language,
          'محسوب من ' + (forecast ? forecast.items.length : 0) + ' مهمة و' + (readiness.length ? readiness.length : 0) + ' امتحان',
          'computed from ' + (forecast ? forecast.items.length : 0) + ' task(s) and ' + (readiness.length ? readiness.length : 0) + ' exam(s)',
        ),
      ],
      confidenceFor(3),
      [],
    );
  }

  /* ==============================================================
     the browser side
     ============================================================== */
  if (typeof document !== 'undefined') {
    var $ = function (id) {
      return document.getElementById(id);
    };

    var DAY_NAMES_AR = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
    var DAY_NAMES_EN = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

    function currentLanguage() {
      return typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'ar';
    }

    function accountId() {
      try {
        return localStorage.getItem('kashkool.active.account.v1') || 'default';
      } catch (e) {
        return 'default';
      }
    }

    function capacityPreference() {
      try {
        var raw = localStorage.getItem('kashkool.advisor.capacity.v1.' + accountId());
        var n = Number(raw);
        if (isFinite(n) && n >= 1 && n <= 12) return Math.round(n * 60);
      } catch (e) {}
      return 240;
    }

    function saveCapacityPreference(hours) {
      var value = clamp(Math.round(toNumber(hours)), 1, 12);
      try {
        localStorage.setItem('kashkool.advisor.capacity.v1.' + accountId(), String(value));
      } catch (e) {}
      return value;
    }

    function weeklyGoal() {
      try {
        var raw = localStorage.getItem('kashkool.progress.goal.v1.' + accountId());
        var n = Number(raw);
        if (isFinite(n) && n > 0) return Math.round(n);
      } catch (e) {}
      return 0;
    }

    function pomoSettings() {
      var fallback = { work: 25, brk: 5 };
      try {
        var raw = localStorage.getItem('kashkool.pomo.v1.' + accountId());
        var obj = JSON.parse(raw || '{}');
        if (!obj || typeof obj !== 'object') return fallback;
        return {
          work: Math.max(5, Math.min(180, Math.round(toNumber(obj.work) || 25))),
          brk: Math.max(0, Math.min(60, Math.round(toNumber(obj.brk != null ? obj.brk : 5)))),
        };
      } catch (e) {
        return fallback;
      }
    }

    function studyMinutesThisWeek(stats, now) {
      var start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      start.setDate(start.getDate() - dayIndex(start));
      var from = start.getTime();
      var total = 0;
      (Array.isArray(stats) ? stats : []).forEach(function (row) {
        if (!row) return;
        var at = Number(row.at);
        if (!isFinite(at) || at < from) return;
        total += toNumber(row.minutes);
      });
      return Math.round(total);
    }

    function loadPromises() {
      try {
        var raw = localStorage.getItem('kashkool.mind.promises.v1.' + accountId());
        var list = JSON.parse(raw || '[]');
        return Array.isArray(list) ? list : [];
      } catch (e) {
        return [];
      }
    }

    function savePromises(list) {
      try {
        localStorage.setItem('kashkool.mind.promises.v1.' + accountId(), JSON.stringify((list || []).slice(-40)));
      } catch (e) {}
    }

    function esc(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
      });
    }

    function dayLabel(index, language, offset) {
      if (offset === 0) return language === 'en' ? 'Today' : 'النهاردة';
      if (offset === 1) return language === 'en' ? 'Tomorrow' : 'بكرة';
      return language === 'en' ? DAY_NAMES_EN[index] : DAY_NAMES_AR[index];
    }

    /* ---- the context: everything the mind reads ------------------------- */
    var dayOffset = 0;
    var lastAnswers = [];

    function buildMind() {
      var core = typeof window !== 'undefined' ? window.KashKoolCore : null;
      var data = core ? core.getData() : { subjects: [], entries: [], homework: [], exams: [] };
      var now = new Date();
      var language = currentLanguage();
      var sessions = window.KashKoolFocusIntel ? window.KashKoolFocusIntel.loadSessions() : [];
      var stats = core ? core.getStudyStats() : [];

      var pace = paceModel(sessions, { now: now, days: 30 });
      var hours = hourProfile(sessions, { now: now, days: 30 });
      var tasks = Advisor.collectTasks(data, { now: now, language: language });

      /* The mind prices the work before it plans it. */
      tasks.forEach(function (task) {
        task.estimated = estimateMinutes(task, pace, {});
        task.attention = attentionCost(task, pace, {});
      });

      var pomo = pomoSettings();
      var capacity = capacityPreference();
      var busyUntil = Advisor.busyUntilToday(sessions, now);
      var load = subjectLoad(tasks, sessions, { now: now, days: 7 });
      load.days = 7;

      var week = Advisor.planWeek(tasks, {
        now: now,
        language: language,
        workMinutes: pomo.work,
        breakMinutes: pomo.brk,
        capacityMinutes: capacity,
        busyUntil: busyUntil,
        peakHours: hours.peakHours,
        attentionBudget: capacity,
      });

      var plan = week.days[Math.min(dayOffset, week.days.length - 1)].plan;
      plan.deferred.forEach(function (item) {
        item.suggestion = Advisor.suggestNextSlot(tasks, item, { now: now, weekAheadDays: 7 });
      });

      var forecastData = forecast(tasks, week, { pace: pace });
      var readiness = examReadiness(tasks, week, { now: now, pace: pace, workMinutes: pomo.work });
      var learning = learningProfile(sessions, { now: now, days: 30 });
      var fixes = conflictFix(tasks, { dayStart: '07:00', dayEnd: '23:00' });
      var promises = promiseState(loadPromises(), tasks, { now: now });

      var advice = Advisor.advise({
        tasks: tasks,
        plan: plan,
        week: week,
        now: now,
        language: language,
        focus: window.KashKoolFocusIntel
          ? window.KashKoolFocusIntel.summarize(sessions, { days: 14, now: now.getTime() })
          : null,
        dayOffset: dayOffset,
        minutesThisWeek: studyMinutesThisWeek(stats, now),
        weeklyGoal: weeklyGoal(),
        data: data,
      });

      advice = advice.concat(mindAdvice({ pace: pace, hours: hours, load: load, readiness: readiness, fixes: fixes, promises: promises, week: week, tasks: tasks }, language));

      return {
        data: data,
        tasks: tasks,
        plan: plan,
        week: week,
        advice: advice,
        pace: pace,
        hours: hours,
        load: load,
        readiness: readiness,
        learning: learning,
        fixes: fixes,
        promises: promises,
        forecast: forecastData,
        now: now,
        language: language,
        dayOffset: dayOffset,
        capacity: capacity,
        pomo: pomo,
      };
    }

    /* The mind adds its own reading of the numbers it computed. */
    function mindAdvice(context, language) {
      var items = [];

      if (context.pace && context.pace.slow && context.pace.sessions >= 3) {
        items.push({
          id: 'slow-pace',
          severity: 'mid',
          code: 'slow-pace',
          title: say(language, 'انت بتاخد وقت أطول من المخطط', 'You take longer than the plan expects'),
          body: say(
            language,
            'في آخر ' + context.pace.sessions + ' جلسة، وقتك الفعلي كان ' + context.pace.factor + '× الوقت المخطط، فالخطة بتقدّر الوقت الحقيقي.',
            'Across ' + context.pace.sessions + ' rounds your real time was ' + context.pace.factor + '× the planned time, so the plan now uses the real number.',
          ),
          reason: say(language, 'محسوب من جلسات التركيز المسجّلة', 'computed from your recorded focus rounds'),
          action: { type: 'none' },
        });
      }

      if (context.hours && context.hours.peakHours.length) {
        var list = context.hours.peakHours.slice(0, 3).map(function (hour) {
          return String(hour).padStart(2, '0') + ':00';
        });
        items.push({
          id: 'peak-hours',
          severity: 'low',
          code: 'peak-hours',
          title: say(language, 'ذروتك معروفة', 'Your peak hours are known'),
          body: say(
            language,
            'تركيزك أعلى في ' + list.join(' و ') + '، فالشغل المهم بيتخطّط هناك.',
            'Your focus is highest at ' + list.join(' and ') + ', so the heavy work is planned there.',
          ),
          reason: say(language, 'من ' + context.hours.sessions + ' جلسة مسجّلة', 'from ' + context.hours.sessions + ' recorded rounds'),
          action: { type: 'none' },
        });
      }

      context.readiness.forEach(function (exam) {
        if (exam.readiness >= 80) return;
        items.push({
          id: 'readiness:' + exam.id,
          severity: exam.daysLeft <= 2 ? 'high' : 'mid',
          code: 'exam-readiness',
          title: say(language, '«' + exam.title + '» جاهزيتك ' + exam.readiness + '٪', '"' + exam.title + '" is ' + exam.readiness + '% ready'),
          body: say(
            language,
            'محتاج ' + exam.sessionsNeeded + ' جلسة مراجعة ومخططة ' + exam.sessionsPlanned + '، والتغطية ' + exam.coverage + '٪.',
            'It needs ' + exam.sessionsNeeded + ' revision sessions, ' + exam.sessionsPlanned + ' are planned, and the coverage is ' + exam.coverage + '%.',
          ),
          reason: say(language, 'باقي ' + exam.daysLeft + ' يوم على الامتحان', exam.daysLeft + ' day(s) before the exam'),
          action: { type: 'prep-exam' },
        });
      });

      if (context.fixes.length) {
        items.push({
          id: 'conflict-fix',
          severity: 'high',
          code: 'conflict-fix',
          title: say(language, 'في تعارض وفي مكان فاضي ليه', 'There is a clash and a free slot for it'),
          body: say(
            language,
            '«' + (context.fixes[0].title || 'ميعاد') + '» تتعارض مع «' + (context.fixes[0].with || 'ميعاد') + '»، وفي وقت فاضي الساعة ' + context.fixes[0].moveTo + '.',
            '"' + (context.fixes[0].title || 'an appointment') + '" clashes with "' + (context.fixes[0].with || 'an appointment') + '", and ' + context.fixes[0].moveTo + ' is free.',
          ),
          reason: say(language, 'الوقت فاضي محسوب من جدولك', 'the free window is computed from your own schedule'),
          action: { type: 'fix-conflict' },
        });
      }

      if (context.promises && context.promises.broken) {
        items.push({
          id: 'promise-broken',
          severity: 'mid',
          code: 'promise-broken',
          title: say(language, 'وعد مشوف', 'A promise was missed'),
          body: say(
            language,
            context.promises.broken + ' وعد مضى عليه الموعد من غير ما يتعمل.',
            context.promises.broken + ' promise(s) passed their date without being done.',
          ),
          reason: say(language, 'العقل بيتابع الأوامر، مش بيلومك', 'the mind keeps track, it does not blame you'),
          action: { type: 'none' },
        });
      }

      return items;
    }

    /* ---- rendering ------------------------------------------------------ */

    function statCell(value, note) {
      return (
        '<div class="kk-sync-cell"><b data-sync-value>' + esc(value) + '</b><span data-sync-note>' + esc(note) + '</span></div>'
      );
    }

    function confidenceBadge(confidence, language) {
      var level = confidence && confidence.level ? confidence.level : 'low';
      var samples = confidence && confidence.samples ? confidence.samples : 0;
      return (
        '<span class="kkMind-conf" data-level="' +
        esc(level) +
        '">' +
        esc(confidenceLabel(confidence, language)) +
        (samples ? ' · ' + samples + (language === 'en' ? ' samples' : ' عيّنة') : '') +
        '</span>'
      );
    }

    function renderHours(context) {
      var host = $('kkMindHours');
      if (!host) return;
      var language = context.language;
      var hours = context.hours.hours;
      var peak = context.hours.peakHours;

      if (!context.hours.sessions) {
        host.innerHTML =
          '<div class="kk-sync-empty">' +
          (language === 'en'
            ? 'No focus round recorded yet. Study a little and this map will show when your head is sharpest.'
            : 'لسه مفيش جلسة تركيز مسجّلة. ذاكر شوية وهتعرف خريطة الساعات بتاعتك.') +
          '</div>';
        var note = $('kkMindHoursNote');
        if (note) note.textContent = '';
        var conf = $('kkMindHoursConfidence');
        if (conf) conf.innerHTML = '';
        return;
      }

      host.innerHTML = hours
        .map(function (row) {
          var height = row.sessions ? Math.max(8, Math.round((row.score / 100) * 100)) : 4;
          var isPeak = peak.indexOf(row.hour) >= 0;
          return (
            '<div class="kkMind-hour' +
            (isPeak ? ' is-peak' : '') +
            (row.sessions ? '' : ' is-empty') +
            '" title="' +
            esc(
              String(row.hour).padStart(2, '0') +
                ':00 — ' +
                (row.sessions
                  ? row.score + ' · ' + row.sessions + ' ' + (language === 'en' ? 'rounds' : 'جلسة')
                  : language === 'en'
                    ? 'no data'
                    : 'مفيش بيانات'),
            ) +
            '"><span class="kkMind-hour__bar" style="--h:' +
            height +
            '%"></span><small>' +
            (row.hour % 3 === 0 ? String(row.hour).padStart(2, '0') : '') +
            '</small></div>'
          );
        })
        .join('');

      var best = context.hours.best[0];
      var note = $('kkMindHoursNote');
      if (note) {
        note.textContent = best
          ? language === 'en'
            ? 'Your sharpest hour is ' + String(best.hour).padStart(2, '0') + ':00 (focus ' + best.score + '). The plan puts the heavy work there.'
            : 'أنضف ساعة عندك ' + String(best.hour).padStart(2, '0') + ':٠٠ (تركيز ' + best.score + ')، والخطة بتحط الشغل المهم هناك.'
          : '';
      }
      var conf = $('kkMindHoursConfidence');
      if (conf) conf.innerHTML = confidenceBadge(context.hours.confidence, language);
    }

    function renderPlan(context) {
      var host = $('kkMindPlan');
      if (!host) return;
      var language = context.language;
      var plan = context.plan;

      if (!plan.blocks.length) {
        host.innerHTML =
          '<div class="kk-sync-empty">' +
          (language === 'en'
            ? 'Nothing to plan for this day yet. Add a lesson or a piece of homework and come back.'
            : 'مفيش حاجة تتخطط في اليوم ده بعد. ضيف درس أو واجب واقفل تاني.') +
          '</div>';
        return;
      }

      var rows = plan.blocks
        .map(function (block) {
          var reasons = (block.reasons || [])
            .map(function (item) {
              return '<i class="kk-advisor-chip">' + esc(item.text) + '</i>';
            })
            .join('');
          var parts = block.parts
            ? '<span class="kk-advisor-part">' +
              (language === 'en' ? 'part ' + block.part + ' of ' + block.parts : 'الجزء ' + block.part + ' من ' + block.parts) +
              '</span>'
            : '';
          var score = block.score == null ? '' : '<span class="kk-advisor-score">' + block.score + '</span>';
          var live = block.now ? '<span class="kk-advisor-now">' + (language === 'en' ? 'now' : 'دلوقتي') + '</span>' : '';
          var upcoming = block.next ? '<span class="kk-advisor-next">' + (language === 'en' ? 'next' : 'الجاي') + '</span>' : '';
          var startStudy = block.kind === 'study'
            ? '<button class="kkMind-startStudy" type="button" data-start-study data-subject-id="' +
              esc(block.subjectId || '') +
              '" title="' +
              esc(language === 'en'
                ? 'Start the current focus preset and record the time for this subject.'
                : 'ابدأ جلسة التركيز الحالية وسجّل وقتها على المادة دي.') +
              '">' +
              (language === 'en' ? 'Start focus session' : 'ابدأ جلسة تركيز') +
              '</button>'
            : '';
          return (
            '<div class="kk-advisor-block" data-kind="' +
            esc(block.kind) +
            '"><span class="kk-advisor-block__time">' +
            esc(block.start) +
            ' – ' +
            esc(block.end) +
            '</span><div class="kk-advisor-block__body"><b>' +
            esc(block.label || block.title) +
            '</b>' +
            (block.subjectName ? '<span class="kk-advisor-block__subject">' + esc(block.subjectName) + '</span>' : '') +
            '<div class="kk-advisor-chips">' +
            live +
            upcoming +
            reasons +
            parts +
            score +
            '</div>' +
            startStudy +
            '</div></div>'
          );
        })
        .join('');

      var deferred = plan.deferred.length
        ? '<div class="kk-advisor-deferred"><b>' +
          (language === 'en' ? 'Left for another day' : 'اتأجل لبكرة') +
          '</b><span>' +
          plan.deferred
            .map(function (item) {
              var base = esc(item.title || '') + ' (' + item.minutes + ' ' + (language === 'en' ? 'min' : 'دقيقة') + ')';
              if (!item.suggestion) return base;
              var day = item.suggestion.dayOffset === 0
                ? language === 'en'
                  ? 'today'
                  : 'النهارده'
                : item.suggestion.dayOffset === 1
                  ? language === 'en'
                    ? 'tomorrow'
                    : 'بكرة'
                  : language === 'en'
                    ? DAY_NAMES_EN[item.suggestion.day]
                    : DAY_NAMES_AR[item.suggestion.day];
              var hint = language === 'en'
                ? 'do it ' + day + ' at ' + item.suggestion.start
                : 'ينفع تعمله ' + day + ' الساعة ' + item.suggestion.start;
              return base + ' — ' + esc(hint);
            })
            .join(' · ') +
          '</span></div>'
        : '';

      host.innerHTML = rows + deferred;
    }

    function renderLoad(context) {
      var host = $('kkMindLoad');
      if (!host) return;
      var language = context.language;
      var days = context.week.days;
      var capacity = context.capacity;

      var rows = days.map(function (day) {
        var plan = day.plan;
        var attention = plan.attention ? plan.attention.used : 0;
        var budget = plan.attention ? plan.attention.budget : capacity;
        var percent = budget ? Math.round((attention / budget) * 100) : 0;
        return {
          day: day,
          attention: attention,
          budget: budget,
          percent: percent,
          over: percent > 100,
        };
      });

      /* The bars are measured against the heaviest day, so the chart
         shows the shape of the week and not only the numbers. */
      var peak = rows.reduce(function (max, row) {
        return Math.max(max, row.attention);
      }, 0);

      var bars = rows
        .map(function (row) {
          var height = peak ? clamp(Math.round((row.attention / peak) * 100), 4, 100) : 4;
          return (
            '<div class="kkMind-load__day' +
            (row.over ? ' is-over' : '') +
            (row.day.offset === context.dayOffset ? ' is-current' : '') +
            '" title="' +
            esc(
              dayLabel(row.day.day, language, row.day.offset) +
                ' — ' +
                row.attention +
                '/' +
                row.budget +
                (language === 'en' ? ' points' : ' نقطة'),
            ) +
            '"><span class="kkMind-load__bar" style="--h:' +
            height +
            '%"></span><b>' +
            esc(dayLabel(row.day.day, language, row.day.offset)) +
            '</b><small>' +
            row.attention +
            '</small></div>'
          );
        })
        .join('');

      var heavy = rows.slice().sort(function (a, b) {
        return b.attention - a.attention;
      })[0];

      host.innerHTML =
        '<div class="kkMind-load__chart">' +
        bars +
        '</div>' +
        '<p class="kkMind-card__note">' +
        (heavy && heavy.attention
          ? language === 'en'
            ? 'The heaviest day is ' + dayLabel(heavy.day.day, language, heavy.day.offset) + ' with ' + heavy.attention + ' attention points.'
            : 'أثقل يوم هو ' + dayLabel(heavy.day.day, language, heavy.day.offset) + ' بـ ' + heavy.attention + ' نقطة انتباه.'
          : language === 'en'
            ? 'Nothing is planned yet.'
            : 'مفيش حاجة متخططة بعد.') +
        '</p>';
    }

    function renderLearningProfile(context) {
      var host = $('kkMindLearning');
      if (!host) return;
      var language = context.language;
      var english = language === 'en';
      var profile = context.learning;
      var overall = profile && profile.overall ? profile.overall : null;

      if (!overall || !overall.sessions) {
        host.innerHTML =
          '<div class="kk-sync-empty">' +
          (english
            ? 'No focus history in the last 30 days yet. Record a few sessions and the mind will start learning your patterns.'
            : 'لسه مفيش جلسات تركيز في آخر 30 يوم. سجّل شوية جلسات، والعقل هيبدأ يلاحظ أنماط مذاكرتك.') +
          '</div>';
        return;
      }

      function metric(label, value, note) {
        return (
          '<div class="kkMind-memory__stat"><span>' +
          esc(label) +
          '</span><b>' +
          esc(value) +
          '</b><small>' +
          esc(note) +
          '</small></div>'
        );
      }

      function percent(value) {
        return value === null || value === undefined ? '—' : String(value) + '%';
      }

      var score = overall.averageScore === null ? '—' : String(overall.averageScore) + '/100';
      var goalRate = percent(overall.goalHitRate);
      var stepRate = percent(overall.stepCompletion);
      var time = Math.round(overall.actualMinutes) + ' / ' + Math.round(overall.plannedMinutes) + ' ' +
        (english ? 'min' : 'دقيقة');
      var subjectNames = {};
      (context.data && Array.isArray(context.data.subjects) ? context.data.subjects : []).forEach(function (subject) {
        if (subject && subject.id) subjectNames[String(subject.id)] = subject.name || subject.title || '';
      });

      var subjectRows = Object.keys(profile.bySubject || {})
        .map(function (subjectId) {
          return {
            id: subjectId,
            name: subjectNames[subjectId] || subjectId,
            stats: profile.bySubject[subjectId],
          };
        })
        .sort(function (a, b) {
          return b.stats.sessions - a.stats.sessions || a.name.localeCompare(b.name);
        })
        .map(function (row) {
          var subjectScore = row.stats.averageScore === null ? '—' : String(row.stats.averageScore) + '/100';
          return (
            '<div class="kkMind-memory__subject"><b>' +
            esc(row.name) +
            '</b><span>' +
            esc(String(row.stats.sessions) + ' ' + (english ? 'rounds' : 'جلسة')) +
            '</span><span>' +
            esc((english ? 'Focus ' : 'التركيز ') + subjectScore) +
            '</span><span>' +
            esc((english ? 'Goals ' : 'تحقيق الهدف ') + percent(row.stats.goalHitRate)) +
            '</span><span>' +
            esc((english ? 'Steps ' : 'إكمال الخطوات ') + percent(row.stats.stepCompletion)) +
            '</span></div>'
          );
        })
        .join('');

      host.innerHTML =
        '<div class="kkMind-memory__head"><span>' +
        (english ? 'Based on your last 30 days' : 'بناءً على آخر 30 يوم') +
        '</span><span class="kkMind-conf" data-level="' +
        esc(overall.confidence.level) +
        '">' +
        esc(confidenceLabel(overall.confidence, language)) +
        '</span></div><div class="kkMind-memory__stats">' +
        metric(english ? 'Focus rounds' : 'جلسات التركيز', String(overall.sessions), english ? 'recorded sessions' : 'جلسة مسجلة') +
        metric(english ? 'Average focus' : 'متوسط التركيز', score, english ? 'valid focus scores' : 'من التقييمات الصحيحة') +
        metric(english ? 'Goal reached' : 'تحقيق الهدف', goalRate, String(overall.goalHit) + '/' + String(overall.goalAnswered) + (english ? ' answered' : ' إجابة')) +
        metric(english ? 'Steps completed' : 'إكمال الخطوات', stepRate, String(overall.stepsDone) + '/' + String(overall.stepsPlanned) + (english ? ' steps' : ' خطوة')) +
        metric(english ? 'Actual / planned time' : 'الوقت الفعلي / المخطط', time, english ? 'minutes across recorded rounds' : 'دقيقة في الجلسات المسجلة') +
        '</div><div class="kkMind-memory__subjects">' +
        (subjectRows || '<div class="kk-sync-empty">' +
          (english ? 'No subject-linked sessions recorded yet.' : 'مفيش جلسات مرتبطة بمواد دراسية لسه.') +
          '</div>') +
        '</div>';
    }

    function renderReadiness(context) {
      var host = $('kkMindReadiness');
      if (!host) return;
      var language = context.language;

      if (!context.readiness.length) {
        host.innerHTML =
          '<div class="kk-sync-empty">' +
          (language === 'en'
            ? 'No exam in the coming days. The mind will measure your readiness when there is one.'
            : 'مفيش امتحان في الأيام الجاية. العقل هيقيس جاهزيتك لما يكون فيه امتحان.') +
          '</div>';
        return;
      }

      host.innerHTML = context.readiness
        .map(function (exam) {
          var dash = Math.round((exam.readiness / 100) * 2 * Math.PI * 26);
          return (
            '<div class="kkMind-exam" data-ready="' +
            (exam.ready ? 'yes' : 'no') +
            '"><svg class="kkMind-gauge" viewBox="0 0 60 60" aria-hidden="true">' +
            '<circle class="kkMind-gauge__track" cx="30" cy="30" r="26"></circle>' +
            '<circle class="kkMind-gauge__value" cx="30" cy="30" r="26" stroke-dasharray="' +
            dash +
            ' 999"></circle></svg>' +
            '<div class="kkMind-exam__body"><b>' +
            esc(exam.title || (language === 'en' ? 'Exam' : 'امتحان')) +
            '</b><span>' +
            (language === 'en'
              ? 'in ' + exam.daysLeft + ' day(s) · ' + exam.sessionsPlanned + '/' + exam.sessionsNeeded + ' sessions · coverage ' + exam.coverage + '%'
              : 'بعد ' + exam.daysLeft + ' يوم · ' + exam.sessionsPlanned + '/' + exam.sessionsNeeded + ' جلسة · تغطية ' + exam.coverage + '٪') +
            '</span><small>' +
            (language === 'en'
              ? 'Needs ' + exam.neededMinutes + ' minutes of revision.'
              : 'محتاج ' + exam.neededMinutes + ' دقيقة مراجعة.') +
            '</small></div>' +
            '<button class="ghost kkMind-exam__btn" type="button" data-exam="' +
            esc(exam.id) +
            '">' +
            (language === 'en' ? 'Prepare it' : 'حضّره') +
            '</button></div>'
          );
        })
        .join('');
    }

    function renderPromise(context) {
      var host = $('kkMindPromise');
      if (!host) return;
      var language = context.language;
      var promises = context.promises;
      var forecastData = context.forecast;

      var top = forecastData
        ? forecastData.items.filter(function (item) {
            return item.ready;
          })[0]
        : null;
      var late = forecastData
        ? forecastData.items.filter(function (item) {
            return item.late;
          })[0]
        : null;

      var rows = promises.rows
        .slice(-4)
        .reverse()
        .map(function (row) {
          var mark = row.status === 'kept' ? '✓' : row.status === 'broken' ? '✕' : '…';
          var label =
            row.status === 'kept'
              ? language === 'en'
                ? 'kept'
                : 'محفوظ'
              : row.status === 'broken'
                ? language === 'en'
                  ? 'missed'
                  : 'مشوف'
                : language === 'en'
                  ? 'open'
                  : 'مفتوح';
          return (
            '<div class="kkMind-promise__row" data-status="' +
            esc(row.status) +
            '"><span class="kkMind-promise__mark">' +
            mark +
            '</span><b>' +
            esc(row.title) +
            '</b><span>' +
            esc(row.day) +
            '</span><small>' +
            esc(label) +
            '</small></div>'
          );
        })
        .join('');

      host.innerHTML =
        '<div class="kkMind-promise__head"><b>' +
        (language === 'en'
          ? 'The mind keeps your promises'
          : 'العقل بيتابع أوامرك') +
        '</b><span>' +
        (language === 'en'
          ? promises.kept + ' kept · ' + promises.broken + ' missed · streak ' + promises.streak
          : promises.kept + ' محفوظ · ' + promises.broken + ' مشوف · سلسلة ' + promises.streak) +
        '</span></div>' +
        (rows ? '<div class="kkMind-promise__list">' + rows + '</div>' : '') +
        (top
          ? '<div class="kkMind-promise__next"><span>' +
            (language === 'en'
              ? 'The mind expects "' + top.title + '" to be done on ' + top.readyOn + ' at ' + top.readyAt
              : 'العقل متوقّع «' + top.title + '» يخلص يوم ' + top.readyOn + ' الساعة ' + top.readyAt) +
            '</span><button class="ghost" type="button" id="kkMindPromiseBtn">' +
            (language === 'en' ? 'I promise' : 'أوعدك') +
            '</button></div>'
          : late
            ? '<div class="kkMind-promise__next"><span>' +
              (language === 'en'
                ? '"' + late.title + '" will not fit in this week.'
                : '«' + late.title + '» مش هيخلص في الأسبوع ده.') +
              '</span></div>'
            : '');
    }

    function renderAdvice(context) {
      var host = $('kkMindAdvice');
      if (!host) return;
      var language = context.language;
      if (!context.advice.length) {
        host.innerHTML =
          '<div class="kk-sync-empty">' +
          (language === 'en' ? 'Nothing needs attention.' : 'مفيش حاجة محتاجة انتباه.') +
          '</div>';
        return;
      }
      host.innerHTML = context.advice
        .map(function (item) {
          return (
            '<div class="kk-advisor-advice__row" data-severity="' +
            esc(item.severity) +
            '"><div class="kk-advisor-advice__text"><b>' +
            esc(item.title) +
            '</b><span>' +
            esc(item.body) +
            '</span><small>' +
            esc(item.reason || '') +
            '</small></div></div>'
          );
        })
        .join('');
    }

    function renderHero(context) {
      var language = context.language;
      var plan = context.plan;
      var top = plan.candidates.length ? plan.candidates[0].task : null;
      var urgent = context.advice.filter(function (item) {
        return item.severity === 'high';
      }).length;

      var stats = $('kkMindStats');
      if (stats) {
        stats.innerHTML =
          statCell(
            top ? String(top.title || (language === 'en' ? 'A task' : 'مهمة')) : '—',
            language === 'en' ? 'first priority' : 'أولوية النهارده',
          ) +
          statCell(
            String(plan.totals.study),
            language === 'en' ? 'minutes of study planned' : 'دقيقة مذاكرة في الخطة',
          ) +
          statCell(
            String(urgent),
            language === 'en' ? 'things need attention' : 'حاجة محتاجة انتباه',
          ) +
          statCell(
            String(plan.totals.free),
            language === 'en' ? 'free minutes left' : 'دقيقة فاضية في اليوم',
          );
      }

      var title = $('kkMindNowTitle');
      var text = $('kkMindNowText');
      var headline = '';
      var detail = '';
      if (plan.live) {
        headline = language === 'en'
          ? 'Right now: ' + (plan.live.label || plan.live.title || 'a session')
          : 'دلوقتي: ' + (plan.live.label || plan.live.title || 'جلسة');
        detail = plan.next
          ? language === 'en'
            ? 'Next: ' + (plan.next.label || plan.next.title) + ' at ' + plan.next.start
            : 'الجاي: ' + (plan.next.label || plan.next.title) + ' الساعة ' + plan.next.start
          : language === 'en'
            ? 'Nothing else is planned today.'
            : 'مفيش حاجة تانية متخططة النهارده.';
      } else if (top) {
        headline = language === 'en' ? 'First priority: ' + (top.title || 'a task') : 'أولوية النهارده: ' + (top.title || 'مهمة');
        detail = context.advice.length ? context.advice[0].body : '';
        if (plan.next) {
          detail += language === 'en' ? ' Next at ' + plan.next.start + '.' : ' والجاي الساعة ' + plan.next.start + '.';
        }
      } else {
        headline = language === 'en' ? 'Nothing is waiting for you.' : 'مفيش حاجة مستنياك.';
        detail = context.advice.length ? context.advice[0].body : '';
      }
      if (title) title.textContent = headline;
      if (text) text.textContent = detail;
    }

    function renderDayPicker(context) {
      var select = $('kkMindDay');
      if (!select) return;
      var language = context.language;
      var now = context.now;
      var options = [];
      for (var offset = 0; offset < 7; offset++) {
        var index = (dayIndex(now) + offset) % 7;
        var date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        date.setDate(date.getDate() + offset);
        options.push(
          '<option value="' +
            offset +
            '">' +
            esc(dayLabel(index, language, offset)) +
            ' — ' +
            esc(dateKey(date)) +
            '</option>',
        );
      }
      select.innerHTML = options.join('');
      select.value = String(context.dayOffset);
      var label = $('kkMindDayLabel');
      if (label) {
        label.textContent = dayLabel((dayIndex(now) + context.dayOffset) % 7, language, context.dayOffset);
      }
    }

    function renderAnswers(context) {
      var host = $('kkMindAnswers');
      if (!host) return;
      var language = context.language;
      if (!lastAnswers.length) {
        host.innerHTML = '';
        return;
      }
      host.innerHTML = lastAnswers
        .slice()
        .reverse()
        .slice(0, 3)
        .map(function (item) {
          var data = (item.data || [])
            .map(function (row) {
              return '<i class="kk-advisor-chip">' + esc(row.label) + ': ' + esc(row.value) + '</i>';
            })
            .join('');
          return (
            '<div class="kkMind-answer"><b>' +
            esc(item.title) +
            '</b><span>' +
            esc(item.body) +
            '</span>' +
            (data ? '<div class="kk-advisor-chips">' + data + '</div>' : '') +
            '<small>' +
            esc((item.reasons || []).join(' · ')) +
            '</small>' +
            confidenceBadge(item.confidence, language) +
            '</div>'
          );
        })
        .join('');
    }

    function renderTodayStrip(context) {
      var language = context.language;
      var plan = context.plan;
      var top = plan.candidates.length ? plan.candidates[0].task : null;
      var title = $('kkAdvisorTodayTitle');
      var text = $('kkAdvisorTodayText');
      if (!title || !text) return;

      if (plan.live) {
        title.textContent =
          language === 'en'
            ? 'Right now: ' + (plan.live.label || plan.live.title || 'a session')
            : 'دلوقتي: ' + (plan.live.label || plan.live.title || 'جلسة');
        text.textContent = plan.next
          ? language === 'en'
            ? 'Next: ' + (plan.next.label || plan.next.title) + ' at ' + plan.next.start
            : 'الجاي: ' + (plan.next.label || plan.next.title) + ' الساعة ' + plan.next.start
          : language === 'en'
            ? 'Nothing else is planned today.'
            : 'مفيش حاجة تانية متخططة النهارده.';
        return;
      }
      if (top) {
        title.textContent =
          language === 'en' ? 'First priority: ' + (top.title || 'a task') : 'أولوية النهارده: ' + (top.title || 'مهمة');
        var advice = context.advice[0];
        var detail = advice ? advice.body : '';
        if (plan.next) {
          detail += language === 'en' ? ' Next at ' + plan.next.start + '.' : ' والجاي الساعة ' + plan.next.start + '.';
        }
        text.textContent = detail;
        return;
      }
      title.textContent = language === 'en' ? 'Nothing is waiting for you.' : 'مفيش حاجة مستنياك دلوقتي.';
      text.textContent = context.advice.length ? context.advice[0].body : '';
    }

    function renderMind() {
      var context = buildMind();
      renderDayPicker(context);
      renderHero(context);
      renderTodayStrip(context);
      renderHours(context);
      renderPlan(context);
      renderLoad(context);
      renderReadiness(context);
      renderLearningProfile(context);
      renderPromise(context);
      renderAdvice(context);
      renderAnswers(context);
      return context;
    }

    /* ---- the actions the mind can carry out ----------------------------- */

    function notify(message) {
      var note = $('kkMindNote');
      if (note) note.textContent = message;
    }

    function applyPlan() {
      var context = buildMind();
      var blocks = context.plan.blocks.filter(function (block) {
        return block.kind === 'study';
      });
      if (!blocks.length) {
        notify(context.language === 'en' ? 'There is no study block in this plan.' : 'مفيش جلسة مذاكرة في الخطة دي.');
        return 0;
      }
      var core = window.KashKoolCore;
      if (!core || typeof core.addScheduleEntry !== 'function') {
        notify(context.language === 'en' ? 'The schedule cannot be changed from here.' : 'الجدول مش قابل للتعديل من هنا.');
        return 0;
      }

      var existing = {};
      (context.data.entries || []).forEach(function (entry) {
        existing[String(entry.from || '') + '|' + String(entry.to || '') + '|' + String(entry.title || '')] = true;
      });

      var added = 0;
      blocks.forEach(function (block) {
        var title = block.label || block.title;
        var key = block.start + '|' + block.end + '|' + title;
        if (existing[key]) return;
        existing[key] = true;
        core.addScheduleEntry({
          title: title,
          subjectId: block.subjectId,
          from: block.start,
          end: block.end,
          to: block.end,
          day: context.plan.day,
          note: (block.reasons || [])
            .map(function (item) {
              return item.text;
            })
            .join(' · '),
        });
        added += 1;
      });

      notify(
        context.language === 'en'
          ? added + ' study block(s) were added to the schedule.'
          : 'تمت إضافة ' + added + ' جلسة مذاكرة إلى جدولك.',
      );
      renderMind();
      return added;
    }

    /* Put the missing revision sessions of an exam on the schedule. */
    function prepExam(examId) {
      var context = buildMind();
      var exam = context.readiness.filter(function (row) {
        return row.id === examId;
      })[0];
      if (!exam) {
        notify(context.language === 'en' ? 'That exam is not in the coming days.' : 'الامتحان ده مش في الأيام الجاية.');
        return 0;
      }
      var core = window.KashKoolCore;
      if (!core || typeof core.addScheduleEntry !== 'function') {
        notify(context.language === 'en' ? 'The schedule cannot be changed from here.' : 'الجدول مش قابل للتعديل من هنا.');
        return 0;
      }

      var existing = {};
      (context.data.entries || []).forEach(function (entry) {
        existing[String(entry.from || '') + '|' + String(entry.to || '') + '|' + String(entry.title || '')] = true;
      });

      var added = 0;
      exam.blocks.forEach(function (block) {
        var day = context.week.days.filter(function (row) {
          return row.date === block.date;
        })[0];
        if (!day) return;
        var title = (context.language === 'en' ? 'Review: ' : 'مراجعة: ') + (exam.title || '');
        var key = block.start + '|' + block.end + '|' + title;
        if (existing[key]) return;
        existing[key] = true;
        core.addScheduleEntry({
          title: title,
          subjectId: exam.subjectId,
          from: block.start,
          end: block.end,
          to: block.end,
          day: day.day,
          note: (context.language === 'en' ? 'Revision for ' : 'مراجعة لـ') + (exam.title || ''),
        });
        added += 1;
      });

      notify(
        context.language === 'en'
          ? added + ' revision session(s) were added for "' + exam.title + '".'
          : 'تمت إضافة ' + added + ' جلسة مراجعة لـ«' + (exam.title || '') + '».',
      );
      renderMind();
      return added;
    }

    /* Move the appointment that clashes to the nearest free window. */
    function fixConflict(fixId) {
      var context = buildMind();
      var fix = context.fixes.filter(function (row) {
        return row.id === fixId;
      })[0];
      if (!fix) {
        notify(context.language === 'en' ? 'That clash is already sorted.' : 'التعارض ده اتظبط.');
        return 0;
      }
      var core = window.KashKoolCore;
      if (!core) return 0;

      var task = context.tasks.filter(function (row) {
        return row.id === fix.taskId;
      })[0];
      if (!task) return 0;

      core.addScheduleEntry({
        title: task.title,
        subjectId: task.subjectId,
        from: fix.moveTo,
        end: fix.moveEnd,
        to: fix.moveEnd,
        day: fix.day,
        note: (context.language === 'en' ? 'Moved by the mind from ' : 'نقلها العقل من ') + fix.moveFrom,
      });

      if (typeof core.removeScheduleEntry === 'function') {
        core.removeScheduleEntry(task.refId);
      }

      notify(
        context.language === 'en'
          ? '"' + (task.title || 'appointment') + '" moved to ' + fix.moveTo + '.'
          : '«' + (task.title || 'ميعاد') + '» اتنقل الساعة ' + fix.moveTo + '.',
      );
      renderMind();
      return 1;
    }

    /* A promise the mind will keep for you. */
    function makePromise() {
      var context = buildMind();
      var item = context.forecast.items.filter(function (row) {
        return row.ready;
      })[0];
      if (!item) {
        notify(context.language === 'en' ? 'Nothing to promise yet.' : 'مفيش حاجة تقدر ت promise عليها بعد.');
        return null;
      }
      var list = loadPromises();
      list.push({
        id: 'p-' + Date.now(),
        taskId: item.taskId,
        title: item.title,
        day: item.readyOn,
        at: item.readyAt,
        createdAt: Date.now(),
        status: 'open',
      });
      savePromises(list);
      notify(
        context.language === 'en'
          ? 'The mind will hold you to it on ' + item.readyOn + '.'
          : 'العقل هيفضظك على الموعد يوم ' + item.readyOn + '.',
      );
      renderMind();
      return item;
    }

    function ask(question) {
      var context = buildMind();
      /* One door: a command goes to the command brain, a question is
         answered here from the numbers of the day. */
      var route = routeQuestion(question, {
        now: context.now,
        language: context.language,
        subjects: context.data.subjects || [],
      });
      if (route.kind === 'command' && typeof window !== 'undefined' && window.KashKoolBrain) {
        var brain = window.KashKoolBrain;
        var result = brain.ask(question, {
          data: context.data,
          now: context.now,
          language: context.language,
        });
        renderBrainAnswer(result, context.language);
        return { kind: 'command', intent: route.intent, result: result };
      }
      var item = answer(question, context);
      lastAnswers.push(item);
      renderAnswers(context);
      return item;
    }

    /* The command brain writes its own answer, with its own proposal
       and its own confirmation. The room only gives it the floor. */
    function renderBrainAnswer(result, language) {
      var host = $('kkBrainOut');
      if (!host || !result) return;
      var html = '<b class="kk-brain-head">' + esc(result.headline) + '</b>';
      if (result.lines && result.lines.length) {
        html +=
          '<ul class="kk-brain-lines">' +
          result.lines
            .map(function (line) {
              return '<li>' + esc(line.text) + (line.reason ? '<small>' + esc(line.reason) + '</small>' : '') + '</li>';
            })
            .join('') +
          '</ul>';
      }
      if (result.warnings && result.warnings.length) {
        html +=
          '<ul class="kk-brain-warn">' +
          result.warnings.map(function (warning) { return '<li>' + esc(warning) + '</li>'; }).join('') +
          '</ul>';
      }
      if (result.proposal && result.proposal.actions.length) {
        html +=
          '<button class="primary" type="button" id="kkBrainConfirm">' +
          esc(language === 'en' ? 'Do it (' + result.proposal.actions.length + ')' : 'نفّذ (' + result.proposal.actions.length + ')') +
          '</button>';
      }
      host.innerHTML = html;
      var confirm = $('kkBrainConfirm');
      if (confirm) {
        confirm.addEventListener('click', function () {
          if (confirm.dataset.confirmed !== 'yes') {
            confirm.dataset.confirmed = 'yes';
            confirm.textContent = language === 'en' ? 'Press again to confirm' : 'اضغط تاني للتأكيد';
            window.setTimeout(function () {
              confirm.dataset.confirmed = 'no';
              confirm.textContent = language === 'en' ? 'Do it (' + result.proposal.actions.length + ')' : 'نفّذ (' + result.proposal.actions.length + ')';
            }, 12000);
            return;
          }
          confirm.dataset.confirmed = 'no';
          var count = window.KashKoolBrain.execute(result.proposal, window.KashKoolCore);
          host.innerHTML =
            '<b class="kk-brain-head">' +
            esc(
              count
                ? language === 'en'
                  ? count + ' change(s) done.'
                  : 'تم تنفيذ ' + count + ' عملية.'
                : language === 'en'
                  ? 'Nothing changed.'
                  : 'مفيش حاجة اتغيّرت.',
            ) +
            '</b>';
          renderMind();
        });
      }
    }

    /* ---- binding -------------------------------------------------------- */

    function confirmButton(button, label, action) {
      if (!button || button.__mindBound) return;
      button.__mindBound = true;
      var language = currentLanguage();
      button.addEventListener('click', function () {
        if (button.dataset.confirmed !== 'yes') {
          button.dataset.confirmed = 'yes';
          button.textContent = language === 'en' ? 'Press again to confirm' : 'اضغط تاني للتأكيد';
          window.setTimeout(function () {
            button.dataset.confirmed = 'no';
            button.textContent = label;
          }, 12000);
          return;
        }
        button.dataset.confirmed = 'no';
        button.textContent = label;
        action();
      });
    }

    function bind() {
      /* The strip above today's schedule speaks for the mind and opens
         its room. The settings card is a shortcut to the same place. */
      var openMind = function () {
        var core = window.KashKoolCore;
        if (core && typeof core.goTo === 'function') {
          core.goTo('mind');
          return;
        }
        var view = $('view-mind');
        if (view) view.hidden = false;
      };

      var todayBtn = $('kkAdvisorTodayBtn');
      if (todayBtn && !todayBtn.__mindBound) {
        todayBtn.__mindBound = true;
        todayBtn.addEventListener('click', openMind);
      }

      var openBtn = $('kkAdvisorOpen');
      if (openBtn && !openBtn.__mindBound) {
        openBtn.__mindBound = true;
        openBtn.addEventListener('click', openMind);
      }

      var refresh = $('kkMindRefresh');
      if (refresh && !refresh.__mindBound) {
        refresh.__mindBound = true;
        refresh.addEventListener('click', function () {
          renderMind();
        });
      }

      var apply = $('kkMindApply');
      confirmButton(apply, apply ? apply.textContent : '', applyPlan);

      var prep = $('kkMindPrep');
      confirmButton(prep, prep ? prep.textContent : '', function () {
        var context = buildMind();
        var exam = context.readiness[0];
        if (!exam) {
          notify(context.language === 'en' ? 'There is no exam to prepare.' : 'مفيش امتحان نحضّره.');
          return;
        }
        prepExam(exam.id);
      });

      var fix = $('kkMindFix');
      confirmButton(fix, fix ? fix.textContent : '', function () {
        var context = buildMind();
        var row = context.fixes[0];
        if (!row) {
          notify(context.language === 'en' ? 'There is no clash to sort.' : 'مفيش تعارض نرتّبه.');
          return;
        }
        fixConflict(row.id);
      });

      var planHost = $('kkMindPlan');
      if (planHost && !planHost.__mindStartBound) {
        planHost.__mindStartBound = true;
        planHost.addEventListener('click', function (event) {
          var button = event.target.closest ? event.target.closest('[data-start-study]') : null;
          if (!button) return;

          var core = window.KashKoolCore;
          var result = core && typeof core.startStudySession === 'function'
            ? core.startStudySession(button.getAttribute('data-subject-id') || '')
            : { ok: false, reason: 'unavailable' };

          if (result && result.ok) return;

          if (core && typeof core.goTo === 'function') core.goTo('pomo');
          var language = currentLanguage();
          var message = result && result.reason === 'running'
            ? (language === 'en' ? 'A focus session is already running. Finish or pause it before starting another.' : 'فيه جلسة تركيز شغالة بالفعل. خلّصها أو أوقفها مؤقتًا قبل ما تبدأ جلسة جديدة.')
            : result && result.reason === 'paused'
              ? (language === 'en' ? 'You have a paused session with progress. Resume or reset it first so its time is not lost.' : 'عندك جلسة متوقفة وفيها وقت متسجل. كمّلها أو صفّرها الأول عشان وقتها ما يضيعش.')
              : result && result.reason === 'break'
                ? (language === 'en' ? 'The timer is in a break phase. Finish or skip the break before starting study.' : 'المؤقّت في وقت راحة. خلّص الراحة أو تخطّاها قبل ما تبدأ المذاكرة.')
                : result && result.reason === 'subject-missing'
                  ? (language === 'en' ? 'This subject no longer exists. Refresh the plan and try again.' : 'المادة دي مش موجودة دلوقتي. حدّث الخطة وجرب تاني.')
                  : (language === 'en' ? 'The focus timer is not available right now.' : 'مؤقّت التركيز مش متاح دلوقتي.');
          notify(message);
        });
      }

      /* The promise button is drawn with the section, so the listener
         lives on the section itself and never gets lost. */
      var promiseHost = $('kkMindPromise');
      if (promiseHost && !promiseHost.__mindBound) {
        promiseHost.__mindBound = true;
        promiseHost.addEventListener('click', function (event) {
          var button = event.target.closest ? event.target.closest('#kkMindPromiseBtn') : null;
          if (!button) return;
          makePromise();
        });
      }

      var askBtn = $('kkMindAskBtn');
      if (askBtn && !askBtn.__mindBound) {
        askBtn.__mindBound = true;
        askBtn.addEventListener('click', function () {
          var input = $('kkMindAskInput');
          var question = input ? input.value : '';
          if (!question || !question.trim()) return;
          ask(question);
          if (input) input.value = '';
        });
      }

      var askInput = $('kkMindAskInput');
      if (askInput && !askInput.__mindBound) {
        askInput.__mindBound = true;
        askInput.addEventListener('keydown', function (event) {
          if (event.key !== 'Enter') return;
          var question = askInput.value;
          if (!question || !question.trim()) return;
          ask(question);
          askInput.value = '';
        });
      }

      var readiness = $('kkMindReadiness');
      if (readiness && !readiness.__mindBound) {
        readiness.__mindBound = true;
        readiness.addEventListener('click', function (event) {
          var button = event.target.closest ? event.target.closest('[data-exam]') : null;
          if (!button) return;
          prepExam(button.getAttribute('data-exam'));
        });
      }

      var dayPicker = $('kkMindDay');
      if (dayPicker && !dayPicker.__mindBound) {
        dayPicker.__mindBound = true;
        dayPicker.addEventListener('change', function () {
          var offset = Number(dayPicker.value);
          dayOffset = isFinite(offset) && offset >= 0 && offset < 7 ? offset : 0;
          renderMind();
        });
      }

      var capacity = $('kkMindCapacity');
      if (capacity && !capacity.__mindBound) {
        capacity.__mindBound = true;
        capacity.value = String(Math.round(capacityPreference() / 60));
        capacity.addEventListener('change', function () {
          var hours = saveCapacityPreference(capacity.value);
          capacity.value = String(hours);
          renderMind();
        });
      }

      var view = $('view-mind');
      if (view && typeof MutationObserver === 'function' && !view.__mindObserved) {
        view.__mindObserved = true;
        new MutationObserver(function () {
          if (!view.hidden) renderMind();
        }).observe(view, { attributes: true, attributeFilter: ['hidden'] });
      }

      try {
        if (!document.documentElement.__mindLangObserved) {
          document.documentElement.__mindLangObserved = true;
          new MutationObserver(function () {
            renderMind();
          }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
        }
      } catch (e) {}

      document.addEventListener('kashkool:data-changed', renderMind);
      document.addEventListener('kashkool:focus-session', renderMind);
      document.addEventListener('kashkool:lang', renderMind);

      renderMind();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }

  return {
    paceModel: paceModel,
    estimateMinutes: estimateMinutes,
    attentionCost: attentionCost,
    hourProfile: hourProfile,
    subjectLoad: subjectLoad,
    learningProfile: learningProfile,
    forecast: forecast,
    examReadiness: examReadiness,
    conflictFix: conflictFix,
    promiseState: promiseState,
    answer: answer,
    routeQuestion: routeQuestion,
    confidenceFor: confidenceFor,
    confidenceLabel: confidenceLabel,
    studySessionGate: studySessionGate,
  };
});
