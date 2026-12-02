import test from 'node:test';
import assert from 'node:assert/strict';
import { LESSONS, findLessonAndQuestion } from '../src/data/lessons.ts';
import {
  findLessonAndQuestionFromDb,
  getCurriculumFromDb,
  getHandbookFromDb,
  getMethodCardsFromDb,
  getUiConfigFromDb,
} from '../src/utils/db.ts';
import type { AiContextStyle, AiResponseFormat } from '../src/types/dev-english.ts';
import {
  buildScopedQuestionPrompt,
  detectContextStyle,
  detectRequestedExampleCount,
  detectResponseFormat,
  normalizeSimpleExamples,
} from '../src/utils/aiTutor.ts';
import { renderMarkdownToHtml } from '../src/utils/dom.ts';
import { gradeAnswer } from '../src/utils/grader.ts';

interface QueryScenario {
  query: string;
  expectedFormat: Exclude<AiResponseFormat, 'auto'>;
  expectedContext?: AiContextStyle;
  expectedCount?: number;
  explicitFormat?: AiResponseFormat;
  explicitContext?: AiContextStyle;
  explicitCount?: number | null;
  requiredPromptSnippets: string[];
}

const BASE_QUERY_TEMPLATES: QueryScenario[] = [
  // --- real_cases ---
  {
    query: 'berikan contoh penggunaan am dan case nyatanya',
    expectedFormat: 'real_cases',
    expectedCount: 4,
    requiredPromptSnippets: ['"context"', '"en"', '"id"', '"reason"', 'TEPAT 4'],
  },
  {
    query: 'kasih contoh penggunaan dan real case nya dong',
    expectedFormat: 'real_cases',
    expectedCount: 4,
    requiredPromptSnippets: ['"context"', '"reason"', 'TEPAT 4'],
  },
  {
    query: 'berikan 5 contoh kalimat dan situasi nyata di kerjaan coding',
    expectedFormat: 'real_cases',
    expectedContext: 'coding',
    expectedCount: 5,
    requiredPromptSnippets: ['TEPAT 5', 'coding', '"context"', '"reason"'],
  },
  {
    query: 'buatkan beberapa contoh penggunaan kalimat ini di sekolah sehari-hari',
    expectedFormat: 'real_cases',
    expectedContext: 'daily',
    expectedCount: 5,
    requiredPromptSnippets: ['TEPAT 5', 'sekolah', '"context"', '"reason"'],
  },
  {
    query: 'kapan pola ini dipakai di situasi nyata saat bug atau error?',
    expectedFormat: 'real_cases',
    expectedContext: 'coding',
    expectedCount: 4,
    requiredPromptSnippets: ['TEPAT 4', '"context"', '"reason"'],
  },
  {
    query: 'berikan 8 sample kalimat dan kasus nyatanya',
    expectedFormat: 'real_cases',
    expectedCount: 8,
    requiredPromptSnippets: ['TEPAT 8', '"context"', '"reason"'],
  },
  {
    query: 'tolong buatkan 3 contoh kasus kerja tim di Slack',
    expectedFormat: 'real_cases',
    expectedContext: 'coding',
    expectedCount: 3,
    requiredPromptSnippets: ['TEPAT 3', 'Slack', '"context"'],
  },

  // --- vocab_list ---
  {
    query: 'pilihan kata kerja apa saja beserta arti indonesianya?',
    expectedFormat: 'vocab_list',
    expectedCount: 6,
    requiredPromptSnippets: ['"usage"', '"en"', '"id"', 'TEPAT 6'],
  },
  {
    query: 'kasih 8 kata kerja yang cocok untuk bug dan error di koding',
    expectedFormat: 'vocab_list',
    expectedContext: 'coding',
    expectedCount: 8,
    requiredPromptSnippets: ['TEPAT 8', '"usage"', 'coding'],
  },
  {
    query: 'daftar kosakata dan artinya untuk situasi sekolah',
    expectedFormat: 'vocab_list',
    expectedContext: 'daily',
    expectedCount: 6,
    requiredPromptSnippets: ['TEPAT 6', 'sekolah', '"usage"'],
  },
  {
    query: 'berikan pilihan kata sifat yang sering dipakai',
    expectedFormat: 'vocab_list',
    expectedCount: 6,
    requiredPromptSnippets: ['TEPAT 6', '"usage"'],
  },

  // --- comparison ---
  {
    query: 'bedanya am sama is dan are itu apa?',
    expectedFormat: 'comparison',
    expectedCount: 6,
    requiredPromptSnippets: ['"leftTitle"', '"rightTitle"', '"aspect"', '"left"', '"right"', '"labels"', '"realCase"'],
  },
  {
    query: 'perbedaan do not dan does not dibanding am not',
    expectedFormat: 'comparison',
    expectedCount: 6,
    requiredPromptSnippets: ['"leftTitle"', '"rightTitle"', 'TEPAT 6'],
  },
  {
    query: 'kapan pakai in dan kapan pakai on di API?',
    expectedFormat: 'comparison',
    expectedContext: 'coding',
    expectedCount: 6,
    requiredPromptSnippets: ['"leftTitle"', '"rightTitle"', 'coding'],
  },
  {
    query: 'bedain faster than vs more reliable than dong (3 poin)',
    expectedFormat: 'comparison',
    expectedCount: 3,
    requiredPromptSnippets: ['TEPAT 3', '"aspect"', '"leftTitle"'],
  },

  // --- common_mistakes ---
  {
    query: 'apa kesalahan umum yang harus dihindari di soal ini?',
    expectedFormat: 'common_mistakes',
    expectedCount: 4,
    requiredPromptSnippets: ['"wrong"', '"right"', '"reason"', 'TEPAT 4'],
  },
  {
    query: 'kenapa salah kalau nulis I am learn coding?',
    expectedFormat: 'common_mistakes',
    expectedContext: 'coding',
    expectedCount: 4,
    requiredPromptSnippets: ['"wrong"', '"right"', '"reason"'],
  },
  {
    query: 'kasih 5 jebakan pemula yang sering keliru',
    expectedFormat: 'common_mistakes',
    expectedCount: 5,
    requiredPromptSnippets: ['TEPAT 5', '"wrong"', '"right"'],
  },

  // --- mini_dialog ---
  {
    query: 'buatkan contoh dialog saat daily standup di tim',
    expectedFormat: 'mini_dialog',
    expectedContext: 'coding',
    expectedCount: 4,
    requiredPromptSnippets: ['"speaker"', '"context"', 'TEPAT 4'],
  },
  {
    query: 'contoh percakapan ngobrol di kelas sama teman',
    expectedFormat: 'mini_dialog',
    expectedContext: 'daily',
    expectedCount: 4,
    requiredPromptSnippets: ['"speaker"', 'sekolah'],
  },
  {
    query: 'roleplay 6 baris chat sama senior pas code review',
    expectedFormat: 'mini_dialog',
    expectedContext: 'coding',
    expectedCount: 6,
    requiredPromptSnippets: ['TEPAT 6', '"speaker"'],
  },

  // --- explanation & UI overrides ---
  {
    query: 'kenapa jawabannya begini? jelaskan dengan sederhana',
    expectedFormat: 'explanation',
    expectedCount: 1,
    requiredPromptSnippets: ['"inScope"', '"reply"'],
  },
  {
    query: 'jelaskan lagi poin ini',
    explicitFormat: 'real_cases',
    explicitContext: 'coding',
    explicitCount: 5,
    expectedFormat: 'real_cases',
    expectedContext: 'coding',
    expectedCount: 5,
    requiredPromptSnippets: ['TEPAT 5', 'coding', '"context"', '"reason"'],
  },
  {
    query: 'am dan are',
    explicitFormat: 'comparison',
    explicitContext: 'daily',
    explicitCount: 3,
    expectedFormat: 'comparison',
    expectedContext: 'daily',
    expectedCount: 3,
    requiredPromptSnippets: ['TEPAT 3', 'sekolah', '"leftTitle"', '"rightTitle"'],
  },
];

