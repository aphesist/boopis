/* Drawer: its view (typed props to markup) and its contract. Its look is drawer.css, its motion behaviour.ts (setDrawer), its stories
   and tests stand beside it (docs/kit/RULES.md). */
import { kitAttrs, partAttrs } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

/* ── Drawer (L-shell-3, MOTION-SPEC 2.1): a panel of one fixed width at an edge of its container that slides in and out by translate
   and never changes width; hidden by visibility when closed, its body built when first opened, its push partners moved in lockstep ── */
export const DRAWER_SIDES = ['end', 'start'] as const;
export interface DrawerOpts {
  /** its accessible name (what the panel holds: "Details") */
  label: string;
  /** what it holds, as kit markup; left out, it is built when first opened (setDrawer's `build`) */
  body?: U<string>;
  /** the edge it stands at: `end` (the default, right) or `start` */
  side?: U<typeof DRAWER_SIDES[number]>;
  /** drawn open at rest */
  open?: U<boolean>;
  attrs?: U<Attrs>;
}
export function drawer(o: DrawerOpts): string {
  return '<aside class="k7-drawer"' + kitAttrs('Drawer', {
    'data-side': o.side ?? 'end', 'data-drawer': o.open ? 'open' : 'closed', inert: o.open ? null : '', 'data-built': o.body ? '' : null, 'aria-label': o.label, ...(o.attrs ?? {})
  }) + '><div class="k7-drawer__body"' + partAttrs('Body') + '>' + (o.body ?? '') + '</div></aside>';
}

/** what Drawer promises: read by the docs (pnpm kit:docs) and checked by contract.test.ts */
export const contract = defineContract<DrawerOpts>({
  name: 'Drawer',
  folder: 'drawer',
  layer: 'surface',
  summary: 'A panel of one fixed width at an edge of its container (the details pane) that slides in and out and never changes width. Closed, it is hidden by visibility; its body can be built when it first opens; the column beside it moves with it, in lockstep, by translate.',
  exports: ['drawer'],
  props: {
    label: 'its accessible name: what the panel holds',
    body: 'what it holds, as kit markup; left out, setDrawer builds it on the first open',
    side: 'end (the default) or start: the edge it slides from',
    open: 'drawn open at rest (no motion)',
    attrs: 'extra attributes on its root: the app\'s handles (an id, a role, data-*, a style with --drawer-w for another fixed width)'
  },
  events: [],
  states: [
    'data-drawer (closed, opening, open, closing: visibility hidden only when closed)', 'data-dip (reduced motion: it fades where it stands)', 'inert from the moment it starts to close (focus inside goes back to its opener)', 'data-side', 'data-built (its body is drawn)',
    'a push partner\'s translate (by a share of the drawer\'s width, half by default, MOTION-SPEC 2.1)'
  ],
  parts: ['Body', 'k7-drawer::after (the run-past: its ground beyond its outer edge, so an overshoot shows no gap)'],
  tokens: ['--bg-pane', '--right-w', '--drawer-run', '--dur-motion', '--ease-motion', '--dur-dip'],
  a11y: 'An aside (complementary) named by `label`. Closed it is hidden by visibility, so neither the keyboard nor a screen reader reaches it; it takes no focus of its own when it opens.',
  boards: []
});
