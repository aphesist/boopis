export const HOME = '38 22 -24';
export const REST_REACTION = 'pose';
export const FACE_SCALE_MAX = 44;

interface OrbStatics {
  defineReaction?(name: string, def: Record<string, unknown>): void;
  shapes?: { pairEyes?(a: unknown, b: unknown): unknown };
  __pose?: boolean;
}
export function definePose(A: OrbStatics | undefined | null): boolean {
  if (!A || A.__pose) return !!A?.__pose;
  if (typeof A.defineReaction !== 'function' || !A.shapes?.pairEyes) return false;
  const D = Math.PI / 180;
  const pills = A.shapes.pairEyes(['pill', { x: -0.19 + 0.04, y: -0.08, w: 0.18, h: 0.41, ang: 4 * D }], ['pill', { x: 0.19 + 0.04, y: -0.08, w: 0.18, h: 0.41, ang: 4 * D }]);
  A.defineReaction(REST_REACTION, { label: 'Pose', rest: true, blink: false, face: () => pills, motion: () => ({ eyaw: 0, epitch: 0, w: 1 }) });
  A.__pose = true;
  return true;
}
