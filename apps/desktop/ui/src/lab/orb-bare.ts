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
