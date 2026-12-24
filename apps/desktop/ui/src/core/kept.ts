const kept = new Map<string, string>();

export function keepForDiagnostics(key: string, line: string): void {
  if (line) kept.set(key, line); else kept.delete(key);
}
export function keptLines(): string[] { return [...kept].map(([k, v]) => k + ': ' + v); }
export function resetKept(): void { kept.clear(); }

export const APP_VERSION: string = __HX_APP_VERSION__;
