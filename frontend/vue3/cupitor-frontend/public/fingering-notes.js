// public/fingering-notes.js — the notes the guitar fingering planner works on, read from MusicXML.
// Pure. Only the first <part> is read.
//
// noteIdx = the index of the note among ALL <note> elements of the first <part>, in document
// order. Rests, cue notes, grace notes and unpitched notes are counted too. The mark writer
// finds notes by this same index, so the definition must not change.
//
// FNote = { noteIdx, midi, onset, end, measure, beatInMeasure, grace, tieContinue,
//           printedFinger, printedString, voice }
//  - onset/end: integer ticks, 48 per quarter note. A grace note has onset = end = the onset of
//    the next real note (the cursor position).
//  - measure: the printed measure number (the `number` attribute, as text).
//  - measureIndex: 0-based position of the <measure> element within the first part.
//  - heldUntil: `end` for an untied note. For a tie-start or tie-stop note, the end of the whole
//    tie chain (same midi, same voice, across barlines). `end` stays the note's own end.
//  - beatInMeasure: quarter notes from the start of the measure (0-based, may be fractional).
//  - tieContinue: the note has a tie/tied of type "stop".
//  - printedFinger / printedString: numbers from <technical>, else null.
//  - voice: the <voice> text ('1' when the note has none).
// Notes on a TAB staff (clef sign TAB; a tab staff repeats the notes of the staff above it) are not
// FNotes, but they still count in noteIdx. { withTab: true } keeps them, flagged tab: true.
// Sorted by onset, then midi.

const TICKS_PER_QUARTER = 48;
const STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const childText = (el, tag) => {
  const c = Array.from(el.children).find(k => k.tagName === tag);
  return c ? c.textContent : null;
};

function midiOf(note) {
  const p = Array.from(note.children).find(k => k.tagName === 'pitch');
  if (!p) return null;
  const pc = STEP_PC[(childText(p, 'step') || '').trim()];
  const oct = parseInt(childText(p, 'octave'), 10);
  if (pc == null || Number.isNaN(oct)) return null;
  const alter = Math.round(parseFloat(childText(p, 'alter')) || 0);
  return (oct + 1) * 12 + pc + alter;
}

// The staff number of a <note> (1 when it has none).
export function staffOfNote(note) {
  return parseInt(childText(note, 'staff'), 10) || 1;
}

export function hasTieStop(note) {
  if (Array.from(note.children).some(k => k.tagName === 'tie' && k.getAttribute('type') === 'stop')) return true;
  return Array.from(note.getElementsByTagName('tied')).some(k => k.getAttribute('type') === 'stop');
}

function hasTieStart(note) {
  if (Array.from(note.children).some(k => k.tagName === 'tie' && k.getAttribute('type') === 'start')) return true;
  return Array.from(note.getElementsByTagName('tied')).some(k => k.getAttribute('type') === 'start');
}

function printedNumber(note, tag) {
  const el = note.getElementsByTagName(tag)[0];
  const v = el ? parseInt(el.textContent, 10) : NaN;
  return Number.isNaN(v) ? null : v;
}

// The <note> elements of the first <part>, in noteIdx order.
export function notesOfFirstPart(doc) {
  const part = doc.getElementsByTagName('part')[0];
  if (!part) return [];
  const out = [];
  Array.from(part.children).filter(m => m.tagName === 'measure').forEach(m => {
    Array.from(m.children).forEach(el => { if (el.tagName === 'note') out.push(el); });
  });
  return out;
}

// Staff numbers (as in <staff>) of the first part whose clef is TAB. A clef without a number is staff 1.
export function tabStavesOf(part) {
  const tabs = new Set();
  Array.from(part.getElementsByTagName('clef')).forEach(c => {
    const sign = Array.from(c.children).find(k => k.tagName === 'sign');
    if (sign && sign.textContent.trim().toUpperCase() === 'TAB') tabs.add(parseInt(c.getAttribute('number') || '1', 10) || 1);
  });
  return tabs;
}

// The open-string MIDI numbers (string 1 = highest first) from <staff-details><staff-tuning line=...>
// (line 1 = the lowest string). null unless a staff gives exactly six strings. Part 1 is read first,
// then the other parts in order.
export function tuningFromXml(xml) {
  if (!xml || typeof xml !== 'string') return null;
  let doc;
  try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (_) { return null; }
  if (!doc || doc.getElementsByTagName('parsererror').length) return null;
  // part 1's tuning wins; otherwise the first other part that states one (a tab part after a notation part)
  for (const part of Array.from(doc.getElementsByTagName('part'))) {
    const t = tuningOfPart(part);
    if (t) return t;
  }
  return null;
}

