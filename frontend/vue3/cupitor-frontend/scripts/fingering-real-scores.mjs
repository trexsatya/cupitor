// Compares the guitar fingering planner with real tabbed scores (not part of CI).
// For each piece the strings are compared with the TAB staff and the fingers with the printed
// fingering. Printed marks are stripped from the planner's input, so nothing is a lock.
//
//   node scripts/fingering-real-scores.mjs [--dir <details dir>] <piece.json> ...
//   --nofit   plan with the tuning as the score states it (no octave fit)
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
let noFit = false;
let dir = process.env.FINGERING_SCORES_DIR || DEFAULT_DIR;
const files = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--dir') dir = argv[++i]; else if (argv[i] === '--nofit') noFit = true; else files.push(argv[i]);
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
  const tabBy = new Map();
  all.filter(isTab).forEach(n => tabBy.set(n.onset + ':' + n.midi, tech(els[n.noteIdx], 'string')));
  const truthStr = (n) => tech(els[n.noteIdx], 'string') ?? tabBy.get(n.onset + ':' + n.midi) ?? null;
  const truthFinger = (n) => tech(els[n.noteIdx], 'fingering');
  const bare = notes.map(n => ({ ...n, printedFinger: null, printedString: null }));
  const stated = notesMod.tuningFromXml ? notesMod.tuningFromXml(src) : null;
  const tuning = noFit ? stated : fitTuningToNotes(stated, bare, notesMod.octaveChangeFromXml ? notesMod.octaveChangeFromXml(src) : 0);

  const t0 = Date.now();
  const opts = fingeringOptions(bare, tuning ? { tuning } : {});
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
    console.log(`  ${o.label.padEnd(20)} effort ${Math.round(o.cost)} unplaced ${o.unplaced.length} mean fret ${(frets / (placed || 1)).toFixed(1)} | string = tab ${pct(sOk, sN)} (${sOk}/${sN}) | finger = printed ${pct(fOk, fN)} (${fOk}/${fN})`);
  }
}
