import { db } from '../data/db';
import { Student } from '../types';
import {
  deduplicatePembayaranList,
  deduplicateTabunganList,
  deduplicateTagihanList,
  isStudentFinanceMatch,
  normalizePembayaranRow,
  normalizeTabunganRow,
  normalizeTagihanRow,
  parseDateString,
  parseNumeric,
  cleanKeterangan,
} from './keuanganNormalizers';
import {
  getStudentDocRequirement,
  getStudentDocValue,
  hasNoParents,
  isAyahDeceased,
  isIbuDeceased,
  STUDENT_DOC_CONFIGS,
} from './berkasRules';
import {
  calculateStudentKbmAttendance,
  getAttendancePredicate,
  getDistinctAcademicYearsFromLogs,
  MONTH_NAMES_ID,
} from './attendanceKbmEngine';
import { normalizeClassName, getGoogleDriveDirectImageUrl } from './utils';

export type LaporanPeriodeMode = 'semester' | 'bulanan';
export type LaporanSemesterType = 'Ganjil' | 'Genap' | 'Semua';

export interface LaporanSiswaFilter {
  tahunAjaran: string; // e.g. '2026/2027' or 'Semua'
  semester: LaporanSemesterType;
  periodeMode: LaporanPeriodeMode;
  monthIdx: number; // 0..11 (Jan..Dec)
}

export interface LaporanAttendanceData {
  hasData: boolean;
  hadir: number;
  izin: number;
  sakit: number;
  alpa: number;
  totalHari: number;
  percentage: number;
  predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Perhatian' | 'Belum Ada Data';
  predicateStatus: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Perhatian';
  detailLabel: string;
}

export interface LaporanTagihanItem {
  tagihanId: string;
  namaBiaya: string;
  periode: string;
  tahunAjaran: string;
  semester: string;
  tanggalTagihan: string;
  totalTagihan: number;
  totalBayar: number;
  sisaTagihan: number;
  status: string;
}

export interface LaporanFinanceData {
  totalTagihan: number;
  totalPembayaran: number;
  sisaTagihan: number;
  saldoTabungan: number;
  saldoTabunganAllTime: number;
  statusPembayaran: 'LUNAS' | 'BELUM LUNAS' | 'BELUM ADA TAGIHAN';
  tagihanItems: LaporanTagihanItem[];
  jumlahTagihan: number;
  jumlahLunas: number;
  jumlahBelumLunas: number;
}

export type DocVerifyStatus = 'LENGKAP' | 'BELUM DIVERIFIKASI' | 'BELUM LENGKAP';

export interface LaporanBerkasItem {
  key: string;
  label: string;
  shortLabel: string;
  required: boolean;
  ruleLabel: string;
  hasFile: boolean;
  fileUrl: string;
  verified: boolean;
  status: DocVerifyStatus;
  keterangan: string;
}

export interface LaporanBerkasData {
  overallStatus: DocVerifyStatus;
  requiredTotal: number;
  requiredUploaded: number;
  requiredVerified: number;
  missingItems: LaporanBerkasItem[];
  unverifiedItems: LaporanBerkasItem[];
  attentionItems: LaporanBerkasItem[];
  allItems: LaporanBerkasItem[];
}

export interface LaporanTabunganRow {
  nomor: number;
  tabunganId: string;
  tanggal: string;
  tanggalDisplay: string;
  jenis: 'SETOR' | 'TARIK';
  nominal: number;
  saldoSebelumnya: number;
  saldoAkhir: number;
  keterangan: string;
}

export interface LaporanTabunganData {
  openingSaldo: number;
  closingSaldo: number;
  closingSaldoAllTime: number;
  totalSetor: number;
  totalTarik: number;
  rows: LaporanTabunganRow[];
  totalRowsAllTime: number;
}

export interface LaporanSignatoryData {
  pengurusNama: string;
  pengurusJabatan: string;
  orangTuaNama: string;
  tempatCetak: string;
  tanggalCetak: string;
}

export interface LaporanSiswaReport {
  siswaId: string;
  nisn: string;
  nopdkt: string;
  namaLengkap: string;
  jenisKelamin: string;
  jenjang: string;
  kelas: string;
  fotoUrl: string;
  tahunAjaran: string;
  semester: LaporanSemesterType | 'Semua (Ganjil & Genap)';
  periodeLabel: string;
  startDate: string;
  endDate: string;
  kehadiran: LaporanAttendanceData;
  keuangan: LaporanFinanceData;
  berkas: LaporanBerkasData;
  tabungan: LaporanTabunganData;
  tandaTangan: LaporanSignatoryData;
  studentRaw: Student;
}

export function getStudentPrimaryId(student: Partial<Student> | any): string {
  if (!student) return '';
  return String(
    student.nopdkt ||
      student.NoPDKT ||
      student.noPdkt ||
      student.NoPdkt ||
      student.SiswaID ||
      student.siswaId ||
      student.id ||
      student.nis ||
      student.NIS ||
      ''
  ).trim();
}

export function resolveStudentJenjang(student: Partial<Student> | any): string {
  if (!student) return '-';
  const explicit = String(
    student.jenjang ||
      student.Jenjang ||
      student.paket ||
      student.Paket ||
      student.program ||
      ''
  ).trim();
  const kelas = String(
    student.class || student.kelas || student.KelasSaatini || student.Kelas || ''
  )
    .trim()
    .toUpperCase();

  if (explicit) {
    const up = explicit.toUpperCase();
    if (up === 'SD' || up.includes('PAKET A')) return 'Paket A (SD)';
    if (up === 'SMP' || up.includes('PAKET B')) return 'Paket B (SMP)';
    if (up === 'SMA' || up === 'SMK' || up.includes('PAKET C')) return 'Paket C (SMA)';
    return explicit;
  }

  if (kelas.includes('LULUS') || kelas.includes('ALUMNI')) return 'Alumni / Lulus';
  if (kelas.includes('PAKET A') || /\bSD\b/.test(kelas)) return 'Paket A (SD)';
  if (kelas.includes('PAKET B') || /\bSMP\b/.test(kelas)) return 'Paket B (SMP)';
  if (kelas.includes('PAKET C') || /\bSMA\b/.test(kelas) || /\bSMK\b/.test(kelas)) {
    return 'Paket C (SMA)';
  }

  const gradeMatch = kelas.match(/\b(1[0-2]|[1-9])\b/);
  if (gradeMatch) {
    const g = parseInt(gradeMatch[1], 10);
    if (g >= 1 && g <= 6) return 'Paket A (SD)';
    if (g >= 7 && g <= 9) return 'Paket B (SMP)';
    if (g >= 10 && g <= 12) return 'Paket C (SMA)';
  }

  if (/\b(XII|XI|X)\b/.test(kelas)) return 'Paket C (SMA)';
  if (/\b(IX|VIII|VII)\b/.test(kelas)) return 'Paket B (SMP)';
  if (/\b(VI|V|IV|III|II|I)\b/.test(kelas)) return 'Paket A (SD)';

  return '-';
}

