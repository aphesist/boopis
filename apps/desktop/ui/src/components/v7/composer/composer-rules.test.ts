import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '../index';
import { wireListening } from './listening';

let c: HTMLElement, t: HTMLElement;
const mic = (): HTMLButtonElement => c.querySelector('[data-mic]') as HTMLButtonElement;
const caret = (n: Node, at: number): void => { getSelection()?.collapse(n, at); };
const write = (words: string, at = words.length): void => { t.textContent = words; caret(t.firstChild as Node, at); t.dispatchEvent(new Event('input', { bubbles: true })); };
const menu = (): Element | null => document.querySelector('.k7-menu[data-floating].is-in, .k7-menu[data-floating]');
const NINA = kit.html.inlineChip({ kind: 'mention', bot: { id: 'nina', name: 'nina' }, words: '@nina' });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  c = kit.composer({ kind: 'bot', hears: 'nina' }); document.body.replaceChildren(c);
  t = c.querySelector('.k7-composer__text') as HTMLElement; t.focus();
});
afterEach(async () => { kit.closeMenu(); await vi.advanceTimersByTimeAsync(300); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('a composer\'s chips and marks', () => {
  const chips = (text: string): { at: number; text: string; html: string }[] => [...text.matchAll(/@nina\b/g)].map((m) => ({ at: m.index, text: m[0], html: NINA }));
  it('a mention the caret still stands in, or right after, stays words; it is a chip once something follows', () => {
    for (const at of [7, 9]) { write('ask @nina', at); kit.composerChips(t, chips); expect(t.querySelector('.k7-chip-in, .k7-mention'), String(at)).toBeNull(); }
    write('ask @nina '); kit.composerChips(t, chips);
    expect(t.querySelectorAll('[contenteditable="false"]')).toHaveLength(1);
    expect(t.textContent).toBe('ask @nina ');
  });
  it('a chip is made where it stands, in the page: its orb is never built elsewhere and moved in', () => {
    const born: boolean[] = [];
    class Orb extends HTMLElement { connectedCallback(): void { born.push(t.contains(this)); } constructor() { super(); born.push(this.ownerDocument === document); } }
    customElements.define('orb-avatar', Orb);
    const made = vi.spyOn(document, 'createElement');
    kit.composerInsertChip(c, NINA);
    write('ask @nina '); kit.composerChips(t, chips);
    expect(born.length).toBeGreaterThan(0);
    expect(born).not.toContain(false);
    expect(made.mock.calls.map(([n]) => String(n)), 'no template to move it from').not.toContain('template');
  });
  it('a reading that crosses a chip is not drawn, and the text stays as it is', () => {
    kit.composerInsertChip(c, NINA);
    const text = t.textContent ?? '';
    kit.composerMarks(c, () => [{ at: 0, text }]);
    expect(t.querySelector('.k7-mark')).toBeNull();
    expect(t.textContent).toBe(text);
  });
  it('marks drawn while the focus is elsewhere set no selection in the text, which would take the focus there', () => {
    write('use auto margins'); (document.activeElement as HTMLElement).blur();
    const range = vi.spyOn(Selection.prototype, 'addRange');
    kit.composerMarks(c, () => [{ at: 4, text: 'auto' }]);
    expect(t.querySelector('.k7-mark')?.textContent).toBe('auto');
    expect(range).not.toHaveBeenCalled();
  });
});

describe('a composer\'s "@" list', () => {
  it('is placed against the box, which is no control: no aria-expanded is left on it, open or closed', async () => {
    kit.mentions(c, { label: 'Members', entries: () => [{ value: 'nina', label: 'nina' }] });
    write('@'); await vi.advanceTimersByTimeAsync(10);
    expect(menu()).not.toBeNull();
    const box = document.querySelector('.k7-composer__box');
    expect(box?.hasAttribute('aria-expanded')).toBe(false);
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(300);
    expect([menu(), box?.hasAttribute('aria-expanded')]).toEqual([null, false]);
  });
  it('an answer that comes late for other letters is dropped', async () => {
    const answers: Array<(r: { value: string; label: string }[]) => void> = [];
    kit.mentions(c, { trigger: '/', label: 'Commands', entries: () => [], query: () => new Promise((r) => { answers.push(r); }) });
    write('/c'); write('/cl');
    answers[1]?.([{ value: 'clear', label: 'clear' }]); await vi.advanceTimersByTimeAsync(0);
    answers[0]?.([{ value: 'compact', label: 'compact' }]); await vi.advanceTimersByTimeAsync(0);
    const drawn = [...document.querySelectorAll('.k7-menu[data-floating]')].map((m) => m.textContent).join('|');
    expect(drawn).toContain('clear');
    expect(drawn).not.toContain('compact');
  });
  it('goes when the focus leaves both the text and the list', async () => {
    kit.mentions(c, { label: 'Members', entries: () => [{ value: 'nina', label: 'nina' }] });
    const away = document.createElement('button'); document.body.append(away);
    write('@'); await vi.advanceTimersByTimeAsync(10);
    away.focus(); await vi.advanceTimersByTimeAsync(400);
    expect(menu()).toBeNull();
  });
});

describe('a composer\'s dictation', () => {
  it('last words that come after the mic is off move the caret only from the end of what they replace', () => {
    write('Tell them. '); mic().click();
    kit.composerDictation(c, { kind: 'listening' }); kit.composerDictation(c, { kind: 'partial', text: 'ship it' });
    mic().click();
    caret(t.firstChild as Node, 4);
    kit.composerDictation(c, { kind: 'final', text: 'ship it today' });
    const sel = getSelection(), r = document.createRange();
    r.setStart(t, 0); r.setEnd(sel?.anchorNode as Node, sel?.anchorOffset ?? 0);
    expect([t.textContent, r.toString()]).toEqual(['Tell them. ship it today', 'Tell']);
  });
  it('a report that comes while the press is still starting it opens the new dictation\'s words', () => {
    mic().click(); kit.composerDictation(c, { kind: 'partial', text: 'one' }); mic().click();
    c.addEventListener('ui:dictate', () => { kit.composerDictation(c, { kind: 'listening' }); }, { once: true });
    mic().click();
    kit.composerDictation(c, { kind: 'partial', text: 'two' });
    expect(t.textContent).toBe('one two');
  });
  it('a press on × or ✓ leaves the focus in the text', () => {
    for (const b of c.querySelectorAll('[data-listen]')) {
      const e = new PointerEvent('pointerdown', { bubbles: true, cancelable: true }); b.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
    }
    expect(c.querySelectorAll('[data-listen]')).toHaveLength(2);
  });
  it('a word heard in a pane that is not shown plays no entrance, which would play when the pane comes back', () => {
    const fresh = (): boolean => { const l = wireListening(c); l?.start(); l?.words('ship'); const w = c.querySelector('.k7-composer__word')?.hasAttribute('data-new') ?? false; l?.stop(); return w; };
    expect(fresh()).toBe(true);
    const pane = document.createElement('div'); pane.className = 'hx-view'; document.body.append(pane); pane.append(c);
    expect(fresh()).toBe(false);
  });
  it('once stopped, a frame of the wave that was already asked for draws nothing', () => {
    const drawn = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: () => drawn, set: () => true }) as unknown as RenderingContext);
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 200, height: 24 } as DOMRect);
    const l = wireListening(c); l?.start(); l?.level(100);
    vi.advanceTimersByTime(5); expect(drawn).toHaveBeenCalled();
    l?.level(100); l?.stop(); drawn.mockClear();
    vi.advanceTimersByTime(50); expect(drawn).not.toHaveBeenCalled();
  });
});
