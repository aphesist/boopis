/* Progress (L-code-18): a download or a wait as a thin Iris bar. A value fills it from the start edge; with none a segment runs along
   it, and the whole track breathes under reduced motion (which the lab's stills use). */
import { kit } from '@boopis/ui';
import type { ProgressOpts } from '@boopis/ui';
import { fill, frames, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

const LABEL = 'Downloading the model';
const bar = (o: Pick<ProgressOpts, 'value' | 'caption'> & { label?: string }): string => kit.html.progress({ ...o, label: o.label ?? LABEL });
const W = { width: 320 } as const;
/* a looping run cannot rest in a still: it is held at its mid point, so every render draws the same frame */
async function held(root: HTMLElement, ...html: string[]): Promise<void> {
  for (const h of html) fill(root, h);
  kit.wire(root);
  await frames(3);
  for (const a of root.getAnimations({ subtree: true })) { a.pause(); a.currentTime = Number(a.effect?.getTiming().duration ?? 0) / 2; }
}
/* the reduced-motion breath is a loop by design (R10: calm, never frozen) */
const BREATH = { ...W, allow: { sweep: { reason: 'an unknown wait breathes under reduced motion by design (R10)', el: 'k7-progress__run' } } } as const;

export default {
  id: 'kit/progress', title: 'Progress', area: 'components', kind: 'component', covers: ['kit.progress'],
  states: {
    typical: stage(['typical'], ({ root }) => { fill(root, bar({ value: { read: 62, total: 100 }, caption: '62%' })); kit.wire(root); }, W),
    start: stage(['empty'], ({ root }) => { fill(root, bar({ value: 0, caption: '0%' })); kit.wire(root); }, W),
    'almost done': stage(['variant'], ({ root }) => { fill(root, bar({ value: 0.97, caption: '97%' })); kit.wire(root); }, W),
    complete: stage(['success'], ({ root }) => { fill(root, bar({ value: 1, caption: '100%' })); kit.wire(root); }, W),
    indeterminate: stage(['loading'], async ({ root }) => { await held(root, bar({ value: null })); }, BREATH),
    'long label': stage(['long'], ({ root }) => {
      fill(root, bar({ label: 'Downloading the local speech model for dictation', value: 0.38, caption: 'Downloading the local speech model for dictation, 1.2 of 3.1 GB' }));
      kit.wire(root);
    }, { width: 240 }),
    /* reduced motion: an unknown wait breathes in place, and a value set from code steps to it */
    'reduced motion': stage(['variant'], async ({ root }) => {
      await held(root, bar({ value: null }), bar({ value: 0.2 }));
      const second = root.querySelectorAll<HTMLElement>('.k7-progress')[1];
      if (second) kit.setProgress(second, { read: 45, total: 100 }, '45%');
    }, BREATH)
  }
} satisfies Story;
