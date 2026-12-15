/* The first run in the app (onboarding round 3): the Sessions part on the new session's canvas (O-S01, O-S03, O-S04), the hand-off (O-H01)
   and the boopis bot's part in its own chat (O-B01 to O-B09), each state the whole app on the board's content (board-fixtures.ts). The
   bot's part and the hand-off show only with a host that keeps their answers (`DataProvider.onboarding`): the fixture has one. */
import type { AppCtx, State, Story } from '../../types';
import { boardFirstRunBots, boardFirstRunCanvas, boardFirstRunNoFolder, FIRST_RUN_PLAN } from '../../board-fixtures';
import { saveAnswers, saveStep, writeLedger } from '../../../modules/onboarding/ledger';
import type { Answers, Ledger } from '../../../modules/onboarding/ledger';
import { botsAt, botsClock } from '../../../modules/onboarding/bots';
import type { BotsStep } from '../../../modules/onboarding/bots';
import { canvasResume, handoffClock } from '../../../modules/session/new';
import type { DataProvider } from '../../../data/provider';
import type { TeamPlan } from '../../../data';
import { runFirstRun } from '../../../modules/onboarding/setup';
import { AT_MODELS, DONE, FOUND, providerStates, providersHost, ScriptedSetup, signinsFor } from '../../onboarding-fixtures';

