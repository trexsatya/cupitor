/**
 * @jest-environment jsdom
 */
import { renderFretboard, groupVariants, FINGERING_COLORS } from './fretboard-render.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
function makeSvg() { return document.createElementNS(SVG_NS, 'svg'); }

describe('renderFretboard', () => {
  test('draws six string lines', () => {
    const svg = makeSvg();
    renderFretboard(svg, { trail: [] });
    expect(svg.querySelectorAll('.fb-string').length).toBe(6);
  });

  test('draws one dot per position across the trail', () => {
    const svg = makeSvg();
    const trail = [
      { voicing: [{ string: 1, fret: 0 }, { string: 2, fret: 1 }], age: 0 },
      { voicing: [{ string: 6, fret: 3 }], age: 1 },
    ];
    renderFretboard(svg, { trail });
    expect(svg.querySelectorAll('.fb-dot').length).toBe(3);
  });

  test('the dots of the current step have a dark border; the dots of earlier steps have none', () => {
    const svg = makeSvg();
    renderFretboard(svg, { trail: [
      { voicing: [{ string: 2, fret: 1 }, { string: 1, fret: 0 }], age: 0 },
      { voicing: [{ string: 6, fret: 3 }], age: 1 },
      { voicing: [{ string: 5, fret: 2 }], age: 2 },
    ] });
    const dots = [...svg.querySelectorAll('.fb-dot')];
    const now = dots.filter((d) => d.getAttribute('data-age') === '0');
    const before = dots.filter((d) => d.getAttribute('data-age') !== '0');
    expect(now.length).toBe(2);
    now.forEach((d) => {
      expect(d.classList.contains('fb-dot-now')).toBe(true);
      expect(d.getAttribute('stroke')).toBe('#111');
      expect(d.getAttribute('stroke-width')).toBe('2.5');
    });
    expect(before.length).toBe(2);
    before.forEach((d) => {
      expect(d.classList.contains('fb-dot-now')).toBe(false);
      expect(d.getAttribute('stroke')).toBe(null);
    });
    // The open column has no neck behind it: there the border takes the theme's ink.
    const open = now.find((d) => +d.getAttribute('cx') < 44);
    expect(open.getAttribute('style')).toBe('stroke:var(--fb-ink,#111)');
    expect(now.find((d) => d !== open).getAttribute('style')).toBe(null);
  });

  test('a current dot held from the step before keeps its own colour and gets the same dark border', () => {
    const svg = makeSvg();
    renderFretboard(svg, { trail: [{ voicing: [{ string: 5, fret: 3 }], age: 0 }], highlight: new Set(['5:3']) });
    const dot = svg.querySelector('.fb-dot');
    expect(dot.classList.contains('fb-dot-common')).toBe(true);
    expect(dot.classList.contains('fb-dot-now')).toBe(true);
    expect(dot.getAttribute('fill')).toBe('#e8820c');
    expect(dot.getAttribute('stroke')).toBe('#111');
    expect(dot.getAttribute('stroke-width')).toBe('2.5');
  });

  test('older dots are more transparent than the current step', () => {
    const svg = makeSvg();
    const trail = [
      { voicing: [{ string: 1, fret: 0 }], age: 0 },
      { voicing: [{ string: 2, fret: 1 }], age: 3 },
    ];
    renderFretboard(svg, { trail });
    const dots = [...svg.querySelectorAll('.fb-dot')];
    const op = (d) => parseFloat(d.getAttribute('opacity'));
    const current = dots.find((d) => d.getAttribute('data-age') === '0');
    const old = dots.find((d) => d.getAttribute('data-age') === '3');
    expect(op(current)).toBeGreaterThan(op(old));
  });

  test('is idempotent — re-rendering does not accumulate elements', () => {
    const svg = makeSvg();
    const trail = [{ voicing: [{ string: 1, fret: 0 }], age: 0 }];
    renderFretboard(svg, { trail });
    renderFretboard(svg, { trail });
    expect(svg.querySelectorAll('.fb-dot').length).toBe(1);
    expect(svg.querySelectorAll('.fb-string').length).toBe(6);
  });

  test('a null voicing in the trail draws no dots and does not throw', () => {
    const svg = makeSvg();
    renderFretboard(svg, { trail: [{ voicing: null, age: 0 }] });
    expect(svg.querySelectorAll('.fb-dot').length).toBe(0);
  });

  test('draws the chord-name title when `label` is given, and none when empty', () => {
    const trail = [{ voicing: [{ string: 1, fret: 0 }], age: 0 }];

    const withLabel = makeSvg();
    renderFretboard(withLabel, { trail, label: 'Am' });
    const titles = [...withLabel.querySelectorAll('.fb-title div')].map((d) => d.textContent);
    expect(titles).toEqual(['Am']);

    const noLabel = makeSvg();
    renderFretboard(noLabel, { trail });
    expect(noLabel.querySelectorAll('.fb-title').length).toBe(0);
  });

  test('a title strip makes the svg taller (headroom) but keeps all six strings', () => {
    const trail = [{ voicing: [{ string: 1, fret: 0 }], age: 0 }];
    const a = makeSvg(); renderFretboard(a, { trail });
    const b = makeSvg(); renderFretboard(b, { trail, label: 'G7' });
    const h = (svg) => parseFloat(svg.getAttribute('height'));
    expect(h(b)).toBeGreaterThan(h(a));
    expect(b.querySelectorAll('.fb-string').length).toBe(6);
  });

  test('labelMode "fret" labels the dot with the fret number; "note" with the note name', () => {
    // string 5, fret 3 = C (STANDARD_TUNING); string 1, fret 0 = open high E.
    const trail = [{ voicing: [{ string: 5, fret: 3 }, { string: 1, fret: 0 }], age: 0 }];
    const labels = (svg) => [...svg.querySelectorAll('.fb-dot-label div')].map((d) => d.textContent).sort();

    const fret = makeSvg();
    renderFretboard(fret, { trail, labelMode: 'fret' });
    expect(labels(fret)).toEqual(['0', '3']);

    const note = makeSvg();
    renderFretboard(note, { trail, labelMode: 'note' });
    expect(labels(note)).toEqual(['C', 'E']);
  });
});

