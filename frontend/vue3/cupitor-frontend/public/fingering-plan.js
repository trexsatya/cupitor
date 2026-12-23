// Guitar fingering planner: beam search over onset groups.
// Strings: 1 = high E ... 6 = low E. Frets 0-19. Fingers: 0 open, 1 index ... 4 pinky.
// A "hand position" pos (1-16) is the fret under finger 1. Finger k's home fret is pos + k - 1;
// a fretted note may take any finger within two frets of home (offHome cost), finger 1 may reach
// back to pos - 1 and finger 4 forward to pos + 4 (stretch cost).

const OPEN_MIDI = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };
const MAX_FRET = 19;
const MAX_POS = 16;
const BEAM_WIDTH = 40;
const CHORD_BEAM_WIDTH = 4;   // chords branch far more, so keep fewer states after them
const MAX_RELEASE = 3;
const ANCHORS = [[1, 'Open position'], [5, 'Middle of the neck'], [9, 'Up the neck']];

const W = {
  shiftBase: 1,      // any hand shift costs this much
  shiftPerFret: 0.7, // a bigger shift costs more per fret moved
  stretch: 2,        // finger 4 forward or finger 1 back
  fingerJump: 1,     // same finger lands on a different string than in the previous group
  barre: 2,          // finger 1 laid across several strings
  barreExtra: 0.5,   // per extra string in a barre
  fretted: 0.3,      // pressing a string at all; makes open strings preferred
  pinky: 0.8,        // finger 4 is weak
  offHome: 0.4,      // per fret a finger is away from its home fret (pos + finger - 1)
  releaseEarly: 3,   // lifting a held note before it ends, per released note
  highFret: 0.15,    // per fret above 12
  bias: 0.3,         // search bias per group per fret of |pos - anchor| (not in reported cost)
};

function candidatesFor(midi, printedString) {
  const out = [];
  for (let s = 1; s <= 6; s++) {
    const fret = midi - OPEN_MIDI[s];
    if (fret >= 0 && fret <= MAX_FRET) out.push({ string: s, fret });
  }
  if (printedString) {
    const only = out.filter(c => c.string === printedString);
    if (only.length) return only;
  }
  return out;
}

// Can any (string, fret, pos) give this note the locked finger?
function lockPossible(cands, finger) {
  if (finger === 0) return cands.some(c => c.fret === 0);
  // finger k at fret f needs pos = f - k + 1 >= 1; finger 1 can also reach back one fret
  return cands.some(c => c.fret >= 1 && (c.fret - finger + 1 >= 1 || finger === 1));
}

function subsets(arr, r) {
  const out = [];
  const rec = (start, cur) => {
    if (cur.length === r) { out.push(cur.slice()); return; }
    for (let i = start; i < arr.length; i++) { cur.push(arr[i]); rec(i + 1, cur); cur.pop(); }
  };
  rec(0, []);
  return out;
}

// Order rule for fretted fingers sounding together: a lower finger sits on a lower-or-equal fret;
// on the same fret the higher finger is on the thinner string. Only finger 1 may repeat (barre).
// Returns 0 (ok), 1 (ok, barre) or -1 (not allowed).
// A finger-1 barre needs every string between its outermost strings fretted at or above the barre.
function barreOverOpen(entries) {
  let lo = 99, hi = 0, fret = 0, n = 0;
  for (const e of entries) if (e.finger === 1) { n++; fret = e.fret; lo = Math.min(lo, e.string); hi = Math.max(hi, e.string); }
  if (n < 2) return false;
  return entries.some(e => e.fret === 0 && e.string > lo && e.string < hi);
}

function fits(sounding, finger, fret, string) {
  let barre = 0;
  for (const e of sounding) {
    if (e.finger === finger) {
      if (finger !== 1 || e.fret !== fret) return -1;
      barre = 1;
    } else if (e.finger < finger) {
      if (e.fret > fret || (e.fret === fret && string > e.string)) return -1;
      if (fret - e.fret > finger - e.finger + 1) return -1;   // reach
    } else {
      if (fret > e.fret || (fret === e.fret && e.string > string)) return -1;
      if (e.fret - fret > e.finger - finger + 1) return -1;   // reach
    }
  }
  return barre;
}

