import { describe, expect, it } from 'vitest';
import { innermost } from './reason';

describe('one short reason from a chained error (owner test 1, 20b)', () => {
  it('keeps the innermost reason, as one sentence', () => {
    expect(innermost('The message was not sent: The session was not started: Add a folder to start: a session works in a project folder.')).toBe('Add a folder to start.');
    expect(innermost('It was not made: profile ‘kai’ already exists')).toBe('Profile ‘kai’ already exists.');
    expect(innermost('notes.md was not attached: boopis\'s engine could not do that. Try again.')).toBe('notes.md was not attached.');
    expect(innermost('Network is down')).toBe('Network is down.');
    expect(innermost('The session was not started: its permissions could not be set (hx.mode.locked).')).toBe('Its permissions could not be set (hx.mode.locked).');
    expect(innermost('')).toBe('');
  });
});
