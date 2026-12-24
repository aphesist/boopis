import type { Tag } from './types';

export const ENGINES: readonly string[] = ['orb', 'stack', 'model-mark', 'markdown', 'card'];

export const SURFACES: readonly string[] = [
  'dock', 'composer', 'sidebar', 'title-bar', 'palette', 'menus', 'popover', 'notices', 'details-panel', 'keys-sheet',
  'settings', 'settings-general', 'settings-models', 'settings-providers', 'settings-connectors', 'settings-appearance', 'settings-keys', 'first-run', 'startup-notice',
  'store', 'store-detail', 'store-review', 'store-installed', 'store-sources', 'store-dialog',
  'council', 'bots-roster', 'bots-rail', 'bots-room', 'bots-sheet', 'bots-new', 'bots-new-popup', 'bots-group', 'bots-kanban', 'bots-new-group'
];
export const MOD_SURFACES: readonly string[] = ['band', 'status', 'pane', 'notice', 'theme-card', 'placed-row', 'log'];
export const PAGES: readonly string[] = ['empty', 'conversation', 'live', 'bots', 'settings', 'first-run'];

export const MIN_COMPONENT: readonly Tag[] = ['typical', 'long'];
export const EMPTY_APPLIES: readonly string[] = ['card:*', 'form:*'];
export const ERROR_APPLIES: readonly string[] = ['engine:model-mark', 'card:approval', 'card:connector', 'form:*'];
export const MIN_SURFACE_STATES = 3;

export const STATE_EXCUSED: Readonly<Record<string, Readonly<Partial<Record<Tag, string>>>>> = {
  'cards/form-theme': { error: 'a theme card cannot be invalid: Keep or Reject' },
  'cards/form-permission': { error: 'a permission is the AskCard: it has no field to get wrong' },
  'cards/form-signin': { error: 'a sign-in has no field to get wrong; its failure is the host\'s' },
  'cards/form-connector': { error: 'an install has no field; its failure is the receipt' }
};
