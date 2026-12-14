// @vitest-environment jsdom
/* Changing where bots work asks once whether the bots on the old place move too: the lead's words, "Move them" moves, "Keep them" does not. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place, PlacesSource } from '../../data';
import { store } from '../../data/store';
import { changeDefault, moveDialog } from './computer-move';

const BOX: Place = { id: 'container', kind: 'container', label: 'This computer', hint: '', state: 'ready', reason: null, bots: [], fingerprint: null, publicKey: null, isDefault: true };
const HERE: Place = { id: 'here', kind: 'here', label: 'Directly on this computer', hint: '', state: 'ready', reason: null, bots: [], fingerprint: null, publicKey: null, hidden: true };
const BUILD: Place = { id: 'server-build-box', kind: 'server', label: 'build-box', hint: '', state: 'ok', reason: null, bots: [], fingerprint: null, publicKey: null };
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

function rig(names: readonly string[], now: Place[] = [BOX, HERE, BUILD]) {
  const list = store<readonly Place[]>(now);
  const log = { asked: [] as string[], moved: [] as string[][], set: [] as string[] };
  const src = {
    list,
    botsOn: (p: string) => { log.asked.push(p); return Promise.resolve(names); },
    setDefault: (id: string) => { log.set.push(id); list.set(list.get().map((p) => ({ ...p, isDefault: p.id === id }))); return Promise.resolve(); },
    moveBots: (f: string, t: string) => { log.moved.push([f, t]); return Promise.resolve(); }
  } as unknown as PlacesSource;
  return { src, log };
}
const dialog = (): HTMLElement | null => document.querySelector<HTMLElement>('.hx-move-bots');
const press = (label: string): void => { [...document.querySelectorAll<HTMLElement>('.k7-dialog__foot .k7-btn')].find((b) => b.textContent?.trim() === label)?.click(); };
beforeEach(() => { document.body.replaceChildren(); });

describe('the question when the default changes', () => {
  it('says the lead\'s words, plural and singular', () => {
    const many = new DOMParser().parseFromString(moveDialog(3, 'This computer', 'build-box'), 'text/html').body;
    expect(many.textContent).toContain('Move your bots too?');
    expect(many.textContent).toContain('3 bots work on This computer. Move them to build-box? They switch at their next conversation.');
    expect([...many.querySelectorAll('.k7-dialog__foot .k7-btn')].map((b) => b.textContent?.trim())).toEqual(['Keep them', 'Move them']);
    const one = new DOMParser().parseFromString(moveDialog(1, 'This computer', 'build-box'), 'text/html').body;
    expect(one.textContent).toContain('1 bot works on This computer. Move it to build-box? It switches at its next conversation.');
    expect([...one.querySelectorAll('.k7-dialog__foot .k7-btn')].map((b) => b.textContent?.trim())).toEqual(['Keep it', 'Move it']);
  });
  it('asks once, after the change, and moves the bots only on "Move them"', async () => {
    const { src, log } = rig(['iris', 'kai']);
    await changeDefault(src, 'server-build-box');
    expect(log.asked).toEqual(['container']);
    expect(log.set).toEqual(['server-build-box']);
    expect(dialog()?.textContent).toContain('2 bots work on This computer. Move them to build-box?');
    expect(log.moved).toEqual([]);
    press('Move them');
    await tick();
    expect(log.moved).toEqual([['container', 'server-build-box']]);
    expect(dialog()).toBeNull();
  });
  it('moves nothing on "Keep them", nor on Escape or the close', async () => {
    for (const leave of [() => { press('Keep them'); }, () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); }, () => { document.querySelector<HTMLElement>('[data-dialog-close]')?.click(); }]) {
      document.body.replaceChildren();
      const { src, log } = rig(['iris', 'kai']);
      await changeDefault(src, 'server-build-box');
      leave();
      await tick();
      expect(dialog()).toBeNull();
      expect(log.moved).toEqual([]);
    }
  });
  it('does not ask when no bot works on the old place, or the default did not change', async () => {
    const none = rig([]);
    await changeDefault(none.src, 'server-build-box');
    expect(dialog()).toBeNull();
    const same = rig(['iris']);
    await changeDefault(same.src, 'container');
    expect(dialog()).toBeNull();
  });
  it('names the one without containers as a phrase, and the singular when one bot works there', async () => {
    const { src } = rig(['iris'], [{ ...BOX, isDefault: false }, { ...HERE, isDefault: true }, BUILD]);
    await changeDefault(src, 'container');
    expect(dialog()?.textContent).toContain('1 bot works on this computer without containers. Move it to This computer? It switches at its next conversation.');
  });
  it('says why in a notice when the host could not move them, and closes', async () => {
    const { src } = rig(['iris']);
    src.moveBots = vi.fn(() => Promise.reject(new Error('The server could not be reached.')));
    await changeDefault(src, 'server-build-box');
    press('Move it');
    await tick();
    expect(dialog()).toBeNull();
  });
});
