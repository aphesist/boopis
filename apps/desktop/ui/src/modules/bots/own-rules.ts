import type { ApprovalTier, Bot, Choice, Rule } from '../../data';
import { APPROVAL_TIERS } from '../../data/types';
import { isDraft, ofBot } from '../settings/rule-parts';

export type OwnSense = 'ask' | 'allow' | 'never';
export interface OwnRule {
  key: string;
  from: 'tier' | 'rule';
  sense: OwnSense;
  text: string;
  enabled: boolean;
  draft: boolean;
  rule?: Rule;
  kind?: Choice;
}

const KIND_SAYS: Readonly<Record<string, { ask: string; never: string }>> = {
  deploys: { ask: 'deploying anywhere', never: 'deploy anywhere' },
  push: { ask: 'pushing to protected branches', never: 'push to protected branches' },
  network: { ask: 'reaching the network', never: 'reach the network' },
  spend: { ask: 'spending past the run cap', never: 'spend past the run cap' },
  people: { ask: 'messaging people', never: 'message people' },
  outside: { ask: 'writing outside its workspace', never: 'write outside its workspace' },
  delete: { ask: 'deleting files', never: 'delete files' },
  commands: { ask: 'running commands', never: 'run commands' }
};
const lower = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);
export function tierWords(kind: Choice, sense: 'ask' | 'never'): string {
  const says = KIND_SAYS[kind.id];
  if (sense === 'ask') return 'Asks before ' + (says?.ask ?? lower(kind.name));
  return says ? 'May never ' + says.never : 'May never: ' + lower(kind.name);
}
export const canAllow = (kind: Choice): boolean => (kind.tiers ?? APPROVAL_TIERS).includes('allow');
export const tierOfSense = (sense: 'ask' | 'never'): ApprovalTier => (sense === 'never' ? 'block' : 'ask');

export function ownRules(b: Pick<Bot, 'id' | 'name' | 'cfg'>, kinds: readonly Choice[], rules: readonly Rule[] | null, off: ReadonlyMap<string, 'ask' | 'never'> = new Map()): OwnRule[] {
  const out: OwnRule[] = [];
  for (const r of rules ?? []) {
    if (!ofBot(r, b)) continue;
    out.push({ key: 'rule:' + r.id, from: 'rule', sense: r.type === 'exception' ? 'allow' : 'ask', text: r.text, enabled: r.enabled, draft: isDraft(r), rule: r });
  }
  const tiers = b.cfg.approvals ?? {};
  for (const k of kinds) {
    const key = 'tier:' + k.id, t = tiers[k.id];
    if (t === 'block') out.push({ key, from: 'tier', sense: 'never', text: tierWords(k, 'never'), enabled: true, draft: false, kind: k });
    else if (t === 'ask' && canAllow(k)) out.push({ key, from: 'tier', sense: 'ask', text: tierWords(k, 'ask'), enabled: true, draft: false, kind: k });
    else if (t === 'allow' && off.has(key)) { const s = off.get(key) as 'ask' | 'never'; out.push({ key, from: 'tier', sense: s, text: tierWords(k, s), enabled: false, draft: false, kind: k }); }
  }
  const rank: Record<OwnSense, number> = { ask: 0, never: 1, allow: 2 };
  return out.sort((x, y) => Number(y.draft) - Number(x.draft) || rank[x.sense] - rank[y.sense]);
}

export function ownCount(b: Pick<Bot, 'id' | 'name' | 'cfg'>, kinds: readonly Choice[], rules: readonly Rule[] | null): { rules: number; drafts: number } {
  const list = ownRules(b, kinds, rules);
  return { rules: list.filter((r) => !r.draft).length, drafts: list.filter((r) => r.draft).length };
}

export function botStatus(b: Pick<Bot, 'id' | 'name' | 'cfg'>, kinds: readonly Choice[], rules: readonly Rule[] | null): string {
  const n = ownCount(b, kinds, rules);
  const own = n.rules ? n.rules + (n.rules === 1 ? ' rule of its own' : ' rules of its own') : '';
  return [own, n.drafts ? n.drafts + (n.drafts === 1 ? ' draft' : ' drafts') + ' to finish' : '', b.cfg.cap ? '$' + b.cfg.cap + ' cap' : ''].filter(Boolean).join(' · ');
}
