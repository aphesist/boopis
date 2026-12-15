// @vitest-environment jsdom
/* The boopis bot's first-run chat keeps what was said (the owner, 15 December): each exchange stays, its card answered; Hold to try again
   builds again; the team waits for its computer; every control does its job. Holds are pressed for their real second. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { store } from '../../data/store';
import type { DataProvider, Place, PlacesSource, PlanProgress, TeamPlan } from '../../data';
import { FIRST_RUN_PLAN, boardFirstRunBots } from '../../lab/board-fixtures';
import { on } from '../../core/bus';
import { botsAt, botsThreadKept, botsTyped, mountBotsPart } from './bots';
import { ledger, writeLedger } from './ledger';
import { S } from './chat-state';

const tick = (ms = 40): Promise<void> => new Promise((r) => setTimeout(r, ms));
let box: HTMLElement;
const drafts: string[] = [];
const mount = async (): Promise<void> => {
  box = document.createElement('div'); document.body.replaceChildren(box);
  mountBotsPart(box, { draft: (t) => { drafts.push(t); }, redraw: () => undefined });
  await tick();
};
const said = (): string[] => [...box.querySelectorAll('[data-kit~="Bubble"]')].map((b) => (b.getAttribute('data-kind') === 'user' ? '> ' : '') + (b.textContent ?? ''));
const past = (): string[] => [...box.querySelectorAll('[data-ob-past]')].map((c) => (c.getAttribute('data-ob-past') ?? '') + ': ' + (c.textContent ?? ''));
const click = (sel: string): void => { const el = box.querySelector<HTMLElement>(sel); expect(el, sel).toBeTruthy(); el?.click(); };
/** press and hold a hold control as a person does, for `ms` (the hold is 1 s) */
async function hold(sel: string, ms = 1150): Promise<void> {
  const b = box.querySelector<HTMLElement>(sel); expect(b, sel).toBeTruthy();
  b?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
  await tick(ms);
  b?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 }));
  await tick();
}
type Host = DataProvider & { teamPlans: NonNullable<DataProvider['teamPlans']>; onboarding: NonNullable<DataProvider['onboarding']> };
/* each test's plan has its own hash: what one test's retries noted (team-card's successors) never follows another's plan */
let uid = 0, PLAN: TeamPlan = FIRST_RUN_PLAN;
function host(o: { apply?: (h: string) => Promise<TeamPlan>; retry?: (h: string) => Promise<TeamPlan>; undo?: (h: string) => Promise<TeamPlan>; places?: PlacesSource; setup?: { label: string; done: number; total: number } | null; plans?: TeamPlan[] } = {}): Host {
  const base = boardFirstRunBots(false)(createMockProvider()) as Host;
  const plans = o.plans ?? [PLAN];
  const p: Host = { ...base, onboarding: { ...base.onboarding, propose: () => Promise.resolve(PLAN.hash), ...(o.setup !== undefined ? { setup: store(o.setup) } : {}) },
    teamPlans: { ...base.teamPlans, list: () => Promise.resolve(plans), ...(o.apply ? { apply: o.apply } : {}), ...(o.retry ? { retry: o.retry } : {}), ...(o.undo ? { undo: o.undo } : {}) },
    ...(o.places ? { places: o.places } : {}) };
  setProvider(p);
  return p;
}
const failedPlan = (hash: string, summary: string): TeamPlan => ({ ...FIRST_RUN_PLAN, hash, state: 'failed', report: summary, result: { summary, made: 0, failed: 3, skipped: 0, warnings: [], done: [] } });
const builtPlan = (hash: string): TeamPlan => ({ ...FIRST_RUN_PLAN, hash, retryOf: PLAN.hash, state: 'applied', result: { summary: 'Made kai, moss and iris.', made: 3, failed: 0, skipped: 0, warnings: [], done: ['kai', 'moss', 'iris'].map((n, i) => ({ id: 'a' + String(i), name: n, kind: 'create_bot', state: 'made' as const, target: n, tookMs: 1 })) } });

beforeEach(() => { localStorage.clear(); drafts.length = 0; writeLedger({ sessions: 'done', bots: 'todo' }); PLAN = { ...FIRST_RUN_PLAN, hash: 'p-thread-' + String(++uid) }; });

