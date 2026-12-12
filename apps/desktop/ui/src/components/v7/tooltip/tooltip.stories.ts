/* Tooltip (21.2 row 29; LAB-v7: name, name + keys; shown). */
import { kit } from '@boopis/ui';
import { line, stage } from '../../../lab/story';
import { TEAM_SIX } from '../../../lab/kit-fixtures';
import type { Story } from '../../../lab/types';

/* a bot's hover preview: iris's mark, name and last words beside its rail tile, as the app's one tooltip draws them */
const IRIS = TEAM_SIX.find((b) => b.id === 'iris') ?? TEAM_SIX[0];
const LONG = 'The plan table only shows when signed in, so I opened the staging sign-in page on my computer and I am waiting for you to take over before I check the three widths again.';
const preview = (text: string) => stage(['tooltip'], async ({ root, wait, tooltip }) => {
  const b = kit.wire(Object.assign(document.createElement('button'), { className: 'k7-reset k7-tile', type: 'button', innerHTML: kit.html.avatar({ bot: IRIS, size: 28, still: true }) }));
  b.setAttribute('aria-label', 'iris'); b.dataset['tip'] = 'iris'; b.dataset['tipBot'] = 'iris'; b.dataset['tipPos'] = 'right';
  line(root, b);
  tooltip.previewWith(() => (text ? { markHTML: kit.html.avatar({ bot: IRIS, size: 28, still: true }), name: 'iris', text } : null));
  b.focus(); tooltip.show(b); await wait(300);
}, { overlay: { anchor: '.k7-tile', layer: '.k7-tip' } });

export default {
  id: 'kit/tooltip', title: 'Tooltip', area: 'components', kind: 'component', covers: ['kit.tooltip'],
  states: {
    typical: stage(['typical', 'variant'], ({ root }) => { line(root, kit.tooltip({ label: 'Details' }), kit.tooltip({ label: 'Search', keys: 'mod+K' })); }),
    shown: stage(['tooltip'], async ({ root, wait, tooltip }) => {
      const b = kit.iconButton({ icon: 'sidebar-left', label: 'Hide sidebar', keys: 'mod+B' }); line(root, b); b.focus(); tooltip.show(b); await wait(300);
    }, { overlay: { anchor: '[data-kit~="IconButton"]', layer: '.k7-tip' } }),
    'preview: a long last message': preview(LONG),
    'preview: a short one': preview('Done. The migration ran.'),
    'preview: no messages': preview(''),
    long: stage(['long'], ({ root }) => { line(root, kit.tooltip({ label: 'Open the full chat in the Bots tab', keys: 'mod+Enter' })); })
  }
} satisfies Story;
