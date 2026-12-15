// @vitest-environment jsdom
/* The ledger's screens (ONBOARDING.md "The ledger"; boards O-X01, O-X03): picking up where the first run stopped, on a setup page, the
   canvas and the boopis bot's chat, and the one page a returning user gets. No part starts in this file, so each is "from an earlier launch". */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runFirstRun } from './setup';
import { TRY_DRAFT } from './try-it';
import { firstReader } from './try-reader';
import { loadFeedforward } from '../../core/settings';
import type { ReadRequest } from '../../data/feedforward-types';
import { ledger, markSetup, olderRecord, saveAnswers, savedStep, saveStep, setupMark, VERSION, writeLedger } from './ledger';
import { refreshPlanTitle, resumeLines, returningPage } from './ledger-pages';
import { LIST_MS, returningOf } from './returning';
import type { ProvidersBridge } from '../../host/providers-bridge';
import { botsAt, mountBotsPart } from './bots';
import { AT_MODELS, DONE, FOUND, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../lab/onboarding-fixtures';
import { boardFirstRunBots, FIRST_RUN_PLAN } from '../../lab/board-fixtures';
import { createMockProvider } from '../../data/mock-provider';
import { canvasResume, firstRunStep, tour } from '../session/new';
import { launchCanvas } from '../session/s0';
import { setProvider } from '../../data';
import type { DataProvider, TeamPlan } from '../../data';
import type { LaunchView } from '../session/s0';
import type { WindowControls } from '../../host/window-controls';

const plan = (title: string, hash = 'p-crew'): TeamPlan => ({ hash, title, state: 'applied' } as TeamPlan);
const plansOf = (list: TeamPlan[]): DataProvider => ({ teamPlans: { list: () => Promise.resolve([...list]) } } as unknown as DataProvider);
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await tick(100); };
const controls: WindowControls = { attach: () => () => undefined } as unknown as WindowControls;
const press = (sel: string): void => { document.querySelector<HTMLElement>(sel)?.click(); };
const title = (): string => document.querySelector('#k7-setup-title')?.textContent ?? '';
const open = (o: Parameters<typeof runFirstRun>[2] = {}): void => { void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates(FOUND)), signins: signinsFor(), windowControls: controls, ...o }); };
beforeEach(() => { tour.beat = 0; tour.done = true; });   /* the walk through Sessions is tested on its own (tour.test.ts) */
beforeEach(() => { document.body.replaceChildren(); localStorage.clear(); canvasResume.asked = false; canvasResume.later = false; });
afterEach(() => { document.body.replaceChildren(); });

/* first: a setup page that opens the app starts the parts in this launch, after which the canvas no longer asks */
describe('scene: O-X01 on the canvas', () => {
  const V: LaunchView = { folder: 'boopis', model: 'opus', effort: 'Default', effortTicks: 3, careful: 'auto_edits', fellBack: false, worktree: true, waiting: [] };
  it('a Sessions part from an earlier launch asks first; once answered it is the part again, and Finish later keeps the canvas plain', () => {
    setProvider({ onboarding: { answer: () => Promise.resolve() } } as unknown as DataProvider);
    writeLedger({ sessions: 'careful', bots: 'todo' });
    const f = firstRunStep(V, { count: 3 });
    expect(f).toEqual({ step: 'resume', lede: 'Next: how careful sessions should be, then your bots.' });
    saveAnswers({ model: 'Claude', name: 'Alex' });
    expect(firstRunStep(V, { count: 3 })?.lines, 'the receipt is the same lines as the other surfaces').toEqual(['Connected: Claude', 'Name: Alex']);
    expect(launchCanvas({ ...V, firstRun: firstRunStep(V, { count: 3 }) }, { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }).querySelector('.ss-new__resume')?.textContent).toContain('Connected: ClaudeName: Alex');
    localStorage.clear(); writeLedger({ sessions: 'careful', bots: 'todo' });
    const seen: string[] = [];
    const c = launchCanvas({ ...V, firstRun: f }, { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined, firstRun: (w) => { seen.push(w); } });
    expect(c.querySelector('.ss-new__h')?.textContent).toBe('Pick up where we left off?');
    for (const b of c.querySelectorAll<HTMLElement>('.ss-new__resume [data-first]')) b.click();
    expect(seen).toEqual(['pickup', 'again', 'finish']);
    canvasResume.asked = true;
    expect(firstRunStep(V, { count: 3 })).toEqual({ step: 'careful' });
    canvasResume.later = true;
    expect(firstRunStep(V, { count: 3 })).toBeNull();
  });
});

