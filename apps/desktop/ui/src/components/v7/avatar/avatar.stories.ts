import { kit } from '@boopis/ui';
import { line, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

import { BOOPIS, HEX, IRIS, KAI, MOSS, NINA, NIMBUS, LONG_BOT } from '../../../lab/stories/kit/_bots';

export default {
  id: 'kit/avatar', title: 'Avatar', area: 'components', kind: 'component', covers: ['kit.avatar'],
  states: {
    typical: stage(['typical', 'variant', 'size'], ({ root }) => {
      line(root, ...kit.variants.avatar.size.map((size) => kit.avatar({ bot: KAI, size })));
      line(root, kit.avatar({ variant: 'brand', model: 'claude-sonnet-4.5', label: 'Claude' }), kit.avatar({ variant: 'brand', model: 'gpt-5', label: 'ChatGPT' }), kit.avatar({ variant: 'brand', model: 'gemini-2.5-pro', label: 'Gemini' }));
      line(root, kit.avatar({ variant: 'stack', members: [KAI, NINA, MOSS], size: 24 }), kit.avatar({ variant: 'stack', members: [KAI, NINA, MOSS, IRIS, HEX], size: 16 }));
    }, { width: 720 }),
    logomark: stage(['variant'], ({ root }) => { line(root, kit.avatar({ variant: 'logomark' }), kit.avatar({ variant: 'logomark', state: 'sleeping', label: 'boopis, asleep' })); }),
    states: stage(['variant'], ({ root }) => {
      line(root, kit.avatar({ bot: { ...NINA, state: 'idle' }, size: 40 }), kit.avatar({ bot: { ...KAI, state: 'working' }, size: 40 }), kit.avatar({ bot: { ...NINA, state: 'needs', attention: 'approval' }, size: 40, flag: true }), kit.avatar({ bot: { ...NIMBUS, state: 'sleeping' }, size: 40 }), kit.avatar({ bot: BOOPIS, size: 40, ink: true }));
    }),
    'rest and states': stage(['variant'], ({ root }) => {
      line(root, ...[KAI, NINA, MOSS, IRIS, HEX, NIMBUS].map((b) => kit.avatar({ bot: b, size: 40, rest: true })));
      line(root, ...(['working', 'compute', 'thinking', 'speaking', 'listening', 'needs', 'done', 'error', 'sleeping'] as const).map((st) => kit.avatar({ bot: { ...KAI, state: st }, size: 64, rest: true })));
    }, { width: 760 }),
    long: stage(['long'], ({ root }) => { line(root, kit.avatar({ bot: LONG_BOT, size: 36 }), kit.avatar({ variant: 'stack', members: [KAI, NINA, MOSS, IRIS, HEX, NIMBUS], size: 24 })); })
  }
} satisfies Story;
