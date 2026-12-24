// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../styles/tokens.v7.css', import.meta.url)), 'utf8');
const all = (name: string): string[] => [...css.matchAll(new RegExp('^\\s*' + name + ':\\s*([^;]+);', 'gm'))].map((m) => (m[1] ?? '').trim());
const px = (name: string): number => { const [v, ...more] = all(name); expect(more, name + ' is set once').toEqual([]); expect(v, name).toMatch(/^\d+(\.\d+)?px$/); return parseFloat(v ?? ''); };

describe('tokens that have to agree with each other', () => {
  it('how far a focus ring reaches is its width and its offset, written out as one length', () => {
    expect(px('--focus-reach')).toBe(px('--focus-w') + px('--focus-off'));
  });
  it('the two faint bot colours are declared by each theme, so a dark part in a light window draws its own', () => {
    for (const t of ['--look-bone', '--look-ink', '--sel-ground']) expect(all(t).length, t).toBe(all('--accent-text').length);
  });
});
