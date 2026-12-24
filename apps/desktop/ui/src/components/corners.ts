export interface Nest {
  outer: number;
  pad: number;
  floor: number;
  size?: number | undefined;
  height?: number | undefined;
}
export interface Fit {
  outer: number;
  rIn: number;
  radius: number;
  inset: number;
  ring: number;
  gaveWay: boolean;
  loose: boolean;
}

const RING = 2, LINE = 1;

export function concentric(n: Nest): Fit {
  const outer = Math.max(0, n.height != null ? Math.min(n.outer, n.height / 2) : n.outer);
  const pad = Math.max(0, n.pad), floor = Math.max(0, n.floor);
  const rIn = Math.min(outer, Math.max(floor, outer - pad));
  const radius = n.size != null ? Math.min(rIn, n.size / 2) : rIn;
  const inset = Math.max(0, outer - radius);
  const ring = Math.max(-RING, Math.min(RING, inset - RING - LINE));
  return { outer, rIn, radius, inset, ring, gaveWay: inset < pad, loose: pad >= outer && outer > 0 };
}

export const CORNER_CSS = {
  rIn: 'min(var(--r-outer), max(var(--r-floor), calc(var(--r-outer) - var(--pad))))',
  radius: 'min(var(--r-in), calc(var(--corner-size) / 2))',
  inset: 'max(0px, calc(var(--r-outer) - var(--r-corner)))',
  ring: 'clamp(-2px, calc(var(--corner-inset) - 3px), 2px)'
} as const;
