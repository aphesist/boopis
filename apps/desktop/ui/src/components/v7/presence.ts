/* presence (PLAN R4, R10, L-motion-5): an element enters from scale .97 and opacity 0 on the person's spring and leaves the same way. It is
   hidden only once its exit has ended, never mid-way; a reversal goes on from where it is with its velocity; reduced motion is a dip. */
import { read, write } from '../../core/frame';
import { dipFade, readMotion } from './motion';
import { drive, stopTrack, trackNow } from './spring';

export interface PresenceOpts {
  /** how it is put away once its exit ends: `hidden` (the default: out of the layout) or `visibility` (it keeps its room) */
  hide?: 'hidden' | 'visibility';
}
const KEY = 'presence';
const FROM = 0.97;
const look = ([p = 0]: readonly number[]): Keyframe => ({ opacity: p, scale: String(FROM + (1 - FROM) * p) });

interface Job { show: boolean; done: (ok: boolean) => void; promise: Promise<boolean> }
const jobs = new WeakMap<Element, Job>();
const dips = new WeakMap<Element, Animation>();
const shownNow = (el: HTMLElement): boolean =>
  el.dataset['presence'] ? el.dataset['presence'] !== 'hidden' : !el.hidden && el.style.visibility !== 'hidden';

/** show or put away `el` with its motion; true once it has arrived, false when another call took over first. `data-presence` says where
    it is: entering, shown, leaving, hidden */
export function presence(el: HTMLElement, show: boolean, o: PresenceOpts = {}): Promise<boolean> {
  const prev = jobs.get(el);
  if (prev?.show === show) return prev.promise;
  if (!prev && shownNow(el) === show) return Promise.resolve(true);
  prev?.done(false);
  let done: (ok: boolean) => void = () => undefined;
  const promise = new Promise<boolean>((r) => { done = r; });
  const job: Job = { show, done, promise };
  jobs.set(el, job);
  read(() => {
    if (jobs.get(el) !== job) return;
    const m = readMotion(el), now = trackNow(el, KEY);
    write(() => {
      if (jobs.get(el) !== job) return;
      if (show) { el.hidden = false; if (el.style.visibility === 'hidden') el.style.visibility = ''; }
      el.dataset['presence'] = show ? 'entering' : 'leaving';
      dips.get(el)?.cancel();
      let anim: Animation;
      if (m.reduced) { stopTrack(el, KEY); anim = dipFade(el, m.dip, !show); dips.set(el, anim); } else {
        anim = drive(el, KEY, { from: [now?.value[0] ?? (show ? 0 : 1)], to: [show ? 1 : 0], velocity: [now?.velocity[0] ?? 0], rest: [0.002], frame: look, spring: m.spring, duration: m.duration, hold: !show });
      }
      void anim.finished.then(() => { if (jobs.get(el) === job) arrived(el, job, o); }, () => undefined);
    });
  });
  return promise;
}

/* an exit holds its last frame until the element is put away, so it never shows again for a frame in between */
function arrived(el: HTMLElement, job: Job, o: PresenceOpts): void {
  jobs.delete(el);
  if (!job.show) { if (o.hide === 'visibility') el.style.visibility = 'hidden'; else el.hidden = true; }
  el.dataset['presence'] = job.show ? 'shown' : 'hidden';
  stopTrack(el, KEY);
  dips.get(el)?.cancel(); dips.delete(el);
  job.done(true);
}
