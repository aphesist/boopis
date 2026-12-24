import { frag, reduced } from '../../../core/dom';
import { inHiddenPane } from '../../../core/panes';
import { layer } from '../../layer';
import { esc } from '../util';

export function wireMark(mk: HTMLElement): void {
  if (!mk.hasAttribute('data-mark-new')) return;
  if (reduced() || inHiddenPane(mk)) { mk.removeAttribute('data-mark-new'); return; }
  mk.addEventListener('animationend', () => mk.removeAttribute('data-mark-new'), { once: true });
}
export function wireInfo(b: HTMLElement): void {
  let t = 0;
  const open = (): void => {
    const text = b.getAttribute('data-explain');
    if (!text || b.getAttribute('aria-expanded') === 'true') return;
    const pop = frag('<div class="k7-pop" role="dialog" data-kit="Menu" data-variant="popover" data-sq data-sq-mode="surface"' + (b.textContent ? ' aria-label="' + esc(b.textContent.trim()) + '"' : '') + '>' + esc(text) + '</div>');
    b.setAttribute('data-mark', 'open');
    layer.open(b, pop, { place: 'below', align: 'start', onClose: () => b.removeAttribute('data-mark') });
  };
  b.addEventListener('pointerenter', () => { clearTimeout(t); t = window.setTimeout(open, 300); });
  b.addEventListener('pointerleave', () => clearTimeout(t));
  b.addEventListener('click', open);
}
export function markReveal(container: HTMLElement, mode: 'hover' | 'always'): void { container.setAttribute('data-mark-reveal', mode); }
