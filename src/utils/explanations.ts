import type {
  Lesson,
  Question,
  QuestionDeepExplanation,
  RealCaseExample,
} from '../types/dev-english.ts';
import { buildKidFriendlyWhy } from './kidFriendlyExplain.ts';

interface DeepDetail {
  why: string;
  realCases: RealCaseExample[];
}

const PROPER_OR_TECH_WORDS = new Map<string, string>([
  ['i', 'I'],
  ['api', 'API'],
  ['json', 'JSON'],
  ['pr', 'PR'],
  ['ui', 'UI'],
  ['git', 'Git'],
  ['docker', 'Docker'],
  ['vite', 'Vite'],
  ['webpack', 'Webpack'],
  ['python', 'Python'],
  ['c++', 'C++'],
  ['chrome', 'Chrome'],
  ['firefox', 'Firefox'],
  ['vs', 'VS'],
  ['html', 'HTML'],
  ['css', 'CSS'],
]);

function formatSentenceCase(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  const words = trimmed.split(/\s+/).map((token, idx) => {
    const match = token.match(/^([^a-zA-Z0-9+]*)([a-zA-Z0-9+]+)([^a-zA-Z0-9+]*)$/);
    if (!match) return token;
    const [, prefix, core, suffix] = match;
    const lower = core.toLowerCase();
    if (PROPER_OR_TECH_WORDS.has(lower)) {
      return `${prefix}${PROPER_OR_TECH_WORDS.get(lower)}${suffix}`;
    }
    if (idx === 0) {
      return `${prefix}${core.charAt(0).toUpperCase()}${core.slice(1)}${suffix}`;
    }
    return token;
  });

  let formatted = words.join(' ');
  if (!/[.?!"]$/.test(formatted)) {
    formatted += '.';
  }
  return formatted;
}

export function buildFullSentence(question: Question | null | undefined, userRawAnswer = ''): string {
  if (!question) return '';

  if (question.type === 'challenge') {
    return String(userRawAnswer || '').trim();
  }

  const primary = question.acceptedAnswers?.[0] || '';

  if (question.type === 'mcq' && question.template) {
    const tpl = question.template.trim();
    if (tpl === '___') {
      return primary;
    }

    if (primary.includes(' / ')) {
      const parts = primary.split(' / ').map((p) => p.trim());
      let idx = 0;
      return tpl.replace(/___/g, () => {
        const part = parts[idx] ?? '';
        idx += 1;
        return part;
      });
    }

    if (tpl.includes('___')) {
      return tpl.replace('___', primary);
    }

    return primary;
  }

  return formatSentenceCase(primary);
}

const LESSON_1_EXPLANATIONS: Record<string, DeepDetail> = {
  'p1-q1': {
    why: 'Subjek "I" (Saya) adalah satu-satunya subjek yang berpasangan dengan "am" di masa sekarang. Karena "a programmer" adalah profesi (bukan kata kerja aksi), kalimat wajib memakai jembatan "am", bukan "is" atau "are".',
    realCases: [
      {
        context: 'Perkenalan di Grup Tim / Slack',
        en: 'Hi everyone, I am a frontend programmer.',
        id: 'Halo semuanya, saya adalah seorang programmer frontend.',
        reason: 'Dipakai saat hari pertama masuk kerja atau bergabung ke channel proyek baru.',
      },
      {
        context: 'Update Status Diri',
        en: 'I am ready for the code review.',
        id: 'Saya sudah siap untuk code review.',
        reason: 'Memberi kabar ke rekan tim bahwa pull request sudah bisa diperiksa.',
      },
      {
        context: 'Daily Standup / Debugging',
        en: 'I am on the login branch right now.',
        id: 'Saya sedang berada di branch login sekarang.',
        reason: 'Menjelaskan posisi/status pekerjaanmu saat ini dengan pola I + am.',
      },
    ],
  },
  'p1-q2': {
    why: '"This code" (Kode ini) merujuk pada 1 benda tunggal (setara "It"). Untuk 1 benda/orang selain I dan You, jembatannya selalu "is" — bukan "am" (khusus I) dan bukan "are" (khusus jamak).',
    realCases: [
      {
        context: 'Review Pull Request',
        en: 'This code is clean and easy to read.',
        id: 'Kode ini rapi dan mudah dibaca.',
        reason: 'Memberikan pujian atau penilaian terhadap kode teman satu tim.',
      },
      {
        context: 'Laporan Masalah Performa',
        en: 'This query is very slow in production.',
        id: 'Query ini sangat lambat di production.',
        reason: 'Subjek tunggal ("This query") memakai "is" untuk menjelaskan sifat/kondisinya.',
      },
      {
        context: 'Diskusi Fitur Baru',
        en: 'This feature is important for users.',
        id: 'Fitur ini penting untuk para pengguna.',
        reason: 'Menyampaikan prioritas sebuah fitur dengan subjek tunggal.',
      },
    ],
  },
  'p1-q3': {
    why: '"We" artinya Kita atau Kami, yang selalu bermakna jamak (lebih dari 1 orang). Dalam kalimat status atau kondisi tanpa kata kerja aksi, subjek jamak (We, You, They) wajib memakai jembatan "are" — bukan "is" (khusus 1 orang/benda) dan bukan "am" (khusus I).',
    realCases: [
      {
        context: 'Update Tim di Slack / Chat',
        en: 'We are ready to deploy the app.',
        id: 'Kami sudah siap men-deploy aplikasinya.',
        reason: 'Mengabarkan kesiapan tim sebelum merilis fitur ke server production.',
      },
      {
        context: 'Daily Standup / Rapat Teknis',
        en: 'We are on the same page.',
        id: 'Kita sudah satu pemahaman / sepakat.',
        reason: 'Frasa nyata paling populer saat rapat tim untuk memastikan semua orang sepakat.',
      },
      {
        context: 'Kerja Tim & Kolaborasi',
        en: 'We are backend developers in this team.',
        id: 'Kami adalah developer backend di tim ini.',
        reason: 'Memperkenalkan peran/identitas kelompok yang berjumlah lebih dari 1 orang.',
      },
    ],
  },
  'p1-q4': {
    why: 'Setelah "I am", untuk menyebut satu profesi atau status tunggal ("seorang pemula"), selalu sisipkan kata sandang "a" sebelum kata benda: "I am a beginner".',
    realCases: [
      {
        context: 'Bertanya di Forum / Discord Developer',
        en: 'I am a beginner in JavaScript, can you help me?',
        id: 'Saya pemula di JavaScript, bisakah kamu bantu saya?',
        reason: 'Membuka pertanyaan teknis dengan sopan agar penjawab menjelaskan dengan bahasa sederhana.',
      },
      {
        context: 'Bio Profil GitHub',
        en: 'I am a junior web developer.',
        id: 'Saya adalah seorang pengembang web junior.',
        reason: 'Pola umum untuk deskripsi singkat profil GitHub atau LinkedIn.',
      },
      {
        context: 'Onboarding Proyek Baru',
        en: 'I am a member of the mobile team.',
        id: 'Saya adalah anggota tim mobile.',
        reason: 'Memperkenalkan posisi kamu di dalam tim.',
      },
    ],
  },
  'p1-q5': {
    why: 'Kata penunjuk "This" (ini) diletakkan di depan kata bendanya -> "This code" (bukan "Code this"). Karena "This code" tunggal dan diikuti kata sifat "good", jembatannya adalah "is".',
    realCases: [
      {
        context: 'Code Review Positif',
        en: 'This solution is good for small teams.',
        id: 'Solusi ini bagus untuk tim kecil.',
        reason: 'Menilai sebuah pendekatan kode/arsitektur saat diskusi tim.',
      },
      {
        context: 'Tes Kecepatan API',
        en: 'This response is very fast.',
        id: 'Respons ini sangat cepat.',
        reason: 'Melaporkan hasil pengecekan endpoint API.',
      },
      {
        context: 'Menilai Desain UI',
        en: 'This layout is clean on mobile.',
        id: 'Tata letak ini rapi di layar HP.',
        reason: 'Mengomentari tampilan UI dari suatu komponen tunggal.',
      },
    ],
  },
  'p1-q6': {
    why: '"That" (itu) juga selalu berada di depan bendanya -> "That app" (bukan "App that"). Karena hanya ada 1 aplikasi yang ditunjuk, pakai jembatan "is" sebelum kata sifat "fast".',
    realCases: [
      {
        context: 'Membandingkan Tool / Framework',
        en: 'That tool is fast and lightweight.',
        id: 'Alat itu cepat dan ringan.',
        reason: 'Menunjuk tool tertentu yang sedang dibahas di rapat atau chat.',
      },
      {
        context: 'Menunjuk Bug di Tiket Jira',
        en: 'That endpoint is currently down.',
        id: 'Endpoint itu sedang mati saat ini.',
        reason: 'Melaporkan satu endpoint bermasalah yang sudah dibahas sebelumnya.',
      },
      {
        context: 'Diskusi Legacy System',
        en: 'That database is quite old.',
        id: 'Database itu sudah cukup tua/lama.',
        reason: 'Membahas sistem lama yang tidak berada dekat dengan fokus saat ini.',
      },
    ],
  },
  'p1-q7': {
    why: 'Kata ganti milik "My" (milik saya) diletakkan sebelum bendanya -> "My laptop" (bukan "Laptop my"). Karena hanya 1 laptop, jembatannya wajib "is" sebelum kata sifat "new".',
    realCases: [
      {
        context: 'Kendala Setup Lingkungan Kerja',
        en: 'My laptop is slow when running Docker.',
        id: 'Laptop saya lambat saat menjalankan Docker.',
        reason: 'Menjelaskan kendala perangkat ke tim saat proses build terasa berat.',
      },
      {
        context: 'Update Pekerjaan',
        en: 'My code is ready for testing.',
        id: 'Kode saya sudah siap untuk diuji.',
        reason: 'Memberitahu QA atau rekan tim bahwa fitur sudah bisa dites.',
      },
      {
        context: 'Mengabarkan Tugas Selesai',
        en: 'My task is done for today.',
        id: 'Tugas saya sudah selesai untuk hari ini.',
        reason: 'Kalimat singkat yang sering dipakai di chat tim sebelum pulang.',
      },
    ],
  },
  'p1-q8': {
    why: '"The server" merujuk pada 1 server spesifik (tunggal). Kalimat "Servernya online" tidak memiliki kata kerja aksi, sehingga wajib memakai jembatan "is": "The server is online."',
    realCases: [
      {
        context: 'Setelah Deployment Selesai',
        en: 'The staging server is online now.',
        id: 'Server staging sudah aktif sekarang.',
        reason: 'Mengabari QA dan tim di Slack setelah selesai melakukan deploy.',
      },
      {
        context: 'Insiden / Troubleshooting',
        en: 'The payment service is offline.',
        id: 'Layanan pembayaran sedang mati.',
        reason: 'Melaporkan kondisi layanan yang terganggu ke tim engineering.',
      },
      {
        context: 'Cek Kesiapan Database',
        en: 'The database is ready for migration.',
        id: 'Database sudah siap untuk migrasi.',
        reason: 'Mengonfirmasi status infrastruktur sebelum menjalankan skrip migrasi.',
      },
    ],
  },
  'p1-q9': {
    why: 'Untuk memperkenalkan status/profesi tunggal dirimu sendiri, selalu ikuti pola: I + am + a + [kata sifat/profesi]. Kata "a" berarti "seorang".',
    realCases: [
      {
        context: 'Interview atau Perkenalan Tim',
        en: 'I am a junior backend developer.',
        id: 'Saya adalah seorang developer backend junior.',
        reason: 'Memperkenalkan level dan bidang spesialisasimu secara profesional.',
      },
      {
        context: 'Bertanya di Grup Komunitas',
        en: 'I am a new student in this bootcamp.',
        id: 'Saya adalah murid baru di bootcamp ini.',
        reason: 'Memperkenalkan diri saat bergabung ke komunitas belajar.',
      },
      {
        context: 'Kolaborasi Lintas Tim',
        en: 'I am a full-stack engineer on this project.',
        id: 'Saya adalah engineer full-stack di proyek ini.',
        reason: 'Menjelaskan peranmu dalam suatu proyek baru.',
      },
    ],
  },
  'p1-q10': {
    why: 'Kalimat status atau identitas tanpa kata kerja aksi selalu butuh jembatan "am / is / are" yang sesuai dengan jumlah subjeknya: I -> am, tunggal -> is, jamak (You/We/They) -> are.',
    realCases: [
      {
        context: 'Status Diri (I + am)',
        en: 'I am confident with HTML and CSS.',
        id: 'Saya percaya diri dengan HTML dan CSS.',
        reason: 'Menyampaikan kemampuan atau kondisi dirimu sendiri.',
      },
      {
        context: 'Status Benda Tunggal (is)',
        en: 'This dashboard is responsive.',
        id: 'Dashboard ini responsif.',
        reason: 'Menjelaskan kondisi 1 fitur atau halaman.',
      },
      {
        context: 'Status Tim Jamak (are)',
        en: 'We are happy with the result.',
        id: 'Kami senang dengan hasilnya.',
        reason: 'Mengungkapkan kondisi/perasaan tim secara bersama-sama.',
      },
    ],
  },
};

function getLesson2Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target.includes('learn')) {
    return {
      why: 'Karena sudah ada kata kerja aksi "learn" (belajar), JANGAN tambahkan "am/is/are". Langsung sambungkan subjek + kata kerja aksi: "I learn coding" (bukan "I am learn coding").',
      realCases: [
        {
          context: 'Sharing Progress Belajar',
          en: 'I learn TypeScript every morning.',
          id: 'Saya belajar TypeScript setiap pagi.',
          reason: 'Menceritakan kebiasaan belajar teknologi baru tanpa menyelipkan "am".',
        },
        {
          context: 'Onboarding di Tim Baru',
          en: 'We learn the new codebase together.',
          id: 'Kami mempelajari basis kode baru ini bersama-sama.',
          reason: 'Subjek jamak "We" juga langsung diikuti kata kerja dasar "learn".',
        },
        {
          context: 'Evaluasi Setelah Debugging',
          en: 'I learn something new from this bug.',
          id: 'Saya belajar hal baru dari bug ini.',
          reason: 'Pola [Subjek] + [Kata Kerja] + [Objek] untuk refleksi kerja harian.',
        },
      ],
    };
  }
  if (target.includes('need') || target.includes('help')) {
    return {
      why: '"need" (butuh) adalah kata kerja aksi/kebutuhan, jadi langsung dipakai setelah subjek tanpa "am/is/are". Pola: [Subjek] + need + [Objek].',
      realCases: [
        {
          context: 'Meminta Bantuan di Slack',
          en: 'I need help with this database error.',
          id: 'Saya butuh bantuan dengan error database ini.',
          reason: 'Cara paling jelas dan sopan saat stuck di tugas koding.',
        },
        {
          context: 'Diskusi Kebutuhan API',
          en: 'We need user data from the backend.',
          id: 'Kami butuh data user dari backend.',
          reason: 'Meminta endpoint atau data tambahan ke tim backend.',
        },
        {
          context: 'Perencanaan Sprint',
          en: 'I need more time to test this feature.',
          id: 'Saya butuh waktu lebih untuk mengetes fitur ini.',
          reason: 'Mengomunikasikan estimasi waktu ke PM atau tech lead.',
        },
      ],
    };
  }
  if (target.includes('fix') || target.includes('error') || target.includes('see')) {
    return {
      why: 'Kata kerja aksi seperti "fix" (memperbaiki) atau "see" (melihat) langsung menempel pada subjek "I / We" tanpa kata bantu "am/is/are".',
      realCases: [
        {
          context: 'Melaporkan Temuan Bug',
          en: 'I see a layout bug on the login page.',
          id: 'Saya melihat bug tata letak di halaman login.',
          reason: 'Menjelaskan apa yang terlihat di layar saat melakukan QA atau testing.',
        },
        {
          context: 'Update Pekerjaan ke Tim',
          en: 'I fix the broken link in the footer.',
          id: 'Saya memperbaiki tautan rusak di footer.',
          reason: 'Kalimat aksi langsung menjelaskan apa yang kamu kerjakan.',
        },
        {
          context: 'Debugging Bersama',
          en: 'I see a 500 error in the console.',
          id: 'Saya melihat error 500 di console.',
          reason: 'Membagikan gejala error yang muncul di DevTools.',
        },
      ],
    };
  }
  return {
    why: 'Dalam kalimat aksi dasar dengan subjek I/You/We/They, langsung gunakan pola [Subjek] + [Kata Kerja Dasar] + [Objek] tanpa menyelipkan am/is/are.',
    realCases: [
      {
        context: 'Setup Tools Kerja',
        en: 'I use VS Code for daily programming.',
        id: 'Saya memakai VS Code untuk pemrograman harian.',
        reason: 'Menyebutkan tool yang kamu pakai sehari-hari.',
      },
      {
        context: 'Membangun Proyek',
        en: 'We make a web app for small businesses.',
        id: 'Kami membuat aplikasi web untuk bisnis kecil.',
        reason: 'Menjelaskan produk yang sedang dikerjakan tim.',
      },
      {
        context: 'Aktivitas Coding',
        en: 'I open the config file and save the changes.',
        id: 'Saya membuka file konfigurasi dan menyimpan perubahannya.',
        reason: 'Menggunakan kata kerja aksi "open" dan "save" secara berurutan.',
      },
    ],
  };
}

