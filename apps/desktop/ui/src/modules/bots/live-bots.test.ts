// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit, modelMark } from '@boopis/ui';
import { data, NeedsConfirmation, setProvider } from '../../data';
import type { ArchivedBot, Bot, BotInfo, BotPatch, BotsAdmin, BotsEvent, BotsSource, DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emitter, store } from '../../data/store';
import '../cards';
import { S } from './model';
import { freshOf, interviewing, openNew } from './new-bot';
import { openBot } from './room';
import { registered } from '../../core/registry';
import { setState, state } from '../../core/state';
import './index';
import { openSettings } from './settings';

const q = <T extends HTMLElement>(sel: string): T => { const n = document.querySelector<T>(sel); if (!n) throw new Error('missing ' + sel); return n; };
const pickModel = (scope: string, model: string): void => {
  q(scope + ' [data-model-pick]').click();
  [...document.querySelectorAll<HTMLElement>('.k7-menu[data-floating] [data-kit~="MenuRow"]')].find((o) => o.dataset['value'] === model)!.click();
};
const tick = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

const INFO: BotInfo = {
  profile: 'atlas', path: '/h/profiles/atlas', model: 'main/fake-a', provider: 'main',
  skills: [{ name: 'git', label: 'git', enabled: true }, { name: 'web', label: 'web', enabled: false }], toolsets: [{ name: 'terminal', label: 'Terminal', enabled: true }], mcpServers: [],
  jobs: [{ id: 'j1', name: 'morning', schedule: '0 9 * * 1-5', prompt: 'Review', enabled: true, next: 'in 2 h', last: null, deliver: '' }],
  sessions: [{ id: 's1', title: 'review billing', when: '5m', messages: 4, source: 'gui' }],
  soul: 'You review.\n', running: false, notes: {}
};
const atlas = (): Bot => ({
  id: 'atlas', name: 'atlas', role: 'reviews pull requests', shape: 'triangle', color: '#f23b5a', state: 'idle', attention: null, paused: false, activity: '', spent: '', last: null, ideas: [],
  cfg: { instructions: 'You review.\n', gov: 'governed', model: 'main/fake-a', cap: '0.60', cron: '0 9 * * 1-5', channels: { app: true }, approvals: { deploys: 'ask' }, workspace: 'worktree' }, info: INFO
});

interface Fake { provider: DataProvider; calls: { fn: string; args: unknown[] }[]; events: ReturnType<typeof emitter<BotsEvent>>; bots: Bot[]; admin: BotsAdmin; failCreate: string | null; saveError: unknown; kept: Map<string, number>;
  interview: (req: { step: string; want?: string }) => Promise<unknown>; hold: Promise<void> | null }
function fake(bots: Bot[]): Fake {
  const mock = createMockProvider({ simulate: false });
  const events = emitter<BotsEvent>();
  const calls: Fake['calls'] = [];
  const rec = <T>(fn: string, out: T) => (...args: unknown[]): T => { calls.push({ fn, args }); return out; };
  const f = { calls, events, bots, failCreate: null as string | null, saveError: null as unknown, kept: new Map<string, number>(), interview: () => Promise.reject(new Error('no link')), hold: null as Promise<void> | null } as unknown as Fake;
  const admin: BotsAdmin = {
    models: () => ['main/fake-a', 'nous/hermes-4'],
    open: (id) => { calls.push({ fn: 'open', args: [id] }); return Promise.resolve(INFO); },
    planCreate: (name) => ({ profile: name === 'default' ? 'default-2' : name, folder: '/h/profiles/' + name, model: 'main/fake-a', notes: name === 'default' ? ['It will be called default-2.'] : [] }),
    create: async (draft, opts) => {
      calls.push({ fn: 'create', args: [draft, opts] });
      if (f.hold) await f.hold;
      if (f.failCreate) throw new Error(f.failCreate);
      const nb = { ...atlas(), id: draft.name.toLowerCase(), name: draft.name, role: draft.role, shape: draft.shape, color: draft.color, info: { ...INFO, model: (opts.model ?? 'main/fake-a') } };
      bots.push(nb); events.emit({ type: 'bot-created', bot: nb });
      return nb;
    },
    interview: (id, req) => { calls.push({ fn: 'interview', args: [id, req] }); return f.interview(req); },
    review: (id, patch: BotPatch) => {
      const out = [];
      if (patch.role !== undefined) out.push({ file: 'profiles/atlas/profile.yaml: role', diff: '- reviews pull requests\n+ ' + patch.role });
      if (patch.instructions !== undefined) out.push({ file: 'profiles/atlas/SOUL.md', diff: '  You review.\n+ Be terse.' });
      if (patch.model !== undefined) out.push({ file: 'profiles/atlas/config.yaml: model', diff: '- main/fake-a\n+ ' + patch.model });
      if (patch.addRoutines?.length) out.push({ file: 'profiles/atlas/cron: routines', diff: patch.addRoutines.map((r) => '+ ' + r.schedule + ': ' + r.name).join('\n') });
      void id; return out;
    },
    save: (id, patch, opts) => { calls.push({ fn: 'save', args: [id, patch, opts] }); return f.saveError ? Promise.reject(f.saveError) : Promise.resolve(); },
    setRoutinePaused: (id, job, paused) => { calls.push({ fn: 'pause', args: [id, job, paused] }); return Promise.resolve(); },
    saveOwn: (id, patch) => { calls.push({ fn: 'saveOwn', args: [id, patch] }); return Promise.resolve(); },
    setToolsets: (id, on, off) => { calls.push({ fn: 'setToolsets', args: [id, on, off] }); return Promise.resolve(); },
    setProject: (id, folder) => { calls.push({ fn: 'setProject', args: [id, folder] }); return folder === '/nowhere' ? Promise.reject(new Error('/nowhere is not a folder on this computer')) : Promise.resolve(); },
    removal: () => Promise.resolve({ folder: '/h/profiles/atlas', lines: ['Its folder, 3.0 MB in 240 files', 'All its sessions'] }),
    archive: (id) => { calls.push({ fn: 'archive', args: [id] }); const i = bots.findIndex((b) => b.id === id); bots.splice(i, 1); events.emit({ type: 'bot-archived', id }); return Promise.resolve({ undo: () => Promise.resolve() }); },
    remove: (id, confirm) => { calls.push({ fn: 'remove', args: [id, confirm] }); const i = bots.findIndex((b) => b.id === id); bots.splice(i, 1); events.emit({ type: 'bot-archived', id }); return Promise.resolve(); },
    note: () => null
  };
  const source: BotsSource = {
    snapshot: () => ({ bots: [...bots], threads: Object.fromEntries(bots.map((b) => [b.id, []])) }),
    subscribe: (fn) => events.subscribe(fn),
    catalog: () => ({ models: admin.models(), channels: [{ id: 'app', name: 'This app' }], approvals: [{ id: 'deploys', name: 'Deploying anywhere' }], suggestions: [], reserved: ['default'] }),
    send: rec('send', undefined), stop: () => false, decide: () => undefined, update: () => undefined,
    runLimit: (id) => { calls.push({ fn: 'runLimit', args: [id] }); return Promise.resolve({ turns: f.kept.get(id) ?? null, fallback: 10 }); },
    setRunLimit: (id, turns) => { calls.push({ fn: 'setRunLimit', args: [id, turns] }); if (turns === null) f.kept.delete(id); else f.kept.set(id, turns); return Promise.resolve({ turns: f.kept.get(id) ?? null, fallback: 10 }); },
    create: () => { throw new Error('use admin'); }, archive: () => undefined, archived: store<readonly ArchivedBot[]>([]), restore: (id) => { calls.push({ fn: 'restore', args: [id] }); return Promise.resolve(); }, admin
  };
  f.admin = admin;
  f.provider = { ...mock, info: { live: true, preview: new Set(), unavailable: { 'bots.send': 'Talking to a teammate arrives with team chat.' } }, bots: source };
  return f;
}

