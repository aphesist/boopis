// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { on, resetBus } from '../../core/bus';
import { getDockApi, registered } from '../../core/registry';
import { setState, state } from '../../core/state';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { Bot, DataProvider, Wait } from '../../data';
import { read } from '../../guards/scan';
import { forgetDock } from './index';
import { asksOf } from './model';

const motion = vi.hoisted(() => {
  const m = { reduce: false };
  globalThis.matchMedia = ((query: string) => ({ get matches() { return query.includes('reduced-motion') && m.reduce; }, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof matchMedia;
  return m;
});

const q = <T extends HTMLElement>(sel: string): T => { const n = document.querySelector<T>(sel); if (!n) throw new Error('missing ' + sel); return n; };
const orb = (id: string): HTMLButtonElement => q('#hx-dock .k7-dock__orb[data-bot="' + id + '"]');
const api = (): NonNullable<ReturnType<typeof getDockApi>> => getDockApi() as NonNullable<ReturnType<typeof getDockApi>>;
const size = (id: string): string => orb(id).style.getPropertyValue('--s') + ' ' + String(orb(id).querySelector('orb-avatar')?.getAttribute('size'));
const press = (el: Element, detail: number): void => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail })); };
const shape = (): string => q('#hx-dock .k7-dock path[transform]').getAttribute('transform') ?? '';
const LONG = 120_000;
const down = (el: Element): void => { el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); };
let say: (e: unknown) => void = () => undefined;
let p: DataProvider, frames: FrameRequestCallback[];

function mount(names: readonly string[]): void {
  p = createMockProvider({ simulate: false, fixtures: ['fresh'] });
  p = { ...p, waits: { ...p.waits, snapshot: () => [], subscribe: (fn: (e: never) => void) => { say = (e) => { fn(e as never); }; return () => undefined; } } as never };
  setProvider(p);
  forgetDock();
  document.body.innerHTML = '<div id="hx-app" class="hx"><button id="outside"></button><div class="k7-menu" data-floating><button id="in-menu"></button></div><div id="hx-dock"></div></div>';
  registered('dock')?.mount(q('#hx-dock'));
  for (const name of names) p.bots.create({ name, role: 'r', shape: 'circle', color: '#4ac6a0', instructions: '' });
}
const settle = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(1500); };

