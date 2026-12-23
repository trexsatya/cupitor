/**
 * @jest-environment jsdom
 */
import { createDrawer } from './music-drawer.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const mouse = (el, type, x) => el.dispatchEvent(new MouseEvent(type, { clientX: x, bubbles: true, cancelable: true }));

function setup(options = {}) {
  localStorage.clear();
  document.body.innerHTML = `<button id="opener">Tools</button><button id="other">Other</button>
    <aside id="host"></aside>
    <div id="holder"><details id="a"><summary>A</summary><input id="ain"></details>
    <details id="b"><summary>B</summary>bee</details>
    <div id="c"><button id="cbtn">C body</button></div></div>
    <button id="aBtn">A tab</button>`;
  const $ = (id) => document.getElementById(id);
  const toggles = [];
  for (const id of ['a', 'b']) $(id).addEventListener('toggle', () => toggles.push(`${id}:${$(id).open ? 'open' : 'closed'}`));
  const drawer = createDrawer({
    host: $('host'), opener: $('opener'), storageKey: 'k:tab', widthKey: 'k:width',
    tabs: [{ id: 'a', label: 'A', panel: $('a'), button: $('aBtn') }, { id: 'b', label: 'B', panel: $('b') }, { id: 'c', label: 'C', panel: $('c') }],
    ...options,
  });
  return { $, drawer, toggles, tabs: () => [...document.querySelectorAll('[role=tab]')] };
}