export function formatTanggalIndonesia(ymd: string): string {
  if (!ymd || ymd === '-') return '-';
  const parsed = parseDateString(ymd);
  const m = parsed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const year = m[1];
  const monthIdx = parseInt(m[2], 10) - 1;
  const day = m[3];
  const shortMonths = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  return `${day} ${shortMonths[monthIdx] || m[2]} ${year}`;
}

export function formatRupiah(amount: number): string {
  const num = Number(amount || 0);
  const prefix = num < 0 ? '-Rp ' : 'Rp ';
  return `${prefix}${Math.abs(Math.round(num)).toLocaleString('id-ID')}`;
}

export function resolveReportDateRange(
  filter: LaporanSiswaFilter,
  fallbackTa: string = '2026/2027'
): {
  startDate: string;
  endDate: string;
  periodeLabel: string;
  tahunAjaranLabel: string;
  semesterLabel: LaporanSemesterType | 'Semua (Ganjil & Genap)';
} {
  const taRaw = String(filter.tahunAjaran || fallbackTa || '2026/2027').trim();
  const isAllTa = taRaw.toLowerCase() === 'semua' || taRaw === '';
  const matchYear = taRaw.match(/(\d{4})/);
  const baseStartYear = matchYear
    ? parseInt(matchYear[1], 10)
    : parseInt(String(fallbackTa).match(/(\d{4})/)?.[1] || '2026', 10);

  if (filter.periodeMode === 'bulanan') {
    const mIdx = Math.max(0, Math.min(11, Number(filter.monthIdx) || 0));
    if (isAllTa) {
      return {
        startDate: '',
        endDate: '',
        periodeLabel: `Bulanan — ${MONTH_NAMES_ID[mIdx]} (Semua TA)`,
        tahunAjaranLabel: 'Semua Tahun Ajaran',
        semesterLabel: 'Semua (Ganjil & Genap)',
      };
    }
    // Semester Ganjil: Jul-Dec (year = baseStartYear), Semester Genap: Jan-Jun (year = baseStartYear + 1)
    const calYear = mIdx >= 6 ? baseStartYear : baseStartYear + 1;
    const lastDay = new Date(calYear, mIdx + 1, 0).getDate();
    const mm = String(mIdx + 1).padStart(2, '0');
    const ddEnd = String(lastDay).padStart(2, '0');
    return {
      startDate: `${calYear}-${mm}-01`,
      endDate: `${calYear}-${mm}-${ddEnd}`,
      periodeLabel: `Bulanan — ${MONTH_NAMES_ID[mIdx]} ${calYear}`,
      tahunAjaranLabel: taRaw,
      semesterLabel: mIdx >= 6 ? 'Ganjil' : 'Genap',
    };
  }

  if (isAllTa) {
    return {
      startDate: '',
      endDate: '',
      periodeLabel: 'Semua Tahun Ajaran (Ganjil & Genap)',
      tahunAjaranLabel: 'Semua Tahun Ajaran',
      semesterLabel: 'Semua (Ganjil & Genap)',
    };
  }

  if (String(filter.semester || '').toLowerCase() === 'semua') {
    return {
      startDate: `${baseStartYear}-07-01`,
      endDate: `${baseStartYear + 1}-06-30`,
      periodeLabel: `Tahun Ajaran ${taRaw} (Ganjil & Genap)`,
      tahunAjaranLabel: taRaw,
      semesterLabel: 'Semua (Ganjil & Genap)',
    };
  }

  if (filter.semester === 'Genap') {
    const y = baseStartYear + 1;
    return {
      startDate: `${y}-01-01`,
      endDate: `${y}-06-30`,
      periodeLabel: `Semester Genap (Jan – Jun ${y})`,
      tahunAjaranLabel: taRaw,
      semesterLabel: 'Genap',
    };
  }

  return {
    startDate: `${baseStartYear}-07-01`,
    endDate: `${baseStartYear}-12-31`,
    periodeLabel: `Semester Ganjil (Jul – Des ${baseStartYear})`,
    tahunAjaranLabel: taRaw,
    semesterLabel: 'Ganjil',
  };
}

function isDateWithinRange(ymd: string, startDate: string, endDate: string): boolean {
  if (!startDate && !endDate) return true;
  if (!ymd) return false;
  if (startDate && ymd < startDate) return false;
  if (endDate && ymd > endDate) return false;
  return true;
}

function normalizeTaCompact(ta: any): string {
  return String(ta || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/-/g, '/');
}

function normalizeSemCompact(sem: any): string {
  const s = String(sem || '').trim().toLowerCase();
  if (s.includes('genap') || s === '2') return 'genap';
  if (s.includes('ganjil') || s === '1') return 'ganjil';
  return '';
}

function isValidUploadedUrlOrFile(val: string): boolean {
  if (!val) return false;
  const s = String(val).trim();
  if (!s) return false;
  const low = s.toLowerCase();
  if (
    low === '-' ||
    low === 'null' ||
    low === 'undefined' ||
    low === 'no' ||
    low === 'belum' ||
    low === 'tidak ada' ||
    low === 'kosong' ||
    low === 'n/a'
  ) {
    return false;
  }
  return (
    low.startsWith('http://') ||
    low.startsWith('https://') ||
    low.startsWith('data:image/') ||
    low.startsWith('data:application/pdf') ||
    low.startsWith('/uploads/') ||
    s.length > 10
  );
}

