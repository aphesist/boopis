// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { busy, defineStates, DONE_HOLD_MS, DOTS, DOTS_S, moves, pulse, sized, slide, WORK, WORK_DOT, WORK_LOOP_S, WORK_SCALE } from './orb-states';
import { followReaction, forget } from './orb-follow';
import { followState, orbHtml, restReact } from './orb';
import { botState } from './bot-state';

/** an orb as the page holds it before orb2 upgrades it, with the two calls the states make recorded */
function orbEl(reaction: string, size = 28): HTMLElement & { calls: string[] } {
  const w = document.createElement('span'); w.className = 'ui-orb';
  const o = Object.assign(document.createElement('orb-avatar'), { calls: [] as string[] });
  (o as unknown as Record<string, unknown>)['emote'] = (n: string): void => { o.calls.push('emote ' + n); o.setAttribute('data-emoted-on', o.getAttribute('reaction') ?? ''); };
  (o as unknown as Record<string, unknown>)['spin'] = (s: string): void => { o.calls.push('spin ' + s); };
  o.setAttribute('reaction', reaction); o.setAttribute('size', String(size));
  w.append(o); document.body.append(w);
  return o;
}

describe('the measured states (MOTION-SPEC 4.2, 4.3)', () => {
  it('the working loop is 1600 ms: across in 73% of it, back in 13%, held to the end', () => {
    expect(WORK_LOOP_S).toBe(1.6);
    expect(slide(0)).toBeCloseTo(-1);
    expect(slide(0.73 * 1.6)).toBeCloseTo(1);
    expect(slide(0.86 * 1.6 - 1e-9)).toBeCloseTo(-1, 5);
    expect(slide(0.95 * 1.6)).toBe(-1);
    for (const t of [0.1, 0.5, 1.1]) expect(slide(t + 1.6)).toBeCloseTo(slide(t));
  });
  it('the thinking pulse goes in over 267 ms, holds 100 ms and is back by 697 ms', () => {
    expect(pulse(0)).toBe(0);
    expect(pulse(DOTS_S.in / 2)).toBeCloseTo(0.5);
    expect(pulse(DOTS_S.in + 0.05)).toBe(1);
    expect(pulse(DOTS_S.in + DOTS_S.hold + DOTS_S.out / 2)).toBeCloseTo(0.25);
    expect(pulse(0.697)).toBeCloseTo(0, 6);
    expect(pulse(0.7)).toBe(0);
  });
  it('a working body keeps 52% of its area; done holds at least 4.2 s', () => {
    expect(WORK_SCALE * WORK_SCALE).toBeCloseTo(0.52);
    expect(DONE_HOLD_MS).toBeGreaterThanOrEqual(4200);
  });
  it('the 16 px face of work is the dots one; work and thinking move the body; speaking is busy but holds it', () => {
    expect([sized(WORK, 16), sized(WORK, 28), sized('thinking', 16)]).toEqual([WORK_DOT, WORK, 'thinking']);
    expect([moves(WORK), moves('thinking'), moves('speaking'), busy('speaking'), busy('needs')]).toEqual([true, true, false, true, false]);
  });
  it('defines the two faces and the pulse on orb2, once', () => {
    const defs: string[] = [];
    const A = { defineReaction: (n: string) => { defs.push(n); }, defineEmote: (n: string) => { defs.push(n); }, shapes: { pairEyes: (a: unknown, b: unknown) => ({ L: a, R: b }) } };
    expect(defineStates(A)).toBe(true);
    expect(defineStates(A)).toBe(true);
    expect(defs).toEqual([WORK, WORK_DOT, DOTS]);
    expect(defineStates({})).toBe(false);
  });
  it('a bot at work wears the work face, drawn in the drift so its body moves, also on a rest surface', () => {
    expect(botState('working').reaction).toBe(WORK);
    const row = document.createRange().createContextualFragment(orbHtml({ id: 'kai', name: 'kai', state: 'working' }, { size: 28, rest: true })).querySelector('orb-avatar');
    expect([row?.getAttribute('reaction'), row?.getAttribute('mode')]).toEqual([WORK, 'drift']);
    const needs = document.createRange().createContextualFragment(orbHtml({ id: 'kai', name: 'kai', state: 'needs' }, { size: 28, rest: true })).querySelector('orb-avatar');
    expect(needs?.getAttribute('mode')).toBe('fixed');
    const line = document.createRange().createContextualFragment(orbHtml({ id: 'kai', name: 'kai', state: 'working' }, { size: 16, live: true })).querySelector('orb-avatar');
    expect(line?.getAttribute('reaction')).toBe(WORK_DOT);
  });
});

