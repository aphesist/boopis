// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { on } from '../../core/bus';
import { needsOf, registered } from '../../core/registry';
import { KEYS, writeJSON } from '../../core/settings';
import { setState, state } from '../../core/state';
import { BOOPIS_ID, setProvider } from '../../data';
import type { ApprovalMessage, Bot, BotsEvent, DataProvider, Group, GroupsEvent, TeamPlan, ThreadMessage } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { FIRST_RUN_PLAN, boardFirstRunBots } from '../../lab/board-fixtures';
import '../cards';
import { openGroup } from './group-room';
import { S } from './model';
import { openBot } from './room';
import { closeSettings, openSettings } from './settings';
import './index';

let p: DataProvider, tell: (e: BotsEvent) => void, tellGroup: (e: GroupsEvent) => void, decide: ReturnType<typeof vi.fn>;
const flush = async (ms = 40): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); };
const q = <T extends HTMLElement = HTMLElement>(s: string): T => { const n = document.querySelector<T>(s); if (!n) throw new Error('missing ' + s); return n; };
const roster = (): readonly Bot[] => p.bots.snapshot().bots;
const names = (): string[] => [...document.querySelectorAll<HTMLElement>('#hx-list-bots .bt-rows > [data-value]')].map((r) => r.dataset['value'] ?? '');
const status = (): HTMLElement | null => document.querySelector('.bt-room:not(.bt-group) .bt-log > .k7-status');
const text = (id: string, body: string, who = 'atlas'): ThreadMessage => ({ kind: 'text', id, who, t: '10:05', text: body } as ThreadMessage);
const APPROVAL = { kind: 'approval', id: 'ap', who: 'atlas', t: '10:06', data: { title: 'Deploy', payload: 'make deploy' } } as unknown as ApprovalMessage;
const thread = (messages: ThreadMessage[], botId = 'atlas'): void => { tell({ type: 'thread', botId, messages }); };
const key = (el: HTMLElement, k: string): void => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); };

async function boot(change: (base: DataProvider) => Partial<DataProvider> = () => ({})): Promise<void> {
  const base = createMockProvider({ simulate: false, fixtures: ['groups'] });
  decide = vi.fn();
  p = { ...base, ...change(base) };
  const bots = p.bots, groups = p.groups;
  p = { ...p,
    bots: { ...bots, decide, subscribe: (fn: (e: BotsEvent) => void) => { tell = fn; return bots.subscribe(fn); } } as DataProvider['bots'],
    groups: { ...groups, subscribe: (fn: (e: GroupsEvent) => void) => { tellGroup = fn; return groups.subscribe(fn); } } as DataProvider['groups'] };
  setProvider(p);
  Object.assign(S, { bots: [], view: 'bot', sel: null });
  document.body.innerHTML = '<div id="hx-list-bots"></div><div id="hx-view-bots"></div><div id="hx-sr"></div>';
  registered('bots-list')?.mount(q('#hx-list-bots')); registered('bots')?.mount(q('#hx-view-bots'));
  setState({ tab: 'bots' });
  openBot('atlas'); await flush();
}
beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe = (): void => undefined; unobserve = (): void => undefined; disconnect = (): void => undefined; });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.assign(Element.prototype, { animate: () => undefined, scrollIntoView: () => undefined });
  await boot();
});
afterEach(() => { vi.advanceTimersByTime(100); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the roster', () => {
  it('sample bots never count as needing you', async () => {
    expect(needsOf('bots')?.ids().length).toBeGreaterThan(0);
    await boot((b) => ({ info: { ...b.info, preview: new Set(['bots']) } as DataProvider['info'] }));
    expect(needsOf('bots')?.ids()).toEqual([]);
  });
  it('the boopis bot heads the list, wherever the roster has it', async () => {
    await boot((b) => { const s = b.bots.snapshot(), main = { ...(s.bots[0] as Bot), id: BOOPIS_ID, name: 'boopis' }; return { bots: { ...b.bots, snapshot: () => ({ ...s, bots: [...s.bots.filter((x) => x.id !== BOOPIS_ID), main] }) } }; });
    expect(names()[0]).toBe(BOOPIS_ID);
  });
  it('a room’s row follows its room in place: with the same members, the same orbs', () => {
    const g = p.groups.snapshot().groups[0] as Group, row = (): HTMLElement => q('#hx-list-bots .bt-group-rows [data-value="' + g.id + '"]'), orb = row().querySelector('orb-avatar');
    expect(orb).not.toBeNull();
    tellGroup({ type: 'group', group: { ...g, name: 'Renamed' } });
    expect(row().textContent).toContain('Renamed');
    expect(row().querySelector('orb-avatar')).toBe(orb);
  });
});

