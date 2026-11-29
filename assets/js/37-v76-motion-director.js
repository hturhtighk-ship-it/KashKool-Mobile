/* ================================================================
   KASHKOOL v76 — THE MOTION DIRECTOR

   Two jobs, one file.

   1. THE BRUSH
      The crossing between pages gets a band of paint that is torn
      along its own fibre. The tear is drawn from the name of the
      theme, so the same theme always tears the same way — and no
      two themes tear alike. The shape is written once into a
      custom property, and the stylesheet does the rest.

   2. THE TIER
      The machine is asked what it can do. Frames are measured, not
      guessed. When the device cannot hold the painting together,
      less paint is used — the motion stays smooth and the
      application stays whole. Nothing is ever dropped halfway
      through a movement.

   Skybreaker, The Lost Chapter and Emberfire are not touched.
   ================================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  var body = document.body;
  if (!root || !body) return;

  var RESERVED = { fire: 1, anime: 1, manga: 1 };

  function theme() {
    return root.getAttribute('data-store-theme') || 'classic';
  }
  function reduced() {
    return !!(
      body &&
      (body.classList.contains('reduce-motion') || body.classList.contains('motion-ultra'))
    );
  }
  function explicitChoice() {
    return root.getAttribute('data-motion-choice') || 'auto';
  }

  /* ------------------------------------------------------------------
     A small, stable random number maker.
     The same seed always gives the same drawing, so a theme never
     changes its own edges from one day to the next.
     ------------------------------------------------------------------ */
  function seedFrom(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return h >>> 0;
  }
  function maker(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------
     The tear.
     A band with a ragged lower edge and a ragged upper edge, so it
     reads as a sheet of paint pulled across the screen rather than
     a rectangle moving.
     ------------------------------------------------------------------ */
  function tear(seed, points) {
    var rnd = maker(seed);
    var n = points || 11;
    var top = [];
    var bottom = [];
    var i;
    for (i = 0; i <= n; i++) {
      var x = (i / n) * 100;
      top.push(x.toFixed(2) + '% ' + (4 + rnd() * 9).toFixed(2) + '%');
    }
    for (i = n; i >= 0; i--) {
      var x2 = (i / n) * 100;
      bottom.push(x2.toFixed(2) + '% ' + (88 + rnd() * 11).toFixed(2) + '%');
    }
    return 'polygon(' + top.concat(bottom).join(', ') + ')';
  }

  function brushShape(th) {
    return tear(seedFrom('kashkool-brush-' + th), 11);
  }

  /* ------------------------------------------------------------------
     1. The brush
     ------------------------------------------------------------------ */
  function paintBrush(th) {
    var layer = document.querySelector('.kk-page-transition-layer');
    if (!layer) return null;
    var paint = document.createElement('div');
    paint.className = 'kk-page-transition__paint';
    paint.style.setProperty('--kk-brush-shape', brushShape(th));
    layer.appendChild(paint);
    return paint;
  }

  var lastTheme = '';
  var paintEl = null;

  function watchCurtains() {
    var layer = document.querySelector('.kk-page-transition-layer');
    if (layer) {
      attach(layer);
      return;
    }
    var observer = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var node = added[j];
          if (
            node &&
            node.classList &&
            node.classList.contains('kk-page-transition-layer')
          ) {
            attach(node);
          }
        }
      }
    });
    observer.observe(body, { childList: true });
  }

  function attach(layer) {
    if (!layer || layer.__kk76) return;
    layer.__kk76 = true;

    function clearPaint() {
      if (paintEl && paintEl.parentNode) paintEl.parentNode.removeChild(paintEl);
      paintEl = null;
    }

    var observer = new MutationObserver(function (records) {
      /* The curtain arrived. */
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var node = added[j];
          if (node && node.classList && node.classList.contains('kk-page-transition')) {
            var th = theme();
            /* Their own crossing is left exactly as it is. */
            if (RESERVED[th]) {
              clearPaint();
              continue;
            }
            lastTheme = th;
            clearPaint();
            paintEl = paintBrush(th);
          }
        }
        /* The curtain changed its face: it is leaving now. */
        var attrs = records[i].attributes;
        if (attrs && records[i].target && records[i].target.classList) {
          var cls = records[i].target.classList;
          if (cls.contains('kk-page-transition') && cls.contains('is-reveal') && paintEl) {
            paintEl.classList.add('is-reveal');
          }
        }
      }
      /* The last curtain has gone: the brush leaves with it. */
      if (!layer.querySelector('.kk-page-transition')) clearPaint();
    });
    observer.observe(layer, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

    /* The very first crossing builds the layer and its curtain in the
       same breath, so the curtain may already be waiting inside. */
    var waiting = layer.querySelector('.kk-page-transition');
    if (waiting) {
      var wt = theme();
      if (!RESERVED[wt]) {
        lastTheme = wt;
        paintEl = paintBrush(wt);
      }
    }
  }

  /* ------------------------------------------------------------------
     The grain
     ------------------------------------------------------------------ */
  function placeGrain() {
    if (document.querySelector('.kk-v76-grain')) return;
    var g = document.createElement('div');
    g.className = 'kk-v76-grain';
    g.setAttribute('aria-hidden', 'true');
    body.appendChild(g);
  }

  /* ------------------------------------------------------------------
     2. The tier
     Frames are counted, not assumed. The median of the last window
     decides, so one slow frame does not throw the whole painting
     away.
     ------------------------------------------------------------------ */
  var samples = [];
  var tier = 'rich';
  var onTier = null;
  var live = null;

  function median(list) {
    if (!list.length) return 0;
    var sorted = list.slice().sort(function (a, b) {
      return a - b;
    });
    var mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2) return sorted[mid];
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function applyTier(next) {
    if (next === tier) return;
    tier = next;
    root.setAttribute('data-kk-motion-tier', tier);
    /* When the user has not chosen, the answer follows the machine. */
    if (explicitChoice() === 'auto') {
      body.classList.toggle('motion-rich', tier === 'rich');
      body.classList.toggle('motion-performance', tier === 'performance');
      body.classList.toggle('motion-ultra', tier === 'ultra');
    }
    if (typeof onTier === 'function') {
      try {
        onTier(tier);
      } catch (e) {}
    }
    paint();
  }

  function decide() {
    if (reduced()) return;
    if (explicitChoice() !== 'auto') {
      /* The user has spoken. Their word is the last word. */
      var forced =
        root.getAttribute('data-motion-profile') ||
        (body.classList.contains('motion-ultra')
          ? 'ultra'
          : body.classList.contains('motion-performance')
            ? 'performance'
            : 'rich');
      if (forced !== tier) {
        tier = forced;
        root.setAttribute('data-kk-motion-tier', tier);
        paint();
      }
      return;
    }
    var medianFrame = median(samples);
    if (!medianFrame) return;
    var next = 'rich';
    if (medianFrame > 33) next = 'ultra';
    else if (medianFrame > 19) next = 'performance';
    /* A change needs a second look before it is believed. */
    if (next !== tier) {
      if (pending === next) {
        applyTier(next);
        pending = null;
      } else {
        pending = next;
      }
    } else {
      pending = null;
    }
  }

  var pending = null;
  var last = 0;
  var running = false;

  function tick(now) {
    if (!running) return;
    /* A page that is not on the screen is not being painted, so its
       frames say nothing about the machine. It is left alone. */
    if (document.hidden) {
      last = 0;
      requestAnimationFrame(tick);
      return;
    }
    if (last) {
      var dt = now - last;
      if (dt > 0 && dt < 400) {
        samples.push(dt);
        if (samples.length > 90) samples.shift();
      }
    }
    last = now;
    if (samples.length >= 45) {
      decide();
    }
    requestAnimationFrame(tick);
  }

  function startMeasuring() {
    if (running) return;
    running = true;
    last = 0;
    requestAnimationFrame(tick);
  }

  /* The page comes back to the front: the reading starts again. */
  function watchVisibility() {
    document.addEventListener('visibilitychange', function () {
      samples = [];
      pending = null;
      last = 0;
    });
  }

  /* ------------------------------------------------------------------
     The reading in the settings card
     ------------------------------------------------------------------ */
  function paint() {
    if (!live) return;
    var medianFrame = median(samples);
    var fps = medianFrame ? Math.round(1000 / medianFrame) : 0;
    var names = {
      rich: { ar: 'مؤثرات كاملة', en: 'Full effects' },
      performance: { ar: 'أداء متوازن', en: 'Balanced' },
      ultra: { ar: 'أقصى أداء', en: 'Maximum performance' },
    };
    var isEn = (root.getAttribute('lang') || 'ar') === 'en';
    var label = names[tier][isEn ? 'en' : 'ar'];
    live.innerHTML =
      '<b>' +
      (isEn ? 'Current smoothness: ' : 'السلاسة الآن: ') +
      '</b>' +
      (fps ? fps + ' FPS' : '—') +
      ' · ' +
      label;
  }

  function placeReadout() {
    var card = document.getElementById('kk-diagnostics-card');
    if (!card || document.getElementById('kk-v76-liveperf')) return;
    var span = document.createElement('span');
    span.className = 'kk-v76-liveperf';
    span.id = 'kk-v76-liveperf';
    card.appendChild(span);
    live = span;
    paint();
  }

  /* ------------------------------------------------------------------
     The hand on the cards
     The lift is added to what is already there, never in place of
     it, so no theme loses its own shape.
     ------------------------------------------------------------------ */
  var LIFT_SELECTORS = [
    '.settingCard',
    '.storeCard',
    '.kkQuickDock__main',
    '.pomo__presets button',
    '.goalPreset',
    '.flashcard',
    '.subjectCard',
    '.weekCard',
  ];

  function dressTheCards() {
    for (var i = 0; i < LIFT_SELECTORS.length; i++) {
      var nodes = document.querySelectorAll(LIFT_SELECTORS[i]);
      for (var j = 0; j < nodes.length; j++) {
        nodes[j].classList.add('kk-v76-lift');
      }
    }
    /* The brush line belongs to the cards that read like cards. */
    var brushed = document.querySelectorAll('.settingCard, .storeCard');
    for (var k = 0; k < brushed.length; k++) {
      brushed[k].classList.add('kk-v76-brush');
    }
  }

  /* ------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------ */
  function boot() {
    placeGrain();
    dressTheCards();
    watchCurtains();
    placeReadout();
    root.setAttribute('data-kk-motion-tier', tier);
    startMeasuring();
    watchVisibility();

    /* The theme changed: the brush changes with it. */
    var themeObserver = new MutationObserver(function () {
      dressTheCards();
      paint();
    });
    themeObserver.observe(root, {
      attributes: true,
      attributeFilter: ['data-store-theme', 'lang'],
    });

    /* New cards arrive as the application works. */
    var cardObserver = new MutationObserver(function () {
      dressTheCards();
    });
    cardObserver.observe(body, { childList: true, subtree: true });

    /* The machine is asked again when the user changes the setting. */
    var settingObserver = new MutationObserver(function () {
      pending = null;
      samples = [];
      decide();
    });
    settingObserver.observe(root, {
      attributes: true,
      attributeFilter: ['data-motion-choice', 'data-motion-profile'],
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  window.KashKoolMotionDirector = {
    tier: function () {
      return tier;
    },
    fps: function () {
      var m = median(samples);
      return m ? Math.round(1000 / m) : 0;
    },
    brushShape: brushShape,
    onTierChange: function (fn) {
      onTier = fn;
    },
    /* Used by the settings card when the user asks for a reading. */
    measure: function (done) {
      samples = [];
      var wait = 0;
      var timer = setInterval(function () {
        wait += 1;
        if (wait > 30 || samples.length > 60) {
          clearInterval(timer);
          if (typeof done === 'function') done(tier, median(samples));
        }
      }, 50);
    },
  };
})();
