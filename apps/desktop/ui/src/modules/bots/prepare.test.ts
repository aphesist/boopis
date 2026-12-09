// @vitest-environment jsdom
/* Before the Bots tab mounts (on first need, shell/stages.ts), the bots module counts what needs you from the store (`prepare`): the
   count at boot, a live change, and the hand-off to the mounted module, after which prepare no longer reports. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { on, resetBus } from '../../core/bus';
import { registered } from '../../core/registry';
import { data, setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { BotsEvent, DataProvider } from '../../data';
import '../cards';
import './index';

const seen: Array<{ count: number; ids: readonly string[] }> = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* no layout */ } unobserve(): void { /* no layout */ } disconnect(): void { /* no layout */ } });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => { fn(0); }, 0));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  setProvider(createMockProvider({ simulate: false }));
  seen.length = 0;
  on('hx:attention', (d) => { if (d.source === 'bots') seen.push({ count: d.count, ids: d.ids ?? [] }); });
});
afterEach(() => { resetBus(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the bots prepare', () => {
  it('counts the bots that need you from the store, follows a change, and hands off to the mounted module', async () => {
    const needing = data().bots.snapshot().bots.filter((b) => b.attention).map((b) => b.id);
    expect(needing.length).toBeGreaterThan(0);
    /* prepare's own subscription, to see it dropped at the hand-off */
    const src = data().bots, real = src.subscribe.bind(src);
    let dropped = false;
    vi.spyOn(src, 'subscribe').mockImplementationOnce((fn) => { const off = real(fn); return () => { dropped = true; off(); }; });
    registered('bots-list')?.prepare?.();
    await vi.advanceTimersByTimeAsync(5);
    expect(seen.at(-1)).toEqual({ count: needing.length, ids: needing });
    /* nina's approval decided: her attention goes, and the count follows */
    const nina = data().bots.snapshot();
    const ask = (nina.threads['nina'] ?? []).find((m) => m.kind === 'approval' && !m.resolved);
    expect(ask).toBeTruthy();
    data().bots.decide('nina', (ask as { id: string }).id, 'denied');
    await vi.advanceTimersByTimeAsync(5);
    expect(seen.at(-1)?.ids).not.toContain('nina');
    expect(seen.at(-1)?.count).toBe(needing.length - 1);
    /* mounted: prepare's subscription is dropped; what the module reports from here is its own */
    const list = document.createElement('div'), root = document.createElement('div');
    document.body.append(list, root);
    Element.prototype.scrollIntoView = (): void => undefined;
    registered('bots-list')?.mount(list);
    await vi.advanceTimersByTimeAsync(5);
    expect(dropped).toBe(true);
  });
});

describe('the bots prepare, on the store alone', () => {
  it('a resolved ask alone (no bot event after it) updates the count', async () => {
    vi.resetModules();
    const bus = await import('../../core/bus'), reg = await import('../../core/registry'), dataMod = await import('../../data');
    await import('./index');
    const bots = [{ id: 'nina', attention: 'approval' as string | null }, { id: 'kai', attention: null as string | null }];
    const fns: Array<(e: BotsEvent) => void> = [];
    dataMod.setProvider({ info: { live: false, preview: new Set(), unavailable: {} }, bots: { snapshot: () => ({ bots, threads: {} }), subscribe: (fn: (e: BotsEvent) => void) => { fns.push(fn); return () => undefined; } } } as unknown as DataProvider);
    const got: number[] = [];
    bus.on('hx:attention', (d) => { if (d.source === 'bots') got.push(d.count); });
    reg.registered('bots-list')?.prepare?.();
    await vi.advanceTimersByTimeAsync(5);
    expect(got).toEqual([1]);
    bots[0]!.attention = null;
    for (const f of fns) f({ type: 'message-resolved', botId: 'nina', messageId: 'm1', resolved: 'denied', resolvedAt: '09:00' } as BotsEvent);
    expect(got).toEqual([1, 0]);
  });
});
