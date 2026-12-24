// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../core/bus';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { DataProvider, ProposeProgress, TeamPlan } from '../../data';
import { FIRST_RUN_PLAN } from '../../lab/board-fixtures';
import { boardFirstRunBots } from '../../lab/board-fixtures';
import { botsAt, botsPartShown, mountBotsPart } from './bots';
import { ledger, savedAnswers, savedStep, writeLedger } from './ledger';

const tick = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms));
let box: HTMLElement;
const mount = async (): Promise<string[]> => {
  const drafts: string[] = [];
  box = document.createElement('div'); document.body.replaceChildren(box);
  mountBotsPart(box, { ask: () => { drafts.push(''); }, redraw: () => undefined });
  await tick();
  return drafts;
};
beforeEach(() => { localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' }); });

describe('story: the boopis bot\'s part', () => {
  it('stays hidden where the host keeps none of its answers', () => {
    setProvider(createMockProvider());
    expect(botsPartShown({ id: 'boopis' })).toBe(false);
  });
  it('greets with its head and the first choice card; other bots never show it', async () => {
    setProvider(boardFirstRunBots(false)(createMockProvider()));
    expect(botsPartShown({ id: 'boopis' })).toBe(true);
    expect(botsPartShown({ id: 'kai' })).toBe(false);
    botsAt('greet'); await mount();
    expect(box.querySelector('.hx-ob__head')?.textContent).toContain('Your main bot. It makes and runs the others.');
    expect(box.querySelector('[data-ob="greet"] .k7-ask__title')?.textContent).toBe('Build your team now?');
  });
});

describe('scene: the boopis bot\'s part', () => {
  it('goes from the greeting to the goals, and Next waits for a pick', async () => {
    setProvider(boardFirstRunBots(false)(createMockProvider()));
    botsAt('greet', { goals: [] }); await mount();
    box.querySelector<HTMLElement>('[data-ob="greet"] [data-value="yes"]')?.click(); await tick();
    expect(box.querySelector('[data-ob="goals"]')).toBeTruthy();
    expect(box.querySelector('[data-tiles-act]')?.getAttribute('aria-disabled')).toBe('true');
    box.querySelector<HTMLElement>('.k7-tiles__tile[data-value="Code and reviews"]')?.click();
    box.querySelector<HTMLElement>('[data-tiles-act]')?.click(); await tick();
    expect(box.querySelector('[data-ob="place"] .k7-ask__title')?.textContent).toBe('Where should your bots work?');
    expect(box.textContent).toContain('Code and reviews');
  });
  it('a place the host refuses is said, and its card stays: the talk does not go on without it', async () => {
    const base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { onboarding: NonNullable<DataProvider['onboarding']> };
    const here = { id: 'container', kind: 'container', label: 'This computer', hint: '', state: 'ready', reason: null, bots: [], engine: true, needs: null };
    setProvider({ ...base, places: { list: { get: () => [here], subscribe: () => () => undefined }, refresh: () => Promise.resolve() } as never, onboarding: { ...base.onboarding, answer: (what: string, v: string) => (what === 'place' ? Promise.reject(new Error('That place is not here any more.')) : base.onboarding.answer(what as never, v as never)) } as never });
    const told: string[] = [], off = on('hx:notify', (d) => { told.push(d.text ?? ''); });
    botsAt('place', { goals: ['Code and reviews'] }); await mount();
    box.querySelector<HTMLElement>('[data-lab-kinds] [data-value="here"]')?.click(); await tick(60);
    off();
    expect(told).toEqual(['That place is not here any more.']);
    expect(box.querySelector('[data-ob="place"]')).not.toBeNull();
    expect(box.querySelector('[data-ob="name"]')).toBeNull();
  });
  it('Later puts the part off', async () => {
    setProvider(boardFirstRunBots(false)(createMockProvider()));
    botsAt('greet'); await mount();
    box.querySelector<HTMLElement>('[data-ob="greet"] [data-value="later"]')?.click(); await tick();
    expect(ledger().bots).toBe('later');
    expect(box.querySelector('[data-ob="greet"]'), 'the card is answered').toBeNull();
    expect(box.textContent, 'the greeting stays').toContain('Shall we build your team?');
    const says = [...box.querySelectorAll('[data-kit~="Bubble"]')].map((b) => b.textContent);
    expect(says[says.length - 1], 'one short line follows it').toBe('Whenever you’re ready.');
  });
  it('after Later, a first open of the chat starts from the morph, with no line and the card back once it has played', async () => {
    setProvider(boardFirstRunBots(false)(createMockProvider()));
    writeLedger({ sessions: 'done', bots: 'later' });
    botsAt('greet'); await mount();
    expect(box.querySelector('.hx-ob__what')?.textContent).toBe('Back for your bots? One moment.');
    expect(box.textContent).not.toContain('Whenever you’re ready.');
  });
  it('the team is the plan the host holds, built only by the hold, at once: no rules step comes between (the owner, 15 December; O-M4)', async () => {
    const h = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { teamPlans: NonNullable<DataProvider['teamPlans']> };
    const apply = vi.fn(h.teamPlans.apply);
    setProvider({ ...h, teamPlans: { ...h.teamPlans, apply } });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    expect(box.querySelector('[data-ob="team"] [data-kit~="TeamPlan"]')).toBeTruthy();
    expect(box.querySelector('[data-ob="connector"]')?.textContent).toContain('Asks before every change.');
    box.querySelector<HTMLElement>('[data-ob="team"] [data-value="build"]')?.click(); await tick();
    expect(apply, 'a click alone builds nothing').not.toHaveBeenCalled();
    box.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    expect(apply).toHaveBeenCalledWith(FIRST_RUN_PLAN.hash);
    expect(savedStep()).toBe('built');
    await vi.waitFor(() => { expect(box.textContent).toContain('Built at'); });
    expect(box.querySelector('[data-ob="rules"]')).toBeNull();
    expect(box.textContent).not.toContain('approval rules');
    expect(box.textContent).not.toContain('Kept: ');
    const yours = [...box.querySelectorAll('[data-kit~="Bubble"][data-kind="user"]')].map((b) => b.textContent);
    expect(yours, 'the thread keeps each answer, the hold last').toEqual(['Alex', 'Hold to build this team']);
    expect(box.querySelector('[data-ob-past="team"]')?.textContent, 'the plan stays in the thread, answered').toContain('Hold to build this team');
    expect(box.textContent, 'O-B08 names the bots the host made').toContain('kai, moss and iris are ready. They’re in your sidebar, under me.');
  });
  it('O-B06 names the goals: one as the board has it, two or three joined by commas alone (their labels hold their own "and")', async () => {
    const first = async (goals: string[]): Promise<string | null | undefined> => {
      setProvider(boardFirstRunBots(false)(createMockProvider()));
      botsAt('team', { you: 'Alex', name: 'Alex', goals, plan: null }); await mount(); await tick(60);
      return box.querySelector('[data-kit~="Bubble"][data-kind="agent"]')?.textContent;
    };
    expect(await first(['Code and reviews'])).toBe('Alex it is. Here’s a small team for code and reviews. Nothing is made until you hold the button.');
    expect(await first(['Code and reviews', 'Research and writing'])).toBe('Alex it is. Here’s a small team for code and reviews, research and writing. Nothing is made until you hold the button.');
    expect(await first(['Code and reviews', 'Research and writing', 'Videos and posts'])).toBe('Alex it is. Here’s a small team for code and reviews, research and writing, videos and posts. Nothing is made until you hold the button.');
    expect(await first(['Code and reviews', 'Something else'])).toBe('Alex it is. Here’s a small team for code and reviews, something else. Nothing is made until you hold the button.');
    expect(await first(['Something else'])).toBe('Alex it is. Here’s a small team for something else. Nothing is made until you hold the button.');
  });
  it('Just you and me drops the plan and makes nothing', async () => {
    const h = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { teamPlans: NonNullable<DataProvider['teamPlans']> };
    const apply = vi.fn(h.teamPlans.apply);
    setProvider({ ...h, teamPlans: { ...h.teamPlans, apply } });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    box.querySelector<HTMLElement>('[data-ob="team"] [data-value="alone"]')?.click(); await tick(60);
    expect(apply).not.toHaveBeenCalled();
    expect(box.querySelector('[data-ob="rules"]')).toBeNull();
    expect(box.textContent).toContain('You and me, then. Make a bot any time with +.');
  });
});

describe('the team, as the host tells it (ADR-0069)', () => {
  function withHost(o: { propose?: () => Promise<string>; apply?: () => Promise<TeamPlan>; retry?: () => Promise<TeamPlan> }): { tell(e: ProposeProgress): void; plans: TeamPlan[] } {
    const base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { onboarding: NonNullable<DataProvider['onboarding']>; teamPlans: NonNullable<DataProvider['teamPlans']> };
    let tell: (e: ProposeProgress) => void = () => undefined;
    const plans: TeamPlan[] = [FIRST_RUN_PLAN];
    setProvider({ ...base, onboarding: { ...base.onboarding, ...(o.propose ? { propose: o.propose } : {}), proposing: (fn) => { tell = fn; return () => undefined; } },
      teamPlans: { ...base.teamPlans, list: () => Promise.resolve(plans), ...(o.apply ? { apply: o.apply } : {}), ...(o.retry ? { retry: o.retry } : {}) } });
    return { tell: (e) => { tell(e); }, plans };
  }
  it('while the boopis bot puts the team together, its steps show in a live line; a propose that failed can be asked again', async () => {
    let fail: (e: Error) => void = () => undefined;
    const propose = vi.fn(() => new Promise<string>((_r, j) => { fail = j; }));
    const h = withHost({ propose });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount();
    expect(box.querySelector('[data-ob-propose] .k7-status__phrase')?.textContent, 'what it does, in plain words, as a bot\'s line at work').toBe('Putting a team together');
    expect(box.querySelector('[data-ob-propose]')?.hasAttribute('data-working'), 'the line works (its shimmer), as a bot\'s chat draws a run').toBe(true);
    expect(box.querySelector('[data-ob="team"]'), 'no card stands for the wait').toBeNull();
    h.tell({ state: 'tool', tool: 'Putting the team together', detail: 'kai', attempt: 1 }); await tick();
    expect(box.querySelector('[data-ob-propose] .k7-status__phrase')?.textContent).toBe('Putting the team together · kai');
    fail(new Error('boopis took too long to put a team together. Try again.')); await tick();
    expect(box.querySelector('[data-ob="team"] .k7-ask__ask')?.textContent).toBe('boopis took too long to put a team together.');
    box.querySelector<HTMLElement>('[data-ob="team"] [data-value="propose"]')?.click(); await tick();
    expect(propose).toHaveBeenCalledTimes(2);
  });
  it('one bot made is named alone, with its own grammar', async () => {
    const one: TeamPlan = { ...FIRST_RUN_PLAN, state: 'applied', result: { summary: 'Made kai.', made: 1, failed: 0, skipped: 0, warnings: [], done: [{ id: 'a0', name: 'kai', kind: 'create_bot', state: 'made', target: 'kai', tookMs: 1 }] } };
    withHost({ apply: () => Promise.resolve(one) });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    box.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await vi.waitFor(() => { expect(box.textContent).toContain('kai is ready. It’s in your sidebar, under me.'); });
  });
  it('a build that failed shows the report and holds to try again; nothing goes on until the retry has built, then the bots are named', async () => {
    const failed: TeamPlan = { ...FIRST_RUN_PLAN, state: 'failed', result: { summary: 'Made kai. moss could not be made.', made: 1, failed: 1, skipped: 1, warnings: [], done: [] } };
    const done = [{ id: 'a1', name: 'moss', kind: 'create_bot', state: 'made' as const, target: 'moss', tookMs: 1 }, { id: 'a2', name: 'iris', kind: 'create_bot', state: 'made' as const, target: 'iris', tookMs: 1 }];
    const retry = vi.fn(() => Promise.resolve({ ...FIRST_RUN_PLAN, hash: 'p-crew-2', retryOf: FIRST_RUN_PLAN.hash, state: 'applied' as const, result: { summary: 'Made moss and iris.', made: 2, failed: 0, skipped: 0, warnings: [], done } }));
    const h = withHost({ apply: () => { h.plans.splice(0, 1, failed); return Promise.resolve(failed); }, retry });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    box.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="team"] [data-value="retry"]')).toBeTruthy(); });
    const card = box.querySelector<HTMLElement>('[data-ob="team"]') as HTMLElement;
    expect(card.textContent).toContain('Made kai. moss could not be made.');
    expect(card.querySelector('.k7-ask__answers [data-value="retry"]')?.textContent).toContain('Hold to try again');
    expect(box.textContent, 'a build that failed is not said to be done').not.toContain('Built at');
    expect(savedAnswers().planHash ?? null, 'a plan that was not built is not chosen').toBeNull();
    card.querySelector('[data-value="retry"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    expect(retry).toHaveBeenCalledWith(FIRST_RUN_PLAN.hash);
    await vi.waitFor(() => { expect(box.textContent).toContain('moss and iris are ready. They’re in your sidebar, under me.'); });
    expect(savedAnswers().planHash, 'built: a reference to the plan, not a copy of its title').toBe('p-crew-2');
  });
});
