// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import type { StoreProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { createMockStore } from '../../data/mock-store';
import type { MockStoreOptions } from '../../data/mock-store';
import { projectSwitch } from './policy';
import { keepFresh, readerFor, retryWait } from './reading';
import { mountStore } from './view';
import type { StoreView } from './view';

const NOW = Date.parse('2026-11-22T10:00:00Z');
const tick = (ms = 0): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
let root: HTMLElement, view: StoreView | null;
const open = (store: StoreProvider, more: Partial<Parameters<typeof mountStore>[1]> = {}): void => { view = mountStore(root, { store, notify: () => undefined, project: () => null, settle: 0, enter: false, now: () => NOW, ...more }); };
const field = (): HTMLInputElement => root.querySelector('#hx-store-q') as HTMLInputElement;
const type = (q: string): void => { field().value = q; field().dispatchEvent(new Event('input', { bubbles: true })); };
const rows = (): string[] => [...root.querySelectorAll('[data-store-item-row] .k7-lrow__title')].map((r) => r.textContent ?? '');

beforeAll(() => { setProvider(createMockProvider()); });
beforeEach(() => { document.body.innerHTML = '<dialog open><button id="elsewhere"></button><div></div></dialog>'; root = document.querySelector('dialog > div') as HTMLElement; view = null; });
afterEach(() => { view?.stop(); });

describe('the search field', () => {
  it('takes the focus when the store opens', async () => {
    open(createMockStore({})); await tick(20);
    expect(document.activeElement).toBe(field());
  });
  it('is not given the focus while a control of the store has it', async () => {
    open(createMockStore({})); await tick(20);
    const kept = document.createElement('button');
    root.append(kept); kept.focus();
    view?.show('browse'); await tick(20);
    expect(document.activeElement).toBe(kept);
  });
});

describe('an answer that comes after its screen was left', () => {
  const away = async (): Promise<{ late: Array<{ ok(id: string): void }>; cursors: unknown[] }> => {
    const base = createMockStore({}), whole = await base.browse({}, null), late: Array<{ ok(id: string): void }> = [], cursors: unknown[] = [];
    const page = (id: string): unknown => ({ ...whole, recommended: [], total: 2, next_cursor: 'after-' + id, items: [{ ...whole.items[0], id, title: id }] });
    open({ ...base, browse: (_f: unknown, cursor: unknown) => { cursors.push(cursor); return new Promise((ok) => { late.push({ ok: (id) => { ok(page(id)); } }); }); } } as unknown as StoreProvider);
    await tick(10);
    view?.show('sources'); await tick(10);
    view?.show('browse'); await tick(10);
    late[1]?.ok('newer'); await tick(10);
    return { late, cursors };
  };
  it('changes neither what shows nor what Show more goes on from', async () => {
    const { late, cursors } = await away();
    late[0]?.ok('older'); await tick(10);
    root.querySelector<HTMLElement>('[data-store-more]')?.click(); await tick(10);
    expect(cursors.at(-1)).toBe('after-newer');
    late[2]?.ok('next'); await tick(10);
    expect(rows()).toEqual(['newer', 'next']);
  });
});

describe('what the person is on', () => {
  const unread = (o: MockStoreOptions = {}): ReturnType<typeof createMockStore> => createMockStore({ start: 'unread', now: () => NOW, ...o });
  it('the Notice that says why the list is old stays while the focus is in it, though its cause is gone', async () => {
    const store = unread({ reads: { 'mcp-registry': { ms: 5 } } });
    open(store); await tick(20);
    const again = root.querySelector<HTMLElement>('[data-store-fresh] button') as HTMLElement;
    again.focus(); again.click();
    await readerFor(store).read(true); await tick(20);
    expect(document.activeElement).toBe(again);
    expect(again.isConnected).toBe(true);
  });
  it('a list with the focus in it is not drawn again as each source is read', async () => {
    const store = unread({ reads: { 'mcp-registry': { ms: 5 } } });
    open(store); await tick(20);
    const row = root.querySelector<HTMLElement>('[data-store-open]') as HTMLElement;
    row.focus();
    await readerFor(store).read(true); await tick(20);
    expect(document.activeElement).toBe(row);
    expect(row.isConnected).toBe(true);
  });
});

