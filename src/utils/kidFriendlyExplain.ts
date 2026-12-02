import type { Lesson, Question } from '../types/dev-english.ts';

const PHRASE_GLOSSARY: Array<[RegExp, string, string]> = [
  [/\bis used to\b/i, 'is used to', 'dipakai untuk (fungsi benda/tool)'],
  [/\bthere is\b/i, 'There is', 'Ada (untuk 1 benda saja)'],
  [/\bthere are\b/i, 'There are', 'Ada (untuk lebih dari 1 benda / banyak)'],
  [/\bdo not\b/i, 'do not', 'tidak (kata bantu menyangkal kata kerja aksi)'],
  [/\bis not\b/i, 'is not', 'tidak / bukan (menyangkal kondisi/status benda tunggal)'],
  [/\bare not\b/i, 'are not', 'tidak / bukan (menyangkal kondisi subjek jamak/kamu)'],
  [/\binstead of\b/i, 'instead of', 'alih-alih / bukannya (yang seharusnya terjadi)'],
  [/\blooks good to me\b/i, 'looks good to me', 'menurutku sudah bagus semua'],
  [/\bready to merge\b/i, 'ready to merge', 'siap digabung ke branch utama'],
  [/\btake a look\b/i, 'take a look', 'melihat / mengecek sebentar'],
  [/\btake another look\b/i, 'take another look', 'mengecek ulang sebentar'],
  [/\bwhat do you think about\b/i, 'What do you think about', 'Bagaimana pendapatmu tentang... (saran sopan)'],
  [/\bcould you\b/i, 'Could you', 'Bisakah kamu... (permintaan sopan)'],
  [/\bno blockers\b/i, 'no blockers', 'tidak ada hambatan'],
  [/\bblocked by\b/i, 'blocked by', 'terhambat oleh'],
  [/\bworking on\b/i, 'working on', 'sedang mengerjakan'],
  [/\bright now\b/i, 'right now', 'saat ini / sekarang juga'],
  [/\bevery time\b/i, 'every time', 'setiap kali'],
];

