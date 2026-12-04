/* The frame times of the last interaction, for Settings > Diagnostics. A click or a key starts one rAF loop that ends a second
   later; at rest nothing runs (G4, R8). The answer is kept in memory only. */
import { summarizeFrames } from './frame-stats';

/** what the last interaction's frames came to */
export interface InteractionFrames { p95: number; max: number; over20: number; frames: number }

const WINDOW_MS = 1000;
const SLOW_MS = 20;

export interface ProbeDeps {
  raf: (cb: (t: number) => void) => number;
  cancel: (id: number) => void;
  hidden: () => boolean;
}

export interface Probe {
  /** an input happened: measure the next second (a newer input starts the window again) */
  input(): void;
  /** the page was hidden: drop a window in progress, its frames would be stale */
  hide(): void;
  last(): InteractionFrames | null;
  /** called when a window ends; returns the way to stop listening */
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

let shared: Probe | null = null;
/** the page's one probe, listening for a pointer press or a key (passive, capture: it never delays an input) */
export function startInteractionProbe(): Probe {
  if (shared) return shared;
  const p = (shared = createProbe({ raf: (cb) => requestAnimationFrame(cb), cancel: (i) => { cancelAnimationFrame(i); }, hidden: () => document.hidden }));
  const o = { capture: true, passive: true } as const;
  addEventListener('pointerdown', () => { p.input(); }, o);
  addEventListener('keydown', (e) => { if (!e.repeat) p.input(); }, o);
  document.addEventListener('visibilitychange', () => { if (document.hidden) p.hide(); });
  return p;
}
/** the probe if it has started (Diagnostics reads it; nothing starts it from there) */
export const interactionProbe = (): Probe | null => shared;
