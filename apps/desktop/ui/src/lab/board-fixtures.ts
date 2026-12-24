import { store } from '../data/store';
import fixtureStore from '../../../../shared/data/store.fixtures.json';
import { createMockStore } from '../data/mock-store';
import { catalogSource } from '../data/feedforward-catalog';
import type { InstallReceipt, StoreItem, StoreKind, StoreSource, TeamPlan as TeamPlanData } from '../data/types';
import type { DataProvider, EngineState, Feed, GroupsEvent, OnboardingSource } from '../data/provider';
import { fakeRules } from './settings-fixtures';
import { CAREFUL_STEPS, YES } from '../data/session-s0';
import type { CarefulStep, LaunchSettings, SessionCapabilities, SessionControls } from '../data/session-s0';
import type { Bot, Change, Conversation, ConversationEvent, DiffFile, FormSpec, Group, GroupMember, GroupMessage, LimitNotice, LaterFeature, Schedule, SessionSummary, Step, ThreadMessage, Todo } from '../data/types';

type Look = { id: string; shape: string; color: string; role: string; state: string; attention?: string; activity?: string };
const LOOKS: readonly Look[] = [
  { id: 'boopis', shape: 'squircle', color: '#f5f5f5', role: 'runs the team', state: 'idle' },
  { id: 'kai', shape: 'circle', color: '#4fc9a8', role: 'docs and changelog', state: 'idle' },
  { id: 'nina', shape: 'triangle', color: '#f23b5a', role: 'deploys', state: 'needs', attention: 'approval', activity: 'approve a deploy' },
  { id: 'moss', shape: 'squircle', color: '#2fd26a', role: 'flaky test hunter', state: 'idle' },
  { id: 'iris', shape: 'flower', color: '#3b82f6', role: 'design QA', state: 'idle' },
  { id: 'hex', shape: 'hexagon', color: '#a6a6ab', role: 'security review', state: 'sleeping' },
  { id: 'nimbus', shape: 'cloud', color: '#9b5cf6', role: 'inbox triage', state: 'idle' }
];
const member = (id: string): GroupMember => ({ id, profile: id, handle: id, name: id });
const RELEASE_CREW: Group = { id: 'room-release', name: 'release crew', members: ['kai', 'nina', 'moss'].map(member), working: [], busy: false, queued: [] };

const drawn = (p: DataProvider, ...f: LaterFeature[]): DataProvider['info'] => ({ ...p.info, later: new Set(f) });
function roster(p: DataProvider, over: Readonly<Record<string, Partial<Bot>>>, ids?: readonly string[]): Bot[] {
  const tpl = p.bots.snapshot().bots[0] as Bot;
  const looks = ids ? ids.map((id) => LOOKS.find((l) => l.id === id) as Look) : LOOKS;
  return looks.map((l) => ({
    ...tpl, id: l.id, name: l.id, role: l.role, shape: l.shape, color: l.color, state: l.state, attention: l.attention ?? null, activity: l.activity ?? '', spent: '0.00', last: null, ideas: [],
    cfg: { ...tpl.cfg, gov: 'governed', model: 'sonnet 5.5', cap: '', cron: '', workspace: 'worktree' }, ...(over[l.id] ?? {})
  }));
}

const T = 'Today 10:05';
const KAI_THREAD: readonly ThreadMessage[] = [
  { kind: 'text', id: 'b11-1', who: 'you', t: T, text: 'Draft the release notes for 0.2.0 and push them.' },
  { kind: 'text', id: 'b11-2', who: 'kai', t: T, text: 'On it. 14 merges since Monday, most of them the dock and the rooms.' },
  { kind: 'tool', id: 'b11-3', who: 'kai', t: T, tool: 'Read', target: '14 merged pull requests' },
  { kind: 'file', id: 'b11-4', who: 'kai', t: T, name: 'CHANGELOG.md', meta: '41 lines, 2.1 KB' },
  { kind: 'text', id: 'b11-5', who: 'kai', t: T, text: 'The notes are in two sections: one screen for people, one for the Local API.' },
  { kind: 'approval', id: 'b11-6', who: 'kai', t: T, data: { id: 'b11-6', title: 'Push to a shared branch: git push origin notes-0.2', rule: 'Pushes to a shared branch', from: 'kai' } }
];
const KAI_SCHEDULE: Schedule = { id: 'b11-weekly', bot: 'kai', what: 'Weekly changelog', when: 'Fridays around 16:00', next: 'fri 16:00', paused: false };

