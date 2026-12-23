// @vitest-environment jsdom
/* Removing a server asks first, in the app's pattern for a removal: "Remove …?", Keep it, Remove. Only "Remove" removes, and the bots it runs come home first. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Place, PlacesSource } from '../../data';
import { store } from '../../data/store';
import { askRemove, removeDialog } from './computer-remove';
import { computerHTML, serverRow } from './computer';

const VPS: Place = { id: 'server-vps', kind: 'server', label: 'vps', hint: 'Always on', state: 'ok', reason: null, bots: [], engine: true, setUp: true };
const BOX: Place = { id: 'container', kind: 'container', label: 'This computer', hint: '', state: 'ready', reason: null, bots: [], isDefault: true };
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });
const press = (label: string): void => { [...document.querySelectorAll<HTMLElement>('.k7-dialog__foot .k7-btn')].find((b) => b.textContent?.trim() === label)?.click(); };
const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>('.hx-remove-place');

function rig() {
  const removed: [string, boolean][] = [];
  const src = { list: store<readonly Place[]>([BOX, VPS]), remove: (id: string, move: boolean) => { removed.push([id, move]); return Promise.resolve(true); } } as unknown as PlacesSource;
  return { src, removed };
}
beforeEach(() => { document.body.replaceChildren(); });

describe('removing a server', () => {
  it('says what is lost, and the bots that come back first', () => {
    const body = (p: Place): string => new DOMParser().parseFromString(removeDialog(p), 'text/html').body.textContent ?? '';
    expect(body(VPS)).toContain('Remove vps?');
    expect(body(VPS)).toContain('boopis takes off what it put there.');
    expect(body({ ...VPS, bots: ['kai'] })).toContain('Its bot comes back here first, and boopis takes off what it put there.');
    expect(body({ ...VPS, bots: ['kai', 'iris'] })).toContain('Its 2 bots come back here first, and boopis takes off what it put there.');
    const buttons = new DOMParser().parseFromString(removeDialog(VPS), 'text/html').body.querySelectorAll('.k7-dialog__foot .k7-btn');
    expect([...buttons].map((b) => b.textContent?.trim())).toEqual(['Keep it', 'Remove']);
  });
  it('removes nothing until "Remove", and nothing on "Keep it" or Escape', async () => {
    const { src, removed } = rig();
    let after = 0;
    askRemove(src, VPS, () => { after++; });
    press('Keep it');
    expect(dialog()).toBeNull();
    askRemove(src, VPS, () => { after++; });
    dialog()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog()).toBeNull();
    expect(removed).toEqual([]);
    askRemove(src, { ...VPS, bots: ['kai'] }, () => { after++; });
    press('Remove');
    await tick();
    expect(removed).toEqual([['server-vps', true]]);
    expect(after).toBe(1);
    expect(dialog()).toBeNull();
  });
  it('lists a server whose first connection stopped, with Remove only, and never as a place', () => {
    const half: Place = { id: 'server-half', kind: 'server', label: 'half', hint: '', state: 'unfinished', reason: null, bots: [], unfinished: true };
    expect(serverRow(half)).toEqual({ label: 'half', control: expect.stringContaining('Remove') as unknown as string });
    expect(serverRow(half).sub).toBeUndefined();
    expect(computerHTML([BOX, half])).toContain('half');
  });
});