// Strict ID matcher for attendance rows (prevents homonymous student collisions)
function isStrictStudentAttendanceMatch(
  row: any,
  student: Student,
  isUniqueNameInSchool: boolean
): boolean {
  if (!row || !student) return false;

  const sId = String(student.id || '').replace(/^SIS_/i, '').trim().toLowerCase();
  const sNopdkt = String(
    student.nopdkt || student.NoPDKT || student.noPdkt || student.nis || ''
  ).trim();
  const sNopdktClean = sNopdkt.replace(/\D/g, '').replace(/^0+/, '');
  const sNisn = String(student.nisn || '').replace(/\D/g, '').trim();
  const sNisnNoZero = sNisn.replace(/^0+/, '');

  const rSiswaId = String(
    row.SiswaID || row.siswaId || row.studentId || row.idSiswa || ''
  )
    .replace(/^SIS_/i, '')
    .trim()
    .toLowerCase();
  const rNopdkt = String(
    row.NoPDKT || row.nopdkt || row.noPdkt || row.nis || row.NIS || ''
  ).trim();
  const rNopdktClean = rNopdkt.replace(/\D/g, '').replace(/^0+/, '');
  const rNisn = String(row.NISN || row.nisn || '').replace(/\D/g, '').trim();
  const rNisnNoZero = rNisn.replace(/^0+/, '');

  const hasAnyRowId = Boolean(rSiswaId || rNopdkt || rNisn);

  if (sNisn.length >= 6 && rNisn.length >= 6) {
    if (sNisn !== rNisn && sNisnNoZero !== rNisnNoZero) return false;
    return true;
  }
  if (sNopdktClean && rNopdktClean) {
    if (sNopdktClean !== rNopdktClean) return false;
    return true;
  }
  if (rSiswaId && sId) {
    const rClean = rSiswaId.replace(/\D/g, '').replace(/^0+/, '');
    const sClean = sId.replace(/\D/g, '').replace(/^0+/, '');
    if (rSiswaId === sId || (rClean && sClean && rClean === sClean) || (sNopdktClean && rClean === sNopdktClean)) {
      return true;
    }
    return false;
  }

  if (hasAnyRowId) return false;

  // Name fallback ONLY when row has NO ID AND student's name is unique in school
  if (!isUniqueNameInSchool) return false;
  const sName = String(student.name || student.nama || '').trim().toLowerCase();
  const rName = String(
    row.NamaSiswa || row.namaSiswa || row.studentName || row.nama || row.Nama || ''
  )
    .trim()
    .toLowerCase();
  if (!sName || !rName || sName !== rName) return false;

  const sClass = normalizeClassName(student.class || student.kelas || '');
  const rClass = normalizeClassName(row.Kelas || row.kelas || row.classId || row.rombel || '');
  if (sClass && rClass && sClass !== rClass) return false;
  return true;
}

export function buildStudentAttendanceSection(
  student: Student,
  allStudents: Student[],
  filter: LaporanSiswaFilter,
  range: { startDate: string; endDate: string; tahunAjaranLabel: string },
  fallbackTa?: string
): LaporanAttendanceData {
  if (!student) {
    return {
      hasData: false,
      hadir: 0,
      izin: 0,
      sakit: 0,
      alpa: 0,
      totalHari: 0,
      percentage: 0,
      predicate: 'Belum Ada Data',
      predicateStatus: 'Perlu Perhatian',
      detailLabel: 'Data siswa tidak ditemukan',
    };
  }

  const sNameNorm = String(student.name || student.nama || '').trim().toLowerCase();
  const sameNameCount = (allStudents || []).filter(
    (s) => s && String(s.name || s.nama || '').trim().toLowerCase() === sNameNorm
  ).length;
  const isUniqueNameInSchool = sameNameCount <= 1 && Boolean(sNameNorm);

  const rawAbsensi = [
    ...((db.get('absensi') as any[]) || []),
    ...((db.get('ABSENSI') as any[]) || []),
    ...((db.get('attendances') as any[]) || []),
    ...((db.get('attendance') as any[]) || []),
    ...((db.get('presensi_siswa') as any[]) || []),
    ...((db.get('REKAP_PRESENSI') as any[]) || []),
    ...((db.get('rekap_presensi') as any[]) || []),
    ...((db.get('kehadiran') as any[]) || []),
  ];

  const rawPerizinan = [
    ...((db.get('PERIZINAN') as any[]) || []),
    ...((db.get('perizinan_siswa') as any[]) || []),
    ...((db.get('perizinan') as any[]) || []),
  ];

  const studentAbsensiLogs = rawAbsensi.filter((rec) =>
    isStrictStudentAttendanceMatch(rec, student, isUniqueNameInSchool)
  );
  const studentPerizinanLogs = rawPerizinan.filter((rec) =>
    isStrictStudentAttendanceMatch(rec, student, isUniqueNameInSchool)
  );

  const isAllTa = String(filter.tahunAjaran || '').trim().toLowerCase() === 'semua';
  const isAllSem = String(filter.semester || '').trim().toLowerCase() === 'semua';
  const scope: 'monthly' | 'semester' | 'yearly' =
    filter.periodeMode === 'bulanan' ? 'monthly' : (isAllTa || isAllSem) ? 'yearly' : 'semester';

  const activeAcademicYears = isAllTa
    ? getDistinctAcademicYearsFromLogs(rawAbsensi, fallbackTa || '2026/2027')
    : undefined;

  const engineSemester: 'Ganjil' | 'Genap' =
    filter.semester === 'Genap' ? 'Genap' : 'Ganjil';

  const kbmResult = calculateStudentKbmAttendance(
    studentAbsensiLogs,
    undefined,
    filter.monthIdx,
    engineSemester,
    scope,
    {
      tahunAjaran: isAllTa ? 'Semua' : filter.tahunAjaran || fallbackTa,
      isAllTahunAjaran: isAllTa,
      student,
      perizinanLogs: studentPerizinanLogs,
      activeAcademicYears,
    }
  );

  if (kbmResult.total === 0 && kbmResult.effectiveDays === 0) {
    return {
      hasData: false,
      hadir: 0,
      izin: 0,
      sakit: 0,
      alpa: 0,
      totalHari: 0,
      percentage: 0,
      predicate: 'Belum Ada Data',
      predicateStatus: 'Perlu Perhatian',
      detailLabel: 'Belum ada hari efektif KBM maupun presensi pada periode ini',
    };
  }

  if (kbmResult.total === 0) {
    return {
      hasData: false,
      hadir: 0,
      izin: 0,
      sakit: 0,
      alpa: 0,
      totalHari: kbmResult.effectiveDays,
      percentage: 0,
      predicate: 'Belum Ada Data',
      predicateStatus: 'Perlu Perhatian',
      detailLabel: `0 Hadir dari ${kbmResult.effectiveDays} Hari Efektif KBM`,
    };
  }

  return {
    hasData: true,
    hadir: kbmResult.hadir,
    izin: kbmResult.izin,
    sakit: kbmResult.sakit,
    alpa: kbmResult.alpa,
    totalHari: kbmResult.effectiveDays,
    percentage: kbmResult.percentage,
    predicate: kbmResult.predicate,
    predicateStatus: kbmResult.predicate,
    detailLabel: `${kbmResult.hadir} Hadir dari ${kbmResult.effectiveDays} Hari Efektif KBM`,
  };
}

