// @vitest-environment jsdom
/* The first run as one sequence (board O01): every exit of the last setup page goes on to the Sessions part; the bot's chat is empty before
   the hand-off, which opens Bots by itself; Later and an early Bots start from the morph (O-X04); a finished first run never plays again. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../core/bus';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { boardFirstRunBots } from '../../lab/board-fixtures';
import { AT_MODELS, DONE, FOUND, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../lab/onboarding-fixtures';
import type { WindowControls } from '../../host/window-controls';
import { firstRunStep, handoffClock, mountNew, tour } from '../session/new';
import type { LaunchView } from '../session/s0';
import { botsPartShown, mountBotsPart, startBotsPart } from './bots';
import { ledger, meetBoopis, metBoopis, setupMark, startParts, writeLedger } from './ledger';
import { runFirstRun } from './setup';
import { TRY_DRAFT } from './try-it';
import { PAUSE_MS, START_MS, TYPE_MS } from './try-live';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await tick(100); };
const controls = { attach: () => () => undefined } as unknown as WindowControls;
const press = (sel: string): void => { document.querySelector<HTMLElement>(sel)?.click(); };
const V: LaunchView = { folder: 'boopis', model: 'claude-opus', effort: 'Default', effortTicks: 3, careful: 'auto_edits', fellBack: false, waiting: [] };
/* the recording typed in and read, then one mark answered: the question of keeping it on follows (try-it.ts) */
const readAndAnswer = async (): Promise<void> => {
  await tick(START_MS + PAUSE_MS + TYPE_MS * (TRY_DRAFT.length + 2) + 1200);   /* the draft is written in first (try-live.ts) */
  document.querySelectorAll<HTMLElement>('[data-fr-try] .k7-composer__text [data-kit~="Mark"]')[1]?.click(); await tick(50);
  document.querySelector<HTMLElement>('.k7-menu[data-floating] [data-value="pr"]')?.click(); await flush();
};
const withBots = (): void => { setProvider(boardFirstRunBots(false)(createMockProvider())); };
beforeEach(() => { tour.beat = 0; tour.done = true; });   /* the walk through Sessions is tested on its own (tour.test.ts) */
beforeEach(() => { document.body.replaceChildren(); localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); handoffClock.due = false; handoffClock.hold = false; vi.useRealTimers(); });

describe('scene: leaving the last setup page goes on to the Sessions part', { timeout: 20000 }, () => {
  /* Try it's exits: Skip the example (the recording's page), Keep it on and Turn it off (the question after the reading); Skip setup stays a true skip */
  for (const [exit, ask] of [['skip-try', false], ['keep', true], ['off', true]] as const) {
    it(`"${exit}" lands on how careful in first-run mode (no folder step), the boopis bot not yet met`, async () => {
      void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, later: new Set(['drafts']) });
      await flush();
      press('[data-setup="start"]'); await flush();
      press('[data-setup="use"]'); await flush();
      if (ask) { await readAndAnswer(); }
      expect(document.querySelector('[data-setup="' + exit + '"]'), exit + ' is on the page').toBeTruthy();
      press('[data-setup="' + exit + '"]'); await flush();
      expect(setupMark(), 'setup is through').toBe('none');
      expect(ledger(), 'skipping the example never skips the onboarding').toEqual({ sessions: 'careful', bots: 'todo' });
      expect(metBoopis()).toBe(false);
      withBots();
      expect(firstRunStep({ folder: null, model: 'claude-opus' }, { count: 3 })).toEqual({ step: 'careful' });
    });
  }
});

describe('story: the setup pages\' speaker', { timeout: 20000 }, () => {
  it('listens on Try it (O-P04a) and is at rest at the question of keeping it on (O-P04c)', async () => {
    void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, later: new Set(['drafts']) });
    await flush();
    const speaker = (): Element | null => document.querySelector('.k7-setup:not(.k7-setup--out) [data-kit-part~="SetupMark"] boopis-logo');
    press('[data-setup="start"]'); await flush();
    press('[data-setup="use"]'); await flush();
    expect(speaker()?.getAttribute('state')).toBe('listening');
    await readAndAnswer();
    expect(speaker()?.hasAttribute('state')).toBe(false);
  });
});

