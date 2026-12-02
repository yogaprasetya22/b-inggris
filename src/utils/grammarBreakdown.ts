import type {
  ExampleWordToken,
  GrammarRoleType,
  GrammarSlotGuide,
  HandbookBreakdown,
  HandbookEntry,
} from '../types/dev-english.ts';

const SUBJECT_PRONOUNS: Record<string, string> = {
  i: 'Pelaku: Saya',
  you: 'Pelaku: Kamu',
  we: 'Pelaku: Kami / Kita',
  they: 'Pelaku: Mereka',
  he: 'Pelaku: Dia (laki-laki)',
  she: 'Pelaku: Dia (perempuan)',
  it: 'Pelaku: Ini / Itu (benda/hal)',
  everyone: 'Pelaku: Semua orang (dianggap 1)',
  everybody: 'Pelaku: Semua orang (dianggap 1)',
  someone: 'Pelaku: Seseorang',
  somebody: 'Pelaku: Seseorang',
  anyone: 'Pelaku: Siapa saja',
  nobody: 'Pelaku: Tidak seorang pun',
};

const OBJECT_PRONOUNS: Record<string, string> = {
  me: 'Penerima aksi: saya',
  us: 'Penerima aksi: kami / kita',
  them: 'Penerima aksi: mereka',
  him: 'Penerima aksi: dia (laki-laki)',
  her: 'Penerima aksi: dia (perempuan)',
  yourself: 'Dirimu sendiri',
  myself: 'Diriku sendiri',
  itself: 'Dirinya sendiri (benda)',
};

const POSSESSIVES: Record<string, string> = {
  my: 'Kepemilikan: milik saya',
  your: 'Kepemilikan: milik kamu',
  our: 'Kepemilikan: milik kami',
  their: 'Kepemilikan: milik mereka',
  his: 'Kepemilikan: milik dia (lk)',
  its: 'Kepemilikan: miliknya (benda)',
};

const ARTICLES_AND_DETERMINERS = new Set([
  'a',
  'an',
  'the',
  'this',
  'that',
  'these',
  'those',
  'some',
  'any',
  'many',
  'much',
  'few',
  'little',
  'every',
  'each',
  'all',
  'another',
  'other',
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'ten',
  'twenty',
  '25',
]);

const BRIDGES = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been']);

const MODALS_AUX = new Set([
  'can',
  'cannot',
  "can't",
  'could',
  'will',
  "won't",
  'would',
  'must',
  "mustn't",
  'should',
  "shouldn't",
  'may',
  'might',
  'do',
  'does',
  'did',
  "don't",
  "doesn't",
  "didn't",
]);

const PREPOSITIONS = new Set([
  'in',
  'on',
  'at',
  'for',
  'with',
  'without',
  'from',
  'by',
  'about',
  'between',
  'among',
  'inside',
  'outside',
  'above',
  'below',
  'under',
  'over',
  'near',
  'beside',
  'behind',
  'during',
  'since',
  'until',
  'till',
  'into',
  'onto',
  'off',
  'around',
]);

const CONJUNCTIONS = new Set([
  'and',
  'but',
  'or',
  'so',
  'because',
  'although',
  'though',
  'if',
  'unless',
  'when',
  'while',
  'however',
  'then',
  'than',
  'as',
]);

const QUESTION_WORDS = new Set(['what', 'who', 'where', 'when', 'why', 'which', 'how']);

const TIME_AND_DEGREE_ADVERBS = new Set([
  'today',
  'tomorrow',
  'yesterday',
  'now',
  'tonight',
  'later',
  'earlier',
  'ago',
  'already',
  'just',
  'still',
  'yet',
  'always',
  'usually',
  'often',
  'sometimes',
  'never',
  'here',
  'there',
  'outside',
  'inside',
  'together',
  'very',
  'really',
  'too',
  'enough',
  'only',
  'twice',
  'fast',
  'well',
  'hard',
]);

