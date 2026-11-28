import {
  Home, Database, GraduationCap, Sparkles, Laptop, BookOpen, FileCheck,
  Users, Eye, Award, Package, Library, CreditCard, CheckSquare,
  Stethoscope, ShoppingBag, UtensilsCrossed, CalendarDays, MessageSquare,
  Vote, UserCheck, BookMarked, Gamepad2, Wrench, Bell, Mail, Swords,
  Flame, Gift, AlertCircle, Coins, Globe, DatabaseBackup, Settings, FileText, ClipboardCheck
} from 'lucide-react';

export interface SiberikaSubMenu {
  id: string;
  label: string;
  description?: string;
  badge?: string;
}

export interface SiberikaMenuItem {
  no: number;
  id: string;
  label: string;
  category: string;
  iconName: string;
  icon: any;
  color: string;
  badge?: string;
  description: string;
  subMenus: SiberikaSubMenu[];
}

export const SIBERIKA_CATEGORIES = [
  '1. MENU UTAMA & DATA MASTER',
  '2. AKADEMIK, E-LEARNING & UJIAN',
  '3. KESISWAAN, MUTU & SUPERVISI',
  '4. SARPRAS, PERPUS & KEUANGAN',
  '5. KESEHATAN, KANTIN & TATA KELOLA',
  '6. GAME, ALAT & TURNAMEN EDUKATIF',
  '7. LAYANAN PUBLIK, DOKUMEN & PENGATURAN'
] as const;

