// @vitest-environment jsdom
/* The walk through Sessions (tour.ts, session/new.ts): each beat lit and spoken, hurried by a press or going on by itself, the composer's
   example shown and cleared, how careful kept untouched, then the hand-off; nothing of it is left after. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { boardFirstRunBots } from '../../lab/board-fixtures';
import { mountNew, tour } from '../session/new';
import type { LaunchView } from '../session/s0';
import { BEATS, beatMs } from './tour';
import { TYPE_MS } from './try-live';
/** a beat's whole time: its line written in, then its stand */
const whole = (i: number): number => (BEATS[i]?.line.length ?? 0) * TYPE_MS + 100 + beatMs(BEATS[i] as never);
import { ledger, startParts } from './ledger';
import { TRY_DRAFT } from './try-it';

const V: LaunchView = { folder: null, model: 'claude-opus', effort: 'Default', effortTicks: 3, careful: 'auto_edits', fellBack: false, waiting: [] };
let root: HTMLElement;
const h = (): string => root.querySelector('.ss-new__h')?.textContent ?? '';
const lit = (): string | null => document.getElementById('hx-app')?.getAttribute('data-tour-lit') ?? null;
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear();
  document.body.innerHTML = '<div id="hx-app"></div>';
  const base = boardFirstRunBots(false)(createMockProvider());
  setProvider({ ...base, sessionControls: { ...base.sessionControls, setCareful: () => Promise.resolve(null) } } as typeof base);
  startParts(false); tour.beat = 0; tour.done = false;
  root = document.createElement('section'); document.getElementById('hx-app')?.append(root);
  const screen = mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(V); } });
  screen.show(V);
});
afterEach(() => { vi.useRealTimers(); });

describe('scene: the mark walks the person through Sessions', () => {
  it('plays by itself: each beat lit and spoken, the example written and cleared, how careful kept, then the hand-off, nothing left', async () => {
    expect(h()).toBe(BEATS[0]?.title); expect(lit()).toBe('canvas');
    await vi.advanceTimersByTimeAsync((BEATS[0]?.line.length ?? 0) * TYPE_MS + 50);
    expect(root.querySelector('.ss-new__say')?.textContent, 'written in as speech').toBe(BEATS[0]?.line);
    await vi.advanceTimersByTimeAsync(beatMs(BEATS[0] as never) + 50);
    expect(h()).toBe('Your sessions'); expect(lit()).toBe('list');
    expect(root.querySelector('.ss-new__canvas')?.getAttribute('data-tour')).toBe('list');
    await vi.advanceTimersByTimeAsync(whole(1));
    expect(h()).toBe('Say what should change'); expect(lit()).toBe('composer');
    await vi.advanceTimersByTimeAsync(800 + TRY_DRAFT.length * TYPE_MS + 1500);
    expect(root.querySelector('.hx-tour__try .k7-composer__text')?.textContent?.trim(), 'Try it\'s example, on its own composer').toBe(TRY_DRAFT);
    expect(root.querySelector('.ss-new__composer [data-kit~="Composer"]:not(.hx-tour__try *)')?.closest('[hidden]'), 'the session\'s own composer stands aside').toBeTruthy();
    for (let i = 0; i < 40 && h() === 'Say what should change'; i++) await vi.advanceTimersByTimeAsync(500);
    expect(root.querySelector('.hx-tour__try'), 'gone with the beat').toBeNull();
    expect(root.querySelector('.ss-new__composer [hidden]'), 'the session\'s composer back').toBeNull();
    expect(h()).toBe('Each session’s settings');
    expect(root.querySelector('.ss-new__launch')?.textContent).toContain('An example project');
    await vi.advanceTimersByTimeAsync(whole(3));
    expect(h()).toBe('How careful should sessions be?'); expect(lit()).toBeNull();
    await vi.advanceTimersByTimeAsync(6500);
    expect(h(), 'untouched: the recommended level kept, on to the hand-off').toBe('One more thing: your bots');
    expect(['ready', 'done'], 'the Sessions part is through').toContain(ledger().sessions);
    expect(root.querySelector('[data-tour], .hx-tour__progress + .k7-progress')).toBeNull();
  });
  it('a press or Enter hurries a beat; touching how careful waits for Use', async () => {
    root.querySelector<HTMLElement>('.ss-new__slot')?.click();
    expect(h()).toBe('Your sessions');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(h()).toBe('Say what should change');
    root.querySelector<HTMLElement>('.ss-new__slot')?.click(); root.querySelector<HTMLElement>('.ss-new__slot')?.click();
    expect(h()).toBe('How careful should sessions be?');
    root.querySelector<HTMLElement>('[data-first-careful="full"]')?.click();
    await vi.advanceTimersByTimeAsync(10000);
    expect(h(), 'touched: it waits').toBe('How careful should sessions be?');
    root.querySelector<HTMLElement>('[data-first="careful"]')?.click();
    expect(h()).toBe('One more thing: your bots');
  });
});