function getLesson3Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  const tpl = (q.template || '').toLowerCase();
  if (target === 'do' || target.includes('do not') || target.includes("don't")) {
    if (tpl.startsWith('___') || target.startsWith('do ')) {
      return {
        why: 'Karena kalimat ini memiliki kata kerja aksi ("need" atau "have"), kalimat tanya wajib diawali "Do" (bukan "Is" atau "Are"): "Do you + [kata kerja]?".',
        realCases: [
          {
            context: 'Membantu Rekan Tim',
            en: 'Do you need help with the setup?',
            id: 'Apakah kamu butuh bantuan dengan setup-nya?',
            reason: 'Menawarkan bantuan secara natural ke teman satu tim.',
          },
          {
            context: 'Mengecek Akses / Environment',
            en: 'Do you have access to the staging server?',
            id: 'Apakah kamu punya akses ke server staging?',
            reason: 'Menanyakan kepemilikan akses atau kredensial ke rekan kerja.',
          },
          {
            context: 'Konfirmasi Pemahaman',
            en: 'Do you understand the new API flow?',
            id: 'Apakah kamu mengerti alur API yang baru?',
            reason: 'Bertanya menggunakan kata kerja aksi "understand".',
          },
        ],
      };
    }
    return {
      why: 'Untuk menyangkal kalimat yang sudah memiliki kata kerja aksi ("know", "understand", "have"), tambahkan "do not" (atau "don\'t") sebelum kata kerjanya — JANGAN pakai "am not" atau "is not".',
      realCases: [
        {
          context: 'Mengakui Ketidaktahuan dengan Profesional',
          en: 'I do not know why this test fails yet.',
          id: 'Saya belum tahu mengapa tes ini gagal.',
          reason: 'Pakai "I do not know" saat sedang menginvestigasi penyebab error.',
        },
        {
          context: 'Meminta Penjelasan Ulang',
          en: 'Sorry, I do not understand this requirement.',
          id: 'Maaf, saya kurang mengerti kebutuhan fitur ini.',
          reason: 'Meminta klarifikasi saat spesifikasi tugas belum jelas.',
        },
        {
          context: 'Melaporkan Kekurangan Data',
          en: 'I do not have the API key for production.',
          id: 'Saya tidak punya API key untuk production.',
          reason: 'Menyampaikan bahwa kamu belum memiliki file/akses tertentu.',
        },
      ],
    };
  }
  if (tpl.startsWith('is ') || target.startsWith('is ')) {
    return {
      why: 'Kalimat tanya tanpa kata kerja aksi ("ready", "online", "clean") cukup memindahkan "Is" (untuk 1 benda) atau "Are" (untuk jamak) ke paling depan kalimat.',
      realCases: [
        {
          context: 'Cek Kesiapan Rilis',
          en: 'Is the server ready for deployment?',
          id: 'Apakah servernya sudah siap untuk deploy?',
          reason: 'Pertanyaan cepat di grup tim sebelum menekan tombol deploy.',
        },
        {
          context: 'Cek Status Tiket',
          en: 'Is this feature complete?',
          id: 'Apakah fitur ini sudah selesai?',
          reason: 'Memastikan status penyelesaian suatu task tanpa kata kerja aksi.',
        },
        {
          context: 'Bertanya ke Tim QA',
          en: 'Are the tests ready?',
          id: 'Apakah tesnya sudah siap?',
          reason: 'Untuk subjek jamak ("the tests"), gunakan "Are" di depan.',
        },
      ],
    };
  }
  return {
    why: 'Untuk menyangkal status/kondisi (seperti "not ready" atau "not working"), tambahkan "not" tepat setelah jembatan is/am/are. Untuk menyangkal aksi, pakai "do not" sebelum kata kerja.',
    realCases: [
      {
        context: 'Melaporkan Fitur Bermasalah',
        en: 'The submit button is not working on Safari.',
        id: 'Tombol kirim tidak berfungsi di Safari.',
        reason: 'Pola "... is not working" adalah kalimat paling umum saat melaporkan bug UI.',
      },
      {
        context: 'Mengabarkan Progres Belum Siap',
        en: 'The API endpoint is not ready yet.',
        id: 'Endpoint API-nya belum siap.',
        reason: 'Menjelaskan bahwa modul backend masih dalam pengerjaan.',
      },
      {
        context: 'Cek Masalah di Tim',
        en: 'I do not see any errors in the log.',
        id: 'Saya tidak melihat error apa pun di log.',
        reason: 'Menyangkal kata kerja aksi "see" memakai "do not".',
      },
    ],
  };
}

