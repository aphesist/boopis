import { modelMark } from '@boopis/ui';
import { logger } from '../../core/log';
import { isHeavy } from '../../data/frontier';
import { MIN_COUNCIL } from '../../data/types';
import type { CouncilChoice, CouncilForm, CouncilMember, CouncilSay, CouncilSlot, CouncilSource, CouncilTurn, ModelChoice } from '../../data/types';
import type { GatewayClient } from '../gateway';
import { choicesFrom, splitValue, valueOf } from './models';
import type { LadderTier } from './models';
import type { ModelOptionsWire } from './wire';
import type { ModelOverride } from './model-switch';

const log = logger('live.council');

export const COUNCIL_PRESET = 'boopis-council';
export const isCouncilReport = (provider: string | null | undefined, model: string | null | undefined): boolean => provider === 'moa' || model === COUNCIL_PRESET;
export const COUNCIL_OVERRIDE: ModelOverride = { model: COUNCIL_PRESET, provider: 'moa' };

const notByDefault = (provider: string, model: string): boolean => isHeavy(provider, model);
const LIGHT = /mini|nano|lite|flash|haiku|small|air\b|instant/i;
const TIER: ReadonlyArray<readonly [RegExp, number]> = [[/opus|ultra|max\b|pro\b|large|405b|235b/i, 40], [/sonnet|plus|medium/i, 25], [/flash|mini|haiku|small|lite|nano/i, 8]];
const tierOf = (id: string): number => TIER.find(([re]) => re.test(id))?.[1] ?? 20;
export function versionOf(id: string): number[] {
  const m = id.replace(/\[[^\]]*\]/g, '').match(/\d+(?:[.-]\d+)*/);
  return m ? m[0].split(/[.-]/).map(Number) : [];
}
const byVersion = (a: number[], b: number[]): number => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (b[i] ?? -1) - (a[i] ?? -1); if (d) return d; } return 0; };

export function bestOf(models: readonly string[], provider = ''): string | null {
  const list = models.filter((m) => !notByDefault(provider, m));
  const ranked = list.map((m, i) => ({ m, i })).sort((a, b) => Number(LIGHT.test(a.m)) - Number(LIGHT.test(b.m)) || tierOf(b.m) - tierOf(a.m) || byVersion(versionOf(a.m), versionOf(b.m)) || a.i - b.i);
  return ranked[0]?.m ?? null;
}

export function defaultMembers(choices: readonly ModelChoice[]): CouncilSlot[] {
  const byProvider = new Map<string, ModelChoice[]>();
  for (const c of choices) {
    if (!c.provider || c.provider === 'moa') continue;
    byProvider.set(c.provider, [...(byProvider.get(c.provider) ?? []), c]);
  }
  const out: CouncilSlot[] = [];
  for (const [provider, list] of byProvider) {
    const tiers = list.filter((c) => c.tier !== undefined && !notByDefault(provider, c.model)).sort((a, b) => (b.tier as number) - (a.tier as number));
    const model = tiers[0]?.model ?? bestOf(list.map((c) => c.model), provider);
    if (model) out.push({ provider, model });
  }
  return out;
}

export const isOffered = (choices: readonly ModelChoice[], s: CouncilSlot): boolean => choices.some((c) => c.provider === s.provider && modelMark.same(c.model, s.model));
const sameSlot = (a: CouncilSlot, b: CouncilSlot): boolean => a.provider === b.provider && modelMark.same(a.model, b.model);

export const valueOfSlot = (s: CouncilSlot): string => valueOf(s.provider, s.model);

export function defaultChoice(choices: readonly ModelChoice[], current: string): CouncilChoice {
  const members = defaultMembers(choices);
  const s = splitValue(current);
  const known = choices.find((c) => c.value === current) ?? choices.find((c) => modelMark.same(c.value, current));
  const combiner: CouncilSlot | null = known ? { provider: known.provider, model: known.model } : current && s.provider ? { provider: s.provider, model: s.model } : null;
  return { members, combiner: combiner ?? members[0] ?? { provider: '', model: '' } };
}

interface PresetWire { enabled?: boolean; reference_models?: { provider?: string; model?: string; enabled?: boolean }[]; aggregator?: { provider?: string; model?: string }; fanout?: string }
const slotWire = (s: CouncilSlot): { provider: string; model: string } => ({ provider: s.provider, model: s.model });

export function choiceFromPreset(p: PresetWire | null | undefined): CouncilChoice | null {
  if (!p || typeof p !== 'object') return null;
  const members = (Array.isArray(p.reference_models) ? p.reference_models : []).filter((m) => m && m.enabled !== false && m.provider && m.model).map((m) => ({ provider: String(m.provider), model: String(m.model) }));
  const a = p.aggregator;
  if (!a?.provider || !a.model || members.length < MIN_COUNCIL) return null;
  return { members, combiner: { provider: String(a.provider), model: String(a.model) } };
}

