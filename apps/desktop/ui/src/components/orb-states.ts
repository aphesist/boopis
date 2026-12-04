/* A bot at work, as docs/refactor/MOTION-SPEC.md section 4 measured it: orb2 reactions and one emote, defined wherever orb2 runs
   (the page and the orb worker), as `definePose` is. */
export const WORK = 'work';
/** the 16 px face of work: round dots, since a grid's cells do not read at that size (MOTION-SPEC 4.3) */
export const WORK_DOT = 'work-dot';
export const DOTS = 'dots';
/** the working loop, 1600 ms (MOTION-SPEC 4.3) */
export const WORK_LOOP_S = 1.6;
/** done holds the happy eyes at least 4.2 s (MOTION-SPEC 4.2) */
export const DONE_HOLD_MS = 4200;
/** the thinking pulse: in 267 ms, held 100 ms, out 330 ms (MOTION-SPEC 4.2) */
export const DOTS_S = { in: 0.267, hold: 0.1, out: 0.33 } as const;
/** body scale at work: 52% of the area; in the pulse: 21% (MOTION-SPEC 4.2) */
export const WORK_SCALE = Math.sqrt(0.52);
export const DOTS_SCALE = Math.sqrt(0.21);

/** where the eyes are in the loop, -1 to 1: across in 73% of it, back in 13%, then held (MOTION-SPEC 4.3: 35 frames, then 6) */
export function slide(t: number): number {
  const p = (((t / WORK_LOOP_S) % 1) + 1) % 1;
  return p < 0.73 ? -1 + (2 * p) / 0.73 : p < 0.86 ? 1 - (2 * (p - 0.73)) / 0.13 : -1;
}
/** how far into the pulse the body is, 0 to 1, `e` seconds after it began (linear in, ease-out back: MOTION-SPEC 4.2) */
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
/** the eyes slide across the face, ±14% of the body, and the body rocks with them, ±10-15 degrees (MOTION-SPEC 4.3) */
const SLIDE_X = 0.12, ROCK = 0.2;
const at = (side: -1 | 1, x: number, t: number): number => side * x + SLIDE_X * slide(t);
const motion = (t: number): Record<string, number> => ({ s: WORK_SCALE, eyaw: 0, epitch: 0.1, bodyRoll: ROCK * slide(t), w: 1 });

export function defineStates(A: OrbStatics | undefined | null): boolean {
  if (!A || A.__work) return !!A?.__work;
  const pair = A.shapes?.pairEyes;
  if (typeof A.defineReaction !== 'function' || typeof A.defineEmote !== 'function' || !pair) return false;
  /* the grid pulses twice a loop, so the face repeats with the loop (orb2's compute wave, timed to 1600 ms) */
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

/** the reaction an orb of `size` px draws for a state's reaction: work at 16 px and under is the dots face */
export const sized = (reaction: string, size: number): string => (reaction === WORK && size <= 16 ? WORK_DOT : reaction);
/** a reaction that moves the body (the drift mode lets its motion play; fixed would hold it) */
export const moves = (reaction: string): boolean => reaction === WORK || reaction === WORK_DOT || reaction === 'thinking';
/** at work: the bot is doing something the person waits on */
export const busy = (reaction: string): boolean => moves(reaction) || reaction === 'speaking' || reaction === 'compute' || reaction === 'working';
