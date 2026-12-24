export interface ReadingOption { value: string; label: string; desc: string; mono?: boolean }
export interface ReadMark {
  id: string; at: number; text: string; kind: string; reading: string; question: string;
  options: readonly ReadingOption[]; guess: string; free: boolean; confidence?: number;
}
export interface ReadAssumption { id: string; text: string }
export interface PriorReading { id: string; text: string; kind: string; value?: string; source?: 'user'; dropped?: true }
export interface ReadRequest {
  sessionId: string | null;
  draftId: string; rev: number; draft: string; cursor: number; prior: readonly PriorReading[];
  answering: { provider: string; model: string };
  governed: boolean;
}
export interface ReadResult {
  rev: number; stale: boolean; marks: readonly ReadMark[]; assumptions: readonly ReadAssumption[];
  level: { value: number; why: string } | null; skipped?: string;
  route?: { provider: string; model: string };
}
export interface TravellingReading { id: string; text: string; kind: string; reading: string; value: string; label: string; source: 'user' | 'model' }
export interface FeedforwardCommit { draftId: string; readings: readonly TravellingReading[]; assumptions: readonly ReadAssumption[] }
