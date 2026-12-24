/* What the store says, without a DOM (docs/STORE.md): the words for tiers, kinds, states, hosts and pins, the filters, and the
   review card's form built from an `InstallPlan`. Every sentence is boopis's: a tier is words (never colour alone), an unknown
   is said as unknown, and the engine is never named (an item's own text is data, marked `data-store-item` where it is drawn). */
import type { ItemRef } from '@boopis/ui';
import type {
  FormSpec, InstallPlan, InstallReceipt, StoreBrowse, StoreCodeRun, StoreComponent, StoreError, StoreFilter, StoreHosts, StoreItem, StoreKind, StorePin, StoreRepair, StoreScanVerdict, StoreSource, StoreTier, UpdateDiff
} from '../../data';
import { cap1 } from '../../core/dom';
import type { FormReview } from '../../data/form-review';
import { isRefreshable, isStale } from './reading';
import type { ReadState, Reading } from './reading';

export const TIER_WORDS: Readonly<Record<StoreTier, string>> = { recommended: 'Recommended by boopis', verified: 'Verified by its source', 'not-reviewed': 'Not reviewed' };
export const TIER_TIPS: Readonly<Record<StoreTier, string>> = {
  recommended: 'A person at boopis read this item against its publisher\'s own sources.',
  verified: 'Its source vouches for it. boopis has not repeated that check.',
  'not-reviewed': 'Read what it runs, as nobody has reviewed it.'
};
export const KIND_LABEL: Readonly<Record<StoreKind, string>> = { skill: 'Skill', connector: 'Connector', plugin: 'Plugin', mod: 'Mod', 'engine-plugin': 'Plugin from the engine\'s store' };
export const KIND_FILTERS: ReadonlyArray<readonly [value: 'all' | StoreKind, label: string, name: string]> = [
  ['all', 'All', 'All kinds'], ['skill', 'Skills', 'Skills'], ['connector', 'Connectors', 'Connectors'], ['plugin', 'Plugins', 'Plugins'], ['mod', 'Mods', 'Mods'],
  ['engine-plugin', 'Engine plugins', 'Engine plugins, from the engine\'s store']
];

export type ItemState = 'installed' | 'update' | 'removed';
export const STATE_WORDS: Readonly<Record<ItemState, string>> = { installed: 'Installed', update: 'Update', removed: 'Removed' };

/** the state a row shows: removed wins (a kill-listed item cannot be installed), then an update, then installed */
export function stateOf(item: Pick<StoreItem, 'id' | 'removed'>, installed: readonly InstallReceipt[], updates: readonly UpdateDiff[]): ItemState | null {
  const have = installed.find((r) => r.item_id === item.id);
  if (item.removed || have?.kill_listed) return 'removed';
  if (!have) return null;
  return updates.some((d) => d.item_id === item.id && d.status === 'available') ? 'update' : 'installed';
}

/* ───────── how an item reads in a list (the redesign of 23 November 2026) ─────────
   A row is the item's tile, its title, one line that says what it is (kind, publisher, "not reviewed" when nobody has, then
   its own summary) and, at its end, the one word a person needs before opening it: its state when it has one, else what it
   needs. Each word is the data's; nothing here ranks, counts or features anything. */
export const KIND_SHORT: Readonly<Record<StoreKind, string>> = { skill: 'Skill', connector: 'Connector', plugin: 'Plugin', mod: 'Mod', 'engine-plugin': 'Engine plugin' };
/** the order kinds are grouped in on the front page: the kind filter's order */
export const KIND_ORDER: readonly StoreKind[] = KIND_FILTERS.map(([v]) => v).filter((v): v is StoreKind => v !== 'all');
export const KIND_GROUP: Readonly<Record<StoreKind, string>> = { skill: 'Skills', connector: 'Connectors', plugin: 'Plugins', mod: 'Mods', 'engine-plugin': 'Engine plugins' };

/** the row's second line: what it is and who published it ("Skill by Supabase", so a publisher's mark on the tile reads as who made
    it, not as the item being that company's product), a missing review, then its summary; a publisher whose name is the title
    ("Notion" by Notion) is said once, by the title */
