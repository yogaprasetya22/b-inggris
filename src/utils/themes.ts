/** Tema konteks belajar. Tata bahasa (urutan pertemuan) sama; hanya dunia contoh & soal yang berganti. */
export const THEMES = {
  programmer: {
    label: 'Programmer',
    emoji: '💻',
    audience: 'programmer pemula Indonesia',
    world: 'dunia kerja programmer (coding, bug, tim IT)',
    scenarios: [
      'tim startup e-commerce', 'aplikasi kasir toko kopi', 'dashboard rumah sakit', 'aplikasi ojek online',
      'website sekolah', 'aplikasi bank digital', 'game mobile', 'sistem gudang', 'aplikasi resep masakan',
      'platform kursus online', 'aplikasi travel', 'toko buku online', 'aplikasi absensi kantor',
    ],
  },
  daily: {
    label: 'Sehari-hari',
    emoji: '🏠',
    audience: 'pemula Indonesia untuk percakapan sehari-hari',
    world: 'kehidupan sehari-hari (rumah, keluarga, teman, makan, belanja, hobi)',
    scenarios: [
      'pagi hari di rumah bersama keluarga', 'belanja di pasar dan supermarket', 'makan di warung dan restoran',
      'ngobrol dengan tetangga baru', 'hari libur bersama teman', 'memasak di dapur', 'ke dokter karena sakit',
      'olahraga di taman', 'merayakan ulang tahun', 'membereskan kamar kos',
    ],
  },
  travel: {
    label: 'Traveling',
    emoji: '✈️',
    audience: 'pemula Indonesia yang akan traveling ke luar negeri',
    world: 'perjalanan (bandara, hotel, transportasi, tanya jalan, wisata)',
    scenarios: [
      'check-in di bandara', 'naik kereta di Jepang', 'check-in hotel di Singapura', 'tanya jalan ke museum',
      'pesan makanan di kafe luar negeri', 'koper hilang di bandara', 'ikut tur wisata kota', 'menyewa motor di Bali',
      'belanja oleh-oleh', 'ketinggalan pesawat',
    ],
  },
  office: {
    label: 'Kerja kantor',
    emoji: '💼',
    audience: 'karyawan kantor pemula Indonesia',
    world: 'kantor umum non-IT (meeting, email, klien, laporan, atasan)',
    scenarios: [
      'meeting mingguan tim marketing', 'menulis email ke klien', 'presentasi laporan penjualan', 'hari pertama kerja',
      'minta izin cuti ke atasan', 'menerima telepon pelanggan', 'rapat dengan vendor', 'menyusun jadwal acara kantor',
      'wawancara kerja', 'menangani komplain pelanggan',
    ],
  },
  school: {
    label: 'Sekolah & kuliah',
    emoji: '🎓',
    audience: 'pelajar dan mahasiswa pemula Indonesia',
    world: 'sekolah dan kampus (kelas, tugas, ujian, teman, organisasi)',
    scenarios: [
      'hari pertama masuk kampus', 'kerja kelompok mengerjakan tugas', 'bertanya ke dosen', 'persiapan ujian',
      'kegiatan organisasi mahasiswa', 'di perpustakaan', 'presentasi di depan kelas', 'mendaftar beasiswa',
      'kantin sekolah', 'study tour',
    ],
  },
} as const;

export type ThemeId = keyof typeof THEMES;
export const DEFAULT_THEME: ThemeId = 'programmer';

export function parseTheme(value: unknown): ThemeId {
  return typeof value === 'string' && value in THEMES ? (value as ThemeId) : DEFAULT_THEME;
}
