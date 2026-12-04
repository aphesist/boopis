/* SelectedMark (Q-10): how a chosen item shows it. Contour: a neutral ring round any face's own outline (bot looks). Tile: a grey tile that
   slides to the chosen item on the standard motion (everywhere else); choose another to see it move. */
import { kit, SHAPES } from '@boopis/ui';
import { line, stage } from '../../../lab/story';
import type { Story } from '../../../lab/types';

const COLOURS = ['#4fc9a8', '#e0a458', '#d0607a', '#5b5bd6', '#8a8f98'];
const orb = (shape: string): string => kit.html.avatar({ bot: { shape, color: '#4fc9a8', name: shape }, size: 28, still: true });
/* a radio group drawn as the pickers draw one: each item a 28 circle holding its marked face (no host ring, so only the mark shows) */
function group(label: string, faces: readonly string[], chosen: number, round = false, tile = false): string {
  return '<div style="padding:var(--sel-pad)"><div class="k7-swatches" role="radiogroup" aria-label="' + label + '">' + (tile ? kit.html.selectedMark({ variant: 'tile' }) : '') + faces.map((f, i) =>
    '<button type="button" class="k7-reset" role="radio" style="display:inline-grid;border-radius:var(--r-pill)" aria-label="' + label + ' ' + String(i + 1) + '" aria-checked="' + String(i === chosen) + '" tabindex="' + (i === chosen ? '0' : '-1') + '">' +
    (tile ? f : kit.html.selectedMark({ variant: 'contour', face: f, round })) + '</button>').join('') + '</div></div>';
}
const WORDS = ['Default', 'Larger', 'Largest by far', 'S'];
/* items of different widths: the tile takes each one's width as it slides */
const words = (chosen: number): string => '<div style="padding:var(--sel-pad)"><div class="k7-swatches" role="radiogroup" aria-label="Size">' + kit.html.selectedMark({ variant: 'tile' }) +
  WORDS.map((w, i) => '<button type="button" class="k7-reset" role="radio" style="height:var(--seg-item-h);padding:0 var(--pad-chip)" aria-checked="' + String(i === chosen) + '" tabindex="' + (i === chosen ? '0' : '-1') + '">' + w + '</button>').join('') + '</div></div>';
const dot = (hex: string): string => '<i style="display:block;width:var(--ctl-s);height:var(--ctl-s);border-radius:var(--r-pill);background:' + hex + '"></i>';
const glyphFace = '<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path fill="#d0607a" d="M14 1l3.6 9.2h9.9l-8 6 3 9.8L14 20.3 5.5 26l3-9.8-8-6h9.9z"/></svg>';

/* the mark is drawn outside its item by design: a ring 2 to 3.5 px out, a tile 5 px out */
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
    'tile, long': stage(['long'], ({ root }) => { line(root, group('Shape', SHAPES.map(orb), 9, false, true)); kit.wire(root); }, { width: 240, ...OUT }),
    'tile, focus': stage(['focus'], ({ root }) => { line(root, group('Shape', SHAPES.slice(0, 5).map(orb), 1, false, true)); kit.wire(root); }, { force: [{ sel: '[role="radio"]:is(:nth-child(3), :nth-child(5))', state: 'focus' }], ...OUT }),
    /* focus on an item that is not chosen and on one that is: the accent outline, past the neutral ring */
    focus: stage(['focus'], ({ root }) => { line(root, group('Shape', SHAPES.slice(0, 5).map(orb), 1)); line(root, group('Colour', COLOURS.map(dot), 2, true)); kit.wire(root); },
      { force: [{ sel: '[role="radio"]:is(:nth-child(2), :nth-child(4))', state: 'focus' }], ...OUT })
  }
} satisfies Story;