describe('a bot’s chat', () => {
  it('of the open bot, chosen again, is not drawn again', () => {
    thread([text('m1', 'Here.')]);
    const turn = q('.bt-log [data-hx-turn]');
    openBot('atlas');
    expect(turn.isConnected).toBe(true);
  });
  it('that goes makes room for the next one, and what happens in the background never changes the tab', () => {
    setState({ tab: 'session' });
    tell({ type: 'bot-archived', id: 'atlas' });
    expect(S.sel).not.toBe('atlas');
    expect(state.tab).toBe('session');
    const next = p.groups.snapshot().groups[0] as Group;
    setState({ tab: 'bots' }); openGroup(next.id); setState({ tab: 'session' });
    S.groups.push({ ...next, id: 'other', name: 'Other' }); S.groupThreads['other'] = [];
    tellGroup({ type: 'group-archived', id: next.id });
    expect(S.groupSel).not.toBe(next.id);
    expect(state.tab).toBe('session');
  });
  it('a reply with no words yet draws no bubble; the line under the thread says the bot works, on one orb through every phrase and redraw', () => {
    const b = roster().find((x) => x.id === 'atlas') as Bot;
    tell({ type: 'bot', bot: { ...b, state: 'working', activity: 'reading' } });
    thread([text('m1', 'Go.', 'you'), text('m2', '')]);
    expect(document.querySelectorAll('.bt-log [data-kit~="Bubble"]')).toHaveLength(1);
    const orb = status()?.querySelector('orb-avatar'), was = status()?.textContent;
    expect(orb).toBeTruthy();
    tell({ type: 'bot', bot: { ...b, state: 'working', activity: 'writing' } });
    expect(status()?.textContent).not.toBe(was);
    expect(status()?.querySelector('orb-avatar')).toBe(orb);
    thread([text('m1', 'Go.', 'you'), text('m3', 'And now.', 'you'), text('m2', '')]);
    expect(status()?.querySelector('orb-avatar')).toBe(orb);
  });
});

describe('a bot’s settings sheet', () => {
  it('pushes the room aside where it stands beside it, and covers it where it is as wide as the view', () => {
    const got: number[] = [], off = on('hx:view-inset', (d) => { got.push(d.right ?? -1); });
    let wide = 1200;
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(420);
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => wide);
    openSettings('atlas'); closeSettings(true);
    wide = 420;
    openSettings('atlas');
    off();
    expect([got[0], got.at(-1)]).toEqual([420, 0]);
  });
  it('never turns the app itself off as a place to talk', () => {
    openSettings('atlas');
    expect(q('.bt-sheet [role="switch"][data-switch="ch-app"]').matches('[aria-disabled="true"], :disabled')).toBe(true);
  });
  it('of the boopis bot offers no Archive', async () => {
    await boot((b) => { const s = b.bots.snapshot(); return { bots: { ...b.bots, snapshot: () => ({ ...s, bots: [{ ...(s.bots[0] as Bot), id: BOOPIS_ID, name: 'boopis' }, ...s.bots] }) } }; });
    openSettings(BOOPIS_ID);
    expect(document.querySelector('.bt-sheet [data-act="done"]')).not.toBeNull();
    expect(document.querySelector('.bt-sheet [data-act="archive"]')).toBeNull();
    openSettings('atlas');
    expect(document.querySelector('.bt-sheet [data-act="archive"]')).not.toBeNull();
  });
});