beforeEach(() => {
  motion.reduce = false;
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe(): void { return; } unobserve(): void { return; } disconnect(): void { return; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  (Element.prototype as unknown as { animate: () => unknown }).animate = () => ({ addEventListener: () => undefined });
  setState({ tab: 'session', dock: 'on', dockCentred: false, dockCompact: false, orbGrow: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetBus(); });

describe('the motion', () => {
  const step = (ms: number): void => { vi.advanceTimersByTime(ms); const now = frames.splice(0); for (const f of now) f(performance.now()); };
  const height = (): number => -Number(/translate\(0 ([\d.]+)\)/.exec(shape())?.[1] ?? NaN);
  beforeEach(async () => {
    mount(['orbit', 'comet']);
    await settle();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  });
  it('a long frame never throws the notch past the shape it is going to, and it comes to rest there', () => {
    api().openSession('orbit');
    const seen = [height()];
    for (let i = 0; i < 40 && frames.length; i++) { step(200); seen.push(height()); }
    expect(frames).toHaveLength(0);
    expect(seen.at(-1)).toBeGreaterThan(seen[0] ?? NaN);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });
  it('laid out again mid-flight, it keeps its speed: the next frame goes on as far as the last did', () => {
    api().openSession('orbit');
    step(16); step(16); step(16);
    const a = height(); step(16); const before = height() - a, b = height();
    setState({ orbGrow: false });
    step(16);
    expect(height() - b).toBeGreaterThan(before * 0.8);
  });
});

describe('an open panel', () => {
  it('is not seen before the shape has nearly reached it', async () => {
    mount(['orbit']);
    await settle();
    api().openSession('orbit');
    const card = q('#hx-dock .k7-dock__panel[data-open="card"]');
    await vi.advanceTimersByTimeAsync(60);
    const early = shape();
    expect(card.style.opacity).toBe('0');
    await settle();
    expect(shape()).not.toBe(early);
    expect(card.style.opacity).toBe('1');
  });
  it('keeps its composer, the draft in it, and the row’s orbs, as its bot’s ask comes and goes', async () => {
    mount(['orbit']);
    await settle();
    api().openSession('orbit');
    const text = q('#hx-dock .k7-composer__text'), face = orb('orbit').querySelector('orb-avatar');
    text.textContent = 'half a thought';
    const b = p.bots.snapshot().bots.find((x) => x.name === 'orbit') as Bot;
    say({ type: 'added', wait: { id: 'w', kind: 'approval', bot: b.id, who: b.name, title: 'Deploy?', data: { id: 'w', title: 'Deploy?', from: b.id } } });
    expect(document.querySelector('#hx-dock [data-kit~="AskCard"]')).not.toBeNull();
    say({ type: 'resolved', id: 'w' });
    expect(document.querySelector('#hx-dock [data-kit~="AskCard"]')).toBeNull();
    expect(q('#hx-dock .k7-composer__text')).toBe(text);
    expect(text.textContent).toBe('half a thought');
    p.bots.update(b.id, { look: { color: '#e0a030' } });
    expect(orb('orbit').querySelector('orb-avatar')).toBe(face);
  });
});

describe('a bot’s card', () => {
  const wait = (id: string, bot: Bot): object => ({ type: 'added', wait: { id, kind: 'approval', bot: bot.id, who: bot.name, title: 'Deploy?', data: { id, title: 'Deploy?', from: bot.id } } });
  const named = (name: string): Bot => p.bots.snapshot().bots.find((x) => x.name === name) as Bot;
  const letter = (el: Element, key: string, more: KeyboardEventInit = {}): void => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })); };
  it('an x typed to the bot is a letter, though its ask stands over the words; on the ask it denies', async () => {
    mount(['orbit']);
    await settle();
    const resolve = vi.fn();
    p.waits.resolve = resolve;
    api().openSession('orbit');
    say(wait('w', named('orbit')));
    letter(q('#hx-dock .k7-composer__text'), 'x');
    letter(q('#hx-dock .k7-composer__text'), 'Escape');
    expect(resolve).not.toHaveBeenCalled();
    api().openSession('orbit');
    letter(q('#hx-dock [data-wait] [data-kit~="Chip"]'), 'x');
    expect(resolve.mock.calls).toEqual([['w', 'denied']]);
  });
  it('ctrl+Enter from its words opens the full chat', async () => {
    mount(['orbit']);
    await settle();
    api().openSession('orbit');
    const text = q('#hx-dock .k7-composer__text');
    text.textContent = 'more of this';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    letter(text, 'Enter', { ctrlKey: true });
    expect(state.tab).toBe('bots');
  });
  it('with nothing said shows what the bot’s newest session was about', async () => {
    mount(['orbit']);
    await settle();
    named('orbit').last = null;
    p.bots.admin = { open: () => Promise.resolve({ sessions: [{ title: 'Read the billing notes' }] }) } as never;
    api().openSession('orbit');
    await settle();
    expect(q('#hx-dock .k7-dock__panel[data-open="card"]').textContent).toContain('Read the billing notes');
  });
  it('goes with its bot', async () => {
    mount(['orbit', 'comet']);
    await settle();
    api().openSession('orbit');
    p.bots.archive(named('orbit').id);
    expect(api().state.open).toBeNull();
  });
});

describe('the end of the row', () => {
  it('a keyboard on the ask pill is on the first bot once the pill is gone', async () => {
    mount(['orbit', 'comet']);
    await settle();
    const b = p.bots.snapshot().bots.find((x) => x.name === 'comet') as Bot;
    say({ type: 'added', wait: { id: 'w', kind: 'approval', bot: b.id, who: b.name, title: 'Deploy?', data: { id: 'w', title: 'Deploy?', from: b.id } } });
    q('#hx-dock .k7-dock__ask').focus();
    say({ type: 'resolved', id: 'w' });
    expect(document.querySelector('#hx-dock .k7-dock__ask')).toBeNull();
    expect(document.activeElement?.matches('#hx-dock .k7-dock__orb')).toBe(true);
  });
});

describe('an item of the row', () => {
  it('stands where its own transform puts it', async () => {
    mount(['orbit', 'comet']);
    await settle();
    for (const id of ['orbit', 'comet']) expect(orb(id).style.transform).not.toBe('');
    expect(orb('orbit').style.transform).not.toBe(orb('comet').style.transform);
  });
});

describe('an orb is drawn at the size it is seen', () => {
  it('its button and its picture both, and while it moves between two sizes at the larger one', async () => {
    mount(['orbit', 'comet']);
    await settle();
    const full = size('orbit'), px = (): number[] => size('orbit').split(' ').map(parseFloat);
    expect(px()[0]).toBe(px()[1]);
    api().setMode('compact');
    expect(size('orbit')).toBe(full);
    await settle();
    expect(px()[0]).toBe(px()[1]);
    expect(px()[0]).toBeLessThan(parseFloat(full));
    api().setMode('normal');
    expect(size('orbit')).toBe(full);
  });
});

