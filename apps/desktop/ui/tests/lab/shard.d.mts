export interface Shard { shard: number; of: number }
export function parseShard(text: string): Shard | null;
export function takeShard<T>(rows: readonly T[], shard: Shard): T[];
export function goldenSlug(s: string): string;
