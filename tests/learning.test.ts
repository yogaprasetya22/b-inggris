import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Database sementara: harus di-set sebelum modul db dimuat
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-english-test-'));
process.env.DEV_ENGLISH_DB = path.join(tmpDir, 'test.db');
process.env.AI_SET_GENERATION = 'off';

const { validateQuestionSet, validateQuestion, coerceQuestion, SET_SIZE, SET_COMPOSITION } = await import(
  '../src/utils/questionValidator.ts'
);
const learning = await import('../src/utils/learning.ts');
const db = await import('../src/utils/db.ts');
const { LESSONS } = await import('../src/data/lessons.ts');

function validSet() {
  const mk = (type: string, i: number, extra: Record<string, any>) =>
    coerceQuestion({ type, prompt: `Situasi ${type} ${i}`, instruction: 'Kerjakan', hint: 'Pola', ...extra }, `d${type}${i}`)!;
  const n = (t: string) => Array.from({ length: (SET_COMPOSITION as any)[t] }, (_, i) => i + 1);
  return [
    ...n('mcq').map((i) => mk('mcq', i, { template: 'I ___ ready.', options: ['am', 'is', 'are'], acceptedAnswers: ['am'] })),
    ...n('lego').map((i) => mk('lego', i, { words: ['ready', 'am', 'I'], acceptedAnswers: ['i am ready'] })),
    ...n('typing').map((i) => mk('typing', i, { acceptedAnswers: ['i am ready'] })),
    ...n('challenge').map((i) => mk('challenge', i, { requiredKeywords: ['am', 'is'] })),
  ];
}

test('validator menerima set yang benar', () => {
  assert.equal(validSet().length, SET_SIZE);
  assert.deepEqual(validateQuestionSet(validSet()), []);
});

test('validator menolak soal rusak dari AI', () => {
  const set = validSet();
  set[0] = { ...set[0], acceptedAnswers: ['was'] };
  const lego = set.findIndex((q) => q.type === 'lego');
  const typing = set.findIndex((q) => q.type === 'typing');
  set[lego] = { ...set[lego], words: ['ready', 'I'] };
  set[typing] = { ...set[typing], instruction: 'Tulis: I am ready' };
  set.pop();
  const errs = validateQuestionSet(set).join('\n');
  assert.match(errs, /kunci jawaban tidak ada di pilihan/);
  assert.match(errs, /balok kata tidak persis/);
  assert.match(errs, /bocor di instruction/);
  assert.match(errs, new RegExp(`tipe challenge: ${(SET_COMPOSITION as any).challenge - 1}, harus ${(SET_COMPOSITION as any).challenge}`));
});

test('validator menolak tipe tidak dikenal dan mcq tanpa ___', () => {
  assert.equal(coerceQuestion({ type: 'essay' }, 'x'), null);
  const q = coerceQuestion(
    { type: 'mcq', prompt: 'p', instruction: 'i', hint: 'h', template: 'I am', options: ['a', 'b', 'c'], acceptedAnswers: ['a'] },
    'x'
  )!;
  assert.match(validateQuestion(q).join(), /template wajib/);
});

test('siswa baru hanya membuka Pertemuan 0 dan soalnya unik', () => {
  const a = learning.resolveStudent(null, { allowCreate: true }).studentId;
  const b = learning.resolveStudent(null, { allowCreate: true }).studentId;
  assert.notEqual(a, b);
  assert.match(a, /^[A-Z]+-\d{4}$/);

  const ca = learning.getStudentCurriculum(a);
  const cb = learning.getStudentCurriculum(b);
  assert.equal(ca.length, LESSONS.length);
  assert.equal(ca[0].locked, false);
  assert.ok(ca.slice(1).every((l) => l.locked && l.questions.length === 0));

  const idsA = new Set(ca[0].questions.map((q) => q.id));
  assert.ok(cb[0].questions.every((q) => !idsA.has(q.id)), 'set soal tidak boleh dipakai bersama');
});