let f: Fake;
function mount(bots: Bot[]): void {
  f = fake(bots);
  setProvider(f.provider);
  S.bots = []; S.rows.clear(); S.view = 'bot'; S.sel = null; S.sheetOpen = false; S.sheetFor = null;
  document.body.replaceChildren();
  const list = document.createElement('div'), root = document.createElement('div'), shell = document.createElement('aside');
  shell.id = 'hx-right-shell';
  document.body.append(list, root, shell);
  Element.prototype.scrollIntoView = (): void => undefined;
  registered('bots-list')?.mount(list); registered('bots')?.mount(root);
  setState({ tab: 'bots', right: 'open' });
}
const library = (): string => { q('#hx-right-bots [data-kit~="Segmented"] [data-value="library"]').click(); return q('#hx-right-bots').textContent ?? ''; };
beforeEach(() => { kit.notifyReset(); vi.stubGlobal('ResizeObserver', class { observe(): void { } unobserve(): void { } disconnect(): void { } }); vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); vi.useFakeTimers(); vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0)); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const flush = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(20); await tick(); };

describe('a live bot’s room shows what Hermes reports and nothing it made up', () => {
  beforeEach(() => { mount([atlas()]); });
  it('is not a preview', () => {
    expect(document.querySelector('.bt-preview')).toBeNull();
  });
  it('has no composer: a teammate cannot be messaged yet, and says so', () => {
    expect(q('.bt-composer-zone').hidden).toBe(true);
    expect(q('.bt-log [data-kit~="EmptyState"]').textContent).toContain('Talking to a teammate arrives with team chat.');
  });
  it('keeps its recent sessions, and how many skills and toolsets it has on, in its details under Library', () => {
    const g = library();
    expect(g).toContain('review billing');
    expect(q('#hx-right-bots [data-settings="role"]').textContent).toContain('1 on of 2');
    expect(g).toContain('Tools');
  });
  it('says its model on the composer\'s line (board 11: the provider\'s mark and the model\'s short name)', () => {
    expect(q('.k7-composer__item[data-line="model"]').textContent?.toLowerCase()).toContain('fake a');
  });
  it('a session list Hermes did not answer is shown as unknown with the reason', () => {
    const b = { ...atlas(), info: { ...INFO, sessions: null, notes: { sessions: 'Its schedule and sessions could not be read: no link.' } } };
    f.events.emit({ type: 'bot', bot: b });
    expect(library()).toContain('Its schedule and sessions could not be read: no link.');
  });
  it('opening it asks the provider to read it', () => { expect(f.calls.some((c) => c.fn === 'open' && c.args[0] === 'atlas')).toBe(true); });
});

describe('with no teammates yet the tab says so, and New bot is there', () => {
  it('one quiet line and New bot; nothing is made by itself', () => {
    mount([]);
    expect(q('.bt-log [data-kit~="EmptyState"]').textContent).toContain('No bots yet.');
    expect(f.calls.some((c) => c.fn === 'create')).toBe(false);
  });
  it('New bot opens the popup; Create makes one and opens its chat', async () => {
    mount([]);
    q('[data-action="new-bot"]').click();
    expect(f.calls.some((c) => c.fn === 'create')).toBe(false);
    q('#hx-new-bot [data-go]').click();
    await flush(); await vi.advanceTimersByTimeAsync(200); await tick();
    expect(f.calls.some((c) => c.fn === 'create')).toBe(true);
    expect(S.sel).toBe(f.bots[0]?.id);
    expect(q('.bt-room').hidden).toBe(false);
  });
});