describe('scene: the thread keeps what was said', { timeout: 20000 }, () => {
  it('every exchange stays, in order, its card answered and no longer a control; the next is added under it; opened again it stands as it was', async () => {
    host({ setup: null });
    botsAt('greet', { goals: [] }); await mount();
    click('[data-ob="greet"] [data-value="what"]'); await tick();
    expect(past()).toEqual(['greet: Build your team now?Tell me what bots are first']);
    click('[data-ob="what"] [data-tiles-act]'); await tick();
    click('.k7-tiles__tile[data-value="Code and reviews"]'); await tick();
    click('[data-ob="goals"] [data-tiles-act]'); await tick();
    click('[data-ob="place"] .k7-ask__choice[data-value="container"]'); await tick();
    click('[data-ob="name"] .k7-ask__choice[data-value="full"]'); await tick(80);
    expect(box.querySelector('[data-ob="team"][data-plan-hash]')).toBeTruthy();
    await hold('[data-ob="team"] [data-value="build"]');
    await vi.waitFor(() => { expect(box.textContent).toContain('kai, moss and iris are ready.'); });
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="reach"]')).toBeTruthy(); }, { timeout: 3000 });
    const thread = said();
    expect(thread).toEqual([
      'Hi again. Same eyes, now with a body.', 'I’m the boopis bot. I make your bots, hand them work, and tell you what it cost. Shall we build your team?',
      '> Tell me what bots are first', 'A bot is a teammate with one job. It works on its own computer, on its own time, and asks you before anything your rules name.', 'Here are three I could make for you:',
      '> Got it', 'So what should your bots work on first?',
      '> Code and reviews', 'Good picks. Your bots need a computer to work on. Where should it be?',
      '> This computer, in a container', 'What should I call you?',
      '> Alex', 'Alex it is. Here’s a small team for code and reviews. Nothing is made until you hold the button.', 'They can also use tools you already work in. Each one asks before it does anything.',
      '> Hold to build this team', 'kai, moss and iris are ready. They’re in your sidebar, under me.',
      'You don’t need this window open to keep up with your bots.']);
    expect(past().map((p) => p.split(':')[0])).toEqual(['greet', 'what', 'goals', 'place', 'name', 'team']);
    for (const c of box.querySelectorAll('[data-ob-past]')) {
      expect(c.querySelector('button, [tabindex="0"]'), 'an answered card is no longer a control').toBeNull();
      expect(c.getAttribute('data-state')).toBe('answered');
    }
    expect(box.querySelector('[data-ob-past="team"]')?.textContent).toContain('Hold to build this team');
    click('[data-ob="reach"] [data-value="done"]'); await tick();
    expect(ledger().bots).toBe('done');
    expect(botsThreadKept({ id: 'boopis' }), 'the part is over and its thread stays').toBe(true);
    /* opened again (the app relaunched: this launch's state is gone): the same thread, at once, nothing arriving */
    Object.assign(S, { past: [], step: 'greet' });
    const had = Element.prototype.animate, animate = vi.fn(function (this: Element, ...a: Parameters<Element['animate']>) { return typeof had === 'function' ? had.apply(this, a) : ({} as Animation); });
    Element.prototype.animate = animate as never;
    await mount(); await tick(80);
    expect(said()).toEqual(thread);
    expect(past().map((p) => p.split(':')[0])).toEqual(['greet', 'what', 'goals', 'place', 'name', 'team', 'reach']);
    expect(animate, 'nothing is played again').not.toHaveBeenCalled();
    Element.prototype.animate = had;
  });
  it('opened again mid-way, the thread so far stands and the step it stopped at is asked under it', async () => {
    host();
    botsAt('greet', { goals: [] }); await mount();
    click('[data-ob="greet"] [data-value="yes"]'); await tick();
    click('.k7-tiles__tile[data-value="Code and reviews"]'); await tick();
    click('[data-ob="goals"] [data-tiles-act]'); await tick();
    const before = said();
    Object.assign(S, { past: [], step: 'greet', goals: [] });
    await mount(); await tick(60);
    expect(said()).toEqual(before);
    expect(box.querySelector('[data-ob="place"]'), 'where bots work, asked again under the thread').toBeTruthy();
    expect(box.querySelector('[data-ob="resume"]'), 'the thread is the answer to where it stopped: no question first').toBeNull();
  });
});

