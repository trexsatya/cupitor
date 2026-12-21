// Graphical overview of a practice log, shared by the language page and the music page.
//
// The model part is pure (no DOM). Rows are the common shape both pages are mapped to:
//   { week, weekLabel, weekShort, weekNo, item, status, percent, custom: [{ name, value, status }] }
//   week       sortable key ('2026-W50', '2026-12-08')
//   weekLabel  text for tooltips and screen readers ('Week 50 (8–14 Dec)')
//   weekShort  column / row label; a space splits it over two lines ('Dec 8')
//   weekNo     whole number that grows by 1 per calendar week (see weekOrdinal), used for streaks
//   status     'done' | 'progress' | 'planned' | 'skipped'
//   percent    0..100 or null
//   userItem   true for an item the user added (language page); goal, notes: text shown on tap
//   measure    { progress, target, unitLabel, percent } or null (language page)
// renderOverview(container, model or (group) => model, { doc }) draws the model with plain DOM and inline SVG.

import { hasPracticeLogEntry, practiceLogMeasure, practiceWeekDates, PRACTICE_LOG_DEFAULT_ITEMS } from './language/practice-log.js'

export const STATUS_ORDER = ['done', 'progress', 'planned', 'skipped']
export const STATUS_LABEL = { done: 'done', progress: 'in progress', planned: 'planned', skipped: 'skipped' }
const STATUS_TITLE = { done: 'Done', progress: 'In progress', planned: 'Planned', skipped: 'Skipped' }

const MS_DAY = 86400000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// Whole number of the calendar week a day (days since 1970-01-01) falls in; Monday starts a week.
export function weekOrdinal(days) { return Math.floor((days + 3) / 7) }
function daysOf(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / MS_DAY) }
function dateOrdinal(date) { return weekOrdinal(daysOf(date.getFullYear(), date.getMonth() + 1, date.getDate())) }

// ---------- numbers in custom field values ----------

// "92" -> 92, "92 bpm" -> 92, "1,5" -> 1.5, "" or "Bb major" -> null.
export function parseNumber(value) {
  const m = /^\s*([-+]?\d+(?:[.,]\d+)?)/.exec(String(value == null ? '' : value))
  return m ? Number(m[1].replace(',', '.')) : null
}

function unitOf(value) {
  const m = /^\s*[-+]?\d+(?:[.,]\d+)?\s*(.*?)\s*$/.exec(String(value == null ? '' : value))
  return m ? m[1] : ''
}

// ---------- model ----------

const RANK = { done: 3, progress: 2, planned: 1, skipped: 0 }
const isActive = status => status === 'done' || status === 'progress'

function pickCell(rows) {
  let best = rows[0]
  for (const r of rows) if (RANK[r.status] > RANK[best.status]) best = r
  const percents = rows.map(r => r.percent).filter(p => Number.isFinite(p))
  return { status: best.status, percent: percents.length ? Math.max(...percents) : (best.status === 'done' ? 100 : null) }
}

function aria(label, counts) {
  const parts = STATUS_ORDER.filter(s => counts[s]).map(s => `${counts[s]} ${STATUS_LABEL[s]}`)
  return `${label}: ${parts.length ? parts.join(', ') : 'no entries'}`
}

