/** @jest-environment jsdom */
import { createMusicRenderer, clampSheetZoom, stepSheetZoom, readSheetZoom, writeSheetZoom, wheelZoomSteps,
  SHEET_ZOOM_MIN, SHEET_ZOOM_MAX } from './music-render.js';

function fakeOsmd() {
  return {
    calls: [], Zoom: 1.0, Sheet: { SourceMeasures: [{}, {}, {}, {}] },
    setOptions() {}, load() { return Promise.resolve(); }, render() { this.calls.push(['render', this.Zoom]); },
  };
}
const renders = (osmd) => osmd.calls.filter((c) => c[0] === 'render').length;
const memory = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; };

describe('sheet zoom level', () => {
  test('a level outside 50% to 200%, or not a number, is brought into range', () => {
    expect(clampSheetZoom(0.1)).toBe(SHEET_ZOOM_MIN);
    expect(clampSheetZoom(9)).toBe(SHEET_ZOOM_MAX);
    expect(clampSheetZoom('abc')).toBe(1);
    expect(clampSheetZoom(null)).toBe(1);
    expect(clampSheetZoom(1.25)).toBe(1.25);
  });

  test('a step goes to the next level up or down and stops at the ends', () => {
    expect(stepSheetZoom(1, 1)).toBe(1.1);
    expect(stepSheetZoom(1, -1)).toBe(0.9);
    expect(stepSheetZoom(1.1, 1)).toBe(1.25);
    expect(stepSheetZoom(SHEET_ZOOM_MAX, 1)).toBe(SHEET_ZOOM_MAX);
    expect(stepSheetZoom(SHEET_ZOOM_MIN, -1)).toBe(SHEET_ZOOM_MIN);
    expect(stepSheetZoom(1.17, -1)).toBe(1.1);   // between two levels: the nearest one in that direction
    expect(stepSheetZoom(1.17, 1)).toBe(1.25);
  });

  test('the level is saved and read back; a missing or broken store reads as 100%', () => {
    const st = memory();
    expect(readSheetZoom(st)).toBe(1);
    writeSheetZoom(st, 1.5);
    expect(readSheetZoom(st)).toBe(1.5);
    st.setItem(Object.keys(st.m)[0], 'junk');
    expect(readSheetZoom(st)).toBe(1);
    expect(readSheetZoom(null)).toBe(1);
    expect(readSheetZoom({ getItem() { throw new Error('blocked'); } })).toBe(1);
    expect(() => writeSheetZoom({ setItem() { throw new Error('full'); } }, 1.5)).not.toThrow();
  });
});

describe('wheel zoom', () => {
  test('only a wheel with Ctrl or Cmd held counts, and small moves add up to a step', () => {
    const w = wheelZoomSteps();
    expect(w({ deltaY: -100 })).toBe(0);                    // a plain scroll
    expect(w({ deltaY: -100, ctrlKey: true })).toBe(1);     // wheel up: larger
    expect(w({ deltaY: 100, metaKey: true })).toBe(-1);     // wheel down: smaller
    expect(w({ deltaY: -15, ctrlKey: true, timeStamp: 0 })).toBe(0);   // a trackpad pinch comes in small pieces
    expect(w({ deltaY: -15, ctrlKey: true, timeStamp: 10 })).toBe(0);
    expect(w({ deltaY: -15, ctrlKey: true, timeStamp: 20 })).toBe(1);
  });

  test('one wheel event is one step at most, and a pause starts the count again', () => {
    const w = wheelZoomSteps();
    expect(w({ deltaY: -900, ctrlKey: true, timeStamp: 0 })).toBe(1);
    expect(w({ deltaY: -30, ctrlKey: true, timeStamp: 1000 })).toBe(0);
    expect(w({ deltaY: -30, ctrlKey: true, timeStamp: 2000 })).toBe(0);   // the earlier 30 is forgotten
  });
});

describe('renderer zoom', () => {
  test('the zoom level multiplies the fit-to-width size', async () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.applyResponsiveZoom(450);
    expect(osmd.Zoom).toBeCloseTo(0.5);
    expect(r.setUserZoom(1.5)).toBe(1.5);
    expect(osmd.Zoom).toBeCloseTo(0.75);
    expect(r.getUserZoom()).toBe(1.5);
    r.applyResponsiveZoom(900);   // a new width keeps the level
    expect(osmd.Zoom).toBeCloseTo(1.5);
    r.relayout(450);
    expect(osmd.Zoom).toBeCloseTo(0.75);
    r.setUserZoom(1);
    expect(osmd.Zoom).toBeCloseTo(0.5);
  });

  test('a level set before a piece is loaded is kept and draws nothing', async () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    r.setUserZoom(2);
    expect(renders(osmd)).toBe(0);
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.applyResponsiveZoom(900);
    expect(osmd.Zoom).toBeCloseTo(2);
  });

  test('the level is clamped, and the same level again does not redraw', async () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.applyResponsiveZoom(900);
    expect(r.setUserZoom(50)).toBe(SHEET_ZOOM_MAX);
    const n = renders(osmd);
    r.setUserZoom(SHEET_ZOOM_MAX);
    expect(renders(osmd)).toBe(n);
  });

  test('redraw: false keeps the level for the next layout without drawing now', async () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<xml/>' });
    r.applyResponsiveZoom(900);
    const n = renders(osmd);
    r.setUserZoom(1.5, { redraw: false });
    expect(renders(osmd)).toBe(n);
    r.applyResponsiveZoom(900);
    expect(osmd.Zoom).toBeCloseTo(1.5);
  });

  test('a reload of the sheet keeps the zoomed size', async () => {
    const osmd = fakeOsmd();
    const r = createMusicRenderer(document.createElement('div'), { osmdFactory: () => osmd });
    await r.loadDetail({ format: 'musicxml', source: '<score-partwise><part><measure number="1"/></part></score-partwise>' });
    r.applyResponsiveZoom(900);
    r.setUserZoom(1.5);
    osmd.load = function () { this.Zoom = 1; return Promise.resolve(); };   // a load starts a fresh sheet
    await r.setSheetDecorator(null);
    await r.setPhraseAlign(null);
    expect(osmd.Zoom).toBeCloseTo(1.5);
  });
});
