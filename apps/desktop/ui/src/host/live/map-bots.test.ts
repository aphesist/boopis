/* What a bot's sheet reads from the engine's profile, in the person's terms (QA D20). */
import { describe, expect, it } from 'vitest';
import { ownSoul } from './map-bots';

describe('a bot\'s instructions', () => {
  it('are never the engine\'s own default soul, nor an older installer\'s scaffold', () => {
    const engine = 'You are Hermes Agent, built by Nous Research. Be direct: match the length of your reply to the weight of the ask.';
    expect(ownSoul(engine)).toBe('');
    expect(ownSoul('\n' + engine + '\n')).toBe('');
    expect(ownSoul('# Hermes Agent Persona\n\n<!--\nThis file defines the agent\'s personality and tone.\n-->')).toBe('');
    expect(ownSoul(null)).toBe('');
  });
  it('are the bot\'s own words otherwise, as written', () => {
    expect(ownSoul('You research and summarise.\n')).toBe('You research and summarise.\n');
    expect(ownSoul('Never say "You are Hermes Agent, built by Nous Research".')).toBe('Never say "You are Hermes Agent, built by Nous Research".');
  });
});
