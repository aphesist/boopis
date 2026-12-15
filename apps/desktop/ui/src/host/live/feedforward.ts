/* Feedforward, live (docs/specs/feedforward.md, ADR-0064): the draft's reader is the plugin's `feedforward.read`, and the readings
   that travel are armed with `feedforward.commit` just before the message is submitted. The read fails quiet (section 8): a refused
   call, a malformed answer or a skip is an answer with no marks, never a line in the thread. The commit is never waited on for longer
   than it takes, and its failure never stops the send: the message goes without its readings, and the log says why. */
import { logger } from '../../core/log';
import type { FeedforwardSource } from '../../data/provider';
import type { FeedforwardCommit, ReadAssumption, ReadMark, ReadResult, ReadingOption } from '../../data/types';

const log = logger('feedforward');
type Raw = (method: string, params: Record<string, unknown>) => Promise<unknown>;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** the plugin's answer as the composer reads it; anything malformed is left out (and a malformed whole is no marks) */
export function readResultFrom(raw: unknown, rev: number): ReadResult {
  const r = obj(raw);
  if (!r) return { rev, stale: false, marks: [], assumptions: [], level: null, skipped: 'failed' };
  const marks: ReadMark[] = [];
  for (const x of list(r['marks'])) {
    const m = obj(x);
    if (!m || typeof m['at'] !== 'number' || !str(m['id']) || !str(m['text'])) continue;
    const options: ReadingOption[] = list(m['options']).map(obj).filter((o): o is Record<string, unknown> => !!o && !!str(o['value'])).map((o) => ({ value: str(o['value']), label: str(o['label']) || str(o['value']), desc: str(o['desc']) }));
    marks.push({ id: str(m['id']), at: m['at'], text: str(m['text']), kind: str(m['kind']), reading: str(m['reading']) || 'Read as', question: str(m['question']), options, guess: str(m['guess']), free: m['free'] === true, ...(typeof m['confidence'] === 'number' ? { confidence: m['confidence'] } : {}) });
  }
  const assumptions: ReadAssumption[] = list(r['assumptions']).map(obj).filter((a): a is Record<string, unknown> => !!a && !!str(a['id']) && !!str(a['text'])).map((a) => ({ id: str(a['id']), text: str(a['text']) }));
  const lv = obj(r['level']);
  const level = lv && typeof lv['value'] === 'number' ? { value: lv['value'], why: str(lv['why']) } : null;
  return { rev: typeof r['rev'] === 'number' ? r['rev'] : rev, stale: r['stale'] === true, marks, assumptions, level, ...(str(r['skipped']) ? { skipped: str(r['skipped']) } : {}) };
}

/** the reader: `plugin.boopis.feedforward.read`, with the engine's id of the session when it has one */
export function liveFeedforward(raw: Raw, gwOf: (uiId: string) => string | null): FeedforwardSource {
  return {
    async read(req) {
      const params: Record<string, unknown> = {
        draft_id: req.draftId, rev: req.rev, draft: req.draft, cursor: req.cursor, prior: req.prior,
        context: { answering: req.answering, governed: req.governed }
      };
      const gw = req.sessionId ? gwOf(req.sessionId) : null;
      if (gw) params['session_id'] = gw;
      try { return readResultFrom(await raw('plugin.boopis.feedforward.read', params), req.rev); }
      catch (e) { log.debug('the draft was not read', e); return { rev: req.rev, stale: false, marks: [], assumptions: [], level: null, skipped: 'failed' }; }
    }
  };
}

/** arm the readings for the session's next turn (`feedforward.commit`): true when the plugin armed them. `text` is the message as it is
    submitted (with its references), so the plugin finds it in the turn's user message */
export async function commitReadings(raw: Raw, gw: string, text: string, c: FeedforwardCommit): Promise<boolean> {
  try {
    const res = obj(await raw('plugin.boopis.feedforward.commit', {
      session_id: gw, draft_id: c.draftId, text,
      readings: c.readings.map((x) => ({ id: x.id, text: x.text, kind: x.kind, reading: x.reading, value: x.value, label: x.label, source: x.source })),
      assumptions: c.assumptions.map((a) => ({ id: a.id, text: a.text }))
    }));
    return res?.['armed'] === true;
  } catch (e) {
    log.warn('the readings were not armed; the message goes without them', e);
    return false;
  }
}
