import { Student } from '../types';
import { db } from '../data/db';
import { formatClassLabel } from '../lib/utils';

export const BASE_ANNUAL_STATUS_YEARS = ['2023', '2024', '2025', '2026', '2027'] as const;

export const STUDENT_ANNUAL_STATUS_OPTIONS = [
  'Aktif',
  'Naik Kelas',
  'Tinggal Kelas',
  'Tidak Naik Kelas',
  'Tidak Lulus',
  'Lulus',
  'Tidak Aktif',
  'Pindah',
  'Keluar',
  'Meninggal',
  'Tidak',
] as const;

export interface HierarchyRowItem {
  nisNopdkt: string;
  angkatan: string;
  tahunPelajaran: string;
  kelas: string;
  kelasAsal: string;
  kelasTujuan: string;
  statusKenaikan: string;
  keterangan: string;
  tone: 'emerald' | 'sky' | 'amber' | 'rose' | 'indigo';
  yearStart: number;
}

export interface KenaikanKelasGeneratedRecord {
  KenaikanID: string;
  TAHUNMASUK: string;
  SiswaID: string;
  NISN: string;
  NamaSiswa: string;
  KelasAsal: string;
  KelasTujuan: string;
  KelasAsalID: string;
  KelasTujuanID: string;
  TahunAjaran: string;
  TahunAjaranID: string;
  Semester: string;
  SemesterID: string;
  Status: string;
  StatusKenaikan: string;
  Keputusan: string;
  CatatanKeputusan: string;
  Tanggal: string;
  TanggalProses: string;
  CreatedAt: string;
  UpdatedAt: string;
}

export function getStudentAnnualStatusYears(
  students?: Array<Partial<Student>>,
  activeAcademicYear: string = '2026/2027'
): string[] {
  const yearSet = new Set<string>(BASE_ANNUAL_STATUS_YEARS);
  const activeStart = parseInt(String(activeAcademicYear || '2026/2027').match(/\d{4}/)?.[0] || '2026', 10);
  if (!isNaN(activeStart) && activeStart >= 2023 && activeStart <= 2040) {
    for (let y = 2023; y <= Math.max(2027, activeStart + 1); y++) {
      yearSet.add(String(y));
    }
  }
  (students || []).forEach((st) => {
    if (!st || typeof st !== 'object') return;
    Object.keys(st).forEach((key) => {
      if (/^20\d{2}$/.test(key)) {
        yearSet.add(key);
      }
    });
  });
  return Array.from(yearSet).sort((a, b) => Number(a) - Number(b));
}

export function extractAnnualYearStatuses(raw: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;

  const candidateYears = new Set<string>(BASE_ANNUAL_STATUS_YEARS);
  Object.keys(raw).forEach((k) => {
    const trimmed = String(k || '').trim();
    if (/^20\d{2}$/.test(trimmed)) {
      candidateYears.add(trimmed);
    } else {
      const m = trimmed.match(/^(20\d{2})\/20\d{2}$/);
      if (m) candidateYears.add(m[1]);
    }
  });

  candidateYears.forEach((yr) => {
    const taKey = `${yr}/${Number(yr) + 1}`;
    const rawVal =
      raw[yr] !== undefined && raw[yr] !== null && String(raw[yr]).trim() !== ''
        ? raw[yr]
        : raw[taKey];
    if (rawVal !== undefined && rawVal !== null) {
      const s = String(rawVal).trim();
      if (s && s !== 'undefined' && s !== 'null') {
        out[yr] = s === '-' ? '' : s;
      } else {
        out[yr] = '';
      }
    }
  });

  return out;
}

export function getStudentYearStatus(
  student: Partial<Student> | null | undefined,
  year: number | string
): string {
  if (!student) return '';
  const yrStr = String(year).trim();
  const sAny = student as any;
  const yrNum = parseInt(yrStr, 10);
  const taKey = !isNaN(yrNum) ? `${yrNum}/${yrNum + 1}` : '';

  const candidates = [
    sAny[yrStr],
    !isNaN(yrNum) ? sAny[yrNum] : undefined,
    taKey ? sAny[taKey] : undefined,
  ];

  for (const cand of candidates) {
    if (cand === undefined || cand === null) continue;
    const val = String(cand).trim();
    if (val && val !== '-' && val !== 'undefined' && val !== 'null') {
      return val;
    }
  }
  return '';
}

export type YearStatusOutcomeKind =
  | 'empty'
  | 'naik'
  | 'tinggal'
  | 'tidak_lulus'
  | 'lulus'
  | 'tidak_aktif'
  | 'pindah'
  | 'keluar'
  | 'meninggal'
  | 'tidak'
  | 'aktif';

export interface ParsedYearStatusOutcome {
  kind: YearStatusOutcomeKind;
  raw: string;
  repeatsGrade: boolean;
  terminatesAfter: boolean;
}

export function parseYearStatusOutcome(rawVal: string): ParsedYearStatusOutcome {
  const raw = String(rawVal || '').trim();
  if (!raw || raw === '-') {
    return { kind: 'empty', raw: '', repeatsGrade: false, terminatesAfter: false };
  }
  const low = raw.toLowerCase();

  if (low.includes('tidak lulus')) {
    return { kind: 'tidak_lulus', raw, repeatsGrade: true, terminatesAfter: false };
  }
  if (low.includes('tinggal') || low.includes('tidak naik') || low.includes('mengulang')) {
    return { kind: 'tinggal', raw, repeatsGrade: true, terminatesAfter: false };
  }
  if (low.includes('meninggal') || low.includes('wafat')) {
    return { kind: 'meninggal', raw, repeatsGrade: false, terminatesAfter: true };
  }
  if (low.includes('pindah') || low.includes('mutasi')) {
    return { kind: 'pindah', raw, repeatsGrade: false, terminatesAfter: true };
  }
  if (low.includes('keluar') || low.includes('drop') || low === 'do') {
    return { kind: 'keluar', raw, repeatsGrade: false, terminatesAfter: true };
  }
  if (low.includes('lulus') || low.includes('alumni') || low.includes('tamat')) {
    return { kind: 'lulus', raw, repeatsGrade: false, terminatesAfter: true };
  }
  if (low.includes('tidak aktif') || low.includes('nonaktif') || low.includes('non-aktif') || low.includes('jarang')) {
    return { kind: 'tidak_aktif', raw, repeatsGrade: true, terminatesAfter: false };
  }
  if (low === 'tidak' || low === 'tdk' || low === 'no') {
    return { kind: 'tidak', raw, repeatsGrade: true, terminatesAfter: false };
  }
  if (low.includes('naik')) {
    return { kind: 'naik', raw, repeatsGrade: false, terminatesAfter: false };
  }
  if (low.includes('aktif')) {
    return { kind: 'aktif', raw, repeatsGrade: false, terminatesAfter: false };
  }
  return { kind: 'aktif', raw, repeatsGrade: false, terminatesAfter: false };
}

