import { emit } from '../events';
import { reveal } from '../reveal';

export function wireDisclosure(d: HTMLElement): void {
  const btn = d.querySelector<HTMLButtonElement>(':scope > [aria-expanded], :scope > * > [aria-expanded]');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    if (emit(d, 'ui:toggle', { open }, true)) reveal(d, btn, open);
  });
}
