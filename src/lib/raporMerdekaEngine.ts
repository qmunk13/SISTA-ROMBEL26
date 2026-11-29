import { db } from '../data/db';
import { formatClassLabel, matchClass, normalizeClassName } from './utils';
import { getMapelNamesForClass, getMasterMapelForClass, MapelRecord, matchSubjectLoose } from './academicSubjects';
import { getPromotionOptionsForClass } from './promotionService';
import { SemesterEntity } from './semester';

export type DplPredikat = 'mahir' | 'cakap' | 'berkembang';

export interface DplDimensionDef {
  id: string;
  name: string;
  subdimensi: string[];
}

export const DPL_DIMENSIONS: DplDimensionDef[] = [
  {
    id: 'dpl_1',
    name: 'keimanan dan ketakwaan terhadap Tuhan Yang Maha Esa',
    subdimensi: [
      'hubungan dengan Tuhan Yang Maha Esa',
      'hubungan dengan sesama manusia',
      'hubungan dengan lingkungan alam',
    ],
  },
  {
    id: 'dpl_2',
    name: 'kewargaan',
    subdimensi: ['kewargaan lokal', 'kewargaan nasional', 'kewargaan global'],
  },
  {
    id: 'dpl_3',
    name: 'penalaran kritis',
    subdimensi: ['penyampaian argumentasi', 'pengambilan keputusan', 'penyelesaian masalah'],
  },
  {
    id: 'dpl_4',
    name: 'kreativitas',
    subdimensi: ['gagasan baru', 'fleksibilitas berpikir', 'karya'],
  },
  {
    id: 'dpl_5',
    name: 'kolaborasi',
    subdimensi: ['peduli', 'berbagi', 'kerjasama'],
  },
  {
    id: 'dpl_6',
    name: 'kemandirian',
    subdimensi: ['bertanggung jawab', 'kepemimpinan', 'pengembangan diri'],
  },
  {
    id: 'dpl_7',
    name: 'kesehatan',
    subdimensi: [
      'hidup bersih dan sehat',
      'kebugaran, kesehatan fisik, dan kesehatan mental',
      'kesehatan lingkungan',
    ],
  },
  {
    id: 'dpl_8',
    name: 'komunikasi',
    subdimensi: ['menyimak', 'berbicara', 'membaca', 'menulis'],
  },
];

export interface RaporIdentitasSekolah {
  namaSekolah: string;
  npsn: string;
  nisNssNds: string;
  alamatSekolah: string;
  kodePos: string;
  telp: string;
  kelurahan: string;
  kecamatan: string;
  kota: string;
  provinsi: string;
  website: string;
  email: string;
  tanggalIdentitas: string;
  tanggalRaporSem1: string;
  tanggalRaporSem2: string;
  jenjangLabel: string; // 'AUTO' | 'SD' | 'SMP' | 'SMA' | 'PKBM'
  namaKepalaSekolah: string;
  nipKepalaSekolah: string;
}

export interface KokurikulerDimensiSelection {
  dimensiId: string;
  subdimensi: string[];
  defaultPredikat: DplPredikat;
}

export interface RaporKokurikulerConfig {
  tema: string;
  namaKegiatan: string;
  bentukKegiatan: string;
  tujuanRingkas: string;
  dimensiList: KokurikulerDimensiSelection[];
}

export interface RaporStudentOverride {
  catatanWaliKelas?: string;
  keputusanKenaikan?: string;
  kokurikulerOverall?: 'sangat baik' | 'baik' | 'cukup';
  kokurikulerPredikatMap?: Record<string, DplPredikat>;
  kokurikulerCustomText?: string;
  tanggapanOrtu?: string;
}

export type MapelGroupType = 'Mata Pelajaran Wajib' | 'Mata Pelajaran Pilihan' | 'Muatan Lokal';

export interface RaporSubjectItem {
  noLabel: string;
  mapel: string;
  group: MapelGroupType;
  formatif: number | null;
  sts: number | null;
  sas: number | null;
  nilaiAkhir: number | null;
  predikat: 'A' | 'B' | 'C' | 'D' | '-';
  capaianMaksimal: string;
  capaianMinimum: string;
  capaianKompetensi: string;
}

export interface RaporEkskulItem {
  no: number;
  nama: string;
  predikat: string;
  keterangan: string;
}

export interface RaporStudentIdentityFields {
  namaLengkap: string;
  noIndukNisn: string;
  nis: string;
  nisn: string;
  ttl: string;
  jenisKelamin: string;
  agama: string;
  statusDalamKeluarga: string;
  anakKe: string;
  alamatPesertaDidik: string;
  kecamatan: string;
  kabupatenKota: string;
  namaAyah: string;
  namaIbu: string;
  alamatOrangTua: string;
  teleponRumah: string;
  pekerjaanAyah: string;
  pekerjaanIbu: string;
  namaWali: string;
  alamatWali: string;
  teleponWali: string;
  pekerjaanWali: string;
  fotoUrl: string;
}

export interface RaporJenjangInfo {
  jenjangCode: 'SD' | 'SMP' | 'SMA';
  coverTitle: string;
  identitasTitle: string;
  fase: string;
  kelasLabel: string;
}

