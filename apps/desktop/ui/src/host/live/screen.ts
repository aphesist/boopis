import type { ScreenSession, ScreenShows, ScreenSource } from '../../data/places';
import type { ScreenEvent } from '../bindings';
import { store } from '../../data/store';
import { logger } from '../../core/log';
import { holds } from './holds';

const log = logger('screen');

export type Wire = ScreenEvent;
export interface Viewer { close(): void; hands?(on: boolean): void }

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
  deliver(bytes: Uint8Array): void { this.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }); }
}

export interface ScreenDeps {
  watch(bot: string, on: (e: Wire) => void): Promise<string>;
  send(token: string, bytes: number[]): Promise<unknown>;
  start(bot: string): Promise<unknown>;
  notify?(text: string): void;
  stop(token: string): Promise<unknown>;
  takeOver(token: string): Promise<unknown>;
  handBack(token: string): Promise<unknown>;
  viewer(holder: HTMLElement, channel: Channel): Viewer;
}

const bytesOf = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

interface Shared {
  refs: number; shows: ReturnType<typeof store<ScreenShows>>; control: ReturnType<typeof store<boolean>>; holder: HTMLElement;
  takeOver(): Promise<void>; handBack(): Promise<void>; end(): void;
  reopen(): void;
}
const START_TRIES = 3;
const START_BACKOFF = [2000, 8000, 30000] as const;
const START_TIMEOUT = 60000;
const START_FAILED = 'The screen didn\'t start.';
const words = (e: unknown): Error => new Error(typeof e === 'object' && e && 'message' in e && typeof e.message === 'string' && e.message ? e.message : 'The screen could not be taken');

export function screenSource(d: ScreenDeps): ScreenSource {
  const all = new Map<string, Shared>();
  const start = (bot: string): Shared => {
    const shows = store<ScreenShows>('connecting'), control = store<boolean>(false);
    const holder = document.createElement('div');
    holder.className = 'bt-screen-holder';
    let settle: { ok(t: string): void; no(e: unknown): void } = { ok: () => undefined, no: () => undefined };
    let token: string | null = null, ended = false, channel: Channel | null = null, viewer: Viewer | null = null;
    const waiting: number[][] = [];
    const post = (t: string, bytes: number[]): void => { d.send(t, bytes).catch((err: unknown) => { log.debug('screen send failed', err); }); };
    const drop = (): void => { viewer?.close(); viewer = null; channel = null; holder.replaceChildren(); };
    const hands = (on: boolean): void => {
      if (on && !control.get()) holds.say('taken', bot);
      control.set(on);
      viewer?.hands?.(on);
      if (on) holds.begin(bot); else holds.end(bot);
    };
    let tries = 0, starting = false, wanted = false, failed = false;
    let retry: ReturnType<typeof setTimeout> | undefined, giveUp: ReturnType<typeof setTimeout> | undefined;
    const quiet = (): void => { clearTimeout(retry); clearTimeout(giveUp); retry = undefined; giveUp = undefined; };
    const lost = (): void => {
      starting = false;
      clearTimeout(giveUp);
      if (ended) return;
      if (tries >= START_TRIES) { failed = true; quiet(); shows.set('off'); d.notify?.(START_FAILED); return; }
      shows.set('connecting');
      retry = setTimeout(() => { retry = undefined; begin(); }, START_BACKOFF[tries - 1] ?? START_BACKOFF[0]);
    };
    function begin(): void {
      wanted = true;
      if (ended || starting || retry !== undefined || failed) return;
      tries++;
      starting = true;
      shows.set('connecting');
      giveUp = setTimeout(() => { giveUp = undefined; if (starting || shows.get() === 'connecting') lost(); }, START_TIMEOUT);
      d.start(bot).then(() => { starting = false; }, (err: unknown) => { log.debug('the screen did not start', err); lost(); });
    }
    const on = (e: Wire): void => {
      if (ended) return;
      if (e.kind === 'control') { hands(e.in_control); return; }
      if (e.kind === 'state') {
        if (e.shows !== 'live') drop();
        if (e.shows === 'idle') { begin(); return; }
        if (e.shows !== 'connecting') { quiet(); starting = false; }
        if (e.shows === 'live') { tries = 0; wanted = false; }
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
      async takeOver() {
        const t = await ready.catch(() => { throw words(null); });
        holds.begin(bot);
        try { await d.takeOver(t); } catch (e) { if (!control.get()) holds.end(bot); throw words(e); }
      },
      async handBack() { if (token) await d.handBack(token).catch((e: unknown) => { throw words(e); }); hands(false); holds.say('done', bot); },
      reopen() { if (failed && wanted) { failed = false; tries = 0; begin(); } },
      end: () => { ended = true; quiet(); drop(); if (control.get() || token) hands(false); if (token) void d.stop(token).catch(() => undefined); }
    };
  };
  return {
    open(bot) {
      let s = all.get(bot);
      if (!s) { s = start(bot); all.set(bot, s); }
      const mine = s;
      mine.refs++;
      mine.reopen();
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
