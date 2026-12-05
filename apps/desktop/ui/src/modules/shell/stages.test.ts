// @vitest-environment jsdom
/* The staged boot (L-code-55): what the first frame shows mounts at once, the other side only on first need, from either side. */
import { describe, expect, it } from 'vitest';
import { state } from '../../core/state';
import { mountRest, mountStaged, showsPending, shownNow, veiled, waiting } from './stages';

const at = (tab: 'session' | 'bots', left: 'open' | 'rail' | 'closed', right: 'open' | 'closed'): string[] => {
  Object.assign(state, { tab, left, right });
  return [...shownNow()].sort();
};

describe('the slots the state shows', () => {
  it('follow the tab, the sidebar and the details pane', () => {
    expect(at('session', 'open', 'closed')).toEqual(['dock', 'session', 'session-list']);
    expect(at('session', 'rail', 'open')).toEqual(['bots-list', 'dock', 'session', 'session-right']);
    expect(at('bots', 'open', 'open')).toEqual(['bots', 'bots-list', 'dock']);
    expect(at('bots', 'closed', 'closed')).toEqual(['bots', 'dock']);
  });
});

describe('mountStaged', () => {
  it('booted on Sessions: mounts what is shown at once, the dock first; Bots only when the state shows it', () => {
    at('session', 'open', 'closed');
    const order: string[] = [], prepared: string[] = [];
    mountStaged((n) => { order.push(n); }, (n) => { prepared.push(n); });
    expect(order).toEqual(['dock', 'session-list', 'session']);
    expect(prepared).toEqual(['bots-list', 'bots', 'session-right']);
    expect(showsPending()).toBe(false);
    at('bots', 'open', 'closed');
    expect(showsPending()).toBe(true);
    mountRest();
    expect(order.slice(3)).toEqual(['bots-list', 'bots', 'session-right']);
    mountRest();
    expect(order.length).toBe(6);
    expect(waiting()).toBe(false);
  });
  it('booted on Bots: the Sessions tab mounts on its first need, the same way', () => {
    at('bots', 'open', 'closed');
    const order: string[] = [];
    mountStaged((n) => { order.push(n); }, () => undefined);
    expect(order).toEqual(['dock', 'bots-list', 'bots']);
    expect(showsPending()).toBe(false);
    at('session', 'open', 'closed');
    expect(showsPending()).toBe(true);
    mountRest();
    expect(order.slice(3)).toEqual(['session-list', 'session', 'session-right']);
  });
});

describe('veiled', () => {
  it('drops the veil at once when boot throws, and passes the error on', () => {
    const app = document.createElement('div');
    expect(() => veiled(app, () => { throw new Error('boom'); })).toThrow('boom');
    expect(app.classList.contains('is-veiled')).toBe(false);
    veiled(app, () => undefined);
    expect(app.classList.contains('is-veiled')).toBe(true);
  });
});
