import { emit } from '../../core/bus';
import { el, esc, frag } from '../../core/dom';
import { setState, state } from '../../core/state';
import { kit } from '@boopis/ui';
import { data } from '../../data';
import { bot, group, initGroups, S } from './model';
import { markSelected } from './list';
import { closeSettings } from './settings';
import { openGroup } from './group-room';
import { openBot } from './room';
import { leaveFresh } from './new-bot';

const sentence = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function mountNewGroupPane(root: HTMLElement): HTMLElement {
  const pane = el('section', { class: 'bt-new', 'aria-label': 'New group', hidden: true });
  root.append(pane);
  S.newGroupPane = pane;
  return pane;
}

export function openNewGroup(opts: { edit?: string } = {}): void {
  initGroups();
  leaveFresh();
  S.view = 'new-group';
  if (state.tab !== 'bots' && !S.quiet) setState({ tab: 'bots' });
  if (!S.room || !S.newGroupPane) { markSelected(); return; }
  closeSettings(true);
  S.room.hidden = true;
  if (S.newPane) S.newPane.hidden = true;
  if (S.groupPane) S.groupPane.hidden = true;
  S.newGroupPane.hidden = false;
  const editing = opts.edit ? group(opts.edit) : undefined;
  build(editing?.id ?? null);
  markSelected();
  emit('hx:title', { tab: 'bots', title: editing ? 'Members of ' + editing.name : 'New group', icon: 'group' });
}

function leave(editId: string | null): void {
  if (editId && group(editId)) { openGroup(editId); return; }
  if (S.groupSel && group(S.groupSel)) { openGroup(S.groupSel); return; }
  if (S.bots.length) openBot(S.sel);
}

function build(editId: string | null): void {
  const pane = S.newGroupPane as HTMLElement; pane.textContent = '';
  const src = data().groups;
  const old = editId ? group(editId) : undefined;
  const picked = new Set<string>(old ? old.members.map((m) => m.profile) : []);
  const { min, max } = src.limits;
  const why = src.note();
  const enough = S.bots.length >= min;

  const lead = old ? 'Makes a new group with your picks and archives this one.' : '';
  const rows = S.bots.map((b) => kit.html.optionRow({ label: b.name, meaning: b.role || ' ', check: true, value: b.id, leadHTML: kit.html.avatar({ bot: b, size: 16, still: true }), attrs: { role: 'checkbox', tabindex: '0', 'data-member': b.id, 'aria-label': b.name } }));
  const members = enough
    ? '<div class="bt-members" role="group" aria-label="Members">' + rows.join('') + '</div><p class="k7-pane__note bt-count" role="status" aria-live="polite"></p>'
    : kit.html.emptyState({ text: 'A group needs two bots.' });
  const dlg = kit.wire(frag(kit.html.dialog({
    title: old ? 'Members of ' + old.name : 'New group', scrim: false, id: 'bt-new-group-dialog',
    body: (lead ? '<p class="k7-pane__note">' + esc(lead) + '</p>' : '') +
      kit.html.field({ id: 'bt-group-name', label: 'Name', placeholder: 'Name the group', value: old?.name ?? '', disabled: !!old, attrs: { maxlength: '200', autocomplete: 'off', spellcheck: 'false', 'data-group-name': '' } }) +
      members + (why ? '<p class="k7-pane__note" role="note">' + esc(why) + '</p>' : '') + '<p class="k7-pane__note bt-sheet__error" role="alert" data-group-error hidden></p>',
    actions: [{ label: old ? 'Make the new group' : 'Create group', variant: 'primary' }],
    attrs: { 'aria-modal': null, 'data-new-group': '' }
  })));
  const nameIn = dlg.querySelector<HTMLInputElement>('[data-group-name]') as HTMLInputElement;
  const count = dlg.querySelector<HTMLElement>('.bt-count');
  const err = dlg.querySelector<HTMLElement>('[data-group-error]') as HTMLElement;
  const go = dlg.querySelector<HTMLButtonElement>('.k7-dialog__foot .k7-btn') as HTMLButtonElement;
  go.setAttribute('data-go', '');
  dlg.querySelector('[data-dialog-close]')?.addEventListener('click', () => { leave(editId); });

  const paint = (): void => {
    const n = picked.size;
    if (count) count.textContent = n + ' of ' + max + (n < min ? ', pick ' + (min - n === 1 && n ? 'one more' : min + ' or more') : n === max ? ', the most a group holds' : '');
    go.disabled = n < min || n > max || !!why || !enough;
    for (const r of dlg.querySelectorAll<HTMLElement>('[data-member]')) {
      const on = picked.has(r.dataset['member'] ?? '');
      r.setAttribute('aria-checked', String(on));
      if (!on && picked.size >= max) r.setAttribute('aria-disabled', 'true'); else r.removeAttribute('aria-disabled');
    }
  };
  dlg.addEventListener('click', (e) => {
    const r = (e.target as Element).closest<HTMLElement>('[data-member]'); if (!r) return;
    const id = r.dataset['member'] ?? '';
    if (picked.has(id)) picked.delete(id);
    else if (picked.size < max) picked.add(id);
    paint();
  });
  dlg.querySelector('.bt-members')?.addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent, list = [...dlg.querySelectorAll<HTMLElement>('[data-member]')], i = list.indexOf(document.activeElement as HTMLElement);
    const n = ({ ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + 2, ArrowUp: i - 2, Home: 0, End: list.length - 1 } as Record<string, number>)[ke.key];
    if (i < 0 || n == null) return;
    ke.preventDefault(); list[Math.min(list.length - 1, Math.max(0, n))]?.focus();
  });
  go.addEventListener('click', () => {
    if (go.getAttribute('aria-disabled') === 'true') return;
    kit.setBusy(go, true); err.hidden = true;
    const bots = [...picked];
    const done = old ? src.setMembers(old.id, bots) : src.create({ name: nameIn.value, bots });
    done.then((g) => { openGroup(g.id); })
      .catch((e: unknown) => { err.textContent = 'It was not made: ' + sentence(e); err.hidden = false; kit.setBusy(go, false); paint(); });
  });
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go.disabled) { e.preventDefault(); go.click(); } });
  pane.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); leave(editId); } });

  pane.append(el('div', { class: 'bt-new-scroll ui-scroll' }, el('div', { class: 'bt-new-col' }, dlg)));
  paint();
  if (!old) setTimeout(() => nameIn.focus({ preventScroll: true }), 60);
  void bot;
}