export function rowLine(item: Pick<StoreItem, 'kind' | 'publisher' | 'tier' | 'summary' | 'title'>): string {
  /* a publisher whose name is the item's own (Notion's Notion) is said once, by the title */
  const by = item.publisher.trim().toLowerCase() === item.title.trim().toLowerCase() ? '' : item.publisher;
  return [KIND_SHORT[item.kind] + (by ? ' by ' + by : ''), item.tier === 'not-reviewed' ? 'not reviewed' : '', item.summary.trim()].filter(Boolean).join(' · ');
}
/** what an item needs before it can work, in two words: the keys it cannot do without, or that boopis will not install it */
export function needsWord(item: Pick<StoreItem, 'secrets' | 'pinned' | 'removed'>): string {
  if (item.removed) return 'taken down';
  if (!item.pinned) return 'not pinned';
  const keys = item.secrets.filter((s) => !s.optional).length;
  return keys ? (keys === 1 ? 'needs a key' : 'needs ' + String(keys) + ' keys') : '';
}
/** the word at a row's end: its state (installed, an update, taken down) first, else what it needs, else nothing */
export function endWord(item: Pick<StoreItem, 'secrets' | 'pinned' | 'removed'>, state: ItemState | null): { word: string; tone: 'attention' | 'busy' | null } {
  if (state === 'removed') return { word: 'taken down', tone: 'attention' };
  if (state === 'update') return { word: 'update', tone: 'busy' };
  if (state === 'installed') return { word: 'installed', tone: null };
  return { word: needsWord(item), tone: null };
}
/** the items, grouped by kind in the kind filter's order, each keeping the order it came in (the host's own order) */
export function byKind<T extends { kind: StoreKind }>(items: readonly T[]): Array<{ kind: StoreKind; label: string; items: T[] }> {
  return KIND_ORDER.map((kind) => ({ kind, label: KIND_GROUP[kind], items: items.filter((i) => i.kind === kind) })).filter((g) => g.items.length > 0);
}
/** a remote connector's address, from its pin (`remote:<url>`); null for anything that runs from code */
export const remoteUrl = (p: StorePin | null | undefined): string | null => (isRemote(p) ? (p?.repo ?? '').slice('remote:'.length) || null : null);
/** what the tile is drawn from: the item's own evidence (docs: components/item-mark.ts). A curated connector's id is its id in
    boopis's collection; a hosted one connects to its pinned address; a skill, plugin or mod shows its publisher's mark when its
    provenance proves the publisher. */
export function markRef(item: { id?: string; item_id?: string; title?: string | undefined; kind: StoreKind; source: string; homepage?: string | null; pinned?: StorePin | null; publisher?: string; provenance?: { namespace_proof: string } }): ItemRef {
  const id = item.id ?? item.item_id ?? '';
  return {
    name: item.title ?? id.replace(/^[^:]*:/, ''), kind: item.kind,
    collection: item.source === 'boopis' && item.kind === 'connector' ? id.replace(/^boopis:/, '') : null,
    url: remoteUrl(item.pinned), homepage: item.homepage ?? null,
    /* a publisher's mark only for a publisher the source proved: a receipt carries neither, so an installed item keeps its monogram */
    publisher: item.publisher ?? null, proven: !!item.provenance && item.provenance.namespace_proof !== 'none'
  };
}

export const forWhom = (bot: string): string => 'for ' + (bot === 'default' ? 'the main profile' : bot);

/** "3 hours ago", from an ISO time; null stays unknown */
export function ageWords(iso: string | null | undefined, now: number = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return 'not known';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 90) return 'just now';
  const m = Math.round(s / 60); if (m < 90) return m + ' minutes ago';
  const h = Math.round(m / 60); if (h < 36) return h + (h === 1 ? ' hour ago' : ' hours ago');
  const d = Math.round(h / 24); return d + (d === 1 ? ' day ago' : ' days ago');
}
export const plural = (n: number, one: string, many = one + 's'): string => String(n) + ' ' + (n === 1 ? one : many);

