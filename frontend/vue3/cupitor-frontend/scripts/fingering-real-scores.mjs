// Compares the guitar fingering planner with real tabbed scores (not part of CI).
// For each piece the strings are compared with the TAB staff and the fingers with the printed
// fingering. Printed marks are stripped from the planner's input, so nothing is a lock.
//
//   node scripts/fingering-real-scores.mjs [--dir <details dir>] <piece.json> ...
//   --follow-tab   plan with the strings of the score's TAB staff (consistent tab notes only, as the panel does) and
//             report how many tab notes were ignored and how often the string = tab on the notes that follow it
//   --nofit   plan with the tuning as the score states it (no octave fit)
//   --phrase FROM-TO:string=S | FROM-TO:position=P   lock noteIdx FROM..TO (melody to a string, or the hand to a position);
//             reports the string match with the tab inside and outside the phrase, with and without the lock
//   --find-phrase   list runs of 8+ notes the tab plays on one string at frets 5-9 (candidates for --phrase)
//   FINGERING_SCORES_DIR=<details dir> node scripts/fingering-real-scores.mjs <piece.json> ...
//
// The pieces are JSON files with a MusicXML `source` field. Run from the project root.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const require = createRequire(import.meta.url);
const { JSDOM } = require(path.join(root, 'node_modules/jest-environment-jsdom/node_modules/jsdom'));
const win = new JSDOM('').window;
globalThis.DOMParser = win.DOMParser;
globalThis.XMLSerializer = win.XMLSerializer;
const notesMod = await import(path.join(root, 'public/fingering-notes.js'));
const { fingeringNotesFromXml } = notesMod;
const { fingeringOptions, fitTuningToNotes } = await import(path.join(root, 'public/fingering-plan.js'));

const DEFAULT_DIR = '/Users/satyendra.kumar/Personal-Projects/trexsatya.github.io/db/music/western/details';
let noFit = false, followTab = false;
let phrase = null, findPhrase = false;
let dir = process.env.FINGERING_SCORES_DIR || DEFAULT_DIR;
const files = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--dir') dir = argv[++i]; else if (argv[i] === '--nofit') noFit = true; else if (argv[i] === '--follow-tab') followTab = true; else if (argv[i] === '--find-phrase') findPhrase = true;
  else if (argv[i] === '--phrase') { const m = /^(\d+)-(\d+):(string|position)=(\d+)$/.exec(argv[++i]); if (!m) { console.error('bad --phrase'); process.exit(1); } phrase = { fromNoteIdx: +m[1], toNoteIdx: +m[2], [m[3]]: +m[4] }; }
  else files.push(argv[i]);
}
if (!files.length) { console.error('usage: fingering-real-scores.mjs [--dir DIR] piece.json ...'); process.exit(1); }

const pct = (a, b) => (b ? Math.round(100 * a / b) + '%' : 'n/a');

