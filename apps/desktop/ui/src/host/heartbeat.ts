import { commands } from './bindings';
import { logger } from '../core/log';

const log = logger('heartbeat');

export const TICK_MS = 2000;
export const BEAT_EVERY = 5;

export function stallOf(expected: number, elapsed: number, visibleThroughout: boolean): number {
  if (!visibleThroughout) return 0;
  return Math.max(0, Math.round(elapsed - expected));
}

export interface HeartbeatDeps {
  now: () => number;
  visible: () => boolean;
  beat: (visible: boolean, stallMs: number) => Promise<{ notice: string | null }>;
  notice: (text: string) => void;
}

export function heartbeat(deps: HeartbeatDeps): { tick: () => Promise<void>; flip: () => void } {
  let last = deps.now(), worst = 0, n = 0, visibleThroughout = deps.visible();
  return {
    flip(): void { last = deps.now(); visibleThroughout = false; },
    async tick(): Promise<void> {
      const t = deps.now();
      worst = Math.max(worst, stallOf(TICK_MS, t - last, visibleThroughout && deps.visible()));
      last = t; visibleThroughout = deps.visible();
      if (++n % BEAT_EVERY !== 1) return;
      const stall = worst; worst = 0;
      try {
        const r = await deps.beat(deps.visible(), stall);
        if (r.notice) deps.notice(r.notice);
      } catch (e) { log.debug('the heartbeat did not reach the host', e); }
    }
  };
}

export function startHeartbeat(notice: (text: string) => void): void {
  const hb = heartbeat({
    now: () => performance.now(),
    visible: () => document.visibilityState === 'visible',
    beat: (visible, stallMs) => commands.webviewHeartbeat(visible, stallMs),
    notice
  });
  document.addEventListener('visibilitychange', hb.flip);
  void hb.tick();
  window.setInterval(() => { void hb.tick(); }, TICK_MS);
}
