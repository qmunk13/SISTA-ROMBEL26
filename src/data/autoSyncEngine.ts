import { db } from './db';
import { useStore, cleanStudentClass } from '../store';
import { fetchFromGAS, assertGasWriteSuccess } from '../lib/api';
import { getAllAppDataForSync } from './syncAllData';
import { DEFAULT_APP_CONFIG } from './config';
import { pullAllSheetsFromGas, isValidGasUrl, pullSpecificSheetFromGas, getStoredGasUrl } from '../utils/gasSync';
import { validateKurikulumModulSchema, KurikulumModulValidationResult, validateMasterSilabusSchema, MasterSilabusValidationResult } from './kurikulumModulData';
import { isDummyQuestion, isDummyBankSoalPackage } from './soalGenerator';
import { normalizeSemesterType } from '../lib/semester';
import {
  normalizeBiayaRow,
  normalizeTagihanRow,
  normalizePembayaranRow,
  normalizeTabunganRow,
  getTabunganNaturalKey,
  deduplicateTabunganList,
  deduplicateTagihanList,
  deduplicatePembayaranList,
  deduplicateKasList
} from '../lib/keuanganNormalizers';
import { deduplicateUjianSessions, deduplicateTokens, deduplicateBankSoalPackages } from '../utils/cbtDeduplication';
import { mergeBerkasSiswaRowsIntoStudents } from '../lib/berkasRules';
import {
  getDeletedBankSoalIdSet,
  getDeletedSoalIdSet,
  getDeletedUjianIdSet,
  isBankSoalIdDeleted,
  isSoalRowDeleted,
  isUjianRowDeleted,
  isTokenRowDeleted
} from '../services/cbtQuestionDirectService';
import { generateKenaikanKelasFromStudents } from '../services/kenaikanKelasService';
import { mergeRemoteWithLocalCbtResults } from '../services/cbtSubmissionService';

export interface AutoSyncStatus {
  state: 'idle' | 'syncing' | 'success' | 'error' | 'disabled';
  lastSyncedTable?: string;
  lastSyncedAt?: string;
  message?: string;
  pendingTables: string[];
  totalSyncedCount: number;
  autoSyncEnabled: boolean;
}

export interface SyncDiagnosticLog {
  id: string;
  timestamp: string;
  action: 'PUSH' | 'PULL' | 'TEST' | 'EMPTY_SYNC';
  status: 'SUCCESS' | 'ERROR' | 'WARNING' | 'INFO';
  table?: string;
  message: string;
  details?: any;
  errorStack?: string;
  durationMs?: number;
}

const MAX_DIAGNOSTIC_LOGS = 60;
let syncDiagnosticLogs: SyncDiagnosticLog[] = [];

export function getSyncDiagnosticLogs(): SyncDiagnosticLog[] {
  return [...syncDiagnosticLogs];
}

