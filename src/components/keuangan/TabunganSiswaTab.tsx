import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Wallet, Search, Plus, Trash2, X, ArrowUpRight, ArrowDownRight,
  TrendingUp, TrendingDown, CheckCircle, UserCheck, FileSpreadsheet, User, Building2,
  Upload, FileText, ChevronLeft, ChevronRight, GraduationCap, RefreshCw, FileUp, AlertCircle, CheckCircle2,
  ClipboardCheck, Edit, Save, AlertTriangle, Sparkles, School, Users, RotateCcw, Eye
} from 'lucide-react';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { KeuanganTabungan, seedDefaultKeuanganTransactions, isKeuanganCleared } from '../../data/keuanganSeed';
import { 
  normalizeTabunganRow, 
  formatTabunganForSheet, 
  generateStructuredTabunganId,
  getTabunganNaturalKey,
  deduplicateTabunganList,
  recalculateTabunganBalances,
  summarizeTabunganTotals,
  parseNumeric,
  getTodayJakartaYmd
} from '../../lib/keuanganNormalizers';
import { exportToExcel } from '../../lib/excel';
import { getAllClasses, formatClassLabel, matchClass, getGoogleDriveDirectImageUrl } from '../../lib/utils';
import { 
  getAcademicPeriodInfo, 
  matchAcademicFilter, 
  extractAvailableAcademicYears 
} from '../../lib/academicYear';
import { pullAllSheetsFromGas, pullSpecificSheetFromGas, getStoredGasUrl, isValidGasUrl } from '../../utils/gasSync';
import { fetchFromGAS } from '../../lib/api';
import { parseJsonResponseSafe, shouldFallbackToClientGateway } from '../../lib/browserSheetGateway';
import { DEFAULT_APP_CONFIG } from '../../data/config';
import { autoSyncEngine } from '../../data/autoSyncEngine';
import BatchTabunganModal from './BatchTabunganModal';

