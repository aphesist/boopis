/* What the app keeps for Diagnostics only (QA B8): facts a person does not need in the window (an engine's missing capabilities by
   their method names, the models with no known price, the engine's version), each under a key, the latest one kept. Settings ›
   Diagnostics' "Copy report" carries them; nothing here is ever drawn. */
const kept = new Map<string, string>();

/** keep `line` under `key` for Diagnostics; an empty line forgets it */
export function keepForDiagnostics(key: string, line: string): void {
  if (line) kept.set(key, line); else kept.delete(key);
}
/** what is kept, one `key: line` each, in the order first kept */
export function keptLines(): string[] { return [...kept].map(([k, v]) => k + ': ' + v); }
/** the tests: forget everything */
export function resetKept(): void { kept.clear(); }

/** the app's own version (tauri.conf.json, set at build time) */
export const APP_VERSION: string = __HX_APP_VERSION__;
