// Guitar fingering planner: dynamic programming over onset groups (best state per state key).
// Strings: 1 = high E ... 6 = low E. Frets 0-19. Fingers: 0 open, 1 index ... 4 pinky.
// A "hand position" pos (1-16) is the fret under finger 1. Finger k's home fret is pos + k - 1;
// a fretted note may take any finger within two frets of home (offHome cost), finger 1 may reach
// back to pos - 1 and finger 4 forward to pos + 4 (stretch cost).
// Which shapes are allowed is counted in frets. What a shape costs is measured along the neck: each
// fret is 2^(-1/12) as wide as the one below it, so the same fret gap is a smaller stretch higher up.
// The unit of neck length is the width of fret 1.

export const STANDARD_TUNING = [64, 59, 55, 50, 45, 40];   // open-string MIDI numbers, string 1 first
const MAX_FRET = 19;
const MAX_POS = 16;
const STATE_CAP = 500;   // safety bound on states kept per group (cheapest first); only pathological input reaches it
const MAX_RELEASE = 3;
const MAX_SUBSET_GROUP = 10;   // an impossible chord of up to this many notes is searched for its largest playable subset
const BASS_BELOW = 6;   // single voice: a note this far below the middle of the phrase's top notes, and a leap this big from the top notes either side, is a bass note
const ANCHORS = [[1, 'Open position'], [5, 'Middle of the neck'], [9, 'Up the neck']];

const W = {
  shiftBase: 1,      // any hand shift costs this much
  shiftPerFret: 0.7, // a bigger shift costs more per fret moved
  stretch: 2,        // finger 4 forward or finger 1 back, per unit of neck length reached
  span: 4,           // two fingers spread wider than is comfortable, per unit of neck length beyond comfort
  fingerJump: 1,     // a finger lands on none of the strings it pressed in the previous group that pressed fingers
  barre: 1,          // finger 1 laid across several strings
  barreExtra: 0.75,  // per note of a barre beyond the second
  barreOpen: 2,      // per open string on the thin side of a barre: the finger has to arch clear of it
  fretted: 0.3,      // pressing a string at all; makes open strings preferred
  pinky: 0.8,        // finger 4 is weak
  offHome: 0.4,      // per unit of neck length a finger is away from its home fret (pos + finger - 1)
  releaseEarly: 3,   // lifting a held note before it ends, per released note
  releaseCut: 0.5,   // the plan that may lift notes early: per released note, times the share of its length that is cut, so a lift comes as late as it can
  highFret: 0.15,    // per fret above 12
  phraseBreak: 100000, // a note that breaks a phrase lock: any candidate that obeys wins, whatever the rest costs (not in reported cost)
  bias: 0.3,         // search bias per group per fret of |pos - anchor| (not in reported cost)
};

// Two states with the same hand position and held notes differ only in their last fingers, which
// only matter through fingerJump in the next group that presses fingers (one jump per finger, so at most 4).
const MAX_JUMP_SAVING = 4 * W.fingerJump;

// FRET_X[n]: how far fret n is from the nut, in widths of fret 1.
const FRET_X = Array.from({ length: MAX_FRET + 8 }, (_, n) => (1 - Math.pow(2, -n / 12)) / (1 - Math.pow(2, -1 / 12)));
const neckDist = (a, b) => Math.abs(FRET_X[a] - FRET_X[b]);
// How far apart neighbouring fingers sit without effort: [unused, index-middle, middle-ring, ring-pinky].
// One finger per fret is inside this everywhere on the neck; the index spreads furthest.
const COMFORT = [0, 1.25, 0.95, 0.95];

// Stretch cost of the fretted fingers sounding together: each finger against the next one in use.
function spanCost(sounding) {
  const fretOf = [0, 0, 0, 0, 0];
  for (const e of sounding) fretOf[e.finger] = e.fret;
  let cost = 0, prev = 0;
  for (let k = 1; k <= 4; k++) {
    if (!fretOf[k]) continue;
    if (prev) {
      let comfort = 0;
      for (let g = prev; g < k; g++) comfort += COMFORT[g];
      const over = neckDist(fretOf[k], fretOf[prev]) - comfort;
      if (over > 0) cost += W.span * over;
    }
    prev = k;
  }
  return cost;
}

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

