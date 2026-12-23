// public/fingering-xml.js — writes fingering marks into a display copy of MusicXML.
// Pure. The source string is never changed; a new string is returned.
//
// addFingeringMarks(xml, assign, { showString = true, skip, tuning })
//  - assign: { [noteIdx]: { string, fret, finger } }, noteIdx as in fingering-notes.js.
//  - Tie-stop notes and notes on a TAB staff get no mark. Of a unison pair only the lower noteIdx is marked. Existing <fingering>/<string> of a marked note are replaced.
//  - showString: write a <string> only on a note whose place is not the lowest-fret one for its pitch in `tuning` (open-string MIDI numbers, string 1 first; standard when absent). The finger goes on every marked note.
//  - skip: optional Set of noteIdx that get no mark (unisonTwins of the notes the caller already parsed); without it the score is read to find them.
//  - With an empty assign, or XML that does not parse, the input is returned as is.

import { stringIsObvious, STANDARD_TUNING } from './fingering-plan.js';
import { notesOfFirstPart, hasTieStop, tabStavesOf, staffOfNote, fingeringNotesFromXml } from './fingering-notes.js';

// Children of <note> that must come after <notations> in the MusicXML schema.
const AFTER_NOTATIONS = ['lyric', 'play', 'listen'];

const child = (el, tag) => Array.from(el.children).find(k => k.tagName === tag) || null;

function notationsOf(doc, note) {
  let notations = child(note, 'notations');
  if (notations) return notations;
  notations = doc.createElementNS(note.namespaceURI, 'notations');
  const before = Array.from(note.children).find(k => AFTER_NOTATIONS.includes(k.tagName));
  note.insertBefore(notations, before || null);
  return notations;
}

function technicalOf(doc, notations) {
  let technical = child(notations, 'technical');
  if (!technical) {
    technical = doc.createElementNS(notations.namespaceURI, 'technical');
    notations.appendChild(technical);
  }
  return technical;
}

// The noteIdx of the notes that share their position with a lower-noteIdx note (same pitch, same time,
// another voice): they get no mark. `notes` are FNotes.
export function unisonTwins(notes) {
  const seen = new Map();   // onset:grace:midi -> the first note there
  const twins = new Set();
  notes.slice().sort((a, b) => a.noteIdx - b.noteIdx).forEach(n => {
    if (n.tieContinue) return;
    const k = n.onset + ':' + (n.grace ? 1 : 0) + ':' + n.midi;
    const f = seen.get(k);
    // two voices with different printed strings are two notes on two strings: both are marked
    if (f && !(f.printedString && n.printedString && f.printedString !== n.printedString)) twins.add(n.noteIdx);
    else if (!f) seen.set(k, n);
  });
  return twins;
}

export function addFingeringMarks(xml, assign, { showString = true, skip = null, tuning = STANDARD_TUNING } = {}) {
  if (!xml || typeof xml !== 'string' || !assign || !Object.keys(assign).length) return xml;
  let doc;
  try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (_) { return xml; }
  if (!doc || doc.getElementsByTagName('parsererror').length) return xml;

  const notes = notesOfFirstPart(doc);
  const tabStaves = tabStavesOf(doc.getElementsByTagName('part')[0]);   // a TAB staff repeats the notes above it and gets no marks
  // a unison (same pitch, same time, two voices) is one position: only the lower noteIdx is marked
  const twinSkip = skip || unisonTwins(fingeringNotesFromXml(xml));
  let changed = false;
  for (const key of Object.keys(assign)) {
    const note = notes[Number(key)];
    const a = assign[key];
    if (!note || !a || hasTieStop(note) || tabStaves.has(staffOfNote(note)) || twinSkip.has(Number(key))) continue;
    const technical = technicalOf(doc, notationsOf(doc, note));
    Array.from(note.getElementsByTagName('technical')).forEach(t => {
      Array.from(t.children).forEach(k => { if (k.tagName === 'fingering' || k.tagName === 'string') t.removeChild(k); });
    });
    const add = (tag, value) => {
      const el = doc.createElementNS(note.namespaceURI, tag);
      el.textContent = String(value);
      technical.appendChild(el);
      return el;
    };
    add('fingering', a.finger).setAttribute('placement', 'above');
    if (showString && !stringIsObvious(tuning, a.string, a.fret)) add('string', a.string);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : xml;
}
