/* Tiles (the boopis bot's first-run cards, boards O-B02, O-B03): goals to pick and bots over their jobs. */
import { kit } from '@boopis/ui';
import { fill, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';
import type { Tile, TilesOpts } from './tiles';
import { labMark } from '../../lab-mark';

const orb = (id: string, color: string, shape: string): string => kit.html.avatar({ bot: { id, name: id, color, shape, state: 'idle', attention: null } as never, size: 24, still: true });
const GOALS: Tile[] = [
  { label: 'Code and reviews', value: 'code', icon: 'code', chosen: true, colour: '#4fd1b5', leadHTML: orb('kai', '#4fd1b5', 'circle') },
  { label: 'Research and writing', value: 'research', icon: 'search' }, { label: 'Videos and posts', value: 'videos', icon: 'play' },
  { label: 'Data and reports', value: 'data', icon: 'sliders' }, { label: 'Inbox and calendar', value: 'inbox', icon: 'clock' }, { label: 'Something else', value: 'else', icon: 'more' }
];
const goals = (o: Partial<TilesOpts> = {}): TilesOpts => ({ label: 'What your bots work on first', head: 'Pick up to three. Each pick gets a bot.', tiles: GOALS, action: { label: 'Next' }, ...o });
const BOTS: TilesOpts = { variant: 'bots', label: 'Three bots I could make', tiles: [{ label: 'Reviews pull requests', value: 'kai', leadHTML: kit.html.avatar({ bot: { id: 'kai', name: 'kai', color: '#4fd1b5', shape: 'circle', state: 'idle', attention: null } as never, size: 40, still: true }) }, { label: 'Runs the tests at night', value: 'moss', leadHTML: kit.html.avatar({ bot: { id: 'moss', name: 'moss', color: '#22c55e', shape: 'squircle', state: 'idle', attention: null } as never, size: 40, still: true }) }], action: { label: 'Got it' }, note: 'Yours get their own jobs next' };

const PLANS: Tile[] = [
  { label: 'Claude', value: 'anthropic', leadHTML: labMark('anthropic', { size: 24 }), word: { text: 'Signed in', tone: 'ok' } }, { label: 'ChatGPT', value: 'openai', leadHTML: labMark('openai', { size: 24 }) },
  { label: 'SuperGrok', value: 'xai', leadHTML: labMark('xai', { size: 24 }) }, { label: 'GitHub Copilot', value: 'github-copilot', leadHTML: labMark('github-copilot', { size: 24 }) }
];
const KEYS: Tile[] = [['Anthropic', 'anthropic'], ['OpenAI', 'openai'], ['Gemini', 'google'], ['OpenRouter', 'openrouter'], ['DeepSeek', 'deepseek'], ['xAI', 'xai'], ['Z.ai', 'zai'], ['Moonshot', 'moonshot'], ['MiniMax', 'minimax']]
  .map(([label, id]) => ({ label: label ?? '', value: id ?? '', leadHTML: labMark(id ?? '', { size: 20 }), opens: true }));
const labs = (o: Partial<TilesOpts> = {}): TilesOpts => ({ variant: 'labs', label: 'Use a plan you have', tiles: PLANS, ...o });
const keys = (o: Partial<TilesOpts> = {}): TilesOpts => ({ variant: 'labs', compact: true, label: 'Or add a key', tiles: KEYS, ...o });

export default {
  id: 'kit/tiles', title: 'Tiles', area: 'components', kind: 'component', covers: ['kit.tiles'],
  states: {
    typical: stage(['typical'], ({ root }) => { fill(root, kit.tiles(goals())); }, { width: 608, note: 'board O-B03: one goal chosen, its bot in the tile' }),
    'none chosen': stage(['empty'], ({ root }) => { fill(root, kit.tiles(goals({ tiles: GOALS.map((t) => ({ ...t, chosen: false })), action: { label: 'Next', on: false } }))); }, { width: 608 }),
    bots: stage(['variant'], ({ root }) => { fill(root, kit.tiles(BOTS)); }, { width: 608, note: 'board O-B02' }),
    long: stage(['long'], ({ root }) => { fill(root, kit.tiles(goals({ tiles: GOALS.map((t) => ({ ...t, label: t.label + ' and everything else around it' })) }))); }, { width: 420 }),
    'a goal hovered': stage(['hover'], ({ root }) => { fill(root, kit.tiles(goals())); }, { width: 608, force: [{ sel: '.k7-tiles__tile[data-value="research"]', state: 'hover' }] }),
    'a goal focused': stage(['focus'], ({ root }) => { fill(root, kit.tiles(goals())); }, { width: 608, force: [{ sel: '.k7-tiles__tile[data-value="research"]', state: 'focus' }] }),
    'templates: four across (owner test 1, 14)': stage(['variant'], ({ root }) => { fill(root, kit.tiles({ variant: 'templates', label: 'Start from a template', tiles: [
      { value: '0', label: 'Night shift', sub: 'Works overnight and reports at nine', leadHTML: kit.html.avatar({ bot: { shape: 'hexagon', color: '#f5a337', name: 'Night shift' }, size: 28, still: true }) },
      { value: '1', label: 'Inbox triage', sub: 'Sorts your email and drafts replies', leadHTML: kit.html.avatar({ bot: { shape: 'cloud', color: '#f472b6', name: 'Inbox triage' }, size: 28, still: true }) },
      { value: '2', label: 'Chief of staff', sub: 'Manages your calendar', leadHTML: kit.html.avatar({ bot: { shape: 'squircle', color: '#f23b5a', name: 'Chief of staff' }, size: 28, still: true }) },
      { value: '3', label: 'Flaky test hunter', sub: 'Reruns failing tests and files what it finds', leadHTML: kit.html.avatar({ bot: { shape: 'squircle', color: '#2fd26a', name: 'Flaky test hunter' }, size: 28, still: true }) }
    ] })); }, { width: 720 }),
    'labs: plans': stage(['variant'], ({ root }) => { fill(root, kit.tiles(labs())); }, { width: 520, note: '2c, derived: the first run\'s "Add another", a plan per tile' }),
    'labs: keys, compact': stage(['variant'], ({ root }) => { fill(root, kit.tiles(keys())); }, { width: 520 }),
    'labs: a key open': stage(['open'], ({ root }) => { fill(root, kit.tiles(keys({ tiles: KEYS.map((t) => ({ ...t, chosen: t.value === 'moonshot' })) }))); }, { width: 520 }),
    'labs: a key connected': stage(['success'], ({ root }) => { fill(root, kit.tiles(keys({ tiles: KEYS.map((t) => (t.value === 'deepseek' ? { ...t, opens: false, word: { text: 'Connected', tone: 'ok' as const } } : t)) }))); }, { width: 520 }),
    'labs: long names': stage(['long'], ({ root }) => { fill(root, kit.tiles(labs({ tiles: PLANS.map((t) => ({ ...t, label: t.label + ' with a much longer name' })) }))); }, { width: 520 }),
    'labs: narrow': stage(['size'], ({ root }) => { fill(root, kit.tiles(keys())); }, { width: 340 }),
    'labs: a tile hovered': stage(['hover'], ({ root }) => { fill(root, kit.tiles(labs())); }, { width: 520, force: [{ sel: '.k7-tiles__lab[data-value="xai"]', state: 'hover' }] }),
    'labs: a tile focused': stage(['focus'], ({ root }) => { fill(root, kit.tiles(labs())); }, { width: 520, force: [{ sel: '.k7-tiles__lab[data-value="xai"]', state: 'focus' }] }),
    'labs: a tile pressed': stage(['active'], ({ root }) => { fill(root, kit.tiles(labs())); }, { width: 520, force: [{ sel: '.k7-tiles__lab[data-value="xai"]', state: 'active' }] }),
    'a goal pressed': stage(['active'], ({ root }) => { fill(root, kit.tiles(goals())); }, { width: 608, force: [{ sel: '.k7-tiles__tile[data-value="research"]', state: 'active' }] })
  }
} satisfies Story;
