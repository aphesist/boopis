export interface Drawn { k: number; cls: string; geom: string; el: string; story: string; state: string; area: string; kind: string; board: { url: string; crop?: string } | null; allowed: boolean }
export interface Finding { story: string; state: string; area: string; kind: string; check: string; msg: string; severity: string; el: string; crop: string | null; diff?: string | null; boardShot?: string | null; board: Drawn['board']; where: string[] }
export function sameComponent(drawn: readonly Drawn[], theme: string): Finding[];