export function board11(p: DataProvider): DataProvider {
  const tpl = p.bots.snapshot().bots[0] as Bot;
  const bots = roster(p, { kai: { state: 'needs', attention: 'approval', spent: '0.12', cfg: { ...tpl.cfg, gov: 'governed', model: 'sonnet 5.5', cap: '1.00', cron: '', workspace: 'worktree' } } });
  return {
    ...p, info: drawn(p, 'approval-rules'),
    bots: { ...p.bots, snapshot: () => ({ bots, threads: { ...Object.fromEntries(bots.map((b) => [b.id, []])), kai: KAI_THREAD } }), workspace: (id: string) => (id === 'kai' ? '/home/you/code/boopis/.worktrees/notes-0.2' : null) },
    waits: { ...p.waits, snapshot: () => [] },
    groups: { ...p.groups, snapshot: () => ({ groups: [RELEASE_CREW], threads: { [RELEASE_CREW.id]: [] } }) },
    schedules: { ...p.schedules, list: store<readonly Schedule[]>([KAI_SCHEDULE]) }
  };
}

const T12 = 'Today 11:20';
const CREW_THREAD: readonly GroupMessage[] = [
  { kind: 'text', id: 'b12-1', who: 'you', t: T12, text: '@kai write the notes, @nina ship 0.2.0 to staging when they\'re in.' },
  { kind: 'text', id: 'b12-2', who: 'kai', t: T12, round: 0, text: 'Notes are in `CHANGELOG.md`, two sections. The dock fix is the headline ([WebKit bug 27611](https://bugs.webkit.org/show_bug.cgi?id=27611)).' },
  { kind: 'note', id: 'b12-3', t: T12, text: 'Created routine Weekly changelog', about: 'routine' },
  { kind: 'text', id: 'b12-4', who: 'nina', t: T12, round: 0, text: '@user staging needs your approval before I deploy.' },
  { kind: 'text', id: 'b12-5', who: 'moss', t: T12, round: 0, text: 'The two flaky tests are quarantined, so the gate is green.' }
];
const NINA_ASKS: readonly ThreadMessage[] = [{ kind: 'approval', id: 'b12-ask', who: 'nina', t: T12, data: { id: 'b12-ask', title: 'Deploy 0.2.0 to staging', rule: 'Deploys need my OK', from: 'nina' } }];
export const board12Held = (p: DataProvider): DataProvider => board12(p, true);
export function board12(p: DataProvider, held = false): DataProvider {
  const bots = roster(p, {
    kai: { state: 'working', activity: 'Writing the changelog' },
    moss: { last: { t: T12, text: 'Found 2 flaky tests' } }, iris: { last: { t: T12, text: 'Checked the new composer' } }, nimbus: { last: { t: T12, text: 'Sorted 14 emails' } }
  });
  const crew: Group = { ...RELEASE_CREW, working: ['kai', 'moss'], busy: false, spent: '0.21', queued: held ? [{ id: 'b12-held', text: 'And tag it when staging is green.', t: T12 }] : [] };
  const heard: Array<(e: GroupsEvent) => void> = [];
  return {
    ...p, info: drawn(p, 'approval-rules'),
    bots: { ...p.bots, snapshot: () => ({ bots, threads: { ...Object.fromEntries(bots.map((b) => [b.id, []])), nina: NINA_ASKS } }), archived: store([]) },
    waits: { ...p.waits, snapshot: () => [] },
    groups: {
      ...p.groups,
      snapshot: () => ({ groups: [crew], threads: { [crew.id]: [{ kind: 'text', id: 'b12-0', who: 'nina', t: T12, text: 'the deploy is ready' }] } }),
      subscribe: (fn) => { heard.push(fn); return () => { heard.splice(heard.indexOf(fn), 1); }; },
      open: (id) => { for (const fn of [...heard]) fn({ type: 'thread', groupId: id, messages: CREW_THREAD }); return Promise.resolve(); },
      note: () => null, archived: store([])
    },
    files: { ...p.files, paths: p.files.paths ? { ...p.files.paths, resolve: () => Promise.resolve([]) } : p.files.paths } as DataProvider['files'],
    user: store({ ...p.user.get(), name: 'you' })
  };
}

