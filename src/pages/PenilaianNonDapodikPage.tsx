import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Swal from 'sweetalert2';
import {
  ClipboardCheck, User, Send, RefreshCw, Search, Eye, X, Info,
  MapPin, Hash, Sparkles, ArrowLeft, Link2, Check, Lock, Trophy
} from 'lucide-react';
import { useStore, cleanStudentClass } from '../store';
import { useActiveRole } from '../lib/permissions';
import { db } from '../data/db';
import { DEFAULT_APP_CONFIG, normalizeProductionGasUrl } from '../data/config';
import { pullSpecificSheetFromGas } from '../utils/gasSync';
import { fetchFromGAS } from '../lib/api';
import { normalizeClassName, getStudentStatusYatim } from '../lib/utils';
import { getStudentCompleteness } from '../lib/berkasRules';
import { buildStudentAttendanceSection, resolveReportDateRange, LaporanSiswaFilter } from '../lib/laporanSiswaEngine';
import { normalizePhotoUrl } from '../components/akademik/StudentAvatar';
import {
  deduplicateTagihanList,
  normalizeTagihanRow,
  deduplicatePembayaranList,
  normalizePembayaranRow,
  deduplicateTabunganList,
  normalizeTabunganRow,
  summarizeTabunganTotals,
} from '../lib/keuanganNormalizers';
import {
  PredikatNilai,
  KategoriNonDapodik,
  KATEGORI_NON_DAPODIK,
  KATEGORI_BOBOT_NON_DAPODIK,
  RUBRIK_PENILAIAN_NON_DAPODIK,
  ASPEK_PENILAIAN_NON_DAPODIK,
  PENILAIAN_NON_DAPODIK_SHEET_NAME,
  extractScoreValue,
  formatNilaiPredikatLabel,
  getPredikatFromAverage,
} from '../data/penilaianNonDapodik';
import CustomDropdown, { DropdownOption } from '../components/common/CustomDropdown';
import { showPenilaianShareModal } from '../utils/publicLink';

interface SubmissionRecord {
  [key: string]: any;
}

interface OverallScoreSummary {
  totalSkorMentah: number;
  maxSkorMentah: number;
  rataRataAspek: number;
  nilaiKarakterEtika100: number;
  nilaiDisiplinKemandirian100: number;
  nilaiSosialKepemimpinan100: number;
  nilaiKreativitasPengembangan100: number;
  kontribusiKarakterEtika: number;
  kontribusiDisiplinKemandirian: number;
  kontribusiSosialKepemimpinan: number;
  kontribusiKreativitasPengembangan: number;
  nilaiAspek100: number;
  nilaiKehadiran100: number;
  nilaiKeuangan100: number;
  sisaTabungan: number;
  kontribusiKehadiran: number;
  kontribusiKeuangan: number;
  kontribusiAspek: number;
  nilaiKeseluruhan: number;
  predikatKode: PredikatNilai;
  predikatLabel: string;
}

const isPureGasStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  const host = String(window.location.hostname || '').toLowerCase();
  return (
    typeof (window as any).google !== 'undefined' &&
    Boolean((window as any).google?.script?.run)
  ) || host.includes('googleusercontent.com') || host.includes('script.google.com');
};

interface ParsedApiResponse {
  ok: boolean;
  status: number;
  isJson: boolean;
  isHtml: boolean;
  isSpaHtml: boolean;
  json: any;
  rawText: string;
}

const parseApiResponseSafely = async (resp: Response): Promise<ParsedApiResponse> => {
  const rawText = await resp.text().catch(() => '');
  const trimmed = rawText.trim();
  const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
  const lower = trimmed.toLowerCase();
  const looksLikeHtml =
    trimmed.startsWith('<') ||
    lower.includes('<!doctype') ||
    lower.includes('<html') ||
    contentType.includes('text/html');
  const isSpaHtml =
    looksLikeHtml &&
    (lower.includes('/src/main.tsx') ||
      lower.includes('/assets/index-') ||
      lower.includes('<div id="root"') ||
      lower.includes('sista tambora'));

  if (!trimmed || looksLikeHtml) {
    return {
      ok: resp.ok,
      status: resp.status,
      isJson: false,
      isHtml: looksLikeHtml,
      isSpaHtml,
      json: null,
      rawText: trimmed,
    };
  }

  try {
    const json = JSON.parse(trimmed);
    return {
      ok: resp.ok,
      status: resp.status,
      isJson: true,
      isHtml: false,
      isSpaHtml: false,
      json,
      rawText: trimmed,
    };
  } catch {
    return {
      ok: resp.ok,
      status: resp.status,
      isJson: false,
      isHtml: looksLikeHtml,
      isSpaHtml: false,
      json: null,
      rawText: trimmed,
    };
  }
};

