/* Stand-ins for the motion primitives' unit tests in jsdom, which has no frame clock, no ResizeObserver and no Web Animations: a frame is
   the rAF callbacks, then the layout tick's observers; an animation records its keyframes and finishes when told. */
import { vi } from 'vitest';

export interface FakeAnim {
  keyframes: Keyframe[]; options: KeyframeAnimationOptions; currentTime: number; playState: AnimationPlayState;
  finished: Promise<FakeAnim>; finish(): void; cancel(): void;
}
let rafs: FrameRequestCallback[] = [];
let ticks: Array<() => void> = [];
export const anims: FakeAnim[] = [];

class FakeRO {
  constructor(private cb: ResizeObserverCallback) {}
  observe(): void { ticks.push(() => { this.cb([], this as unknown as ResizeObserver); }); }
  unobserve(): void { /* the next observe reports afresh */ }
  disconnect(): void { ticks = []; }
}
function animate(this: Element, keyframes: Keyframe[] | PropertyIndexedKeyframes | null, o?: number | KeyframeAnimationOptions): Animation {
  let ok: (a: FakeAnim) => void = () => undefined, no: (e: unknown) => void = () => undefined;
  const a: FakeAnim = {
    keyframes: Array.isArray(keyframes) ? keyframes : [], options: typeof o === 'object' ? o : {}, currentTime: 0, playState: 'running',
    finished: new Promise<FakeAnim>((y, n) => { ok = y; no = n; }),
    finish() { if (a.playState !== 'running') return; a.playState = 'finished'; a.currentTime = Number(a.options.duration ?? 0); ok(a); },
    cancel() { if (a.playState === 'idle') return; a.playState = 'idle'; no(new DOMException('cancelled', 'AbortError')); }
  };
  a.finished.catch(() => undefined);
  (a as FakeAnim & { target: Element }).target = this;
  anims.push(a);
  return a as unknown as Animation;
}

/** install the stand-ins; call in beforeEach, then import the primitive afresh (vi.resetModules) so its scheduler starts empty */
export function fakeFrames(): void {
  rafs = []; ticks = []; anims.length = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { rafs.push(cb); return rafs.length; });
  vi.stubGlobal('ResizeObserver', FakeRO);
  Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true, writable: true });
}
/** one frame: its rAF callbacks, then the layout tick; and the microtasks after each */
async function frame(): Promise<void> {
  const q = rafs; rafs = [];
  for (const f of q) f(0);
  await Promise.resolve();
  const t = ticks; ticks = [];
  for (const f of t) f();
  await Promise.resolve();
}
export async function frames(n: number): Promise<void> { for (let i = 0; i < n; i++) await frame(); }
/** the animations started on `el` */
export const animsOf = (el: Element): FakeAnim[] => anims.filter((a) => (a as FakeAnim & { target: Element }).target === el);
/** give `el` a box; `onRead` sees every read of it (a test asserts the pass) */
export function boxOf(el: Element, get: () => { x: number; y: number; w: number; h: number }, onRead?: () => void): void {
  el.getBoundingClientRect = (): DOMRect => { onRead?.(); const b = get(); return { left: b.x, top: b.y, width: b.w, height: b.h, right: b.x + b.w, bottom: b.y + b.h, x: b.x, y: b.y, toJSON: () => b } as DOMRect; };
}
/** reduced motion on or off for matchMedia */
export function reduce(on: boolean): void {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('reduce'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
}
