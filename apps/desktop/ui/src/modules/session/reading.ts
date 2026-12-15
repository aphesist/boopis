/* The session composer's side of feedforward (docs/specs/feedforward.md, ADR-0064): the reader on the composer's text, its marks
   drawn as the kit's Mark, the line's "Will assume" and "Sent with it" hints, the menu a mark opens, and what travels on send. */
import { announce, kit, modelMark } from '@boopis/ui';
import { loadFeedforward, readsHere } from '../../core/settings';
import { data } from '../../data';
import type { FeedforwardCommit, ModelChoice, ReadRequest, ReadResult } from '../../data';
import { routeMentions } from '../../data/mentions';
import { costAssume, makeReader } from './feedforward';
import { currentChoice, smartPreview } from './model-menu';
import { v7Attrs } from './s0';

type OpenOver = (trigger: HTMLElement, m: Parameters<typeof kit.openMenu>[1]) => HTMLElement | null;
const called = (m: string): string => modelMark.called(m);

/** the model that will answer `text`: one named in it, else Smart's pick for it, else the chosen one (the reader is of its provider) */
export function answeringFor(text: string, attachments: number): ModelChoice | null {
  const G = data().details.governance.get(), choices = data().details.choices.get();
  const r = routeMentions(text, choices, called);
  if (r.kind === 'one') return r.choice;
  if (G.smart) return smartPreview(choices, { text, attachments })?.choice ?? null;
  return currentChoice(choices, G.model) ?? null;
}
/** the UTF-16 offset of the caret in a composer's text (as `textContent` counts), or its end */
function caretIn(t: HTMLElement): number {
  const sel = getSelection(), end = (t.textContent ?? '').length;
  const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  if (!r || !t.contains(r.endContainer)) return end;
  const before = document.createRange(); before.selectNodeContents(t); before.setEnd(r.endContainer, r.endOffset);
  return before.toString().length;
}
/** where an element of a composer's text starts in its `textContent` */
function offsetOf(t: HTMLElement, el: Node): number {
  const before = document.createRange(); before.selectNodeContents(t); before.setEndBefore(el);
  return before.toString().length;
}

export interface ReadingHost {
  sessionId(): string; attachments(): number; text(): HTMLElement | null;
  /** the words answer the one blank that waits (blanks spec 4.1): nothing is read, nothing travels */ answersBlank(): boolean;
  /** the marks or the row changed: the composer draws its line again */ redraw(): void;
  /** the reader in place of the provider's (the first run's Try it watches its first answer) */ read?: (req: ReadRequest) => Promise<ReadResult>;
  /** a recording replayed (the first run's Try it with no model): no model answers, nothing is governed, and it is read all the same */ recorded?: boolean;
}