test('lulus >= 70% membuka pertemuan berikutnya, di bawahnya tidak', () => {
  const sid = learning.resolveStudent(null, { allowCreate: true }).studentId;
  const lesson = learning.getStudentCurriculum(sid)[0];
  const n = lesson.questions.length;
  const passCount = Math.ceil(n * 0.7) - 1; // satu di bawah batas

  const answersWith = (k: number) =>
    Object.fromEntries(
      lesson.questions.map((q, i) => [q.id, { questionId: q.id, prompt: q.prompt, type: q.type, userAnswer: 'x', passed: i < k }])
    );

  db.saveSubmittedProgress({ lessons: { [lesson.id]: { answers: answersWith(passCount) } } }, sid);
  let status = learning.evaluateLesson(sid, lesson.id)!;
  assert.equal(status.passed, false);
  assert.equal(learning.getStudentCurriculum(sid)[1].locked, true);

  db.saveSubmittedProgress({ lessons: { [lesson.id]: { answers: answersWith(passCount + 1) } } }, sid);
  status = learning.evaluateLesson(sid, lesson.id)!;
  assert.equal(status.passed, true);
  assert.equal(status.unlockedNext, learning.getStudentCurriculum(sid)[1].id);
  assert.equal(learning.getStudentCurriculum(sid)[1].locked, false);
  assert.equal(learning.getStudentCurriculum(sid)[2].locked, true);
});

test('set baru mengganti soal dan menambah percobaan', async () => {
  const sid = learning.resolveStudent(null, { allowCreate: true }).studentId;
  const before = learning.getStudentCurriculum(sid)[0];
  const { source } = await learning.requestNewSet(sid, before.id);
  assert.equal(source, 'fallback'); // AI dimatikan di tes → cadangan
  const after = learning.getStudentCurriculum(sid)[0];
  assert.equal(after.attempt, 2);
  assert.notDeepEqual(after.questions.map((q) => q.id), before.questions.map((q) => q.id));
  await assert.rejects(learning.requestNewSet(sid, learning.getStudentCurriculum(sid)[1].id), /terkunci/);
});

test('request tanpa kode tidak membuat siswa baru', () => {
  const count = () => (db.getDb().prepare('SELECT COUNT(*) AS c FROM students').get() as any).c;
  learning.resolveStudent(null);
  const c1 = count();
  learning.resolveStudent(null);
  learning.resolveStudent('TIDAK-ADA');
  assert.equal(count(), c1);
});

test('soal dari set bisa dicari untuk AI tutor', () => {
  const sid = learning.resolveStudent(null, { allowCreate: true }).studentId;
  const q = learning.getStudentCurriculum(sid)[0].questions[0];
  const found = db.findLessonAndQuestionFromDb({ questionId: q.id });
  assert.equal(found?.question.id, q.id);
});

test('permintaan soal latihan dikenali, pertanyaan biasa tidak', async () => {
  const { detectResponseFormat, detectRequestedExampleCount } = await import('../src/utils/aiTutor.ts');
  const practice = [
    'berikan soal dengan case seperti ini dong 5 dan aku mau jawab dan aku mau ini sampai paham',
    'kasih 3 soal latihan',
    'uji aku dong',
    'buatkan latihan soal a dan an',
  ];
  for (const t of practice) assert.equal(detectResponseFormat(t), 'practice', t);
  assert.equal(detectRequestedExampleCount(practice[0], null, 'practice'), 5);
  assert.equal(detectRequestedExampleCount(practice[1], null, 'practice'), 3);
  for (const t of ['apa kesalahan umum yang harus dihindari di soal ini?', 'kenapa jawaban soal ini pakai is?']) {
    assert.notEqual(detectResponseFormat(t), 'practice', t);
  }
});

test('pertanyaan kosakata umum dikenali sebagai penjelasan kata', async () => {
  const { detectResponseFormat, isWordUsageQuestion } = await import('../src/utils/aiTutor.ts');
  const word = [
    'happier itu di gunakan ketika apa, dan juga contoh kondisi kondisi lainnya yang sama seperti happier gimana',
    'deploy artinya apa',
    'arti kata although',
    'kata lain yang mirip seperti faster',
    'sinonim dari fast apa aja',
  ];
  for (const t of word) {
    assert.ok(isWordUsageQuestion(t), t);
    assert.equal(detectResponseFormat(t), 'vocab_list', t);
  }
  for (const t of ['kapan pakai a dan an', 'apa kesalahan umum di soal ini?', 'berikan 5 soal latihan']) {
    assert.equal(isWordUsageQuestion(t), false, t);
  }
});

