/* The price catalogue, kept fresh (ADR-0012): the plugin's `prices.refresh` fetches it, this page only asks, late and quiet.
   Without the file every model is unpriced, so costs stay unknown, never zero. */
import { logger } from '../../core/log';

const log = logger('prices');
type Plugin = (method: string, params: Record<string, unknown>) => Promise<unknown>;

export const PRICES_MAX_AGE_S = 24 * 60 * 60;
const MINUTE = 60_000;

export interface PricesTiming {
  /** the first ask, after start */
  delayMs?: number;
  /** between asks once one went well (or the setting is off) */
  everyMs?: number;
  /** the wait after the first failure; it doubles up to `everyMs` */
  retryMs?: number;
}

/** ask the plugin to keep the catalogue within a day old; returns what stops it (a setting that is off is refused in the plugin) */
export function keepPrices(plugin: Plugin, timing: PricesTiming = {}): () => void {
  const delayMs = timing.delayMs ?? 20_000, everyMs = timing.everyMs ?? 6 * 60 * MINUTE, retryMs = timing.retryMs ?? 10 * MINUTE;
  let timer: ReturnType<typeof setTimeout> | undefined, stopped = false, failures = 0;
  const later = (ms: number): void => { if (!stopped) timer = setTimeout(() => { void ask(); }, ms); };
  async function ask(): Promise<void> {
    try {
      const r = await plugin('prices.refresh', { max_age_s: PRICES_MAX_AGE_S });
      failures = 0;
      const skipped = r && typeof r === 'object' ? (r as Record<string, unknown>)['skipped'] : undefined;
      log.debug(skipped === 'fresh' ? 'the price catalogue is fresh' : 'the price catalogue was fetched');
      later(everyMs);
    } catch (e) {
      if (String(e instanceof Error ? e.message : e).includes('hx.prices.disabled')) { log.debug('fetching prices is switched off in the settings'); later(everyMs); return; }
      failures += 1;
      log.debug('the price catalogue was not fetched; costs stay unknown until it is', e);
      later(Math.min(everyMs, retryMs * 2 ** (failures - 1)));
    }
  }
  later(delayMs);
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}
