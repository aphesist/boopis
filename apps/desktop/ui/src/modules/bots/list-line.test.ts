// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { oneLine } from './list';

describe('a row\'s preview is one plain line (QA D10)', () => {
  it('has no markdown marks in it', () => {
    expect(oneLine('**Done.** The migration is reversible: `up` and `down`.')).toBe('Done. The migration is reversible: up and down.');
    expect(oneLine('## Plan\n\n- split the drop\n- ship *now*')).toBe('Plan split the drop ship now');
    expect(oneLine('See [the docs](https://example.com) for more.')).toBe('See the docs for more.');
  });
  it('keeps what only looks like a mark', () => {
    expect(oneLine('2*3 and a * b * c in __init__')).toBe('2*3 and a * b * c in __init__');
  });
});
