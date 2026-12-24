export const SWATCHES: ReadonlyArray<readonly [string, string]> = [
  ['#efece6', 'Bone'], ['#a6a6ab', 'Pewter'], ['#1c1c24', 'Ink'], ['#c4834a', 'Clay'],
  ['#f23b5a', 'Rose'], ['#f5a337', 'Amber'], ['#2fd26a', 'Green'], ['#4fc9a8', 'Mint'],
  ['#3b82f6', 'Blue'], ['#6d5cf0', 'Indigo'], ['#9b5cf6', 'Violet'], ['#f472b6', 'Pink']
];
export const DRAFT_COLOR = '#3b82f6';
export const SHAPES = ['circle', 'squircle', 'soft', 'wide', 'tall', 'bean', 'drop', 'ghost', 'triangle', 'hexagon', 'diamond', 'cloud', 'clover', 'flower', 'star'];

export interface Look { shape: string; color: string }
export interface LookSource { id?: string | undefined; name?: string | undefined; shape?: unknown; color?: unknown }

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
export function lookFor(name: string): Look {
  const h = hash(String(name));
  return {
    color: (SWATCHES[h % SWATCHES.length] as readonly [string, string])[0],
    shape: SHAPES[(h >>> 8) % SHAPES.length] as string
  };
}
export const shapeOf = (v: unknown): string | null => { const s = typeof v === 'string' ? v.trim().toLowerCase() : ''; return SHAPES.includes(s) ? s : null; };
export const colourOf = (v: unknown): string | null => { const s = typeof v === 'string' ? v.trim().toLowerCase() : ''; return /^#[0-9a-f]{6}$/.test(s) ? s : null; };

export function lookOf(b: LookSource): Look {
  const shape = shapeOf(b.shape), color = colourOf(b.color);
  if (shape && color) return { shape, color };
  const base = lookFor(b.name ?? b.id ?? '');
  return { shape: shape ?? base.shape, color: color ?? base.color };
}
export const sameLook = (a: LookSource, b: LookSource): boolean => { const x = lookOf(a), y = lookOf(b); return x.shape === y.shape && x.color === y.color; };
export const colourName = (c: string): string | null => SWATCHES.find(([v]) => v === colourOf(c))?.[1] ?? null;

export function lumHex(hex: string | undefined): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? ''); if (!m) return 1;
  const n = parseInt(m[1] ?? '0', 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
  return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
}
const SHADED: Readonly<Record<string, string>> = {
  '#efece6': 'var(--look-bone, #efece6)',
  '#1c1c24': 'var(--look-ink, #1c1c24)'
};
export const drawnColour = (hex: string): string => SHADED[String(hex).toLowerCase()] ?? hex;
export function lookAttrs(look: Look): { shape: string; color: string; 'eye-color': null } {
  return { shape: look.shape, color: drawnColour(look.color), 'eye-color': null };
}

export interface RollOpts {
  shapes?: readonly string[];
  taken?: ReadonlyArray<{ shape?: string; color?: string }>;
  avoid?: { shape?: string; color?: string };
  random?: () => number;
}
const lookKey = (shape: string | undefined, color: string | undefined): string => String(shape ?? '').toLowerCase() + '|' + String(color ?? '').toLowerCase();
export function rollLook(o: RollOpts = {}): Look {
  const rand = o.random ?? Math.random;
  const shapes = o.shapes?.length ? o.shapes : SHAPES;
  const used = new Set((o.taken ?? []).map((b) => lookKey(b.shape, b.color)));
  const here = o.avoid ? lookKey(o.avoid.shape, o.avoid.color) : null;
  const all: Array<readonly [string, string]> = [];
  for (const shape of shapes) for (const [color] of SWATCHES) all.push([shape, color]);
  const free = all.filter(([s, c]) => !used.has(lookKey(s, c)));
  const fresh = free.filter(([s, c]) => lookKey(s, c) !== here);
  const from = fresh.length ? fresh : free.length ? free : all;
  const [shape, color] = from[Math.floor(rand() * from.length)] as readonly [string, string];
  return { shape, color };
}
