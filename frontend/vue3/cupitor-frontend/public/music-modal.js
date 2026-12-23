// Modal overlays: while one is shown, Tab and Shift+Tab stay inside it and Escape closes it, wherever focus is.
// Call openModal(overlay, { close }) when the overlay is shown; call the returned function when it is hidden.
// With several modals open, only the most recently opened one reacts.
const FOCUSABLE = 'button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
const stack = [];
let listening = false;

const focusables = (overlay) => [...overlay.querySelectorAll(FOCUSABLE)]
  .filter((el) => !el.disabled && !el.closest('[hidden]') && el.type !== 'hidden' && el.getClientRects().length > 0);

function onKeydown(e) {
  const top = stack[stack.length - 1];
  if (!top || e.defaultPrevented) return;
  const { overlay, close } = top;
  if (e.key === 'Escape') {
    e.preventDefault();
    close();
    return;
  }
  if (e.key !== 'Tab') return;
  const items = focusables(overlay);
  if (!items.length) { e.preventDefault(); overlay.focus(); return; }
  const first = items[0], last = items[items.length - 1];
  const doc = overlay.ownerDocument;
  const inside = overlay.contains(doc.activeElement);
  if (!inside || (e.shiftKey && (doc.activeElement === first || doc.activeElement === overlay))) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
}

export function openModal(overlay, { close }) {
  if (!listening) { overlay.ownerDocument.addEventListener('keydown', onKeydown); listening = true; }
  const entry = { overlay, close };
  stack.push(entry);
  return () => { const at = stack.indexOf(entry); if (at >= 0) stack.splice(at, 1); };
}
