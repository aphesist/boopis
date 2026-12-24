import { setCardFactory } from '@boopis/ui';
import type { CardFactory } from '@boopis/ui';
import { create } from './card';
import type { Data } from './types';

setCardFactory(((kind, data, opts) => create(kind, data as Data, opts)) as CardFactory);

export { create as createCard };
export type { HxCard, CardActionDetail, CardStateDetail } from './card';
export type { Data as CardData } from './types';
