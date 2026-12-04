/* ScrollFrame: both looks side by side, each edge alone, the composer zone, a sticky header and every ground (owner Q-1, 4 Dec). */
import { kit } from '@boopis/ui';
import type { FrameBlur, FrameGround, FrameLook, ScrollFrameOpts } from '@boopis/ui';
import { frames, line, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';
import { UNBROKEN } from '../../../lab/kit-fixtures';

const LINE = 'The helpers in src/billing now take and return cents, the rounding happens once at the edge, and the property test splits windows five thousand ways.';
const text = (n: number, extra = ''): string => Array.from({ length: n }, (_, i) => '<p style="margin:0 0 10px;overflow-wrap:anywhere">' + (i + 1) + '. ' + LINE + extra + '</p>').join('');
type Where = 'start' | 'middle' | 'end';

/** a frame of a fixed size, scrolled to `where` once its flags are written */
async function framed(root: HTMLElement, o: ScrollFrameOpts & { where?: Where; h?: number; w?: number }): Promise<HTMLElement> {
  const f = kit.scrollFrame({ body: text(14), label: 'Notes', ...o });
  f.style.height = (o.h ?? 260) + 'px'; f.style.width = (o.w ?? 320) + 'px';
  const sc = kit.frameScroller(f);
  if (sc) sc.style.padding = o.foot ? '0 var(--sp-4) ' + o.foot : '0 var(--sp-4)';
  line(root, f);
  await frames(2);
  if (sc && o.where !== 'start') sc.scrollTop = o.where === 'end' ? sc.scrollHeight : Math.round((sc.scrollHeight - sc.clientHeight) / 2);
  await frames(3);
  return f;
}
const looks = (where: Where, extra: ScrollFrameOpts = {}) => async ({ root }: { root: HTMLElement }): Promise<void> => {
  for (const look of ['strip', 'blur'] as FrameLook[]) await framed(root, { look, where, ...extra });
};
const grounds = async ({ root }: { root: HTMLElement }): Promise<void> => {
  for (const ground of ['room', 'pane', 'float', 'dock'] as FrameGround[]) {
    const f = await framed(root, { ground, where: 'middle', w: 220, h: 200 });
    f.style.background = 'var(' + ({ room: '--bg-2', pane: '--bg-pane', float: '--bg-3', dock: '--dock-bg' } as const)[ground] + ')';
  }
};

export default {
  id: 'kit/scroll-frame', title: 'ScrollFrame', area: 'components', kind: 'component', covers: ['kit.scrollFrame'],
  states: {
    typical: stage(['typical', 'scroll', 'owner'], looks('middle'), { width: 720 }),
    'this engine\'s look (auto)': stage(['variant', 'scroll'], async ({ root }) => { await framed(root, { where: 'middle' }); }, { width: 400 }),
    'at the start: only the bottom edge': stage(['variant', 'scroll'], looks('start'), { width: 720 }),
    'at the end: only the top edge': stage(['variant', 'scroll'], looks('end'), { width: 720 }),
    'content that fits: no edge': stage(['empty'], async ({ root }) => { for (const look of ['strip', 'blur'] as FrameLook[]) await framed(root, { look, body: text(2), where: 'start' }); }, { width: 720 }),
    'over a composer zone': stage(['variant', 'scroll'], looks('middle', { foot: 'var(--sp-7)' }), { width: 720 }),
    'under a sticky header': stage(['variant', 'scroll'], async ({ root }) => {
      for (const look of ['strip', 'blur'] as FrameLook[]) {
        await framed(root, { look, where: 'middle', sticky: '.lab-sframe-head', body: '<div class="lab-sframe-head" style="position:sticky;top:0;padding:10px 0;background:var(--bg-2);font-weight:600">Shortcuts</div>' + text(14) });
      }
    }, { width: 720 }),
    'blur A (the default) beside C (held for the owner)': stage(['variant', 'scroll'], async ({ root }) => {
      for (const blur of ['a', 'c'] as FrameBlur[]) await framed(root, { look: 'blur', blur, where: 'middle' });
    }, { width: 720 }),
    'every ground': stage(['variant', 'scroll'], grounds, { width: 960 }),
    long: stage(['long', 'scroll'], async ({ root }) => { await framed(root, { body: text(40, ' ' + UNBROKEN), where: 'middle', w: 420 }); }, { width: 480 })
  }
} satisfies Story;
