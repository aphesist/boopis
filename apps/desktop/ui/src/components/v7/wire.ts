import { wireRestOrb } from './avatar/behaviour';
import { wireActions, wireHold } from './button/behaviour';
import { wireCheckRow, wireRowAction } from './card/behaviour';
import { wireChip } from './chip/behaviour';
import { wireCommandPalette } from './command-palette/behaviour';
import { wireComposer } from './composer/behaviour';
import { wireDisclosure } from './disclosure/behaviour';
import { wireFieldGrow } from './field/behaviour';
import { wireHoverBar } from './hover-bar/behaviour';
import { wireScrollFrame } from './scroll-frame/behaviour';
import { wireTiles } from './tiles/behaviour';
import { wireInfo, wireMark } from './mark/behaviour';
import { wireMenu } from './menu/behaviour';
import { wireModView } from './mod-view/behaviour';
import { wireProgress } from './progress/behaviour';
import { wireQueue } from './queue/behaviour';
import { wireSegmented } from './segmented/behaviour';
import { wireSelectedMark } from './selected-mark/behaviour';
import { wireSetupPage } from './setup-page/behaviour';
import { wireSwatches } from './swatches/behaviour';
import { wireSwitch } from './switch/behaviour';

const WIRED = new WeakMap<Element, Set<string>>();
const once = (el: Element, key: string): boolean => { let s = WIRED.get(el); if (!s) WIRED.set(el, (s = new Set())); if (s.has(key)) return false; s.add(key); return true; };
const WIRES: ReadonlyArray<readonly [string, (el: HTMLElement) => void]> = [
  ['.k7-seg', wireSegmented],
  ['.k7-switch', (el) => wireSwitch(el as HTMLButtonElement)],
  ['.k7-chip', (el) => wireChip(el as HTMLButtonElement)],
  ['.k7-swatches[role="radiogroup"]', wireSwatches],
  ['.k7-selmark', wireSelectedMark],
  ['.k7-progress', wireProgress],
  ['.k7-acts', wireActions],
  ['[data-hold]', wireHold],
  ['[data-disclose]', wireDisclosure],
  ['[data-kit~="Menu"]', wireMenu],
  ['[data-kit~="CommandPalette"]', wireCommandPalette],
  ['.k7-mark', wireMark],
  ['.k7-info', wireInfo],
  ['.k7-composer', wireComposer],
  ['.k7-field__box[data-kind="multiline"] > textarea', (el) => wireFieldGrow(el as HTMLTextAreaElement)],
  ['.k7-row[data-action]', wireRowAction],
  ['.k7-row[data-check]', wireCheckRow],
  ['.k7-file[data-action]', wireRowAction],
  ['.k7-hoverbar', wireHoverBar],
  ['.k7-sframe', wireScrollFrame],
  ['.k7-tiles[data-variant="goals"], .k7-tiles[data-variant="labs"]', wireTiles],
  ['.k7-queue[data-variant="mod"]', wireQueue],
  ['.k7-mv', wireModView],
  ['.k7-setup', wireSetupPage],
  ['.ui-orb[data-orb-rest]', wireRestOrb]
];
export function wire<T extends Element>(root: T): T {
  for (const [sel, fn] of WIRES) {
    if (root.matches(sel) && once(root, sel)) fn(root as unknown as HTMLElement);
    for (const el of root.querySelectorAll<HTMLElement>(sel)) if (once(el, sel)) fn(el);
  }
  return root;
}
