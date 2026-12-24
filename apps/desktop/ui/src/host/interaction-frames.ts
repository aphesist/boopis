import { summarizeFrames } from './frame-stats';

export interface InteractionFrames { p95: number; max: number; over20: number; frames: number }

const WINDOW_MS = 1000;
const SLOW_MS = 20;

export interface ProbeDeps {
  raf: (cb: (t: number) => void) => number;
  cancel: (id: number) => void;
  hidden: () => boolean;
}

export interface Probe {
  input(): void;
  hide(): void;
  last(): InteractionFrames | null;
  onDone(fn: (f: InteractionFrames) => void): () => void;
}

export function createProbe(deps: ProbeDeps): Probe {
  let last: InteractionFrames | null = null, id = 0, running = false;
  let deltas: number[] = [], prev = 0, t0 = 0;
  const listeners = new Set<(f: InteractionFrames) => void>();
  const stop = (): void => { if (running) deps.cancel(id); running = false; id = 0; };
  const tick = (t: number): void => {
    running = false;
    if (prev) deltas.push(t - prev); else t0 = t;
    prev = t;
    if (t - t0 >= WINDOW_MS) {
      const s = summarizeFrames(deltas);
      last = { p95: s.p95, max: s.max, over20: deltas.filter((d) => d > SLOW_MS).length, frames: s.frames };
      for (const fn of listeners) fn(last);
      return;
    }
    running = true; id = deps.raf(tick);
  };
  return {
    input() {
      if (deps.hidden()) return;
      stop(); deltas = []; prev = 0; t0 = 0;
      running = true; id = deps.raf(tick);
    },
    hide() { stop(); },
    last: () => last,
    onDone(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; }
  };
}

let shared: { probe: Probe; off: () => void } | null = null;
const done = new Set<() => void>();
export function startInteractionProbe(): void {
  if (shared) return;
  const p = createProbe({ raf: (cb) => requestAnimationFrame(cb), cancel: (i) => { cancelAnimationFrame(i); }, hidden: () => document.hidden });
  const o = { capture: true, passive: true } as const;
  const down = (): void => { p.input(); }, key = (e: KeyboardEvent): void => { if (!e.repeat) p.input(); };
  const vis = (): void => { if (document.hidden) p.hide(); };
  addEventListener('pointerdown', down, o); addEventListener('keydown', key, o); document.addEventListener('visibilitychange', vis);
  const un = p.onDone(() => { done.forEach((fn) => { fn(); }); });
  shared = { probe: p, off: () => { removeEventListener('pointerdown', down, o); removeEventListener('keydown', key, o); document.removeEventListener('visibilitychange', vis); un(); p.hide(); } };
}
export function stopInteractionProbe(): void { shared?.off(); shared = null; }
export const interactionOn = (): boolean => shared !== null;
export const lastInteraction = (): InteractionFrames | null => shared?.probe.last() ?? null;
export function onInteractionDone(fn: () => void): () => void { done.add(fn); return () => { done.delete(fn); }; }