describe('scene: O-X01 on a setup page', { timeout: 15000 }, () => {
  it('says what is connected and what comes next, with Pick up, Start again and Finish later', async () => {
    markSetup('started'); saveAnswers({ model: 'Claude' });
    open({ later: new Set(['drafts']), guided: true });
    await flush();
    expect(title()).toBe('Pick up where we left off?');
    expect(document.querySelector('.k7-setup__lede')?.textContent).toBe('Your model is connected. Next: Try it, then sessions and your bots.');
    expect(document.querySelector('.hx-fr__rcpts')?.textContent).toBe('Connected: Claude');
    expect([...document.querySelectorAll('[data-setup]')].map((b) => b.textContent?.trim())).toEqual(['Pick up', 'Start again', 'Finish later']);
  });
  it('adds the plan and the name once each has been chosen, and nothing for what is not', async () => {
    setProvider(plansOf([plan('A small crew')]));
    markSetup('started'); saveAnswers({ model: 'Claude', planHash: 'p-crew', name: 'Alex' });
    open({ later: new Set(['drafts']), guided: true });
    await flush();
    expect([...document.querySelectorAll('.hx-fr__rcpts .k7-step__text')].map((t) => t.textContent)).toEqual(['Connected: Claude', 'Plan: A small crew', 'Name: Alex']);
    expect(resumeLines({ model: 'Claude', name: null, planHash: null }), 'unchosen items are absent, not placeholders').toEqual(['Connected: Claude']);
    expect(resumeLines({ planHash: 'p-crew' }), 'the plan is read from the host by its hash').toEqual(['Plan: A small crew']);
  });
  it('names the plan as the host calls it now: a rename shows, and a plan that is gone leaves the line out', async () => {
    const list = [plan('A small crew', 'p-rename')];
    setProvider(plansOf(list));
    expect(await refreshPlanTitle({ planHash: 'p-rename' })).toBe(true);
    expect(await refreshPlanTitle({ planHash: 'p-rename' }), 'nothing changed: nothing to draw again').toBe(false);
    list[0] = plan('The release crew', 'p-rename');
    expect(await refreshPlanTitle({ planHash: 'p-rename' })).toBe(true);
    expect(resumeLines({ model: 'Claude', planHash: 'p-rename' })).toEqual(['Connected: Claude', 'Plan: The release crew']);
    list.splice(0, 1, { ...plan('The release crew', 'p-rename'), successor: 'p-rename-2' }, { ...plan('The crew, again', 'p-rename-2'), hash: 'p-rename-2', retryOf: 'p-rename' });
    expect(await refreshPlanTitle({ planHash: 'p-rename' }), 'a plan that was tried again is named by the plan that tried it').toBe(true);
    expect(resumeLines({ planHash: 'p-rename' })).toEqual(['Plan: The crew, again']);
    list.length = 0;
    expect(await refreshPlanTitle({ planHash: 'p-rename' })).toBe(true);
    expect(resumeLines({ model: 'Claude', planHash: 'p-rename' }), 'no such plan any more: no Plan line, no placeholder').toEqual(['Connected: Claude']);
  });
  it('on the canvas and the setup page the receipt follows a rename; the chat reads the host as it draws', async () => {
    const list = [plan('The release crew')];
    setProvider(plansOf(list));
    markSetup('started'); writeLedger({ sessions: 'careful', bots: 'todo' }); saveAnswers({ model: 'Claude', planHash: 'p-crew', name: 'Alex' });
    await refreshPlanTitle({ planHash: 'p-crew' });
    expect(firstRunStep({ folder: null, model: 'opus' }, null)?.lines, 'the canvas').toEqual(['Connected: Claude', 'Plan: The release crew', 'Name: Alex']);
    list[0] = plan('The crew, renamed');
    open({ later: new Set(['drafts']), guided: true });
    await flush();
    expect([...document.querySelectorAll('.hx-fr__rcpts .k7-step__text')].map((t) => t.textContent), 'the setup page draws again with the new name').toContain('Plan: The crew, renamed');
  });
  it('a plan the owner undid drops off the receipt, like a deleted one: the setup page and the canvas', async () => {
    const list: TeamPlan[] = [plan('A small crew', 'p-undo')];
    setProvider(plansOf(list));
    markSetup('started'); writeLedger({ sessions: 'careful', bots: 'todo' }); saveAnswers({ model: 'Claude', planHash: 'p-undo', name: 'Alex' });
    await refreshPlanTitle({ planHash: 'p-undo' });
    expect(firstRunStep({ folder: null, model: 'opus' }, null)?.lines).toEqual(['Connected: Claude', 'Plan: A small crew', 'Name: Alex']);
    list.push({ ...plan('Undo: A small crew', 'p-way-back'), state: 'proposed', undoes: 'p-undo' });
    expect(await refreshPlanTitle({ planHash: 'p-undo' }), 'a way back that is only proposed has not undone it').toBe(false);
    list[1] = { ...plan('Undo: A small crew', 'p-way-back'), undoes: 'p-undo' };
    expect(await refreshPlanTitle({ planHash: 'p-undo' }), 'the way back was taken: nothing to draw but the line gone').toBe(true);
    expect(firstRunStep({ folder: null, model: 'opus' }, null)?.lines, 'the canvas').toEqual(['Connected: Claude', 'Name: Alex']);
    open({ later: new Set(['drafts']), guided: true });
    await flush();
    expect([...document.querySelectorAll('.hx-fr__rcpts .k7-step__text')].map((t) => t.textContent), 'the setup page').toEqual(['Connected: Claude', 'Name: Alex']);
  });
  it('before a model, no receipt and no bots promised where the bot\'s part does not follow', async () => {
    markSetup('started');
    open();
    await flush();
    expect(document.querySelector('.k7-setup__lede')?.textContent).toBe('Next: a model, then you can start.');
    expect(document.querySelector('.hx-fr__rcpts')).toBeNull();
  });
  it('Start again shows the welcome; Finish later opens the app and asks again next launch', async () => {
    markSetup('started');
    open();
    await flush();
    press('[data-setup="again"]'); await flush();
    expect(title()).toBe('Hi, I’m boopis');
    document.body.replaceChildren();
    open();
    await flush();
    press('[data-setup="later"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(setupMark()).toBe('started');
    expect(ledger().sessions, 'the canvas does not ask how careful before setup is through').toBe('skipped');
  });
});

describe('scene: O-X03, a returning user', { timeout: 15000 }, () => {
  it('receipts for what was found, the one new thing, Show me opens Try it', async () => {
    open({ later: new Set(['drafts']), returning: { models: ['Claude', 'ChatGPT'], bots: 4, sessions: 12 } });
    await flush();
    expect(title()).toBe('Welcome to the new boopis');
    expect([...document.querySelectorAll('.hx-fr__rcpts .k7-step__text')].map((t) => t.textContent)).toEqual(['Models: Claude and ChatGPT, as before', 'Settings boopis needs: already set', 'Your 4 bots and 12 sessions: all here']);
    expect(document.querySelector('[data-fr-new]')?.textContent).toBe('I read what you write before you send it.And mark what I’d otherwise ask you later.');
    expect(document.querySelector('.k7-setup__skip')?.textContent?.trim()).toBe('Turn it off');
    press('[data-setup="show"]'); await flush();
    expect(title()).toBe('One thing boopis does differently');
  });
  it('says only what is there, and starts no part', async () => {
    expect(returningPage({ models: [], bots: 1, sessions: 0 }).bodyHTML).toContain('Your 1 bot: all here');
    open({ later: new Set(['drafts']), returning: { models: ['Claude'], bots: 0, sessions: 0 } });
    await flush();
    press('[data-setup="keep"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(localStorage.getItem('hx.v7.onboarding'), 'seen: the page does not come back').not.toBeNull();
    expect(ledger()).toEqual({ sessions: 'done', bots: 'done' });
  });
});

describe('scene: O-X03 once, for an upgrade with an older record', { timeout: 15000 }, () => {
  const provider = (later = true): DataProvider => ({ info: { later: later ? new Set(['drafts']) : new Set() }, bots: { snapshot: () => ({ bots: [{ id: 'boopis' }, { id: 'kai' }], threads: {} }) }, sessions: { list: { get: () => [1, 2, 3] } } }) as unknown as DataProvider;
  const old = (extra: Record<string, unknown> = {}): void => { localStorage.setItem('hx.v7.onboarding', JSON.stringify({ v: 1, version: 3, sessions: 'done', bots: 'done', ...extra })); };
  it('an older record is shown the page, a record of this version or a fresh install with nothing found is not', async () => {
    old();
    expect(olderRecord()).toBe(true);
    expect(await returningOf(provider(), null)).toEqual({ models: [], bots: 1, sessions: 3 });
    expect(await returningOf(provider(false), null), 'still needs reading drafts').toBeNull();
    localStorage.clear();
    expect(olderRecord(), 'no record is not an older one').toBe(false);
    expect(await returningOf({ ...provider(), bots: { snapshot: () => ({ bots: [{ id: 'boopis' }], threads: {} }) }, sessions: { list: { get: () => [] } } } as unknown as DataProvider, null), 'a fresh install keeps the first run').toBeNull();
    writeLedger({ sessions: 'careful', bots: 'todo' });
    expect(JSON.parse(localStorage.getItem('hx.v7.onboarding') ?? '{}').version, 'a record this build starts is born stamped').toBe(VERSION);
    expect(await returningOf(provider(), null)).toBeNull();
  });
  it('an older record with nothing to welcome back is stamped, so it is not asked again; the sign-ins are waited for at most LIST_MS', async () => {
    old();
    const empty = { ...provider(), bots: { snapshot: () => ({ bots: [{ id: 'boopis' }], threads: {} }) }, sessions: { list: { get: () => [] } } } as unknown as DataProvider;
    const t0 = Date.now();
    expect(await returningOf(empty, { list: () => new Promise(() => undefined) } as unknown as ProvidersBridge)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(LIST_MS + 1000);
    expect(olderRecord()).toBe(false);
  });
  it('opening the page stamps the record: it never comes back, whatever the answer, and what setup and the parts said stands', async () => {
    old({ setup: 'skipped', sessions: 'careful', bots: 'todo' });
    open({ later: new Set(['drafts']), returning: { models: ['Claude'], bots: 1, sessions: 3 } });
    await flush();
    expect(title(), 'a skipped setup does not hide it').toBe('Welcome to the new boopis');
    expect(JSON.parse(localStorage.getItem('hx.v7.onboarding') ?? '{}').version, 'stamped as it opens').toBe(VERSION);
    expect(olderRecord()).toBe(false);
    expect(await returningOf(provider(), null)).toBeNull();
    press('[data-setup="off"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(setupMark(), 'setup stays skipped').toBe('skipped');
    expect(ledger(), 'the parts are as they were').toEqual({ sessions: 'careful', bots: 'todo' });
  });
  it('an older record keeps its version through other writes until the page has been shown', () => {
    old();
    writeLedger({ sessions: 'ready' });
    expect(olderRecord()).toBe(true);
  });
});

describe('scene: O-X01 in the boopis bot\'s chat', () => {
  it('the part stopped beyond its greeting asks to pick up; Pick up goes on at that step with the answers given', async () => {
    const answered: string[] = [];
    setProvider({ onboarding: { answer: (k: string) => { answered.push(k); return Promise.resolve(); }, places: () => Promise.resolve([{ id: 'container', label: 'This computer, in a container', hint: 'recommended' }]), names: () => Promise.resolve({ full: null, login: null }), setup: { get: () => null, subscribe: () => () => undefined }, connector: () => Promise.resolve(null), propose: () => new Promise(() => undefined) }, teamPlans: { list: () => Promise.resolve([plan('A small crew')]), subscribe: () => () => undefined }, bots: { snapshot: () => ({ bots: [], threads: {} }), subscribe: () => () => undefined } } as unknown as DataProvider);
    botsAt('greet', { resume: true });
    saveStep('place', { you: 'Code and reviews', goals: ['Code and reviews'], model: 'Claude', planHash: 'p-crew', name: 'Alex' });
    writeLedger({ bots: 'todo' });
    const box = document.createElement('div'); document.body.append(box);
    mountBotsPart(box, { draft: () => undefined, redraw: () => undefined });
    await flush();
    expect(box.querySelector('[data-ob="resume"]')?.textContent).toContain('Pick up where we left off?');
    expect([...box.querySelectorAll('.hx-fr__rcpts .k7-step__text')].map((t) => t.textContent), 'the same receipt: the model, the plan and the name once chosen').toEqual(['Connected: Claude', 'Plan: A small crew', 'Name: Alex']);
    box.querySelector<HTMLElement>('[data-ob="resume"] .k7-ask__choice[data-value="pickup"]')?.click();
    await flush();
    expect(box.querySelector('[data-ob="place"]'), 'where bots work, with the goals kept').toBeTruthy();
    expect(savedStep()).toBe('place');
  });
  it('a step `rules` an earlier build saved resumes as the team where nothing was built, and as built where it was (the step is gone)', async () => {
    const pick = async (planHash: string | null): Promise<HTMLElement> => {
      document.body.replaceChildren(); localStorage.clear();
      setProvider(boardFirstRunBots(false)(createMockProvider()));
      botsAt('greet', { resume: true });
      saveStep('rules', { you: 'Hold to build this team', goals: ['Code and reviews'], model: 'Claude', plan: FIRST_RUN_PLAN.hash, planHash, name: 'Alex' });
      writeLedger({ bots: 'todo' });
      const box = document.createElement('div'); document.body.append(box);
      mountBotsPart(box, { draft: () => undefined, redraw: () => undefined });
      await flush();
      expect(box.querySelector('[data-ob="resume"]'), 'it is asked to pick up').toBeTruthy();
      box.querySelector<HTMLElement>('[data-ob="resume"] .k7-ask__choice[data-value="pickup"]')?.click();
      await flush();
      return box;
    };
    const team = await pick(null);
    expect(savedStep()).toBe('team');
    expect(team.querySelector('[data-ob="team"][data-plan-hash="' + FIRST_RUN_PLAN.hash + '"]'), 'the plan, to hold again').toBeTruthy();
    expect(team.querySelector('[data-kit~="Bubble"][data-kind="user"]')?.textContent).toBe('Alex');
    const built = await pick(FIRST_RUN_PLAN.hash);
    expect(savedStep()).not.toBe('rules');
    expect(built.querySelector('[data-ob="rules"]')).toBeNull();
    expect(built.textContent).toContain('ready');
  });
  it('a plan the owner undid is not in the chat\'s receipt either', async () => {
    const answered: string[] = [];
    setProvider({ onboarding: { answer: (k: string) => { answered.push(k); return Promise.resolve(); }, places: () => Promise.resolve([{ id: 'container', label: 'This computer, in a container', hint: 'recommended' }]), names: () => Promise.resolve({ full: null, login: null }), setup: { get: () => null, subscribe: () => () => undefined }, connector: () => Promise.resolve(null), propose: () => new Promise(() => undefined) }, teamPlans: { list: () => Promise.resolve([plan('A small crew', 'p-undo'), { ...plan('Undo', 'p-way-back'), undoes: 'p-undo' }]), subscribe: () => () => undefined }, bots: { snapshot: () => ({ bots: [], threads: {} }), subscribe: () => () => undefined } } as unknown as DataProvider);
    botsAt('greet', { resume: true });
    saveStep('place', { you: 'Code and reviews', goals: ['Code and reviews'], model: 'Claude', planHash: 'p-undo', name: 'Alex' });
    writeLedger({ bots: 'todo' });
    const box = document.createElement('div'); document.body.append(box);
    mountBotsPart(box, { draft: () => undefined, redraw: () => undefined });
    await flush();
    expect([...box.querySelectorAll('.hx-fr__rcpts .k7-step__text')].map((t) => t.textContent)).toEqual(['Connected: Claude', 'Name: Alex']);
  });
});

describe('scene: O-X03 writes the reading setting', { timeout: 15000 }, () => {
  it('Turn it off turns reading off; Keep it on keeps it on; neither replays setup or starts a part', async () => {
    open({ later: new Set(['drafts']), returning: { models: ['Claude'], bots: 2, sessions: 1 } });
    await flush();
    press('[data-setup="off"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
    expect(loadFeedforward().on).toBe(false);
    expect(ledger()).toEqual({ sessions: 'done', bots: 'done' });
    expect(setupMark()).toBe('none');
    open({ later: new Set(['drafts']), returning: { models: ['Claude'], bots: 2, sessions: 1 } });
    await flush();
    press('[data-setup="keep"]'); await flush();
    expect(loadFeedforward().on).toBe(true);
  });
  it('Show me opens Try it with the app\'s reader where it has one', async () => {
    const drafts: string[] = [];
    open({ later: new Set(['drafts']), returning: { models: ['Claude'], bots: 2, sessions: 1 }, reader: () => Promise.resolve({ model: true, read: (r) => { drafts.push(r.draft); return Promise.reject(new Error('down')); } }) });
    await flush();
    press('[data-setup="show"]'); await flush();
    expect(document.querySelector('[data-fr-try] .k7-composer__text')).not.toBeNull();
    press('[data-setup="skip-try"]'); await flush();
    expect(document.querySelector('.hx-first-run')).toBeNull();
  });
});

describe('Try it\'s reader', () => {
  it('none without `drafts`; with it, the provider\'s read, and whether a model answers the draft', async () => {
    const reqs: ReadRequest[] = [];
    const p = { info: { later: new Set(['drafts']) }, feedforward: { read: (r: ReadRequest) => { reqs.push(r); return Promise.resolve({ rev: 1, stale: false, marks: [], assumptions: [], level: null }); } } } as unknown as DataProvider;
    expect(await firstReader({ ...p, info: { later: new Set() } } as unknown as DataProvider)).toBeNull();
    setProvider({ details: { governance: { get: () => ({ smart: false, model: 'prov/m' }) }, choices: { get: () => [{ value: 'prov/m', provider: 'prov', model: 'm', providerName: 'Prov' }] } } } as unknown as DataProvider);
    const r = await firstReader(p);
    expect(r?.model).toBe(true);
    await r!.read({ sessionId: null, draftId: 'd', rev: 1, draft: TRY_DRAFT, cursor: 0, prior: [], answering: { provider: 'prov', model: 'm' }, governed: false });
    expect(reqs).toHaveLength(1);
    setProvider({ details: { governance: { get: () => ({ smart: false, model: '' }) }, choices: { get: () => [] } } } as unknown as DataProvider);
    expect((await firstReader(p))?.model, 'no model: the recording').toBe(false);
  });
});
