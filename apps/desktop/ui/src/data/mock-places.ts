import type { LendState, PairState, Place, PlacesSource, SetupState } from './places';
import { store } from './store';

const HERE: Place = { id: 'here', kind: 'here', label: 'Directly on this computer', hint: 'No container.', state: 'ready', reason: null, bots: [], hidden: true };
const BOX: Place = { id: 'container', kind: 'container', label: 'This computer', hint: 'A container for each bot.', state: 'ready', reason: null, bots: ['kai'], recommended: true, isDefault: true, runtime: 'Docker' };
const RENTED: Place = { id: 'server-1', kind: 'server', label: 'studio.example.test', hint: 'Always on', state: 'ok', reason: null, bots: ['nina'], host: 'studio.example.test', port: 22, user: 'root', setUp: true, engine: true, needs: 'update' };
const ROWS = 3;

export function createMockPlaces(): PlacesSource {
  const list = store<readonly Place[]>([HERE, BOX, RENTED]);
  const patch = (id: string, v: Partial<Place>): void => { list.set(list.get().map((p) => (p.id === id ? { ...p, ...v } : p))); };
  const one = (id: string): Place => { const p = list.get().find((x) => x.id === id); if (!p) throw new Error('That place is gone.'); return p; };
  let done = 0, lending = false, paired: PairState = { step: 'idle', code: null }, answer: ((yes: boolean) => void) | null = null;
  const lend = (open: boolean): LendState => ({ on: lending, open, code: null, peer: null, ended: 0, paired: null, port: null, ssh: '', offers: { wake: true, docker: false } });
  const running = (): SetupState => ({ state: done >= ROWS ? 'done' : 'running', stage: null, done: Math.min(done, ROWS), total: ROWS, reason: null });
  const botPlace = () => Promise.resolve({ default: 'container', runtime: 'Docker', place: 'container', usesDefault: true, project: null });
  return {
    list,
    refresh: () => Promise.resolve(),
    connect(address, opts) {
      const id = 'server-' + address;
      if (!opts?.password && !opts?.keyFile) return Promise.resolve({ id, step: 'password' });
      done = 0;
      return Promise.resolve({ id, step: 'working' });
    },
    setupState() { done++; return Promise.resolve(running()); },
    cancelSetup: () => Promise.resolve(),
    serverRoster: () => Promise.resolve({ profiles: [], bots: [] }),
    serverBots: () => Promise.resolve(['Iris']),
    installPlugin(id) { patch(id, { needs: 'current' }); return Promise.resolve(); },
    test: (id) => Promise.resolve(one(id)),
    remove(id) { list.set(list.get().filter((p) => p.id !== id)); return Promise.resolve(true); },
    setBotPlace: () => Promise.resolve(),
    setDefault(id) { list.set(list.get().map((p) => ({ ...p, isDefault: p.id === id }))); return Promise.resolve(); },
    botsOn: (id) => Promise.resolve(list.get().find((p) => p.id === id)?.bots ?? []),
    moveBots(from, to) { const bots = one(from).bots; patch(from, { bots: [] }); patch(to, { bots: [...one(to).bots, ...bots] }); return Promise.resolve(); },
    installRuntime: () => Promise.resolve(),
    checkRuntime: () => Promise.resolve(),
    discover: () => Promise.resolve([]),
    pair(address, name) {
      paired = { step: 'code', code: '418207' };
      return new Promise((ok, no) => {
        answer = (yes) => {
          paired = { step: 'idle', code: null }; answer = null;
          if (!yes) { no(new Error('The codes did not match.')); return; }
          const p: Place = { id: 'yours-1', kind: 'server', label: name ?? address ?? 'Your computer', hint: 'Paired by a code', state: 'ok', reason: null, bots: [], yours: true, power: 'awake', awake: true, canWake: true };
          list.set([...list.get(), p]); ok(p);
        };
      });
    },
    pairing(action) { if (action === 'yes') answer?.(true); else if (action !== 'state') answer?.(false); return Promise.resolve(paired); },
    lend(action) { if (action === 'open') lending = true; if (action === 'off') lending = false; return Promise.resolve(lend(action === 'open')); },
    wake: (id) => Promise.resolve(one(id)),
    tailnet: () => Promise.resolve([]),
    botState: botPlace,
    useDefault: botPlace,
    setProject: botPlace
  };
}
