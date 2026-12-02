// @vitest-environment jsdom
/* The first frame's theme (QA G6): public/early-theme.js puts the saved theme on the body before the app's script runs, and the page's
   index.html makes the body a v7 root with a classic script of its own (the CSP allows scripts of its own origin only). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const script = readFileSync(resolve(process.cwd(), 'public/early-theme.js'), 'utf8');
const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
const run = (): string | null => { document.body.removeAttribute('data-theme'); new Function(script)(); return document.body.getAttribute('data-theme'); };
const save = (key: string, value: unknown): void => { localStorage.setItem(key, JSON.stringify({ v: 1, ...(value as object) })); };

beforeEach(() => { localStorage.clear(); vi.unstubAllGlobals(); });

describe('the document\'s theme before the app runs', () => {
  it('is dark by default, with nothing saved', () => { expect(run()).toBe('dark'); });
  it('is the saved theme: Bone is light, any other preset dark', () => {
    save('hx.v6.theme', { preset: 'bone' });
    expect(run()).toBe('light');
    save('hx.v6.theme', { preset: 'graphite' });
    expect(run()).toBe('dark');
  });
  it('follows the system when the person said so, whatever preset was last in force', () => {
    save('hx.v7.look', { followSystem: true });
    save('hx.v6.theme', { preset: 'bone' });
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q }));
    expect(run()).toBe('dark');
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q }));
    expect(run()).toBe('light');
  });
  it('is dark where storage is blocked or holds nonsense', () => {
    localStorage.setItem('hx.v6.theme', '{not json');
    expect(run()).toBe('dark');
  });
  it('the test hooks the shell reads (?preset=bone, ?theme=light) pick it too', () => {
    save('hx.v6.theme', { preset: 'catalog' });
    window.history.pushState({}, '', '/?preset=bone');
    expect(run()).toBe('light');
    window.history.pushState({}, '', '/?theme=light');
    expect(run()).toBe('light');
    window.history.pushState({}, '', '/?preset=graphite');
    expect(run()).toBe('dark');
    window.history.pushState({}, '', '/');
  });
  it('is loaded by index.html as a classic script at the top of a body that is a v7 root, before the app\'s own markup', () => {
    expect(html).toMatch(/<body[^>]*data-ui="v7"[^>]*>/);
    expect(html.match(/<body[^>]*>/)?.[0], 'no theme until the script gives it: the window\'s own ground shows meanwhile').not.toContain('data-theme');
    const early = html.indexOf('<script src="./early-theme.js"></script>');
    expect(early).toBeGreaterThan(html.indexOf('<body'));
    expect(early).toBeLessThan(html.indexOf('id="hx-app"'));
  });
});
