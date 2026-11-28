import React, { useMemo, useState, useEffect } from 'react';
import {
  Search,
  Printer,
  Download,
  Eye,
  RefreshCw,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Users,
  Calendar,
  Filter,
  X,
  Layers,
  Table2,
  Wallet,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStore } from '../store';
import { db } from '../data/db';
import { Student } from '../types';
import {
  buildLaporanSiswa,
  formatLaporanHeaderSubtitle,
  formatRupiah,
  getAvailableKelas,
  getAvailableTahunAjaran,
  getStudentPrimaryId,
  LaporanPeriodeMode,
  LaporanSemesterType,
  LaporanSiswaFilter,
  LaporanSiswaReport,
  resolveStudentJenjang,
} from '../lib/laporanSiswaEngine';
import {
  downloadBatchLaporanPdf,
  downloadSingleLaporanPdf,
} from '../lib/laporanSiswaPdf';
import { MONTH_NAMES_ID } from '../lib/attendanceKbmEngine';
import { getStatusDisplayInfo, getStatusPriority } from '../lib/utils';
import { syncCoreSpreadsheetData } from '../utils/coreDataSync';
import StudentPhoto from '../components/akademik/StudentPhoto';
import LaporanSiswaTemplate, { LaporanPaperSize } from '../components/laporan/LaporanSiswaTemplate';
import LaporanRekapF4View from '../components/laporan/LaporanRekapF4View';
import LaporanRekapKeuanganView from '../components/laporan/LaporanRekapKeuanganView';

type BatchScopeMode = 'current' | 'kelas' | 'ta' | 'semester' | 'unfiltered';

function resolveCanonicalStudentStatus(rawStatus: any): string {
  const s = String(rawStatus || '').trim();
  if (!s) return 'Aktif';
  const low = s.toLowerCase();
  if (low === 'aktif' || low === 'active' || low === '1' || low === 'aktip') return 'Aktif';
  if (low.includes('tidak') || low.includes('nonaktif') || low.includes('non-aktif') || low.includes('non aktif') || low.includes('jarang')) {
    return 'Tidak Aktif';
  }
  if (low.includes('keluar') || low.includes('drop') || low === 'do') return 'Keluar';
  if (low.includes('pindah') || low.includes('mutasi') || low === 'transfer') return 'Pindah';
  if (low.includes('lulus') || low.includes('alumni') || low === 'graduated') return 'Lulus';
  if (low.includes('belum') || low.includes('non-dapodik') || low === 'pending') return 'Belum';
  return s;
}

function sortStudentsByClassAndName(list: Student[]): Student[] {
  return [...list].sort((a, b) => {
    const ka = String(a.class || a.kelas || (a as any).KelasSaatini || '');
    const kb = String(b.class || b.kelas || (b as any).KelasSaatini || '');
    const numA = parseInt(ka.replace(/\D/g, ''), 10);
    const numB = parseInt(kb.replace(/\D/g, ''), 10);
    if (!isNaN(numA) && !isNaN(numB) && numA !== numB) return numA - numB;
    if (ka !== kb) return ka.localeCompare(kb);
    return String(a.name || a.nama || '').localeCompare(String(b.name || b.nama || ''), 'id');
  });
}

