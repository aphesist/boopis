import { paintLook } from '@boopis/ui';
import type { BotLike } from '@boopis/ui';

export { DRAFT_COLOR, SHAPES, SWATCHES } from '@boopis/ui';

export function paintOrbColour(o: Element | null | undefined, color: string): void {
  if (!o || !color) return;
  paintLook(o, { shape: o.getAttribute('shape') ?? 'circle', color });
}
export function paintOrb(o: Element | null | undefined, d: BotLike & { color: string; shape: string }): void {
  paintLook(o, { shape: d.shape, color: d.color });
}
