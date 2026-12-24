import { attrs, esc } from '../../core/dom';
import type { Attrs } from '../../core/dom';
import { icon } from '../icons';

export { attrs, esc };
export type { Attrs };
export type U<T> = T | undefined;

export const kitAttrs = (name: string, more?: Attrs | null): string => attrs({ 'data-kit': name, ...(more ?? {}) });
export const partAttrs = (name: string, more?: Attrs | null): string => attrs({ 'data-kit-part': name, ...(more ?? {}) });
export const glyph = (name: string | undefined, cls?: string): string => (name ? icon(name, { size: 'm', class: cls ? 'k7-ic ' + cls : 'k7-ic' }) : '');
export const cls = (...a: unknown[]): string => a.filter(Boolean).join(' ');
export function shimmer(html: string, klass: string, more: Attrs = {}, tag: 'span' | 'b' = 'span'): string {
  return '<' + tag + ' class="' + cls(klass, 'k7-shimmer') + '"' + attrs({ 'data-live': '', ...more }) + '>' + html +
    '<span class="k7-shimmer__glint" aria-hidden="true" data-text="' + html + '"></span></' + tag + '>';
}
export const textOr = (text: U<string>, htmlStr?: U<string>): string => htmlStr ?? esc(text ?? '');
export function idFrom(prefix: string, text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return prefix + '-' + (h >>> 0).toString(36);
}
export const blockAttrs = (name: string, more: Attrs): string => kitAttrs(name, { 'data-block': '', 'data-sq': '', 'data-sq-mode': 'frame', ...more });