function getLesson4Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target === 'because' || target.includes('because')) {
    return {
      why: '"because" (karena) menghubungkan suatu akibat/kondisi dengan penyebabnya. Pola: [Kondisi/Masalah] + because + [Penyebab].',
      realCases: [
        {
          context: 'Menjelaskan Penyebab Error',
          en: 'The login failed because the token is expired.',
          id: 'Login gagal karena tokennya sudah kedaluwarsa.',
          reason: 'Menjelaskan akar masalah (root cause) secara singkat kepada tim.',
        },
        {
          context: 'Laporan Performa Halaman',
          en: 'The page loads slowly because the images are too big.',
          id: 'Halaman memuat lambat karena gambarnya terlalu besar.',
          reason: 'Menjawab pertanyaan PM mengenai kenapa halaman terasa berat.',
        },
        {
          context: 'Alasan Perubahan Kode',
          en: 'We refactored this file because it was hard to read.',
          id: 'Kami merapikan file ini karena sebelumnya sulit dibaca.',
          reason: 'Menjelaskan alasan di balik perubahan kode pada deskripsi PR.',
        },
      ],
    };
  }
  if (target === 'for' || target.includes(' for ')) {
    return {
      why: 'Kata "for" berarti "untuk", dan selalu diikuti kata benda atau orang (contoh: "for users", "for beginners", "for testing") — jangan pakai "for" sebelum kata kerja dasar.',
      realCases: [
        {
          context: 'Menjelaskan Target Fitur',
          en: 'This admin panel is only for internal staff.',
          id: 'Panel admin ini hanya untuk staf internal.',
          reason: '"internal staff" adalah orang/benda, sehingga memakai "for".',
        },
        {
          context: 'Dokumentasi Library',
          en: 'This library is great for small projects.',
          id: 'Library ini sangat bagus untuk proyek kecil.',
          reason: 'Menjelaskan kecocokan suatu tool terhadap jenis proyek tertentu.',
        },
        {
          context: 'Penjelasan File Konfigurasi',
          en: 'This folder is for static assets.',
          id: 'Folder ini untuk aset statis (gambar/ikon).',
          reason: 'Menjelaskan peruntukan sebuah direktori proyek.',
        },
      ],
    };
  }
  if (target === 'to' || target.includes(' to ')) {
    return {
      why: 'Gunakan "to" (untuk) jika kata setelahnya adalah kata kerja aksi dasar (contoh: "to make", "to fix", "to learn"). Dua kata kerja juga disambung dengan "to" (contoh: "want to learn").',
      realCases: [
        {
          context: 'Menjelaskan Tujuan Script',
          en: 'We run this script to clean old logs.',
          id: 'Kami menjalankan skrip ini untuk membersihkan log lama.',
          reason: 'Setelah "to", langsung diikuti kata kerja dasar "clean".',
        },
        {
          context: 'Pesan Commit / Debugging',
          en: 'I added a try-catch block to handle network errors.',
          id: 'Saya menambahkan try-catch untuk menangani error jaringan.',
          reason: 'Menjelaskan tujuan penambahan kode secara padat dan jelas.',
        },
        {
          context: 'Rencana Belajar / Pengembangan',
          en: 'I want to improve the page speed.',
          id: 'Saya ingin meningkatkan kecepatan halaman.',
          reason: 'Menyambungkan "want" dengan kata kerja kedua "improve" memakai "to".',
        },
      ],
    };
  }
  return {
    why: '"and" menggabungkan dua hal yang sejalan, sedangkan "but" menghubungkan dua hal yang bertentangan (misalnya fitur sudah jalan, tapi masih lambat atau kurang rapi).',
    realCases: [
      {
        context: 'Catatan Saat Refactor',
        en: 'The feature works, but the code is hard to maintain.',
        id: 'Fiturnya berjalan, tetapi kodenya sulit dirawat.',
        reason: 'Memberikan masukan seimbang (apresiasi dulu lalu masalah) dengan "but".',
      },
      {
        context: 'Menilai Kualitas Kode',
        en: 'This function is short and easy to test.',
        id: 'Fungsi ini singkat dan mudah dites.',
        reason: 'Menggabungkan dua sifat positif dengan "and".',
      },
      {
        context: 'Diskusi Trade-off Teknis',
        en: 'The query is accurate, but it takes five seconds.',
        id: 'Query-nya akurat, tapi memakan waktu lima detik.',
        reason: 'Menyampaikan kelebihan sekaligus kekurangan sebuah solusi.',
      },
    ],
  };
}

