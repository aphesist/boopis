// @vitest-environment jsdom
/* Button: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and states. Scene: its
   behaviour in jsdom, keys and clicks to events and ARIA. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '../index';
import { contract } from './button';
import { wireActions } from './behaviour';
import { morph } from '../../../core/morph';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
const EX: Parameters<typeof kit.html.button>[0] = { label: 'Allow' };
beforeEach(() => { document.body.replaceChildren(); });

describe('story: Button', () => {
  it('draws the component its contract names (data-kit="Button")', () => {
    const el = put(kit.button(EX));
    expect(el.matches('[data-kit~="Button"]') || !!el.querySelector('[data-kit~="Button"]')).toBe(true);
    expect(contract.name).toBe('Button');
  });
  it('draws its variant and size as data, 36 and secondary unless said', () => {
    const b = put(kit.button({ label: 'Allow' }));
    expect([b.dataset['variant'], b.dataset['size']]).toEqual(['secondary', '36']);
    const p = put(kit.button({ label: 'Allow', variant: 'primary', size: 28 }));
    expect([p.dataset['variant'], p.dataset['size']]).toEqual(['primary', '28']);
  });
  it('a split is a primary with its own menu half, named', () => {
    const s = put(kit.button({ label: 'Commit', variant: 'split', menuLabel: 'Commit options' }));
    const halves = s.querySelectorAll('button');
    expect(halves.length).toBe(2);
    expect(halves[1]?.getAttribute('aria-haspopup')).toBe('menu');
    expect(halves[1]?.getAttribute('aria-label')).toBe('Commit options');
  });
});

describe('scene: Button', () => {
  it('a hold commits after --dur-hold, and a release before it does nothing', () => {
    vi.useFakeTimers();
    const b = put(kit.button({ label: 'Hold to allow once', hold: true }));
    let n = 0; b.addEventListener('ui:commit', () => { n++; });
    b.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
    vi.advanceTimersByTime(500); b.dispatchEvent(new PointerEvent('pointerup'));
    vi.advanceTimersByTime(1000);
    expect(n).toBe(0);
    b.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
    expect(b.hasAttribute('data-holding')).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(n).toBe(1);
    expect(b.hasAttribute('data-held')).toBe(true);
    vi.useRealTimers();
  });
  it('a hold that committed stays held while it stands: a second hold on the same control commits nothing', () => {
    vi.useFakeTimers();
    const b = put(kit.button({ label: 'Hold to allow once', hold: true }));
    let n = 0; b.addEventListener('ui:commit', () => { n++; });
    for (let k = 0; k < 2; k++) { b.dispatchEvent(new PointerEvent('pointerdown', { button: 0 })); vi.advanceTimersByTime(1100); b.dispatchEvent(new PointerEvent('pointerup')); }
    for (let k = 0; k < 2; k++) b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(n, 'no double approval').toBe(1);
    vi.useRealTimers();
  });
  it('a hold drawn again in place after its commit (a view\'s morph) is ready again: to a new label, and to the same one', () => {
    vi.useFakeTimers();
    const card = (label: string): string => '<div>' + kit.html.chip({ label, variant: 'answer', hold: true, attrs: { 'data-value': 'retry' } }) + '</div>';
    const box = document.createElement('div'); document.body.replaceChildren(box);
    morph(box, card('Hold to build this team')); kit.wire(box);
    const chip = box.querySelector<HTMLElement>('[data-value="retry"]') as HTMLElement;
    let n = 0; box.addEventListener('ui:commit', () => { n++; });
    const holdIt = (): void => { chip.dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true })); vi.advanceTimersByTime(1100); chip.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); };
    holdIt(); expect(n).toBe(1);
    morph(box, card('Hold to try again')); kit.wire(box);
    expect(box.querySelector('[data-value="retry"]'), 'the same element, patched').toBe(chip);
    expect(chip.textContent).toContain('Hold to try again');
    holdIt(); expect(n, 'a new label: held again').toBe(2);
    morph(box, card('Hold to try again')); kit.wire(box);
    holdIt(); expect(n, 'the same label drawn again: held again').toBe(3);
    /* Enter twice, after a redraw, says its own words and puts them back */
    morph(box, card('Hold to try again')); kit.wire(box);
    chip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(chip.textContent).toContain('Press again to confirm');
    vi.advanceTimersByTime(4100);
    expect(chip.textContent).toContain('Hold to try again');
    vi.useRealTimers();
  });
  it('from the keyboard Enter twice confirms, the first press saying so', () => {
    const b = put(kit.button({ label: 'Hold to allow once', hold: true }));
    let n = 0; b.addEventListener('ui:commit', () => { n++; });
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(b.hasAttribute('data-armed')).toBe(true);
    expect(b.textContent).toContain('Press again to confirm');
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(n).toBe(1);
  });
  it('an aria-disabled hold keeps its focus but never fires: not by Enter twice, not by holding', () => {
    vi.useFakeTimers();
    const b = put(kit.button({ label: 'Hold to apply', hold: true }));
    b.setAttribute('aria-disabled', 'true');
    let n = 0; b.addEventListener('ui:commit', () => { n++; });
    for (let k = 0; k < 2; k++) b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    b.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }));
    vi.advanceTimersByTime(1500);
    expect([n, b.hasAttribute('data-armed'), b.hasAttribute('data-holding')]).toEqual([0, false, false]);
    vi.useRealTimers();
  });
});

