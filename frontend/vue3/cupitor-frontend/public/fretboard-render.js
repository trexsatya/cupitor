// public/fretboard-render.js
// Draws a horizontal guitar neck into a passed <svg>. Nut on the left, high-E string on top.
// Stateless and idempotent: clears the svg and redraws on every call. No globals.
import { noteAt } from './fretboard-core.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const NUM_FRETS = 12;          // default drawn fret columns (1..12); fret 0 = the open column left of the nut
const STRING_COUNT = 6;
const PAD_LEFT = 44;           // room for the open column + string labels
const PAD_TOP = 16;
const FRET_W = 38;             // px per fret
const STRING_GAP = 26;         // px between strings
const DOT_R = 9;
const MIN_OPACITY = 0.16;
const FADE_STEP = 0.28;        // opacity lost per step of age
const STRING_LABELS = ['e', 'B', 'G', 'D', 'A', 'E']; // top→bottom = string 1..6 (standard tuning)
const STANDARD_MIDI = [64, 59, 55, 50, 45, 40];
// Dot colour of each fingering option when all are shown at once, by the option's place in the list;
// the last colour is for the fifth option and every one after it.
export const FINGERING_COLORS = ['#1565c0', '#e8820c', '#2e7d32', '#7b1fa2', '#757575'];
const NOTE_ROOM = 10;          // extra depth under the neck for the note names below the bottom string
const LEGEND_ROW = 16;
const LEGEND_CHAR_W = 5.8;     // width of one character of the 9.5px monospace legend

function el(tag, attrs) {
  const n = document.createElementNS(SVG_NS, tag);
  Object.keys(attrs).forEach((k) => n.setAttribute(k, attrs[k]));
  return n;
}

// A label as an HTML <div> inside an SVG <foreignObject>, NOT an SVG <text>: on Android/Blink the
// glyph layout of an SVG <text> collapses after a web font loads, so the labels vanish. HTML text
// doesn't have that bug. `anchor`/`vAlign` place the box; `y` is the text baseline (or centre when
// vAlign === 'middle', for a number centred in a dot). Mirrors svgHtmlLabel in music-render.js.
function htmlLabel({ x, y, fontSize, anchor = 'start', vAlign = 'baseline', css = '', text, w = 60 }) {
  const fo = document.createElementNS(SVG_NS, 'foreignObject');
  const h = Math.ceil(fontSize * 1.7);
  fo.setAttribute('x', anchor === 'middle' ? x - w / 2 : x);
  fo.setAttribute('y', vAlign === 'middle' ? y - h / 2 : y - fontSize);
  fo.setAttribute('width', w);
  fo.setAttribute('height', h);
  fo.setAttribute('overflow', 'visible');
  const div = document.createElement('div');
  div.textContent = text;
  div.setAttribute('style',
    `font:${fontSize}px monospace;line-height:${h}px;white-space:nowrap;`
    + (anchor === 'middle' ? 'text-align:center;' : '') + css);
  fo.appendChild(div);
  return fo;
}

// y for a 1-based string number (1 = high-E at top).
function stringY(string) { return PAD_TOP + (string - 1) * STRING_GAP; }
// x-center for a fret on a neck whose first cell is fret `from`: fret 0 sits in the open column left of
// the first fret line; fret N centers in its cell.
function fretX(fret, from) { return fret === 0 ? PAD_LEFT - 22 : PAD_LEFT + (fret - from + 0.5) * FRET_W; }

const COMMON_COLOR = '#e8820c';   // note held in common with the previous step
const TITLE_FONT = 15;            // size of the title above the neck; a long title is set smaller
const NOW_BORDER = '#111';        // border of the current step's dots
const ARROW_COLOR = '#5b2a86';    // movement direction when several notes share a string
const EXTRA_COLOR = '#EAB308';    // ADDED/extra note (segment-embellishment variation) — ring outline (matches ADDED_NOTE_COLOR)

