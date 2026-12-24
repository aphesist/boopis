import { describe, expect, it } from 'vitest';
import { botLabel, botState } from './bot-state';

describe('what a bot shows', () => {
  it('a bot that needs you shows it, whatever it was doing; one that failed or is paused says that', () => {
    expect(botState({ state: 'working', attention: 'approval' })).toEqual(botState('needs'));
    expect(botState('needs').attention).toBe(true);
    expect(botState({ state: 'error', attention: 'approval' })).toEqual(botState('error'));
    expect(botState({ state: 'working', attention: 'approval', paused: true })).toEqual(botState('paused'));
    expect(botState('a state no build has')).toEqual(botState('idle'));
  });
  it('is named as its row reads: name, role, the row\'s mark, then its state, and an idle bot by no state (WCAG 2.5.3)', () => {
    expect(botLabel({ name: 'kai', role: 'reviewer', state: 'working' }, 'outside')).toMatch(new RegExp('^kai\\b.*reviewer.*outside.*' + botState('working').word + '$'));
    expect(botLabel({ name: 'kai', role: 'reviewer' })).not.toContain(botState('idle').word);
  });
});
