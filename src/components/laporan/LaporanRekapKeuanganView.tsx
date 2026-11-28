import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import {
  ArrowLeft,
  Calculator,
  Calendar,
  Download,
  FileSpreadsheet,
  Filter,
  Layers,
  Printer,
  Search,
  Users,
  Wallet,
} from 'lucide-react';
import { Student } from '../../types';
import {
  buildLaporanSiswa,
  formatLaporanHeaderSubtitle,
  formatRupiah,
  getStudentPrimaryId,
  LaporanPeriodeMode,
  LaporanSemesterType,
  LaporanSiswaFilter,
} from '../../lib/laporanSiswaEngine';
import {
  downloadRekapKeuanganTabunganPdf,
  RekapF4Orientation,
  RekapKeuanganRow,
} from '../../lib/laporanSiswaPdf';
import { MONTH_NAMES_ID } from '../../lib/attendanceKbmEngine';
import { getStatusPriority } from '../../lib/utils';

interface LaporanRekapKeuanganViewProps {
  allStudents: Student[];
  settings: any;
  availableClasses: string[];
  availableTa: string[];
  tahunAjaran: string;
  setTahunAjaran: (v: string) => void;
  semester: LaporanSemesterType;
  setSemester: (v: LaporanSemesterType) => void;
  periodeMode: LaporanPeriodeMode;
  setPeriodeMode: (v: LaporanPeriodeMode) => void;
  monthIdx: number;
  setMonthIdx: (v: number) => void;
  initialFilterStatus?: string;
  initialFilterKelas?: string;
  onOpenStudentReport: (siswaId: string) => void;
  onBackToDirectory: () => void;
  syncRev: number;
}

