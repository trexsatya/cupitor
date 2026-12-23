/**
 * @jest-environment jsdom
 */
import { openModal } from './music-modal.js';

// jsdom has no layout: an element has a box unless it or an ancestor is display:none.
beforeAll(() => {
  Element.prototype.getClientRects = function () {
    for (let e = this; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return [];
    return [{}];
  };
});
const key = (el, k, shiftKey = false) => { const ev = new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }); el.dispatchEvent(ev); return ev; };

function setup() {
  document.body.innerHTML = `<button id="out">out</button><div id="m" tabindex="-1"><button id="a">A</button><button id="gone" hidden>G</button><input id="b"><button id="c">C</button></div><div id="m2" tabindex="-1"><button id="d">D</button></div>`;
  return (id) => document.getElementById(id);
}

describe('openModal', () => {
  test('Tab from the last control wraps to the first, Shift+Tab from the first to the last', () => {
    const $ = setup();
    const release = openModal($('m'), { close: jest.fn() });
    $('c').focus();
    expect(key($('c'), 'Tab').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe($('a'));
    key($('a'), 'Tab', true);
    expect(document.activeElement).toBe($('c'));
    $('b').focus();
    expect(key($('b'), 'Tab').defaultPrevented).toBe(false);   // inside: the browser moves focus
    release();
  });

  test('focus that is outside is pulled back in', () => {
    const $ = setup();
    const release = openModal($('m'), { close: jest.fn() });
    $('out').focus();
    key($('out'), 'Tab', true);
    expect(document.activeElement).toBe($('c'));
    release();
  });

  test('Escape closes the modal wherever focus is, unless the key was already handled', () => {
    const $ = setup();
    const close = jest.fn();
    const release = openModal($('m'), { close });
    $('out').focus();
    key($('out'), 'Escape');
    expect(close).toHaveBeenCalledTimes(1);
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    $('a').addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    $('a').dispatchEvent(handled);
    expect(close).toHaveBeenCalledTimes(1);
    release();
    key($('out'), 'Escape');
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('only the most recently opened modal reacts', () => {
    const $ = setup();
    const c1 = jest.fn(), c2 = jest.fn();
    const r1 = openModal($('m'), { close: c1 });
    const r2 = openModal($('m2'), { close: c2 });
    key($('out'), 'Escape');
    expect(c2).toHaveBeenCalledTimes(1);
    expect(c1).not.toHaveBeenCalled();
    r2();
    key($('out'), 'Escape');
    expect(c1).toHaveBeenCalledTimes(1);
    r1();
  });
});
