// A tool drawer: a row of tabs over panels, one panel shown at a time.
//
// A panel that is a <details> is opened and closed through its `open` property, so its own `toggle`
// listeners run as if the user had clicked its summary. Any other panel is shown or hidden. The drawer
// follows its panels too: a <details> opened or closed by other code brings the drawer to match.
//
// The host element receives a header (tablist and close button), the panels and a resize handle.
// Escape closes the drawer when focus is inside it and no modal overlay (aria-modal="true") or popover marked data-owns-escape is showing;
// such an element owns Escape. The close button and Escape return focus to the opener.
// Where `sheetQuery` (a media query) matches, the drawer is a bottom sheet: its handle sits on the top edge and drags
// vertically, setting `--sheet-h` on the host (at most `sheetMaxRatio` of the window height, at least `sheetMin` px).
// Dragging the handle below `sheetMin` closes the sheet. The handle only resizes or closes; there is no momentum.
//
// The host emits `drawerchange` (detail.tab: the open tab id or null) whenever the shown tab changes.
let drawerCount = 0;
const readStore = (key) => { try { return key ? window.localStorage.getItem(key) : null; } catch (e) { return null; } };
const writeStore = (key, value) => { try { if (key) window.localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ } };
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function createDrawer({ host, tabs, storageKey = null, widthKey = null, opener = null,
  minWidth = 280, maxWidth = 720, defaultWidth = 380, restore = true,
  sheetQuery = null, sheetMin = 120, sheetMaxRatio = 0.7 }) {
  const doc = host.ownerDocument;
  const uid = ++drawerCount;
  let current = null;
  let last = tabs[0] ? tabs[0].id : null;

  host.hidden = true;
  host.setAttribute('role', 'region');
  if (!host.hasAttribute('aria-label')) host.setAttribute('aria-label', 'Tools');
  if (!host.id) host.id = 'drawer-' + uid;

  const handle = doc.createElement('div');
  handle.className = 'drawer-resize';
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', 'Resize the tools drawer');
  handle.tabIndex = 0;
  const head = doc.createElement('div');
  head.className = 'drawer-head';
  const tablist = doc.createElement('div');
  tablist.className = 'drawer-tabs';
  tablist.setAttribute('role', 'tablist');
  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'drawer-close';
  closeBtn.textContent = '✕';
  closeBtn.title = 'Close the tools drawer';
  closeBtn.setAttribute('aria-label', 'Close the tools drawer');
  head.append(tablist, closeBtn);
  const body = doc.createElement('div');
  body.className = 'drawer-body';
  host.append(handle, head, body);

  const entries = tabs.map((tab) => {
    const button = tab.button || doc.createElement('button');
    if (!tab.button) { button.type = 'button'; button.textContent = tab.label; }
    if (!button.id) button.id = `drawer-${uid}-tab-${tab.id}`;
    if (!tab.panel.id) tab.panel.id = `drawer-${uid}-panel-${tab.id}`;
    button.removeAttribute('aria-pressed');
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', tab.panel.id);
    tab.panel.setAttribute('role', 'tabpanel');
    tab.panel.setAttribute('aria-labelledby', button.id);
    tablist.appendChild(button);
    body.appendChild(tab.panel);
    return { id: tab.id, button, panel: tab.panel, details: tab.panel.tagName === 'DETAILS' };
  });
  const entryOf = (id) => entries.find((e) => e.id === id) || null;

  const applyWidth = (px) => { host.style.width = clamp(Math.round(px), minWidth, maxWidth) + 'px'; };
  const savedWidth = Number(readStore(widthKey));
  applyWidth(savedWidth > 0 ? savedWidth : defaultWidth);

  // Shows one tab (or none). Panels that are being closed go first, so their close effects run before
  // the new panel's open effects.
  function show(id) {
    current = entryOf(id) ? id : null;
    if (current) last = current;
    for (const e of entries) {
      const on = e.id === current;
      e.button.setAttribute('aria-selected', String(on));
      e.button.tabIndex = on || (!current && e === entries[0]) ? 0 : -1;
      if (e.details) { if (!on && e.panel.open) e.panel.open = false; }
      else if (!on) e.panel.hidden = true;
    }
    const target = entryOf(current);
    if (target) { if (target.details) target.panel.open = true; else target.panel.hidden = false; }
    host.hidden = !current;
    if (opener) opener.setAttribute('aria-expanded', String(!!current));
    host.dispatchEvent(new CustomEvent('drawerchange', { detail: { tab: current } }));
  }
  const remember = () => writeStore(storageKey, current || '');

  const api = {
    open(id, { focus = false } = {}) {
      const target = entryOf(id);
      if (!target) return;
      show(id);
      remember();
      if (focus) target.button.focus();
    },
    close({ focus = false } = {}) {
      if (!current) return;
      show(null);
      remember();
      if (focus && opener) opener.focus();
    },
    current: () => current,
    // Re-opens the tab saved in storage. Pages call this once the piece has rendered.
    restore() {
      const saved = readStore(storageKey);
      if (saved && entryOf(saved)) show(saved);
    },
  };

  for (const e of entries) {
    e.button.addEventListener('click', () => api.open(e.id, { focus: true }));
    if (e.details) {
      e.panel.addEventListener('toggle', () => {
        if (!body.contains(e.panel)) return;   // a panel hosted elsewhere (moved out by the page) is not the drawer's to follow
        if (e.panel.open && current !== e.id) { show(e.id); remember(); }
        else if (!e.panel.open && current === e.id) { show(null); remember(); }
      });
    }
  }
  tablist.addEventListener('keydown', (ev) => {
    const shown = entries.filter((e) => !e.button.hidden);   // a tab that is not offered is skipped
    const at = shown.findIndex((e) => e.button === doc.activeElement);
    if (at < 0) return;
    const to = { ArrowRight: (at + 1) % shown.length, ArrowLeft: (at - 1 + shown.length) % shown.length,
      Home: 0, End: shown.length - 1 }[ev.key];
    if (to === undefined) return;
    ev.preventDefault();
    api.open(shown[to].id, { focus: true });
  });
  closeBtn.addEventListener('click', () => api.close({ focus: true }));
  // A modal overlay, or a popover marked data-owns-escape, that is showing keeps Escape for itself.
  const modalOpen = () => [...doc.querySelectorAll('[aria-modal="true"], [data-owns-escape]')]
    .some((el) => !el.hidden && !el.closest('[hidden]') && doc.defaultView.getComputedStyle(el).display !== 'none');
  host.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || !current || modalOpen()) return;
    ev.preventDefault();
    ev.stopPropagation();
    api.close({ focus: true });
  });
  if (opener) {
    opener.setAttribute('aria-controls', host.id);
    opener.setAttribute('aria-expanded', 'false');
    opener.addEventListener('click', () => {
      if (current) api.close();
      else api.open(last, { focus: true });
    });
  }

  // The left edge resizes the drawer (the top edge, for a bottom sheet). The width is saved when the drag or key press ends.
  const sheetMq = sheetQuery && doc.defaultView.matchMedia ? doc.defaultView.matchMedia(sheetQuery) : null;
  const isSheet = () => !!sheetMq && sheetMq.matches;
  const sheetLimit = () => Math.round((doc.defaultView.innerHeight || 800) * sheetMaxRatio);
  const setSheet = (px) => host.style.setProperty('--sheet-h', clamp(Math.round(px), sheetMin, sheetLimit()) + 'px');
  const heightNow = () => host.getBoundingClientRect().height;
  const syncHandle = () => {
    handle.setAttribute('aria-orientation', isSheet() ? 'horizontal' : 'vertical');
    handle.setAttribute('aria-label', isSheet() ? 'Resize the tools sheet' : 'Resize the tools drawer');
  };
  syncHandle();
  if (sheetMq) sheetMq.addEventListener('change', syncHandle);
  const widthLimit = () => Math.min(maxWidth, Math.max(minWidth, (doc.defaultView.innerWidth || maxWidth) - 80));
  let drag = null;
  const widthNow = () => host.getBoundingClientRect().width || parseFloat(host.style.width) || defaultWidth;
  handle.addEventListener('pointerdown', (ev) => {
    drag = { x: ev.clientX, y: ev.clientY, w: widthNow(), h: heightNow(), sheet: isSheet() };
    try { handle.setPointerCapture(ev.pointerId); } catch (e) { /* not captured */ }
    ev.preventDefault();
  });
  handle.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    if (drag.sheet) drag.to = drag.h + (drag.y - ev.clientY);
    if (drag.sheet) setSheet(drag.to);
    else host.style.width = clamp(drag.w + (drag.x - ev.clientX), minWidth, widthLimit()) + 'px';
  });
  const endDrag = () => {
    if (!drag) return;
    const was = drag;
    drag = null;
    if (was.sheet) {
      if (was.to !== undefined && was.to < sheetMin) { host.style.removeProperty('--sheet-h'); api.close({ focus: true }); }
      return;
    }
    writeStore(widthKey, String(Math.round(parseFloat(host.style.width))));
  };
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);
  handle.addEventListener('keydown', (ev) => {
    if (isSheet()) {
      const up = { ArrowUp: 24, ArrowDown: -24 }[ev.key];
      if (!up) return;
      ev.preventDefault();
      setSheet(heightNow() + up);
      return;
    }
    const step = { ArrowLeft: 24, ArrowRight: -24 }[ev.key];
    if (!step) return;
    ev.preventDefault();
    host.style.width = clamp(widthNow() + step, minWidth, widthLimit()) + 'px';
    writeStore(widthKey, String(Math.round(parseFloat(host.style.width))));
  });

  show(null);
  if (restore) api.restore();
  return api;
}
