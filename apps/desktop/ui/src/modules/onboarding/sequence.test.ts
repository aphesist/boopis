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
import { firstRunStep, handoffClock, mountNew } from '../session/new';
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
beforeEach(() => { document.body.replaceChildren(); localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); handoffClock.due = false; handoffClock.hold = false; vi.useRealTimers(); });

describe('scene: leaving the last setup page goes on to the Sessions part', { timeout: 20000 }, () => {
  /* Try it's exits: Skip the example (the recording's page), Keep it on and Turn it off (the question after the reading); Skip setup stays a true skip */
  for (const [exit, ask] of [['skip-try', false], ['keep', true], ['off', true]] as const) {
    it(`"${exit}" lands on O-S01 in first-run mode, the boopis bot not yet met`, async () => {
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
      expect(firstRunStep({ folder: null, model: 'claude-opus' }, { count: 3 })).toEqual({ step: 'folder' });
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
    withBots(); startParts(false);
    expect(botsPartShown({ id: 'boopis' })).toBe(true);
    const box = await mount();
    expect(box.querySelectorAll('[data-kit~="Bubble"]').length).toBe(0);
    expect(box.querySelector('[data-ob="greet"]')).toBeNull();
    expect(box.querySelector('.hx-ob__head .k7-logomark')).toBeTruthy();
    expect(box.querySelector('.hx-ob__what')?.textContent).toBe('Back for your bots? One moment.');
  });
  it('once met, the chat starts with the greeting and its card', async () => {
    withBots(); startParts(false); meetBoopis();
    const box = await mount();
    expect(box.querySelector('[data-kit~="Bubble"]')?.textContent).toBe('Hi again. Same eyes, now with a body.');
    expect(box.querySelector('[data-ob="greet"]')).toBeTruthy();
  });
  it('a Bots tab opened first takes the hand-off\'s place: the canvas has no hand-off once the bot is met', () => {
    withBots(); startParts(false); writeLedger({ sessions: 'ready' });
    handoffClock.due = true;
    expect(firstRunStep(V, { count: 3 })).toEqual({ step: 'handoff', count: 3 });
    meetBoopis();
    expect(firstRunStep(V, { count: 3 })).toEqual({ step: 'ready' });
  });
});

describe('scene: the hand-off', () => {
  const canvas = (): { root: HTMLElement; show: () => void } => {
    const root = document.createElement('section'); document.body.append(root);
    let last: LaunchView = V;
    const screen = mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(last); } });
    return { root, show: () => { last = V; screen.show(V); } };
  };
  it('Ready stands, the countdown runs with Later, the mark becomes the bot and the Bots tab opens by itself on its chat', async () => {
    vi.useFakeTimers();
    withBots(); startParts(false); writeLedger({ sessions: 'ready' });
    const seen: string[] = [];
    const offs = [on('hx:onboarding-bots', (d) => { seen.push('bots:' + d.from); startBotsPart(); }), on('hx:bot-select', (d) => { seen.push('select:' + d.id); })];
    try {
      const c = canvas(); c.show();
      expect(c.root.querySelector('.ss-new__h')?.textContent).toBe('You’re set. What’s first?');
      await vi.advanceTimersByTimeAsync(3000);
      expect(c.root.querySelector('.ss-new__h')?.textContent).toBe('One more thing: your bots');
      expect(c.root.querySelector('[data-first="later"]'), 'Later is there from the line to the switch').toBeTruthy();
      expect(seen).toEqual([]);
      await vi.advanceTimersByTimeAsync(3000);
      expect(seen).toEqual(['bots:handoff', 'select:boopis']);
      expect(metBoopis()).toBe(true);
      expect(ledger().sessions).toBe('done');
    } finally { for (const f of offs) f(); }
  });
  it('Later at the hand-off goes back to Ready and leaves the bot unmet: the Bots tab\'s first open starts from the morph (O-X04)', async () => {
    vi.useFakeTimers();
    withBots(); startParts(false); writeLedger({ sessions: 'ready' });
    const c = canvas(); c.show();
    await vi.advanceTimersByTimeAsync(3000);
    c.root.querySelector<HTMLElement>('[data-first="later"]')?.click();
    await vi.advanceTimersByTimeAsync(5000);
    expect(ledger().bots).toBe('later');
    expect(metBoopis()).toBe(false);
    expect(c.root.querySelector('.ss-new__h')?.textContent).toBe('You’re set. What’s first?');
  });
});

describe('scene: one and done', () => {
  it('a relaunch mid-way keeps where the person is; a finished first run never plays again', () => {
    withBots(); startParts(false); writeLedger({ sessions: 'ready' }); meetBoopis();
    expect(ledger()).toEqual({ sessions: 'ready', bots: 'todo' });
    expect(metBoopis(), 'the bot met stays met across launches (the record, not the launch)').toBe(true);
    writeLedger({ sessions: 'done', bots: 'done' });
    expect(firstRunStep(V, { count: 3 })).toBeNull();
    expect(firstRunStep({ folder: null, model: 'claude-opus' }, { count: 3 })).toBeNull();
    expect(botsPartShown({ id: 'boopis' })).toBe(false);
  });
});
