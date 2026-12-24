import { isMac } from './dom';

export function keyLabel(k: string): string {
  const m: Record<string, string> = { mod: isMac ? '⌘' : 'ctrl', shift: isMac ? '⇧' : 'shift', alt: isMac ? '⌥' : 'alt', enter: 'enter', esc: 'esc', up: '↑', down: '↓', left: '←', right: '→', comma: ',', period: '.', space: 'space' };
  return m[k.toLowerCase()] ?? (k.length === 1 ? k.toUpperCase() : k);
}

export const ariaKeys = (spec: string): string =>
  String(spec).split('+').map((k) => ({ mod: isMac ? 'Meta' : 'Control', shift: 'Shift', alt: 'Alt', esc: 'Escape', enter: 'Enter' } as Record<string, string>)[k.toLowerCase()] ?? k).join('+');

const KEYNAMES: Record<string, string> = isMac
  ? { mod: '⌘', shift: '⇧', alt: '⌥', ctrl: '⌃' }
  : { mod: 'ctrl', shift: 'shift', alt: 'alt', ctrl: 'ctrl' };
const KEYLABEL: Record<string, string> = { up: '↑', down: '↓', left: '←', right: '→', enter: 'enter', esc: 'esc', space: 'space', tab: 'tab', home: 'home', end: 'end', pageup: 'pgup', pagedown: 'pgdn' };

export function kbdLabel(spec: string): string {
  const parts = String(spec).split('+').map((p) => KEYNAMES[p.toLowerCase()] ?? (p.length === 1 ? p.toUpperCase() : p.toLowerCase()));
  return parts.join(isMac ? '' : ' ');
}

export function comboLabels(c: string): string[] {
  return c.split('+').map((k) => {
    const low = k.toLowerCase();
    return KEYNAMES[low] ?? KEYLABEL[low] ?? (/^f\d+$/.test(low) ? k.toUpperCase() : k.length === 1 ? k.toUpperCase() : k);
  });
}

export const letterOf = (code: string): string | null => (/^Key[A-Z]$/.test(code) ? code.slice(3).toLowerCase() : null);
