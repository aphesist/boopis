// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { dropScratch, restsUntil } from '../orb-runtime';
import { restingClock } from './clock';

function rig(): { clock: ReturnType<typeof restingClock>; frame(): void; ran: number[]; asked: () => number; set: { rest: number; hidden: boolean }; alarms: Array<() => void> } {
  const q: Array<(t: number) => void> = [], ran: number[] = [], set = { rest: 0, hidden: false };
  let alarms: Array<() => void> = [];
  let t = 0;
  const clock = restingClock({ native: (cb) => q.push(cb), now: () => t, hidden: () => set.hidden, restFor: () => set.rest,
    later: (fn) => alarms.push(fn), forget: () => { alarms = []; }, drawn: () => undefined });
  const loop = (n: number): void => { ran.push(n); clock.ask(loop); };
  clock.ask(loop);
  return { clock, ran, get alarms() { return alarms; }, set, asked: () => q.length, frame: () => { t += 16; const cbs = q.splice(0); for (const f of cbs) f(t); } };
}

describe('the orbs\' clock', () => {
  it('stops when every orb is at rest, and a message starts it again with one loop', () => {
    const r = rig();
    for (let i = 0; i < 5; i++) r.frame();
    expect([r.ran.length, r.asked()]).toEqual([5, 1]);
    r.set.rest = Infinity; r.frame();
    expect(r.asked()).toBe(0);
    r.set.rest = 0; r.clock.wake(); r.clock.wake();
    expect(r.asked()).toBe(1);
    r.frame(); expect(r.asked()).toBe(1);
  });
  it('a message to resting orbs gets a few frames, then it stops', () => {
    const r = rig(); r.set.rest = Infinity;
    for (let i = 0; i < 9; i++) r.frame();
    expect(r.asked()).toBe(0);
    r.clock.wake(); expect(r.asked()).toBe(1);
    for (let i = 0; i < 9; i++) r.frame();
    expect(r.asked()).toBe(0);
  });
  it('orbs that will blink are woken for it, and a message in between takes the alarm back', () => {
    const r = rig(); r.set.rest = 2000;
    for (let i = 0; i < 9; i++) r.frame();
    expect([r.asked(), r.alarms.length]).toEqual([0, 1]);
    r.alarms.shift()?.(); expect(r.asked()).toBe(1);
    for (let i = 0; i < 9; i++) r.frame();
    expect(r.alarms).toHaveLength(1);
    r.clock.wake(); expect([r.asked(), r.alarms.length]).toEqual([1, 0]);
  });
  it('draws nothing in a window that is not shown', () => {
    const r = rig(); r.set.hidden = true; r.frame();
    expect(r.asked()).toBe(0);
    r.clock.wake(); expect(r.asked()).toBe(0);
    r.set.hidden = false; r.clock.wake(); expect(r.asked()).toBe(1);
  });
});

describe('an orb at rest', () => {
  const orb = (over: Record<string, unknown> = {}, reaction = 'pose', mode = 'drift'): Element => ({
    _visible: true, _static: false, _cw: 60, _sig: [1], _tp: 1, _btp: 1, _jx: [0, 0], _jv: [0, 0], _blinkAt: -9, _dblBlinkAt: -9, _spinAt: -9, _pokeAt: -9,
    _target: null, _override: null, _customSeq: null, _alive: false, _restOn: true, _hwT0: -9, _lfrom: null, _fAmp: 0,
    _vey: 0, _vep: 0, _ver: 0, _vhy: 0, _vhp: 0, _vbr: 0, getAttribute: (n: string) => (n === 'mode' ? mode : reaction), ...over
  }) as unknown as Element;
  it('is the settled pose, or one that is not drawn', () => {
    expect(restsUntil(orb(), 100)).toBe(Infinity);
    expect(restsUntil(orb({ _visible: false, _vey: 1 }), 100)).toBe(Infinity);
    expect(restsUntil(orb({ _static: true }, 'thinking'), 100)).toBe(Infinity);
  });
  it('in a fixed state that has stopped drawing, it rests until its next blink', () => {
    const waits = { _restOn: false, _nextBlink: 103, _held: 12 };
    expect(restsUntil(orb(waits, 'needs', 'fixed'), 100)).toBe(103);
    expect(restsUntil(orb({ ...waits, _dblBlinkAt: 100.2 }, 'needs', 'fixed'), 100)).toBe(100.2);
    expect(restsUntil(orb({ ...waits, _held: 3 }, 'needs', 'fixed'), 100)).toBe(0);
    expect(restsUntil(orb(waits, 'work', 'drift'), 100)).toBe(0);
  });
  it('gives its drawing canvas back, and one that moves keeps it', () => {
    const still = orb({ _ssCv: { width: 180, height: 180 } }) as unknown as { _ssCv: unknown }, moving = orb({ _ssCv: { width: 180, height: 180 }, _vey: 1 }) as unknown as { _ssCv: unknown };
    dropScratch(still as unknown as Element, 100); dropScratch(moving as unknown as Element, 100);
    expect([still._ssCv, moving._ssCv]).toEqual([null, { width: 180, height: 180 }]);
  });
  it('is not one that moves, is about to, or owes a frame', () => {
    for (const o of [{ _vey: 0.1 }, { _sig: null }, { _tp: 0.5 }, { _btp: 0.5 }, { _jx: [0.1, 0] }, { _spinAt: 99.8 }, { _hwT0: 99.8 }, { _lfrom: [0, 0, 0] }, { _fAmp: 0.4 }, { _restOn: false }, { _target: {} }, { _alive: true }]) {
      expect(restsUntil(orb(o), 100), JSON.stringify(o)).toBe(0);
    }
  });
});