describe('scene: what is said in the chat meanwhile keeps its place', () => {
  it('each exchange remembers how many messages came before it, and drawn again asks to stand after them', async () => {
    host();
    let n = 0;
    const placed: Array<number | undefined> = [];
    const open = async (): Promise<void> => {
      box = document.createElement('div'); document.body.replaceChildren(box);
      mountBotsPart(box, { draft: () => undefined, redraw: () => undefined, count: () => n, place: (el, k) => { placed.push(k); box.append(el); } });
      await tick();
    };
    botsAt('greet', { goals: [] }); await open();
    n = 2;   /* two messages said in the chat while the greeting waited */
    click('[data-ob="greet"] [data-value="yes"]'); await tick();
    expect(placed, 'a new exchange goes at the end').toEqual([undefined]);
    n = 3;
    click('.k7-tiles__tile[data-value="Code and reviews"]'); await tick();
    click('[data-ob="goals"] [data-tiles-act]'); await tick();
    placed.length = 0;
    Object.assign(S, { past: [], step: 'greet', goals: [] });
    await open(); await tick(60);
    expect(placed, 'the goals after the first 2 messages, where bots work after 3').toEqual([2, 3]);
  });
});

describe('scene: Hold to try again', { timeout: 20000 }, () => {
  it('a host that fails twice and then builds: each hold starts the build again, the failed card stays answered, the bots are named at the end', async () => {
    let n = 0;
    const plans: TeamPlan[] = [PLAN];
    let release: () => void = () => undefined;
    const retry = vi.fn((h: string) => new Promise<TeamPlan>((done) => { n++; release = () => { const p = n < 2 ? failedPlan(h + '-' + String(n), 'kai, moss and iris could not be made.') : builtPlan(h + '-' + String(n)); plans.unshift(p); done(p); }; }));
    host({ plans, apply: (h) => { const p = failedPlan(h, 'kai, moss and iris could not be made.'); plans.splice(0, 1, p); return Promise.resolve(p); }, retry });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    await hold('[data-ob="team"] [data-value="build"]');
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="team"][data-plan-state="failed"] [data-value="retry"]')).toBeTruthy(); });
    /* released early, nothing is tried */
    await hold('[data-ob="team"][data-plan-state="failed"] [data-value="retry"]', 300);
    expect(retry).not.toHaveBeenCalled();
    for (const round of [1, 2]) {
      await hold('[data-ob="team"][data-plan-state="failed"] [data-value="retry"]');
      expect(retry).toHaveBeenCalledTimes(round);
      /* within the second: the try is said, and the boopis bot works where you see it */
      const line = box.querySelector('[data-ob-build]');
      expect(line, 'the building state').toBeTruthy();
      expect(line?.hasAttribute('data-working')).toBe(true);
      expect(box.querySelector('[data-ob="team"][data-plan-state="failed"]'), 'the failed card is answered, not offered again while it builds').toBeNull();
      expect(said().filter((s) => s === '> Hold to try again')).toHaveLength(round);
      release(); await tick(80);
      if (round === 1) await vi.waitFor(() => { expect(box.querySelector('[data-ob="team"][data-plan-state="failed"] [data-value="retry"]')).toBeTruthy(); });
    }
    await vi.waitFor(() => { expect(box.textContent).toContain('kai, moss and iris are ready. They’re in your sidebar, under me.'); });
    expect(past().filter((p) => p.startsWith('built: ')).map((p) => p.endsWith('Hold to try again'))).toEqual([true, true]);
  });
  it('a host that refuses the retry: the card says why in its words and stays usable', async () => {
    const plans: TeamPlan[] = [PLAN];
    const retry = vi.fn(() => Promise.reject(new Error('That plan did not fail, so it cannot be tried again.')));
    host({ plans, apply: (h) => { const p = failedPlan(h, 'kai could not be made.'); plans.splice(0, 1, p); return Promise.resolve(p); }, retry });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    await hold('[data-ob="team"] [data-value="build"]');
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="team"][data-plan-state="failed"] [data-value="retry"]')).toBeTruthy(); });
    await hold('[data-ob="team"][data-plan-state="failed"] [data-value="retry"]');
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="team"] [role="alert"]')?.textContent).toContain('That plan did not fail, so it cannot be tried again'); });
    expect(box.querySelector('[data-ob="team"][data-plan-state="failed"] [data-value="retry"]'), 'still usable').toBeTruthy();
    await hold('[data-ob="team"][data-plan-state="failed"] [data-value="retry"]');
    expect(retry).toHaveBeenCalledTimes(2);
  });
  it('the failed card\'s Just you and me takes back what was made and goes on; Next goes on where nothing was left', async () => {
    const plans: TeamPlan[] = [PLAN];
    const undo = vi.fn(() => Promise.resolve(PLAN));
    const partly: TeamPlan = { ...failedPlan(PLAN.hash, 'Made kai. moss could not be made.'), result: { summary: 'Made kai. moss could not be made.', made: 1, failed: 1, skipped: 0, warnings: [], done: [{ id: 'a0', name: 'kai', kind: 'create_bot', state: 'made', target: 'kai', tookMs: 1 }] } };
    host({ plans, apply: () => { plans.splice(0, 1, partly); return Promise.resolve(partly); }, undo });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    await hold('[data-ob="team"] [data-value="build"]');
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="team"][data-plan-state="failed"]')).toBeTruthy(); });
    S.made = ['kai'];
    click('[data-ob="team"][data-plan-state="failed"] [data-value="alone"]'); await tick(80);
    expect(undo).toHaveBeenCalledWith(PLAN.hash);
    expect(box.textContent).toContain('You and me, then. Make a bot any time with +.');
    PLAN = { ...FIRST_RUN_PLAN, hash: PLAN.hash + '-b' };
    const nothing: TeamPlan = { ...failedPlan(PLAN.hash, ''), nothingLeft: true };
    const plans2: TeamPlan[] = [PLAN];
    host({ plans: plans2, apply: () => { plans2.splice(0, 1, nothing); return Promise.resolve(nothing); } });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    await hold('[data-ob="team"] [data-value="build"]');
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="team"] [data-value="onward"]')).toBeTruthy(); });
    click('[data-ob="team"] [data-value="onward"]'); await tick(80);
    expect(said()).toContain('> Next');
  });
});

