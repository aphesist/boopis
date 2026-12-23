type Frame = (t: number) => void;

const STAY = 3;
const SHORTEST_MS = 50;

export interface RestingClock { ask(cb: Frame): number; wake(): void }

export function restingClock(o: {
  native: (cb: Frame) => number; now: () => number; later: (fn: () => void, ms: number) => number; forget: (id: number) => void;
  hidden: () => boolean; restFor: () => number; drawn: () => void;
}): RestingClock {
  let loop: Frame | null = null, pending = 0, stay = STAY, alarm = 0;
  const quiet = (): boolean => { if (alarm) { o.forget(alarm); alarm = 0; } return o.hidden(); };
  const rests = (): boolean => {
    const ms = o.restFor();
    if (ms < SHORTEST_MS) return false;
    if (Number.isFinite(ms)) alarm = o.later(() => { alarm = 0; wake(); }, ms);
    return true;
  };
  const ask = (cb: Frame): number => {
    loop = cb;
    if (pending) return pending;
    if (quiet() || (stay <= 0 && rests())) return 0;
    pending = o.native((t) => { pending = 0; stay--; cb(t); o.drawn(); });
    return pending;
  };
  function wake(): void { stay = STAY; if (!pending && loop) loop(o.now()); }
  return { ask, wake };
}
