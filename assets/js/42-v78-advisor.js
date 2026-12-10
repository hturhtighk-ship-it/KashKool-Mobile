/* ==============================================================
   JS 42/v80 · The advisor engine that knows your day
   --------------------------------------------------------------
   KashKool does not use any outside intelligence. The advisor is a
   set of honest rules that read the schedule, the homework, the
   exams and the recorded focus rounds, then say what should happen
   next and why.

   Every importance number comes from three factors:

     urgency   how close the deadline is                  (50%)
     weight    how much the task costs when it is skipped (30%)
     fit       how well the task fits the time left       (20%)

   What changed in v79, and why the advisor was worth upgrading:

     1. fit is honest now. It used to read the length of the
        task only. It now compares the task with the free time
        of the day that is being planned, so a long task on a
        short day really does score lower.
     2. the plan does not stand on the time you already spent.
        The last recorded focus round pushes the first free slot.
     3. two materials are not studied one after the other while
        another material is waiting. The plan interleaves them.
     4. the work that did not fit says when it can be done, with
        the exact day and hour of the next free window.
     5. the advisor looks at the whole week, so the warning about
        an exam without a review is raised on the day of the exam
        and not on an unrelated day.
     6. the advice knows the difference between "everything is
        fine" and "there is nothing here yet".

   The plan places the fixed hours first, then fills the gaps
   between them with the work that matters most, split into
   rounds that match the timer of the app. Nothing is written to
   the schedule without an explicit confirmation, and every
   suggestion carries the reason that produced it.

   The first half of the file is pure: no DOM, no clock, no
   randomness, so the browser and the Node test suite run exactly
   the same rules.
   ============================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolAdvisor = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = {
    dayStart: '07:00',
    dayEnd: '23:00',
    capacityMinutes: 240,
    workMinutes: 25,
    breakMinutes: 5,
    homeworkMinutes: 45,
    examMinutes: 60,
    examPrepMinutes: 60,
    examLeadDays: 3,
    weekAheadDays: 7,
  };

  var WEIGHTS = { urgency: 0.5, weight: 0.3, fit: 0.2 };
  var SEVERITY_ORDER = { high: 0, mid: 1, low: 2 };

  /* ---- small helpers ---------------------------------------------------- */

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function toNumber(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function say(language, ar, en) {
    return language === 'en' ? en : ar;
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
    var year = Number(parts[0]);
    var month = Number(parts[1]);
    var day = Number(parts[2]);
    if (!isFinite(year) || !isFinite(month) || !isFinite(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
    var d = new Date(year, month - 1, day);
    if (isNaN(d.getTime()) || d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
  }

  /* KashKool stores Saturday as day 0. */
  function dayIndex(date) {
    var d = date instanceof Date ? date : new Date(date);
    return (d.getDay() + 1) % 7;
  }

  /* Calendar days between two dates, ignoring the time of day. */
  function dayDistance(from, to) {
    var a = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
    var b = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
    return Math.round((b - a) / 86400000);
  }

  function parseClock(value, fallback) {
    var parts = String(value == null ? '' : value).split(':');
    var h = Number(parts[0]);
    var m = Number(parts[1]);
    if (!isFinite(h) || !isFinite(m)) return fallback;
    return clamp(h * 60 + m, 0, 24 * 60);
  }

  function formatClock(minutes) {
    var total = Math.max(0, Math.round(toNumber(minutes)));
    var h = Math.floor(total / 60) % 24;
    var m = total % 60;
    return pad2(h) + ':' + pad2(m);
  }

  function durationMinutes(from, to) {
    var a = parseClock(from, -1);
    var b = parseClock(to, -1);
    if (a < 0 || b < 0 || b <= a) return 0;
    return b - a;
  }

  function subjectName(data, subjectId) {
    var subjects = Array.isArray(data && data.subjects) ? data.subjects : [];
    var found = subjects.filter(function (item) {
      return item && item.id === subjectId;
    })[0];
    return found && found.name ? String(found.name) : '';
  }

  function reason(code, language) {
    var texts = {
      overdue: ['فات موعده', 'overdue'],
      'due-today': ['مستحق النهارده', 'due today'],
      'due-tomorrow': ['مستحق بكرة', 'due tomorrow'],
      'due-in-2-days': ['مستحق خلال يومين', 'due in two days'],
      'due-in-3-days': ['مستحق خلال تلاتة أيام', 'due in three days'],
      'due-this-week': ['مستحق خلال الأسبوع', 'due this week'],
      'due-later': ['مستحق بعدين', 'due later'],
      'exam-soon': ['امتحان قريب', 'exam coming up'],
      'starts-now': ['بدأ دلوقتي', 'starting now'],
      'starts-soon': ['قريب من البداية', 'starting soon'],
      'scheduled-today': ['ميعاد النهارده', 'scheduled today'],
      'no-time': ['من غير وقت محدد', 'no fixed time'],
      'scheduled-tomorrow': ['ميعاد بكرة', 'scheduled tomorrow'],
      'scheduled-later': ['ميعاد بعدين', 'scheduled later'],
      'long-task': ['محتاج وقت طويل', 'needs a long slot'],
      'short-task': ['سريع الخلوص', 'quick win'],
      'no-room': ['مش بيسع في الوقت الفاضي', 'does not fit the free time'],
      'same-subject': ['نفس المادة', 'same subject as before'],
      'after-studied': ['بعد ما ذاكرت', 'after what you already studied'],
      'peak-hour': ['في ذروتك', 'in your peak hour'],
      'attention': ['مستهلك انتباه', 'heavy on attention'],
    };
    var pair = texts[code] || [code, code];
    return { code: code, text: say(language, pair[0], pair[1]) };
  }

  /* ---- the tasks the advisor reads -------------------------------------- */

  function collectTasks(data, options) {
    options = options || {};
    var now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    var homeworkMinutes = Math.max(10, Math.round(toNumber(options.homeworkMinutes) || DEFAULTS.homeworkMinutes));
    var examMinutes = Math.max(15, Math.round(toNumber(options.examMinutes) || DEFAULTS.examMinutes));
    data = data && typeof data === 'object' ? data : {};
    var tasks = [];

    var entries = Array.isArray(data.entries) ? data.entries : [];
    entries.forEach(function (entry) {
      if (!entry) return;
      var day = Number(entry.day);
      if (!isFinite(day)) return;
      var from = entry.noTime ? '' : String(entry.from || '');
      var to = entry.noTime ? '' : String(entry.to || '');
      tasks.push({
        id: 'lesson:' + String(entry.id || entry.title || 'lesson'),
        refId: String(entry.id || ''),
        type: 'lesson',
        title: String(entry.title || ''),
        subjectId: String(entry.subjectId || ''),
        subjectName: subjectName(data, entry.subjectId),
        day: day,
        date: '',
        from: from,
        to: to,
        time: '',
        minutes: durationMinutes(from, to) || (from ? 60 : 0),
        fixed: !!from,
        done: false,
        note: String(entry.note || ''),
      });
    });

    var homework = Array.isArray(data.homework) ? data.homework : [];
    homework.forEach(function (item) {
      if (!item || item.done) return;
      tasks.push({
        id: 'homework:' + String(item.id || item.title || 'homework'),
        refId: String(item.id || ''),
        type: 'homework',
        title: String(item.title || ''),
        subjectId: String(item.subjectId || ''),
        subjectName: subjectName(data, item.subjectId),
        day: null,
        date: String(item.due || ''),
        from: '',
        to: '',
        time: '',
        minutes: homeworkMinutes,
        fixed: false,
        done: false,
        note: String(item.note || ''),
      });
    });

    var exams = Array.isArray(data.exams) ? data.exams : [];
    exams.forEach(function (exam) {
      if (!exam || !exam.date) return;
      tasks.push({
        id: 'exam:' + String(exam.id || exam.title || 'exam'),
        refId: String(exam.id || ''),
        type: 'exam',
        title: String(exam.title || ''),
        subjectId: String(exam.subjectId || ''),
        subjectName: subjectName(data, exam.subjectId),
        day: null,
        date: String(exam.date),
        from: '',
        to: '',
        time: String(exam.time || ''),
        minutes: examMinutes,
        fixed: true,
        done: false,
        note: String(exam.note || ''),
      });
    });

    return tasks;
  }

  /* ---- importance ------------------------------------------------------- */

  function scoreTask(task, options) {
    options = options || {};
    var language = options.language === 'en' ? 'en' : 'ar';
    var now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    var freeMinutes = toNumber(options.freeMinutes);
    task = task || {};
    var reasons = [];
    var urgency = 0;
    var weight = 0;

    if (task.type === 'lesson') {
      weight = 45;
      var today = dayIndex(now);
      var delta = task.day == null ? 0 : (Number(task.day) - today + 7) % 7;
      if (task.fixed && delta === 0) {
        var start = parseClock(task.from, 8 * 60);
        var hoursUntil = (start - (now.getHours() * 60 + now.getMinutes())) / 60;
        if (hoursUntil <= 1) {
          urgency = 92;
          reasons.push(reason('starts-now', language));
        } else if (hoursUntil <= 3) {
          urgency = 74;
          reasons.push(reason('starts-soon', language));
        } else {
          urgency = 52;
          reasons.push(reason('scheduled-today', language));
        }
      } else if (delta === 0) {
        urgency = 45;
        reasons.push(reason('no-time', language));
      } else if (delta === 1) {
        urgency = 38;
        reasons.push(reason('scheduled-tomorrow', language));
      } else {
        urgency = 26;
        reasons.push(reason('scheduled-later', language));
      }
      if (task.minutes >= 90) {
        weight += 6;
        reasons.push(reason('long-task', language));
      }
    } else {
      var due = parseYmd(task.date);
      var days = due ? dayDistance(now, due) : 999;
      if (days < 0) {
        urgency = 100;
        reasons.push(reason('overdue', language));
      } else if (days === 0) {
        urgency = 92;
        reasons.push(reason('due-today', language));
      } else if (days === 1) {
        urgency = 80;
        reasons.push(reason('due-tomorrow', language));
      } else if (days === 2) {
        urgency = 62;
        reasons.push(reason('due-in-2-days', language));
      } else if (days <= 3) {
        urgency = 46;
        reasons.push(reason('due-in-3-days', language));
      } else if (days <= 7) {
        urgency = 28;
        reasons.push(reason('due-this-week', language));
      } else {
        urgency = 14;
        reasons.push(reason('due-later', language));
      }

      if (task.type === 'exam') {
        weight = 92;
        if (days <= 3) {
          weight = 100;
          reasons.push(reason('exam-soon', language));
        }
      } else if (task.type === 'exam-prep') {
        /* A review for an exam carries the weight of the exam itself. */
        weight = days <= 1 ? 100 : 86;
        if (days <= 3) reasons.push(reason('exam-soon', language));
      } else {
        weight = 62;
        if (days <= 1) weight = 72;
      }
    }

    var fit;
    if (task.type === 'exam') {
      fit = 60;
    } else if (task.minutes <= 30) {
      fit = 95;
      reasons.push(reason('short-task', language));
    } else if (task.minutes <= 60) {
      fit = 84;
    } else if (task.minutes <= 90) {
      fit = 68;
    } else if (task.minutes <= 120) {
      fit = 52;
    } else {
      fit = 36;
    }

    /* The fit is honest when the day that is being planned is known: a
       task that does not fit the free time of that day is worth less. */
    if (task.type !== 'exam' && isFinite(freeMinutes) && freeMinutes > 0) {
      if (task.minutes > freeMinutes) {
        fit = Math.round(fit * clamp(freeMinutes / task.minutes, 0.2, 1));
        reasons.push(reason('no-room', language));
      }
    }

    var score = Math.round(
      clamp(urgency, 0, 100) * WEIGHTS.urgency +
        clamp(weight, 0, 100) * WEIGHTS.weight +
        clamp(fit, 0, 100) * WEIGHTS.fit,
    );

    return {
      score: score,
      urgency: Math.round(clamp(urgency, 0, 100)),
      weight: Math.round(clamp(weight, 0, 100)),
      fit: Math.round(clamp(fit, 0, 100)),
      reasons: reasons,
    };
  }

  function rankTasks(tasks, options) {
    options = options || {};
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    return list
      .map(function (task) {
        var scored = scoreTask(task, options);
        return {
          task: task,
          score: scored.score,
          urgency: scored.urgency,
          weight: scored.weight,
          fit: scored.fit,
          reasons: scored.reasons,
        };
      })
      .sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        if (a.task.minutes !== b.task.minutes) return a.task.minutes - b.task.minutes;
        return a.task.id < b.task.id ? -1 : 1;
      });
  }

  /* The direct answer to "which one matters more". */
  function compareTasks(a, b, options) {
    options = options || {};
    var language = options.language === 'en' ? 'en' : 'ar';
    var sa = scoreTask(a, options);
    var sb = scoreTask(b, options);
    var firstWins = sa.score >= sb.score;
    var margin = Math.abs(sa.score - sb.score);
    var why = [];

    if (sa.urgency !== sb.urgency) {
      why.push(
        say(
          language,
          'الأقرب في موعده هو ' + (firstWins ? 'الأول' : 'الثاني') + '.',
          'The closer deadline belongs to the ' + (firstWins ? 'first' : 'second') + ' one.',
        ),
      );
    }
    if (sa.weight !== sb.weight) {
      why.push(
        say(
          language,
          'التكلفة لو اتأخر أكبر في ' + (firstWins ? 'الأول' : 'الثاني') + '.',
          'The cost of delay is higher for the ' + (firstWins ? 'first' : 'second') + ' one.',
        ),
      );
    }
    if (sa.fit !== sb.fit) {
      why.push(
        say(
          language,
          'الوقت المتبقي بيتنفذ فيه ' + (firstWins ? 'الأول' : 'الثاني') + ' أسهل.',
          'The ' + (firstWins ? 'first' : 'second') + ' one fits the remaining time better.',
        ),
      );
    }
    if (!why.length) {
      why.push(say(language, 'النقطتين متقاربتين في الأهمية.', 'The two are equally important.'));
    }

    return {
      winner: firstWins ? a : b,
      loser: firstWins ? b : a,
      margin: margin,
      winnerScore: Math.max(sa.score, sb.score),
      loserScore: Math.min(sa.score, sb.score),
      why: why,
      verdict: say(
        language,
        'الأهم هو «' + String((firstWins ? a : b).title || '') + '» بفارق ' + margin + ' نقطة.',
        '"' + String((firstWins ? a : b).title || '') + '" matters more by ' + margin + ' points.',
      ),
    };
  }

  /* ---- the shape of a day ----------------------------------------------- */

  /* The fixed hours of one day: the lessons that have a time, and the
     exams. An exam belongs to a day by its date and not only by its
     weekday, so the plan of tomorrow never picks up next week's exam. */
  function fixedBlocks(tasks, day, options) {
    options = options || {};
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    var dayKey = String(options.date || '');
    var anchors = [];
    list.forEach(function (task) {
      if (task.type === 'lesson' && task.fixed && Number(task.day) === Number(day)) {
        var start = parseClock(task.from, 8 * 60);
        var end = parseClock(task.to, start + 60);
        anchors.push({ task: task, kind: 'lesson', start: start, end: Math.max(end, start + 15) });
      } else if (task.type === 'exam' && task.date) {
        var examDate = parseYmd(task.date);
        if (!examDate) return;
        if (dayKey) {
          if (dateKey(examDate) !== dayKey) return;
        } else if (dayIndex(examDate) !== Number(day)) {
          return;
        }
        var examStart = parseClock(task.time, 9 * 60);
        anchors.push({
          task: task,
          kind: 'exam',
          start: examStart,
          end: examStart + Math.max(30, task.minutes || DEFAULTS.examMinutes),
        });
      }
    });
    anchors.sort(function (a, b) {
      return a.start - b.start;
    });
    return anchors;
  }

  /* The free windows of a day: the day hours minus the fixed hours. */
  function freeWindows(tasks, day, options) {
    options = options || {};
    var windowStart = parseClock(options.dayStart || DEFAULTS.dayStart, 7 * 60);
    var windowEnd = parseClock(options.dayEnd || DEFAULTS.dayEnd, 23 * 60);
    var anchors = fixedBlocks(tasks, day, options);
    var from = Math.max(windowStart, Math.round(toNumber(options.from) || 0));
    var windows = [];
    var cursor = from;
    anchors.forEach(function (anchor) {
      if (anchor.end <= from) return;
      var start = Math.max(anchor.start, from);
      if (start > cursor) windows.push({ start: cursor, end: start });
      cursor = Math.max(cursor, anchor.end);
    });
    if (cursor < windowEnd) windows.push({ start: cursor, end: windowEnd });
    return windows;
  }

  /* The next free window where a piece of work can be done. This is what
     turns "it did not fit today" into "do it tomorrow at nine". */
  function suggestNextSlot(tasks, item, options) {
    options = options || {};
    var now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    var minutes = Math.max(5, Math.round(toNumber(item && item.minutes) || DEFAULTS.homeworkMinutes));
    var deadline = item && item.date ? parseYmd(item.date) : null;
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var days = Math.max(1, Math.round(toNumber(options.weekAheadDays) || DEFAULTS.weekAheadDays));
    var nowMinutes = now.getHours() * 60 + now.getMinutes();

    for (var offset = 0; offset <= days; offset++) {
      var date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      var key = dateKey(date);
      if (deadline) {
        var late = deadline.getTime() < today.getTime();
        if (!late && key > dateKey(deadline)) break;
      }
      var from = offset === 0 ? Math.ceil((nowMinutes + 5) / 5) * 5 : 0;
      var windows = freeWindows(list, dayIndex(date), { date: key, from: from });
      for (var w = 0; w < windows.length; w++) {
        var win = windows[w];
        if (win.end - win.start >= minutes) {
          return {
            date: key,
            day: dayIndex(date),
            dayOffset: offset,
            start: formatClock(win.start),
            end: formatClock(win.start + minutes),
            minutes: minutes,
          };
        }
      }
    }
    return null;
  }

  /* ---- the plan --------------------------------------------------------- */

  function planDay(tasks, options) {
    options = options || {};
    var language = options.language === 'en' ? 'en' : 'ar';
    var now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    var day = options.day == null ? dayIndex(now) : Number(options.day);
    var capacity = Math.max(
      0,
      Math.round(toNumber(options.capacityMinutes != null ? options.capacityMinutes : DEFAULTS.capacityMinutes)),
    );
    /* A round is never shorter than five minutes, even when the timer
       of the app is set to something smaller. */
    var work = Math.max(5, Math.round(toNumber(options.workMinutes) || DEFAULTS.workMinutes));
    var brk = Math.max(
      0,
      Math.round(toNumber(options.breakMinutes != null ? options.breakMinutes : DEFAULTS.breakMinutes)),
    );
    var windowStart = parseClock(options.dayStart || DEFAULTS.dayStart, 7 * 60);
    var windowEnd = parseClock(options.dayEnd || DEFAULTS.dayEnd, 23 * 60);
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    var offset = Math.max(0, Math.round(toNumber(options.dayOffset) || 0));
    var plannedDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);

    /* A round can never be shorter than the timer itself, and a round
       longer than ten minutes is never worth splitting below that. */
    var minBlock = Math.max(5, Math.min(work, 10));

    /* The plan never offers a time that already passed today, and it never
       stands on the time the learner already spent studying. */
    var earliest = windowStart;
    var nowMinutes = now.getHours() * 60 + now.getMinutes();
    if (offset === 0) {
      earliest = Math.max(windowStart, Math.ceil((nowMinutes + 5) / 5) * 5);
      var busy = toNumber(options.busyUntil);
      if (isFinite(busy) && busy > 0) {
        earliest = Math.max(earliest, Math.ceil((busy + 5) / 5) * 5);
      }
    }

    /* 1. the fixed hours of the day */
    var anchors = fixedBlocks(list, day, { date: dateKey(plannedDate) });

    /* 2. the gaps between them */
    var windows = freeWindows(list, day, { date: dateKey(plannedDate), from: earliest });
    var slots = windows.map(function (win) {
      return { start: win.start, end: win.end, cursor: win.start, remaining: win.end - win.start };
    });
    var freeBefore = slots.reduce(function (sum, slot) {
      return sum + slot.remaining;
    }, 0);

    /* 3. the work that can move */
    var candidates = [];
    /* A piece of work is planned near its deadline, not on every day of
       the week. Work that is already late stays on the list until it
       is done, because late work is today's work. */
    var lookBehind = Math.max(0, Math.round(toNumber(options.lookBehind) || 2));
    list.forEach(function (task) {
      if (task.type !== 'homework') return;
      if (!task.date) {
        candidates.push(task);
        return;
      }
      var due = parseYmd(task.date);
      if (!due) {
        candidates.push(task);
        return;
      }
      var until = dayDistance(plannedDate, due);
      if (until < 0) {
        candidates.push(task);
        return;
      }
      if (until > lookBehind) return;
      candidates.push(task);
    });
    var leadDays = Math.max(1, Math.round(toNumber(options.examLeadDays) || DEFAULTS.examLeadDays));
    list.forEach(function (task) {
      if (task.type !== 'exam' || !task.date) return;
      var examDate = parseYmd(task.date);
      if (!examDate) return;
      /* The exam must still be ahead of the day that is being planned. */
      var days = dayDistance(plannedDate, examDate);
      if (days < 0 || days > leadDays) return;
      candidates.push({
        id: 'prep:' + task.id,
        refId: task.refId,
        type: 'exam-prep',
        title: task.title,
        subjectId: task.subjectId,
        subjectName: task.subjectName,
        day: null,
        date: task.date,
        from: '',
        to: '',
        time: task.time,
        minutes: Math.max(15, Math.round(toNumber(options.examPrepMinutes) || DEFAULTS.examPrepMinutes)),
        fixed: false,
        done: false,
        note: task.note,
        sourceId: task.id,
        /* On the day of the exam the review has to happen before it. */
        deadlineMinutes: days === 0 ? parseClock(task.time, 9 * 60) : null,
      });
    });

    /* The fit of every task is measured against the free time of this day. */
    var scored = rankTasks(candidates, { now: now, language: language, freeMinutes: freeBefore });

    /* 4. fill the gaps with the work that matters most */
    var blocks = [];
    var used = 0;
    var deferred = [];
    var lastBlock = null;
    var peakHours = Array.isArray(options.peakHours) ? options.peakHours.filter(function (hour) {
      return isFinite(Number(hour));
    }) : [];
    var attentionBudget = Math.max(0, Math.round(toNumber(options.attentionBudget)));
    var attentionUsed = 0;
    var pending = scored.map(function (candidate) {
      return { candidate: candidate, remaining: Math.max(0, candidate.task.minutes), parts: [], charged: false };
    });

    while (pending.length) {
      if (capacity - used < minBlock) break;
      var pick = pickNext(pending, lastBlock);
      if (pick < 0) break;
      var entry = pending[pick];
      var candidate = entry.candidate;
      var deadline = candidate.task.deadlineMinutes;

      /* The attention budget is the real limit of a day. Two heavy
         subjects in one day cost more than two light ones, so the mind
         moves the second one instead of stacking it on top. */
      var cost = Math.max(1, Math.round(toNumber(candidate.task.attention) || candidate.task.minutes));
      if (attentionBudget > 0 && attentionUsed + cost > attentionBudget) {
        deferred.push(deferredItem(entry));
        pending.splice(pick, 1);
        continue;
      }

      var openSlots = slots.filter(function (slot) {
        return deadline == null || slot.end <= deadline;
      });

      var placed = null;
      for (var i = 0; i < openSlots.length; i++) {
        var slot = openSlots[i];
        if (slot.remaining <= 0) continue;
        var slotStart = slot.cursor;
        var gap = lastBlock && lastBlock.kind === 'study' && lastBlock.endMinutes === slot.cursor ? brk : 0;
        var free = slot.remaining - gap;
        if (free < minBlock) {
          slot.cursor += slot.remaining;
          slot.remaining = 0;
          continue;
        }
        /* Work that can wait does not wait for the wrong hour. The mind
           holds it back for the hour the learner actually focuses best,
           as long as that is close enough not to waste the day. */
        var blockStart = slotStart + gap;
        var waited = 0;
        if (peakHours.length && candidate.urgency < 80) {
          var peak = peakStart(blockStart, slotStart + slot.remaining, peakHours, 120);
          if (peak > blockStart) {
            waited = peak - blockStart;
            blockStart = peak;
          }
        }
        var available = slotStart + slot.remaining - blockStart;
        var length = Math.min(work, entry.remaining, available, capacity - used);
        if (length < minBlock) {
          slot.cursor = slotStart + slot.remaining;
          slot.remaining = 0;
          continue;
        }
        var blockEnd = blockStart + length;
        slot.cursor = blockEnd;
        slot.remaining -= blockEnd - slotStart;
        used += length;
        entry.remaining -= length;
        placed = { start: blockStart, end: blockEnd, minutes: length, waited: waited };
        break;
      }

      if (!placed) {
        deferred.push(deferredItem(entry));
        pending.splice(pick, 1);
        continue;
      }

      var block = {
        kind: 'study',
        type: candidate.task.type,
        taskId: candidate.task.id,
        sourceId: candidate.task.sourceId || '',
        refId: candidate.task.refId || '',
        title: candidate.task.title,
        subjectId: candidate.task.subjectId,
        subjectName: candidate.task.subjectName,
        start: formatClock(placed.start),
        end: formatClock(placed.end),
        startMinutes: placed.start,
        endMinutes: placed.end,
        minutes: placed.minutes,
        score: candidate.score,
        reasons: candidate.reasons.slice(),
        fixed: false,
        label: say(
          language,
          'مذاكرة: ' + (candidate.task.title || 'مراجعة'),
          'Study: ' + (candidate.task.title || 'revision'),
        ),
      };
      if (placed.waited > 0) {
        block.reasons.push(reason('peak-hour', language));
      }
      if (!entry.charged) {
        attentionUsed += cost;
        entry.charged = true;
      }
      blocks.push(block);
      entry.parts.push(block);
      lastBlock = block;

      if (entry.remaining <= 0) {
        if (entry.parts.length > 1) {
          entry.parts.forEach(function (part, index) {
            part.part = index + 1;
            part.parts = entry.parts.length;
          });
        }
        pending.splice(pick, 1);
      }
    }

    /* Whatever is left when the day or the budget is over. */
    pending.forEach(function (entry) {
      if (entry.remaining > 0) deferred.push(deferredItem(entry));
    });

    /* 5. the fixed hours join the plan as anchors */
    anchors.forEach(function (anchor) {
      blocks.push({
        kind: anchor.kind,
        type: anchor.task.type,
        taskId: anchor.task.id,
        sourceId: '',
        refId: anchor.task.refId || '',
        title: anchor.task.title,
        subjectId: anchor.task.subjectId,
        subjectName: anchor.task.subjectName,
        start: formatClock(anchor.start),
        end: formatClock(anchor.end),
        startMinutes: anchor.start,
        endMinutes: anchor.end,
        minutes: anchor.end - anchor.start,
        score: null,
        reasons: [],
        fixed: true,
        past: anchor.end <= earliest,
        label: anchor.kind === 'exam'
          ? say(language, 'امتحان: ' + (anchor.task.title || ''), 'Exam: ' + (anchor.task.title || ''))
          : say(language, 'ميعاد: ' + (anchor.task.title || ''), 'Lesson: ' + (anchor.task.title || '')),
      });
    });

    blocks.sort(function (a, b) {
      if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
      return a.endMinutes - b.endMinutes;
    });

    /* 6. what is happening right now, and what comes after it */
    var live = null;
    var next = null;
    if (offset === 0) {
      blocks.forEach(function (block) {
        if (block.startMinutes <= nowMinutes && nowMinutes < block.endMinutes) {
          if (!live) live = block;
        } else if (!next && block.startMinutes > nowMinutes) {
          next = block;
        }
      });
      if (live) live.now = true;
      if (next) next.next = true;
    }

    var lessons = 0;
    var exams = 0;
    var study = 0;
    blocks.forEach(function (block) {
      if (block.kind === 'lesson') lessons += block.minutes;
      else if (block.kind === 'exam') exams += block.minutes;
      else study += block.minutes;
    });

    var windowMinutes = Math.max(0, windowEnd - windowStart);
    var required = lessons + exams;
    scored.forEach(function (candidate) {
      required += candidate.task.minutes;
    });

    return {
      day: day,
      date: dateKey(plannedDate),
      dayOffset: offset,
      blocks: blocks,
      deferred: deferred,
      candidates: scored,
      capacity: capacity,
      windowStart: windowStart,
      windowEnd: windowEnd,
      windowMinutes: windowMinutes,
      freeMinutes: freeBefore,
      live: live,
      next: next,
      totals: {
        lessons: lessons,
        exams: exams,
        study: study,
        planned: lessons + exams + study,
        free: freeBefore,
        left: Math.max(0, freeBefore - study),
        required: required,
        capacity: capacity,
      },
      overload: required > windowMinutes,
      overloadedByCapacity: study + lessons + exams > capacity + lessons + exams,
      attention: { used: attentionUsed, budget: attentionBudget },
      peakHours: peakHours.slice(),
    };
  }

  /* The hour a piece of work should wait for, when the learner focuses
     best there. The hours come ordered from the best to the worst, so
     the first one inside the window is the one worth waiting for. */
  function peakStart(from, to, peakHours, maxWait) {
    var limit = from + (isFinite(Number(maxWait)) ? Number(maxWait) : 120);
    for (var i = 0; i < peakHours.length; i++) {
      var hour = Number(peakHours[i]);
      if (!isFinite(hour)) continue;
      var start = hour * 60;
      if (start < from) continue;
      if (start > limit) break;
      if (start >= to) break;
      return start;
    }
    return -1;
  }

  /* The next task to place. The most important one wins, but a material
     is not repeated while another material is still waiting. */
  function pickNext(pending, lastBlock) {
    if (!pending.length) return -1;
    var lastSubject = lastBlock && lastBlock.kind === 'study' ? String(lastBlock.subjectId || '') : '';
    var best = 0;
    var alternative = -1;
    for (var i = 0; i < pending.length; i++) {
      if (pending[i].candidate.score > pending[best].candidate.score) best = i;
      if (lastSubject && String(pending[i].candidate.task.subjectId || '') !== lastSubject) {
        if (alternative < 0 || pending[i].candidate.score > pending[alternative].candidate.score) {
          alternative = i;
        }
      }
    }
    if (lastSubject && alternative >= 0) return alternative;
    return best;
  }

  /* A piece of work that did not fit, with the next free window that can
     take it. */
  function deferredItem(entry) {
    var candidate = entry.candidate;
    return {
      taskId: candidate.task.id,
      refId: candidate.task.refId || '',
      title: candidate.task.title,
      type: candidate.task.type,
      subjectId: candidate.task.subjectId,
      subjectName: candidate.task.subjectName,
      date: candidate.task.date || '',
      minutes: entry.remaining,
      score: candidate.score,
      reasons: candidate.reasons,
      suggestion: null,
    };
  }

  /* The end of the last recorded focus round of today, in minutes of the
     day. The plan never offers a time the learner already used. */
  function busyUntilToday(sessions, now) {
    var list = Array.isArray(sessions) ? sessions : [];
    var end = 0;
    var today = dateKey(now);
    list.forEach(function (session) {
      if (!session) return;
      var ended = Number(session.endedAt);
      if (!isFinite(ended) || ended <= 0) return;
      var when = new Date(ended);
      if (dateKey(when) !== today) return;
      var minutes = when.getHours() * 60 + when.getMinutes();
      if (minutes > end) end = minutes;
    });
    return end;
  }

  /* The seven days that start today, each with its own plan. */
  function planWeek(tasks, options) {
    options = options || {};
    var now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    var days = [];
    var reviews = {};
    for (var offset = 0; offset < 7; offset++) {
      var date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      var plan = planDay(list, {
        now: now,
        language: options.language,
        day: dayIndex(date),
        dayOffset: offset,
        capacityMinutes: options.capacityMinutes,
        workMinutes: options.workMinutes,
        breakMinutes: options.breakMinutes,
        examPrepMinutes: options.examPrepMinutes,
        examLeadDays: options.examLeadDays,
        busyUntil: offset === 0 ? options.busyUntil : 0,
        weekAheadDays: options.weekAheadDays,
        peakHours: options.peakHours,
        attentionBudget: options.attentionBudget,
      });
      plan.blocks.forEach(function (block) {
        if (block.kind === 'study' && block.type === 'exam-prep' && block.sourceId) {
          reviews[block.sourceId] = true;
        }
      });
      days.push({ offset: offset, day: dayIndex(date), date: dateKey(date), plan: plan });
    }
    return { days: days, reviews: reviews };
  }

  /* ---- the advice ------------------------------------------------------- */

  function advise(context) {
    context = context || {};
    var language = context.language === 'en' ? 'en' : 'ar';
    var now = context.now instanceof Date ? context.now : new Date(context.now || Date.now());
    var tasks = Array.isArray(context.tasks) ? context.tasks : [];
    var plan = context.plan || null;
    var focus = context.focus || null;
    var week = context.week || null;
    var selectedOffset = Math.max(0, Math.round(toNumber(context.dayOffset) || 0));
    var items = [];

    function push(item) {
      items.push(item);
    }

    /* The plan of a day that is not the one on the screen. */
    function planOf(offset) {
      if (week && week.days && week.days[offset] && week.days[offset].plan) {
        return week.days[offset].plan;
      }
      if (plan && offset === selectedOffset) return plan;
      return null;
    }

    /* 1. two lessons at the same time */
    var lessons = tasks.filter(function (task) {
      return task.type === 'lesson' && task.fixed;
    });
    for (var i = 0; i < lessons.length; i++) {
      for (var j = i + 1; j < lessons.length; j++) {
        if (Number(lessons[i].day) !== Number(lessons[j].day)) continue;
        var aStart = parseClock(lessons[i].from, 0);
        var aEnd = parseClock(lessons[i].to, 0);
        var bStart = parseClock(lessons[j].from, 0);
        var bEnd = parseClock(lessons[j].to, 0);
        if (aStart < bEnd && bStart < aEnd) {
          push({
            id: 'conflict',
            severity: 'high',
            code: 'conflict',
            title: say(language, 'فيه تعارض في المواعيد', 'Overlapping appointments'),
            body: say(
              language,
              '«' + (lessons[i].title || 'ميعاد') + '» و«' + (lessons[j].title || 'ميعاد') + '» في نفس الوقت.',
              '"' + (lessons[i].title || 'A lesson') + '" and "' + (lessons[j].title || 'a lesson') + '" are at the same time.',
            ),
            reason: say(language, 'ساعتين مختلفتين في نفس اليوم', 'two different hours on the same day'),
            action: { type: 'open-week' },
          });
        }
      }
    }

    /* 2. homework that is already late */
    tasks
      .filter(function (task) {
        return task.type === 'homework' && task.date;
      })
      .forEach(function (task) {
        var due = parseYmd(task.date);
        if (!due) return;
        var days = dayDistance(now, due);
        if (days >= 0) return;
        push({
          id: 'overdue:' + task.id,
          severity: 'high',
          code: 'overdue',
          title: say(language, 'واجب فات موعده', 'Homework is overdue'),
          body: say(
            language,
            '«' + (task.title || 'واجب') + '» كان مستحق يوم ' + task.date + '.',
            '"' + (task.title || 'Homework') + '" was due on ' + task.date + '.',
          ),
          reason: say(language, 'المطالبة فاتت', 'the deadline has passed'),
          action: { type: 'open-plan' },
        });
      });

    /* 3. an exam that is close and has no review planned on its own day */
    tasks
      .filter(function (task) {
        return task.type === 'exam' && task.date;
      })
      .forEach(function (exam) {
        var examDate = parseYmd(exam.date);
        if (!examDate) return;
        var days = dayDistance(now, examDate);
        if (days < 0 || days > DEFAULTS.examLeadDays) return;
        var examPlan = planOf(days);
        var planned = false;
        if (examPlan) {
          planned = examPlan.blocks.some(function (block) {
            return block.kind === 'study' && block.type === 'exam-prep' && block.sourceId === exam.id;
          });
        }
        if (planned) return;
        push({
          id: 'exam-unplanned:' + exam.id,
          severity: days <= 1 ? 'high' : 'mid',
          code: 'exam-unplanned',
          title: say(language, 'امتحان قريب من غير مراجعة', 'An exam is close and nothing is planned'),
          body: say(
            language,
            '«' + (exam.title || 'امتحان') + '» يوم ' + exam.date + ' وما اتحطش له وقت مراجعة.',
            '"' + (exam.title || 'An exam') + '" is on ' + exam.date + ' and no revision block was planned.',
          ),
          reason: say(language, 'باقي ' + days + ' يوم على الامتحان', days + ' day(s) left before the exam'),
          action: { type: 'open-plan' },
        });

        /* 4. work that is planned after the exam on the day of the exam */
        if (!examPlan) return;
        var examBlock = examPlan.blocks.filter(function (block) {
          return block.kind === 'exam' && block.taskId === exam.id;
        })[0];
        if (!examBlock) return;
        var late = examPlan.blocks.filter(function (block) {
          return block.kind === 'study' && block.startMinutes >= examBlock.startMinutes;
        });
        if (!late.length) return;
        push({
          id: 'exam-after:' + exam.id,
          severity: days <= 1 ? 'mid' : 'low',
          code: 'exam-after',
          title: say(language, 'فيه مذاكرة بعد الامتحان', 'Study is planned after the exam'),
          body: say(
            language,
            '«' + (exam.title || 'امتحان') + '» الساعة ' + examBlock.start + ' وفيه جولات بعده.',
            '"' + (exam.title || 'An exam') + '" is at ' + examBlock.start + ' and rounds are planned after it.',
          ),
          reason: say(language, 'المراجعة المفروض تخلص قبل الامتحان', 'the revision should finish before the exam'),
          action: { type: 'open-plan' },
        });
      });

    /* 5. homework that is due and has no place in the plan of its day */
    tasks
      .filter(function (task) {
        return task.type === 'homework' && task.date;
      })
      .forEach(function (task) {
        var due = parseYmd(task.date);
        if (!due) return;
        var days = dayDistance(now, due);
        if (days < 0 || days > 2) return;
        var duePlan = planOf(days);
        if (!duePlan) return;
        var placed = duePlan.blocks.some(function (block) {
          return block.kind === 'study' && block.type === 'homework' && block.refId === task.refId;
        });
        if (placed) return;
        var waiting = duePlan.deferred.some(function (item) {
          return item.refId === task.refId;
        });
        if (!waiting) return;
        push({
          id: 'risk-miss:' + task.id,
          severity: days === 0 ? 'high' : 'mid',
          code: 'risk-miss',
          title: say(language, 'واجب هيضيع من غير ما يتعمل', 'A piece of homework has no room on its day'),
          body: say(
            language,
            '«' + (task.title || 'واجب') + '» مستحق ' + (days === 0 ? 'النهارده' : days === 1 ? 'بكرة' : 'بعد يومين') +
              ' واليوم اللي فيه مفيش مكان ليه.',
            '"' + (task.title || 'Homework') + '" is due ' +
              (days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in two days') +
              ' and that day has no room for it.',
          ),
          reason: say(language, 'المهلة بتخلص قبل ما يتعمل', 'the deadline comes before the work can be done'),
          action: { type: 'open-plan' },
        });
      });

    /* 6. more work than the day can hold */
    if (plan && plan.overload) {
      push({
        id: 'overload',
        severity: 'high',
        code: 'overload',
        title: say(language, 'يوم محمّل زيادة', 'The day is overloaded'),
        body: say(
          language,
          'المطلوب ' + plan.totals.required + ' دقيقة والوقت المتاح ' + plan.windowMinutes + ' دقيقة.',
          'The work needs ' + plan.totals.required + ' minutes and the day has ' + plan.windowMinutes + '.',
        ),
        reason: say(language, 'الوقت المطلوب أكبر من المتاح', 'the required time is bigger than the free time'),
        action: { type: 'open-plan' },
      });
    }

    /* 7. work that did not fit into the plan */
    if (plan && plan.deferred.length) {
      var deferredMinutes = plan.deferred.reduce(function (sum, item) {
        return sum + item.minutes;
      }, 0);
      var noRoom = (plan.totals.left || 0) < 10;
      push({
        id: 'deferred',
        severity: 'mid',
        code: 'deferred',
        title: say(language, 'مش كل الشغل دخل الخطة', 'Some work did not fit the plan'),
        body: noRoom
          ? say(
              language,
              'باقي ' + deferredMinutes + ' دقيقة (' + plan.deferred.length + ' مهمة) واليوم خلص، فالمهم يتنقل لبكرة.',
              deferredMinutes + ' minutes (' + plan.deferred.length + ' task(s)) have no room left today and move to the next day.',
            )
          : say(
              language,
              'باقي ' + deferredMinutes + ' دقيقة (' + plan.deferred.length + ' مهمة) ومفيش وقت ليها النهارده.',
              deferredMinutes + ' minutes (' + plan.deferred.length + ' task(s)) have no room today.',
            ),
        reason: noRoom
          ? say(language, 'ما فاضل وقت في اليوم', 'the day has no time left')
          : say(language, 'السعة اليومية خلصت', 'the daily capacity is used up'),
        action: { type: 'open-plan' },
      });
    }

    /* 8. a long free slot while work is waiting */
    if (plan) {
      var waiting = tasks.filter(function (task) {
        return task.type === 'homework';
      }).length;
      var placedStudy = plan.blocks.filter(function (block) {
        return block.kind === 'study';
      }).length;
      var freeBetween = plan.totals.left != null ? plan.totals.left : 0;
      if (waiting > 0 && freeBetween >= 90 && placedStudy === 0) {
        push({
          id: 'free-gap',
          severity: 'mid',
          code: 'free-gap',
          title: say(language, 'في وقت فاضي كبير', 'A long free slot is waiting'),
          body: say(
            language,
            'فاضي ' + freeBetween + ' دقيقة النهارده ولسه في ' + waiting + ' واجب مفتوح.',
            'There are ' + freeBetween + ' free minutes today and ' + waiting + ' open homework item(s).',
          ),
          reason: say(language, 'الوقت موجود والشغل مش متظبط', 'the time exists and the work is not scheduled'),
          action: { type: 'open-plan' },
        });
      }
    }

    /* 9. the weekly goal */
    var goal = Math.round(toNumber(context.weeklyGoal));
    var done = Math.round(toNumber(context.minutesThisWeek));
    if (goal > 0) {
      var ratio = done / goal;
      if (ratio < 0.5) {
        push({
          id: 'goal-gap',
          severity: ratio < 0.25 ? 'mid' : 'low',
          code: 'goal-gap',
          title: say(language, 'هدف الأسبوع بعيد', 'The weekly goal is still far'),
          body: say(
            language,
            'ذاكرت ' + done + ' من ' + goal + ' دقيقة الأسبوع ده.',
            'You studied ' + done + ' of ' + goal + ' minutes this week.',
          ),
          reason: say(language, 'ناقصك ' + (goal - done) + ' دقيقة', (goal - done) + ' minutes short'),
          action: { type: 'open-plan' },
        });
      } else if (ratio >= 1) {
        push({
          id: 'goal-hit',
          severity: 'low',
          code: 'goal-hit',
          title: say(language, 'وصلت لهدف الأسبوع', 'The weekly goal is reached'),
          body: say(
            language,
            'ذاكرت ' + done + ' دقيقة والهدف ' + goal + ' دقيقة.',
            'You studied ' + done + ' minutes and the goal is ' + goal + '.',
          ),
          reason: say(language, 'الهدف اتحقق', 'the goal is met'),
          action: { type: 'none' },
        });
      }
    }

    /* 10. the focus quality of the last rounds */
    if (focus && focus.sessions > 0) {
      if (focus.averageScore < 60) {
        push({
          id: 'focus-low',
          severity: 'mid',
          code: 'focus-low',
          title: say(language, 'تركيزك ضعيف في آخر الجولات', 'Your focus dropped in the recent rounds'),
          body: say(
            language,
            'متوسط تقييم التركيز ' + focus.averageScore + ' من 100 في آخر ' + focus.sessions + ' جولة.',
            'The average focus score is ' + focus.averageScore + ' out of 100 over the last ' + focus.sessions + ' rounds.',
          ),
          reason: say(language, 'الجولات القصيرة بتفقد التقييم', 'short rounds are losing points'),
          action: { type: 'open-focus' },
        });
      }
      if (focus.unproductive >= 3) {
        push({
          id: 'unproductive',
          severity: 'mid',
          code: 'unproductive',
          title: say(language, 'جلسات بدون تقدم فعلي', 'Rounds without real progress'),
          body: say(
            language,
            focus.unproductive + ' جولة من آخر ' + focus.sessions + ' جولة م فيها تقدم حقيقي.',
            focus.unproductive + ' of the last ' + focus.sessions + ' rounds produced no real progress.',
          ),
          reason: say(language, 'الوقت راح من غير نتيجة', 'the time went without a result'),
          action: { type: 'open-focus' },
        });
      }
    }

    /* 11. there is nothing in the app yet */
    if (!tasks.length) {
      var hasSubjects = context.data && Array.isArray(context.data.subjects) && context.data.subjects.length > 0;
      push({
        id: 'no-tasks',
        severity: 'low',
        code: 'no-tasks',
        title: hasSubjects
          ? say(language, 'مفيش واجبات مسجّلة', 'No homework is registered yet')
          : say(language, 'لسه مفيش مواد', 'No subjects yet'),
        body: hasSubjects
          ? say(
              language,
              'ضيف أول واجب بتاريخ التسليم وأنا أرتّب لك وقت مذاكرة ليه.',
              'Add the first homework with its due date and I will find the time to study it.',
            )
          : say(
              language,
              'ضيف أول مادة ودرس عشان أقدر أرتّب لك نهارده على أساسها.',
              'Add the first subject and a lesson so I can plan the day around it.',
            ),
        reason: say(language, 'من غير شغل مفيش حاجة أرتّبها', 'there is nothing to plan'),
        action: { type: 'none' },
      });
    } else if (!items.length) {
      push({
        id: 'all-clear',
        severity: 'low',
        code: 'all-clear',
        title: say(language, 'كل حاجة مظبوطة', 'Everything is in order'),
        body: say(
          language,
          'مفيش تعارض ولا تأخير ولا يوم محمّل. كمّل على نفس الخط.',
          'No conflicts, nothing late, and the day is not overloaded. Keep going.',
        ),
        reason: say(language, 'كل الفحوصات عدّت', 'every check passed'),
        action: { type: 'none' },
      });
    }

    items.sort(function (a, b) {
      var sa = SEVERITY_ORDER[a.severity] == null ? 3 : SEVERITY_ORDER[a.severity];
      var sb = SEVERITY_ORDER[b.severity] == null ? 3 : SEVERITY_ORDER[b.severity];
      if (sa !== sb) return sa - sb;
      return String(a.id).localeCompare(String(b.id));
    });

    return items;
  }

  /* ---- the week at a glance --------------------------------------------- */

  function summarizeWeek(tasks, options) {
    options = options || {};
    var now = options.now instanceof Date ? options.now : new Date(options.now || Date.now());
    var list = Array.isArray(tasks) ? tasks.filter(Boolean) : [];
    var homeworkMinutes = Math.max(10, Math.round(toNumber(options.homeworkMinutes) || DEFAULTS.homeworkMinutes));
    var days = [];

    for (var i = 0; i < 7; i++) {
      var date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      date.setDate(date.getDate() + i);
      var day = dayIndex(date);
      var lessons = 0;
      var lessonMinutes = 0;
      var exams = 0;
      var homeworkDue = 0;
      var homeworkLoad = 0;

      list.forEach(function (task) {
        if (task.type === 'lesson' && Number(task.day) === day) {
          lessons += 1;
          lessonMinutes += task.minutes || 0;
        } else if (task.type === 'exam' && task.date) {
          var examDate = parseYmd(task.date);
          if (examDate && dayIndex(examDate) === day) exams += 1;
        } else if (task.type === 'homework' && task.date) {
          var due = parseYmd(task.date);
          if (due && dayIndex(due) === day) {
            homeworkDue += 1;
            homeworkLoad += homeworkMinutes;
          }
        }
      });

      days.push({
        day: day,
        date: dateKey(date),
        lessons: lessons,
        lessonMinutes: lessonMinutes,
        exams: exams,
        homeworkDue: homeworkDue,
        homeworkMinutes: homeworkLoad,
        load: lessonMinutes + homeworkLoad,
      });
    }

    return days;
  }

  return {
    collectTasks: collectTasks,
    scoreTask: scoreTask,
    rankTasks: rankTasks,
    compareTasks: compareTasks,
    fixedBlocks: fixedBlocks,
    freeWindows: freeWindows,
    suggestNextSlot: suggestNextSlot,
    planDay: planDay,
    planWeek: planWeek,
    advise: advise,
    summarizeWeek: summarizeWeek,
    formatClock: formatClock,
    parseClock: parseClock,
    dateKey: dateKey,
    dayIndex: dayIndex,
    dayDistance: dayDistance,
    busyUntilToday: busyUntilToday,
    defaults: DEFAULTS,
    weights: WEIGHTS,
    severityOrder: SEVERITY_ORDER,
  };
});
