(function() {
  // The host supplies `options` (session, before/after lines, unit, seconds
  // before/after, played so far) and the shared caption reader `readCapture`
  // in the enclosing scope.
  //
  // Filmot opens every result as its own page, so one run spans several page
  // loads. This script plays the clip on the current page only. When the clip
  // ends it reports 'advancing' with the next result's address and stops; the
  // host opens that address and runs this script again there, passing on how
  // many clips have played.
  if (window.__cupitorFilmotContextPlayback) window.__cupitorFilmotContextPlayback.stop();
  var active = true, timer = null, range = null, phase = 'loading';
  var startedAt = Date.now(), seekAt = 0, seeks = 0, inRange = false;
  var played = Number(options.played) || 0;
  var ID = /^[A-Za-z0-9_-]{11}$/;

  // Filmot's own "skip to next video" countdown and Next button would open a
  // page this run did not choose. While the run is active they do nothing.
  var originalAdvance = typeof window.playNextVideo === 'function' ? window.playNextVideo : null;
  function controlledAdvance() {
    if (!active && originalAdvance) return originalAdvance.apply(this, arguments);
    return false;
  }
  if (originalAdvance) window.playNextVideo = controlledAdvance;

  function report(state, message, extra) {
    var payload = {
      action: 'contextPlayback', session: options.session, state: state,
      message: message || '', index: position + 1, total: results.length,
      start: range && range.start, end: range && range.end, played: played
    };
    for (var key in extra || {}) payload[key] = extra[key];
    try { FilmotBridge.postMessage(JSON.stringify(payload)); } catch (_) {}
  }
  function visible(card) {
    return !card.hidden && !card.classList.contains('d-none') && getComputedStyle(card).display !== 'none';
  }
  // A result page's address is /search/<query>/<video id>/<page>.
  function pageVideoId() {
    var m = location.pathname.match(/^\/search\/[^/]+\/([A-Za-z0-9_-]{11})(?:\/|$)/);
    if (m) return m[1];
    if (typeof window.currentVideoID === 'string' && ID.test(window.currentVideoID)) return window.currentVideoID;
    var link = document.querySelector('.js-current-youtube-link');
    var v = link && link.href.match(/[?&]v=([A-Za-z0-9_-]{11})/);
    return v ? v[1] : null;
  }
  // Filmot's "Open on youtube" link carries the matched moment (t=1517s).
  // Read it before this script moves the player, which may update the link.
  function filmotMatchTime() {
    var link = document.querySelector('.js-current-youtube-link');
    if (!link) return null;
    try {
      var t = new URL(link.href, location.href).searchParams.get('t');
      var seconds = t === null ? NaN : parseFloat(t);
      return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
    } catch (_) { return null; }
  }
  function player() {
    var p = window.player;
    return p && typeof p.seekTo === 'function' && typeof p.getCurrentTime === 'function' ? p : null;
  }
  // Filmot's player wrapper reports ready as soon as the YouTube frame
  // answers, which can be before Filmot has opened this page's video; a seek
  // sent then is lost. Filmot names the video it opened in currentVideoID.
  function playerReady(p) {
    if (!p || p.apiReady === false || p.pendingVideoId) return false;
    var opened = window.currentVideoID;
    return typeof opened !== 'string' || opened === videoId || Date.now() - startedAt > 8000;
  }
  // The wrapper also reports a requested seek as the time at once. Only a
  // time YouTube has reported since the last seek (the wrapper notes when it
  // last heard one) shows where the video really is.
  function heardSince(p, since) {
    return typeof p.lastTimeSyncMs !== 'number' || p.lastTimeSyncMs > since + 50;
  }
  function snapshot() {
    try {
      var value = readCapture();
      return typeof value === 'string' ? JSON.parse(value) : value;
    } catch (_) { return null; }
  }
  function stopCountdown() {
    try { if (typeof window.stopDownTimer === 'function') window.stopDownTimer(); } catch (_) {}
  }

  var results = Array.prototype.filter.call(document.querySelectorAll('[id^="vcard_"]'), visible).map(function(card) {
    return {id: card.id.slice(6), card: card, link: card.querySelector('a[href*="/search/"]')};
  });
  var videoId = pageVideoId();
  var position = results.findIndex(function(result) { return result.id === videoId; });
  var hint = filmotMatchTime();

  // The match in the caption lines: the line containing the query nearest
  // Filmot's matched moment, since a video can contain the word several times.
  function matchIndex(data) {
    var lines = data && data.lines;
    if (!Array.isArray(lines) || !lines.length) return -1;
    var match = data.matchIdx;
    if (!Number.isInteger(match) || match < 0 || match >= lines.length ||
        data.matchReason === 'firstNonEmpty' || data.matchReason === 'no-query') match = -1;
    var query = (data.query || '').toLocaleLowerCase();
    if (hint !== null && query) {
      var best = Infinity;
      lines.forEach(function(line, index) {
        if ((line.t || '').toLocaleLowerCase().indexOf(query) < 0) return;
        var distance = Math.abs(Number(line.ts) - hint);
        if (distance < best) { best = distance; match = index; }
      });
    }
    return match;
  }
  function contextRange(data) {
    var lines = data.lines, match = matchIndex(data);
    if (match < 0) return null;
    var first = Math.max(0, match - options.before);
    var last = Math.min(lines.length - 1, match + options.after);
    var start = Number(lines[first].ts);
    // The following cue marks the end of the final included line; the last
    // line gets 3 seconds, as in subtitle capture.
    var end = last + 1 < lines.length ? Number(lines[last + 1].ts) : Number(lines[last].ts) + 3;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
    return {start: start, end: end};
  }
  var secondsBefore = Number.isFinite(options.secondsBefore) ? Math.max(0, options.secondsBefore) : 3;
  var secondsAfter = Number.isFinite(options.secondsAfter) ? Math.max(1, options.secondsAfter) : 6;
  // Seconds around the match: when the user picks seconds, and whenever the
  // caption lines can't give a range.
  function secondsRange(data) {
    var match = matchIndex(data), time = null;
    if (match >= 0) time = Number(data.lines[match].ts);
    // Filmot's link is whole seconds; a caption line within it is more exact.
    if (!Number.isFinite(time) || (hint !== null && Math.abs(time - hint) > 2)) time = hint;
    if (time === null || !Number.isFinite(time)) return null;
    return {start: Math.max(0, time - secondsBefore), end: time + secondsAfter, seconds: true};
  }

  function finish() {
    active = false;
    clearTimeout(timer);
    if (window.playNextVideo === controlledAdvance) window.playNextVideo = originalAdvance;
    window.removeEventListener('beforeunload', onUnload);
    document.removeEventListener('click', onManualClick, true);
  }
  function stop(state, message, pause) {
    if (!active) return;
    finish();
    var p = player();
    if (pause !== false && p && phase === 'playing') { try { p.pauseVideo(); } catch (_) {} }
    report(state || 'stopped', message);
  }
  function onUnload() { stop('stopped', '', false); }
  // Choosing another result or pressing Next yourself ends the run.
  function onManualClick(event) {
    if (event.isTrusted && event.target.closest && event.target.closest(
      '[id^="vcard_"], #nextVideoButton, #prevVideoButton, #skipnow, a[href*="jtt"]')) {
      stop('stopped', '', false);
    }
  }
  function schedule(fn) { if (active) timer = setTimeout(fn, 120); }

  function advance() {
    var next = null, nextIndex = -1;
    for (var i = position + 1; i < results.length; i++) {
      if (visible(results[i].card) && results[i].link) { next = results[i]; nextIndex = i; break; }
    }
    if (!next) {
      stop(played ? 'done' : 'error', played ? 'Finished playing Filmot results with context.'
        : 'No playable matches with timed context were found.');
      return;
    }
    // The host opens the page, so it knows the page change is this run's.
    finish();
    report('advancing', 'Loading result ' + (nextIndex + 1) + ' of ' + results.length + '…', {next: next.link.href});
  }
  function waitForClip() {
    if (!active) return;
    stopCountdown();
    var data = snapshot();
    var lines = data && data.videoId === videoId && Array.isArray(data.lines) && data.lines.length ? data : null;
    if (!range) {
      range = options.unit === 'seconds' ? secondsRange(lines) : (lines && contextRange(lines));
      // Lines asked for but none matched: play seconds around Filmot's moment.
      if (!range && (lines || Date.now() - startedAt > 6000)) range = secondsRange(lines);
    }
    if (!range && Date.now() - startedAt > 6000) { advance(); return; }
    var p = player();
    if (!range || !playerReady(p)) {
      // Filmot sometimes shows no player for a result; skip it.
      if (Date.now() - startedAt > 15000) { advance(); return; }
      schedule(waitForClip);
      return;
    }
    seekToClip(p);
    phase = 'playing';
    report('playing', 'Playing result ' + (position + 1) + ' of ' + results.length +
      (range.seconds ? ' with ' + secondsBefore + 's before and ' + secondsAfter + 's after' : ' with context'));
    schedule(playTick);
  }
  function seekToClip(p) {
    p.seekTo(range.start, true);
    p.playVideo();
    seekAt = Date.now();
    seeks++;
  }
  function playTick() {
    if (!active) return;
    stopCountdown();
    var p = player();
    if (!p) { schedule(playTick); return; }
    var time = p.getCurrentTime();
    var state = typeof p.getPlayerState === 'function' ? p.getPlayerState() : null;
    var heard = heardSince(p, seekAt);
    if (heard && Number.isFinite(time) && time >= range.start - 2.5 && time < range.end) inRange = true;
    // Just past the end counts as finished even if no check landed inside the
    // clip (a short clip between checks). Far past it is the player resuming
    // somewhere else, handled below.
    if (heard && Number.isFinite(time) && time >= range.end && (inRange || time < range.end + 3)) {
      try { p.pauseVideo(); } catch (_) {}
      played++;
      advance();
      return;
    }
    if (inRange && state === 0) { played++; advance(); return; }
    // Until YouTube shows the clip under way, the seek was lost (sent while
    // the video was still opening) or something moved the player elsewhere:
    // seek again, at most every 1.5 seconds; give up on this result after 10.
    if (!inRange && Date.now() - seekAt > 1500) {
      if (seeks >= 10) { advance(); return; }
      seekToClip(p);
    }
    schedule(playTick);
  }

  window.__cupitorFilmotContextPlayback = {stop: function() { stop('stopped'); }};
  window.addEventListener('beforeunload', onUnload);
  document.addEventListener('click', onManualClick, true);
  if (!videoId) {
    stop('error', 'Open a Filmot video, then try Play with context again.');
    return JSON.stringify({started: false});
  }
  report('loading', 'Loading result ' + (position + 1) + ' of ' + results.length + '…');
  schedule(waitForClip);
  return JSON.stringify({started: true, videoId: videoId, index: position + 1, total: results.length});
})();
