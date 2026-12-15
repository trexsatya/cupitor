import { installCardSelectionSearch } from './card-selection-search.js';

// Chrome is transient; the learning content and section sizes never change.
export function createStudyChrome({ render, blocked, idleMs = 3000, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let active = false, timer = null, visible = true;
  const cancel = () => { if (timer != null) clearTimer(timer); timer = null; };
  const schedule = (delay = idleMs) => {
    cancel();
    if (!active) return;
    timer = setTimer(() => {
      timer = null;
      if (blocked()) { schedule(300); return; }
      visible = false; render(false);
    }, delay);
  };
  const show = () => { visible = true; render(true); schedule(); };
  return {
    activate() { active = true; show(); },
    deactivate() { active = false; cancel(); visible = true; render(true); },
    show,
    isVisible: () => visible,
  };
}

// Controls that stay on screen while the rest of the chrome fades. A press on
// one of these is a real press: it is never taken as the tap that wakes the
// chrome, so its click is not swallowed.
export const PERSISTENT_CONTROLS = '#practiceMode .practice-unflip,#practiceMode .practice-ctx-ctrl,#practiceMode .practice-play.practice-keep-visible,#practiceMode .practice-rec-bar,#practiceMode .practice-notation,#notationPanel';

export function installStudyChrome() {
  let selectionSearch = null;
  const body = document.body;
  const wake = document.createElement('button');
  wake.id = 'studyControlsWakeSurface'; wake.type = 'button'; wake.hidden = true;
  wake.setAttribute('aria-label', 'Show playback controls');
  body.appendChild(wake);
  const viewNow = () => body.classList.contains('practice-mode') ? 'practice' : body.classList.contains('rec-playing') ? 'player' : null;
  const shown = el => !!el && !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  let view = null, pointer = null, keyboard = false, swallow = null, releaseTimer = null, ignoreDoubleUntil = 0;
  const persistentControls = PERSISTENT_CONTROLS;
  const controls = '#recPlayingBanner,#recPlayingTransport,#recPlayingMinimizeBtn,#recPlayingCloseBtn,#practiceMode .practice-topbar,#practiceMode .practice-nav,#practiceMode .practice-ctx-ctrl,#practiceMode .practice-rec-bar,#practiceAudio,#recPlayingAudio,#studyMediaDivider';
  const blocked = () => {
    if (selectionSearch?.hasSelection() || pointer || body.classList.contains('study-resizing')) return true;
    if ([...document.querySelectorAll('.ui-dialog:not(.behind-study-view),dialog[open],#mediaControlPanel,#practiceMode .practice-info-panel,#practiceMode .practice-settings-panel,#recPlayingBanner.rec-pb-expanded')].some(shown)) return true;
    if (document.querySelector('#practiceMode .prec-toggle.on')) return true;
    const focus = document.activeElement;
    // Native speed/volume menus live in closed browser controls (or a
    // cross-origin video frame). Keep them usable until focus moves away.
    return shown(focus) && (focus.matches('input,textarea,select,audio,video,[contenteditable="true"]') ||
      (focus.matches('iframe') && !!focus.closest('#mediaContainer')) ||
      (keyboard && !!focus.closest(controls)));
  };
  const coverVideo = () => {
    const media = document.getElementById('mediaContainer');
    // Touch browsers dispatch their compatibility click after pointerup. Keep
    // the surface in place until that click is consumed, or it can hit the
    // cross-origin player after the controls have already reappeared.
    wake.hidden = !view || (chrome.isVisible() && !swallow?.video) || !shown(media);
    if (wake.hidden) return;
    const r = media.getBoundingClientRect();
    Object.assign(wake.style, { left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px' });
  };
  const chrome = createStudyChrome({ blocked, render: visible => {
    body.classList.toggle('study-controls-hidden', !!view && !visible);
    coverVideo();
    // Android's dialog1 bridge also updates cross-origin YouTube frames.
    // An absent or unavailable host must not interrupt the web controls.
    try { window.CupitorYouTubeControls?.setVisible(visible); } catch (_) {}
  } });
  const update = () => {
    const next = viewNow();
    if (next !== view) {
      view = next; pointer = null; swallow = null; clearTimeout(releaseTimer);
      if (view) chrome.activate(); else chrome.deactivate();
    } else coverVideo();
  };
  selectionSearch = installCardSelectionSearch({ onChange: () => chrome.show() });
  new MutationObserver(update).observe(body, { attributes: true, attributeFilter: ['class'], childList: true });
  window.addEventListener('resize', coverVideo);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', coverVideo);
  document.addEventListener('pointerdown', event => {
    if (!view || event.button !== 0 || event.target.closest('.ui-dialog, dialog[open]')) return;
    keyboard = false;
    // Desktop users must be able to select/copy a manual card even after
    // the transport controls have faded. Consuming the first mouse click as
    // a "wake tap" also suppresses the following dblclick selection.
    // Preserve the original wake-tap behavior for touch and non-text areas.
    const selectingManualText = event.pointerType === 'mouse' &&
      !!event.target.closest('#practiceMode .practice-manual-text');
    if (selectingManualText) {
      ignoreDoubleUntil = 0;
      swallow = null;
      clearTimeout(releaseTimer);
      coverVideo();
    }
    const persistent = selectingManualText || !!event.target.closest(persistentControls);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, hidden: !chrome.isVisible() && !persistent, persistent, moved: false, view };
    if (!pointer.hidden && !persistent) chrome.show();
  }, true);
  document.addEventListener('pointermove', event => {
    if (pointer && pointer.id === event.pointerId && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 10) pointer.moved = true;
  }, true);
  document.addEventListener('pointerup', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    const tap = pointer; pointer = null;
    if (tap.view !== view || tap.persistent) return;
    if (tap.moved) { if (!tap.hidden) chrome.show(); return; }
    if (tap.hidden) {
      const pending = swallow = { x: event.clientX, y: event.clientY, until: Date.now() + 700, video: event.target === wake };
      clearTimeout(releaseTimer);
      releaseTimer = setTimeout(() => { if (swallow === pending) { swallow = null; coverVideo(); } }, 700);
      ignoreDoubleUntil = Date.now() + 700;
    }
    chrome.show();
  }, true);
  document.addEventListener('pointercancel', () => { const visible = pointer && !pointer.hidden && !pointer.persistent; pointer = null; if (visible) chrome.show(); }, true);
  document.addEventListener('click', event => {
    if (!view || !swallow || !event.isTrusted || event.detail === 0) return;
    const pending = swallow; swallow = null; clearTimeout(releaseTimer); coverVideo();
    if (Date.now() <= pending.until && Math.hypot(event.clientX - pending.x, event.clientY - pending.y) < 20) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);
  document.addEventListener('dblclick', event => {
    if (view && event.target.closest('#practiceMode .practice-card') && Date.now() < ignoreDoubleUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('keydown', event => {
    if (!view) return;
    // Enter/Space on a persistent button activate it without waking chrome.
    if ((event.key === 'Enter' || event.key === ' ') && event.target.closest(persistentControls)) return;
    keyboard = true; chrome.show();
  }, true);
  wake.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); chrome.show(); }
  });
  wake.addEventListener('click', () => chrome.show());
  update();
  return chrome;
}
