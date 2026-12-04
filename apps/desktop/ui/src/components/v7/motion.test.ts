// @vitest-environment jsdom
/* The standard motion (L-motion-11, owner Q-3): the three spring tokens follow Apple's model, the root's data-motion swaps the standard
   one, and the script helper reads the same tokens. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { standardMotion, standardMove } from './motion';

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
    Object.assign(el, { animate: (k: Keyframe[], o: KeyframeAnimationOptions) => { calls.push([k, o]); return {}; } });
    document.body.style.setProperty('--ease-motion', 'linear(0, 1)'); document.body.style.setProperty('--dur-motion', '592ms'); document.body.style.setProperty('--dur-dip', '160ms');
    standardMove(el, [{ transform: 'translateX(4px)' }, { transform: 'none' }]);
    const mm = window.matchMedia;
    Object.assign(window, { matchMedia: (q: string) => ({ matches: q.includes('reduce') }) });
    try { standardMove(el, [{ transform: 'translateX(4px)' }, { transform: 'none' }]); } finally { Object.assign(window, { matchMedia: mm }); }
    expect(calls).toEqual([[[{ transform: 'translateX(4px)' }, { transform: 'none' }], { easing: 'linear(0, 1)', duration: 592 }], [[{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'linear' }]]);
  });
});
