import type { OnboardingSource, ProposeProgress } from '../../data/provider';
import { store } from '../../data/store';

export const CAPABILITY = 'onboarding-v1';
type Part = 'todo' | 'later' | 'done';
const PARTS: readonly Part[] = ['todo', 'later', 'done'];
type Obj = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export interface OnboardingDeps {
  capabilities(): Promise<readonly string[]>;
  state(): Promise<unknown>; names(): Promise<unknown>; places(): Promise<unknown>;
  answer(step: string, value: unknown): Promise<unknown>; propose(goals: string[]): Promise<string>; connector(): Promise<unknown>;
  onPlaceChanged?(cb: () => void): () => void;
  onProposing?(cb: (e: unknown) => void): () => void;
  addConnector?: OnboardingSource['addConnector']; installed?: OnboardingSource['installed'];
}
const PROPOSING = ['asked', 'thinking', 'tool', 'ready', 'failed'] as const;
export function proposeFrom(e: unknown): ProposeProgress | null {
  const o = (e && typeof e === 'object' ? e : {}) as Obj, state = str(o['state']) as (typeof PROPOSING)[number];
  if (!PROPOSING.includes(state)) return null;
  const tool = str(o['tool']), detail = str(o['detail']), hash = str(o['plan_hash']), reason = str(o['reason']);
  return { state, attempt: typeof o['attempt'] === 'number' ? o['attempt'] : 1, ...(tool ? { tool } : {}), ...(detail ? { detail } : {}), ...(hash ? { hash } : {}), ...(reason ? { reason } : {}) };
}
const why = (e: unknown): Error => new Error(e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e));
const setupFrom = (v: unknown): { label: string; done: number; total: number } | null => {
  const o = (v && typeof v === 'object' ? (v as Obj)['setup'] : null) as Obj | null;
  if (!o || typeof o !== 'object') return null;
  const label = str(o['label']), done = o['done'], total = o['total'];
  return label && typeof done === 'number' && typeof total === 'number' ? { label, done, total } : null;
};
const partOf = (v: unknown): Part | null => { const p = (v && typeof v === 'object' ? (v as Obj)['bots'] : null); return PARTS.includes(p as Part) ? (p as Part) : null; };

export async function onboardingSource(d: OnboardingDeps): Promise<OnboardingSource | null> {
  const caps = await d.capabilities().catch(() => [] as readonly string[]);
  if (!caps.includes(CAPABILITY)) return null;
  const first = await d.state().catch(() => null), onProposing = d.onProposing?.bind(d);
  const part = store<Part | null>(partOf(first));
  const setup = store<{ label: string; done: number; total: number } | null>(setupFrom(first));
  d.onPlaceChanged?.(() => { void d.state().then((s) => { setup.set(setupFrom(s)); }, () => undefined); });
  return {
    async names() {
      const o = (await d.names().catch(() => null) ?? {}) as Obj;
      return { full: str(o['full']), login: str(o['login']) };
    },
    async places() {
      const list = await d.places().catch(() => []);
      return (Array.isArray(list) ? list : []).flatMap((p) => {
        const o = (p && typeof p === 'object' ? p : {}) as Obj, id = str(o['id']), label = str(o['label']);
        const state = str(o['state']);
        return id && label ? [{ id, label, hint: str(o['hint']) ?? '', ...(o['recommended'] === true ? { recommended: true } : {}), ...(state ? { state } : {}) }] : [];
      });
    },
    async answer(step, value) {
      if (step === 'bots' && PARTS.includes(value as Part)) part.set(value as Part);
      let kept: unknown;
      try { kept = await d.answer(step, typeof value === 'string' ? value : [...value]); } catch (e) { throw why(e); }
      if (step === 'place') setup.set(setupFrom(kept));
    },
    setup,
    async propose(goals) { try { return await d.propose([...goals]); } catch (e) { throw why(e); } },
    ...(onProposing ? { proposing: (fn: (e: ProposeProgress) => void) => onProposing((e) => { const got = proposeFrom(e); if (got) fn(got); }) } : {}),
    async connector() {
      const o = await d.connector().catch(() => null) as Obj | null;
      const id = str(o?.['id']), name = str(o?.['name']), bots = Array.isArray(o?.['bots']) ? (o['bots'] as unknown[]).filter((b): b is string => typeof b === 'string') : [];
      return id && name ? { id, name, why: str(o?.['why']) ?? '', ...(bots.length ? { bots } : {}) } : null;
    },
    ...(d.addConnector ? { addConnector: d.addConnector } : {}), ...(d.installed ? { installed: d.installed } : {}),
    part
  };
}
