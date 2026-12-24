import { kit } from '@boopis/ui';

export function modNotice(plugin: string, text: string, ms: number, action?: { label: string; onClick?: () => void }): void {
  kit.notify(' ' + text, { title: plugin + ' mod', icon: 'mod', ms, ...(action ? { action } : {}) });
}
