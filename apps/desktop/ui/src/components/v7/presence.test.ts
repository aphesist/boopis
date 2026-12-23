// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { animsOf, fakeFrames, frames, reduce } from '../../test/fake-frame';

let presence: typeof import('./presence')['presence'];
beforeEach(async () => {
  fakeFrames(); reduce(false);
  document.body.style.setProperty('--dur-motion', '592ms'); document.body.style.setProperty('--dur-dip', '160ms');
  vi.resetModules();
  ({ presence } = await import('./presence'));
});
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });
const card = (hidden = true): HTMLElement => { const el = document.createElement('div'); el.hidden = hidden; document.body.append(el); return el; };

describe('presence', () => {
  it('enters from scale .97 and opacity 0 to its place, shown at once and never display:none while it moves', async () => {
    const el = card();
    const p = presence(el, true);
    expect(el.hidden).toBe(true);
    await frames(1);
    const [a, sc] = animsOf(el);
    expect(el.hidden).toBe(false);
    expect(el.dataset['presence']).toBe('entering');
    expect([a?.keyframes[0], sc?.keyframes[0]]).toEqual([{ opacity: 0 }, { scale: '0.97' }]);
    expect([a?.keyframes.at(-1), sc?.keyframes.at(-1)]).toEqual([{ opacity: 1 }, { scale: '1' }]);
    expect([a?.options.composite, sc?.options.composite]).toEqual(['replace', 'add']);
    expect(a?.keyframes.length).toBe(sc?.keyframes.length);
    a?.finish(); sc?.finish();
    await expect(p).resolves.toBe(true);
    expect(el.dataset['presence']).toBe('shown');
  });
  it('leaves the same way, holds its last frame, and is hidden only once the exit has ended (R4)', async () => {
    const el = card(false);
    const p = presence(el, false);
    await frames(1);
    const [a, sc] = animsOf(el);
    expect([a?.options.fill, sc?.options.fill]).toEqual(['forwards', 'forwards']);
    expect([el.hidden, el.dataset['presence']]).toEqual([false, 'leaving']);
    expect([a?.keyframes.at(-1), sc?.keyframes.at(-1)]).toEqual([{ opacity: 0 }, { scale: '0.97' }]);
    a?.finish(); sc?.finish();
    await expect(p).resolves.toBe(true);
    expect([el.hidden, el.dataset['presence'], a?.playState, sc?.playState]).toEqual([true, 'hidden', 'idle', 'idle']);
  });
  it('can keep its room instead (visibility)', async () => {
    const el = card(false);
    const p = presence(el, false, { hide: 'visibility' });
    await frames(1);
    animsOf(el)[0]?.finish();
    await p;
    expect([el.hidden, el.style.visibility]).toEqual([false, 'hidden']);
  });
  it('turned back mid-exit, it goes on from where it is with its velocity and is never hidden', async () => {
    const el = card(false);
    const out = presence(el, false);
    await frames(1);
    const [a] = animsOf(el);
    if (!a) throw new Error('no exit');
    a.currentTime = 150;
    const back = presence(el, true);
    await expect(out).resolves.toBe(false);
    await frames(1);
    const b = animsOf(el)[2];
    expect(a.playState).toBe('idle');
    const p0 = Number(b?.keyframes[0]?.['opacity']), p1 = Number(b?.keyframes[1]?.['opacity']);
    expect(p0).toBeGreaterThan(0.2); expect(p0).toBeLessThan(1);
    expect(p1).toBeLessThan(p0);
    b?.finish();
    await expect(back).resolves.toBe(true);
    expect([el.hidden, el.dataset['presence']]).toEqual([false, 'shown']);
  });
  it('asks nothing when it is already where it is asked to be, and gives the same promise to the same request', async () => {
    const shown = card(false);
    await expect(presence(shown, true)).resolves.toBe(true);
    const el = card();
    expect(presence(el, true)).toBe(presence(el, true));
    await frames(1);
    expect(animsOf(el).length).toBe(2);
  });
  it('under reduced motion it dips in opacity over --dur-dip both ways, never snaps (R10)', async () => {
    reduce(true);
    const el = card();
    const p = presence(el, true);
    await frames(1);
    expect(animsOf(el)[0]?.keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(animsOf(el)[0]?.options.duration).toBe(160);
    animsOf(el)[0]?.finish(); await p;
    const q = presence(el, false);
    await frames(1);
    expect(animsOf(el)[1]?.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(el.hidden).toBe(false);
    animsOf(el)[1]?.finish(); await q;
    expect(el.hidden).toBe(true);
  });
  it('has a form that only fades: over --dur-dip, never scaled, hidden once it is out', async () => {
    const el = card();
    const p = presence(el, true, { fade: true });
    await frames(1);
    expect(animsOf(el).map((a) => [a.keyframes, a.options.duration])).toEqual([[[{ opacity: 0 }, { opacity: 1 }], 160]]);
    animsOf(el)[0]?.finish(); await p;
    const q = presence(el, false, { fade: true });
    await frames(1);
    expect([animsOf(el).length, animsOf(el)[1]?.options.fill, el.hidden]).toEqual([2, 'forwards', false]);
    animsOf(el)[1]?.finish(); await q;
    expect(el.hidden).toBe(true);
  });
  it('where the CPU paints it only fades', async () => {
    document.documentElement.dataset['moves'] = 'none';
    const el = card();
    void presence(el, true);
    await frames(1);
    expect(animsOf(el).map((a) => a.keyframes)).toEqual([[{ opacity: 0 }, { opacity: 1 }]]);
  });
  it('a fade turned back goes on from what is seen, in the time that is left', async () => {
    const el = card();
    void presence(el, true, { fade: true });
    await frames(1);
    el.style.opacity = '0.4';
    void presence(el, false, { fade: true });
    await frames(1);
    expect(animsOf(el)[1]?.keyframes).toEqual([{ opacity: 0.4 }, { opacity: 0 }]);
    expect(animsOf(el)[1]?.options.duration).toBeCloseTo(64);
  });
  it('is put away by a rule of the kit\'s own: [data-presence][hidden] is display: none whatever the page\'s rules', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    expect(readFileSync(join(__dirname, 'base.css'), 'utf8')).toContain('[data-presence][hidden] { display: none !important; }');
  });
});
