import type { ActionState, ParkedChoice, ParkedSource, ParkedStep, PlanAction, PlanLook, PlanProgress, PlanResult, PlanState, PlanSuccessor, TeamPlan, TeamPlansSource } from '../../data/types';
import { BOOPIS_ID } from '../../data/types';

type Obj = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? str((x as Obj)['text']) || str((x as Obj)['message']) : '')).filter(Boolean) : []);
const STATES: readonly PlanState[] = ['proposed', 'applying', 'applied', 'rejected', 'expired', 'failed'];
const ACTION_STATES: readonly ActionState[] = ['pending', 'making', 'made', 'failed', 'skipped'];
const RESULT_STATES = ['made', 'failed', 'skipped'] as const;
const lookFrom = (v: unknown): PlanLook | null => {
  const o = (v && typeof v === 'object' ? v : {}) as Obj;
  const shape = str(o['shape']), color = str(o['color']);
  return shape && color ? { shape, color } : null;
};
export function actionFrom(a: unknown): PlanAction {
  const o = (a && typeof a === 'object' ? a : {}) as Obj;
  const state = str(o['state']) as ActionState, look = lookFrom(o['look']);
  const id = str(o['id']), kind = str(o['kind']), name = str(o['name']), reason = str(o['reason']), code = str(o['code']);
  return {
    mark: str(o['mark']), target: str(o['target']), what: str(o['what']),
    ...(id ? { id } : {}), ...(kind ? { kind } : {}), ...(name ? { name } : {}), ...(look ? { look } : {}),
    ...(ACTION_STATES.includes(state) ? { state } : {}), ...(reason ? { reason } : {}), ...(code ? { code } : {})
  };
}
export function resultFrom(v: unknown): PlanResult | null {
  const o = (v && typeof v === 'object' ? v : null) as Obj | null;
  if (!o || !Array.isArray(o['done'])) return null;
  const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
  return {
    summary: str(o['summary']), made: num(o['made']), failed: num(o['failed']), skipped: num(o['skipped']), warnings: strs(o['warnings']),
    done: o['done'].map((d) => {
      const x = (d && typeof d === 'object' ? d : {}) as Obj, state = str(x['state']) as (typeof RESULT_STATES)[number], name = str(x['name']), reason = str(x['error']), code = str(x['code']);
      return { id: str(x['id']), kind: str(x['kind']), state: RESULT_STATES.includes(state) ? state : 'failed', target: str(x['target']), tookMs: num(x['took_ms']), ...(name ? { name } : {}), ...(reason ? { reason } : {}), ...(code ? { code } : {}) };
    })
  };
}
function reportLine(report: unknown): string | null {
  if (typeof report === 'string') return report || null;
  if (!report || typeof report !== 'object') return null;
  const o = report as Obj, said = str(o['summary']) || str(o['message']);
  if (said) return said;
  const bad = (Array.isArray(o['done']) ? o['done'] : []).map((d) => (d && typeof d === 'object' ? d as Obj : {})).find((d) => str(d['result']) === 'failed' && str(d['error']));
  return bad ? str(bad['error']) : null;
}

export function planFrom(v: unknown): TeamPlan | null {
  const o = (v && typeof v === 'object' ? v : {}) as Obj;
  const hash = str(o['plan_hash']);
  if (!hash) return null;
  const st = str(o['state']) as PlanState;
  const report = o['report'], result = resultFrom(report), retryOf = str(o['retry_of']), successor = str(o['successor']);
  const kept = (Array.isArray(o['kept']) ? o['kept'] : []).flatMap((k) => {
    const x = (k && typeof k === 'object' ? k : {}) as Obj, name = str(x['name']), look = lookFrom(x['look']);
    return name ? [{ name, ...(look ? { look } : {}) }] : [];
  });
  return {
    hash, title: str(o['title']), reason: str(o['reason']),
    actions: (Array.isArray(o['actions']) ? o['actions'] : []).map(actionFrom),
    problems: strs(o['problems']), notes: strs(o['notes']), state: STATES.includes(st) ? st : 'proposed', permanent: o['permanent'] === true,
    undoes: str(o['undoes']) || null, words: str(o['words']) || null,
    report: reportLine(report),
    bot: str(o['bot']) || BOOPIS_ID, createdAt: str(o['created_at']), expiresAt: str(o['expires_at']) || null,
    ...(result ? { result } : {}), ...(retryOf ? { retryOf } : {}), ...(successor ? { successor } : {}), ...(kept.length ? { kept } : {}), ...(o['nothing_left'] === true ? { nothingLeft: true } : {})
  };
}
export function parkedFrom(v: unknown): ParkedStep | null {
  const o = (v && typeof v === 'object' ? v : {}) as Obj;
  const id = str(o['id']);
  if (!id) return null;
  return { id, bot: str(o['bot']) || str(o['profile']), rule: strs(o['rules']).join(' · '), tool: str(o['summary']), at: str(o['at']), expiresAt: str(o['expires_at']) || null, choices: strs(o['choices']) };
}

