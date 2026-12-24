import { cls, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

export const FRAME_GROUNDS = ['room', 'pane', 'float', 'dock', 'side', 'well'] as const;
export type FrameGround = (typeof FRAME_GROUNDS)[number];
export const FRAME_LOOKS = ['auto', 'strip', 'blur'] as const;
export type FrameLook = (typeof FRAME_LOOKS)[number];

export interface ScrollFrameOpts {
  body?: U<string>;
  ground?: U<FrameGround>;
  foot?: U<string>;
  sticky?: U<string>;
  stickyInset?: U<string>;
  look?: U<FrameLook>;
  stable?: U<boolean>;
  inset?: U<'end' | 'both'>;
  label?: U<string>;
  bare?: U<boolean>;
  class?: U<string>;
  frameAttrs?: U<Attrs>;
  attrs?: U<Attrs>;
}

const edge = (side: 'top' | 'bottom'): string =>
  '<div class="k7-sframe__edge"' + partAttrs('Edge', { 'data-edge': side }) + '>' +
  '<i class="k7-sframe__band"></i><i class="k7-sframe__band"></i><i class="k7-sframe__band"></i><i class="k7-sframe__tint"></i></div>';

export function scrollFrame(o: ScrollFrameOpts = {}): string {
  const { class: more, ...own } = o.attrs ?? {};
  const scroller = cls('k7-sframe__scroller ui-scroll', o.bare && 'ui-scroll--bare', o.stable && 'ui-scroll--stable', o.inset && 'ui-scroll--inset-' + o.inset, more);
  return '<div class="' + cls('k7-sframe', o.class) + '"' + kitAttrs('ScrollFrame', {
    'data-frame-ground': o.ground ?? 'room', 'data-look': o.look && o.look !== 'auto' ? o.look : null, 'data-bare': o.bare ? '' : null, ...(o.frameAttrs ?? {}),
    'data-foot': o.foot ? '' : null, 'data-sticky': o.sticky ?? null, style: o.sticky && o.stickyInset ? '--sframe-inset:' + o.stickyInset : null
  }) + '>' +
    '<div class="' + scroller + '"' + partAttrs('Scroller', { tabindex: o.label ? '0' : null, role: o.label ? 'region' : null, 'aria-label': o.label, ...own }) + '>' + (o.body ?? '') + '</div>' +
    '<div class="k7-sframe__edges"' + partAttrs('Edges', { 'aria-hidden': 'true', style: o.foot ? '--sframe-foot:' + o.foot : null }) + '>' + edge('top') + edge('bottom') + '<div class="k7-sframe__foot"></div></div>' +
    '</div>';
}
export const frameScroller = (frame: Element): HTMLElement | null => frame.querySelector<HTMLElement>(':scope > .k7-sframe__scroller');

export const contract = defineContract<ScrollFrameOpts>({
  name: 'ScrollFrame',
  folder: 'scroll-frame',
  layer: 'surface',
  summary: 'A scroller with overlay edges: where content lies beyond an edge, a 28 px strip of the ground (or, where the engine draws a blur, three masked blur bands of 1, 2 and 4 px) covers it. Top mirrors bottom; nothing is masked on the scroller.',
  exports: ['scrollFrame'],
  props: {
    body: 'the scroller\'s content (trusted markup)',
    ground: 'the surface under the edges, so the strip matches it: room, pane, float, dock, side or well',
    bare: 'the scroller shows no bar: its edges run the full width',
    frameAttrs: 'extra attributes on the frame: for a surface that is the frame itself (the dock\'s panel)',
    foot: 'a CSS length kept clear at the foot (the composer zone): the bottom edge sits above it, on solid ground',
    sticky: 'a selector of a sticky header inside the scroller, found again when the scroller\'s children change: the top edge sits under it',
    stickyInset: 'a CSS length above the sticky header where it sticks (the scroller\'s top padding, as the dock panel\'s): added to the top edge\'s offset',
    look: 'auto (what the engine draws), or strip or blur forced',
    stable: 'the scroller keeps its gutter while its content changes length',
    inset: 'the scroller ends at a curved corner: end or both',
    label: 'the scroller\'s accessible name, which also gives it a tab stop',
    class: 'extra classes on the frame: its place in the caller\'s layout',
    attrs: 'extra attributes on the scroller: the app\'s handles; class adds to its classes'
  },
  events: [],
  states: ['data-more-top', 'data-more-bottom', 'data-look', 'data-frame-ground', 'data-bare', 'data-foot', 'data-sticky', ':root[data-edge-look]'],
  parts: ['Scroller', 'Edges (no z-index: a positioned descendant of the scroller with z-index 1 or more paints above the edges)', 'Edge', 'k7-sframe__band', 'k7-sframe__tint', 'k7-sframe__foot'],
  tokens: ['--focus-w', '--bg-0', '--bg-1', '--bg-2', '--bg-pane', '--bg-3', '--dock-bg', '--scroll-size', '--scroll-edge', '--scroll-edge-blur', '--scroll-edge-tint'],
  a11y: 'The edges are aria-hidden and take no pointer; the scroller is a plain scroll area, and a scroller of text alone gets a name and a tab stop (label).',
  boards: ['14-settings', '15-store', '11-botchat', 'S20-running']
});
