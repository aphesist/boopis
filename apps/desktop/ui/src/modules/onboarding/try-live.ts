/* Try it, live (feedforward section 13 steps 2 and 3): the session composer's own reading on a composer the draft is written into once,
   live or recorded as decided before it (`startLive`); any mark opens its menu (a press or Alt+Down); the person may type their own. */
import { kit } from '@boopis/ui';
import type { ReadRequest, ReadResult } from '../../data/feedforward-types';
import { esc } from '../../core/dom';
import { readsHere } from '../../core/settings';
import { composerReading } from '../session/reading';
import { v7Attrs } from '../session/s0';
import { recordedRead, TRY_DRAFT, TRY_WAIT_MS } from './try-it';
import type { TryReader } from './try-it';

/** about 25 characters a second (section 13 step 2), so the read waits for the real pause at the end */
export const TYPE_MS = 40;
/** the recording's pause after its first words: longer than the reader's wait after a word (`TIMING.afterWord`) */
export const PAUSE_MS = 900;
/** the page's entrance (the SetupPage's step) before the writing starts, so it is written from empty in front of the person */
export const START_MS = 800;
/** how long the page waits for the reader's first answer before the writing starts: live or recorded is decided by then */
export const DECIDE_MS = 2000;
/** a first read still out after this says so on the composer's line */
const SAY_READING_MS = 1000;
/** the line while the first read is out (a wait over a second says what is happening) */
const READING = 'Reading your draft';
export interface LiveTry {
  /** the composer, moved into each page Try it draws */ node: HTMLElement;
  /** what the line says now (what is assumed without asking, what travels) */ line(): { hintHTML: string; hintEnd: string };
  /** start writing the draft (once; it waits out the page's entrance) */ write(): void;
  /** from now on the recording's readings, in place: the text stays and cannot be edited */ record(): void;
  stop(): void;
}
export interface LiveTryDeps {
  read: (req: ReadRequest) => Promise<ReadResult>;
  /** the first answer: `ok` it read the draft; `failed` it failed, was skipped, found nothing or did not answer in time (the recording's
      marks come in under the same words) */
  first: (how: 'ok' | 'failed') => void;
  /** a mark was answered (or dropped) in its menu */ picked: () => void;
  /** a reading changed that asks nothing more (what is assumed): the page's way on is offered */ touched?: () => void;
  reduced: boolean;
  /** the recording replayed from the start: the same typing and composer, its readings, a text that cannot be edited */ recording?: boolean;
  /** a read after the first failed (live): the page says so */ lost?: () => void;
  /** the model that read the draft (the read's `route`) */ route?: (r: { provider: string; model: string }) => void;
  /** the writing waits for `write()` (live: until live or recorded is decided) */ held?: boolean;
  /** when the answer the first read takes was asked (`startLive` asks before the writing): the line counts its second from then */ askedAt?: () => number | null;
}

