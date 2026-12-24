import { announce, esc, inlineCodeHTML, kit, layer, markHTML, modelMark } from '@boopis/ui';
import type { ToolRowOpts } from '@boopis/ui';
import { data } from '../../data';
import { MIN_COUNCIL } from '../../data/types';
import type { CouncilChoice, CouncilForm, CouncilMember, CouncilSlot, CouncilTurn, ModelChoice } from '../../data';
import { asV7, say, v7Attrs } from './s0';

export const COUNCIL_VALUE = '__council';
export const COUNCIL_DESC = 'Several models answer, and one combines them';
export const COUNCIL_KEYS = 'alt+C';
export const COST_NOTE = 'Costs a call per member, plus the combiner’s turn.';
export const CUT_NOTE = 'Shortened when saved, and the rest is not kept.';
export const FAILED_TIP = 'It did not answer, and the council went on.';
export const NONE_SAID = 'Only the combined answer was reported.';

type MenuEntry = Parameters<typeof kit.html.menu>[0]['entries'][number];
const nameOf = (s: CouncilSlot): string => modelMark.called(s.model) || s.model;
const plural = (n: number, one: string, many: string): string => n + ' ' + (n === 1 ? one : many);

export function memberRow(m: CouncilMember, phase: CouncilTurn['phase']): ToolRowOpts {
  const base = { tool: nameOf(m.slot), model: m.slot.model, icon: '', row: true, text: true, attrs: { 'data-member': m.slot.provider + '/' + m.slot.model } } as const;
  if (m.state === 'failed') return { ...base, state: 'failed', wordTip: m.reason || FAILED_TIP };
  if (m.state === 'answered') return { ...base, state: 'done', word: 'done' };
  if (phase === 'members') return { ...base, state: 'running', word: 'running' };
  return { ...base, state: 'done', word: 'no answer', wordTone: 'owe' };
}
export function councilWord(c: CouncilTurn): { text: string; tone: 'neutral' | 'red'; live: boolean } {
  if (c.phase !== 'members' && !c.members.length) return { text: 'none reported', tone: 'red', live: false };
  if (c.phase === 'members') return { text: 'asking', tone: 'neutral', live: true };
  return { text: c.phase === 'combining' ? 'combining' : 'done', tone: 'neutral', live: c.phase === 'combining' };
}
const sitting = (c: CouncilTurn): number => Math.max(c.total, c.members.length);
export const showsBlock = (c: CouncilTurn): boolean => c.phase !== 'done' || !c.members.length;

export function councilBlock(c: CouncilTurn, o: { again?: (() => void) | undefined } = {}): HTMLElement {
  const w = councilWord(c), n = sitting(c);
  const word = kit.html.statusWord({ text: w.text, tone: w.tone, live: w.live });
  const none = w.tone === 'red';
  const head = '<div class="k7-tool__head k7-text" data-council-head><b class="k7-tool__name" data-face="text">' + esc('Council · ' + plural(n, 'model', 'models')) + '</b><span class="k7-grow"></span>' + word +
    (none && o.again ? kit.html.button({ label: 'Ask again', variant: 'ghost', size: 28, attrs: { 'data-again': '' } }) : '') + '</div>';
  const rows = c.members.map((m) => kit.html.toolRow(memberRow(m, c.phase))).join('');
  const block = kit.block({ body: head + rows + (none ? '<p class="k7-tool__note k7-text">' + esc(NONE_SAID) + '</p>' : ''), attrs: { role: 'group', 'aria-label': 'Council of ' + n, 'data-council': c.phase, 'aria-busy': w.live ? 'true' : null } });
  block.querySelector('[data-again]')?.addEventListener('click', () => { o.again?.(); });
  return block;
}

export function councilAnswers(c: CouncilTurn, open = false): HTMLElement | null {
  if (c.phase !== 'done' || !c.members.length) return null;
  const html = c.members.map((m) => {
    const head = '<p data-role="user">' + markHTML(m.slot.model, { size: 12, label: false }) + ' ' + esc(nameOf(m.slot)) + '</p>';
    if (m.state === 'failed') return head + '<p>' + esc(m.reason ? 'It did not answer: ' + m.reason : FAILED_TIP) + '</p>';
    if (m.state !== 'answered' || !m.text) return head + '<p>It did not answer.</p>';
    return head + m.text.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean).map((p) => '<p>' + inlineCodeHTML(p) + '</p>').join('') + (m.cut ? '<p>' + esc(CUT_NOTE) + '</p>' : '');
  }).join('');
  return kit.disclosure({ summary: 'Answers (' + c.members.length + ')', open, after: kit.html.well({ kind: 'thread', text: '', html, label: 'The members\' answers' }), attrs: { 'data-council-answers': '' } });
}

export function councilFoot(c: CouncilTurn): { marks: string[]; modelName: string } {
  return { marks: c.members.map((m) => m.slot.model), modelName: 'council of ' + sitting(c) };
}