test('288+ realistic student query scenarios across all 12 lessons resolve exact format, context, count & schema', () => {
  let executedCount = 0;

  for (const lesson of LESSONS) {
    const sampleQuestion = lesson.questions[0];
    assert.ok(sampleQuestion, `Lesson ${lesson.id} must have questions`);

    for (const tpl of BASE_QUERY_TEMPLATES) {
      const resolvedFormat = detectResponseFormat(tpl.query, tpl.explicitFormat || 'auto');
      assert.equal(
        resolvedFormat,
        tpl.expectedFormat,
        `[Lesson ${lesson.id}] Query "${tpl.query}" expected format ${tpl.expectedFormat}, got ${resolvedFormat}`
      );

      if (tpl.expectedContext) {
        const resolvedContext = detectContextStyle(tpl.query, tpl.explicitContext || 'auto');
        assert.equal(
          resolvedContext,
          tpl.expectedContext,
          `[Lesson ${lesson.id}] Query "${tpl.query}" expected context ${tpl.expectedContext}, got ${resolvedContext}`
        );
      }

      if (tpl.expectedCount !== undefined) {
        const resolvedCount = detectRequestedExampleCount(
          tpl.query,
          tpl.explicitCount ?? null,
          resolvedFormat
        );
        assert.equal(
          resolvedCount,
          tpl.expectedCount,
          `[Lesson ${lesson.id}] Query "${tpl.query}" expected count ${tpl.expectedCount}, got ${resolvedCount}`
        );
      }

      const prompt = buildScopedQuestionPrompt({
        lesson,
        question: sampleQuestion,
        mode: 'qa',
        userQuestion: tpl.query,
        exampleCount: tpl.explicitCount ?? null,
        responseFormat: tpl.explicitFormat || 'auto',
        contextStyle: tpl.explicitContext || 'auto',
      });

      assert.ok(prompt.includes(lesson.title), `Prompt should reference ${lesson.title}`);
      assert.ok(prompt.includes(sampleQuestion.id), `Prompt should reference ${sampleQuestion.id}`);
      for (const snippet of tpl.requiredPromptSnippets) {
        assert.ok(
          prompt.includes(snippet),
          `[Lesson ${lesson.id} | ${tpl.expectedFormat}] Missing prompt snippet ${snippet} for "${tpl.query}"`
        );
      }
      executedCount += 1;
    }
  }

  assert.ok(executedCount >= 288, `Expected at least 288 query scenarios, ran ${executedCount}`);
});

