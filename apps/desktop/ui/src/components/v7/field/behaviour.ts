/* Field: its behaviour (docs/kit/RULES.md). A multi-line Field grows with its text (owner test 1, 8): from its starting rows to
   --field-lines-max lines, then it scrolls. Where the engine has `field-sizing: content` (field.css) the engine does it and this does
   nothing; elsewhere (an older WebKitGTK or WKWebView) the textarea's height follows its scrollHeight on input, read then written in
   one go, and once when it is wired (a value it starts with). A caller that sets the value from code calls `fitField`. */

/** the engine sizes a textarea to its content by itself */
export const sizesItself = (): boolean => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

/** fit a multi-line Field's textarea to its text now (its CSS min and max height still bound it) */
export function fitField(t: HTMLTextAreaElement): void {
  if (sizesItself() || !t.isConnected) return;
  t.style.height = 'auto';
  const h = t.scrollHeight;   /* read after the one write: the content's own height */
  t.style.height = h + 'px';
}

/** wire a multi-line Field's textarea: it grows on input where the engine does not size it */
export function wireFieldGrow(t: HTMLTextAreaElement): void {
  if (sizesItself()) return;
  t.setAttribute('data-grow', '');
  t.addEventListener('input', () => { fitField(t); });
  requestAnimationFrame(() => { fitField(t); });
}
