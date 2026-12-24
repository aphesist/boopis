import { describe, expect, it } from 'vitest';
import { cronValid, cronWords, scheduleWords } from './cron';

describe('a schedule in plain words', () => {
  it('reads what the engine takes: a cron expression, an interval, a delay that runs once', () => {
    expect(scheduleWords('0 9 * * 1-5')).toBe(cronWords('0 9 * * 1-5'));
    for (const [raw, n] of [['every 2h', '2'], ['30m', '30']] as const) { expect(scheduleWords(raw), 'in words').not.toBe(raw); expect(scheduleWords(raw)).toContain(n); }
    expect(scheduleWords('30m'), 'one delay is not told as a repeat').not.toBe(scheduleWords('every 30m'));
    expect(scheduleWords('')).toBe(scheduleWords(null));
  });
  it('shows what it does not know as it is, never a guess', () => {
    for (const t of ['2026-12-24T09:00:00Z', 'on full moons', '@reboot']) expect(scheduleWords(t)).toBe(t);
    expect(scheduleWords('1 2 3 4 5')).toContain('1 2 3 4 5');
  });
  it('an expression that is not five fields is no schedule', () => {
    expect(cronValid('0 9 * *')).toBe(false);
    expect(cronValid('0 9 * * *')).toBe(true);
  });
});
