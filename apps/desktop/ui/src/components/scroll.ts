import { attrs, cx, esc } from '../core/dom';
import type { Attrs } from '../core/dom';

type U<T> = T | undefined;

export const SCROLL_AXES = ['y', 'x', 'both'] as const;
export type ScrollAxis = (typeof SCROLL_AXES)[number];
export interface ScrollOpts {
  axis?: U<ScrollAxis>;
  bare?: U<boolean>;
  inset?: U<'end' | 'both'>;
  ground?: U<boolean>;
}
export interface ScrollHtmlOpts extends ScrollOpts {
  body?: U<string>; class?: U<string>; tag?: U<string>;
  label?: U<string>; attrs?: U<Attrs>;
}
export const scrollVariants = { axis: SCROLL_AXES, bare: [false, true], inset: [undefined, 'end', 'both'] } as const;

export const scrollClass = (o: ScrollOpts = {}): string => cx('ui-scroll', o.axis && o.axis !== 'y' && 'ui-scroll--' + o.axis, o.bare && 'ui-scroll--bare', o.inset && 'ui-scroll--inset-' + o.inset, o.ground && 'ui-scroll--ground');

export function scroll(o: ScrollHtmlOpts = {}): string {
  const tag = o.tag ?? 'div';
  return '<' + tag + ' class="' + cx(scrollClass(o), o.class) + '"' +
    attrs({ tabindex: o.label ? '0' : null, role: o.label ? 'region' : null, 'aria-label': o.label, ...o.attrs }) + '>' + (o.body ?? '') + '</' + esc(tag) + '>';
}