describe('an approval in the thread', () => {
  const card = (): HTMLElement => q('.bt-log [data-kit~="AskCard"]');
  const chip = (v: string): HTMLElement => q('.bt-log [data-kit~="Chip"][data-value="' + v + '"]');
  it('decided once is not decided again from the card that still stands', () => {
    const m = { ...APPROVAL };
    thread([m]);
    const live = S.threads['atlas']?.find((x) => x.id === 'ap') as ApprovalMessage, deny = chip('deny');
    deny.click();
    expect(decide.mock.calls).toEqual([['atlas', 'ap', 'denied']]);
    live.resolved = 'denied';
    deny.click();
    expect(decide).toHaveBeenCalledTimes(1);
  });
  it('x and Esc deny it; while its text is edited Esc only puts the request back', async () => {
    await boot((b) => ({ info: { ...b.info, later: new Set(['approval-edit']) } as DataProvider['info'] }));
    thread([{ ...APPROVAL }]);
    key(card(), 'x');
    key(card(), 'Escape');
    expect(decide.mock.calls.map((c) => c[2])).toEqual(['denied', 'denied']);
    chip('edit').click();
    expect(card().querySelector('[data-edited]')).not.toBeNull();
    key(card(), 'Escape');
    expect(card().querySelector('[data-edited]')).toBeNull();
    expect(decide).toHaveBeenCalledTimes(2);
  });
  it('offers no standing answer until there are rules to keep one in', async () => {
    const standing = (): string[] => ['turn', 'always'].filter((v) => document.querySelector('.bt-log [data-kit~="AskCard"] [data-value="' + v + '"]'));
    thread([{ ...APPROVAL }]);
    expect(standing()).toEqual([]);
    await boot((b) => ({ info: { ...b.info, later: new Set(['approval-rules']) } as DataProvider['info'] }));
    thread([{ ...APPROVAL }]);
    expect(standing()).toEqual(['turn', 'always']);
  });
  it('held while its text is edited, it approves what was written and not the request as it came', async () => {
    const edited = vi.fn();
    await boot((b) => ({ info: { ...b.info, later: new Set(['approval-edit']) } as DataProvider['info'], bots: { ...b.bots, decideEdited: edited } as DataProvider['bots'] }));
    thread([{ ...APPROVAL }]);
    chip('edit').click();
    q<HTMLTextAreaElement>('.bt-log [data-edited]').value = 'make deploy STAGE=test';
    card().dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
    expect(edited.mock.calls).toEqual([['atlas', 'ap', 'make deploy STAGE=test']]);
    expect(decide).not.toHaveBeenCalled();
  });
  it('F8 stops at a card’s hold, never at the hold of a step the host keeps', () => {
    thread([{ ...APPROVAL }]);
    const held = document.createElement('div');
    held.innerHTML = '<div data-wait-key="step"><button data-hold data-hx-attention>Hold</button></div>';
    q('.bt-log').append(held);
    expect(needsOf('bots')?.parts('atlas').map((x) => x.closest('[data-wait-key]')?.getAttribute('data-wait-key'))).toEqual(['ask:ap']);
  });
});

describe('a room', () => {
  const g = (): Group => S.groups[0] as Group;
  const said = (id: string, who: string, body: string): void => { tellGroup({ type: 'message', groupId: g().id, message: { kind: 'text', id, who, t: '10:05', text: body } } as GroupsEvent); };
  const boxText = (): HTMLElement => q('.bt-group .k7-composer__text');
  const type = (t: string): void => { boxText().textContent = t; boxText().dispatchEvent(new Event('input', { bubbles: true })); };
  beforeEach(async () => { openGroup(g().id); await flush(); });
  it('a member that writes to @user writes to you; what you write by that name addresses nobody', () => {
    const marked = (): number => document.querySelectorAll('.bt-group .bt-log [data-to-you]').length, before = marked();
    said('x1', 'you', '@user look at this');
    expect(marked()).toBe(before);
    said('x2', g().members[0]?.id ?? '', '@user look at this');
    expect(marked()).toBe(before + 1);
  });
  it('an ask with a hold under way stays the same card while the room goes on', () => {
    thread([{ ...APPROVAL }], g().members[0]?.profile);
    const other = (activity: string): void => { tell({ type: 'bot', bot: { ...(roster().find((x) => x.id === 'atlas') as Bot), activity } }); };
    other('reading');
    const ask = q('.bt-group .bt-ask [data-kit~="AskCard"]');
    other('writing');
    expect(ask.isConnected).toBe(true);
  });
  it('keeps its own draft', async () => {
    S.groups.push({ ...g(), id: 'other', name: 'Other' }); S.groupThreads['other'] = [];
    type('for the first');
    openGroup('other'); await flush();
    expect(boxText().textContent).toBe('');
    openGroup(g().id); await flush();
    expect(boxText().textContent).toBe('for the first');
  });
});

