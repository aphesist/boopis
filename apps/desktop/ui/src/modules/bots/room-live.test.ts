// @vitest-environment jsdom
import { afterEach, beforeEach, expect, describe, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { setProvider } from '../../data';
import type { DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { emit } from '../../core/bus';
import { setState } from '../../core/state';
import { registered } from '../../core/registry';
import '../cards';
import { S } from './model';
import { memberBot, onGroupsEvent, openGroup } from './group-room';
import { onBotsEvent } from './room';
import './index';

let provider: DataProvider;
const flush = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(40); };

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe = (): void => undefined; unobserve = (): void => undefined; disconnect = (): void => undefined; });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  Object.assign(Element.prototype, { animate: () => undefined, scrollIntoView: () => undefined });
  provider = createMockProvider({ simulate: false, fixtures: ['groups'] });
  setProvider(provider);
  document.body.innerHTML = '<div></div><div></div>';
  registered('bots-list')?.mount(document.body.children[0] as HTMLElement); registered('bots')?.mount(document.body.children[1] as HTMLElement);
  openGroup(provider.groups.snapshot().groups[0]!.id); await flush();
});
afterEach(() => { vi.advanceTimersByTime(100); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('an open room, as its members work and change', () => {
  it('the line goes when the room says what each member does, and then that nobody works: a key the room leaves out is gone, not unchanged', async () => {
    const g = provider.groups.snapshot().groups[0]!, id = g.members[1]!.id;
    const at = (status: 'running' | 'queued' | 'stopping') => [{ member: id, status, round: 0, startedAt: 1, tool: null }];
    const line = (): string | null => document.querySelector('.bt-group .bt-log > [data-kit~="StatusLine"] .k7-status__phrase')?.textContent ?? null;
    onGroupsEvent({ type: 'group', group: { ...g, working: [id], activity: at('running'), busy: true } });
    expect(line()).toBe(g.members[1]!.name + ' is replying');
    onGroupsEvent({ type: 'group', group: { ...g, working: [id], activity: at('stopping'), busy: true } });
    expect(line()).toBe(g.members[1]!.name + ' is stopping');
    onGroupsEvent({ type: 'group', group: { ...g, working: [], busy: false } });
    expect(line()).toBeNull();
  });
  it('a new colour reaches what is already drawn: a member\u2019s name here, your messages in its own chat; an archived member keeps its look', async () => {
        const g = provider.groups.snapshot().groups[0]!, m = g.members[1]!, b = S.bots.find((x) => x.id === m.profile)!;
    onGroupsEvent({ type: 'message', groupId: g.id, message: { kind: 'text', id: 'c1', who: m.id, t: '10:05', text: 'Here.', round: 0 } });
    const name = [...document.querySelectorAll<HTMLElement>('.bt-group .k7-byline')].pop()!, was = name.getAttribute('style');
    onBotsEvent({ type: 'bot', bot: { ...b, color: '#3fa7ff' } }, { announce: () => undefined });
    expect(name.getAttribute('style')).not.toBe(was);
    emit('hx:bot-select', { id: b.id, from: 'test' }); await flush();
    provider.bots.send(b.id, 'hello', 'bots'); await flush();
    const mine = [...document.querySelectorAll<HTMLElement>('.bt-room:not(.bt-group) .k7-bubble[data-kind="user"]')].pop()!;
    onBotsEvent({ type: 'bot', bot: { ...b, color: '#ff8a3f' } }, { announce: () => undefined });
    expect(mine.style.getPropertyValue('--bubble-user')).toBe(kit.botFill('#ff8a3f').fill);
    expect(memberBot({ id: 'ledger', profile: 'ledger', handle: 'ledger', name: 'ledger' })).toMatchObject(provider.bots.archived.get().find((x) => x.was === 'ledger')!.look!);
  });
  it('opens at its NEW line with the count below when messages came while it was away, at its end when all is read; a later one gets a new line', async () => {
    const g = provider.groups.snapshot().groups[0]!, who = g.members[0]!.id, sc = document.querySelector<HTMLElement>('.bt-group .bt-scroll')!, H = 3000, h = 500;
    let top = 0, line = 1200;
    for (const [k, get] of [['clientHeight', () => h], ['scrollHeight', () => H]] as const) Object.defineProperty(sc, k, { configurable: true, get });
    Object.defineProperty(sc, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => { top = Math.max(0, Math.min(v, H - h)); } });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) { return this.matches('[data-unread]') ? new DOMRect(0, line - top, 640, 20) : new DOMRect(0, 0, 640, h); });
    const say = (id: string, mine = false): void => { onGroupsEvent({ type: 'message', groupId: g.id, message: { kind: 'text', id, who: mine ? 'you' : who, t: '10:05', text: 'Round ' + id } }); };
    const lines = (): string[] => [...document.querySelectorAll<HTMLElement>('.bt-group [data-unread]')].map((n) => n.nextElementSibling?.textContent ?? '');
    const jump = (): string | null => { const b = document.querySelector<HTMLElement>('.bt-group [data-jump]')!; return b.hidden ? null : b.textContent; };
    openGroup(g.id); await flush();
    expect([top, lines()]).toEqual([H - h, []]);
    emit('hx:bot-select', { id: g.members[0]!.profile, from: 'test' }); await flush();
    say('a', true); say('b'); say('c');
    openGroup(g.id); await flush();
    expect([top, jump(), lines()[0]]).toEqual([line, '2 new messages', expect.stringContaining('Round b')]);
    say('d'); await flush();
    expect([top, jump()]).toEqual([line, '3 new messages']);
    document.querySelector<HTMLElement>('.bt-group [data-jump]')!.click(); await flush();
    expect([top, jump()]).toEqual([H - h, null]);
    setState({ tab: 'session' }); line = 1800; say('e'); await flush();
    expect(lines()).toEqual([expect.stringContaining('Round e')]);
    setState({ tab: 'bots' }); await flush();
    expect([top, jump()]).toEqual([line, '1 new message']);
  });
});
