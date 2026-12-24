import { data } from '../../data';
import type { ModSession } from '../../data';
import { NO_MODS } from '../../data/mods-model';

export interface ModEvent { type: 'ui.press' | 'ui.input' | 'ui.select' | 'ui.submit'; id: string; value?: string | undefined }

export const ctl = {
  id: null as string | null,
  s: NO_MODS as ModSession,
  active: 'diff',
  bandOpen: false,
  roots: new Map<string, HTMLElement>(),
  bandRoot: null as HTMLElement | null
};

export function dispatcher(sessionId: string): (ev: ModEvent) => void {
  return (ev) => {
    const m = data().mods;
    if (ev.type === 'ui.press') m.press(sessionId, ev.id);
    else if (ev.type === 'ui.select') m.select(sessionId, ev.id, ev.value ?? '');
    else m.input(sessionId, ev.id, ev.value ?? '');
  };
}
export const sessionOf = (): string => ctl.id ?? '';
