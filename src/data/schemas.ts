import { SheetSchemaDef } from '../types/schema';
import { MASTER_TABLES_137 } from './masterDatabase137';

export const OFFICIAL_151_SCHEMAS: SheetSchemaDef[] = MASTER_TABLES_137.map((table, index) => ({
  number: index + 1,
  name: table.name,
  category: table.category,
  description: table.description,
  headers: [...table.headers]
}));

// Backward-compatibility aliases
export const OFFICIAL_137_SCHEMAS = OFFICIAL_151_SCHEMAS;
export const OFFICIAL_88_SCHEMAS = OFFICIAL_151_SCHEMAS;
export const OFFICIAL_84_SCHEMAS = OFFICIAL_151_SCHEMAS;
export const OFFICIAL_82_SCHEMAS = OFFICIAL_151_SCHEMAS;
export const OFFICIAL_56_SCHEMAS = OFFICIAL_151_SCHEMAS;

export const INITIAL_SAMPLE_DATA: Record<string, any[]> = {
  SETTING: [],
  ROLE: [],
  USERS: [],
  SISWA: [],
  GURU: [],
  KELAS: [],
  ABSENSI: [],
  BIAYA: [],
  TAGIHAN: [],
  BANK_SOAL: [],
  UJIAN: [],
  SPMB_PENDAFTAR: [],
  MENU: [],
  HAK_AKSES: [],
  LOGS: [],
  AUDIT_LOG: [],
  NOTIFIKASI: [],
  WEB_DOWNLOADS: [],
  WEB_GALLERY: [],
  FORM_FIELDS: [],
  WEB_CONFIG: [],
  JENJANG: [],
  MAPEL: [],
  TAHUN_AJARAN: [],
  SEMESTER: [],
  HARI_LIBUR: [],
  JADWAL: [],
  AGENDA: [],
  CP_ATP: [],
  NILAI: [],
  RAPOR: [],
  KENAIKAN_KELAS: [],
  KELULUSAN: [],
  ABSENSI_GURU: [],
  QR_LOG: [],
  LOG_UJIAN: [],
  TOKEN: [],
  DRAFT_JAWABAN: [],
  HASIL_UJIAN: [],
  JENIS_UJIAN: [],
  TUGAS: [],
  HASIL_TUGAS: [],
  MASTER_SILABUS: [],
  KURIKULUM_MODUL: [],
  ANALISIS_SOAL: [],
  RAPOR_PENDIDIKAN: [],
  JADWAL_UJIAN: [],
  TABUNGAN: [],
  E_MONEY: [],
  RKAS: [],
  PENDAPATAN: [],
  KAS: [],
  PENGELUARAN: [],
  HONORARIUM: [],
  PIP: [],
  INVOICE: [],
  BIMBINGAN: [],
  PELANGGARAN: [],
  TATA_TERTIB: [],
  MPLS: [],
  MUTASI_SISWA: [],
  BARANG: [],
  SARPRAS_RUANGAN: [],
  SARPRAS_USULAN: [],
  PEMELIHARAAN: [],
  PEMINJAMAN_BARANG: [],
  PERPUS_PERMINTAAN: [],
  BUKU_DIGITAL: [],
  GURU_ARSIP: [],
  GURU_WALI: [],
  UKS_REKAM_MEDIS: [],
  UKS_STOK_OBAT: [],
  UKS_RUJUKAN_PUSKESMAS: [],
  PIKET_GURU: [],
  PIKET_SISWA: [],
  BUKU_TAMU_GERBANG: [],
  SURAT_PENGAJUAN: [],
  TEMPLATE_SURAT: [],
  TURNAMEN_EDUKATIF: [],
  KAHOOT_LIVE: [],
  GAME_EDUKATIF_SKOR: [],
  BEL_SEKOLAH: [],
  BACKUP_LOG: [],
  PROGRAM_KERJA_OSIS: [],
  SANTUNAN_LOG: [],
  FILE: [],
  ARSIP: [],
  BACKUP: [],
  SUARA_KOMUNITAS: []
};

// Ensure every table defined in MASTER_TABLES_151 exists in INITIAL_SAMPLE_DATA
MASTER_TABLES_137.forEach((t) => {
  if (!INITIAL_SAMPLE_DATA[t.name]) {
    INITIAL_SAMPLE_DATA[t.name] = [];
  }
});
