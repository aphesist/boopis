/* HoverBar: its behaviour, moved as it was from wire.ts; wire.ts wires it on every HoverBar once (docs/kit/RULES.md). State lives in ARIA and data attributes. */
import { emit } from '../events';

/** stand a HoverBar beside `bubble`, on its middle: the two share a row (the boards' `.row` of a bubble and its `.hoverbar`). A bar that
    stood beside another bubble leaves that one as it was (a turn's later bubble takes the bar) */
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
/** HoverBar: a press on one of its actions says which (`ui:act` {value, el}: `el` is the button, what a menu opens against) */
export function wireHoverBar(bar: HTMLElement): void {
  bar.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('[data-act]'); if (b && bar.contains(b)) emit(bar, 'ui:act', { value: b.dataset['act'] ?? '', el: b }); });
  /* one roving group: the arrows move between its actions, Home and End jump; Esc gives the focus back to the turn */
  bar.addEventListener('keydown', (e) => {
    const acts = [...bar.querySelectorAll<HTMLElement>('[data-act]')], i = acts.indexOf(e.target as HTMLElement);
    if (i < 0) return;
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? acts[(i + 1) % acts.length] : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? acts[(i + acts.length - 1) % acts.length] : e.key === 'Home' ? acts[0] : e.key === 'End' ? acts[acts.length - 1] : null;
    if (to) { e.preventDefault(); e.stopPropagation(); to.focus(); return; }
    if (e.key === 'Escape') { const turn = bar.closest<HTMLElement>('[tabindex]:not([data-act])'); if (turn) { e.preventDefault(); e.stopPropagation(); turn.focus(); } }
  });
}
/** a turn's direct actions as the kit Menu's entries (its context menu, shift+F10 and the menu key): the ones its HoverBar shows that
    open no menu of their own, by value, named by their tips; the caller adds what its More holds */
export function actionsMenu(bar: HTMLElement): Array<{ label: string; value: string }> {
  return [...bar.querySelectorAll<HTMLElement>('[data-act]:not([aria-haspopup])')].map((b) => ({ label: b.getAttribute('data-tip') || b.getAttribute('aria-label') || '', value: b.dataset['act'] ?? '' }));
}
