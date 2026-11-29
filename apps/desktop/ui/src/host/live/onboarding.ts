/* The first run's bot part on the desktop host (ADR-0066): the host's `onboarding_*` commands as the data seam's OnboardingSource. The
   provider offers it only when the host says `onboarding-v1` (`host_capabilities`); an older host has no such command, and then there
   is no source and the hand-off stays hidden. Nothing is invented: a field the host did not send is left empty. */
import type { OnboardingSource } from '../../data/provider';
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
}
const why = (e: unknown): Error => new Error(e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e));
const partOf = (v: unknown): Part | null => { const p = (v && typeof v === 'object' ? (v as Obj)['bots'] : null); return PARTS.includes(p as Part) ? (p as Part) : null; };

/** the source, once the host says it has it; null otherwise (or when it cannot be asked) */
export async function onboardingSource(d: OnboardingDeps): Promise<OnboardingSource | null> {
  const caps = await d.capabilities().catch(() => [] as readonly string[]);
  if (!caps.includes(CAPABILITY)) return null;
  const first = await d.state().catch(() => null);
  const part = store<Part | null>(partOf(first));
  /* the host's setup watch: nothing is set up for this computer, the only place there is today */
  const setup = store<{ label: string; done: number; total: number } | null>(null);
  return {
    async names() {
      const o = (await d.names().catch(() => null) ?? {}) as Obj;
      return { full: str(o['full']), login: str(o['login']) };
    },
    async places() {
      const list = await d.places().catch(() => []);
      return (Array.isArray(list) ? list : []).flatMap((p) => {
        const o = (p && typeof p === 'object' ? p : {}) as Obj, id = str(o['id']), label = str(o['label']);
        return id && label ? [{ id, label, hint: str(o['hint']) ?? '', ...(o['recommended'] === true ? { recommended: true } : {}) }] : [];
      });
    },
    async answer(step, value) {
      if (step === 'bots' && PARTS.includes(value as Part)) part.set(value as Part);   /* at once: the ledger is read right after */
      try { await d.answer(step, typeof value === 'string' ? value : [...value]); } catch (e) { throw why(e); }
    },
    setup,
    async propose(goals) { try { return await d.propose([...goals]); } catch (e) { throw why(e); } },
    async connector() {
      const o = await d.connector().catch(() => null) as Obj | null;
      const id = str(o?.['id']), name = str(o?.['name']);
      return id && name ? { id, name, why: str(o?.['why']) ?? '' } : null;
    },
    part
  };
}
