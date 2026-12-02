import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPracticeKind,
  detectRequestedExampleCount,
  detectResponseFormat,
  isPracticeRequest,
} from '../src/utils/aiTutor.ts';

/**
 * Ratusan cara siswa meminta "soal serupa" ke Tutor Pribadi, dibentuk dari kombinasi
 * kata kerja × kata benda × penanda serupa × jumlah × gaya bahasa (formal, santai, typo umum).
 * Tujuannya: setiap gaya permintaan dikenali sebagai latihan, dengan jumlah soal yang tepat.
 */

const VERBS = [
  'buatkan', 'buatin', 'bikinin', 'bikin', 'kasih', 'kasih aku', 'berikan', 'beri', 'tolong buatkan',
  'minta', 'aku mau', 'saya ingin', 'pengen', 'tambahin', 'coba kasih', 'bisa buatkan', 'generate',
];
const NOUNS = ['soal', 'latihan', 'pertanyaan', 'kuis', 'latihan soal'];
const SIMILAR = ['', 'yang serupa', 'yang mirip', 'sejenis', 'kayak gini', 'seperti ini', 'yang sama', 'lagi', 'baru'];
const TAILS = ['', ' dong', ' ya', ' please', '?'];

interface Case {
  text: string;
  count: number;
}

function buildPositiveCases(): Case[] {
  const cases: Case[] = [];
  let i = 0;
  for (const verb of VERBS) {
    for (const noun of NOUNS) {
      for (const similar of SIMILAR) {
        // Variasikan posisi & bentuk angka supaya jumlah kombinasi tetap ratusan, bukan ribuan
        const variant = i % 5;
        const tail = TAILS[i % TAILS.length];
        i += 1;
        let text: string;
        let count: number;
        if (variant === 0) {
          text = `${verb} 5 ${noun} ${similar}${tail}`;
          count = 5;
        } else if (variant === 1) {
          text = `${verb} ${noun} ${similar} 3${tail}`;
          count = 3;
        } else if (variant === 2) {
          text = `${verb} ${noun} ${similar} sebanyak 7${tail}`;
          count = 7;
        } else if (variant === 3) {
          text = `${verb} tiga ${noun} ${similar}${tail}`;
          count = 3;
        } else {
          text = `${verb} ${noun} ${similar}${tail}`;
          count = 5; // tanpa angka → default 5
        }
        cases.push({ text: text.replace(/\s+/g, ' ').trim(), count });
      }
    }
  }
  return cases;
}

/** Gaya bebas yang tidak mengikuti pola kombinasi di atas */
const FREEFORM: Case[] = [
  { text: 'buatkan soal yang serupa 5', count: 5 },
  { text: 'soal yang mirip dong 5 biji', count: 5 },
  { text: '5 soal lagi', count: 5 },
  { text: '10 soal lagi dong', count: 10 },
  { text: 'latih aku lagi', count: 5 },
  { text: 'ujiin aku', count: 5 },
  { text: 'tes aku 5 soal', count: 5 },
  { text: 'uji saya dengan 4 soal', count: 4 },
  { text: 'aku mau ngerjain soal lagi', count: 5 },
  { text: 'mau soal lagi', count: 5 },
  { text: 'soal seperti ini lagi dong 3', count: 3 },
  { text: 'buat soal sejenis 10', count: 10 },
  { text: 'aku sudah jawab, sekarang kasih 5 soal yang serupa', count: 5 },
  { text: 'aku udah paham, bikinin soal kayak gini lagi', count: 5 },
  { text: 'biar makin paham, kasih latihan lagi 6', count: 6 },
  { text: 'boleh minta 2 soal tambahan?', count: 2 },
  { text: 'give me 5 more questions like this', count: 5 },
  { text: 'make 3 similar exercises', count: 3 },
  { text: 'kuis aku dong', count: 5 },
  { text: 'coba tes aku lagi', count: 5 },
  { text: 'latihan soal lagi dong sepuluh', count: 10 },
  { text: 'siapkan 8 soal latihan', count: 8 },
  { text: 'aku mau jawab soal serupa', count: 5 },
  { text: 'kasi soal lg dong yg mirip', count: 5 },
  { text: 'tambahin soal yang mirip sama nomor 21', count: 5 },
  { text: 'soal 5 biji yang mirip', count: 5 },
  { text: 'bikinin aku latihan baru empat', count: 4 },
  { text: 'tolong berikan dua soal yang sama seperti ini', count: 2 },
  { text: 'buatkan 15 soal serupa', count: 10 }, // dibatasi maksimal 10
  { text: 'saya ingin latihan lagi', count: 5 },
];

