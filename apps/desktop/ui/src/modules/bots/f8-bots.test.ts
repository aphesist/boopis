// @vitest-environment jsdom
/* The Bots tab's answers to F8 (bots/index.ts): its stops from the store, the boopis bot first as the sidebar shows it; a stop opens through
   the bus; its parts are the open bot's holds, then its form cards; its row is the bot's list row. */
import { describe, expect, it } from 'vitest';
import { on, resetBus } from '../../core/bus';
import { needsOf } from '../../core/registry';
import { BOOPIS_ID, setProvider } from '../../data';
import type { DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { S } from './model';
import './index';

describe('F8 over the Bots tab', () => {
  it('puts the boopis bot first when it needs you, then the rest in the store\'s order', () => {
    const base = createMockProvider({ simulate: false });
    const snap = base.bots.snapshot();
    const first = snap.bots.find((b) => b.attention);
    expect(first).toBeTruthy();
    /* the boopis bot, needing you, listed after the others in the store */
    const bots = [...snap.bots, { ...(first as NonNullable<typeof first>), id: BOOPIS_ID, name: 'boopis', attention: 'question' }];
    setProvider({ ...base, bots: { ...base.bots, snapshot: () => ({ ...snap, bots }) } } as DataProvider);
    const want = bots.filter((b) => b.attention && b.id !== BOOPIS_ID).map((b) => b.id);
    expect(want.length).toBeGreaterThan(0);
    expect(needsOf('bots')?.ids()).toEqual([BOOPIS_ID, ...want]);
  });
  it('opens a stop through the bus, and points at its holds, then cards, and its row', () => {
    const got: string[] = [];
    on('hx:bot-select', (d) => { got.push(d.id + ':' + String(d.from)); });
    needsOf('bots')?.open('nina');
    expect(got).toEqual(['nina:attention']);
    resetBus();
    document.body.innerHTML = '<div id="hx-list-bots"><div class="k7-lrow" data-value="nina"></div></div><div id="hx-view-bots">'
      + '<hx-card><button data-hx-attention>card</button></hx-card><div data-kit="AskCard" data-state="needs"><button data-hold>hold</button></div>'
      + '<div data-kit="AskCard" data-state="done"><button data-hold>old</button></div></div>';
    const src = needsOf('bots');
    expect(src?.parts('nina')).toEqual([]);   /* not drawn: another bot's chat, or none */
    Object.assign(S, { view: 'bot', sel: 'nina' });
    expect(src?.parts('nina').map((b) => b.textContent)).toEqual(['hold', 'card']);
    expect(src?.row('nina')?.getAttribute('data-value')).toBe('nina');
  });
});
