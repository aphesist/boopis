import type { LineItem } from '@boopis/ui';

export interface PanelTabs {
  items: Array<{ value: string; label: string; tip?: string }>; value: string;
  label: string;
  sig: string;
  body(): HTMLElement | null;
  select(id: string): void;
}

export const surface = {
  band: null as HTMLElement | null,
  place: null as ((node: HTMLElement, o: { quiet: boolean }) => void) | null,
  redrawRight: null as (() => void) | null,
  openTools: null as (() => void) | null,
  redrawLine: null as (() => void) | null,
  onConversation: null as ((sessionId: string) => void) | null,
  onWorking: null as ((working: boolean) => void) | null,
  panelTabs: null as (() => PanelTabs | null) | null,
  lineItems: null as (() => LineItem[]) | null
};
