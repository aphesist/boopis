/* feedforward: the agent reads the draft before it is sent (docs/specs/feedforward.md sections 4, 5 and 7). The provider's reader
   answers which words of a draft it would otherwise guess or ask about (the plugin's reader model in the live app, the mock's catalogue
   in the page build); this file is the composer's side of it:

   - when to read: 600 ms after a word ends, 1,200 ms after a keystroke otherwise; never while an input method composes or a list of
     suggestions is open, never for a draft under 12 characters or 3 words; one read in flight, the next waits and carries the latest text;
   - revisions: each read has the next `rev` of the draft's own id; an answer below the last applied one, or for a draft that was sent,
     switched away or cleared, is dropped;
   - re-anchoring: every mark moves with the text (a common-prefix and common-suffix diff), one the edit touched is dropped until the next
     read, and one whose words moved is looked for within 40 characters;
   - the readings: what the person picked, typed or dropped, sent back as `prior`, and what travels with the message on send.
   It fails quiet: a read that rejects or is skipped draws nothing and says nothing (section 8). */
import { modelMark } from '@boopis/ui';
import type { FeedforwardCommit, PriorReading, ReadAssumption, ReadMark, ReadRequest, ReadResult, TravellingReading } from '../../data';

export interface GovernanceView { governed: boolean; smart: boolean; model: string }
/** a mark as the composer draws it: where it stands in the live text, and whether it is the person's choice (solid) */
export interface Mark { id: string; at: number; text: string; kind: string; chosen: boolean }
/** what the row under the composer says: the guesses that will be assumed, and the person's own picks */
export interface Row {
  assumed: readonly string[]; chosen: readonly string[];
  /** what is assumed about the extent (a `scope` mark's reading in force, guessed or picked) and the read's assumptions; and the answers
      to the other marks the person picked (the first run's line: "Will assume" and "Sent with it", boards O-P04a to c) */
  quiet: readonly string[]; answered: readonly string[];
}

/** the timings and bounds of section 4 (the plugin keeps its own in `feedforward.json`) */
export const TIMING = { afterWord: 600, afterKey: 1200, minChars: 12, minWords: 3, nearby: 40 } as const;

/** the cost assumption: governed starts on a model, ungoverned pins one (the governance item, which acts through the ladder, never as text) */
export function costAssume(g: GovernanceView): string {
  if (!g.governed) return '>ungoverned, pinned to ' + (modelMark.called(g.model) || g.model);
  return '>governed starts on ' + (modelMark.called(g.model) || g.model);
}

/* ───────── re-anchoring (section 5) ───────── */
/** where `old` and `now` differ: the common prefix's length, and how much of each lies past it before the common suffix */
export function editOf(old: string, now: string): { from: number; oldEnd: number; nowEnd: number } {
  let p = 0;
  const max = Math.min(old.length, now.length);
  while (p < max && old.charCodeAt(p) === now.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && old.charCodeAt(old.length - 1 - s) === now.charCodeAt(now.length - 1 - s)) s++;
  return { from: p, oldEnd: old.length - s, nowEnd: now.length - s };
}
/** a mark read on `old`, in `now`: moved with the edit, or looked for nearby; null when the edit touched it or its words are gone */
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

/** whether a draft is worth a read: long enough, and at least a few words */
const readable = (t: string): boolean => t.trim().length >= TIMING.minChars && t.trim().split(/\s+/).length >= TIMING.minWords;
/** how long after this keystroke the read goes: sooner when a word just ended */
const delayFor = (t: string): number => (/[\s\p{P}]$/u.test(t) ? TIMING.afterWord : TIMING.afterKey);

interface Held extends ReadMark { /** where it stands in `text` now */ now: number }
interface Decision { value: string; label: string; typed: boolean }

export interface ReaderDeps {
  read(req: ReadRequest): Promise<ReadResult>;
  /** whether drafts are read here now (the setting, `readsHere`) */ on(): boolean;
  /** the model that will answer this text; none, and there is nothing to read with */ answering(text: string): { provider: string; model: string } | null;
  sessionId(): string | null;
  governed(): boolean;
  /** an input method composes, or a list of suggestions is open: no read now */ busy(): boolean;
  /** the marks changed: draw them (the composer does it in the next animation frame) */ changed(): void;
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
    p.then((res) => { if (id === draftId) apply(res, sent, r); }, () => { /* quiet: no marks, nothing said (section 8) */ })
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
    /* a reading the person decided stays while its words do, even when this answer left it out */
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
    /** the text changed (or the composer was drawn with a draft): the marks move with it at once, and a read is scheduled; `now` reads
        without waiting (a draft put back, not typed) */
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
    /** the marks on the live text, each with whether it is the person's choice */
    marks(): Mark[] { return d.on() ? held.map((m) => ({ id: m.id, at: m.now, text: m.text, kind: m.kind, chosen: decided.has(m.id) })) : []; },
    /** the reading of the mark standing at `at` (a press on it) */
    at(at: number): (ReadMark & { value: string; chosen: boolean }) | null {
      const m = held.find((x) => x.now === at) ?? null;
      if (!m) return null;
      const c = decided.get(m.id);
      return { ...m, at: m.now, value: c?.value ?? m.guess, chosen: !!c };
    },
    /** the person picked an option, or typed a value: the mark turns solid */
    choose(id: string, value: string, typed = false): void {
      const m = held.find((x) => x.id === id); if (!m) return;
      decided.set(id, { value, label: typed ? value : labelOf(m, value), typed });
      d.changed();
    },
    /** "Leave it as words": the mark goes, and is never asked again for this draft */
    drop(id: string): void {
      const m = held.find((x) => x.id === id), a = assumptions.find((x) => x.id === id);
      if (m) dropped.set(id, { text: m.text, kind: m.kind });
      if (a) dropped.set(id, { text: a.text, kind: 'assumption' });
      held = held.filter((x) => x.id !== id); assumptions = assumptions.filter((x) => x.id !== id); decided.delete(id);
      d.changed();
    },
    /** the row: the guesses left as they are and the assumptions ("Will assume"), and the person's picks */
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
    /** what travels with the message (section 7.1): everything the row shows, or only the person's picks; null when nothing does */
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
    /** the draft was sent, the session switched, or the composer cleared: its id is forgotten, and an answer still coming is dropped */
    forget(): void { const had = held.length || assumptions.length; clearAll(); text = ''; if (had) d.changed(); },
    /** the setting changed: off clears the marks at once */
    refresh(): void { if (!d.on() && (held.length || assumptions.length)) { held = []; assumptions = []; stopTimer(); d.changed(); } }
  };
}
export type Reader = ReturnType<typeof makeReader>;