describe('a step the host keeps for the person', () => {
  it('can be allowed only in the ways the host can carry out', async () => {
    const offered = async (choices: string[]): Promise<string[]> => {
      const step = { id: 's1', bot: 'atlas', rule: 'Ask before deploying.', tool: 'Run a command', at: '', expiresAt: null, choices };
      await boot((b) => ({ info: { ...b.info, later: new Set(['approval-rules']) } as DataProvider['info'], parked: { list: () => Promise.resolve([step]), answer: () => new Promise(() => undefined), subscribe: () => () => undefined } as never }));
      return ['once', 'always'].filter((v) => document.querySelector('.bt-held [data-parked] [data-value="' + v + '"]'));
    };
    expect(await offered(['once', 'always', 'deny'])).toEqual(['once', 'always']);
    expect(await offered(['once', 'deny'])).toEqual(['once']);
    expect(await offered(['deny'])).toEqual([]);
  });
});

describe('a proposed team plan in the boopis bot’s chat', () => {
  const plan = { ...FIRST_RUN_PLAN, hash: 'p-live', bot: BOOPIS_ID, state: 'proposed', undoes: null } as TeamPlan;
  const no = vi.fn((..._sent: unknown[]): Promise<never> => Promise.reject(new Error('no')));
  const open = async (bots: 'later' | 'done'): Promise<number> => {
    writeJSON(KEYS.onboarding, { version: 4, sessions: 'done', bots, met: true });
    await boot((b) => { const first = boardFirstRunBots(true)(b) as DataProvider; return { ...first, teamPlans: { list: () => Promise.resolve([plan]), apply: no, reject: no, undo: no, subscribe: () => () => undefined } } as Partial<DataProvider>; });
    openBot(BOOPIS_ID); await flush(120);
    return document.querySelectorAll('.bt-held [data-plan-hash]').length;
  };
  it('put off with Later is only put off: nothing is told to the host, and it can be opened again', async () => {
    await open('done');
    no.mockClear();
    q('.bt-held [data-plan-hash] [data-value="later"]').click(); await flush();
    expect(no).not.toHaveBeenCalled();
    expect(document.querySelector('.bt-held [data-plan-hash] [data-hold]')).toBeNull();
    q('.bt-held [data-plan-hash] [data-plan="open"]').click(); await flush();
    expect(document.querySelector('.bt-held [data-plan-hash] [data-hold]')).not.toBeNull();
    expect(no).not.toHaveBeenCalled();
  });
  it('“Change it” sends the words once there are some, never an empty wish', async () => {
    await open('done');
    no.mockClear();
    q('.bt-held [data-plan-hash] [data-value="change"]').click(); await flush();
    const words = q<HTMLInputElement>('.bt-held [data-plan-words]');
    for (const w of ['', '   ']) { words.value = w; key(words, 'Enter'); }
    expect(no).not.toHaveBeenCalled();
    expect(words.isConnected).toBe(true);
    words.value = 'leave iris out'; key(words, 'Enter');
    expect(no.mock.calls).toEqual([[plan.hash, 'leave iris out']]);
  });
  it('stands under the thread, except while the first run’s part has its own card of it', async () => {
    expect(await open('done')).toBe(1);
    expect(await open('later')).toBe(0);
  });
});
