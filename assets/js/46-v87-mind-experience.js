/* KashKool v87 — the intelligence cockpit.
 * Reads the same local records as the planner. No remote calls, no hidden writes.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KashKoolMindExperience = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var Engine = root && root.KashKoolCognitiveEngine;
  var Brain = root && root.KashKoolBrain;
  var hasDocument = typeof document !== 'undefined';

  function byId(id) {
    return hasDocument ? document.getElementById(id) : null;
  }

  function language() {
    return hasDocument && String(document.documentElement.lang || 'ar').toLowerCase().indexOf('en') === 0 ? 'en' : 'ar';
  }

  function say(lang, ar, en) {
    return lang === 'en' ? en : ar;
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function localPromises() {
    try {
      var account = localStorage.getItem('kashkool.active.account.v1') || 'default';
      var value = JSON.parse(localStorage.getItem('kashkool.mind.promises.v1.' + account) || '[]');
      return Array.isArray(value) ? value : [];
    } catch (error) {
      return [];
    }
  }

  function collectReport() {
    if (!Engine || !root || !root.KashKoolCore) return null;
    var core = root.KashKoolCore;
    var data = core.getData ? core.getData() : {};
    var sessions = root.KashKoolFocusIntel && root.KashKoolFocusIntel.loadSessions
      ? root.KashKoolFocusIntel.loadSessions()
      : [];
    var stats = core.getStudyStats ? core.getStudyStats() : [];
    var merged = Object.assign({}, data || {}, {
      sessions: Array.isArray(sessions) ? sessions : [],
      studyStats: Array.isArray(stats) ? stats : [],
      promises: localPromises()
    });
    return Engine.build(merged, { now: Date.now() });
  }

  function confidenceName(value, lang) {
    if (value >= 0.68) return say(lang, 'بيانات قوية', 'Strong signal');
    if (value >= 0.34) return say(lang, 'بيانات متوسطة', 'Growing signal');
    return say(lang, 'بيانات أولية', 'Early signal');
  }

  function scoreText(report, lang) {
    if (!report || !report.analytics) return '—';
    var analytics = report.analytics;
    var hasEnough = analytics.confidence >= 0.18 &&
      (analytics.focus.samples >= 2 || analytics.completion.total >= 2);
    return hasEnough && analytics.hasReadinessData ? String(Math.round(analytics.readiness)) : '—';
  }

  function trendDescription(analytics, lang) {
    var trend = analytics && analytics.focus && analytics.focus.trend;
    if (!trend || trend.samples < 3 || trend.strength < 0.18) {
      return say(lang, 'لسه محتاجين جلسات أكتر عشان نعرف الاتجاه بثقة.', 'More rated sessions are needed before calling a trend.');
    }
    if (trend.slope >= 0.45) return say(lang, 'متوسط تقييم التركيز بيتحسن في آخر الجلسات.', 'Focus ratings are trending upward across recent sessions.');
    if (trend.slope <= -0.45) return say(lang, 'تقييم التركيز أقل في الجلسات الأخيرة؛ جرّب جلسات أقصر وراحة مناسبة.', 'Recent focus ratings are lower; try shorter rounds and a suitable break.');
    return say(lang, 'تقييم التركيز مستقر نسبيًا في الجلسات المسجّلة.', 'Focus ratings are relatively steady across recorded sessions.');
  }

  function recommendationList(report, lang) {
    var a = report && report.analytics;
    if (!a) return [];
    var items = [];
    if (a.focus.samples < 3) {
      items.push({
        title: say(lang, 'ثبّت خط البداية', 'Build a useful baseline'),
        body: say(lang, 'قيّم تركيزك بعد 3 جلسات قادمة؛ التقييمات هتخلي التحليل أدق.', 'Rate your focus after the next three sessions so the trend has enough evidence.')
      });
    }
    if (a.pace.factor != null && a.pace.factor > 1.2 && a.pace.samples >= 3) {
      items.push({
        title: say(lang, 'وسّع هامش الوقت', 'Give tasks more room'),
        body: say(lang, 'جلساتك بتاخد حوالي ' + a.pace.factor + '× الوقت المخطط. زوّد تقدير المهام بدل ما تضغط الجدول.', 'Your sessions take about ' + a.pace.factor + '× the planned time. Increase task estimates instead of compressing the day.')
      });
    }
    if (a.consistency.activeDays7 <= 2 && a.consistency.sessions7 > 0) {
      items.push({
        title: say(lang, 'وزّع الجلسات', 'Spread sessions across the week'),
        body: say(lang, 'سجّلت مذاكرة في ' + a.consistency.activeDays7 + ' من آخر 7 أيام. جرّب جلسات قصيرة موزعة بدل يوم واحد مزدحم.', 'You studied on ' + a.consistency.activeDays7 + ' of the last seven days. Try shorter sessions spread across the week.')
      });
    }
    if (a.completion.total >= 3 && a.completion.rate != null && a.completion.rate < 55) {
      items.push({
        title: say(lang, 'قلّل حجم المهمة الأولى', 'Make the first task smaller'),
        body: say(lang, 'نسبة إكمال الواجبات ' + a.completion.rate + '٪. قسّم أول واجب لخطوات واضحة وقصيرة.', 'Homework completion is ' + a.completion.rate + '%. Break the next assignment into smaller, clear steps.')
      });
    }
    if (!items.length) {
      items.push({
        title: say(lang, 'حافظ على الإيقاع', 'Keep the rhythm'),
        body: say(lang, 'كمّل تسجيل جلساتك؛ العقل هيحدّث المؤشرات مع كل بيانات جديدة.', 'Keep recording sessions. The indicators update as new evidence arrives.')
      });
    }
    return items.slice(0, 3);
  }

  function renderSparkline(sessions, lang) {
    var values = (sessions || []).map(function (session) {
      var value = Number(session && session.score);
      return isFinite(value) && value >= 0 && value <= 100 ? value : null;
    }).filter(function (value) { return value != null; }).slice(-12);
    if (!values.length) {
      return '<div class="kkMind-intel__empty">' +
        esc(say(lang, 'مفيش تقييمات تركيز مسجلة لسه.', 'No focus ratings have been recorded yet.')) +
        '</div>';
    }
    return '<div class="kkMind-intel__spark" role="img" aria-label="' +
      esc(say(lang, 'تقييمات آخر جلسات التركيز', 'Focus ratings from recent sessions')) + '">' +
      values.map(function (value) {
        return '<span style="--bar-height:' + Math.max(5, Math.round(value)) + '%" title="' +
          esc(value + '/100') + '"></span>';
      }).join('') + '</div>';
  }

  function renderSubjects(report, lang) {
    var rows = report && report.snapshot && report.snapshot.bySubject
      ? report.snapshot.bySubject.slice()
      : [];
    rows.sort(function (a, b) {
      return (b.homework + b.exams * 2) - (a.homework + a.exams * 2) ||
        b.sessions - a.sessions ||
        String(a.name).localeCompare(String(b.name));
    });
    rows = rows.filter(function (row) {
      return row.homework || row.exams || row.sessions || row.actualMinutes;
    }).slice(0, 4);
    if (!rows.length) {
      return '<div class="kkMind-intel__empty">' +
        esc(say(lang, 'اربط جلساتك وواجباتك بالمواد عشان تظهر المقارنة هنا.', 'Link sessions and homework to subjects to build this comparison.')) +
        '</div>';
    }
    return rows.map(function (row) {
      var name = row.name || say(lang, 'مادة غير مسماة', 'Unlabelled subject');
      var minutes = Math.round(row.actualMinutes || 0);
      return '<div class="kkMind-intel__subject">' +
        '<b>' + esc(name) + '</b>' +
        '<span>' + esc(row.homework + ' ' + say(lang, 'واجب مفتوح', 'open homework')) + '</span>' +
        '<span>' + esc(row.exams + ' ' + say(lang, 'امتحان', 'exams')) + '</span>' +
        '<span>' + esc(row.sessions + ' ' + say(lang, 'جلسة', 'sessions')) + '</span>' +
        '<small>' + esc(minutes + ' ' + say(lang, 'دقيقة مذاكرة', 'study minutes')) + '</small>' +
      '</div>';
    }).join('');
  }

  function render(report) {
    var card = byId('kkMindIntel');
    if (!card) return;
    var lang = language();
    var result = report || collectReport();
    if (!result || !result.analytics) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    var analytics = result.analytics;
    var snapshot = result.snapshot;
    var score = scoreText(result, lang);
    var scoreValue = byId('kkMindIntelScore');
    var ring = byId('kkMindIntelRing');
    var confidence = byId('kkMindIntelConfidence');
    var status = byId('kkMindIntelStatus');
    var note = byId('kkMindIntelNote');
    if (scoreValue) scoreValue.textContent = score;
    if (ring) {
      ring.style.setProperty('--kk-intel-score', score === '—' ? '0' : score);
      ring.setAttribute('aria-label', say(lang, 'مؤشر إيقاع المذاكرة: ', 'Study rhythm index: ') + score);
    }
    if (confidence) confidence.textContent = confidenceName(analytics.confidence, lang);
    if (status) {
      status.textContent = score === '—'
        ? say(lang, 'نجمع الإشارات الأولى', 'Gathering the first signals')
        : say(lang, 'مؤشر إرشادي وليس درجة دراسية', 'A guidance signal, not a school grade');
    }
    if (note) {
      var freshness = snapshot.freshness && snapshot.freshness.days;
      note.textContent = freshness == null
        ? say(lang, 'ابدأ بتسجيل جلسة تركيز؛ لن نخمن نمطًا من غير بيانات.', 'Record a focus session first. The app will not invent a pattern without evidence.')
        : freshness < 1
          ? say(lang, 'آخر نشاط مسجل كان اليوم.', 'Your latest recorded activity was today.')
          : say(lang, 'آخر نشاط مسجل منذ ' + Math.round(freshness) + ' يوم.', 'Your latest recorded activity was ' + Math.round(freshness) + ' day(s) ago.');
    }

    function set(id, value) {
      var host = byId(id);
      if (host) host.textContent = value;
    }
    set('kkMindIntelFocus', analytics.focus.robustAverage == null ? '—' : Math.round(analytics.focus.robustAverage) + '/100');
    set('kkMindIntelPace', analytics.pace.factor == null ? '—' : analytics.pace.factor.toFixed(2) + '×');
    set('kkMindIntelConsistency', analytics.consistency.activeDays7 + '/7');
    set('kkMindIntelCompletion', analytics.completion.rate == null ? '—' : Math.round(analytics.completion.rate) + '%');
    set('kkMindIntelSessions', String(snapshot.sources.sessions));
    set('kkMindIntelMinutes', String(Math.round(snapshot.totals.studyMinutes)) + ' ' + say(lang, 'د', 'min'));
    set('kkMindIntelTrend', trendDescription(analytics, lang));

    var spark = byId('kkMindIntelSpark');
    if (spark) spark.innerHTML = renderSparkline(snapshot.raw.sessions, lang);
    var subjects = byId('kkMindIntelSubjects');
    if (subjects) subjects.innerHTML = renderSubjects(result, lang);
    var actions = byId('kkMindIntelActions');
    if (actions) {
      actions.innerHTML = recommendationList(result, lang).map(function (item) {
        return '<article class="kkMind-intel__action"><b>' + esc(item.title) +
          '</b><span>' + esc(item.body) + '</span></article>';
      }).join('');
    }
  }

  function makeQuestionReport(question, report, lang) {
    var analytics = report.analytics;
    var q = Brain && Brain.normalize ? Brain.normalize(question) : String(question || '').toLowerCase();
    function result(title, body, reasons, data) {
      return {
        title: title,
        body: body,
        reasons: reasons || [],
        data: data || [],
        confidence: analytics.confidence
      };
    }
    var focus = analytics.focus;
    var trend = focus.trend;

    if (/(تحسن|بتحسن|تطور|مستوايا|ادائي|progress|improv|trend)/.test(q)) {
      if (focus.samples < 3 || trend.strength < 0.18) {
        return result(
          say(lang, 'لسه بدري نحكم على الاتجاه', 'Not enough evidence for a trend yet'),
          say(lang, 'سجّل 3 تقييمات تركيز أو أكتر. الاتجاه الحالي هيكون تقدير ضعيف قبل كده.', 'Record at least three focus ratings. Before that, any trend estimate would be weak.'),
          [say(lang, 'نحتاج جلسات بتقييم تركيز مسجل', 'Requires sessions with a recorded focus rating')],
          [{ label: say(lang, 'تقييمات', 'Ratings'), value: String(focus.samples) }]
        );
      }
      var movement = trend.slope >= 0.45
        ? say(lang, 'في اتجاه تحسّن', 'Trending upward')
        : trend.slope <= -0.45
          ? say(lang, 'في اتجاه انخفاض', 'Trending downward')
          : say(lang, 'مستقر نسبيًا', 'Relatively steady');
      return result(
        movement,
        say(lang,
          'متوسط التركيز المقاوم للقيم الشاذة ' + Math.round(focus.robustAverage) + '/100. الاتجاه مبني على ' + focus.samples + ' تقييمات، وقوة ملاءمته ' + Math.round(trend.strength * 100) + '٪.',
          'Your robust average focus is ' + Math.round(focus.robustAverage) + '/100. The direction uses ' + focus.samples + ' ratings, with a fit strength of ' + Math.round(trend.strength * 100) + '%.'),
        [say(lang, 'الاتجاه يصف التقييمات المسجلة ولا يضمن نتيجة امتحان', 'This describes recorded focus ratings, not an exam outcome')],
        [{ label: say(lang, 'متوسط التركيز', 'Average focus'), value: Math.round(focus.robustAverage) + '/100' }]
      );
    }

    if (/(انتظام|منتظم|مواظب|استمر|consistent|consistency|regular|روتين)/.test(q)) {
      var days = analytics.consistency.activeDays7;
      return result(
        say(lang, 'انتظام المذاكرة خلال آخر أسبوع', 'Your study consistency over the last week'),
        say(lang,
          'سجّلت جلسات في ' + days + ' من آخر 7 أيام، بإجمالي ' + analytics.consistency.sessions7 + ' جلسة. حاول توزيع الجلسات على أيام أكتر من غير ما تزود الضغط.',
          'You recorded sessions on ' + days + ' of the last seven days, with ' + analytics.consistency.sessions7 + ' sessions total. Spread sessions across more days without increasing pressure.'),
        [say(lang, 'القياس من الجلسات المؤرخة داخل التطبيق', 'Measured from dated sessions recorded in KashKool')],
        [{ label: say(lang, 'أيام نشطة', 'Active days'), value: days + '/7' }]
      );
    }

    if (/(تركيز|focus|انتباه)/.test(q)) {
      if (focus.samples < 1) {
        return result(
          say(lang, 'مفيش تقييمات تركيز كفاية', 'No focus ratings yet'),
          say(lang, 'بعد كل جلسة سجّل تقييم تركيزك؛ بعدها هنعرض المتوسط والاتجاه.', 'Rate your focus after a session. Then the average and trend will appear here.'),
          [],
          []
        );
      }
      return result(
        say(lang, 'متوسط تركيزك المسجل', 'Your recorded focus average'),
        say(lang,
          'المتوسط المقاوم للقيم الشاذة ' + Math.round(focus.robustAverage) + '/100 من ' + focus.samples + ' تقييم. الرقم وصف لبياناتك المسجلة وليس حكمًا على قدراتك.',
          'Your outlier-resistant average is ' + Math.round(focus.robustAverage) + '/100 across ' + focus.samples + ' ratings. It describes your recorded data, not your ability.'),
        [say(lang, 'استخدم التقييم بنفس الطريقة بعد كل جلسة', 'Use the same rating scale after each session')],
        [{ label: say(lang, 'التباين', 'Variation'), value: String(focus.variance) }]
      );
    }

    if (/(سرعت|بسرع|وقت.*جلس|pace|how long|taking me|وقت المذاكر)/.test(q)) {
      if (analytics.pace.samples < 2 || analytics.pace.factor == null) {
        return result(
          say(lang, 'لسه مفيش قياس كافي للوقت', 'Not enough timing data yet'),
          say(lang, 'سجّل الوقت المخطط والفعلي في جلستين على الأقل عشان نقدّر زمنك المعتاد.', 'Record planned and actual duration for at least two sessions to estimate your typical pace.'),
          [],
          [{ label: say(lang, 'عينات الوقت', 'Timing samples'), value: String(analytics.pace.samples) }]
        );
      }
      return result(
        say(lang, 'إيقاع وقتك', 'Your study pace'),
        say(lang,
          'الجلسات بتاخد في المعتاد ' + analytics.pace.factor.toFixed(2) + '× الوقت المخطط. لو الرقم أعلى من 1، سيب هامش وقت إضافي في الجدول.',
          'Your sessions typically take ' + analytics.pace.factor.toFixed(2) + '× the planned time. When it is above 1, leave more room in your schedule.'),
        [say(lang, 'مبني على وسيط نسب الوقت الفعلي إلى المخطط', 'Based on the median actual-to-planned time ratio')],
        [{ label: say(lang, 'عينات', 'Samples'), value: String(analytics.pace.samples) }]
      );
    }

    if (/(واجب|اكمال|انجاز|homework|completion|completed)/.test(q)) {
      if (analytics.completion.total < 1) {
        return result(
          say(lang, 'لسه مفيش واجبات مسجلة', 'No homework records yet'),
          say(lang, 'أضف واجباتك وحدّث حالتها؛ ساعتها هنعرف نسبة الإكمال.', 'Add homework and mark it complete as you go. Then the completion rate can be calculated.'),
          [],
          []
        );
      }
      return result(
        say(lang, 'نسبة إكمال الواجبات', 'Homework completion'),
        say(lang,
          'أنجزت ' + analytics.completion.done + ' من ' + analytics.completion.total + ' واجب مسجل (' + Math.round(analytics.completion.rate) + '٪).',
          'You completed ' + analytics.completion.done + ' of ' + analytics.completion.total + ' recorded homework items (' + Math.round(analytics.completion.rate) + '%).'),
        [say(lang, 'النسبة تتغير لما تحدّث حالة الواجب', 'The rate changes when homework status is updated')],
        [{ label: say(lang, 'متبقي', 'Open'), value: String(analytics.completion.open) }]
      );
    }

    if (/(هدف|تحقيق|التزام|goal|target)/.test(q)) {
      if (analytics.goals.answered < 3) {
        return result(
          say(lang, 'نحتاج محاولات أكتر لتقدير الهدف', 'More goal results are needed'),
          say(lang, 'سجّل نتيجة تحقيق الهدف بعد عدة جلسات. أي احتمال قبل وجود بيانات كفاية هيكون ضعيف.', 'Record whether you hit your session goal over several rounds. A probability estimate before that would be weak.'),
          [],
          [{ label: say(lang, 'نتائج مسجلة', 'Recorded outcomes'), value: String(analytics.goals.answered) }]
        );
      }
      return result(
        say(lang, 'مؤشر تحقيق أهداف الجلسات', 'Session goal signal'),
        say(lang,
          'حققت الهدف في ' + analytics.goals.hit + ' من ' + analytics.goals.answered + ' محاولة. الاحتمال التقديري لتجاوز عتبة 60٪ هو ' + Math.round(analytics.goals.probability * 100) + '٪.',
          'You hit the goal in ' + analytics.goals.hit + ' of ' + analytics.goals.answered + ' attempts. The estimated probability of exceeding a 60% success rate is ' + Math.round(analytics.goals.probability * 100) + '%.'),
        [say(lang, 'تقدير إحصائي تقريبي وليس ضمانًا', 'A statistical estimate, not a guarantee')],
        [{ label: say(lang, 'معدل التحقيق', 'Hit rate'), value: analytics.goals.hitRate + '%' }]
      );
    }

    return null;
  }

  function confidenceLabel(report, lang) {
    var value = report && report.analytics ? report.analytics.confidence : 0;
    if (value >= 0.68) return say(lang, 'ثقة أعلى', 'Higher confidence');
    if (value >= 0.34) return say(lang, 'ثقة متوسطة', 'Medium confidence');
    return say(lang, 'بيانات أولية', 'Early data');
  }

  function renderQuestionAnswer(item, lang) {
    var host = byId('kkMindCognitiveAnswers');
    if (!host) return;
    var chips = (item.data || []).map(function (row) {
      return '<span class="kkMind-intel__answerChip"><small>' + esc(row.label) +
        '</small><b>' + esc(row.value) + '</b></span>';
    }).join('');
    host.innerHTML =
      '<article class="kkMind-intel__answer">' +
        '<div class="kkMind-intel__answerTop"><b>' + esc(item.title) +
          '</b><span class="kkMind-conf" data-level="' +
          (item.confidence >= 0.68 ? 'high' : item.confidence >= 0.34 ? 'medium' : 'low') +
          '">' + esc(confidenceLabel({ analytics: { confidence: item.confidence } }, lang)) + '</span></div>' +
        '<p>' + esc(item.body) + '</p>' +
        (chips ? '<div class="kkMind-intel__answerChips">' + chips + '</div>' : '') +
        ((item.reasons || []).length ? '<small>' + esc(item.reasons.join(' · ')) + '</small>' : '') +
      '</article>';
  }

  function answerQuestion(question) {
    var card = byId('kkMindIntel');
    if (!card || card.hidden || !question || !String(question).trim()) return false;
    var report = collectReport();
    if (!report) return false;
    var lang = language();
    var answer = makeQuestionReport(question, report, lang);
    if (!answer) return false;
    renderQuestionAnswer(answer, lang);
    return true;
  }

  function bindQuestionBox() {
    if (!hasDocument || document.__kkMindIntelBound) return;
    document.__kkMindIntelBound = true;

    /* Capture only the extra analytics questions. Existing planner and
       command questions continue through the original Mind handlers. */
    document.addEventListener('click', function (event) {
      var button = event.target && event.target.closest
        ? event.target.closest('[data-mind-question], #kkMindAskBtn')
        : null;
      if (!button) return;
      var input = byId('kkMindAskInput');
      var lang = language();
      var question = (lang === 'en' ? button.getAttribute('data-en') : button.getAttribute('data-ar')) ||
        button.getAttribute('data-mind-question') || (input ? input.value : '');
      if (!question || !answerQuestion(question)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (input && button.id === 'kkMindAskBtn') input.value = '';
    }, true);

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' || !event.target || event.target.id !== 'kkMindAskInput') return;
      if (!answerQuestion(event.target.value)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      event.target.value = '';
    }, true);
  }

  function init() {
    if (!hasDocument) return;
    bindQuestionBox();
    function syncPlaceholders() {
      var lang = language();
      ['kkMindAskInput', 'kkBrainInput'].forEach(function (id) {
        var input = byId(id);
        if (!input) return;
        var value = input.getAttribute(lang === 'en' ? 'data-en-placeholder' : 'data-ar-placeholder');
        if (value) input.placeholder = value;
      });
    }
    syncPlaceholders();
    render(collectReport());

    var view = byId('view-mind');
    if (view && typeof MutationObserver === 'function') {
      new MutationObserver(function () {
        if (!view.hidden) render(collectReport());
      }).observe(view, { attributes: true, attributeFilter: ['hidden'] });
    }
    var refresh = byId('kkMindRefresh');
    if (refresh) refresh.addEventListener('click', function () { render(collectReport()); });
    document.addEventListener('kashkool:data-changed', function () { render(collectReport()); });
    document.addEventListener('kashkool:focus-session', function () { render(collectReport()); });
    document.addEventListener('kashkool:lang', function () { syncPlaceholders(); render(collectReport()); });
    if (typeof MutationObserver === 'function') {
      new MutationObserver(function () { syncPlaceholders(); render(collectReport()); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    }
  }

  if (hasDocument) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  return {
    collectReport: collectReport,
    makeQuestionReport: makeQuestionReport,
    render: render,
    answerQuestion: answerQuestion
  };
});
