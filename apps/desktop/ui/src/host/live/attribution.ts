import { logger } from '../../core/log';
import type { ChildStatus, ChildTask, CouncilMember, CouncilTurn, FormSpec } from '../../data/types';
import type { GatewayClient } from '../gateway';
import { outcomeOf } from './children';
import { askedFrom } from './form-about';
import { valueOfSlot } from './council';
import { splitValue } from './models';
import { overrideOf } from './model-switch';
import type { ModelOverride } from './model-switch';
import { isUnknownMethod } from './wire';

const log = logger('live.attribution');
const PLUGIN = 'plugin.boopis.';

export interface TurnRecord {
  model: string; route: readonly string[]; ungoverned: boolean; rowIds: readonly number[];
  turnId?: string;
  council?: CouncilTurn;
  children?: readonly RestoredChild[];
}
export type RestoredChild = Omit<ChildTask, 'id'> & { asked?: readonly FormSpec[] };
export type TurnBook = ReadonlyMap<number, TurnRecord>;
export const EMPTY_BOOK: TurnBook = new Map();

export const answeredBy = (r: TurnRecord): string => (r.route.length ? r.route.join(' → ') : r.model);

const isStr = (v: unknown): v is string => typeof v === 'string';
type Wire = Record<string, unknown>;
const wire = (v: unknown): v is Wire => !!v && typeof v === 'object' && !Array.isArray(v);

export function councilToWire(c: CouncilTurn): Wire {
  return {
    members: c.members.map((m) => ({ model: valueOfSlot(m.slot), state: m.state, text: m.state === 'answered' ? m.text : '' })),
    combiner: c.combiner ? valueOfSlot(c.combiner) : null
  };
}
export const childrenToWire = (list: readonly ChildTask[]): Wire[] => list.map((c) => ({
  model: c.model, goal: c.goal, status: c.status, summary: c.summary, child_session_id: c.childSession, tool_count: c.tools,
  ...(c.seconds != null ? { duration_ms: Math.round(c.seconds * 1000) } : {})
}));

export function councilFromWire(v: unknown): CouncilTurn | undefined {
  if (!wire(v) || !Array.isArray(v['members'])) return undefined;
  const members: CouncilMember[] = [];
  for (const m of v['members'] as unknown[]) {
    if (!wire(m) || !isStr(m['model']) || !m['model']) continue;
    const answered = m['state'] === 'answered';
    members.push({ slot: splitValue(m['model']), state: answered ? 'answered' : 'failed', text: answered && isStr(m['text']) ? m['text'] : '', ...(answered && m['cut'] === true ? { cut: true } : {}) });
  }
  const done = members.filter((m) => m.state === 'answered').length;
  return { members, combiner: isStr(v['combiner']) && v['combiner'] ? splitValue(v['combiner']) : null, phase: 'done', done, total: members.length };
}

const STATUSES: ReadonlySet<string> = new Set<ChildStatus>(['queued', 'running', 'done', 'failed', 'stopped']);
export function childrenFromWire(v: unknown): RestoredChild[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: RestoredChild[] = [];
  for (const [index, c] of (v as unknown[]).entries()) {
    const asked = wire(c) ? askedFrom(c['asked']) : [];
    if (!wire(c) || !isStr(c['status']) || !STATUSES.has(c['status'])) continue;
    const live = c['status'] === 'queued' || c['status'] === 'running';
    out.push({
      subagentId: '', childSession: isStr(c['child_session_id']) ? c['child_session_id'] : '', index, goal: isStr(c['goal']) ? c['goal'] : '', model: isStr(c['model']) ? c['model'] : '',
      status: live ? 'stopped' : c['status'] as ChildStatus, startedAt: null, seconds: typeof c['duration_ms'] === 'number' ? c['duration_ms'] / 1000 : null,
      tools: typeof c['tool_count'] === 'number' ? c['tool_count'] : 0, now: '', summary: isStr(c['summary']) ? c['summary'] : '', ...(c['cut'] === true ? { cut: true } : {}), ...outcomeOf(c['outcome']), ...(asked.length ? { asked } : {})
    });
  }
  return out.length ? out : undefined;
}

