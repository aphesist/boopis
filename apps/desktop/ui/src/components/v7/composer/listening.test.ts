import { describe, expect, it } from 'vitest';
import { barHeight, wordsOf } from './listening';

describe('the listening wave: a level to a bar (owner test 1, 16)', () => {
  it('silence is a dot, full scale the whole height, by loudness in decibels', () => {
    expect(barHeight(0, 24)).toBe(2);
    expect(barHeight(1000, 24)).toBe(24);
    expect(barHeight(1, 24)).toBe(2);            /* -60 dBFS: still a dot */
    const quiet = barHeight(10, 24), speech = barHeight(100, 24);   /* -40 and -20 dBFS */
    expect(quiet).toBeGreaterThan(2);
    expect(speech).toBeGreaterThan(quiet);
    expect(barHeight(2000, 24)).toBe(24);        /* clamped */
  });
});

describe('the words surfacing: which are new', () => {
  it('a growing partial: only the words added are new', () => {
    expect(wordsOf(['ship', 'the'], 'ship the build')).toEqual({ words: ['ship', 'the', 'build'], fresh: [false, false, true] });
  });
  it('a rewritten word is new again, and every word after it', () => {
    expect(wordsOf(['ship', 'they'], 'ship the build').fresh).toEqual([false, true, true]);
  });
  it('a long line keeps its last words; those that stayed are not new', () => {
    const prev = 'a b c d e f g h i j k l'.split(' ');
    expect(wordsOf(prev, 'a b c d e f g h i j k l m', 12)).toEqual({ words: 'b c d e f g h i j k l m'.split(' '), fresh: [...Array(11).fill(false), true] });
  });
});
