export const sizesItself = (): boolean => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

export function fitField(t: HTMLTextAreaElement): void {
  if (sizesItself() || !t.isConnected) return;
  t.style.height = 'auto';
  const h = t.scrollHeight;
  t.style.height = h + 'px';
}

export function wireFieldGrow(t: HTMLTextAreaElement): void {
  if (sizesItself()) return;
  t.setAttribute('data-grow', '');
  t.addEventListener('input', () => { fitField(t); });
  requestAnimationFrame(() => { fitField(t); });
}
