import { describe, expect, it } from 'vitest';
import { callProvided, hasProvider, provide, provideDetails, viewHasDetails } from './registry';

describe('which views have details (owner test 1, 13)', () => {
  it('a tab with no provider has none; a provider answers for the view in front; a failing one counts as none', () => {
    expect(viewHasDetails('session')).toBe(false);
    let has = true;
    const off = provideDetails('session', () => has);
    expect(viewHasDetails('session')).toBe(true);
    has = false;
    expect(viewHasDetails('session')).toBe(false);
    off();
    expect(viewHasDetails('session')).toBe(false);
    const off2 = provideDetails('bots', () => { throw new Error('broken'); });
    expect(viewHasDetails('bots')).toBe(false);
    off2();
    expect(viewHasDetails('store')).toBe(false);
  });
});

describe('the actions a module gives the shell\'s keys', () => {
  it('a key is taken only when a module says it answered, and one that fails does not stop the next', () => {
    expect(hasProvider('find')).toBe(false);
    expect(callProvided('find', {})).toBe(false);
    const off = [provide('find', () => { throw new Error('broken'); }), provide('find', () => undefined)];
    expect(callProvided('find', {})).toBe(false);
    off.push(provide('find', () => true));
    expect(callProvided('find', {})).toBe(true);
    for (const f of off) f();
    expect(hasProvider('find')).toBe(false);
  });
});
