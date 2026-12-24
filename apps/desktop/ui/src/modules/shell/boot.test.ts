import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { emit, on } from '../../core/bus';
import { provide, provideDetails, register } from '../../core/registry';
import { setState, state } from '../../core/state';
import { data, setProvider } from '../../data';
import type { Wait } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { openNewMenu, openPanel, togglePanel } from './actions';
import { reportAttention } from './attention';
import { fitChrome } from './chrome';
import { go } from './history';
import { computeNow, layoutNow } from './layout';
import { boot } from './index';

const q = <T extends HTMLElement>(sel: string): T => { const n = document.querySelector<T>(sel); if (!n) throw new Error('missing ' + sel); return n; };
const pill = (): HTMLElement => q('#hx-btn-title');
const key = (el: EventTarget, init: KeyboardEventInit): KeyboardEvent => { const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }); el.dispatchEvent(e); return e; };
const mod = (code: string, k: string): KeyboardEventInit => ({ code, key: k, ctrlKey: true });
const later = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
const has = { session: true, bots: true };
const sized = new Map<Element, () => void>();
let atBoot: Record<'bots' | 'session', boolean>;
const waits = (tab: 'bots' | 'session'): boolean => { const was = state.tab; setState({ tab: tab === 'bots' ? 'session' : 'bots' }); const label = q('#hx-tab-' + tab).getAttribute('aria-label') ?? ''; setState({ tab: was }); return label !== q('#hx-tab-' + tab).textContent?.trim(); };

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { constructor(private readonly run: () => void) {} observe(e: Element): void { sized.set(e, this.run); } unobserve(): void { return; } disconnect(): void { return; } });
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement): void { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement): void { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  Element.prototype.checkVisibility = () => true;
  Element.prototype.getClientRects = () => [{ width: 10, height: 10 }] as unknown as DOMRectList;
  document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(readFileSync(join(__dirname, '..', '..', '..', 'index.html'), 'utf8'))?.[1]?.replace(/<script[\s\S]*?<\/script>/g, '') ?? '';
  const p = createMockProvider({ simulate: false }), wait = (id: string, kind: string, bot?: string): unknown => ({ id, kind, ...(bot ? { bot } : {}), who: bot ?? 'session', title: '', data: {} });
  setProvider({ ...p, waits: { ...p.waits, snapshot: () => [wait('a', 'approval', 'nina'), wait('b', 'approval', 'kai')] as Wait[] } });
  provideDetails('session', () => has.session);
  provideDetails('bots', () => has.bots);
  register('dock', { mount: () => { throw new Error('broken'); } });
  register('session', { mount: (host) => { host.innerHTML = '<div class="ss-col"><p id="said">what was said</p></div>'; } });
  boot();
  atBoot = { bots: waits('bots'), session: waits('session') };
});
beforeEach(() => { has.session = true; has.bots = true; setState({ tab: 'session', right: 'closed' }); });

describe('a module that fails', () => {
  it('leaves one line and its way out in its slot, and the rest of the shell stands', () => {
    expect(q('#hx-dock').querySelectorAll('button')).toHaveLength(1);
    expect(q('#hx-dock').querySelector('orb-avatar')).toBeNull();
    expect(q('#hx-dock').textContent?.trim()).not.toBe('');
    expect(document.getElementById('said')).not.toBeNull();
  });
});

describe('a view without details', () => {
  it('opens none: not by mod+I, not by a part asked for', () => {
    has.session = false;
    const asked: string[] = [];
    const off = on('hx:open-panel', (d) => { asked.push(d.panel ?? ''); });
    togglePanel();
    openPanel('context');
    off();
    expect(state.right).toBe('closed');
    expect(asked).toEqual([]);
  });
  it('closes a panel that was open, hides its button, and its title is no control', () => {
    togglePanel();
    expect(state.right).toBe('open');
    expect(pill().getAttribute('aria-haspopup')).toBe('dialog');
    has.session = false;
    emit('hx:details', { tab: 'session' });
    expect(state.right).toBe('closed');
    expect(q('#hx-btn-right').hidden).toBe(true);
    expect(pill().hasAttribute('data-inert')).toBe(true);
    expect(pill().hasAttribute('aria-haspopup')).toBe(false);
  });
});

