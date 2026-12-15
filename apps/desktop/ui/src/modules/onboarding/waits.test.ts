// @vitest-environment jsdom
/* The setup pages' waits (waits.ts, boards O-P01b and O-P03c), against hosts that take their time: the owner's recording of 15 December
   showed "Getting boopis ready 100%" for twenty seconds, then a spinner in "Use Claude" for twenty-four. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runFirstRun } from './setup';
import { AT_MODELS, DONE, FOUND, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../lab/onboarding-fixtures';
import type { SetupBridge, SetupProgress, SetupStatus } from '../../host/setup-bridge';
import type { WindowControls } from '../../host/window-controls';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await tick(100); };
const controls: WindowControls = { attach: () => () => undefined } as unknown as WindowControls;
const press = (sel: string): void => { document.querySelector<HTMLElement>(sel)?.click(); };
const title = (): string => document.querySelector('#k7-setup-title')?.textContent ?? '';
beforeEach(() => { document.body.replaceChildren(); localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); });

describe('scene: the setup pages\' waits', { timeout: 15000 }, () => {
  it('hello says what the host reports: the words alone until a pass reports, its figure beside them and a bar only while it moves, never one standing full', async () => {
    let tell: (p: SetupProgress) => void = () => undefined;
    let done: (s: SetupStatus) => void = () => undefined;
    const host: SetupBridge = {
      check: () => Promise.resolve({ hermes_installed: true, needed: true, reason: 'lab' }), source: () => Promise.resolve(null),
      onProgress: (cb) => { tell = cb; return Promise.resolve(() => undefined); },
      advance: () => new Promise<SetupStatus>((res) => { done = res; })
    };
    void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls });
    await flush();
    press('[data-setup="start"]'); await flush();
    const line = (): string => document.querySelector('.k7-setup__status .k7-setup__working')?.textContent ?? '';
    const fig = (): string | null => document.querySelector('.k7-setup__status .k7-setup__figure')?.textContent ?? null;
    const bar = (): Element | null => document.querySelector('.k7-setup__status .k7-progress');
    expect([line(), fig(), bar()], 'nothing reported yet: the words only').toEqual(['Getting boopis ready', null, null]);
    expect(document.querySelector('.k7-setup__status')?.closest('.k7-setup')?.hasAttribute('data-working'), 'the speaker works').toBe(true);
    tell({ step: 'runtime', phase: 'verify', read: 30, total: 200 } as SetupProgress); await tick(10);
    expect([line(), fig()]).toEqual(['Checking boopis’s engine', '15%']);
    const drawn = bar();
    tell({ step: 'runtime', phase: 'verify', read: 100, total: 200 } as SetupProgress); await tick(10);
    expect(bar(), 'moved in place').toBe(drawn);
    expect([fig(), drawn?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')]).toEqual(['50%', '50']);
    tell({ step: 'runtime', phase: 'verify', read: 200, total: 200 } as SetupProgress); await tick(10);
    expect([line(), fig(), bar()], 'a pass through: no bar standing full while the host goes on').toEqual(['Getting boopis ready', null, null]);
    tell({ step: 'runtime', phase: 'unpack', read: 50, total: 200 } as SetupProgress); await tick(10);
    expect([line(), fig()]).toEqual(['Unpacking boopis’s engine', '25%']);
    tell({ step: 'runtime', phase: 'unpack', read: 200, total: 200 } as SetupProgress); await tick(10);
    expect([line(), fig(), bar()], 'unpacked: the host makes that engine ready, with no figure to show').toEqual(['Starting boopis’s engine', null, null]);
    done(AT_MODELS); await flush();
    expect(title()).toBe('A model to think with');
  });
  it('a model chosen: the page goes to the wait (the speaker thinking, the model, one line), no spinner in a button, and moves on by itself', async () => {
    let answer: (s: SetupStatus) => void = () => undefined;
    const script = new ScriptedSetup([AT_MODELS]);
    const host: SetupBridge = { check: () => script.check(), source: () => script.source(), onProgress: (cb) => script.onProgress(cb),
      advance: (a) => (a ? new Promise<SetupStatus>((res) => { answer = res; }) : script.advance(a)) };
    void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls });
    await flush();
    press('[data-setup="start"]'); await flush();
    press('[data-setup="use"]'); await flush();
    expect(title()).toBe('A model to think with');
    expect(document.querySelector('[data-fr-apply]')?.textContent).toContain('Getting boopis ready to think with Claude.');
    expect(document.querySelector('.k7-setup__lede')?.textContent).toBe('This page moves on by itself when it’s done.');
    expect(document.querySelector('[data-kit-part~="SetupMark"] boopis-logo')?.getAttribute('state'), 'the speaker thinks').toBe('thinking');
    expect(document.querySelector('[data-busy], .k7-setup__acts [data-setup="use"]'), 'no button spinning').toBeNull();
    answer(DONE); await flush();
    expect(document.querySelector('.hx-first-run'), 'moved on by itself').toBeNull();
  });
  it('a launch whose first look at the host is slow (an engine left by an earlier run, started again) says so on the status page, then the page it opens on', async () => {
    let answer: (c: { hermes_installed: boolean; needed: boolean; reason: string }) => void = () => undefined;
    const script = new ScriptedSetup([AT_MODELS]);
    const host: SetupBridge = { check: () => new Promise((res) => { answer = res; }), source: () => script.source(), onProgress: (cb) => script.onProgress(cb), advance: (a) => script.advance(a) };
    void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls });
    await tick(300);
    expect(document.querySelector('[data-fr-launch]'), 'nothing for a quick look').toBeNull();
    await tick(1000);
    expect(title()).toBe('Getting boopis ready');
    expect(document.querySelector('[data-fr-launch] .k7-setup__working')?.textContent).toBe('Waiting for boopis’s engine');
    answer({ hermes_installed: true, needed: true, reason: 'lab' }); await flush();
    expect(document.querySelector('[data-fr-launch]'), 'gone once the host answers').toBeNull();
    expect(title()).toBe('Hi, I’m boopis');
  });
});
