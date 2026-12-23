// An accessible popover menu: a button that shows or hides a panel.
// Escape and a click outside close it, focus goes back to the button, and the arrow keys move between the panel's
// focusable items (a text field or a select keeps its own arrow keys).
let menuCount = 0;
const FOCUSABLE = 'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
const openMenus = new Set();
let documentWired = false;

const isVisible = (el) => !el.disabled && !el.hidden && !el.closest('[hidden]') && el.type !== 'hidden';

// A document-level listener shared by every menu: Escape closes the innermost open menu and stops there.
function wireDocument(doc) {
  if (documentWired) return;
  documentWired = true;
  doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !openMenus.size) return;
    const last = [...openMenus].pop();
    e.preventDefault();
    e.stopPropagation();
    last.close({ focus: true });
  }, true);
}

export function createMenu({ button, panel, label = button.textContent.trim() }) {
  const doc = button.ownerDocument;
  wireDocument(doc);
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
  const onButtonKeydown = (e) => {
    if (e.key !== 'ArrowDown' || isOpen()) return;
    e.preventDefault();
    api.open();
  };

  const api = {
    open() {
      if (isOpen()) return;
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      openMenus.add(api);
      doc.addEventListener('click', onDocumentClick);
      const first = items()[0];
      if (first) first.focus();
    },
    close({ focus = false } = {}) {
      if (!isOpen()) return;
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      openMenus.delete(api);
      doc.removeEventListener('click', onDocumentClick);
      if (focus) button.focus();
    },
    isOpen,
  };

  button.addEventListener('click', () => { isOpen() ? api.close() : api.open(); });
  button.addEventListener('keydown', onButtonKeydown);
  panel.addEventListener('keydown', onPanelKeydown);
  return api;
}
