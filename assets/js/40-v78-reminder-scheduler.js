/* ==============================================================
   JS 40/v78 · Reminder scheduler · pure timing logic
   --------------------------------------------------------------
   The old engine woke up every 30 seconds and asked "is anything
   due right now?". This module answers the better question: "when
   is the next reminder due?", so the app can sleep until the exact
   moment instead of polling.

   It also reproduces the "is it due now?" check with the same
   windows the previous implementation used, so switching over does
   not change which notifications fire.
   ============================================================== */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolReminderSchedule = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LESSON_LEAD_MS = 10 * 60 * 1000;
  var LESSON_GRACE_MS = 2 * 60 * 1000;
  var EXAM_LEAD_MS = 60 * 60 * 1000;
  var HOMEWORK_TODAY_HOUR = 8;
  var HOMEWORK_TOMORROW_HOUR = 18;

  function dateKey(date) {
    var y = date.getFullYear();
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function timeOnDate(date, time, fallbackHour) {
    var copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var parts = String(time || '').split(':');
    copy.setHours(
      parts.length > 1 ? Number(parts[0]) || 0 : fallbackHour || 0,
      parts.length > 1 ? Number(parts[1]) || 0 : 0,
      0,
      0,
    );
    return copy;
  }

  function subjectName(data, subjectId) {
    var subjects = Array.isArray(data.subjects) ? data.subjects : [];
    var subject = subjects.find(function (item) {
      return item && item.id === subjectId;
    });
    return subject && subject.name ? ' · ' + subject.name : '';
  }

  function collectReminders(data, now, options) {
    options = options || {};
    var english = options.language === 'en';
    var now = now instanceof Date ? now : new Date(now || Date.now());
    var due = [];
    var upcoming = [];
    data = data && typeof data === 'object' ? data : {};

    function say(ar, en) {
      return english ? en : ar;
    }

    var today = dateKey(now);
    var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    var tomorrowKey = dateKey(tomorrow);

    var entries = Array.isArray(data.entries) ? data.entries : [];
    var todayIndex = (now.getDay() + 1) % 7; // KashKool stores Saturday as day 0.

    entries.forEach(function (entry) {
      if (!entry || entry.noTime || !entry.from || Number(entry.day) !== todayIndex) return;
      var start = timeOnDate(now, entry.from, 8);
      var startAt = start.getTime();
      var delta = startAt - now.getTime();

      var key = 'lesson:' + String(entry.id || entry.title || 'item') + ':' + today;
      var title = say('ميعاد درس قريب', 'Lesson coming up');
      var body =
        (entry.title || say('عندك درس في جدولك', 'A scheduled lesson')) +
        say(' بعد حوالي 10 دقايق.', ' starts in about 10 minutes.') +
        subjectName(data, entry.subjectId);

      /* Due now: the lesson starts within the next ten minutes, or just
         started and the reminder window is still open. */
      if (delta <= LESSON_LEAD_MS && delta >= -LESSON_GRACE_MS) {
        due.push({ key: key, title: title, body: body, at: startAt });
      }

      /* Wake up exactly when the reminder has to be sent, even when the
         lesson is still hours away. */
      var triggerAt = startAt - LESSON_LEAD_MS;
      if (triggerAt > now.getTime()) {
        upcoming.push({ key: key, title: title, body: body, at: triggerAt });
      }
    });

    var homework = Array.isArray(data.homework) ? data.homework : [];
    homework.forEach(function (item) {
      if (!item || item.done || !item.due) return;
      var title = (item.title || say('واجب', 'Homework')) + subjectName(data, item.subjectId);

      if (item.due === today && now.getHours() >= HOMEWORK_TODAY_HOUR) {
        due.push({
          key: 'homework:today:' + item.id + ':' + today,
          title: say('واجب مطلوب النهارده', 'Homework due today'),
          body: title,
          at: now.getTime(),
        });
      } else if (item.due === tomorrowKey && now.getHours() >= HOMEWORK_TOMORROW_HOUR) {
        due.push({
          key: 'homework:tomorrow:' + item.id + ':' + tomorrowKey,
          title: say('تذكير بواجب بكرة', 'Homework due tomorrow'),
          body: title,
          at: now.getTime(),
        });
      }

      var todayTrigger = new Date(now.getFullYear(), now.getMonth(), now.getDate(), HOMEWORK_TODAY_HOUR, 0, 0, 0).getTime();
      var tomorrowTrigger = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, HOMEWORK_TOMORROW_HOUR, 0, 0, 0).getTime();
      if (item.due === today && todayTrigger > now.getTime()) {
        upcoming.push({
          key: 'homework:today:' + item.id + ':' + today,
          title: say('واجب مطلوب النهارده', 'Homework due today'),
          body: title,
          at: todayTrigger,
        });
      }
      if (item.due === tomorrowKey && tomorrowTrigger > now.getTime()) {
        upcoming.push({
          key: 'homework:tomorrow:' + item.id + ':' + tomorrowKey,
          title: say('تذكير بواجب بكرة', 'Homework due tomorrow'),
          body: title,
          at: tomorrowTrigger,
        });
      }
    });

    var exams = Array.isArray(data.exams) ? data.exams : [];
    exams.forEach(function (exam) {
      if (!exam || !exam.date) return;
      var targetDate = new Date(String(exam.date) + 'T00:00:00');
      if (isNaN(targetDate.getTime())) return;
      var target = timeOnDate(targetDate, exam.time, exam.time ? 0 : 9);
      var targetAt = target.getTime();
      var delta = targetAt - now.getTime();

      var key = 'exam:hour:' + String(exam.id || exam.title || 'exam') + ':' + exam.date;
      var title = say('امتحانك قرب', 'Exam coming up');
      var body =
        (exam.title || say('موعد امتحان', 'Exam')) + say(' خلال ساعة.', ' starts within an hour.');

      if (delta > 0 && delta <= EXAM_LEAD_MS) {
        due.push({ key: key, title: title, body: body, at: targetAt });
      }

      var triggerAt = targetAt - EXAM_LEAD_MS;
      if (triggerAt > now.getTime()) {
        upcoming.push({ key: key, title: title, body: body, at: triggerAt });
      }
    });

    upcoming.sort(function (a, b) {
      return a.at - b.at;
    });

    return { due: due, upcoming: upcoming };
  }

  /* The earliest moment the app has to wake up again. */
  function nextWakeUp(result, now) {
    var nowAt = now instanceof Date ? now.getTime() : Number(now) || Date.now();
    var list = result && Array.isArray(result.upcoming) ? result.upcoming : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].at > nowAt) return list[i].at;
    }
    return null;
  }

  return {
    collectReminders: collectReminders,
    nextWakeUp: nextWakeUp,
    dateKey: dateKey,
    limits: {
      LESSON_LEAD_MS: LESSON_LEAD_MS,
      LESSON_GRACE_MS: LESSON_GRACE_MS,
      EXAM_LEAD_MS: EXAM_LEAD_MS,
      HOMEWORK_TODAY_HOUR: HOMEWORK_TODAY_HOUR,
      HOMEWORK_TOMORROW_HOUR: HOMEWORK_TOMORROW_HOUR,
    },
  };
});
