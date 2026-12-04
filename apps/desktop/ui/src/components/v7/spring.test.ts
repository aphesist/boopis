// @vitest-environment jsdom
/* The standard motion's spring (L-motion-11, L-motion-4): the presets are the tokens' curves, the state is exact at any time, and a
   sampled run ends on its target. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { drive, sampleSpring, springAt, springNamed, springOf, stopTrack, trackNow, SPRINGS } from './spring';
import { anims, fakeFrames } from '../../test/fake-frame';

const SHEET = readFileSync(join(__dirname, '..', '..', 'styles', 'tokens.v7.css'), 'utf8');
const token = (name: string): string => new RegExp('\\s' + name + ': ([^;]+);').exec(SHEET)?.[1] ?? '';
beforeEach(() => { fakeFrames(); });
afterEach(() => { document.documentElement.removeAttribute('data-motion'); });

describe('the spring', () => {
  it.each(Object.keys(SPRINGS))('%s is the token curve: 1 − displacement over --dur-%s matches linear() within .01', (name) => {
    const s = springNamed(name), ms = parseFloat(token('--dur-' + name));
    const curve = token('--ease-' + name);
    for (const p of curve.slice(7, -1).split(', ').slice(1, -1)) {
      const [y, at] = p.split(' ');
      expect(1 - springAt(s, 1, 0, parseFloat(at ?? '0') / 100 * ms / 1000)[0], name + ' at ' + String(at)).toBeCloseTo(Number(y), 2);
    }
  });
  it('gives the velocity as the slope of the displacement, critically damped and bouncy alike', () => {
    for (const name of ['smooth', 'bouncy']) {
      const s = springNamed(name), h = 1e-6;
      for (const t of [0, 0.05, 0.2, 0.4]) {
        const [x1] = springAt(s, 120, -800, t), [x2] = springAt(s, 120, -800, t + h);
        expect(springAt(s, 120, -800, t)[1]).toBeCloseTo((x2 - x1) / h, 1);
      }
    }
  });
  it('reads the person\'s choice from the nearest data-motion, Smooth when none or unknown', () => {
    const el = document.createElement('i'); document.body.append(el);
    expect(springOf(el)).toEqual(springNamed('smooth'));
    document.documentElement.setAttribute('data-motion', 'bouncy');
    expect(springOf(el)).toEqual({ omega: 4 * Math.PI, zeta: 0.7 });
    expect(springNamed('wobbly')).toEqual(springNamed('smooth'));
  });
  it('samples a run one 120 Hz frame apart that starts where it is, ends on the target, and runs on while a fast start has not settled', () => {
    const s = springNamed('smooth');
    const calm = sampleSpring(s, [100], [0], [0], 592, [0.5]);
    expect(calm[0]).toEqual([100]); expect(calm.at(-1)).toEqual([0]);
    expect(calm.length).toBe(Math.ceil(592 / (1000 / 120)) + 1);
    const fast = sampleSpring(s, [100], [0], [6000], 592, [0.5]);
    expect(fast.length).toBeGreaterThan(calm.length);
    expect(fast.length).toBeLessThanOrEqual(2 * Math.ceil(592 / (1000 / 120)) + 1);
    expect(Math.abs((fast.at(-2) ?? [0])[0] ?? 0)).toBeLessThan(2);
  });
  it('knows where a running motion stands and hands on its velocity; stopping it forgets it', () => {
    const el = document.createElement('i');
    drive(el, 'k', { from: [100], to: [0], rest: [0.5], frame: ([x]) => ({ translate: String(x) + 'px 0' }), spring: springNamed('smooth'), duration: 592 });
    const a = anims[0];
    if (!a) throw new Error('no animation');
    expect(a.options).toMatchObject({ easing: 'linear', fill: 'none', composite: 'replace' });
    expect(a.keyframes[0]).toEqual({ translate: '100px 0' });
    a.currentTime = 100;
    const now = trackNow(el, 'k');
    const [x, v] = springAt(springNamed('smooth'), 100, 0, 0.1);
    expect(now?.value[0]).toBeCloseTo(x, 6); expect(now?.velocity[0]).toBeCloseTo(v, 6);
    stopTrack(el, 'k');
    expect(a.playState).toBe('idle');
    expect(trackNow(el, 'k')).toBeNull();
  });
});