/** where an item reaches, in words: declared is the publisher's word and enforced by nothing; unknown is never "none" */
export function hostsWords(h: StoreHosts, verified?: string | null): string {
  if (h.basis === 'unknown') return 'The publisher didn’t say which hosts it reaches.';
  if (h.basis === 'loopback') return 'This computer only.';
  const list = h.hosts.length ? h.hosts.join(', ') : 'no host';
  return h.basis === 'verified' ? `${list}, checked by boopis${verified ? ' on ' + verified : ''}.` : `${list}, declared by the publisher and not enforced.`;
}
export const REMOTE_WORDS = 'Hosted by the publisher, can change without a new version.';
/** a hosted connector has no code or digest to pin: the host pins it as `remote:<url>` */
export const isRemote = (p: StorePin | null | undefined): boolean => !!p?.repo?.startsWith('remote:');
export function pinWords(p: StorePin | null): string {
  if (!p) return 'boopis won’t install an unpinned item.';
  if (isRemote(p)) return 'Not pinned to code: the service is hosted by the publisher.';
  const kind: Record<StorePin['type'], string> = { commit: 'commit', 'archive-sha256': 'archive hash', 'tree-sha256': 'folder hash', 'oci-digest': 'image digest', version: 'version' };
  return `${kind[p.type]} ${p.value}`;
}
export const scanWords = (v: StoreScanVerdict): string => ({ safe: 'Nothing found', caution: 'Needs a closer look', dangerous: 'Dangerous: it cannot be installed', 'not-scanned': 'Not checked' } as const)[v];
export const licenseWords = (l: string | null | undefined): string => (l && l.trim() ? l : 'not stated');

export function countsWords(c: StoreItem['components']): string {
  if (!c.known) return 'Not known until it is downloaded.';
  const parts: string[] = [];
  const add = (n: number, one: string, many?: string): void => { if (n) parts.push(plural(n, one, many)); };
  add(c.skills, 'skill'); add(c.commands, 'command'); add(c.agents, 'agent'); add(c.hooks, 'hook'); add(c.mcp_servers, 'server'); add(c.modules, 'module'); add(c.scripts, 'script'); add(c.python, 'Python file');
  return parts.length ? parts.join(', ') : 'Nothing but its description.';
}
function runPlace(r: StoreCodeRun): string {
  const where = { sandbox: 'in the sandbox', 'outside-sandbox': 'on this computer, outside the sandbox', 'engine-process': 'inside the engine, in every session, outside the sandbox' }[r.where];
  const what = { hook: 'Hook', 'mcp-command': 'Server', 'package-start': 'Package', script: 'Script', module: 'Module', python: 'Python' }[r.what];
  return `${what}, ${where}`;
}
export const componentWords = (c: StoreComponent): string => `${c.type.replace('-', ' ')} ${c.name}${c.detail ? ' (' + c.detail + ')' : ''}`;

/** the item's own sentence for an engine plugin, said plainly on its page and its card */
export const ENGINE_PLUGIN_NOTE = 'Python that runs in the engine in every session, outside the sandbox and your rules.';

/** a source's state in words: off (and why), being read, why it could not be read, what it holds and when it was read, or, for a
    source a read does not reach, what it is (built in; GitHub without a sign-in; empty until you add one) */
export function sourceState(s: StoreSource, now: number = Date.now(), reading?: ReadState): { word: 'off' | 'on' | 'trouble' | 'reading'; text: string } {
  if (s.enabled === false) {
    return { word: 'off', text: s.terms === 'unverified' ? 'Off until its terms are checked. ' + (s.note ?? '') : (s.note ?? 'Switched off.') };
  }
  if (reading === 'reading') return { word: 'reading', text: 'Reading it now…' };
  if (reading === 'waiting') return { word: 'reading', text: 'Waiting for its turn to be read…' };
  if (s.error) return { word: 'trouble', text: s.error };
  /* a source that was never read holds nothing yet: no count, only that it is read when the store opens */
  const n = s.items == null || (isRefreshable(s) && !s.refreshed_at) ? '' : plural(s.items, 'item') + '. ';
  if (!isRefreshable(s)) {
    if (s.fetch === 'compiled-in') return { word: 'on', text: n + 'Built into this version of boopis.' };
    if (s.fetch === 'github-api') return { word: 'on', text: 'Add a repository by its address under Add a source.' };
    return { word: 'on', text: 'Empty until you add one under Add a source.' };
  }
  return { word: 'on', text: n + (s.refreshed_at ? 'Read ' + ageWords(s.refreshed_at, now) + '.' : 'Read when the store opens.') };
}

