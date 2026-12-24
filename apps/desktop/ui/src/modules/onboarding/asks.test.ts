// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import type { BotsEvent, DataProvider, OnboardingSource, ProposeProgress, TeamPlan } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { FIRST_RUN_PLAN, boardFirstRunBots } from '../../lab/board-fixtures';
import { botsAt, botsTyped, mountBotsPart } from './bots';
import { knownGuided, ledger, rememberGuided, saveStep, writeLedger } from './ledger';

type Live = DataProvider & { onboarding: OnboardingSource; teamPlans: NonNullable<DataProvider['teamPlans']> };
const pause = (ms = 60): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const host = (): Live => boardFirstRunBots(false)(createMockProvider({ simulate: false })) as Live;
let el: HTMLElement, n = 0;
const at = (sel: string): HTMLElement => { const x = el.querySelector<HTMLElement>(sel); if (!x) throw new Error('missing ' + sel); return x; };
const planOf = (o: Partial<TeamPlan> = {}): TeamPlan => ({ ...FIRST_RUN_PLAN, hash: 'p-asks-' + String(++n), ...o });
const making = (...names: string[]): TeamPlan['actions'] => names.map((name, i) => ({ id: 'a' + String(i), mark: '+', target: 'bot ' + name, what: 'new', kind: 'create_bot', name })) as unknown as TeamPlan['actions'];
const team = async (): Promise<void> => {
  botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null });
  el = document.createElement('div'); document.body.replaceChildren(el);
  mountBotsPart(el, { ask: () => undefined, redraw: () => undefined }); await pause(100);
};
beforeEach(() => { localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' }); });

describe('after a build that failed', { timeout: 15000 }, () => {
  it('“Just you and me” removes the bots it made or half made, and none of the person’s own', async () => {
    const plan = planOf({ actions: making('kai') }), remove = vi.fn(() => Promise.resolve()), base = host();
    let now = plan, tell: (e: BotsEvent) => void = () => undefined;
    const failed = { ...plan, state: 'failed', result: { summary: 'x', made: 1, failed: 1, skipped: 0, warnings: [], done: [{ id: 'a0', name: 'kai', kind: 'create_bot', state: 'made', target: 'kai', tookMs: 1 }] } } as unknown as TeamPlan;
    const roster = [{ id: 'boopis', name: 'boopis' }, { id: 'atlas', name: 'atlas' }, { id: 'nina', name: 'nina' }, { id: 'moss', name: 'moss', unfinished: true }];
    setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => Promise.resolve(plan.hash) }, teamPlans: { ...base.teamPlans, list: () => Promise.resolve([now]), apply: () => { now = failed; roster.push({ id: 'kai', name: 'kai' }); tell({ type: 'bot-created', bot: { id: 'kai', name: 'kai' } as never }); return Promise.resolve(failed); } },
      bots: { ...base.bots, subscribe: (fn: typeof tell) => { tell = fn; return () => undefined; }, snapshot: () => ({ bots: roster, threads: {} }), admin: { ...base.bots.admin, remove } } } as never);
    await team();
    at('[data-ob="team"] [data-value="build"]').dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await vi.waitFor(() => { at('[data-plan-state="failed"] [data-value="alone"]'); });
    at('[data-plan-state="failed"] [data-value="alone"]').click(); await pause();
    expect(remove.mock.calls.map((c) => (c as unknown[])[0]).sort()).toEqual(['kai', 'moss']);
  });
});

