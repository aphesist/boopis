/* The bare orb (`lab.html?orbbare=1`, docs/UI-LAB.md "The bare render"): the vendored orb3 and the app's own reactions (pose, work,
   dots), nothing else: no orb runtime, no worker, no styles. lab:orbs replays every in-app orb's calls on it (tests/lab/orb-replay.mjs) */
import { definePose, defineStates } from '@boopis/ui';

type Statics = Parameters<typeof definePose>[0] & Parameters<typeof defineStates>[0];

export async function startOrbBare(): Promise<void> {
  await import('../../vendor/orb-avatar.min.js');
  const A = customElements.get('orb-avatar') as unknown as Statics;
  definePose(A);
  defineStates(A);
  document.documentElement.dataset['labReady'] = '1';
}
