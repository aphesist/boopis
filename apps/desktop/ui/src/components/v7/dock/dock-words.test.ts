import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Dock = typeof import('./dock');
let dock: Dock['dock'], fontsIn: Dock['fontsIn'], measureIn: Dock['measureIn'], textWidth: Dock['textWidth'];
let wide = 8;
const BOTS = Array.from({ length: 19 }, (_, i) => ({ id: 'b' + i, name: 'bot' + i, needs: i === 0 }));
const fonts = (f: { check?: () => boolean; load?: () => Promise<unknown> } | null): void => { Object.defineProperty(document, 'fonts', { configurable: true, value: f }); };

beforeEach(async () => {
  vi.resetModules(); wide = 8;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (t: string) => ({ width: t.length * wide }) } as unknown as RenderingContext);
  ({ dock, fontsIn, measureIn, textWidth } = await import('./dock'));
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); fonts(null); });

describe('how many bots fit', () => {
  it('is counted from the words alone, never from the fonts: the same whether or not they have arrived', () => {
    const shown = (): number => { const d = document.createElement('div'); d.innerHTML = dock({ bots: BOTS, room: 700 }); return d.querySelectorAll('[data-bot]:is(button)').length; };
    const first = shown();
    wide = 40; measureIn(document.body);
    expect(textWidth('nina', 13)).toBeGreaterThan(100);
    expect(shown()).toBe(first);
  });
});

describe('the dock\'s wait for its fonts', () => {
  it('is none where there is nothing to ask, where they are loaded, or where the check itself throws', () => {
    fonts(null); expect(fontsIn()).toBeNull();
    fonts({ check: () => true, load: () => Promise.resolve() }); expect(fontsIn()).toBeNull();
    fonts({ check: () => { throw new Error('SyntaxError'); }, load: () => Promise.resolve() }); expect(fontsIn()).toBeNull();
  });
  it('ends when a load fails, and after its limit when one never answers', async () => {
    fonts({ check: () => false, load: () => Promise.reject(new Error('404')) });
    await expect(fontsIn()).resolves.toBeUndefined();
    vi.useFakeTimers();
    fonts({ check: () => false, load: () => new Promise(() => undefined) });
    let done = false; void fontsIn(300)?.then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(299); expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(2); expect(done).toBe(true);
  });
});

describe('the dock\'s shape', () => {
  it('comes from its input alone: the function that says where everything stands touches no element and measures nothing', () => {
    const src = readFileSync(join(__dirname, 'shape.ts'), 'utf8');
    expect(src).not.toMatch(/^import (?!type)/m);
    expect(src).not.toMatch(/\b(document|window|getBoundingClientRect|getComputedStyle|offset(Width|Height)|client(Width|Height)|measureText)\b/);
  });
});

describe('the dock\'s ground', () => {
  it('its inside is the dark theme whatever the app\'s: the dock is black in both', () => { const d = document.createElement('div'); d.innerHTML = dock({ bots: BOTS.slice(0, 2) }); expect(d.querySelector('[data-kit~="Dock"]')?.getAttribute('data-theme')).toBe('dark'); });
  it('a shape written again changes nothing: only what differs is written', async () => {
    const { placeDock } = await import('./behaviour'), { notchShape } = await import('./shape');
    const d = document.createElement('div'); d.innerHTML = '<div class="k7-dock__row"></div>';
    const items = [document.createElement('b'), document.createElement('b')], sh = notchShape({ kind: 'row', n: 2 });
    placeDock(d, sh, items);
    const writes = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');
    placeDock(d, sh, items);
    expect(writes).not.toHaveBeenCalled();
  });
});
