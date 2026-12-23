// @vitest-environment jsdom
/* The standard motion (L-motion-11, owner Q-3): the three spring tokens follow Apple's model, the root's data-motion swaps the standard
   one, and the script helper reads the same tokens. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shake, standardMotion, standardMove } from './motion';

const SHEET = readFileSync(join(__dirname, '..', '..', 'styles', 'tokens.v7.css'), 'utf8');
const token = (name: string): string => new RegExp('\\s' + name + ': ([^;]+);').exec(SHEET)?.[1] ?? '';
/* a unit step of Apple's spring (WWDC23): mass 1, stiffness (2π/d)², damping 4π(1 − bounce)/d */
function spring(d: number, bounce: number): (t: number) => number {
  const w = 2 * Math.PI / d, z = 1 - bounce;
  if (z >= 1) return (t) => 1 - (1 + w * t) * Math.exp(-w * t);
  const wd = w * Math.sqrt(1 - z * z);
  return (t) => 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
}

describe('the standard motion', () => {
  it.each([['smooth', 0, 592], ['snappy', 0.15, 539], ['bouncy', 0.3, 557]] as const)('%s: Apple\'s 0.5 s spring, bounce %s, over %i ms, as linear()', (name, bounce, ms) => {
    expect(token('--dur-' + name)).toBe(String(ms) + 'ms');
    const curve = token('--ease-' + name);
    expect(curve).toMatch(/^linear\(0, .*, 1\)$/);
    const f = spring(0.5, bounce);
    for (const p of curve.slice(7, -1).split(', ').slice(1, -1)) {
      const [y, at] = p.split(' ');
      expect(Number(y), name + ' at ' + String(at)).toBeCloseTo(f(parseFloat(at ?? '0') / 100 * ms / 1000), 2);
    }
  });
  it('is Smooth by default; the root\'s data-motion swaps it on every v7 root; reduced motion cuts all three', () => {
    expect([token('--ease-motion'), token('--dur-motion')]).toEqual(['var(--ease-smooth)', 'var(--dur-smooth)']);
    for (const k of ['snappy', 'bouncy']) expect(SHEET).toContain(`[data-motion="${k}"] [data-ui="v7"], [data-ui="v7"][data-motion="${k}"] { --ease-motion: var(--ease-${k}); --dur-motion: var(--dur-${k}); }`);
    expect(/prefers-reduced-motion[\s\S]*--dur-smooth: 1ms; --dur-snappy: 1ms; --dur-bouncy: 1ms;/.test(SHEET)).toBe(true);
  });
  it('gives a script the curve and the duration the stylesheet uses', () => {
    document.body.style.setProperty('--ease-motion', 'linear(0, 0.5 40%, 1)');
    document.body.style.setProperty('--dur-motion', '539ms');
    expect(standardMotion()).toEqual({ easing: 'linear(0, 0.5 40%, 1)', duration: 539 });
    document.body.style.setProperty('--dur-motion', '.5s');
    expect(standardMotion().duration).toBe(500);
  });
  it('moves by keyframes on the standard motion, and under reduced motion fades in over --dur-dip instead (R10)', () => {
    const calls: unknown[] = [];
    const el = document.createElement('i');
    document.body.append(el);
    Object.assign(el, { animate: (k: Keyframe[], o: KeyframeAnimationOptions) => { calls.push([k, o]); return { pause: () => undefined }; } });
    document.body.style.setProperty('--ease-motion', 'linear(0, 1)'); document.body.style.setProperty('--dur-motion', '592ms'); document.body.style.setProperty('--dur-dip', '160ms');
    standardMove(el, [{ transform: 'translateX(4px)' }, { transform: 'none' }]);
    const mm = window.matchMedia;
    Object.assign(window, { matchMedia: (q: string) => ({ matches: q.includes('reduce') }) });
    try { standardMove(el, [{ transform: 'translateX(4px)' }, { transform: 'none' }]); } finally { Object.assign(window, { matchMedia: mm }); }
    expect(calls).toEqual([[[{ transform: 'translateX(4px)' }, { transform: 'none' }], { easing: 'linear(0, 1)', duration: 592 }], [[{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'linear' }]]);
  });
});

describe('the wrong-entry shake (L-motion-13, q9-shake)', () => {
  const EASE = 'linear(0, -1, 0.5, 0)';
  const runs: Array<[Element, Keyframe[], KeyframeAnimationOptions]> = [];
  let reduce = false;
  const record = function (this: Element, k: Keyframe[], o: KeyframeAnimationOptions) { runs.push([this, k, o]); return { cancel: vi.fn(), finished: new Promise(() => undefined) } as unknown as Animation; } as Element['animate'];
  beforeEach(() => {
    runs.length = 0;
    document.documentElement.style.setProperty('--dur-shake', '500ms');
    document.documentElement.style.setProperty('--ease-shake', EASE);
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(prefers-reduced-motion: reduce)' && reduce }));
    Element.prototype.animate = record;
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); reduce = false; delete (Element.prototype as Partial<Element>).animate; });

  it('the tokens are the approved clip: 500 ms and the README\'s 100-stop linear(), damped to a tenth', () => {
    const stops = token('--ease-shake').replace(/^linear\(|\)$/g, '').split(', ').map(Number);
    expect([token('--dur-shake'), stops.length, stops[0], stops[6], stops[100]]).toEqual(['500ms', 101, 0, -1, 0]);
    expect(Math.min(...stops.slice(88))).toBeGreaterThan(-0.1);
  });
  it('swings transform only, from 0 to 5% of the width capped at 18 px, on the tokens read once from the root', () => {
    const cs = vi.spyOn(window, 'getComputedStyle');
    const el = document.createElement('span'); document.body.append(el);
    shake(el); shake(el);
    expect(cs).toHaveBeenCalledTimes(1);
    expect(runs).toHaveLength(2);
    expect(runs[0]?.[1]).toEqual([{ transform: 'translateX(0)' }, { transform: 'translateX(min(5%, 18px))' }]);
    expect(runs[0]?.[2]).toEqual({ duration: 500, easing: EASE });
    expect(el.hasAttribute('data-shake')).toBe(true);   /* a Field clips its box while it swings */
  });
  it('does nothing under reduced motion: the red edge alone marks the error', () => {
    reduce = true;
    expect(shake(document.body)).toBeNull();
    expect(runs).toHaveLength(0);
  });
  it('an engine without linear() gets the same curve as evenly spaced keyframes', () => {
    Element.prototype.animate = function (this: Element, k: Keyframe[], o: KeyframeAnimationOptions) {
      if (o.easing !== 'linear') throw new TypeError('easing');
      return record.call(this, k, o);
    } as Element['animate'];
    shake(document.body);
    expect(runs[0]?.[1].map((x) => x.transform)).toEqual(['0', '-1', '0.5', '0'].map((v) => 'translateX(calc(' + v + ' * min(5%, 18px)))'));
  });
});
