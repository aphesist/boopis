export const WORK = 'work';
export const WORK_DOT = 'work-dot';
export const DOTS = 'dots';
export const WORK_LOOP_S = 1.6;
export const DONE_HOLD_MS = 4200;
export const DOTS_S = { in: 0.267, hold: 0.1, out: 0.33 } as const;
export const WORK_SCALE = Math.sqrt(0.52);
export const DOTS_SCALE = Math.sqrt(0.21);

export function slide(t: number): number {
  const p = (((t / WORK_LOOP_S) % 1) + 1) % 1;
  return p < 0.73 ? -1 + (2 * p) / 0.73 : p < 0.86 ? 1 - (2 * (p - 0.73)) / 0.13 : -1;
}
export function pulse(e: number): number {
  const { in: i, hold: h, out: o } = DOTS_S;
  if (e <= 0 || e >= i + h + o) return 0;
  if (e < i) return e / i;
  if (e < i + h) return 1;
  return Math.pow(1 - (e - i - h) / o, 2);
}

type Eye = [string, Record<string, unknown>];
interface OrbStatics {
  defineReaction?(name: string, def: Record<string, unknown>): void;
  defineEmote?(name: string, def: Record<string, unknown>): void;
  shapes?: { pairEyes?(a: Eye, b: Eye): unknown };
  __work?: boolean;
}
const SLIDE_X = 0.12, ROCK = 0.2;
const at = (side: -1 | 1, x: number, t: number): number => side * x + SLIDE_X * slide(t);
const motion = (t: number): Record<string, number> => ({ s: WORK_SCALE, eyaw: 0, epitch: 0.1, bodyRoll: ROCK * slide(t), w: 1 });

export function defineStates(A: OrbStatics | undefined | null): boolean {
  if (!A || A.__work) return !!A?.__work;
  const pair = A.shapes?.pairEyes;
  if (typeof A.defineReaction !== 'function' || typeof A.defineEmote !== 'function' || !pair) return false;
  const cells = (t: number, k: number): number[] => [0, 1, 2, 3].map((s) => 0.86 + 0.2 * Math.sin((4 * Math.PI * t) / WORK_LOOP_S - 1.1 * s - k));
  A.defineReaction(WORK, { label: 'Working', blink: false, motion,
    face: (t: number) => pair(['grid', { x: at(-1, 0.258, t), scales: cells(t, 0) }], ['grid', { x: at(1, 0.258, t), scales: cells(t, 1.4) }]) });
  A.defineReaction(WORK_DOT, { label: 'Working', blink: false, motion,
    face: (t: number) => pair(['circle', { x: at(-1, 0.245, t), r: 0.13 }], ['circle', { x: at(1, 0.245, t), r: 0.13 }]) });
  const { in: i, hold: h, out: o } = DOTS_S;
  A.defineEmote(DOTS, { duration: i + h + o, weight: 0, blink: false,
    face: (_t: number, e: number) => { const r = 0.152 * (1 - pulse(e)) + 0.001; return pair(['circle', { r }], ['circle', { r }]); },
    motion: (_t: number, e: number) => ({ s: 1 - (1 - DOTS_SCALE) * pulse(e), eyaw: 0, epitch: 0, w: 1 }) });
  A.__work = true;
  return true;
}

export const sized = (reaction: string, size: number): string => (reaction === WORK && size <= 16 ? WORK_DOT : reaction);
export const moves = (reaction: string): boolean => reaction === WORK || reaction === WORK_DOT || reaction === 'thinking';
export const busy = (reaction: string): boolean => moves(reaction) || reaction === 'speaking' || reaction === 'compute' || reaction === 'working';
