import { describe, expect, it, vi } from 'vitest';
import { CHECK_IN, clampDescription, fallbackSecond, fallbackThird, greeting, kickoff, Q1, template, TONE, validNext, validWritten, within } from './interview';

describe('the interview’s fixed cards (the lead’s design)', () => {
  it('greets in one short line and asks the first card at once, four choices and "Something else" added by the card', () => {
    expect(greeting('Pip')).toBe('Hi, I’m Pip. Let’s figure out how I can help.');
    expect(Q1.ask).toBe('What should I help with most?');
    expect(Q1.choices).toEqual(['Research and summaries', 'Writing and drafting', 'Code and reviews', 'Email, calendar and errands']);
  });
  it('falls back to a narrowed second card, else tone; then check-in after tone, else tone', () => {
    expect(fallbackSecond('Writing and drafting').ask).toBe('What kind of writing do you do most?');
    expect(fallbackSecond('Plan my garden')).toBe(TONE);
    expect(fallbackThird(TONE)).toBe(CHECK_IN);
    expect(fallbackThird(fallbackSecond('Code and reviews'))).toBe(TONE);
    expect(TONE.choices).toEqual(['Warm and friendly', 'Professional', 'Casual and witty', 'Short and direct']);
    expect(CHECK_IN.choices).toEqual(['Only when done', 'At each step', 'When unsure']);
  });
});

describe('the model’s next card is checked before it is drawn', () => {
  const good = { ok: true, ack: 'Great, writing it is.', ask: 'What kind of writing do you do most?', choices: ['Blog posts', 'Emails', 'Docs'] };
  it('takes a reply in shape', () => {
    expect(validNext(good)).toEqual({ ack: good.ack, ask: good.ask, choices: good.choices });
    expect(validNext({ ...good, ack: '  Great,\n writing   it is. ' })?.ack).toBe('Great, writing it is.');
  });
  it.each([
    ['not ok', { ...good, ok: false }],
    ['no question mark', { ...good, ask: 'Tell me more' }],
    ['two options', { ...good, choices: ['A', 'B'] }],
    ['five options', { ...good, choices: ['A', 'B', 'C', 'D', 'E'] }],
    ['its own "Something else"', { ...good, choices: ['A', 'B', 'Something else'] }],
    ['a repeated option', { ...good, choices: ['A', 'a', 'B'] }],
    ['an option too long', { ...good, choices: ['A', 'B', 'x'.repeat(49)] }],
    ['an empty acknowledgement', { ...good, ack: ' ' }],
    ['not an object', 'Great!']
  ])('refuses %s', (_why, raw) => { expect(validNext(raw)).toBeNull(); });
});

describe('the description and instructions', () => {
  it('a description is 8 words at most, one line, no closing period', () => {
    expect(clampDescription('Drafts and edits your blog posts.')).toBe('Drafts and edits your blog posts');
    expect(clampDescription('one two three four five six seven eight nine ten').split(' ')).toHaveLength(8);
    expect(validWritten({ ok: true, description: 'Drafts posts.', instructions: 'You draft.' })).toEqual({ description: 'Drafts posts', instructions: 'You draft.\n' });
    expect(validWritten({ ok: true, description: 'one two three four five six seven eight nine', instructions: 'You draft.' })).toBeNull();
    expect(validWritten({ ok: true, description: 'Drafts posts', instructions: ' ' })).toBeNull();
    expect(validWritten({ ok: false })).toBeNull();
  });
  it('the template is built from the answers alone, its description within 8 words', () => {
    const w = template('Pip', [{ q: Q1.ask, a: 'Email, calendar and errands' }, { q: 'What tone should I use?', a: 'Short and direct' }]);
    expect(w.description).toBe('Helps with email, calendar and errands');
    expect(w.description.split(' ').length).toBeLessThanOrEqual(8);
    expect(w.instructions).toContain('You are Pip');
    expect(w.instructions).toContain('What tone should I use: short and direct.');
    const long = template('Pip', [{ q: Q1.ask, a: 'Keeping track of every single invoice my small business sends out' }]);
    expect(long.description.split(' ').length).toBeLessThanOrEqual(8);
  });
  it('the first message is the answers in the person’s words', () => {
    expect(kickoff([{ q: 'a', a: 'Writing and drafting' }, { q: 'b', a: 'Blog posts.' }, { q: 'c', a: 'Warm and friendly' }])).toBe('Writing and drafting. Blog posts. Warm and friendly.');
  });
  it('a call that takes too long is given up', async () => {
    vi.useFakeTimers();
    const p = within(new Promise(() => undefined), 8000);
    const seen = p.catch((e: unknown) => (e as Error).message);
    await vi.advanceTimersByTimeAsync(8000);
    expect(await seen).toBe('timed out');
    vi.useRealTimers();
  });
});