const WORD_GLOSSARY: Record<string, string> = {
  i: 'Saya (pelaku tunggal)',
  you: 'Kamu / Kalian',
  we: 'Kami / Kita (jamak — lebih dari 1 orang)',
  they: 'Mereka (jamak — lebih dari 1 orang/benda)',
  it: 'Itu / Benda itu (1 benda saja)',
  he: 'Dia laki-laki (1 orang)',
  she: 'Dia perempuan (1 orang)',
  this: 'Ini (menunjuk 1 benda dekat)',
  these: 'Ini (menunjuk banyak benda dekat)',
  that: 'Itu (menunjuk 1 benda jauh)',
  my: 'Milik saya (diletakkan di depan bendanya)',
  your: 'Milik kamu (diletakkan di depan bendanya)',
  our: 'Milik kami/kita',
  their: 'Milik mereka',
  am: 'jembatan wajib khusus untuk "I" (saat tidak ada kata kerja aksi)',
  is: 'jembatan wajib untuk 1 orang/benda (selain I dan You)',
  are: 'jembatan wajib untuk You, We, They, atau benda banyak',
  a: 'sebuah / seorang (kata benda tunggal berawal huruf konsonan)',
  an: 'sebuah / seorang (kata benda tunggal berawal bunyi vokal a/i/u/e/o)',
  the: 'itu / tersebut (menunjuk benda spesifik yang sudah jelas)',
  not: 'tidak / bukan (kata penyangkal)',
  do: 'kata bantu tanya/negatif untuk kata kerja aksi',
  does: 'kata bantu tanya/negatif untuk subjek tunggal (he/she/it)',
  did: 'kata bantu bentuk lampau (kejadian kemarin)',
  can: 'bisa / dapat (kemampuan — diikuti kata kerja dasar)',
  will: 'akan (rencana waktu dekat — diikuti kata kerja dasar)',
  should: 'seharusnya (harapan atau saran)',
  might: 'mungkin (kemungkinan lembut saat review)',
  and: 'dan (menggabungkan 2 hal setara)',
  but: 'tapi / namun (menggabungkan 2 hal berlawanan)',
  because: 'karena (menjelaskan sebab/alasan)',
  so: 'jadi / sehingga (menunjukkan akibat)',
  to: 'untuk (+ kata kerja aksi) / ke (arah tujuan)',
  for: 'untuk (+ kata benda / orang / acara)',
  in: 'di dalam (folder, file, database, proyek)',
  on: 'di atas / di permukaan (halaman web, layar, baris kode)',
  from: 'dari (asal data atau sumber)',
  with: 'dengan / bersama',
  into: 'masuk ke dalam',
  during: 'selama (berlangsungnya sesuatu)',
  about: 'tentang',
  by: 'oleh',
  now: 'sekarang',
  today: 'hari ini',
  yesterday: 'kemarin (wajib pakai kata kerja lampau)',
  before: 'sebelumnya',
  first: 'pertama (langkah ke-1)',
  then: 'lalu / kemudian (langkah berikutnya)',
  finally: 'terakhir (langkah penutup)',
  when: 'ketika / saat (pemicu kejadian)',
  if: 'jika / kalau (syarat kondisi)',
  programmer: 'programmer / pembuat program',
  developer: 'developer / pengembang aplikasi',
  developers: 'para developer (banyak -> jamak)',
  beginner: 'pemula (baru belajar)',
  student: 'siswa / pelajar',
  students: 'para siswa',
  team: 'tim',
  same: 'sama',
  user: 'pengguna',
  users: 'para pengguna',
  laptop: 'laptop',
  code: 'kode program',
  app: 'aplikasi',
  apps: 'banyak aplikasi',
  website: 'situs web',
  server: 'server (komputer penyedia layanan)',
  api: 'API (jembatan penghubung data frontend-backend)',
  database: 'database (tempat penyimpanan data)',
  sqlite: 'SQLite (database ringan lokal)',
  file: 'file / berkas',
  folder: 'folder / direktori',
  page: 'halaman web',
  pages: 'banyak halaman web',
  login: 'masuk akun (login)',
  button: 'tombol',
  buttons: 'banyak tombol',
  bug: 'bug / kesalahan di kode',
  bugs: 'banyak bug',
  error: 'pesan kesalahan / error',
  errors: 'banyak error',
  warning: 'peringatan sistem',
  data: 'data / informasi',
  input: 'masukan / kolom ketik',
  password: 'kata sandi',
  email: 'surel / alamat email',
  comment: 'komentar',
  comments: 'banyak komentar',
  guide: 'panduan',
  meeting: 'rapat / pertemuan',
  project: 'proyek',
  feature: 'fitur aplikasi',
  features: 'banyak fitur',
  test: 'tes / menguji',
  tests: 'banyak tes',
  changes: 'perubahan kode',
  setup: 'pengaturan awal',
  layout: 'tata letak tampilan',
  screen: 'layar',
  header: 'bagian atas halaman',
  footer: 'bagian bawah halaman',
  dashboard: 'halaman utama ringkasan (dashboard)',
  profile: 'profil',
  search: 'pencarian / mencari',
  cache: 'cache (penyimpanan sementara biar cepat)',
  token: 'token (tiket izin akses)',
  key: 'kunci akses',
  keys: 'banyak kunci akses',
  access: 'akses / izin masuk',
  good: 'bagus / baik',
  easy: 'mudah',
  fast: 'cepat',
  slow: 'lambat',
  new: 'baru',
  old: 'lama',
  ready: 'siap',
  online: 'aktif / terhubung internet',
  offline: 'mati / tidak terhubung',
  empty: 'kosong',
  clean: 'bersih / rapi',
  simple: 'sederhana',
  clear: 'jelas',
  busy: 'sibuk',
  happy: 'senang',
  helpful: 'sangat membantu',
  working: 'berjalan / berfungsi',
  big: 'besar',
  short: 'pendek',
  small: 'kecil',
  messy: 'berantakan',
  null: 'kosong (belum ada nilai sama sekali)',
  disabled: 'dinonaktifkan (tidak bisa diklik)',
  faster: 'lebih cepat (kata pendek + -er)',
  easier: 'lebih mudah (easy -> easier)',
  better: 'lebih bagus (perubahan khusus dari good)',
  simpler: 'lebih sederhana',
  smaller: 'lebih kecil',
  safer: 'lebih aman',
  cheaper: 'lebih murah',
  lighter: 'lebih ringan',
  cleaner: 'lebih bersih/rapi',
  shorter: 'lebih pendek',
  worse: 'lebih buruk (perubahan khusus dari bad)',
  more: 'lebih (dipakai untuk kata panjang seperti reliable/flexible)',
  than: 'daripada (pasangan wajib perbandingan)',
  much: 'jauh (penekanan sebelum kata perbandingan)',
  very: 'sangat',
  too: 'terlalu',
  learn: 'belajar (kata kerja aksi)',
  use: 'memakai / menggunakan (kata kerja aksi)',
  make: 'membuat (kata kerja aksi)',
  have: 'mempunyai (kata kerja aksi)',
  need: 'membutuhkan (kata kerja aksi)',
  want: 'ingin (kata kerja aksi)',
  see: 'melihat (kata kerja aksi)',
  open: 'membuka (kata kerja aksi)',
  save: 'menyimpan (kata kerja aksi)',
  fix: 'memperbaiki (kata kerja aksi)',
  get: 'mengambil / mendapat (kata kerja aksi)',
  read: 'membaca (kata kerja aksi)',
  reads: 'membaca (untuk 1 benda/sistem -> tambah -s)',
  write: 'menulis (kata kerja aksi)',
  wrote: 'menulis (bentuk lampau kemarin)',
  send: 'mengirim (kata kerja aksi)',
  sends: 'mengirim (untuk 1 sistem -> tambah -s)',
  check: 'mengecek (kata kerja aksi)',
  checks: 'mengecek (untuk 1 sistem -> tambah -s)',
  click: 'mengklik (kata kerja aksi)',
  clicks: 'mengklik (untuk 1 user -> tambah -s)',
  delete: 'menghapus (kata kerja aksi)',
  prevent: 'mencegah (kata kerja aksi)',
  prevents: 'mencegah (untuk 1 perbaikan -> tambah -s)',
  help: 'membantu (kata kerja aksi)',
  helps: 'membantu (untuk 1 tool -> tambah -s)',
  store: 'menyimpan',
  stores: 'menyimpan (untuk 1 sistem -> tambah -s)',
  show: 'menampilkan',
  shows: 'menampilkan (untuk 1 sistem -> tambah -s)',
  returns: 'mengembalikan (untuk 1 server/API -> tambah -s)',
  happens: 'terjadi (untuk 1 bug/error -> tambah -s)',
  happened: 'telah terjadi (lampau)',
  fixed: 'memperbaiki (lampau -ed)',
  added: 'menambahkan (lampau -ed)',
  updated: 'memperbarui (lampau -ed)',
  updates: 'memperbarui (untuk 1 PR/UI -> tambah -s)',
  tested: 'menguji (lampau -ed)',
  verified: 'memverifikasi (lampau -ed)',
  validates: 'memeriksa keabsahan (untuk 1 backend -> tambah -s)',
  connects: 'menghubungkan',
  disables: 'menonaktifkan',
  reloads: 'memuat ulang',
  crashes: 'tiba-tiba berhenti/crash',
  reproduce: 'mengulang langkah munculnya bug',
  workaround: 'solusi sementara sebelum perbaikan permanen',
  locally: 'secara lokal (di laptop sendiri)',
  live: 'sudah tayang / aktif',
  resolved: 'sudah teratasi',
  feat: 'penambahan fitur baru (label Git commit)',
  pr: 'Pull Request (permintaan penggabungan kode)',
  adds: 'menambahkan',
  fixes: 'memperbaiki',
  merged: 'sudah digabung ke branch utama',
  merging: 'sedang menggabungkan',
  release: 'rilis ke pengguna',
  feedback: 'masukan / saran review',
};