// Enumerate every way to play `group` (array of {idx, cands, lock}) from `st`.
// Returns children: { pos, held, last, cost, shift, picks: [[idx,string,fret,finger]] }.
function expand(st, group, onset) {
  const held = st.held.filter(h => h.until > onset);
  const heldStrings = new Set(held.map(h => h.string));
  const heldFretted = held.filter(h => h.fret > 0);

  let poses;
  const anyFretted = group.some(n => n.cands.some(c => c.fret > 0));
  if (heldFretted.length || !anyFretted) poses = [st.pos];
  else {
    const set = new Set([st.pos]);
    const multi = group.length > 1;
    for (const n of group) for (const c of n.cands) {
      if (c.fret === 0) continue;
      const lo = Math.max(1, c.fret - (multi ? 4 : 3)), hi = Math.min(MAX_POS, multi ? c.fret + 1 : c.fret);
      if (!multi && st.pos >= lo && st.pos <= hi) continue;
      for (let p = lo; p <= hi; p++) set.add(p);
    }
    // a hand position is useless if some note has no string it can reach from there
    poses = [...set].filter(pos => group.every(n => n.cands.some(c => c.fret === 0 || (c.fret >= pos - 1 && c.fret <= pos + 4))));
  }
  // a lone note with a free hand takes its home finger (or a stretch); chords and held notes may bend
  const maxOff = group.length > 1 || heldFretted.length ? 2 : 1;

  const children = [];
  const picks = [];
  for (const pos of poses) {
    const shift = pos === st.pos ? 0 : W.shiftBase + W.shiftPerFret * Math.abs(pos - st.pos);
    const usedStrings = new Set(heldStrings);
    const heldOpen = held.filter(h => h.fret === 0).map(h => ({ finger: 0, fret: 0, string: h.string }));
    const sounding = heldFretted.map(h => ({ finger: h.finger, fret: h.fret, string: h.string }));
    const rec = (i, cost, barreCount) => {
      if (i === group.length) {
        const all = sounding.concat(picks.filter(p => p[2] === 0).map(p => ({ finger: 0, fret: 0, string: p[1] })),
          heldOpen);
        if (barreOverOpen(all)) return;
        const total = cost + (barreCount > 0 ? W.barre + W.barreExtra * (barreCount - 1) : 0);
        const last = {};
        picks.forEach(p => { if (p[3] > 0) last[p[3]] = p[1]; });
        const newHeld = held.concat(picks.map((p, k) => ({ string: p[1], fret: p[2], finger: p[3], until: group[k].until })));
        children.push({ pos, held: newHeld, last: picks.some(p => p[3] > 0) ? last : st.last,
          cost: total, shift, picks: picks.map(p => p.slice()) });
        return;
      }
      const n = group[i];
      for (const c of n.cands) {
        if (usedStrings.has(c.string)) continue;
        if (c.fret === 0) {
          if (n.lock != null && n.lock !== 0) continue;
          usedStrings.add(c.string); picks.push([n.idx, c.string, 0, 0]);
          rec(i + 1, cost, barreCount);
          picks.pop(); usedStrings.delete(c.string);
          continue;
        }
        if (n.lock === 0) continue;
        if (c.fret < pos - 1 || c.fret > pos + 4) continue;
        for (let k = 1; k <= 4; k++) {
          if (n.lock != null && n.lock !== k) continue;
          const off = Math.abs(c.fret - (pos + k - 1));
          if (off > maxOff) continue;
          const stretch = (k === 1 && c.fret === pos - 1) || (k === 4 && c.fret === pos + 4);
          if (maxOff === 1 && off === 1 && !stretch) continue;
          const fit = fits(sounding, k, c.fret, c.string);
          if (fit < 0) continue;
          let add = W.fretted + W.offHome * off + (k === 4 ? W.pinky : 0) + (stretch ? W.stretch : 0)
            + (c.fret > 12 ? W.highFret * (c.fret - 12) : 0);
          const prevString = st.last[k];
          if (prevString !== undefined && prevString !== c.string) add += W.fingerJump;
          usedStrings.add(c.string); sounding.push({ finger: k, fret: c.fret, string: c.string });
          picks.push([n.idx, c.string, c.fret, k]);
          rec(i + 1, cost + add, barreCount + fit);
          picks.pop(); sounding.pop(); usedStrings.delete(c.string);
        }
      }
    };
    rec(0, 0, 0);
  }
  return children;
}

function stateKey(s) {
  let k = s.pos + '|';
  for (const h of s.held) k += h.string + ',' + h.fret + ',' + h.finger + ',' + h.until + ';';
  k += '|';
  for (const f in s.last) k += f + ':' + s.last[f] + ';';
  return k;
}

function buildGroups(notes, locks) {
  const placeable = [];   // search notes
  const unplaced = [];
  const droppedLocks = [];
  const tieOrigin = {};   // tie note idx -> idx of the note it continues
  const byMidi = new Map();
  for (const n of notes) {
    const hist = byMidi.get(n.midi) || [];
    if (n.tieContinue) {
      let o = null;
      for (let j = hist.length - 1; j >= 0; j--) if (hist[j].end >= n.onset) { o = hist[j]; break; }
      if (o) { tieOrigin[n.noteIdx] = o.noteIdx; hist.push(n); byMidi.set(n.midi, hist); continue; }
    }
    hist.push(n); byMidi.set(n.midi, hist);
    const cands = candidatesFor(n.midi, n.printedString);
    if (!cands.length) { unplaced.push(n.noteIdx); continue; }
    let lock = locks[n.noteIdx];
    if (lock == null && n.printedFinger != null) lock = n.printedFinger;
    if (lock != null && !lockPossible(cands, lock)) { droppedLocks.push(n.noteIdx); lock = null; }
    placeable.push({ idx: n.noteIdx, onset: n.onset, grace: !!n.grace, cands, lock,
      until: n.heldUntil != null ? n.heldUntil : n.end, midi: n.midi });
  }
  const map = new Map();
  for (const n of placeable) {
    const key = n.onset * 2 + (n.grace ? 0 : 1);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(n);
  }
  const groups = [...map.keys()].sort((a, b) => a - b).map(k => map.get(k).sort((a, b) => a.midi - b.midi));
  return { groups, unplaced, droppedLocks, tieOrigin };
}

