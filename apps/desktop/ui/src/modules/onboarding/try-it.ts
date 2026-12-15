/* Try it (boards O-P04a to O-P04d, feedforward section 13): the page around the draft, live on the session composer's reading
   (try-live.ts), or the recording, said to be one, where nothing reads it. setup.ts draws the page and holds its state. */
import { kit } from '@boopis/ui';
import type { SetupPageOpts } from '@boopis/ui';
import { tokenMs } from '../../core/dom';
import { loadFeedforward, saveFeedforward } from '../../core/settings';
import type { ReadRequest, ReadResult } from '../../data/feedforward-types';

/** the app's reader for Try it (`feedforward.read`); `model` false: no model answers the draft, so the recording stands in; `answering`
    the model that would answer it (the read's own context), so the page can ask the reader before the writing starts */
export interface TryReader { read: (req: ReadRequest) => Promise<ReadResult>; model: boolean; answering?: { provider: string; model: string } }
/** Try it's pre-typed draft (feedforward section 13, board O-P04a) */
export const TRY_DRAFT = 'refactor the billing helpers and ship it';
/** how long Try it waits for the connection, and for the first read, before the recording stands in (section 13: "fails or times out") */
export const TRY_WAIT_MS = 12000;
/** Try it's state: `live` the session composer's reading on the draft (try-live.ts); `recorded` the recording stands in (`failed`: the
    read failed, found nothing or timed out, so the page says so; `none`: no model reads it) */
export type TryRead = { state: 'live'; lost?: boolean } | { state: 'recorded'; why: 'none' | 'failed' };
const RECORDED = 'Recorded example. Connect a model and boopis reads your own drafts.';
const RECORDED_FAILED = 'boopis could not read just now and shows a recorded example.';
const LOST = 'boopis could not read just now.';
/** "Keep it on" and "Turn it off" write the setting `readsHere` reads (settings section 12); skipping keeps what is set (on by default) */
export function keepReading(on: boolean): void { saveFeedforward({ ...loadFeedforward(), on }); }

/** the recording: the board example's readings (O-P04), replayed on the draft as it is typed in; not a read of this draft */
export function recordedRead(req: ReadRequest): ReadResult {
  const at = (w: string): number => req.draft.indexOf(w);
  const marks = [
    { id: 'rec-helpers', at: at('the billing helpers'), text: 'the billing helpers', kind: 'scope', reading: 'I read', question: 'I read “the billing helpers” as', options: [{ value: 'billing', label: 'the helpers in billing/', desc: '' }, { value: 'shared', label: 'the shared helpers in lib/', desc: '' }, { value: 'every', label: 'every helper billing calls', desc: '' }], guess: 'billing', free: true },
    { id: 'rec-ship', at: at('ship it'), text: 'ship it', kind: 'missing', reading: 'I read', question: 'I read “ship it” as', options: [{ value: 'pr', label: 'Open a pull request', desc: '' }, { value: 'merge', label: 'Merge it into main', desc: '' }, { value: 'commit', label: 'Commit, don’t push', desc: '' }], guess: 'pr', free: true }
  ].filter((m) => m.at >= 0);
  return { rev: req.rev, stale: false, level: null, assumptions: [], marks };
}
/** the page's composer (try-live.ts puts it in the slot) and its notice: the recording says it is one; a live read that stopped says so */
function parts(ask0: boolean, r: TryRead | undefined): { comp: string; note: string } {
  const note = ask0 ? '' : r?.state === 'recorded' ? (r.why === 'failed' ? RECORDED_FAILED : RECORDED) : r?.lost ? LOST : '';
  return { comp: '<div data-fr-live-slot></div>', note: note ? kit.html.notice({ icon: 'clock', text: note, attrs: { 'data-fr-recorded': '' } }) : '' };
}
/** the page's notice, said in place as the read changes (a read that failed after the writing): it fades in under the composer, and
    nothing else on the page is drawn again */
