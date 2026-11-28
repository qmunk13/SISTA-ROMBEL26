export type PredikatNilai = 'SB' | 'B' | 'C' | 'K';

export type KategoriNonDapodik =
  | 'Karakter & Etika'
  | 'Disiplin & Kemandirian'
  | 'Sosial & Kepemimpinan'
  | 'Kreativitas & Pengembangan';

export const KATEGORI_NON_DAPODIK: KategoriNonDapodik[] = [
  'Karakter & Etika',
  'Disiplin & Kemandirian',
  'Sosial & Kepemimpinan',
  'Kreativitas & Pengembangan',
];

export const KATEGORI_BOBOT_NON_DAPODIK: Record<KategoriNonDapodik, number> = {
  'Karakter & Etika': 0.15,
  'Disiplin & Kemandirian': 0.10,
  'Sosial & Kepemimpinan': 0.05,
  'Kreativitas & Pengembangan': 0.05,
};

export interface RubrikPenilaianItem {
  kode: PredikatNilai;
  skor: 4 | 3 | 2 | 1;
  label: string;
  deskripsi: string;
  badgeClass: string;
  activeClass: string;
}

export interface AspekPenilaianItem {
  no: number;
  key: string;
  label: string;
  columnName: string;
  kategori: KategoriNonDapodik;
  deskripsi: string;
}

export const PENILAIAN_NON_DAPODIK_SHEET_NAME = 'Penilaian_Non_Dapodik';

export const RUBRIK_PENILAIAN_NON_DAPODIK: RubrikPenilaianItem[] = [
  {
    kode: 'SB',
    skor: 4,
    label: 'Sangat Baik',
    deskripsi: 'Konsisten menunjukkan perilaku positif secara mandiri, menjadi teladan, dan melampaui standar yang diharapkan.',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
  },
  {
    kode: 'B',
    skor: 3,
    label: 'Baik',
    deskripsi: 'Sering menunjukkan perilaku positif sesuai standar yang diharapkan dengan sedikit arahan.',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    activeClass: 'bg-sky-600 text-white border-sky-600 shadow-sm',
  },
  {
    kode: 'C',
    skor: 2,
    label: 'Cukup',
    deskripsi: 'Mulai menunjukkan perilaku positif namun belum konsisten dan masih memerlukan bimbingan berkala.',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    activeClass: 'bg-amber-500 text-white border-amber-500 shadow-sm',
  },
  {
    kode: 'K',
    skor: 1,
    label: 'Kurang',
    deskripsi: 'Belum menunjukkan perilaku yang diharapkan sehingga membutuhkan pembinaan intensif dan pendampingan khusus.',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    activeClass: 'bg-rose-600 text-white border-rose-600 shadow-sm',
  },
];

