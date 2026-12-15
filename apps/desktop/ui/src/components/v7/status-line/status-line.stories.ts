/* StatusLine (21.2 row 34; LAB-v7: bot, session, system; working, waiting, reduced motion). The checker's still is reduced
   motion: the shimmer and the breath rest there (9.2); the full-motion pass samples them. */
import { kit } from '@boopis/ui';
import { fill, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';
import { KAI, MOSS } from '../../../lab/stories/kit/_bots';

/* the sweep's tolerance, checked by tests/smoke/sweep.mjs against the old background-position sweep (L-chat-1): the words are plain
   text with a bright copy over them, so the two ways agree on a glyph's core, not on its anti-aliased edge */
const SWEEP = 'the words are always plain text in the rest colour; in motion a bright copy of them crosses in a window. Inside a phrase, on a glyph\'s core, the sweep may differ from the old background-position sweep by 3 of 255 (the band lands on sub-pixel positions where the old tile snapped to whole pixels), and on a glyph\'s edge it stays between the ground and the bright copy (the copy blends over the plain words); at rest and in the reduced-motion still, 0 (tests/smoke/sweep.mjs, L-chat-1)';

export default {
  id: 'kit/status-line', title: 'StatusLine', area: 'components', kind: 'component', covers: ['kit.statusLine'],
  states: {
    typical: stage(['typical', 'variant', 'loading'], ({ root }) => {
      fill(root, kit.statusLine({ kind: 'bot', bot: KAI, phrase: 'Reading the changelog' }));
      fill(root, kit.statusLine({ kind: 'bot', members: [KAI, MOSS], phrase: 'kai and moss are replying' }));
      fill(root, kit.statusLine({ kind: 'session', model: 'claude-sonnet-4.5', phrase: 'Running the tests', count: '3 of 12' }));
      fill(root, kit.statusLine({ kind: 'system', phrase: 'Checking the gate' }));
    }, { width: 560, note: SWEEP }),
    waiting: stage(['variant'], ({ root }) => {
      fill(root, kit.statusLine({ kind: 'bot', bot: KAI, phrase: 'Waiting for your approval', working: false }));
      fill(root, kit.statusLine({ kind: 'session', model: 'gpt-5', phrase: 'Waiting for your approval', working: false }));
    }, { width: 560, note: SWEEP }),
    long: stage(['long'], ({ root }) => { fill(root, kit.statusLine({ kind: 'session', model: 'claude-sonnet-4.5', phrase: 'Reconciling the invoices against the ledger before the quarterly close and the audit' })); }, { width: 360, note: SWEEP })
  }
} satisfies Story;