describe('renderFretboard fingering options', () => {
  test('renderFretboard draws finger labels when fingers given (open string shows 0)', () => {
    const svg = makeSvg();
    const trail = [{ voicing: [{ string: 1, fret: 0 }, { string: 2, fret: 3 }], age: 0 }];
    renderFretboard(svg, { trail, fingers: new Map([['1:0', 0], ['2:3', 4]]) });
    const labels = [...svg.querySelectorAll('.fb-dot-label')].map((n) => n.textContent);
    expect(labels).toEqual(['0', '4']);
  });

  test('fingers with labelMode "note" puts the note name in the dot and the finger in a badge', () => {
    const svg = makeSvg();
    const trail = [
      { voicing: [{ string: 5, fret: 3 }], age: 0 },
      { voicing: [{ string: 1, fret: 0 }], age: 1 },
    ];
    renderFretboard(svg, { trail, labelMode: 'note', fingers: new Map([['5:3', 3], ['1:0', 0]]) });
    expect([...svg.querySelectorAll('.fb-dot-label')].map((n) => n.textContent)).toEqual(['E', 'C']);
    const badges = [...svg.querySelectorAll('.fb-dot-finger')];
    expect(badges.map((n) => n.textContent)).toEqual(['0', '3']);
    const dotOpacity = [...svg.querySelectorAll('.fb-dot')].map((n) => n.getAttribute('opacity'));
    expect(badges.map((n) => n.getAttribute('opacity'))).toEqual(dotOpacity);
  });

  test('fingers with labelMode "fret" keeps the finger in the dot, with no badge', () => {
    const svg = makeSvg();
    renderFretboard(svg, { trail: [{ voicing: [{ string: 5, fret: 3 }], age: 0 }], labelMode: 'fret', fingers: new Map([['5:3', 4]]) });
    expect(svg.querySelector('.fb-dot-label').textContent).toBe('4');
    expect(svg.querySelector('.fb-dot-finger')).toBeNull();
  });

  test('numFrets widens the neck', () => {
    const a = makeSvg(); const b = makeSvg();
    renderFretboard(a, {});
    renderFretboard(b, { numFrets: 17 });
    expect(a.querySelectorAll('.fb-fret').length).toBe(13);
    expect(b.querySelectorAll('.fb-fret').length).toBe(18);
  });
});