describe('a list of items', () => {
  it('two of one name say which each is, one alone does not', async () => {
    const base = createMockStore({}), page = await base.browse({}, null), first = page.items[0], other = page.items.find((i) => i.kind !== first?.kind);
    if (!first || !other) throw new Error('no items');
    const three = Promise.resolve({ ...page, recommended: [], items: [first, { ...first, id: 'twin:one', kind: other.kind }, { ...other, id: 'alone:one', title: 'Alone' }] });
    open({ ...base, search: () => three } as unknown as StoreProvider);
    await tick(20);
    const sub = (id: string): string => root.querySelector('[data-store-item-row="' + id + '"] .k7-lrow__sub')?.textContent ?? '';
    type('a'); await vi.waitFor(() => { expect(rows()).toHaveLength(3); });
    const which = [first.id, 'twin:one'].map((id) => sub(id).split(' · ')[0] ?? '');
    expect(which[0]).not.toBe(which[1]);
    expect(which).not.toContain(sub('alone:one').split(' · ')[0]);
  });
});

describe('reading while the store is open', () => {
  const HOUR = 3600_000;
  it('stops as soon as its dialog is shut', async () => {
    const clock = { t: NOW }, base = createMockStore({ now: () => clock.t }), read: string[] = [];
    open({ ...base, refresh: (id?: string) => { read.push(String(id)); return base.refresh(id); } }, { now: () => clock.t, every: 10 });
    document.querySelector('dialog')?.removeAttribute('open');
    clock.t += 7 * HOUR;
    await tick(60);
    expect(read).toEqual([]);
    document.querySelector('dialog')?.setAttribute('open', '');
    await vi.waitFor(() => { expect(read.length).toBeGreaterThan(0); });
  });
  it('a host that cannot say how old the sources are leaves what is known: the due ones are still read', async () => {
    const base = createMockStore({ start: 'unread', now: () => NOW });
    const store = { ...base, reloadSources: () => Promise.reject(new Error('no answer')) };
    await readerFor(store).readDue();
    expect(readerFor(store).state.get().last?.failed).toBe(0);
    expect(readerFor(store).state.get().total).toBeGreaterThan(0);
  });
  it('a source that was read since it failed starts its waits from the first again', async () => {
    const clock = { t: NOW }, reads: Record<string, { error?: string }> = { 'mcp-registry': { error: 'down' } }, tried: string[] = [];
    const base = createMockStore({ now: () => clock.t, reads }), store = { ...base, refresh: (id?: string) => { tried.push(String(id)); return base.refresh(id); } };
    clock.t += 2 * HOUR;
    const stop = keepFresh(store, { open: () => true, every: 10, now: () => clock.t });
    const until = async (n: number): Promise<void> => { await vi.waitFor(() => { expect(tried).toHaveLength(n); }); await tick(30); };
    await until(1);
    clock.t += retryWait(1); await until(2);
    delete reads['mcp-registry'];
    await base.refresh('mcp-registry'); await tick(40);
    reads['mcp-registry'] = { error: 'down' };
    clock.t += 2 * HOUR; await until(3);
    clock.t += retryWait(1); await until(4);
    stop();
  });
});

describe('a project’s switch', () => {
  it('goes back to what the plugin holds when the change is refused, and says why', async () => {
    const said: string[] = [];
    const host = projectSwitch({ projectPolicy: () => Promise.resolve({ effective: true } as never), setProjectPolicy: () => Promise.reject(Object.assign(new Error('x'), { message: 'The project is read-only.' })) }, '~/w', (t) => { said.push(t); });
    document.body.append(host); await tick(5);
    const sw = host.querySelector<HTMLElement>('[data-store-policy-switch]') as HTMLElement;
    sw.click(); await tick(5);
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(said).toEqual(['The project is read-only.']);
  });
});
