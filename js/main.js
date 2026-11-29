/* EEMGYM — page behaviour: mobile menu, community rail, active nav.
   The hero entrance is pure CSS (keyframes in style.css), so it never depends on JS. */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* Mobile menu */
  var toggle = document.querySelector('.menu-toggle');
  var menu = document.getElementById('mobile-menu');
  if (toggle && menu) {
    var setOpen = function (open) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Menüyü kapat' : 'Menüyü aç');
      menu.hidden = !open;
      document.body.style.overflow = open ? 'hidden' : '';
      if (open) {
        var first = menu.querySelector('a');
        if (first) first.focus();
      }
    };
    toggle.addEventListener('click', function () {
      setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });
    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) setOpen(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
        setOpen(false);
        toggle.focus();
      }
    });
    window.matchMedia('(min-width: 1181px)').addEventListener('change', function (mq) {
      if (mq.matches) setOpen(false);
    });
  }

  /* Community rail: prev / next buttons scroll by one card */
  var rail = document.querySelector('.rail');
  var prev = document.querySelector('[data-rail="prev"]');
  var next = document.querySelector('[data-rail="next"]');
  if (rail && prev && next) {
    var step = function () {
      var card = rail.querySelector('.rail-card');
      var gap = parseFloat(getComputedStyle(rail).columnGap) || 0;
      return card ? card.getBoundingClientRect().width + gap : rail.clientWidth * 0.8;
    };
    var update = function () {
      var max = rail.scrollWidth - rail.clientWidth - 2;
      prev.disabled = rail.scrollLeft <= 2;
      next.disabled = rail.scrollLeft >= max;
    };
    var behavior = function () { return reduceMotion.matches ? 'auto' : 'smooth'; };
    prev.addEventListener('click', function () { rail.scrollBy({ left: -step(), behavior: behavior() }); });
    next.addEventListener('click', function () { rail.scrollBy({ left: step(), behavior: behavior() }); });
    rail.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  /* Membership cards: price, name, tagline and features come from /api/catalog.
     The static markup stays as a fallback when the API can't be reached (e.g. page opened from disk). */
  var planCards = document.querySelectorAll('.plan[data-plan]');
  if (planCards.length && window.fetch && location.protocol !== 'file:') {
    fetch('/api/catalog', { headers: { Accept: 'application/json' } })
      .then(function (res) { if (!res.ok) throw new Error(res.status); return res.json(); })
      .then(function (data) {
        var byId = {};
        data.plans.forEach(function (p) { byId[p.id] = p; });
        Array.prototype.forEach.call(planCards, function (card) {
          var p = byId[card.getAttribute('data-plan')];
          if (!p) return;
          var amount = card.querySelector('.amount');
          if (amount) { amount.textContent = p.priceText; amount.removeAttribute('data-assumed'); }
          var name = card.querySelector('.plan-name');
          if (name) name.textContent = p.name;
          var forEl = card.querySelector('.plan-for');
          if (forEl) forEl.textContent = p.tagline;
          var list = card.querySelector('.plan-list');
          if (list) {
            list.innerHTML = '';
            p.features.forEach(function (f) {
              var li = document.createElement('li');
              li.textContent = f;
              list.appendChild(li);
            });
          }
        });
      })
      .catch(function () { /* keep the static prices */ });
  }

  /* Active nav link follows the section in view */
  var links = Array.prototype.slice.call(document.querySelectorAll('.main-nav a[href^="#"]'));
  if ('IntersectionObserver' in window && links.length) {
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute('href').slice(1)] = a; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var a = byId[entry.target.id];
        if (!a) return;
        if (entry.isIntersecting) {
          links.forEach(function (l) { l.removeAttribute('aria-current'); });
          a.setAttribute('aria-current', 'true');
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    Object.keys(byId).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) io.observe(el);
    });
  }
})();