function getLesson5Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target.includes('there are')) {
    return {
      why: 'Untuk menyatakan "Ada..." dengan benda jamak (lebih dari satu, misal "two bugs"), wajib pakai "There are" — bukan "There is".',
      realCases: [
        {
          context: 'Laporan Code Review',
          en: 'There are two unused variables in this file.',
          id: 'Ada dua variabel yang tidak terpakai di dalam file ini.',
          reason: 'Karena "two variables" jamak, awali kalimat dengan "There are".',
        },
        {
          context: 'Evaluasi Hasil Testing',
          en: 'There are three failing tests on the checkout branch.',
          id: 'Ada tiga tes yang gagal di branch checkout.',
          reason: 'Melaporkan jumlah error/test gagal yang lebih dari satu.',
        },
        {
          context: 'Diskusi Opsi Teknis',
          en: 'There are two ways to solve this problem.',
          id: 'Ada dua cara untuk menyelesaikan masalah ini.',
          reason: 'Membuka diskusi saat mengajukan beberapa alternatif solusi.',
        },
      ],
    };
  }
  if (target.includes('there is')) {
    return {
      why: 'Gunakan "There is" untuk menyatakan "Ada 1 benda" (tunggal, misal "an error" atau "a button"). Posisi di dalam file memakai "in", sedangkan di layar/halaman memakai "on".',
      realCases: [
        {
          context: 'Debugging Error File',
          en: 'There is a syntax error in line 42.',
          id: 'Ada sebuah syntax error di baris 42.',
          reason: 'Menunjukkan lokasi spesifik 1 error di dalam file.',
        },
        {
          context: 'QA / Pengecekan UI',
          en: 'There is a typo on the checkout page.',
          id: 'Ada satu salah ketik (typo) di halaman checkout.',
          reason: 'Untuk halaman/layar (page/screen), selalu pakai kata tempat "on".',
        },
        {
          context: 'Pengecekan Konfigurasi',
          en: 'There is a missing key in the config file.',
          id: 'Ada kunci yang hilang di dalam file konfigurasi.',
          reason: 'Menyebutkan 1 kekurangan di dalam sebuah file ("in").',
        },
      ],
    };
  }
  if (target === 'on' || target.includes(' on ')) {
    return {
      why: 'Untuk posisi tampilan di layar, halaman web, atau platform (page, screen, mobile, Chrome), Bahasa Inggris memakai preposisi "on" ("on the page", "on the screen").',
      realCases: [
        {
          context: 'Bug Tampilan UI',
          en: 'The loading spinner is stuck on the screen.',
          id: 'Ikon loading macet di layar.',
          reason: 'Segala sesuatu yang tampil di permukaan layar memakai "on the screen".',
        },
        {
          context: 'Komunikasi Fitur Web',
          en: 'We show the total price on the payment page.',
          id: 'Kami menampilkan total harga di halaman pembayaran.',
          reason: 'Menjelaskan posisi elemen di halaman web ("on the ... page").',
        },
        {
          context: 'Laporan Browser',
          en: 'This layout breaks on mobile screens.',
          id: 'Tata letak ini berantakan di layar ponsel.',
          reason: 'Perangkat/layar juga memakai "on".',
        },
      ],
    };
  }
  if (target.includes('from')) {
    return {
      why: 'Preposisi "from" berarti "dari", dipakai untuk menjelaskan asal datangnya data atau response (contoh: "from the database", "from the API").',
      realCases: [
        {
          context: 'Menjelaskan Alur Data',
          en: 'We fetch the user list from the REST API.',
          id: 'Kami mengambil daftar user dari REST API.',
          reason: 'Menjelaskan sumber data berasal dari API.',
        },
        {
          context: 'Debugging Input',
          en: 'This value comes from the environment file.',
          id: 'Nilai ini berasal dari file environment.',
          reason: 'Melacak asal nilai suatu variabel konfigurasi.',
        },
        {
          context: 'Integrasi Database',
          en: 'The report reads sales data from the database.',
          id: 'Laporan itu membaca data penjualan dari database.',
          reason: 'Menunjukkan arah sumber data ("from").',
        },
      ],
    };
  }
  return {
    why: 'Preposisi "in" berarti "di dalam" (file, folder, database, objek kode). Sedangkan "on" untuk layar/halaman, dan "from" untuk sumber asal data.',
    realCases: [
      {
        context: 'Mencari Lokasi File',
        en: 'The database config is in the root folder.',
        id: 'Konfigurasi database ada di dalam folder utama.',
        reason: 'File yang berada di dalam folder selalu memakai "in".',
      },
      {
        context: 'Penyimpanan Data',
        en: 'We store user sessions in Redis.',
        id: 'Kami menyimpan sesi user di dalam Redis.',
        reason: 'Menyimpan sesuatu di dalam database/storage memakai "in".',
      },
      {
        context: 'Menunjuk Lokasi Kode',
        en: 'The validation logic is in utils/grader.js.',
        id: 'Logika validasinya ada di dalam file utils/grader.js.',
        reason: 'Menjawab rekan tim yang bertanya di file mana suatu fungsi berada.',
      },
    ],
  };
}

