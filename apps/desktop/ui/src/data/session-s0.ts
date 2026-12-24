import type { Watch } from './provider';

export type CarefulStep = 'supervised' | 'auto_edits' | 'auto' | 'full';
export const CAREFUL_STEPS: readonly CarefulStep[] = ['supervised', 'auto_edits', 'auto', 'full'];
export const CAREFUL: Readonly<Record<CarefulStep, { name: string; meaning: string }>> = {
  supervised: { name: 'Supervised', meaning: 'Asks before every change and every command.' },
  auto_edits: { name: 'Auto-accept edits', meaning: 'Changes apply when the gate passes; commands ask.' },
  auto: { name: 'Auto', meaning: 'Only your approval rules ask.' },
  full: { name: 'Full access', meaning: 'Nothing asks. Every write is still recorded.' }
};
export const DEFAULT_CAREFUL: CarefulStep = 'auto_edits';

export type Avail = { ok: true; limit?: string } | { ok: false; why: string };
export const YES: Avail = { ok: true };
export const no = (why: string): Avail => ({ ok: false, why });

export interface SessionCapabilities {
  engine: { caps: ReadonlySet<string>; createParams: ReadonlySet<string> };
  plugin: { present: boolean; version: string | null; rpc: ReadonlySet<string> };
  launch: {
    create: Avail;
    folder: Avail; model: Avail; effort: Avail; skills: Avail;
    efforts: readonly string[];
    careful: Readonly<Record<CarefulStep, Avail>>;
  };
  session: {
    fork: Avail; compact: Avail; rewind: Avail; changeModel: Avail; changeEffort: Avail;
    changeCareful: Readonly<Record<CarefulStep, Avail & { inPlace?: boolean }>>;
    changeFolder: Avail; changeSkills: Avail;
  };
}

export interface LaunchSettings {
  folder: string | null;
  careful: CarefulStep;
  effort: string | null;
  fellBack: boolean;
}

export type ThreadLine =
  | {
      kind: 'settings'; id: string;
      afterTurn: string | null;
      text: string;
      cost: string | null;
      costWhy?: string;
      what?: 'model';
    }
  | {
      kind: 'failed'; id: string; afterTurn: string | null; text: string;
      action?: 'folder' | 'retry' | 'careful' | 'signin';
      unsent?: string;
    }
  | {
      kind: 'checkpoint'; id: string; afterTurn: string | null; at: string;
      action: 'rewound' | 'undone';
      to: { shipId: string | null; label: string };
      files: number;
      rewindShipId: string;
      undoShipId: string | null;
    };

export type NewLine = ThreadLine extends infer T ? (T extends ThreadLine ? Omit<T, 'id' | 'afterTurn'> : never) : never;

export type RewindStatus = 'rewound' | 'planned' | 'nothing_to_do' | 'refused';
export interface RewindResult {
  status: RewindStatus;
  isolation: 'own_worktree' | 'shared_unchanged' | 'refused';
  why?: string;
  fromCommit?: string;
  toCommit?: string;
  files: readonly { path: string; action: 'restore' | 'delete' | 'recreate' }[];
  rewindShipId?: string;
  undo?: { shipId: string };
  unsaved?: readonly string[];
}

export interface SessionControls {
  capabilities: Watch<SessionCapabilities>;
  launch: Watch<LaunchSettings>;
  setLaunch(patch: Partial<Pick<LaunchSettings, 'folder' | 'careful' | 'effort'>>): string | null;
  setCareful(step: CarefulStep): Promise<string | null>;
  setEffort(effort: string): Promise<string | null>;
  rewind(sessionId: string, shipId: string | null, o?: { dryRun?: boolean; expectHead?: string }): Promise<RewindResult>;
  head(sessionId: string): string | null;
  before(sessionId: string, shipId: string): string | null | undefined;
  pickFolder: (() => Promise<string | null>) | null;
}
