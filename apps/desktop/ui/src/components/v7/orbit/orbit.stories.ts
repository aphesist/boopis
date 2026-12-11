/* Orbit (MOTION-SPEC 4.5): the loader while a bot's computer connects. A loop cannot rest in a still, so each state is held a third of a
   turn in; under reduced motion (the lab's stills) the dots breathe in place. */
import { kit } from '@boopis/ui';
import { line, frames, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

async function held(root: HTMLElement, ...html: string[]): Promise<void> {
  line(root, ...html);
  await frames(3);
  for (const a of root.getAnimations({ subtree: true })) { a.pause(); a.currentTime = Number(a.effect?.getTiming().duration ?? 0) / 3; }
}
/* the reduced-motion breath is a loop by design (R10: calm, never frozen) */
const ALLOW = { allow: { sweep: { reason: 'the loader breathes under reduced motion by design (R10)', el: 'k7-orbit__mark' } } } as const;

export default {
  id: 'kit/orbit', title: 'Orbit', area: 'components', kind: 'component', covers: ['kit.orbit'],
  states: {
    typical: stage(['typical', 'loading'], async ({ root }) => { await held(root, kit.html.orbit({ label: 'Connecting' })); }, ALLOW),
    bare: stage(['variant', 'loading'], async ({ root }) => { await held(root, kit.html.orbit()); }, ALLOW),
    long: stage(['long', 'loading'], async ({ root }) => { await held(root, kit.html.orbit({ label: 'Connecting to the computer in the office' })); }, ALLOW)
  }
} satisfies Story;