describe('renderFretboard string labels', () => {
  const labels = (svg) => Array.from(svg.querySelectorAll('foreignObject div')).map(d => d.textContent).slice(0, 6);
  test('standard by default; a drop-D tuning labels string 6 "D"', () => {
    const a = makeSvg();
    renderFretboard(a, { trail: [] });
    expect(labels(a)).toEqual(['e', 'B', 'G', 'D', 'A', 'E']);
    const b = makeSvg();
    renderFretboard(b, { trail: [], tuning: [64, 59, 55, 50, 45, 38] });
    expect(labels(b)).toEqual(['e', 'B', 'G', 'D', 'A', 'D']);
  });
});

describe('renderFretboard all fingering options', () => {
  // Both options use string 5 fret 3; then option 1 adds string 4 fret 2, option 2 string 3 fret 0.
  const variants = [
    { color: FINGERING_COLORS[0], voicing: [{ string: 5, fret: 3 }, { string: 4, fret: 2 }], fingers: new Map([['5:3', 3], ['4:2', 2]]), selected: true, label: 'Position 1 · effort 12' },
    { color: FINGERING_COLORS[1], voicing: [{ string: 5, fret: 3 }, { string: 3, fret: 0 }], fingers: new Map([['5:3', 1], ['3:0', 0]]), selected: false, label: 'Position 3 · effort 20' },
  ];
  const dotsAt = (svg, pos) => [...svg.querySelectorAll(`.fb-dot[data-pos="${pos}"]`)];

  test('a shared cell holds one dot per option, side by side, with its colour, finger and the selected ring', () => {
    const svg = makeSvg();
    renderFretboard(svg, { variants });
    const shared = dotsAt(svg, '5:3');
    expect(shared.map((d) => d.getAttribute('fill'))).toEqual(['#1565c0', '#e8820c']);
    const [x1, x2] = shared.map((d) => +d.getAttribute('cx'));
    expect(x1).toBeLessThan(x2);
    expect(x1).toBeGreaterThan(44 + 2 * 38);   // inside the third fret's cell
    expect(x2).toBeLessThan(44 + 3 * 38);
    expect((x1 + x2) / 2).toBeCloseTo(44 + 2.5 * 38);
    expect([...svg.querySelectorAll('.fb-dot-label[data-pos="5:3"]')].map((n) => n.textContent)).toEqual(['3', '1']);
    expect(shared.map((d) => d.getAttribute('stroke') !== null)).toEqual([true, false]);
    expect(svg.querySelectorAll('.fb-dot').length).toBe(4);
  });

  test('an option\'s dot with its fret to itself has the normal dot\'s size, centred in the cell; dots sharing a fret are small', () => {
    const normal = makeSvg();
    renderFretboard(normal, { trail: [{ voicing: variants[0].voicing, age: 0 }] });
    const svg = makeSvg();
    renderFretboard(svg, { variants });
    const [lone] = dotsAt(svg, '4:2');
    expect(lone.getAttribute('r')).toBe(normal.querySelector('.fb-dot').getAttribute('r'));
    expect(+lone.getAttribute('cx')).toBeCloseTo(44 + 1.5 * 38);
    expect(lone.getAttribute('stroke-width')).toBe('2.5');
    expect(dotsAt(svg, '5:3').map((d) => d.getAttribute('r'))).toEqual(['6', '6']);
    expect(dotsAt(svg, '5:3')[0].getAttribute('stroke-width')).toBe('1.75');
    const fontOf = (pos) => svg.querySelector(`.fb-dot-label[data-pos="${pos}"] div`).getAttribute('style').match(/font:(\S+)/)[1];
    expect([fontOf('4:2'), fontOf('5:3')]).toEqual(['9px', '8px']);
  });

  test('labelMode "note" writes a full-size dot\'s note name clear of it', () => {
    const svg = makeSvg();
    renderFretboard(svg, { variants, labelMode: 'note' });
    const noteY = (name) => {
      const fo = [...svg.querySelectorAll('.fb-cell-note')].find((n) => n.textContent === name);
      return +fo.getAttribute('y') + +fo.getAttribute('height') / 2;
    };
    expect(noteY('E') - +dotsAt(svg, '4:2')[0].getAttribute('cy')).toBe(13);
    expect(noteY('C') - +dotsAt(svg, '5:3')[0].getAttribute('cy')).toBe(10.5);
  });

  test('a legend names every option by its number, the selected one in bold', () => {
    const svg = makeSvg();
    renderFretboard(svg, { variants });
    const items = [...svg.querySelectorAll('.fb-legend-item')];
    expect(items.map((n) => n.textContent)).toEqual(['1 Position 1 · effort 12', '2 Position 3 · effort 20']);
    expect(items.map((n) => n.classList.contains('selected'))).toEqual([true, false]);
    expect([...svg.querySelectorAll('.fb-legend-swatch')].map((n) => n.getAttribute('fill'))).toEqual(['#1565c0', '#e8820c']);
  });

  test('labelMode "note" keeps the fingers in the dots and writes each cell\'s note name once below them', () => {
    const svg = makeSvg();
    renderFretboard(svg, { variants, labelMode: 'note' });
    expect([...svg.querySelectorAll('.fb-dot-label[data-pos="5:3"]')].map((n) => n.textContent)).toEqual(['3', '1']);
    expect([...svg.querySelectorAll('.fb-cell-note')].map((n) => n.textContent).sort()).toEqual(['C', 'E', 'G']);
  });
});