export function mapPromotionStatusToYearStatus(statusKenaikan: string, studentStatus?: string): string {
  const low = String(statusKenaikan || '').toLowerCase();
  const stLow = String(studentStatus || '').toLowerCase();

  if (low.includes('tidak lulus')) return 'Tidak Lulus';
  if (low.includes('tidak naik')) return 'Tidak Naik Kelas';
  if (low.includes('tinggal') || low.includes('mengulang')) {
    if (stLow.includes('tidak aktif') || stLow.includes('nonaktif')) return 'Tidak Aktif';
    return 'Tinggal Kelas';
  }
  if (low.includes('meninggal') || low.includes('wafat')) return 'Meninggal';
  if (low.includes('pindah') || low.includes('mutasi')) return 'Pindah';
  if (low.includes('keluar') || low.includes('drop')) return 'Keluar';
  if (low.includes('lulus')) return 'Lulus';
  if (low.includes('tidak aktif') || low.includes('nonaktif')) return 'Tidak Aktif';
  if (low.includes('naik')) return 'Naik Kelas';
  if (low.includes('aktif')) return 'Aktif';
  return String(statusKenaikan || '').trim();
}

export function isStudentPromotionRowMatch(row: any, student: Partial<Student> | null | undefined): boolean {
  if (!row || !student) return false;
  const sAny = student as any;
  const targetId = String(student.id || '').trim().toLowerCase();
  const targetNisn = String(student.nisn || sAny.NISN || '').replace(/\D/g, '');
  const targetNis = String(student.nis || sAny.nopdkt || sAny.NoPDKT || sAny.noPdkt || '').trim().toLowerCase();
  const targetName = String(student.name || sAny.nama || '').trim().toLowerCase();

  const rowSiswaId = String(row.SiswaID || row.siswaId || row.studentId || row.NoPDKT || row.nopdkt || '').trim().toLowerCase();
  const rowNisn = String(row.NISN || row.nisn || '').replace(/\D/g, '');
  const rowName = String(row.NamaSiswa || row.namaSiswa || row.studentName || '').trim().toLowerCase();

  if (targetId && rowSiswaId && rowSiswaId === targetId) return true;
  if (targetNis && rowSiswaId && rowSiswaId === targetNis) return true;
  if (targetNisn && rowNisn && rowNisn === targetNisn) return true;
  if (targetName && rowName && rowName === targetName) return true;
  return false;
}

function formatKelasLabelWithPaket(num: number, fallbackRaw: string): string {
  if (isNaN(num) || num <= 0) return fallbackRaw || '-';
  if (num <= 6) return `Kelas ${num} (Paket A)`;
  if (num <= 9) return `Kelas ${num} (Paket B)`;
  return `Kelas ${num} (Paket C)`;
}

