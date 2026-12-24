export interface AskMessage {
  kind: 'ask'; id: string; who: string; t: string;
  ask: string;
  state: 'needs' | 'done' | 'skipped' | 'ended';
  resolvedAt?: string;
}
