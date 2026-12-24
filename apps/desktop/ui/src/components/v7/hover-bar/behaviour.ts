import { emit } from '../events';

export function hoverBeside(bar: HTMLElement, bubble: HTMLElement): void {
  const old = bar.parentElement?.classList.contains('k7-hoverrow') ? bar.parentElement : null;
  if (old && old.contains(bubble)) return;
  bar.remove();
  if (old) { const was = old.firstElementChild; if (was) old.replaceWith(was); else old.remove(); }
  const row = document.createElement('div');
  row.className = 'k7-hoverrow';
  bubble.replaceWith(row);
  row.append(bubble, bar);
}
export function wireHoverBar(bar: HTMLElement): void {
  bar.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-act]'); if (b && bar.contains(b)) emit(bar, 'ui:act', { value: b.dataset['act'] ?? '', el: b }); });
  bar.addEventListener('keydown', (e) => {
    const acts = [...bar.querySelectorAll<HTMLElement>('[data-act]')], i = acts.indexOf(e.target as HTMLElement);
    if (i < 0) return;
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? acts[(i + 1) % acts.length] : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? acts[(i + acts.length - 1) % acts.length] : e.key === 'Home' ? acts[0] : e.key === 'End' ? acts[acts.length - 1] : null;
    if (to) { e.preventDefault(); e.stopPropagation(); to.focus(); return; }
    if (e.key === 'Escape') { const turn = bar.closest<HTMLElement>('[tabindex]:not([data-act])'); if (turn) { e.preventDefault(); e.stopPropagation(); turn.focus(); } }
  });
}
export function actionsMenu(bar: HTMLElement): Array<{ label: string; value: string }> {
  return [...bar.querySelectorAll<HTMLElement>('[data-act]:not([aria-haspopup])')].map((b) => ({ label: b.getAttribute('data-tip') || b.getAttribute('aria-label') || '', value: b.dataset['act'] ?? '' }));
}
