/* The draft's reader, feedforward (docs/specs/feedforward.md, ADR-0064): what the composer asks, what the reader answers,
   and what travels with the message. The live provider asks the plugin; the mock's catalogue answers the same request. */
/** one way to read a marked word: `value` is what travels, `label` what the menu and the row say */
export interface ReadingOption { value: string; label: string; desc: string; mono?: boolean }
/** a word the reader marked: `at` in UTF-16 units of the text read, its kind (`ambiguous`, `missing`, `scope`), what the reading
    decides ("Read as", "When done"), the question, the options best first, the guess (an option's value, or typed when `free`) */
export interface ReadMark {
  id: string; at: number; text: string; kind: string; reading: string; question: string;
  options: readonly ReadingOption[]; guess: string; free: boolean; confidence?: number;
}
/** something the reader would assume that has no word to sit on: it goes to the row only */
export interface ReadAssumption { id: string; text: string }
/** a reading the person already decided or dropped, sent back so the reader keeps its id and never asks again */
export interface PriorReading { id: string; text: string; kind: string; value?: string; source?: 'user'; dropped?: true }
export interface ReadRequest {
  /** the session the draft is typed in (the provider names it to the engine), none before its first message */ sessionId: string | null;
  draftId: string; rev: number; draft: string; cursor: number; prior: readonly PriorReading[];
  /** the model that will answer this message: its provider is the reader's (never another) */ answering: { provider: string; model: string };
  governed: boolean;
}
/** `skipped` says why nothing was read (no reader, a failure, a timeout, busy, too long, the budget, a secret): the composer shows nothing for it */
export interface ReadResult {
  rev: number; stale: boolean; marks: readonly ReadMark[]; assumptions: readonly ReadAssumption[];
  level: { value: number; why: string } | null; skipped?: string;
  /** the model that read it (`route`), when one did */ route?: { provider: string; model: string };
}
/** a reading that travels with the message: the person's pick (`user`) or the guess they left (`model`) */
export interface TravellingReading { id: string; text: string; kind: string; reading: string; value: string; label: string; source: 'user' | 'model' }
/** what the composer hands the send: the draft's readings, which the provider commits to the session before it submits */
export interface FeedforwardCommit { draftId: string; readings: readonly TravellingReading[]; assumptions: readonly ReadAssumption[] }
