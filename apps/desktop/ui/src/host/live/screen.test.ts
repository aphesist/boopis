// @vitest-environment jsdom
/* A bot's live screen on the host: sessions shared and ended by the last release, the host's events fed to the viewer, what the viewer
   sends handed back, and the real noVNC reading a recorded start of a screen. */
import { describe, expect, it, vi } from 'vitest';
import { Channel, screenSource } from './screen';
import type { ScreenDeps, Viewer, Wire } from './screen';
import { holds } from './holds';
import { novnc } from './screen-rfb';

const b64 = (b: number[]): string => btoa(String.fromCharCode(...b));
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

function rig(over: Partial<ScreenDeps> = {}) {
  const log = { watched: [] as string[], started: [] as string[], stopped: [] as string[], sent: [] as number[][], taken: [] as string[], back: [] as string[], viewers: [] as { channel: Channel; closed: boolean; hands: boolean[] }[] };
  let on: (e: Wire) => void = () => undefined;
  const deps: ScreenDeps = {
    watch: (bot, cb) => { log.watched.push(bot); on = cb; return Promise.resolve('tok-' + bot); },
    send: (_t, bytes) => { log.sent.push(bytes); return Promise.resolve(); },
    stop: (t) => { log.stopped.push(t); return Promise.resolve(); },
    start: (bot) => { log.started.push(bot); return Promise.resolve(); },
    takeOver: (t) => { log.taken.push(t); return Promise.resolve(); },
    handBack: (t) => { log.back.push(t); return Promise.resolve(); },
    viewer: (_h, channel): Viewer => { const v = { channel, closed: false, hands: [] as boolean[] }; log.viewers.push(v); return { close: () => { v.closed = true; }, hands: (on) => { v.hands.push(on); } }; },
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
  it('starts the screen by itself when the container runs with no display, and reads as starting meanwhile', async () => {
    const { src, log, say } = rig();
    const s = src.open('iris');
    await tick();
    expect(log.started).toEqual([]);   /* nothing is asked while the host has not found the container without a display */
    say({ kind: 'state', shows: 'idle' });
    expect(log.started).toEqual(['iris']);
    expect(s.shows.get()).toBe('connecting');
    say({ kind: 'state', shows: 'connecting' });
    say({ kind: 'state', shows: 'live' });
    expect(s.shows.get()).toBe('live');
    expect(log.started).toEqual(['iris']);
    s.release();
  });
  it('tries three times with a wait between, says it once, and tries afresh when the pane is opened again', async () => {
    vi.useFakeTimers();
    try {
      const notes: string[] = [];
      let calls = 0;
      const { src, say } = rig({ start: () => { calls++; return Promise.reject(new Error('no')); }, notify: (t) => { notes.push(t); } });
      const s = src.open('iris');
      await vi.advanceTimersByTimeAsync(0);
      say({ kind: 'state', shows: 'idle' });
      say({ kind: 'state', shows: 'idle' });   /* one start at a time */
      await vi.advanceTimersByTimeAsync(0);
      expect([calls, s.shows.get()]).toEqual([1, 'connecting']);
      await vi.advanceTimersByTimeAsync(1999);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toBe(2);
      await vi.advanceTimersByTimeAsync(8000);
      expect([calls, s.shows.get(), notes]).toEqual([3, 'off', ['The screen didn\'t start.']]);
      await vi.advanceTimersByTimeAsync(60000);
      expect(calls).toBe(3);
      const again = src.open('iris');   /* the pane opened again */
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toBe(4);
      again.release(); s.release();
    } finally { vi.useRealTimers(); }
  });
  it('gives up a connecting that lasts a minute and tries again', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      const { src, say } = rig({ start: () => { calls++; return Promise.resolve(); } });
      const s = src.open('iris');
      await vi.advanceTimersByTimeAsync(0);
      say({ kind: 'state', shows: 'idle' });
      await vi.advanceTimersByTimeAsync(59999);
      expect(calls).toBe(1);
      await vi.advanceTimersByTimeAsync(1 + 2000);
      expect(calls).toBe(2);
      say({ kind: 'state', shows: 'live' });
      await vi.advanceTimersByTimeAsync(120000);
      expect([calls, s.shows.get()]).toEqual([2, 'live']);
      s.release();
    } finally { vi.useRealTimers(); }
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

describe('taking control of a bot\'s screen', () => {
  it('is the host\'s word that gives the viewer its hands, and the same word that takes them back', async () => {
    const { src, log, say } = rig();
    const s = src.open('iris');
    await tick();
    say({ kind: 'open' });
    expect(log.viewers[0]?.hands).toEqual([false]);
    await s.takeOver();
    expect(log.taken).toEqual(['tok-iris']);
    expect(s.control.get()).toBe(false);   /* asking is not having it */
    say({ kind: 'control', in_control: true, why: 'taken' });
    expect(s.control.get()).toBe(true);
    expect(log.viewers[0]?.hands).toEqual([false, true]);
    say({ kind: 'open' });
    expect(log.viewers[1]?.hands).toEqual([true]);   /* a new connection of the screen starts as it was */
    await s.handBack();
    expect(log.back).toEqual(['tok-iris']);
    expect(s.control.get()).toBe(false);
    expect(log.viewers[1]?.hands).toEqual([true, false]);
    s.release();
  });
  it('tells the bot once when the person has the screen, and that they handed it back only when they did', async () => {
    const heard: string[] = [];
    const offs = [holds.on('taken', (b) => heard.push('taken ' + b)), holds.on('done', (b) => heard.push('done ' + b))];
    const { src, say } = rig();
    const s = src.open('iris');
    await tick();
    say({ kind: 'control', in_control: true, why: 'taken' });
    say({ kind: 'control', in_control: true, why: 'taken' });
    say({ kind: 'control', in_control: false, why: 'lost' });
    expect(heard).toEqual(['taken iris']);   /* losing it is not the person saying they are done */
    say({ kind: 'control', in_control: true, why: 'taken' });
    await s.handBack();
    expect(heard).toEqual(['taken iris', 'taken iris', 'done iris']);
    for (const off of offs) off();
    s.release();
  });
  it('lets the bot\'s waiting calls go when the take over ends, however it ends, and not before', async () => {
    const answered: string[] = [];
    const { src, say } = rig();
    const s = src.open('iris');
    await tick();
    await s.takeOver();
    holds.wait('iris', () => { answered.push('a'); });
    holds.wait('kai', () => { answered.push('kai'); });
    expect(answered).toEqual(['kai']);   /* a call of a bot nobody holds is never kept waiting */
    say({ kind: 'control', in_control: true, why: 'taken' });
    expect(answered).toEqual(['kai']);
    say({ kind: 'control', in_control: false, why: 'lost' });
    expect(answered).toEqual(['kai', 'a']);
    s.release();
  });
  it('keeps the bot\'s calls waiting from the press, so a card that comes before the host\'s word is not let go', async () => {
    const answered: string[] = [];
    let host: () => void = () => undefined;
    const { src } = rig({ takeOver: () => new Promise<void>((r) => { host = r; }) });
    const s = src.open('iris');
    await tick();
    const asked = s.takeOver();
    await tick();
    holds.wait('iris', () => { answered.push('early'); });
    expect(answered).toEqual([]);
    host();
    await asked;
    s.release();   /* the watch ends: so does the take over, and the call goes ahead */
    expect(answered).toEqual(['early']);
  });
  it('lets the calls go again when the host refuses, and says why in the host\'s words', async () => {
    const answered: string[] = [];
    const { src } = rig({ takeOver: () => Promise.reject({ code: 'hx.x', message: 'iris could not be paused' }) });
    const s = src.open('iris');
    await tick();
    const failed = expect(s.takeOver()).rejects.toThrow('iris could not be paused');
    await failed;
    holds.wait('iris', () => { answered.push('a'); });
    expect(answered).toEqual(['a']);
    expect(s.control.get()).toBe(false);
    s.release();
  });
  it('gives the hands back when the last holder lets go of a screen in control', async () => {
    const { src, log, say } = rig();
    const s = src.open('iris');
    await tick();
    say({ kind: 'open' });
    say({ kind: 'control', in_control: true, why: 'taken' });
    s.release();
    expect(s.control.get()).toBe(false);
    expect(log.stopped).toEqual(['tok-iris']);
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