// Is (string, fret) the lowest-fret place for its pitch in this tuning (frets 0-19)? Then the string
// needs no mark: the player would take it anyway.
export function stringIsObvious(tuning, string, fret) {
  const midi = tuning[string - 1] + fret;
  return !candidatesFor(midi, null, tuning).some(c => c.fret < fret);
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

// No open string can sound between the outermost strings of a finger-1 barre.
// Returns -1 when an open string sounds inside the barre, otherwise the number of open strings
// sounding on its thin side (0 without a barre).
function barreOpens(entries) {
  let lo = 99, hi = 0, n = 0;
  for (const e of entries) if (e.finger === 1) { n++; lo = Math.min(lo, e.string); hi = Math.max(hi, e.string); }
  if (n < 2) return 0;
  let thin = 0;
  for (const e of entries) {
    if (e.fret !== 0) continue;
    if (e.string > lo && e.string < hi) return -1;
    if (e.string < lo) thin++;
  }
  return thin;
}

// Order rule for fretted fingers sounding together: a lower finger sits on a lower-or-equal fret;
// on the same fret the higher finger is on the thinner string. Only finger 1 may repeat (barre).
// Two fingers are never more than (finger gap + 1) frets apart.
// Returns 0 (ok), 1 (ok, barre) or -1 (not allowed).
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
// A held note is { idx, string, fret, finger, from, until }: it sounds from `from` until `until`.
// child = { pos, held, hk, cost, shift, picks: [[idx,string,fret,finger]], fs: [[finger,strings]], last, lk }
// where strings is a bit mask of the strings the finger is on after the group (several for a barre) and last maps finger -> strings.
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
    for (const n of group) if (n.ph && n.ph.position != null && n.cands.some(c => c.fret > 0 && c.fret >= n.ph.position - 1 && c.fret <= n.ph.position + 4)) set.add(n.ph.position);
    // a hand position is useless if some note has no string it can reach from there
    poses = [...set].filter(pos => group.every(n => n.cands.some(c => c.fret === 0 || (c.fret >= pos - 1 && c.fret <= pos + 4))));
  }
  // a lone note with a free hand takes its home finger (or a stretch); chords and held notes may bend
  const maxOff = group.length > 1 || heldFretted.length ? 2 : 1;

  const children = [];
  const picks = [];
  const heldOpen = held.filter(h => h.fret === 0).map(h => ({ finger: 0, fret: 0, string: h.string }));
  // what the held shape costs on its own; a group pays only for what it adds to that
  const heldSpan = spanCost(heldFretted);
  const heldOpens = Math.max(0, barreOpens(heldFretted.concat(heldOpen)));
  const heldBarre = heldFretted.filter(h => h.finger === 1).length > 1;   // a barre is already down
  for (const pos of poses) {
    const shift = pos === pos0 ? 0 : W.shiftBase + W.shiftPerFret * Math.abs(pos - pos0);
    const usedStrings = new Set(heldStrings);
    const sounding = heldFretted.map(h => ({ finger: h.finger, fret: h.fret, string: h.string }));
    const rec = (i, cost, barreCount) => {
      if (i === group.length) {
        // open strings only matter under a barre, and a stretch needs two fretted fingers
        const opens = barreCount > 0 || heldBarre
          ? barreOpens(sounding.concat(picks.filter(p => p[2] === 0).map(p => ({ finger: 0, fret: 0, string: p[1] })), heldOpen)) : 0;
        if (opens < 0) return;
        const span = sounding.length > 1 ? spanCost(sounding) - heldSpan : 0;
        const barreCost = barreCount === 0 ? 0 : heldBarre ? W.barreExtra * barreCount : W.barre + W.barreExtra * (barreCount - 1);
        const total = cost + barreCost + W.barreOpen * (opens - heldOpens) + span;
        const last = {};
        const fs = [];
        let lk = '';
        picks.forEach(p => { if (p[3] > 0) last[p[3]] = (last[p[3]] || 0) | (1 << p[1]); });
        for (const h of heldFretted) if (last[h.finger]) last[h.finger] |= 1 << h.string;   // a held barre that this group adds to
        for (const f in last) { fs.push([Number(f), last[f]]); lk += f + ':' + last[f] + ';'; }
        const newHeld = held.concat(picks.map((p, k) => ({ idx: p[0], string: p[1], fret: p[2], finger: p[3], from: group[k].onset, until: group[k].until })))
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
          const broke = !!(n.ph && n.ph.string != null && c.string !== n.ph.string);
          usedStrings.add(c.string); picks.push([n.idx, c.string, 0, 0, broke]);
          rec(i + 1, cost + (broke ? W.phraseBreak : 0), barreCount);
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
          const home = pos + k - 1;
          const add = W.fretted + W.offHome * neckDist(c.fret, home) + (k === 4 ? W.pinky : 0)
            + (stretch ? W.stretch * neckDist(c.fret, k === 1 ? pos : pos + 3) : 0)
            + (c.fret > 12 ? W.highFret * (c.fret - 12) : 0);
          const broke = !!(n.ph && ((n.ph.string != null && c.string !== n.ph.string) || (n.ph.position != null && pos !== n.ph.position)));
          usedStrings.add(c.string); sounding.push({ finger: k, fret: c.fret, string: c.string });
          picks.push([n.idx, c.string, c.fret, k, broke]);
          rec(i + 1, cost + add + (broke ? W.phraseBreak : 0), barreCount + fit);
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

const median = (v) => { const a = v.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };

// The notes noteIdx from..to that a string lock holds (a Set of noteIdx).
// With several voices in the range: the top note of each onset in the voice with the highest median pitch,
// and any note that sounds above one of them at the same moment.
// With one voice: the top note of each onset, except a bass note between them: one that is more than
// BASS_BELOW below the median of the top notes and a leap of more than BASS_BELOW from the top note on each side.
export function melodyOf(notes, from, to) {
  const sel = notes.filter(n => n.noteIdx >= from && n.noteIdx <= to && !n.tieContinue);
  const voiceOf = n => (n.voice != null ? String(n.voice) : '1');
  const voices = [...new Set(sel.map(voiceOf))];
  const out = new Set();
  if (voices.length > 1) {
    let best = null, bestMed = -Infinity;
    for (const v of voices.sort()) {
      const med = median(sel.filter(n => voiceOf(n) === v).map(n => n.midi));
      if (med > bestMed) { best = v; bestMed = med; }
    }
    // within the melody voice only the top note of each onset (a chord's other notes are not melody)
    const top = new Map();
    for (const n of sel) if (voiceOf(n) === best) { const t = top.get(n.onset); if (!t || n.midi > t.midi) top.set(n.onset, n); }
    const mel = [...top.values()];
    mel.forEach(n => out.add(n.noteIdx));
    for (const x of sel) {
      if (out.has(x.noteIdx)) continue;
      if (mel.some(m => m.onset <= x.onset && x.onset < (m.heldUntil != null ? m.heldUntil : m.end) && x.midi > m.midi)) out.add(x.noteIdx);
    }
    return out;
  }
  const byOnset = new Map();
  for (const n of sel) { const t = byOnset.get(n.onset); if (!t || n.midi > t.midi) byOnset.set(n.onset, n); }
  const tops = [...byOnset.keys()].sort((a, b) => a - b).map(t => byOnset.get(t));
  const floor = median(tops.map(n => n.midi)) - BASS_BELOW;
  tops.forEach((n, i) => {
    const leap = (o) => !o || Math.abs(n.midi - o.midi) > BASS_BELOW;
    if (n.midi < floor && leap(tops[i - 1]) && leap(tops[i + 1])) return;
    out.add(n.noteIdx);
  });
  return out;
}

function buildGroups(notes, locks, tuning, phraseLocks, pinned, noSplit) {
  const placeable = [];   // search notes
  const unplaced = [];
  const droppedLocks = [];
  const droppedPrinted = [];   // printed fingers that could not be used (not locks the user made)
  const tieOrigin = {};   // tie note idx -> idx of the note it continues
  const splitKey = {};    // note idx of a unison played on two strings -> its unison key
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
    // two voices whose printed strings differ are played on two strings: they stay two notes
    const split = first && first.n.printedString && n.printedString && first.n.printedString !== n.printedString && !(noSplit && noSplit.has(ukey));
    if (split) { splitKey[n.noteIdx] = ukey; splitKey[first.n.noteIdx] = ukey; }
    if (first && !split) { first.twins.push(n); twinOf[n.noteIdx] = first.n.noteIdx; continue; }
    const entry = { n, twins: [] };
    if (!first) unisons.set(ukey, entry);
    entries.push(entry);
  }
  for (const { n, twins } of entries) {
    const all = [n, ...twins];
    const printedString = all.map(x => x.printedString).find(v => v) || null;
    let cands = candidatesFor(n.midi, printedString, tuning);
    const pin = pinned && all.map(x => pinned[x.noteIdx]).find(v => v);
    if (pin) cands = cands.filter(c => c.string === pin.string && c.fret === pin.fret);
    if (!cands.length) { unplaced.push(n.noteIdx); continue; }
    // an explicit lock on any of the twins wins over a printed finger
    let lockIdx = n.noteIdx;
    let lock = null, printed = false;
    for (const x of all) if (locks[x.noteIdx] != null) { lock = locks[x.noteIdx]; lockIdx = x.noteIdx; break; }
    if (pin) { lock = pin.finger; lockIdx = n.noteIdx; printed = false; }
    if (lock == null) for (const x of all) if (x.printedFinger != null) { lock = x.printedFinger; lockIdx = x.noteIdx; printed = true; break; }
    if (lock != null && !lockPossible(cands, lock)) { (printed ? droppedPrinted : droppedLocks).push(lockIdx); lock = null; }
    const userLocked = lock != null && !pin;   // a finger lock (or a printed finger) wins over a phrase lock
    placeable.push({ idx: n.noteIdx, idxs: all.map(x => x.noteIdx), lockIdx, printed, userLocked, onset: n.onset, grace: !!n.grace, cands, lock,
      until: Math.max(...all.map(x => (x.heldUntil != null ? x.heldUntil : x.end))), midi: n.midi });
  }
  const map = new Map();
  for (const n of placeable) {
    const key = n.onset * 2 + (n.grace ? 0 : 1);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(n);
  }
  const groups = [...map.keys()].sort((a, b) => a - b).map(k => map.get(k).sort((a, b) => a.midi - b.midi));
  if (phraseLocks && phraseLocks.length) {
    // the newest lock over a note wins; a string lock holds the melody notes of its range only
    const melodies = new Map(phraseLocks.filter(pl => pl.string != null).map(pl => [pl, melodyOf(notes, pl.fromNoteIdx, pl.toNoteIdx)]));
    for (const g of groups) for (const n of g) {
      if (n.userLocked || (pinned && pinned[n.idx])) continue;
      let L = null;
      for (const pl of phraseLocks) if (n.idx >= pl.fromNoteIdx && n.idx <= pl.toNoteIdx) L = pl;
      if (!L) continue;
      const ph = {};
      if (L.string != null && n.idxs.some(i => melodies.get(L).has(i))) ph.string = L.string;
      if (L.position != null) ph.position = L.position;
      if (ph.string != null || ph.position != null) n.ph = ph;
    }
  }
  return { groups, unplaced, droppedLocks, droppedPrinted, tieOrigin, twinOf, splitKey };
}

// One DP step: keep the cheapest state per key. release = number of held notes lifted early.
function step(states, group, nextOnset, anchor, release, cap, lift) {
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
      let relCost = release * W.releaseEarly;
      if (lift && v.rel) for (const h of v.rel) relCost += W.releaseCut * (h.until - group[0].onset) / (h.until - h.from);
      for (const ch of childrenOf(group, st0.pos, v.held, v.hk, nextOnset)) {
        let jump = 0;
        const fs = ch.fs;
        for (let q = 0; q < fs.length; q++) {
          const ls = st0.last[fs[q][0]];
          if (ls !== undefined && (ls & fs[q][1]) === 0) jump += W.fingerJump;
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
// With `lift`, lifting one held note early is also weighed against playing the group normally, so an
// easier shape that cannot keep a note to its full length stays in the search.
function stepOrRelease(states, group, nextOnset, anchor, cap, lift) {
  let next = step(states, group, nextOnset, anchor, 0, cap);
  if (lift && next.length && states.some(st => st.held.length)) {
    const byKey = new Map();
    for (const st of next.concat(step(states, group, nextOnset, anchor, 1, cap, lift))) {
      const key = st.bk + '#' + st.lk;
      const prev = byKey.get(key);
      if (!prev || st.score < prev.score) byKey.set(key, st);
    }
    next = [...byKey.values()];
    return next.length > cap ? next.sort((a, b) => a.score - b.score).slice(0, cap) : next;
  }
  for (let r = 1; !next.length && r <= MAX_RELEASE; r++) next = step(states, group, nextOnset, anchor, r, cap, lift);
  return next;
}

// An impossible chord: the smallest number of inner notes to leave out (the lowest and the highest
// stay), trying every subset of that size and keeping the cheapest result. null when even the two
// outer notes cannot be played together.
function dropFewestInner(states, group, nextOnset, anchor, cap, lift) {
  const inner = group.slice(1, -1);
  for (let d = 1; d <= inner.length; d++) {
    let best = null;
    for (const drop of subsets(inner, d)) {
      const trial = group.filter(n => !drop.includes(n));
      const res = stepOrRelease(states, trial, nextOnset, anchor, cap, lift);
      if (!res.length) continue;
      const top = res.reduce((a, b) => (b.score < a.score ? b : a)).score;
      if (!best || top < best.top) best = { top, next: res, group: trial, dropped: drop };
    }
    if (best) return best;
  }
  return null;
}

function prepare(notes, locks, tuning, phraseLocks, pinned, noSplit) {
  return buildGroups(notes, locks, tuning, phraseLocks, pinned, noSplit);
}

// Runs `runAll(prep)` (one plan or a list). A unison played on two strings that leaves a note unplaced
// (the hand cannot hold both) goes back to one shared position, as when the strings are not printed.
function withSplitFallback(args, runAll) {
  const [notes, locks, tuning, phraseLocks, pinned] = args;
  let noSplit = null;
  for (;;) {
    const prep = prepare(notes, locks, tuning, phraseLocks, pinned, noSplit);
    const plans = runAll(prep);
    const bad = new Set();
    [].concat(plans).forEach(p => p.unplaced.forEach(i => { if (prep.splitKey[i]) bad.add(prep.splitKey[i]); }));
    if (!bad.size) return plans;
    noSplit = new Set([...(noSplit || []), ...bad]);
  }
}

function run(prep, notes, anchor, cap, lift = false) {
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
        const res = stepOrRelease(states, trial, nextOnset, anchor, cap, lift);
        const top = res.length ? res.reduce((a, b) => (b.score < a.score ? b : a)).score : 0;
        if (res.length && (!bestNext || top < bestNext.top)) { bestNext = { res, top }; bestDrop = drop; }
      }
      if (bestNext) { next = bestNext.res; bestDrop.forEach(dropLock); }
    }
    if (!next.length) {
      // still impossible: drop all locks, then as few inner notes as possible (beyond MAX_SUBSET_GROUP notes: middle first)
      locked.forEach(dropLock);
      group = group.map(n => ({ ...n, lock: null }));
      const fewest = group.length <= MAX_SUBSET_GROUP ? dropFewestInner(states, group, nextOnset, anchor, cap, lift) : null;
      if (fewest) {
        fewest.dropped.forEach(n => unplaced.push(n.idx));
        group = fewest.group; next = fewest.next;
      }
      while (!next.length && group.length > 1) {
        const drop = group.length > 2 ? Math.floor((group.length - 1) / 2) : 0;
        unplaced.push(group[drop].idx);
        group = group.filter((_, i) => i !== drop);
        next = stepOrRelease(states, group, nextOnset, anchor, cap, lift);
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
  const phraseMisfits = [];
  for (let p = best.back; p; p = p.parent) for (const pk of p.picks) if (pk[4]) phraseMisfits.push(pk[0]);
  phraseMisfits.sort((a, b) => a - b);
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
  return { assign, cost: phraseMisfits.length ? best.cost - W.phraseBreak * phraseMisfits.length : best.cost, phraseMisfits, unplaced: unplaced.sort((a, b) => a - b),
    droppedLocks: droppedLocks.sort((a, b) => a - b), droppedPrinted: droppedPrinted.sort((a, b) => a - b), releases };
}

function collectReleases(best, out) {
  for (let p = best.back; p; p = p.parent) {
    if (p.rel) p.rel.forEach(h => out.push({ noteIdx: h.idx, at: p.at }));
  }
  out.sort((a, b) => a.at - b.at || a.noteIdx - b.noteIdx);
}

// `cap` is for tests that want a wider search.
export function planFingering(notes, { anchor = 1, locks = {}, cap = STATE_CAP, tuning = STANDARD_TUNING, phraseLocks = [], pinned = null } = {}) {
  return withSplitFallback([notes, locks, tuning, phraseLocks, pinned], (prep) => run(prep, notes, anchor, cap));
}

// The plans offered for a piece: one per anchor (those that differ), cheapest first. They hold every
// note to its full length wherever the hand can. Last may come one more plan, marked `lift`, that may
// also lift a held note early when that gives an easier shape. It is offered when it lifts a note, is a
// fingering of its own, beats every other plan (fewer notes that break a phrase lock, or as many and a
// lower cost), and leaves no more notes unplaced and no more locks dropped than the first plan.
export const LIFT_LABEL = 'Easier, lifts notes early';
export function fingeringOptions(notes, { locks = {}, cap = STATE_CAP, tuning = STANDARD_TUNING, phraseLocks = [] } = {}) {
  const args = [notes, locks, tuning, phraseLocks, null];
  let shared = null;
  const plans = withSplitFallback(args, (prep) => { shared = prep; return ANCHORS.map(([anchor]) => run(prep, notes, anchor, cap)); });   // the three anchors share groups and cached hand shapes
  const seen = new Set();
  const out = [];
  ANCHORS.forEach(([anchor, label], i) => {
    const plan = plans[i];
    const key = JSON.stringify(plan.assign);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...plan, label, anchor });
  });
  out.sort((a, b) => a.cost - b.cost);
  const first = out[0];
  const list = out.map(({ anchor, ...plan }) => plan);
  // nothing is held into a later onset: there is no note to lift, so the plan could only repeat one above
  const groups = shared.groups;
  if (!groups.some((g, i) => i + 1 < groups.length && g.some(n => n.until > groups[i + 1][0].onset))) return list;
  // it shares their groups and hand shapes too, unless it alone cannot hold a unison on two strings
  let lift = run(shared, notes, first.anchor, cap, true);
  if (lift.unplaced.some(i => shared.splitKey[i])) lift = withSplitFallback(args, (prep) => run(prep, notes, first.anchor, cap, true));
  const beats = (p) => lift.phraseMisfits.length < p.phraseMisfits.length
    || (lift.phraseMisfits.length === p.phraseMisfits.length && lift.cost < p.cost);
  const offered = lift.releases.length > 0 && !seen.has(JSON.stringify(lift.assign)) && out.every(beats)
    && lift.unplaced.length <= first.unplaced.length && lift.droppedLocks.length <= first.droppedLocks.length;
  if (offered) list.push({ ...lift, label: LIFT_LABEL, lift: true });
  return list;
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

// Choices for locking the phrase noteIdx fromNoteIdx..toNoteIdx to a string or a hand position.
// Only the phrase and up to 2 onset groups either side are planned. The notes of that context keep the
// place they have in the current plan (`assign`, or the cheapest plan of the piece). Every choice is
// planned from the same start (the hand position the current plan has at the start of the context), and
// "As planned now" keeps the current plan's own places for the selection, so the efforts compare.
// Returns up to 5 { label, string?, position?, effort, misfits, active? }, the first being the plan as it
// stands, then the 2 best string locks and the 2 best position locks. A choice that sounds like one
// already listed (same string and fret for every melody note) is left out, except the lock that is
// active on this very selection (active: true), which is always listed.
const CONTEXT_GROUPS = 2;
const PER_KIND = 2;
export function suggestPhraseLocks(notes, { locks = {}, phraseLocks = [], tuning = STANDARD_TUNING, fromNoteIdx, toNoteIdx, assign = null } = {}) {
  const inSel = n => n.noteIdx >= fromNoteIdx && n.noteIdx <= toNoteIdx;
  const sel = notes.filter(n => inSel(n) && !n.tieContinue);
  if (!sel.length) return [];
  const current = assign || fingeringOptions(notes, { locks, tuning, phraseLocks })[0].assign;
  const onsets = [...new Set(notes.map(n => n.onset))].sort((a, b) => a - b);
  const lo = Math.min(...sel.map(n => n.onset)), hi = Math.max(...sel.map(n => n.onset));
  const t0 = onsets[Math.max(0, onsets.indexOf(lo) - CONTEXT_GROUPS)], t1 = onsets[Math.min(onsets.length - 1, onsets.indexOf(hi) + CONTEXT_GROUPS)];
  const sub = notes.filter(n => (n.onset >= t0 && n.onset <= t1) || (n.onset < t0 && (n.heldUntil != null ? n.heldUntil : n.end) > t0));
  const contextPins = {}, allPins = {};
  sub.forEach(n => { const a = current[n.noteIdx]; if (!a) return; allPins[n.noteIdx] = a; if (!inSel(n)) contextPins[n.noteIdx] = a; });
  const melody = [...melodyOf(notes, fromNoteIdx, toNoteIdx)].sort((a, b) => a - b);
  // the hand position the current plan has at the start of the context: the lowest fretted fret of the first group that has one
  let anchor = 1;
  for (const t of onsets.filter(o => o >= t0 && o <= t1)) {
    const frets = sub.filter(n => n.onset === t && current[n.noteIdx] && current[n.noteIdx].fret > 0).map(n => current[n.noteIdx].fret);
    if (frets.length) { anchor = Math.max(1, Math.min(MAX_POS, Math.min(...frets))); break; }
  }
  const active = [...phraseLocks].reverse().find(l => l.fromNoteIdx === fromNoteIdx && l.toNoteIdx === toNoteIdx);
  const planWith = (extra, pins, without) => {
    const base0 = without ? phraseLocks.filter(l => l !== without) : phraseLocks;
    const plan = planFingering(sub, { anchor, locks, tuning, pinned: pins, phraseLocks: extra ? base0.concat([extra]) : base0 });
    const places = melody.map(i => plan.assign[i]);
    return { plan, places: places.map(a => a && [a.string, a.fret]), key: JSON.stringify(places.map(a => a && [a.string, a.fret])), misfits: plan.phraseMisfits.filter(i => i >= fromNoteIdx && i <= toNoteIdx).length };
  };
  const effort = (r) => Math.round(r.plan.cost);
  const fretsOf = (assignOf) => melody.map(i => assignOf[i]).filter(a => a && a.fret > 0).map(a => a.fret);
  // With a lock active on this selection, the first line is the plan without it ("No lock"); else the plan as it stands.
  const base = active ? planWith(null, contextPins, active) : planWith(null, allPins);
  const shown = active ? base.plan.assign : current;
  const strs = [...new Set(melody.map(i => shown[i]).filter(Boolean).map(a => a.string))].sort((a, b) => a - b);
  const fr = median(fretsOf(shown));
  const where = strs.length === 0 ? 'no notes' : (strs.length === 1 ? `string ${strs[0]}` : `strings ${strs[0]}–${strs[strs.length - 1]}`);
  const places = (assignOf) => melody.map(i => assignOf[i] && [assignOf[i].string, assignOf[i].fret]);
  const out = [{ label: `${active ? 'No lock' : 'As planned now'} (${where}${fr ? `, around fret ${fr}` : ', open'}) · effort ${effort(base)}`, effort: effort(base), misfits: base.misfits, places: places(shown), ...(active ? { noLock: true } : {}) }];
  const seen = new Set([JSON.stringify(places(shown))]);
  const fitText = (m) => (m ? `${m} notes don't fit` : 'all notes fit');
  const make = (kind, v) => {
    const r = planWith({ fromNoteIdx, toNoteIdx, [kind]: v }, contextPins);
    const e = kind === 'string'
      ? { string: v, places: r.places, effort: effort(r), misfits: r.misfits, label: `String ${v} · around fret ${median(fretsOf(r.plan.assign))} · effort ${effort(r)} · ${fitText(r.misfits)}` }
      : { position: v, places: r.places, effort: effort(r), misfits: r.misfits, label: `Position ${v} · effort ${effort(r)} · ${fitText(r.misfits)}` };
    if (active && active[kind] === v) e.active = true;
    return { r, e };
  };
  // a lock that every note can follow comes before one that some notes cannot follow; then the lowest effort
  const byEffort = (a, b) => (a.e.misfits > 0) - (b.e.misfits > 0) || a.e.effort - b.e.effort || a.e.misfits - b.e.misfits;
  const strings = [1, 2, 3, 4, 5, 6].map(v => make('string', v)).sort(byEffort);
  const positions = Array.from({ length: 12 }, (_, k) => make('position', k + 1)).sort(byEffort);
  const pick = (list) => {
    const chosen = list.filter(c => c.e.active).slice(0, 1);   // the active lock always has its line
    for (const c of list) {
      if (chosen.length >= PER_KIND) break;
      if (c.e.active || seen.has(c.r.key)) continue;
      seen.add(c.r.key); chosen.push(c);
    }
    chosen.sort(byEffort).forEach(c => out.push(c.e));
  };
  pick(strings); pick(positions);
  return out;
}
