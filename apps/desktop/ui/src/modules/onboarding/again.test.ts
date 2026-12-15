// @vitest-environment jsdom
/* ADR-0073: the first run played again, from Settings' Sessions row or at the boopis bot's ask (the host's `onboarding-replay-event`,
   heard in main.ts), on a copy for this launch: the record a relaunch reads stays finished, a quit in the middle opens the normal app. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS, readJSON, writeJSON } from '../../core/settings';

type Ledger = typeof import('./ledger');
let L: Ledger, A: typeof import('./again'), opened: string[] = [], off: () => void = () => undefined;
/** a launch: the modules as a relaunch finds them, nothing held from before but what is on disk */
async function launch(): Promise<void> {
  vi.resetModules();
  L = await import('./ledger'); A = await import('./again');
  const bus = await import('../../core/bus');
  off(); off = bus.on('hx:new-session', (d) => { opened.push(d.from ?? ''); });
}
const record = (): Record<string, unknown> | null => readJSON<Record<string, unknown>>(KEYS.onboarding);

describe('the first run again', () => {
  beforeEach(async () => {
    localStorage.clear();
    writeJSON(KEYS.onboarding, { version: 4, sessions: 'done', bots: 'done', setup: 'started', refused: ['x'], met: true, beat: 4 });
    opened = [];
    await launch();
  });
  afterEach(() => { off(); localStorage.clear(); });

  it('Settings plays the Sessions part again and leaves the bot part as it was', () => {
    A.runSessionsAgain('settings');
    expect(L.ledger()).toEqual({ sessions: 'careful', bots: 'done' });
    expect(L.metBoopis()).toBe(true);
    expect(L.savedBeat(), 'the walk from its start').toBe(0);
    expect(opened).toEqual(['settings']);
  });

  it("the boopis bot's ask plays the Sessions part, then its own, and touches nothing else", () => {
    A.runFirstRunAgain('boopis');
    expect(L.ledger()).toEqual({ sessions: 'careful', bots: 'todo' });
    expect(L.metBoopis()).toBe(false);   /* it is met again at the hand-off */
    expect(L.partsStartedNow()).toBe(true);   /* played now: the canvas does not ask whether to pick it up */
    expect(opened).toEqual(['boopis']);
    expect(record()?.['setup']).toBe('started');   /* the model setup's record stays */
    expect(record()?.['refused']).toEqual(['x']);
  });

  it('a replay quit in the middle leaves no first run to pick up: the next launch is the normal app, the bots there', async () => {
    A.runFirstRunAgain('boopis');
    L.saveBeat(2); L.writeLedger({ sessions: 'ready' }); L.meetBoopis(); L.saveStep('goals', { goals: ['ship'] });
    L.writeLedger({ sessions: 'done', bots: 'later' });
    expect(record()).toMatchObject({ sessions: 'done', bots: 'done', met: true, beat: 4 });   /* nothing of the replay on disk */
    expect(record()?.['step']).toBeUndefined();
    await launch();   /* quit, launched again */
    expect(L.ledger()).toEqual({ sessions: 'done', bots: 'done' });
    expect(L.metBoopis()).toBe(true);
    expect(L.savedAnswers()).toEqual({});
  });

  it('a replay played through ends its copy: what follows is written as before', () => {
    A.runSessionsAgain('settings');
    L.writeLedger({ sessions: 'done' });
    L.markSetup('skipped');
    expect(record()?.['setup']).toBe('skipped');
    L.writeLedger({ bots: 'later' });
    expect(record()?.['bots'], 'the copy is over').toBe('later');
  });

  it('a Sessions part skipped before is started for real by Settings, and a quit keeps it to pick up', async () => {
    writeJSON(KEYS.onboarding, { version: 4, sessions: 'skipped', bots: 'done' });
    await launch();
    A.runSessionsAgain('settings');
    expect(record()?.['sessions']).toBe('careful');
  });
});
