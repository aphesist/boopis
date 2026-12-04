/* Drawer (L-shell-3, MOTION-SPEC 2.1): the details pane as a fixed-width drawer beside a conversation column that it pushes by half its
   width. Open, closed, from the start edge, long; the toggle plays the push for the stability check. */
import { kit } from '@boopis/ui';
import type { DrawerOpts } from '@boopis/ui';
import { fill, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';
import { UNBROKEN } from '../../../lab/kit-fixtures';

const LINES = ['Ship the billing fix before Friday', 'The property test splits windows five thousand ways now', 'Rounding happens once, at the edge'];
const pane = (n: number, extra = ''): string => kit.html.sectionHead({ title: 'Activity' }) +
  Array.from({ length: n }, (_, i) => '<p style="margin:0 var(--sp-4) var(--sp-2);color:var(--text-dim);overflow-wrap:anywhere">' + (LINES[i % LINES.length] ?? '') + extra + '</p>').join('');

/** a 720 by 300 window: a centred column of bubbles and the drawer at its end, then moved to `open` */
async function windowed(root: HTMLElement, o: Partial<DrawerOpts> & { open?: boolean; body?: string } = {}): Promise<HTMLElement> {
  const win = document.createElement('div');
  win.style.cssText = 'position:relative;overflow:hidden;width:720px;height:300px;background:var(--bg-2)';
  const col = document.createElement('div');
  col.style.cssText = 'width:360px;margin:0 auto;padding-top:var(--sp-4);display:flex;flex-direction:column;gap:var(--sp-2)';
  col.innerHTML = kit.html.bubble({ kind: 'user', text: 'Can you fix the rounding?' }) + kit.html.bubble({ kind: 'bot', text: 'Done. It rounds once, at the edge, and the tests pass.' });
  const d = kit.drawer({ label: 'Details', side: o.side, body: o.body ?? pane(3) });
  const toggle = kit.button({ label: 'Details', variant: 'secondary', attrs: { 'data-lab-drawer': '', style: 'position:absolute;left:var(--sp-3);top:var(--sp-3)' } });
  toggle.addEventListener('click', () => { void kit.setDrawer(d, d.dataset['drawer'] !== 'open' && d.dataset['drawer'] !== 'opening'); });
  win.append(col, d, toggle);
  fill(root, win);
  if (o.open) await kit.setDrawer(d, true, { push: [col] }); else void kit.setDrawer(d, false, { push: [col] });
  return d;
}
const PUSH = [{ name: 'open and close the details', steps: [{ do: 'click', sel: '[data-lab-drawer]' }, { do: 'wait', ms: 700 }, { do: 'click', sel: '[data-lab-drawer]' }], sample: 900 }] as const;

export default {
  id: 'kit/drawer', title: 'Drawer', area: 'components', kind: 'component', covers: ['kit.drawer'],
  states: {
    typical: stage(['typical', 'open'], async ({ root }) => { await windowed(root, { open: true }); }, { width: 760, interact: PUSH, note: 'open: the column moved left by half the drawer\'s width' }),
    closed: stage(['empty'], async ({ root }) => { await windowed(root); }, { width: 760, interact: PUSH, note: 'closed: outside the edge, hidden by visibility' }),
    'from the start edge': stage(['variant'], async ({ root }) => { await windowed(root, { open: true, side: 'start' }); }, { width: 760 }),
    'built when first opened': stage(['variant'], async ({ root }) => {
      const d = await windowed(root, { body: '' });
      await kit.setDrawer(d, true, { build: () => pane(2) });
    }, { width: 760 }),
    long: stage(['long'], async ({ root }) => { await windowed(root, { open: true, body: pane(12, ' ' + UNBROKEN) }); }, { width: 760 })
  }
} satisfies Story;