const T17 = 'Today 14:02';
const KAI_WORKING: readonly ThreadMessage[] = [
  { kind: 'text', id: 'b17-1', who: 'you', t: T17, text: 'Prepare the 0.2.0 release: notes, tests, tag, and staging.' },
  { kind: 'text', id: 'b17-2', who: 'kai', t: T17, text: 'On it. Five steps; I’ll tell you when staging is up.' },
  { kind: 'tool', id: 'b17-3', who: 'kai', t: T17, tool: 'Release 0.2.0', target: 'step 3 of 5', steps: [
    { text: 'Read 14 merged pull requests', state: 'done', time: '0:12' }, { text: 'Wrote CHANGELOG.md, 41 lines', state: 'done', time: '0:48' },
    { text: 'Run the tests', state: 'now', time: '3 of 5 suites' }, { text: 'Tag 0.2.0', state: 'todo' }, { text: 'Deploy to staging (asks first)', state: 'todo' }] },
  { kind: 'tool', id: 'b17-4', who: 'kai', t: T17, tool: 'Terminal', target: 'ran 2 commands', shell: true },
  { kind: 'file', id: 'b17-5', who: 'kai', t: T17, name: 'CHANGELOG.md', meta: '41 lines, 2.1 KB' }
];
export function board17(p: DataProvider): DataProvider {
  const tpl = p.bots.snapshot().bots[0] as Bot;
  const bots = roster(p, { kai: { state: 'working', activity: 'Running the tests', spent: '0.12', cfg: { ...tpl.cfg, gov: 'governed', model: 'sonnet 5.5', cap: '1.00', cron: '', workspace: 'worktree' } } });
  return {
    ...p, info: drawn(p),
    bots: { ...p.bots, snapshot: () => ({ bots, threads: { ...Object.fromEntries(bots.map((b) => [b.id, []])), kai: KAI_WORKING } }) },
    waits: { ...p.waits, snapshot: () => [] },
    groups: { ...p.groups, snapshot: () => ({ groups: [RELEASE_CREW], threads: { [RELEASE_CREW.id]: [] } }) }
  };
}

const SESSIONS: readonly SessionSummary[] = [
  { id: 's17-dock', project: 'boopis', title: 'Fix the dock\'s half paint', when: '', branch: 'w32/dock-paint', model: 'sonnet 5.5', needs: 'approval' },
  { id: 's17-mentions', project: 'boopis', title: 'Room mentions in every composer', when: '', branch: 'w29/mentions', model: 'sonnet 5.5', running: true },
  { id: 's17-store', project: 'boopis', title: 'Store: de-duplicate items', when: '', branch: 'main', model: 'gpt-5.5', running: true, needs: 'question' },
  { id: 's17-release', project: 'boopis', title: 'Release checklist', when: '', branch: 'main', model: 'gemini-3-pro', pinned: true },
  { id: 's17-notice', project: 'boopis', title: 'Startup notice for Windows', when: '2h', branch: 'w29/notice', model: 'sonnet 5.5' },
  { id: 's17-hold', project: 'boopis', title: 'Hold to approve in the dock', when: 'mon', branch: 'w28/hold', model: 'sonnet 5.5' },
  { id: 's17-archive', project: 'boopis', title: 'Archived bots group', when: 'sun', branch: 'w27/archive', model: 'sonnet 5.5' }
];
const SETTLED: readonly SessionSummary[] = Array.from({ length: 12 }, (_, i) => ({ id: 's17-settled-' + i, project: 'boopis', title: 'Settled session ' + (i + 1), when: 'oct', branch: 'main', model: 'sonnet 5.5' }));
const LIMIT: LimitNotice = { id: 'weekly', title: 'Approaching the weekly limit', detail: '81% used, resets Wed 09:00' };
const all = <T extends string>(keys: readonly T[]): Record<T, typeof YES> => Object.fromEntries(keys.map((k) => [k, YES])) as Record<T, typeof YES>;
const CAPS: SessionCapabilities = {
  engine: { caps: new Set(), createParams: new Set() },
  plugin: { present: true, version: null, rpc: new Set() },
  launch: { create: YES, folder: YES, model: YES, effort: YES, skills: YES, efforts: ['low', 'medium', 'high'], careful: all(CAREFUL_STEPS) },
  session: { fork: YES, compact: YES, rewind: YES, changeModel: { ok: false, why: 'The session has not started.' }, changeEffort: YES, changeCareful: all(CAREFUL_STEPS), changeFolder: YES, changeSkills: YES }
};
function controls(): SessionControls {
  const launch = store<LaunchSettings>({ folder: '/home/you/code/boopis', careful: 'auto_edits', effort: null, fellBack: false });
  return {
    capabilities: store(CAPS), launch,
    setLaunch: (patch) => { launch.set({ ...launch.get(), ...patch }); return null; },
    setCareful: (step) => { launch.set({ ...launch.get(), careful: step }); return Promise.resolve(null); },
    setEffort: (effort) => { launch.set({ ...launch.get(), effort }); return Promise.resolve(null); },
    rewind: () => Promise.resolve({ status: 'nothing_to_do', isolation: 'own_worktree', files: [] }),
    head: () => null, before: () => null, pickFolder: null
  };
}

