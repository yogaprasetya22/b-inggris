import type { HandbookEntry, HandbookExample, HandbookLevel } from '../types/dev-english.ts';
import { getHandbookFromDb, getUiConfigFromDb, upsertHandbookEntry } from './db.ts';
import { buildHandbookBreakdown } from './grammarBreakdown.ts';

interface DictionaryMeaning {
  partOfSpeech?: string;
  definitions?: Array<{
    definition?: string;
    example?: string;
    synonyms?: string[];
  }>;
  synonyms?: string[];
}

interface DictionaryApiResponseItem {
  word?: string;
  phonetic?: string;
  phonetics?: Array<{ text?: string; audio?: string }>;
  meanings?: DictionaryMeaning[];
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 7000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function translateText(text: string, from: 'en' | 'id', to: 'id' | 'en'): Promise<string> {
  const clean = text.trim();
  if (!clean) return '';
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${from}|${to}`;
  const data = await fetchJsonWithTimeout<{
    responseData?: { translatedText?: string };
    responseStatus?: number;
  }>(url, 6500);
  const translated = String(data?.responseData?.translatedText || '').trim();
  if (!translated || translated.toUpperCase().includes('MYMEMORY WARNING')) {
    return clean;
  }
  return translated;
}

function normalizeWordInput(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapPartOfSpeechMeta(
  word: string,
  pos: string
): {
  category: string;
  level: HandbookLevel;
  lessonId: number;
  quickFormula: string;
  trapNote: string;
  fallbackExamples: Array<{ en: string; context: string }>;
} {
  const cleanPos = pos.toLowerCase();
  if (cleanPos.includes('verb')) {
    return {
      category: 'Kata Kerja Internet',
      level: 'Dasar',
      lessonId: 2,
      quickFormula: `[Siapa] + ${word} + [Benda / to + Aksi]  |  He/She + ${word}s`,
      trapNote: `SALAH: "I am ${word} it" (kata kerja aksi jangan ditambah "am"!). Untuk He/She/It tambahkan -s, dan jika didahului "do not" kembali ke "${word}".`,
      fallbackExamples: [
        { en: `I ${word} this carefully every day.`, context: 'Pola Dasar (I/You/We)' },
        { en: `We need to ${word} before finishing.`, context: 'Gabung dengan to + kata kerja' },
        { en: `She ${word}s it clearly for the team.`, context: 'Subjek tunggal (He/She + s)' },
      ],
    };
  }
  if (cleanPos.includes('adjective')) {
    return {
      category: 'Kata Sifat & Kondisi Harian',
      level: 'Dasar',
      lessonId: 1,
      quickFormula: `[Subjek] + am / is / are + ${word}  |  a/the + ${word} + [Benda]`,
      trapNote: `Kata "${word}" adalah kata sifat, jadi WAJIB pakai jembatan am/is/are jika menjelaskan kondisi ("It is ${word}"), dan taruh DI DEPAN benda ("${word} idea").`,
      fallbackExamples: [
        { en: `This explanation is very ${word}.`, context: 'Pakai jembatan "is"' },
        { en: `We are ready to be more ${word}.`, context: 'Kondisi orang (are)' },
        { en: `Let us make a ${word} plan today.`, context: 'Diletakkan sebelum benda' },
      ],
    };
  }
  if (cleanPos.includes('adverb')) {
    return {
      category: 'Kata Keterangan',
      level: 'Menengah',
      lessonId: 4,
      quickFormula: `[Subjek] + [Aksi] + [Objek] + ${word}  |  ${word} + [Sifat]`,
      trapNote: `Kata keterangan "${word}" menjelaskan BAGAIMANA sebuah aksi dilakukan, taruh di belakang kata kerja atau tepat sebelum kata sifat.`,
      fallbackExamples: [
        { en: `Please read the question ${word}.`, context: 'Menjelaskan cara aksi' },
        { en: `The system saves progress ${word}.`, context: 'Di akhir kalimat' },
        { en: `It is ${word} simple once you try.`, context: 'Sebelum kata sifat' },
      ],
    };
  }
  if (cleanPos.includes('preposition') || cleanPos.includes('conjunction')) {
    return {
      category: 'Penghubung & Alur',
      level: 'Menengah',
      lessonId: 5,
      quickFormula: `[Bagian 1] + ${word} + [Benda / Kalimat]`,
      trapNote: `Perhatikan kata setelah "${word}": jika langsung diikuti kata kerja tanpa subjek setelah preposisi, tambahkan "-ing".`,
      fallbackExamples: [
        { en: `Use this rule ${word} your daily practice.`, context: 'Penggunaan umum' },
        { en: `Check the step ${word} submitting.`, context: 'Sebelum langkah berikutnya' },
        { en: `We test it ${word} the database is ready.`, context: 'Alur kerja' },
      ],
    };
  }
  return {
    category: 'Kosakata Benda & Konsep',
    level: 'Dasar',
    lessonId: 1,
    quickFormula: `a / the + ${word}  |  [Siapa] + have / need + a + ${word}`,
    trapNote: `Jangan membiarkan 1 benda berdiri sendiri tanpa penunjuk: tambahkan "a", "an", "the", atau "my" di depan "${word}".`,
    fallbackExamples: [
      { en: `I have a clear ${word} for this task.`, context: 'Dengan "a + benda"' },
      { en: `Check the ${word} before moving on.`, context: 'Dengan "the + benda"' },
      { en: `We share this ${word} with the whole team.`, context: 'Penggunaan bersama tim' },
    ],
  };
}

export async function lookupAndBuildHandbookEntry(
  rawQuery: string
): Promise<{ entry: HandbookEntry | null; created: boolean; reason?: string }> {
  const cleaned = normalizeWordInput(rawQuery);
  if (!cleaned || cleaned.length < 2) {
    return { entry: null, created: false, reason: 'Kata pencarian terlalu pendek.' };
  }

  const existing = getHandbookFromDb();
  const foundExisting = existing.find(
    (e) =>
      e.keyword.toLowerCase() === cleaned ||
      e.aliases.some((a) => a.toLowerCase() === cleaned)
  );
  if (foundExisting) {
    return { entry: foundExisting, created: false };
  }

  let targetWord = cleaned.split(' ')[0];
  let dictData = await fetchJsonWithTimeout<DictionaryApiResponseItem[]>(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(targetWord)}`
  );