export interface HeldDeps {
  plansList(all: boolean): Promise<unknown>; planGet(hash: string): Promise<unknown>; planApply(hash: string): Promise<unknown>;
  planReject(hash: string, words: string | null): Promise<unknown>; planUndo(hash: string): Promise<unknown>;
  onPlansChanged(cb: () => void): Promise<() => void>;
  planRetry?(hash: string): Promise<unknown>;
  onPlanProgress?(cb: (e: Obj) => void): Promise<() => void>;
  onPlanSuccessor?(cb: (e: Obj) => void): Promise<() => void>;
  parkedList(): Promise<unknown>; parkedAnswer(id: string, choice: string): Promise<unknown>;
  onFront(cb: () => void): () => void;
}
const why = (e: unknown): Error => new Error(e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e));

export function progressFrom(e: unknown): PlanProgress | null {
  const o = (e && typeof e === 'object' ? e : {}) as Obj, hash = str(o['plan_hash']), id = str(o['id']), state = str(o['state']) as ActionState;
  if (!hash || !id || !ACTION_STATES.includes(state)) return null;
  const name = str(o['name']), reason = str(o['reason']), code = str(o['code']);
  return { hash, id, index: typeof o['action'] === 'number' ? o['action'] : 0, target: str(o['target']), state, ...(name ? { name } : {}), ...(reason ? { reason } : {}), ...(code ? { code } : {}) };
}
export function successorFrom(e: unknown): PlanSuccessor | null {
  const o = (e && typeof e === 'object' ? e : {}) as Obj, hash = str(o['plan_hash']), retryOf = str(o['retry_of']);
  return hash && retryOf ? { hash, retryOf } : null;
}
function shared<T>(on: ((cb: (e: Obj) => void) => Promise<() => void>) | undefined, read: (e: unknown) => T | null): (fn: (e: T) => void) => () => void {
  const subs = new Set<(e: T) => void>();
  let off: Promise<() => void> | null = null;
  return (fn) => {
    subs.add(fn);
    if (on) off ??= on((e) => { const got = read(e); if (got) subs.forEach((f) => { f(got); }); });
    return () => { subs.delete(fn); if (!subs.size && off) { void off.then((u) => { u(); }, () => undefined); off = null; } };
  };
}

export function teamPlansSource(d: HeldDeps): TeamPlansSource {
  const subs = new Set<() => void>(), retry = d.planRetry?.bind(d);
  let off: Promise<() => void> | null = null;
  const one = async (hash: string, ran: Promise<unknown>): Promise<TeamPlan> => {
    try { const p = planFrom(await ran) ?? planFrom(await d.planGet(hash)); if (!p) throw new Error('That plan is not there any more.'); subs.forEach((f) => { f(); }); return p; } catch (e) { throw why(e); }
  };
  return {
    async list() {
      const got = await d.plansList(true) as { plans?: unknown[] };
      const full = await Promise.all((got?.plans ?? []).map((p) => d.planGet(str((p as Obj)['plan_hash'])).then(planFrom, () => null)));
      return full.filter((p): p is TeamPlan => !!p);
    },
    apply: (hash) => one(hash, d.planApply(hash)),
    reject: (hash, words) => one(hash, d.planReject(hash, words.trim() || null)),
    undo: (hash) => one(hash, d.planUndo(hash)),
    ...(retry ? { retry: (hash: string) => one(hash, retry(hash)) } : {}),
    ...(d.onPlanProgress ? { progress: shared(d.onPlanProgress, progressFrom) } : {}),
    ...(d.onPlanSuccessor ? { successors: shared(d.onPlanSuccessor, successorFrom) } : {}),
    subscribe(fn) {
      subs.add(fn);
      off ??= d.onPlansChanged(() => { subs.forEach((f) => { f(); }); });
      return () => { subs.delete(fn); if (!subs.size && off) { void off.then((u) => { u(); }); off = null; } };
    }
  };
}

export function parkedSource(d: HeldDeps): ParkedSource {
  const subs = new Set<() => void>();
  let timer = 0, offFront: (() => void) | null = null;
  const tell = (): void => { subs.forEach((f) => { f(); }); };
  return {
    async list() {
      const got = await d.parkedList() as { parked?: unknown[] };
      return (got?.parked ?? []).map(parkedFrom).filter((p): p is ParkedStep => !!p);
    },
    async answer(id: string, choice: ParkedChoice) {
      try {
        const r = await d.parkedAnswer(id, choice) as Obj;
        tell();
        return { state: str(r?.['state']) === 'denied' ? 'denied' : 'rerun', draftId: str(r?.['draft_id']) || null };
      } catch (e) { throw why(e); }
    },
    subscribe(fn) {
      subs.add(fn);
      if (!timer) { timer = window.setInterval(tell, 60_000); offFront = d.onFront(tell); }
      return () => { subs.delete(fn); if (!subs.size) { clearInterval(timer); timer = 0; offFront?.(); offFront = null; } };
    }
  };
}
