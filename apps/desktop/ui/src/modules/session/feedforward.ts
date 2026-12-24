import { modelMark } from '@boopis/ui';
import type { FeedforwardCommit, PriorReading, ReadAssumption, ReadMark, ReadRequest, ReadResult, TravellingReading } from '../../data';

export interface GovernanceView { governed: boolean; smart: boolean; model: string }
export interface Mark { id: string; at: number; text: string; kind: string; chosen: boolean }
export interface Row {
  assumed: readonly string[]; chosen: readonly string[];
  quiet: readonly string[]; answered: readonly string[];
}

export const TIMING = { afterWord: 600, afterKey: 1200, minChars: 12, minWords: 3, nearby: 40 } as const;

export function costAssume(g: GovernanceView): string {
  if (!g.governed) return '>ungoverned, pinned to ' + (modelMark.called(g.model) || g.model);
  return '>governed starts on ' + (modelMark.called(g.model) || g.model);
}

export function editOf(old: string, now: string): { from: number; oldEnd: number; nowEnd: number } {
  let p = 0;
  const max = Math.min(old.length, now.length);
  while (p < max && old.charCodeAt(p) === now.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && old.charCodeAt(old.length - 1 - s) === now.charCodeAt(now.length - 1 - s)) s++;
  return { from: p, oldEnd: old.length - s, nowEnd: now.length - s };
}
export function reanchor(m: { at: number; text: string }, old: string, now: string): number | null {
  let at = m.at;
  if (old !== now) {
    const e = editOf(old, now), end = m.at + m.text.length;
    if (end <= e.from) at = m.at;
    else if (m.at >= e.oldEnd) at = m.at + (e.nowEnd - e.oldEnd);
    else return null;
  }
  if (now.startsWith(m.text, at)) return at;
  let best: number | null = null;
  for (let i = Math.max(0, at - TIMING.nearby); i <= Math.min(now.length - m.text.length, at + TIMING.nearby); i++) {
    if (now.startsWith(m.text, i) && (best === null || Math.abs(i - at) < Math.abs(best - at))) best = i;
  }
  return best;
}

const readable = (t: string): boolean => t.trim().length >= TIMING.minChars && t.trim().split(/\s+/).length >= TIMING.minWords;
const delayFor = (t: string): number => (/[\s\p{P}]$/u.test(t) ? TIMING.afterWord : TIMING.afterKey);

interface Held extends ReadMark { now: number }
interface Decision { value: string; label: string; typed: boolean }

export interface ReaderDeps {
  read(req: ReadRequest): Promise<ReadResult>;
  on(): boolean;
  answering(text: string): { provider: string; model: string } | null;
  sessionId(): string | null;
  governed(): boolean;
  busy(): boolean;
  changed(): void;
  newId?: () => string;
}

