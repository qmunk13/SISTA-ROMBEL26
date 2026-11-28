import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Search, Plus, CheckSquare, Square, Filter, X, CreditCard, 
  Wallet, CheckCircle, CheckCircle2, Clock, AlertCircle, Trash2, Edit3, ArrowRight, Printer,
  FileSpreadsheet, User, Calendar, Receipt, Upload, ClipboardCheck,
  ChevronLeft, ChevronRight, GraduationCap, FileUp, RefreshCw, Sparkles, RotateCcw,
  DollarSign, Check, TrendingUp, TrendingDown, Download, BookOpen
} from 'lucide-react';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { 
  KeuanganTagihan, KeuanganBiaya, KeuanganKelas, 
  KeuanganInvoice, KeuanganTabungan, MASTER_BIAYA_ROMBEL_37,
  seedDefaultKeuanganTransactions, isKeuanganCleared
} from '../../data/keuanganSeed';
import { 
  normalizeTagihanRow, 
  deduplicateTagihanList,
  normalizePembayaranRow,
  deduplicatePembayaranList,
  cleanKeterangan, 
  generateStructuredTagihanId,
  formatTagihanForSheet,
  formatBiayaForSheet
} from '../../lib/keuanganNormalizers';
import {
  buildMissingRaporTagihanBatch,
  ensureRaporPerJenjangInBiayaList,
  hasStudentAlreadyBilledBiaya,
  isBiayaMatchingFilterClass,
  isBukuRaporBiaya,
  isOncePerJenjangBiaya,
  isStudentEligibleForBiaya
} from '../../lib/raporBiayaRules';
import {
  computeStudentTabunganBalance,
  classifyTabunganRow,
  buildStudentIdentityTokens,
  buildStudentTabunganBalanceIndex,
  sortTagihanWithSavingsPriority
} from '../../lib/tabunganPaymentEngine';
import {
  parseJsonResponseSafe,
  shouldFallbackToClientGateway,
  fetchSheetDataWithGvizFallback,
  executeClientTabunganBillPayment
} from '../../lib/browserSheetGateway';
import { exportToExcel } from '../../lib/excel';
import { getAllClasses, formatClassLabel, matchClass, matchStatusActive, getGoogleDriveDirectImageUrl } from '../../lib/utils';
import { 
  getAcademicPeriodInfo, 
  matchAcademicFilter, 
  extractAvailableAcademicYears 
} from '../../lib/academicYear';
import { pullAllSheetsFromGas, pullSpecificSheetFromGas, getStoredGasUrl, isValidGasUrl } from '../../utils/gasSync';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';
import { fetchFromGAS } from '../../lib/api';
import { autoSyncEngine } from '../../data/autoSyncEngine';
import { DEFAULT_APP_CONFIG, normalizeProductionGasUrl } from '../../data/config';
import GeneratePembayaranModal from './GeneratePembayaranModal';

