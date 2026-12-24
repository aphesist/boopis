import { idFrom, kitAttrs, partAttrs, textOr } from '../util';
import type { Attrs, U } from '../util';
import { defineContract } from '../contract';

export type ProgressAmount = number | null | { read: number | null; total: number | null };

export function progressValue(a: ProgressAmount | undefined): number | null {
  if (a == null) return null;
  const v = typeof a === 'number' ? a : a.read == null || a.total == null || !(a.total > 0) ? NaN : a.read / a.total;
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
}

export function progressAria(v: number | null): Attrs {
  return v === null ? { 'aria-busy': 'true' } : { 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.floor(v * 100)) };
}

interface ProgressBase {
  value?: U<ProgressAmount>;
  caption?: U<string>;
  captionHTML?: U<string>;
  attrs?: U<Attrs>;
}
export type ProgressOpts = ProgressBase & ({ label: string; labelledBy?: U<string> } | { label?: U<string>; labelledBy: string });
export function progress(o: ProgressOpts): string {
  const v = progressValue(o.value), hasCap = o.caption != null || o.captionHTML != null;
  const name: Attrs = o.labelledBy ? { 'aria-labelledby': o.labelledBy } : { 'aria-label': o.label };
  const capId = hasCap ? idFrom('k7-pg-cap', (o.labelledBy ?? o.label ?? '') + '|' + (o.captionHTML ?? o.caption ?? '')) : null;
  return '<div class="k7-progress"' + kitAttrs('Progress', { 'data-indeterminate': v === null ? '' : null, ...(o.attrs ?? {}) }) + '>' +
    '<div class="k7-progress__bar"' + partAttrs('Bar', { role: 'progressbar', ...name, 'aria-describedby': capId, ...progressAria(v) }) + '>' +
    '<i class="k7-progress__fill"' + partAttrs('Fill', { style: v === null ? null : '--pg-v: ' + String(v) }) + '></i>' +
    '<i class="k7-progress__run"' + partAttrs('Run') + '></i></div>' +
    (hasCap ? '<div class="k7-progress__caption"' + partAttrs('Caption', { id: capId }) + '>' + textOr(o.caption, o.captionHTML) + '</div>' : '') + '</div>';
}

export const contract = defineContract<ProgressOpts>({
  name: 'Progress',
  folder: 'progress',
  layer: 'inline',
  summary: 'A thin accent bar for a download or a wait. With a value its fill moves to it and never past it; with none, a segment runs along the track while the bar is on screen.',
  exports: ['progress'],
  props: {
    label: 'its accessible name: what is coming along; optional when labelledBy is given',
    labelledBy: 'the id of visible words that name it instead (aria-labelledby)',
    value: 'a fraction 0..1, or { read, total } as the host reports bytes; left out or null, indeterminate. Clamped to 0..1',
    caption: 'words under the bar (a figure, a size), escaped; the bar is described by them (aria-describedby). The part has no words of its own',
    captionHTML: 'trusted kit markup under the bar in place of caption',
    attrs: 'extra attributes on its root: the app\'s handles (an id, data-*, aria-*)'
  },
  events: [],
  states: [
    'role="progressbar" with aria-valuenow (0 to 100, floored), aria-valuemin, aria-valuemax; aria-busy instead while indeterminate',
    'data-indeterminate', 'data-run (the segment runs: indeterminate and on screen)', 'data-jump (the value went back or became unknown: the fill moves at once)'
  ],
  parts: ['Bar', 'Fill', 'Run', 'Caption'],
  tokens: ['--accent', '--dur-3', '--dur-breathe', '--dur-shimmer', '--ease-io', '--ease-sharp', '--fs-xs', '--gap-s', '--lh-xs', '--progress-h', '--r-pill', '--text-dim', '--track-off'],
  a11y: 'role="progressbar" on the bar, named by `label` or `labelledBy` and described by its caption; a screen reader hears the percent, or that it is busy while nothing is known. It takes no focus. Values change in place (kit.setProgress), so nothing is announced twice.',
  boards: []
});