export function buildStudentTabunganLedger(
  student: Student,
  allStudents: Student[],
  range: { startDate: string; endDate: string }
): LaporanTabunganData {
  const allRawTabungan = [
    ...((db.get('keuangan_tabungan') as any[]) || []),
    ...((db.get('TABUNGAN') as any[]) || []),
    ...((db.get('tabungan') as any[]) || []),
    ...((db.get('savings') as any[]) || []),
    ...((db.get('tabungan_siswa') as any[]) || []),
  ];

  // Filter strictly for this student first, then deduplicate & normalize
  const matchedRaw = allRawTabungan.filter((r) => isStudentFinanceMatch(r, student));
  const dedupedRaw = deduplicateTabunganList(matchedRaw);

  interface NormalizedEntry {
    rawIndex: number;
    rawNo: number;
    tabunganId: string;
    tanggal: string;
    createdAt: string;
    jenis: 'SETOR' | 'TARIK';
    nominal: number;
    rawSaldoSebelum: number | null;
    rawSaldoAkhir: number | null;
    keterangan: string;
  }

  const entries: NormalizedEntry[] = dedupedRaw
    .map((raw, idx) => {
      const norm: any = normalizeTabunganRow(raw, idx, allStudents);
      const tgl = parseDateString(
        raw?.Tanggal || raw?.tanggal || norm.tanggal || norm.createdAt
      );
      const rawCreated = String(
        raw?.CreatedAt || raw?.createdAt || norm.createdAt || tgl || ''
      ).trim();
      const rawNoNum = Number(
        String(raw?.No ?? raw?.no ?? idx + 1).replace(/\D/g, '') || idx + 1
      );
      const jenis: 'SETOR' | 'TARIK' =
        String(norm.jenis || '').toUpperCase() === 'TARIK' ? 'TARIK' : 'SETOR';
      const nominal = Math.max(0, parseNumeric(norm.nominal ?? 0));

      const rawPrevCandidate =
        raw?.saldoSebelumnya ?? raw?.SaldoSebelumnya ?? norm.saldoSebelumnya;
      const rawEndCandidate =
        raw?.SaldoAkhir ?? raw?.saldoAkhir ?? raw?.Saldo ?? norm.saldo;

      const rawSaldoSebelum =
        rawPrevCandidate !== undefined &&
        rawPrevCandidate !== null &&
        String(rawPrevCandidate).trim() !== ''
          ? parseNumeric(rawPrevCandidate)
          : null;
      const rawSaldoAkhir =
        rawEndCandidate !== undefined &&
        rawEndCandidate !== null &&
        String(rawEndCandidate).trim() !== ''
          ? parseNumeric(rawEndCandidate)
          : null;

      const noteRaw = cleanKeterangan(
        raw?.Keterangan ??
          raw?.keterangan ??
          raw?.Catatan ??
          raw?.catatan ??
          norm.catatan ??
          norm.keterangan
      );

      const tabId = String(
        raw?.TabunganID || raw?.tabunganId || norm.id || `TAB_${idx + 1}`
      ).trim();

      return {
        rawIndex: idx,
        rawNo: isNaN(rawNoNum) ? idx + 1 : rawNoNum,
        tabunganId: tabId,
        tanggal: tgl || '1970-01-01',
        createdAt: rawCreated,
        jenis,
        nominal,
        rawSaldoSebelum,
        rawSaldoAkhir,
        keterangan:
          noteRaw || (jenis === 'SETOR' ? 'Setoran Tabungan' : 'Penarikan Tabungan'),
      };
    })
    .filter((e) => e.nominal > 0 || e.tabunganId);

  // Group by date ascending, then reconstruct chain order within same date via rawSaldoSebelum == cursorSaldo
  const byDate = new Map<string, NormalizedEntry[]>();
  entries.forEach((e) => {
    const arr = byDate.get(e.tanggal) || [];
    arr.push(e);
    byDate.set(e.tanggal, arr);
  });

  const sortedDates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
  const orderedEntries: NormalizedEntry[] = [];
  let cursorSaldo = 0;

  for (const dateKey of sortedDates) {
    const pool = [...(byDate.get(dateKey) || [])];
    // Sort baseline by createdAt, rawNo, tabunganId
    pool.sort((a, b) => {
      if (a.createdAt !== b.createdAt && a.createdAt && b.createdAt) {
        return a.createdAt.localeCompare(b.createdAt);
      }
      if (a.rawNo !== b.rawNo) return a.rawNo - b.rawNo;
      return a.tabunganId.localeCompare(b.tabunganId);
    });

    while (pool.length > 0) {
      let chosenIdx = pool.findIndex(
        (e) =>
          e.rawSaldoSebelum !== null &&
          Math.abs(e.rawSaldoSebelum - cursorSaldo) < 1
      );
      if (chosenIdx === -1) {
        chosenIdx = 0;
      }
      const next = pool.splice(chosenIdx, 1)[0];
      orderedEntries.push(next);
      cursorSaldo += next.jenis === 'SETOR' ? next.nominal : -next.nominal;
    }
  }

  // Enrich tarik keterangan with matching PEMBAYARAN TABUNGAN record if needed
  const allRawPembayaran = [
    ...((db.get('keuangan_pembayaran') as any[]) || []),
    ...((db.get('keuangan_invoices') as any[]) || []),
    ...((db.get('PEMBAYARAN') as any[]) || []),
    ...((db.get('INVOICE') as any[]) || []),
    ...((db.get('pembayaran') as any[]) || []),
  ];
  const studentPays = deduplicatePembayaranList(
    allRawPembayaran.filter((r) => isStudentFinanceMatch(r, student))
  ).map((r, i) => normalizePembayaranRow(r, i, allStudents));

  // Build full running-balance rows
  let running = 0;
  let openingSaldo = 0;
  let openingCaptured = false;
  let closingSaldo = 0;
  let totalSetor = 0;
  let totalTarik = 0;
  const rowsInPeriod: LaporanTabunganRow[] = [];

  for (const entry of orderedEntries) {
    const saldoSebelumnya = running;
    const saldoAkhir =
      entry.jenis === 'SETOR'
        ? saldoSebelumnya + entry.nominal
        : saldoSebelumnya - entry.nominal;
    running = saldoAkhir;

    const inPeriod = isDateWithinRange(entry.tanggal, range.startDate, range.endDate);

    if (range.startDate && entry.tanggal < range.startDate) {
      openingSaldo = saldoAkhir;
      closingSaldo = saldoAkhir;
      continue;
    }

    if (inPeriod) {
      if (!openingCaptured) {
        openingSaldo = saldoSebelumnya;
        openingCaptured = true;
      }
      closingSaldo = saldoAkhir;

      let ket = entry.keterangan;
      if (entry.jenis === 'TARIK') {
        const linkedPay = studentPays.find((p: any) => {
          const sameAmt = Math.abs(Number(p.nominal || p.total || 0) - entry.nominal) < 1;
          const sameDate = parseDateString(p.tanggal || p.tglBayar) === entry.tanggal;
          const viaTab = String(p.metodePembayaran || p.metode || '').toUpperCase().includes('TABUNGAN');
          return sameAmt && sameDate && viaTab;
        });
        const payDesc = linkedPay ? cleanKeterangan(linkedPay.catatan || linkedPay.keterangan) : '';
        if (payDesc && !ket.toLowerCase().includes(payDesc.toLowerCase().slice(0, 12))) {
          if (ket === 'Penarikan Tabungan' || ket.length < 15) {
            ket = `${ket} (${payDesc})`;
          }
        }
      }

      if (entry.jenis === 'SETOR') totalSetor += entry.nominal;
      else totalTarik += entry.nominal;

      rowsInPeriod.push({
        nomor: rowsInPeriod.length + 1,
        tabunganId: entry.tabunganId,
        tanggal: entry.tanggal,
        tanggalDisplay: formatTanggalIndonesia(entry.tanggal),
        jenis: entry.jenis,
        nominal: entry.nominal,
        saldoSebelumnya,
        saldoAkhir,
        keterangan: ket,
      });
    }
  }

  if (!range.startDate && !range.endDate) {
    closingSaldo = running;
  } else if (rowsInPeriod.length === 0) {
    closingSaldo = openingSaldo;
  }

  return {
    openingSaldo,
    closingSaldo,
    closingSaldoAllTime: running,
    totalSetor,
    totalTarik,
    rows: rowsInPeriod,
    totalRowsAllTime: orderedEntries.length,
  };
}