function resolveCanonicalStudentStatus(rawStatus: any): string {
  const s = String(rawStatus || '').trim();
  if (!s) return 'Aktif';
  const low = s.toLowerCase();
  if (low === 'aktif' || low === 'active' || low === '1' || low === 'aktip') return 'Aktif';
  if (
    low.includes('tidak') ||
    low.includes('nonaktif') ||
    low.includes('non-aktif') ||
    low.includes('non aktif') ||
    low.includes('jarang')
  ) {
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

export default function LaporanRekapKeuanganView({
  allStudents,
  settings,
  availableClasses,
  availableTa,
  tahunAjaran,
  setTahunAjaran,
  semester,
  setSemester,
  periodeMode,
  setPeriodeMode,
  monthIdx,
  setMonthIdx,
  initialFilterStatus = 'Aktif',
  initialFilterKelas = 'Semua',
  onOpenStudentReport,
  onBackToDirectory,
  syncRev,
}: LaporanRekapKeuanganViewProps) {
  const [scopeMode, setScopeMode] = useState<'semua' | 'per-kelas'>(
    initialFilterKelas && initialFilterKelas !== 'Semua' ? 'per-kelas' : 'semua'
  );
  const [selectedClass, setSelectedClass] = useState<string>(
    initialFilterKelas && initialFilterKelas !== 'Semua'
      ? initialFilterKelas
      : availableClasses[0] || ''
  );
  const [filterStatus, setFilterStatus] = useState<string>(initialFilterStatus || 'Aktif');
  const [groupByClass, setGroupByClass] = useState<boolean>(true);
  const [orientation, setOrientation] = useState<RekapF4Orientation>('landscape');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const reportFilter: LaporanSiswaFilter = useMemo(
    () => ({
      tahunAjaran,
      semester: tahunAjaran === 'Semua' ? 'Semua' : semester,
      periodeMode,
      monthIdx,
    }),
    [tahunAjaran, semester, periodeMode, monthIdx]
  );

  const scopedClassStudents = useMemo(() => {
    if (scopeMode === 'per-kelas') {
      const target = selectedClass || availableClasses[0] || '';
      return allStudents.filter(
        (s) => s && String(s.class || s.kelas || (s as any).KelasSaatini || '').trim() === target
      );
    }
    return allStudents.filter(Boolean);
  }, [allStudents, scopeMode, selectedClass, availableClasses]);

  const statusOptionsWithCounts = useMemo(() => {
    const countMap = new Map<string, number>();
    scopedClassStudents.forEach((s) => {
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
  }, [scopedClassStudents]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = scopedClassStudents.filter((s) => {
      if (filterStatus !== 'Semua') {
        const st = resolveCanonicalStudentStatus(s.status ?? (s as any).Status);
        if (st !== filterStatus) return false;
      }
      if (q) {
        const name = String(s.name || s.nama || '').toLowerCase();
        const sid = getStudentPrimaryId(s).toLowerCase();
        const nisn = String(s.nisn || '').toLowerCase();
        const kelas = String(s.class || s.kelas || '').toLowerCase();
        return name.includes(q) || sid.includes(q) || nisn.includes(q) || kelas.includes(q);
      }
      return true;
    });
    return sortStudentsByClassAndName(list);
  }, [scopedClassStudents, filterStatus, searchQuery]);

  const { rekapRows, signatoryMeta } = useMemo(() => {
    const rows: RekapKeuanganRow[] = [];
    let sigMeta = {
      pengurusNama: String(settings?.namaKepalaSekolah || settings?.kepalaSekolah || '').trim(),
      pengurusJabatan: 'Ketua Pengurus Rombel KTCT Tambora',
      tempatCetak: 'Jakarta',
      tanggalCetak: new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date()),
    };

    filteredStudents.forEach((stu, idx) => {
      const rep = buildLaporanSiswa(stu, allStudents, settings, reportFilter);
      if (idx === 0) {
        sigMeta = {
          pengurusNama: rep.tandaTangan.pengurusNama,
          pengurusJabatan: rep.tandaTangan.pengurusJabatan,
          tempatCetak: rep.tandaTangan.tempatCetak,
          tanggalCetak: rep.tandaTangan.tanggalCetak,
        };
      }
      const rawNopdkt =
        rep.nopdkt && rep.nopdkt !== '-' ? rep.nopdkt : rep.siswaId || '-';
      const cleanNopdkt = String(rawNopdkt).replace(/^'+/, '').trim() || '-';

      const tagihan = Number(rep.keuangan.totalTagihan || 0);
      const terbayar = Number(rep.keuangan.totalPembayaran || 0);
      const sisaBayar = tagihan - terbayar;
      const tabungan = Number(rep.keuangan.saldoTabungan || 0);
      const sisaTabungan = tabungan - sisaBayar;

      const missingItems = rep.berkas?.missingItems || [];
      const missingLabels = missingItems.map((m) => m.shortLabel || m.label).filter(Boolean);
      const berkasKurangCount = missingLabels.length;
      const berkasKurangLabel = berkasKurangCount > 0 ? missingLabels.join(', ') : 'Lengkap';

      rows.push({
        no: idx + 1,
        siswaId: rep.siswaId,
        nopdkt: cleanNopdkt,
        namaLengkap: rep.namaLengkap,
        kelas: rep.kelas || '-',
        kehadiranPct: rep.kehadiran.percentage,
        kehadiranHasData: rep.kehadiran.hasData,
        kehadiranLabel: rep.kehadiran.hasData
          ? `${rep.kehadiran.percentage}%`
          : '0%',
        tagihan,
        terbayar,
        sisaBayar,
        tabungan,
        sisaTabungan,
        berkasKurangCount,
        berkasKurangLabel,
      });
    });

    return { rekapRows: rows, signatoryMeta: sigMeta };
  }, [filteredStudents, allStudents, settings, reportFilter, syncRev]);

  const groupedSections = useMemo(() => {
    if (scopeMode !== 'semua' || !groupByClass) return null;
    const map = new Map<string, RekapKeuanganRow[]>();
    rekapRows.forEach((r) => {
      const k = r.kelas || 'Tanpa Kelas';
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    });
    return Array.from(map.entries()).map(([kelasName, rows]) => {
      const sumTagihan = rows.reduce((a, b) => a + b.tagihan, 0);
      const sumTerbayar = rows.reduce((a, b) => a + b.terbayar, 0);
      const sumSisaBayar = rows.reduce((a, b) => a + b.sisaBayar, 0);
      const sumTabungan = rows.reduce((a, b) => a + b.tabungan, 0);
      const sumSisaTabungan = rows.reduce((a, b) => a + b.sisaTabungan, 0);
      const kurangBerkasCount = rows.filter((b) => b.berkasKurangCount > 0).length;
      return {
        kelasName,
        rows,
        sumTagihan,
        sumTerbayar,
        sumSisaBayar,
        sumTabungan,
        sumSisaTabungan,
        kurangBerkasCount,
      };
    });
  }, [rekapRows, scopeMode, groupByClass]);

  const totals = useMemo(() => {
    const sumTagihan = rekapRows.reduce((a, r) => a + r.tagihan, 0);
    const sumTerbayar = rekapRows.reduce((a, r) => a + r.terbayar, 0);
    const sumSisaBayar = rekapRows.reduce((a, r) => a + r.sisaBayar, 0);
    const sumTabungan = rekapRows.reduce((a, r) => a + r.tabungan, 0);
    const sumSisaTabungan = rekapRows.reduce((a, r) => a + r.sisaTabungan, 0);
    const avgKehadiran =
      rekapRows.length > 0
        ? Math.round(
            rekapRows.reduce((a, r) => a + r.kehadiranPct, 0) / rekapRows.length
          )
        : 0;
    const surplusCount = rekapRows.filter((r) => r.sisaTabungan >= 0).length;
    const minusCount = rekapRows.length - surplusCount;
    const kurangBerkasCount = rekapRows.filter((r) => r.berkasKurangCount > 0).length;
    return {
      sumTagihan,
      sumTerbayar,
      sumSisaBayar,
      sumTabungan,
      sumSisaTabungan,
      avgKehadiran,
      surplusCount,
      minusCount,
      kurangBerkasCount,
    };
  }, [rekapRows]);

  const periodeSubtitle = useMemo(() => {
    return formatLaporanHeaderSubtitle({
      tahunAjaran:
        tahunAjaran === 'Semua' ? 'Semua Tahun Ajaran' : tahunAjaran,
      semester:
        tahunAjaran === 'Semua'
          ? 'Semua (Ganjil & Genap)'
          : semester === 'Semua'
          ? 'Semua (Ganjil & Genap)'
          : semester,
      periodeLabel:
        periodeMode === 'bulanan'
          ? `Bulanan — ${MONTH_NAMES_ID[monthIdx]}`
          : 'Semester',
    });
  }, [tahunAjaran, semester, periodeMode, monthIdx]);

  const scopeLabel =
    scopeMode === 'per-kelas'
      ? `Kelas ${selectedClass || availableClasses[0] || '-'}`
      : 'Semua Kelas (Keseluruhan)';
  const statusLabel =
    filterStatus === 'Semua' ? 'Semua Status' : `Status: ${filterStatus}`;

  const handlePrintF4 = () => {
    if (rekapRows.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Data Kosong',
        text: 'Tidak ada baris siswa yang ditampilkan untuk dicetak.',
      });
      return;
    }

    let styleEl = document.getElementById(
      'laporan-siswa-dynamic-page-style'
    ) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'laporan-siswa-dynamic-page-style';
      document.head.appendChild(styleEl);
    }

    styleEl.textContent =
      orientation === 'landscape'
        ? `@media print {
            @page { size: 330mm 215mm; margin: 7mm; }
            thead { display: table-header-group; }
            tr { break-inside: avoid; page-break-inside: avoid; }
          }`
        : `@media print {
            @page { size: 215mm 330mm; margin: 7mm; }
            thead { display: table-header-group; }
            tr { break-inside: avoid; page-break-inside: avoid; }
          }`;

    setTimeout(() => {
      window.print();
    }, 120);
  };

  const handleDownloadPdfF4 = async () => {
    if (rekapRows.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Data Kosong',
        text: 'Tidak ada data siswa yang dapat diunduh.',
      });
      return;
    }
    try {
      setIsDownloadingPdf(true);
      const res = await downloadRekapKeuanganTabunganPdf({
        rows: rekapRows,
        scopeMode,
        scopeLabel,
        statusLabel,
        periodeSubtitle,
        pengurusNama: signatoryMeta.pengurusNama,
        pengurusJabatan: signatoryMeta.pengurusJabatan,
        tempatCetak: signatoryMeta.tempatCetak,
        tanggalCetak: signatoryMeta.tanggalCetak,
        orientation,
        groupByClass: scopeMode === 'semua' && groupByClass,
        fileLabel:
          scopeMode === 'per-kelas'
            ? `${selectedClass}_${filterStatus}`
            : `Semua_Kelas_${filterStatus}`,
      });
      Swal.fire({
        icon: 'success',
        title: 'PDF Rekap Keuangan Diunduh',
        text: `${res.fileName} (${res.pageCount} halaman F4 ${
          orientation === 'landscape' ? 'Landscape' : 'Portrait'
        }) siap dicetak.`,
        timer: 2600,
        showConfirmButton: false,
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mengunduh PDF',
        text: err?.message || 'Terjadi kesalahan saat menyusun PDF Rekap Keuangan.',
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleExportExcel = () => {
    if (rekapRows.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Data Kosong',
        text: 'Tidak ada data siswa untuk diekspor ke Excel.',
      });
      return;
    }

    const excelRows = rekapRows.map((r) => ({
      No: r.no,
      Nopdkt: r.nopdkt,
      'Nama Lengkap': r.namaLengkap,
      Kelas: r.kelas,
      Kehadiran: `${r.kehadiranPct}%`,
      Tagihan: r.tagihan,
      Terbayar: r.terbayar,
      'Sisa Bayar': r.sisaBayar,
      Tabungan: r.tabungan,
      'Sisa Tabungan': r.sisaTabungan,
      'Berkas Kurang': r.berkasKurangLabel,
    }));

    excelRows.push({
      No: '' as any,
      Nopdkt: 'TOTAL',
      'Nama Lengkap': `${rekapRows.length} Siswa`,
      Kelas: scopeMode === 'per-kelas' ? selectedClass : 'Semua Kelas',
      Kehadiran: `Rata² ${totals.avgKehadiran}%`,
      Tagihan: totals.sumTagihan,
      Terbayar: totals.sumTerbayar,
      'Sisa Bayar': totals.sumSisaBayar,
      Tabungan: totals.sumTabungan,
      'Sisa Tabungan': totals.sumSisaTabungan,
      'Berkas Kurang': totals.kurangBerkasCount > 0 ? `${totals.kurangBerkasCount} Siswa Kurang` : 'Lengkap Semua',
    });

    const ws = XLSX.utils.json_to_sheet(excelRows);

    // Embed live Excel formulas in columns H (Sisa Bayar = F - G) and J (Sisa Tabungan = I - H)
    rekapRows.forEach((_, idx) => {
      const excelRowNum = idx + 2; // row 1 is header
      ws[`H${excelRowNum}`] = {
        t: 'n',
        v: rekapRows[idx].sisaBayar,
        f: `F${excelRowNum}-G${excelRowNum}`,
      };
      ws[`J${excelRowNum}`] = {
        t: 'n',
        v: rekapRows[idx].sisaTabungan,
        f: `I${excelRowNum}-H${excelRowNum}`,
      };
    });

    const totalRowNum = rekapRows.length + 2;
    const lastDataRowNum = rekapRows.length + 1;
    ws[`F${totalRowNum}`] = { t: 'n', v: totals.sumTagihan, f: `SUM(F2:F${lastDataRowNum})` };
    ws[`G${totalRowNum}`] = { t: 'n', v: totals.sumTerbayar, f: `SUM(G2:G${lastDataRowNum})` };
    ws[`H${totalRowNum}`] = { t: 'n', v: totals.sumSisaBayar, f: `F${totalRowNum}-G${totalRowNum}` };
    ws[`I${totalRowNum}`] = { t: 'n', v: totals.sumTabungan, f: `SUM(I2:I${lastDataRowNum})` };
    ws[`J${totalRowNum}`] = { t: 'n', v: totals.sumSisaTabungan, f: `I${totalRowNum}-H${totalRowNum}` };

    ws['!cols'] = [
      { wch: 5 },
      { wch: 14 },
      { wch: 30 },
      { wch: 14 },
      { wch: 12 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 18 },
      { wch: 32 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'REKAP_TAGIHAN_TABUNGAN');
    const cleanScope =
      scopeMode === 'per-kelas'
        ? `Kelas_${selectedClass.replace(/[^a-zA-Z0-9_-]+/g, '_')}`
        : 'Semua_Kelas';
    XLSX.writeFile(
      wb,
      `Rekap_Tagihan_Tabungan_${cleanScope}_${filterStatus}_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const renderDataRow = (row: RekapKeuanganRow, displayNo: number) => {
    const attColor = !row.kehadiranHasData
      ? 'text-slate-400'
      : row.kehadiranPct >= 85
      ? 'text-emerald-700'
      : row.kehadiranPct >= 70
      ? 'text-amber-700'
      : 'text-red-700';

    const sisaBayarColor =
      row.sisaBayar > 0
        ? 'text-red-700'
        : row.sisaBayar < 0
        ? 'text-blue-700'
        : 'text-emerald-700';

    const sisaTabunganColor =
      row.sisaTabungan < 0
        ? 'text-red-700 bg-red-50/60'
        : row.sisaTabungan > 0
        ? 'text-teal-800 bg-teal-50/50'
        : 'text-slate-700';

    return (
      <tr
        key={`${row.siswaId}_${row.no}`}
        onClick={() => onOpenStudentReport(row.siswaId)}
        title="Klik untuk membuka Laporan Individual siswa ini"
        className="hover:bg-blue-50/70 transition-colors cursor-pointer border-b border-slate-200 even:bg-slate-50/50 print:even:bg-slate-50"
      >
        <td className="py-1.5 px-1.5 text-center font-bold text-slate-600 tabular-nums border-r border-slate-200">
          {displayNo}
        </td>
        <td className="py-1.5 px-2 text-center font-mono font-bold text-[#0c234d] border-r border-slate-200 whitespace-nowrap">
          {row.nopdkt}
        </td>
        <td className="py-1.5 px-2 border-r border-slate-200">
          <div className="font-bold text-slate-900 leading-snug">
            {row.namaLengkap}
          </div>
        </td>
        <td className="py-1.5 px-1.5 text-center border-r border-slate-200 whitespace-nowrap font-bold text-slate-800">
          {row.kelas}
        </td>
        <td
          className={`py-1.5 px-1.5 text-center font-black tabular-nums border-r border-slate-200 whitespace-nowrap ${attColor}`}
        >
          {row.kehadiranPct}%
        </td>
        <td className="py-1.5 px-2 text-right font-semibold text-slate-800 tabular-nums border-r border-slate-200 whitespace-nowrap">
          {formatRupiah(row.tagihan)}
        </td>
        <td className="py-1.5 px-2 text-right font-semibold text-emerald-700 tabular-nums border-r border-slate-200 whitespace-nowrap">
          {formatRupiah(row.terbayar)}
        </td>
        <td
          className={`py-1.5 px-2 text-right font-bold tabular-nums border-r border-slate-200 whitespace-nowrap ${sisaBayarColor}`}
        >
          {formatRupiah(row.sisaBayar)}
        </td>
        <td className="py-1.5 px-2 text-right font-bold text-purple-800 tabular-nums border-r border-slate-200 whitespace-nowrap">
          {formatRupiah(row.tabungan)}
        </td>
        <td
          className={`py-1.5 px-2 text-right font-black tabular-nums border-r border-slate-200 whitespace-nowrap ${sisaTabunganColor}`}
        >
          {formatRupiah(row.sisaTabungan)}
        </td>
        <td className="py-1.5 px-1.5 text-left">
          {row.berkasKurangCount > 0 ? (
            <div className="text-red-700 font-bold leading-snug">
              <span className="inline-block px-1.5 py-0.5 mr-1 rounded bg-red-100 text-red-800 text-[9px] font-black">
                {row.berkasKurangCount} Kurang
              </span>
              <span className="break-words">{row.berkasKurangLabel}</span>
            </div>
          ) : (
            <div className="text-center">
              <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                Lengkap
              </span>
            </div>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-4 pb-10">
      {/* Control Toolbar */}
      <div className="no-print bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onBackToDirectory}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
            >
              <ArrowLeft size={15} />
              <span>Daftar Siswa</span>
            </button>
            <div>
              <h2 className="text-sm sm:text-base font-black text-[#0c234d] flex items-center gap-2">
                <span>REKAP TAGIHAN, PEMBAYARAN & SISA TABUNGAN</span>
              </h2>
              <p className="text-[11px] font-medium text-slate-500 flex flex-wrap items-center gap-1.5">
                <Calculator size={12} className="text-blue-600" />
                <span>
                  Rumus: <strong>Tagihan − Terbayar = Sisa Bayar</strong> •{' '}
                  <strong>Tabungan − Sisa Bayar = Sisa Tabungan (Tabungan Sekarang)</strong>
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={rekapRows.length === 0}
              className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <FileSpreadsheet size={15} />
              <span>Export Excel</span>
            </button>
            <button
              type="button"
              onClick={handlePrintF4}
              disabled={rekapRows.length === 0}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <Printer size={15} />
              <span>Cetak F4 ({orientation === 'landscape' ? 'Landscape' : 'Portrait'})</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdfF4}
              disabled={isDownloadingPdf || rekapRows.length === 0}
              className="px-4 py-2 bg-[#133878] hover:bg-[#0c234d] disabled:opacity-50 text-white rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <Download size={15} />
              <span>{isDownloadingPdf ? 'Menyusun PDF...' : 'Unduh PDF F4'}</span>
            </button>
          </div>
        </div>

        {/* Scope & Filter Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2">
            <label className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1 mb-1">
              <Layers size={11} />
              <span>Cakupan Rekap</span>
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setScopeMode('semua')}
                className={`px-2.5 py-2 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                  scopeMode === 'semua'
                    ? 'bg-[#133878] text-white border-[#133878] shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Semuanya ({allStudents.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setScopeMode('per-kelas');
                  if (!selectedClass && availableClasses.length > 0) {
                    setSelectedClass(availableClasses[0]);
                  }
                }}
                className={`px-2.5 py-2 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                  scopeMode === 'per-kelas'
                    ? 'bg-[#133878] text-white border-[#133878] shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                Per Kelas
              </button>
            </div>
          </div>

          {scopeMode === 'per-kelas' ? (
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Pilih Kelas
              </label>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="w-full px-2.5 py-2 bg-blue-50 border border-blue-200 rounded-xl text-xs font-extrabold text-[#0c234d]"
              >
                {availableClasses.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
                Pencarian Cepat
              </label>
              <div className="relative">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Nama / Nopdkt / Kelas..."
                  className="w-full pl-8 pr-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800"
                />
              </div>
            </div>
          )}

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
              Status Siswa
            </label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
            >
              <option value="Semua">Semua Status ({scopedClassStudents.length})</option>
              {statusOptionsWithCounts.map((opt) => (
                <option key={opt.status} value={opt.status}>
                  {opt.status} ({opt.count})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
              Periode Kehadiran
            </label>
            <div className="flex gap-1.5">
              <select
                value={tahunAjaran}
                onChange={(e) => setTahunAjaran(e.target.value)}
                className="flex-1 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
              >
                {availableTa.map((ta) => (
                  <option key={ta} value={ta}>
                    {ta}
                  </option>
                ))}
                <option value="Semua">Semua TA</option>
              </select>
              <select
                value={tahunAjaran === 'Semua' ? 'Semua' : semester}
                disabled={tahunAjaran === 'Semua'}
                onChange={(e) => setSemester(e.target.value as LaporanSemesterType)}
                className="w-24 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 disabled:opacity-60"
              >
                {tahunAjaran === 'Semua' ? (
                  <option value="Semua">Semua</option>
                ) : (
                  <>
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                    <option value="Semua">1 Thn</option>
                  </>
                )}
              </select>
            </div>
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">
              Orientasi Kertas F4
            </label>
            <select
              value={orientation}
              onChange={(e) => setOrientation(e.target.value as RekapF4Orientation)}
              className="w-full px-2.5 py-2 bg-amber-50 border border-amber-200 rounded-xl text-xs font-extrabold text-amber-900"
            >
              <option value="landscape">F4 Landscape (330×215mm)</option>
              <option value="portrait">F4 Portrait (215×330mm)</option>
            </select>
          </div>
        </div>

        {/* Secondary Options */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-600 font-semibold">
            <span className="flex items-center gap-1.5">
              <Filter size={13} className="text-blue-600" />
              <span>Cakupan:</span>
              <strong className="text-slate-900">{scopeLabel}</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span className="flex items-center gap-1.5">
              <Calendar size={13} className="text-emerald-600" />
              <span>{periodeSubtitle}</span>
            </span>
            {periodeMode === 'bulanan' && (
              <select
                value={monthIdx}
                onChange={(e) => setMonthIdx(Number(e.target.value))}
                className="px-2 py-0.5 bg-blue-50 border border-blue-200 rounded-lg text-[11px] font-bold text-blue-900"
              >
                {MONTH_NAMES_ID.map((m, idx) => (
                  <option key={m} value={idx}>
                    {m}
                  </option>
                ))}
              </select>
            )}
            <select
              value={periodeMode}
              onChange={(e) => setPeriodeMode(e.target.value as LaporanPeriodeMode)}
              className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700"
            >
              <option value="semester">Mode Semester</option>
              <option value="bulanan">Mode Bulanan</option>
            </select>
          </div>

          <div className="flex items-center gap-3">
            {scopeMode === 'semua' && (
              <label className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={groupByClass}
                  onChange={(e) => setGroupByClass(e.target.checked)}
                  className="rounded border-slate-300 text-[#133878] focus:ring-[#133878]"
                />
                <span>Kelompokkan per Kelas</span>
              </label>
            )}
            {scopeMode === 'per-kelas' && (
              <div className="relative">
                <Search
                  size={12}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama/Nopdkt..."
                  className="pl-7 pr-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-medium text-slate-800"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-500 uppercase">
            <span>Total Siswa</span>
            <Users size={14} className="text-blue-600" />
          </div>
          <p className="text-lg font-black text-[#0c234d] mt-1 tabular-nums">
            {rekapRows.length}
          </p>
          <p className="text-[10px] font-semibold text-slate-500">
            Rata² Hadir: <strong className="text-emerald-700">{totals.avgKehadiran}%</strong>
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs">
          <div className="text-[10.5px] font-bold text-slate-500 uppercase">
            Total Tagihan
          </div>
          <p className="text-sm sm:text-base font-black text-slate-900 mt-1 tabular-nums">
            {formatRupiah(totals.sumTagihan)}
          </p>
          <p className="text-[10px] font-semibold text-slate-500">Akumulasi tagihan</p>
        </div>

        <div className="bg-white rounded-2xl border border-emerald-200 bg-emerald-50/30 p-3 shadow-xs">
          <div className="text-[10.5px] font-bold text-emerald-700 uppercase">
            Total Terbayar
          </div>
          <p className="text-sm sm:text-base font-black text-emerald-800 mt-1 tabular-nums">
            {formatRupiah(totals.sumTerbayar)}
          </p>
          <p className="text-[10px] font-semibold text-emerald-700">Sudah dibayarkan</p>
        </div>

        <div className="bg-white rounded-2xl border border-red-200 bg-red-50/30 p-3 shadow-xs">
          <div className="text-[10.5px] font-bold text-red-700 uppercase">
            Total Sisa Bayar
          </div>
          <p className="text-sm sm:text-base font-black text-red-700 mt-1 tabular-nums">
            {formatRupiah(totals.sumSisaBayar)}
          </p>
          <p className="text-[10px] font-semibold text-red-600">Tagihan − Terbayar</p>
        </div>

        <div className="bg-white rounded-2xl border border-purple-200 bg-purple-50/30 p-3 shadow-xs">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-purple-700 uppercase">
            <span>Total Tabungan</span>
            <Wallet size={14} className="text-purple-600" />
          </div>
          <p className="text-sm sm:text-base font-black text-purple-900 mt-1 tabular-nums">
            {formatRupiah(totals.sumTabungan)}
          </p>
          <p className="text-[10px] font-semibold text-purple-700">Saldo tabungan awal</p>
        </div>

        <div
          className={`bg-white rounded-2xl border p-3 shadow-xs ${
            totals.sumSisaTabungan < 0
              ? 'border-red-300 bg-red-50/40'
              : 'border-teal-300 bg-teal-50/40'
          }`}
        >
          <div
            className={`text-[10.5px] font-bold uppercase ${
              totals.sumSisaTabungan < 0 ? 'text-red-800' : 'text-teal-800'
            }`}
          >
            Sisa Tabungan
          </div>
          <p
            className={`text-sm sm:text-base font-black mt-1 tabular-nums ${
              totals.sumSisaTabungan < 0 ? 'text-red-700' : 'text-teal-800'
            }`}
          >
            {formatRupiah(totals.sumSisaTabungan)}
          </p>
          <p
            className={`text-[10px] font-semibold ${
              totals.sumSisaTabungan < 0 ? 'text-red-700' : 'text-teal-700'
            }`}
          >
            Tabungan − Sisa Bayar
          </p>
        </div>
      </div>

      {/* Printable F4 Sheet Container */}
      <div className="bg-slate-200/80 print:bg-white p-2 sm:p-5 print:p-0 rounded-2xl overflow-x-auto">
        <div
          className={`mx-auto bg-white text-slate-900 shadow-lg print:shadow-none border border-slate-300 print:border-0 rounded-xl print:rounded-none ${
            orientation === 'landscape'
              ? 'w-[316mm] min-h-[201mm]'
              : 'w-[201mm] min-h-[316mm]'
          } print:w-full print:min-h-0`}
        >
          <div className="p-[6mm] print:p-0 space-y-3">
            {/* Official Letterhead Banner */}
            <div className="bg-gradient-to-r from-[#0b2c70] via-[#133878] to-[#1d4ed8] text-white rounded-xl print:rounded-lg p-3.5 border-b-4 border-[#facc15] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-white p-1 shrink-0 flex items-center justify-center shadow-xs">
                  <img
                    src="/logo-rombel.png"
                    alt="Logo Rombel KTCT Tambora"
                    className="w-full h-full object-contain rounded-full"
                  />
                </div>
                <div className="w-1 h-10 bg-[#facc15] rounded-full shrink-0" />
                <div>
                  <p className="text-[10px] font-bold text-blue-100 uppercase tracking-wider">
                    Rombongan Belajar Karang Taruna Kecamatan Tambora
                  </p>
                  <h1 className="text-base sm:text-lg font-black text-[#fde047] tracking-tight leading-tight">
                    REKAPITULASI TAGIHAN, PEMBAYARAN & SISA TABUNGAN SISWA
                  </h1>
                  <p className="text-[10.5px] font-semibold text-white/95 mt-0.5">
                    Cakupan: <strong>{scopeLabel}</strong> • {statusLabel} • Total:{' '}
                    <strong>{rekapRows.length} Siswa</strong>
                  </p>
                </div>
              </div>

              <div className="text-right space-y-1">
                <p className="text-[11px] font-black tracking-wide uppercase">
                  {scopeMode === 'per-kelas' ? scopeLabel : 'REKAP KEUANGAN'}
                </p>
                <div className="inline-block px-3 py-1 rounded-lg bg-[#facc15] text-[#0b2c70] text-[10px] font-black">
                  {periodeSubtitle}
                </div>
              </div>
            </div>

            {/* 11-Column Rekap Table */}
            <table
              className={`w-full table-fixed border-collapse border border-slate-300 leading-tight ${
                orientation === 'portrait' ? 'text-[8px]' : 'text-[10px]'
              }`}
            >
              <thead>
                <tr
                  className={`bg-[#0b3c8a] text-white uppercase tracking-wide ${
                    orientation === 'portrait' ? 'text-[6.8px]' : 'text-[9px]'
                  }`}
                >
                  <th className="py-2 px-1 text-center font-black border border-blue-800 w-[3%]">
                    No
                  </th>
                  <th className="py-2 px-1 text-center font-black border border-blue-800 w-[7%]">
                    Nopdkt
                  </th>
                  <th className="py-2 px-1.5 text-left font-black border border-blue-800 w-[15.5%]">
                    Nama Lengkap
                  </th>
                  <th className="py-2 px-1 text-center font-black border border-blue-800 w-[7.5%]">
                    Kelas
                  </th>
                  <th className="py-2 px-1 text-center font-black border border-blue-800 w-[6%]">
                    Kehadiran
                  </th>
                  <th className="py-2 px-1.5 text-right font-black border border-blue-800 w-[9.5%]">
                    Tagihan
                  </th>
                  <th className="py-2 px-1.5 text-right font-black border border-blue-800 w-[9.5%]">
                    Terbayar
                  </th>
                  <th className="py-2 px-1.5 text-right font-black border border-blue-800 w-[9.5%]">
                    <div>Sisa Bayar</div>
                    <div className="text-[7px] font-normal text-blue-200 normal-case">
                      (Tagihan - Terbayar)
                    </div>
                  </th>
                  <th className="py-2 px-1.5 text-right font-black border border-blue-800 w-[9.5%]">
                    Tabungan
                  </th>
                  <th className="py-2 px-1.5 text-right font-black border border-blue-800 w-[10%]">
                    <div>Sisa Tabungan</div>
                    <div className="text-[7px] font-normal text-yellow-200 normal-case">
                      (Tabungan Sekarang)
                    </div>
                  </th>
                  <th className="py-2 px-1.5 text-center font-black border border-blue-800 w-[13%]">
                    <div>Berkas Kurang</div>
                    <div className="text-[7px] font-normal text-rose-200 normal-case">
                      (Wajib Belum Ada)
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rekapRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={11}
                      className="py-10 text-center text-slate-500 font-semibold text-xs"
                    >
                      Tidak ada siswa yang sesuai dengan filter cakupan atau status saat ini.
                    </td>
                  </tr>
                ) : groupedSections ? (
                  groupedSections.map((sec) => (
                    <React.Fragment key={sec.kelasName}>
                      <tr className="bg-blue-100/90 border-y border-blue-300 text-[#0c234d]">
                        <td colSpan={11} className="py-1.5 px-2.5 font-black text-[10.5px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              KELAS {sec.kelasName} ({sec.rows.length} Siswa)
                            </span>
                            <span className="text-[10px] font-bold text-blue-900 tabular-nums">
                              Tagihan: {formatRupiah(sec.sumTagihan)} • Terbayar:{' '}
                              {formatRupiah(sec.sumTerbayar)} • Sisa Bayar:{' '}
                              {formatRupiah(sec.sumSisaBayar)} • Tabungan:{' '}
                              {formatRupiah(sec.sumTabungan)} • Sisa Tabungan:{' '}
                              {formatRupiah(sec.sumSisaTabungan)} • Berkas Kurang:{' '}
                              {sec.kurangBerkasCount} Siswa
                            </span>
                          </div>
                        </td>
                      </tr>
                      {sec.rows.map((row, idx) => renderDataRow(row, idx + 1))}
                    </React.Fragment>
                  ))
                ) : (
                  rekapRows.map((row) => renderDataRow(row, row.no))
                )}
              </tbody>
              {rekapRows.length > 0 && (
                <tfoot>
                  <tr className="bg-blue-50 border-t-2 border-blue-600 text-[#0b2c70] font-black text-[10px]">
                    <td className="py-2 px-1.5 text-center border border-slate-300" colSpan={2}>
                      TOTAL
                    </td>
                    <td className="py-2 px-2 border border-slate-300">
                      {rekapRows.length} Siswa
                    </td>
                    <td className="py-2 px-1.5 text-center border border-slate-300">
                      Rata² Hadir
                    </td>
                    <td className="py-2 px-1.5 text-center tabular-nums border border-slate-300">
                      {totals.avgKehadiran}%
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums border border-slate-300 whitespace-nowrap">
                      {formatRupiah(totals.sumTagihan)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-emerald-800 border border-slate-300 whitespace-nowrap">
                      {formatRupiah(totals.sumTerbayar)}
                    </td>
                    <td
                      className={`py-2 px-2 text-right tabular-nums border border-slate-300 whitespace-nowrap ${
                        totals.sumSisaBayar > 0 ? 'text-red-700' : 'text-emerald-800'
                      }`}
                    >
                      {formatRupiah(totals.sumSisaBayar)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums text-purple-900 border border-slate-300 whitespace-nowrap">
                      {formatRupiah(totals.sumTabungan)}
                    </td>
                    <td
                      className={`py-2 px-2 text-right tabular-nums border border-slate-300 whitespace-nowrap ${
                        totals.sumSisaTabungan < 0 ? 'text-red-700' : 'text-teal-800'
                      }`}
                    >
                      {formatRupiah(totals.sumSisaTabungan)}
                    </td>
                    <td
                      className={`py-2 px-1.5 text-center border border-slate-300 ${
                        totals.kurangBerkasCount > 0 ? 'text-red-700' : 'text-emerald-800'
                      }`}
                    >
                      {totals.kurangBerkasCount > 0
                        ? `${totals.kurangBerkasCount} Siswa Kurang`
                        : 'Lengkap Semua'}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>

            {/* Signatory & Summary Footer */}
            <div className="pt-3 flex flex-wrap items-start justify-between gap-4 break-inside-avoid">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[10.5px] text-slate-700 space-y-1 min-w-[290px]">
                <p className="font-black text-[#0b2c70] text-[11px]">
                  RINGKASAN & RUMUS PERHITUNGAN ({scopeLabel})
                </p>
                <p>
                  • Rumus: <strong>Tagihan − Terbayar = Sisa Bayar</strong> &nbsp;|&nbsp;{' '}
                  <strong>Tabungan − Sisa Bayar = Sisa Tabungan (Tabungan Sekarang)</strong>
                </p>
                <p>
                  • Total Tagihan: <strong>{formatRupiah(totals.sumTagihan)}</strong> | Terbayar:{' '}
                  <strong className="text-emerald-700">{formatRupiah(totals.sumTerbayar)}</strong> | Sisa Bayar:{' '}
                  <strong className={totals.sumSisaBayar > 0 ? 'text-red-700' : 'text-emerald-700'}>
                    {formatRupiah(totals.sumSisaBayar)}
                  </strong>
                </p>
                <p>
                  • Total Tabungan: <strong className="text-purple-800">{formatRupiah(totals.sumTabungan)}</strong> | Sisa Tabungan (Tabungan Sekarang):{' '}
                  <strong className={totals.sumSisaTabungan < 0 ? 'text-red-700' : 'text-teal-800'}>
                    {formatRupiah(totals.sumSisaTabungan)}
                  </strong>
                </p>
                <p>
                  • Siswa dengan saldo tabungan mencukupi/lebih:{' '}
                  <strong className="text-emerald-700">{totals.surplusCount} siswa</strong> | Kurang dari sisa bayar:{' '}
                  <strong className="text-red-700">{totals.minusCount} siswa</strong> | Berkas wajib kurang:{' '}
                  <strong className={totals.kurangBerkasCount > 0 ? 'text-red-700' : 'text-emerald-700'}>
                    {totals.kurangBerkasCount} siswa
                  </strong>
                </p>
              </div>

              <div className="text-center min-w-[220px] ml-auto space-y-0.5 text-[10.5px]">
                <p className="text-slate-600">
                  {signatoryMeta.tempatCetak}, {signatoryMeta.tanggalCetak}
                </p>
                <p className="font-extrabold text-slate-900">Mengetahui,</p>
                <p className="font-bold text-slate-800">Pengurus Rombel KTCT Tambora</p>
                <div className="h-12" />
                <div className="border-b border-slate-400 mx-4 pb-0.5 font-black text-[#0b2c70]">
                  {signatoryMeta.pengurusNama || '_______________________'}
                </div>
                <p className="text-[9.5px] font-bold text-slate-500">
                  {signatoryMeta.pengurusJabatan}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