describe('scene: the boopis bot\'s chat before the hand-off', () => {
  const mount = async (): Promise<HTMLElement> => {
    const box = document.createElement('div'); document.body.replaceChildren(box);
    mountBotsPart(box, { draft: () => undefined, redraw: () => undefined });
    await tick(30);
    return box;
  };
  it('holds no message: opened before the hand-off, it shows the oo mark at its head (O-X04), never a greeting nobody watched arrive', async () => {
    withBots(); startParts(false); tour.done = true;
    expect(botsPartShown({ id: 'boopis' })).toBe(true);
    const box = await mount();
    expect(box.querySelectorAll('[data-kit~="Bubble"]').length).toBe(0);
    expect(box.querySelector('[data-ob="greet"]')).toBeNull();
    expect(box.querySelector('.hx-ob__head .k7-logomark')).toBeTruthy();
    expect(box.querySelector('.hx-ob__what')?.textContent).toBe('Back for your bots? One moment.');
  });
  it('once met, the chat starts with the greeting and its card', async () => {
    withBots(); startParts(false); tour.done = true; meetBoopis();
    const box = await mount();
    expect(box.querySelector('[data-kit~="Bubble"]')?.textContent).toBe('Hi again. Same eyes, now with a body.');
    expect(box.querySelector('[data-ob="greet"]')).toBeTruthy();
  });
  it('the bot met on an earlier launch (the owner\'s profile): the hand-off still comes after Ready', () => {
    withBots(); startParts(false); tour.done = true; writeLedger({ sessions: 'ready' });
    handoffClock.due = true;
    meetBoopis();
    expect(firstRunStep(V, { count: 3 })).toEqual({ step: 'handoff', count: 3 });
    writeLedger({ bots: 'later' });
    expect(firstRunStep(V, { count: 3 }), 'put off on an earlier launch: still').toEqual({ step: 'handoff', count: 3 });
  });
});

describe('scene: the hand-off', () => {
  const canvas = (): { root: HTMLElement; show: () => void } => {
    const root = document.createElement('section'); document.body.append(root);
    let last: LaunchView = V;
    const screen = mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(last); } });
    return { root, show: () => { last = V; screen.show(V); } };
  };
  it('Ready stands a beat, the hand-off counts down with no Later, the mark becomes the bot and Bots opens by itself', async () => {
    vi.useFakeTimers();
    withBots(); startParts(false); tour.done = true; writeLedger({ sessions: 'ready' });
    const seen: string[] = [];
    const offs = [on('hx:onboarding-bots', (d) => { seen.push('bots:' + d.from); startBotsPart(); }), on('hx:bot-select', (d) => { seen.push('select:' + d.id); })];
    try {
      const c = canvas(); c.show();
      expect(c.root.querySelector('.ss-new__h')?.textContent).toBe('You’re set. What’s first?');
      await vi.advanceTimersByTimeAsync(3000);
      expect(c.root.querySelector('.ss-new__h')?.textContent).toBe('One more thing: your bots');
      expect(c.root.querySelector('[data-first="later"]'), 'no way out on the hand-off').toBeNull();
      await vi.advanceTimersByTimeAsync(3000);
      expect(seen).toEqual(['bots:handoff', 'select:boopis']);
      expect(metBoopis()).toBe(true);
      expect(ledger().sessions).toBe('done');
    } finally { for (const f of offs) f(); }
  });
  it('the bot already met: Ready still hands over, with no second birth, and Bots opens on the chat where it stands', async () => {
    vi.useFakeTimers();
    withBots(); startParts(false); tour.done = true; writeLedger({ sessions: 'ready', bots: 'later' }); meetBoopis();
    const seen: string[] = [];
    const offs = [on('hx:onboarding-bots', () => { seen.push('rebirth'); }), on('hx:bot-select', (d) => { seen.push('select:' + d.id); })];
    try {
      const c = canvas(); c.show();
      await vi.advanceTimersByTimeAsync(6500);
      expect(seen).toEqual(['select:boopis']);
      expect(ledger()).toEqual({ sessions: 'done', bots: 'todo' });
    } finally { for (const f of offs) f(); }
  });
  it('a live redraw while Ready stands does not cancel the hand-off', async () => {
    vi.useFakeTimers();
    withBots(); startParts(false); tour.done = true; writeLedger({ sessions: 'ready' });
    const c = canvas(); c.show();
    await vi.advanceTimersByTimeAsync(1500);
    c.show(); c.show();   /* the provider's updates */
    await vi.advanceTimersByTimeAsync(2000);
    expect(c.root.querySelector('.ss-new__h')?.textContent).toBe('One more thing: your bots');
  });
});