export const ASPEK_PENILAIAN_NON_DAPODIK: AspekPenilaianItem[] = [
  {
    no: 1,
    key: 'kedisiplinan',
    label: 'Kedisiplinan',
    columnName: 'Kedisiplinan',
    kategori: 'Disiplin & Kemandirian',
    deskripsi: 'Kepatuhan hadir tepat waktu, menaati tata tertib rombel, dan menyelesaikan kewajiban sesuai aturan.',
  },
  {
    no: 2,
    key: 'tanggungJawab',
    label: 'Tanggung Jawab',
    columnName: 'Tanggung Jawab',
    kategori: 'Disiplin & Kemandirian',
    deskripsi: 'Kesungguhan menyelesaikan tugas, menjaga amanah kelompok, dan berani menanggung konsekuensi tindakan.',
  },
  {
    no: 3,
    key: 'kesantunan',
    label: 'Kesantunan',
    columnName: 'Kesantunan',
    kategori: 'Karakter & Etika',
    deskripsi: 'Tutur kata yang halus, sikap hormat kepada tutor, pengurus, orang tua, maupun sesama peserta didik.',
  },
  {
    no: 4,
    key: 'etika',
    label: 'Etika',
    columnName: 'Etika',
    kategori: 'Karakter & Etika',
    deskripsi: 'Penerapan sopan santun, adab belajar, serta menjaga norma pergaulan di lingkungan belajar.',
  },
  {
    no: 5,
    key: 'integritas',
    label: 'Integritas',
    columnName: 'Integritas',
    kategori: 'Karakter & Etika',
    deskripsi: 'Keselarasan antara ucapan dan perbuatan serta konsistensi memegang nilai kebenaran meski tanpa pengawasan.',
  },
  {
    no: 6,
    key: 'kerjaSama',
    label: 'Kerja Sama',
    columnName: 'Kerja Sama',
    kategori: 'Sosial & Kepemimpinan',
    deskripsi: 'Kemampuan berkolaborasi secara harmonis dalam tim, saling membantu, dan menghargai peran anggota lain.',
  },
  {
    no: 7,
    key: 'partisipasi',
    label: 'Partisipasi',
    columnName: 'Partisipasi',
    kategori: 'Sosial & Kepemimpinan',
    deskripsi: 'Keaktifan mengikuti pembelajaran, diskusi kelas, kegiatan komunitas, dan agenda rutin rombel.',
  },
  {
    no: 8,
    key: 'kerapian',
    label: 'Kerapian',
    columnName: 'Kerapian',
    kategori: 'Disiplin & Kemandirian',
    deskripsi: 'Keteraturan berpakaian, penampilan diri, kerapian alat tulis, buku catatan, dan tempat duduk.',
  },
  {
    no: 9,
    key: 'kebersihan',
    label: 'Kebersihan',
    columnName: 'Kebersihan',
    kategori: 'Disiplin & Kemandirian',
    deskripsi: 'Kebiasaan menjaga kebersihan diri, meja belajar, ruang kelas, serta tidak membuang sampah sembarangan.',
  },
  {
    no: 10,
    key: 'kreativitas',
    label: 'Kreativitas',
    columnName: 'Kreativitas',
    kategori: 'Kreativitas & Pengembangan',
    deskripsi: 'Kemampuan menghasilkan ide orisinal, karya menarik, maupun pendekatan baru dalam tugas belajar.',
  },
  {
    no: 11,
    key: 'inovasi',
    label: 'Inovasi',
    columnName: 'Inovasi',
    kategori: 'Kreativitas & Pengembangan',
    deskripsi: 'Keberanian mencoba cara atau solusi baru yang lebih efektif untuk memperbaiki hasil belajar atau kegiatan.',
  },
  {
    no: 12,
    key: 'pengembanganDiri',
    label: 'Pengembangan Diri',
    columnName: 'Pengembangan Diri',
    kategori: 'Kreativitas & Pengembangan',
    deskripsi: 'Kemauan belajar hal baru, mengasah minat dan bakat, serta keterbukaan terhadap masukan perbaikan.',
  },
  {
    no: 13,
    key: 'kepemimpinan',
    label: 'Kepemimpinan',
    columnName: 'Kepemimpinan',
    kategori: 'Sosial & Kepemimpinan',
    deskripsi: 'Kemampuan mengarahkan, menggerakkan, memberi teladan positif, dan mengambil keputusan dalam kelompok.',
  },
  {
    no: 14,
    key: 'kemandirian',
    label: 'Kemandirian',
    columnName: 'Kemandirian',
    kategori: 'Disiplin & Kemandirian',
    deskripsi: 'Kemampuan menyelesaikan tugas dan kebutuhan belajar tanpa bergantung terus-menerus pada orang lain.',
  },
  {
    no: 15,
    key: 'empati',
    label: 'Empati',
    columnName: 'Empati',
    kategori: 'Sosial & Kepemimpinan',
    deskripsi: 'Kepekaan memahami perasaan dan kondisi teman serta kesediaan memberi dukungan saat orang lain kesulitan.',
  },
  {
    no: 16,
    key: 'toleransi',
    label: 'Toleransi',
    columnName: 'Toleransi',
    kategori: 'Sosial & Kepemimpinan',
    deskripsi: 'Sikap menghormati perbedaan latar belakang, pendapat, budaya, maupun keyakinan di lingkungan belajar.',
  },
  {
    no: 17,
    key: 'komunikasi',
    label: 'Komunikasi',
    columnName: 'Komunikasi',
    kategori: 'Sosial & Kepemimpinan',
    deskripsi: 'Kemampuan menyampaikan gagasan secara jelas, sopan, serta menjadi pendengar yang baik dalam interaksi.',
  },
  {
    no: 18,
    key: 'ketekunan',
    label: 'Ketekunan',
    columnName: 'Ketekunan',
    kategori: 'Disiplin & Kemandirian',
    deskripsi: 'Kegigihan dan daya juang untuk tetap fokus menyelesaikan tugas meski menghadapi tantangan atau kesulitan.',
  },
  {
    no: 19,
    key: 'religiusitas',
    label: 'Religiusitas',
    columnName: 'Religiusitas',
    kategori: 'Karakter & Etika',
    deskripsi: 'Ketaatan menjalankan ibadah, berdoa sebelum/sesudah belajar, serta mengamalkan nilai spiritual sehari-hari.',
  },
  {
    no: 20,
    key: 'nasionalisme',
    label: 'Nasionalisme',
    columnName: 'Nasionalisme',
    kategori: 'Karakter & Etika',
    deskripsi: 'Rasa cinta tanah air, menghormati simbol negara, budaya bangsa, serta ikut menjaga persatuan lingkungan.',
  },
  {
    no: 21,
    key: 'kejujuran',
    label: 'Kejujuran',
    columnName: 'Kejujuran',
    kategori: 'Karakter & Etika',
    deskripsi: 'Berperilaku terbuka, tidak mencontek atau memanipulasi data, dan mengakui kesalahan secara sportif.',
  },
  {
    no: 22,
    key: 'inisiatif',
    label: 'Inisiatif',
    columnName: 'Inisiatif',
    kategori: 'Kreativitas & Pengembangan',
    deskripsi: 'Kecekatan bertindak positif dan menawarkan bantuan sebelum diminta saat melihat hal yang perlu diselesaikan.',
  },
  {
    no: 23,
    key: 'kepercayaanDiri',
    label: 'Kepercayaan Diri',
    columnName: 'Kepercayaan Diri',
    kategori: 'Kreativitas & Pengembangan',
    deskripsi: 'Keberanian tampil, mengemukakan pendapat, bertanya, dan mempresentasikan hasil karya tanpa ragu berlebihan.',
  },
  {
    no: 24,
    key: 'pengendalianDiri',
    label: 'Pengendalian Diri',
    columnName: 'Pengendalian Diri',
    kategori: 'Karakter & Etika',
    deskripsi: 'Kemampuan mengelola emosi, bersikap tenang di bawah tekanan, dan menahan diri dari perilaku impulsif.',
  },
  {
    no: 25,
    key: 'sportivitas',
    label: 'Sportivitas',
    columnName: 'Sportivitas',
    kategori: 'Karakter & Etika',
    deskripsi: 'Sikap adil, menerima kemenangan dengan rendah hati dan kekalahan dengan lapang dada dalam kompetisi.',
  },
  {
    no: 26,
    key: 'peduliLingkungan',
    label: 'Peduli Lingkungan',
    columnName: 'Peduli Lingkungan',
    kategori: 'Sosial & Kepemimpinan',
    deskripsi: 'Kesadaran merawat fasilitas bersama, menghemat energi/air, dan menjaga kelestarian lingkungan sekitar.',
  },
  {
    no: 27,
    key: 'gotongRoyong',
    label: 'Gotong Royong',
    columnName: 'Gotong Royong',
    kategori: 'Sosial & Kepemimpinan',
    deskripsi: 'Semangat kebersamaan dalam kerja bakti, piket kelas, serta kegiatan sosial kemasyarakatan.',
  },
  {
    no: 28,
    key: 'adaptabilitas',
    label: 'Adaptabilitas',
    columnName: 'Adaptabilitas',
    kategori: 'Kreativitas & Pengembangan',
    deskripsi: 'Keluwesan menyesuaikan diri dengan situasi baru, perubahan jadwal, metode belajar, maupun rekan baru.',
  },
  {
    no: 29,
    key: 'manajemenWaktu',
    label: 'Manajemen Waktu',
    columnName: 'Manajemen Waktu',
    kategori: 'Disiplin & Kemandirian',
    deskripsi: 'Kemampuan mengatur prioritas, membagi waktu belajar dan aktivitas lain, serta mengumpulkan tugas tepat waktu.',
  },
  {
    no: 30,
    key: 'literasiDigital',
    label: 'Literasi Digital',
    columnName: 'Literasi Digital',
    kategori: 'Kreativitas & Pengembangan',
    deskripsi: 'Kecakapan menggunakan perangkat dan media digital secara bijak, produktif, aman, dan beretika.',
  },
];

