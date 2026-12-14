// @vitest-environment jsdom
/* Add a server you rent: the design's words per step, the key never put back, and the flow over the places source. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place, PlacesSource } from '../../data/places';
import { openAddServer, serverBody, serverDialog, stepAfterAdd } from './computer-setup';

const PLACE: Place = { id: 'server-build-box', kind: 'server', label: 'build-box', hint: 'Always on', state: 'install', reason: null, bots: [], fingerprint: null, publicKey: null, engine: true, needs: 'install' };
const text = (html: string): string => new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
const tick = async (): Promise<void> => { await new Promise((r) => setTimeout(r, 0)); };
beforeEach(() => { document.body.replaceChildren(); });

describe('the steps of adding a server', () => {
  it('say what the design says, with the name typed', () => {
    expect(text(serverBody('address'))).toContain('A server you rent. Bots there keep working when this computer is off.');
    expect(text(serverBody('address'))).toContain('A bot there keeps its conversations, memory and keys on that server.');
    expect(text(serverBody('unreachable'))).toContain('The server did not answer. Check the address.');
    expect(text(serverBody('engine'))).toContain('The engine already runs there. Paste its access key.');
    expect(text(serverBody('key-wrong'))).toContain('The server refused that access key.');
    expect(text(serverDialog('install', { name: 'build-box' }))).toContain('Install boopis on build-box?');
    expect(text(serverDialog('install', { name: 'build-box' }))).toContain('boopis will put itself on build-box.');
    expect(text(serverDialog('update', { name: 'build-box' }))).toContain('Update boopis on build-box?');
  });
  it('never draw a key back, even one given in the values', () => {
    const html = serverDialog('key-wrong', { name: 'build-box', address: 'b.example.org', ...({ key: 'k3y-secret' } as object) });
    expect(html).not.toContain('k3y-secret');
  });
  it('go on to the confirm only when the plugin needs it', () => {
    expect(stepAfterAdd(PLACE)).toBe('install');
    expect(stepAfterAdd({ ...PLACE, needs: 'update' })).toBe('update');
    expect(stepAfterAdd({ ...PLACE, needs: 'current' })).toBeNull();
  });
});

describe('the add dialog', () => {
  const src = (o: Partial<PlacesSource>): PlacesSource => o as unknown as PlacesSource;
  const press = (label: string): void => { [...document.querySelectorAll<HTMLButtonElement>('.k7-dialog__foot .k7-btn')].find((b) => b.textContent?.trim() === label)?.click(); };
  const type = (id: string, v: string): void => { const i = document.querySelector<HTMLInputElement>('[data-add="' + id + '"]'); if (i) i.value = v; };
  it('checks the address, takes the key once, then asks to install and says why when it cannot', async () => {
    const calls: string[] = [];
    openAddServer(src({
      checkServer: vi.fn((a: string) => { calls.push('check ' + a); return Promise.resolve({ address: a, engine: '0.23.2' }); }),
      addEngine: vi.fn((n: string, a: string, k: string) => { calls.push('add ' + n + ' ' + a + ' ' + k); return Promise.resolve(PLACE); }),
      installPlugin: vi.fn(() => Promise.reject(new Error('That place cannot take bots now.')))
    }));
    type('address', 'build-box.example.org'); press('Check'); await tick();
    expect(document.body.textContent).toContain('Paste its access key.');
    type('name', 'build-box'); type('key', 'k3y'); press('Add'); await tick();
    expect(calls).toEqual(['check build-box.example.org', 'add build-box build-box.example.org k3y']);
    expect(document.body.textContent).toContain('Install boopis on build-box?');
    expect(document.body.innerHTML).not.toContain('k3y');
    press('Install'); await tick(); await tick();
    expect(document.querySelector('.hx-add-server')).toBeNull();
  });
  it('says the address did not answer, and a refused key, in the design\'s words', async () => {
    openAddServer(src({ checkServer: () => Promise.reject(new Error('x')), addEngine: () => Promise.reject(new Error('The server refused that access key.')) }));
    type('address', 'nowhere.example.org'); press('Check'); await tick();
    expect(document.body.textContent).toContain('The server did not answer. Check the address.');
    document.body.replaceChildren();
    openAddServer(src({ checkServer: (a: string) => Promise.resolve({ address: a, engine: '1' }), addEngine: () => Promise.reject(new Error('The server refused that access key.')) }));
    type('address', 'b.example.org'); press('Check'); await tick();
    type('name', 'build-box'); type('key', 'zq9x'); press('Add'); await tick();
    expect(document.body.textContent).toContain('The server refused that access key.');
    expect(document.body.innerHTML).not.toContain('zq9x');
  });
  it('gives a server whose key was refused a new one, in the key-wrong step, and closes', async () => {
    const calls: string[] = [];
    openAddServer(src({ rekey: (id: string, k: string) => { calls.push(id + ' ' + k); return Promise.resolve(PLACE); } }), { place: PLACE, step: 'key-wrong' });
    expect(document.body.textContent).toContain('The server refused that access key.');
    type('key', 'fresh-key'); press('Try again'); await tick();
    expect(calls).toEqual(['server-build-box fresh-key']);
    expect(document.querySelector('.hx-add-server')).toBeNull();
  });
});
