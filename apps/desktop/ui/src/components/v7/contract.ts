import type { UiEventName } from './events';

export const LAYERS = ['control', 'inline', 'row', 'block', 'surface', 'thread', 'compose', 'dock', 'notify'] as const;
export type Layer = typeof LAYERS[number];

export interface Contract<P = Record<string, unknown>> {
  name: string;
  folder: string;
  summary: string;
  layer: Layer;
  exports: readonly string[];
  props: { readonly [K in keyof P]-?: string };
  events: readonly UiEventName[];
  states: readonly string[];
  parts: readonly string[];
  tokens: readonly `--${string}`[];
  a11y: string;
  boards: readonly string[];
}

export function defineContract<P>(c: Contract<P>): Contract<P> { return c; }