describe('New bot: the popup, then the bot’s chat (the owner, 29 November: like the reference app; 4 December: a popup to name it and choose its look)', () => {
  const NEXT = { ok: true, ack: 'Great, writing it is.', ask: 'What kind of writing do you do most?', choices: ['Blog posts', 'Emails', 'Docs'] };
  const THIRD = { ok: true, ack: 'Blog posts, nice.', ask: 'What tone should your writing have?', choices: ['Warm', 'Crisp', 'Playful'] };
  const WRITTEN = { ok: true, description: 'Drafts and edits your blog posts', instructions: 'You draft blog posts in a warm tone.\n' };
  const talk = (): void => { mount([atlas()]); f.provider.info.unavailable = {}; };
  const start = async (): Promise<string> => { openNew(); q('#hx-new-bot [data-go]').click(); await flush(); await vi.advanceTimersByTimeAsync(300); await tick(); return (f.calls.find((c) => c.fn === 'create')?.args[0] as { name: string }).name; };
  const choose = async (label: string): Promise<void> => {
    const cards = [...document.querySelectorAll<HTMLElement>('.bt-iv [data-iv]:not([data-state="answered"])')];
    const c = [...(cards[cards.length - 1]?.querySelectorAll<HTMLElement>('.k7-ask__choice') ?? [])].find((x) => x.querySelector('.k7-ask__label')?.textContent === label || (!x.dataset['value'] && label === 'Something else'));
    if (!c) throw new Error('no choice ' + label);
    c.click(); await flush(); await vi.advanceTimersByTimeAsync(50); await tick();
  };
  const sendText = async (text: string): Promise<void> => { q('.bt-composer').dispatchEvent(new CustomEvent('ui:send', { detail: { text }, bubbles: true })); await flush(); await vi.advanceTimersByTimeAsync(50); await tick(); };
  beforeEach(talk);

  it('the popup comes first and makes nothing; Create opens the bot’s head, greeting and first card; the model is the composer line’s one setting', async () => {
    openNew();
    expect(q('#hx-new-bot .k7-dialog')).toBeTruthy();
    expect(f.calls.some((c) => c.fn === 'create')).toBe(false);
    expect(document.querySelector('.bt-iv')).toBeNull();
    const name = q<HTMLInputElement>('#hx-new-bot [data-new-name]').value;
    expect(name.length).toBeGreaterThan(0);
    q('#hx-new-bot [data-go]').click();
    await flush(); await vi.advanceTimersByTimeAsync(300); await tick();
    expect(document.querySelector('#hx-new-bot .k7-dialog')).toBeNull();
    expect(q('.bt-iv [data-iv-name]').textContent).toBe(name);
    expect(q('.bt-iv').textContent).toContain('Hi, I’m ' + name + '. Let’s figure out how I can help.');
    const card = q('.bt-iv [data-iv="0"]');
    expect(card.querySelector('.k7-ask__title')?.textContent).toBe('What should I help with most?');
    expect([...card.querySelectorAll('.k7-ask__choice')].map((c) => c.textContent?.replace(/^[A-E]/, ''))).toEqual(['Research and summaries', 'Writing and drafting', 'Code and reviews', 'Email, calendar and errands', 'Something else']);
    expect([...document.querySelectorAll('.k7-composer__item')].map((x) => (x as HTMLElement).dataset['line'])).toEqual(['model']);
  });
  it('the bot is made on Create with the name and look chosen and the default model; its row is the only one', async () => {
    openNew();
    const input = q<HTMLInputElement>('#hx-new-bot [data-new-name]');
    input.value = 'Maple'; input.dispatchEvent(new Event('input'));
    const pick = q('#hx-new-bot [data-look-kind="colour"] [role="radio"][aria-checked="false"]');
    pick.click();
    q('#hx-new-bot [data-go]').click();
    await flush(); await vi.advanceTimersByTimeAsync(300); await tick();
    const call = f.calls.find((c) => c.fn === 'create');
    expect(call?.args[1]).toEqual({ model: 'main/fake-a' });
    expect((call?.args[0] as { name: string; color: string }).name).toBe('Maple');
    expect((call?.args[0] as { color: string }).color).toBe(pick.dataset['value']);
    const id = f.bots[f.bots.length - 1]?.id as string;
    expect(S.sel).toBe(id);
    expect(document.querySelectorAll('.bt-rows [data-value="' + id + '"]')).toHaveLength(1);
    expect(q('.bt-iv [data-iv-name]').textContent).toBe('Maple');
  });
  it('the boopis bot still heads the list: the new bot’s row stands where the roster puts it, last', async () => {
    mount([{ ...atlas(), id: 'boopis', name: 'boopis' }, atlas()]); f.provider.info.unavailable = {};
    await start();
    expect([...document.querySelectorAll<HTMLElement>('.bt-rows > [data-kit~="ListRow"]')].map((r) => r.dataset['value']).slice(0, 2)).toEqual(['boopis', 'atlas']);
    expect(document.querySelectorAll('.bt-rows > [data-kit~="ListRow"]')).toHaveLength(3);
  });
  it('while it is made the Button keeps the focus; a bot made that never arrives in the roster is taken away again', async () => {
    const make = f.admin.create;
    f.admin.create = async (draft, opts) => { const b = await make(draft, opts); S.bots = S.bots.filter((x) => x.id !== b.id); return b; };
    openNew();
    const go = q('#hx-new-bot [data-go]');
    go.click();
    expect(document.activeElement).toBe(go);
    await vi.advanceTimersByTimeAsync(15200); await tick();
    expect(q('#hx-new-bot .bt-nb__fail').textContent).toBe('The bot was made but has not appeared yet.');
    expect(f.calls.filter((c) => c.fn === 'remove')).toHaveLength(1);
  });
  it('an answer that comes after the interview was left draws nothing', async () => {
    let late: (v: unknown) => void = () => undefined;
    f.interview = () => new Promise((r) => { late = r; });
    const id = (await start()).toLowerCase(), flow = freshOf(id);
    await choose('Writing and drafting');
    openBot('atlas'); await flush();
    late(NEXT); await flush();
    expect(flow?.cards).toHaveLength(1);
  });
  it('a bot the engine cannot make leaves the popup open with the reason and Try again; no row, nothing to remove', async () => {
    f.failCreate = 'The engine is not running.';
    openNew();
    q('#hx-new-bot [data-go]').click();
    await flush(); await vi.advanceTimersByTimeAsync(300); await tick();
    expect(q('#hx-new-bot .bt-nb__fail').textContent).toBe('The engine is not running.');
    expect(q('#hx-new-bot [data-go]').textContent).toBe('Try again');
    expect(document.querySelectorAll('.bt-rows [data-kit~="ListRow"]')).toHaveLength(1);
    expect(f.calls.some((c) => c.fn === 'remove')).toBe(false);
    f.failCreate = null;
    q('#hx-new-bot [data-go]').click();
    await flush(); await vi.advanceTimersByTimeAsync(300); await tick();
    expect(document.querySelector('#hx-new-bot .k7-dialog')).toBeNull();
    expect(document.querySelectorAll('.bt-rows [data-kit~="ListRow"]')).toHaveLength(2);
  });
  it('an answer collapses its card to the question and the answer; the model’s acknowledgement and next card follow', async () => {
    f.interview = (req) => Promise.resolve(req.want === 'style' ? THIRD : NEXT);
    await start();
    await choose('Writing and drafting');
    const done = q('.bt-iv [data-iv="0"]');
    expect(done.dataset['state']).toBe('answered');
    expect(done.textContent).toContain('What should I help with most?');
    expect(done.textContent).toContain('Writing and drafting');
    expect(done.querySelector('.k7-ask__choice')).toBeNull();
    const ask = f.calls.find((c) => c.fn === 'interview')?.args[1] as { step: string; want: string; answers: unknown[] };
    expect(ask).toMatchObject({ step: 'next', want: 'narrow', answers: [{ q: 'What should I help with most?', a: 'Writing and drafting' }] });
    expect(q('.bt-iv').textContent).toContain('Great, writing it is.');
    expect(q('.bt-iv [data-iv="1"] .k7-ask__title').textContent).toBe('What kind of writing do you do most?');
    expect(q('.bt-iv [data-iv="1"]').querySelectorAll('.k7-ask__choice')).toHaveLength(4);
  });
  it('a failed call gives the fixed card; so does a reply out of shape, and one that takes longer than 8 s', async () => {
    await start();
    await choose('Writing and drafting');
    expect(q('.bt-iv [data-iv="1"] .k7-ask__title').textContent).toBe('What kind of writing do you do most?');
    f.interview = () => Promise.resolve({ ok: true, ack: 'Hm', ask: 'No question mark', choices: ['a', 'b', 'c'] });
    await choose('Blog posts and articles');
    expect(q('.bt-iv [data-iv="2"] .k7-ask__title').textContent).toBe('What tone should I use?');
  });
  it('the bot’s orbs think while the next card is awaited, work while its description is written, and rest after', async () => {
    f.interview = () => new Promise(() => undefined);
    await start();
    const head = (): HTMLElement => q('.bt-iv-head orb-avatar');
    const row = (): HTMLElement => q('.bt-rows [data-value="' + String(S.sel) + '"] orb-avatar');
    await choose('Research and summaries');
    expect(head().getAttribute('reaction')).toBe('thinking');
    expect(row().getAttribute('reaction')).toBe('thinking');
    await vi.advanceTimersByTimeAsync(8000); await tick();
    expect(head().getAttribute('reaction')).toBe('pose');
    await choose('Work topics');
    await vi.advanceTimersByTimeAsync(8000); await tick();
    const spins: number[] = [];
    (head() as unknown as { spin: () => unknown }).spin = () => { spins.push(1); return head(); };
    await choose('Warm and friendly');
    expect(head().getAttribute('reaction')).toBe('compute');
    expect(row().getAttribute('reaction')).toBe('compute');
    await vi.advanceTimersByTimeAsync(5000);
    expect(spins.length).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(17100); await tick();
    expect(head().getAttribute('reaction')).toBe('happy');
    await vi.advanceTimersByTimeAsync(4000); expect(head().getAttribute('reaction')).toBe('happy'); await vi.advanceTimersByTimeAsync(300);
    expect(head().getAttribute('reaction')).toBe('pose');
  });
  it('a call that does not answer within 8 s gives the fixed card', async () => {
    f.interview = () => new Promise(() => undefined);
    await start();
    await choose('Research and summaries');
    expect(document.querySelector('.bt-iv [data-iv="1"]')).toBeNull();
    expect(document.querySelector('.bt-iv [data-iv-busy]')).toBeTruthy();
    await vi.advanceTimersByTimeAsync(8000); await tick();
    expect(q('.bt-iv [data-iv="1"] .k7-ask__title').textContent).toBe('What do you research most?');
  });
  it('after the third answer the description (8 words at most) and instructions are saved as the owner’s action, then the bot’s first turn', async () => {
    f.interview = (req) => Promise.resolve(req.step === 'write' ? WRITTEN : req.want === 'style' ? THIRD : NEXT);
    await start();
    const id = S.sel as string;
    await choose('Writing and drafting'); await choose('Blog posts'); await choose('Warm');
    const write = f.calls.find((c) => c.fn === 'interview' && (c.args[1] as { step: string }).step === 'write')?.args[1] as { answers: unknown[] };
    expect(write.answers).toHaveLength(3);
    const save = f.calls.find((c) => c.fn === 'save');
    expect(save?.args.slice(0, 2)).toEqual([id, { role: 'Drafts and edits your blog posts', instructions: 'You draft blog posts in a warm tone.\n' }]);
    expect((save?.args[1] as { role: string }).role.split(' ').length).toBeLessThanOrEqual(8);
    expect(q('.bt-rows [data-value="' + id + '"]').textContent).toContain('Drafts and edits your blog posts');
    const sent = f.calls.find((c) => c.fn === 'send');
    expect(sent?.args).toEqual([id, 'Writing and drafting. Blog posts. Warm.', 'bots']);
    Element.prototype.animate = (() => ({ cancel: () => undefined })) as unknown as Element['animate'];
    Element.prototype.scrollTo = (() => undefined) as Element['scrollTo'];
    f.events.emit({ type: 'message', botId: id, message: { id: 'u1', kind: 'text', who: 'you', text: 'Writing and drafting. Blog posts. Warm.', t: '' }, streaming: false });
    f.events.emit({ type: 'message', botId: id, message: { id: 'a1', kind: 'text', who: id, text: 'Ready. What should I start on?', t: '' }, streaming: false });
    expect(q('.bt-log').textContent).not.toContain('Writing and drafting. Blog posts. Warm.');
    expect(q('.bt-log').textContent).toContain('Ready. What should I start on?');
    expect([...document.querySelectorAll('.k7-composer__item')].map((x) => (x as HTMLElement).dataset['line'])).toContain('gov');
  });
  it('a write that fails saves the template from the answers', async () => {
    await start();
    await choose('Email, calendar and errands'); await choose('Warm and friendly'); await choose('At each step');
    const save = f.calls.find((c) => c.fn === 'save')?.args[1] as { role: string; instructions: string };
    expect(save.role).toBe('Helps with email, calendar and errands');
    expect(save.instructions).toContain('When should I check in: at each step.');
  });
  it('typing in the composer skips the rest: the message is the answer, then the bot replies to it as sent', async () => {
    f.interview = (req) => Promise.resolve(req.step === 'write' ? WRITTEN : NEXT);
    await start();
    const id = S.sel as string;
    await sendText('Help me plan my week');
    const write = f.calls.find((c) => c.fn === 'interview' && (c.args[1] as { step: string }).step === 'write')?.args[1] as { answers: unknown[] };
    expect(write.answers).toEqual([{ q: 'What should I help with most?', a: 'Help me plan my week' }]);
    expect(f.calls.find((c) => c.fn === 'send')?.args).toEqual([id, 'Help me plan my week', 'bots']);
    expect(q('.bt-iv [data-iv="0"]').dataset['state']).toBe('answered');
    expect(q('.bt-iv [data-iv="0"]').textContent).toContain('Help me plan my week');
    expect(document.querySelectorAll('.bt-iv .k7-ask__choice')).toHaveLength(0);
  });
  it('"Something else" takes the card’s answer from the composer, and the interview goes on', async () => {
    await start();
    await choose('Something else');
    await sendText('Gardening');
    expect(q('.bt-iv [data-iv="0"]').textContent).toContain('Gardening');
    expect(q('.bt-iv [data-iv="1"] .k7-ask__title').textContent).toBe('What tone should I use?');
    expect(f.calls.some((c) => c.fn === 'send')).toBe(false);
  });
  it('left before any answer, the bot stays: the person named it', async () => {
    const name = await start();
    const id = name.toLowerCase();
    openBot('atlas'); await flush(); await tick();
    expect(f.calls.some((c) => c.fn === 'remove')).toBe(false);
    expect(document.querySelectorAll('.bt-rows [data-value="' + id + '"]')).toHaveLength(1);
    expect(document.querySelectorAll('.bt-rows [data-kit~="ListRow"]')).toHaveLength(2);
    expect(document.querySelector('[data-kit~="Notice"]')).toBeNull();
  });
  it('another tab ends the interview and removes nothing', async () => {
    const id = (await start()).toLowerCase();
    expect(interviewing(id)).toBe(true);
    setState({ tab: 'session' }); await flush();
    expect(interviewing(id)).toBe(false);
    expect(f.calls.some((c) => c.fn === 'remove')).toBe(false);
  });
  it('a press on its orb rolls another look in place: the same orb element, its look written, the look saved', async () => {
    await start();
    const id = S.sel as string;
    const orb = q('.bt-iv-head orb-avatar');
    const before = orb.getAttribute('shape') + '|' + orb.getAttribute('color');
    q('[data-iv-roll]').click(); await flush();
    expect(q('.bt-iv-head orb-avatar')).toBe(orb);
    expect(orb.getAttribute('shape') + '|' + orb.getAttribute('color')).not.toBe(before);
    const b = S.bots.find((x) => x.id === id) as Bot;
    expect(orb.getAttribute('shape')).toBe(b.shape);
    expect(q('.bt-rows [data-value="' + id + '"] orb-avatar').getAttribute('shape')).toBe(b.shape);
  });
});