test('All connected-case questions (25 per core lesson, 10+ per extra lesson) pass structural, lego, mcq & grader contracts', () => {
  let questionScenarios = 0;

  for (const lesson of LESSONS) {
    const isCore = lesson.id >= 1 && lesson.id <= 12;
    if (isCore) {
      assert.equal(lesson.questions.length, 25, `Expected 25 questions for Lesson ${lesson.id}`);
    } else {
      assert.ok(lesson.questions.length >= 10, `Lesson ${lesson.id} needs at least 10 questions`);
    }
    assert.ok(
      lesson.questions.every((q, i, all) => all.findIndex((x) => x.id === q.id) === i),
      `Lesson ${lesson.id} has duplicate question ids`
    );
    assert.ok(lesson.storyArc, `Lesson ${lesson.id} must have a connected storyArc`);

    for (const q of lesson.questions) {
      assert.ok(q.caseTitle, `Question ${q.id} must have a caseTitle connecting to the lesson story`);

      const found = findLessonAndQuestion({ lessonId: lesson.id, questionId: q.id });
      assert.ok(found, `Lookup failed for ${lesson.id}/${q.id}`);

      // Verify MCQ option integrity
      if (q.type === 'mcq' && q.acceptedAnswers?.[0]) {
        assert.ok(
          (q.options || []).includes(q.acceptedAnswers[0]),
          `MCQ ${q.id} acceptedAnswer "${q.acceptedAnswers[0]}" missing from options`
        );
      }

      // Verify Lego words can build acceptedAnswers[0]
      if (q.type === 'lego' && q.acceptedAnswers?.[0]) {
        const expectedWords = q.acceptedAnswers[0]
          .toLowerCase()
          .replace(/[.,!?;:"'()]/g, '')
          .split(/\s+/)
          .filter(Boolean);
        const bankPool = (q.words || []).map((w) =>
          w.toLowerCase().replace(/[.,!?;:"'()]/g, '')
        );
        for (const w of expectedWords) {
          const idx = bankPool.indexOf(w);
          assert.notEqual(idx, -1, `Lego ${q.id} missing word "${w}" in words bank [${q.words?.join(', ')}]`);
          bankPool.splice(idx, 1);
        }
      }

      // Test grader on empty, valid, and challenge/mcq/lego answers
      const emptyGrade = gradeAnswer(q, '', lesson);
      assert.equal(emptyGrade.passed, false);
      assert.equal(emptyGrade.mistakeTag, 'empty');

      if (q.type !== 'challenge' && q.acceptedAnswers?.[0]) {
        const okGrade = gradeAnswer(q, q.acceptedAnswers[0], lesson);
        assert.equal(okGrade.passed, true, `Expected acceptedAnswer to pass for ${q.id}`);
        assert.ok((okGrade.deep?.realCases?.length || 0) >= 3, `Expected deep cases for ${q.id}`);
        assert.ok(
          okGrade.deep?.why.includes('**1. Arti & Maksud Kalimat**') &&
            okGrade.deep?.why.includes('**3. Penjelasan Gampang (Untuk Pemula)**') &&
            okGrade.deep?.why.includes('**4. Awas Jebakan!'),
          `Expected multi-section beginner explanation for ${q.id}`
        );
      } else if (q.type === 'challenge' && q.requiredKeywords?.[0]) {
        const sampleSentence = `I ${q.requiredKeywords[0]} this clean app today.`;
        const chGrade = gradeAnswer(q, sampleSentence, lesson);
        assert.equal(chGrade.passed, true, `Expected challenge keyword sentence to pass for ${q.id}`);
      }

      const genPrompt = buildScopedQuestionPrompt({
        lesson,
        question: q,
        mode: 'generate_examples',
        existingExamples: ['Example A'],
      });
      assert.ok(genPrompt.includes('"context"') && genPrompt.includes('"reason"'));

      const checkPrompt = buildScopedQuestionPrompt({
        lesson,
        question: q,
        mode: 'check_sentence',
        sentence: 'I am ready to test this endpoint.',
      });
      assert.ok(checkPrompt.includes('"verdict"') && checkPrompt.includes('"realCases"'));

      const exPrompt = buildScopedQuestionPrompt({
        lesson,
        question: q,
        mode: 'ask_example',
        userQuestion: 'kenapa pakai to?',
        exampleContext: { context: 'Testing', en: 'I am ready to deploy.', id: 'Saya siap deploy.' },
      });
      assert.ok(exPrompt.includes('"miniExamples"'));

      questionScenarios += 4;
    }
  }

  assert.equal(questionScenarios, LESSONS.reduce((n, l) => n + l.questions.length, 0) * 4);
});

test('normalizeSimpleExamples preserves rich adaptive fields for all 5 card formats', () => {
  const realCases = normalizeSimpleExamples([
    {
      context: 'Daily Standup',
      en: 'I am ready for testing.',
      id: 'Saya siap untuk pengujian.',
      reason: 'Dipakai untuk melapor ke tim bahwa task siap dites.',
    },
  ]);
  assert.equal(realCases[0].context, 'Daily Standup');
  assert.equal(realCases[0].reason, 'Dipakai untuk melapor ke tim bahwa task siap dites.');

  const mistakes = normalizeSimpleExamples([
    {
      context: 'Dobel Kata Kerja',
      wrong: 'I am learn coding.',
      right: 'I learn coding.',
      id: 'Saya belajar coding.',
      reason: 'Sudah ada kata kerja aksi learn, jadi am dibuang.',
    },
  ]);
  assert.equal(mistakes[0].wrong, 'I am learn coding.');
  assert.equal(mistakes[0].right, 'I learn coding.');
  assert.equal(mistakes[0].en, 'I learn coding.');

  const comparisons = normalizeSimpleExamples([
    {
      aspect: 'Subjek',
      left: 'Hanya I',
      right: 'Tunggal (He/She/It/This)',
      en: 'This app is fast.',
      id: 'Aplikasi ini cepat.',
    },
  ]);
  assert.equal(comparisons[0].aspect, 'Subjek');
  assert.equal(comparisons[0].left, 'Hanya I');

  const dialogs = normalizeSimpleExamples([
    { speaker: 'Lead', context: 'Standup', en: 'Are you ready?', id: 'Kamu siap?' },
  ]);
  assert.equal(dialogs[0].speaker, 'Lead');
});

test('count clamping and XSS-safe markdown rendering', () => {
  assert.equal(detectRequestedExampleCount('kasih 99 contoh', null, 'real_cases'), 12);
  assert.equal(detectRequestedExampleCount('buat 0 contoh', 0, 'real_cases'), 1);

  const safeHtml = renderMarkdownToHtml('Halo **siswa** `<script>alert(1)</script>`\n- Poin 1');
  assert.ok(!safeHtml.includes('<script>alert(1)</script>'));
  assert.ok(safeHtml.includes('&lt;script&gt;'));
  assert.ok(safeHtml.includes('<strong>siswa</strong>'));
  assert.ok(safeHtml.includes('<ul><li>Poin 1</li></ul>'));
});

test('SQLite database serves the full curriculum in seed order', () => {
  const dbCurriculum = getCurriculumFromDb();
  assert.equal(dbCurriculum.length, LESSONS.length);
  assert.deepEqual(
    dbCurriculum.map((l) => l.id),
    LESSONS.map((l) => l.id),
    'DB lesson order must follow seed order (Pertemuan 0 first)'
  );
  const totalQuestions = dbCurriculum.reduce((acc, l) => acc + l.questions.length, 0);
  assert.equal(totalQuestions, LESSONS.reduce((acc, l) => acc + l.questions.length, 0));

  for (const lesson of dbCurriculum) {
    const seed = LESSONS.find((l) => l.id === lesson.id);
    assert.equal(lesson.questions.length, seed?.questions.length);
    assert.ok(lesson.storyArc);
    assert.ok(lesson.formulas.length > 0);
    assert.ok(lesson.cheatSheet.length > 0);
    for (const q of lesson.questions) {
      assert.ok(q.deepExplanation?.why, `Question ${q.id} must have deepExplanation persisted in SQLite`);
      assert.ok(
        (q.deepExplanation?.realCases?.length || 0) >= 3,
        `Question ${q.id} must have >= 3 realCases in SQLite`
      );
    }
  }

  const lookedUp = findLessonAndQuestionFromDb({ lessonId: 12, questionNumber: 25 });
  assert.equal(lookedUp?.question.id, 'p12-q25');

  const p1q13 = findLessonAndQuestionFromDb({ lessonId: 1, questionId: 'p1-q13' });
  assert.ok(p1q13);
  const p1q13Grade = gradeAnswer(p1q13.question, 'I am ready for the meeting', p1q13.lesson);
  assert.ok(p1q13Grade.deep?.why.includes('ready'));
  assert.ok(!p1q13Grade.deep?.why.includes('a programmer'));
  assert.ok(p1q13Grade.deep?.realCases.some((c) => c.en.toLowerCase().includes('ready')));
});

test('SQLite database serves 150+ beginner handbook formulas including want without SD/SMP labels', () => {
  const entries = getHandbookFromDb();
  assert.ok(entries.length >= 150, `Expected >= 150 handbook entries, got ${entries.length}`);

  const uniqueIds = new Set(entries.map((e) => e.id));
  assert.equal(uniqueIds.size, entries.length, 'Every handbook ID must be unique');

  const schoolTagRegex = /\b(sd|smp|smk)\b/i;

  for (const entry of entries) {
    assert.ok(entry.keyword.length > 0);
    assert.ok(entry.meaningId.length > 0);
    assert.ok(entry.quickFormula.length >= 4);
    assert.ok(entry.simpleExplain.length >= 20, `Short explanation on ${entry.id}`);
    assert.ok(entry.trapNote.length >= 15, `Short trap note on ${entry.id}`);
    assert.ok(entry.examples.length >= 3, `Expected >= 3 examples on ${entry.id}`);
    assert.ok(['Dasar', 'Menengah', 'Coding Praktis'].includes(entry.level || ''));
    assert.ok(
      !schoolTagRegex.test(`${entry.level} ${entry.simpleExplain} ${entry.trapNote}`),
      `Unexpected SD/SMP label in ${entry.id}`
    );
  }

  for (const lesson of getCurriculumFromDb()) {
    assert.ok(!schoolTagRegex.test(lesson.week), `Unexpected SD/SMP label in lesson ${lesson.id} week`);
    for (const q of lesson.questions) {
      assert.ok(
        !schoolTagRegex.test(q.deepExplanation?.why || ''),
        `Unexpected SD/SMP label in question ${q.id} deepExplanation`
      );
    }
  }

  const wantEntry = entries.find((e) => e.id === 'hb-want');
  assert.ok(wantEntry, 'hb-want entry must exist in handbook_entries');
  assert.equal(wantEntry.keyword.toLowerCase(), 'want');
  assert.equal(wantEntry.level, 'Dasar');
  assert.ok(wantEntry.quickFormula.includes('want + to'));
  assert.ok((wantEntry.breakdown?.slotGuides?.length || 0) >= 3);
  assert.ok(wantEntry.breakdown?.slotGuides.some((s) => s.roleTitle === 'Subject'));
  assert.ok(wantEntry.breakdown?.slotGuides.some((s) => s.roleTitle === 'Object'));
  assert.equal(wantEntry.breakdown?.sentenceTokens[0]?.[0]?.role, 'Subject');
  assert.equal(wantEntry.breakdown?.sentenceTokens[0]?.[1]?.role, 'Verb');
  assert.equal(wantEntry.breakdown?.sentenceTokens[0]?.[4]?.role, 'Object');
  assert.ok(entries.some((e) => e.id === 'hb-term-subject'));
  assert.ok(entries.some((e) => e.id === 'hb-term-object'));
  assert.ok(entries.some((e) => e.id === 'hb-there-is'));
  assert.ok(entries.some((e) => e.id === 'hb-because'));
  assert.ok(entries.some((e) => e.id === 'hb-comparative'));

  const methodCards = getMethodCardsFromDb();
  assert.equal(methodCards.length, 4);
  assert.ok(methodCards.every((m) => m.title && m.desc && m.action));

  const uiConfig = getUiConfigFromDb();
  assert.ok(uiConfig.handbookQuickChips.includes('want'));
  assert.deepEqual(uiConfig.handbookLevels, ['Semua', 'Dasar', 'Menengah', 'Coding Praktis']);
  assert.ok(uiConfig.aiQuickChips.length >= 5);
  assert.ok(uiConfig.internetWordQueue.length >= 30);
});
