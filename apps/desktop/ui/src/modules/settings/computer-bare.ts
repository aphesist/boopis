/* The bare server's half of the add dialog (stories 6b, 6f, 6d, 6k, 6g, 6h): the key it shows, the key and user, the test, the admin
   password once for Set it up, and the setup's rows. The password is read from its field, cleared at once and kept by nothing here. */
import { kit } from '@boopis/ui';
import type { Place, PlacesSource } from '../../data/places';
import type { ServerStep, ServerValues } from './computer-setup';
import { said } from './rows';

export interface Ctl {
  vals: ServerValues;
  /** `keep`: the step's own watcher goes on (the setup's rows) */
  draw(step: ServerStep, keep?: boolean): void;
  read(id: string): string;
  /** empty a field, so what was typed in it is nowhere */
  clear(id: string): void;
  close(): void;
  busy(b: HTMLButtonElement, on: boolean): void;
  /** how to stop what the step started (the setup's polling), until the next step is drawn */
  watch(end: () => void): void;
}

const POLL_MS = 1000;
const REFUSED = 'The server refused the key.';

export function bareFlow(src: PlacesSource, c: Ctl): { look(address: string): void; press(step: ServerStep, label: string, b: HTMLButtonElement): boolean; pick(step: ServerStep, mode: 'make' | 'file'): void } {
  const v = c.vals;
  let host = '', port = 22, id: string | null = null;
  const typed = (): void => {
    for (const [k, f] of [['name', 'name'], ['port', 'port'], ['user', 'user'], ['keypath', 'keyPath']] as const) { const x = c.read(k); if (x || k === 'keypath') v[f] = x; }
  };
  const poll = (): void => {
    let last = -1, done = false;
    const timer = setInterval(() => {
      void src.setupState(id ?? '').then((st) => {
        if (st.state === 'done') { if (!done) { done = true; void (async () => src.serverBots(id ?? ''))().catch((): string[] => []).then((bots) => { v.bots = bots; c.draw('added'); }); } }
        else if (st.state === 'failed') c.draw('admin');
        else if (st.state === 'running' && st.done !== last) { last = st.done; v.setup = st; c.draw('setting-up', true); }
      }, () => undefined);
    }, POLL_MS);
    c.watch(() => { clearInterval(timer); });
  };
  const back = (): void => {
    const gone = id; id = null; v.locked = false;
    if (gone) void src.remove(gone, false).catch(() => undefined);
  };
  const test = (b: HTMLButtonElement): void => {
    typed();
    if (!v.name?.trim() || !v.user?.trim()) { kit.notify('Give it a name and a user.'); return; }
    c.busy(b, true);
    const added: Promise<Place> = id ? Promise.resolve({ id } as Place) : src.addSsh({ name: v.name.trim(), host, port: Number(v.port) || port, user: v.user.trim(), keyPath: v.mode === 'file' ? (v.keyPath ?? '') : null, fingerprint: v.fingerprint ?? '' });
    added.then((p) => { id = p.id; v.locked = true; return src.test(p.id); }).then((p) => {
      if (p.state === 'ok') { delete v.error; c.draw('admin'); return; }
      v.error = !p.reason || p.reason === REFUSED ? `The server refused the key. Put it on the server for ${v.user ?? 'that user'}, then test again.` : p.reason;
      c.draw('refused');
    }, (e: unknown) => { kit.notify(said(e)); c.busy(b, false); });
  };
  return {
    /** the address has no engine: does a server answer with a key? */
    look(address) {
      void (src.hostKey ? src.hostKey(address) : Promise.reject(new Error('no key'))).then((k) => { host = k.host; port = k.port; v.fingerprint = k.fingerprint; v.port = String(k.port); c.draw('trust'); }, () => { c.draw('unreachable'); });
    },
    press(step, label, b) {
      if (step === 'trust' && label === 'Trust and continue') {
        c.busy(b, true);
        void src.newKey().then((pub) => { v.pub = pub; v.mode = 'make'; c.draw('empty'); }, (e: unknown) => { kit.notify(said(e)); c.busy(b, false); });
        return true;
      }
      if ((step === 'empty' || step === 'refused') && (label === 'Test' || label === 'Test again')) { test(b); return true; }
      if ((step === 'empty' || step === 'refused') && label === 'Back') { back(); c.draw('address'); return true; }
      if (step === 'admin' && label === 'Back') { c.draw('empty'); return true; }
      if (step === 'admin' && label === 'Set it up' && id) {
        const password = c.read('admin');
        c.clear('admin');
        if (!password) return true;
        c.busy(b, true);
        v.setup = { state: 'running', stage: 'engine', done: 0, total: 3 };
        src.setUp(id, password).then(() => { c.draw('setting-up'); poll(); }, (e: unknown) => { kit.notify(said(e)); c.busy(b, false); });
        return true;
      }
      if (step === 'setting-up' && label === 'Cancel') { if (id) void src.cancelSetup(id).catch(() => undefined); c.close(); return true; }
      if (step === 'added' && label === 'Done') { c.close(); return true; }
      return false;
    },
    pick(step, mode) { if (step === 'empty' || step === 'refused') { typed(); v.mode = mode; delete v.error; c.draw('empty'); } }
  };
}