describe('story: Button, the rule (docs/kit/RULES.md section 8)', () => {
  const css = readFileSync(join(__dirname, 'button.css'), 'utf8');
  it('never shrinks below its label and padding: the Button\'s own CSS says so, so no container can', () => {
    expect(css).toMatch(/\.k7-btn \{[^}]*min-width: max-content/);
  });
  it('Actions draws the buttons together, equal columns by CSS, a column when asked', () => {
    const g = put(kit.actions({ buttonsHTML: kit.html.button({ label: 'Use Gemini' }) + kit.html.button({ label: 'Use the free models' }) }));
    expect(g.matches('.k7-acts[data-kit-part~="Actions"]')).toBe(true);
    expect(g.querySelectorAll('[data-kit~="Button"]').length).toBe(2);
    expect(g.hasAttribute('data-column')).toBe(false);
    expect(css).toMatch(/\.k7-acts \{[^}]*grid-auto-flow: column; grid-auto-columns: 1fr/);
    expect(put(kit.actions({ buttonsHTML: '', column: true })).hasAttribute('data-column')).toBe(true);
  });
});

/** markup into the page, not wired by the kit: the test wires it itself */
const bare = (html: string): HTMLElement => { const t = document.createElement('template'); t.innerHTML = html; const el = t.content.firstElementChild as HTMLElement; document.body.replaceChildren(el); return el; };
describe('scene: Button, Actions', () => {
  it('stacks when the row overflows, and goes back to a row when there is room', () => {
    const g = bare(kit.html.actions({ buttonsHTML: kit.html.button({ label: 'A' }) + kit.html.button({ label: 'B' }) }));
    let natural = 400;
    const ro: Array<() => void> = [];
    const host = g.parentElement as HTMLElement;
    Object.defineProperty(host, 'clientWidth', { get: () => 200, configurable: true });
    g.getBoundingClientRect = () => ({ width: natural }) as DOMRect;
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { ro.push(cb); } observe(): void { /* the test calls it */ } });
    wireActions(g);
    expect(g.hasAttribute('data-stack')).toBe(true);
    natural = 150; ro[0]?.();
    expect(g.hasAttribute('data-stack')).toBe(false);
    vi.unstubAllGlobals();
  });
  it('a column the caller draws is never measured', () => {
    const g = bare(kit.html.actions({ buttonsHTML: kit.html.button({ label: 'A' }) + kit.html.button({ label: 'B' }), column: true }));
    g.getBoundingClientRect = () => ({ width: 400 }) as DOMRect;
    Object.defineProperty(g.parentElement, 'clientWidth', { get: () => 200, configurable: true });
    wireActions(g);
    expect(g.hasAttribute('data-stack')).toBe(false);
  });
});

describe('contract: the press (owner Q-9 A2, 4 Dec): Button, Chip, IconButton, Tiles', () => {
  it('each presses over --dur-1 (120 ms) for a pointer, a key and a touch alike: no hover rule changes the press\'s time', () => {
    const tok = readFileSync(join(__dirname, '..', '..', '..', 'styles', 'tokens.v7.css'), 'utf8');
    expect(/\s--dur-1: 120ms;/.test(tok)).toBe(true);
    for (const [file, cls, scale] of [['button/button.css', 'k7-btn', '.96'], ['chip/chip.css', 'k7-chip', '.96'], ['icon-button/icon-button.css', 'k7-ib', '.96'], ['tiles/tiles.css', 'k7-tiles__lab', '.98']] as const) {
      const css = readFileSync(join(__dirname, '..', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(css, file).toMatch(new RegExp('\\.' + cls + ' \\{[^}]*transform var\\(--dur-1\\) var\\(--ease-sharp\\)'));
      expect(css, file).toMatch(new RegExp('\\.' + cls + '(:not\\(:disabled(, \\[aria-disabled="true"\\])?\\))?:active \\{ transform: scale\\(' + scale.replace('.', '\\.') + '\\); \\}'));
      expect(css, file).not.toContain('--dur-press');
      for (const m of css.matchAll(new RegExp('\\.' + cls + '[^{,]*:hover[^{]*\\{([^}]*)\\}', 'g'))) expect(m[1] ?? '', file + ' hover').not.toMatch(/transition-duration: (?!var\(--dur-1\))/);
    }
  });
});

describe('story: a busy Button', () => {
  const css = ['../button/button.css', '../swatches/swatches.css'].map((f) => readFileSync(join(__dirname, f), 'utf8')).join('\n');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: (m[1] ?? '').trim(), body: m[2] ?? '' }));
  it('keeps its words and its own colours: no rule for what cannot be pressed greys it, and none hides its label', () => {
    const grey = rules.filter((r) => /\.k7-btn[^,]*\[aria-disabled="true"\]/.test(r.sel) && !/:not\(:disabled, \[aria-disabled/.test(r.sel) && /(^|[; ])color:|background:/.test(r.body));
    expect(grey.filter((r) => !r.sel.includes(':not([data-busy])')).map((r) => r.sel)).toEqual([]);
    expect(rules.filter((r) => r.sel.includes('[data-busy]') && /opacity:\s*0\b/.test(r.body)).map((r) => r.sel)).toEqual([]);
    expect(css).toContain('border: var(--focus-w) solid currentColor');
  });
  it('one that cannot be pressed does not light up under the pointer', () => {
    const hover = rules.filter((r) => /\.k7-btn/.test(r.sel) && r.sel.includes(':hover'));
    expect(hover.length).toBeGreaterThan(3);
    expect(hover.filter((r) => !r.sel.includes('[aria-disabled="true"]')).map((r) => r.sel)).toEqual([]);
  });
  it('says so to a screen reader, and is itself again after', () => {
    const b = kit.button({ label: 'Create' });
    kit.setBusy(b, true);
    expect([b.getAttribute('aria-busy'), b.getAttribute('aria-disabled'), b.textContent]).toEqual(['true', 'true', 'Create']);
    kit.setBusy(b, false);
    expect(b.hasAttribute('aria-busy') || b.hasAttribute('aria-disabled')).toBe(false);
  });
});
