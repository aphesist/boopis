// @vitest-environment jsdom
/* The Bots tab's answers to F8 (bots/index.ts): its stops from the store, the boopis bot first as the sidebar shows it; a stop opens through
   the bus; its parts are the open bot's holds, then its form cards; its row is the bot's list row. */
import { describe, expect, it, vi } from 'vitest';
import { on, resetBus } from '../../core/bus';
import { needsOf, registered } from '../../core/registry';
import { setState } from '../../core/state';
import { BOOPIS_ID, setProvider } from '../../data';
import type { ApprovalMessage, BotsEvent, DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { S } from './model';
import '../cards';
import { nextAttention } from '../shell/regions';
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
      + '<hx-card data-wait-key="c"><button data-hx-attention>card</button></hx-card><div data-kit="AskCard" data-state="needs" data-wait-key="a"><button data-hold>hold</button></div>'
      + '<div data-kit="AskCard" data-state="done"><button data-hold>old</button></div></div>';
    const src = needsOf('bots');
    expect(src?.parts('nina')).toEqual([]);   /* not drawn: another bot's chat, or none */
    Object.assign(S, { view: 'bot', sel: 'nina' });
    expect(src?.parts('nina').map((b) => b.textContent)).toEqual(['hold', 'card']);
    expect(src?.row('nina')?.getAttribute('data-value')).toBe('nina');
  });
});

describe('F8 over a bot whose thread is drawn again', () => {
  it('a second approval arriving redraws the whole thread: F8 goes on to it, not back to the first, nor to the next bot', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    Element.prototype.scrollIntoView = (): void => undefined;
    const base = createMockProvider({ simulate: false });
    let tell: ((e: BotsEvent) => void) | null = null;
    setProvider({ ...base, bots: { ...base.bots, subscribe: (fn: (e: BotsEvent) => void) => { tell = fn; return base.bots.subscribe(fn); } } } as DataProvider);
    Object.assign(S, { bots: [], view: 'bot', sel: null });
    document.body.innerHTML = '<div id="hx-list-bots"></div><div id="hx-view-bots"></div><div id="hx-sr"></div>';
    registered('bots-list')?.mount(document.getElementById('hx-list-bots') as HTMLElement);
    registered('bots')?.mount(document.getElementById('hx-view-bots') as HTMLElement);
    setState({ tab: 'bots' });
    const at = (): string => { const a = document.activeElement as HTMLElement; return String(S.sel) + ':' + (a.closest<HTMLElement>('[data-wait-key]')?.dataset['waitKey'] ?? a.tagName); };
    const f8 = (): string => { nextAttention(1); vi.advanceTimersByTime(300); return at(); };
    const first = f8();
    expect(first.startsWith('nina:ask:')).toBe(true);
    const thread = [...(S.threads['nina'] ?? [])];
    const ask = thread.find((m) => m.kind === 'approval') as ApprovalMessage;
    (tell as unknown as (e: BotsEvent) => void)({ type: 'thread', botId: 'nina', messages: [...thread, { ...ask, id: 'ap-second', data: { ...ask.data, title: 'Deploy again' } }] });
    expect(f8()).toBe('nina:ask:ap-second');
    vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
});