const COMMON_ADJECTIVES = new Set([
  'new',
  'old',
  'fast',
  'faster',
  'fastest',
  'slow',
  'slower',
  'easy',
  'easier',
  'easiest',
  'hard',
  'harder',
  'difficult',
  'good',
  'better',
  'best',
  'bad',
  'worse',
  'worst',
  'clean',
  'neat',
  'dirty',
  'messy',
  'right',
  'correct',
  'wrong',
  'same',
  'different',
  'empty',
  'full',
  'ready',
  'busy',
  'happy',
  'sad',
  'tired',
  'hungry',
  'thirsty',
  'worried',
  'big',
  'large',
  'small',
  'tiny',
  'little',
  'hot',
  'hotter',
  'cold',
  'warm',
  'cool',
  'tall',
  'high',
  'highest',
  'short',
  'long',
  'strong',
  'smart',
  'cute',
  'fun',
  'useful',
  'important',
  'careful',
  'polite',
  'patient',
  'proud',
  'confident',
  'broken',
  'sunny',
  'heavy',
  'sleepy',
  'spicy',
  'blue',
  'red',
  'green',
  'black',
  'orange',
  'nice',
  'helpful',
  'clear',
  'simple',
  'early',
  'late',
  'sweet',
  'nearest',
  'straight',
  'great',
  'favorite',
  'popular',
  'wooden',
  'noisy',
  'loud',
  'public',
  'local',
  'missing',
  'updated',
  'strange',
  'fried',
  'colored',
  'dark',
  'sick',
  'online',
  'offline',
]);

const COMMON_VERBS = new Set([
  'want',
  'wants',
  'need',
  'needs',
  'like',
  'likes',
  'love',
  'loves',
  'hate',
  'hates',
  'have',
  'has',
  'had',
  'make',
  'makes',
  'made',
  'do',
  'does',
  'did',
  'use',
  'uses',
  'used',
  'try',
  'tries',
  'tried',
  'help',
  'helps',
  'helped',
  'know',
  'knows',
  'think',
  'thinks',
  'learn',
  'learns',
  'study',
  'studies',
  'read',
  'reads',
  'write',
  'writes',
  'wrote',
  'see',
  'sees',
  'saw',
  'look',
  'looks',
  'watch',
  'listen',
  'hear',
  'say',
  'says',
  'tell',
  'tells',
  'ask',
  'asks',
  'answer',
  'give',
  'take',
  'takes',
  'took',
  'get',
  'gets',
  'got',
  'go',
  'goes',
  'went',
  'come',
  'comes',
  'came',
  'start',
  'starts',
  'started',
  'begin',
  'stop',
  'finish',
  'finished',
  'wait',
  'find',
  'found',
  'keep',
  'keeps',
  'bring',
  'brings',
  'buy',
  'bought',
  'put',
  'work',
  'works',
  'play',
  'eat',
  'ate',
  'drink',
  'sleep',
  'slept',
  'open',
  'opens',
  'close',
  'save',
  'saves',
  'saved',
  'delete',
  'deleted',
  'remove',
  'send',
  'sends',
  'sent',
  'receive',
  'check',
  'checks',
  'fix',
  'fixes',
  'fixed',
  'run',
  'runs',
  'build',
  'built',
  'test',
  'create',
  'update',
  'edit',
  'upload',
  'download',
  'install',
  'search',
  'click',
  'clicks',
  'copy',
  'paste',
  'show',
  'shows',
  'hide',
  'login',
  'log',
  'sign',
  'visit',
  'visited',
  'stay',
  'stayed',
  'wait',
  'pass',
  'passed',
  'fail',
  'fails',
  'failed',
  'happen',
  'happens',
  'store',
  'stores',
  'return',
  'returns',
  'display',
  'displays',
  'review',
  'deploy',
  'restart',
  'speak',
  'speaks',
  'spoken',
  'solve',
  'explain',
  'repeat',
  'share',
  'forget',
  'remember',
  'decide',
  'decides',
  'borrow',
  'brush',
  'wash',
  'wake',
  'woke',
  'wear',
  'sit',
  'stand',
  'stands',
  'cook',
  'tie',
  'tied',
  'catch',
  'lift',
  'lock',
  'push',
  'pushed',
  'break',
  'broke',
  'rain',
  'rains',
  'rained',
  'expect',
  'expected',
  'prevent',
  'understand',
  'improve',
  'call',
  'calls',
  'join',
  'mean',
  'lives',
  'live',
  'lived',
  'arrives',
  'grow',
  'grown',
  'freeze',
  'freezes',
  'lagged',
  'crashed',
  'loads',
  'load',
  'swim',
  'smile',
  'smiling',
  'playing',
  'drawing',
  'reading',
  'coding',
  'cooking',
  'sleeping',
  'waiting',
  'eating',
  'working',
  'loading',
  'studying',
  'talking',
  'running',
  'trying',
  'helping',
  'checking',
  'writing',
  'getting',
  'practicing',
  'gardening',
  'scrolling',
  'singing',
  'resting',
  'going',
  'coming',
  'making',
  'using',
  'fixing',
  'taking',
  'letting',
  'learning',
]);