export function liveTry(d: LiveTryDeps): LiveTry {
  const node = document.createElement('div');
  node.innerHTML = kit.html.composer({ kind: 'session', readOnly: !!d.recording, micOff: true, placeholder: '', label: 'An example draft', hint: '', hintEnd: 'Nothing is sent', attrs: { 'data-fr-try': '', 'data-fr-live': d.recording ? 'recorded' : 'live' } });
  kit.wire(node);
  const born = Date.now();
  const text = (): HTMLElement | null => node.querySelector<HTMLElement>('.k7-composer__text');
  let answered = false, timer = 0, typing = false, started = false, rec = !!d.recording, reading = false, sayTimer = 0;
  /* each typed character is an input, as a person's is, so the composer's own controls follow the text */
  /* the next characters are added at the end, so the marks already drawn stay as they are (and do not draw in again) */
  const put = (t: HTMLElement, v: string): void => { const had = t.textContent ?? ''; if (v.startsWith(had)) t.append(v.slice(had.length)); else t.textContent = v; typing = true; t.dispatchEvent(new Event('input', { bubbles: true })); typing = false; };
  /* the line as the boards draw it (O-P04a to d): the pen, then what is assumed without asking, a path in the mono face; at its end what
     travels once picked, in the line's own lower case, else "Nothing is sent"; while the first read is out past a second, that it reads */
  const lineOf = (): { hintHTML: string; hintEnd: string } => {
    const row = ff.row(), low = (x: string): string => (/^[A-Z][a-z]/.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x);
    const path = (x: string): string => esc(x).replace(/[\w.-]*\/[\w./-]*/g, (m) => '<span class="k7-mono">' + m + '</span>');
    return { hintHTML: row.quiet.length ? 'Will assume: ' + row.quiet.map(path).join(', ') : '', hintEnd: row.answered.length ? 'Sent with it: ' + row.answered.map(low).join(', ') : 'Nothing is sent' };
  };
  const drawLine = (): void => {
    const h = lineOf(), says = reading && !rec && !h.hintHTML;
    const fresh = kit.composer({ kind: 'session', ...(h.hintHTML ? { hintHTML: h.hintHTML, hintIcon: 'pen' } : says ? { hint: READING } : {}), hintEnd: h.hintEnd }).querySelector('.k7-composer__line');
    const old = node.querySelector('.k7-composer__line');
    if (fresh && old) old.replaceWith(fresh);
    if (says) node.querySelector('.k7-composer__line')?.setAttribute('data-fr-reading', '');
  };
  /* the recording's readings from now on, on the words already written: the text cannot be edited, nothing is typed again */
  const record = (): void => {
    if (rec) return;
    rec = true; reading = false; window.clearTimeout(sayTimer);
    const c = node.querySelector<HTMLElement>('[data-fr-try]'), t = text();
    c?.setAttribute('data-fr-live', 'recorded'); c?.setAttribute('data-read-only', '');
    t?.setAttribute('contenteditable', 'false'); t?.setAttribute('aria-readonly', 'true');
  };
  const failFirst = (req: ReadRequest): ReadResult => { answered = true; record(); d.first('failed'); return recordedRead(req); };
  /* the first live read, bounded: no answer in `TRY_WAIT_MS` is a failure, as is a skip or an answer with no marks */
  const firstRead = async (req: ReadRequest): Promise<ReadResult> => {
    reading = true;
    sayTimer = window.setTimeout(() => { if (reading) drawLine(); }, Math.max(0, SAY_READING_MS - (Date.now() - (d.askedAt?.() ?? Date.now()))));
    let late = 0;
    const out = await Promise.race([d.read(req), new Promise<'late'>((res) => { late = window.setTimeout(() => { res('late'); }, TRY_WAIT_MS); })]).catch(() => 'failed' as const);
    window.clearTimeout(late); window.clearTimeout(sayTimer);
    const was = reading; reading = false;
    if (rec || answered) return rec ? recordedRead(req) : typeof out === 'string' ? { rev: req.rev, stale: true, marks: [], assumptions: [], level: null } : out;
    if (typeof out === 'string') return failFirst(req);
    if (out.route && !out.skipped) d.route?.(out.route);
    if (out.stale) { if (was) drawLine(); return out; }
    if (out.skipped || !out.marks.length) return failFirst(req);
    answered = true; d.first('ok');
    return out;
  };
  const ff = composerReading(node, {
    sessionId: () => '', attachments: () => 0, text, answersBlank: () => false, redraw: drawLine, recorded: rec,
    read: async (req) => {
      if (rec) return recordedRead(req);
      if (!answered) return firstRead(req);
      try {
        const r = await d.read(req);
        if (r.route && !r.skipped) d.route?.(r.route);
        if (!r.stale && r.skipped) d.lost?.();
        return r;
      } catch (e) { d.lost?.(); throw e; }
    }
  });
  /* the reading opens over its mark, its start at the mark's (board O-P04b), with the board's rows: the options and Something else */
  const openOver = (trigger: HTMLElement, o: Parameters<typeof kit.openMenu>[1]): HTMLElement | null => {
    if (document.querySelector('.k7-menu[data-floating]')) kit.closeMenu();
    return kit.openMenu(trigger, { ...o, attrs: { ...v7Attrs(), ...(o.attrs ?? {}), 'data-fr-live-menu': '' } });
  };
  /* a pick on a question moves to keeping it on (board O-P04c); a pick on what is assumed (a scope) only changes the line */
  node.addEventListener('ui:mark', (e) => {
    const was = ff.row().answered.join('\n'), row = JSON.stringify(ff.row());
    ff.open((e as CustomEvent<{ el: HTMLElement }>).detail.el, openOver, () => { drawLine(); if (ff.row().answered.join('\n') !== was) d.picked(); else if (JSON.stringify(ff.row()) !== row) d.touched?.(); }, { plain: true });
  });
  /* nothing is sent in the first run: send and Enter keep the draft where it is, and the line says "Nothing is sent" */
  node.addEventListener('ui:send', (e) => { e.preventDefault(); });
  /* the person types their own: the typing stops, and their text is read as a session's is */
  node.addEventListener('input', () => { if (!typing) window.clearTimeout(timer); ff.typed(); ff.marks(); drawLine(); });
  /* the draft written in, then a space, so the caret is past its last word (the reader leaves out the word under the caret) */
  const all = TRY_DRAFT + ' ';
  const write = (): void => {
    const t = text();
    if (started || !t) return;
    started = true;
    if (d.reduced) { put(t, all); ff.typed(true); return; }
    /* the recording pauses where a writer would, after "the billing helpers", so its first mark draws in as the writing reaches it */
    let n = 0;
    const stopAt = rec ? all.indexOf(' and ') + 1 : -1;
    const step = (): void => {
      n += 1; put(t, all.slice(0, n));
      if (n < all.length) timer = window.setTimeout(step, n === stopAt ? PAUSE_MS : TYPE_MS);
    };
    timer = window.setTimeout(step, Math.max(0, START_MS - (Date.now() - born)));   /* the writing starts once the page has come in */
  };
  if (!d.held) write();
  return {
    node,
    line: lineOf,
    write,
    record,
    stop: () => { window.clearTimeout(timer); window.clearTimeout(sayTimer); answered = true; reading = false; ff.forget(); }
  };
}