describe('the title pill', () => {
  const lead = (): string => q('#hx-btn-title .k7-title__lead').dataset['show'] ?? '';
  it('says the open session’s own title, live', () => {
    const list = data().sessions.list.get(), first = list[0];
    if (!first) throw new Error('no session');
    emit('hx:title', { tab: 'session', title: 'New session', sub: 'fix/drift' });
    emit('hx:session-select', { id: first.id, from: 'list' });
    data().sessions.rename(first.id, 'A name of its own');
    expect(pill().querySelector('.k7-title__name')?.textContent).toBe('A name of its own');
  });
  it('its name holds its visible words in order, a break between the name and the branch', () => {
    emit('hx:title', { tab: 'session', title: 'x', sub: 'fix/drift' });
    expect(pill().textContent).toMatch(/\S fix\/drift$/);
    expect(pill().getAttribute('aria-label')?.replace(/, details$/, '')).toBe(pill().textContent?.trim());
  });
  it('wears the bot’s look as it is now, not as it was when the view was opened', () => {
    setState({ tab: 'bots' });
    const b = data().bots.snapshot().bots[0];
    emit('hx:title', { tab: 'bots', title: b?.name ?? '', bot: b?.id ?? '' });
    const look = (): string => q('#hx-btn-title orb-avatar').outerHTML, was = look();
    data().bots.update(b?.id ?? '', { look: { color: '#123456' } });
    emit('hx:bot-select', { id: b?.id ?? '', from: 'history' });
    expect(look()).not.toBe(was);
  });
  it('from bot to bot it is one orb; a view that names a glyph wears no bot', () => {
    setState({ tab: 'bots' });
    const [a, b] = data().bots.snapshot().bots;
    emit('hx:title', { tab: 'bots', title: a?.name ?? '', bot: a?.id ?? '' });
    const orb = q('#hx-btn-title orb-avatar');
    emit('hx:title', { tab: 'bots', title: b?.name ?? '', bot: b?.id ?? '' });
    expect(q('#hx-btn-title orb-avatar')).toBe(orb);
    expect(orb.closest('.ui-orb')?.getAttribute('data-bot')).toBe(b?.id);
    expect(lead()).toBe('orb');
    emit('hx:bot-select', { id: a?.id ?? '', from: 'list' });
    emit('hx:title', { tab: 'bots', title: 'New group', icon: 'group' });
    expect(lead()).toBe('icon');
  });
});

describe('the chrome’s room', () => {
  const at = (el: Element, left: () => number, right: () => number): void => { el.getBoundingClientRect = () => ({ left: left(), right: right(), width: right() - left() }) as DOMRect; };
  it('where the title would reach the end group, Search folds to its glyph first; only then is the name cut to the room left', async () => {
    const centre = q('.k7-chrome__centre'), end = q('.k7-chrome__end'), hint = q('.k7-chrome__end .k7-search-hint');
    let endLeft = 700;
    at(centre, () => 300, () => 660);
    at(end, () => (hint.hasAttribute('data-compact') ? endLeft : 640), () => 960);
    fitChrome(); await later(40);
    expect(hint.hasAttribute('data-compact')).toBe(true);
    expect(centre.style.getPropertyValue('--title-max')).toBe('');
    endLeft = 648;
    fitChrome(); await later(40);
    const cut = parseFloat(centre.style.getPropertyValue('--title-max'));
    expect(cut).toBeGreaterThan(0);
    expect(480 + cut / 2).toBeLessThan(endLeft);
    at(end, () => 700, () => 960);
    fitChrome(); await later(40);
    expect(hint.hasAttribute('data-compact')).toBe(false);
    expect(centre.style.getPropertyValue('--title-max')).toBe('');
  });
  it('transitions are off while the window is resized; the observer’s first word at boot is no resize', () => {
    const app = q('#hx-app'), to = (w: number): void => { Object.defineProperty(app, 'clientWidth', { value: w, configurable: true }); sized.get(app)?.(); };
    to(1200);
    expect(app.classList.contains('is-resizing')).toBe(false);
    to(1100);
    expect(app.classList.contains('is-resizing')).toBe(true);
  });
  it('the dock’s height is the room the composer keeps over it, and a dock that reports none keeps none', async () => {
    const space = (): string => { layoutNow(false); return q('#hx-dock .hx-stub-empty').style.getPropertyValue('--hx-dock-space-to'); };
    computeNow();
    for (const h of [72, 0]) { emit('hx:dock', { mode: 'normal', page: 'bots', width: 300, height: h, rest: h }); await later(40); expect(space()).toBe(h + 'px'); }
  });
});

describe('where you were', () => {
  it('back returns there, and a new place chosen from there is what comes next', () => {
    const ids = data().sessions.list.get().slice(0, 3).map((s) => s.id), at: string[] = [], off = on('hx:session-select', (d) => { at.push(d.id); });
    expect(ids).toHaveLength(3);
    for (const id of ids.slice(0, 2)) emit('hx:session-select', { id, from: 'list' });
    go(-1);
    expect(at.at(-1)).toBe(ids[0]);
    emit('hx:session-select', { id: ids[2] ?? '', from: 'list' });
    go(1);
    expect(at.at(-1)).toBe(ids[2]);
    go(-1);
    expect(at.at(-1)).toBe(ids[0]);
    off();
  });
  it('in a narrow window a press beside an open panel closes it', () => {
    const app = q('#hx-app');
    Object.defineProperty(app, 'clientWidth', { value: 700, configurable: true });
    vi.stubGlobal('innerWidth', 700);
    setState({ right: 'open' });
    layoutNow(true);
    q('#hx-scrim').click();
    expect(state.right).toBe('closed');
  });
});