test('permintaan menyusun kalimat utuh dibedakan dari isi titik', async () => {
  const { detectResponseFormat, isSentencePracticeRequest } = await import('../src/utils/aiTutor.ts');
  for (const t of [
    'buatkan soal untuk membuat kalimat panjang berdasarkan soal ini',
    'kasih 5 soal terjemahkan kalimat',
    'buatkan latihan menulis kalimat lengkap',
  ]) {
    assert.equal(detectResponseFormat(t), 'practice', t);
    assert.ok(isSentencePracticeRequest(t), t);
  }
  assert.equal(isSentencePracticeRequest('kasih 3 soal latihan'), false);
  assert.equal(isSentencePracticeRequest('berikan 5 soal a dan an'), false);
});

test('permintaan penjelasan saja tidak meminta contoh', async () => {
  const { detectResponseFormat, isExplanationOnlyRequest, buildScopedQuestionPrompt } = await import('../src/utils/aiTutor.ts');
  const { findLessonAndQuestion } = await import('../src/data/lessons.ts');
  for (const t of [
    'masalah ini sama dengan case case yang seperti apa lagi? jelaskan saja dah selain it this',
    'jelasin aja kenapa pakai is',
    'penjelasan doang, tanpa contoh',
    'ga usah contoh, kenapa pakai an',
  ]) {
    assert.ok(isExplanationOnlyRequest(t), t);
    assert.equal(detectResponseFormat(t), 'explanation', t);
  }
  assert.equal(isExplanationOnlyRequest('berikan contoh penggunaan dan case nyatanya'), false);
  const found = findLessonAndQuestion({ lessonId: 1, questionId: 'p1-q2' })!;
  const prompt = buildScopedQuestionPrompt({
    lesson: found.lesson,
    question: found.question,
    mode: 'qa',
    userQuestion: 'jelaskan saja selain it this',
  });
  assert.match(prompt, /PENJELASAN LENGKAP BERPOIN/);
  assert.match(prompt, /"examples":\[\]/);
});

test('beda kapital dan tanda baca dianggap sama', async () => {
  const { sameIgnoringCaseAndPunctuation: same } = await import('../src/utils/aiTutor.ts');
  assert.ok(same('i am ready', 'I am ready.'));
  assert.ok(same("hello my name is budi and im ready", "Hello, my name is Budi, and I'm ready."));
  assert.ok(same('do you save the file', 'Do you save the file?'));
  assert.equal(same('she are ready', 'She is ready.'), false);
  assert.equal(same('', ''), false);
});

test('jenis latihan tutor mengikuti permintaan atau tipe soal aktif', async () => {
  const { detectPracticeKind } = await import('../src/utils/aiTutor.ts');
  assert.equal(detectPracticeKind('berikan 5 soal pilihan ganda', 'typing'), 'mcq');
  assert.equal(detectPracticeKind('kasih soal susun kata', 'mcq'), 'lego');
  assert.equal(detectPracticeKind('buatkan soal isi titik', 'mcq'), 'blank');
  assert.equal(detectPracticeKind('latihan esai dong', 'mcq'), 'challenge');
  assert.equal(detectPracticeKind('buatkan soal untuk membuat kalimat panjang', 'mcq'), 'sentence');
  assert.equal(detectPracticeKind('kasih 5 soal campur semua tipe', 'mcq'), 'mixed');
  // Tanpa menyebut jenis → ikuti tipe soal yang sedang dibuka
  assert.equal(detectPracticeKind('kasih 5 soal latihan', 'lego'), 'lego');
  assert.equal(detectPracticeKind('kasih 5 soal latihan', 'typing'), 'sentence');
  assert.equal(detectPracticeKind('kasih 5 soal latihan', 'challenge'), 'challenge');
});

