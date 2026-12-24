import { esc } from '../core/dom';
import { letters } from '../core/letters';
import { icon } from './icons';
import mapFile from '../vendor/service-marks/map.json';

export interface MarkFill { hex: string; light: string; dark: string; on?: string }
interface MarkEntry {
  id: string; name: string; svg: string; color: { light: string; dark: string; why: string }; fills?: readonly MarkFill[];
  connectors: readonly string[]; hosts: readonly string[]; packages: readonly string[]; publishers: readonly string[];
}
export interface ServiceMark { id: string; name: string; viewBox: string; body: string; light: string; dark: string; fills: readonly MarkFill[] }

const FILES = import.meta.glob('../vendor/service-marks/svg/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const ENTRIES = (mapFile as unknown as { marks: MarkEntry[] }).marks;

const fillStyle = (f: MarkFill): string => 'fill:light-dark(' + f.light + ', ' + f.dark + ')';
function parse(entry: MarkEntry): ServiceMark | null {
  const raw = FILES['../vendor/service-marks/svg/' + entry.svg];
  if (!raw) return null;
  const view = /viewBox="([^"]+)"/.exec(raw)?.[1] ?? '0 0 24 24';
  const inner = (/<svg[^>]*>([\s\S]*)<\/svg>/.exec(raw)?.[1] ?? '').replace(/<title>[\s\S]*?<\/title>/g, '').trim();
  const fills = entry.fills ?? [];
  const body = fills.length
    ? inner.replace(/ fill="#([0-9A-Fa-f]{6})"/g, (m, hex: string) => { const f = fills.find((x) => x.hex.toUpperCase() === hex.toUpperCase()); return f ? ' style="' + fillStyle(f) + '"' : m; })
    : inner.replace(/ fill="[^"]*"/g, '');
  return { id: entry.id, name: entry.name, viewBox: view, body, light: entry.color.light, dark: entry.color.dark, fills };
}
const MARKS = new Map<string, ServiceMark>();
for (const e of ENTRIES) { const m = parse(e); if (m) MARKS.set(e.id, m); }

export function connectorKey(name: string): string {
  const base = name.trim().toLowerCase().replace(/^boopis:/, '').replace(/^@[^/]+\//, '');
  const words = base.split(/[^a-z0-9]+/).filter((w) => w && w !== 'mcp' && w !== 'server');
  return words.join('');
}
const CONNECTOR_KEYS = new Map<string, ReadonlySet<string>>(ENTRIES.map((e) => [e.id, new Set(e.connectors.map(connectorKey))]));

export const serviceMarks = (): ServiceMark[] => [...MARKS.values()];
export const serviceMark = (id: string): ServiceMark | null => MARKS.get(id) ?? null;

export interface ItemRef {
  name: string;
  kind?: string | undefined;
  collection?: string | null | undefined;
  url?: string | null | undefined; command?: string | null | undefined; args?: readonly string[] | undefined;
  homepage?: string | null | undefined;
  publisher?: string | null | undefined; proven?: boolean | undefined;
}

const hostOf = (u: string | null | undefined): string => {
  if (!u) return '';
  try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
};
export function packageOf(arg: string): string {
  const a = arg.trim();
  if (!a || a.startsWith('-')) return '';
  if (a.startsWith('@')) { const at = a.indexOf('@', 1); return at > 0 ? a.slice(0, at) : a; }
  const at = a.indexOf('@'); const base = at > 0 ? a.slice(0, at) : a;
  const slash = base.lastIndexOf('/'), colon = base.lastIndexOf(':');
  return colon > slash ? base.slice(0, colon) : base;
}

export function serviceMarkOf(ref: ItemRef): ServiceMark | null {
  if (ref.kind && ref.kind !== 'connector') return null;
  const coll = connectorKey(ref.collection ?? '');
  const urlHost = hostOf(ref.url), homeHost = hostOf(ref.homepage);
  const pkgs = [ref.command ?? '', ...(ref.args ?? [])].map(packageOf).filter(Boolean);
  for (const e of ENTRIES) {
    if (urlHost && e.hosts.includes(urlHost)) return MARKS.get(e.id) ?? null;
    if (pkgs.some((p) => e.packages.includes(p))) return MARKS.get(e.id) ?? null;
  }
  for (const e of ENTRIES) {
    if (coll && CONNECTOR_KEYS.get(e.id)?.has(coll)) return MARKS.get(e.id) ?? null;
    if (homeHost && e.hosts.includes(homeHost)) return MARKS.get(e.id) ?? null;
  }
  return null;
}

export function publisherMarkOf(publisher: string | null | undefined): ServiceMark | null {
  const p = (publisher ?? '').trim().toLowerCase();
  if (!p) return null;
  const e = ENTRIES.find((x) => x.publishers.some((n) => n.toLowerCase() === p));
  return e ? MARKS.get(e.id) ?? null : null;
}

export function tileMarkOf(ref: ItemRef): { mark: ServiceMark; of: 'service' | 'publisher' } | null {
  const s = serviceMarkOf(ref);
  if (s) return { mark: s, of: 'service' };
  if (ref.kind && ref.kind !== 'connector' && ref.proven) { const p = publisherMarkOf(ref.publisher); if (p) return { mark: p, of: 'publisher' }; }
  return null;
}

export { monogram } from '../core/letters';

const paint = (c: string): string => (c === 'ink' || c === 'own' ? 'var(--text)' : esc(c));
const svgOf = (m: ServiceMark, cls: string): string =>
  '<svg class="' + cls + '" viewBox="' + esc(m.viewBox) + '" fill="currentColor" data-brand style="--mk-l:' + paint(m.light) + ';--mk-d:' + paint(m.dark) + '" aria-hidden="true" focusable="false">' + m.body + '</svg>';

export function brandMarkHTML(ref: ItemRef): string | null {
  const t = tileMarkOf(ref);
  return t ? svgOf(t.mark, 'k7-brandmark').replace('<svg ', '<svg data-mark="' + esc(t.mark.id) + '" data-mark-of="' + t.of + '" ') : null;
}

export function itemTile(ref: ItemRef, letterName?: string): { markHTML: string } | { markText: string } {
  if (ref.kind === 'mod') return { markHTML: icon('mod') };
  const m = brandMarkHTML(ref);
  return m ? { markHTML: m } : { markText: letters(letterName ?? ref.name) };
}