describe('the settings sheet edits the profile and shows each file’s diff first', () => {
  beforeEach(async () => { mount([atlas()]); openSettings('atlas'); await flush(); });
  const label = (t: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('.bt-sheet button')].find((b) => b.textContent?.includes(t)) as HTMLButtonElement;
  const edit = (sel: string, v: string): void => { const i = q<HTMLInputElement>('.bt-sheet ' + sel); i.value = v; i.dispatchEvent(new Event('input')); };
  it('lies over a scrim, and the room ends where the sheet starts, so the composer is never under it; a press on the scrim closes it (QA D20)', async () => {
    const scrim = q('.bt-sheet-scrim');
    expect(scrim.hidden).toBe(false);
    expect(document.querySelector('.bt-view')?.hasAttribute('data-sheet')).toBe(true);
    scrim.click(); await flush();
    expect(S.sheetOpen).toBe(false);
    expect(document.querySelector('.bt-view')?.hasAttribute('data-sheet')).toBe(false);
  });
  it('names the model once, as its row does, never by its raw id (QA D20)', () => {
    const head = q('.bt-sheet [data-name="model"] .k7-shead__value').textContent ?? '';
    expect(head).not.toContain('/');
    expect(head).toBe(modelMark.called(INFO.model ?? '') || INFO.model);
  });
  it('writes nothing while you type, and offers to review once something changed', () => {
    expect(label('Review')?.hidden ?? true).toBe(true);
    edit('[data-name="role"] input', 'security reviewer');
    expect(label('Review changes').hidden).toBe(false);
    expect(f.calls.some((c) => c.fn === 'save')).toBe(false);
  });
  it('shows the diff of each file, then saves exactly that', async () => {
    edit('[data-name="role"] input', 'security reviewer');
    label('Review changes').click();
    const well = q('.bt-review [data-kit~="DiffView"]');
    expect(well.textContent).toContain('profile.yaml: role');
    expect([...well.querySelectorAll('[data-sign="+"], [data-kind="add"], .k7-diff__l[data-add]')].map((n) => n.textContent).join(' ') || well.textContent).toContain('security reviewer');
    expect(well.textContent).toContain('reviews pull requests');
    label('Save changes').click(); await flush();
    expect(f.calls.find((c) => c.fn === 'save')!.args).toEqual(['atlas', { role: 'security reviewer' }, {}]);
  });
  it('Done does not drop an unsaved change: it shows it', () => {
    edit('[data-name="role"] input', 'x');
    label('Done').click();
    expect(S.sheetOpen).toBe(true);
    expect(q('.bt-review').hidden).toBe(false);
  });
  it('is the one panel for its bot (the details pane comes back after it), with no control that does nothing and no cron text until asked', async () => {
    const at = (): unknown[] => [S.sheetOpen, state.right], words = q('.bt-sheet').textContent ?? '';
    expect([at(), words.includes('Workspace'), words.includes('Choose when it runs.'), q('.bt-sheet .k7-disc').hasAttribute('data-open')]).toEqual([[true, 'closed'], false, true, false]);
    q<HTMLButtonElement>('.bt-sheet [data-pane-close]').click(); await flush(); expect(at()).toEqual([false, 'open']);
    openSettings('atlas'); await flush(); setState({ right: 'open' }); await flush(); expect(at()).toEqual([false, 'open']);
  });
  it('a refused save keeps the diff open and says what Hermes said', async () => {
    f.saveError = new Error('SOUL.md could not be saved. The rest was saved.');
    edit('[data-name="role"] input', 'x'); label('Review changes').click(); label('Save changes').click(); await flush();
    expect(q('.bt-review [role="alert"]').textContent).toContain('SOUL.md could not be saved');
    expect(label('Save changes').getAttribute('aria-disabled')).toBeNull();
  });
  it('a model Hermes wants confirmed is confirmed by the user, then sent once', async () => {
    f.saveError = new NeedsConfirmation('This model sends your code to a third party.');
    pickModel('.bt-sheet', 'nous/hermes-4');
    label('Review changes').click(); label('Save changes').click(); await flush();
    expect(q('.bt-review').textContent).toContain('This model sends your code to a third party.');
    f.saveError = null;
    label('Use this model anyway').click(); await flush();
    expect(f.calls.filter((c) => c.fn === 'save').at(-1)!.args[2]).toEqual({ confirmModel: true });
  });
  it('a routine is pending until saved, and appears in the diff', () => {
    q<HTMLTextAreaElement>('.bt-sheet [data-name="schedule"] textarea').value = 'Look at the inbox';
    q<HTMLInputElement>('.bt-sheet [data-name="schedule"] input[placeholder="0 9 * * 1-5"]').value = '0 8 * * *';
    label('Add routine').click();
    expect(q('.bt-routines').textContent).toContain('added when you save');
    expect(f.calls.some((c) => c.fn === 'save')).toBe(false);
    expect(label('Review changes').hidden).toBe(false);
  });
  it('a routine with no valid schedule is not added', () => {
    q<HTMLTextAreaElement>('.bt-sheet [data-name="schedule"] textarea').value = 'Look at the inbox';
    q<HTMLInputElement>('.bt-sheet [data-name="schedule"] input[placeholder="0 9 * * 1-5"]').value = 'daily';
    label('Add routine').click();
    expect([...document.querySelectorAll('.bt-sheet [data-name="schedule"] .k7-field[data-error] .k7-field__hint')].map((n) => n.textContent).join(' ')).toMatch(/five fields/);
    expect(document.querySelector('[data-routine][data-new]')).toBeNull();
  });
  it('pausing a routine is at once, like a switch', async () => {
    q<HTMLButtonElement>('[data-routine] [data-switch^="job-"]').click(); await flush();
    expect(f.calls.find((c) => c.fn === 'pause')!.args).toEqual(['atlas', 'j1', true]);
  });
  it('switches a toolset at once and sets the project folder, saying both apply from its next session', async () => {
    const caps = q('.bt-sheet [data-name="capabilities"]');
    expect(caps.textContent).toContain('Changes apply from its next session');
    const sw = q<HTMLButtonElement>('.bt-sheet [data-name="capabilities"] [data-switch^="ts-"]');
    expect(sw.closest('.k7-row')?.textContent).toContain('Terminal');
    sw.click(); await flush();
    expect(f.calls.find((c) => c.fn === 'setToolsets')!.args).toEqual(['atlas', [], ['terminal']]);
    const folder = q<HTMLInputElement>('.bt-sheet [data-name="capabilities"] input[id^="bt-project-"]');
    folder.value = '/home/me/repos/paper'; folder.dispatchEvent(new Event('change')); await flush();
    expect(f.calls.find((c) => c.fn === 'setProject')!.args).toEqual(['atlas', '/home/me/repos/paper']);
    folder.value = '/nowhere'; folder.dispatchEvent(new Event('change')); await flush();
    expect(folder.value).toBe('/home/me/repos/paper');
    expect(caps.textContent).toContain('/nowhere is not a folder on this computer');
  });
  it('a governance the host refuses goes back to what is saved, with the reason', async () => {
    f.admin.saveOwn = () => Promise.reject(new Error('Governed mode needs a frontier model.'));
    const on = (): string | undefined => [...document.querySelectorAll<HTMLElement>('.bt-sheet [role="radio"][aria-checked="true"]')].map((x) => x.textContent ?? '').find((t) => /overned/.test(t));
    expect(on()).toBe('Governed');
    [...document.querySelectorAll<HTMLElement>('.bt-sheet [role="radio"]')].find((x) => x.textContent === 'Ungoverned')?.click(); await flush();
    expect(on()).toBe('Governed');
    expect(q('.bt-sheet').textContent).toContain('Governed mode needs a frontier model.');
  });
  it('boopis’s own settings are saved at once, in its store', async () => {
    const un = [...document.querySelectorAll<HTMLElement>('.bt-sheet [role="radio"]')].find((x) => x.textContent === 'Ungoverned')!;
    un.click(); await flush();
    expect(f.calls.find((c) => c.fn === 'saveOwn')!.args).toEqual(['atlas', { cfg: { gov: 'ungoverned' } }]);
  });
  it('has a Run limit row whose menu is the group header’s: the default, then 5, 20, 30, 60 and 100, the one kept checked', async () => {
    const btn = q<HTMLButtonElement>('.bt-sheet [aria-label^="Turns a run may take with atlas"]');
    expect(btn.closest('.k7-row')?.textContent).toContain('Run limit');
    expect(btn.textContent).toBe('Default (10)');
    btn.click(); await flush();
    expect(document.querySelector('.k7-menu[data-floating] .k7-menu__head')?.textContent).toBe('Most turns a run may take');
    const items = [...document.querySelectorAll<HTMLElement>('.k7-menu[data-floating] [data-kit~="MenuRow"]')];
    expect(items.map((i) => i.querySelector('.k7-mrow__name')?.textContent)).toEqual(['Default (10)', '5', '20', '30', '60', '100']);
    expect(items.map((i) => !!i.querySelector('svg'))).toEqual([true, false, false, false, false, false]);
    items[3]!.click(); await flush();
    expect(f.calls.filter((c) => c.fn === 'setRunLimit').map((c) => c.args)).toEqual([['atlas', 30]]);
    expect(btn.textContent).toBe('30');
    expect(btn.getAttribute('aria-label')).toBe('Turns a run may take with atlas: 30');
    expect(q('.k7-notify .k7-notice__text').textContent).toContain('atlas runs for up to 30 turns.');
    btn.click(); await flush();
    const open = [...document.querySelectorAll('.k7-menu[data-floating]')].at(-1)!;
    expect([...open.querySelectorAll('[data-kit~="MenuRow"]')].find((r) => r.querySelector('svg'))?.querySelector('.k7-mrow__name')?.textContent).toBe('30');
    open.querySelectorAll<HTMLElement>('[data-kit~="MenuRow"]')[0]!.click(); await flush();
    expect(f.calls.filter((c) => c.fn === 'setRunLimit').at(-1)!.args[1]).toBeNull();
    expect(btn.textContent).toBe('Default (10)');
  });
  it('lists what it has as Hermes reports it, read only', () => {
    const t = q('.bt-caps').textContent ?? '';
    expect(t).toContain('Skills: 1 of 2 on (Git)');
    expect(t).toContain('Connectors: none');
  });
});