export function buildStudentClassHierarchy(
  student: Partial<Student> | null | undefined,
  activeAcademicYear: string = '2026/2027',
  promotionSourcesInput?: any[],
  graduationSourcesInput?: any[]
): {
  tahunMasukRaw: string;
  tahunPelajaranMasuk: string;
  rows: HierarchyRowItem[];
} {
  const activeTa = String(activeAcademicYear || '2026/2027').trim();
  if (!student) {
    return {
      tahunMasukRaw: '-',
      tahunPelajaranMasuk: activeTa,
      rows: [],
    };
  }

  const sAny = student as any;
  const nisNopdkt = String(
    student.nopdkt || sAny.NoPDKT || sAny.noPdkt || student.nis || sAny.NIS || '-'
  ).trim();
  const rawEntry = String(
    sAny.tahunMasuk || sAny.TahunMasuk || sAny.entryYear || ''
  ).trim();
  const parsedEntryYear = parseInt(rawEntry.match(/\d{4}/)?.[0] || '', 10);
  const activeStartYear = parseInt(activeTa.match(/\d{4}/)?.[0] || '2026', 10);

  // Perpanjang batas akhir bila ada kolom tahun di Sheet SISWA (> activeStartYear) yang sudah diisi eksplisit
  let maxExplicitSheetYear = activeStartYear;
  Object.keys(sAny).forEach((k) => {
    if (/^20\d{2}$/.test(k)) {
      const yNum = parseInt(k, 10);
      if (!isNaN(yNum) && yNum > maxExplicitSheetYear && getStudentYearStatus(student, yNum)) {
        maxExplicitSheetYear = yNum;
      }
    }
  });
  const horizonEndYear = Math.min(activeStartYear + 2, Math.max(activeStartYear, maxExplicitSheetYear));

  const tahunPelajaranMasuk = !isNaN(parsedEntryYear)
    ? `${parsedEntryYear}/${parsedEntryYear + 1}`
    : (rawEntry || activeTa);

  const currentKelasRaw = String(student.class || sAny.kelas || '-').trim();
  const currentKelasDigits = parseInt(currentKelasRaw.replace(/\D/g, ''), 10);
  const currentStatusRaw = String(student.status || 'Aktif').trim();
  const currentStatusLower = currentStatusRaw.toLowerCase();

  const allPromos = promotionSourcesInput ?? [
    ...((db.get<any>('academic_promotions') || []) as any[]),
    ...((db.get<any>('kenaikan_kelas') || []) as any[]),
    ...((db.get<any>('KENAIKAN_KELAS') || []) as any[]),
  ];
  const promotionSources = allPromos.filter((r) => isStudentPromotionRowMatch(r, student));

  const allGrads = graduationSourcesInput ?? [
    ...((db.get<any>('academic_graduations') || []) as any[]),
    ...((db.get<any>('kelulusan') || []) as any[]),
    ...((db.get<any>('KELULUSAN') || []) as any[]),
  ];
  const graduationSources = allGrads.filter((r) => isStudentPromotionRowMatch(r, student));

  const rows: HierarchyRowItem[] = [];

  if (!isNaN(parsedEntryYear) && parsedEntryYear <= horizonEndYear && horizonEndYear - parsedEntryYear <= 12) {
    const elapsedYears = horizonEndYear - parsedEntryYear;

    const anchoredGrades: Array<number | null> = new Array(elapsedYears + 1).fill(null);
    const promosByIdx: Array<any | null> = new Array(elapsedYears + 1).fill(null);
    const gradsByIdx: Array<any | null> = new Array(elapsedYears + 1).fill(null);
    const sheetOutcomesByIdx: Array<ParsedYearStatusOutcome> = new Array(elapsedYears + 1);
    const usePromoByIdx: boolean[] = new Array(elapsedYears + 1).fill(false);
    const stepDelta: number[] = new Array(elapsedYears + 1).fill(1);

    for (let i = 0; i <= elapsedYears; i++) {
      const yrStart = parsedEntryYear + i;
      const sheetOutcome = parseYearStatusOutcome(getStudentYearStatus(student, yrStart));
      sheetOutcomesByIdx[i] = sheetOutcome;

      const explicitPromo =
        promotionSources.find((p) => {
          const pTa = String(p.TahunAjaran || p.TahunAjaranID || p.tahunAjaran || p.TahunPelajaran || '').trim();
          return pTa && pTa.startsWith(String(yrStart));
        }) || null;

      const explicitGrad =
        graduationSources.find((g) => {
          const gTgl = String(g.TanggalLulus || g.TahunLulus || g.TahunAjaran || g.CreatedAt || '').trim();
          return gTgl.includes(String(yrStart)) || gTgl.includes(String(yrStart + 1));
        }) || null;

      promosByIdx[i] = explicitPromo;
      gradsByIdx[i] = explicitGrad;

      // Prioritas: ManualOverride di KENAIKAN_KELAS > Kolom Tahun (2023..2027) di Sheet SISWA > auto KENAIKAN_KELAS
      const isManualPromo = Boolean(explicitPromo && explicitPromo.ManualOverride);
      const promoOutcome = explicitPromo
        ? parseYearStatusOutcome(String(explicitPromo.StatusKenaikan || explicitPromo.Status || ''))
        : null;
      const sheetDisagreesWithAutoPromo =
        sheetOutcome.kind !== 'empty' &&
        !isManualPromo &&
        promoOutcome !== null &&
        promoOutcome.kind !== sheetOutcome.kind &&
        !(sheetOutcome.kind === 'aktif' && (promoOutcome.kind === 'naik' || promoOutcome.kind === 'aktif'));

      const usePromo = Boolean(explicitPromo && (isManualPromo || (sheetOutcome.kind === 'empty' && !sheetDisagreesWithAutoPromo) || (!sheetDisagreesWithAutoPromo && promoOutcome?.kind === sheetOutcome.kind)));
      usePromoByIdx[i] = usePromo;

      // Tentukan stepDelta[i] (apakah kelas bertambah +1 setelah tahun i)
      if (usePromo && explicitPromo) {
        const pLower = `${explicitPromo.StatusKenaikan || explicitPromo.Status || ''} ${explicitPromo.CatatanKeputusan || explicitPromo.Keputusan || ''}`.toLowerCase();
        if (
          pLower.includes('tidak naik') ||
          pLower.includes('tinggal') ||
          pLower.includes('mengulang') ||
          pLower.includes('tidak lulus') ||
          pLower.includes('tidak aktif') ||
          pLower.includes('nonaktif') ||
          pLower.includes('pindah') ||
          pLower.includes('mutasi') ||
          pLower.includes('keluar') ||
          pLower.includes('meninggal') ||
          pLower.includes('lulus')
        ) {
          stepDelta[i] = 0;
        } else {
          stepDelta[i] = 1;
        }
      } else if (sheetOutcome.kind !== 'empty') {
        stepDelta[i] = sheetOutcome.repeatsGrade || sheetOutcome.terminatesAfter ? 0 : 1;
      } else if (explicitGrad) {
        stepDelta[i] = 0;
      } else if (yrStart >= activeStartYear) {
        const isInactiveNow =
          currentStatusLower.includes('tidak') ||
          currentStatusLower.includes('non') ||
          currentStatusLower.includes('pindah') ||
          currentStatusLower.includes('keluar') ||
          currentStatusLower.includes('lulus') ||
          currentStatusLower.includes('meninggal');
        stepDelta[i] = isInactiveNow ? 0 : 1;
      } else {
        stepDelta[i] = 1;
      }

      if (!isNaN(currentKelasDigits)) {
        const rawOriginClass =
          explicitPromo?.KelasAsal ||
          explicitPromo?.KelasAsalID ||
          explicitPromo?.KelasTujuan ||
          explicitPromo?.KelasTujuanID;
        if (usePromo && explicitPromo && rawOriginClass) {
          const kNum = parseInt(String(rawOriginClass).replace(/\D/g, ''), 10);
          if (!isNaN(kNum) && kNum >= 1 && kNum <= 12) {
            anchoredGrades[i] = kNum;
            continue;
          }
        }
        if (explicitGrad && i < elapsedYears) {
          const rawGradClass = explicitGrad.KelasTerakhir || explicitGrad.Kelas || currentKelasRaw;
          const kGrad = parseInt(String(rawGradClass).replace(/\D/g, ''), 10);
          if (!isNaN(kGrad) && kGrad >= 1 && kGrad <= 12) {
            anchoredGrades[i] = kGrad;
          }
        }
      }
    }

    // Anchor utama pada tahun aktif berjalan (atau akhir horizon) memakai KelasSaatIni di Sheet SISWA
    const activeIdx = Math.min(elapsedYears, Math.max(0, activeStartYear - parsedEntryYear));
    if (!isNaN(currentKelasDigits) && anchoredGrades[activeIdx] === null) {
      anchoredGrades[activeIdx] = currentKelasDigits;
    }

    // Hitung kelas tiap tahun mundur & maju memakai stepDelta (0 untuk Tinggal/Tidak Lulus, 1 untuk Naik)
    const computedGrades: number[] = [];
    for (let i = 0; i <= elapsedYears; i++) {
      if (isNaN(currentKelasDigits)) {
        computedGrades.push(NaN);
        continue;
      }
      if (anchoredGrades[i] !== null) {
        computedGrades.push(anchoredGrades[i] as number);
        continue;
      }

      let nextAnchorIdx = -1;
      for (let j = i + 1; j <= elapsedYears; j++) {
        if (anchoredGrades[j] !== null) {
          nextAnchorIdx = j;
          break;
        }
      }

      if (nextAnchorIdx !== -1) {
        let g = anchoredGrades[nextAnchorIdx] as number;
        for (let k = nextAnchorIdx - 1; k >= i; k--) {
          g = Math.max(1, g - stepDelta[k]);
        }
        computedGrades.push(g);
      } else {
        let prevAnchorIdx = -1;
        for (let j = i - 1; j >= 0; j--) {
          if (anchoredGrades[j] !== null) {
            prevAnchorIdx = j;
            break;
          }
        }
        if (prevAnchorIdx !== -1) {
          let g = anchoredGrades[prevAnchorIdx] as number;
          for (let k = prevAnchorIdx; k < i; k++) {
            g = Math.min(12, g + stepDelta[k]);
          }
          computedGrades.push(g);
        } else {
          let g = currentKelasDigits;
          for (let k = activeIdx - 1; k >= i; k--) {
            g = Math.max(1, g - stepDelta[k]);
          }
          computedGrades.push(g);
        }
      }
    }

    let prevYearFailed = false;
    let prevFailedTa = '';
    let terminated = false;

    for (let i = 0; i <= elapsedYears; i++) {
      const yrStart = parsedEntryYear + i;
      const taStr = `${yrStart}/${yrStart + 1}`;
      const thisGrade = computedGrades[i];
      const nextGrade = i < elapsedYears ? computedGrades[i + 1] : NaN;

      const explicitPromo = promosByIdx[i];
      const usePromo = usePromoByIdx[i];
      const explicitGrad = gradsByIdx[i];
      const sheetOutcome = sheetOutcomesByIdx[i];

      // Jika tahun sebelumnya siswa sudah Lulus / Pindah / Keluar / Meninggal, hentikan tahun berikutnya kecuali ada status re-aktivasi eksplisit
      if (terminated) {
        const hasReEntry =
          (usePromo && explicitPromo) ||
          (sheetOutcome.kind !== 'empty' && sheetOutcome.kind !== 'tidak');
        if (!hasReEntry) {
          continue;
        }
        terminated = false;
      }

      let keterangan = '';
      let statusKenaikan = 'Naik Kelas';
      let tone: HierarchyRowItem['tone'] = 'sky';
      let thisYearFailed = false;
      let thisYearTerminated = false;

      if (usePromo && explicitPromo) {
        const promoDecision = String(explicitPromo.StatusKenaikan || explicitPromo.Status || '').trim();
        const promoNote = String(explicitPromo.CatatanKeputusan || explicitPromo.Keputusan || '').trim();
        const promoText = promoNote || promoDecision;
        const promoLower = `${promoDecision} ${promoNote}`.toLowerCase();

        if (promoLower.includes('tidak naik') || promoLower.includes('tinggal') || promoLower.includes('mengulang')) {
          statusKenaikan = promoDecision || 'Tinggal Kelas';
          keterangan = promoNote || `Tidak Naik Kelas (Mengulang di Kelas ${!isNaN(thisGrade) ? thisGrade : currentKelasRaw})`;
          tone = 'amber';
          thisYearFailed = true;
        } else if (promoLower.includes('tidak lulus')) {
          statusKenaikan = promoDecision || 'Tidak Lulus';
          keterangan = promoNote || `Tidak Lulus (Mengulang di Kelas ${!isNaN(thisGrade) ? thisGrade : currentKelasRaw})`;
          tone = 'rose';
          thisYearFailed = true;
        } else if (promoLower.includes('meninggal') || promoLower.includes('wafat')) {
          statusKenaikan = 'Meninggal';
          keterangan = promoNote || 'Meninggal Dunia';
          tone = 'rose';
          thisYearTerminated = true;
        } else if (promoLower.includes('keluar') || promoLower.includes('drop')) {
          statusKenaikan = 'Keluar';
          keterangan = promoNote || 'Keluar / Berhenti Belajar';
          tone = 'rose';
          thisYearTerminated = true;
        } else if (promoLower.includes('lulus')) {
          statusKenaikan = 'Lulus';
          keterangan = promoNote || 'Lulus Satuan Pendidikan';
          tone = 'indigo';
          thisYearTerminated = true;
        } else if (promoLower.includes('pindah') || promoLower.includes('mutasi')) {
          statusKenaikan = 'Pindah';
          keterangan = promoNote || 'Mutasi Pindah Sekolah';
          tone = 'amber';
          thisYearTerminated = true;
        } else if (promoLower.includes('aktif belajar') || promoLower === 'aktif') {
          statusKenaikan = 'Aktif Belajar';
          keterangan = promoNote || 'Aktif Belajar (Tahun Berjalan)';
          tone = 'emerald';
        } else if (promoLower.includes('tidak aktif') || promoLower.includes('nonaktif')) {
          statusKenaikan = 'Tinggal Kelas';
          keterangan = promoNote || 'Siswa Tidak Aktif Belajar';
          tone = 'amber';
          thisYearFailed = true;
        } else {
          statusKenaikan = promoDecision || 'Naik Kelas';
          keterangan = promoText || `Naik ke Kelas ${!isNaN(nextGrade) ? nextGrade : '-'}`;
          tone = 'emerald';
        }
      } else if (sheetOutcome.kind !== 'empty') {
        const kelasLbl = !isNaN(thisGrade) ? thisGrade : currentKelasRaw;
        switch (sheetOutcome.kind) {
          case 'tidak_lulus':
            statusKenaikan = 'Tidak Lulus';
            keterangan = `Tidak Lulus T.A ${taStr} (Mengulang di Kelas ${kelasLbl})`;
            tone = 'rose';
            thisYearFailed = true;
            break;
          case 'tinggal':
            statusKenaikan = sheetOutcome.raw || 'Tinggal Kelas';
            keterangan = `Tinggal Kelas / Mengulang di Kelas ${kelasLbl}`;
            tone = 'amber';
            thisYearFailed = true;
            break;
          case 'tidak_aktif':
            statusKenaikan = 'Tinggal Kelas';
            keterangan = 'Siswa Tidak Aktif Belajar';
            tone = 'amber';
            thisYearFailed = true;
            break;
          case 'tidak':
            statusKenaikan = 'Tidak Aktif';
            keterangan = `Status: Tidak (Tidak Aktif / Mengulang di Kelas ${kelasLbl})`;
            tone = 'amber';
            thisYearFailed = true;
            break;
          case 'pindah':
            statusKenaikan = 'Pindah';
            keterangan = 'Mutasi Pindah Sekolah';
            tone = 'amber';
            thisYearTerminated = true;
            break;
          case 'keluar':
            statusKenaikan = 'Keluar';
            keterangan = 'Keluar / Berhenti Belajar';
            tone = 'rose';
            thisYearTerminated = true;
            break;
          case 'meninggal':
            statusKenaikan = 'Meninggal';
            keterangan = 'Meninggal Dunia';
            tone = 'rose';
            thisYearTerminated = true;
            break;
          case 'lulus':
            statusKenaikan = 'Lulus';
            keterangan = 'Lulus Satuan Pendidikan';
            tone = 'indigo';
            thisYearTerminated = true;
            break;
          case 'naik':
            statusKenaikan = 'Naik Kelas';
            keterangan = !isNaN(nextGrade) ? `Naik ke Kelas ${nextGrade}` : 'Naik Kelas';
            tone = 'emerald';
            break;
          case 'aktif':
          default:
            if (prevYearFailed) {
              statusKenaikan = 'Tinggal Kelas';
              keterangan = `Tinggal Kelas di Kelas ${kelasLbl} (Mengulang T.A ${prevFailedTa})`;
              tone = 'amber';
            } else if (yrStart < activeStartYear && !isNaN(nextGrade) && nextGrade > thisGrade) {
              statusKenaikan = 'Naik Kelas';
              keterangan = `Naik ke Kelas ${nextGrade}`;
              tone = 'emerald';
            } else {
              statusKenaikan = 'Aktif Belajar';
              keterangan = yrStart >= activeStartYear ? 'Aktif Belajar (Tahun Berjalan)' : 'Terdaftar Aktif Belajar';
              tone = 'emerald';
            }
            break;
        }
      } else if (yrStart >= activeStartYear) {
        const isTidakAktifStatus =
          currentStatusLower.includes('tidak aktif') ||
          currentStatusLower.includes('nonaktif') ||
          currentStatusLower.includes('non-aktif') ||
          currentStatusLower.includes('jarang');

        if (currentStatusLower === 'lulus' || explicitGrad) {
          const gradStatus = String(explicitGrad?.Status || explicitGrad?.StatusKelulusan || '').toLowerCase();
          if (gradStatus.includes('tidak')) {
            statusKenaikan = 'Tidak Lulus';
            keterangan = 'Tidak Lulus (Mengulang)';
            tone = 'rose';
            thisYearFailed = true;
          } else {
            statusKenaikan = 'Lulus';
            keterangan = 'Lulus Satuan Pendidikan';
            tone = 'indigo';
            thisYearTerminated = true;
          }
        } else if (currentStatusLower.includes('tidak lulus')) {
          statusKenaikan = 'Tidak Lulus';
          keterangan = 'Tidak Lulus (Mengulang)';
          tone = 'rose';
          thisYearFailed = true;
        } else if (currentStatusLower.includes('tidak naik') || currentStatusLower.includes('tinggal')) {
          statusKenaikan = 'Tinggal Kelas';
          keterangan = `Tinggal Kelas (Mengulang Kelas ${!isNaN(thisGrade) ? thisGrade : currentKelasRaw})`;
          tone = 'amber';
          thisYearFailed = true;
        } else if (currentStatusLower.includes('meninggal') || currentStatusLower.includes('wafat')) {
          statusKenaikan = 'Meninggal';
          keterangan = 'Meninggal Dunia';
          tone = 'rose';
          thisYearTerminated = true;
        } else if (currentStatusLower === 'pindah' || currentStatusLower.includes('mutasi')) {
          statusKenaikan = 'Pindah';
          keterangan = 'Mutasi Pindah Sekolah';
          tone = 'amber';
          thisYearTerminated = true;
        } else if (currentStatusLower === 'keluar' || currentStatusLower.includes('drop')) {
          statusKenaikan = currentStatusRaw;
          keterangan = `Status ${currentStatusRaw}`;
          tone = 'rose';
          thisYearTerminated = true;
        } else if (isTidakAktifStatus) {
          statusKenaikan = 'Tinggal Kelas';
          keterangan = 'Siswa Tidak Aktif Belajar';
          tone = 'amber';
          thisYearFailed = true;
        } else if (prevYearFailed) {
          statusKenaikan = 'Tinggal Kelas';
          keterangan = `Tinggal Kelas di Kelas ${!isNaN(thisGrade) ? thisGrade : currentKelasRaw} (Mengulang T.A ${prevFailedTa})`;
          tone = 'amber';
        } else {
          statusKenaikan = 'Aktif Belajar';
          keterangan = 'Aktif Belajar (Tahun Berjalan)';
          tone = 'emerald';
        }
      } else {
        if (explicitGrad) {
          const gradStatus = String(explicitGrad?.Status || explicitGrad?.StatusKelulusan || '').toLowerCase();
          if (gradStatus.includes('tidak')) {
            statusKenaikan = 'Tidak Lulus';
            keterangan = `Tidak Lulus T.A ${taStr} (Mengulang di Kelas ${!isNaN(thisGrade) ? thisGrade : currentKelasRaw})`;
            tone = 'rose';
            thisYearFailed = true;
          } else {
            statusKenaikan = 'Lulus';
            keterangan = 'Lulus Satuan Pendidikan';
            tone = 'indigo';
            thisYearTerminated = true;
          }
        } else if (!isNaN(thisGrade) && !isNaN(nextGrade)) {
          if (nextGrade <= thisGrade) {
            statusKenaikan = 'Tinggal Kelas';
            keterangan = `Tidak Naik Kelas / Mengulang Kelas ${thisGrade}`;
            tone = 'amber';
            thisYearFailed = true;
          } else if (thisGrade === 6 || thisGrade === 9 || thisGrade === 12) {
            statusKenaikan = 'Lulus Jenjang';
            keterangan = `Lulus Jenjang & Lanjut ke Kelas ${nextGrade}`;
            tone = 'indigo';
          } else {
            statusKenaikan = 'Naik Kelas';
            keterangan = `Naik ke Kelas ${nextGrade}`;
            tone = 'emerald';
          }
        } else {
          statusKenaikan = 'Aktif Belajar';
          keterangan = 'Terdaftar Mengikuti Pembelajaran';
          tone = 'sky';
        }
      }

      const kelasAsalLbl = !isNaN(thisGrade) ? formatClassLabel(String(thisGrade), true) : currentKelasRaw;
      const explicitTujuan = usePromo ? (explicitPromo?.KelasTujuan || explicitPromo?.KelasTujuanID) : undefined;
      const statusLower = statusKenaikan.toLowerCase();
      const kelasTujuanLbl =
        explicitTujuan
          ? String(explicitTujuan)
          : statusLower === 'lulus'
            ? 'Lulus / Alumni'
            : statusLower === 'pindah'
              ? 'Pindah'
              : statusLower === 'keluar'
                ? 'Keluar'
                : statusLower === 'meninggal'
                  ? 'Meninggal'
                  : thisYearFailed || statusLower.includes('tinggal') || statusLower.includes('tidak')
                    ? kelasAsalLbl
                    : !isNaN(nextGrade)
                      ? formatClassLabel(String(nextGrade), true)
                      : kelasAsalLbl;

      rows.push({
        nisNopdkt,
        angkatan: String(parsedEntryYear),
        tahunPelajaran: taStr,
        kelas: !isNaN(thisGrade) ? formatKelasLabelWithPaket(thisGrade, currentKelasRaw) : currentKelasRaw,
        kelasAsal: (usePromo && explicitPromo?.KelasAsal) ? String(explicitPromo.KelasAsal) : kelasAsalLbl,
        kelasTujuan: kelasTujuanLbl,
        statusKenaikan,
        keterangan,
        tone,
        yearStart: yrStart,
      });

      prevYearFailed = thisYearFailed;
      if (thisYearFailed) prevFailedTa = taStr;
      if (thisYearTerminated) terminated = true;
    }
  } else {
    const isTidakAktifStatus =
      currentStatusLower.includes('tidak aktif') ||
      currentStatusLower.includes('nonaktif') ||
      currentStatusLower.includes('non-aktif') ||
      currentStatusLower.includes('jarang');

    const statusKet =
      currentStatusLower === 'lulus'
        ? 'Lulus Satuan Pendidikan'
        : currentStatusLower === 'pindah'
          ? 'Mutasi Pindah Sekolah'
          : currentStatusLower.includes('meninggal')
            ? 'Meninggal Dunia'
            : currentStatusLower === 'keluar'
              ? 'Keluar / Berhenti Belajar'
              : currentStatusLower.includes('tidak lulus')
                ? 'Tidak Lulus (Mengulang)'
                : isTidakAktifStatus
                  ? 'Siswa Tidak Aktif Belajar'
                  : 'Aktif Belajar (Tahun Berjalan)';

    const statusKnk =
      currentStatusLower === 'lulus'
        ? 'Lulus'
        : currentStatusLower === 'pindah'
          ? 'Pindah'
          : currentStatusLower.includes('meninggal')
            ? 'Meninggal'
            : currentStatusLower === 'keluar'
              ? 'Keluar'
              : currentStatusLower.includes('tidak lulus')
                ? 'Tidak Lulus'
                : isTidakAktifStatus
                  ? 'Tinggal Kelas'
                  : 'Aktif Belajar';

    rows.push({
      nisNopdkt,
      angkatan: rawEntry || '-',
      tahunPelajaran: activeTa,
      kelas: currentKelasRaw,
      kelasAsal: formatClassLabel(currentKelasRaw, true),
      kelasTujuan: formatClassLabel(currentKelasRaw, true),
      statusKenaikan: statusKnk,
      keterangan: statusKet,
      tone: isTidakAktifStatus ? 'amber' : currentStatusLower.includes('tidak') || currentStatusLower.includes('keluar') || currentStatusLower.includes('meninggal') ? 'rose' : 'emerald',
      yearStart: activeStartYear,
    });
  }

  return {
    tahunMasukRaw: rawEntry || (!isNaN(parsedEntryYear) ? String(parsedEntryYear) : '-'),
    tahunPelajaranMasuk,
    rows,
  };
}

