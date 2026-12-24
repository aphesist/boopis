import { callOutcome } from '../../data/call-outcome';
import type { CallOutcome } from '../../data/call-outcome';
import type { AgentTurn, ConversationEvent } from '../../data/types';
import { gateFail, pathsOf } from './gate-output';

export interface ShipSink {
  turn: AgentTurn | undefined;
  emit(e: ConversationEvent): void;
  settle(o: CallOutcome): void;
  kept(shipId: string): void;
  unsaved(): void;
}

export function onShip(p: Record<string, unknown>, s: ShipSink): void {
  const t = s.turn, id = typeof p['ship_id'] === 'string' ? p['ship_id'] : '', outcome = callOutcome('ship', p);
  if (outcome) s.settle(outcome);
  if (id && p['status'] === 'restored' && p['reason'] !== 'stopped' && t) { t.gate = gateFail(p); s.emit({ type: 'turn-gate', turnId: t.id, gate: t.gate }); }
  if (!id || p['status'] !== 'shipped') return;
  if (t?.gate) { t.gate = undefined; s.emit({ type: 'turn-gate', turnId: t.id, gate: null }); }
  if (p['checkpoint']) {
    if (t && !t.kept?.includes(id)) { t.kept = [...(t.kept ?? []), id]; s.emit({ type: 'turn-kept', turnId: t.id, kept: t.kept }); }
    s.kept(id);
    return;
  }
  if (!('checkpoint' in p)) return;
  if (t) {
    t.unsaved = { files: [...new Set([...(t.unsaved?.files ?? []), ...pathsOf(p['files'])])], ...(typeof p['unsaved'] === 'string' ? { why: p['unsaved'] } : {}) };
    s.emit({ type: 'turn-unsaved', turnId: t.id, unsaved: t.unsaved });
  }
  s.unsaved();
}
