// @vitest-environment jsdom
/* The launch folder chosen in the first run's Sessions part (O-S01) is kept across a relaunch: the next launch's canvas goes on at how
   careful (O-X01), never back to "Add a folder to start" (the e2e journey's mock forgets it; the live controls keep it in settings). */
import { beforeEach, describe, expect, it } from 'vitest';
import { createControls } from './session-controls';

const deps = (): Parameters<typeof createControls>[0] => ({
  client: { describe: {}, requestRaw: () => new Promise(() => undefined) },
  details: { followedId: () => 'new', model: () => ({}), unavailable: {}, frontierView: () => null, source: { setGovernance: () => null } },
  started: () => false, running: () => false, head: () => null, pickFolder: null
}) as unknown as Parameters<typeof createControls>[0];
beforeEach(() => { localStorage.clear(); });

describe('story: the launch folder across a relaunch', () => {
  it('a folder chosen in one launch is the next launch\'s folder', () => {
    const one = createControls(deps());
    expect(one.setLaunch({ folder: '/home/you/projects/boopis' })).toBeNull();
    const two = createControls(deps());   /* a relaunch: new controls over the same settings */
    two.setLaunch({});   /* publishes the followed session's launch */
    expect(two.launch.get().folder).toBe('/home/you/projects/boopis');
  });
});
