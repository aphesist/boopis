// @vitest-environment jsdom
/* A card the person answered comes back answered when the chat is opened again (the owner's pass: after a failed build, Just you and me
   and a relaunch, the failed card was live again with Hold to try again). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { DataProvider, TeamPlan } from '../../data';
import { FIRST_RUN_PLAN, boardFirstRunBots } from '../../lab/board-fixtures';
import { botsAt, firstRunPlan, mountBotsPart } from './bots';
import { S } from './chat-state';
import { ledger, writeLedger } from './ledger';

const pause = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));
let el: HTMLElement;
let scrolledTo = -1;
/* the chat's scroller, with a height to scroll: where the chat is left when it opens */
const mount = async (): Promise<void> => {
  const sc = document.createElement('div'); sc.className = 'bt-scroll'; scrolledTo = -1;
  Object.defineProperty(sc, 'scrollHeight', { get: () => 2000 }); Object.defineProperty(sc, 'scrollTop', { get: () => Math.max(0, scrolledTo), set: (v: number) => { scrolledTo = v; } });
  el = document.createElement('div'); sc.append(el); document.body.replaceChildren(sc); mountBotsPart(el, { ask: () => undefined, redraw: () => undefined }); await pause(120);
};
beforeEach(() => { localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' }); });

describe('scene: opened again after the way out of a failed build', { timeout: 15000 }, () => {
  it('the failed card is answered with Just you and me, never live; nothing waits; the bot is gone', async () => {
    const plan: TeamPlan = { ...FIRST_RUN_PLAN, hash: 'p-way-out' }, plans: TeamPlan[] = [plan];
    const failed: TeamPlan = { ...plan, state: 'failed', result: { summary: 'kai could not be made.', made: 0, failed: 1, skipped: 0, warnings: [], done: [{ id: 'a0', name: 'kai', kind: 'create_bot', state: 'failed', target: 'kai', tookMs: 1 }] } };
    const base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { onboarding: NonNullable<DataProvider['onboarding']>; teamPlans: NonNullable<DataProvider['teamPlans']> };
    let gone = false;
    const remove = vi.fn(() => new Promise<void>((done) => { setTimeout(() => { gone = true; done(); }, 400); }));
    setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => Promise.resolve(plan.hash) }, teamPlans: { ...base.teamPlans, list: () => Promise.resolve(plans), apply: () => { plans.splice(0, 1, failed); return Promise.resolve(failed); } },
      bots: { ...base.bots, snapshot: () => ({ bots: gone ? [] : [{ id: 'kai', name: 'kai', unfinished: true }], threads: {} }), admin: { ...(base.bots.admin as object), remove } } as never });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount();
    el.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await vi.waitFor(() => { expect(el.querySelector('[data-ob="team"][data-plan-state="failed"] [data-value="alone"]')).toBeTruthy(); });
    el.querySelector<HTMLElement>('[data-ob="team"][data-plan-state="failed"] [data-value="alone"]')?.click();
    await pause(60); expect(el.querySelector('[data-ob-removing]'), 'the press shows at once').toBeTruthy();
    expect(el.textContent, 'nothing said before they are gone').not.toContain('You and me, then.');
    await vi.waitFor(() => { expect(el.textContent).toContain('You and me, then.'); });
    await vi.waitFor(() => { expect(ledger().bots).toBe('done'); }, { timeout: 4000 });
    for (const reopen of ['opened again', 'relaunched']) {
      if (reopen === 'relaunched') Object.assign(S, { past: [], step: 'greet', plan: null, error: '', building: false });
      await mount();
      expect(el.querySelector('[data-ob="team"]'), reopen + ': no live card').toBeNull();
      expect(el.querySelector('[data-value="retry"], [data-value="alone"], [data-value="build"]'), reopen + ': nothing to press again').toBeNull();
      const rows = [...el.querySelectorAll('[data-ob-past]')].map((r) => r.getAttribute('data-ob-past') + ': ' + (r.textContent ?? ''));
      expect(rows.some((r) => r.startsWith('built: ') && r.endsWith('Just you and me')), reopen + ': the failed card, answered').toBe(true);
      expect(el.textContent).toContain('You and me, then. Make a bot any time with +.');
      expect(firstRunPlan('p-way-out'), reopen + ': the held plans do not offer it again (bots/held.ts)').toBe(true);
      expect(scrolledTo, reopen + ': opened at its end, where a card that needs you is').toBe(2000);
    }
  });
});