const at = (h: number, m: number): Date => { const d = new Date(2026, 10, 27, h, m); return d; };
const canvas = (tags: State['tags'], note: string, ledger: Partial<Ledger>, patch: (p: DataProvider) => DataProvider = boardFirstRunCanvas, due = false, resume = false, answers: Answers = {}): State => ({
  tags, note,
  app: {
    provider: { sessions: 'none', patch },
    setup: async (c: AppCtx) => {
      handoffClock.hold = true; handoffClock.due = due; canvasResume.asked = !resume; canvasResume.later = false;
      (window as unknown as Record<string, unknown>)['__handoff'] = handoffClock;   /* a frame strip lets the clock run (O-M8) */
      saveAnswers(answers);   /* O-X01's receipt: what setup and the parts had answered, there before the canvas draws */
      writeLedger({ sessions: 'done', bots: 'done', ...ledger });
      c.hx.setState({ tab: 'session', left: 'open', right: 'closed' });
      await c.wait(900);
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }
});
const chat = (tags: State['tags'], note: string, step: BotsStep, o: Parameters<typeof botsAt>[1], time: Date, team = false, host: (p: DataProvider) => DataProvider = (p) => p, bots: Ledger['bots'] = 'todo', stopped: BotsStep | null = null, answers: Answers = {}): State => ({
  tags, note,
  app: {
    provider: { sessions: 'none', patch: (p) => host(boardFirstRunBots(team)(p)) },
    setup: async (c: AppCtx) => {
      botsClock.now = () => time; botsClock.hold = true; handoffClock.hold = true;
      botsAt(step, o);
      if (stopped) saveStep(stopped, { you: 'Code and reviews', goals: ['Code and reviews'], ...answers });   /* O-X01: the part stopped there in an earlier launch */
      writeLedger({ sessions: 'done', bots });
      c.hx.setState({ tab: 'bots', left: 'open', right: 'closed' });
      await c.wait(300);
      c.hx.emit('hx:bot-select', { id: 'boopis', from: 'lab' });
      await c.wait(1200);
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }
});
/* clip O-M6b: setup's last page over the app (Try it, "Keep reading your drafts?"); a frame strip presses Keep it on through window.__open,
   which boots the shell again so the page waits for its first frame as it does at launch */
const opening: State = {
  tags: ['variant', 'owner'], note: 'clip O-M6b: the last setup page over the app, before it opens round the speaker',
  app: {
    provider: { sessions: 'none', patch: boardFirstRunCanvas },
    setup: async (c: AppCtx) => {
      handoffClock.hold = true; canvasResume.asked = true;   /* this launch starts the parts, so the canvas has nothing to pick up */
      writeLedger({ sessions: 'careful', bots: 'done' });
      c.hx.setState({ tab: 'session', left: 'open', right: 'closed' });
      await c.wait(600);
      void runFirstRun(new ScriptedSetup([AT_MODELS, DONE]), document.body, { providers: providersHost(providerStates(FOUND), []), signins: signinsFor(), later: new Set(['drafts']) });
      const press = async (sel: string): Promise<void> => { document.querySelector<HTMLElement>('.hx-first-run ' + sel)?.click(); await c.wait(700); };
      await c.wait(200);
      await press('[data-setup="start"]'); await press('[data-setup="use"]'); await c.wait(4000);
      await press('[data-fr-try] .k7-composer__text [data-kit~="Mark"]:last-child'); document.querySelector<HTMLElement>('.k7-menu[data-floating] [data-value="pr"]')?.click(); await c.wait(700);
      (window as unknown as Record<string, unknown>)['__open'] = (): void => {
        c.app.classList.add('is-booting');
        document.querySelector<HTMLElement>('.hx-first-run [data-setup="keep"]')?.click();
        requestAnimationFrame(() => { c.app.classList.remove('is-booting'); c.hx.emit('hx:ready', { state: c.hx.state }); });
      };
      (document.activeElement as HTMLElement | null)?.blur();
    }
  }
};

/* ADR-0069: the boopis bot telling its steps while it puts the team together, and a build that failed with the host's report */
const proposing = (p: DataProvider): DataProvider => (p.onboarding ? { ...p, onboarding: { ...p.onboarding, propose: () => new Promise<string>(() => undefined),
  proposing: (fn) => { window.setTimeout(() => { fn({ state: 'tool', tool: 'Putting the team together', detail: 'kai and moss', attempt: 1 }); }, 0); return () => undefined; } } } : p);
const FAILED: TeamPlan = { ...FIRST_RUN_PLAN, state: 'failed', result: { summary: 'Made kai. moss could not be made.', made: 1, failed: 1, skipped: 1, warnings: [], done: [{ id: 'a0', kind: 'create_bot', state: 'made', target: 'kai', tookMs: 44000 }] },
  actions: FIRST_RUN_PLAN.actions.map((a, i) => ({ ...a, id: 'a' + String(i), state: i === 0 ? 'made' : i === 1 ? 'failed' : 'skipped', ...(i === 1 ? { reason: 'No model is signed in for it.' } : i === 2 ? { reason: 'It needed moss.' } : {}) })) };
/* O-M4's line: the build under way, kai made, moss being made, the boopis bot saying so */
const BUILDING: TeamPlan = { ...FIRST_RUN_PLAN, state: 'applying', actions: FIRST_RUN_PLAN.actions.map((a, i) => ({ ...a, id: 'a' + String(i), state: i === 0 ? 'made' : i === 1 ? 'making' : 'pending' })) };
const building = (p: DataProvider): DataProvider => {
  if (!p.teamPlans) return p;
  /* a frame strip tells the build's next steps through the host's own events: a step (window.__buildStep), a bot made (window.__botBorn, O-M4) */
  const team = boardFirstRunBots(true)(p).bots.snapshot().bots, subs = new Set<Parameters<DataProvider['bots']['subscribe']>[0]>();
  (window as unknown as Record<string, unknown>)['__botBorn'] = (id: string): void => { const bot = team.find((b) => b.id === id); if (bot) for (const fn of subs) fn({ type: 'bot-created', bot }); };
  return { ...p, bots: { ...p.bots, subscribe: (fn) => { subs.add(fn); const off = p.bots.subscribe(fn); return () => { subs.delete(fn); off(); }; } },
    teamPlans: { ...p.teamPlans, list: () => Promise.resolve([BUILDING]), progress: (fn) => { (window as unknown as Record<string, unknown>)['__buildStep'] = fn; return () => undefined; } } };
};
const failedBuild = (p: DataProvider): DataProvider => (p.teamPlans ? { ...p, teamPlans: { ...p.teamPlans, list: () => Promise.resolve([FAILED]), retry: () => new Promise<TeamPlan>(() => undefined) } } : p);

export default {
  id: 'v7/first-run-app', title: 'First run: Sessions and the boopis bot', area: 'bots', kind: 'page', covers: ['page:first-run-app'],
  states: {
    'O-M6b the app opens round the speaker': opening,
    'O-X01 on the canvas': canvas(['variant'], 'O-X01, derived: the Sessions part left open in an earlier launch asks first, with the model setup connected', { sessions: 'careful', bots: 'todo' }, boardFirstRunBots(false), false, true, { model: 'Claude' }),
    'O-X01 in the boopis bot\'s chat': chat(['variant'], 'O-X01, derived: the bot\'s part stopped at where bots work in an earlier launch; only the model is chosen', 'greet', { resume: true }, at(10, 15), false, (p) => p, 'todo', 'place', { model: 'Claude' }),
    'O-X01 in the boopis bot\'s chat, the plan and the name chosen': chat(['variant'], 'O-X01, derived: the bot\'s part stopped at the rules; the receipt gains the plan and the name', 'greet', { resume: true }, at(10, 15), true, (p) => p, 'todo', 'rules', { model: 'Claude', name: 'Alex', plan: 'p-crew', planHash: 'p-crew' }),
    'O-S01 add a folder': canvas(['empty', 'owner'], 'board O-S01 (S41\'s canvas): no folder yet', { sessions: 'careful' }, boardFirstRunNoFolder),
    'O-S03 how careful': canvas(['typical', 'owner'], 'board O-S03: the four steps, Auto-accept edits chosen and recommended', { sessions: 'careful' }),
    'O-S04 ready': canvas(['variant', 'owner'], 'board O-S04: the whole launch row and three ways to start', { sessions: 'ready' }),
    'O-H01 the hand-off': canvas(['variant', 'owner'], 'board O-H01: the countdown with Later, once Ready has stood its while', { sessions: 'ready', bots: 'todo' }, boardFirstRunBots(false), true),
    'O-B01 boopis greets you': chat(['typical', 'owner'], 'board O-B01', 'greet', {}, at(9, 42)),
    'O-B01 after Later': chat(['variant', 'owner'], 'owner answer (4 December): Later at the greeting; the greeting stays, its card is answered and one line follows it', 'greet', { later: true }, at(9, 42), false, (p) => p, 'later'),
    'O-B02 what bots are': chat(['variant', 'owner'], 'board O-B02', 'what', { you: 'Tell me what bots are first' }, at(9, 42)),
    'O-B03 the goals': chat(['variant', 'owner'], 'board O-B03', 'goals', { you: 'Got it', goals: ['Code and reviews'] }, at(9, 43)),
    'O-B03b two goals picked': chat(['variant', 'owner'], 'board O-B03b', 'goals', { you: 'Got it', goals: ['Code and reviews', 'Research and writing'] }, at(9, 43)),
    'O-B04 where bots work': chat(['variant', 'owner'], 'board O-B04', 'place', { you: 'Code and reviews, Research and writing', goals: ['Code and reviews', 'Research and writing'] }, at(9, 44)),
    'O-B05 your name': chat(['variant', 'owner'], 'board O-B05', 'name', { you: 'This computer, in a container' }, at(9, 43)),
    'O-B06 the starter team': chat(['variant', 'owner'], 'board O-B06', 'team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'] }, at(9, 45)),
    'O-B06 putting the team together': chat(['loading'], 'ADR-0069: the bot\'s steps, live, while it proposes', 'team', { you: 'Alex', name: 'Alex', goals: ['Code and reviews'] }, at(9, 45), false, proposing),
    'O-B06 building, the bot says what it makes': chat(['loading'], 'clip O-M4: the rules kept, the bots are made: "Making moss" from the host\'s steps, only boopis in the sidebar until each lands', 'built', { you: 'Keep these rules', name: 'Alex', goals: ['Code and reviews'], plan: 'p-crew', building: true }, at(9, 47), false, building),
    'O-B06 the build failed, try again': chat(['error'], 'ADR-0069: the host\'s report, each row where it stopped, and the hold to try again (after Keep these rules)', 'built', { you: 'Keep these rules', name: 'Alex', goals: ['Code and reviews'], plan: 'p-crew', building: true }, at(9, 47), false, failedBuild),
    'O-B07 the approval rules': chat(['variant', 'owner'], 'board O-B07', 'rules', { you: 'Hold to build this team', plan: 'p-crew' }, at(9, 46), true),
    'O-B08 the build': chat(['success', 'owner'], 'board O-B08', 'built', { you: 'Keep these rules', plan: 'p-crew', built: 'Built at 09:47: 3 bots, 1 room, 1 routine (paused)', made: ['kai', 'moss', 'iris'] }, at(9, 47), true),
    'O-X04 back for your bots': chat(['variant', 'owner'], 'board O-X04: the first open after Later, the oo mark at the head before it becomes the bot', 'greet', {}, at(10, 15), false, (p) => p, 'later'),
    'O-B09 reach': chat(['variant', 'owner'], 'board O-B09', 'reach', { plan: 'p-crew' }, at(9, 48), true)
  }
} satisfies Story;
