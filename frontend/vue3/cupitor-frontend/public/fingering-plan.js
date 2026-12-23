// Guitar fingering planner: dynamic programming over onset groups (best state per state key).
// Strings: 1 = high E ... 6 = low E. Frets 0-19. Fingers: 0 open, 1 index ... 4 pinky.
// A "hand position" pos (1-16) is the fret under finger 1. Finger k's home fret is pos + k - 1;
// a fretted note may take any finger within two frets of home (offHome cost), finger 1 may reach
// back to pos - 1 and finger 4 forward to pos + 4 (stretch cost).

const STANDARD_TUNING = [64, 59, 55, 50, 45, 40];   // open-string MIDI numbers, string 1 first
const MAX_FRET = 19;
const MAX_POS = 16;
const STATE_CAP = 500;   // safety bound on states kept per group (cheapest first); only pathological input reaches it
const MAX_RELEASE = 3;
const MAX_SUBSET_GROUP = 10;   // an impossible chord of up to this many notes is searched for its largest playable subset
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

// Two states with the same hand position and held notes differ only in their last fingers, which
// only matter through fingerJump in the next group that presses fingers (at most 4 of them).
const MAX_JUMP_SAVING = 4 * W.fingerJump;

function candidatesFor(midi, printedString, tuning) {
  const out = [];
  for (let s = 1; s <= 6; s++) {
    const fret = midi - tuning[s - 1];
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

function heldKey(held) {
  let k = '';
  for (const h of held) k += h.idx + ',' + h.string + ',' + h.fret + ',' + h.finger + ',' + h.until + ';';
  return k;
}

// Every way to play `group` (array of {idx, cands, lock}) from hand position pos0 with the
// notes `held` (already filtered to those still sounding) pressed. This does not depend on the
// previous group's fingers, so it is cached and shared by all states and all anchors.
// Children keep only the held notes that still sound at nextOnset.
// child = { pos, held, hk, cost, shift, picks: [[idx,string,fret,finger]], fs: [[finger,string]], last, lk }
function build(group, pos0, held, nextOnset) {
  const heldStrings = new Set(held.map(h => h.string));
  const heldFretted = held.filter(h => h.fret > 0);

  let poses;
  const anyFretted = group.some(n => n.cands.some(c => c.fret > 0));
  if (heldFretted.length || !anyFretted) poses = [pos0];
  else {
    const set = new Set([pos0]);
    const multi = group.length > 1;
    for (const n of group) for (const c of n.cands) {
      if (c.fret === 0) continue;
      const lo = Math.max(1, c.fret - (multi ? 4 : 3)), hi = Math.min(MAX_POS, multi ? c.fret + 1 : c.fret);
      if (!multi && pos0 >= lo && pos0 <= hi) continue;
      for (let p = lo; p <= hi; p++) set.add(p);
    }
    // a hand position is useless if some note has no string it can reach from there
    poses = [...set].filter(pos => group.every(n => n.cands.some(c => c.fret === 0 || (c.fret >= pos - 1 && c.fret <= pos + 4))));
  }
  // a lone note with a free hand takes its home finger (or a stretch); chords and held notes may bend
  const maxOff = group.length > 1 || heldFretted.length ? 2 : 1;

  const children = [];
  const picks = [];
  const heldOpen = held.filter(h => h.fret === 0).map(h => ({ finger: 0, fret: 0, string: h.string }));
  for (const pos of poses) {
    const shift = pos === pos0 ? 0 : W.shiftBase + W.shiftPerFret * Math.abs(pos - pos0);
    const usedStrings = new Set(heldStrings);
    const sounding = heldFretted.map(h => ({ finger: h.finger, fret: h.fret, string: h.string }));
    const rec = (i, cost, barreCount) => {
      if (i === group.length) {
        if (barreCount > 0) {   // only a finger-1 barre can sit over an open string
          const all = sounding.concat(picks.filter(p => p[2] === 0).map(p => ({ finger: 0, fret: 0, string: p[1] })),
            heldOpen);
          if (barreOverOpen(all)) return;
        }
        const total = cost + (barreCount > 0 ? W.barre + W.barreExtra * (barreCount - 1) : 0);
        const last = {};
        const fs = [];
        let lk = '';
        picks.forEach(p => { if (p[3] > 0) { last[p[3]] = p[1]; fs.push([p[3], p[1]]); } });
        for (const f in last) lk += f + ':' + last[f] + ';';
        const newHeld = held.concat(picks.map((p, k) => ({ idx: p[0], string: p[1], fret: p[2], finger: p[3], until: group[k].until })))
          .filter(h => h.until > nextOnset);
        children.push({ pos, held: newHeld, hk: pos + '|' + heldKey(newHeld), hkOnly: heldKey(newHeld), cost: total, shift,
          picks: picks.map(p => p.slice()), fs, last, lk });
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
          const add = W.fretted + W.offHome * off + (k === 4 ? W.pinky : 0) + (stretch ? W.stretch : 0)
            + (c.fret > 12 ? W.highFret * (c.fret - 12) : 0);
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

const buildCache = new WeakMap();   // group array -> Map(pos|heldKey -> children)
function childrenOf(group, pos, held, hk, nextOnset) {
  let m = buildCache.get(group);
  if (!m) { m = new Map(); buildCache.set(group, m); }
  const key = pos + '|' + hk;
  let ch = m.get(key);
  if (!ch) { ch = build(group, pos, held, nextOnset); m.set(key, ch); }
  return ch;
}

function buildGroups(notes, locks, tuning) {
  const placeable = [];   // search notes
  const unplaced = [];
  const droppedLocks = [];
  const droppedPrinted = [];   // printed fingers that could not be used (not locks the user made)
  const tieOrigin = {};   // tie note idx -> idx of the note it continues
  const twinOf = {};      // unison note idx -> idx of the note it shares its position with
  const byMidi = new Map();
  const unisons = new Map();   // onset:grace:midi -> { n, twins }
  const entries = [];
  for (const n of notes) {
    const hist = byMidi.get(n.midi) || [];
    if (n.tieContinue) {
      let o = null;
      for (let j = hist.length - 1; j >= 0; j--) if (hist[j].end >= n.onset) { o = hist[j]; break; }
      if (o) { tieOrigin[n.noteIdx] = o.noteIdx; hist.push(n); byMidi.set(n.midi, hist); continue; }
    }
    hist.push(n); byMidi.set(n.midi, hist);
    // the same pitch at the same time in two voices is one physical note
    const ukey = n.onset + ':' + (n.grace ? 1 : 0) + ':' + n.midi;
    const first = unisons.get(ukey);
    if (first) { first.twins.push(n); twinOf[n.noteIdx] = first.n.noteIdx; continue; }
    const entry = { n, twins: [] };
    unisons.set(ukey, entry);
    entries.push(entry);
  }
  for (const { n, twins } of entries) {
    const all = [n, ...twins];
    const printedString = all.map(x => x.printedString).find(v => v) || null;
    const cands = candidatesFor(n.midi, printedString, tuning);
    if (!cands.length) { unplaced.push(n.noteIdx); continue; }
    // an explicit lock on any of the twins wins over a printed finger
    let lockIdx = n.noteIdx;
    let lock = null, printed = false;
    for (const x of all) if (locks[x.noteIdx] != null) { lock = locks[x.noteIdx]; lockIdx = x.noteIdx; break; }
    if (lock == null) for (const x of all) if (x.printedFinger != null) { lock = x.printedFinger; lockIdx = x.noteIdx; printed = true; break; }
    if (lock != null && !lockPossible(cands, lock)) { (printed ? droppedPrinted : droppedLocks).push(lockIdx); lock = null; }
    placeable.push({ idx: n.noteIdx, lockIdx, printed, onset: n.onset, grace: !!n.grace, cands, lock,
      until: Math.max(...all.map(x => (x.heldUntil != null ? x.heldUntil : x.end))), midi: n.midi });
  }
  const map = new Map();
  for (const n of placeable) {
    const key = n.onset * 2 + (n.grace ? 0 : 1);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(n);
  }
  const groups = [...map.keys()].sort((a, b) => a - b).map(k => map.get(k).sort((a, b) => a.midi - b.midi));
  return { groups, unplaced, droppedLocks, droppedPrinted, tieOrigin, twinOf };
}

// One DP step: keep the cheapest state per key. release = number of held notes lifted early.
function step(states, group, nextOnset, anchor, release, cap) {
  const best = new Map();
  const bucketMin = new Map();   // best score per (hand position, held notes), whatever the last fingers
  for (const st0 of states) {
    const variants = release === 0 ? [{ held: st0.held, hk: st0.hk, rel: null }]
      : subsets(st0.held, release).map(rel => {
        const held = st0.held.filter(h => !rel.includes(h));
        return { held, hk: heldKey(held), rel };
      });
    const first = st0.back === null;   // the start position is free to choose
    for (const v of variants) {
      const relCost = release * W.releaseEarly;
      for (const ch of childrenOf(group, st0.pos, v.held, v.hk, nextOnset)) {
        let jump = 0;
        const fs = ch.fs;
        for (let q = 0; q < fs.length; q++) {
          const ls = st0.last[fs[q][0]];
          if (ls !== undefined && ls !== fs[q][1]) jump += W.fingerJump;
        }
        const cost = st0.cost + ch.cost + relCost + jump + (first ? 0 : ch.shift);
        const bias = st0.bias + W.bias * Math.abs(ch.pos - anchor);
        const score = cost + bias;
        const lk = ch.fs.length ? ch.lk : st0.lk;
        const bm = bucketMin.get(ch.hk);
        if (bm === undefined || score < bm) bucketMin.set(ch.hk, score);
        else if (score > bm + MAX_JUMP_SAVING) continue;   // the next group can win back at most this much
        const key = ch.hk + '#' + lk;
        const prev = best.get(key);
        if (!prev || score < prev.score) {
          best.set(key, { pos: ch.pos, held: ch.held, hk: ch.hkOnly, last: ch.fs.length ? ch.last : st0.last, lk,
            cost, bias, score, bk: ch.hk, back: { parent: st0.back, picks: ch.picks, rel: v.rel, at: group[0].onset } });
        }
      }
    }
  }
  let out = [];
  for (const st of best.values()) if (st.score <= bucketMin.get(st.bk) + MAX_JUMP_SAVING) out.push(st);
  if (out.length > cap) out = out.sort((a, b) => a.score - b.score).slice(0, cap);
  return out;
}

// Play the group normally; if that fails, lift held notes early, fewest first.
function stepOrRelease(states, group, nextOnset, anchor, cap) {
  let next = step(states, group, nextOnset, anchor, 0, cap);
  for (let r = 1; !next.length && r <= MAX_RELEASE; r++) next = step(states, group, nextOnset, anchor, r, cap);
  return next;
}

// An impossible chord: the smallest number of inner notes to leave out (the lowest and the highest
// stay), trying every subset of that size and keeping the cheapest result. null when even the two
// outer notes cannot be played together.
function dropFewestInner(states, group, nextOnset, anchor, cap) {
  const inner = group.slice(1, -1);
  for (let d = 1; d <= inner.length; d++) {
    let best = null;
    for (const drop of subsets(inner, d)) {
      const trial = group.filter(n => !drop.includes(n));
      const res = stepOrRelease(states, trial, nextOnset, anchor, cap);
      if (!res.length) continue;
      const top = res.reduce((a, b) => (b.score < a.score ? b : a)).score;
      if (!best || top < best.top) best = { top, next: res, group: trial, dropped: drop };
    }
    if (best) return best;
  }
  return null;
}

function prepare(notes, locks, tuning) {
  return buildGroups(notes, locks, tuning);
}

function run(prep, notes, anchor, cap) {
  const { groups, tieOrigin, twinOf } = prep;
  const unplaced = prep.unplaced.slice();
  const droppedLocks = prep.droppedLocks.slice();
  const droppedPrinted = prep.droppedPrinted.slice();
  const dropLock = (n) => (n.printed ? droppedPrinted : droppedLocks).push(n.lockIdx);
  let states = [{ pos: anchor, held: [], hk: '', last: {}, lk: '', cost: 0, bias: 0, score: 0, back: null }];
  for (let gi = 0; gi < groups.length; gi++) {
    let group = groups[gi];
    const nextOnset = gi + 1 < groups.length ? groups[gi + 1][0].onset : Infinity;
    let next = [];
    const locked = group.filter(n => n.lock != null);
    // drop as few locks as possible: none, then one at a time, then two ...
    for (let d = 0; d <= locked.length && !next.length; d++) {
      let bestNext = null, bestDrop = null;
      for (const drop of subsets(locked, d)) {
        const trial = d === 0 ? group : group.map(n => (drop.includes(n) ? { ...n, lock: null } : n));
        const res = stepOrRelease(states, trial, nextOnset, anchor, cap);
        const top = res.length ? res.reduce((a, b) => (b.score < a.score ? b : a)).score : 0;
        if (res.length && (!bestNext || top < bestNext.top)) { bestNext = { res, top }; bestDrop = drop; }
      }
      if (bestNext) { next = bestNext.res; bestDrop.forEach(dropLock); }
    }
    if (!next.length) {
      // still impossible: drop all locks, then as few inner notes as possible (beyond MAX_SUBSET_GROUP notes: middle first)
      locked.forEach(dropLock);
      group = group.map(n => ({ ...n, lock: null }));
      const fewest = group.length <= MAX_SUBSET_GROUP ? dropFewestInner(states, group, nextOnset, anchor, cap) : null;
      if (fewest) {
        fewest.dropped.forEach(n => unplaced.push(n.idx));
        group = fewest.group; next = fewest.next;
      }
      while (!next.length && group.length > 1) {
        const drop = group.length > 2 ? Math.floor((group.length - 1) / 2) : 0;
        unplaced.push(group[drop].idx);
        group = group.filter((_, i) => i !== drop);
        next = stepOrRelease(states, group, nextOnset, anchor, cap);
      }
    }
    if (!next.length) {
      unplaced.push(group[0].idx);
      // nothing was played: the held notes only need trimming to what still sounds
      states = states.map(st => ({ ...st, held: st.held.filter(h => h.until > nextOnset) , hk: heldKey(st.held.filter(h => h.until > nextOnset)) }));
      continue;
    }
    states = next;
  }
  const best = states.reduce((a, b) => (b.score < a.score ? b : a));
  const assign = {};
  const releases = [];
  for (let p = best.back; p; p = p.parent) {
    for (const [idx, string, fret, finger] of p.picks) assign[idx] = { string, fret, finger };
  }
  // releases carry the group's onset, so walk the states' back pointers with their groups
  collectReleases(best, releases);
  // a unison twin shares the position of the note it was merged into
  for (const t of Object.keys(twinOf)) {
    if (assign[twinOf[t]]) assign[t] = { ...assign[twinOf[t]] };
    else unplaced.push(Number(t));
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
    droppedLocks: droppedLocks.sort((a, b) => a - b), droppedPrinted: droppedPrinted.sort((a, b) => a - b), releases };
}

function collectReleases(best, out) {
  for (let p = best.back; p; p = p.parent) {
    if (p.rel) p.rel.forEach(h => out.push({ noteIdx: h.idx, at: p.at }));
  }
  out.sort((a, b) => a.at - b.at || a.noteIdx - b.noteIdx);
}

// `cap` is for tests that want a wider search.
export function planFingering(notes, { anchor = 1, locks = {}, cap = STATE_CAP, tuning = STANDARD_TUNING } = {}) {
  return run(prepare(notes, locks, tuning), notes, anchor, cap);
}

export function fingeringOptions(notes, { locks = {}, cap = STATE_CAP, tuning = STANDARD_TUNING } = {}) {
  const prep = prepare(notes, locks, tuning);   // the three anchors share groups and cached hand shapes
  const seen = new Set();
  const out = [];
  for (const [anchor, label] of ANCHORS) {
    const plan = run(prep, notes, anchor, cap);
    const key = JSON.stringify(plan.assign);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...plan, label });
  }
  return out.sort((a, b) => a.cost - b.cost);
}

// The tuning shifted by -12, 0 or +12 semitones that leaves the fewest notes outside frets 0-19.
// Written pitch is kept as is; this fits the guitar's register to it, for parts that sound an octave
// lower than written and for tunings stated an octave off the notes. A tie goes to the shift the
// part's <octave-change> implies (-1: written an octave up, so +12), otherwise to 0.
export function fitTuningToNotes(tuning, notes, octaveChange = 0) {
  const base = tuning && tuning.length === 6 ? tuning : STANDARD_TUNING;
  const implied = octaveChange < 0 ? 12 : octaveChange > 0 ? -12 : 0;
  let best = 0, bestMiss = Infinity;
  for (const shift of [...new Set([implied, 0, 12, -12])]) {
    let miss = 0;
    for (const n of notes || []) {
      if (!base.some(open => n.midi - open - shift >= 0 && n.midi - open - shift <= MAX_FRET)) miss++;
    }
    if (miss < bestMiss) { best = shift; bestMiss = miss; }
  }
  return base.map(m => m + best);
}