// The <transpose><octave-change> of the first part (-1: the guitar part is written an octave above
// its sound), 0 when absent.
export function octaveChangeFromXml(xml) {
  if (!xml || typeof xml !== 'string') return 0;
  let doc;
  try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (_) { return 0; }
  if (!doc || doc.getElementsByTagName('parsererror').length) return 0;
  const part = doc.getElementsByTagName('part')[0];
  const el = part && part.getElementsByTagName('octave-change');
  for (const e of Array.from(el || [])) if (e.parentNode && e.parentNode.tagName === 'transpose') return parseInt(e.textContent, 10) || 0;
  return 0;
}

function tuningOfPart(part) {
  for (const det of Array.from(part.getElementsByTagName('staff-details'))) {
    const lines = Array.from(det.children).filter(k => k.tagName === 'staff-tuning');
    if (lines.length !== 6) continue;
    const byLine = {};
    for (const t of lines) {
      const pc = STEP_PC[(childText(t, 'tuning-step') || '').trim()];
      const oct = parseInt(childText(t, 'tuning-octave'), 10);
      const line = parseInt(t.getAttribute('line'), 10);
      if (pc == null || Number.isNaN(oct) || !(line >= 1 && line <= 6)) { byLine.bad = true; break; }
      byLine[line] = (oct + 1) * 12 + pc + Math.round(parseFloat(childText(t, 'tuning-alter')) || 0);
    }
    if (byLine.bad) continue;
    const out = [];
    for (let s = 1; s <= 6; s++) { if (byLine[7 - s] == null) { out.length = 0; break; } out.push(byLine[7 - s]); }
    if (out.length === 6) return out;
  }
  return null;
}

export function fingeringNotesFromXml(xml, { withTab = false } = {}) {
  if (!xml || typeof xml !== 'string') return [];
  let doc;
  try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (_) { return []; }
  if (!doc || doc.getElementsByTagName('parsererror').length) return [];
  const part = doc.getElementsByTagName('part')[0];
  if (!part) return [];

  const out = [];
  let divisions = 1;
  let cursor = 0;      // quarter notes from the part start
  let lastOnset = 0;   // onset of the previous non-chord note (anchor for <chord/>)
  let noteIdx = 0;
  const tabStaves = tabStavesOf(part);
  const openTies = new Map();   // `${voice}:${midi}` -> FNotes of the chain so far
  const tick = (q) => Math.round(q * TICKS_PER_QUARTER);
  const durOf = (el) => { const d = parseInt(childText(el, 'duration'), 10); return d > 0 ? d / divisions : 0; };

  Array.from(part.children).filter(m => m.tagName === 'measure').forEach((measure, mi) => {
    const measureStart = cursor;
    const parsedNum = measure.getAttribute('number');
    const mNum = parsedNum != null && parsedNum !== '' ? parsedNum : String(mi + 1);
    for (const el of Array.from(measure.children)) {
      const tag = el.tagName;
      if (tag === 'attributes') {
        const dv = parseInt(childText(el, 'divisions'), 10);
        if (dv > 0) divisions = dv;
      } else if (tag === 'backup') {
        cursor -= durOf(el);
      } else if (tag === 'forward') {
        cursor += durOf(el);
      } else if (tag === 'note') {
        const idx = noteIdx++;
        const isChord = !!Array.from(el.children).find(k => k.tagName === 'chord');
        const isRest = !!Array.from(el.children).find(k => k.tagName === 'rest');
        const isCue = !!Array.from(el.children).find(k => k.tagName === 'cue');
        const isGrace = !!Array.from(el.children).find(k => k.tagName === 'grace');
        const dur = durOf(el);
        const isTab = tabStaves.has(staffOfNote(el));
        const midi = (isRest || isCue || (isTab && !withTab)) ? null : midiOf(el);
        const onsetQ = (isChord && !isGrace) ? lastOnset : cursor;   // a grace chord stacks on its grace note, at the cursor
        if (midi != null) {
          const onset = tick(onsetQ);
          const end = isGrace ? onset : tick(onsetQ + dur);
          const f = {
            noteIdx: idx, midi, onset, end, heldUntil: end,
            measure: mNum, measureIndex: mi,
            beatInMeasure: Math.round((onsetQ - measureStart) * TICKS_PER_QUARTER) / TICKS_PER_QUARTER,
            grace: isGrace, tieContinue: hasTieStop(el),
            printedFinger: printedNumber(el, 'fingering'), printedString: printedNumber(el, 'string'),
            voice: (childText(el, 'voice') || '1').trim(),
          };
          if (isTab) f.tab = true;
          out.push(f);
          const key = (childText(el, 'voice') || '1').trim() + ':' + midi;
          const chain = f.tieContinue ? openTies.get(key) : null;   // tab notes have their own voice, so their chains stay apart
          if (chain) {
            chain.push(f);
            chain.forEach(x => { x.heldUntil = end; });
            if (!hasTieStart(el)) openTies.delete(key);
          } else if (hasTieStart(el)) {
            openTies.set(key, [f]);
          }
        }
        if (isGrace) continue;   // a grace note never moves the cursor
        if (!isChord) { lastOnset = cursor; cursor += dur; }
      }
    }
  });
  return out.sort((a, b) => a.onset - b.onset || a.midi - b.midi);
}

