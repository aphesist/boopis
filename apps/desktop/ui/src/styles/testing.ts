import { readFileSync } from 'node:fs';
import type { ThemeId } from './theme';

const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const HEX = /^#[0-9a-f]{6}$/i;
const block = (head: string): Record<string, string> => {
  const at = tokens.indexOf(head);
  if (at < 0) throw new Error('tokens.css has no block ' + head);
  const body = tokens.slice(at + head.length, tokens.indexOf('\n}', at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;/]+?)\s*;/gim)) if (HEX.test(m[2] ?? '')) out[m[1] ?? ''] = (m[2] ?? '').toLowerCase();
  return out;
};

export const themeTokens = (id: ThemeId): Record<string, string> => ({ ...block(':root {'), ...(id === 'light' ? block(':root[data-hx-theme="light"] {') : {}) });

export function installThemes(): () => void {
  const style = document.createElement('style');
  const rule = (sel: string, id: ThemeId): string => sel + ' { ' + Object.entries(themeTokens(id)).map(([k, v]) => k + ': ' + v + ';').join(' ') + ' }';
  style.textContent = rule(':root', 'dark') + '\n' + rule(':root[data-hx-theme="light"]', 'light');
  document.head.append(style);
  return () => { style.remove(); };
}