// `labelMode` picks the text drawn inside each dot: 'fret' (the fret number) or 'note' (the note
// name sounding there). `fingers` (Map 'string:fret' -> finger 0-4, open strings 0) adds the finger
// number: in 'fret' mode it is the dot's text, in 'note' mode it is a small badge at the dot's upper
// right. `numFrets` (default 12) widens the neck for fingerings that go higher. `label` is the current step's chord/step name, drawn as a title above the
// neck (empty → no title strip). `extra` is a Set of "string:fret" keys for ADDED notes of a
// variation: they get a distinct colored ring around the dot (regardless of age) so they stand out.
// `variants` ([{ color, voicing, fingers, selected, label }], one per fingering option, in list order)
// replaces `trail`, `highlight`, `arrows`, `extra` and `fingers`: every option's notes are drawn at once
// (options that play the step the same way are drawn once, see drawVariants).
// `fretWindow` ({ from, to }, from >= 1) draws the open column and only those frets, in place of
// frets 1..numFrets, and marks the svg `fb-windowed`. Positions outside it are left out. With
// `fretWindow.box`, `--fb-ratio` gives the shape of a `box`-fret neck with the same rows, so the page can
// keep one height however wide the window is.
export function renderFretboard(svgEl, { trail = [], highlight = new Set(), arrows = [], extra = new Set(), labelMode = 'fret', label = '', fingers = null, numFrets = NUM_FRETS, tuning = null, variants = null, fretWindow = null } = {}) {
  const stringLabels = tuning && tuning.length === 6 && tuning.join() !== STANDARD_MIDI.join()
    ? tuning.map((m, i) => { const n = noteAt(1, 0, [m, 0, 0, 0, 0, 0]).name; return i === 0 ? n.toLowerCase() : n; }) : STRING_LABELS;
  const from = fretWindow ? fretWindow.from : 1;
  const nFrets = fretWindow ? fretWindow.to - from + 1 : Math.max(1, numFrets | 0);
  const onNeck = (fret) => fret === 0 || (fret >= from && fret < from + nFrets);
  svgEl.classList.toggle('fb-windowed', !!fretWindow);
  while (svgEl.firstChild) svgEl.removeChild(svgEl.firstChild);

  const TITLE_H = label ? 24 : 0;   // headroom reserved for the chord-name title
  const width = PAD_LEFT + nFrets * FRET_W + 12;
  const noteRoom = variants && labelMode === 'note' ? NOTE_ROOM : 0;
  const neckH = TITLE_H + PAD_TOP + (STRING_COUNT - 1) * STRING_GAP + PAD_TOP + noteRoom;
  const legend = variants ? layoutLegend(variants, width) : null;
  const height = neckH + (legend ? legend.rows * LEGEND_ROW + 4 : 0);
  svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svgEl.setAttribute('width', width);
  svgEl.setAttribute('height', height);
  if (fretWindow && fretWindow.box) {
    const boxWidth = PAD_LEFT + fretWindow.box * FRET_W + 12;
    const boxRows = variants ? layoutLegend(variants, boxWidth).rows : 0;
    svgEl.style.setProperty('--fb-ratio', `${boxWidth} / ${neckH + (variants ? boxRows * LEGEND_ROW + 4 : 0)}`);
  } else svgEl.style.removeProperty('--fb-ratio');

  // Chord/step name for the current step, centered above the neck. Its box is as wide as the drawing, and a
  // name too long for that is set smaller (a monospace letter is 0.6 of its size wide), so it is never cut off.
  if (label) {
    const fontSize = Math.min(TITLE_FONT, Math.floor(10 * (width - 8) / (0.6 * label.length)) / 10);
    const title = htmlLabel({ x: width / 2, y: 18, fontSize, anchor: 'middle', w: width,
      css: 'color:var(--fb-title,#1565c0);font-weight:700;', text: label });
    title.setAttribute('class', 'fb-title');
    svgEl.appendChild(title);
  }

  // The neck lives in a group shifted below the title strip so all the existing y-math (stringY,
  // PAD_TOP, height) stays as-is; only the group is translated.
  const g = el('g', TITLE_H ? { transform: `translate(0, ${TITLE_H})` } : {});
  svgEl.appendChild(g);

  // Fretboard background.
  g.appendChild(el('rect', { x: PAD_LEFT, y: PAD_TOP - 6, width: nFrets * FRET_W,
    height: (STRING_COUNT - 1) * STRING_GAP + 12 + noteRoom, fill: '#f3ead7', stroke: '#cbb994' }));

  // Nut (thick) + fret lines.
  for (let f = 0; f <= nFrets; f++) {
    const x = PAD_LEFT + f * FRET_W;
    g.appendChild(el('line', { x1: x, y1: PAD_TOP - 6, x2: x, y2: PAD_TOP - 6 + (STRING_COUNT - 1) * STRING_GAP + 12 + noteRoom,
      stroke: f === 0 && from === 1 ? '#6b5836' : '#cbb994', 'stroke-width': f === 0 && from === 1 ? 4 : 1, class: 'fb-fret' }));
  }

  // Strings + labels.
  for (let s = 1; s <= STRING_COUNT; s++) {
    const y = stringY(s);
    g.appendChild(el('line', { x1: PAD_LEFT, y1: y, x2: PAD_LEFT + nFrets * FRET_W, y2: y,
      stroke: '#b9a886', 'stroke-width': 1, class: 'fb-string' }));
    g.appendChild(htmlLabel({ x: 4, y: y + 4, fontSize: 11, css: 'color:var(--fb-ink,#6b5836);', text: stringLabels[s - 1] }));
  }

  // Fret-number axis.
  for (let f = from; f < from + nFrets; f++) {
    const num = htmlLabel({ x: fretX(f, from), y: (neckH - TITLE_H) - 2, fontSize: 9, anchor: 'middle', css: 'color:#999;', text: '' + f });
    num.setAttribute('class', 'fb-fret-num');
    g.appendChild(num);
  }

  if (variants) {
    drawVariants(g, variants, labelMode, tuning, from, onNeck);
    drawLegend(g, legend, neckH - TITLE_H);
    return;
  }

  // Dots, oldest first so the current step paints on top.
  [...trail].sort((a, b) => b.age - a.age).forEach((entry) => {
    if (!entry.voicing) return;
    const opacity = Math.max(MIN_OPACITY, 1 - entry.age * FADE_STEP);
    entry.voicing.forEach((p) => {
      if (!onNeck(p.fret)) return;
      const cx = fretX(p.fret, from);
      const cy = stringY(p.string);
      // Current-step notes held in common with the previous step are drawn in a distinct color
      // (with a ring) so the held/common note stands out while stepping.
      const isCommon = entry.age === 0 && highlight.has(`${p.string}:${p.fret}`);
      // The current step's dots have a dark border, so they stand apart from the fading dots of the steps
      // before, which have none. The open column has no neck behind it: there the border takes the theme's ink.
      const isNow = entry.age === 0;
      g.appendChild(el('circle', { cx, cy, r: DOT_R, fill: isCommon ? COMMON_COLOR : '#1565c0', opacity,
        ...(isNow ? { stroke: NOW_BORDER, 'stroke-width': 2.5 } : {}),
        ...(isNow && p.fret === 0 ? { style: `stroke:var(--fb-ink,${NOW_BORDER})` } : {}),
        'data-age': entry.age, class: `fb-dot${isCommon ? ' fb-dot-common' : ''}${isNow ? ' fb-dot-now' : ''}` }));
      // ADDED/extra note of a variation: a distinct red ring around the dot, at full opacity and
      // regardless of age, so the embellishment's added notes stand out from the base shape.
      if (extra.has(`${p.string}:${p.fret}`)) {
        g.appendChild(el('circle', { cx, cy, r: DOT_R + 3, fill: 'none', stroke: EXTRA_COLOR,
          'stroke-width': 2.5, class: 'fb-dot-extra' }));
      }
      const fkey = `${p.string}:${p.fret}`;
      const finger = fingers && fingers.has(fkey) ? '' + fingers.get(fkey) : null;
      const text = labelMode === 'note' ? ((noteAt(p.string, p.fret, tuning) || {}).name || '' + p.fret) : finger ?? '' + p.fret;
      const num = htmlLabel({ x: cx, y: cy, fontSize: 9, anchor: 'middle', vAlign: 'middle',
        css: `color:#fff;font-weight:700;opacity:${opacity};`, text });
      num.setAttribute('class', 'fb-dot-label');
      g.appendChild(num);
      if (labelMode === 'note' && finger !== null) {
        // Fixed light and dark colours: readable on the neck and the dot in either theme.
        const badge = el('g', { class: 'fb-dot-finger', opacity });
        badge.appendChild(el('circle', { cx: cx + 8, cy: cy - 7, r: 5, fill: '#fff8e1', stroke: '#444', 'stroke-width': 0.75 }));
        badge.appendChild(htmlLabel({ x: cx + 8, y: cy - 7, fontSize: 8, anchor: 'middle', vAlign: 'middle',
          css: 'color:#222;font-weight:700;', text: finger }));
        g.appendChild(badge);
      }
    });
  });

  // Movement arrows: a horizontal arrow just above a string that carries several notes, spanning
  // its min→max fret. Head at the higher fret for 'up', lower for 'down', both ends for 'bi'.
  arrows.forEach((a) => {
    if (!onNeck(a.minFret) || !onNeck(a.maxFret)) return;
    const y = stringY(a.string) - (DOT_R + 5);
    const x1 = fretX(a.minFret, from);
    const x2 = fretX(a.maxFret, from);
    // The `fb-arrow-line` + direction class drive the CSS flow/pulse animation (defined in the page).
    g.appendChild(el('line', { x1, y1: y, x2, y2: y, stroke: ARROW_COLOR, 'stroke-width': 2,
      class: `fb-arrow fb-arrow-line ${a.dir}` }));
    const head = (x, pointLeft) => {
      const d = 6;
      const pts = pointLeft ? `${x},${y} ${x + d},${y - 4} ${x + d},${y + 4}` : `${x},${y} ${x - d},${y - 4} ${x - d},${y + 4}`;
      g.appendChild(el('polygon', { points: pts, fill: ARROW_COLOR, class: 'fb-arrow fb-arrowhead' }));
    };
    if (a.dir === 'up' || a.dir === 'bi') head(x2, false);   // toward higher fret (right)
    if (a.dir === 'down' || a.dir === 'bi') head(x1, true);  // toward the nut (left)
  });
}

