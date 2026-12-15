/* The mock's reader (docs/specs/feedforward.md section 12): a catalogue of regular expressions answers `feedforward.read` in the page
   build, the lab and the UI tests, as the plugin's reader model answers it in the live app. Never imported by the live provider. */
import type { FeedforwardSource } from './provider';
import type { DecisionKind, DecisionOption } from './types';
import type { ReadMark, ReadRequest, ReadResult, ReadingOption } from './feedforward-types';

/** the options of a path decision come from the path: this folder, the whole tree, with its tests */
function pathOptions(t: string): DecisionOption[] {
  const p = t.split('/'), o: DecisionOption[] = [{ value: t, label: t, mono: true, desc: 'Only this folder' }];
  if (p.length > 1) o.push({ value: p[0] as string, label: p[0] as string, mono: true, desc: 'The whole ' + p[0] + ' tree' });
  o.push({ value: t + '+tests', label: t + ' and its tests', mono: true, desc: 'Tests may change too' });
  return o;
}
const optionsFor = (k: DecisionKind, text: string): readonly DecisionOption[] => k.options ?? pathOptions(text);
function guess(k: DecisionKind, text: string): string {
  for (const [re, v] of k.guess) if (new RegExp(re, 'i').test(text)) return v;
  return k.fallback === 'self' ? text : k.fallback;
}
const option = (o: DecisionOption): ReadingOption => ({ value: o.value, label: o.label, desc: o.desc, ...(o.mono ? { mono: true } : {}) });

/** the catalogue's marks for a text: each kind's words, in text order, none overlapping another */
export function catalogMarks(catalog: readonly DecisionKind[], text: string): ReadMark[] {
  const out: ReadMark[] = [];
  for (const k of catalog) {
    const re = new RegExp(k.pattern, 'gi'); let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const at = m.index, end = at + m[0].length;
      if (out.some((h) => at < h.at + h.text.length && end > h.at)) continue;
      out.push({ id: k.id + '|' + m[0].toLowerCase(), at, text: m[0], kind: k.id, reading: k.title, question: '', options: optionsFor(k, m[0]).map(option), guess: guess(k, m[0]), free: false });
      if (k.single) break;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** a reader over a catalogue: every read answers at once with the catalogue's marks, less what the person dropped */
export function catalogSource(catalog: () => readonly DecisionKind[]): FeedforwardSource {
  return {
    read(req: ReadRequest): Promise<ReadResult> {
      const dropped = new Set(req.prior.filter((p) => p.dropped).map((p) => p.id));
      const marks = catalogMarks(catalog(), req.draft).filter((m) => !dropped.has(m.id));
      return Promise.resolve({ rev: req.rev, stale: false, marks, assumptions: [], level: null });
    }
  };
}
