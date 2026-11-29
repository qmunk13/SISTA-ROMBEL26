import React, { useState, useMemo, useEffect } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import {
  getAllClasses,
  matchClass,
  matchStatusActive,
  formatClassLabel,
  sortStudentsByStatusAndName,
  getStatusPriority,
  triggerPrint,
} from '../../lib/utils';
import { getMapelNamesForClass } from '../../lib/academicSubjects';
import { getSemestersList, getActiveSemester } from '../../lib/semester';
import { exportToExcel } from '../../lib/excel';
import {
  buildRaporSiswaBundle,
  RaporSiswaBundle,
} from '../../lib/raporMerdekaEngine';
import {
  exportBundlesToPdf,
  exportLabelSampulPdf,
  exportPenerimaanRaporPdf,
} from '../../lib/raporMerdekaPdf';
import {
  CoverRaporView,
  GrafikNilaiSiswaView,
  IdentitasRaporView,
  LabelRaporView,
  LegerNilaiView,
  PenerimaanRaporView,
  RaporSemesterView,
} from './rapor/RaporPrintableViews';
import { RaporSetupPanel } from './rapor/RaporSetupPanel';
import {
  FileSpreadsheet,
  Printer,
  BookOpen,
  Layers,
  Calculator,
  Download,
  FileText,
  Award,
  Settings2,
  ClipboardCheck,
  Tag,
  BookMarked,
  Table2,
  BarChart3,
} from 'lucide-react';
import CustomDropdown from '../common/CustomDropdown';

export interface SubjectGradeDetail {
  mapel: string;
  formatif: number | null;
  sts: number | null;
  sas: number | null;
  nilaiAkhir: number | null;
  predikat: 'A' | 'B' | 'C' | 'D' | '-';
  capaianKompetensi: string;
}

type RaporViewMode =
  | 'rapor'
  | 'cover-identitas'
  | 'bundel'
  | 'leger'
  | 'grafik'
  | 'penerimaan-label'
  | 'setup';