function getLesson6Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target.includes('better')) {
    return {
      why: 'Kata sifat "good" (bagus) memiliki bentuk perbandingan tidak beraturan: berubah menjadi "better" (bukan "gooder" atau "more good"). Tambahkan "than" jika menyebut pembandingnya.',
      realCases: [
        {
          context: 'Diskusi Arsitektur',
          en: 'PostgreSQL is better than SQLite for high traffic.',
          id: 'PostgreSQL lebih bagus daripada SQLite untuk trafik tinggi.',
          reason: 'Membandingkan dua teknologi berdasarkan skala proyek.',
        },
        {
          context: 'Evaluasi UX',
          en: 'The new onboarding flow is much better now.',
          id: 'Alur onboarding yang baru jauh lebih baik sekarang.',
          reason: 'Jika tidak menyebut pembandingnya di belakang, "than" tidak perlu ditulis.',
        },
        {
          context: 'Code Review',
          en: 'Using early returns is better than deep nesting.',
          id: 'Memakai early return lebih baik daripada nesting yang dalam.',
          reason: 'Menyarankan praktik kode yang lebih baik secara objektif.',
        },
      ],
    };
  }
  if (target === 'than') {
    return {
      why: 'Untuk membandingkan dua hal ("lebih ... daripada ..."), gunakan "than" (pakai huruf a). Jangan tertukar dengan "then" (pakai huruf e) yang artinya "lalu / kemudian".',
      realCases: [
        {
          context: 'Laporan Optimasi',
          en: 'The new endpoint is three times faster than before.',
          id: 'Endpoint baru ini tiga kali lebih cepat daripada sebelumnya.',
          reason: 'Menyertakan "than" tepat sebelum pembanding ("before").',
        },
        {
          context: 'Memilih Framework',
          en: 'React is more flexible than rigid templates.',
          id: 'React lebih fleksibel daripada template kaku.',
          reason: 'Kata "than" selalu mendampingi bentuk perbandingan.',
        },
        {
          context: 'Perbandingan Ukuran Bundle',
          en: 'This build is smaller than the previous version.',
          id: 'Hasil build ini lebih kecil daripada versi sebelumnya.',
          reason: 'Membandingkan metrik rilis terbaru dengan versi lama.',
        },
      ],
    };
  }
  return {
    why: 'Kata sifat pendek (1–2 suku kata seperti fast, easy, clean, simple) cukup ditambah akhiran "-er" untuk arti "lebih ..." (faster, easier, cleaner, simpler) — bukan "more fast" atau "more easy".',
    realCases: [
      {
        context: 'Memilih Build Tool',
        en: 'Vite is faster than older bundlers.',
        id: 'Vite lebih cepat daripada bundler versi lama.',
        reason: 'fast -> faster + than.',
      },
      {
        context: 'Saran Penulisan Kode',
        en: 'Small functions are easier to debug.',
        id: 'Fungsi-fungsi kecil lebih mudah di-debug.',
        reason: 'Akhiran -y pada "easy" berubah menjadi -ier ("easier").',
      },
      {
        context: 'Hasil Refactoring',
        en: 'The refactored component is cleaner and simpler.',
        id: 'Komponen yang sudah dirapikan lebih bersih dan lebih sederhana.',
        reason: 'Melaporkan peningkatan kualitas kode ke tim.',
      },
    ],
  };
}

function getLesson7Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target.includes('can')) {
    return {
      why: 'Kata "can" (bisa/dapat) langsung diikuti kata kerja dasar tanpa "to" dan tanpa akhiran -s/-ing/-ed: "Cache can make..." (bukan "can to make").',
      realCases: [
        {
          context: 'Usulan Optimasi Performa',
          en: 'Adding an index can speed up this query.',
          id: 'Menambahkan indeks bisa mempercepat query ini.',
          reason: 'Mengusulkan solusi teknis beserta kemampuannya.',
        },
        {
          context: 'Menjelaskan Kemampuan Tool',
          en: 'This linter can catch syntax errors early.',
          id: 'Linter ini bisa menangkap syntax error lebih awal.',
          reason: 'Menjelaskan manfaat suatu tool ke tim.',
        },
        {
          context: 'Dokumentasi Fitur',
          en: 'Users can export their report as PDF.',
          id: 'Pengguna bisa mengekspor laporan mereka sebagai PDF.',
          reason: 'Menjelaskan kapabilitas fitur dari sisi pengguna.',
        },
      ],
    };
  }
  if (target.includes('helps')) {
    return {
      why: 'Pola "[Tool/Library] helps us [kata kerja dasar]" dipakai untuk menjelaskan bagaimana suatu alat membantu pekerjaan tim. Karena subjeknya tunggal ("Git"), "help" mendapat akhiran -s -> "helps".',
      realCases: [
        {
          context: 'Menjelaskan Manfaat Testing',
          en: 'Unit tests help us catch regressions early.',
          id: 'Unit test membantu kita menangkap regresi lebih awal.',
          reason: 'Jika subjeknya jamak ("Unit tests"), pakai "help" tanpa -s.',
        },
        {
          context: 'Onboarding Junior',
          en: 'TypeScript helps us prevent type bugs.',
          id: 'TypeScript membantu kita mencegah bug tipe data.',
          reason: 'Subjek tunggal ("TypeScript") memakai "helps us".',
        },
        {
          context: 'Review Alat Kerja',
          en: 'Prettier helps us keep code formatting consistent.',
          id: 'Prettier membantu kita menjaga format kode tetap konsisten.',
          reason: 'Menjelaskan fungsi praktis suatu library di tim.',
        },
      ],
    };
  }
  return {
    why: 'Pola "[Alat/Fungsi] is used to + [kata kerja dasar]" berarti "dipakai untuk ...". Selalu pakai bentuk "used" (akhiran -d) dan kata kerja dasar setelah "to" (contoh: "is used to send", bukan "is used to sending").',
    realCases: [
      {
        context: 'Menjelaskan Kode di Dokumentasi / README',
        en: 'This middleware is used to verify JWT tokens.',
        id: 'Middleware ini dipakai untuk memverifikasi token JWT.',
        reason: 'Kalimat standar paling rapi untuk menjelaskan fungsi sebuah file atau modul.',
      },
      {
        context: 'Onboarding Rekan Baru',
        en: 'Redis is used to cache frequent database queries.',
        id: 'Redis dipakai untuk meng-cache query database yang sering diakses.',
        reason: 'Menjelaskan peran komponen infrastruktur di sistem.',
      },
      {
        context: 'Presentasi Teknis / Interview',
        en: 'Docker is used to run the app consistently on any machine.',
        id: 'Docker dipakai untuk menjalankan aplikasi secara konsisten di mesin mana pun.',
        reason: 'Menjelaskan kegunaan utama tool dengan pola "is used to + verb".',
      },
    ],
  };
}