export function boardS17(p: DataProvider): DataProvider {
  const bots = roster(p, { kai: { state: 'working', activity: 'Writing the changelog' } }, ['nina', 'kai', 'boopis', 'moss', 'iris', 'hex']);
  const draft: SessionSummary = { id: 's17-new', project: 'boopis', title: 'New session', when: '', draft: true };
  const list = store<readonly SessionSummary[]>([draft, ...SESSIONS]);
  const empty: Conversation = { turns: [] };
  const started: Conversation = { turns: [{ id: 's17-t1', role: 'user', at: '09:42', text: 'The dock loses its right half while the slab moves. Find why and fix it.' }] };
  const gov = p.details.governance.get();
  return {
    ...p, info: drawn(p, 'usage', 'worktree'),
    sessions: { ...p.sessions, list, archived: store(SETTLED), draft: () => '', conversation: (id: string) => ({ snapshot: () => (id === draft.id ? empty : started), subscribe: () => () => undefined }), create: () => draft },
    details: { ...p.details, governance: store({ ...gov, governed: true, smart: false, model: 'sonnet 5.5', cap: '', spent: '' }), choices: store([{ value: 'anthropic/sonnet 5.5', provider: 'anthropic', model: 'sonnet 5.5', providerName: 'Claude' }]) },
    bots: { ...p.bots, snapshot: () => ({ bots, threads: Object.fromEntries(bots.map((b) => [b.id, []])) }) },
    waits: { ...p.waits, snapshot: () => [{ id: 's17-nina', kind: 'approval', bot: 'nina', who: 'nina', title: 'Deploy 0.2.0 to staging?', data: { id: 's17-nina', title: 'Deploy 0.2.0 to staging?', item: ['boopis deploy staging --tag 0.2.0'], from: 'nina' } }] },
    groups: { ...p.groups, snapshot: () => ({ groups: [], threads: {} }) },
    sessionControls: controls(),
    limits: store<LimitNotice | null>(LIMIT)
  };
}

export function boardS37(p: DataProvider): DataProvider {
  const base = boardS17(p);
  return { ...base, info: drawn(p, 'worktree'), details: { ...base.details, governance: store({ ...base.details.governance.get(), model: '', smart: false }), choices: store([]) }, limits: store<typeof LIMIT | null>(null) };
}
export function boardS41(p: DataProvider): DataProvider {
  const base = boardS17(p), c = controls();
  const draft: SessionSummary = { id: 's41-new', project: '', title: 'New session', when: '', draft: true };
  return {
    ...base, info: drawn(p),
    sessions: { ...base.sessions, list: store<readonly SessionSummary[]>([draft]), archived: store([]), conversation: () => ({ snapshot: () => ({ turns: [] }), subscribe: () => () => undefined }), create: () => draft },
    sessionControls: { ...c, launch: store({ ...c.launch.get(), folder: null }) }, limits: store<typeof LIMIT | null>(null)
  };
}

