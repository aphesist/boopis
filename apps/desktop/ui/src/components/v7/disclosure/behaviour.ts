import { emit } from '../events';
import { reveal } from '../reveal';
import type { Shift } from '../reveal';

export function wireDisclosure(d: HTMLElement): void {
  const btn = d.querySelector<HTMLButtonElement>(':scope > [aria-expanded], :scope > * > [aria-expanded]');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    let shift: Shift | undefined;
    if (!emit(d, 'ui:toggle', { open, by: (s) => { shift = s; } }, true)) return;
    reveal(d, btn, open, shift);
  });
}
