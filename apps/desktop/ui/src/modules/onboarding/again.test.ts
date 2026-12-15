// @vitest-environment jsdom
/* ADR-0073: the first run played again, from Settings' Sessions row or at the boopis bot's ask (the host's `onboarding-replay-event`,
   heard in main.ts). Only the two parts' record starts over. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { on } from '../../core/bus';
import { KEYS, readJSON, writeJSON } from '../../core/settings';
import { runFirstRunAgain, runSessionsAgain } from './again';
import { ledger, meetBoopis, metBoopis, partsStartedNow, VERSION } from './ledger';

describe('the first run again', () => {
  let opened: string[] = [], off: () => void = () => undefined;
  beforeEach(() => {
    localStorage.clear();
    writeJSON(KEYS.onboarding, { version: VERSION, sessions: 'done', bots: 'done', setup: 'started', refused: ['x'] });
    meetBoopis();
    opened = [];
    off = on('hx:new-session', (d) => { opened.push(d.from ?? ''); });
  });
  afterEach(() => { off(); localStorage.clear(); });

  it('Settings plays the Sessions part again and leaves the bot part as it was', () => {
    runSessionsAgain('settings');
    expect(ledger()).toEqual({ sessions: 'careful', bots: 'done' });
    expect(metBoopis()).toBe(true);
    expect(opened).toEqual(['settings']);
  });

  it("the boopis bot's ask plays the Sessions part, then its own, and touches nothing else", () => {
    runFirstRunAgain('boopis');
    expect(ledger()).toEqual({ sessions: 'careful', bots: 'todo' });
    expect(metBoopis()).toBe(false);   /* it is met again at the hand-off */
    expect(partsStartedNow()).toBe(true);   /* played now: the canvas does not ask whether to pick it up */
    expect(opened).toEqual(['boopis']);
    const o = readJSON<Record<string, unknown>>(KEYS.onboarding);
    expect(o?.['setup']).toBe('started');   /* the model setup's record stays */
    expect(o?.['refused']).toEqual(['x']);
  });
});