export const fullPreset = (choice: CouncilChoice): PresetWire & { aggregator: { provider: string; model: string } } => ({
  enabled: true, reference_models: choice.members.map(slotWire), aggregator: slotWire(choice.combiner), fanout: 'user_turn'
});

export function firstWrite(choice: CouncilChoice, merged: Record<string, unknown>, preset = COUNCIL_PRESET): [string, string] {
  return ['moa.presets', JSON.stringify({ ...merged, [preset]: fullPreset(choice) })];
}

export function presetWrites(choice: CouncilChoice, saved: PresetWire | null | undefined, preset = COUNCIL_PRESET): Array<[string, string]> {
  const key = (f: string): string => 'moa.presets.' + preset + '.' + f;
  const out: Array<[string, string]> = [];
  const was = choiceFromPreset(saved);
  const sameMembers = !!was && was.members.length === choice.members.length && choice.members.every((m, i) => m.provider === (was.members[i] as CouncilSlot).provider && m.model === (was.members[i] as CouncilSlot).model);
  if (!sameMembers) out.push([key('reference_models'), JSON.stringify(choice.members.map(slotWire))]);
  if (!was || was.combiner.provider !== choice.combiner.provider || was.combiner.model !== choice.combiner.model) out.push([key('aggregator'), JSON.stringify(slotWire(choice.combiner))]);
  if (saved?.fanout !== 'user_turn') out.push([key('fanout'), 'user_turn']);
  if (saved?.enabled === false) out.push([key('enabled'), 'true']);
  return out;
}

export const slotLabel = (s: CouncilSlot): string => s.provider + ':' + s.model;
export function slotOfLabel(label: string, known: readonly CouncilSlot[] = []): CouncilSlot {
  const bare = label.replace(/\[reasoning=[^\]]*\]$/, '');
  const hit = known.find((s) => slotLabel(s) === bare);
  if (hit) return hit;
  const i = bare.indexOf(':');
  return i < 0 ? { provider: '', model: bare } : { provider: bare.slice(0, i), model: bare.slice(i + 1) };
}

export const startedCouncil = (c: CouncilChoice): CouncilTurn => ({
  members: c.members.map((slot): CouncilMember => ({ slot, state: 'waiting', text: '' })), combiner: c.combiner, phase: 'members', done: 0, total: c.members.length
});
export const isFailedReference = (text: string): boolean => /^\s*\[(failed|skipped):/i.test(text);
export const failedReason = (text: string): string => (/^\s*\[(?:failed|skipped):\s*([^\]]*)\]?/i.exec(text)?.[1] ?? '').trim();

interface MoaEvent { type: string; payload?: Record<string, unknown> | undefined }
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export function applyMoa(prev: CouncilTurn | null, ev: MoaEvent): CouncilTurn | null {
  if (!ev.type.startsWith('moa.')) return null;
  const p = ev.payload ?? {};
  const t: CouncilTurn = prev ?? { members: [], combiner: null, phase: 'members', done: 0, total: 0 };
  const known = t.members.map((m) => m.slot);
  const find = (slot: CouncilSlot): number => t.members.findIndex((m) => sameSlot(m.slot, slot));
  const upsert = (slot: CouncilSlot, patch: Partial<CouncilMember>): CouncilMember[] => {
    const i = find(slot);
    if (i < 0) return [...t.members, { slot, state: 'waiting', text: '', ...patch }];
    return t.members.map((m, j) => (j === i ? { ...m, ...patch } : m));
  };
  switch (ev.type) {
    case 'moa.progress': {
      const done = num(p['refs_done']), total = num(p['refs_total']);
      const label = str(p['label']);
      const members = label ? upsert(slotOfLabel(label, known), { state: 'answered' }) : t.members;
      return { ...t, members, done: done ?? t.done, total: total ?? Math.max(t.total, members.length) };
    }
    case 'moa.reference': {
      const text = str(p['text']);
      const slot = slotOfLabel(str(p['label']), known);
      const failed = isFailedReference(text);
      const members = upsert(slot, failed ? { state: 'failed', text: '', ...(failedReason(text) ? { reason: failedReason(text) } : {}) } : { state: 'answered', text });
      const count = num(p['count']);
      return { ...t, members, total: count ?? Math.max(t.total, members.length), done: Math.max(t.done, members.filter((m) => m.state !== 'waiting').length) };
    }
    case 'moa.phase':
    case 'moa.aggregating': {
      const agg = str(p['aggregator']);
      return { ...t, phase: 'combining', combiner: agg ? slotOfLabel(agg, [...(t.combiner ? [t.combiner] : []), ...known]) : t.combiner, done: num(p['refs_done']) ?? t.done, total: num(p['refs_total']) ?? t.total };
    }
    default: return t;
  }
}
export const finishedCouncil = (t: CouncilTurn): CouncilTurn => ({ ...t, phase: 'done' });
export const answersOf = (t: CouncilTurn): number => t.members.filter((m) => m.state === 'answered' && m.text !== '').length;