// PURE: the variants that play this step the same way (the same string:fret places with the same
// finger on each), grouped. Groups and their members keep the list's order; a variant with no note at
// this step is in no group.
export function groupVariants(variants) {
  const groups = new Map();
  variants.forEach((v) => {
    if (!v.voicing || !v.voicing.length) return;
    const way = v.voicing.map((p) => {
      const key = `${p.string}:${p.fret}`;
      return `${key}=${v.fingers && v.fingers.has(key) ? v.fingers.get(key) : ''}`;
    }).sort().join();
    if (!groups.has(way)) groups.set(way, []);
    groups.get(way).push(v);
  });
  return [...groups.values()];
}

// A dot cut into equal pie slices, one per colour, from the top going round the left side first.
function splitDot(cx, cy, r, colors) {
  const dot = el('g', {});
  const point = (i) => {
    const a = (2 * Math.PI * i) / colors.length;
    const round = (n) => Math.round(n * 100) / 100;
    return `${round(cx - r * Math.sin(a))} ${round(cy - r * Math.cos(a))}`;
  };
  colors.forEach((fill, i) => {
    dot.appendChild(el('path', { d: `M ${cx} ${cy} L ${point(i)} A ${r} ${r} 0 0 0 ${point(i + 1)} Z`, fill }));
  });
  return dot;
}

