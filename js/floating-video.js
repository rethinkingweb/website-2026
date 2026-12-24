/* ═══════════════════════════════════════════════════════════
   RETHINKINGWEB — Global Floating Video Player
   • Autoplays muted on page load (browser-safe)
   • Play / Pause / Replay controls
   • Resize toggle: compact ↔ expanded
   • Close hides per-page (reopens on next page)
   • White rounded border, portrait 9:16
═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* Prevent double-init */
  if (window.__fvpInit) return;
  window.__fvpInit = true;

  /* ── Build markup ── */
  var html = [
    '<div id="fvp-wrapper" role="complementary" aria-label="2026 Year Wrap video player">',
      '<video id="fvp-video" playsinline muted preload="auto"',
        ' src="/video/2026-year-wrap.mp4"',
        ' aria-hidden="true">',
        '<p>Your browser does not support embedded video.</p>',
      '</video>',

      '<div id="fvp-overlay">',

        '<!-- top row: resize (left) + close (right) -->',
        '<div id="fvp-top-row">',
          '<button id="fvp-resize" aria-label="Expand video" title="Resize">',
            '<i class="fas fa-expand"   aria-hidden="true"></i>',
            '<i class="fas fa-compress" aria-hidden="true"></i>',
          '</button>',
          '<button id="fvp-close" aria-label="Close video player" title="Close">',
            '<i class="fas fa-xmark" aria-hidden="true"></i>',
          '</button>',
        '</div>',

        '<div id="fvp-centre">',
          '<button id="fvp-play-btn" aria-label="Pause video">',
            '<i class="fas fa-play"         aria-hidden="true"></i>',
            '<i class="fas fa-pause"        aria-hidden="true"></i>',
            '<i class="fas fa-rotate-right" aria-hidden="true"></i>',
          '</button>',
        '</div>',

        '<div id="fvp-bottom-row">',
          '<span id="fvp-duration" aria-label="Video duration">0:00</span>',
        '</div>',

      '</div>',/* end overlay */

      '<div id="fvp-fallback" aria-live="polite">Video unavailable</div>',
    '</div>'
  ].join('');

  var container = document.createElement('div');
  container.innerHTML = html;
  document.body.appendChild(container.firstChild);

  /* ── References ── */
  var wrapper   = document.getElementById('fvp-wrapper');
  var video     = document.getElementById('fvp-video');
  var closeBtn  = document.getElementById('fvp-close');
  var resizeBtn = document.getElementById('fvp-resize');
  var playBtn   = document.getElementById('fvp-play-btn');
  var durEl     = document.getElementById('fvp-duration');

  /* ── Helpers ── */
  function fmt(secs) {
    if (!isFinite(secs)) return '0:00';
    var m = Math.floor(secs / 60);
    var s = Math.floor(secs % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function set(cls, on) { wrapper.classList[on ? 'add' : 'remove'](cls); }

  /* ── Duration ── */
  function onMeta() {
    if (video.duration && isFinite(video.duration)) {
      durEl.textContent = fmt(video.duration);
    }
  }
  video.addEventListener('loadedmetadata', onMeta);
  if (video.readyState >= 1) onMeta();

  /* ── Error ── */
  video.addEventListener('error', function () { set('fvp--error', true); });

  /* ── Autoplay (muted, fires as soon as possible) ── */
  function tryAutoplay() {
    video.muted = true;
    var p = video.play();
    if (p && typeof p.then === 'function') {
      p.then(null, function () { /* blocked — stays paused, user can tap play */ });
    }
  }
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    tryAutoplay();
  } else {
    document.addEventListener('DOMContentLoaded', tryAutoplay);
  }

  /* ── Play / Pause / Replay ── */
  function togglePlay() {
    if (video.ended) {
      video.currentTime = 0;
      set('fvp--ended', false);
      video.play().catch(function(){});
      return;
    }
    if (video.paused) { video.play().catch(function(){}); }
    else              { video.pause(); }
  }

  video.addEventListener('play', function () {
    set('fvp--playing', true);
    set('fvp--ended', false);
    playBtn.setAttribute('aria-label', 'Pause video');
  });
  video.addEventListener('pause', function () {
    set('fvp--playing', false);
    playBtn.setAttribute('aria-label', 'Play video');
  });
  video.addEventListener('ended', function () {
    set('fvp--playing', false);
    set('fvp--ended', true);
    playBtn.setAttribute('aria-label', 'Replay video');
  });
  video.addEventListener('timeupdate', function () {
    var rem = video.duration - video.currentTime;
    if (isFinite(rem)) durEl.textContent = fmt(rem);
  });

  playBtn.addEventListener('click', togglePlay);
  document.getElementById('fvp-centre').addEventListener('click', togglePlay);
  playBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePlay(); }
  });

  /* ── Resize toggle ── */
  var expanded = false;
  function toggleResize() {
    expanded = !expanded;
    set('fvp--expanded', expanded);
    resizeBtn.setAttribute('aria-label', expanded ? 'Shrink video' : 'Expand video');
  }
  resizeBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    toggleResize();
  });
  resizeBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleResize(); }
  });

  /* ── Close ── */
  function closePlayer() {
    set('fvp--hidden', true);
    video.pause();
    wrapper.setAttribute('aria-hidden', 'true');
  }
  closeBtn.addEventListener('click', closePlayer);
  closeBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closePlayer(); }
  });

})();
