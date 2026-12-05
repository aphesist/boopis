// @vitest-environment jsdom
/* The staged boot (L-code-55): what the first frame shows mounts at once, the rest a step per idle callback after, and a key or a state
   change before then mounts the rest at once. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { state } from '../../core/state';
import { mountRest, mountStaged, shownAtBoot } from './stages';

const at = (tab: 'session' | 'bots', left: 'open' | 'rail' | 'closed', right: 'open' | 'closed'): string[] => {
  Object.assign(state, { tab, left, right });
  return [...shownAtBoot()].sort();
};
afterEach(() => { vi.useRealTimers(); });

describe('the slots shown at boot', () => {
  it('follow the tab, the sidebar and the details pane', () => {
    expect(at('session', 'open', 'closed')).toEqual(['dock', 'session', 'session-list']);
    expect(at('session', 'rail', 'open')).toEqual(['bots-list', 'dock', 'session', 'session-right']);
    expect(at('bots', 'open', 'open')).toEqual(['bots', 'bots-list', 'dock']);
    expect(at('bots', 'closed', 'closed')).toEqual(['bots', 'dock']);
  });
});

describe('mountStaged', () => {
  it('mounts what is shown at once, the dock first, and the rest a step per idle callback after', async () => {
    vi.useFakeTimers();
    at('session', 'open', 'closed');
    const order: string[] = [];
    const staged = mountStaged((n) => { order.push(n); return n === 'bots-list' ? [() => { order.push('bots-list+'); }] : []; });
    expect(order).toEqual(['dock', 'session-list', 'session']);
    await staged.shown;
    const rest = staged.rest();
    expect(order.length).toBe(3);
    await vi.runAllTimersAsync();
    await rest;
    expect(order.slice(3)).toEqual(['bots-list', 'bots-list+', 'bots', 'session-right']);
  });
  it('mounts the rest at once when asked before the later tasks', async () => {
    at('session', 'open', 'closed');
    const order: string[] = [];
    const staged = mountStaged((n) => { order.push(n); return []; });
    mountRest();
    expect(order).toEqual(['dock', 'session-list', 'session', 'bots-list', 'bots', 'session-right']);
    await staged.shown; await staged.rest();
  });
});
