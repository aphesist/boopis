import type { LaterFeature, WaitOutcome } from '../../data/types';

const RULE_LINE = /^Rule: “(.*)”$/;
const HEAD_LINE = /^[A-Za-z0-9_.-]{1,64} asks: (.+)$/;

export interface RuleCard {
  rule?: string;
  scope?: string;
}

export function ruleCard(description: string): RuleCard | null {
  const lines = description.split('\n').map((l) => l.trim()).filter(Boolean);
  const head = HEAD_LINE.exec(lines[0] ?? '');
  if (!head) return null;
  const rules = lines.map((l) => RULE_LINE.exec(l)?.[1]).filter((r): r is string => !!r);
  const held = lines.some((l) => l.startsWith('The reviewer could not check this'));
  if (!rules.length && !held) return null;
  const words = head[1] ?? '';
  const dot = words.indexOf(' · ');
  const out: RuleCard = {};
  if (rules.length) out.rule = rules.join(' · ');
  if (dot > 0) out.scope = words.slice(dot + 3).trim();
  return out;
}

const PLACEHOLDER = /^<[\w.-]+>( \(plugin approval rule\))?$/;
const ENGINE_TAIL = /\s*\(plugin approval rule\)\s*$/;
export function cardWords(command: string, description: string): { title: string; command: string; meta: string } {
  const lines = description.split('\n').map((l) => l.replace(ENGINE_TAIL, '').trim()).filter(Boolean);
  const head = HEAD_LINE.exec(lines[0] ?? '');
  const placeholder = PLACEHOLDER.test(command.trim());
  const below = head ? lines[1] ?? '' : '';
  const real = placeholder ? (below && !RULE_LINE.test(below) && !below.startsWith('(') ? below : '') : command.trim();
  const what = head ? (head[1] ?? '').split(' · ')[0] ?? '' : lines[0] ?? '';
  return { title: real || what || 'Approval needed', command: real, meta: what };
}

export function ruleChoice(outcome: WaitOutcome): 'once' | 'session' | 'deny' {
  if (outcome === 'turn') return 'session';
  if (outcome === 'approved' || outcome === 'always') return 'once';
  return 'deny';
}

export interface RulesDeps {
  plugin: (method: string, params: Record<string, unknown>) => Promise<unknown>;
  host: { get: () => Promise<unknown>; put: (rule: unknown, expectedRevision: number) => Promise<unknown> } | null;
}

export async function enableRules(deps: RulesDeps, later: Set<LaterFeature>): Promise<boolean> {
  try {
    const d = await deps.plugin('describe', {}) as { capabilities?: unknown };
    const caps = Array.isArray(d?.capabilities) ? d.capabilities : [];
    if (caps.includes('rules-v1') && deps.host) { later.add('approval-rules'); later.add('rules-settings'); return true; }
  } catch { }
  return false;
}

export async function keepDraft(deps: RulesDeps, sessionId: string, description: string): Promise<string | null> {
  if (!deps.host || !sessionId || !description) return null;
  const draft = await deps.plugin('rules.draft', { session_id: sessionId, description }) as Record<string, unknown>;
  const excepts = Array.isArray(draft['excepts']) ? draft['excepts'] : [];
  if (!excepts.length || typeof draft['text'] !== 'string') return null;
  const got = await deps.host.get() as { rules?: { revision?: unknown } };
  const revision = typeof got?.rules?.revision === 'number' ? got.rules.revision : 0;
  const rule = { ...draft, type: 'exception', source: 'card', state: 'draft', enabled: true };
  const saved = await deps.host.put(rule, revision) as { id?: unknown };
  return typeof saved?.id === 'string' ? saved.id : null;
}
