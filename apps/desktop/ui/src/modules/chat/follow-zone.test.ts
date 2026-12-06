// @vitest-environment jsdom
/* revealClear: an element under what floats over a conversation's foot comes up clear of it; one above the view comes down (L-chat-7) */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { revealClear } from './follow-zone';

const box = (sc: HTMLElement, el: HTMLElement, at: DOMRect): void => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return this === sc ? new DOMRect(0, 0, 640, 800) : this === el ? at : new DOMRect(); });
};
const setup = (): [HTMLElement, HTMLElement] => {
  const sc = document.createElement('div'), el = document.createElement('div');
  sc.style.paddingBottom = '160px';   /* the room the thread keeps for the composer and the dock */
  sc.append(el); document.body.append(sc); sc.scrollTop = 100;
  return [sc, el];
};
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('revealClear', () => {
  it('scrolls an element whose foot is under the composer\'s room up until it clears it', () => {
    const [sc, el] = setup(); box(sc, el, new DOMRect(0, 560, 640, 160));
    revealClear(sc, el);
    expect(sc.scrollTop).toBe(180);
  });
  it('scrolls an element above the view down to its top', () => {
    const [sc, el] = setup(); box(sc, el, new DOMRect(0, -40, 640, 100));
    revealClear(sc, el);
    expect(sc.scrollTop).toBe(60);
  });
  it('a tall element whose top is above the view comes down only until its foot reaches the room: the foot wins', () => {
    const [sc, el] = setup(); box(sc, el, new DOMRect(0, -100, 640, 700));
    revealClear(sc, el);
    expect(sc.scrollTop).toBe(60);
  });
  it('a tall element under the room goes up until its foot clears it, though its top leaves the view', () => {
    const [sc, el] = setup(); box(sc, el, new DOMRect(0, -100, 640, 800));
    revealClear(sc, el);
    expect(sc.scrollTop).toBe(160);
  });
  it('clears the bottom edge band too, where it is deeper than the room\'s gap', () => {
    const [sc, el] = setup(); sc.style.setProperty('--scroll-edge', '28px'); sc.style.setProperty('--sp-5', '24px'); box(sc, el, new DOMRect(0, 560, 640, 160));
    revealClear(sc, el);
    expect(sc.scrollTop).toBe(184);
  });
  it('leaves an element already clear where it is', () => {
    const [sc, el] = setup(); box(sc, el, new DOMRect(0, 200, 640, 100));
    revealClear(sc, el);
    expect(sc.scrollTop).toBe(100);
  });
});
