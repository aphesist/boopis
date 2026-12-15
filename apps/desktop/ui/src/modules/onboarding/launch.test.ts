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
});
