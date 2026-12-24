// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { $, attrs, fire, keyedParts, tokenMs, waitingParts } from './dom';

const view = (html: string): HTMLElement => { const v = document.createElement('div'); v.innerHTML = html; document.body.replaceChildren(v); return v; };
const names = (v: HTMLElement, blanks = true): string[] => waitingParts(v, blanks).map((e) => e.id);

describe('waitingParts', () => {
  it('a plan card\'s hold, which is also its attention target, is one stop, after the blank, as a card', () => {
    const v = view('<hx-card><button id="plan" data-hold data-hx-attention>Hold to approve plan</button></hx-card>'
      + '<div data-kit="AskCard" data-blank data-state="needs"><button id="blank">yes</button><button>no</button></div>');
    expect(names(v)).toEqual(['blank', 'plan']);
  });
  it('holds first: an AskCard waiting, a tool row; not one already answered', () => {
    const v = view('<hx-card><input id="card" data-hx-attention></hx-card><div class="row"><button id="row" data-hold></button></div>'
      + '<div data-kit="AskCard" data-state="needs"><button id="ask" data-hold></button></div><div data-kit="AskCard" data-state="done"><button id="old" data-hold></button></div>');
    expect(names(v)).toEqual(['row', 'ask', 'card']);
  });
  it('leaves out ghost copies and disabled controls, keeps an aria-disabled hold', () => {
    const v = view('<hx-card><div class="cd-ghost"><input id="ghost" data-hx-attention></div><input id="live" data-hx-attention></hx-card>'
      + '<div data-kit="AskCard" data-state="needs"><button id="off" data-hold disabled></button><button id="why" data-hold aria-disabled="true"></button></div>');
    expect(names(v)).toEqual(['why', 'live']);
  });
});

describe('the keys of a view\'s waiting parts, which F8 keeps its place by', () => {
  it('a dev build fails loudly on a part with no key of its own, or two parts with one key', () => {
    const v = view('<div data-wait-key="a"><button id="a"></button></div><div data-wait-key="b"><button id="b"></button><button id="b2"></button></div><button id="bare"></button>');
    const [a, b, b2, bare] = ['a', 'b', 'b2', 'bare'].map((id) => v.querySelector('#' + id) as HTMLElement) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    expect(keyedParts([a, b])).toEqual([a, b]);
    expect(() => keyedParts([b, b2])).toThrow(/twice/);
    expect(() => keyedParts([a, bare])).toThrow(/no key/);
  });
});

describe('the small helpers every module shares', () => {
  it('$ fails on an element the markup promised and does not have', () => {
    const v = view('<p id="there"></p>');
    expect($('#there', v).id).toBe('there');
    expect(() => $('#gone', v)).toThrow('#gone');
  });
  it('attrs leaves out null, undefined and false, writes true bare, and escapes the rest', () => {
    expect(attrs({ a: null, b: undefined, c: false, d: true, e: 0, f: '"<' })).toBe(' d e="0" f="&quot;&lt;"');
  });
  it('fire bubbles, and says false only when a listener prevented an event that can be', () => {
    const v = view('<p id="p"></p>'), p = v.querySelector('p') as HTMLElement;
    v.addEventListener('ask', (e) => { e.preventDefault(); });
    expect(fire(p, 'ask', 1, true)).toBe(false);
    expect(fire(p, 'ask', 1)).toBe(true);
  });
  it('a duration token is read in ms whichever unit it is written in, and falls back when there is none', () => {
    const root = document.documentElement;
    root.style.setProperty('--a', '180ms'); root.style.setProperty('--b', '.5s');
    expect([tokenMs('--a', 1), tokenMs('--b', 1), tokenMs('--none', 7)]).toEqual([180, 500, 7]);
    root.removeAttribute('style');
  });
});