export function isStaleAutoGeneratedOngoingRow(rec: any): boolean {
  if (!rec) return false;
  const id = String(rec.KenaikanID || '').trim();
  if (!id.startsWith('KK-') || id.startsWith('KK-EXT-')) return false;
  const status = String(rec.StatusKenaikan || rec.Status || '').trim().toLowerCase();
  const asal = String(rec.KelasAsal || rec.KelasAsalID || '').trim().toLowerCase();
  const tujuan = String(rec.KelasTujuan || rec.KelasTujuanID || '').trim().toLowerCase();
  const catatan = String(rec.CatatanKeputusan || rec.Keputusan || '').trim().toLowerCase();
  const semester = String(rec.Semester || rec.SemesterID || '').trim().toLowerCase();

  return (
    status === 'aktif belajar' &&
    Boolean(asal && tujuan && asal === tujuan) &&
    (catatan.includes('tahun berjalan') || semester === 'aktif')
  );
}

/**
 * Mengisi otomatis sheet/tabel KENAIKAN_KELAS untuk seluruh siswa berdasarkan
 * TahunMasuk, Kelas saat ini, Status, dan kolom tahun (2023..2027+) di Sheet SISWA
 * tanpa menimpa keputusan manual (ManualOverride).
 */
export function generateKenaikanKelasFromStudents(
  students: Student[],
  activeAcademicYear: string = '2026/2027',
  existingRecordsInput?: any[]
): { records: KenaikanKelasGeneratedRecord[]; addedCount: number; removedStaleCount: number } {
  const existing = existingRecordsInput ?? (
    (db.get<any>('academic_promotions') || []).length > 0
      ? (db.get<any>('academic_promotions') || [])
      : (db.get<any>('kenaikan_kelas') || [])
  );

  const graduations = [
    ...((db.get<any>('academic_graduations') || []) as any[]),
    ...((db.get<any>('kelulusan') || []) as any[]),
  ];

  // Pertama: pertahankan catatan ManualOverride atau eksternal non-auto; catatan KK-*-YEAR auto yang sudah usang
  // terhadap kolom tahun Sheet SISWA akan disegarkan otomatis.
  const preservedManualAndExternal: KenaikanKelasGeneratedRecord[] = [];
  let removedStaleCount = 0;

  const autoRecordsByKey = new Map<string, any>();

  (existing || []).forEach((rec: any, idx: number) => {
    if (isStaleAutoGeneratedOngoingRow(rec)) {
      removedStaleCount++;
      return;
    }

    const sId = String(rec.SiswaID || rec.siswaId || rec.studentId || '').trim();
    const nisn = String(rec.NISN || rec.nisn || '').replace(/\D/g, '');
    const ta = String(rec.TahunAjaran || rec.TahunAjaranID || rec.tahunAjaran || '').trim();
    const recId = String(rec.KenaikanID || `KK-EXT-${idx + 1}`).trim();
    const isAutoId = /^KK-[A-Z0-9]+-\d{4}$/.test(recId) && !rec.ManualOverride;

    const normalizedRec: KenaikanKelasGeneratedRecord = {
      KenaikanID: recId,
      TAHUNMASUK: String(rec.TAHUNMASUK || rec.tahunMasuk || '-'),
      SiswaID: sId || '-',
      NISN: String(rec.NISN || '-'),
      NamaSiswa: String(rec.NamaSiswa || 'Siswa'),
      KelasAsal: String(rec.KelasAsal || rec.KelasAsalID || '-'),
      KelasTujuan: String(rec.KelasTujuan || rec.KelasTujuanID || '-'),
      KelasAsalID: String(rec.KelasAsalID || rec.KelasAsal || '-'),
      KelasTujuanID: String(rec.KelasTujuanID || rec.KelasTujuan || '-'),
      TahunAjaran: ta || activeAcademicYear,
      TahunAjaranID: String(rec.TahunAjaranID || ta || activeAcademicYear),
      Semester: String(rec.Semester || rec.SemesterID || 'Genap'),
      SemesterID: String(rec.SemesterID || rec.Semester || 'Genap'),
      Status: String(rec.Status || rec.StatusKenaikan || 'Naik Kelas'),
      StatusKenaikan: String(rec.StatusKenaikan || rec.Status || 'Naik Kelas'),
      Keputusan: String(rec.Keputusan || rec.CatatanKeputusan || '-'),
      CatatanKeputusan: String(rec.CatatanKeputusan || rec.Keputusan || '-'),
      Tanggal: String(rec.Tanggal || rec.TanggalProses || new Date().toISOString().slice(0, 10)),
      TanggalProses: String(rec.TanggalProses || rec.Tanggal || new Date().toISOString().slice(0, 10)),
      CreatedAt: String(rec.CreatedAt || new Date().toISOString()),
      UpdatedAt: String(rec.UpdatedAt || new Date().toISOString()),
      ...(rec.ManualOverride ? { ManualOverride: true } : {}),
    } as any;

    if (isAutoId) {
      if (sId && ta) autoRecordsByKey.set(`${sId.toLowerCase()}__${ta}`, normalizedRec);
      if (nisn && ta) autoRecordsByKey.set(`nisn:${nisn}__${ta}`, normalizedRec);
    } else {
      preservedManualAndExternal.push(normalizedRec);
    }
  });

  const existingPairKeys = new Set<string>();
  preservedManualAndExternal.forEach((rec) => {
    const sId = String(rec.SiswaID || '').trim().toLowerCase();
    const nisn = String(rec.NISN || '').replace(/\D/g, '');
    const ta = String(rec.TahunAjaran || '').trim();
    if (sId && sId !== '-' && ta) existingPairKeys.add(`${sId}__${ta}`);
    if (nisn && ta) existingPairKeys.add(`nisn:${nisn}__${ta}`);
  });

  const nowIso = new Date().toISOString();
  const activeStartYear = parseInt(String(activeAcademicYear || '2026/2027').match(/\d{4}/)?.[0] || '2026', 10);
  const generated: KenaikanKelasGeneratedRecord[] = [];
  let addedCount = 0;

  (students || []).forEach((s) => {
    if (!s || !s.name) return;
    const sAny = s as any;
    const siswaKey = String(s.nopdkt || sAny.NoPDKT || s.nis || s.id || '').trim();
    const nisnDigits = String(s.nisn || '').replace(/\D/g, '');

    const hierarchy = buildStudentClassHierarchy(s, activeAcademicYear, preservedManualAndExternal, graduations);

    hierarchy.rows.forEach((row) => {
      const isCurrentOrFutureYear = row.yearStart >= activeStartYear;
      const sheetYrVal = parseYearStatusOutcome(getStudentYearStatus(s, row.yearStart));
      const isOngoingActive =
        row.statusKenaikan.toLowerCase() === 'aktif belajar' &&
        (sheetYrVal.kind === 'empty' || sheetYrVal.kind === 'aktif');

      // Jangan simpan status "Aktif Belajar (Tahun Berjalan)" yang sifatnya sementara di tahun aktif
      if (isCurrentOrFutureYear && isOngoingActive) {
        const prevAuto =
          (siswaKey ? autoRecordsByKey.get(`${siswaKey.toLowerCase()}__${row.tahunPelajaran}`) : undefined) ||
          (nisnDigits ? autoRecordsByKey.get(`nisn:${nisnDigits}__${row.tahunPelajaran}`) : undefined);
        if (prevAuto) removedStaleCount++;
        return;
      }

      const hasById = siswaKey && existingPairKeys.has(`${siswaKey.toLowerCase()}__${row.tahunPelajaran}`);
      const hasByNisn = nisnDigits && existingPairKeys.has(`nisn:${nisnDigits}__${row.tahunPelajaran}`);
      if (hasById || hasByNisn) return;

      const prevAuto =
        (siswaKey ? autoRecordsByKey.get(`${siswaKey.toLowerCase()}__${row.tahunPelajaran}`) : undefined) ||
        (nisnDigits ? autoRecordsByKey.get(`nisn:${nisnDigits}__${row.tahunPelajaran}`) : undefined);

      const tglProses = isCurrentOrFutureYear ? nowIso.slice(0, 10) : `${row.yearStart + 1}-06-20`;
      const cleanIdPart = (siswaKey || nisnDigits || s.name).replace(/[^a-zA-Z0-9]/g, '').slice(0, 16).toUpperCase();
      const kenaikanId = `KK-${cleanIdPart}-${row.yearStart}`;

      const isSameAsPrevAuto =
        prevAuto &&
        prevAuto.KelasAsal === row.kelasAsal &&
        prevAuto.KelasTujuan === row.kelasTujuan &&
        prevAuto.StatusKenaikan === row.statusKenaikan &&
        prevAuto.CatatanKeputusan === row.keterangan;

      if (!isSameAsPrevAuto) {
        addedCount++;
      }

      if (siswaKey) existingPairKeys.add(`${siswaKey.toLowerCase()}__${row.tahunPelajaran}`);
      if (nisnDigits) existingPairKeys.add(`nisn:${nisnDigits}__${row.tahunPelajaran}`);

      generated.push({
        KenaikanID: prevAuto?.KenaikanID || kenaikanId,
        TAHUNMASUK: hierarchy.tahunMasukRaw || '-',
        SiswaID: siswaKey || s.id || '-',
        NISN: s.nisn || '-',
        NamaSiswa: s.name || 'Siswa',
        KelasAsal: row.kelasAsal,
        KelasTujuan: row.kelasTujuan,
        KelasAsalID: row.kelasAsal,
        KelasTujuanID: row.kelasTujuan,
        TahunAjaran: row.tahunPelajaran,
        TahunAjaranID: row.tahunPelajaran,
        Semester: isCurrentOrFutureYear ? 'Berjalan' : 'Genap',
        SemesterID: isCurrentOrFutureYear ? 'Berjalan' : 'Genap',
        Status: row.statusKenaikan,
        StatusKenaikan: row.statusKenaikan,
        Keputusan: row.keterangan,
        CatatanKeputusan: row.keterangan,
        Tanggal: prevAuto?.Tanggal || tglProses,
        TanggalProses: prevAuto?.TanggalProses || tglProses,
        CreatedAt: prevAuto?.CreatedAt || nowIso,
        UpdatedAt: isSameAsPrevAuto ? (prevAuto?.UpdatedAt || nowIso) : nowIso,
      });
    });
  });

  // Pertahankan autoRecords yatim jika siswanya tidak ada di daftar `students` (misal data lama)
  autoRecordsByKey.forEach((rec) => {
    const sId = String(rec.SiswaID || '').trim().toLowerCase();
    const nisn = String(rec.NISN || '').replace(/\D/g, '');
    const ta = String(rec.TahunAjaran || '').trim();
    const alreadyHandled =
      (sId && existingPairKeys.has(`${sId}__${ta}`)) ||
      (nisn && existingPairKeys.has(`nisn:${nisn}__${ta}`));
    if (!alreadyHandled) {
      const matchedInStudents = (students || []).some((st) => isStudentPromotionRowMatch(rec, st));
      if (!matchedInStudents) {
        generated.push(rec);
        if (sId) existingPairKeys.add(`${sId}__${ta}`);
        if (nisn) existingPairKeys.add(`nisn:${nisn}__${ta}`);
      }
    }
  });

  const merged = [...preservedManualAndExternal, ...generated].sort((a, b) => {
    const taCmp = String(b.TahunAjaran || '').localeCompare(String(a.TahunAjaran || ''));
    if (taCmp !== 0) return taCmp;
    return String(a.NamaSiswa || '').localeCompare(String(b.NamaSiswa || ''), 'id');
  });

  return { records: merged, addedCount, removedStaleCount };
}

