import { emit } from '../../core/bus';
import { data } from '../../data';
import type { Rule } from '../../data';
import { everyBot, isDraft, ofBot } from '../settings/rule-parts';

export function draftHome(rules: readonly Rule[], asker: { id: string; name: string } | null): 'bot' | 'settings' {
  return asker && rules.some((r) => isDraft(r) && !everyBot(r) && ofBot(r, asker)) ? 'bot' : 'settings';
}

export function openDraft(asker: { id: string; name: string } | null): void {
  const toSettings = (): void => { emit('hx:open-settings', { section: 'approvals', focus: 'drafts' }); };
  const src = data().rules;
  if (!src || !asker) { toSettings(); return; }
  src.get().then((v) => {
    if (draftHome(v.rules, asker) === 'settings') { toSettings(); return; }
    emit('hx:bot-select', { id: asker.id, from: 'receipt' });
    setTimeout(() => { emit('hx:bot-settings', { open: true, id: asker.id, section: 'approvals', from: 'receipt' }); }, 0);
  }, toSettings);
}