export interface RaporSiswaBundle {
  student: any;
  semesterObj: SemesterEntity;
  isGenap: boolean;
  jenjangInfo: RaporJenjangInfo;
  identitasSekolah: RaporIdentitasSekolah;
  identitasMurid: RaporStudentIdentityFields;
  grades: RaporSubjectItem[];
  groupedGrades: { group: MapelGroupType; items: RaporSubjectItem[] }[];
  averageScore: number | null;
  avgFormatif: number | null;
  avgSts: number | null;
  avgSas: number | null;
  kokurikulerText: string;
  kokurikulerTitle: string;
  ekskulRows: RaporEkskulItem[];
  absence: { sakit: number; izin: number; alpa: number };
  keputusanText: string;
  catatanWaliKelas: string;
  tanggalPembagian: string;
  waliKelasName: string;
  waliKelasNip: string;
  kepsekName: string;
  kepsekNip: string;
}

export const DB_KEY_IDENTITAS = 'rapor_identitas_sekolah';
export const DB_KEY_KOKURIKULER_CFG = 'rapor_kokurikuler_config';
export const DB_KEY_TP_MAP = 'rapor_tp_config';
export const DB_KEY_STUDENT_OVERRIDES = 'rapor_student_overrides';
export const DB_KEY_KKTP_CONFIG = 'rapor_kktp_config';

export interface RaporKktpConfig {
  kktpBatasTuntas: number;
  sangatBaikMin: number;
  baikMin: number;
  cukupMin: number;
}

export function getDefaultKktpConfig(): RaporKktpConfig {
  const saved = (db.get(DB_KEY_KKTP_CONFIG) as Partial<RaporKktpConfig>) || {};
  return {
    kktpBatasTuntas: typeof saved.kktpBatasTuntas === 'number' ? saved.kktpBatasTuntas : 75,
    sangatBaikMin: typeof saved.sangatBaikMin === 'number' ? saved.sangatBaikMin : 91,
    baikMin: typeof saved.baikMin === 'number' ? saved.baikMin : 76,
    cukupMin: typeof saved.cukupMin === 'number' ? saved.cukupMin : 61,
  };
}

export function saveKktpConfig(cfg: RaporKktpConfig) {
  db.set(DB_KEY_KKTP_CONFIG, cfg);
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: DB_KEY_KKTP_CONFIG } }));
}

export function getDefaultIdentitasSekolah(settings: any, teachers: any[] = []): RaporIdentitasSekolah {
  const saved = (db.get(DB_KEY_IDENTITAS) as Partial<RaporIdentitasSekolah>) || {};
  const kepsekTeacher = teachers.find(
    (t) => t?.class === 'Kepala Sekolah' || (t?.class && String(t.class).toLowerCase().includes('kepala'))
  );

  return {
    namaSekolah: saved.namaSekolah || settings?.schoolName || '-',
    npsn: saved.npsn || settings?.schoolNpsn || settings?.npsn || '-',
    nisNssNds: saved.nisNssNds || settings?.nss || '-',
    alamatSekolah: saved.alamatSekolah || settings?.schoolAddress || '-',
    kodePos: saved.kodePos || settings?.kodePos || '-',
    telp: saved.telp || settings?.schoolPhone || settings?.phone || '-',
    kelurahan: saved.kelurahan || settings?.kelurahan || '-',
    kecamatan: saved.kecamatan || settings?.kecamatan || '-',
    kota: saved.kota || settings?.kota || settings?.city || '-',
    provinsi: saved.provinsi || settings?.provinsi || '-',
    website: saved.website || settings?.website || '-',
    email: saved.email || settings?.schoolEmail || settings?.email || '-',
    tanggalIdentitas:
      saved.tanggalIdentitas ||
      `14 Juli ${String(settings?.tahunPelajaran || '2025/2026').split('/')[0] || '2025'}`,
    tanggalRaporSem1: saved.tanggalRaporSem1 || '-',
    tanggalRaporSem2: saved.tanggalRaporSem2 || '-',
    jenjangLabel: saved.jenjangLabel || 'AUTO',
    namaKepalaSekolah:
      saved.namaKepalaSekolah || kepsekTeacher?.name || settings?.headmasterName || 'Kepala Sekolah',
    nipKepalaSekolah:
      saved.nipKepalaSekolah || kepsekTeacher?.nip || settings?.headmasterNip || '-',
  };
}

export function saveIdentitasSekolah(data: RaporIdentitasSekolah) {
  db.set(DB_KEY_IDENTITAS, data);
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: DB_KEY_IDENTITAS } }));
}

export function getDefaultKokurikulerConfig(): RaporKokurikulerConfig {
  const saved = db.get(DB_KEY_KOKURIKULER_CFG) as Partial<RaporKokurikulerConfig> | null;
  if (saved && (saved.namaKegiatan || (Array.isArray(saved.dimensiList) && saved.dimensiList.length > 0))) {
    return {
      tema: saved.tema || '',
      namaKegiatan: saved.namaKegiatan || '',
      bentukKegiatan: saved.bentukKegiatan || '',
      tujuanRingkas: saved.tujuanRingkas || '',
      dimensiList: Array.isArray(saved.dimensiList) ? saved.dimensiList : [],
    };
  }

  // Pull from existing kokurikuler sheet if available (tanpa mengarang kegiatan default)
  const sheetKokurikuler = (db.get<any>('kokurikuler') || db.get<any>('KOKURIKULER') || []) as any[];
  const firstProj = sheetKokurikuler[0];

  if (firstProj && (firstProj.NamaProyek || firstProj.TemaP5 || firstProj.DeskripsiProyek)) {
    return {
      tema: firstProj.TemaP5 || '',
      namaKegiatan: firstProj.NamaProyek || '',
      bentukKegiatan: firstProj.BentukKegiatan || '',
      tujuanRingkas: firstProj.DeskripsiProyek || '',
      dimensiList: [],
    };
  }

  return {
    tema: '',
    namaKegiatan: '',
    bentukKegiatan: '',
    tujuanRingkas: '',
    dimensiList: [],
  };
}

