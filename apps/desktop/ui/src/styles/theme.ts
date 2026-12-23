import { emit } from '../core/bus';
import { KEYS, readJSON, writeJSON } from '../core/settings';
import type { StoreKey } from '../core/settings';
import { composite, hexOf, lum, ratio } from './colour';

const root = document.documentElement;
const HEX = /^#[0-9a-f]{6}$/i;

export type ThemeId = 'dark' | 'light';

export const COLOURS: Readonly<Record<string, string>> = {
  '--brass': 'accent', '--red': 'attention', '--red-text': 'attention text',
  '--bg-1': 'frame', '--bg-2': 'ground', '--bg-3': 'raised', '--bg-0': 'inset', '--bg-4': 'pressed', '--chip': 'code chips',
  '--text': 'text', '--text-strong': 'strong text', '--text-dim': 'secondary text', '--text-quiet': 'meta text', '--text-faint': 'faint',
  '--icon': 'icons', '--icon-quiet': 'window controls', '--icon-off': 'disabled icons',
  '--selected': 'selected fill', '--text-on-light': 'text on the selected fill',
  '--ok': 'success', '--warn': 'warning', '--add': 'added lines', '--del': 'removed lines'
};
export const EDITABLE: readonly string[] = Object.keys(COLOURS);

export interface Theme { theme: ThemeId; colors: Record<string, string> }
const blank = (theme: ThemeId = 'dark'): Theme => ({ theme, colors: {} });

export function sanitize(t: unknown): Theme | null {
  if (!t || typeof t !== 'object') return null;
  const o = t as Record<string, unknown>;
  const out = blank(o['theme'] === 'light' || (o['theme'] === undefined && o['preset'] === 'bone') ? 'light' : 'dark');
  const cols = o['colors'] && typeof o['colors'] === 'object' ? (o['colors'] as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(cols)) {
    const key = k.startsWith('--') ? k : '--' + k;
    if (EDITABLE.includes(key) && HEX.test(String(v))) out.colors[key] = String(v).toLowerCase();
  }
  return out;
}

const FLOOR = 4.5;
const TINTS: Readonly<Record<string, readonly [mix: string, alpha: number]>> = { '--current': ['--text', 0.085], '--red-soft': ['--red', 0.14] };
const tintOf = (spec: string): { mix: string; alpha: number; under: string } | null => {
  const [top, under] = spec.split('@'), t = top && under ? TINTS[top] : undefined;
  return t && under ? { mix: t[0], alpha: t[1], under } : null;
};
export const GUARD_PAIRS: readonly (readonly [fg: string, bg: string])[] = [
  ['--text', '--bg-1'], ['--text', '--bg-2'], ['--text', '--bg-3'], ['--text', '--bg-0'],
  ['--text-dim', '--bg-1'], ['--text-dim', '--bg-2'], ['--text-dim', '--bg-3'],
  ['--text-quiet', '--bg-1'], ['--text-quiet', '--bg-2'], ['--text-quiet', '--bg-3'], ['--text-quiet', '--bg-0'],
  ['--text', '--current@--bg-1'], ['--text-quiet', '--current@--bg-1'],
  ['--text', '--chip'], ['--text-dim', '--bg-4'], ['--text-on-light', '--selected'],
  ['--red-text', '--bg-2'], ['--red-text', '--bg-0'], ['--red-text', '--bg-1'], ['--red-text', '--current@--bg-1'],
  ['--red-text', '--red-soft@--bg-2'], ['--text', '--red-soft@--bg-2'],
  ['--add', '--bg-1'], ['--del', '--bg-1'],
  ['--text-strong', '--bg-0'], ['--text-strong', '--bg-1'], ['--text-strong', '--bg-2'], ['--text-strong', '--bg-3']
];
export const GUARD_LABELS: Readonly<Record<string, string>> = {
  '--text': 'text on surface', '--text-strong': 'strong text', '--text-dim': 'dim text', '--text-quiet': 'quiet text', '--text-on-light': 'text on the selected fill',
  '--red-text': 'attention text', '--red': 'attention', '--add': 'added lines', '--del': 'removed lines',
  '--bg-0': 'inset cards', '--bg-1': 'the frame', '--bg-2': 'the ground', '--bg-3': 'raised surfaces', '--bg-4': 'pressed surfaces', '--chip': 'code chips', '--selected': 'the selected fill'
};
const GUARD_ORDER = Object.keys(GUARD_LABELS);
export interface Skipped { token: string; label: string }
export interface Guarded { applied: Record<string, string>; skipped: Skipped[] }
export const skippedSentence = (skipped: readonly Skipped[]): string | null =>
  skipped.length ? 'Skipped ' + skipped.length + (skipped.length === 1 ? ' colour' : ' colours') + ' that would make text hard to read: ' + skipped.map((x) => x.label).join(', ') + '.' : null;
