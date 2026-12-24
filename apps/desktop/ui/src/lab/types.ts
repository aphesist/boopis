import type { card, popover, squircle, tooltip } from '@boopis/ui';
import type { DataProvider } from '../data/provider';
import type { DockApi } from '../core/registry';

export type Area = 'components' | 'composer' | 'shell' | 'settings' | 'bots' | 'cards' | 'dock' | 'store';
export const AREAS: Readonly<Record<Area, string>> = {
  components: 'Components (the engines the kit draws with)',
  composer: 'Conversation and composer',
  shell: 'Shell (sidebar, palette, menus, toasts)',
  settings: 'Settings and first run',
  bots: 'Bots',
  cards: 'Cards, forms and mods',
  dock: 'Dock',
  store: 'Store'
};
export type StoryKind = 'component' | 'card' | 'surface' | 'page';

export type Tag =
  | 'empty' | 'typical' | 'long' | 'many' | 'single'
  | 'loading' | 'error' | 'disabled' | 'expired' | 'success'
  | 'variant' | 'size' | 'rtl' | 'owner' | 'scroll'
  | 'hover' | 'focus' | 'active' | 'tooltip' | 'open';

export type Forced = 'hover' | 'focus' | 'active';
export interface Force { sel: string; state: Forced }

export interface BoardRef { url: string; crop?: string; note?: string }

export interface Interaction {
  name: string;
  steps: ReadonlyArray<{ do: 'hover' | 'click' | 'dblclick' | 'focus' | 'press' | 'move-away' | 'wait' | 'call'; sel?: string; key?: string; ms?: number; js?: string }>;
  sample?: number;
  watch?: string;
  orbs?: 'stay';
}

export type Render = (ctx: StageCtx) => void | Promise<void>;
export interface StageCtx {
  root: HTMLElement;
  card: typeof card; squircle: typeof squircle; popover: typeof popover; tooltip: typeof tooltip;
  wait(ms: number): Promise<void>;
}
export interface LabHx {
  state: Record<string, unknown>;
  setState(patch: Record<string, unknown>): void;
  emit(type: string, detail?: unknown): void;
  card: typeof card; squircle: typeof squircle; popover: typeof popover; tooltip: typeof tooltip;
  theme: { use(id: 'dark' | 'light'): void };
  data(): DataProvider;
  dock(): DockApi | null;
}
export interface AppCtx {
  hx: LabHx;
  app: HTMLElement;
  wait(ms: number): Promise<void>;
  click(sel: string): Promise<void>;
  key(key: string, init?: KeyboardEventInit): Promise<void>;
  $(sel: string): HTMLElement;
}

export interface ProviderSpec {
  fixtures?: readonly string[];
  bots?: 'none' | 'one' | number;
  sessions?: 'none' | number;
  replay?: string;
  simulate?: boolean;
  patch?(p: DataProvider): DataProvider;
}

export interface State {
  tags: readonly Tag[];
  note?: string;
  render?(ctx: StageCtx): void | Promise<void>;
  app?: { provider?: ProviderSpec; setup?(ctx: AppCtx): void | Promise<void> };
  width?: number;
  zoom?: number;
  ground?: 'ground' | 'frame' | 'dock' | 'raised';
  force?: readonly Force[];
  interact?: readonly Interaction[];
  overlay?: { anchor: string; layer: string };
  allow?: Readonly<Partial<Record<CheckId, Allowance>>>;
  scope?: string;
  board?: BoardRef;
  dir?: 'rtl';
}

export interface Story {
  id: string;
  title: string;
  area: Area;
  kind: StoryKind;
  covers: readonly string[];
  scope?: string;
  board?: BoardRef;
  states: Readonly<Record<string, State>>;
}

export type CheckId =
  | 'geometry.contain' | 'geometry.center' | 'geometry.clip' | 'geometry.hscroll' | 'geometry.target' | 'geometry.overlap'
  | 'concentric' | 'overlay' | 'tokens.computed' | 'native' | 'scrollbar' | 'axe'
  | 'tokens.spacing' | 'roles' | 'copy' | 'brand'
  | 'stability.render' | 'stability.interact' | 'visual' | 'errors'
  | 'geometry.wrap' | 'geometry.row' | 'geometry.escape' | 'geometry.padding' | 'geometry.align' | 'concentric.strict'
  | 'mark.rest' | 'inline-baseline' | 'sweep' | 'same-component' | 'contrast.accent' | 'orb.rest' | 'orb.edges' | 'centre';

export type Allowance = string | { readonly reason: string; readonly el: string };