export function saveKokurikulerConfig(cfg: RaporKokurikulerConfig) {
  db.set(DB_KEY_KOKURIKULER_CFG, cfg);
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: DB_KEY_KOKURIKULER_CFG } }));
}

export function getTpMap(): Record<string, string[]> {
  return ((db.get(DB_KEY_TP_MAP) as unknown) as Record<string, string[]>) || {};
}

export function getTpKey(kelas: string, semesterType: string, mapel: string): string {
  const cleanClass = normalizeClassName(kelas || 'ALL') || 'ALL';
  return `${cleanClass}__${semesterType}__${mapel}`.toLowerCase().replace(/\s+/g, '_');
}

export function saveTpForMapel(kelas: string, semesterType: string, mapel: string, tps: string[]) {
  const all = getTpMap();
  const key = getTpKey(kelas, semesterType, mapel);
  all[key] = tps.map((t) => t.trim()).filter(Boolean);
  db.set(DB_KEY_TP_MAP, all);
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: DB_KEY_TP_MAP } }));
}

export function getDefaultTpsForMapel(mapel: string): string[] {
  if (!mapel) return [];
  return [
    `memahami konsep inti pada mata pelajaran ${mapel}`,
    `menerapkan kompetensi pada mata pelajaran ${mapel}`,
  ];
}

/**
 * Mengambil Tujuan Pembelajaran (TP) riil dari Setup TP, CP_ATP / KURIKULUM_MODUL, atau MASTER_SILABUS
 * sesuai kelas, semester, dan mata pelajaran.
 */
export function resolveRealTpsForMapel(kelas: string, semesterType: string, mapel: string): string[] {
  const tpMap = getTpMap();
  const key = getTpKey(kelas, semesterType, mapel);
  if (Array.isArray(tpMap[key]) && tpMap[key].length > 0) {
    return tpMap[key].map((t) => t.trim()).filter(Boolean);
  }

  const collected: string[] = [];
  const gradeDigits = String(kelas || '').replace(/[^\d]/g, '').trim();

  // 1. Cek sheet CP_ATP / KURIKULUM_MODUL
  const cpLists = [
    ...((db.get('cp_atp') as any[]) || []),
    ...((db.get('CP_ATP') as any[]) || []),
    ...((db.get('kurikulum_modul') as any[]) || []),
  ];
  for (const item of cpLists) {
    const itemMapel = String(item?.Mapel || item?.NamaMapel || item?.mataPelajaran || item?.mapel || '').trim();
    if (!itemMapel || !matchSubjectLoose(itemMapel, mapel)) continue;

    const itemKelas = String(item?.Kelas || item?.kelas || '').replace(/[^\d]/g, '').trim();
    if (gradeDigits && itemKelas && itemKelas !== gradeDigits) continue;

    const itemSem = String(item?.Semester || item?.semester || '').toLowerCase();
    if (itemSem && !itemSem.includes(semesterType.toLowerCase())) continue;

    const rawText = String(
      item?.TujuanPembelajaran || item?.MateriPokok || item?.materiPokok || item?.judulModul || ''
    ).trim();
    if (rawText) {
      rawText
        .split(/[;\n]/)
        .map((s) => s.trim().replace(/^[-•\d.)]+\s*/, ''))
        .filter((s) => s.length > 4)
        .forEach((s) => {
          if (!collected.includes(s)) collected.push(s);
        });
    }
  }

  // 2. Cek sheet MASTER_SILABUS bila masih kurang
  if (collected.length < 2) {
    const silabusList = (db.get('master_silabus') as any[]) || [];
    for (const s of silabusList) {
      const sMapel = String(s?.mataPelajaran || s?.mapel || s?.NamaMapel || '').trim();
      if (!sMapel || !matchSubjectLoose(sMapel, mapel)) continue;

      const sKelas = String(s?.kelas || s?.Kelas || '').replace(/[^\d]/g, '').trim();
      if (gradeDigits && sKelas && sKelas !== gradeDigits) continue;

      const sSem = String(s?.semester || '').toLowerCase();
      if (sSem && !sSem.includes(semesterType.toLowerCase())) continue;

      const topic = String(s?.topikSubTugas || s?.temaModul || '').trim();
      if (topic && !collected.includes(topic)) {
        collected.push(topic);
      }
    }
  }

  return collected.slice(0, 6);
}

export function getStudentOverridesMap(): Record<string, RaporStudentOverride> {
  return ((db.get(DB_KEY_STUDENT_OVERRIDES) as unknown) as Record<string, RaporStudentOverride>) || {};
}

