/* The bare orb (`lab.html?orbbare=1`, docs/UI-LAB.md "The bare render"): orb3 and the app's reactions (from their modules, so the
   @boopis/ui entry stays as it is; kit.guard.test.ts), nothing else. lab:orbs replays on it what the page asked of each orb */
import { definePose } from '../components/orb-pose';
import { defineStates } from '../components/orb-states';

type Statics = Parameters<typeof definePose>[0] & Parameters<typeof defineStates>[0];

export async function startOrbBare(): Promise<void> {
  await import('../../vendor/orb-avatar.min.js');
  const A = customElements.get('orb-avatar') as unknown as Statics;
  definePose(A);
  defineStates(A);
  document.documentElement.dataset['labReady'] = '1';
}
