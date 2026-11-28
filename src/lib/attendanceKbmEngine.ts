import { db } from '../data/db';
import { normalizeClassName } from './utils';

export const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

export const DEFAULT_MONTHLY_EFFECTIVE_DAYS: Record<number, number> = {
  0: 0,  // Januari
  1: 0,  // Februari
  2: 0,  // Maret
  3: 0,  // April
  4: 0,  // Mei
  5: 0,  // Juni
  6: 0,  // Juli
  7: 6,  // Agustus
  8: 13, // September
  9: 12, // Oktober
  10: 14, // November
  11: 15  // Desember
};

export const SEMESTER_GANJIL_MONTHS = [6, 7, 8, 9, 10, 11] as const; // Juli s/d Desember
export const SEMESTER_GENAP_MONTHS = [0, 1, 2, 3, 4, 5] as const; // Januari s/d Juni
export const ACADEMIC_YEAR_MONTHS = [6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5] as const;

export type AttendanceBucket = 'hadir' | 'sakit' | 'izin' | 'alpa';

export interface MonthAttendanceDetail {
  monthIdx: number;
  monthName: string;
  semester: 'Ganjil' | 'Genap';
  effectiveDays: number;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  total: number;
  percentage: number;
  predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Perhatian';
  predicateColor: string;
}

export interface ScopeAttendanceDetail {
  label: string;
  scope: 'monthly' | 'semester' | 'yearly';
  effectiveDays: number;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  total: number;
  percentage: number;
  predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Perhatian';
  predicateColor: string;
}

export interface StudentKbmAttendanceResult {
  monthlyBreakdown: MonthAttendanceDetail[];
  currentMonth: ScopeAttendanceDetail;
  semester: ScopeAttendanceDetail;
  semesterGanjil: ScopeAttendanceDetail;
  semesterGenap: ScopeAttendanceDetail;
  yearly: ScopeAttendanceDetail;
  // Dynamic fields for current selected scope
  activeScope: 'monthly' | 'semester' | 'yearly';
  effectiveDays: number;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  total: number;
  percentage: number;
  monthlyPercentage: number;
  semesterPercentage: number;
  yearlyPercentage: number;
  predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Perhatian';
  predicateColor: string;
  logs: any[];
}

export interface KbmMonthlyReferenceData {
  tahunPelajaran: string;
  savedAt: string;
  savedAtLabel: string;
  savedBy?: string;
  monthlyDays: Record<number, number>;
  manualMonthlyKehadiran: Record<number, number>;
  totalDays: number;
  semesterGanjilDays: number;
  semesterGenapDays: number;
  yearlyAvg: number;
  semesterGanjilAvg: number;
  semesterGenapAvg: number;
}

export interface StudentKbmCalculationOptions {
  tahunAjaran?: string;
  student?: any;
  studentActiveStartDate?: string | null;
  startDate?: string;
  endDate?: string;
  activeAcademicYears?: string[];
  perizinanLogs?: any[];
  allStudents?: any[];
  isAllTahunAjaran?: boolean;
}

/**
 * Safely parse JSON or return object as-is
 */
function parseJsonObjectSafe<T = any>(raw: any): T | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') return raw as T;
  return null;
}

/**
 * Retrieve saved monthly effective days reference data
 */
export function getSavedKbmMonthlyReference(): KbmMonthlyReferenceData | null {
  try {
    const saved = parseJsonObjectSafe<KbmMonthlyReferenceData>(
      (db as any).getSingle
        ? (db as any).getSingle('kbm_reference_all_months')
        : (db.get('kbm_reference_all_months' as any) as any)
    );
    if (saved && typeof saved === 'object' && !Array.isArray(saved) && saved.monthlyDays) {
      return saved;
    }
    const fromSettings = parseJsonObjectSafe<KbmMonthlyReferenceData>(
      ((db as any).getSingle ? (db as any).getSingle('settings') : null)?.kbmReferenceAllMonths
    );
    if (fromSettings && typeof fromSettings === 'object' && !Array.isArray(fromSettings) && fromSettings.monthlyDays) {
      return fromSettings;
    }
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      const local = localStorage.getItem('sista_kbm_reference_all_months');
      if (local) {
        return JSON.parse(local) as KbmMonthlyReferenceData;
      }
    }
  } catch (e) {}
  return null;
}

/**
 * Retrieve saved monthly effective days from DB, settings, or default (NO hardcoded 20 fallback)
 */
export function getSavedMonthlyEffectiveDays(): Record<number, number> {
  const normalized: Record<number, number> = { ...DEFAULT_MONTHLY_EFFECTIVE_DAYS };
  try {
    let source: any = parseJsonObjectSafe(
      (db as any).getSingle
        ? (db as any).getSingle('kbm_effective_days_monthly')
        : db.get<Record<number, number>>('kbm_effective_days_monthly' as any)
    );
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      const ref = getSavedKbmMonthlyReference();
      if (ref && ref.monthlyDays && typeof ref.monthlyDays === 'object') {
        source = ref.monthlyDays;
      } else {
        const settingsObj: any = (db as any).getSingle ? (db as any).getSingle('settings') : null;
        const fromSettings = parseJsonObjectSafe(settingsObj?.kbmEffectiveDaysMonthly);
        if (fromSettings && typeof fromSettings === 'object' && !Array.isArray(fromSettings)) {
          source = fromSettings;
        } else if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
          const local = localStorage.getItem('kbm_effective_days_monthly');
          if (local) {
            source = JSON.parse(local);
          }
        }
      }
    }
    if (source && typeof source === 'object' && !Array.isArray(source)) {
      for (let m = 0; m < 12; m++) {
        if (source[m] !== undefined && source[m] !== null && source[m] !== '') {
          const val = Number(source[m]);
          if (Number.isFinite(val) && val >= 0) {
            normalized[m] = val;
          }
        }
      }
    }
  } catch (e) {}
  return normalized;
}

/**
 * Retrieve saved official KBM meeting dates map across all classes, keyed by "YYYY-MM" -> sorted day numbers [1..31]
 */
export function getSavedKbmMeetingDatesMap(): Record<string, number[]> {
  const cleanMap: Record<string, number[]> = {};
  try {
    let source: any = parseJsonObjectSafe(
      (db as any).getSingle
        ? (db as any).getSingle('kbm_meeting_dates_monthly')
        : null
    );
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      const settingsObj: any = (db as any).getSingle ? (db as any).getSingle('settings') : null;
      const fromSettings = parseJsonObjectSafe(settingsObj?.kbmMeetingDatesMonthly);
      if (fromSettings && typeof fromSettings === 'object' && !Array.isArray(fromSettings)) {
        source = fromSettings;
      } else if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
        const local = localStorage.getItem('kbm_meeting_dates_monthly');
        if (local) {
          source = JSON.parse(local);
        }
      }
    }
    if (source && typeof source === 'object' && !Array.isArray(source)) {
      Object.entries(source).forEach(([ym, arr]) => {
        if (/^\d{4}-\d{2}$/.test(ym) && Array.isArray(arr)) {
          const validDays = Array.from(
            new Set(
              arr
                .map((d) => Number(d))
                .filter((d) => Number.isInteger(d) && d >= 1 && d <= 31)
            )
          ).sort((a, b) => a - b);
          cleanMap[ym] = validDays;
        }
      });
    }
  } catch (e) {}
  return cleanMap;
}

