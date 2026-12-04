/* Dialog (21.2 row 4; LAB-v7: large (Settings), form: commit, import, new bot, confirm (danger); enter, scrim, close focus, error in a field;
   in a native dialog, card and backdrop moving as one: kit.dialogPresence, L-dialogs-1). */
import { kit } from '@boopis/ui';
import { fill, forced, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

const NAV = [{ label: 'General', icon: 'gear', current: true }, { label: 'Models', icon: 'spark' }, { label: 'Sessions', icon: 'session' }, { label: 'Connectors', icon: 'at' }, { label: 'Appearance', icon: 'sliders' }, { label: 'Keyboard', icon: 'slash' }];
const form = stage(['typical', 'variant'], ({ root }) => {
  fill(root, kit.dialog({ title: 'Commit', body: kit.html.field({ id: 'c-msg', label: 'Message', kind: 'multiline', value: 'Round invoices once, at the end' }), actions: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Commit', variant: 'split' }] }));
}, { width: 640 });
/* a native dialog holding the kit's form Dialog: card and backdrop in together, out together before close() */
async function dialogged(root: HTMLElement, body: string, close = false): Promise<void> {
  const d = document.createElement('dialog');
  d.style.cssText = 'padding:0;border:0;background:transparent;color:var(--text)';
  d.setAttribute('aria-label', 'Rename');
  d.append(kit.dialog({ title: 'Rename', scrim: false, body, actions: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Rename', variant: 'primary' }] }));
  const open = kit.button({ label: 'Rename…', variant: 'secondary', attrs: { 'data-lab-open': '' } });
  open.addEventListener('click', () => { kit.dialogPresence.open(d); });
  d.addEventListener('click', (e) => { if (e.target === d || (e.target as Element).closest('[data-dialog-close]')) void kit.dialogPresence.close(d); });
  fill(root, open, d);
  kit.dialogPresence.open(d);
  await new Promise((r) => setTimeout(r, 700));
  if (close) await kit.dialogPresence.close(d);
}
const DIALOG = [{ name: 'close it and open it again', steps: [{ do: 'press', key: 'Escape' }, { do: 'wait', ms: 700 }, { do: 'click', sel: '[data-lab-open]' }], sample: 900 }] as const;

export default {
  id: 'kit/dialog', title: 'Dialog', area: 'shell', kind: 'component', covers: ['kit.dialog'],
  states: {
    typical: form,
    ...forced(form, '[data-dialog-close]'),
    large: stage(['variant'], ({ root }) => { fill(root, kit.dialog({ variant: 'large', title: 'Settings', nav: NAV, body: kit.html.page({ variant: 'settings', title: 'General', body: kit.section('Layout', kit.html.card({ rows: [{ label: 'Show search', control: kit.html.switch({ checked: true, label: 'Show search' }) }, { label: 'Show the dock', control: kit.html.switch({ checked: true, label: 'Show the dock' }) }] })) }) })); }, { width: 1000 }),
    'new bot': stage(['variant'], ({ root }) => { fill(root, kit.dialog({ title: 'New bot', body: kit.html.field({ id: 'nb-name', label: 'Name', placeholder: 'A name, or roll one' }) + kit.html.field({ id: 'nb-role', label: 'Role', optional: true, placeholder: 'What this bot does' }), actions: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Create', variant: 'primary' }] })); }, { width: 640 }),
    import: stage(['variant'], ({ root }) => { fill(root, kit.dialog({ title: 'Import sessions', body: kit.html.menu({ label: 'Import', variant: 'options', entries: [{ label: 'From Claude Code', meaning: '12 sessions in ~/.claude', chosen: true }, { label: 'From Codex', meaning: '3 sessions in ~/.codex' }] }), actions: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Import', variant: 'primary' }] })); }, { width: 640 }),
    confirm: stage(['variant'], ({ root }) => { fill(root, kit.dialog({ title: 'Delete kai?', body: '<p class="k7-type-s">Its chats and routines go with it. This cannot be undone.</p>', actions: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Delete', variant: 'danger' }] })); }, { width: 640 }),
    error: stage(['error'], ({ root }) => { fill(root, kit.dialog({ title: 'New bot', body: kit.html.field({ id: 'nb-e', label: 'Name', value: 'kai', error: 'There is a bot called kai already' }), actions: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Create', variant: 'primary' }] })); }, { width: 640 }),
    'shown by its presence': stage(['open', 'variant'], async ({ root }) => { await dialogged(root, kit.html.field({ id: 'lab-rename', label: 'Name', value: 'billing-fix' })); }, { width: 640, interact: DIALOG, note: 'card and backdrop came in together, from scale .97 and opacity 0' }),
    'closed by its presence': stage(['variant'], async ({ root }) => { await dialogged(root, kit.html.field({ id: 'lab-rename-2', label: 'Name', value: 'billing-fix' }), true); }, { width: 640, note: 'closed only once both had left (R4)' }),
    long: stage(['long'], ({ root }) => { fill(root, kit.dialog({ title: 'Reconcile the invoices against the ledger before the quarterly close', body: '<p class="k7-type-s">' + 'A long explanation of what happens next and why. '.repeat(4) + '</p>', actions: [{ label: 'Cancel', variant: 'ghost' }, { label: 'Continue', variant: 'primary' }] })); }, { width: 640 })
  }
} satisfies Story;
