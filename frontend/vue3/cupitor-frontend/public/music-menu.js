// An accessible popover menu: a button that shows or hides a panel.
// Escape (with focus on the button or in the panel), a click outside and focus moving elsewhere close it, focus goes back to the button, and the arrow keys move between the panel's
// focusable items (a text field or a select keeps its own arrow keys).
let menuCount = 0;
const FOCUSABLE = 'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
// Visible means it has a box: CSS-hidden items (display:none, here or in an ancestor) are skipped too.
const isVisible = (el) => !el.disabled && !el.hidden && !el.closest('[hidden]') && el.type !== 'hidden' && el.getClientRects().length > 0;

export function createMenu({ button, panel, label = button.textContent.trim() }) {
  const doc = button.ownerDocument;
  if (!panel.id) panel.id = 'menu-panel-' + (++menuCount);
  button.setAttribute('aria-haspopup', 'true');
  button.setAttribute('aria-controls', panel.id);
  button.setAttribute('aria-expanded', 'false');
  panel.setAttribute('role', 'group');
  if (!panel.hasAttribute('aria-label')) panel.setAttribute('aria-label', label);
  panel.hidden = true;

  const items = () => [...panel.querySelectorAll(FOCUSABLE)].filter(isVisible);
  const isOpen = () => !panel.hidden;

  const onDocumentClick = (e) => {
    if (panel.contains(e.target) || button.contains(e.target)) return;
    api.close();
  };
  const onPanelKeydown = (e) => {
    if (onEscape(e)) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const t = e.target;
    if (t.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, select')) return;
    const list = items();
    if (!list.length) return;
    const at = list.indexOf(t);
    const next = e.key === 'ArrowDown' ? (at + 1) % list.length : (at <= 0 ? list.length - 1 : at - 1);
    e.preventDefault();
    list[next].focus();
  };
  // Escape closes the menu only when focus is on its button or inside its panel; the event stops there.
  const onEscape = (e) => {
    if (e.key !== 'Escape' || !isOpen()) return false;
    e.preventDefault();
    e.stopPropagation();
    api.close({ focus: true });
    return true;
  };
  const onButtonKeydown = (e) => {
    if (onEscape(e)) return;
    if (e.key !== 'ArrowDown' || isOpen()) return;
    e.preventDefault();
    api.open();
  };
  // Focus moving to something outside the menu closes it and leaves the focus where it went.
  const onFocusOut = (e) => {
    const to = e.relatedTarget;
    if (!to || to.nodeType !== 1 || panel.contains(to) || button.contains(to)) return;
    api.close();
  };

  const api = {
    open() {
      if (isOpen()) return;
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      doc.addEventListener('click', onDocumentClick);
      const first = items()[0];
      if (first) first.focus();
    },
    close({ focus = false } = {}) {
      if (!isOpen()) return;
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      doc.removeEventListener('click', onDocumentClick);
      if (focus) button.focus();
    },
    isOpen,
  };

  button.addEventListener('click', () => { isOpen() ? api.close() : api.open(); });
  button.addEventListener('keydown', onButtonKeydown);
  button.addEventListener('focusout', onFocusOut);
  panel.addEventListener('focusout', onFocusOut);
  panel.addEventListener('keydown', onPanelKeydown);
  return api;
}
