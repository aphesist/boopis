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
import { ledger, startParts, writeLedger } from './ledger';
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

/** how careful, reached by pressing through the walk; its countdown line, the row lit and the button */
const toCareful = (): void => { for (let i = 0; i < BEATS.length; i++) root.querySelector<HTMLElement>('.ss-new__slot')?.click(); };
const count = (): HTMLElement | null => root.querySelector<HTMLElement>('.ss-new__auto:not([data-paused]) [data-first-count]');
const move = (t: Element | null, x: number, y: number): void => { (t ?? document.body).dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y })); };
const named = (): string[] => [root.querySelector('[data-first-careful][aria-checked="true"] .k7-orow__label, [data-first-careful][aria-checked="true"]')?.textContent ?? '', root.querySelector('[data-first="careful"]')?.textContent ?? '', count()?.textContent ?? ''];
describe('how careful goes on only while nobody is at it (CI upgrade pass: a pointer resting mid-window held it for good)', () => {
  it('a pointer resting where the card is drawn does not pause it; the line, the lit row and the button name one level', async () => {
    move(root.querySelector('.ss-new__slot'), 400, 300);   /* the pointer stood here before the card came */
    toCareful();
    move(root.querySelector('[data-first-careful]'), 400, 300);   /* the engine's check of a pointer that did not move */
    const [row, button, line] = named();
    expect(row).toContain('Auto-accept edits'); expect(button).toBe('Use Auto-accept edits'); expect(line).toContain('Going on with Auto-accept edits in 6 s');
    await vi.advanceTimersByTimeAsync(6500);
    expect(h()).toBe('One more thing: your bots');
  });
  it('a move over the card pauses it with no number shown; quiet for a while, the count starts again from its full length', async () => {
    toCareful();
    await vi.advanceTimersByTimeAsync(2100);
    const row = root.querySelector('[data-first-careful="full"]');
    move(row, 10, 10); move(row, 14, 12);
    expect(count(), 'paused: no count shown').toBeNull();
    for (let i = 0; i < 2; i++) { await vi.advanceTimersByTimeAsync(1000); expect(count()).toBeNull(); expect(h()).toBe('How careful should sessions be?'); }
    await vi.advanceTimersByTimeAsync(2000);
    expect(count()?.textContent, 'quiet: back from the full length').toContain('in 6 s');
    await vi.advanceTimersByTimeAsync(6500);
    expect(h()).toBe('One more thing: your bots');
  });
  it('a pick shows the picked level everywhere at once and waits for Use', () => {
    toCareful();
    root.querySelector<HTMLElement>('[data-first-careful="supervised"]')?.click();
    const [row, button] = named();
    expect(row).toContain('Supervised'); expect(button).toBe('Use Supervised');
    expect(root.querySelector('[data-first-count]'), 'no count once picked').toBeNull();
  });
});

/** quit at the composer's beat and launched again: the modules as a relaunch finds them */
async function relaunch(): Promise<void> {
  root.querySelector<HTMLElement>('.ss-new__slot')?.click(); root.querySelector<HTMLElement>('.ss-new__slot')?.click();
  expect(h()).toBe('Say what should change');
  await launch();
  expect(h()).toBe('Pick up where we left off?');
  expect(root.textContent).toContain('Next: the rest of the walk through Sessions, then how careful sessions should be, then your bots.');
}
async function launch(): Promise<void> {
  vi.resetModules();
  const d = await import('../../data'), m = await import('../../data/mock-provider'), f = await import('../../lab/board-fixtures'), n = await import('../session/new');
  const base = f.boardFirstRunBots(false)(m.createMockProvider());
  d.setProvider({ ...base, sessionControls: { ...base.sessionControls, setCareful: () => Promise.resolve(null) } } as typeof base);
  document.body.innerHTML = '<div id="hx-app"></div>'; root = document.createElement('section'); document.getElementById('hx-app')?.append(root);
  const screen = n.mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(V); } });
  screen.show(V);
}
describe('a relaunch in the middle of the first run', () => {
  it('Pick up goes on at the beat the walk stopped at, as "Next:" says', async () => {
    await relaunch();
    root.querySelector<HTMLElement>('[data-first="pickup"]')?.click();
    expect(h()).toBe('Say what should change');
    root.querySelector<HTMLElement>('.ss-new__slot')?.click(); root.querySelector<HTMLElement>('.ss-new__slot')?.click();
    expect(h()).toBe('How careful should sessions be?');
  });
  it('Start again plays the walk from its start', async () => {
    await relaunch();
    root.querySelector<HTMLElement>('[data-first="again"]')?.click();
    expect(h()).toBe(BEATS[0]?.title);
  });
  it('put off, then started from Settings in a later launch: it plays from its start and does not ask whether to pick it up', async () => {
    writeLedger({ sessions: 'skipped' });
    await launch();
    expect(h()).toBe('Add a folder to start');
    (await import('./again')).runSessionsAgain('settings');
    expect(h()).toBe(BEATS[0]?.title);
  });
  it('Finish later leaves the app plain and unlocked, and the next launch asks nothing: Settings, Getting started has it', async () => {
    await relaunch();
    root.querySelector<HTMLElement>('[data-first="finish"]')?.click();
    expect(root.querySelector('[data-first], [data-tour]')).toBeNull();
    expect(document.getElementById('hx-app')?.hasAttribute('data-first-run')).toBe(false);
    expect((await import('./ledger')).ledger().sessions).toBe('skipped');
  });
});
