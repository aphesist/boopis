/* SectionHead (21.2 row 18; LAB-v7: plain, with count, with disclosure; collapsed). */
import { kit, labMark } from '@boopis/ui';
import { fill, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

export default {
  id: 'kit/section-head', title: 'SectionHead', area: 'components', kind: 'component', covers: ['kit.sectionHead'],
  states: {
    typical: stage(['typical', 'variant'], ({ root }) => { fill(root, kit.sectionHead({ title: 'Groups' })); fill(root, kit.sectionHead({ title: 'Needs you', count: '2' })); fill(root, kit.sectionHead({ title: 'Settled', count: '14', disclosure: true })); }, { width: 300 }),
    collapsed: stage(['variant'], ({ root }) => { fill(root, kit.sectionHead({ title: 'Archived', count: '2', disclosure: true, collapsed: true })); }, { width: 300 }),
    empty: stage(['empty'], ({ root }) => { fill(root, kit.sectionHead({ title: 'Pinned', value: 'none' })); }, { width: 300 }),
    'a lab: strong, its mark and its info (2c)': stage(['variant'], ({ root }) => { fill(root, kit.sectionHead({ title: 'Anthropic', strong: true, leadHTML: labMark('anthropic', { size: 18 }), info: 'Anthropic lets you sign in to the unmodified Claude Code with your own subscription.' })); fill(root, kit.sectionHead({ title: 'OpenRouter', strong: true, leadHTML: labMark('openrouter', { size: 18 }) })); }, { width: 520 }),
    'the info focused': stage(['focus'], ({ root }) => { fill(root, kit.sectionHead({ title: 'Anthropic', strong: true, leadHTML: labMark('anthropic', { size: 18 }), info: 'Anthropic lets you sign in to the unmodified Claude Code with your own subscription.' })); }, { width: 520, force: [{ sel: '[data-kit-part="SectionInfo"]', state: 'focus' }] }),
    long: stage(['long'], ({ root }) => { fill(root, kit.sectionHead({ title: 'Working on the release and the changelog', count: '128' })); }, { width: 300 })
  }
} satisfies Story;
