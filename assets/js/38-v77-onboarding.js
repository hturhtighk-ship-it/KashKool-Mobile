/* ================================================================
   KASHKOOL v77 — THE FIRST WALK

   A short, guided walk through the application for somebody who has
   just opened it.

   WHAT IT DOES
     · a welcome that says what KashKool is for
     · seven steps, each one pointing at the real thing in the
       application and saying what it is good for
     · the person can try the thing while the walk waits
     · it can be stopped at any point and it will not come back
     · it can be asked for again from the settings
     · it speaks the language the application is speaking, and
       writes itself from the right in Arabic

   NOTHING IS LOST
   The walk never changes the application. It lights things up, it
   moves the person to the right page, and it gets out of the way.
   ================================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  var body = document.body;
  if (!root || !body) return;

  var LS_KEY = 'kashkool.onboarding.v1';

  function accountId() {
    try {
      if (window.KashKoolCore && window.KashKoolCore.getAccountId) {
        return String(window.KashKoolCore.getAccountId());
      }
    } catch (e) {}
    return 'default';
  }
  function storeKey() {
    return LS_KEY + '.' + accountId();
  }
  function readState() {
    try {
      var x = JSON.parse(localStorage.getItem(storeKey()) || 'null');
      return x && typeof x === 'object' ? x : {};
    } catch (e) {
      return {};
    }
  }
  function writeState(patch) {
    var s = readState();
    for (var k in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, k)) s[k] = patch[k];
    }
    try {
      localStorage.setItem(storeKey(), JSON.stringify(s));
    } catch (e) {}
  }

  function isEnglish() {
    return (root.getAttribute('lang') || 'ar').toLowerCase().indexOf('en') === 0;
  }
  function t(obj) {
    return isEnglish() ? obj.en : obj.ar;
  }

  /* ------------------------------------------------------------------
     The words
     ------------------------------------------------------------------ */
  var WORDS = {
    welcomeTitle: {
      ar: 'أهلًا بك في الكشكول',
      en: 'Welcome to KashKool',
    },
    welcomeLead: {
      ar: 'الكشكول مساحة واحدة تجمع كل ما تحتاجه في مذاكرتك: جدولك، وواجباتك، ومؤقّتك، وتقدّمك — مع ثيمات تجعل كل جلسة مذاكرة عالمًا مختلفًا.',
      en: 'KashKool is one place for everything you need while studying: your schedule, your homework, your timer and your progress — with themes that turn every session into a different world.',
    },
    welcomeItems: [
      {
        ar: 'تنظّم يومك: الدروس والواجبات والامتحانات في مكان واحد.',
        en: 'Organise your day: lessons, homework and exams in one place.',
      },
      {
        ar: 'تركّز في الوقت: مؤقّت بجولات واستراحات، ووضع تركيز يبعد المشتتات.',
        en: 'Focus in time: a timer with rounds and breaks, and a focus mode that pushes distractions away.',
      },
      {
        ar: 'ترى تقدّمك: ساعات المذاكرة والأهداف والبطاقات التعليمية.',
        en: 'See your progress: study hours, goals and revision cards.',
      },
    ],
    start: { ar: 'ابدأ الجولة', en: 'Start the tour' },
    skip: { ar: 'تخطّي', en: 'Skip' },
    next: { ar: 'التالي', en: 'Next' },
    back: { ar: 'السابق', en: 'Back' },
    end: { ar: 'ابدأ من الآن', en: 'Start now' },
    finish: { ar: 'إنهاء', en: 'Finish' },
    tryIt: { ar: 'جرّبها الآن', en: 'Try it now' },
    tryHint: {
      ar: 'اضغط على الجزء المضيء بنفسك، والجولة تنتظر حتى تكمل.',
      en: 'Press the lit part yourself — the walk will wait.',
    },
    step: { ar: 'خطوة', en: 'Step' },
    of: { ar: 'من', en: 'of' },
    replayTitle: { ar: 'إعادة الجولة التعليمية', en: 'Replay the guided tour' },
    replayDesc: {
      ar: 'تعيد الجولة خطوة بخطوة عبر أقسام الكشكول، ويمكنك تخطّيها في أي وقت.',
      en: 'Walk through the sections of KashKool one by one. You can skip it at any point.',
    },
    replayBtn: { ar: 'إعادة الجولة التعليمية', en: 'Replay the guided tour' },
  };

  /* ------------------------------------------------------------------
     The walk itself
     Each step names a page to stand on and a thing to point at.
     `try` means the person may touch the thing while the walk waits.
     ------------------------------------------------------------------ */
  var STEPS = [
    {
      view: 'dashboard',
      target: '#dashPriorityCard',
      title: { ar: 'لوحة التحكم', en: 'The dashboard' },
      body: {
        ar: 'هذه نافذتك على يومك: ماذا يجب أن تفعل الآن، ما الموعد القادم، وأين توقفت آخر مرة. ابدأ من هنا كل صباح.',
        en: 'This is your window on the day: what needs doing now, what is coming next, and where you left off last time. Start here every morning.',
      },
    },
    {
      view: 'studyplan',
      target: '#studyPlanIntro',
      title: { ar: 'أنظمة المذاكرة', en: 'Study systems' },
      body: {
        ar: 'أنظمة المذاكرة هي خطتك في خطوات: تشرح، تجرّب، تختبر نفسك، تراجع. أنشئ نظامك الخاص أو استخدم أحد الجاهزة، ثم اتبع خطواته جلسة بعد جلسة.',
        en: 'A study system is your plan written as steps: learn it, try it, test yourself, review. Build your own or take one that is ready, then follow its steps session after session.',
      },
    },
    {
      view: 'pomo',
      target: '#pomoRing',
      title: { ar: 'المؤقّت', en: 'The timer' },
      body: {
        ar: 'المؤقّت يوزّع وقتك: جلسة مذاكرة، استراحة قصيرة، جولة طويلة. اختر المادة قبل أن تبدأ، وكل دقيقة تُحسب في تقدّمك.',
        en: 'The timer divides your time: a study session, a short break, a long round. Pick the subject before you start, and every minute counts towards your progress.',
      },
      try: true,
      tryTarget: '#pomoToggle',
    },
    {
      view: 'pomo',
      target: '#pomoFocusBtn',
      title: { ar: 'وضع التركيز', en: 'Focus mode' },
      body: {
        ar: 'حين تجهز للمذاكرة، ادخل وضع التركيز: يقفل التنقّل ويبقيك على المؤقّت والخطوة الحالية، فلا يقطعك شيء.',
        en: 'When you are ready to study, enter focus mode: it locks the navigation and keeps you on the timer and the current step, so nothing interrupts you.',
      },
      try: true,
    },
    {
      view: 'stats',
      target: '.progressHero',
      title: { ar: 'التقدّم', en: 'Your progress' },
      body: {
        ar: 'هنا ترى ما تراكم فعلًا: ساعات المذاكرة، الأيام المتتالية، أهدافك والبطاقات التعليمية — كلها مؤشرات على أنك تتقدّم حقًا.',
        en: 'Here is what has actually accumulated: study hours, the days in a row, your goals and your revision cards — every sign that you are really moving.',
      },
    },
    {
      view: 'store',
      target: '.storeGrid .storeCard',
      title: { ar: 'متجر الثيمات', en: 'The themes shop' },
      body: {
        ar: 'كل ثيم عالم كامل بألوانه وحركاته وأسلوبه. اكسب رصيدًا من ساعات مذاكرتك، وافتح عوالم جديدة كلما استحقت.',
        en: 'Every theme is a whole world with its own colours, motions and manners. Earn credit from your study hours and open new worlds as you deserve them.',
      },
      try: true,
    },
    {
      view: 'settings',
      target: '#settingsHeading',
      title: { ar: 'الإعدادات', en: 'The settings' },
      body: {
        ar: 'كل شيء عن الكشكول يمكن تغييره هنا: المظهر، اللغة، حجم الخط، المؤقّت، الإشعارات، والنسخ الاحتياطي. وحين تنتهي من الجولة، ستجد زرًا لإعادة تشغيلها.',
        en: 'Everything about KashKool can be changed here: the look, the language, the text size, the timer, the notifications and the backups. And when this walk is over, you will find a button here to start it again.',
      },
    },
  ];

  /* ------------------------------------------------------------------
     The stage
     ------------------------------------------------------------------ */
  var stage = null;
  var scrim = null;
  var ring = null;
  var pin = null;
  var card = null;
  var welcome = null;
  var index = 0;
  var active = false;
  var showingWelcome = false;
  var rafId = 0;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function buildStage() {
    if (stage) return stage;
    stage = el('div', 'kk-tour');
    stage.id = 'kkTour';
    stage.setAttribute('role', 'dialog');
    stage.setAttribute('aria-modal', 'true');
    stage.hidden = true;

    scrim = el('div', 'kk-tour__scrim');
    ring = el('div', 'kk-tour__ring');
    pin = el('div', 'kk-tour__pin');
    pin.appendChild(el('span', null, '✦'));
    card = el('div', 'kk-tour__card');
    card.setAttribute('role', 'document');

    stage.appendChild(scrim);
    stage.appendChild(ring);
    stage.appendChild(pin);
    stage.appendChild(card);
    body.appendChild(stage);
    return stage;
  }

  /* ------------------------------------------------------------------
     The welcome
     ------------------------------------------------------------------ */
  function buildWelcome() {
    if (welcome) return welcome;
    welcome = el('div', 'kk-tour__welcome');
    var inner = el('div', 'kk-tour__welcomeInner');

    var mark = el('div', 'kk-tour__mark', 'ك');
    var title = el('h2', 'kk-tour__welcomeTitle', t(WORDS.welcomeTitle));
    var lead = el('p', 'kk-tour__welcomeLead', t(WORDS.welcomeLead));

    var list = el('ul', 'kk-tour__list');
    var icons = ['◷', '✦', '◔'];
    for (var i = 0; i < WORDS.welcomeItems.length; i++) {
      var li = el('li');
      li.appendChild(el('span', null, icons[i % icons.length]));
      li.appendChild(el('div', null, t(WORDS.welcomeItems[i])));
      list.appendChild(li);
    }

    var foot = el('div', 'kk-tour__welcomeFoot');
    var skip = el('button', 'kk-tour__btn kk-tour__btn--ghost', t(WORDS.skip));
    skip.type = 'button';
    skip.addEventListener('click', function () {
      finish();
    });
    var go = el('button', 'kk-tour__btn kk-tour__btn--primary', t(WORDS.start));
    go.type = 'button';
    go.addEventListener('click', function () {
      showingWelcome = false;
      welcome.classList.remove('is-in');
      setTimeout(function () {
        if (welcome && welcome.parentNode) welcome.parentNode.removeChild(welcome);
        welcome = null;
        index = 0;
        showStep();
      }, 260);
    });
    foot.appendChild(skip);
    foot.appendChild(go);

    inner.appendChild(mark);
    inner.appendChild(title);
    inner.appendChild(lead);
    inner.appendChild(list);
    inner.appendChild(foot);
    welcome.appendChild(inner);
    stage.appendChild(welcome);
    return welcome;
  }

  /* ------------------------------------------------------------------
     The card
     ------------------------------------------------------------------ */
  function showStep() {
    if (!active) return;
    var step = STEPS[index];
    if (!step) {
      finish();
      return;
    }

    /* Move to the page the step is about. */
    if (step.view) {
      try {
        if (window.KashKoolCore && window.KashKoolCore.goTo) {
          window.KashKoolCore.goTo(step.view);
        }
      } catch (e) {}
    }

    card.innerHTML = '';
    var head = el('div', 'kk-tour__step');
    head.appendChild(el('b', null, t(WORDS.step) + ' ' + (index + 1)));
    head.appendChild(el('span', null, t(WORDS.of) + ' ' + STEPS.length));
    card.appendChild(head);
    card.appendChild(el('h3', 'kk-tour__title', t(step.title)));
    card.appendChild(el('p', 'kk-tour__body', t(step.body)));

    if (step.try) {
      var tryBox = el('div', 'kk-tour__try');
      tryBox.appendChild(el('i', 'kk-tour__tryDot'));
      var tryText = el('span');
      tryText.appendChild(el('b', null, t(WORDS.tryIt) + ' — '));
      tryText.appendChild(document.createTextNode(t(WORDS.tryHint)));
      tryBox.appendChild(tryText);
      card.appendChild(tryBox);
    }

    var foot = el('div', 'kk-tour__foot');
    var dots = el('div', 'kk-tour__dots');
    for (var i = 0; i < STEPS.length; i++) {
      var dot = el('i');
      if (i === index) dot.className = 'on';
      dots.appendChild(dot);
    }
    foot.appendChild(dots);

    var skipBtn = el('button', 'kk-tour__btn kk-tour__btn--quiet', t(WORDS.skip));
    skipBtn.type = 'button';
    skipBtn.addEventListener('click', function () {
      finish();
    });
    foot.appendChild(skipBtn);

    if (index > 0) {
      var back = el('button', 'kk-tour__btn kk-tour__btn--ghost', t(WORDS.back));
      back.type = 'button';
      back.addEventListener('click', function () {
        index--;
        showStep();
      });
      foot.appendChild(back);
    }

    var next = el(
      'button',
      'kk-tour__btn kk-tour__btn--primary',
      index === STEPS.length - 1 ? t(WORDS.finish) : t(WORDS.next),
    );
    next.type = 'button';
    next.addEventListener('click', function () {
      if (index >= STEPS.length - 1) {
        finish();
      } else {
        index++;
        showStep();
      }
    });
    foot.appendChild(next);
    card.appendChild(foot);

    place(true);
    card.classList.remove('is-in');
    requestAnimationFrame(function () {
      card.classList.add('is-in');
    });
    writeState({ step: index });
  }

  /* ------------------------------------------------------------------
     Finding the thing being talked about
     ------------------------------------------------------------------ */
  function findTarget(step) {
    var node = null;
    if (step.target) {
      try {
        node = document.querySelector(step.target);
      } catch (e) {
        node = null;
      }
    }
    /* A thing that is not on the screen cannot be pointed at. Some
       parts of the application are hidden in certain states, so the
       page itself is used instead when that happens. */
    if (node) {
      var r = node.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return node;
    }
    var view = document.getElementById('view-' + (step.view || 'dashboard'));
    if (view) {
      var vr = view.getBoundingClientRect();
      if (vr.width > 0 && vr.height > 0) return view;
    }
    return node || document.querySelector('main');
  }

  function place(mayScroll) {
    var step = STEPS[index];
    if (!step) return;
    var node = findTarget(step);
    if (!node) return;

    /* Bring it into sight before measuring it — but only when the
       step changes, so the page is never fought with every frame. */
    if (mayScroll && node.scrollIntoView) {
      try {
        node.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      } catch (e) {
        try {
          node.scrollIntoView();
        } catch (e2) {}
      }
    }

    var r = node.getBoundingClientRect();
    var pad = 8;
    var top = Math.max(4, r.top - pad);
    var left = Math.max(4, r.left - pad);
    var width = Math.min(window.innerWidth - 8, r.width + pad * 2);
    var height = Math.min(window.innerHeight - 8, r.height + pad * 2);

    scrim.style.top = top + 'px';
    scrim.style.left = left + 'px';
    scrim.style.width = width + 'px';
    scrim.style.height = height + 'px';
    if (mayScroll) scrim.style.borderRadius = getComputedStyle(node).borderRadius || '14px';

    ring.style.top = top + 'px';
    ring.style.left = left + 'px';
    ring.style.width = width + 'px';
    ring.style.height = height + 'px';

    pin.style.top = top + 'px';
    pin.style.left = left + 'px';

    placeCard(r);
  }

  function placeCard(r) {
    if (window.innerWidth <= 760) {
      card.style.left = '';
      card.style.top = '';
      return;
    }
    var cw = card.offsetWidth || 370;
    var ch = card.offsetHeight || 220;
    var gap = 16;
    var margin = 14;
    var vw = window.innerWidth;
    var vh = window.innerHeight;

    /* Beside the thing, on the side that has room for the card. */
    var spaceRight = vw - (r.left + r.width);
    var spaceLeft = r.left;
    var left;
    if (spaceRight >= cw + gap + margin) {
      left = r.right + gap;
    } else if (spaceLeft >= cw + gap + margin) {
      left = r.left - cw - gap;
    } else {
      /* Neither side is wide enough: the card sits over the bottom
         of the screen, where it never covers the thing itself. */
      left = Math.max(margin, Math.min(r.left + r.width / 2 - cw / 2, vw - cw - margin));
    }
    if (left + cw > vw - margin) left = vw - cw - margin;
    if (left < margin) left = margin;

    var top;
    if (r.top + r.height > vh - margin && r.top > ch + gap + margin) {
      /* The thing is below the fold: the card goes above it. */
      top = Math.max(margin, r.top - ch - gap);
    } else {
      top = r.top + r.height / 2 - ch / 2;
    }
    if (top + ch > vh - margin) top = vh - ch - margin;
    if (top < margin) top = margin;

    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(top) + 'px';
  }

  function follow() {
    if (!active) return;
    place(false);
    rafId = requestAnimationFrame(follow);
  }

  /* ------------------------------------------------------------------
     Letting the person try it
     The lit area is real: a click on it reaches the real thing.
     ------------------------------------------------------------------ */
  function wireScrim() {
    scrim.addEventListener('click', function () {
      var step = STEPS[index];
      if (!step || !step.try) return;
      /* The thing that is worth trying is named on its own, because
         what is lit up and what is worth pressing are not always the
         same thing. */
      var node = null;
      if (step.tryTarget) {
        try {
          node = document.querySelector(step.tryTarget);
        } catch (e) {
          node = null;
        }
      }
      if (!node) node = findTarget(step);
      if (!node) return;
      try {
        node.click();
      } catch (e) {}
    });
  }

  /* ------------------------------------------------------------------
     Starting and stopping
     ------------------------------------------------------------------ */
  function start(fromStep) {
    buildStage();
    if (!scrim.dataset.kk77) {
      scrim.dataset.kk77 = '1';
      wireScrim();
    }
    active = true;
    showingWelcome = false;
    index = typeof fromStep === 'number' ? fromStep : 0;
    stage.hidden = false;
    stage.classList.add('is-open');
    writeState({ step: index });

    /* Let the page settle before the light goes on. */
    setTimeout(function () {
      showStep();
      if (!rafId) rafId = requestAnimationFrame(follow);
    }, 320);
  }

  function finish() {
    active = false;
    showingWelcome = false;
    writeState({ done: true, step: index, at: Date.now() });
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (stage) {
      stage.classList.remove('is-open');
      stage.hidden = true;
      card.classList.remove('is-in');
      if (welcome) {
        welcome.classList.remove('is-in');
        setTimeout(function () {
          if (welcome && welcome.parentNode) welcome.parentNode.removeChild(welcome);
          welcome = null;
        }, 300);
      }
    }
  }

  function showWelcome() {
    buildStage();
    buildWelcome();
    active = true;
    showingWelcome = true;
    stage.hidden = false;
    stage.classList.add('is-open');
    requestAnimationFrame(function () {
      welcome.classList.add('is-in');
    });
  }

  /* The welcome is rebuilt in the language of the moment. */
  function refreshWelcome() {
    if (!showingWelcome) return;
    var old = welcome;
    welcome = null;
    if (old && old.parentNode) old.parentNode.removeChild(old);
    buildWelcome();
    requestAnimationFrame(function () {
      if (welcome) welcome.classList.add('is-in');
    });
  }

  /* ------------------------------------------------------------------
     The button in the settings
     ------------------------------------------------------------------ */
  function paintReplayButton() {
    var btn = document.getElementById('kkTourReplayBtn');
    if (btn) btn.textContent = t(WORDS.replayBtn);
    var title = document.getElementById('kkTourReplayTitle');
    if (title) title.textContent = t(WORDS.replayTitle);
    var desc = document.getElementById('kkTourReplayDesc');
    if (desc) desc.textContent = t(WORDS.replayDesc);
  }

  function wireReplay() {
    document.addEventListener('click', function (e) {
      var node = e.target && e.target.closest ? e.target.closest('#kkTourReplayBtn') : null;
      if (!node) return;
      e.preventDefault();
      start(0);
    });
  }

  /* ------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------ */
  function boot() {
    buildStage();
    wireReplay();
    paintReplayButton();

    /* The language may change while the walk is open. */
    var langObserver = new MutationObserver(function () {
      paintReplayButton();
      if (!active) return;
      if (showingWelcome) refreshWelcome();
      else showStep();
    });
    langObserver.observe(root, { attributes: true, attributeFilter: ['lang'] });

    /* Escape leaves the walk, the way Escape leaves every window. */
    document.addEventListener('keydown', function (e) {
      if (!active) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        finish();
      }
    });

    /* The first time only. */
    var state = readState();
    if (!state.done) {
      setTimeout(function () {
        var again = readState();
        if (!again.done) showWelcome();
      }, 900);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  window.KashKoolOnboarding = {
    start: function (step) {
      start(typeof step === 'number' ? step : 0);
    },
    welcome: showWelcome,
    stop: finish,
    isRunning: function () {
      return active;
    },
    reset: function () {
      try {
        localStorage.removeItem(storeKey());
      } catch (e) {}
    },
    steps: STEPS.length,
  };
})();
