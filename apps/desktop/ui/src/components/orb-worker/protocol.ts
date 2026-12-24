export interface RectLike { left: number; top: number; width: number; height: number }
export interface StyleSnap { color: string; particle: string; spark: string }

export type ToWorker =
  | { t: 'init'; dpr: number; reduced: boolean; dark: boolean }
  | { t: 'make'; id: number; canvas: OffscreenCanvas; attrs: Record<string, string>; style: StyleSnap; dock: boolean }
  | { t: 'attr'; id: number; name: string; value: string | null; style: StyleSnap }
  | { t: 'conn'; id: number; on: boolean; dock: boolean }
  | { t: 'vis'; id: number; v: boolean }
  | { t: 'size'; id: number; w: number }
  | { t: 'call'; id: number; m: string; a: unknown[]; rect: RectLike | null }
  | { t: 'drop'; id: number }
  | { t: 'hold' }
  | { t: 'release' }
  | { t: 'env'; dpr: number; reduced: boolean; dark: boolean }
  | { t: 'shown'; v: boolean }
  | { t: 'quality'; q: 'auto' | 0 | 1 | 2 };

export interface OrbStaticData { observedAttributes: string[]; bodyShapes: string[]; eyeShapes: string[]; reactions: string[]; emotes: string[] }

export type FromWorker =
  | { t: 'ready'; ok: true; statics: OrbStaticData }
  | { t: 'ready'; ok: false; why: string }
  | { t: 'quality'; level: number }
  | { t: 'drawn'; id: number };

export const ORB_CALLS = ['poke', 'blink', 'lookAt', 'emote', 'wakeUp', 'sleep', 'spin', 'sequence', 'morphEyes'] as const;
