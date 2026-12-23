/**
 * @jest-environment jsdom
 */
import { createMenu } from './music-menu.js';

// jsdom has no layout: give an element a box unless it or an ancestor is display:none.
beforeAll(() => {
  Element.prototype.getClientRects = function () {
    for (let e = this; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return [];
    return [{}];
  };
});
const made = [];
afterEach(() => { made.splice(0).forEach(m => m.close()); });

function setup() {
  document.body.innerHTML = `<button id="b">Menu</button><div id="p"><input id="a" type="checkbox"><input id="t" type="text"><button id="c">C</button></div><button id="outside">out</button>`;
  const button = document.getElementById('b'), panel = document.getElementById('p');
  const menu = createMenu({ button, panel });
  made.push(menu);
  return { button, panel, menu };
}
const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

describe('createMenu', () => {
  test('wires the aria attributes and starts closed', () => {
    const { button, panel, menu } = setup();
    expect(button.getAttribute('aria-haspopup')).toBe('true');
    expect(button.getAttribute('aria-controls')).toBe('p');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(panel.hidden).toBe(true);
    expect(menu.isOpen()).toBe(false);
  });
  test('the button opens and closes the panel and tracks aria-expanded', () => {
    const { button, panel, menu } = setup();
    button.click();
    expect(menu.isOpen()).toBe(true);
    expect(panel.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    button.click();
    expect(menu.isOpen()).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
  test('an item hidden by CSS is skipped when opening and by the arrow keys', () => {
    document.body.innerHTML = `<button id="b">Menu</button><div id="p"><button id="x" style="display:none">X</button><span style="display:none"><button id="y">Y</button></span><button id="c">C</button><button id="d">D</button></div>`;
    const menu = createMenu({ button: document.getElementById('b'), panel: document.getElementById('p') });
    made.push(menu);
    menu.open();
    expect(document.activeElement.id).toBe('c');
    key(document.activeElement, 'ArrowDown');
    expect(document.activeElement.id).toBe('d');
    key(document.activeElement, 'ArrowDown');
    expect(document.activeElement.id).toBe('c');
  });
  test('opening focuses the first item', () => {
    const { button } = setup();
    button.click();
    expect(document.activeElement.id).toBe('a');
  });
  test('Escape closes, returns focus to the button and stops the event', () => {
    const { button, menu } = setup();
    const other = jest.fn();
    document.addEventListener('keydown', other);
    menu.open();
    key(document.getElementById('c'), 'Escape');
    expect(menu.isOpen()).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(other).not.toHaveBeenCalled();
    document.removeEventListener('keydown', other);
  });
  test('Escape does nothing to other handlers when no menu is open', () => {
    setup();
    const other = jest.fn();
    document.addEventListener('keydown', other);
    key(document.body, 'Escape');
    expect(other).toHaveBeenCalled();
    document.removeEventListener('keydown', other);
  });
  test('a click outside closes; a click inside does not', () => {
    const { panel, menu } = setup();
    menu.open();
    document.getElementById('c').click();
    expect(menu.isOpen()).toBe(true);
    document.getElementById('outside').click();
    expect(menu.isOpen()).toBe(false);
    expect(panel.hidden).toBe(true);
  });
  test('arrow keys move between items, wrapping around', () => {
    const { menu } = setup();
    menu.open();
    key(document.getElementById('a'), 'ArrowDown');
    expect(document.activeElement.id).toBe('t');
    const c = document.getElementById('c'); c.focus();
    key(c, 'ArrowDown');
    expect(document.activeElement.id).toBe('a');
    key(document.getElementById('a'), 'ArrowUp');
    expect(document.activeElement.id).toBe('c');
  });
  test('arrow keys keep their normal behaviour in a text input', () => {
    const { menu } = setup();
    menu.open();
    const t = document.getElementById('t'); t.focus();
    const e = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    t.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(t);
  });
  test('two menus: opening the second closes the first, and Escape closes the one with focus', () => {
    document.body.innerHTML = `<button id="b1">1</button><div id="p1"><button>x</button></div><button id="b2">2</button><div id="p2"><button>y</button></div>`;
    const m1 = createMenu({ button: document.getElementById('b1'), panel: document.getElementById('p1') });
    const m2 = createMenu({ button: document.getElementById('b2'), panel: document.getElementById('p2') });
    made.push(m1, m2);
    m1.open(); m2.open();
    expect(m1.isOpen()).toBe(false);
    key(document.activeElement, 'Escape');
    expect(m2.isOpen()).toBe(false);
  });
  test('Escape with focus outside the menu is left alone', () => {
    const { button, panel, menu } = setup();
    menu.open();
    document.activeElement.blur();   // focus leaves with no target: the menu stays open, focus is on the page
    expect(menu.isOpen()).toBe(true);
    expect(panel.contains(document.activeElement) || button.contains(document.activeElement)).toBe(false);
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.body.dispatchEvent(e);
    expect(menu.isOpen()).toBe(true);
    expect(e.defaultPrevented).toBe(false);
  });
  test('focus moving to an element outside closes the menu and does not take focus back', () => {
    const { button, menu } = setup();
    menu.open();
    const outside = document.getElementById('outside');
    outside.focus();
    expect(menu.isOpen()).toBe(false);
    expect(document.activeElement).toBe(outside);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
  test('focus moving between items inside the menu keeps it open', () => {
    const { menu } = setup();
    menu.open();
    document.getElementById('t').focus();
    document.getElementById('c').focus();
    expect(menu.isOpen()).toBe(true);
  });
});
