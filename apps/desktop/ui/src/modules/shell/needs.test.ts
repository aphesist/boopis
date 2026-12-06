// @vitest-environment jsdom
/* F8 from the store (registry `needsOf`): stops from both tabs, the front one first; each waiting part its own stop once drawn, nothing
   focused before; Shift+F8 back across tabs; nothing drawn: its row or view, else passed; all failed or none: said aloud. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideNeeds } from '../../core/registry';
import { state } from '../../core/state';
import { nextAttention } from './regions';

const opened: string[] = [];
let drawn: Record<string, HTMLElement[]> = {};
const draw = (id: string, n = 1, where = 'hx-view-bots'): void => {
  drawn[id] = Array.from({ length: n }, (_, k) => { const b = document.createElement('button'); b.textContent = id + k; (document.getElementById(where) ?? document.body).append(b); return b; });
};
beforeEach(() => {
  vi.useFakeTimers();
  opened.length = 0; drawn = {};
  document.body.innerHTML = '<div id="hx-view-session"></div><div id="hx-view-bots"></div><div id="hx-sr"></div>';
  Element.prototype.scrollIntoView = (): void => undefined;
  Object.assign(state, { tab: 'session' });
  provideNeeds('session', { ids: () => [], open: () => undefined, parts: () => [], row: () => null });
});
const bots = (ids: string[], parts: Record<string, number> = {}): void => provideNeeds('bots', {
  ids: () => ids,
  /* drawn only once the bot is open, as the real tab would after its first need */
  open: (id) => { opened.push(id); draw(id, parts[id] ?? 1); },
  parts: (id) => drawn[id] ?? [],
  row: () => null
});
const at = (): string => document.activeElement?.textContent ?? '';

describe('F8 from the store', () => {
  it('walks every bot that needs you, though none was drawn before, and waits for it to be drawn', () => {
    bots(['nina', 'iris']);
    nextAttention(1);
    expect(opened).toEqual(['nina']);
    expect(document.activeElement).toBe(document.body);
    vi.advanceTimersByTime(100);
    expect(at()).toBe('nina0');
    nextAttention(1); vi.advanceTimersByTime(100);
    expect(at()).toBe('iris0');
    expect(document.getElementById('hx-sr')?.textContent).toBe('2 of 2 that need you');
  });
  it('each waiting part is its own stop: two cards in one bot, then the next bot', () => {
    bots(['nina', 'iris'], { nina: 2 });
    nextAttention(1); vi.advanceTimersByTime(100);
    expect(at()).toBe('nina0');
    nextAttention(1); vi.advanceTimersByTime(100);
    expect(at()).toBe('nina1');
    nextAttention(1); vi.advanceTimersByTime(100);
    expect(at()).toBe('iris0');
  });
  it("Shift+F8 walks backwards across both tabs: the other tab's last first, a stop's last part first", () => {
    provideNeeds('session', { ids: () => ['s1'], open: (id) => { opened.push(id); draw(id, 1, 'hx-view-session'); }, parts: (id) => drawn[id] ?? [], row: () => null });
    bots(['nina', 'iris'], { iris: 2 });
    nextAttention(-1); vi.advanceTimersByTime(100);
    expect(at()).toBe('iris1');
    nextAttention(-1); vi.advanceTimersByTime(100);
    expect(at()).toBe('iris0');
    nextAttention(-1); vi.advanceTimersByTime(100);
    expect(at()).toBe('nina0');
    nextAttention(-1); vi.advanceTimersByTime(100);
    expect(at()).toBe('s10');
  });
  it('a stop with nothing drawn: its view, given focus only until it loses it', () => {
    provideNeeds('bots', { ids: () => ['ghost'], open: () => undefined, parts: () => [], row: () => null });
    nextAttention(1); vi.advanceTimersByTime(1000);
    const view = document.getElementById('hx-view-bots') as HTMLElement;
    expect(document.activeElement).toBe(view);
    expect(view.getAttribute('tabindex')).toBe('-1');
    view.blur();
    expect(view.hasAttribute('tabindex')).toBe(false);
  });
  it('passes a stop with neither parts, row nor view, and says so when none can be shown', async () => {
    document.getElementById('hx-view-bots')?.remove();
    bots(['ghost', 'iris']);
    provideNeeds('bots', { ids: () => ['ghost', 'iris'], open: (id) => { opened.push(id); if (id === 'iris') draw(id); }, parts: (id) => drawn[id] ?? [], row: () => null });
    nextAttention(1); vi.advanceTimersByTime(2000);
    expect(opened).toEqual(['ghost', 'iris']);
    expect(at()).toBe('iris0');
    const { kit } = await import('@boopis/ui');
    const spy = vi.spyOn(kit, 'notify');
    provideNeeds('bots', { ids: () => ['ghost'], open: () => undefined, parts: () => [], row: () => null });
    document.activeElement instanceof HTMLElement && document.activeElement.blur();
    nextAttention(1); vi.advanceTimersByTime(2000);
    expect(spy).toHaveBeenCalledWith('What needs you could not be shown');
  });
  it('says nothing needs you when the store has nothing', async () => {
    bots([]);
    const { kit } = await import('@boopis/ui');
    const spy = vi.spyOn(kit, 'notify');
    nextAttention(1);
    expect(spy).toHaveBeenCalledWith('Nothing needs you right now');
  });
});