/**
 * Memperbarui atau menyisipkan 1 keputusan KENAIKAN_KELAS (manual/edit), menghapus baris auto-generated
 * lama milik siswa tersebut yang belum di-override manual agar hierarki tahun sebelum & sesudahnya
 * otomatis terhitung ulang secara konsisten (misal: jika 2025/2026 Tidak Lulus -> 2026/2027 Tinggal Kelas).
 */
export function upsertStudentPromotionAndRecompute(
  allRecords: any[],
  student: Partial<Student> | undefined,
  manualRecord: any,
  activeAcademicYear: string = '2026/2027',
  allStudents: Student[] = []
): KenaikanKelasGeneratedRecord[] {
  const targetTa = String(manualRecord.TahunAjaran || manualRecord.TahunAjaranID || '').trim();
  const pseudoStudent: Partial<Student> = student || {
    id: manualRecord.SiswaID,
    nis: manualRecord.SiswaID,
    nopdkt: manualRecord.SiswaID,
    nisn: manualRecord.NISN,
    name: manualRecord.NamaSiswa,
  };

  const preservedOthers = (allRecords || []).filter((rec: any) => {
    if (manualRecord.KenaikanID && rec.KenaikanID === manualRecord.KenaikanID) return false;
    const sameStudent = isStudentPromotionRowMatch(rec, pseudoStudent);
    if (!sameStudent) return true;
    const recTa = String(rec.TahunAjaran || rec.TahunAjaranID || '').trim();
    if (targetTa && recTa === targetTa) return false;
    const recId = String(rec.KenaikanID || '').trim();
    const isAutoId = /^KK-[A-Z0-9]+-\d{4}$/.test(recId) && !rec.ManualOverride;
    return !isAutoId;
  });

  const stampedManual = {
    ...manualRecord,
    ManualOverride: true,
    UpdatedAt: new Date().toISOString(),
  };

  const baseList = [stampedManual, ...preservedOthers];
  if (allStudents.length > 0) {
    return generateKenaikanKelasFromStudents(allStudents, activeAcademicYear, baseList).records;
  }
  return baseList as KenaikanKelasGeneratedRecord[];
}
