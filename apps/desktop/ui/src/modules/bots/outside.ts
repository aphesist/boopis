/* The "made outside boopis" mark (owner decision, 19 November 2026). Every Hermes profile except the default one is a bot, and
   the ones boopis did not make carry this small mark: the plugin read the profile's folder and found no `boopis/bot.json`
   (`Bot.madeOutside`). It sits in the roster row and in the bot's room header. A chip's capsule, mono 11 in the quiet ink, never
   a stamp (nothing is owed), never colour. It goes once any boopis setting is saved for the bot (the store exists then).
   The sentence is its tooltip and its accessible description; the visible words stay short and the row's name carries them. */
import { el, frag } from '../../core/dom';
import { kit } from '@boopis/ui';

export const OUTSIDE_LABEL = 'made outside boopis';
export const OUTSIDE_WORDS = 'Made outside boopis, such as on the command line.';
/** what a roster row shows, and so what its accessible name holds (between the role and the state); the sentence below is its description */
export const OUTSIDE_SHORT = 'outside';

/** a visually hidden copy of the sentence for `aria-describedby`; one per surface, ids differ */
/** hidden from the reading order, so a screen reader reaches it only through `aria-describedby`, where a bot is marked (QA D22: it read
    "Made outside boopis" in the roster for bots made in the app) */
export const outsideDescription = (id: string): HTMLElement => el('span', { class: 'ui-sr', id, 'aria-hidden': 'true', text: OUTSIDE_WORDS });

/** in a roster row (markup for the row's end slot; the row is a button, so the mark is not a control: the row's description carries the sentence) */
export const outsideRowMark = (): string => kit.html.badge({ text: OUTSIDE_SHORT, attrs: { 'data-outside': '', 'data-tip': OUTSIDE_WORDS, 'data-tip-pos': 'right' } });

/** in the room's header: reachable by keyboard, so the tooltip shows on focus and a screen reader reads the sentence after the words */
export function outsideRoomMark(describedBy: string): HTMLElement {
  /* the kit's Badge, with the sentence as its tooltip and its description */
  const n = frag(kit.html.badge({ text: OUTSIDE_LABEL, attrs: { 'data-outside': '', 'data-tip': OUTSIDE_WORDS, tabindex: '0', 'aria-describedby': describedBy } }));
  return n;
}