const ASK = 'The dock loses its right half while the slab moves. Find why and fix it.';
const tools = (name: string, n: number): Step[] => Array.from({ length: n }, () => ({ title: name, mono: true, time: '' }));
const feed = (c: Conversation): Feed<Conversation, ConversationEvent> => ({ snapshot: () => c, subscribe: () => () => undefined });
const EDIT_ASK: FormSpec = {
  id: 's20-edit', kind: 'permission', title: 'Allow this change?', file: 'modules/dock/dock.css', diff: [...Array.from({ length: 12 }, () => '+'), ...Array.from({ length: 3 }, () => '-')].join('\n'), origin: { kind: 'agent', model: 'sonnet 5.5' },
  schema: { properties: { choice: { type: 'string', title: 'Decision', enum: ['once', 'session', 'deny'], default: 'once' } }, required: ['choice'] }, submit: { label: 'Decide' }, cancel: { label: 'Deny' }
};
function started(p: DataProvider, turns: Conversation['turns'], careful: CarefulStep, draft: string, more: Partial<DataProvider> = {}, lines: NonNullable<Conversation['lines']> = []): DataProvider {
  const base = boardS17(p);
  const c = controls(), caps = c.capabilities.get();
  return {
    ...base, info: drawn(p, 'turn-edit', 'turn-fork'),
    sessions: { ...base.sessions, list: store<readonly SessionSummary[]>(SESSIONS), draft: () => draft, conversation: (id: string) => feed(id === 's17-dock' ? { turns, lines } : { turns: [{ id: 's20-o', role: 'user', at: '09:42', text: ASK }] }) },
    details: { ...base.details, governance: store({ ...base.details.governance.get(), cap: '$0.60', spent: '$0.37' }), context: store({ total: 200000, used: 76000, parts: [] }), environment: store({ ...p.details.environment.get(), branch: 'w32/dock-paint' }), todos: store<readonly Todo[]>([]) },
    sessionControls: { ...c, capabilities: store({ ...caps, session: { ...caps.session, changeModel: YES } }), launch: store({ ...c.launch.get(), careful, effort: 'medium' }) },
    limits: store<LimitNotice | null>(null), ...more
  };
}
export function boardS20(p: DataProvider): DataProvider {
  return started(p, [
    { id: 's20-t1', role: 'user', at: '09:42', text: ASK },
    { id: 's20-t2', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 8, steps: [...tools('read_file', 6), ...tools('search_files', 2)], status: 'running', bullets: [], forms: [EDIT_ASK], paragraphs: ['Reading the dock’s stage and clip code first.'] }
  ], 'supervised', 'Don\'t centre with a transform, use auto margins on the page', {
    feedforward: catalogSource(() => [
      { id: 'centre', pattern: 'auto margins', title: 'Centre it with', options: [{ value: 'margins', label: 'Auto margins', desc: 'Centred by layout' }, { value: 'grid', label: 'A grid', desc: 'place-items: center' }], guess: [], fallback: 'margins', single: true },
      { id: 'where', pattern: '\\bpage\\b', title: 'Which element', options: [{ value: 'page', label: 'The page', desc: '.dk-page' }, { value: 'stage', label: 'The stage', desc: '.dk-stage' }], guess: [], fallback: 'page', single: true }
    ])
  });
}
export function boardS23(p: DataProvider): DataProvider {
  const base = started(p, [
    { id: 's23-t1', role: 'user', at: '09:42', text: ASK },
    { id: 's23-t2', role: 'assistant', model: 'sonnet 5.5', time: '0m 59s', cost: '$0.08', stepCount: 3, steps: [{ title: 'patch', mono: true, meta: ['modules/dock/dock.css'], time: '' }, { title: 'patch', mono: true, meta: ['modules/dock/engine.ts'], time: '' }, { title: 'terminal', mono: true, meta: ['pnpm test dock'], time: '' }], status: 'done', bullets: [], kept: ['c1', 'c2', 'c3'],
      paragraphs: ['Fixed. The pages were centred with a transform inside the clipped stage, so WebKitGTK clipped them before the transform. They are centred by layout now, and the tests pass.'],
      blank: { question: 'Check the fix on which build?', short: 'Check the fix on which build?', options: ['staging', 'the Linux app'], guess: 'staging', rewrites: { staging: { lead: 'I guessed', tail: 'for the check' } } } }
  ], 'auto_edits', '', { details: { ...started(p, [], 'auto_edits', '').details, changes: store<readonly Change[]>([['modules/dock/dock.css', 12, 3], ['modules/dock/engine.ts', 2, 2]]) } });
  return { ...base, sessions: { ...base.sessions, diff: () => S24_DIFF } };
}
const S24_DIFF: readonly DiffFile[] = [
  { path: 'modules/dock/dock.css', add: 12, del: 3, hunks: [['@@ -40,3 +40,4 @@', [' .dk-page {', '-  left: 50%; transform: translateX(-50%);', '+  left: -100vw; right: -100vw;', '+  margin-inline: auto;', ' }']]] },
  { path: 'modules/dock/engine.ts', add: 2, del: 2, hunks: [['@@ -18,2 +18,2 @@', ['-  page.style.transform = \'translateX(-50%)\';', '-  page.style.left = \'50%\';', '+  page.style.transform = \'\';', '+  page.style.left = \'\';']]] }
];

export function boardS33(p: DataProvider): DataProvider {
  const base = started(p, [
    { id: 's33-t1', role: 'user', at: '11:02', text: 'Make the dock tests run in WebKit too.' },
    { id: 's33-t2', role: 'assistant', model: 'sonnet 5.5', time: '1m 12s', cost: '', stepCount: 1, steps: tools('patch', 1), status: 'done', bullets: [], paragraphs: ['Done: the WebKit run is a second job in the same workflow.'] },
    { id: 's33-t3', role: 'user', at: '11:04', text: 'Now run both jobs locally.' },
    { id: 's33-t4', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 1, steps: [{ title: 'Running the tests', time: '' }], status: 'running', bullets: [], paragraphs: [] }
  ], 'auto_edits', '', {}, [{ kind: 'settings', id: 's33-line', afterTurn: 's33-t2', text: 'Settings changed: continued with Auto-accept edits', cost: '+$0.04' }]);
  return { ...base, info: { ...base.info, later: new Set() } };
}

