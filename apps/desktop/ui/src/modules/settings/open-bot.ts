import { emit } from '../../core/bus';
import { closeDialog } from './page';

export function openBotSheet(from: Element | null, id: string, section?: string): void {
  closeDialog(from?.closest('dialog') ?? null);
  emit('hx:bot-select', { id, from: 'settings' });
  setTimeout(() => { emit('hx:bot-settings', { open: true, id, from: 'settings', ...(section ? { section } : {}) }); }, 0);
}