  // If Indonesian word or unknown form, translate Indonesian -> English first and retry Dictionary API
  if (!dictData || !Array.isArray(dictData) || dictData.length === 0) {
    const translatedToEn = normalizeWordInput(await translateText(cleaned, 'id', 'en'));
    const candidate = translatedToEn.replace(/^(to|a|an|the)\s+/i, '').split(' ')[0];
    if (candidate && candidate !== targetWord) {
      targetWord = candidate;
      const retryExisting = existing.find((e) => e.keyword.toLowerCase() === targetWord);
      if (retryExisting) {
        return { entry: retryExisting, created: false };
      }
      dictData = await fetchJsonWithTimeout<DictionaryApiResponseItem[]>(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(targetWord)}`
      );
    }
  }

  const firstItem = Array.isArray(dictData) ? dictData[0] : null;
  const meanings = firstItem?.meanings || [];
  const primaryMeaning = meanings[0];
  const primaryPos = primaryMeaning?.partOfSpeech || '';
  const firstDef = primaryMeaning?.definitions?.[0]?.definition || '';

  // Parallel free API lookups: Datamuse synonyms/def fallback + Indonesian meaning translation
  const [datamuseList, meaningIdRaw, defIdRaw] = await Promise.all([
    fetchJsonWithTimeout<Array<{ word?: string; defs?: string[] }>>(
      `https://api.datamuse.com/words?sp=${encodeURIComponent(targetWord)}&md=dp&max=2`
    ),
    translateText(targetWord, 'en', 'id'),
    firstDef ? translateText(firstDef, 'en', 'id') : Promise.resolve(''),
  ]);

  const dmDefRaw = datamuseList?.[0]?.defs?.[0];
  if (!firstItem && !dmDefRaw && meaningIdRaw.toLowerCase() === targetWord) {
    return {
      entry: null,
      created: false,
      reason: `Kata "${rawQuery}" belum ditemukan di kamus publik.`,
    };
  }

  const resolvedPos =
    primaryPos ||
    (dmDefRaw?.startsWith('v\t')
      ? 'verb'
      : dmDefRaw?.startsWith('adj\t')
      ? 'adjective'
      : dmDefRaw?.startsWith('adv\t')
      ? 'adverb'
      : 'noun');

  const meta = mapPartOfSpeechMeta(targetWord, resolvedPos);
  const phonetic =
    firstItem?.phonetic ||
    firstItem?.phonetics?.find((p) => p.text)?.text ||
    undefined;
  const audioUrl =
    firstItem?.phonetics?.find((p) => p.audio && p.audio.startsWith('http'))?.audio ||
    undefined;

  const meaningIdClean = (meaningIdRaw || targetWord).toLowerCase().replace(/[.,;!?]+$/, '').trim();
  const defExplainClean = defIdRaw || meaningIdClean;

  const dictExamples: Array<{ en: string; context: string }> = [];
  for (const m of meanings) {
    for (const d of m.definitions || []) {
      if (d.example && d.example.length >= 8 && d.example.length <= 95) {
        dictExamples.push({
          en: d.example,
          context: `Contoh Kamus (${m.partOfSpeech || resolvedPos})`,
        });
      }
      if (dictExamples.length >= 2) break;
    }
    if (dictExamples.length >= 2) break;
  }

  const combinedEnExamples = [...dictExamples, ...meta.fallbackExamples].slice(0, 3);
  const translatedExamples = await Promise.all(
    combinedEnExamples.map(async (item) => ({
      context: item.context,
      en: item.en,
      id: await translateText(item.en, 'en', 'id'),
    }))
  );

  const synonyms = Array.from(
    new Set([
      ...(primaryMeaning?.synonyms || []).slice(0, 3),
      ...(primaryMeaning?.definitions?.[0]?.synonyms || []).slice(0, 2),
    ])
  ).map((s) => s.toLowerCase());

  const idSlug = `hb-net-${targetWord.replace(/[^a-z0-9]+/g, '-')}`;
  const entry: HandbookEntry = {
    id: idSlug,
    keyword: targetWord,
    aliases: Array.from(new Set([meaningIdClean, cleaned, ...synonyms].filter(Boolean))),
    meaningId: meaningIdClean,
    category: meta.category,
    level: meta.level,
    source: 'internet',
    phonetic,
    audioUrl,
    partOfSpeech: resolvedPos,
    quickFormula: meta.quickFormula,
    simpleExplain: `"${targetWord}" (${resolvedPos}) artinya ${meaningIdClean}. ${defExplainClean ? `Makna lengkapnya: ${defExplainClean}.` : ''} Ikuti kotak rumus di atas agar langsung bisa menyusun kalimat.`,
    trapNote: meta.trapNote,
    examples: translatedExamples as HandbookExample[],
    lessonId: meta.lessonId,
  };
  entry.breakdown = buildHandbookBreakdown(entry);

  upsertHandbookEntry(entry);
  return { entry, created: true };
}

export async function syncPopularInternetBatch(limit = 12): Promise<{
  added: HandbookEntry[];
  skipped: number;
  remainingQueue: number;
  totalCount: number;
}> {
  const safeLimit = Math.max(1, Math.min(25, Number(limit || 12)));
  const config = getUiConfigFromDb();
  const existing = getHandbookFromDb();
  const existingSet = new Set(existing.map((e) => e.keyword.toLowerCase()));

  const candidates = (config.internetWordQueue || []).filter(
    (word) => !existingSet.has(word.toLowerCase())
  );
  const batch = candidates.slice(0, safeLimit);
  const added: HandbookEntry[] = [];
  let skipped = 0;

  // Bounded concurrency (3 at a time) keeps public APIs responsive and fast.
  const concurrency = 3;
  for (let i = 0; i < batch.length; i += concurrency) {
    const chunk = batch.slice(i, i + concurrency);
    const results = await Promise.all(chunk.map((word) => lookupAndBuildHandbookEntry(word)));
    for (const r of results) {
      if (r.entry && r.created) added.push(r.entry);
      else skipped += 1;
    }
  }

  return {
    added,
    skipped,
    remainingQueue: Math.max(0, candidates.length - batch.length),
    totalCount: getHandbookFromDb().length,
  };
}