export function buildStudentFinanceSection(
  student: Student,
  allStudents: Student[],
  filter: LaporanSiswaFilter,
  range: { startDate: string; endDate: string },
  tabunganData: LaporanTabunganData
): LaporanFinanceData {
  const allRawTagihan = [
    ...((db.get('keuangan_tagihan') as any[]) || []),
    ...((db.get('TAGIHAN') as any[]) || []),
    ...((db.get('tagihan') as any[]) || []),
    ...((db.get('bills') as any[]) || []),
  ];
  const matchedTagihan = deduplicateTagihanList(
    allRawTagihan.filter((r) => isStudentFinanceMatch(r, student))
  ).map((r, i) => normalizeTagihanRow(r, i, allStudents));

  const allRawPembayaran = [
    ...((db.get('keuangan_pembayaran') as any[]) || []),
    ...((db.get('keuangan_invoices') as any[]) || []),
    ...((db.get('PEMBAYARAN') as any[]) || []),
    ...((db.get('INVOICE') as any[]) || []),
    ...((db.get('pembayaran') as any[]) || []),
    ...((db.get('payments') as any[]) || []),
  ];
  const matchedPembayaran = deduplicatePembayaranList(
    allRawPembayaran.filter((r) => isStudentFinanceMatch(r, student))
  ).map((r, i) => normalizePembayaranRow(r, i, allStudents));

  const filterTaCompact = normalizeTaCompact(filter.tahunAjaran);

  // Helper: tentukan kunci urut kronologis dari awal siswa (Tanggal -> Periode -> TahunAjaran -> TagihanID)
  const getBillChronoKey = (t: any): string => {
    const tgl = parseDateString(t.tanggalTagihan || t.jatuhTempo || '');
    if (tgl) return tgl;
    const per = String(t.periode || '').trim();
    if (/^\d{4}-\d{2}$/.test(per)) return `${per}-01`;
    const taDigits = normalizeTaCompact(t.tahunAjaranId).match(/^(\d{4})/);
    const semOrder = normalizeSemCompact(t.semesterId) === 'genap' ? '01-01' : '07-01';
    if (taDigits) {
      const startYr = parseInt(taDigits[1], 10);
      const yr = semOrder === '01-01' ? startYr + 1 : startYr;
      return `${yr}-${semOrder}`;
    }
    return '1970-01-01';
  };

  // 1. Ambil SEMUA tagihan siswa dari awal masuk sampai akhir periode laporan (berurutan kronologis)
  const filteredTagihan = [...matchedTagihan]
    .filter((t: any) => {
      if (filter.tahunAjaran === 'Semua') return true;
      const tgl = parseDateString(t.tanggalTagihan || t.jatuhTempo || '');
      if (tgl && range.endDate) return tgl <= range.endDate;
      const per = String(t.periode || '').trim();
      if (/^\d{4}-\d{2}$/.test(per) && range.endDate) {
        return per <= range.endDate.slice(0, 7);
      }
      const tTa = normalizeTaCompact(t.tahunAjaranId);
      if (tTa && filterTaCompact) return tTa <= filterTaCompact;
      return true;
    })
    .sort((a: any, b: any) => {
      const ka = getBillChronoKey(a);
      const kb = getBillChronoKey(b);
      if (ka !== kb) return ka.localeCompare(kb);
      const idA = String(a.id || a.tagihanId || '').trim();
      const idB = String(b.id || b.tagihanId || '').trim();
      return idA.localeCompare(idB, undefined, { numeric: true, sensitivity: 'base' });
    });

  const matchedTagihanIds = new Set<string>(
    filteredTagihan.map((t: any) => String(t.id || t.tagihanId || '').trim()).filter(Boolean)
  );

  // 2. Group payments by TagihanID & hitung pembayaran tanpa TagihanID sampai akhir periode laporan
  const paymentsByTagihanId = new Map<string, number>();
  let unlinkedPeriodPayments = 0;

  for (const p of matchedPembayaran as any[]) {
    const nom = Math.max(0, parseNumeric(p.nominal ?? p.total ?? 0));
    if (nom <= 0) continue;

    const pDate = parseDateString(p.tanggal || p.tglBayar || '');
    if (filter.tahunAjaran !== 'Semua' && pDate && range.endDate && pDate > range.endDate) {
      continue;
    }

    const pTagihanIds: string[] = [];
    if (p.tagihanId) pTagihanIds.push(String(p.tagihanId).trim());
    if (Array.isArray(p.tagihanIds)) {
      p.tagihanIds.forEach((tid: string) => {
        const clean = String(tid || '').trim();
        if (clean && !pTagihanIds.includes(clean)) pTagihanIds.push(clean);
      });
    }

    const linkedIdsInScope = pTagihanIds.filter((tid) => matchedTagihanIds.has(tid));

    if (linkedIdsInScope.length > 0) {
      if (linkedIdsInScope.length === 1) {
        const tid = linkedIdsInScope[0];
        paymentsByTagihanId.set(tid, (paymentsByTagihanId.get(tid) || 0) + nom);
      } else {
        // Multi-tagihan payment: allocate across referenced bills up to their gross amounts
        let remainingNom = nom;
        for (const tid of linkedIdsInScope) {
          if (remainingNom <= 0) break;
          const bill = filteredTagihan.find((t: any) => String(t.id || t.tagihanId) === tid);
          const billTotal = Number(bill?.totalTagihan || bill?.nominal || 0);
          const already = paymentsByTagihanId.get(tid) || 0;
          const alloc = Math.min(remainingNom, Math.max(0, billTotal - already) || remainingNom);
          paymentsByTagihanId.set(tid, already + alloc);
          remainingNom -= alloc;
        }
        if (remainingNom > 0) {
          const firstTid = linkedIdsInScope[0];
          paymentsByTagihanId.set(
            firstTid,
            (paymentsByTagihanId.get(firstTid) || 0) + remainingNom
          );
        }
      }
    } else if (pTagihanIds.length === 0) {
      // Truly unlinked direct payment up to end of report scope
      const pTa = normalizeTaCompact(p.tahunAjaranId);
      let inScope = true;
      if (filter.tahunAjaran !== 'Semua') {
        if (pDate && range.endDate) inScope = pDate <= range.endDate;
        else if (pTa && filterTaCompact) inScope = pTa <= filterTaCompact;
      }
      if (inScope) {
        unlinkedPeriodPayments += nom;
      }
    }
  }

  let totalTagihan = 0;
  let totalPembayaran = unlinkedPeriodPayments;
  let sisaTagihan = 0;
  let jumlahLunas = 0;
  let jumlahBelumLunas = 0;

  const tagihanItems: LaporanTagihanItem[] = filteredTagihan.map((t: any) => {
    const tId = String(t.id || t.tagihanId || '').trim();
    const gross = Math.max(0, Number(t.totalTagihan ?? t.nominalAsli ?? t.nominal ?? 0));
    const sheetPaid = Math.max(0, Number(t.totalBayar ?? t.paidAmount ?? 0));
    const ledgerPaid = paymentsByTagihanId.get(tId) || 0;

    // Anti double-count reconciliation: ambil nilai pembayaran terbayar tertinggi yang valid
    const paid = Math.max(sheetPaid, ledgerPaid);

    const sisa = Math.max(0, gross - paid);
    const lunas = gross === 0 || sisa <= 0 || (String(t.status || '').toUpperCase() === 'LUNAS' && ledgerPaid >= gross);
    const effectiveSisa = lunas && sisa === 0 ? 0 : sisa;

    totalTagihan += gross;
    totalPembayaran += paid;
    sisaTagihan += effectiveSisa;

    if (effectiveSisa <= 0 && gross > 0) jumlahLunas++;
    else if (effectiveSisa > 0) jumlahBelumLunas++;

    return {
      tagihanId: tId,
      namaBiaya: String(t.namaBiaya || 'Tagihan Biaya').trim(),
      periode: String(t.periode || '-'),
      tahunAjaran: String(t.tahunAjaranId || ''),
      semester: String(t.semesterId || ''),
      tanggalTagihan: String(t.tanggalTagihan || ''),
      totalTagihan: gross,
      totalBayar: paid,
      sisaTagihan: effectiveSisa,
      status: effectiveSisa <= 0 ? 'LUNAS' : paid > 0 ? 'SEBAGIAN' : 'BELUM BAYAR',
    };
  });

  // Never mix Saldo Tabungan into Pembayaran Tagihan
  const statusPembayaran: LaporanFinanceData['statusPembayaran'] =
    filteredTagihan.length === 0 && totalTagihan === 0
      ? 'BELUM ADA TAGIHAN'
      : sisaTagihan <= 0
      ? 'LUNAS'
      : 'BELUM LUNAS';

  return {
    totalTagihan,
    totalPembayaran,
    sisaTagihan,
    saldoTabungan: tabunganData.closingSaldo,
    saldoTabunganAllTime: tabunganData.closingSaldoAllTime,
    statusPembayaran,
    tagihanItems,
    jumlahTagihan: tagihanItems.length,
    jumlahLunas,
    jumlahBelumLunas,
  };
}