// The number of <note> elements in the first <part> (the length of the noteIdx range).
export function noteCountOfXml(xml) {
  if (!xml || typeof xml !== 'string') return 0;
  let doc;
  try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (_) { return 0; }
  if (!doc || doc.getElementsByTagName('parsererror').length) return 0;
  return notesOfFirstPart(doc).length;
}

// What the score's own TAB staff says about the strings, for `tuning` (the fitted open-string MIDI
// numbers, string 1 first). A TAB note is consistent when its pitch is the open string plus its fret
// (<string>, <fret>); the others are ignored and counted. The notation notes of one onset and pitch take
// the strings of the consistent TAB notes there in order (each TAB note once), so a unison in two voices
// gets two strings.
//   { hasTab, strings: { [noteIdx of a notation note]: string }, ignored }
export function tabStringsFromXml(xml, tuning) {
  const out = { hasTab: false, strings: {}, ignored: 0 };
  if (!xml || typeof xml !== 'string' || !tuning || tuning.length !== 6) return out;
  let doc;
  try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (_) { return out; }
  if (!doc || doc.getElementsByTagName('parsererror').length) return out;
  const part = doc.getElementsByTagName('part')[0];
  if (!part || !tabStavesOf(part).size) return out;
  out.hasTab = true;
  const els = notesOfFirstPart(doc);
  const all = fingeringNotesFromXml(xml, { withTab: true }).sort((a, b) => a.noteIdx - b.noteIdx);
  const queue = new Map();   // onset:midi -> the strings of the consistent TAB notes there, in document order
  all.filter(n => n.tab).forEach(n => {
    const string = printedNumber(els[n.noteIdx], 'string'), fret = printedNumber(els[n.noteIdx], 'fret');
    const ok = string >= 1 && string <= 6 && fret != null && tuning[string - 1] + fret === n.midi;
    if (!ok) { out.ignored++; return; }
    const key = n.onset + ':' + n.midi;
    if (!queue.has(key)) queue.set(key, []);
    queue.get(key).push(string);
  });
  all.filter(n => !n.tab).forEach(n => {
    const q = queue.get(n.onset + ':' + n.midi);
    if (q && q.length) out.strings[n.noteIdx] = q.shift();
  });
  return out;
}

// The strings of a saved score's TAB (`saved`, from tabStringsFromXml) for the same piece after a
// transpose: noteIdx stays, the pitch moves. `notes` are the transposed notes; a string that cannot hold
// the new pitch (fret outside 0..maxFret) is skipped and counted with the ignored ones.
export function tabStringsOnNotes(saved, notes, tuning, maxFret = 19) {
  const out = { hasTab: saved.hasTab, strings: {}, ignored: saved.ignored };
  const byIdx = new Map(notes.map(n => [n.noteIdx, n]));
  Object.keys(saved.strings).forEach(k => {
    const n = byIdx.get(+k), s = saved.strings[k];
    if (!n) return;
    const fret = n.midi - tuning[s - 1];
    if (fret >= 0 && fret <= maxFret) out.strings[k] = s; else out.ignored++;
  });
  return out;
}