describe('scene: how careful takes every row (the owner on WebKitGTK: "can\'t click here")', () => {
  it('with a live-like launch that reads its setting once, each row picked is shown chosen, the button follows, and Use keeps it', () => {
    const base = boardFirstRunBots(false)(createMockProvider()), asked: string[] = [];
    setProvider({ ...base, sessionControls: { ...base.sessionControls, setCareful: (st: string) => { asked.push(st); return Promise.resolve(null); } } } as typeof base);
    startParts(false); tour.done = true;
    const root = document.createElement('section'); document.body.append(root);
    const V0: LaunchView = { ...V, careful: 'supervised', fellBack: true };
    const screen = mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(V0); } });
    screen.show(V0);
    const names: Record<string, string> = { supervised: 'Supervised', auto_edits: 'Auto-accept edits', auto: 'Auto', full: 'Full access' };
    for (const st of ['auto_edits', 'auto', 'full', 'supervised']) {
      root.querySelector<HTMLElement>('[data-first-careful="' + st + '"]')?.click();
      expect(root.querySelector('[data-first-careful][aria-checked="true"]')?.getAttribute('data-first-careful'), st).toBe(st);
      expect(root.querySelector('[data-first="careful"]')?.textContent?.trim()).toBe('Use ' + names[st]);
    }
    root.querySelector<HTMLElement>('[data-first-careful="auto"]')?.click();
    root.querySelector<HTMLElement>('[data-first="careful"]')?.click();
    expect(ledger().sessions).toBe('ready');
    expect(asked.at(-1)).toBe('auto');
  });
});

describe('scene: how careful sets the default, and says where a folder cannot take it', () => {
  const run = async (folder: string | null, why: string | null): Promise<HTMLElement> => {
    const base = boardFirstRunBots(false)(createMockProvider());
    setProvider({ ...base, sessionControls: { ...base.sessionControls, setCareful: () => Promise.resolve(why) } } as typeof base);
    startParts(false); tour.done = true;
    const root = document.createElement('section'); document.body.append(root);
    const V0: LaunchView = { ...V, folder, careful: 'supervised', fellBack: !!why };
    const screen = mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(V0); } });
    screen.show(V0);
    root.querySelector<HTMLElement>('[data-first-careful="auto_edits"]')?.click();
    await tick(0);
    return root;
  };
  it('a profile with a folder (no trusted gate): the pick stays picked and is the default, with no folder chip and no reason line', async () => {
    const root = await run('Documents', 'Needs a trusted gate in this folder.');
    expect(root.querySelector('[data-first-careful][aria-checked="true"]')?.getAttribute('data-first-careful')).toBe('auto_edits');
    expect(root.querySelector('[data-first="careful"]')?.textContent?.trim()).toBe('Use Auto-accept edits');
    expect(root.querySelector('[data-first-why]')).toBeNull();
    expect(root.querySelector('[data-launch="folder"]'), 'no folder in the first run').toBeNull();
    expect(localStorage.getItem('hx.v7.sessionLaunch') ?? '').toContain('auto_edits');
  });
  it('no folder: all four can be picked', async () => {
    const none = await run(null, null);
    for (const st of ['supervised', 'auto', 'full', 'auto_edits']) { none.querySelector<HTMLElement>('[data-first-careful="' + st + '"]')?.click(); expect(none.querySelector('[data-first-careful][aria-checked="true"]')?.getAttribute('data-first-careful')).toBe(st); }
  });
});