export function buildStudentBerkasSection(student: Student): LaporanBerkasData {
  if (!student) {
    return {
      overallStatus: 'BELUM LENGKAP',
      requiredTotal: 0,
      requiredUploaded: 0,
      requiredVerified: 0,
      missingItems: [],
      unverifiedItems: [],
      attentionItems: [],
      allItems: [],
    };
  }
  const spmbFilesList = ((db.get('spmb_files') as any[]) || []).filter(
    (f) =>
      f &&
      (String(f.siswaId || f.SiswaID || f.nopdkt || '') === getStudentPrimaryId(student) ||
        (student.registrationCode && f.regCode === student.registrationCode))
  );

  const isDocExplicitlyVerified = (docKey: string, hasFile: boolean): boolean => {
    if (!hasFile) return false;
    const verifiedMap = (student as any).verifiedDocs || (student as any).berkasVerifiedMap;
    if (verifiedMap && typeof verifiedMap === 'object') {
      if (verifiedMap[docKey] === true) return true;
      const statusStr = String(verifiedMap[docKey] || '').toUpperCase();
      if (statusStr === 'VERIFIED' || statusStr === 'VALID' || statusStr === 'LENGKAP') {
        return true;
      }
    }
    if ((student as any).berkasVerified === true) return true;
    const spmbMatch = spmbFilesList.find(
      (f) => f.docKey === docKey || f.key === docKey || f.jenisDokumen === docKey
    );
    if (
      spmbMatch &&
      (spmbMatch.verified === true ||
        ['VALID', 'VERIFIED', 'LENGKAP'].includes(String(spmbMatch.status || '').toUpperCase()))
    ) {
      return true;
    }
    return false;
  };

  let requiredTotal = 0;
  let requiredUploaded = 0;
  let requiredVerified = 0;

  const allItems: LaporanBerkasItem[] = STUDENT_DOC_CONFIGS.map((cfg) => {
    const key = String(cfg.key);
    const req = getStudentDocRequirement(key, student);
    const rawVal = getStudentDocValue(student, key);
    const hasFile = isValidUploadedUrlOrFile(rawVal);
    // Opsi 1: Semua berkas yang sudah diunggah otomatis dianggap lengkap/valid
    const verified = hasFile ? true : isDocExplicitlyVerified(key, hasFile);

    let status: DocVerifyStatus = 'BELUM LENGKAP';
    let keterangan = req.required ? 'Berkas wajib belum diserahkan' : 'Opsional — belum diunggah';

    if (hasFile) {
      status = 'LENGKAP';
      keterangan = 'Berkas sudah terunggah & tersedia';
    }

    if (req.required) {
      requiredTotal++;
      if (hasFile) requiredUploaded++;
      if (verified) requiredVerified++;
    }

    return {
      key,
      label: cfg.shortLabel,
      shortLabel: cfg.shortLabel,
      required: req.required,
      ruleLabel: req.ruleLabel,
      hasFile,
      fileUrl: hasFile ? rawVal : '',
      verified,
      status,
      keterangan,
    };
  });

  const missingItems = allItems.filter((it) => it.required && !it.hasFile);
  const unverifiedItems: LaporanBerkasItem[] = [];

  const attentionItems = [...missingItems];

  const overallStatus: DocVerifyStatus =
    missingItems.length > 0 ? 'BELUM LENGKAP' : 'LENGKAP';

  return {
    overallStatus,
    requiredTotal,
    requiredUploaded,
    requiredVerified,
    missingItems,
    unverifiedItems,
    attentionItems,
    allItems,
  };
}

