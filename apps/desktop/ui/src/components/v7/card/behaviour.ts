import { emit } from '../events';

export function wireCheckRow(r: HTMLElement): void {
  const toggle = (): void => {
    const on = r.getAttribute('aria-checked') !== 'true';
    if (!emit(r, 'ui:change', { value: on }, true)) return;
    r.setAttribute('aria-checked', String(on));
  };
  r.addEventListener('click', toggle);
}
export function wireRowAction(r: HTMLElement): void {
  r.addEventListener('keydown', (e) => { if (e.target === r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.click(); } });
}
