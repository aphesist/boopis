// @vitest-environment jsdom
/* A bot a build makes is one event, in the host's own order (announced, unfinished, made, unfinished dropped): held back from the build's
   start, it comes with its flight only when its action says made; one whose making failed never flies. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { BotsEvent, DataProvider, PlanProgress, TeamPlan } from '../../data';
import { FIRST_RUN_PLAN, boardFirstRunBots } from '../../lab/board-fixtures';
import { botHidden, botsAt, mountBotsPart } from './bots';
import { writeLedger } from './ledger';
import * as motion from './motion';

const pause = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));
beforeEach(() => { localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' }); });

describe('scene: each bot a build makes flies as it is made', { timeout: 15000 }, () => {
  it('bot-created (no mark), unfinished, plan-progress made, unfinished dropped: held back until made, then one flight; a failed one never', async () => {
    const plan: TeamPlan = { ...FIRST_RUN_PLAN, hash: 'p-born', actions: [{ id: 'a0', mark: '+', target: 'bot kai', what: 'new', kind: 'create_bot', name: 'kai' }, { id: 'a1', mark: '+', target: 'bot moss', what: 'new', kind: 'create_bot', name: 'moss' }] };
    const fns: Array<(e: PlanProgress) => void> = [], told = (e: PlanProgress): void => { for (const f of fns) f(e); };
    let bots: (e: BotsEvent) => void = () => undefined, end: (p: TeamPlan) => void = () => undefined;
    const base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { onboarding: NonNullable<DataProvider['onboarding']>; teamPlans: NonNullable<DataProvider['teamPlans']> };
    const roster: Array<{ id: string; name: string; unfinished?: true }> = [];
    setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => Promise.resolve(plan.hash) },
      teamPlans: { ...base.teamPlans, list: () => Promise.resolve([plan]), apply: () => new Promise<TeamPlan>((d) => { end = d; }), progress: (fn) => { fns.push(fn); return () => undefined; } },
      bots: { ...base.bots, subscribe: (fn: (e: BotsEvent) => void) => { bots = fn; return () => undefined; }, snapshot: () => ({ bots: roster, threads: {} }) } as never });
    const fly = vi.spyOn(motion, 'assemble');
    const row = document.createElement('div'); row.innerHTML = '<div id="hx-list-bots"><div data-kit="ListRow" data-value="kai"><orb-avatar></orb-avatar></div><div data-kit="ListRow" data-value="moss"></div></div>';
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null });
    const el = document.createElement('div'); document.body.replaceChildren(el, row);
    mountBotsPart(el, { ask: () => undefined, redraw: () => undefined }); await pause(100);
    el.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true })); await pause();
    expect(botHidden({ id: 'kai', name: 'kai' }), 'held back from the build\'s start, before the engine says anything').toBe(true);
    roster.push({ id: 'kai', name: 'kai' }); bots({ type: 'bot-created', bot: { id: 'kai', name: 'kai' } as never }); await pause();
    expect(botHidden({ id: 'kai', name: 'kai' }), 'announced, no mark yet: still not in the sidebar').toBe(true);
    roster[0] = { id: 'kai', name: 'kai', unfinished: true };
    expect(botHidden(roster[0]), 'unfinished').toBe(true);
    expect(fly, 'nothing flies before it is made').not.toHaveBeenCalled();
    told({ hash: plan.hash, id: 'a0', index: 0, target: 'bot kai', name: 'kai', state: 'made' });
    roster[0] = { id: 'kai', name: 'kai' };
    expect(botHidden(roster[0]), 'made: its row comes').toBe(false);
    expect(fly, 'and its newborn flies to it, once').toHaveBeenCalledTimes(1);
    told({ hash: plan.hash, id: 'a1', index: 1, target: 'bot moss', name: 'moss', state: 'failed', reason: 'Enabling boopis.' });
    end({ ...plan, state: 'failed', result: { summary: 'moss could not be made.', made: 1, failed: 1, skipped: 0, warnings: [], done: [{ id: 'a0', name: 'kai', kind: 'create_bot', state: 'made', target: 'bot kai', tookMs: 1 }, { id: 'a1', name: 'moss', kind: 'create_bot', state: 'failed', target: 'bot moss', tookMs: 1 }] } }); await pause();
    expect(fly, 'a failed one never flies').toHaveBeenCalledTimes(1);
    expect(botHidden({ id: 'moss', name: 'moss' }), 'and stays out while its failed card is there').toBe(true);
  });

  it('a bot the roster names only after the build is over is not held back: nothing would let it go', async () => {
    const plan: TeamPlan = { ...FIRST_RUN_PLAN, hash: 'p-late', actions: [{ id: 'a0', mark: '+', target: 'bot kai', what: 'new', kind: 'create_bot', name: 'kai' }] };
    let bots: (e: BotsEvent) => void = () => undefined, end: (p: TeamPlan) => void = () => undefined, placesRead: () => void = () => undefined;
    const base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { onboarding: NonNullable<DataProvider['onboarding']>; teamPlans: NonNullable<DataProvider['teamPlans']> };
    const roster: Array<{ id: string; name: string }> = [];
    setProvider({ ...base, onboarding: { ...base.onboarding, propose: () => Promise.resolve(plan.hash) },
      teamPlans: { ...base.teamPlans, list: () => Promise.resolve([plan]), apply: () => new Promise<TeamPlan>((d) => { end = d; }) },
      places: { list: { get: () => [], subscribe: () => () => undefined }, refresh: () => new Promise<void>((d) => { placesRead = d; }) } as never,
      bots: { ...base.bots, subscribe: (fn: (e: BotsEvent) => void) => { bots = fn; return () => undefined; }, snapshot: () => ({ bots: roster, threads: {} }) } as never });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null });
    const el = document.createElement('div'); document.body.replaceChildren(el);
    mountBotsPart(el, { ask: () => undefined, redraw: () => undefined }); await pause(100);
    el.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true })); await pause();
    end({ ...plan, state: 'applied', result: { summary: 'Made kai.', made: 1, failed: 0, skipped: 0, warnings: [], done: [{ id: 'a0', name: 'kai', kind: 'create_bot', state: 'made', target: 'bot kai', tookMs: 1 }] } }); await pause();
    roster.push({ id: 'kai', name: 'kai' }); bots({ type: 'bot-created', bot: { id: 'kai', name: 'kai' } as never }); await pause();
    expect(botHidden({ id: 'kai', name: 'kai' }), 'built, then announced').toBe(false);
    placesRead(); await pause();
    expect(botHidden({ id: 'kai', name: 'kai' })).toBe(false);
  });
});