const rgbOf = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const partsOf = (spec: string): readonly string[] => { const t = tintOf(spec); return t ? [t.mix, t.under] : [spec]; };
export function guardColors(patch: Readonly<Record<string, string>>, base: (token: string) => string | null): Guarded {
  const kept: Record<string, string> = { ...patch };
  const gone: string[] = [];
  const value = (t: string): string | null => kept[t] ?? base(t);
  const resolve = (spec: string): string | null => {
    const t = tintOf(spec);
    if (!t) return value(spec);
    const top = value(t.mix), under = value(t.under);
    return top && under ? composite([...rgbOf(top), t.alpha], [...rgbOf(under), 1]) : null;
  };
  for (;;) {
    let blame: string | null = null;
    for (const [fg, bg] of GUARD_PAIRS) {
      const a = resolve(fg), b = resolve(bg);
      if (!a || !b || ratio(a, b) >= FLOOR - 0.005) continue;
      blame = [...partsOf(fg), ...partsOf(bg)].find((t) => t in kept) ?? null;
      if (blame) break;
    }
    if (!blame) break;
    delete kept[blame]; gone.push(blame);
  }
  const order = (t: string): number => { const i = GUARD_ORDER.indexOf(t); return i < 0 ? GUARD_ORDER.length : i; };
  return { applied: kept, skipped: gone.sort((a, b) => order(a) - order(b)).map((token) => ({ token, label: GUARD_LABELS[token] ?? token })) };
}

let theme: Theme = sanitize(readJSON(KEYS.theme)) ?? blank();
let held: Theme | null = null;
let applied: string[] = [];

const copy = (t: Theme): Theme => ({ theme: t.theme, colors: { ...t.colors } });
const save = (key: StoreKey): void => { writeJSON(key, { theme: theme.theme, colors: theme.colors }); };
const guard = (colors: Record<string, string>): Guarded => guardColors(sanitize({ colors })?.colors ?? {}, (t) => { try { return hexOf(t); } catch { return null; } });

function apply(quiet?: boolean): void {
  root.setAttribute('data-hx-theme', theme.theme);
  for (const k of applied) root.style.removeProperty(k);
  applied = Object.keys(theme.colors);
  for (const [k, v] of Object.entries(theme.colors)) root.style.setProperty(k, v);
  const scheme = lum(hexOf('--bg-2')) > 0.4 ? 'light' : 'dark';
  root.style.setProperty('color-scheme', scheme);
  root.setAttribute('data-hx-scheme', scheme);
  if (!held) save(KEYS.theme);
  if (!quiet) emit('hx:theme', { scheme, from: 'app' });
}

export const themeApi = {
  get: (): Theme => copy(held ?? theme),
  previewing: (): boolean => held !== null,
  scheme: (): ThemeId => (root.getAttribute('data-hx-scheme') === 'light' ? 'light' : 'dark'),
  use(id: ThemeId): void { themeApi.endPreview(false); theme = blank(id); apply(); },
  toggle(): void {
    if (themeApi.scheme() === 'dark') { save(KEYS.lastDark); themeApi.use('light'); return; }
    const back = sanitize(readJSON(KEYS.lastDark));
    if (!back) { themeApi.use('dark'); return; }
    themeApi.endPreview(false);
    theme = blank(back.theme); apply(true);
    theme.colors = Object.fromEntries(Object.entries(back.colors).filter(([k, v]) => v !== hexOf(k)));
    apply();
  },
  preview(patch: { colors?: Record<string, string> }): Guarded {
    const showing = held !== null;
    held ??= copy(theme);
    theme = copy(held);
    if (showing) apply(true);
    const guarded = guard(patch.colors ?? {});
    Object.assign(theme.colors, guarded.applied);
    apply();
    emit('hx:theme-preview', { previewing: true });
    return guarded;
  },
  keep(colors: Record<string, string>): Guarded {
    themeApi.endPreview(false);
    const guarded = guard(colors);
    if (Object.keys(guarded.applied).length) { Object.assign(theme.colors, guarded.applied); apply(); }
    return guarded;
  },
  endPreview(commit: boolean): boolean {
    if (!held) return false;
    if (!commit) theme = held;
    held = null;
    apply();
    emit('hx:theme-preview', { previewing: false });
    return true;
  }
};

apply(true);