describe('an orb following its bot in place', () => {
  beforeEach(() => { vi.useFakeTimers(); document.body.replaceChildren(); });
  afterEach(() => { vi.useRealTimers(); });

  it('pulses into the dots as it starts thinking, with the two side discs for the pulse', () => {
    const o = orbEl('pose');
    restReact(o, 'thinking');
    expect(o.calls).toEqual(['emote ' + DOTS]);
    expect([o.getAttribute('reaction'), o.getAttribute('data-emoted-on')]).toEqual(['thinking', 'thinking']);   /* the pulse after the reaction, which drops it */
    expect(o.parentElement?.hasAttribute('data-dots')).toBe(true);
    vi.advanceTimersByTime(700);
    expect(o.parentElement?.hasAttribute('data-dots')).toBe(false);
    restReact(o, 'thinking');
    expect(o.calls).toEqual(['emote ' + DOTS]);   /* once per start, not on every update */
  });
  it('spins once as it starts to work, and moves its body there', () => {
    const o = orbEl('pose');
    o.setAttribute('mode', 'fixed');
    restReact(o, WORK);
    expect(o.calls).toEqual(['spin turntable']);
    expect([o.getAttribute('reaction'), o.getAttribute('mode'), o.getAttribute('idle-motion')]).toEqual([WORK, 'drift', 'calm']);
  });
  it('holds the happy eyes 4.2 s when its work ends, then rests in the pose', () => {
    const o = orbEl(WORK);
    restReact(o, 'idle');
    expect(o.getAttribute('reaction')).toBe('happy');
    restReact(o, 'idle');
    vi.advanceTimersByTime(4100);
    expect(o.getAttribute('reaction')).toBe('happy');
    vi.advanceTimersByTime(200);
    expect(o.getAttribute('reaction')).toBe('pose');
  });
  it('new work cuts the happy eyes short; a bot that only listened goes straight back to rest', () => {
    const o = orbEl('thinking');
    restReact(o, 'idle');
    restReact(o, WORK);
    vi.advanceTimersByTime(5000);
    expect(o.getAttribute('reaction')).toBe(WORK);
    const l = orbEl('listening');
    restReact(l, 'idle');
    expect(l.getAttribute('reaction')).toBe('pose');
  });
  it('the pointer and New bot\'s own work hold an orb; the title pill follows outside a rest surface', () => {
    const o = orbEl('pose') as HTMLElement & { calls: string[]; _hover?: boolean; _work?: number };
    o._hover = true; restReact(o, WORK); expect(o.getAttribute('reaction')).toBe('pose');
    o._hover = false; o._work = 1; restReact(o, WORK); expect(o.getAttribute('reaction')).toBe('pose');
    const pill = orbEl('idle', 24); pill.setAttribute('mode', 'fixed');
    followState(pill, WORK);
    expect([pill.getAttribute('reaction'), pill.getAttribute('mode')]).toEqual([WORK, 'drift']);
    followState(pill, 'idle');
    expect([pill.getAttribute('reaction'), pill.getAttribute('mode')]).toEqual(['happy', 'fixed']);
  });
  it('an orb that now stands for another bot takes its state with no pulse, spin or happy eyes', () => {
    const o = orbEl(WORK, 24);
    forget(o, 'idle');
    const writes: string[] = [];
    followReaction(o, 'idle', (r) => { writes.push(r); });
    expect(writes).toEqual(['idle']);
    expect(o.calls).toEqual([]);
  });
});