// The options' dots for a string:fret, side by side in option order and centred in the cell. A dot with
// the cell to itself has the normal dot's size; dots that share a cell are small, and smaller and closer
// when there are more than three. Options that play the step the same way share one
// dot, split into their colours, at the place of the first of them. A dot of the selected option has a
// dark ring.
function drawVariants(g, variants, labelMode, tuning, from, onNeck) {
  const cells = new Map();   // "string:fret" -> { string, fret, dots: groups of variants using it }
  groupVariants(variants).forEach((group) => group[0].voicing.forEach((p) => {
    if (!onNeck(p.fret)) return;
    const key = `${p.string}:${p.fret}`;
    if (!cells.has(key)) cells.set(key, { string: p.string, fret: p.fret, dots: [] });
    if (!cells.get(key).dots.includes(group)) cells.get(key).dots.push(group);
  }));
  cells.forEach(({ string, fret, dots }, key) => {
    const n = dots.length;
    const lone = n === 1;
    const r = lone ? DOT_R : n > 3 ? 5 : 6;
    // The open column is narrower than a fret cell: it lies between the string names and the nut.
    const cellW = fret === 0 ? 30 : FRET_W;
    const mid = fret === 0 ? PAD_LEFT - 17 : fretX(fret, from);
    const gap = n > 1 ? Math.min(2 * r + 0.5, (cellW - 2 * r) / (n - 1)) : 0;
    const cy = stringY(string);
    dots.forEach((group, i) => {
      const cx = mid + (i - (n - 1) / 2) * gap;
      const split = group.length > 1;
      const selected = group.some((v) => v.selected);
      const dot = split ? splitDot(cx, cy, r, group.map((v) => v.color)) : el('circle', { cx, cy, r, fill: group[0].color });
      dot.setAttribute('data-pos', key);
      dot.setAttribute('class', `fb-dot${split ? ' fb-dot-split' : ''}${selected ? ' selected' : ''}`);
      // The open column has no neck behind it: its ring takes the theme's ink, which shows on either page colour.
      if (selected) {
        const ring = split ? dot.appendChild(el('circle', { cx, cy, r, fill: 'none', class: 'fb-dot-ring' })) : dot;
        ring.setAttribute('stroke', '#111');
        ring.setAttribute('stroke-width', lone ? 2.5 : 1.75);
        if (fret === 0) ring.setAttribute('style', 'stroke:var(--fb-ink,#111)');
      }
      g.appendChild(dot);
      const { fingers } = group[0];
      const finger = fingers && fingers.has(key) ? '' + fingers.get(key) : '' + fret;
      const num = htmlLabel({ x: cx, y: cy, fontSize: lone ? 9 : 8, anchor: 'middle', vAlign: 'middle', css: 'color:#fff;font-weight:700;', text: finger });
      num.setAttribute('class', 'fb-dot-label');
      num.setAttribute('data-pos', key);
      g.appendChild(num);
    });
    if (labelMode === 'note') {
      const name = (noteAt(string, fret, tuning) || {}).name;
      if (!name) return;
      const note = htmlLabel({ x: mid, y: cy + (lone ? 13 : 10.5), fontSize: 8, anchor: 'middle', vAlign: 'middle',
        css: `color:${fret === 0 ? 'var(--fb-ink,#222)' : '#222'};font-weight:700;`, text: name });
      note.setAttribute('class', 'fb-cell-note');
      g.appendChild(note);
    }
  });
}

