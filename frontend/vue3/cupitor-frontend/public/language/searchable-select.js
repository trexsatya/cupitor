// A drop-down whose list grows with the learner's data (categories,
// playlists, maps, voices, languages…) gets a search box: the page's select2.
// The code that owns the <select> keeps treating it as a plain <select>:
// setting .value or .selectedIndex, jQuery's .val(), replacing its options,
// disabling it and listening for 'change' all keep working.
//
// Where select2 isn't loaded (tests, other pages), the <select> stays as it is.

const ENHANCED = Symbol('cupitorSearchable')
const PATCHED = Symbol('cupitorSearchablePatched')
const PLACED = Symbol('cupitorSearchablePlaced')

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

// Makes [select] searchable. Its list opens inside the native <dialog> it
// sits in: such a dialog is drawn above the page, so a list attached to the
// page would open behind it. Anywhere else, jQuery UI dialogs included, the
// list opens on the page, above everything: a jQuery UI dialog cuts off
// whatever spills past its edges, and its list would be hidden.
// Returns whether it is searchable.
export function makeSearchable(select, { parent, width = '100%', placeholder, allowClear = false, minimumResultsForSearch = 0, dropdownCssClass } = {}) {
  const $ = jquery()
  if (!$ || !select || select.tagName !== 'SELECT') return false
  if (select[ENHANCED]) return true
  // [parent]: the dialog, for a select built before it is placed in it.
  const host = (parent || select).closest('dialog')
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
  labelsOpenSearchBox($)
  placeInScrolledDialogs($)
  modalDialogsLetListsIn($)
  return true
}

// A modal jQuery UI dialog takes focus back from anything outside it, and
// the list of a select in it opens on the page: its search field could not
// be typed in. The dialog lets the lists in.
function modalDialogsLetListsIn($) {
  const dialog = $.ui?.dialog?.prototype
  if (!dialog?._allowInteraction || dialog[PATCHED]) return
  dialog[PATCHED] = true
  const allow = dialog._allowInteraction
  dialog._allowInteraction = function (event) {
    return !!$(event.target).closest('.select2-dropdown').length || allow.call(this, event)
  }
}

// A click on a searchable select's <label> (the box itself often sits inside
// it) would also go to the hidden select: Safari and the app's web view then
// open the native list over the search box, and focus leaves the search
// field. The click opens the search box instead.
const LABELS = Symbol('cupitorSearchableLabels')
function labelsOpenSearchBox($) {
  if (document[LABELS]) return
  document[LABELS] = true
  document.addEventListener('click', event => {
    const label = event.target?.closest?.('label')
    const select = label?.control
    if (!select?.[ENHANCED] || event.target === select) return
    event.preventDefault()
    const box = $(select).data('select2')
    if (!box || select.disabled || box.$container[0].contains(event.target)) return
    if (!box.isOpen()) $(select).select2('open')
  }, true)
}

// Where select2 places an open list, corrected three ways:
// - A list below its box stays below when the window gets shorter while it
//   is open. On a phone the keyboard comes up for the search field and takes
//   the room below, and select2 moved the list above its box, away from the
//   finger, mid-typing. Each open picks its side afresh, as select2 does.
// - select2 leaves out how far the element the list is attached to has
//   scrolled: in a scrolled dialog the list opened away from its box. The
//   list is moved by that scroll, and by the element's border, which select2
//   also counts as inside.
// - A list never runs past the window's right edge.
function placeInScrolledDialogs($) {
  const AttachBody = $.fn.select2.amd?.require?.('select2/dropdown/attachBody')
  if (!AttachBody || AttachBody.prototype[PATCHED]) return
  AttachBody.prototype[PATCHED] = true
  const show = AttachBody.prototype._showDropdown
  AttachBody.prototype._showDropdown = function (...args) {
    // select2 keeps the last open's side on the reused list: start afresh.
    this[PLACED] = null
    return show.apply(this, args)
  }
  const position = AttachBody.prototype._positionDropdown
  AttachBody.prototype._positionDropdown = function () {
    const dropdown = this.$dropdown[0]
    const placed = this[PLACED]
    position.call(this)
    const list = this.$dropdownContainer[0]
    const top = () => parseFloat(list.style.top) || 0
    const left = () => parseFloat(list.style.left) || 0
    const above = dropdown.classList.contains('select2-dropdown--above')
    if (placed?.below && above && window.innerHeight < placed.windowHeight) {
      for (const [el, name] of [[dropdown, 'select2-dropdown'], [this.$container[0], 'select2-container']]) {
        el.classList.replace(`${name}--above`, `${name}--below`)
      }
      // select2 put the list's bottom at the box's top; below starts at the box's bottom.
      list.style.top = top() + this.$dropdown.outerHeight(false) + this.$container.outerHeight(false) + 'px'
    } else {
      // select2's own choice, at this window height.
      this[PLACED] = { below: !above, windowHeight: window.innerHeight }
    }
    let $parent = this.$dropdownParent
    if ($parent.css('position') === 'static') $parent = $parent.offsetParent()
    const parent = $parent[0]
    if (parent && parent !== document.body && parent !== document.documentElement) {
      list.style.top = top() + parent.scrollTop - parent.clientTop + 'px'
      list.style.left = left() + parent.scrollLeft - parent.clientLeft + 'px'
    }
    const edge = dropdown.getBoundingClientRect()
    const over = edge.right - document.documentElement.clientWidth
    if (over > 0) list.style.left = left() - Math.min(over, Math.max(0, edge.left)) + 'px'
  }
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
