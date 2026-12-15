/* The price catalogue's keeper: it asks late, asks the plugin only (never a socket of its own), is quiet, and backs off. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRICES_MAX_AGE_S, keepPrices } from './prices';

const MIN = 60_000;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('keepPrices', () => {
  it('asks nothing at start, then asks the plugin to keep the file within a day', async () => {
    const plugin = vi.fn().mockResolvedValue({ skipped: 'fresh', age_s: 5 });
    const stop = keepPrices(plugin, { delayMs: 20_000, everyMs: 6 * 60 * MIN });
    expect(plugin).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(19_999);
    expect(plugin).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(plugin).toHaveBeenCalledTimes(1);
    expect(plugin).toHaveBeenCalledWith('prices.refresh', { max_age_s: PRICES_MAX_AGE_S });
    expect(PRICES_MAX_AGE_S).toBe(86_400);
    stop();
  });

  it('asks again at the slow pace after it went well', async () => {
    const plugin = vi.fn().mockResolvedValue({ ok: true });
    const stop = keepPrices(plugin, { delayMs: 1000, everyMs: 6 * 60 * MIN });
    await vi.advanceTimersByTimeAsync(1001);
    await vi.advanceTimersByTimeAsync(6 * 60 * MIN - 10);
    expect(plugin).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(plugin).toHaveBeenCalledTimes(2);
    stop();
  });

  it('is quiet on a failure, retries sooner with a growing wait, and never past the slow pace', async () => {
    const plugin = vi.fn().mockRejectedValue(new Error('hx.prices.unavailable: could not fetch'));
    const stop = keepPrices(plugin, { delayMs: 0, everyMs: 25 * MIN, retryMs: 10 * MIN });
    await vi.advanceTimersByTimeAsync(1);
    expect(plugin).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(plugin).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(19 * MIN);
    expect(plugin).toHaveBeenCalledTimes(2);   /* the second wait is 20 minutes */
    await vi.advanceTimersByTimeAsync(2 * MIN);
    expect(plugin).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(25 * MIN + 1);   /* capped at the slow pace */
    expect(plugin).toHaveBeenCalledTimes(4);
    stop();
  });

  it('keeps the slow pace when the setting is off, and stops when told to', async () => {
    const plugin = vi.fn().mockRejectedValue(new Error('plugin_rpc_failed: PricesDisabledError: hx.prices.disabled: off'));
    const stop = keepPrices(plugin, { delayMs: 0, everyMs: 60 * MIN, retryMs: MIN });
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(30 * MIN);
    expect(plugin).toHaveBeenCalledTimes(1);
    stop();
    await vi.advanceTimersByTimeAsync(120 * MIN);
    expect(plugin).toHaveBeenCalledTimes(1);
  });
});

describe('the live provider keeps the catalogue', () => {
  it('asks the plugin for it a while after start, once ready, and a failed answer is no event', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { createMockProvider } = await import('../../data/mock-provider');
    const { GatewayClient } = await import('../gateway');
    const { createLiveProvider } = await import('../live-provider');
    const { FakeHost } = await import('../testing');
    const host = new FakeHost();
    host.autoReply = (f) => {
      const id = f['id'];
      if (f['method'] === 'session.list') host.result(id, { sessions: [] });
      else if (f['method'] === 'plugin.boopis.prices.refresh') host.error(id, -32000, 'hx.prices.unavailable: could not fetch');
      else host.error(id, -32601, 'unexpected ' + String(f['method']));
    };
    const client = new GatewayClient(host);
    await client.connect();
    const provider = createLiveProvider({ defaultFolder: '/work/proj', client, now: () => new Date(2026, 11, 15), mock: createMockProvider({ simulate: false }) });
    await provider.ready;
    const asked = (): unknown[] => host.sent.filter((s) => s.frame['method'] === 'plugin.boopis.prices.refresh').map((s) => s.frame['params']);
    expect(asked()).toEqual([]);   /* nothing at start */
    await vi.advanceTimersByTimeAsync(21_000);
    expect(asked()).toEqual([{ max_age_s: 86_400 }]);
  });
});