export function getStudentOverrideKey(studentId: string, semesterType: string): string {
  return `${studentId}__${semesterType}`;
}

export function saveStudentOverride(studentId: string, semesterType: string, override: RaporStudentOverride) {
  const all = getStudentOverridesMap();
  const key = getStudentOverrideKey(studentId, semesterType);
  all[key] = { ...(all[key] || {}), ...override };
  db.set(DB_KEY_STUDENT_OVERRIDES, all);
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: DB_KEY_STUDENT_OVERRIDES } }));
}

export function resolveJenjangInfo(className: string, identitasSekolah?: RaporIdentitasSekolah): RaporJenjangInfo {
  const clean = normalizeClassName(className || '1');
  const gradeNum = parseInt(clean.replace(/[^\d]/g, ''), 10) || 1;

  let fase = 'A';
  if (gradeNum <= 2) fase = 'A';
  else if (gradeNum <= 4) fase = 'B';
  else if (gradeNum <= 6) fase = 'C';
  else if (gradeNum <= 9) fase = 'D';
  else if (gradeNum === 10) fase = 'E';
  else fase = 'F';

  let jenjangCode: 'SD' | 'SMP' | 'SMA' = 'SD';
  if (gradeNum >= 10) jenjangCode = 'SMA';
  else if (gradeNum >= 7) jenjangCode = 'SMP';

  const override = identitasSekolah?.jenjangLabel;
  if (override === 'SD' || override === 'SMP' || override === 'SMA') {
    jenjangCode = override;
  }

  const isPkbm =
    override === 'PKBM' ||
    String(identitasSekolah?.namaSekolah || '').toLowerCase().includes('pkbm') ||
    String(identitasSekolah?.namaSekolah || '').toLowerCase().includes('rombel') ||
    String(className || '').toLowerCase().includes('paket');

  let coverTitle = 'SEKOLAH DASAR\n(SD)';
  let identitasTitle = 'SEKOLAH DASAR';

  if (jenjangCode === 'SD') {
    coverTitle = isPkbm ? 'PENDIDIKAN KESETARAAN\nPAKET A (SETARA SD)' : 'SEKOLAH DASAR\n(SD)';
    identitasTitle = isPkbm ? 'PAKET A (SETARA SD)' : 'SEKOLAH DASAR';
  } else if (jenjangCode === 'SMP') {
    coverTitle = isPkbm ? 'PENDIDIKAN KESETARAAN\nPAKET B (SETARA SMP)' : 'SEKOLAH MENENGAH PERTAMA\n(SMP)';
    identitasTitle = isPkbm ? 'PAKET B (SETARA SMP)' : 'SEKOLAH MENENGAH PERTAMA';
  } else {
    coverTitle = isPkbm ? 'PENDIDIKAN KESETARAAN\nPAKET C (SETARA SMA)' : 'SEKOLAH MENENGAH ATAS\n(SMA)';
    identitasTitle = isPkbm ? 'PAKET C (SETARA SMA)' : 'SEKOLAH MENENGAH ATAS';
  }

  return {
    jenjangCode,
    coverTitle,
    identitasTitle,
    fase,
    kelasLabel: formatClassLabel(className, true),
  };
}

export function categorizeMapelGroup(mapel: string, record?: MapelRecord): MapelGroupType {
  const rawMeta = `${record?.kategori || ''} ${record?.kelompok || ''}`.toLowerCase();
  if (
    rawMeta.includes('lokal') ||
    rawMeta.includes('mulok') ||
    rawMeta.includes('daerah')
  ) {
    return 'Muatan Lokal';
  }
  if (
    rawMeta.includes('pilihan') ||
    rawMeta.includes('vokasi') ||
    rawMeta.includes('khusus') ||
    rawMeta.includes('peminatan')
  ) {
    return 'Mata Pelajaran Pilihan';
  }
  if (
    rawMeta.includes('wajib') ||
    rawMeta.includes('umum') ||
    rawMeta.includes('nasional') ||
    rawMeta.trim() === 'a'
  ) {
    return 'Mata Pelajaran Wajib';
  }

  const m = mapel.toLowerCase();
  if (
    m.includes('plbj') ||
    m.includes('muatan lokal') ||
    m.includes('mulok') ||
    m.includes('bahasa daerah')
  ) {
    return 'Muatan Lokal';
  }
  if (
    m.includes('pilihan') ||
    m.includes('vokasi') ||
    m.includes('pemberdayaan') ||
    m.includes('keterampilan')
  ) {
    return 'Mata Pelajaran Pilihan';
  }
  return 'Mata Pelajaran Wajib';
}

function getPredikatCapaianPrefix(score: number | null, isHigh: boolean, kktp?: RaporKktpConfig): string {
  const cfg = kktp || getDefaultKktpConfig();
  if (score === null) return isHigh ? 'Baik dalam' : 'Cukup dalam';
  if (score >= cfg.sangatBaikMin) return 'Sangat baik dalam';
  if (score >= cfg.baikMin) return 'Baik dalam';
  if (score >= cfg.cukupMin) return 'Cukup dalam';
  return isHigh ? 'Cukup dalam' : 'Perlu bimbingan dalam';
}

