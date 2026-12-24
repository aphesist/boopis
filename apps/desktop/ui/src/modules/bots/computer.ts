import { kit } from '@boopis/ui';
import { data } from '../../data';
import type { Bot, BotPlace, Place } from '../../data';
import { esc } from '../settings/rows';
import { kitEl, errorOf, fieldOf, sayError, sectionOf, setMeta } from './settings';

const menuable = (p: Place): boolean => !p.engine && !p.unfinished && (p.kind === 'container' ? ['ready', 'download', 'downloading'].includes(p.state) : p.kind === 'here' ? true : p.state === 'ok');
const named = (ps: readonly Place[], id: string): string => ps.find((p) => p.id === id)?.label ?? id;
const where = (ps: readonly Place[], id: string): string => named(ps, id);

export function wordsFor(b: { name: string }, s: BotPlace, ps: readonly Place[]): { value: string; hint: string; meta: string } {
  return s.usesDefault
    ? { value: 'Uses the default', hint: where(ps, s.default) + (s.default === 'container' ? ', its own container' : ''), meta: 'default' }
    : { value: named(ps, s.place), hint: 'Only ' + b.name + '. The default is ' + where(ps, s.default).toLowerCase() + '.', meta: named(ps, s.place) };
}

function serverBody(name: string, server: Place): string {
  return kit.html.card({ variant: 'pane', rows: [{ label: server.label, sub: 'Its own computer · Always on', wrap: true }] }) + '<p class="k7-pane__note">' + esc(name) + ' keeps working while this computer is off.</p>';
}

export function computerSection(b: Bot): HTMLElement | null {
  const src = data().places;
  if (!src) return null;
  const err = errorOf();
  const pick = kit.html.selectorItem({ variant: 'field', label: 'Works on', value: 'Reading…', attrs: { 'data-works-on': '' } });
  const field = fieldOf({ id: 'bt-works-on-' + b.id, label: 'Works on', boxed: true, hint: 'Reading…', control: pick });
  const sec = sectionOf('computer', 'Computer', null, [field, err]);
  const hint = field.querySelector<HTMLElement>('.k7-field__hint');
  const btn = field.querySelector<HTMLElement>('[data-works-on]') as HTMLElement;
  let now: BotPlace | null = null;
  const show = (s: BotPlace): void => {
    now = s;
    const w = wordsFor(b, s, src.list.get());
    const v = btn.querySelector('.k7-sel__value');
    if (v) v.textContent = w.value;
    btn.setAttribute('aria-label', 'Works on: ' + w.value);
    if (hint) hint.textContent = w.hint;
    setMeta(sec, w.meta);
  };
  const say = (e: unknown): void => { sayError(err, e instanceof Error ? e.message : 'That did not work'); };
  const change = (run: () => Promise<BotPlace>): void => { sayError(err, null); void run().then((s) => { show(s); kit.notify('Applies from its next new conversation'); }, say); };
  src.botState(b.id).then(show, say);
  const server = src.list.get().find((p) => p.engine && b.id.startsWith(p.id + '/'));
  if (server) { sec.querySelector<HTMLElement>('.bt-sec__body')?.replaceChildren(kitEl('<div>' + serverBody(b.name, server) + '</div>')); setMeta(sec, server.label); return sec; }
  btn.addEventListener('click', () => {
    if (!now) return;
    const all = src.list.get(), ps = all.filter((p) => menuable(p) && (!p.hidden || !containersReady(all)));
    kit.openMenu(btn, {
      label: 'Works on', variant: 'list', place: 'below', align: 'start',
      entries: [
        { label: 'Uses the default', desc: where(ps, now.default), value: 'default', role: 'menuitemradio', checked: now.usesDefault },
        '-',
        ...ps.map((p) => ({ label: p.label, desc: p.kind === 'container' ? 'A container for each bot' : p.hint, value: p.id, role: 'menuitemradio' as const, checked: !now?.usesDefault && p.id === now?.place }))
      ],
      onSelect: (v) => {
        if (v === 'default') change(() => src.useDefault(b.id));
        else change(() => src.setBotPlace(b.id, v).then(() => src.botState(b.id)));
      }
    });
  });
  return sec;
}

const containersReady = (ps: readonly Place[]): boolean => ps.some((p) => p.kind === 'container' && ['ready', 'download', 'downloading'].includes(p.state));
