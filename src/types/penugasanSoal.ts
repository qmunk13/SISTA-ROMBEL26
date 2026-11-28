/**
 * Penugasan & Soal Types
 * Schema disesuaikan 100% sama persis dengan format Google Spreadsheet (15 Kolom) & Code.gs Apps Script:
 * 1. SOAL_ID
 * 2. MAPEL_ID
 * 3. TIPE (PG | PG_KOMPLEKS | BS | JODOH | Esai)
 * 4. PERTANYAAN
 * 5. GAMBAR_URL
 * 6. Options
 * 7. CorrectAnswer
 * 8. IsRequired
 * 9. BOBOT
 * 10. MAPEL
 * 11. tema Modul
 * 12. sub Ke
 * 13. kode Sub Tugas
 * 14. topik Sub Tugas
 * 15. KELAS
 */

export type SoalType = 'PG' | 'PG_KOMPLEKS' | 'BS' | 'JODOH' | 'Esai';

export interface PenugasanSoalItem {
  SOAL_ID: string;            // QuestionID, contoh: Q-000001 atau Q-001
  MAPEL_ID: string;           // ExamID / Kode Tugas, contoh: BACA-A4-TG-1
  TIPE: SoalType;             // PG, PG_KOMPLEKS, BS, JODOH, Esai
  PERTANYAAN: string;         // Teks pertanyaan (bisa HTML / teks murni)
  GAMBAR_URL?: string;        // Link gambar (Google Drive Thumbnail / URL)
  Options: string | any[];    // JSON Array string atau Array objek [{q: "...", a: "..."}]
  CorrectAnswer: string;      // Kunci string, JSON Array, JSON Objek, atau "Auto-Check"
  IsRequired: boolean | string; // 'TRUE' | 'FALSE' | true | false
  BOBOT: number;              // Bobot nilai (Point), default 5 atau 10
  MAPEL?: string;             // Mata Pelajaran, contoh: Baca tulis
  temaModul?: string;         // Tema Modul, contoh: Baca itu in
  subKe?: number | string;    // Sub Ke, contoh: 1
  kodeSubTugas?: string;      // Kode Sub Tugas, contoh: BACA-A4-TG-1-1
  topikSubTugas?: string;     // Topik Sub Tugas, contoh: Membaca
  KELAS?: string;             // Tingkat kelas, contoh: 4

  // Field aliases & convenience properties for spreadsheet imports / preview
  POIN?: number;
  KUNCI?: string;
  OPSI_A?: string;
  OPSI_B?: string;
  OPSI_C?: string;
  OPSI_D?: string;
  OPSI_E?: string;
  KD?: string;
  KESULITAN?: string;
  ACAK?: boolean | string;

  // Extended fields for MASTER_SILABUS text-only generator & AI essay grading
  silabusId?: string;
  jenjang?: string;
  semester?: string;
  pembahasan?: string;
  contohJawabanIdeal?: string;
  rubrikPenilaian?: string;
  sumberMateriStatus?: 'TERVERIFIKASI' | 'MATERI_TIDAK_DAPAT_DIAKSES';
  textOnlyVerified?: boolean;
  versiSoal?: number;
}

export type PenugasanLifecycleStatus =
  | 'DRAFT'
  | 'DITERBITKAN'
  | 'BERLANGSUNG'
  | 'SELESAI'
  | 'DIBATALKAN';

export type EssayGradingStatus =
  | 'TERDINILAI_AI'
  | 'MENUNGGU_PENILAIAN'
  | 'DINILAI_GURU';

export interface StandardCompositionRule {
  PG: { count: number; weight: number };
  PG_KOMPLEKS: { count: number; weight: number };
  BS: { count: number; weight: number };
  JODOH: { count: number; weight: number; minPairs: number };
  Esai: { count: number; weight: number };
  totalCount: number;
  totalWeight: number;
}

export const STANDARD_20_SOAL_COMPOSITION: StandardCompositionRule = {
  PG: { count: 10, weight: 3 },
  PG_KOMPLEKS: { count: 4, weight: 5 },
  BS: { count: 3, weight: 5 },
  JODOH: { count: 2, weight: 10, minPairs: 4 },
  Esai: { count: 1, weight: 15 },
  totalCount: 20,
  totalWeight: 100
};

export interface PublishValidationResult {
  valid: boolean;
  canPublish: boolean;
  errors: string[];
  warnings: string[];
  counts: Record<SoalType, number>;
  totalQuestions: number;
  totalWeight: number;
}

export interface SilabusBatchProgressItem {
  silabusId: string;
  kodeSubTugas: string;
  judul: string;
  mapel: string;
  kelas: string;
  status: 'PENDING' | 'PROSES' | 'DRAFT_SIAP' | 'MATERI_TIDAK_DAPAT_DIAKSES' | 'TERKUNCI_ADA_RIWAYAT' | 'GAGAL';
  message?: string;
}

