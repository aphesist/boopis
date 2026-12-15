// @vitest-environment jsdom
/* Proposing again after Change it (the owner's pass: the same plan came back and no card did): a card that can be held, whether the hash is
   new or the same, once the host says it is ready; a proposal that fails ends the wait with the reason and a way on. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { DataProvider, ProposeProgress, TeamPlan } from '../../data';
import { FIRST_RUN_PLAN, boardFirstRunBots } from '../../lab/board-fixtures';
import { botsAt, botsTyped, firstRunPlan, mountBotsPart } from './bots';
import { writeLedger } from './ledger';

const wait = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));
let el: HTMLElement, n = 0;
/** the first run over a host whose second proposal is `again` (the same hash, or one that never comes and is told by its events) */
function open(again: (tell: (e: ProposeProgress) => void) => Promise<string>): { reject: ReturnType<typeof vi.fn> } {
  const plan: TeamPlan = { ...FIRST_RUN_PLAN, hash: 'p-same-' + String(++n) };
  const base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { onboarding: NonNullable<DataProvider['onboarding']>; teamPlans: NonNullable<DataProvider['teamPlans']> };
  let tell: (e: ProposeProgress) => void = () => undefined, calls = 0;
  const reject = vi.fn(() => Promise.resolve(plan));
  setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => (calls++ === 0 ? Promise.resolve(plan.hash) : again(tell)), proposing: (fn) => { tell = fn; return () => undefined; } },
    teamPlans: { ...base.teamPlans, list: () => Promise.resolve([plan]), reject } });
  return { reject };
}
async function change(): Promise<void> {
  botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null });
  el = document.createElement('div'); document.body.replaceChildren(el);
  mountBotsPart(el, { ask: () => undefined, redraw: () => undefined }); await wait(80);
  el.querySelector<HTMLElement>('[data-ob="team"] [data-value="change"]')?.click(); await wait();
  expect(botsTyped('boopis', 'only two bots')).toBe(true); await wait(80);
}
beforeEach(() => { localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' }); });

describe('scene: proposing again after Change it', { timeout: 15000 }, () => {
  it('the same plan back (the same hash): a card that can be held, under the change', async () => {
    const h = open(() => Promise.resolve('p-same-' + String(n)));
    await change();
    expect(h.reject).toHaveBeenCalledWith('p-same-' + String(n), 'only two bots');
    await vi.waitFor(() => { expect(el.querySelectorAll('[data-ob="team"][data-plan-hash] [data-value="build"]')).toHaveLength(1); });
    expect(el.textContent).toContain('Here’s another team for code and reviews.');
    expect(el.querySelector('[data-ob-past="team"]')?.textContent, 'the earlier card stays answered').toContain('Change it');
    expect(firstRunPlan('p-same-' + String(n)), 'the held plans after Done neither offer it again nor lose it: the thread shows it').toBe(true);
  });
  it('a proposal the host says is ready ends the wait at once, though its call has not come back', async () => {
    open((tell) => { setTimeout(() => { tell({ state: 'ready', hash: 'p-same-' + String(n), attempt: 1 }); }, 30); return new Promise<string>(() => undefined); });
    await change();
    await vi.waitFor(() => { expect(el.querySelector('[data-ob="team"][data-plan-hash] [data-value="build"]')).toBeTruthy(); });
    expect(el.querySelector('[data-ob-propose]'), 'no wait left on screen').toBeNull();
  });
  it('a proposal that fails ends the wait with the host\'s reason, Try again and Just you and me', async () => {
    open((tell) => { setTimeout(() => { tell({ state: 'failed', reason: 'boopis answered without a team. Try again.', attempt: 2 }); }, 30); return new Promise<string>(() => undefined); });
    await change();
    await vi.waitFor(() => { expect(el.querySelector('[data-ob="team"][data-key="proposing"]')?.textContent).toContain('boopis answered without a team'); });
    expect(el.querySelector('[data-ob="team"] [data-value="propose"]')).toBeTruthy();
    expect(el.querySelector('[data-ob="team"] [data-value="alone"]')).toBeTruthy();
  });
});
