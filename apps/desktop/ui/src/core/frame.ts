import { logger } from './log';

type Job = () => void;
export type Phase = 'idle' | 'read' | 'write';

const log = logger('frame');
let reads: Job[] = [], writes: Job[] = [], after: Job[] = [];
let phase: Phase = 'idle';
let frameAsked = false, afterAsked = false;
let ro: ResizeObserver | null = null, roOf: unknown = null, sentinel: HTMLElement | null = null;

const run = (q: Job[]): void => {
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
  if (after.length) { reads = after.concat(reads); after = []; afterAsked = false; }
  pass();
}
function askFrame(): void {
  if (frameAsked) return;
  frameAsked = true;
  requestAnimationFrame(onFrame);
}

function onLaidOut(): void {
  if (!afterAsked) return;
  afterAsked = false;
  reads = after.concat(reads); after = [];
  pass();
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
  askFrame();
}

export function read(fn: Job): void {
  if (phase === 'read') { reads.push(fn); return; }
  if (phase === 'write') { after.push(fn); askAfter(); return; }
  reads.push(fn); askFrame();
}
export function write(fn: Job): void {
  writes.push(fn);
  if (phase === 'idle') askFrame();
}
export const framePhase = (): Phase => phase;
