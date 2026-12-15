/* Try it (boards O-P04a to O-P04d, feedforward section 13): the pre-typed draft read by the plugin's reader, its marks, a pick and the
   question of keeping it on; the recording, said to be one, where nothing reads it. setup.ts draws the page and holds its state. */
import { kit } from '@boopis/ui';
import type { SetupPageOpts } from '@boopis/ui';
import { esc } from '../../core/dom';
import { logger } from '../../core/log';
import { loadFeedforward, saveFeedforward } from '../../core/settings';
import type { ReadMark, ReadResult } from '../../data/feedforward-types';

const log = logger('first-run');
/** one read of Try it's draft by the plugin's reader (`feedforward.read`, no session) */
export type FirstRead = (draft: string) => Promise<ReadResult>;
/** Try it's pre-typed draft (feedforward section 13, board O-P04a) */
export const TRY_DRAFT = 'refactor the billing helpers and ship it';
/** how long Try it waits for the connection and the first read before the recording stands in (section 13: "fails or times out") */
export const TRY_WAIT_MS = 12000;
/** Try it's read: `reading` while it runs, `live` the reader's marks (`picked` the person's answer), `recorded` the recording stands in
    (`failed`: the read failed or timed out, so the page says so; `none`: no model reads it) */
export type TryRead = { state: 'reading' } | { state: 'live'; marks: readonly ReadMark[]; assumptions: readonly string[]; picked: { id: string; label: string } | null } | { state: 'recorded'; why: 'none' | 'failed' };
const RECORDED = 'Recorded example. Connect a model and boopis reads your own drafts.';
const RECORDED_FAILED = 'boopis could not read just now and shows a recorded example.';
/** the marks of a read that sit on the draft where they say, in order and apart; any other is left out */
export function tryMarks(draft: string, marks: readonly ReadMark[]): ReadMark[] {
  const out: ReadMark[] = [];
  let end = 0;
  for (const m of [...marks].sort((a, b) => a.at - b.at)) {
    if (m.at < end || draft.slice(m.at, m.at + m.text.length) !== m.text) continue;
    out.push(m); end = m.at + m.text.length;
  }
  return out;
}
/** the read's answer for Try it: its marks, or the recording when it read nothing (`no_reader`: no model; anything else: it failed) */
export function tryResult(r: ReadResult | null): TryRead {
  if (!r) return { state: 'recorded', why: 'failed' };
  const marks = tryMarks(TRY_DRAFT, r.marks);
  if (marks.length) return { state: 'live', marks, assumptions: r.assumptions.map((a) => a.text), picked: null };
  return { state: 'recorded', why: r.skipped === 'no_reader' ? 'none' : 'failed' };
}
/** "Keep it on" and "Turn it off" write the setting `readsHere` reads (settings section 12); skipping keeps what is set (on by default) */
export function keepReading(on: boolean): void { saveFeedforward({ ...loadFeedforward(), on }); }

