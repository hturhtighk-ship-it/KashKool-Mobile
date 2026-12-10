/* ==============================================================
   JS 43/v79 · The brain · understand, calculate, plan, act
   --------------------------------------------------------------
   Still no outside intelligence and nothing leaves the device.
   The brain is a second set of honest rules on top of the advisor
   (42): it reads one sentence, works out what was meant, checks it
   against the schedule, and answers with a plan.

   What it does:

     understand  "ضيف امتحان فيزياء الخميس الساعة 5" becomes a
                 dated exam, with the missing pieces named.
     calculate   what score the rest of the course must bring to
                 reach a target, and whether that is still possible.
     forecast    the load of the next seven days against the study
                 hours of the learner, and which work can move to a
                 lighter day.
     prepare     a checklist for an exam or a homework, spread over
                 the days that are left.
     appointments free slots in a day, conflicts with what is already
                 there, and the nearest free slot when there is one.
     act         the brain only ever PROPOSES. Nothing is written
                 until the learner confirms, and a duplicate is never
                 written twice.

   The first half is pure (no DOM, no clock, no randomness) so the
   browser and the Node tests run exactly the same rules.
   ============================================================== */
(function (root, factory) {
  'use strict';
  var advisor =
    typeof module === 'object' && module.exports && typeof require === 'function'
      ? require('./42-v78-advisor.js')
      : root && root.KashKoolAdvisor;
  var api = factory(advisor);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolBrain = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this, function (Advisor) {
  'use strict';

  var LOAD_LEVELS = { light: 0.4, ok: 1, heavy: 1.5 };

  /* ---- small helpers ---------------------------------------------------- */

  function say(language, ar, en) {
    return language === 'en' ? en : ar;
  }

  function toNumber(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function round1(value) {
    return Math.round(value * 10) / 10;
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  function asDate(value) {
    return value instanceof Date ? value : new Date(value || Date.now());
  }

  function addDays(date, days) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  }

  function ymd(date) {
    return Advisor.dateKey(date);
  }

  function parseYmd(value) {
    var parts = String(value || '').split('-');
    if (parts.length !== 3) return null;
    var year = Number(parts[0]);
    var month = Number(parts[1]);
    var day = Number(parts[2]);
    if (!isFinite(year) || !isFinite(month) || !isFinite(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
    var d = new Date(year, month - 1, day);
    if (isNaN(d.getTime()) || d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
    return d;
  }

  /* ---- text: one token at a time, so the original spelling survives ----- */

  function normalizeToken(token) {
    return String(token == null ? '' : token)
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[\u0660-\u0669]/g, function (d) {
        return String(d.charCodeAt(0) - 1632);
      })
      .replace(/[\u06F0-\u06F9]/g, function (d) {
        return String(d.charCodeAt(0) - 1776);
      })
      .replace(/[\u0623\u0625\u0622]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .toLowerCase();
  }

  function normalize(text) {
    return String(text == null ? '' : text)
      .split(/\s+/)
      .filter(Boolean)
      .map(normalizeToken)
      .join(' ');
  }

  var EDGE = /^[\s\u060C,;\u061B.!\u061F?"\u00AB\u00BB()]+|[\s\u060C,;\u061B.!\u061F?"\u00AB\u00BB()]+$/g;

  function makeDoc(text) {
    var raw = String(text == null ? '' : text)
      .split(/\s+/)
      .map(function (token) {
        return token.replace(EDGE, '');
      })
      .filter(Boolean);
    var norm = raw.map(normalizeToken);
    var spans = [];
    var pos = 0;
    var joined = '';
    norm.forEach(function (token, index) {
      if (index) {
        joined += ' ';
        pos += 1;
      }
      spans.push([pos, pos + token.length]);
      joined += token;
      pos += token.length;
    });
    return { raw: raw, norm: norm, text: joined, spans: spans, used: norm.map(function () { return false; }) };
  }

  /* Mark the tokens a match covered and blank them, so no later rule
     reads the same words twice. */
  function consume(doc, start, end) {
    doc.spans.forEach(function (span, index) {
      if (span[0] < end && span[1] > start) doc.used[index] = true;
    });
    var blank = '';
    for (var i = start; i < end; i++) blank += ' ';
    doc.text = doc.text.slice(0, start) + blank + doc.text.slice(end);
  }

  function take(doc, regex) {
    var match = regex.exec(doc.text);
    if (!match) return null;
    consume(doc, match.index, match.index + match[0].length);
    return match;
  }

  function hasWord(doc, words) {
    return words.some(function (word) {
      return doc.norm.some(function (token) {
        return stem(token) === word || token === word;
      });
    });
  }

  function hasPhrase(doc, phrases) {
    return phrases.some(function (phrase) {
      return doc.text.indexOf(phrase) !== -1;
    });
  }

  /* Drop the prefixes Arabic glues to a word: و، بال، لل، ال. */
  function stem(token) {
    var t = token;
    if (t.length > 3 && t.charAt(0) === '\u0648') t = t.slice(1);
    if (t.indexOf('\u0628\u0627\u0644') === 0) return t.slice(3);
    if (t.indexOf('\u0644\u0644') === 0) return t.slice(2);
    if (t.indexOf('\u0627\u0644') === 0) return t.slice(2);
    return t;
  }

  /* ---- vocabulary ------------------------------------------------------- */

  /* KashKool stores Saturday as day 0. */
  var WEEKDAYS = {
    'سبت': 0, 'احد': 1, 'اثنين': 2, 'اتنين': 2, 'ثلاثاء': 3, 'تلات': 3, 'ثلاثا': 3, 'تلاتاء': 3,
    'اربعاء': 4, 'اربعا': 4, 'خميس': 5, 'جمعه': 6,
    saturday: 0, sunday: 1, monday: 2, tuesday: 3, wednesday: 4, thursday: 5, friday: 6,
  };

  var MONTHS = {
    'يناير': 1, 'فبراير': 2, 'مارس': 3, 'ابريل': 4, 'مايو': 5, 'يونيو': 6,
    'يوليو': 7, 'اغسطس': 8, 'سبتمبر': 9, 'اكتوبر': 10, 'نوفمبر': 11, 'ديسمبر': 12,
  };

  var AM_WORDS = ['صباحا', 'صباح', 'الصبح', 'ص', 'am'];
  var NOON_WORDS = ['ظهرا', 'الظهر', 'ضهرا'];
  var PM_WORDS = ['مساء', 'مساءا', 'عصرا', 'العصر', 'المغرب', 'بالليل', 'ليلا', 'م', 'pm'];
  var PERIOD = '(صباحا|صباح|الصبح|ظهرا|الظهر|ضهرا|عصرا|العصر|مساءا|مساء|المغرب|بالليل|ليلا|ص|م|am|pm)';

  var STOP_WORDS = [
    'ضيف', 'ضيفلي', 'اضف', 'اضيف', 'اضافه', 'سجل', 'سجلي', 'سجلها', 'ذكرني', 'عندي', 'عندنا', 'عايز', 'عاوز',
    'اريد', 'ابغي', 'لي', 'لو', 'سمحت', 'فضلك', 'من', 'يوم', 'في', 'علي', 'الي', 'ل', 'ب', 'و', 'ده', 'دا',
    'الجاي', 'الجايه', 'القادم', 'القادمه', 'add', 'please', 'on', 'at', 'my', 'a', 'the', 'for',
  ];

  var INTENT_WORDS = {
    priority: ['اهم', 'اولويه', 'ابدا بايه', 'اذاكر ايه', 'اعمل ايه', 'الاول', 'priority', 'first'],
    plan: ['خطه', 'خطط', 'رتب', 'رتبلي', 'نظم', 'جدول اليوم', 'plan'],
    free: ['فاضي', 'فاضيه', 'فراغ', 'متاح', 'وقت فاضي', 'free'],
    forecast: ['ضغط', 'زحمه', 'مزدحم', 'حمل', 'توقع', 'forecast', 'workload', 'busy'],
    prep: ['حضر', 'حضرلي', 'جهز', 'جهزلي', 'تحضير', 'تجهيز', 'استعد', 'استعداد', 'مراجعه', 'prepare', 'checklist'],
    exam: ['امتحان', 'اختبار', 'كويز', 'ميدترم', 'فاينل', 'امتحانات', 'exam', 'quiz', 'test'],
    homework: ['واجب', 'تسليم', 'تكليف', 'بحث', 'مشروع', 'homework', 'assignment'],
    appointment: ['موعد', 'ميعاد', 'حصه', 'درس', 'محاضره', 'اجتماع', 'مقابله', 'سنتر', 'كورس', 'appointment', 'lesson', 'meeting'],
    add: ['ضيف', 'ضيفلي', 'اضف', 'اضيف', 'سجل', 'سجلي', 'ذكرني', 'add', 'remind'],
    possession: ['عندي', 'عندنا', 'معايا', 'معاي', 'لدي', 'have'],
  };

  /* ---- understanding a sentence ---------------------------------------- */

  function matchSubject(doc, subjects) {
    var list = Array.isArray(subjects) ? subjects : [];
    var stems = doc.norm.map(stem);
    var best = null;
    list.forEach(function (subject) {
      if (!subject || !subject.name) return;
      var name = stem(normalizeToken(subject.name).replace(/\s+/g, ' ').trim());
      if (!name) return;
      var words = name.split(' ');
      var hit = words.every(function (word) {
        return stems.indexOf(word) !== -1;
      });
      if (hit && (!best || name.length > best.length)) best = { id: String(subject.id || ''), name: String(subject.name), length: name.length };
    });
    return best;
  }

  function extractDate(doc, now) {
    var match;
    match = take(doc, /(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (match) {
      var isoYear = Number(match[1]);
      var isoMonth = Number(match[2]);
      var isoDay = Number(match[3]);
      var iso = new Date(isoYear, isoMonth - 1, isoDay);
      if (
        isFinite(isoYear) &&
        isoMonth >= 1 && isoMonth <= 12 &&
        isoDay >= 1 && isoDay <= 31 &&
        !isNaN(iso.getTime()) &&
        iso.getFullYear() === isoYear &&
        iso.getMonth() === isoMonth - 1 &&
        iso.getDate() === isoDay
      ) return iso;
    }
    match = take(doc, /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (match) {
      var year = match[3] ? Number(match[3]) : now.getFullYear();
      if (year < 100) year += 2000;
      var slash = new Date(year, Number(match[2]) - 1, Number(match[1]));
      if (!match[3] && slash < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
        slash = new Date(year + 1, Number(match[2]) - 1, Number(match[1]));
      }
      if (!isNaN(slash.getTime()) && slash.getMonth() === Number(match[2]) - 1) return slash;
    }
    var monthNames = Object.keys(MONTHS).join('|');
    match = take(doc, new RegExp('(\\d{1,2})\\s+(?:شهر\\s+)?(' + monthNames + ')'));
    if (match) {
      var month = MONTHS[match[2]] - 1;
      var named = new Date(now.getFullYear(), month, Number(match[1]));
      if (named < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
        named = new Date(now.getFullYear() + 1, month, Number(match[1]));
      }
      if (named.getMonth() === month) return named;
    }
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    match = take(doc, /بعد\s*(?:بكر[هاة]?|غد)(?=\s|$)/);
    if (match) return addDays(today, 2);
    match = take(doc, /بعد\s+(\d+)\s*(يوم|ايام|اسبوع|اسابيع)/);
    if (match) return addDays(today, Number(match[1]) * (match[2] === 'اسبوع' || match[2] === 'اسابيع' ? 7 : 1));
    match = take(doc, /بعد\s*(يومين|اسبوعين|اسبوع)(?=\s|$)/);
    if (match) return addDays(today, match[1] === 'يومين' ? 2 : match[1] === 'اسبوعين' ? 14 : 7);

    for (var i = 0; i < doc.norm.length; i++) {
      if (doc.used[i]) continue;
      var token = doc.norm[i];
      if (token === 'اليوم' || stem(token) === 'نهارده' || stem(token) === 'نهارد' || token === 'today') {
        consume(doc, doc.spans[i][0], doc.spans[i][1]);
        return today;
      }
      if (/^(ال)?(بكر[هاة]?|غدا|غد)$/.test(token) || token === 'tomorrow') {
        consume(doc, doc.spans[i][0], doc.spans[i][1]);
        return addDays(today, 1);
      }
    }
    for (var j = 0; j < doc.norm.length; j++) {
      if (doc.used[j]) continue;
      var word = stem(doc.norm[j]);
      if (Object.prototype.hasOwnProperty.call(WEEKDAYS, word)) {
        consume(doc, doc.spans[j][0], doc.spans[j][1]);
        var target = WEEKDAYS[word];
        var current = Advisor.dayIndex(today);
        var delta = (target - current + 7) % 7;
        var next = doc.norm[j + 1] ? stem(doc.norm[j + 1]) : '';
        if (next === 'جاي' || next === 'جايه' || next === 'قادم' || next === 'قادمه' || next === 'next') {
          if (delta === 0) delta = 7;
          doc.used[j + 1] = true;
        }
        return addDays(today, delta);
      }
    }
    return null;
  }

  function toMinutes(hour, minute, period, flags) {
    var h = Number(hour);
    var m = minute == null || minute === '' ? 0 : Number(minute);
    if (!isFinite(h) || h < 0 || h > 24 || m < 0 || m > 59) return -1;
    if (period && AM_WORDS.indexOf(period) !== -1) {
      return (h === 12 ? 0 : h) * 60 + m;
    }
    if (period && NOON_WORDS.indexOf(period) !== -1) {
      return (h <= 5 ? h + 12 : h) * 60 + m;
    }
    if (period && PM_WORDS.indexOf(period) !== -1) {
      if (h === 12 && (period === 'بالليل' || period === 'ليلا')) return m;
      return (h < 12 ? h + 12 : h) * 60 + m;
    }
    if (h >= 13) return h * 60 + m;
    if (flags) flags.ambiguous = true;
    if (h >= 1 && h <= 6) return (h + 12) * 60 + m;
    return h * 60 + m;
  }

  function extractTimes(doc) {
    var flags = { ambiguous: false };
    var result = { from: '', to: '', minutes: 0, ambiguous: false };
    var match = take(
      doc,
      new RegExp(
        'من\\s*(?:ال)?(?:ساعه\\s*)?(\\d{1,2})(?::(\\d{2}))?\\s*' + PERIOD + '?\\s*(?:الي|ل|لحد|حتي|-)\\s*(?:ال)?(?:ساعه\\s*)?(\\d{1,2})(?::(\\d{2}))?\\s*' + PERIOD + '?(?=\\s|$)',
      ),
    );
    if (match) {
      var start = toMinutes(match[1], match[2], match[3], flags);
      var end = toMinutes(match[4], match[5], match[6] || match[3], flags);
      if (start >= 0 && end >= 0) {
        if (end <= start && end + 720 <= 1439) end += 720;
        if (end > start) {
          result.from = Advisor.formatClock(start);
          result.to = Advisor.formatClock(end);
          result.minutes = end - start;
          result.ambiguous = flags.ambiguous;
          return result;
        }
      }
    }
    match = take(doc, new RegExp('(?:ال)?ساعه\\s+(\\d{1,2})(?::(\\d{2}))?(?:\\s+' + PERIOD + ')?(?=\\s|$)'));
    if (!match) match = take(doc, new RegExp('(\\d{1,2}):(\\d{2})(?:\\s*' + PERIOD + ')?(?=\\s|$)'));
    if (!match) match = take(doc, new RegExp('(\\d{1,2})()\\s*' + PERIOD + '(?=\\s|$)'));
    if (match) {
      var minutes = toMinutes(match[1], match[2], match[3], flags);
      if (minutes >= 0) {
        result.from = Advisor.formatClock(minutes);
        result.ambiguous = flags.ambiguous;
      }
    }
    return result;
  }

  function extractDuration(doc) {
    var match = take(doc, /(\d+(?:\.\d+)?)\s*(ساعه|ساعات|ساعة)(?=\s|$)/);
    if (match) return Math.round(Number(match[1]) * 60);
    match = take(doc, /(\d+)\s*(دقيقه|دقايق|دقائق|دقيقة)(?=\s|$)/);
    if (match) return Number(match[1]);
    if (take(doc, /ساعه\s+ونص(?=\s|$)/)) return 90;
    if (take(doc, /ساعتين(?=\s|$)/)) return 120;
    if (take(doc, /نص\s+ساعه(?=\s|$)/)) return 30;
    if (take(doc, /ربع\s+ساعه(?=\s|$)/)) return 15;
    if (take(doc, /(?:^|\s)ساعه(?=\s|$)/)) return 60;
    return 0;
  }

  function extractGradeNumbers(doc) {
    var out = { score: null, max: null, weight: null, target: null };
    var m = /(?:جبت|حصلت علي|درجتي)\s*(\d+(?:\.\d+)?)(?:\s*من\s*(\d+(?:\.\d+)?))?/.exec(doc.text);
    if (m) {
      out.score = Number(m[1]);
      out.max = m[2] ? Number(m[2]) : 100;
    }
    m = /وزن(?:ها|ه)?\s*(\d+(?:\.\d+)?)/.exec(doc.text);
    if (m) out.weight = Number(m[1]);
    m = /(?:عايز|عاوز|اريد|هدفي|هدف)\s*(?:اجيب\s*)?(\d+(?:\.\d+)?)/.exec(doc.text);
    if (m) out.target = Number(m[1]);
    return out;
  }

  function detectIntent(doc, found) {
    var q = function (key) {
      return hasWord(doc, INTENT_WORDS[key]) || hasPhrase(doc, INTENT_WORDS[key].filter(function (w) { return w.indexOf(' ') !== -1; }));
    };
    var grades = found.grades;
    if (grades.score != null && grades.target != null) return 'grade-target';
    if (q('priority')) return 'priority';
    if (q('forecast')) return 'forecast';
    var explicitAdd = q('add');
    var possession = q('possession');
    var appointment = q('appointment');
    var adding = explicitAdd || (possession && appointment);
    if (q('prep') && !(explicitAdd && (found.date || found.from))) return 'prep';
    if (q('free') && !adding) return 'free-time';
    if (q('plan')) return 'plan-day';
    if (q('exam') && explicitAdd) return 'add-exam';
    if (q('homework') && explicitAdd) return 'add-homework';
    if (appointment && (adding || !!found.from)) return 'add-appointment';
    if (explicitAdd && found.from) return 'add-appointment';
    return 'unknown';
  }

  function cleanTitle(doc, subject, fallback) {
    var kept = [];
    doc.raw.forEach(function (token, index) {
      if (doc.used[index]) return;
      var norm = doc.norm[index];
      if (STOP_WORDS.indexOf(norm) !== -1 || STOP_WORDS.indexOf(stem(norm)) !== -1) return;
      if (/^\d+$/.test(norm) && token.length <= 2) return;
      kept.push(token);
    });
    var title = kept.join(' ').trim();
    if (!title) title = fallback;
    if (subject && normalize(title).indexOf(stem(normalizeToken(subject.name))) === -1) {
      title = (title + ' ' + subject.name).trim();
    }
    return title.slice(0, 120);
  }

  /* Reads one sentence and returns what it asked for. */
  function parseCommand(text, options) {
    options = options || {};
    var language = options.language === 'en' ? 'en' : 'ar';
    var now = asDate(options.now);
    var doc = makeDoc(text);
    var out = {
      raw: String(text == null ? '' : text),
      intent: 'unknown',
      title: '',
      date: '',
      dayIndex: null,
      from: '',
      to: '',
      minutes: 0,
      ambiguousTime: false,
      subjectId: '',
      subjectName: '',
      grades: { score: null, max: null, weight: null, target: null },
      missing: [],
    };
    if (!doc.norm.length) return out;

    var grades = extractGradeNumbers(doc);
    var date = extractDate(doc, now);
    var times = extractTimes(doc);
    var duration = extractDuration(doc);
    var subject = matchSubject(doc, options.subjects);

    var found = { date: date, from: times.from, grades: grades };
    out.intent = detectIntent(doc, found);
    out.grades = grades;
    if (subject) {
      out.subjectId = subject.id;
      out.subjectName = subject.name;
    }
    if (date) {
      out.date = ymd(date);
      out.dayIndex = Advisor.dayIndex(date);
    }
    if (times.from) {
      out.from = times.from;
      out.ambiguousTime = times.ambiguous;
      var start = Advisor.parseClock(times.from, 0);
      var end = times.to ? Advisor.parseClock(times.to, 0) : start + (duration || 60);
      out.to = Advisor.formatClock(Math.min(end, 24 * 60 - 1));
      out.minutes = Math.min(end, 24 * 60 - 1) - start;
    } else if (duration) {
      out.minutes = duration;
    }

    var fallbackTitle =
      out.intent === 'add-exam' ? say(language, 'امتحان', 'Exam')
      : out.intent === 'add-homework' ? say(language, 'واجب', 'Homework')
      : say(language, 'ميعاد', 'Appointment');
    out.title = cleanTitle(doc, subject, fallbackTitle);

    if ((out.intent === 'add-exam' || out.intent === 'add-homework') && !out.date) out.missing.push('date');
    if (out.intent === 'add-appointment' && !out.from) out.missing.push('time');
    if (out.intent === 'add-appointment' && out.dayIndex == null) {
      out.dayIndex = Advisor.dayIndex(now);
      out.date = ymd(now);
    }
    return out;
  }

  /* ---- calculating: what the rest of the course must bring -------------- */

  /* components: [{ score, max, weight }] already earned. The weight is the
     share of the final mark, so the weights of all of the course add up
     to 100. The result is the mark needed on what is left. */
  function gradeNeeded(options) {
    options = options || {};
    var components = Array.isArray(options.components) ? options.components : [];
    var target = toNumber(options.target);
    var doneWeight = 0;
    var earned = 0;
    components.forEach(function (item) {
      var max = toNumber(item && item.max) || 100;
      var weight = Math.max(0, toNumber(item && item.weight));
      var score = Math.max(0, toNumber(item && item.score));
      doneWeight += weight;
      earned += (Math.min(score, max) / max) * weight;
    });
    var remainingWeight =
      options.remainingWeight != null ? Math.max(0, toNumber(options.remainingWeight)) : Math.max(0, 100 - doneWeight);
    var result = {
      earned: round1(earned),
      doneWeight: round1(doneWeight),
      remainingWeight: round1(remainingWeight),
      target: target,
      needed: null,
      status: 'unknown',
    };
    if (target <= earned) {
      result.status = 'secured';
      result.needed = 0;
      return result;
    }
    if (remainingWeight <= 0) {
      result.status = 'impossible';
      return result;
    }
    var needed = ((target - earned) / remainingWeight) * 100;
    result.needed = round1(needed);
    result.status = needed > 100 ? 'impossible' : needed > 85 ? 'hard' : 'reachable';
    return result;
  }

  /* ---- forecasting the next seven days ---------------------------------- */

  function loadLevel(ratio) {
    if (ratio < LOAD_LEVELS.light) return 'light';
    if (ratio <= LOAD_LEVELS.ok) return 'ok';
    if (ratio <= LOAD_LEVELS.heavy) return 'heavy';
    return 'overloaded';
  }

  function forecastWeek(tasks, options) {
    options = options || {};
    var language = options.language === 'en' ? 'en' : 'ar';
    var now = asDate(options.now);
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var capacity = Math.max(30, Math.round(toNumber(options.capacityMinutes) || Advisor.defaults.capacityMinutes));
    var lead = Advisor.defaults.examLeadDays;
    var prepPerDay = Advisor.defaults.examPrepMinutes;
    tasks = Array.isArray(tasks) ? tasks : [];
    var days = [];

    for (var offset = 0; offset < 7; offset++) {
      var date = addDays(today, offset);
      var key = ymd(date);
      var index = Advisor.dayIndex(date);
      var fixed = 0;
      var due = 0;
      var prep = 0;
      tasks.forEach(function (task) {
        if (task.type === 'lesson' && task.fixed && Number(task.day) === index) fixed += task.minutes || 0;
        if (task.type === 'homework' && task.date) {
          var dueDate = parseYmd(task.date);
          if (!dueDate) return;
          if (task.date === key || (offset === 0 && dueDate < today)) due += task.minutes || 0;
        }
        if (task.type === 'exam' && task.date) {
          var examDate = parseYmd(task.date);
          if (!examDate) return;
          if (task.date === key) fixed += task.minutes || 0;
          var left = Advisor.dayDistance(date, examDate);
          if (left >= 1 && left <= lead) prep += prepPerDay;
        }
      });
      var flexible = due + prep;
      var ratio = flexible / capacity;
      days.push({
        offset: offset,
        date: key,
        day: index,
        fixed: fixed,
        due: due,
        prep: prep,
        flexible: flexible,
        capacity: capacity,
        free: Math.max(0, capacity - flexible),
        ratio: round1(ratio * 100) / 100,
        level: loadLevel(ratio),
      });
    }

    /* Work that sits on a heavy day can start earlier, on a lighter one.
       The copy of the loads keeps one light day from receiving everything. */
    var loads = days.map(function (day) {
      return day.flexible;
    });
    var moves = [];
    tasks
      .filter(function (task) {
        return task.type === 'homework' && task.date;
      })
      .forEach(function (task) {
        var dueDate = parseYmd(task.date);
        if (!dueDate) return;
        var dueOffset = Advisor.dayDistance(today, dueDate);
        if (dueOffset < 1 || dueOffset > 6) return;
        if (days[dueOffset].level !== 'heavy' && days[dueOffset].level !== 'overloaded') return;
        var best = -1;
        for (var e = 0; e < dueOffset; e++) {
          if (loads[e] + (task.minutes || 0) > capacity * 0.8) continue;
          if (best === -1 || loads[e] < loads[best]) best = e;
        }
        if (best === -1) return;
        loads[best] += task.minutes || 0;
        loads[dueOffset] -= task.minutes || 0;
        moves.push({
          taskId: task.id,
          title: task.title,
          fromOffset: dueOffset,
          toOffset: best,
          minutes: task.minutes || 0,
          toDate: days[best].date,
          reason: say(
            language,
            'يوم ' + days[dueOffset].date + ' محمّل، ويوم ' + days[best].date + ' أخف',
            days[dueOffset].date + ' is heavy and ' + days[best].date + ' is lighter',
          ),
        });
      });

    var heaviest = days.reduce(function (a, b) {
      return b.flexible > a.flexible ? b : a;
    }, days[0]);
    var lightest = days.reduce(function (a, b) {
      return b.flexible < a.flexible ? b : a;
    }, days[0]);
    return { days: days, moves: moves, heaviest: heaviest, lightest: lightest, capacity: capacity };
  }

  /* ---- preparing -------------------------------------------------------- */

  var EXAM_STEPS = [
    { id: 'gather', min: 20, ar: 'اجمع المادة: ملخصاتك وأسئلة قديمة وأخطاءك السابقة', en: 'Gather the material: your notes, old questions and past mistakes' },
    { id: 'summary', min: 60, ar: 'لخّص كل درس في ورقة واحدة', en: 'Summarise each lesson on one page' },
    { id: 'practice', min: 60, ar: 'حل أسئلة سنوات سابقة أو تمارين', en: 'Solve past papers or exercises' },
    { id: 'mistakes', min: 30, ar: 'ارجع لأخطائك وأعد حلها', en: 'Go back to your mistakes and solve them again' },
    { id: 'cards', min: 25, ar: 'راجع القوانين والبطاقات السريعة', en: 'Review the formulas and the quick cards' },
    { id: 'mock', min: 60, ar: 'جرّب امتحانًا كاملًا بوقت حقيقي', en: 'Take a full mock exam in real time', minDays: 3 },
    { id: 'final', min: 20, ar: 'مراجعة أخيرة خفيفة، وجهّز أدواتك ونم بدري', en: 'A light last review, prepare your tools and sleep early', last: true },
  ];

  var QUICK_EXAM_STEPS = ['mistakes', 'cards', 'final'];

  function prepChecklist(task, options) {
    options = options || {};
    var language = options.language === 'en' ? 'en' : 'ar';
    var now = asDate(options.now);
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var due = task && task.date ? parseYmd(task.date) : null;
    var result = { task: task || null, daysLeft: null, steps: [], total: 0, status: 'ok' };
    if (!task || !due) {
      result.status = 'no-date';
      return result;
    }
    var daysLeft = Advisor.dayDistance(today, due);
    result.daysLeft = daysLeft;
    if (daysLeft < 0) {
      result.status = 'passed';
      return result;
    }

    var steps;
    if (task.type === 'exam') {
      steps = EXAM_STEPS.filter(function (step) {
        if (daysLeft <= 1) return QUICK_EXAM_STEPS.indexOf(step.id) !== -1;
        return !step.minDays || daysLeft >= step.minDays;
      });
    } else {
      steps = [
        { id: 'read', min: 5, ar: 'اقرأ المطلوب كله وحدد أصعب جزء', en: 'Read everything that is asked and spot the hardest part' },
        { id: 'work', min: Math.max(15, (task.minutes || 45) - 15), ar: 'ابدأ بأصعب جزء ثم أكمل الباقي', en: 'Start with the hardest part, then finish the rest' },
        { id: 'check', min: 10, ar: 'راجع إجابتك وجهّز التسليم', en: 'Check your answer and prepare to hand it in', last: true },
      ];
    }

    var span = Math.max(1, daysLeft);
    var list = steps.map(function (step, index) {
      var isLast = !!step.last;
      var offset = isLast ? Math.max(0, daysLeft - (daysLeft >= 1 ? 1 : 0)) : Math.min(span - 1, Math.floor((index * span) / steps.length));
      if (task.type === 'homework' && step.id === 'work') offset = Math.min(offset, Math.max(0, daysLeft - 1));
      return {
        id: 'prep:' + task.id + ':' + step.id,
        stepId: step.id,
        title: say(language, step.ar, step.en),
        minutes: step.min,
        dayOffset: offset,
        date: ymd(addDays(today, offset)),
        reason: say(language, 'تحضير «' + (task.title || '') + '» قبل موعده بـ ' + (daysLeft - offset) + ' يوم', 'preparing "' + (task.title || '') + '", ' + (daysLeft - offset) + ' day(s) ahead'),
      };
    });
    result.steps = list;
    result.total = list.reduce(function (sum, step) {
      return sum + step.minutes;
    }, 0);
    if (daysLeft <= 1 && task.type === 'exam') result.status = 'tight';
    return result;
  }

  /* ---- appointments: free slots and conflicts --------------------------- */

  function busyIntervals(tasks, dayIdx, dateKey) {
    var list = [];
    (tasks || []).forEach(function (task) {
      if (task.type === 'lesson' && task.fixed && Number(task.day) === dayIdx) {
        var a = Advisor.parseClock(task.from, -1);
        var b = Advisor.parseClock(task.to, -1);
        if (a >= 0 && b > a) list.push({ start: a, end: b, title: task.title, id: task.id });
      }
      if (task.type === 'exam' && task.date === dateKey && task.time) {
        var s = Advisor.parseClock(task.time, -1);
        if (s >= 0) list.push({ start: s, end: s + (task.minutes || 60), title: task.title, id: task.id });
      }
    });
    return list.sort(function (a, b) {
      return a.start - b.start;
    });
  }

  function checkConflicts(tasks, slot) {
    var start = Advisor.parseClock(slot.from, -1);
    var end = Advisor.parseClock(slot.to, -1);
    if (start < 0 || end <= start) return [];
    return busyIntervals(tasks, slot.day, slot.date).filter(function (busy) {
      return start < busy.end && busy.start < end;
    });
  }

  function freeSlots(tasks, options) {
    options = options || {};
    var now = asDate(options.now);
    var minutes = Math.max(15, Math.round(toNumber(options.minutes) || 60));
    var dayStart = Advisor.parseClock(options.dayStart || Advisor.defaults.dayStart, 7 * 60);
    var dayEnd = Advisor.parseClock(options.dayEnd || Advisor.defaults.dayEnd, 23 * 60);
    var dayIdx = options.day != null ? Number(options.day) : Advisor.dayIndex(now);
    var key = options.date || '';
    var isToday = key ? key === ymd(now) : dayIdx === Advisor.dayIndex(now);
    var cursor = isToday ? Math.max(dayStart, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15) : dayStart;
    var slots = [];
    busyIntervals(tasks, dayIdx, key)
      .concat([{ start: dayEnd, end: dayEnd }])
      .forEach(function (busy) {
        if (busy.start - cursor >= minutes) {
          slots.push({ from: Advisor.formatClock(cursor), to: Advisor.formatClock(busy.start), minutes: busy.start - cursor });
        }
        cursor = Math.max(cursor, busy.end);
      });
    return slots;
  }

  /* ---- proposing: the brain turns a sentence into a plan --------------- */

  function sameRecord(list, test) {
    return (list || []).some(test);
  }

  function describeSlot(slot) {
    return slot.from + '–' + slot.to;
  }

  function findTarget(tasks, command, now) {
    var wanted = (tasks || []).filter(function (task) {
      if (task.type !== 'exam' && task.type !== 'homework') return false;
      if (!task.date) return false;
      var due = parseYmd(task.date);
      if (!due) return false;
      if (Advisor.dayDistance(now, due) < 0) return false;
      return true;
    });
    if (command.subjectId) {
      var bySubject = wanted.filter(function (task) {
        return task.subjectId === command.subjectId;
      });
      if (bySubject.length) wanted = bySubject;
    }
    var exams = wanted.filter(function (task) {
      return task.type === 'exam';
    });
    var pool = exams.length ? exams : wanted;
    pool.sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date));
    });
    return pool[0] || null;
  }

  function priorityAnswer(tasks, options) {
    var language = options.language;
    var ranked = Advisor.rankTasks(
      tasks.filter(function (task) {
        return task.type !== 'lesson';
      }),
      { now: options.now, language: language },
    );
    if (!ranked.length) {
      return { headline: say(language, 'مفيش حاجة مستنياك دلوقتي.', 'Nothing is waiting for you right now.'), lines: [] };
    }
    var lines = ranked.slice(0, 3).map(function (item, index) {
      var task = item.task || item;
      var score = item.score != null ? item.score : item.task && item.task.score;
      return {
        text: (index + 1) + '. ' + (task.title || say(language, 'مهمة', 'A task')),
        reason: (item.reasons || []).map(function (r) { return r.text; }).join(' · ') + (score != null ? ' · ' + Math.round(score) + '/100' : ''),
      };
    });
    return {
      headline: say(language, 'الأهم دلوقتي: ' + lines[0].text.replace(/^1\.\s*/, ''), 'Most important now: ' + lines[0].text.replace(/^1\.\s*/, '')),
      lines: lines,
    };
  }

  /* The one entry point of the brain. It never writes: it returns an
     answer and, when the sentence asked to change something, a proposal. */
  function ask(text, context) {
    context = context || {};
    var language = context.language === 'en' ? 'en' : 'ar';
    var now = asDate(context.now);
    var data = context.data && typeof context.data === 'object' ? context.data : { subjects: [], entries: [], homework: [], exams: [] };
    var tasks = Advisor.collectTasks(data, { now: now, language: language });
    var command = parseCommand(text, { now: now, language: language, subjects: data.subjects });
    var answer = { ok: true, intent: command.intent, command: command, headline: '', lines: [], warnings: [], proposal: null, forecast: null, grade: null };

    function ensure() {
      answer.proposal = { actions: [], summary: '' };
      return answer.proposal;
    }

    if (command.intent === 'unknown') {
      answer.ok = false;
      answer.headline = say(language, 'مفهمتش الطلب. جرّب واحدة من دول:', 'I did not understand. Try one of these:');
      answer.lines = [
        { text: 'ضيف امتحان فيزياء الخميس الساعة 5' },
        { text: 'ضيف واجب رياضيات بكرة' },
        { text: 'عندي حصة من 4 ل 6 يوم الأحد' },
        { text: 'ايه أهم حاجة دلوقتي؟ · وقتي فاضي امتى؟ · الأسبوع زحمة؟' },
        { text: 'جهزلي للامتحان · جبت 70 من 100 وزنها 40 وعايز 90' },
      ].map(function (item) {
        return item;
      });
      return answer;
    }

    if (command.intent === 'priority') {
      var pr = priorityAnswer(tasks, { now: now, language: language });
      answer.headline = pr.headline;
      answer.lines = pr.lines;
      return answer;
    }

    if (command.intent === 'plan-day') {
      var plan = Advisor.planDay(tasks, {
        now: now,
        language: language,
        day: Advisor.dayIndex(now),
        dayOffset: 0,
        capacityMinutes: context.capacityMinutes || Advisor.defaults.capacityMinutes,
      });
      var study = plan.blocks.filter(function (block) {
        return block.kind === 'study';
      });
      answer.headline = study.length
        ? say(language, 'خطة النهارده: ' + study.length + ' جلسة مذاكرة', "Today's plan: " + study.length + ' study block(s)')
        : say(language, 'مفيش جلسات مذاكرة تتحط النهارده.', 'No study block fits today.');
      answer.lines = study.slice(0, 6).map(function (block) {
        return { text: block.start + '–' + block.end + ' · ' + (block.label || block.title), reason: (block.reasons || []).map(function (r) { return r.text; }).join(' · ') };
      });
      return answer;
    }

    if (command.intent === 'free-time') {
      var key = command.date || ymd(now);
      var slots = freeSlots(tasks, {
        now: now,
        minutes: command.minutes || 60,
        day: command.dayIndex != null ? command.dayIndex : Advisor.dayIndex(now),
        date: key,
      });
      answer.headline = slots.length
        ? say(language, 'أوقاتك الفاضية (' + key + '):', 'Your free time (' + key + '):')
        : say(language, 'مفيش وقت فاضي بالمدة دي في اليوم ده.', 'There is no free slot that long on that day.');
      answer.lines = slots.slice(0, 5).map(function (slot) {
        return { text: describeSlot(slot), reason: say(language, slot.minutes + ' دقيقة', slot.minutes + ' minutes') };
      });
      return answer;
    }

    if (command.intent === 'forecast') {
      var forecast = forecastWeek(tasks, { now: now, language: language, capacityMinutes: context.capacityMinutes });
      answer.forecast = forecast;
      var heavy = forecast.days.filter(function (day) {
        return day.level === 'heavy' || day.level === 'overloaded';
      });
      answer.headline = heavy.length
        ? say(language, 'فيه ' + heavy.length + ' يوم محمّل الأسبوع ده.', heavy.length + ' heavy day(s) this week.')
        : say(language, 'حمل الأسبوع مظبوط.', 'The week is balanced.');
      answer.lines = forecast.moves.map(function (move) {
        return {
          text: say(language, 'ابدأ «' + move.title + '» يوم ' + move.toDate, 'Start "' + move.title + '" on ' + move.toDate),
          reason: move.reason,
        };
      });
      return answer;
    }

    if (command.intent === 'grade-target') {
      var g = command.grades;
      var calc = gradeNeeded({
        components: [{ score: g.score, max: g.max || 100, weight: g.weight != null ? g.weight : 100 }],
        target: g.target,
      });
      answer.grade = calc;
      if (calc.status === 'secured') {
        answer.headline = say(language, 'هدفك مضمون من اللي جبته.', 'Your target is already secured.');
      } else if (calc.status === 'impossible') {
        answer.headline = say(language, 'الهدف ده مش ممكن حسابيًا بالباقي.', 'That target is not reachable with what is left.');
      } else {
        answer.headline = say(
          language,
          'محتاج ' + calc.needed + '٪ في الباقي (وزنه ' + calc.remainingWeight + '٪).',
          'You need ' + calc.needed + '% on the rest (worth ' + calc.remainingWeight + '%).',
        );
      }
      answer.lines = [
        { text: say(language, 'اللي كسبته لحد دلوقتي: ' + calc.earned + ' من 100', 'Earned so far: ' + calc.earned + ' of 100'), reason: say(language, 'درجتك × وزنها', 'your mark × its weight') },
        { text: say(language, calc.status === 'hard' ? 'ده صعب لكن ممكن' : calc.status === 'reachable' ? 'ده ممكن' : '', calc.status === 'hard' ? 'Hard but possible' : calc.status === 'reachable' ? 'Reachable' : '') },
      ].filter(function (line) {
        return line.text;
      });
      return answer;
    }

    if (command.intent === 'prep') {
      var target = findTarget(tasks, command, now);
      if (!target) {
        answer.ok = false;
        answer.headline = say(language, 'مفيش امتحان أو واجب جاي أحضّر له.', 'There is no upcoming exam or homework to prepare for.');
        return answer;
      }
      var prep = prepChecklist(target, { now: now, language: language });
      answer.headline = say(
        language,
        'تحضير «' + target.title + '» — فاضل ' + prep.daysLeft + ' يوم، ' + prep.total + ' دقيقة شغل.',
        'Preparing "' + target.title + '": ' + prep.daysLeft + ' day(s) left, ' + prep.total + ' minutes of work.',
      );
      answer.lines = prep.steps.map(function (step) {
        return { text: step.date + ' · ' + step.title, reason: step.minutes + (language === 'en' ? ' min' : ' دقيقة') };
      });
      if (prep.status === 'tight') {
        answer.warnings.push(say(language, 'الوقت ضيق: اتحطت المراجعة السريعة بس.', 'Time is short: only the quick review was kept.'));
      }
      var plan2 = ensure();
      plan2.summary = say(language, 'أضيف ' + prep.steps.length + ' خطوة تحضير كواجبات بتواريخها', 'Add ' + prep.steps.length + ' preparation steps as dated homework');
      prep.steps.forEach(function (step) {
        if (sameRecord(data.homework, function (h) { return h && h.title === step.title && h.due === step.date; })) return;
        plan2.actions.push({
          type: 'add-homework',
          payload: { title: step.title, subjectId: target.subjectId || '', due: step.date, note: step.reason },
        });
      });
      if (!plan2.actions.length) answer.proposal = null;
      return answer;
    }

    /* The three "add" intents. */
    var proposal = ensure();
    if (command.missing.length) {
      answer.ok = false;
      answer.proposal = null;
      answer.headline =
        command.missing[0] === 'date'
          ? say(language, 'ناقص التاريخ. قول مثلًا «بكرة» أو «الخميس» أو «15/3».', 'The date is missing. Say "tomorrow", "Thursday" or "15/3".')
          : say(language, 'ناقص الوقت. قول مثلًا «الساعة 5» أو «من 4 ل 6».', 'The time is missing. Say "at 5" or "from 4 to 6".');
      return answer;
    }

    if (command.intent === 'add-exam') {
      var dup = sameRecord(data.exams, function (x) {
        return x && x.title === command.title && x.date === command.date;
      });
      answer.headline = say(language, 'أضيف الامتحان «' + command.title + '» يوم ' + command.date + (command.from ? ' الساعة ' + command.from : ''), 'Add the exam "' + command.title + '" on ' + command.date + (command.from ? ' at ' + command.from : ''));
      if (command.ambiguousTime && command.from) {
        answer.warnings.push(say(language, 'فهمت الساعة ' + command.from + ' — لو قصدك غير كده اكتب «صباحًا» أو «مساءً».', 'I read ' + command.from + ' — add "am" or "pm" if you meant another time.'));
      }
      if (dup) {
        answer.warnings.push(say(language, 'الامتحان ده موجود عندك بالفعل.', 'This exam is already in your list.'));
        answer.proposal = null;
        return answer;
      }
      proposal.actions.push({ type: 'add-exam', payload: { title: command.title, subjectId: command.subjectId, date: command.date, time: command.from } });
      var prep2 = prepChecklist({ id: 'new', type: 'exam', title: command.title, date: command.date, subjectId: command.subjectId, minutes: 60 }, { now: now, language: language });
      if (prep2.steps.length) {
        answer.lines = [{ text: say(language, 'بعد ما تتأكد أقدر أجهّز لك ' + prep2.steps.length + ' خطوة مراجعة (' + prep2.total + ' دقيقة).', 'After you confirm I can prepare ' + prep2.steps.length + ' review steps (' + prep2.total + ' minutes).') }];
      }
    } else if (command.intent === 'add-homework') {
      var dupHw = sameRecord(data.homework, function (h) {
        return h && h.title === command.title && h.due === command.date;
      });
      answer.headline = say(language, 'أضيف الواجب «' + command.title + '» لتاريخ ' + command.date, 'Add the homework "' + command.title + '" due ' + command.date);
      if (dupHw) {
        answer.warnings.push(say(language, 'الواجب ده موجود عندك بالفعل.', 'This homework is already in your list.'));
        answer.proposal = null;
        return answer;
      }
      proposal.actions.push({ type: 'add-homework', payload: { title: command.title, subjectId: command.subjectId, due: command.date } });
    } else {
      var slot = { day: command.dayIndex, date: command.date, from: command.from, to: command.to };
      var clashes = checkConflicts(tasks, slot);
      answer.headline = say(language, 'أضيف «' + command.title + '» ' + describeSlot(slot), 'Add "' + command.title + '" ' + describeSlot(slot));
      if (command.ambiguousTime) {
        answer.warnings.push(say(language, 'فهمت الساعة ' + command.from + ' — لو قصدك غير كده اكتب «صباحًا» أو «مساءً».', 'I read ' + command.from + ' — add "am" or "pm" if you meant another time.'));
      }
      answer.warnings.push(say(language, 'الجدول عندك أسبوعي، فالميعاد هيتكرر كل أسبوع في نفس اليوم.', 'Your schedule is weekly, so this repeats every week on the same day.'));
      if (clashes.length) {
        answer.warnings.push(say(language, 'بيتعارض مع «' + clashes[0].title + '».', 'It overlaps with "' + clashes[0].title + '".'));
        var alternatives = freeSlots(tasks, { now: now, minutes: command.minutes || 60, day: command.dayIndex, date: command.date });
        answer.lines = alternatives.slice(0, 3).map(function (alt) {
          return { text: say(language, 'بديل فاضي: ', 'Free instead: ') + describeSlot(alt), reason: say(language, alt.minutes + ' دقيقة', alt.minutes + ' minutes') };
        });
      }
      var dupEntry = sameRecord(data.entries, function (e) {
        return e && Number(e.day) === command.dayIndex && e.from === command.from && e.to === command.to && e.title === command.title;
      });
      if (dupEntry) {
        answer.warnings.push(say(language, 'الميعاد ده موجود بالفعل.', 'This appointment already exists.'));
        answer.proposal = null;
        return answer;
      }
      proposal.actions.push({ type: 'add-entry', payload: { title: command.title, subjectId: command.subjectId, from: command.from, to: command.to, day: command.dayIndex } });
    }
    proposal.summary = answer.headline;
    return answer;
  }

  /* ---- acting: only after the learner confirms -------------------------- */

  function execute(proposal, core) {
    var done = 0;
    if (!proposal || !Array.isArray(proposal.actions) || !core) return done;
    proposal.actions.forEach(function (action) {
      var ok = false;
      if (action.type === 'add-homework' && typeof core.addHomework === 'function') ok = core.addHomework(action.payload);
      else if (action.type === 'add-exam' && typeof core.addExam === 'function') ok = core.addExam(action.payload);
      else if (action.type === 'add-entry' && typeof core.addScheduleEntry === 'function') ok = core.addScheduleEntry(action.payload);
      if (ok) done += 1;
    });
    return done;
  }

  /* ---- the surface: one box in the settings ----------------------------- */

  function $(id) {
    return typeof document !== 'undefined' ? document.getElementById(id) : null;
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function currentLanguage() {
    var lang = typeof document !== 'undefined' ? document.documentElement.getAttribute('lang') : 'ar';
    return String(lang || 'ar').toLowerCase().indexOf('en') === 0 ? 'en' : 'ar';
  }

  function forecastMarkup(forecast) {
    return (
      '<div class="kk-brain-week" role="img">' +
      forecast.days
        .map(function (day) {
          var pct = Math.max(4, Math.min(100, Math.round(day.ratio * 100)));
          return (
            '<div class="kk-brain-day is-' + day.level + '"><i style="height:' + pct + '%"></i><span>' + esc(day.date.slice(5)) + '</span></div>'
          );
        })
        .join('') +
      '</div>'
    );
  }

  function renderAnswer(result, language) {
    var out = $('kkBrainOut');
    if (!out) return;
    var html = '<b class="kk-brain-head">' + esc(result.headline) + '</b>';
    if (result.forecast) html += forecastMarkup(result.forecast);
    if (result.lines.length) {
      html +=
        '<ul class="kk-brain-lines">' +
        result.lines
          .map(function (line) {
            return '<li>' + esc(line.text) + (line.reason ? '<small>' + esc(line.reason) + '</small>' : '') + '</li>';
          })
          .join('') +
        '</ul>';
    }
    if (result.warnings.length) {
      html += '<ul class="kk-brain-warn">' + result.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>';
    }
    if (result.proposal && result.proposal.actions.length) {
      html +=
        '<button class="primary" type="button" id="kkBrainConfirm">' +
        esc(say(language, 'نفّذ (' + result.proposal.actions.length + ')', 'Do it (' + result.proposal.actions.length + ')')) +
        '</button>';
    }
    out.innerHTML = html;
    var confirm = $('kkBrainConfirm');
    if (confirm) {
      var actionLabel = say(language, 'نفّذ (' + result.proposal.actions.length + ')', 'Do it (' + result.proposal.actions.length + ')');
      confirm.dataset.confirmed = 'no';
      confirm.addEventListener('click', function () {
        if (confirm.dataset.confirmed !== 'yes') {
          confirm.dataset.confirmed = 'yes';
          confirm.textContent = say(language, 'اضغط تاني للتأكيد', 'Press again to confirm');
          confirm.__brainConfirmTimer = window.setTimeout(function () {
            if (!confirm.isConnected || confirm.dataset.confirmed !== 'yes') return;
            confirm.dataset.confirmed = 'no';
            confirm.textContent = actionLabel;
          }, 12000);
          return;
        }
        if (confirm.__brainConfirmTimer) window.clearTimeout(confirm.__brainConfirmTimer);
        confirm.dataset.confirmed = 'no';
        var count = execute(result.proposal, window.KashKoolCore);
        out.innerHTML =
          '<b class="kk-brain-head">' +
          esc(count ? say(language, 'تم تنفيذ ' + count + ' عملية.', count + ' change(s) done.') : say(language, 'مفيش حاجة اتغيّرت.', 'Nothing changed.')) +
          '</b>';
        if (window.KashKoolAdvisor && window.KashKoolAdvisor.render) window.KashKoolAdvisor.render();
      });
    }
  }

  function submit() {
    var input = $('kkBrainInput');
    if (!input || !input.value.trim()) return null;
    var core = window.KashKoolCore;
    var language = currentLanguage();
    var data = core ? core.getData() : { subjects: [], entries: [], homework: [], exams: [] };
    var result = ask(input.value, { data: data, now: new Date(), language: language });
    renderAnswer(result, language);
    return result;
  }

  function bind() {
    var ask = $('kkBrainAsk');
    if (ask && !ask.__brainBound) {
      ask.__brainBound = true;
      ask.addEventListener('click', submit);
    }
    var input = $('kkBrainInput');
    if (input && !input.__brainBound) {
      input.__brainBound = true;
      input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') {
          event.preventDefault();
          submit();
        }
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }

  return {
    normalize: normalize,
    parseCommand: parseCommand,
    gradeNeeded: gradeNeeded,
    forecastWeek: forecastWeek,
    prepChecklist: prepChecklist,
    freeSlots: freeSlots,
    checkConflicts: checkConflicts,
    ask: ask,
    execute: execute,
    submit: submit,
  };
});
