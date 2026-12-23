// public/fingering-xml.js — writes fingering marks into a display copy of MusicXML.
// Pure. The source string is never changed; a new string is returned.
//
// addFingeringMarks(xml, assign, { showString = true })
//  - assign: { [noteIdx]: { string, fret, finger } }, noteIdx as in fingering-notes.js.
//  - Tie-stop notes and notes on a TAB staff get no mark. Existing <fingering>/<string> of a marked note are replaced.
//  - With an empty assign, or XML that does not parse, the input is returned as is.

import { notesOfFirstPart, hasTieStop, tabStavesOf, staffOfNote } from './fingering-notes.js';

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

export function addFingeringMarks(xml, assign, { showString = true } = {}) {
  if (!xml || typeof xml !== 'string' || !assign || !Object.keys(assign).length) return xml;
  let doc;
  try { doc = new DOMParser().parseFromString(xml, 'application/xml'); } catch (_) { return xml; }
  if (!doc || doc.getElementsByTagName('parsererror').length) return xml;

  const notes = notesOfFirstPart(doc);
  const tabStaves = tabStavesOf(doc.getElementsByTagName('part')[0]);   // a TAB staff repeats the notes above it and gets no marks
  let changed = false;
  for (const key of Object.keys(assign)) {
    const note = notes[Number(key)];
    const a = assign[key];
    if (!note || !a || hasTieStop(note) || tabStaves.has(staffOfNote(note))) continue;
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
    if (showString) add('string', a.string);
    changed = true;
  }
  return changed ? new XMLSerializer().serializeToString(doc) : xml;
}
