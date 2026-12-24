import { kit } from '@boopis/ui';
import { line, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

export default {
  id: 'kit/notch', title: 'Notch', area: 'dock', kind: 'component', covers: ['kit.notch'],
  states: {
    typical: stage(['typical'], ({ root }) => { line(root, kit.notch({})); }, { width: 560 }),
    long: stage(['long'], ({ root }) => { line(root, kit.notch({ placeholder: 'Ask boopis anything about the session you are in' })); }, { width: 560 })
  }
} satisfies Story;