/** the progress of a read in words: how far it is, then how it ended */
export function readingWords(r: Pick<Reading, 'running' | 'done' | 'total' | 'last'>): string {
  if (r.running) return `Reading the sources: ${r.done} of ${r.total} read…`;
  if (!r.last) return '';
  if (!r.last.failed) return r.last.total === 1 ? 'The source was read.' : `The ${r.last.total} sources were read.`;
  return r.last.failed === r.last.total ? (r.last.total === 1 ? 'The source could not be read, and its row says why.' : 'No source could be read, and each row says why.')
    : `${plural(r.last.total - r.last.failed, 'source')} read; ${r.last.failed} could not be, and ${r.last.failed === 1 ? 'its row says' : 'their rows say'} why.`;
}

/** the sentence for a failure: the host's own (a stable `hx.*` code) and never raw engine text */
export const errorText = (e: unknown): string => {
  const o = (e && typeof e === 'object' ? e : {}) as Partial<StoreError>;
  return typeof o.message === 'string' && o.message ? o.message : 'boopis could not do that.';
};
export const errorCode = (e: unknown): string => ((e && typeof e === 'object' ? (e as Partial<StoreError>).code : '') ?? '') as string;

/** the filter a screen asks for: `all` is no kind, `any` no source */
export function filterOf(kind: 'all' | StoreKind, source: string): StoreFilter {
  return { ...(kind !== 'all' ? { kind } : {}), ...(source !== 'any' ? { source } : {}) };
}
export const isFront = (f: StoreFilter, query: string): boolean => !query.trim() && Object.keys(f).length === 0;
/** why a list is out of date, and what puts it right */
export interface OutOfDate {
  /** the sentence over Browse: what is old, and why (the host's own reason when a source could not be read) */
  text: string;
  /** the cause: you are offline; a source could not be read; a source was never read; a source is older than its period */
  why: 'offline' | 'failed' | 'unread' | 'old' | 'unknown';
  /** how many sources could not be read: Sources says why for each, so the line offers to show it */
  failed: number;
}
/** `a`, `a and b`, `a, b and c`, `a, b and 2 more` */
export function listWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0] ?? ''} and ${names[1] ?? ''}`;
  if (names.length === 3) return `${names[0] ?? ''}, ${names[1] ?? ''} and ${names[2] ?? ''}`;
  return `${names[0] ?? ''}, ${names[1] ?? ''} and ${String(names.length - 2)} more`;
}
/** what a browse page says when the catalogue is old, and why: you are offline, the sources that could not be read (with the
    reason when there is one), the ones not read yet, or the ones older than their period and how old. Null when it is current.
    `sources` are the store's sources. */
export function outOfDate(b: Pick<StoreBrowse, 'offline' | 'stale' | 'refreshed_at'>, now: number = Date.now(), sources: readonly StoreSource[] = []): OutOfDate | null {
  if (b.offline) return { why: 'offline', failed: 0, text: `You are offline, and this is the last saved copy${b.refreshed_at ? ', from ' + ageWords(b.refreshed_at, now) : ''}.` };
  if (!b.stale) return null;
  const on = sources.filter((s) => s.enabled !== false && isRefreshable(s));
  const failed = on.filter((s) => s.error);
  const unread = on.filter((s) => !s.error && !s.refreshed_at);
  const old = on.filter((s) => !s.error && s.refreshed_at && isStale(s));
  const one = failed[0];
  if (failed.length === 1 && one) return { why: 'failed', failed: 1, text: one.error ? `${one.label} could not be read: ${one.error}` : `${one.label} could not be read.` };
  if (failed.length > 1) return { why: 'failed', failed: failed.length, text: `${listWords(failed.map((s) => s.label))} could not be read.` };
  const first = unread[0];
  if (unread.length === 1 && first) return { why: 'unread', failed: 0, text: `This list is out of date: ${first.label} has not been read yet.` };
  if (unread.length > 1) return { why: 'unread', failed: 0, text: `This list is out of date: ${listWords(unread.map((s) => s.label))} have not been read yet.` };
  const oldest = old.reduce<StoreSource | null>((a, s) => (!a || Date.parse(s.refreshed_at ?? '') < Date.parse(a.refreshed_at ?? '') ? s : a), null);
  if (old.length === 1 && oldest) return { why: 'old', failed: 0, text: `This list is out of date: ${oldest.label} was last read ${ageWords(oldest.refreshed_at, now)}.` };
  if (old.length > 1 && oldest) return { why: 'old', failed: 0, text: `This list is out of date: ${listWords(old.map((s) => s.label))} are due a read; the oldest was read ${ageWords(oldest.refreshed_at, now)}.` };
  return { why: 'unknown', failed: 0, text: `This list is out of date${b.refreshed_at ? ': it was read ' + ageWords(b.refreshed_at, now) : ''}.` };
}
export const freshness = (b: Pick<StoreBrowse, 'offline' | 'stale' | 'refreshed_at'>, now: number = Date.now(), sources: readonly StoreSource[] = []): string | null => outOfDate(b, now, sources)?.text ?? null;

/** the line after a read, once it has put the list right: the check that the fix worked */
export function upToDateWords(r: Pick<Reading, 'last'>): string {
  const n = r.last?.total ?? 0;
  if (!n) return '';
  return `The list is up to date: ${n === 1 ? 'the source was' : `the ${String(n)} sources were`} read just now.`;
}
/** the words on a source's badge in the progress of a read */
export const READ_BADGE = { waiting: 'Waiting', reading: 'Reading', done: 'Read', failed: 'Could not read' } as const;

/* ───────── the review card ───────── */
export interface ReviewOpts {
  /** the card is for an update: its title and what changed lead */
  update?: UpdateDiff | null;
  /** the project the scope choice offers trust for, when the session has one */
  project?: string | null;
  verified?: string | null;
}
export const repairedWords = (r: StoreRepair): string => `${plural(r.restored.length, 'item')} listed again${r.unknown.length ? `, ${String(r.unknown.length)} could not be` : ''}.`;
const HOOKS_STOP = 'Any hooks stop now, the rest from the next session.';
const mayHook = (kind: StoreKind): boolean => kind === 'plugin' || kind === 'mod';
export const goneWords = (kind: StoreKind): string => mayHook(kind) ? HOOKS_STOP : 'Gone from the next session.';
export const takenDownWords = (kind: StoreKind, reason: string, installed: boolean): string => {
  const refused = `${reason}, and it can’t be installed`;
  if (!installed) return refused + '.';
  return mayHook(kind) ? `${refused}. ${HOOKS_STOP}` : `${refused} and is off from the next session.`;
};
const effectWords = (plan: InstallPlan, update: UpdateDiff | null | undefined): string => {
  const hooks = (update?.changes ?? []).filter((c) => c.type === 'hook');
  const added = new Set(hooks.filter((c) => c.change === 'added').map((c) => c.name));
  const had = hooks.some((c) => c.change !== 'added') || plan.components.some((c) => c.type === 'hook' && !added.has(c.name));
  if (update && had) return 'Its hooks stop now, and the new version takes effect in new sessions.';
  return 'Takes effect in new sessions' + (plan.sessions_open ? ', not the ' + plural(plan.sessions_open, 'session') + ' running now.' : '.');
};
const WARN_LABEL = { strong: 'Read this first', caution: 'Take care', info: 'Note' } as const;

const findingsWords = (found: InstallPlan['scan']['findings']): string => {
  const n = new Map<string, number>();
  for (const f of found) n.set(f.text, (n.get(f.text) ?? 0) + 1);
  return [...n].map(([text, times]) => text + (times > 1 ? ' (' + String(times) + ' times)' : '')).join('; ');
};
const firstWords = (found: InstallPlan['scan']['findings']): Array<readonly [string, string?]> => {
  const at = new Map<string, Set<string>>();
  for (const f of found) { const what = /\bhas a command that deletes (~\/.+)$/.exec(f.text)?.[1]; if (what) at.set(what, (at.get(what) ?? new Set()).add(f.path ?? 'one of its files')); }
  const counts = [/^\d+ files? w\w+ not checked to the end$/, /^\d+ more findings? \w+ not shown$/].flatMap((re) => { const f = found.find((x) => re.test(x.text)); return f ? [[f.text + '.'] as const] : []; });
  return [...[...at].map(([what, files]) => ['A command in it deletes ' + what, 'In ' + [...files].join(' and ') + '.'] as const), ...counts];
};
const runsIt = (id: string, runs: number): boolean => { const m = /^run-(\d+)$/.exec(id); return !!m && Number(m[1]) <= runs; };

export function reviewOf(plan: InstallPlan, o: ReviewOpts = {}): FormReview {
  const warnings = plan.warnings.filter((w) => w.code !== 'next-session');
  if (isRemote(plan.pinned) && !warnings.some((w) => /remote|hosted/i.test(w.code + ' ' + w.text))) warnings.push({ code: 'remote-hosted', level: 'caution', text: 'This connector is a service the publisher hosts. ' + REMOTE_WORDS + ' What you approve now is its address, not its code.' });
  warnings.sort((a, b) => ['strong', 'caution', 'info'].indexOf(a.level) - ['strong', 'caution', 'info'].indexOf(b.level));
  const first: Array<readonly [string, string?]> = [...firstWords(plan.scan.findings), ...warnings.map((w) => [WARN_LABEL[w.level], w.text] as const)];
  if (o.update) {
    if (o.update.widened) first.push(['Reaches further', 'Read it all again, as it adds new code, hosts or keys.']);
    first.push(['Changes', o.update.changes.length ? o.update.changes.map((c) => `${c.change} ${c.type} ${c.name}`).join('; ') : 'No component changes.']);
  }
  return {
    first,
    allows: [
      ...plan.consent.filter((c) => !runsIt(c.id, plan.code_runs.length)).map((c) => [c.text] as const),
      ['Reaches', cap1(hostsWords(plan.hosts, o.verified))],
      ...(plan.secrets.length ? [['Keys', plan.secrets.map((s) => s.title + (s.optional ? ' (optional)' : '')).join('; ') + '. They stay on this computer.'] as const] : [])
    ],
    runs: plan.code_runs.map((r) => ({ what: runPlace(r) + (r.detail ? '. ' + cap1(r.detail) : ''), command: r.command })),
    checked: [
      [TIER_WORDS[plan.tier], TIER_TIPS[plan.tier]],
      ['Check of its files', scanWords(plan.scan.verdict) + (plan.scan.findings.length ? ': ' + findingsWords(plan.scan.findings) : '')],
      ['Version', isRemote(plan.pinned) ? pinWords(plan.pinned) : 'Fixed to the one you see here.']
    ],
    details: [
      ['Adds', plan.components.length ? plan.components.map(componentWords).join('; ') : 'Nothing but its description.'],
      ['In governed sessions', plan.governed.text],
      ['Pinned to', isRemote(plan.pinned) ? (plan.pinned.repo ?? plan.pinned.value) : pinWords(plan.pinned)],
      ['Plan hash', plan.plan_hash]
    ],
    files: plan.files_written.map((f) => f.path + '\n  ' + f.purpose)
  };
}

export function reviewSpec(plan: InstallPlan, o: ReviewOpts = {}): FormSpec {
  const properties: Record<string, import('../../data').FieldSchema> = {};
  const required: string[] = [];
  for (const s of plan.secrets) {
    properties[s.id] = { type: 'string', title: s.title, 'x-secret': true, 'x-secret-ref': 'secret://store.' + plan.item_id + '/' + s.id, ...(s.env ? { description: 'Kept on this computer and given to it as ' + s.env + '.' } : {}) };
    if (!s.optional) required.push(s.id);
  }
  if (plan.layer === 'connector' && plan.secrets.length && plan.sessions_open !== 0) {
    properties['restart'] = { type: 'string', title: 'A key means the engine restarts', enum: ['when-idle', 'now'], enumNames: ['When no turn is running', 'Now'], default: 'when-idle' };
    required.push('restart');
  }
  const strong = plan.warnings.some((w) => w.level === 'strong');
  return {
    id: 'store.review.' + plan.item_id, kind: 'connector', title: (o.update ? 'Update ' : 'Install ') + plan.title, origin: { kind: 'host' }, defer: false,
    why: `${KIND_LABEL[plan.kind]} by ${plan.publisher}${plan.version ? ', version ' + plan.version : ''}${strong ? ', with parts nobody has vouched for' : ''}.`,
    schema: { properties, required }, review: reviewOf(plan, o),
    effect: effectWords(plan, o.update), name: plan.title,
    submit: { label: o.update ? 'Update' : 'Install', hold: true }, cancel: { label: 'Back' }, receipt: (o.update ? 'Updated ' : 'Installed ') + plan.title + '. It takes effect in new sessions.'
  };
}