function getLesson8Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target.includes('if') || target.includes('when')) {
    return {
      why: '"If" (Jika) dan "When" (Ketika) dipakai untuk menjelaskan kondisi logika program, persis seperti blok if() di kode. Bagian kondisi dan bagian hasil dipisahkan dengan koma.',
      realCases: [
        {
          context: 'Menjelaskan Validasi Form',
          en: 'If the email format is invalid, the form shows a warning.',
          id: 'Jika format email tidak valid, form akan menampilkan peringatan.',
          reason: 'Menerjemahkan logika if/else di kode ke bahasa yang mudah dipahami PM/QA.',
        },
        {
          context: 'Menjelaskan Interaksi User',
          en: 'When the user clicks logout, the app clears the session.',
          id: 'Ketika pengguna mengklik logout, aplikasi menghapus sesi.',
          reason: '"When" cocok untuk aksi/event yang memicu perilaku sistem.',
        },
        {
          context: 'Penanganan Error API',
          en: 'If the request times out, it retries automatically.',
          id: 'Jika request kehabisan waktu, sistem mencoba ulang otomatis.',
          reason: 'Menjelaskan mekanisme fallback atau retry di backend.',
        },
      ],
    };
  }
  return {
    why: 'Gunakan penanda urutan "First," (Pertama), "Then," (Lalu), dan "Finally," (Terakhir) dengan tanda koma setelahnya agar langkah teknis atau alur program mudah diikuti.',
    realCases: [
      {
        context: 'Instruksi Setup Proyek (README)',
        en: 'First, install dependencies. Then, run the dev server.',
        id: 'Pertama, pasang dependensi. Lalu, jalankan server dev.',
        reason: 'Membuat panduan instalasi yang ringkas dan bebas salah langkah.',
      },
      {
        context: 'Menjelaskan Alur Checkout',
        en: 'First, we validate the cart. Then, we process the payment.',
        id: 'Pertama, kami memvalidasi keranjang. Lalu, kami memproses pembayaran.',
        reason: 'Menceritakan alur bisnis aplikasi secara bertahap saat rapat.',
      },
      {
        context: 'Langkah Penutup Deployment',
        en: 'Finally, verify the health check endpoint.',
        id: 'Terakhir, verifikasi endpoint pengecekan kesehatan server.',
        reason: 'Menandai langkah penutup dengan "Finally,".',
      },
    ],
  };
}

function getLesson9Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target === 'from') {
    return {
      why: 'Kata kerja "receives" (menerima) selalu berpasangan dengan "from" (dari): "receives a response from the API" — bukan "to" atau "in".',
      realCases: [
        {
          context: 'Menjelaskan Siklus API',
          en: 'The client receives JSON data from the backend.',
          id: 'Klien menerima data JSON dari backend.',
          reason: 'Menggambarkan arah kembalinya data ke sisi frontend.',
        },
        {
          context: 'Penjelasan Webhook',
          en: 'Our server receives payment updates from Stripe.',
          id: 'Server kami menerima pembaruan pembayaran dari Stripe.',
          reason: 'Menjelaskan integrasi layanan pihak ketiga.',
        },
        {
          context: 'Debugging State',
          en: 'This component receives props from its parent.',
          id: 'Komponen ini menerima props dari komponen induknya.',
          reason: 'Dipakai saat menjelaskan aliran data di React/Vue.',
        },
      ],
    };
  }
  if (target === 'is') {
    return {
      why: 'Subjek "The main bottleneck" berjumlah satu (tunggal), sehingga memakai jembatan "is" sebelum menjelaskan lokasinya ("in the database").',
      realCases: [
        {
          context: 'Analisis Performa',
          en: 'The bottleneck is in the image upload service.',
          id: 'Hambatan utamanya ada di layanan unggah gambar.',
          reason: 'Menunjukkan titik paling lambat di arsitektur.',
        },
        {
          context: 'Investigasi Bug',
          en: 'The root cause is in the authentication middleware.',
          id: 'Akar masalahnya ada di middleware autentikasi.',
          reason: 'Melaporkan letak sumber bug ke tech lead.',
        },
        {
          context: 'Diskusi Infrastruktur',
          en: 'Our primary database is in the Singapore region.',
          id: 'Database utama kita berada di region Singapura.',
          reason: 'Menjelaskan posisi komponen tunggal di sistem.',
        },
      ],
    };
  }
  return {
    why: 'Saat menjelaskan cara kerja sistem secara umum, subjek komponen tunggal ("The frontend", "The backend", "The server") wajib membuat kata kerja berakhiran "-s" (sends, returns, checks, gets, displays).',
    realCases: [
      {
        context: 'Interview System Design',
        en: 'The frontend sends a POST request to the auth endpoint.',
        id: 'Frontend mengirim request POST ke endpoint autentikasi.',
        reason: 'Menjelaskan langkah pertama komunikasi client-server.',
      },
      {
        context: 'Menjelaskan Alur Backend',
        en: 'The backend checks the credentials and returns a JWT token.',
        id: 'Backend mengecek kredensial dan mengembalikan token JWT.',
        reason: 'Memakai "checks" dan "returns" (keduanya +s) untuk subjek tunggal.',
      },
      {
        context: 'Menjelaskan Render UI',
        en: 'The UI displays a loading skeleton while fetching data.',
        id: 'UI menampilkan kerangka loading saat mengambil data.',
        reason: 'Menggambarkan perilaku frontend dengan kata kerja tunggal "displays".',
      },
    ],
  };
}

function getLesson10Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target.includes('am working') || target.includes('today')) {
    return {
      why: 'Untuk aktivitas yang sedang dikerjakan hari ini di Daily Standup, gunakan pola "Today, I am working on..." atau "Today, I am [verb]-ing...". Jangan lupakan "am" sebelum kata kerja "-ing".',
      realCases: [
        {
          context: 'Daily Standup Pagi',
          en: 'Today, I am working on the password reset flow.',
          id: 'Hari ini, saya sedang mengerjakan alur reset password.',
          reason: 'Format standar update pekerjaan hari ini di rapat tim.',
        },
        {
          context: 'Update di Slack Standup Bot',
          en: 'Today, I am writing integration tests for the cart API.',
          id: 'Hari ini, saya sedang menulis integration test untuk API keranjang.',
          reason: 'Melaporkan fokus tugas spesifik yang sedang berlangsung.',
        },
        {
          context: 'Penutup Update Standup',
          en: 'No blockers today, everything is on track.',
          id: 'Tidak ada kendala hari ini, semuanya sesuai jadwal.',
          reason: 'Menutup laporan standup secara ringkas jika tidak ada hambatan.',
        },
      ],
    };
  }
  if (target.includes('fixed') || target.includes('finished') || target.includes('yesterday')) {
    return {
      why: 'Karena menceritakan pekerjaan yang sudah selesai kemarin ("Yesterday"), kata kerja harus berbentuk lampau (akhiran "-ed" seperti worked, fixed, finished).',
      realCases: [
        {
          context: 'Laporan Progres Kemarin',
          en: 'Yesterday, I fixed the layout bug on mobile.',
          id: 'Kemarin, saya memperbaiki bug tata letak di layar HP.',
          reason: '"Yesterday" memicu penggunaan bentuk lampau "fixed".',
        },
        {
          context: 'Menyelesaikan Tugas Sprint',
          en: 'Yesterday, I finished the user profile API.',
          id: 'Kemarin, saya menyelesaikan API profil pengguna.',
          reason: 'Menunjukkan task kemarin sudah beres ("finished").',
        },
        {
          context: 'Review Bersama Tim',
          en: 'Yesterday, I worked on database optimization with Budi.',
          id: 'Kemarin, saya mengerjakan optimasi database bersama Budi.',
          reason: 'Menyebutkan pekerjaan kemarin yang mungkin masih berlanjut.',
        },
      ],
    };
  }
  return {
    why: 'Di dunia kerja Agile/Scrum, gunakan "I am blocked on ..." untuk melapor jika tugas tertahan, "is down" untuk server mati, dan "I need help with ..." untuk meminta bantuan spesifik.',
    realCases: [
      {
        context: 'Melaporkan Blocker ke Scrum Master',
        en: 'I am blocked on the payment task because the sandbox API is down.',
        id: 'Saya terhambat di tugas pembayaran karena API sandbox sedang mati.',
        reason: 'Menjelaskan hambatan sekaligus penyebabnya dalam satu kalimat jelas.',
      },
      {
        context: 'Meminta Bantuan Teknis',
        en: 'I need help with the local Redis configuration.',
        id: 'Saya butuh bantuan dengan konfigurasi Redis lokal.',
        reason: 'Mengajak rekan senior berdiskusi setelah standup selesai.',
      },
      {
        context: 'Menunggu Review Tim Lain',
        en: 'I am blocked waiting for the backend PR to be merged.',
        id: 'Saya terhambat karena menunggu PR backend di-merge.',
        reason: 'Situasi nyata saat frontend bergantung pada perubahan backend.',
      },
    ],
  };
}

