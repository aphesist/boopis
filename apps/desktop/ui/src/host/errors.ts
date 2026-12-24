import catalog from '../../../../../crates/hx-proto/errors.json';
import { logger } from '../core/log';

const log = logger('errors');

interface Entry { code: string; user?: string }
const SENTENCES: ReadonlyMap<string, string> = new Map((catalog.errors as Entry[]).filter((e) => e.user).map((e) => [e.code, e.user as string]));

export const ENGINE_REFUSED = 'hx.engine.refused';

export function sentenceFor(code: string): string {
  return SENTENCES.get(code) ?? SENTENCES.get(ENGINE_REFUSED) ?? 'boopis could not do that.';
}

export function namesEngine(text: string): boolean {
  return /hermes/i.test(text);
}

export interface EngineDetail { code: string; detail: string; at: number }
const CAP = 32;
const recent: EngineDetail[] = [];

export function keepDetail(code: string, detail: string): void {
  log.info('the engine said (shown as its catalog sentence)', code);
  recent.push({ code, detail, at: Date.now() });
  if (recent.length > CAP) recent.shift();
}

export function engineDetails(): readonly EngineDetail[] {
  return recent;
}

export function unlessEngine(code: string, text: string): string {
  if (!namesEngine(text)) return text;
  keepDetail(code, text);
  return sentenceFor(code);
}
