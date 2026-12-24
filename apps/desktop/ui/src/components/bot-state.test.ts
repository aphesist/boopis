import { describe, expect, it } from 'vitest';
import { botLabel, botState } from './bot-state';

describe('what a bot shows', () => {
  it('a bot that needs you shows it, whatever it was doing; one that failed or is paused says that', () => {
    const word = (o: Parameters<typeof botState>[0]): [string, boolean] => { const s = botState(o); return [s.word, s.attention]; };
    expect(word({ state: 'working', attention: 'approval' })).toEqual(['needs you', true]);
    expect(word({ state: 'error', attention: 'approval' })).toEqual(['failed', true]);
    expect(word({ state: 'working', attention: 'approval', paused: true })).toEqual(['paused', false]);
    expect(word({ state: 'a state no build has' })).toEqual(['idle', false]);
  });
  it('is named as its row reads: name, role, the row\'s mark, then its state, and an idle bot by no state (WCAG 2.5.3)', () => {
    expect(botLabel({ name: 'kai', role: 'reviewer', state: 'working' }, 'outside')).toBe('kai, reviewer, outside, working');
    expect(botLabel({ name: 'kai', role: 'reviewer' })).toBe('kai, reviewer');
  });
});
