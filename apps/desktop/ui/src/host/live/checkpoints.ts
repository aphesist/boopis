/* A session's kept ships as the thread reads them (ADR-0058; docs/specs/checkpoint-rewind.md section 8): which agent
   turn kept which ships (what "Rewind files to here" goes back to), the rewinds as lines between the turns, and the
   head a rewind expects. Read from `checkpoint.list {chain: true}` on a resume; the live path adds to it as
   `ship.completed` and `checkpoint.rewound` arrive. Pure. */
import type { AgentTurn, Turn } from '../../data/types';
import type { ThreadLine } from '../../data/session-s0';
import type { Unsaved } from '../../data/ship-words';

export interface CheckpointWire { ship_id: string; files?: string[]; ts?: string; kind?: string; session_id?: string; turn_id?: string; rewind_to?: string }

/** the checkpoints from `checkpoint.list`'s answer, the malformed ones left out */
export function checkpointsFrom(res: unknown): CheckpointWire[] {
  const list = (res as { checkpoints?: unknown } | null)?.checkpoints;
  return Array.isArray(list) ? (list as CheckpointWire[]).filter((c) => typeof c?.ship_id === 'string' && !!c.ship_id) : [];
}

export function unsavedFrom(res: unknown): CheckpointWire[] {
  return checkpointsFrom({ checkpoints: (res as { unsaved?: unknown } | null)?.unsaved });
}

export function unsavedByTurn(turns: readonly Turn[], entries: readonly CheckpointWire[]): Map<string, Unsaved> {
  const out = new Map<string, Unsaved>();
  for (const t of agents(turns)) {
    const files = entries.filter((e) => !!t.engineTurn && e.turn_id === t.engineTurn).flatMap((e) => e.files ?? []);
    if (files.length) out.set(t.id, { files: [...new Set(files)] });
  }
  return out;
}

export function beforeOf(order: readonly CheckpointWire[], shipId: string): string | null | undefined {
  const at = order.findIndex((e) => e.ship_id === shipId);
  return at < 0 ? undefined : order[at - 1]?.ship_id ?? null;
}

function stateOf(order: readonly CheckpointWire[], shipId: string | null): string | null {
  let at = shipId;
  for (let n = order.length; n > 0 && at !== null; n--) {
    const e = order.find((x) => x.ship_id === at);
    if (e?.kind !== 'rewind') break;
    at = targetOf(e.rewind_to);
  }
  return at;
}

const agents = (turns: readonly Turn[]): AgentTurn[] => turns.filter((t): t is AgentTurn => t.role === 'assistant');

/** each agent turn's kept ships (not rewinds), by the engine's turn id the plugin recorded on them */
export function keptByTurn(turns: readonly Turn[], entries: readonly CheckpointWire[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const byEngine = new Map(agents(turns).filter((t) => t.engineTurn).map((t) => [t.engineTurn as string, t.id]));
  for (const e of entries) {
    if (e.kind === 'rewind' || !e.turn_id) continue;
    const id = byEngine.get(e.turn_id);
    if (id) out.set(id, [...(out.get(id) ?? []), e.ship_id]);
  }
  return out;
}

/** the words for where a rewind went: "after turn 3", "before this session's changes"; a ship no turn here kept is "an earlier change" */
const targetOf = (rewindTo: string | null | undefined): string | null => (rewindTo === 'base' ? null : rewindTo ?? null);

export function undoesRewind(earlier: readonly CheckpointWire[], target: string | null): boolean {
  return earlier.at(-1)?.kind === 'rewind' && earlier.length > 1 && earlier.at(-2)?.ship_id === target;
}

export function rewindLabel(turns: readonly Turn[], target: string | null, order: readonly CheckpointWire[] = []): string {
  const shipId = stateOf(order, target);
  if (shipId === null) return 'before this session\'s changes';
  const list = agents(turns);
  const i = list.findIndex((t) => t.kept?.includes(shipId));
  return i >= 0 ? 'after turn ' + (i + 1) : 'after an earlier change';
}

/** the rewinds as lines, each after the turn it followed; only the last change of the session offers its undo */
export function rewindLines(turns: readonly Turn[], entries: readonly CheckpointWire[]): ThreadLine[] {
  const byEngine = new Map(agents(turns).filter((t) => t.engineTurn).map((t) => [t.engineTurn as string, t.id]));
  const lines: ThreadLine[] = [];
  let head: string | null = null;
  entries.forEach((e, i) => {
    if (e.kind === 'rewind') {
      const to = targetOf(e.rewind_to);
      const undone = undoesRewind(entries.slice(0, i), to);
      lines.push({
        kind: 'checkpoint', id: 'rw-' + e.ship_id, afterTurn: e.turn_id ? byEngine.get(e.turn_id) ?? null : null, at: e.ts ?? '',
        action: undone ? 'undone' : 'rewound', to: { shipId: to, label: rewindLabel(turns, to, entries) }, files: e.files?.length ?? 0,
        rewindShipId: e.ship_id, undoShipId: i === entries.length - 1 ? head : null
      });
    }
    head = e.ship_id;
  });
  return lines;
}

/** the head checkpoint a rewind expects: the last kept ship */
export const headOf = (entries: readonly CheckpointWire[]): string | null => entries[entries.length - 1]?.ship_id ?? null;
