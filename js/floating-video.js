/* ═══════════════════════════════════════════════════════════
   RETHINKINGWEB — Global Floating Video Player
   Renders a fixed bottom-right floating player for
   video/2026-year-wrap.mp4 on every page.

   Conventions:
   - Runs only once even if script is somehow loaded twice
   - Does NOT autoplay with sound
   - Close per-page; re-opens on next page load
   - Shows real duration (read from video metadata)
   - Keyboard accessible (Enter/Space on close & play)
═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  /* Prevent double-init */
  if (window.__fvpInit) return;
  window.__fvpInit = true;

  /* ── Build markup ── */
  var html = [
    '<div id="fvp-wrapper" role="complementary" aria-label="2026 Year Wrap video player">',
      '<video id="fvp-video" playsinline preload="metadata"',
        ' src="/video/2026-year-wrap.mp4"',
        ' aria-hidden="true">',
        '<p>Your browser does not support embedded video.</p>',
      '</video>',
      '<div id="fvp-overlay">',
        '<div id="fvp-top-row">',
          '<button id="fvp-close" aria-label="Close video player" title="Close">',
            '<i class="fas fa-xmark" aria-hidden="true"></i>',
          '</button>',
        '</div>',
        '<div id="fvp-centre">',
          '<button id="fvp-play-btn" aria-label="Play video">',
            '<i class="fas fa-play"         aria-hidden="true"></i>',
            '<i class="fas fa-pause"        aria-hidden="true"></i>',
            '<i class="fas fa-rotate-right" aria-hidden="true"></i>',
          '</button>',
        '</div>',
        '<div id="fvp-bottom-row">',
          '<span id="fvp-duration" aria-label="Video duration">0:00</span>',
        '</div>',
      '</div>',
      '<div id="fvp-fallback" aria-live="polite">Video unavailable</div>',
    '</div>'
  ].join('');

  /* Insert into body */
  var container = document.createElement('div');
  container.innerHTML = html;
  document.body.appendChild(container.firstChild);

  /* ── References ── */
  var wrapper  = document.getElementById('fvp-wrapper');
  var video    = document.getElementById('fvp-video');
  var closeBtn = document.getElementById('fvp-close');
  var playBtn  = document.getElementById('fvp-play-btn');
  var durEl    = document.getElementById('fvp-duration');

  /* ── Helpers ── */
  function fmt(secs) {
    if (!isFinite(secs)) return '0:00';
    var m = Math.floor(secs / 60);
    var s = Math.floor(secs % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function setState(cls, add) {
    wrapper.classList[add ? 'add' : 'remove'](cls);
  }

  /* ── Duration from metadata ── */
  function onMetadata() {
    if (video.duration && isFinite(video.duration)) {
      durEl.textContent = fmt(video.duration);
    }
  }
  video.addEventListener('loadedmetadata', onMetadata);
  /* Fallback: if metadata already loaded (cached) */
  if (video.readyState >= 1) onMetadata();

  /* ── Error handling ── */
  video.addEventListener('error', function () {
    setState('fvp--error', true);
  });

  /* ── Play / Pause ── */
  function togglePlay() {
    if (video.ended) {
      video.currentTime = 0;
      setState('fvp--ended', false);
      video.play().catch(function(){});
      return;
    }
    if (video.paused) {
      video.play().catch(function(){});
    } else {
      video.pause();
    }
  }

  video.addEventListener('play',  function () {
    setState('fvp--playing', true);
    setState('fvp--ended', false);
    playBtn.setAttribute('aria-label', 'Pause video');
  });
  video.addEventListener('pause', function () {
    setState('fvp--playing', false);
    playBtn.setAttribute('aria-label', 'Play video');
  });
  video.addEventListener('ended', function () {
    setState('fvp--playing', false);
    setState('fvp--ended', true);
    playBtn.setAttribute('aria-label', 'Replay video');
  });

  /* Tick duration counter while playing */
  video.addEventListener('timeupdate', function () {
    var remaining = video.duration - video.currentTime;
    if (isFinite(remaining)) durEl.textContent = fmt(remaining);
  });

  playBtn.addEventListener('click', togglePlay);
  /* Allow clicking the centre-overlay area to toggle play */
  document.getElementById('fvp-centre').addEventListener('click', togglePlay);

  /* Keyboard: Enter / Space on play button */
  playBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePlay(); }
  });

  /* ── Close ── */
  function closePlayer() {
    setState('fvp--hidden', true);
    video.pause();
    wrapper.setAttribute('aria-hidden', 'true');
  }
  closeBtn.addEventListener('click', closePlayer);
  closeBtn.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); closePlayer(); }
  });

})();