const PLACEHOLDER_NAMES = new Set([
  '-',
  '',
  'orang tua',
  'wali murid',
  'orang tua murid',
  'pimpinan rombel ktct',
  'administrator sistem',
  'operator sistem',
  'bendahara rombel',
]);

function isRealPersonName(name: any): boolean {
  const clean = String(name || '').trim();
  if (!clean || clean.length < 2) return false;
  const low = clean.toLowerCase();
  if (PLACEHOLDER_NAMES.has(low)) return false;
  if (low.includes('(alm') || low.includes('almarhum')) return false;
  return true;
}

export function resolvePengurusConfig(settings: any): {
  nama: string;
  jabatan: string;
} {
  const profil = (db.getSingle('profil_sekolah') as any) || {};
  const struktur = [
    ...((db.get('struktur_organisasi') as any[]) || []),
    ...((db.get('STRUKTUR_ORGANISASI') as any[]) || []),
  ];

  // 1. Struktur Organisasi (active Kepala Sekolah / Ketua / Pengurus)
  const topLeader = struktur.find(
    (p) =>
      p &&
      String(p.status || 'Aktif').toLowerCase() === 'aktif' &&
      isRealPersonName(p.namaPejabat || p.NamaPejabat) &&
      (String(p.levelHierarki || p.LevelHierarki || '').toLowerCase().includes('kepala') ||
        String(p.jabatan || p.Jabatan || '').toLowerCase().includes('ketua') ||
        String(p.jabatan || p.Jabatan || '').toLowerCase().includes('pengurus') ||
        String(p.jabatan || p.Jabatan || '').toLowerCase().includes('kepala'))
  );
  if (topLeader) {
    const nama = [topLeader.namaPejabat || topLeader.NamaPejabat, topLeader.gelar || topLeader.Gelar]
      .filter(Boolean)
      .join(', ')
      .trim();
    const jabatan = String(topLeader.jabatan || topLeader.Jabatan || 'Pengurus Rombongan Belajar').trim();
    return { nama, jabatan };
  }

  // 2. profil_sekolah or settings explicit principalName (must pass placeholder check)
  const candProfil = String(profil.principalName || '').trim();
  if (isRealPersonName(candProfil)) {
    return {
      nama: candProfil,
      jabatan: String(profil.principalTitle || 'Pengurus Rombongan Belajar KTCT Tambora').trim(),
    };
  }

  const candSetting = String(settings?.principalName || settings?.ketuaRombel || settings?.pengurusNama || '').trim();
  if (isRealPersonName(candSetting)) {
    return {
      nama: candSetting,
      jabatan: String(settings?.pengurusJabatan || 'Pengurus Rombongan Belajar KTCT Tambora').trim(),
    };
  }

  // 3. Guru with Pengurus / Ketua / Kepala Jabatan
  const gurus = [
    ...((db.get('teachers') as any[]) || []),
    ...((db.get('GURU') as any[]) || []),
  ];
  const guruLeader = gurus.find((g) => {
    const jab = String(g?.jabatan || g?.Jabatan || '').toLowerCase();
    const nama = g?.name || g?.nama || g?.Nama || g?.NamaLengkap;
    return (
      isRealPersonName(nama) &&
      jab &&
      jab !== 'none' &&
      (jab.includes('kepala') || jab.includes('ketua') || jab.includes('koordinator') || jab.includes('pengurus'))
    );
  });
  if (guruLeader) {
    return {
      nama: String(guruLeader.name || guruLeader.nama || guruLeader.Nama || guruLeader.NamaLengkap).trim(),
      jabatan: String(guruLeader.jabatan || guruLeader.Jabatan || 'Pengurus Rombongan Belajar').trim(),
    };
  }

  // Return blank name if none configured — never invent fictitious pengurus names
  return {
    nama: '',
    jabatan: 'Pengurus Rombongan Belajar Karang Taruna Kecamatan Tambora',
  };
}

export function resolveParentName(student: Student): string {
  if (!student) return '';
  const sId = getStudentPrimaryId(student);
  const sNisn = String(student.nisn || '').trim();
  const sNopdkt = String(student.nopdkt || student.NoPDKT || student.noPdkt || '').trim();

  const orangTuaList = [
    ...((db.get('orang_tua') as any[]) || []),
    ...((db.get('ORANG_TUA') as any[]) || []),
  ];

  const matchedOrtu = orangTuaList.filter((o) => {
    if (!o) return false;
    const oSid = String(o.SiswaID || o.siswaId || o.NoPDKT || o.nopdkt || '').trim();
    const oNisn = String(o.NISN || o.nisn || '').trim();
    if (sNopdkt && oSid && (oSid === sNopdkt || oSid.replace(/^0+/, '') === sNopdkt.replace(/^0+/, ''))) {
      return true;
    }
    if (sId && oSid && (oSid === sId || oSid.replace(/^0+/, '') === sId.replace(/^0+/, ''))) {
      return true;
    }
    if (sNisn.length >= 6 && oNisn && oNisn === sNisn) return true;
    return false;
  });

  // Prefer Ayah/Ibu/Wali who is living & has a real name
  const rankHubungan = (hub: string): number => {
    const h = String(hub || '').toLowerCase();
    if (h.includes('ayah')) return 1;
    if (h.includes('ibu')) return 2;
    if (h.includes('wali')) return 3;
    return 4;
  };

  const sortedOrtu = [...matchedOrtu].sort(
    (a, b) => rankHubungan(a.Hubungan || a.hubungan) - rankHubungan(b.Hubungan || b.hubungan)
  );
  for (const row of sortedOrtu) {
    const cand = String(row.Nama || row.nama || row.NamaOrangTua || '').trim();
    if (isRealPersonName(cand)) return cand;
  }

  const directCandidates = [
    student.namaAyah || (student as any).NamaAyah || student.fatherName,
    student.namaIbu || (student as any).NamaIbu || student.motherName,
    student.namaWali || (student as any).NamaWali || student.guardianName,
    (student as any).parentName,
  ];
  for (const c of directCandidates) {
    if (isRealPersonName(c)) return String(c).trim();
  }

  return '';
}

