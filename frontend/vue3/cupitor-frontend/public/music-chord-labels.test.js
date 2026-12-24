// public/music-chord-labels.test.js — the chord names the sheet shows, with where each starts.
import { createMusicRenderer } from './music-render.js';

const note = (step, octave, { chord = false, dur = 2, type = 'half', alter = 0 } = {}) =>
  `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch><duration>${dur}</duration><type>${type}</type></note>`;
const stack = (notes, opts) => notes.map(([s, o, alter], i) => note(s, o, { ...opts, alter, chord: i > 0 })).join('');
const attrs = '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';

test('each printed chord is listed with its bar, the beat it starts on and the name the sheet shows', async () => {
  const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: text => ({ width: String(text).length * 6 }) });
  const oldBox = SVGElement.prototype.getBBox;
  SVGElement.prototype.getBBox = () => ({ x: 10, y: 10, width: 10, height: 10 });
  const host = document.createElement('div'); document.body.appendChild(host); Object.defineProperty(host, 'offsetWidth', { value: 900 });
  const { OpenSheetMusicDisplay } = require('./vendor/opensheetmusicdisplay.min.js');
  const renderer = createMusicRenderer(host, { beatCounters: false, osmdFactory: c => new OpenSheetMusicDisplay(c, { autoResize: false }) });
  // bar 1: C major for two beats, then G major; bar 2: A minor for the whole bar
  const source = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
    + `<measure number="1">${attrs}${stack([['C', 4], ['E', 4], ['G', 4]])}${stack([['G', 3], ['B', 3], ['D', 4]])}</measure>`
    + `<measure number="2">${stack([['A', 3], ['C', 4], ['E', 4]], { dur: 4, type: 'whole' })}</measure></part></score-partwise>`;
  try {
    await renderer.loadDetail({ source, format: 'musicxml', meta: { key: 'C' } });
    const labels = renderer.getChordLabels();
    expect(labels.map(l => [l.measure, l.beat])).toEqual([[1, 0], [1, 2], [2, 4]]);
    expect(labels.map(l => l.name)).toEqual(['C', 'G', 'Amin']);
  } finally {
    renderer.osmd.clear(); host.remove(); canvas.mockRestore();
    if (oldBox) SVGElement.prototype.getBBox = oldBox; else delete SVGElement.prototype.getBBox;
  }
});

// Sor op. 6 No. 10, bar 50: C and E on beat 1 over a low C, the G an eighth later; beat 2 stacks C-A-F.
test('a stack finished by the note after it is named where it sounds, in a bar that also prints a chord', async () => {
  const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: text => ({ width: String(text).length * 6 }) });
  const oldBox = SVGElement.prototype.getBBox;
  SVGElement.prototype.getBBox = () => ({ x: 10, y: 10, width: 10, height: 10 });
  const host = document.createElement('div'); document.body.appendChild(host); Object.defineProperty(host, 'offsetWidth', { value: 900 });
  const { OpenSheetMusicDisplay } = require('./vendor/opensheetmusicdisplay.min.js');
  const renderer = createMusicRenderer(host, { beatCounters: false, osmdFactory: c => new OpenSheetMusicDisplay(c, { autoResize: false }) });
  const v = (step, octave, dur, voice, { chord = false } = {}) =>
    `<note>${chord ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${dur}</duration><voice>${voice}</voice><type>${dur === 2 ? 'quarter' : 'eighth'}</type></note>`;
  const rest = (dur, voice) => `<note><rest/><duration>${dur}</duration><voice>${voice}</voice><type>eighth</type></note>`;
  const attrs34 = '<attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
  const source = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1">`
    + `<measure number="1">${attrs34}`
    + v('C', 4, 2, 1) + v('E', 4, 2, 1, { chord: true }) + v('F', 4, 1, 1) + v('E', 4, 1, 1) + v('D', 4, 1, 1) + v('C', 4, 1, 1)
    + '<backup><duration>6</duration></backup>'
    + rest(1, 2) + v('G', 3, 1, 2) + v('A', 3, 1, 2) + v('G', 3, 1, 2) + v('F', 3, 1, 2) + v('E', 3, 1, 2)
    + '<backup><duration>6</duration></backup>'
    + v('C', 3, 2, 3) + v('C', 3, 2, 3) + v('C', 3, 2, 3)
    + `</measure></part></score-partwise>`;
  try {
    await renderer.loadDetail({ source, format: 'musicxml', meta: { key: 'C' } });
    const labels = renderer.getChordLabels();
    expect(labels.map(l => [l.name, l.beat])).toEqual([['C', 0], ['F', 1]]);
  } finally {
    renderer.osmd.clear(); host.remove(); canvas.mockRestore();
    if (oldBox) SVGElement.prototype.getBBox = oldBox; else delete SVGElement.prototype.getBBox;
  }
});
