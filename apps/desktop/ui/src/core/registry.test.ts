import { describe, expect, it } from 'vitest';
import { provideDetails, viewHasDetails } from './registry';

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