export function boardS36(p: DataProvider): DataProvider {
  const base = started(p, [
    { id: 's36-t1', role: 'user', at: '09:42', text: ASK },
    { id: 's36-t2', role: 'assistant', model: 'sonnet 5.5', time: '0m 59s', cost: '', stepCount: 3, steps: [...tools('patch', 2), ...tools('terminal', 1)], status: 'done', bullets: [], paragraphs: ['Fixed. The pages are centred by layout now, and the tests pass.'] },
    { id: 's36-t3', role: 'user', at: '09:44', text: 'Run the WebKit job.' }
  ], 'auto_edits', '');
  const state = store<EngineState>({ stopped: true, restarting: false, why: 'boopis\'s engine stopped answering.' });
  return { ...base, info: { ...base.info, later: new Set() }, engine: { state, restart: () => { state.set({ stopped: false, restarting: false, why: null }); return Promise.resolve(); } } };
}

export function boardS40(p: DataProvider): DataProvider {
  const base = started(p, [
    { id: 's40-t1', role: 'user', at: '09:42', text: ASK },
    { id: 's40-t2', role: 'assistant', model: 'sonnet 5.5', time: '0m 59s', cost: '', stepCount: 3, steps: [...tools('patch', 2), ...tools('terminal', 1)], status: 'done', bullets: [], paragraphs: ['Fixed. The pages are centred by layout now, and the tests pass.'] }
  ], 'auto_edits', '');
  const env = base.details.environment.get();
  return {
    ...base, info: { ...base.info, later: new Set<LaterFeature>(['worktree', 'pull-request']) },
    sessions: { ...base.sessions, list: store<readonly SessionSummary[]>(base.sessions.list.get().map((s) => (s.id === 's17-dock' ? { ...s, pullRequest: '#412' } : s))) },
    details: { ...base.details, governance: store({ ...base.details.governance.get(), governed: true, smart: false, model: 'sonnet 5.5' }), connectors: store([]), environment: store({ ...env, cwd: '', sandbox: '', runtime: '', harness: '', gate: '' }) },
    ...(base.sessionControls ? { sessionControls: { ...base.sessionControls, launch: store({ ...base.sessionControls.launch.get(), effort: null }) } } : {})
  };
}

export function boardS38(p: DataProvider): DataProvider {
  const base = started(p, [
    { id: 's38-t1', role: 'user', at: '09:42', text: ASK },
    { id: 's38-t2', role: 'assistant', model: 'sonnet 5.5', time: '0m 59s', cost: '', stepCount: 3, steps: [...tools('patch', 2), ...tools('terminal', 1)], status: 'done', bullets: [], paragraphs: ['I changed the centring; the gate ran the tests.'],
      gate: { checks: ['tests'], output: ['FAIL centred.test.ts > the dock does not move', '  expected 720 to be 744'], files: [], note: 'Nothing was written: the change stays in the journal, not the workspace.' } }
  ], 'auto_edits', '');
  return { ...base, info: { ...base.info, later: new Set() } };
}
export const engineStopped = (make: (p: DataProvider) => DataProvider) => (p: DataProvider): DataProvider => {
  const state = store<EngineState>({ stopped: true, restarting: false, why: 'boopis\'s engine stopped answering.' });
  return { ...make(p), engine: { state, restart: () => { state.set({ stopped: false, restarting: false, why: null }); return Promise.resolve(); } } };
};