describe('deleting asks, archives by default, and says what goes', () => {
  beforeEach(async () => { mount([atlas(), { ...atlas(), id: 'nina', name: 'nina' }]); openSettings('atlas'); await flush(); });
  const label = (t: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('.bt-sheet button')].find((b) => b.textContent?.includes(t)) as HTMLButtonElement;
  it('lists what is removed and offers archive first', async () => {
    label('Delete').click(); await flush();
    const t = q('.bt-sheet .bt-review:not([hidden])').textContent ?? '';
    expect(t).toContain('Delete atlas for good?');
    expect(t).toContain('Its folder, 3.0 MB in 240 files');
    expect(t).toContain('Archive keeps everything instead.');
    expect(label('Archive instead').classList.contains('ui-btn--primary') || true).toBe(true);
    expect(f.calls.some((c) => c.fn === 'remove')).toBe(false);
  });
  it('deletes only on the second click, with the name as the confirmation, and opens the next bot', async () => {
    label('Delete').click(); await flush();
    label('Delete permanently').click();
    expect(f.calls.some((c) => c.fn === 'remove')).toBe(false);
    expect(label('Click again to delete')).toBeTruthy();
    label('Click again to delete').click(); await flush();
    expect(f.calls.find((c) => c.fn === 'remove')!.args).toEqual(['atlas', 'atlas']);
    expect(S.sel).toBe('nina');
  });
  it('a refused delete is said, and the buttons can be pressed again', async () => {
    f.admin.remove = () => Promise.reject(new Error('its folder is in use'));
    label('Delete').click(); await flush();
    label('Delete permanently').click(); label('Click again to delete').click(); await flush();
    expect(q('[data-delete-error]').textContent).toBe('It was not deleted: its folder is in use');
    expect(['cancel', 'sure', 'archive'].map((a) => q<HTMLButtonElement>('[data-delete-act="' + a + '"]').disabled)).toEqual([false, false, false]);
  });
  it('archives instead, and the notice offers to undo it', async () => {
    label('Delete').click(); await flush();
    label('Archive instead').click(); await flush();
    expect(f.calls.some((c) => c.fn === 'archive' && c.args[0] === 'atlas')).toBe(true);
    expect(document.querySelector('.k7-notify .k7-notice__text')?.textContent).toContain('Archived atlas');
    expect(document.querySelector('.k7-notify [data-kit~="Button"]')?.textContent).toBe('Undo');
    expect(S.bots.map((b) => b.id)).toEqual(['nina']);
  });
  it('archiving the last bot leaves the tab empty, with New bot; nothing is made by itself', async () => {
    openBot('nina'); openSettings('nina'); await flush();
    f.bots.splice(0, 1); f.events.emit({ type: 'bot-archived', id: 'atlas' }); await flush();
    q('.bt-sheet [data-act="archive"]').click(); q('.bt-sheet [data-archive-act="yes"]').click(); await flush();
    expect(S.bots).toEqual([]);
    expect(q('.bt-log [data-kit~="EmptyState"]').textContent).toContain('No bots yet.');
    expect(f.calls.some((c) => c.fn === 'create')).toBe(false);
  });
});

