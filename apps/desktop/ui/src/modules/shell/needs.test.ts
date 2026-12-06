// @vitest-environment jsdom
/* F8 reads the store (registry `needsOf`): with two bots that need you and the Bots tab not drawn yet, each press opens the next one and
   focuses what it resolves to once open, the tab in front first; nothing in the store and no card: "Nothing needs you". */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideNeeds } from '../../core/registry';
import { state } from '../../core/state';
import { nextAttention } from './regions';

const opened: string[] = [];
let drawn: Record<string, HTMLElement> = {};
beforeEach(() => {
  vi.useFakeTimers();
  opened.length = 0; drawn = {};
  document.body.innerHTML = '<div id="hx-view-session"></div><div id="hx-view-bots"></div><div id="hx-sr"></div>';
  Element.prototype.scrollIntoView = (): void => undefined;
  Object.assign(state, { tab: 'session' });
  provideNeeds('session', { ids: () => [], open: () => undefined, target: () => null });
});
const bots = (ids: string[]): void => provideNeeds('bots', {
  ids: () => ids,
  /* the element is drawn only once the bot is open, as the real tab would after its first need */
  open: (id) => { opened.push(id); const b = document.createElement('button'); b.textContent = id; document.getElementById('hx-view-bots')?.append(b); drawn[id] = b; },
  target: (id) => drawn[id] ?? null
});

describe('F8 from the store', () => {
  it('walks every bot that needs you, though none was drawn before', () => {
    bots(['nina', 'iris']);
    nextAttention(1); vi.advanceTimersByTime(100);
    expect(opened).toEqual(['nina']);
    expect(document.activeElement).toBe(drawn['nina']);
    nextAttention(1); vi.advanceTimersByTime(100);
    expect(opened).toEqual(['nina', 'iris']);
    expect(document.activeElement).toBe(drawn['iris']);
    expect(document.getElementById('hx-sr')?.textContent).toBe('2 of 2 that need you');
  });
  it('says nothing needs you when the store has nothing', async () => {
    bots([]);
    const { kit } = await import('@boopis/ui');
    const spy = vi.spyOn(kit, 'notify');
    nextAttention(1);
    expect(spy).toHaveBeenCalledWith('Nothing needs you right now');
  });
});
