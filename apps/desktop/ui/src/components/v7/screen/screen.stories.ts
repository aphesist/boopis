/* Screen (owner, 11 Dec 2026): a bot's computer screen in the three places it sits, a card's Block, a details row and the full view, each
   state with its corners nested in what holds it. The picture is an invented desktop (lab/computer-fixtures.ts). */
import { kit } from '@boopis/ui';
import type { ScreenOpts } from '@boopis/ui';
import { line, frames, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';
import { DESKTOP } from '../../../lab/computer-fixtures';

const IRIS = { id: 'iris', name: 'iris', shape: 'flower', color: '#3b82f6' };
const scr = (o: Partial<ScreenOpts>): string => kit.html.screen({ shows: 'live', src: DESKTOP, label: 'iris\'s computer', bot: IRIS, ...o });
/* in a Block, as an AskCard holds it */
const inBlock = (o: Partial<ScreenOpts>): string => kit.html.block({ body: scr(o) }).replace('<div class="k7-block"', '<div class="k7-block" style="width: calc(var(--ctl) * 8)"');
/* in a details row, as the pane's Computer card holds it */
const inRow = (o: Partial<ScreenOpts>, title: string, sub: string): string =>
  '<div style="width: calc(var(--ctl) * 8)">' + kit.html.card({ variant: 'pane', rows: [{ label: title, sub, control: scr({ ...o, fit: 'thumb' }) }] }) + '</div>';
async function held(root: HTMLElement, ...html: string[]): Promise<void> {
  line(root, ...html);
  kit.wire(root);
  await frames(3);
  for (const a of root.getAnimations({ subtree: true })) { a.pause(); a.currentTime = Number(a.effect?.getTiming().duration ?? 0) / 3; }
}
const ALLOW = { allow: { sweep: { reason: 'the loader breathes under reduced motion by design (R10)', el: 'k7-orbit__mark' } } } as const;

export default {
  id: 'kit/screen', title: 'Screen', area: 'components', kind: 'component', covers: ['kit.screen'],
  states: {
    typical: stage(['typical'], async ({ root }) => { await held(root, inBlock({}), inRow({}, 'This computer', 'Awake')); }),
    connecting: stage(['loading'], async ({ root }) => { await held(root, inBlock({ shows: 'connecting' }), inRow({ shows: 'connecting' }, 'This computer', 'Waking')); }, ALLOW),
    asleep: stage(['variant'], async ({ root }) => { await held(root, inBlock({ shows: 'asleep' }), inRow({ shows: 'asleep' }, 'Mac mini', 'Asleep')); }),
    off: stage(['error'], async ({ root }) => { await held(root, inBlock({ shows: 'off', note: 'Can\'t reach it' }), inRow({ shows: 'off' }, 'Mac mini', 'Off or out of reach')); }),
    long: stage(['long'], async ({ root }) => { await held(root, inBlock({ shows: 'off', note: 'Can\'t reach the computer in the office. It has to be on.' }), inRow({}, 'The old laptop in the spare room', 'Awake since this morning')); })
  }
} satisfies Story;
