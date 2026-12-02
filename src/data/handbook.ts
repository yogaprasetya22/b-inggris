import type { HandbookEntry } from '../types/dev-english.ts';
import { HANDBOOK_CORE } from './handbookCore.ts';
import { HANDBOOK_EXTENDED } from './handbookExtended.ts';

export const SEED_HANDBOOK_ENTRIES: HandbookEntry[] = [
  ...HANDBOOK_CORE,
  ...HANDBOOK_EXTENDED,
];