describe('renderFretboard options that play a step the same way', () => {
  const pos = [{ string: 5, fret: 3 }, { string: 4, fret: 2 }];
  const option = (i, voicing, fingers, selected = false) => ({ color: FINGERING_COLORS[i], voicing,
    fingers: new Map(fingers), selected, label: `Position ${i + 1}` });
  const same = [['5:3', 3], ['4:2', 2]];
  const variants = [
    option(0, pos, same),
    option(1, [{ string: 6, fret: 5 }], [['6:5', 1]]),
    option(2, [...pos].reverse(), [...same].reverse(), true),
  ];
  const dotsAt = (svg, key) => [...svg.querySelectorAll(`.fb-dot[data-pos="${key}"]`)];
  const sliceFills = (dot) => [...dot.querySelectorAll('path')].map((p) => p.getAttribute('fill'));

  test('are drawn once, as one dot split into a slice per option, lower number on the left', () => {
    const svg = makeSvg();
    renderFretboard(svg, { variants });
    ['5:3', '4:2'].forEach((key) => {
      const dots = dotsAt(svg, key);
      expect(dots.length).toBe(1);
      expect(dots[0].classList.contains('fb-dot-split')).toBe(true);
      expect(dots[0].classList.contains('selected')).toBe(true);
      expect(dots[0].querySelector('circle').getAttribute('stroke')).toBe('#111');
      expect(sliceFills(dots[0])).toEqual(['#1565c0', '#2e7d32']);
      // From the top, round the left side to the bottom; then round the right side.
      expect([...dots[0].querySelectorAll('path')].map((p) => p.getAttribute('d').match(/A 9 9 0 0 (\d)/)[1])).toEqual(['0', '0']);
    });
    const [left] = dotsAt(svg, '5:3')[0].querySelectorAll('path');
    expect(left.getAttribute('d')).toBe('M 139 120 L 139 111 A 9 9 0 0 0 139 129 Z');
    expect([...svg.querySelectorAll('.fb-dot-label[data-pos="5:3"]')].map((n) => n.textContent)).toEqual(['3']);
    expect(dotsAt(svg, '6:5').map((d) => d.getAttribute('fill'))).toEqual(['#e8820c']);
    expect(svg.querySelectorAll('.fb-legend-item').length).toBe(3);
  });

  test('a shared cell gives the group one slot, at its lowest option\'s place', () => {
    const svg = makeSvg();
    renderFretboard(svg, { variants: [variants[0], option(1, [{ string: 5, fret: 3 }], [['5:3', 1]]), variants[2]] });
    const dots = dotsAt(svg, '5:3');
    expect(dots.map((d) => d.classList.contains('fb-dot-split'))).toEqual([true, false]);
    expect(dots.map((d) => d.classList.contains('selected'))).toEqual([true, false]);
    expect(+dots[1].getAttribute('cx')).toBeGreaterThan(139);
  });

  test('a split dot with its fret to itself has the normal dot\'s size, finger size and a wider ring', () => {
    const svg = makeSvg();
    renderFretboard(svg, { variants });
    const [dot] = dotsAt(svg, '5:3');
    expect([...dot.querySelectorAll('path')].map((p) => p.getAttribute('d').match(/A (\S+) /)[1])).toEqual(['9', '9']);
    expect(dot.querySelector('circle').getAttribute('r')).toBe('9');
    expect(dot.querySelector('circle').getAttribute('stroke-width')).toBe('2.5');
    expect(svg.querySelector('.fb-dot-label[data-pos="5:3"] div').getAttribute('style')).toContain('font:9px');
  });

  test('the same positions with different fingers stay separate', () => {
    const svg = makeSvg();
    renderFretboard(svg, { variants: [option(0, pos, same), option(1, pos, [['5:3', 2], ['4:2', 1]])] });
    expect(dotsAt(svg, '5:3').length).toBe(2);
    expect(svg.querySelectorAll('.fb-dot-split').length).toBe(0);
  });

  test('groupVariants keeps option order and leaves out options with no note', () => {
    const none = option(3, [], []);
    expect(groupVariants([variants[0], none, variants[1], variants[2]])).toEqual([[variants[0], variants[2]], [variants[1]]]);
  });
});

