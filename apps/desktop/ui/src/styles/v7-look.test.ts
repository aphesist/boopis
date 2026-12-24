import { expect, it } from 'vitest';
import { lookCSS } from './v7-look';

it('standard corners are the tokens\' own, so nothing is written for them; rounder ones are the tokens\' second set, on every v7 root', () => {
  const second = (): string => '--r-card:20px';
  expect(lookCSS({ corners: 'standard' }, second)).toBe('');
  expect(lookCSS({ corners: 'rounder' }, second)).toMatch(/data-ui="v7"[^{]*\{\s*--r-card:20px/);
  expect(lookCSS({ corners: 'rounder' }, () => ''), 'no stylesheet loaded').toBe('');
});
