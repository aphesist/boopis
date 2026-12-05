import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { modality, startModality } from './modality';

const BASE = readFileSync(join(__dirname, 'v7', 'base.css'), 'utf8');
const ring = (): string[] => Array.from(document.querySelectorAll('[data-ring-off]'), (e) => e.id);
const key = (k: string): void => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k })); };
const press = (): void => { window.dispatchEvent(new Event('pointerdown')); };

describe('modality', () => {
  beforeAll(() => {
    document.body.innerHTML = '<div id="a"><button id="one"></button></div><div id="b"><button id="two"></button></div>';
    startModality();
  });

  it('opens as the pointer\'s, and marks the focused element and its parent', () => {
    expect(modality()).toBe('pointer');
    (document.getElementById('one') as HTMLElement).focus();
    expect(ring()).toEqual(['a', 'one']);
  });

  it('moves the mark with the focus', () => {
    (document.getElementById('two') as HTMLElement).focus();
    expect(ring()).toEqual(['b', 'two']);
  });

  it('a key other than Esc gives the ring back, Esc keeps it the pointer\'s', () => {
    key('Escape');
    expect(modality()).toBe('pointer');
    expect(ring()).toEqual(['b', 'two']);
    key('a');
    expect(modality()).toBe('keyboard');
    expect(ring()).toEqual([]);
    (document.getElementById('one') as HTMLElement).focus();
    expect(ring()).toEqual([]);
  });

  it('a press marks the element that has the focus', () => {
    press();
    expect(ring()).toEqual(['a', 'one']);
  });

  it('a blur to nothing clears the marks', async () => {
    (document.getElementById('one') as HTMLElement).blur();
    await Promise.resolve();
    expect(ring()).toEqual([]);
  });

  /* a rule on the root's attribute with a bare :focus-visible or :has() on its right restyles every element at each flip */
  it('base.css hides the ring by the mark, never by the root\'s attribute alone', () => {
    expect(BASE).toMatch(/\[data-ring-off\]:focus-visible/);
    expect(BASE).not.toMatch(/html\[data-modality="pointer"\]\s+:(focus-visible|has)/);
  });
});
