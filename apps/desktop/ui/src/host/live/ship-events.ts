import type { AgentTurn, ConversationEvent, Step } from '../../data/types';
import { notWritten, notWrittenStep } from '../../data/ship-words';

const GATE_RESTORED = 'Nothing was kept, and every file is as it was.';

export interface ShipSink {
  turn: AgentTurn | undefined;
  steps: readonly Step[] | null;
  emit(e: ConversationEvent): void;
  addStep(step: Step): void;
  kept(shipId: string): void;
  unsaved(): void;
}
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const paths = (v: unknown): string[] => (Array.isArray(v) ? strings(v.map((f: { path?: unknown } | null) => f?.path)).filter(Boolean) : []);

export function onShip(p: Record<string, unknown>, s: ShipSink): void {
  const not = notWritten(p), t = s.turn, files = paths(p['files']);
  if (not) { if (s.steps) s.addStep(notWrittenStep(not, [...s.steps].reverse().find((x) => x.title === 'ship')?.meta)); return; }
  const id = typeof p['ship_id'] === 'string' ? p['ship_id'] : '';
  if (id && p['status'] === 'restored' && t) {
    t.gate = { checks: strings((p['gate'] as { gates?: unknown } | null | undefined)?.gates), output: [], files, note: GATE_RESTORED };
    s.emit({ type: 'turn-gate', turnId: t.id, gate: t.gate });
  }
  if (!id || p['status'] !== 'shipped') return;
  if (t?.gate) { t.gate = undefined; s.emit({ type: 'turn-gate', turnId: t.id, gate: null }); }
  if (p['checkpoint']) {
    if (t && !t.kept?.includes(id)) { t.kept = [...(t.kept ?? []), id]; s.emit({ type: 'turn-kept', turnId: t.id, kept: t.kept }); }
    s.kept(id);
    return;
  }
  if (!('checkpoint' in p)) return;
  if (t) {
    t.unsaved = { files: [...new Set([...(t.unsaved?.files ?? []), ...files])], ...(typeof p['unsaved'] === 'string' ? { why: p['unsaved'] } : {}) };
    s.emit({ type: 'turn-unsaved', turnId: t.id, unsaved: t.unsaved });
  }
  s.unsaved();
}
