/* ================================================================
   KASHKOOL v75 — THE SIGNATURE PLACES

   Three small jobs, one file.

   1. THE HEADER MARK
      A mark is placed in the masthead that belongs to the theme
      being worn. It is one element, and its shape is drawn by the
      stylesheet, so the theme decides what it looks like.

   2. THE DEEPER CROSSING
      The curtain that carries the page from one screen to the next
      gains light rays behind it, a flash of the theme's own colour
      at the moment of the change, and a shockwave leaving the
      middle of the screen.

   3. THE CROSSING STATE
      While the curtain passes, the application is told that it is
      crossing, so the content can pull back a little.

   Skybreaker, The Lost Chapter and Emberfire keep their own
   everything. They are not touched here.
   ================================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  var body = document.body;
  if (!root || !body) return;

  /* The three secret themes keep their own world. */
  var RESERVED = { fire: 1, anime: 1, manga: 1 };

  function theme() {
    return root.getAttribute('data-store-theme') || 'classic';
  }
  function reserved() {
    return !!RESERVED[theme()];
  }
  function reduced() {
    return !!(
      body &&
      (body.classList.contains('reduce-motion') || body.classList.contains('motion-ultra'))
    );
  }

  /* ------------------------------------------------------------------
     1. The header mark
     ------------------------------------------------------------------ */
  function placeOrnament() {
    var masthead = document.querySelector('.masthead');
    if (!masthead) return;
    var mark = masthead.querySelector('.kk-theme-ornament');
    if (reserved()) {
      /* The three secret worlds carry no mark of ours. */
      if (mark) mark.parentNode.removeChild(mark);
      return;
    }
    if (!mark) {
      mark = document.createElement('span');
      mark.className = 'kk-theme-ornament';
      mark.setAttribute('aria-hidden', 'true');
      masthead.appendChild(mark);
    }
    /* The header needs a reference point for the mark. */
    var cs = getComputedStyle(masthead);
    if (cs.position === 'static') masthead.style.position = 'relative';
  }

  /* The mark writes the theme's own glyph where a glyph is wanted. */
  var GLYPH = {
    rose: '❀',
  };
  function refreshGlyph() {
    var mark = document.querySelector('.masthead .kk-theme-ornament');
    if (!mark) return;
    var th = theme();
    mark.textContent = GLYPH[th] || '';
    mark.classList.toggle('is-reserved', !!RESERVED[th]);
  }

  /* ------------------------------------------------------------------
     2. The deeper crossing
     ------------------------------------------------------------------ */
  /* The curtain carries the theme's name in its own class, so the
     decision is made from the curtain itself and not from the page. */
  function curtainTheme(curtain) {
    if (!curtain || !curtain.classList) return '';
    for (var i = 0; i < curtain.classList.length; i++) {
      var c = curtain.classList[i];
      if (c.indexOf('kk-page-transition--') === 0) {
        return c.slice('kk-page-transition--'.length);
      }
    }
    return '';
  }

  function decorate(curtain) {
    if (!curtain || curtain.dataset.kk75 === '1') return;
    var ct = curtainTheme(curtain);
    /* Their curtain crosses the way it always crossed. */
    if (RESERVED[ct] || RESERVED[theme()]) return;
    curtain.dataset.kk75 = '1';
    var rays = document.createElement('div');
    rays.className = 'kk-page-transition__rays';
    var flash = document.createElement('div');
    flash.className = 'kk-page-transition__flash';
    var wave = document.createElement('div');
    wave.className = 'kk-page-transition__wave';
    curtain.appendChild(rays);
    curtain.appendChild(flash);
    curtain.appendChild(wave);
  }

  function attach(layer) {
    if (!layer || layer.__kk75) return;
    layer.__kk75 = true;
    var observer = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var node = added[j];
          if (node && node.classList && node.classList.contains('kk-page-transition')) {
            decorate(node);
            crossIn();
          }
        }
      }
      /* The last curtain has left: the crossing is over. */
      if (!layer.firstElementChild) crossOut();
    });
    observer.observe(layer, { childList: true });
    /* The very first crossing builds the layer and its curtain in the
       same breath, so the curtain is already inside by the time this
       watch begins. It is taken care of here. */
    var waiting = layer.querySelector('.kk-page-transition');
    if (waiting) {
      decorate(waiting);
      crossIn();
    }
  }

  /* The layer is only built the first time a crossing happens, so it
     may not exist yet. The page is watched for it instead. */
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

  /* ------------------------------------------------------------------
     3. The crossing state
     ------------------------------------------------------------------ */
  var crossing = false;
  function crossIn() {
    if (crossing) return;
    /* The three secret worlds do not pull back. */
    if (reserved()) return;
    crossing = true;
    root.setAttribute('data-kk-page-crossing', 'on');
  }
  function crossOut() {
    if (!crossing) return;
    crossing = false;
    root.removeAttribute('data-kk-page-crossing');
  }

  /* ------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------ */
  function boot() {
    placeOrnament();
    refreshGlyph();
    watchCurtains();

    var themeObserver = new MutationObserver(function () {
      placeOrnament();
      refreshGlyph();
    });
    themeObserver.observe(root, { attributes: true, attributeFilter: ['data-store-theme'] });

    /* The mark is placed once, but the masthead can be rebuilt. The
       page is watched closely, so only the changes that can actually
       move the mark are followed. */
    var bodyObserver = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var touched = false;
        var nodes = records[i].addedNodes;
        for (var j = 0; j < nodes.length; j++) {
          if (touchesMark(nodes[j])) touched = true;
        }
        nodes = records[i].removedNodes;
        for (var k = 0; k < nodes.length; k++) {
          if (touchesMark(nodes[k])) touched = true;
        }
        if (!touched) continue;
        placeOrnament();
      }
    });
    bodyObserver.observe(body, { childList: true, subtree: true });
  }

  /* Does this node carry the header, or the mark inside it? */
  function touchesMark(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.classList && node.classList.contains('masthead')) return true;
    if (node.classList && node.classList.contains('kk-theme-ornament')) return true;
    if (node.querySelector && node.querySelector('.masthead, .kk-theme-ornament')) {
      return true;
    }
    return false;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  window.KashKoolSignaturePlaces = {
    refresh: function () {
      placeOrnament();
      refreshGlyph();
    },
    isReserved: reserved,
  };
})();
