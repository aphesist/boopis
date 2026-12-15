// @vitest-environment jsdom
/* The launch's status page (launch.ts): from the window's first frame to the app's first view no frame is empty. The relaunch of 15
   December stood an empty grey window for 17 s while the app waited for its link to an engine left by an earlier run. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { emit } from '../../core/bus';
import { state } from '../../core/state';
import { launchWait, untilFirstView } from './launch';
import type { SetupProgress } from '../../host/setup-bridge';
import type { WindowControls } from '../../host/window-controls';

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const controls: WindowControls = { attach: () => () => undefined } as unknown as WindowControls;
const page = (): HTMLElement | null => document.querySelector('.hx-first-run[data-fr-launch]');
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { document.body.replaceChildren(); });

describe('scene: the launch\'s wait', () => {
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
  /* 15 December, the real app: on a fresh home the hello was drawn before this page's beat, this page was appended over it and never
     left, and "Let's start" could not be pressed */
  it('never stands over a first-run page of its own: one drawn first keeps it away, one drawn later takes it down at once', async () => {
    const hello = (): HTMLElement => { const h = document.createElement('div'); h.className = 'hx-first-run'; document.body.append(h); return h; };
    const early = launchWait(document.body, controls, 300);
    const first = hello();
    await tick(500);
    expect(page(), 'the hello was there first: this page is never appended').toBeNull();
    expect(document.body.lastElementChild, 'the hello is the top page').toBe(first);
    early.done(); first.remove();
    const late = launchWait(document.body, controls, 0);
    await tick(50);
    expect(page(), 'a slow launch: it stands').not.toBeNull();
    const second = hello();
    await tick(0);
    expect(page(), 'the hello arrived: it is gone at once').toBeNull();
    expect(document.body.lastElementChild).toBe(second);
    late.progress({ step: 'restart', phase: 'verify', read: 0, total: 0 } as SetupProgress); await tick(10);
    expect(page(), 'and what the host reports later does not bring it back').toBeNull();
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
});
