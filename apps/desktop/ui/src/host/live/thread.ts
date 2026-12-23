import { logger } from '../../core/log';
import type { Turn } from '../../data/types';
import type { SessionListRow, TranscriptMessage } from '../../vendor/hermes-shared/gateway-contract.generated';
import type { GatewayClient } from '../gateway';
import { transcriptToTurns } from '../map';
import { loadPast } from './attribution';
import { isCut } from './interrupted';
import { mutate } from './model-switch';
import type { Fences } from './model-switch';
import { textOf, typedText } from './stored-rows';
import { isUnknownMethod } from './wire';

const log = logger('live.thread');
const PAGE = 500, PAGES = 20;

const gone = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === 'hx.engine.unavailable';

async function rowsOf(client: GatewayClient, session: string): Promise<TranscriptMessage[]> {
  const out: TranscriptMessage[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < PAGES; page++) {
    const res = (await client.requestRaw('session.transcript', { session_id: session, order: 'oldest', limit: PAGE, ...(cursor ? { cursor } : {}) })) as { rows?: TranscriptMessage[]; next_cursor?: string | null };
    const rows = res.rows ?? [];
    out.push(...rows);
    cursor = res.next_cursor ?? null;
    if (rows.length < PAGE || !cursor) break;
  }
  return out;
}

async function earlierParts(client: GatewayClient, session: string): Promise<string[]> {
  try {
    const res = (await client.requestRaw('plugin.boopis.continue.chain', { session_id: session })) as { chain?: { session_id?: string }[] } | null;
    return (res?.chain ?? []).map((p) => p.session_id ?? '').filter((id) => id && id !== session);
  } catch (e) {
    if (gone(e)) throw e;
    if (!isUnknownMethod(e)) log.warn('what a session continues could not be read', e);
    return [];
  }
}

export const withRefusals = (rows: readonly TranscriptMessage[], refused: ReadonlyMap<string, string>): TranscriptMessage[] => rows.map((r) => {
  const code = r.role === 'tool' && r.tool_call_id ? refused.get(r.tool_call_id) : undefined;
  return code === undefined ? r : { ...r, content: JSON.stringify({ status: 'refused', code }) };
});

export async function earlierTurns(client: GatewayClient, session: string, idPrefix: string): Promise<Turn[]> {
  const out: Turn[] = [];
  for (const [i, part] of (await earlierParts(client, session)).entries()) {
    try {
      const rows = await rowsOf(client, part), { book, refused } = await loadPast(client, part);
      out.push(...transcriptToTurns(withRefusals(rows, refused), idPrefix + 'p' + i + ':', book));
    }
    catch (e) { if (gone(e)) throw e; log.warn('an earlier part of the thread could not be read', e); }
  }
  return out;
}

export async function spokenRows(client: GatewayClient, session: string): Promise<{ role: string; text: string }[]> {
  const rows: TranscriptMessage[] = [];
  for (const part of [...(await earlierParts(client, session)), session]) rows.push(...(await rowsOf(client, part)));
  return rows.filter((r) => r.role === 'user' || r.role === 'assistant')
    .map((r) => ({ role: r.role, text: r.role === 'user' ? typedText(r) ?? '' : textOf(r) })).filter((r) => r.text);
}

const CONTINUED = /^Continued in (local-[0-9a-f]+)$/;

export async function passName(client: GatewayClient, from: { gw: string; fences: Fences }, to: { gw: string; fences: Fences }, title: string | null): Promise<void> {
  try {
    await mutate(client, from.gw, from.fences, 'sidebar', { hidden: true, title: 'Continued in ' + to.gw });
    if (title) await mutate(client, to.gw, to.fences, 'rename', { title });
  } catch (e) { log.warn('the session\'s name was not carried over', e); }
}

export function settleIn(client: GatewayClient, gw: string | null, fences: Fences, hidden: boolean, refused: () => void): void {
  if (gw) mutate(client, gw, fences, 'sidebar', { hidden }).catch((e: unknown) => { log.warn('a session was not settled or restored', e); refused(); });
}

export function foldThreads<R extends Pick<SessionListRow, 'id' | 'title' | 'started_at'>>(shown: readonly R[], all: readonly R[]): { shown: R[]; settled: R[] } {
  const before = new Map<string, R>();
  for (const r of all) { const next = CONTINUED.exec(r.title ?? '')?.[1]; if (next) before.set(next, r); }
  const parts = new Set([...before.values()].map((r) => r.id));
  const began = (r: R): R => { let at = r; for (let n = 0; n < 64; n++) { const b = before.get(at.id); if (!b) break; at = b; } return at === r ? r : { ...r, started_at: at.started_at }; };
  const rows = shown.filter((r) => !parts.has(r.id)).map(began).sort((a, b) => (b.started_at ?? 0) - (a.started_at ?? 0));
  const known = new Set(rows.map((r) => r.id));
  return { shown: rows, settled: all.filter((r) => !known.has(r.id) && !parts.has(r.id)) };
}

export const withoutCuts = (turns: readonly Turn[]): Turn[] => turns.map((t) => {
  if (t.role !== 'assistant' || !t.paragraphs.some(isCut)) return t;
  return { ...t, paragraphs: t.paragraphs.filter((p) => !isCut(p)), status: 'stopped' as const };
});

const answers = (turns: readonly Turn[]): string[] => turns.flatMap((t) => (t.role === 'assistant' && t.paragraphs.length ? [t.paragraphs.join('\n\n')] : []));

export function newerThread(ours: readonly Turn[], theirs: readonly Turn[], unsent: ReadonlySet<string>): Turn[] | null {
  const a = answers(ours), b = answers(theirs), last = b.at(-1);
  const whole = !ours.some((t) => t.role === 'assistant' && t.status === 'running');
  if (whole && ours.length && (last === undefined || (a.includes(last) && b.length <= a.length))) return null;
  return [...theirs, ...ours.filter((t) => unsent.has(t.id))];
}
