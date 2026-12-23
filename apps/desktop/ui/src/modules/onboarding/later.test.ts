// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { on } from '../../core/bus';
import type { DataProvider, TeamPlan } from '../../data';
import { boardFirstRunBots, FIRST_RUN_PLAN } from '../../lab/board-fixtures';
import { handoffClock, canvasResume, mountNew, tour } from '../session/new';
import type { LaunchView } from '../session/s0';
import { botHidden, botsAt, mountBotsPart, startBotsPart } from './bots';
import { S } from './chat-state';
import { ledger, meetBoopis, metBoopis, saveStep, startParts, writeLedger } from './ledger';
import { installLock, lockHold, syncLock } from './lock';

const V: LaunchView = { folder: null, model: 'opus', effort: null, effortTicks: 0, careful: 'supervised', fellBack: false, waiting: [] } as unknown as LaunchView;
const SHELL = '<div id="hx-app"><header id="hx-chrome"><div class="k7-chrome__start"><button id="hx-btn-left"></button></div><div class="k7-chrome__centre"></div><div class="k7-chrome__end"><button id="hx-btn-search"></button><span class="k7-chrome__wc"></span></div></header>' +
  '<div id="hx-seg"><button id="hx-tab-session"></button></div><button id="hx-btn-new"></button><div id="hx-sidebar-list"></div><div id="hx-foot"></div><section id="hx-view-session"></section>' +
  '<section id="hx-view-bots" class="hx-view is-active"><div id="log"><div id="box"></div></div></section></div>';
const app = (): HTMLElement => document.getElementById('hx-app') as HTMLElement;
const box = (): HTMLElement => document.getElementById('box') as HTMLElement;
const locked = (): string | null => app().getAttribute('data-first-run');
const wait = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => undefined);
const openBots = async (): Promise<void> => {
  const b = document.createElement('div'); b.id = 'box'; box().replaceWith(b);
  mountBotsPart(b, { ask: () => undefined, redraw: () => undefined });
  await wait(1600);
};
const answer = async (card: string, value: string): Promise<void> => { box().querySelector<HTMLElement>('[data-ob="' + card + '"] [data-value="' + value + '"]')?.click(); await wait(60); };
const canvas = (): HTMLElement => {
  const root = document.getElementById('hx-view-session') as HTMLElement;
  const screen = mountNew(root, { actions: { folder: () => undefined, model: () => undefined, effort: () => undefined, careful: () => undefined }, send: () => true, redraw: () => { screen.show(V); } });
  screen.show(V);
  return root;
};
const head = (root: HTMLElement): string => root.querySelector('.ss-new__h')?.textContent ?? '';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear(); lockHold.off = false; handoffClock.due = false; canvasResume.asked = false; tour.beat = 0; tour.done = false;
  document.body.innerHTML = SHELL;
  setProvider(boardFirstRunBots(false)(createMockProvider()));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 40, 40));
  botsAt('greet');
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('scene: Later holds across a relaunch', () => {
  it('opening Bots brings the greeting back and locks nothing; only the person\'s own answer starts the part', async () => {
    writeLedger({ sessions: 'done', bots: 'later' });
    installLock(); syncLock();
    await openBots();
    expect(box().querySelector('[data-ob="greet"]'), 'the greeting and its card').toBeTruthy();
    expect(ledger().bots).toBe('later');
    expect(locked()).toBeNull();
    expect(document.querySelectorAll('[inert]').length).toBe(0);
    await openBots();
    expect(box().querySelector('[data-ob="greet"]'), 'opened again in this launch: the card, not the mark once more').toBeTruthy();
    await answer('greet', 'yes');
    expect(ledger().bots).toBe('todo');
    expect(locked()).toBe('bots');
  });
  it('Bots opened before anything was asked of it (setup skipped, the window closed) locks nothing either', async () => {
    localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' });
    installLock(); syncLock();
    await openBots();
    expect(metBoopis()).toBe(true);
    expect(locked()).toBeNull();
  });
});

describe('scene: a failed build in a later launch', () => {
  it('the bot it could not finish is not shown as one of the bots', async () => {
    const base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { teamPlans: NonNullable<DataProvider['teamPlans']> };
    const failed: TeamPlan = { ...FIRST_RUN_PLAN, hash: 'p-half', state: 'failed', result: { summary: 'kai could not be made.', made: 0, failed: 1, skipped: 0, warnings: [], done: [{ id: 'a0', name: 'kai', kind: 'create_bot', state: 'failed', target: 'kai', tookMs: 1 }] } };
    setProvider({ ...base, teamPlans: { ...base.teamPlans, list: () => Promise.resolve([failed]) } });
    writeLedger({ sessions: 'done', bots: 'todo' }); meetBoopis();
    botsAt('greet', { past: [{ step: 'team', you: 'Sam', lines: ['Sam it is.'] }] });
    saveStep('built', { you: 'Hold to build this team', plan: 'p-half' });
    S.past = [];
    expect(botHidden({ id: 'kai', name: 'kai' })).toBe(false);
    await openBots();
    expect(box().querySelector('[data-ob="team"][data-plan-state="failed"]')).toBeTruthy();
    expect(botHidden({ id: 'kai', name: 'kai' })).toBe(true);
  });
});

describe('scene: the hand-off\'s line', () => {
  it('does not outlive the hand-off: Sessions behind the open Bots is the plain new session', async () => {
    startParts(false); handoffClock.due = true; canvasResume.asked = true; tour.done = true; writeLedger({ sessions: 'ready' });
    const off = on('hx:onboarding-bots', () => { startBotsPart(); });
    const root = canvas(); await wait(500);
    expect(head(root)).toBe('One more thing: your bots');
    await wait(8000); off();
    expect(ledger()).toEqual({ sessions: 'done', bots: 'todo' });
    expect(head(root)).toBe('Add a folder to start');
    expect(root.querySelector('.ss-new__canvas')?.textContent).not.toContain('Opening Bots');
  });
});
