import { entries, ways } from '../../data/providers';
import type { Entry, Way } from '../../data/providers';
import type { ProviderState } from '../../host/providers-bridge';
import { loginFor } from '../../host/logins';

const LEGACY: Readonly<Record<string, string>> = {
  'anthropic.signin': 'claude-subscription', 'openai.signin': 'chatgpt-subscription', 'anthropic.key': 'anthropic',
  'openai.key': 'openai-key', 'google.key': 'gemini', 'xai.key': 'xai', 'openrouter.key': 'openrouter-free',
  'xai.cli': 'grok-cli', 'google.cli': 'antigravity-cli'
};
export function choiceFor(way: Way, offered: readonly string[]): string | null {
  return [way.id, LEGACY[way.id], way.slug, way.engine].filter((x): x is string => !!x).find((c) => offered.includes(c)) ?? null;
}

export const UNAVAILABLE_CODE = 'hx.setup.subscription_unavailable';
export const unavailableHere = (s: ProviderState | undefined): boolean => s?.status === 'error' && s.code === UNAVAILABLE_CODE;

export type RowKind = 'use' | 'local' | 'signin' | 'key';
export interface ModelRow { way: string; kind: RowKind; name: string; meaning: string; model: string | null }

export function nameOf(e: Entry, w: Way): string {
  if (w.kind === 'signin') {
    const n = w.label.replace(/\s+subscription$/i, '').replace(/^Your own\s+/i, '');
    return n.charAt(0).toUpperCase() + n.slice(1);
  }
  const lab = e.label.replace(/^Google\s+/, '').replace(/\s*\(.*\)$/, '');
  return w.region === 'china' ? lab + ' (China)' : lab;
}
export const isPlanWay = (w: Way): boolean => w.kind === 'signin' && !w.hidden && w.signin?.flow !== 'cli_drive' && w.signin?.flow !== 'external_token';
const MARK_MODEL: Readonly<Record<string, string>> = { anthropic: 'claude-sonnet', openai: 'gpt-5', google: 'gemini-pro', xai: 'grok-4', deepseek: 'deepseek-chat' };
const markOf = (e: Entry): string | null => MARK_MODEL[e.id] ?? null;
export function keyMeaning(w: Way): string {
  const m = /\bfrom (the [A-Z][\w-]*(?: [\w-]+)*?|[A-Z][\w-]*(?: [A-Z][\w-]*)*)(?=\.| works|,|$)/.exec(w.hint);
  return m ? 'Paste a key from ' + m[1] : 'Paste a key';
}
const programOf = (w: Way): string | null => (w.signin?.flow === 'cli' ? loginFor(w.signin.login ?? undefined)?.name ?? null : null);
const drives = (w: Way): boolean => w.signin?.flow === 'cli_drive';

function foundRow(e: Entry, w: Way, s: ProviderState): ModelRow {
  const name = nameOf(e, w);
  const meaning = w.kind === 'local' ? (s.models_count != null ? `${String(s.models_count)} ${s.models_count === 1 ? 'model' : 'models'} on this computer` : 'On this computer')
    : w.kind === 'signin' ? (programOf(w) ? `${programOf(w) ?? ''}, signed in` : drives(w) ? `${name}, signed in` : `Your ${name} plan, signed in`)
    : w.kind === 'key' ? 'Your key is saved' : 'Connected';
  return { way: w.id, kind: w.kind === 'local' ? 'local' : 'use', name, meaning, model: markOf(e) };
}
function offerRow(e: Entry, w: Way): ModelRow {
  const name = nameOf(e, w);
  return w.kind === 'signin' ? { way: w.id, kind: 'signin', name: 'Sign in with ' + name, meaning: `Your ${name} plan`, model: markOf(e) }
    : { way: w.id, kind: 'key', name: `Use a${/^[aeiou]/i.test(name) ? 'n' : ''} ${name} key`, meaning: keyMeaning(w), model: markOf(e) };
}
const shownWays = (): ReadonlyArray<{ entry: Entry; way: Way }> => ways().filter(({ entry, way }) => entry.shown === 'default' && !way.hidden && way.kind !== 'custom');
const ORDER: Readonly<Record<string, number>> = { signin: 0, key: 1, local: 2 };

export function foundRows(states: ReadonlyMap<string, ProviderState>): ModelRow[] {
  const rows: Array<ModelRow & { o: number }> = [];
  for (const { entry, way } of shownWays()) {
    const s = states.get(way.id);
    if (!s || !(s.status === 'connected' || s.status === 'saved' || s.status === 'found_local')) continue;
    rows.push({ ...foundRow(entry, way, s), o: (ORDER[way.kind] ?? 3) * 1000 + entry.rank });
  }
  return rows.sort((a, b) => a.o - b.o).map(({ o: _o, ...r }) => r);
}
export function allRows(states: ReadonlyMap<string, ProviderState>): ModelRow[] {
  const found = foundRows(states);
  const rest = shownWays().filter(({ way }) => !found.some((f) => f.way === way.id) && way.kind !== 'local' && !drives(way)).map(({ entry, way }) => offerRow(entry, way));
  return [...found, ...rest];
}

export interface LabTile { way: string; entry: string; kind: RowKind; name: string; word: string; regions?: ReadonlyArray<{ way: string; label: string }> }
const signedWord = (s: ProviderState | undefined): string => (s?.status === 'connected' ? 'Signed in' : s?.status === 'signing_in' ? 'Signing in' : '');
export function planTiles(states: ReadonlyMap<string, ProviderState>): LabTile[] {
  return shownWays().filter(({ way }) => isPlanWay(way)).map(({ entry, way }) => {
    const s = states.get(way.id);
    return { way: way.id, entry: entry.id, kind: s?.status === 'connected' ? 'use' : 'signin', name: nameOf(entry, way), word: signedWord(s) };
  });
}
export function keyTiles(states: ReadonlyMap<string, ProviderState>): LabTile[] {
  const out: LabTile[] = [];
  for (const e of entries()) {
    if (e.shown !== 'default') continue;
    const keys = e.ways.filter((w) => w.kind === 'key' && !w.hidden);
    const main = keys.find((w) => !w.region);
    if (!main) continue;
    const regional = keys.filter((w) => w.region);
    const stands = (w: Way): string | undefined => states.get(w.id)?.status;
    const on = [main, ...regional].find((w) => stands(w) === 'connected') ?? [main, ...regional].find((w) => stands(w) === 'saved');
    out.push({
      way: on?.id ?? main.id, entry: e.id, kind: on ? 'use' : 'key', name: nameOf(e, main), word: on ? (stands(on) === 'connected' ? 'Connected' : 'Saved') : '',
      ...(regional.length ? { regions: [{ way: main.id, label: 'International' }, ...regional.map((w) => ({ way: w.id, label: w.region === 'china' ? 'China' : w.region ?? '' }))] } : {})
    });
  }
  return out;
}
export const primaryOf = (r: ModelRow): string => (r.kind === 'use' || r.kind === 'local' ? 'Use ' + r.name : r.name);