const DOCK_BOTS = ['nina', 'kai', 'boopis', 'moss', 'iris', 'hex'] as const;
const MORE_SHAPES = ['circle', 'squircle', 'triangle', 'flower', 'hexagon', 'cloud', 'star', 'diamond', 'drop', 'clover', 'ghost', 'circle', 'squircle'] as const;
const NINA_ASK = { id: 's17-nina', kind: 'approval' as const, bot: 'nina', who: 'nina', title: 'Deploy 0.2.0 to staging?', data: { id: 's17-nina', title: 'Deploy 0.2.0 to staging?', item: ['boopis deploy staging --tag 0.2.0'], from: 'nina', scope: 'staging' } };
const MOSS_ASK = { id: 'k03-moss', kind: 'approval' as const, bot: 'moss', who: 'moss', title: 'The WebKit job flaked twice. Quarantine it?', data: { id: 'k03-moss', title: 'The WebKit job flaked twice. Quarantine it?', item: ['boopis ci quarantine webkit-dock'], from: 'moss' } };
const NINA_THREAD: readonly ThreadMessage[] = [
  { kind: 'text', id: 'k04-1', who: 'you', t: 'Today 09:40', text: 'Ship 0.2.0 when the notes are in.' },
  { kind: 'text', id: 'k04-2', who: 'nina', t: 'Today 09:41', text: 'The notes are in. Staging is ready.' }
];
export type DockBoard = 'rest' | 'asks' | 'many' | 'none';
export function boardDock(kind: DockBoard): (p: DataProvider) => DataProvider {
  return (p) => {
    const base = started(p, [
      { id: 'k-t1', role: 'user', at: '09:42', text: ASK },
      { id: 'k-t2', role: 'assistant', model: 'sonnet 5.5', time: '', cost: '', stepCount: 8, steps: [...tools('read_file', 6), ...tools('search_files', 2)], status: 'running', bullets: [], paragraphs: ['Reading the dock’s stage and clip code first.'] }
    ], 'auto_edits', '');
    const tpl = p.bots.snapshot().bots[0] as Bot;
    const six = roster(p, { kai: { state: 'working', activity: 'Writing the changelog' }, ...(kind === 'asks' ? { moss: { state: 'needs', attention: 'approval', activity: 'quarantine a job' } } : {}) }, DOCK_BOTS);
    const more: Bot[] = kind === 'many' ? MORE_SHAPES.map((shape, i) => ({ ...tpl, id: 'bot-' + (i + 7), name: 'bot ' + (i + 7), role: 'one of nineteen', shape, color: LOOKS[(i % 5) + 1]?.color ?? '#a6a6ab', state: 'idle', attention: null, activity: '', last: null, ideas: [] })) : [];
    const bots = kind === 'none' ? roster(p, {}, ['boopis']) : [...six, ...more];
    const waits = kind === 'none' ? [] : kind === 'asks' ? [NINA_ASK, MOSS_ASK] : [NINA_ASK];
    return {
      ...base, info: drawn(p, 'approval-rules'),
      bots: { ...base.bots, snapshot: () => ({ bots, threads: { ...Object.fromEntries(bots.map((b) => [b.id, []])), ...(kind === 'none' ? {} : { nina: NINA_THREAD }) } }) },
      waits: { ...base.waits, snapshot: () => waits }
    };
  };
}

const STORE_FX = fixtureStore as unknown as { items: StoreItem[]; receipts: InstallReceipt[] };
const boardItem = (id: string, kind: StoreKind, title: string, summary: string, publisher = 'Example Org'): StoreItem => {
  const t = structuredClone(STORE_FX.items.find((i) => i.kind === kind && i.pinned && !i.removed) ?? STORE_FX.items[0] as StoreItem);
  return { ...t, id: 'boopis:' + id, source: 'boopis', kind, title, summary, tier: 'recommended', secrets: [], removed: null, publisher, homepage: null };
};
export const BOARD15_ITEMS: readonly StoreItem[] = [
  boardItem('context7', 'connector', 'Context7', 'Up-to-date docs for the libraries you use'), boardItem('frontend-design', 'skill', 'Frontend design', 'Distinctive, production-grade interfaces', 'Anthropic'),
  boardItem('github', 'connector', 'GitHub', 'Issues, pull requests and checks'), boardItem('playwright', 'connector', 'Playwright', 'Drive a browser to check your pages'),
  boardItem('linear', 'connector', 'Linear', 'Read and update your issues'), boardItem('supabase', 'connector', 'Supabase', 'Your database, auth and storage')
];
export const BOARD15_MODS: readonly StoreItem[] = [boardItem('pomodoro-band', 'mod', 'Pomodoro band', 'A focus timer in the dock'), boardItem('ledger-glance', 'mod', 'Ledger glance', 'Today’s spend beside the composer')];
export function board15(p: DataProvider): DataProvider {
  const base = boardS23(p);
  const s = createMockStore({ start: 'unread', reads: { anthropic: { ms: Number.POSITIVE_INFINITY } }, extraItems: [...BOARD15_ITEMS, ...BOARD15_MODS] });
  const on = new Set(['boopis', 'anthropic']);
  const sources = { get: (): readonly StoreSource[] => s.sources.get().map((x) => ({ ...x, enabled: on.has(x.id), kinds: x.id === 'anthropic' ? (['skill', 'plugin'] as StoreKind[]) : x.kinds, stale: x.id === 'anthropic' })), subscribe: s.sources.subscribe };
  const github = STORE_FX.receipts[0] as InstallReceipt;
  const receipts: readonly InstallReceipt[] = [{ ...github, item_id: 'boopis:github', title: 'GitHub', kind: 'connector' }, ...STORE_FX.receipts.slice(0, 2)];
  const installed = { get: () => receipts, subscribe: () => () => undefined };
  const page = { items: [...BOARD15_MODS], recommended: [...BOARD15_ITEMS], total: 8, next_cursor: null, refreshed_at: null, stale: false, offline: false };
  return { ...base, store: { ...s, sources, installed, browse: (f) => (f && Object.keys(f).length ? s.browse(f) : Promise.resolve(page)) } };
}