/** Try it on the app's reader: the written draft is asked for at once, and the writing waits at most `DECIDE_MS` (the entrance) for it:
    no reading decides the recording, marks or no answer yet decide live (the composer's read takes that answer); a later failure `failed`s */
export function startLive(r: TryReader, reduced: boolean, on: { decided: (how: 'live' | 'recorded') => void; failed: () => void; picked: () => void; touched: () => void; lost: () => void; route: (r: { provider: string; model: string }) => void }): LiveTry {
  const all = TRY_DRAFT + ' ';
  const askedAt = Date.now();
  let early: Promise<ReadResult> | null = r.answering && readsHere('sessions') ? r.read({ sessionId: null, draftId: 'try-first', rev: 1, draft: all, cursor: all.length, prior: [], answering: r.answering, governed: false }) : null;
  let taken = false;
  const live = liveTry({
    reduced, held: true, picked: on.picked, touched: on.touched, lost: on.lost, route: on.route, askedAt: () => (taken ? askedAt : null),
    read: (req) => { const e = early; if (e && req.draft === all) { early = null; taken = true; return e.then((x) => ({ ...x, rev: req.rev })); } taken = false; return r.read(req); },
    first: (how) => { if (how === 'failed') on.failed(); }
  });
  let decided = false;
  const decide = (how: 'live' | 'recorded'): void => {
    if (decided) return;
    decided = true; window.clearTimeout(wait);
    if (how === 'recorded') { early = null; live.record(); }
    on.decided(how); live.write();
  };
  const wait = window.setTimeout(() => { decide('live'); }, early ? DECIDE_MS : 0);
  early?.then((x) => { decide(x.skipped || !x.marks.length ? 'recorded' : 'live'); }, () => { decide('recorded'); });
  return { ...live, stop: () => { decided = true; window.clearTimeout(wait); live.stop(); } };
}
/** the app's reader, waited for at most `ms` (the app connects after setup): `late` when it did not come or the connection failed */
export async function readerWithin(reader: () => Promise<TryReader | null>, ms = TRY_WAIT_MS): Promise<TryReader | null | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((res) => { timer = setTimeout(() => res('late'), ms); });
  try { return await Promise.race([reader(), late]); } catch { return 'late'; } finally { clearTimeout(timer); }
}
