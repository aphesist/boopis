import { kit } from '@boopis/ui';
import type { MotionFacts } from '@boopis/ui';
import { logger } from '../core/log';
import { commands } from './bindings';
import { inTauri } from './bridge';

const log = logger('motion');

function asPage(q: URLSearchParams): MotionFacts {
  const paint = q.get('paint'), asked = q.get('motion');
  return { paint: paint === 'cpu' || paint === 'unknown' ? paint : 'gpu', asked: asked === 'full' || asked === 'dip' || asked === 'none' ? asked : null };
}
export async function learnMotion(): Promise<void> {
  if (!inTauri()) { kit.setMotionFacts(asPage(new URLSearchParams(location.search))); return; }
  kit.setMotionFacts({ paint: 'unknown', asked: null });
  try { kit.setMotionFacts(await commands.motionFacts()); } catch (e) { log.warn('the host did not say how the window is painted', e); }
}