export function buildCapaianTwoParts(
  mapel: string,
  nilaiAkhir: number | null,
  tpScores: number[],
  tpTexts: string[],
  customHigh?: string,
  customLow?: string
): { maxLine: string; minLine: string; combined: string } {
  if (customHigh && customLow) {
    return {
      maxLine: customHigh,
      minLine: customLow,
      combined: `${customHigh}\n${customLow}`,
    };
  }

  // Jika nilai belum ada dan belum ada catatan khusus, tampilkan kosong rapi '-' (jangan mengarang deskripsi)
  if (nilaiAkhir === null && !customHigh && !customLow) {
    return {
      maxLine: '-',
      minLine: '',
      combined: '-',
    };
  }

  const cleanTps = tpTexts.length > 0 ? tpTexts : getDefaultTpsForMapel(mapel);
  const tp1 = cleanTps[0] || `memahami kompetensi dasar ${mapel}`;
  const tp2 = cleanTps[1] || cleanTps[0] || `menerapkan keterampilan ${mapel}`;

  let highTp = tp1;
  let lowTp = tp2;
  let highScore = nilaiAkhir;
  let lowScore = nilaiAkhir;

  if (tpScores.length >= 2) {
    let maxIdx = 0;
    let minIdx = 0;
    tpScores.forEach((sc, i) => {
      if (sc > tpScores[maxIdx]) maxIdx = i;
      if (sc < tpScores[minIdx]) minIdx = i;
    });
    highTp = cleanTps[maxIdx % cleanTps.length];
    lowTp = cleanTps[minIdx === maxIdx ? (maxIdx + 1) % cleanTps.length : minIdx % cleanTps.length];
    highScore = tpScores[maxIdx];
    lowScore = tpScores[minIdx];
  }

  const maxLine = customHigh?.trim() || `${getPredikatCapaianPrefix(highScore, true)} ${highTp}.`;
  const minLine = customLow?.trim() || `${getPredikatCapaianPrefix(lowScore, false)} ${lowTp}.`;

  return {
    maxLine,
    minLine,
    combined: minLine ? `${maxLine}\n${minLine}` : maxLine,
  };
}

