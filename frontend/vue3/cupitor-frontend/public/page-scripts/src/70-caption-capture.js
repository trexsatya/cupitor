// Caption capture: harvest a player's cues into the sidebar.
//
// Three paths run together — read video.textTracks; hook XHR/fetch for any
// WebVTT, SRT or TTML body; mirror the on-screen cue container as a last
// resort, guessing where it is on a player with no rule.
//
// The only module with cross-file dependencies: it reads what
// 20-caption-sidebar.js and 30-caption-sites.js publish on window.__cupShared.

  (function captionCapture(installedLate) {
    // Version tag: bump whenever the snippet changes in a way that requires
    // tearing down the previous install (new UI, new state shape, etc).
    // The previous install's tear-down hook clears its sidebar + intervals.
    const CAPS_VERSION = 35;
    // True when the wait below saw the first <video> appear after the page
    // had finished loading: an ad, a feed preview or a player built on demand.
    // A player built while the page loads is not late. (A DOMContentLoaded
    // listener receives an Event here.)
    const lateVideo = installedLate === true;
    // The app also injects at onPageStarted. Do not mark this install as
    // complete before a body exists: otherwise onPageFinished cannot retry.
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', captionCapture, {once: true});
      return;
    }
    // Published by 20-caption-sidebar.js and 30-caption-sites.js. build.sh
    // concatenates src/*.js in filename order, so both have already run — that
    // ordering is the whole reason these files are numbered.
    const shared = window.__cupShared || {};
    const createSubtitleUI = shared.createSubtitleUI;
    const CAPTION_SITES = shared.CAPTION_SITES;
    const resolveCaptionSite = shared.resolveCaptionSite;
    // The one behaviour this split adds. An earlier module failing at runtime
    // used to surface as a crash deep inside the harvest, a long way from the
    // cause; the bundle is fetched at runtime by every install, so say plainly
    // what is missing instead.
    if (typeof createSubtitleUI !== 'function' ||
        typeof resolveCaptionSite !== 'function' || !CAPTION_SITES) {
      console.warn('[captions] not installed — an earlier module in the bundle '
        + 'did not run (need 20-caption-sidebar.js and 30-caption-sites.js)');
      return;
    }
    const host = (location && location.host) || '';
    let site = resolveCaptionSite();
    // A DOM probe can miss on first run if the player hasn't rendered yet.
    // With no <video> either, wait for one: a page can add its player long
    // after it has loaded, without a navigation that would inject us again.
    // One wait per page, owned by the newest bundle version.
    if (!site && !document.querySelector('video')) {
      const waiting = window.__cupCapsWaitForVideo;
      if (waiting && waiting.version >= CAPS_VERSION) return;
      if (waiting) clearInterval(waiting.timer);
      const wait = {version: CAPS_VERSION, timer: setInterval(() => {
        if (!document.querySelector('video')) return;
        clearInterval(wait.timer);
        if (window.__cupCapsWaitForVideo === wait) window.__cupCapsWaitForVideo = null;
        captionCapture(document.readyState === 'complete');
      }, 1500)};
      window.__cupCapsWaitForVideo = wait;
      return;
    }
    if (!site) site = CAPTION_SITES[CAPTION_SITES.length - 1];
    const prev = window.__cupCapsInstalled;
    if (prev && typeof prev === 'object' && prev.version >= CAPS_VERSION) return;
    if (prev && typeof prev === 'object' && typeof prev.teardown === 'function') {
      try { prev.teardown(); } catch (_) {}
    }
    const intervalIds = [];
    let launcherControls = null;
    const installToken = { version: CAPS_VERSION, intervalIds, teardown };
    window.__cupCapsInstalled = installToken;
    function teardown() {
      if (launcherControls) launcherControls.dispose();
      for (const id of intervalIds) { try { clearInterval(id); } catch (_) {} }
      intervalIds.length = 0;
      const oldSidebar = document.querySelector('.cup-sub-sidebar');
      if (oldSidebar) oldSidebar.remove();
      document.body.classList.remove('cup-sub-split');
      document.body.classList.remove('cup-sub-spotify');
      if (youtubeLayout) youtubeLayout.dispose();
      const launcher = document.getElementById('cup-spotify-srt-toggle');
      if (launcher) launcher.remove();
      const youtubeLauncher = document.getElementById('cup-youtube-srt-toggle');
      if (youtubeLauncher) youtubeLauncher.remove();
      if (window.__cupOpenSubtitlePanel === openSubtitlePanel) delete window.__cupOpenSubtitlePanel;
      // CSS-in-JS marker class we may have left on a player wrapper.
      document.querySelectorAll('.cup-shrink-target').forEach(el => el.classList.remove('cup-shrink-target'));
      if (window.__cupImportYouTubeSubtitles === importYouTubeSubtitles) {
        delete window.__cupImportYouTubeSubtitles;
      }
      if (window.__cupLocalSubtitlesResult === localSubtitlesResult) {
        delete window.__cupLocalSubtitlesResult;
      }
      if (window.__cupCaptionPlayer === adaptedPlayer) delete window.__cupCaptionPlayer;
      if (shared.onCaptionBody === pushCaptionBody) delete shared.onCaptionBody;
    }
    // Wrap setInterval so every timer this install starts can be cleared
    // by teardown later. Keeps the install fully self-contained.
    const ownSetInterval = (fn, ms) => {
      const id = setInterval(fn, ms);
      intervalIds.push(id);
      return id;
    };

    // Read behind a guard: the entry comes from a file fetched at runtime, so
    // a property that throws on access is the mirror of the predicate that
    // throws when called — which is already survived a layer down. Losing the
    // deep link is a cost; losing the whole caption sidebar is not.
    let timeParam;
    let timeLinkOn;
    try {
      timeParam = site.timeParam;
      timeLinkOn = site.timeLinkOn;
    } catch (e) {
      console.warn('[captions] site entry could not be read', e);
    }
    const adaptedPlayer = typeof site.createPlayer === 'function' ? site.createPlayer() : null;
    const getPlayer = () => adaptedPlayer || document.querySelector('video');
    const youtubeLayout = site.id === 'youtube' && typeof shared.createYouTubeSplitLayout === 'function'
      ? shared.createYouTubeSplitLayout(getPlayer) : null;
    const hasLocalPicker = !!(window.LocalSubtitles && typeof window.LocalSubtitles.postMessage === 'function');
    let spotifyPanelOpen = null;
    let importedMediaKey = null;
    if (adaptedPlayer) window.__cupCaptionPlayer = adaptedPlayer;
    if (site.id === 'spotify') document.body.classList.add('cup-sub-spotify');
    const ui = createSubtitleUI({
      bodyClass: 'cup-sub-split',
      shrinkSelectors: site.shrinkSelectors,
      timeParam: timeParam,
      timeLinkOn: timeLinkOn,
      mediaUrl: site.mediaUrl,
      canCapture: site.id === 'spotify'
        ? () => !!importedMediaKey && importedMediaKey === site.mediaKey()
        : undefined,
      onOpenSubtitles: hasLocalPicker ? openLocalSubtitles : null,
      onSplitChange: on => {
        if (!adaptedPlayer && site.id !== 'youtube') return;
        spotifyPanelOpen = on;
        updateSpotifyControls();
      },
      onDownloadSubtitles: site.id === 'youtube' && window.YouTubeSubtitles &&
        typeof window.YouTubeSubtitles.postMessage === 'function'
        ? () => window.YouTubeSubtitles.postMessage(JSON.stringify({op: 'download'}))
        : (!adaptedPlayer && /^https?:$/.test(location.protocol) &&
            typeof window.MediaSubtitles?.postMessage === 'function'
          ? () => requestPageSubtitles(window.MediaSubtitles, 'download')
          : null),
      onSaveSubtitles: typeof window.MediaSubtitles?.postMessage === 'function'
        ? srt => window.MediaSubtitles.postMessage(JSON.stringify({op: 'save', srt}))
        : null,
      onClearCues: () => {
        const id = currentYouTubeId();
        importedMediaKey = null;
        writeLocalTracks(readLocalTracks().filter(t => t && t.mediaKey !== pageKey()));
        if (id) {
          try {
            sessionStorage.setItem(cacheKey, JSON.stringify(readDownloads().filter(t => t.videoId !== id)));
          } catch (_) {}
        }
      },
    });

    function openSubtitlePanel() {
      if (!isWatchPage() && !adaptedPlayer) return false;
      spotifyPanelOpen = true;
      ui.buildSidebar();
      ui.setVideoElement(getPlayer());
      ui.setSplit(true);
      updateSpotifyControls();
      return true;
    }
    window.__cupOpenSubtitlePanel = openSubtitlePanel;

    function makeLauncherMovable(button) {
      const storageKey = 'cupSrtLauncherPosition';
      let position = {x: 1, y: 0}, gesture = null, suppressClick = false;
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey));
        if (saved && [saved.x, saved.y].every(v => Number.isFinite(v) && v >= 0 && v <= 1)) {
          position = saved;
        }
      } catch (_) {}
      const viewport = window.visualViewport;
      function bounds() {
        const left = (viewport?.offsetLeft || 0) + 12;
        const top = (viewport?.offsetTop || 0) + 12;
        // A wide player left over during mobile rotation can temporarily
        // expand innerWidth and the visual viewport beyond the CSS viewport.
        const root = document.documentElement;
        const width = Math.min(viewport?.width || window.innerWidth, root.clientWidth || window.innerWidth);
        const height = Math.min(viewport?.height || window.innerHeight, root.clientHeight || window.innerHeight);
        return {left, top,
          right: Math.max(left, left + width - 24 - button.offsetWidth),
          bottom: Math.max(top, top + height - 24 - button.offsetHeight)};
      }
      function layout() {
        if (button.hidden) return;
        const b = bounds();
        button.style.right = 'auto';
        button.style.left = (b.left + position.x * (b.right - b.left)) + 'px';
        button.style.top = (b.top + position.y * (b.bottom - b.top)) + 'px';
      }
      function finish() {
        if (!gesture) return;
        const {pointerId, moved} = gesture;
        gesture = null;
        suppressClick = moved;
        button.style.cursor = 'grab';
        try { button.releasePointerCapture(pointerId); } catch (_) {}
        if (moved) {
          try { localStorage.setItem(storageKey, JSON.stringify(position)); } catch (_) {}
        }
      }
      button.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.isPrimary === false || gesture) return;
        const rect = button.getBoundingClientRect();
        gesture = {pointerId: e.pointerId, x: e.clientX, y: e.clientY,
          left: rect.left, top: rect.top, moved: false};
        suppressClick = false;
        e.stopPropagation();
        try { button.setPointerCapture(e.pointerId); } catch (_) {}
      });
      button.addEventListener('pointermove', e => {
        if (!gesture || e.pointerId !== gesture.pointerId) return;
        const dx = e.clientX - gesture.x, dy = e.clientY - gesture.y;
        if (!gesture.moved && Math.hypot(dx, dy) < 6) return;
        gesture.moved = true;
        e.preventDefault();
        e.stopPropagation();
        button.style.cursor = 'grabbing';
        const b = bounds();
        const x = Math.max(b.left, Math.min(b.right, gesture.left + dx));
        const y = Math.max(b.top, Math.min(b.bottom, gesture.top + dy));
        // Store proportions so rotation and window resizing keep it reachable.
        position = {x: (x - b.left) / (b.right - b.left || 1),
          y: (y - b.top) / (b.bottom - b.top || 1)};
        layout();
      });
      function endPointer(e) {
        if (!gesture || e.pointerId !== gesture.pointerId) return;
        const touchTap = e.type === 'pointerup' && e.pointerType === 'touch' && !gesture.moved;
        finish();
        if (touchTap) {
          // Chromium can omit its click for a tap immediately after a drag.
          // Activate on release and consume any subsequent native click.
          suppressClick = true;
          button.click();
        }
      }
      button.addEventListener('pointerup', endPointer);
      button.addEventListener('pointercancel', endPointer);
      button.addEventListener('lostpointercapture', endPointer);
      button.addEventListener('click', e => {
        if (!suppressClick || e.detail === 0) return;
        suppressClick = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      }, true);
      button.addEventListener('contextmenu', e => e.preventDefault());
      window.addEventListener('blur', finish);
      window.addEventListener('resize', layout);
      viewport?.addEventListener('resize', layout);
      viewport?.addEventListener('scroll', layout);
      layout();
      return {layout, dispose() {
        finish();
        window.removeEventListener('blur', finish);
        window.removeEventListener('resize', layout);
        viewport?.removeEventListener('resize', layout);
        viewport?.removeEventListener('scroll', layout);
      }};
    }

    function updateSpotifyControls() {
      const youtube = site.id === 'youtube';
      if (!adaptedPlayer && !youtube) return;
      const id = youtube ? 'cup-youtube-srt-toggle' : 'cup-spotify-srt-toggle';
      let button = document.getElementById(id);
      if (!button) {
        button = document.createElement('button');
        button.id = id;
        button.type = 'button';
        button.textContent = youtube ? 'SRT · Capture' : 'SRT';
        button.title = 'Tap to show or hide subtitles; drag to move';
        button.setAttribute('aria-label', 'SRT subtitle panel');
        button.className = 'cup-nolookup';
        button.style.cssText = 'position:fixed;right:12px;top:12px;z-index:2147483647;' +
          'background:#151515;color:#fff;border:1px solid #1ed760;border-radius:16px;' +
          'padding:9px 14px;font:bold 14px system-ui;cursor:grab;touch-action:none;user-select:none;' +
          'width:max-content;max-width:calc(100vw - 24px);white-space:nowrap;box-sizing:border-box';
        button.onclick = () => {
          spotifyPanelOpen = !(spotifyPanelOpen ?? isWatchPage());
          ui.buildSidebar();
          ui.setSplit(spotifyPanelOpen);
          updateSpotifyControls();
        };
        document.body.appendChild(button);
        if (launcherControls) launcherControls.dispose();
        launcherControls = makeLauncherMovable(button);
      }
      button.setAttribute('aria-expanded', String(spotifyPanelOpen ?? isWatchPage()));
      button.hidden = youtube && !isWatchPage();
      if (launcherControls) launcherControls.layout();
      if (youtube) {
        ui.showNotice(!window.YouTubeSubtitles
          ? 'Update Cupitor to download a full YouTube SRT. Live captions can still be selected and sent.'
          : !ui.cueCount ? 'Use ⤓CC to download subtitles, then ☑ to select lines and ⤴ to capture them.' : '');
        return;
      }
      const hasMedia = !!site.mediaKey();
      ui.showNotice(!hasLocalPicker
        ? 'Update Cupitor to the latest app build to open local SRT files.'
        : !hasMedia && !ui.cueCount ? 'Open an SRT to read it alongside Spotify.'
          : adaptedPlayer.statusMessage || (!hasMedia ? 'Open the Spotify track or episode page to save clips.' : ''));
    }

    function currentYouTubeId() {
      if (site.id !== 'youtube') return null;
      const url = new URL(location.href);
      const id = url.searchParams.get('v') ||
        (/^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(url.pathname) || [])[1] ||
        (url.hostname === 'youtu.be' ? url.pathname.slice(1).split('/')[0] : '');
      return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
    }
    const defaultSourceLanguage = ui.sourceLanguage;
    let pendingLocal = null;
    const localCacheKey = 'cupitorLocalSubtitles';
    function readLocalTracks() {
      try {
        const tracks = JSON.parse(sessionStorage.getItem(localCacheKey) || '[]');
        return Array.isArray(tracks) ? tracks.slice(-5) : [];
      } catch (_) { return []; }
    }
    function writeLocalTracks(tracks) {
      try { sessionStorage.setItem(localCacheKey, JSON.stringify(tracks.slice(-5))); } catch (_) {}
    }
    function openLocalSubtitles() {
      requestPageSubtitles(window.LocalSubtitles, 'open');
    }
    function requestPageSubtitles(channel, op) {
      if (pendingLocal || (op === 'download' && !isWatchPage())) return;
      pendingLocal = {requestId: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2), mediaKey: pageKey()};
      ui.setImportBusy(true);
      try {
        channel.postMessage(JSON.stringify({
          op, requestId: pendingLocal.requestId, lang: ui.sourceLanguage,
        }));
      } catch (_) { pendingLocal = null; ui.setImportBusy(false); }
    }
    function installLocalTrack(payload, remember = true) {
      if (!payload || payload.mediaKey !== pageKey()) return false;
      const track = normalizeTrack(payload);
      if (!track) return false;
      checkPage();
      importedMediaKey = pageKey();
      ui.setVideoElement(getPlayer());
      ui.replaceCues(track.lines, track.lang);
      ui.setSplit(adaptedPlayer ? (spotifyPanelOpen ?? isWatchPage()) : isWatchPage() && !!getPlayer());
      // Without a track URL the transcript belongs only to this visible session.
      if (remember && (!adaptedPlayer || site.mediaKey())) {
        writeLocalTracks([...readLocalTracks().filter(t => t && t.mediaKey !== importedMediaKey),
          {...track, mediaKey: importedMediaKey}]);
        const id = currentYouTubeId();
        if (id) {
          try { sessionStorage.setItem(cacheKey, JSON.stringify(readDownloads().filter(t => t && t.videoId !== id))); } catch (_) {}
        }
      }
      return true;
    }
    function localSubtitlesResult(payload) {
      if (!pendingLocal || !payload || payload.requestId !== pendingLocal.requestId) return false;
      const request = pendingLocal;
      pendingLocal = null;
      ui.setImportBusy(false);
      if (payload.cancelled) return true;
      if (request.mediaKey !== pageKey()) return false;
      return installLocalTrack({...payload, mediaKey: request.mediaKey});
    }
    window.__cupLocalSubtitlesResult = localSubtitlesResult;
    const cacheKey = 'cupitorDownloadedYouTubeSubtitles';
    function readDownloads() {
      try {
        const value = JSON.parse(sessionStorage.getItem(cacheKey) || '[]');
        return Array.isArray(value) ? value.slice(-5) : [];
      } catch (_) { return []; }
    }
    function normalizeTrack(payload) {
      if (!payload || !Array.isArray(payload.lines)) return null;
      const seen = new Set();
      const lines = [];
      for (const cue of payload.lines) {
        if (!cue || typeof cue.text !== 'string' || !cue.text.trim()) continue;
        if (typeof cue.start !== 'number' || typeof cue.end !== 'number') continue;
        const start = Number(cue.start), end = Number(cue.end);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) continue;
        const text = cue.text.trim();
        const key = JSON.stringify([start, end, text]);
        if (seen.has(key)) continue;
        seen.add(key);
        lines.push({start, end, text});
      }
      if (!lines.length) return null;
      lines.sort((a, b) => a.start - b.start || a.end - b.end);
      const language = typeof payload.lang === 'string' ? payload.lang.trim() : '';
      const lang = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(language) ? language : defaultSourceLanguage;
      return {lang, lines};
    }
    function importYouTubeSubtitles(payload, remember = true) {
      const normalized = normalizeTrack(payload);
      if (!normalized || !/^[A-Za-z0-9_-]{11}$/.test(payload.videoId || '') ||
          payload.videoId !== currentYouTubeId()) return false;
      const track = {...normalized, videoId: payload.videoId};
      checkPage();
      importedMediaKey = pageKey();
      ui.setVideoElement(getPlayer());
      ui.replaceCues(track.lines, track.lang);
      ui.setSplit(!!document.querySelector('video'));
      if (remember) {
        writeLocalTracks(readLocalTracks().filter(t => t && t.mediaKey !== importedMediaKey));
        try {
          const previous = readDownloads().filter(t => t && t.videoId !== track.videoId);
          sessionStorage.setItem(cacheKey, JSON.stringify([...previous, track].slice(-5)));
        } catch (_) { /* The live transcript still works if storage is full. */ }
      }
      return true;
    }
    function restoreDownload() {
      if (importedMediaKey === pageKey()) return;
      const local = (!adaptedPlayer || site.mediaKey()) &&
        readLocalTracks().find(t => t && t.mediaKey === pageKey());
      if (local && installLocalTrack(local, false)) return;
      const id = currentYouTubeId();
      if (!id) return;
      const cached = readDownloads().find(t => t && t.videoId === id);
      if (cached) importYouTubeSubtitles(cached, false);
    }
    if (site.id === 'youtube') window.__cupImportYouTubeSubtitles = importYouTubeSubtitles;

    function isWatchPage() {
      // Sites that also serve non-video pages narrow this down; everywhere
      // else, the presence of a <video> is the only signal we have.
      if (typeof site.isWatchPage === 'function') {
        try { return !!site.isWatchPage(); } catch (_) { return true; }
      }
      return !!document.querySelector('video');
    }

    // ---- diagnostics: dump what we see every 4 s until we capture cues ----
    let diagN = 0, lastDiag = '';
    function diag() {
      diagN++;
      const v = document.querySelector('video');
      const tracks = v && v.textTracks ? v.textTracks : null;
      const tInfo = tracks
        ? Array.from(tracks).map(t =>
            (t.language || t.label || '?') + '/' + t.mode + '/cues=' + (t.cues ? t.cues.length : 'null'))
        : 'no-video';
      const line = 'video=' + !!v + ' watchPage=' + isWatchPage() +
                   ' tracks=' + (tracks ? tracks.length : 0) +
                   ' info=' + JSON.stringify(tInfo);
      if (line !== lastDiag) {
        lastDiag = line;
        console.log('[svt diag #' + diagN + ']', line);
        // First diag dump: also log a chunk of ancestor class names for
        // the <video> so we can tune shrinkSelectors against the real DOM.
        if (v && diagN < 4) {
          let el = v, chain = [];
          while (el && chain.length < 8) {
            const cls = (typeof el.className === 'string' && el.className) ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
            chain.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : ''));
            el = el.parentElement;
          }
          console.log('[svt video ancestors]', chain.join(' > '));
        }
      }
    }
    ownSetInterval(diag, 4000);
    setTimeout(diag, 500);

    // The list belongs to one video. A player that moves on to the next one
    // without a page load (SVT's autoplay) changes the address, and the new
    // video's lines start again from 0:00 — keeping the old ones would mix
    // two timelines. The video is named by the address path; a site whose
    // path is the same for every video names the query parameters that pick
    // one (`videoParams`). Everything else in the address — a start offset, a
    // #fragment, tracking parameters — changes as you watch and is ignored.
    let videoParams = [];
    try {
      if (Array.isArray(site.videoParams)) videoParams = site.videoParams.map(String);
    } catch (e) {
      console.warn('[captions] site videoParams could not be read', e);
    }
    let lastSpotifyMetadata = null;
    let spotifyItemVersion = 0;
    const pageKey = () => {
      if (typeof site.mediaKey === 'function') {
        const mediaKey = site.mediaKey();
        if (mediaKey) return mediaKey;
        const metadata = adaptedPlayer?.metadata;
        if (metadata?.title) {
          const signature = JSON.stringify([metadata.title, metadata.artist, metadata.album]);
          if (lastSpotifyMetadata && signature !== lastSpotifyMetadata) spotifyItemVersion++;
          lastSpotifyMetadata = signature;
        }
        return 'spotify:unlinked:' + location.pathname + ':' + spotifyItemVersion;
      }
      const key = location.origin + location.pathname;
      const q = new URLSearchParams(location.search);
      if (!videoParams.length) {
        if (site.id !== 'native' && site.id !== 'jwplayer') return key;
        const query = q.toString();
        return query ? key + '?' + query : key;
      }
      return key + '?' + videoParams.map(n => n + '=' + (q.get(n) || '')).join('&');
    };
    let lastPageKey = pageKey();
    // Checked by the poll below and by every path just before it adds a line,
    // so a line that arrives in the same moment as the new address lands in
    // the new list rather than being emptied with the old one.
    let mirrorAfterSwitch = false;
    // The page whose lines came from a text track or a subtitle file. Those
    // carry real timings, so the on-screen box is not guessed there.
    let timedCuesKey = null;
    function checkPage() {
      const key = pageKey();
      if (key === lastPageKey) return;
      console.log('[caps] new video page — clearing the list:', key);
      lastPageKey = key;
      mirrorAfterSwitch = true;
      if (importedMediaKey) ui.replaceCues([], defaultSourceLanguage, {resume: false});
      else ui.clearCues({resume: false});
      importedMediaKey = null;
    }

    // ---- 1) textTracks: read cues directly ----
    // The video each track cue was first read under. A player can change the
    // address before it swaps the track (SVT's autoplay does), so the old
    // track is still there to be read for a moment after the list is
    // emptied; its cues were read under the old address and are skipped.
    // Cues first seen after the switch belong to the new video.
    const cueVideo = new WeakMap();
    function harvestTrack(track) {
      if (!track || !track.cues) return 0;
      checkPage();
      if (importedMediaKey === pageKey()) return 0;
      const before = ui.cueCount;
      let n = 0;
      for (let i = 0; i < track.cues.length; i++) {
        const c = track.cues[i];
        if (!c || !c.text) continue;
        const seenUnder = cueVideo.get(c);
        if (seenUnder !== undefined && seenUnder !== lastPageKey) continue;
        if (seenUnder === undefined) cueVideo.set(c, lastPageKey);
        // The same cleaning as a downloaded file's lines (tags dropped,
        // entities decoded), so one line from both sources is one row.
        const text = typeof shared.cleanCaptionText === 'function'
          ? shared.cleanCaptionText(c.text)
          : String(c.text).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        ui.addCue({ start: c.startTime || 0, end: c.endTime || (c.startTime || 0) + 3, text });
        n++;
      }
      // Only lines the panel kept count: a track can hold nothing it shows.
      if (ui.cueCount > before) timedCuesKey = lastPageKey;
      return n;
    }

    function pumpTextTracks() {
      if (adaptedPlayer) return;
      const v = document.querySelector('video');
      if (!v) return;
      ui.setVideoElement(v);
      const tracks = v.textTracks;
      if (!tracks || !tracks.length) return;
      for (let i = 0; i < tracks.length; i++) {
        const tt = tracks[i];
        // Only real caption tracks. Storyboard thumbnails ride in as
        // kind='metadata', and players leave those disabled on purpose — so
        // forcing them to 'hidden' below was actively creating the problem.
        // An empty kind is allowed: some players never set one.
        const kind = (tt.kind || '').toLowerCase();
        if (kind && kind !== 'subtitles' && kind !== 'captions') continue;
        // Mode 'disabled' = cues never populated. Switch to 'hidden' which
        // populates without forcing the on-screen subtitle UI.
        if (tt.mode === 'disabled') {
          try { tt.mode = 'hidden'; } catch (_) {}
        }
        const got = harvestTrack(tt);
        if (got) console.log('[caps] textTrack', tt.language || tt.label, 'gave', got, 'cues');
        // Future cues (live/streamed VTT segments) arrive via cuechange.
        if (!tt.__cupBound) {
          tt.__cupBound = true;
          tt.addEventListener('cuechange', () => harvestTrack(tt));
          tt.addEventListener('addtrack', () => harvestTrack(tt));
        }
      }
    }

    // Catch tracks added after our first scan.
    if (HTMLMediaElement.prototype.addTextTrack && !HTMLMediaElement.prototype.__cupSvtHooked) {
      const orig = HTMLMediaElement.prototype.addTextTrack;
      HTMLMediaElement.prototype.addTextTrack = function() {
        const t = orig.apply(this, arguments);
        setTimeout(pumpTextTracks, 100);
        return t;
      };
      HTMLMediaElement.prototype.__cupSvtHooked = true;
    }

    // ---- 2) Downloaded subtitle files ----
    // 36-caption-network.js hooks XHR and fetch as soon as the bundle runs and
    // hands every subtitle body here, including the files that came before
    // this install.
    const parseCaptionBody = shared.parseCaptionBody;
    if (typeof parseCaptionBody !== 'function' || typeof shared.takeQueuedCaptionBodies !== 'function') {
      console.warn('[captions] subtitle files are not read — 35-caption-formats.js or 36-caption-network.js did not run');
    }
    // Storyboards and chapter lists are WebVTT too, but hold no speech.
    const NOT_SPEECH_URL = /chapter|thumbnail|storyboard|sprite/i;
    function pushCaptionBody(body, url) {
      if (typeof parseCaptionBody !== 'function' || typeof body !== 'string') return;
      // The file name only: a folder named "chapter-3" can hold real subtitles.
      if (NOT_SPEECH_URL.test(String(url || '').split(/[?#]/)[0].split('/').pop())) return;
      // A segment of an HLS subtitle stream. Its times are local to the
      // segment; the player maps them and puts the cues in a text track,
      // which path 1 reads with the right times.
      if (/X-TIMESTAMP-MAP=/.test(body.slice(0, 1024))) return;
      const parsed = parseCaptionBody(body);
      if (!parsed) return;
      checkPage();
      if (importedMediaKey === pageKey()) return;
      const before = ui.cueCount;
      for (const cue of parsed.cues) ui.addCue(cue);
      // A file whose lines the panel drops (thumbnails) must not stop the
      // on-screen guess.
      if (ui.cueCount > before) timedCuesKey = lastPageKey;
      console.log('[caps]', parsed.format, 'file parsed:', parsed.cues.length, 'cues');
    }
    shared.onCaptionBody = pushCaptionBody;
    if (typeof shared.takeQueuedCaptionBodies === 'function') {
      for (const file of shared.takeQueuedCaptionBodies()) {
        // One unreadable file must not stop the install.
        try { pushCaptionBody(file.body, file.url); } catch (e) { console.warn('[captions] subtitle file not read', e); }
      }
    }

    // ---- 3) DOM mirror ----
    // The player paints the current cue into `site.domSelector`, optionally
    // into an inner `site.cueSelector`, usually with each line in its own
    // <span>. Timing comes from the video's clock, since the DOM says only
    // "this is on screen now". A site with no `domSelector` gets a guess
    // (guessCaptionBox below).

    // The text of one painted cue. Lines are the player's outermost <span>s,
    // joined with newlines, and never the app's own word spans: the word
    // wrapper turns each word of the painted cue into a .clickable-word span a
    // moment later; reading those as lines too would bring the same cue back a
    // second time with every word repeated on a line of its own.
    function readCueText(cueEl) {
      const isLineSpan = (sp) => {
        if (sp.classList.contains('clickable-word')) return false;
        for (let p = sp.parentElement; p && p !== cueEl; p = p.parentElement) {
          if (p.tagName === 'SPAN') return false;
        }
        return true;
      };
      let text;
      const spans = Array.from(cueEl.querySelectorAll('span')).filter(isLineSpan);
      if (spans.length) {
        const parts = [];
        spans.forEach(sp => {
          const t = (sp.innerText || sp.textContent || '').trim();
          if (t) parts.push(t);
        });
        text = parts.join('\n');
      } else {
        text = (cueEl.innerText || cueEl.textContent || '').trim();
      }
      return text.replace(/[ \t]+/g, ' ').trim();
    }

    // Finding the caption box on a player with no rule.
    // Given a playing video, when an element over or just below the picture,
    // named like a caption box, shows short text that changes twice while the
    // video plays, then that element is the caption box. Player menus are
    // named like this too ("Subtitles: Off"), but their text stands still, and
    // menus, buttons and anything holding controls are skipped outright.
    // The box is known by the caption-like words in its name and by its tag,
    // not by the element itself: some players paint every cue into a new
    // element, and many switch state classes (visible, active) on and off.
    // Only the player's own area is searched.
    const guessCaptionBox = (function () {
      // "texttrack" is THEOplayer's; the rest are the words for subtitles in
      // German, French and Spanish player markup.
      const NAMED = '[class*="caption" i],[class*="subtitle" i],[class*="text-track" i],' +
        '[class*="texttrack" i],[class*="cue" i],[class*="untertitel" i],' +
        '[class*="sous-titre" i],[class*="subtitul" i],[id*="caption" i],[id*="subtitle" i],' +
        '[data-testid*="caption" i],[data-testid*="subtitle" i]';
      const CAPTION_WORD = /caption|subtitle|text-?track|cue|untertitel|sous-titre|subtitul/i;
      const NOT_INSIDE = '.cup-sub-sidebar,[id$="-srt-toggle"],[role="menu"],[role="menubar"],' +
        '[role="listbox"],[role="dialog"],button,select,label,a';
      const NOT_HOLDING = 'video,button,input,select,textarea,[role="menu"],[role="button"]';
      const MAX_TEXT = 300;
      // A locked box not seen for this long while the video plays is
      // forgotten, and the box is learned again.
      const FORGET_MS = 10000;
      let seen = new Map();      // name -> {text, log: [{start, text}]}
      let lockedName = null;
      let box = null;
      let missingSince = 0;
      let lastTime = -1;
      let forKey = null;
      function nameOf(el) {
        const words = [
          ...((el.getAttribute('class') || '').split(/\s+/)),
          el.id || '', el.getAttribute('data-testid') || '',
        ].filter(w => w && CAPTION_WORD.test(w)).sort();
        const parent = el.parentElement;
        return el.tagName + ':' + words.join(' ') + '<' + (parent ? parent.tagName : '');
      }
      function nearVideo(el, vr) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return false;
        return r.left < vr.right && r.right > vr.left &&
          r.top < vr.bottom + vr.height * 0.25 && r.bottom > vr.top;
      }
      function candidates(v, vr) {
        const wrap = findPlayerContainer(v);
        const scope = (wrap && wrap.parentElement) || document;
        const out = [];
        for (const el of scope.querySelectorAll(NAMED)) {
          if (el.closest(NOT_INSIDE) || el.querySelector(NOT_HOLDING)) continue;
          // Ancestors come first in document order; keep the outermost of a
          // nested pair, so a two-line cue is read whole.
          if (out.some(o => o.contains(el))) continue;
          if (!nearVideo(el, vr)) continue;
          out.push(el);
        }
        return out;
      }
      // Returns {box, backlog}: the box to read now, and the lines it showed
      // before it was recognised, so the first cues are not lost.
      return function guess(v) {
        if (forKey !== lastPageKey) {
          forKey = lastPageKey;
          seen = new Map();
          lockedName = null;
          box = null;
        }
        const none = {box: null, backlog: []};
        if (!v) return none;
        const vr = v.getBoundingClientRect();
        const t = v.currentTime;
        const playing = !v.paused && t !== lastTime;
        lastTime = t;
        if (lockedName) {
          if (!(box && box.isConnected && nameOf(box) === lockedName && nearVideo(box, vr))) {
            box = candidates(v, vr).find(el => nameOf(el) === lockedName) || null;
          }
          if (box) { missingSince = 0; return {box, backlog: []}; }
          if (!playing) return none;
          if (!missingSince) missingSince = Date.now();
          else if (Date.now() - missingSince > FORGET_MS) {
            console.log('[caps] lost the caption box; looking again');
            lockedName = null;
            seen = new Map();
          }
          return none;
        }
        // Learn only while the picture moves: a paused overlay says nothing.
        if (!playing || !vr.width || !vr.height) return none;
        for (const el of candidates(v, vr)) {
          const text = readCueText(el);
          if (text.length > MAX_TEXT) continue;
          const name = nameOf(el);
          const rec = seen.get(name) || {text: '', log: []};
          seen.set(name, rec);
          if (!text || text === rec.text) { rec.text = text; continue; }
          rec.text = text;
          // The same words again after a blank ("Captions on", shown twice)
          // are not a change of caption.
          if (rec.log.length && rec.log[rec.log.length - 1].text === text) continue;
          rec.log.push({start: t, text});
          if (rec.log.length < 2) continue;
          lockedName = name;
          box = el;
          missingSince = 0;
          console.log('[caps] guessed the caption box:', name);
          return {box: el, backlog: rec.log};
        }
        return none;
      };
    })();

    (function hookDom() {
      // A player adapter (Spotify) paints no captions over a video.
      if (!site.domSelector && adaptedPlayer) return;
      let lastText = '';
      let lastChangeAt = 0;
      ownSetInterval(() => {
        checkPage();
        if (importedMediaKey === pageKey()) return;
        const v = ui.currentVideo || document.querySelector('video');
        let container;
        if (site.domSelector) {
          container = document.querySelector(site.domSelector);
        } else {
          // Lines from a text track or a subtitle file carry real timings.
          if (timedCuesKey === lastPageKey) return;
          const found = guessCaptionBox(v);
          for (const line of found.backlog) ui.addCue({start: line.start, end: line.start + 3, text: line.text});
          if (found.backlog.length) {
            lastText = found.backlog[found.backlog.length - 1].text;
            lastChangeAt = Date.now();
          }
          container = found.box;
        }
        if (!container) return;
        // Prefer the inner cue element (multiple lines) — fall back to the
        // container itself when the site has no inner wrapper.
        const cueEl = (site.cueSelector && container.querySelector(site.cueSelector)) || container;
        const text = readCueText(cueEl);
        // After moving on to another video, the first empty overlay ends the
        // old video's cue: the same words painted after it are the new
        // video's line ("Okej." closing one episode and opening the next).
        // A cue still showing from before the switch is not read again, and
        // within one video an overlay that blinks keeps its cue.
        if (!text) {
          if (mirrorAfterSwitch) { lastText = ''; mirrorAfterSwitch = false; }
          return;
        }
        if (text === lastText) return;
        lastText = text;
        const now = Date.now();
        if (now - lastChangeAt < 200) return;
        lastChangeAt = now;
        const start = v ? v.currentTime : 0;
        ui.addCue({ start, end: start + 3, text });
      }, 300);
    })();

    // ---- video discovery + split-view auto-toggle ----
    function findPlayerContainer(videoEl) {
      // Walk up from <video> looking for the outermost ancestor that is
      // visually a "player frame" — one whose bottom reaches near the
      // viewport bottom and which contains the video. SVT renders its
      // overlay controls inside this container; shrinking it shrinks the
      // controls with it.
      let best = videoEl;
      let el = videoEl.parentElement;
      let steps = 0;
      while (el && steps < 8) {
        const r = el.getBoundingClientRect();
        const vr = videoEl.getBoundingClientRect();
        // Container is at least as tall as the video and not body/html.
        if (el.tagName === 'BODY' || el.tagName === 'HTML') break;
        if (r.height >= vr.height && r.width >= vr.width) best = el;
        el = el.parentElement;
        steps++;
      }
      return best;
    }
    let lastMarked = null;
    updateSpotifyControls();
    if (adaptedPlayer) ownSetInterval(() => {
      // Spotify can switch tracks without navigating. Clear the old replay
      // state before polling the new clock, even while browsing another page.
      checkPage();
      adaptedPlayer.poll();
    }, 250);
    ownSetInterval(() => {
      checkPage();
      restoreDownload();
      const v = getPlayer();
      if (v) ui.setVideoElement(v);
      const want = adaptedPlayer ? (spotifyPanelOpen ?? isWatchPage())
        : site.id === 'youtube' ? isWatchPage() && (spotifyPanelOpen ?? true)
          // A video that appeared after load may be an ad or a feed preview:
          // open the panel there only once it has lines.
          : isWatchPage() && !!v && (!lateVideo || ui.cueCount > 0);
      if (want) ui.buildSidebar();
      ui.setSplit(want);
      if (youtubeLayout) youtubeLayout.update();
      updateSpotifyControls();
      if (want && v && !adaptedPlayer && !youtubeLayout) {
        const wrap = findPlayerContainer(v);
        if (wrap && wrap !== lastMarked) {
          if (lastMarked) lastMarked.classList.remove('cup-shrink-target');
          wrap.classList.add('cup-shrink-target');
          lastMarked = wrap;
          console.log('[caps] shrink target =', wrap.tagName, wrap.className || '(no class)');
        }
      } else if (!want && lastMarked) {
        lastMarked.classList.remove('cup-shrink-target');
        lastMarked = null;
      }
      // Pump textTracks periodically — SVT may swap them on next-episode.
      pumpTextTracks();
    }, 1000);

    console.log('Cupitor caption capture installed v' + CAPS_VERSION + ' (site=', site.id, 'host=', host, ')');
  })();