test('jawaban latihan tutor dinilai instan dari penjelasan yang sudah disiapkan', async () => {
  const { gradeInstantly } = await import('../src/lib/practiceGrade.ts');
  const prep = { explainCorrect: 'benar karena I + read', explainWrong: 'jangan pakai am', tip: 'aksi tanpa am' };
  const mcq = { kind: 'mcq' as const, en: 'I ___ the doc.', answer: 'read', options: ['read', 'am read'], optionNotes: { 'am read': 'am tidak dipakai sebelum kata kerja aksi' }, ...prep };
  assert.equal(gradeInstantly(mcq, 'read')?.correct, true);
  const wrong = gradeInstantly(mcq, 'am read')!;
  assert.equal(wrong.correct, false);
  assert.match(wrong.explanation, /am tidak dipakai/);
  assert.equal(wrong.source, 'instant');

  const blank = { kind: 'blank' as const, en: 'I ___ the doc.', answer: 'read', ...prep };
  assert.equal(gradeInstantly(blank, 'Read')?.correct, true); // kapital diabaikan
  assert.equal(gradeInstantly(blank, 'I read the doc')?.correct, true); // kalimat utuh juga boleh
  assert.equal(gradeInstantly(blank, 'reads')?.correct, false);

  const lego = { kind: 'lego' as const, en: 'we read the book', answer: 'we read the book', ...prep };
  assert.equal(gradeInstantly(lego, 'We read the book')?.correct, true);
  assert.equal(gradeInstantly(lego, 'the book we read')?.correct, false);

  // Jawaban terbuka yang beda dari kunci → AI yang menilai
  const sentence = { kind: 'sentence' as const, en: 'I read the note.', answer: 'I read the note.', ...prep };
  assert.equal(gradeInstantly(sentence, "I'm reading the note")?.correct ?? null, null);
  assert.equal(gradeInstantly(sentence, 'i read the note')?.correct, true);
  // Soal lama tanpa penjelasan siap → tetap ke AI supaya penjelasannya tidak kosong
  assert.equal(gradeInstantly({ kind: 'mcq', en: 'I ___', answer: 'read' }, 'read'), null);
});

test('permintaan lanjutan singkat dikenali dan memakai jumlah yang diminta', async () => {
  const { isFollowUpRequest, detectRequestedExampleCount, buildScopedQuestionPrompt } = await import('../src/utils/aiTutor.ts');
  const { findLessonAndQuestion } = await import('../src/data/lessons.ts');
  for (const t of ['lagi', 'lagi dong', '3 lagi', 'yang lebih susah', 'lagi dong yang lebih susah', 'lanjut', 'kayak tadi tapi pilihan ganda', 'sekali lagi']) {
    assert.ok(isFollowUpRequest(t), t);
  }
  for (const t of ['bedanya am dan is apa?', 'kenapa jawaban soal ini pakai is?', 'buatkan 5 soal serupa']) {
    assert.equal(isFollowUpRequest(t), false, t);
  }
  assert.equal(detectRequestedExampleCount('3 lagi', null, 'practice'), 3);

  // Lanjutan mewarisi jenis latihan dari soal tempat permintaan asli (susun kata), walau soal aktif bertipe ketik
  const { lesson, question } = findLessonAndQuestion({ lessonId: 2, questionId: 'p2-q13' })!; // typing
  const prompt = buildScopedQuestionPrompt({
    lesson,
    question,
    mode: 'qa',
    userQuestion: 'lagi dong yang lebih susah',
    followUpOf: 'buatkan soal yang serupa 5',
    followUpQuestionType: 'lego',
    memory: 'Permintaan siswa ke tutor di sesi ini (lama → baru):\n- [soal 21, minta latihan soal] "buatkan soal yang serupa 5"',
  });
  assert.match(prompt, /LANJUTAN dari permintaan sebelumnya/);
  assert.match(prompt, /SUSUN KATA/);
  assert.match(prompt, /MEMORI BELAJAR SISWA/);
  assert.doesNotMatch(prompt, /ABAIKAN topik/);
});

