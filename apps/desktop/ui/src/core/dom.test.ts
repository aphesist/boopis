// @vitest-environment jsdom
/* `waitingParts` (F8's parts of one view): holds outside form cards, then open blanks, then form cards; a card's own hold counts once,
   as a card; ghost copies and disabled controls are no stop, an aria-disabled hold is (its reason can be read). */
import { describe, expect, it } from 'vitest';
import { waitingParts } from './dom';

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
