import { kit, SHAPES } from '@boopis/ui';
import { frames, line, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

const COLOURS = ['#4fc9a8', '#e0a458', '#d0607a', '#5b5bd6', '#8a8f98'];
const orb = (shape: string): string => kit.html.avatar({ bot: { shape, color: '#4fc9a8', name: shape }, size: 28, still: true });
function group(label: string, faces: readonly string[], chosen: number, round = false, tile = false): string {
  return '<div style="padding:var(--sel-pad)"><div class="k7-swatches" role="radiogroup" aria-label="' + label + '">' + (tile ? kit.html.selectedMark({ variant: 'tile' }) : '') + faces.map((f, i) =>
    '<button type="button" class="k7-reset" role="radio" style="display:inline-grid;border-radius:var(--r-pill)" aria-label="' + label + ' ' + String(i + 1) + '" aria-checked="' + String(i === chosen) + '" tabindex="' + (i === chosen ? '0' : '-1') + '">' +
    (tile ? f : kit.html.selectedMark({ variant: 'contour', face: f, round })) + '</button>').join('') + '</div></div>';
}
const WORDS = ['Default', 'Larger', 'Largest by far', 'S'];
const words = (chosen: number, measure = false): string => '<div style="padding:var(--sel-pad)"><div class="k7-swatches" role="radiogroup" aria-label="Size"' + (measure ? ' data-sel-measure' : '') + '>' + kit.html.selectedMark({ variant: 'tile' }) +
  WORDS.map((w, i) => '<button type="button" class="k7-reset" role="radio" style="height:var(--seg-item-h);padding:0 var(--pad-chip)" aria-checked="' + String(i === chosen) + '" tabindex="' + (i === chosen ? '0' : '-1') + '">' + w + '</button>').join('') + '</div></div>';
async function midSlide(root: HTMLElement, measure: boolean): Promise<void> {
  line(root, words(2, measure)); kit.wire(root);
  await frames(3);
  const group = root.querySelector<HTMLElement>('[role="radiogroup"]'), mm = window.matchMedia;
  group?.style.setProperty('--dur-motion', '592ms');
  window.matchMedia = (q: string): MediaQueryList => ({ ...mm.call(window, q), matches: false });
  root.querySelectorAll<HTMLElement>('[role="radio"]')[1]?.click();
  await new Promise((r) => { setTimeout(r, 0); });
  window.matchMedia = mm;
  for (const a of group?.querySelector('.k7-selmark[data-variant="tile"]')?.getAnimations({ subtree: true }) ?? []) { a.pause(); a.currentTime = 190; }
}
const dot = (hex: string): string => '<i style="display:block;width:var(--ctl-s);height:var(--ctl-s);border-radius:var(--r-pill);background:' + hex + '"></i>';
const glyphFace = '<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path fill="#d0607a" d="M14 1l3.6 9.2h9.9l-8 6 3 9.8L14 20.3 5.5 26l3-9.8-8-6h9.9z"/></svg>';

const OUT = { allow: { 'geometry.contain': { reason: 'the mark stands outside its item by design', el: 'k7-reset' } } } as const;

export default {
  id: 'kit/selected-mark', title: 'SelectedMark', area: 'components', kind: 'component', covers: ['kit.selectedMark'],
  states: {
    typical: stage(['typical'], ({ root }) => { line(root, group('Shape', SHAPES.slice(0, 5).map(orb), 1)); line(root, group('Colour', COLOURS.map(dot), 2, true)); kit.wire(root); }, OUT),
    'any face': stage(['variant'], ({ root }) => {
      line(root, '<div style="padding:var(--sel-pad);display:flex;gap:var(--sp-3)">' + kit.html.selectedMark({ variant: 'contour', face: glyphFace, on: true }) + kit.html.selectedMark({ variant: 'contour', face: orb('cloud'), on: true }) + kit.html.selectedMark({ variant: 'contour', face: dot('#5b5bd6'), on: true, round: true }) + '</div>');
      kit.wire(root);
    }),
    long: stage(['long'], ({ root }) => { line(root, group('Shape', SHAPES.map(orb), 14)); kit.wire(root); }, { width: 240, ...OUT }),
    tile: stage(['variant'], ({ root }) => { line(root, group('Shape', SHAPES.slice(0, 5).map(orb), 1, false, true)); line(root, group('Colour', COLOURS.map(dot), 2, false, true)); kit.wire(root); }, OUT),
    'tile, widths': stage(['variant'], ({ root }) => { line(root, words(2)); kit.wire(root); }, OUT),
    'tile, mid-slide': stage(['variant'], async ({ root }) => { await midSlide(root, false); }, OUT),
    'tile, measured, mid-slide': stage(['variant'], async ({ root }) => { await midSlide(root, true); }, OUT),
    'tile, long': stage(['long'], ({ root }) => { line(root, group('Shape', SHAPES.map(orb), 9, false, true)); kit.wire(root); }, { width: 240, ...OUT }),
    'tile, focus': stage(['focus'], ({ root }) => { line(root, group('Shape', SHAPES.slice(0, 5).map(orb), 1, false, true)); kit.wire(root); }, { force: [{ sel: '[role="radio"]:is(:nth-child(3), :nth-child(5))', state: 'focus' }], ...OUT }),
    focus: stage(['focus'], ({ root }) => { line(root, group('Shape', SHAPES.slice(0, 5).map(orb), 1)); line(root, group('Colour', COLOURS.map(dot), 2, true)); kit.wire(root); },
      { force: [{ sel: '[role="radio"]:is(:nth-child(2), :nth-child(4))', state: 'focus' }], ...OUT })
  }
} satisfies Story;
