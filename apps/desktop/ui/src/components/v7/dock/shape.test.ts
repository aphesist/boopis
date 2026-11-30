/* The dock's one shape function (shape.ts): every count, every state, the same answer every time, every orb inside the notch and on
   its axis with the same padding on both sides. */
import { describe, expect, it } from 'vitest';
import { cardHeight, DOCK_GEOMETRY, fitRow, HOVER_SIZE, notchShape } from './shape';
import type { DockKind } from './shape';

const KINDS: DockKind[] = ['row', 'compact', 'open'];

describe('notchShape', () => {
  for (let n = 1; n <= 6; n++) {
    for (const kind of KINDS) {
      for (const slot of [false, true]) {
        for (const hover of [-1, 0, n - 1]) {
          it(`${n} bots, ${kind}${slot ? ', an end slot' : ''}${hover >= 0 ? ', bot ' + hover + ' hovered' : ''}: on the axis, equal padding, inside the notch`, () => {
            const sh = notchShape({ kind, n, slot, hover, openH: cardHeight(2, false) });
            expect(sh).toEqual(notchShape({ kind, n, slot, hover, openH: cardHeight(2, false) }));   /* the same input, the same shape */
            const first = sh.orbs[0], last = sh.orbs[n - 1];
            if (!first || !last) throw new Error('no orbs');
            expect(first.x + last.x).toBe(0);
            const left = sh.w / 2 + first.x - (first.s * first.k) / 2, right = sh.w / 2 - last.x - (last.s * last.k) / 2;
            expect(Math.abs(left - right)).toBeLessThanOrEqual((HOVER_SIZE - sh.orb) / 2);   /* a hovered end orb grows into its padding by 3 */
            expect(Math.min(left, right)).toBeGreaterThan(0);
            expect(sh.w % 2).toBe(0);   /* whole-pixel halves */
            expect(sh.orbs.every((o) => Number.isInteger(o.x))).toBe(true);
            if (kind !== 'open') expect(sh.h).toBe(DOCK_GEOMETRY[kind].h);
            /* the orbs never touch: a hovered one's growth stays within the gap */
            for (let i = 1; i < n; i++) { const a = sh.orbs[i - 1], b = sh.orbs[i]; if (a && b) expect(b.x - b.s * b.k / 2 - (a.x + a.s * a.k / 2)).toBeGreaterThan(0); }
            /* the end slots stand outside the orbs and inside the notch, mirrored */
            if (sh.slot) { expect(sh.slot.x).toBeGreaterThan(last.x + last.s / 2); expect(sh.slot.x + sh.slot.w).toBeLessThanOrEqual(sh.w / 2); }
          });
        }
      }
    }
  }
  it('a hover never moves an orb: only its own scale changes', () => {
    const rest = notchShape({ kind: 'row', n: 5, slot: true }), hov = notchShape({ kind: 'row', n: 5, slot: true, hover: 2 });
    expect(hov.orbs.map((o) => o.x)).toEqual(rest.orbs.map((o) => o.x));
    expect(hov.orbs.map((o) => o.k)).toEqual([1, 1, HOVER_SIZE / 40, 1, 1]);
    expect(notchShape({ kind: 'row', n: 5, slot: true, hover: 2, grow: false }).orbs.every((o) => o.k === 1)).toBe(true);
    expect(notchShape({ kind: 'compact', n: 5, hover: 2 }).orbs.every((o) => o.k === 1)).toBe(true);
  });
  it('open: the open width (at most the room), and a card as tall as its lines, the asks and an ask the open size', () => {
    expect(notchShape({ kind: 'open', n: 3, openH: 432 }).w).toBe(640);
    expect(notchShape({ kind: 'open', n: 3, room: 501 }).w).toBe(500);
    expect(cardHeight(0, false)).toBe(212);
    expect(cardHeight(4, false)).toBe(296);
    expect(cardHeight(9, false)).toBe(296);
    expect(cardHeight(1, true)).toBe(432);
  });
});

describe('fitRow', () => {
  it('shows every bot that fits with both end slots, else as many as fit with "N more"; never wider than the room', () => {
    expect(fitRow(6, 640)).toEqual({ shown: 6, more: 0 });
    expect(fitRow(19, 640)).toEqual({ shown: 6, more: 13 });   /* K05: six, then "13 more" */
    for (const room of [200, 320, 480, 640]) for (let n = 1; n <= 30; n++) {
      const f = fitRow(n, room);
      expect(f.shown + f.more).toBe(n);
      expect(f.shown).toBeGreaterThanOrEqual(1);
      if (f.shown > 1) expect(notchShape({ kind: 'row', n: f.shown, more: f.more > 0, slot: true }).w).toBeLessThanOrEqual(room);
      /* "N more" stands in the left end slot, against the orbs, inside the notch */
      const sh = notchShape({ kind: 'row', n: f.shown, more: f.more > 0 });
      if (sh.more && sh.slot) { expect(sh.more.x + sh.more.w).toBe(-sh.slot.x); expect(sh.more.x).toBeGreaterThanOrEqual(-sh.w / 2 + sh.pad); }
    }
  });
});
