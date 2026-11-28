// @vitest-environment jsdom
/* Lab marks (lab-mark.ts): every catalogue lab Settings and the first run name has its real mark, from the labs' own files first, never
   recoloured, and an entry with none draws nothing. */
import { describe, expect, it } from 'vitest';
import { entries } from '../data/providers';
import { hasLabMark, labMark, labMarkEntries } from './lab-mark';

describe('lab marks', () => {
  it('names only catalogue entries, and every lab of the default list but llama.cpp and your own endpoint has one', () => {
    const ids = new Set(entries().map((e) => e.id));
    for (const id of labMarkEntries()) expect(ids.has(id), id).toBe(true);
    const missing = entries().filter((e) => !hasLabMark(e.id)).map((e) => e.id);
    expect(missing).toEqual(['llama-cpp', 'custom']);
  });
  it('draws the labs\' own files for the four plans: Claude in #D97757, the others black or white', () => {
    const claude = labMark('anthropic');
    expect(claude).toContain('data-ink="colour"');
    expect(claude.toLowerCase()).toContain('#d97757');
    for (const lab of ['openai', 'xai', 'github-copilot']) {
      const m = labMark(lab);
      expect(m, lab).toContain('data-ink="black"');
      expect(m, lab).toContain('data-ink="white"');
    }
  });
  it('keeps a mark\'s own fills: no light-dark() shift, and a one-colour mark in the ink around it', () => {
    const kimi = labMark('moonshot');
    expect(kimi).toContain('#1783ff');
    expect(kimi).not.toContain('light-dark');
    expect(labMark('zai')).toContain('currentColor');
    expect(labMark('nvidia')).toContain('#74B71B');
  });
  it('is aria-hidden, sized by its box, with no text of its own, and gives each copy\'s gradients their own ids', () => {
    const host = document.createElement('div');
    host.innerHTML = labMark('stepfun', { size: 24 }) + labMark('stepfun', { size: 24 });
    const marks = [...host.querySelectorAll<HTMLElement>('.hx-lab-mark')];
    expect(marks).toHaveLength(2);
    expect(marks[0]?.getAttribute('aria-hidden')).toBe('true');
    expect(marks[0]?.getAttribute('style')).toBe('--lab-mark:24px');
    expect(host.textContent).toBe('');
    const ids = [...host.querySelectorAll('[id]')].map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(host.querySelector('title')).toBeNull();
  });
  it('draws nothing for an entry with no mark', () => {
    expect(labMark('llama-cpp')).toBe('');
    expect(labMark('custom')).toBe('');
  });
  it('mono: one colour in the ink around it, the same real marks (the first run\'s model rows)', () => {
    expect(labMark('anthropic', { mono: true })).toContain('currentColor');
    expect(labMark('anthropic', { mono: true }).toLowerCase()).not.toContain('#d97757');
    expect(labMark('google', { mono: true })).not.toContain('#3186ff');
    expect(labMark('xai', { mono: true })).toContain('data-ink="white"');
    expect(labMark('xai', { mono: true })).toContain('data-mono');
  });
});