/** Pertanyaan biasa tentang soal / bahasa Inggris: TIDAK boleh dianggap minta soal */
const NEGATIVES = [
  'kenapa jawaban soal ini pakai is?',
  'apa kesalahan umum yang harus dihindari di soal ini?',
  'di soal 5 artinya apa?',
  'kok soal ini jawabannya are?',
  'maksudnya soal ini gimana?',
  'bedanya am dan is apa?',
  'kapan pakai a dan an',
  'happier itu dipakai kapan',
  'arti kata deploy',
  'jelaskan saja kenapa pakai is',
  'berikan contoh penggunaan dan case nyatanya',
  'buatkan contoh dialog singkat',
  'apa itu subject dan object',
  'gimana cara jawab soal ini?',
  'kenapa soal 21 pakai read bukan reads',
  'jawaban soal ini apa ya',
  'terima kasih penjelasannya',
  'sinonim fast apa aja',
  'pilihan kata kerja yang cocok untuk soal ini',
  'kesalahan umum dan perbaikannya',
];

const positives = [...buildPositiveCases(), ...FREEFORM];

test(`ratusan permintaan soal serupa dikenali (${positives.length} skenario)`, () => {
  assert.ok(positives.length >= 300, `butuh ≥300 skenario, ada ${positives.length}`);
  const misses: string[] = [];
  for (const c of positives) {
    if (!isPracticeRequest(c.text) || detectResponseFormat(c.text) !== 'practice') misses.push(c.text);
  }
  assert.deepEqual(misses, [], `tidak dikenali sebagai latihan:\n${misses.join('\n')}`);
});

test('jumlah soal yang diminta terbaca benar', () => {
  const wrong: string[] = [];
  for (const c of positives) {
    const n = detectRequestedExampleCount(c.text, null, 'practice');
    if (n !== c.count) wrong.push(`"${c.text}" → ${n}, harusnya ${c.count}`);
  }
  assert.deepEqual(wrong, [], wrong.join('\n'));
});

test(`pertanyaan biasa tidak dianggap minta soal (${NEGATIVES.length} skenario)`, () => {
  const wrong = NEGATIVES.filter((t) => detectResponseFormat(t) === 'practice');
  assert.deepEqual(wrong, [], `salah dianggap latihan:\n${wrong.join('\n')}`);
});

test('soal serupa mengikuti tipe soal yang sedang dibuka', () => {
  const byType: Record<string, string> = { mcq: 'mcq', lego: 'lego', typing: 'sentence', challenge: 'challenge' };
  for (const [type, kind] of Object.entries(byType)) {
    for (const c of FREEFORM) {
      // Teks yang menyebut jenis tertentu tidak ada di FREEFORM, jadi semuanya ikut tipe soal aktif
      assert.equal(detectPracticeKind(c.text, type), kind, `"${c.text}" di soal ${type}`);
    }
  }
});

test('jenis latihan yang disebut eksplisit menang atas tipe soal aktif', () => {
  const cases: Array<[string, string]> = [
    ['buatkan 5 soal serupa tapi pilihan ganda', 'mcq'],
    ['kasih soal susun kata yang mirip', 'lego'],
    ['bikinin soal isi titik lagi', 'blank'],
    ['buat 3 soal esai seperti ini', 'challenge'],
    ['kasih soal terjemahkan kalimat yang serupa', 'sentence'],
    ['5 soal campur semua tipe', 'mixed'],
  ];
  for (const type of ['mcq', 'lego', 'typing', 'challenge']) {
    for (const [text, kind] of cases) {
      assert.equal(detectPracticeKind(text, type), kind, `"${text}" di soal ${type}`);
    }
  }
});
