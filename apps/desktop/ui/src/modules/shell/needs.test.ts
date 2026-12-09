// @vitest-environment jsdom
/* F8 from the store (registry `needsOf`): stops from both tabs, the front one first; each waiting part its own stop once drawn, nothing
   focused before; Shift+F8 back across tabs; nothing drawn: its row or view, else passed; all failed or none: said aloud. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
type Reg = typeof import('../../core/registry');
type Src = Omit<import('../../core/registry').NeedsSource, 'shown'> & { shown?: () => string | null };
/* fresh modules per test: F8 remembers where it last landed */
let provideNeeds: Reg['provideNeeds'], state: typeof import('../../core/state').state, nextAttention: typeof import('./regions').nextAttention;

const opened: string[] = [];
/* the tab's drawn stop is the one last opened, unless a test says otherwise */
let shownOf: Record<string, string | null> = {};
const need = (tab: 'session' | 'bots', src: Src): void => provideNeeds(tab, { ...src, open: (id) => { shownOf[tab] = id; src.open(id); }, shown: src.shown ?? ((): string | null => shownOf[tab] ?? null) });
let drawn: Record<string, HTMLElement[]> = {};
const draw = (id: string, n = 1, where = 'hx-view-bots'): void => {
  drawn[id] = Array.from({ length: n }, (_, k) => { const b = document.createElement('button'); b.textContent = id + k; (document.getElementById(where) ?? document.body).append(b); return b; });
};
beforeEach(async () => {
  vi.resetModules();
  ({ provideNeeds } = await import('../../core/registry'));
  ({ state } = await import('../../core/state'));
  ({ nextAttention } = await import('./regions'));
  vi.useFakeTimers();
  opened.length = 0; drawn = {}; shownOf = {};
  document.body.innerHTML = '<div id="hx-view-session"></div><div id="hx-view-bots"></div><div id="hx-sr"></div>';
  Element.prototype.scrollIntoView = (): void => undefined;
  Object.assign(state, { tab: 'session' });
  need('session', { ids: () => [], open: () => undefined, parts: () => [], row: () => null });
});
const bots = (ids: string[], parts: Record<string, number> = {}): void => need('bots', {
  ids: () => ids,
  /* drawn only once the bot is open, as the real tab would after its first need */
  open: (id) => { opened.push(id); draw(id, parts[id] ?? 1); },
  parts: (id) => (drawn[id] ?? []).filter((b) => b.isConnected),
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
    need('session', { ids: () => ['s1'], open: (id) => { opened.push(id); draw(id, 1, 'hx-view-session'); }, parts: (id) => drawn[id] ?? [], row: () => null });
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
    need('bots', { ids: () => ['ghost'], open: () => undefined, parts: () => [], row: () => null });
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
    need('bots', { ids: () => ['ghost', 'iris'], open: (id) => { opened.push(id); if (id === 'iris') draw(id); }, parts: (id) => drawn[id] ?? [], row: () => null });
    nextAttention(1); vi.advanceTimersByTime(2000);
    expect(opened).toEqual(['ghost', 'iris']);
    expect(at()).toBe('iris0');
    const { kit } = await import('@boopis/ui');
    const spy = vi.spyOn(kit, 'notify');
    need('bots', { ids: () => ['ghost'], open: () => undefined, parts: () => [], row: () => null });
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

describe('F8 after an answer, and its wait', () => {
  const step = (): void => { nextAttention(1); vi.advanceTimersByTime(100); };
  it('goes on to the stop after the answered one, wrapping at the end, never back to the first', () => {
    const ids = ['nina', 'iris', 'zed'];
    bots(ids);
    step(); step();
    expect(at()).toBe('iris0');
    /* iris answered: her part leaves, and so does she */
    drawn['iris']?.[0]?.remove(); ids.splice(1, 1);
    step();
    expect(at()).toBe('zed0');
    drawn['zed']?.[0]?.remove(); ids.splice(1, 1);
    step();
    expect(at()).toBe('nina0');
  });
  it('a stop still listed whose part has gone: the next stop, not the first', () => {
    bots(['nina', 'iris', 'zed']);
    step(); step();
    drawn['iris']?.[0]?.remove();
    step();
    expect(at()).toBe('zed0');
  });
  it('two quick presses: the second goes on past the first, and only it lands (the first wait goes stale)', () => {
    bots(['nina', 'iris']);
    const focused: string[] = [];
    document.addEventListener('focusin', (e) => { focused.push((e.target as HTMLElement).textContent ?? ''); });
    nextAttention(1); nextAttention(1);
    vi.advanceTimersByTime(100);
    expect(focused).toEqual(['iris0']);
  });
  it('a part answered in a stop with more: the stop\'s part now in its place, then the next stop', () => {
    bots(['nina', 'iris'], { nina: 3 });
    step();
    expect(at()).toBe('nina0');
    drawn['nina']?.[0]?.remove();
    step();
    expect(at()).toBe('nina1');
    step();
    expect(at()).toBe('nina2');
    /* the last part answered: on to the next stop, never back to the part before */
    drawn['nina']?.[2]?.remove();
    step();
    expect(at()).toBe('iris0');
  });
  it('a part drawn before the one in hand is not visited again, nor is the next skipped', () => {
    bots(['nina', 'iris'], { nina: 2 });
    step();
    const extra = document.createElement('button'); extra.textContent = 'new';
    document.getElementById('hx-view-bots')?.prepend(extra); drawn['nina']?.unshift(extra);
    step();
    expect(at()).toBe('nina1');
  });
  it('two parts gone, then Shift+F8: the one still before them', () => {
    bots(['nina', 'iris'], { nina: 3 });
    step(); step(); step();
    expect(at()).toBe('nina2');
    drawn['nina']?.[1]?.remove(); drawn['nina']?.[2]?.remove();
    nextAttention(-1); vi.advanceTimersByTime(100);
    expect(at()).toBe('nina0');
  });
  it('a redraw replacing the next part, unanswered: its new copy is the next stop', () => {
    bots(['nina', 'iris'], { nina: 2 });
    step();
    const copy = document.createElement('button'); copy.textContent = 'nina1 again';
    drawn['nina']?.[1]?.replaceWith(copy); (drawn['nina'] as HTMLElement[])[1] = copy;
    step();
    expect(at()).toBe('nina1 again');
  });
  it('the view now another stop\'s (s1 clicked after F8 landed on s4): F8 lands on s1 as s1, then goes on to s4', () => {
    let open = '';
    const view = document.getElementById('hx-view-session') as HTMLElement;
    const show = (id: string): void => { open = id; view.replaceChildren(); draw(id, 1, 'hx-view-session'); };
    need('session', { ids: () => ['s4', 's1'], open: show, shown: () => open || null, parts: (id) => (open === id ? (drawn[id] ?? []).filter((b) => b.isConnected) : []), row: () => null });
    const got: string[] = [];
    for (let k = 0; k < 3; k++) { step(); got.push(at() + ' ' + (document.getElementById('hx-sr')?.textContent ?? '')); if (k === 0) show('s1'); }
    expect(got).toEqual(['s40 1 of 2 that need you', 's10 2 of 2 that need you', 's40 1 of 2 that need you']);
  });
  for (const [what, act] of [
    ['a keypress', (): void => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })); }],
    ['a pointer down', (): void => { window.dispatchEvent(new Event('pointerdown')); }],
    ['a tab switch', (): void => { state.tab = 'session'; }]
  ] as const) {
    it('the wait is called off by ' + what + ': nothing takes the focus', () => {
      bots(['nina']);
      nextAttention(1);
      expect(state.tab).toBe('bots');
      act();
      vi.advanceTimersByTime(1000);
      expect(document.activeElement).toBe(document.body);
    });
  }
  it('a view that takes no focus does not keep the tabindex lent to it', () => {
    need('bots', { ids: () => ['ghost'], open: () => undefined, parts: () => [], row: () => null });
    const view = document.getElementById('hx-view-bots') as HTMLElement;
    view.focus = (): void => undefined;
    nextAttention(1); vi.advanceTimersByTime(1000);
    expect(view.hasAttribute('tabindex')).toBe(false);
  });
});
