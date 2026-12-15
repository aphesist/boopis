/* Try it (boards O-P04a to O-P04d, feedforward section 13): the page around the draft, live on the session composer's reading
   (try-live.ts), or the recording, said to be one, where nothing reads it. setup.ts draws the page and holds its state. */
import { kit } from '@boopis/ui';
import type { SetupPageOpts } from '@boopis/ui';
import { loadFeedforward, saveFeedforward } from '../../core/settings';
import type { ReadRequest, ReadResult } from '../../data/feedforward-types';

/** the app's reader for Try it (`feedforward.read`); `model` false: no model answers the draft, so the recording stands in */
export interface TryReader { read: (req: ReadRequest) => Promise<ReadResult>; model: boolean }
/** Try it's pre-typed draft (feedforward section 13, board O-P04a) */
export const TRY_DRAFT = 'refactor the billing helpers and ship it';
/** how long Try it waits for the connection and the first read before the recording stands in (section 13: "fails or times out") */
export const TRY_WAIT_MS = 12000;
/** Try it's state: `live` the session composer's reading on the draft (try-live.ts); `recorded` the recording stands in (`failed`: the
    read failed, found nothing or timed out, so the page says so; `none`: no model reads it) */
export type TryRead = { state: 'live' } | { state: 'recorded'; why: 'none' | 'failed' };
const RECORDED = 'Recorded example. Connect a model and boopis reads your own drafts.';
const RECORDED_FAILED = 'boopis could not read just now and shows a recorded example.';
/** "Keep it on" and "Turn it off" write the setting `readsHere` reads (settings section 12); skipping keeps what is set (on by default) */
export function keepReading(on: boolean): void { saveFeedforward({ ...loadFeedforward(), on }); }

/** the page's composer, menu and notice: live, a stand-in the live composer replaces; else the recording with its notice. The recording's
    composer takes typing (its marks then go, and the notice stays) */
function parts(ask0: boolean, r: TryRead | undefined): { comp: string; menu: string; note: string } {
  if (r?.state === 'live') return { comp: '<div data-fr-live-slot></div>', menu: '', note: '' };
  const comp = kit.html.composer({ kind: 'session', textOnly: true, label: 'An example draft', textHTML: 'refactor ' + kit.html.mark({ text: 'the billing helpers', state: 'shown' }) + ' and ' + kit.html.mark({ text: 'ship it', state: ask0 ? 'chosen' : 'open' }), hint: 'Will assume: the helpers in billing/', hintEnd: ask0 ? 'Sent with it: open a pull request' : 'Nothing is sent', attrs: { 'data-fr-try': '' } });
  const menu = ask0 ? '' : kit.html.menu({ label: 'I read “ship it” as', entries: [{ heading: 'I read “ship it” as' }, { label: 'Open a pull request', value: 'pr', checked: true }, { label: 'Merge it into main', value: 'merge' }, { label: 'Commit, don’t push', value: 'commit' }, '-', { label: 'Something else…', value: 'else' }], attrs: { 'data-fr-reading': '' } });
  /* the Notice says it is recorded, under the composer, clear of the reading above its mark; a live read that failed says so */
  return { comp, menu, note: ask0 ? '' : kit.html.notice({ icon: 'clock', text: r?.why === 'failed' ? RECORDED_FAILED : RECORDED, attrs: { 'data-fr-recorded': '' } }) };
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
/** the person types over the recording: its marks and its reading go (nothing reads the new text), the notice stays */
export function typedOverRecording(root: HTMLElement): void {
  const t = root.querySelector<HTMLElement>('[data-fr-try] .k7-composer__text');
  if (t?.querySelector('[data-kit~="Mark"]')) kit.composerMarks(t, () => []);
  root.querySelector('[data-fr-reading]')?.remove();
  for (const h of root.querySelectorAll('[data-fr-try] .k7-composer__hint')) if (h.textContent?.startsWith('Will assume')) h.textContent = '';
}
