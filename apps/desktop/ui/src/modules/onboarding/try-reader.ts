/* Try it's reader (feedforward section 13): the app's `feedforward.read` on the draft, no session, by the answering model's provider
   (`answeringFor`, as the session composer); only where the provider grants `drafts`, else none and Try it is not shown. */
import type { DataProvider } from '../../data';
import type { ReadResult } from '../../data/feedforward-types';
import { answeringFor } from '../session/reading';
import type { FirstRead } from './try-it';

export function firstReader(p: DataProvider, now: () => number = Date.now): FirstRead | null {
  if (!p.info.later?.has('drafts')) return null;
  return async (draft: string): Promise<ReadResult> => {
    const a = answeringFor(draft, 0);
    if (!a) return { rev: 1, stale: false, marks: [], assumptions: [], level: null, skipped: 'no_reader' };   /* no model: the recording */
    /* the draft as typed, the caret after a space past its last word (the reader leaves out the word the caret is on) */
    return p.feedforward.read({ sessionId: null, draftId: 'first-run-' + String(now()), rev: 1, draft: draft + ' ', cursor: draft.length + 1, prior: [], answering: { provider: a.provider, model: a.model }, governed: p.details.governance.get().governed });
  };
}