export function noteInPlace(root: HTMLElement, r: TryRead, reduced: boolean): void {
  const { note } = parts(false, r), was = root.querySelector('[data-fr-recorded]'), box = root.querySelector('.hx-fr__trycomp');
  if (!note) { was?.remove(); return; }
  const stage = document.createElement('div'); stage.innerHTML = note;
  const now = stage.firstElementChild as HTMLElement | null;
  if (!now || !box) return;
  if (was) { was.replaceWith(now); return; }
  box.append(now);
  const ease = getComputedStyle(root).getPropertyValue('--ease-out').trim();
  if (!reduced && typeof now.animate === 'function') now.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenMs('--dur-2', 200), ...(ease ? { easing: ease } : {}) });
}
/** the person answered a reading: the page's way on, the primary "Continue", takes "Skip the example"'s place (the same size and place) */
export function wayOn(root: HTMLElement): void {
  const skip = root.querySelector('.k7-setup__acts [data-setup="skip-try"]');
  const stage = document.createElement('div'); stage.innerHTML = kit.html.button({ label: 'Continue', variant: 'primary', attrs: { 'data-setup': 'continue' } });
  if (skip && stage.firstElementChild) skip.replaceWith(stage.firstElementChild);
}
/** Try it's page: the example and its reading, then (`ask0`) the question of keeping it on, naming the model that read it (`reader`) */
export function tryPage(ask0: boolean, r: TryRead | undefined, reader = ''): Omit<SetupPageOpts, 'windowParts' | 'skip'> {
  const { comp, note } = parts(ask0, r);
  return {
    title: ask0 ? 'Keep reading your drafts?' : 'One thing boopis does differently',
    /* board O-P04c: the model that read it by name, where one did */
    lede: ask0 ? (reader ? 'Reads with ' + reader + ', the cheapest model you have.' + ' ' + 'Each read is on the ledger.' : 'Reads with the cheapest model you have. Each read is on the ledger.') : 'I read what you write before you send it, and mark what I’d otherwise ask you later. Open a mark to answer it.',
    scene: true, bodyHTML: '<div class="hx-fr__try"><div class="hx-fr__trycomp">' + comp + note + '</div></div>',
    actions: ask0 ? [{ label: 'Keep it on', primary: true, value: 'keep' }, { label: 'Turn it off', value: 'off' }] : [{ label: 'Skip the example', value: 'skip-try' }]
  };
}

/** the question of keeping it on, in place (motion board O-M5): the composer and the page stay; the heading, the lede and the actions
    are the question's, each fading in, and the recording's notice goes */
export function askInPlace(root: HTMLElement, o: Omit<SetupPageOpts, 'windowParts'>, reduced: boolean): void {
  const stage = document.createElement('div');
  stage.innerHTML = kit.html.setupPage({ ...o, windowParts: {} });
  kit.wire(stage);
  root.querySelector('.k7-setup')?.removeAttribute('data-enter');   /* the page's entrance has run: the new parts do not wait out its stagger */
  for (const part of ['.k7-setup__title', '.k7-setup__lede', '.k7-setup__acts']) {
    const was = root.querySelector(part), now = stage.querySelector<HTMLElement>(part);
    if (!was || !now) continue;
    was.replaceWith(now);
    const ease = getComputedStyle(root).getPropertyValue('--ease-out').trim();
    if (!reduced && typeof now.animate === 'function') now.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenMs('--dur-2', 200), ...(ease ? { easing: ease } : {}) });
  }
  const logo = root.querySelector('.k7-setup:not(.k7-setup--out) [data-kit-part~="SetupMark"] boopis-logo');   /* the same speaker stays: it wears the new page's state, at rest at the question (O-P04c) */
  if (o.markState) logo?.setAttribute('state', o.markState); else logo?.removeAttribute('state');
  root.querySelector('[data-fr-recorded]')?.remove();
}
