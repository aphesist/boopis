/* The layout scheduler (PLAN R6): every layout or style read runs in a read pass and every write in a write pass, so nothing forces a
   layout between writes. A frame's pass is its reads, then its writes; a read asked for while writes run waits for the engine's own layout. */
import { logger } from './log';

type Job = () => void;
export type Phase = 'idle' | 'read' | 'write';

const log = logger('frame');
let reads: Job[] = [], writes: Job[] = [], after: Job[] = [];
let phase: Phase = 'idle';
let frameAsked = false, afterAsked = false;
let ro: ResizeObserver | null = null, roOf: unknown = null, sentinel: HTMLElement | null = null;

const run = (q: Job[]): void => {
  /* a job may queue more of its own kind: they run in this same pass */
  for (let job = q.shift(); job; job = q.shift()) {
    try { job(); } catch (e) { log.error('a scheduled job failed', e); }
  }
};
function pass(): void {
  phase = 'read'; run(reads);
  phase = 'write'; run(writes);
  phase = 'idle';
}

function onFrame(): void {
  frameAsked = false;
  /* reads left from a missed layout tick (no ResizeObserver, nothing rendered) go first: layout is clean again at a frame's start */
  if (after.length) { reads = after.concat(reads); after = []; afterAsked = false; }
  pass();
}
function askFrame(): void {
  if (frameAsked) return;
  frameAsked = true;
  requestAnimationFrame(onFrame);
}

/* after the engine laid the page out and before it paints: a fresh ResizeObservation of a 1 px sentinel is reported in this same frame */
function onLaidOut(): void {
  if (!afterAsked) return;
  afterAsked = false;
  reads = after.concat(reads); after = [];
  pass();
  /* a second layout tick in one frame is the next frame's (the observer's depth rule), so what these writes ask waits for it */
  if (after.length) { reads = after.concat(reads); after = []; askFrame(); }
}
function askAfter(): void {
  if (afterAsked) return;
  afterAsked = true;
  if (typeof ResizeObserver !== 'function' || typeof document === 'undefined' || !document.body) { askFrame(); return; }
  if (!ro || roOf !== ResizeObserver) { ro = new ResizeObserver(onLaidOut); roOf = ResizeObserver; }
  if (!sentinel?.isConnected) {
    sentinel = document.createElement('div');
    sentinel.setAttribute('aria-hidden', 'true');
    sentinel.style.cssText = 'position:fixed;left:0;top:0;width:var(--hl, 1px);height:var(--hl, 1px);opacity:0;pointer-events:none;contain:strict';
    document.body.append(sentinel);
  }
  ro.unobserve(sentinel);
  ro.observe(sentinel);
  askFrame();   /* the safety net: a page that is not drawn reports nothing, and the next frame runs these reads first */
}

/** read layout or style in the next read pass: in the current one when called from a read, after the engine's layout when called from
    a write (the same frame, before paint), else at the next frame's start */
export function read(fn: Job): void {
  if (phase === 'read') { reads.push(fn); return; }
  if (phase === 'write') { after.push(fn); askAfter(); return; }
  reads.push(fn); askFrame();
}
/** write to the page in the next write pass: the current pass's when called from a read or a write, else the next frame's */
export function write(fn: Job): void {
  writes.push(fn);
  if (phase === 'idle') askFrame();
}
/** the pass running now; a primitive's own checks use it */
export const framePhase = (): Phase => phase;