describe('the team that is proposed', { timeout: 15000 }, () => {
  it('is never the one of an ask that was left behind, however late it comes', async () => {
    const plans = [planOf(), planOf(), planOf()] as [TeamPlan, TeamPlan, TeamPlan], base = host(), late: Array<(h: string) => void> = [];
    let tell: (e: ProposeProgress) => void = () => undefined;
    setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => new Promise((r) => { late.push(r); }), proposing: (fn: typeof tell) => { tell = fn; return () => undefined; } },
      teamPlans: { ...base.teamPlans, list: () => Promise.resolve(plans), reject: () => Promise.resolve(plans[0]) } } as never);
    const shown = (): string | undefined => el.querySelector<HTMLElement>('[data-ob="team"][data-plan-hash]')?.dataset['planHash'];
    await team();
    tell({ state: 'ready', hash: plans[0].hash, attempt: 1 }); await pause();
    expect(shown()).toBe(plans[0].hash);
    at('[data-ob="team"] [data-value="change"]').click(); await pause();
    botsTyped('boopis', 'only two bots'); await pause(100);
    expect(late).toHaveLength(2);
    late[0]?.(plans[2].hash); await pause(100);
    expect(shown()).toBeUndefined();
    late[1]?.(plans[1].hash); await pause(100);
    expect(shown()).toBe(plans[1].hash);
  });
  const offered = async (why: string): Promise<readonly string[] | null> => {
    const plan = planOf({ actions: making('kai', 'moss') }), base = host();
    let names: readonly string[] | null = null;
    setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => Promise.resolve(plan.hash), connector: () => Promise.resolve({ id: 'context7', name: 'Context7', why }), addConnector: (_id: string, steps: { names(): readonly string[] }) => { names = steps.names(); return new Promise(() => undefined); } },
      teamPlans: { ...base.teamPlans, list: () => Promise.resolve([plan]) } } as never);
    await team();
    el.querySelector<HTMLElement>('[data-ob="connector"] [data-ob-act="connector"]')?.click(); await pause();
    return names;
  };
  it('comes with a tool from the Store only where the tool says which of its bots it is for', async () => {
    expect(await offered('It reads your code.')).toBeNull();
    expect(await offered('For kai, who reads your code.')).toEqual(['kai']);
  });
});

it('a team the host will not take back stays to be held, and the reason is said', async () => {
  const plan = planOf(), base = host();
  setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => Promise.resolve(plan.hash) }, teamPlans: { ...base.teamPlans, list: () => Promise.resolve([plan]), reject: () => Promise.reject(new Error('The plan is being made already.')) } } as never);
  await team();
  at('[data-ob="team"] [data-value="change"]').click(); await pause();
  botsTyped('boopis', 'only two bots'); await pause(100);
  expect(at('[data-ob="team"][data-plan-hash]').dataset['planHash']).toBe(plan.hash);
  expect(at('[data-ob="team"]').textContent).toContain('The plan is being made already.');
  expect(el.querySelector('[data-ob="team"] [data-hold]')).not.toBeNull();
});

it('the host is told what the person said the bots are for, and what to call them', async () => {
  const base = host(), told: unknown[][] = [];
  setProvider({ ...base, onboarding: { ...base.onboarding, names: () => Promise.resolve({ full: 'Alex Doe', user: 'alex' }), answer: (what: string, v: unknown) => { told.push([what, structuredClone(v)]); return Promise.resolve(); } } } as never);
  const show = async (step: 'goals' | 'name'): Promise<void> => { botsAt(step, { goals: [], name: null }); el = document.createElement('div'); document.body.replaceChildren(el); mountBotsPart(el, { ask: () => undefined, redraw: () => undefined }); await pause(100); };
  await show('goals');
  at('.k7-tiles__tile[data-value="Code and reviews"]').click(); await pause();
  at('[data-ob="goals"] [data-tiles-act]').click(); await pause();
  await show('name');
  at('[data-ob="name"] [data-value="full"]').click(); await pause();
  expect(told).toContainEqual(['goals', ['Code and reviews']]);
  expect(told.filter((t) => t[0] === 'name')).toEqual([['name', expect.stringMatching(/^Alex/)]]);
});

it('“Later” to picking the team up again puts it off: the app does not ask as if it still stood', async () => {
  setProvider(host());
  botsAt('greet', { resume: true });
  saveStep('name', { you: 'This computer', goals: ['Code and reviews'] });
  writeLedger({ bots: 'todo' });
  el = document.createElement('div'); document.body.replaceChildren(el);
  mountBotsPart(el, { ask: () => undefined, redraw: () => undefined }); await pause(100);
  at('[data-ob="resume"] [data-value="later"]').click(); await pause();
  expect(ledger().bots).toBe('later');
  expect(el.querySelector('[data-ob="resume"]')).toBeNull();
});

it('until the app knows whether the bots’ part follows, the welcome speaks as if it does', () => {
  expect(knownGuided()).toBe(true);
  rememberGuided(false);
  expect(knownGuided()).toBe(false);
});