for (const f of files) {
  const src = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).source;
  const doc = new DOMParser().parseFromString(src, 'application/xml');
  const part = doc.getElementsByTagName('part')[0];
  const kid = (el, t) => [...el.children].find(k => k.tagName === t);
  const els = [...part.children].filter(m => m.tagName === 'measure').flatMap(m => [...m.children].filter(c => c.tagName === 'note'));
  const staffOf = (el) => { const s = kid(el, 'staff'); return s ? +s.textContent : 1; };
  const tech = (el, t) => { const n = el.getElementsByTagName(t)[0]; return n ? +n.textContent : null; };
  const tabStaves = new Set();
  [...part.getElementsByTagName('clef')].forEach(c => {
    const sign = kid(c, 'sign');
    if (sign && sign.textContent.trim() === 'TAB') tabStaves.add(+(c.getAttribute('number') || 1));
  });
  const isTab = (n) => tabStaves.has(staffOf(els[n.noteIdx]));

  const shipped = fingeringNotesFromXml(src);
  const all = fingeringNotesFromXml(src, { withTab: true });   // the option is ignored by older code
  const notes = all.filter(n => !isTab(n));
  let tabAll = null;   // the TAB staff's strings per notation note (the panel's pairing), set once the tuning is known
  const truthStr = (n) => tech(els[n.noteIdx], 'string') ?? (tabAll && tabAll.strings[n.noteIdx]) ?? null;
  const truthFinger = (n) => tech(els[n.noteIdx], 'fingering');
  const bare = notes.map(n => ({ ...n, printedFinger: null, printedString: null }));
  const stated = notesMod.tuningFromXml ? notesMod.tuningFromXml(src) : null;
  const tuning = noFit ? stated : fitTuningToNotes(stated, bare, notesMod.octaveChangeFromXml ? notesMod.octaveChangeFromXml(src) : 0);

  tabAll = notesMod.tabStringsFromXml(src, tuning || [64, 59, 55, 50, 45, 40]);

  if (findPhrase) {
    // runs of notes where the tab uses string 2 at frets 5-9 for all but bass notes (more than 6 semitones below the run's middle)
    const tabFret = new Map();
    all.filter(isTab).forEach(n => tabFret.set(n.onset + ':' + n.midi, tech(els[n.noteIdx], 'fret')));
    const on2 = (n) => truthStr(n) === 2 && (tabFret.get(n.onset + ':' + n.midi) ?? 99) >= 5 && (tabFret.get(n.onset + ':' + n.midi) ?? 0) <= 9;
    let start = -1, hits = 0, bass = 0;
    const flush = (end) => { if (start >= 0 && hits >= 12) console.log(`  phrase candidate noteIdx ${notes[start].noteIdx}-${notes[end].noteIdx}: ${hits} notes on string 2 at frets 5-9, ${bass} others`); };
    notes.forEach((n, k) => {
      if (on2(n)) { if (start < 0) { start = k; hits = 0; bass = 0; } hits++; return; }
      if (start >= 0 && n.midi < 60 && k + 1 < notes.length && on2(notes[k + 1])) { bass++; return; }
      flush(k - 1); start = -1;
    });
    flush(notes.length - 1);
  }
  let tabInfo = null, planNotes = bare;
  if (followTab) {
    tabInfo = notesMod.tabStringsFromXml(src, tuning || [64, 59, 55, 50, 45, 40]);
    planNotes = bare.map(n => (tabInfo.strings[n.noteIdx] ? { ...n, printedString: tabInfo.strings[n.noteIdx] } : n));
  }
  const t0 = Date.now();
  const opts = fingeringOptions(planNotes, tuning ? { tuning } : {});
  const ms = Date.now() - t0;
  console.log(`\n== ${f.slice(0, 50)} | notes ${notes.length} (default read gives ${shipped.length}, tab notes ${all.length - notes.length}), tuning ${tuning ? tuning.join(',') : 'standard'}, plan ${ms} ms`);
  for (const o of opts) {
    let sN = 0, sOk = 0, fN = 0, fOk = 0, frets = 0, placed = 0;
    notes.forEach(n => {
      const a = o.assign[n.noteIdx]; if (!a || n.tieContinue) return;
      frets += a.fret; placed++;
      const ts = truthStr(n); if (ts) { sN++; if (ts === a.string) sOk++; }
      const tf = truthFinger(n); if (tf != null && tf >= 0 && tf <= 4) { fN++; if (tf === a.finger) fOk++; }
    });
    let cN = 0, cOk = 0;
    if (tabInfo) notes.forEach(n => { const a = o.assign[n.noteIdx]; if (!a || n.tieContinue || !tabInfo.strings[n.noteIdx]) return; cN++; if (a.string === tabInfo.strings[n.noteIdx]) cOk++; });
    const followCol = tabInfo ? ` | on consistent tab notes ${pct(cOk, cN)} (${cOk}/${cN})` : '';
    console.log(`  ${o.label.padEnd(20)} effort ${Math.round(o.cost)} unplaced ${o.unplaced.length} mean fret ${(frets / (placed || 1)).toFixed(1)} | string = tab ${pct(sOk, sN)} (${sOk}/${sN}) | finger = printed ${pct(fOk, fN)} (${fOk}/${fN})${followCol}`);
  }
  if (tabInfo) console.log(`  follow the tab: ${Object.keys(tabInfo.strings).length} notation notes take a tab string, ${tabInfo.ignored} tab notes ignored as inconsistent`);
  if (phrase) {
    const inside = (n) => n.noteIdx >= phrase.fromNoteIdx && n.noteIdx <= phrase.toNoteIdx;
    const opts0 = fingeringOptions(bare, tuning ? { tuning } : {});
    const opts1 = fingeringOptions(bare, { ...(tuning ? { tuning } : {}), phraseLocks: [phrase] });
    console.log(`  phrase lock ${JSON.stringify(phrase)}: before | after (string = tab; misfits)`);
    opts0.forEach((o0) => {
      const o1 = opts1.find(o => o.label === o0.label);
      if (!o1) return;
      const m = (o, sel) => { let nn = 0, ok = 0; notes.forEach(n => { const a = o.assign[n.noteIdx]; const ts = truthStr(n); if (!a || n.tieContinue || !ts || !sel(n)) return; nn++; if (ts === a.string) ok++; }); return `${ok}/${nn}`; };
      let changedOut = 0;
      notes.forEach(n => { if (!inside(n) && JSON.stringify(o0.assign[n.noteIdx]) !== JSON.stringify(o1.assign[n.noteIdx])) changedOut++; });
      console.log(`  ${o0.label.padEnd(20)} inside ${m(o0, inside)} -> ${m(o1, inside)} | outside ${m(o0, n => !inside(n))} -> ${m(o1, n => !inside(n))} | outside notes changed ${changedOut} | misfits ${o1.phraseMisfits.length} | effort ${Math.round(o0.cost)} -> ${Math.round(o1.cost)}`);
    });
  }
}
