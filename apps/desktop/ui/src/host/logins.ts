import table from '../../../../shared/data/logins.json';
import type { FieldSchema } from '../data/types';

export interface LoginInfo { id: string; name: string; line: string }
const q = (a: string): string => (a === '' || /\s/.test(a) ? "'" + a.replace(/'/g, "'\\''") + "'" : a);
const LOGINS: ReadonlyMap<string, LoginInfo> = new Map(table.logins.map((l) => [l.id, { id: l.id, name: l.name, line: [l.program, ...l.args].map(q).join(' ') }]));

export const loginFor = (provider: string | undefined): LoginInfo | null => (provider ? LOGINS.get(provider) ?? null : null);
export const knownLogins = (): readonly LoginInfo[] => [...LOGINS.values()];

export type XSignin = NonNullable<FieldSchema['x-signin']>;
export function signinKnown(s: XSignin): boolean {
  if (s.command !== undefined || s.args !== undefined) return false;
  return !!s.server || loginFor(s.provider) !== null;
}
