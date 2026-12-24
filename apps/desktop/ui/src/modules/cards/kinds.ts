import type { CardKind } from '@boopis/ui';
import type { Kind } from './types';
import { formKind } from './form';

export const KINDS: Record<CardKind, Kind> = { form: formKind };