function getLesson11Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target.includes('instead of')) {
    return {
      why: '"instead of" artinya "alih-alih / bukannya", dipakai untuk membandingkan bug yang terjadi vs perilaku yang seharusnya. Kata kerja setelah "instead of" berbentuk "-ing" (contoh: "instead of loading").',
      realCases: [
        {
          context: 'Laporan Bug UI di Jira',
          en: 'The modal closes instead of saving the form.',
          id: 'Modal-nya menutup alih-alih menyimpan form.',
          reason: 'Langsung memperjelas selisih antara kondisi error dan harapan.',
        },
        {
          context: 'Bug Redirect Halaman',
          en: 'It redirects to home instead of showing the dashboard.',
          id: 'Sistem mengarahkan ke beranda alih-alih menampilkan dashboard.',
          reason: 'Sangat ringkas untuk menuliskan "actual vs expected behavior".',
        },
        {
          context: 'Bug API Response',
          en: 'The endpoint returns 200 OK instead of 400 Bad Request.',
          id: 'Endpoint mengembalikan 200 OK alih-alih 400 Bad Request.',
          reason: 'Laporan bug backend yang presisi.',
        },
      ],
    };
  }
  if (target.includes('workaround') || target.includes('click') || target.includes('added')) {
    return {
      why: 'Dalam laporan bug dan perbaikannya: langkah reproduksi memakai kalimat perintah langsung ("Click...", "Open..."), solusi sementara disebut "As a workaround, ...", dan perbaikan memakai bentuk lampau ("I added / fixed ... to prevent ...").',
      realCases: [
        {
          context: 'Steps to Reproduce di GitHub Issue',
          en: 'Step 1: Open settings. Step 2: Click the Save button.',
          id: 'Langkah 1: Buka pengaturan. Langkah 2: Klik tombol Simpan.',
          reason: 'Instruksi langsung tanpa subjek membuat langkah bug mudah diikuti.',
        },
        {
          context: 'Info Solusi Sementara untuk Tim Support',
          en: 'As a workaround, users can refresh the page.',
          id: 'Sebagai solusi sementara, pengguna bisa me-refresh halaman.',
          reason: 'Membantu tim CS/user tetap bisa lanjut sementara bug diperbaiki.',
        },
        {
          context: 'Menjelaskan Root Fix di Tiket',
          en: 'I added a null check to prevent the app from crashing.',
          id: 'Saya menambahkan pengecekan null untuk mencegah aplikasi crash.',
          reason: 'Menjelaskan tindakan perbaikan sekaligus tujuannya ("to prevent...").',
        },
      ],
    };
  }
  return {
    why: 'Untuk menjelaskan kapan atau mengapa bug muncul, gunakan "happens when [kondisi]" atau "happens because [penyebab]". Subjek tunggal seperti "The error" atau "This" selalu membuat kata kerja memakai "-s" (happens, works, freezes).',
    realCases: [
      {
        context: 'Menjelaskan Kondisi Pemicu Bug',
        en: 'The crash happens when the user uploads a file over 10 MB.',
        id: 'Crash terjadi ketika pengguna mengunggah file di atas 10 MB.',
        reason: 'Memberi petunjuk kondisi spesifik agar developer lain bisa mereproduksi bug.',
      },
      {
        context: 'Membandingkan Antar Browser',
        en: 'This bug happens on Safari, but works fine on Chrome.',
        id: 'Bug ini terjadi di Safari, tapi berjalan normal di Chrome.',
        reason: 'Membatasi ruang lingkup bug agar lebih cepat ditemukan.',
      },
      {
        context: 'Melaporkan Fitur Tidak Berjalan',
        en: 'The search filter is not working properly after the update.',
        id: 'Filter pencarian tidak berfungsi dengan benar setelah pembaruan.',
        reason: 'Menambahkan "properly" menunjukkan fitur jalan sebagian tapi keliru.',
      },
    ],
  };
}

function getLesson12Deep(q: Question): DeepDetail {
  const target = (q.acceptedAnswers?.[0] || '').toLowerCase();
  if (target.startsWith('feat:') || target.startsWith('fix:')) {
    return {
      why: 'Konvensi standar Git commit (Conventional Commits) selalu memakai kata kerja perintah dasar ("add", "fix", "update"), bukan "-ing" atau "-ed" — artinya "commit ini jika diterapkan akan menambah/memperbaiki...".',
      realCases: [
        {
          context: 'Menambah Fitur Baru',
          en: 'feat: add Google login button',
          id: 'fitur: tambahkan tombol login Google',
          reason: 'Pakai "add" (kata kerja dasar) setelah prefix "feat:".',
        },
        {
          context: 'Memperbaiki Bug',
          en: 'fix: handle empty cart on checkout',
          id: 'perbaikan: tangani keranjang kosong saat checkout',
          reason: 'Pakai "handle" / "resolve" / "fix" dalam bentuk dasar setelah "fix:".',
        },
        {
          context: 'Merapikan Kode Tanpa Ubah Fitur',
          en: 'refactor: simplify user validation helper',
          id: 'refactor: sederhanakan helper validasi user',
          reason: 'Menjaga riwayat Git tetap bersih dan mudah dicari tim.',
        },
      ],
    };
  }
  if (target.includes('could you') || target.includes('nit:') || target.includes('might') || target.includes('looks good')) {
    return {
      why: 'Dalam code review profesional, hindari nada memerintah ("Fix this!"). Gunakan "Could you...?" untuk meminta tolong, "Nit:" untuk saran kecil, "might fail" untuk menunjukkan potensi bug secara objektif, dan "Looks good to me" untuk menyetujui PR.',
      realCases: [
        {
          context: 'Meminta Review PR di Slack',
          en: 'Could you take a look at my PR when you have a moment?',
          id: 'Bisakah kamu cek PR saya saat ada waktu luang?',
          reason: 'Menghargai waktu rekan kerja dengan nada yang sopan.',
        },
        {
          context: 'Menunjukkan Edge Case Saat Review',
          en: 'This function might throw an error if the array is empty.',
          id: 'Fungsi ini mungkin memunculkan error jika array-nya kosong.',
          reason: 'Memakai "might" terdengar kolaboratif dan fokus pada kode, bukan menyalahkan orang.',
        },
        {
          context: 'Menyetujui Pull Request',
          en: 'Looks good to me, ready to merge!',
          id: 'Sudah terlihat bagus menurut saya, siap di-merge!',
          reason: 'Kalimat standar untuk menutup review setelah semua komentar diselesaikan.',
        },
      ],
    };
  }
  return {
    why: 'Deskripsi Pull Request biasanya dibuka dengan subjek tunggal "This PR", sehingga kata kerjanya mendapat akhiran -s/-es ("This PR adds...", "This PR fixes...").',
    realCases: [
      {
        context: 'Judul / Pembuka Deskripsi PR',
        en: 'This PR adds email verification to the signup flow.',
        id: 'PR ini menambahkan verifikasi email ke alur pendaftaran.',
        reason: 'Merangkum perubahan utama PR dalam 1 kalimat pembuka.',
      },
      {
        context: 'PR Perbaikan Bug',
        en: 'This PR fixes the memory leak in the dashboard chart.',
        id: 'PR ini memperbaiki kebocoran memori di grafik dashboard.',
        reason: 'Kata "fix" berakhiran -x sehingga menjadi "fixes" untuk subjek "This PR".',
      },
      {
        context: 'Ringkasan Perubahan di PR',
        en: 'I added unit tests to cover the new billing logic.',
        id: 'Saya menambahkan unit test untuk mencakup logika penagihan baru.',
        reason: 'Menceritakan apa yang baru saja kamu kerjakan pada PR tersebut.',
      },
    ],
  };
}

