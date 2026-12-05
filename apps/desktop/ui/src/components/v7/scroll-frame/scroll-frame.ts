/* ScrollFrame: its view (typed props to markup) and its contract. Its look is scroll-frame.css, its behaviour behaviour.ts, the
   blur-or-strip check look.ts (docs/kit/RULES.md). */
import { cls, kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

/* One way for a scroller to fade its cut edges (owner Q-1, 4 Dec; PLAN R5): overlay edges in the scroller's grid cell, shown
   while content lies beyond, never a mask on the scroller. The look is a strip, or a soft blur where it draws (look.ts). */

/** the ground an edge fades into: the surface the scroller sits on */
export const FRAME_GROUNDS = ['room', 'pane', 'float', 'dock', 'side', 'well'] as const;
export type FrameGround = (typeof FRAME_GROUNDS)[number];
export const FRAME_LOOKS = ['auto', 'strip', 'blur'] as const;
export type FrameLook = (typeof FRAME_LOOKS)[number];

export interface ScrollFrameOpts {
  /** the scroller's content (trusted markup) */
  body?: U<string>;
  /** the surface under the edges: room (a chat's ground), pane (Settings, the Store, a panel), float (a menu, the palette), dock, side (the sidebar and the rail), well */
  ground?: U<FrameGround>;
  /** a CSS length kept clear at the foot (a composer zone): the bottom edge sits above it, and it stays solid ground. Set on the edges, so a length that animates restyles them and never the scroller's content */
  foot?: U<string>;
  /** a selector, inside the scroller, of a sticky header: the top edge sits under it */
  sticky?: U<string>;
  /** a CSS length between the scroller's top and where the sticky header sticks (the scroller's own top padding) */
  stickyInset?: U<string>;
  /** auto (the default) takes what the engine draws; strip or blur force one (the lab's stories) */
  look?: U<FrameLook>;
  /** the scroller keeps its gutter while its content changes length (`.ui-scroll--stable`) */
  stable?: U<boolean>;
  /** the scroller ends at a curved corner: its track stops short of the curve (`.ui-scroll--inset-*`) */
  inset?: U<'end' | 'both'>;
  /** a scroller that holds only text needs a tab stop and a name so the keyboard can scroll it */
  label?: U<string>;
  /** the scroller shows no bar (a rail), so its edges run the full width */
  bare?: U<boolean>;
  /** extra classes on the frame (its place in the caller's layout) */
  class?: U<string>;
  /** attributes on the frame itself: a surface that is the frame (the dock's panel) keeps its own handles here */
  frameAttrs?: U<Attrs>;
  /** attributes on the scroller: the app's handles (an id, data-*); `class` adds to its classes */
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
/** the scroller of a frame (where a screen puts its content and reads its position) */
export const frameScroller = (frame: Element): HTMLElement | null => frame.querySelector<HTMLElement>(':scope > .k7-sframe__scroller');

/** what ScrollFrame promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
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
