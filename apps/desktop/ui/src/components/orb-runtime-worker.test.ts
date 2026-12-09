// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { installShim } from './orb-worker/shim';
import { installOrbRuntime } from './orb-runtime';

/* In the orb worker `document` is a shim and there is no layout: a fit out of view must repaint at once, as before the page's
   wait-for-view path, or a still orb fitted while hidden stays blank when it shows. */
describe('an orb resized out of view, in the worker', () => {
  it('repaints a still orb at once, so it is drawn when it comes into view', () => {
    installShim({ dpr: 1, reduced: false, dark: false });
    const calls: string[] = [];
    class Orb extends (globalThis as unknown as { HTMLElement: typeof HTMLElement }).HTMLElement {
      _cw = 0; _static = true; _visible = false; _sig: unknown = [1]; target = 0;
      _fit(): void { calls.push('fit'); this._cw = this.target; }
      _update(): void { calls.push('draw'); }
    }
    customElements.define('orb-avatar', Orb as unknown as CustomElementConstructor);
    expect(installOrbRuntime()).toBe(true);
    const o = new Orb();
    (o as unknown as { isConnected: boolean }).isConnected = true;
    o.target = 40;
    expect(() => o._fit()).not.toThrow();
    expect(calls).toEqual(['fit', 'draw']);
    o._visible = true;                       /* it scrolls in: nothing is left to draw */
    expect(calls).toEqual(['fit', 'draw']);
  });
});
