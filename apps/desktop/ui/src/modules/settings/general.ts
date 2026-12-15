/* Settings › General (board 14; O-X02's Getting started, last): Layout (Show the dock, When the sidebar collapses, Show search, Search
   shows as), Under the composer (what the session composer's line shows, one check each: the quick menu's list, S05 B), Getting
   started and, in the desktop app, the Local API. The look options (board 14's Appearance card, Rail size, the dock's choices, Window)
   are on Appearance alone (the owner, test 1, 10, over board 14). Every row writes at once and follows a change made elsewhere (mod+J,
   the account menu). */
import { emit, on } from '../../core/bus';
import { prefs, saveState, setState, state } from '../../core/state';
import { LINE_ITEMS, LINE_NAMES, loadChrome, loadLineHidden, saveChrome, saveLineHidden } from '../../core/settings';
import type { ChromePrefs, LineItemId, SearchAs } from '../../core/settings';
import { data } from '../../data';
import { mountComputer } from './computer';
import { mountLocalApi } from './local-api';
import { fill, pageEl } from './page';
import type { Page } from './page';
import { actionsHTML, buttonHTML, openSelect, section, segHTML, selectHTML, switchHTML } from './rows';
import { closeDialog } from './page';
import { inTauri } from '../../host/bridge';
import { beginReplay, ledger } from '../onboarding/ledger';
import { runSessionsAgain } from '../onboarding/again';
import { startBotsPart } from '../onboarding/bots';
import type { RowOpts } from '@boopis/ui';

/** Getting started (board O-X02): each part of the first run, where it stands, and the way to run it again. Setup's model question only
    in the desktop app (the host asks it); the boopis bot's part only where it exists (`DataProvider.onboarding`) */
export function gettingStartedRows(o: { desktop: boolean; bots: boolean }): RowOpts[] {
  const l = ledger();
  const word = (done: boolean, later = false): string => (later ? 'Later' : done ? 'Done' : 'Not yet');
  return [
    ...(o.desktop ? [{ label: 'Model setup', control: actionsHTML(buttonHTML('Run it again', { attrs: { 'data-start': 'setup' } })) }] : []),
    { label: 'Sessions', value: word(l.sessions === 'done', l.sessions === 'skipped'), control: actionsHTML(buttonHTML(l.sessions === 'skipped' ? 'Start' : 'Run it again', { attrs: { 'data-start': 'sessions' } })) },
    ...(o.bots ? [{ label: 'Bots, with the boopis bot', value: word(l.bots === 'done', l.bots === 'later'), control: actionsHTML(buttonHTML(l.bots === 'done' ? 'Run it again' : 'Start', { attrs: { 'data-start': 'bots' } })) }] : [])
  ];
}

const SEARCH_LABELS: Readonly<Record<SearchAs, string>> = { hint: 'A hint', button: 'A button', pill: 'A pill' };
const setChrome = (patch: Partial<ChromePrefs>): void => { saveChrome({ ...loadChrome(), ...patch }); emit('hx:chrome', {}); };

export function generalPage(): Page {
  const { el, body } = pageEl('general', 'General');
  const main = document.createElement('div'), api = document.createElement('div'), computer = document.createElement('div');
  main.className = 'hx-set__part'; api.className = 'hx-set__part'; computer.className = 'hx-set__part';
  body.append(main, api, computer);
  const draw = (): void => {
    const c = loadChrome(), hidden = loadLineHidden();
    const lines = LINE_ITEMS.filter((i) => i !== 'careful' || !!data().sessionControls);
    fill(main,
      section('Layout', [
        { label: 'Show the dock', control: switchHTML('dock', 'Show the dock', state.dock === 'on') },
        { label: 'When the sidebar collapses', control: segHTML('collapse', 'When the sidebar collapses', [{ value: 'rail', label: 'Rail' }, { value: 'closed', label: 'Hide' }], prefs.collapse) },
        { label: 'Show search', control: switchHTML('search', 'Show search', c.search) },
        ...(c.search ? [{ label: 'Search shows as', control: selectHTML('search-as', 'Search shows as', SEARCH_LABELS[c.searchAs]) }] : [])
      ], { 'data-part': 'layout' }) +
      section('Under the composer', lines.map((i) => ({ label: LINE_NAMES[i], check: !hidden.includes(i), attrs: { 'data-line': i } })), { 'data-part': 'line' }) +
      /* O-X02 draws Getting started at the top of General, board 14 draws Layout there (COVERAGE conflict 17): board 14 keeps the top */
      section('Getting started', gettingStartedRows({ desktop: inTauri(), bots: !!data().onboarding }), { 'data-part': 'start' }));
  };
  draw();
  void mountLocalApi(api);
  const stopComputer = mountComputer(computer);
  main.addEventListener('ui:change', (e) => {
    const t = e.target as HTMLElement, v = (e as CustomEvent<{ value: unknown }>).detail.value;
    switch (t.dataset['set']) {
      case 'dock': setState({ dock: v ? 'on' : 'off' }); return;
      case 'collapse': prefs.collapse = v === 'closed' ? 'closed' : 'rail'; saveState(); if (state.left !== 'open') setState({ left: prefs.collapse }); return;
      case 'search': setChrome({ search: !!v }); draw(); main.querySelector<HTMLElement>('[data-set="search"]')?.focus(); return;
      default: break;
    }
    const line = t.closest<HTMLElement>('[data-line]')?.dataset['line'] as LineItemId | undefined;
    if (line) {
      const hidden = loadLineHidden();
      saveLineHidden(v ? hidden.filter((x) => x !== line) : [...hidden, line]);
      emit('hx:session-line', {});
    }
  });
  main.addEventListener('click', (e) => {
    const start = (e.target as Element).closest<HTMLElement>('[data-start]')?.dataset['start'];
    if (start) {
      closeDialog(el.closest('dialog'));
      if (start === 'setup') void import('../../host/change-models').then((m) => m.changeModels()).catch((err: unknown) => { emit('hx:notify', { text: err instanceof Error ? err.message : String(err) }); });
      else if (start === 'sessions') runSessionsAgain('settings');
      else { if (ledger().bots === 'done') beginReplay(); startBotsPart(); }   /* run again: on this launch's copy, never left open for a relaunch */
      return;
    }
    const sel = (e.target as Element).closest<HTMLElement>('[data-select="search-as"]');
    if (!sel) return;
    openSelect(sel, { label: 'Search shows as', value: loadChrome().searchAs, choices: (['hint', 'button', 'pill'] as const).map((v) => ({ value: v, label: SEARCH_LABELS[v] })), onPick: (v) => { setChrome({ searchAs: v as SearchAs }); draw(); } });
  });
  /* a change made elsewhere (mod+J, the account menu, the theme keys): the rows follow, unless the person is in the middle of one */
  on('hx:state', (d) => { if (d?.changed.some((k) => k === 'dock' || k === 'left') && !main.contains(document.activeElement)) draw(); });
  return { el, refresh: async () => { draw(); }, destroy: stopComputer };
}
