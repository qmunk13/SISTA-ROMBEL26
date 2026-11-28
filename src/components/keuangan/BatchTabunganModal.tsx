import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X, Users, Calendar, Search, Wallet, ArrowDownRight, ArrowUpRight,
  CheckCircle2, AlertTriangle, RefreshCw, Save, CheckSquare, Square, Eraser,
  CreditCard, Zap, ChevronDown, ChevronUp
} from 'lucide-react';
import Swal from 'sweetalert2';
import { Student } from '../../types';
import { db } from '../../data/db';
import { KeuanganTabungan, KeuanganTagihan } from '../../data/keuanganSeed';
import {
  normalizeTabunganRow,
  formatTabunganForSheet,
  generateStructuredTabunganId,
  deduplicateTabunganList,
  recalculateTabunganBalances,
  normalizeTagihanRow,
  deduplicateTagihanList,
  normalizePembayaranRow,
  deduplicatePembayaranList,
  parseNumeric,
  getTodayJakartaYmd
} from '../../lib/keuanganNormalizers';
import { buildStudentTabunganBalanceIndex } from '../../lib/tabunganPaymentEngine';
import { formatClassLabel, matchClass } from '../../lib/utils';
import { isValidGasUrl } from '../../utils/gasSync';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';
import { fetchFromGAS } from '../../lib/api';
import {
  fetchSheetDataWithGvizFallback,
  parseJsonResponseSafe,
  shouldFallbackToClientGateway,
  executeClientTabunganBillPayment
} from '../../lib/browserSheetGateway';
import { DEFAULT_APP_CONFIG } from '../../data/config';

interface BatchTabunganModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: Student[];
  availableClasses: string[];
  localTabunganList: KeuanganTabungan[];
  spreadsheetId?: string;
  scriptUrl?: string;
  onSaved: (updatedList: KeuanganTabungan[]) => void;
}

interface BatchRowDraft {
  checked: boolean;
  nominal: number;
  catatan: string;
  excludedTagihanIds?: Record<string, boolean>;
  expanded?: boolean;
}