export default function RaporAkhirTab() {
  const { students, teachers, settings } = useStore();
  const activeStudents = useMemo(() => {
    return students.filter((s) => matchStatusActive(s?.status));
  }, [students]);

  const classesList = useMemo(() => {
    return getAllClasses(activeStudents);
  }, [activeStudents]);

  const semestersList = useMemo(() => getSemestersList(), []);
  const initialActiveSemester = useMemo(
    () => getActiveSemester(settings.tahunPelajaran),
    [settings.tahunPelajaran]
  );
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>(initialActiveSemester.id);
  const [showDetailedScores, setShowDetailedScores] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<RaporViewMode>('rapor');
  const [includePindahSheet, setIncludePindahSheet] = useState<boolean>(false);
  const [penerimaanSubMode, setPenerimaanSubMode] = useState<'penerimaan' | 'label'>('penerimaan');

  useEffect(() => {
    const active = getActiveSemester(settings.tahunPelajaran);
    if (active && active.id) {
      setSelectedSemesterId(active.id);
    }
    const handleSemChange = (e: any) => {
      if (e.detail?.id) {
        setSelectedSemesterId(e.detail.id);
      }
    };
    window.addEventListener('academic-semester-changed', handleSemChange);
    return () => window.removeEventListener('academic-semester-changed', handleSemChange);
  }, [settings.tahunPelajaran, settings.semester]);

  const currentSemesterObj = useMemo(() => {
    return semestersList.find((s) => s.id === selectedSemesterId) || initialActiveSemester;
  }, [semestersList, selectedSemesterId, initialActiveSemester]);

  const selectedSemester = currentSemesterObj.semesterType;
  const [selectedClass, setSelectedClass] = useState<string>(classesList[0] || '1');
  const [statusFilter, setStatusFilter] = useState<string>('Semua');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [isBatchPrinting, setIsBatchPrinting] = useState(false);
  const [dbRefreshKey, setDbRefreshKey] = useState(0);

  const classMapelList = useMemo(() => {
    return getMapelNamesForClass(selectedClass);
  }, [selectedClass, dbRefreshKey]);

  const classStudents = useMemo(() => {
    if (!activeStudents) return [];
    const filtered = activeStudents.filter((s) => {
      if (!s) return false;
      const isClass =
        selectedClass === 'ALL' || !selectedClass ? true : matchClass(s.class, selectedClass);

      let isStatus = true;
      if (statusFilter !== 'Semua') {
        const priority = getStatusPriority(s.status);
        if (statusFilter === 'Aktif') isStatus = priority === 1;
        else if (statusFilter === 'Tidak Aktif') isStatus = priority === 2;
        else if (statusFilter === 'Belum') isStatus = priority === 3;
        else isStatus = String(s.status || '').toLowerCase().includes(statusFilter.toLowerCase());
      }

      return isClass && isStatus;
    });
    return sortStudentsByStatusAndName(filtered);
  }, [activeStudents, selectedClass, statusFilter]);

  const currentStudent = useMemo(() => {
    return (
      classStudents.find((s) => s.id === selectedStudentId) ||
      classStudents[0] ||
      activeStudents[0]
    );
  }, [classStudents, selectedStudentId, activeStudents]);

  const waliKelas = useMemo(() => {
    return teachers.find((t) => matchClass(t.class, selectedClass)) || teachers[0];
  }, [teachers, selectedClass]);

  const kepsek = useMemo(() => {
    return (
      teachers.find(
        (t) => t.class === 'Kepala Sekolah' || (t.class && t.class.toLowerCase().includes('kepala'))
      ) || {
        name: settings.headmasterName || 'Kepala Sekolah',
        nip: settings.headmasterNip || '-',
      }
    );
  }, [teachers, settings]);

  useEffect(() => {
    const handleUpdate = () => setDbRefreshKey((prev) => prev + 1);
    window.addEventListener('erp-db-updated', handleUpdate);
    window.addEventListener('focus', handleUpdate);
    return () => {
      window.removeEventListener('erp-db-updated', handleUpdate);
      window.removeEventListener('focus', handleUpdate);
    };
  }, []);

  const gradesMap = useMemo(() => {
    return (db.get('nilai_akademik_map') as any) || {};
  }, [dbRefreshKey]);

  const masterNilaiList = useMemo(() => {
    return (db.get('nilai') as any[]) || [];
  }, [dbRefreshKey]);

  const absensiList = useMemo(() => {
    return (db.get('absensi') as any[]) || [];
  }, [dbRefreshKey]);

  const ekskulMembers = useMemo(() => {
    return (db.get('ekskul_members') as any[]) || [];
  }, [dbRefreshKey]);

  const ekskulList = useMemo(() => {
    return (db.get('ekskul_list') as any[]) || [];
  }, [dbRefreshKey]);

  const promotionsList = useMemo(() => {
    return (db.get<any>('academic_promotions') || db.get<any>('kenaikan_kelas') || []) as any[];
  }, [dbRefreshKey]);

  // Build live Rapor bundles using the Kemendikdasmen 2025/2026 engine
  const buildBundleForStudent = (student: any): RaporSiswaBundle => {
    return buildRaporSiswaBundle({
      student,
      semesterObj: currentSemesterObj,
      settings,
      teachers,
      gradesMap,
      masterNilaiList,
      absensiList,
      ekskulMembers,
      ekskulList,
      promotionsList,
    });
  };

  const currentBundle = useMemo(() => {
    if (!currentStudent) return null;
    return buildBundleForStudent(currentStudent);
  }, [
    currentStudent,
    currentSemesterObj,
    settings,
    teachers,
    gradesMap,
    masterNilaiList,
    absensiList,
    ekskulMembers,
    ekskulList,
    promotionsList,
    classMapelList,
    dbRefreshKey,
  ]);

  const classBundles = useMemo(() => {
    return classStudents.map((s) => buildBundleForStudent(s));
  }, [
    classStudents,
    currentSemesterObj,
    settings,
    teachers,
    gradesMap,
    masterNilaiList,
    absensiList,
    ekskulMembers,
    ekskulList,
    promotionsList,
    classMapelList,
    dbRefreshKey,
  ]);

  // Preserve compatibility helper for Excel Leger & Leger PDF
  const getGradesForStudent = (student: any): SubjectGradeDetail[] => {
    const b = buildBundleForStudent(student);
    return b.grades.map((g) => ({
      mapel: g.mapel,
      formatif: g.formatif,
      sts: g.sts,
      sas: g.sas,
      nilaiAkhir: g.nilaiAkhir,
      predikat: g.predikat,
      capaianKompetensi: g.capaianKompetensi,
    }));
  };

  const getStudentAbsence = (student: any) => {
    return buildBundleForStudent(student).absence;
  };

  const handleExportLegerExcel = () => {
    if (classStudents.length === 0) {
      Swal.fire({ icon: 'warning', title: 'Kosong', text: 'Tidak ada siswa pada rombel ini.' });
      return;
    }

    const rows = classStudents.map((s, idx) => {
      const sGrades = getGradesForStudent(s);
      const abs = getStudentAbsence(s);
      const row: any = {
        No: idx + 1,
        'NIS / NISN': `${s.nopdkt || s.nis || '-'} / ${s.nisn || '-'}`,
        'Nama Lengkap': s.name,
        Kelas: formatClassLabel(s.class, true),
        Status: s.status || 'Aktif',
        Semester: selectedSemester,
      };

      let totalNA = 0;
      let gradedCount = 0;

      sGrades.forEach((g) => {
        row[`${g.mapel} (Formatif)`] = g.formatif !== null ? g.formatif : '';
        row[`${g.mapel} (STS)`] = g.sts !== null ? g.sts : '';
        row[`${g.mapel} (SAS)`] = g.sas !== null ? g.sas : '';
        row[`${g.mapel} (NA)`] = g.nilaiAkhir !== null ? g.nilaiAkhir : '';
        row[`${g.mapel} (Predikat)`] = g.predikat;

        if (typeof g.nilaiAkhir === 'number') {
          totalNA += g.nilaiAkhir;
          gradedCount++;
        }
      });

      row['Total Nilai Akhir'] = totalNA;
      row['Rata-Rata Rapor'] = gradedCount > 0 ? (totalNA / gradedCount).toFixed(1) : '-';
      row['Sakit (S)'] = abs.sakit;
      row['Izin (I)'] = abs.izin;
      row['Alpa (A)'] = abs.alpa;

      return row;
    });

    exportToExcel(
      rows,
      `Leger_Rapor_${selectedClass}_${selectedSemester}_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const handleExportSinglePDF = async (pdfMode?: 'rapor' | 'cover-identitas' | 'bundel') => {
    if (!currentBundle) {
      Swal.fire({
        icon: 'warning',
        title: 'Pilih Siswa',
        text: 'Silakan pilih siswa yang akan dicetak rapornya.',
        confirmButtonColor: '#4f46e5',
      });
      return;
    }

    const resolvedMode =
      pdfMode ||
      (viewMode === 'cover-identitas'
        ? 'cover-identitas'
        : viewMode === 'bundel'
        ? 'bundel'
        : 'rapor');

    try {
      Swal.fire({
        title: 'Menyusun PDF Rapor...',
        text: 'Menyiapkan template resmi Kemendikdasmen 2025/2026.',
        allowOutsideClick: false,
        didOpen: () => Swal.showLoading(),
      });

      const safeName = (currentStudent.name || 'Siswa').replace(/[^a-zA-Z0-9]/g, '_');
      const safeClass = String(currentStudent.class || 'Kelas').replace(/[^a-zA-Z0-9]/g, '_');
      const prefix =
        resolvedMode === 'bundel'
          ? 'Bundel_Rapor_Lengkap'
          : resolvedMode === 'cover-identitas'
          ? 'Cover_Identitas_Rapor'
          : 'Rapor_Merdeka';
      const filename = `${prefix}_${safeName}_${safeClass}_${selectedSemester}_${new Date()
        .toISOString()
        .slice(0, 10)}.pdf`;

      await exportBundlesToPdf([currentBundle], resolvedMode, showDetailedScores, filename);
      Swal.close();

      Swal.fire({
        icon: 'success',
        title: 'PDF Rapor Berhasil Diunduh!',
        text: `File PDF: ${filename}`,
        timer: 2000,
        showConfirmButton: false,
      });
    } catch (err: any) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Membuat PDF',
        text: err?.message || 'Terjadi kesalahan saat meng-export PDF rapor.',
        confirmButtonColor: '#ef4444',
      });
    }
  };

  const handleExportBatchPDF = async (pdfMode?: 'rapor' | 'cover-identitas' | 'bundel') => {
    if (classBundles.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Tidak Ada Siswa',
        text: 'Tidak ada data siswa pada rombel terpilih.',
        confirmButtonColor: '#4f46e5',
      });
      return;
    }

    const resolvedMode =
      pdfMode ||
      (viewMode === 'cover-identitas'
        ? 'cover-identitas'
        : viewMode === 'bundel'
        ? 'bundel'
        : 'rapor');

    try {
      Swal.fire({
        title: 'Menyiapkan PDF 1 Kelas...',
        text: `Memproses ${classBundles.length} dokumen siswa siap cetak.`,
        allowOutsideClick: false,
        didOpen: () => Swal.showLoading(),
      });

      const safeClass = String(selectedClass || 'Semua').replace(/[^a-zA-Z0-9]/g, '_');
      const prefix =
        resolvedMode === 'bundel'
          ? 'Bundel_Rapor_Lengkap'
          : resolvedMode === 'cover-identitas'
          ? 'Cover_Identitas'
          : 'Rapor_Lengkap';
      const filename = `${prefix}_Kelas_${safeClass}_${selectedSemester}_${classBundles.length}_Siswa.pdf`;

      await exportBundlesToPdf(classBundles, resolvedMode, showDetailedScores, filename);
      Swal.close();

      Swal.fire({
        icon: 'success',
        title: 'PDF 1 Kelas Selesai Diunduh!',
        text: `Berhasil meng-export ${classBundles.length} siswa ke dalam satu dokumen PDF.`,
        confirmButtonColor: '#4f46e5',
      });
    } catch (err: any) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Membuat PDF',
        text: err?.message || 'Terjadi kesalahan saat meng-export batch PDF.',
        confirmButtonColor: '#ef4444',
      });
    }
  };

  const handleExportLegerPDF = () => {
    if (classStudents.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Tidak Ada Siswa',
        text: 'Tidak ada data siswa pada rombel terpilih untuk dibuatkan Leger.',
        confirmButtonColor: '#4f46e5',
      });
      return;
    }

    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 12;
      const usableWidth = pageWidth - margin * 2;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(
        String(settings.schoolName || 'SISTEM INFORMASI AKADEMIK ERP').toUpperCase(),
        pageWidth / 2,
        11,
        { align: 'center' }
      );

      doc.setFontSize(12);
      doc.setTextColor(67, 56, 202);
      doc.text(
        'LEGER REKAPITULASI NILAI AKADEMIK PESERTA DIDIK (KURIKULUM MERDEKA)',
        pageWidth / 2,
        16.5,
        { align: 'center' }
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(
        `Kelas: ${formatClassLabel(selectedClass, true)} | Semester: ${
          currentSemesterObj.name
        } | Tahun Pelajaran: ${currentSemesterObj.tahunPelajaran} | Dicetak: ${new Date().toLocaleDateString(
          'id-ID',
          { day: 'numeric', month: 'long', year: 'numeric' }
        )}`,
        pageWidth / 2,
        21.5,
        { align: 'center' }
      );

      doc.setDrawColor(67, 56, 202);
      doc.setLineWidth(0.6);
      doc.line(margin, 24, pageWidth - margin, 24);

      const mapelShort = classMapelList.map((m) => (m.length > 12 ? m.slice(0, 10) + '..' : m));
      const headRow = [
        'No',
        'NISN',
        'Nama Siswa',
        'JK',
        ...mapelShort,
        'Total',
        'Rata2',
        'Rank',
        'S',
        'I',
        'A',
      ];

      const studentMetrics = classStudents.map((s) => {
        const sGrades = getGradesForStudent(s);
        let totalNA = 0;
        let count = 0;
        const scores: (number | string)[] = [];

        classMapelList.forEach((m) => {
          const g = sGrades.find((x) => x.mapel === m);
          if (g && g.nilaiAkhir !== null) {
            totalNA += g.nilaiAkhir;
            count++;
            scores.push(g.nilaiAkhir);
          } else {
            scores.push('-');
          }
        });

        const rata = count > 0 ? parseFloat((totalNA / count).toFixed(1)) : 0;
        const abs = getStudentAbsence(s);

        return {
          student: s,
          scores,
          totalNA,
          rata,
          abs,
        };
      });

      const sortedByAvg = [...studentMetrics].sort((a, b) => b.rata - a.rata);
      const rankMap = new Map<string, number>();
      sortedByAvg.forEach((item, rIdx) => {
        rankMap.set(item.student.id, rIdx + 1);
      });

      const bodyRows = studentMetrics.map((item, idx) => {
        return [
          idx + 1,
          item.student.nisn || item.student.nopdkt || item.student.nis || '-',
          item.student.name,
          item.student.gender || item.student.jenisKelamin || 'L',
          ...item.scores,
          item.totalNA > 0 ? item.totalNA : '-',
          item.rata > 0 ? item.rata.toFixed(1) : '-',
          rankMap.get(item.student.id) || '-',
          item.abs.sakit,
          item.abs.izin,
          item.abs.alpa,
        ];
      });

      autoTable(doc, {
        startY: 26.5,
        margin: { left: margin, right: margin },
        head: [headRow],
        body: bodyRows,
        theme: 'grid',
        headStyles: {
          fillColor: [30, 41, 59],
          textColor: 255,
          fontSize: 7,
          fontStyle: 'bold',
          halign: 'center',
        },
        styles: {
          fontSize: 6.5,
          cellPadding: 1.5,
          valign: 'middle',
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 8 },
          1: { halign: 'center', cellWidth: 22 },
          2: { fontStyle: 'bold', cellWidth: 44 },
          3: { halign: 'center', cellWidth: 8 },
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
      });

      let currentY = (doc as any).lastAutoTable.finalY + 6;
      if (currentY + 28 > 198) {
        doc.addPage();
        currentY = 16;
      }

      const halfWidth = usableWidth / 2;
      const todayStr = `${settings?.kota || settings?.city || 'Jakarta'}, ${new Date().toLocaleDateString(
        'id-ID',
        { day: 'numeric', month: 'long', year: 'numeric' }
      )}`;

      doc.setFontSize(7.5);
      doc.setTextColor(51, 65, 85);
      doc.text('Mengetahui,', margin + halfWidth / 2, currentY, { align: 'center' });
      doc.text('Kepala Sekolah', margin + halfWidth / 2, currentY + 3.5, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        kepsek?.name || settings.headmasterName || 'Kepala Sekolah',
        margin + halfWidth / 2,
        currentY + 17,
        { align: 'center' }
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.text(
        `NIP. ${kepsek?.nip || settings.headmasterNip || '-'}`,
        margin + halfWidth / 2,
        currentY + 20,
        { align: 'center' }
      );

      const rightCenterX = margin + halfWidth + halfWidth / 2;
      doc.setFontSize(7.5);
      doc.setTextColor(51, 65, 85);
      doc.text(todayStr, rightCenterX, currentY, { align: 'center' });
      doc.text(`Wali ${formatClassLabel(selectedClass, true)}`, rightCenterX, currentY + 3.5, {
        align: 'center',
      });
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(waliKelas?.name || 'Wali Kelas', rightCenterX, currentY + 17, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.text(`NIP. ${waliKelas?.nip || '-'}`, rightCenterX, currentY + 20, { align: 'center' });

      const safeClass = String(selectedClass || 'Semua').replace(/[^a-zA-Z0-9]/g, '_');
      const filename = `Leger_Nilai_Kelas_${safeClass}_${selectedSemester}_${new Date()
        .toISOString()
        .slice(0, 10)}.pdf`;

      doc.save(filename);

      Swal.fire({
        icon: 'success',
        title: 'Leger Nilai PDF Selesai Diunduh!',
        text: `File: ${filename}`,
        timer: 2000,
        showConfirmButton: false,
      });
    } catch (err: any) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Membuat Leger PDF',
        text: err?.message || 'Terjadi kesalahan saat meng-export Leger PDF.',
        confirmButtonColor: '#ef4444',
      });
    }
  };

  const handleExportPenerimaanOrLabelPdf = () => {
    if (classBundles.length === 0) return;
    const safeClass = String(selectedClass || 'Semua').replace(/[^a-zA-Z0-9]/g, '_');
    if (penerimaanSubMode === 'penerimaan') {
      exportPenerimaanRaporPdf(
        classBundles,
        formatClassLabel(selectedClass, true),
        currentSemesterObj.name,
        currentSemesterObj.tahunPelajaran,
        `Daftar_Penerimaan_Rapor_${safeClass}_${selectedSemester}.pdf`
      );
    } else {
      exportLabelSampulPdf(classBundles, `Label_Sampul_Rapor_${safeClass}.pdf`);
    }
  };

  const handlePrintSingle = () => {
    if (!currentStudent) {
      Swal.fire({
        icon: 'warning',
        title: 'Pilih Siswa',
        text: 'Silakan pilih peserta didik yang akan dicetak rapornya.',
      });
      return;
    }
    setIsBatchPrinting(false);
    setTimeout(() => {
      triggerPrint();
    }, 100);
  };

  const handlePrintBatch = () => {
    if (classStudents.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Kosong',
        text: 'Tidak ada siswa pada rombel terpilih untuk dicetak.',
      });
      return;
    }
    setIsBatchPrinting(true);
    setTimeout(() => {
      triggerPrint();
      const cleanup = () => {
        setIsBatchPrinting(false);
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      setTimeout(cleanup, 8000);
    }, 150);
  };

  const renderBundleByViewMode = (bundle: RaporSiswaBundle) => {
    if (viewMode === 'cover-identitas') {
      return (
        <div key={bundle.student?.id} className="space-y-8 print:space-y-0">
          <CoverRaporView bundle={bundle} />
          <IdentitasRaporView bundle={bundle} includePindahSheet={includePindahSheet} />
        </div>
      );
    }
    if (viewMode === 'bundel') {
      return (
        <div key={bundle.student?.id} className="space-y-8 print:space-y-0">
          <CoverRaporView bundle={bundle} />
          <IdentitasRaporView bundle={bundle} includePindahSheet={includePindahSheet} />
          <RaporSemesterView bundle={bundle} showDetailedScores={showDetailedScores} />
        </div>
      );
    }
    return <RaporSemesterView key={bundle.student?.id} bundle={bundle} showDetailedScores={showDetailedScores} />;
  };

  return (
    <div
      id="printable-area"
      className="printable-container space-y-5 max-w-5xl mx-auto print:max-w-none print:w-full print:p-0 print:m-0 print:bg-white text-slate-900"
    >
      {/* Control Banner */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4 no-print">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold border border-indigo-100">
              <Award size={22} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-black text-slate-900">
                  E-Rapor Murid (Kurikulum Merdeka 2025/2026)
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold flex items-center gap-1">
                  <Calculator size={10} /> Standar Kemendikdasmen + 8 DPL
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Cover, Identitas 1–18, Rapor Sem 1 &amp; 2 (Wajib/Pilihan/Mulok + Kokurikuler 8 DPL), Leger, Daftar Penerimaan &amp; Label.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {(viewMode === 'rapor' || viewMode === 'bundel') && (
              <button
                onClick={() => setShowDetailedScores(!showDetailedScores)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition border ${
                  showDetailedScores
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
                title="Tampilkan kolom Formatif, STS, dan SAS di samping Nilai Akhir"
              >
                <Layers size={14} />
                <span>{showDetailedScores ? 'Rincian Fmt/STS/SAS: Ya' : 'Format Resmi (4 Kolom)'}</span>
              </button>
            )}

            {(viewMode === 'cover-identitas' || viewMode === 'bundel') && (
              <button
                onClick={() => setIncludePindahSheet(!includePindahSheet)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition border ${
                  includePindahSheet
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <BookOpen size={14} />
                <span>{includePindahSheet ? 'Lembar Mutasi: Ya' : 'Tanpa Lembar Mutasi'}</span>
              </button>
            )}

            {viewMode === 'penerimaan-label' ? (
              <button
                onClick={handleExportPenerimaanOrLabelPdf}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl text-xs transition active:scale-95 shadow-sm shadow-indigo-300"
              >
                <Download size={15} />
                <span>
                  {penerimaanSubMode === 'penerimaan'
                    ? 'Unduh Daftar Penerimaan PDF'
                    : 'Unduh Label Sampul PDF'}
                </span>
              </button>
            ) : viewMode === 'leger' ? (
              <>
                <button
                  onClick={handleExportLegerPDF}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs transition active:scale-95 shadow-xs"
                >
                  <FileText size={15} />
                  <span>Unduh Leger PDF</span>
                </button>
                <button
                  onClick={handleExportLegerExcel}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition active:scale-95 shadow-xs"
                >
                  <FileSpreadsheet size={15} />
                  <span>Ekspor Excel</span>
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => handleExportSinglePDF()}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-xl text-xs transition active:scale-95 whitespace-nowrap shadow-sm shadow-indigo-300"
                >
                  <Download size={15} />
                  <span>Unduh PDF Siswa</span>
                </button>

                <button
                  onClick={() => handleExportBatchPDF()}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-violet-700 hover:bg-violet-800 text-white font-bold rounded-xl text-xs transition active:scale-95 whitespace-nowrap shadow-xs"
                >
                  <Download size={15} />
                  <span>Unduh 1 Kelas ({classStudents.length})</span>
                </button>

                <button
                  onClick={handlePrintSingle}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded-xl text-xs border border-slate-300 transition active:scale-95 whitespace-nowrap"
                >
                  <Printer size={15} />
                  <span>Print</span>
                </button>

                <button
                  onClick={handlePrintBatch}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold rounded-xl text-xs border border-slate-200 transition active:scale-95 whitespace-nowrap"
                  title="Print seluruh siswa 1 rombel sekaligus lewat browser"
                >
                  <Printer size={15} />
                  <span>Print 1 Kelas</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Mode Switcher Tabs matching E-Rapor Kemendikdasmen Sheet Menu */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
          {[
            { id: 'rapor', label: `Rapor Semester (${selectedSemester})`, icon: BookOpen },
            { id: 'cover-identitas', label: 'Cover & Identitas (1–18)', icon: BookMarked },
            { id: 'bundel', label: 'Bundel Rapor Lengkap', icon: Layers },
            { id: 'leger', label: 'Leger Nilai Kelas', icon: Table2 },
            { id: 'grafik', label: 'Grafik Nilai Siswa', icon: BarChart3 },
            { id: 'penerimaan-label', label: 'Penerimaan & Label Sampul', icon: ClipboardCheck },
            { id: 'setup', label: 'Setup TP, KKTP & Identitas', icon: Settings2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setViewMode(tab.id as RaporViewMode)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <CustomDropdown
            id="rapor-select-semester"
            label="Semester & Tahun Ajaran"
            value={selectedSemesterId}
            onChange={(val) => setSelectedSemesterId(val)}
            options={semestersList.map((s) => ({
              value: s.id,
              label: `${s.name} (${s.tahunPelajaran})`,
              badge: s.isActive ? '★ Aktif' : undefined,
            }))}
            placeholder="Pilih Semester..."
          />

          <CustomDropdown
            id="rapor-select-class"
            label="Pilih Kelas / Rombel"
            value={selectedClass}
            onChange={(val) => {
              setSelectedClass(val);
              setSelectedStudentId('');
            }}
            options={[
              { value: 'ALL', label: '★ Semua Kelas / Rombel' },
              ...classesList.map((c) => {
                const count = activeStudents.filter((s) => matchClass(s.class, c)).length;
                return {
                  value: c,
                  label: formatClassLabel(c, true),
                  badge: `${count} Siswa`,
                };
              }),
            ]}
            placeholder="Pilih Kelas..."
            searchable={classesList.length > 5}
          />

          <CustomDropdown
            id="rapor-select-status"
            label="Status Keaktifan Siswa"
            value={statusFilter}
            onChange={(val) => setStatusFilter(val)}
            options={[
              { value: 'Semua', label: `Semua Siswa Terdaftar (${activeStudents.length})` },
              { value: 'Aktif', label: '1. Aktif (SISWA Aktif)' },
              { value: 'Tidak Aktif', label: '2. Tidak Aktif (Jarang Masuk)' },
              { value: 'Belum', label: '3. Belum (Non-Dapodik)' },
            ]}
            placeholder="Pilih Status..."
          />

          <CustomDropdown
            id="rapor-select-student"
            label="Pilih Peserta Didik"
            value={currentStudent?.id || ''}
            onChange={(val) => setSelectedStudentId(val)}
            options={classStudents.map((s) => ({
              value: s.id,
              label: s.name,
              badge: s.nisn ? `NISN: ${s.nisn}` : undefined,
            }))}
            placeholder="Pilih Siswa..."
            searchable={classStudents.length > 5}
          />
        </div>
      </div>

      {/* Main Content Area */}
      {viewMode === 'setup' ? (
        <RaporSetupPanel
          settings={settings}
          teachers={teachers}
          selectedClass={selectedClass}
          selectedSemester={selectedSemester}
          classMapelList={classMapelList}
          classStudents={classStudents}
          currentStudent={currentStudent}
        />
      ) : viewMode === 'leger' ? (
        <div className="space-y-4">
          <LegerNilaiView
            bundles={classBundles}
            mapelList={
              selectedClass === 'ALL'
                ? Array.from(new Set(classBundles.flatMap((b) => b.grades.map((g) => g.mapel))))
                : classMapelList
            }
            classLabel={formatClassLabel(selectedClass, true)}
            semesterLabel={currentSemesterObj.name}
            tahunPelajaran={currentSemesterObj.tahunPelajaran}
          />
        </div>
      ) : viewMode === 'grafik' ? (
        <div id="printable-area" className="printable-container space-y-4">
          {currentBundle ? (
            <GrafikNilaiSiswaView
              bundle={currentBundle}
              semesterLabel={currentSemesterObj.name}
              tahunPelajaran={currentSemesterObj.tahunPelajaran}
            />
          ) : (
            <div className="p-12 bg-white rounded-3xl border border-slate-200 text-center text-slate-400">
              <p>Tidak ada data siswa pada filter ini.</p>
            </div>
          )}
        </div>
      ) : viewMode === 'penerimaan-label' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-white p-3.5 rounded-2xl border border-slate-200 no-print">
            <div className="flex gap-2">
              <button
                onClick={() => setPenerimaanSubMode('penerimaan')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  penerimaanSubMode === 'penerimaan'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <ClipboardCheck size={14} />
                <span>Daftar Penerimaan Rapor</span>
              </button>
              <button
                onClick={() => setPenerimaanSubMode('label')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  penerimaanSubMode === 'label'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Tag size={14} />
                <span>Label Sampul Rapor</span>
              </button>
            </div>
            <button
              onClick={handlePrintSingle}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 border border-slate-300"
            >
              <Printer size={14} />
              <span>Print Halaman Ini</span>
            </button>
          </div>

          {penerimaanSubMode === 'penerimaan' ? (
            <PenerimaanRaporView
              bundles={classBundles}
              classLabel={formatClassLabel(selectedClass, true)}
              semesterLabel={currentSemesterObj.name}
              tahunPelajaran={currentSemesterObj.tahunPelajaran}
            />
          ) : (
            <LabelRaporView bundles={classBundles} />
          )}
        </div>
      ) : (
        <div id="printable-area" className="printable-container printable-document print:w-full print:p-0 print:m-0">
          {isBatchPrinting ? (
            <div className="space-y-8 print:space-y-0">
              {classBundles.map((b) => renderBundleByViewMode(b))}
            </div>
          ) : currentBundle ? (
            renderBundleByViewMode(currentBundle)
          ) : (
            <div className="p-12 bg-white rounded-3xl border border-slate-200 text-center text-slate-400 no-print">
              <p>Tidak ada data siswa pada filter ini.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
