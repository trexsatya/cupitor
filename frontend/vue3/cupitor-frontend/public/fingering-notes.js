// public/fingering-notes.js — the notes the guitar fingering planner works on, read from MusicXML.
// Pure. Only the first <part> is read.
//
// noteIdx = the index of the note among ALL <note> elements of the first <part>, in document
// order. Rests, cue notes, grace notes and unpitched notes are counted too. The mark writer
// finds notes by this same index, so the definition must not change.
//
// FNote = { noteIdx, midi, onset, end, measure, beatInMeasure, grace, tieContinue,
//           printedFinger, printedString }
//  - onset/end: integer ticks, 48 per quarter note. A grace note has onset = end = the onset of
//    the next real note (the cursor position).
//  - measure: the printed measure number (the `number` attribute, as text).
//  - measureIndex: 0-based position of the <measure> element within the first part.
//  - heldUntil: `end` for an untied note. For a tie-start or tie-stop note, the end of the whole
//    tie chain (same midi, same voice, across barlines). `end` stays the note's own end.
//  - beatInMeasure: quarter notes from the start of the measure (0-based, may be fractional).
//  - tieContinue: the note has a tie/tied of type "stop".
//  - printedFinger / printedString: numbers from <technical>, else null.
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

export function fingeringNotesFromXml(xml) {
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
        const midi = (isRest || isCue) ? null : midiOf(el);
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
          };
          out.push(f);
          const key = (childText(el, 'voice') || '1').trim() + ':' + midi;
          const chain = f.tieContinue ? openTies.get(key) : null;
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