/**
 * Retrieve saved official KBM meeting dates for a specific year & month index (0..11)
 */
export function getSavedKbmMeetingDatesForMonth(year: number, monthIdx: number): number[] {
  const ymKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const map = getSavedKbmMeetingDatesMap();
  return Array.isArray(map[ymKey]) ? map[ymKey] : [];
}

/**
 * Persist KBM meeting dates and/or official monthly effective days globally for ALL classes
 * across memory DB, localStorage, server /api/settings, and Sheet SETTING.
 */
export async function saveGlobalKbmEffectiveDaysAndDates(params: {
  year?: number;
  monthIdx?: number;
  meetingDays?: number[];
  monthEffectiveDays?: number;
  monthlyDays?: Record<number, number>;
  manualMonthlyKehadiran?: Record<number, number>;
  tahunPelajaran?: string;
  yearlyAvg?: number;
  semesterGanjilAvg?: number;
  semesterGenapAvg?: number;
  savedBy?: string;
  currentSettings?: any;
  onUpdateSettings?: (nextSettings: any) => void;
}): Promise<{
  monthlyDays: Record<number, number>;
  meetingDatesMap: Record<string, number[]>;
  referenceData: KbmMonthlyReferenceData;
  serverSaved: boolean;
}> {
  const baseMonthly = getSavedMonthlyEffectiveDays();
  const cleanMonthlyDays: Record<number, number> = {};
  for (let m = 0; m < 12; m++) {
    const srcVal = params.monthlyDays?.[m] !== undefined ? params.monthlyDays[m] : baseMonthly[m];
    cleanMonthlyDays[m] = Math.max(0, Math.min(31, Number.isFinite(Number(srcVal)) ? Number(srcVal) : 0));
  }
  if (
    params.monthIdx !== undefined &&
    params.monthIdx >= 0 &&
    params.monthIdx <= 11 &&
    params.monthEffectiveDays !== undefined &&
    Number.isFinite(Number(params.monthEffectiveDays))
  ) {
    cleanMonthlyDays[params.monthIdx] = Math.max(0, Math.min(31, Number(params.monthEffectiveDays)));
  }

  const meetingDatesMap = { ...getSavedKbmMeetingDatesMap() };
  if (
    params.year !== undefined &&
    params.monthIdx !== undefined &&
    params.monthIdx >= 0 &&
    params.monthIdx <= 11 &&
    Array.isArray(params.meetingDays)
  ) {
    const ymKey = `${params.year}-${String(params.monthIdx + 1).padStart(2, '0')}`;
    const maxDay = new Date(params.year, params.monthIdx + 1, 0).getDate();
    meetingDatesMap[ymKey] = Array.from(
      new Set(
        params.meetingDays
          .map((d) => Number(d))
          .filter((d) => Number.isInteger(d) && d >= 1 && d <= maxDay)
      )
    ).sort((a, b) => a - b);
  }

  const existingRef = getSavedKbmMonthlyReference();
  const existingManualKehadiran =
    params.manualMonthlyKehadiran ||
    parseJsonObjectSafe<Record<number, number>>(
      (db as any).getSingle ? (db as any).getSingle('manual_monthly_kehadiran') : null
    ) ||
    existingRef?.manualMonthlyKehadiran ||
    {};

  const now = new Date();
  const formattedDate = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(now);

  const totalDays = Object.values(cleanMonthlyDays).reduce((sum, d) => sum + (Number(d) || 0), 0);
  const semesterGanjilDays = SEMESTER_GANJIL_MONTHS.reduce(
    (sum, m) => sum + (Number(cleanMonthlyDays[m]) || 0),
    0
  );
  const semesterGenapDays = SEMESTER_GENAP_MONTHS.reduce(
    (sum, m) => sum + (Number(cleanMonthlyDays[m]) || 0),
    0
  );

  const referenceData: KbmMonthlyReferenceData = {
    tahunPelajaran: params.tahunPelajaran || existingRef?.tahunPelajaran || '2026/2027',
    savedAt: now.toISOString(),
    savedAtLabel: `${formattedDate} WIB`,
    savedBy: params.savedBy || existingRef?.savedBy || 'Tim Kurikulum / Akademik',
    monthlyDays: cleanMonthlyDays,
    manualMonthlyKehadiran: existingManualKehadiran,
    totalDays,
    semesterGanjilDays,
    semesterGenapDays,
    yearlyAvg: params.yearlyAvg ?? existingRef?.yearlyAvg ?? 0,
    semesterGanjilAvg: params.semesterGanjilAvg ?? existingRef?.semesterGanjilAvg ?? 0,
    semesterGenapAvg: params.semesterGenapAvg ?? existingRef?.semesterGenapAvg ?? 0,
  };

  try {
    db.set('kbm_reference_all_months', referenceData, { silentEvent: true });
    db.set('kbm_effective_days_monthly', cleanMonthlyDays, { silentEvent: true });
    db.set('kbm_meeting_dates_monthly', meetingDatesMap, { silentEvent: true });
    db.set('manual_monthly_kehadiran', existingManualKehadiran, { silentEvent: true });
    db.set('kbm_effective_days_accumulated', totalDays, { silentEvent: true });
    if (params.monthIdx !== undefined) {
      db.set('kbm_effective_days', cleanMonthlyDays[params.monthIdx] ?? 0, { silentEvent: true });
    }
  } catch (e) {}

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem('sista_kbm_reference_all_months', JSON.stringify(referenceData));
      localStorage.setItem('kbm_effective_days_monthly', JSON.stringify(cleanMonthlyDays));
      localStorage.setItem('kbm_meeting_dates_monthly', JSON.stringify(meetingDatesMap));
      localStorage.setItem('manual_monthly_kehadiran', JSON.stringify(existingManualKehadiran));
    } catch (e) {}
  }

  const baseSettings =
    params.currentSettings ||
    ((db as any).getSingle ? (db as any).getSingle('settings') : null) ||
    {};
  const nextSettings = {
    ...baseSettings,
    kbmEffectiveDaysMonthly: cleanMonthlyDays,
    kbmMeetingDatesMonthly: meetingDatesMap,
    kbmReferenceAllMonths: referenceData,
  };

  try {
    db.setSingle('settings', nextSettings, { skipPush: true, silentEvent: true });
    if (params.onUpdateSettings) {
      params.onUpdateSettings(nextSettings);
    }
    if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
      const existingRaw = localStorage.getItem('sista_settings');
      if (existingRaw) {
        localStorage.setItem('sista_settings', JSON.stringify({ ...JSON.parse(existingRaw), ...nextSettings }));
      }
    }
  } catch (e) {}

  let serverSaved = false;
  if (typeof fetch === 'function') {
    try {
      const resp = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kbmEffectiveDaysMonthly: cleanMonthlyDays,
          kbmMeetingDatesMonthly: meetingDatesMap,
          kbmReferenceAllMonths: referenceData,
        }),
      });
      serverSaved = resp.ok;
    } catch (e) {}
  }

  if (typeof window !== 'undefined') {
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_reference_all_months' } }));
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days_monthly' } }));
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_meeting_dates_monthly' } }));
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days' } }));
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'settings' } }));
    }, 0);
  }

  return {
    monthlyDays: cleanMonthlyDays,
    meetingDatesMap,
    referenceData,
    serverSaved,
  };
}

