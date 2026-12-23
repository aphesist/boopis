export type WorkerOutcome = 'shipped' | 'gate' | 'nothing' | 'unknown' | 'ask_declined' | 'ask_unanswered' | 'ask_withdrawn' | 'ask_failed';
export interface FormAbout { more: number; add?: number; del?: number; cut: boolean }
