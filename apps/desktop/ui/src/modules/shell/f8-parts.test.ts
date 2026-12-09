// @vitest-environment jsdom
/* F8 inside a stop of several parts, by each part's key (core/dom.ts `waitKey`; here `data-wait-key`): a full redraw, a reorder, a part
   inserted before or answered in place, the person opening another stop; never back to a part already passed. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
type Reg = typeof import('../../core/registry');
let provideNeeds: Reg['provideNeeds'], state: typeof import('../../core/state').state, nextAttention: typeof import('./regions').nextAttention;
let drawn: Record<string, HTMLElement[]> = {};
const opened: string[] = [];
const draw = (id: string, n = 1, where = 'hx-view-bots', tag = ''): void => {
  const v = document.getElementById(where) as HTMLElement;
  drawn[id] = Array.from({ length: n }, (_, k) => { const b = document.createElement('button'); b.textContent = id + k + tag; b.dataset['waitKey'] = id + k; v.append(b); return b; });
};
beforeEach(async () => {
  vi.resetModules();
  ({ provideNeeds } = await import('../../core/registry'));
  ({ state } = await import('../../core/state'));
  ({ nextAttention } = await import('./regions'));
  vi.useFakeTimers(); drawn = {}; opened.length = 0;
  document.body.innerHTML = '<div id="hx-view-session"></div><div id="hx-view-bots"></div><div id="hx-sr"></div>';
  Element.prototype.scrollIntoView = (): void => undefined;
  Object.assign(state, { tab: 'bots' });
  provideNeeds('session', { ids: () => [], open: () => undefined, parts: () => [], row: () => null, shown: () => null }); shown = '';
});
let shown = '';
const bots = (ids: () => string[], parts: Record<string, number> = {}): void => provideNeeds('bots', {
  ids, open: (id) => { opened.push(id); shown = id; const v = document.getElementById('hx-view-bots') as HTMLElement; v.replaceChildren(); draw(id, parts[id] ?? 1); },
  parts: (id) => (shown === id ? (drawn[id] ?? []).filter((b) => b.isConnected) : []), row: () => null, shown: () => shown || null
});
const at = (): string => document.activeElement?.textContent ?? '';
const step = (d: 1 | -1 = 1): string => { nextAttention(d); vi.advanceTimersByTime(100); return at(); };
describe('F8 by part keys', () => {
  it('whole view redrawn (same stop still drawn, same parts unanswered) while on part 1 of 3', () => {
    bots(() => ['nina', 'iris'], { nina: 3 });
    expect([step(), step()]).toEqual(['nina0', 'nina1']);
    const v = document.getElementById('hx-view-bots') as HTMLElement; v.replaceChildren(); draw('nina', 3, 'hx-view-bots', 'r');
    expect(step()).toBe('nina2r');
  });
  it('whole view redrawn, single stop: F8 goes on to the next part, not back to the first', () => {
    bots(() => ['nina'], { nina: 3 });
    expect([step(), step()]).toEqual(['nina0', 'nina1']);
    const v = document.getElementById('hx-view-bots') as HTMLElement; v.replaceChildren(); draw('nina', 3, 'hx-view-bots', 'r');
    expect(step()).toBe('nina2r');
  });
  it('person opens another bot meanwhile, not the next in order: F8 lands there', () => {
    bots(() => ['nina', 'iris', 'omar']);
    expect(step()).toBe('nina0');
    shown = 'omar'; const v = document.getElementById('hx-view-bots') as HTMLElement; v.replaceChildren(); draw('omar', 1);
    expect(step()).toBe('omar0');
  });
  it('Shift+F8 at the first part goes to the previous stop', () => {
    bots(() => ['nina', 'iris'], { nina: 2, iris: 2 });
    expect(step()).toBe('nina0');
    expect(step(-1)).toBe('iris1');
  });
  it('all parts of the stop answered but stop still listed (flag lag): next stop', () => {
    bots(() => ['nina', 'iris'], { nina: 2 });
    expect(step()).toBe('nina0');
    for (const b of drawn['nina'] ?? []) b.remove();
    expect(step()).toBe('iris0');
  });
  it('rapid presses', () => {
    bots(() => ['nina', 'iris', 'omar'], { nina: 2 });
    nextAttention(1); nextAttention(1); vi.advanceTimersByTime(100);
    expect(at()).toBe('iris0');
    nextAttention(1); vi.advanceTimersByTime(30); nextAttention(1); vi.advanceTimersByTime(100);
    expect(at()).toBe('nina0');
  });
  it('reorder: parts reordered, el in hand still connected', () => {
    bots(() => ['nina', 'iris'], { nina: 3 });
    expect(step()).toBe('nina0');
    const v = document.getElementById('hx-view-bots') as HTMLElement; const [a, b, c] = drawn['nina'] as HTMLElement[];
    v.replaceChildren(c as HTMLElement, a as HTMLElement, b as HTMLElement); drawn['nina'] = [c, a, b] as HTMLElement[];
    expect([step(), step(), step()]).toEqual(['nina1', 'nina2', 'iris0']);
  });
  it('a part inserted before the one in hand: the next after it first, then the new one, then the next stop', () => {
    bots(() => ['nina', 'iris'], { nina: 2 });
    expect(step()).toBe('nina0');
    const x = document.createElement('button'); x.textContent = 'new'; x.dataset['waitKey'] = 'new';
    (document.getElementById('hx-view-bots') as HTMLElement).prepend(x); drawn['nina'] = [x, ...(drawn['nina'] ?? [])];
    expect([step(), step(), step()]).toEqual(['nina1', 'new', 'iris0']);
  });
  it('a part answered in place (still drawn, no longer waiting) is passed', () => {
    bots(() => ['nina', 'iris'], { nina: 3 });
    expect(step()).toBe('nina0');
    drawn['nina'] = (drawn['nina'] ?? []).filter((b) => b.textContent !== 'nina1');   /* answered: drawn as a receipt, not a part */
    expect([step(), step()]).toEqual(['nina2', 'iris0']);
  });
  it('the part in hand answered and gone: the next waiting part of the same stop, then the next stop, never part 0', () => {
    bots(() => ['nina', 'iris'], { nina: 3 });
    expect([step(), step()]).toEqual(['nina0', 'nina1']);
    drawn['nina']?.[1]?.remove();
    expect([step(), step()]).toEqual(['nina2', 'iris0']);
  });
  it('the person opens a stop that is not the next (three stops): F8 goes on from it, then the stop after it', () => {
    bots(() => ['nina', 'iris', 'omar']);
    expect(step()).toBe('nina0');
    shown = 'omar'; const v = document.getElementById('hx-view-bots') as HTMLElement; v.replaceChildren(); draw('omar', 1);
    expect([step(), step()]).toEqual(['omar0', 'nina0']);
    expect(document.getElementById('hx-sr')?.textContent).toBe('1 of 3 that need you');
  });
  it('Shift+F8 after walking forward: the part before, not the stop before', () => {
    bots(() => ['nina', 'iris'], { nina: 3 });
    expect([step(), step(), step()]).toEqual(['nina0', 'nina1', 'nina2']);
    expect([step(-1), step(-1), step(-1)]).toEqual(['nina1', 'nina0', 'iris0']);
  });
  it('F8 landed on the view as nothing was drawn for a second; the parts drawn since: the next press lands on the first', () => {
    let late = false;
    provideNeeds('bots', { ids: () => ['nina', 'iris'], open: (id) => { opened.push(id); shown = id; const v = document.getElementById('hx-view-bots') as HTMLElement; v.replaceChildren(); if (id !== 'nina' || late) draw(id, 1); },
      parts: (id) => (shown === id ? (drawn[id] ?? []).filter((b) => b.isConnected) : []), row: () => null, shown: () => shown || null });
    nextAttention(1); vi.advanceTimersByTime(1100);
    expect(document.activeElement?.id).toBe('hx-view-bots');
    late = true; draw('nina', 2);
    expect(step()).toBe('nina0');
  });
  it('parts arriving between two presses after a landing on the view: walked in order, then the next stop; Shift+F8 takes the last', () => {
    provideNeeds('bots', { ids: () => ['nina', 'iris'], open: (id) => { opened.push(id); shown = id; const v = document.getElementById('hx-view-bots') as HTMLElement; v.replaceChildren(); if (id !== 'nina') draw(id, 1); },
      parts: (id) => (shown === id ? (drawn[id] ?? []).filter((b) => b.isConnected) : []), row: () => null, shown: () => shown || null });
    nextAttention(1); vi.advanceTimersByTime(1100);
    draw('nina', 2);
    expect([step(), step(), step()]).toEqual(['nina0', 'nina1', 'iris0']);
    nextAttention(-1); vi.advanceTimersByTime(1100);   /* back to nina, drawn again with nothing: its view */
    expect(document.activeElement?.id).toBe('hx-view-bots');
    draw('nina', 2);
    expect(step(-1)).toBe('nina1');
  });
  it('the part in hand gone with a new one in its place: the new one (next in today\'s order after its old previous neighbour), then the rest', () => {
    bots(() => ['nina', 'iris'], { nina: 3 });
    expect([step(), step()]).toEqual(['nina0', 'nina1']);
    const x = document.createElement('button'); x.textContent = 'X'; x.dataset['waitKey'] = 'x';
    drawn['nina']?.[1]?.replaceWith(x); drawn['nina'] = [drawn['nina']?.[0] as HTMLElement, x, drawn['nina']?.[2] as HTMLElement];
    expect([step(), step(), step()]).toEqual(['X', 'nina2', 'iris0']);
  });
  it('the part in hand gone, a new one drawn before the first: on from its previous neighbour (n2), then the new one', () => {
    bots(() => ['nina', 'iris'], { nina: 3 });
    expect([step(), step()]).toEqual(['nina0', 'nina1']);
    const [a, b, c] = drawn['nina'] as HTMLElement[]; b?.remove();
    const y = document.createElement('button'); y.textContent = 'Y'; y.dataset['waitKey'] = 'y';
    (document.getElementById('hx-view-bots') as HTMLElement).replaceChildren(y, a as HTMLElement, c as HTMLElement); drawn['nina'] = [y, a, c] as HTMLElement[];
    expect([step(), step()]).toEqual(['nina2', 'Y']);
  });
  it('the same going back: the part in hand gone, a new one after the last: on from its previous neighbour (n0 side), then the new one', () => {
    bots(() => ['nina', 'iris'], { nina: 3 });
    expect([step(), step(), step(), step(-1)]).toEqual(['nina0', 'nina1', 'nina2', 'nina1']);
    const [a, b, c] = drawn['nina'] as HTMLElement[]; b?.remove();
    const y = document.createElement('button'); y.textContent = 'Y'; y.dataset['waitKey'] = 'y';
    (document.getElementById('hx-view-bots') as HTMLElement).replaceChildren(a as HTMLElement, c as HTMLElement, y); drawn['nina'] = [a, c, y] as HTMLElement[];
    expect([step(-1), step(-1)]).toEqual(['nina0', 'Y']);
  });
  it('the part in hand and its previous neighbour both gone: from the stop\'s start, skipping what was visited', () => {
    bots(() => ['nina', 'iris'], { nina: 4 });
    expect([step(), step(), step()]).toEqual(['nina0', 'nina1', 'nina2']);
    drawn['nina']?.[1]?.remove(); drawn['nina']?.[2]?.remove();
    expect([step(), step()]).toEqual(['nina3', 'iris0']);
  });
  it('a reorder while going back: the parts still ahead going back are visited, in today\'s order', () => {
    bots(() => ['nina', 'iris'], { nina: 4 });
    expect([step(), step(), step(), step(), step(-1)]).toEqual(['nina0', 'nina1', 'nina2', 'nina3', 'nina2']);
    const [a, b, c, d] = drawn['nina'] as HTMLElement[];
    (document.getElementById('hx-view-bots') as HTMLElement).replaceChildren(b as HTMLElement, c as HTMLElement, d as HTMLElement, a as HTMLElement);
    drawn['nina'] = [b, c, d, a] as HTMLElement[];
    expect([step(-1), step(-1), step(-1)]).toEqual(['nina1', 'nina0', 'iris0']);
  });
});
