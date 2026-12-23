type Frame = (t: number) => void;

const STAY = 3;

export interface RestingClock { ask(cb: Frame): number; wake(): void }

export function restingClock(o: { native: (cb: Frame) => number; now: () => number; hidden: () => boolean; atRest: () => boolean; drawn: () => void }): RestingClock {
  let loop: Frame | null = null, pending = 0, stay = STAY;
  const ask = (cb: Frame): number => {
    loop = cb;
    if (pending) return pending;
    if (o.hidden() || (stay <= 0 && o.atRest())) return 0;
    pending = o.native((t) => { pending = 0; stay--; cb(t); o.drawn(); });
    return pending;
  };
  return {
    ask,
    wake(): void { stay = STAY; if (!pending && loop) loop(o.now()); }
  };
}