const normIdToken = (val: any): string => {
  const clean = String(val ?? '').replace(/^'+/, '').trim().toUpperCase();
  if (!clean || clean === '-' || clean === 'NULL' || clean === 'UNDEFINED') return '';
  return clean;
};

const extractClassGradeNumber = (cls: string): number => {
  const c = String(cls || '').trim().toUpperCase();
  if (!c || c === '-') return 999;
  const numMatch = c.match(/(\d+)/);
  if (numMatch) return Number(numMatch[1]);
  if (c.includes('PAUD') || c.includes('TK')) return 0;
  if (c.includes('PAKET A')) return 1;
  if (c.includes('PAKET B')) return 7;
  if (c.includes('PAKET C')) return 10;
  return 999;
};

const extractClassSortKey = (cls: string): [number, number, string] => {
  const c = String(cls || '').trim().toUpperCase();
  const num = extractClassGradeNumber(c);
  let tier = 9;
  if (c.includes('PAKET A') || (num >= 1 && num <= 6)) tier = 1;
  else if (c.includes('PAKET B') || (num >= 7 && num <= 9)) tier = 2;
  else if (c.includes('PAKET C') || (num >= 10 && num <= 12)) tier = 3;
  return [tier, num, c];
};

const cleanAreaLabel = (val: any): string => {
  const s = String(val ?? '').trim();
  const low = s.toLowerCase();
  if (!s || s === '-' || s === '--' || low === 'null' || low === 'undefined' || low === 'belum terdata') {
    return '';
  }
  if (s === s.toUpperCase() || s === s.toLowerCase()) {
    return s.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
  }
  return s;
};

const getStudentKelurahan = (s: any): string => {
  if (!s) return '';
  return cleanAreaLabel(s.kelurahan ?? s.Kelurahan ?? s.kel ?? s.Desa ?? s.desa);
};

const getStudentKecamatan = (s: any): string => {
  if (!s) return '';
  return cleanAreaLabel(s.kecamatan ?? s.Kecamatan ?? s.kec);
};

const cleanNoPlaceholder = (val: any): string => {
  const s = String(val ?? '').trim();
  const low = s.toLowerCase();
  if (!s || s === '-' || s === '--' || s === '0' || low === 'tidak' || low === 'none' || low === 'null' || low === 'undefined') {
    return '';
  }
  return s;
};

const escapeHtml = (str: string): string =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const fmtRupiah = (amount: number): string => {
  const num = Number(amount || 0);
  const sign = num < 0 ? '-' : '';
  return `${sign}Rp ${Math.abs(Math.round(num)).toLocaleString('id-ID')}`;
};

const getPredikatBadgeStyle = (kode: PredikatNilai): string => {
  switch (kode) {
    case 'SB':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'B':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'C':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    default:
      return 'bg-rose-50 text-rose-700 border-rose-200';
  }
};

const getPredikatFromNilai100 = (nilai100: number): { kode: PredikatNilai; label: string } => {
  if (nilai100 >= 86) return { kode: 'SB', label: 'SB — Sangat Baik' };
  if (nilai100 >= 71) return { kode: 'B', label: 'B — Baik' };
  if (nilai100 >= 56) return { kode: 'C', label: 'C — Cukup' };
  return { kode: 'K', label: 'K — Kurang' };
};

/**
 * Bobot Nilai Keseluruhan (Skala 0-100) — 6 Komponen Resmi:
 * 1. Kehadiran: 50%
 * 2. Keuangan (Administrasi & Tabungan): 15%
 * 3. Karakter & Etika: 15%
 * 4. Disiplin & Kemandirian: 10%
 * 5. Sosial & Kepemimpinan: 5%
 * 6. Kreativitas & Pengembangan: 5%
 * Total Bobot = 100% (Non-Akademik 30 Aspek = 35%)
 */
const computeOverallEvaluation = (params: {
  totalSkorMentah: number;
  jumlahAspekTerisi: number;
  aspectScoresMap?: Record<string, any>;
  persenKehadiran: number;
  totalTagihan: number;
  totalPembayaranMasuk: number;
  sisaTagihan: number;
  totalTabungan: number;
}): OverallScoreSummary => {
  const maxSkorMentah = ASPEK_PENILAIAN_NON_DAPODIK.length * 4; // 120
  const totalSkorMentah = Math.max(0, Math.min(maxSkorMentah, Number(params.totalSkorMentah) || 0));
  const rataRataAspek = params.jumlahAspekTerisi > 0 ? totalSkorMentah / params.jumlahAspekTerisi : 0;

  const categoryValues: Record<KategoriNonDapodik, number> = {
    'Karakter & Etika': 0,
    'Disiplin & Kemandirian': 0,
    'Sosial & Kepemimpinan': 0,
    'Kreativitas & Pengembangan': 0,
  };

  if (params.aspectScoresMap) {
    KATEGORI_NON_DAPODIK.forEach((kat) => {
      const items = ASPEK_PENILAIAN_NON_DAPODIK.filter((a) => a.kategori === kat);
      const maxKat = items.length * 4;
      let sumKat = 0;
      items.forEach((a) => {
        sumKat += extractScoreValue(params.aspectScoresMap?.[a.columnName] ?? params.aspectScoresMap?.[a.key]);
      });
      categoryValues[kat] = maxKat > 0 ? (sumKat / maxKat) * 100 : 0;
    });
  } else {
    const uniform100 = maxSkorMentah > 0 ? (totalSkorMentah / maxSkorMentah) * 100 : 0;
    KATEGORI_NON_DAPODIK.forEach((kat) => {
      categoryValues[kat] = uniform100;
    });
  }

  const nilaiKarakterEtika100 = categoryValues['Karakter & Etika'];
  const nilaiDisiplinKemandirian100 = categoryValues['Disiplin & Kemandirian'];
  const nilaiSosialKepemimpinan100 = categoryValues['Sosial & Kepemimpinan'];
  const nilaiKreativitasPengembangan100 = categoryValues['Kreativitas & Pengembangan'];

  const kontribusiKarakterEtika = nilaiKarakterEtika100 * KATEGORI_BOBOT_NON_DAPODIK['Karakter & Etika'];
  const kontribusiDisiplinKemandirian =
    nilaiDisiplinKemandirian100 * KATEGORI_BOBOT_NON_DAPODIK['Disiplin & Kemandirian'];
  const kontribusiSosialKepemimpinan =
    nilaiSosialKepemimpinan100 * KATEGORI_BOBOT_NON_DAPODIK['Sosial & Kepemimpinan'];
  const kontribusiKreativitasPengembangan =
    nilaiKreativitasPengembangan100 * KATEGORI_BOBOT_NON_DAPODIK['Kreativitas & Pengembangan'];

  const kontribusiAspek =
    kontribusiKarakterEtika +
    kontribusiDisiplinKemandirian +
    kontribusiSosialKepemimpinan +
    kontribusiKreativitasPengembangan;
  const nilaiAspek100 = kontribusiAspek / 0.35;
  const nilaiKehadiran100 = Math.min(100, Math.max(0, Number(params.persenKehadiran) || 0));

  const tagihan = Math.max(0, Number(params.totalTagihan) || 0);
  const terbayar = Math.max(0, Number(params.totalPembayaranMasuk) || 0);
  const tabungan = Number(params.totalTabungan) || 0;
  const sisaBayar = Math.max(0, Number(params.sisaTagihan ?? Math.max(0, tagihan - terbayar)));
  const sisaTabungan = tabungan - sisaBayar;

  let nilaiKeuangan100 = 100;
  if (tagihan > 0) {
    const rasioBayar = ((terbayar + tabungan) / tagihan) * 100;
    nilaiKeuangan100 = Math.min(100, Math.max(0, rasioBayar));
  }

  const kontribusiKehadiran = nilaiKehadiran100 * 0.50;
  const kontribusiKeuangan = nilaiKeuangan100 * 0.15;
  const nilaiKeseluruhan = kontribusiKehadiran + kontribusiKeuangan + kontribusiAspek;

  const predikat = getPredikatFromNilai100(nilaiKeseluruhan);

  return {
    totalSkorMentah,
    maxSkorMentah,
    rataRataAspek: Number(rataRataAspek.toFixed(2)),
    nilaiKarakterEtika100: Number(nilaiKarakterEtika100.toFixed(2)),
    nilaiDisiplinKemandirian100: Number(nilaiDisiplinKemandirian100.toFixed(2)),
    nilaiSosialKepemimpinan100: Number(nilaiSosialKepemimpinan100.toFixed(2)),
    nilaiKreativitasPengembangan100: Number(nilaiKreativitasPengembangan100.toFixed(2)),
    kontribusiKarakterEtika: Number(kontribusiKarakterEtika.toFixed(2)),
    kontribusiDisiplinKemandirian: Number(kontribusiDisiplinKemandirian.toFixed(2)),
    kontribusiSosialKepemimpinan: Number(kontribusiSosialKepemimpinan.toFixed(2)),
    kontribusiKreativitasPengembangan: Number(kontribusiKreativitasPengembangan.toFixed(2)),
    nilaiAspek100: Number(nilaiAspek100.toFixed(2)),
    nilaiKehadiran100: Number(nilaiKehadiran100.toFixed(2)),
    nilaiKeuangan100: Number(nilaiKeuangan100.toFixed(2)),
    sisaTabungan,
    kontribusiKehadiran: Number(kontribusiKehadiran.toFixed(2)),
    kontribusiKeuangan: Number(kontribusiKeuangan.toFixed(2)),
    kontribusiAspek: Number(kontribusiAspek.toFixed(2)),
    nilaiKeseluruhan: Number(nilaiKeseluruhan.toFixed(2)),
    predikatKode: predikat.kode,
    predikatLabel: predikat.label,
  };
};

interface PenilaianNonDapodikPageProps {
  embedded?: boolean;
  initialSubTab?: string;
  onBack?: () => void;
  onOpenLogin?: () => void;
}

export default function PenilaianNonDapodikPage({
  embedded = false,
  initialSubTab,
  onBack,
  onOpenLogin,
}: PenilaianNonDapodikPageProps = {}) {
  const { settings, students, setStudents } = useStore();
  const { role } = useActiveRole();
  const isAdminRole =
    role.level <= 2 ||
    ['RL-001', 'RL-002', 'RL-003', 'RL-004'].includes(role.id) ||
    Boolean(role.generalActions?.canManageSettings);
  const isAdminView = Boolean(embedded) && isAdminRole;
  const [copiedLink, setCopiedLink] = useState(false);

  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isRefreshingHistory, setIsRefreshingHistory] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [photoLoadError, setPhotoLoadError] = useState<boolean>(false);

  const [localStudents, setLocalStudents] = useState<any[]>(() =>
    Array.isArray(students) && students.length > 0 ? students : []
  );
  const [kelasSheetRows, setKelasSheetRows] = useState<any[]>(() =>
    db.get('KELAS') || db.get('kelas') || []
  );
  const [tagihanRows, setTagihanRows] = useState<any[]>(() =>
    db.get('TAGIHAN') || db.get('tagihan') || db.get('keuangan_tagihan') || []
  );
  const [pembayaranRows, setPembayaranRows] = useState<any[]>(() =>
    db.get('PEMBAYARAN') || db.get('pembayaran') || db.get('keuangan_pembayaran') || []
  );
  const [invoiceRows, setInvoiceRows] = useState<any[]>(() =>
    db.get('INVOICE') || db.get('invoice') || db.get('keuangan_invoices') || []
  );
  const [tabunganRows, setTabunganRows] = useState<any[]>(() =>
    db.get('TABUNGAN') || db.get('tabungan') || db.get('keuangan_tabungan') || []
  );
  const [historyRows, setHistoryRows] = useState<SubmissionRecord[]>(() =>
    db.get('PENILAIAN_NON_DAPODIK') || db.get(PENILAIAN_NON_DAPODIK_SHEET_NAME) || []
  );
  const [attendanceVersion, setAttendanceVersion] = useState<number>(0);

  const [namaPengisi, setNamaPengisi] = useState<string>('');
  const [selectedKelas, setSelectedKelas] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [aspectScores, setAspectScores] = useState<Record<string, PredikatNilai | ''>>({});
  const [catatanTambahan, setCatatanTambahan] = useState<string>('');

  const [activeAdminTab, setActiveAdminTab] = useState<'form' | 'riwayat' | 'peringkat'>(
    initialSubTab === 'riwayat' || initialSubTab === 'peringkat' ? initialSubTab : 'form'
  );
  const [historySearch, setHistorySearch] = useState<string>('');
  const [historyKelasFilter, setHistoryKelasFilter] = useState<string>('ALL');
  const [rankingAspekFilter, setRankingAspekFilter] = useState<string>('ALL');
  const [rankingKelasFilter, setRankingKelasFilter] = useState<string>('ALL');
  const [detailModalRecord, setDetailModalRecord] = useState<any | null>(null);

  const scriptUrl = normalizeProductionGasUrl(
    settings.scriptUrl || DEFAULT_APP_CONFIG.scriptUrl || ''
  );
  const spreadsheetId = String(
    settings.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId || '1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro'
  ).trim();

  const fetchSheetRowsAdaptive = useCallback(
    async (sheetName: string, force = false): Promise<any[]> => {
      const pureGas = isPureGasStandalone();
      if (!pureGas) {
        try {
          const url = `/api/sheet-data/${encodeURIComponent(sheetName)}?spreadsheetId=${encodeURIComponent(spreadsheetId)}${force ? '&force=true' : ''}`;
          const resp = await fetch(url, { headers: { Accept: 'application/json' } });
          const parsed = await parseApiResponseSafely(resp);
          if (parsed.ok && parsed.isJson && parsed.json?.success && Array.isArray(parsed.json.data)) {
            return parsed.json.data;
          }
        } catch {
          // Fall back to direct GAS pull below
        }
      }
      if (scriptUrl) {
        try {
          const res = await pullSpecificSheetFromGas(sheetName, scriptUrl, { force });
          if (res?.success && Array.isArray(res.data)) return res.data;
        } catch {
          // Return empty gracefully
        }
      }
      return [];
    },
    [spreadsheetId, scriptUrl]
  );

  const loadHistoryData = useCallback(
    async (force = false) => {
      setIsRefreshingHistory(true);
      try {
        if (!isPureGasStandalone()) {
          try {
            const resp = await fetch(
              `/api/penilaian-non-dapodik?spreadsheetId=${encodeURIComponent(spreadsheetId)}${force ? '&force=true' : ''}`,
              { headers: { Accept: 'application/json' } }
            );
            const parsed = await parseApiResponseSafely(resp);
            if (parsed.ok && parsed.isJson && parsed.json?.success && Array.isArray(parsed.json.data)) {
              setHistoryRows(parsed.json.data);
              db.set('PENILAIAN_NON_DAPODIK', parsed.json.data);
              return;
            }
          } catch {
            // Fall back below
          }
        }
        const rows = await fetchSheetRowsAdaptive(PENILAIAN_NON_DAPODIK_SHEET_NAME, force);
        if (Array.isArray(rows)) {
          setHistoryRows(rows);
          db.set('PENILAIAN_NON_DAPODIK', rows);
        }
      } finally {
        setIsRefreshingHistory(false);
      }
    },
    [fetchSheetRowsAdaptive, spreadsheetId]
  );

  const loadAllRequiredData = useCallback(
    async (force = false) => {
      setIsInitialLoading(true);
      try {
        const [
          siswaRaw,
          kelasRaw,
          tagihanRaw,
          pembayaranRaw,
          invoiceRaw,
          tabunganRaw,
          absensiRaw,
          rekapPresensiRaw,
          perizinanRaw,
        ] = await Promise.all([
          fetchSheetRowsAdaptive('SISWA', force),
          fetchSheetRowsAdaptive('KELAS', force),
          fetchSheetRowsAdaptive('TAGIHAN', force),
          fetchSheetRowsAdaptive('PEMBAYARAN', force),
          fetchSheetRowsAdaptive('INVOICE', force),
          fetchSheetRowsAdaptive('TABUNGAN', force),
          fetchSheetRowsAdaptive('ABSENSI', force),
          fetchSheetRowsAdaptive('REKAP_PRESENSI', force),
          fetchSheetRowsAdaptive('PERIZINAN', force),
        ]);

        const currentStoreStudents = useStore.getState().students;
        if (Array.isArray(siswaRaw) && siswaRaw.length > 0) {
          const cleaned = siswaRaw.map((r: any) => cleanStudentClass(r)).filter((s: any) => s && s.name);
          if (cleaned.length > 0) {
            setLocalStudents(cleaned);
            if (!Array.isArray(currentStoreStudents) || currentStoreStudents.length === 0) {
              setStudents(cleaned);
            }
          }
        } else if (Array.isArray(currentStoreStudents) && currentStoreStudents.length > 0) {
          setLocalStudents(currentStoreStudents);
        }

        if (Array.isArray(kelasRaw) && kelasRaw.length > 0) setKelasSheetRows(kelasRaw);
        if (Array.isArray(tagihanRaw) && tagihanRaw.length > 0) setTagihanRows(tagihanRaw);
        if (Array.isArray(pembayaranRaw) && pembayaranRaw.length > 0) setPembayaranRows(pembayaranRaw);
        if (Array.isArray(invoiceRaw) && invoiceRaw.length > 0) setInvoiceRows(invoiceRaw);
        if (Array.isArray(tabunganRaw) && tabunganRaw.length > 0) setTabunganRows(tabunganRaw);

        if (Array.isArray(absensiRaw) && absensiRaw.length > 0) {
          db.set('ABSENSI', absensiRaw, { skipPush: true, silentEvent: true });
        }
        if (Array.isArray(rekapPresensiRaw) && rekapPresensiRaw.length > 0) {
          db.set('REKAP_PRESENSI', rekapPresensiRaw, { skipPush: true, silentEvent: true });
        }
        if (Array.isArray(perizinanRaw) && perizinanRaw.length > 0) {
          db.set('PERIZINAN', perizinanRaw, { skipPush: true, silentEvent: true });
        }
        setAttendanceVersion((v) => v + 1);

        if (isAdminView) {
          await loadHistoryData(force);
        }
      } finally {
        setIsInitialLoading(false);
      }
    },
    [fetchSheetRowsAdaptive, isAdminView, loadHistoryData, setStudents]
  );

  useEffect(() => {
    loadAllRequiredData(false);
  }, [loadAllRequiredData]);

  useEffect(() => {
    if (Array.isArray(students) && students.length > 0 && localStudents.length === 0) {
      setLocalStudents(students);
    }
  }, [students, localStudents.length]);

  useEffect(() => {
    if (
      isAdminView &&
      (activeAdminTab === 'riwayat' || activeAdminTab === 'peringkat') &&
      historyRows.length === 0 &&
      !isRefreshingHistory
    ) {
      loadHistoryData(false);
    }
  }, [isAdminView, activeAdminTab, historyRows.length, isRefreshingHistory, loadHistoryData]);

  const allCleanedStudents = useMemo(() => {
    const base = localStudents.length > 0 ? localStudents : students;
    return (base || [])
      .map((s: any) => (s?._cleanedStudent ? s : cleanStudentClass(s)))
      .filter((s: any) => Boolean(s && s.name));
  }, [localStudents, students]);

  const normalizedStudents = useMemo(() => {
    return allCleanedStudents.filter((s: any) => {
      const st = String(s.status || 'Aktif').trim().toLowerCase();
      if (st === 'keluar' || st === 'lulus' || st === 'nonaktif' || st === 'tidak aktif' || st === 'pindah') {
        return false;
      }
      return true;
    });
  }, [allCleanedStudents]);

  const classOptionsList = useMemo(() => {
    const classSet = new Map<string, number>();

    normalizedStudents.forEach((s: any) => {
      const clsRaw = String(s.class || s.kelas || '').trim();
      const clsNorm = normalizeClassName(clsRaw) || clsRaw;
      if (!clsNorm || clsNorm === '-') return;
      classSet.set(clsNorm, (classSet.get(clsNorm) || 0) + 1);
    });

    (kelasSheetRows || []).forEach((k: any) => {
      const clsRaw = String(k.NamaKelas || k.namaKelas || k.nama || k.Kelas || '').trim();
      const clsNorm = normalizeClassName(clsRaw) || clsRaw;
      if (clsNorm && clsNorm !== '-' && !classSet.has(clsNorm)) {
        classSet.set(clsNorm, 0);
      }
    });

    return Array.from(classSet.entries())
      .sort(([a], [b]) => {
        const [ta, na, sa] = extractClassSortKey(a);
        const [tb, nb, sb] = extractClassSortKey(b);
        if (ta !== tb) return ta - tb;
        if (na !== nb) return na - nb;
        return sa.localeCompare(sb, 'id');
      })
      .map(([cls, count]): DropdownOption => ({
        value: cls,
        label: cls,
        count,
      }));
  }, [normalizedStudents, kelasSheetRows]);

  const filteredStudentsForKelas = useMemo(() => {
    if (!selectedKelas) return [];
    const targetCls = (normalizeClassName(selectedKelas) || selectedKelas).toUpperCase().trim();
    return normalizedStudents
      .filter((s: any) => {
        const sCls = (normalizeClassName(s.class || s.kelas || '') || String(s.class || s.kelas || '')).toUpperCase().trim();
        return sCls === targetCls;
      })
      .sort((a: any, b: any) => String(a.name || '').localeCompare(String(b.name || ''), 'id'));
  }, [normalizedStudents, selectedKelas]);

  const studentDropdownOptions: DropdownOption[] = useMemo(() => {
    return filteredStudentsForKelas.map((s: any) => {
      const nopdkt = String(s.nopdkt || s.nis || s.id || '').trim();
      return {
        value: String(s.id),
        label: s.name,
        badge: nopdkt && nopdkt !== '-' ? nopdkt : undefined,
      };
    });
  }, [filteredStudentsForKelas]);

  const selectedStudent = useMemo(() => {
    if (!selectedStudentId) return null;
    return filteredStudentsForKelas.find((s: any) => String(s.id) === String(selectedStudentId)) || null;
  }, [filteredStudentsForKelas, selectedStudentId]);

  useEffect(() => {
    setPhotoLoadError(false);
  }, [selectedStudentId]);

  const memoizedNormTagihan = useMemo(
    () =>
      deduplicateTagihanList(tagihanRows || []).map((t: any, idx: number) =>
        normalizeTagihanRow(t, idx, normalizedStudents)
      ),
    [tagihanRows, normalizedStudents]
  );

  const memoizedNormPembayaran = useMemo(
    () =>
      deduplicatePembayaranList([...(pembayaranRows || []), ...(invoiceRows || [])]).map(
        (p: any, idx: number) => normalizePembayaranRow(p, idx, normalizedStudents)
      ),
    [pembayaranRows, invoiceRows, normalizedStudents]
  );

  const memoizedNormTabungan = useMemo(
    () =>
      deduplicateTabunganList(tabunganRows || []).map((t: any, idx: number) =>
        normalizeTabunganRow(t, idx, normalizedStudents)
      ),
    [tabunganRows, normalizedStudents]
  );

  const getStudentMetricsSnapshot = useCallback(
    (targetStudent: any) => {
      if (!targetStudent) {
        return {
          totalTagihan: 0,
          totalPembayaranMasuk: 0,
          sisaTagihan: 0,
          totalTabungan: 0,
          sisaTabungan: 0,
          persenKehadiran: 0,
          kehadiranText: '-',
          kehadiranSub: '',
        };
      }

      const studentTokens = new Set<string>();
      [targetStudent.id, targetStudent.nopdkt, targetStudent.nis, targetStudent.nisn].forEach((t) => {
        const tok = normIdToken(t);
        if (tok) studentTokens.add(tok);
      });
      const studentNameNorm = String(targetStudent.name || '').trim().toLowerCase();
      const stCls = (normalizeClassName(targetStudent.class || targetStudent.kelas || '') || String(targetStudent.class || targetStudent.kelas || '')).toUpperCase().trim();

      const matchesStudent = (row: any, rowName?: string): boolean => {
        const candidates = [
          row?.nopdkt,
          row?.NoPDKT,
          row?.noPdkt,
          row?.siswaId,
          row?.SiswaID,
          row?.nis,
          row?.NIS,
          row?.nisn,
          row?.NISN,
          row?.studentId,
        ];
        for (const c of candidates) {
          const tok = normIdToken(c);
          if (tok && studentTokens.has(tok)) return true;
        }
        const cleanName = String(rowName || row?.namaSiswa || row?.NamaSiswa || row?.name || '').trim().toLowerCase();
        if (studentNameNorm && cleanName && cleanName === studentNameNorm) {
          const rowCls = (normalizeClassName(row?.kelas || row?.Kelas || '') || String(row?.kelas || row?.Kelas || '')).toUpperCase().trim();
          if (!rowCls || !stCls || rowCls === stCls) return true;
        }
        return false;
      };

      const studentTagihan = memoizedNormTagihan.filter((t: any) => matchesStudent(t, t.namaSiswa));

      let totalTagihan = 0;
      let totalPaidFromTagihan = 0;
      let sisaTagihan = 0;
      studentTagihan.forEach((t: any) => {
        const nom = Number(t.totalTagihan || t.nominalAsli || t.nominal || 0);
        const paid = Number(t.totalBayar || t.paidAmount || 0);
        const sisa = t.status === 'LUNAS' ? 0 : Math.max(0, Number(t.sisaTagihan ?? Math.max(0, nom - paid)));
        totalTagihan += nom;
        totalPaidFromTagihan += paid;
        sisaTagihan += sisa;
      });

      const studentPembayaran = memoizedNormPembayaran.filter((p: any) => {
        const st = String(p.status || 'LUNAS').toUpperCase();
        if (st.includes('BATAL') || st.includes('VOID') || st.includes('CANCEL')) return false;
        return matchesStudent(p, p.namaSiswa);
      });
      const totalPaidFromLogs = studentPembayaran.reduce(
        (acc: number, p: any) => acc + Number(p.total || p.nominal || 0),
        0
      );

      const totalPembayaranMasuk = Math.max(totalPaidFromTagihan, totalPaidFromLogs);

      const studentTabungan = memoizedNormTabungan.filter((t: any) => matchesStudent(t, t.namaSiswa));
      const tabSummary = summarizeTabunganTotals(studentTabungan);
      const totalTabungan = tabSummary.totalNet;
      const sisaTabungan = totalTabungan - sisaTagihan;

      const fallbackTa = settings.tahunPelajaran || '2026/2027';
      const attFilter: LaporanSiswaFilter = {
        tahunAjaran: 'Semua',
        semester: 'Semua',
        periodeMode: 'semester',
        monthIdx: new Date().getMonth(),
      };
      const range = resolveReportDateRange(attFilter, fallbackTa);
      const att = buildStudentAttendanceSection(
        targetStudent,
        normalizedStudents,
        attFilter,
        range,
        fallbackTa
      );
      const persenKehadiran = att.hasData ? Number(att.percentage) || 0 : 0;
      const kehadiranText = att.hasData
        ? `${att.percentage}% (${att.hadir}H / ${att.izin + att.sakit}I / ${att.alpa}A)`
        : 'Belum ada data';
      const kehadiranSub = att.hasData ? `dari ${att.totalHari} hari efektif` : att.detailLabel;

      return {
        totalTagihan,
        totalPembayaranMasuk,
        sisaTagihan,
        totalTabungan,
        sisaTabungan,
        persenKehadiran,
        kehadiranText,
        kehadiranSub,
      };
    },
    [memoizedNormTagihan, memoizedNormPembayaran, memoizedNormTabungan, normalizedStudents, settings.tahunPelajaran, attendanceVersion]
  );

  const selectedStudentFinance = useMemo(() => {
    return getStudentMetricsSnapshot(selectedStudent);
  }, [selectedStudent, getStudentMetricsSnapshot]);

  const selectedStudentExtras = useMemo(() => {
    if (!selectedStudent) {
      return {
        statusYatim: 'Lengkap',
        hasKjp: false,
        kjpLabel: 'Tidak',
        kelurahan: '',
        kecamatan: '',
        kehadiranText: '-',
        kehadiranSub: '',
        missingDocs: [] as Array<{ key: string; label: string; reason: string }>,
      };
    }

    const statusYatim = getStudentStatusYatim(selectedStudent);

    const rawKjpRaw = String(
      (selectedStudent as any).PenerimaKJP ?? selectedStudent.penerimaKjp ?? ''
    )
      .trim()
      .toLowerCase();
    const noKjp = cleanNoPlaceholder(selectedStudent.nomorKjp || (selectedStudent as any).NomorKJP);
    const explicitNoKjp =
      selectedStudent.penerimaKjp === false ||
      ['tidak', 'no', 'false', '0', '-', 'belum', 'bukan'].includes(rawKjpRaw) ||
      rawKjpRaw.includes('tidak') ||
      rawKjpRaw.includes('belum') ||
      rawKjpRaw.includes('bukan');

    const hasKjp =
      !explicitNoKjp &&
      (selectedStudent.penerimaKjp === true ||
        ['ya', 'true', 'yes', '1'].includes(rawKjpRaw) ||
        rawKjpRaw.includes('kjp') ||
        (!rawKjpRaw && Boolean(noKjp)));
    const kjpLabel = hasKjp ? (noKjp ? `Ya (${noKjp})` : 'Ya') : 'Tidak';

    const kelurahan = getStudentKelurahan(selectedStudent);
    const kecamatan = getStudentKecamatan(selectedStudent);

    const completeness = getStudentCompleteness(selectedStudent);
    const missingDocs = completeness.missingRequiredDocs || [];

    return {
      statusYatim,
      hasKjp,
      kjpLabel,
      kelurahan,
      kecamatan,
      kehadiranText: selectedStudentFinance.kehadiranText,
      kehadiranSub: selectedStudentFinance.kehadiranSub,
      missingDocs,
    };
  }, [selectedStudent, selectedStudentFinance]);

  const filledAspectsCount = useMemo(() => {
    return ASPEK_PENILAIAN_NON_DAPODIK.filter((a) => Boolean(aspectScores[a.columnName])).length;
  }, [aspectScores]);

  const liveScoreSummary = useMemo<OverallScoreSummary>(() => {
    let totalSkorMentah = 0;
    let jumlahAspekTerisi = 0;
    ASPEK_PENILAIAN_NON_DAPODIK.forEach((a) => {
      const sc = extractScoreValue(aspectScores[a.columnName]);
      if (sc > 0) {
        totalSkorMentah += sc;
        jumlahAspekTerisi++;
      }
    });

    return computeOverallEvaluation({
      totalSkorMentah,
      jumlahAspekTerisi,
      aspectScoresMap: aspectScores,
      persenKehadiran: selectedStudentFinance.persenKehadiran,
      totalTagihan: selectedStudentFinance.totalTagihan,
      totalPembayaranMasuk: selectedStudentFinance.totalPembayaranMasuk,
      sisaTagihan: selectedStudentFinance.sisaTagihan,
      totalTabungan: selectedStudentFinance.totalTabungan,
    });
  }, [aspectScores, selectedStudentFinance]);

  const handleSelectAspect = (columnName: string, kode: PredikatNilai) => {
    setAspectScores((prev) => ({
      ...prev,
      [columnName]: kode,
    }));
  };

  const handleQuickFillAll = (kode: PredikatNilai) => {
    const next: Record<string, PredikatNilai> = {};
    ASPEK_PENILAIAN_NON_DAPODIK.forEach((a) => {
      next[a.columnName] = kode;
    });
    setAspectScores(next);
  };

  const handleCopyShareLink = async () => {
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
    await showPenilaianShareModal({
      scriptUrl,
      publicAppUrl: (settings as any).publicAppUrl,
      sharedAppLive: Boolean((settings as any).sharedAppLive),
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!namaPengisi.trim()) {
      await Swal.fire({
        icon: 'warning',
        title: 'Nama Pengisi Wajib Diisi',
        text: 'Mohon masukkan Nama Pengisi / Penilai terlebih dahulu.',
        confirmButtonColor: '#4f46e5',
      });
      return;
    }

    if (!selectedKelas || !selectedStudent) {
      await Swal.fire({
        icon: 'warning',
        title: 'Siswa Belum Dipilih',
        text: 'Silakan pilih Kelas dan Nama Siswa yang akan dinilai.',
        confirmButtonColor: '#4f46e5',
      });
      return;
    }

    const missingAspect = ASPEK_PENILAIAN_NON_DAPODIK.find((a) => !aspectScores[a.columnName]);
    if (missingAspect) {
      const el = document.getElementById(`aspect-card-${missingAspect.key}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      await Swal.fire({
        icon: 'warning',
        title: 'Penilaian Belum Lengkap',
        text: `Masih ada ${ASPEK_PENILAIAN_NON_DAPODIK.length - filledAspectsCount} aspek yang belum dipilih (mulai dari No. ${missingAspect.no}: ${missingAspect.label}).`,
        confirmButtonColor: '#4f46e5',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const nisId =
        String(selectedStudent.nopdkt || selectedStudent.nis || '').trim() ||
        String(selectedStudent.nisn || selectedStudent.id || '-').trim();

      const now = new Date();
      let timestampStr = '';
      try {
        const parts = new Intl.DateTimeFormat('sv-SE', {
          timeZone: 'Asia/Jakarta',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(now);
        timestampStr = `${parts} WIB`;
      } catch {
        timestampStr = now.toISOString();
      }

      const aspekPayload: Record<string, string> = {};
      ASPEK_PENILAIAN_NON_DAPODIK.forEach((a) => {
        aspekPayload[a.columnName] = String(aspectScores[a.columnName]);
      });

      const summary = liveScoreSummary;
      const kelurahanVal = getStudentKelurahan(selectedStudent) || '-';
      const statusVal = String(selectedStudent.status || 'Aktif').trim() || 'Aktif';
      const immediateRank =
        allParsedHistory.filter((item) => item.overall.nilaiKeseluruhan > summary.nilaiKeseluruhan).length + 1;

      const record: SubmissionRecord = {
        Timestamp: timestampStr,
        'Nama Pengisi': namaPengisi.trim(),
        Kelas: selectedKelas,
        'Nama Siswa': selectedStudent.name,
        'NIS/ID Siswa': nisId,
        Kelurahan: kelurahanVal,
        Status: statusVal,
        ...aspekPayload,
        'Skor Mentah Aspek': `${summary.totalSkorMentah}/${summary.maxSkorMentah}`,
        'Karakter & Etika (15%)': summary.nilaiKarakterEtika100,
        'Disiplin & Kemandirian (10%)': summary.nilaiDisiplinKemandirian100,
        'Sosial & Kepemimpinan (5%)': summary.nilaiSosialKepemimpinan100,
        'Kreativitas & Pengembangan (5%)': summary.nilaiKreativitasPengembangan100,
        'Nilai Aspek (100)': summary.nilaiAspek100,
        'Nilai Kehadiran': summary.nilaiKehadiran100,
        'Nilai Tabungan': summary.sisaTabungan,
        'Nilai Keuangan (100)': summary.nilaiKeuangan100,
        'Nilai Keseluruhan': summary.nilaiKeseluruhan,
        'Predikat Akhir': summary.predikatLabel,
        Rangking: immediateRank,
        'Catatan Tambahan': catatanTambahan.trim(),
      };

      let saved = false;
      let savedRecord: SubmissionRecord = record;
      const saveDirectlyToGas = async () => {
        let gasSaved = false;
        if (typeof window !== 'undefined' && (window as any).google?.script?.run) {
          try {
            const rpcWriteRes = await new Promise<any>((resolve, reject) => {
              const timer = setTimeout(() => reject(new Error('GAS RPC write timeout')), 30000);
              (window as any).google.script.run
                .withSuccessHandler((res: any) => {
                  clearTimeout(timer);
                  resolve(res);
                })
                .withFailureHandler((err: any) => {
                  clearTimeout(timer);
                  reject(err);
                })
                .insertTableRecord(PENILAIAN_NON_DAPODIK_SHEET_NAME, record, spreadsheetId);
            });
            if (rpcWriteRes && rpcWriteRes.success !== false && rpcWriteRes.status !== 'error') {
              gasSaved = true;
            }
          } catch {
            // Fallback to fetchFromGAS below
          }
        }
        if (!gasSaved) {
          if (!scriptUrl) {
            throw new Error('URL Google Apps Script belum terkonfigurasi.');
          }
          const gasRes = await fetchFromGAS(scriptUrl, {
            action: 'APPEND_ROW',
            sheetName: PENILAIAN_NON_DAPODIK_SHEET_NAME,
            table: PENILAIAN_NON_DAPODIK_SHEET_NAME,
            spreadsheetId,
            recordData: record,
          });
          if (gasRes?.success === false || gasRes?.status === 'error' || gasRes?.isHtml) {
            throw new Error(gasRes?.message || gasRes?.error || 'Gagal menyimpan ke Google Sheets.');
          }
        }
      };

      if (!isPureGasStandalone()) {
        const resp = await fetch('/api/penilaian-non-dapodik', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: JSON.stringify({
            namaPengisi: namaPengisi.trim(),
            kelas: selectedKelas,
            namaSiswa: selectedStudent.name,
            nisIdSiswa: nisId,
            kelurahan: kelurahanVal,
            status: statusVal,
            rangking: immediateRank,
            aspek: aspekPayload,
            rekapNilai: {
              totalSkorMentah: summary.totalSkorMentah,
              nilaiKarakterEtika100: summary.nilaiKarakterEtika100,
              nilaiDisiplinKemandirian100: summary.nilaiDisiplinKemandirian100,
              nilaiSosialKepemimpinan100: summary.nilaiSosialKepemimpinan100,
              nilaiKreativitasPengembangan100: summary.nilaiKreativitasPengembangan100,
              nilaiAspek100: summary.nilaiAspek100,
              nilaiKehadiran100: summary.nilaiKehadiran100,
              sisaTabungan: summary.sisaTabungan,
              totalTabungan: selectedStudentFinance.totalTabungan,
              nilaiKeuangan100: summary.nilaiKeuangan100,
              nilaiKeseluruhan: summary.nilaiKeseluruhan,
              predikatKode: summary.predikatKode,
              predikatLabel: summary.predikatLabel,
            },
            catatanTambahan: catatanTambahan.trim(),
            spreadsheetId,
            scriptUrl,
          }),
        });
        const parsed = await parseApiResponseSafely(resp);

        if (parsed.isJson) {
          if (!parsed.ok || !parsed.json?.success) {
            throw new Error(parsed.json?.error || parsed.json?.message || 'Gagal menyimpan data penilaian ke server.');
          }
          if (parsed.json?.record) {
            savedRecord = parsed.json.record;
          }
          saved = true;
        } else if ((parsed.status === 404 || parsed.isSpaHtml) && scriptUrl) {
          // Route backend /api/penilaian-non-dapodik belum terpasang (mis. hosting statis), fallback aman langsung ke GAS
          await saveDirectlyToGas();
          saved = true;
        } else if (parsed.isHtml) {
          throw new Error(
            `Server mengembalikan halaman HTML (HTTP ${parsed.status}) bukan JSON. Pastikan koneksi server aktif lalu muat ulang halaman dan cek Riwayat sebelum mengirim ulang.`
          );
        } else {
          throw new Error(
            `Respons server tidak valid (HTTP ${parsed.status}). Silakan coba lagi beberapa saat lagi.`
          );
        }
      } else {
        await saveDirectlyToGas();
        saved = true;
      }

      if (saved) {
        if (isAdminView) {
          setHistoryRows((prev) => {
            const next = [savedRecord, ...prev];
            db.set('PENILAIAN_NON_DAPODIK', next);
            return next;
          });
        }

        setIsSubmitting(false);
        const penilaiSafe = escapeHtml(namaPengisi.trim());
        const siswaSafe = escapeHtml(selectedStudent.name);
        const kelasSafe = escapeHtml(selectedKelas);
        const kelurahanSafe = escapeHtml(getStudentKelurahan(selectedStudent) || '-');

        await Swal.fire({
          icon: 'success',
          title: 'Penilaian Berhasil Tersimpan!',
          html: `<div class="text-sm text-slate-600 leading-relaxed space-y-2.5 text-center">
            <p>
              Penilaian Non-Akademik untuk <strong>${siswaSafe}</strong> (${kelasSafe}) berhasil dicatat ke database sistem.
            </p>
            <p class="font-semibold text-indigo-700 pt-1">
              TERIMA KASIH ${penilaiSafe}, SEMOGA PENILAIAN KAKAK ${penilaiSafe} MENJADI MOTIVASI UNTUK <strong>${siswaSafe}</strong> (${kelasSafe}) DARI KELURAHAN ${kelurahanSafe}.
            </p>
          </div>`,
          confirmButtonColor: '#059669',
        });

        setSelectedStudentId('');
        setAspectScores({});
        setCatatanTambahan('');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err: any) {
      setIsSubmitting(false);
      await Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan Penilaian',
        text: err?.message || 'Terjadi kesalahan saat menyimpan ke Google Spreadsheet.',
        confirmButtonColor: '#e11d48',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const studentLookupMap = useMemo(() => {
    const byId = new Map<string, any>();
    const byNameCls = new Map<string, any>();
    const byName = new Map<string, any>();
    (allCleanedStudents || []).forEach((s: any) => {
      [s.id, s.nopdkt, s.nis, s.nisn].forEach((tok) => {
        const clean = normIdToken(tok);
        if (clean) byId.set(clean, s);
      });
      const nm = String(s.name || '').trim().toLowerCase();
      const cls = (normalizeClassName(s.class || s.kelas || '') || String(s.class || s.kelas || '')).trim().toUpperCase();
      if (nm && cls) byNameCls.set(`${nm}|${cls}`, s);
      if (nm && !byName.has(nm)) byName.set(nm, s);
    });
    return { byId, byNameCls, byName };
  }, [allCleanedStudents]);

  const allParsedHistory = useMemo(() => {
    const metricsPerStudentCache = new Map<string, ReturnType<typeof getStudentMetricsSnapshot>>();
    return (historyRows || [])
      .map((row, idx) => {
        const timestamp = String(row.Timestamp || row.timestamp || row.Tanggal || '-').trim();
        const pengisi = String(row['Nama Pengisi'] || row.namaPengisi || '-').trim();
        const kelasRaw = String(row.Kelas || row.kelas || '-').trim();
        const kelas = normalizeClassName(kelasRaw) || kelasRaw;
        const namaSiswa = String(row['Nama Siswa'] || row.namaSiswa || '-').trim();
        const nisId = String(row['NIS/ID Siswa'] || row.nisIdSiswa || row.NIS || '-').trim();
        const catatan = String(row['Catatan Tambahan'] || row.catatanTambahan || '').trim();

        const tok = normIdToken(nisId);
        const nmLow = namaSiswa.toLowerCase();
        const clsUp = kelas.toUpperCase();
        const matchedStudent =
          (tok && studentLookupMap.byId.get(tok)) ||
          studentLookupMap.byNameCls.get(`${nmLow}|${clsUp}`) ||
          studentLookupMap.byName.get(nmLow) ||
          null;

        const kelurahan =
          cleanAreaLabel(row.Kelurahan ?? row.kelurahan) ||
          getStudentKelurahan(matchedStudent) ||
          '-';
        const kecamatan =
          cleanAreaLabel(row.Kecamatan ?? row.kecamatan) ||
          getStudentKecamatan(matchedStudent) ||
          '-';

        let sum = 0;
        let count = 0;
        const dist: Record<PredikatNilai, number> = { SB: 0, B: 0, C: 0, K: 0 };
        const aspectNumericMap: Record<string, number> = {};

        ASPEK_PENILAIAN_NON_DAPODIK.forEach((a) => {
          const val = row[a.columnName] ?? row[a.key];
          const score = extractScoreValue(val);
          aspectNumericMap[a.columnName] = score;
          if (score > 0) {
            sum += score;
            count++;
            if (score === 4) dist.SB++;
            else if (score === 3) dist.B++;
            else if (score === 2) dist.C++;
            else dist.K++;
          }
        });

        const avg = count > 0 ? sum / count : 0;
        const maxScore = ASPEK_PENILAIAN_NON_DAPODIK.length * 4;
        const predikatAspek = getPredikatFromAverage(avg);

        const statusSiswa = String(
          row.Status ?? row.status ?? matchedStudent?.status ?? 'Aktif'
        ).trim() || 'Aktif';

        const parseSheetNum = (raw: any): number | null => {
          if (raw === undefined || raw === null) return null;
          if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
          const s = String(raw).trim();
          if (!s || s === '-') return null;
          let cleaned = s.replace(/[^\d.,-]/g, '');
          if (!cleaned) return null;
          if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
            cleaned = cleaned.replace(/\./g, '').replace(',', '.');
          } else if (cleaned.includes(',') && !cleaned.includes('.')) {
            cleaned = cleaned.replace(',', '.');
          } else {
            cleaned = cleaned.replace(/,/g, '');
          }
          const n = Number(cleaned);
          return Number.isFinite(n) ? n : null;
        };

        let liveMetrics: ReturnType<typeof getStudentMetricsSnapshot> | null = null;
        if (matchedStudent) {
          const cacheKey = String(matchedStudent.id || matchedStudent.nopdkt || matchedStudent.nisn || `${nmLow}|${clsUp}`);
          if (metricsPerStudentCache.has(cacheKey)) {
            liveMetrics = metricsPerStudentCache.get(cacheKey)!;
          } else {
            liveMetrics = getStudentMetricsSnapshot(matchedStudent);
            metricsPerStudentCache.set(cacheKey, liveMetrics);
          }
        }
        const savedKehadiran = parseSheetNum(row['Nilai Kehadiran'] ?? row['Nilai Kehadiran (100)'] ?? row.nilaiKehadiran);
        const savedKeuangan = parseSheetNum(row['Nilai Keuangan (100)'] ?? row.nilaiKeuangan100);
        const savedTabungan = parseSheetNum(row['Nilai Tabungan'] ?? row['Sisa Tabungan'] ?? row.nilaiTabungan);
        const savedKarakter = parseSheetNum(row['Karakter & Etika (15%)'] ?? row.nilaiKarakterEtika100);
        const savedDisiplin = parseSheetNum(row['Disiplin & Kemandirian (10%)'] ?? row.nilaiDisiplinKemandirian100);
        const savedSosial = parseSheetNum(row['Sosial & Kepemimpinan (5%)'] ?? row.nilaiSosialKepemimpinan100);
        const savedKreativitas = parseSheetNum(row['Kreativitas & Pengembangan (5%)'] ?? row.nilaiKreativitasPengembangan100);
        const savedOverall = parseSheetNum(row['Nilai Keseluruhan'] ?? row.nilaiKeseluruhan);
        const rawPredikatAkhir = String(row['Predikat Akhir'] ?? row.predikatAkhir ?? '').trim();

        const overall = computeOverallEvaluation({
          totalSkorMentah: sum,
          jumlahAspekTerisi: count,
          aspectScoresMap: aspectNumericMap,
          persenKehadiran: savedKehadiran !== null ? savedKehadiran : (liveMetrics?.persenKehadiran ?? 0),
          totalTagihan: liveMetrics?.totalTagihan ?? 0,
          totalPembayaranMasuk: liveMetrics?.totalPembayaranMasuk ?? 0,
          sisaTagihan: savedTabungan !== null ? 0 : (liveMetrics?.sisaTagihan ?? 0),
          totalTabungan: savedTabungan !== null ? savedTabungan : (liveMetrics?.totalTabungan ?? 0),
        });

        if (savedTabungan !== null) {
          overall.sisaTabungan = savedTabungan;
        }
        if (savedKarakter !== null) {
          overall.nilaiKarakterEtika100 = Number(savedKarakter.toFixed(2));
          overall.kontribusiKarakterEtika = Number((overall.nilaiKarakterEtika100 * 0.15).toFixed(2));
        }
        if (savedDisiplin !== null) {
          overall.nilaiDisiplinKemandirian100 = Number(savedDisiplin.toFixed(2));
          overall.kontribusiDisiplinKemandirian = Number((overall.nilaiDisiplinKemandirian100 * 0.10).toFixed(2));
        }
        if (savedSosial !== null) {
          overall.nilaiSosialKepemimpinan100 = Number(savedSosial.toFixed(2));
          overall.kontribusiSosialKepemimpinan = Number((overall.nilaiSosialKepemimpinan100 * 0.05).toFixed(2));
        }
        if (savedKreativitas !== null) {
          overall.nilaiKreativitasPengembangan100 = Number(savedKreativitas.toFixed(2));
          overall.kontribusiKreativitasPengembangan = Number((overall.nilaiKreativitasPengembangan100 * 0.05).toFixed(2));
        }
        if (savedKarakter !== null || savedDisiplin !== null || savedSosial !== null || savedKreativitas !== null) {
          overall.kontribusiAspek = Number(
            (
              overall.kontribusiKarakterEtika +
              overall.kontribusiDisiplinKemandirian +
              overall.kontribusiSosialKepemimpinan +
              overall.kontribusiKreativitasPengembangan
            ).toFixed(2)
          );
          overall.nilaiAspek100 = Number((overall.kontribusiAspek / 0.35).toFixed(2));
        }
        if (savedKeuangan !== null) {
          overall.nilaiKeuangan100 = Number(savedKeuangan.toFixed(2));
          overall.kontribusiKeuangan = Number((overall.nilaiKeuangan100 * 0.15).toFixed(2));
        }
        if (
          savedKeuangan !== null ||
          savedKarakter !== null ||
          savedDisiplin !== null ||
          savedSosial !== null ||
          savedKreativitas !== null
        ) {
          overall.nilaiKeseluruhan = Number(
            (overall.kontribusiKehadiran + overall.kontribusiKeuangan + overall.kontribusiAspek).toFixed(2)
          );
          const p = getPredikatFromNilai100(overall.nilaiKeseluruhan);
          overall.predikatKode = p.kode;
          overall.predikatLabel = p.label;
        }
        if (savedOverall !== null) {
          overall.nilaiKeseluruhan = Number(savedOverall.toFixed(2));
          const p = getPredikatFromNilai100(overall.nilaiKeseluruhan);
          overall.predikatKode = p.kode;
          overall.predikatLabel = rawPredikatAkhir || p.label;
        } else if (rawPredikatAkhir) {
          overall.predikatLabel = rawPredikatAkhir;
        }

        const rawSavedRank = parseSheetNum(
          row.Rangking ?? row.rangking ?? row.Ranking ?? row.ranking ?? row.Peringkat ?? row.peringkat
        );

        return {
          id: `${idx}-${nisId}-${timestamp}`,
          timestamp,
          pengisi,
          kelas,
          namaSiswa,
          nisId,
          kelurahan,
          kecamatan,
          statusSiswa,
          hasSavedOverall: savedOverall !== null,
          savedRank: savedOverall !== null && rawSavedRank !== null && rawSavedRank > 0 ? Math.round(rawSavedRank) : 0,
          catatan,
          sum,
          maxScore,
          count,
          avg,
          dist,
          aspectNumericMap,
          predikatAspek,
          overall,
          rawRow: row,
        };
      })
      .filter((r) => r.namaSiswa !== '-' || r.pengisi !== '-')
      .map((item, _i, arr) => {
        const allRowsHaveSavedScore = arr.every((x) => x.hasSavedOverall && x.savedRank > 0);
        const sortedDesc = [...arr].sort((a, b) => {
          if (b.overall.nilaiKeseluruhan !== a.overall.nilaiKeseluruhan) {
            return b.overall.nilaiKeseluruhan - a.overall.nilaiKeseluruhan;
          }
          return b.overall.nilaiAspek100 - a.overall.nilaiAspek100;
        });
        const computedRank = sortedDesc.findIndex((x) => x.id === item.id) + 1;
        const resolvedRank = allRowsHaveSavedScore ? item.savedRank : computedRank;
        return {
          ...item,
          rangking: resolvedRank,
          peringkat: resolvedRank,
        };
      });
  }, [historyRows, studentLookupMap, getStudentMetricsSnapshot]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return allParsedHistory.filter((item) => {
      if (historyKelasFilter !== 'ALL' && item.kelas.toUpperCase() !== historyKelasFilter.toUpperCase()) {
        return false;
      }
      if (!q) return true;
      return (
        item.namaSiswa.toLowerCase().includes(q) ||
        item.nisId.toLowerCase().includes(q) ||
        item.pengisi.toLowerCase().includes(q) ||
        item.kelas.toLowerCase().includes(q) ||
        item.kelurahan.toLowerCase().includes(q)
      );
    });
  }, [allParsedHistory, historySearch, historyKelasFilter]);

  const getCategoryScoreForItem = useCallback((item: any, catKey: string): number => {
    switch (catKey) {
      case 'KEHADIRAN':
        return item.overall.nilaiKehadiran100;
      case 'KEUANGAN':
        return item.overall.nilaiKeuangan100;
      case 'KARAKTER':
        return item.overall.nilaiKarakterEtika100;
      case 'DISIPLIN':
        return item.overall.nilaiDisiplinKemandirian100;
      case 'SOSIAL':
        return item.overall.nilaiSosialKepemimpinan100;
      case 'KREATIVITAS':
        return item.overall.nilaiKreativitasPengembangan100;
      default:
        return item.overall.nilaiKeseluruhan;
    }
  }, []);

  const rankedHistory = useMemo(() => {
    const base = allParsedHistory.filter((item) => {
      if (rankingKelasFilter !== 'ALL' && item.kelas.toUpperCase() !== rankingKelasFilter.toUpperCase()) {
        return false;
      }
      return true;
    });

    return [...base].sort((a, b) => {
      if (rankingAspekFilter !== 'ALL') {
        const scA = getCategoryScoreForItem(a, rankingAspekFilter);
        const scB = getCategoryScoreForItem(b, rankingAspekFilter);
        if (scB !== scA) return scB - scA;
      }
      return b.overall.nilaiKeseluruhan - a.overall.nilaiKeseluruhan;
    });
  }, [allParsedHistory, rankingKelasFilter, rankingAspekFilter, getCategoryScoreForItem]);

  const studentPhotoUrl = useMemo(() => {
    if (!selectedStudent) return '';
    return normalizePhotoUrl(
      selectedStudent.photo ||
        selectedStudent.foto ||
        (selectedStudent as any).Foto ||
        (selectedStudent as any).Photo ||
        ''
    );
  }, [selectedStudent]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 pb-16">
      {/* Header Banner */}
      <div className="bg-white border-b border-slate-200 sticky top-0 z-20 shadow-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors"
                title="Kembali"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 leading-tight">
                Penilaian Non-Akademik &amp; Evaluasi Terpadu
              </h1>
              <p className="text-xs text-slate-500">
                Kehadiran 50% &bull; Keuangan 15% &bull; Karakter &amp; Etika 15% &bull; Disiplin 10% &bull; Sosial 5% &bull; Kreativitas 5%
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAdminView && (
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
                {copiedLink ? 'Tautan Disalin' : 'Salin Link'}
              </button>
            )}
            <button
              type="button"
              onClick={() => loadAllRequiredData(true)}
              disabled={isInitialLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-indigo-50 hover:bg-indigo-100 text-indigo-700 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isInitialLoading ? 'animate-spin' : ''}`} />
              Sinkron Data
            </button>
            {!embedded && onOpenLogin && (
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                Admin
              </button>
            )}
          </div>
        </div>

        {isAdminView && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 flex gap-2 border-t border-slate-100 pt-2 pb-2 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveAdminTab('form')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeAdminTab === 'form'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Form Penilaian
            </button>
            <button
              type="button"
              onClick={() => setActiveAdminTab('riwayat')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeAdminTab === 'riwayat'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Riwayat Penilaian
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-white/20">
                {allParsedHistory.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveAdminTab('peringkat')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeAdminTab === 'peringkat'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              Peringkat &amp; Evaluasi
            </button>
          </div>
        )}
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {(!isAdminView || activeAdminTab === 'form') && (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Rubrik Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 mt-0.5">
                  <Info className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Standar &amp; Rubrik Penilaian Non-Akademik (30 Aspek)
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Penilaian 30 aspek ini dikelompokkan menjadi <strong>Karakter &amp; Etika (15%)</strong>, <strong>Disiplin &amp; Kemandirian (10%)</strong>, <strong>Sosial &amp; Kepemimpinan (5%)</strong>, dan <strong>Kreativitas &amp; Pengembangan (5%)</strong>, serta terintegrasi dengan <strong>Kehadiran (50%)</strong> dan <strong>Keuangan (15%)</strong>.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {RUBRIK_PENILAIAN_NON_DAPODIK.map((r) => (
                  <div
                    key={r.kode}
                    className={`rounded-xl border p-3 ${getPredikatBadgeStyle(r.kode)}`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-xs">
                        {r.kode} — {r.label}
                      </span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/80">
                        Skor {r.skor}
                      </span>
                    </div>
                    <p className="text-[11px] leading-snug opacity-90">{r.deskripsi}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Identitas Pengisi & Pilihan Siswa */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <User className="w-4 h-4 text-indigo-600" />
                Identitas Penilai &amp; Peserta Didik
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Nama Pengisi / Penilai <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={namaPengisi}
                    onChange={(e) => setNamaPengisi(e.target.value)}
                    placeholder="Contoh: Kak Budi / Wali Kelas"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Pilih Kelas <span className="text-rose-500">*</span>
                  </label>
                  <CustomDropdown
                    options={classOptionsList}
                    value={selectedKelas}
                    onChange={(val) => {
                      setSelectedKelas(val);
                      setSelectedStudentId('');
                    }}
                    placeholder={isInitialLoading ? 'Memuat kelas...' : '-- Pilih Kelas --'}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Pilih Nama Siswa <span className="text-rose-500">*</span>
                  </label>
                  <CustomDropdown
                    options={studentDropdownOptions}
                    value={selectedStudentId}
                    onChange={(val) => setSelectedStudentId(val)}
                    placeholder={
                      !selectedKelas
                        ? 'Pilih kelas terlebih dahulu'
                        : filteredStudentsForKelas.length === 0
                        ? 'Tidak ada siswa di kelas ini'
                        : '-- Pilih Nama Siswa --'
                    }
                    disabled={!selectedKelas}
                  />
                </div>
              </div>

              {selectedStudent && (
                <div className="mt-4 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/60 via-white to-slate-50 p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      {studentPhotoUrl && !photoLoadError ? (
                        <img
                          src={studentPhotoUrl}
                          alt={selectedStudent.name}
                          onError={() => setPhotoLoadError(true)}
                          className="w-14 h-14 rounded-2xl object-cover border border-slate-200 bg-white shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-2xl bg-indigo-600 text-white font-bold text-lg flex items-center justify-center shrink-0">
                          {String(selectedStudent.name || 'S').charAt(0).toUpperCase()}
                        </div>
                      )}

                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-base font-bold text-slate-900">
                            {String(selectedStudent.name || '').toUpperCase()}
                          </h4>
                          <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-indigo-600 text-white">
                            Kelas {selectedKelas}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-slate-200/70 text-slate-700">
                            {selectedStudent.gender === 'P' || String(selectedStudent.gender).toLowerCase().startsWith('p')
                              ? 'Perempuan'
                              : 'Laki-laki'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mt-1.5">
                          <span className="inline-flex items-center gap-1">
                            <Hash className="w-3.5 h-3.5 text-slate-400" />
                            NIS/PDKT: <strong>{selectedStudent.nopdkt || selectedStudent.nis || '-'}</strong>
                          </span>
                          <span>
                            NISN: <strong>{selectedStudent.nisn || '-'}</strong>
                          </span>
                          {(selectedStudentExtras.kelurahan || selectedStudentExtras.kecamatan) && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5 text-slate-400" />
                              Kelurahan: <strong>{selectedStudentExtras.kelurahan || '-'}</strong> &bull; Kecamatan:{' '}
                              <strong>{selectedStudentExtras.kecamatan || '-'}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                          selectedStudentExtras.statusYatim !== 'Lengkap'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        Status: {selectedStudentExtras.statusYatim}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                          selectedStudentExtras.hasKjp
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        Penerima KJP: {selectedStudentExtras.kjpLabel}
                      </span>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                          selectedStudentExtras.missingDocs.length === 0
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        Berkas: {selectedStudentExtras.missingDocs.length === 0 ? 'Lengkap' : 'Kurang Lengkap'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2 border-t border-slate-200/70">
                    <div className="bg-white rounded-xl p-2.5 border border-slate-200/80">
                      <div className="text-[11px] text-slate-500">Kehadiran (50%)</div>
                      <div className="text-xs font-bold text-slate-900 mt-0.5">
                        {selectedStudentExtras.kehadiranText}
                      </div>
                    </div>
                    <div className="bg-white rounded-xl p-2.5 border border-slate-200/80">
                      <div className="text-[11px] text-slate-500">Tagihan</div>
                      <div className="text-xs font-bold text-slate-900 mt-0.5">
                        {fmtRupiah(selectedStudentFinance.totalTagihan)}
                      </div>
                    </div>
                    <div className="bg-white rounded-xl p-2.5 border border-slate-200/80">
                      <div className="text-[11px] text-slate-500">Terbayar</div>
                      <div className="text-xs font-bold text-emerald-700 mt-0.5">
                        {fmtRupiah(selectedStudentFinance.totalPembayaranMasuk)}
                      </div>
                    </div>
                    <div className="bg-white rounded-xl p-2.5 border border-slate-200/80">
                      <div className="text-[11px] text-slate-500">Sisa Bayar</div>
                      <div className="text-xs font-bold text-amber-700 mt-0.5">
                        {fmtRupiah(selectedStudentFinance.sisaTagihan)}
                      </div>
                    </div>
                    <div className="bg-white rounded-xl p-2.5 border border-slate-200/80">
                      <div className="text-[11px] text-slate-500">Tabungan</div>
                      <div className="text-xs font-bold text-indigo-700 mt-0.5">
                        {fmtRupiah(selectedStudentFinance.totalTabungan)}
                      </div>
                    </div>
                    <div className="bg-white rounded-xl p-2.5 border border-slate-200/80">
                      <div className="text-[11px] text-slate-500">Sisa Tabungan</div>
                      <div
                        className={`text-xs font-bold mt-0.5 ${
                          selectedStudentFinance.sisaTabungan < 0 ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {fmtRupiah(selectedStudentFinance.sisaTabungan)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Rekapitulasi Live Nilai Keseluruhan sengaja disembunyikan pada form penilai */}

            {/* Daftar 30 Aspek Penilaian — Hanya muncul setelah Nama Siswa dipilih */}
            {!selectedStudent ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2 shadow-xs">
                <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                  <User className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  Pilih Kelas dan Nama Peserta Didik Terlebih Dahulu
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  Instrumen <strong>30 Aspek Penilaian Non-Akademik</strong> akan otomatis muncul setelah <strong>Pilih Nama Siswa (*)</strong> dipilih agar identitas siswa dan kelas tampil langsung pada setiap butir penilaian.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Instrumen Penilaian 30 Aspek Non-Akademik &mdash;{' '}
                      <span className="text-indigo-700">
                        {String(selectedStudent.name || '').toUpperCase()} Kelas {selectedKelas}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Terisi: <strong>{filledAspectsCount}</strong> dari{' '}
                      <strong>{ASPEK_PENILAIAN_NON_DAPODIK.length}</strong> aspek
                    </p>
                  </div>

                  {/* Quick Fill Helper */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 mr-1">Isi Cepat Semua:</span>
                    {(['SB', 'B', 'C', 'K'] as PredikatNilai[]).map((kode) => (
                      <button
                        key={kode}
                        type="button"
                        onClick={() => handleQuickFillAll(kode)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-opacity hover:opacity-80 ${getPredikatBadgeStyle(
                          kode
                        )}`}
                      >
                        {kode} ({extractScoreValue(kode)})
                      </button>
                    ))}
                  </div>
                </div>

                {/* Indikator Progres per Kategori (4 Kelompok Bobot 35%) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {KATEGORI_NON_DAPODIK.map((kat) => {
                    const itemsInCat = ASPEK_PENILAIAN_NON_DAPODIK.filter((a) => a.kategori === kat);
                    const totalInCat = itemsInCat.length;
                    let filledInCat = 0;

                    itemsInCat.forEach((a) => {
                      const sc = extractScoreValue(aspectScores[a.columnName]);
                      if (sc > 0) {
                        filledInCat += 1;
                      }
                    });

                    const bobotPct = Math.round((KATEGORI_BOBOT_NON_DAPODIK[kat] || 0) * 100);
                    const progressPct = totalInCat > 0 ? Math.round((filledInCat / totalInCat) * 100) : 0;

                    return (
                      <div
                        key={kat}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800">{kat}</span>
                          <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md shrink-0">
                            Bobot {bobotPct}%
                          </span>
                        </div>

                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                          <span>
                            Progres: <strong>{filledInCat}</strong>/{totalInCat} aspek
                          </span>
                          <span className="font-semibold text-slate-700">{progressPct}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {ASPEK_PENILAIAN_NON_DAPODIK.map((aspek) => {
                    const selectedVal = aspectScores[aspek.columnName] || '';
                    const namaSiswaUpper = String(selectedStudent.name || '').trim().toUpperCase();
                    const kelasLabel = String(selectedKelas || '').trim();

                    return (
                      <div
                        key={aspek.key}
                        id={`aspect-card-${aspek.key}`}
                        className={`rounded-xl border p-3.5 transition-colors ${
                          selectedVal
                            ? 'border-indigo-200 bg-indigo-50/20'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-2.5">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              <span className="inline-block text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md">
                                {aspek.no}. {aspek.label}
                              </span>
                              <span className="inline-block text-[11px] font-bold text-slate-800 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-md">
                                {namaSiswaUpper} Kelas {kelasLabel}
                              </span>
                            </div>
                            {aspek.kategori && (
                              <p className="text-[11px] text-slate-500">
                                Kategori: {aspek.kategori}
                              </p>
                            )}
                          </div>
                          {selectedVal && (
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${getPredikatBadgeStyle(
                                selectedVal
                              )}`}
                            >
                              {formatNilaiPredikatLabel(selectedVal)}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          {RUBRIK_PENILAIAN_NON_DAPODIK.map((rubrik) => {
                            const isSelected = selectedVal === rubrik.kode;
                            return (
                              <button
                                key={rubrik.kode}
                                type="button"
                                onClick={() => handleSelectAspect(aspek.columnName, rubrik.kode)}
                                className={`py-2 px-2 rounded-lg text-xs font-bold border transition-all ${
                                  isSelected
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {rubrik.kode} ({rubrik.skor})
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Catatan Tambahan */}
                <div className="pt-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Catatan Tambahan / Rekomendasi Pembinaan (Opsional)
                  </label>
                  <textarea
                    rows={3}
                    value={catatanTambahan}
                    onChange={(e) => setCatatanTambahan(e.target.value)}
                    placeholder={`Tuliskan catatan perkembangan untuk ${String(selectedStudent.name || '').toUpperCase()} Kelas ${selectedKelas}...`}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>

                {/* Submit Button */}
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100">
                  <div className="text-xs text-slate-500">
                    Progres pengisian{' '}
                    <strong className="text-slate-800">
                      {String(selectedStudent.name || '').toUpperCase()} Kelas {selectedKelas}
                    </strong>
                    :{' '}
                    <strong className="text-indigo-700">
                      {filledAspectsCount} / {ASPEK_PENILAIAN_NON_DAPODIK.length} aspek
                    </strong>
                  </div>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-sm transition-colors disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    {isSubmitting ? 'Menyimpan Penilaian...' : 'Simpan Penilaian'}
                  </button>
                </div>
              </div>
            )}
          </form>
        )}

        {/* TAB 2: RIWAYAT PENILAIAN (ADMIN ONLY) */}
        {isAdminView && activeAdminTab === 'riwayat' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Riwayat Penilaian &amp; Nilai Keseluruhan (6 Komponen)
                </h3>
                <p className="text-xs text-slate-500">
                  Kehadiran 50% &bull; Keuangan 15% &bull; Karakter &amp; Etika 15% &bull; Disiplin &amp; Kemandirian 10% &bull; Sosial &amp; Kepemimpinan 5% &bull; Kreativitas &amp; Pengembangan 5%.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Cari siswa / penilai..."
                    className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <select
                  value={historyKelasFilter}
                  onChange={(e) => setHistoryKelasFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white"
                >
                  <option value="ALL">Semua Kelas</option>
                  {classOptionsList.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => loadHistoryData(true)}
                  disabled={isRefreshingHistory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingHistory ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 whitespace-nowrap">
                    <th className="py-2.5 px-3 font-semibold text-center">Rangking</th>
                    <th className="py-2.5 px-3 font-semibold">Peserta Didik</th>
                    <th className="py-2.5 px-3 font-semibold">Kelas</th>
                    <th className="py-2.5 px-3 font-semibold">Kelurahan</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Status</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Nilai Kehadiran (50%)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Nilai Tabungan</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Keuangan (15%)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Karakter &amp; Etika (15%)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Disiplin &amp; Kemandirian (10%)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Sosial &amp; Kepemimpinan (5%)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Kreativitas &amp; Pengembangan (5%)</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Nilai Keseluruhan</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Predikat</th>
                    <th className="py-2.5 px-3 font-semibold text-center">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistory.length === 0 ? (
                    <tr>
                      <td colSpan={15} className="py-8 text-center text-slate-400">
                        Belum ada data penilaian yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    filteredHistory.map((item) => {
                      const statusLow = item.statusSiswa.toLowerCase();
                      const statusCls =
                        statusLow.includes('non') || statusLow.includes('keluar') || statusLow.includes('pindah')
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200';
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-3 text-center">
                            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 font-extrabold text-[11px]">
                              #{item.rangking}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-bold text-slate-900">{item.namaSiswa}</div>
                            <div className="text-[11px] text-slate-500">
                              Penilai: {item.pengisi} &bull; {item.timestamp}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-700 whitespace-nowrap">
                            {item.kelas}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                            {item.kelurahan}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold border ${statusCls}`}>
                              {item.statusSiswa}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="font-semibold text-slate-800">
                              {item.overall.nilaiKehadiran100.toFixed(2)}%
                            </div>
                            <div className="text-[10px] text-slate-400">
                              +{item.overall.kontribusiKehadiran.toFixed(2)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                item.overall.sisaTabungan < 0 ? 'text-rose-600' : 'text-emerald-700'
                              }`}
                            >
                              {fmtRupiah(item.overall.sisaTabungan)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="font-semibold text-slate-800">
                              {item.overall.nilaiKeuangan100.toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              +{item.overall.kontribusiKeuangan.toFixed(2)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="font-semibold text-slate-800">
                              {item.overall.nilaiKarakterEtika100.toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              +{item.overall.kontribusiKarakterEtika.toFixed(2)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="font-semibold text-slate-800">
                              {item.overall.nilaiDisiplinKemandirian100.toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              +{item.overall.kontribusiDisiplinKemandirian.toFixed(2)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="font-semibold text-slate-800">
                              {item.overall.nilaiSosialKepemimpinan100.toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              +{item.overall.kontribusiSosialKepemimpinan.toFixed(2)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="font-semibold text-slate-800">
                              {item.overall.nilaiKreativitasPengembangan100.toFixed(2)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              +{item.overall.kontribusiKreativitasPengembangan.toFixed(2)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-extrabold text-indigo-700 text-sm whitespace-nowrap">
                            {item.overall.nilaiKeseluruhan.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold border ${getPredikatBadgeStyle(
                                item.overall.predikatKode
                              )}`}
                            >
                              {item.overall.predikatKode}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => setDetailModalRecord(item)}
                              className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100"
                              title="Lihat Rincian 30 Aspek"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: PERINGKAT & EVALUASI (ADMIN ONLY) */}
        {isAdminView && activeAdminTab === 'peringkat' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-500" />
                  Peringkat Nilai Keseluruhan Peserta Didik
                </h3>
                <p className="text-xs text-slate-500">
                  Kehadiran 50% &bull; Keuangan 15% &bull; Karakter &amp; Etika 15% &bull; Disiplin &amp; Kemandirian 10% &bull; Sosial &amp; Kepemimpinan 5% &bull; Kreativitas &amp; Pengembangan 5%.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={rankingKelasFilter}
                  onChange={(e) => setRankingKelasFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white"
                >
                  <option value="ALL">Semua Kelas</option>
                  {classOptionsList.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  value={rankingAspekFilter}
                  onChange={(e) => setRankingAspekFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs rounded-xl border border-slate-300 bg-white max-w-[260px]"
                >
                  <option value="ALL">Urutkan: Nilai Keseluruhan (100)</option>
                  <option value="KEHADIRAN">1. Kehadiran (50%)</option>
                  <option value="KEUANGAN">2. Keuangan (15%)</option>
                  <option value="KARAKTER">3. Karakter &amp; Etika (15%)</option>
                  <option value="DISIPLIN">4. Disiplin &amp; Kemandirian (10%)</option>
                  <option value="SOSIAL">5. Sosial &amp; Kepemimpinan (5%)</option>
                  <option value="KREATIVITAS">6. Kreativitas &amp; Pengembangan (5%)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              {rankedHistory.map((item, idx) => {
                const selectedCatLabelMap: Record<string, string> = {
                  KEHADIRAN: 'Kehadiran (50%)',
                  KEUANGAN: 'Keuangan (15%)',
                  KARAKTER: 'Karakter & Etika (15%)',
                  DISIPLIN: 'Disiplin & Kemandirian (10%)',
                  SOSIAL: 'Sosial & Kepemimpinan (5%)',
                  KREATIVITAS: 'Kreativitas & Pengembangan (5%)',
                };
                const selectedCatScore =
                  rankingAspekFilter !== 'ALL' ? getCategoryScoreForItem(item, rankingAspekFilter) : null;
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-indigo-200 bg-slate-50/50"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-8 h-8 rounded-xl font-extrabold text-xs flex items-center justify-center shrink-0 ${
                          idx === 0
                            ? 'bg-amber-400 text-amber-950'
                            : idx === 1
                            ? 'bg-slate-300 text-slate-800'
                            : idx === 2
                            ? 'bg-amber-700/20 text-amber-900'
                            : 'bg-white border border-slate-200 text-slate-600'
                        }`}
                      >
                        #{idx + 1}
                      </div>
                      <div>
                        <div className="font-bold text-sm text-slate-900">
                          {item.namaSiswa}{' '}
                          <span className="text-xs font-semibold text-indigo-600">({item.kelas})</span>
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                            {item.statusSiswa}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Kel. {item.kelurahan} &bull; Kehadiran 50%: {item.overall.nilaiKehadiran100}% &bull; Keuangan 15%: {item.overall.nilaiKeuangan100} ({fmtRupiah(item.overall.sisaTabungan)}) &bull; Karakter &amp; Etika 15%: {item.overall.nilaiKarakterEtika100} &bull; Disiplin &amp; Kemandirian 10%: {item.overall.nilaiDisiplinKemandirian100} &bull; Sosial &amp; Kepemimpinan 5%: {item.overall.nilaiSosialKepemimpinan100} &bull; Kreativitas &amp; Pengembangan 5%: {item.overall.nilaiKreativitasPengembangan100}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {selectedCatScore !== null && (
                        <div className="text-right pr-3 border-r border-slate-200">
                          <div className="text-[10px] text-slate-500">{selectedCatLabelMap[rankingAspekFilter]}</div>
                          <div className="text-sm font-extrabold text-emerald-700">
                            {selectedCatScore.toFixed(2)}
                          </div>
                        </div>
                      )}
                      <div className="text-right">
                        <div className="text-[10px] text-slate-500">Nilai Keseluruhan</div>
                        <div className="text-base font-extrabold text-indigo-700">
                          {item.overall.nilaiKeseluruhan.toFixed(2)}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${getPredikatBadgeStyle(
                          item.overall.predikatKode
                        )}`}
                      >
                        {item.overall.predikatLabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Modal Detail 30 Aspek (Admin Only) */}
      {detailModalRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-xl border border-slate-200">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {detailModalRecord.namaSiswa} ({detailModalRecord.kelas}) &bull; Rangking #{detailModalRecord.rangking}
                </h4>
                <p className="text-xs text-slate-500">
                  Status: <strong>{detailModalRecord.statusSiswa}</strong> &bull; Kel. <strong>{detailModalRecord.kelurahan}</strong> &bull; Nilai Keseluruhan: <strong>{detailModalRecord.overall.nilaiKeseluruhan.toFixed(2)}</strong> ({detailModalRecord.overall.predikatLabel})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailModalRecord(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-500 block">1. Kehadiran (50%)</span>
                  <strong>{detailModalRecord.overall.nilaiKehadiran100.toFixed(2)} (+{detailModalRecord.overall.kontribusiKehadiran.toFixed(2)})</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">2. Keuangan (15%)</span>
                  <strong>{detailModalRecord.overall.nilaiKeuangan100.toFixed(2)} (+{detailModalRecord.overall.kontribusiKeuangan.toFixed(2)})</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">3. Karakter &amp; Etika (15%)</span>
                  <strong>{detailModalRecord.overall.nilaiKarakterEtika100.toFixed(2)} (+{detailModalRecord.overall.kontribusiKarakterEtika.toFixed(2)})</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">4. Disiplin &amp; Kemandirian (10%)</span>
                  <strong>{detailModalRecord.overall.nilaiDisiplinKemandirian100.toFixed(2)} (+{detailModalRecord.overall.kontribusiDisiplinKemandirian.toFixed(2)})</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">5. Sosial &amp; Kepemimpinan (5%)</span>
                  <strong>{detailModalRecord.overall.nilaiSosialKepemimpinan100.toFixed(2)} (+{detailModalRecord.overall.kontribusiSosialKepemimpinan.toFixed(2)})</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">6. Kreativitas &amp; Pengembangan (5%)</span>
                  <strong>{detailModalRecord.overall.nilaiKreativitasPengembangan100.toFixed(2)} (+{detailModalRecord.overall.kontribusiKreativitasPengembangan.toFixed(2)})</strong>
                </div>
              </div>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {ASPEK_PENILAIAN_NON_DAPODIK.map((a) => {
                  const rawVal = detailModalRecord.rawRow[a.columnName] ?? detailModalRecord.rawRow[a.key] ?? '-';
                  return (
                    <div key={a.key} className="flex items-center justify-between px-3 py-2 bg-white">
                      <span className="text-slate-700">
                        <strong className="text-slate-400 mr-1.5">{a.no}.</strong>
                        {a.label}
                      </span>
                      <span className="font-bold text-indigo-700 shrink-0 ml-2">{String(rawVal)}</span>
                    </div>
                  );
                })}
              </div>

              {detailModalRecord.catatan && (
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3">
                  <strong className="block text-amber-900 mb-1">Catatan Tambahan:</strong>
                  <p className="text-amber-800">{detailModalRecord.catatan}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}