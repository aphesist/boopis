// @vitest-environment jsdom
/* The staged boot (L-code-55): what the first frame shows mounts at once, the rest only on first need. */
import { describe, expect, it } from 'vitest';
import { state } from '../../core/state';
import { mountRest, mountStaged, shownAtBoot } from './stages';

const at = (tab: 'session' | 'bots', left: 'open' | 'rail' | 'closed', right: 'open' | 'closed'): string[] => {
  Object.assign(state, { tab, left, right });
  return [...shownAtBoot()].sort();
};

describe('the slots shown at boot', () => {
  it('follow the tab, the sidebar and the details pane', () => {
    expect(at('session', 'open', 'closed')).toEqual(['dock', 'session', 'session-list']);
    expect(at('session', 'rail', 'open')).toEqual(['bots-list', 'dock', 'session', 'session-right']);
    expect(at('bots', 'open', 'open')).toEqual(['bots', 'bots-list', 'dock']);
    expect(at('bots', 'closed', 'closed')).toEqual(['bots', 'dock']);
  });
});

describe('mountStaged', () => {
  it('mounts what is shown at once, the dock first; the rest only on first need', () => {
    at('session', 'open', 'closed');
    const order: string[] = [], prepared: string[] = [];
    mountStaged((n) => { order.push(n); }, (n) => { prepared.push(n); });
    expect(order).toEqual(['dock', 'session-list', 'session']);
    expect(prepared).toEqual(['bots-list', 'bots', 'session-right']);
    mountRest();
    expect(order.slice(3)).toEqual(['bots-list', 'bots', 'session-right']);
    mountRest();
    expect(order.length).toBe(6);
  });
});