// Where each legend entry goes: left to right, wrapping at the neck's width.
function layoutLegend(variants, width) {
  let x = 4, row = 0;
  const items = variants.map((v, i) => {
    const text = `${i + 1} ${v.label}`;
    const w = 14 + Math.ceil(text.length * LEGEND_CHAR_W * (v.selected ? 1.05 : 1)) + 14;
    if (x > 4 && x + w > width) { x = 4; row += 1; }
    const item = { x, row, text, color: v.color, selected: v.selected };
    x += w;
    return item;
  });
  return { items, rows: items.length ? row + 1 : 0 };
}

function drawLegend(g, legend, top) {
  legend.items.forEach(({ x, row, text, color, selected }) => {
    const y = top + row * LEGEND_ROW + 8;
    g.appendChild(el('rect', { x, y: y - 5, width: 10, height: 10, rx: 2, fill: color, class: 'fb-legend-swatch' }));
    const label = htmlLabel({ x: x + 14, y, fontSize: 9.5, vAlign: 'middle',
      css: `color:var(--fb-ink,#6b5836);font-weight:${selected ? 700 : 400};opacity:${selected ? 0.8 : 0.6};`, text });
    label.setAttribute('class', selected ? 'fb-legend-item selected' : 'fb-legend-item');
    g.appendChild(label);
  });
}
