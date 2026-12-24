export type WorkerOutcome = 'shipped' | 'gate' | 'nothing' | 'unknown' | 'ask_declined' | 'ask_unanswered' | 'ask_withdrawn' | 'ask_failed' | 'ask_unshowable' | 'ask_limit' | 'stopped';
export interface Masked { lines: number; chars: number }
export type ShownRow = readonly [sign: '+' | '-' | ' ', n: number | null, text: string];
export interface ShownFile { path: string; state: 'added' | 'changed' | 'deleted'; rows: readonly ShownRow[]; add?: number; del?: number; hidden?: { lines?: number; bytes?: number }; masked?: Masked }
export interface FormAbout { files: readonly ShownFile[]; masked?: Masked; cut?: boolean }
export interface AskEnded { choice?: string; when?: number; stopped?: boolean }
export type StopState = 'sent' | 'held' | 'missed';
