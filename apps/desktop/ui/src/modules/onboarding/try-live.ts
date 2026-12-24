import { kit } from '@boopis/ui';
import type { ReadRequest, ReadResult } from '../../data/feedforward-types';
import { esc } from '../../core/dom';
import { readsHere } from '../../core/settings';
import { composerReading } from '../session/reading';
import { v7Attrs } from '../session/s0';
import { recordedRead, TRY_DRAFT, TRY_WAIT_MS } from './try-it';
import type { TryReader } from './try-it';

export const TYPE_MS = 40;
export const PAUSE_MS = 900;
export const START_MS = 800;
export const DECIDE_MS = 2000;
const SAY_READING_MS = 1000;
const READING = 'Reading your draft';
export interface LiveTry {
  node: HTMLElement;
  line(): { hintHTML: string; hintEnd: string };
  write(): void;
  record(): void;
  stop(): void;
}
export interface LiveTryDeps {
  read: (req: ReadRequest) => Promise<ReadResult>;
  first: (how: 'ok' | 'failed') => void;
  picked: () => void;
  touched?: () => void;
  reduced: boolean;
  recording?: boolean;
  lost?: () => void;
  route?: (r: { provider: string; model: string }) => void;
  held?: boolean;
  askedAt?: () => number | null;
}

export function liveTry(d: LiveTryDeps): LiveTry {
  const node = document.createElement('div');
  node.innerHTML = kit.html.composer({ kind: 'session', readOnly: !!d.recording, micOff: true, placeholder: '', label: 'An example draft', hint: '', hintEnd: 'Nothing is sent', attrs: { 'data-fr-try': '', 'data-fr-live': d.recording ? 'recorded' : 'live' } });
  kit.wire(node);
  const born = Date.now();
  const text = (): HTMLElement | null => node.querySelector<HTMLElement>('.k7-composer__text');
  let answered = false, timer = 0, typing = false, started = false, rec = !!d.recording, reading = false, sayTimer = 0;
  const put = (t: HTMLElement, v: string): void => { const had = t.textContent ?? ''; if (v.startsWith(had)) t.append(v.slice(had.length)); else t.textContent = v; typing = true; t.dispatchEvent(new Event('input', { bubbles: true })); typing = false; };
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
  const record = (): void => {
    if (rec) return;
    rec = true; reading = false; window.clearTimeout(sayTimer);
    const c = node.querySelector<HTMLElement>('[data-fr-try]'), t = text();
    c?.setAttribute('data-fr-live', 'recorded'); c?.setAttribute('data-read-only', '');
    t?.setAttribute('contenteditable', 'false'); t?.setAttribute('aria-readonly', 'true');
  };
  const failFirst = (req: ReadRequest): ReadResult => { answered = true; record(); d.first('failed'); return recordedRead(req); };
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
  const openOver = (trigger: HTMLElement, o: Parameters<typeof kit.openMenu>[1]): HTMLElement | null => {
    if (document.querySelector('.k7-menu[data-floating]')) kit.closeMenu();
    return kit.openMenu(trigger, { ...o, attrs: { ...v7Attrs(), ...(o.attrs ?? {}), 'data-fr-live-menu': '' } });
  };
  node.addEventListener('ui:mark', (e) => {
    const was = ff.row().answered.join('\n'), row = JSON.stringify(ff.row());
    ff.open((e as CustomEvent<{ el: HTMLElement }>).detail.el, openOver, () => { drawLine(); if (ff.row().answered.join('\n') !== was) d.picked(); else if (JSON.stringify(ff.row()) !== row) d.touched?.(); }, { plain: true });
  });
  node.addEventListener('ui:send', (e) => { e.preventDefault(); });
  node.addEventListener('input', () => { if (!typing) window.clearTimeout(timer); ff.typed(); ff.marks(); drawLine(); });
  const all = TRY_DRAFT + ' ';
  const write = (): void => {
    const t = text();
    if (started || !t) return;
    started = true;
    if (d.reduced) { put(t, all); ff.typed(true); return; }
    let n = 0;
    const stopAt = rec ? all.indexOf(' and ') + 1 : -1;
    const step = (): void => {
      n += 1; put(t, all.slice(0, n));
      if (n < all.length) timer = window.setTimeout(step, n === stopAt ? PAUSE_MS : TYPE_MS);
    };
    timer = window.setTimeout(step, Math.max(0, START_MS - (Date.now() - born)));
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
export async function readerWithin(reader: () => Promise<TryReader | null>, ms = TRY_WAIT_MS): Promise<TryReader | null | 'late'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'late'>((res) => { timer = setTimeout(() => res('late'), ms); });
  try { return await Promise.race([reader(), late]); } catch { return 'late'; } finally { clearTimeout(timer); }
}
