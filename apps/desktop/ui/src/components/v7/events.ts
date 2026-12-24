import { fire } from '../../core/dom';

export interface UiEvents {
  'ui:change': { value: string | boolean };
  'ui:commit': undefined;
  'ui:toggle': { open: boolean };
  'ui:select': { value: string };
  'ui:act': { value: string; el: HTMLElement };
  'ui:send': { text: string; queue: boolean };
  'ui:steer': { text: string; queue: boolean };
  'ui:stop': Record<string, never>;
  'ui:voice': { setup: boolean };
  'ui:add': Record<string, never>;
  'ui:dictate': { on: boolean; mode: 'toggle' | 'hold' | null };
  'ui:dictate-unavailable': Record<string, never>;
  'ui:files': { files: File[]; via: 'drop' | 'paste' };
  'ui:refused': Record<string, never>;
  'ui:mark': { text: string; kind: string; el: HTMLElement };
  'ui:mod': { type: 'ui.press' | 'ui.input' | 'ui.select' | 'ui.submit'; id: string; value?: string };
  'ui:fold': { open: boolean; row: string };
}
export type UiEventName = keyof UiEvents;
const LISTED: { readonly [K in UiEventName]: true } = {
  'ui:change': true, 'ui:commit': true, 'ui:toggle': true, 'ui:select': true, 'ui:act': true, 'ui:send': true, 'ui:steer': true, 'ui:stop': true,
  'ui:voice': true, 'ui:add': true, 'ui:dictate': true, 'ui:dictate-unavailable': true, 'ui:files': true, 'ui:refused': true, 'ui:mark': true,
  'ui:mod': true, 'ui:fold': true
};
export const UI_EVENTS = Object.keys(LISTED) as UiEventName[];

export function emit<K extends UiEventName>(el: EventTarget, name: K, detail: UiEvents[K], cancelable = false): boolean {
  return fire(el, name, detail, cancelable);
}

export function on<K extends UiEventName>(root: EventTarget, name: K, handler: (e: CustomEvent<UiEvents[K]>) => void): () => void {
  const fn = (e: Event): void => { handler(e as CustomEvent<UiEvents[K]>); };
  root.addEventListener(name, fn);
  return () => { root.removeEventListener(name, fn); };
}
