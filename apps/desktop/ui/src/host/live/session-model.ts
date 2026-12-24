import type { Todo } from '../../data/types';
import type { GatewayEvent } from '../gateway';
import { isCouncilReport } from './council';
import { capLines, outputFor, shipLine, todosFrom } from './map-details';
import type { BlankWire, BreakdownWire, CascadeWire, DescribeWire, DiffWire, InfoWire, InventoryWire, ShipWire, StatsWire, TodoWire, UsageWire } from './wire';

export interface BlankState { id: string; question: string; options: readonly string[]; blocks: readonly string[]; answer: string | null; lapsed: boolean; guess: string; deadline: string | null }
export interface SessionModel {
  todos: Todo[]; todoRevision: number;
  usage: UsageWire | null; breakdown: BreakdownWire | null; info: InfoWire | null;
  output: string[]; steps: number; running: boolean; stopped: boolean; turnStartedAt: number | null; turnEndedAt: number | null; title: string;
  started: boolean;
  stats: StatsWire | null; cascade: CascadeWire | null; describe: DescribeWire | null; diff: DiffWire | null; inventory: InventoryWire | null;
  blanks: BlankState[];
  wantGoverned: boolean | null; wantModel: string | null;
  smart: boolean;
  history: boolean[]; turnFailed: boolean;
  appliedModel: string | null;
  appliedTier: string | null;
  answered: string | null;
  once: { default: string } | null;
  council: number | null;
  revision: number | null; generation: number | null;
  pick: PendingPick | null;
}
export interface PendingPick { value: string; requestId: string; asked: string | null; confirmed: string | null }

export function infoReport(info: InfoWire): InfoWire {
  if (!isCouncilReport(info.provider, info.model)) return info;
  const { model: _model, provider: _provider, ...rest } = info;
  return rest;
}
export function usageReport(usage: UsageWire): UsageWire {
  if (!isCouncilReport(null, usage.model)) return usage;
  const { model: _model, ...rest } = usage;
  return rest;
}
export function newModel(): SessionModel {
  return {
    todos: [], todoRevision: -1, usage: null, breakdown: null, info: null, output: [], steps: 0, running: false, stopped: false, turnStartedAt: null, turnEndedAt: null, title: '', started: false,
    stats: null, cascade: null, describe: null, diff: null, inventory: null, blanks: [], wantGoverned: null, wantModel: null,
    smart: false, history: [], turnFailed: false, appliedModel: null, appliedTier: null, answered: null, once: null, council: null,
    revision: null, generation: null, pick: null
  };
}

export type Part = 'todos' | 'usage' | 'info' | 'output' | 'run' | 'blanks' | 'stats' | 'cascade' | 'diff';
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function applyEvent(m: SessionModel, ev: GatewayEvent, nowMs: number): Part[] {
  const p = obj(ev.payload);
  if (typeof ev['execution_generation'] === 'number') m.generation = ev['execution_generation'];
  switch (ev.type) {
    case 'todo.updated': {
      const rev = typeof p['revision'] === 'number' ? p['revision'] : m.todoRevision + 1;
      if (rev < m.todoRevision) return [];
      m.todoRevision = rev; m.todos = todosFrom(p['todos'] as TodoWire[] | undefined);
      return ['todos'];
    }
    case 'session.usage': { const u = p['usage']; if (u && typeof u === 'object') { m.usage = usageReport(u as UsageWire); return ['usage']; } return []; }
    case 'session.info': {
      const info = { ...(m.info ?? {}), ...infoReport(p as InfoWire) } as InfoWire;
      m.info = info;
      if (info.usage) m.usage = usageReport(info.usage);
      if (typeof p['turn_started_at'] === 'number' && m.running) m.turnStartedAt = p['turn_started_at'] * 1000;
      return ['info', 'usage'];
    }
    case 'message.start': m.turnFailed = false; m.running = true; m.stopped = false; m.steps = 0; m.turnStartedAt = nowMs; m.turnEndedAt = null; return ['run'];
    case 'tool.start': if (!m.running) { m.running = true; m.turnStartedAt ??= nowMs; } m.steps++; return ['run'];
    case 'tool.complete': if (p['is_error'] === true) m.turnFailed = true; m.output = capLines([...m.output, ...outputFor(p as Parameters<typeof outputFor>[0])]); return ['output'];
    case 'message.complete': {
      m.running = false; m.turnEndedAt = nowMs; m.stopped = typeof p['outcome'] === 'string' && p['outcome'] !== 'completed';
      if (p['usage'] && typeof p['usage'] === 'object') { m.usage = usageReport(p['usage'] as UsageWire); if (typeof m.usage.model === 'string' && m.usage.model) m.answered = m.usage.model; }
      m.history = [...m.history, m.turnFailed || m.stopped].slice(-6); m.turnFailed = false;
      return ['run', 'usage', 'stats', 'cascade', 'diff'];
    }
    case 'plugin.boopis.ship.completed': if ((p as { status?: string }).status === 'restored') m.turnFailed = true; m.output = capLines([...m.output, ...shipLine(p as unknown as ShipWire)]); return ['output', 'diff'];
    case 'plugin.boopis.checkpoint.rewound': return ['diff'];
    case 'plugin.boopis.cascade.updated': return ['cascade', 'stats'];
    case 'plugin.boopis.ledger.appended': return ['stats'];
    case 'session.updated':
      if (p['operation'] === 'model' && (p['status'] === 'refused' || p['status'] === 'confirmation_required')) { m.appliedModel = null; return ['info']; }
      return [];
    case 'plugin.boopis.blank.opened': {
      const b = p as unknown as BlankWire;
      if (!b.blank_id || m.blanks.some((x) => x.id === b.blank_id)) return [];
      m.blanks.push({ id: b.blank_id, question: b.question ?? '', options: b.options ?? [], blocks: b.blocks ?? [], answer: null, lapsed: false, guess: b.guess ?? '', deadline: b.deadline ?? null });
      return ['blanks'];
    }
    case 'plugin.boopis.blank.filled': {
      const b = m.blanks.find((x) => x.id === p['blank_id']);
      if (!b || b.answer !== null) return [];
      b.answer = typeof p['answer'] === 'string' ? p['answer'] : '';
      return ['blanks'];
    }
    case 'plugin.boopis.blank.lapsed': {
      const b = m.blanks.find((x) => x.id === p['blank_id']);
      if (!b || b.lapsed) return [];
      b.lapsed = true;
      return ['blanks'];
    }
    default: return [];
  }
}
