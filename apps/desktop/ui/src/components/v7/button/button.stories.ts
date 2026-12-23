/* Button (DESIGN-SYSTEM.md v7 21.2 row 21; LAB-v7: secondary, primary, ghost, tint, danger, split; 36, 32, 28; hover,
   pressed, focus, disabled, hold-to at 50%). */
import { kit } from '@boopis/ui';
import { forced, line, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

const LABEL: Record<string, string> = { secondary: 'Not now', primary: 'Allow', ghost: 'Cancel', tint: 'Edit', danger: 'Delete', split: 'Commit' };
const typical = stage(['typical', 'variant', 'size'], ({ root }) => {
  /* the buttons of one group are drawn in Actions: equal columns of one height (RULES.md section 8) */
  for (const size of kit.variants.button.size) line(root, kit.actions({ buttonsHTML: kit.variants.button.variant.map((variant) => kit.html.button({ label: LABEL[variant] ?? variant, variant, size, menuLabel: 'Commit options' })).join('') }));
  /* each size is its own line: the buttons of one group share a size (RULES.md section 8) */
  line(root, kit.button({ label: 'New session', icon: 'plus', variant: 'tint', size: 32 })); line(root, kit.button({ label: 'Copy', icon: 'copy', size: 28 }));
});

export default {
  id: 'kit/button', title: 'Button', area: 'components', kind: 'component', covers: ['kit.button', 'kit.actions'],
  states: {
    typical,
    ...forced(typical, '[data-kit~="Button"], .k7-btn'),
    'busy (owner test 1, 18)': stage(['variant'], ({ root }) => {
      for (const size of [36, 32, 28] as const) line(root, kit.actions({ buttonsHTML: (['primary', 'secondary', 'ghost', 'tint', 'danger'] as const).map((variant) => kit.html.button({ label: 'Create', variant, size, busy: true })).join('') }));
      line(root, kit.button({ label: 'Continue', variant: 'primary', busy: true, icon: 'check' }));
    }),
    disabled: stage(['disabled', 'variant'], ({ root }) => { line(root, kit.actions({ buttonsHTML: (['secondary', 'primary', 'ghost', 'tint', 'danger'] as const).map((variant) => kit.html.button({ label: LABEL[variant] ?? variant, variant, disabled: true })).join('') })); }),
    'hold to allow at 50%': stage(['variant', 'active'], ({ root }) => {
      const a = kit.button({ label: 'Hold to allow once', variant: 'primary', size: 28, hold: true }); a.style.setProperty('--hold', '.5');
      const b = kit.button({ label: 'Hold to delete', variant: 'secondary', hold: true }); b.style.setProperty('--hold', '.5');
      line(root, a); line(root, b);
    }),
    long: stage(['long'], ({ root }) => { line(root, kit.button({ label: 'Allow all this turn, then ask again', variant: 'primary' })); line(root, kit.button({ label: 'Open the changelog in the Bots tab', size: 28 })); })
  }
} satisfies Story;