describe('what waits on you, per tab', () => {
  it('the cards and the dock report the same items again: they add to no tab', () => {
    reportAttention('session', 0, 'session', undefined);
    reportAttention('cards', 2, 'session', undefined);
    reportAttention('dock', 3, 'session', undefined);
    expect(waits('session')).toBe(false);
    reportAttention('session', 1, 'session', undefined);
    expect(waits('session')).toBe(true);
    reportAttention('cards', 0, 'session', undefined);
    reportAttention('dock', 0, 'session', undefined);
  });
  it('until the modules report, a bot’s approval counts on Bots alone', () => {
    expect(atBoot).toEqual({ bots: true, session: false });
  });
});

describe('the menus', () => {
  it('New group says why and cannot be chosen where a group chat cannot run', () => {
    const p = createMockProvider({ simulate: false });
    setProvider({ ...p, groups: { ...p.groups, note: () => 'Group chat needs a newer engine.' } });
    setState({ tab: 'bots' });
    openNewMenu(q('#hx-btn-new'));
    const row = [...document.querySelectorAll<HTMLElement>('.k7-menu[data-floating] [data-kit~="MenuRow"]')].find((r) => r.textContent?.includes('Group chat needs a newer engine.'));
    expect(row?.getAttribute('aria-disabled')).toBe('true');
    kit.closeMenu();
    document.querySelector('.k7-menu[data-floating]')?.remove();
  });
  it('the account menu starts at its first row, and a dialog it opens keeps the focus', async () => {
    q('#hx-btn-account').click();
    const rows = document.querySelectorAll<HTMLElement>('.k7-menu[data-floating] [data-kit~="MenuRow"]');
    expect(document.activeElement).toBe(rows[0]);
    rows[0]?.click();
    await later(80);
    expect(q<HTMLDialogElement>('#hx-settings').open).toBe(true);
    expect(q('#hx-settings').contains(document.activeElement)).toBe(true);
    q<HTMLDialogElement>('#hx-settings').close();
  });
});

describe('a dialog and the keys', () => {
  const sheet = (): HTMLDialogElement => q('#hx-keys-sheet');
  it('Esc shuts it though a module holds the window’s keys; a field that takes Esc itself goes first', () => {
    const greedy = (e: Event): void => { e.preventDefault(); };
    window.addEventListener('keydown', greedy);
    key(window, mod('Slash', '/'));
    window.removeEventListener('keydown', greedy);
    key(document.body, mod('Slash', '/'));
    expect(sheet().open).toBe(true);
    const field = q<HTMLInputElement>('#hx-keys-filter'), own = (e: Event): void => { e.preventDefault(); };
    field.addEventListener('keydown', own);
    key(field, { key: 'Escape' });
    expect(sheet().open).toBe(true);
    field.removeEventListener('keydown', own);
    window.addEventListener('keydown', greedy);
    key(field, { key: 'Escape' });
    window.removeEventListener('keydown', greedy);
    expect(sheet().open).toBe(false);
  });
  it('a press beside it shuts it, a press in it does not', () => {
    key(document.body, mod('Slash', '/'));
    q('#hx-keys-filter').click();
    expect(sheet().open).toBe(true);
    sheet().click();
    expect(sheet().open).toBe(false);
  });
  it('Tab goes round inside it', () => {
    key(document.body, mod('Slash', '/'));
    const stops = [...sheet().querySelectorAll<HTMLElement>('button, input')].filter((n) => n.tabIndex >= 0), last = stops.at(-1);
    last?.focus();
    const e = key(last ?? sheet(), { key: 'Tab' });
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(stops[0]);
    sheet().close();
  });
  it('select all outside a field takes the conversation’s text, else nothing, never the window', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    const picked = (): string => getSelection()?.toString() ?? '';
    getSelection()?.collapse(q('#said').firstChild, 0);
    expect(key(document.body, mod('KeyA', 'a')).defaultPrevented).toBe(true);
    expect(picked()).toBe('what was said');
    getSelection()?.removeAllRanges();
    getSelection()?.collapse(q('#hx-foot'), 0);
    expect(key(document.body, mod('KeyA', 'a')).defaultPrevented).toBe(true);
    expect(picked()).toBe('');
  });
  it('find and stop are the browser’s until a module answers', () => {
    expect(key(document.body, mod('KeyF', 'f')).defaultPrevented).toBe(false);
    const off = provide('find', () => true);
    expect(key(document.body, mod('KeyF', 'f')).defaultPrevented).toBe(true);
    off();
  });
  it('no shortcut leaves the first run', () => {
    q('#hx-app').setAttribute('data-first-run', 'sessions');
    const was = state.left;
    expect(key(document.body, mod('KeyB', 'b')).defaultPrevented).toBe(false);
    expect(state.left).toBe(was);
    q('#hx-app').removeAttribute('data-first-run');
    expect(key(document.body, mod('KeyB', 'b')).defaultPrevented).toBe(true);
    setState({ left: was });
  });
});
