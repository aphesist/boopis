/* The v7 kit's shared string helpers. Every component's root carries `data-kit="<Name>"` (DESIGN-SYSTEM.md v7 21.2's name),
   a part `data-kit-part="<Name>"`: the lab's v7 checks find components by these (tests/lab/v7.mjs ROLES), never by class. */
import { attrs, esc } from '../../core/dom';
import type { Attrs } from '../../core/dom';
import { icon } from '../icons';

export { attrs, esc };
export type { Attrs };
export type U<T> = T | undefined;

/** the root attributes of a kit component */
export const kitAttrs = (name: string, more?: Attrs | null): string => attrs({ 'data-kit': name, ...(more ?? {}) });
/** a part of a component (a Segmented item, a dock's row) */
export const partAttrs = (name: string, more?: Attrs | null): string => attrs({ 'data-kit-part': name, ...(more ?? {}) });
/** a glyph from the kit's icon set at the kit's 16 px */
export const glyph = (name: string | undefined, cls?: string): string => (name ? icon(name, { size: 'm', class: cls ? 'k7-ic ' + cls : 'k7-ic' }) : '');
/** classes, dropping the empty ones */
export const cls = (...a: unknown[]): string => a.filter(Boolean).join(' ');
/** words that shimmer (`html` escaped already): plain text in the sweep's rest colour, and the glint, a bright copy of them in a moving
    window (aria-hidden, the copy read from data-text by status-line.css), so an engine that cannot draw it leaves the words as they are */
export function shimmer(html: string, klass: string, more: Attrs = {}, tag: 'span' | 'b' = 'span'): string {
  return '<' + tag + ' class="' + cls(klass, 'k7-shimmer') + '"' + attrs({ 'data-live': '', ...more }) + '>' + html +
    '<span class="k7-shimmer__glint" aria-hidden="true" data-text="' + html + '"></span></' + tag + '>';
}
/** text or trusted HTML */
export const textOr = (text: U<string>, htmlStr?: U<string>): string => htmlStr ?? esc(text ?? '');
/** an id for a part a control names (aria-controls), the same on every render of the same content (the lab draws a state twice) */
export function idFrom(prefix: string, text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return prefix + '-' + (h >>> 0).toString(36);
}
/** the root attributes of a component that is a Block (an AskCard, a ToolRow, a FilesCard): its frame drawn by squircle.ts */
export const blockAttrs = (name: string, more: Attrs): string => kitAttrs(name, { 'data-block': '', 'data-sq': '', 'data-sq-mode': 'frame', ...more });
