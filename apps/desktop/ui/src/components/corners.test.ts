import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { concentric, CORNER_CSS } from './corners';

const ICON = 28;

describe('concentric corners (DESIGN-SYSTEM.md §8.2: R-corner-3, R-corner-4, R-corner-9)', () => {
  it('the composer: 20 outer, 6 gap, a 28px send is a circle 6px from both edges', () => {
    const f = concentric({ outer: 20, pad: 6, floor: 8, size: ICON });
    expect(f).toMatchObject({ rIn: 14, radius: 14, inset: 6, ring: 2, gaveWay: false, loose: false });
    expect(f.inset + f.radius).toBe(f.outer);
  });

  it('the table of §8.2, default corners', () => {
    expect(concentric({ outer: 20, pad: 4, floor: 8 }).rIn).toBe(16);
    expect(concentric({ outer: 20, pad: 6, floor: 8 }).rIn).toBe(14);
    expect(concentric({ outer: 12, pad: 3, floor: 8 }).rIn).toBe(9);
    expect(concentric({ outer: 12, pad: 4, floor: 8 }).rIn).toBe(8);
    expect(concentric({ outer: 12, pad: 2, floor: 8 }).rIn).toBe(10);
    expect(concentric({ outer: 30, pad: 12, floor: 8 }).rIn).toBe(18);
    expect(concentric({ outer: 30, pad: 6, floor: 8 }).rIn).toBe(24);
  });

  it('R-corner-3: under the floor the padding gives way, not the radius', () => {
    const well = concentric({ outer: 20, pad: 16, floor: 8 });
    expect(well).toMatchObject({ rIn: 8, radius: 8, inset: 12, gaveWay: true, loose: false });
    const small = concentric({ outer: 12, pad: 6, floor: 8, size: ICON });
    expect(small).toMatchObject({ rIn: 8, radius: 8, inset: 4, gaveWay: true });
    expect(small.inset + small.radius).toBe(12);
    expect(small.ring).toBe(1);
  });

  it('the inner radius is never larger than the outer, even with a floor above it', () => {
    const f = concentric({ outer: 6, pad: 3, floor: 8, size: ICON });
    expect(f.rIn).toBe(6);
    expect(f.inset).toBe(0);
    expect(f.ring).toBe(-2);
  });

  it('a control too small to be as round as rIn moves in so the curves still share a centre', () => {
    const f = concentric({ outer: 26, pad: 6, floor: 12, size: ICON });
    expect(f).toMatchObject({ rIn: 20, radius: 14, inset: 12, gaveWay: false });
    expect(concentric({ outer: 20, pad: 6, floor: 8, size: 24 })).toMatchObject({ radius: 12, inset: 8 });
    expect(concentric({ outer: 20, pad: 6, floor: 8, size: 32 })).toMatchObject({ radius: 14, inset: 6 });
  });

  it('R-corner-9: a round piece inside a pill stays a pill, at the pad on every side', () => {
    const f = concentric({ outer: 999, pad: 6, floor: 8, size: ICON, height: 40 });
    expect(f).toMatchObject({ outer: 20, rIn: 14, radius: 14, inset: 6 });
    expect(concentric({ outer: 999, pad: 3, floor: 8, size: 14, height: 20 })).toMatchObject({ radius: 7, inset: 3 });
  });

  it('a gap as large as the outer radius is loose (the inner piece keeps its own step)', () => {
    expect(concentric({ outer: 12, pad: 12, floor: 8 }).loose).toBe(true);
    expect(concentric({ outer: 20, pad: 12, floor: 8 }).loose).toBe(false);
  });

  it('corners.css declares exactly these formulas, once', () => {
    const css = readFileSync(join(__dirname, 'corners.css'), 'utf8').replace(/\s+/g, ' ');
    expect(css).toContain('--r-in: ' + CORNER_CSS.rIn + ';');
    expect(css).toContain('--r-corner: ' + CORNER_CSS.radius + ';');
    expect(css).toContain('--corner-inset: ' + CORNER_CSS.inset + ';');
    expect(css).toContain('--corner-ring: ' + CORNER_CSS.ring + ';');
    expect(css.match(/--r-in:/g)?.length).toBe(1);
  });

  it('every library surface that declares --r-outer is in the one container rule', () => {
    const css = readFileSync(join(__dirname, 'corners.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');
    const list = /:where\(([^)]*)\) \{ --corner-size/.exec(css)?.[1]?.split(',').map((x) => x.trim()) ?? [];
    expect(list).toContain('.ui-nest');
    const missing: string[] = [];
    for (const m of css.matchAll(/([^{}]+)\{[^}]*--r-outer:[^}]*\}/g)) {
      for (const sel of (m[1] ?? '').split(',').map((x) => x.trim())) if (!list.includes(sel)) missing.push(sel);
    }
    expect(missing).toEqual([]);
  });
});