export function bookFrom(res: unknown): TurnBook {
  const list = (res as { turns?: unknown } | null)?.turns;
  const book = new Map<number, TurnRecord>();
  if (!Array.isArray(list)) return book;
  for (const t of list as Array<Record<string, unknown>>) {
    if (typeof t['model'] !== 'string' || !t['model'] || !Array.isArray(t['row_ids'])) continue;
    const rowIds = (t['row_ids'] as unknown[]).filter((n): n is number => typeof n === 'number');
    const council = councilFromWire(t['council']), children = childrenFromWire(t['children']);
    const rec: TurnRecord = { model: t['model'], route: Array.isArray(t['route']) ? (t['route'] as unknown[]).filter((x): x is string => typeof x === 'string') : [], ungoverned: t['ungoverned'] === true, rowIds, ...(typeof t['turn_id'] === 'string' && t['turn_id'] ? { turnId: t['turn_id'] } : {}), ...(council ? { council } : {}), ...(children ? { children } : {}) };
    for (const id of rowIds) book.set(id, rec);
  }
  return book;
}

export async function loadPast(client: GatewayClient, gw: string): Promise<{ book: TurnBook; refused: ReadonlyMap<string, string> }> {
  try {
    const res = await client.requestRaw(PLUGIN + 'turns.models', { session_id: gw }), list = (res as { refused?: unknown } | null)?.refused;
    const refused = new Map<string, string>();
    for (const r of Array.isArray(list) ? list as unknown[] : []) if (wire(r) && isStr(r['tool_call_id'])) refused.set(r['tool_call_id'], isStr(r['code']) ? r['code'] : '');
    return { book: bookFrom(res), refused };
  } catch (e) {
    if (!isUnknownMethod(e)) log.warn('the models of the past turns could not be read; they show as unknown', e);
    return { book: EMPTY_BOOK, refused: new Map() };
  }
}

export const loadTurnBook = async (client: GatewayClient, gw: string): Promise<TurnBook> => (await loadPast(client, gw)).book;

export interface Shown { council?: CouncilTurn | undefined; children?: readonly ChildTask[] | undefined }

export function bindTurn(client: GatewayClient, gw: string, persisted: unknown, shown: Shown = {}): void {
  const p = persisted as { row_ids?: unknown; user_row_id?: unknown } | null | undefined;
  if (!p || !Array.isArray(p.row_ids) || !p.row_ids.length) return;
  client.requestRaw(PLUGIN + 'turns.bind', {
    session_id: gw, row_ids: p.row_ids, ...(typeof p.user_row_id === 'number' ? { user_row_id: p.user_row_id } : {}),
    ...(shown.council ? { council: councilToWire(shown.council) } : {}), ...(shown.children?.length ? { children: childrenToWire(shown.children) } : {})
  })
    .catch((e: unknown) => { if (!isUnknownMethod(e)) log.warn('the answering model of a turn was not recorded', e); });
}

export interface OnceDeps {
  client: GatewayClient;
  gw: string;
  governed: boolean;
  pluginOk: boolean;
  idle: boolean;
  target: { provider: string; model: string };
  say: string;
}
export interface OnceRun {
  abort(): Promise<void>;
  ungoverned: boolean;
  override: ModelOverride;
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function prepareOnce(d: OnceDeps): Promise<OnceRun> {
  if (!d.idle) throw new Error('A message to ' + d.say + ' waits until the session is idle.');
  let armed = false;
  const disarm = async (): Promise<void> => {
    if (!armed) return;
    armed = false;
    try { await d.client.requestRaw(PLUGIN + 'mode.once', { session_id: d.gw, armed: false }); }
    catch (e) { log.warn('the one-message exception could not be withdrawn; it lapses on its own', e); }
  };
  if (d.governed) {
    if (!d.pluginOk) throw new Error('This message can’t leave governed mode until boopis’s plugin loads.');
    try {
      const r = (await d.client.requestRaw(PLUGIN + 'mode.once', { session_id: d.gw, armed: true })) as { armed?: boolean } | null;
      if (r?.armed !== true) throw new Error('the plugin did not arm it');
      armed = true;
    } catch (e) { throw new Error('This message could not leave governed mode: ' + why(e)); }
  }
  return { abort: disarm, ungoverned: d.governed, override: overrideOf(d.target) };
}
