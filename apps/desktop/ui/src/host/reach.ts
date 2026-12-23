import { asHostError } from './bridge';

const TRIES = 3;
const pause = (ms: number): Promise<void> => new Promise((done) => { setTimeout(done, ms); });

export async function reach<T>(go: () => Promise<T>, wait: (ms: number) => Promise<void> = pause): Promise<T> {
  for (let tried = 1; ; tried += 1) {
    try { return await go(); } catch (e) {
      if (tried >= TRIES || asHostError(e).code !== 'hx.engine.unavailable') throw e;
      await wait(tried * 1000);
    }
  }
}