function getLesson1Deep(_q: Question, fullSentence: string): DeepDetail {
  const lower = fullSentence.toLowerCase();

  if (lower.includes('ready') || lower.includes('meeting')) {
    return {
      why: 'Kata "ready" (siap) adalah kata sifat/keadaan, BUKAN kata kerja aksi. Karena pelakunya "I" (Saya), maka di tengah wajib dipasang jembatan "am". Kata "for" dipakai untuk menyambungkan kesiapan ke suatu acara atau tujuan seperti "the meeting".',
      realCases: [
        {
          context: 'Sebelum Rapat / Kelas Online',
          en: 'I am ready for the meeting.',
          id: 'Saya siap untuk rapatnya.',
          reason: 'Mengabarkan ke guru atau tim bahwa kamu sudah siap memulai rapat.',
        },
        {
          context: 'Siap Demo Proyek',
          en: 'I am ready for the presentation.',
          id: 'Saya siap untuk presentasi.',
          reason: 'Memakai pola yang sama: I am ready for + [nama acara].',
        },
        {
          context: 'Siap Memeriksa Kode',
          en: 'I am ready to test the app.',
          id: 'Saya siap untuk mengetes aplikasi.',
          reason: 'Jika setelah ready diikuti kata kerja ("test"), sambung dengan "to".',
        },
      ],
    };
  }

  if (lower.includes('busy')) {
    return {
      why: '"busy" (sibuk) menjelaskan kondisi/keadaan seseorang, bukan kata kerja. Untuk subjek "I" (Saya), jembatannya wajib "am". Tambahan "right now" berarti "sekarang juga".',
      realCases: [
        {
          context: 'Membalas Chat Saat Fokus',
          en: 'I am busy right now.',
          id: 'Saya sedang sibuk sekarang.',
          reason: 'Cara sopan memberi tahu teman bahwa kamu sedang fokus mengerjakan sesuatu.',
        },
        {
          context: 'Di Sekolah / Tugas Kelompok',
          en: 'I am busy with my homework.',
          id: 'Saya sedang sibuk mengerjakan PR.',
          reason: 'Pakai "with" jika ingin menyebut hal yang sedang membuatmu sibuk.',
        },
        {
          context: 'Saat Jam Sibuk Tim',
          en: 'We are busy today.',
          id: 'Kami sibuk hari ini.',
          reason: 'Jika pelakunya jamak "We", jembatannya berubah menjadi "are".',
        },
      ],
    };
  }

  if (lower.includes('happy')) {
    return {
      why: '"happy" (senang) adalah kata sifat perasaan. Pelaku "I" selalu memakai jembatan "am", lalu kata "with" menghubungkan perasaan senang dengan hal yang disukai ("this project").',
      realCases: [
        {
          context: 'Selesai Kerja Kelompok',
          en: 'I am happy with this project.',
          id: 'Saya senang dengan proyek ini.',
          reason: 'Menyampaikan rasa puas atas hasil kerja bersama.',
        },
        {
          context: 'Hasil Kode Lancar',
          en: 'We are happy with the new website.',
          id: 'Kami senang dengan website barunya.',
          reason: 'Jika lebih dari satu orang ("We"), gunakan "are".',
        },
        {
          context: 'Apresiasi Desain',
          en: 'I am happy with the layout.',
          id: 'Saya senang dengan tata letaknya.',
          reason: 'Ungkapan ramah untuk memuji tampilan buatan teman.',
        },
      ],
    };
  }

  if (lower.includes('database') || lower.includes('api') || lower.includes('login page') || lower.includes('guide') || lower.includes('your code')) {
    return {
      why: 'Subjek kalimat ini hanya berjumlah 1 benda tunggal (setara "It"), seperti "This database", "The API", "The login page", "This guide", atau "Your code". Karena tidak ada kata kerja aksi, wajib memakai jembatan tunggal "is".',
      realCases: [
        {
          context: 'Mengecek Isi Database',
          en: 'This database is empty.',
          id: 'Database ini kosong.',
          reason: 'Database cuma 1 dan "empty" itu keadaan, jadi pakai "is".',
        },
        {
          context: 'Melaporkan Gangguan API',
          en: 'The API is offline.',
          id: 'API itu sedang mati/offline.',
          reason: 'Menyatakan status 1 layanan ke tim secara singkat.',
        },
        {
          context: 'Memuji Kode & Panduan',
          en: 'Your code is clean and this guide is very clear.',
          id: 'Kodemu rapi dan panduan ini sangat jelas.',
          reason: 'Setiap benda tunggal memakai jembatan "is".',
        },
      ],
    };
  }

  if (/\b(are|you|we|they|these)\b/.test(lower)) {
    return {
      why: 'Subjek "You" (kamu/kalian), "We" (kami/kita), "They" (mereka), atau benda banyak berakhiran -s ("these pages") adalah subjek jamak/kamu. Jembatan wajibnya selalu "are" — jangan memakai "is" atau "am".',
      realCases: [
        {
          context: 'Kerja Kelompok / Tim',
          en: 'We are in the same team.',
          id: 'Kita berada di tim yang sama.',
          reason: '"We" itu lebih dari 1 orang, jadi wajib memakai "are".',
        },
        {
          context: 'Mengapresiasi Bantuan Teman',
          en: 'They are very helpful.',
          id: 'Mereka sangat membantu.',
          reason: '"They" (mereka) selalu dipasangkan dengan "are".',
        },
        {
          context: 'Melaporkan Banyak Halaman',
          en: 'These pages are slow.',
          id: 'Halaman-halaman ini lambat.',
          reason: 'Karena "pages" memakai -s (banyak), jembatannya pakai "are".',
        },
      ],
    };
  }

  if (/\bis\b/.test(lower)) {
    return LESSON_1_EXPLANATIONS['p1-q2'];
  }
  if (/\bi am\b/.test(lower)) {
    return LESSON_1_EXPLANATIONS['p1-q1'];
  }
  return LESSON_1_EXPLANATIONS['p1-q10'];
}

export function computeQuestionDeepExplanation(
  question: Question | null | undefined,
  lesson: Lesson | null = null
): QuestionDeepExplanation | null {
  if (!question) return null;

  const fullSentence = buildFullSentence(question);
  const lessonId = lesson?.id ?? Number(String(question.id || '').match(/^p(\d+)-/)?.[1] ?? 1);

  let details: DeepDetail;
  if (LESSON_1_EXPLANATIONS[question.id]) {
    details = LESSON_1_EXPLANATIONS[question.id];
  } else {
    switch (lessonId) {
      case 1:
        details = getLesson1Deep(question, fullSentence);
        break;
      case 2:
        details = getLesson2Deep(question);
        break;
      case 3:
        details = getLesson3Deep(question);
        break;
      case 4:
        details = getLesson4Deep(question);
        break;
      case 5:
        details = getLesson5Deep(question);
        break;
      case 6:
        details = getLesson6Deep(question);
        break;
      case 7:
        details = getLesson7Deep(question);
        break;
      case 8:
        details = getLesson8Deep(question);
        break;
      case 9:
        details = getLesson9Deep(question);
        break;
      case 10:
        details = getLesson10Deep(question);
        break;
      case 11:
        details = getLesson11Deep(question);
        break;
      case 12:
        details = getLesson12Deep(question);
        break;
      default:
        details = LESSON_1_EXPLANATIONS['p1-q10'];
    }
  }

  return {
    fullSentence,
    why: buildKidFriendlyWhy(question, lesson, fullSentence, details.why),
    realCases: details.realCases,
  };
}

export function getQuestionDeepExplanation(
  question: Question | null | undefined,
  lesson: Lesson | null = null
): QuestionDeepExplanation | null {
  if (!question) return null;
  if (question.deepExplanation?.why) {
    return question.deepExplanation;
  }
  return computeQuestionDeepExplanation(question, lesson);
}
