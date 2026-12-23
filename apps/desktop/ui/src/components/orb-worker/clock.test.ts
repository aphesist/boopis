// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { orbAtRest } from '../orb-runtime';
import { restingClock } from './clock';

function rig(): { clock: ReturnType<typeof restingClock>; frame(): void; ran: number[]; asked: () => number; set: { rest: boolean; hidden: boolean } } {
  const q: Array<(t: number) => void> = [], ran: number[] = [], set = { rest: false, hidden: false };
  let t = 0;
  const clock = restingClock({ native: (cb) => q.push(cb), now: () => t, hidden: () => set.hidden, atRest: () => set.rest, drawn: () => undefined });
  const loop = (n: number): void => { ran.push(n); clock.ask(loop); };
  clock.ask(loop);
  return { clock, ran, set, asked: () => q.length, frame: () => { t += 16; const cbs = q.splice(0); for (const f of cbs) f(t); } };
}

describe('the orbs\' clock', () => {
  it('stops when every orb is at rest, and a message starts it again with one loop', () => {
    const r = rig();
    for (let i = 0; i < 5; i++) r.frame();
    expect([r.ran.length, r.asked()]).toEqual([5, 1]);
    r.set.rest = true; r.frame();
    expect(r.asked()).toBe(0);
    r.set.rest = false; r.clock.wake(); r.clock.wake();
    expect(r.asked()).toBe(1);
    r.frame(); expect(r.asked()).toBe(1);
  });
  it('a message to resting orbs gets a few frames, then it stops', () => {
    const r = rig(); r.set.rest = true;
    for (let i = 0; i < 9; i++) r.frame();
    expect(r.asked()).toBe(0);
    r.clock.wake(); expect(r.asked()).toBe(1);
    for (let i = 0; i < 9; i++) r.frame();
    expect(r.asked()).toBe(0);
  });
  it('draws nothing in a window that is not shown', () => {
    const r = rig(); r.set.hidden = true; r.frame();
    expect(r.asked()).toBe(0);
    r.clock.wake(); expect(r.asked()).toBe(0);
    r.set.hidden = false; r.clock.wake(); expect(r.asked()).toBe(1);
  });
});

describe('an orb at rest', () => {
  const orb = (over: Record<string, unknown> = {}, reaction = 'pose'): Element => ({
    _visible: true, _static: false, _cw: 60, _sig: [1], _tp: 1, _btp: 1, _jx: [0, 0], _jv: [0, 0], _blinkAt: -9, _dblBlinkAt: -9, _spinAt: -9, _pokeAt: -9,
    _target: null, _override: null, _customSeq: null, _alive: false, _restOn: true, _hwT0: -9, _lfrom: null, _fAmp: 0,
    _vey: 0, _vep: 0, _ver: 0, _vhy: 0, _vhp: 0, _vbr: 0, getAttribute: () => reaction, ...over
  }) as unknown as Element;
  it('is the settled pose, or one that is not drawn', () => {
    expect(orbAtRest(orb(), 100)).toBe(true);
    expect(orbAtRest(orb({ _visible: false, _vey: 1 }), 100)).toBe(true);
    expect(orbAtRest(orb({ _static: true }, 'thinking'), 100)).toBe(true);
  });
  it('is not one that moves, is about to, or owes a frame', () => {
    for (const o of [{ _vey: 0.1 }, { _sig: null }, { _tp: 0.5 }, { _btp: 0.5 }, { _jx: [0.1, 0] }, { _spinAt: 99.8 }, { _hwT0: 99.8 }, { _lfrom: [0, 0, 0] }, { _fAmp: 0.4 }, { _restOn: false }, { _target: {} }, { _alive: true }]) {
      expect(orbAtRest(orb(o), 100), JSON.stringify(o)).toBe(false);
    }
    expect(orbAtRest(orb({}, 'needs'), 100)).toBe(false);
  });
});
