import { logger } from '../../core/log';
import type { FeedforwardSource } from '../../data/provider';
import type { LaterFeature } from '../../data/types';
import type { FeedforwardCommit, ReadAssumption, ReadMark, ReadResult, ReadingOption } from '../../data/feedforward-types';
import type { ModelChoice } from '../../data/types';
import { rosterOf, sendRoster } from './dispatch';

const log = logger('feedforward');
type Raw = (method: string, params: Record<string, unknown>) => Promise<unknown>;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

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
  const route = obj(r['route']), via = route && str(route['provider']) && str(route['model']) ? { route: { provider: str(route['provider']), model: str(route['model']) } } : {};
  return { rev: typeof r['rev'] === 'number' ? r['rev'] : rev, stale: r['stale'] === true, marks, assumptions, level, ...(str(r['skipped']) ? { skipped: str(r['skipped']) } : {}), ...via };
}

export function liveFeedforward(raw: Raw, gwOf: (uiId: string) => string | null, models: () => readonly Pick<ModelChoice, 'provider' | 'model'>[] = () => []): FeedforwardSource {
  let told = '';
  const said = new Set<string>();
  const tell = async (): Promise<void> => {
    const now = models(), key = JSON.stringify(rosterOf(now));
    if (key === told || key === '[]') return;
    told = key;
    await sendRoster({ requestRaw: raw } as Parameters<typeof sendRoster>[0], now);
  };
  return {
    async read(req) {
      await tell();
      const params: Record<string, unknown> = {
        draft_id: req.draftId, rev: req.rev, draft: req.draft, cursor: req.cursor, prior: req.prior,
        context: { answering: req.answering, governed: req.governed }
      };
      const gw = req.sessionId ? gwOf(req.sessionId) : null;
      if (gw) params['session_id'] = gw;
      try {
        const res = readResultFrom(await raw('plugin.boopis.feedforward.read', params), req.rev), on = req.answering ? req.answering.provider + '/' + req.answering.model : 'no model';
        if (res.skipped && !said.has(res.skipped + on)) { said.add(res.skipped + on); log.info('the draft was not read: ' + res.skipped + ' (' + on + ')'); }
        return res;
      }
      catch (e) { log.debug('the draft was not read', e); return { rev: req.rev, stale: false, marks: [], assumptions: [], level: null, skipped: 'failed' }; }
    }
  };
}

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

export async function enableDrafts(plugin: (method: string, params: Record<string, unknown>) => Promise<unknown>, later: Set<LaterFeature>, waitMs = 5000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<null>((res) => { timer = setTimeout(() => res(null), waitMs); });
    const d = obj(await Promise.race([plugin('describe', {}), late]));
    if (!list(d?.['capabilities']).includes('feedforward.read')) return false;
    later.add('drafts');
    return true;
  } catch (e) { log.debug('the plugin\'s describe was not read: no drafts', e); return false; }
  finally { clearTimeout(timer); }
}