export default function BatchTabunganModal({
  isOpen,
  onClose,
  students,
  availableClasses,
  localTabunganList,
  spreadsheetId,
  scriptUrl,
  onSaved,
}: BatchTabunganModalProps) {
  const targetSsId = (spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId).trim();
  const activeGasUrl = (scriptUrl || '').trim();

  const [tanggal, setTanggal] = useState<string>(getTodayJakartaYmd());
  const [selectedKelas, setSelectedKelas] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('Aktif');
  const [bantuanFilter, setBantuanFilter] = useState<'SEMUA' | 'KJP' | 'NON_KJP' | 'PIP' | 'KJP_PIP' | 'NON_BANTUAN'>('SEMUA');
  const [jenis, setJenis] = useState<'SETOR' | 'TARIK' | 'TARIK_BAYAR'>('SETOR');
  const [filterBiayaTagihan, setFilterBiayaTagihan] = useState<string>('');
  const [onlyWithOpenTagihan, setOnlyWithOpenTagihan] = useState<boolean>(false);
  const [defaultKeterangan, setDefaultKeterangan] = useState<string>('Tabungan');
  const [isCustomKet, setIsCustomKet] = useState<boolean>(false);
  const [petugasId, setPetugasId] = useState<string>('Bendahara');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [bulkNominal, setBulkNominal] = useState<number>(10000);

  const [drafts, setDrafts] = useState<Record<string, BatchRowDraft>>({});
  const [liveTabungan, setLiveTabungan] = useState<any[]>(localTabunganList || []);
  const [liveTagihan, setLiveTagihan] = useState<KeuanganTagihan[]>([]);
  const [isLoadingSaldo, setIsLoadingSaldo] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const nominalInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Sync fresh TABUNGAN & TAGIHAN balances when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setTanggal(getTodayJakartaYmd());
    setBantuanFilter('SEMUA');
    setJenis('SETOR');
    setFilterBiayaTagihan('');
    setOnlyWithOpenTagihan(false);
    setDefaultKeterangan('Tabungan');
    setIsCustomKet(false);
    setSearchQuery('');
    setDrafts({});
    setLiveTabungan(localTabunganList || []);

    const localTgh = (db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [])
      .map((r: any, idx: number) => normalizeTagihanRow(r, idx, students));
    setLiveTagihan(deduplicateTagihanList(localTgh));

    let cancelled = false;
    setIsLoadingSaldo(true);
    Promise.all([
      fetchSheetDataWithGvizFallback('TABUNGAN', targetSsId, {
        force: true,
        bypassRecent: true,
        scriptUrl: activeGasUrl || undefined,
      }).catch(() => null),
      fetchSheetDataWithGvizFallback('TAGIHAN', targetSsId, {
        force: true,
        bypassRecent: true,
        scriptUrl: activeGasUrl || undefined,
      }).catch(() => null),
    ])
      .then(([tabRes, tghRes]) => {
        if (cancelled) return;
        if (tabRes && Array.isArray(tabRes.data) && tabRes.data.length > 0) {
          const normalized = deduplicateTabunganList(
            tabRes.data.map((r: any, idx: number) => normalizeTabunganRow(r, idx, students))
          );
          setLiveTabungan(normalized);
        }
        if (tghRes && Array.isArray(tghRes.data) && tghRes.data.length > 0) {
          const normalizedTgh = deduplicateTagihanList(
            tghRes.data.map((r: any, idx: number) => normalizeTagihanRow(r, idx, students))
          );
          setLiveTagihan(normalizedTgh);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSaldo(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, targetSsId, activeGasUrl]);

  // Helper canonical ID key per student (strict ID, NEVER NamaSiswa)
  const getStudentKey = (s: Student, idx: number): string => {
    const rawNp = String(s.nopdkt || (s as any).NoPDKT || (s as any).noPdkt || '').replace(/^'+/, '').trim();
    const rawId = String(s.id || '').trim();
    const rawNis = String(s.nis || '').trim();
    const rawNisn = String(s.nisn || '').trim();
    return rawId || rawNp || rawNis || rawNisn || `ROW_${idx}`;
  };

  const getPaddedNopdkt = (s: Student): string => {
    const raw = String(
      s.nopdkt || (s as any).NoPDKT || (s as any).noPdkt || s.nis || (s.id && !String(s.id).startsWith('SIS_') ? s.id : '') || ''
    ).replace(/^'+/, '').replace(/^SIS_?/i, '').trim().replace(/[^a-zA-Z0-9-]/g, '');
    if (/^\d+$/.test(raw) && raw.length < 3) return raw.padStart(3, '0');
    return raw;
  };

  // Build strict ID-based savings balance index
  const balanceIndex = useMemo(() => {
    return buildStudentTabunganBalanceIndex(liveTabungan, students);
  }, [liveTabungan, students]);

  // Distinct Pos Biaya options for open bills (used in TARIK_BAYAR mode)
  const openTagihanList = useMemo(() => {
    return (liveTagihan || []).filter((t) => {
      const st = String(t.status || '').toUpperCase();
      const sisa = Number(t.sisaTagihan ?? 0);
      return st !== 'LUNAS' && sisa > 0;
    });
  }, [liveTagihan]);

  const distinctOpenBiayaNames = useMemo(() => {
    const set = new Set<string>();
    openTagihanList.forEach((t) => {
      const nm = String(t.namaBiaya || '').trim();
      if (nm) set.add(nm);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [openTagihanList]);

  // Strict ID-based map: Student object / ID -> chronological open bills
  const openBillsByStudentRef = useMemo(() => {
    const mapByStudent = new Map<Student, KeuanganTagihan[]>();
    const mapByFallbackCode = new Map<string, KeuanganTagihan[]>();

    openTagihanList.forEach((t) => {
      if (filterBiayaTagihan && String(t.namaBiaya || '').trim() !== filterBiayaTagihan) return;
      const matched = balanceIndex.resolveStudent({
        siswaId: t.siswaId,
        nopdkt: t.nopdkt,
        nis: t.nis,
        nisn: (t as any).nisn,
      });
      if (matched) {
        const list = mapByStudent.get(matched) || [];
        list.push(t);
        mapByStudent.set(matched, list);
      } else {
        const rawCode = String(t.nopdkt || t.siswaId || t.nis || '').replace(/^'+/, '').replace(/^SIS_?/i, '').trim().toUpperCase();
        if (rawCode) {
          const list = mapByFallbackCode.get(rawCode) || [];
          list.push(t);
          mapByFallbackCode.set(rawCode, list);
        }
      }
    });

    const sortChrono = (arr: KeuanganTagihan[]) =>
      arr.sort((a, b) => {
        const pA = String(a.periode || a.tanggalTagihan || a.createdAt || '');
        const pB = String(b.periode || b.tanggalTagihan || b.createdAt || '');
        if (pA !== pB) return pA.localeCompare(pB);
        return String(a.tagihanId || a.id).localeCompare(String(b.tagihanId || b.id));
      });

    mapByStudent.forEach((arr) => sortChrono(arr));
    mapByFallbackCode.forEach((arr) => sortChrono(arr));

    return (s: Student, nopdkt: string): KeuanganTagihan[] => {
      const direct = mapByStudent.get(s);
      if (direct && direct.length > 0) return direct;
      const npCode = nopdkt.replace(/^'+/, '').trim().toUpperCase();
      if (npCode && mapByFallbackCode.has(npCode)) return mapByFallbackCode.get(npCode)!;
      return [];
    };
  }, [openTagihanList, filterBiayaTagihan, balanceIndex]);

  const isStudentKjp = (s: Student): boolean => {
    const anyS = s as any;
    const raw = String(anyS?.PenerimaKJP ?? s.penerimaKjp ?? anyS?.KJP ?? anyS?.kjp ?? anyS?.StatusKJP ?? '').trim().toLowerCase();
    if (s.penerimaKjp === true || anyS?.isKjp === true || raw === 'ya' || raw === 'true' || raw.includes('kjp')) {
      return true;
    }
    const cleanNum = String(s.nomorKjp || anyS?.NomorKJP || '').replace(/[-_\s]/g, '');
    return cleanNum.length >= 4 && raw !== 'tidak' && raw !== 'no';
  };

  const isStudentPip = (s: Student): boolean => {
    const anyS = s as any;
    const raw = String(anyS?.PenerimaPIP ?? s.penerimaPip ?? anyS?.PIP ?? anyS?.pip ?? anyS?.StatusPIP ?? '').trim().toLowerCase();
    if (s.penerimaPip === true || anyS?.isPip === true || raw === 'ya' || raw === 'true' || raw.includes('pip')) {
      return true;
    }
    const cleanNum = String(s.nomorPip || anyS?.NomorPIP || '').replace(/[-_\s]/g, '');
    return cleanNum.length >= 4 && raw !== 'tidak' && raw !== 'no';
  };

  const matchesBantuanFilter = (s: Student): boolean => {
    if (bantuanFilter === 'SEMUA') return true;
    const kjp = isStudentKjp(s);
    const pip = isStudentPip(s);
    if (bantuanFilter === 'KJP') return kjp;
    if (bantuanFilter === 'NON_KJP') return !kjp;
    if (bantuanFilter === 'PIP') return pip;
    if (bantuanFilter === 'KJP_PIP') return kjp || pip;
    if (bantuanFilter === 'NON_BANTUAN') return !kjp && !pip;
    return true;
  };

  const kjpCounts = useMemo(() => {
    let kjp = 0;
    let pip = 0;
    let kjpOrPip = 0;
    let nonKjp = 0;
    let nonBantuan = 0;
    (students || []).forEach((s) => {
      if (!s) return;
      const matchK = !selectedKelas || matchClass(s.class || '', selectedKelas);
      const stStatus = String(s.status || 'Aktif').trim().toLowerCase();
      const matchS =
        statusFilter === 'Semua' ||
        statusFilter === 'Semua Status' ||
        stStatus === statusFilter.toLowerCase();
      if (!matchK || !matchS) return;
      const isK = isStudentKjp(s);
      const isP = isStudentPip(s);
      if (isK) kjp++;
      else nonKjp++;
      if (isP) pip++;
      if (isK || isP) kjpOrPip++;
      else nonBantuan++;
    });
    return { kjp, pip, kjpOrPip, nonKjp, nonBantuan };
  }, [students, selectedKelas, statusFilter]);

  // Filter students by selectedKelas, statusFilter, bantuanFilter, and searchQuery
  const visibleStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (students || [])
      .filter((s) => {
        if (!s) return false;
        const matchK = !selectedKelas || matchClass(s.class || '', selectedKelas);
        const stStatus = String(s.status || 'Aktif').trim().toLowerCase();
        const matchS =
          statusFilter === 'Semua' ||
          statusFilter === 'Semua Status' ||
          stStatus === statusFilter.toLowerCase();
        if (!matchK || !matchS || !matchesBantuanFilter(s)) return false;
        if (jenis === 'TARIK_BAYAR' && onlyWithOpenTagihan) {
          const np = getPaddedNopdkt(s);
          if (openBillsByStudentRef(s, np).length === 0) return false;
        }
        if (!q) return true;
        const np = getPaddedNopdkt(s).toLowerCase();
        return (
          String(s.name || '').toLowerCase().includes(q) ||
          np.includes(q) ||
          String(s.nis || '').toLowerCase().includes(q) ||
          String(s.nisn || '').toLowerCase().includes(q) ||
          String(s.id || '').toLowerCase().includes(q) ||
          String(s.nomorKjp || (s as any).NomorKJP || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const clsCmp = String(a.class || '').localeCompare(String(b.class || ''), 'id', { numeric: true });
        if (clsCmp !== 0) return clsCmp;
        const npA = parseInt(getPaddedNopdkt(a).replace(/\D/g, '') || '999999', 10);
        const npB = parseInt(getPaddedNopdkt(b).replace(/\D/g, '') || '999999', 10);
        if (npA !== npB) return npA - npB;
        return String(a.name || '').localeCompare(String(b.name || ''), 'id');
      });
  }, [students, selectedKelas, statusFilter, bantuanFilter, searchQuery, jenis, onlyWithOpenTagihan, openBillsByStudentRef]);

  // Detect students matching searchQuery whose status is excluded by current statusFilter (e.g. Pindah/Lulus)
  const hiddenStatusMatchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || statusFilter === 'Semua' || statusFilter === 'Semua Status') return 0;
    return (students || []).filter((s) => {
      if (!s) return false;
      const matchK = !selectedKelas || matchClass(s.class || '', selectedKelas);
      const stStatus = String(s.status || 'Aktif').trim().toLowerCase();
      if (!matchK || stStatus === statusFilter.toLowerCase() || !matchesBantuanFilter(s)) return false;
      const np = getPaddedNopdkt(s).toLowerCase();
      return (
        String(s.name || '').toLowerCase().includes(q) ||
        np.includes(q) ||
        String(s.nis || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q) ||
        String(s.id || '').toLowerCase().includes(q)
      );
    }).length;
  }, [students, selectedKelas, statusFilter, bantuanFilter, searchQuery]);

  // Compute live saldo & open bills per student key
  const studentRowsData = useMemo(() => {
    return visibleStudents.map((s, idx) => {
      const key = getStudentKey(s, idx);
      const nopdkt = getPaddedNopdkt(s);
      const saldoRaw = balanceIndex.getSaldo({
        siswaId: s.id,
        nopdkt: nopdkt || s.nopdkt,
        nis: s.nis,
        nisn: s.nisn,
      });
      const currentSaldo = Math.max(0, Number(saldoRaw || 0));
      const draft = drafts[key] || { checked: false, nominal: 0, catatan: '' };
      const nom = Math.max(0, Number(draft.nominal || 0));

      const openBills = openBillsByStudentRef(s, nopdkt);
      const excludedMap = draft.excludedTagihanIds || {};
      const selectedBills = openBills.filter((b) => !excludedMap[String(b.tagihanId || b.id)]);
      const totalOpenSisa = openBills.reduce((acc, b) => acc + Math.max(0, Number(b.sisaTagihan || 0)), 0);
      const selectedSisa = selectedBills.reduce((acc, b) => acc + Math.max(0, Number(b.sisaTagihan || 0)), 0);

      const isOverSaldo = (jenis === 'TARIK' || jenis === 'TARIK_BAYAR') && draft.checked && nom > currentSaldo;
      const isOverTagihan = jenis === 'TARIK_BAYAR' && draft.checked && nom > selectedSisa;
      const isOverdraft = isOverSaldo || isOverTagihan;
      const predictedSaldo = jenis === 'SETOR' ? currentSaldo + nom : currentSaldo - nom;
      const isLunasPrediction = jenis === 'TARIK_BAYAR' && selectedSisa > 0 && nom >= selectedSisa;

      const isKjp = isStudentKjp(s);
      const isPip = isStudentPip(s);

      return {
        student: s,
        key,
        nopdkt,
        currentSaldo,
        draft,
        nominal: nom,
        openBills,
        selectedBills,
        totalOpenSisa,
        selectedSisa,
        isOverSaldo,
        isOverTagihan,
        isOverdraft,
        predictedSaldo,
        isLunasPrediction,
        expanded: Boolean(draft.expanded),
        isKjp,
        isPip,
      };
    });
  }, [visibleStudents, balanceIndex, drafts, jenis, openBillsByStudentRef]);

  // Summary across ALL drafted rows (not just currently searched)
  const selectedEntries = useMemo(() => {
    const entries: Array<{
      student: Student;
      key: string;
      nopdkt: string;
      currentSaldo: number;
      nominal: number;
      catatan: string;
      selectedBills: KeuanganTagihan[];
      selectedSisa: number;
      isOverSaldo: boolean;
      isOverTagihan: boolean;
      isOverdraft: boolean;
    }> = [];

    (students || []).forEach((s, idx) => {
      if (!s) return;
      const key = getStudentKey(s, idx);
      const d = drafts[key];
      if (!d || !d.checked || !(Number(d.nominal) > 0)) return;
      const nopdkt = getPaddedNopdkt(s);
      const currentSaldo = Math.max(
        0,
        Number(
          balanceIndex.getSaldo({
            siswaId: s.id,
            nopdkt: nopdkt || s.nopdkt,
            nis: s.nis,
            nisn: s.nisn,
          }) || 0
        )
      );
      const openBills = openBillsByStudentRef(s, nopdkt);
      const excludedMap = d.excludedTagihanIds || {};
      const selectedBills = openBills.filter((b) => !excludedMap[String(b.tagihanId || b.id)]);
      const selectedSisa = selectedBills.reduce((acc, b) => acc + Math.max(0, Number(b.sisaTagihan || 0)), 0);
      const nom = Math.round(Number(d.nominal));
      const isOverSaldo = (jenis === 'TARIK' || jenis === 'TARIK_BAYAR') && nom > currentSaldo;
      const isOverTagihan = jenis === 'TARIK_BAYAR' && nom > selectedSisa;

      entries.push({
        student: s,
        key,
        nopdkt,
        currentSaldo,
        nominal: nom,
        catatan: (d.catatan || '').trim(),
        selectedBills,
        selectedSisa,
        isOverSaldo,
        isOverTagihan,
        isOverdraft: isOverSaldo || isOverTagihan,
      });
    });

    return entries;
  }, [students, drafts, balanceIndex, jenis, openBillsByStudentRef]);

  const totalSelectedCount = selectedEntries.length;
  const totalSelectedBills = selectedEntries.reduce((acc, e) => acc + e.selectedBills.length, 0);
  const totalSelectedNominal = selectedEntries.reduce((acc, e) => acc + e.nominal, 0);
  const overdraftEntries = selectedEntries.filter((e) => e.isOverdraft);

  const handleJenisChange = (nextJenis: 'SETOR' | 'TARIK' | 'TARIK_BAYAR') => {
    if ((jenis === 'TARIK_BAYAR') !== (nextJenis === 'TARIK_BAYAR')) {
      setDrafts({});
    }
    setJenis(nextJenis);
    if (!isCustomKet) {
      setDefaultKeterangan(
        nextJenis === 'SETOR'
          ? 'Tabungan'
          : nextJenis === 'TARIK'
          ? 'Penarikan Tabungan'
          : 'Bayar Tagihan via Tabungan'
      );
    }
  };

  const updateRowDraft = (key: string, patch: Partial<BatchRowDraft>) => {
    setDrafts((prev) => {
      const cur = prev[key] || { checked: false, nominal: 0, catatan: '' };
      return { ...prev, [key]: { ...cur, ...patch } };
    });
  };

  const handleNominalChange = (key: string, valStr: string) => {
    const clean = Math.max(0, parseNumeric(valStr.replace(/[^0-9]/g, '')));
    updateRowDraft(key, {
      nominal: clean,
      checked: clean > 0,
    });
  };

  const handleApplyNominalToVisible = (onlyChecked: boolean) => {
    const val = Math.max(0, Number(bulkNominal || 0));
    if (val <= 0) {
      Swal.fire({ icon: 'warning', title: 'Nominal Kosong', text: 'Masukkan nominal seragam (> Rp 0) terlebih dahulu.' });
      return;
    }
    setDrafts((prev) => {
      const next = { ...prev };
      studentRowsData.forEach((row) => {
        const cur = next[row.key] || { checked: false, nominal: 0, catatan: '' };
        if (onlyChecked && !cur.checked) return;
        next[row.key] = {
          ...cur,
          nominal: val,
          checked: true,
        };
      });
      return next;
    });
  };

  const handleToggleStudentBill = (
    key: string,
    tagihanId: string,
    openBills: KeuanganTagihan[],
    currentSaldo: number
  ) => {
    setDrafts((prev) => {
      const cur = prev[key] || { checked: false, nominal: 0, catatan: '' };
      const nextExcluded = { ...(cur.excludedTagihanIds || {}) };
      if (nextExcluded[tagihanId]) delete nextExcluded[tagihanId];
      else nextExcluded[tagihanId] = true;
      const nextSelectedSisa = openBills
        .filter((b) => !nextExcluded[String(b.tagihanId || b.id)])
        .reduce((acc, b) => acc + Math.max(0, Number(b.sisaTagihan || 0)), 0);
      const nextNominal = cur.checked ? Math.min(nextSelectedSisa, currentSaldo) : cur.nominal;
      return {
        ...prev,
        [key]: {
          ...cur,
          excludedTagihanIds: nextExcluded,
          nominal: nextNominal,
          checked: cur.checked && nextNominal > 0,
        },
      };
    });
  };

  const handleAutoFillBayarFromSaldo = (fullOnly: boolean) => {
    setDrafts((prev) => {
      const next = { ...prev };
      studentRowsData.forEach((row) => {
        const cur = next[row.key] || { checked: false, nominal: 0, catatan: '' };
        if (row.currentSaldo <= 0 || row.selectedSisa <= 0 || row.selectedBills.length === 0) {
          next[row.key] = { ...cur, checked: false, nominal: 0 };
          return;
        }
        if (fullOnly && row.currentSaldo < row.selectedSisa) {
          next[row.key] = { ...cur, checked: false, nominal: 0 };
          return;
        }
        const autoAmt = Math.min(row.selectedSisa, row.currentSaldo);
        next[row.key] = {
          ...cur,
          checked: autoAmt > 0,
          nominal: autoAmt,
        };
      });
      return next;
    });
  };

  const handleSelectAllVisible = (checked: boolean) => {
    setDrafts((prev) => {
      const next = { ...prev };
      studentRowsData.forEach((row) => {
        const cur = next[row.key] || { checked: false, nominal: 0, catatan: '' };
        if (jenis === 'TARIK_BAYAR') {
          if (!checked || row.currentSaldo <= 0 || row.selectedSisa <= 0) {
            next[row.key] = { ...cur, checked: false };
            return;
          }
          const suggested = Math.min(row.selectedSisa, row.currentSaldo);
          const nextNom = cur.nominal > 0 ? Math.min(cur.nominal, suggested) : suggested;
          next[row.key] = { ...cur, checked: nextNom > 0, nominal: nextNom };
          return;
        }
        const nextNom = checked ? (cur.nominal > 0 ? cur.nominal : Math.max(0, Number(bulkNominal || 0))) : cur.nominal;
        next[row.key] = {
          ...cur,
          checked,
          nominal: nextNom,
        };
      });
      return next;
    });
  };

  const handleClearAll = () => {
    setDrafts({});
  };

  const handleExecuteTarikBayar = async () => {
    if (totalSelectedCount === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Belum Ada Pembayaran Dipilih',
        text: 'Centang minimal 1 siswa yang memiliki saldo tabungan & tagihan terbuka.',
      });
      return;
    }

    const noBillsEntries = selectedEntries.filter((e) => e.selectedBills.length === 0 || e.selectedSisa <= 0);
    if (noBillsEntries.length > 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Siswa Tidak Memiliki Tagihan Terbuka',
        text: `${noBillsEntries.length} siswa terpilih tidak memiliki tagihan yang belum lunas untuk dibayar.`,
      });
      return;
    }

    if (overdraftEntries.length > 0) {
      const sample = overdraftEntries
        .slice(0, 3)
        .map((e) => {
          const reason = e.isOverSaldo
            ? `saldo Rp ${e.currentSaldo.toLocaleString('id-ID')}, dibayar Rp ${e.nominal.toLocaleString('id-ID')}`
            : `sisa tagihan Rp ${e.selectedSisa.toLocaleString('id-ID')}, dibayar Rp ${e.nominal.toLocaleString('id-ID')}`;
          return `${e.student.name} (${e.nopdkt || e.student.id}): ${reason}`;
        })
        .join('<br>');
      Swal.fire({
        icon: 'error',
        title: 'Nominal Tidak Valid',
        html: `${overdraftEntries.length} siswa memiliki nominal melebihi saldo tabungan atau sisa tagihan:<br><div class="mt-2 text-xs text-rose-700 text-left bg-rose-50 p-2.5 rounded-xl border border-rose-200">${sample}</div>`,
      });
      return;
    }

    const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    const confirm = await Swal.fire({
      icon: 'question',
      title: `Bayar Via Tabungan (${totalSelectedCount} Siswa)?`,
      html: `
        <div class="text-left text-xs space-y-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <div class="flex justify-between"><span>Tanggal Bayar:</span> <strong class="font-mono">${tanggal}</strong></div>
          <div class="flex justify-between"><span>Kelas:</span> <strong>${selectedKelas ? formatClassLabel(selectedKelas) : 'Semua Kelas'}</strong></div>
          <div class="flex justify-between"><span>Jumlah Siswa:</span> <strong>${totalSelectedCount} siswa (${totalSelectedBills} tagihan)</strong></div>
          <div class="flex justify-between border-t border-slate-200 pt-1.5"><span>Total Tarik &amp; Bayar:</span> <strong class="font-mono text-emerald-700">${fmtRp(totalSelectedNominal)}</strong></div>
          <p class="text-[11px] text-slate-600 leading-relaxed pt-1">
            Logika identik dengan <strong>Bayar Via Tabungan</strong>: setiap tagihan otomatis diproses ke <strong>5 Sheet</strong> (<code>TAGIHAN</code>, <code>PEMBAYARAN</code>, <code>INVOICE</code>, <code>TABUNGAN</code>, <code>KAS</code>).
          </p>
        </div>
      `,
      showCancelButton: true,
      confirmButtonColor: '#059669',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Bayar & Sinkron 5 Sheet',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    setIsSubmitting(true);
    const succeeded: Array<{
      namaSiswa: string;
      nopdkt: string;
      nominal: number;
      invoiceIds: string[];
    }> = [];
    const failed: Array<{ namaSiswa: string; nopdkt: string; reason: string }> = [];
    let lastSnapshots: any = null;

    Swal.fire({
      title: 'Memproses Tarik & Bayar (5 Sheet)...',
      html: `<div id="batch-tarik-bayar-progress" class="text-xs text-slate-600">Menyiapkan antrean ${selectedEntries.length} siswa...</div>`,
      allowOutsideClick: false,
      didOpen: () => Swal.showLoading(),
    });

    try {
      for (let i = 0; i < selectedEntries.length; i++) {
        const entry = selectedEntries[i];
        const st = entry.student;
        const progressEl = document.getElementById('batch-tarik-bayar-progress');
        if (progressEl) {
          progressEl.innerHTML = `Memproses <b>${i + 1} / ${selectedEntries.length}</b>: <b>${st.name}</b> (${entry.nopdkt || st.id})<br><span class="text-[11px] text-slate-400">Memotong saldo &amp; mencatat ke 5 Sheet secara berurutan...</span>`;
        }

        const resolvedSiswaId = String(st.id || entry.nopdkt || st.nisn || st.nis || '').trim();
        const effectivePay = Math.min(entry.nominal, entry.selectedSisa, entry.currentSaldo);
        const tagihanIdsToPay = entry.selectedBills.map((b) => String(b.tagihanId || b.id));
        const paymentPayload = {
          tagihanIds: tagihanIdsToPay,
          siswaId: resolvedSiswaId,
          nopdkt: entry.nopdkt || resolvedSiswaId,
          nisn: st.nisn || '',
          namaSiswa: st.name || `Siswa (${entry.nopdkt || resolvedSiswaId})`,
          kelas: st.class || '',
          nominal: effectivePay,
          tanggal,
          metodePembayaran: 'TABUNGAN',
          petugas: petugasId.trim() || 'Bendahara',
          catatan: entry.catatan.trim(),
          idempotencyKey: `BATCH_TARIK_BAYAR_${Date.now()}_${i}_${entry.nopdkt || resolvedSiswaId}`,
          scriptUrl: activeGasUrl || undefined,
          spreadsheetId: targetSsId,
        };

        try {
          let data: any = null;
          let resOk = false;

          try {
            const res = await fetch('/api/keuangan/bayar-tagihan', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(paymentPayload),
            });
            const parsed = await parseJsonResponseSafe(res);
            if (shouldFallbackToClientGateway(parsed)) {
              data = await executeClientTabunganBillPayment(paymentPayload, targetSsId, activeGasUrl);
              resOk = Boolean(data?.success);
            } else {
              data = parsed.json;
              resOk = res.ok && Boolean(data?.success);
            }
          } catch {
            data = await executeClientTabunganBillPayment(paymentPayload, targetSsId, activeGasUrl);
            resOk = Boolean(data?.success);
          }

          if (resOk && data?.success && data?.transaction) {
            const tx = data.transaction;
            if (data.updatedSnapshots) {
              lastSnapshots = data.updatedSnapshots;
            }
            succeeded.push({
              namaSiswa: st.name || entry.nopdkt,
              nopdkt: entry.nopdkt || resolvedSiswaId,
              nominal: Number(tx.nominal || effectivePay),
              invoiceIds: Array.isArray(tx.invoiceIds) ? tx.invoiceIds : (tx.invoiceId ? [tx.invoiceId] : []),
            });
          } else {
            failed.push({
              namaSiswa: st.name || entry.nopdkt,
              nopdkt: entry.nopdkt || resolvedSiswaId,
              reason: String(data?.message || data?.error || 'Gagal diproses'),
            });
          }
        } catch (err: any) {
          failed.push({
            namaSiswa: st.name || entry.nopdkt,
            nopdkt: entry.nopdkt || resolvedSiswaId,
            reason: err?.message || 'Koneksi bermasalah',
          });
        }
      }

      let finalTabunganList: KeuanganTabungan[] = [];
      if (lastSnapshots) {
        if (Array.isArray(lastSnapshots.tagihanRows)) {
          const normTgh = deduplicateTagihanList(
            lastSnapshots.tagihanRows.map((r: any, idx: number) => normalizeTagihanRow(r, idx, students))
          );
          db.set('keuangan_tagihan', normTgh, { skipPush: true });
          db.set('TAGIHAN', normTgh, { skipPush: true });
        }
        if (Array.isArray(lastSnapshots.tabunganRows)) {
          const normTab = deduplicateTabunganList(
            lastSnapshots.tabunganRows.map((r: any, idx: number) => normalizeTabunganRow(r, idx, students))
          );
          finalTabunganList = recalculateTabunganBalances(normTab, students).rows;
          db.set('TABUNGAN', finalTabunganList, { skipPush: true });
          db.set('keuangan_tabungan', finalTabunganList, { skipPush: true });
        }
        if (Array.isArray(lastSnapshots.pembayaranRows)) {
          const normPay = deduplicatePembayaranList(
            lastSnapshots.pembayaranRows.map((r: any, idx: number) => normalizePembayaranRow(r, idx, students))
          );
          db.set('keuangan_pembayaran', normPay, { skipPush: true });
          db.set('keuangan_invoices', normPay, { skipPush: true });
          db.set('PEMBAYARAN', normPay, { skipPush: true });
        }
        if (Array.isArray(lastSnapshots.invoiceRows)) {
          db.set('INVOICE', lastSnapshots.invoiceRows, { skipPush: true });
        }
        if (Array.isArray(lastSnapshots.kasRows)) {
          db.set('keuangan_kas', lastSnapshots.kasRows, { skipPush: true });
          db.set('KAS', lastSnapshots.kasRows, { skipPush: true });
        }
      }

      await syncCoreSpreadsheetData({ force: true }).catch(() => {});
      if (finalTabunganList.length === 0) {
        try {
          const refreshedTab = await fetchSheetDataWithGvizFallback('TABUNGAN', targetSsId, {
            force: true,
            bypassRecent: true,
            scriptUrl: activeGasUrl || undefined,
          });
          if (Array.isArray(refreshedTab.data) && refreshedTab.data.length > 0) {
            const normTab = deduplicateTabunganList(
              refreshedTab.data.map((r: any, idx: number) => normalizeTabunganRow(r, idx, students))
            );
            finalTabunganList = recalculateTabunganBalances(normTab, students).rows;
          }
        } catch {
          // keep current
        }
      }

      if (finalTabunganList.length > 0) {
        onSaved(finalTabunganList);
      }
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'TAGIHAN' } }));
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'PEMBAYARAN' } }));
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'TABUNGAN' } }));
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'KAS' } }));
      window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'BATCH_TARIK_BAYAR', count: succeeded.length } }));

      if (failed.length === 0) {
        onClose();
      }

      const totalPaidActual = succeeded.reduce((s, x) => s + x.nominal, 0);
      const totalInvoicesCreated = succeeded.reduce((s, x) => s + x.invoiceIds.length, 0);
      const sampleInv = succeeded.flatMap((x) => x.invoiceIds).slice(0, 5).join(', ');

      await Swal.fire({
        icon: failed.length === 0 ? 'success' : (succeeded.length > 0 ? 'warning' : 'error'),
        title: failed.length === 0
          ? `Tarik & Bayar Selesai (${succeeded.length} Siswa)`
          : `Selesai Sebagian (${succeeded.length} Berhasil, ${failed.length} Gagal)`,
        html: `
          <div class="text-left text-xs space-y-2">
            <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1">
              <div class="flex justify-between"><span>Siswa Berhasil Dibayar:</span> <strong>${succeeded.length} siswa</strong></div>
              <div class="flex justify-between"><span>Baris Terbuat Per Sheet (5 Sheet):</span> <strong>${totalInvoicesCreated} transaksi</strong></div>
              <div class="flex justify-between"><span>Total Tarik &amp; Bayar:</span> <strong class="font-mono">${fmtRp(totalPaidActual)}</strong></div>
              ${sampleInv ? `<div class="pt-1 border-t border-emerald-200 text-[11px] font-mono break-all">Contoh Invoice: ${sampleInv}${totalInvoicesCreated > 5 ? ' ...' : ''}</div>` : ''}
            </div>
            ${failed.length > 0 ? `
              <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1 max-h-32 overflow-y-auto">
                <div class="font-bold">Daftar Gagal / Dilewati (${failed.length}):</div>
                ${failed.map((f) => `<div>• <b>${f.namaSiswa}</b> (${f.nopdkt}): ${f.reason}</div>`).join('')}
              </div>
            ` : ''}
          </div>
        `,
        confirmButtonColor: failed.length === 0 ? '#059669' : '#d97706',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitBatch = async () => {
    if (jenis === 'TARIK_BAYAR') {
      await handleExecuteTarikBayar();
      return;
    }
    if (totalSelectedCount === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Belum Ada Transaksi',
        text: 'Isi nominal (> Rp 0) dan centang minimal 1 siswa terlebih dahulu.',
      });
      return;
    }

    if (overdraftEntries.length > 0) {
      const sample = overdraftEntries
        .slice(0, 3)
        .map((e) => `${e.student.name} (${e.nopdkt || e.student.id}): saldo Rp ${e.currentSaldo.toLocaleString('id-ID')}, ditarik Rp ${e.nominal.toLocaleString('id-ID')}`)
        .join('<br>');
      Swal.fire({
        icon: 'error',
        title: 'Saldo Penarikan Tidak Cukup',
        html: `${overdraftEntries.length} siswa memiliki nominal penarikan melebihi saldo tersedia:<br><div class="mt-2 text-xs text-rose-700 text-left bg-rose-50 p-2.5 rounded-xl border border-rose-200">${sample}</div>`,
      });
      return;
    }

    const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    const confirmRes = await Swal.fire({
      icon: 'question',
      title: `Simpan ${totalSelectedCount} Transaksi Tabungan?`,
      html: `
        <div class="text-left text-xs space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div class="flex justify-between"><span>Tanggal:</span> <strong class="font-mono">${tanggal}</strong></div>
          <div class="flex justify-between"><span>Kelas:</span> <strong>${selectedKelas ? formatClassLabel(selectedKelas) : 'Semua Kelas'}</strong></div>
          <div class="flex justify-between"><span>Jenis Mutasi:</span> <strong class="${jenis === 'SETOR' ? 'text-emerald-700' : 'text-rose-700'}">${jenis}</strong></div>
          <div class="flex justify-between"><span>Jumlah Siswa:</span> <strong>${totalSelectedCount} siswa</strong></div>
          <div class="flex justify-between border-t border-slate-200 pt-1.5"><span>Total Nominal:</span> <strong class="font-mono text-slate-900">${fmtRp(totalSelectedNominal)}</strong></div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonColor: '#059669',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Simpan ke TABUNGAN',
      cancelButtonText: 'Batal',
    });
    if (!confirmRes.isConfirmed) return;

    setIsSubmitting(true);
    Swal.fire({
      title: 'Menyimpan Tabungan Massal...',
      html: `Mengirim <b>${totalSelectedCount}</b> mutasi tabungan ke Google Spreadsheet...`,
      allowOutsideClick: false,
      didOpen: () => Swal.showLoading(),
    });

    try {
      // Pull fresh TABUNGAN baseline first if possible to avoid ID collision
      let baseRows: any[] = [...liveTabungan];
      try {
        const freshRes = await fetchSheetDataWithGvizFallback('TABUNGAN', targetSsId, {
          force: true,
          bypassRecent: true,
          scriptUrl: activeGasUrl || undefined,
        });
        if (Array.isArray(freshRes.data) && freshRes.data.length > 0) {
          baseRows = freshRes.data.map((r: any, i: number) => normalizeTabunganRow(r, i, students));
        }
      } catch {
        // use liveTabungan
      }

      const maxNo = baseRows.reduce((m, r) => Math.max(m, parseNumeric((r as any)?.No ?? (r as any)?.no ?? 0)), baseRows.length);
      const nowIso = new Date().toISOString();
      const workingPool: any[] = [...baseRows];
      const newLocalItems: KeuanganTabungan[] = [];
      const formattedRecords: any[] = [];

      selectedEntries.forEach((entry, idx) => {
        const st = entry.student;
        const resolvedSiswaId = String(st.id || entry.nopdkt || st.nisn || st.nis || '').trim();
        const nopdktCode = entry.nopdkt || resolvedSiswaId;
        const tabId = generateStructuredTabunganId(jenis, tanggal, nopdktCode, workingPool);
        const ket = entry.catatan || defaultKeterangan.trim() || (jenis === 'SETOR' ? 'Tabungan' : 'Penarikan Tabungan');
        const prevSaldo = entry.currentSaldo;
        const nextSaldo = jenis === 'SETOR' ? prevSaldo + entry.nominal : prevSaldo - entry.nominal;
        const newNo = maxNo + idx + 1;

        const itemObj: KeuanganTabungan & { NoPDKT?: string; nopdkt?: string } = {
          id: tabId,
          no: newNo,
          No: newNo,
          tabunganId: tabId,
          siswaId: resolvedSiswaId,
          NoPDKT: nopdktCode,
          nopdkt: nopdktCode,
          nisn: st.nisn || '',
          namaSiswa: st.name || `Siswa (${nopdktCode})`,
          kelasNama: st.class || '',
          studentClass: st.class || '',
          tanggal,
          tglTransaksi: tanggal,
          jenisTransaksi: jenis,
          jenis,
          debit: jenis === 'SETOR' ? entry.nominal : 0,
          kredit: jenis === 'TARIK' ? entry.nominal : 0,
          nominal: entry.nominal,
          saldoSebelumnya: prevSaldo,
          saldoSesudahnya: nextSaldo,
          saldoAkhir: nextSaldo,
          saldo: nextSaldo,
          petugasId: petugasId.trim() || 'Bendahara',
          keterangan: ket,
          catatan: ket,
          status: 'SUKSES',
          createdBy: petugasId.trim() || 'Bendahara',
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        workingPool.push(itemObj);
        newLocalItems.push(itemObj);
        formattedRecords.push(formatTabunganForSheet(itemObj, newNo - 1));
      });

      const res = await fetch('/api/keuangan/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'TABUNGAN',
          records: formattedRecords,
          spreadsheetId: targetSsId,
          scriptUrl: activeGasUrl || undefined,
        }),
      });

      const parsed = await parseJsonResponseSafe(res);
      let createdIds: string[] = newLocalItems.map((x) => x.tabunganId || x.id);

      if (shouldFallbackToClientGateway(parsed) && isValidGasUrl(activeGasUrl)) {
        for (let i = 0; i < formattedRecords.length; i++) {
          const gasRes = await fetchFromGAS(activeGasUrl, {
            action: 'APPEND_ROW',
            table: 'TABUNGAN',
            sheetName: 'TABUNGAN',
            recordData: formattedRecords[i],
            spreadsheetId: targetSsId,
          });
          if (!gasRes || gasRes.success === false || gasRes.status === 'error' || gasRes.isHtml || gasRes.isOffline) {
            throw new Error(gasRes?.message || gasRes?.error || `Gagal mengirim baris ke-${i + 1} ke Google Apps Script.`);
          }
        }
      } else {
        const resJson = parsed.json;
        if (!res.ok || !parsed.isJson || !resJson?.success) {
          throw new Error(resJson?.error || resJson?.message || 'Gagal menyimpan transaksi massal ke Google Spreadsheet.');
        }
        if (Array.isArray(resJson.createdIds) && resJson.createdIds.length > 0) {
          createdIds = resJson.createdIds;
        }
      }

      // Refresh authoritative TABUNGAN list from sheet or recalculate locally
      let finalNormalizedList: KeuanganTabungan[] = [];
      try {
        const refreshed = await fetchSheetDataWithGvizFallback('TABUNGAN', targetSsId, {
          force: true,
          bypassRecent: true,
          scriptUrl: activeGasUrl || undefined,
        });
        if (Array.isArray(refreshed.data) && refreshed.data.length >= baseRows.length + newLocalItems.length) {
          const norm = deduplicateTabunganList(
            refreshed.data.map((r: any, idx: number) => normalizeTabunganRow(r, idx, students))
          );
          finalNormalizedList = recalculateTabunganBalances(norm, students).rows;
        }
      } catch {
        // fallback below
      }

      if (finalNormalizedList.length === 0) {
        const merged = deduplicateTabunganList([...baseRows, ...newLocalItems]);
        finalNormalizedList = recalculateTabunganBalances(merged, students).rows;
      }

      onSaved(finalNormalizedList);
      window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'TABUNGAN_BATCH', count: totalSelectedCount } }));
      onClose();

      const idPreview = createdIds.slice(0, 5).join(', ') + (createdIds.length > 5 ? ` (+${createdIds.length - 5} lainnya)` : '');
      Swal.fire({
        icon: 'success',
        title: `${totalSelectedCount} Transaksi Tabungan Tersimpan`,
        html: `
          <div class="text-left text-xs space-y-2 bg-emerald-50 p-3.5 rounded-xl border border-emerald-200 text-emerald-950">
            <div class="flex justify-between"><span>Tanggal:</span> <strong class="font-mono">${tanggal}</strong></div>
            <div class="flex justify-between"><span>Jenis:</span> <strong>${jenis}</strong></div>
            <div class="flex justify-between"><span>Jumlah Siswa:</span> <strong>${totalSelectedCount} siswa</strong></div>
            <div class="flex justify-between"><span>Total Nominal:</span> <strong class="font-mono">${fmtRp(totalSelectedNominal)}</strong></div>
            <div class="pt-1 border-t border-emerald-200">
              <span class="block text-emerald-800 font-semibold mb-0.5">ID Transaksi Terbuat:</span>
              <span class="font-mono text-[11px] break-all">${idPreview}</span>
            </div>
          </div>
        `,
        confirmButtonColor: '#059669',
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan Tabungan Massal',
        text: err?.message || 'Terjadi kesalahan saat mengirim transaksi ke Google Spreadsheet.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-6xl rounded-3xl border border-slate-200 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <Users size={20} />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">
                Input Tabungan Massal (Per Tanggal &amp; Per Kelas)
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                {jenis === 'TARIK_BAYAR'
                  ? 'Mode Tarik & Bayar: potong saldo tabungan siswa untuk bayar tagihan — otomatis mengisi 5 Sheet (Tagihan, Pembayaran, Invoice, Tabungan, Kas).'
                  : 'Isi setoran, penarikan, atau tarik bayar banyak siswa sekaligus dalam satu kelas pada tanggal tertentu.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isLoadingSaldo && (
              <span className="text-[11px] text-amber-700 font-bold flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 rounded-lg border border-amber-200">
                <RefreshCw size={12} className="animate-spin" />
                <span>Sinkron saldo...</span>
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              aria-label="Tutup modal"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Parameters Bar */}
        <div className="px-6 py-4 bg-slate-50/80 border-b border-slate-200 space-y-3 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Tanggal Transaksi</label>
              <div className="relative">
                <Calendar size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="date"
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-amber-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Kelas / Rombel</label>
              <select
                value={selectedKelas}
                onChange={(e) => setSelectedKelas(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-amber-500 focus:outline-none"
              >
                <option value="">Semua Kelas ({students.length})</option>
                {availableClasses.map((c) => (
                  <option key={c} value={c}>{formatClassLabel(c)}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Status Siswa</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-amber-500 focus:outline-none"
              >
                <option value="Aktif">Aktif</option>
                <option value="Semua">Semua Status</option>
                <option value="Pindah">Pindah</option>
                <option value="Lulus">Lulus</option>
                <option value="Keluar">Keluar</option>
                <option value="Tidak Aktif">Tidak Aktif</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">KJP / Non-KJP</label>
              <select
                value={bantuanFilter}
                onChange={(e) => setBantuanFilter(e.target.value as any)}
                className={`w-full px-2.5 py-2 border rounded-xl text-xs font-bold focus:outline-none ${
                  bantuanFilter === 'KJP'
                    ? 'bg-blue-50 border-blue-300 text-blue-800'
                    : bantuanFilter === 'NON_KJP' || bantuanFilter === 'NON_BANTUAN'
                    ? 'bg-slate-800 border-slate-800 text-white'
                    : bantuanFilter !== 'SEMUA'
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-white border-slate-200 text-slate-800 focus:border-amber-500'
                }`}
              >
                <option value="SEMUA">Semua Siswa</option>
                <option value="KJP">Khusus KJP+ ({kjpCounts.kjp})</option>
                <option value="NON_KJP">Non-KJP ({kjpCounts.nonKjp})</option>
                <option value="PIP">Khusus PIP ({kjpCounts.pip})</option>
                <option value="KJP_PIP">KJP+ &amp; PIP ({kjpCounts.kjpOrPip})</option>
                <option value="NON_BANTUAN">Reguler / Non-KJP &amp; PIP ({kjpCounts.nonBantuan})</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Jenis Mutasi</label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl">
                <button
                  type="button"
                  onClick={() => handleJenisChange('SETOR')}
                  className={`py-1.5 rounded-lg text-[10px] font-black transition flex items-center justify-center gap-0.5 cursor-pointer ${
                    jenis === 'SETOR' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowDownRight size={11} />
                  <span>SETOR</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleJenisChange('TARIK')}
                  className={`py-1.5 rounded-lg text-[10px] font-black transition flex items-center justify-center gap-0.5 cursor-pointer ${
                    jenis === 'TARIK' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowUpRight size={11} />
                  <span>TARIK</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleJenisChange('TARIK_BAYAR')}
                  className={`py-1.5 rounded-lg text-[10px] font-black transition flex items-center justify-center gap-0.5 cursor-pointer ${
                    jenis === 'TARIK_BAYAR' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="Tarik saldo tabungan untuk langsung bayar tagihan (otomatis mengisi 5 sheet)"
                >
                  <CreditCard size={11} />
                  <span>BAYAR</span>
                </button>
              </div>
            </div>

            {jenis === 'TARIK_BAYAR' ? (
              <div>
                <label className="block text-[11px] font-bold text-indigo-700 mb-1">Filter Pos Tagihan</label>
                <select
                  value={filterBiayaTagihan}
                  onChange={(e) => setFilterBiayaTagihan(e.target.value)}
                  className="w-full px-2.5 py-2 bg-indigo-50/70 border border-indigo-200 rounded-xl text-xs font-bold text-indigo-900 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">Semua Tagihan Terbuka</option>
                  {distinctOpenBiayaNames.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Keterangan Default</label>
                <input
                  type="text"
                  value={defaultKeterangan}
                  onChange={(e) => {
                    setDefaultKeterangan(e.target.value);
                    setIsCustomKet(true);
                  }}
                  placeholder={jenis === 'SETOR' ? 'Tabungan' : 'Penarikan Tabungan'}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:border-amber-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Petugas</label>
              <input
                type="text"
                value={petugasId}
                onChange={(e) => setPetugasId(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Quick Bulk Fill & Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200/80">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 max-w-xs">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama / NoPDKT / NIS di kelas ini..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <span className="text-[11px] font-bold text-slate-500">
                Menampilkan {studentRowsData.length} siswa
              </span>
              <button
                type="button"
                onClick={() => setBantuanFilter((prev) => (prev === 'KJP' ? 'SEMUA' : 'KJP'))}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  bantuanFilter === 'KJP'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-blue-50 hover:bg-blue-100 text-blue-800 border-blue-200'
                }`}
                title="Tampilkan khusus siswa penerima KJP+"
              >
                {bantuanFilter === 'KJP' ? `✓ Khusus KJP+ (${kjpCounts.kjp})` : `Khusus KJP+ (${kjpCounts.kjp})`}
              </button>
              <button
                type="button"
                onClick={() => setBantuanFilter((prev) => (prev === 'NON_KJP' ? 'SEMUA' : 'NON_KJP'))}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  bantuanFilter === 'NON_KJP'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
                title="Tampilkan khusus siswa Non-KJP (tidak menerima KJP+)"
              >
                {bantuanFilter === 'NON_KJP' ? `✓ Non-KJP (${kjpCounts.nonKjp})` : `Non-KJP (${kjpCounts.nonKjp})`}
              </button>
              {hiddenStatusMatchCount > 0 && (
                <button
                  type="button"
                  onClick={() => setStatusFilter('Semua')}
                  className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-bold transition cursor-pointer"
                >
                  +{hiddenStatusMatchCount} siswa status non-Aktif (Klik untuk Tampilkan Semua)
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {jenis === 'TARIK_BAYAR' ? (
                <>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 bg-white border border-slate-200 px-2.5 py-1.5 rounded-xl cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={onlyWithOpenTagihan}
                      onChange={(e) => setOnlyWithOpenTagihan(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>Punya Tagihan Saja</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleAutoFillBayarFromSaldo(false)}
                    className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black transition flex items-center gap-1 shadow-2xs cursor-pointer"
                    title="Auto centang & isi nominal bayar dari saldo tabungan hingga batas tagihan"
                  >
                    <Zap size={12} />
                    <span>Auto Isi Dari Saldo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAutoFillBayarFromSaldo(true)}
                    className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-[11px] font-bold transition cursor-pointer"
                    title="Centang hanya siswa yang saldo tabungannya cukup untuk melunasi seluruh tagihan terfilter"
                  >
                    Saldo Cukup Lunas
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2 py-1">
                    <span className="text-[10px] font-bold text-slate-500">Nominal Cepat:</span>
                    <input
                      type="number"
                      min={0}
                      step={1000}
                      value={bulkNominal || ''}
                      onChange={(e) => setBulkNominal(Math.max(0, Number(e.target.value) || 0))}
                      className="w-24 text-xs font-mono font-bold text-slate-800 focus:outline-none text-right"
                    />
                  </div>
                  {[5000, 10000, 20000, 50000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBulkNominal(preset)}
                      className={`px-2 py-1.5 rounded-lg text-[10px] font-mono font-bold border transition cursor-pointer ${
                        bulkNominal === preset
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {(preset / 1000)}rb
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleApplyNominalToVisible(true)}
                    className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-bold transition cursor-pointer"
                    title="Isi nominal cepat hanya ke siswa yang sudah dicentang"
                  >
                    Isi ke Dicentang
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyNominalToVisible(false)}
                    className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold transition cursor-pointer"
                    title="Centang dan isi nominal cepat ke seluruh siswa tampil"
                  >
                    Isi Semua Tampil
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => handleSelectAllVisible(true)}
                className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
              >
                <CheckSquare size={12} />
                <span>Centang Semua</span>
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className="px-2.5 py-1.5 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 rounded-xl text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
                title="Kosongkan semua centang & nominal"
              >
                <Eraser size={12} />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Student Table */}
        <div className="flex-1 overflow-y-auto overflow-x-auto bg-white">
          <table className="w-full text-xs text-left min-w-[820px]">
            <thead className="bg-slate-50 text-slate-600 uppercase font-black text-[10px] border-b border-slate-200 sticky top-0 z-10 tracking-wider">
              <tr>
                <th className="p-3 pl-5 w-10 text-center">Pilih</th>
                <th className="p-3 w-28">NoPDKT / NIS</th>
                <th className="p-3 min-w-[210px]">Nama Siswa &amp; Kelas</th>
                {jenis === 'TARIK_BAYAR' && (
                  <th className="p-3 min-w-[210px]">Tagihan Terbuka</th>
                )}
                <th className="p-3 w-36 text-right">Saldo Saat Ini</th>
                <th className="p-3 w-44 text-right">
                  {jenis === 'SETOR'
                    ? 'Nominal Setor (Rp)'
                    : jenis === 'TARIK'
                    ? 'Nominal Tarik (Rp)'
                    : 'Nominal Bayar (Rp)'}
                </th>
                <th className="p-3 min-w-[160px]">
                  {jenis === 'TARIK_BAYAR' ? 'Catatan Bayar (Opsional)' : 'Catatan Khusus'}
                </th>
                <th className="p-3 pr-5 w-40 text-right">Prediksi Saldo Akhir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {studentRowsData.length === 0 ? (
                <tr>
                  <td colSpan={jenis === 'TARIK_BAYAR' ? 8 : 7} className="p-12 text-center text-slate-400 space-y-2">
                    <Wallet size={30} className="mx-auto text-slate-300" />
                    <p className="font-bold text-slate-700 text-sm">Tidak Ada Siswa Ditemukan</p>
                    <p className="text-xs text-slate-400">
                      Ubah filter kelas, status siswa, atau kata kunci pencarian.
                    </p>
                    {hiddenStatusMatchCount > 0 && (
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => setStatusFilter('Semua')}
                          className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
                        >
                          Ditemukan {hiddenStatusMatchCount} Siswa Status Pindah/Non-Aktif — Tampilkan Semua Status
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ) : (
                studentRowsData.map((row, rowIdx) => {
                  const s = row.student;
                  const isChecked = row.draft.checked;
                  const canSelectBayar = jenis !== 'TARIK_BAYAR' || (row.currentSaldo > 0 && row.selectedSisa > 0);

                  return (
                    <React.Fragment key={row.key}>
                      <tr
                        className={`transition ${
                          row.isOverdraft
                            ? 'bg-rose-50/70'
                            : isChecked && row.nominal > 0
                            ? 'bg-emerald-50/40'
                            : jenis === 'TARIK_BAYAR' && !canSelectBayar
                            ? 'bg-slate-50/40 text-slate-500'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="p-2.5 pl-5 text-center">
                          <button
                            type="button"
                            disabled={!canSelectBayar}
                            onClick={() => {
                              if (!canSelectBayar) return;
                              const nextChecked = !isChecked;
                              let nextNom = row.nominal;
                              if (nextChecked && row.nominal === 0) {
                                nextNom =
                                  jenis === 'TARIK_BAYAR'
                                    ? Math.min(row.selectedSisa, row.currentSaldo)
                                    : bulkNominal > 0
                                    ? bulkNominal
                                    : 0;
                              }
                              updateRowDraft(row.key, { checked: nextChecked, nominal: nextNom });
                            }}
                            className={`p-1 rounded-lg transition ${
                              !canSelectBayar
                                ? 'text-slate-200 cursor-not-allowed'
                                : isChecked
                                ? 'text-emerald-600 cursor-pointer'
                                : 'text-slate-300 hover:text-slate-500 cursor-pointer'
                            }`}
                            title={
                              !canSelectBayar
                                ? row.currentSaldo <= 0
                                  ? 'Saldo tabungan Rp 0'
                                  : 'Tidak ada tagihan terbuka'
                                : `Pilih ${s.name}`
                            }
                            aria-label={`Pilih ${s.name}`}
                          >
                            {isChecked ? <CheckSquare size={17} /> : <Square size={17} />}
                          </button>
                        </td>

                        <td className="p-2.5 font-mono">
                          <div className="font-bold text-slate-800 text-xs">{row.nopdkt || '-'}</div>
                          {s.nis && s.nis !== row.nopdkt && (
                            <div className="text-[10px] text-slate-400">NIS: {s.nis}</div>
                          )}
                        </td>

                        <td className="p-2.5">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span className="truncate">{s.name}</span>
                            {s.status && String(s.status).trim().toLowerCase() !== 'aktif' && (
                              <span className="text-[10px] font-black text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                                {s.status}
                              </span>
                            )}
                            {row.isKjp && (
                              <span className="text-[10px] font-black text-blue-700">• KJP+</span>
                            )}
                            {row.isPip && (
                              <span className="text-[10px] font-black text-amber-700">• PIP</span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-medium">
                            {formatClassLabel(s.class || '-')}
                          </div>
                        </td>

                        {jenis === 'TARIK_BAYAR' && (
                          <td className="p-2.5">
                            {row.openBills.length === 0 ? (
                              <span className="text-[11px] text-slate-400 font-medium">Tidak ada tunggakan</span>
                            ) : (
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono font-black text-rose-700 text-xs">
                                    {fmtRp(row.selectedSisa)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => updateRowDraft(row.key, { expanded: !row.expanded })}
                                    className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <span>{row.selectedBills.length}/{row.openBills.length} item</span>
                                    {row.expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                                  </button>
                                </div>
                                <div className="text-[10px] text-slate-500 truncate max-w-[210px]">
                                  {row.selectedBills.map((b) => b.namaBiaya).join(', ') || 'Tidak ada dipilih'}
                                </div>
                              </div>
                            )}
                          </td>
                        )}

                        <td className="p-2.5 text-right font-mono tabular-nums font-bold text-slate-700">
                          {fmtRp(row.currentSaldo)}
                        </td>

                        <td className="p-2.5 text-right">
                          <input
                            ref={(el) => {
                              nominalInputRefs.current[row.key] = el;
                            }}
                            type="number"
                            min={0}
                            step={500}
                            disabled={jenis === 'TARIK_BAYAR' && !canSelectBayar}
                            value={row.nominal > 0 ? row.nominal : ''}
                            placeholder="0"
                            onChange={(e) => handleNominalChange(row.key, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const nextRow = studentRowsData[rowIdx + 1];
                                if (nextRow) {
                                  nominalInputRefs.current[nextRow.key]?.focus();
                                  nominalInputRefs.current[nextRow.key]?.select();
                                }
                              }
                            }}
                            className={`w-full px-3 py-1.5 rounded-xl border text-right font-mono tabular-nums font-bold text-xs focus:outline-none transition ${
                              jenis === 'TARIK_BAYAR' && !canSelectBayar
                                ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                : row.isOverdraft
                                ? 'bg-rose-50 border-rose-400 text-rose-800 focus:ring-2 focus:ring-rose-500/20'
                                : isChecked && row.nominal > 0
                                ? 'bg-white border-emerald-400 text-emerald-800 focus:ring-2 focus:ring-emerald-500/20'
                                : 'bg-slate-50 border-slate-200 text-slate-800 focus:bg-white focus:border-amber-500'
                            }`}
                          />
                        </td>

                        <td className="p-2.5">
                          <input
                            type="text"
                            disabled={jenis === 'TARIK_BAYAR' && !canSelectBayar}
                            value={row.draft.catatan}
                            onChange={(e) => updateRowDraft(row.key, { catatan: e.target.value })}
                            placeholder={
                              jenis === 'TARIK_BAYAR'
                                ? (row.isLunasPrediction ? 'Pelunasan otomatis...' : 'Otomatis sesuai status...')
                                : defaultKeterangan || 'Catatan...'
                            }
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 placeholder-slate-400 focus:bg-white focus:border-amber-500 focus:outline-none disabled:opacity-50"
                          />
                        </td>

                        <td className="p-2.5 pr-5 text-right font-mono tabular-nums">
                          {row.isOverSaldo ? (
                            <div className="text-rose-700 font-black flex items-center justify-end gap-1">
                              <AlertTriangle size={12} />
                              <span>Saldo Kurang</span>
                            </div>
                          ) : row.isOverTagihan ? (
                            <div className="text-rose-700 font-black flex items-center justify-end gap-1">
                              <AlertTriangle size={12} />
                              <span>Melebihi Tagihan</span>
                            </div>
                          ) : isChecked && row.nominal > 0 ? (
                            <div>
                              <div className="font-black text-emerald-700">{fmtRp(row.predictedSaldo)}</div>
                              {jenis === 'TARIK_BAYAR' && (
                                <div className={`text-[10px] font-sans font-bold ${row.isLunasPrediction ? 'text-emerald-700' : 'text-amber-700'}`}>
                                  {row.isLunasPrediction ? 'Prediksi: LUNAS' : 'Prediksi: SEBAGIAN'}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-slate-400">{fmtRp(row.currentSaldo)}</div>
                          )}
                        </td>
                      </tr>

                      {jenis === 'TARIK_BAYAR' && row.expanded && row.openBills.length > 0 && (
                        <tr className="bg-indigo-50/40">
                          <td colSpan={8} className="px-10 py-2.5 border-b border-indigo-100">
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-bold text-indigo-900">
                                Rincian Tagihan Terbuka — {s.name} ({row.nopdkt || s.id}):
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                {row.openBills.map((b) => {
                                  const bId = String(b.tagihanId || b.id);
                                  const isIncluded = !row.draft.excludedTagihanIds?.[bId];
                                  return (
                                    <label
                                      key={bId}
                                      className={`flex items-center justify-between gap-2 p-2 rounded-xl border text-[11px] cursor-pointer transition ${
                                        isIncluded
                                          ? 'bg-white border-indigo-200 text-slate-800'
                                          : 'bg-slate-100 border-slate-200 text-slate-400'
                                      }`}
                                    >
                                      <span className="flex items-center gap-2 min-w-0">
                                        <input
                                          type="checkbox"
                                          checked={isIncluded}
                                          onChange={() => handleToggleStudentBill(row.key, bId, row.openBills, row.currentSaldo)}
                                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                        />
                                        <span className="truncate font-semibold">
                                          {b.namaBiaya} {b.tanggalTagihan ? `(${b.tanggalTagihan})` : b.periode ? `(${b.periode})` : ''}
                                        </span>
                                      </span>
                                      <span className="font-mono font-bold shrink-0">
                                        {fmtRp(Number(b.sisaTagihan || 0))}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Sticky Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={15} className={totalSelectedCount > 0 ? 'text-emerald-600' : 'text-slate-400'} />
              <span className="text-slate-600">Terpilih:</span>
              <strong className="font-black text-slate-900 font-mono tabular-nums">
                {jenis === 'TARIK_BAYAR'
                  ? `${totalSelectedCount} siswa (${totalSelectedBills} tagihan)`
                  : `${totalSelectedCount} siswa`}
              </strong>
            </div>
            <div className="h-4 w-px bg-slate-300 hidden sm:block" />
            <div className="flex items-center gap-1.5">
              <span className="text-slate-600">
                {jenis === 'TARIK_BAYAR' ? 'Total Tarik & Bayar:' : `Total ${jenis}:`}
              </span>
              <strong className={`font-black font-mono tabular-nums text-sm ${
                jenis === 'SETOR'
                  ? 'text-emerald-700'
                  : jenis === 'TARIK_BAYAR'
                  ? 'text-indigo-700'
                  : 'text-rose-700'
              }`}>
                {fmtRp(totalSelectedNominal)}
              </strong>
            </div>
            {overdraftEntries.length > 0 && (
              <div className="flex items-center gap-1 text-rose-700 font-bold">
                <AlertTriangle size={14} />
                <span>
                  {overdraftEntries.length} siswa melebihi {jenis === 'TARIK_BAYAR' ? 'saldo / tagihan' : 'saldo'}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5 self-end sm:self-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSubmitBatch}
              disabled={isSubmitting || totalSelectedCount === 0 || overdraftEntries.length > 0}
              className={`px-5 py-2.5 rounded-xl text-xs font-black shadow-sm transition flex items-center gap-2 cursor-pointer ${
                isSubmitting || totalSelectedCount === 0 || overdraftEntries.length > 0
                  ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                  : jenis === 'TARIK_BAYAR'
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95'
                  : 'bg-slate-900 hover:bg-slate-800 text-white active:scale-95'
              }`}
            >
              {jenis === 'TARIK_BAYAR' ? <CreditCard size={15} /> : <Save size={15} />}
              <span>
                {isSubmitting
                  ? jenis === 'TARIK_BAYAR'
                    ? 'Memproses 5 Sheet...'
                    : 'Menyimpan...'
                  : jenis === 'TARIK_BAYAR'
                  ? `Bayar Via Tabungan (${totalSelectedCount > 0 ? totalSelectedCount + ' Siswa • ' : ''}5 Sheet)`
                  : `Simpan ${totalSelectedCount > 0 ? totalSelectedCount + ' ' : ''}Transaksi Tabungan`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