export const PENILAIAN_NON_DAPODIK_HEADERS: string[] = [
  'Timestamp',
  'Nama Pengisi',
  'Kelas',
  'Nama Siswa',
  'NIS/ID Siswa',
  'Kelurahan',
  'Status',
  ...ASPEK_PENILAIAN_NON_DAPODIK.map((a) => a.columnName),
  'Skor Mentah Aspek',
  'Karakter & Etika (15%)',
  'Disiplin & Kemandirian (10%)',
  'Sosial & Kepemimpinan (5%)',
  'Kreativitas & Pengembangan (5%)',
  'Nilai Aspek (100)',
  'Nilai Kehadiran',
  'Nilai Tabungan',
  'Nilai Keuangan (100)',
  'Nilai Keseluruhan',
  'Predikat Akhir',
  'Rangking',
  'Catatan Tambahan',
];

export function formatNilaiPredikatLabel(value: string): string {
  const clean = String(value || '').trim().toUpperCase();
  if (clean === 'SB' || clean === '4' || clean.includes('SANGAT BAIK')) return 'SB (4 - Sangat Baik)';
  if (clean === 'B' || clean === '3' || clean === 'BAIK') return 'B (3 - Baik)';
  if (clean === 'C' || clean === '2' || clean.includes('CUKUP')) return 'C (2 - Cukup)';
  if (clean === 'K' || clean === '1' || clean.includes('KURANG')) return 'K (1 - Kurang)';
  return String(value || '-');
}