function cleanToken(token: string): string {
  return token.replace(/^[^a-zA-Z0-9+]+|[^a-zA-Z0-9+]+$/g, '');
}

function buildWordBreakdownBullets(sentence: string): string[] {
  const bullets: string[] = [];
  const usedLower = new Set<string>();

  for (const [regex, label, meaning] of PHRASE_GLOSSARY) {
    if (regex.test(sentence)) {
      bullets.push(`- \`${label}\` = **${meaning}**`);
      for (const part of label.toLowerCase().split(/\s+/)) {
        usedLower.add(part);
      }
    }
  }

  const rawTokens = sentence.split(/\s+/).filter(Boolean);
  for (const raw of rawTokens) {
    const cleaned = cleanToken(raw);
    if (!cleaned) continue;
    const lower = cleaned.toLowerCase();
    if (usedLower.has(lower)) continue;
    const glossaryMeaning = WORD_GLOSSARY[lower];
    if (glossaryMeaning) {
      bullets.push(`- \`${cleaned}\` = ${glossaryMeaning}`);
      usedLower.add(lower);
    }
  }

  return bullets.slice(0, 8);
}

function extractSimpleIndonesianMeaning(question: Question): string {
  const prompt = String(question.prompt || '').trim();
  const quotedMatch = prompt.match(/"([^"]+)"/);
  if (quotedMatch?.[1]) {
    return quotedMatch[1];
  }
  return prompt.replace(/^(Susun kalimat|Ketik|Susun pertanyaan|Susun komentar[^:]*):\s*/i, '');
}

