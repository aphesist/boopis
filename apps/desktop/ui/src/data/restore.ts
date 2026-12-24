import type { BotsSource } from './provider';

export type Restored = { ok: true; name: string } | { ok: false; name: string; message: string };

export async function restoreBot(source: BotsSource, id: string): Promise<Restored> {
  const name = source.archived.get().find((a) => a.id === id)?.was ?? id;
  try {
    await source.restore(id);
    return { ok: true, name };
  } catch (e) {
    return { ok: false, name, message: e instanceof Error ? e.message : String(e) };
  }
}
export const restoredWords = (r: Restored): string => (r.ok ? 'Restored ' + r.name : 'Could not restore ' + r.name + ': ' + r.message);

export const archivedWhen = (when: string): string => (!when ? 'Archived' : when === 'now' ? 'Archived just now' : /^\d+[mh]$/.test(when) ? 'Archived ' + when + ' ago' : 'Archived ' + when);
