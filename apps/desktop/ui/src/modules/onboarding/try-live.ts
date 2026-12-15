/* Try it, live (feedforward section 13 steps 2 and 3): the session composer's own reading (`composerReading`) on a composer that holds
   the draft, typed in at a reading pace; any mark opens its menu (a press or Alt+Down), and the person may type their own draft. */
import { kit } from '@boopis/ui';
import type { ReadRequest, ReadResult } from '../../data/feedforward-types';
import { esc } from '../../core/dom';
import { composerReading } from '../session/reading';
import { v7Attrs } from '../session/s0';
import { TRY_DRAFT, TRY_WAIT_MS } from './try-it';
import type { TryReader } from './try-it';

/** about 25 characters a second (section 13 step 2), so the read waits for the real pause at the end */
export const TYPE_MS = 40;
/** the recording's pause after its first words: longer than the reader's wait after a word (`TIMING.afterWord`) */
export const PAUSE_MS = 900;
/** the page's entrance (the SetupPage's step) before the writing starts, so it is written from empty in front of the person */
export const START_MS = 800;
export interface LiveTry {
  /** the composer, moved into each page Try it draws */ node: HTMLElement;
  /** what the line says now (what is assumed without asking, what travels) */ line(): { hintHTML: string; hintEnd: string };
  stop(): void;
}
export interface LiveTryDeps {
  read: (req: ReadRequest) => Promise<ReadResult>;
  /** the first answer: `ok` it read the draft; `failed` it failed, was skipped or found nothing (the recording stands in) */
  first: (how: 'ok' | 'failed') => void;
  /** a mark was answered (or dropped) in its menu */ picked: () => void;
  reduced: boolean;
  /** the recording replayed: the same typing and composer, its readings, a text that cannot be edited */ recording?: boolean;
  /** a read after the first failed (live): the page says so */ lost?: () => void;
  /** the model that read the draft (the read's `route`) */ route?: (r: { provider: string; model: string }) => void;
}