export function composerReading(slot: HTMLElement, h: ReadingHost) {
  let composing = false, frame = 0;
  const value = (): string => h.text()?.textContent ?? '';
  const reader = makeReader({
    read: (req) => (h.read ? h.read(req) : data().feedforward.read(req)),
    on: () => (h.recorded || readsHere('sessions')) && !h.answersBlank(),
    answering: (t) => { if (h.recorded) return { provider: '', model: '' }; const c = answeringFor(t, h.attachments()); return c ? { provider: c.provider, model: c.model } : null; },
    sessionId: () => h.sessionId() || null,
    governed: () => !h.recorded && data().details.governance.get().governed,
    /* an input method composes, or a list is open: no read now (section 4) */
    busy: () => composing || !!document.querySelector('.k7-menu[data-floating]'),
    changed: () => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; marks(); h.redraw(); }); }
  });
  /** the marks where they stand now (the reader moves them with the text) */
  function marks(): void { const t = h.text(); if (t && !composing) kit.composerMarks(t, () => reader.marks().map((m) => ({ at: m.at, text: m.text, kind: m.kind, chosen: m.chosen }))); }
  /** the text changed: the marks move with it and a read is scheduled (`now`: a draft put back is read without waiting) */
  function typed(now = false): void { const t = h.text(); reader.input(value(), t ? caretIn(t) : value().length, now); }
  slot.addEventListener('compositionstart', () => { composing = true; });
  slot.addEventListener('compositionend', () => { composing = false; typed(); });

  return {
    marks, typed,
    /** the row as the reader holds it (what is assumed, quietly or not, and what the person picked) */ row: () => reader.row(),
    /** the line's hints: `first` (to whom it goes, what typing does) wins the start of the line; else what will be assumed */
    hints(first: string): { hint: string; hintEnd: string; shows: boolean } {
      const row = reader.row();
      const assumed = row.assumed.length ? 'Will assume: ' + row.assumed.join(', ') : '';
      return { hint: first || assumed, hintEnd: row.chosen.length ? 'Sent with it: ' + row.chosen.join(', ') : '', shows: !first };
    },
    /** a mark's menu: the question, the options best first (the one in force checked), the cards' "Something else" Field where the
        reader takes a typed answer, and "Leave it as words" (section 9) */
    open(anchor: HTMLElement, openOver: OpenOver, done: () => void, how: { plain?: boolean; typing?: boolean } = {}): void {
      const t = h.text(); if (!t || !t.contains(anchor)) return;
      const r = reader.at(offsetOf(t, anchor));
      if (!r) return;
      const title = r.question || r.reading + ' "' + r.text + '"';
      const own = r.chosen && !r.options.some((x) => x.value === r.value) ? r.value : '';
      const foot = r.free && (!how.plain || how.typing) ? kit.html.field({ id: 'ff-typed-' + r.id.replace(/[^\w-]/g, ''), label: 'Something else', value: own, attrs: { 'data-ff-typed': '' } }) : undefined;
      const after = (): void => { marks(); done(); };
      const menu = openOver(anchor, {
        label: title, place: 'above', align: 'start', attrs: v7Attrs(), ...(foot ? { foot } : {}),
        entries: [{ heading: title }, ...r.options.map((x) => ({ label: x.label, value: x.value, desc: x.desc, checked: x.value === r.value, role: 'menuitemradio' })), '-',
          /* plain (the first run's Try it, board O-P04b): the options, then Something else, which asks for the words in the same place */
          ...(how.plain ? (r.free && !how.typing ? [{ label: 'Something else…', value: '__else', leadHTML: '<span class="k7-mrow__check" aria-hidden="true"></span>' }] : []) : [{ label: 'Leave it as words', value: '__drop', icon: 'close' }, { heading: 'Dashed is my guess, solid your choice' }])],
        onSelect: (v) => { if (v === '__else') { requestAnimationFrame(() => { this.open(anchor, openOver, done, { plain: true, typing: true }); }); return; } if (v === '__drop') { reader.drop(r.id); announce('Dropped ' + r.text); } else reader.choose(r.id, v); after(); }
      });
      menu?.querySelector<HTMLInputElement>('[data-ff-typed]')?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault(); e.stopPropagation();
        const v = (e.target as HTMLInputElement).value.trim();
        if (v) reader.choose(r.id, v, true);
        kit.closeMenu(); after();
      });
    },
    /** what goes with the message (section 7.1): everything the row shows, or the picks alone (the setting, or a hint hid the row) */
    send(rowShows: boolean): { assume: string[]; feedforward?: FeedforwardCommit } {
      const ff = h.answersBlank() ? null : reader.commit(loadFeedforward().travels === 'picked' || !rowShows ? 'picked' : 'row');
      const assume = [...(ff?.readings ?? []).map((x) => '>' + x.label), costAssume(data().details.governance.get())];
      reader.forget();
      return ff ? { assume, feedforward: ff } : { assume };
    },
    /** another draft is put in the text: this one's readings are forgotten */ forget: (): void => { reader.forget(); },
    /** what the words do changed (a blank opened): off clears the marks */ refresh: (): void => { reader.refresh(); }
  };
}