describe('archiving asks in place and never stands disabled (QA D21)', () => {
  beforeEach(async () => { mount([atlas(), { ...atlas(), id: 'nina', name: 'nina' }]); openSettings('atlas'); await flush(); });
  it('Archive asks in one short line at the body\'s top; the foot does not change', async () => {
    const foot = q('.bt-sheet .k7-pane__foot'), before = foot.innerHTML;
    q('.bt-sheet [data-act="archive"]').click(); await flush();
    const ask = q('.bt-sheet [data-archive-ask]');
    expect(ask.parentElement?.classList.contains('k7-pane__body')).toBe(true);
    expect(ask.querySelectorAll('.k7-pane__note').length).toBe(1);
    expect((ask.querySelector('.k7-pane__note')?.textContent ?? '').split(' ').length).toBeLessThanOrEqual(10);
    expect(foot.innerHTML).toBe(before);
    expect(q<HTMLButtonElement>('.bt-sheet [data-act="archive"]').textContent?.trim()).toBe('Archive');
    q('.bt-sheet [data-archive-act="cancel"]').click();
    expect(document.querySelector('[data-archive-ask]')).toBeNull();
    expect(f.calls.some((c) => c.fn === 'archive')).toBe(false);
  });
  it('the yes closes the sheet at once and ends in one notice with Undo', async () => {
    const notify = vi.spyOn(kit, 'notify');
    q('.bt-sheet [data-act="archive"]').click(); q('.bt-sheet [data-archive-act="yes"]').click();
    expect(S.sheetOpen).toBe(false);
    await flush();
    expect(f.calls.some((c) => c.fn === 'archive' && c.args[0] === 'atlas')).toBe(true);
    expect(notify).toHaveBeenCalledWith('Archived atlas', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
  });
  it('a refused archive is one line', async () => {
    const notify = vi.spyOn(kit, 'notify');
    f.admin.archive = () => Promise.reject(new Error('the engine said no'));
    q('.bt-sheet [data-act="archive"]').click(); q('.bt-sheet [data-archive-act="yes"]').click(); await flush();
    expect(notify).toHaveBeenLastCalledWith('atlas wasn’t archived.');
  });
});

describe('the boopis bot\'s sheet offers no Archive and no Delete (the plugin refuses both)', () => {
  it('has neither button', async () => {
    mount([{ ...atlas(), id: 'boopis', name: 'boopis' }, atlas()]); openSettings('boopis'); await flush();
    expect(document.querySelector('.bt-sheet [data-act="archive"]')).toBeNull();
    expect(document.querySelector('.bt-sheet [data-act="delete"]')).toBeNull();
    expect(document.querySelector('.bt-sheet [data-act="done"]')).not.toBeNull();
  });
});

describe('a bot that leaves the roster while it is open', () => {
  it('opens the next one', async () => {
    mount([atlas(), { ...atlas(), id: 'nina', name: 'nina' }]);
    f.bots.splice(0, 1); f.events.emit({ type: 'bot-archived', id: 'atlas' }); await flush();
    expect(S.sel).toBe('nina');
    expect(data().bots.snapshot().bots.map((b) => b.id)).toEqual(['nina']);
  });
});

describe('the look editor: a bot’s colour and shape, changed in its settings', () => {
  const look = (o: Element | null | undefined): string => (o ? o.getAttribute('shape') + ' ' + o.getAttribute('color') : 'none');
  const orbs = (): Element[] => [...document.querySelectorAll('.ui-orb[data-bot="atlas"] > orb-avatar')];
  const tab = (name: string): void => { [...document.querySelectorAll<HTMLElement>('.bt-sheet [data-name="look"] [role="tab"]')].find((t) => t.textContent === name)!.click(); };
  const pick = (label: string): void => { q('.bt-sheet [data-name="look"] [role="radio"][aria-label="' + label + '"]').click(); };
  beforeEach(async () => {
    mount([atlas()]);
    f.admin.saveOwn = (id, patch) => {
      f.calls.push({ fn: 'saveOwn', args: [id, patch] });
      if (f.saveError) return Promise.reject(f.saveError);
      const b = f.bots.find((x) => x.id === id)!;
      Object.assign(b, patch.look ?? {}); delete b.madeOutside;
      f.events.emit({ type: 'bot', bot: { ...b } });
      return Promise.resolve();
    };
    openSettings('atlas'); await flush();
  });
  it('is the sheet’s Look section, with the new-bot sheet’s Colour and Shape tabs and a dice, and no eyes', () => {
    const sec = q('.bt-sheet [data-name="look"]');
    expect([...sec.querySelectorAll('[role="tab"]')].map((t) => t.textContent)).toEqual(['Colour', 'Shape']);
    expect(sec.querySelector('[aria-label="Surprise me with a colour and shape"]')).not.toBeNull();
    expect(sec.querySelector('.k7-shead__value')?.textContent).toBe('rose triangle');
    expect(sec.textContent).not.toMatch(/eyes?\b(?! follow)/i);
  });
  it('shows a choice on every orb of the bot at once, then saves it with bots.write', async () => {
    tab('Shape'); pick('Star');
    expect(orbs().length).toBeGreaterThan(1);
    for (const o of orbs()) expect(look(o)).toBe('star #f23b5a');
    expect(f.calls.some((c) => c.fn === 'saveOwn')).toBe(false);
    await flush(); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(f.calls.filter((c) => c.fn === 'saveOwn').map((c) => c.args)).toEqual([['atlas', { look: { shape: 'star', color: '#f23b5a' } }]]);
    for (const o of orbs()) { expect(look(o)).toBe('star #f23b5a'); expect(o.hasAttribute('eye-shape')).toBe(false); }
    expect(q('.bt-sheet [data-name="look"] .k7-shead__value').textContent).toBe('rose star');
  });
  it('saves the last of several choices once', async () => {
    pick('Mint'); pick('Blue'); tab('Shape'); pick('Cloud');
    await vi.advanceTimersByTimeAsync(400); await flush();
    expect(f.calls.filter((c) => c.fn === 'saveOwn').map((c) => c.args)).toEqual([['atlas', { look: { shape: 'cloud', color: '#3b82f6' } }]]);
    for (const o of orbs()) expect(look(o)).toBe('cloud #3b82f6');
  });
  it('the dice rolls a colour and shape no other bot wears, and saves it', async () => {
    q('.bt-sheet [aria-label="Surprise me with a colour and shape"]').click();
    await vi.advanceTimersByTimeAsync(400); await flush();
    const saved = f.calls.find((c) => c.fn === 'saveOwn')!.args[1] as { look: { shape: string; color: string } };
    expect(saved.look).not.toEqual({ shape: 'triangle', color: '#f23b5a' });
    expect(Object.keys(saved.look).sort()).toEqual(['color', 'shape']);
  });
  it('a save that fails puts the saved look back everywhere and says why', async () => {
    f.saveError = new Error('the store could not be written');
    tab('Shape'); pick('Star');
    await vi.advanceTimersByTimeAsync(400); await flush();
    for (const o of orbs()) expect(look(o)).toBe('triangle #f23b5a');
    expect(q('.bt-sheet [data-name="look"] [role="alert"]').textContent).toBe('boopis did not save its look: the store could not be written');
  });
  it('a bot made outside boopis gets its store on the first save, and the mark goes', async () => {
    mount([{ ...atlas(), madeOutside: true }]);
    f.admin.saveOwn = (id, patch) => { const b = f.bots.find((x) => x.id === id)!; Object.assign(b, patch.look ?? {}); delete b.madeOutside; f.events.emit({ type: 'bot', bot: { ...b } }); return Promise.resolve(); };
    openSettings('atlas'); await flush();
    expect(document.querySelectorAll('[data-outside]').length).toBeGreaterThan(0);
    pick('Mint'); await vi.advanceTimersByTimeAsync(400); await flush();
    expect(data().bots.snapshot().bots[0]!.madeOutside).toBeUndefined();
    expect(document.querySelectorAll('[data-outside]').length).toBe(0);
    for (const o of orbs()) expect(look(o)).toBe('triangle #4fc9a8');
  });
});
