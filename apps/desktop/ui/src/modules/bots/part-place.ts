import { BOOPIS_ID } from '../../data';
import type { ThreadMessage } from '../../data';
import { botsPartAfter } from '../onboarding/bots';
import { reading } from './history';
import { thread } from './model';

let above = 0;
export const pagesAbove = (): number => above;
const drawn = (m: ThreadMessage): boolean => m.kind !== 'text' || m.who === 'you' || !!m.text.trim();
export function movePart(id: string, now: readonly ThreadMessage[]): void {
  if (id !== BOOPIS_ID) return;
  const was = thread(id), n = now.length - was.length;
  if (n < 0 || was.some((m, i) => now[n + i]?.id !== m.id)) { above = 0; return; }
  const read = now.slice(0, n).filter(drawn).length;
  if (reading(id)) botsPartAfter(read); else if (was.length) above += read;
}
