import { describe, expect, it } from 'vitest';
import { botFrom, ownConfig, ownSoul, splitModel } from './map-bots';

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

describe('what a bot is, from what was reported', () => {
  it('running is unknown, not idle, when the engine reports no session of either kind', () => {
    const running = (more: object): unknown => botFrom({ row: { name: 'kai', path: '/x', ...more } as never, plugin: undefined, detail: null, jobs: null, sessions: null, notes: {} }, 1000).info?.running;
    expect(running({})).toBeNull();
    expect(running({ last_session: null })).toBe(false);
  });
  it('governed only when its owner turned it on: an unknown or missing word is not that', () => {
    expect([undefined, 'yes', 'ungoverned', 'governed'].map((gov) => ownConfig({ settings: { gov } } as never).gov)).toEqual(['ungoverned', 'ungoverned', 'ungoverned', 'governed']);
  });
  it('a model label is split at the longest provider that fits, since a model id may hold a slash too', () => {
    expect(splitModel('open/router/a/b', ['open', 'open/router'])).toEqual({ provider: 'open/router', model: 'a/b' });
  });
});
