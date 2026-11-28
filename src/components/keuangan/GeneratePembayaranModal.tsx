import React, { useState, useMemo, useEffect } from 'react';
import {
  X, CreditCard, Calendar, Search, Wallet, CheckCircle2, AlertTriangle,
  RefreshCw, Zap, CheckSquare, Square, Eraser, ChevronDown, ChevronUp, Sparkles
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { KeuanganTagihan } from '../../data/keuanganSeed';
import {
  normalizeTagihanRow,
  deduplicateTagihanList,
  normalizePembayaranRow,
  deduplicatePembayaranList,
  getTodayJakartaYmd,
  parseNumeric
} from '../../lib/keuanganNormalizers';
import { buildStudentTabunganBalanceIndex } from '../../lib/tabunganPaymentEngine';
import {
  parseJsonResponseSafe,
  shouldFallbackToClientGateway,
  fetchSheetDataWithGvizFallback,
  executeClientTabunganBillPayment
} from '../../lib/browserSheetGateway';
import { formatClassLabel, matchClass, getAllClasses } from '../../lib/utils';
import { getStoredGasUrl, isValidGasUrl } from '../../utils/gasSync';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';
import { DEFAULT_APP_CONFIG } from '../../data/config';

interface GeneratePembayaranModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialKelas?: string;
}

interface StudentDraftState {
  checked: boolean;
  excludedTagihanIds: Record<string, boolean>;
  customNominal?: number;
  catatan: string;
  expanded?: boolean;
}

interface StudentPaymentGroup {
  studentKey: string;
  siswaId: string;
  nopdkt: string;
  nis: string;
  nisn: string;
  namaSiswa: string;
  kelasNama: string;
  bills: KeuanganTagihan[];
  selectedBills: KeuanganTagihan[];
  totalOpenSisa: number;
  selectedSisa: number;
  liveSaldo: number;
  suggestedBayar: number;
  payAmount: number;
  checked: boolean;
  isLunasPrediction: boolean;
  catatan: string;
  expanded: boolean;
  isOverSaldo: boolean;
}