describe('scene: a long build reads as alive and says where it is', { timeout: 20000 }, () => {
  it('while the team builds: the bot\'s line at work with its count, and each row as the host tells it (making, made, failed with its reason)', async () => {
    let tell: (e: PlanProgress) => void = () => undefined, finish: (p: TeamPlan) => void = () => undefined;
    const h = host({ apply: () => new Promise<TeamPlan>((done) => { finish = done; }) });
    setProvider({ ...h, teamPlans: { ...h.teamPlans, progress: (fn) => { tell = fn; return () => undefined; } } });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    await hold('[data-ob="team"] [data-value="build"]');
    const rows = (): string[] => [...box.querySelectorAll('[data-ob-building] [data-kit-part~="PlanRow"]')].map((r) => (['kai', 'moss', 'iris'].find((n) => (r.textContent ?? '').includes(n)) ?? '?') + ':' + (r.getAttribute('data-state') ?? 'left'));
    expect(box.querySelector('[data-ob-build]')?.hasAttribute('data-working')).toBe(true);
    expect(rows()).toEqual(['kai:left', 'moss:left', 'iris:left']);
    tell({ hash: PLAN.hash, id: 'a0', index: 0, target: 'kai', state: 'making' }); await tick();
    expect(box.querySelector('[data-ob-build] .k7-status__phrase')?.textContent).toBe('Making kai');
    tell({ hash: PLAN.hash, id: 'a0', index: 0, target: 'kai', state: 'made' });
    tell({ hash: PLAN.hash, id: 'a1', index: 1, target: 'moss', state: 'failed', reason: 'boopis could not finish setting up that bot.' });
    tell({ hash: PLAN.hash, id: 'a2', index: 2, target: 'iris', state: 'making' }); await tick();
    expect(rows()).toEqual(['kai:made', 'moss:failed', 'iris:making']);
    expect(box.querySelector('[data-ob-building]')?.textContent).toContain('boopis could not finish setting up that bot.');
    expect(box.querySelector('[data-ob-build] .k7-status__phrase')?.textContent).toBe('Making iris');
    expect(box.querySelector('[data-ob-building] [data-value="build"]'), 'nothing to hold while it builds').toBeNull();
    finish(builtPlan(PLAN.hash)); await vi.waitFor(() => { expect(box.textContent).toContain('kai, moss and iris are ready.'); });
  });
});