function normalizeTokenText(raw: string): string {
  return raw.replace(/^[("'“‘]+|[)"'”’.,!?;:]+$/g, '');
}

function isLikelyVerb(lower: string, keywordBase: string): boolean {
  if (COMMON_VERBS.has(lower)) return true;
  if (lower.endsWith('s') && COMMON_VERBS.has(lower.slice(0, -1))) return true;
  if (lower.endsWith('es') && COMMON_VERBS.has(lower.slice(0, -2))) return true;
  if (lower.endsWith('ed') && COMMON_VERBS.has(lower.slice(0, -2))) return true;
  if (keywordBase && (lower === keywordBase || lower === `${keywordBase}s` || lower === `${keywordBase}ed`)) {
    return true;
  }
  return false;
}

export function analyzeExampleSentence(sentence: string, entry?: HandbookEntry): ExampleWordToken[] {
  const rawParts = sentence
    .trim()
    .split(/\s+/)
    .map(normalizeTokenText)
    .filter(Boolean);

  const keywordBase = (entry?.keyword || '').toLowerCase().split(/\s+/)[0] || '';
  const entryIsVerb = (entry?.partOfSpeech || '').toLowerCase().includes('verb');

  const tokens: ExampleWordToken[] = [];
  let inSubjectZone = true;
  let hasMainVerb = false;
  let inPrepPhrase = false;

  for (let i = 0; i < rawParts.length; i += 1) {
    const word = rawParts[i];
    const lower = word.toLowerCase();
    const nextLower = (rawParts[i + 1] || '').toLowerCase();
    const prevLower = (rawParts[i - 1] || '').toLowerCase();

    let role = 'Kata Benda (Noun)';
    let roleType: GrammarRoleType = 'object';
    let note = 'Benda / topik kalimat';

    // Reset clause boundaries at conjunctions like and/but/because/if/when
    if (CONJUNCTIONS.has(lower) && i > 0) {
      tokens.push({
        word,
        role: 'Penghubung',
        roleType: 'connector',
        note: 'Menyambung bagian kalimat',
      });
      inSubjectZone = true;
      hasMainVerb = false;
      inPrepPhrase = false;
      continue;
    }

    if (lower === 'there' && BRIDGES.has(nextLower)) {
      tokens.push({
        word,
        role: 'Pengantar "Ada"',
        roleType: 'connector',
        note: 'Pembuka kalimat keberadaan',
      });
      continue;
    }

    if (QUESTION_WORDS.has(lower) && i === 0) {
      tokens.push({
        word,
        role: 'Kata Tanya',
        roleType: 'connector',
        note: 'Membuka pertanyaan',
      });
      inSubjectZone = true;
      continue;
    }

    if (lower === 'not' || lower === "n't") {
      tokens.push({
        word,
        role: 'Negasi',
        roleType: 'bridge',
        note: 'Menyatakan "tidak / bukan"',
      });
      continue;
    }

    if (lower === 'please' || lower === "let's") {
      tokens.push({
        word,
        role: 'Ajakan / Sopan',
        roleType: 'connector',
        note: lower === 'please' ? 'Membuat kalimat sopan' : 'Mengajak bersama-sama',
      });
      continue;
    }

    if (SUBJECT_PRONOUNS[lower]) {
      tokens.push({
        word,
        role: 'Subject',
        roleType: 'subject',
        note: SUBJECT_PRONOUNS[lower],
      });
      inSubjectZone = false;
      continue;
    }

    if (OBJECT_PRONOUNS[lower] || (lower === 'her' && !inSubjectZone && hasMainVerb && !ARTICLES_AND_DETERMINERS.has(nextLower) && !COMMON_ADJECTIVES.has(nextLower) && nextLower !== 'bag' && nextLower !== 'book' && nextLower !== 'sister')) {
      tokens.push({
        word,
        role: 'Object',
        roleType: 'object',
        note: OBJECT_PRONOUNS[lower] || 'Penerima aksi: dia (pr)',
      });
      continue;
    }

    if (POSSESSIVES[lower] || (lower === 'her' && nextLower)) {
      role = 'Kepemilikan';
      roleType = 'article';
      note = POSSESSIVES[lower] || 'Milik dia (pr)';
      tokens.push({ word, role, roleType, note });
      continue;
    }

    if (ARTICLES_AND_DETERMINERS.has(lower)) {
      role = 'Penunjuk';
      roleType = 'article';
      note =
        lower === 'a' || lower === 'an'
          ? 'Menunjukkan 1 benda umum'
          : lower === 'the'
          ? 'Menunjukkan benda spesifik'
          : 'Penunjuk / jumlah benda';
      tokens.push({ word, role, roleType, note });
      continue;
    }

    if (BRIDGES.has(lower)) {
      const isInvertedQuestion = i === 0 || QUESTION_WORDS.has(prevLower);
      tokens.push({
        word,
        role: 'Bridge (To Be)',
        roleType: 'bridge',
        note: isInvertedQuestion
          ? 'Jembatan tanya di depan Subject'
          : 'Penghubung Subject dengan kondisi/lokasi',
      });
      if (!isInvertedQuestion) {
        inSubjectZone = false;
        hasMainVerb = true;
      }
      continue;
    }

    if (MODALS_AUX.has(lower)) {
      const isInverted = i === 0 || QUESTION_WORDS.has(prevLower);
      tokens.push({
        word,
        role: 'Kata Bantu',
        roleType: 'bridge',
        note: isInverted ? 'Pembuka tanya untuk aksi' : 'Membantu kata kerja utama',
      });
      if (!isInverted) {
        inSubjectZone = false;
      }
      continue;
    }

    if (lower === 'to') {
      const nextIsVerb = isLikelyVerb(nextLower, entryIsVerb ? keywordBase : '');
      tokens.push({
        word,
        role: nextIsVerb ? 'Penghubung "to"' : 'Preposisi "to"',
        roleType: nextIsVerb ? 'connector' : 'prep',
        note: nextIsVerb
          ? 'Jembatan wajib sebelum kata kerja ke-2'
          : 'Menunjukkan arah atau penerima',
      });
      if (!nextIsVerb) inPrepPhrase = true;
      continue;
    }

    if (PREPOSITIONS.has(lower) || lower === 'before' || lower === 'after') {
      tokens.push({
        word,
        role: 'Preposisi',
        roleType: 'prep',
        note: 'Menunjukkan posisi, arah, atau waktu',
      });
      inPrepPhrase = true;
      continue;
    }

    if (
      (isLikelyVerb(lower, entryIsVerb ? keywordBase : '') &&
        (inSubjectZone || !hasMainVerb || prevLower === 'to' || MODALS_AUX.has(prevLower) || BRIDGES.has(prevLower) || prevLower === 'not' || prevLower === 'already' || prevLower === 'just' || prevLower === 'always' || prevLower === 'never' || prevLower === 'usually' || prevLower === 'often' || prevLower === 'sometimes')) &&
      !(lower === 'work' && prevLower === 'your')
    ) {
      const isSecondVerb = hasMainVerb && (prevLower === 'to' || prevLower === 'and');
      tokens.push({
        word,
        role: isSecondVerb ? 'Verb ke-2' : 'Verb',
        roleType: 'verb',
        note:
          lower === 'have' || lower === 'has'
            ? 'Kata kerja: punya / memiliki'
            : isSecondVerb
            ? 'Aksi lanjutan setelah "to"'
            : 'Kata kerja / aksi utama',
      });
      inSubjectZone = false;
      hasMainVerb = true;
      inPrepPhrase = false;
      continue;
    }

    if (COMMON_ADJECTIVES.has(lower)) {
      tokens.push({
        word,
        role: 'Adjective',
        roleType: 'adjective',
        note: 'Kata sifat (menjelaskan ciri/kondisi)',
      });
      continue;
    }

    if (TIME_AND_DEGREE_ADVERBS.has(lower) || (lower.endsWith('ly') && lower.length > 4)) {
      tokens.push({
        word,
        role: 'Adverb',
        roleType: 'extra',
        note: 'Kata keterangan waktu, tempat, atau cara',
      });
      continue;
    }

    // Remaining content nouns/names: determine Subject vs Object vs Prep object by position!
    if (inSubjectZone && !hasMainVerb && (nextLower === 'is' || nextLower === 'are' || nextLower === 'was' || nextLower === 'were' || isLikelyVerb(nextLower, keywordBase) || MODALS_AUX.has(nextLower) || !hasMainVerb)) {
      // Wait: if previous word was Bridge (`There is a cat`), `cat` is Subject of existence.
      role = 'Subject';
      roleType = 'subject';
      note = 'Pelaku / topik di awal kalimat';
    } else if (inPrepPhrase) {
      role = 'Keterangan';
      roleType = 'prep';
      note = 'Tempat, waktu, atau objek preposisi';
    } else {
      role = 'Object';
      roleType = 'object';
      note = 'Benda sasaran yang dikenai aksi';
    }

    tokens.push({ word, role, roleType, note });
  }

  return tokens;
}

const ROLE_LIBRARY: Record<string, GrammarSlotGuide> = {
  subject: {
    slot: 'Subject (Siapa / Pelaku)',
    roleTitle: 'Subject',
    roleType: 'subject',
    meaning: 'Orang atau benda pelaku utama di awal kalimat (sebelum kata kerja atau am/is/are).',
    examplesText: 'I, You, We, They, He, She, It, Budi, The app',
  },
  verb: {
    slot: 'Verb (Aksi / Kata Kerja)',
    roleTitle: 'Verb',
    roleType: 'verb',
    meaning: 'Kata tindakan atau aktivitas yang dilakukan Subject. Untuk He/She/It masa sekarang tambah -s/-es.',
    examplesText: 'want, need, learn, open, fix, save, go, eat',
  },
  object: {
    slot: 'Object (Benda / Sasaran)',
    roleTitle: 'Object',
    roleType: 'object',
    meaning: 'Benda atau orang penerima aksi yang ditaruh setelah Verb. Untuk orang pakai kata ganti objek.',
    examplesText: 'a notebook, the file, water, me, you, us, them, him, her',
  },
  bridge: {
    slot: 'Bridge (am / is / are / Bantu)',
    roleTitle: 'Bridge',
    roleType: 'bridge',
    meaning: 'Jembatan wajib jika kalimat menjelaskan sifat/posisi/status (tanpa kata kerja aksi), atau kata bantu seperti can/will/do.',
    examplesText: 'I -> am | He/She/It -> is | You/We/They -> are',
  },
  adjective: {
    slot: 'Adjective (Kata Sifat)',
    roleTitle: 'Adjective',
    roleType: 'adjective',
    meaning: 'Menjelaskan ciri, warna, ukuran, atau perasaan. Taruh setelah am/is/are atau tepat sebelum benda.',
    examplesText: 'new, fast, easy, clean, ready, happy, big',
  },
  article: {
    slot: 'Penunjuk (a / an / the / my)',
    roleTitle: 'Article',
    roleType: 'article',
    meaning: 'Penanda jumlah atau kepemilikan sebelum kata benda tunggal agar tidak dibiarkan polos.',
    examplesText: 'a book (umum), an apple (vokal), the file (spesifik), my bag',
  },
  prep: {
    slot: 'Preposisi (in / on / at / to / for)',
    roleTitle: 'Preposisi',
    roleType: 'prep',
    meaning: 'Kata penghubung posisi, arah, penerima, atau waktu.',
    examplesText: 'in my bag, on Monday, at 7 AM, to school, for you',
  },
  connector: {
    slot: 'Penghubung (to / because / and / if)',
    roleTitle: 'Penghubung',
    roleType: 'connector',
    meaning: 'Menyambung aksi dengan aksi berikutnya ("to") atau dua ide kalimat menjadi satu.',
    examplesText: 'want + to + learn | stayed home + because + it rained',
  },
};

export function buildHandbookBreakdown(entry: HandbookEntry): HandbookBreakdown {
  const sentenceTokens = (entry.examples || []).map((ex) =>
    analyzeExampleSentence(ex.en, entry)
  );

  // Determine which GrammarSlotGuide explanations are most helpful for this entry
  const pickedRoles = new Set<string>();
  const f = `${entry.quickFormula} ${entry.category} ${entry.partOfSpeech || ''}`.toLowerCase();

  if (f.includes('subject') || f.includes('siapa') || f.includes('orang') || f.includes('i/you')) {
    pickedRoles.add('subject');
  }
  if (f.includes('aksi') || f.includes('verb') || f.includes('kata kerja') || entry.category.includes('Kata Kerja')) {
    pickedRoles.add('verb');
  }
  if (f.includes('benda') || f.includes('object') || f.includes('objek') || f.includes('sasaran') || f.includes('hal')) {
    pickedRoles.add('object');
  }
  if (f.includes('am') || f.includes('is') || f.includes('are') || f.includes('was') || f.includes('can') || f.includes('will') || f.includes('do')) {
    pickedRoles.add('bridge');
  }
  if (f.includes('sifat') || f.includes('adjective') || f.includes('kondisi') || f.includes('perasaan')) {
    pickedRoles.add('adjective');
  }
  if (f.includes('a/') || f.includes('the ') || f.includes('jamak') || f.includes('my')) {
    pickedRoles.add('article');
  }
  if (f.includes('tempat') || f.includes('waktu') || f.includes('for') || f.includes('with') || entry.category.includes('Posisi')) {
    pickedRoles.add('prep');
  }
  if (f.includes('to +') || f.includes('kalimat') || entry.category.includes('Penghubung')) {
    pickedRoles.add('connector');
  }

  // Also include roles actually observed in the example sentences (up to 4 clean cards)
  for (const tokens of sentenceTokens) {
    for (const tok of tokens) {
      if (tok.roleType === 'subject') pickedRoles.add('subject');
      if (tok.roleType === 'verb') pickedRoles.add('verb');
      if (tok.roleType === 'object') pickedRoles.add('object');
      if (tok.roleType === 'adjective') pickedRoles.add('adjective');
      if (tok.roleType === 'bridge') pickedRoles.add('bridge');
    }
  }

  if (pickedRoles.size === 0) {
    pickedRoles.add('subject');
    pickedRoles.add('verb');
    pickedRoles.add('object');
  }

  const priorityOrder = ['subject', 'verb', 'object', 'bridge', 'adjective', 'article', 'connector', 'prep'];
  const slotGuides = priorityOrder
    .filter((key) => pickedRoles.has(key) && ROLE_LIBRARY[key])
    .slice(0, 4)
    .map((key) => ROLE_LIBRARY[key]);

  return {
    slotGuides,
    sentenceTokens,
  };
}
