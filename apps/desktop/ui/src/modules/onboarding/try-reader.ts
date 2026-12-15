/* Try it's reader (feedforward section 13): the app's `feedforward.read`, only where the provider grants `drafts` (else none, and Try it
   is not shown); `model` says whether a model answers the draft (`answeringFor`, the session composer's rule), else the recording. */
import { logger } from '../../core/log';
import type { DataProvider } from '../../data';
import { answeringFor } from '../session/reading';
import type { TryReader } from './try-it';
import { TRY_DRAFT } from './try-it';

export async function firstReader(p: DataProvider): Promise<TryReader | null> {
  await p.info.known;   /* `drafts` is granted when the plugin's describe answers (bounded there), never before the app is ready */
  if (!p.info.later?.has('drafts')) return null;
  const who = answeringFor(TRY_DRAFT, 0);
  if (!who) logger('feedforward').info('no model answers the draft of Try it (the recording stands in)');
  return { read: (req) => p.feedforward.read(req), model: !!who, ...(who ? { answering: { provider: who.provider, model: who.model } } : {}) };
}