describe('scene: every other control does its job', { timeout: 20000 }, () => {
  it('Something else takes the name typed in the composer; Change it puts the change in the composer for the boopis bot', async () => {
    const h = host();
    const answer = vi.spyOn(h.onboarding, 'answer');
    botsAt('name', { you: 'Later', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    expect(botsTyped('boopis', 'Sam'), 'nothing typed is taken before Something else').toBe(false);
    click('[data-ob="name"] .k7-ask__choice[data-value="else"]'); await tick();
    expect(drafts).toEqual(['']);
    expect(box.querySelector('[data-ob="name"]')?.textContent).toContain('Type it below and press Enter.');
    expect(botsTyped('kai', 'Sam'), 'only the boopis bot\'s chat').toBe(false);
    expect(botsTyped('boopis', 'Sam')).toBe(true); await tick(80);
    expect(answer).toHaveBeenCalledWith('name', 'Sam');
    expect(said()).toContain('> Sam');
    expect(past().pop()).toBe('name: What should I call you?Sam');
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="team"] [data-value="change"]')).toBeTruthy(); });
    click('[data-ob="team"] [data-value="change"]');
    expect(drafts.pop()).toBe('Change the team: ');
  });
  it('the connector\'s Add opens Connectors; Show me opens Sessions; Skip ends the part; Undo takes the team back', async () => {
    const undo = vi.fn(() => Promise.resolve(PLAN));
    host({ undo });
    const seen: string[] = [];
    const offs = [on('hx:open-settings', (d) => { seen.push('settings:' + String((d as { section?: string }).section)); }), on('hx:state', (d) => { seen.push('state:' + String((d as { tab?: string }).tab)); })];
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(60);
    click('[data-ob="connector"] [data-ob-act="connector"]');
    await hold('[data-ob="team"] [data-value="build"]');
    await vi.waitFor(() => { expect(box.querySelector('[data-ob-act="undo"]')).toBeTruthy(); });
    click('[data-ob-act="undo"]'); await tick();
    expect(undo).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => { expect(box.querySelector('[data-ob="reach"]')).toBeTruthy(); }, { timeout: 3000 });
    click('[data-ob="reach"] [data-ob-act="dock"]');
    click('[data-ob="reach"] [data-value="skip"]'); await tick();
    expect(seen).toEqual(['settings:connectors', 'state:session']);
    expect(ledger().bots).toBe('done');
    expect(past().pop()).toBe('reach: Keeping up without this windowSkip');
    for (const f of offs) f();
  });
});

describe('scene: the team waits for the computer it will work on', { timeout: 20000 }, () => {
  const placeOf = (state: string, reason: string | null = null): Place => ({ id: 'box', kind: 'container', label: 'This computer', hint: '', state, reason, bots: [] });
  function places(state: string, reason: string | null = null): { src: PlacesSource; list: ReturnType<typeof store<Place[]>>; install: ReturnType<typeof vi.fn> } {
    const list = store<Place[]>([placeOf(state, reason)]), install = vi.fn(() => Promise.resolve());
    return { src: { list, refresh: () => Promise.resolve(), installRuntime: install, checkRuntime: () => Promise.resolve() } as unknown as PlacesSource, list, install };
  }
  it('while the computer is set up the hold is offered at once; built, the bots work here for now; once the host moved them, one quiet line says so', async () => {
    const pl = places('downloading');
    host({ places: pl.src, setup: { label: 'Getting the container', done: 1.2e9, total: 3.8e9 } });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); S.placeId = 'box'; await mount(); await tick(80);
    expect(box.querySelector('[data-ob="team"] [data-value="build"]'), 'the hold, without waiting for the computer').toBeTruthy();
    pl.list.set([{ ...placeOf('downloading'), waiting: ['kai', 'moss', 'iris'] }]); await tick();
    await hold('[data-ob="team"] [data-value="build"]');
    await vi.waitFor(() => { expect(box.textContent).toContain('They work on this computer for now and move to their container once it’s ready.'); });
    expect(box.textContent).not.toContain('moved to');
    pl.list.set([{ ...placeOf('ready'), waiting: [] }]); await tick(80);
    const notes = [...box.querySelectorAll('[data-kit~="SystemLine"]')].map((n) => n.textContent ?? '');
    expect(notes.filter((n) => n.includes('kai, moss and iris moved to their container.')), 'one quiet line').toHaveLength(1);
    pl.list.set([{ ...placeOf('ready'), waiting: [] }]); await tick(80);
    expect([...box.querySelectorAll('[data-kit~="SystemLine"]')].filter((n) => (n.textContent ?? '').includes('moved to'))).toHaveLength(1);
  });
  it('a computer whose setup failed: the card says so in the host\'s words, Set it up again asks the host, and the hold is still there', async () => {
    const pl = places('install_failed', 'Docker could not be installed.');
    host({ places: pl.src, setup: null });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); S.placeId = 'box'; await mount(); await tick(80);
    const card = box.querySelector('[data-ob="team"][data-plan-hash]');
    expect(card?.textContent).toContain('The computer could not be set up: Docker could not be installed.');
    expect(card?.querySelector('[data-value="build"]')).toBeTruthy();
    click('[data-ob="team"] [data-value="setup-again"]'); await tick();
    expect(pl.install).toHaveBeenCalled();
  });
  it('a place answered with no setup to wait for (Later): the hold is there', async () => {
    host({ setup: null });
    botsAt('team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'], plan: null }); await mount(); await tick(80);
    expect(box.querySelector('[data-ob="team"] [data-value="build"]')).toBeTruthy();
  });
});
