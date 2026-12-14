/* A bot's live screen on the host (spec bots-computer 2b): the host's watch feeds a noVNC through a WebSocket-shaped channel,
   view only until the person takes control. One session per bot, shared, ended by the last release. */
import type { ScreenSession, ScreenShows, ScreenSource } from '../../data/places';
import type { ScreenEvent } from '../bindings';
import { store } from '../../data/store';
import { logger } from '../../core/log';
import { holds } from './holds';

const log = logger('screen');

/** what the host's watch says: what the screen shows, a new connection to its display, or bytes (base64) */
export type Wire = ScreenEvent;
/** the viewer, which the channel's data goes to */
export interface Viewer { close(): void; /** keys, pointer and clipboard are the person's (on) or nobody's (off) */ hands?(on: boolean): void }

/** the part of a WebSocket noVNC asks of the channel it is given (core/websock.js `rawChannelProps`) */
export class Channel {
  binaryType = 'arraybuffer';
  protocol = '';
  readyState = 1;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  constructor(private readonly out: (bytes: Uint8Array) => void) {}
  send(data: ArrayBufferView | ArrayBufferLike): void {
    this.out(ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data));
  }
  close(): void { this.readyState = 3; this.onclose?.(); }
  /** bytes from the screen */
  deliver(bytes: Uint8Array): void { this.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }); }
}

export interface ScreenDeps {
  /** start the host's watch of `bot`, handing its events to `on`; the answer is the watch's token */
  watch(bot: string, on: (e: Wire) => void): Promise<string>;
  send(token: string, bytes: number[]): Promise<unknown>;
  /** the engine's `display.start` for the bot, through the gateway: asked when a watch finds the container with no display */
  start(bot: string): Promise<unknown>;
  stop(token: string): Promise<unknown>;
  /** the host's take over of the watch: the bot is held, the engine's control taken, then input passes */
  takeOver(token: string): Promise<unknown>;
  handBack(token: string): Promise<unknown>;
  /** the viewer of one connection, shown in `holder` */
  viewer(holder: HTMLElement, channel: Channel): Viewer;
}

const bytesOf = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

interface Shared {
  refs: number; shows: ReturnType<typeof store<ScreenShows>>; control: ReturnType<typeof store<boolean>>; holder: HTMLElement;
  takeOver(): Promise<void>; handBack(): Promise<void>; end(): void;
}
const words = (e: unknown): Error => new Error(typeof e === 'object' && e && 'message' in e && typeof e.message === 'string' && e.message ? e.message : 'The screen could not be taken');

export function screenSource(d: ScreenDeps): ScreenSource {
  const all = new Map<string, Shared>();
  const start = (bot: string): Shared => {
    const shows = store<ScreenShows>('connecting'), control = store<boolean>(false);
    const holder = document.createElement('div');
    holder.className = 'bt-screen-holder';
    let settle: { ok(t: string): void; no(e: unknown): void } = { ok: () => undefined, no: () => undefined };
    let token: string | null = null, ended = false, channel: Channel | null = null, viewer: Viewer | null = null;
    const waiting: number[][] = [];   /* what the viewer said before the host answered with the watch's token, in order */
    const post = (t: string, bytes: number[]): void => { d.send(t, bytes).catch((err: unknown) => { log.debug('screen send failed', err); }); };
    const drop = (): void => { viewer?.close(); viewer = null; channel = null; holder.replaceChildren(); };
    /* the person has the screen or not: the viewer's hands follow; the bot's waiting calls are let go when it ends */
    const hands = (on: boolean): void => {
      if (on && !control.get()) holds.say('taken', bot);
      control.set(on);
      viewer?.hands?.(on);
      if (on) holds.begin(bot); else holds.end(bot);
    };
    /* the container runs and no display does: the screen is started here, never by a button; it reads as starting meanwhile (owner, 14 December 2026) */
    const begin = (): void => {
      shows.set('connecting');
      d.start(bot).catch((err: unknown) => { log.debug('the screen did not start', err); if (!ended) shows.set('off'); });
    };
    const on = (e: Wire): void => {
      if (ended) return;
      if (e.kind === 'control') { hands(e.in_control); return; }
      if (e.kind === 'state') {
        if (e.shows !== 'live') drop();
        if (e.shows === 'idle') { begin(); return; }
        shows.set(e.shows);
        return;
      }
      if (e.kind === 'open') {
        drop();
        const ch = new Channel((bytes) => { if (token) post(token, Array.from(bytes)); else waiting.push(Array.from(bytes)); });
        channel = ch;
        try { viewer = d.viewer(holder, ch); viewer.hands?.(control.get()); } catch (err) { log.warn('the screen viewer did not start', err); drop(); }
        return;
      }
      try { channel?.deliver(bytesOf(e.bytes)); } catch (err) { log.warn('the screen could not read what the host sent', err); }
    };
    const ready = new Promise<string>((ok, no) => { settle = { ok, no }; });
    ready.catch(() => undefined);
    d.watch(bot, on).then((t) => { settle.ok(t); token = t; if (ended) void d.stop(t).catch(() => undefined); else for (const b of waiting.splice(0)) post(t, b); }, (err: unknown) => { log.debug('no screen to watch', err); settle.no(err); shows.set('off'); });
    return {
      refs: 0, shows, control, holder,
      /* the bot's calls wait from the moment the person asks, not the host's word; a refusal lets them go again */
      async takeOver() {
        const t = await ready.catch(() => { throw words(null); });
        holds.begin(bot);
        try { await d.takeOver(t); } catch (e) { if (!control.get()) holds.end(bot); throw words(e); }
      },
      async handBack() { if (token) await d.handBack(token).catch((e: unknown) => { throw words(e); }); hands(false); holds.say('done', bot); },
      end: () => { ended = true; drop(); if (control.get() || token) hands(false); if (token) void d.stop(token).catch(() => undefined); }
    };
  };
  return {
    open(bot) {
      let s = all.get(bot);
      if (!s) { s = start(bot); all.set(bot, s); }
      const mine = s;
      mine.refs++;
      let into: HTMLElement | null = null, gone = false;
      return {
        shows: mine.shows,
        control: mine.control,
        takeOver: () => mine.takeOver(),
        handBack: () => mine.handBack(),
        snapshot() {
          const c = mine.holder.querySelector('canvas');
          if (!c || !c.width || !c.height || mine.shows.get() !== 'live') return null;
          try { return c.toDataURL('image/jpeg', 0.6); } catch { return null; }
        },
        mount(el) { into = el; el.append(mine.holder); },
        unmount() { if (into && mine.holder.parentElement === into) mine.holder.remove(); into = null; },
        release() {
          if (gone) return;
          gone = true;
          this.unmount();
          if (--mine.refs <= 0) { mine.end(); if (all.get(bot) === mine) all.delete(bot); }
        }
      } satisfies ScreenSession;
    }
  };
}
