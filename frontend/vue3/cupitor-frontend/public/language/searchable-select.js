// A drop-down whose list grows with the learner's data (categories,
// playlists, maps, voices, languages…) gets a search box: the page's select2.
// The code that owns the <select> keeps treating it as a plain <select>:
// setting .value or .selectedIndex, jQuery's .val(), replacing its options,
// disabling it and listening for 'change' all keep working.
//
// Where select2 isn't loaded (tests, other pages), the <select> stays as it is.

const ENHANCED = Symbol('cupitorSearchable')
const PATCHED = Symbol('cupitorSearchablePatched')

// Typing "a" must not find "ä": in Swedish they are different letters. Plain
// case-insensitive substring, through option groups.
export function letterExactMatcher(params, data) {
  const term = String(params?.term ?? '').trim().toLowerCase()
  if (!term) return data
  if (data.children && data.children.length) {
    const children = data.children.map(child => letterExactMatcher(params, child)).filter(Boolean)
    return children.length ? { ...data, children } : null
  }
  if (typeof data.text !== 'string') return null
  return data.text.toLowerCase().includes(term) ? data : null
}

// Whether the select is already made searchable by makeSearchable.
export const isSearchable = select => !!select?.[ENHANCED]

function jquery() {
  const $ = typeof window !== 'undefined' ? window.jQuery : null
  return $ && $.fn && typeof $.fn.select2 === 'function' ? $ : null
}

// Tells select2 alone that the value changed. jQuery would also run the
// select's own onchange (and its parents', on the way up); code that sets the
// value did not choose anything, and an onchange that sets it back would loop.
function refreshBox($, select) {
  const { onchange } = select
  select.onchange = null
  try { $(select).triggerHandler('change.select2') } finally { select.onchange = onchange }
}

// select2 shows the chosen option only when told; code that sets the value
// doesn't tell it. Refresh a searchable select on every way its value is set:
// the .value and .selectedIndex setters (patched once, for searchable selects
// only) and jQuery's .val().
function refreshOnValueChange($) {
  if (HTMLSelectElement.prototype[PATCHED]) return
  HTMLSelectElement.prototype[PATCHED] = true
  for (const prop of ['value', 'selectedIndex']) {
    const native = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop)
    Object.defineProperty(HTMLSelectElement.prototype, prop, {
      configurable: true,
      enumerable: native.enumerable,
      get() { return native.get.call(this) },
      set(value) {
        native.set.call(this, value)
        const jq = this[ENHANCED] && jquery()
        if (jq) refreshBox(jq, this)
      },
    })
  }
  if (!$.valHooks?.select) return
  const set = $.valHooks.select.set
  $.valHooks.select.set = function (elem, value) {
    const result = set.call(this, elem, value)
    if (elem[ENHANCED]) refreshBox($, elem)
    return result
  }
}

// Whether a jQuery handler heard select2's change: one on the select, or on
// a parent (directly, or delegated with a selector the select matches).
function jqueryHeard($, select) {
  for (let node = select; node; node = node.parentNode) {
    const handlers = ($._data(node, 'events') || {}).change || []
    if (handlers.some(handler => handler.namespace !== 'select2'
      && (!handler.selector || (node !== select && select.matches(handler.selector))))) return true
  }
  return false
}

// select2 reports a choice with jQuery's trigger('change'), which runs jQuery
// handlers and the select's own onchange/oninput, but not addEventListener
// listeners. Pass it on as a real event for those, unless jQuery handlers
// heard it already (they would hear it twice). The select's own on-handlers
// have run, so they sit out the real event.
function passOnChoices($, select) {
  $(select).on('select2:select select2:unselect select2:clear', () => {
    if (jqueryHeard($, select)) return
    const { onchange, oninput } = select
    select.onchange = select.oninput = null
    try {
      select.dispatchEvent(new Event('input', { bubbles: true }))
      select.dispatchEvent(new Event('change', { bubbles: true }))
    } finally {
      select.onchange = onchange
      select.oninput = oninput
    }
  })
}

// Makes [select] searchable. Its list opens inside the dialog it sits in: a
// native <dialog> is drawn above the page, so a list attached to the page
// would open behind it. Returns whether it is searchable.
export function makeSearchable(select, { parent, width = '100%', placeholder, allowClear = false, minimumResultsForSearch = 0, dropdownCssClass } = {}) {
  const $ = jquery()
  if (!$ || !select || select.tagName !== 'SELECT') return false
  if (select[ENHANCED]) return true
  // [parent]: the dialog, for a select built before it is placed in it.
  const host = parent || select.closest('dialog, .ui-dialog')
  const $select = $(select)
  $select.select2({
    width,
    matcher: letterExactMatcher,
    minimumResultsForSearch,
    ...(host ? { dropdownParent: $(host) } : {}),
    ...(placeholder ? { placeholder } : {}),
    ...(allowClear ? { allowClear } : {}),
    ...(dropdownCssClass ? { dropdownCssClass } : {}),
  })
  select[ENHANCED] = true
  refreshOnValueChange($)
  passOnChoices($, select)
  followVisibility($, select)
  return true
}

// Code that shows or hides the select (jQuery's .show()/.hide(), hidden)
// shows or hides the search box in its place.
function followVisibility($, select) {
  const container = $(select).data('select2')?.$container?.[0]
  if (!container) return
  const sync = () => { container.style.display = select.hidden || select.style.display === 'none' ? 'none' : '' }
  sync()
  new MutationObserver(sync).observe(select, { attributes: true, attributeFilter: ['style', 'hidden'] })
}