describe('scene: the first run asks for no folder (owner, 15 Dec: an onboarding, not a project)', () => {
  it('no folder: how careful, Use, the hand-off and Bots, with no folder step ever drawn; afterwards the ordinary canvas asks for one', async () => {
    vi.useFakeTimers();
    withBots(); startParts(false); tour.done = true;
    const seen: string[] = [], drawn: string[] = [];
    const offs = [on('hx:onboarding-bots', (d) => { seen.push('bots:' + d.from); }), on('hx:bot-select', (d) => { seen.push('select:' + d.id); })];
    try {
      const root = document.createElement('section'); document.body.append(root);
      const V0: LaunchView = { ...V, folder: null };
      const screen = mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(V0); } });
      const note = (): void => { drawn.push(root.querySelector('.ss-new__h')?.textContent ?? ''); expect(root.querySelector('[data-launch="folder"], [data-first="nofolder"]')).toBeNull(); };
      screen.show(V0); note();
      expect(drawn[0]).toBe('How careful should sessions be?');
      root.querySelector<HTMLElement>('[data-first="careful"]')?.click(); note();
      expect(drawn[1], 'the walk was the Sessions part: straight on to the hand-off').toBe('One more thing: your bots');
      await vi.advanceTimersByTimeAsync(3000);
      expect(seen[0]).toBe('bots:handoff');
      writeLedger({ bots: 'done' }); screen.hide(); await vi.advanceTimersByTimeAsync(2500); screen.show(V0);
      expect(root.querySelector('.ss-new__h')?.textContent, 'the ordinary canvas, outside the first run').toBe('Add a folder to start');
    } finally { for (const f of offs) f(); }
  });
});

describe('scene: the level kept is the last one picked, whatever the order', () => {
  it('the row shown, the words on Use, the stored default and the launch are one level, in several orders', async () => {
    const { defaultCareful } = await import('../settings/sessions');
    for (const order of [['supervised', 'auto', 'full', 'auto_edits'], ['full', 'auto_edits', 'supervised', 'auto'], ['auto_edits', 'full', 'auto', 'supervised'], ['auto', 'auto']]) {
      document.body.replaceChildren(); localStorage.clear();
      const base = boardFirstRunBots(false)(createMockProvider()), launched: string[] = [];
      setProvider({ ...base, sessionControls: { ...base.sessionControls, setCareful: (st: string) => { launched.push(st); return Promise.resolve(null); } } } as typeof base);
      startParts(false); tour.done = true;
      const root = document.createElement('section'); document.body.append(root);
      const V0: LaunchView = { ...V, folder: null };
      const screen = mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(V0); } });
      screen.show(V0);
      for (const st of order) root.querySelector<HTMLElement>('[data-first-careful="' + st + '"]')?.click();
      const last = order[order.length - 1] as string;
      expect(root.querySelector('[data-first-careful][aria-checked="true"]')?.getAttribute('data-first-careful'), order.join()).toBe(last);
      root.querySelector<HTMLElement>('[data-first="careful"]')?.click();
      await tick(0);
      expect(defaultCareful(), order.join()).toBe(last);
      expect(launched, 'the launch is set once, to the last pick').toEqual([last]);
    }
  });
});

describe('scene: one and done', () => {
  it('a relaunch mid-way keeps where the person is; a finished first run never plays again', () => {
    withBots(); startParts(false); tour.done = true; writeLedger({ sessions: 'ready' }); meetBoopis();
    expect(ledger()).toEqual({ sessions: 'ready', bots: 'todo' });
    expect(metBoopis(), 'the bot met stays met across launches (the record, not the launch)').toBe(true);
    writeLedger({ sessions: 'done', bots: 'done' });
    expect(firstRunStep(V, { count: 3 })).toBeNull();
    expect(firstRunStep({ folder: null, model: 'claude-opus' }, { count: 3 })).toBeNull();
    expect(botsPartShown({ id: 'boopis' })).toBe(false);
  });
});
