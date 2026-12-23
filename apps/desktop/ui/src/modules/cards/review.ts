import { esc, kit } from '@boopis/ui';
import type { FormReview } from '../../data/form-review';

const plain = (s: string): string => s.replace(/`/g, '');
type Facts = FormReview['first'];
const factsHTML = (facts: Facts): string => kit.html.card({ variant: 'pane', rows: facts.map(([label, sub]) => ({ label: plain(label), wrap: true, ...(sub ? { sub: plain(sub) } : {}) })) });
const partHTML = (title: string, body: string): string => '<section class="cd-review__part" aria-label="' + esc(title) + '">' + kit.html.sectionHead({ title }) + body + '</section>';
export function reviewHTML(r: FormReview): string {
  const runs = r.runs.map((x) => '<p class="k7-field__hint">' + esc(plain(x.what)) + '</p>' + kit.html.well({ text: x.command, label: x.what, wrap: true })).join('');
  const files = r.files.length ? '<p class="k7-field__hint">Files it writes</p>' + kit.html.well({ text: r.files.join('\n'), label: 'Files it writes', wrap: true }) : '';
  return '<div class="cd-review" data-store-item>' + (r.first.length ? partHTML('Before you install', factsHTML(r.first)) : '') + partHTML('What you allow', factsHTML(r.allows)) +
    (runs ? partHTML('What you allow it to run', runs) : '') + partHTML('What was checked', factsHTML(r.checked)) + kit.html.disclosure({ summary: 'Details', after: factsHTML(r.details) + files }) + '</div>';
}
export function readFirst(card: HTMLElement): void {
  card.tabIndex = -1; card.focus({ preventScroll: true });
  const page = card.closest<HTMLElement>('.k7-dialog__body'); if (page) page.scrollTop = 0;
}