export function liveTry(d: LiveTryDeps): LiveTry {
  const node = document.createElement('div');
  node.innerHTML = kit.html.composer({ kind: 'session', readOnly: !!d.recording, micOff: true, placeholder: '', label: 'An example draft', hint: '', hintEnd: 'Nothing is sent', attrs: { 'data-fr-try': '', 'data-fr-live': d.recording ? 'recorded' : 'live' } });
  kit.wire(node);
  const text = (): HTMLElement | null => node.querySelector<HTMLElement>('.k7-composer__text');
  let answered = false, timer = 0, typing = false;
  /* each typed character is an input, as a person's is, so the composer's own controls follow the text */
  /* the next characters are added at the end, so the marks already drawn stay as they are (and do not draw in again) */
  const put = (t: HTMLElement, v: string): void => { const had = t.textContent ?? ''; if (v.startsWith(had)) t.append(v.slice(had.length)); else t.textContent = v; typing = true; t.dispatchEvent(new Event('input', { bubbles: true })); typing = false; };
  const once = (how: 'ok' | 'failed'): void => { if (!answered) { answered = true; d.first(how); } };
  /* the line as the boards draw it (O-P04a to d): the pen, then what is assumed without asking, a path in the mono face; at its end what
     travels once picked, in the line's own lower case, else "Nothing is sent" */
  const lineOf = (): { hintHTML: string; hintEnd: string } => {
    const row = ff.row(), low = (x: string): string => (/^[A-Z][a-z]/.test(x) ? x.charAt(0).toLowerCase() + x.slice(1) : x);
    const path = (x: string): string => esc(x).replace(/[\w.-]*\/[\w./-]*/g, (m) => '<span class="k7-mono">' + m + '</span>');
    return { hintHTML: row.quiet.length ? 'Will assume: ' + row.quiet.map(path).join(', ') : '', hintEnd: row.answered.length ? 'Sent with it: ' + row.answered.map(low).join(', ') : 'Nothing is sent' };
  };
  const drawLine = (): void => {
    const h = lineOf(), fresh = kit.composer({ kind: 'session', ...(h.hintHTML ? { hintHTML: h.hintHTML, hintIcon: 'pen' } : {}), hintEnd: h.hintEnd }).querySelector('.k7-composer__line');
    const old = node.querySelector('.k7-composer__line');
    if (fresh && old) old.replaceWith(fresh);
  };
  const ff = composerReading(node, {
    sessionId: () => '', attachments: () => 0, text, answersBlank: () => false, redraw: drawLine, recorded: !!d.recording,
    read: async (req) => {
      try {
        const r = await d.read(req);
        if (r.route && !r.skipped) d.route?.(r.route);
        if (!r.stale) { if (answered && r.skipped) d.lost?.(); once(r.skipped || !r.marks.length ? 'failed' : 'ok'); }
        return r;
      } catch (e) { if (answered) d.lost?.(); once('failed'); throw e; }
    }
  });
  /* the reading opens over its mark, its start at the mark's (board O-P04b), with the board's rows: the options and Something else */
  const openOver = (trigger: HTMLElement, o: Parameters<typeof kit.openMenu>[1]): HTMLElement | null => {
    if (document.querySelector('.k7-menu[data-floating]')) kit.closeMenu();
    return kit.openMenu(trigger, { ...o, attrs: { ...v7Attrs(), ...(o.attrs ?? {}), 'data-fr-live-menu': '' } });
  };
  /* a pick on a question moves to keeping it on (board O-P04c); a pick on what is assumed (a scope) only changes the line */
  node.addEventListener('ui:mark', (e) => { const was = ff.row().answered.join('\n'); ff.open((e as CustomEvent<{ el: HTMLElement }>).detail.el, openOver, () => { drawLine(); if (ff.row().answered.join('\n') !== was) d.picked(); }, { plain: true }); });
  /* nothing is sent in the first run: send and Enter keep the draft where it is, and the line says "Nothing is sent" */
  node.addEventListener('ui:send', (e) => { e.preventDefault(); });
  /* the person types their own: the typing stops, and their text is read as a session's is */
  node.addEventListener('input', () => { if (!typing) window.clearTimeout(timer); ff.typed(); ff.marks(); drawLine(); });
  /* the draft typed in, then a space, so the caret is past its last word (the reader leaves out the word under the caret) */
  const all = TRY_DRAFT + ' ';
  const t = text();
  if (t && d.reduced) { put(t, all); ff.typed(true); }
  else if (t) {
    /* the recording pauses where a writer would, after "the billing helpers", so its first mark draws in as the writing reaches it */
    let n = 0;
    const stopAt = d.recording ? all.indexOf(' and ') + 1 : -1;
    const step = (): void => {
      n += 1; put(t, all.slice(0, n));
      if (n < all.length) timer = window.setTimeout(step, n === stopAt ? PAUSE_MS : TYPE_MS);
    };
    timer = window.setTimeout(step, START_MS);   /* the writing starts once the page has come in */
  }
  return {
    node,
    line: lineOf,
    stop: () => { window.clearTimeout(timer); answered = true; ff.forget(); }
  };
}

/** Try it, live, on the app's reader: `failed` when the first read fails, finds nothing or does not answer in `TRY_WAIT_MS` from the
    start of the typing (the reader is there by then: setup waited for it, `readerWithin`) */
export function startLive(r: TryReader, reduced: boolean, on: { failed: () => void; picked: () => void; lost: () => void; route: (r: { provider: string; model: string }) => void }): LiveTry {
  let done = false;
  const end = (f: () => void): void => { if (!done) { done = true; window.clearTimeout(late); f(); } };
  const live = liveTry({ reduced, picked: on.picked, lost: on.lost, route: on.route, read: (req) => r.read(req), first: (how) => { end(how === 'failed' ? on.failed : () => undefined); } });
  const late = window.setTimeout(() => { end(on.failed); }, TRY_WAIT_MS);
  return { ...live, stop: () => { done = true; window.clearTimeout(late); live.stop(); } };
}
/** the app's reader, waited for at most `ms` (the app connects after setup): `late` when it did not come or the connection failed */
export async function readerWithin(reader: () => Promise<TryReader | null>, ms = TRY_WAIT_MS): Promise<TryReader | null | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((res) => { timer = setTimeout(() => res('late'), ms); });
  try { return await Promise.race([reader(), late]); } catch { return 'late'; } finally { clearTimeout(timer); }
}
