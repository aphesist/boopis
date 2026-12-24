export type CardKind = 'form';
export type CardSize = 'inline' | 'compact' | 'mini';
export interface CardOpts {
  size?: CardSize | undefined; state?: string | undefined; ground?: 'chrome' | 'dock' | undefined;
  enter?: boolean | undefined;
}
export type CardData = Record<string, unknown>;
export interface CardLike extends HTMLElement {
  readonly kind: CardKind;
  readonly state: string;
  readonly data: CardData;
  update(patch: Record<string, unknown>): this;
}
export type CardFactory = (kind: CardKind, data: CardData, opts?: CardOpts) => CardLike;

let factory: CardFactory | null = null;
export function setCardFactory(f: CardFactory): void { factory = f; }
export function card(kind: CardKind, data: CardData, opts?: CardOpts): CardLike {
  if (!factory) throw new Error('card needs the card layer (modules/cards) loaded');
  return factory(kind, data, opts);
}
