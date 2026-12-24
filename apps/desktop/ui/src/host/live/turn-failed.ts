import { keepDetail } from '../errors';

const REACHING: ReadonlySet<string> = new Set(['provider_auth_or_access', 'missing_config', 'model_unavailable']);
const LIMITED: ReadonlySet<string> = new Set(['provider_quota_limit', 'provider_rate_limit']);
const REACHING_TEXT = /unknown provider|no (?:api )?key|api key|not (?:signed|logged) in|unauthori[sz]ed|\b40[13]\b|credential|authenticat|forbidden|no such model|model .*not (?:found|available)/i;
const LIMITED_TEXT = /rate.?limit|\b429\b|too many requests|usage limit|quota/i;

export function turnFailedCode(raw: string, given?: string | null): string {
  const reason = given && /^[a-z][a-z_]*$/.test(given) ? given : null;
  if (reason && REACHING.has(reason)) return 'hx.bots.model_unreachable';
  if (reason && LIMITED.has(reason)) return 'hx.provider.rate_limited';
  if (reason && reason !== 'unknown') return 'hx.bots.turn_failed';
  if (REACHING_TEXT.test(raw)) return 'hx.bots.model_unreachable';
  if (LIMITED_TEXT.test(raw)) return 'hx.provider.rate_limited';
  return 'hx.bots.turn_failed';
}

export function turnFailedWords(name: string, raw: string, reason?: string | null): string {
  const code = turnFailedCode(raw, reason);
  if (raw.trim()) keepDetail(code, raw.trim());
  switch (code) {
    case 'hx.bots.model_unreachable': return name + ' can’t reach its model.';
    case 'hx.provider.rate_limited': return name + '’s model asked it to slow down.';
    default: return name + ' could not reply.';
  }
}

export function turnFailedLine(raw: string, reason?: string | null): string {
  const code = turnFailedCode(raw, reason);
  return code === 'hx.bots.model_unreachable' ? 'The model could not be reached.' : code === 'hx.provider.rate_limited' ? 'The model is busy for now.' : 'The model did not answer.';
}
