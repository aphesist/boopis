import { el, frag } from '../../core/dom';
import { kit } from '@boopis/ui';

export const OUTSIDE_LABEL = 'made outside boopis';
export const OUTSIDE_WORDS = 'Made outside boopis, such as on the command line.';
export const OUTSIDE_SHORT = 'outside';

export const outsideDescription = (id: string): HTMLElement => el('span', { class: 'ui-sr', id, 'aria-hidden': 'true', text: OUTSIDE_WORDS });

export const outsideRowMark = (): string => kit.html.badge({ text: OUTSIDE_SHORT, attrs: { 'data-outside': '', 'data-tip': OUTSIDE_WORDS, 'data-tip-pos': 'right' } });

export function outsideRoomMark(describedBy: string): HTMLElement {
  const n = frag(kit.html.badge({ text: OUTSIDE_LABEL, attrs: { 'data-outside': '', 'data-tip': OUTSIDE_WORDS, tabindex: '0', 'aria-describedby': describedBy } }));
  return n;
}
