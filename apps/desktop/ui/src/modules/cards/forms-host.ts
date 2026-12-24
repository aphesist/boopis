import { data } from '../../data';
import type { FormsSource } from '../../data';

let override: FormsSource | null = null;
export const formsHost = (): FormsSource => override ?? data().forms;
export function useFormsHost(src: FormsSource | null): FormsSource | null { const prev = override; override = src; return prev; }
