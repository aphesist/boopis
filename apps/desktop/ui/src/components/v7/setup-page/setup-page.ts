/* SetupPage: its view (typed props to markup) and its contract. Its look is setup-page.css, its stories and tests stand beside it
   (docs/kit/RULES.md). */
import { avatar } from '../avatar/avatar';
import { button } from '../button/button';
import { iconButton } from '../icon-button/icon-button';
import { progress, progressValue } from '../progress/progress';
import { statusLine } from '../status-line/status-line';
import type { ProgressAmount } from '../progress/progress';
import { attrs, esc, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

/* ── SetupPage (the first run's part (a), boards O-P01 to O-P04 (O-P02 removed, owner test 1), O-X01, O-X03; ob3-screens.js `prePage`): the whole window before the
   app, no sidebar, composer, title pill or dock. The "oo" logomark leads, 44 over the heading (`mark: 'top'`) or at the hero's 96 in
   the scene (`'hero'`); one heading at 196, its lede under it; then what the step shows (a card 520 wide, or a scene); the actions
   at 640, stacked and 288 wide, or a status line in their place; a quiet way out at the foot's start; the window's glyphs ── */
export interface SetupAction { label: string; primary?: U<boolean>; /** what it is called to the app (data-setup) */ value: string; disabled?: U<boolean>; busy?: U<boolean> }
export interface SetupPageOpts {
  title: string; lede?: U<string>;
  /** a figure the lede's words stand on, quieter, on its own line under the lede ("Needs about 402 MB, 120 MB free") */ detail?: U<string>;
  /** where the logomark stands: over the heading, at the hero's size in the scene, or nowhere */ mark?: U<'top' | 'hero' | 'none'>;
  /** the logomark's state (thinking while a sign-in waits, sleeping) */ markState?: U<string>;
  /** what the step shows under the lede, as kit markup (a Card, a Block of OptionRows, a Composer) */ bodyHTML?: U<string>;
  /** the body is a scene of its own height (Try it's composer), not a card under the lede */ scene?: U<boolean>;
  /** the page holds a body of any length (2c, "Add another"): no scroll box of its own, the actions follow it, the page scrolls */ flow?: U<boolean>;
  /** a Notice over the body (offline), as kit markup: it takes its own room, so what is under it stands lower */ noticeHTML?: U<string>;
  /** what went wrong with what the person just did (a key the provider refused): one line of plain red text, centred under the actions, taking no room above them, so nothing the person is looking at moves (QA G4); a live region */ error?: U<string>;
  actions?: U<readonly SetupAction[]>;
  /** in place of the actions: what is happening at the lede's size, its figure beside it ("62%", O-P01b), a Progress bar under it only
      while `progress` is known, or `working` words (a StatusLine's shimmer) where nothing measures; the mark works meanwhile (L-onboard-1) */ status?: U<{ text: string; progress?: U<ProgressAmount>; caption?: U<string>; working?: U<boolean> }>;
  /** the quiet way out at the foot's start ("Skip setup", "Finish later") */ skip?: U<{ label: string; value: string }>;
  /** how the page comes in: `hello` builds up once per launch (the mark arrives and opens its eyes, then the heading, the lede, the
      actions, the way out and the glyphs); `step` is a later step's quieter rise; none draws it at once (a redraw of the same step) */
  enter?: U<'hello' | 'step'>;
  /** the mark arrives from the page before (the app moves the one speaker, O-M6a): it does not fade in, and the parts wait for it */ travel?: U<boolean>;
  /** the window's glyphs (off on a tiling desktop where the host draws none) */ windowControls?: U<boolean>;
  /** the app's handles on the window's glyphs (data-win), for the shell's controller */ windowParts?: U<{ group?: U<Attrs>; min?: U<Attrs>; max?: U<Attrs>; close?: U<Attrs> }>;
  attrs?: U<Attrs>;
}
export function setupPage(o: SetupPageOpts): string {
  const mark = o.mark ?? 'top', w = o.windowParts ?? {};
  /* entering as hello, the eyes are shut until the mark has arrived (behaviour.ts opens them); a wait shows the working (grid) eyes */
  const state = o.markState ?? (o.enter === 'hello' ? 'sleeping' : o.status ? 'compute' : undefined);
  const logo = avatar({ variant: 'logomark', label: 'boopis', ...(state ? { state } : {}) });
  const st = o.status;
  const acts = st
    ? '<div class="k7-setup__status"><div class="k7-setup__line">' + (st.working ? statusLine({ kind: 'system', phrase: st.text, attrs: { id: 'k7-setup-working' } }) : '<span class="k7-setup__working" id="k7-setup-working" role="status">' + esc(st.text) + '</span>') +
      (st.caption ? '<span class="k7-setup__figure" aria-hidden="true">' + esc(st.caption) + '</span>' : '') + '</div>' +
      (progressValue(st.progress) !== null ? progress({ labelledBy: 'k7-setup-working', value: st.progress ?? null }) : '') + '</div>'
    : (o.actions ?? []).map((a) => button({ label: a.label, variant: a.primary ? 'primary' : 'secondary', disabled: a.disabled, busy: a.busy, attrs: { 'data-setup': a.value } })).join('');
  return '<section class="k7-setup"' + kitAttrs('SetupPage', { 'aria-labelledby': 'k7-setup-title', 'data-mark': mark, 'data-scene': o.scene ? '' : null, 'data-flow': o.flow && !o.scene ? '' : null, 'data-enter': o.enter ?? null, 'data-travel': o.travel ? '' : null, 'data-working': st ? '' : null, ...(o.attrs ?? {}) }) + '>' +
    (mark === 'top' ? '<div class="k7-setup__mark"' + partAttrs('SetupMark') + '>' + logo + '</div>' : '') +
    '<h1 class="k7-setup__title" id="k7-setup-title">' + esc(o.title) + '</h1>' +
    (o.lede ? '<p class="k7-setup__lede">' + esc(o.lede) + '</p>' : '') + (o.detail ? '<p class="k7-setup__detail">' + esc(o.detail) + '</p>' : '') +
    (o.noticeHTML ? '<div class="k7-setup__notice">' + o.noticeHTML + '</div>' : '') +
    (mark === 'hero' ? '<div class="k7-setup__scene" data-hero><div class="k7-setup__hero"' + partAttrs('SetupMark') + '>' + logo + '</div></div>' : '') +
    (o.bodyHTML ? '<div class="k7-setup__body' + (o.scene || o.flow ? '' : ' ui-scroll') + '"' + partAttrs('SetupBody') + '>' + o.bodyHTML + '</div>' : '') +
    '<div class="k7-setup__acts"' + partAttrs('SetupActions') + '>' + acts + '</div>' +
    (o.error ? '<p class="k7-setup__alert" role="alert">' + esc(o.error) + '</p>' : '') +
    (o.skip ? '<div class="k7-setup__skip">' + button({ label: o.skip.label, variant: 'ghost', attrs: { 'data-setup': o.skip.value } }) + '</div>' : '') +
    (o.windowControls === false ? '' : '<div class="k7-setup__wc" role="group" aria-label="Window"' + attrs(w.group ?? {}) + '>' +
      iconButton({ icon: 'minimize', label: 'Minimize', variant: 'ghost', attrs: w.min }) + iconButton({ icon: 'maximize', label: 'Maximize', variant: 'ghost', attrs: w.max }) +
      iconButton({ icon: 'close', label: 'Close window', variant: 'ghost', attrs: w.close }) + '</div>') +
    '</section>';
}

/** what SetupPage promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<SetupPageOpts>({
  name: 'SetupPage',
  folder: 'setup-page',
  layer: 'surface',
  summary: 'The first run\'s whole-window page before the app: the logomark, one heading and its lede, what the step shows, the actions stacked at 640 (or a status line), a quiet way out, the window\'s glyphs.',
  exports: ['setupPage'],
  props: {
    title: 'the heading',
    lede: 'one or two lines under it',
    detail: 'a figure the lede stands on, quieter, on its own line under it (the room a step needs)',
    mark: 'top (44 over the heading, the default), hero (96 in the scene) or none',
    markState: 'the logomark\'s state (thinking, sleeping)',
    bodyHTML: 'what the step shows, as kit markup',
    scene: 'the body is a scene with its own height (Try it), not a card',
    flow: 'the page holds a body of any length: no scroll box of its own, the actions follow it, the page scrolls',
    noticeHTML: 'a Notice over the body, as kit markup',
    error: 'what went wrong with what the person just did: one line of plain red text, centred under the actions, taking no room above them',
    actions: 'the buttons, stacked: each a label, primary or not, its value (data-setup), disabled, or busy (the Button\'s spinner, kept pressable-looking and focused)',
    status: 'in place of the actions: what is happening, at the lede\'s size, its `caption` beside it ("62%"), and a Progress bar under it only while `progress` (0..1 or { read, total }) is known; `working`, its words are a system StatusLine (the shimmer) where nothing measures; the mark bobs in its working (grid) eyes',
    skip: 'the quiet way out at the foot\'s start: its label and value',
    enter: 'how it comes in: hello (the build-up, once per launch), step (a later step\'s quieter rise), or at once',
    travel: 'the mark arrives from the page before, moved by the app: it does not fade in, and the other parts rise as it lands',
    windowControls: 'the window\'s glyphs (false on a tiling desktop)',
    windowParts: 'the app\'s handles on the window\'s glyphs (data-win)',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: ['data-mark', 'data-scene', 'data-flow', 'data-enter', 'data-travel', 'data-working', 'aria-busy'],
  parts: ['SetupMark', 'SetupBody', 'SetupActions'],
  tokens: [
    '--bg-2', '--chrome-y', '--ctl', '--dur-1', '--dur-2', '--dur-3', '--dur-breathe', '--dur-dip', '--dur-travel', '--ease-io', '--ease-out', '--ease-sharp', '--spring', '--fs-3xl', '--fs-l', '--fs-m', '--fs-s', '--gap-hair', '--lh-3xl', '--lh-l', '--lh-s', '--setup-acts-w',
    '--setup-acts-y', '--setup-card-w', '--setup-gap', '--setup-head-y', '--setup-hero-h', '--setup-hero-logo', '--setup-hero-w',
    '--setup-lede-w', '--setup-mark-y', '--setup-scene-h', '--setup-scene-w', '--red-text', '--setup-skip-x', '--setup-skip-y', '--sp-1', '--sp-2',
    '--sp-3', '--sp-4', '--sp-5', '--sp-6', '--stagger', '--text', '--text-dim', '--text-strong', '--wc-h', '--wc-w'
  ],
  a11y: 'A region named by its heading; the actions are Buttons in reading order, the status words a live region and its bar a Progress (moved in place, never announced twice); the mark follows the pointer and turns happy by the actions; the window\'s glyphs a group named Window. Its entrance is a plain short fade under reduced motion.',
  boards: ['O-P01', 'O-P01b', 'O-P03', 'O-P03b', 'O-P03c', 'O-P03d', 'O-P03e', 'O-P04d', 'O-P04c', 'O-X01', 'O-X03']
});