export default function GeneratePembayaranModal({
  isOpen,
  onClose,
  onSuccess,
  initialKelas = '',
}: GeneratePembayaranModalProps) {
  const { students, settings } = useStore();
  const targetSsId = (settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId).trim();
  const activeGasUrl = (settings?.scriptUrl || settings?.gasUrl || getStoredGasUrl() || '').trim();

  const [tanggalBayar, setTanggalBayar] = useState<string>(getTodayJakartaYmd());
  const [filterKelas, setFilterKelas] = useState<string>(initialKelas || '');
  const [filterBiaya, setFilterBiaya] = useState<string>('');
  const [filterPeriode, setFilterPeriode] = useState<string>('');
  const [petugas, setPetugas] = useState<string>('Bendahara Sekolah');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyWithSaldo, setOnlyWithSaldo] = useState<boolean>(false);

  const [rawTagihan, setRawTagihan] = useState<KeuanganTagihan[]>([]);
  const [rawTabungan, setRawTabungan] = useState<any[]>([]);
  const [isLoadingLive, setIsLoadingLive] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [drafts, setDrafts] = useState<Record<string, StudentDraftState>>({});

  const availableClasses = useMemo(() => getAllClasses(students), [students]);

  // Seed & force-refresh live TAGIHAN + TABUNGAN whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setTanggalBayar(getTodayJakartaYmd());
    setFilterKelas(initialKelas || '');
    setFilterBiaya('');
    setFilterPeriode('');
    setSearchQuery('');
    setOnlyWithSaldo(false);
    setDrafts({});

    const localTgh = (db.get<any>('keuangan_tagihan') || db.get<any>('TAGIHAN') || [])
      .map((r: any, i: number) => normalizeTagihanRow(r, i, students));
    const localTab = db.get<any>('TABUNGAN') || db.get<any>('keuangan_tabungan') || [];
    setRawTagihan(deduplicateTagihanList(localTgh));
    setRawTabungan(Array.isArray(localTab) ? localTab : []);

    let cancelled = false;
    setIsLoadingLive(true);
    Promise.all([
      fetchSheetDataWithGvizFallback('TAGIHAN', targetSsId, {
        force: true,
        scriptUrl: activeGasUrl || undefined,
      }).catch(() => null),
      fetchSheetDataWithGvizFallback('TABUNGAN', targetSsId, {
        force: true,
        scriptUrl: activeGasUrl || undefined,
      }).catch(() => null),
    ])
      .then(([tghRes, tabRes]) => {
        if (cancelled) return;
        if (tghRes && Array.isArray(tghRes.data) && tghRes.data.length > 0) {
          const normTgh = deduplicateTagihanList(
            tghRes.data.map((r: any, i: number) => normalizeTagihanRow(r, i, students))
          );
          setRawTagihan(normTgh);
        }
        if (tabRes && Array.isArray(tabRes.data) && tabRes.data.length > 0) {
          setRawTabungan(tabRes.data);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingLive(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, targetSsId, activeGasUrl, initialKelas, students]);

  // Strict ID-based balance lookup index
  const balanceIndex = useMemo(() => {
    return buildStudentTabunganBalanceIndex(rawTabungan, students);
  }, [rawTabungan, students]);

  // Open unpaid/partial tagihan only
  const openTagihan = useMemo(() => {
    return rawTagihan.filter((t) => {
      const st = String(t.status || '').toUpperCase();
      const sisa = Number(t.sisaTagihan ?? 0);
      return st !== 'LUNAS' && sisa > 0;
    });
  }, [rawTagihan]);

  const distinctBiayaNames = useMemo(() => {
    const set = new Set<string>();
    openTagihan.forEach((t) => {
      const name = String(t.namaBiaya || '').trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [openTagihan]);

  const distinctPeriodes = useMemo(() => {
    const set = new Set<string>();
    openTagihan.forEach((t) => {
      const p = String(t.periode || '').trim();
      if (p) set.add(p);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [openTagihan]);

  const distinctClasses = useMemo(() => {
    const set = new Set<string>(availableClasses);
    openTagihan.forEach((t) => {
      const cls = String(t.kelasNama || t.kelasId || '').trim();
      if (cls && cls !== 'Semua Kelas' && cls !== '-') set.add(cls);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [availableClasses, openTagihan]);

  // Group open matching bills strictly by unique student ID (NoPDKT/SiswaID/NISN — NEVER NamaSiswa!)
  const studentGroups = useMemo<StudentPaymentGroup[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const groups = new Map<string, {
      studentKey: string;
      siswaId: string;
      nopdkt: string;
      nis: string;
      nisn: string;
      namaSiswa: string;
      kelasNama: string;
      bills: KeuanganTagihan[];
    }>();

    openTagihan.forEach((t) => {
      if (filterKelas && !matchClass(t.kelasNama || t.kelasId || '', filterKelas)) return;
      if (filterBiaya && String(t.namaBiaya || '').trim() !== filterBiaya) return;
      if (filterPeriode && String(t.periode || '').trim() !== filterPeriode) return;

      const matchedMaster = balanceIndex.resolveStudent({
        siswaId: t.siswaId,
        nopdkt: t.nopdkt,
        nis: t.nis,
        nisn: (t as any).nisn,
      });

      const rawNp = String(
        matchedMaster?.nopdkt || matchedMaster?.NoPDKT || t.nopdkt || t.nis || ''
      ).replace(/^'+/, '').replace(/^SIS_?/i, '').trim();
      const paddedNp = /^\d+$/.test(rawNp) && rawNp.length < 3 ? rawNp.padStart(3, '0') : rawNp;
      const canonicalId = String(matchedMaster?.id || t.siswaId || paddedNp || t.nis || '').trim();
      const studentKey = (canonicalId || paddedNp || String(t.tagihanId || t.id)).toUpperCase();

      const resolvedName = String(matchedMaster?.name || t.namaSiswa || `Siswa (${paddedNp || canonicalId})`).trim();
      const resolvedClass = String(matchedMaster?.class || t.kelasNama || t.kelasId || '-').trim();
      const resolvedNis = String(matchedMaster?.nis || t.nis || paddedNp || '').trim();
      const resolvedNisn = String(matchedMaster?.nisn || (t as any).nisn || '').trim();

      if (q) {
        const matchSearch =
          resolvedName.toLowerCase().includes(q) ||
          paddedNp.toLowerCase().includes(q) ||
          canonicalId.toLowerCase().includes(q) ||
          resolvedNis.toLowerCase().includes(q) ||
          String(t.tagihanId || t.id || '').toLowerCase().includes(q) ||
          String(t.namaBiaya || '').toLowerCase().includes(q);
        if (!matchSearch) return;
      }

      if (!groups.has(studentKey)) {
        groups.set(studentKey, {
          studentKey,
          siswaId: canonicalId || paddedNp,
          nopdkt: paddedNp || resolvedNis || canonicalId,
          nis: resolvedNis,
          nisn: resolvedNisn,
          namaSiswa: resolvedName,
          kelasNama: resolvedClass,
          bills: [],
        });
      }
      groups.get(studentKey)!.bills.push(t);
    });

    const result: StudentPaymentGroup[] = [];
    groups.forEach((g) => {
      // Chronological oldest-first bill allocation order
      g.bills.sort((a, b) => {
        const pA = String(a.periode || a.tanggalTagihan || a.createdAt || '');
        const pB = String(b.periode || b.tanggalTagihan || b.createdAt || '');
        if (pA !== pB) return pA.localeCompare(pB);
        return String(a.tagihanId || a.id).localeCompare(String(b.tagihanId || b.id));
      });

      const liveSaldoRaw = balanceIndex.getSaldo({
        siswaId: g.siswaId,
        nopdkt: g.nopdkt,
        nis: g.nis,
        nisn: g.nisn,
      });
      const liveSaldo = Math.max(0, Number(liveSaldoRaw || 0));
      if (onlyWithSaldo && liveSaldo <= 0) return;

      const draft = drafts[g.studentKey] || {
        checked: false,
        excludedTagihanIds: {},
        catatan: '',
        expanded: false,
      };

      const selectedBills = g.bills.filter((b) => {
        const bId = String(b.tagihanId || b.id);
        return !draft.excludedTagihanIds[bId];
      });
      const totalOpenSisa = g.bills.reduce((s, b) => s + Math.max(0, Number(b.sisaTagihan || 0)), 0);
      const selectedSisa = selectedBills.reduce((s, b) => s + Math.max(0, Number(b.sisaTagihan || 0)), 0);
      const maxAllowable = Math.min(selectedSisa, liveSaldo);
      const payAmount = draft.customNominal !== undefined
        ? Math.max(0, Math.round(draft.customNominal))
        : maxAllowable;

      const isOverSaldo = payAmount > liveSaldo;
      const isLunasPrediction = selectedSisa > 0 && payAmount >= selectedSisa;

      result.push({
        ...g,
        selectedBills,
        totalOpenSisa,
        selectedSisa,
        liveSaldo,
        suggestedBayar: maxAllowable,
        payAmount,
        checked: Boolean(draft.checked && selectedBills.length > 0 && liveSaldo > 0),
        isLunasPrediction,
        catatan: draft.catatan || '',
        expanded: Boolean(draft.expanded),
        isOverSaldo,
      });
    });

    // Sort: Saldo >= Sisa first, then Saldo > 0, then Saldo == 0 at bottom
    return result.sort((a, b) => {
      const rank = (x: StudentPaymentGroup) => {
        if (x.liveSaldo >= x.totalOpenSisa && x.liveSaldo > 0) return 0;
        if (x.liveSaldo > 0) return 1;
        return 2;
      };
      const rDiff = rank(a) - rank(b);
      if (rDiff !== 0) return rDiff;
      const npA = parseInt(a.nopdkt.replace(/\D/g, '') || '999999', 10);
      const npB = parseInt(b.nopdkt.replace(/\D/g, '') || '999999', 10);
      if (npA !== npB) return npA - npB;
      return a.namaSiswa.localeCompare(b.namaSiswa, 'id');
    });
  }, [openTagihan, filterKelas, filterBiaya, filterPeriode, searchQuery, onlyWithSaldo, balanceIndex, drafts]);

  const checkedQueue = useMemo(() => {
    return studentGroups.filter((g) => g.checked && g.payAmount > 0 && g.selectedBills.length > 0);
  }, [studentGroups]);

  const totalCheckedStudents = checkedQueue.length;
  const totalCheckedBills = checkedQueue.reduce((s, g) => s + g.selectedBills.length, 0);
  const totalCheckedNominal = checkedQueue.reduce((s, g) => s + Math.min(g.payAmount, g.selectedSisa), 0);
  const invalidOverSaldoCount = checkedQueue.filter((g) => g.isOverSaldo).length;

  const updateStudentDraft = (studentKey: string, patch: Partial<StudentDraftState>) => {
    setDrafts((prev) => {
      const cur = prev[studentKey] || {
        checked: false,
        excludedTagihanIds: {},
        catatan: '',
        expanded: false,
      };
      return { ...prev, [studentKey]: { ...cur, ...patch } };
    });
  };

  const handleToggleStudentBill = (studentKey: string, tagihanId: string) => {
    setDrafts((prev) => {
      const cur = prev[studentKey] || {
        checked: false,
        excludedTagihanIds: {},
        catatan: '',
        expanded: false,
      };
      const nextExcluded = { ...cur.excludedTagihanIds };
      if (nextExcluded[tagihanId]) delete nextExcluded[tagihanId];
      else nextExcluded[tagihanId] = true;
      return {
        ...prev,
        [studentKey]: {
          ...cur,
          excludedTagihanIds: nextExcluded,
          customNominal: undefined, // Reset custom nominal agar otomatis mengikuti tagihan yang dicentang
        },
      };
    });
  };

  const handleAutoFillFromSaldo = (fullOnly: boolean) => {
    setDrafts((prev) => {
      const next = { ...prev };
      studentGroups.forEach((g) => {
        if (g.liveSaldo <= 0 || g.selectedSisa <= 0) {
          next[g.studentKey] = {
            ...(next[g.studentKey] || { excludedTagihanIds: {}, catatan: '', expanded: false }),
            checked: false,
          };
          return;
        }
        if (fullOnly && g.liveSaldo < g.selectedSisa) {
          next[g.studentKey] = {
            ...(next[g.studentKey] || { excludedTagihanIds: {}, catatan: '', expanded: false }),
            checked: false,
          };
          return;
        }
        const autoAmt = Math.min(g.selectedSisa, g.liveSaldo);
        next[g.studentKey] = {
          ...(next[g.studentKey] || { excludedTagihanIds: {}, catatan: '', expanded: false }),
          checked: autoAmt > 0,
          customNominal: autoAmt,
        };
      });
      return next;
    });
  };

  const handleResetAll = () => {
    setDrafts({});
  };

  const handleExecuteBatchPayment = async () => {
    if (totalCheckedStudents === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Belum Ada Pembayaran Dipilih',
        text: 'Centang minimal 1 siswa yang memiliki saldo tabungan & tagihan terbuka.',
      });
      return;
    }

    if (invalidOverSaldoCount > 0) {
      Swal.fire({
        icon: 'error',
        title: 'Nominal Melebihi Saldo Tabungan',
        text: `${invalidOverSaldoCount} siswa memiliki nominal bayar melebihi saldo tabungan tersedia. Periksa kembali nominal yang berwarna merah.`,
      });
      return;
    }

    const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
    const confirm = await Swal.fire({
      icon: 'question',
      title: `Proses Pembayaran Massal (${totalCheckedStudents} Siswa)?`,
      html: `
        <div class="text-left text-xs space-y-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <div class="flex justify-between"><span>Tanggal Pembayaran:</span> <strong class="font-mono">${tanggalBayar}</strong></div>
          <div class="flex justify-between"><span>Jumlah Siswa:</span> <strong>${totalCheckedStudents} siswa</strong></div>
          <div class="flex justify-between"><span>Estimasi Tagihan Diproses:</span> <strong>${totalCheckedBills} tagihan</strong></div>
          <div class="flex justify-between border-t border-slate-200 pt-1.5"><span>Total Dibayarkan (via Tabungan):</span> <strong class="font-mono text-emerald-700">${fmtRp(totalCheckedNominal)}</strong></div>
          <p class="text-[11px] text-slate-600 leading-relaxed pt-1">
            Setiap tagihan akan dicatat secara terpisah ke <strong>5 Sheet</strong> (<code>TAGIHAN</code>, <code>PEMBAYARAN</code>, <code>INVOICE</code>, <code>TABUNGAN</code>, <code>KAS</code>) dengan penomoran otomatis berurutan.
          </p>
        </div>
      `,
      showCancelButton: true,
      confirmButtonColor: '#059669',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Proses Pembayaran (5 Sheet)',
      cancelButtonText: 'Batal',
    });
    if (!confirm.isConfirmed) return;

    setIsSubmitting(true);
    const succeeded: Array<{
      namaSiswa: string;
      nopdkt: string;
      nominal: number;
      invoiceIds: string[];
      pembayaranIds: string[];
    }> = [];
    const failed: Array<{ namaSiswa: string; nopdkt: string; reason: string }> = [];
    let lastSnapshots: any = null;

    Swal.fire({
      title: 'Memproses Generate Pembayaran...',
      html: `<div id="gen-pay-progress" class="text-xs text-slate-600">Menyiapkan antrean ${checkedQueue.length} siswa...</div>`,
      allowOutsideClick: false,
      didOpen: () => Swal.showLoading(),
    });

    try {
      for (let i = 0; i < checkedQueue.length; i++) {
        const grp = checkedQueue[i];
        const progressEl = document.getElementById('gen-pay-progress');
        if (progressEl) {
          progressEl.innerHTML = `Memproses <b>${i + 1} / ${checkedQueue.length}</b>: <b>${grp.namaSiswa}</b> (${grp.nopdkt})<br><span class="text-[11px] text-slate-400">Menyimpan ke 5 Sheet secara berurutan...</span>`;
        }

        const effectivePay = Math.min(grp.payAmount, grp.selectedSisa, grp.liveSaldo);
        const tagihanIdsToPay = grp.selectedBills.map((b) => String(b.tagihanId || b.id));
        const customCatatan = grp.catatan.trim();
        const paymentPayload = {
          tagihanIds: tagihanIdsToPay,
          siswaId: grp.siswaId,
          nopdkt: grp.nopdkt,
          nisn: grp.nisn,
          namaSiswa: grp.namaSiswa,
          kelas: grp.kelasNama,
          nominal: effectivePay,
          tanggal: tanggalBayar,
          metodePembayaran: 'TABUNGAN',
          petugas: petugas.trim() || 'Bendahara Sekolah',
          catatan: customCatatan,
          idempotencyKey: `BATCHPAY_${Date.now()}_${i}_${grp.nopdkt || grp.siswaId}`,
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
              namaSiswa: grp.namaSiswa,
              nopdkt: grp.nopdkt,
              nominal: Number(tx.nominal || effectivePay),
              invoiceIds: Array.isArray(tx.invoiceIds) ? tx.invoiceIds : (tx.invoiceId ? [tx.invoiceId] : []),
              pembayaranIds: Array.isArray(tx.pembayaranIds) ? tx.pembayaranIds : (tx.pembayaranId ? [tx.pembayaranId] : []),
            });
          } else {
            failed.push({
              namaSiswa: grp.namaSiswa,
              nopdkt: grp.nopdkt,
              reason: String(data?.message || data?.error || 'Gagal diproses'),
            });
          }
        } catch (err: any) {
          failed.push({
            namaSiswa: grp.namaSiswa,
            nopdkt: grp.nopdkt,
            reason: err?.message || 'Koneksi bermasalah',
          });
        }
      }

      // Apply latest committed snapshots into db cache & sync core data
      if (lastSnapshots) {
        if (Array.isArray(lastSnapshots.tagihanRows)) {
          const normTgh = deduplicateTagihanList(
            lastSnapshots.tagihanRows.map((r: any, idx: number) => normalizeTagihanRow(r, idx, students))
          );
          db.set('keuangan_tagihan', normTgh, { skipPush: true });
          db.set('TAGIHAN', normTgh, { skipPush: true });
        }
        if (Array.isArray(lastSnapshots.tabunganRows)) {
          db.set('TABUNGAN', lastSnapshots.tabunganRows, { skipPush: true });
          db.set('keuangan_tabungan', lastSnapshots.tabunganRows, { skipPush: true });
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
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'TAGIHAN' } }));
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'PEMBAYARAN' } }));
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'TABUNGAN' } }));
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'KAS' } }));
      window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'GENERATE_PEMBAYARAN', count: succeeded.length } }));

      onSuccess?.();
      if (failed.length === 0) {
        onClose();
      }

      const totalPaidActual = succeeded.reduce((s, x) => s + x.nominal, 0);
      const totalInvoicesCreated = succeeded.reduce((s, x) => s + x.invoiceIds.length, 0);
      const sampleInv = succeeded.flatMap((x) => x.invoiceIds).slice(0, 5).join(', ');

      await Swal.fire({
        icon: failed.length === 0 ? 'success' : (succeeded.length > 0 ? 'warning' : 'error'),
        title: failed.length === 0
          ? `Generate Pembayaran Selesai (${succeeded.length} Siswa)`
          : `Selesai Sebagian (${succeeded.length} Berhasil, ${failed.length} Gagal)`,
        html: `
          <div class="text-left text-xs space-y-2">
            <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1">
              <div class="flex justify-between"><span>Siswa Berhasil Dibayar:</span> <strong>${succeeded.length} siswa</strong></div>
              <div class="flex justify-between"><span>Baris Terbuat Per Sheet (5 Sheet):</span> <strong>${totalInvoicesCreated} transaksi</strong></div>
              <div class="flex justify-between"><span>Total Nominal Dibayar:</span> <strong class="font-mono">${fmtRp(totalPaidActual)}</strong></div>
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

  if (!isOpen) return null;

  const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white w-full max-w-6xl rounded-3xl border border-slate-200 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
              <Sparkles size={20} />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">
                Generate Pembayaran Massal (Via Saldo Tabungan)
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Bayar tagihan banyak siswa sekaligus per kelas &amp; per jenis biaya — setiap tagihan terpisah ke 5 Sheet (Tagihan, Pembayaran, Invoice, Tabungan, Kas).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isLoadingLive && (
              <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 rounded-lg border border-emerald-200">
                <RefreshCw size={12} className="animate-spin" />
                <span>Memuat saldo &amp; tagihan live...</span>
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

        {/* Filter & Preset Controls */}
        <div className="px-6 py-4 bg-slate-50/80 border-b border-slate-200 space-y-3 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Tanggal Bayar</label>
              <div className="relative">
                <Calendar size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="date"
                  value={tanggalBayar}
                  onChange={(e) => setTanggalBayar(e.target.value)}
                  className="w-full pl-8 pr-2.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Kelas / Rombel</label>
              <select
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Semua Kelas</option>
                {distinctClasses.map((c) => (
                  <option key={c} value={c}>{formatClassLabel(c)}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Jenis Biaya / Pos Tagihan</label>
              <select
                value={filterBiaya}
                onChange={(e) => setFilterBiaya(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Semua Jenis Biaya</option>
                {distinctBiayaNames.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Periode Tagihan</label>
              <select
                value={filterPeriode}
                onChange={(e) => setFilterPeriode(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Semua Periode</option>
                {distinctPeriodes.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Petugas Kasir</label>
              <input
                type="text"
                value={petugas}
                onChange={(e) => setPetugas(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Search & Bulk Presets */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200/80">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
              <div className="relative flex-1 max-w-xs">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama / NoPDKT / ID tagihan..."
                  className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithSaldo}
                  onChange={(e) => setOnlyWithSaldo(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Hanya yang bersaldo (&gt; Rp 0)</span>
              </label>
              <span className="text-[11px] font-bold text-slate-500">
                {studentGroups.length} siswa memiliki tunggakan
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleAutoFillFromSaldo(false)}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                title="Centang semua siswa bersaldo dan isi nominal bayar otomatis hingga batas saldo"
              >
                <Zap size={12} />
                <span>Auto Isi Dari Saldo Tabungan</span>
              </button>
              <button
                type="button"
                onClick={() => handleAutoFillFromSaldo(true)}
                className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-[11px] font-bold transition cursor-pointer"
                title="Centang hanya siswa yang saldo tabungannya cukup untuk melunasi seluruh tagihan terfilter"
              >
                Pilih Saldo Cukup Lunas
              </button>
              <button
                type="button"
                onClick={handleResetAll}
                className="px-2.5 py-1.5 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 rounded-xl text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
              >
                <Eraser size={12} />
                <span>Reset Pilihan</span>
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Student Payment Table */}
        <div className="flex-1 overflow-y-auto overflow-x-auto bg-white">
          <table className="w-full text-xs text-left min-w-[900px]">
            <thead className="bg-slate-50 text-slate-600 uppercase font-black text-[10px] border-b border-slate-200 sticky top-0 z-10 tracking-wider">
              <tr>
                <th className="p-3 pl-5 w-10 text-center">Pilih</th>
                <th className="p-3 w-28">NoPDKT</th>
                <th className="p-3 min-w-[180px]">Nama Siswa &amp; Kelas</th>
                <th className="p-3 min-w-[230px]">Tagihan Terbuka</th>
                <th className="p-3 w-32 text-right">Total Sisa</th>
                <th className="p-3 w-32 text-right">Saldo Tabungan</th>
                <th className="p-3 w-40 text-right">Nominal Bayar (Rp)</th>
                <th className="p-3 pr-5 min-w-[140px]">Catatan (Opsional)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {studentGroups.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-12 text-center text-slate-400 space-y-2">
                    <CreditCard size={30} className="mx-auto text-slate-300" />
                    <p className="font-bold text-slate-700 text-sm">Tidak Ada Tagihan Terbuka</p>
                    <p className="text-xs text-slate-400">
                      Seluruh tagihan pada filter ini sudah lunas atau ubah filter kelas/biaya di atas.
                    </p>
                  </td>
                </tr>
              ) : (
                studentGroups.map((grp) => {
                  const canSelect = grp.liveSaldo > 0 && grp.selectedBills.length > 0 && grp.selectedSisa > 0;
                  const draft = drafts[grp.studentKey];

                  return (
                    <React.Fragment key={grp.studentKey}>
                      <tr
                        className={`transition ${
                          grp.checked && grp.isOverSaldo
                            ? 'bg-rose-50/70'
                            : grp.checked
                            ? 'bg-emerald-50/40'
                            : grp.liveSaldo === 0
                            ? 'bg-slate-50/40 text-slate-500'
                            : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="p-3 pl-5 text-center">
                          <button
                            type="button"
                            disabled={!canSelect}
                            onClick={() => {
                              if (!canSelect) return;
                              updateStudentDraft(grp.studentKey, {
                                checked: !grp.checked,
                                customNominal: !grp.checked ? Math.min(grp.selectedSisa, grp.liveSaldo) : draft?.customNominal,
                              });
                            }}
                            className={`p-1 rounded-lg transition ${
                              !canSelect
                                ? 'text-slate-200 cursor-not-allowed'
                                : grp.checked
                                ? 'text-emerald-600 cursor-pointer'
                                : 'text-slate-300 hover:text-slate-600 cursor-pointer'
                            }`}
                            title={!canSelect ? 'Saldo tabungan Rp 0 / tidak ada tagihan dipilih' : 'Pilih siswa ini'}
                          >
                            {grp.checked ? <CheckSquare size={17} /> : <Square size={17} />}
                          </button>
                        </td>

                        <td className="p-3 font-mono">
                          <div className="font-bold text-slate-800">{grp.nopdkt || '-'}</div>
                          {grp.nis && grp.nis !== grp.nopdkt && (
                            <div className="text-[10px] text-slate-400">NIS: {grp.nis}</div>
                          )}
                        </td>

                        <td className="p-3">
                          <div className="font-bold text-slate-900">{grp.namaSiswa}</div>
                          <div className="text-[11px] text-slate-500">{formatClassLabel(grp.kelasNama || '-')}</div>
                        </td>

                        <td className="p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-700">
                              {grp.selectedBills.length}/{grp.bills.length} tagihan dipilih
                            </span>
                            {grp.bills.length > 0 && (
                              <button
                                type="button"
                                onClick={() => updateStudentDraft(grp.studentKey, { expanded: !grp.expanded })}
                                className="text-[11px] text-indigo-600 hover:text-indigo-800 font-bold inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <span>{grp.expanded ? 'Tutup' : 'Rincian'}</span>
                                {grp.expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                              </button>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                            {grp.selectedBills.map((b) => b.namaBiaya).join(', ') || 'Tidak ada tagihan dipilih'}
                          </div>
                        </td>

                        <td className="p-3 text-right font-mono tabular-nums font-bold text-rose-700">
                          {fmtRp(grp.selectedSisa)}
                        </td>

                        <td className="p-3 text-right font-mono tabular-nums">
                          {grp.liveSaldo === 0 ? (
                            <span className="text-slate-400 font-semibold">Rp 0</span>
                          ) : grp.liveSaldo >= grp.selectedSisa && grp.selectedSisa > 0 ? (
                            <span className="text-emerald-700 font-black">{fmtRp(grp.liveSaldo)}</span>
                          ) : (
                            <span className="text-amber-700 font-bold">{fmtRp(grp.liveSaldo)}</span>
                          )}
                        </td>

                        <td className="p-3 text-right">
                          <input
                            type="number"
                            min={0}
                            max={Math.min(grp.selectedSisa, grp.liveSaldo) || 0}
                            disabled={grp.liveSaldo <= 0 || grp.selectedSisa <= 0}
                            value={grp.payAmount > 0 ? grp.payAmount : ''}
                            placeholder="0"
                            onChange={(e) => {
                              const raw = Math.max(0, parseNumeric(e.target.value));
                              const capped = Math.min(raw, grp.selectedSisa);
                              updateStudentDraft(grp.studentKey, {
                                customNominal: capped,
                                checked: capped > 0 && grp.liveSaldo > 0,
                              });
                            }}
                            className={`w-full px-3 py-1.5 rounded-xl border text-right font-mono tabular-nums font-bold text-xs focus:outline-none transition ${
                              grp.liveSaldo <= 0
                                ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                                : grp.isOverSaldo
                                ? 'bg-rose-50 border-rose-400 text-rose-800'
                                : grp.checked
                                ? 'bg-white border-emerald-400 text-emerald-800'
                                : 'bg-slate-50 border-slate-200 text-slate-800'
                            }`}
                          />
                          {grp.liveSaldo > 0 && grp.payAmount > 0 && (
                            <div className={`text-[10px] font-bold mt-0.5 ${
                              grp.isOverSaldo
                                ? 'text-rose-700'
                                : grp.isLunasPrediction
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}>
                              {grp.isOverSaldo
                                ? 'Melebihi saldo'
                                : grp.isLunasPrediction
                                ? 'Prediksi: LUNAS'
                                : 'Prediksi: SEBAGIAN'}
                            </div>
                          )}
                        </td>

                        <td className="p-3 pr-5">
                          <input
                            type="text"
                            disabled={grp.liveSaldo <= 0}
                            value={grp.catatan}
                            onChange={(e) => updateStudentDraft(grp.studentKey, { catatan: e.target.value })}
                            placeholder={grp.isLunasPrediction ? 'Pelunasan Tagihan' : 'Keterangan...'}
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 placeholder-slate-400 focus:bg-white focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                          />
                        </td>
                      </tr>

                      {grp.expanded && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={8} className="px-10 py-2.5 border-b border-slate-200">
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-bold text-slate-600">
                                Pilih Rincian Tagihan untuk {grp.namaSiswa} ({grp.nopdkt}):
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                                {grp.bills.map((b) => {
                                  const bId = String(b.tagihanId || b.id);
                                  const isIncluded = !draft?.excludedTagihanIds?.[bId];
                                  return (
                                    <label
                                      key={bId}
                                      className={`flex items-center justify-between gap-2 p-2 rounded-xl border text-[11px] cursor-pointer transition ${
                                        isIncluded
                                          ? 'bg-white border-emerald-200 text-slate-800'
                                          : 'bg-slate-100 border-slate-200 text-slate-400'
                                      }`}
                                    >
                                      <span className="flex items-center gap-2 min-w-0">
                                        <input
                                          type="checkbox"
                                          checked={isIncluded}
                                          onChange={() => handleToggleStudentBill(grp.studentKey, bId)}
                                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                        />
                                        <span className="truncate font-semibold">
                                          {b.namaBiaya} {b.periode ? `(${b.periode})` : ''}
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
              <CheckCircle2 size={15} className={totalCheckedStudents > 0 ? 'text-emerald-600' : 'text-slate-400'} />
              <span className="text-slate-600">Dipilih:</span>
              <strong className="font-black text-slate-900 font-mono tabular-nums">
                {totalCheckedStudents} siswa ({totalCheckedBills} tagihan)
              </strong>
            </div>
            <div className="h-4 w-px bg-slate-300 hidden sm:block" />
            <div className="flex items-center gap-1.5">
              <span className="text-slate-600">Total Pembayaran:</span>
              <strong className="font-black text-emerald-700 font-mono tabular-nums text-sm">
                {fmtRp(totalCheckedNominal)}
              </strong>
            </div>
            {invalidOverSaldoCount > 0 && (
              <div className="flex items-center gap-1 text-rose-700 font-bold">
                <AlertTriangle size={14} />
                <span>{invalidOverSaldoCount} siswa melebihi saldo</span>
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
              onClick={handleExecuteBatchPayment}
              disabled={isSubmitting || totalCheckedStudents === 0 || invalidOverSaldoCount > 0}
              className={`px-5 py-2.5 rounded-xl text-xs font-black shadow-sm transition flex items-center gap-2 cursor-pointer ${
                isSubmitting || totalCheckedStudents === 0 || invalidOverSaldoCount > 0
                  ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95'
              }`}
            >
              <Wallet size={15} />
              <span>
                {isSubmitting
                  ? 'Memproses 5 Sheet...'
                  : `Proses Pembayaran (${totalCheckedStudents > 0 ? totalCheckedStudents + ' Siswa' : '0'})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