describe('createDrawer', () => {
  afterEach(async () => { await tick(); });   // let queued toggle events run before the next test replaces the page
  test('starts closed and builds a tablist with tabs wired to their panels', () => {
    const { $, drawer, tabs } = setup();
    expect($('host').hidden).toBe(true);
    expect(drawer.current()).toBe(null);
    expect($('host').querySelector('[role=tablist]')).not.toBe(null);
    expect(tabs().map((t) => t.textContent)).toEqual(['A tab', 'B', 'C']);
    expect($('aBtn').getAttribute('aria-controls')).toBe('a');
    expect($('a').getAttribute('role')).toBe('tabpanel');
    expect($('a').getAttribute('aria-labelledby')).toBe('aBtn');
    expect($('opener').getAttribute('aria-expanded')).toBe('false');
  });

  test('one tab is open at a time and a details panel follows its tab', () => {
    const { $, drawer, toggles } = setup();
    drawer.open('a');
    expect($('a').open).toBe(true);
    expect($('host').hidden).toBe(false);
    drawer.open('b');
    expect($('a').open).toBe(false);
    expect($('b').open).toBe(true);
    expect($('aBtn').getAttribute('aria-selected')).toBe('false');
    drawer.open('c');
    expect($('b').open).toBe(false);
    expect($('c').hidden).toBe(false);
    drawer.open('a');
    expect($('c').hidden).toBe(true);
    expect(drawer.current()).toBe('a');
    expect($('b').open).toBe(false);
  });

  test('toggle fires on the details panel, closing first and opening second', async () => {
    const { drawer, toggles } = setup();
    drawer.open('a');
    await tick();
    drawer.open('b');
    await tick();
    expect(toggles).toEqual(['a:open', 'a:closed', 'b:open']);
  });

  test('closing the drawer closes the open details so close effects run', async () => {
    const { $, drawer, toggles } = setup();
    drawer.open('b');
    await tick();
    drawer.close();
    await tick();
    expect($('b').open).toBe(false);
    expect($('host').hidden).toBe(true);
    expect(toggles).toEqual(['b:open', 'b:closed']);
    expect(drawer.current()).toBe(null);
  });

  test('Escape closes the drawer when focus is inside it and returns focus to the opener', () => {
    const { $, drawer } = setup();
    drawer.open('a', { focus: true });
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    $('ain').dispatchEvent(ev);
    expect(drawer.current()).toBe(null);
    expect(ev.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe($('opener'));
  });

  test('a panel moved out of the drawer by the page does not drive the drawer', async () => {
    const { $, drawer } = setup();
    drawer.open('a');
    document.body.appendChild($('b'));
    $('b').open = true;
    await tick();
    expect(drawer.current()).toBe('a');
  });

  test('Escape pressed outside the drawer leaves it open', () => {
    const { $, drawer } = setup();
    drawer.open('a');
    key($('other'), 'Escape');
    expect(drawer.current()).toBe('a');
  });

  test('Escape belongs to an open modal overlay: the drawer stays open and the event keeps travelling', () => {
    const { $, drawer } = setup();
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    const seen = jest.fn();
    document.addEventListener('keydown', seen);
    drawer.open('a');
    key($('ain'), 'Escape');
    expect(drawer.current()).toBe('a');
    expect(seen).toHaveBeenCalled();
    modal.hidden = true;   // a closed overlay no longer owns Escape
    key($('ain'), 'Escape');
    document.removeEventListener('keydown', seen);
    expect(drawer.current()).toBe(null);
  });

  test('Escape belongs to a showing popover that marks itself data-owns-escape', () => {
    const { $, drawer } = setup();
    const pop = document.createElement('div');
    pop.setAttribute('data-owns-escape', 'true');
    document.body.appendChild(pop);
    drawer.open('a');
    key($('ain'), 'Escape');
    expect(drawer.current()).toBe('a');
    pop.hidden = true;
    key($('ain'), 'Escape');
    expect(drawer.current()).toBe(null);
  });

  test('Escape does not reach listeners above the drawer', () => {
    const { $, drawer } = setup();
    const seen = jest.fn();
    document.addEventListener('keydown', seen);
    drawer.open('a');
    key($('ain'), 'Escape');
    document.removeEventListener('keydown', seen);
    expect(seen).not.toHaveBeenCalled();
  });

  test('the close button closes the drawer and returns focus to the opener', () => {
    const { $, drawer } = setup();
    drawer.open('b');
    $('host').querySelector('.drawer-close').click();
    expect(drawer.current()).toBe(null);
    expect(document.activeElement).toBe($('opener'));
  });

  test('the opener toggles the drawer and reopens the last tab', () => {
    const { $, drawer } = setup();
    $('opener').click();
    expect(drawer.current()).toBe('a');
    expect($('opener').getAttribute('aria-expanded')).toBe('true');
    drawer.open('b');
    $('opener').click();
    expect(drawer.current()).toBe(null);
    $('opener').click();
    expect(drawer.current()).toBe('b');
  });

  test('arrow keys, Home and End move between tabs and open them', () => {
    const { $, drawer } = setup();
    drawer.open('a', { focus: true });
    key($('aBtn'), 'ArrowRight');
    expect(drawer.current()).toBe('b');
    expect(document.activeElement.textContent).toBe('B');
    key(document.activeElement, 'End');
    expect(drawer.current()).toBe('c');
    key(document.activeElement, 'ArrowRight');
    expect(drawer.current()).toBe('a');
    key(document.activeElement, 'ArrowLeft');
    expect(drawer.current()).toBe('c');
    key(document.activeElement, 'Home');
    expect(drawer.current()).toBe('a');
    expect($('aBtn').tabIndex).toBe(0);
  });

  test('the open tab is saved and restore opens it', () => {
    const { $, drawer } = setup();
    drawer.open('b');
    expect(localStorage.getItem('k:tab')).toBe('b');
    drawer.close();
    expect(localStorage.getItem('k:tab')).toBe('');
    drawer.open('c');
    document.body.innerHTML = document.body.innerHTML.replace('id="host"', 'id="host2"');
    const again = createDrawer({
      host: document.getElementById('host2'), storageKey: 'k:tab',
      tabs: [{ id: 'a', label: 'A', panel: document.getElementById('a') }, { id: 'c', label: 'C', panel: document.getElementById('c') }],
      restore: false,
    });
    expect(again.current()).toBe(null);
    again.restore();
    expect(again.current()).toBe('c');
    expect($('host')).toBe(null);
  });

  test('a stored tab is restored on creation by default, an unknown one is ignored', () => {
    document.body.innerHTML = '<aside id="h"></aside><details id="x"></details>';
    localStorage.setItem('k:tab', 'x');
    expect(createDrawer({ host: document.getElementById('h'), storageKey: 'k:tab', tabs: [{ id: 'x', label: 'X', panel: document.getElementById('x') }] }).current()).toBe('x');
    document.body.innerHTML = '<aside id="h"></aside><details id="x"></details>';
    localStorage.setItem('k:tab', 'gone');
    expect(createDrawer({ host: document.getElementById('h'), storageKey: 'k:tab', tabs: [{ id: 'x', label: 'X', panel: document.getElementById('x') }] }).current()).toBe(null);
  });

  test('a details panel opened or closed by other code moves the drawer with it', async () => {
    const { $, drawer } = setup();
    drawer.open('a');
    $('b').open = true;
    await tick();
    expect(drawer.current()).toBe('b');
    expect($('a').open).toBe(false);
    expect($('host').hidden).toBe(false);
    $('b').open = false;
    await tick();
    expect(drawer.current()).toBe(null);
    expect($('host').hidden).toBe(true);
    expect(localStorage.getItem('k:tab')).toBe('');
  });

  test('dragging the left edge widens the drawer within limits and saves the width on release', () => {
    const { $ } = setup({ minWidth: 200, maxWidth: 500, defaultWidth: 300 });
    const handle = $('host').querySelector('.drawer-resize');
    expect($('host').style.width).toBe('300px');
    mouse(handle, 'pointerdown', 600);
    mouse(handle, 'pointermove', 500);
    expect($('host').style.width).toBe('400px');
    mouse(handle, 'pointermove', 100);
    expect($('host').style.width).toBe('500px');
    mouse(handle, 'pointermove', 900);
    expect($('host').style.width).toBe('200px');
    expect(localStorage.getItem('k:width')).toBe(null);
    mouse(handle, 'pointerup', 900);
    expect(localStorage.getItem('k:width')).toBe('200');
  });

  test('a saved width is applied and clamped', () => {
    localStorage.setItem('k:width', '9999');
    document.body.innerHTML = '<aside id="h"></aside><div id="p"></div>';
    createDrawer({ host: document.getElementById('h'), widthKey: 'k:width', maxWidth: 640, tabs: [{ id: 'p', label: 'P', panel: document.getElementById('p') }] });
    expect(document.getElementById('h').style.width).toBe('640px');
  });

  test('arrow keys skip a tab that is not offered', () => {
    const { $, drawer, tabs } = setup();
    tabs()[1].hidden = true;
    drawer.open('a', { focus: true });
    key($('aBtn'), 'ArrowRight');
    expect(drawer.current()).toBe('c');
    key(document.activeElement, 'ArrowLeft');
    expect(drawer.current()).toBe('a');
  });

  describe('as a bottom sheet', () => {
    function sheet() {
      window.matchMedia = (q) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} });
      Object.defineProperty(window, 'innerHeight', { value: 1000, configurable: true });
      const made = setup({ sheetQuery: '(max-width: 700px)' });
      const handle = made.$('host').querySelector('.drawer-resize');
      handle.setPointerCapture = () => {};
      handle.getBoundingClientRect = () => ({ width: 100, height: 22 });
      made.$('host').getBoundingClientRect = () => ({ width: 390, height: parseFloat(made.$('host').style.getPropertyValue('--sheet-h')) || 300 });
      made.drawer.open('a');
      return { ...made, handle, host: made.$('host') };
    }
    const pdrag = (el, type, y) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clientY: y, clientX: 0, pointerId: 1 }));

    test('the handle is horizontal and dragging up sets the height, capped at 70% of the window', () => {
      const { handle, host } = sheet();
      expect(handle.getAttribute('aria-orientation')).toBe('horizontal');
      pdrag(handle, 'pointerdown', 600);
      pdrag(handle, 'pointermove', 500);
      expect(host.style.getPropertyValue('--sheet-h')).toBe('400px');
      pdrag(handle, 'pointermove', 0);
      expect(host.style.getPropertyValue('--sheet-h')).toBe('700px');
      pdrag(handle, 'pointerup', 0);
      expect(host.hidden).toBe(false);
    });

    test('dragging the handle far down closes the sheet', () => {
      const { handle, host, drawer } = sheet();
      pdrag(handle, 'pointerdown', 600);
      pdrag(handle, 'pointermove', 900);
      pdrag(handle, 'pointerup', 900);
      expect(drawer.current()).toBe(null);
      expect(host.hidden).toBe(true);
      expect(host.style.getPropertyValue('--sheet-h')).toBe('');
    });

    test('the handle resizes with the arrow keys', () => {
      const { handle, host } = sheet();
      key(handle, 'ArrowUp');
      expect(host.style.getPropertyValue('--sheet-h')).toBe('324px');
      key(handle, 'ArrowDown');
      expect(host.style.getPropertyValue('--sheet-h')).toBe('300px');
    });
  });
});