function getFormulaPattern(lessonId: number): string {
  switch (lessonId) {
    case 1:
      return '`[Siapa/Benda] + [am / is / are] + [Sifat / Profesi / Status]`';
    case 2:
      return '`[Siapa] + [Kata Kerja Aksi] + [Apa/Objek]` *(TANPA am/is/are!)*';
    case 3:
      return '`[Siapa] + [is not / do not] + ...` atau `[Is / Are / Do] + [Siapa] + ...?`';
    case 4:
      return '`[Kalimat 1] + [and / but / because / to / for] + [Kalimat 2 / Tujuan]`';
    case 5:
      return '`[There is / There are] + [Benda] + [in / on] + [Tempat]` atau `... from [Asal] to [Tujuan]`';
    case 6:
      return '`[Opsi A] + is + [kata pendek-er / more kata panjang] + than + [Opsi B]`';
    case 7:
      return '`[Alat/Fungsi] + [is used to / can / helps us] + [Kata Kerja Dasar]`';
    case 8:
      return '`First, ... Then, ... Finally, ...` atau `If / When [Kondisi], [Akibat]`';
    case 9:
      return '`[The frontend / backend / server / database] + [Kata Kerja + -s] + [Objek]`';
    case 10:
      return '`Yesterday I [V-lampau] -> Today I am working on ... -> No blockers / Blocked by ...`';
    case 11:
      return '`[Bug] + happens when [Kondisi] (instead of [Ekspektasi]). Workaround / Fix: ...`';
    case 12:
      return '`feat/fix: ...` | `This PR adds/fixes ...` | `Could you ...?` / `What do you think about + V-ing?`';
    default:
      return '`[Subjek] + [Pola Utama] + [Keterangan]`';
  }
}