export interface MatchingPair {
  q: string; // Premis / Pertanyaan sisi kiri
  a: string; // Jawaban sisi kanan
}

export interface QuestionEvaluationResult {
  no: number;
  id: string;
  type: SoalType;
  question: string;
  image?: string;
  studentAns: string;
  rawStudentAns: any;
  key: string;
  status: 'BENAR' | 'BENAR SEBAGIAN' | 'SALAH' | 'MENUNGGU KOREKSI' | 'DINILAI';
  point: number;
  weight: number;
  pairs?: MatchingPair[];
  pembahasan?: string;
  idealAnswer?: string;
  rubric?: string;
  feedbackAi?: string;
  statusPenilaianEsai?: EssayGradingStatus;
}

export interface ExamEvaluationSummary {
  success: boolean;
  finalScore: number;         // Skala 0 - 100
  totalPoints: number;        // Poin perolehan
  maxPoints: number;          // Total bobot maksimal
  objectivePoints: number;    // Poin dari PG, PG_KOMPLEKS, BS, JODOH
  essayPoints: number;        // Poin dari Esai (AI / koreksi guru)
  hasPendingEssay: boolean;   // true jika ada soal esai belum dinilai
  statusPenilaianEsai?: EssayGradingStatus;
  predicate: 'Lulus / Tuntas' | 'Cukup' | 'Belum Tuntas';
  predicateColor: 'emerald' | 'amber' | 'rose';
  stats: {
    total: number;
    correct: number;
    partial: number;
    wrong: number;
    essayCount: number;
  };
  details: QuestionEvaluationResult[];
}

/**
 * Kosong secara default — seluruh soal diambil langsung dari Google Spreadsheet (1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro)
 */
export const SAMPLE_PENUGASAN_SOAL_LIST: PenugasanSoalItem[] = [];

export const SOAL_SPREADSHEET_COLUMNS = [
  'SOAL_ID',
  'MAPEL_ID',
  'TIPE',
  'PERTANYAAN',
  'GAMBAR_URL',
  'Options',
  'CorrectAnswer',
  'IsRequired',
  'BOBOT',
  'MAPEL',
  'tema Modul',
  'sub Ke',
  'kode Sub Tugas',
  'topik Sub Tugas',
  'KELAS'
];

export interface SoalColumnInfo {
  no: number;
  id: string;
  type: string;
  desc: string;
  example: string;
}

export const SOAL_SPREADSHEET_COLUMNS_INFO: SoalColumnInfo[] = [
  { no: 1, id: 'SOAL_ID', type: 'String (Wajib)', desc: 'ID unik butir soal pada spreadsheet', example: 'Q-000001' },
  { no: 2, id: 'MAPEL_ID', type: 'String (Wajib)', desc: 'ID Paket Tugas atau Mata Pelajaran', example: 'BACA-A4-TG-1' },
  { no: 3, id: 'TIPE', type: 'Enum (Wajib)', desc: 'PG | PG_KOMPLEKS | BS | JODOH | Esai', example: 'PG' },
  { no: 4, id: 'PERTANYAAN', type: 'HTML/Text (Wajib)', desc: 'Teks soal atau stimulus bacaan', example: 'Kata yang tepat untuk benda...' },
  { no: 5, id: 'GAMBAR_URL', type: 'URL (Opsional)', desc: 'Link gambar / stimulus Google Drive', example: 'https://drive.google.com/...' },
  { no: 6, id: 'Options', type: 'JSON Array (Wajib)', desc: 'Opsi pilihan atau pernyataan BS/JODOH', example: '["pensil","buku","penghapus"]' },
  { no: 7, id: 'CorrectAnswer', type: 'String (Wajib)', desc: 'Kunci jawaban atau matriks matching', example: 'pensil' },
  { no: 8, id: 'IsRequired', type: 'Boolean', desc: 'Wajib diisi siswa sebelum submit', example: 'TRUE' },
  { no: 9, id: 'BOBOT', type: 'Number', desc: 'Bobot nilai butir soal (default: 5 atau 10)', example: '10' },
  { no: 10, id: 'MAPEL', type: 'String', desc: 'Nama mata pelajaran lengkap', example: 'Baca tulis' },
  { no: 11, id: 'tema Modul', type: 'String', desc: 'Tema atau bab kurikulum', example: 'Baca itu in' },
  { no: 12, id: 'sub Ke', type: 'Number/String', desc: 'Nomor unit/sub-bab', example: '1' },
  { no: 13, id: 'kode Sub Tugas', type: 'String', desc: 'Kode penugasan sub-bab', example: 'BACA-A4-TG-1-1' },
  { no: 14, id: 'topik Sub Tugas', type: 'String', desc: 'Topik materi tugas', example: 'Membaca' },
  { no: 15, id: 'KELAS', type: 'String', desc: 'Tingkat kelas siswa', example: '4' }
];