export interface CouncilFormNode { el: HTMLElement; choice(): CouncilChoice | null }
export function councilFormNode(form: CouncilForm, submit: (c: CouncilChoice) => Promise<void>): CouncilFormNode {
  const { options } = form;
  const slotOf = (v: string): CouncilSlot => { const c = options.find((x) => x.value === v) as ModelChoice; return { provider: c.provider, model: c.model }; };
  const valueOf = (s: CouncilSlot): string => options.find((c) => c.provider === s.provider && modelMark.same(c.model, s.model))?.value ?? '';
  const members = new Set(form.choice.members.map(valueOf).filter(Boolean));
  let combiner = valueOf(form.choice.combiner) || (options[0]?.value ?? '');
  let page: 'members' | 'combiner' = 'members';
  let host: HTMLElement | null = null;
  const mark = (m: string): string => markHTML(m, { size: 14, label: false });
  const nameOfValue = (v: string): string => { const c = options.find((x) => x.value === v); return c ? modelMark.called(c.model) || c.model : 'Choose a model'; };
  const draw = (): void => {
    const n = members.size, can = n >= MIN_COUNCIL && !!combiner;
    const entries: MenuEntry[] = page === 'members'
      ? [{ heading: 'Members, choose any' }, ...options.map((c) => ({ label: modelMark.called(c.model) || c.model, meaning: c.providerName, leadHTML: mark(c.model), value: c.value, chosen: members.has(c.value), check: true, attrs: { role: 'menuitemcheckbox' } })),
        { heading: n < MIN_COUNCIL ? 'Choose at least ' + MIN_COUNCIL + ' members' : plural(n, 'member answers', 'members answer') + ', then ' + nameOfValue(combiner) + ' combines them' }, { heading: COST_NOTE }]
      : [{ heading: 'The combiner writes the answer with the tools' }, ...options.map((c) => ({ label: modelMark.called(c.model) || c.model, meaning: c.providerName, leadHTML: mark(c.model), value: c.value, chosen: c.value === combiner }))];
    const foot = page === 'members'
      ? '<span class="k7-menu__head" aria-hidden="true">Combiner</span>' + kit.html.selectorItem({ variant: 'line', label: 'Combiner', value: nameOfValue(combiner), leadHTML: combiner ? mark(slotOf(combiner).model) : undefined, attrs: { 'data-combiner': '' } }) + '<span class="k7-grow"></span>' +
        kit.html.button({ label: 'Ask the council', variant: 'primary', size: 28, disabled: !can, attrs: { 'data-ask': '' } })
      : kit.html.button({ label: 'Back to the members', variant: 'ghost', size: 28, icon: 'back', attrs: { 'data-back': '' } });
    const fresh = kit.menu({ label: 'Ask a council', variant: 'options', entries, foot, attrs: { ...v7Attrs(), 'data-page': page, 'data-remembered': form.remembered ? '' : null } });
    if (!host) host = fresh; else { host.replaceChildren(...fresh.childNodes); host.dataset['page'] = page; }
    (host.querySelector<HTMLElement>(page === 'members' ? '[data-kit~="OptionRow"]' : '[data-kit~="OptionRow"][aria-checked="true"]'))?.focus({ preventScroll: true });
  };
  draw();
  const el = host as unknown as HTMLElement;
  el.addEventListener('click', (e) => {
    const t = e.target as Element;
    const row = t.closest<HTMLElement>('[data-kit~="OptionRow"]');
    if (row) {
      const v = row.dataset['value'] ?? '';
      if (page === 'members') { if (members.has(v)) members.delete(v); else members.add(v); draw(); el.querySelector<HTMLElement>('[data-value="' + CSS.escape(v) + '"]')?.focus({ preventScroll: true }); }
      else { combiner = v; page = 'members'; draw(); el.querySelector<HTMLElement>('[data-combiner]')?.focus({ preventScroll: true }); }
      return;
    }
    if (t.closest('[data-combiner]')) { page = 'combiner'; draw(); return; }
    if (t.closest('[data-back]')) { page = 'members'; draw(); el.querySelector<HTMLElement>('[data-combiner]')?.focus({ preventScroll: true }); return; }
    const ask = t.closest<HTMLButtonElement>('[data-ask]');
    if (ask && !ask.disabled) {
      ask.disabled = true;
      submit({ members: [...members].map(slotOf), combiner: slotOf(combiner) }).catch((err: unknown) => { say(err instanceof Error ? err.message : 'The council could not be set up.'); draw(); });
    }
  });
  return { el, choice: () => (members.size >= MIN_COUNCIL && combiner ? { members: [...members].map(slotOf), combiner: slotOf(combiner) } : null) };
}

export async function openCouncilForm(anchor: HTMLElement, uiId: string, done: () => void): Promise<void> {
  const src = data().council;
  const can = src.can(uiId);
  if (!can.ok) { say(can.reason); return; }
  let form: CouncilForm;
  try { form = await src.prepare(uiId); } catch (e) { say(e instanceof Error ? e.message : 'The council could not be read.'); return; }
  if (form.options.length < MIN_COUNCIL) { say('A council needs at least ' + MIN_COUNCIL + ' models you can use.'); return; }
  const f = councilFormNode(form, async (choice) => { await src.arm(uiId, choice); layer.close(true); done(); announce('The next message goes to a council of ' + choice.members.length); });
  f.el.setAttribute('data-floating', '');
  asV7(f.el);
  if (!layer.open(anchor, f.el, { place: 'above', align: 'start' })) return;
  (f.el.querySelector<HTMLElement>('[data-kit~="OptionRow"]'))?.focus({ preventScroll: true });
}
