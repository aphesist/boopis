import type { ErrorSurface, FreeTierStatusResult, ModelOptionsResult, PlanUsageGauge } from '../vendor/hermes-shared/gateway-contract.generated';
import type { GatewayClient } from './gateway';

export interface GaugeView { provider: string; title: string; usedPercent: number; resetsAtMs: number | null }
export interface LimitView { code: string; message: string; resetsAtMs: number | null }
export type PlanKind = 'free' | 'none' | 'unknown';
export type PlanState = 'ready' | 'claimable' | 'unavailable' | 'failed' | 'unknown';
export interface PlanView {
  kind: PlanKind;
  state: PlanState;
  label: string;
  model: string | null;
  detail: string;
  gauges: readonly GaugeView[];
  gaugesNote: string | null;
  limit: LimitView | null;
  checking: boolean;
}

export function inWords(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return 'in under a minute';
  if (s < 90 * 60) return `in about ${String(Math.round(s / 60))} minutes`;
  const h = Math.round(s / 3600);
  return h <= 1 ? 'in about an hour' : h < 48 ? `in about ${String(h)} hours` : `in about ${String(Math.round(h / 24))} days`;
}
const clock = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export function resetText(resetsAtMs: number | null, now: number): string {
  return resetsAtMs === null ? '' : resetsAtMs <= now ? 'Lifts shortly.' : `Lifts ${inWords(resetsAtMs - now)}, at ${clock(resetsAtMs)}.`;
}

const FREE_TITLES: Readonly<Record<string, string>> = {
  free_tier_rate_limited: 'The free allowance is used up for now',
  free_tier_at_capacity: 'The free model is busy',
  free_tier_outage: 'The free model is not answering',
  free_tier_model_not_free: 'That model is not on the free tier',
  free_tier_feature_not_free: 'That is not on the free tier',
  free_tier_admission_closed: 'The free tier is full right now'
};
export const limitTitle = (code: string): string => FREE_TITLES[code] ?? (code.startsWith('usage_') ? 'A usage limit was reached' : 'The free tier stopped this turn');

export function limitFromSurface(s: ErrorSurface | null | undefined): LimitView | null {
  if (!s) return null;
  const message = typeof s['message'] === 'string' ? s['message'] : '';
  const sec = typeof s.resets_at === 'number' && Number.isFinite(s.resets_at) ? s.resets_at : null;
  if (s.code.startsWith('free_tier_')) return { code: s.code, message, resetsAtMs: sec === null ? null : Math.round(sec * 1000) };
  const u = s.usage_limit;
  if (u) return { code: 'usage_' + u.gauge_id, message: u.message, resetsAtMs: typeof u.resets_at_ms === 'number' ? u.resets_at_ms : sec === null ? null : Math.round(sec * 1000) };
  return null;
}

export function gaugesOf(options: ModelOptionsResult | null | undefined): GaugeView[] {
  const out: GaugeView[] = [];
  for (const row of options?.providers ?? []) {
    for (const g of (row.plan_usage?.gauges ?? []) as PlanUsageGauge[]) {
      out.push({ provider: row.name, title: g.title ?? g.label, usedPercent: Math.round((1 - Math.min(1, Math.max(0, g.left_fraction))) * 100), resetsAtMs: g.resets_at_ms ?? null });
    }
  }
  return out;
}

export interface PlanInput { status: FreeTierStatusResult | null; options: ModelOptionsResult | null; limit: LimitView | null }

export function planView({ status, options, limit }: PlanInput, _now = Date.now()): PlanView {
  const gauges = gaugesOf(options);
  const note = gauges.length ? null : 'Limits show here when one is reached.';
  const base = { gauges, gaugesNote: note, limit, checking: !!status?.challenge, label: status?.label ?? '', model: status?.model ?? null };
  if (!status) return { ...base, kind: 'unknown', state: 'unknown', detail: '', gaugesNote: null, model: null };
  if (status.error && !status.available) {
    const wait = status.retry_after ? `, try again ${inWords(status.retry_after * 1000)}` : '';
    return { ...base, kind: 'none', state: 'failed', detail: `${status.error.replace(/\.$/, '')}${wait}.`, gaugesNote: null };
  }
  if (status.available) return { ...base, kind: 'free', state: 'ready', detail: limit ? limitTitle(limit.code) + '.' : 'One model, no account.' };
  if (status.enabled) return { ...base, kind: 'none', state: 'claimable', detail: 'Set it up with Change models.', gaugesNote: null };
  return { ...base, kind: 'none', state: 'unavailable', detail: '', gaugesNote: null };
}

let last: LimitView | null = null;
export const rememberLimit = (l: LimitView | null): void => { if (l) last = l; };
export const lastLimit = (): LimitView | null => last;
export const resetLimitMemory = (): void => { last = null; };

type Asker = Pick<GatewayClient, 'request'>;
export async function loadPlan(client: Asker, now = Date.now()): Promise<PlanView> {
  const [status, options] = await Promise.allSettled([client.request('free_tier.status', {}), client.request('model.options', {})]);
  return planView({ status: status.status === 'fulfilled' ? status.value : null, options: options.status === 'fulfilled' ? options.value : null, limit: last }, now);
}

export function planLines(p: PlanView, now = Date.now()): string[] {
  const out = [`models plan: ${p.kind}${p.state === 'unknown' ? '' : ` (${p.state})`}${p.label ? `, ${p.label}` : ''}${p.model ? `, model ${p.model}` : ''}`, ...(p.detail ? [`  ${p.detail}`] : [])];
  if (p.checking) out.push('  a browser check from the account service is running');
  for (const g of p.gauges) out.push(`  ${g.provider} ${g.title}: ${String(g.usedPercent)}% used${g.resetsAtMs === null ? '' : `, resets ${inWords(g.resetsAtMs - now)}`}`);
  if (p.gaugesNote) out.push(`  ${p.gaugesNote}`);
  if (p.limit) out.push(`  last limit: ${p.limit.code}${p.limit.message ? `: ${p.limit.message}` : ''}${p.limit.resetsAtMs === null ? '' : `; ${resetText(p.limit.resetsAtMs, now)}`}`);
  return out;
}

let source: (() => Promise<PlanView>) | null = null;
export const registerPlanSource = (fn: (() => Promise<PlanView>) | null): void => { source = fn; };
export async function currentPlan(): Promise<PlanView | null> {
  if (!source) return null;
  try { return await source(); } catch { return null; }
}