describe('renderFretboard with a fret window', () => {
  const trail = [{ voicing: [{ string: 1, fret: 0 }, { string: 2, fret: 5 }, { string: 3, fret: 9 }], age: 0 }];
  const draw = (opts) => { const svg = makeSvg(); renderFretboard(svg, { trail, numFrets: 12, ...opts }); return svg; };
  const nums = (svg) => [...svg.querySelectorAll('.fb-fret-num div')].map((d) => d.textContent);
  const cx = (svg) => [...svg.querySelectorAll('.fb-dot')].map((d) => +d.getAttribute('cx'));
  const nut = (svg) => svg.querySelector('.fb-fret').getAttribute('stroke-width');

  test('draws only the window, with the real fret numbers', () => {
    const svg = draw({ fretWindow: { from: 5, to: 9 } });
    expect(svg.getAttribute('viewBox').split(' ')[2]).toBe(String(44 + 5 * 38 + 12));
    expect(nums(svg)).toEqual(['5', '6', '7', '8', '9']);
    expect(svg.querySelectorAll('.fb-fret').length).toBe(6);
    expect(svg.classList.contains('fb-windowed')).toBe(true);
  });

  test('dots land in their columns; an open string stays in the open column', () => {
    expect(cx(draw({ fretWindow: { from: 5, to: 9 } }))).toEqual([22, 63, 215]);
  });

  test('the nut line is thin when the window starts above fret 1', () => {
    expect(nut(draw({ fretWindow: { from: 5, to: 9 } }))).toBe('1');
    expect(nut(draw({ fretWindow: { from: 1, to: 5 } }))).toBe('4');
  });

  test('a position outside the window is not drawn', () => {
    expect(draw({ fretWindow: { from: 6, to: 10 } }).querySelectorAll('.fb-dot').length).toBe(2);
  });

  test('an arrow with an end outside the window is not drawn', () => {
    const arrows = [{ string: 2, minFret: 2, maxFret: 5, dir: 'up' }];
    expect(draw({ arrows, fretWindow: { from: 5, to: 9 } }).querySelectorAll('.fb-arrow').length).toBe(0);
    expect(draw({ arrows: [{ string: 2, minFret: 0, maxFret: 5, dir: 'up' }], fretWindow: { from: 5, to: 9 } }).querySelectorAll('.fb-arrow').length).toBe(2);
  });

  test('all fingerings are windowed the same way', () => {
    const variants = [{ color: '#000', label: 'a', voicing: [{ string: 1, fret: 7 }, { string: 2, fret: 0 }] }];
    const svg = draw({ variants, fretWindow: { from: 5, to: 9 } });
    expect([...svg.querySelectorAll('.fb-dot')].map((d) => +d.getAttribute('cx')).sort((a, b) => a - b)).toEqual([27, 139]);
  });

  test('without a window the neck is whole and not marked windowed', () => {
    const svg = draw({ fretWindow: { from: 5, to: 9 } });
    renderFretboard(svg, { trail, numFrets: 12 });
    expect(nums(svg).length).toBe(12);
    expect(svg.classList.contains('fb-windowed')).toBe(false);
  });
});