export function makeReader(d: ReaderDeps) {
  const newId = d.newId ?? ((): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'd' + Math.random().toString(36).slice(2)));
  let draftId = newId(), rev = 0, applied = 0;
  let text = '', cursor = 0;
  let held: Held[] = [];
  let assumptions: ReadAssumption[] = [];
  const decided = new Map<string, Decision>();
  const dropped = new Map<string, { text: string; kind: string }>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight = false, waiting = false, lastSent = '';

  const stopTimer = (): void => { if (timer !== null) { clearTimeout(timer); timer = null; } };
  function prior(): PriorReading[] {
    const out: PriorReading[] = [];
    for (const m of held) { const c = decided.get(m.id); if (c) out.push({ id: m.id, text: m.text, kind: m.kind, value: c.value, source: 'user' }); }
    for (const [id, x] of dropped) out.push({ id, text: x.text, kind: x.kind, dropped: true });
    return out;
  }
  function send(): void {
    if (!d.on() || !readable(text)) return;
    const who = d.answering(text);
    if (!who) return;
    if (inflight) { waiting = true; return; }
    if (text === lastSent) return;
    const id = draftId, sent = text, r = ++rev;
    inflight = true; waiting = false; lastSent = sent;
    let p: Promise<ReadResult>;
    try { p = d.read({ sessionId: d.sessionId(), draftId: id, rev: r, draft: sent, cursor, prior: prior(), answering: who, governed: d.governed() }); }
    catch { p = Promise.reject(new Error('the read did not start')); }
    p.then((res) => { if (id === draftId) apply(res, sent, r); }, () => { })
      .finally(() => {
        if (id !== draftId) return;
        inflight = false;
        if (waiting && text !== lastSent) send();
        waiting = false;
      });
  }
  function apply(res: ReadResult, sent: string, r: number): void {
    if (res.stale || r < applied || res.skipped) return;
    applied = r;
    const fresh: Held[] = [];
    for (const m of res.marks) {
      if (dropped.has(m.id) || [...dropped.values()].some((x) => x.text.toLowerCase() === m.text.toLowerCase())) continue;
      const now = reanchor(m, sent, text);
      if (now === null || fresh.some((x) => now < x.now + x.text.length && now + m.text.length > x.now)) continue;
      fresh.push({ ...m, now });
    }
    for (const m of held) if (decided.has(m.id) && !fresh.some((x) => x.id === m.id || (m.now < x.now + x.text.length && m.now + m.text.length > x.now))) fresh.push(m);
    held = fresh.sort((a, b) => a.now - b.now);
    assumptions = res.assumptions.filter((a) => !dropped.has(a.id));
    d.changed();
  }
  function clearAll(): void {
    stopTimer();
    draftId = newId(); rev = 0; applied = 0; lastSent = ''; inflight = false; waiting = false;
    held = []; assumptions = []; decided.clear(); dropped.clear();
  }
  const labelOf = (m: ReadMark, value: string): string => m.options.find((o) => o.value === value)?.label ?? value;

  return {
    get draftId(): string { return draftId; },
    input(next: string, caret: number, now = false): void {
      const before = held.length;
      held = held.flatMap((m) => { const at = reanchor({ at: m.now, text: m.text }, text, next); return at === null ? [] : [{ ...m, now: at }]; });
      text = next; cursor = caret;
      if (!next.trim()) { const had = held.length || assumptions.length; clearAll(); if (had) d.changed(); return; }
      if (held.length !== before) d.changed();
      stopTimer();
      if (!d.on()) { if (held.length || assumptions.length) { held = []; assumptions = []; d.changed(); } return; }
      if (d.busy()) return;
      if (now) { send(); return; }
      timer = setTimeout(() => { timer = null; if (!d.busy()) send(); }, delayFor(next));
    },
    marks(): Mark[] { return d.on() ? held.map((m) => ({ id: m.id, at: m.now, text: m.text, kind: m.kind, chosen: decided.has(m.id) })) : []; },
    at(at: number): (ReadMark & { value: string; chosen: boolean }) | null {
      const m = held.find((x) => x.now === at) ?? null;
      if (!m) return null;
      const c = decided.get(m.id);
      return { ...m, at: m.now, value: c?.value ?? m.guess, chosen: !!c };
    },
    choose(id: string, value: string, typed = false): void {
      const m = held.find((x) => x.id === id); if (!m) return;
      decided.set(id, { value, label: typed ? value : labelOf(m, value), typed });
      d.changed();
    },
    drop(id: string): void {
      const m = held.find((x) => x.id === id), a = assumptions.find((x) => x.id === id);
      if (m) dropped.set(id, { text: m.text, kind: m.kind });
      if (a) dropped.set(id, { text: a.text, kind: 'assumption' });
      held = held.filter((x) => x.id !== id); assumptions = assumptions.filter((x) => x.id !== id); decided.delete(id);
      d.changed();
    },
    row(): Row {
      if (!d.on()) return { assumed: [], chosen: [], quiet: [], answered: [] };
      const assumed: string[] = [], chosen: string[] = [], quiet: string[] = [], answered: string[] = [];
      for (const m of held) {
        const c = decided.get(m.id);
        if (c) chosen.push(c.label); else if (m.guess) assumed.push(labelOf(m, m.guess));
        const now = c ? c.label : m.guess ? labelOf(m, m.guess) : '';
        if (m.kind === 'scope') { if (now) quiet.push(now); } else if (c) answered.push(c.label);
      }
      return { assumed: [...assumed, ...assumptions.map((a) => a.text)], chosen, quiet: [...quiet, ...assumptions.map((a) => a.text)], answered };
    },
    commit(only: 'row' | 'picked' = 'row'): FeedforwardCommit | null {
      if (!d.on()) return null;
      const readings: TravellingReading[] = [];
      for (const m of held) {
        const c = decided.get(m.id);
        if (!c && (only === 'picked' || !m.guess)) continue;
        readings.push({ id: m.id, text: m.text, kind: m.kind, reading: m.reading, value: c?.value ?? m.guess, label: c?.label ?? labelOf(m, m.guess), source: c ? 'user' : 'model' });
      }
      const extra = only === 'picked' ? [] : assumptions;
      return readings.length || extra.length ? { draftId, readings, assumptions: extra } : null;
    },
    forget(): void { const had = held.length || assumptions.length; clearAll(); text = ''; if (had) d.changed(); },
    refresh(): void { if (!d.on() && (held.length || assumptions.length)) { held = []; assumptions = []; stopTimer(); d.changed(); } }
  };
}
export type Reader = ReturnType<typeof makeReader>;
