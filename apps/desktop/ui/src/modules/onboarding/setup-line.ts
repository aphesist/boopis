/* O-B05's download (L-onboard-1): the boopis bot at work over a real bar, drawn once and moved in place; its size only where the host told
   it (never "0.0 of 0.0 GB"). The name's exchange and the team's, while the computer is set up. */
import { kit } from '@boopis/ui';
import { BOOPIS } from './chat-state';

type Setup = { label: string; done: number; total: number };
const gb = (p: { done: number; total: number }): string => (p.done / 1e9).toFixed(1) + ' of ' + (p.total / 1e9).toFixed(1) + ' GB';
export const setupLine = (p: Setup): string => '<div class="hx-ob__setup" data-ob-setup' + (p.total > 0 ? ' data-sized' : '') + '>' +
  kit.html.statusLine({ kind: 'bot', bot: BOOPIS, phrase: p.label || 'Setting up the computer', working: true }) + kit.html.progress({ label: p.label || 'Setting up the computer', value: { read: p.done, total: p.total }, ...(p.total > 0 ? { caption: gb(p) } : {}) }) + '</div>';
/** move the drawn bar; false when there is none to move (the exchange is drawn again) */
export function followSetup(root: ParentNode, p: Setup | null): boolean {
  const bars = [...root.querySelectorAll<HTMLElement>('[data-ob-setup] .k7-progress')];
  if (!p || !bars.length || bars.some((bar) => bar.parentElement?.hasAttribute('data-sized') !== p.total > 0)) return false;
  for (const bar of bars) kit.setProgress(bar, { read: p.done, total: p.total }, p.total > 0 ? gb(p) : undefined);
  return true;
}
