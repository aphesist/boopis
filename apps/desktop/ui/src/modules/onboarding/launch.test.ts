// @vitest-environment jsdom
/* The launch's status page (launch.ts): from the window's first frame to the app's first view no frame is empty. The relaunch of 15
   December stood an empty grey window for 17 s while the app waited for its link to an engine left by an earlier run. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emit } from '../../core/bus';
import { state } from '../../core/state';
import { launchWait, stagePhrase, untilFirstView } from './launch';
import type { SetupProgress } from '../../host/setup-bridge';
import type { WindowControls } from '../../host/window-controls';
import { runFirstRun } from './setup';
import { AT_MODELS, FOUND, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../lab/onboarding-fixtures';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const controls: WindowControls = { attach: () => () => undefined } as unknown as WindowControls;
const page = (): HTMLElement | null => document.querySelector('.hx-first-run[data-fr-launch]');
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { document.body.replaceChildren(); });

describe('scene: the launch\'s wait', () => {
  it('says that the engine is being updated', () => { expect(stagePhrase({ step: 'update', phase: 'verify', read: 0, total: 0 } as SetupProgress)).toBe('Updating boopis’s engine'); });
  it('a fast launch never flashes it', async () => {
    let seen = false;
    const mo = new MutationObserver(() => { if (page()) seen = true; }); mo.observe(document.body, { childList: true, subtree: true });
    const l = launchWait(document.body, controls, 300);
    await tick(100); l.done(); await tick(500); mo.disconnect();
    expect(seen).toBe(false);
  });
  it('a slow launch: it stands past the host\'s first answer, through the wait for the engine, until the first view has painted', async () => {
    const l = launchWait(document.body, controls, 300);
    untilFirstView(l.done);
    await tick(400);
    expect(page()?.querySelector('#k7-setup-title')?.textContent).toBe('Getting boopis ready');
    expect(page()?.querySelector('#k7-setup-working')?.textContent).toBe('Waiting for boopis’s engine');
    expect(page()?.querySelector('#k7-setup-working')?.hasAttribute('data-working'), 'the words work (the StatusLine\'s shimmer)').toBe(true);
    await tick(1500);   /* the host has answered its first look; the link to the engine still waits */
    expect(page(), 'still up').not.toBeNull();
    l.progress({ step: 'runtime', phase: 'unpack', read: 50, total: 200 } as SetupProgress); await tick(10);
    expect([page()?.querySelector('#k7-setup-working')?.textContent, page()?.querySelector('.k7-setup__figure')?.textContent]).toEqual(['Unpacking boopis’s engine', '25%']);
    emit('hx:ready', { state }); await tick(100);
    expect(page(), 'gone once the first view is on screen').toBeNull();
  });
  it('the host\'s stages move its words in place, never with a bar; a stage with no words of its own keeps the line', async () => {
    const l = launchWait(document.body, controls, 0);
    await tick(20);
    const line = page()?.querySelector('#k7-setup-working');
    const stage = (step: string): SetupProgress => ({ step, phase: 'verify', read: 0, total: 0 } as SetupProgress);
    l.progress(stage('models')); await tick(10);
    expect(page()?.querySelector('#k7-setup-working')?.textContent).toBe('Waiting for boopis’s engine');
    l.progress(stage('restart')); await tick(10);
    expect(page()?.querySelector('#k7-setup-working'), 'the same line, not the page drawn again').toBe(line);
    expect([line?.textContent, line?.querySelector('.k7-shimmer__glint')?.getAttribute('data-text')]).toEqual(['Restarting boopis’s engine', 'Restarting boopis’s engine']);
    l.progress(stage('verify')); await tick(10);
    expect(page()?.querySelector('#k7-setup-working')).toBe(line);
    expect(line?.textContent).toBe('Checking that boopis answers');
    expect(page()?.querySelector('.k7-progress'), 'no bar for a stage').toBeNull();
    l.done();
  });
  /* the pass of 15 December (b12pre2): on a quick machine Hello was drawn before the beat, the launch's page went on top of it and never
     left, so "Let's start" could not be pressed */
  const firstRun = (): HTMLElement => { const d = document.createElement('div'); d.className = 'hx-first-run'; d.innerHTML = '<button data-setup="start">Let’s start</button>'; document.body.append(d); return d; };
  it('Hello drawn before the beat: the launch\'s page never goes up, and Hello stays the page on top', async () => {
    let seen = false;
    const mo = new MutationObserver(() => { if (page()) seen = true; }); mo.observe(document.body, { childList: true });
    launchWait(document.body, controls, 300);
    await tick(100); const hello = firstRun();
    await tick(400); mo.disconnect();
    expect(seen).toBe(false);
    expect([...document.querySelectorAll('.hx-first-run')], 'Hello alone').toEqual([hello]);
  });
  it('Hello drawn after the launch\'s page: it ends it at once, and the launch\'s page was never above it', async () => {
    launchWait(document.body, controls, 0);
    await tick(20);
    const launch = page();
    expect(document.body.firstElementChild, 'put first in the window: anything after it is on top of it').toBe(launch);
    const hello = firstRun();
    await Promise.resolve();
    expect(page(), 'gone before the next frame').toBeNull();
    expect(document.querySelector('.hx-first-run')).toBe(hello);
  });
  it('with the real setup: whichever comes first, Hello\'s "Let\'s start" is there and pressed', async () => {
    for (const ms of [0, 300]) {
      document.body.replaceChildren(); localStorage.clear();
      launchWait(document.body, controls, ms);
      const host = new ScriptedSetup([AT_MODELS]);
      void runFirstRun(host, document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls });
      await tick(500);
      expect(page(), 'no launch page over Hello (' + String(ms) + ' ms)').toBeNull();
      document.querySelector<HTMLElement>('[data-setup="start"]')?.click(); await tick(300);
      expect(host.answers.length, 'setup began').toBe(1);
    }
  });
});
