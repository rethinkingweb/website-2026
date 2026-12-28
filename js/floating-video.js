/* ═══════════════════════════════════════════════════════════
   RETHINKINGWEB — Global Floating Video Player  v2
   Functionality only — visual design/positioning unchanged.

   Controls:
     [≡/⊠] resize   top-left    expand ↔ compact
     [🔇/🔊] mute    top-centre  mute ↔ unmute
     [✕]    close   top-right   hide player
     [▶/⏸/↺] play   centre      play / pause / replay
     [0:00] duration bottom-right  countdown

   Behaviour:
     • Autoplays muted on page load (browser-safe)
     • Mute toggle — one click unmutes/remutes
     • Pause/resume — one click
     • Replay — one click when video ends, restarts immediately
     • Expand — full-viewport on mobile/tablet, large on desktop;
       body scroll locked while expanded
     • Close — hides per page load; reopens on next navigation
═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* ── Prevent double-init ── */
  if (window.__fvpInit) return;
  window.__fvpInit = true;

  /* ═══════════════════════════════
     1. INJECT MARKUP
  ═══════════════════════════════ */
  var html = [
    '<div id="fvp-wrapper" role="complementary" aria-label="2026 Year Wrap video player">',

      '<video id="fvp-video" playsinline muted preload="auto"',
        ' src="/video/2026-year-wrap.mp4" aria-hidden="true">',
        '<p>Your browser does not support embedded video.</p>',
      '</video>',

      '<div id="fvp-overlay">',

        /* top row: resize | mute | close */
        '<div id="fvp-top-row">',
          '<button id="fvp-resize" aria-label="Expand video" title="Resize">',
            '<i class="fas fa-expand"   aria-hidden="true"></i>',
            '<i class="fas fa-compress" aria-hidden="true"></i>',
          '</button>',
          '<button id="fvp-mute" aria-label="Unmute video" title="Unmute">',
            '<i class="fas fa-volume-xmark" aria-hidden="true"></i>',
            '<i class="fas fa-volume-high"  aria-hidden="true"></i>',
          '</button>',
          '<button id="fvp-close" aria-label="Close video player" title="Close">',
            '<i class="fas fa-xmark" aria-hidden="true"></i>',
          '</button>',
        '</div>',

        /* centre: play / pause / replay */
        '<div id="fvp-centre">',
          '<button id="fvp-play-btn" aria-label="Pause video">',
            '<i class="fas fa-play"         aria-hidden="true"></i>',
            '<i class="fas fa-pause"        aria-hidden="true"></i>',
            '<i class="fas fa-rotate-right" aria-hidden="true"></i>',
          '</button>',
        '</div>',

        /* bottom row: duration */
        '<div id="fvp-bottom-row">',
          '<span id="fvp-duration" aria-label="Video duration">0:00</span>',
        '</div>',

      '</div>', /* /fvp-overlay */

      '<div id="fvp-fallback" aria-live="polite">Video unavailable</div>',
    '</div>'
  ].join('');

  var container = document.createElement('div');
  container.innerHTML = html;
  document.body.appendChild(container.firstChild);

  /* ═══════════════════════════════
     2. ELEMENT REFERENCES
  ═══════════════════════════════ */
  var wrapper   = document.getElementById('fvp-wrapper');
  var video     = document.getElementById('fvp-video');
  var closeBtn  = document.getElementById('fvp-close');
  var muteBtn   = document.getElementById('fvp-mute');
  var resizeBtn = document.getElementById('fvp-resize');
  var playBtn   = document.getElementById('fvp-play-btn');
  var centre    = document.getElementById('fvp-centre');
  var durEl     = document.getElementById('fvp-duration');

  /* ═══════════════════════════════
     3. HELPERS
  ═══════════════════════════════ */
  function cls(name, on) {
    wrapper.classList[on ? 'add' : 'remove'](name);
  }

  function fmt(secs) {
    if (!isFinite(secs) || secs < 0) return '0:00';
    var m = Math.floor(secs / 60);
    var s = Math.floor(secs % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  /* ═══════════════════════════════
     4. DURATION
  ═══════════════════════════════ */
  function onMeta() {
    if (isFinite(video.duration)) durEl.textContent = fmt(video.duration);
  }
  video.addEventListener('loadedmetadata', onMeta);
  if (video.readyState >= 1) onMeta();

  /* ═══════════════════════════════
     5. ERROR FALLBACK
  ═══════════════════════════════ */
  video.addEventListener('error', function () { cls('fvp--error', true); });

  /* ═══════════════════════════════
     6. AUTOPLAY (muted, deferred so DOM is ready)
  ═══════════════════════════════ */
  function tryAutoplay() {
    video.muted = true;
    var p = video.play();
    if (p && typeof p.then === 'function') {
      p.catch(function () {
        /* Browser blocked autoplay — player stays in paused/muted state.
           User can tap the play button to start. */
      });
    }
  }

  /* Defer one tick so the appended element is definitely in the DOM
     and any pending browser policy checks have resolved. */
  setTimeout(function () {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', tryAutoplay, { once: true });
    } else {
      tryAutoplay();
    }
  }, 0);

  /* ═══════════════════════════════
     7. PLAYBACK STATE → CSS CLASSES + ARIA
  ═══════════════════════════════ */
  video.addEventListener('play', function () {
    cls('fvp--playing', true);
    cls('fvp--ended',   false);
    playBtn.setAttribute('aria-label', 'Pause video');
  });

  video.addEventListener('pause', function () {
    cls('fvp--playing', false);
    playBtn.setAttribute('aria-label', 'Play video');
  });

  video.addEventListener('ended', function () {
    cls('fvp--playing', false);
    cls('fvp--ended',   true);
    playBtn.setAttribute('aria-label', 'Replay video');
    /* Restore full-duration display */
    if (isFinite(video.duration)) durEl.textContent = fmt(video.duration);
  });

  video.addEventListener('timeupdate', function () {
    var rem = video.duration - video.currentTime;
    if (isFinite(rem)) durEl.textContent = fmt(rem);
  });

  /* ═══════════════════════════════
     8. PLAY / PAUSE / REPLAY
  ═══════════════════════════════ */
  function doPlay() {
    if (video.ended) {
      /* Replay — reset first, then play */
      video.currentTime = 0;
      cls('fvp--ended', false);
      video.play().catch(function () {});
    } else if (video.paused) {
      video.play().catch(function () {});
    } else {
      video.pause();
    }
  }

  playBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    doPlay();
  });
  /* Centre area click also toggles play (but not when clicking buttons) */
  centre.addEventListener('click', function (e) {
    if (e.target === centre) doPlay();
  });
  playBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doPlay(); }
  });

  /* ═══════════════════════════════
     9. MUTE / UNMUTE
  ═══════════════════════════════ */
  function syncMuteUI() {
    var muted = video.muted || video.volume === 0;
    cls('fvp--muted', muted);
    muteBtn.setAttribute('aria-label', muted ? 'Unmute video' : 'Mute video');
    muteBtn.title = muted ? 'Unmute' : 'Mute';
  }

  function toggleMute(e) {
    if (e) e.stopPropagation();
    video.muted = !video.muted;
    syncMuteUI();
  }

  /* Keep UI in sync when muted attribute changes externally */
  video.addEventListener('volumechange', syncMuteUI);

  muteBtn.addEventListener('click', toggleMute);
  muteBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleMute(); }
  });

  /* Initial sync (video starts muted for autoplay) */
  syncMuteUI();

  /* ═══════════════════════════════
     10. EXPAND / MINIMISE
         Mobile/tablet: true full-viewport cover
         Desktop: enlarged but still floating
  ═══════════════════════════════ */
  var expanded = false;

  function lockBodyScroll() {
    document.body.style.overflow = 'hidden';
  }
  function unlockBodyScroll() {
    document.body.style.overflow = '';
  }

  function doExpand() {
    expanded = true;
    cls('fvp--expanded', true);
    resizeBtn.setAttribute('aria-label', 'Minimise video');
    resizeBtn.title = 'Minimise';
    /* On touch devices, lock background scroll */
    if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
      lockBodyScroll();
    }
  }

  function doMinimise() {
    expanded = false;
    cls('fvp--expanded', false);
    resizeBtn.setAttribute('aria-label', 'Expand video');
    resizeBtn.title = 'Resize';
    unlockBodyScroll();
  }

  function toggleResize(e) {
    if (e) e.stopPropagation();
    if (expanded) { doMinimise(); } else { doExpand(); }
  }

  resizeBtn.addEventListener('click', toggleResize);
  resizeBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleResize(); }
  });

  /* Escape key minimises when expanded */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && expanded) doMinimise();
  });

  /* ═══════════════════════════════
     11. CLOSE
  ═══════════════════════════════ */
  function closePlayer(e) {
    if (e) e.stopPropagation();
    if (expanded) doMinimise();
    cls('fvp--hidden', true);
    video.pause();
    wrapper.setAttribute('aria-hidden', 'true');
  }

  closeBtn.addEventListener('click', closePlayer);
  closeBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closePlayer(); }
  });

})();
