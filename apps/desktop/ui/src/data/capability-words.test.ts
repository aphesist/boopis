import { describe, expect, it } from 'vitest';
import { skillWords, toolsetWords } from './capability-words';

describe('what a bot can use, in words', () => {
  it('names a tool as boopis does, whatever the engine calls it', () => {
    expect(toolsetWords('terminal', '💻 Terminal & Processes')).toBe('Terminal');
    expect(toolsetWords('boopis_blanks', '🔌 Boopis Blanks')).toBe('Leave a blank for you');
    expect(toolsetWords('cronjob', '⏰ Cron Jobs')).toBe('Schedules');
  });
  it('drops the picture of one it does not know, and never says the engine\'s name', () => {
    expect(toolsetWords('spotify', '🔌 Spotify')).toBe('Spotify');
    expect(skillWords('hermes-agent')).toBe('The engine\'s manual');
    expect(skillWords('hermes-agent-tips')).toBe('The engine tips');
    expect(skillWords('sdlc-review')).toBe('Review finished work');
    expect(skillWords('release-notes')).toBe('Release notes');
  });
});