function buildConcreteTrap(lessonId: number, fullSentence: string): string {
  const clean = fullSentence.trim();
  const lower = clean.toLowerCase();

  if (lessonId === 1) {
    if (lower.startsWith('i am ')) {
      const rest = clean.slice(5);
      return [
        `- **Salah:** \`I ${rest}\` *(lupa memasang jembatan \`am\` di antara \`I\` dan \`${rest.split(' ')[0]}\`)*`,
        `- **Salah:** \`I is ${rest}\` *(pasangan \`I\` bukan \`is\`, harus \`am\`)*`,
        `- **Benar:** \`${clean}\``,
      ].join('\n');
    }
    if (/\bis\b/.test(lower)) {
      const noBridge = clean.replace(/\bis\s+/i, '');
      const wrongAre = clean.replace(/\bis\b/i, 'are');
      return [
        `- **Salah:** \`${noBridge}\` *(lupa jembatan \`is\` padahal belum ada kata kerja aksi)*`,
        `- **Salah:** \`${wrongAre}\` *(benda cuma 1 tunggal, jadi pakai \`is\`, bukan \`are\`)*`,
        `- **Benar:** \`${clean}\``,
      ].join('\n');
    }
    if (/\bare\b/.test(lower)) {
      const wrongIs = clean.replace(/\bare\b/i, 'is');
      return [
        `- **Salah:** \`${wrongIs}\` *(subjek jamak/kamu harus pakai \`are\`, bukan \`is\`)*`,
        `- **Benar:** \`${clean}\``,
      ].join('\n');
    }
  }

  if (lessonId === 2) {
    const doubleBridge = clean.replace(/^(I|You|We|They)\s+/i, (m, sub: string) =>
      sub.toLowerCase() === 'i' ? `${sub} am ` : `${sub} are `
    );
    if (doubleBridge !== clean) {
      return [
        `- **Salah:** \`${doubleBridge}\` *(dobel! Jangan pakai \`am/are\` kalau sudah ada kata kerja aksi)*`,
        `- **Benar:** \`${clean}\``,
      ].join('\n');
    }
  }

  if (lessonId === 3) {
    if (/\bdo not\b/i.test(lower)) {
      const wrongBe = clean.replace(/\bdo not\b/i, 'am not');
      return [
        `- **Salah:** \`${wrongBe}\` *(karena ada kata kerja aksi, menyangkalnya harus pakai \`do not\`, bukan \`am/is not\`)*`,
        `- **Benar:** \`${clean}\``,
      ].join('\n');
    }
    if (lower.startsWith('do ')) {
      const wrongAre = clean.replace(/^Do\b/i, 'Are');
      return [
        `- **Salah:** \`${wrongAre}\` *(ada kata kerja aksi, kata tanya harus \`Do\`, bukan \`Are/Is\`)*`,
        `- **Benar:** \`${clean}\``,
      ].join('\n');
    }
  }

  if (lessonId === 4 && /\bto\b/i.test(lower)) {
    const wrongFor = clean.replace(/\bto\b/i, 'for');
    return [
      `- **Salah:** \`${wrongFor}\` *(sebelum kata kerja aksi harus \`to\`, bukan \`for\`)*`,
      `- **Benar:** \`${clean}\``,
    ].join('\n');
  }

  if (lessonId === 6 && /\b(faster|easier|smaller|safer|cheaper|lighter|cleaner|shorter|simpler)\b/i.test(lower)) {
    const wrongMore = clean.replace(
      /\b(faster|easier|smaller|safer|cheaper|lighter|cleaner|shorter|simpler)\b/i,
      (w) => `more ${w.replace(/(ier|er)$/, '')}`
    );
    return [
      `- **Salah:** \`${wrongMore}\` *(kata sifat pendek cukup tambah \`-er\`, jangan pakai \`more\`)*`,
      `- **Benar:** \`${clean}\``,
    ].join('\n');
  }

  if (lessonId === 7 && /\bcan\b/i.test(lower)) {
    const wrongTo = clean.replace(/\bcan\s+/i, 'can to ');
    return [
      `- **Salah:** \`${wrongTo}\` *(setelah \`can\`, langsung kata kerja dasar tanpa \`to\`)*`,
      `- **Benar:** \`${clean}\``,
    ].join('\n');
  }

  return `- **Tips Anti-Salah:** Baca pelan-pelan susunan balok katanya — \`${clean}\`. Pastikan tidak ada kata jembatan atau huruf \`-s\` yang tertinggal.`;
}

export function buildKidFriendlyWhy(
  question: Question,
  lesson: Lesson | null,
  fullSentence: string,
  coreWhy: string
): string {
  const lessonId =
    lesson?.id ?? Number(String(question.id || '').match(/^p(\d+)-/)?.[1] ?? 1);
  const meaningId = extractSimpleIndonesianMeaning(question);
  const wordBullets = buildWordBreakdownBullets(fullSentence);
  const formula = getFormulaPattern(lessonId);
  const trap = buildConcreteTrap(lessonId, fullSentence);

  const sections: string[] = [
    `**1. Arti & Maksud Kalimat**\n- Kalimat utuh: \`${fullSentence}\`\n- Maksudnya: **${meaningId}**`,
  ];

  if (wordBullets.length > 0) {
    sections.push(`**2. Bedah Kata per Kata (Seperti Balok Lego)**\n${wordBullets.join('\n')}`);
  }

  sections.push(
    `**3. Penjelasan Gampang (Untuk Pemula)**\n${coreWhy}\n- **Rumus cepat:** ${formula}`
  );

  if (trap) {
    sections.push(`**4. Awas Jebakan! (Bandingkan Salah vs Benar)**\n${trap}`);
  }

  return sections.join('\n\n');
}
