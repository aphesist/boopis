/* Screen: its view (typed props to markup) and its contract. Its look is screen.css, its stories and tests stand beside it
   (docs/kit/RULES.md). */
import { esc, glyph, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import type { BotLike } from '../../bot-state';
import { defineContract } from '../contract';
import { avatar } from '../avatar/avatar';
import { orbit } from '../orbit/orbit';

/* ── Screen: a bot's computer screen, its corners concentric with what holds it (owner, 11 Dec 2026) ── */
export const SCREEN_SHOWS = ['live', 'connecting', 'asleep', 'off'] as const;
export type ScreenShows = (typeof SCREEN_SHOWS)[number];
export const SCREEN_FITS = ['card', 'thumb', 'view'] as const;
export type ScreenFit = (typeof SCREEN_FITS)[number];
export interface ScreenOpts { shows: ScreenShows; label: string; src?: U<string>; fit?: U<ScreenFit>; bot?: U<BotLike>; note?: U<string>; attrs?: U<Attrs> }

const ORB: Record<ScreenFit, number> = { thumb: 24, card: 40, view: 64 };
export function screen(o: ScreenOpts): string {
  const fit = o.fit ?? 'card';
  const note = o.note && fit !== 'thumb' ? '<span class="k7-screen__note">' + esc(o.note) + '</span>' : '';
  const face = o.shows === 'live' && o.src ? '<img class="k7-screen__img"' + partAttrs('ScreenImage', { src: o.src, alt: '' }) + '>'
    : '<span class="k7-screen__face">' + (
      o.shows === 'connecting' ? orbit(fit === 'thumb' ? {} : { label: 'Connecting' })
        : o.shows === 'asleep' ? avatar({ bot: o.bot, state: 'sleeping', size: ORB[fit], still: true })
          : glyph('computer', 'k7-screen__glyph')) + note + '</span>';
  return '<div class="k7-screen"' + kitAttrs('Screen', { role: 'img', 'aria-label': o.label, 'data-shows': o.shows, 'data-fit': fit, 'data-sq': '', 'data-sq-mode': 'frame', ...(o.attrs ?? {}) }) + '>' + face + '</div>';
}

/** what Screen promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<ScreenOpts>({
  name: 'Screen',
  folder: 'screen',
  layer: 'block',
  summary: 'A bot\'s computer screen at 16 by 10: live, connecting, asleep or off. Its corners nest in a card, a details row or the full view.',
  exports: ['screen'],
  props: {
    shows: 'live (the picture), connecting (the Orbit), asleep (the bot asleep) or off (the computer glyph)',
    label: 'its accessible name ("iris\'s computer")',
    src: 'live: the screen\'s picture',
    fit: 'card (inside a Block, the default), thumb (a details row, 72 wide) or view (the full view)',
    bot: 'asleep: the bot whose orb sleeps there',
    note: 'one short line under the mark ("Can\'t reach it"); not drawn in a thumb',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: ['data-shows', 'data-fit'],
  parts: ['ScreenImage', 'k7-screen__face', 'k7-screen__note'],
  tokens: ['--bg-0', '--fs-s', '--hair', '--hl', '--icon', '--lh-s', '--pad-block', '--pad-btn-card', '--pad-queue', '--r-block', '--r-card', '--r-floor', '--screen-ratio', '--screen-thumb', '--sp-2', '--sp-5', '--text-dim'],
  a11y: 'One image named by `label`; the Orbit inside it says "Connecting" as a status.',
  boards: []
});