/** the page's marks and menu: the reader's (`live`, or none while `reading`), else the recording with its notice */
function parts(ask0: boolean, r: TryRead | undefined): { comp: string; menu: string; note: string } {
  if (!r || r.state === 'recorded') {
    const comp = kit.html.composer({ kind: 'session', label: 'An example draft', textHTML: 'refactor ' + kit.html.mark({ text: 'the billing helpers', state: 'shown' }) + ' and ' + kit.html.mark({ text: 'ship it', state: ask0 ? 'chosen' : 'open' }), hint: 'Will assume: the helpers in billing/', hintEnd: ask0 ? 'Sent with it: open a pull request' : 'Nothing is sent', attrs: { 'data-fr-try': '', inert: '' } });
    const menu = ask0 ? '' : kit.html.menu({ label: 'I read “ship it” as', entries: [{ heading: 'I read “ship it” as' }, { label: 'Open a pull request', value: 'pr', checked: true }, { label: 'Merge it into main', value: 'merge' }, { label: 'Commit, don’t push', value: 'commit' }, '-', { label: 'Something else…', value: 'else' }], attrs: { 'data-fr-reading': '' } });
    /* the Notice says it is recorded, under the composer, clear of the reading above its mark; a live read that failed says so */
    return { comp, menu, note: ask0 ? '' : kit.html.notice({ icon: 'clock', text: r?.why === 'failed' ? RECORDED_FAILED : RECORDED, attrs: { 'data-fr-recorded': '' } }) };
  }
  /* live: the first mark with options stands open with its question (the session composer's menu); a pick turns it solid */
  const marks = r.state === 'live' ? r.marks : [], picked = r.state === 'live' ? r.picked : null;
  const open = ask0 || picked ? null : marks.find((m) => m.options.length) ?? null;
  let text = '', end = 0;
  for (const m of marks) { text += esc(TRY_DRAFT.slice(end, m.at)) + kit.html.mark({ text: m.text, state: picked?.id === m.id ? 'chosen' : m === open ? 'open' : 'shown', attrs: { 'data-fr-mark': m.id } }); end = m.at + m.text.length; }
  text += esc(TRY_DRAFT.slice(end));
  const assumed = r.state === 'live' ? r.assumptions : [];
  const comp = kit.html.composer({ kind: 'session', label: 'An example draft', textHTML: text, hint: assumed.length ? 'Will assume: ' + assumed.join(', ') : '', hintEnd: picked ? 'Sent with it: ' + picked.label : 'Nothing is sent', attrs: { 'data-fr-try': '', 'data-fr-live': r.state, inert: '' } });
  const title = open ? open.question || open.reading + ' “' + open.text + '”' : '';
  const menu = open ? kit.html.menu({ label: title, entries: [{ heading: title }, ...open.options.map((o) => ({ label: o.label, value: o.value, checked: o.value === open.guess }))], attrs: { 'data-fr-reading': '', 'data-fr-for': open.id } }) : '';
  return { comp, menu, note: '' };
}
/** Try it's page: the example and its reading, then (`ask0`) the question of keeping it on */
export function tryPage(ask0: boolean, r: TryRead | undefined): Omit<SetupPageOpts, 'windowParts' | 'skip'> {
  const { comp, menu, note } = parts(ask0, r);
  return {
    title: ask0 ? 'Keep reading your drafts?' : 'One thing boopis does differently',
    lede: ask0 ? 'Reads with the cheapest model you have. Each read is on the ledger.' : 'I read what you write before you send it, and mark what I’d otherwise ask you later. Open a mark to answer it.',
    scene: true, bodyHTML: '<div class="hx-fr__try">' + menu + '<div class="hx-fr__trycomp">' + comp + note + '</div></div>',
    actions: ask0 ? [{ label: 'Keep it on', primary: true, value: 'keep' }, { label: 'Turn it off', value: 'off' }] : [{ label: 'Skip the example', value: 'skip-try' }]
  };
}
/** a pick in the reading's menu: live, the person's answer to that mark; the recording keeps its own */
export function pickIn(r: TryRead, id: string | undefined, value: string | undefined): TryRead {
  if (r.state !== 'live' || !id) return r;
  const m = r.marks.find((x) => x.id === id), o = m?.options.find((x) => x.value === value);
  return { ...r, picked: m && o ? { id: m.id, label: o.label } : null };
}
/** the reader on the draft, waiting at most `wait` for the connection and the read: `none` where the plugin has no reader */
export async function readTry(reader: () => Promise<FirstRead | null>, wait = TRY_WAIT_MS): Promise<TryRead | 'none'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((res) => { timer = setTimeout(() => res(null), wait); });
  const got = (async (): Promise<ReadResult | 'none'> => { const read = await reader(); return read ? read(TRY_DRAFT) : 'none'; })();
  try {
    const res = await Promise.race([got, late]);
    return res === 'none' ? 'none' : tryResult(res);
  } catch (e) { log.warn('Try it: the draft was not read', e); return tryResult(null); }
  finally { clearTimeout(timer); }
}
