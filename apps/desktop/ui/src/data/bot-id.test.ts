import { describe, expect, it } from 'vitest';
import { BOT_ID_MAX, botIdBase, numbered } from './bot-id';

describe('a bot\'s id from its name (owner test 1, 14)', () => {
  it('a name with spaces is one hyphenated id', () => { expect(botIdBase('Night shift')).toBe('night-shift'); });
  it('a 60-character name is cut to 32 with no trailing hyphen', () => {
    const id = botIdBase('Sam the extraordinarily thorough reviewer of pull requests!');
    expect(id.length).toBeLessThanOrEqual(BOT_ID_MAX);
    expect(id).not.toMatch(/-$/);
    expect(id).toBe('sam-the-extraordinarily-thorough');
    expect(botIdBase('sam the extraordinarily- long')).not.toMatch(/-$/);
  });
  it('unicode: accents are dropped, other scripts leave the plain fallback', () => {
    expect(botIdBase('Zoë Ångström')).toBe('zoe-angstrom');
    expect(botIdBase('夜勤')).toBe('bot');
  });
  it('a duplicate takes the next number', () => { expect(numbered('nina', (n) => n === 'nina-2')).toBe('nina-3'); });
});

describe('a long name', () => {
  it('is cut to what a folder takes, and never ends on the hyphen of the cut', () => {
    const short = 'a'.repeat(BOT_ID_MAX - 1);
    expect(botIdBase(short + ' bot of mine')).toBe(short);
    expect(botIdBase('b'.repeat(BOT_ID_MAX * 2))).toHaveLength(BOT_ID_MAX);
  });
});