test('memori tutor dirakit dari jejak sesi & profil belajar siswa itu saja', () => {
  const sid = learning.resolveStudent(null, { allowCreate: true }).studentId;
  const other = learning.resolveStudent(null, { allowCreate: true }).studentId;
  const lesson = learning.getStudentCurriculum(sid)[0];
  const [q1, q2] = lesson.questions;
  db.appendAiThread(q1.id, [
    { role: 'user', mode: 'qa', text: 'buatkan soal yang serupa 5', createdAt: new Date().toISOString() },
    { role: 'ai', mode: 'qa', text: 'ok', responseFormat: 'practice', createdAt: new Date().toISOString() },
  ]);
  db.saveSubmittedProgress(
    { lessons: { [lesson.id]: { answers: { [q1.id]: { questionId: q1.id, prompt: q1.prompt, type: q1.type, userAnswer: 'she are ready', passed: false, mistakeTag: 'bridge' } } } } },
    sid
  );
  const memory = learning.buildTutorMemory(sid, lesson.id, q2.id);
  assert.match(memory, /\[soal 1, minta latihan soal\] "buatkan soal yang serupa 5"/);
  assert.match(memory, /soal 2 dari/);
  assert.match(memory, /bridge \(1x\)/);
  assert.match(memory, /she are ready/);
  assert.equal(learning.lastTutorRequest(sid, lesson.id)?.text, 'buatkan soal yang serupa 5');
  // Siswa lain tidak melihat jejak siswa ini (set soalnya berbeda)
  const otherLesson = learning.getStudentCurriculum(other)[0];
  assert.doesNotMatch(learning.buildTutorMemory(other, otherLesson.id, otherLesson.questions[0].id), /serupa 5/);
});

test('guardrail latihan: petunjuk yang membocorkan jawaban dibuang', async () => {
  const { guardPracticeItem } = await import('../src/utils/aiTutor.ts');
  const leaky = guardPracticeItem({ kind: 'sentence', en: 'I read the note.', id: 'Saya membaca catatan.', answer: 'I read the note', hint: 'Tulis: I read the note.' })!;
  assert.equal(leaky.hint, undefined);
  const ok = guardPracticeItem({ kind: 'sentence', en: 'I read the note.', id: 'Saya membaca catatan.', answer: 'I read the note', hint: 'Siapa + kata kerja + apa' })!;
  assert.equal(ok.hint, 'Siapa + kata kerja + apa');
  assert.equal(guardPracticeItem({ kind: 'blank', en: 'I read the note.', answer: 'read' }), null); // tanpa ___
  assert.equal(guardPracticeItem({ kind: 'lego', en: '', id: 'Susun: we fix the bug', answer: 'we fix the bug' }), null);
});

test('grounding: entri Buku Saku yang relevan diambil untuk pertanyaan siswa', async () => {
  const { retrieveHandbookEntries } = await import('../src/utils/aiTutor.ts');
  const { findLessonAndQuestion } = await import('../src/data/lessons.ts');
  const f = findLessonAndQuestion({ lessonId: 1, questionId: 'p1-q2' })!;
  const keys = retrieveHandbookEntries(f.lesson, f.question, 'bedanya is dan are').map((e) => e.keyword);
  assert.ok(keys.includes('is') && keys.includes('are'), keys.join(', '));
  assert.ok(keys.length <= 3);
});

test('gambar di pesan tutor ikut kembali setelah diproses', () => {
  const sid = learning.resolveStudent(null, { allowCreate: true }).studentId;
  const q = learning.getStudentCurriculum(sid)[0].questions[0];
  const img = 'data:image/jpeg;base64,/9j/AAAA';
  const thread = db.appendAiThread(q.id, [
    { role: 'user', mode: 'qa', text: 'ini gambar apa?', images: [img], createdAt: new Date().toISOString() },
    { role: 'ai', mode: 'qa', text: 'ok', createdAt: new Date().toISOString() },
  ]);
  assert.deepEqual(thread.find((m) => m.role === 'user')?.images, [img]);
  assert.deepEqual(db.getAiThread(q.id).find((m) => m.role === 'user')?.images, [img]);
});
