export interface CopyFinding { check: string; file: string; line: number; slot: string; msg: string; text: string }
export const ALLOW: readonly { text: string; why: string }[];
export function literals(src: string): { at: number; end: number; text: string }[];
export function judge(text: string, slot: string, o?: { diagnostics?: boolean }): [string, string][];
export function scanSource(src: string, rel: string): CopyFinding[];
export function scanCopy(): CopyFinding[];
