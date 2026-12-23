import { read, write } from '../../core/frame';
import { dipFade, readMotion, takeTurn } from './motion';
import type { Turn } from './motion';
import { drive, stopTrack, trackNow } from './spring';

export interface PresenceOpts {
  hide?: 'hidden' | 'visibility';
}
const KEY = 'presence', SCALE = 'presence-scale';
const FROM = 0.97;
const fade = ([p = 0]: readonly number[]): Keyframe => ({ opacity: p });
const grow = ([p = 0]: readonly number[]): Keyframe => ({ scale: String(FROM + (1 - FROM) * p) });

const jobs = new WeakMap<Element, Turn>();
const dips = new WeakMap<Element, Animation>();
const shownNow = (el: HTMLElement): boolean =>
  el.dataset['presence'] ? el.dataset['presence'] !== 'hidden' : !el.hidden && el.style.visibility !== 'hidden';

export function presence(el: HTMLElement, show: boolean, o: PresenceOpts = {}): Promise<boolean> {
  const job = takeTurn(jobs, el, show, shownNow(el));
  if (job instanceof Promise) return job;
  read(() => {
    if (jobs.get(el) !== job) return;
    const m = readMotion(el), now = trackNow(el, KEY);
    write(() => {
      if (jobs.get(el) !== job) return;
      if (show) { el.hidden = false; if (el.style.visibility === 'hidden') el.style.visibility = ''; }
      el.dataset['presence'] = show ? 'entering' : 'leaving';
      dips.get(el)?.cancel();
      let anim: Animation;
      if (m.reduced) { stopTrack(el, KEY); stopTrack(el, SCALE); anim = dipFade(el, m.dip, !show); dips.set(el, anim); } else {
        const run = { from: [now?.value[0] ?? (show ? 0 : 1)], to: [show ? 1 : 0], velocity: [now?.velocity[0] ?? 0], rest: [0.002], spring: m.spring, duration: m.duration, hold: !show };
        anim = drive(el, KEY, { ...run, frame: fade });
        drive(el, SCALE, { ...run, frame: grow, composite: 'add' });
      }
      void anim.finished.then(() => { if (jobs.get(el) === job) arrived(el, job, o); }, () => undefined);
    });
  });
  return job.promise;
}

function arrived(el: HTMLElement, job: Turn, o: PresenceOpts): void {
  jobs.delete(el);
  if (!job.on) { if (o.hide === 'visibility') el.style.visibility = 'hidden'; else el.hidden = true; }
  el.dataset['presence'] = job.on ? 'shown' : 'hidden';
  stopTrack(el, KEY); stopTrack(el, SCALE);
  dips.get(el)?.cancel(); dips.delete(el);
  job.done(true);
}
