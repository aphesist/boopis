import { esc } from '../../core/dom';
import { modelMark } from '@boopis/ui';
import { data } from '../../data';
import type { Origin } from '../../data';
import type { Data } from './types';

export const cap = (s: unknown): string => { const t = String(s == null ? '' : s); return /^boopis\b/.test(t) ? t : t.charAt(0).toUpperCase() + t.slice(1); };
export const parts = (s: unknown): string[] => (Array.isArray(s) ? s.map(String) : String(s == null ? '' : s).split(/\s+·\s+/)).map((x) => x.trim()).filter(Boolean);
const botList = () => data().bots.snapshot().bots;
export const bot = (id: string | undefined): ReturnType<typeof botList>[number] | undefined => (id ? botList().find((b) => b.id === id || b.name === id) : undefined);
const asker = (m: string | undefined): string => modelMark.last(m) || String(m || '');

export type KnownOrigin =
  | { kind: 'teammate'; ids: readonly string[]; via: string | null }
  | { kind: 'agent'; model: string; route?: string | undefined }
  | { kind: 'plugin' | 'hermes' | 'host' }
  | { kind: 'mcp'; server?: string | undefined; trust?: string | undefined }
  | { kind: 'mod'; plugin: string };

export function originOf(d: Data): KnownOrigin | null {
  const o = d.origin as Origin | undefined;
  if (o && o.kind) {
    if (o.kind === 'teammate') {
      const ids = (o.ids ?? (o.id ? [o.id] : [])).filter((x) => bot(x));
      return ids.length ? { kind: 'teammate', ids, via: o.via && bot(o.via) ? o.via : null } : null;
    }
    return o.kind === 'agent' ? { ...o, model: asker(o.model), route: o.model } : o;
  }
  if (d.from && bot(d.from)) return { kind: 'teammate', ids: [d.from], via: d.via && bot(d.via) ? d.via : null };
  if (d.model) return { kind: 'agent', model: asker(d.model), route: d.model };
  return null;
}
const nameOf = (id: string): string => bot(id)?.name ?? id;
export const namesText = (ids: readonly string[]): string => { const n = ids.map(nameOf); return n.length < 3 ? n.join(' and ') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; };
export function diffWell(diff: string, file?: string): string {
  return '<div class="cd-well cd-diff" role="group" aria-label="' + esc('Changes to ' + (file || 'the config')) + '">' + (file ? '<div class="cd-diff__file">' + esc(file) + '</div>' : '') +
    diff.split('\n').map((l) => '<div class="cd-diff__l"' + (/^\+/.test(l) ? ' data-d="add"' : /^-/.test(l) ? ' data-d="del"' : '') + '><span aria-hidden="true">' + esc(l.charAt(0) === '+' || l.charAt(0) === '-' ? l.charAt(0) : ' ') + '</span>' +
      '<span class="ui-sr">' + (/^\+/.test(l) ? 'added: ' : /^-/.test(l) ? 'removed: ' : '') + '</span>' + esc(l.replace(/^[+\- ]/, '')) + '</div>').join('') + '</div>';
}
export function expiryText(left: number, short: boolean): string {
  if (left <= 0) return short ? 'now' : 'Expires now';
  const s = Math.ceil(left / 1000);
  const v = s >= 90 ? Math.ceil(s / 60) + ' min' : s + ' s';
  return short ? v : 'Expires in ' + v;
}
