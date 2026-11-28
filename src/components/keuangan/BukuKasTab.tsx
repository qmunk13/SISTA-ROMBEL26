import React, { useState, useMemo, useEffect } from 'react';
import { 
  DollarSign, Plus, ArrowDownLeft, ArrowUpRight, Search, 
  FileSpreadsheet, Printer, Trash2, X,
  Receipt, RefreshCw,
  ChevronDown, ChevronRight, ChevronLeft, Wallet
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { useStore } from '../../store';
import { KeuanganKas, KeuanganInvoice, KeuanganTabungan, KeuanganTagihan } from '../../data/keuanganSeed';
import { exportToExcel } from '../../lib/excel';
import { 
  generateStructuredKasId,
  deduplicateKasList, 
  normalizePembayaranRow, 
  deduplicatePembayaranList,
  normalizeTagihanRow,
  deduplicateTagihanList,
  normalizeTabunganRow,
  deduplicateTabunganList,
  summarizeTabunganTotals,
  parseNumeric
} from '../../lib/keuanganNormalizers';
import { extractDerivedRefsFromText, isDerivedKasEntry, isTagihanDerivedKasEntry } from '../../lib/kasSyncEngine';
import { buildStudentIdentityTokens, computeStudentTabunganBalance } from '../../lib/tabunganPaymentEngine';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';
import { parseJsonResponseSafe } from '../../lib/browserSheetGateway';

function loadNormalizedKas(): KeuanganKas[] {
  const rawLocal = db.get<any>('keuangan_kas') || [];
  const rawSheet = db.get<any>('KAS') || [];
  const source = Array.isArray(rawLocal) && rawLocal.length > 0 ? rawLocal : (Array.isArray(rawSheet) ? rawSheet : []);
  return deduplicateKasList(source);
}

function loadNormalizedTagihan(studentsList?: any[]): KeuanganTagihan[] {
  const raw = db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [];
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const norm = raw.map((r: any, idx: number) => normalizeTagihanRow(r, idx, studentsList));
  return deduplicateTagihanList(norm);
}

function loadNormalizedPembayaran(studentsList?: any[]): KeuanganInvoice[] {
  const raw = db.get<any>('keuangan_pembayaran') || db.get<any>('PEMBAYARAN') || db.get<any>('keuangan_invoices') || [];
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const norm = raw.map((r: any, idx: number) => normalizePembayaranRow(r, idx, studentsList));
  return deduplicatePembayaranList(norm);
}

function loadNormalizedTabungan(studentsList?: any[]): KeuanganTabungan[] {
  const sheetRows = db.get<any>('TABUNGAN') || [];
  const localRows = db.get<any>('keuangan_tabungan') || [];
  const raw = Array.isArray(sheetRows) && sheetRows.length > 0
    ? sheetRows
    : (Array.isArray(localRows) ? localRows : []);
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const norm = raw.map((r: any, idx: number) => normalizeTabunganRow(r, idx, studentsList));
  return deduplicateTabunganList(norm);
}

let lastAutoKasSyncAt = 0;
let autoKasSyncInFlight = false;

export default function BukuKasTab() {
  const students = useStore(s => s.students);
  const [kasList, setKasList] = useState<KeuanganKas[]>(() => loadNormalizedKas());
  const [tagihanList, setTagihanList] = useState<KeuanganTagihan[]>(() => loadNormalizedTagihan(useStore.getState().students));
  const [pembayaranList, setPembayaranList] = useState<KeuanganInvoice[]>(() => loadNormalizedPembayaran(useStore.getState().students));
  const [tabunganList, setTabunganList] = useState<KeuanganTabungan[]>(() => loadNormalizedTabungan(useStore.getState().students));
  const [isSyncing, setIsSyncing] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterJenis, setFilterJenis] = useState<string>('SEMUA');
  const [filterKategori, setFilterKategori] = useState<string>('SEMUA');
  const [groupByMode, setGroupByMode] = useState<'CATEGORY' | 'DATE_CATEGORY'>('CATEGORY');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // Form State
  const [formData, setFormData] = useState({
    tanggal: new Date().toISOString().slice(0, 10),
    jenis: 'MASUK' as 'MASUK' | 'KELUAR',
    kategori: 'Infaq / Sumbangan',
    nopdkt: '',
    nominal: '',
    keterangan: '',
    petugas: 'Bendahara Sekolah',
    referensi: ''
  });
  const [ambilDariTabungan, setAmbilDariTabungan] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const refreshAllFinance = () => {
      const currentStudents = useStore.getState().students || [];
      const normKas = loadNormalizedKas();
      const normTagihan = loadNormalizedTagihan(currentStudents);
      const normBayar = loadNormalizedPembayaran(currentStudents);
      const normTabungan = loadNormalizedTabungan(currentStudents);
      setKasList(normKas);
      setTagihanList(normTagihan);
      setPembayaranList(normBayar);
      setTabunganList(normTabungan);

      // Persist normalized kas if raw items had capitalized keys without lowercase jenis/nominal
      const rawStored = db.get<any>('keuangan_kas') || [];
      if (rawStored.length > 0 && !rawStored[0]?.jenis && normKas.length > 0) {
        db.set('keuangan_kas', normKas, { skipPush: true });
      }
      return { normKas, normTagihan, normBayar, normTabungan };
    };

    refreshAllFinance();

    // Auto-sync from Google Spreadsheet so KAS, TAGIHAN, PEMBAYARAN, & TABUNGAN are always up to date;
    // If Sheet KAS is still missing derived KM_ (PEMBAYARAN) or KK_ (TAGIHAN) rows,
    // automatically backfill Sheet KAS in background without reviving deleted manual rows.
    syncCoreSpreadsheetData({ force: true })
      .then(async () => {
        if (cancelled) return;
        const { normKas, normTagihan, normBayar } = refreshAllFinance();

        const kasIdsUpper = new Set(normKas.map((k) => String(k.id || '').trim().toUpperCase()));
        const kasRefsUpper = new Set<string>();
        normKas.forEach((k) => {
          if (k.referensi && k.referensi !== '-') kasRefsUpper.add(String(k.referensi).trim().toUpperCase());
          extractDerivedRefsFromText(k.keterangan).forEach((ref) => kasRefsUpper.add(ref));
        });

        const hasMissingPembayaran = normBayar.some((inv) => {
          const nom = parseNumeric(inv.total ?? inv.nominal ?? 0);
          if (nom <= 0) return false;
          const payId = String(inv.pembayaranId || inv.id || '').trim().toUpperCase();
          const invRef = String(inv.invoiceId || payId).trim().toUpperCase();
          if (!payId && !invRef) return false;
          return !kasIdsUpper.has(`KAS_BYR_${payId}`) &&
            !kasIdsUpper.has(payId) &&
            !kasRefsUpper.has(payId) &&
            !kasRefsUpper.has(invRef);
        });

        const hasMissingTagihan = normTagihan.some((t) => {
          const nom = parseNumeric(t.totalTagihan ?? t.nominalAsli ?? t.nominal ?? 0);
          if (nom <= 0) return false;
          const tId = String(t.tagihanId || t.id || '').trim().toUpperCase();
          if (!tId) return false;
          return !kasIdsUpper.has(`KAS_TGH_${tId}`) &&
            !kasIdsUpper.has(tId) &&
            !kasRefsUpper.has(tId);
        });

        if ((hasMissingPembayaran || hasMissingTagihan) && !autoKasSyncInFlight && Date.now() - lastAutoKasSyncAt > 20000) {
          autoKasSyncInFlight = true;
          lastAutoKasSyncAt = Date.now();
          try {
            const res = await fetch('/api/keuangan/sync-buku-kas', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({})
            });
            const parsed = await parseJsonResponseSafe(res);
            if (!cancelled && res.ok && parsed.isJson && parsed.json?.success) {
              await syncCoreSpreadsheetData({ force: true }).catch(() => {});
              if (!cancelled) refreshAllFinance();
            }
          } catch {
            // Silent fallback: combinedKasList still displays derived rows in UI
          } finally {
            autoKasSyncInFlight = false;
          }
        }
      })
      .catch(() => {});

    const handleDbUpdated = (e: any) => {
      const key = e.detail?.key;
      if (!key || key === 'keuangan_kas' || key === 'KAS' || key === 'keuangan_tagihan' || key === 'TAGIHAN' || key === 'keuangan_pembayaran' || key === 'PEMBAYARAN' || key === 'keuangan_invoices' || key === 'TABUNGAN' || key === 'keuangan_tabungan' || key === 'keuangan_all' || key === 'all_synced' || key === 'all') {
        refreshAllFinance();
      }
    };
    const handleCleared = () => {
      setKasList([]);
      setTagihanList([]);
      setPembayaranList([]);
      setTabunganList([]);
    };
    window.addEventListener('erp-db-updated', handleDbUpdated);
    window.addEventListener('erp-db-synced', refreshAllFinance);
    window.addEventListener('erp-keuangan-updated', refreshAllFinance);
    window.addEventListener('erp-keuangan-cleared', handleCleared);
    return () => {
      cancelled = true;
      window.removeEventListener('erp-db-updated', handleDbUpdated);
      window.removeEventListener('erp-db-synced', refreshAllFinance);
      window.removeEventListener('erp-keuangan-updated', refreshAllFinance);
      window.removeEventListener('erp-keuangan-cleared', handleCleared);
    };
  }, []);

  const resolveStudentNopdkt = useMemo(() => {
    const map = new Map<string, string>();
    (students || []).forEach((s: any) => {
      const nop = String(s?.nopdkt || s?.NoPDKT || s?.noPdkt || s?.nis || '').replace(/^'+/, '').trim().toUpperCase();
      if (!nop) return;
      if (s.id) map.set(String(s.id).trim().toUpperCase(), nop);
      if (s.nis) map.set(String(s.nis).trim().toUpperCase(), nop);
      if (s.nisn) map.set(String(s.nisn).trim().toUpperCase(), nop);
      map.set(nop, nop);
    });
    return (row: any, ...refs: string[]): string => {
      const candidates = [
        row?.nopdkt, row?.NoPDKT, row?.noPdkt, row?.siswaId, row?.SiswaID, row?.nis
      ].filter(Boolean).map(v => String(v).replace(/^'+/, '').trim().toUpperCase());
      for (const c of candidates) {
        if (map.has(c)) return map.get(c)!;
        const stripped = c.replace(/^SIS_?/i, '');
        if (stripped) {
          return /^\d+$/.test(stripped) && stripped.length < 3 ? stripped.padStart(3, '0') : stripped;
        }
      }
      for (const r of refs) {
        const m = String(r || '').trim().match(/^(?:TAG|TGH|BAY|BYR|INV|TAB|TAR|KM|KK)_([A-Za-z0-9]+)_/i);
        if (m && m[1]) {
          const tok = m[1].toUpperCase();
          return /^\d+$/.test(tok) && tok.length < 3 ? tok.padStart(3, '0') : tok;
        }
      }
      return '';
    };
  }, [students]);

  // Combine:
  // 1. Operational KAS (dari Sheet KAS)
  // 2. Tagihan Siswa -> Otomatis menjadi Kas Keluar (KK_NOPDKT_seq), dikelompokkan per Nama Tagihan
  // 3. Invoice / Pembayaran Siswa -> Otomatis menjadi Kas Masuk (KM_NOPDKT_seq)
  const combinedKasList = useMemo(() => {
    const existingRefs = new Set<string>();
    const existingIds = new Set<string>();
    kasList.forEach(k => {
      if (k.id) existingIds.add(String(k.id).trim().toUpperCase());
      if (k.referensi && k.referensi !== '-') existingRefs.add(String(k.referensi).trim().toUpperCase());
      extractDerivedRefsFromText(k.keterangan).forEach(ref => existingRefs.add(ref));
    });

    const runningSnapshot: any[] = [...kasList];

    // Derive Kas Keluar from TAGIHAN if not already in kasList
    const derivedFromTagihan: KeuanganKas[] = [];
    tagihanList.forEach((t, idx) => {
      const nom = parseNumeric(t.totalTagihan ?? t.nominalAsli ?? t.nominal ?? 0);
      if (nom <= 0) return;
      const tId = String(t.tagihanId || t.id || `TAG_${idx + 1}`).trim();
      const legacyKasId = `KAS_TGH_${tId}`;
      if (existingIds.has(legacyKasId.toUpperCase()) || existingIds.has(tId.toUpperCase()) || existingRefs.has(tId.toUpperCase())) {
        return;
      }
      const tglKeluar = t.tanggalTagihan || (t.createdAt ? String(t.createdAt).slice(0, 10) : new Date().toISOString().slice(0, 10));
      const studentNopdkt = resolveStudentNopdkt(t, tId);
      const kasId = generateStructuredKasId('KELUAR', tglKeluar, runningSnapshot, studentNopdkt);
      const namaBiaya = String(t.namaBiaya || (t as any).posBiaya || 'Tagihan Biaya Siswa').trim() || 'Tagihan Biaya Siswa';
      const periodeStr = t.periode ? ` (${t.periode})` : '';
      const kelasStr = t.kelasNama ? ` (${t.kelasNama})` : '';

      const derivedRow: KeuanganKas = {
        id: kasId,
        tanggal: tglKeluar,
        kategori: namaBiaya,
        jenis: 'KELUAR',
        nominal: nom,
        keterangan: `Tagihan: ${namaBiaya}${periodeStr} - ${t.namaSiswa || 'Siswa'}${kelasStr}`,
        petugas: t.petugasId || 'Bendahara Sekolah',
        referensi: tId,
        saldo: 0,
        createdAt: t.createdAt || tglKeluar || new Date().toISOString()
      };
      derivedFromTagihan.push(derivedRow);
      runningSnapshot.push({ ...derivedRow, NoPDKT: studentNopdkt });
    });

    // Derive Kas Masuk from Pembayaran/Invoice if not already in kasList
    const derivedFromPembayaran: KeuanganKas[] = [];
    pembayaranList.forEach((inv, idx) => {
      const nom = parseNumeric(inv.total ?? inv.nominal ?? 0);
      if (nom <= 0) return;
      const payId = String(inv.pembayaranId || inv.id || `BAY_${idx + 1}`).trim();
      const invRef = String(inv.invoiceId || payId).trim();
      const legacyKasId = `KAS_BYR_${payId}`;
      if (existingIds.has(legacyKasId.toUpperCase()) || existingIds.has(payId.toUpperCase()) || existingRefs.has(payId.toUpperCase()) || existingRefs.has(invRef.toUpperCase())) {
        return; // Already present in kasList from sheet KAS
      }
      const tglMasuk = inv.tanggal || inv.tglBayar || new Date().toISOString().slice(0, 10);
      const studentNopdkt = resolveStudentNopdkt(inv, payId, invRef);
      const kasId = generateStructuredKasId('MASUK', tglMasuk, runningSnapshot, studentNopdkt);
      const ketBase = inv.catatan || inv.keterangan || 'Pembayaran Tagihan';
      const ketFull = inv.namaSiswa && !ketBase.toLowerCase().includes(inv.namaSiswa.toLowerCase())
        ? `${ketBase} - ${inv.namaSiswa}${inv.namaKelas ? ` (${inv.namaKelas})` : ''}`
        : ketBase;

      const derivedRow: KeuanganKas = {
        id: kasId,
        tanggal: tglMasuk,
        kategori: 'Pembayaran Siswa',
        jenis: 'MASUK',
        nominal: nom,
        keterangan: `Pembayaran: ${ketFull} - Kwitansi: ${invRef}`,
        petugas: inv.petugasId || inv.createdBy || 'Kasir Keuangan',
        referensi: invRef,
        saldo: 0,
        createdAt: inv.createdAt || inv.tanggal || new Date().toISOString()
      };
      derivedFromPembayaran.push(derivedRow);
      runningSnapshot.push({ ...derivedRow, NoPDKT: studentNopdkt });
    });

    const merged = [...kasList, ...derivedFromTagihan, ...derivedFromPembayaran];
    const sorted = merged.sort((a, b) => {
      const tA = new Date(a.tanggal).getTime() || 0;
      const tB = new Date(b.tanggal).getTime() || 0;
      if (tA !== tB) return tA - tB;
      return String(a.id).localeCompare(String(b.id), 'id', { numeric: true });
    });

    let runningBalance = 0;
    return sorted.map(item => {
      const nom = parseNumeric(item.nominal);
      if (item.jenis === 'MASUK') {
        runningBalance += nom;
      } else {
        runningBalance -= nom;
      }
      return { ...item, nominal: nom, saldo: runningBalance };
    });
  }, [kasList, tagihanList, pembayaranList, resolveStudentNopdkt]);

  const saveKasList = (newList: KeuanganKas[]) => {
    // Recompute cumulative balance in chronological order for local KAS cache ONLY.
    // Never enqueue full-sheet autoSync push from local client state to avoid overwriting concurrent Sheet KAS writes.
    let runningBalance = 0;
    const sorted = [...newList].sort((a, b) => new Date(a.tanggal).getTime() - new Date(b.tanggal).getTime());
    const withBalance = sorted.map(item => {
      const nom = parseNumeric(item.nominal);
      if (item.jenis === 'MASUK') {
        runningBalance += nom;
      } else {
        runningBalance -= nom;
      }
      return { ...item, nominal: nom, saldo: runningBalance };
    });

    setKasList(withBalance);
    db.set('keuangan_kas', withBalance, { skipPush: true });
    db.set('KAS', withBalance.map((k, idx) => ({
      KasID: k.id || generateStructuredKasId(k.jenis, k.tanggal, withBalance.slice(0, idx), resolveStudentNopdkt(k, k.referensi || '')),
      Tanggal: k.tanggal,
      Kategori: k.kategori,
      Jenis: k.jenis,
      Masuk: k.jenis === 'MASUK' ? k.nominal : 0,
      Keluar: k.jenis === 'KELUAR' ? k.nominal : 0,
      Nominal: k.nominal,
      Debit: k.jenis === 'MASUK' ? k.nominal : 0,
      Kredit: k.jenis === 'KELUAR' ? k.nominal : 0,
      Saldo: k.saldo,
      Keterangan: k.keterangan,
      Petugas: k.petugas,
      Referensi: k.referensi || '-',
      Status: 'SUKSES',
      CreatedAt: k.createdAt
    })), { skipPush: true });

    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_kas' } }));
  };

  // Summaries (Termasuk Pembayaran Siswa dari Sheet PEMBAYARAN & Kas Operasional dari Sheet KAS)
  const totalMasuk = useMemo(() => {
    return combinedKasList.filter(k => k.jenis === 'MASUK').reduce((acc, k) => acc + parseNumeric(k.nominal), 0);
  }, [combinedKasList]);

  const totalKeluar = useMemo(() => {
    return combinedKasList.filter(k => k.jenis === 'KELUAR').reduce((acc, k) => acc + parseNumeric(k.nominal), 0);
  }, [combinedKasList]);

  const countMasuk = useMemo(() => combinedKasList.filter(k => k.jenis === 'MASUK').length, [combinedKasList]);
  const countKeluar = useMemo(() => combinedKasList.filter(k => k.jenis === 'KELUAR').length, [combinedKasList]);

  const saldoKas = totalMasuk - totalKeluar;
  const tabunganStats = useMemo(() => summarizeTabunganTotals(tabunganList), [tabunganList]);
  const totalDanaBendahara = saldoKas + tabunganStats.totalNet;

  const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

  // Filtered List
  const filteredKas = useMemo(() => {
    return [...combinedKasList].reverse().filter(k => {
      const matchSearch = (k.keterangan || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (k.petugas || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (k.referensi || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (k.kategori || '').toLowerCase().includes(searchTerm.toLowerCase());
      
      const matchJenis = filterJenis === 'SEMUA' || k.jenis === filterJenis;
      const matchKategori = filterKategori === 'SEMUA' || k.kategori === filterKategori;

      return matchSearch && matchJenis && matchKategori;
    });
  }, [combinedKasList, searchTerm, filterJenis, filterKategori]);

  // Group filtered transactions by Nama Tagihan / Kategori (or Tanggal + Kategori)
  const groupedKasList = useMemo(() => {
    const groupMap = new Map<string, {
      groupKey: string;
      tanggal: string;
      minTanggal: string;
      maxTanggal: string;
      kategori: string;
      totalMasuk: number;
      totalKeluar: number;
      endingSaldo: number;
      items: KeuanganKas[];
    }>();

    filteredKas.forEach((row) => {
      const tgl = String(row.tanggal || '-').slice(0, 10);
      const kat = String(row.kategori || 'Umum').trim() || 'Umum';
      const groupKey = groupByMode === 'CATEGORY' ? kat : `${tgl}__${kat}`;
      let existing = groupMap.get(groupKey);
      if (!existing) {
        existing = {
          groupKey,
          tanggal: tgl,
          minTanggal: tgl,
          maxTanggal: tgl,
          kategori: kat,
          totalMasuk: 0,
          totalKeluar: 0,
          endingSaldo: Number(row.saldo ?? 0),
          items: []
        };
        groupMap.set(groupKey, existing);
      } else if (tgl && tgl !== '-') {
        if (existing.minTanggal === '-' || tgl < existing.minTanggal) existing.minTanggal = tgl;
        if (existing.maxTanggal === '-' || tgl > existing.maxTanggal) existing.maxTanggal = tgl;
        existing.tanggal = existing.minTanggal === existing.maxTanggal
          ? existing.minTanggal
          : `${existing.minTanggal} s.d. ${existing.maxTanggal}`;
      }
      if (row.jenis === 'MASUK') existing.totalMasuk += Number(row.nominal) || 0;
      else existing.totalKeluar += Number(row.nominal) || 0;
      existing.items.push(row);
    });

    return Array.from(groupMap.values());
  }, [filteredKas, groupByMode]);

  // Pagination over grouped summary rows
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterJenis, filterKategori, groupByMode, pageSize]);

  const totalGroups = groupedKasList.length;
  const effectivePageSize = pageSize <= 0 ? Math.max(1, totalGroups) : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalGroups / effectivePageSize));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedGroups = useMemo(() => {
    if (pageSize <= 0) return groupedKasList;
    const start = (safePage - 1) * effectivePageSize;
    return groupedKasList.slice(start, start + effectivePageSize);
  }, [groupedKasList, safePage, effectivePageSize, pageSize]);

  const toggleGroupExpand = (groupKey: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const toggleExpandAllVisible = () => {
    const allVisibleKeys = paginatedGroups.map((g) => g.groupKey);
    const allOpen = allVisibleKeys.length > 0 && allVisibleKeys.every((k) => expandedGroups.has(k));
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (allOpen) {
        allVisibleKeys.forEach((k) => next.delete(k));
      } else {
        allVisibleKeys.forEach((k) => next.add(k));
      }
      return next;
    });
  };

  const selectedStudentObj = useMemo(() => {
    const rawCode = String(formData.nopdkt || '').replace(/^'+/, '').trim().toUpperCase();
    if (!rawCode) return null;
    const strippedCode = rawCode.replace(/^SIS_?/i, '');
    const paddedCode = /^\d+$/.test(strippedCode) && strippedCode.length < 3 ? strippedCode.padStart(3, '0') : strippedCode;
    return (students || []).find((st: any) => {
      const cands = [st?.nopdkt, st?.NoPDKT, st?.noPdkt, st?.nis, st?.id, st?.nisn].filter(Boolean);
      return cands.some((c) => {
        const cn = String(c).replace(/^'+/, '').trim().toUpperCase();
        const cs = cn.replace(/^SIS_?/i, '');
        const cp = /^\d+$/.test(cs) && cs.length < 3 ? cs.padStart(3, '0') : cs;
        return cn === rawCode || cs === strippedCode || cp === paddedCode;
      });
    }) || null;
  }, [students, formData.nopdkt]);

  const selectedStudentTabunganSaldo = useMemo(() => {
    if (!formData.nopdkt) return 0;
    const rawTab = db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || tabunganList || [];
    const { idTokens, nameToken } = buildStudentIdentityTokens({
      siswaId: selectedStudentObj?.id,
      nopdkt: selectedStudentObj?.nopdkt || selectedStudentObj?.NoPDKT || formData.nopdkt,
      nisn: selectedStudentObj?.nisn,
      nis: selectedStudentObj?.nis,
      namaSiswa: ''
    });
    return computeStudentTabunganBalance(Array.isArray(rawTab) ? rawTab : [], { idTokens, nameToken });
  }, [formData.nopdkt, selectedStudentObj, tabunganList]);

  const previewKasId = useMemo(() => {
    return generateStructuredKasId(formData.jenis, formData.tanggal, combinedKasList, formData.nopdkt);
  }, [formData.jenis, formData.tanggal, formData.nopdkt, combinedKasList]);

  const handleOpenModal = (jenisDefault: 'MASUK' | 'KELUAR') => {
    setFormData({
      tanggal: new Date().toISOString().slice(0, 10),
      jenis: jenisDefault,
      kategori: jenisDefault === 'MASUK' ? 'Infaq / Sumbangan' : 'Belanja ATK & Sarpras',
      nopdkt: '',
      nominal: '',
      keterangan: '',
      petugas: 'Bendahara Sekolah',
      referensi: `KAS-${Date.now().toString().slice(-6)}`
    });
    setAmbilDariTabungan(jenisDefault === 'KELUAR');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nom = parseNumeric(formData.nominal);
    if (nom <= 0) {
      Swal.fire({ icon: 'warning', title: 'Nominal Tidak Valid', text: 'Masukkan nominal lebih dari Rp 0' });
      return;
    }
    if (!formData.keterangan.trim()) {
      Swal.fire({ icon: 'warning', title: 'Keterangan Wajib', text: 'Tuliskan rincian atau alasan transaksi' });
      return;
    }

    const shouldDeductTabungan = formData.jenis === 'KELUAR' && Boolean(formData.nopdkt) && ambilDariTabungan;
    if (shouldDeductTabungan && nom > selectedStudentTabunganSaldo) {
      Swal.fire({
        icon: 'warning',
        title: 'Saldo Tabungan Tidak Mencukupi',
        text: `Saldo tabungan ${selectedStudentObj?.name || formData.nopdkt} hanya ${fmtRp(selectedStudentTabunganSaldo)}, tidak mencukupi untuk Kas Keluar sebesar ${fmtRp(nom)}.`
      });
      return;
    }

    const kasId = generateStructuredKasId(formData.jenis, formData.tanggal, combinedKasList, formData.nopdkt);
    const nowIso = new Date().toISOString();
    const recordPayload = {
      KasID: kasId,
      NoPDKT: formData.nopdkt || '',
      SiswaID: selectedStudentObj?.id || formData.nopdkt || '',
      NISN: selectedStudentObj?.nisn || '',
      NamaSiswa: selectedStudentObj?.name || '',
      Kelas: selectedStudentObj?.class || '',
      Tanggal: formData.tanggal,
      Kategori: formData.kategori,
      Jenis: formData.jenis,
      Masuk: formData.jenis === 'MASUK' ? nom : 0,
      Keluar: formData.jenis === 'KELUAR' ? nom : 0,
      Debit: formData.jenis === 'MASUK' ? nom : 0,
      Kredit: formData.jenis === 'KELUAR' ? nom : 0,
      Nominal: nom,
      Saldo: 0,
      Keterangan: formData.keterangan.trim(),
      Petugas: formData.petugas.trim() || 'Bendahara',
      PetugasID: formData.petugas.trim() || 'Bendahara',
      Referensi: formData.referensi.trim() || '-',
      Status: 'SUKSES',
      CreatedAt: nowIso,
      UpdatedAt: nowIso
    };

    try {
      setIsSyncing(true);
      const res = await fetch('/api/keuangan/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'KAS',
          ambilDariTabungan: shouldDeductTabungan,
          record: recordPayload
        })
      });
      const parsed = await parseJsonResponseSafe(res);
      const data = parsed.json;
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || data?.message || 'Gagal menyimpan transaksi kas ke Google Spreadsheet');
      }

      const committedKas = data?.kasRow || recordPayload;
      const finalId = data?.kasId || committedKas.KasID || recordPayload.KasID;
      const newKasItem: KeuanganKas = {
        id: finalId,
        tanggal: committedKas.Tanggal || recordPayload.Tanggal,
        jenis: formData.jenis,
        kategori: committedKas.Kategori || recordPayload.Kategori,
        nominal: nom,
        keterangan: committedKas.Keterangan || recordPayload.Keterangan,
        petugas: committedKas.Petugas || recordPayload.Petugas,
        referensi: committedKas.Referensi || recordPayload.Referensi,
        createdAt: committedKas.CreatedAt || recordPayload.CreatedAt
      };

      if (data?.tabunganRow) {
        const currentTabRaw = db.get<any>('TABUNGAN') || [];
        const mergedTabRaw = [...(Array.isArray(currentTabRaw) ? currentTabRaw : []), data.tabunganRow];
        db.set('TABUNGAN', mergedTabRaw, { skipPush: true });
        const normTab = deduplicateTabunganList(mergedTabRaw.map((r: any, idx: number) => normalizeTabunganRow(r, idx, students)));
        db.set('keuangan_tabungan', normTab, { skipPush: true });
        setTabunganList(normTab);
      }

      saveKasList([...kasList, newKasItem]);
      setIsModalOpen(false);
      await syncCoreSpreadsheetData({ force: true }).catch(() => {});

      window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'KAS', kasId: finalId, tabunganId: data?.tabunganId } }));
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_kas' } }));

      Swal.fire({
        icon: 'success',
        title: 'Berhasil Masuk ke Google Spreadsheet!',
        text: data?.tabunganId
          ? `Kas keluar (${finalId}) sebesar ${fmtRp(nom)} berhasil disimpan & saldo Tabungan terpotong (${data.tabunganId}).`
          : `Transaksi kas ${formData.jenis.toLowerCase()} (${finalId}) sebesar ${fmtRp(nom)} telah disimpan ke Sheet KAS.`,
        timer: 2500,
        showConfirmButton: false
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan Kas',
        text: err?.message || 'Terjadi kendala saat menyimpan transaksi ke Google Spreadsheet.'
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSyncToSpreadsheet = async () => {
    try {
      setIsSyncing(true);
      Swal.fire({
        title: 'Menyinkronkan Buku Kas & Tagihan...',
        html: 'Menyinkronkan <b>Pembayaran Siswa</b> (Kas Masuk), seluruh <b>Tagihan Siswa</b> (Kas Keluar per Nama Tagihan), dan <b>Pengeluaran Operasional</b> ke Sheet <b>KAS</b>.',
        allowOutsideClick: false,
        didOpen: () => {
          Swal.showLoading();
        }
      });

      const res = await fetch('/api/keuangan/sync-buku-kas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const parsed = await parseJsonResponseSafe(res);
      const data = parsed.json;
      if (res.ok && parsed.isJson && data?.success) {
        await syncCoreSpreadsheetData({ force: true });
        const freshKas = loadNormalizedKas();
        setKasList(freshKas);
        Swal.fire({
          icon: 'success',
          title: 'Buku Kas & Tagihan Sinkron!',
          html: `<div class="text-left bg-slate-50 p-3.5 rounded-2xl border border-slate-200 text-xs space-y-1.5 font-medium text-slate-700">` +
            `<div class="font-bold text-slate-900 border-b border-slate-200 pb-1.5 mb-1.5">✓ Berhasil memperbarui Sheet <b>KAS</b> (${data.countKas || data.count} baris) & Sheet <b>PENGELUARAN</b> (${data.countPengeluaran || 0} baris)</div>` +
            `<div class="flex justify-between"><span>• Total Kas Masuk (Invoice & Pembayaran):</span> <b class="text-emerald-600">Rp ${data.totalMasuk?.toLocaleString('id-ID')}</b></div>` +
            `<div class="flex justify-between"><span>• Total Kas Keluar (Tagihan & Pengeluaran):</span> <b class="text-rose-600">Rp ${data.totalKeluar?.toLocaleString('id-ID')}</b></div>` +
            `<div class="flex justify-between border-t border-slate-200 pt-1.5 mt-1.5"><span>• Saldo Kas Sekolah:</span> <b class="${(data.saldo || 0) >= 0 ? 'text-blue-700' : 'text-red-600'}">Rp ${data.saldo?.toLocaleString('id-ID')}</b></div>` +
            `</div>`,
          confirmButtonColor: '#4f46e5'
        });
      } else {
        throw new Error(
          data?.error ||
          data?.message ||
          (parsed.isHtml ? 'Endpoint backend /api/keuangan/sync-buku-kas tidak aktif pada mode preview statis.' : 'Gagal sinkronisasi Buku Kas & Pengeluaran')
        );
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Sinkronisasi Terkendala',
        text: err.message || 'Tidak dapat menghubungi server atau Google Apps Script'
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDelete = (id: string, ket: string) => {
    const targetRow = combinedKasList.find(k => k.id === id);
    if (targetRow && isDerivedKasEntry({ KasID: targetRow.id, Referensi: targetRow.referensi, Keterangan: targetRow.keterangan })) {
      const refUpper = String(targetRow.referensi || '').trim().toUpperCase();
      const isTagihanSource = isTagihanDerivedKasEntry({ KasID: targetRow.id, Referensi: targetRow.referensi, Keterangan: targetRow.keterangan }) || refUpper.startsWith('TAG_') || refUpper.startsWith('TGH_');
      Swal.fire({
        icon: 'info',
        title: 'Transaksi Otomatis Terkunci',
        text: isTagihanSource
          ? `Catatan kas "${id}" berasal otomatis dari Tagihan Siswa (${targetRow.referensi}). Hapus atau ubah tagihannya di menu Tagihan & Tunggakan agar otomatis terhapus dari Buku Kas.`
          : `Catatan kas "${id}" berasal otomatis dari Pembayaran Siswa (${targetRow.referensi}). Ubah data pembayarannya lalu jalankan Sinkronisasi Buku Kas.`
      });
      return;
    }

    Swal.fire({
      title: 'Hapus Transaksi Kas?',
      text: `Anda yakin ingin menghapus catatan "${ket}" secara permanen dari Sheet KAS & PENGELUARAN?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    }).then(async result => {
      if (result.isConfirmed) {
        try {
          setIsSyncing(true);
          const idUpper = String(id || '').trim().toUpperCase();
          const next = kasList.filter(k => String(k.id || '').trim().toUpperCase() !== idUpper);

          const resKas = await fetch('/api/keuangan/transaksi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'KAS',
              replaceFullList: true,
              fullList: next.map((k, idx) => ({
                KasID: k.id || generateStructuredKasId(k.jenis, k.tanggal, next.slice(0, idx), resolveStudentNopdkt(k, k.referensi || '')),
                Tanggal: k.tanggal,
                Kategori: k.kategori,
                Jenis: k.jenis,
                Masuk: k.jenis === 'MASUK' ? parseNumeric(k.nominal) : 0,
                Keluar: k.jenis === 'KELUAR' ? parseNumeric(k.nominal) : 0,
                Nominal: parseNumeric(k.nominal),
                Debit: k.jenis === 'MASUK' ? parseNumeric(k.nominal) : 0,
                Kredit: k.jenis === 'KELUAR' ? parseNumeric(k.nominal) : 0,
                Saldo: k.saldo || 0,
                Keterangan: k.keterangan,
                Petugas: k.petugas,
                Referensi: k.referensi || '-',
                Status: 'SUKSES',
                CreatedAt: k.createdAt
              }))
            })
          });
          const parsedKas = await parseJsonResponseSafe(resKas);
          if (!resKas.ok || !parsedKas.isJson || !parsedKas.json?.success) {
            throw new Error(parsedKas.json?.error || parsedKas.json?.message || 'Gagal menghapus transaksi dari Sheet KAS Google Spreadsheet.');
          }

          // Bersihkan juga baris terkait di Sheet PENGELUARAN & cache lokal agar tidak muncul kembali
          const isExpenseRow =
            targetRow?.jenis === 'KELUAR' ||
            idUpper.startsWith('KK_') ||
            idUpper.startsWith('KAS_');
          if (isExpenseRow) {
            const pglIdTarget = idUpper.replace(/^(?:KAS_|KK_)/, 'PGL_');
            const refUpper = String(targetRow?.referensi || '').trim().toUpperCase();

            const remotePglRes = await pullSpecificSheetFromGas('PENGELUARAN', undefined, { force: true }).catch(() => ({ success: false, data: [] as any[] }));
            const currentPglRows = (remotePglRes?.success && Array.isArray(remotePglRes.data))
              ? remotePglRes.data
              : (db.get<any>('keuangan_pengeluaran') || db.get<any>('PENGELUARAN') || []);

            const remainingPgl = (Array.isArray(currentPglRows) ? currentPglRows : []).filter((p: any) => {
              const pId = String(p?.PengeluaranID || p?.pengeluaranId || p?.id || '').trim().toUpperCase();
              const pKasId = String(p?.KasID || p?.kasId || '').trim().toUpperCase();
              const pRef = String(p?.Referensi || p?.referensi || '').trim().toUpperCase();
              if (pId && (pId === pglIdTarget || pId === idUpper)) return false;
              if (pKasId && pKasId === idUpper) return false;
              if (refUpper && refUpper !== '-' && pRef && pRef === refUpper) return false;
              return true;
            });

            if (remainingPgl.length !== (Array.isArray(currentPglRows) ? currentPglRows.length : 0)) {
              const resPgl = await fetch('/api/keuangan/transaksi', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  type: 'PENGELUARAN',
                  replaceFullList: true,
                  fullList: remainingPgl
                })
              });
              const parsedPgl = await parseJsonResponseSafe(resPgl);
              if (!resPgl.ok || !parsedPgl.isJson || !parsedPgl.json?.success) {
                throw new Error(parsedPgl.json?.error || parsedPgl.json?.message || 'Sheet KAS terhapus, tetapi gagal membersihkan Sheet PENGELUARAN.');
              }
            }
            db.set('keuangan_pengeluaran', remainingPgl, { skipPush: true });
            db.set('PENGELUARAN', remainingPgl, { skipPush: true });
          }

          saveKasList(next);
          await syncCoreSpreadsheetData({ force: true }).catch(() => {});
          setKasList(loadNormalizedKas());
          window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'KAS_DELETE', kasId: id } }));
          Swal.fire({ icon: 'success', title: 'Terhapus Permanen', text: 'Transaksi telah dihapus dari Sheet KAS dan PENGELUARAN.', timer: 1800, showConfirmButton: false });
        } catch (err: any) {
          Swal.fire({ icon: 'error', title: 'Gagal Menghapus', text: err?.message || 'Tidak dapat menghapus dari Sheet KAS.' });
        } finally {
          setIsSyncing(false);
        }
      }
    });
  };

  const handleExportExcel = () => {
    if (combinedKasList.length === 0) {
      Swal.fire({ icon: 'info', title: 'Data Kosong', text: 'Belum ada transaksi buku kas untuk diekspor.' });
      return;
    }

    const exportData = combinedKasList.map((k, idx) => ({
      No: idx + 1,
      Tanggal: k.tanggal,
      Referensi: k.referensi || '-',
      Kategori: k.kategori,
      Keterangan: k.keterangan,
      Petugas: k.petugas,
      KasMasuk: k.jenis === 'MASUK' ? k.nominal : 0,
      KasKeluar: k.jenis === 'KELUAR' ? k.nominal : 0,
      Saldo: k.saldo || 0
    }));

    exportToExcel(exportData, `buku-kas-sekolah-${new Date().toISOString().slice(0, 10)}.xlsx`, 'BUKU_KAS');
  };

  const handlePrint = () => {
    window.print();
  };

  const kategoriMasuk = ['Pembayaran Siswa', 'Infaq / Sumbangan', 'Bantuan Dana / Donasi', 'Pendapatan Usaha / Kantin', 'Pengembalian Dana', 'Lain-lain'];
  const kategoriKeluar = ['Belanja ATK & Sarpras', 'Listrik, Air & Internet', 'Konsumsi & Jamuan', 'Transportasi & Perjalanan', 'Pemeliharaan Gedung', 'Honor / Insentif', 'Kegiatan Siswa', 'Lain-lain'];
  const availableKategoriOptions = useMemo(() => {
    const set = new Set<string>([...kategoriMasuk, ...kategoriKeluar]);
    combinedKasList.forEach((k) => {
      const kat = String(k.kategori || '').trim();
      if (kat) set.add(kat);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [combinedKasList]);

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* 4 Summary Cards: Kas Masuk, Kas Keluar, Saldo Kas Sekolah, Total Dana di Bendahara */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-3xl bg-emerald-50/80 border border-emerald-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
              <ArrowDownLeft size={16} className="text-emerald-600" />
              Total Kas Masuk
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
          </div>
          <div className="text-2xl sm:text-2xl xl:text-3xl font-black font-mono text-emerald-900 tracking-tight">
            {fmtRp(totalMasuk)}
          </div>
          <div className="text-xs text-emerald-700 font-semibold mt-1">
            {countMasuk} Penerimaan (Pembayaran Siswa &amp; Pemasukan Kas)
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-rose-50/80 border border-rose-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
              <ArrowUpRight size={16} className="text-rose-600" />
              Total Kas Keluar
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
          </div>
          <div className="text-2xl sm:text-2xl xl:text-3xl font-black font-mono text-rose-900 tracking-tight">
            {fmtRp(totalKeluar)}
          </div>
          <div className="text-xs text-rose-700 font-semibold mt-1">
            {countKeluar} Pengeluaran Operasional Sekolah
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-blue-50/80 border border-blue-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
              <DollarSign size={16} className="text-blue-600" />
              Saldo Kas Sekolah
            </span>
            <span className={`w-2.5 h-2.5 rounded-full ${saldoKas >= 0 ? 'bg-blue-500' : 'bg-red-500'}`}></span>
          </div>
          <div className={`text-2xl sm:text-2xl xl:text-3xl font-black font-mono tracking-tight ${saldoKas >= 0 ? 'text-blue-900' : 'text-rose-700'}`}>
            {fmtRp(saldoKas)}
          </div>
          <div className="text-xs text-blue-700 font-semibold mt-1">
            Kas Sekolah = Masuk − Keluar
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-indigo-50/80 border border-indigo-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-black uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
              <Wallet size={16} className="text-indigo-600" />
              Total Dana di Bendahara
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500"></span>
          </div>
          <div className={`text-2xl sm:text-2xl xl:text-3xl font-black font-mono tracking-tight ${totalDanaBendahara >= 0 ? 'text-indigo-950' : 'text-rose-700'}`}>
            {fmtRp(totalDanaBendahara)}
          </div>
          <div className="text-[11px] text-indigo-700 font-semibold mt-1 tabular-nums">
            Kas {fmtRp(saldoKas)} + Tabungan {fmtRp(tabunganStats.totalNet)}
          </div>
        </div>
      </div>

      {/* Control Bar: Filter, Search, Action Buttons */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          {/* Search */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari transaksi, uraian, petugas..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
            />
          </div>

          {/* Filter Jenis */}
          <select
            value={filterJenis}
            onChange={e => setFilterJenis(e.target.value)}
            className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-50 border border-slate-200 text-slate-700 focus:outline-none"
          >
            <option value="SEMUA">Semua Jenis Kas</option>
            <option value="MASUK">Hanya Kas Masuk</option>
            <option value="KELUAR">Hanya Kas Keluar</option>
          </select>

          {/* Filter Kategori / Nama Tagihan */}
          <select
            value={filterKategori}
            onChange={e => setFilterKategori(e.target.value)}
            className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-50 border border-slate-200 text-slate-700 focus:outline-none max-w-[210px]"
          >
            <option value="SEMUA">Semua Kategori / Tagihan</option>
            {availableKategoriOptions.map((k, idx) => (
              <option key={idx} value={k}>{k}</option>
            ))}
          </select>

          {/* Mode Pengelompokan */}
          <select
            value={groupByMode}
            onChange={e => setGroupByMode(e.target.value as 'CATEGORY' | 'DATE_CATEGORY')}
            className="px-3 py-2 text-xs font-bold rounded-xl bg-indigo-50/70 border border-indigo-200 text-indigo-800 focus:outline-none"
            title="Pilih cara pengelompokan baris Buku Kas"
          >
            <option value="CATEGORY">Kelompok: Nama Tagihan / Kategori</option>
            <option value="DATE_CATEGORY">Kelompok: Tanggal &amp; Kategori</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleSyncToSpreadsheet}
            disabled={isSyncing}
            className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-black text-xs rounded-xl flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
            title="Sinkronkan Pembayaran Siswa (Kas Masuk) & Pengeluaran Operasional Sekolah (Kas Keluar) ke Sheet KAS & PENGELUARAN"
          >
            <RefreshCw size={15} className={isSyncing ? "animate-spin" : ""} />
            <span className="hidden sm:inline">{isSyncing ? "Menyinkronkan..." : "Sinkron ke Spreadsheet"}</span>
          </button>
          <button
            onClick={handleExportExcel}
            className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-black text-xs rounded-xl flex items-center gap-1.5 transition active:scale-95"
            title="Ekspor ke Excel"
          >
            <FileSpreadsheet size={15} />
            <span className="hidden sm:inline">Ekspor Excel</span>
          </button>
          <button
            onClick={handlePrint}
            className="px-3 py-2 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 font-black text-xs rounded-xl flex items-center gap-1.5 transition active:scale-95"
            title="Cetak Buku Kas"
          >
            <Printer size={15} />
            <span className="hidden sm:inline">Cetak</span>
          </button>
          <button
            onClick={() => handleOpenModal('MASUK')}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl flex items-center gap-1.5 shadow-xs transition active:scale-95"
          >
            <Plus size={15} />
            <span>Kas Masuk</span>
          </button>
          <button
            onClick={() => handleOpenModal('KELUAR')}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs rounded-xl flex items-center gap-1.5 shadow-xs transition active:scale-95"
          >
            <Plus size={15} />
            <span>Kas Keluar</span>
          </button>
        </div>
      </div>

      {/* Table of Transactions (Grouped by Tanggal + Kategori + Paginated) */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
              Daftar Transaksi Buku Kas Umum
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {groupByMode === 'CATEGORY'
                ? 'Dikelompokkan per Nama Tagihan / Kategori (klik baris kelompok untuk lihat rincian • terhubung dengan Sheet: KAS)'
                : 'Dikelompokkan per Tanggal & Kategori (klik baris kelompok untuk lihat rincian • terhubung dengan Sheet: KAS)'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {paginatedGroups.length > 0 && (
              <button
                type="button"
                onClick={toggleExpandAllVisible}
                className="text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-3 py-1 rounded-full transition cursor-pointer"
              >
                {paginatedGroups.every(g => expandedGroups.has(g.groupKey)) ? 'Tutup Semua Rincian' : 'Buka Semua Rincian'}
              </button>
            )}
            <span className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1 rounded-full tabular-nums">
              {totalGroups} Kelompok ({filteredKas.length} Transaksi)
            </span>
          </div>
        </div>

        {filteredKas.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Receipt size={24} />
            </div>
            <p className="text-xs font-bold text-slate-600">Belum ada transaksi buku kas.</p>
            <p className="text-[11px] text-slate-400">Klik tombol "Kas Masuk" atau "Kas Keluar" di atas untuk mencatat transaksi operasional.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 text-slate-600 font-black border-b border-slate-200/80">
                  <tr>
                    <th className="p-3.5 w-14 text-center">No</th>
                    <th className="p-3.5 w-28">Tanggal</th>
                    <th className="p-3.5 w-36">No. Bukti</th>
                    <th className="p-3.5 w-44">Kategori</th>
                    <th className="p-3.5">Uraian / Keterangan</th>
                    <th className="p-3.5 w-32">Petugas</th>
                    <th className="p-3.5 w-32 text-right">Kas Masuk</th>
                    <th className="p-3.5 w-32 text-right">Kas Keluar</th>
                    <th className="p-3.5 w-32 text-right">Saldo Kas</th>
                    <th className="p-3.5 w-16 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedGroups.map((group, gIdx) => {
                    const isExpanded = expandedGroups.has(group.groupKey);
                    const groupNo = (pageSize <= 0 ? 0 : (safePage - 1) * effectivePageSize) + gIdx + 1;
                    return (
                      <React.Fragment key={group.groupKey}>
                        <tr
                          onClick={() => toggleGroupExpand(group.groupKey)}
                          className="bg-slate-50/75 hover:bg-indigo-50/40 transition cursor-pointer font-bold"
                        >
                          <td className="p-3.5 text-center text-slate-500 font-mono">
                            <span className="inline-flex items-center gap-1">
                              {isExpanded ? <ChevronDown size={14} className="text-indigo-600" /> : <ChevronRight size={14} className="text-slate-400" />}
                              <span>{groupNo}</span>
                            </span>
                          </td>
                          <td className="p-3.5 text-slate-800 whitespace-nowrap font-mono">{group.tanggal}</td>
                          <td className="p-3.5">
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black tabular-nums">
                              {group.items.length} transaksi
                            </span>
                          </td>
                          <td className="p-3.5">
                            <span className="px-2.5 py-1 rounded-lg bg-slate-200/70 text-slate-800 text-[11px] font-black">
                              {group.kategori}
                            </span>
                          </td>
                          <td className="p-3.5 text-slate-600 font-semibold text-[11px]">
                            Ringkasan {group.kategori} ({group.items.length} entri) — klik untuk {isExpanded ? 'tutup' : 'lihat'} detail
                          </td>
                          <td className="p-3.5 text-slate-400 text-[11px]">
                            {groupByMode === 'CATEGORY' ? 'Per Nama Tagihan' : 'Kelompok Harian'}
                          </td>
                          <td className="p-3.5 text-right font-black font-mono text-emerald-700 tabular-nums">
                            {group.totalMasuk > 0 ? fmtRp(group.totalMasuk) : '-'}
                          </td>
                          <td className="p-3.5 text-right font-black font-mono text-rose-700 tabular-nums">
                            {group.totalKeluar > 0 ? fmtRp(group.totalKeluar) : '-'}
                          </td>
                          <td className="p-3.5 text-right font-black font-mono text-slate-900 tabular-nums">
                            {fmtRp(group.endingSaldo)}
                          </td>
                          <td className="p-3.5 text-center text-slate-400 text-[11px]">
                            {isExpanded ? 'Tutup' : 'Buka'}
                          </td>
                        </tr>

                        {isExpanded && group.items.map((row, idx) => (
                          <tr
                            key={`${group.groupKey}__${row.id || 'row'}_${idx}`}
                            className="bg-white hover:bg-slate-50/80 transition font-medium"
                          >
                            <td className="p-3 text-center text-slate-300 font-mono text-[11px] pl-6">
                              {groupNo}.{idx + 1}
                            </td>
                            <td className="p-3 text-slate-500 whitespace-nowrap font-mono text-[11px]">{row.tanggal}</td>
                            <td className="p-3 text-slate-600 font-mono text-[11px]">{row.referensi || row.id || '-'}</td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold">
                                {row.kategori}
                              </span>
                            </td>
                            <td className="p-3 font-semibold text-slate-800 pl-6">
                              <span>{row.keterangan}</span>
                            </td>
                            <td className="p-3 text-slate-600 text-[11px]">{row.petugas}</td>
                            <td className="p-3 text-right font-bold font-mono text-emerald-700 tabular-nums">
                              {row.jenis === 'MASUK' ? fmtRp(row.nominal) : '-'}
                            </td>
                            <td className="p-3 text-right font-bold font-mono text-rose-700 tabular-nums">
                              {row.jenis === 'KELUAR' ? fmtRp(row.nominal) : '-'}
                            </td>
                            <td className="p-3 text-right font-bold font-mono text-slate-700 tabular-nums">
                              {fmtRp(row.saldo ?? 0)}
                            </td>
                            <td className="p-3 text-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDelete(row.id, row.keterangan);
                                }}
                                className="w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition inline-flex items-center justify-center"
                                title="Hapus transaksi"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-slate-600 font-medium">
                <span>Tampilkan</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg font-bold text-slate-800 focus:outline-none"
                >
                  <option value={10}>10 kelompok</option>
                  <option value={25}>25 kelompok</option>
                  <option value={50}>50 kelompok</option>
                  <option value={100}>100 kelompok</option>
                  <option value={250}>250 kelompok</option>
                  <option value={0}>Semua</option>
                </select>
                <span className="tabular-nums">
                  {totalGroups === 0
                    ? '0 kelompok'
                    : `Menampilkan ${((safePage - 1) * effectivePageSize) + 1}–${Math.min(safePage * effectivePageSize, totalGroups)} dari ${totalGroups} kelompok`}
                </span>
              </div>

              {pageSize > 0 && totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-100 disabled:opacity-40 transition flex items-center gap-1"
                  >
                    <ChevronLeft size={14} />
                    <span>Prev</span>
                  </button>
                  <span className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-black tabular-nums">
                    Hal {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-100 disabled:opacity-40 transition flex items-center gap-1"
                  >
                    <span>Next</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Modal Catat Kas Baru */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-in fade-in">
          <div className="bg-white max-w-lg w-full max-h-[92vh] overflow-y-auto rounded-3xl p-6 shadow-2xl border border-slate-200 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                  formData.jenis === 'MASUK' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
                }`}>
                  {formData.jenis === 'MASUK' ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}
                </div>
                <div>
                  <h3 className="font-black text-slate-900 text-sm">
                    Catat {formData.jenis === 'MASUK' ? 'Kas Masuk (Pemasukan)' : 'Kas Keluar (Pengeluaran)'}
                  </h3>
                  <p className="text-[11px] text-slate-400 font-medium">Buku Kas Operasional Rombel KTCT</p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              {/* Jenis Toggle */}
              <div>
                <label className="block font-bold text-slate-700 mb-1.5">Jenis Transaksi</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, jenis: 'MASUK', kategori: kategoriMasuk[0] })}
                    className={`py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 border transition ${
                      formData.jenis === 'MASUK'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowDownLeft size={16} />
                    <span>Kas Masuk (Penerimaan)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, jenis: 'KELUAR', kategori: kategoriKeluar[0] })}
                    className={`py-2 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-2 border transition ${
                      formData.jenis === 'KELUAR'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowUpRight size={16} />
                    <span>Kas Keluar (Pengeluaran)</span>
                  </button>
                </div>
              </div>

              {/* KasID Otomatis Preview */}
              <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 text-slate-600 font-bold">
                  <Receipt size={14} className={formData.jenis === 'MASUK' ? 'text-emerald-600' : 'text-rose-600'} />
                  <span>KasID Otomatis:</span>
                </div>
                <div className={`font-mono font-black text-xs px-2.5 py-0.5 rounded-lg border shadow-2xs ${
                  formData.jenis === 'MASUK' 
                    ? 'text-emerald-700 bg-white border-emerald-100' 
                    : 'text-rose-700 bg-white border-rose-100'
                }`}>
                  {previewKasId}
                </div>
              </div>

              {/* Tanggal & Referensi */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    value={formData.tanggal}
                    onChange={e => setFormData({ ...formData, tanggal: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. Bukti / Kwitansi</label>
                  <input
                    type="text"
                    value={formData.referensi}
                    onChange={e => setFormData({ ...formData, referensi: e.target.value })}
                    placeholder="Contoh: KWT-001 / NOTA-12"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Kategori */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Kategori Transaksi</label>
                <select
                  value={formData.kategori}
                  onChange={e => setFormData({ ...formData, kategori: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {(formData.jenis === 'MASUK' ? kategoriMasuk : kategoriKeluar).map((cat, idx) => (
                    <option key={idx} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {/* Siswa / No. PDKT (Opsional untuk format KM_NOPDKT_001 / KK_NOPDKT_001) */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Siswa Terkait / No. PDKT (Opsional)</label>
                <select
                  value={formData.nopdkt}
                  onChange={e => {
                    const nextVal = e.target.value;
                    setFormData({ ...formData, nopdkt: nextVal });
                    if (formData.jenis === 'KELUAR' && nextVal) setAmbilDariTabungan(true);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="">Umum / Non-Siswa ({formData.jenis === 'MASUK' ? 'KM_001' : 'KK_001'})</option>
                  {(students || []).map((st: any) => {
                    const code = String(st.nopdkt || st.NoPDKT || st.noPdkt || st.nis || st.id || '').replace(/^'+/, '').trim();
                    if (!code) return null;
                    return (
                      <option key={st.id || code} value={code}>
                        {code} — {st.name}{st.class ? ` (${st.class})` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Sumber Dana Tabungan Siswa ketika Kas Keluar dikaitkan ke Siswa */}
              {formData.jenis === 'KELUAR' && formData.nopdkt && (
                <div className={`p-3 rounded-2xl border space-y-2 ${
                  ambilDariTabungan && parseNumeric(formData.nominal) > selectedStudentTabunganSaldo
                    ? 'bg-rose-50/80 border-rose-200'
                    : 'bg-indigo-50/70 border-indigo-200'
                }`}>
                  <label className="flex items-start gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={ambilDariTabungan}
                      onChange={(e) => setAmbilDariTabungan(e.target.checked)}
                      className="mt-0.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="flex-1">
                      <span className="font-bold text-slate-800 block">
                        Potong dari Saldo Tabungan Siswa (Otomatis catat TARIK di Sheet TABUNGAN)
                      </span>
                      <span className="text-[11px] text-slate-500 block mt-0.5">
                        Jika dicentang, sistem otomatis membuat transaksi penarikan <b>TAR_{String(formData.nopdkt).trim()}_...</b> &amp; menghitung ulang saldo Tabungan.
                      </span>
                    </div>
                  </label>
                  <div className="flex items-center justify-between pt-2 border-t border-indigo-100/80 text-[11px]">
                    <span className="font-semibold text-slate-600 flex items-center gap-1">
                      <Wallet size={13} className="text-indigo-600" />
                      Saldo Tabungan {selectedStudentObj?.name || formData.nopdkt}:
                    </span>
                    <span className="font-mono font-black text-indigo-700">
                      {fmtRp(selectedStudentTabunganSaldo)}
                    </span>
                  </div>
                  {ambilDariTabungan && parseNumeric(formData.nominal) > 0 && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-600">Sisa Saldo Setelah Kas Keluar:</span>
                      <span className={`font-mono font-black ${
                        parseNumeric(formData.nominal) > selectedStudentTabunganSaldo ? 'text-rose-600' : 'text-emerald-700'
                      }`}>
                        {parseNumeric(formData.nominal) > selectedStudentTabunganSaldo
                          ? 'Saldo Tidak Mencukupi!'
                          : fmtRp(selectedStudentTabunganSaldo - parseNumeric(formData.nominal))}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Nominal */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nominal (Rp)</label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-black text-slate-400">Rp</span>
                  <input
                    type="number"
                    min="1"
                    placeholder="0"
                    value={formData.nominal}
                    onChange={e => setFormData({ ...formData, nominal: e.target.value })}
                    className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 font-black font-mono text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
                {Number(formData.nominal) > 0 && (
                  <p className="text-[11px] font-bold text-emerald-600 mt-1 font-mono">
                    {fmtRp(Number(formData.nominal))}
                  </p>
                )}
              </div>

              {/* Uraian Keterangan */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Uraian / Keterangan Transaksi</label>
                <textarea
                  rows={2}
                  value={formData.keterangan}
                  onChange={e => setFormData({ ...formData, keterangan: e.target.value })}
                  placeholder="Contoh: Belanja kertas HVS, spidol boardmarker, tinta printer..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>

              {/* Petugas */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Petugas Penanggung Jawab</label>
                <input
                  type="text"
                  value={formData.petugas}
                  onChange={e => setFormData({ ...formData, petugas: e.target.value })}
                  placeholder="Nama Bendahara / Petugas"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSyncing}
                  className={`px-5 py-2 font-black text-white rounded-xl shadow-xs transition active:scale-95 disabled:opacity-50 ${
                    formData.jenis === 'MASUK'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  Simpan Transaksi Kas
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