export default function TabunganSiswaTab() {
  const { students, settings } = useStore();
  const [selectedSiswaId, setSelectedSiswaId] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterTahunAjaran, setFilterTahunAjaran] = useState('SEMUA');
  const [filterSemester, setFilterSemester] = useState('SEMUA');
  const [filterJenis, setFilterJenis] = useState('');
  const [filterBantuan, setFilterBantuan] = useState<'SEMUA' | 'KJP' | 'NON_KJP' | 'PIP' | 'NON_BANTUAN'>('SEMUA');
  const [searchTerm, setSearchTerm] = useState('');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [isSaldoHoldersModalOpen, setIsSaldoHoldersModalOpen] = useState(false);
  const [saldoHoldersSearch, setSaldoHoldersSearch] = useState('');
  const [saldoHoldersKelasFilter, setSaldoHoldersKelasFilter] = useState('');
  const [saldoHoldersStatusFilter, setSaldoHoldersStatusFilter] = useState('SEMUA');
  const [saldoHoldersBantuanFilter, setSaldoHoldersBantuanFilter] = useState<'SEMUA' | 'KJP' | 'NON_KJP' | 'PIP' | 'NON_BANTUAN'>('SEMUA');
  const [saldoHoldersOnlyPositive, setSaldoHoldersOnlyPositive] = useState(true);
  const [saldoHoldersSort, setSaldoHoldersSort] = useState<'saldo-desc' | 'saldo-asc' | 'name-asc' | 'nopdkt-asc'>('saldo-desc');
  const [editingTabungan, setEditingTabungan] = useState<KeuanganTabungan | null>(null);

  const availableClasses = useMemo(() => getAllClasses(students), [students]);

  // Helper to extract comparable millisecond timestamp from any date format
  const getNormalizedTimestamp = (t: any): number => {
    if (!t) return 0;
    const val = t.tanggal || t.Tanggal || t.createdAt || t.CreatedAt || t.UpdatedAt || '';
    if (!val) return 0;
    if (typeof val === 'number') return val;
    const str = String(val).trim();
    const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(.*)$/);
    if (dmy) {
      const d = parseInt(dmy[1], 10);
      const m = parseInt(dmy[2], 10) - 1;
      const y = parseInt(dmy[3], 10);
      return new Date(y, m, d).getTime();
    }
    const parsed = new Date(str).getTime();
    return isNaN(parsed) ? 0 : parsed;
  };

  // Tabungan State
  const [tabunganList, setTabunganList] = useState<KeuanganTabungan[]>(() => {
    if (isKeuanganCleared()) {
      return [];
    }
    const rawData = db.get<any>('keuangan_tabungan') || db.get<any>('TABUNGAN') || [];
    const normalized = rawData.map((row: any, idx: number) => normalizeTabunganRow(row, idx, students));
    return deduplicateTabunganList(normalized);
  });

  const [isSyncingLatest, setIsSyncingLatest] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);

  useEffect(() => {
    let isSubscribed = true;

    const refreshFromDb = () => {
      const latest = db.get<any>('keuangan_tabungan') || db.get<any>('TABUNGAN') || [];
      const normalized = latest.map((row: any, idx: number) => normalizeTabunganRow(row, idx, students));
      const deduped = deduplicateTabunganList(normalized);
      if (deduped.length > 0 && deduped.length < latest.length) {
        db.set('keuangan_tabungan', deduped, { skipPush: true });
        db.set('TABUNGAN', deduped, { skipPush: true });
      }
      setTabunganList(deduped);
    };

    // Tarik data remote dari Google Sheets saat inisialisasi awal
    const pullLatestTabunganImmediately = async () => {
      const currentLocal = db.get<any>('keuangan_tabungan') || db.get<any>('TABUNGAN') || [];
      // Jika data sudah tersedia di memori, tidak perlu menarik remote berulang kali
      if (currentLocal && currentLocal.length > 0) {
        return;
      }
      setIsSyncingLatest(true);
      try {
        const fastRes = await pullSpecificSheetFromGas('TABUNGAN');
        if (isSubscribed && fastRes.success && Array.isArray(fastRes.data) && fastRes.data.length > 0) {
          const normalizedRemote = deduplicateTabunganList(fastRes.data.map((row: any, idx: number) => normalizeTabunganRow(row, idx, students)));
          setTabunganList(normalizedRemote);
          db.set('keuangan_tabungan', normalizedRemote, { skipPush: true });
          db.set('TABUNGAN', normalizedRemote, { skipPush: true });
          setLastSyncTime(new Date());
        }
      } catch (err) {
        console.warn('Silent on-mount Tabungan initial sync fallback:', err);
      } finally {
        if (isSubscribed) {
          setIsSyncingLatest(false);
        }
      }
    };

    pullLatestTabunganImmediately();

    const handleDbUpdated = (e: any) => {
      const key = e.detail?.key;
      if (!key || key === 'keuangan_tabungan' || key === 'TABUNGAN' || key === 'keuangan_all' || key === 'all_idb') {
        refreshFromDb();
      }
    };
    const handleClear = () => {
      setTabunganList([]);
    };
    window.addEventListener('erp-db-updated', handleDbUpdated);
    window.addEventListener('erp-db-synced', refreshFromDb);
    window.addEventListener('erp-keuangan-updated', refreshFromDb);
    window.addEventListener('erp-keuangan-cleared', handleClear);

    // Hydration check in case IndexedDB loads right after mount
    const timer1 = setTimeout(refreshFromDb, 60);
    const timer2 = setTimeout(refreshFromDb, 300);

    return () => {
      isSubscribed = false;
      clearTimeout(timer1);
      clearTimeout(timer2);
      window.removeEventListener('erp-db-updated', handleDbUpdated);
      window.removeEventListener('erp-db-synced', refreshFromDb);
      window.removeEventListener('erp-keuangan-updated', refreshFromDb);
      window.removeEventListener('erp-keuangan-cleared', handleClear);
    };
  }, [students]);

  // Modal Form State
  const [formData, setFormData] = useState({
    siswaId: '',
    namaSiswa: '',
    tanggal: getTodayJakartaYmd(),
    jenis: 'SETOR' as 'SETOR' | 'TARIK',
    nominal: 10000,
    petugasId: 'Bendahara',
    keterangan: 'Tabungan',
  });

  const [siswaSearchInput, setSiswaSearchInput] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  
  // Sync & Import State
  const [isPullingGas, setIsPullingGas] = useState(false);
  const [isRecalculatingSaldo, setIsRecalculatingSaldo] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importRawText, setImportRawText] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [syncFeedback, setSyncFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const saveTabunganToDb = (newList: KeuanganTabungan[], syncRemote: boolean = false) => {
    const unique = deduplicateTabunganList(newList);
    setTabunganList(unique);
    db.set('keuangan_tabungan', unique, { skipPush: !syncRemote });
    db.set('TABUNGAN', unique, { skipPush: !syncRemote });
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_tabungan' } }));
    window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'TABUNGAN' } }));
    // Riwayat TABUNGAN disinkronkan ke sheet TABUNGAN hanya jika syncRemote eksplisit true (misal Impor Massal).
    if (syncRemote) {
      autoSyncEngine.markTableEdited('TABUNGAN');
      autoSyncEngine.pushSpecificTables(['TABUNGAN']).catch((err) => {
        console.warn('Auto-sync on-change tabungan failed:', err);
      });
    }
  };

  const getActiveGasUrl = () => {
    return (settings?.scriptUrl || settings?.gasUrl || getStoredGasUrl() || '').trim();
  };

  // Pull Directly from Google Sheets Web App (Sheet TABUNGAN)
  const handlePullFromGas = async () => {
    const gasUrl = getActiveGasUrl();
    if (!isValidGasUrl(gasUrl)) {
      setSyncFeedback({
        type: 'error',
        message: 'URL Google Apps Script belum valid. Atur URL Web App di menu Pengaturan Akun / Database.'
      });
      return;
    }

    setIsPullingGas(true);
    setSyncFeedback(null);
    try {
      let remoteTabungan: any[] = [];
      const fastRes = await pullSpecificSheetFromGas('TABUNGAN', gasUrl);
      if (fastRes.success && Array.isArray(fastRes.data) && fastRes.data.length > 0) {
        remoteTabungan = fastRes.data;
      } else {
        const res = await pullAllSheetsFromGas(gasUrl);
        if (res.success && res.data) {
          remoteTabungan = res.data.TABUNGAN || res.data.tabungan || [];
        }
      }

      if (Array.isArray(remoteTabungan) && remoteTabungan.length > 0) {
        const converted = remoteTabungan.map((row: any, idx: number) => normalizeTabunganRow(row, idx, students));
        saveTabunganToDb(converted, false);
        setSyncFeedback({
          type: 'success',
          message: `Berhasil menarik ${converted.length} baris riwayat tabungan dari Google Sheets (Sheet TABUNGAN)!`
        });
      } else {
        setSyncFeedback({
          type: 'error',
          message: 'Sheet "TABUNGAN" di Google Spreadsheet saat ini belum memiliki baris data (kosong).'
        });
      }
    } catch (err: any) {
      setSyncFeedback({
        type: 'error',
        message: 'Terjadi kendala jaringan saat menarik data: ' + (err.message || String(err))
      });
    } finally {
      setIsPullingGas(false);
    }
  };

  const handleRecalculateSaldoSheet = async () => {
    const gasUrl = getActiveGasUrl();
    const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
    if (!isValidGasUrl(gasUrl)) {
      Swal.fire({
        icon: 'warning',
        title: 'URL Apps Script Belum Valid',
        text: 'Atur URL Web App Google Apps Script di menu Pengaturan Database terlebih dahulu.'
      });
      return;
    }

    setIsRecalculatingSaldo(true);
    setSyncFeedback(null);
    try {
      const response = await fetch('/api/keuangan/tabungan/recalculate-saldo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spreadsheetId, scriptUrl: gasUrl })
      });
      const parsed = await parseJsonResponseSafe(response);
      if (response.ok && parsed.isJson && parsed.json?.success) {
        const resData = parsed.json;
        if (Array.isArray(resData.rows) && resData.rows.length > 0) {
          const normalized = resData.rows.map((row: any, idx: number) => normalizeTabunganRow(row, idx, students));
          saveTabunganToDb(normalized, false);
        }
        setLastSyncTime(new Date());
        setSyncFeedback({
          type: 'success',
          message: resData.message || `Berhasil menghitung & mengisi kolom saldoSebelumnya dan SaldoAkhir pada ${resData.updatedCount || 0} baris Sheet TABUNGAN.`
        });
        Swal.fire({
          icon: 'success',
          title: 'Saldo Sheet TABUNGAN Diperbarui!',
          html: `Total baris diperiksa: <b>${Number(resData.total || 0).toLocaleString('id-ID')}</b><br>Baris diperbarui: <b>${Number(resData.updatedCount || 0).toLocaleString('id-ID')}</b> (${Number(resData.studentCount || 0)} siswa)`,
          confirmButtonColor: '#10b981'
        });
      } else {
        throw new Error(parsed.json?.error || parsed.json?.message || 'Gagal memperbarui saldo sheet TABUNGAN.');
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      setSyncFeedback({ type: 'error', message: msg });
      Swal.fire({ icon: 'error', title: 'Gagal Mengisi Saldo Sheet', text: msg });
    } finally {
      setIsRecalculatingSaldo(false);
    }
  };

  // File Upload (.xlsx, .xls, .csv)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = new Uint8Array(evt.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        
        // Find sheet TABUNGAN or use the first sheet
        const sheetName = workbook.SheetNames.find(n => n.toUpperCase().includes('TABUNG')) || workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const rawJson: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

        if (!rawJson || rawJson.length === 0) {
          alert(`File kosong atau sheet "${sheetName}" tidak berisi data baris.`);
          return;
        }

        const normalized = rawJson.map((row, idx) => normalizeTabunganRow(row, idx, students));

        if (importMode === 'replace') {
          saveTabunganToDb(normalized, true);
        } else {
          const map = new Map(tabunganList.map(t => [t.id, t]));
          normalized.forEach(t => map.set(t.id, t));
          saveTabunganToDb(Array.from(map.values()), true);
        }

        setIsImportModalOpen(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
        alert(`Berhasil mengimpor ${normalized.length} mutasi tabungan dari file "${file.name}"!`);
      } catch (err: any) {
        console.error('Error parsing excel:', err);
        alert('Gagal memproses file Excel: ' + (err.message || 'Format tidak didukung.'));
      }
    };
    reader.readAsArrayBuffer(file);
  };

  // Text / TSV / Copy-Paste Import
  const handleTextImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!importRawText.trim()) {
      alert('Silakan tempel (paste) data tabel spreadsheet terlebih dahulu.');
      return;
    }

    try {
      let rawJson: any[] = [];
      try {
        const workbook = XLSX.read(importRawText, { type: 'string' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        rawJson = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      } catch {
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
        alert('Format data tidak dikenali. Pastikan menyertakan baris judul kolom.');
        return;
      }

      const normalized = rawJson.map((row, idx) => normalizeTabunganRow(row, idx, students));

      if (importMode === 'replace') {
        saveTabunganToDb(normalized, true);
      } else {
        const map = new Map(tabunganList.map(t => [t.id, t]));
        normalized.forEach(t => map.set(t.id, t));
        saveTabunganToDb(Array.from(map.values()), true);
      }

      setIsImportModalOpen(false);
      setImportRawText('');
      alert(`Berhasil mengimpor ${normalized.length} transaksi tabungan secara permanen!`);
    } catch (err: any) {
      alert('Gagal memproses data: ' + err.message);
    }
  };

  const availableAcademicYears = useMemo(() => {
    const dates = tabunganList.map(t => t.tanggal);
    return extractAvailableAcademicYears(dates);
  }, [tabunganList]);

  // Memanggil seluruh siswa (aktif, lulus, alumni, pindahan)
  const allStudents = useMemo(() => {
    return students;
  }, [students]);

  // Distinct Siswa List with Savings (resolusi berbasis ID/NoPDKT/NISN, bukan NamaSiswa)
  const distinctSiswaList = useMemo(() => {
    const map = new Map<string, { id: string; name: string; class: string }>();
    const idAlias = new Map<string, string>();
    const addAlias = (raw: any, targetId: string) => {
      if (!raw) return;
      const str = String(raw).replace(/^'+/, '').trim().toUpperCase();
      if (!str || str === '-') return;
      idAlias.set(str, targetId);
      const noPrefix = str.replace(/^SIS_?/i, '');
      if (noPrefix) {
        idAlias.set(noPrefix, targetId);
        if (/^\d+$/.test(noPrefix)) {
          idAlias.set(String(Number(noPrefix)), targetId);
          idAlias.set(noPrefix.padStart(3, '0'), targetId);
        }
      }
    };
    allStudents.forEach(s => {
      map.set(s.id, { id: s.id, name: s.name, class: s.class || '' });
      addAlias(s.id, s.id);
      addAlias(s.nopdkt || (s as any).NoPDKT || (s as any).noPdkt, s.id);
      addAlias(s.nis, s.id);
      addAlias(s.nisn, s.id);
    });
    tabunganList.forEach(t => {
      const codeFromId = String(t.tabunganId || t.id || '').match(/^(?:TAB|TAR)_([A-Za-z0-9-]+?)(?:_|$)/i)?.[1] || '';
      const rawKey = String(t.siswaId || (t as any).nopdkt || (t as any).NoPDKT || codeFromId || '').replace(/^'+/, '').trim().toUpperCase();
      if (!rawKey || map.has(t.siswaId) || idAlias.has(rawKey)) return;
      const canonicalId = String(t.siswaId || codeFromId || '').trim();
      if (canonicalId && !map.has(canonicalId)) {
        map.set(canonicalId, { id: canonicalId, name: t.namaSiswa, class: '-' });
        addAlias(canonicalId, canonicalId);
      }
    });
    const all = Array.from(map.values());
    if (!filterKelas) return all;
    return all.filter(s => matchClass(s.class, filterKelas));
  }, [allStudents, tabunganList, filterKelas]);

  // Map students by ID and NIS for O(1) class lookup
  const studentClassMap = useMemo(() => {
    const map = new Map<string, string>();
    students.forEach(s => {
      if (s.id) map.set(s.id, s.class || '');
      if (s.nis) map.set(s.nis, s.class || '');
    });
    return map;
  }, [students]);

  // Compute running balance once per tabunganList change (O(N) operation in chronological Tanggal order)
  const itemsWithRunningBalance = useMemo(() => {
    // 1. Urutkan secara kronologis dari tanggal terlama ke terbaru, tie-break No urut / urutan sheet
    const indexed = tabunganList.map((t, origIdx) => ({ t, origIdx }));
    const sorted = indexed.sort((a, b) => {
      const timeA = getNormalizedTimestamp(a.t);
      const timeB = getNormalizedTimestamp(b.t);
      if (timeA > 0 && timeB > 0 && timeA !== timeB) return timeA - timeB;
      const jenisOrderA = (a.t.jenis === 'SETOR' || a.t.jenisTransaksi === 'SETOR') ? 0 : 1;
      const jenisOrderB = (b.t.jenis === 'SETOR' || b.t.jenisTransaksi === 'SETOR') ? 0 : 1;
      if (jenisOrderA !== jenisOrderB) return jenisOrderA - jenisOrderB;
      const noA = Number((a.t as any).no ?? (a.t as any).No ?? 0);
      const noB = Number((b.t as any).no ?? (b.t as any).No ?? 0);
      if (noA > 0 && noB > 0 && noA !== noB) return noA - noB;
      return a.origIdx - b.origIdx;
    }).map(x => x.t);

    const { rows: recalculated } = recalculateTabunganBalances(sorted, students);
    const withRunningBalance = recalculated.map((t: any) => {
      const nom = parseNumeric(t.nominal);
      const isSetor = t.jenis === 'SETOR' || t.jenisTransaksi === 'SETOR';
      const rawClass = String(t.studentClass || t.kelas || t.Kelas || '').trim();
      const studentClass = (rawClass && rawClass !== 'Semua Kelas' ? rawClass : '') || studentClassMap.get(t.siswaId) || 'Semua Kelas';
      const debit = isSetor ? nom : 0;
      const kredit = !isSetor ? nom : 0;

      return {
        ...t,
        tabunganId: t.tabunganId || t.id,
        jenisTransaksi: (isSetor ? 'SETOR' : 'TARIK') as 'SETOR' | 'TARIK',
        debit,
        kredit,
        studentClass,
        saldoSebelumnya: t.saldoSebelumnya ?? 0,
        saldo: t.SaldoAkhir ?? t.saldo ?? 0,
      };
    });

    // 2. Tampilkan langsung transaksi tanggal terbaru di baris paling atas (Page 1)
    return withRunningBalance.sort((a, b) => {
      const timeA = getNormalizedTimestamp(a);
      const timeB = getNormalizedTimestamp(b);
      if (timeA !== timeB) return timeB - timeA;
      const jenisOrderA = (a.jenis === 'SETOR' || a.jenisTransaksi === 'SETOR') ? 0 : 1;
      const jenisOrderB = (b.jenis === 'SETOR' || b.jenisTransaksi === 'SETOR') ? 0 : 1;
      if (jenisOrderA !== jenisOrderB) return jenisOrderB - jenisOrderA;
      const noA = Number((a as any).no ?? (a as any).No ?? 0);
      const noB = Number((b as any).no ?? (b as any).No ?? 0);
      if (noA > 0 && noB > 0 && noA !== noB) return noB - noA;
      return 0;
    });
  }, [tabunganList, studentClassMap, students]);

  const selectedSiswaKeySet = useMemo(() => {
    const keys = new Set<string>();
    if (!selectedSiswaId) return keys;
    const pushKey = (v: any) => {
      if (!v) return;
      const raw = String(v).replace(/^'+/, '').trim().toUpperCase();
      if (!raw || raw === '-') return;
      keys.add(raw);
      const stripped = raw.replace(/^SIS_?/i, '');
      if (stripped) {
        keys.add(stripped);
        if (/^\d+$/.test(stripped)) {
          keys.add(String(Number(stripped)));
          keys.add(stripped.padStart(3, '0'));
        }
      }
    };
    pushKey(selectedSiswaId);
    const st = students.find(
      (s) =>
        s.id === selectedSiswaId ||
        String(s.nopdkt || (s as any).NoPDKT || '').trim() === selectedSiswaId
    );
    if (st) {
      pushKey(st.id);
      pushKey(st.nopdkt);
      pushKey((st as any).NoPDKT);
      pushKey((st as any).noPdkt);
      pushKey(st.nis);
      pushKey(st.nisn);
    }
    return keys;
  }, [selectedSiswaId, students]);

  const matchesSelectedSiswa = (t: any): boolean => {
    if (!selectedSiswaId) return true;
    const codeFromId = String(t?.tabunganId || t?.id || '').match(/^(?:TAB|TAR)_([A-Za-z0-9-]+?)(?:_|$)/i)?.[1] || '';
    const txKeys = [t?.siswaId, t?.nisn, t?.nopdkt, t?.NoPDKT, codeFromId]
      .filter(Boolean)
      .map((v) => String(v).replace(/^'+/, '').replace(/^SIS_?/i, '').trim().toUpperCase());
    return txKeys.some((k) => selectedSiswaKeySet.has(k) || (/^\d+$/.test(k) && selectedSiswaKeySet.has(k.padStart(3, '0'))));
  };

  // Map student KJP / PIP status by canonical ID/NoPDKT/NISN
  const studentBantuanMap = useMemo(() => {
    const map = new Map<string, { isKjp: boolean; isPip: boolean }>();
    const normalizeTok = (val: any) => String(val ?? '').replace(/^'+/, '').trim().toUpperCase();
    allStudents.forEach((s) => {
      const rawKjp = String((s as any)?.PenerimaKJP ?? s.penerimaKjp ?? (s as any)?.KJP ?? '').trim().toLowerCase();
      const rawPip = String((s as any)?.PenerimaPIP ?? s.penerimaPip ?? (s as any)?.PIP ?? '').trim().toLowerCase();
      const isKjp = Boolean(
        s.penerimaKjp === true ||
        (s as any)?.isKjp === true ||
        rawKjp === 'ya' ||
        rawKjp === 'true' ||
        rawKjp.includes('kjp') ||
        (String(s.nomorKjp || (s as any)?.NomorKJP || '').replace(/[-_\s]/g, '').length >= 4 && rawKjp !== 'tidak' && rawKjp !== 'no')
      );
      const isPip = Boolean(
        s.penerimaPip === true ||
        (s as any)?.isPip === true ||
        rawPip === 'ya' ||
        rawPip === 'true' ||
        rawPip.includes('pip') ||
        (String(s.nomorPip || (s as any)?.NomorPIP || '').replace(/[-_\s]/g, '').length >= 4 && rawPip !== 'tidak' && rawPip !== 'no')
      );
      const flags = { isKjp, isPip };
      [s.id, s.nopdkt, (s as any).NoPDKT, (s as any).noPdkt, s.nis, s.nisn].filter(Boolean).forEach((k) => {
        const tok = normalizeTok(k);
        if (!tok || tok === '-') return;
        map.set(tok, flags);
        const noPref = tok.replace(/^SIS_?/i, '');
        if (noPref) {
          map.set(noPref, flags);
          if (/^\d+$/.test(noPref)) {
            map.set(String(Number(noPref)), flags);
            map.set(noPref.padStart(3, '0'), flags);
          }
        }
      });
    });
    return map;
  }, [allStudents]);

  const getTxBantuanFlags = (t: any): { isKjp: boolean; isPip: boolean } => {
    const codeFromId = String(t?.tabunganId || t?.id || '').match(/^(?:TAB|TAR)_([A-Za-z0-9-]+?)(?:_|$)/i)?.[1] || '';
    const cands = [t?.siswaId, t?.nopdkt, t?.NoPDKT, t?.nisn, codeFromId].filter(Boolean);
    for (const c of cands) {
      const tok = String(c).replace(/^'+/, '').trim().toUpperCase();
      const noPref = tok.replace(/^SIS_?/i, '');
      const padded = /^\d+$/.test(noPref) ? noPref.padStart(3, '0') : noPref;
      const hit = studentBantuanMap.get(tok) || studentBantuanMap.get(noPref) || studentBantuanMap.get(padded);
      if (hit) return hit;
    }
    return { isKjp: false, isPip: false };
  };

  // Filtered Tabungan Items
  const filteredAndCalculatedItems = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return itemsWithRunningBalance.filter(t => {
      const matchesQ = !searchTerm || 
        String(t.namaSiswa || '').toLowerCase().includes(q) || 
        String(t.siswaId || '').toLowerCase().includes(q) || 
        String(t.tabunganId || t.id || '').toLowerCase().includes(q) || 
        String(t.keterangan || t.catatan || '').toLowerCase().includes(q) || 
        String(t.petugasId || t.createdBy || '').toLowerCase().includes(q);

      const matchesSiswa = matchesSelectedSiswa(t);
      const matchesKelas = !filterKelas || matchClass(t.studentClass, filterKelas);
      const matchesTA = matchAcademicFilter(t.tanggal, filterTahunAjaran, filterSemester);
      const matchesJenis = !filterJenis || t.jenisTransaksi === filterJenis || t.jenis === filterJenis;
      let matchesBantuan = true;
      if (filterBantuan !== 'SEMUA') {
        const { isKjp, isPip } = getTxBantuanFlags(t);
        if (filterBantuan === 'KJP') matchesBantuan = isKjp;
        else if (filterBantuan === 'NON_KJP') matchesBantuan = !isKjp;
        else if (filterBantuan === 'PIP') matchesBantuan = isPip;
        else if (filterBantuan === 'NON_BANTUAN') matchesBantuan = !isKjp && !isPip;
      }

      return matchesQ && matchesSiswa && matchesKelas && matchesTA && matchesJenis && matchesBantuan;
    });
  }, [itemsWithRunningBalance, selectedSiswaId, selectedSiswaKeySet, filterKelas, filterTahunAjaran, filterSemester, filterJenis, filterBantuan, studentBantuanMap, searchTerm]);

  const totalPages = Math.ceil(filteredAndCalculatedItems.length / pageSize) || 1;
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredAndCalculatedItems.slice(start, start + pageSize);
  }, [filteredAndCalculatedItems, currentPage, pageSize]);

  // Overall Total Savings (Total Tabungan = Jumlah SETOR - TARIK)
  const overallTabunganStats = useMemo(() => {
    return summarizeTabunganTotals(tabunganList);
  }, [tabunganList]);

  const totalSaldoSemua = overallTabunganStats.totalNet;
  const totalSetorSemua = overallTabunganStats.totalSetor;
  const totalTarikSemua = overallTabunganStats.totalTarik;

  // Rincian Saldo Bersih Per Siswa (berbasis ID/NoPDKT/NISN, bukan NamaSiswa)
  const saldoHoldersAll = useMemo(() => {
    const aliasToStudent = new Map<string, any>();
    const normalizeToken = (val: any) => String(val ?? '').replace(/^'+/, '').trim().toUpperCase();
    const pushAlias = (raw: any, studentObj: any) => {
      const tok = normalizeToken(raw);
      if (!tok || tok === '-') return;
      if (!aliasToStudent.has(tok)) aliasToStudent.set(tok, studentObj);
      const noPrefix = tok.replace(/^SIS_?/i, '');
      if (noPrefix) {
        if (!aliasToStudent.has(noPrefix)) aliasToStudent.set(noPrefix, studentObj);
        if (/^\d+$/.test(noPrefix)) {
          const unpadded = String(Number(noPrefix));
          const padded3 = noPrefix.padStart(3, '0');
          if (!aliasToStudent.has(unpadded)) aliasToStudent.set(unpadded, studentObj);
          if (!aliasToStudent.has(padded3)) aliasToStudent.set(padded3, studentObj);
        }
      }
    };

    allStudents.forEach((s) => {
      pushAlias(s.id, s);
      pushAlias(s.nopdkt || (s as any).NoPDKT || (s as any).noPdkt, s);
      pushAlias(s.nis, s);
      pushAlias(s.nisn, s);
    });

    interface HolderAgg {
      key: string;
      selectSiswaId: string;
      nopdkt: string;
      nisn: string;
      namaSiswa: string;
      kelas: string;
      status: string;
      isKjp: boolean;
      isPip: boolean;
      totalSetor: number;
      totalTarik: number;
      saldoBersih: number;
      txCount: number;
      lastDate: string;
    }

    const groups = new Map<string, HolderAgg>();

    tabunganList.forEach((t, idx) => {
      if (!t) return;
      const statusTx = String(t.status || 'SUKSES').toUpperCase().trim();
      if (['BATAL', 'DIBATALKAN', 'CANCELLED', 'VOID', 'GAGAL'].includes(statusTx)) return;

      const codeFromId = String(t.tabunganId || t.id || '').match(/^(?:TAB|TAR)_([A-Za-z0-9-]+?)(?:_|$)/i)?.[1] || '';
      const candIds = [t.siswaId, (t as any).nopdkt, (t as any).NoPDKT, t.nisn, codeFromId].filter(Boolean);

      let matchedSt: any = undefined;
      for (const c of candIds) {
        const tok = normalizeToken(c);
        const noPref = tok.replace(/^SIS_?/i, '');
        const padded = /^\d+$/.test(noPref) ? noPref.padStart(3, '0') : noPref;
        matchedSt = aliasToStudent.get(tok) || aliasToStudent.get(noPref) || aliasToStudent.get(padded);
        if (matchedSt) break;
      }

      const stNopdkt = String(
        matchedSt?.nopdkt || (matchedSt as any)?.NoPDKT || (matchedSt as any)?.noPdkt ||
        (t as any).nopdkt || (t as any).NoPDKT || codeFromId ||
        (t.siswaId && !String(t.siswaId).startsWith('SIS_') ? t.siswaId : '') || ''
      ).replace(/^'+/, '').replace(/^SIS_?/i, '').trim();
      const displayNopdkt = /^\d+$/.test(stNopdkt) && stNopdkt.length < 3 ? stNopdkt.padStart(3, '0') : stNopdkt;

      const groupKey = matchedSt
        ? `ST_${String(matchedSt.id || displayNopdkt || matchedSt.nisn)}`
        : `RAW_${normalizeToken(t.siswaId || displayNopdkt || t.nisn || codeFromId || `ROW_${idx}`)}`;

      let agg = groups.get(groupKey);
      if (!agg) {
        const rawKjp = String((matchedSt as any)?.PenerimaKJP ?? matchedSt?.penerimaKjp ?? '').trim().toLowerCase();
        const rawPip = String((matchedSt as any)?.PenerimaPIP ?? matchedSt?.penerimaPip ?? '').trim().toLowerCase();
        const isKjp = Boolean(
          matchedSt?.penerimaKjp === true ||
          (matchedSt as any)?.isKjp === true ||
          rawKjp === 'ya' ||
          rawKjp === 'true' ||
          rawKjp.includes('kjp')
        );
        const isPip = Boolean(
          matchedSt?.penerimaPip === true ||
          (matchedSt as any)?.isPip === true ||
          rawPip === 'ya' ||
          rawPip === 'true' ||
          rawPip.includes('pip')
        );

        agg = {
          key: groupKey,
          selectSiswaId: String(matchedSt?.id || t.siswaId || displayNopdkt || '').trim(),
          nopdkt: displayNopdkt || '-',
          nisn: String(matchedSt?.nisn || t.nisn || '-').trim() || '-',
          namaSiswa: String(matchedSt?.name || t.namaSiswa || `Siswa (${displayNopdkt || '-'})`).trim(),
          kelas: String(matchedSt?.class || (t.studentClass && t.studentClass !== 'Semua Kelas' ? t.studentClass : '') || '-').trim() || '-',
          status: String(matchedSt?.status || 'Aktif').trim() || 'Aktif',
          isKjp,
          isPip,
          totalSetor: 0,
          totalTarik: 0,
          saldoBersih: 0,
          txCount: 0,
          lastDate: '',
        };
        groups.set(groupKey, agg);
      }

      const rawJ = String(t.jenis || t.jenisTransaksi || '').toUpperCase().trim();
      const rawId = String(t.tabunganId || t.id || '').toUpperCase().trim();
      const debitVal = parseNumeric(t.debit ?? 0);
      const kreditVal = parseNumeric(t.kredit ?? 0);
      const nomFallback = parseNumeric(t.nominal ?? 0);
      const isTarik =
        rawJ.includes('TARIK') ||
        rawJ.includes('KELUAR') ||
        rawJ.includes('KREDIT') ||
        (!rawJ.includes('SETOR') && rawId.startsWith('TAR_')) ||
        (!rawJ && kreditVal > 0 && debitVal === 0);

      if (isTarik) {
        agg.totalTarik += kreditVal > 0 ? kreditVal : (nomFallback > 0 ? nomFallback : debitVal);
      } else {
        agg.totalSetor += debitVal > 0 ? debitVal : (nomFallback > 0 ? nomFallback : kreditVal);
      }
      agg.saldoBersih = agg.totalSetor - agg.totalTarik;
      agg.txCount += 1;
      const tgl = String(t.tanggal || '').slice(0, 10);
      if (tgl && (!agg.lastDate || tgl > agg.lastDate)) {
        agg.lastDate = tgl;
      }
    });

    return Array.from(groups.values());
  }, [tabunganList, allStudents]);

  const positiveSaldoHoldersCount = useMemo(
    () => saldoHoldersAll.filter((h) => h.saldoBersih > 0).length,
    [saldoHoldersAll]
  );

  const positiveSaldoHoldersTotal = useMemo(
    () => saldoHoldersAll.filter((h) => h.saldoBersih > 0).reduce((acc, h) => acc + h.saldoBersih, 0),
    [saldoHoldersAll]
  );

  const filteredSaldoHolders = useMemo(() => {
    const q = saldoHoldersSearch.trim().toLowerCase();
    const list = saldoHoldersAll.filter((h) => {
      if (saldoHoldersOnlyPositive && !(h.saldoBersih > 0)) return false;
      if (saldoHoldersKelasFilter && !matchClass(h.kelas, saldoHoldersKelasFilter)) return false;
      if (saldoHoldersStatusFilter !== 'SEMUA' && h.status.toLowerCase() !== saldoHoldersStatusFilter.toLowerCase()) return false;
      if (saldoHoldersBantuanFilter === 'KJP' && !h.isKjp) return false;
      if (saldoHoldersBantuanFilter === 'NON_KJP' && h.isKjp) return false;
      if (saldoHoldersBantuanFilter === 'PIP' && !h.isPip) return false;
      if (saldoHoldersBantuanFilter === 'NON_BANTUAN' && (h.isKjp || h.isPip)) return false;
      if (!q) return true;
      return (
        h.namaSiswa.toLowerCase().includes(q) ||
        h.nopdkt.toLowerCase().includes(q) ||
        h.nisn.toLowerCase().includes(q) ||
        h.kelas.toLowerCase().includes(q) ||
        h.selectSiswaId.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (saldoHoldersSort === 'saldo-desc') return b.saldoBersih - a.saldoBersih || a.namaSiswa.localeCompare(b.namaSiswa, 'id');
      if (saldoHoldersSort === 'saldo-asc') return a.saldoBersih - b.saldoBersih || a.namaSiswa.localeCompare(b.namaSiswa, 'id');
      if (saldoHoldersSort === 'name-asc') return a.namaSiswa.localeCompare(b.namaSiswa, 'id');
      const npA = parseInt(a.nopdkt.replace(/\D/g, '') || '999999', 10);
      const npB = parseInt(b.nopdkt.replace(/\D/g, '') || '999999', 10);
      return npA - npB || a.namaSiswa.localeCompare(b.namaSiswa, 'id');
    });
  }, [
    saldoHoldersAll,
    saldoHoldersSearch,
    saldoHoldersKelasFilter,
    saldoHoldersStatusFilter,
    saldoHoldersBantuanFilter,
    saldoHoldersOnlyPositive,
    saldoHoldersSort
  ]);

  const filteredSaldoHoldersTotal = useMemo(
    () => filteredSaldoHolders.reduce((acc, h) => acc + h.saldoBersih, 0),
    [filteredSaldoHolders]
  );

  // Selected Student Details & Balance
  const selectedStudentObj = useMemo(() => {
    if (!selectedSiswaId) return null;
    return distinctSiswaList.find(s => s.id === selectedSiswaId) || students.find(s => s.id === selectedSiswaId);
  }, [selectedSiswaId, distinctSiswaList, students]);

  const selectedStudentStats = useMemo(() => {
    if (!selectedSiswaId) return { totalSetor: 0, totalTarik: 0, totalNet: 0 };
    return summarizeTabunganTotals(tabunganList.filter(t => matchesSelectedSiswa(t)));
  }, [tabunganList, selectedSiswaId, selectedSiswaKeySet]);

  const selectedStudentBalance = selectedStudentStats.totalNet;
  const selectedStudentSetor = selectedStudentStats.totalSetor;
  const selectedStudentTarik = selectedStudentStats.totalTarik;

  // Total balance of currently filtered items (Jumlah SETOR - TARIK)
  const filteredTotalSaldo = useMemo(() => {
    return summarizeTabunganTotals(filteredAndCalculatedItems).totalNet;
  }, [filteredAndCalculatedItems]);

  const hasActiveFilter = Boolean(selectedSiswaId || filterKelas || filterJenis || filterBantuan !== 'SEMUA' || filterTahunAjaran !== 'SEMUA' || filterSemester !== 'SEMUA' || searchTerm);

  // Modal Filters: Filter Kelas & Status Siswa
  const [modalFilterKelas, setModalFilterKelas] = useState('');
  const [modalFilterStatus, setModalFilterStatus] = useState('Aktif');

  // Filtered list of students for modal based on selected class and status
  const modalFilteredStudents = useMemo(() => {
    return allStudents.filter(s => {
      const matchK = !modalFilterKelas || modalFilterKelas === 'Semua Kelas' || matchClass(s.class, modalFilterKelas);
      const sStatus = String(s.status || 'Aktif').trim();
      const matchS = !modalFilterStatus || modalFilterStatus === 'Semua Status' || sStatus.toLowerCase() === modalFilterStatus.toLowerCase();
      return matchK && matchS;
    });
  }, [allStudents, modalFilterKelas, modalFilterStatus]);

  // Filtered list of students for autocomplete within modal
  const autocompleteStudents = useMemo(() => {
    const pool = modalFilteredStudents;
    if (!siswaSearchInput.trim()) return pool.slice(0, 15);
    const q = siswaSearchInput.toLowerCase();
    return pool.filter(s => 
      s.name.toLowerCase().includes(q) || 
      String(s.nopdkt || (s as any).NoPDKT || '').toLowerCase().includes(q) ||
      String(s.nis || s.nisn || '').toLowerCase().includes(q) ||
      String(s.class || '').toLowerCase().includes(q) ||
      String(s.id || '').toLowerCase().includes(q)
    ).slice(0, 25);
  }, [modalFilteredStudents, siswaSearchInput]);

  // Deteksi apakah kata kunci pencarian cocok dengan siswa berstatus non-Aktif (misal Pindah/Lulus)
  const hiddenModalStatusMatchCount = useMemo(() => {
    const q = siswaSearchInput.trim().toLowerCase();
    if (!q || !modalFilterStatus || modalFilterStatus === 'Semua Status') return 0;
    return allStudents.filter(s => {
      const matchK = !modalFilterKelas || modalFilterKelas === 'Semua Kelas' || matchClass(s.class, modalFilterKelas);
      const sStatus = String(s.status || 'Aktif').trim();
      const excludedByStatus = sStatus.toLowerCase() !== modalFilterStatus.toLowerCase();
      if (!matchK || !excludedByStatus) return false;
      return (
        s.name.toLowerCase().includes(q) ||
        String(s.nopdkt || (s as any).NoPDKT || '').toLowerCase().includes(q) ||
        String(s.nis || s.nisn || '').toLowerCase().includes(q) ||
        String(s.id || '').toLowerCase().includes(q)
      );
    }).length;
  }, [allStudents, modalFilterKelas, modalFilterStatus, siswaSearchInput]);

  // Selected student object in modal
  const selectedStudentInModal = useMemo(() => {
    if (!formData.siswaId) return null;
    return allStudents.find(s => s.id === formData.siswaId) || null;
  }, [allStudents, formData.siswaId]);

  // Real-time current balance for selected student in modal
  const selectedStudentCurrentSaldo = useMemo(() => {
    if (!formData.siswaId) return 0;
    const st = allStudents.find(s => s.id === formData.siswaId);
    const keySet = new Set<string>();
    const pushKey = (v: any) => {
      if (!v) return;
      const raw = String(v).replace(/^'+/, '').trim().toUpperCase();
      if (!raw) return;
      keySet.add(raw);
      const noPrefix = raw.replace(/^SIS_?/i, '');
      if (noPrefix) {
        keySet.add(noPrefix);
        if (/^\d+$/.test(noPrefix)) {
          keySet.add(String(Number(noPrefix)));
          keySet.add(noPrefix.padStart(3, '0'));
        }
      }
    };
    pushKey(formData.siswaId);
    if (st) {
      pushKey(st.id);
      pushKey(st.nopdkt);
      pushKey((st as any).NoPDKT);
      pushKey((st as any).noPdkt);
      pushKey(st.nis);
      pushKey(st.nisn);
    }

    let bal = 0;
    tabunganList.forEach(t => {
      const status = String(t.status || '').toUpperCase();
      if (['BATAL', 'DIBATALKAN', 'CANCELLED', 'VOID', 'GAGAL'].includes(status)) return;
      const codeFromId = String(t.tabunganId || t.id || '').match(/^(?:TAB|TAR)_([A-Za-z0-9]+)_/i)?.[1] || '';
      const txKeys = [t.siswaId, t.nisn, (t as any).nopdkt, (t as any).NoPDKT, codeFromId]
        .filter(Boolean).map(v => String(v).replace(/^'+/, '').replace(/^SIS_?/i, '').trim().toUpperCase());
      const matches = txKeys.some(k => keySet.has(k) || (/^\d+$/.test(k) && keySet.has(k.padStart(3, '0'))));
      if (!matches) return;
      const isSetor = t.jenis === 'SETOR' || t.jenisTransaksi === 'SETOR';
      const nom = parseNumeric(t.nominal);
      if (isSetor) bal += nom;
      else bal -= nom;
    });
    return Math.max(0, bal);
  }, [tabunganList, formData.siswaId, allStudents]);

  // Auto-generate structured TabunganID: TAB_NOPDKT_001 (SETOR) atau TAR_NOPDKT_001 (TARIK)
  const previewTabId = useMemo(() => {
    const rawNopdkt = selectedStudentInModal?.nopdkt || 
      selectedStudentInModal?.noPdkt || 
      selectedStudentInModal?.NoPDKT || 
      selectedStudentInModal?.nis || 
      selectedStudentInModal?.NIS || 
      selectedStudentInModal?.idNumber || 
      (formData.siswaId && !String(formData.siswaId).startsWith('SIS_') ? formData.siswaId : '');
    return generateStructuredTabunganId(formData.jenis, formData.tanggal, rawNopdkt, tabunganList);
  }, [formData.jenis, formData.tanggal, formData.siswaId, selectedStudentInModal, tabunganList]);

  const handleOpenAdd = () => {
    setModalFilterKelas('');
    setModalFilterStatus('Aktif');
    // Mulai dengan form kosong agar pengguna bebas memilih siswa tanpa pre-fill otomatis
    setFormData({
      siswaId: '',
      namaSiswa: '',
      tanggal: getTodayJakartaYmd(),
      jenis: 'SETOR',
      nominal: 10000,
      petugasId: 'Bendahara',
      keterangan: 'Tabungan',
    });
    setSiswaSearchInput('');
    setIsAddModalOpen(true);
  };

  const handleSelectStudentInModal = (st: any) => {
    setFormData(prev => ({
      ...prev,
      siswaId: st.id,
      namaSiswa: st.name,
    }));
    setSiswaSearchInput(`${st.name} (${st.class || 'Kelas'})`);
    setIsDropdownOpen(false);
  };

  const handleSubmitTabungan = async (e: React.FormEvent) => {
    e.preventDefault();

    // Auto-resolve hanya dengan ID/NISN/NoPDKT atau nama yang benar-benar unik.
    // Jangan memilih siswa berdasarkan kecocokan sebagian nama karena bisa salah orang.
    let targetStudent = students.find(s =>
      s.id === formData.siswaId ||
      s.nisn === formData.siswaId ||
      s.nopdkt === formData.siswaId ||
      s.nis === formData.siswaId
    );

    if (!targetStudent && siswaSearchInput.trim()) {
      const q = siswaSearchInput.trim();
      const exactMatches = students.filter(s =>
        (s.nis && String(s.nis).trim() === q) ||
        (s.nisn && String(s.nisn).trim() === q) ||
        (s.nopdkt && String(s.nopdkt).trim() === q) ||
        (s.id && String(s.id).trim() === q)
      );
      if (exactMatches.length === 1) targetStudent = exactMatches[0];
      if (exactMatches.length > 1) {
        Swal.fire({
          icon: 'warning',
          title: 'Siswa Tidak Unik',
          text: 'Ditemukan lebih dari satu siswa dengan identitas tersebut. Pilih siswa langsung dari daftar.'
        });
        return;
      }
    }

    if (!formData.siswaId && !targetStudent) {
      Swal.fire({
        icon: 'warning',
        title: 'Pilih Siswa',
        text: 'Silakan ketik atau pilih siswa terlebih dahulu sebelum menyimpan transaksi.'
      });
      return;
    }

    const inputNominal = Number(formData.nominal) || 0;
    if (inputNominal <= 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Nominal Tidak Valid',
        text: 'Nominal transaksi tabungan harus lebih besar dari Rp 0.'
      });
      return;
    }

    const isSetor = formData.jenis === 'SETOR';
    const namaResmi = targetStudent?.name || formData.namaSiswa || siswaSearchInput.trim();
    const kelasResmi = targetStudent?.class || targetStudent?.kelasNama || targetStudent?.studentClass || '';
    const nisnResmi = targetStudent?.nisn || '';
    const resolvedSiswaId = String(
      targetStudent?.id || targetStudent?.nopdkt || targetStudent?.noPdkt ||
      targetStudent?.NoPDKT || targetStudent?.nisn || targetStudent?.nis || formData.siswaId || ''
    ).trim();

    // Identifikasi siswa menggunakan ID/NISN/NoPDKT, bukan nama.
    // Nama tidak dipakai sebagai kunci karena dua siswa dapat memiliki nama sama.
    const studentKeys = new Set<string>();
    const addStudentKey = (v: any) => {
      if (!v) return;
      const raw = String(v).replace(/^'+/, '').trim().toUpperCase();
      if (!raw) return;
      studentKeys.add(raw);
      const stripped = raw.replace(/^SIS_?/i, '');
      if (stripped) {
        studentKeys.add(stripped);
        if (/^\d+$/.test(stripped)) {
          studentKeys.add(String(Number(stripped)));
          studentKeys.add(stripped.padStart(3, '0'));
        }
      }
    };
    [
      targetStudent?.id, targetStudent?.nopdkt, targetStudent?.noPdkt,
      targetStudent?.NoPDKT, targetStudent?.nisn, targetStudent?.nis,
      resolvedSiswaId, formData.siswaId
    ].forEach(addStudentKey);

    const currentSaldo = tabunganList
      .filter(t => {
        const status = String(t.status || '').toUpperCase();
        if (['BATAL', 'DIBATALKAN', 'CANCELLED', 'VOID', 'GAGAL'].includes(status)) return false;
        const codeFromId = String(t.tabunganId || t.id || '').match(/^(?:TAB|TAR)_([A-Za-z0-9]+)_/i)?.[1] || '';
        const txKeys = [t.siswaId, t.nisn, (t as any).nopdkt, (t as any).NoPDKT, codeFromId]
          .filter(Boolean).map(v => String(v).replace(/^'+/, '').replace(/^SIS_?/i, '').trim().toUpperCase());
        return txKeys.some(key => studentKeys.has(key) || (/^\d+$/.test(key) && studentKeys.has(key.padStart(3, '0'))));
      })
      .reduce((acc, t) => {
        const jenis = String(t.jenis || t.jenisTransaksi || '').toUpperCase();
        const nominal = Number(t.nominal || 0);
        const debit = Number(t.debit || (jenis === 'SETOR' ? nominal : 0));
        const kredit = Number(t.kredit || (jenis === 'TARIK' ? nominal : 0));
        return acc + debit - kredit;
      }, 0);

    const safeSaldo = currentSaldo;
    if (safeSaldo < 0) {
      Swal.fire({
        icon: 'error',
        title: 'Saldo Tidak Konsisten',
        text: 'Saldo riwayat siswa bernilai negatif. Periksa mutasi TABUNGAN terlebih dahulu sebelum membuat transaksi baru.'
      });
      return;
    }

    // Cek batas penarikan
    if (!isSetor && inputNominal > safeSaldo) {
      Swal.fire({
        icon: 'error',
        title: 'Saldo Tidak Cukup',
        text: `Saldo siswa saat ini Rp ${safeSaldo.toLocaleString('id-ID')}, tidak mencukupi untuk penarikan sebesar Rp ${inputNominal.toLocaleString('id-ID')}.`
      });
      return;
    }

    const saldoSebelumnya = safeSaldo;
    const saldoSesudahnya = isSetor ? saldoSebelumnya + inputNominal : saldoSebelumnya - inputNominal;

    const nowStr = new Date().toISOString();
    const rawNopdkt = targetStudent?.nopdkt || 
      targetStudent?.noPdkt || 
      targetStudent?.NoPDKT || 
      targetStudent?.nis || 
      targetStudent?.NIS || 
      targetStudent?.idNumber || 
      (resolvedSiswaId && !String(resolvedSiswaId).startsWith('SIS_') ? resolvedSiswaId : '');
    const cleanNopdkt = rawNopdkt ? String(rawNopdkt).trim().replace(/[^a-zA-Z0-9-]/g, '') : '';

    const maxNo = tabunganList.reduce((max, t) => Math.max(max, Number((t as any).no ?? (t as any).No ?? 0)), 0);
    const newNo = maxNo + 1;

    const tabId = generateStructuredTabunganId(formData.jenis, formData.tanggal, cleanNopdkt, tabunganList);
    const newItem: KeuanganTabungan = {
      id: tabId,
      no: newNo,
      No: newNo,
      tabunganId: tabId,
      siswaId: resolvedSiswaId,
      nisn: nisnResmi,
      namaSiswa: namaResmi,
      kelasNama: kelasResmi,
      studentClass: kelasResmi,
      tanggal: formData.tanggal,
      tglTransaksi: formData.tanggal,
      jenisTransaksi: formData.jenis,
      jenis: formData.jenis,
      debit: isSetor ? inputNominal : 0,
      kredit: isSetor ? 0 : inputNominal,
      nominal: inputNominal,
      saldoSebelumnya: saldoSebelumnya,
      saldoSesudahnya: saldoSesudahnya,
      saldoAkhir: saldoSesudahnya,
      saldo: saldoSesudahnya,
      petugasId: formData.petugasId || 'Bendahara',
      keterangan: formData.keterangan || (isSetor ? 'Setoran tabungan siswa' : 'Penarikan tabungan siswa'),
      catatan: formData.keterangan || (isSetor ? 'Setoran tabungan siswa' : 'Penarikan tabungan siswa'),
      status: 'SUKSES',
      createdBy: formData.petugasId || 'Bendahara',
      createdAt: nowStr,
      updatedAt: nowStr,
    };

    const updatedList = [...tabunganList, newItem];
    saveTabunganToDb(updatedList, false);
    setIsAddModalOpen(false);

    // SINKRONISASI OTOMATIS KE GOOGLE SPREADSHEET (Sheet TABUNGAN)
    const scriptUrl = getActiveGasUrl();
    const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
    const formattedRow = formatTabunganForSheet(newItem, updatedList.length);

    Swal.fire({
      title: 'Menyimpan ke Google Spreadsheet...',
      html: `Mencatat mutasi <b>${formData.jenis}</b> sebesar <b>Rp ${inputNominal.toLocaleString('id-ID')}</b> untuk <b>${namaResmi}</b>.<br><span class="text-xs text-slate-500">Mengirim data secara otomatis ke sheet TABUNGAN...</span>`,
      allowOutsideClick: false,
      didOpen: () => {
        Swal.showLoading();
      }
    });

    let syncSuccess = false;
    let syncErrMsg = '';
    let savedResData: any = null;

    try {
      // Sinkronisasi via Backend Proxy /api/keuangan/transaksi (append record dengan saldoSebelumnya & SaldoAkhir akurat)
      const res = await fetch('/api/keuangan/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'TABUNGAN',
          record: formattedRow,
          spreadsheetId: spreadsheetId || '1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro',
          scriptUrl: scriptUrl || undefined
        })
      });
      const parsed = await parseJsonResponseSafe(res);
      if (shouldFallbackToClientGateway(parsed) && isValidGasUrl(scriptUrl)) {
        const gasRes = await fetchFromGAS(scriptUrl, {
          action: 'APPEND_ROW',
          table: 'TABUNGAN',
          sheetName: 'TABUNGAN',
          recordData: formattedRow,
          spreadsheetId: spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId,
        });
        if (gasRes && gasRes.success !== false && gasRes.status !== 'error' && !gasRes.isHtml && !gasRes.isOffline) {
          syncSuccess = true;
          savedResData = gasRes;
        } else {
          syncErrMsg = gasRes?.message || gasRes?.error || 'Gagal menyimpan transaksi TABUNGAN ke Google Apps Script.';
        }
      } else {
        const data = parsed.json;
        savedResData = data;
        if (res.ok && parsed.isJson && data?.success) {
          syncSuccess = true;
        } else {
          syncErrMsg = data?.error || data?.message || 'Gagal menyimpan transaksi ke Google Spreadsheet';
        }
      }
    } catch (err: any) {
      console.warn('Sync TABUNGAN via backend error:', err);
      syncErrMsg = err?.message || String(err);
    }

    window.dispatchEvent(new CustomEvent('erp-keuangan-updated', { detail: { action: 'TABUNGAN', tabId } }));

    if (syncSuccess) {
      const finalRowNumber = savedResData?.sheetRow || (updatedList.length + 1);
      const sheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId || '1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro'}/edit#gid=1825040063`;
      Swal.fire({
        icon: 'success',
        title: 'Berhasil Masuk ke Sheet TABUNGAN!',
        html: `Transaksi tabungan <b>${formData.jenis}</b> Rp ${inputNominal.toLocaleString('id-ID')} atas nama <b>${namaResmi}</b> berhasil dicatat dan <b>otomatis masuk ke Google Spreadsheet di Baris Paling Bawah (Baris ${finalRowNumber})</b>.<br><div class="mt-3 p-3 bg-emerald-50 rounded-xl text-left text-xs space-y-1.5 border border-emerald-200"><div class="flex justify-between"><span>No. Transaksi:</span> <span class="font-mono font-bold text-slate-800">${tabId}</span></div><div class="flex justify-between"><span>Posisi di Spreadsheet:</span> <span class="font-bold text-emerald-800">Sheet TABUNGAN (Baris ${finalRowNumber} - Baris Paling Bawah)</span></div><div class="flex justify-between"><span>Saldo Sebelumnya:</span> <span class="font-semibold text-slate-700">Rp ${saldoSebelumnya.toLocaleString('id-ID')}</span></div><div class="flex justify-between font-bold text-emerald-700"><span>Saldo Baru:</span> <span>Rp ${saldoSesudahnya.toLocaleString('id-ID')}</span></div></div><div class="mt-3 text-center"><a href="${sheetUrl}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all shadow-sm">Buka Sheet TABUNGAN di Google Sheets ↗</a></div>`,
        confirmButtonColor: '#10b981',
        confirmButtonText: 'Selesai'
      });
    } else {
      Swal.fire({
        icon: 'warning',
        title: 'Tersimpan Lokal (Kendala Spreadsheet)',
        html: `Transaksi tabungan <b>${formData.jenis}</b> Rp ${inputNominal.toLocaleString('id-ID')} tersimpan di sistem ERP, namun terjadi kendala saat mengirim ke Google Spreadsheet:<br><span class="text-xs text-rose-600 font-medium block mt-1">${syncErrMsg}</span>`,
        confirmButtonColor: '#0ea5e9',
        confirmButtonText: 'Tutup'
      });
    }
  };

  const handleSaveEditTabungan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTabungan) return;
    const nominal = Number(editingTabungan.nominal || 0);
    const isSetor = (editingTabungan.jenis || editingTabungan.jenisTransaksi) === 'SETOR';
    const updatedItem: KeuanganTabungan = {
      ...editingTabungan,
      nominal: nominal,
      debit: isSetor ? nominal : 0,
      kredit: isSetor ? 0 : nominal,
      updatedAt: new Date().toISOString()
    };
    const updatedRaw = tabunganList.map(t => t.id === editingTabungan.id ? updatedItem : t);
    const { rows: updatedList } = recalculateTabunganBalances(updatedRaw, students);
    saveTabunganToDb(updatedList, false);
    setEditingTabungan(null);

    const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
    const scriptUrl = getActiveGasUrl();
    const sheetRows = updatedList.map((t, idx) => formatTabunganForSheet(t, idx));
    const recalculatedEdited = updatedList.find(t => t.id === updatedItem.id) || updatedItem;
    try {
      const response = await fetch('/api/keuangan/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'TABUNGAN',
          record: formatTabunganForSheet(recalculatedEdited, 0),
          fullList: sheetRows,
          spreadsheetId
        })
      });
      const parsed = await parseJsonResponseSafe(response);
      if (shouldFallbackToClientGateway(parsed) && isValidGasUrl(scriptUrl)) {
        const gasRes = await fetchFromGAS(scriptUrl, {
          action: 'syncData',
          table: 'TABUNGAN',
          sheetName: 'TABUNGAN',
          data: sheetRows,
          spreadsheetId,
        });
        if (!gasRes || gasRes.success === false || gasRes.status === 'error' || gasRes.isHtml || gasRes.isOffline) {
          throw new Error(gasRes?.message || gasRes?.error || 'Sinkronisasi TABUNGAN ke Google Apps Script gagal.');
        }
      } else {
        const result = parsed.json;
        if (!response.ok || !parsed.isJson || !result?.success) {
          throw new Error(result?.error || result?.message || 'Sinkronisasi TABUNGAN gagal.');
        }
      }
      Swal.fire({ icon: 'success', title: 'Perubahan Disimpan!', text: 'Data TABUNGAN berhasil diperbarui di Google Spreadsheet.', timer: 1800, showConfirmButton: false });
    } catch (err: any) {
      Swal.fire({ icon: 'error', title: 'Sinkronisasi Gagal', text: err?.message || 'Perubahan belum berhasil dikirim ke Google Spreadsheet.' });
    }
  };

  const handleDeleteTabungan = (id: string, itemData?: KeuanganTabungan) => {
    const targetId = itemData?.tabunganId || itemData?.id || id;
    const label = itemData?.namaSiswa ? `transaksi siswa "${itemData.namaSiswa}"` : `ID "${targetId}"`;

    Swal.fire({
      title: 'Hapus Transaksi Tabungan?',
      html: `Apakah Anda yakin ingin menghapus data ${label}?<br><span class="text-xs text-rose-600 font-semibold">Tindakan ini akan menghapus mutasi tabungan dari sistem dan memperbarui Google Spreadsheet.</span>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    }).then(async (result) => {
      if (result.isConfirmed) {
        const filtered = tabunganList.filter(t => t.id !== targetId && t.tabunganId !== targetId);
        const { rows: updated } = recalculateTabunganBalances(filtered, students);
        const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
        const scriptUrl = getActiveGasUrl();
        const sheetRows = updated.map((t, idx) => formatTabunganForSheet(t, idx));
        try {
          const response = await fetch('/api/keuangan/transaksi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'TABUNGAN',
              fullList: sheetRows,
              replaceFullList: true,
              spreadsheetId
            })
          });
          const parsed = await parseJsonResponseSafe(response);
          if (shouldFallbackToClientGateway(parsed) && isValidGasUrl(scriptUrl)) {
            const gasRes = await fetchFromGAS(scriptUrl, {
              action: 'syncData',
              table: 'TABUNGAN',
              sheetName: 'TABUNGAN',
              data: sheetRows,
              forceTruncate: true,
              spreadsheetId,
            });
            if (!gasRes || gasRes.success === false || gasRes.status === 'error' || gasRes.isHtml || gasRes.isOffline) {
              throw new Error(gasRes?.message || gasRes?.error || 'Penghapusan gagal disinkronkan ke Google Apps Script.');
            }
          } else {
            const resJson = parsed.json;
            if (!response.ok || !parsed.isJson || !resJson?.success) {
              throw new Error(resJson?.error || resJson?.message || 'Penghapusan gagal disinkronkan.');
            }
          }
          saveTabunganToDb(updated, false);
          Swal.fire({ icon: 'success', title: 'Terhapus!', text: 'Mutasi TABUNGAN berhasil dihapus dari Google Spreadsheet.', timer: 1800, showConfirmButton: false });
        } catch (err: any) {
          Swal.fire({ icon: 'error', title: 'Penghapusan Gagal', text: err?.message || 'Data belum berhasil diperbarui di Google Spreadsheet.' });
        }
      }
    });
  };

  const handleResetTabungan = () => {
    Swal.fire({
      title: 'Kosongkan Riwayat Tabungan?',
      html: 'Apakah Anda ingin mengosongkan riwayat tabungan di aplikasi ini?<br><span class="text-xs text-slate-500">Saldo akan menjadi Rp 0. Anda dapat menarik ulang data terbaru kapan saja langsung dari Google Spreadsheet dengan tombol <b>Tarik dari Sheets</b>.</span>',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Kosongkan',
      cancelButtonText: 'Batal'
    }).then((result) => {
      if (result.isConfirmed) {
        saveTabunganToDb([], false);
        Swal.fire({
          icon: 'success',
          title: 'Data Tabungan Dikosongkan',
          text: 'Saldo simpanan sekarang Rp 0.',
          timer: 1500,
          showConfirmButton: false
        });
      }
    });
  };

  const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

  const handleExportExcel = () => {
    if (filteredAndCalculatedItems.length === 0) {
      alert("Tidak ada transaksi tabungan untuk diekspor.");
      return;
    }
    const rows = filteredAndCalculatedItems.map((t, idx) => ({
      No: idx + 1,
      TabunganID: t.tabunganId || t.id,
      SiswaID: t.siswaId,
      NamaSiswa: t.namaSiswa,
      Kelas: t.studentClass || '-',
      Tanggal: t.tanggal,
      JenisTransaksi: t.jenisTransaksi || t.jenis,
      Debit: t.debit ?? (t.jenis === 'SETOR' ? t.nominal : 0),
      Kredit: t.kredit ?? (t.jenis === 'TARIK' ? t.nominal : 0),
      Saldo: t.saldo || 0,
      PetugasID: t.petugasId || t.createdBy || 'Bendahara',
      Keterangan: t.keterangan || t.catatan || '-',
      Status: t.status || 'SUKSES',
      CreatedAt: t.createdAt || '-',
      UpdatedAt: t.updatedAt || '-'
    }));
    exportToExcel(rows, `Buku_Sheet_TABUNGAN_${getTodayJakartaYmd()}.xlsx`);
  };

  return (
    <div className="space-y-5 animate-in fade-in">
      {/* Top Header & Actions Bar */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
              <Wallet size={20} className="text-amber-600" />
              Tabungan Siswa
            </h2>
            <span className="text-[11px] bg-amber-50 text-amber-900 font-bold px-2.5 py-1 rounded-full border border-amber-200 flex items-center gap-1.5 font-mono">
              <Wallet size={12} />
              <span>{tabunganList.length.toLocaleString('id-ID')} Data • Saldo: {fmtRp(totalSaldoSemua)}</span>
            </span>
            {isSyncingLatest && tabunganList.length === 0 && (
              <span className="text-[11px] bg-blue-50 text-blue-700 font-bold px-2.5 py-1 rounded-full border border-blue-200 flex items-center gap-1.5 animate-pulse">
                <RefreshCw size={11} className="animate-spin" />
                <span>Memuat data awal...</span>
              </span>
            )}
            {lastSyncTime && !isSyncingLatest && (
              <span className="text-[11px] bg-emerald-50 text-emerald-700 font-bold px-2.5 py-1 rounded-full border border-emerald-200 flex items-center gap-1">
                <CheckCircle2 size={11} />
                <span>Terbaru: {lastSyncTime.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              </span>
            )}
          </div>
          
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleRecalculateSaldoSheet}
            disabled={isRecalculatingSaldo || isPullingGas}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border ${
              isRecalculatingSaldo
                ? 'bg-emerald-50 text-emerald-500 border-emerald-200 cursor-wait'
                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200 shadow-xs active:scale-95'
            }`}
            title="Hitung & isi otomatis kolom saldoSebelumnya & SaldoAkhir pada seluruh baris Sheet TABUNGAN"
          >
            <CheckCircle2 size={13} className={isRecalculatingSaldo ? 'animate-spin' : ''} />
            <span>{isRecalculatingSaldo ? 'Menghitung Saldo...' : 'Isi Saldo Sheet'}</span>
          </button>

          <button
            type="button"
            onClick={handlePullFromGas}
            disabled={isPullingGas || isSyncingLatest}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border ${
              isSyncingLatest || isPullingGas
                ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-wait'
                : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200 shadow-xs active:scale-95'
            }`}
            title="Perbarui mutasi tabungan siswa terkini"
          >
            <RefreshCw size={13} className={isSyncingLatest || isPullingGas ? 'animate-spin text-amber-600' : 'text-slate-500'} />
            <span>{isSyncingLatest || isPullingGas ? 'Memperbarui...' : 'Perbarui Mutasi'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsBatchModalOpen(true)}
            className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-xl text-xs font-black shadow-xs transition flex items-center gap-1.5 active:scale-95 cursor-pointer"
            title="Input tabungan banyak siswa sekaligus per tanggal dan per kelas"
          >
            <Users size={14} />
            <span>Input Massal Per Kelas</span>
          </button>

          <button
            onClick={handleOpenAdd}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black shadow-sm transition flex items-center gap-1.5 active:scale-95 cursor-pointer"
          >
            <Plus size={14} />
            <span>+ Transaksi Tabungan</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Mutasi */}
        <div className="bg-white p-4.5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              {hasActiveFilter ? 'Mutasi Terfilter' : 'Total Transaksi'}
            </span>
            <div className="text-2xl font-black text-slate-900 font-mono">
              {(hasActiveFilter ? filteredAndCalculatedItems.length : tabunganList.length).toLocaleString('id-ID')}
            </div>
            <p className="text-[11px] text-slate-500">
              {hasActiveFilter ? `dari ${tabunganList.length} total mutasi` : 'Mutasi Setor & Tarik'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0">
            <Wallet size={20} />
          </div>
        </div>

        {/* Card 2: Total Setoran (Debit) */}
        <div className="bg-white p-4.5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block">
              Total Setoran (Debit)
            </span>
            <div className="text-2xl font-black text-emerald-700 font-mono">
              {fmtRp(selectedSiswaId ? selectedStudentSetor : totalSetorSemua)}
            </div>
            <p className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
              <ArrowDownRight size={13} />
              Penerimaan Simpanan
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
            <ArrowDownRight size={20} />
          </div>
        </div>

        {/* Card 3: Total Penarikan (Kredit) */}
        <div className="bg-white p-4.5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider block">
              Total Tarik (Kredit)
            </span>
            <div className="text-2xl font-black text-rose-700 font-mono">
              {fmtRp(selectedSiswaId ? selectedStudentTarik : totalTarikSemua)}
            </div>
            <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1">
              <ArrowUpRight size={13} />
              Penarikan & Autodebet
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold shrink-0">
            <ArrowUpRight size={20} />
          </div>
        </div>

        {/* Card 4: Saldo Simpanan Siswa (Clickable -> Modal Pemilik Saldo) */}
        <button
          type="button"
          onClick={() => {
            setSaldoHoldersKelasFilter(filterKelas || '');
            setSaldoHoldersSearch('');
            setSaldoHoldersOnlyPositive(true);
            setIsSaldoHoldersModalOpen(true);
          }}
          className="bg-white p-4.5 rounded-3xl border border-amber-200/80 hover:border-amber-400 hover:bg-amber-50/30 shadow-xs hover:shadow-md transition flex items-center justify-between text-left w-full cursor-pointer group active:scale-[0.99]"
          title="Klik untuk melihat daftar siapa saja siswa yang masih memiliki saldo tabungan"
        >
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                {selectedSiswaId ? 'Saldo Siswa (Setor - Tarik)' : (hasActiveFilter ? 'Saldo Terfilter (Setor - Tarik)' : 'Saldo Bersih')}
              </span>
              {hasActiveFilter && (
                <span className="px-1.5 py-0.2 rounded-md text-[9px] font-extrabold bg-amber-100 text-amber-800">
                  Filter
                </span>
              )}
              <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black bg-amber-100 text-amber-900 group-hover:bg-amber-600 group-hover:text-white transition">
                Lihat Pemilik →
              </span>
            </div>
            <div className="text-2xl font-black text-amber-700 font-mono">
              {fmtRp(selectedSiswaId ? selectedStudentBalance : (hasActiveFilter ? filteredTotalSaldo : totalSaldoSemua))}
            </div>
            <p className="text-[11px] text-amber-700 font-semibold truncate max-w-[210px]">
              {selectedSiswaId
                ? (selectedStudentObj?.name || 'Siswa Terpilih')
                : `${positiveSaldoHoldersCount} siswa masih ada saldo`}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-amber-50 group-hover:bg-amber-100 text-amber-600 flex items-center justify-center font-bold shrink-0 transition">
            <TrendingUp size={20} />
          </div>
        </button>
      </div>

      {/* Sync / Action Feedback Banner */}
      {syncFeedback && (
        <div
          className={`p-4 rounded-2xl flex items-center justify-between gap-3 text-xs font-bold border transition ${
            syncFeedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {syncFeedback.type === 'success' ? (
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle size={16} className="text-rose-600 shrink-0" />
            )}
            <span>{syncFeedback.message}</span>
          </div>
          <button
            onClick={() => setSyncFeedback(null)}
            className="text-slate-400 hover:text-slate-700"
          >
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
              placeholder="Cari siswa, NIS, ID, catatan..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                <X size={13} />
              </button>
            )}
          </div>

          <select
            value={filterKelas}
            onChange={(e) => {
              setFilterKelas(e.target.value);
              setSelectedSiswaId('');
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
            <option value="1">Sem 1 (Ganjil: Jul-Des)</option>
            <option value="2">Sem 2 (Genap: Jan-Jun)</option>
          </select>

          {/* Filter Jenis Mutasi */}
          <select
            value={filterJenis}
            onChange={(e) => {
              setFilterJenis(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="">Semua Mutasi</option>
            <option value="SETOR">SETOR (Debit)</option>
            <option value="TARIK">TARIK (Kredit)</option>
          </select>

          {/* Filter KJP / Non-KJP */}
          <select
            value={filterBantuan}
            onChange={(e) => {
              setFilterBantuan(e.target.value as any);
              setCurrentPage(1);
            }}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="SEMUA">Semua (KJP &amp; Non-KJP)</option>
            <option value="KJP">Khusus KJP+</option>
            <option value="NON_KJP">Non-KJP</option>
            <option value="PIP">Khusus PIP</option>
            <option value="NON_BANTUAN">Reguler (Non-KJP &amp; PIP)</option>
          </select>

          {/* Filter Siswa */}
          <select
            value={selectedSiswaId}
            onChange={(e) => {
              setSelectedSiswaId(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none max-w-[200px]"
          >
            <option value="">Semua Siswa ({distinctSiswaList.length})</option>
            {distinctSiswaList.map(s => (
              <option key={s.id} value={s.id}>{s.name} ({formatClassLabel(s.class)})</option>
            ))}
          </select>

          {hasActiveFilter && (
            <button
              onClick={() => {
                setSearchTerm('');
                setFilterKelas('');
                setFilterTahunAjaran('SEMUA');
                setFilterSemester('SEMUA');
                setFilterJenis('');
                setFilterBantuan('SEMUA');
                setSelectedSiswaId('');
                setCurrentPage(1);
              }}
              className="px-2.5 py-1.5 text-xs text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl font-bold transition flex items-center gap-1"
              title="Reset Semua Filter"
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 self-center shrink-0">
          <span className="text-[11px] font-bold text-slate-500">
            {filteredAndCalculatedItems.length} Baris Mutasi
          </span>
        </div>
      </div>

      {/* Table Sesuai Skema Sheet TABUNGAN */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[1150px]">
            <thead className="bg-slate-50/90 text-slate-600 uppercase font-black text-[10px] border-b border-slate-200 tracking-wider">
              <tr>
                <th className="p-3.5 pl-4 w-36 whitespace-nowrap">ID & Tanggal</th>
                <th className="p-3.5 min-w-[180px]">Nama Siswa (SiswaID)</th>
                <th className="p-3.5 w-24 whitespace-nowrap">Kelas</th>
                <th className="p-3.5 w-28 text-center whitespace-nowrap">Tahun Ajaran / Sem</th>
                <th className="p-3.5 w-28 text-center whitespace-nowrap">Jenis Transaksi</th>
                <th className="p-3.5 w-32 text-right text-emerald-700 whitespace-nowrap">Debit / Setor (Rp)</th>
                <th className="p-3.5 w-32 text-right text-rose-700 whitespace-nowrap">Kredit / Tarik (Rp)</th>
                <th className="p-3.5 w-32 text-right whitespace-nowrap">Saldo Berjalan</th>
                <th className="p-3.5 min-w-[140px]">Petugas / Keterangan</th>
                <th className="p-3.5 w-24 text-center whitespace-nowrap">Status</th>
                <th className="p-3.5 pr-4 w-32 text-center whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredAndCalculatedItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-12 text-center text-slate-400 space-y-3">
                    <Wallet size={36} className="mx-auto text-slate-300" />
                    <p className="font-bold text-slate-700 text-sm">Belum Ada Transaksi Tabungan</p>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      Gunakan tombol "+ Transaksi Tabungan" untuk mencatat setoran/penarikan baru, atau gunakan tombol impor file.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setIsBatchModalOpen(true)}
                        className="px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-xl text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Users size={14} />
                        <span>Input Massal Per Kelas</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsAddModalOpen(true)}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus size={14} />
                        <span>+ Transaksi Tabungan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsImportModalOpen(true)}
                        className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <FileSpreadsheet size={14} />
                        <span>Impor File Tabungan</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedItems.map((t, idx) => {
                  const isSetor = t.jenisTransaksi === 'SETOR' || t.jenis === 'SETOR';
                  const tabId = t.tabunganId || t.id;

                  return (
                    <tr key={`${t.id || tabId || 'tab'}_${idx}`} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 pl-4 font-mono">
                        <div className="font-bold text-slate-900">{t.tanggal}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{tabId}</div>
                      </td>
                      <td className="p-3.5">
                        {(() => {
                          const matchedSt = students.find(s => {
                            const sNp = String(s.nopdkt || (s as any).NoPDKT || (s as any).noPdkt || '').replace(/^'+/, '').trim();
                            const tId = String(t.siswaId || (t as any).nopdkt || (t as any).NoPDKT || '').replace(/^'+/, '').replace(/^SIS_?/i, '').trim();
                            if (!tId) return false;
                            return (
                              s.id === t.siswaId ||
                              sNp === tId ||
                              ( /^\d+$/.test(sNp) && /^\d+$/.test(tId) && sNp.padStart(3, '0') === tId.padStart(3, '0') ) ||
                              s.nis === t.siswaId ||
                              s.nisn === t.siswaId
                            );
                          });
                          const rawPhoto = matchedSt?.fotoUrl || (matchedSt as any)?.foto || (matchedSt as any)?.photo || (matchedSt as any)?.avatar;
                          const directPhoto = rawPhoto ? getGoogleDriveDirectImageUrl(rawPhoto) : '';
                          const isKjp = matchedSt?.penerimaKjp === true || matchedSt?.penerimaKjp === 'Ya' || matchedSt?.penerimaKjp === 'ya' || (matchedSt as any)?.isKjp;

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
                                </div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {t.siswaId ? <strong className="text-slate-600 font-bold">{t.siswaId}</strong> : '-'}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-3.5 font-semibold text-slate-800">
                        {t.studentClass || '-'}
                      </td>
                      <td className="p-3.5 text-center font-mono text-[11px]">
                        {(() => {
                          const info = getAcademicPeriodInfo(t.tanggal);
                          return (
                            <div>
                              <span className="font-black text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md text-[10px] inline-block">
                                TA {info.academicYear}
                              </span>
                              <div className={`text-[10px] font-bold mt-0.5 ${info.semester === 'Ganjil' ? 'text-indigo-600' : 'text-teal-600'}`}>
                                Sem {info.semesterNum} ({info.semester})
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-3.5 text-center">
                        <span className={`px-2.5 py-0.5 rounded-full font-black text-[10px] inline-flex items-center gap-1 ${
                          isSetor ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {isSetor ? <ArrowDownRight size={12} /> : <ArrowUpRight size={12} />}
                          {isSetor ? 'SETOR (Debit)' : 'TARIK (Kredit)'}
                        </span>
                      </td>
                      <td className="p-3.5 text-right font-mono font-bold text-emerald-700">
                        {isSetor ? fmtRp(t.nominal) : '-'}
                      </td>
                      <td className="p-3.5 text-right font-mono font-bold text-rose-700">
                        {!isSetor ? fmtRp(t.nominal) : '-'}
                      </td>
                      <td className="p-3.5 text-right font-mono">
                        <div className="font-black text-slate-900 text-sm">{fmtRp(t.saldo || 0)}</div>
                        <div className="text-[10px] text-slate-400 font-semibold">
                          Awal: {fmtRp((t as any).saldoSebelumnya || 0)}
                        </div>
                      </td>
                      <td className="p-3.5 text-slate-700 text-xs">
                        <div className="font-semibold">{t.petugasId || t.createdBy || 'Bendahara'}</div>
                        <div className="text-[11px] text-slate-400 line-clamp-1">{t.keterangan || t.catatan || '-'}</div>
                      </td>
                      <td className="p-3.5 text-center">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                          {t.status || 'SUKSES'}
                        </span>
                      </td>
                      <td className="p-3.5 pr-4 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => setEditingTabungan({ ...t })}
                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition"
                            title="Edit Transaksi Tabungan"
                          >
                            <Edit size={13} />
                          </button>
                          <button
                            onClick={() => handleDeleteTabungan(t.id || t.tabunganId, t)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                            title="Hapus Transaksi Tabungan"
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
        {filteredAndCalculatedItems.length > 0 && (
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
                <option value={100000}>Tampilkan Semua ({filteredAndCalculatedItems.length} data)</option>
              </select>
              <span className="text-slate-400">|</span>
              <span>
                Menampilkan <b>{Math.min((currentPage - 1) * pageSize + 1, filteredAndCalculatedItems.length)}</b> - <b>{Math.min(currentPage * pageSize, filteredAndCalculatedItems.length)}</b> dari <b>{filteredAndCalculatedItems.length}</b> total transaksi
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

      {/* Modal Tambah Transaksi Tabungan Sesuai Skema Sheet TABUNGAN */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-5 my-8 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                  <Wallet size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Transaksi Tabungan Siswa</h3>
                  <p className="text-[11px] text-slate-400 font-medium">Rekam mutasi simpanan setor debit atau tarik kredit</p>
                </div>
              </div>
              <button onClick={() => setIsAddModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmitTabungan} className="space-y-3.5">
              {/* Filter Kelas & Status Siswa */}
              <div className="grid grid-cols-2 gap-2.5 p-3 bg-slate-50 border border-slate-200/90 rounded-2xl">
                <div>
                  <label className="block text-[11px] font-black text-slate-700 mb-1 flex items-center gap-1">
                    <School size={13} className="text-emerald-600" />
                    Filter Kelas
                  </label>
                  <select
                    value={modalFilterKelas}
                    onChange={(e) => {
                      setModalFilterKelas(e.target.value);
                      setIsDropdownOpen(true);
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500/20"
                  >
                    <option value="">Semua Kelas ({allStudents.length})</option>
                    {availableClasses.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-black text-slate-700 mb-1 flex items-center gap-1">
                    <Users size={13} className="text-emerald-600" />
                    Filter Status
                  </label>
                  <select
                    value={modalFilterStatus}
                    onChange={(e) => {
                      setModalFilterStatus(e.target.value);
                      setIsDropdownOpen(true);
                    }}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500/20"
                  >
                    <option value="Semua Status">Semua Status</option>
                    <option value="Aktif">Aktif</option>
                    <option value="Lulus">Lulus</option>
                    <option value="Pindah">Pindah</option>
                    <option value="Tidak Aktif">Tidak Aktif</option>
                  </select>
                </div>
              </div>

              {/* Autocomplete Search Siswa */}
              <div className="relative">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">Cari & Pilih Siswa ({modalFilteredStudents.length} siswa)</label>
                  <span className="text-[10px] text-slate-400 font-medium">Ketik nama / NIS</span>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    placeholder="Ketik nama siswa..."
                    value={siswaSearchInput}
                    onFocus={() => setIsDropdownOpen(true)}
                    onChange={(e) => {
                      setSiswaSearchInput(e.target.value);
                      setIsDropdownOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500/20"
                  />
                  {formData.siswaId && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600 font-mono text-[10px] bg-emerald-50 px-2 py-0.5 rounded-md font-bold">
                      {formData.siswaId}
                    </span>
                  )}
                </div>

                {isDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl z-20 max-h-56 overflow-y-auto divide-y divide-slate-100">
                    {hiddenModalStatusMatchCount > 0 && (
                      <div className="p-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-amber-900 font-semibold">
                          Ada <b>{hiddenModalStatusMatchCount}</b> siswa cocok berstatus selain "{modalFilterStatus}" (mis. Pindah/Lulus).
                        </span>
                        <button
                          type="button"
                          onClick={() => setModalFilterStatus('Semua Status')}
                          className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold shrink-0 cursor-pointer"
                        >
                          Semua Status
                        </button>
                      </div>
                    )}
                    {autocompleteStudents.length === 0 ? (
                      <div className="p-3 text-center text-xs text-slate-400 font-medium">
                        Tidak ada siswa dengan filter Kelas/Status ini
                      </div>
                    ) : (
                      autocompleteStudents.map(s => {
                        const sStatus = String(s.status || 'Aktif').trim();
                        const isAktif = sStatus.toLowerCase() === 'aktif';
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleSelectStudentInModal(s)}
                            className="w-full text-left p-2.5 text-xs hover:bg-emerald-50 hover:text-emerald-800 transition flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-bold text-slate-800 truncate">{s.name}</span>
                              {!isAktif && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">
                                  {sStatus}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-mono text-slate-400 bg-slate-100 px-2 py-0.5 rounded shrink-0">
                              {s.class || 'Semua'} | {s.nopdkt || (s as any).NoPDKT || s.nis || s.nisn || s.id}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Ringkasan Siswa & Saldo Terkini */}
              {selectedStudentInModal ? (
                <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl flex items-center justify-between text-xs">
                  <div>
                    <div className="font-black text-slate-900 flex items-center gap-1.5 flex-wrap">
                      <span>{selectedStudentInModal.name}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-200/80 text-emerald-800 font-bold">
                        {selectedStudentInModal.class || 'Kelas'}
                      </span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${String(selectedStudentInModal.status).toLowerCase() === 'aktif' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                        {selectedStudentInModal.status || 'Aktif'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      NIS: {selectedStudentInModal.nis || selectedStudentInModal.nisn || selectedStudentInModal.id}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-[10px] font-bold text-slate-500 block">Saldo Tabungan Saat Ini</span>
                    <span className="text-sm font-black text-emerald-700 font-mono">
                      Rp {selectedStudentCurrentSaldo.toLocaleString('id-ID')}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex items-center gap-2.5 text-xs text-slate-500">
                  <Search size={15} className="text-slate-400 shrink-0" />
                  <span>Silakan ketik atau pilih siswa dari daftar pencarian di atas untuk memulai transaksi.</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={formData.tanggal}
                    onChange={(e) => setFormData(prev => ({ ...prev, tanggal: e.target.value }))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Jenis Transaksi</label>
                  <select
                    value={formData.jenis}
                    onChange={(e) => {
                      const nextJenis = e.target.value as 'SETOR' | 'TARIK';
                      setFormData(prev => {
                        const isDefaultKet = !prev.keterangan || prev.keterangan === 'Tabungan' || prev.keterangan === 'Penarikan tabungan / keperluan siswa';
                        return {
                          ...prev,
                          jenis: nextJenis,
                          keterangan: isDefaultKet
                            ? (nextJenis === 'TARIK' ? 'Penarikan tabungan / keperluan siswa' : 'Tabungan')
                            : prev.keterangan
                        };
                      });
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="SETOR">SETOR (Debit / Tambah)</option>
                    <option value="TARIK">TARIK (Kredit / Ambil / Keperluan)</option>
                  </select>
                </div>
              </div>

              {/* TabunganID Otomatis Preview */}
              <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 text-slate-600 font-bold">
                  <Sparkles size={13} className="text-amber-500" />
                  <span>TabunganID Otomatis:</span>
                </div>
                <div className="font-mono font-black text-xs text-indigo-700 bg-white px-2.5 py-0.5 rounded-lg border border-indigo-100 shadow-2xs">
                  {previewTabId}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nominal Transaksi (Rp)</label>
                <input
                  type="number"
                  required
                  min={1000}
                  step="any"
                  value={formData.nominal}
                  onChange={(e) => setFormData(prev => ({ ...prev, nominal: Number(e.target.value) || 0 }))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-emerald-700 font-mono"
                />

                {/* Simulasi Saldo Setelah Transaksi */}
                {selectedStudentInModal && (
                  <div className="mt-2 text-xs">
                    {formData.jenis === 'TARIK' ? (
                      <div>
                        {Number(formData.nominal) > selectedStudentCurrentSaldo ? (
                          <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold flex items-center gap-1.5 text-[11px]">
                            <span>⚠️ Saldo tidak cukup! Maksimal penarikan: Rp {selectedStudentCurrentSaldo.toLocaleString('id-ID')}</span>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between text-[11px] text-slate-600 bg-slate-100/70 p-2 rounded-xl">
                            <span>Sisa Saldo Setelah Tarik:</span>
                            <span className="font-mono font-black text-slate-800">
                              Rp {Math.max(0, selectedStudentCurrentSaldo - Number(formData.nominal)).toLocaleString('id-ID')}
                            </span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-[11px] text-emerald-800 bg-emerald-50/70 p-2 rounded-xl border border-emerald-100">
                        <span>Saldo Baru Setelah Setoran:</span>
                        <span className="font-mono font-black text-emerald-700">
                          Rp {(selectedStudentCurrentSaldo + Number(formData.nominal)).toLocaleString('id-ID')}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Petugas (PetugasID)</label>
                <input
                  type="text"
                  required
                  value={formData.petugasId}
                  onChange={(e) => setFormData(prev => ({ ...prev, petugasId: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Keterangan / Catatan Transaksi</label>
                <input
                  type="text"
                  placeholder={formData.jenis === 'TARIK' ? 'misal: Penarikan tunai, bayar berkas KJP, keperluan siswa...' : 'misal: Setoran tabungan, dana PIP...'}
                  value={formData.keterangan}
                  onChange={(e) => setFormData(prev => ({ ...prev, keterangan: e.target.value }))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-200 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs transition active:scale-95"
                >
                  Simpan Mutasi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal Impor / Tempel Sheet TABUNGAN */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-xl rounded-3xl border border-slate-200 shadow-2xl p-6 sm:p-7 space-y-4 my-8 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  <Upload size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Impor Data Sheet TABUNGAN</h3>
                  <p className="text-[11px] text-slate-400 font-medium">Unggah file Excel/CSV atau tempel teks tabel mutasi tabungan</p>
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
                      ? 'bg-indigo-50 text-indigo-700 font-black'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Tambahkan ke Data Ada (Append)
                </button>
              </div>
            </div>

            {/* Opsi 1: Upload File Excel */}
            <div className="p-4 rounded-2xl border-2 border-dashed border-indigo-200/80 bg-indigo-50/40 hover:bg-indigo-50/70 transition text-center space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx, .xls, .csv"
                onChange={handleFileUpload}
                className="hidden"
                id="excel-tabungan-upload"
              />
              <label
                htmlFor="excel-tabungan-upload"
                className="cursor-pointer flex flex-col items-center justify-center gap-1.5"
              >
                <div className="w-10 h-10 rounded-2xl bg-white text-indigo-600 shadow-xs flex items-center justify-center">
                  <FileUp size={20} />
                </div>
                <span className="text-xs font-black text-slate-800">
                  Klik untuk Memilih File Excel (.xlsx, .xls, .csv)
                </span>
                <span className="text-[11px] text-slate-500 font-medium">
                  Sistem otomatis membaca data dari sheet "TABUNGAN"
                </span>
              </label>
            </div>

            {/* Opsi 2: Tempel Teks TSV */}
            <form onSubmit={handleTextImportSubmit} className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <ClipboardCheck size={14} className="text-indigo-600" />
                  <span>Atau Salin-Tempel (Copy-Paste) Tabel:</span>
                </label>
                <span className="text-[10px] text-slate-400 font-medium">Blok tabel di Google Sheets & Ctrl+V di sini</span>
              </div>

              <textarea
                rows={6}
                placeholder={`Contoh format:\nTabunganID\tSiswaID\tNamaSiswa\tKelas\tTanggal\tJenisTransaksi\tDebit\tKredit\tPetugasID\tKeterangan\nTAB_001\t001\tAhmad\tPaket A\t2026-07-10\tSETOR\t50000\t0\tBendahara\tSetoran Awal`}
                value={importRawText}
                onChange={(e) => setImportRawText(e.target.value)}
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl font-mono text-[11px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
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
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-xs transition active:scale-95 flex items-center gap-1.5"
                >
                  <Upload size={14} />
                  <span>Proses & Simpan Tabungan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Transaksi Tabungan */}
      {editingTabungan && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Edit className="text-blue-600" size={18} />
                Edit Transaksi Tabungan Siswa
              </h3>
              <button onClick={() => setEditingTabungan(null)} className="text-slate-400 hover:text-slate-600">
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveEditTabungan} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nama Siswa:</label>
                <input
                  type="text"
                  disabled
                  value={editingTabungan.namaSiswa || ''}
                  className="w-full p-2.5 bg-slate-100 border border-slate-200 rounded-xl font-bold text-slate-700 cursor-not-allowed"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Tanggal Transaksi:</label>
                  <input
                    type="date"
                    value={editingTabungan.tanggal || ''}
                    onChange={(e) => setEditingTabungan({ ...editingTabungan, tanggal: e.target.value })}
                    required
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Jenis Transaksi:</label>
                  <select
                    value={editingTabungan.jenis || editingTabungan.jenisTransaksi || 'SETOR'}
                    onChange={(e) => setEditingTabungan({ ...editingTabungan, jenis: e.target.value as any, jenisTransaksi: e.target.value as any })}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-700 focus:ring-2 focus:ring-blue-500/20"
                  >
                    <option value="SETOR">SETOR (Simpan Uang)</option>
                    <option value="TARIK">TARIK (Ambil Uang)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nominal (Rp):</label>
                <input
                  type="number"
                  min={1000}
                  step="any"
                  value={editingTabungan.nominal || 0}
                  onChange={(e) => setEditingTabungan({ ...editingTabungan, nominal: Number(e.target.value) })}
                  required
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-black text-slate-900 font-mono text-sm focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Petugas / Bendahara:</label>
                <input
                  type="text"
                  value={editingTabungan.petugasId || editingTabungan.createdBy || ''}
                  onChange={(e) => setEditingTabungan({ ...editingTabungan, petugasId: e.target.value, createdBy: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Catatan / Keterangan:</label>
                <textarea
                  rows={2}
                  value={editingTabungan.keterangan || editingTabungan.catatan || ''}
                  onChange={(e) => setEditingTabungan({ ...editingTabungan, keterangan: e.target.value, catatan: e.target.value })}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium focus:ring-2 focus:ring-blue-500/20 resize-none"
                />
              </div>

              <div className="flex gap-2 justify-end pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setEditingTabungan(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold flex items-center gap-1.5 shadow-xs"
                >
                  <Save size={14} />
                  <span>Simpan Perubahan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Rincian Siswa Pemilik Saldo Bersih */}
      {isSaldoHoldersModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-5xl rounded-3xl border border-slate-200 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95">
            {/* Header Modal */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-white shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                  <Wallet size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Daftar Siswa Pemilik Saldo Tabungan
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Rincian siswa yang masih memiliki sisa saldo simpanan (Jumlah SETOR - TARIK).
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (filteredSaldoHolders.length === 0) return;
                    const exportRows = filteredSaldoHolders.map((h, i) => ({
                      No: i + 1,
                      NoPDKT: h.nopdkt,
                      NISN: h.nisn,
                      NamaSiswa: h.namaSiswa,
                      Kelas: h.kelas,
                      StatusSiswa: h.status,
                      PenerimaKJP: h.isKjp ? 'Ya' : 'Tidak',
                      PenerimaPIP: h.isPip ? 'Ya' : 'Tidak',
                      JumlahMutasi: h.txCount,
                      TotalSetor: h.totalSetor,
                      TotalTarik: h.totalTarik,
                      SaldoBersih: h.saldoBersih,
                      TransaksiTerakhir: h.lastDate || '-',
                    }));
                    exportToExcel(exportRows, `Daftar_Pemilik_Saldo_Tabungan_${getTodayJakartaYmd()}.xlsx`);
                  }}
                  disabled={filteredSaldoHolders.length === 0}
                  className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-40"
                >
                  <FileSpreadsheet size={14} />
                  <span>Export Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsSaldoHoldersModalOpen(false)}
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                  aria-label="Tutup modal saldo"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Summary Metrics */}
            <div className="px-6 py-3 bg-amber-50/50 border-b border-amber-100 grid grid-cols-1 sm:grid-cols-3 gap-3 shrink-0">
              <div className="bg-white px-4 py-2.5 rounded-2xl border border-amber-200/70">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Siswa Masih Ada Saldo (&gt; Rp 0)</div>
                <div className="text-lg font-black text-slate-900 font-mono">
                  {positiveSaldoHoldersCount.toLocaleString('id-ID')} <span className="text-xs font-semibold text-slate-500">siswa</span>
                </div>
              </div>
              <div className="bg-white px-4 py-2.5 rounded-2xl border border-amber-200/70">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Saldo Keseluruhan (Positif)</div>
                <div className="text-lg font-black text-amber-700 font-mono">
                  {fmtRp(positiveSaldoHoldersTotal)}
                </div>
              </div>
              <div className="bg-white px-4 py-2.5 rounded-2xl border border-amber-200/70">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Hasil Filter Saat Ini ({filteredSaldoHolders.length} siswa)</div>
                <div className="text-lg font-black text-emerald-700 font-mono">
                  {fmtRp(filteredSaldoHoldersTotal)}
                </div>
              </div>
            </div>

            {/* Filters Bar */}
            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative flex-1 min-w-[200px]">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={saldoHoldersSearch}
                  onChange={(e) => setSaldoHoldersSearch(e.target.value)}
                  placeholder="Cari nama siswa, NoPDKT, atau NISN..."
                  className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:border-amber-500 focus:outline-none"
                />
                {saldoHoldersSearch && (
                  <button
                    type="button"
                    onClick={() => setSaldoHoldersSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              <select
                value={saldoHoldersKelasFilter}
                onChange={(e) => setSaldoHoldersKelasFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="">Semua Kelas</option>
                {availableClasses.map((c) => (
                  <option key={c} value={c}>{formatClassLabel(c)}</option>
                ))}
              </select>

              <select
                value={saldoHoldersStatusFilter}
                onChange={(e) => setSaldoHoldersStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="SEMUA">Semua Status</option>
                <option value="Aktif">Aktif</option>
                <option value="Pindah">Pindah</option>
                <option value="Lulus">Lulus</option>
                <option value="Keluar">Keluar</option>
                <option value="Tidak Aktif">Tidak Aktif</option>
              </select>

              <select
                value={saldoHoldersBantuanFilter}
                onChange={(e) => setSaldoHoldersBantuanFilter(e.target.value as any)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="SEMUA">Semua (KJP &amp; Non-KJP)</option>
                <option value="KJP">Khusus KJP+</option>
                <option value="NON_KJP">Non-KJP</option>
                <option value="PIP">Khusus PIP</option>
                <option value="NON_BANTUAN">Reguler (Non-KJP &amp; PIP)</option>
              </select>

              <select
                value={saldoHoldersSort}
                onChange={(e) => setSaldoHoldersSort(e.target.value as any)}
                className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="saldo-desc">Saldo Terbesar</option>
                <option value="saldo-asc">Saldo Terkecil</option>
                <option value="name-asc">Nama A-Z</option>
                <option value="nopdkt-asc">Urut NoPDKT</option>
              </select>

              <label className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saldoHoldersOnlyPositive}
                  onChange={(e) => setSaldoHoldersOnlyPositive(e.target.checked)}
                  className="accent-amber-600"
                />
                <span>Hanya Saldo &gt; Rp 0</span>
              </label>
            </div>

            {/* Table */}
            <div className="flex-1 overflow-y-auto overflow-x-auto bg-white">
              <table className="w-full text-xs text-left min-w-[780px]">
                <thead className="bg-slate-50 text-slate-600 uppercase font-black text-[10px] border-b border-slate-200 sticky top-0 z-10 tracking-wider">
                  <tr>
                    <th className="p-3 pl-5 w-12 text-center">No</th>
                    <th className="p-3 w-28">NoPDKT / NISN</th>
                    <th className="p-3 min-w-[200px]">Nama Siswa &amp; Status</th>
                    <th className="p-3 w-24">Kelas</th>
                    <th className="p-3 w-20 text-center">Mutasi</th>
                    <th className="p-3 w-32 text-right text-emerald-700">Total Setor</th>
                    <th className="p-3 w-32 text-right text-rose-700">Total Tarik</th>
                    <th className="p-3 w-36 text-right text-amber-800">Saldo Bersih</th>
                    <th className="p-3 pr-5 w-28 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSaldoHolders.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-10 text-center text-slate-400">
                        <Wallet size={28} className="mx-auto mb-2 text-slate-300" />
                        <p className="font-bold text-slate-600">Tidak ada siswa yang sesuai filter saldo.</p>
                      </td>
                    </tr>
                  ) : (
                    filteredSaldoHolders.map((h, i) => {
                      const isAktif = h.status.toLowerCase() === 'aktif';
                      return (
                        <tr key={h.key} className="hover:bg-amber-50/30 transition">
                          <td className="p-3 pl-5 text-center font-mono text-slate-500">{i + 1}</td>
                          <td className="p-3 font-mono">
                            <div className="font-bold text-slate-800">{h.nopdkt}</div>
                            {h.nisn && h.nisn !== '-' && (
                              <div className="text-[10px] text-slate-400">{h.nisn}</div>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <span>{h.namaSiswa}</span>
                              {!isAktif && (
                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                  {h.status}
                                </span>
                              )}
                              {h.isKjp && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">
                                  KJP+
                                </span>
                              )}
                              {h.isPip && (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-teal-100 text-teal-700">
                                  PIP
                                </span>
                              )}
                            </div>
                            {h.lastDate && (
                              <div className="text-[10px] text-slate-400">Mutasi terakhir: {h.lastDate}</div>
                            )}
                          </td>
                          <td className="p-3 font-semibold text-slate-700">{formatClassLabel(h.kelas)}</td>
                          <td className="p-3 text-center font-mono font-bold text-slate-600">{h.txCount}x</td>
                          <td className="p-3 text-right font-mono font-semibold text-emerald-700">{fmtRp(h.totalSetor)}</td>
                          <td className="p-3 text-right font-mono font-semibold text-rose-700">{h.totalTarik > 0 ? fmtRp(h.totalTarik) : '-'}</td>
                          <td className="p-3 text-right font-mono font-black text-amber-800 text-sm">{fmtRp(h.saldoBersih)}</td>
                          <td className="p-3 pr-5 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSiswaId(h.selectSiswaId || h.nopdkt);
                                setFilterKelas('');
                                setFilterTahunAjaran('SEMUA');
                                setFilterSemester('SEMUA');
                                setFilterJenis('');
                                setSearchTerm('');
                                setCurrentPage(1);
                                setIsSaldoHoldersModalOpen(false);
                              }}
                              className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                              title={`Tampilkan seluruh mutasi tabungan ${h.namaSiswa}`}
                            >
                              <Eye size={12} />
                              <span>Mutasi</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs shrink-0">
              <span className="text-slate-500 font-medium">
                Menampilkan <b>{filteredSaldoHolders.length}</b> dari <b>{saldoHoldersAll.length}</b> total siswa pernah bermutasi
              </span>
              <button
                type="button"
                onClick={() => setIsSaldoHoldersModalOpen(false)}
                className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl font-bold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Input Tabungan Massal Per Tanggal & Per Kelas */}
      <BatchTabunganModal
        isOpen={isBatchModalOpen}
        onClose={() => setIsBatchModalOpen(false)}
        students={allStudents}
        availableClasses={availableClasses}
        localTabunganList={tabunganList}
        spreadsheetId={settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId}
        scriptUrl={getActiveGasUrl()}
        onSaved={(updatedList) => {
          saveTabunganToDb(updatedList, false);
          setLastSyncTime(new Date());
          setSyncFeedback({
            type: 'success',
            message: `Berhasil menyimpan input tabungan massal ke Google Spreadsheet (${updatedList.length} total mutasi).`,
          });
        }}
      />
    </div>
  );
}
