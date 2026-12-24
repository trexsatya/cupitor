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
