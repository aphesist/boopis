import { kit } from '@boopis/ui';
import type { RowOpts } from '@boopis/ui';
import type { Rule, RulesView } from '../../data';
import { actionsHTML, buttonHTML, esc } from './rows';

export const SOURCE_WORDS: Readonly<Record<Rule['source'], string>> = { default: '', owner: 'yours', card: 'from a card', chat: 'from a chat' };
export const KIND_WORDS: Readonly<Record<string, string>> = {
  reads: 'reading files', writes: 'writing files', commands: 'running commands', code: 'running code', network: 'network requests', connector_write: 'changes through a connector',
  messages: 'sending messages', spend: 'spending money', browser: 'driving a browser', computer: 'using the computer', delegation: 'handing work to another bot', unknown: 'anything it cannot place'
};
export function catches(kinds: readonly string[]): string {
  const words = kinds.map((k) => KIND_WORDS[k] ?? k);
  if (!words.length) return 'The reviewer has not read it yet.';
  return 'Checked when a bot is ' + (words.length === 1 ? words[0] : words.slice(0, -1).join(', ') + ' or ' + words[words.length - 1]) + '.';
}
export const isDraft = (r: Rule): boolean => r.type === 'exception' && r.state === 'draft';
export const everyBot = (r: Rule): boolean => !r.bots || !r.bots.length;
export const ofBot = (r: Rule, b: { id: string; name: string }): boolean => !!r.bots && r.bots.some((n) => n === b.id || n === b.name);
export const originWord = (r: Rule): string => (r.edited ? 'edited' : SOURCE_WORDS[r.source]);

export interface RuleRowOpts {
  key: string;
  text: string;
  enabled: boolean;
  origin?: string;
  sub?: string;
  open?: boolean;
  locked?: boolean;
}
const ruleRow = (o: RuleRowOpts): RowOpts => ({
  label: o.text, wrap: true,
  leadHTML: kit.html.switch({ checked: o.enabled, label: o.text, disabled: !!o.locked, attrs: { 'data-rule-switch': o.key } }),
  ...(o.sub ? { sub: o.sub } : {}),
  control: (o.origin ? '<span class="k7-row__value">' + esc(o.origin) + '</span>' : '') +
    '<span class="hx-set__hover">' + kit.html.iconButton({ icon: 'pen', label: 'Edit: ' + o.text, variant: 'ghost', expanded: !!o.open, attrs: { 'data-rule-edit': o.key } }) +
    kit.html.iconButton({ icon: 'close', label: 'Remove: ' + o.text, variant: 'ghost', attrs: { 'data-rule-remove': o.key } }) + '</span>',
  attrs: { 'data-rule': o.key, ...(o.open ? { 'data-open': '' } : {}) }
});

export function ruleEditor(o: { key: string; text?: string; label?: string; hint: string; extra?: string; removable?: boolean; wordsFixed?: boolean }): string {
  const words = o.wordsFixed
    ? '<p class="k7-page__note">' + esc(o.text ?? '') + '</p>'
    : kit.html.field({ id: 'hx-rule-text-' + o.key.replace(/[^\w-]/g, '-'), label: o.label ?? (o.text === undefined ? 'A new rule' : 'The rule'), value: o.text ?? '', placeholder: 'Ask before …', hint: o.hint, attrs: { maxlength: '200', 'data-rule-input': '' } });
  return kit.html.block({ attrs: { 'data-rule-editor': o.key }, body: words + (o.extra ?? '') +
    actionsHTML(buttonHTML('Save', { variant: 'primary', attrs: { 'data-rule-save': o.key } }), buttonHTML('Cancel', { variant: 'ghost', attrs: { 'data-rule-cancel': '' } }), o.removable ? buttonHTML('Remove', { variant: 'ghost', attrs: { 'data-rule-remove': o.key } }) : '') });
}

export function draftBlock(r: Rule, view: RulesView | null, o: { forWhom?: boolean } = {}): string {
  const excepts = (r.excepts ?? []).map((id) => view?.rules.find((x) => x.id === id)?.text ?? id);
  const who = o.forWhom !== false && r.bots && r.bots.length ? 'For ' + r.bots.join(', ') : '';
  return kit.html.block({ attrs: { 'data-draft': r.id }, body:
    kit.html.field({ id: 'hx-draft-' + r.id, label: 'Always allow', value: r.text, hint: [who, excepts.length ? 'Lets through: ' + excepts.join('; ') : '', (r.match ?? []).length ? 'Only: ' + (r.match ?? []).join(', ') : ''].filter(Boolean).join(' · ') || 'Does nothing until you save it.', attrs: { maxlength: '200', 'data-draft-input': '' } }) +
    actionsHTML(buttonHTML('Save rule', { variant: 'primary', attrs: { 'data-draft-save': r.id } }), buttonHTML('Discard', { variant: 'ghost', attrs: { 'data-draft-discard': r.id } })) });
}

export function rulesCard(o: { title: string; rows: readonly RuleRowOpts[]; part: string; count?: string; editor?: string }): string {
  if (!o.rows.length) return '';
  return '<div class="k7-section" data-part="' + esc(o.part) + '">' + kit.html.sectionHead({ title: o.title, ...(o.count ? { count: o.count } : {}) }) +
    kit.html.card({ variant: 'settings', rows: o.rows.map(ruleRow), attrs: { 'data-mark-reveal': 'hover' } }) + (o.editor ?? '') + '</div>';
}

export const ruleLimit = (text: string): string | null => (!text ? 'Write the rule first' : text.length > 200 ? 'A rule is one line of at most 200 characters' : null);

export const BUILT_IN = 'Bots can’t approve for you, edit rules, read keys or pay unasked.';
