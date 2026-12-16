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
    const line = (): string => document.querySelector('.k7-setup__status #k7-setup-working')?.textContent ?? '';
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
    const was = document.querySelector('#k7-setup-working');
    const stage = (step: string): SetupProgress => ({ step, phase: 'verify', read: 0, total: 0 } as SetupProgress);
    tell(stage('models')); await tick(10);
    expect([line(), bar()], 'a stage with no words of its own: the line never goes back').toEqual(['Starting boopis’s engine', null]);
    tell(stage('restart')); await tick(10);
    expect([line(), bar(), document.querySelector('#k7-setup-working') === was], 'in place, no bar').toEqual(['Restarting boopis’s engine', null, true]);
    tell(stage('verify')); await tick(10);
    expect([line(), bar()]).toEqual(['Checking that boopis answers', null]);
    done(AT_MODELS); await flush();
    expect(title()).toBe('A model to think with');
  });
  it('a model chosen: the page goes to the wait (the speaker thinking, the model, one line), no spinner in a button, and moves on by itself', async () => {
    let answer: (s: SetupStatus) => void = () => undefined;
    const script = new ScriptedSetup([AT_MODELS]);
    const heard = new Set<(p: SetupProgress) => void>();
    const host: SetupBridge = { check: () => script.check(), source: () => script.source(), onProgress: (cb) => { heard.add(cb); return Promise.resolve(() => { heard.delete(cb); }); },
      advance: (a) => (a ? new Promise<SetupStatus>((res) => { answer = res; }) : script.advance(a)) };
    const tell = (step: string): void => { for (const cb of heard) cb({ step, phase: 'verify', read: 0, total: 0 } as SetupProgress); };
    void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls });
    await flush();
    press('[data-setup="start"]'); await flush();
    press('[data-setup="use"]'); await flush();
    expect(title()).toBe('A model to think with');
    expect(document.querySelector('[data-fr-apply]')?.textContent).toBe('Getting boopis ready to think with Claude');
    expect(document.querySelector('[data-fr-apply]')?.hasAttribute('data-working'), 'it works: the shimmer, the model\'s mark breathing').toBe(true);
    expect(document.querySelector('.k7-setup__lede')?.textContent).toBe('This page moves on by itself when it’s done.');
    expect(document.querySelector('[data-kit-part~="SetupMark"] boopis-logo')?.getAttribute('state'), 'the speaker thinks').toBe('thinking');
    expect(document.querySelector('[data-busy], .k7-setup__acts [data-setup="use"]'), 'no button spinning').toBeNull();
    const apply = document.querySelector('[data-fr-apply]'), words = (): string => document.querySelector('[data-fr-apply] .k7-status__phrase')?.firstChild?.textContent ?? '';
    tell('models'); await tick(10);
    expect(words()).toBe('Getting boopis ready to think with Claude');
    tell('restart'); await tick(10);
    expect([words(), document.querySelector('[data-fr-apply]') === apply, document.querySelector('[data-fr-apply] .k7-shimmer__glint')?.getAttribute('data-text')], 'the host\'s stage, in place').toEqual(['Restarting boopis’s engine', true, 'Restarting boopis’s engine']);
    tell('verify'); await tick(10);
    expect(words()).toBe('Checking that boopis answers');
    expect(document.querySelector('.hx-first-run .k7-progress'), 'never a bar for a stage').toBeNull();
    answer(DONE); await flush();
    expect(heard.size, 'it stops hearing once the host has answered').toBe(0);
    expect(document.querySelector('.hx-first-run'), 'moved on by itself').toBeNull();
  });
  it('a step stopped for room (the host\'s own step): its sentence, the room it needs and what is free, Try again; the folder is left for Diagnostics', async () => {
    const full = (free: number | null): SetupStatus => ({ steps: [{ id: 'runtime', title: 'boopis engine', state: 'blocked', detail: 'Free some disk space, then try again.', code: 'hx.setup.disk_full', space: { needed_mb: 402, free_mb: free, folder: '/home/o/.local/share/dev.aphesist.boopis/runtime' } }], form: null, done: false, install_command: null, receipt: null });
    const host = new ScriptedSetup([full(120), full(null), AT_MODELS]);
    void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls });
    await flush();
    press('[data-setup="start"]'); await flush();
    const lede = (): string => document.querySelector('.k7-setup__lede')?.textContent ?? '', room = (): string | null => document.querySelector('.k7-setup__detail')?.textContent ?? null;
    expect([title(), lede(), room()]).toEqual(['Getting boopis ready', 'Free some disk space, then try again.', 'Needs about 402 MB, 120 MB free']);
    expect([...document.querySelectorAll('.k7-setup__acts [data-setup]')].map((b) => b.textContent?.trim())).toEqual(['Try again']);
    expect(document.querySelector('.hx-first-run')?.textContent, 'no folder on the page').not.toContain('/home/o');
    press('[data-setup="retry"]'); await flush();
    expect(room(), 'what is free, only where the host could read it').toBe('Needs about 402 MB');
    press('[data-setup="retry"]'); await flush();
    expect(title(), 'room made: setup goes on').toBe('A model to think with');
  });
});