describe('the box of a windowed neck', () => {
  const box = (opts) => { const svg = makeSvg(); renderFretboard(svg, { label: 'C', numFrets: 12, ...opts }); return svg.style.getPropertyValue('--fb-ratio'); };
  const variants = ['Open position · effort 24', 'Around fret 5 · effort 31', 'Around fret 7 · effort 40']
    .map((label) => ({ color: '#000', label, voicing: [{ string: 1, fret: 3 }] }));

  test('keeps the shape of the five-fret neck however wide the window is', () => {
    const five = box({ fretWindow: { from: 1, to: 5, box: 5 } });
    expect(five).toBe(`${44 + 5 * 38 + 12} / 186`);
    expect(box({ fretWindow: { from: 1, to: 8, box: 5 } })).toBe(five);
    expect(box({ variants, fretWindow: { from: 1, to: 8, box: 5 } })).toBe(box({ variants, fretWindow: { from: 1, to: 5, box: 5 } }));
  });

  test('the whole neck has no fixed box', () => {
    const svg = makeSvg();
    renderFretboard(svg, { fretWindow: { from: 1, to: 5, box: 5 } });
    renderFretboard(svg, {});
    expect(svg.style.getPropertyValue('--fb-ratio')).toBe('');
  });
});

describe('The title above the neck', () => {
  const titleOf = (opts) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    renderFretboard(svg, { trail: [{ voicing: [{ string: 5, fret: 3 }], age: 0 }], ...opts });
    const fo = svg.querySelector('.fb-title');
    const width = Number(svg.getAttribute('width'));
    return { x: Number(fo.getAttribute('x')), w: Number(fo.getAttribute('width')), width, font: parseFloat(/font:([\d.]+)px/.exec(fo.firstChild.getAttribute('style'))[1]), style: fo.firstChild.getAttribute('style') };
  };

  test('its box spans the drawing and centres the text, so a long name does not run off one side', () => {
    const t = titleOf({ label: 'C' });
    expect([t.x, t.w]).toEqual([0, t.width]);
    expect(t.style).toContain('text-align:center');
    expect(t.font).toBe(15);
  });

  test('a name too long for a narrow window of frets is set smaller, to fit the drawing', () => {
    const label = 'Amin+9 — m3 · beat 1';
    const wide = titleOf({ label });
    expect(wide.font).toBe(15);
    const narrow = titleOf({ label, fretWindow: { from: 1, to: 3 } });
    expect(narrow.font).toBeLessThan(15);
    expect(narrow.font * 0.6 * label.length).toBeLessThanOrEqual(narrow.width - 8);
    expect(narrow.font).toBeGreaterThan(8);
  });
});
