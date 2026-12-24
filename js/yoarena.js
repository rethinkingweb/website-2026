/* yoarena.js — YoArena page behaviour.
   Nav (sticky, burger, dropdowns, mobile accordion) comes from /js/script.js.
   The search form works without JS (plain GET to yoarena.com/venues);
   this file only adds scroll reveals. */
(function () {
  'use strict';

  var items = document.querySelectorAll('.ya-reveal');
  if (!('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('is-in'); });
    return;
  }

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-in');
      io.unobserve(entry.target);
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

  items.forEach(function (el, i) {
    var delay = el.getAttribute('data-delay');
    if (delay) el.style.transitionDelay = delay + 'ms';
    io.observe(el);
  });
})();