export function formatIndoDate(dateStr?: string): string {
  if (!dateStr || dateStr === '-') return '-';
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function buildKokurikulerNarrative(
  cfg: RaporKokurikulerConfig,
  override?: RaporStudentOverride,
  averageScore?: number | null
): string {
  if (override?.kokurikulerCustomText && override.kokurikulerCustomText.trim()) {
    return override.kokurikulerCustomText.trim();
  }

  if (!cfg.namaKegiatan && cfg.dimensiList.length === 0) {
    return '-';
  }

  const overall =
    override?.kokurikulerOverall ||
    (typeof averageScore === 'number' && averageScore >= 88 ? 'sangat baik' : 'baik');

  const opening = cfg.namaKegiatan
    ? `Ananda menunjukkan capaian yang ${overall} dalam penguatan profil lulusan melalui kegiatan kokurikuler: ${cfg.namaKegiatan}.`
    : `Ananda menunjukkan capaian yang ${overall} dalam penguatan profil lulusan.`;

  const dimLines = cfg.dimensiList
    .map((sel) => {
      const def = DPL_DIMENSIONS.find((d) => d.id === sel.dimensiId);
      if (!def) return null;
      const pred = override?.kokurikulerPredikatMap?.[sel.dimensiId] || sel.defaultPredikat || 'cakap';
      const subs = sel.subdimensi.length > 0 ? sel.subdimensi : [def.subdimensi[0]];
      const subText = subs.map((s) => `${pred} dalam subdimensi ${s}`).join(', ');
      return `Pada dimensi ${def.name}, ananda ${subText}.`;
    })
    .filter(Boolean);

  return [opening, ...dimLines].join('\n');
}

export function buildRaporSiswaBundle(params: {
  student: any;
  semesterObj: SemesterEntity;
  settings: any;
  teachers: any[];
  gradesMap?: Record<string, any>;
  masterNilaiList?: any[];
  absensiList?: any[];
  ekskulMembers?: any[];
  ekskulList?: any[];
  promotionsList?: any[];
  classMapelOverride?: string[];
}): RaporSiswaBundle {
  const {
    student,
    semesterObj,
    settings,
    teachers,
    gradesMap = (db.get('nilai_akademik_map') as any) || {},
    masterNilaiList = (db.get('nilai') as any[]) || [],
    absensiList = (db.get('absensi') as any[]) || [],
    ekskulMembers = (db.get('ekskul_members') as any[]) || [],
    ekskulList = (db.get('ekskul_list') as any[]) || [],
    promotionsList = (db.get<any>('academic_promotions') || db.get<any>('kenaikan_kelas') || []) as any[],
    classMapelOverride,
  } = params;

  const selectedSemester = semesterObj.semesterType;
  const isGenap = selectedSemester === 'Genap';
  const studentClass = String(student?.class || student?.kelas || '1');
  const identitasSekolah = getDefaultIdentitasSekolah(settings, teachers);
  const jenjangInfo = resolveJenjangInfo(studentClass, identitasSekolah);

  const classMapelRecords: MapelRecord[] = getMasterMapelForClass(studentClass);
  const classMapelList =
    classMapelOverride && classMapelOverride.length > 0
      ? classMapelOverride
      : classMapelRecords.map((m) => String(m.nama || m.namaMapel || '').trim()).filter(Boolean);

  const overridesMap = getStudentOverridesMap();
  const override = overridesMap[getStudentOverrideKey(student?.id || student?.nisn || 's', selectedSemester)];

  // Preload PenilaianFormatifSumatif storage keys in db/localStorage for TP granularity
  const fsCache: Record<string, any[]> = {};
  const loadFsRows = (mapel: string): any[] => {
    const cleanClass = normalizeClassName(studentClass).replace(/\s+/g, '_');
    const cleanMapel = mapel.replace(/\s+/g, '_');
    const key = `nilai_formatif_sumatif_${cleanClass}_${cleanMapel}_${selectedSemester}_${semesterObj.tahunPelajaran}`.replace(
      /\s+/g,
      '_'
    );
    if (fsCache[key]) return fsCache[key];
    const fromDb = db.get<any>(key);
    if (Array.isArray(fromDb) && fromDb.length > 0) {
      fsCache[key] = fromDb;
      return fromDb;
    }
    return [];
  };

  // Build grades
  const groupCounters: Record<MapelGroupType, number> = {
    'Mata Pelajaran Wajib': 0,
    'Mata Pelajaran Pilihan': 0,
    'Muatan Lokal': 0,
  };

  const grades: RaporSubjectItem[] = classMapelList.map((mapel) => {
    const keyId = `${student?.id}_${selectedSemester}_${mapel}`;
    const keyNisn = `${student?.nisn || student?.nis}_${selectedSemester}_${mapel}`;
    const keyName = `${student?.name}_${selectedSemester}_${mapel}`;
    const mapSaved = gradesMap[keyId] || gradesMap[keyNisn] || gradesMap[keyName];

    const masterRecord = masterNilaiList.find((m: any) => {
      const matchS =
        m.SiswaID === student?.id ||
        (student?.nisn && m.NISN === student.nisn) ||
        (m.NamaSiswa && student?.name && m.NamaSiswa.toLowerCase() === student.name.toLowerCase());
      const matchM =
        m.Mapel === mapel ||
        m.mataPelajaran === mapel ||
        matchSubjectLoose(m.Mapel || m.mataPelajaran, mapel);
      const matchSem = !m.Semester || m.Semester === selectedSemester;
      return matchS && matchM && matchSem;
    });

    const fsRows = loadFsRows(mapel);
    const fsRow = fsRows.find(
      (r: any) =>
        r.siswaId === student?.id ||
        (student?.nisn && r.nis === student.nisn) ||
        (r.nama && student?.name && String(r.nama).toLowerCase() === student.name.toLowerCase())
    );

    let formatif: number | null = null;
    let sts: number | null = null;
    let sas: number | null = null;
    let na: number | null = null;
    let descTinggi = '';
    let descRendah = '';
    const tpScores: number[] = [];

    if (fsRow) {
      [
        fsRow.tp1_1,
        fsRow.tp1_2,
        fsRow.tp2_1,
        fsRow.tp2_2,
        fsRow.tp3_1,
        fsRow.tp3_2,
        fsRow.tp4_1,
        fsRow.tp4_2,
        fsRow.tp5_1,
        fsRow.tp5_2,
      ].forEach((val) => {
        if (typeof val === 'number' && !isNaN(val)) tpScores.push(val);
      });
      if (typeof fsRow.rataFormatif === 'number' && fsRow.rataFormatif > 0) formatif = fsRow.rataFormatif;
      if (typeof fsRow.sts === 'number') sts = fsRow.sts;
      if (typeof fsRow.sas === 'number') sas = fsRow.sas;
      if (typeof fsRow.nilaiAkhir === 'number' && fsRow.nilaiAkhir > 0) na = fsRow.nilaiAkhir;
    }

    if (mapSaved) {
      if (formatif === null && typeof mapSaved.rataFormatif === 'number') formatif = mapSaved.rataFormatif;
      if (sts === null && typeof mapSaved.sts === 'number') sts = mapSaved.sts;
      if (sas === null && typeof mapSaved.sas === 'number') sas = mapSaved.sas;
      if (na === null && typeof mapSaved.nilaiAkhir === 'number') na = mapSaved.nilaiAkhir;
      descTinggi = mapSaved.deskripsiTinggi || '';
      descRendah = mapSaved.deskripsiRendah || '';
    }

    if (masterRecord) {
      if (formatif === null && typeof masterRecord.NilaiFormatif_TP === 'number')
        formatif = masterRecord.NilaiFormatif_TP;
      if (sts === null && typeof masterRecord.NilaiUTS_STS === 'number') sts = masterRecord.NilaiUTS_STS;
      if (sas === null && typeof masterRecord.NilaiUAS_SAS === 'number') sas = masterRecord.NilaiUAS_SAS;
      if (na === null && typeof (masterRecord.NilaiAkhir || masterRecord.NilaiAngka) === 'number') {
        na = masterRecord.NilaiAkhir || masterRecord.NilaiAngka;
      }
      if (!descTinggi && masterRecord.CapaianKompetensi && !masterRecord.CapaianKompetensi.startsWith('Tercapai')) {
        descTinggi = masterRecord.CapaianKompetensi;
      }
    }

    if (na === null && (formatif !== null || sts !== null || sas !== null)) {
      const fVal = formatif ?? 75;
      const sVal = sts ?? fVal;
      const aVal = sas ?? fVal;
      na = Math.round(fVal * 0.4 + sVal * 0.3 + aVal * 0.3);
    }

    const kktpCfg = getDefaultKktpConfig();
    let predikat: 'A' | 'B' | 'C' | 'D' | '-' = '-';
    if (na !== null) {
      if (na >= kktpCfg.sangatBaikMin) predikat = 'A';
      else if (na >= kktpCfg.baikMin) predikat = 'B';
      else if (na >= kktpCfg.cukupMin) predikat = 'C';
      else predikat = 'D';
    }

    const customTps = resolveRealTpsForMapel(studentClass, selectedSemester, mapel);
    const capaian = buildCapaianTwoParts(mapel, na, tpScores, customTps, descTinggi, descRendah);

    const mapelRecord = classMapelRecords.find(
      (r) => String(r.nama || r.namaMapel || '').trim().toLowerCase() === mapel.toLowerCase()
    );
    const group = categorizeMapelGroup(mapel, mapelRecord);
    groupCounters[group] += 1;

    return {
      noLabel: String(groupCounters[group]),
      mapel,
      group,
      formatif,
      sts,
      sas,
      nilaiAkhir: na,
      predikat,
      capaianMaksimal: capaian.maxLine,
      capaianMinimum: capaian.minLine,
      capaianKompetensi: capaian.combined,
    };
  });

  // Sort & Group into official order: Wajib -> Pilihan -> Muatan Lokal
  const groupOrder: MapelGroupType[] = [
    'Mata Pelajaran Wajib',
    'Mata Pelajaran Pilihan',
    'Muatan Lokal',
  ];
  const groupedGrades = groupOrder
    .map((grp) => ({
      group: grp,
      items: grades
        .filter((g) => g.group === grp)
        .map((item, idx) => ({ ...item, noLabel: String(idx + 1) })),
    }))
    .filter((g) => g.items.length > 0);

  const validGrades = grades.filter((g) => typeof g.nilaiAkhir === 'number');
  const averageScore =
    validGrades.length > 0
      ? Math.round(validGrades.reduce((a, b) => a + (b.nilaiAkhir as number), 0) / validGrades.length)
      : null;

  const avgOf = (getter: (g: RaporSubjectItem) => number | null) => {
    const vals = grades.map(getter).filter((v): v is number => typeof v === 'number');
    return vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  };

  // Absence count
  const sName = String(student?.name || '').trim().toLowerCase();
  const sAbsenceRecs = absensiList.filter(
    (a: any) =>
      a.studentId === student?.id ||
      (student?.nisn && a.nisn === student.nisn) ||
      (a.name && String(a.name).trim().toLowerCase() === sName)
  );
  const absence = {
    sakit: sAbsenceRecs.filter((a: any) => a.status === 'S' || a.status === 'Sakit').length,
    izin: sAbsenceRecs.filter((a: any) => a.status === 'I' || a.status === 'Izin').length,
    alpa: sAbsenceRecs.filter(
      (a: any) => a.status === 'A' || a.status === 'Alpa' || a.status === 'Tanpa Keterangan'
    ).length,
  };

  // Real Ekskul from ekskul_members
  const matchedEkskul = ekskulMembers.filter((m: any) => {
    const matchId = m.studentId && student?.id && m.studentId === student.id;
    const matchName =
      m.studentName && student?.name && String(m.studentName).trim().toLowerCase() === sName;
    const matchNisn = m.nisn && student?.nisn && String(m.nisn) === String(student.nisn);
    return matchId || matchName || matchNisn;
  });

  const ekskulRows: RaporEkskulItem[] = matchedEkskul.map((m: any, idx: number) => {
    const ekskulObj = ekskulList.find((e: any) => e.id === m.ekskulId);
    const namaEkskul = m.ekskulName || ekskulObj?.nama || 'Ekstrakurikuler';
    const pred = m.nilai || 'Baik';
    const ket =
      m.keterangan && m.keterangan !== '-'
        ? `${pred}, ${m.keterangan}`
        : `${pred}, aktif mengikuti kegiatan ${namaEkskul}.`;
    return {
      no: idx + 1,
      nama: namaEkskul,
      predikat: pred,
      keterangan: ket,
    };
  });

  // Kokurikuler 2025
  const kokurikulerCfg = getDefaultKokurikulerConfig();
  const kokurikulerText = buildKokurikulerNarrative(kokurikulerCfg, override, averageScore);

  // Keputusan Kenaikan Kelas (for Semester 2 / Genap)
  let keputusanText = '';
  if (isGenap) {
    if (override?.keputusanKenaikan) {
      keputusanText = override.keputusanKenaikan;
    } else {
      const promoRec = promotionsList.find(
        (p: any) =>
          p.SiswaID === student?.id ||
          (student?.nisn && p.NISN === student.nisn) ||
          (p.NamaSiswa && student?.name && p.NamaSiswa.toLowerCase() === sName)
      );
      if (promoRec && promoRec.StatusKenaikan) {
        if (String(promoRec.StatusKenaikan).toLowerCase().includes('lulus')) {
          keputusanText = 'LULUS / TAMAT BELAJAR';
        } else if (String(promoRec.StatusKenaikan).toLowerCase().includes('tinggal')) {
          keputusanText = `TINGGAL DI KELAS ${formatClassLabel(studentClass, true).toUpperCase()}`;
        } else {
          keputusanText = `NAIK KE KELAS ${formatClassLabel(promoRec.KelasTujuan || '', true).toUpperCase()}`;
        }
      } else {
        const opts = getPromotionOptionsForClass(studentClass);
        const naikOpt = opts.find((o) => o.action === 'Naik');
        const lulusOpt = opts.find((o) => o.action === 'Lulus');
        const gradeNum = parseInt(normalizeClassName(studentClass).replace(/[^\d]/g, ''), 10) || 1;
        if (gradeNum === 6 || gradeNum === 9 || gradeNum === 12) {
          keputusanText = lulusOpt ? lulusOpt.label.toUpperCase() : 'LULUS';
        } else if (naikOpt) {
          keputusanText = naikOpt.label.toUpperCase();
        } else {
          keputusanText = `NAIK KE KELAS ${gradeNum + 1}`;
        }
      }
    }
  }

  // Catatan Wali Kelas (berdasarkan input wali atau ringkasan nilai nyata, tidak mengarang jika belum ada nilai)
  const catatanWaliKelas =
    override?.catatanWaliKelas?.trim() ||
    (averageScore !== null
      ? `Ananda ${student?.name || ''} meraih nilai rata-rata ${averageScore} pada semester ini. Terus tingkatkan capaian belajar.`
      : '-');

  // Wali Kelas & Kepala Sekolah
  const waliKelas =
    teachers.find((t) => matchClass(t?.class, studentClass)) || teachers[0] || { name: 'Wali Kelas', nip: '-' };

  // Identitas Murid (1-18)
  const nisVal = student?.nopdkt || student?.nis || '-';
  const nisnVal = student?.nisn || '-';
  const ttlPlace = student?.pob || student?.tempatLahir || '';
  const ttlDate = formatIndoDate(student?.dob || student?.tanggalLahir || student?.tglLahir);
  const ttlFull =
    ttlPlace && ttlDate !== '-' ? `${ttlPlace}, ${ttlDate}` : ttlPlace || (ttlDate !== '-' ? ttlDate : '-');

  const rtRw =
    student?.rt || student?.rw ? ` RT ${student.rt || '00'}/RW ${student.rw || '00'}` : '';
  const alamatLengkap = `${student?.address || student?.alamat || '-'}${rtRw}`.trim();

  const identitasMurid: RaporStudentIdentityFields = {
    namaLengkap: student?.name || student?.nama || '-',
    noIndukNisn: `${nisVal} / ${nisnVal}`,
    nis: String(nisVal),
    nisn: String(nisnVal),
    ttl: ttlFull,
    jenisKelamin:
      student?.gender === 'L' || student?.jenisKelamin === 'L'
        ? 'Laki-laki'
        : student?.gender === 'P' || student?.jenisKelamin === 'P'
        ? 'Perempuan'
        : student?.gender || student?.jenisKelamin || '-',
    agama: student?.agama || 'Islam',
    statusDalamKeluarga: student?.statusDalamKeluarga || 'Anak Kandung',
    anakKe: String(student?.anakKe || '1'),
    alamatPesertaDidik: alamatLengkap,
    kecamatan: student?.kecamatan || identitasSekolah.kecamatan || '-',
    kabupatenKota: student?.kota || identitasSekolah.kota || '-',
    namaAyah: student?.namaAyah || student?.fatherName || '-',
    namaIbu: student?.namaIbu || student?.NamaIbu || student?.parentName || '-',
    alamatOrangTua: `${alamatLengkap}${student?.kecamatan ? `, ${student.kecamatan}` : ''}`,
    teleponRumah: student?.tlpAyah || student?.tlpIbu || student?.parentPhone || student?.noHp || '-',
    pekerjaanAyah: student?.pekerjaanAyah || student?.fatherJob || '-',
    pekerjaanIbu: student?.pekerjaanIbu || student?.motherJob || '-',
    namaWali: student?.namaWali || '-',
    alamatWali: student?.alamatWali || (student?.namaWali ? alamatLengkap : '-'),
    teleponWali: student?.tlpWali || '-',
    pekerjaanWali: student?.pekerjaanWali || '-',
    fotoUrl: student?.fotoUrl || student?.pasFoto || '',
  };

  const tanggalPembagian = isGenap
    ? identitasSekolah.tanggalRaporSem2
    : identitasSekolah.tanggalRaporSem1;

  return {
    student,
    semesterObj,
    isGenap,
    jenjangInfo,
    identitasSekolah,
    identitasMurid,
    grades,
    groupedGrades,
    averageScore,
    avgFormatif: avgOf((g) => g.formatif),
    avgSts: avgOf((g) => g.sts),
    avgSas: avgOf((g) => g.sas),
    kokurikulerText,
    kokurikulerTitle: kokurikulerCfg.namaKegiatan,
    ekskulRows,
    absence,
    keputusanText,
    catatanWaliKelas,
    tanggalPembagian,
    waliKelasName: waliKelas?.name || 'Wali Kelas',
    waliKelasNip: waliKelas?.nip || '-',
    kepsekName: identitasSekolah.namaKepalaSekolah,
    kepsekNip: identitasSekolah.nipKepalaSekolah,
  };
}
