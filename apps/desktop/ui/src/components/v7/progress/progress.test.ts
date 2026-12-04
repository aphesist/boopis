// @vitest-environment jsdom
/* Progress: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and ARIA, the value clamped.
   Scene: the setter patching in place, and the indeterminate run playing only while the bar is seen. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '../index';
import { contract, progressValue } from './progress';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
const barOf = (el: HTMLElement): HTMLElement => el.querySelector<HTMLElement>('[role="progressbar"]') as HTMLElement;
const fillOf = (el: HTMLElement): string => el.querySelector<HTMLElement>('.k7-progress__fill')?.style.getPropertyValue('--pg-v') ?? '';
const aria = (el: HTMLElement): Array<string | null> => ['aria-valuenow', 'aria-valuemin', 'aria-valuemax', 'aria-busy'].map((k) => barOf(el).getAttribute(k));
const CSS = readFileSync(join(__dirname, 'progress.css'), 'utf8');

/* jsdom has no IntersectionObserver: this one records what it watches, and a test says when a bar is seen */
class FakeIO {
  static last: FakeIO | null = null;
  watched = new Set<Element>();
  constructor(private cb: IntersectionObserverCallback) { FakeIO.last = this; }
  observe(el: Element): void { this.watched.add(el); }
  unobserve(el: Element): void { this.watched.delete(el); }
  disconnect(): void { this.watched.clear(); }
  see(el: Element, on: boolean): void { this.cb([{ target: el, isIntersecting: on } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
}
beforeEach(() => { document.body.replaceChildren(); vi.stubGlobal('IntersectionObserver', FakeIO); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('story: Progress', () => {
  it('draws the component its contract names (data-kit="Progress"), a named progressbar with its percent', () => {
    const el = put(kit.progress({ label: 'Downloading the model', value: 0.625 }));
    expect(el.matches('[data-kit~="Progress"]')).toBe(true);
    expect(contract.name).toBe('Progress');
    expect(barOf(el).getAttribute('aria-label')).toBe('Downloading the model');
    expect(aria(el)).toEqual(['62', '0', '100', null]);
    expect(fillOf(el)).toBe('0.625');
    expect(el.hasAttribute('data-indeterminate')).toBe(false);
  });
  it('takes the host\'s bytes (read of total), as the first run reports them', () => {
    expect(aria(put(kit.progress({ label: 'x', value: { read: 62, total: 100 } })))).toEqual(['62', '0', '100', null]);
  });
  it('with no value it is indeterminate: busy, no valuenow, min or max', () => {
    for (const value of [undefined, null, { read: 3, total: null }, { read: null, total: 10 }]) {
      const el = put(kit.progress({ label: 'x', value }));
      expect(el.hasAttribute('data-indeterminate')).toBe(true);
      expect(aria(el)).toEqual([null, null, null, 'true']);
      expect(fillOf(el)).toBe('');
    }
  });
  it('clamps to 0..1; a total of 0 or a value that is not a number is unknown', () => {
    expect([-0.5, 0, 0.5, 1, 7, NaN, Infinity].map((v) => progressValue(v))).toEqual([0, 0, 0.5, 1, 1, null, null]);
    expect([{ read: 150, total: 100 }, { read: -1, total: 100 }, { read: 5, total: 0 }].map(progressValue)).toEqual([1, 0, null]);
    expect(aria(put(kit.progress({ label: 'x', value: 0.999 })))[0]).toBe('99');
  });
  it('is named by visible words instead when given their id (label then optional), and holds the caller\'s caption, with no words of its own', () => {
    const el = put(kit.progress({ labelledBy: 'dl-head', value: 0.1, caption: '<b>10%</b>' }));
    expect([barOf(el).getAttribute('aria-labelledby'), barOf(el).hasAttribute('aria-label')]).toEqual(['dl-head', false]);
    const cap = el.querySelector<HTMLElement>('[data-kit-part="Caption"]');
    expect([cap?.textContent, cap?.children.length]).toEqual(['<b>10%</b>', 0]);   /* caption is text, escaped */
    expect(barOf(el).getAttribute('aria-describedby')).toBe(cap?.id);
    expect(cap?.id).toMatch(/^k7-pg-cap-/);
    const trusted = put(kit.progress({ label: 'x', value: 0.1, captionHTML: '<b>10%</b>' }));
    expect(trusted.querySelector('[data-kit-part="Caption"] b')?.textContent).toBe('10%');
    const bare = put(kit.progress({ label: 'x', value: 0.1 }));
    expect([bare.textContent, barOf(bare).hasAttribute('aria-describedby')]).toEqual(['', false]);
  });
  it('its look: the fill scales from the start edge on a curve that never passes its end; only transform and opacity move', () => {
    expect(CSS).toMatch(/\.k7-progress__fill \{[^}]*transform: scaleX\(var\(--pg-v, 0\)\); transform-origin: 0 50%; transition: transform var\(--dur-3\) var\(--ease-sharp\)/);
    expect(CSS).not.toMatch(/transition:[^;]*(width|left|right)/);
    for (const m of CSS.matchAll(/@keyframes [\w-]+ \{([^@]*?)\}\s*(?=@|\.|\/\*|$)/g)) expect(m[1]).not.toMatch(/\b(width|left|right|margin)\s*:/);
    expect(CSS).toContain('background: var(--accent)');
  });
});

describe('scene: Progress', () => {
  it('kit.setProgress moves the drawn bar in place: the same nodes, its value and ARIA patched', () => {
    const el = put(kit.progress({ label: 'x', value: 0.1 })), bar = barOf(el);
    kit.setProgress(el, { read: 30, total: 40 });
    expect(barOf(el)).toBe(bar);
    expect([fillOf(el), ...aria(el)]).toEqual(['0.75', '75', '0', '100', null]);
    kit.setProgress(bar, 3);   /* any node inside it will do */
    expect(fillOf(el)).toBe('1');
  });
  it('goes indeterminate and back', () => {
    const el = put(kit.progress({ label: 'x', value: 0.4 }));
    kit.setProgress(el, null);
    expect([el.hasAttribute('data-indeterminate'), fillOf(el), ...aria(el)]).toEqual([true, '', null, null, null, 'true']);
    kit.setProgress(el, 0.5);
    expect([el.hasAttribute('data-indeterminate'), fillOf(el), ...aria(el)]).toEqual([false, '0.5', '50', '0', '100', null]);
  });
  it('a value lower than the one shown moves at once (data-jump); a rise animates again', () => {
    const el = put(kit.progress({ label: 'x', value: 0.8 }));
    kit.setProgress(el, 0.2);
    expect(el.hasAttribute('data-jump')).toBe(true);
    kit.setProgress(el, 0.3);
    expect(el.hasAttribute('data-jump')).toBe(false);
    expect(CSS).toContain('.k7-progress[data-jump] .k7-progress__fill { transition: none; }');
  });
  it('an unknown spell drops the fill at once, so the next value rises from 0 and never slides back from a half-shrunk fill', () => {
    const el = put(kit.progress({ label: 'x', value: 0.9 }));
    kit.setProgress(el, null);
    expect([el.hasAttribute('data-jump'), fillOf(el)]).toEqual([true, '']);
    kit.setProgress(el, 0.4);
    expect([el.hasAttribute('data-jump'), fillOf(el)]).toEqual([false, '0.4']);
  });
  it('writes the caption as text, making the slot when the bar was drawn without one', () => {
    const el = put(kit.progress({ label: 'x', value: 0 }));
    kit.setProgress(el, 0.62, '<i>62%</i>');
    const cap = el.querySelector<HTMLElement>('[data-kit-part="Caption"]');
    expect([cap?.textContent, cap?.children.length]).toEqual(['<i>62%</i>', 0]);
    expect(barOf(el).getAttribute('aria-describedby')).toBe(cap?.id);
    kit.setProgress(el, 0.7);
    expect(cap?.textContent).toBe('<i>62%</i>');
  });
  it('the indeterminate run plays only while the bar is seen, and stops when it is hidden or gets a value', () => {
    const el = put(kit.progress({ label: 'x' }));
    const io = FakeIO.last as FakeIO;
    expect(io.watched.has(el)).toBe(true);
    expect(el.hasAttribute('data-run')).toBe(false);   /* nothing runs before the bar is known to be on screen */
    io.see(el, true);
    expect(el.hasAttribute('data-run')).toBe(true);
    io.see(el, false);   /* display: none, the hidden attribute, scrolled away or removed */
    expect(el.hasAttribute('data-run')).toBe(false);
    io.see(el, true);
    kit.setProgress(el, 0.5);
    expect([el.hasAttribute('data-run'), io.watched.has(el)]).toEqual([false, false]);
    io.see(el, true);   /* a late report for a bar that now has a value starts nothing */
    expect(el.hasAttribute('data-run')).toBe(false);
  });
  it('a bar with a value is never watched, and every loop in its look waits for data-run', () => {
    const el = put(kit.progress({ label: 'x', value: 0.2 }));
    expect(FakeIO.last?.watched.has(el) ?? false).toBe(false);
    const loops = [...CSS.matchAll(/([^{}]+)\{[^}]*animation:[^}]*infinite/g)].map((m) => (m[1] ?? '').trim());
    expect(loops.length).toBe(2);
    for (const sel of loops) expect(sel).toContain('[data-indeterminate][data-run]');
  });
  it('reduced motion breathes the whole track (opacity only), never a frozen bar and never travel', () => {
    const rm = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? '';
    expect(rm).toContain('transform: none');
    expect(rm).toMatch(/animation: k7-progress-calm var\(--dur-breathe\) var\(--ease-io\) infinite/);
    expect(/@keyframes k7-progress-calm \{([^@]*)\}\s*\n/.exec(CSS)?.[1]).not.toContain('transform');
  });
});