export interface CouncilDeps {
  client: GatewayClient;
  gwId(uiId: string): string | null;
  context(uiId: string): { options: ModelOptionsWire | null; ladder: readonly LadderTier[]; current: string; governed: boolean; running: boolean };
}

export const GOVERNED_WHY = 'A council runs only in an ungoverned session.';
const sentence = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface CouncilHost extends CouncilSource {
  start(uiId: string): Promise<CouncilChoice | null>;
}

export function createCouncil(deps: CouncilDeps): CouncilHost {
  const { client } = deps;
  const armedBy = new Map<string, CouncilChoice>();
  const subs = new Set<() => void>();
  const notify = (): void => { for (const f of [...subs]) f(); };

  async function userPresets(): Promise<Record<string, PresetWire> | null> {
    const r = (await client.requestRaw('config.get', { key: 'full' })) as { config?: { moa?: { presets?: unknown } } } | null;
    const p = r?.config?.moa?.presets;
    return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, PresetWire>) : null;
  }
  async function savedPreset(): Promise<PresetWire | null> {
    try { return (await userPresets())?.[COUNCIL_PRESET] ?? null; } catch (e) { log.info('the council preset was not read', e); return null; }
  }
  async function mergedPresets(): Promise<Record<string, unknown>> {
    const r = (await client.requestRaw('cli.exec', { argv: ['config', 'get', 'moa.presets', '--json'], timeout: 60 })) as { blocked?: boolean; code?: number; output?: string } | null;
    const text = r?.output ?? '';
    const from = text.indexOf('{');
    try {
      if (!r || r.blocked || r.code !== 0 || from < 0) throw new Error('unreadable');
      const v = JSON.parse(text.slice(from, text.lastIndexOf('}') + 1)) as unknown;
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not a map');
      return v as Record<string, unknown>;
    } catch (e) {
      log.warn('the engine\'s presets were not read', { e, r });
      throw new Error('The engine’s presets could not be read, and nothing changed.');
    }
  }
  async function configSet(key: string, value: string): Promise<void> {
    const r = (await client.requestRaw('cli.exec', { argv: ['config', 'set', key, value], timeout: 60 })) as { blocked?: boolean; code?: number; output?: string; hint?: string | null } | null;
    if (!r || r.blocked || r.code !== 0) {
      log.warn('config set ' + key + ' was refused', r);
      throw new Error((r?.blocked ? 'The engine doesn’t run settings here, and nothing changed.' : 'The engine refused a council setting, and nothing changed.'));
    }
  }

  return {
    can(uiId): CouncilSay {
      const c = deps.context(uiId);
      if (c.governed) return { ok: false, reason: GOVERNED_WHY };
      if (c.running) return { ok: false, reason: 'A council starts once the session is idle.' };
      return { ok: true };
    },
    async prepare(uiId): Promise<CouncilForm> {
      const c = deps.context(uiId);
      const options = choicesFrom(c.options, c.ladder).filter((x) => x.provider !== 'moa');
      const saved = choiceFromPreset(await savedPreset());
      const intact = saved && [...saved.members, saved.combiner].every((s) => isOffered(options, s)) ? saved : null;
      if (intact) return { options, choice: intact, remembered: true };
      const d = defaultChoice(options, c.current);
      const kept = saved ? saved.members.filter((s) => isOffered(options, s)) : [];
      return { options, choice: kept.length >= MIN_COUNCIL ? { members: kept, combiner: isOffered(options, saved?.combiner ?? { provider: '', model: '' }) ? (saved as CouncilChoice).combiner : d.combiner } : d, remembered: false };
    },
    async arm(uiId, choice): Promise<void> {
      if (choice.members.length < MIN_COUNCIL) throw new Error('A council needs at least ' + MIN_COUNCIL + ' members.');
      const said = this.can(uiId);
      if (!said.ok) throw new Error(said.reason);
      const mine = await userPresets().catch((e: unknown) => { throw new Error('The engine’s settings could not be read, and nothing changed: ' + sentence(e)); });
      const writes = mine === null ? [firstWrite(choice, await mergedPresets())] : presetWrites(choice, mine[COUNCIL_PRESET]);
      for (const [k, v] of writes) await configSet(k, v);
      armedBy.set(uiId, choice);
      notify();
    },
    armed: (uiId) => armedBy.get(uiId) ?? null,
    disarm(uiId) { if (armedBy.delete(uiId)) notify(); },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    async start(uiId): Promise<CouncilChoice | null> {
      const choice = armedBy.get(uiId);
      if (!choice) return null;
      armedBy.delete(uiId);
      notify();
      const gw = deps.gwId(uiId);
      if (!gw) throw new Error('The council could not start: this session is not on the engine yet.');
      return choice;
    }
  };
}

export type { ModelChoice };
