import { kit } from '@boopis/ui';
import { asV7 } from '../../../modules/session/s0';

export function sessionThread(...parts: readonly (HTMLElement | null | undefined)[]): HTMLElement {
  const t = document.createElement('div');
  t.className = 'k7-thread';
  t.dataset['kind'] = 'session';
  for (const p of parts) if (p) t.append(p);
  return asV7(t);
}
export const reply = (text: string, model: string): HTMLElement => kit.bubble({ kind: 'agent', text, brand: model });
export const asked = (text: string): HTMLElement => kit.bubble({ kind: 'user', text });