export function buildLaporanSiswa(
  student: Student,
  allStudents: Student[],
  settings: any,
  filter: LaporanSiswaFilter
): LaporanSiswaReport {
  const defaultTa = String(settings?.tahunPelajaran || '2026/2027').trim();
  const range = resolveReportDateRange(filter, defaultTa);

  // Rincian Tagihan, Ringkasan Keuangan & Rincian Mutasi Tabungan menampilkan semua Tahun Ajaran & Semester (tanpa filter periode),
  // sedangkan Persentase Kehadiran tetap mengikuti filter Semester & Tahun Ajaran.
  const unfilteredFinanceRange = { startDate: '', endDate: '' };
  const unfilteredFinanceFilter: LaporanSiswaFilter = {
    ...filter,
    tahunAjaran: 'Semua',
  };

  const tabungan = buildStudentTabunganLedger(student, allStudents, unfilteredFinanceRange);
  const keuangan = buildStudentFinanceSection(
    student,
    allStudents,
    unfilteredFinanceFilter,
    unfilteredFinanceRange,
    tabungan
  );
  const kehadiran = buildStudentAttendanceSection(student, allStudents, filter, range, defaultTa);
  const berkas = buildStudentBerkasSection(student);

  const pengurus = resolvePengurusConfig(settings);
  const orangTuaNama = resolveParentName(student);

  const rawFoto =
    getStudentDocValue(student, 'fotoUrl') ||
    student?.fotoUrl ||
    student?.pasFoto ||
    (student as any)?.PasFoto ||
    (student as any)?.foto ||
    '';

  const fotoUrl = isValidUploadedUrlOrFile(rawFoto)
    ? getGoogleDriveDirectImageUrl(rawFoto.trim())
    : '';

  const nowJakarta = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  return {
    siswaId: getStudentPrimaryId(student),
    nisn: String(student?.nisn || (student as any)?.NISN || '-').trim() || '-',
    nopdkt:
      String(student?.nopdkt || student?.NoPDKT || student?.noPdkt || student?.nis || '-').trim() ||
      '-',
    namaLengkap: String(student?.name || student?.nama || (student as any)?.Nama || 'Siswa').trim(),
    jenisKelamin: String(student?.gender || student?.jenisKelamin || 'L').trim(),
    jenjang: resolveStudentJenjang(student),
    kelas: String(student?.class || student?.kelas || (student as any)?.KelasSaatini || '-').trim() || '-',
    fotoUrl,
    tahunAjaran: range.tahunAjaranLabel,
    semester: range.semesterLabel,
    periodeLabel: range.periodeLabel,
    startDate: range.startDate,
    endDate: range.endDate,
    kehadiran,
    keuangan,
    berkas,
    tabungan,
    tandaTangan: {
      pengurusNama: pengurus.nama,
      pengurusJabatan: pengurus.jabatan,
      orangTuaNama,
      tempatCetak: 'Jakarta',
      tanggalCetak: nowJakarta,
    },
    studentRaw: student,
  };
}

export function getAvailableTahunAjaran(settings?: any): string[] {
  const set = new Set<string>();
  const activeTa = String(settings?.tahunPelajaran || '2026/2027').trim();
  if (activeTa) set.add(activeTa);

  const taSheet = [
    ...((db.get('TAHUN_AJARAN') as any[]) || []),
    ...((db.get('tahun_ajaran') as any[]) || []),
  ];
  taSheet.forEach((r) => {
    const val = String(r?.TahunAjaran || r?.tahunAjaran || r?.nama || r?.Nama || '').trim();
    if (val && /\d{4}/.test(val)) set.add(val);
  });

  const tagihanSheet = [
    ...((db.get('TAGIHAN') as any[]) || []),
    ...((db.get('keuangan_tagihan') as any[]) || []),
  ];
  tagihanSheet.forEach((t) => {
    const val = String(t?.TahunAjaran || t?.tahunAjaranId || t?.tahunAjaran || '').trim();
    if (val && /\d{4}\/\d{4}/.test(val)) set.add(val);
  });

  ['2026/2027', '2025/2026', '2024/2025'].forEach((d) => set.add(d));
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function getAvailableKelas(students: Student[]): string[] {
  const set = new Set<string>();
  students.forEach((s) => {
    const k = String(s.class || s.kelas || (s as any).KelasSaatini || '').trim();
    if (k && k !== '-') set.add(k);
  });
  return Array.from(set).sort((a, b) => {
    const numA = parseInt(a.replace(/\D/g, ''), 10);
    const numB = parseInt(b.replace(/\D/g, ''), 10);
    if (!isNaN(numA) && !isNaN(numB) && numA !== numB) return numA - numB;
    return a.localeCompare(b);
  });
}

export function formatLaporanHeaderSubtitle(
  report: Pick<LaporanSiswaReport, 'tahunAjaran' | 'semester' | 'periodeLabel'>
): string {
  const taRaw = String(report.tahunAjaran || '').trim();
  const semRaw = String(report.semester || '').trim();
  const perRaw = String(report.periodeLabel || '').trim();

  const isAllTa = taRaw.toLowerCase().includes('semua');
  const isAllSem = semRaw.toLowerCase().includes('semua');
  const isMonthly = perRaw.toLowerCase().startsWith('bulanan');
  const monthText = isMonthly
    ? perRaw.replace(/^Bulanan\s*[—-]\s*/i, '').replace(/\s*\(Semua TA\)\s*$/i, '').trim()
    : '';

  if (isAllTa) {
    if (isMonthly && monthText) {
      return `Semua Tahun Ajaran • ${monthText}`;
    }
    return 'Semua Tahun Ajaran • Semua Semester';
  }

  if (isMonthly && monthText) {
    return `Tahun Ajaran ${taRaw} • Semester ${semRaw} • ${monthText}`;
  }

  if (isAllSem) {
    return `Tahun Ajaran ${taRaw} • Semua Semester`;
  }

  return `Tahun Ajaran ${taRaw} • Semester ${semRaw}`;
}

