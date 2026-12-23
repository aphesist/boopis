import type { Drawn, Finding } from './same-component.mjs';

export interface ShardRun {
  shard: number; of: number; selected: number; generated: string; seconds: number; themes: string[]; widths: number[]; area: string[] | null; story: string | null; update: boolean;
  rows: Array<{ k: number; story: string; state: string }>; findings: Finding[]; static: Array<{ area: string; check: string; file: string; line: number; msg: string; snippet: string }>; drawn: Drawn[];
}
export interface Summary { states: number; stories: number; seconds: number; failures: number; byArea: Record<string, number>; byCheck: Record<string, number>; byAreaCheck: Record<string, Record<string, number>>; findings: Finding[] }
export function mergeRuns(runs: readonly ShardRun[]): Omit<Summary, 'failures' | 'byArea' | 'byCheck' | 'byAreaCheck'>;
export function mergeReports(from: string, to: string): Summary;
export function goldenShas(dir: string): Map<string, string>;
export function mergeGoldens(from: string, to: string, before?: string): { total: number; added: string[]; changed: string[]; gone: string[] };
