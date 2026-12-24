import type { ModelRef } from './model-mark';

type U<T> = T | undefined;

export interface SelectOption {
  value: string; label?: U<string>; desc?: U<string>; mono?: U<boolean>;
  model?: U<ModelRef>; icon?: U<string>; lead?: U<string>;
  disabled?: U<boolean>; keys?: U<string>;
}
export interface SelectGroup { label: string; model?: U<ModelRef>; icon?: U<string>; options: readonly SelectOption[] }
export type SelectEntry = SelectOption | SelectGroup;

export const isGroup = (e: SelectEntry): e is SelectGroup => 'options' in e;

export interface MenuItem {
  label?: string; model?: ModelRef; modelColor?: 'mono' | 'brand'; value?: string | number; desc?: string; icon?: string; keys?: string; checked?: boolean; mono?: boolean; disabled?: boolean; stamp?: string;
  role?: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox'; lead?: string; content?: boolean; title?: string; foot?: string;
}
export type MenuEntry = MenuItem | '-';
