// Shared navigation for the Trusted Checkout slide deck (*.slides.html).
// Served as a static file at /slides/_deck.js.
// Slides are .slide[data-slide=N]; the first carries .active. Expects #dots,
// #counter, #prev and #next in the page. Supports arrow keys, Space/Shift+Space,
// PageUp/PageDown, Home/End, buttons, dots, horizontal swipe and #N deep links.
(function () {
  'use strict';
  var slides = Array.prototype.slice.call(document.querySelectorAll('.slide'));
  var total = slides.length;
  if (!total) return;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  var dotsEl = document.getElementById('dots');
  var counter = document.getElementById('counter');
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var current = 1;

  slides.forEach(function (s, i) {
    s.setAttribute('data-of', pad(i + 1) + ' / ' + pad(total));
    s.setAttribute('aria-roledescription', 'slide');
    s.setAttribute('aria-label', (i + 1) + ' of ' + total);
  });

  var dots = [];
  if (dotsEl) {
    for (var i = 1; i <= total; i++) {
      var d = document.createElement('button');
      d.type = 'button';
      d.className = 'dot';
      d.setAttribute('aria-label', 'Go to slide ' + i);
      d.addEventListener('click', (function (n) { return function () { go(n); }; })(i));
      dotsEl.appendChild(d);
      dots.push(d);
    }
  }

  function animate(slide) {
    if (!slide || (reduce && reduce.matches)) return;
    var els = slide.querySelectorAll('.reveal');
    for (var j = 0; j < els.length; j++) {
      var el = els[j];
      el.style.transition = 'none';
      el.style.opacity = '0';
      el.style.transform = 'translateY(10px)';
    }
    // Force a reflow so the reset applies before the transition starts.
    void slide.offsetHeight;
    for (var k = 0; k < els.length; k++) {
      var delay = Math.min(k * 0.05, 0.6);
      els[k].style.transition = 'opacity .4s ease ' + delay + 's, transform .4s ease ' + delay + 's';
      els[k].style.opacity = '1';
      els[k].style.transform = 'none';
    }
  }

  function go(n, opts) {
    n = Math.max(1, Math.min(total, n | 0));
    var next = slides[n - 1];
    slides.forEach(function (s) {
      var on = s === next;
      s.classList.toggle('active', on);
      s.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    next.scrollTop = 0;
    current = n;
    dots.forEach(function (d, i) {
      d.classList.toggle('active', i + 1 === n);
      if (i + 1 === n) d.setAttribute('aria-current', 'step'); else d.removeAttribute('aria-current');
    });
    if (counter) counter.textContent = pad(n) + ' / ' + pad(total);
    var prev = document.getElementById('prev');
    var nxt = document.getElementById('next');
    if (prev) prev.disabled = n === 1;
    if (nxt) nxt.disabled = n === total;
    if (!(opts && opts.fromHash) && history.replaceState) {
      history.replaceState(null, '', '#' + n);
    }
    animate(next);
  }
  window.goToSlide = go;
  window.changeSlide = function (dir) { go(current + dir); };

  var prevBtn = document.getElementById('prev');
  var nextBtn = document.getElementById('next');
  if (prevBtn) prevBtn.addEventListener('click', function () { go(current - 1); });
  if (nextBtn) nextBtn.addEventListener('click', function () { go(current + 1); });

  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    var k = e.key;
    if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) { e.preventDefault(); go(current + 1); }
    else if (k === 'ArrowLeft' || k === 'PageUp' || (k === ' ' && e.shiftKey)) { e.preventDefault(); go(current - 1); }
    else if (k === 'Home') { e.preventDefault(); go(1); }
    else if (k === 'End') { e.preventDefault(); go(total); }
  });

  // Horizontal swipe on touch; vertical movement is left to page scrolling.
  var sx = 0, sy = 0, tracking = false;
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { tracking = false; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true;
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (!tracking) return;
    tracking = false;
    var t = e.changedTouches[0];
    var dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) go(current + (dx < 0 ? 1 : -1));
  }, { passive: true });

  function fromHash() {
    var m = /^#(\d+)$/.exec(location.hash || '');
    return m ? parseInt(m[1], 10) : null;
  }
  window.addEventListener('hashchange', function () {
    var n = fromHash();
    if (n && n !== current) go(n, { fromHash: true });
  });

  go(fromHash() || 1, { fromHash: true });
})();
