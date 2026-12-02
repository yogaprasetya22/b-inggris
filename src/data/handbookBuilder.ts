import type { HandbookEntry, HandbookLevel } from '../types/dev-english.ts';

export type HandbookExampleTuple = [en: string, id: string, context?: string];

export function hb(
  id: string,
  keyword: string,
  aliases: string[],
  meaningId: string,
  category: string,
  level: HandbookLevel,
  lessonId: number,
  quickFormula: string,
  simpleExplain: string,
  trapNote: string,
  examples: HandbookExampleTuple[]
): HandbookEntry {
  return {
    id,
    keyword,
    aliases,
    meaningId,
    category,
    level,
    lessonId,
    quickFormula,
    simpleExplain,
    trapNote,
    examples: examples.map(([en, idText, context]) => ({
      en,
      id: idText,
      context: context || 'Contoh Sehari-hari',
    })),
  };
}