function buildCustom(rows, weeks) {
  const weekIndex = new Map(weeks.map((w, i) => [w.key, i]))
  const byField = new Map()
  for (const row of rows) {
    if (!weekIndex.has(row.week)) continue
    for (const f of row.custom || []) {
      const value = String(f.value == null ? '' : f.value).trim()
      if (!f.name || !value) continue
      if (!byField.has(f.name)) byField.set(f.name, [])
      byField.get(f.name).push({ item: row.item, week: row.week, value, status: f.status || 'planned' })
    }
  }
  const fields = [...byField].map(([name, list]) => {
    const numbers = list.filter(v => parseNumber(v.value) !== null)
    const numeric = numbers.length / list.length >= 0.8
    const status = { done: 0, progress: 0, planned: 0 }
    for (const v of list) if (status[v.status] !== undefined) status[v.status]++
    const cells = new Map()   // item -> weekIndex -> { value, status } (the last one wins)
    for (const v of list) {
      if (!cells.has(v.item)) cells.set(v.item, new Map())
      cells.get(v.item).set(weekIndex.get(v.week), v)
    }
    const items = [...cells.keys()]
    const field = { name, count: list.length, numeric, status }
    if (numeric) {
      const units = list.map(v => unitOf(v.value)).filter(Boolean)
      field.unit = units.length && units.every(u => u === units[0]) ? units[0] : ''
      field.series = items.map(item => {
        const points = []
        for (const [index, v] of cells.get(item)) {
          const n = parseNumber(v.value)
          if (n !== null) points.push({ index, week: weeks[index].key, weekLabel: weeks[index].label, value: n, text: v.value })
        }
        points.sort((a, b) => a.index - b.index)
        return { item, points }
      }).filter(s => s.points.length).sort((a, b) => b.points.length - a.points.length || a.item.localeCompare(b.item))
    } else {
      field.items = items.sort((a, b) => a.localeCompare(b)).map(item => ({
        name: item,
        cells: weeks.map((_, i) => cells.get(item).get(i) || null),
      }))
    }
    return field
  }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  return { fields, selected: fields.length ? fields[0].name : '' }
}

function distinctItems(rows) { return [...new Set(rows.map(r => r.item))] }

// The group to show: a chip choice only holds while both kinds of item exist.
export function effectiveGroup(groups, group) {
  return group !== 'all' && groups.builtin && groups.custom ? group : 'all'
}

// weekAt(no) -> { key, label, short } names a calendar week that has no rows, so gaps stay visible.
// group: 'all' | 'builtin' | 'custom' limits the model to rows of built-in or user-added items (row.userItem).
// With `now`, weeks after the current one are not history: they are left out of the tiles, the window and
// the targets. showNext adds next week's entries (never further ahead) to the weekly rows and the grid.
export function overviewModel(rows, { now = null, weeks = 12, weekAt = null, group = 'all', showNext = false } = {}) {
  const valid = (rows || []).filter(r => r && r.week && r.item)
  const currentNo = now ? dateOrdinal(now) : null
  const info = new Map()
  ;[...new Set(valid.map(r => r.week))].sort().forEach((key, i) => {
    const sample = valid.find(r => r.week === key)
    info.set(key, {
      key, label: sample.weekLabel || key, short: sample.weekShort || sample.weekLabel || key,
      no: Number.isFinite(sample.weekNo) ? sample.weekNo : i,
    })
  })
  const noOf = key => info.get(key).no
  const pastRows = valid.filter(r => currentNo === null || noOf(r.week) <= currentNo)
  const nextRows = showNext && currentNo !== null ? valid.filter(r => noOf(r.week) === currentNo + 1) : []
  const groups = {
    builtin: distinctItems([...pastRows, ...nextRows].filter(r => !r.userItem)).length,
    custom: distinctItems([...pastRows, ...nextRows].filter(r => r.userItem)).length,
  }
  group = effectiveGroup(groups, group)
  const pick = list => group === 'custom' ? list.filter(r => r.userItem) : group === 'builtin' ? list.filter(r => !r.userItem) : list
  const rows_ = pick(pastRows), next_ = pick(nextRows)
  const keys = [...new Set(rows_.map(r => r.week))].sort()
  const limit = Math.max(1, weeks | 0)

  // The window: calendar weeks from the oldest entry to the current week (gaps named), newest `limit` kept.
  let all = [...new Set(pastRows.map(r => r.week))].map(k => info.get(k))
  if (weekAt && all.length) {
    const have = new Set(all.map(w => w.no))
    const last = currentNo === null ? Math.max(...have) : Math.max(currentNo, ...have)
    for (let no = Math.min(...have); no <= last; no++) {
      if (!have.has(no)) { const w = weekAt(no); all.push({ key: w.key, label: w.label, short: w.short, no }) }
    }
  }
  all.sort((a, b) => a.no - b.no)
  const past = all.slice(-limit).map(w => ({ ...w, current: w.no === currentNo }))
  const nextKey = nextRows.length ? nextRows[0].week : null
  const shown = nextKey ? [...past, { ...info.get(nextKey), next: true }] : past
  const shownKeys = new Set(shown.map(w => w.key))

  // One cell per item and week.
  const toCells = list => {
    const byCell = new Map()
    for (const r of list) {
      const id = `${r.week}\u0000${r.item}`
      if (!byCell.has(id)) byCell.set(id, [])
      byCell.get(id).push(r)
    }
    return [...byCell.values()].map(g => ({ week: g[0].week, item: g[0].item, ...pickCell(g), last: g[g.length - 1] }))
  }
  const cells = toCells(rows_)
  const nextCells = toCells(next_)

  // Tiles. The week in progress never breaks the streak and is not part of the done rate.
  const activeNos = new Set(cells.filter(c => isActive(c.status)).map(c => noOf(c.week)))
  // A week where every item was skipped keeps the streak going without adding to it.
  const skippedOnly = new Set()
  for (const key of keys) {
    const weekCells = cells.filter(c => c.week === key)
    if (weekCells.length && weekCells.every(c => c.status === 'skipped')) skippedOnly.add(noOf(key))
  }
  let streak = 0
  if (activeNos.size) {
    let n = Math.max(...activeNos)
    if (currentNo !== null) n = activeNos.has(currentNo) ? currentNo : currentNo - 1
    for (; activeNos.has(n) || skippedOnly.has(n); n--) if (activeNos.has(n)) streak++
  }
  const counted = cells.filter(c => c.status !== 'skipped' && noOf(c.week) !== currentNo)
  const doneRate = counted.length ? Math.round(100 * counted.filter(c => c.status === 'done').length / counted.length) : null
  const perItem = new Map()
  for (const c of cells) {
    if (!isActive(c.status)) continue
    const e = perItem.get(c.item) || { name: c.item, weeks: 0, done: 0 }
    e.weeks++
    if (c.status === 'done') e.done++
    perItem.set(c.item, e)
  }
  const top = [...perItem.values()].sort((a, b) => b.weeks - a.weeks || b.done - a.done || a.name.localeCompare(b.name))[0]
  const tiles = {
    weeksLogged: keys.length, streak, doneRate,
    doneRateNote: cells.some(c => noOf(c.week) === currentNo) ? 'this week not counted' : 'skipped not counted',
    topItem: top ? { name: top.name, weeks: top.weeks } : null,
  }

  // Weekly rows, newest first
  const shownCells = [...cells, ...nextCells].filter(c => shownKeys.has(c.week))
  const weekly = [...shown].reverse().map(w => {
    const counts = { done: 0, progress: 0, planned: 0, skipped: 0 }
    for (const c of shownCells) if (c.week === w.key) counts[c.status]++
    const total = STATUS_ORDER.reduce((n, s) => n + counts[s], 0)
    const prefix = w.next ? 'Next week, ' : w.current ? 'This week, ' : ''
    return { key: w.key, label: w.label, short: w.short, current: !!w.current, next: !!w.next, counts, total, aria: aria(`${prefix}${w.label}`, counts) }
  })

  // Grid: items in order of first appearance, oldest week first
  const names = distinctItems([...rows_, ...next_])
  const cellAt = new Map(shownCells.map(c => [`${c.week}\u0000${c.item}`, c]))
  const userItems = new Set([...rows_, ...next_].filter(r => r.userItem).map(r => r.item))
  const items = names.map(name => ({
    name, userItem: userItems.has(name),
    cells: shown.map(w => {
      const c = cellAt.get(`${w.key}\u0000${name}`)
      return c ? { status: c.status, percent: c.percent, goal: c.last.goal || '', notes: c.last.notes || '', measure: c.last.measure || null } : null
    }),
  })).filter(it => it.cells.some(Boolean))

  // Targets: progress against target per week, for items that record progress (history only).
  const targets = items.map(it => {
    const own = it.cells.slice(0, past.length)
    const list = own.map(c => (c && c.measure && c.measure.progress !== null && c.measure.progress !== undefined) ? c.measure : null)
    if (!list.some(Boolean)) return null
    // Weeks before the item was first touched are left out.
    const start = own.findIndex((c, i) => c && (c.status !== 'planned' || (list[i] && list[i].progress > 0)))
    if (start < 0) return null
    const latestPool = list.map((m, i) => m && !past[i].current)
    const latestIndex = (latestPool.some(Boolean) ? latestPool : list).map(Boolean).lastIndexOf(true)
    return {
      name: it.name, userItem: it.userItem, start,
      latest: { text: measureText(list[latestIndex]), week: past[latestIndex].short },
      cells: list.slice(start).map(m => m && ({ progress: m.progress, target: m.target, percent: Math.min(100, Math.max(0, m.percent || 0)), text: measureText(m) })),
    }
  }).filter(Boolean)

  const pastWeeks = past.map(w => ({ key: w.key, label: w.label, short: w.short }))
  return {
    empty: !pastRows.length && !nextRows.length, groups, group, tiles, weekly,
    grid: { weeks: shown.map(w => ({ key: w.key, label: w.label, short: w.short, current: !!w.current, next: !!w.next })), items },
    pastWeeks, targets,
    custom: buildCustom(rows_, pastWeeks),
  }
}

function measureText(m) {
  return m.target ? `${m.progress}/${m.target} ${m.unitLabel}` : `${m.progress}%`
}

// ---------- adapters ----------

const LANGUAGE_STATUS = { not_started: 'planned', in_progress: 'progress', done: 'done', skipped: 'skipped' }

function isoMonday(label) {
  const m = /^(\d{4})-W(\d{2})$/.exec(label)
  if (!m) return null
  const jan4 = new Date(Date.UTC(Number(m[1]), 0, 4))
  const monday = jan4.getTime() / MS_DAY - ((jan4.getUTCDay() + 6) % 7)
  return monday + (Number(m[2]) - 1) * 7
}

export function languageWeekAt(no) {
  const monday = 7 * no - 3
  const thursday = new Date((monday + 3) * MS_DAY)
  const year = thursday.getUTCFullYear()
  const number = Math.floor((thursday.getTime() / MS_DAY - Date.UTC(year, 0, 1) / MS_DAY) / 7) + 1
  const key = `${year}-W${String(number).padStart(2, '0')}`
  return { key, label: `Week ${number} (${practiceWeekDates(key).range})`, short: `W${number}` }
}

export function musicWeekAt(no) {
  const d = new Date((7 * no - 3) * MS_DAY)
  const [y, m, day] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]
  return {
    key: `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    label: `Week of ${MONTHS[m]} ${day}, ${y}`, short: `${MONTHS[m]} ${day}`,
  }
}

export function fromLanguageLog(data) {
  const rows = []
  for (const [label, week] of Object.entries(data?.weeks || {})) {
    const monday = isoMonday(label)
    if (monday === null) continue
    const number = Number(label.slice(-2))
    const range = practiceWeekDates(label).range
    for (const [item, record] of Object.entries(week || {})) {
      if (!hasPracticeLogEntry(record)) continue
      const measure = practiceLogMeasure(record)
      rows.push({
        week: label, weekLabel: `Week ${number} (${range})`, weekShort: `W${number}`, weekNo: weekOrdinal(monday),
        item, userItem: !PRACTICE_LOG_DEFAULT_ITEMS.includes(item),
        status: LANGUAGE_STATUS[record.status] || 'planned',
        percent: measure.percent === null ? null : Math.min(100, Math.max(0, measure.percent)),
        goal: typeof record.goal === 'string' ? record.goal.trim() : '',
        notes: typeof record.notes === 'string' ? record.notes.trim() : '',
        measure: measure.progress === null ? null : {
          progress: measure.progress, target: measure.target, unitLabel: measure.unitLabel, percent: measure.percent,
        },
        custom: [],
      })
    }
  }
  return rows
}

const MUSIC_STATUS = { planned: 'planned', 'in-progress': 'progress', done: 'done' }

export function fromMusicEntries(entries) {
  const rows = []
  for (const e of entries || []) {
    const [y, m, d] = String(e?.week || '').split('-').map(Number)
    if (!(y && m && d)) continue
    const status = MUSIC_STATUS[e.status] || 'planned'
    rows.push({
      week: e.week, weekLabel: `Week of ${MONTHS[m - 1]} ${d}, ${y}`, weekShort: `${MONTHS[m - 1]} ${d}`,
      weekNo: weekOrdinal(daysOf(y, m, d)),
      item: e.pieceTitle || e.pieceId || 'No piece', status, percent: status === 'done' ? 100 : null,
      goal: e.goal || '', notes: e.notes || '',
      custom: (e.custom || []).map(f => ({ name: f.name, value: f.value, status: MUSIC_STATUS[f.status] || 'planned' })),
    })
  }
  return rows
}

// ---------- rendering ----------

const SVG_NS = 'http://www.w3.org/2000/svg'

function el(doc, tag, attrs, ...kids) {
  const svg = tag.startsWith('svg:')
  const node = svg ? doc.createElementNS(SVG_NS, tag.slice(4)) : doc.createElement(tag)
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) node.setAttribute(k, v)
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined) node.append(kid)
  return node
}

const GLYPH = { done: '✓', progress: '◐', planned: '·', skipped: '–' }

function legend(doc) {
  return el(doc, 'ul', { class: 'po-legend', 'aria-label': 'Legend' }, STATUS_ORDER.map(s =>
    el(doc, 'li', {}, el(doc, 'span', { class: `po-swatch po-${s}`, 'aria-hidden': 'true' }, GLYPH[s]), STATUS_TITLE[s])))
}

function tile(doc, label, value, note) {
  return el(doc, 'div', { class: 'po-tile' },
    el(doc, 'div', { class: 'po-tile-value', title: value }, value),
    el(doc, 'div', { class: 'po-tile-label' }, label),
    note ? el(doc, 'div', { class: 'po-tile-note' }, note) : null)
}

function weekHead(doc, w) {
  return el(doc, 'span', { class: 'po-wk' }, String(w.short).split(' ').map(part => el(doc, 'span', {}, part)),
    w.current || w.next ? el(doc, 'span', { class: 'po-now-dot', 'aria-hidden': 'true' }, w.next ? 'next' : 'now') : null)
}

function itemName(doc, name, userItem) {
  return [el(doc, 'span', { class: 'po-name' }, name), userItem ? el(doc, 'span', { class: 'po-badge', title: 'Added by you' }, 'Custom') : null]
}

function renderChips(doc, model, state, redraw) {
  if (!(model.groups.builtin && model.groups.custom)) return null
  const options = [['all', 'All'], ['builtin', 'Built-in'], ['custom', 'Custom']]
  return el(doc, 'div', { class: 'po-chips', role: 'group', 'aria-label': 'Which items' }, options.map(([value, label]) => {
    const chip = el(doc, 'button', { type: 'button', class: 'po-chip', 'aria-pressed': String(model.group === value) }, label)
    chip.addEventListener('click', () => { state.group = value; redraw() })
    return chip
  }))
}

function renderTiles(doc, model) {
  const t = model.tiles
  return el(doc, 'div', { class: 'po-tiles' },
    tile(doc, 'Weeks logged', String(t.weeksLogged)),
    tile(doc, 'Week streak', String(t.streak), t.streak === 1 ? 'week in a row' : 'weeks in a row'),
    tile(doc, 'Done rate', t.doneRate === null ? '–' : `${t.doneRate}%`, t.doneRateNote),
    tile(doc, 'Most active', t.topItem ? t.topItem.name : '–', t.topItem ? `${t.topItem.weeks} ${t.topItem.weeks === 1 ? 'week' : 'weeks'}` : ''))
}

function renderWeekly(doc, model) {
  const max = Math.max(1, ...model.weekly.map(w => w.total))
  return el(doc, 'section', { class: 'po-section', 'aria-label': 'Weekly progress' },
    el(doc, 'h3', {}, 'Week by week'),
    el(doc, 'ul', { class: 'po-weeks' }, model.weekly.map(w =>
      el(doc, 'li', { class: `po-week${w.current ? ' po-now' : ''}${w.next ? ' po-next' : ''}`, 'aria-label': w.aria, title: w.label },
        el(doc, 'span', { class: 'po-week-label', 'aria-hidden': 'true' }, w.short, w.current || w.next ? el(doc, 'span', { class: 'po-now-tag' }, w.next ? 'next week' : 'this week') : null),
        w.total ? el(doc, 'span', { class: 'po-bar', style: `width:${(100 * w.total / max).toFixed(1)}%`, 'aria-hidden': 'true' },
          STATUS_ORDER.filter(s => w.counts[s]).map(s =>
            el(doc, 'span', { class: `po-seg po-${s}`, style: `flex:${w.counts[s]} 1 0` }, String(w.counts[s]))))
          : el(doc, 'span', { class: 'po-gap', 'aria-hidden': 'true' }, 'No entries')))),
    legend(doc))
}

function scrollEnd(node) { node.scrollLeft = node.scrollWidth }

function cellText(item, week, c) {
  const parts = [`${item}, ${week.label}: ${STATUS_TITLE[c.status]}`]
  if (c.measure) parts.push(measureText(c.measure))
  else if (c.status === 'progress' && c.percent !== null) parts.push(`${Math.round(c.percent)}%`)
  return parts.join(', ') + (c.goal ? `. Goal: ${c.goal}` : '') + (c.notes ? `. Notes: ${c.notes}` : '')
}

function renderGrid(doc, model) {
  const weeks = model.grid.weeks
  const readout = el(doc, 'p', { class: 'po-readout', 'aria-live': 'polite' }, 'Tap a cell to see its goal and numbers.')
  const head = el(doc, 'tr', {}, el(doc, 'th', { scope: 'col', class: 'po-item-col' }, 'Item'),
    weeks.map(w => el(doc, 'th', { scope: 'col', title: w.next ? `Next week: ${w.label}` : w.current ? `This week: ${w.label}` : w.label, class: w.current ? 'po-now' : w.next ? 'po-next' : null }, weekHead(doc, w))))
  const buttons = []   // buttons[row][col], null where an item has no entry that week
  const body = model.grid.items.map((it, r) => {
    buttons[r] = []
    return el(doc, 'tr', {},
      el(doc, 'th', { scope: 'row', class: 'po-item-col', title: it.name }, el(doc, 'span', { class: 'po-clamp' }, itemName(doc, it.name, it.userItem))),
      it.cells.map((c, i) => {
        const mark = weeks[i].current ? ' po-now' : weeks[i].next ? ' po-next' : ''
        buttons[r][i] = null
        if (!c) return el(doc, 'td', { class: `po-cell po-none${mark}`, title: `${it.name}, ${weeks[i].label}: no entry` }, el(doc, 'span', { class: 'po-vh' }, 'No entry'))
        const text = cellText(it.name, weeks[i], c)
        const shade = c.status === 'progress' && c.percent !== null ? `--p:${Math.round(c.percent)}%` : null
        const button = el(doc, 'button', { type: 'button', class: 'po-cellbtn', title: text, 'aria-label': text, tabindex: '-1' },
          el(doc, 'span', { 'aria-hidden': 'true' }, GLYPH[c.status]))
        button.addEventListener('click', () => { readout.textContent = text })
        buttons[r][i] = button
        return el(doc, 'td', { class: `po-cell po-${c.status}${shade ? ' po-shaded' : ''}${mark}`, style: shade }, button)
      }))
  })
  // One tab stop for the whole grid; the arrow keys move between cells that have an entry.
  const first = buttons.flat().find(Boolean)
  if (first) first.setAttribute('tabindex', '0')
  const scroller = el(doc, 'div', { class: 'po-scroll', role: 'region', 'aria-label': 'Items by week' },
    el(doc, 'table', { class: 'po-grid' }, el(doc, 'thead', {}, head), el(doc, 'tbody', {}, body)))
  scroller.addEventListener('keydown', event => {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[event.key]
    const from = step && buttons.flat().find(b => b === event.target)
    if (!from) return
    let [r, c] = [0, 0]
    buttons.forEach((row, ri) => row.forEach((b, ci) => { if (b === from) { r = ri; c = ci } }))
    for (let nr = r + step[0], nc = c + step[1]; buttons[nr] && nc >= 0 && nc < weeks.length; nr += step[0], nc += step[1]) {
      if (buttons[nr][nc]) {
        event.preventDefault()
        from.setAttribute('tabindex', '-1'); buttons[nr][nc].setAttribute('tabindex', '0'); buttons[nr][nc].focus()
        return
      }
    }
  })
  scroller.dataset.scrollEnd = '1'
  return el(doc, 'section', { class: 'po-section', 'aria-label': 'Items by week' },
    el(doc, 'h3', {}, 'Items by week'), scroller, readout, legend(doc))
}

const TARGETS_KEY = 'cupitor:overview:targets'

function targetsOpen(doc) {
  const win = doc.defaultView
  try { const saved = win.localStorage.getItem(TARGETS_KEY); if (saved === '1' || saved === '0') return saved === '1' } catch (e) { /* storage unavailable */ }
  return !!win && win.innerWidth >= 900
}

function renderTargets(doc, model) {
  if (!model.targets.length) return null
  const weeks = model.pastWeeks.map(w => ({ ...w, current: !!model.grid.weeks.find(g => g.key === w.key)?.current }))
  const readout = el(doc, 'p', { class: 'po-readout', 'aria-live': 'polite' }, 'Tap a bar to see its numbers.')
  const list = el(doc, 'ul', { class: 'po-targets' }, model.targets.map(t => {
    const cols = t.cells.map((c, i) => {
      const w = weeks[t.start + i]
      const text = c ? `${t.name}, ${w.label}: ${c.text}` : `${t.name}, ${w.label}: no progress recorded`
      const cls = !c ? 'po-tnone' : c.percent >= 100 ? 'po-done' : c.percent > 0 ? 'po-progress' : 'po-planned'
      const button = el(doc, 'button', { type: 'button', class: 'po-tbtn', title: text, 'aria-label': text },
        el(doc, 'span', { class: 'po-ttrack' },
          c ? el(doc, 'span', { class: `po-tfill ${cls}`, style: `height:${Math.max(c.percent, 4)}%` }) : null),
        el(doc, 'span', { class: 'po-tlabel', 'aria-hidden': 'true' }, w.short))
      button.addEventListener('click', () => { readout.textContent = text })
      return el(doc, 'li', { class: `po-tcol${w.current ? ' po-now' : ''}` }, button)
    })
    return el(doc, 'li', { class: 'po-target' },
      el(doc, 'div', { class: 'po-target-head' },
        el(doc, 'span', { class: 'po-target-name' }, itemName(doc, t.name, t.userItem)),
        el(doc, 'span', { class: 'po-target-latest' }, `${t.latest.week}: ${t.latest.text}`)),
      el(doc, 'ul', { class: 'po-tbars', 'aria-label': `${t.name} progress by week` }, cols))
  }))
  const body = el(doc, 'div', { class: 'po-targets-body' },
    el(doc, 'p', { class: 'po-muted po-hint' }, 'Bar height is progress toward the weekly target. A full bar means the target was met.'), list, readout)
  const toggle = el(doc, 'button', { type: 'button', class: 'po-toggle' })
  const set = open => {
    toggle.setAttribute('aria-expanded', String(open))
    toggle.textContent = open ? 'Hide targets' : 'Show targets'
    body.hidden = !open
  }
  set(targetsOpen(doc))
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true'
    set(open)
    try { doc.defaultView.localStorage.setItem(TARGETS_KEY, open ? '1' : '0') } catch (e) { /* storage unavailable */ }
  })
  return el(doc, 'section', { class: 'po-section', 'aria-label': 'Targets and progress' },
    el(doc, 'div', { class: 'po-section-head' }, el(doc, 'h3', {}, 'Targets and progress'), toggle), body)
}

function circlePath(x, y) {
  const r = 3.6
  return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
}

function niceNumber(n) { return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10) }

// One item's values for the chosen field over the weeks, with a picker for the item.
function renderChart(doc, field, weeks, state, rerender) {
  const W = 320, H = 180, L = 36, R = 14, T = 16, B = 26
  if (!field.series.some(s => s.item === state.item)) state.item = field.series[0].item
  const picker = el(doc, 'select', { class: 'po-field-select', 'aria-label': 'Item' },
    field.series.map(s => el(doc, 'option', { value: s.item }, s.item)))
  picker.value = state.item
  picker.addEventListener('change', () => { state.item = picker.value; rerender() })
  const series = field.series.find(s => s.item === state.item)
  const values = series.points.map(p => p.value)
  let lo = Math.min(...values), hi = Math.max(...values)
  if (lo === hi) { lo -= 1; hi += 1 }
  const pad = (hi - lo) * 0.12
  lo -= pad; hi += pad
  const n = weeks.length
  const x = i => L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1))
  const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const readout = el(doc, 'p', { class: 'po-readout', 'aria-live': 'polite' }, 'Tap a point to read its value.')
  const svg = el(doc, 'svg:svg', { class: 'po-chart', viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': `${field.name}, ${series.item}, by week` })
  for (const v of [lo + pad, (lo + hi) / 2, hi - pad]) {
    svg.append(el(doc, 'svg:line', { class: 'po-axis', x1: L, x2: W - R, y1: y(v), y2: y(v) }),
      el(doc, 'svg:text', { class: 'po-tick', x: L - 4, y: y(v) + 3, 'text-anchor': 'end' }, niceNumber(v)))
  }
  const step = Math.ceil(n / 6)
  weeks.forEach((w, i) => {
    if ((i % step === 0 && n - 1 - i >= step) || i === n - 1) {
      svg.append(el(doc, 'svg:text', { class: 'po-tick', x: x(i), y: H - 8, 'text-anchor': i === n - 1 ? 'end' : i === 0 ? 'start' : 'middle' }, w.short))
    }
  })
  const color = 'var(--po-s1)'
  if (series.points.length > 1) {
    const d = series.points.map((p, j) => `${j ? 'L' : 'M'}${x(p.index).toFixed(1)} ${y(p.value).toFixed(1)}`).join('')
    svg.append(el(doc, 'svg:path', { class: 'po-line', d, style: `stroke:${color}` }))
  }
  for (const p of series.points) {
    const text = `${series.item}, ${p.weekLabel}: ${p.text}`
    const mark = el(doc, 'svg:path', { class: 'po-point', d: circlePath(x(p.index), y(p.value)), tabindex: '0', role: 'img', 'aria-label': text, style: `stroke:${color};fill:${color}` },
      el(doc, 'svg:title', {}, text))
    const show = () => { readout.textContent = text }
    mark.addEventListener('click', show); mark.addEventListener('focus', show)
    svg.append(mark)
    svg.append(el(doc, 'svg:text', { class: 'po-vlabel', x: x(p.index), y: y(p.value) - 7, 'text-anchor': 'middle' }, niceNumber(p.value)))
  }
  return el(doc, 'div', { class: 'po-chart-wrap' },
    el(doc, 'label', { class: 'po-field-pick' }, el(doc, 'span', {}, 'Item'), picker), svg, readout,
    field.unit ? el(doc, 'p', { class: 'po-unit' }, `Unit: ${field.unit}`) : null)
}

function renderTextTable(doc, field, weeks) {
  const head = el(doc, 'tr', {}, el(doc, 'th', { scope: 'col', class: 'po-item-col' }, 'Item'),
    weeks.map(w => el(doc, 'th', { scope: 'col', title: w.label }, weekHead(doc, w))))
  const body = field.items.map(it => el(doc, 'tr', {},
    el(doc, 'th', { scope: 'row', class: 'po-item-col', title: it.name }, el(doc, 'span', { class: 'po-clamp' }, el(doc, 'span', { class: 'po-name' }, it.name))),
    it.cells.map((c, i) => c
      ? el(doc, 'td', { class: `po-cell po-text po-${c.status === 'progress' || c.status === 'done' ? c.status : 'planned'}`, title: `${it.name}, ${weeks[i].label}: ${c.value} (${STATUS_TITLE[c.status] || c.status})` },
        el(doc, 'span', {}, c.value))
      : el(doc, 'td', { class: 'po-cell po-none' }))))
  const scroller = el(doc, 'div', { class: 'po-scroll', tabindex: '0', role: 'region', 'aria-label': `${field.name} by week` },
    el(doc, 'table', { class: 'po-grid po-text-grid' }, el(doc, 'thead', {}, head), el(doc, 'tbody', {}, body)))
  scroller.dataset.scrollEnd = '1'
  return scroller
}

function renderCustom(doc, model, state) {
  const fields = model.custom.fields
  if (!fields.length) return null
  const section = el(doc, 'section', { class: 'po-section', 'aria-label': 'Custom fields' }, el(doc, 'h3', {}, 'Custom fields'))
  if (!fields.some(f => f.name === state.field)) state.field = model.custom.selected
  const select = el(doc, 'select', { class: 'po-field-select', 'aria-label': 'Custom field' },
    fields.map(f => el(doc, 'option', { value: f.name }, `${f.name} (${f.count})`)))
  select.value = state.field
  const body = el(doc, 'div', { class: 'po-field' })
  const draw = () => {
    const field = fields.find(f => f.name === state.field)
    body.replaceChildren()
    body.append(el(doc, 'ul', { class: 'po-field-status', 'aria-label': `${field.name} status` },
      ['done', 'progress', 'planned'].map(s => el(doc, 'li', { class: `po-${s}` }, `${field.status[s]} ${STATUS_LABEL[s]}`))))
    body.append(field.numeric ? renderChart(doc, field, model.pastWeeks, state, draw) : renderTextTable(doc, field, model.pastWeeks))
    for (const s of body.querySelectorAll('[data-scroll-end]')) scrollEnd(s)
  }
  select.addEventListener('change', () => { state.field = select.value; draw() })
  section.append(el(doc, 'label', { class: 'po-field-pick' }, el(doc, 'span', {}, 'Field'), select), body)
  draw()
  return section
}

// `source` is a model, or a function (group) => model so the Built-in / Custom chips can rebuild it.
export function renderOverview(container, source, { doc = container.ownerDocument } = {}) {
  const state = container._poState || (container._poState = { group: 'all', field: '', item: '' })
  let model = typeof source === 'function' ? source(state.group) : source
  if (typeof source === 'function' && model.group !== state.group) { state.group = model.group; model = source(state.group) }
  const redraw = () => renderOverview(container, source, { doc })
  container.replaceChildren()
  container.classList.add('po-root')
  if (model.empty) {
    container.append(el(doc, 'p', { class: 'po-empty' }, 'No practice history yet. Log some practice and it will show up here.'))
    return
  }
  const parts = [renderChips(doc, model, state, redraw), renderTiles(doc, model), renderWeekly(doc, model), renderGrid(doc, model),
    renderTargets(doc, model), renderCustom(doc, model, state)]
  container.append(...parts.filter(Boolean))
  for (const s of container.querySelectorAll('[data-scroll-end]')) scrollEnd(s)
}