export default function LaporanSiswaPage() {
  const { students, settings, lastSyncedAt } = useStore();

  // Filter State (Tahun Ajaran, Semester, Periode Bulanan/Semester, Jenjang, Kelas, Status Sheet SISWA, Search)
  const [searchQuery, setSearchQuery] = useState('');
  const [filterJenjang, setFilterJenjang] = useState<string>('Semua');
  const [filterKelas, setFilterKelas] = useState<string>('Semua');
  const [filterStatusSiswa, setFilterStatusSiswa] = useState<string>('Aktif');

  const availableTa = useMemo(() => getAvailableTahunAjaran(settings), [settings]);

  const [tahunAjaran, setTahunAjaran] = useState<string>(() => {
    return String(settings?.tahunPelajaran || '2026/2027').trim();
  });
  const [semester, setSemester] = useState<LaporanSemesterType>(() => {
    const s = String(settings?.semester || 'Ganjil').toLowerCase();
    return s.includes('genap') ? 'Genap' : 'Ganjil';
  });
  const [periodeMode, setPeriodeMode] = useState<LaporanPeriodeMode>('semester');
  const [monthIdx, setMonthIdx] = useState<number>(() => new Date().getMonth());
  const [paperSize, setPaperSize] = useState<LaporanPaperSize>('F4');

  // View mode & Preview / Print / Batch States
  const [activeViewMode, setActiveViewMode] = useState<'directory' | 'rekap-f4' | 'rekap-keuangan'>('directory');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [batchPrintMode, setBatchPrintMode] = useState(false);
  const [batchPrintPayload, setBatchPrintPayload] = useState<{
    students: Student[];
    filter: LaporanSiswaFilter;
  } | null>(null);

  // Batch Download / Print Scope Modal State
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchScopeMode, setBatchScopeMode] = useState<BatchScopeMode>('current');
  const [batchKelas, setBatchKelas] = useState<string>('');
  const [batchTa, setBatchTa] = useState<string>(() =>
    String(settings?.tahunPelajaran || '2026/2027').trim()
  );
  const [batchSemester, setBatchSemester] = useState<LaporanSemesterType>('Ganjil');
  const [batchStatus, setBatchStatus] = useState<string>('Semua');

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 25;

  // Trigger reactivity after manual DB sync
  const [syncRev, setSyncRev] = useState(0);

  const reportFilter: LaporanSiswaFilter = useMemo(
    () => ({
      tahunAjaran,
      semester: tahunAjaran === 'Semua' ? 'Semua' : semester,
      periodeMode,
      monthIdx,
    }),
    [tahunAjaran, semester, periodeMode, monthIdx]
  );

  const allStudents: Student[] = useMemo(() => {
    const storeList = Array.isArray(students) ? students : [];
    if (storeList.length > 0) return storeList;
    return (db.get('students') as Student[]) || (db.get('SISWA') as Student[]) || [];
  }, [students, syncRev]);

  const availableClasses = useMemo(() => getAvailableKelas(allStudents), [allStudents]);

  // Distinct canonical statuses matching Sheet SISWA with exact counts
  const statusOptionsWithCounts = useMemo(() => {
    const countMap = new Map<string, number>();
    allStudents.forEach((s) => {
      if (!s) return;
      const st = resolveCanonicalStudentStatus(s.status ?? (s as any).Status);
      countMap.set(st, (countMap.get(st) || 0) + 1);
    });
    return Array.from(countMap.entries())
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => {
        const pa = getStatusPriority(a.status);
        const pb = getStatusPriority(b.status);
        if (pa !== pb) return pa - pb;
        return a.status.localeCompare(b.status, 'id');
      });
  }, [allStudents]);

  // Ensure default batchKelas stays valid
  useEffect(() => {
    if (!batchKelas && availableClasses.length > 0) {
      setBatchKelas(availableClasses[0]);
    }
  }, [availableClasses, batchKelas]);

  // Pre-filter students matching exact Status in Sheet SISWA
  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = allStudents.filter((s) => {
      if (!s) return false;
      if (filterStatusSiswa !== 'Semua') {
        const st = resolveCanonicalStudentStatus(s.status ?? (s as any).Status);
        if (st !== filterStatusSiswa) return false;
      }
      if (filterJenjang !== 'Semua') {
        const j = resolveStudentJenjang(s);
        if (j !== filterJenjang) return false;
      }
      if (filterKelas !== 'Semua') {
        const k = String(s.class || s.kelas || (s as any).KelasSaatini || '').trim();
        if (k !== filterKelas) return false;
      }
      if (q) {
        const name = String(s.name || s.nama || '').toLowerCase();
        const nisn = String(s.nisn || '').toLowerCase();
        const sid = getStudentPrimaryId(s).toLowerCase();
        const kelas = String(s.class || s.kelas || '').toLowerCase();
        return (
          name.includes(q) ||
          nisn.includes(q) ||
          sid.includes(q) ||
          kelas.includes(q)
        );
      }
      return true;
    });
    return sortStudentsByClassAndName(matched);
  }, [allStudents, searchQuery, filterJenjang, filterKelas, filterStatusSiswa]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterJenjang, filterKelas, filterStatusSiswa]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const pagedStudents = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredStudents.slice(start, start + pageSize);
  }, [filteredStudents, currentPage]);

  // Build reports for visible table rows quickly (memoized)
  const visibleReportsMap = useMemo(() => {
    const map = new Map<string, LaporanSiswaReport>();
    pagedStudents.forEach((stu) => {
      const sid = getStudentPrimaryId(stu);
      map.set(sid, buildLaporanSiswa(stu, allStudents, settings, reportFilter));
    });
    return map;
  }, [pagedStudents, allStudents, settings, reportFilter, syncRev]);

  const selectedStudent = useMemo(() => {
    if (!selectedStudentId) return null;
    return allStudents.find((s) => getStudentPrimaryId(s) === selectedStudentId) || null;
  }, [selectedStudentId, allStudents]);

  const selectedReport: LaporanSiswaReport | null = useMemo(() => {
    if (!selectedStudent) return null;
    return buildLaporanSiswa(selectedStudent, allStudents, settings, reportFilter);
  }, [selectedStudent, allStudents, settings, reportFilter, syncRev]);

  const selectedIdxInFiltered = useMemo(() => {
    if (!selectedStudentId) return -1;
    return filteredStudents.findIndex((s) => getStudentPrimaryId(s) === selectedStudentId);
  }, [selectedStudentId, filteredStudents]);

  // Batch modal resolved students + filter + label
  const batchTargetConfig = useMemo(() => {
    const filterByStatus = (list: Student[], targetStatus: string) => {
      if (targetStatus === 'Semua') return sortStudentsByClassAndName(list);
      return sortStudentsByClassAndName(
        list.filter(
          (s) => s && resolveCanonicalStudentStatus(s.status ?? (s as any).Status) === targetStatus
        )
      );
    };

    if (batchScopeMode === 'current') {
      return {
        students: filteredStudents,
        filter: reportFilter,
        fileLabel:
          filterKelas !== 'Semua'
            ? `Kelas_${filterKelas}_${filterStatusSiswa}`
            : `Filter_${filterStatusSiswa}`,
        summaryTitle: 'Sesuai Filter Tabel Saat Ini',
      };
    }

    if (batchScopeMode === 'kelas') {
      const targetClass = batchKelas || availableClasses[0] || '';
      const byClass = allStudents.filter(
        (s) => s && String(s.class || s.kelas || (s as any).KelasSaatini || '').trim() === targetClass
      );
      return {
        students: filterByStatus(byClass, batchStatus),
        filter: {
          tahunAjaran: batchTa,
          semester: batchTa === 'Semua' ? 'Semua' : batchSemester,
          periodeMode: 'semester' as LaporanPeriodeMode,
          monthIdx,
        },
        fileLabel: `Kelas_${targetClass || 'All'}_${batchTa === 'Semua' ? 'SemuaTA' : batchTa}_${batchSemester}`,
        summaryTitle: `Per Kelas (${targetClass || '-'})`,
      };
    }

    if (batchScopeMode === 'ta') {
      return {
        students: filterByStatus(allStudents, batchStatus),
        filter: {
          tahunAjaran: batchTa,
          semester: batchTa === 'Semua' ? 'Semua' : batchSemester,
          periodeMode: 'semester' as LaporanPeriodeMode,
          monthIdx,
        },
        fileLabel: `TA_${batchTa}_${batchSemester}_${batchStatus}`,
        summaryTitle: `Per Tahun Ajaran (${batchTa})`,
      };
    }

    if (batchScopeMode === 'semester') {
      const semChoice: LaporanSemesterType =
        batchSemester === 'Genap' ? 'Genap' : 'Ganjil';
      return {
        students: filterByStatus(allStudents, batchStatus),
        filter: {
          tahunAjaran: batchTa === 'Semua' ? availableTa[0] || '2026/2027' : batchTa,
          semester: semChoice,
          periodeMode: 'semester' as LaporanPeriodeMode,
          monthIdx,
        },
        fileLabel: `Semester_${semChoice}_${batchTa}_${batchStatus}`,
        summaryTitle: `Per Semester (${semChoice})`,
      };
    }

    // 'unfiltered': Semua siswa (all classes, all statuses), Semua TA & Semua Semester tanpa filter
    return {
      students: sortStudentsByClassAndName(allStudents.filter(Boolean)),
      filter: {
        tahunAjaran: 'Semua',
        semester: 'Semua' as LaporanSemesterType,
        periodeMode: 'semester' as LaporanPeriodeMode,
        monthIdx,
      },
      fileLabel: 'Semuanya_Tanpa_Filter',
      summaryTitle: 'Semuanya Tanpa Difilter (Semua Siswa • Semua TA & Semester)',
    };
  }, [
    batchScopeMode,
    filteredStudents,
    reportFilter,
    filterKelas,
    filterStatusSiswa,
    batchKelas,
    availableClasses,
    allStudents,
    batchStatus,
    batchTa,
    batchSemester,
    monthIdx,
    availableTa,
  ]);

  const batchPrintReports: LaporanSiswaReport[] = useMemo(() => {
    if (!batchPrintMode || !batchPrintPayload) return [];
    return batchPrintPayload.students.map((stu) =>
      buildLaporanSiswa(stu, allStudents, settings, batchPrintPayload.filter)
    );
  }, [batchPrintMode, batchPrintPayload, allStudents, settings, syncRev]);

  const handleForceSync = async () => {
    try {
      setIsSyncing(true);
      const res = await syncCoreSpreadsheetData({ force: true });
      setSyncRev((v) => v + 1);
      Swal.fire({
        icon: 'success',
        title: 'Data Spreadsheet Tersinkron',
        text: `Berhasil memuat ${res.counts.siswa} siswa, ${res.counts.tagihan} tagihan, ${res.counts.pembayaran} pembayaran, dan ${res.counts.tabungan} transaksi tabungan.`,
        timer: 2600,
        showConfirmButton: false,
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Sinkronisasi',
        text: err?.message || 'Tidak dapat terhubung ke server sinkronisasi.',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const triggerBrowserPrintWithPaperSize = (targetSize: LaporanPaperSize) => {
    let styleEl = document.getElementById('laporan-siswa-dynamic-page-style') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'laporan-siswa-dynamic-page-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent =
      targetSize === 'F4'
        ? '@media print { @page { size: 215mm 330mm; margin: 5mm; } }'
        : '@media print { @page { size: A4 portrait; margin: 5mm; } }';
    setTimeout(() => {
      window.print();
    }, 120);
  };

  const handleSinglePrint = () => {
    if (!selectedReport) return;
    setBatchPrintMode(false);
    triggerBrowserPrintWithPaperSize(paperSize);
  };

  const handleSingleDownloadPdf = async () => {
    if (!selectedReport) return;
    try {
      setIsDownloadingPdf(true);
      const res = await downloadSingleLaporanPdf(selectedReport, paperSize);
      Swal.fire({
        icon: 'success',
        title: 'PDF Laporan Diunduh',
        text: `${res.fileName} (${res.pageCount} halaman ${paperSize}) siap dibagikan.`,
        timer: 2600,
        showConfirmButton: false,
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mengunduh PDF',
        text: err?.message || 'Terjadi kesalahan saat menyusun dokumen PDF.',
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const openBatchModal = () => {
    setBatchTa(tahunAjaran === 'Semua' ? availableTa[0] || '2026/2027' : tahunAjaran);
    setBatchSemester(semester === 'Genap' ? 'Genap' : 'Ganjil');
    setBatchKelas(filterKelas !== 'Semua' ? filterKelas : availableClasses[0] || '');
    setBatchStatus('Semua');
    setShowBatchModal(true);
  };

  const executeBatchDownloadPdf = async () => {
    const { students: targetStudents, filter: targetFilter, fileLabel } = batchTargetConfig;
    if (targetStudents.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Tidak Ada Siswa',
        text: 'Tidak ada siswa yang sesuai dengan pilihan cakupan unduhan.',
      });
      return;
    }

    setShowBatchModal(false);
    try {
      setIsDownloadingPdf(true);
      Swal.fire({
        title: `Menyusun Laporan PDF (${targetStudents.length} Siswa)...`,
        html: '<div id="batch-pdf-progress" class="text-sm font-semibold text-slate-600">Mempersiapkan data siswa...</div>',
        allowOutsideClick: false,
        didOpen: () => {
          Swal.showLoading();
        },
      });
      const reports = targetStudents.map((stu) =>
        buildLaporanSiswa(stu, allStudents, settings, targetFilter)
      );
      const res = await downloadBatchLaporanPdf(
        reports,
        (cur, tot, name) => {
          const el = document.getElementById('batch-pdf-progress');
          if (el) {
            el.textContent = `Memproses ${cur} dari ${tot}: ${name}`;
          }
        },
        paperSize,
        fileLabel
      );
      Swal.fire({
        icon: 'success',
        title: 'Unduh PDF Massal Selesai',
        text: `${res.fileName} (${res.pageCount} halaman ${paperSize}) berhasil diunduh.`,
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyusun PDF Massal',
        text: err?.message || 'Terjadi kendala saat menyusun laporan massal.',
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const executeBatchPrintBrowser = async () => {
    const { students: targetStudents, filter: targetFilter } = batchTargetConfig;
    if (targetStudents.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Tidak Ada Siswa',
        text: 'Tidak ada siswa yang sesuai dengan pilihan cakupan cetak.',
      });
      return;
    }

    if (targetStudents.length > 60) {
      const cont = await Swal.fire({
        icon: 'info',
        title: 'Cetak Massal Browser',
        text: `Merender ${targetStudents.length} dokumen ${paperSize} ke dialog print browser dapat memakan waktu. Untuk file besar disarankan memakai tombol "Unduh Gabungan PDF". Tetap lanjutkan Print?`,
        showCancelButton: true,
        confirmButtonText: 'Lanjutkan Print',
        cancelButtonText: 'Batal',
      });
      if (!cont.isConfirmed) return;
    }

    setShowBatchModal(false);
    setBatchPrintPayload({ students: targetStudents, filter: targetFilter });
    setBatchPrintMode(true);
    triggerBrowserPrintWithPaperSize(paperSize);
    setTimeout(() => {
      setBatchPrintMode(false);
    }, 1500);
  };

  const navigateAdjacentStudent = (dir: -1 | 1) => {
    if (filteredStudents.length === 0) return;
    const nextIdx = selectedIdxInFiltered + dir;
    if (nextIdx >= 0 && nextIdx < filteredStudents.length) {
      setSelectedStudentId(getStudentPrimaryId(filteredStudents[nextIdx]));
    }
  };

  // =========================================================================
  // PREVIEW MODE (When a student's report is opened)
  // =========================================================================
  if (selectedReport && !batchPrintMode) {
    return (
      <div className="space-y-4 pb-10">
        {/* Top Action Bar (Hidden when printing) */}
        <div className="no-print bg-white rounded-2xl border border-slate-200 shadow-xs p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 sticky top-2 z-20">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setSelectedStudentId(null)}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <ArrowLeft size={15} />
              <span>
                {activeViewMode === 'rekap-f4' || activeViewMode === 'rekap-keuangan'
                  ? 'Kembali ke Rekap Tabel'
                  : 'Kembali ke Daftar'}
              </span>
            </button>
            <div className="hidden sm:block h-5 w-px bg-slate-200" />
            <div className="hidden sm:block">
              <p className="text-xs font-black text-slate-900 truncate max-w-[240px]">
                {selectedReport.namaLengkap}
              </p>
              <p className="text-[10.5px] font-semibold text-slate-500">
                SiswaID: {selectedReport.siswaId} • {selectedReport.kelas} • {selectedReport.periodeLabel}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch Periode directly from Preview */}
            <select
              value={tahunAjaran}
              onChange={(e) => setTahunAjaran(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
            >
              {availableTa.map((ta) => (
                <option key={ta} value={ta}>
                  TA {ta}
                </option>
              ))}
              <option value="Semua">Semua TA</option>
            </select>

            <select
              value={tahunAjaran === 'Semua' ? 'Semua' : semester}
              disabled={tahunAjaran === 'Semua'}
              onChange={(e) => setSemester(e.target.value as LaporanSemesterType)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 disabled:opacity-60"
            >
              {tahunAjaran === 'Semua' ? (
                <option value="Semua">Semua Semester</option>
              ) : (
                <>
                  <option value="Ganjil">Sem. Ganjil</option>
                  <option value="Genap">Sem. Genap</option>
                  <option value="Semua">Semua Semester</option>
                </>
              )}
            </select>

            <select
              value={periodeMode}
              onChange={(e) => setPeriodeMode(e.target.value as LaporanPeriodeMode)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
            >
              <option value="semester">Per Semester</option>
              <option value="bulanan">Bulanan</option>
            </select>

            {periodeMode === 'bulanan' && (
              <select
                value={monthIdx}
                onChange={(e) => setMonthIdx(Number(e.target.value))}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                {MONTH_NAMES_ID.map((m, idx) => (
                  <option key={m} value={idx}>
                    {m}
                  </option>
                ))}
              </select>
            )}

            <select
              value={paperSize}
              onChange={(e) => setPaperSize(e.target.value as LaporanPaperSize)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              title="Ukuran Kertas Cetak & PDF"
            >
              <option value="F4">F4 Portrait</option>
              <option value="A4">A4 Portrait</option>
            </select>

            <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
              <button
                onClick={() => navigateAdjacentStudent(-1)}
                disabled={selectedIdxInFiltered <= 0}
                className="p-1.5 hover:bg-slate-200 disabled:opacity-35 text-slate-700 transition cursor-pointer"
                title="Siswa Sebelumnya"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="px-2 text-[11px] font-bold text-slate-600 tabular-nums">
                {selectedIdxInFiltered >= 0 ? selectedIdxInFiltered + 1 : 1} / {filteredStudents.length}
              </span>
              <button
                onClick={() => navigateAdjacentStudent(1)}
                disabled={
                  selectedIdxInFiltered < 0 ||
                  selectedIdxInFiltered >= filteredStudents.length - 1
                }
                className="p-1.5 hover:bg-slate-200 disabled:opacity-35 text-slate-700 transition cursor-pointer"
                title="Siswa Berikutnya"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <button
              onClick={handleSinglePrint}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <Printer size={15} />
              <span>CETAK PDF</span>
            </button>

            <button
              onClick={handleSingleDownloadPdf}
              disabled={isDownloadingPdf}
              className="px-3.5 py-2 bg-[#133878] hover:bg-[#0c234d] disabled:opacity-60 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <Download size={15} />
              <span>{isDownloadingPdf ? 'Menyusun PDF...' : `UNDUH PDF (${paperSize})`}</span>
            </button>
          </div>
        </div>

        {/* Live F4/A4 Portrait Preview */}
        <div className="bg-slate-200/70 print:bg-white p-2 sm:p-6 print:p-0 rounded-2xl overflow-x-auto">
          <LaporanSiswaTemplate report={selectedReport} paperSize={paperSize} />
        </div>
      </div>
    );
  }

  // =========================================================================
  // MAIN DIRECTORY & FILTER VIEW + HIDDEN BATCH PRINT ROOT
  // =========================================================================
  return (
    <div className="space-y-5 pb-12">
      {/* Hidden Batch Print Area when Cetak Semua Browser is triggered */}
      {batchPrintMode && (
        <div className="hidden print:block space-y-0">
          {batchPrintReports.map((rep, idx) => (
            <LaporanSiswaTemplate
              key={`batch_${rep.siswaId}_${idx}`}
              report={rep}
              paperSize={paperSize}
              pageBatchBreak={idx < batchPrintReports.length - 1}
            />
          ))}
        </div>
      )}

      {/* Main Workspace (hidden during print if batchPrintMode is active) */}
      <div className={batchPrintMode ? 'no-print space-y-5' : 'space-y-5'}>
        {/* Header Hero Card */}
        <div
          className={`${
            activeViewMode === 'rekap-f4' || activeViewMode === 'rekap-keuangan' ? 'no-print ' : ''
          }bg-gradient-to-r from-[#0c234d] via-[#133878] to-[#1d4ed8] rounded-3xl p-5 sm:p-6 text-white shadow-md border border-blue-900/40`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-white p-1 shadow-md shrink-0 flex items-center justify-center">
                <img
                  src="/logo-rombel.png"
                  alt="Logo Rombel KTCT Tambora"
                  className="w-full h-full object-contain rounded-full"
                />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 bg-[#facc15] text-[#0c234d] rounded text-[10px] font-black uppercase tracking-wider">
                    Modul Resmi {paperSize}
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-black tracking-tight mt-1">
                  LAPORAN SISWA
                </h1>
                <p className="text-xs text-blue-100/90 mt-0.5">
                  Rombongan Belajar Karang Taruna Kecamatan Tambora
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={handleForceSync}
                disabled={isSyncing}
                className="px-3.5 py-2.5 bg-white/15 hover:bg-white/25 text-white border border-white/25 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer"
              >
                <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
                <span>{isSyncing ? 'Menyinkronkan...' : 'Sinkronkan Spreadsheet'}</span>
              </button>

              <button
                onClick={() =>
                  setActiveViewMode((m) => (m === 'rekap-f4' ? 'directory' : 'rekap-f4'))
                }
                disabled={allStudents.length === 0}
                className={`px-4 py-2.5 rounded-xl text-xs font-black flex items-center gap-2 shadow-sm transition cursor-pointer border ${
                  activeViewMode === 'rekap-f4'
                    ? 'bg-emerald-500 hover:bg-emerald-600 text-white border-emerald-400'
                    : 'bg-white text-[#0c234d] hover:bg-blue-50 border-white'
                }`}
              >
                <Table2 size={15} />
                <span>
                  {activeViewMode === 'rekap-f4'
                    ? 'KEMBALI KE DAFTAR SISWA'
                    : 'REKAP KESELURUHAN'}
                </span>
              </button>

              <button
                onClick={openBatchModal}
                disabled={isDownloadingPdf || allStudents.length === 0}
                className="px-4 py-2.5 bg-[#facc15] hover:bg-yellow-300 disabled:opacity-50 text-[#0c234d] rounded-xl text-xs font-black flex items-center gap-2 shadow-sm transition cursor-pointer"
              >
                <Download size={15} />
                <span>DOWNLOAD / CETAK LAPORAN ({allStudents.length})</span>
              </button>
            </div>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveViewMode('directory')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 ${
                activeViewMode === 'directory'
                  ? 'bg-[#facc15] text-[#0c234d] shadow-xs'
                  : 'bg-white/10 text-white/90 hover:bg-white/20'
              }`}
            >
              <Users size={14} />
              <span>Daftar & Laporan Individual (F4)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveViewMode('rekap-f4')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 ${
                activeViewMode === 'rekap-f4'
                  ? 'bg-[#facc15] text-[#0c234d] shadow-xs'
                  : 'bg-white/10 text-white/90 hover:bg-white/20'
              }`}
            >
              <Table2 size={14} />
              <span>Laporan Rekap Tabel Per Kelas / Semua</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveViewMode('rekap-keuangan')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer flex items-center gap-1.5 ${
                activeViewMode === 'rekap-keuangan'
                  ? 'bg-[#facc15] text-[#0c234d] shadow-xs'
                  : 'bg-white/10 text-white/90 hover:bg-white/20'
              }`}
            >
              <Wallet size={14} />
              <span>Rekap Tagihan & Sisa Tabungan</span>
            </button>
          </div>
        </div>

        {activeViewMode === 'rekap-f4' ? (
          <LaporanRekapF4View
            allStudents={allStudents}
            settings={settings}
            availableClasses={availableClasses}
            availableTa={availableTa}
            tahunAjaran={tahunAjaran}
            setTahunAjaran={setTahunAjaran}
            semester={semester}
            setSemester={setSemester}
            periodeMode={periodeMode}
            setPeriodeMode={setPeriodeMode}
            monthIdx={monthIdx}
            setMonthIdx={setMonthIdx}
            initialFilterStatus={filterStatusSiswa}
            initialFilterKelas={filterKelas}
            onOpenStudentReport={(sid) => setSelectedStudentId(sid)}
            onBackToDirectory={() => setActiveViewMode('directory')}
            syncRev={syncRev}
          />
        ) : activeViewMode === 'rekap-keuangan' ? (
          <LaporanRekapKeuanganView
            allStudents={allStudents}
            settings={settings}
            availableClasses={availableClasses}
            availableTa={availableTa}
            tahunAjaran={tahunAjaran}
            setTahunAjaran={setTahunAjaran}
            semester={semester}
            setSemester={setSemester}
            periodeMode={periodeMode}
            setPeriodeMode={setPeriodeMode}
            monthIdx={monthIdx}
            setMonthIdx={setMonthIdx}
            initialFilterStatus={filterStatusSiswa}
            initialFilterKelas={filterKelas}
            onOpenStudentReport={(sid) => setSelectedStudentId(sid)}
            onBackToDirectory={() => setActiveViewMode('directory')}
            syncRev={syncRev}
          />
        ) : (
          <>
        {/* Filter Controls */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-black text-slate-800 uppercase tracking-wide">
              <Filter size={14} className="text-[#133878]" />
              <span>Filter Data & Periode Laporan</span>
            </div>
            {lastSyncedAt && (
              <span className="text-[11px] font-semibold text-slate-400">
                Sinkron terakhir: {lastSyncedAt}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
            {/* Search */}
            <div className="lg:col-span-2 relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari Nama, NISN, SiswaID, atau Kelas..."
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            {/* Filter Jenjang */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Jenjang
              </label>
              <select
                value={filterJenjang}
                onChange={(e) => setFilterJenjang(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value="Semua">Semua Jenjang</option>
                <option value="Paket A (SD)">Paket A (SD)</option>
                <option value="Paket B (SMP)">Paket B (SMP)</option>
                <option value="Paket C (SMA)">Paket C (SMA)</option>
              </select>
            </div>

            {/* Filter Kelas */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Kelas / Rombel
              </label>
              <select
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value="Semua">Semua Kelas</option>
                {availableClasses.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>

            {/* Filter Tahun Ajaran */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Tahun Ajaran
              </label>
              <select
                value={tahunAjaran}
                onChange={(e) => setTahunAjaran(e.target.value)}
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                {availableTa.map((ta) => (
                  <option key={ta} value={ta}>
                    {ta}
                  </option>
                ))}
                <option value="Semua">Semua TA</option>
              </select>
            </div>

            {/* Pilihan Semester */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Semester
              </label>
              <select
                value={tahunAjaran === 'Semua' ? 'Semua' : semester}
                disabled={tahunAjaran === 'Semua'}
                onChange={(e) => setSemester(e.target.value as LaporanSemesterType)}
                className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 disabled:opacity-60"
              >
                {tahunAjaran === 'Semua' ? (
                  <option value="Semua">Semua Semester</option>
                ) : (
                  <>
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                    <option value="Semua">Semua Semester (1 Tahun)</option>
                  </>
                )}
              </select>
            </div>

            {/* Pilihan Periode */}
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Periode Laporan
              </label>
              <div className="flex gap-1.5">
                <select
                  value={periodeMode}
                  onChange={(e) => setPeriodeMode(e.target.value as LaporanPeriodeMode)}
                  className="flex-1 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                >
                  <option value="semester">Semester</option>
                  <option value="bulanan">Bulanan</option>
                </select>
                {periodeMode === 'bulanan' && (
                  <select
                    value={monthIdx}
                    onChange={(e) => setMonthIdx(Number(e.target.value))}
                    className="flex-1 px-2 py-2 bg-blue-50 border border-blue-200 rounded-xl text-xs font-bold text-blue-900"
                  >
                    {MONTH_NAMES_ID.map((m, idx) => (
                      <option key={m} value={idx}>
                        {m}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
            <div className="flex items-center gap-3 text-slate-600 font-semibold">
              <span className="flex items-center gap-1.5">
                <Users size={14} className="text-blue-600" />
                Total ditemukan:{' '}
                <strong className="text-slate-900 tabular-nums">{filteredStudents.length}</strong> siswa
              </span>
              <span className="text-slate-300">•</span>
              <span className="flex items-center gap-1.5">
                <Calendar size={14} className="text-emerald-600" />
                Periode:{' '}
                <strong className="text-slate-900">
                  {tahunAjaran === 'Semua'
                    ? periodeMode === 'bulanan'
                      ? `${MONTH_NAMES_ID[monthIdx]} (Semua TA)`
                      : 'Semua Tahun Ajaran • Semua Semester'
                    : periodeMode === 'bulanan'
                    ? `${MONTH_NAMES_ID[monthIdx]} (TA ${tahunAjaran})`
                    : semester === 'Semua'
                    ? `Tahun Ajaran ${tahunAjaran} • Semua Semester`
                    : `Tahun Ajaran ${tahunAjaran} • Semester ${semester}`}
                </strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <label className="text-[11px] font-bold text-slate-500">Kertas:</label>
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as LaporanPaperSize)}
                  className="px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800"
                >
                  <option value="F4">F4 (215×330mm)</option>
                  <option value="A4">A4 (210×297mm)</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-bold text-slate-500">
                  Status Siswa (Sheet SISWA):
                </label>
                <select
                  value={filterStatusSiswa}
                  onChange={(e) => setFilterStatusSiswa(e.target.value)}
                  className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800"
                >
                  <option value="Semua">Semua Status ({allStudents.length})</option>
                  {statusOptionsWithCounts.map((opt) => (
                    <option key={opt.status} value={opt.status}>
                      {opt.status} ({opt.count})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Student Directory Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] uppercase tracking-wider">
                  <th className="py-3 px-3.5 font-extrabold w-10 text-center">No</th>
                  <th className="py-3 px-3.5 font-extrabold">Identitas Siswa</th>
                  <th className="py-3 px-3.5 font-extrabold">Kelas & Jenjang</th>
                  <th className="py-3 px-3.5 font-extrabold text-center">Kehadiran</th>
                  <th className="py-3 px-3.5 font-extrabold">Ringkasan Keuangan</th>
                  <th className="py-3 px-3.5 font-extrabold text-right">Saldo Tabungan</th>
                  <th className="py-3 px-3.5 font-extrabold text-center">Status Berkas</th>
                  <th className="py-3 px-3.5 font-extrabold text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedStudents.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-500 font-medium">
                      Tidak ada data siswa yang cocok dengan filter pencarian Anda.
                    </td>
                  </tr>
                ) : (
                  pagedStudents.map((stu, idx) => {
                    const sid = getStudentPrimaryId(stu);
                    const rep = visibleReportsMap.get(sid);
                    if (!rep) return null;
                    const rowNo = (currentPage - 1) * pageSize + idx + 1;

                    return (
                      <tr
                        key={`${sid}_${idx}`}
                        className="hover:bg-blue-50/40 transition-colors"
                      >
                        <td className="py-3 px-3.5 text-center font-bold text-slate-500 tabular-nums">
                          {rowNo}
                        </td>
                        <td className="py-3 px-3.5">
                          <div className="flex items-center gap-3">
                            <StudentPhoto
                              student={stu}
                              photoUrl={rep.fotoUrl}
                              name={rep.namaLengkap}
                              gender={rep.jenisKelamin}
                              size="md"
                              shape="rounded"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="font-extrabold text-slate-900 truncate max-w-[200px]">
                                  {rep.namaLengkap}
                                </p>
                                {(() => {
                                  const canonicalSt = resolveCanonicalStudentStatus(
                                    stu.status ?? (stu as any).Status
                                  );
                                  const stInfo = getStatusDisplayInfo(canonicalSt);
                                  return (
                                    <span
                                      className={`px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold leading-none ${stInfo.badgeClass}`}
                                    >
                                      {canonicalSt}
                                    </span>
                                  );
                                })()}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500 font-mono mt-0.5">
                                <span className="font-bold text-blue-700">ID: {rep.siswaId}</span>
                                <span>•</span>
                                <span>NISN: {rep.nisn}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3.5">
                          <p className="font-bold text-slate-800">{rep.kelas}</p>
                          <p className="text-[10.5px] font-semibold text-slate-500">
                            {rep.jenjang}
                          </p>
                        </td>
                        <td className="py-3 px-3.5 text-center">
                          {rep.kehadiran.hasData ? (
                            <div>
                              <span className="font-black text-slate-900 tabular-nums">
                                {rep.kehadiran.percentage}%
                              </span>
                              <p className="text-[10px] font-semibold text-slate-500">
                                {rep.kehadiran.predicate}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[10.5px] font-semibold text-slate-400">
                              0% (Kosong)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                rep.keuangan.statusPembayaran === 'LUNAS'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : rep.keuangan.statusPembayaran === 'BELUM LUNAS'
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {rep.keuangan.statusPembayaran}
                            </span>
                            {rep.keuangan.sisaTagihan > 0 && (
                              <span className="text-[10.5px] font-bold text-red-700 tabular-nums">
                                Sisa {formatRupiah(rep.keuangan.sisaTagihan)}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                            Tagihan: {formatRupiah(rep.keuangan.totalTagihan)} • Bayar:{' '}
                            {formatRupiah(rep.keuangan.totalPembayaran)}
                          </p>
                        </td>
                        <td className="py-3 px-3.5 text-right">
                          <p className="font-black text-purple-800 tabular-nums">
                            {formatRupiah(rep.keuangan.saldoTabungan)}
                          </p>
                          <p className="text-[10px] text-slate-500 tabular-nums">
                            {rep.tabungan.rows.length} total mutasi
                          </p>
                        </td>
                        <td className="py-3 px-3.5 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-black ${
                              rep.berkas.overallStatus === 'LENGKAP'
                                ? 'bg-emerald-100 text-emerald-800'
                                : rep.berkas.overallStatus === 'BELUM DIVERIFIKASI'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {rep.berkas.overallStatus}
                          </span>
                          {rep.berkas.missingItems.length > 0 ? (
                            <p
                              className="text-[10px] font-semibold text-red-600 mt-0.5 max-w-[170px] mx-auto leading-tight"
                              title={`Berkas wajib kurang: ${rep.berkas.missingItems.map((m) => m.label || m.shortLabel).join(', ')}`}
                            >
                              {rep.berkas.missingItems.length} wajib kurang:{' '}
                              {rep.berkas.missingItems.map((m) => m.shortLabel).join(', ')}
                            </p>
                          ) : rep.berkas.unverifiedItems.length > 0 ? (
                            <p className="text-[10px] font-semibold text-amber-700 mt-0.5">
                              {rep.berkas.unverifiedItems.length} menunggu verifikasi
                            </p>
                          ) : (
                            <p className="text-[10px] font-semibold text-emerald-700 mt-0.5 tabular-nums">
                              {rep.berkas.requiredUploaded}/{rep.berkas.requiredTotal} wajib lengkap
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3.5 text-center">
                          <button
                            onClick={() => setSelectedStudentId(sid)}
                            className="px-3 py-1.5 bg-[#133878] hover:bg-[#0c234d] text-white rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                          >
                            <Eye size={13} />
                            <span>LIHAT LAPORAN</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {totalPages > 1 && (
            <div className="bg-slate-50 border-t border-slate-200 px-4 py-3 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600">
                Halaman <strong className="text-slate-900">{currentPage}</strong> dari{' '}
                <strong className="text-slate-900">{totalPages}</strong> ({filteredStudents.length}{' '}
                siswa)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-slate-700 disabled:opacity-40 hover:bg-slate-100 transition cursor-pointer"
                >
                  Sebelumnya
                </button>
                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-slate-700 disabled:opacity-40 hover:bg-slate-100 transition cursor-pointer"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
          </>
        )}
      </div>

      {/* Modal Unduh / Cetak Semua Laporan dengan Pilihan Cakupan */}
      {showBatchModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-[#0c234d] via-[#133878] to-[#1d4ed8] px-6 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#facc15] text-[#0c234d] flex items-center justify-center shrink-0">
                  <Layers size={20} strokeWidth={2.5} />
                </div>
                <div>
                  <h2 className="text-base font-black tracking-tight">
                    Download / Cetak Semua Laporan Siswa
                  </h2>
                  <p className="text-[11px] text-blue-100 font-medium">
                    Pilih cakupan siswa, kelas, tahun ajaran, semester, atau unduh semua tanpa filter
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowBatchModal(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
                title="Tutup"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Pilihan Mode Cakupan */}
              <div>
                <label className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider block mb-2">
                  1. Pilih Mode Download / Cetak
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      {
                        id: 'current',
                        title: 'Sesuai Filter Tabel Saat Ini',
                        desc: `${filteredStudents.length} siswa • mengikuti filter aktif`,
                      },
                      {
                        id: 'kelas',
                        title: 'Per Kelas / Rombel',
                        desc: 'Unduh seluruh siswa pada kelas tertentu',
                      },
                      {
                        id: 'ta',
                        title: 'Per Tahun Ajaran',
                        desc: 'Pilih 1 Tahun Ajaran (Semua / per Semester)',
                      },
                      {
                        id: 'semester',
                        title: 'Per Semester',
                        desc: 'Pilih Semester Ganjil atau Genap',
                      },
                      {
                        id: 'unfiltered',
                        title: 'Semuanya Tanpa Difilter',
                        desc: `Seluruh ${allStudents.length} siswa • Semua Status • Semua TA & Semester`,
                      },
                    ] as Array<{ id: BatchScopeMode; title: string; desc: string }>
                  ).map((opt) => {
                    const active = batchScopeMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setBatchScopeMode(opt.id);
                          if (opt.id === 'ta') {
                            setBatchSemester('Semua');
                          } else if (opt.id === 'semester' && batchSemester === 'Semua') {
                            setBatchSemester('Ganjil');
                          }
                        }}
                        className={`text-left p-3 rounded-2xl border-2 transition cursor-pointer ${
                          opt.id === 'unfiltered' ? 'sm:col-span-2' : ''
                        } ${
                          active
                            ? 'border-[#133878] bg-blue-50/70 shadow-xs'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-slate-900">{opt.title}</span>
                          <span
                            className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center ${
                              active ? 'border-[#133878] bg-[#133878]' : 'border-slate-300'
                            }`}
                          >
                            {active && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </span>
                        </div>
                        <p className="text-[11px] font-medium text-slate-500 mt-0.5">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pengaturan Tambahan Sesuai Mode */}
              {batchScopeMode !== 'current' && batchScopeMode !== 'unfiltered' && (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                  <label className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider block">
                    2. Pengaturan Cakupan
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {batchScopeMode === 'kelas' && (
                      <div>
                        <label className="text-[10.5px] font-bold text-slate-600 block mb-1">
                          Pilih Kelas / Rombel
                        </label>
                        <select
                          value={batchKelas}
                          onChange={(e) => setBatchKelas(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                        >
                          {availableClasses.map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="text-[10.5px] font-bold text-slate-600 block mb-1">
                        Tahun Ajaran
                      </label>
                      <select
                        value={batchTa}
                        onChange={(e) => setBatchTa(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                      >
                        {availableTa.map((ta) => (
                          <option key={ta} value={ta}>
                            TA {ta}
                          </option>
                        ))}
                        {batchScopeMode !== 'semester' && (
                          <option value="Semua">Semua Tahun Ajaran</option>
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="text-[10.5px] font-bold text-slate-600 block mb-1">
                        Semester
                      </label>
                      <select
                        value={batchTa === 'Semua' ? 'Semua' : batchSemester}
                        disabled={batchTa === 'Semua'}
                        onChange={(e) => setBatchSemester(e.target.value as LaporanSemesterType)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 disabled:opacity-60"
                      >
                        {batchTa === 'Semua' ? (
                          <option value="Semua">Semua Semester</option>
                        ) : (
                          <>
                            <option value="Ganjil">Semester Ganjil</option>
                            <option value="Genap">Semester Genap</option>
                            {batchScopeMode !== 'semester' && (
                              <option value="Semua">Semua Semester (1 Tahun)</option>
                            )}
                          </>
                        )}
                      </select>
                    </div>

                    <div>
                      <label className="text-[10.5px] font-bold text-slate-600 block mb-1">
                        Filter Status Siswa (Sheet SISWA)
                      </label>
                      <select
                        value={batchStatus}
                        onChange={(e) => setBatchStatus(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                      >
                        <option value="Semua">Semua Status ({allStudents.length})</option>
                        {statusOptionsWithCounts.map((opt) => (
                          <option key={opt.status} value={opt.status}>
                            {opt.status} ({opt.count})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* Ukuran Kertas & Ringkasan Target */}
              <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-black text-[#0c234d]">
                    {batchTargetConfig.summaryTitle}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-700">
                    Total siap diproses:{' '}
                    <strong className="text-[#133878] tabular-nums">
                      {batchTargetConfig.students.length} siswa
                    </strong>{' '}
                    •{' '}
                    <span>
                      {formatLaporanHeaderSubtitle({
                        tahunAjaran:
                          batchTargetConfig.filter.tahunAjaran === 'Semua'
                            ? 'Semua Tahun Ajaran'
                            : batchTargetConfig.filter.tahunAjaran,
                        semester:
                          batchTargetConfig.filter.semester === 'Semua'
                            ? 'Semua (Ganjil & Genap)'
                            : batchTargetConfig.filter.semester,
                        periodeLabel:
                          batchTargetConfig.filter.periodeMode === 'bulanan'
                            ? `Bulanan — ${MONTH_NAMES_ID[batchTargetConfig.filter.monthIdx]}`
                            : 'Semester',
                      })}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label className="text-[11px] font-bold text-slate-600">Kertas:</label>
                  <select
                    value={paperSize}
                    onChange={(e) => setPaperSize(e.target.value as LaporanPaperSize)}
                    className="px-2.5 py-1.5 bg-white border border-blue-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="F4">F4 Portrait</option>
                    <option value="A4">A4 Portrait</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeBatchPrintBrowser}
                disabled={batchTargetConfig.students.length === 0}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
              >
                <Printer size={15} />
                <span>Cetak via Browser ({batchTargetConfig.students.length})</span>
              </button>
              <button
                type="button"
                onClick={executeBatchDownloadPdf}
                disabled={batchTargetConfig.students.length === 0 || isDownloadingPdf}
                className="px-4 py-2 bg-[#133878] hover:bg-[#0c234d] disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
              >
                <Download size={15} />
                <span>Unduh Gabungan PDF ({batchTargetConfig.students.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
