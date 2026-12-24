import { frag } from '../core/dom';
import { isRoute, lastModel, modelFamily, modelHTML, modelMark as modelMarkEl, parseRoute, routeHTML, swapMark, families as modelFamilies } from './model-mark';
import { shortName, aliasOf, canon, modelName, providerName, sameModel, splitRef } from './model-name';
import { addressesYou, codeHTML, fileChipHTML, fileSpans, fileWords, inlineHTML, plainHTML, markdownHTML, mentionHandles, mentionsOutside, mentionSpans, mentionTarget, pathCandidate, pathCandidates, pathHTML, resolveMentions, splitBlocks, upgradePaths } from './markdown';
import { arrive, codeOf, markdown as markdownEl, streamMarkdown, wireMarkdown } from './md-view';
import { stack } from './stack';
import type { StackOpts } from './stack';
import type { ModelOpts, ModelRef } from './model-mark';

export { kit, kitVariants, MOD_MARK, parseLiteral, setTokenReader } from './v7';
export type * from './v7';

export { icon, iconNames } from './icons';
export { announce } from './announce';
export { copyText } from './clipboard';
export { esc } from '../core/dom';

export { orb, orbHtml, isInkBot, liven, glance, oc, startGlance, paintLook, repaintLook, restReact, followState, settle } from './orb';
export { forget as forgetState } from './orb-follow';
export { DONE_HOLD_MS } from './orb-states';
export type { OrbOpts } from './orb';
export { botLabel, botState, STATES } from './bot-state';
export type { BotLike } from './bot-state';
export { lookOf, lookFor, lookAttrs, drawnColour, sameLook, shapeOf, colourOf, colourName, rollLook, SWATCHES, SHAPES, DRAFT_COLOR } from './look';
export type { Look, LookSource, RollOpts } from './look';
export { stack, clusterLayout, namesList, stackSplit } from './stack';
export type { ClusterPlace, StackOpts } from './stack';
export const stackOf = (o: StackOpts): HTMLElement => frag(stack(o));
export { flushParked, holdOutsideDock, releaseOutsideDock } from './orb-runtime';
export { orbsDrawn, orbState, setupOrbs } from './orb-worker/host';
export { installLogoRuntime } from './logo-runtime';
export { FACE_SCALE_MAX, REST_REACTION } from './orb-pose';

export const modelMark = Object.assign(modelMarkEl, { called: modelName, short: shortName, provider: providerName, same: sameModel, split: splitRef, canon, aliasOf, family: modelFamily, parse: parseRoute, last: lastModel, isRoute, swap: swapMark, families: modelFamilies });
export { markHTML, modelHTML, routeHTML, isKnownModel } from './model-mark';
export type { ModelRef, ModelOpts, MarkOpts, ModelFamily } from './model-mark';
export const modelEl = (ref: ModelRef, o?: ModelOpts): HTMLElement => frag(modelHTML(ref, o));
export const routeEl = (text: string, o?: ModelOpts): HTMLElement => frag(routeHTML(text, o));

export const markdown = Object.assign(markdownEl, {
  html: markdownHTML, inline: inlineHTML, plain: plainHTML, files: fileSpans, fileWords, fileChip: fileChipHTML, code: codeHTML, blocks: splitBlocks, stream: streamMarkdown, arrive, wire: wireMarkdown, codeOf,
  outsiders: mentionsOutside, handles: mentionHandles, resolve: resolveMentions, target: mentionTarget, spans: mentionSpans, toYou: addressesYou,
  path: pathHTML, pathCandidate, candidates: pathCandidates, upgradePaths
});
export { inlineCodeHTML, pathCandidates, upgradePaths, EVERYONE_HANDLES, HUMAN_HANDLE, MENTION_SOURCE } from './markdown';
export type { MarkdownCtx, MdBot, PathTarget, Block as MarkdownBlock, MentionSpan, MentionTarget } from './markdown';

export { layer, popover } from './layer';
export { tooltip } from './tooltip';
export { keyboardFocus, modality, startModality } from './modality';
export { squircle } from './squircle';
export { scrollClass, SCROLL_AXES } from './scroll';
export type { ScrollAxis, ScrollOpts } from './scroll';
export { scrollEdges } from './scroll-edges';
export { keepPlace } from './keep-place';
export { botColours } from './v7/avatar/avatar';
export type { KeepPlace, KeepPlaceOpts } from './keep-place';

export { card, setCardFactory } from './card-registry';
export type { CardFactory, CardSize, CardKind, CardOpts, CardLike, CardData } from './card-registry';

export { SIGNIN_BRANDS, signinButton, signinLabel, signinLogo, signinMark } from './signin-marks';
export type { SigninBrand, SigninButtonOpts } from './signin-marks';
export { labMark, hasLabMark } from './lab-mark';
export type { LabMarkOpts } from './lab-mark';
export { serviceMarkOf, publisherMarkOf, monogram, serviceMarks, serviceMark, packageOf, tileMarkOf, brandMarkHTML, itemTile, connectorKey } from './item-mark';
export type { ItemRef, ServiceMark } from './item-mark';
export type { SelectEntry, SelectGroup, SelectOption, MenuEntry, MenuItem } from './select-entries';