export function isStudentKjp(s: any): boolean {
  if (!s) return false;
  return (
    s.penerimaKjp === true ||
    s.PenerimaKJP === true ||
    String(s.penerimaKjp || s.PenerimaKJP || '').toLowerCase().trim() === 'ya' ||
    (s as any).isKjp === true ||
    String(s.penerimaKjp || s.PenerimaKJP || '').toLowerCase().includes('kjp') ||
    String(s.KJP || s.kjp || s.StatusKJP || '').toLowerCase().includes('ya') ||
    String(s.KJP || s.kjp || '').toLowerCase().includes('kjp') ||
    String(s.CatatanPenting || s.catatanPenting || s.keterangan || '').toLowerCase().includes('kjp') ||
    String(s.PenerimaKPS || s.penerimaKps || '').toLowerCase().includes('kjp') ||
    Boolean(String(s.nomorKjp || s.NomorKJP || '').replace(/[-'\s]/g, '').trim())
  );
}

export function isStudentPip(s: any): boolean {
  if (!s) return false;
  return (
    s.penerimaPip === true ||
    s.PenerimaPIP === true ||
    String(s.penerimaPip || s.PenerimaPIP || '').toLowerCase().trim() === 'ya' ||
    (s as any).isPip === true ||
    (s as any).kip === true ||
    String(s.penerimaPip || s.PenerimaPIP || '').toLowerCase().includes('pip') ||
    String(s.PIP || s.pip || s.StatusPIP || s.KIP || s.kip || '').toLowerCase().includes('ya') ||
    String(s.PIP || s.pip || '').toLowerCase().includes('pip') ||
    String(s.PenerimaKPS || s.penerimaKps || '').toLowerCase().includes('pip') ||
    String(s.CatatanPenting || s.catatanPenting || s.keterangan || '').toLowerCase().includes('pip') ||
    Boolean(String(s.nomorPip || s.NomorPIP || '').replace(/[-'\s]/g, '').trim())
  );
}

export function getAcademicMonths(ta: string) {
  const startYear = parseInt(String(ta || '').split('/')[0], 10) || new Date().getFullYear();
  const nextYear = startYear + 1;
  return [
    { code: `${startYear}-07`, name: 'Juli', semester: 'Ganjil', year: startYear },
    { code: `${startYear}-08`, name: 'Agustus', semester: 'Ganjil', year: startYear },
    { code: `${startYear}-09`, name: 'September', semester: 'Ganjil', year: startYear },
    { code: `${startYear}-10`, name: 'Oktober', semester: 'Ganjil', year: startYear },
    { code: `${startYear}-11`, name: 'November', semester: 'Ganjil', year: startYear },
    { code: `${startYear}-12`, name: 'Desember', semester: 'Ganjil', year: startYear },
    { code: `${nextYear}-01`, name: 'Januari', semester: 'Genap', year: nextYear },
    { code: `${nextYear}-02`, name: 'Februari', semester: 'Genap', year: nextYear },
    { code: `${nextYear}-03`, name: 'Maret', semester: 'Genap', year: nextYear },
    { code: `${nextYear}-04`, name: 'April', semester: 'Genap', year: nextYear },
    { code: `${nextYear}-05`, name: 'Mei', semester: 'Genap', year: nextYear },
    { code: `${nextYear}-06`, name: 'Juni', semester: 'Genap', year: nextYear },
  ];
}

interface TagihanTunggakanTabProps {
  onPrintInvoice?: (invoiceId: string) => void;
  onRefreshAll?: () => void;
}

export default function TagihanTunggakanTab({ onPrintInvoice, onRefreshAll }: TagihanTunggakanTabProps) {
  const { students, settings } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterTahunAjaran, setFilterTahunAjaran] = useState('SEMUA');
  const [filterSemester, setFilterSemester] = useState('SEMUA');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const getActiveGasUrl = () => {
    return normalizeProductionGasUrl(settings?.scriptUrl || settings?.gasUrl || getStoredGasUrl() || DEFAULT_APP_CONFIG.scriptUrl || DEFAULT_APP_CONFIG.gasUrl || '');
  };

  const availableClasses = useMemo(() => getAllClasses(students), [students]);

  // Live Database state (checking both key formats)
  const [tagihanList, setTagihanList] = useState<KeuanganTagihan[]>(() => {
    if (isKeuanganCleared()) {
      return [];
    }
    const existing = db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [];
    if (existing.length > 0) {
      const normalized = existing.map((row: any, idx: number) => normalizeTagihanRow(row, idx, students));
      return deduplicateTagihanList(normalized);
    }
    return [];
  });

  const [tabunganRows, setTabunganRows] = useState<any[]>(() => {
    if (isKeuanganCleared()) return [];
    return db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || [];
  });

  useEffect(() => {
    const refreshFromDb = () => {
      const currentStudents = useStore.getState().students || [];
      const latest = db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [];
      const normalized = latest.map((row: any, idx: number) => normalizeTagihanRow(row, idx, currentStudents));
      setTagihanList(deduplicateTagihanList(normalized));
      const latestTab = db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || [];
      if (Array.isArray(latestTab)) {
        setTabunganRows(latestTab);
      }
    };

    const handleDbUpdated = (e: any) => {
      const key = e.detail?.key;
      if (
        !key ||
        key === 'keuangan_tagihan' ||
        key === 'TAGIHAN' ||
        key === 'keuangan_tabungan' ||
        key === 'TABUNGAN' ||
        key === 'keuangan_all' ||
        key === 'all_synced' ||
        key === 'all_idb'
      ) {
        refreshFromDb();
      }
    };
    const handleClear = () => {
      setTagihanList([]);
      setTabunganRows([]);
      setSelectedTagihanIds([]);
    };
    window.addEventListener('erp-db-updated', handleDbUpdated);
    window.addEventListener('erp-db-synced', refreshFromDb);
    window.addEventListener('erp-keuangan-updated', refreshFromDb);
    window.addEventListener('erp-keuangan-cleared', handleClear);

    // Hydration check in case IndexedDB loads right after mount
    const timer1 = setTimeout(refreshFromDb, 60);
    const timer2 = setTimeout(refreshFromDb, 300);

    // Auto-fetch TAGIHAN from server API (or live gviz fallback) if currently empty
    const targetSsId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
    const currentList = db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [];
    if (currentList.length === 0) {
      fetchSheetDataWithGvizFallback('TAGIHAN', targetSsId, { scriptUrl: getActiveGasUrl() })
        .then(res => {
          if (Array.isArray(res.data) && res.data.length > 0) {
            const storeStudents = useStore.getState().students || [];
            const allSt = storeStudents.length > 0 ? storeStudents : (db.get<any>('students') || db.get<any>('siswa') || []);
            const normalized = res.data.map((r: any, idx: number) => normalizeTagihanRow(r, idx, allSt));
            const deduped = deduplicateTagihanList(normalized);
            if (deduped.length > 0) {
              db.set('keuangan_tagihan', deduped, { skipPush: true });
              db.set('TAGIHAN', deduped, { skipPush: true });
              setTagihanList(deduped);
            }
          }
        })
        .catch(() => {});
    }

    // Auto-fetch TABUNGAN from server API (or live gviz fallback) if currently empty
    const currentTab = db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || [];
    if (currentTab.length === 0) {
      fetchSheetDataWithGvizFallback('TABUNGAN', targetSsId, { scriptUrl: getActiveGasUrl() })
        .then(res => {
          if (Array.isArray(res.data) && res.data.length > 0) {
            db.set('TABUNGAN', res.data, { skipPush: true });
            setTabunganRows(res.data);
          }
        })
        .catch(() => {});
    }

    // Initial check to clean dirty Keterangan and bloated duplicates if any
    const existingTagihan = db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [];
    let hasDirtyKeterangan = false;
    const sanitizedTagihan = existingTagihan.map((row: any) => {
      const rawKet = row.keterangan || row.Keterangan || '';
      const cleaned = cleanKeterangan(rawKet);
      if (rawKet && cleaned !== rawKet) {
        hasDirtyKeterangan = true;
        return { ...row, keterangan: cleaned, Keterangan: cleaned };
      }
      return row;
    });

    const dedupedSanitized = deduplicateTagihanList(sanitizedTagihan);
    if (hasDirtyKeterangan || dedupedSanitized.length < existingTagihan.length) {
      db.set('keuangan_tagihan', dedupedSanitized);
      db.set('TAGIHAN', dedupedSanitized);
      const currentStudents = useStore.getState().students || [];
      setTagihanList(dedupedSanitized.map((row: any, idx: number) => normalizeTagihanRow(row, idx, currentStudents)));
    }

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      window.removeEventListener('erp-db-updated', handleDbUpdated);
      window.removeEventListener('erp-db-synced', refreshFromDb);
      window.removeEventListener('erp-keuangan-updated', refreshFromDb);
      window.removeEventListener('erp-keuangan-cleared', handleClear);
    };
  }, []);

  // Re-normalize tagihan whenever master students hydrate after mount
  useEffect(() => {
    if (!students || students.length === 0) return;
    const latest = db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [];
    if (latest.length > 0) {
      const normalized = latest.map((row: any, idx: number) => normalizeTagihanRow(row, idx, students));
      setTagihanList(deduplicateTagihanList(normalized));
    }
  }, [students]);

  // Extract available Academic Years from data
  const availableAcademicYears = useMemo(() => {
    const dates = tagihanList.map(t => t.periode || t.tanggalJatuhTempo || t.createdAt);
    const explicitTAs = tagihanList.map(t => t.tahunAjaranId);
    return extractAvailableAcademicYears(dates, explicitTAs);
  }, [tagihanList]);

  const [selectedTagihanIds, setSelectedTagihanIds] = useState<string[]>([]);
  const [isGenerateModalOpen, setIsGenerateModalOpen] = useState(false);
  const [isGeneratePembayaranOpen, setIsGeneratePembayaranOpen] = useState(false);
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  
  // Sync & Import State
  const [isPullingGas, setIsPullingGas] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importRawText, setImportRawText] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [syncFeedback, setSyncFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Pay Modal State
  const [activePayItem, setActivePayItem] = useState<{
    tagihanIds: string[];
    isMulti: boolean;
    siswaId: string;
    nopdkt: string;
    nisn: string;
    namaSiswa: string;
    kelasNama: string;
    namaBiaya: string;
    nominalAsli: number;
    sisaTagihan: number;
    isAlreadyPartial?: boolean;
  } | null>(null);

  const [payFormData, setPayFormData] = useState({
    tglBayar: new Date().toISOString().slice(0, 10),
    metode: 'TABUNGAN' as const,
    petugasId: 'admin',
    jumlahBayar: 0,
    catatan: '',
  });

  const [liveTabunganRows, setLiveTabunganRows] = useState<any[] | null>(null);
  const [isLoadingSaldo, setIsLoadingSaldo] = useState(false);
  const [saldoFetchError, setSaldoFetchError] = useState<string | null>(null);
  const [isSubmittingPay, setIsSubmittingPay] = useState(false);
  const [payIdempotencyKey, setPayIdempotencyKey] = useState('');
  const [hasManualNominalEdit, setHasManualNominalEdit] = useState(false);

  // Generate Multi-Month State (Default ke Tahun Ajaran yang sedang aktif saat ini)
  const activeCurrentTA = settings?.tahunPelajaran || '2026/2027';

  const [biayaVersion, setBiayaVersion] = useState(0);

  const [genFormData, setGenFormData] = useState<{
    tahunAjaranId: string;
    semesterId: string;
    tanggalTagihan: string;
    diskon: number;
    denda: number;
    petugasId: string;
    biayaId: string;
    targetMode: 'KELAS' | 'SATUAN' | 'PIP' | 'KJP' | 'STATUS';
    kelasId: string;
    siswaId: string;
    statusFilter: string;
    onlyActive: boolean;
    filterPeriodeBiaya: string;
    selectedBulanList: string[];
  }>(() => {
    const curMonth = new Date().toISOString().slice(0, 7);
    return {
      tahunAjaranId: activeCurrentTA,
      semesterId: 'Ganjil',
      tanggalTagihan: new Date().toISOString().slice(0, 10),
      diskon: 0,
      denda: 0,
      petugasId: 'Admin',
      biayaId: '',
      targetMode: 'KELAS',
      kelasId: '',
      siswaId: '',
      statusFilter: 'Semua',
      onlyActive: true,
      filterPeriodeBiaya: 'SEMUA',
      selectedBulanList: [curMonth],
    };
  });

  // Master Data
  const biayaList = useMemo(() => {
    const raw = db.get<KeuanganBiaya>('keuangan_biaya') || db.get<any>('BIAYA') || [];
    return raw;
  }, [isGenerateModalOpen, biayaVersion]);
  const kelasList = useMemo(() => db.get<KeuanganKelas>('keuangan_kelas') || [], []);

  // Memanggil seluruh siswa (Aktif, Lulus, Pindah, Belum, dll)
  const allStudents = useMemo(() => {
    return students;
  }, [students]);

  const selectedBiayaForGen = useMemo(() => {
    if (!genFormData.biayaId) return undefined;
    return biayaList.find(b => b.id === genFormData.biayaId || b.biayaId === genFormData.biayaId);
  }, [biayaList, genFormData.biayaId]);

  // Filtered Siswa in Generate modal (Sesuai kriteria: Per Kelas, Per Siswa, PIP, KJP PLUS, Per Status + Filter Jenjang/Kelas Pos Biaya)
  const filteredStudentsForGen = useMemo(() => {
    let list = allStudents;

    if (genFormData.targetMode === 'SATUAN') {
      if (genFormData.siswaId) {
        return list.filter(s => s.id === genFormData.siswaId);
      }
      return list;
    }

    const explicitNonActiveStatusFilter =
      genFormData.targetMode === 'STATUS' &&
      genFormData.statusFilter &&
      genFormData.statusFilter !== 'Semua' &&
      !['yatim', 'piatu', 'yatim piatu', 'dhuafa', 'aktif'].includes(genFormData.statusFilter.toLowerCase());

    if (genFormData.onlyActive && !explicitNonActiveStatusFilter) {
      list = list.filter(s => matchStatusActive(s.status || (s as any).Status));
    }

    if (genFormData.targetMode === 'KELAS') {
      if (genFormData.kelasId) {
        list = list.filter(s => matchClass(s.class, genFormData.kelasId));
      }
    } else if (genFormData.targetMode === 'PIP') {
      // Otomatis hanya siswa penerima PIP dari data Sheet SISWA
      list = list.filter(s => isStudentPip(s));
      if (genFormData.kelasId) {
        list = list.filter(s => matchClass(s.class, genFormData.kelasId));
      }
    } else if (genFormData.targetMode === 'KJP') {
      // Otomatis hanya siswa penerima KJP PLUS dari data Sheet SISWA
      list = list.filter(s => isStudentKjp(s));
      if (genFormData.kelasId) {
        list = list.filter(s => matchClass(s.class, genFormData.kelasId));
      }
    } else if (genFormData.targetMode === 'STATUS') {
      if (genFormData.statusFilter && genFormData.statusFilter !== 'Semua') {
        const sf = genFormData.statusFilter.toLowerCase();
        list = list.filter(s => {
          const sy = String(s.statusYatim || (s as any).statusSosial || (s as any).keadaanOrangTua || '').toLowerCase();
          const st = String(s.status || '').toLowerCase();
          if (sf === 'yatim') return sy.includes('yatim') && !sy.includes('piatu');
          if (sf === 'piatu') return sy.includes('piatu') && !sy.includes('yatim');
          if (sf === 'yatim piatu') return sy.includes('yatim') && sy.includes('piatu');
          if (sf === 'dhuafa') return sy.includes('dhuafa') || sy.includes('afirmasi') || sy.includes('kurang mampu');
          return st.includes(sf) || sy.includes(sf);
        });
      }
      if (genFormData.kelasId) {
        list = list.filter(s => matchClass(s.class, genFormData.kelasId));
      }
    }

    // Filter kecocokan kelas/jenjang Pos Biaya terpilih (misal Buku Rapor Paket B hanya untuk Kelas 7-9)
    if (selectedBiayaForGen) {
      list = list.filter(s => isStudentEligibleForBiaya(s, selectedBiayaForGen));
    }

    return list;
  }, [
    allStudents,
    genFormData.targetMode,
    genFormData.kelasId,
    genFormData.siswaId,
    genFormData.statusFilter,
    genFormData.onlyActive,
    selectedBiayaForGen
  ]);

  // Filtered Pos Biaya for Generate Modal (Berdasarkan Kelas/Jenjang dan Periode Biaya)
  const filteredBiayaForGen = useMemo(() => {
    return biayaList.filter(b => {
      const isActive = b.status === 'AKTIF' || b.aktif !== false;
      if (!isActive) return false;

      // Filter berdasarkan Periode di sheet Biaya (Bulanan, Tahunan, Bayar Sekali / Sekali per Jenjang, Untuk Tiga Tahun)
      if (genFormData.filterPeriodeBiaya && genFormData.filterPeriodeBiaya !== 'SEMUA') {
        const p = String(b.periode || (b as any).Periode || '').toLowerCase();
        const fp = genFormData.filterPeriodeBiaya.toLowerCase();
        if (fp === 'bulanan' && !p.includes('bulan')) return false;
        if (fp === 'tahunan' && !p.includes('tahun') && !p.includes('annual')) return false;
        if (fp.includes('sekali') && !p.includes('sekali') && !p.includes('jenjang')) return false;
        if (fp.includes('tiga') && !p.includes('3') && !p.includes('tiga')) return false;
      }

      // Filter sesuai kelas & jenjang jika targetMode KELAS dan ada kelas dipilih
      if (genFormData.targetMode === 'KELAS' && genFormData.kelasId) {
        if (!isBiayaMatchingFilterClass(b, genFormData.kelasId)) {
          return false;
        }
      }

      return true;
    });
  }, [biayaList, genFormData.filterPeriodeBiaya, genFormData.targetMode, genFormData.kelasId]);

  // O(1) Lookup saldo tabungan kanonik per siswa untuk ditampilkan & diurutkan di tabel Tagihan
  const studentTabunganSaldoLookup = useMemo(() => {
    return buildStudentTabunganBalanceIndex(tabunganRows, allStudents);
  }, [tabunganRows, allStudents]);

  const getQuickStudentSaldo = (t: KeuanganTagihan, matchedSt?: any): number | null => {
    if (!studentTabunganSaldoLookup.hasData) return null;
    return studentTabunganSaldoLookup.getSaldo({
      siswaId: t.siswaId || matchedSt?.id,
      nopdkt: t.nopdkt || matchedSt?.nopdkt,
      nisn: matchedSt?.nisn,
      nis: t.nis || matchedSt?.nis,
      namaSiswa: t.namaSiswa || matchedSt?.name
    });
  };

  // Hitung saldo tabungan siswa secara akurat dari array baris TABUNGAN (identitas ketat berbasis ID, bukan NamaSiswa)
  const computeStudentSaldoFromRows = (
    rows: any[],
    item: { siswaId?: string; nopdkt?: string; nisn?: string; nis?: string; tagihanId?: string; namaSiswa?: string }
  ): number => {
    const currentStudents = useStore.getState().students || students || [];
    const codeFromId = String(item.tagihanId || '').match(/^(?:TAG|TGH|BAY|BYR|INV)_([A-Za-z0-9-]+?)(?:_|$)/i)?.[1] || '';
    const resolvedNopdkt = item.nopdkt || codeFromId;
    const st = currentStudents.find(s =>
      (item.siswaId && (s.id === item.siswaId || s.nisn === item.siswaId || s.nopdkt === item.siswaId || s.nis === item.siswaId)) ||
      (resolvedNopdkt && (s.nopdkt === resolvedNopdkt || s.nis === resolvedNopdkt || s.id === resolvedNopdkt)) ||
      (item.nisn && (s.nisn === item.nisn || s.id === item.nisn))
    );
    const { idTokens, nameToken } = buildStudentIdentityTokens({
      siswaId: item.siswaId || st?.id,
      nopdkt: resolvedNopdkt || st?.nopdkt,
      nisn: item.nisn || st?.nisn,
      nis: item.nis || st?.nis,
      namaSiswa: item.namaSiswa || st?.name
    });
    return computeStudentTabunganBalance(rows, { idTokens, nameToken });
  };

  // Refresh saldo tabungan langsung dari backend/Spreadsheet (dengan fallback gviz CSV di browser)
  const refreshLiveStudentTabunganSaldo = async () => {
    setIsLoadingSaldo(true);
    setSaldoFetchError(null);
    try {
      const targetSsId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
      const result = await fetchSheetDataWithGvizFallback('TABUNGAN', targetSsId, {
        force: true,
        scriptUrl: getActiveGasUrl(),
      });
      if (!Array.isArray(result.data)) {
        throw new Error('Gagal memuat saldo TABUNGAN dari Google Spreadsheet.');
      }
      setLiveTabunganRows(result.data);
      setTabunganRows(result.data);
      db.set('TABUNGAN', result.data, { skipPush: true });
    } catch (err: any) {
      setLiveTabunganRows(null);
      setSaldoFetchError(err?.message || 'Gagal membaca saldo TABUNGAN dari Spreadsheet.');
    } finally {
      setIsLoadingSaldo(false);
    }
  };

  // Tabungan Saldo checker for active student in Payment modal (single source of truth)
  const activeStudentTabunganSaldo = useMemo(() => {
    if (!activePayItem) return 0;
    const allTabungan = liveTabunganRows ?? db.get<any>('TABUNGAN') ?? db.get<any>('keuangan_tabungan') ?? tabunganRows ?? [];
    return computeStudentSaldoFromRows(allTabungan, activePayItem);
  }, [activePayItem, liveTabunganRows, tabunganRows, students]);

  // Otomatis sesuaikan nominal pembayaran dengan saldo TABUNGAN live (LUNAS atau SEBAGIAN) saat modal dibuka
  useEffect(() => {
    if (!isPayModalOpen || !activePayItem || isLoadingSaldo || hasManualNominalEdit) return;
    if (!liveTabunganRows) return;
    const sisa = Number(activePayItem.sisaTagihan) || 0;
    if (sisa <= 0 || activeStudentTabunganSaldo <= 0) return;

    const autoBayar = Math.min(sisa, activeStudentTabunganSaldo);
    setPayFormData(prev => {
      const namaBiaya = activePayItem.isMulti
        ? `${activePayItem.tagihanIds.length} Tagihan`
        : activePayItem.namaBiaya;
      const prefix = autoBayar < sisa
        ? (activePayItem.isMulti ? 'Pembayaran' : 'Cicilan')
        : (activePayItem.isAlreadyPartial ? 'Pelunasan' : 'Bayar');
      const nextCatatan = `${prefix} ${namaBiaya}`;
      if (prev.jumlahBayar === autoBayar && prev.catatan === nextCatatan) return prev;
      return {
        ...prev,
        jumlahBayar: autoBayar,
        catatan: nextCatatan,
      };
    });
  }, [isPayModalOpen, isLoadingSaldo, liveTabunganRows, activeStudentTabunganSaldo, activePayItem, hasManualNominalEdit]);

  const saveTagihanToDb = (newList: KeuanganTagihan[]) => {
    setTagihanList(newList);
    db.set('keuangan_tagihan', newList);
    db.set('TAGIHAN', newList);
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_tagihan' } }));
    window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'TAGIHAN' } }));
    if (onRefreshAll) onRefreshAll();
  };

  // File Upload (.xlsx, .xls, .csv)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        
        // Find sheet TAGIHAN or use the first sheet
        const sheetName = workbook.SheetNames.find(n => n.toUpperCase().includes('TAGIHAN')) || workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const rawJson: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

        // Filter out empty rows
        const validRows = (rawJson || []).filter((row: any) => {
          return Object.values(row).some(v => v !== null && v !== undefined && String(v).trim() !== '');
        });

        if (validRows.length === 0) {
          Swal.fire({
            icon: 'warning',
            title: 'File Kosong',
            text: `File kosong atau sheet "${sheetName}" tidak berisi data baris.`
          });
          return;
        }

        const normalized = validRows.map((row, idx) => normalizeTagihanRow(row, idx, students));

        if (importMode === 'replace') {
          saveTagihanToDb(normalized);
        } else {
          const map = new Map(tagihanList.map(t => [t.id, t]));
          normalized.forEach(t => map.set(t.id, t));
          saveTagihanToDb(Array.from(map.values()));
        }

        setIsImportModalOpen(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
        Swal.fire({
          icon: 'success',
          title: 'Impor Berhasil',
          text: `Berhasil mengimpor ${normalized.length} data tagihan dari file "${file.name}" (Sheet: ${sheetName})!`
        });
      } catch (err: any) {
        console.error('Error parsing excel:', err);
        Swal.fire({
          icon: 'error',
          title: 'Gagal Impor Excel',
          text: 'Gagal memproses file Excel: ' + (err.message || 'Format tidak didukung.')
        });
      }
    };
    reader.readAsArrayBuffer(file);
  };

  // Text / TSV / Copy-Paste Import
  const handleTextImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importRawText.trim()) {
      Swal.fire({
        icon: 'warning',
        title: 'Data Kosong',
        text: 'Silakan tempel (paste) data tabel spreadsheet terlebih dahulu.'
      });
      return;
    }

    try {
      let rawJson: any[] = [];
      try {
        const workbook = XLSX.read(importRawText, { type: 'string' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        rawJson = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      } catch {
        // Fallback manual lines
        const lines = importRawText.trim().split(/\r?\n/);
        if (lines.length > 1) {
          const headers = lines[0].split('\t').map(h => h.trim());
          rawJson = lines.slice(1).map(l => {
            const cols = l.split('\t');
            const obj: Record<string, any> = {};
            headers.forEach((h, idx) => {
              obj[h] = cols[idx] || '';
            });
            return obj;
          });
        }
      }

      if (!rawJson || rawJson.length === 0) {
        Swal.fire({
          icon: 'warning',
          title: 'Format Tidak Dikenali',
          text: 'Format data tidak dikenali. Pastikan menyertakan baris judul kolom dan dipisahkan tab/kolom.'
        });
        return;
      }

      const normalized = rawJson.map((row, idx) => normalizeTagihanRow(row, idx, students));

      if (importMode === 'replace') {
        saveTagihanToDb(normalized);
      } else {
        const map = new Map(tagihanList.map(t => [t.id, t]));
        normalized.forEach(t => map.set(t.id, t));
        saveTagihanToDb(Array.from(map.values()));
      }

      setIsImportModalOpen(false);
      setImportRawText('');
      Swal.fire({
        icon: 'success',
        title: 'Impor Berhasil',
        text: `Berhasil mengimpor ${normalized.length} baris data tagihan secara permanen!`
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memproses Data',
        text: 'Gagal memproses data: ' + err.message
      });
    }
  };

  // Filtered & Priority-Sorted Tagihan:
  // Siswa dengan saldo tabungan > 0 tampil di halaman awal;
  // Siswa tanpa saldo tabungan (Rp 0) ditempatkan paling belakang secara berurut.
  const filteredTagihan = useMemo(() => {
    const filtered = tagihanList.filter(t => {
      const q = searchTerm.toLowerCase();
      const nama = String(t.namaSiswa || '').toLowerCase();
      const nis = String(t.nis || '').toLowerCase();
      const id = String(t.tagihanId || t.id || '').toLowerCase();
      const inv = String(t.invoiceId || '').toLowerCase();
      const biaya = String(t.namaBiaya || '').toLowerCase();
      const tgl = String(t.tanggalTagihan || t.tanggalJatuhTempo || t.jatuhTempo || '').toLowerCase();
      const matchesQ = !searchTerm || nama.includes(q) || nis.includes(q) || id.includes(q) || inv.includes(q) || biaya.includes(q) || tgl.includes(q);
      const matchesKelas = !filterKelas || matchClass(t.kelasNama || t.kelasId, filterKelas);
      // Tagihan yang sudah LUNAS ditampilkan pada menu Pembayaran, bukan daftar tunggakan.
      const isFullyPaid = String(t.status || '').toUpperCase() === 'LUNAS' || Number(t.sisaTagihan) <= 0 && Number(t.totalBayar || t.paidAmount || 0) > 0;
      if (isFullyPaid) return false;
      const matchesStatus = !filterStatus || t.status === filterStatus;
      
      // Smart TA & Semester Filter
      const periodDate = t.periode || t.tanggalTagihan || t.tanggalJatuhTempo || t.jatuhTempo || t.createdAt;
      const matchesTA = matchAcademicFilter(
        periodDate,
        filterTahunAjaran,
        filterSemester,
        undefined,
        t.tahunAjaranId,
        t.semesterId
      );

      return matchesQ && matchesKelas && matchesStatus && matchesTA;
    });

    return sortTagihanWithSavingsPriority(filtered, studentTabunganSaldoLookup, {
      getCandidate: (t) => ({
        siswaId: t.siswaId,
        nopdkt: t.nopdkt,
        nis: t.nis,
        namaSiswa: t.namaSiswa
      }),
      getPeriodKey: (t) => String(t.periode || t.tanggalTagihan || t.createdAt || ''),
      getTagihanId: (t) => String(t.tagihanId || t.id || '')
    });
  }, [tagihanList, searchTerm, filterKelas, filterStatus, filterTahunAjaran, filterSemester, studentTabunganSaldoLookup]);

  const tagihanSaldoSummary = useMemo(() => {
    if (!studentTabunganSaldoLookup.hasData) return null;
    let withSaldo = 0;
    let withoutSaldo = 0;
    for (const t of filteredTagihan) {
      const s = getQuickStudentSaldo(t);
      if (s !== null && s > 0) withSaldo++;
      else withoutSaldo++;
    }
    return { withSaldo, withoutSaldo };
  }, [filteredTagihan, studentTabunganSaldoLookup]);

  // Pagination calculation
  const totalPages = Math.ceil(filteredTagihan.length / pageSize) || 1;
  const effectivePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedTagihan = useMemo(() => {
    const start = (effectivePage - 1) * pageSize;
    return filteredTagihan.slice(start, start + pageSize);
  }, [filteredTagihan, effectivePage, pageSize]);

  // Checkbox handlers
  const handleToggleSelectAll = () => {
    if (selectedTagihanIds.length === filteredTagihan.length && filteredTagihan.length > 0) {
      setSelectedTagihanIds([]);
    } else {
      setSelectedTagihanIds(filteredTagihan.map(t => t.id));
    }
  };

  const handleToggleSelectRow = (id: string) => {
    setSelectedTagihanIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  // Open Single Pay (Wajib via TABUNGAN)
  const handleOpenSinglePay = (t: KeuanganTagihan) => {
    const sisa = Number(t.sisaTagihan ?? (Number(t.nominal) || 0));
    const nominalAsli = Number(t.nominalAsli || t.nominal || sisa);
    const namaBiayaClean = t.namaBiaya || 'Tagihan';
    const currentStudents = useStore.getState().students || students || [];
    const codeFromTagId = String(t.tagihanId || t.id || '').match(/^(?:TAG|TGH)_([A-Za-z0-9-]+?)(?:_|$)/i)?.[1] || '';
    const resolvedNopdkt = t.nopdkt || codeFromTagId || '';
    const matchedStudent = currentStudents.find(s =>
      (t.siswaId && (s.id === t.siswaId || s.nopdkt === t.siswaId || s.nisn === t.siswaId || s.nis === t.siswaId)) ||
      (resolvedNopdkt && (s.nopdkt === resolvedNopdkt || s.nis === resolvedNopdkt || s.id === resolvedNopdkt))
    );

    const isAlreadyPartial = Number(t.totalBayar ?? t.paidAmount ?? 0) > 0 || String(t.status || '').toUpperCase().includes('SEBAGIAN');
    const nextItem = {
      tagihanIds: [t.tagihanId || t.id],
      isMulti: false,
      siswaId: t.siswaId || resolvedNopdkt || matchedStudent?.id || '',
      nopdkt: resolvedNopdkt || matchedStudent?.nopdkt || t.nis || '',
      nisn: matchedStudent?.nisn || '',
      nis: t.nis || matchedStudent?.nis || '',
      tagihanId: t.tagihanId || t.id,
      namaSiswa: t.namaSiswa,
      kelasNama: t.kelasNama,
      namaBiaya: namaBiayaClean,
      nominalAsli: nominalAsli,
      sisaTagihan: sisa,
      isAlreadyPartial,
    };

    const cachedTab = db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || tabunganRows || [];
    const hasPrimedTab = Array.isArray(cachedTab) && cachedTab.length > 0;
    const primedSaldo = hasPrimedTab ? computeStudentSaldoFromRows(cachedTab, nextItem) : 0;
    const initialBayar = primedSaldo > 0 ? Math.min(sisa, primedSaldo) : sisa;
    const prefix = initialBayar > 0 && initialBayar < sisa
      ? 'Cicilan'
      : (isAlreadyPartial ? 'Pelunasan' : 'Bayar');

    setHasManualNominalEdit(false);
    setLiveTabunganRows(hasPrimedTab ? cachedTab : null);
    setActivePayItem(nextItem);

    setPayFormData({
      tglBayar: new Date().toISOString().slice(0, 10),
      metode: 'TABUNGAN',
      petugasId: 'Kasir',
      jumlahBayar: initialBayar,
      catatan: `${prefix} ${namaBiayaClean}`,
    });
    setPayIdempotencyKey(`PAY_${Date.now()}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
    setIsPayModalOpen(true);
    refreshLiveStudentTabunganSaldo();
  };

  // Open Multi Pay (Wajib 1 Siswa, via TABUNGAN)
  const handleOpenMultiPay = () => {
    if (selectedTagihanIds.length === 0) {
      Swal.fire({
        icon: 'info',
        title: 'Pilih Tagihan',
        text: 'Silakan pilih minimal 1 tagihan untuk dibayar.'
      });
      return;
    }
    const selectedItems = tagihanList.filter(t => selectedTagihanIds.includes(t.id) || selectedTagihanIds.includes(t.tagihanId || ''));
    if (selectedItems.length === 0) return;

    const extractTagCode = (raw?: string) => {
      const m = String(raw || '').trim().match(/^(?:TAG|TGH)_([A-Za-z0-9-]+?)(?:_|$)/i);
      return m?.[1] || '';
    };
    const studentKeys = new Set(
      selectedItems.map(t => String(t.nopdkt || extractTagCode(t.tagihanId || t.id) || t.siswaId || t.nis || t.id || '').trim().toUpperCase())
    );
    if (studentKeys.size > 1) {
      Swal.fire({
        icon: 'warning',
        title: 'Pilih Tagihan untuk 1 Siswa Saja',
        text: 'Pembayaran beberapa tagihan sekaligus hanya dapat dilakukan untuk siswa yang sama karena dana dipotong langsung dari saldo Tabungan masing-masing siswa.'
      });
      return;
    }

    const totalSisa = selectedItems.reduce((acc, t) => acc + (Number(t.sisaTagihan ?? t.nominal) || 0), 0);
    const totalAsli = selectedItems.reduce((acc, t) => acc + (Number(t.nominalAsli || t.nominal) || 0), 0);
    const first = selectedItems[0];
    const firstNopdkt = first.nopdkt || extractTagCode(first.tagihanId || first.id) || '';
    const currentStudents = useStore.getState().students || students || [];
    const matchedStudent = currentStudents.find(s =>
      (first.siswaId && (s.id === first.siswaId || s.nopdkt === first.siswaId || s.nisn === first.siswaId || s.nis === first.siswaId)) ||
      (firstNopdkt && (s.nopdkt === firstNopdkt || s.nis === firstNopdkt || s.id === firstNopdkt))
    );
    const namaBiayaCombined = selectedItems.map(t => t.namaBiaya).join(', ');

    const hasAnyPartial = selectedItems.some(t => Number(t.totalBayar ?? t.paidAmount ?? 0) > 0 || String(t.status || '').toUpperCase().includes('SEBAGIAN'));
    const nextItem = {
      tagihanIds: selectedItems.map(t => t.tagihanId || t.id),
      isMulti: selectedItems.length > 1,
      siswaId: first.siswaId || firstNopdkt || matchedStudent?.id || '',
      nopdkt: firstNopdkt || matchedStudent?.nopdkt || first.nis || '',
      nisn: matchedStudent?.nisn || '',
      nis: first.nis || matchedStudent?.nis || '',
      tagihanId: first.tagihanId || first.id,
      namaSiswa: first.namaSiswa,
      kelasNama: first.kelasNama,
      namaBiaya: namaBiayaCombined,
      nominalAsli: totalAsli,
      sisaTagihan: totalSisa,
      isAlreadyPartial: hasAnyPartial,
    };

    const cachedTab = db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || tabunganRows || [];
    const hasPrimedTab = Array.isArray(cachedTab) && cachedTab.length > 0;
    const primedSaldo = hasPrimedTab ? computeStudentSaldoFromRows(cachedTab, nextItem) : 0;
    const initialBayar = primedSaldo > 0 ? Math.min(totalSisa, primedSaldo) : totalSisa;
    const isPartial = initialBayar > 0 && initialBayar < totalSisa;
    const multiPrefix = isPartial
      ? (selectedItems.length > 1 ? 'Pembayaran' : 'Cicilan')
      : (hasAnyPartial ? 'Pelunasan' : 'Bayar');

    setHasManualNominalEdit(false);
    setLiveTabunganRows(hasPrimedTab ? cachedTab : null);
    setActivePayItem(nextItem);

    setPayFormData({
      tglBayar: new Date().toISOString().slice(0, 10),
      metode: 'TABUNGAN',
      petugasId: 'Kasir',
      jumlahBayar: initialBayar,
      catatan: selectedItems.length > 1
        ? `${multiPrefix} ${selectedItems.length} Tagihan Sekaligus`
        : `${multiPrefix} ${first.namaBiaya}`,
    });
    setPayIdempotencyKey(`PAY_${Date.now()}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
    setIsPayModalOpen(true);
    refreshLiveStudentTabunganSaldo();
  };

  // Helper dinamis catatan pembayaran persis alur updateCatatan KSL
  const handleJumlahBayarChange = (newJumlah: number) => {
    setPayFormData(prev => {
      const sisa = activePayItem ? activePayItem.sisaTagihan : 0;
      let newCatatan = prev.catatan;
      if (activePayItem) {
        const namaBiaya = activePayItem.isMulti 
          ? `${activePayItem.tagihanIds.length} Tagihan` 
          : activePayItem.namaBiaya;
        const prefix = (newJumlah > 0 && newJumlah < sisa)
          ? (activePayItem.isMulti ? 'Pembayaran' : 'Cicilan')
          : (activePayItem.isAlreadyPartial ? 'Pelunasan' : 'Bayar');
        newCatatan = `${prefix} ${namaBiaya}`;
      }
      return {
        ...prev,
        jumlahBayar: newJumlah,
        catatan: newCatatan
      };
    });
  };

  // Submit Payment — 100% Server-Authoritative via TABUNGAN (/api/keuangan/bayar-tagihan)
  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePayItem || isSubmittingPay) return;

    const inputJumlah = Number(payFormData.jumlahBayar) || 0;
    if (!Number.isFinite(inputJumlah) || inputJumlah <= 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Nominal Tidak Valid',
        text: 'Jumlah pembayaran harus lebih besar dari Rp 0.'
      });
      return;
    }

    if (inputJumlah > activePayItem.sisaTagihan) {
      Swal.fire({
        icon: 'warning',
        title: 'Nominal Melebihi Sisa Tagihan',
        text: `Nominal pembayaran (Rp ${inputJumlah.toLocaleString('id-ID')}) melebihi sisa tagihan (Rp ${activePayItem.sisaTagihan.toLocaleString('id-ID')}).`
      });
      return;
    }

    if (isLoadingSaldo || saldoFetchError) {
      Swal.fire({
        icon: 'error',
        title: 'Saldo Tabungan Belum Siap',
        text: saldoFetchError || 'Sedang membaca saldo tabungan dari Google Spreadsheet. Silakan tunggu atau coba muat ulang.'
      });
      return;
    }

    if (activeStudentTabunganSaldo < inputJumlah) {
      Swal.fire({
        icon: 'warning',
        title: 'Saldo Tabungan Tidak Mencukupi',
        text: `Saldo tabungan siswa (${fmtRp(activeStudentTabunganSaldo)}) lebih kecil dari nominal pembayaran (${fmtRp(inputJumlah)}).`
      });
      return;
    }

    setIsSubmittingPay(true);

    Swal.fire({
      title: 'Memproses Pembayaran via Tabungan...',
      html: `Memotong saldo <b>TABUNGAN</b> sebesar <b>Rp ${inputJumlah.toLocaleString('id-ID')}</b> untuk <b>${activePayItem.namaSiswa}</b> dan menyinkronkan ke 5 sheet Google Spreadsheet (TABUNGAN, KAS, TAGIHAN, PEMBAYARAN, INVOICE)...`,
      allowOutsideClick: false,
      didOpen: () => {
        Swal.showLoading();
      }
    });

    try {
      const scriptUrl = getActiveGasUrl();
      const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
      const paymentPayload = {
        tagihanIds: activePayItem.tagihanIds,
        siswaId: activePayItem.siswaId,
        nopdkt: activePayItem.nopdkt,
        nisn: activePayItem.nisn,
        namaSiswa: activePayItem.namaSiswa,
        kelas: activePayItem.kelasNama,
        nominal: inputJumlah,
        tanggal: payFormData.tglBayar,
        metodePembayaran: 'TABUNGAN',
        petugas: payFormData.petugasId,
        catatan: payFormData.catatan,
        idempotencyKey: payIdempotencyKey,
        scriptUrl,
        spreadsheetId
      };

      let data: any = null;
      let resOk = false;

      try {
        const res = await fetch('/api/keuangan/bayar-tagihan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(paymentPayload)
        });
        const parsed = await parseJsonResponseSafe(res);

        if (shouldFallbackToClientGateway(parsed)) {
          // Mode preview statis / Shared App URL / SPA fallback mengembalikan HTML bukan JSON backend:
          // Eksekusi melalui gateway Google Apps Script & Google Sheets di browser dengan verifikasi ketat.
          data = await executeClientTabunganBillPayment(paymentPayload, spreadsheetId, scriptUrl);
          resOk = Boolean(data?.success);
        } else {
          data = parsed.json;
          resOk = res.ok && Boolean(data?.success);
        }
      } catch (backendFetchErr) {
        // Backend Express tidak tersedia di origin ini -> eksekusi via gateway GAS browser
        data = await executeClientTabunganBillPayment(paymentPayload, spreadsheetId, scriptUrl);
        resOk = Boolean(data?.success);
      }

      if (!resOk || !data?.success || !data?.transaction) {
        // Izinkan retry aman dengan idempotency key baru bila transaksi gagal atau ter-rollback
        setPayIdempotencyKey(`PAY_${Date.now()}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
        const errMessage = String(data?.message || data?.error || 'Gagal menyimpan pembayaran ke Google Spreadsheet.');
        const isGasDeployMismatch =
          errMessage.includes('Code.gs') ||
          errMessage.includes('Spreadsheet') ||
          errMessage.includes('Web App Google Apps Script');

        await Swal.fire({
          icon: 'error',
          title: 'Pembayaran Gagal Disimpan',
          html: `<div class="text-left text-xs space-y-2">
            <p class="text-rose-700 font-bold leading-relaxed">${errMessage}</p>
            ${isGasDeployMismatch ? `<div class="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 leading-relaxed"><b>Solusi:</b> Buka editor <b>Google Apps Script</b> di Spreadsheet produksi, salin kode <b>Code.gs</b> terbaru, klik <b>Deploy → New deployment</b> (akses: Anyone), lalu simpan URL Web App barunya di menu <b>Pengaturan Database</b>.</div>` : ''}
            ${data?.rolledBack ? '<p class="text-slate-600">Seluruh data sheet terkait telah dikembalikan (rollback) ke kondisi sebelum transaksi.</p>' : ''}
          </div>`
        });
        await refreshLiveStudentTabunganSaldo();
        return;
      }

      const tx = data.transaction;
      const currentStudents = useStore.getState().students || students || [];

      // Optimistically apply committed 5-sheet result immediately into local cache before force sync
      try {
        // 1. TAGIHAN (masing-masing tagihan mendapat invoiceId tersendiri)
        const allocById = new Map<string, any>(
          (tx.allocations || []).map((a: any) => [String(a.tagihanId || '').trim().toUpperCase(), a])
        );
        const optimisticTagihan = tagihanList.map((row) => {
          const k1 = String(row.tagihanId || '').trim().toUpperCase();
          const k2 = String(row.id || '').trim().toUpperCase();
          const alloc = allocById.get(k1) || allocById.get(k2);
          if (!alloc) return row;
          return {
            ...row,
            totalBayar: alloc.totalBayarSesudah,
            paidAmount: alloc.totalBayarSesudah,
            sisaTagihan: alloc.sisaSesudah,
            status: alloc.statusSesudah,
            tanggalBayar: tx.tanggal,
            paidAt: tx.tanggal,
            invoiceId: alloc.invoiceId || tx.invoiceId,
            keterangan: alloc.keterangan || row.keterangan,
            Keterangan: alloc.keterangan || (row as any).Keterangan,
            updatedAt: new Date().toISOString(),
          };
        });
        setTagihanList(optimisticTagihan);
        db.set('keuangan_tagihan', optimisticTagihan, { skipPush: true });

        // 2. TABUNGAN (tambahkan seluruh baris TARIK per tagihan)
        const committedTabRows = Array.isArray(tx.tabunganRows) && tx.tabunganRows.length > 0
          ? tx.tabunganRows
          : (tx.tabunganRow ? [tx.tabunganRow] : []);
        if (committedTabRows.length > 0) {
          const prevTab = liveTabunganRows ?? db.get<any>('TABUNGAN') ?? db.get<any>('keuangan_tabungan') ?? tabunganRows ?? [];
          const existingTabIds = new Set(prevTab.map((r: any) => String(r.TabunganID || r.tabunganId || r.id || '').trim().toUpperCase()));
          const appendTabs = committedTabRows.filter((r: any) => {
            const idUp = String(r.TabunganID || r.tabunganId || r.id || '').trim().toUpperCase();
            return idUp && !existingTabIds.has(idUp);
          });
          const nextTab = appendTabs.length > 0 ? [...prevTab, ...appendTabs] : prevTab;
          setLiveTabunganRows(nextTab);
          setTabunganRows(nextTab);
          db.set('TABUNGAN', nextTab, { skipPush: true });
        }

        // 3. KAS (tambahkan seluruh baris KAS MASUK per tagihan)
        const committedKasRows = Array.isArray(tx.kasRows) && tx.kasRows.length > 0
          ? tx.kasRows
          : (tx.kasRow ? [tx.kasRow] : []);
        if (committedKasRows.length > 0) {
          const prevKas = db.get<any>('keuangan_kas') || db.get<any>('KAS') || [];
          const existingKasIds = new Set(prevKas.map((r: any) => String(r.KasID || r.kasId || r.id || '').trim().toUpperCase()));
          const appendKas = committedKasRows.filter((r: any) => {
            const idUp = String(r.KasID || r.kasId || r.id || '').trim().toUpperCase();
            return idUp && !existingKasIds.has(idUp);
          });
          if (appendKas.length > 0) {
            db.set('keuangan_kas', [...prevKas, ...appendKas], { skipPush: true });
          }
        }

        // 4 & 5. PEMBAYARAN + INVOICE (masing-masing terpisah per tagihan)
        const prevPay = db.get<any>('keuangan_pembayaran') || db.get<any>('keuangan_invoices') || db.get<any>('PEMBAYARAN') || [];
        const committedPayRows = Array.isArray(tx.pembayaranRows) && tx.pembayaranRows.length > 0
          ? tx.pembayaranRows
          : (tx.pembayaranRow ? [tx.pembayaranRow] : []);
        const committedInvRows = Array.isArray(tx.invoiceRows) && tx.invoiceRows.length > 0
          ? tx.invoiceRows
          : (tx.invoiceRow ? [tx.invoiceRow] : []);
        const newPayItems = [...committedPayRows, ...committedInvRows].filter(Boolean);
        const mergedPay = deduplicatePembayaranList(
          [...prevPay, ...newPayItems].map((r: any, idx: number) => normalizePembayaranRow(r, idx, currentStudents))
        );
        db.set('keuangan_pembayaran', mergedPay, { skipPush: true });
      } catch (optErr) {
        console.warn('Optimistic finance cache update skipped:', optErr);
      }

      // Sinkronkan ulang data runtime murni dari Google Spreadsheet
      await syncCoreSpreadsheetData({ force: true }).catch(() => {});
      const refreshedKasRows = db.get<any>('KAS') || db.get<any>('keuangan_kas') || [];
      const refreshedBayarRows = db.get<any>('PEMBAYARAN') || db.get<any>('keuangan_pembayaran') || [];
      if (Array.isArray(refreshedBayarRows) && refreshedBayarRows.length > (Array.isArray(refreshedKasRows) ? refreshedKasRows.length : 0)) {
        fetch('/api/keuangan/sync-buku-kas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ spreadsheetId, scriptUrl })
        })
          .then((r) => r.ok ? syncCoreSpreadsheetData({ force: true }).catch(() => {}) : null)
          .catch(() => {});
      }
      const refreshedTagihan = db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [];
      if (Array.isArray(refreshedTagihan) && refreshedTagihan.length > 0) {
        setTagihanList(deduplicateTagihanList(refreshedTagihan.map((r: any, idx: number) => normalizeTagihanRow(r, idx, currentStudents))));
      }
      const refreshedTab = db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || [];
      if (Array.isArray(refreshedTab) && refreshedTab.length > 0) {
        setTabunganRows(refreshedTab);
      }

      window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'PEMBAYARAN', invoiceId: tx.invoiceId } }));
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_all', skipPush: true } }));
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'PEMBAYARAN' } }));
      if (onRefreshAll) onRefreshAll();

      setIsPayModalOpen(false);
      setSelectedTagihanIds([]);

      const invListLabel = (Array.isArray(tx.invoiceIds) && tx.invoiceIds.length > 0 ? tx.invoiceIds : [tx.invoiceId]).join(', ');
      const bayListLabel = (Array.isArray(tx.pembayaranIds) && tx.pembayaranIds.length > 0 ? tx.pembayaranIds : [tx.pembayaranId]).join(', ');
      const tarListLabel = (Array.isArray(tx.tabunganIds) && tx.tabunganIds.length > 0 ? tx.tabunganIds : [tx.tabunganId]).join(', ');
      const kasListLabel = (Array.isArray(tx.kasIds) && tx.kasIds.length > 0 ? tx.kasIds : [tx.kasId]).join(', ');
      const splitCount = Array.isArray(tx.allocations) ? tx.allocations.length : 1;

      Swal.fire({
        icon: 'success',
        title: 'Pembayaran via Tabungan Berhasil!',
        html: `
          <div class="text-left text-sm space-y-2">
            <p>ID Invoice: <b class="font-mono text-emerald-700 text-xs">${invListLabel}</b></p>
            <p>ID Pembayaran: <b class="font-mono text-slate-700 text-xs">${bayListLabel}</b></p>
            <p>ID Penarikan Tabungan: <b class="font-mono text-slate-700 text-xs">${tarListLabel}</b></p>
            <p>ID Kas Masuk: <b class="font-mono text-slate-700 text-xs">${kasListLabel}</b></p>
            <p>Siswa: <b>${tx.namaSiswa}</b></p>
            <p>Nominal Dibayar: <b class="text-emerald-700">Rp ${Number(tx.nominal).toLocaleString('id-ID')}</b> (TABUNGAN${splitCount > 1 ? ` • ${splitCount} Tagihan Terpisah` : ''})</p>
            <p>Sisa Saldo Tabungan: <b class="text-indigo-700">Rp ${Number(tx.saldoTabunganSesudah).toLocaleString('id-ID')}</b></p>
            <div class="p-2.5 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-800">
              ✓ Tersimpan terpisah (${splitCount} baris per sheet) &amp; tersinkron di 5 sheet: <b>TABUNGAN (TARIK)</b>, <b>KAS (MASUK)</b>, <b>TAGIHAN</b>, <b>PEMBAYARAN</b>, dan <b>INVOICE</b>.
            </div>
          </div>
        `,
        confirmButtonText: 'Cetak Kwitansi',
        showCancelButton: true,
        cancelButtonText: 'Selesai',
        confirmButtonColor: '#059669',
        cancelButtonColor: '#64748b'
      }).then(result => {
        if (result.isConfirmed && onPrintInvoice) {
          onPrintInvoice(tx.invoiceId);
        }
      });
    } catch (err: any) {
      setPayIdempotencyKey(`PAY_${Date.now()}_${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
      Swal.fire({
        icon: 'error',
        title: 'Koneksi Gagal',
        text: err?.message || 'Tidak dapat menghubungi backend / Google Spreadsheet. Tidak ada perubahan yang disimpan.'
      });
    } finally {
      setIsSubmittingPay(false);
    }
  };

  // Generate Multi-Bulan logic
  const handleGenerateTagihan = async (e: React.FormEvent) => {
    e.preventDefault();
    const { tahunAjaranId, semesterId, tanggalTagihan, diskon, denda, petugasId, biayaId, selectedBulanList } = genFormData;

    // Determine target biaya
    let targetBiaya = biayaList;
    if (biayaId) {
      targetBiaya = targetBiaya.filter(b => b.id === biayaId || b.biayaId === biayaId);
    }

    if (targetBiaya.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Biaya Belum Dipilih',
        text: 'Silakan pilih pos biaya yang akan diterbitkan tagihannya.'
      });
      return;
    }

    const selectedBiayaObj = targetBiaya[0];
    const biayaPeriodeRaw = String(selectedBiayaObj?.periode || (selectedBiayaObj as any)?.Periode || 'Bulanan').trim();
    const isBulanan = !biayaPeriodeRaw || biayaPeriodeRaw.toLowerCase() === 'bulanan';
    const isSekaliPerJenjang = isOncePerJenjangBiaya(selectedBiayaObj) || biayaPeriodeRaw.toLowerCase().includes('jenjang');
    const isTahunan = biayaPeriodeRaw.toLowerCase() === 'tahunan';
    const isBayarSekali = biayaPeriodeRaw.toLowerCase().includes('sekali');
    const isTigaTahun = biayaPeriodeRaw.toLowerCase().includes('tiga') || biayaPeriodeRaw.toLowerCase().includes('3');

    // Build period list
    let periods: string[] = [];
    if (isBulanan) {
      if (!selectedBulanList || selectedBulanList.length === 0) {
        Swal.fire({
          icon: 'warning',
          title: 'Bulan Belum Dipilih',
          text: 'Silakan pilih minimal satu bulan untuk pembuatan tagihan bulanan.'
        });
        return;
      }
      periods = selectedBulanList;
    } else if (isSekaliPerJenjang) {
      periods = ['Sekali per Jenjang'];
    } else if (isTahunan) {
      periods = [`TA ${tahunAjaranId}`];
    } else if (isBayarSekali) {
      periods = ['Bayar Sekali'];
    } else if (isTigaTahun) {
      periods = [`3 Tahun (${tahunAjaranId})`];
    } else {
      periods = [biayaPeriodeRaw];
    }

    // Determine target students sesuai kriteria mode (Per Kelas, Per Siswa, PIP, KJP PLUS, Per Status)
    const targetStudents = filteredStudentsForGen;

    if (targetStudents.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Siswa Tidak Ditemukan',
        text: 'Tidak ada siswa yang cocok dengan filter kriteria penerima tagihan terpilih.'
      });
      return;
    }

    const newTagihanRows: KeuanganTagihan[] = [];
    const workingTagihanPool: any[] = [...tagihanList];
    const nowStr = new Date().toISOString();
    const baseTglTagihan = tanggalTagihan || nowStr.slice(0, 10);

    periods.forEach(p => {
      targetStudents.forEach(st => {
        targetBiaya.forEach(b => {
          // Pastikan siswa sesuai target kelas/jenjang Pos Biaya
          if (!isStudentEligibleForBiaya(st, b)) {
            return;
          }

          // Validasi anti-duplikasi (mendukung 1x per jenjang untuk Buku Rapor Paket A/B/C vs periode reguler)
          if (hasStudentAlreadyBilledBiaya(workingTagihanPool, st, b, p)) {
            return;
          }

          const rawNominal = Number(b.nominal) || 0;
          const netDiskon = Number(diskon) || 0;
          const netDenda = Number(denda) || 0;
          const totalTagihan = Math.max(0, rawNominal - netDiskon + netDenda);
          const stNopdkt = st.nopdkt || st.noPdkt || st.NoPDKT || st.nis || st.NIS || st.idNumber || (st.id && !String(st.id).startsWith('SIS_') ? st.id : '');
          const tagihanId = generateStructuredTagihanId(baseTglTagihan, stNopdkt, workingTagihanPool);
          const resolvedDueDate = /^\d{4}-\d{2}$/.test(p) ? `${p}-10` : baseTglTagihan;

          const newRow: KeuanganTagihan = {
            id: tagihanId,
            tagihanId,
            invoiceId: '-',
            siswaId: st.id,
            nopdkt: stNopdkt || st.nopdkt || st.nis || '',
            namaSiswa: st.name,
            nis: st.nis || st.nisn || '-',
            kelasId: st.class || 'Kelas 4',
            kelasNama: st.class || 'Kelas 4',
            kodeBiaya: b.kodeBiaya || b.biayaId || b.id,
            biayaId: b.biayaId || b.id,
            namaBiaya: b.namaBiaya || b.nama,
            tahunAjaranId: tahunAjaranId || activeCurrentTA,
            semesterId: semesterId || (p.endsWith('-01') || p.endsWith('-02') || p.endsWith('-03') || p.endsWith('-04') || p.endsWith('-05') || p.endsWith('-06') ? 'Genap' : 'Ganjil'),
            tanggalTagihan: baseTglTagihan,
            tanggalJatuhTempo: resolvedDueDate,
            jatuhTempo: resolvedDueDate,
            nominal: totalTagihan,
            nominalAsli: rawNominal,
            diskon: netDiskon,
            denda: netDenda,
            totalTagihan,
            totalBayar: 0,
            paidAmount: 0,
            sisaTagihan: totalTagihan,
            periode: p,
            status: 'BELUM',
            keterangan: isBukuRaporBiaya(b) ? cleanKeterangan(`Tagihan ${b.namaBiaya || b.nama}`) : '',
            petugasId: petugasId || 'Admin / Kasir Keuangan',
            createdAt: nowStr,
            updatedAt: nowStr,
          };

          newTagihanRows.push(newRow);
          workingTagihanPool.push(newRow);
        });
      });
    });

    if (newTagihanRows.length === 0) {
      Swal.fire({
        icon: 'info',
        title: 'Tagihan Sudah Ada',
        text: isBukuRaporBiaya(selectedBiayaObj)
          ? 'Seluruh siswa target di jenjang ini sudah memiliki tagihan Buku Rapor untuk jenjangnya saat ini (1x per jenjang).'
          : 'Semua tagihan untuk kombinasi siswa, biaya, dan periode ini sudah pernah dibuat sebelumnya.'
      });
      return;
    }

    const allTagihanNew = [...tagihanList, ...newTagihanRows];
    saveTagihanToDb(allTagihanNew);

    setIsGenerateModalOpen(false);

    Swal.fire({
      title: 'Menyimpan Tagihan ke Google Spreadsheet...',
      html: `Menerbitkan <b>${newTagihanRows.length}</b> tagihan baru...<br><span class="text-xs text-slate-500">Menyinkronkan data langsung ke sheet TAGIHAN...</span>`,
      allowOutsideClick: false,
      didOpen: () => {
        Swal.showLoading();
      }
    });

    let syncSuccess = false;

    // Push new tagihan to Google Spreadsheet via backend API
    try {
      const res = await fetch('/api/keuangan/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'TAGIHAN',
          records: newTagihanRows.map(formatTagihanForSheet),
          fullList: allTagihanNew.map(formatTagihanForSheet)
        })
      });
      const parsed = await parseJsonResponseSafe(res);
      if (parsed.isJson && parsed.json?.success) {
        syncSuccess = true;
      }
    } catch (e) {
      console.warn('Sync TAGIHAN via backend error:', e);
    }

    // Push new tagihan to Google Apps Script Sheet
    const scriptUrl = getActiveGasUrl();
    if (isValidGasUrl(scriptUrl)) {
      fetchFromGAS(scriptUrl, {
        action: 'syncData',
        table: 'TAGIHAN',
        data: allTagihanNew.map(formatTagihanForSheet),
        spreadsheetId: settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId
      }).catch(err => console.warn('Sync TAGIHAN generate error:', err));
    }

    if (syncSuccess) {
      await syncCoreSpreadsheetData({ force: true }).catch(() => {});
    } else {
      fetch('/api/keuangan/sync-buku-kas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spreadsheetId: settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId })
      })
        .then((r) => (r.ok ? syncCoreSpreadsheetData({ force: true }).catch(() => {}) : null))
        .catch(() => {});
    }

    window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'TAGIHAN_GENERATE', count: newTagihanRows.length } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_tagihan' } }));
    window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'TAGIHAN' } }));
    if (onRefreshAll) onRefreshAll();

    Swal.fire({
      icon: 'success',
      title: syncSuccess ? 'Tagihan & Kas Keluar Tersimpan!' : 'Tagihan Berhasil Dibuat!',
      text: `Berhasil menerbitkan ${newTagihanRows.length} data tagihan baru dan otomatis membukukannya sebagai Kas Keluar pada Buku Kas Umum.`,
      timer: 2500,
      showConfirmButton: false,
    });
  };

  // Generate Tagihan Buku Rapor Per Jenjang (Paket A / B / C — 1x Tiap Jenjang, Naik Jenjang Otomatis Ditagihkan)
  const handleGenerateRaporPaketBatch = async () => {
    const rawBiaya = db.get<KeuanganBiaya>('keuangan_biaya') || db.get<any>('BIAYA') || biayaList || [];
    const ensuredBiaya = ensureRaporPerJenjangInBiayaList(rawBiaya);
    const today = new Date().toISOString().slice(0, 10);

    const batch = buildMissingRaporTagihanBatch({
      students: allStudents,
      tagihanList,
      biayaList: ensuredBiaya.updatedList,
      tahunAjaranId: activeCurrentTA,
      semesterId: 'Ganjil',
      tanggalTagihan: today,
      jatuhTempo: today,
      petugasId: 'Admin / Kasir Keuangan',
      onlyActive: true,
      filterKelas: filterKelas || '',
    });

    if (batch.newTagihanRows.length === 0) {
      if (ensuredBiaya.changed) {
        db.set('keuangan_biaya', ensuredBiaya.updatedList);
        db.set('BIAYA', ensuredBiaya.updatedList);
        setBiayaVersion(v => v + 1);
        const scriptUrl = getActiveGasUrl();
        if (isValidGasUrl(scriptUrl)) {
          await fetchFromGAS(scriptUrl, {
            action: 'syncData',
            table: 'BIAYA',
            data: ensuredBiaya.updatedList.map(formatBiayaForSheet),
            spreadsheetId: settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId,
          }).catch(() => {});
        }
      }
      Swal.fire({
        icon: 'info',
        title: 'Semua Siswa Aktif Sudah Memiliki Rapor',
        html: `
          <div class="text-left text-xs text-slate-600 space-y-2">
            <p>Seluruh siswa aktif${filterKelas ? ` pada rombel <b>${formatClassLabel(filterKelas)}</b>` : ''} telah memiliki tagihan Buku Rapor pada jenjangnya masing-masing (Paket A / Paket B / Paket C).</p>
            <p class="text-[11px] text-slate-500">• Sudah punya Rapor di jenjang saat ini: <b>${batch.skippedAlreadyHasCurrentJenjang} siswa</b></p>
            ${ensuredBiaya.changed ? `<p class="text-emerald-700 font-bold">✓ Pos Master Biaya Rapor Paket A, B, dan C juga telah disinkronkan.</p>` : ''}
          </div>
        `,
        confirmButtonColor: '#059669',
      });
      return;
    }

    const totalNominal = batch.newTagihanRows.reduce((s, t) => s + (Number(t.totalTagihan) || 0), 0);
    const upgradedListHtml = batch.candidates
      .filter(c => c.isUpgradedFromLowerJenjang)
      .slice(0, 12)
      .map(
        c =>
          `<li class="flex items-center justify-between gap-2 py-0.5 border-b border-slate-100 last:border-0">
            <span class="font-bold text-slate-800 truncate">${c.student.name} (${c.student.class || '-'})</span>
            <span class="text-[10px] font-mono bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded shrink-0">Naik → ${c.jenjang}</span>
          </li>`
      )
      .join('');

    const confirmRes = await Swal.fire({
      title: 'Terbitkan Tagihan Buku Rapor (Paket A/B/C)',
      html: `
        <div class="text-left text-xs space-y-3">
          <p class="text-slate-600">
            Setiap siswa ditagih <b>1 kali per jenjang</b> (Paket A, Paket B, atau Paket C). Siswa yang naik dari Paket A → B atau Paket B → C akan otomatis dibuatkan tagihan rapor jenjang barunya.
          </p>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="p-2 rounded-xl bg-sky-50 border border-sky-200">
              <div class="text-[10px] font-bold text-sky-700">Paket A</div>
              <div class="text-base font-black text-sky-900">${batch.byJenjang['Paket A']}</div>
            </div>
            <div class="p-2 rounded-xl bg-indigo-50 border border-indigo-200">
              <div class="text-[10px] font-bold text-indigo-700">Paket B</div>
              <div class="text-base font-black text-indigo-900">${batch.byJenjang['Paket B']}</div>
            </div>
            <div class="p-2 rounded-xl bg-purple-50 border border-purple-200">
              <div class="text-[10px] font-bold text-purple-700">Paket C</div>
              <div class="text-base font-black text-purple-900">${batch.byJenjang['Paket C']}</div>
            </div>
          </div>
          <div class="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1 text-emerald-900">
            <div class="flex justify-between">
              <span>Total Tagihan Baru:</span>
              <b>${batch.newTagihanRows.length} siswa (${fmtRp(totalNominal)})</b>
            </div>
            <div class="flex justify-between text-[11px] text-emerald-700">
              <span>Siswa Naik Jenjang (A→B / B→C):</span>
              <b>${batch.upgradedCount} siswa</b>
            </div>
            <div class="flex justify-between text-[11px] text-slate-600">
              <span>Sudah Ada Rapor di Jenjang Ini (Dilewati):</span>
              <b>${batch.skippedAlreadyHasCurrentJenjang} siswa</b>
            </div>
          </div>
          ${
            upgradedListHtml
              ? `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 max-h-36 overflow-y-auto">
                  <div class="text-[10px] font-black uppercase text-slate-500 mb-1">Siswa Naik Jenjang yang Ditagihkan:</div>
                  <ul class="space-y-0.5">${upgradedListHtml}</ul>
                </div>`
              : ''
          }
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#4f46e5',
      cancelButtonColor: '#64748b',
      confirmButtonText: `Ya, Terbitkan ${batch.newTagihanRows.length} Tagihan`,
      cancelButtonText: 'Batal',
    });

    if (!confirmRes.isConfirmed) return;

    Swal.fire({
      title: 'Menyimpan Pos Biaya & Tagihan Rapor...',
      html: `Menerbitkan <b>${batch.newTagihanRows.length}</b> tagihan Buku Rapor & mencatat Kas Keluar otomatis...`,
      allowOutsideClick: false,
      didOpen: () => Swal.showLoading(),
    });

    const scriptUrl = getActiveGasUrl();
    const targetSsId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;

    if (ensuredBiaya.changed) {
      db.set('keuangan_biaya', ensuredBiaya.updatedList);
      db.set('BIAYA', ensuredBiaya.updatedList);
      setBiayaVersion(v => v + 1);
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_biaya' } }));
      if (isValidGasUrl(scriptUrl)) {
        await fetchFromGAS(scriptUrl, {
          action: 'syncData',
          table: 'BIAYA',
          data: ensuredBiaya.updatedList.map(formatBiayaForSheet),
          spreadsheetId: targetSsId,
        }).catch(err => console.warn('Sync BIAYA Rapor Paket error:', err));
      }
    }

    const allTagihanNew = [...tagihanList, ...batch.newTagihanRows];
    saveTagihanToDb(allTagihanNew);

    let syncSuccess = false;
    try {
      const res = await fetch('/api/keuangan/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'TAGIHAN',
          records: batch.newTagihanRows.map(formatTagihanForSheet),
          fullList: allTagihanNew.map(formatTagihanForSheet),
        }),
      });
      const parsed = await parseJsonResponseSafe(res);
      if (parsed.isJson && parsed.json?.success) {
        syncSuccess = true;
      }
    } catch (e) {
      console.warn('Sync Rapor TAGIHAN via backend error:', e);
    }

    if (isValidGasUrl(scriptUrl) && !syncSuccess) {
      await fetchFromGAS(scriptUrl, {
        action: 'syncData',
        table: 'TAGIHAN',
        data: allTagihanNew.map(formatTagihanForSheet),
        spreadsheetId: targetSsId,
      }).catch(() => {});
    }

    if (syncSuccess) {
      await syncCoreSpreadsheetData({ force: true }).catch(() => {});
    }

    window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'TAGIHAN_RAPOR_BATCH', count: batch.newTagihanRows.length } }));
    if (onRefreshAll) onRefreshAll();

    Swal.fire({
      icon: 'success',
      title: 'Tagihan Buku Rapor Diterbitkan!',
      html: `Berhasil menerbitkan <b>${batch.newTagihanRows.length}</b> tagihan Buku Rapor (Paket A: ${batch.byJenjang['Paket A']}, Paket B: ${batch.byJenjang['Paket B']}, Paket C: ${batch.byJenjang['Paket C']}) & otomatis masuk ke Kas Keluar.`,
      confirmButtonColor: '#059669',
    });
  };

  // Pull directly from Google Sheets (Sheet: TAGIHAN)
  const handlePullFromGas = async (silent = false) => {
    const gasUrl = getActiveGasUrl();
    if (!isValidGasUrl(gasUrl)) {
      if (!silent) {
        Swal.fire({
          icon: 'warning',
          title: 'URL Google Apps Script Belum Diatur',
          html: `
            <p class="text-sm text-slate-600 mb-2">URL Web App Google Apps Script belum dikonfigurasi.</p>
            <p class="text-xs text-slate-500">Silakan buka menu <b>Pengaturan Akun / Database</b> dan masukkan Web App URL Google Apps Script Anda.</p>
          `,
          confirmButtonText: 'Mengerti',
          confirmButtonColor: '#059669',
        });
      }
      return;
    }

    setIsPullingGas(true);
    setSyncFeedback(null);
    try {
      let remoteTagihan: any[] = [];
      const fastRes = await pullSpecificSheetFromGas('TAGIHAN', gasUrl);
      if (fastRes.success && Array.isArray(fastRes.data) && fastRes.data.length > 0) {
        remoteTagihan = fastRes.data;
      } else {
        const res = await pullAllSheetsFromGas(gasUrl);
        if (res.success && res.data) {
          remoteTagihan = res.data.TAGIHAN || res.data.tagihan || [];
        }
      }

      if (Array.isArray(remoteTagihan) && remoteTagihan.length > 0) {
        const converted = remoteTagihan.map((row: any, idx: number) => normalizeTagihanRow(row, idx, students));
        saveTagihanToDb(converted);
        if (!silent) {
          Swal.fire({
            icon: 'success',
            title: 'Terkoneksi ke Sheet TAGIHAN!',
            text: `Berhasil memuat ${converted.length} baris data tagihan langsung dari Google Spreadsheet.`,
            timer: 2000,
            showConfirmButton: false,
          });
        }
        setSyncFeedback({
          type: 'success',
          message: `✓ Terkoneksi ke Sheet TAGIHAN: Berhasil memuat ${converted.length} tagihan langsung dari Google Spreadsheet!`
        });
      } else {
        if (!silent) {
          Swal.fire({
            icon: 'info',
            title: 'Sheet Kosong',
            text: 'Sheet TAGIHAN pada Google Spreadsheet belum memiliki data baris tagihan.',
            confirmButtonColor: '#059669',
          });
        }
      }
    } catch (err: any) {
      if (!silent) {
        Swal.fire({
          icon: 'error',
          title: 'Kendala Jaringan',
          text: 'Terjadi kendala saat menarik data dari Google Sheets: ' + (err.message || String(err)),
          confirmButtonColor: '#059669',
        });
      }
    } finally {
      setIsPullingGas(false);
    }
  };

  const handleDeleteTagihan = (id: string, itemData?: KeuanganTagihan) => {
    const rawTarget = itemData?.tagihanId || itemData?.id || id || '';
    const targetId = String(rawTarget).trim().toUpperCase();
    const labelSiswa = itemData?.namaSiswa ? `untuk siswa "${itemData.namaSiswa}" (${itemData.namaBiaya || 'Biaya'})` : `ID "${rawTarget}"`;

    Swal.fire({
      title: 'Hapus Tagihan?',
      html: `Apakah Anda yakin ingin menghapus data tagihan <b>${labelSiswa}</b>?<br><span class="text-xs text-rose-600 font-semibold">Tindakan ini akan menghapus tagihan beserta Kas Keluar terkait dari Google Sheet.</span>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus Tagihan',
      cancelButtonText: 'Batal'
    }).then(async (result) => {
      if (result.isConfirmed) {
        const updated = tagihanList.filter(t => {
          const tid = String(t.tagihanId || t.id || '').trim().toUpperCase();
          return tid !== targetId;
        });
        saveTagihanToDb(updated);
        setSelectedTagihanIds(prev => prev.filter(x => String(x).trim().toUpperCase() !== targetId));

        let syncedBackend = false;
        try {
          const res = await fetch('/api/keuangan/transaksi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'TAGIHAN',
              replaceFullList: true,
              fullList: updated.map(formatTagihanForSheet)
            })
          });
          const parsed = await parseJsonResponseSafe(res);
          syncedBackend = res.ok && parsed.isJson && !!parsed.json?.success;
        } catch (err) {
          console.warn('Sync TAGIHAN delete via backend error:', err);
        }

        if (!syncedBackend) {
          const scriptUrl = getActiveGasUrl();
          if (isValidGasUrl(scriptUrl)) {
            fetchFromGAS(scriptUrl, {
              action: 'syncData',
              table: 'TAGIHAN',
              data: updated.map(formatTagihanForSheet),
              spreadsheetId: settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId
            }).catch(err => console.warn('Sync TAGIHAN delete error:', err));
          }
        } else {
          await syncCoreSpreadsheetData({ force: true }).catch(() => {});
        }

        Swal.fire({
          icon: 'success',
          title: 'Terhapus!',
          text: 'Data tagihan dan Kas Keluar terkait berhasil dihapus.',
          timer: 1500,
          showConfirmButton: false
        });
      }
    });
  };

  const handleDeleteBatchTagihan = () => {
    if (selectedTagihanIds.length === 0) return;
    const count = selectedTagihanIds.length;
    const targetSet = new Set(selectedTagihanIds.map(x => String(x).trim().toUpperCase()));

    Swal.fire({
      title: `Hapus ${count} Tagihan Terpilih?`,
      html: `Apakah Anda yakin ingin menghapus <b>${count} tagihan terpilih</b>?<br><span class="text-xs text-rose-600 font-semibold">Tagihan yang dihapus akan dibersihkan beserta Kas Keluar terkait dari Google Sheet.</span>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: `Ya, Hapus ${count} Tagihan`,
      cancelButtonText: 'Batal'
    }).then(async (result) => {
      if (result.isConfirmed) {
        const updated = tagihanList.filter(t => {
          const tid = String(t.tagihanId || t.id || '').trim().toUpperCase();
          return !targetSet.has(tid);
        });
        saveTagihanToDb(updated);
        setSelectedTagihanIds([]);

        let syncedBackend = false;
        try {
          const res = await fetch('/api/keuangan/transaksi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'TAGIHAN',
              replaceFullList: true,
              fullList: updated.map(formatTagihanForSheet)
            })
          });
          const parsed = await parseJsonResponseSafe(res);
          syncedBackend = res.ok && parsed.isJson && !!parsed.json?.success;
        } catch (err) {
          console.warn('Sync TAGIHAN batch delete via backend error:', err);
        }

        if (!syncedBackend) {
          const scriptUrl = getActiveGasUrl();
          if (isValidGasUrl(scriptUrl)) {
            fetchFromGAS(scriptUrl, {
              action: 'syncData',
              table: 'TAGIHAN',
              data: updated.map(formatTagihanForSheet),
              spreadsheetId: settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId
            }).catch(err => console.warn('Sync TAGIHAN batch delete error:', err));
          }
        } else {
          await syncCoreSpreadsheetData({ force: true }).catch(() => {});
        }

        Swal.fire({
          icon: 'success',
          title: 'Terhapus!',
          text: `${count} tagihan terpilih dan Kas Keluar terkait berhasil dihapus.`,
          timer: 1500,
          showConfirmButton: false
        });
      }
    });
  };

  const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

  // Bersihkan tagihan lokal tambahan & tarik murni dari Google Sheets TAGIHAN
  const handleResetToRealSheetData = () => {
    Swal.fire({
      title: 'Tarik Ulang dari Google Spreadsheet?',
      html: `Sistem akan menyinkronkan data tagihan langsung dari <b>Sheet TAGIHAN</b> pada spreadsheet resmi.<br><span class="text-xs text-slate-500">Data tagihan lokal akan diperbarui sesuai sheet terkini.</span>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#059669',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Tarik dari Spreadsheet',
      cancelButtonText: 'Batal'
    }).then((result) => {
      if (result.isConfirmed) {
        handlePullFromGas(true);
      }
    });
  };

  const handleExportExcel = () => {
    if (filteredTagihan.length === 0) {
      Swal.fire({
        icon: 'info',
        title: 'Data Kosong',
        text: 'Tidak ada data tagihan untuk diekspor.'
      });
      return;
    }
    const rows = filteredTagihan.map((t, idx) => ({
      No: idx + 1,
      TagihanID: t.tagihanId || t.id,
      nopdkt: t.nopdkt || t.siswaId || '-',
      NamaSiswa: t.namaSiswa,
      Kelas: t.kelasNama || t.kelasId || '-',
      KodeBiaya: t.kodeBiaya || t.biayaId || '-',
      NamaBiaya: t.namaBiaya,
      TahunAjaran: t.tahunAjaranId || '2023/2024',
      Semester: t.semesterId || 'Ganjil',
      TanggalTagihan: t.tanggalTagihan || t.createdAt?.slice(0, 10) || '-',
      JatuhTempo: t.jatuhTempo || t.tanggalJatuhTempo || '-',
      Nominal: t.nominalAsli || t.nominal,
      Diskon: t.diskon || 0,
      TotalTagihan: t.totalTagihan || t.nominalAsli || t.nominal,
      TanggalBayar: t.tanggalBayar || t.paidAt || (t.status === 'LUNAS' ? (t.tanggalTagihan || '-') : '-'),
      TotalBayar: t.totalBayar || t.paidAmount || 0,
      SisaTagihan: t.sisaTagihan ?? Math.max(0, (t.totalTagihan || t.nominal) - (t.paidAmount || 0)),
      Status: t.status,
      Keterangan: t.keterangan || '-'
    }));
    exportToExcel(rows, `Data_Tagihan_Sheet_TAGIHAN_${new Date().toISOString().slice(0, 10)}.xlsx`, 'TAGIHAN');
  };

  const hasActiveFilter = Boolean(
    searchTerm || 
    filterKelas || 
    (filterTahunAjaran && filterTahunAjaran !== 'SEMUA') || 
    (filterSemester && filterSemester !== 'SEMUA') || 
    filterStatus
  );

  const openTagihanList = tagihanList.filter(t => String(t.status || '').toUpperCase() !== 'LUNAS' && !(Number(t.sisaTagihan) <= 0 && Number(t.totalBayar || t.paidAmount || 0) > 0));
  const totalTagihanCount = openTagihanList.length;
  const totalTerbayarNominal = tagihanList.reduce((acc, t) => acc + (Number(t.totalBayar || t.paidAmount) || 0), 0);
  const totalSisaTunggakan = tagihanList
    .filter(t => t.status !== 'LUNAS' && Number(t.sisaTagihan) > 0)
    .reduce((acc, t) => acc + (Number(t.sisaTagihan) || 0), 0);
  const totalBrutoNominal = openTagihanList.reduce((acc, t) => acc + (Number(t.totalTagihan || t.nominalAsli || t.nominal) || 0), 0);

  return (
    <div className="space-y-5 animate-in fade-in">
      {/* Top Header & Actions */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <CreditCard size={20} className="text-emerald-600" />
              Tagihan Siswa
            </h2>
            <span className="text-[11px] bg-emerald-50 text-emerald-800 font-bold px-2.5 py-1 rounded-full border border-emerald-200 flex items-center gap-1.5 font-mono">
              <CreditCard size={12} />
              <span>Data Tagihan ({tagihanList.length.toLocaleString('id-ID')} data • {fmtRp(totalBrutoNominal)})</span>
            </span>
          </div>
          
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={async () => {
              try {
                const targetSsId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
                const result = await fetchSheetDataWithGvizFallback('TAGIHAN', targetSsId, {
                  force: true,
                  scriptUrl: getActiveGasUrl(),
                });
                if (Array.isArray(result.data) && result.data.length > 0) {
                  const allStudents = students && students.length > 0 ? students : (db.get<any>('students') || db.get<any>('siswa') || []);
                  const normalized = result.data.map((r: any, idx: number) => normalizeTagihanRow(r, idx, allStudents));
                  const deduped = deduplicateTagihanList(normalized);
                  db.set('keuangan_tagihan', deduped, { skipPush: true });
                  db.set('TAGIHAN', deduped, { skipPush: true });
                  setTagihanList(deduped);
                  Swal.fire({ icon: 'success', title: 'Sinkronisasi Berhasil', text: `Berhasil memuat ${deduped.length} data tagihan dari Google Spreadsheet.` });
                } else {
                  Swal.fire({ icon: 'info', title: 'Data Kosong', text: 'Tidak ada data di Sheet TAGIHAN.' });
                }
              } catch (err: any) {
                Swal.fire({ icon: 'error', title: 'Gagal Menarik Data', text: err?.message || 'Koneksi bermasalah' });
              }
            }}
            className="px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            title="Tarik data tagihan dari Google Spreadsheet"
          >
            <RefreshCw size={14} />
            <span>Tarik dari Sheet</span>
          </button>

          <button
            type="button"
            onClick={() => setIsImportModalOpen(true)}
            className="px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            title="Impor tagihan dari Excel / TSV"
          >
            <FileSpreadsheet size={14} />
            <span>Impor Data</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
            title="Ekspor data tagihan ke file Excel"
          >
            <Download size={14} />
            <span>Ekspor Excel</span>
          </button>

          {selectedTagihanIds.length > 0 && (
            <>
              <button
                onClick={handleOpenMultiPay}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1.5 active:scale-95 cursor-pointer"
              >
                <CreditCard size={15} />
                <span>Bayar {selectedTagihanIds.length} Terpilih</span>
              </button>
              <button
                onClick={handleDeleteBatchTagihan}
                className="px-3.5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1.5 active:scale-95 cursor-pointer"
                title="Hapus semua tagihan yang dicentang"
              >
                <Trash2 size={15} />
                <span>Hapus {selectedTagihanIds.length} Terpilih</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setIsGeneratePembayaranOpen(true)}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1.5 active:scale-95 cursor-pointer"
            title="Generate dan proses pembayaran massal via Saldo Tabungan per kelas & tanggal"
          >
            <Sparkles size={15} />
            <span>Generate Pembayaran</span>
          </button>

          <button
            type="button"
            onClick={handleGenerateRaporPaketBatch}
            className="px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1.5 active:scale-95 cursor-pointer"
            title="Cek & terbitkan tagihan Buku Rapor Paket A / B / C (1x per jenjang, siswa naik jenjang otomatis ditagihkan)"
          >
            <BookOpen size={15} />
            <span>Tagihan Rapor (Paket A/B/C)</span>
          </button>

          <button
            onClick={() => setIsGenerateModalOpen(true)}
            className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1.5 active:scale-95 cursor-pointer"
          >
            <Plus size={15} />
            <span>Generate Tagihan Multi-Bulan</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Tagihan */}
        <div className="bg-white p-4.5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              {hasActiveFilter ? 'Tagihan Terfilter' : 'Total Tagihan'}
            </span>
            <div className="text-2xl font-black text-slate-900 font-mono">
              {(hasActiveFilter ? filteredTagihan.length : totalTagihanCount).toLocaleString('id-ID')}
            </div>
            <p className="text-[11px] text-slate-500">
              {hasActiveFilter ? `dari ${totalTagihanCount} total tagihan` : 'Berkas Tagihan Terdaftar'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">
            <CreditCard size={20} />
          </div>
        </div>

        {/* Card 2: Terbayar Masuk */}
        <div className="bg-white p-4.5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block">
              Terbayar Masuk
            </span>
            <div className="text-2xl font-black text-emerald-700 font-mono">
              {fmtRp(hasActiveFilter ? filteredTagihan.reduce((acc, t) => acc + (Number(t.totalBayar || t.paidAmount) || 0), 0) : totalTerbayarNominal)}
            </div>
            <p className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
              <Check size={13} />
              Lunas &amp; Cicilan Diterima
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
            <CheckCircle2 size={20} />
          </div>
        </div>

        {/* Card 3: Sisa Tunggakan */}
        <div className="bg-white p-4.5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider block">
              Sisa Tunggakan
            </span>
            <div className="text-2xl font-black text-rose-700 font-mono">
              {fmtRp(hasActiveFilter ? filteredTagihan.filter(t => t.status !== 'LUNAS' && Number(t.sisaTagihan) > 0).reduce((acc, t) => acc + (Number(t.sisaTagihan) || 0), 0) : totalSisaTunggakan)}
            </div>
            <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1">
              <Clock size={13} />
              Belum Terbayar Siswa
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold shrink-0">
            <AlertCircle size={20} />
          </div>
        </div>

        {/* Card 4: Akumulasi Tagihan */}
        <div className="bg-white p-4.5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider block">
              Akumulasi Tagihan
            </span>
            <div className="text-2xl font-black text-amber-700 font-mono">
              {fmtRp(hasActiveFilter ? filteredTagihan.reduce((acc, t) => acc + (Number(t.totalTagihan || t.nominalAsli || t.nominal) || 0), 0) : totalBrutoNominal)}
            </div>
            <p className="text-[11px] text-amber-600 font-medium truncate max-w-[180px]">
              Nilai Bruto Tagihan
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold shrink-0">
            <DollarSign size={20} />
          </div>
        </div>
      </div>


      {/* Sync / Action Feedback Banner */}
      {syncFeedback && (
        <div className={`p-4 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 animate-in fade-in ${
          syncFeedback.type === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
            : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}>
          <div className="flex items-center gap-2">
            {syncFeedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{syncFeedback.message}</span>
          </div>
          <button onClick={() => setSyncFeedback(null)} className="text-slate-400 hover:text-slate-700">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[180px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari siswa, NIS, TagihanID..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
            {searchTerm && (
              <button
                onClick={() => {
                  setSearchTerm('');
                  setCurrentPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <select
            value={filterKelas}
            onChange={(e) => {
              setFilterKelas(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="">Semua Rombel</option>
            {availableClasses.map(c => (
              <option key={c} value={c}>{formatClassLabel(c)}</option>
            ))}
          </select>

          {/* Smart Filter Tahun Ajaran */}
          <select
            value={filterTahunAjaran}
            onChange={(e) => {
              setFilterTahunAjaran(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="SEMUA">Semua TA</option>
            {availableAcademicYears.map(ta => (
              <option key={ta} value={ta}>TA {ta}</option>
            ))}
          </select>

          {/* Smart Filter Semester */}
          <select
            value={filterSemester}
            onChange={(e) => {
              setFilterSemester(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="SEMUA">Semua Semester</option>
            <option value="1">Sem 1 (Ganjil)</option>
            <option value="2">Sem 2 (Genap)</option>
          </select>

          <select
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="">Semua Status</option>
            <option value="BELUM">Belum Lunas</option>
            <option value="SEBAGIAN">Sebagian (Cicilan)</option>
          </select>

          {hasActiveFilter && (
            <button
              onClick={() => {
                setSearchTerm('');
                setFilterKelas('');
                setFilterTahunAjaran('SEMUA');
                setFilterSemester('SEMUA');
                setFilterStatus('');
                setCurrentPage(1);
              }}
              className="px-2.5 py-1.5 text-xs text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl font-bold transition flex items-center gap-1 cursor-pointer"
              title="Reset Semua Filter"
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 self-center shrink-0">
          {tagihanSaldoSummary && (
            <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
              Ada Saldo: <b className="text-emerald-700">{tagihanSaldoSummary.withSaldo}</b> • Tanpa Saldo (Akhir): <b className="text-rose-600">{tagihanSaldoSummary.withoutSaldo}</b>
            </span>
          )}
          <span className="text-[11px] font-bold text-slate-500">
            {filteredTagihan.length} Baris Tagihan
          </span>
        </div>
      </div>

      {/* Table Sesuai Skema Sheet TAGIHAN */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[1200px]">
            <thead className="bg-slate-50/90 text-slate-600 uppercase font-black text-[10px] border-b border-slate-200 tracking-wider">
              <tr>
                <th className="p-3.5 pl-4 w-12 text-center">
                  <button onClick={handleToggleSelectAll} className="text-slate-500 hover:text-emerald-600">
                    {selectedTagihanIds.length > 0 && selectedTagihanIds.length === filteredTagihan.length ? (
                      <CheckSquare size={16} className="text-emerald-600" />
                    ) : (
                      <Square size={16} />
                    )}
                  </button>
                </th>
                <th className="p-3.5 min-w-[200px]">Nama Siswa</th>
                <th className="p-3.5 w-24 whitespace-nowrap">Kelas</th>
                <th className="p-3.5 min-w-[180px]">Pos Biaya (BiayaID)</th>
                <th className="p-3.5 w-28 text-center whitespace-nowrap">TA / Semester</th>
                <th className="p-3.5 w-32 text-right whitespace-nowrap">Total Tagihan</th>
                <th className="p-3.5 w-32 text-right whitespace-nowrap">Total Bayar</th>
                <th className="p-3.5 w-32 text-right whitespace-nowrap">Sisa Tagihan</th>
                <th className="p-3.5 w-28 text-center whitespace-nowrap">Status</th>
                <th className="p-3.5 pr-4 w-32 text-center whitespace-nowrap">Aksi Kasir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredTagihan.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-12 text-center text-slate-400 space-y-3">
                    <CreditCard size={36} className="mx-auto text-slate-300" />
                    <p className="font-bold text-slate-700 text-sm">Belum Ada Data Tagihan Aktif</p>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      Gunakan tombol impor file atau klik "+ Buat Tagihan Baru" untuk membuat tagihan biaya belajar siswa.
                    </p>
                    <div className="flex items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setIsImportModalOpen(true)}
                        className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                      >
                        <FileSpreadsheet size={14} />
                        <span>Impor File Tagihan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsGenerateModalOpen(true)}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                      >
                        <span>+ Buat Tagihan Baru</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedTagihan.map((t, idx) => {
                  const isSelected = selectedTagihanIds.includes(t.id);
                  const isLunas = t.status === 'LUNAS';
                  const isSebagian = t.status === 'SEBAGIAN';
                  const totTagihan = t.totalTagihan || t.nominalAsli || t.nominal || 0;
                  let totBayar = t.totalBayar ?? t.paidAmount ?? 0;
                  if (isLunas && totBayar === 0 && totTagihan > 0) {
                    totBayar = totTagihan;
                  }
                  const sisa = isLunas ? 0 : (t.sisaTagihan ?? Math.max(0, totTagihan - totBayar));

                  return (
                    <tr key={`${t.id || t.tagihanId || 'tag'}_${idx}`} className={`hover:bg-slate-50/80 transition ${isSelected ? 'bg-emerald-50/40' : ''}`}>
                      <td className="p-3.5 pl-4 text-center">
                        <button onClick={() => handleToggleSelectRow(t.id)} className="text-slate-400 hover:text-emerald-600">
                          {isSelected ? <CheckSquare size={16} className="text-emerald-600" /> : <Square size={16} />}
                        </button>
                      </td>
                  
                      <td className="p-3.5">
                        {(() => {
                          const matchedSt = studentTabunganSaldoLookup.resolveStudent({
                            siswaId: t.siswaId,
                            nopdkt: t.nopdkt,
                            nis: t.nis,
                            namaSiswa: t.namaSiswa
                          });
                          const rawPhoto = matchedSt?.fotoUrl || (matchedSt as any)?.foto || (matchedSt as any)?.photo || (matchedSt as any)?.avatar;
                          const directPhoto = rawPhoto ? getGoogleDriveDirectImageUrl(rawPhoto) : '';
                          const isKjp = isStudentKjp(matchedSt);
                          const isPip = isStudentPip(matchedSt);

                          return (
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center shadow-2xs">
                                {directPhoto ? (
                                  <img 
                                    src={directPhoto} 
                                    alt={t.namaSiswa} 
                                    className="w-full h-full object-cover" 
                                    referrerPolicy="no-referrer"
                                    onError={(e) => { (e.target as HTMLElement).style.display = 'none'; }}
                                  />
                                ) : (
                                  <span className="text-xs font-bold text-slate-500">
                                    {(t.namaSiswa || 'S').charAt(0).toUpperCase()}
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="font-black text-slate-900 text-sm flex items-center gap-1.5 truncate">
                                  <span>{t.namaSiswa}</span>
                                  {isKjp && (
                                    <span className="text-[9px] font-black bg-blue-100 text-blue-700 border border-blue-200 px-1.5 py-0.2 rounded-md shrink-0">
                                      KJP+
                                    </span>
                                  )}
                                  {isPip && (
                                    <span className="text-[9px] font-black bg-emerald-100 text-emerald-700 border border-emerald-200 px-1.5 py-0.2 rounded-md shrink-0">
                                      PIP
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  {t.nopdkt ? <strong className="text-slate-600 font-bold">{t.nopdkt}</strong> : <span className="text-slate-300">-</span>}
                                  {(() => {
                                    const rowSaldo = getQuickStudentSaldo(t, matchedSt);
                                    if (rowSaldo === null) return null;
                                    return (
                                      <span
                                        className={`font-bold ${
                                          rowSaldo >= sisa
                                            ? 'text-emerald-700'
                                            : rowSaldo > 0
                                            ? 'text-amber-700'
                                            : 'text-rose-500'
                                        }`}
                                      >
                                        • Tabungan: {fmtRp(rowSaldo)}
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-3.5 font-bold text-slate-800 whitespace-nowrap">{t.kelasNama || '-'}</td>
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900">{t.namaBiaya}</div>
                        {(() => {
                          const rawTgl = t.tanggalTagihan || t.tanggalJatuhTempo || t.jatuhTempo || (t.createdAt ? String(t.createdAt).slice(0, 10) : '');
                          const displayTgl = rawTgl ? String(rawTgl).slice(0, 10) : '';
                          return (
                            <>
                              {displayTgl && (
                                <div
                                  className="mt-0.5 flex items-center gap-1 font-mono text-[10px] font-bold text-emerald-700"
                                  title={`Tanggal Tagihan: ${displayTgl}`}
                                >
                                  <Calendar size={10} className="shrink-0" />
                                  <span>{displayTgl}</span>
                                </div>
                              )}
                              {t.keterangan && (
                                <div className="text-[10px] font-mono text-slate-500 mt-0.5 line-clamp-2" title={t.keterangan}>
                                  {t.keterangan}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td className="p-3.5 text-center font-mono text-[11px] whitespace-nowrap">
                        {(() => {
                          const info = getAcademicPeriodInfo(t.periode || t.tanggalTagihan || t.tanggalJatuhTempo || t.jatuhTempo || t.createdAt);
                          const displayTA = t.tahunAjaranId || info.academicYear;
                          const displaySem = t.semesterId || (info.semester === 'Ganjil' ? '1 (Ganjil)' : '2 (Genap)');
                          return (
                            <div>
                              <span className="font-black text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md text-[10px] inline-block">
                                {displayTA}
                              </span>
                              <div className={`text-[10px] font-bold mt-0.5 ${String(displaySem).toLowerCase().includes('1') || String(displaySem).toLowerCase().includes('ganjil') ? 'text-indigo-600' : 'text-teal-600'}`}>
                                {displaySem.startsWith('Sem') ? displaySem : `Sem ${displaySem}`}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      
                      <td className="p-3.5 text-right font-mono font-bold text-slate-700 whitespace-nowrap">
                        {fmtRp(totTagihan)}
                      </td>
                      <td className="p-3.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                        {fmtRp(totBayar)}
                      </td>
                      <td className="p-3.5 text-right font-mono font-black text-slate-900 text-sm whitespace-nowrap">
                        {fmtRp(sisa)}
                      </td>
                      <td className="p-3.5 text-center whitespace-nowrap">
                        <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] inline-flex items-center gap-1 ${
                          isLunas 
                            ? 'bg-emerald-100 text-emerald-800' 
                            : isSebagian 
                            ? 'bg-amber-100 text-amber-800' 
                            : 'bg-rose-100 text-rose-800'
                        }`}>
                          {isLunas ? 'LUNAS' : isSebagian ? 'SEBAGIAN' : 'BELUM'}
                        </span>
                      </td>
                      <td className="p-3.5 pr-4 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          {!isLunas && (
                            <button
                              onClick={() => handleOpenSinglePay(t)}
                              className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-black text-[11px] transition flex items-center gap-1 active:scale-95 shadow-xs whitespace-nowrap"
                            >
                              <span>Bayar</span>
                            </button>
                          )}
                          <button
                            onClick={() => handleDeleteTagihan(t.id || t.tagihanId, t)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                            title="Hapus Tagihan"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredTagihan.length > 0 && (
          <div className="p-3.5 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600 font-medium">
            <div className="flex items-center gap-2">
              <span>Tampilkan:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none"
              >
                <option value={10}>10 baris</option>
                <option value={25}>25 baris</option>
                <option value={50}>50 baris</option>
                <option value={100}>100 baris</option>
                <option value={250}>250 baris</option>
                <option value={500}>500 baris</option>
                <option value={100000}>Tampilkan Semua ({filteredTagihan.length} data)</option>
              </select>
              <span className="text-slate-400">|</span>
              <span>
                Menampilkan <b>{Math.min((currentPage - 1) * pageSize + 1, filteredTagihan.length)}</b> - <b>{Math.min(currentPage * pageSize, filteredTagihan.length)}</b> dari <b>{filteredTagihan.length}</b> total tagihan
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title="Halaman Sebelumnya"
              >
                <ChevronLeft size={16} />
              </button>

              <span className="px-3 py-1 bg-white border border-slate-200 rounded-lg text-xs font-black text-slate-800">
                Halaman {currentPage} / {totalPages}
              </span>

              <button
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
                title="Halaman Berikutnya"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Generate Tagihan Multi-Bulan (Sesuai Alur KSL modalTagihanGenerate_) */}
      {isGenerateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl border border-slate-200 shadow-2xl p-6 sm:p-7 space-y-5 my-auto animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <CreditCard size={19} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Generate Tagihan Multi-Bulan</h3>
                  <p className="text-[11px] text-slate-500 font-medium">Buat tagihan serentak per rombel / siswa dengan proteksi anti-duplikasi</p>
                </div>
              </div>
              <button onClick={() => setIsGenerateModalOpen(false)} className="text-slate-400 hover:text-slate-700 transition">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleGenerateTagihan} className="space-y-4">
              {/* 1. Pilih Tahun Ajaran (Default ke TA Saat Ini) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">Tahun Ajaran</label>
                  <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    Default: {activeCurrentTA} (Aktif)
                  </span>
                </div>
                <select
                  value={genFormData.tahunAjaranId}
                  onChange={(e) => {
                    const newTa = e.target.value;
                    const months = getAcademicMonths(newTa);
                    setGenFormData(prev => ({
                      ...prev,
                      tahunAjaranId: newTa,
                      selectedBulanList: prev.selectedBulanList.length > 0 ? prev.selectedBulanList : [months[0]?.code || `${newTa.split('/')[0]}-07`]
                    }));
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-emerald-500 transition"
                >
                  <option value={activeCurrentTA}>{activeCurrentTA} — Tahun Ajaran Berjalan</option>
                  {['2023/2024', '2024/2025', '2025/2026', '2026/2027', '2027/2028', '2028/2029']
                    .filter(ta => ta !== activeCurrentTA)
                    .map(ta => (
                      <option key={ta} value={ta}>TA {ta}</option>
                    ))}
                </select>
              </div>

              {/* 2. Pilih Jenis Tagihan (Pos Biaya) sesuai Kelas & Kolom Periode di Sheet BIAYA */}
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <label className="block text-xs font-bold text-slate-700">Pilih Jenis Tagihan (Pos Biaya)</label>
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    <span className="text-[10px] font-medium text-slate-400 mr-1">Filter Periode:</span>
                    {(['SEMUA', 'Bulanan', 'Tahunan', 'Bayar Sekali', 'Untuk Tiga Tahun'] as const).map(pFilter => (
                      <button
                        key={pFilter}
                        type="button"
                        onClick={() => setGenFormData(prev => ({ ...prev, filterPeriodeBiaya: pFilter }))}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition whitespace-nowrap ${
                          genFormData.filterPeriodeBiaya === pFilter
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {pFilter === 'SEMUA' ? 'Semua' : pFilter}
                      </button>
                    ))}
                  </div>
                </div>

                <select
                  required
                  value={genFormData.biayaId}
                  onChange={(e) => setGenFormData(prev => ({ ...prev, biayaId: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-emerald-500 transition"
                >
                  <option value="">-- Pilih Pos Biaya ({filteredBiayaForGen.length} Biaya Tersedia) --</option>
                  {filteredBiayaForGen.map(b => {
                    const p = b.periode || (b as any).Periode || 'Bulanan';
                    const targetK = b.targetKelas || b.kelasNama || (b as any).Target_Kelas || 'Semua Kelas';
                    return (
                      <option key={b.id || b.biayaId} value={b.id || b.biayaId}>
                        {b.namaBiaya || b.nama} — {fmtRp(b.nominal)} [{p}] ({targetK})
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* 3. Multi-Bulan Selector (Muncul untuk Pos Biaya Bulanan) */}
              {(() => {
                const selectedBiaya = biayaList.find(b => b.id === genFormData.biayaId || b.biayaId === genFormData.biayaId);
                const rawPeriode = String(selectedBiaya?.periode || (selectedBiaya as any)?.Periode || '').trim().toLowerCase();
                const isBulanan = !selectedBiaya || !rawPeriode || rawPeriode === 'bulanan';
                const academicMonths = getAcademicMonths(genFormData.tahunAjaranId);

                if (!isBulanan) {
                  return (
                    <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-2xl flex items-center justify-between text-xs text-amber-900">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                        <span>
                          Pos Biaya ini berperiode <strong>{selectedBiaya?.periode || (selectedBiaya as any)?.Periode}</strong>.
                        </span>
                      </div>
                      <span className="text-[11px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-lg">
                        1 Tagihan / Siswa
                      </span>
                    </div>
                  );
                }

                return (
                  <div className="p-3.5 bg-slate-50/90 border border-slate-200 rounded-2xl space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <Calendar size={14} className="text-emerald-600" />
                        <span className="text-xs font-black text-slate-800">
                          Pilih Bulan Tagihan ({genFormData.selectedBulanList.length} Bulan Dipilih)
                        </span>
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setGenFormData(prev => ({
                            ...prev,
                            selectedBulanList: academicMonths.map(m => m.code)
                          }))}
                          className="px-2 py-0.5 text-[10px] font-bold bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 rounded-md transition"
                        >
                          Semua (12 Bulan)
                        </button>
                        <button
                          type="button"
                          onClick={() => setGenFormData(prev => ({
                            ...prev,
                            selectedBulanList: academicMonths.filter(m => m.semester === 'Ganjil').map(m => m.code)
                          }))}
                          className="px-2 py-0.5 text-[10px] font-bold bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 rounded-md transition"
                        >
                          Ganjil (Jul-Des)
                        </button>
                        <button
                          type="button"
                          onClick={() => setGenFormData(prev => ({
                            ...prev,
                            selectedBulanList: academicMonths.filter(m => m.semester === 'Genap').map(m => m.code)
                          }))}
                          className="px-2 py-0.5 text-[10px] font-bold bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 rounded-md transition"
                        >
                          Genap (Jan-Jun)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const cur = new Date().toISOString().slice(0, 7);
                            setGenFormData(prev => ({ ...prev, selectedBulanList: [cur] }));
                          }}
                          className="px-2 py-0.5 text-[10px] font-bold bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 rounded-md transition"
                        >
                          Bulan Ini
                        </button>
                        <button
                          type="button"
                          onClick={() => setGenFormData(prev => ({ ...prev, selectedBulanList: [] }))}
                          className="px-2 py-0.5 text-[10px] font-bold bg-white hover:bg-rose-50 text-rose-600 border border-slate-200 rounded-md transition"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 pt-1">
                      {academicMonths.map(m => {
                        const isSelected = genFormData.selectedBulanList.includes(m.code);
                        return (
                          <button
                            key={m.code}
                            type="button"
                            onClick={() => {
                              setGenFormData(prev => {
                                const exists = prev.selectedBulanList.includes(m.code);
                                return {
                                  ...prev,
                                  selectedBulanList: exists
                                    ? prev.selectedBulanList.filter(c => c !== m.code)
                                    : [...prev.selectedBulanList, m.code]
                                };
                              });
                            }}
                            className={`p-2 rounded-xl text-left border transition flex items-center justify-between ${
                              isSelected
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            <div>
                              <div className="text-[11px] font-black leading-tight">{m.name}</div>
                              <div className={`text-[9px] ${isSelected ? 'text-emerald-100' : 'text-slate-400'}`}>
                                {m.year} • {m.semester}
                              </div>
                            </div>
                            {isSelected && <Check size={12} className="shrink-0 stroke-[3]" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* 4. Target Penerima Tagihan (Per Kelas, Persiswa, PIP, KJP PLUS, Per Status) */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Target Penerima Tagihan</label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 bg-slate-100 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setGenFormData(prev => ({ ...prev, targetMode: 'KELAS', siswaId: '' }))}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                        genFormData.targetMode === 'KELAS' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Per Kelas
                    </button>
                    <button
                      type="button"
                      onClick={() => setGenFormData(prev => ({ ...prev, targetMode: 'SATUAN' }))}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                        genFormData.targetMode === 'SATUAN' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Persiswa
                    </button>
                    <button
                      type="button"
                      onClick={() => setGenFormData(prev => ({ ...prev, targetMode: 'PIP', siswaId: '' }))}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                        genFormData.targetMode === 'PIP' ? 'bg-amber-500 text-white shadow-xs' : 'text-amber-700 hover:text-amber-900'
                      }`}
                    >
                      PIP
                    </button>
                    <button
                      type="button"
                      onClick={() => setGenFormData(prev => ({ ...prev, targetMode: 'KJP', siswaId: '' }))}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                        genFormData.targetMode === 'KJP' ? 'bg-blue-600 text-white shadow-xs' : 'text-blue-700 hover:text-blue-900'
                      }`}
                    >
                      KJP PLUS
                    </button>
                    <button
                      type="button"
                      onClick={() => setGenFormData(prev => ({ ...prev, targetMode: 'STATUS', siswaId: '' }))}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                        genFormData.targetMode === 'STATUS' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Per Status
                    </button>
                  </div>
                </div>

                {/* Sub-pilihan sesuai Mode Target */}
                {genFormData.targetMode === 'SATUAN' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Pilih Siswa Tertarget</label>
                    <select
                      value={genFormData.siswaId}
                      required
                      onChange={(e) => setGenFormData(prev => ({ ...prev, siswaId: e.target.value }))}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-emerald-500 transition"
                    >
                      <option value="">-- Cari / Pilih Satu Siswa ({allStudents.length} Terdaftar) --</option>
                      {allStudents.map(s => {
                        const isKjp = isStudentKjp(s);
                        const isPip = isStudentPip(s);
                        const tag = isKjp ? ' [KJP+]' : isPip ? ' [PIP]' : '';
                        return (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.class || '-'}) — NIS: {s.nis || s.nopdkt || '-'}{tag}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {genFormData.targetMode === 'KELAS' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Pilih Kelas / Rombel</label>
                    <select
                      value={genFormData.kelasId}
                      onChange={(e) => setGenFormData(prev => ({ ...prev, kelasId: e.target.value }))}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-emerald-500 transition"
                    >
                      <option value="">Semua Rombel ({allStudents.length} Siswa)</option>
                      {availableClasses.map(c => (
                        <option key={c} value={c}>{formatClassLabel(c)}</option>
                      ))}
                    </select>
                  </div>
                )}

                {genFormData.targetMode === 'PIP' && (
                  <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping"></span>
                        Target Siswa Penerima PIP (Program Indonesia Pintar)
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500 text-white shadow-xs">
                        {filteredStudentsForGen.length} Siswa Terdaftar di Sheet SISWA
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 leading-relaxed">
                      Sistem otomatis menyaring data siswa penerima PIP langsung dari Sheet <strong>SISWA</strong> (kolom PIP / KPS / Catatan).
                    </p>
                    <div>
                      <label className="block text-[11px] font-bold text-amber-900 mb-1">Batasi ke Rombel Tertentu (Opsional)</label>
                      <select
                        value={genFormData.kelasId}
                        onChange={(e) => setGenFormData(prev => ({ ...prev, kelasId: e.target.value }))}
                        className="w-full px-3 py-2 bg-white border border-amber-200 rounded-xl text-xs font-bold text-slate-800 focus:border-amber-500 transition"
                      >
                        <option value="">Seluruh Rombel (Semua Siswa PIP)</option>
                        {availableClasses.map(c => (
                          <option key={c} value={c}>{formatClassLabel(c)}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {genFormData.targetMode === 'KJP' && (
                  <div className="p-3.5 bg-blue-50/80 border border-blue-200 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-blue-950 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping"></span>
                        Target Siswa Penerima KJP PLUS
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-600 text-white shadow-xs">
                        {filteredStudentsForGen.length} Siswa Terdaftar di Sheet SISWA
                      </span>
                    </div>
                    <p className="text-[11px] text-blue-800 leading-relaxed">
                      Sistem otomatis menyaring data siswa penerima KJP Plus langsung dari Sheet <strong>SISWA</strong> (kolom KJP / KPS / Catatan).
                    </p>
                    <div>
                      <label className="block text-[11px] font-bold text-blue-900 mb-1">Batasi ke Rombel Tertentu (Opsional)</label>
                      <select
                        value={genFormData.kelasId}
                        onChange={(e) => setGenFormData(prev => ({ ...prev, kelasId: e.target.value }))}
                        className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl text-xs font-bold text-slate-800 focus:border-blue-500 transition"
                      >
                        <option value="">Seluruh Rombel (Semua Siswa KJP)</option>
                        {availableClasses.map(c => (
                          <option key={c} value={c}>{formatClassLabel(c)}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {genFormData.targetMode === 'STATUS' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Status Kesiswaan / Sosial</label>
                      <select
                        value={genFormData.statusFilter}
                        onChange={(e) => setGenFormData(prev => ({ ...prev, statusFilter: e.target.value }))}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-emerald-500 transition"
                      >
                        <option value="Semua">Semua Status</option>
                        <option value="Yatim">Khusus Siswa Yatim</option>
                        <option value="Piatu">Khusus Siswa Piatu</option>
                        <option value="Yatim Piatu">Khusus Siswa Yatim Piatu</option>
                        <option value="Dhuafa">Khusus Dhuafa / Afirmasi</option>
                        <option value="Aktif">Status Aktif</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Batasi ke Kelas (Opsional)</label>
                      <select
                        value={genFormData.kelasId}
                        onChange={(e) => setGenFormData(prev => ({ ...prev, kelasId: e.target.value }))}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-emerald-500 transition"
                      >
                        <option value="">Semua Kelas</option>
                        {availableClasses.map(c => (
                          <option key={c} value={c}>{formatClassLabel(c)}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {/* Checkbox Batasi Siswa Aktif */}
                {genFormData.targetMode !== 'SATUAN' && (
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={genFormData.onlyActive}
                      onChange={(e) => setGenFormData(prev => ({ ...prev, onlyActive: e.target.checked }))}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Hanya siswa berstatus <strong>Aktif</strong> (lewati Lulus / Pindah / Keluar)</span>
                  </label>
                )}

                {/* Banner Jumlah Siswa Tertarget & Estimasi Total Tagihan */}
                {(() => {
                  const selectedBiaya = selectedBiayaForGen;
                  const rawPeriode = String(selectedBiaya?.periode || (selectedBiaya as any)?.Periode || '').trim().toLowerCase();
                  const isBulanan = !selectedBiaya || !rawPeriode || rawPeriode === 'bulanan';
                  const isPerJenjang = Boolean(selectedBiaya && isOncePerJenjangBiaya(selectedBiaya));
                  const activePeriods = isBulanan
                    ? genFormData.selectedBulanList
                    : isPerJenjang
                    ? ['Sekali per Jenjang']
                    : rawPeriode === 'tahunan'
                    ? [`TA ${genFormData.tahunAjaranId}`]
                    : rawPeriode.includes('sekali')
                    ? ['Bayar Sekali']
                    : rawPeriode.includes('tiga') || rawPeriode.includes('3')
                    ? [`3 Tahun (${genFormData.tahunAjaranId})`]
                    : [String(selectedBiaya?.periode || 'Tagihan')];

                  let newCount = 0;
                  let skippedCount = 0;
                  if (selectedBiaya) {
                    activePeriods.forEach((p) => {
                      filteredStudentsForGen.forEach((st) => {
                        if (hasStudentAlreadyBilledBiaya(tagihanList, st, selectedBiaya, p)) {
                          skippedCount++;
                        } else {
                          newCount++;
                        }
                      });
                    });
                  } else {
                    newCount = filteredStudentsForGen.length * activePeriods.length;
                  }

                  return (
                    <div className="p-3 bg-emerald-50/90 border border-emerald-200 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-2 text-xs font-bold text-emerald-950">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                        <span>
                          Target Cocok: <strong>{filteredStudentsForGen.length} Siswa</strong> × <strong>{activePeriods.length} Periode</strong>
                          {skippedCount > 0 && (
                            <span className="text-amber-700 font-semibold ml-1.5">
                              ({skippedCount} sudah ada/dilewati)
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-emerald-700 font-semibold">Total Terbit:</span>
                        <span className="px-3 py-1 rounded-full text-xs font-black bg-emerald-600 text-white shadow-xs">
                          {newCount} Tagihan Baru
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Anti Duplikasi Notice */}
              <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-3 flex items-start gap-2.5">
                <CheckCircle size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-[11px] text-emerald-800 leading-relaxed">
                  <strong>Proteksi Anti-Duplikasi Aktif:</strong> Siswa yang sudah memiliki tagihan pada pos biaya dan periode/jenjang yang sama otomatis dilewati. Khusus <strong>Buku Rapor (Paket A/B/C)</strong>, siswa yang naik jenjang (A→B atau B→C) tetap otomatis ditagihkan rapor jenjang barunya.
                </p>
              </div>

              <div className="pt-2 flex justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsGenerateModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-200 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs transition active:scale-95 flex items-center gap-1.5 cursor-pointer"
                >
                  <CreditCard size={15} />
                  <span>Proses & Buat Tagihan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Pembayaran Kasir (Sesuai Alur KSL openPayFromTagihan & openMultiBayarModal) */}
      {isPayModalOpen && activePayItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-lg rounded-3xl border border-slate-200 shadow-2xl p-6 sm:p-7 space-y-5 my-8 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <CreditCard size={19} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Form Pembayaran Tagihan</h3>
                  <p className="text-[11px] text-slate-500 font-medium">Rekam penerimaan kas, alokasi sisa cicilan, & cetak kuitansi sah</p>
                </div>
              </div>
              <button onClick={() => setIsPayModalOpen(false)} className="text-slate-400 hover:text-slate-700 transition">
                <X size={18} />
              </button>
            </div>

            {/* Rincian Tagihan Card */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-2.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500 font-medium">Siswa:</span>
                <span className="font-black text-slate-900">{activePayItem.namaSiswa}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-500 font-medium">Kelas / Rombel:</span>
                <span className="font-bold text-slate-700">{activePayItem.kelasNama || '-'}</span>
              </div>
              <div className="flex justify-between items-start text-xs">
                <span className="text-slate-500 font-medium shrink-0">Item Pos Tagihan:</span>
                <span className="font-semibold text-slate-800 text-right line-clamp-2 max-w-[70%]">{activePayItem.namaBiaya}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 text-xs">
                <div>
                  <span className="text-slate-500 block text-[11px]">Total Tagihan Asli:</span>
                  <span className="font-mono font-bold text-slate-700">{fmtRp(activePayItem.nominalAsli)}</span>
                </div>
                <div className="text-right">
                  <span className="text-slate-500 block text-[11px]">Sisa Tagihan Saat Ini:</span>
                  <span className="font-mono font-black text-emerald-700 text-sm">{fmtRp(activePayItem.sisaTagihan)}</span>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmitPayment} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Bayar</label>
                <input
                  type="date"
                  required
                  value={payFormData.tglBayar}
                  onChange={(e) => setPayFormData(prev => ({ ...prev, tglBayar: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:border-emerald-500 transition"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Metode Pembayaran</label>
                  <div className="w-full px-3.5 py-2.5 bg-emerald-50/80 border border-emerald-200 rounded-xl text-xs font-black text-emerald-900 flex items-center gap-2">
                    <Wallet size={14} className="text-emerald-700 shrink-0" />
                    <span>TABUNGAN</span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Petugas Kasir</label>
                  <input
                    type="text"
                    value={payFormData.petugasId}
                    onChange={(e) => setPayFormData(prev => ({ ...prev, petugasId: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:border-emerald-500 transition"
                  />
                </div>
              </div>

                           {/* Status Tabungan Siswa Real-Time */}
              <div className={`p-3.5 rounded-2xl border text-xs space-y-1.5 ${
                saldoFetchError
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-amber-50/80 border-amber-200'
              }`}>
                <div className="flex justify-between items-center">
                  <span className="text-amber-900 font-bold flex items-center gap-1.5">
                    <span>Saldo Tabungan Siswa (Spreadsheet):</span>
                    <button
                      type="button"
                      onClick={refreshLiveStudentTabunganSaldo}
                      disabled={isLoadingSaldo}
                      className="text-indigo-700 hover:underline font-bold inline-flex items-center gap-1"
                    >
                      <RefreshCw size={11} className={isLoadingSaldo ? 'animate-spin' : ''} />
                      <span>{isLoadingSaldo ? 'Memuat...' : 'Muat Ulang'}</span>
                    </button>
                  </span>
                  <span className="font-mono font-black text-amber-950 text-sm">
                    {isLoadingSaldo ? 'Memuat...' : fmtRp(activeStudentTabunganSaldo)}
                  </span>
                </div>
                {saldoFetchError ? (
                  <p className="text-[11px] text-rose-700 font-bold">
                    ⚠️ {saldoFetchError}
                  </p>
                ) : isLoadingSaldo ? (
                  <p className="text-[11px] text-slate-600 font-medium">Mengambil saldo terbaru dari Sheet TABUNGAN...</p>
                ) : activeStudentTabunganSaldo <= 0 ? (
                  <p className="text-[11px] text-rose-600 font-bold">
                    ⚠️ Saldo tabungan siswa Rp 0. Harap isi setoran pada menu Tabungan terlebih dahulu sebelum membayar tagihan.
                  </p>
                ) : activeStudentTabunganSaldo < (Number(payFormData.jumlahBayar) || 0) ? (
                  <p className="text-[11px] text-rose-600 font-bold">
                    ⚠️ Saldo tabungan ({fmtRp(activeStudentTabunganSaldo)}) lebih kecil dari nominal ({fmtRp(Number(payFormData.jumlahBayar) || 0)}).
                  </p>
                ) : (Number(payFormData.jumlahBayar) || 0) < activePayItem.sisaTagihan ? (
                  <p className="text-[11px] text-amber-800 font-bold">
                    ✓ Pembayaran Sebagian (SEBAGIAN) otomatis disesuaikan dengan saldo tabungan: <b>{fmtRp(Number(payFormData.jumlahBayar) || 0)}</b>. Sisa saldo setelah transaksi: <b>{fmtRp(Math.max(0, activeStudentTabunganSaldo - (Number(payFormData.jumlahBayar) || 0)))}</b>.
                  </p>
                ) : (
                  <p className="text-[11px] text-emerald-700 font-medium">
                    ✓ Saldo tabungan mencukupi untuk LUNAS — sisa saldo setelah bayar: <b>{fmtRp(Math.max(0, activeStudentTabunganSaldo - (Number(payFormData.jumlahBayar) || 0)))}</b>.
                  </p>
                )}
              </div>

              {/* Jumlah Bayar & Realtime Sisa */}
              <div>
                <div className="flex justify-between items-center gap-2 mb-1">
                  <label className="text-xs font-bold text-slate-700">Jumlah Yang Dibayarkan (Rp)</label>
                  <div className="flex items-center gap-2">
                    {!isLoadingSaldo && activeStudentTabunganSaldo > 0 && activeStudentTabunganSaldo < activePayItem.sisaTagihan && (
                      <button
                        type="button"
                        onClick={() => {
                          setHasManualNominalEdit(false);
                          handleJumlahBayarChange(activeStudentTabunganSaldo);
                        }}
                        className="text-[11px] text-amber-700 font-black hover:underline"
                      >
                        Pakai Saldo ({fmtRp(activeStudentTabunganSaldo)})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setHasManualNominalEdit(true);
                        handleJumlahBayarChange(activePayItem.sisaTagihan);
                      }}
                      className="text-[11px] text-emerald-600 font-black hover:underline hover:text-emerald-700"
                    >
                      Bayar Lunas (100%)
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  step="any"
                  required
                  min={1}
                  max={activePayItem.sisaTagihan}
                  value={payFormData.jumlahBayar || ''}
                  onChange={(e) => {
                    setHasManualNominalEdit(true);
                    handleJumlahBayarChange(Number(e.target.value) || 0);
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-base font-black text-emerald-700 font-mono focus:bg-white focus:border-emerald-500 transition"
                />

                {/* Indikator Real-Time Sisa Setelah Bayar */}
                {(() => {
                  const bayar = Number(payFormData.jumlahBayar) || 0;
                  const sisaSetelah = Math.max(0, activePayItem.sisaTagihan - bayar);
                  const isLunas = sisaSetelah === 0;
                  return (
                    <div className="flex items-center justify-between mt-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-xs">
                      <span className="text-slate-600 font-medium">Sisa Setelah Bayar:</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-slate-800">{fmtRp(sisaSetelah)}</span>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${isLunas ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                          {isLunas ? 'LUNAS' : 'SEBAGIAN'}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Catatan Transaksi</label>
                <input
                  type="text"
                  placeholder="Bayar / Cicilan tagihan..."
                  value={payFormData.catatan}
                  onChange={(e) => setPayFormData(prev => ({ ...prev, catatan: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-emerald-500 transition"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSubmittingPay}
                  onClick={() => setIsPayModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-200 transition disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmittingPay ||
                    isLoadingSaldo ||
                    Boolean(saldoFetchError) ||
                    (Number(payFormData.jumlahBayar) || 0) <= 0 ||
                    (Number(payFormData.jumlahBayar) || 0) > activePayItem.sisaTagihan ||
                    activeStudentTabunganSaldo < (Number(payFormData.jumlahBayar) || 0)
                  }
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-xl text-xs font-black shadow-xs transition active:scale-95 flex items-center gap-1.5"
                >
                  <Wallet size={15} />
                  <span>{isSubmittingPay ? 'Memproses...' : 'Bayar via Tabungan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Impor / Tempel Excel / Google Sheet TAGIHAN */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-xl rounded-3xl border border-slate-200 shadow-2xl p-6 sm:p-7 space-y-4 my-8 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <Upload size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Impor Data Sheet TAGIHAN</h3>
                  <p className="text-[11px] text-slate-400 font-medium">Unggah file Excel/CSV atau tempel teks tabel dari Google Spreadsheet</p>
                </div>
              </div>
              <button onClick={() => setIsImportModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            {/* Opsi Mode Impor */}
            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200/80 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">Mode Penyimpanan:</span>
              <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`px-3 py-1 rounded-lg font-bold transition ${
                    importMode === 'replace'
                      ? 'bg-rose-50 text-rose-700 font-black'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Ganti Semua Data (Replace)
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('append')}
                  className={`px-3 py-1 rounded-lg font-bold transition ${
                    importMode === 'append'
                      ? 'bg-emerald-50 text-emerald-700 font-black'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Tambahkan ke Data Ada (Append)
                </button>
              </div>
            </div>

            {/* Opsi 1: Upload File Excel */}
            <div className="p-4 rounded-2xl border-2 border-dashed border-emerald-200/80 bg-emerald-50/40 hover:bg-emerald-50/70 transition text-center space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                onChange={handleFileUpload}
                className="hidden"
                id="excel-tagihan-upload"
              />
              <label
                htmlFor="excel-tagihan-upload"
                className="cursor-pointer flex flex-col items-center justify-center gap-1.5"
              >
                <div className="w-10 h-10 rounded-2xl bg-white text-emerald-600 shadow-xs flex items-center justify-center">
                  <FileUp size={20} />
                </div>
                <span className="text-xs font-black text-slate-800">
                  Klik untuk Memilih File Excel (.xlsx, .xls, .csv)
                </span>
                <span className="text-[11px] text-slate-500 font-medium">
                  Sistem otomatis mendeteksi sheet "TAGIHAN"
                </span>
              </label>
            </div>

            {/* Opsi 2: Tempel Teks TSV */}
            <form onSubmit={handleTextImportSubmit} className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <ClipboardCheck size={14} className="text-emerald-600" />
                  <span>Atau Salin-Tempel (Copy-Paste) Tabel:</span>
                </label>
                <span className="text-[10px] text-slate-400 font-medium">Blok tabel di Google Sheets & Ctrl+V di sini</span>
              </div>

              <textarea
                rows={6}
                placeholder={`Format kolom header Sheet TAGIHAN resmi:\nNo\tTagihanID\tnopdkt\tNamaSiswa\tKelas\tKodeBiaya\tNamaBiaya\tTahunAjaran\tSemester\tTanggalTagihan\tJatuhTempo\tNominal\tDiskon\tTotalTagihan\tTanggalBayar\tTotalBayar\tSisaTagihan\tStatus\tKeterangan\n1\tTGH_001\t23001\tAhmad Fauzi\t4\tA4_Modul24\tBuku Modul A4\t2023/2024\tGanjil\t2023-07-15\t2023-08-10\t180000\t0\t180000\t2023-07-20\t180000\t0\tLUNAS\t-`}
                value={importRawText}
                onChange={(e) => setImportRawText(e.target.value)}
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl font-mono text-[11px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsImportModalOpen(false);
                    setImportRawText('');
                  }}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-200 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs transition active:scale-95 flex items-center gap-1.5"
                >
                  <Upload size={14} />
                  <span>Proses & Simpan Tagihan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Generate Pembayaran Massal (5 Sheet) */}
      <GeneratePembayaranModal
        isOpen={isGeneratePembayaranOpen}
        onClose={() => setIsGeneratePembayaranOpen(false)}
        initialKelas={filterKelas}
        onSuccess={() => {
          const currentStudents = useStore.getState().students || students || [];
          const refreshedTagihan = db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [];
          if (Array.isArray(refreshedTagihan) && refreshedTagihan.length > 0) {
            setTagihanList(deduplicateTagihanList(refreshedTagihan.map((r: any, idx: number) => normalizeTagihanRow(r, idx, currentStudents))));
          }
          const refreshedTab = db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || [];
          if (Array.isArray(refreshedTab) && refreshedTab.length > 0) {
            setTabunganRows(refreshedTab);
          }
        }}
      />
    </div>
  );
}