export const SIBERIKA_ALL_35_MENUS: SiberikaMenuItem[] = [
  // =========================================================================
  // 1. MENU UTAMA & DATA MASTER
  // =========================================================================
  {
    no: 1,
    id: 'dashboard',
    label: '1. Menu Utama',
    category: '1. MENU UTAMA & DATA MASTER',
    iconName: 'Home',
    icon: Home,
    color: 'text-blue-500',
    description: 'Dashboard, Profil Sekolah, Visi Misi Sekolah, dan Struktur Organisasi (3D Bagan)',
    subMenus: [
      { id: 'ringkasan', label: 'Dashboard' },
      { id: 'profil-sekolah', label: 'Profil Sekolah' },
      { id: 'visi-misi', label: 'Visi Misi Sekolah' },
      { id: 'struktur-organisasi', label: 'Struktur Organisasi (3D Bagan)' }
    ]
  },
  {
    no: 2,
    id: 'master-data',
    label: '2. Data Master',
    category: '1. MENU UTAMA & DATA MASTER',
    iconName: 'Database',
    icon: Database,
    color: 'text-indigo-500',
    description: 'Data Guru, Data Kelas, Data Siswa, dan Mata Pelajaran',
    subMenus: [
      { id: 'dashboard', label: 'Dashboard Master' },
      { id: 'guru', label: 'Data Guru' },
      { id: 'kelas', label: 'Data Kelas' },
      { id: 'siswa', label: 'Data Siswa' },
      { id: 'mapel', label: 'Mata Pelajaran' },
      { id: 'jenjang', label: 'Jenjang Pendidikan (Paket A/B/C)' },
      { id: 'tahun-ajaran', label: 'Tahun Pelajaran' },
      { id: 'semester', label: 'Semester' },
      { id: 'hari-libur', label: 'Hari Libur & Kalender' },
      { id: 'orangtua', label: 'Data Orang Tua / Wali' },
      { id: 'berkas-siswa', label: 'Berkas Digital Siswa' },
      { id: 'yatim-piatu', label: 'Data Yatim / Piatu' },
      { id: 'dapodik-2027', label: 'Validasi Dapodik' },
      { id: 'audit-sheet', label: 'Inspektor Sheet' }
    ]
  },

  // =========================================================================
  // 2. AKADEMIK, E-LEARNING & UJIAN
  // =========================================================================
  {
    no: 3,
    id: 'akademik',
    label: '3. Akademik',
    category: '2. AKADEMIK, E-LEARNING & UJIAN',
    iconName: 'GraduationCap',
    icon: GraduationCap,
    color: 'text-emerald-500',
    description: 'Dashboard Akademik, Jadwal Kelas, Absensi Siswa, Absensi Guru, Input Nilai & Rapor Akhir',
    subMenus: [
      { id: 'dashboard', label: 'Dashboard Akademik' },
      { id: 'jadwal', label: 'Jadwal Kelas' },
      { id: 'siswa-kelas', label: 'Siswa Per Kelas' },
      { id: 'agenda', label: 'Agenda Mengajar Guru' },
      { id: 'absensi-siswa', label: 'Absensi Siswa' },
      { id: 'input-absensi-kelas', label: 'Input Absensi Kelas' },
      { id: 'persentase-absensi', label: 'Persentase Kehadiran' },
      { id: 'qr-scanner', label: 'QR Scanner Presensi' },
      { id: 'perizinan-siswa', label: 'Perizinan & Surat Sakit' },
      { id: 'absensi-guru', label: 'Absensi Guru' },
      { id: 'kurikulum', label: 'Kurikulum & CP/ATP' },
      { id: 'input-nilai', label: 'Input Nilai Formatif & Sumatif' },
      { id: 'rapor', label: 'Rapor Akhir' },
      { id: 'peringkat', label: 'Peringkat & Leger Nilai' },
      { id: 'kenaikan', label: 'Kenaikan Kelas' }
    ]
  },
  {
    no: 4,
    id: 'ekskul-kokurikuler',
    label: '4. Ekskul & Kokurikuler',
    category: '2. AKADEMIK, E-LEARNING & UJIAN',
    iconName: 'Sparkles',
    icon: Sparkles,
    color: 'text-purple-500',
    description: 'Daftar Ekskul, Anggota & Pembina, Jadwal Kegiatan, Kokurikuler P5, Penilaian & Prestasi Siswa',
    subMenus: [
      { id: 'daftar-ekskul', label: 'Daftar Ekskul' },
      { id: 'anggota', label: 'Anggota & Pembina' },
      { id: 'jadwal-kegiatan', label: 'Jadwal Kegiatan' },
      { id: 'prestasi', label: 'Prestasi Siswa' },
      { id: 'penilaian-rapor', label: 'Penilaian Rapor Ekskul' },
      { id: 'kokurikuler-p5', label: 'Proyek Kokurikuler / P5' }
    ]
  },
  {
    no: 5,
    id: 'guru-pintar',
    label: '5. Guru Pintar',
    category: '2. AKADEMIK, E-LEARNING & UJIAN',
    iconName: 'Laptop',
    icon: Laptop,
    color: 'text-sky-500',
    description: 'Jurnal Mengajar, Kartu Guru, Arsip, Guru Wali, dan Wali Kelas',
    subMenus: [
      { id: 'jurnal', label: 'Jurnal Mengajar' },
      { id: 'kartu-guru', label: 'Kartu Guru' },
      { id: 'arsip', label: 'Arsip' },
      { id: 'guru-wali', label: 'Guru Wali' },
      { id: 'wali-kelas', label: 'Wali Kelas' }
    ]
  },
  {
    no: 6,
    id: 'elearning',
    label: '6. E-Learning',
    category: '2. AKADEMIK, E-LEARNING & UJIAN',
    iconName: 'BookOpen',
    icon: BookOpen,
    color: 'text-blue-600',
    description: 'Dashboard Pembelajaran, Materi Pembelajaran, Penugasan, Bank Soal, Kuis Interaktif, dan Ice Breaking',
    subMenus: [
      { id: 'dashboard', label: 'Dashboard Pembelajaran' },
      { id: 'materi-silabus', label: 'Materi Pembelajaran' },
      { id: 'penugasan', label: 'Penugasan' },
      { id: 'bank-soal', label: 'Bank Soal' },
      { id: 'kuis-interaktif', label: 'Kuis Interaktif' },
      { id: 'ice-breaking', label: 'Ice Breaking' }
    ]
  },
  {
    no: 7,
    id: 'ujian-cbt',
    label: '7. Manajemen Ujian',
    category: '2. AKADEMIK, E-LEARNING & UJIAN',
    iconName: 'FileCheck',
    icon: FileCheck,
    color: 'text-blue-700',
    description: 'Dashboard Ujian, Generator Soal Semester, Bank Soal, Daftar Ujian CBT, Monitoring Peserta, Hasil & Dokumen Ujian',
    subMenus: [
      { id: 'dashboard', label: 'Dashboard Ujian' },
      { id: 'buat-paket-soal', label: 'Generator Soal Semester' },
      { id: 'bank-soal', label: 'Bank Soal Ujian' },
      { id: 'daftar-ujian', label: 'Daftar & Jadwal Ujian' },
      { id: 'token-ujian', label: 'Token & Keamanan' },
      { id: 'proktor', label: 'Monitoring Peserta' },
      { id: 'hasil-ujian', label: 'Hasil & Nilai Ujian' },
      { id: 'kartu-ujian', label: 'Kartu Ujian' },
      { id: 'berita-acara', label: 'Berita Acara Ujian' },
      { id: 'daftar-hadir', label: 'Daftar Hadir Ujian' },
      { id: 'lembar-jawaban', label: 'Lembar Jawaban' },
      { id: 'rapor-pendidikan', label: 'Rapor Pendidikan' }
    ]
  },

  // =========================================================================
  // 3. KESISWAAN, MUTU & SUPERVISI
  // =========================================================================
  {
    no: 8,
    id: 'kesiswaan',
    label: '8. Kesiswaan',
    category: '3. KESISWAAN, MUTU & SUPERVISI',
    iconName: 'Users',
    icon: Users,
    color: 'text-amber-500',
    description: 'MPLS, Pendaftaran Siswa, Perizinan, BK, Tata Tertib, Pelanggaran, Prestasi, Kartu Pelajar, dan Kenaikan Kelas',
    subMenus: [
      { id: 'jadwal-mpls', label: 'MPLS: Jadwal MPLS' },
      { id: 'materi-mpls', label: 'MPLS: Materi MPLS' },
      { id: 'kehadiran-mpls', label: 'MPLS: Kehadiran MPLS' },
      { id: 'evaluasi-mpls', label: 'MPLS: Evaluasi MPLS' },
      { id: 'pendaftaran', label: 'Pendaftaran Siswa' },
      { id: 'perizinan', label: 'Perizinan Siswa' },
      { id: 'bk', label: 'Bimbingan Konseling' },
      { id: 'tata-tertib', label: 'Tata Tertib Sekolah' },
      { id: 'catatan-pelanggaran', label: 'Catatan Pelanggaran' },
      { id: 'dasbor-pelanggaran', label: 'Dasbor Pelanggaran' },
      { id: 'poin-prestasi', label: 'Poin Prestasi Siswa' },
      { id: 'kartu-pelajar', label: 'Kartu Pelajar' },
      { id: 'pengumuman-keluarga', label: 'Pengumuman Keluarga' },
      { id: 'laporan-kemajuan', label: 'Laporan Kemajuan' },
      { id: 'catatan-khusus', label: 'Catatan Khusus Siswa' },
      { id: 'kenaikan-kelas', label: 'Kenaikan Kelas' }
    ]
  },
  {
    no: 9,
    id: 'monitoring-supervisi',
    label: '9. Monitoring & Supervisi',
    category: '3. KESISWAAN, MUTU & SUPERVISI',
    iconName: 'Eye',
    icon: Eye,
    color: 'text-blue-600',
    description: 'Jadwal Supervisi, Instrumen Supervisi, Hasil Penilaian, dan Rekomendasi & Tindak Lanjut',
    subMenus: [
      { id: 'jadwal-supervisi', label: 'Jadwal Supervisi' },
      { id: 'instrumen-supervisi', label: 'Instrumen Supervisi' },
      { id: 'hasil-penilaian', label: 'Hasil Penilaian' },
      { id: 'rekomendasi', label: 'Rekomendasi & Tindak Lanjut' }
    ]
  },
  {
    no: 10,
    id: 'penjaminan-mutu',
    label: '10. Penjaminan Mutu Internal (PMI)',
    category: '3. KESISWAAN, MUTU & SUPERVISI',
    iconName: 'Award',
    icon: Award,
    color: 'text-violet-600',
    description: 'Rapor Mutu, Evaluasi Diri Sekolah, Audit Internal, dan Rencana Peningkatan Mutu',
    subMenus: [
      { id: 'rapor-mutu', label: 'Rapor Mutu' },
      { id: 'eds', label: 'Evaluasi Diri Sekolah' },
      { id: 'audit-internal', label: 'Audit Internal' },
      { id: 'rencana-mutu', label: 'Rencana Peningkatan Mutu' }
    ]
  },

  // =========================================================================
  // 4. SARPRAS, PERPUS & KEUANGAN
  // =========================================================================
  {
    no: 11,
    id: 'sarpras',
    label: '11. Sarana Prasarana',
    category: '4. SARPRAS, PERPUS & KEUANGAN',
    iconName: 'Package',
    icon: Package,
    color: 'text-orange-500',
    description: 'Data Sarpras, Inventaris Barang, KIB, Peminjaman, Pemeriksaan Fasilitas, Usulan, Pemeliharaan & Pengadaan',
    subMenus: [
      { id: 'dashboard', label: 'Dashboard Sarpras' },
      { id: 'data-sarpras', label: 'Data Sarana Prasarana' },
      { id: 'denah-ruangan', label: 'Denah & Ruangan Aset' },
      { id: 'inventaris', label: 'Inventaris Barang' },
      { id: 'kib', label: 'Kartu Inventaris Barang (KIB)' },
      { id: 'peminjaman', label: 'Peminjaman' },
      { id: 'pemeriksaan', label: 'Pemeriksaan Fasilitas' },
      { id: 'usulan', label: 'Usulan Kebutuhan' },
      { id: 'pemeliharaan', label: 'Pemeliharaan & Perawatan' },
      { id: 'pengadaan', label: 'Pengadaan Barang' }
    ]
  },
  {
    no: 12,
    id: 'perpustakaan',
    label: '12. Perpustakaan',
    category: '4. SARPRAS, PERPUS & KEUANGAN',
    iconName: 'Library',
    icon: Library,
    color: 'text-teal-500',
    description: 'Dashboard, Struktur Organisasi, Manajemen Buku, Anggota, Peminjaman, Cetak Perlengkapan, DDC, Buku Digital',
    subMenus: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'struktur', label: 'Struktur Organisasi' },
      { id: 'buku', label: 'Manajemen Buku' },
      { id: 'anggota', label: 'Anggota' },
      { id: 'peminjaman', label: 'Peminjaman' },
      { id: 'cetak', label: 'Cetak Perlengkapan' },
      { id: 'ddc', label: 'Kode DDC' },
      { id: 'permintaan', label: 'Permintaan Peminjaman' },
      { id: 'pengunjung', label: 'Buku Pengunjung' },
      { id: 'digital', label: 'Buku Digital' },
      { id: 'denda', label: 'Denda Keterlambatan' }
    ]
  },
  {
    no: 13,
    id: 'keuangan',
    label: '13. Keuangan',
    category: '4. SARPRAS, PERPUS & KEUANGAN',
    iconName: 'CreditCard',
    icon: CreditCard,
    color: 'text-emerald-600',
    description: 'Ringkasan & Kasir, Tarif & Pos Biaya, Riwayat Kwitansi Sah, Tabungan, Tagihan, Pembayaran, Honorarium, Neraca, Buku Kas Umum, dan Berkas Keuangan',
    subMenus: [
      { id: 'dashboard', label: '↳ Ringkasan & Kasir' },
      { id: 'biaya', label: '↳ Tarif & Pos Biaya' },
      { id: 'invoices', label: '↳ Riwayat Kwitansi Sah' },
      { id: 'tabungan', label: 'Tabungan' },
      { id: 'tagihan', label: 'Tagihan' },
      { id: 'pembayaran', label: 'Pembayaran' },
      { id: 'honorarium', label: 'Honorarium Guru' },
      { id: 'neraca', label: 'Neraca Keuangan' },
      { id: 'kas', label: 'Buku Kas Umum' },
      { id: 'berkas', label: 'Berkas Keuangan' }
    ]
  },

  // =========================================================================
  // 5. KESEHATAN, KANTIN & TATA KELOLA
  // =========================================================================
  {
    no: 14,
    id: 'akreditasi',
    label: '14. Akreditasi Sekolah',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'CheckSquare',
    icon: CheckSquare,
    color: 'text-indigo-600',
    description: 'Instrumen Akreditasi, Upload Bukti, Penilaian Akreditasi, dan Status Akreditasi',
    subMenus: [
      { id: 'instrumen', label: 'Instrumen Akreditasi' },
      { id: 'upload', label: 'Upload Bukti' },
      { id: 'penilaian', label: 'Penilaian Akreditasi' },
      { id: 'status', label: 'Status Akreditasi' }
    ]
  },
  {
    no: 15,
    id: 'uks',
    label: '15. Usaha Kesehatan Sekolah (UKS)',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'Stethoscope',
    icon: Stethoscope,
    color: 'text-rose-500',
    description: 'Rekam Medis Siswa, Stok Obat P3K, Pemeriksaan Fasilitas UKS, dan Rujukan Puskesmas',
    subMenus: [
      { id: 'rekam-medis', label: 'Rekam Medis Siswa' },
      { id: 'stok-obat', label: 'Stok Obat P3K' },
      { id: 'pemeriksaan-fasilitas', label: 'Pemeriksaan Fasilitas UKS' },
      { id: 'rujukan-puskesmas', label: 'Rujukan Puskesmas' }
    ]
  },
  {
    no: 16,
    id: 'koperasi',
    label: '16. Koperasi Sekolah',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'ShoppingBag',
    icon: ShoppingBag,
    color: 'text-amber-600',
    description: 'Katalog Produk & Atribut, Penjualan Kasir, Simpan Pinjam Guru, dan Laporan SHU',
    subMenus: [
      { id: 'katalog-produk', label: 'Katalog Produk & Atribut' },
      { id: 'penjualan-kasir', label: 'Penjualan Kasir' },
      { id: 'simpan-pinjam', label: 'Simpan Pinjam Guru' },
      { id: 'laporan-shu', label: 'Laporan SHU' }
    ]
  },
  {
    no: 17,
    id: 'kantin',
    label: '17. Kantin Sekolah',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'UtensilsCrossed',
    icon: UtensilsCrossed,
    color: 'text-orange-600',
    description: 'Menu & Stok, Penjualan, dan Laporan Keuangan Kantin Sekolah',
    subMenus: [
      { id: 'menu-stok', label: 'Menu & Stok' },
      { id: 'penjualan', label: 'Penjualan' },
      { id: 'laporan', label: 'Laporan Keuangan' }
    ]
  },
  {
    no: 18,
    id: 'jadwal-piket',
    label: '18. Jadwal Piket',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'CalendarDays',
    icon: CalendarDays,
    color: 'text-blue-500',
    description: 'Piket Guru, Piket Siswa, dan Buku Tamu Piket',
    subMenus: [
      { id: 'piket-guru', label: 'Piket Guru' },
      { id: 'piket-siswa', label: 'Piket Siswa' },
      { id: 'buku-piket-gerbang', label: 'Buku Tamu Piket' }
    ]
  },
  {
    no: 19,
    id: 'manajemen-rapat',
    label: '19. Manajemen Rapat',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'MessageSquare',
    icon: MessageSquare,
    color: 'text-violet-500',
    description: 'Jadwal Rapat, Notulen Rapat, Presensi Rapat, dan Follow Up Keputusan',
    subMenus: [
      { id: 'jadwal', label: 'Jadwal Rapat' },
      { id: 'notulen', label: 'Notulen Rapat' },
      { id: 'presensi', label: 'Presensi Rapat' },
      { id: 'follow-up', label: 'Follow Up Keputusan' }
    ]
  },
  {
    no: 20,
    id: 'organisasi-siswa',
    label: '20. Organisasi Siswa',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'Users',
    icon: Users,
    color: 'text-indigo-500',
    description: 'Struktur OSIS, Program Kerja, Anggaran Kegiatan, dan Laporan Pertanggungjawaban (LPJ)',
    subMenus: [
      { id: 'struktur-osis', label: 'Struktur OSIS' },
      { id: 'proker', label: 'Program Kerja' },
      { id: 'anggaran', label: 'Anggaran Kegiatan' },
      { id: 'lpj', label: 'Laporan Pertanggungjawaban (LPJ)' }
    ]
  },
  {
    no: 21,
    id: 'pemilihan-umum',
    label: '21. Pemilihan Umum (E-Voting OSIS)',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'Vote',
    icon: Vote,
    color: 'text-rose-600',
    description: 'Kandidat, Voting Elektronik, dan Hasil Suara Real-Time',
    subMenus: [
      { id: 'kandidat', label: 'Kandidat' },
      { id: 'voting', label: 'Voting' },
      { id: 'hasil-suara', label: 'Hasil Suara' }
    ]
  },
  {
    no: 22,
    id: 'komite-sekolah',
    label: '22. Komite Sekolah',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'UserCheck',
    icon: UserCheck,
    color: 'text-teal-600',
    description: 'Pengurus Komite, Aspirasi Orang Tua, Program Kemitraan, dan Laporan Komite',
    subMenus: [
      { id: 'pengurus', label: 'Pengurus Komite' },
      { id: 'aspirasi', label: 'Aspirasi Orang Tua' },
      { id: 'kemitraan', label: 'Program Kemitraan' },
      { id: 'laporan', label: 'Laporan Komite' }
    ]
  },
  {
    no: 23,
    id: 'buku-administrasi',
    label: '23. Buku Administrasi',
    category: '5. KESEHATAN, KANTIN & TATA KELOLA',
    iconName: 'BookMarked',
    icon: BookMarked,
    color: 'text-sky-600',
    description: 'Buku Induk Siswa, Buku Klaper, Buku Mutasi Siswa, dan Buku Agenda Surat',
    subMenus: [
      { id: 'buku-induk-siswa', label: '1. Buku Induk Siswa' },
      { id: 'buku-klapper', label: '2. Buku Klaper Siswa' },
      { id: 'buku-induk-guru', label: '3. Buku Induk Guru & GTK' },
      { id: 'buku-mutasi-siswa', label: '4. Buku Mutasi Siswa' },
      { id: 'buku-kelulusan-siswa', label: '5. Buku Kelulusan & Ijazah' },
      { id: 'buku-prestasi-siswa', label: '6. Buku Catatan Prestasi' },
      { id: 'buku-leger-nilai', label: '7. Buku Leger Nilai' },
      { id: 'buku-catatan-bk', label: '8. Buku Kasus & BK' },
      { id: 'buku-daftar-hadir', label: '9. Buku Daftar Hadir KBM' },
      { id: 'buku-piket-guru', label: '10. Buku Jurnal Piket Guru' },
      { id: 'buku-supervisi-kelas', label: '11. Buku Supervisi Kelas' },
      { id: 'buku-mutasi-guru', label: '12. Buku Mutasi Guru & Staf' },
      { id: 'buku-aset-bmn', label: '13. Buku Inventaris Aset' },
      { id: 'buku-inventaris-kelas', label: '14. Buku Inventaris Kelas' },
      { id: 'buku-agenda-surat', label: '15. Buku Agenda Surat' },
      { id: 'buku-notulen-rapat', label: '16. Buku Notulen Rapat' },
      { id: 'buku-tamu-dinas', label: '17. Buku Tamu Kedinasan' },
      { id: 'buku-kunjungan-siswa', label: '18. Buku Kunjungan Perpus/UKS' },
      { id: 'buku-alumni', label: '19. Buku Induk Alumni' },
      { id: 'arsip-ijazah', label: '20. Arsip Salinan Ijazah' },
      { id: 'arsip-rapor', label: '21. Arsip Rapor Tahunan' }
    ]
  },

  // =========================================================================
  // 6. GAME, ALAT & TURNAMEN EDUKATIF
  // =========================================================================
  {
    no: 24,
    id: 'game-edukatif',
    label: '24. Game Edukatif (20 Arena Pembelajaran)',
    category: '6. GAME, ALAT & TURNAMEN EDUKATIF',
    iconName: 'Gamepad2',
    icon: Gamepad2,
    color: 'text-emerald-500',
    description: '20 Arena Pembelajaran Edukatif Interaktif Lintas Mata Pelajaran',
    subMenus: [
      { id: 'math-speed', label: 'Matematika Cepat (Speed Math)' },
      { id: 'science-puzzle', label: 'Teka-Teki Sains & Alam' },
      { id: 'kuis-sejarah', label: 'Kuis Sejarah' },
      { id: 'spelling-inggris', label: 'Spelling Inggris' },
      { id: 'grammar-master', label: 'Grammar Master' },
      { id: 'geografi-bendera', label: 'Geografi & Bendera' },
      { id: 'rantai-kata', label: 'Rantai Kata' },
      { id: 'tebak-kata', label: 'Tebak Kata' },
      { id: 'kuis-umum', label: 'Kuis Umum' },
      { id: 'kuis-millionaire', label: 'Kuis Millionaire' },
      { id: 'ular-tangga', label: 'Ular Tangga Edukatif' },
      { id: 'petualangan-pengetahuan', label: 'Petualangan Pengetahuan' },
      { id: 'taman-memori', label: 'Taman Memori Edukatif' },
      { id: 'susun-balok', label: 'Susun Balok Pintar' },
      { id: 'simulasi-gerhana', label: 'Simulasi Gerhana' },
      { id: 'petualangan-sejarah', label: 'Petualangan Sejarah' },
      { id: 'pilih-pasangan', label: 'Pilih Pasangan' },
      { id: 'flashcard', label: 'Flashcard Interaktif' },
      { id: 'teka-teki', label: 'Teka-Teki Kata' },
      { id: 'true-false', label: 'Kuis Benar / Salah' },
      { id: 'sentence-builder', label: 'Menyusun Kalimat Efektif' },
      { id: 'agama-quiz', label: 'Kuis Agama & Moral' },
      { id: 'quran-quiz', label: 'Kuis Al-Qur\'an & Tajwid' }
    ]
  },
  {
    no: 25,
    id: 'alat-pembelajaran',
    label: '25. Alat Pembelajaran',
    category: '6. GAME, ALAT & TURNAMEN EDUKATIF',
    iconName: 'Wrench',
    icon: Wrench,
    color: 'text-blue-500',
    description: 'Pomodoro Timer, Alat Peraga 3D, Kalkulator, Konversi, Papan Tulis, Stopwatch, Polling, Mind Mapping, Peta',
    subMenus: [
      { id: 'pomodoro', label: 'Pomodoro Timer' },
      { id: 'alat-3d', label: 'Alat Peraga 3D' },
      { id: 'kalkulator', label: 'Kalkulator' },
      { id: 'konversi', label: 'Konversi' },
      { id: 'papan-tulis', label: 'Papan Tulis' },
      { id: 'timer-stopwatch', label: 'Timer & Stopwatch' },
      { id: 'polling', label: 'Polling System' },
      { id: 'mind-mapping', label: 'Mind Mapping' },
      { id: 'peta-interaktif', label: 'Peta Interaktif' },
      { id: 'spin-wheel', label: 'Spin Wheel (Roda Putar)' },
      { id: 'duck-race', label: 'Duck Race (Balapan Bebek)' },
      { id: 'flashcard', label: 'Flashcard Pintar' }
    ]
  },
  {
    no: 26,
    id: 'sistem-antrian',
    label: '26. Sistem Antrian',
    category: '6. GAME, ALAT & TURNAMEN EDUKATIF',
    iconName: 'Bell',
    icon: Bell,
    color: 'text-amber-500',
    description: 'Dashboard Antrian, Ambil Nomor, Jenis Layanan, Manajemen Loket, Panel Petugas, Display & Pengaturan Suara',
    subMenus: [
      { id: 'dashboard', label: 'Dashboard Antrian' },
      { id: 'ambil-nomor', label: 'Ambil Nomor Antrian' },
      { id: 'jenis-layanan', label: 'Jenis Layanan' },
      { id: 'manajemen-loket', label: 'Manajemen Loket' },
      { id: 'panel-petugas', label: 'Panel Petugas' },
      { id: 'display', label: 'Display Antrian' },
      { id: 'pengaturan-suara', label: 'Pengaturan Suara' }
    ]
  },
  {
    no: 27,
    id: 'surat-menyurat',
    label: '27. Surat Menyurat',
    category: '6. GAME, ALAT & TURNAMEN EDUKATIF',
    iconName: 'Mail',
    icon: Mail,
    color: 'text-indigo-500',
    description: 'Surat Masuk, Surat Keluar, Pengajuan Surat Online, Arsip Digital & Master Template Surat',
    subMenus: [
      { id: 'masuk-keluar', label: 'Surat Masuk & Disposisi' },
      { id: 'surat-keluar', label: 'Surat Keluar Resmi' },
      { id: 'pengajuan', label: 'Pengajuan Surat Online' },
      { id: 'arsip-digital', label: 'Arsip Digital Sekolah' },
      { id: 'template-surat', label: 'Master Template Surat' }
    ]
  },
  {
    no: 28,
    id: 'turnamen-edukatif',
    label: '28. Turnamen Edukatif',
    category: '6. GAME, ALAT & TURNAMEN EDUKATIF',
    iconName: 'Swords',
    icon: Swords,
    color: 'text-red-500',
    description: 'Jadwal Turnamen, Bagan Pertandingan, Papan Skor Live, dan Juara & Piagam',
    subMenus: [
      { id: 'jadwal', label: 'Jadwal Turnamen' },
      { id: 'bagan', label: 'Bagan Pertandingan' },
      { id: 'skor', label: 'Papan Skor Live' },
      { id: 'juara', label: 'Juara & Piagam' }
    ]
  },
  {
    no: 29,
    id: 'kahoot-clone',
    label: '29. Kahoot! Live',
    category: '6. GAME, ALAT & TURNAMEN EDUKATIF',
    iconName: 'Flame',
    icon: Flame,
    color: 'text-rose-500',
    description: 'Arena Kuis Live, Daftar Room, dan Bank Pertanyaan Interaktif',
    subMenus: [
      { id: 'arena', label: 'Arena Kuis Live' },
      { id: 'room', label: 'Daftar Room' },
      { id: 'bank-pertanyaan', label: 'Bank Pertanyaan' }
    ]
  },

  // =========================================================================
  // 7. LAYANAN PUBLIK, DOKUMEN & PENGATURAN
  // =========================================================================
  {
    no: 30,
    id: 'penyaluran-program',
    label: '30. Penyaluran Program',
    category: '7. LAYANAN PUBLIK, DOKUMEN & PENGATURAN',
    iconName: 'Gift',
    icon: Gift,
    color: 'text-teal-600',
    description: 'Data Penerima Manfaat, Penyaluran Beasiswa & PIP, Santunan Anak Yatim, dan Laporan Penyaluran',
    subMenus: [
      { id: 'penerima', label: 'Data Penerima Manfaat' },
      { id: 'beasiswa-pip', label: 'Penyaluran Beasiswa & PIP' },
      { id: 'santunan-yatim', label: 'Santunan Anak Yatim' },
      { id: 'laporan', label: 'Laporan Penyaluran' }
    ]
  },
  {
    no: 31,
    id: 'pengaduan',
    label: '31. Pengaduan',
    category: '7. LAYANAN PUBLIK, DOKUMEN & PENGATURAN',
    iconName: 'AlertCircle',
    icon: AlertCircle,
    color: 'text-amber-600',
    description: 'Pesan Masuk, Status Tindak Lanjut, dan Arsip Pengaduan Masyarakat',
    subMenus: [
      { id: 'pesan-masuk', label: 'Pesan Masuk' },
      { id: 'tindak-lanjut', label: 'Status Tindak Lanjut' },
      { id: 'arsip', label: 'Arsip Pengaduan' }
    ]
  },
  {
    no: 32,
    id: 'donasi-wakaf',
    label: '32. Donasi & Wakaf',
    category: '7. LAYANAN PUBLIK, DOKUMEN & PENGATURAN',
    iconName: 'Coins',
    icon: Coins,
    color: 'text-emerald-600',
    description: 'Program Wakaf Sarana, Kotak Infaq Digital, Rekap Donatur, dan Laporan Penyaluran Dana',
    subMenus: [
      { id: 'wakaf-sarana', label: 'Program Wakaf Sarana' },
      { id: 'infaq-digital', label: 'Kotak Infaq Digital' },
      { id: 'rekap-donatur', label: 'Rekap Donatur' },
      { id: 'laporan', label: 'Laporan Penyaluran Dana' }
    ]
  },
  {
    no: 33,
    id: 'website-sekolah',
    label: '33. Website Sekolah',
    category: '7. LAYANAN PUBLIK, DOKUMEN & PENGATURAN',
    iconName: 'Globe',
    icon: Globe,
    color: 'text-sky-600',
    description: 'Pengumuman, Berita, Banner, Berkas & Dokumen, Galeri Foto Sekolah, dan Bel Sekolah',
    subMenus: [
      { id: 'pengumuman', label: 'Pengumuman' },
      { id: 'berita', label: 'Berita' },
      { id: 'banner', label: 'Banner' },
      { id: 'berkas', label: 'Berkas & Dokumen' },
      { id: 'galeri', label: 'Galeri Foto Sekolah' },
      { id: 'bel-sekolah', label: 'Bel Sekolah' },
      { id: 'whatsapp', label: 'WhatsApp Gateway' },
      { id: 'suara-komunitas', label: 'Suara Komunitas & Testimoni' }
    ]
  },
  {
    no: 34,
    id: 'backup-hapus-data',
    label: '34. Backup & Hapus Data',
    category: '7. LAYANAN PUBLIK, DOKUMEN & PENGATURAN',
    iconName: 'DatabaseBackup',
    icon: DatabaseBackup,
    color: 'text-slate-600',
    description: 'Arsip Data, Ekspor Spreadsheet, Pemulihan Cadangan, dan Pembersihan Log',
    subMenus: [
      { id: 'arsip', label: 'Arsip Data' },
      { id: 'ekspor-spreadsheet', label: 'Ekspor Spreadsheet' },
      { id: 'pemulihan', label: 'Pemulihan Cadangan' },
      { id: 'pembersihan-log', label: 'Pembersihan Log' }
    ]
  },
  {
    no: 35,
    id: 'pengaturan',
    label: '35. Pengaturan',
    category: '7. LAYANAN PUBLIK, DOKUMEN & PENGATURAN',
    iconName: 'Settings',
    icon: Settings,
    color: 'text-slate-600',
    description: 'Profil Sekolah & NPSN, Tahun Pelajaran & Semester, Hak Akses & Role, Integrasi Google Spreadsheet & GAS, Preferensi Tampilan',
    subMenus: [
      { id: 'profil-npsn', label: 'Profil Sekolah & NPSN' },
      { id: 'tahun-semester', label: 'Tahun Pelajaran & Semester' },
      { id: 'hak-akses', label: 'Hak Akses & Role' },
      { id: 'integrasi-gas', label: 'Integrasi Google Spreadsheet & GAS' },
      { id: 'database-master', label: 'Master Database Spreadsheet' },
      { id: 'cms-publik', label: 'CMS Portal Publik' },
      { id: 'kelola-berita', label: 'Kelola Berita & Pengumuman' },
      { id: 'media-unduhan', label: 'Media Galeri & Unduhan' },
      { id: 'jadwal-kegiatan', label: 'Jadwal & Kalender Kerja' },
      { id: 'konfigurasi-form', label: 'Konfigurasi Form SPMB' },
      { id: 'preferensi', label: 'Preferensi Tampilan' }
    ]
  },
  {
    no: 36,
    id: 'spmb',
    label: '36. SPMB / PPDB',
    category: '3. KESISWAAN, MUTU & SUPERVISI',
    iconName: 'Users',
    icon: Users,
    color: 'text-amber-500',
    description: 'Penerimaan Siswa Baru (SPMB), Verifikasi Berkas, Seleksi, Pengumuman Kelulusan, Daftar Ulang & Cetak Kartu',
    subMenus: [
      { id: 'dashboard', label: 'Dashboard SPMB' },
      { id: 'pendaftar', label: 'Data Pendaftar' },
      { id: 'verifikasi', label: 'Verifikasi Berkas' },
      { id: 'seleksi', label: 'Penilaian & Seleksi' },
      { id: 'pengumuman', label: 'Pengumuman Kelulusan' },
      { id: 'daftar-ulang', label: 'Daftar Ulang & No. PDKT' },
      { id: 'kartu', label: 'Cetak Kartu Peserta' }
    ]
  },
  {
    no: 37,
    id: 'laporan-siswa',
    label: '37. Laporan Siswa',
    category: '3. KESISWAAN, MUTU & SUPERVISI',
    iconName: 'FileText',
    icon: FileText,
    color: 'text-sky-500',
    badge: 'PDF A4',
    description: 'Laporan komprehensif individu siswa: Persentase Kehadiran, Ringkasan Keuangan, Berkas Administrasi & Mutasi Tabungan A4 siap cetak/PDF',
    subMenus: [
      { id: 'daftar', label: 'Daftar & Pratinjau Laporan' }
    ]
  },
  {
    no: 38,
    id: 'penilaian-non-dapodik',
    label: '38. Penilaian Non-Dapodik',
    category: '3. KESISWAAN, MUTU & SUPERVISI',
    iconName: 'ClipboardCheck',
    icon: ClipboardCheck,
    color: 'text-emerald-500',
    badge: 'Tanpa Login',
    description: 'Formulir Penilaian Karakter & Non-Akademik (30 Aspek), Rekap Keuangan Siswa & Riwayat Penilaian_Non_Dapodik',
    subMenus: [
      { id: 'formulir', label: 'Formulir Penilaian (30 Aspek)' },
      { id: 'riwayat', label: 'Riwayat Penilaian Masuk' }
    ]
  }
];

// Alias for seamless backward compatibility across components
export const SIBERIKA_ALL_53_MENUS = SIBERIKA_ALL_35_MENUS;

export function findSiberikaMenuById(id: string): SiberikaMenuItem | undefined {
  return SIBERIKA_ALL_35_MENUS.find(m => m.id === id);
}