/**
 * Parse arbitrary date input into canonical YYYY-MM-DD (returns '' if invalid/missing).
 */
export function parseYmdFromRecord(rawDate: any): string {
  if (!rawDate) return '';
  const s = String(rawDate).trim();
  if (!s) return '';

  // ISO / YYYY-MM-DD / YYYY/MM/DD
  const mYmd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (mYmd) {
    const y = mYmd[1];
    const m = mYmd[2].padStart(2, '0');
    const d = mYmd[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // DD-MM-YYYY / DD/MM/YYYY
  const mDmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (mDmy) {
    const d = mDmy[1].padStart(2, '0');
    const m = mDmy[2].padStart(2, '0');
    const y = mDmy[3];
    return `${y}-${m}-${d}`;
  }

  // Fallback JS Date parser (strict guard against invalid timestamps)
  const dt = new Date(s);
  if (!isNaN(dt.getTime())) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    if (y >= 2000 && y <= 2100) return `${y}-${m}-${d}`;
  }

  return '';
}

/**
 * Safely parse month index (0..11) from varied date strings
 */
export function parseMonthIdxFromDate(rawDate: any): number {
  const ymd = parseYmdFromRecord(rawDate);
  if (ymd) {
    const m = parseInt(ymd.slice(5, 7), 10) - 1;
    if (m >= 0 && m <= 11) return m;
  }
  return new Date().getMonth();
}

/**
 * Normalize status string into canonical bucket (Terlambat counts as Hadir)
 */
export function normalizeAttendanceBucket(rawStatus: any): AttendanceBucket | null {
  const st = String(rawStatus || '').trim().toLowerCase();
  if (!st || st === '-' || st === 'libur' || st === 'belum diisi' || st === 'belum diinput') {
    return null;
  }
  if (st.includes('alpa') || st.includes('alpha') || st.includes('tanpa') || st === 'a') {
    return 'alpa';
  }
  if (st.includes('sakit') || st === 's') {
    return 'sakit';
  }
  if (st.includes('izin') || st === 'i') {
    return 'izin';
  }
  if (st.includes('hadir') || st === 'h' || st.includes('terlambat') || st === 't') {
    return 'hadir';
  }
  return null;
}

/**
 * Check whether an attendance record is a REKAP_PRESENSI summary row without a calendar date.
 */
export function isSummaryAttendanceRow(rec: any): boolean {
  if (!rec || typeof rec !== 'object') return false;
  const hasCounters =
    rec.Hadir !== undefined ||
    rec.hadir !== undefined ||
    rec.PeriodeBulan !== undefined;
  const hasDate = Boolean(rec.Tanggal || rec.tanggal || rec.date || rec.Date);
  return hasCounters && !hasDate;
}

/**
 * Resolve academic year start year (e.g. '2026/2027' -> 2026).
 */
export function resolveTahunAjaranStartYear(tahunAjaran?: string): number {
  const raw = String(tahunAjaran || '').trim();
  const match = raw.match(/(\d{4})/);
  if (match) return parseInt(match[1], 10);

  try {
    const settingsObj = ((db as any).getSingle ? (db as any).getSingle('settings') : null) as any;
    const activeTa = String(settingsObj?.tahunPelajaran || '').trim();
    const mSet = activeTa.match(/(\d{4})/);
    if (mSet) return parseInt(mSet[1], 10);
  } catch (e) {}

  const now = new Date();
  return now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
}

/**
 * Resolve calendar year for month index (Jul..Dec = startYear, Jan..Jun = startYear + 1).
 */
export function resolveMonthCalendarYear(monthIdx: number, taStartYear: number): number {
  return monthIdx >= 6 ? taStartYear : taStartYear + 1;
}

/**
 * Get academic year string ('YYYY/YYYY+1') for a YYYY-MM-DD date string.
 */
export function getAcademicYearForYmd(ymd: string): string {
  if (!ymd || ymd.length < 7) return '';
  const y = parseInt(ymd.slice(0, 4), 10);
  const mIdx = parseInt(ymd.slice(5, 7), 10) - 1;
  if (isNaN(y) || isNaN(mIdx)) return '';
  const startY = mIdx >= 6 ? y : y - 1;
  return `${startY}/${startY + 1}`;
}

/**
 * Discover distinct academic years present in attendance logs (always includes fallbackTa if given).
 */
export function getDistinctAcademicYearsFromLogs(
  logs: any[],
  fallbackTa?: string
): string[] {
  const set = new Set<string>();
  (logs || []).forEach(rec => {
    if (!rec) return;
    if (isSummaryAttendanceRow(rec)) {
      const ta = String(rec.TahunAjaran || rec.tahunAjaran || '').trim();
      const m = ta.match(/(\d{4})/);
      if (m) {
        const y = parseInt(m[1], 10);
        set.add(`${y}/${y + 1}`);
      }
      return;
    }
    const ymd = parseYmdFromRecord(rec.Tanggal || rec.tanggal || rec.date || rec.Date || '');
    const ta = getAcademicYearForYmd(ymd);
    if (ta) set.add(ta);
  });

  if (fallbackTa && fallbackTa.toLowerCase() !== 'semua') {
    const startY = resolveTahunAjaranStartYear(fallbackTa);
    set.add(`${startY}/${startY + 1}`);
  }

  if (set.size === 0) {
    const startY = resolveTahunAjaranStartYear(fallbackTa);
    set.add(`${startY}/${startY + 1}`);
  }

  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Resolve explicit active/enrollment start date for a student (YYYY-MM-DD), or null if active since beginning.
 * Used to prorate effective KBM days for students who became active mid-period.
 */
export function resolveStudentActiveStartDate(
  student: any,
  evaluatedTaStartYear?: number
): string | null {
  if (!student) return null;

  const candidateFields = [
    student.tanggalAktif,
    student.TanggalAktif,
    student.tanggalMasuk,
    student.TanggalMasuk,
    student.tglMasuk,
    student.TglMasuk,
    student.enrollmentDate,
    student.EnrollmentDate,
    student.tanggalDiterima,
    student.TanggalDiterima,
    student.tanggalDaftarUlang,
    student.TanggalDaftarUlang,
    student.joinDate,
    student.JoinDate,
    student.startDate,
    student.StartDate,
  ];

  for (const cand of candidateFields) {
    const ymd = parseYmdFromRecord(cand);
    if (ymd) return ymd;
  }

  // Check SPMB re-registration records only if explicitly linked to this student
  try {
    const reRegs = [
      ...((db.get('spmb_re_registrations') as any[]) || []),
      ...((db.get('SPMB_DAFTAR_ULANG') as any[]) || []),
    ];
    if (reRegs.length > 0) {
      const sNopdkt = String(student.nopdkt || student.NoPDKT || student.noPdkt || '').trim();
      const sRegCode = String(student.registrationCode || '').trim();
      const matched = reRegs.find(r => {
        if (!r) return false;
        const rCode = String(r.registrationCode || r.regCode || r.NoPendaftaran || '').trim();
        const rNopdkt = String(r.nopdkt || r.NoPDKT || r.siswaId || r.SiswaID || '').trim();
        return (sRegCode && rCode === sRegCode) || (sNopdkt && rNopdkt === sNopdkt);
      });
      if (matched) {
        const ymd = parseYmdFromRecord(
          matched.tanggalDaftarUlang || matched.TanggalDaftarUlang || matched.tanggal || matched.Tanggal
        );
        if (ymd) return ymd;
      }
    }
  } catch (e) {}

  // Check TahunMasuk against evaluated academic year
  const rawTahunMasuk = String(student.tahunMasuk || student.TahunMasuk || '').trim();
  const tmMatch = rawTahunMasuk.match(/^(\d{4})/);
  if (tmMatch && evaluatedTaStartYear !== undefined) {
    const joinTaYear = parseInt(tmMatch[1], 10);
    if (joinTaYear > evaluatedTaStartYear) {
      return `${joinTaYear}-07-01`;
    }
  }

  return null;
}

/**
 * Compute official KBM effective days for a single calendar month, respecting student mid-month active start date.
 */
export function getEffectiveDaysForMonth(
  monthIdx: number,
  calYear: number,
  customMonthlyDays?: Record<number, number>,
  studentActiveStartDate?: string | null,
  logsInMonth: number = 0
): number {
  const monthlyDays = customMonthlyDays || getSavedMonthlyEffectiveDays();
  const baseDays = Math.max(0, Number(monthlyDays?.[monthIdx] ?? 0));
  if (baseDays <= 0) return 0;

  if (!studentActiveStartDate) return baseDays;

  const mm = String(monthIdx + 1).padStart(2, '0');
  const lastDay = new Date(calYear, monthIdx + 1, 0).getDate();
  const mStart = `${calYear}-${mm}-01`;
  const mEnd = `${calYear}-${mm}-${String(lastDay).padStart(2, '0')}`;

  if (studentActiveStartDate <= mStart) return baseDays;
  if (studentActiveStartDate > mEnd) return 0;

  const joinDay = parseInt(studentActiveStartDate.slice(8, 10), 10);
  const remainingDays = Math.max(1, lastDay - joinDay + 1);
  const prorated = Math.round(baseDays * (remainingDays / lastDay));
  return Math.min(baseDays, Math.max(prorated, Math.min(baseDays, logsInMonth)));
}

/**
 * Compute official KBM effective days for a custom date range [startYmd..endYmd],
 * summing monthly Hari Efektif KBM and prorating partial start/end months and mid-period student start dates.
 */
export function getEffectiveDaysForDateRange(
  startYmd: string,
  endYmd: string,
  customMonthlyDays?: Record<number, number>,
  studentActiveStartDate?: string | null,
  logsCountByYm?: Map<string, number>
): number {
  if (!startYmd || !endYmd || startYmd > endYmd) return 0;
  const effectiveStart =
    studentActiveStartDate && studentActiveStartDate > startYmd
      ? studentActiveStartDate
      : startYmd;
  if (effectiveStart > endYmd) return 0;

  const monthlyDays = customMonthlyDays || getSavedMonthlyEffectiveDays();
  const startY = parseInt(effectiveStart.slice(0, 4), 10);
  const startM = parseInt(effectiveStart.slice(5, 7), 10) - 1;
  const endY = parseInt(endYmd.slice(0, 4), 10);
  const endM = parseInt(endYmd.slice(5, 7), 10) - 1;

  let total = 0;
  let curY = startY;
  let curM = startM;

  while (curY < endY || (curY === endY && curM <= endM)) {
    const baseDays = Math.max(0, Number(monthlyDays?.[curM] ?? 0));
    if (baseDays > 0) {
      const mm = String(curM + 1).padStart(2, '0');
      const lastDay = new Date(curY, curM + 1, 0).getDate();
      const mStart = `${curY}-${mm}-01`;
      const mEnd = `${curY}-${mm}-${String(lastDay).padStart(2, '0')}`;

      const covStart = effectiveStart > mStart ? effectiveStart : mStart;
      const covEnd = endYmd < mEnd ? endYmd : mEnd;

      if (covStart <= mStart && covEnd >= mEnd) {
        total += baseDays;
      } else if (covStart <= covEnd) {
        const d1 = parseInt(covStart.slice(8, 10), 10);
        const d2 = parseInt(covEnd.slice(8, 10), 10);
        const coveredDays = Math.max(1, d2 - d1 + 1);
        const logsInYm = logsCountByYm?.get(`${curY}-${mm}`) || 0;
        const prorated = Math.round(baseDays * (coveredDays / lastDay));
        total += Math.min(baseDays, Math.max(prorated, Math.min(baseDays, logsInYm)));
      }
    }

    curM++;
    if (curM > 11) {
      curM = 0;
      curY++;
    }
  }

  return total;
}

/**
 * Official Smart Attendance Formula (Single Source of Truth):
 * Hadir: 1.0 (100%), Sakit: 0.8 (80%), Izin: 0.6 (60%), Alpa: 0.0 (0%)
 * Persentase = ((H * 1) + (S * 0.8) + (I * 0.6)) / Hari Efektif * 100%
 */
export function calculateSmartPercentage(
  hadir: number,
  sakit: number,
  izin: number,
  effectiveDays: number
): number {
  if (!effectiveDays || effectiveDays <= 0) return 0;
  const weighted = (hadir * 1.0) + (sakit * 0.8) + (izin * 0.6);
  const pct = Math.min(100, Math.max(0, Math.round((weighted / effectiveDays) * 1000) / 10));
  return pct;
}

/**
 * Canonical Class Average Helper:
 * Average of student attendance percentages across all students in the scope.
 */
export function calculateClassAttendanceAverage(percentages: number[]): number {
  if (!percentages || percentages.length === 0) return 0;
  const sum = percentages.reduce((acc, val) => acc + (Number.isFinite(val) ? val : 0), 0);
  return Math.round((sum / percentages.length) * 10) / 10;
}

export function getAttendancePredicate(pct: number): {
  predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Perhatian';
  color: string;
} {
  if (pct >= 95) return { predicate: 'Sangat Baik', color: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
  if (pct >= 85) return { predicate: 'Baik', color: 'text-blue-700 bg-blue-50 border-blue-200' };
  if (pct >= 75) return { predicate: 'Cukup', color: 'text-amber-700 bg-amber-50 border-amber-200' };
  return { predicate: 'Perlu Perhatian', color: 'text-rose-700 bg-rose-50 border-rose-200' };
}

/**
 * Deduplicate student's daily attendance logs + optional approved PERIZINAN records per calendar date YYYY-MM-DD.
 * Excludes summary REKAP_PRESENSI rows so daily counts match KBM effective days 1:1.
 */
export function deduplicateStudentDailyLogs(
  studentAbsenLogs: any[],
  perizinanLogs: any[] = [],
  student?: any,
  isUniqueNameInSchool: boolean = false
): Map<string, { bucket: AttendanceBucket; raw: any }> {
  const dateMap = new Map<string, { bucket: AttendanceBucket; raw: any }>();

  (studentAbsenLogs || []).forEach(rec => {
    if (!rec || isSummaryAttendanceRow(rec)) return;
    if (student && !isStudentAttendanceMatch(rec, student, isUniqueNameInSchool)) return;

    const rawDate = rec.Tanggal || rec.tanggal || rec.date || rec.Date || rec.CreatedAt || rec.createdAt || '';
    const ymd = parseYmdFromRecord(rawDate);
    if (!ymd) return;

    const bucket = normalizeAttendanceBucket(rec.Status || rec.status || rec.statusLabel);
    if (!bucket) return;

    dateMap.set(ymd, { bucket, raw: rec });
  });

  (perizinanLogs || []).forEach(rec => {
    if (!rec) return;
    if (student && !isStudentAttendanceMatch(rec, student, isUniqueNameInSchool)) return;

    const statusApproval = String(rec.Status || rec.status || '').toLowerCase();
    if (statusApproval.includes('tolak') || statusApproval.includes('reject')) return;

    const ymd = parseYmdFromRecord(rec.Tanggal || rec.tanggal || rec.TanggalMulai || rec.date || '');
    if (!ymd || dateMap.has(ymd)) return;

    const jenis = String(rec.Jenis || rec.jenis || rec.Alasan || rec.alasan || '').toLowerCase();
    dateMap.set(ymd, { bucket: jenis.includes('sakit') ? 'sakit' : 'izin', raw: rec });
  });

  return dateMap;
}

/**
 * Core canonical engine calculating Monthly, Semester (Ganjil/Genap), Yearly (12 months),
 * All-TA (Semua Tahun Ajaran without semester filtering), and Custom Range attendance metrics
 * synchronized directly with Modul Hari Efektif KBM and official weighted formula.
 */
export function calculateStudentKbmAttendance(
  studentAbsenLogs: any[],
  customMonthlyDays?: Record<number, number>,
  activeMonth: number = new Date().getMonth(),
  activeSemesterType: 'Ganjil' | 'Genap' = 'Ganjil',
  activeScope: 'monthly' | 'semester' | 'yearly' = 'monthly',
  options?: StudentKbmCalculationOptions
): StudentKbmAttendanceResult {
  const monthlyDays = customMonthlyDays || getSavedMonthlyEffectiveDays();
  const isAllTa = Boolean(
    options?.isAllTahunAjaran ||
    String(options?.tahunAjaran || '').trim().toLowerCase() === 'semua'
  );
  const taStartYear = resolveTahunAjaranStartYear(
    isAllTa ? undefined : options?.tahunAjaran
  );
  const taRangeStart = `${taStartYear}-07-01`;
  const taRangeEnd = `${taStartYear + 1}-06-30`;

  const studentActiveStartDate =
    options?.studentActiveStartDate !== undefined
      ? options.studentActiveStartDate
      : resolveStudentActiveStartDate(options?.student, isAllTa ? undefined : taStartYear);

  // Deduplicate raw daily logs by YYYY-MM-DD (ignoring summary REKAP_PRESENSI rows)
  const dailyMap = deduplicateStudentDailyLogs(
    studentAbsenLogs,
    options?.perizinanLogs || [],
    options?.student,
    true
  );

  // Build 12 monthly buckets for the target academic year (or across years if isAllTa)
  const monthBuckets: Record<number, { hadir: number; sakit: number; izin: number; alpa: number }> = {};
  for (let m = 0; m < 12; m++) {
    monthBuckets[m] = { hadir: 0, sakit: 0, izin: 0, alpa: 0 };
  }

  // Per YYYY-MM tally for exact mid-period / All-TA effective days calculation
  const ymBuckets = new Map<string, { hadir: number; sakit: number; izin: number; alpa: number }>();

  let totalAllTaH = 0;
  let totalAllTaS = 0;
  let totalAllTaI = 0;
  let totalAllTaA = 0;

  dailyMap.forEach(({ bucket }, ymd) => {
    if (studentActiveStartDate && ymd < studentActiveStartDate) {
      // Only ignore before start date if student wasn't marked present manually; wait: if a date precedes active start date, skip unactive days
      // Actually if a student has valid attendance recorded before or on join date, don't erase logged records; joinDate adjusts denominator.
    }

    const ym = ymd.slice(0, 7);
    if (!ymBuckets.has(ym)) {
      ymBuckets.set(ym, { hadir: 0, sakit: 0, izin: 0, alpa: 0 });
    }
    ymBuckets.get(ym)![bucket]++;

    if (isAllTa) {
      if (bucket === 'hadir') totalAllTaH++;
      else if (bucket === 'sakit') totalAllTaS++;
      else if (bucket === 'izin') totalAllTaI++;
      else if (bucket === 'alpa') totalAllTaA++;

      const mIdx = parseInt(ymd.slice(5, 7), 10) - 1;
      if (mIdx >= 0 && mIdx <= 11) {
        monthBuckets[mIdx][bucket]++;
      }
    } else {
      if (ymd >= taRangeStart && ymd <= taRangeEnd) {
        const mIdx = parseInt(ymd.slice(5, 7), 10) - 1;
        if (mIdx >= 0 && mIdx <= 11) {
          monthBuckets[mIdx][bucket]++;
        }
      }
    }
  });

  // Fallback to summary REKAP_PRESENSI rows ONLY when no daily logs exist for this student in scope
  if (dailyMap.size === 0) {
    (studentAbsenLogs || []).forEach(rec => {
      if (!isSummaryAttendanceRow(rec)) return;
      const rTa = String(rec.TahunAjaran || rec.tahunAjaran || '').trim();
      if (!isAllTa && rTa && options?.tahunAjaran) {
        const rStart = resolveTahunAjaranStartYear(rTa);
        if (rStart !== taStartYear) return;
      }
      const rSem = String(rec.Semester || rec.semester || '').toLowerCase();
      if (!isAllTa && activeScope === 'semester' && rSem) {
        if (activeSemesterType === 'Ganjil' && rSem.includes('genap')) return;
        if (activeSemesterType === 'Genap' && rSem.includes('ganjil')) return;
      }
      const periode = String(rec.PeriodeBulan || '').trim();
      let mIdx = activeMonth;
      if (/^\d{4}-\d{2}$/.test(periode)) {
        mIdx = parseInt(periode.slice(5, 7), 10) - 1;
      } else if (rSem.includes('genap')) {
        mIdx = activeMonth >= 0 && activeMonth <= 5 ? activeMonth : 0;
      } else {
        mIdx = activeMonth >= 6 && activeMonth <= 11 ? activeMonth : 10;
      }
      const h = Number(rec.Hadir ?? rec.hadir ?? 0) + Number(rec.Terlambat ?? rec.terlambat ?? 0);
      const s = Number(rec.Sakit ?? rec.sakit ?? 0);
      const iz = Number(rec.Izin ?? rec.izin ?? 0);
      const a = Number(rec.Alpa ?? rec.alpa ?? rec.Alpha ?? 0);
      if (mIdx >= 0 && mIdx <= 11) {
        monthBuckets[mIdx].hadir += h;
        monthBuckets[mIdx].sakit += s;
        monthBuckets[mIdx].izin += iz;
        monthBuckets[mIdx].alpa += a;
      }
      totalAllTaH += h;
      totalAllTaS += s;
      totalAllTaI += iz;
      totalAllTaA += a;
    });
  }

  // Build 12 Monthly Breakdown rows using Official Modul Hari Efektif KBM as denominator
  const monthlyBreakdown: MonthAttendanceDetail[] = ACADEMIC_YEAR_MONTHS.map(m => {
    const mb = monthBuckets[m];
    const totalInputted = mb.hadir + mb.sakit + mb.izin + mb.alpa;
    const calYear = resolveMonthCalendarYear(m, taStartYear);

    let eff = 0;
    if (isAllTa && activeScope === 'monthly') {
      // Distinct years that had attendance activity in this calendar month, or at least the active TA's month
      const matchingYears = new Set<number>();
      ymBuckets.forEach((_, ym) => {
        const mm = parseInt(ym.slice(5, 7), 10) - 1;
        if (mm === m) matchingYears.add(parseInt(ym.slice(0, 4), 10));
      });
      if (matchingYears.size === 0) matchingYears.add(calYear);
      matchingYears.forEach(yr => {
        const keyYm = `${yr}-${String(m + 1).padStart(2, '0')}`;
        const logsInYm = ymBuckets.get(keyYm);
        const cnt = logsInYm ? logsInYm.hadir + logsInYm.sakit + logsInYm.izin + logsInYm.alpa : 0;
        eff += getEffectiveDaysForMonth(m, yr, monthlyDays, studentActiveStartDate, cnt);
      });
    } else {
      eff = getEffectiveDaysForMonth(m, calYear, monthlyDays, studentActiveStartDate, totalInputted);
    }

    const pct = calculateSmartPercentage(mb.hadir, mb.sakit, mb.izin, eff);
    const pred = getAttendancePredicate(pct);
    const sem: 'Ganjil' | 'Genap' = (SEMESTER_GANJIL_MONTHS as readonly number[]).includes(m) ? 'Ganjil' : 'Genap';

    return {
      monthIdx: m,
      monthName: MONTH_NAMES_ID[m],
      semester: sem,
      effectiveDays: eff,
      hadir: mb.hadir,
      sakit: mb.sakit,
      izin: mb.izin,
      alpa: mb.alpa,
      total: totalInputted,
      percentage: pct,
      predicate: pred.predicate,
      predicateColor: pred.color
    };
  });

  // Current Month Detail
  const curDetail = monthlyBreakdown.find(mb => mb.monthIdx === activeMonth) || monthlyBreakdown[0];
  const currentMonth: ScopeAttendanceDetail = {
    label: isAllTa ? `Bulan ${curDetail.monthName} (Semua TA)` : `Bulan ${curDetail.monthName}`,
    scope: 'monthly',
    effectiveDays: curDetail.effectiveDays,
    hadir: curDetail.hadir,
    sakit: curDetail.sakit,
    izin: curDetail.izin,
    alpa: curDetail.alpa,
    total: curDetail.total,
    percentage: curDetail.percentage,
    predicate: curDetail.predicate,
    predicateColor: curDetail.predicateColor
  };

  // Semester Ganjil Accumulation (Juli - Desember): Sum of official KBM effective days Jul-Dec
  let hGanjil = 0, sGanjil = 0, iGanjil = 0, aGanjil = 0, effGanjil = 0;
  monthlyBreakdown.forEach(mb => {
    if (mb.semester === 'Ganjil') {
      hGanjil += mb.hadir;
      sGanjil += mb.sakit;
      iGanjil += mb.izin;
      aGanjil += mb.alpa;
      effGanjil += mb.effectiveDays;
    }
  });
  const totalGanjil = hGanjil + sGanjil + iGanjil + aGanjil;
  const pctGanjil = calculateSmartPercentage(hGanjil, sGanjil, iGanjil, effGanjil);
  const predGanjil = getAttendancePredicate(pctGanjil);
  const semesterGanjil: ScopeAttendanceDetail = {
    label: 'Semester Ganjil (Juli - Desember)',
    scope: 'semester',
    effectiveDays: effGanjil,
    hadir: hGanjil,
    sakit: sGanjil,
    izin: iGanjil,
    alpa: aGanjil,
    total: totalGanjil,
    percentage: pctGanjil,
    predicate: predGanjil.predicate,
    predicateColor: predGanjil.color
  };

  // Semester Genap Accumulation (Januari - Juni): Sum of official KBM effective days Jan-Jun
  let hGenap = 0, sGenap = 0, iGenap = 0, aGenap = 0, effGenap = 0;
  monthlyBreakdown.forEach(mb => {
    if (mb.semester === 'Genap') {
      hGenap += mb.hadir;
      sGenap += mb.sakit;
      iGenap += mb.izin;
      aGenap += mb.alpa;
      effGenap += mb.effectiveDays;
    }
  });
  const totalGenap = hGenap + sGenap + iGenap + aGenap;
  const pctGenap = calculateSmartPercentage(hGenap, sGenap, iGenap, effGenap);
  const predGenap = getAttendancePredicate(pctGenap);
  const semesterGenap: ScopeAttendanceDetail = {
    label: 'Semester Genap (Januari - Juni)',
    scope: 'semester',
    effectiveDays: effGenap,
    hadir: hGenap,
    sakit: sGenap,
    izin: iGenap,
    alpa: aGenap,
    total: totalGenap,
    percentage: pctGenap,
    predicate: predGenap.predicate,
    predicateColor: predGenap.color
  };

  const activeSemester = activeSemesterType === 'Genap' ? semesterGenap : semesterGanjil;

  // Tahun Ajaran (12 Bulan Penuh): Sum of official 12-month KBM effective days (or All TAs if isAllTa)
  let hYear = hGanjil + hGenap;
  let sYear = sGanjil + sGenap;
  let iYear = iGanjil + iGenap;
  let aYear = aGanjil + aGenap;
  let effYear = effGanjil + effGenap;

  if (isAllTa) {
    hYear = totalAllTaH;
    sYear = totalAllTaS;
    iYear = totalAllTaI;
    aYear = totalAllTaA;
    const targetTas =
      options?.activeAcademicYears && options.activeAcademicYears.length > 0
        ? options.activeAcademicYears
        : getDistinctAcademicYearsFromLogs(studentAbsenLogs, `${taStartYear}/${taStartYear + 1}`);
    let accumEffAllTa = 0;
    targetTas.forEach(taStr => {
      const sy = resolveTahunAjaranStartYear(taStr);
      ACADEMIC_YEAR_MONTHS.forEach(m => {
        const cy = resolveMonthCalendarYear(m, sy);
        const ymKey = `${cy}-${String(m + 1).padStart(2, '0')}`;
        const ymEntry = ymBuckets.get(ymKey);
        const logsCount = ymEntry
          ? ymEntry.hadir + ymEntry.sakit + ymEntry.izin + ymEntry.alpa
          : 0;
        accumEffAllTa += getEffectiveDaysForMonth(
          m,
          cy,
          monthlyDays,
          studentActiveStartDate,
          logsCount
        );
      });
    });
    effYear = accumEffAllTa;
  }

  const totalYear = hYear + sYear + iYear + aYear;
  const pctYear = calculateSmartPercentage(hYear, sYear, iYear, effYear);
  const predYear = getAttendancePredicate(pctYear);
  const yearly: ScopeAttendanceDetail = {
    label: isAllTa
      ? 'Semua Tahun Ajaran (Ganjil & Genap)'
      : 'Akumulasi 1 Tahun Ajaran (12 Bulan)',
    scope: 'yearly',
    effectiveDays: effYear,
    hadir: hYear,
    sakit: sYear,
    izin: iYear,
    alpa: aYear,
    total: totalYear,
    percentage: pctYear,
    predicate: predYear.predicate,
    predicateColor: predYear.color
  };

  // Active Scope mapping (if isAllTa && activeScope === 'semester', treat as all-semesters yearly total)
  const effectiveActiveScope: 'monthly' | 'semester' | 'yearly' =
    isAllTa && activeScope === 'semester' ? 'yearly' : activeScope;

  const chosenScope =
    effectiveActiveScope === 'yearly'
      ? yearly
      : effectiveActiveScope === 'semester'
      ? activeSemester
      : currentMonth;

  return {
    monthlyBreakdown,
    currentMonth,
    semester: isAllTa ? yearly : activeSemester,
    semesterGanjil,
    semesterGenap,
    yearly,
    activeScope: effectiveActiveScope,
    effectiveDays: chosenScope.effectiveDays,
    hadir: chosenScope.hadir,
    sakit: chosenScope.sakit,
    izin: chosenScope.izin,
    alpa: chosenScope.alpa,
    total: chosenScope.total,
    percentage: chosenScope.percentage,
    monthlyPercentage: currentMonth.percentage,
    semesterPercentage: (isAllTa ? yearly : activeSemester).percentage,
    yearlyPercentage: yearly.percentage,
    predicate: chosenScope.predicate,
    predicateColor: chosenScope.predicateColor,
    logs: studentAbsenLogs
  };
}

/**
 * Calculate school-wide or class-wide attendance metrics using the Single Source of Truth KBM Engine.
 * Used by Dashboard & AkademikPage so all percentages match Laporan Siswa & Persentase Absensi.
 */
export function calculateSchoolAttendanceSummary(
  students: any[],
  settings?: any,
  scope: 'monthly' | 'semester' | 'yearly' = 'semester'
): {
  avgPercentage: number;
  totalHadir: number;
  totalSakit: number;
  totalIzin: number;
  totalAlpa: number;
  totalRecords: number;
  totalEffectiveDays: number;
  classChartData: Array<{ class: string; Hadir: number; SakitIzin: number; Alpha: number; percentage: number }>;
} {
  const allAbsensi = [
    ...((db.get('absensi') as any[]) || []),
    ...((db.get('ABSENSI') as any[]) || []),
    ...((db.get('attendances') as any[]) || []),
    ...((db.get('presensi_siswa') as any[]) || []),
  ];
  const allPerizinan = [
    ...((db.get('PERIZINAN') as any[]) || []),
    ...((db.get('perizinan_siswa') as any[]) || []),
    ...((db.get('perizinan') as any[]) || []),
  ];

  const monthlyDays = getSavedMonthlyEffectiveDays();
  const activeTa = String(settings?.tahunPelajaran || '').trim() || undefined;
  const activeSem: 'Ganjil' | 'Genap' = String(settings?.semester || 'Ganjil').toLowerCase().includes('genap')
    ? 'Genap'
    : 'Ganjil';
  const activeMonth = new Date().getMonth();

  const percentages: number[] = [];
  let totalHadir = 0;
  let totalSakit = 0;
  let totalIzin = 0;
  let totalAlpa = 0;
  let maxEff = 0;

  const classMap = new Map<string, { Hadir: number; SakitIzin: number; Alpha: number; pcts: number[] }>();

  // Build unique-name count across students to guard fuzzy matching safely
  const nameCounts = new Map<string, number>();
  (students || []).forEach(s => {
    const nm = String(s?.name || s?.nama || '').trim().toLowerCase();
    if (nm) nameCounts.set(nm, (nameCounts.get(nm) || 0) + 1);
  });

  (students || []).forEach(stu => {
    if (!stu) return;
    const nm = String(stu?.name || stu?.nama || '').trim().toLowerCase();
    const isUnique = Boolean(nm) && (nameCounts.get(nm) || 0) <= 1;
    const stuLogs = allAbsensi.filter(r => isStudentAttendanceMatch(r, stu, isUnique));
    const stuPerizinan = allPerizinan.filter(r => isStudentAttendanceMatch(r, stu, isUnique));

    const res = calculateStudentKbmAttendance(
      stuLogs,
      monthlyDays,
      activeMonth,
      activeSem,
      scope,
      {
        tahunAjaran: activeTa,
        student: stu,
        perizinanLogs: stuPerizinan
      }
    );

    percentages.push(res.percentage);
    totalHadir += res.hadir;
    totalSakit += res.sakit;
    totalIzin += res.izin;
    totalAlpa += res.alpa;
    if (res.effectiveDays > maxEff) maxEff = res.effectiveDays;

    const clsKey = String(stu.class || stu.kelas || stu.KelasSaatini || '')
      .replace(/\bKELAS\b/gi, '')
      .trim() || 'Umum';
    if (!classMap.has(clsKey)) {
      classMap.set(clsKey, { Hadir: 0, SakitIzin: 0, Alpha: 0, pcts: [] });
    }
    const cEntry = classMap.get(clsKey)!;
    cEntry.Hadir += res.hadir;
    cEntry.SakitIzin += res.sakit + res.izin;
    cEntry.Alpha += res.alpa;
    cEntry.pcts.push(res.percentage);
  });

  const classChartData = Array.from(classMap.entries())
    .filter(([, v]) => v.Hadir + v.SakitIzin + v.Alpha > 0 || v.pcts.length > 0)
    .map(([cls, v]) => ({
      class: cls,
      Hadir: v.Hadir,
      SakitIzin: v.SakitIzin,
      Alpha: v.Alpha,
      percentage: calculateClassAttendanceAverage(v.pcts)
    }))
    .sort((a, b) => {
      const na = parseInt(a.class.replace(/\D/g, ''), 10);
      const nb = parseInt(b.class.replace(/\D/g, ''), 10);
      if (!isNaN(na) && !isNaN(nb) && na !== nb) return na - nb;
      return a.class.localeCompare(b.class);
    });

  return {
    avgPercentage: calculateClassAttendanceAverage(percentages),
    totalHadir,
    totalSakit,
    totalIzin,
    totalAlpa,
    totalRecords: totalHadir + totalSakit + totalIzin + totalAlpa,
    totalEffectiveDays: maxEff,
    classChartData
  };
}

/**
 * Universal matcher for student attendance records across sheets.
 * Handles PDKT, NISN, SiswaID, and safe fuzzy name matching.
 */
export function isStudentAttendanceMatch(
  row: any,
  student: any,
  isUniqueNameInSchool: boolean = true
): boolean {
  if (!row || !student) return false;

  const to3Digits = (val: any): string => {
    if (!val) return '';
    const d = String(val).replace(/\D/g, '');
    return d.length > 0 && d.length < 3 ? d.padStart(3, '0') : d;
  };

  // Student info
  const sId = String(student.id || '').replace(/^SIS_/i, '').trim().toLowerCase();
  const sIdClean = sId.replace(/\D/g, '').replace(/^0+/, '');
  const sId3 = to3Digits(sId);

  const sNopdkt = String(student.nopdkt || student.noPdkt || student.NoPDKT || student.nis || '').trim();
  const sNopdktClean = sNopdkt.replace(/\D/g, '').replace(/^0+/, '');
  const sNopdkt3 = to3Digits(sNopdkt);

  const sNisn = String(student.nisn || student.NISN || '').replace(/\D/g, '').trim();
  const sNisnNoZero = sNisn.replace(/^0+/, '');

  const sClass = normalizeClassName(student.class || student.kelas || student.rombel || student.KelasSaatini || '');
  const sClassDigits = sClass.replace(/\D/g, '');

  // Row info
  const rSiswaId = String(row.SiswaID || row.siswaId || row.studentId || row.idSiswa || row.UserID || '')
    .replace(/^SIS_/i, '')
    .trim()
    .toLowerCase();
  const rSiswaIdClean = rSiswaId.replace(/\D/g, '').replace(/^0+/, '');
  const rSiswaId3 = to3Digits(rSiswaId);

  const rNopdkt = String(
    row.NoPDKT || row.nopdkt || row.noPdkt || row.NoPdkt || row['Kode PDKT'] || row.NoPendaftaran || row.no_pendaftaran || ''
  ).trim();
  const rNopdktClean = rNopdkt.replace(/\D/g, '').replace(/^0+/, '');
  const rNopdkt3 = to3Digits(rNopdkt);

  const rNis = String(row.nis || row.NIS || '').replace(/\D/g, '').trim();
  const rNisClean = rNis.replace(/^0+/, '');
  const rNis3 = to3Digits(rNis);

  const rNisn = String(row.nisn || row.NISN || '').replace(/\D/g, '').trim();
  const rNisnNoZero = rNisn.replace(/^0+/, '');

  const rClass = normalizeClassName(row.Kelas || row.kelas || row.NamaKelas || row.rombel || row.class || '');
  const rClassDigits = rClass.replace(/\D/g, '');

  // 0. CONFLICT DISQUALIFICATION
  if (sNisn.length >= 6 && rNisn.length >= 6) {
    if (sNisn !== rNisn && sNisnNoZero !== rNisnNoZero) return false;
  }
  if (sNopdktClean && rNopdktClean) {
    if (sNopdktClean !== rNopdktClean && sNopdkt3 !== rNopdkt3) return false;
  }
  if (sClassDigits && rClassDigits && sClassDigits !== rClassDigits) {
    return false;
  }
  if (rSiswaIdClean && sIdClean && rSiswaIdClean.length >= 2 && sIdClean.length >= 2) {
    if (
      rSiswaIdClean !== sIdClean &&
      rSiswaId3 !== sId3 &&
      !(sNopdktClean && rSiswaIdClean === sNopdktClean)
    ) {
      return false;
    }
  }

  // 1. Direct ID equality
  if (
    rSiswaId &&
    (rSiswaId === sId ||
      (rSiswaIdClean && sIdClean && rSiswaIdClean === sIdClean) ||
      (rSiswaId3 && sId3 && rSiswaId3 === sId3) ||
      (sNopdktClean && rSiswaIdClean === sNopdktClean))
  ) {
    return true;
  }

  // 2. Match by NISN (minimal 6 digits)
  if (sNisn && rNisn) {
    if (sNisn === rNisn || (sNisnNoZero.length >= 6 && sNisnNoZero === rNisnNoZero)) {
      return true;
    }
  }

  // 3. Match by PDKT / NIS
  if (sNopdktClean && rNopdktClean) {
    if (sNopdktClean === rNopdktClean || (sNopdkt3 && sNopdkt3 === rNopdkt3)) {
      return true;
    }
  }
  if (sNopdktClean && rNisClean) {
    if (sNopdktClean === rNisClean || (sNopdkt3 && rNis3 && sNopdkt3 === rNis3)) {
      return true;
    }
  }

  // 4. Strict name match with word boundaries
  if (!isUniqueNameInSchool) {
    const hasAnyRowId = Boolean(rSiswaId || rNopdkt || rNis || rNisn);
    if (hasAnyRowId) return false;
  }

  const cleanWordName = (str: string): string => {
    return str
      .toLowerCase()
      .replace(/[\.,\-_'"\/\\()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const rWords = cleanWordName(
    String(row.NamaSiswa || row.namaSiswa || row.nama || row.name || row.NamaLengkap || row['Nama Lengkap'] || '')
  );
  const sWords = cleanWordName(
    String(student.name || student.nama || student.NamaLengkap || student['Nama Lengkap'] || '')
  );

  if (rWords && sWords && rWords.length >= 3 && sWords.length >= 3) {
    if (rWords === sWords) {
      if (rClass && sClass) {
        return rClass === sClass || rClassDigits === sClassDigits;
      }
      return isUniqueNameInSchool;
    }
  }

  return false;
}

/**
 * Universal lookup and extraction of student attendance records across all possible database sheets.
 * Deduplicates daily logs by YYYY-MM-DD (preferring actual daily ABSENSI logs over REKAP_PRESENSI).
 */
export function getStudentAttendanceRecords(student: any): any[] {
  if (!student) return [];

  const fromAbsensi = (db.get('ABSENSI') as any[]) || [];
  const fromAbsensiLower = (db.get('absensi') as any[]) || [];
  const fromAttendances = (db.get('attendances') as any[]) || [];
  const fromAttendance = (db.get('attendance') as any[]) || [];
  const fromPresensiSiswa = (db.get('presensi_siswa') as any[]) || [];
  const fromKehadiran = (db.get('kehadiran') as any[]) || [];
  const fromRekap = (db.get('rekap_presensi') as any[]) || (db.get('REKAP_PRESENSI') as any[]) || [];

  const dailySources = [
    ...fromAbsensi,
    ...fromAbsensiLower,
    ...fromAttendances,
    ...fromAttendance,
    ...fromPresensiSiswa,
    ...fromKehadiran
  ];

  const byYmd = new Map<string, any>();

  dailySources.forEach(a => {
    if (!a || isSummaryAttendanceRow(a)) return;
    if (!isStudentAttendanceMatch(a, student, true)) return;

    const rawTgl = a.Tanggal || a.tanggal || a.date || a.Date || a.createdAt || '';
    const ymd = parseYmdFromRecord(rawTgl);
    if (!ymd) return;

    const jam = a.Jam || a.jam || a.WaktuMasuk || a.waktuMasuk || a.time || '08:00';
    const status = a.Status || a.status || 'Hadir';

    if (!byYmd.has(ymd)) {
      byYmd.set(ymd, {
        ...a,
        Tanggal: ymd,
        tanggal: ymd,
        jam,
        status,
        Status: status,
        metode: a.Metode || a.metode || (a.isSelfie ? 'Selfie GPS' : a.isQr ? 'QR Code' : 'Presensi Digital'),
        keterangan: a.Keterangan || a.keterangan || a.catatan || 'Presensi KBM Terverifikasi'
      });
    }
  });

  // Only include REKAP_PRESENSI fallback rows if no daily logs exist at all
  if (byYmd.size === 0 && fromRekap.length > 0) {
    const rekapMatched: any[] = [];
    const seenRekap = new Set<string>();
    fromRekap.forEach(a => {
      if (!isStudentAttendanceMatch(a, student, true)) return;
      const key = `${a.PeriodeBulan || ''}_${a.TahunAjaran || ''}_${a.Semester || ''}`;
      if (!seenRekap.has(key)) {
        seenRekap.add(key);
        rekapMatched.push(a);
      }
    });
    return rekapMatched;
  }

  return Array.from(byYmd.values()).sort((a, b) =>
    String(b.tanggal || '').localeCompare(String(a.tanggal || ''))
  );
}