describe('what the dock keeps', () => {
  it('a bot past what fits is inert and hidden from a screen reader; the ones that show are not', async () => {
    mount(Array.from({ length: 16 }, (_, i) => 'bot' + String(i)));
    await settle();
    const all = [...document.querySelectorAll<HTMLElement>('#hx-dock .k7-dock__orb')], out = all.filter((o) => o.hasAttribute('data-out'));
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((o) => o.inert && o.getAttribute('aria-hidden') === 'true')).toBe(true);
    expect(all.filter((o) => !o.hasAttribute('data-out')).every((o) => !o.inert && !o.hasAttribute('aria-hidden'))).toBe(true);
    const more = q('#hx-dock .k7-dock__row [data-more]');
    expect(more.previousElementSibling?.matches('.k7-dock__orb')).toBe(true);
    expect(more.tabIndex).toBe(-1);
  });
  it('a centre line on half a pixel is laid out on the whole pixel right of it, and a 2x screen takes its half back', async () => {
    vi.stubGlobal('innerWidth', 1201);
    vi.stubGlobal('devicePixelRatio', 2);
    setState({ dockCentred: true });
    mount(['orbit']);
    await settle();
    const k = q('#hx-dock .k7-dock');
    expect(k.hasAttribute('data-half')).toBe(true);
    expect(Math.abs(parseFloat(k.style.getPropertyValue('--dk-nudge')))).toBe(0.5);
    vi.stubGlobal('devicePixelRatio', 1);
    setState({ orbGrow: false });
    expect(k.style.getPropertyValue('--dk-nudge')).toBe('');
    vi.stubGlobal('innerWidth', 1200);
    setState({ orbGrow: true });
    expect(k.hasAttribute('data-half')).toBe(false);
  });
  it('the composer keeps the row’s room while the dock is compact', async () => {
    const rooms: number[] = [];
    on('hx:dock', (d) => { rooms.push(d.height ?? 0); });
    mount(['orbit']);
    await settle();
    const had = rooms.at(-1);
    expect(had).toBeGreaterThan(0);
    setState({ dockCompact: true });
    await vi.advanceTimersByTimeAsync(LONG);
    expect(api().state.compact).toBe(true);
    setState({ orbGrow: false });
    expect(rooms.at(-1)).toBe(had);
  });
  it('a dock pointed at or in use never goes compact, however long it is left', async () => {
    mount(['orbit']);
    await settle();
    setState({ dockCompact: true });
    orb('orbit').focus();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(api().state.compact).toBe(false);
    orb('orbit').blur();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(api().state.compact).toBe(true);
  });
  it('a panel that closes is inert at once', async () => {
    mount(['orbit']);
    await settle();
    orb('orbit').click();
    const card = q('#hx-dock .k7-dock__panel[data-open="card"]');
    expect(card.inert).toBe(false);
    orb('orbit').click();
    expect(card.inert).toBe(true);
  });
  it('a blank or a form is never the dock’s, whoever asks it', () => {
    const blank = { id: 'b', kind: 'blank', bot: 'orbit', who: 'orbit', title: 'Which?', data: {} } as unknown as Wait;
    expect(asksOf([blank], [{ id: 'orbit' }])).toEqual([]);
  });
  it('under reduced motion the notch is at its next shape at once', async () => {
    motion.reduce = true;
    mount(['orbit']);
    await settle();
    const rest = shape();
    api().openSession('orbit');
    const open = shape();
    await settle();
    expect(open).not.toBe(rest);
    expect(open).toBe(shape());
  });
  it('under reduced motion a hover wakes no orb', async () => {
    motion.reduce = true;
    mount(['orbit']);
    await settle();
    orb('orbit').dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    expect(orb('orbit').querySelector('orb-avatar')?.getAttribute('reaction')).toBe('pose');
  });
});

describe('the pointer', () => {
  it('is taken by what is drawn, never by the box around it', async () => {
    mount(['orbit']);
    await settle();
    const sheet = document.createElement('style');
    sheet.textContent = read('src/modules/dock/dock.css').replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, '');
    document.head.append(sheet);
    const box = orb('orbit').closest<HTMLElement>('.k7-dock') as HTMLElement;
    expect([box, box.parentElement as HTMLElement, orb('orbit')].map((n) => getComputedStyle(n).pointerEvents)).toEqual(['none', 'none', 'auto']);
    const moves = (): string => getComputedStyle(box.parentElement as HTMLElement).transition, rides = moves();
    q('#hx-app').dataset['dockCentre'] = 'on';
    expect([rides === '', rides === 'none', moves()], 'kept in the window’s middle it is never seen moving there').toEqual([false, false, 'none']);
    sheet.remove();
  });
  it('a double click opens the full chat of the bot its first click was on, wherever the second lands', async () => {
    mount(['orbit', 'comet']);
    await settle();
    const picked: string[] = [];
    on('hx:bot-select', (d) => { picked.push(d.id); });
    press(orb('orbit'), 1);
    press(q('#hx-dock .k7-dock__panel[data-open="card"]'), 2);
    expect(picked).toEqual(['orbit']);
    expect(state.tab).toBe('bots');
  });
  it('a press outside returns the dock to rest; one inside a menu the dock opened does not', async () => {
    mount(['orbit']);
    await settle();
    orb('orbit').click();
    down(q('#in-menu'));
    expect(api().state.open).toBe('card');
    down(q('#outside'));
    expect(api().state.open).toBeNull();
  });
});
