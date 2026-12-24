import type { CardKind, CardSize, CardOpts } from '@boopis/ui';
import type { HxCard } from './card';
import type { FormSpec } from '../../data';

export interface Data extends Partial<Omit<FormSpec, 'id' | 'title' | 'receipt'>> {
  [extra: string]: unknown;
  via?: string;
  from?: string; bot?: string; model?: string; title?: string;
  meta?: string; expiresAt?: number; decidedAt?: number; progress?: number; state?: string; id?: string;
}

export interface Ctx {
  d: Data; s: string; size: CardSize; id: string; at: string; card: HxCard;
  plain: string; tone: string; owe: string;
}
export interface Kind {
  states: readonly string[];
  initial: string;
  quiet?: Readonly<Record<string, number>>;
  tone(c: Pick<Ctx, 's'> & Partial<Ctx>): string | undefined;
  stamp?(c: Ctx): string;
  resolved(c: Ctx): boolean;
  say?(c: Ctx): string;
  text?(c: Ctx): string;
  render(c: Ctx): string;
  mini(c: Ctx): string;
  act?(card: HxCard, action: string, x: { value?: string | null | undefined; el?: HTMLElement | undefined }): void;
}
export type { CardKind, CardSize, CardOpts };
