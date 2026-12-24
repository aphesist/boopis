
export const KIT_V7 = [
  'WindowChrome', 'Page', 'Pane', 'Dialog', 'Menu', 'Card', 'Block', 'ToolRow', 'AskCard', 'FilesCard', 'Queue', 'Notice',
  'SystemLine', 'Bubble', 'DiffView', 'Well', 'ListRow', 'SectionHead', 'MenuRow', 'OptionRow', 'Button', 'IconButton',
  'Segmented', 'SelectorItem', 'Switch', 'Field', 'Kbd', 'Chip', 'Tooltip', 'InlineChip', 'Mark', 'StatusWord', 'Badge',
  'StatusLine', 'Avatar', 'Disclosure', 'TurnFoot', 'TimeSeparator', 'Composer', 'Rail', 'Dock', 'Notch'
];
export const KIT_V7_EXTRA = ['EmptyState'];
export const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

export const RETIRED = {
  QueueStrip: 'Queue', LimitNotice: 'Notice', Toast: 'Notice', Banner: 'Notice', ScopePicker: 'Segmented', SettingsLine: 'SystemLine',
  SteerLine: 'SystemLine', CheckpointBar: 'TurnFoot', ChoiceCards: 'AskCard', LaunchCard: 'the setup pattern', ReferenceChip: 'InlineChip'
};
export function retiredPattern(name) {
  const parts = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ');
  return new RegExp('(?<![A-Za-z0-9])' + parts.map((p) => '[' + p[0].toLowerCase() + p[0].toUpperCase() + ']' + p.slice(1).toLowerCase().split('').map((c) => '[' + c + c.toUpperCase() + ']').join('')).join('[-_]?') + '(?![a-z])', 'g');
}

const kit = (n) => `[data-kit~="${n}"]`;
const part = (n) => `[data-kit-part~="${n}"]`;
export const ROLES = {
  WindowChrome: [kit('WindowChrome'), '.hx-bar'],
  Page: [kit('Page')],
  Pane: [kit('Pane'), '.hx-right'],
  Dialog: [kit('Dialog'), '[role="dialog"]'],
  Menu: [kit('Menu')],
  Card: [kit('Card')],
  Block: [kit('Block')],
  ToolRow: [kit('ToolRow')],
  AskCard: [kit('AskCard')],
  FilesCard: [kit('FilesCard')],
  Queue: [kit('Queue')],
  Notice: [kit('Notice')],
  SystemLine: [kit('SystemLine')],
  Bubble: [kit('Bubble')],
  AgentBubble: [kit('Bubble') + ':not([data-kind="user"])'],
  DiffView: [kit('DiffView')],
  Well: [kit('Well'), '.ui-codeblock'],
  ListRow: [kit('ListRow')],
  SectionHead: [kit('SectionHead')],
  MenuRow: [kit('MenuRow')],
  OptionRow: [kit('OptionRow')],
  Row: [part('Row')],
  Button: [kit('Button')],
  IconButton: [kit('IconButton')],
  Segmented: [kit('Segmented')],
  SegmentedItem: [part('SegmentedItem')],
  SegmentedThumb: [part('SegmentedThumb')],
  SelectorItem: [kit('SelectorItem')],
  Switch: [kit('Switch')],
  Field: [kit('Field')],
  Kbd: [kit('Kbd')],
  Chip: [kit('Chip')],
  Tooltip: [kit('Tooltip'), '.k7-tip'],
  TitlePill: [part('TitlePill')],
  InlineChip: [kit('InlineChip')],
  Countdown: [part('Countdown')],
  Mark: [kit('Mark')],
  StatusWord: [kit('StatusWord')],
  Badge: [kit('Badge')],
  StatusLine: [kit('StatusLine')],
  Avatar: [kit('Avatar'), '.ui-orb'],
  Disclosure: [kit('Disclosure')],
  TurnFoot: [kit('TurnFoot')],
  Composer: [kit('Composer')],
  Rail: [kit('Rail'), '.hx-rail'],
  Dock: [kit('Dock')],
  QueueRow: [part('QueueRow')],
  FileRow: [part('FileRow')],
  DiffRow: [part('DiffRow')],
  DiffComment: [part('DiffComment')],
  DiffCode: [part('DiffCode')],
  Steps: [part('Steps')],
  Sidebar: [part('Sidebar'), '.hx-list'],
  Thread: [part('Thread')],
  MarkContext: ['[data-mark-context]', kit('Composer'), kit('AskCard')],
  InfoMark: ['[data-kit~="Mark"][data-mark-kind="info"]'],
  Live: ['[data-live]'],
  Region: [kit('Page'), kit('Pane'), kit('Dialog'), '.hx-ground', '.hx-side', '.hx-right', '.lab-stage', '.lab-cell', '#hx-app', '[role="dialog"]']
};
export const sel = (...names) => names.flatMap((n) => ROLES[n] ?? []).join(', ');

export const V7_TARGETS = {
  wrap: sel('SegmentedItem', 'Chip', 'Button', 'Badge', 'Kbd', 'SelectorItem', 'TitlePill', 'InlineChip', 'StatusWord', 'Tooltip', 'MenuRow', 'Countdown'),
  row: sel('MenuRow', 'ListRow', 'OptionRow', 'Row', 'QueueRow', 'FileRow'),
  padding: sel('Card', 'Block', 'ToolRow', 'FilesCard', 'AskCard', 'Queue', 'Notice', 'Menu', 'Tooltip', 'Chip', 'Button', 'Badge', 'Bubble', 'ListRow', 'OptionRow', 'Row'),
  align: [
    [sel('Card'), sel('Row')], [sel('Steps'), sel('ToolRow')], [sel('Queue'), sel('QueueRow')], [sel('Menu'), sel('MenuRow')],
    [sel('FilesCard'), sel('FileRow')], [sel('DiffView'), sel('DiffRow')], [sel('Sidebar'), sel('ListRow')],
    [sel('Thread'), sel('AgentBubble', 'Disclosure', 'ToolRow', 'FilesCard', 'TurnFoot', 'AskCard', 'StatusLine')]
  ],
  corner: sel('Button', 'IconButton', 'Chip', 'SegmentedThumb', 'MenuRow', 'Kbd', 'SelectorItem', 'Badge', 'Switch', 'Field'),
  region: sel('Region'),
  inline: sel('InlineChip', 'Badge', 'Countdown', 'Mark'),
  mark: sel('Mark'),
  menu: sel('Menu'),
  diffView: sel('DiffView'), diffCode: sel('DiffCode'), diffComment: sel('DiffComment'),
  markContext: sel('MarkContext'),
  infoMark: sel('InfoMark'),
  live: sel('Live'),
  same: { dock: sel('Dock'), composer: sel('Composer'), titlePill: sel('TitlePill'), askCard: sel('AskCard') },
  escapeOk: sel('Dock') + ', .ui-dot--flag, .ui-orb .ui-dot'
};

export const ACCENTS = [{ id: 'iris', hex: '#5b5bd6' }];
export const ACCENT_PAIRS = [['--accent-text', '--bg-1'], ['--accent-text', '--bg-3'], ['--focus', '--bg-1'], ['--focus', '--bg-3'], ['--on-accent', '--accent']];

export const ORB_REST_SURFACES = '[data-kit-part~="DockRow"], ' + sel('Rail', 'Sidebar') + ', #hx-list-bots, [data-orb-rest]';
export const ORB_REST_REACTIONS = ['pose', 'k06', 'idle'];