export function extractScoreValue(value: any): number {
  const clean = String(value ?? '').trim().toUpperCase();
  if (!clean) return 0;
  if (clean === '4' || clean === 'SB' || clean.startsWith('SB ') || clean.includes('SANGAT BAIK')) return 4;
  if (clean === '3' || clean === 'B' || clean.startsWith('B ') || clean === 'BAIK') return 3;
  if (clean === '2' || clean === 'C' || clean.startsWith('C ') || clean.includes('CUKUP')) return 2;
  if (clean === '1' || clean === 'K' || clean.startsWith('K ') || clean.includes('KURANG')) return 1;
  const num = Number(clean);
  if (Number.isFinite(num) && num >= 1 && num <= 4) return num;
  return 0;
}

export function getPredikatFromAverage(avg: number): { kode: PredikatNilai; label: string; badgeClass: string } {
  if (avg >= 3.5) {
    return { kode: 'SB', label: 'Sangat Baik', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  if (avg >= 2.5) {
    return { kode: 'B', label: 'Baik', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200' };
  }
  if (avg >= 1.5) {
    return { kode: 'C', label: 'Cukup', badgeClass: 'bg-amber-50 text-amber-700 border-amber-200' };
  }
  return { kode: 'K', label: 'Kurang', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' };
}
