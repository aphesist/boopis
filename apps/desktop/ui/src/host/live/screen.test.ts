// @vitest-environment jsdom
/* A bot's live screen on the host: sessions shared and ended by the last release, the host's events fed to the viewer, what the viewer
   sends handed back, and the real noVNC reading a recorded start of a screen. */
import { describe, expect, it, vi } from 'vitest';
import { Channel, screenSource } from './screen';
import type { ScreenDeps, Viewer, Wire } from './screen';
import { novnc } from './screen-rfb';

const b64 = (b: number[]): string => btoa(String.fromCharCode(...b));
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

function rig(over: Partial<ScreenDeps> = {}) {
  const log = { watched: [] as string[], started: [] as string[], stopped: [] as string[], sent: [] as number[][], viewers: [] as { channel: Channel; closed: boolean }[] };
  let on: (e: Wire) => void = () => undefined;
  const deps: ScreenDeps = {
    watch: (bot, cb) => { log.watched.push(bot); on = cb; return Promise.resolve('tok-' + bot); },
    send: (_t, bytes) => { log.sent.push(bytes); return Promise.resolve(); },
    stop: (t) => { log.stopped.push(t); return Promise.resolve(); },
    start: (bot) => { log.started.push(bot); return Promise.resolve(); },
    viewer: (_h, channel): Viewer => { const v = { channel, closed: false }; log.viewers.push(v); return { close: () => { v.closed = true; } }; },
    ...over
  };
  return { src: screenSource(deps), log, say: (e: Wire) => { on(e); } };
}

describe('a bot\'s screen on the host', () => {
  it('is one watch for every holder, ended by the last release', async () => {
    const { src, log } = rig();
    const a = src.open('iris'), b = src.open('iris');
    await tick();
    expect(log.watched).toEqual(['iris']);
    a.release(); a.release();
    expect(log.stopped).toEqual([]);
    b.release();
    expect(log.stopped).toEqual(['tok-iris']);
  });
  it('ends a watch that was let go before the host answered', async () => {
    const { src, log } = rig();
    src.open('iris').release();
    await tick();
    expect(log.stopped).toEqual(['tok-iris']);
  });
  it('shows what the host says, feeds a new connection to a viewer, and closes it when the screen stops being live', async () => {
    const { src, log, say } = rig();
    const s = src.open('iris');
    await tick();
    expect(s.shows.get()).toBe('connecting');
    say({ kind: 'state', shows: 'connecting' });
    say({ kind: 'open' });
    expect(log.viewers).toHaveLength(1);
    const got: number[][] = [];
    (log.viewers[0] as { channel: Channel }).channel.onmessage = (e) => { got.push([...new Uint8Array(e.data)]); };
    say({ kind: 'data', bytes: b64([82, 70, 66]) });
    expect(got).toEqual([[82, 70, 66]]);
    say({ kind: 'state', shows: 'live' });
    expect(s.shows.get()).toBe('live');
    expect(log.viewers[0]?.closed).toBe(false);
    say({ kind: 'state', shows: 'connecting' });
    expect(log.viewers[0]?.closed).toBe(true);
    expect(s.shows.get()).toBe('connecting');
    say({ kind: 'open' });
    expect(log.viewers).toHaveLength(2);
    s.release();
  });
  it('hands what the viewer sends back to the host, by this watch\'s token', async () => {
    const { src, log, say } = rig();
    const s = src.open('iris');
    await tick();
    say({ kind: 'open' });
    (log.viewers[0] as { channel: Channel }).channel.send(new Uint8Array([3, 1, 0]));
    expect(log.sent).toEqual([[3, 1, 0]]);
    s.release();
  });
  it('keeps what the viewer says before the host has answered, and sends it in order once it has', async () => {
    let answer: (t: string) => void = () => undefined;
    let on: (e: Wire) => void = () => undefined;
    const { src, log } = rig({ watch: (_b, cb) => { on = cb; return new Promise<string>((r) => { answer = r; }); } });
    const s = src.open('iris');
    on({ kind: 'open' });
    const channel = (log.viewers[0] as { channel: Channel }).channel;
    channel.send(new Uint8Array([1]));
    channel.send(new Uint8Array([2]));
    expect(log.sent).toEqual([]);
    answer('tok');
    await tick();
    expect(log.sent).toEqual([[1], [2]]);
    channel.send(new Uint8Array([3]));
    expect(log.sent).toEqual([[1], [2], [3]]);
    s.release();
  });
  it('starts a screen only when asked', async () => {
    const { src, log } = rig();
    src.open('iris');
    await tick();
    expect(log.started).toEqual([]);
    await src.start('iris');
    expect(log.started).toEqual(['iris']);
  });
  it('says off when there is no screen to watch, and has no picture before it is live', async () => {
    const { src } = rig({ watch: () => Promise.reject(new Error('no')) });
    const s = src.open('iris');
    await tick();
    expect(s.shows.get()).toBe('off');
    expect(s.snapshot()).toBeNull();
    s.release();
  });
  it('mounts the picture\'s element where it is asked and takes it away', () => {
    const { src } = rig();
    const s = src.open('iris');
    const into = document.createElement('div');
    s.mount(into);
    expect(into.querySelector('.bt-screen-holder')).not.toBeNull();
    s.unmount();
    expect(into.children).toHaveLength(0);
    s.release();
  });
  it('is shaped as noVNC asks of a channel', () => {
    const c = new Channel(() => undefined);
    const props = [...Object.keys(c), ...Object.getOwnPropertyNames(Object.getPrototypeOf(c))];
    for (const p of ['send', 'close', 'binaryType', 'onerror', 'onmessage', 'onopen', 'protocol', 'readyState']) expect(props).toContain(p);
  });
});

describe('noVNC over the host\'s channel', () => {
  it('answers a screen\'s version with its own', async () => {
    vi.stubGlobal('ResizeObserver', class { observe(): void { /* jsdom has no layout */ } disconnect(): void { /* nothing watched */ } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, { get: () => () => ({ data: new Uint8ClampedArray(4) }) }) as unknown as CanvasRenderingContext2D);
    const sent: number[][] = [];
    const channel = new Channel((b) => { sent.push([...b]); });
    const holder = document.createElement('div');
    document.body.append(holder);
    const v = novnc(holder, channel);
    channel.deliver(new TextEncoder().encode('RFB 003.008\n'));
    await vi.waitFor(() => { expect(sent.length).toBeGreaterThan(0); });
    expect(new TextDecoder().decode(new Uint8Array(sent[0] as number[]))).toBe('RFB 003.008\n');
    v.close();
    holder.remove();
  });
});