export function boardFirstRunCanvas(p: DataProvider): DataProvider {
  const base = boardS41(p), c = controls();
  const bots = roster(p, {}, ['boopis']).map((b) => ({ ...b, cfg: { ...b.cfg, model: 'opus' } }));
  return {
    ...base, info: drawn(p, 'worktree'), user: store({ name: 'you', initials: 'y' }),
    details: { ...base.details, governance: store({ ...base.details.governance.get(), governed: true, smart: false, model: 'opus' }), choices: store([{ value: 'anthropic/opus', provider: 'anthropic', model: 'opus', providerName: 'Claude' }]) },
    bots: { ...base.bots, snapshot: () => ({ bots, threads: { boopis: [] } }), archived: store([]) },
    groups: { ...base.groups, snapshot: () => ({ groups: [], threads: {} }), archived: store([]) },
    waits: { ...base.waits, snapshot: () => [] },
    sessionControls: { ...c, launch: store({ ...c.launch.get(), folder: '/home/you/projects/boopis' }) }
  };
}
export const FIRST_RUN_PLAN: TeamPlanData = {
  hash: 'p-crew', title: 'Add 3 bots', reason: 'Code and reviews', state: 'proposed', permanent: false, undoes: null, words: null, report: '3 bots, 1 room, 1 routine (paused)', bot: 'boopis', createdAt: '', expiresAt: null, problems: [],
  actions: [{ mark: '+', target: 'kai', what: 'reviews pull requests' }, { mark: '+', target: 'moss', what: 'runs the tests at night, proposes fixes' }, { mark: '+', target: 'iris', what: 'release notes and the changelog' }],
  notes: ['Room “crew”, kai leads. Routine: moss’s test sweep, weekdays at 02:00, paused.']
};
export function boardFirstRunBots(team: boolean): (p: DataProvider) => DataProvider {
  return (p) => {
    const base = boardFirstRunCanvas(p);
    const bots = (team ? roster(p, { iris: { state: 'idle' } }, ['boopis', 'kai', 'moss', 'iris']).map((b) => (b.id === 'kai' ? { ...b, role: 'Reviews pull requests' } : b.id === 'moss' ? { ...b, role: 'Runs the tests at night' } : b.id === 'iris' ? { ...b, role: 'Writes the release notes' } : b)) : roster(p, {}, ['boopis'])).map((b) => ({ ...b, cfg: { ...b.cfg, model: 'opus' } }));
    let plan: TeamPlanData = FIRST_RUN_PLAN;
    const onboarding: OnboardingSource = {
      names: () => Promise.resolve({ full: 'Alex', login: 'alex' }),
      places: () => Promise.resolve([
        { id: 'container', label: 'This computer, in a container', hint: 'recommended, kept apart, about 4 GB', recommended: true }, { id: 'paired', label: 'A computer I own', hint: 'a home server, paired by a code' },
        { id: 'ssh', label: 'A cloud server', hint: 'your own server, set up over SSH' }, { id: 'direct', label: 'Directly on this computer', hint: 'no container; risky steps ask' }]),
      answer: () => Promise.resolve(), setup: store<{ label: string; done: number; total: number } | null>({ label: 'Getting the container', done: 1.2e9, total: 3.8e9 }),
      propose: () => Promise.resolve(plan.hash), connector: () => Promise.resolve({ id: 'github', name: 'GitHub', why: 'Let kai and moss read issues and pull requests' }), addConnector: () => new Promise((done) => { window.setTimeout(() => { done({ state: 'added' }); }, 1200); })
    };
    return {
      ...base, onboarding, rules: fakeRules(),
      teamPlans: { list: () => Promise.resolve([plan]), apply: () => { plan = { ...plan, state: 'applied', result: { summary: plan.report ?? '', made: plan.actions.length, failed: 0, skipped: 0, warnings: [], done: plan.actions.map((a, i) => ({ id: 'a' + String(i), name: a.target, kind: 'create_bot', state: 'made' as const, target: a.target, tookMs: 0 })) } }; return Promise.resolve(plan); }, reject: () => Promise.resolve(plan), undo: () => Promise.resolve(plan), subscribe: () => () => undefined },
      bots: { ...base.bots, snapshot: () => ({ bots, threads: Object.fromEntries(bots.map((b) => [b.id, []])) }), archived: store([]) }
    };
  };
}
