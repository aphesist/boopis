/* SetupPage (the first run's setup pages, boards O-P01 to O-P04): the whole window before the app, in each of its arrangements. */
import { kit } from '@boopis/ui';
import { stage } from '../../../lab/story';
import type { State, Story } from '../../../lab/types';
import type { SetupPageOpts } from './setup-page';

/** the page covers the window, as it does in the app */
const page = (tags: State['tags'], o: SetupPageOpts, extra: Omit<State, 'tags' | 'render'> = {}): State => stage(tags, ({ root }) => {
  const box = document.createElement('div'); box.className = 'lab-window'; box.style.cssText = 'position:fixed;inset:0;z-index:1';
  box.append(kit.setupPage(o)); root.append(box);
}, { ground: 'frame', scope: '.lab-window', ...extra });
const HELLO: SetupPageOpts = { title: 'Hi, I’m boopis', lede: 'A minute of setup here, then sessions, then your bots. I’ll walk you through it.', mark: 'hero', actions: [{ label: 'Let’s start', primary: true, value: 'start' }], skip: { label: 'Skip setup', value: 'skip' } };
const CARD = kit.html.card({ variant: 'settings', rows: [{ label: 'Claude', subHTML: 'Signed in on this computer' }, { label: 'ChatGPT', subHTML: 'Signed in on this computer' }] });

export default {
  id: 'kit/setup-page', title: 'SetupPage', area: 'components', kind: 'component', covers: ['kit.setupPage'],
  states: {
    typical: page(['typical'], HELLO, { note: 'board O-P01: the hero logomark, one heading at 196, the actions at 640, Skip setup' }),
    'a card, two actions, no way out': page(['variant'], { title: 'A model to think with', lede: 'I found these on this computer, so you only need to confirm.', bodyHTML: CARD, actions: [{ label: 'Use Claude', primary: true, value: 'use' }, { label: 'Back', value: 'back' }] }),
    'a status in place of the actions': page(['loading'], { ...HELLO, actions: [], status: { text: 'Unpacking boopis’s engine', progress: .62, caption: '62%' } }, { note: 'board O-P01b: the words at the lede\'s size, the figure beside them, the bar under them while it moves' }),
    'a status with nothing to measure': page(['loading'], { ...HELLO, actions: [], status: { text: 'Getting boopis ready' } }, { note: 'the host reports no figure: the words alone, no bar running or standing full' }),
    'a notice over the card': page(['error'], { title: 'A model to think with', lede: 'I found these on this computer, so you only need to confirm.', noticeHTML: kit.html.notice({ icon: 'clock', title: 'No internet right now.', text: ' Your answers are saved.', actions: [{ label: 'Try again', ghost: true, value: 'retry' }] }), bodyHTML: CARD, actions: [{ label: 'Use Claude', primary: true, value: 'use' }, { label: 'Add another', value: 'more' }], skip: { label: 'Skip setup', value: 'skip' } }, { note: 'board O-P03e' }),
    'a step stopped for room': page(['error'], { title: 'Getting boopis ready', lede: 'Free some disk space, then try again.', detail: 'Needs about 402 MB, 120 MB free', mark: 'top', markState: 'sleeping', actions: [{ label: 'Try again', primary: true, value: 'retry' }], skip: { label: 'Skip setup', value: 'skip' } }, { note: 'hx.setup.disk_full: the catalog sentence, the room as the page\'s quiet figure under it' }),
    'an error under the actions': page(['error'], { title: 'A model to think with', lede: 'I found these on this computer, so you only need to confirm.', error: 'The provider did not accept that key.', bodyHTML: CARD, actions: [{ label: 'Use Claude', primary: true, value: 'use' }, { label: 'Add another', value: 'more' }], skip: { label: 'Skip setup', value: 'skip' } }, { note: 'QA G4: the card and the buttons stand where they stand without it' }),
    'a flow page, a refused key, a disabled primary': page(['error'], { title: 'A model to think with', flow: true, lede: 'Use a plan you already pay for, or a key.', bodyHTML: CARD, actions: [{ label: 'Use Gemini', primary: true, value: 'use', disabled: true }, { label: 'Use the free models', value: 'free' }], error: 'The provider did not accept that key.', skip: { label: 'Skip setup', value: 'skip' } }, { note: 'owner test 2: the model step at 960 x 640, the actions side by side as equal columns, the error plain red text; button.rule reads it in that window' }),
    'checking a key': page(['loading'], { title: 'A model to think with', lede: 'I found these on this computer, so you only need to confirm.', bodyHTML: CARD, actions: [{ label: 'Use Claude', primary: true, value: 'use', busy: true }, { label: 'Add another', value: 'more', disabled: true }], skip: { label: 'Skip setup', value: 'skip' } }, { note: 'QA G4: the primary is the Button\'s busy state while a key is checked' }),
    'entering as hello': page(['variant'], { ...HELLO, enter: 'hello' }, { note: 'owner test 1: the build-up, once per launch (the mark arrives and opens its eyes, then the heading, the lede, Let’s start, the way out and the glyphs); a still shows where it ends' }),
    'entering as a later step': page(['variant'], { title: 'A model to think with', lede: 'I found these on this computer, so you only need to confirm.', mark: 'top', bodyHTML: CARD, actions: [{ label: 'Use Claude', primary: true, value: 'use' }, { label: 'Add another', value: 'more' }], skip: { label: 'Skip setup', value: 'skip' }, enter: 'step' }, { note: 'owner test 1: a later step’s quieter rise' }),
    'a primary that works': page(['loading'], { ...HELLO, actions: [{ label: 'Let’s start', primary: true, value: 'start', busy: true }] }),
    'no window glyphs (a tiling desktop)': page(['variant'], { ...HELLO, windowControls: false }),
    long: page(['long'], { title: 'A model to think with before every session starts on this computer', lede: 'I found these on this computer, so you only need to confirm which one boopis should use for the work you give it.', bodyHTML: CARD, actions: [{ label: 'Use Claude for every session from now on', primary: true, value: 'use' }, { label: 'Back', value: 'back' }] }),
    'the primary hovered': page(['hover'], HELLO, { force: [{ sel: '[data-setup="start"]', state: 'hover' }] }),
    'the primary focused': page(['focus'], HELLO, { force: [{ sel: '[data-setup="start"]', state: 'focus' }] }),
    'the primary pressed': page(['active'], HELLO, { force: [{ sel: '[data-setup="start"]', state: 'active' }] }),
    'the way out focused': page(['focus'], HELLO, { force: [{ sel: '[data-setup="skip"]', state: 'focus' }] })
  }
} satisfies Story;