export function addSyncDiagnosticLog(log: Omit<SyncDiagnosticLog, 'id' | 'timestamp'>): SyncDiagnosticLog {
  const fullLog: SyncDiagnosticLog = {
    id: `log-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: new Date().toLocaleTimeString('id-ID') + '.' + String(new Date().getMilliseconds()).padStart(3, '0'),
    ...log
  };
  syncDiagnosticLogs = [fullLog, ...syncDiagnosticLogs.slice(0, MAX_DIAGNOSTIC_LOGS - 1)];
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('erp-sync-diagnostic-log', { detail: fullLog }));
    }
  } catch {}
  return fullLog;
}

export function clearSyncDiagnosticLogs(): void {
  syncDiagnosticLogs = [];
}

export function normalizeKelasRow(item: any, idx: number = 0): any {
  const raw = item && typeof item === 'object' ? item : {};
  const rawCls = String(raw.NamaKelas ?? raw.namaKelas ?? raw.cls ?? raw.Kelas ?? raw.kelas ?? '').trim();
  const rawId = String(raw.KelasID ?? raw.kelasId ?? raw.id ?? '').trim();
  const upperCls = rawCls.toUpperCase();
  const upperId = rawId.toUpperCase();
  const isAlumni = upperCls === 'LULUS' || upperCls === 'ALUMNI' || upperId === 'ALUMNI' || upperId === 'LULUS' || String(raw.Status ?? raw.status ?? '').toUpperCase() === 'ALUMNI';

  const cls = rawCls || (isAlumni ? 'LULUS' : rawId.replace(/^[ABC]/i, '') || `Kelas ${idx + 1}`);
  const defaultKelasId = ['4', '5', '6'].includes(cls)
    ? `A${cls}`
    : ['7', '8', '9'].includes(cls)
    ? `B${cls}`
    : ['10', '11', '12'].includes(cls)
    ? `C${cls}`
    : isAlumni
    ? 'ALUMNI'
    : `KLS_${cls || idx + 1}`;
  const kelasId = rawId || defaultKelasId;

  const jenjangId = String(raw.JenjangID ?? raw.jenjangId ?? '').trim() || (
    ['4', '5', '6'].includes(cls)
      ? 'J001'
      : ['7', '8', '9'].includes(cls)
      ? 'J002'
      : isAlumni
      ? 'Rombel10'
      : 'J003'
  );

  const tingkat = String(raw.Tingkat ?? raw.tingkat ?? '').trim() || (
    ['4', '5', '6'].includes(cls)
      ? `Paket A Kelas ${cls}`
      : ['7', '8', '9'].includes(cls)
      ? `Paket B Kelas ${cls}`
      : ['10', '11', '12'].includes(cls)
      ? `Paket C Kelas ${cls}`
      : isAlumni
      ? 'ALUMNI'
      : `Kelas ${cls}`
  );

  const waliKelasId = String(raw.WaliKelasID ?? raw.waliKelasId ?? '').trim() || (isAlumni ? '-' : 'GR_001');
  const namaWaliKelas = String(raw.NamaWaliKelas ?? raw.namaWaliKelas ?? raw.NamaTutor ?? raw.namatutor ?? raw.wali ?? '').trim() || (isAlumni ? '-' : 'Belum Ditentukan');
  const namaTutor = String(raw.NamaTutor ?? raw.namatutor ?? raw.NamaWaliKelas ?? raw.namaWaliKelas ?? raw.wali ?? '').trim() || namaWaliKelas;
  const ruangan = raw.Ruangan !== undefined && raw.Ruangan !== null && String(raw.Ruangan).trim() !== ''
    ? String(raw.Ruangan).trim()
    : (raw.ruangan !== undefined && raw.ruangan !== null && String(raw.ruangan).trim() !== '' ? String(raw.ruangan).trim() : (isAlumni ? '-' : '1'));

  const rawKap = raw.Kapasitas ?? raw.kapasitas;
  const parsedKap = rawKap !== undefined && rawKap !== null && String(rawKap).trim() !== '' && String(rawKap).trim() !== '-'
    ? Number(rawKap)
    : (isAlumni ? 0 : 36);
  const kapasitas = isNaN(parsedKap) ? (isAlumni ? 0 : 36) : parsedKap;

  const status = String(raw.Status ?? raw.status ?? '').trim() || (isAlumni ? 'ALUMNI' : 'AKTIF');
  const tahunAjaran = String(raw.TahunAjaran ?? raw.tahunAjaran ?? '').trim() || (isAlumni || status.toUpperCase() === 'ALUMNI' ? '-' : '2026/2027');

  return {
    ...raw,
    // PascalCase (Google Sheets canonical)
    KelasID: kelasId,
    NamaKelas: cls,
    JenjangID: jenjangId,
    Tingkat: tingkat,
    WaliKelasID: waliKelasId,
    NamaWaliKelas: namaWaliKelas,
    NamaTutor: namaTutor,
    Ruangan: ruangan,
    Kapasitas: kapasitas,
    TahunAjaran: tahunAjaran,
    Status: status,
    // camelCase (App canonical)
    id: kelasId,
    kelasId,
    cls,
    namaKelas: cls,
    jenjangId,
    tingkat,
    waliKelasId,
    namaWaliKelas,
    namatutor: namaTutor,
    wali: namaWaliKelas,
    ruangan,
    kapasitas,
    tahunAjaran,
    status
  };
}

// Map from db key to Google Sheets table name(s)
export const DB_KEY_TO_SHEET_TABLES: { [dbKey: string]: string[] } = {
  // Siswa & Dapodik
  students: ['SISWA', 'DAPODIK_VALIDASI', 'ORANG_TUA', 'YATIM_PIATU'],
  dapodik_validations: ['DAPODIK_VALIDASI'],
  orang_tua: ['ORANG_TUA'],
  yatim_piatu: ['YATIM_PIATU'],

  // Guru & Tenaga Kependidikan
  teachers: ['GURU'],

  // Akademik & Master
  rombel: ['KELAS'],
  academic_classes: ['KELAS'],
  jenjang: ['JENJANG'],
  academic_jenjang: ['JENJANG'],
  mapel: ['MAPEL'],
  academic_subjects: ['MAPEL'],
  tahun_ajaran: ['TAHUN_AJARAN'],
  academic_years: ['TAHUN_AJARAN'],
  semester: ['SEMESTER'],
  academic_semesters: ['SEMESTER'],
  hari_libur: ['HARI_LIBUR'],
  academic_holidays: ['HARI_LIBUR'],

  // Presensi & Perizinan
  absensi: ['ABSENSI', 'REKAP_PRESENSI'],
  attendances: ['ABSENSI', 'REKAP_PRESENSI'],
  academic_absensi: ['ABSENSI', 'REKAP_PRESENSI'],
  rekap_presensi: ['REKAP_PRESENSI'],
  rekap_kehadiran: ['REKAP_PRESENSI'],
  absensi_guru: ['ABSENSI_GURU'],
  teacher_attendances: ['ABSENSI_GURU'],
  perizinan_siswa: ['PERIZINAN', 'ABSENSI'],
  perizinan: ['PERIZINAN', 'ABSENSI'],
  permissions: ['PERIZINAN'],
  recent_qr_scans: ['QR_LOG'],
  qr_logs: ['QR_LOG'],
  kbm_effective_days: ['SETTING'],
  kbm_effective_days_monthly: ['SETTING'],
  manual_monthly_kehadiran: ['SETTING'],
  kbm_reference_all_months: ['SETTING'],
  calc_attendance_mode: ['SETTING'],

  // Jadwal, Agenda, Nilai & Rapor
  academic_schedules: ['JADWAL'],
  jadwal: ['JADWAL'],
  academic_agendas: ['AGENDA'],
  agenda: ['AGENDA'],
  nilai_akademik_map: ['NILAI'],
  academic_grades: ['NILAI'],
  nilai: ['NILAI'],
  academic_reports: ['RAPOR'],
  rapor: ['RAPOR'],
  academic_promotions: ['KENAIKAN_KELAS'],
  kenaikan_kelas: ['KENAIKAN_KELAS'],
  academic_graduations: ['KELULUSAN'],
  // CBT & Ujian Online (Tersinkron ganda ke BANK_SOAL & butiran SOAL)
  cbt_bank_soal: ['BANK_SOAL', 'SOAL'],
  cbt_questions: ['BANK_SOAL', 'SOAL'],
  BANK_SOAL: ['BANK_SOAL', 'SOAL'],
  bank_soal: ['BANK_SOAL', 'SOAL'],
  ujian_cbt: ['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN'],
  cbt_exams: ['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN'],
  cbt_schedules: ['UJIAN', 'CBT_UJIAN', 'JADWAL', 'JADWAL_UJIAN'],
  jadwal_ujian: ['UJIAN', 'CBT_UJIAN', 'JADWAL', 'JADWAL_UJIAN'],
  cbt_token_history: ['TOKEN', 'CBT_TOKEN'],
  cbt_tokens: ['TOKEN', 'CBT_TOKEN'],
  cbt_exam_questions: ['SOAL', 'BANK_SOAL'],
  soal: ['SOAL', 'BANK_SOAL'],
  SOAL: ['SOAL', 'BANK_SOAL'],
  cbt_answers: ['JAWABAN'],
  jawaban_ujian: ['JAWABAN'],
  cbt_draft_answers: ['DRAFT_JAWABAN'],
  exam_drafts: ['DRAFT_JAWABAN'],
  cbt_proktor_logs: ['LOG_UJIAN'],
  exam_logs: ['LOG_UJIAN'],
  cbt_exam_results: ['HASIL_UJIAN'],
  cbt_results: ['HASIL_UJIAN'],
  cbt_analysis: ['ANALISIS_SOAL'],
  rapor_pendidikan_list: ['RAPOR_PENDIDIKAN'],
  cbt_rapor_pendidikan: ['RAPOR_PENDIDIKAN'],
  riwayat_generator: ['RIWAYAT_GENERATOR'],
  RIWAYAT_GENERATOR: ['RIWAYAT_GENERATOR'],

  // SPMB & Pendaftaran
  spmb_applicants: ['PENDAFTAR', 'SPMB_PENDAFTAR'],
  spmb_pendaftar: ['SPMB_PENDAFTAR', 'PENDAFTAR'],
  spmb_files: ['BERKAS', 'SPMB_VERIFIKASI'],
  spmb_verifikasi: ['SPMB_VERIFIKASI', 'BERKAS'],
  spmb_selections: ['SELEKSI', 'SPMB_SELEKSI'],
  spmb_seleksi: ['SPMB_SELEKSI', 'SELEKSI'],
  spmb_pengumuman: ['SPMB_PENGUMUMAN'],
  spmb_re_registrations: ['DAFTAR_ULANG', 'SPMB_DAFTAR_ULANG'],
  spmb_daftar_ulang: ['SPMB_DAFTAR_ULANG', 'DAFTAR_ULANG'],

  // Keuangan & Kas
  tarif: ['BIAYA'],
  keuangan_biaya: ['BIAYA'],
  keuangan_tagihan: ['TAGIHAN'],
  keuangan_pembayaran: ['PEMBAYARAN'],
  keuangan_tabungan: ['TABUNGAN'],
  keuangan_kas: ['KAS'],
  keuangan_pengeluaran: ['PENGELUARAN'],
  keuangan_invoices: ['INVOICE'],
  keuangan_jurnal: ['JURNAL_UMUM'],
  keuangan_rkas: ['RKAS'],
  keuangan_honorarium: ['HONORARIUM'],
  keuangan_pip_kjp_cair: ['PIP'],
  keuangan_pendapatan: ['PENDAPATAN'],
  keuangan_berkas: ['BERKAS_KEUANGAN'],
  keuangan_emoney: ['E_MONEY'],
  e_money: ['E_MONEY'],
  ekskul_jadwal: ['EKSKUL_JADWAL'],
  elearning_kuis: ['ELEARNING_KUIS'],
  perpus_anggota: ['PERPUS_ANGGOTA'],
  kode_ddc: ['KODE_DDC'],
  kalender_kegiatan: ['KALENDER_KEGIATAN'],
  web_faq: ['WEB_FAQ'],

  // BK, Tata Tertib & Kesiswaan
  bk_counselings: ['BIMBINGAN'],
  bk_konseling: ['BIMBINGAN'],
  bimbingan: ['BIMBINGAN'],
  bk_violations: ['PELANGGARAN'],
  bk_pelanggaran: ['PELANGGARAN'],
  bk_prestasi: ['PRESTASI_SISWA'],
  prestasi_siswa: ['PRESTASI_SISWA'],
  bk_karir: ['KARIR_SISWA'],
  tata_tertib: ['TATA_TERTIB'],
  mpls: ['MPLS'],
  kartu_poin_siswa: ['KARTU_POIN_SISWA'],
  penilaian_non_dapodik: ['Penilaian_Non_Dapodik', 'PENILAIAN_NON_DAPODIK'],
  Penilaian_Non_Dapodik: ['Penilaian_Non_Dapodik'],

  // Perpustakaan
  perpus_buku: ['BUKU'],
  library_books: ['BUKU'],
  perpus_pinjam: ['PEMINJAMAN'],
  library_borrowings: ['PEMINJAMAN'],
  library_fines: ['DENDA'],
  perpus_permintaan: ['PERPUS_PERMINTAAN'],
  buku_digital: ['BUKU_DIGITAL'],

  // Sarpras & Inventaris
  sarpras_items: ['BARANG'],
  barang: ['BARANG'],
  ruangan_aset: ['SARPRAS_RUANGAN'],
  sarpras_ruangan: ['SARPRAS_RUANGAN'],
  sarpras_maintenance: ['PEMELIHARAAN'],
  perawatan_sarpras: ['PEMELIHARAAN'],
  sarpras_borrowings: ['PEMINJAMAN_BARANG'],
  peminjaman_sarpras: ['PEMINJAMAN_BARANG'],
  sarpras_usulan: ['SARPRAS_USULAN'],

  // Arsip, Mutasi & Dokumen
  archived_files: ['FILE'],
  archived_documents: ['ARSIP'],
  arsip: ['ARSIP'],
  berkas_siswa: ['BERKAS_SISWA'],
  berkas_rapor: ['BERKAS_RAPOR'],
  mutasi: ['MUTASI_SISWA'],
  mutasi_siswa: ['MUTASI_SISWA'],
  letters_incoming: ['SURAT_MASUK'],
  surat_masuk: ['SURAT_MASUK'],
  letters_outgoing: ['SURAT_KELUAR'],
  surat_keluar: ['SURAT_KELUAR'],
  surat_pengajuan: ['SURAT_PENGAJUAN'],
  template_surat: ['TEMPLATE_SURAT'],
  backup_logs: ['BACKUP_LOG'],

  // Komunitas, Ekskul, Guru Pintar, Mading & Notifikasi
  ekskul_list: ['EKSKUL'],
  ekskul_members: ['EKSKUL_ANGGOTA'],
  ekskul_prestasi: ['PRESTASI_SISWA'],
  student_achievements: ['PRESTASI_SISWA'],
  jurnal_mengajar: ['AGENDA'],
  guru_arsip: ['GURU_ARSIP'],
  guru_wali: ['GURU_WALI'],
  assignments: ['TUGAS'],
  tugas_kbm: ['TUGAS'],
  tugas: ['TUGAS'],
  assignment_submissions: ['PENGUMPULAN_TUGAS'],
  hasil_tugas_kbm: ['PENGUMPULAN_TUGAS'],
  pengumpulan_tugas: ['PENGUMPULAN_TUGAS'],
  cp_atp: ['CP_ATP'],
  materi_digital: ['MATERI_DIGITAL', 'MATERI'],
  master_silabus: ['MASTER_SILABUS'],
  kurikulum_modul: ['KURIKULUM_MODUL'],
  mading_articles: ['MADING_BERITA'],
  berita: ['MADING_BERITA'],
  web_news: ['MADING_BERITA'],
  web_downloads: ['WEB_DOWNLOADS'],
  unduhan: ['WEB_DOWNLOADS'],
  web_gallery: ['WEB_GALLERY'],
  galeri: ['WEB_GALLERY'],
  bel_sekolah: ['BEL_SEKOLAH'],
  wa_messages: ['WA_LOG'],
  suara_komunitas: ['SUARA_KOMUNITAS'],
  notifikasi: ['NOTIFIKASI'],
  alumni: ['ALUMNI'],
  pengajuan_edit_biodata: ['PENGAJUAN_EDIT_BIODATA'],

  // Layanan Khusus, Tata Kelola, Game & Turnamen
  struktur_organisasi: ['STRUKTUR_ORGANISASI'],
  piket_guru: ['PIKET_GURU', 'JADWAL_PIKET'],
  piket_siswa: ['PIKET_SISWA', 'JADWAL_PIKET'],
  buku_tamu_gerbang: ['BUKU_TAMU_GERBANG'],
  uks_rekam_medis: ['UKS_REKAM_MEDIS', 'UKS'],
  uks_stok_obat: ['UKS_STOK_OBAT'],
  uks_rujukan_puskesmas: ['UKS_RUJUKAN_PUSKESMAS'],
  osis_paslon: ['E_VOTING'],
  organisasi_siswa: ['ORGANISASI_SISWA'],
  program_kerja_osis: ['PROGRAM_KERJA_OSIS'],
  santunan_log: ['SANTUNAN_LOG'],
  turnamen_edukatif: ['TURNAMEN_EDUKATIF'],
  kahoot_live: ['KAHOOT_LIVE'],
  game_edukatif_skor: ['GAME_EDUKATIF_SKOR'],
  // Penjaminan Mutu, Sarpras Lanjutan, Koperasi, Kantin, UKS, Kesiswaan & CBT Master
  monitoring_supervisi: ['MONITORING_SUPERVISI'],
  penjaminan_mutu: ['PENJAMINAN_MUTU'],
  penjaminan_mutu_audit: ['PENJAMINAN_MUTU_AUDIT'],
  akreditasi: ['AKREDITASI'],
  kokurikuler: ['KOKURIKULER'],
  koperasi: ['KOPERASI'],
  koperasi_katalog: ['KOPERASI_KATALOG'],
  koperasi_simpan_pinjam: ['KOPERASI_SIMPAN_PINJAM'],
  kantin: ['KANTIN'],
  kantin_menu: ['KANTIN_MENU'],
  uks_pemeriksaan_fasilitas: ['UKS_PEMERIKSAAN_FASILITAS'],
  manajemen_rapat: ['RAPAT'],
  rapat_presensi: ['RAPAT_PRESENSI'],
  komite_sekolah: ['KOMITE_SEKOLAH'],
  komite_aspirasi: ['KOMITE_ASPIRASI'],
  pengaduan: ['PENGADUAN'],
  donasi_wakaf: ['DONASI_WAKAF'],
  antrian: ['ANTRIAN'],
  antrian_loket: ['ANTRIAN_LOKET'],
  sarpras_pemeriksaan: ['SARPRAS_PEMERIKSAAN'],
  sarpras_pengadaan: ['SARPRAS_PENGADAAN'],
  jenis_ujian: ['JENIS_UJIAN'],
  pengumuman_keluarga: ['PENGUMUMAN_KELUARGA'],
  catatan_khusus_siswa: ['CATATAN_KHUSUS_SISWA'],
  alat_polling: ['ALAT_POLLING'],
  pengunjung_perpus: ['PENGUNJUNG_PERPUS'],
  izin_sakit_siswa: ['IZIN_SAKIT_SISWA'],
  izin_cuti_guru: ['IZIN_CUTI_GURU'],
  jabatan_gtk: ['JABATAN_GTK'],
  riwayat_mengajar: ['RIWAYAT_MENGAJAR'],
  rekap_siswa_kelurahan: ['REKAP_SISWA_KELURAHAN'],

  // Form, System Logs & Konfigurasi RBAC
  form_fields: ['FORM_FIELDS'],
  spmb_config: ['FORM_FIELDS'],
  web_config: ['WEB_CONFIG'],
  profil_sekolah: ['SETTING', 'WEB_CONFIG'],
  settings: ['SETTING'],
  activity_logs: ['LOG'],
  audit_logs: ['AUDIT_LOG'],
  sessions: ['SESSIONS'],
  referensi: ['REFERENSI'],
  users: ['USERS'],
  roles: ['ROLE'],
  hak_akses: ['HAK_AKSES'],
  menu_config: ['MENU']
};

/**
 * Standardize incoming date string into YYYY-MM-DD format
 */
export function standardizeDateString(rawDate: any): string {
  if (!rawDate && rawDate !== 0) return '';

  // 1. Excel / Google Sheets numeric serial date (e.g., 46328)
  if (
    typeof rawDate === 'number' ||
    (typeof rawDate === 'string' && /^\d+(\.\d+)?$/.test(rawDate.trim()) && Number(rawDate) > 1000 && Number(rawDate) < 100000)
  ) {
    const num = Number(rawDate);
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const dt = new Date(excelEpoch.getTime() + Math.round(num) * 86400000);
    if (!isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const d = String(dt.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  const str = String(rawDate).trim();
  if (!str || str === '-') return '';

  // 2. Already standard YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }

  // 3. ISO Date Time String (e.g. 2026-11-20T17:00:00.000Z -> 2026-11-21 in Asia/Jakarta!)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Jakarta',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(parsed);
      } catch {
        const j = new Date(parsed.getTime() + 7 * 60 * 60 * 1000);
        return `${j.getUTCFullYear()}-${String(j.getUTCMonth() + 1).padStart(2, '0')}-${String(j.getUTCDate()).padStart(2, '0')}`;
      }
    }
    const isoDate = str.split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
      return isoDate;
    }
  }

  // 4. YYYY/MM/DD or YYYY.MM.DD
  const ymdMatch = str.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})\b/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
  }

  // 5. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }

  // 6. Fallback general Date parse in Asia/Jakarta
  const tryParse = new Date(str);
  if (!isNaN(tryParse.getTime())) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(tryParse);
    } catch {
      const y = tryParse.getFullYear();
      const m = String(tryParse.getMonth() + 1).padStart(2, '0');
      const d = String(tryParse.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  return str;
}

/**
 * Normalize attendance status from diverse Google Sheets representations into standard 'H' | 'S' | 'I' | 'A' | 'T'
 */
export function normalizeAttendanceStatus(rawStatus: any): 'H' | 'S' | 'I' | 'A' | 'T' | '' {
  if (!rawStatus && rawStatus !== 0) return '';
  const s = String(rawStatus).trim().toUpperCase();
  if (s === 'H' || s === 'HADIR' || s === 'PRESENT' || s === 'MASUK' || s === '1' || s === 'V' || s === '✓' || s === '✔' || s === 'OK' || s.startsWith('HADIR')) return 'H';
  if (s === 'S' || s === 'SAKIT' || s === 'SICK' || s.startsWith('SAKIT')) return 'S';
  if (s === 'I' || s === 'IZIN' || s === 'IJIN' || s === 'PERMISSION' || s.startsWith('IZIN') || s.startsWith('IJIN')) return 'I';
  if (s === 'A' || s === 'ALPA' || s === 'ALPHA' || s === 'ABSENT' || s === 'TK' || s.startsWith('ALPA') || s.startsWith('ALPHA') || s.startsWith('TANPA')) return 'A';
  if (s === 'T' || s === 'TERLAMBAT' || s === 'LATE' || s.startsWith('TERLAMBAT')) return 'T';
  return '';
}

/**
 * Smart merge attendance data from Google Sheets into local absensi storage.
 * When pulling from remote Google Sheets, the sheet is the authoritative source,
 * so rows deleted from the spreadsheet are correctly deleted from the app.
 */
export function normalizeAndMergeAbsensi(existingLocal: any[], remoteSheetRows: any[], students: any[] = []): any[] {
  if (!Array.isArray(remoteSheetRows)) {
    return existingLocal;
  }

  const map = new Map<string, any>();
  const cleanNisn = (v: any) => String(v ?? '').trim().replace(/^'+/, '');

  const getRecordKey = (item: any): string => {
    const rawDate = item.date || item.Tanggal || item.tanggal || item.tgl || '';
    const date = standardizeDateString(rawDate) || String(rawDate || '');
    const sId = String(item.studentId || item.SiswaID || item.id || '').trim().toLowerCase();
    const nisn = cleanNisn(item.nisn || item.NISN || '');
    const name = String(item.name || item.NamaSiswa || item.nama || '').trim().toLowerCase();
    
    if (sId && sId !== 'undefined' && sId !== 'null' && sId !== '-') return `${date}__id__${sId}`;
    if (nisn && nisn !== '-') return `${date}__nisn__${nisn}`;
    if (name) return `${date}__name__${name}`;
    return `${date}__raw__${Math.random()}`;
  };

  // 1. Parse & merge all active rows from Google Sheets first (Authoritative source)
  remoteSheetRows.forEach((row, idx) => {
    if (!row || typeof row !== 'object') return;
    const aid = String(row.AbsenID || row.absenId || '').trim();
    if (aid === 'EMPTY' || aid === '_TEMP_CLEAR_') return;

    const rawDate = row.Tanggal || row.tanggal || row.date || row.tgl || '';
    const stdDate = standardizeDateString(rawDate) || String(rawDate || '').trim();
    if (!stdDate) return;

    const rawStatus = row.Status || row.status || row.st || '';
    const cleanStatus = normalizeAttendanceStatus(rawStatus);
    if (!cleanStatus) return;

    const rawId = String(row.SiswaID || row.siswaId || row.studentId || '').trim();
    const rawNisn = cleanNisn(row.NISN || row.nisn || '');
    const rawName = String(row.NamaSiswa || row.namaSiswa || row.name || row.nama || '').trim();
    const rawClass = String(row.KelasID || row.NamaKelas || row.class || row.kelas || '').trim();
    if (!rawId && !rawNisn && !rawName) return;

    // Match student profile from store for complete metadata
    const matchedStudent = students.find(s => 
      (rawId && String(s.id || '').trim() === rawId) ||
      (rawNisn && cleanNisn(s.nisn || (s as any).NISN || '') === rawNisn) ||
      (rawName && s.name && s.name.trim().toLowerCase() === rawName.toLowerCase())
    );

    const studentId = matchedStudent ? matchedStudent.id : (rawId || `SISWA-${idx + 1}`);
    const nisn = rawNisn || (matchedStudent ? cleanNisn(matchedStudent.nisn || (matchedStudent as any).NISN || '') : '');
    const name = matchedStudent ? matchedStudent.name : (rawName || 'Siswa');
    const className = (matchedStudent ? matchedStudent.class : '') || rawClass || '1A';

    const formattedItem = {
      id: aid || row.id || `ABS-${stdDate}-${studentId}`,
      studentId: studentId,
      nisn: nisn || undefined,
      name: name,
      class: className,
      date: stdDate,
      time: '', // Tanpa JamMasuk sesuai permintaan user
      status: cleanStatus,
      note: row.Keterangan || row.keterangan || row.note || '',
      method: row.QRCode ? 'QR Code' : 'Google Sheets Auto-Sync',
      recordedBy: row.PetugasID || row.petugasId || row.recordedBy || 'Google Sheets',
      updatedAt: row.UpdatedAt || new Date().toISOString()
    };

    const key = getRecordKey(formattedItem);
    map.set(key, formattedItem);
  });

  // 100% Sumber data dari Google Spreadsheet (tidak mempertahankan sisa data lokal lama)
  return Array.from(map.values());
}

/**
 * Generic Smart Sync: Google Spreadsheet adalah satu-satunya sumber otoritatif.
 */
function smartMergeGenericTable(localList: any[], remoteList: any[], _candidateKeys: string[]): any[] {
  if (!Array.isArray(remoteList)) return localList || [];
  return remoteList;
}

class AutoSyncEngine {
  private queue: Set<string> = new Set();
  private debounceTimer: any = null;
  private isSyncing: boolean = false;
  private autoSyncEnabled: boolean = true;
  private totalSyncedCount: number = 0;
  private lastSyncedAt: string = '';
  private lastSyncedTable: string = '';
  private initialized: boolean = false;
  private autoPullTimer: any = null;
  private lastPullTime: number = 0;
  private isPulling: boolean = false;
  private recentLocalEdits: Map<string, number> = new Map();
  private recentLocalProtectUntil: Map<string, number> = new Map();

  constructor() {
    if (typeof window !== 'undefined') {
      const storedPref = localStorage.getItem('erp_auto_sync_enabled');
      if (storedPref !== null) {
        this.autoSyncEnabled = storedPref === 'true';
      } else {
        this.autoSyncEnabled = true;
        localStorage.setItem('erp_auto_sync_enabled', 'true');
      }
    }
  }

  public init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    (window as any).__erpAutoSyncEngine = this;

    // Listen to custom ERP DB update events
    window.addEventListener('erp-db-updated', (event: any) => {
      // If the event came from an incoming pull, skip pushing back
      if (event.detail?.skipPush) return;
      const key = event.detail?.key;
      if (key) {
        this.queueDbKey(key);
      }
    });

    // Listen to online events to retry pending changes
    window.addEventListener('online', () => {
      if (this.queue.size > 0) {
        this.flushQueue();
      }
      this.pullAndApplyAllSheets({ silent: true });
    });

    // Start automatic background pull loop with relaxed 5-minute interval (300,000 ms)
    this.startAutoPull(300000);

    this.broadcastStatus('idle', 'Engine Auto-Sync aktif: Sinkronisasi instan saat ada perubahan data');
  }

  public isEnabled(): boolean {
    return this.autoSyncEnabled;
  }

  public setEnabled(enabled: boolean) {
    this.autoSyncEnabled = enabled;
    if (typeof window !== 'undefined') {
      localStorage.setItem('erp_auto_sync_enabled', String(enabled));
    }
    this.broadcastStatus(enabled ? 'idle' : 'disabled', enabled ? 'Auto-Sync diaktifkan' : 'Auto-Sync dinonaktifkan sementara');
    if (enabled) {
      if (this.queue.size > 0) {
        this.flushQueue();
      }
      this.pullAndApplyAllSheets({ silent: true });
    }
  }

  public queueDbKey(dbKey: string) {
    if (!this.autoSyncEnabled) return;

    if (dbKey.startsWith('_') || dbKey === 'session' || dbKey === 'logs' || dbKey === 'audit_log') {
      return;
    }

    const tables = DB_KEY_TO_SHEET_TABLES[dbKey] || [dbKey.toUpperCase()];
    const now = Date.now();
    tables.forEach(t => {
      this.queue.add(t);
      this.recentLocalEdits.set(t.toUpperCase(), now);
    });

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    // Responsif: Segera sinkronkan perubahan ke Google Spreadsheet dalam 800ms saat ada perubahan lokal
    this.debounceTimer = setTimeout(() => {
      this.flushQueue();
    }, 800);
  }

  public markTableEdited(tableName: string) {
    const key = tableName.toUpperCase();
    this.recentLocalEdits.set(key, Date.now());
    this.queue.add(key);
  }

  public markTableSavedLocally(tableName: string, protectMs: number = 120000) {
    const key = tableName.toUpperCase();
    const now = Date.now();
    this.recentLocalEdits.set(key, now);
    this.recentLocalProtectUntil.set(key, now + protectMs);
    this.queue.delete(key);
  }

  public isTableRecentlyEdited(tableName: string, maxAgeMs: number = 180000): boolean {
    const key = tableName.toUpperCase();
    if (this.queue.has(key)) return true;
    const protectUntil = this.recentLocalProtectUntil.get(key) || 0;
    if (protectUntil > Date.now()) return true;
    const editTime = this.recentLocalEdits.get(key);
    if (!editTime) return false;
    return (Date.now() - editTime) < maxAgeMs;
  }

  public async flushQueue() {
    if (this.isSyncing || this.queue.size === 0) return;

    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl) {
      this.broadcastStatus('idle', 'Auto-Sync ditunda: URL Google Apps Script belum dikonfigurasi.');
      return;
    }

    const tablesToSync = Array.from(this.queue);
    this.queue.clear();
    this.isSyncing = true;

    const spreadsheetId = this.getSpreadsheetId();
    const startTime = Date.now();

    try {
      const allAppData = getAllAppDataForSync(
        useStore.getState().students,
        useStore.getState().teachers,
        useStore.getState().settings
      );

      // Proteksi Anti-Hapus & Anti-Kosong: Filter hanya tabel yang memiliki baris lokal > 0
      const safeTablesToSync = tablesToSync.filter(tbl => {
        const rows = allAppData[tbl];
        return Array.isArray(rows) && rows.length > 0;
      });

      if (safeTablesToSync.length === 0) {
        console.info('[AutoSync] Queue dibatalkan karena tidak ada data lokal untuk dipush (proteksi sheet kosong aktif).');
        this.broadcastStatus('idle', 'Auto-Sync: Data lokal kosong, push dibatalkan untuk melindungi Spreadsheet.');
        return;
      }

      this.broadcastStatus('syncing', `Sedang menyinkronkan ${safeTablesToSync.length} tabel ke Spreadsheet...`);
      useStore.getState().setIsSyncingGlobal(true);

      if (safeTablesToSync.length >= 3 || safeTablesToSync.includes('SISWA')) {
        const batchPayload: { [key: string]: any[] } = {};
        safeTablesToSync.forEach(tbl => {
          if (allAppData[tbl] && allAppData[tbl].length > 0) {
            batchPayload[tbl] = allAppData[tbl];
          }
        });

        if (safeTablesToSync.includes('SISWA') && allAppData['SISWA']?.length > 0) {
          batchPayload['SISWA'] = allAppData['SISWA'];
          if (allAppData['DAPODIK_VALIDASI']?.length > 0) batchPayload['DAPODIK_VALIDASI'] = allAppData['DAPODIK_VALIDASI'];
          if (allAppData['ORANG_TUA']?.length > 0) batchPayload['ORANG_TUA'] = allAppData['ORANG_TUA'];
          if (allAppData['YATIM_PIATU']?.length > 0) batchPayload['YATIM_PIATU'] = allAppData['YATIM_PIATU'];
        }

        if (Object.keys(batchPayload).length > 0) {
          await fetchFromGAS(scriptUrl, {
            action: 'MASS_SYNC_ALL',
            allData: batchPayload,
            allDataJson: JSON.stringify(batchPayload),
            spreadsheetId: spreadsheetId,
            forceTruncate: false
          });
        }
      } else {
        for (const tbl of safeTablesToSync) {
          const rows = allAppData[tbl] || [];
          if (rows.length > 0) {
            await fetchFromGAS(scriptUrl, {
              action: 'syncData',
              table: tbl,
              data: rows,
              spreadsheetId: spreadsheetId,
              forceTruncate: false
            });
          }
        }
      }

      const durationMs = Date.now() - startTime;
      this.totalSyncedCount += safeTablesToSync.length;
      this.lastSyncedAt = new Date().toLocaleTimeString('id-ID');
      this.lastSyncedTable = safeTablesToSync.join(', ');
      useStore.getState().setLastSyncedAt(this.lastSyncedAt);

      addSyncDiagnosticLog({
        action: 'PUSH',
        status: 'SUCCESS',
        table: this.lastSyncedTable,
        message: `Berhasil push ${safeTablesToSync.length} tabel ke Google Spreadsheet (${durationMs}ms)`,
        durationMs
      });

      this.broadcastStatus('success', `✅ Berhasil menyinkronkan otomatis (${this.lastSyncedTable}) ke Google Spreadsheet!`);
    } catch (error: any) {
      const durationMs = Date.now() - startTime;
      const errorMsg = error?.message || String(error);
      const isHtmlResponse = errorMsg.includes('<!DOCTYPE') || errorMsg.includes('<html');
      const isTimeout = errorMsg.includes('timeout') || errorMsg.includes('abort');
      const isCorsOrNetwork = errorMsg.includes('Failed to fetch') || errorMsg.includes('NetworkError');

      let diagnosticDiagnosis = 'Gagal komunikasi Google Apps Script';
      if (isHtmlResponse) {
        diagnosticDiagnosis = 'Google Apps Script mengembalikan HTML (periksa deployment Web App apakah akses disetel ke "Anyone")';
      } else if (isTimeout) {
        diagnosticDiagnosis = 'Batas waktu koneksi Google Apps Script terlampaui (timeout)';
      } else if (isCorsOrNetwork) {
        diagnosticDiagnosis = 'Koneksi jaringan / CORS diblokir (periksa URL skrip atau koneksi)';
      }

      console.error('[AutoSync Push Error Detail]:', {
        error: errorMsg,
        diagnosis: diagnosticDiagnosis,
        tables: tablesToSync,
        scriptUrl: scriptUrl ? (scriptUrl.slice(0, 45) + '...') : 'KOSONG',
        spreadsheetId,
        durationMs,
        stack: error?.stack
      });

      addSyncDiagnosticLog({
        action: 'PUSH',
        status: 'ERROR',
        table: tablesToSync.join(', '),
        message: `${diagnosticDiagnosis}: ${errorMsg}`,
        details: { tables: tablesToSync, spreadsheetId, durationMs },
        errorStack: error?.stack,
        durationMs
      });

      tablesToSync.forEach(t => this.queue.add(t));
      this.broadcastStatus('error', `⚠️ Auto-Sync tertunda (${diagnosticDiagnosis}): ${errorMsg}`);
    } finally {
      this.isSyncing = false;
      useStore.getState().setIsSyncingGlobal(false);
    }
  }

  /**
   * Mengirim tabel tertentu secara langsung ke Google Spreadsheet tanpa delay debounce
   */
  public async pushSpecificTables(
    tables: string[],
    options?: { forceTruncate?: boolean; deletedIds?: string[] }
  ): Promise<{ success: boolean; message: string; totalSynced?: number }> {
    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl) {
      addSyncDiagnosticLog({
        action: 'PUSH',
        status: 'ERROR',
        table: tables.join(', '),
        message: 'Push gagal: URL Google Apps Script belum dikonfigurasi di Pengaturan.'
      });
      return { success: false, message: 'URL Google Apps Script belum dikonfigurasi.' };
    }

    const { students, teachers, settings } = useStore.getState();
    const allAppData = getAllAppDataForSync(students, teachers, settings);
    const spreadsheetId = this.getSpreadsheetId();
    const startTime = Date.now();

    this.isSyncing = true;
    useStore.getState().setIsSyncingGlobal(true);
    this.broadcastStatus('syncing', `Menyinkronkan ${tables.join(', ')} ke Google Spreadsheet...`);

    try {
      let totalSynced = 0;
      const syncedTables: string[] = [];
      const softWarnings: string[] = [];

      const forceTruncate = Boolean(options?.forceTruncate);
      const deletedIds = Array.isArray(options?.deletedIds)
        ? Array.from(new Set(options.deletedIds.map((id) => String(id || '').trim()).filter(Boolean)))
        : [];

      for (const tbl of tables) {
        const rows = allAppData[tbl] || [];
        if (!Array.isArray(rows) || (rows.length === 0 && !forceTruncate)) {
          console.warn(`[AutoSync] Melewati tabel '${tbl}' karena data kiriman kosong (proteksi anti-kosong Spreadsheet aktif).`);
          continue;
        }
        totalSynced += rows.length;
        syncedTables.push(tbl);
        const res = await fetchFromGAS(scriptUrl, {
          action: 'syncData',
          table: tbl,
          data: rows,
          spreadsheetId,
          forceTruncate,
          forceWipeEmpty: forceTruncate
        });

        // If forceTruncate was sent with 0 rows and remote GAS returned 'skipped'
        // (either sheet is already empty <=1 row OR older GAS Web App deployment),
        // delete specific IDs if available and verify remote state before treating as error.
        if (forceTruncate && res?.status === 'skipped' && (rows.length === 0 || deletedIds.length > 0)) {
          if (deletedIds.length > 0) {
            for (const delId of deletedIds) {
              for (const idCol of ['id', 'UjianID', 'JadwalID', 'TokenID', 'sesiId']) {
                await fetchFromGAS(scriptUrl, {
                  action: 'DELETE',
                  sheetName: tbl,
                  table: tbl,
                  idKey: idCol,
                  idColumn: idCol,
                  idValue: delId,
                  spreadsheetId
                }).catch(() => null);
              }
            }
          }

          const remoteCheck = await pullSpecificSheetFromGas(tbl, scriptUrl, { force: true }).catch(() => null);
          const remoteStillHasRows = Boolean(remoteCheck?.success && Array.isArray(remoteCheck.data) && remoteCheck.data.length > 0);
          if (remoteStillHasRows) {
            softWarnings.push(
              `Sheet ${tbl} di Spreadsheet masih berisi ${remoteCheck!.data!.length} baris karena Web App GAS perlu deploy ulang untuk mendukung forceTruncate.`
            );
          }
          this.markTableSavedLocally(tbl, 120000);
          continue;
        }

        assertGasWriteSuccess(res, `Sinkronisasi tabel ${tbl}`, { allowSkipped: !forceTruncate });
        this.markTableSavedLocally(tbl, 60000);
      }

      const durationMs = Date.now() - startTime;
      this.lastSyncedAt = new Date().toLocaleTimeString('id-ID');
      this.lastSyncedTable = syncedTables.join(', ') || tables.join(', ');
      useStore.getState().setLastSyncedAt(this.lastSyncedAt);

      if (softWarnings.length > 0) {
        const warnMsg = softWarnings.join(' | ');
        console.warn('[pushSpecificTables Warning]:', { warnMsg, tables, durationMs });
        addSyncDiagnosticLog({
          action: 'PUSH',
          status: 'WARNING',
          table: this.lastSyncedTable,
          message: warnMsg,
          durationMs
        });
        this.broadcastStatus('idle', warnMsg);
        return { success: true, message: warnMsg, totalSynced };
      }

      addSyncDiagnosticLog({
        action: 'PUSH',
        status: 'SUCCESS',
        table: this.lastSyncedTable,
        message: `Push spesifik berhasil (${totalSynced} baris, ${durationMs}ms)`,
        durationMs
      });

      this.broadcastStatus('success', `✅ Berhasil menyinkronkan ${this.lastSyncedTable} (${totalSynced} baris) ke Google Spreadsheet!`);
      return { success: true, message: `Berhasil menyinkronkan ${this.lastSyncedTable} (${totalSynced} baris)`, totalSynced };
    } catch (err: any) {
      const durationMs = Date.now() - startTime;
      const errMsg = err?.message || String(err);
      console.warn('[pushSpecificTables Error Detail]:', { err: errMsg, tables, durationMs });

      addSyncDiagnosticLog({
        action: 'PUSH',
        status: 'ERROR',
        table: tables.join(', '),
        message: `Gagal push tabel [${tables.join(', ')}]: ${errMsg}`,
        errorStack: err?.stack,
        durationMs
      });

      this.broadcastStatus('error', `Gagal menyinkronkan ${tables.join(', ')}: ${errMsg}`);
      return { success: false, message: errMsg || 'Gagal sinkronisasi' };
    } finally {
      this.isSyncing = false;
      useStore.getState().setIsSyncingGlobal(false);
    }
  }

  /**
   * Automatic background pull loop and event listeners (focus & visibility change)
   * Disetel ke interval santai 5 menit (300.000 ms) agar tidak membebani jaringan atau berkedip di UI
   */
  public startAutoPull(intervalMs: number = 300000) {
    if (typeof window === 'undefined') return;

    if (this.autoPullTimer) {
      clearInterval(this.autoPullTimer);
    }

    // Interval pull (automatic 5-minute background cycle)
    this.autoPullTimer = setInterval(() => {
      // Hanya lakukan background pull jika tidak ada antrean perubahan lokal yang belum terkirim
      if (this.queue.size === 0) {
        this.pullAndApplyAllSheets({ silent: true });
      }
    }, intervalMs);

    // Pull when user switches back from Google Sheets tab with 5-minute cooldown (300,000 ms)
    const handleFocusOrVisible = () => {
      const now = Date.now();
      if (now - this.lastPullTime > 300000 && this.queue.size === 0) {
        this.pullAndApplyAllSheets({ silent: true });
      }
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleFocusOrVisible();
      }
    });
  }

  /**
   * Pull all 88 tables from Google Spreadsheet via GAS and immediately update local DB & Store
   */
  public async pullAndApplyAllSheets(options?: { silent?: boolean; force?: boolean; bypassLocalProtect?: boolean }): Promise<{ success: boolean; message: string }> {
    if (!this.autoSyncEnabled && !options?.force) {
      return { success: false, message: 'Auto-Sync sedang dinonaktifkan.' };
    }

    // Guard: Prevent concurrent pulls
    if (this.isSyncing || this.isPulling) {
      return { success: false, message: 'Sinkronisasi lain sedang berjalan.' };
    }

    // Flush pending changes before pulling so remote doesn't overwrite queued local edits
    if (this.queue.size > 0) {
      try {
        await this.flushQueue();
      } catch (flushErr) {
        console.warn('Flush queue before pull warn:', flushErr);
      }
    }

    const scriptUrl = this.getScriptUrl();
    if (!isValidGasUrl(scriptUrl)) {
      return { success: false, message: 'URL Google Apps Script belum valid.' };
    }

    // Protection check: if user is currently typing in an input field, defer silent pull
    if (options?.silent && typeof document !== 'undefined') {
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
        return { success: false, message: 'User sedang mengetik, pull ditunda.' };
      }
    }

    this.isPulling = true;
    this.lastPullTime = Date.now();
    const startTime = Date.now();

    try {
      if (!options?.silent) {
        this.broadcastStatus('syncing', 'Memeriksa pembaruan data dari Google Spreadsheet...');
      }

      const res = await pullAllSheetsFromGas(scriptUrl, { force: options?.force });
      const durationMs = Date.now() - startTime;

      if (res && res.success && res.data && typeof res.data === 'object') {
        const sheetMap = res.data;
        const totalTablesUpdated = this.applyRemoteSheetsData(sheetMap, {
          forceOverride: options?.force,
          bypassLocalProtect: options?.bypassLocalProtect
        });

        this.lastSyncedAt = new Date().toLocaleTimeString('id-ID');
        this.lastSyncedTable = totalTablesUpdated > 0 
          ? `Semua (${totalTablesUpdated} Tabel Terisi / 88 Master)` 
          : 'Semua (88 Tabel Master)';
        useStore.getState().setLastSyncedAt(this.lastSyncedAt);

        addSyncDiagnosticLog({
          action: 'PULL',
          status: 'SUCCESS',
          table: this.lastSyncedTable,
          message: `Berhasil sinkronisasi dari Google Spreadsheet (${totalTablesUpdated} tabel aktif, ${durationMs}ms)`,
          durationMs
        });

        if (!options?.silent) {
          this.broadcastStatus('success', `✅ Berhasil sinkronisasi otomatis dari Google Spreadsheet (${totalTablesUpdated} Tabel aktif diperbarui / 88 Master)!`);
        }

        return { success: true, message: `Berhasil memperbarui ${totalTablesUpdated} tabel dari Spreadsheet.` };
      } else {
        const warningMsg = res?.message || 'Tidak ada data baru dari Spreadsheet.';
        addSyncDiagnosticLog({
          action: 'PULL',
          status: 'WARNING',
          message: `Tarik data Spreadsheet: ${warningMsg}`,
          details: { scriptUrl: scriptUrl ? (scriptUrl.slice(0, 45) + '...') : 'KOSONG', durationMs },
          durationMs
        });
        return { success: false, message: warningMsg };
      }
    } catch (err: any) {
      const durationMs = Date.now() - startTime;
      const errText = err?.message || String(err);
      const isHtml = errText.includes('<!DOCTYPE') || errText.includes('<html');
      const isTimeout = errText.includes('timeout') || errText.includes('abort');

      let diagnosis = 'Koneksi ke Apps Script gagal';
      if (isHtml) {
        diagnosis = 'Apps Script mengembalikan halaman HTML (periksa otorisasi Web App "Who has access: Anyone")';
      } else if (isTimeout) {
        diagnosis = 'Waktu permintaan (timeout) ke Google Apps Script habis';
      }

      console.error('[AutoSync Pull Error Detail]:', {
        error: errText,
        diagnosis,
        scriptUrl: scriptUrl ? (scriptUrl.slice(0, 45) + '...') : 'KOSONG',
        durationMs,
        stack: err?.stack
      });

      addSyncDiagnosticLog({
        action: 'PULL',
        status: 'ERROR',
        message: `${diagnosis}: ${errText}`,
        errorStack: err?.stack,
        durationMs
      });

      return { success: false, message: `${diagnosis}: ${errText}` };
    } finally {
      this.isPulling = false;
    }
  }

  /**
   * Parse and distribute remote sheet rows into the respective local db keys and Zustand stores
   */
  public applyRemoteSheetsData(sheetMap: Record<string, any[]>, options?: { forceOverride?: boolean; bypassLocalProtect?: boolean }): number {
    let updatedCount = 0;
    const forceOverride = Boolean(options?.forceOverride);
    const bypassLocalProtect = Boolean(options?.bypassLocalProtect);
    const storeState = useStore.getState();

    // 1. SISWA
    const remoteSiswa = sheetMap.SISWA || sheetMap.siswa;
    const remoteBerkasSiswaInit = sheetMap.BERKAS_SISWA || sheetMap.berkas_siswa;
    if (Array.isArray(remoteBerkasSiswaInit)) {
      db.set('berkas_siswa', remoteBerkasSiswaInit, { skipPush: true });
      updatedCount++;
    }
    const remoteBerkasRaporInit = sheetMap.BERKAS_RAPOR || sheetMap.berkas_rapor;
    if (Array.isArray(remoteBerkasRaporInit)) {
      db.set('berkas_rapor', remoteBerkasRaporInit, { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'berkas_rapor', skipPush: true } }));
      updatedCount++;
    }
    if (Array.isArray(remoteSiswa)) {
      let cleanedRemote = remoteSiswa
        .map((r, idx) => {
          const item = cleanStudentClass({ ...r, _remoteIndex: idx });
          if (!item.id || item.id === '-') {
            item.id = item.nopdkt || item.nisn || item.nik || `SISWA-${idx + 1}`;
          }
          return item;
        })
        .filter(s => s && ((s.name && s.name.trim().length > 0 && s.name !== '-' && s.name !== 'undefined') || s.nopdkt || s.nisn));

      const berkasSource = Array.isArray(remoteBerkasSiswaInit)
        ? remoteBerkasSiswaInit
        : ((db.get('berkas_siswa') as any[]) || []);
      if (Array.isArray(berkasSource) && berkasSource.length > 0) {
        cleanedRemote = mergeBerkasSiswaRowsIntoStudents(cleanedRemote, berkasSource, {
          replaceFromRemote: Array.isArray(remoteBerkasSiswaInit)
        });
      }

      // 100% Sumber dari Spreadsheet: Data siswa murni dari Google Spreadsheet
      storeState.setStudents(cleanedRemote);
      db.set('students', cleanedRemote, { skipPush: true });
      db.set('siswa', cleanedRemote, { skipPush: true });
      db.set('SISWA', cleanedRemote, { skipPush: true });
      db.set('master_siswa', cleanedRemote, { skipPush: true });
      updatedCount++;
    } else if (Array.isArray(remoteBerkasSiswaInit)) {
      const currentStudents = useStore.getState().students || [];
      if (currentStudents.length > 0) {
        const mergedStudents = mergeBerkasSiswaRowsIntoStudents(currentStudents, remoteBerkasSiswaInit, {
          replaceFromRemote: true
        });
        storeState.setStudents(mergedStudents);
        db.set('students', mergedStudents, { skipPush: true });
        db.set('siswa', mergedStudents, { skipPush: true });
        db.set('SISWA', mergedStudents, { skipPush: true });
        db.set('master_siswa', mergedStudents, { skipPush: true });
      }
    }

    // 2. GURU (100% Murni bersumber dari Google Sheet GURU)
    const remoteGuru = sheetMap.GURU || sheetMap.guru;
    if (Array.isArray(remoteGuru)) {
      const validRemote = remoteGuru
        .filter(g => {
          if (!g) return false;
          const name = String(g.Nama || g.name || g.NamaLengkap || g.nama || g.NamaGuru || '').trim();
          return name.length > 1 && name !== 'undefined' && name !== '-';
        })
        .map((g: any, idx: number) => {
          const id = g.id || g.GuruID || g.guruId || g.ID || `GURU-${idx + 1}`;
          const name = String(g.name || g.Nama || g.NamaLengkap || g.nama || g.namaLengkap || g.NamaGuru || '').trim();
          const nip = String(g.nip || g.NIP || g.nuptk || g.NUPTK || g.nik || g.NIK || '').trim();
          const nuptk = String(g.nuptk || g.NUPTK || '').trim();
          const nik = String(g.nik || g.NIK || '').trim();
          const email = g.email || g.Email || '';
          const phone = g.phone || g.NoHP || g['No HP'] || g.Telepon || g.telepon || g.noHp || '';
          const status = g.status || g.Status || 'Aktif';
          const tanggalLahir = g.tanggalLahir || g.TanggalLahir || g['Tanggal Lahir'] || g.dob || g.tglLahir || '';
          const fotoUrl = g.fotoUrl || g.Foto || g['Foto Profil'] || g.foto || g.photo || '';
          const jabatan = g.jabatan || g.Jabatan || '';
          const gelar = g.gelar || g.Gelar || '';
          const waliKelas = g.waliKelas || g.WaliKelas || '';
          return {
            ...g,
            id,
            name,
            Nama: name,
            gelar,
            nip,
            nuptk,
            nik,
            email,
            phone,
            noHp: phone,
            jabatan,
            waliKelas,
            tanggalLahir,
            TanggalLahir: tanggalLahir,
            fotoUrl,
            Foto: fotoUrl,
            status
          };
        })
        .filter(t => t && t.name && t.name.trim().length > 1);

      storeState.setTeachers(validRemote);
      db.set('teachers', validRemote, { skipPush: true });
      db.set('guru', validRemote, { skipPush: true });
      db.set('GURU', validRemote, { skipPush: true });
      db.set('master_guru', validRemote, { skipPush: true });
      updatedCount++;
    }

    // 3. ABSENSI (CRITICAL: Normalization & Smart Merge for Attendance Tab & Rekap Persentase)
    const remoteAbsensi = sheetMap.ABSENSI || sheetMap.absensi || sheetMap.Presensi || sheetMap.PRESENSI;
    const absensiProtectedLocally = !bypassLocalProtect && this.isTableRecentlyEdited('ABSENSI', forceOverride ? 90000 : 180000);
    if (Array.isArray(remoteAbsensi) && !absensiProtectedLocally) {
      if (remoteAbsensi.length > 0) {
        const cleanRemote = remoteAbsensi.filter((r: any) => {
          if (!r || typeof r !== 'object') return false;
          const aid = String(r.AbsenID || r.absenId || '').trim();
          if (aid === 'EMPTY' || aid === '_TEMP_CLEAR_') return false;
          if (aid) return true;
          const hasDate = Boolean(standardizeDateString(r.Tanggal || r.tanggal || r.date || r.tgl));
          const hasId = Boolean(
            String(r.SiswaID || r.siswaId || r.studentId || '').trim() ||
            String(r.NISN || r.nisn || '').trim().replace(/^'+/, '') ||
            String(r.NamaSiswa || r.namaSiswa || r.name || '').trim()
          );
          return hasDate && hasId;
        });
        const localAbsensi = (db.get('absensi') as any[]) || [];
        const mergedAbsensi = normalizeAndMergeAbsensi(localAbsensi, cleanRemote, useStore.getState().students || []);

        db.set('absensi', mergedAbsensi, { skipPush: true });
        db.set('attendances', mergedAbsensi, { skipPush: true });
        updatedCount++;
      } else {
        db.set('absensi', [], { skipPush: true });
        db.set('attendances', [], { skipPush: true });
        updatedCount++;
      }
    }

    const remoteRekapPresensi = sheetMap.REKAP_PRESENSI || sheetMap.rekap_presensi;
    if (Array.isArray(remoteRekapPresensi)) {
      db.set('rekap_presensi', remoteRekapPresensi, { skipPush: true });
      updatedCount++;
    }

    // 4. KELAS & ROMBEL
    const remoteKelas = sheetMap.KELAS || sheetMap.kelas;
    if (Array.isArray(remoteKelas)) {
      const normalizedKelas = remoteKelas
        .filter((k: any) => k && (k.KelasID || k.kelasId || k.NamaKelas || k.namaKelas || k.cls || k.id))
        .map((k: any, idx: number) => normalizeKelasRow(k, idx));
      const existingLocalKelas = (db.get('rombel') as any[]) || [];
      const isSuspiciousDrop = existingLocalKelas.length >= 5 && normalizedKelas.length <= 1 && !forceOverride;
      if (normalizedKelas.length > 0 && !isSuspiciousDrop) {
        db.set('academic_classes', normalizedKelas, { skipPush: true });
        db.set('rombel', normalizedKelas, { skipPush: true });
        updatedCount++;
      } else if (normalizedKelas.length === 0 && existingLocalKelas.length === 0) {
        db.set('academic_classes', [], { skipPush: true });
        db.set('rombel', [], { skipPush: true });
      }
    }

    // 5. MAPEL
    const remoteMapel = sheetMap.MAPEL || sheetMap.mapel;
    if (Array.isArray(remoteMapel)) {
      db.set('academic_subjects', remoteMapel, { skipPush: true });
      db.set('mapel', remoteMapel, { skipPush: true });
      updatedCount++;
    }

    // 6. TAHUN AJARAN & SEMESTER
    const remoteTahun = sheetMap.TAHUN_AJARAN || sheetMap.tahun_ajaran;
    if (Array.isArray(remoteTahun) && remoteTahun.length > 0) {
      const normalizedTahun = remoteTahun.map((t: any, idx: number) => {
        const taId = t.TAID || t.taId || t.id || `TA-${idx + 1}`;
        const nama = t.Nama || t.nama || t.tahun || t.tahunPelajaran || t.tahunAjaran || '';
        const tm = t.TahunMulai || t.tahunMulai || (nama.includes('/') ? nama.split('/')[0] : '');
        const ts = t.TahunSelesai || t.tahunSelesai || (nama.includes('/') ? nama.split('/')[1] : '');
        const tglMulai = t.TanggalMulai || t.tanggalMulai || '';
        const tglSelesai = t.TanggalSelesai || t.tanggalSelesai || '';
        const isAktif = (t.Aktif || t.aktif || '').toUpperCase() === 'YA' || t.status === 'Aktif' || t.isActive === true;
        return {
          ...t,
          id: taId,
          taId: taId,
          TAID: taId,
          nama: nama,
          Nama: nama,
          tahun: nama,
          tahunPelajaran: nama,
          tahunAjaran: nama,
          namaTahunAjaran: `Tahun Pelajaran ${nama}`,
          tahunMulai: tm,
          TahunMulai: tm,
          tahunSelesai: ts,
          TahunSelesai: ts,
          tanggalMulai: tglMulai,
          TanggalMulai: tglMulai,
          tanggalSelesai: tglSelesai,
          TanggalSelesai: tglSelesai,
          semester: t.semester || 'Semester Ganjil & Genap',
          rentang: tglMulai && tglSelesai ? `${tglMulai} - ${tglSelesai}` : (t.rentang || 'Juli - Juni'),
          rentangPeriode: tglMulai && tglSelesai ? `${tglMulai} - ${tglSelesai}` : (t.rentangPeriode || 'Juli - Juni'),
          kurikulum: t.kurikulum || 'Kurikulum Merdeka',
          aktif: isAktif ? 'YA' : 'TIDAK',
          Aktif: isAktif ? 'YA' : 'TIDAK',
          status: isAktif ? 'Aktif' : 'Non-Aktif'
        };
      });
      db.set('academic_years', normalizedTahun, { skipPush: true });
      db.set('tahun_ajaran', normalizedTahun, { skipPush: true });
      updatedCount++;
    } else if (Array.isArray(remoteTahun) && remoteTahun.length === 0) {
      db.set('academic_years', [], { skipPush: true });
      db.set('tahun_ajaran', [], { skipPush: true });
      updatedCount++;
    }

    const remoteSemester = sheetMap.SEMESTER || sheetMap.semester;
    if (Array.isArray(remoteSemester) && remoteSemester.length > 0) {
      const normalizedSemester = remoteSemester.map((s: any, idx: number) => {
        const tp = (s.TahunPelajaran || s.tahunPelajaran || s.tahunAjaran || s.tahun || '2026/2027').trim();
        const semType = normalizeSemesterType(s);
        const sid = s.SemesterID || s.semesterId || s.id || `SEM-${tp.split('/')[0] || '2026'}-${semType === 'Ganjil' ? '1' : '2'}`;
        const taId = s.TahunAjaranID || s.tahunAjaranId || s.taId || '';
        const nama = s.Nama || s.nama || `${tp} ${semType}`;
        const tglMulai = s.TanggalMulai || s.tanggalMulai || s.startDate || '';
        const tglSelesai = s.TanggalSelesai || s.tanggalSelesai || s.endDate || '';
        const isAktif = (s.Aktif || s.aktif || '').toUpperCase() === 'YA' || s.status === 'Aktif' || s.isActive === true;
        return {
          ...s,
          id: sid,
          semesterId: sid,
          SemesterID: sid,
          nama: nama,
          Nama: nama,
          code: `${tp}-${semType === 'Ganjil' ? '1' : '2'}`,
          taId: taId,
          tahunAjaranId: taId,
          TahunAjaranID: taId,
          tahunPelajaran: tp,
          TahunPelajaran: tp,
          tahunAjaran: tp,
          semester: semType,
          Semester: semType,
          semesterType: semType,
          tanggalMulai: tglMulai,
          TanggalMulai: tglMulai,
          startDate: tglMulai,
          tanggalSelesai: tglSelesai,
          TanggalSelesai: tglSelesai,
          endDate: tglSelesai,
          aktif: isAktif ? 'YA' : 'TIDAK',
          Aktif: isAktif ? 'YA' : 'TIDAK',
          isActive: isAktif,
          status: isAktif ? 'Aktif' : 'Non-Aktif',
          tipe: semType === 'Genap' ? 'EVEN' : 'ODD'
        };
      });
      db.set('academic_semesters', normalizedSemester, { skipPush: true });
      db.set('semester', normalizedSemester, { skipPush: true });
      updatedCount++;
    } else if (Array.isArray(remoteSemester) && remoteSemester.length === 0) {
      db.set('academic_semesters', [], { skipPush: true });
      db.set('semester', [], { skipPush: true });
      updatedCount++;
    }

    // 6b. SETTING & KONFIGURASI SISTEM
    const remoteSetting = sheetMap.SETTING || sheetMap.setting || sheetMap.KONFIGURASI || sheetMap.konfigurasi;
    if (Array.isArray(remoteSetting) && remoteSetting.length > 0) {
      const settingObj: Record<string, any> = {};
      remoteSetting.forEach((row: any) => {
        const k = row.Key || row.key || row.Field || row.field;
        const v = row.Value ?? row.value ?? row.Nilai ?? row.nilai;
        if (k) settingObj[k] = v;
      });
      const parseJsonIfStr = (raw: any) => {
        if (!raw) return null;
        if (typeof raw === 'string') {
          try { return JSON.parse(raw); } catch { return null; }
        }
        return typeof raw === 'object' ? raw : null;
      };
      const remoteKbmEff = parseJsonIfStr(settingObj.kbmEffectiveDaysMonthly);
      const remoteKbmDates = parseJsonIfStr(settingObj.kbmMeetingDatesMonthly);
      const remoteKbmRef = parseJsonIfStr(settingObj.kbmReferenceAllMonths);

      if (remoteKbmEff && !db.isCanonKeyExplicitlySet('kbm_effective_days_monthly')) {
        db.set('kbm_effective_days_monthly', remoteKbmEff, { skipPush: true, silentEvent: true });
        try { localStorage.setItem('kbm_effective_days_monthly', JSON.stringify(remoteKbmEff)); } catch {}
      }
      if (remoteKbmDates && !db.isCanonKeyExplicitlySet('kbm_meeting_dates_monthly')) {
        db.set('kbm_meeting_dates_monthly', remoteKbmDates, { skipPush: true, silentEvent: true });
        try { localStorage.setItem('kbm_meeting_dates_monthly', JSON.stringify(remoteKbmDates)); } catch {}
      }
      if (remoteKbmRef && !db.isCanonKeyExplicitlySet('kbm_reference_all_months')) {
        db.set('kbm_reference_all_months', remoteKbmRef, { skipPush: true, silentEvent: true });
        try { localStorage.setItem('sista_kbm_reference_all_months', JSON.stringify(remoteKbmRef)); } catch {}
      }

      const currentSettings = useStore.getState().settings as any;
      const newTP = settingObj.tahunPelajaran || settingObj.activeAcademicYear || settingObj.tahunAjaranAktif || currentSettings.tahunPelajaran;
      let newSem = settingObj.semester || settingObj.activeSemester || settingObj.semesterAktif;
      if (newSem) {
        newSem = normalizeSemesterType({ semester: newSem });
      }
      const pickStr = (key: string, ...aliases: string[]) => {
        for (const k of [key, ...aliases]) {
          const val = settingObj[k];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val);
          }
        }
        return undefined;
      };
      const profileFields = {
        schoolName: pickStr('schoolName', 'namaSekolah', 'namaLembaga'),
        appName: pickStr('appName', 'namaAplikasi'),
        npsn: pickStr('npsn', 'NPSN'),
        jenjang: pickStr('jenjang', 'Jenjang'),
        statusSekolah: pickStr('statusSekolah', 'akreditasi', 'statusAkreditasi'),
        schoolAddress: pickStr('schoolAddress', 'alamat', 'alamatSekolah'),
        city: pickStr('city', 'kota', 'kabupaten'),
        province: pickStr('province', 'provinsi'),
        postalCode: pickStr('postalCode', 'kodePos'),
        schoolPhone: pickStr('schoolPhone', 'telepon', 'kontak'),
        schoolEmail: pickStr('schoolEmail', 'email'),
        schoolWebsite: pickStr('schoolWebsite', 'website'),
        principalName: pickStr('principalName', 'schoolPrincipal', 'kepalaSekolah'),
        principalNip: pickStr('principalNip', 'nipKepala'),
        bendaharaName: pickStr('bendaharaName', 'namaBendahara'),
        operatorName: pickStr('operatorName', 'namaOperator'),
        schoolLogoUrl: pickStr('schoolLogoUrl', 'logoUrl'),
      };
      const cleanProfileUpdates: Record<string, any> = {};
      Object.entries(profileFields).forEach(([k, v]) => {
        if (v !== undefined && v !== currentSettings[k]) {
          cleanProfileUpdates[k] = v;
        }
      });

      const hasKbmUpdates = Boolean(remoteKbmEff || remoteKbmDates || remoteKbmRef);
      const hasProfileUpdates = Object.keys(cleanProfileUpdates).length > 0;
      const hasAcademicChange = Boolean(
        newTP && (newTP !== currentSettings.tahunPelajaran || (newSem && newSem !== currentSettings.semester))
      );

      if (hasAcademicChange || hasKbmUpdates || hasProfileUpdates) {
        const updated = {
          ...currentSettings,
          ...cleanProfileUpdates,
          ...(newTP ? { tahunPelajaran: newTP, activeAcademicYear: newTP } : {}),
          ...(newSem ? { semester: newSem, activeSemester: newSem } : {}),
          ...(remoteKbmEff && !currentSettings.kbmEffectiveDaysMonthly ? { kbmEffectiveDaysMonthly: remoteKbmEff } : {}),
          ...(remoteKbmDates && !currentSettings.kbmMeetingDatesMonthly ? { kbmMeetingDatesMonthly: remoteKbmDates } : {}),
          ...(remoteKbmRef && !currentSettings.kbmReferenceAllMonths ? { kbmReferenceAllMonths: remoteKbmRef } : {}),
        };
        useStore.getState().setSettings(updated);
        db.setSingle('settings', updated, { skipPush: true });
        const existingProfil = db.getSingle<any>('profil_sekolah') || {};
        db.setSingle('profil_sekolah', {
          ...existingProfil,
          schoolName: updated.schoolName || existingProfil.schoolName || '',
          appName: updated.appName || existingProfil.appName || '',
          npsn: updated.npsn || existingProfil.npsn || '',
          jenjang: updated.jenjang || existingProfil.jenjang || '',
          statusSekolah: updated.statusSekolah || existingProfil.statusSekolah || '',
          tahunPelajaran: updated.tahunPelajaran || existingProfil.tahunPelajaran || '',
          semester: updated.semester || existingProfil.semester || '',
          schoolAddress: updated.schoolAddress || existingProfil.schoolAddress || '',
          city: updated.city || existingProfil.city || '',
          province: updated.province || existingProfil.province || '',
          postalCode: updated.postalCode || existingProfil.postalCode || '',
          schoolPhone: updated.schoolPhone || existingProfil.schoolPhone || '',
          schoolEmail: updated.schoolEmail || existingProfil.schoolEmail || '',
          schoolWebsite: updated.schoolWebsite || existingProfil.schoolWebsite || '',
          principalName: updated.principalName || existingProfil.principalName || '',
          principalNip: updated.principalNip || existingProfil.principalNip || '',
          bendaharaName: updated.bendaharaName || existingProfil.bendaharaName || '',
          operatorName: updated.operatorName || existingProfil.operatorName || '',
        }, { skipPush: true });
        if (typeof window !== 'undefined') {
          if (newTP !== currentSettings.tahunPelajaran || (newSem && newSem !== currentSettings.semester)) {
            window.dispatchEvent(new CustomEvent('academic-semester-changed', {
              detail: { tahunPelajaran: updated.tahunPelajaran, semester: updated.semester }
            }));
          }
          if (hasKbmUpdates) {
            window.dispatchEvent(new CustomEvent('erp-db-updated', {
              detail: { key: 'kbm_effective_days_monthly', skipPush: true }
            }));
            window.dispatchEvent(new CustomEvent('erp-db-updated', {
              detail: { key: 'kbm_meeting_dates_monthly', skipPush: true }
            }));
          }
          window.dispatchEvent(new CustomEvent('erp-db-updated', {
            detail: { key: 'settings', skipPush: true }
          }));
          window.dispatchEvent(new CustomEvent('erp-db-updated', {
            detail: { key: 'profil_sekolah', skipPush: true }
          }));
        }
        updatedCount++;
      }
    }

    // 7. NILAI & RAPOR (100% Sumber dari Spreadsheet)
    const remoteNilai = sheetMap.NILAI || sheetMap.nilai;
    if (Array.isArray(remoteNilai)) {
      db.set('nilai', remoteNilai, { skipPush: true });
      db.set('academic_grades', remoteNilai, { skipPush: true });
      const prevMapRaw = db.get('nilai_akademik_map') as any;
      const nextGradesMap: Record<string, any> =
        prevMapRaw && typeof prevMapRaw === 'object' && !Array.isArray(prevMapRaw)
          ? { ...prevMapRaw }
          : {};
      remoteNilai.forEach((n: any) => {
        const sId = String(n.SiswaID || n.siswaId || '').trim();
        const nisn = String(n.NISN || n.nisn || '').replace(/^'+/, '').trim();
        const nama = String(n.NamaSiswa || n.namaSiswa || '').trim();
        const sem = String(n.Semester || n.semester || 'Ganjil').trim();
        const mapel = String(n.Mapel || n.mapel || '').trim();
        if (!mapel) return;
        const na = Number(n.NilaiAkhir ?? n.nilaiAkhir ?? n.NilaiAngka ?? 0);
        const fmtRaw = Number(n.NilaiFormatif_TP);
        const stsRaw = Number(n.NilaiUTS_STS);
        const sasRaw = Number(n.NilaiUAS_SAS);
        const entry = {
          nilaiAkhir: na,
          rataFormatif: Number.isFinite(fmtRaw) && String(n.NilaiFormatif_TP || '').trim() !== '' ? fmtRaw : na,
          sts: Number.isFinite(stsRaw) ? stsRaw : 0,
          sas: Number.isFinite(sasRaw) ? sasRaw : 0,
          deskripsiTinggi: na >= 75 ? String(n.CapaianKompetensi || '') : '',
          deskripsiRendah: na < 75 ? String(n.CapaianKompetensi || '') : ''
        };
        if (sId) nextGradesMap[`${sId}_${sem}_${mapel}`] = entry;
        if (nisn && nisn !== '-') nextGradesMap[`${nisn}_${sem}_${mapel}`] = entry;
        if (nama) nextGradesMap[`${nama}_${sem}_${mapel}`] = entry;
      });
      db.set('nilai_akademik_map', nextGradesMap, { skipPush: true });
      updatedCount++;
    }

    const remoteRapor = sheetMap.RAPOR || sheetMap.rapor;
    if (Array.isArray(remoteRapor)) {
      db.set('academic_reports', remoteRapor, { skipPush: true });
      db.set('rapor', remoteRapor, { skipPush: true });
      updatedCount++;
    }

    // 8. JADWAL & AGENDA
    const remoteJadwal = sheetMap.JADWAL || sheetMap.jadwal;
    if (Array.isArray(remoteJadwal)) {
      db.set('academic_schedules', remoteJadwal, { skipPush: true });
      db.set('jadwal', remoteJadwal, { skipPush: true });
      updatedCount++;
    }

    const remoteAgenda = sheetMap.AGENDA || sheetMap.agenda;
    if (Array.isArray(remoteAgenda)) {
      db.set('academic_agendas', remoteAgenda, { skipPush: true });
      db.set('agenda', remoteAgenda, { skipPush: true });
      updatedCount++;
    }

    // 9. KEUANGAN (BIAYA, TAGIHAN, PEMBAYARAN, TABUNGAN, KAS, PENGELUARAN)
    const remoteBiaya = sheetMap.BIAYA || sheetMap.biaya || sheetMap.TARIF || sheetMap.tarif;
    if (Array.isArray(remoteBiaya)) {
      if (!forceOverride && this.isTableRecentlyEdited('BIAYA')) {
        console.info('[AutoSync] Melindungi data BIAYA lokal dari penimpaan karena baru saja diedit di aplikasi.');
      } else if (remoteBiaya.length > 0) {
        const normalizedBiaya = remoteBiaya.map((row: any, idx: number) => normalizeBiayaRow(row, idx));
        db.set('keuangan_biaya', normalizedBiaya, { skipPush: true });
        db.set('BIAYA', normalizedBiaya, { skipPush: true });
        updatedCount++;
      } else {
        db.set('keuangan_biaya', [], { skipPush: true });
        db.set('BIAYA', [], { skipPush: true });
        updatedCount++;
      }
    }

    const allStudentsList = useStore.getState().students || [];
    const remoteTagihan = sheetMap.TAGIHAN || sheetMap.tagihan;
    if (Array.isArray(remoteTagihan)) {
      if (!forceOverride && this.isTableRecentlyEdited('TAGIHAN')) {
        console.info('[AutoSync] Melindungi data TAGIHAN lokal dari penimpaan karena baru saja diedit di aplikasi.');
      } else if (remoteTagihan.length > 0) {
        const normalizedTagihan = deduplicateTagihanList(remoteTagihan.map((row: any, idx: number) => normalizeTagihanRow(row, idx, allStudentsList)));
        db.set('keuangan_tagihan', normalizedTagihan, { skipPush: true });
        db.set('TAGIHAN', normalizedTagihan, { skipPush: true });
        updatedCount++;
      } else {
        db.set('keuangan_tagihan', [], { skipPush: true });
        db.set('TAGIHAN', [], { skipPush: true });
        updatedCount++;
      }
    }

    const remotePembayaran = sheetMap.PEMBAYARAN || sheetMap.pembayaran || sheetMap.INVOICE || sheetMap.invoice;
    if (Array.isArray(remotePembayaran)) {
      if (!forceOverride && this.isTableRecentlyEdited('PEMBAYARAN')) {
        console.info('[AutoSync] Melindungi data PEMBAYARAN lokal dari penimpaan karena baru saja diedit di aplikasi.');
      } else if (remotePembayaran.length > 0) {
        const normalizedPembayaran = deduplicatePembayaranList(remotePembayaran.map((row: any, idx: number) => normalizePembayaranRow(row, idx, allStudentsList)));
        db.set('keuangan_pembayaran', normalizedPembayaran, { skipPush: true });
        db.set('keuangan_invoices', normalizedPembayaran, { skipPush: true });
        db.set('PEMBAYARAN', normalizedPembayaran, { skipPush: true });
        updatedCount++;
      } else {
        db.set('keuangan_pembayaran', [], { skipPush: true });
        db.set('keuangan_invoices', [], { skipPush: true });
        db.set('PEMBAYARAN', [], { skipPush: true });
        updatedCount++;
      }
    }

    const remoteTabungan = sheetMap.TABUNGAN || sheetMap.tabungan;
    if (Array.isArray(remoteTabungan)) {
      if (!forceOverride && this.isTableRecentlyEdited('TABUNGAN')) {
        console.info('[AutoSync] Melindungi data TABUNGAN lokal dari penimpaan karena baru saja diedit di aplikasi.');
      } else if (remoteTabungan.length > 0) {
        const normalizedTabungan = deduplicateTabunganList(remoteTabungan.map((row: any, idx: number) => normalizeTabunganRow(row, idx, allStudentsList)));
        db.set('keuangan_tabungan', normalizedTabungan, { skipPush: true });
        db.set('TABUNGAN', normalizedTabungan, { skipPush: true });
        updatedCount++;
      } else {
        db.set('keuangan_tabungan', [], { skipPush: true });
        db.set('TABUNGAN', [], { skipPush: true });
        updatedCount++;
      }
    }

    if (remoteBiaya || remoteTagihan || remotePembayaran || remoteTabungan) {
      setTimeout(() => {
        try {
          window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_all', skipPush: true } }));
        } catch {}
      }, 50);
    }

    const remoteKas = sheetMap.KAS || sheetMap.kas;
    if (Array.isArray(remoteKas)) {
      const dedupedKas = deduplicateKasList(remoteKas);
      db.set('keuangan_kas', dedupedKas, { skipPush: true });
      db.set('KAS', dedupedKas, { skipPush: true });
      updatedCount++;
    }

    const remotePengeluaran = sheetMap.PENGELUARAN || sheetMap.pengeluaran;
    if (Array.isArray(remotePengeluaran)) {
      db.set('keuangan_pengeluaran', remotePengeluaran, { skipPush: true });
      updatedCount++;
    }

    // 10. SPMB & PENDAFTAR (100% Sumber dari Spreadsheet)
    const remoteSpmb = sheetMap.SPMB_PENDAFTAR || sheetMap.PENDAFTAR || sheetMap.spmb_pendaftar;
    if (Array.isArray(remoteSpmb)) {
      db.set('spmb_applicants', remoteSpmb, { skipPush: true });
      db.set('spmb_pendaftar', remoteSpmb, { skipPush: true });
      updatedCount++;
    }

    // 11. CBT & BANK SOAL (Sinkronisasi 2 Arah Penuh dengan Sheet BANK_SOAL & SOAL)
    const deletedBankIds = getDeletedBankSoalIdSet();
    const deletedSoalIds = getDeletedSoalIdSet();
    const isBankPurged = typeof window !== 'undefined' && (
      localStorage.getItem('bank_soal_purged_user_request_8_160') === 'true' ||
      localStorage.getItem('erp_bank_soal_wiped') === 'true'
    );

    const rawRemoteBankSoal = sheetMap.BANK_SOAL || sheetMap.bank_soal;
    const rawRemoteSoal = sheetMap.SOAL || sheetMap.soal;
    const remoteBankSoal = Array.isArray(rawRemoteBankSoal)
      ? rawRemoteBankSoal.filter((b: any) => !isBankSoalIdDeleted(b, deletedBankIds))
      : rawRemoteBankSoal;
    const remoteSoal = Array.isArray(rawRemoteSoal)
      ? rawRemoteSoal.filter((s: any) => !isSoalRowDeleted(s, deletedBankIds, deletedSoalIds))
      : rawRemoteSoal;

    // Kumpulkan butir soal per BankSoalID dari sheet SOAL
    const questionsByBankId = new Map<string, any[]>();
    if (Array.isArray(remoteSoal) && remoteSoal.length > 0) {
      remoteSoal.forEach((s: any) => {
        const bId = s.BankSoalID || s.bankSoalId || s.UjianID || s.ujianId || s.MAPEL_ID || s.mapelId;
        if (bId && !isBankSoalIdDeleted(bId, deletedBankIds)) {
          if (!questionsByBankId.has(bId)) questionsByBankId.set(bId, []);
          questionsByBankId.get(bId)!.push({
            id: Number(s.NomorSoal || s.nomor || questionsByBankId.get(bId)!.length + 1),
            SOAL_ID: s.SOAL_ID || s.DetailSoalID || s.id,
            DetailSoalID: s.DetailSoalID || s.SOAL_ID || s.id,
            pertanyaan: s.PERTANYAAN || s.Pertanyaan || s.pertanyaan || s.soal || '-',
            tipe: s.TIPE || s.TipeSoal || s.tipe || 'Pilihan Ganda',
            opsi: {
              a: s.PilihanA || s.opsiA || s.opsi?.a || s.a || '',
              b: s.PilihanB || s.opsiB || s.opsi?.b || s.b || '',
              c: s.PilihanC || s.opsiC || s.opsi?.c || s.c || '',
              d: s.PilihanD || s.opsiD || s.opsi?.d || s.d || '',
              e: s.PilihanE || s.opsiE || s.opsi?.e || s.e || ''
            },
            kunci: String(s.CorrectAnswer || s.KunciJawaban || s.kunci || s.Kunci || 'a').toLowerCase(),
            bobot: Number(s.BOBOT || s.Bobot || s.bobot || 5),
            pembahasan: s.PembahasanRasional || s.Pembahasan || s.pembahasan || '',
            gambar: s.GAMBAR_URL || s.Gambar || s.LinkGambar || s['Link Gambar'] || s.gambar || s.gambarUrl || s.imageUrl || ''
          });
        }
      });
    }

    const isCbtRecentlyEdited = 
      this.isTableRecentlyEdited('BANK_SOAL') || 
      this.isTableRecentlyEdited('SOAL') || 
      this.isTableRecentlyEdited('cbt_bank_soal') || 
      this.isTableRecentlyEdited('cbt_questions');

    if (isBankPurged) {
      db.set('cbt_questions', [], { skipPush: true });
      db.set('cbt_bank_soal', [], { skipPush: true });
      db.set('BANK_SOAL', [], { skipPush: true });
      db.set('bank_soal', [], { skipPush: true });
      db.set('cbt_exam_questions', [], { skipPush: true });
      db.set('soal', [], { skipPush: true });
      db.set('SOAL', [], { skipPush: true });
      updatedCount++;
    } else if (!forceOverride && isCbtRecentlyEdited) {
      // Data CBT sedang atau baru saja diedit secara lokal dan belum selesai antre push
    } else if (Array.isArray(remoteBankSoal) && remoteBankSoal.length > 0) {
      const nonDummyRemote = remoteBankSoal.filter((b: any) => !isDummyBankSoalPackage(b));
      const normalizedRemote = nonDummyRemote.map((b: any, idx: number) => {
        const id = b.id || b.BankSoalID || `BNK-${idx + 1}`;
        const mapel = b.mapel || b.Mapel || 'Mata Pelajaran';
        const rawKelas = String(b.kelas || b.Kelas || '4');
        const kelas = rawKelas.replace(/[A-Za-z]/g, '').trim() || '4';
        const kurikulum = b.kurikulum || b.Kurikulum || 'Kurikulum Merdeka';
        const guru = b.guru || b.Guru || 'Tim Guru';
        const kesulitan = b.kesulitan || b.Kesulitan || 'Sedang';
        const status = b.status || b.Status || 'Siap Digunakan';
        const updatedAt = b.updatedAt || b.UpdatedAt || new Date().toISOString().slice(0, 10);

        let soalList: any[] = [];
        if (Array.isArray(b.soalList)) {
          soalList = b.soalList;
        } else if (b.SoalJSON && typeof b.SoalJSON === 'string') {
          try {
            soalList = JSON.parse(b.SoalJSON);
          } catch {
            soalList = [];
          }
        }

        if (soalList.length === 0 && questionsByBankId.has(id)) {
          soalList = questionsByBankId.get(id) || [];
        }

        soalList = (soalList || []).filter(s => !isDummyQuestion(s));

        const jumlahSoal = soalList.length || Number(b.jumlahSoal || b.JumlahSoal || 0);
        const tipeSoal = b.tipeSoal || b.TipeSoal || `${jumlahSoal} Pilihan Ganda`;
        const topik = b.topik || b.Topik || b.Bab || b.bab || b.SubBab || b.subBab || b.temaModul || b.topikSubTugas || b.judulSubModul || '';
        const temaModul = b.temaModul || b.TemaModul || b.Bab || b.bab || '';
        const topikSubTugas = b.topikSubTugas || b.TopikSubTugas || b.SubBab || b.subBab || topik;
        const kodeSubTugas = b.kodeSubTugas || b.KodeSubTugas || b.singkatanDanJudul || b.kode || '';
        const silabusNo = b.silabusNo !== undefined ? Number(b.silabusNo) : (b.SilabusNo !== undefined ? Number(b.SilabusNo) : (b.no !== undefined ? Number(b.no) : (b.No !== undefined ? Number(b.No) : undefined)));
        const silabusId = b.silabusId || b.SilabusID || b.silabusKey || undefined;

        // Resolusi jenis asesmen akurat
        const idUpper = String(id).toUpperCase();
        const rawJenis = (b.jenisAsesmen || b.JenisAsesmen || b.jenisUjian || b.JenisUjian || b.tipeUjian || b.jenis || '').trim();
        const descText = `${temaModul} ${topik} ${kodeSubTugas}`.toLowerCase();
        let resolvedJenis = rawJenis;

        if (
          idUpper.includes('2210') ||
          idUpper.includes('HARIAN') ||
          idUpper.includes('-UH-') ||
          descText.includes('2210') ||
          descText.includes('harian') ||
          silabusNo === 2210 ||
          String(silabusNo) === '2210'
        ) {
          resolvedJenis = 'Sumatif Harian';
        } else if (!resolvedJenis || resolvedJenis === 'Sumatif Tengah Semester' || resolvedJenis === 'Sumatif Tengah Semester (STS)') {
          if (idUpper.includes('-SAS-') || idUpper.includes('-SAS') || descText.includes('sas') || descText.includes('akhir semester')) {
            resolvedJenis = 'Sumatif Akhir Semester (SAS)';
          } else if (idUpper.includes('-PAT-') || idUpper.includes('-SAT-') || descText.includes('pat') || descText.includes('sat')) {
            resolvedJenis = 'Penilaian Akhir Tahun (PAT / SAT)';
          } else if (idUpper.includes('-STS-') || idUpper.includes('-STS') || descText.includes('sts') || descText.includes('tengah semester')) {
            resolvedJenis = 'Sumatif Tengah Semester (STS)';
          } else if (/^\d+$/.test(String(id).trim()) || idUpper.includes('SILABUS') || silabusNo) {
            resolvedJenis = 'Sumatif Harian';
          } else {
            resolvedJenis = rawJenis || 'Sumatif Harian';
          }
        }

        const durasi = Number(b.durasi || b.Durasi || b.durasiMenit || 30) || 30;

        return {
          id,
          BankSoalID: id,
          mapel,
          Mapel: mapel,
          kelas,
          Kelas: kelas,
          kurikulum,
          Kurikulum: kurikulum,
          guru,
          Guru: guru,
          jumlahSoal,
          JumlahSoal: jumlahSoal,
          tipeSoal,
          TipeSoal: tipeSoal,
          kesulitan,
          Kesulitan: kesulitan,
          status,
          Status: status,
          updatedAt,
          UpdatedAt: updatedAt,
          topik,
          Topik: topik,
          temaModul,
          TemaModul: temaModul,
          topikSubTugas,
          TopikSubTugas: topikSubTugas,
          silabusNo,
          SilabusNo: silabusNo,
          silabusId,
          SilabusID: silabusId,
          kodeSubTugas,
          KodeSubTugas: kodeSubTugas,
          jenisAsesmen: resolvedJenis,
          JenisAsesmen: resolvedJenis,
          jenisUjian: resolvedJenis,
          JenisUjian: resolvedJenis,
          durasi: durasi,
          Durasi: durasi,
          durasiMenit: durasi,
          soalList,
          SoalJSON: typeof b.soalList === 'object' ? JSON.stringify(soalList) : (b.SoalJSON || JSON.stringify(soalList))
        };
      });

      // 100% Sumber dari Spreadsheet: gunakan hasil remote secara murni tanpa menggabungkan paket lokal lama
      const combinedBank = deduplicateBankSoalPackages(normalizedRemote);

      db.set('cbt_questions', combinedBank, { skipPush: true });
      db.set('cbt_bank_soal', combinedBank, { skipPush: true });
      db.set('BANK_SOAL', combinedBank, { skipPush: true });
      db.set('bank_soal', combinedBank, { skipPush: true });

      // Ekstrak dan sinkronkan juga butir soal individual ke cbt_exam_questions & soal
      const flatQuestions: any[] = [];
      combinedBank.forEach((pkg: any) => {
        if (Array.isArray(pkg.soalList)) {
          pkg.soalList.forEach((q: any, qIdx: number) => {
            flatQuestions.push({
              id: `${pkg.id}_${q.id || qIdx + 1}`,
              DetailSoalID: `${pkg.id}_${q.id || qIdx + 1}`,
              BankSoalID: pkg.id,
              bankSoalId: pkg.id,
              NomorSoal: q.id || qIdx + 1,
              nomor: q.id || qIdx + 1,
              pertanyaan: q.pertanyaan || '',
              Pertanyaan: q.pertanyaan || '',
              soal: q.pertanyaan || '',
              tipe: q.tipe || 'Pilihan Ganda',
              TipeSoal: q.tipe || 'Pilihan Ganda',
              opsiA: q.opsi?.a || (q as any).opsiA || '',
              PilihanA: q.opsi?.a || (q as any).opsiA || '',
              opsiB: q.opsi?.b || (q as any).opsiB || '',
              PilihanB: q.opsi?.b || (q as any).opsiB || '',
              opsiC: q.opsi?.c || (q as any).opsiC || '',
              PilihanC: q.opsi?.c || (q as any).opsiC || '',
              opsiD: q.opsi?.d || (q as any).opsiD || '',
              PilihanD: q.opsi?.d || (q as any).opsiD || '',
              opsiE: q.opsi?.e || (q as any).opsiE || '',
              PilihanE: q.opsi?.e || (q as any).opsiE || '',
              kunci: String(q.kunci || 'a').toLowerCase(),
              KunciJawaban: String(q.kunci || 'a').toLowerCase(),
              bobot: q.bobot || 5,
              Bobot: q.bobot || 5,
              pembahasan: q.pembahasan || '',
              PembahasanRasional: q.pembahasan || ''
            });
          });
        }
      });
      if (flatQuestions.length > 0) {
        db.set('cbt_exam_questions', flatQuestions, { skipPush: true });
        db.set('soal', flatQuestions, { skipPush: true });
        db.set('SOAL', flatQuestions, { skipPush: true });
      }

      updatedCount++;
    } else {
      // Remote sheet BANK_SOAL kosong: selaraskan DB memori dengan kondisi aktual Spreadsheet
      const isExplicitEmptyInSheet = Array.isArray(remoteBankSoal) && remoteBankSoal.length === 0;

      if (isExplicitEmptyInSheet && (forceOverride || !isCbtRecentlyEdited)) {
        console.info('[AutoSync] Sheet BANK_SOAL di Spreadsheet kosong. Mengosongkan data Bank Soal lokal agar selaras.');
        db.set('cbt_questions', [], { skipPush: true });
        db.set('cbt_bank_soal', [], { skipPush: true });
        db.set('BANK_SOAL', [], { skipPush: true });
        db.set('bank_soal', [], { skipPush: true });
        db.set('cbt_exam_questions', [], { skipPush: true });
        db.set('soal', [], { skipPush: true });
        db.set('SOAL', [], { skipPush: true });
        db.set('soal_penugasan_master', [], { skipPush: true });
        updatedCount++;
      }
    }

    const isSchedulesManuallyWiped = typeof window !== 'undefined' && localStorage.getItem('erp_schedules_manually_wiped') === 'true';
    const isUjianRecentlyEdited =
      this.isTableRecentlyEdited('UJIAN') ||
      this.isTableRecentlyEdited('CBT_UJIAN') ||
      this.isTableRecentlyEdited('JADWAL_UJIAN') ||
      this.isTableRecentlyEdited('ujian_cbt');

    const deletedUjianIds = getDeletedUjianIdSet();
    const hasRemoteUjianSheet = Array.isArray(sheetMap.JADWAL_UJIAN) || Array.isArray(sheetMap.jadwal_ujian) || Array.isArray(sheetMap.UJIAN) || Array.isArray(sheetMap.CBT_UJIAN) || Array.isArray(sheetMap.ujian);
    const remoteUjian = [
      ...(Array.isArray(sheetMap.JADWAL_UJIAN) ? sheetMap.JADWAL_UJIAN : (Array.isArray(sheetMap.jadwal_ujian) ? sheetMap.jadwal_ujian : [])),
      ...(Array.isArray(sheetMap.UJIAN) ? sheetMap.UJIAN : (Array.isArray(sheetMap.CBT_UJIAN) ? sheetMap.CBT_UJIAN : (Array.isArray(sheetMap.ujian) ? sheetMap.ujian : [])))
    ].filter((u: any) => !isUjianRowDeleted(u, deletedUjianIds));
    if (isSchedulesManuallyWiped) {
      db.set('cbt_exams', [], { skipPush: true });
      db.set('ujian_cbt', [], { skipPush: true });
      db.set('cbt_schedules', [], { skipPush: true });
      db.set('jadwal_ujian', [], { skipPush: true });
      db.set('cbt_tokens', [], { skipPush: true });
      db.set('cbt_token_history', [], { skipPush: true });
    } else if (!forceOverride && isUjianRecentlyEdited) {
      // Tahan pull UJIAN sementara agar sesi yang baru dihapus/diubah lokal tidak hidup kembali sebelum sinkron selesai
    } else if (remoteUjian.length > 0) {
      const mergedUjian = deduplicateUjianSessions(remoteUjian).map((u: any) => {
        const bankId = u.bankSoalId || u.BankSoalID || '';
        return {
          ...u,
          bankSoalId: bankId,
          BankSoalID: bankId
        };
      });

      db.set('cbt_exams', mergedUjian, { skipPush: true });
      db.set('ujian_cbt', mergedUjian, { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'ujian_cbt', skipPush: true } }));
      updatedCount++;
    } else if (hasRemoteUjianSheet && remoteUjian.length === 0) {
      db.set('cbt_exams', [], { skipPush: true });
      db.set('ujian_cbt', [], { skipPush: true });
      db.set('cbt_schedules', [], { skipPush: true });
      db.set('jadwal_ujian', [], { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'ujian_cbt', skipPush: true } }));
      updatedCount++;
    }

    const remoteTokenRaw = sheetMap.TOKEN || sheetMap.CBT_TOKEN || sheetMap.token || sheetMap.cbt_token;
    const remoteToken = Array.isArray(remoteTokenRaw)
      ? remoteTokenRaw.filter((t: any) => !isTokenRowDeleted(t, deletedUjianIds))
      : undefined;
    if (!isSchedulesManuallyWiped && (forceOverride || !isUjianRecentlyEdited) && Array.isArray(remoteToken)) {
      const normalizedToken = remoteToken.length > 0 ? deduplicateTokens(remoteToken) : [];
      db.set('cbt_tokens', normalizedToken, { skipPush: true });
      db.set('cbt_token_history', normalizedToken, { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_token_history', skipPush: true } }));
      updatedCount++;
    }

    if (!isBankPurged && (forceOverride || !isCbtRecentlyEdited) && Array.isArray(remoteSoal)) {
      if (remoteSoal.length > 0) {
        db.set('cbt_exam_questions', remoteSoal, { skipPush: true });
        db.set('soal', remoteSoal, { skipPush: true });
        db.set('SOAL', remoteSoal, { skipPush: true });
        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_questions', skipPush: true } }));
        updatedCount++;
      } else {
        db.set('cbt_exam_questions', [], { skipPush: true });
        db.set('soal', [], { skipPush: true });
        db.set('SOAL', [], { skipPush: true });
        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_questions', skipPush: true } }));
        updatedCount++;
      }
    }

    const remoteJawaban = sheetMap.JAWABAN || sheetMap.jawaban;
    if (Array.isArray(remoteJawaban)) {
      db.set('cbt_answers', remoteJawaban, { skipPush: true });
      db.set('jawaban_ujian', remoteJawaban, { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_answers', skipPush: true } }));
      updatedCount++;
    }

    const remoteDraftJawaban = sheetMap.DRAFT_JAWABAN || sheetMap.draft_jawaban;
    if (Array.isArray(remoteDraftJawaban)) {
      db.set('exam_drafts', remoteDraftJawaban, { skipPush: true });
      db.set('cbt_draft_answers', remoteDraftJawaban, { skipPush: true });
      updatedCount++;
    }

    const remoteLogUjian = sheetMap.LOG_UJIAN || sheetMap.log_ujian;
    if (Array.isArray(remoteLogUjian)) {
      const logMap = new Map<string, any>();
      const nowLogTs = Date.now();
      const localLogs = (db.get('exam_logs') as any[]) || [];
      localLogs.forEach((l: any) => {
        const status = String(l?.Status || l?.status || '').trim().toUpperCase();
        const ts = new Date(l?.Waktu || l?.waktu || l?.createdAt || 0).getTime();
        if (status === 'SELESAI' && ts && nowLogTs - ts <= 30 * 60 * 1000) {
          const uId = String(l.UjianID || l.ujianId || '-').trim().toLowerCase();
          const nisn = String(l.NISN || l.nisn || l.SiswaID || l.NamaSiswa || '').replace(/^'+/, '').trim().toLowerCase();
          logMap.set(`${uId}::${nisn}::SELESAI`, l);
        }
      });
      remoteLogUjian.forEach((l: any) => {
        const uId = String(l.UjianID || l.ujianId || '-').trim().toLowerCase();
        const nisn = String(l.NISN || l.nisn || l.SiswaID || l.NamaSiswa || '').replace(/^'+/, '').trim().toLowerCase();
        const status = String(l.Status || l.status || 'SELESAI').trim().toUpperCase();
        const key = status === 'SELESAI'
          ? `${uId}::${nisn}::SELESAI`
          : `${uId}::${nisn}::${status}::${String(l.LogUjianID || l.id || logMap.size)}`;
        logMap.set(key, l);
      });
      const dedupedLogs = Array.from(logMap.values());
      db.set('exam_logs', dedupedLogs, { skipPush: true });
      db.set('cbt_proktor_logs', dedupedLogs, { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'exam_logs', skipPush: true } }));
      updatedCount++;
    }

    const remoteHasilUjian = sheetMap.HASIL_UJIAN || sheetMap.hasil_ujian;
    if (Array.isArray(remoteHasilUjian)) {
      const mergedHasilUjian = mergeRemoteWithLocalCbtResults(remoteHasilUjian);
      db.set('cbt_results', mergedHasilUjian, { skipPush: true });
      db.set('cbt_exam_results', mergedHasilUjian, { skipPush: true });
      db.set('hasil_ujian', mergedHasilUjian, { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_results', skipPush: true } }));
      updatedCount++;
    }

    const remoteRaporPendidikan = sheetMap.RAPOR_PENDIDIKAN || sheetMap.rapor_pendidikan;
    if (Array.isArray(remoteRaporPendidikan) && remoteRaporPendidikan.length > 0) {
      const normalizedRapor = remoteRaporPendidikan.map((r: any, idx: number) => {
        let indikatorList = [];
        try {
          if (r.IndikatorJSON) {
            indikatorList = typeof r.IndikatorJSON === 'string' ? JSON.parse(r.IndikatorJSON) : r.IndikatorJSON;
          } else if (r.indikatorList) {
            indikatorList = typeof r.indikatorList === 'string' ? JSON.parse(r.indikatorList) : r.indikatorList;
          }
        } catch {}

        return {
          id: String(r.DimensiID || r.id || `dim-${idx + 1}`),
          tahun: String(r.Tahun || r.tahun || '2026/2027'),
          kode: String(r.Kode || r.kode || 'A.1'),
          nama: String(r.NamaDimensi || r.nama || 'Dimensi Mutu'),
          skor: Number(r.Skor || r.skor || 0),
          delta: Number(r.Delta || r.delta || 0),
          kategori: String(r.Kategori || r.kategori || 'Cakap'),
          color: String(r.Warna || r.color || 'emerald'),
          deskripsi: String(r.Deskripsi || r.deskripsi || ''),
          nasionalAvg: Number(r.RataNasional || r.nasionalAvg || 0),
          kabupatenAvg: Number(r.RataKabupaten || r.kabupatenAvg || 0),
          rekomendasiBenahi: String(r.RekomendasiBenahi || r.rekomendasiBenahi || ''),
          indikatorList
        };
      });
      db.set('rapor_pendidikan_list', normalizedRapor, { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'rapor_pendidikan_list' } }));
      updatedCount++;
    } else if (Array.isArray(remoteRaporPendidikan) && remoteRaporPendidikan.length === 0) {
      db.set('rapor_pendidikan_list', [], { skipPush: true });
      updatedCount++;
    }

    // 12. BK, PERPUS, SARPRAS, DOKUMEN & LAINNYA
    const remoteBimbingan = sheetMap.BIMBINGAN || sheetMap.bimbingan;
    if (Array.isArray(remoteBimbingan)) {
      db.set('bk_counselings', remoteBimbingan, { skipPush: true });
      db.set('bimbingan', remoteBimbingan, { skipPush: true });
      updatedCount++;
    }

    const remotePelanggaran = sheetMap.PELANGGARAN || sheetMap.pelanggaran;
    if (Array.isArray(remotePelanggaran)) {
      db.set('bk_violations', remotePelanggaran, { skipPush: true });
      updatedCount++;
    }

    const remoteBuku = sheetMap.BUKU || sheetMap.buku;
    if (Array.isArray(remoteBuku)) {
      db.set('perpus_buku', remoteBuku, { skipPush: true });
      db.set('library_books', remoteBuku, { skipPush: true });
      updatedCount++;
    }

    const remoteBarang = sheetMap.BARANG || sheetMap.barang;
    if (Array.isArray(remoteBarang)) {
      db.set('sarpras_items', remoteBarang, { skipPush: true });
      db.set('barang', remoteBarang, { skipPush: true });
      updatedCount++;
    }

    const remoteArsip = sheetMap.ARSIP || sheetMap.arsip || sheetMap.DOKUMEN || sheetMap.dokumen;
    if (Array.isArray(remoteArsip)) {
      db.set('archived_documents', remoteArsip, { skipPush: true });
      db.set('arsip', remoteArsip, { skipPush: true });
      updatedCount++;
    }

    const remotePengumuman = sheetMap.PENGUMUMAN || sheetMap.pengumuman || sheetMap.NOTIFIKASI || sheetMap.notifikasi;
    if (Array.isArray(remotePengumuman)) {
      db.set('pengumuman', remotePengumuman, { skipPush: true });
      updatedCount++;
    }

    const remoteAuditLog = sheetMap.LOGS || sheetMap.AUDIT_LOG || sheetMap.ACTIVITY_LOGS || sheetMap.logs || sheetMap.audit_log;
    if (Array.isArray(remoteAuditLog)) {
      db.set('activity_logs', remoteAuditLog, { skipPush: true });
      db.set('audit_logs', remoteAuditLog, { skipPush: true });
      if (remoteAuditLog.length === 0 && typeof window !== 'undefined') {
        try { localStorage.removeItem('audit_logs'); } catch {}
      }
      updatedCount++;
    }

    const remoteSuratMasuk = sheetMap.SURAT_MASUK || sheetMap.surat_masuk;
    if (Array.isArray(remoteSuratMasuk)) {
      db.set('letters_incoming', remoteSuratMasuk, { skipPush: true });
      updatedCount++;
    }

    const remoteSuratKeluar = sheetMap.SURAT_KELUAR || sheetMap.surat_keluar;
    if (Array.isArray(remoteSuratKeluar)) {
      db.set('letters_outgoing', remoteSuratKeluar, { skipPush: true });
      updatedCount++;
    }

    const remoteEkskul = sheetMap.EKSKUL || sheetMap.ekskul;
    if (Array.isArray(remoteEkskul)) {
      db.set('ekskul_list', remoteEkskul, { skipPush: true });
      updatedCount++;
    }

    const remoteMading = sheetMap.MADING_BERITA || sheetMap.mading_berita;
    if (Array.isArray(remoteMading)) {
      db.set('mading_articles', remoteMading, { skipPush: true });
      updatedCount++;
    }

    // 12b. TUGAS & PENGUMPULAN TUGAS
    const remoteTugas = sheetMap.TUGAS || sheetMap.tugas;
    if (Array.isArray(remoteTugas) && remoteTugas.length > 0) {
      const formattedTugas = remoteTugas.map((t: any) => ({
        id: t.TugasID || t.id || `TGS-${Math.floor(1000 + Math.random() * 9000)}`,
        judul: t.Judul || t.judul || 'Tugas KBM',
        mapel: t.Mapel || t.mapel || 'Umum',
        kelas: t.Kelas || t.kelas || '4A',
        tingkatKelas: t.tingkatKelas || (t.Kelas ? `Kelas ${String(t.Kelas).replace(/\D/g, '') || t.Kelas}` : 'Kelas 4'),
        guru: t.Guru || t.guru || 'Tim Guru',
        tenggat: t.Tenggat || t.tenggat || new Date().toISOString().slice(0, 10),
        kategori: t.Kategori || t.kategori || 'Kuis Pilihan Ganda (Auto-Grading)',
        deskripsi: t.Petunjuk || t.deskripsi || '',
        kumpul: Number(t.Kumpul || t.kumpul || 0),
        totalSiswa: Number(t.TotalSiswa || t.totalSiswa || 0),
        status: t.Status || t.status || 'Aktif Mengumpulkan',
        avg: Number(t.NilaiRataRata || t.avg || 0),
        createdAt: t.CreatedAt || t.createdAt || new Date().toISOString().slice(0, 10),
        soalList: t.soalList || []
      }));
      db.set('tugas_kbm', formattedTugas, { skipPush: true });
      db.set('assignments', formattedTugas, { skipPush: true });
      updatedCount++;
    } else if (Array.isArray(remoteTugas) && remoteTugas.length === 0) {
      db.set('tugas_kbm', [], { skipPush: true });
      db.set('assignments', [], { skipPush: true });
      updatedCount++;
    }

    const remotePengumpulan = sheetMap.PENGUMPULAN_TUGAS || sheetMap.pengumpulan_tugas;
    if (Array.isArray(remotePengumpulan) && remotePengumpulan.length > 0) {
      const formattedSubs = remotePengumpulan.map((p: any) => ({
        tugasId: p.TugasID || p.tugasId || '',
        studentId: p.SiswaID || p.studentId || '',
        studentName: p.NamaSiswa || p.studentName || 'Siswa',
        nisn: p.NISN || p.nisn || '-',
        kelas: p.Kelas || p.kelas || '',
        status: p.Status || p.status || 'Belum Mengumpulkan',
        nilai: p.Nilai !== undefined && p.Nilai !== '' && p.Nilai !== null ? Number(p.Nilai) : null,
        catatanGuru: p.CatatanGuru || p.catatanGuru || '',
        submittedAt: p.WaktuKumpul || p.submittedAt || ''
      }));
      db.set('hasil_tugas_kbm', formattedSubs, { skipPush: true });
      db.set('assignment_submissions', formattedSubs, { skipPush: true });
      updatedCount++;
    } else if (Array.isArray(remotePengumpulan) && remotePengumpulan.length === 0) {
      db.set('hasil_tugas_kbm', [], { skipPush: true });
      db.set('assignment_submissions', [], { skipPush: true });
      updatedCount++;
    }

    // 13. MASTER SILABUS & KURIKULUM MODUL DARI GOOGLE SPREADSHEET (100% Murni Remote)
    const remoteSilabus = sheetMap.MASTER_SILABUS || sheetMap.master_silabus;
    if (Array.isArray(remoteSilabus) && remoteSilabus.length > 0) {
      const validation = validateMasterSilabusSchema(remoteSilabus);
      if (validation.validatedData && validation.validatedData.length > 0) {
        db.set('master_silabus', validation.validatedData, { skipPush: true });
        updatedCount++;
      }
    } else if (Array.isArray(remoteSilabus) && remoteSilabus.length === 0) {
      db.set('master_silabus', [], { skipPush: true });
      updatedCount++;
    }

    const remoteKurikulum = sheetMap.KURIKULUM_MODUL || sheetMap.kurikulum_modul;
    if (Array.isArray(remoteKurikulum) && remoteKurikulum.length > 0) {
      // Validasi skema 11 kolom: id, noModul, kodeModul, judulModul, kodeMapel, NamaMapel, Jenjang, kelas, semester, Unit, materiPokok
      const validation = validateKurikulumModulSchema(remoteKurikulum);
      if (validation.validatedData && validation.validatedData.length > 0) {
        db.set('kurikulum_modul', validation.validatedData, { skipPush: true });
        updatedCount++;
      }
    } else if (Array.isArray(remoteKurikulum) && remoteKurikulum.length === 0) {
      db.set('kurikulum_modul', [], { skipPush: true });
      updatedCount++;
    }

    // 14. SHEET OPERASIONAL, LAYANAN, BANTUAN SOSIAL & REKAP TERPADU YANG BELUM TERTARIK
    const directSheetPulls: Array<{ sheetKeys: string[]; dbKeys: string[] }> = [
      { sheetKeys: ['PIP', 'pip'], dbKeys: ['keuangan_pip_kjp_cair'] },
      { sheetKeys: ['SANTUNAN_LOG', 'santunan_log'], dbKeys: ['santunan_log'] },
      { sheetKeys: ['ABSENSI_GURU', 'absensi_guru'], dbKeys: ['absensi_guru', 'teacher_attendances'] },
      { sheetKeys: ['HARI_LIBUR', 'hari_libur'], dbKeys: ['hari_libur', 'academic_holidays'] },
      { sheetKeys: ['PERIZINAN', 'perizinan'], dbKeys: ['perizinan_siswa', 'perizinan', 'permissions'] },
      { sheetKeys: ['PEMINJAMAN', 'peminjaman'], dbKeys: ['perpus_pinjam', 'library_borrowings'] },
      { sheetKeys: ['EKSKUL_ANGGOTA', 'ekskul_anggota'], dbKeys: ['ekskul_members'] },
      { sheetKeys: ['PRESTASI_SISWA', 'prestasi_siswa'], dbKeys: ['ekskul_prestasi', 'student_achievements'] },
      { sheetKeys: ['UKS_REKAM_MEDIS', 'UKS', 'uks_rekam_medis', 'uks'], dbKeys: ['uks_rekam_medis'] },
      { sheetKeys: ['UKS_STOK_OBAT', 'uks_stok_obat'], dbKeys: ['uks_stok_obat'] },
      { sheetKeys: ['UKS_RUJUKAN_PUSKESMAS', 'uks_rujukan_puskesmas'], dbKeys: ['uks_rujukan_puskesmas'] },
      { sheetKeys: ['KOPERASI', 'koperasi'], dbKeys: ['koperasi'] },
      { sheetKeys: ['KANTIN', 'kantin'], dbKeys: ['kantin'] },
      { sheetKeys: ['RAPAT', 'rapat'], dbKeys: ['manajemen_rapat'] },
      { sheetKeys: ['SURAT_PENGAJUAN', 'surat_pengajuan'], dbKeys: ['surat_pengajuan'] },
      { sheetKeys: ['PENGADUAN', 'pengaduan'], dbKeys: ['pengaduan'] },
      { sheetKeys: ['DONASI_WAKAF', 'donasi_wakaf'], dbKeys: ['donasi_wakaf'] },
      { sheetKeys: ['ANTRIAN', 'antrian'], dbKeys: ['antrian'] },
      { sheetKeys: ['YATIM_PIATU', 'yatim_piatu'], dbKeys: ['yatim_piatu'] },
      { sheetKeys: ['REKAP_SISWA_KELURAHAN', 'rekap_siswa_kelurahan'], dbKeys: ['rekap_siswa_kelurahan'] },
      { sheetKeys: ['DAPODIK_VALIDASI', 'dapodik_validasi'], dbKeys: ['dapodik_validations'] },
      { sheetKeys: ['PIKET_GURU', 'piket_guru'], dbKeys: ['piket_guru'] },
      { sheetKeys: ['PIKET_SISWA', 'piket_siswa'], dbKeys: ['piket_siswa'] },
      { sheetKeys: ['BUKU_TAMU_GERBANG', 'buku_tamu_gerbang'], dbKeys: ['buku_tamu_gerbang'] },
      { sheetKeys: ['ORANG_TUA', 'orang_tua'], dbKeys: ['orang_tua'] },
      { sheetKeys: ['KOKURIKULER', 'kokurikuler'], dbKeys: ['kokurikuler'] },
      { sheetKeys: ['EKSKUL_JADWAL', 'ekskul_jadwal'], dbKeys: ['ekskul_jadwal'] },
      { sheetKeys: ['ELEARNING_KUIS', 'elearning_kuis'], dbKeys: ['elearning_kuis'] },
      { sheetKeys: ['JENIS_UJIAN', 'jenis_ujian'], dbKeys: ['jenis_ujian'] },
      { sheetKeys: ['ALAT_POLLING', 'alat_polling'], dbKeys: ['alat_polling'] },
      { sheetKeys: ['TURNAMEN_EDUKATIF', 'turnamen_edukatif'], dbKeys: ['turnamen_edukatif'] },
      { sheetKeys: ['KAHOOT_LIVE', 'kahoot_live'], dbKeys: ['kahoot_live'] },
      { sheetKeys: ['GAME_EDUKATIF_SKOR', 'game_edukatif_skor'], dbKeys: ['game_edukatif_skor'] },
      { sheetKeys: ['MPLS', 'mpls'], dbKeys: ['mpls'] },
      { sheetKeys: ['BIMBINGAN', 'bimbingan'], dbKeys: ['bk_counselings'] },
      { sheetKeys: ['PELANGGARAN', 'pelanggaran'], dbKeys: ['bk_violations'] },
      { sheetKeys: ['TATA_TERTIB', 'tata_tertib'], dbKeys: ['tata_tertib'] },
      { sheetKeys: ['KARTU_POIN_SISWA', 'kartu_poin_siswa'], dbKeys: ['kartu_poin_siswa'] },
      { sheetKeys: ['PENGUMUMAN_KELUARGA', 'pengumuman_keluarga'], dbKeys: ['pengumuman_keluarga'] },
      { sheetKeys: ['CATATAN_KHUSUS_SISWA', 'catatan_khusus_siswa'], dbKeys: ['catatan_khusus_siswa'] },
      { sheetKeys: ['MONITORING_SUPERVISI', 'monitoring_supervisi'], dbKeys: ['monitoring_supervisi'] },
      { sheetKeys: ['PENJAMINAN_MUTU', 'penjaminan_mutu'], dbKeys: ['penjaminan_mutu'] },
      { sheetKeys: ['PENJAMINAN_MUTU_AUDIT', 'penjaminan_mutu_audit'], dbKeys: ['penjaminan_mutu_audit'] },
      { sheetKeys: ['AKREDITASI', 'akreditasi'], dbKeys: ['akreditasi'] },
      { sheetKeys: ['ORGANISASI_SISWA', 'organisasi_siswa'], dbKeys: ['organisasi_siswa'] },
      { sheetKeys: ['PROGRAM_KERJA_OSIS', 'program_kerja_osis'], dbKeys: ['program_kerja_osis'] },
      { sheetKeys: ['E_VOTING', 'e_voting'], dbKeys: ['osis_paslon'] },
      { sheetKeys: ['KOMITE_SEKOLAH', 'komite_sekolah'], dbKeys: ['komite_sekolah'] },
      { sheetKeys: ['KOMITE_ASPIRASI', 'komite_aspirasi'], dbKeys: ['komite_aspirasi'] },
      { sheetKeys: ['RAPAT_PRESENSI', 'rapat_presensi'], dbKeys: ['rapat_presensi'] },
      { sheetKeys: ['ANTRIAN_LOKET', 'antrian_loket'], dbKeys: ['antrian_loket'] },
      { sheetKeys: ['UKS_PEMERIKSAAN_FASILITAS', 'uks_pemeriksaan_fasilitas'], dbKeys: ['uks_pemeriksaan_fasilitas'] },
      { sheetKeys: ['KOPERASI_KATALOG', 'koperasi_katalog'], dbKeys: ['koperasi_katalog'] },
      { sheetKeys: ['KOPERASI_SIMPAN_PINJAM', 'koperasi_simpan_pinjam'], dbKeys: ['koperasi_simpan_pinjam'] },
      { sheetKeys: ['KANTIN_MENU', 'kantin_menu'], dbKeys: ['kantin_menu'] },
      { sheetKeys: ['SARPRAS_RUANGAN', 'sarpras_ruangan'], dbKeys: ['ruangan_aset', 'sarpras_ruangan'] },
      { sheetKeys: ['SARPRAS_USULAN', 'sarpras_usulan'], dbKeys: ['sarpras_usulan'] },
      { sheetKeys: ['SARPRAS_PEMERIKSAAN', 'sarpras_pemeriksaan'], dbKeys: ['sarpras_pemeriksaan'] },
      { sheetKeys: ['SARPRAS_PENGADAAN', 'sarpras_pengadaan'], dbKeys: ['sarpras_pengadaan'] },
      { sheetKeys: ['PERPUS_PERMINTAAN', 'perpus_permintaan'], dbKeys: ['perpus_permintaan'] },
      { sheetKeys: ['BUKU_DIGITAL', 'buku_digital'], dbKeys: ['buku_digital'] },
      { sheetKeys: ['PERPUS_ANGGOTA', 'perpus_anggota'], dbKeys: ['perpus_anggota'] },
      { sheetKeys: ['KODE_DDC', 'kode_ddc'], dbKeys: ['kode_ddc'] },
      { sheetKeys: ['PENGUNJUNG_PERPUS', 'pengunjung_perpus'], dbKeys: ['pengunjung_perpus'] },
      { sheetKeys: ['DENDA', 'denda'], dbKeys: ['library_fines'] },
      { sheetKeys: ['E_MONEY', 'e_money'], dbKeys: ['keuangan_emoney', 'e_money'] },
      { sheetKeys: ['RKAS', 'rkas'], dbKeys: ['keuangan_rkas'] },
      { sheetKeys: ['PENDAPATAN', 'pendapatan'], dbKeys: ['keuangan_pendapatan'] },
      { sheetKeys: ['HONORARIUM', 'honorarium'], dbKeys: ['keuangan_honorarium'] },
      { sheetKeys: ['BERKAS_KEUANGAN', 'berkas_keuangan'], dbKeys: ['keuangan_berkas'] },
      { sheetKeys: ['TEMPLATE_SURAT', 'template_surat'], dbKeys: ['template_surat'] },
      { sheetKeys: ['GURU_ARSIP', 'guru_arsip'], dbKeys: ['guru_arsip'] },
      { sheetKeys: ['GURU_WALI', 'guru_wali'], dbKeys: ['guru_wali'] },
      { sheetKeys: ['STRUKTUR_ORGANISASI', 'struktur_organisasi'], dbKeys: ['struktur_organisasi'] },
      { sheetKeys: ['BEL_SEKOLAH', 'bel_sekolah'], dbKeys: ['bel_sekolah'] },
      { sheetKeys: ['WEB_DOWNLOADS', 'web_downloads'], dbKeys: ['web_downloads', 'unduhan'] },
      { sheetKeys: ['WEB_GALLERY', 'web_gallery'], dbKeys: ['web_gallery', 'galeri'] },
      { sheetKeys: ['WEB_FAQ', 'web_faq'], dbKeys: ['web_faq'] },
      { sheetKeys: ['KALENDER_KEGIATAN', 'kalender_kegiatan'], dbKeys: ['kalender_kegiatan'] },
      { sheetKeys: ['BACKUP_LOG', 'backup_log'], dbKeys: ['backup_logs'] },
      { sheetKeys: ['RIWAYAT_GENERATOR', 'riwayat_generator'], dbKeys: ['riwayat_generator', 'RIWAYAT_GENERATOR'] },
      { sheetKeys: ['Penilaian_Non_Dapodik', 'PENILAIAN_NON_DAPODIK', 'penilaian_non_dapodik'], dbKeys: ['penilaian_non_dapodik', 'Penilaian_Non_Dapodik'] },
      { sheetKeys: ['PENGAJUAN_EDIT_BIODATA', 'pengajuan_edit_biodata'], dbKeys: ['pengajuan_edit_biodata'] },
      { sheetKeys: ['KELULUSAN', 'kelulusan'], dbKeys: ['academic_graduations', 'kelulusan'] }
    ];

    directSheetPulls.forEach(({ sheetKeys, dbKeys }) => {
      for (const sKey of sheetKeys) {
        const remoteRows = sheetMap[sKey];
        if (Array.isArray(remoteRows)) {
          dbKeys.forEach((k) => db.set(k, remoteRows, { skipPush: true }));
          updatedCount++;
          break;
        }
      }
    });

    // 15. KENAIKAN_KELAS: Pull dari Spreadsheet atau auto-generate dari TahunMasuk Sheet SISWA bila masih kosong
    const remoteKenaikanKelas = sheetMap.KENAIKAN_KELAS || sheetMap.kenaikan_kelas;
    const activeTaSetting = useStore.getState().settings?.tahunPelajaran || '2026/2027';
    if (Array.isArray(remoteKenaikanKelas) && remoteKenaikanKelas.length > 0) {
      const sanitized = allStudentsList.length > 0
        ? generateKenaikanKelasFromStudents(allStudentsList, activeTaSetting, remoteKenaikanKelas).records
        : remoteKenaikanKelas;
      db.set('academic_promotions', sanitized, { skipPush: true });
      db.set('kenaikan_kelas', sanitized, { skipPush: true });
      updatedCount++;
    } else if (allStudentsList.length > 0) {
      const existingPromos = db.get<any>('academic_promotions') || db.get<any>('kenaikan_kelas') || [];
      const { records } = generateKenaikanKelasFromStudents(allStudentsList, activeTaSetting, existingPromos);
      if (records.length > 0) {
        db.set('academic_promotions', records, { skipPush: true });
        db.set('kenaikan_kelas', records, { skipPush: true });
        updatedCount++;
      }
    }

    if (updatedCount > 0 && typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'all', skipPush: true } }));
        window.dispatchEvent(new CustomEvent('academic-semester-changed'));
        window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { updatedCount } }));
      } catch {}
    }

    return updatedCount;
  }

  /**
   * Utilitas Validasi Skema Data MASTER_SILABUS sebelum sinkronisasi
   * Header resmi: id, no, kodeJenjang, Jenjang, kelas, semester, kodeMapel, NamaMapel, noModul, temaModul, subKe, kodeSubTugas, topikSubTugas, status, keterangan
   */
  public validateMasterSilabus(data?: any[]): MasterSilabusValidationResult {
    const rawData = data || db.get('master_silabus') || [];
    return validateMasterSilabusSchema(rawData);
  }

  /**
   * Utilitas Validasi Skema Data KURIKULUM_MODUL sebelum sinkronisasi
   * Header resmi: id, noModul, kodeModul, judulModul, kodeMapel, NamaMapel, Jenjang, kelas, semester, Unit, materiPokok
   */
  public validateKurikulumModul(data?: any[]): KurikulumModulValidationResult {
    const rawData = data || db.get('kurikulum_modul') || [];
    return validateKurikulumModulSchema(rawData);
  }

  /**
   * Manual Force Sync for all tables across the application
   */
  public async syncAllModules(onProgress?: (step: string, percent: number) => void): Promise<{ success: boolean; message: string; totalTables: number }> {
    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl) {
      throw new Error('URL Google Apps Script belum diisi di menu Pengaturan.');
    }

    const spreadsheetId = this.getSpreadsheetId();
    this.isSyncing = true;
    useStore.getState().setIsSyncingGlobal(true);
    this.broadcastStatus('syncing', 'Memulai sinkronisasi serentak seluruh data aplikasi...');

    try {
      if (onProgress) onProgress('Mengumpulkan seluruh data dari semua modul...', 15);

      const allData = getAllAppDataForSync(
        useStore.getState().students,
        useStore.getState().teachers,
        useStore.getState().settings
      );

      const tableNames = Object.keys(allData);
      
      // Safety Guard: Jangan izinkan push massal jika data siswa kosong untuk melindungi Google Spreadsheet
      const siswaCount = (allData['SISWA'] || []).length;
      if (siswaCount === 0) {
        throw new Error('Proteksi Spreadsheet Aktif: Data lokal siswa masih kosong. Sistem menolak push massal untuk mencegah penimpaan data di Google Spreadsheet. Silakan gunakan "Tarik Data dari Spreadsheet" terlebih dahulu.');
      }

      if (onProgress) onProgress(`Mengirimkan ${tableNames.length} tabel master ke Google Sheets...`, 45);

      await fetchFromGAS(scriptUrl, {
        action: 'MASS_SYNC_ALL',
        allData: allData,
        allDataJson: JSON.stringify(allData),
        spreadsheetId: spreadsheetId
      });

      if (onProgress) onProgress('Memperbarui sheet validasi Dapodik & data relasi...', 80);

      try {
        await fetchFromGAS(scriptUrl, {
          action: 'sync',
          data: allData['SISWA'] || [],
          teachers: allData['GURU'] || [],
          spreadsheetId: spreadsheetId
        });
      } catch (errSync) {
        console.warn('Secondary sync hook notice:', errSync);
      }

      if (onProgress) onProgress('Sinkronisasi selesai 100%!', 100);

      this.lastSyncedAt = new Date().toLocaleTimeString('id-ID');
      this.lastSyncedTable = `Semua (${tableNames.length} Tabel)`;
      this.totalSyncedCount += tableNames.length;
      useStore.getState().setLastSyncedAt(this.lastSyncedAt);

      this.broadcastStatus('success', `✅ Seluruh ${tableNames.length} tabel berhasil disinkronkan ke Google Spreadsheet!`);

      return {
        success: true,
        message: `Berhasil menyingkronkan seluruh ${tableNames.length} tabel ke Google Spreadsheet!`,
        totalTables: tableNames.length
      };
    } catch (err: any) {
      this.broadcastStatus('error', `❌ Gagal sinkronisasi data: ${err.message || 'Error tidak diketahui'}`);
      throw err;
    } finally {
      this.isSyncing = false;
      useStore.getState().setIsSyncingGlobal(false);
    }
  }

  private getScriptUrl(): string {
    const s = useStore.getState().settings;
    return s.scriptUrl || s.gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '';
  }

  private getSpreadsheetId(): string {
    const s = useStore.getState().settings;
    return s.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId || '';
  }

  private broadcastStatus(state: 'idle' | 'syncing' | 'success' | 'error' | 'disabled', message?: string) {
    if (typeof window === 'undefined') return;

    const detail: AutoSyncStatus = {
      state,
      lastSyncedTable: this.lastSyncedTable,
      lastSyncedAt: this.lastSyncedAt,
      message,
      pendingTables: Array.from(this.queue),
      totalSyncedCount: this.totalSyncedCount,
      autoSyncEnabled: this.autoSyncEnabled
    };

    setTimeout(() => {
      try {
        window.dispatchEvent(new CustomEvent('erp-auto-sync-status', { detail }));
      } catch {}
    }, 0);
  }
}

export const autoSyncEngine = new AutoSyncEngine();

/**
 * Tarik khusus 4 Sheet Keuangan (BIAYA, TAGIHAN, PEMBAYARAN, TABUNGAN) secara cepat dan terisolasi
 */
export async function pullFinanceSheetsFromGas(): Promise<{ success: boolean; message: string; counts: { biaya: number; tagihan: number; pembayaran: number; tabungan: number; siswa?: number } }> {
  const currentSettings = useStore.getState().settings;
  const gasUrl = (currentSettings?.scriptUrl || currentSettings?.gasUrl || getStoredGasUrl() || DEFAULT_APP_CONFIG.scriptUrl || '').trim();

  const counts = { biaya: 0, tagihan: 0, pembayaran: 0, tabungan: 0, siswa: 0 };

  try {
    // Tarik khusus Sheet Keuangan & Master Siswa secara cepat dan paralel
    const [resBiaya, resTagihan, resPembayaran, resInvoice, resTabungan, resKas, resSiswa] = await Promise.all([
      pullSpecificSheetFromGas('BIAYA', gasUrl),
      pullSpecificSheetFromGas('TAGIHAN', gasUrl),
      pullSpecificSheetFromGas('PEMBAYARAN', gasUrl),
      pullSpecificSheetFromGas('INVOICE', gasUrl),
      pullSpecificSheetFromGas('TABUNGAN', gasUrl),
      pullSpecificSheetFromGas('KAS', gasUrl),
      pullSpecificSheetFromGas('SISWA', gasUrl)
    ]);

    // Handle SISWA (100% Sumber dari Google Spreadsheet)
    if (resSiswa.success && Array.isArray(resSiswa.data)) {
      const cleanedSiswa = resSiswa.data
        .map(cleanStudentClass)
        .filter(s => s && s.name && s.name.trim().length > 0 && s.name !== '-' && s.name !== 'undefined');
      useStore.getState().setStudents(cleanedSiswa);
      db.set('students', cleanedSiswa, { skipPush: true });
      db.set('siswa', cleanedSiswa, { skipPush: true });
      db.set('SISWA', cleanedSiswa, { skipPush: true });
      counts.siswa = cleanedSiswa.length;
    } else {
      counts.siswa = (useStore.getState().students || []).length;
    }

    if (resBiaya.success && Array.isArray(resBiaya.data)) {
      if (resBiaya.data.length > 0) {
        const normalizedBiaya = resBiaya.data.map((r, i) => normalizeBiayaRow(r, i));
        db.set('keuangan_biaya', normalizedBiaya, { skipPush: true });
        db.set('BIAYA', normalizedBiaya, { skipPush: true });
        counts.biaya = normalizedBiaya.length;
      } else {
        db.set('keuangan_biaya', [], { skipPush: true });
        db.set('BIAYA', [], { skipPush: true });
        counts.biaya = 0;
      }
    }

    const allStudentsPull = useStore.getState().students || [];

    if (resTagihan.success && Array.isArray(resTagihan.data)) {
      if (resTagihan.data.length > 0) {
        const normalizedTagihan = deduplicateTagihanList(resTagihan.data.map((r, i) => normalizeTagihanRow(r, i, allStudentsPull)));
        db.set('keuangan_tagihan', normalizedTagihan, { skipPush: true });
        db.set('TAGIHAN', normalizedTagihan, { skipPush: true });
        counts.tagihan = normalizedTagihan.length;
      } else {
        db.set('keuangan_tagihan', [], { skipPush: true });
        db.set('TAGIHAN', [], { skipPush: true });
        counts.tagihan = 0;
      }
    }

    const hasPembayaranSuccess = resPembayaran.success && Array.isArray(resPembayaran.data);
    const hasInvoiceSuccess = resInvoice.success && Array.isArray(resInvoice.data);
    if (hasPembayaranSuccess || hasInvoiceSuccess) {
      const combinedRaw = [
        ...(hasPembayaranSuccess ? resPembayaran.data! : []),
        ...(hasInvoiceSuccess ? resInvoice.data! : [])
      ];
      if (combinedRaw.length > 0) {
        const normalizedPembayaran = deduplicatePembayaranList(combinedRaw.map((r, i) => normalizePembayaranRow(r, i, allStudentsPull)));
        db.set('keuangan_pembayaran', normalizedPembayaran, { skipPush: true });
        db.set('keuangan_invoices', normalizedPembayaran, { skipPush: true });
        db.set('PEMBAYARAN', normalizedPembayaran, { skipPush: true });
        if (typeof window !== 'undefined') {
          localStorage.removeItem('erp_keuangan_cleared');
        }
        counts.pembayaran = normalizedPembayaran.length;
      } else {
        db.set('keuangan_pembayaran', [], { skipPush: true });
        db.set('keuangan_invoices', [], { skipPush: true });
        db.set('PEMBAYARAN', [], { skipPush: true });
        counts.pembayaran = 0;
      }
    }

    if (resTabungan.success && Array.isArray(resTabungan.data)) {
      if (resTabungan.data.length > 0) {
        const normalizedTabungan = deduplicateTabunganList(resTabungan.data.map((r, i) => normalizeTabunganRow(r, i, allStudentsPull)));
        db.set('keuangan_tabungan', normalizedTabungan, { skipPush: true });
        db.set('TABUNGAN', normalizedTabungan, { skipPush: true });
        counts.tabungan = normalizedTabungan.length;
      } else {
        db.set('keuangan_tabungan', [], { skipPush: true });
        db.set('TABUNGAN', [], { skipPush: true });
        counts.tabungan = 0;
      }
    }

    if (resKas.success && Array.isArray(resKas.data)) {
      if (resKas.data.length > 0) {
        const normalizedKas = deduplicateKasList(resKas.data);
        db.set('keuangan_kas', normalizedKas, { skipPush: true });
        db.set('KAS', normalizedKas, { skipPush: true });
      } else {
        db.set('keuangan_kas', [], { skipPush: true });
        db.set('KAS', [], { skipPush: true });
      }
    }

    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_all', skipPush: true } }));
    return {
      success: true,
      message: `✓ Berhasil menyinkronkan data keuangan dari Google Spreadsheet (Siswa: ${counts.siswa}, Biaya: ${counts.biaya}, Tagihan: ${counts.tagihan}, Pembayaran: ${counts.pembayaran}, Tabungan: ${counts.tabungan})`,
      counts
    };
  } catch (err: any) {
    return {
      success: false,
      message: 'Gagal menarik data keuangan: ' + (err.message || String(err)),
      counts
    };
  }
}


