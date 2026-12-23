// Guitar fingering planner: beam search over onset groups.
// Strings: 1 = high E ... 6 = low E. Frets 0-19. Fingers: 0 open, 1 index ... 4 pinky.
// A "hand position" pos (1-16) is the fret under finger 1. A fretted note at fret f takes
// finger f - pos + 1; 0 means finger 1 stretched back, 5 means finger 4 stretched forward.

const OPEN_MIDI = { 1: 64, 2: 59, 3: 55, 4: 50, 5: 45, 6: 40 };
const MAX_FRET = 19;
const MAX_POS = 16;
const BEAM_WIDTH = 40;
const ANCHORS = [[1, 'Open position'], [5, 'Middle of the neck'], [9, 'Up the neck']];

const W = {
  shiftBase: 1,      // any hand shift costs this much
  shiftPerFret: 0.7, // a bigger shift costs more per fret moved
  stretch: 2,        // finger 4 forward or finger 1 back
  fingerJump: 1,     // same finger lands on a different string than in the previous group
  barre: 2,          // finger 1 laid across several strings
  barreExtra: 0.5,   // per extra string in a barre
  fretted: 0.3,      // pressing a string at all; makes open strings preferred
  pinky: 0.3,        // finger 4 is weak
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

function fingerFor(fret, pos) {
  if (fret === 0) return { finger: 0, stretch: false };
  const k = fret - pos + 1;
  if (k === 0) return { finger: 1, stretch: true };
  if (k === 5) return { finger: 4, stretch: true };
  if (k >= 1 && k <= 4) return { finger: k, stretch: false };
  return null;
}

// Can any (string, fret, pos) give this note the locked finger?
function lockPossible(cands, finger) {
  if (finger === 0) return cands.some(c => c.fret === 0);
  // finger k at fret f needs pos = f - k + 1 >= 1; finger 1 can also reach back one fret
  return cands.some(c => c.fret >= 1 && (c.fret - finger + 1 >= 1 || finger === 1));
}

// Enumerate every way to play `group` (array of {idx, cands, lock}) from `st`.
// Returns children: { pos, held, last, cost, picks: [[idx,string,fret,finger]] }.
function expand(st, group, onset, anchor) {
  const held = st.held.filter(h => h.until > onset);
  const heldStrings = new Set(held.map(h => h.string));
  const heldFretted = held.some(h => h.fret > 0);
  const fingerFret = {};
  held.forEach(h => { if (h.finger > 0) fingerFret[h.finger] = h.fret; });

  let poses;
  if (heldFretted) poses = [st.pos];
  else {
    const set = new Set([st.pos]);
    const multi = group.length > 1;
    for (const n of group) for (const c of n.cands) {
      if (c.fret === 0) continue;
      const lo = Math.max(1, c.fret - (multi ? 4 : 3)), hi = Math.min(MAX_POS, multi ? c.fret + 1 : c.fret);
      if (!multi && st.pos >= lo && st.pos <= hi) continue;
      for (let p = lo; p <= hi; p++) set.add(p);
    }
    poses = [...set];
  }
  const anyFretted = group.some(n => n.cands.some(c => c.fret > 0));
  if (!anyFretted) poses = [st.pos];

  const children = [];
  const picks = [];
  for (const pos of poses) {
    const shift = pos === st.pos ? 0 : W.shiftBase + W.shiftPerFret * Math.abs(pos - st.pos);
    const usedStrings = new Set(heldStrings);
    const ff = { ...fingerFret };
    const rec = (i, cost, barreCount) => {
      if (i === group.length) {
        const total = cost + (barreCount > 0 ? W.barre + W.barreExtra * (barreCount - 1) : 0);
        const last = {};
        picks.forEach(p => { if (p[3] > 0) last[p[3]] = p[1]; });
        const newHeld = held.concat(picks.map((p, k) => ({ string: p[1], fret: p[2], finger: p[3], until: group[k].until })));
        children.push({ pos, held: newHeld, last: picks.some(p => p[3] > 0) ? last : st.last,
          cost: total + shift, picks: picks.map(p => p.slice()) });
        return;
      }
      const n = group[i];
      for (const c of n.cands) {
        if (usedStrings.has(c.string)) continue;
        const f = fingerFor(c.fret, pos);
        if (!f) continue;
        if (n.lock != null && f.finger !== n.lock) continue;
        let add = 0, barre = barreCount;
        if (f.finger > 0) {
          if (ff[f.finger] !== undefined) {
            if (f.finger !== 1 || ff[1] !== c.fret) continue;   // finger busy, not a barre
            barre = barreCount + 1;
          }
          add += W.fretted + (f.finger === 4 ? W.pinky : 0) + (f.stretch ? W.stretch : 0)
            + (c.fret > 12 ? W.highFret * (c.fret - 12) : 0);
          const prevString = st.last[f.finger];
          if (prevString !== undefined && prevString !== c.string) add += W.fingerJump;
        }
        usedStrings.add(c.string);
        const hadFinger = ff[f.finger];
        if (f.finger > 0) ff[f.finger] = c.fret;
        picks.push([n.idx, c.string, c.fret, f.finger]);
        rec(i + 1, cost + add, barre);
        picks.pop();
        if (f.finger > 0 && hadFinger === undefined) delete ff[f.finger];
        usedStrings.delete(c.string);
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

function step(beam, group, anchor) {
  const best = new Map();
  const onset = group[0].onset;
  for (const st of beam) {
    for (const ch of expand(st, group, onset, anchor)) {
      const total = st.cost + ch.cost;
      const bias = st.bias + W.bias * Math.abs(ch.pos - anchor);
      const score = total + bias;
      const key = stateKey(ch);
      const prev = best.get(key);
      if (!prev || score < prev.score) {
        best.set(key, { pos: ch.pos, held: ch.held, last: ch.last, cost: total, bias, score,
          path: { parent: st.path, picks: ch.picks } });
      }
    }
  }
  const arr = [...best.values()].sort((a, b) => a.score - b.score);
  return arr.slice(0, BEAM_WIDTH);
}

export function planFingering(notes, { anchor = 1, locks = {} } = {}) {
  const { groups, unplaced, droppedLocks, tieOrigin } = buildGroups(notes, locks);
  let beam = [{ pos: anchor, held: [], last: {}, cost: 0, bias: 0, score: 0, path: null }];
  for (const g of groups) {
    let group = g;
    let next = step(beam, group, anchor);
    if (!next.length && group.some(n => n.lock != null)) {
      group = group.map(n => { if (n.lock != null) droppedLocks.push(n.idx); return { ...n, lock: null }; });
      next = step(beam, group, anchor);
    }
    while (!next.length && group.length > 1) {
      let drop;
      if (group.length > 2) drop = Math.floor((group.length - 1) / 2);
      else drop = 0;   // two left and still impossible: keep only the highest
      unplaced.push(group[drop].idx);
      group = group.filter((_, i) => i !== drop);
      next = step(beam, group, anchor);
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
