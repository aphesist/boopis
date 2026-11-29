import { describe, expect, it } from 'vitest';
import { innermost } from './reason';

describe('one short reason from a chained error (owner test 1, 20b)', () => {
  it('keeps the innermost reason, as one sentence', () => {
    expect(innermost('The message was not sent: The session was not started: Add a folder to start: a session works in a project folder.')).toBe('Add a folder to start.');
    expect(innermost('It was not made: Hermes refused: the name is in use')).toBe('Hermes refused.');
    expect(innermost('Network is down')).toBe('Network is down.');
    expect(innermost('')).toBe('');
  });
});
