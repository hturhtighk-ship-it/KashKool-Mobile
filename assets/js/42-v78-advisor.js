/* ==============================================================
   JS 42/v78 · The advisor mind · planning and advice
   --------------------------------------------------------------
   KashKool does not use any outside intelligence. The advisor is a
   set of honest rules that read the schedule, the homework, the
   exams and the recorded focus rounds, then say what should happen
   next and why.

   Every importance number comes from three factors:

     urgency   how close the deadline is                  (50%)
     weight    how much the task costs when it is skipped (30%)
     fit       how well the task fits the time left       (20%)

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
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(d.getTime()) ? null : d;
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

    /* A round can never be shorter than the timer itself, and a round
       longer than ten minutes is never worth splitting below that. */
    var minBlock = Math.max(5, Math.min(work, 10));

    /* The plan never offers a time that already passed today. */
    var earliest = windowStart;
    if (day === dayIndex(now)) {
      var nowMinutes = now.getHours() * 60 + now.getMinutes();
      earliest = Math.max(windowStart, Math.ceil((nowMinutes + 5) / 5) * 5);
    }

    /* 1. the fixed hours of the day */
    var anchors = [];
    list.forEach(function (task) {
      if (task.type === 'lesson' && task.fixed && Number(task.day) === day) {
        var start = parseClock(task.from, 8 * 60);
        var end = parseClock(task.to, start + 60);
        anchors.push({ task: task, kind: 'lesson', start: start, end: Math.max(end, start + 15) });
      } else if (task.type === 'exam' && task.date) {
        var examDate = parseYmd(task.date);
        if (examDate && dayIndex(examDate) === day) {
          var examStart = parseClock(task.time, 9 * 60);
          anchors.push({
            task: task,
            kind: 'exam',
            start: examStart,
            end: examStart + Math.max(30, task.minutes || DEFAULTS.examMinutes),
          });
        }
      }
    });
    anchors.sort(function (a, b) {
      return a.start - b.start;
    });

    /* 2. the gaps between them */
    var slots = [];
    var cursor = earliest;
    anchors.forEach(function (anchor) {
      if (anchor.end <= earliest) return;
      var anchorStart = Math.max(anchor.start, earliest);
      if (anchorStart > cursor) {
        slots.push({ start: cursor, end: anchorStart, cursor: cursor, remaining: anchorStart - cursor });
      }
      cursor = Math.max(cursor, anchor.end);
    });
    if (cursor < windowEnd) {
      slots.push({ start: cursor, end: windowEnd, cursor: cursor, remaining: windowEnd - cursor });
    }
    var freeBefore = slots.reduce(function (sum, slot) {
      return sum + slot.remaining;
    }, 0);

    /* 3. the work that can move */
    var candidates = [];
    list.forEach(function (task) {
      if (task.type === 'homework') candidates.push(task);
    });
    var leadDays = Math.max(1, Math.round(toNumber(options.examLeadDays) || DEFAULTS.examLeadDays));
    var offset = Math.max(0, Math.round(toNumber(options.dayOffset) || 0));
    var plannedDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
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

    var scored = rankTasks(candidates, { now: now, language: language });

    /* 4. fill the gaps with the work that matters most */
    var blocks = [];
    var used = 0;
    var deferred = [];
    var lastBlock = null;

    scored.forEach(function (candidate) {
      var remaining = candidate.task.minutes;
      var placedParts = [];
      var deadline = candidate.task.deadlineMinutes;
      var openSlots = slots.filter(function (slot) {
        return deadline == null || slot.end <= deadline;
      });

      while (remaining > 0) {
        var room = capacity - used;
        if (room < minBlock) break;
        var placed = false;
        for (var i = 0; i < openSlots.length && !placed; i++) {
          var slot = openSlots[i];
          if (slot.remaining <= 0) continue;
          var gap = lastBlock && lastBlock.kind === 'study' && lastBlock.endMinutes === slot.cursor ? brk : 0;
          var free = slot.remaining - gap;
          if (free < minBlock) {
            slot.cursor += slot.remaining;
            slot.remaining = 0;
            continue;
          }
          var length = Math.min(work, remaining, free, room);
          if (length < minBlock) {
            slot.cursor += gap;
            slot.remaining -= gap;
            continue;
          }
          var blockStart = slot.cursor + gap;
          var blockEnd = blockStart + length;
          slot.cursor = blockEnd;
          slot.remaining -= gap + length;
          used += length;
          remaining -= length;

          var block = {
            kind: 'study',
            type: candidate.task.type,
            taskId: candidate.task.id,
            sourceId: candidate.task.sourceId || '',
            refId: candidate.task.refId || '',
            title: candidate.task.title,
            subjectId: candidate.task.subjectId,
            subjectName: candidate.task.subjectName,
            start: formatClock(blockStart),
            end: formatClock(blockEnd),
            startMinutes: blockStart,
            endMinutes: blockEnd,
            minutes: length,
            score: candidate.score,
            reasons: candidate.reasons,
            fixed: false,
            label: say(
              language,
              'مذاكرة: ' + (candidate.task.title || 'مراجعة'),
              'Study: ' + (candidate.task.title || 'revision'),
            ),
          };
          blocks.push(block);
          placedParts.push(block);
          lastBlock = block;
          placed = true;
        }
        if (!placed) break;
      }

      if (remaining > 0) {
        deferred.push({
          taskId: candidate.task.id,
          title: candidate.task.title,
          type: candidate.task.type,
          minutes: remaining,
          score: candidate.score,
          reasons: candidate.reasons,
        });
      } else if (placedParts.length > 1) {
        placedParts.forEach(function (block, index) {
          block.part = index + 1;
          block.parts = placedParts.length;
        });
      }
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
      blocks: blocks,
      deferred: deferred,
      candidates: scored,
      capacity: capacity,
      windowStart: windowStart,
      windowEnd: windowEnd,
      windowMinutes: windowMinutes,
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
    };
  }

  /* ---- the advice ------------------------------------------------------- */

  function advise(context) {
    context = context || {};
    var language = context.language === 'en' ? 'en' : 'ar';
    var now = context.now instanceof Date ? context.now : new Date(context.now || Date.now());
    var tasks = Array.isArray(context.tasks) ? context.tasks : [];
    var plan = context.plan || null;
    var focus = context.focus || null;
    var items = [];

    function push(item) {
      items.push(item);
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

    /* 3. an exam that is close and has no review planned */
    if (plan) {
      var plannedSources = {};
      plan.blocks.forEach(function (block) {
        if (block.kind === 'study' && block.sourceId) plannedSources[block.sourceId] = true;
      });
      tasks
        .filter(function (task) {
          return task.type === 'exam' && task.date;
        })
        .forEach(function (exam) {
          var examDate = parseYmd(exam.date);
          if (!examDate) return;
          var days = dayDistance(now, examDate);
          if (days < 0 || days > DEFAULTS.examLeadDays) return;
          if (plannedSources[exam.id]) return;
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
        });
    }

    /* 4. more work than the day can hold */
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

    /* 5. work that did not fit into the plan */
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

    /* 6. a long free slot while work is waiting */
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

    /* 7. the weekly goal */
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

    /* 8. the focus quality of the last rounds */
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

    if (!items.length) {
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

  /* ---- browser side ------------------------------------------------------ */

  var $ = function (id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
  };

  function currentLanguage() {
    if (typeof document === 'undefined') return 'ar';
    return document.documentElement.lang === 'en' ? 'en' : 'ar';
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
    return DEFAULTS.capacityMinutes;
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
    var fallback = { work: DEFAULTS.workMinutes, brk: DEFAULTS.breakMinutes };
    try {
      var raw = localStorage.getItem('kashkool.pomo.v1.' + accountId());
      var obj = JSON.parse(raw || '{}');
      if (!obj || typeof obj !== 'object') return fallback;
      var work = Math.max(5, Math.min(180, Math.round(toNumber(obj.work) || DEFAULTS.workMinutes)));
      var brk = Math.max(
        0,
        Math.min(60, Math.round(toNumber(obj.brk != null ? obj.brk : DEFAULTS.breakMinutes))),
      );
      return { work: work, brk: brk };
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

  var DAY_NAMES_AR = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
  var DAY_NAMES_EN = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

  /* The day the plan is built for: zero is today, one is tomorrow. */
  var dayOffset = 0;

  function dayLabel(index, language, offset) {
    if (offset === 0) return language === 'en' ? 'Today' : 'النهاردة';
    if (offset === 1) return language === 'en' ? 'Tomorrow' : 'بكرة';
    return language === 'en' ? DAY_NAMES_EN[index] : DAY_NAMES_AR[index];
  }

  function buildContext() {
    var core = typeof window !== 'undefined' ? window.KashKoolCore : null;
    var data = core ? core.getData() : { subjects: [], entries: [], homework: [], exams: [] };
    var now = new Date();
    var language = currentLanguage();
    var tasks = collectTasks(data, { now: now, language: language });
    var sessions = window.KashKoolFocusIntel ? window.KashKoolFocusIntel.loadSessions() : [];
    var focus = window.KashKoolFocusIntel
      ? window.KashKoolFocusIntel.summarize(sessions, { days: 14, now: now.getTime() })
      : null;
    var stats = core ? core.getStudyStats() : [];
    var pomo = pomoSettings();
    var day = (dayIndex(now) + dayOffset) % 7;
    var plan = planDay(tasks, {
      now: now,
      language: language,
      day: day,
      dayOffset: dayOffset,
      workMinutes: pomo.work,
      breakMinutes: pomo.brk,
      capacityMinutes: capacityPreference(),
    });
    var advice = advise({
      tasks: tasks,
      plan: plan,
      now: now,
      language: language,
      focus: focus,
      minutesThisWeek: studyMinutesThisWeek(stats, now),
      weeklyGoal: weeklyGoal(),
      data: data,
    });

    return {
      data: data,
      tasks: tasks,
      plan: plan,
      advice: advice,
      focus: focus,
      now: now,
      language: language,
      dayOffset: dayOffset,
    };
  }

  function renderDayPicker(context) {
    var select = $('kkAdvisorDay');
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
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function adviceMarkup(items) {
    if (!items.length) return '';
    return items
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

  function planMarkup(plan, language) {
    if (!plan || !plan.blocks.length) {
      return (
        '<div class="kk-sync-empty">' +
        (language === 'en'
          ? 'Nothing to plan for today yet. Add a lesson or a piece of homework and come back.'
          : 'مفيش حاجة تتخطط النهارده بعد. ضيف درس أو واجب واقفل تاني.') +
        '</div>'
      );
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
            (language === 'en'
              ? 'part ' + block.part + ' of ' + block.parts
              : 'الجزء ' + block.part + ' من ' + block.parts) +
            '</span>'
          : '';
        var score = block.score == null ? '' : '<span class="kk-advisor-score">' + block.score + '</span>';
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
          reasons +
          parts +
          score +
          '</div></div></div>'
        );
      })
      .join('');

    var deferred = plan.deferred.length
      ? '<div class="kk-advisor-deferred"><b>' +
        (language === 'en' ? 'Left for another day' : 'اتأجل لبكرة') +
        '</b><span>' +
        plan.deferred
          .map(function (item) {
            return esc(item.title || '') + ' (' + item.minutes + ' ' + (language === 'en' ? 'min' : 'دقيقة') + ')';
          })
          .join(' · ') +
        '</span></div>'
      : '';

    return rows + deferred;
  }

  function renderCard(context) {
    var language = context.language;
    var plan = context.plan;
    var top = plan.candidates.length ? plan.candidates[0].task : null;
    var urgent = context.advice.filter(function (item) {
      return item.severity === 'high';
    }).length;

    var host = $('kkAdvisorCells');
    if (host) {
      function cell(value, note) {
        return (
          '<div class="kk-sync-cell"><b data-sync-value>' + esc(value) + '</b><span data-sync-note>' + esc(note) + '</span></div>'
        );
      }
      host.innerHTML =
        cell(
          top ? String(top.title || (language === 'en' ? 'A task' : 'مهمة')) : '—',
          language === 'en' ? 'first priority today' : 'أولوية النهارده',
        ) +
        cell(
          String(plan.totals.study),
          language === 'en' ? 'minutes of study planned' : 'دقيقة مذاكرة في الخطة',
        ) +
        cell(
          String(urgent),
          language === 'en' ? 'things need attention now' : 'حاجة محتاجة انتباه دلوقتي',
        ) +
        cell(
          String(plan.totals.free),
          language === 'en' ? 'free minutes left today' : 'دقيقة فاضية في اليوم',
        );
    }

    var advice = $('kkAdvisorAdvice');
    if (advice) advice.innerHTML = adviceMarkup(context.advice);

    var note = $('kkAdvisorNote');
    if (note) {
      note.textContent =
        language === 'en'
          ? 'The advisor reads only what is inside this app: the schedule, the homework, the exams and your recorded focus rounds.'
          : 'العقل المساعد بيقرأ اللي جوّه التطبيق بس: الجدول والواجبات والامتحانات وجلسات التركيز المسجّلة.';
    }

    var today = $('kkAdvisorToday');
    if (today) {
      var headline = top
        ? language === 'en'
          ? 'First priority: ' + (top.title || 'a task')
          : 'أولوية النهارده: ' + (top.title || 'مهمة')
        : language === 'en'
          ? 'Nothing is waiting for you right now.'
          : 'مفيش حاجة مستنياك دلوقتي.';
      var firstAdvice = context.advice.length ? context.advice[0] : null;
      var detail = firstAdvice ? firstAdvice.body : '';
      var title = $('kkAdvisorTodayTitle');
      var text = $('kkAdvisorTodayText');
      if (title) title.textContent = headline;
      if (text) text.textContent = detail;
    }
  }

  function renderDialog(context) {
    var plan = $('kkAdvisorPlan');
    if (plan) plan.innerHTML = planMarkup(context.plan, context.language);
    var advice = $('kkAdvisorDlgAdvice');
    if (advice) advice.innerHTML = adviceMarkup(context.advice);
    var title = $('kkAdvisorDlgTitle');
    if (title) {
      var index = (dayIndex(context.now) + context.dayOffset) % 7;
      var label = dayLabel(index, context.language, context.dayOffset);
      title.textContent =
        context.language === 'en' ? 'The plan for ' + label : 'خطة ' + label;
    }
  }

  function render() {
    var context = buildContext();
    renderDayPicker(context);
    renderCard(context);
    renderDialog(context);
    return context;
  }

  function openPlan() {
    var context = render();
    var dialog = $('dlgAdvisor');
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    }
  }

  function applyPlan() {
    var context = buildContext();
    var blocks = context.plan.blocks.filter(function (block) {
      return block.kind === 'study';
    });
    if (!blocks.length) {
      notify(
        context.language === 'en'
          ? 'There is no study block in this plan to apply.'
          : 'مفيش جلسة مذاكرة في الخطة دي تتطبّق.',
      );
      return 0;
    }
    var core = window.KashKoolCore;
    if (!core || typeof core.addScheduleEntry !== 'function') {
      notify(
        context.language === 'en'
          ? 'The schedule cannot be changed from here.'
          : 'الجدول مش قابل للتعديل من هنا.',
      );
      return 0;
    }

    /* A block that is already in the schedule is never written twice. */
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
    render();
    return added;
  }

  function notify(message) {
    var note = $('kkAdvisorNote');
    if (note) note.textContent = message;
    var dlgNote = $('kkAdvisorDlgNote');
    if (dlgNote) dlgNote.textContent = message;
  }

  function observeView(id) {
    var view = $(id);
    if (!view || typeof MutationObserver !== 'function') return;
    new MutationObserver(function () {
      if (!view.hidden) render();
    }).observe(view, { attributes: true, attributeFilter: ['hidden'] });
  }

  function bind() {
    var planBtn = $('kkAdvisorPlanBtn');
    if (planBtn && !planBtn.__advisorBound) {
      planBtn.__advisorBound = true;
      planBtn.addEventListener('click', openPlan);
    }

    var todayBtn = $('kkAdvisorTodayBtn');
    if (todayBtn && !todayBtn.__advisorBound) {
      todayBtn.__advisorBound = true;
      todayBtn.addEventListener('click', openPlan);
    }

    var refresh = $('kkAdvisorRefresh');
    if (refresh && !refresh.__advisorBound) {
      refresh.__advisorBound = true;
      refresh.addEventListener('click', function () {
        render();
      });
    }

    var apply = $('kkAdvisorApply');
    if (apply && !apply.__advisorBound) {
      apply.__advisorBound = true;
      apply.addEventListener('click', function () {
        var language = currentLanguage();
        if (apply.dataset.confirmed !== 'yes') {
          apply.dataset.confirmed = 'yes';
          apply.textContent =
            language === 'en' ? 'Press again to confirm' : 'اضغط تاني للتأكيد';
          return;
        }
        apply.dataset.confirmed = 'no';
        apply.textContent =
          language === 'en' ? 'Add the plan to the schedule' : 'طبّق الخطة على الجدول';
        applyPlan();
      });
    }

    var capacity = $('kkAdvisorCapacity');
    if (capacity && !capacity.__advisorBound) {
      capacity.__advisorBound = true;
      capacity.value = String(Math.round(capacityPreference() / 60));
      capacity.addEventListener('change', function () {
        var hours = saveCapacityPreference(capacity.value);
        capacity.value = String(hours);
        render();
      });
    }

    var dayPicker = $('kkAdvisorDay');
    if (dayPicker && !dayPicker.__advisorBound) {
      dayPicker.__advisorBound = true;
      dayPicker.addEventListener('change', function () {
        var offset = Number(dayPicker.value);
        dayOffset = isFinite(offset) && offset >= 0 && offset < 7 ? offset : 0;
        render();
      });
    }

    observeView('view-today');
    observeView('view-settings');

    try {
      new MutationObserver(function (changes) {
        if (changes.some(function (change) {
          return change.attributeName === 'lang';
        })) {
          render();
        }
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    } catch (e) {}

    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
    document.addEventListener('kashkool:lang', render);
    document.addEventListener('kashkool:focus-session', render);
    document.addEventListener('kashkool:data-changed', render);
    document.addEventListener('kashkool:sync-state', render);
  }

  return {
    collectTasks: collectTasks,
    scoreTask: scoreTask,
    rankTasks: rankTasks,
    compareTasks: compareTasks,
    planDay: planDay,
    advise: advise,
    summarizeWeek: summarizeWeek,
    formatClock: formatClock,
    parseClock: parseClock,
    dateKey: dateKey,
    dayIndex: dayIndex,
    dayDistance: dayDistance,
    buildContext: buildContext,
    render: render,
    openPlan: openPlan,
    applyPlan: applyPlan,
    defaults: DEFAULTS,
    weights: WEIGHTS,
  };
});