// One beam step. release = number of held notes lifted early (each costs releaseEarly).
function step(beam, group, anchor, release = 0) {
  const best = new Map();
  const onset = group[0].onset;
  for (const st0 of beam) {
    const active = st0.held.filter(h => h.until > onset);
    const variants = release === 0 ? [{ st: st0, rel: [] }]
      : subsets(active, release).map(rel => ({
        st: { ...st0, held: active.filter(h => !rel.includes(h)) }, rel }));
    for (const { st } of variants) {
      const relCost = release * W.releaseEarly;
      for (const ch of expand(st, group, onset)) {
        const first = st0.path === null;   // the start position is free to choose
        const total = st0.cost + ch.cost + relCost;
        const bias = st0.bias + W.bias * Math.abs(ch.pos - anchor) + (first ? 0 : ch.shift);
        const score = total + bias;
        const key = stateKey(ch);
        const prev = best.get(key);
        if (!prev || score < prev.score) {
          best.set(key, { pos: ch.pos, held: ch.held, last: ch.last, cost: total + (first ? 0 : ch.shift), bias, score,
            path: { parent: st0.path, picks: ch.picks } });
        }
      }
    }
  }
  return [...best.values()].sort((a, b) => a.score - b.score).slice(0, group.length > 1 ? CHORD_BEAM_WIDTH : BEAM_WIDTH);
}

// Play the group normally; if that fails, lift held notes early, fewest first.
function stepOrRelease(beam, group, anchor) {
  let next = step(beam, group, anchor);
  for (let r = 1; !next.length && r <= MAX_RELEASE; r++) next = step(beam, group, anchor, r);
  return next;
}

export function planFingering(notes, { anchor = 1, locks = {} } = {}) {
  const { groups, unplaced, droppedLocks, tieOrigin } = buildGroups(notes, locks);
  let beam = [{ pos: anchor, held: [], last: {}, cost: 0, bias: 0, score: 0, path: null }];
  for (const g of groups) {
    let group = g;
    let next = [];
    const locked = group.filter(n => n.lock != null);
    // drop as few locks as possible: none, then one at a time, then two ...
    for (let d = 0; d <= locked.length && !next.length; d++) {
      let bestNext = null, bestDrop = null;
      for (const drop of subsets(locked, d)) {
        const trial = group.map(n => (drop.includes(n) ? { ...n, lock: null } : n));
        const res = stepOrRelease(beam, trial, anchor);
        if (res.length && (!bestNext || res[0].score < bestNext[0].score)) { bestNext = res; bestDrop = drop; }
      }
      if (bestNext) { next = bestNext; bestDrop.forEach(n => droppedLocks.push(n.idx)); }
    }
    if (!next.length) {
      // still impossible: drop all locks and then inner notes, middle first
      locked.forEach(n => droppedLocks.push(n.idx));
      group = group.map(n => ({ ...n, lock: null }));
      while (!next.length && group.length > 1) {
        const drop = group.length > 2 ? Math.floor((group.length - 1) / 2) : 0;
        unplaced.push(group[drop].idx);
        group = group.filter((_, i) => i !== drop);
        next = stepOrRelease(beam, group, anchor);
      }
    }
    if (!next.length) { unplaced.push(group[0].idx); continue; }
    beam = next;
  }
  const best = beam.reduce((a, b) => (b.score < a.score ? b : a));
  const assign = {};
  for (let p = best.path; p; p = p.parent) {
    for (const [idx, string, fret, finger] of p.picks) assign[idx] = { string, fret, finger };
  }
  // tied-to notes copy the note they continue (notes are sorted, so origins come first)
  for (const n of notes) {
    if (!(n.noteIdx in tieOrigin)) continue;
    let o = tieOrigin[n.noteIdx];
    while (o in tieOrigin) o = tieOrigin[o];
    if (assign[o]) assign[n.noteIdx] = { ...assign[o] };
    else unplaced.push(n.noteIdx);
  }
  return { assign, cost: best.cost, unplaced: unplaced.sort((a, b) => a - b),
    droppedLocks: droppedLocks.sort((a, b) => a - b) };
}

export function fingeringOptions(notes, { locks = {} } = {}) {
  const seen = new Set();
  const out = [];
  for (const [anchor, label] of ANCHORS) {
    const plan = planFingering(notes, { anchor, locks });
    const key = JSON.stringify(plan.assign);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...plan, label });
  }
  return out.sort((a, b) => a.cost - b.cost);
}
