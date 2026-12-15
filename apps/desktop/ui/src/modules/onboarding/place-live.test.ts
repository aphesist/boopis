// @vitest-environment jsdom
/* The bots built while their computer is still being set up (the owner's pass, 15 December: neither line showed in the real app): the
   chat reads the host's own `places_list` JSON (places/view.rs) through the live places source, at the three moments that matter. */
import { describe, expect, it, vi } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import type { DataProvider } from '../../data';
import { placesSource } from '../../host/live/places';
import type { PlacesDeps } from '../../host/live/places';
import { boardFirstRunBots } from '../../lab/board-fixtures';
import { botsAt, mountBotsPart } from './bots';
import { S } from './chat-state';
import { writeLedger } from './ledger';

const tick = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));
/* This computer as places_list says it: the image arriving, kai waiting; then ready and kai moved; or ready and kai's move failed */
const box = (state: string, waiting: string[], moveFailed: string[], bots: string[]): unknown => ({ id: 'container', kind: 'container', label: 'This computer', hint: 'Uses your own computer\'s power.',
  recommended: true, image: 'nousresearch/hermes-sandbox:desktop', bots, state, runtime: 'Docker', default: false, waiting, move_failed: moveFailed });
const here = { id: 'here', kind: 'here', label: 'Directly on this computer', hint: '', state: 'ready', bots: ['boopis', 'kai'], hidden: true, default: true, waiting: [], move_failed: [] };
function live(): { now: (v: unknown[]) => void; changed: () => void; reads: () => number } {
  let rows: unknown[] = [box('downloading', [], [], [])], fire: () => void = () => undefined, reads = 0;
  const d = { list: () => { reads++; return Promise.resolve(rows); }, onChanged: (cb: () => void) => { fire = cb; return () => undefined; },
    botState: () => Promise.resolve({ bot: { place: 'here', uses_default: false, waiting_for: 'container', move_failed: 'hx.places.not_found' }, default: 'here' }) } as unknown as PlacesDeps;
  const places = placesSource(d), base = boardFirstRunBots(false)(createMockProvider()) as DataProvider & { onboarding: NonNullable<DataProvider['onboarding']> };
  setProvider({ ...base, places, onboarding: { ...base.onboarding, setup: { get: () => null, subscribe: () => () => undefined } as never } });
  return { now: (v) => { rows = v; }, changed: () => { fire(); }, reads: () => reads };
}
async function built(h: ReturnType<typeof live>): Promise<HTMLElement> {
  localStorage.clear(); writeLedger({ sessions: 'done', bots: 'todo' });
  botsAt('team', { you: 'root', name: 'root', goals: ['Code and reviews'], plan: null }); S.placeId = 'container';
  const el = document.createElement('div'); document.body.replaceChildren(el);
  mountBotsPart(el, { ask: () => undefined, redraw: () => undefined }); await tick(120);
  /* the host recorded kai as waiting during the apply, and sent no place event for it: the chat reads the list again when the build ends */
  h.now([box('downloading', ['kai'], [], []), here]);
  el.querySelector('[data-ob="team"] [data-value="build"]')?.dispatchEvent(new CustomEvent('ui:commit', { bubbles: true }));
  await vi.waitFor(() => { expect(el.textContent).toContain(' are ready.'); }, { timeout: 4000 });
  return el;
}
describe('scene: bots that wait for their computer, as the host lists them', { timeout: 20000 }, () => {
  it('waiting: the bot says they work here for now; moved (the host\'s event): one quiet line, said once', async () => {
    const h = live(), el = await built(h);
    expect(el.textContent).toContain('on this computer for now and move to their container once it’s ready.');
    h.now([box('ready', [], [], ['kai']), here]); h.changed(); await tick(120);
    expect(el.textContent).toContain('moved to their container.');
    h.changed(); await tick(120);
    expect(el.textContent?.split('moved to their container.').length, 'said once').toBe(2);
  });
  it('move failed (the host\'s event): still here, why in the catalog\'s words, said once; no "moved"', async () => {
    const h = live(), el = await built(h);
    h.now([box('ready', ['kai'], ['kai'], []), here]); h.changed(); await tick(150);
    h.changed(); await tick(150);
    expect(el.textContent?.split('still on this computer: That place is not here any more.').length).toBe(2);
    expect(el.textContent).not.toContain('moved to');
  });
});
