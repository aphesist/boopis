// @vitest-environment jsdom
/* dialogPresence (L-dialogs-1, R4): card and ::backdrop enter together by @starting-style (or from the closed look where an engine has
   none), leave by the same transition, and close() runs only once the exit has ended; a dialog opened again on its way out turns back. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFrames, frames } from '../../../test/fake-frame';

type Mod = typeof import('./presence');
let m: Mod;
const CSS = readFileSync(join(__dirname, 'dialog.css'), 'utf8');
async function load(starts: boolean): Promise<void> {
  vi.stubGlobal('CSSStartingStyleRule', starts ? class {} : undefined);
  vi.resetModules();
  m = await import('./presence');
}
beforeEach(() => {
  fakeFrames();
  /* jsdom's dialog has no top layer: showModal and close only set and clear `open` and fire close */
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value(this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value(this: HTMLDialogElement, v?: string) { if (v !== undefined) this.returnValue = v; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); document.body.replaceChildren(); });
const dlg = (): HTMLDialogElement => { const d = document.createElement('dialog'); d.style.transitionDuration = '592ms'; document.body.append(d); return d; };
const ended = (d: HTMLDialogElement, prop = 'opacity', pseudo = ''): void => {
  d.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName: prop, pseudoElement: pseudo }));
};

describe('dialogPresence', () => {
  it('styles the card and its backdrop as one motion: in by @starting-style from scale .97 and opacity 0, out the same way', () => {
    expect(CSS).toContain('dialog[data-presence] { transition: opacity var(--dur-motion) var(--ease-motion), scale var(--dur-motion) var(--ease-motion); }');
    expect(CSS).toContain('dialog[data-presence]::backdrop { transition: opacity var(--dur-motion) var(--ease-motion); }');
    expect(CSS).toMatch(/@starting-style \{\s*dialog\[data-presence\]\[open\] \{ opacity: 0; scale: \.97; \}\s*dialog\[data-presence\]\[open\]::backdrop \{ opacity: 0; \}/);
    expect(CSS).toContain('dialog[data-presence][data-leaving] { opacity: 0; scale: .97; }');
    expect(CSS).toContain('dialog[data-presence] .k7-dialog { animation: none; }');
    expect(CSS).toMatch(/prefers-reduced-motion: reduce\)[\s\S]*transition: opacity var\(--dur-dip\) linear/);
  });
  it('where the CPU paints the window the two fade over the dip, and nothing scales', () => {
    expect(CSS).toContain(':root:not([data-moves="full"]) dialog[data-presence], :root:not([data-moves="full"]) dialog[data-presence]::backdrop { transition: opacity var(--dur-dip) linear; }');
    expect(CSS).toContain(':root:not([data-moves="full"]) dialog[data-presence][data-leaving] { scale: none; }');
  });
  it('opens at once where @starting-style is drawn', async () => {
    await load(true);
    const d = dlg();
    m.openDialog(d);
    expect(d.matches('[open][data-presence]:not([data-leaving])')).toBe(true);
  });
  it('elsewhere it opens from the closed look and lets it go once that look has been computed', async () => {
    await load(false);
    const d = dlg();
    m.openDialog(d);
    expect(d.matches('[open][data-presence][data-leaving]')).toBe(true);
    await frames(1);
    expect(d.hasAttribute('data-leaving')).toBe(false);
  });
  it('closes only once its exit has ended (R4), with its value; the backdrop\'s and other properties\' ends do not count', async () => {
    await load(true);
    const d = dlg();
    m.openDialog(d);
    const shut = m.closeDialog(d, 'done');
    expect(d.matches('[open][data-leaving]')).toBe(true);
    await frames(1);
    ended(d, 'scale'); ended(d, 'opacity', '::backdrop');
    expect(d.open).toBe(true);
    ended(d);
    await expect(shut).resolves.toBe(true);
    expect([d.open, d.returnValue, d.hasAttribute('data-leaving')]).toEqual([false, 'done', false]);
  });
  it('closes after the transition\'s own time when no end is reported', async () => {
    await load(true);
    vi.useFakeTimers();
    const d = dlg();
    m.openDialog(d);
    const shut = m.closeDialog(d);
    await frames(1);
    vi.advanceTimersByTime(600);
    expect(d.open).toBe(true);
    vi.advanceTimersByTime(60);
    await expect(shut).resolves.toBe(true);
    expect(d.open).toBe(false);
  });
  it('opened again on its way out, it turns back from where it is and stays open', async () => {
    await load(true);
    const d = dlg();
    m.openDialog(d);
    const shut = m.closeDialog(d);
    expect(m.closeDialog(d)).toBe(shut);
    m.openDialog(d);
    await expect(shut).resolves.toBe(false);
    ended(d);
    expect(d.matches('[open]:not([data-leaving])')).toBe(true);
  });
  it('Esc runs the same exit instead of closing at once', async () => {
    await load(true);
    const d = dlg();
    m.openDialog(d);
    const esc = new Event('cancel', { cancelable: true });
    d.dispatchEvent(esc);
    expect([esc.defaultPrevented, d.open, d.hasAttribute('data-leaving')]).toEqual([true, true, true]);
    ended(d);
    expect(d.open).toBe(false);
  });
});
