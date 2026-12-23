import { saidBy } from '../../data/call-outcome';
import type { GateFail } from '../../data/types';

const GATE_RESTORED = 'Nothing was kept, and every file is as it was.';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);
export const pathsOf = (v: unknown): string[] => (Array.isArray(v) ? strings(v.map((f: { path?: unknown } | null) => f?.path)) : []);

export function gateOutput(result: unknown): string[] {
  if (typeof result !== 'string' || !result.trim()) return [];
  let text = result;
  try { const j = JSON.parse(result) as { output?: unknown; reason?: unknown }; text = typeof j.output === 'string' && j.output.trim() ? j.output : typeof j.reason === 'string' ? j.reason : result; } catch { text = result; }
  const lines = text.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
  return lines.length > 12 ? [...lines.slice(0, 12), '… ' + (lines.length - 12) + ' more lines'] : lines;
}

export function gateFail(answer: unknown): GateFail {
  const p = saidBy(answer) ?? {}, named = pathsOf(p['files']);
  return {
    checks: strings((p['gate'] as { gates?: unknown } | null | undefined)?.gates), output: typeof answer === 'string' ? gateOutput(answer) : [],
    files: named.length ? named : [...strings(p['restored']), ...strings(p['removed'])], note: GATE_RESTORED
  };
}
