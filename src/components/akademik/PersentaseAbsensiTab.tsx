import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { 
  matchClass, matchStatusActive, getActiveClasses, getAllClasses, 
  formatClassLabel, sortStudentsByStatusAndName, getStatusPriority, triggerPrint,
  getTodayDateString, getLocalDateString, standardizeDate
} from '../../lib/utils';
import { exportToExcel } from '../../lib/excel';
import { 
  Percent, Calendar, Users, Filter, Search, Download, Printer,
  TrendingUp, Award, AlertTriangle, CheckCircle2, XCircle, 
  Clock, HeartPulse, FileSpreadsheet, Send, ChevronRight,
  Eye, RefreshCw, BarChart3, PieChart as PieChartIcon, ArrowUpDown,
  Sparkles, CalendarRange, Info, X, CalendarCheck, CheckSquare, SlidersHorizontal,
  Briefcase, Sun, Moon, Save, RotateCcw, BookmarkCheck, Check
} from 'lucide-react';
import Swal from 'sweetalert2';
import {
  ACADEMIC_YEAR_MONTHS,
  calculateClassAttendanceAverage,
  calculateSmartPercentage,
  calculateStudentKbmAttendance,
  deduplicateStudentDailyLogs,
  DEFAULT_MONTHLY_EFFECTIVE_DAYS,
  getAttendancePredicate,
  getEffectiveDaysForDateRange,
  getSavedKbmMonthlyReference,
  getSavedMonthlyEffectiveDays,
  isStudentAttendanceMatch,
  KbmMonthlyReferenceData,
  resolveStudentActiveStartDate,
  saveGlobalKbmEffectiveDaysAndDates,
  SEMESTER_GANJIL_MONTHS,
  SEMESTER_GENAP_MONTHS,
} from '../../lib/attendanceKbmEngine';
import { autoSyncEngine } from '../../data/autoSyncEngine';
import { 
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, 
  Tooltip, Legend, CartesianGrid, PieChart, Pie, Cell, AreaChart, Area 
} from 'recharts';
import StudentPhoto, { resolveStudentPhoto } from './StudentPhoto';
import CetakPersentaseModal, { getJenjangInfo, getCleanClassDisplay } from './CetakPersentaseModal';
import CustomDropdown from '../common/CustomDropdown';
import { getStudentEffectiveGroup } from './VerifikasiKerjaModal';

export interface StudentAttendanceStat {
  studentId: string;
  nisn: string;
  nis: string;
  name: string;
  status?: string;
  photo?: string;
  class: string;
  gender: string;
  parentPhone: string;
  totalDays: number;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  terlambat: number;
  percentage: number;
  standardPercentage?: number;
  smartPercentage?: number;
  monthlyPercentage?: number;
  semesterPercentage?: number;
  semesterGanjilPercentage?: number;
  semesterGenapPercentage?: number;
  yearlyPercentage?: number;
  monthlyBreakdown?: Array<{
    monthIdx: number;
    monthName: string;
    semester: 'Ganjil' | 'Genap';
    effectiveDays: number;
    hadir: number;
    sakit: number;
    izin: number;
    alpa: number;
    percentage: number;
    predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Perhatian';
  }>;
  predicate: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Perlu Perhatian';
  predicateColor: string;
  dailyRecords: Array<{
    date: string;
    status: 'H' | 'S' | 'I' | 'A' | 'T' | 'Libur' | '-';
    note?: string;
    time?: string;
  }>;
}

export default function PersentaseAbsensiTab() {
  const { students, teachers, settings } = useStore();
  const activeClasses = useMemo(() => getActiveClasses(students), [students]);
  const allClasses = useMemo(() => getAllClasses(students), [students]);

  // View Filter Mode: 'range' (Rentang Tanggal) or 'monthly' (Per Bulan)
  const [filterMode, setFilterMode] = useState<'range' | 'monthly'>('range');

  // Selected Class ('ALL' or specific class like '1A', '2B')
  const [selectedClass, setSelectedClass] = useState<string>(() => {
    return activeClasses.length > 0 ? activeClasses[0] : (allClasses[0] || '1A');
  });

  // Monthly mode states
  const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());

  // Date range mode states (Default: Current month from 1st to today or end of month)
  const [startDate, setStartDate] = useState<string>(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}-01`;
  });

  const [endDate, setEndDate] = useState<string>(() => {
    return getTodayDateString();
  });

  // Data Acuan Resmi 12 Bulan (Hari Efektif KBM & Kehadiran Semua Bulan) - menggunakan DEFAULT_MONTHLY_EFFECTIVE_DAYS SSoT
  const [savedReferenceInfo, setSavedReferenceInfo] = useState<KbmMonthlyReferenceData | null>(() => {
    return getSavedKbmMonthlyReference();
  });
  const [isSavingReference, setIsSavingReference] = useState<boolean>(false);

  // State Hari Efektif KBM per bulan (Disimpan persisten di DB & Server)
  const [monthlyDays, setMonthlyDaysState] = useState<Record<number, number>>(() => {
    return getSavedMonthlyEffectiveDays();
  });

  // State Kehadiran Manual per bulan (%) - TIDAK DIKUNCI, DAPAT DI ISI MANUAL SESUAI INSTRUKSI USER
  const [manualMonthlyKehadiran, setManualMonthlyKehadiranState] = useState<Record<number, number>>(() => {
    const saved = db.getSingle<Record<number, number>>('manual_monthly_kehadiran');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return Object.assign({}, saved as Record<number, number>);
    }
    const ref = getSavedKbmMonthlyReference();
    if (ref && ref.manualMonthlyKehadiran && typeof ref.manualMonthlyKehadiran === 'object') {
      return Object.assign({}, ref.manualMonthlyKehadiran);
    }
    return {};
  });

  const updateMonthKehadiran = (monthIdx: number, val: number) => {
    const cleanVal = Math.max(0, Math.min(100, Math.round(val * 10) / 10));
    const updated = { ...manualMonthlyKehadiran, [monthIdx]: cleanVal };
    setManualMonthlyKehadiranState(updated);
    try {
      db.set('manual_monthly_kehadiran', updated, { silentEvent: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'manual_monthly_kehadiran' } }));
    } catch (e) {}
  };

  const resetMonthKehadiran = (monthIdx: number) => {
    const updated = { ...manualMonthlyKehadiran };
    delete updated[monthIdx];
    setManualMonthlyKehadiranState(updated);
    try {
      db.set('manual_monthly_kehadiran', updated, { silentEvent: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'manual_monthly_kehadiran' } }));
    } catch (e) {}
  };

  // State untuk expand/collapse rincian 12 bulan KBM (Default terbuka agar semua bulan langsung terlihat dan dapat diubah)
  const [showMonthlyBreakdown, setShowMonthlyBreakdown] = useState<boolean>(true);

  // Scope Perhitungan Persentase: 'monthly' (Bulanan) | 'semester' (Semester Aktif) | 'yearly' (1 Tahun Ajaran Penuh)
  const [calculationScope, setCalculationScope] = useState<'monthly' | 'semester' | 'yearly'>('monthly');

  const semesterGanjilDays = useMemo(() => {
    return SEMESTER_GANJIL_MONTHS.reduce((sum, m) => sum + (Number(monthlyDays?.[m]) || 0), 0);
  }, [monthlyDays]);

  const semesterGenapDays = useMemo(() => {
    return SEMESTER_GENAP_MONTHS.reduce((sum, m) => sum + (Number(monthlyDays?.[m]) || 0), 0);
  }, [monthlyDays]);

  const activeSemesterType: 'Ganjil' | 'Genap' = settings.semester === 'Genap' ? 'Genap' : 'Ganjil';
  const semesterEffectiveDays = activeSemesterType === 'Genap' ? semesterGenapDays : semesterGanjilDays;

  // Akumulasi total seluruh hari efektif KBM (terupdate otomatis secara pintar saat bulan diubah)
  const accumulatedEffectiveDays = useMemo(() => {
    return Object.values(monthlyDays || {}).reduce((sum, d) => sum + (Number(d) || 0), 0);
  }, [monthlyDays]);

  // Current Month's Effective Days (strictly from Modul Hari Efektif KBM)
  const currentMonthEffectiveDays = (monthlyDays && monthlyDays[selectedMonth] !== undefined)
    ? (Number(monthlyDays[selectedMonth]) || 0)
    : (DEFAULT_MONTHLY_EFFECTIVE_DAYS[selectedMonth] ?? 0);

  // Manual Effective Days (Aktif dihitung: Sesuai Bulan atau Akumulasi)
  const [manualDays, setManualDaysState] = useState<number>(() => {
    const saved = db.getSingle<number>('kbm_effective_days');
    if (typeof saved === 'number' && saved >= 0) return saved;
    if (Array.isArray(saved) && typeof saved[0] === 'number' && saved[0] >= 0) return saved[0];
    return currentMonthEffectiveDays;
  });

  // Auto-sync manualDays saat selectedMonth berganti pada filterMode bulanan
  useEffect(() => {
    if (filterMode === 'monthly') {
      const monthDays = Number(monthlyDays[selectedMonth] ?? DEFAULT_MONTHLY_EFFECTIVE_DAYS[selectedMonth] ?? 0);
      setManualDaysState(monthDays);
      try {
        db.set('kbm_effective_days', monthDays, { silentEvent: true });
      } catch (e) {}
    }
  }, [selectedMonth, filterMode, monthlyDays]);

  // Update specific month's effective days and recalculate accumulated days automatically
  const updateMonthDays = (monthIdx: number, val: number) => {
    const cleanVal = Math.max(0, Math.min(31, Number.isFinite(val) ? val : 0));
    const updated = { ...monthlyDays, [monthIdx]: cleanVal };
    const newAccum = Object.values(updated).reduce((sum, d) => sum + (Number(d) || 0), 0);
    
    // Pure state updates
    setMonthlyDaysState(updated);
    if (monthIdx === selectedMonth) {
      setManualDaysState(cleanVal);
    }

    try {
      db.set('kbm_effective_days_monthly', updated, { silentEvent: true });
      db.set('kbm_effective_days_accumulated', newAccum, { silentEvent: true });
      if (monthIdx === selectedMonth) {
        db.set('kbm_effective_days', cleanVal, { silentEvent: true });
      }
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days' } }));
      }, 0);
    } catch (e) {}
  };

  // Penambahan / pengurangan massal untuk semua 12 bulan sekaligus (+1 atau -1)
  const adjustAllMonths = (delta: number) => {
    const updated: Record<number, number> = {};
    for (let m = 0; m < 12; m++) {
      const current = monthlyDays[m] !== undefined ? Number(monthlyDays[m]) : (DEFAULT_MONTHLY_EFFECTIVE_DAYS[m] ?? 0);
      updated[m] = Math.max(0, Math.min(31, current + delta));
    }
    const newAccum = Object.values(updated).reduce((sum, d) => sum + (Number(d) || 0), 0);
    
    setMonthlyDaysState(updated);
    setManualDaysState(updated[selectedMonth] ?? 0);

    try {
      db.set('kbm_effective_days_monthly', updated, { silentEvent: true });
      db.set('kbm_effective_days_accumulated', newAccum, { silentEvent: true });
      db.set('kbm_effective_days', updated[selectedMonth] ?? 0, { silentEvent: true });
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days' } }));
      }, 0);
    } catch (e) {}
  };

  // Reset semua 12 bulan ke standar kalender pendidikan
  const resetAllMonthsToStandard = () => {
    const standardDays: Record<number, number> = { ...DEFAULT_MONTHLY_EFFECTIVE_DAYS };
    const newAccum = Object.values(standardDays).reduce((sum, d) => sum + d, 0);

    setMonthlyDaysState(standardDays);
    setManualDaysState(standardDays[selectedMonth] ?? 0);

    try {
      db.set('kbm_effective_days_monthly', standardDays, { silentEvent: true });
      db.set('kbm_effective_days_accumulated', newAccum, { silentEvent: true });
      db.set('kbm_effective_days', standardDays[selectedMonth] ?? 0, { silentEvent: true });
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days' } }));
      }, 0);
    } catch (e) {}
  };

  const setManualDays = (val: number | ((prev: number) => number)) => {
    const nextVal = typeof val === 'function' ? val(manualDays) : val;
    const cleanVal = Math.max(1, Math.min(365, nextVal));
    setManualDaysState(cleanVal);

    if (filterMode === 'monthly') {
      const updated = { ...monthlyDays, [selectedMonth]: cleanVal };
      const newAccum = Object.values(updated).reduce((sum, d) => sum + (Number(d) || 0), 0);
      setMonthlyDaysState(updated);
      try {
        db.set('kbm_effective_days', cleanVal, { silentEvent: true });
        db.set('kbm_effective_days_monthly', updated, { silentEvent: true });
        db.set('kbm_effective_days_accumulated', newAccum, { silentEvent: true });
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days' } }));
        }, 0);
      } catch (e) {}
    } else {
      try {
        db.set('kbm_effective_days', cleanVal, { silentEvent: true });
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days' } }));
        }, 0);
      } catch (e) {}
    }
  };

  // Metode: Permanen menggunakan Logika Pintar (Bobot S/I) sesuai instruksi kurikulum
  const calcMode: 'smart' = 'smart';
  const handleSetCalcMode = (_mode: 'standard' | 'smart') => {};

  const [studentOverrides, setStudentOverrides] = useState<Record<string, { hadir?: number; sakit?: number; izin?: number; alpa?: number }>>({});
  const [isEditingData, setIsEditingData] = useState<boolean>(false);

  // Search & Filter & Sorting
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [predicateFilter, setPredicateFilter] = useState<string>('ALL');
  const [shiftFilter, setShiftFilter] = useState<'Semua' | 'Aktif Bekerja' | 'Tidak Bekerja'>('Semua');
  const [sortBy, setSortBy] = useState<'percentage-desc' | 'percentage-asc' | 'name-asc' | 'alpa-desc' | 'status-first'>('percentage-desc');
  const [ignoreSundays, setIgnoreSundays] = useState<boolean>(false);

  // Modal for Cetak Persentase (Official PDF/PNG and WhatsApp Sharing)
  const [isCetakModalOpen, setIsCetakModalOpen] = useState<boolean>(false);

  // Selected student for detail popup modal
  const [detailStudent, setDetailStudent] = useState<StudentAttendanceStat | null>(null);

  // Refresh trigger on local edits or erp database updates
  const [refreshKey, setRefreshKey] = useState<number>(0);

  useEffect(() => {
    const handleDbUpdate = (e: any) => {
      if (!e.detail?.key || e.detail.key === 'absensi' || e.detail.key === 'perizinan_siswa' || e.detail.key === 'kbm_effective_days' || e.detail.key === 'kbm_effective_days_monthly' || e.detail.key === 'manual_monthly_kehadiran' || e.detail.key === 'kbm_reference_all_months' || e.detail.key === 'settings' || e.detail.key === 'recent_qr_scans') {
        setRefreshKey(prev => prev + 1);
        if (
          e.detail?.key === 'kbm_reference_all_months' ||
          e.detail?.key === 'kbm_effective_days_monthly' ||
          e.detail?.key === 'kbm_effective_days' ||
          e.detail?.key === 'settings'
        ) {
          setMonthlyDaysState(getSavedMonthlyEffectiveDays());
          setSavedReferenceInfo(getSavedKbmMonthlyReference());
        }
      }
    };
    const handleFocus = () => {
      setRefreshKey(prev => prev + 1);
      setMonthlyDaysState(getSavedMonthlyEffectiveDays());
      setSavedReferenceInfo(getSavedKbmMonthlyReference());
    };
    window.addEventListener('erp-db-updated', handleDbUpdate);
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('erp-db-updated', handleDbUpdate);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  // Homeroom teacher (Wali Kelas)
  const waliKelas = useMemo(() => {
    if (selectedClass === 'ALL' || !selectedClass) return null;
    return teachers.find(t => {
      if (!t) return false;
      return matchClass(t.class, selectedClass) || 
             matchClass((t as any).waliKelas, selectedClass) || 
             matchClass((t as any).kelasWali, selectedClass) || 
             matchClass((t as any).rombel, selectedClass);
    });
  }, [teachers, selectedClass]);

  const kepsek = useMemo(() => {
    return teachers.find(t => t && (t.class === 'Kepala Sekolah' || (t.class && String(t.class).toLowerCase().includes('kepala')))) || {
      name: settings.headmasterName || 'Kepala Sekolah',
      nip: settings.headmasterNip || '-'
    };
  }, [teachers, settings]);

  const monthNames = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni", 
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];

  // Helper: Quick preset dates
  const handleApplyPreset = (preset: 'this-month' | 'last-month' | 'last-7' | 'last-30' | 'sem-1' | 'sem-2') => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();

    if (preset === 'this-month') {
      setFilterMode('range');
      setStartDate(`${y}-${String(m + 1).padStart(2, '0')}-01`);
      setEndDate(getTodayDateString());
    } else if (preset === 'last-month') {
      setFilterMode('range');
      const prevM = m === 0 ? 11 : m - 1;
      const prevY = m === 0 ? y - 1 : y;
      const lastDay = new Date(prevY, prevM + 1, 0).getDate();
      setStartDate(`${prevY}-${String(prevM + 1).padStart(2, '0')}-01`);
      setEndDate(`${prevY}-${String(prevM + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'last-7') {
      setFilterMode('range');
      const d7 = new Date();
      d7.setDate(d7.getDate() - 6);
      setStartDate(getLocalDateString(d7));
      setEndDate(getTodayDateString());
    } else if (preset === 'last-30') {
      setFilterMode('range');
      const d30 = new Date();
      d30.setDate(d30.getDate() - 29);
      setStartDate(getLocalDateString(d30));
      setEndDate(getTodayDateString());
    } else if (preset === 'sem-1') {
      setFilterMode('range');
      setStartDate(`${y}-07-01`);
      setEndDate(`${y}-12-31`);
    } else if (preset === 'sem-2') {
      setFilterMode('range');
      setStartDate(`${y}-01-01`);
      setEndDate(`${y}-06-30`);
    }
  };

  // Determine active effective date list based on filter mode
  const effectiveDates = useMemo(() => {
    const dates: string[] = [];
    const allAbsensi = (db.get('absensi') as any[]) || [];
    const datesWithAttendance = new Set<string>();
    allAbsensi.forEach(a => {
      const rawDate = a.date || a.Tanggal || a.tanggal || a.tgl;
      const stdDate = standardizeDate(rawDate) || rawDate;
      if (stdDate) datesWithAttendance.add(stdDate);
      if (rawDate) datesWithAttendance.add(rawDate);
    });

    if (filterMode === 'monthly') {
      const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
      for (let day = 1; day <= daysInMonth; day++) {
        const d = new Date(selectedYear, selectedMonth, day);
        const dayOfWeek = d.getDay(); // 0 is Sunday
        const dateStr = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        // If Sunday, only skip if ignoreSundays is true AND there is no recorded attendance for that Sunday
        if (ignoreSundays && dayOfWeek === 0 && !datesWithAttendance.has(dateStr)) continue;
        dates.push(dateStr);
      }
    } else {
      // Range mode
      if (!startDate || !endDate) return [];
      const [sY, sM, sD] = startDate.split('-').map(Number);
      const [eY, eM, eD] = endDate.split('-').map(Number);
      const start = new Date(sY, sM - 1, sD);
      const end = new Date(eY, eM - 1, eD);

      if (start > end) return [];

      const current = new Date(start);
      while (current <= end) {
        const dayOfWeek = current.getDay();
        const dateStr = getLocalDateString(current);
        if (!ignoreSundays || dayOfWeek !== 0 || datesWithAttendance.has(dateStr)) {
          dates.push(dateStr);
        }
        current.setDate(current.getDate() + 1);
      }
    }

    return dates;
  }, [filterMode, selectedMonth, selectedYear, startDate, endDate, ignoreSundays, refreshKey]);

  // Formatted date label for header/reports (Lengkap tanpa singkatan)
  const rangeDisplayLabel = useMemo(() => {
    if (filterMode === 'monthly') {
      return `Bulan ${monthNames[selectedMonth]} ${selectedYear}`;
    }
    if (!startDate || !endDate) return 'Rentang Tanggal';
    
    const formatIndonesianFullDate = (dateStr: string) => {
      if (!dateStr) return '';
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        const d = parseInt(parts[2], 10);
        const dateObj = new Date(y, m, d);
        return dateObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      }
      return new Date(dateStr).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    };

    const startFormatted = formatIndonesianFullDate(startDate);
    const endFormatted = formatIndonesianFullDate(endDate);
    return `${startFormatted} s/d ${endFormatted}`;
  }, [filterMode, selectedMonth, selectedYear, startDate, endDate]);

  // Filter students based on selected class
  const targetStudents = useMemo(() => {
    if (!students || students.length === 0) return [];
    let list = students.filter(s => s && matchStatusActive(s.status));
    if (selectedClass !== 'ALL') {
      list = list.filter(s => matchClass(s.class, selectedClass));
    }
    return sortStudentsByStatusAndName(list);
  }, [students, selectedClass]);

  // Calculate stats for each student strictly using attendanceKbmEngine Single Source of Truth
  const studentStats = useMemo(() => {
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

    const nameCountMap = new Map<string, number>();
    students.forEach(st => {
      const nm = String(st?.name || '').trim().toLowerCase();
      if (nm) nameCountMap.set(nm, (nameCountMap.get(nm) || 0) + 1);
    });

    const monthlyTaStartYear = selectedMonth >= 6 ? selectedYear : selectedYear - 1;
    const monthlyTaStr = `${monthlyTaStartYear}/${monthlyTaStartYear + 1}`;
    const rangeTaStartYear = startDate ? (parseInt(startDate.slice(5, 7), 10) >= 7 ? parseInt(startDate.slice(0, 4), 10) : parseInt(startDate.slice(0, 4), 10) - 1) : monthlyTaStartYear;
    const rangeTaStr = `${rangeTaStartYear}/${rangeTaStartYear + 1}`;

    const results: StudentAttendanceStat[] = targetStudents.map(student => {
      const nm = String(student?.name || '').trim().toLowerCase();
      const isUniqueName = Boolean(nm) && (nameCountMap.get(nm) || 0) <= 1;

      const stuAbsenLogs = allAbsensi.filter(r => isStudentAttendanceMatch(r, student, isUniqueName));
      const stuPerizinanLogs = allPerizinan.filter(r => isStudentAttendanceMatch(r, student, isUniqueName));

      const kbmResult = calculateStudentKbmAttendance(
        stuAbsenLogs,
        monthlyDays,
        selectedMonth,
        activeSemesterType,
        calculationScope,
        {
          tahunAjaran: filterMode === 'monthly' ? monthlyTaStr : rangeTaStr,
          student,
          perizinanLogs: stuPerizinanLogs
        }
      );

      // Deduplicated daily map for timeline cell rendering and custom range counting
      const dailyMap = deduplicateStudentDailyLogs(stuAbsenLogs, stuPerizinanLogs);
      const dailyRecords: Array<{
        date: string;
        status: 'H' | 'S' | 'I' | 'A' | 'T' | 'Libur' | '-';
        note?: string;
        time?: string;
      }> = [];

      let rawRangeH = 0, rawRangeS = 0, rawRangeI = 0, rawRangeA = 0;
      const rangeLogsByYm = new Map<string, number>();

      if (filterMode === 'range' && startDate && endDate) {
        dailyMap.forEach(({ bucket }, ymd) => {
          if (ymd >= startDate && ymd <= endDate) {
            if (bucket === 'hadir') rawRangeH++;
            else if (bucket === 'sakit') rawRangeS++;
            else if (bucket === 'izin') rawRangeI++;
            else if (bucket === 'alpa') rawRangeA++;
            const ym = ymd.slice(0, 7);
            rangeLogsByYm.set(ym, (rangeLogsByYm.get(ym) || 0) + 1);
          }
        });
      }

      effectiveDates.forEach(dateStr => {
        const stdDateStr = standardizeDate(dateStr) || dateStr;
        const entry = dailyMap.get(stdDateStr);
        if (entry) {
          const recNote = entry.raw?.note || entry.raw?.Keterangan || entry.raw?.keterangan || '';
          const statusLetter: 'H' | 'S' | 'I' | 'A' =
            entry.bucket === 'sakit' ? 'S' :
            entry.bucket === 'izin' ? 'I' :
            entry.bucket === 'alpa' ? 'A' : 'H';
          dailyRecords.push({ date: dateStr, status: statusLetter, note: recNote, time: '' });
        } else {
          dailyRecords.push({ date: dateStr, status: '-', note: 'Belum Diinput' });
        }
      });

      const override = studentOverrides[student.id] || {};
      const hasOverride =
        override.hadir !== undefined ||
        override.sakit !== undefined ||
        override.izin !== undefined ||
        override.alpa !== undefined;

      let activeHadir = filterMode === 'range' ? rawRangeH : kbmResult.hadir;
      let activeSakit = filterMode === 'range' ? rawRangeS : kbmResult.sakit;
      let activeIzin = filterMode === 'range' ? rawRangeI : kbmResult.izin;
      let activeAlpa = filterMode === 'range' ? rawRangeA : kbmResult.alpa;

      if (override.hadir !== undefined) activeHadir = override.hadir;
      if (override.sakit !== undefined) activeSakit = override.sakit;
      if (override.izin !== undefined) activeIzin = override.izin;
      if (override.alpa !== undefined) activeAlpa = override.alpa;

      const evalTaYear = filterMode === 'monthly' ? monthlyTaStartYear : rangeTaStartYear;
      const studentJoinDate = resolveStudentActiveStartDate(student, evalTaYear);

      const activeDays = filterMode === 'range'
        ? getEffectiveDaysForDateRange(startDate, endDate, monthlyDays, studentJoinDate, rangeLogsByYm)
        : kbmResult.effectiveDays;

      const percentage = (filterMode === 'range' || hasOverride)
        ? calculateSmartPercentage(activeHadir, activeSakit, activeIzin, activeDays)
        : kbmResult.percentage;

      const pred = getAttendancePredicate(percentage);

      return {
        studentId: student.id,
        nisn: student.nisn || (student as any).NISN || student.nis || '-',
        nis: student.nis || (student as any).NIS || '-',
        name: student.name,
        status: student.status || 'Aktif',
        photo: resolveStudentPhoto(student),
        class: student.class || selectedClass,
        gender: student.gender || 'L',
        parentPhone: student.parentPhone || student.teleponOrtu || (student as any).noHp || '-',
        totalDays: activeDays,
        hadir: activeHadir,
        sakit: activeSakit,
        izin: activeIzin,
        alpa: activeAlpa,
        terlambat: 0,
        percentage,
        standardPercentage: percentage,
        smartPercentage: percentage,
        monthlyPercentage: kbmResult.monthlyPercentage,
        semesterPercentage: kbmResult.semesterPercentage,
        semesterGanjilPercentage: kbmResult.semesterGanjil.percentage,
        semesterGenapPercentage: kbmResult.semesterGenap.percentage,
        yearlyPercentage: kbmResult.yearlyPercentage,
        monthlyBreakdown: kbmResult.monthlyBreakdown,
        predicate: pred.predicate,
        predicateColor: pred.color,
        dailyRecords
      };
    });

    return results;
  }, [targetStudents, students, effectiveDates, selectedClass, refreshKey, manualDays, studentOverrides, calcMode, calculationScope, selectedMonth, selectedYear, filterMode, startDate, endDate, monthlyDays, activeSemesterType]);

  // Filtered & Sorted student list (Aktif -> Tidak Aktif -> Belum)
  const filteredSortedStudents = useMemo(() => {
    let result = [...studentStats];

    if (shiftFilter !== 'Semua') {
      result = result.filter(s => {
        const origStudent = students.find(st => st.id === s.studentId);
        if (!origStudent) return true;
        const eff = getStudentEffectiveGroup(origStudent);
        return eff.group === shiftFilter;
      });
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(s => 
        s.name.toLowerCase().includes(q) || 
        s.nisn.includes(q) || 
        s.nis.includes(q) ||
        (s.status && s.status.toLowerCase().includes(q))
      );
    }

    if (predicateFilter !== 'ALL') {
      result = result.filter(s => s.predicate === predicateFilter);
    }

    result.sort((a, b) => {
      // 1. Urutkan Sesuai Pilihan Pengguna
      if (sortBy === 'percentage-desc') {
        // Utama: Persentase Paling Tinggi (100% -> 0%)
        if (Math.abs(b.percentage - a.percentage) > 0.001) {
          return b.percentage - a.percentage;
        }
        // Kedua: Jika persentase sama, urutkan Status: Aktif (1) -> Tidak Aktif (2) -> Belum (3)
        const pA = getStatusPriority(a.status);
        const pB = getStatusPriority(b.status);
        if (pA !== pB) {
          return pA - pB;
        }
        // Ketiga: Nama Siswa (A - Z)
        return a.name.localeCompare(b.name, 'id');
      } else if (sortBy === 'status-first') {
        // Utama: Status Aktif (1) -> Tidak Aktif (2) -> Belum (3)
        const pA = getStatusPriority(a.status);
        const pB = getStatusPriority(b.status);
        if (pA !== pB) {
          return pA - pB;
        }
        // Kedua: Persentase Tertinggi
        if (Math.abs(b.percentage - a.percentage) > 0.001) {
          return b.percentage - a.percentage;
        }
        return a.name.localeCompare(b.name, 'id');
      } else if (sortBy === 'percentage-asc') {
        if (Math.abs(a.percentage - b.percentage) > 0.001) {
          return a.percentage - b.percentage;
        }
        const pA = getStatusPriority(a.status);
        const pB = getStatusPriority(b.status);
        if (pA !== pB) {
          return pA - pB;
        }
        return a.name.localeCompare(b.name, 'id');
      } else if (sortBy === 'name-asc') {
        const nameComp = a.name.localeCompare(b.name, 'id');
        if (nameComp !== 0) return nameComp;
        const pA = getStatusPriority(a.status);
        const pB = getStatusPriority(b.status);
        if (pA !== pB) return pA - pB;
        return b.percentage - a.percentage;
      } else if (sortBy === 'alpa-desc') {
        if (b.alpa !== a.alpa) return b.alpa - a.alpa;
        if (Math.abs(b.percentage - a.percentage) > 0.001) return b.percentage - a.percentage;
        const pA = getStatusPriority(a.status);
        const pB = getStatusPriority(b.status);
        if (pA !== pB) return pA - pB;
        return a.name.localeCompare(b.name, 'id');
      }

      return b.percentage - a.percentage || a.name.localeCompare(b.name, 'id');
    });

    return result;
  }, [studentStats, searchQuery, predicateFilter, sortBy, shiftFilter, students]);

  // Overall Class Summary Metrics (Strictly averaged across all students in active report scope)
  const summaryMetrics = useMemo(() => {
    const totalStudents = studentStats.length;
    if (totalStudents === 0) {
      const defaultMonthlyAverages: Record<number, number> = {};
      for (let mi = 0; mi < 12; mi++) defaultMonthlyAverages[mi] = 0;

      const emptyScopeDays = filterMode === 'range'
        ? getEffectiveDaysForDateRange(startDate, endDate, monthlyDays)
        : calculationScope === 'yearly'
        ? accumulatedEffectiveDays
        : calculationScope === 'semester'
        ? semesterEffectiveDays
        : currentMonthEffectiveDays;

      return {
        totalStudents: 0,
        avgPercentage: 0,
        monthlyAvgPercentage: 0,
        semesterAvgPercentage: 0,
        yearlyAvgPercentage: 0,
        semesterGanjilAvg: 0,
        semesterGenapAvg: 0,
        monthlyAverages: defaultMonthlyAverages,
        totalHadir: 0,
        totalSakit: 0,
        totalIzin: 0,
        totalAlpa: 0,
        totalTerlambat: 0,
        perfectStudentsCount: 0,
        warningStudentsCount: 0,
        sangatBaikCount: 0,
        baikCount: 0,
        cukupCount: 0,
        perluPerhatianCount: 0,
        totalEffectiveDays: emptyScopeDays
      };
    }

    const monthlySumPcts: Record<number, number> = {};
    for (let mi = 0; mi < 12; mi++) monthlySumPcts[mi] = 0;

    let totalHadir = 0;
    let totalSakit = 0;
    let totalIzin = 0;
    let totalAlpa = 0;
    let perfectStudentsCount = 0;
    let warningStudentsCount = 0;
    let sangatBaikCount = 0;
    let baikCount = 0;
    let cukupCount = 0;
    let perluPerhatianCount = 0;

    studentStats.forEach(s => {
      s.monthlyBreakdown?.forEach(mb => {
        monthlySumPcts[mb.monthIdx] = (monthlySumPcts[mb.monthIdx] || 0) + mb.percentage;
      });

      totalHadir += s.hadir;
      totalSakit += s.sakit;
      totalIzin += s.izin;
      totalAlpa += s.alpa;
      if (s.percentage === 100) perfectStudentsCount++;
      if (s.predicate === 'Sangat Baik') sangatBaikCount++;
      else if (s.predicate === 'Baik') baikCount++;
      else if (s.predicate === 'Cukup') cukupCount++;
      else perluPerhatianCount++;
      if (s.predicate === 'Perlu Perhatian' || s.alpa >= 3) warningStudentsCount++;
    });

    const monthlyAverages: Record<number, number> = {};
    for (let mi = 0; mi < 12; mi++) {
      if (manualMonthlyKehadiran[mi] !== undefined) {
        monthlyAverages[mi] = manualMonthlyKehadiran[mi];
      } else {
        monthlyAverages[mi] = Math.round((monthlySumPcts[mi] / totalStudents) * 10) / 10;
      }
    }

    // Class average per scope = mean of student percentages for that exact scope
    const monthlyAvgPercentage = calculateClassAttendanceAverage(
      studentStats.map(s => s.monthlyPercentage ?? 0)
    );
    const semesterGanjilAvg = calculateClassAttendanceAverage(
      studentStats.map(s => s.semesterGanjilPercentage ?? 0)
    );
    const semesterGenapAvg = calculateClassAttendanceAverage(
      studentStats.map(s => s.semesterGenapPercentage ?? 0)
    );
    const semesterAvgPercentage = activeSemesterType === 'Genap' ? semesterGenapAvg : semesterGanjilAvg;
    const yearlyAvgPercentage = calculateClassAttendanceAverage(
      studentStats.map(s => s.yearlyPercentage ?? 0)
    );
    const avgPercentage = calculateClassAttendanceAverage(
      studentStats.map(s => s.percentage)
    );

    return {
      totalStudents,
      avgPercentage,
      monthlyAvgPercentage,
      semesterAvgPercentage,
      yearlyAvgPercentage,
      semesterGanjilAvg,
      semesterGenapAvg,
      monthlyAverages,
      totalHadir,
      totalSakit,
      totalIzin,
      totalAlpa,
      totalTerlambat: 0,
      perfectStudentsCount,
      warningStudentsCount,
      sangatBaikCount,
      baikCount,
      cukupCount,
      perluPerhatianCount,
      totalEffectiveDays: Math.max(...studentStats.map(s => s.totalDays))
    };
  }, [studentStats, manualMonthlyKehadiran, activeSemesterType, filterMode, startDate, endDate, monthlyDays, calculationScope, accumulatedEffectiveDays, semesterEffectiveDays, currentMonthEffectiveDays]);

  // Handler for student absence count override (Edit Langsung)
  const handleUpdateStudentOverride = (studentId: string, field: 'hadir' | 'sakit' | 'izin' | 'alpa', delta: number) => {
    setStudentOverrides(prev => {
      const current = prev[studentId] || {};
      const currentVal = current[field] !== undefined 
        ? current[field]! 
        : (studentStats.find(s => s.studentId === studentId)?.[field] || 0);
      const newVal = Math.max(0, currentVal + delta);
      return {
        ...prev,
        [studentId]: {
          ...current,
          [field]: newVal
        }
      };
    });
  };

  const handleSetStudentOverrideDirect = (studentId: string, field: 'hadir' | 'sakit' | 'izin' | 'alpa', val: number) => {
    setStudentOverrides(prev => {
      const current = prev[studentId] || {};
      const newVal = Math.max(0, val);
      return {
        ...prev,
        [studentId]: {
          ...current,
          [field]: newVal
        }
      };
    });
  };

  const handleResetOverrides = () => {
    if (window.confirm('Reset semua editan nilai manual S/I/A kembali ke catatan presensi asli?')) {
      setStudentOverrides({});
    }
  };

  // Chart Data: Status Pie Distribution
  const pieChartData = useMemo(() => {
    const { totalHadir, totalSakit, totalIzin, totalAlpa } = summaryMetrics;
    const total = totalHadir + totalSakit + totalIzin + totalAlpa;
    if (total === 0) return [];

    return [
      { name: 'Hadir (H)', value: totalHadir, color: '#10b981' },
      { name: 'Sakit (S)', value: totalSakit, color: '#f59e0b' },
      { name: 'Izin (I)', value: totalIzin, color: '#3b82f6' },
      { name: 'Alpa (A)', value: totalAlpa, color: '#ef4444' }
    ].filter(d => d.value > 0);
  }, [summaryMetrics]);

  // Chart Data: Predicate Distribution
  const predicateChartData = useMemo(() => {
    const counts = {
      'Sangat Baik (≥95%)': 0,
      'Baik (85-94%)': 0,
      'Cukup (75-84%)': 0,
      'Perlu Perhatian (<75%)': 0
    };

    studentStats.forEach(s => {
      if (s.predicate === 'Sangat Baik') counts['Sangat Baik (≥95%)']++;
      else if (s.predicate === 'Baik') counts['Baik (85-94%)']++;
      else if (s.predicate === 'Cukup') counts['Cukup (75-84%)']++;
      else counts['Perlu Perhatian (<75%)']++;
    });

    return [
      { category: 'Sangat Baik (≥95%)', count: counts['Sangat Baik (≥95%)'], fill: '#10b981' },
      { category: 'Baik (85-94%)', count: counts['Baik (85-94%)'], fill: '#3b82f6' },
      { category: 'Cukup (75-84%)', count: counts['Cukup (75-84%)'], fill: '#f59e0b' },
      { category: 'Perhatian (<75%)', count: counts['Perlu Perhatian (<75%)'], fill: '#ef4444' },
    ];
  }, [studentStats]);

  // Export to Excel
  const handleExportExcel = () => {
    const exportRows = filteredSortedStudents.map((s, idx) => ({
      'No': idx + 1,
      'Status': s.status || 'Aktif',
      'NISN': s.nisn,
      'NIS': s.nis,
      'Nama Siswa': s.name,
      'Kelas': s.class,
      'L/P': s.gender,
      'Hari Efektif': s.totalDays,
      'Hadir (H)': s.hadir,
      'Sakit (S)': s.sakit,
      'Izin (I)': s.izin,
      'Alpa (A)': s.alpa,
      'Persentase Kehadiran (%)': `${s.percentage}%`,
      'Predikat': s.predicate
    }));

    const filename = `Rekap_Persentase_Absensi_${selectedClass}_${filterMode === 'monthly' ? monthNames[selectedMonth] : 'Rentang'}_${new Date().toISOString().slice(0, 10)}`;
    exportToExcel(exportRows, filename);
  };

  // WhatsApp Message Generator
  const handleSendWhatsApp = (stat: StudentAttendanceStat) => {
    let cleanPhone = stat.parentPhone.replace(/[^0-9]/g, '');
    if (cleanPhone.startsWith('0')) cleanPhone = '62' + cleanPhone.slice(1);
    if (!cleanPhone || cleanPhone.length < 8) {
      alert(`Nomor telepon orang tua untuk ${stat.name} belum valid.`);
      return;
    }

    const schoolName = settings.namaSekolah || settings.schoolName || 'Sekolah';
    const jenjang = getJenjangInfo(stat.class, [stat]);
    const message = `Yth. Bapak/Ibu Wali dari *${stat.name}*,

Berikut adalah Laporan Rekapitulasi Presensi & Kehadiran:
🎓 *Jenjang:* ${jenjang.label}
👥 *Kelas / Tingkat:* ${formatClassLabel(stat.class, false)}
📅 *Periode:* ${rangeDisplayLabel}

📊 *Rincian Kehadiran:*
- Hadir: *${stat.hadir} Hari*
- Sakit: *${stat.sakit} Hari*
- Izin: *${stat.izin} Hari*
- Alpa (Tanpa Keterangan): *${stat.alpa} Hari*

📈 *Persentase Kehadiran: ${stat.percentage}% (${stat.predicate})*

Terima kasih atas perhatian dan kerja sama dalam mendampingi kedisiplinan putra/putri kita.
Hormat kami,
Wali Kelas: ${waliKelas?.name || 'Wali Kelas'}
${schoolName}`;

    window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`, '_blank');
  };

  // Cek apakah data saat ini berbeda dengan acuan yang tersimpan
  const isModifiedFromReference = useMemo(() => {
    if (!savedReferenceInfo) return false;
    for (let m = 0; m < 12; m++) {
      const curDay = monthlyDays[m] !== undefined ? monthlyDays[m] : (DEFAULT_MONTHLY_EFFECTIVE_DAYS[m] ?? 0);
      const refDay = savedReferenceInfo.monthlyDays?.[m] !== undefined ? savedReferenceInfo.monthlyDays[m] : (DEFAULT_MONTHLY_EFFECTIVE_DAYS[m] ?? 0);
      if (curDay !== refDay) return true;

      const curKeh = manualMonthlyKehadiran[m] !== undefined ? manualMonthlyKehadiran[m] : (summaryMetrics?.monthlyAverages?.[m] || 0);
      const refKeh = savedReferenceInfo.manualMonthlyKehadiran?.[m] !== undefined ? savedReferenceInfo.manualMonthlyKehadiran[m] : undefined;
      if (refKeh !== undefined && Math.abs(curKeh - refKeh) > 0.01) return true;
    }
    return false;
  }, [savedReferenceInfo, monthlyDays, manualMonthlyKehadiran, summaryMetrics]);

  // Handler: Simpan Daftar Hari Efektif KBM & Kehadiran Semua Bulan Sebagai Acuan Resmi
  const handleSaveAsReference = async () => {
    try {
      setIsSavingReference(true);

      const cleanMonthlyDays: Record<number, number> = {};
      for (let m = 0; m < 12; m++) {
        cleanMonthlyDays[m] = monthlyDays[m] !== undefined ? Number(monthlyDays[m]) : (DEFAULT_MONTHLY_EFFECTIVE_DAYS[m] ?? 0);
      }

      const cleanMonthlyKehadiran: Record<number, number> = {};
      for (let m = 0; m < 12; m++) {
        if (manualMonthlyKehadiran[m] !== undefined) {
          cleanMonthlyKehadiran[m] = manualMonthlyKehadiran[m];
        } else if (summaryMetrics?.monthlyAverages?.[m] !== undefined) {
          cleanMonthlyKehadiran[m] = summaryMetrics.monthlyAverages[m];
        } else {
          cleanMonthlyKehadiran[m] = 0;
        }
      }

      const savedGlobal = await saveGlobalKbmEffectiveDaysAndDates({
        monthIdx: selectedMonth,
        monthlyDays: cleanMonthlyDays,
        manualMonthlyKehadiran: cleanMonthlyKehadiran,
        tahunPelajaran: settings.tahunPelajaran || '2026/2027',
        yearlyAvg: summaryMetrics.yearlyAvgPercentage || 0,
        semesterGanjilAvg: summaryMetrics.semesterGanjilAvg || 0,
        semesterGenapAvg: summaryMetrics.semesterGenapAvg || 0,
        savedBy: 'Tim Kurikulum / Akademik',
        currentSettings: settings,
        onUpdateSettings: (nextSettings) => useStore.getState().setSettings(nextSettings),
      });

      const payload: KbmMonthlyReferenceData = savedGlobal.referenceData;
      setSavedReferenceInfo(payload);

      autoSyncEngine.pushSpecificTables(['SETTING']).catch(() => {});

      Swal.fire({
        icon: 'success',
        title: 'Acuan Berhasil Disimpan!',
        html: `
          <div class="text-left text-xs space-y-2.5 text-slate-700">
            <p class="font-medium text-slate-800">
              Daftar <b>Hari Efektif KBM & Target Kehadiran Semua Bulan</b> telah berhasil disimpan secara permanen sebagai <b>acuan resmi</b> sekolah.
            </p>
            <div class="p-3 bg-gradient-to-br from-indigo-50/90 to-sky-50/90 rounded-2xl border border-indigo-200 text-[11px] space-y-1.5 text-slate-800">
              <div class="flex justify-between border-b border-indigo-100 pb-1">
                <span class="text-slate-500 font-bold">Tahun Pelajaran:</span>
                <span class="font-extrabold text-indigo-900 font-mono">${payload.tahunPelajaran}</span>
              </div>
              <div class="flex justify-between border-b border-indigo-100 pb-1">
                <span class="text-slate-500 font-bold">Total Hari Efektif KBM (12 Bulan):</span>
                <span class="font-extrabold text-emerald-800 font-mono">${payload.totalDays} Hari</span>
              </div>
              <div class="flex justify-between border-b border-indigo-100 pb-1">
                <span class="text-slate-500 font-bold">Semester Ganjil (Juli - Des):</span>
                <span class="font-mono text-slate-800">${payload.semesterGanjilDays} Hari (Rata-rata: ${payload.semesterGanjilAvg}%)</span>
              </div>
              <div class="flex justify-between border-b border-indigo-100 pb-1">
                <span class="text-slate-500 font-bold">Semester Genap (Jan - Jun):</span>
                <span class="font-mono text-slate-800">${payload.semesterGenapDays} Hari (Rata-rata: ${payload.semesterGenapAvg}%)</span>
              </div>
              <div class="flex justify-between border-b border-indigo-100 pb-1">
                <span class="text-slate-500 font-bold">Rata-Rata Kehadiran 1 Tahun:</span>
                <span class="font-extrabold text-indigo-700 font-mono">${payload.yearlyAvg}%</span>
              </div>
              <div class="flex justify-between pt-0.5 text-[10px] text-slate-500">
                <span>Waktu Tersimpan:</span>
                <span class="font-mono text-slate-700">${payload.savedAtLabel}</span>
              </div>
            </div>
            <p class="text-emerald-700 font-bold text-[11px] flex items-center gap-1.5">
              ✓ Data acuan ini tersimpan aman di sistem dan otomatis dijadikan tolak ukur standar perhitungan persentase kehadiran siswa di seluruh portal.
            </p>
          </div>
        `,
        confirmButtonText: 'Selesai & Tetapkan Acuan',
        confirmButtonColor: '#10b981'
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan Acuan',
        text: err?.message || 'Terjadi kesalahan saat menyimpan data acuan.',
        confirmButtonColor: '#ef4444'
      });
    } finally {
      setIsSavingReference(false);
    }
  };

  // Handler: Kembalikan Data ke Acuan yang Tersimpan
  const handleRestoreFromReference = async () => {
    if (!savedReferenceInfo) {
      Swal.fire({
        icon: 'info',
        title: 'Belum Ada Acuan Tersimpan',
        text: 'Silakan atur hari efektif dan kehadiran, lalu klik tombol "Simpan Sebagai Acuan".',
        confirmButtonColor: '#4f46e5'
      });
      return;
    }

    const result = await Swal.fire({
      title: 'Muat Ulang Acuan Tersimpan?',
      html: `
        <div class="text-left text-xs text-slate-600 space-y-2">
          <p>Apakah Anda ingin mengembalikan seluruh daftar hari efektif KBM dan kehadiran 12 bulan ke data acuan yang disimpan pada:</p>
          <p class="font-mono font-bold text-indigo-900 bg-indigo-50 p-2.5 rounded-xl border border-indigo-200">
            ${savedReferenceInfo.savedAtLabel} (Total ${savedReferenceInfo.totalDays} Hari • Rata-rata ${savedReferenceInfo.yearlyAvg}%)
          </p>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Kembalikan ke Acuan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#4f46e5',
      cancelButtonColor: '#94a3b8'
    });

    if (result.isConfirmed) {
      const restoredDays = { ...savedReferenceInfo.monthlyDays };
      const restoredKehadiran = { ...savedReferenceInfo.manualMonthlyKehadiran };

      setMonthlyDaysState(restoredDays);
      setManualMonthlyKehadiranState(restoredKehadiran);
      setManualDaysState(restoredDays[selectedMonth] ?? 0);

      try {
        db.set('kbm_effective_days_monthly', restoredDays, { silentEvent: true });
        db.set('manual_monthly_kehadiran', restoredKehadiran, { silentEvent: true });
        db.set('kbm_effective_days_accumulated', savedReferenceInfo.totalDays, { silentEvent: true });
        db.set('kbm_effective_days', restoredDays[selectedMonth] ?? 0, { silentEvent: true });
        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days' } }));
        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'manual_monthly_kehadiran' } }));
      } catch (e) {}

      Swal.fire({
        icon: 'success',
        title: 'Berhasil Dimuat Ulang!',
        text: 'Data hari efektif KBM dan kehadiran telah dikembalikan ke acuan resmi.',
        timer: 2000,
        showConfirmButton: false
      });
    }
  };

  return (
    <div className="w-full space-y-6">
      {/* Top Banner & Control Center (No-Print) */}
      <div className="bg-gradient-to-br from-indigo-900 via-slate-900 to-slate-950 text-white p-6 sm:p-8 rounded-3xl shadow-xl border border-indigo-800/40 relative overflow-hidden no-print">
        <div className="absolute top-0 right-0 -mt-8 -mr-8 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute bottom-0 left-1/3 -mb-12 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-bold tracking-wide">
              <Percent size={14} className="text-emerald-400" />
              <span>Smart Analytics & Percentage Engine</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center gap-3">
              Persentase & Analisis Kehadiran Siswa
            </h2>
            <p className="text-slate-300 text-xs sm:text-sm max-w-2xl leading-relaxed">
              Pantau persentase kehadiran per-bulan maupun rentang tanggal kustom dengan visualisasi modern, predikat performa siswa, komparasi data, serta cetak laporan resmi.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <button
              onClick={() => setRefreshKey(k => k + 1)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition border border-white/10 cursor-pointer active:scale-95"
            >
              <RefreshCw size={14} />
              <span>Muat Ulang</span>
            </button>
            <button
              onClick={handleExportExcel}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-lg shadow-emerald-950/40 cursor-pointer active:scale-95"
            >
              <Download size={14} />
              <span>Ekspor Excel</span>
            </button>
            <button
              onClick={() => setIsCetakModalOpen(true)}
              className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-black transition shadow-lg shadow-indigo-950/40 cursor-pointer active:scale-95"
            >
              <Printer size={15} />
              <span>Cetak Laporan Resmi (PDF)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filter Control Dashboard (No-Print) */}
      <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-5 no-print">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 border-b border-slate-100 pb-5">
          {/* Class Filter Selector */}
          <div className="flex items-center gap-3 min-w-[240px]">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center flex-shrink-0 font-bold">
              <Users size={18} />
            </div>
            <div className="flex-1">
              <CustomDropdown
                id="persentase-select-class"
                label="Pilih Kelas / Rombel"
                value={selectedClass}
                onChange={(val) => setSelectedClass(val)}
                options={[
                  { value: 'ALL', label: 'Semua Kelas (Akumulasi Sekolah)' },
                  ...allClasses.map(cls => ({
                    value: cls,
                    label: formatClassLabel(cls)
                  }))
                ]}
                placeholder="Pilih Kelas..."
                searchable={allClasses.length > 5}
              />
            </div>
          </div>

          {/* Mode Switcher: Rentang Tanggal vs Bulanan */}
          <div className="flex items-center bg-slate-100 p-1 rounded-2xl border border-slate-200/80">
            <button
              onClick={() => setFilterMode('range')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                filterMode === 'range' 
                  ? 'bg-white text-indigo-900 shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarRange size={14} />
              Rentang Tanggal (Bebas)
            </button>
            <button
              onClick={() => setFilterMode('monthly')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                filterMode === 'monthly' 
                  ? 'bg-white text-indigo-900 shadow-xs' 
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar size={14} />
              Pilihan Bulan (Jan - Des)
            </button>
          </div>
        </div>

        {/* Date Controls & Presets */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          {filterMode === 'range' ? (
            <>
              {/* Start Date */}
              <div className="md:col-span-3">
                <label className="text-[10px] font-black uppercase text-slate-500 mb-1 block">
                  Dari Tanggal:
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              {/* End Date */}
              <div className="md:col-span-3">
                <label className="text-[10px] font-black uppercase text-slate-500 mb-1 block">
                  Sampai Tanggal:
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-2xl border border-slate-200 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              {/* Presets */}
              <div className="md:col-span-6 flex flex-wrap items-center gap-1.5 pt-2 md:pt-4">
                <span className="text-[10px] font-bold text-slate-400 mr-1">Shortcut:</span>
                <button
                  onClick={() => handleApplyPreset('this-month')}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 text-[11px] font-bold transition cursor-pointer"
                >
                  Bulan Ini
                </button>
                <button
                  onClick={() => handleApplyPreset('last-month')}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 text-[11px] font-bold transition cursor-pointer"
                >
                  Bulan Lalu
                </button>
                <button
                  onClick={() => handleApplyPreset('last-7')}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 text-[11px] font-bold transition cursor-pointer"
                >
                  7 Hari Terakhir
                </button>
                <button
                  onClick={() => handleApplyPreset('last-30')}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 text-[11px] font-bold transition cursor-pointer"
                >
                  30 Hari Terakhir
                </button>
                <button
                  onClick={() => handleApplyPreset('sem-1')}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 text-[11px] font-bold transition cursor-pointer"
                >
                  Semester Ganjil
                </button>
                <button
                  onClick={() => handleApplyPreset('sem-2')}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 text-[11px] font-bold transition cursor-pointer"
                >
                  Semester Genap
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Select Month */}
              <div className="md:col-span-4">
                <CustomDropdown
                  id="persentase-select-month"
                  label="Pilih Bulan"
                  value={String(selectedMonth)}
                  onChange={(val) => setSelectedMonth(Number(val))}
                  options={monthNames.map((m, idx) => ({
                    value: String(idx),
                    label: m
                  }))}
                  placeholder="Pilih Bulan..."
                />
              </div>

              {/* Select Year */}
              <div className="md:col-span-3">
                <CustomDropdown
                  id="persentase-select-year"
                  label="Pilih Tahun"
                  value={String(selectedYear)}
                  onChange={(val) => setSelectedYear(Number(val))}
                  options={[2024, 2025, 2026, 2027, 2028].map(y => ({
                    value: String(y),
                    label: String(y)
                  }))}
                  placeholder="Pilih Tahun..."
                />
              </div>

              <div className="md:col-span-5 flex items-center gap-2 pt-2 md:pt-4">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ignoreSundays}
                    onChange={(e) => setIgnoreSundays(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>Abaikan Hari Minggu dalam perhitungan kalender</span>
                </label>
              </div>
            </>
          )}
        </div>

        {/* Dedicated Smart Effective Days Manager: Hari Efektif Perbulan, Akumulasi Semester, Akumulasi Tahun Ajaran */}
        <div className="mt-4 p-4.5 bg-gradient-to-r from-indigo-50/95 via-sky-50/80 to-emerald-50/80 rounded-2xl border border-indigo-200/90 shadow-xs space-y-4">
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white shadow-xs flex items-center gap-1">
                  <Sparkles size={11} /> Logika Pintar Aktif
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-600 text-white shadow-xs">
                  Scope Tampilan: {calculationScope === 'monthly' ? `Bulanan (${monthNames[selectedMonth]})` : calculationScope === 'semester' ? `Semester ${activeSemesterType}` : '1 Tahun Ajaran'}
                </span>
                <h4 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
                  <CalendarCheck size={16} className="text-indigo-600" />
                  Hari Efektif KBM & Akumulasi (Bulanan, Semester, Tahun Ajaran)
                </h4>
              </div>
              <p className="text-[11px] text-slate-600">
                Tiap bulan memiliki hari efektif KBM tersendiri dengan persentase kehadiran bulanan, akumulasi semester (Ganjil & Genap), dan akumulasi tahun ajaran dengan <strong>Logika Pintar (Bobot S/I)</strong> yang tersinkronisasi ke Portal Siswa.
              </p>
            </div>

            {/* Tombol Cetak Persentase */}
            <button
              type="button"
              onClick={() => setIsCetakModalOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white font-black text-xs sm:text-sm shadow-md shadow-indigo-600/30 transition active:scale-95 cursor-pointer ml-auto shrink-0"
              title="Buka Dokumen Resmi Persentase & Bagikan ke WhatsApp"
            >
              <Printer size={16} />
              <span>Cetak Persentase</span>
            </button>
          </div>

          {/* 3 Interactive Scope Cards: Bulanan, Semester, Tahun Ajaran */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1 border-t border-indigo-100">
            {/* 1. Bulanan */}
            <div className={`p-3.5 rounded-2xl border transition-all ${
              calculationScope === 'monthly' 
                ? 'bg-white border-2 border-indigo-500 shadow-md ring-2 ring-indigo-200' 
                : 'bg-white/80 border-slate-200 hover:border-indigo-300 hover:bg-white'
            }`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase text-indigo-700">
                  🗓️ 1. Persentase Bulanan
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCalculationScope('monthly');
                    setFilterMode('monthly');
                  }}
                  className={`text-[10px] font-black px-2 py-0.5 rounded-md cursor-pointer transition ${
                    calculationScope === 'monthly'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                  }`}
                >
                  {calculationScope === 'monthly' ? '✓ Aktif' : 'Pilih Scope'}
                </button>
              </div>

              {/* Selector untuk memilih bulan apa pun langsung di Card 1 */}
              <div className="mt-1.5 flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-bold text-slate-600">Bulan:</span>
                <select
                  value={selectedMonth}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    setSelectedMonth(m);
                    setFilterMode('monthly');
                  }}
                  className="text-xs font-bold text-indigo-950 bg-indigo-50/80 border border-indigo-200 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                  title="Pilih bulan untuk mengatur hari efektif atau melihat persentasenya"
                >
                  {monthNames.map((m, idx) => (
                    <option key={idx} value={idx}>
                      {m} ({monthlyDays[idx] ?? DEFAULT_MONTHLY_EFFECTIVE_DAYS[idx] ?? 0} Hari)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100">
                <div className="flex items-center bg-slate-50 rounded-xl border border-slate-200 p-0.5">
                  <button
                    type="button"
                    onClick={() => updateMonthDays(selectedMonth, (monthlyDays[selectedMonth] ?? DEFAULT_MONTHLY_EFFECTIVE_DAYS[selectedMonth] ?? 0) - 1)}
                    className="w-6 h-6 rounded bg-white hover:bg-rose-100 text-slate-800 hover:text-rose-700 font-black text-xs flex items-center justify-center cursor-pointer border border-slate-200 active:scale-95 transition"
                    title={`Kurangi 1 hari efektif untuk bulan ${monthNames[selectedMonth]}`}
                  >-</button>
                  <input
                    type="number"
                    min="0"
                    max="31"
                    value={monthlyDays[selectedMonth] !== undefined ? monthlyDays[selectedMonth] : manualDays}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      updateMonthDays(selectedMonth, isNaN(val) ? 0 : val);
                    }}
                    className="w-10 text-center font-black text-xs text-indigo-950 border-none bg-transparent p-0 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => updateMonthDays(selectedMonth, (monthlyDays[selectedMonth] ?? DEFAULT_MONTHLY_EFFECTIVE_DAYS[selectedMonth] ?? 0) + 1)}
                    className="w-6 h-6 rounded bg-white hover:bg-emerald-100 text-slate-800 hover:text-emerald-700 font-black text-xs flex items-center justify-center cursor-pointer border border-slate-200 active:scale-95 transition"
                    title={`Tambah 1 hari efektif untuk bulan ${monthNames[selectedMonth]}`}
                  >+</button>
                  <span className="text-[10px] text-slate-400 font-bold px-1">Hari</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block font-bold">Rata-Rata Kelas:</span>
                  <span className="text-base font-black text-indigo-700 font-mono">
                    {summaryMetrics.monthlyAvgPercentage || 0}%
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Akumulasi Semester */}
            <div className={`p-3.5 rounded-2xl border transition-all ${
              calculationScope === 'semester' 
                ? 'bg-white border-2 border-emerald-500 shadow-md ring-2 ring-emerald-200' 
                : 'bg-white/80 border-slate-200 hover:border-emerald-300 hover:bg-white'
            }`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase text-emerald-800">
                  🎓 2. Akumulasi Semester {activeSemesterType}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCalculationScope('semester');
                    setFilterMode('monthly');
                  }}
                  className={`text-[10px] font-black px-2 py-0.5 rounded-md cursor-pointer transition ${
                    calculationScope === 'semester'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                  }`}
                >
                  {calculationScope === 'semester' ? '✓ Aktif' : 'Pilih Scope'}
                </button>
              </div>
              <p className="text-xs font-bold text-slate-600 mt-1">
                {activeSemesterType === 'Ganjil' ? 'Semester Ganjil (Juli - Desember)' : 'Semester Genap (Januari - Juni)'}
              </p>
              <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-400 block font-bold">Hari Efektif Semester:</span>
                  <span className="text-sm font-black text-emerald-900 font-mono">
                    {semesterEffectiveDays} Hari
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block font-bold">Rata-Rata Kelas:</span>
                  <span className="text-base font-black text-emerald-700 font-mono">
                    {summaryMetrics.semesterAvgPercentage || 0}%
                  </span>
                </div>
              </div>
            </div>

            {/* 3. Akumulasi Tahun Ajaran */}
            <div className={`p-3.5 rounded-2xl border transition-all ${
              calculationScope === 'yearly' 
                ? 'bg-white border-2 border-sky-500 shadow-md ring-2 ring-sky-200' 
                : 'bg-white/80 border-slate-200 hover:border-sky-300 hover:bg-white'
            }`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase text-sky-800">
                  🏫 3. Akumulasi Tahun Ajaran
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCalculationScope('yearly');
                    setFilterMode('monthly');
                  }}
                  className={`text-[10px] font-black px-2 py-0.5 rounded-md cursor-pointer transition ${
                    calculationScope === 'yearly'
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-700'
                  }`}
                >
                  {calculationScope === 'yearly' ? '✓ Aktif' : 'Pilih Scope'}
                </button>
              </div>
              <p className="text-xs font-bold text-slate-600 mt-1">
                Tahun Pelajaran {settings.tahunPelajaran || '2026/2027'} (12 Bulan)
              </p>
              <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-400 block font-bold">Total Hari 1 Tahun:</span>
                  <span className="text-sm font-black text-sky-900 font-mono">
                    {accumulatedEffectiveDays} Hari
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 block font-bold">Rata-Rata:</span>
                    <span className="text-base font-black text-sky-700 font-mono">
                      {summaryMetrics.yearlyAvgPercentage || 0}%
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMonthlyBreakdown(prev => !prev)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer flex items-center gap-1 border ${
                      showMonthlyBreakdown 
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs' 
                        : 'bg-slate-50 text-indigo-700 hover:bg-indigo-50 border-indigo-200'
                    }`}
                  >
                    <Calendar size={12} />
                    <span>{showMonthlyBreakdown ? 'Tutup' : '12 Bulan'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Panel Rincian Hari Efektif & Persentase 12 Bulan (Selalu Terbuka / Expandable) */}
          {showMonthlyBreakdown && (
            <div className="p-4 bg-white rounded-2xl border border-indigo-200/80 shadow-inner space-y-3.5 animate-in fade-in">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                      ✓ Semua Bulan Dapat Diubah (+) (-)
                    </span>
                    <h5 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
                      <CalendarCheck size={16} className="text-indigo-600" />
                      <span>Daftar Hari Efektif KBM & Kehadiran Semua Bulan (12 Bulan TP {settings.tahunPelajaran || '2026/2027'})</span>
                    </h5>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Gunakan tombol <strong>+</strong> dan <strong>-</strong> pada setiap kotak bulan di bawah ini untuk mengatur hari efektif KBM dan kehadiran. Klik <strong>Simpan Acuan</strong> agar data tersimpan permanen sebagai acuan resmi.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {/* Action: Simpan Acuan (Satu Tombol Bersih) */}
                  <button
                    type="button"
                    onClick={handleSaveAsReference}
                    disabled={isSavingReference}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black shadow-md shadow-emerald-950/20 active:scale-95 transition cursor-pointer"
                    title="Simpan daftar hari efektif KBM dan kehadiran 12 bulan ini sebagai acuan resmi sekolah"
                  >
                    <Save size={13} />
                    <span>{isSavingReference ? 'Menyimpan...' : 'Simpan Acuan'}</span>
                  </button>

                  {/* Action: Muat Acuan Tersimpan */}
                  {savedReferenceInfo && (
                    <button
                      type="button"
                      onClick={handleRestoreFromReference}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold border border-slate-200 active:scale-95 transition cursor-pointer"
                      title="Kembalikan semua nilai ke acuan yang tersimpan sebelumnya"
                    >
                      <RotateCcw size={12} />
                      <span>Muat Acuan</span>
                    </button>
                  )}

                  {/* Quick batch controls */}
                  <button
                    type="button"
                    onClick={() => adjustAllMonths(-1)}
                    className="px-2 py-1.5 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-700 hover:text-rose-700 text-[11px] font-bold border border-slate-200 transition active:scale-95 cursor-pointer"
                    title="Kurangi 1 hari efektif untuk semua 12 bulan sekaligus"
                  >
                    -1 Semua Bulan
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustAllMonths(1)}
                    className="px-2 py-1.5 rounded-xl bg-indigo-50 hover:bg-emerald-50 text-indigo-700 hover:text-emerald-700 text-[11px] font-bold border border-indigo-200 transition active:scale-95 cursor-pointer"
                    title="Tambah 1 hari efektif untuk semua 12 bulan sekaligus"
                  >
                    +1 Semua Bulan
                  </button>
                  <button
                    type="button"
                    onClick={resetAllMonthsToStandard}
                    className="px-2 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold border border-slate-200 transition active:scale-95 cursor-pointer"
                    title="Reset ke hari kalender standar pendidikan"
                  >
                    Reset Standar
                  </button>
                  <span className="text-xs font-black text-indigo-700 bg-indigo-50 border border-indigo-100 px-2.5 py-1.5 rounded-xl">
                    Total: {accumulatedEffectiveDays} Hari • Rata-Rata: {summaryMetrics.yearlyAvgPercentage || 0}%
                  </span>
                </div>
              </div>

              {/* Status Banner Acuan Tersimpan */}
              <div className={`p-3 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs transition ${
                savedReferenceInfo 
                  ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950' 
                  : 'bg-amber-50/90 border-amber-200 text-amber-950'
              }`}>
                <div className="flex items-center gap-2.5">
                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    savedReferenceInfo ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                  }`}>
                    {savedReferenceInfo ? <BookmarkCheck size={18} /> : <CalendarCheck size={18} />}
                  </div>
                  <div>
                    <div className="font-bold flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black">
                        {savedReferenceInfo ? 'Acuan Resmi Tersimpan' : 'Belum Ada Acuan Tersimpan'}
                      </span>
                      {savedReferenceInfo && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-200/90 text-emerald-900 text-[10px] font-black">
                          TP {savedReferenceInfo.tahunPelajaran} • {savedReferenceInfo.totalDays} Hari KBM • Rata-Rata {savedReferenceInfo.yearlyAvg}%
                        </span>
                      )}
                      {isModifiedFromReference && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-200 text-amber-900 text-[10px] font-black">
                          ⚠️ Ada perubahan nilai yang belum disimpan sebagai acuan
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {savedReferenceInfo 
                        ? `Disimpan pada: ${savedReferenceInfo.savedAtLabel}. Nilai ini menjadi tolok ukur acuan baku perhitungan presensi di semua portal.` 
                        : 'Atur hari KBM dan kehadiran di kotak bulan bawah, lalu klik tombol "Simpan Acuan" di atas agar terkunci sebagai patokan resmi.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                {[
                  { m: 6, label: 'Juli', sem: 'Ganjil' },
                  { m: 7, label: 'Agustus', sem: 'Ganjil' },
                  { m: 8, label: 'September', sem: 'Ganjil' },
                  { m: 9, label: 'Oktober', sem: 'Ganjil' },
                  { m: 10, label: 'November', sem: 'Ganjil' },
                  { m: 11, label: 'Desember', sem: 'Ganjil' },
                  { m: 0, label: 'Januari', sem: 'Genap' },
                  { m: 1, label: 'Februari', sem: 'Genap' },
                  { m: 2, label: 'Maret', sem: 'Genap' },
                  { m: 3, label: 'April', sem: 'Genap' },
                  { m: 4, label: 'Mei', sem: 'Genap' },
                  { m: 5, label: 'Juni', sem: 'Genap' }
                ].map(({ m, label, sem }) => {
                  const val = (monthlyDays && monthlyDays[m] !== undefined) ? Number(monthlyDays[m]) : (DEFAULT_MONTHLY_EFFECTIVE_DAYS[m] ?? 0);
                  const isCurrent = m === selectedMonth;
                  const monthAvg = summaryMetrics?.monthlyAverages?.[m] !== undefined ? summaryMetrics.monthlyAverages[m] : 0;
                  return (
                    <div 
                      key={m} 
                      className={`p-2.5 rounded-xl border text-center space-y-1.5 transition ${
                        isCurrent 
                          ? 'bg-indigo-50/90 border-indigo-400 ring-2 ring-indigo-400/40 shadow-xs' 
                          : 'bg-slate-50/70 border-slate-200 hover:border-indigo-300 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-black">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMonth(m);
                            setFilterMode('monthly');
                          }}
                          className={`font-black text-left cursor-pointer hover:underline ${isCurrent ? 'text-indigo-950 font-black' : 'text-slate-800'}`}
                          title="Klik untuk memilih bulan ini sebagai tampilan aktif"
                        >
                          {label} {isCurrent && '★'}
                        </button>
                        <span className={`text-[9px] px-1.5 py-0.2 rounded-md font-bold ${
                          sem === 'Ganjil' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                        }`}>
                          {sem}
                        </span>
                      </div>
                      {/* Hari Efektif KBM */}
                      <div className="space-y-0.5">
                        <div className="text-[9px] font-bold text-slate-500 text-left flex items-center justify-between">
                          <span>Hari KBM:</span>
                          <span className="font-mono text-indigo-900 font-bold">{val} hr</span>
                        </div>
                        <div className="flex items-center justify-center gap-1 bg-white rounded-lg border border-slate-200 p-0.5">
                          <button
                            type="button"
                            onClick={() => updateMonthDays(m, val - 1)}
                            className="w-5 h-5 rounded bg-slate-100 hover:bg-rose-100 text-slate-800 hover:text-rose-700 font-black text-xs flex items-center justify-center cursor-pointer active:scale-95 transition"
                            title={`Kurangi 1 hari KBM untuk ${label}`}
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            max="31"
                            value={val}
                            onChange={(e) => {
                              const num = parseInt(e.target.value, 10);
                              updateMonthDays(m, isNaN(num) ? 0 : num);
                            }}
                            className="w-9 text-center font-black text-xs text-indigo-950 border-none bg-transparent p-0 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => updateMonthDays(m, val + 1)}
                            className="w-5 h-5 rounded bg-slate-100 hover:bg-emerald-100 text-slate-800 hover:text-emerald-700 font-black text-xs flex items-center justify-center cursor-pointer active:scale-95 transition"
                            title={`Tambah 1 hari KBM untuk ${label}`}
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {/* Kehadiran Semua Bulan (TIDAK DIKUNCI, DAPAT DI ISI MANUAL) */}
                      <div className="space-y-0.5 pt-1 border-t border-slate-200/80">
                        <div className="text-[9px] font-bold text-slate-500 text-left flex items-center justify-between">
                          <span>Kehadiran:</span>
                          {manualMonthlyKehadiran[m] !== undefined ? (
                            <button
                              type="button"
                              onClick={() => resetMonthKehadiran(m)}
                              className="text-[9px] text-amber-600 font-black hover:underline cursor-pointer flex items-center gap-0.5"
                              title="Reset ke hitungan otomatis"
                            >
                              <span>Manual</span>
                              <span>↺</span>
                            </button>
                          ) : (
                            <span className="text-[9px] text-slate-400 font-medium">Otomatis</span>
                          )}
                        </div>
                        <div className="flex items-center justify-center gap-1 bg-white rounded-lg border border-indigo-200/80 p-0.5">
                          <button
                            type="button"
                            onClick={() => updateMonthKehadiran(m, Math.max(0, monthAvg - 1))}
                            className="w-5 h-5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-black text-xs flex items-center justify-center cursor-pointer active:scale-95 transition"
                            title={`Kurangi 1% kehadiran ${label}`}
                          >
                            -
                          </button>
                          <div className="flex items-center justify-center">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              value={monthAvg}
                              onChange={(e) => {
                                const num = parseFloat(e.target.value);
                                updateMonthKehadiran(m, isNaN(num) ? 0 : num);
                              }}
                              className="w-10 text-center font-black text-xs text-indigo-700 border-none bg-transparent p-0 focus:outline-none"
                            />
                            <span className="text-[10px] font-black text-indigo-500 -ml-0.5">%</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateMonthKehadiran(m, Math.min(100, monthAvg + 1))}
                            className="w-5 h-5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-black text-xs flex items-center justify-center cursor-pointer active:scale-95 transition"
                            title={`Tambah 1% kehadiran ${label}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Subtotal Banner */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 text-xs">
                <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between">
                  <span className="text-amber-900 font-bold text-[11px]">Semester Ganjil (Juli - Des):</span>
                  <span className="font-mono font-black text-amber-950">{semesterGanjilDays} Hari • {summaryMetrics.semesterGanjilAvg || 0}%</span>
                </div>
                <div className="p-2.5 rounded-xl bg-blue-50/70 border border-blue-200 flex items-center justify-between">
                  <span className="text-blue-900 font-bold text-[11px]">Semester Genap (Jan - Jun):</span>
                  <span className="font-mono font-black text-blue-950">{semesterGenapDays} Hari • {summaryMetrics.semesterGenapAvg || 0}%</span>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between">
                  <span className="text-emerald-900 font-bold text-[11px]">1 Tahun Ajaran Penuh:</span>
                  <span className="font-mono font-black text-emerald-950">{accumulatedEffectiveDays} Hari • {summaryMetrics.yearlyAvgPercentage || 0}%</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Summary Highlight Metrics Cards (No-Print) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        {/* Card 1: Rata-rata Kehadiran % */}
        <div className="bg-gradient-to-br from-emerald-500 to-teal-600 text-white p-5 rounded-3xl shadow-md space-y-3 relative overflow-hidden">
          <div className="flex justify-between items-center">
            <span className="text-[11px] font-black uppercase tracking-wider text-emerald-100">
              Rata-Rata Kehadiran
            </span>
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center font-bold">
              <Percent size={16} />
            </div>
          </div>
          <div>
            <div className="text-3xl sm:text-4xl font-black tracking-tight">
              {summaryMetrics.avgPercentage}%
            </div>
            <p className="text-emerald-100 text-xs font-medium mt-1">
              {summaryMetrics.avgPercentage >= 90 ? 'Performa Kelas Sangat Prima' : 'Perlu Peningkatan Disiplin'}
            </p>
          </div>
          <div className="w-full bg-black/20 h-2 rounded-full overflow-hidden">
            <div 
              className="bg-white h-full rounded-full transition-all duration-500" 
              style={{ width: `${Math.min(100, summaryMetrics.avgPercentage)}%` }}
            ></div>
          </div>
        </div>

        {/* Card 2: Hari Efektif & Total Siswa */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              Hari Efektif & Siswa
            </span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
              <Calendar size={16} />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-slate-900">
              {summaryMetrics.totalEffectiveDays} <span className="text-sm font-bold text-slate-400">Hari</span>
            </div>
            <p className="text-slate-500 text-xs font-medium mt-1">
              Total {studentStats.length} Siswa Terdaftar di {selectedClass === 'ALL' ? 'Semua Kelas' : formatClassLabel(selectedClass)}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs pt-1 border-t border-slate-100 font-bold text-slate-600">
            <span className="text-emerald-600">Hadir: {summaryMetrics.totalHadir}</span>
            <span className="text-rose-600">Alpa: {summaryMetrics.totalAlpa}</span>
          </div>
        </div>

        {/* Card 3: Siswa 100% Kehadiran (Tanpa Absen) */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              Presensi Sempurna 100%
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <Award size={16} />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-amber-600">
              {summaryMetrics.perfectStudentsCount} <span className="text-sm font-bold text-slate-400">Siswa</span>
            </div>
            <p className="text-slate-500 text-xs font-medium mt-1">
              Rajin masuk penuh tanpa pernah izin/sakit/alpa
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-amber-700 bg-amber-50 px-2.5 py-1 rounded-xl font-bold">
            <Sparkles size={13} />
            <span>Kandidat Penghargaan Disiplin</span>
          </div>
        </div>

        {/* Card 4: Siswa Butuh Perhatian / Warning */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              Butuh Perhatian Khusus
            </span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
              <AlertTriangle size={16} />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-rose-600">
              {summaryMetrics.warningStudentsCount} <span className="text-sm font-bold text-slate-400">Siswa</span>
            </div>
            <p className="text-slate-500 text-xs font-medium mt-1">
              Kehadiran &lt; 75% atau memiliki Alpa ≥ 3 hari
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-rose-700 bg-rose-50 px-2.5 py-1 rounded-xl font-bold">
            <HeartPulse size={13} />
            <span>Perlu Konseling / Panggilan Ortu</span>
          </div>
        </div>
      </div>

      {/* Modern Visual Charts Row (No-Print) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 no-print">
        {/* Chart 1: Predicate Distribution */}
        <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                <BarChart3 size={18} />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">Distribusi Predikat Kehadiran Siswa</h3>
                <p className="text-[11px] text-slate-500">Klasifikasi performa absensi seluruh siswa kelas</p>
              </div>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={predicateChartData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="category" tick={{ fontSize: 11, fontWeight: 700, fill: '#64748b' }} interval={0} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <Tooltip 
                  formatter={(val: any) => [`${val} Siswa`, 'Jumlah']} 
                  contentStyle={{ borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(0,0,0,0.05)' }} 
                />
                <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                  {predicateChartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Status Breakdown Pie */}
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center font-bold">
              <PieChartIcon size={18} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">Komposisi Status Presensi</h3>
              <p className="text-[11px] text-slate-500">Perbandingan H, S, I, A, T</p>
            </div>
          </div>

          <div className="h-64 w-full flex items-center justify-center">
            {pieChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieChartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={80}
                    paddingAngle={4}
                    dataKey="value"
                  >
                    {pieChartData.map((entry, index) => (
                      <Cell key={`pie-cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip 
                    formatter={(val: any) => [`${val} kali`, 'Total']} 
                    contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0' }} 
                  />
                  <Legend verticalAlign="bottom" height={36} iconType="circle" wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-center text-slate-400 text-xs py-8">
                Belum ada data presensi
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Student Percentage Table (Interactive & Printable) */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden printable-container">
        
        {/* Printable Official Header (Only shown during printing) */}
        <div className="hidden print:block p-6 border-b-4 border-double border-slate-900 text-center space-y-1.5">
          <div className="flex items-center justify-between gap-4">
            <div className="w-16 h-16 flex items-center justify-center flex-shrink-0">
              {settings.logoUrl || settings.schoolLogoUrl ? (
                <img src={settings.logoUrl || settings.schoolLogoUrl} alt="Logo" className="w-14 h-14 object-contain" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-14 h-14 rounded-full border-2 border-slate-900 flex items-center justify-center font-black text-xs">LOGO</div>
              )}
            </div>
            <div className="flex-1 text-center">
              <h5 className="text-xs font-black uppercase tracking-wider text-slate-700">
                PEMERINTAH {settings.kabupaten ? `KABUPATEN / KOTA ${settings.kabupaten.toUpperCase()}` : 'DAERAH KHUSUS IBUKOTA'}
              </h5>
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                DINAS PENDIDIKAN DAN KEBUDAYAAN
              </h4>
              <h3 className="text-base font-black uppercase tracking-tight text-slate-900">
                {settings.namaSekolah?.toUpperCase() || settings.schoolName?.toUpperCase() || 'SATUAN PENDIDIKAN FORMAL'}
              </h3>
              <p className="text-[10px] text-slate-600">
                {settings.alamat || 'Jl. Pendidikan No. 128'} {settings.desa ? `, ${settings.desa}` : ''} {settings.kecamatan ? `, Kec. ${settings.kecamatan}` : ''} {settings.kabupaten ? `, ${settings.kabupaten}` : ''}
              </p>
              <p className="text-[9px] text-slate-500">
                NPSN: {settings.npsn || '20108976'} • Telp: {settings.telepon || settings.kontak || '-'} • Email: {settings.email || 'info@sekolah.sch.id'}
              </p>
            </div>
            <div className="w-16 h-16 flex items-center justify-center flex-shrink-0">
              <div className="w-14 h-14 rounded-2xl border border-slate-300 flex flex-col items-center justify-center text-slate-700">
                <Percent size={18} />
                <span className="text-[7px] font-black uppercase">REKAP</span>
              </div>
            </div>
          </div>
          
          <div className="pt-3 border-t border-slate-200 text-center">
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 underline">
              LAPORAN REKAPITULASI & PERSENTASE KEHADIRAN SISWA
            </h3>
            <p className="text-xs font-bold text-slate-700 mt-0.5">
              Kelas: {selectedClass === 'ALL' ? 'Semua Kelas' : formatClassLabel(selectedClass)} • Periode: {rangeDisplayLabel} • Hari Efektif: {summaryMetrics.totalEffectiveDays} Hari
            </p>
          </div>
        </div>

        {/* Logic & Formula Guidance Box (No-Print) */}
        <div className="bg-gradient-to-r from-indigo-50/90 via-slate-50 to-emerald-50/80 border-b border-indigo-100 p-4 sm:p-5 no-print">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="space-y-1 max-w-3xl">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600 text-white text-xs font-bold">i</span>
                <h4 className="font-black text-xs sm:text-sm text-indigo-950">
                  Transparansi Rumus Persentase (🧠 Mode Logika Pintar / Bobot S/I)
                </h4>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                <strong>Rumus Logika Kehadiran:</strong> <code className="bg-white px-2 py-0.5 rounded border border-emerald-200 font-mono font-bold text-emerald-900">(H×100% + S×80% + I×60% + A×0%) ÷ {manualDays} Hari Efektif</code>.
                <span className="block mt-1 text-[11px] text-slate-500">
                  ✨ <strong>Logika Kehadiran:</strong> Siswa sakit dihargai bobot 80%, izin 60%, dan hadir 100%. Hari efektif KBM ({manualDays} Hari) dapat disesuaikan manual kapan saja tanpa dikunci dan tidak membatasi input tanggal presensi.
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-[11px] font-bold bg-white/90 p-2 rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">🟢 H: Hadir (100%)</span>
              <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded">🟡 S: Sakit (80%)</span>
              <span className="text-blue-700 bg-blue-50 px-2 py-0.5 rounded">🔵 I: Izin (60%)</span>
              <span className="text-rose-700 bg-rose-50 px-2 py-0.5 rounded">🔴 A: Alpa (0%)</span>
            </div>
          </div>
        </div>

        {/* Table Controls (No-Print) */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-3">
            {/* Search Input */}
            <div className="relative min-w-[220px]">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari nama siswa atau NISN..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2 rounded-2xl border border-slate-200 text-xs font-medium text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
              />
            </div>

            {/* Predicate Filter */}
            <div className="min-w-[190px]">
              <CustomDropdown
                id="persentase-filter-predicate"
                value={predicateFilter}
                onChange={(val) => setPredicateFilter(val)}
                options={[
                  { value: 'ALL', label: 'Semua Predikat' },
                  { value: 'Sangat Baik', label: '🟢 Sangat Baik (≥95%)' },
                  { value: 'Baik', label: '🔵 Baik (85-94%)' },
                  { value: 'Cukup', label: '🟡 Cukup (75-84%)' },
                  { value: 'Perlu Perhatian', label: '🔴 Perlu Perhatian (<75%)' }
                ]}
                placeholder="Filter Predikat..."
              />
            </div>

            {/* Sort Filter */}
            <div className="min-w-[210px]">
              <CustomDropdown
                id="persentase-filter-sort"
                value={sortBy}
                onChange={(val) => setSortBy(val as any)}
                options={[
                  { value: 'percentage-desc', label: 'Urut: % Tertinggi + Status' },
                  { value: 'status-first', label: 'Urut: Status + % Tertinggi' },
                  { value: 'name-asc', label: 'Urut: Nama Siswa (A - Z)' },
                  { value: 'percentage-asc', label: 'Urut: % Terendah' },
                  { value: 'alpa-desc', label: 'Urut: Alpa Terbanyak' }
                ]}
                placeholder="Urutkan Siswa..."
              />
            </div>

            {/* Shift Filter */}
            <div className="min-w-[190px]">
              <CustomDropdown
                id="persentase-filter-shift"
                value={shiftFilter}
                onChange={(val) => setShiftFilter(val as any)}
                options={[
                  { value: 'Semua', label: 'Semua Shift Belajar' },
                  { value: 'Aktif Bekerja', label: 'Shift Malam (Aktif Bekerja)' },
                  { value: 'Tidak Bekerja', label: 'Shift Siang (Tidak Bekerja)' }
                ]}
                placeholder="Filter Shift..."
              />
            </div>

            {/* Toggle Inline Manual Edit S/I/A */}
            <button
              type="button"
              onClick={() => setIsEditingData(!isEditingData)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-bold transition cursor-pointer active:scale-95 ${
                isEditingData
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <CheckSquare size={14} />
              <span>{isEditingData ? 'Selesai Edit Data Siswa' : 'Edit Angka S/I/A Siswa'}</span>
            </button>

            {Object.keys(studentOverrides).length > 0 && (
              <button
                type="button"
                onClick={handleResetOverrides}
                className="text-[11px] font-bold text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
              >
                Reset Nilai Manual
              </button>
            )}
          </div>

          <div className="text-xs font-bold text-slate-500">
            Menampilkan <strong className="text-slate-900">{filteredSortedStudents.length}</strong> dari {studentStats.length} Siswa
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-600 uppercase text-[10px] font-black tracking-wider border-b border-slate-200">
                <th className="py-3.5 px-3 text-center w-10">No</th>
                <th className="py-3.5 px-4">Nama Siswa & Foto</th>
                <th className="py-3.5 px-2 text-center w-16">Kelas</th>
                <th className="py-3.5 px-2 text-center w-16 text-emerald-700 bg-emerald-50/50" title="Hadir (Masuk KBM)">🟢 H</th>
                <th className="py-3.5 px-2 text-center w-20 text-amber-700 bg-amber-50/50" title="Sakit">🟡 S</th>
                <th className="py-3.5 px-2 text-center w-20 text-blue-700 bg-blue-50/50" title="Izin">🔵 I</th>
                <th className="py-3.5 px-2 text-center w-20 text-rose-700 bg-rose-50/50" title="Alpa (Tanpa Keterangan)">🔴 A</th>
                <th className="py-3.5 px-4 text-center min-w-[200px]">Persentase Kehadiran (%)</th>
                <th className="py-3.5 px-3 text-center w-28">Predikat</th>
                <th className="py-3.5 px-3 text-right w-20 no-print">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {filteredSortedStudents.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400">
                    <div className="max-w-xs mx-auto space-y-2">
                      <Percent size={32} className="mx-auto text-slate-300" />
                      <p className="font-bold text-slate-600">Tidak ada data siswa ditemukan</p>
                      <p className="text-[11px] text-slate-400">Coba ubah kata kunci pencarian atau sesuaikan pilihan kelas.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredSortedStudents.map((stat, index) => (
                  <tr 
                    key={stat.studentId}
                    className="hover:bg-indigo-50/40 transition-colors group"
                  >
                    {/* No */}
                    <td className="py-3 px-3 text-center font-bold text-slate-400 text-[11px]">
                      {index + 1}
                    </td>

                    {/* Nama Siswa & Foto */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3.5">
                        <StudentPhoto
                          student={{ name: stat.name, gender: stat.gender }}
                          photoUrl={stat.photo}
                          size="md"
                          className="ring-2 ring-slate-200 shadow-sm"
                          showBadge={stat.percentage === 100}
                          badgeText="★"
                          badgeColor="bg-amber-500"
                        />
                        <div className="min-w-0">
                          <div className="font-black text-slate-900 text-sm flex items-center gap-2 flex-wrap">
                            <span className="truncate">{stat.name}</span>
                            <span className="text-xs text-slate-400 font-bold">({stat.gender})</span>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                              getStatusPriority(stat.status) === 1
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : getStatusPriority(stat.status) === 2
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`}>
                              {stat.status || 'Aktif'}
                            </span>
                            {stat.percentage === 100 && (
                              <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-black border border-amber-300 no-print">
                                100% Sempurna
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400 font-mono mt-0.5 flex items-center gap-2 flex-wrap">
                            <span>NISN: {stat.nisn || '-'} • NIS: {stat.nis || '-'}</span>
                            {(() => {
                              const orig = students.find(st => st.id === stat.studentId);
                              if (!orig) return null;
                              const eff = getStudentEffectiveGroup(orig);
                              return (
                                <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                                  eff.group === 'Aktif Bekerja'
                                    ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                    : 'bg-blue-50 text-blue-800 border-blue-200'
                                }`}>
                                  {eff.group === 'Aktif Bekerja' ? <Moon size={9} /> : <Sun size={9} />}
                                  <span>{eff.scheduleLabel}</span>
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Kelas */}
                    <td className="py-3.5 px-2 text-center font-bold text-slate-700 text-xs">
                      {stat.class}
                    </td>

                    {/* Hadir (H) */}
                    <td className="py-3 px-2 text-center text-xs bg-emerald-50/20">
                      {isEditingData ? (
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleUpdateStudentOverride(stat.studentId, 'hadir', -1)}
                            className="w-5 h-5 rounded bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                          >-</button>
                          <input
                            type="number"
                            min="0"
                            value={stat.hadir}
                            onChange={(e) => handleSetStudentOverrideDirect(stat.studentId, 'hadir', parseInt(e.target.value) || 0)}
                            className="w-8 text-center font-black text-xs border border-emerald-300 rounded p-0.5 bg-white text-emerald-800"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateStudentOverride(stat.studentId, 'hadir', 1)}
                            className="w-5 h-5 rounded bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                          >+</button>
                        </div>
                      ) : (
                        <span className={`font-black ${stat.hadir > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                          {stat.hadir}
                        </span>
                      )}
                    </td>

                    {/* Sakit (S) */}
                    <td className="py-3 px-2 text-center text-xs bg-amber-50/20">
                      {isEditingData ? (
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleUpdateStudentOverride(stat.studentId, 'sakit', -1)}
                            className="w-5 h-5 rounded bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                          >-</button>
                          <input
                            type="number"
                            min="0"
                            value={stat.sakit}
                            onChange={(e) => handleSetStudentOverrideDirect(stat.studentId, 'sakit', parseInt(e.target.value) || 0)}
                            className="w-8 text-center font-black text-xs border border-amber-300 rounded p-0.5 bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateStudentOverride(stat.studentId, 'sakit', 1)}
                            className="w-5 h-5 rounded bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                          >+</button>
                        </div>
                      ) : (
                        <span className={`font-bold ${stat.sakit > 0 ? 'text-amber-700 font-black' : 'text-slate-400'}`}>
                          {stat.sakit}
                        </span>
                      )}
                    </td>

                    {/* Izin (I) */}
                    <td className="py-3 px-2 text-center text-xs bg-blue-50/20">
                      {isEditingData ? (
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleUpdateStudentOverride(stat.studentId, 'izin', -1)}
                            className="w-5 h-5 rounded bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                          >-</button>
                          <input
                            type="number"
                            min="0"
                            value={stat.izin}
                            onChange={(e) => handleSetStudentOverrideDirect(stat.studentId, 'izin', parseInt(e.target.value) || 0)}
                            className="w-8 text-center font-black text-xs border border-blue-300 rounded p-0.5 bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateStudentOverride(stat.studentId, 'izin', 1)}
                            className="w-5 h-5 rounded bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                          >+</button>
                        </div>
                      ) : (
                        <span className={`font-bold ${stat.izin > 0 ? 'text-blue-700 font-black' : 'text-slate-400'}`}>
                          {stat.izin}
                        </span>
                      )}
                    </td>

                    {/* Alpa (A) */}
                    <td className="py-3 px-2 text-center text-xs bg-rose-50/20">
                      {isEditingData ? (
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleUpdateStudentOverride(stat.studentId, 'alpa', -1)}
                            className="w-5 h-5 rounded bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                          >-</button>
                          <input
                            type="number"
                            min="0"
                            value={stat.alpa}
                            onChange={(e) => handleSetStudentOverrideDirect(stat.studentId, 'alpa', parseInt(e.target.value) || 0)}
                            className="w-8 text-center font-black text-xs border border-rose-300 rounded p-0.5 bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdateStudentOverride(stat.studentId, 'alpa', 1)}
                            className="w-5 h-5 rounded bg-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center hover:bg-slate-300 cursor-pointer"
                          >+</button>
                        </div>
                      ) : (
                        <span className={`font-bold ${stat.alpa > 0 ? 'text-rose-700 font-black' : 'text-slate-400'}`}>
                          {stat.alpa}
                        </span>
                      )}
                    </td>

                    {/* Persentase Kehadiran Bar */}
                    <td className="py-3.5 px-4">
                      <div className="space-y-1.5 max-w-xs mx-auto">
                        <div className="flex items-center justify-between text-xs font-black">
                          <span className={`text-sm font-black ${
                            stat.percentage >= 95 ? 'text-emerald-700' :
                            stat.percentage >= 85 ? 'text-blue-700' :
                            stat.percentage >= 75 ? 'text-amber-700' : 'text-rose-700'
                          }`}>
                            {stat.percentage}%
                          </span>
                          <span className="text-[10px] text-slate-400 font-normal">
                            ({stat.hadir}/{stat.totalDays} Hari)
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden border border-slate-200/60">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              stat.percentage >= 95 ? 'bg-emerald-500' :
                              stat.percentage >= 85 ? 'bg-blue-500' :
                              stat.percentage >= 75 ? 'bg-amber-500' : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(100, stat.percentage)}%` }}
                          ></div>
                        </div>
                        {/* 3 Scope Sub-Badges (Bulanan, Semester, Tahun Ajaran) */}
                        <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5 font-mono">
                          <span title="Persentase Kehadiran Bulan Ini">Bln: <strong className="text-indigo-700 font-bold">{stat.monthlyPercentage}%</strong></span>
                          <span>•</span>
                          <span title="Persentase Kehadiran Semester Ini">Sem: <strong className="text-emerald-700 font-bold">{stat.semesterPercentage}%</strong></span>
                          <span>•</span>
                          <span title="Persentase Kehadiran 1 Tahun Ajaran">Thn: <strong className="text-sky-700 font-bold">{stat.yearlyPercentage}%</strong></span>
                        </div>
                      </div>
                    </td>

                    {/* Predikat */}
                    <td className="py-3 px-3 text-center">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-black border ${stat.predicateColor}`}>
                        {stat.predicate}
                      </span>
                    </td>

                    {/* Actions (No-Print) */}
                    <td className="py-3 px-3 text-right no-print">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setDetailStudent(stat)}
                          title="Lihat Rincian Harian"
                          className="p-2 rounded-xl text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition cursor-pointer"
                        >
                          <Eye size={15} />
                        </button>
                        <button
                          onClick={() => handleSendWhatsApp(stat)}
                          title="Kirim Rekap WA ke Orang Tua"
                          className="p-2 rounded-xl text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 transition cursor-pointer"
                        >
                          <Send size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>

            {/* Table Footer Totals */}
            {filteredSortedStudents.length > 0 && (
              <tfoot className="bg-slate-100 font-black text-slate-800 border-t-2 border-slate-300">
                <tr>
                  <td colSpan={3} className="py-3.5 px-4 text-right uppercase text-[11px]">
                    Total & Rata-Rata ({summaryMetrics.totalStudents} Siswa • {manualDays} Hari Efektif):
                  </td>
                  <td className="py-3.5 px-2 text-center text-xs font-black text-emerald-800 bg-emerald-100/50">
                    {summaryMetrics.totalHadir}
                  </td>
                  <td className="py-3.5 px-2 text-center text-xs font-black text-amber-800 bg-amber-100/50">
                    {summaryMetrics.totalSakit}
                  </td>
                  <td className="py-3.5 px-2 text-center text-xs font-black text-blue-800 bg-blue-100/50">
                    {summaryMetrics.totalIzin}
                  </td>
                  <td className="py-3.5 px-2 text-center text-xs font-black text-rose-800 bg-rose-100/50">
                    {summaryMetrics.totalAlpa}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <div className="flex items-center justify-center gap-2">
                      <span className="text-base font-black text-emerald-800">
                        {summaryMetrics.avgPercentage}%
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-center">
                    <span className="text-[10px] font-black text-slate-700">
                      {summaryMetrics.avgPercentage >= 95 ? 'Sangat Baik' : summaryMetrics.avgPercentage >= 85 ? 'Baik' : summaryMetrics.avgPercentage >= 75 ? 'Cukup' : 'Perlu Perhatian'}
                    </span>
                  </td>
                  <td className="no-print"></td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Printable Signatures Block (Only shown during printing) */}
        <div className="hidden print:grid grid-cols-2 gap-8 pt-10 pb-4 px-8 text-xs font-serif">
          <div className="text-center space-y-1">
            <p className="text-slate-500">Mengetahui,</p>
            <p className="font-bold text-slate-900">Kepala Sekolah</p>
            <div className="h-16 flex items-center justify-center">
              <span className="text-[9px] text-emerald-700 border border-emerald-300 px-2 py-0.5 rounded-full font-sans">
                [TTE VALID]
              </span>
            </div>
            <p className="font-black text-slate-900 underline">{settings.headmasterName || (kepsek as any)?.name || 'Kepala Sekolah'}</p>
            <p className="text-[10px] text-slate-600 font-mono">NIP. {settings.headmasterNip || (kepsek as any)?.nip || '-'}</p>
          </div>

          <div className="text-center space-y-1">
            <p className="text-slate-500">{settings.kabupaten || 'Jakarta'}, {new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            <p className="font-bold text-slate-900">Wali Kelas {selectedClass === 'ALL' ? '' : formatClassLabel(selectedClass)}</p>
            <div className="h-16 flex items-center justify-center">
              <span className="text-[9px] text-indigo-700 border border-indigo-300 px-2 py-0.5 rounded-full font-sans">
                [TTE VALID]
              </span>
            </div>
            <p className="font-black text-slate-900 underline">{waliKelas?.name || 'Wali Kelas'}</p>
            <p className="text-[10px] text-slate-600 font-mono">NIP. {waliKelas?.nip || '-'}</p>
          </div>
        </div>
      </div>

      {/* Modal Detail Histori Presensi Siswa */}
      {detailStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-slate-100 space-y-5 animate-in zoom-in-95 my-8">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <StudentPhoto
                  student={{ name: detailStudent.name, gender: detailStudent.gender }}
                  photoUrl={detailStudent.photo}
                  size="lg"
                  className="rounded-2xl shadow-sm"
                />
                <div>
                  <h3 className="font-black text-slate-900 text-sm">
                    Histori Presensi: {detailStudent.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Kelas: {detailStudent.class} • NISN: {detailStudent.nisn}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setDetailStudent(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Student Multi-Level Percentage Cards */}
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 bg-indigo-50 rounded-2xl border border-indigo-100">
                <span className="text-[10px] font-black uppercase text-indigo-800 block">Bulanan ({monthNames[selectedMonth]})</span>
                <span className="text-xl font-black text-indigo-700">{detailStudent.monthlyPercentage}%</span>
                <span className="text-[9px] font-bold text-indigo-600 block">{currentMonthEffectiveDays} Hari Efektif</span>
              </div>
              <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-100">
                <span className="text-[10px] font-black uppercase text-emerald-800 block">Semester {activeSemesterType}</span>
                <span className="text-xl font-black text-emerald-700">{detailStudent.semesterPercentage}%</span>
                <span className="text-[9px] font-bold text-emerald-600 block">{semesterEffectiveDays} Hari Efektif</span>
              </div>
              <div className="p-3 bg-sky-50 rounded-2xl border border-sky-100">
                <span className="text-[10px] font-black uppercase text-sky-800 block">1 Tahun Ajaran</span>
                <span className="text-xl font-black text-sky-700">{detailStudent.yearlyPercentage}%</span>
                <span className="text-[9px] font-bold text-sky-600 block">{accumulatedEffectiveDays} Hari Efektif</span>
              </div>
            </div>

            {/* Attendance Counts */}
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="p-2 bg-emerald-50 rounded-xl border border-emerald-100">
                <span className="text-[10px] font-bold text-emerald-800 block">Hadir</span>
                <span className="text-base font-black text-emerald-900">{detailStudent.hadir}</span>
              </div>
              <div className="p-2 bg-amber-50 rounded-xl border border-amber-100">
                <span className="text-[10px] font-bold text-amber-800 block">Sakit</span>
                <span className="text-base font-black text-amber-900">{detailStudent.sakit}</span>
              </div>
              <div className="p-2 bg-blue-50 rounded-xl border border-blue-100">
                <span className="text-[10px] font-bold text-blue-800 block">Izin</span>
                <span className="text-base font-black text-blue-900">{detailStudent.izin}</span>
              </div>
              <div className="p-2 bg-rose-50 rounded-xl border border-rose-100">
                <span className="text-[10px] font-bold text-rose-800 block">Alpa</span>
                <span className="text-base font-black text-rose-900">{detailStudent.alpa}</span>
              </div>
            </div>

            {/* Step-by-step Math Explanation (Tanpa Terlambat) */}
            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-1">
              <div className="flex items-center justify-between font-bold text-slate-700">
                <span>Rincian Perhitungan Matematika:</span>
                <span className="font-mono text-emerald-700 font-black">
                  🧠 Logika Pintar (Bobot S/I)
                </span>
              </div>
              <p className="text-[11px] text-slate-600 font-mono">
                = (({detailStudent.hadir} Hadir × 1.0) + ({detailStudent.sakit} Sakit × 0.8) + ({detailStudent.izin} Izin × 0.6)) ÷ {detailStudent.totalDays} Hari Efektif = <strong className="text-emerald-700">{detailStudent.percentage}%</strong> ({detailStudent.predicate})
              </p>
            </div>

            {/* 12-Month Table Breakdown for this student */}
            {detailStudent.monthlyBreakdown && detailStudent.monthlyBreakdown.length > 0 && (
              <div className="p-3 bg-white rounded-2xl border border-slate-200 space-y-2">
                <span className="text-xs font-black uppercase text-slate-500 tracking-wider block">
                  Rincian Kehadiran 12 Bulan Siswa (Hari Efektif & Persentase Tiap Bulan):
                </span>
                <div className="overflow-x-auto max-h-44 overflow-y-auto">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 uppercase text-[9px] font-black border-b border-slate-200">
                        <th className="py-1 px-2">Bulan</th>
                        <th className="py-1 px-1.5 text-center">Semester</th>
                        <th className="py-1 px-1.5 text-center">Efektif</th>
                        <th className="py-1 px-1.5 text-center text-emerald-700">H</th>
                        <th className="py-1 px-1.5 text-center text-amber-700">S</th>
                        <th className="py-1 px-1.5 text-center text-blue-700">I</th>
                        <th className="py-1 px-1.5 text-center text-rose-700">A</th>
                        <th className="py-1 px-2 text-center">% Hadir</th>
                        <th className="py-1 px-1.5 text-center">Predikat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {detailStudent.monthlyBreakdown.map((mb) => (
                        <tr key={mb.monthIdx} className={mb.monthIdx === selectedMonth ? 'bg-indigo-50 font-bold' : ''}>
                          <td className="py-1 px-2 font-sans font-bold text-slate-800">{mb.monthName}</td>
                          <td className="py-1 px-1.5 text-center">{mb.semester}</td>
                          <td className="py-1 px-1.5 text-center text-slate-600">{mb.effectiveDays} hr</td>
                          <td className="py-1 px-1.5 text-center text-emerald-700">{mb.hadir}</td>
                          <td className="py-1 px-1.5 text-center text-amber-700">{mb.sakit}</td>
                          <td className="py-1 px-1.5 text-center text-blue-700">{mb.izin}</td>
                          <td className="py-1 px-1.5 text-center text-rose-700">{mb.alpa}</td>
                          <td className="py-1 px-2 text-center font-bold text-indigo-700">{mb.percentage}%</td>
                          <td className="py-1 px-1.5 text-center">
                            <span className="text-[9px] px-1.5 py-0.2 rounded font-sans font-bold bg-slate-100 text-slate-700">
                              {mb.predicate}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Date-by-date list */}
            <div className="space-y-2">
              <span className="text-xs font-black uppercase text-slate-400 tracking-wider block">
                Catatan Harian Dalam Periode ({rangeDisplayLabel}):
              </span>
              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1 text-xs">
                {detailStudent.dailyRecords.map((rec, i) => (
                  <div 
                    key={i} 
                    className="flex items-center justify-between p-2.5 rounded-xl border border-slate-100 bg-slate-50/60"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-500">
                        {new Date(rec.date).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' })}
                      </span>
                      {rec.note && (
                        <span className="text-[10px] text-slate-500 italic bg-white px-2 py-0.5 rounded-md border border-slate-200">
                          {rec.note}
                        </span>
                      )}
                    </div>
                    <div>
                      {rec.status === 'H' && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                          Hadir
                        </span>
                      )}
                      {rec.status === 'S' && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800">
                          Sakit
                        </span>
                      )}
                      {rec.status === 'I' && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800">
                          Izin
                        </span>
                      )}
                      {rec.status === 'A' && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                          Alpa
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <button
                onClick={() => handleSendWhatsApp(detailStudent)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition cursor-pointer"
              >
                <Send size={14} />
                <span>Kirim Rekap WA ke Ortu</span>
              </button>
              <button
                onClick={() => setDetailStudent(null)}
                className="px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cetak Persentase Official Modal with PNG / PDF export & WA broadcast */}
      <CetakPersentaseModal
        isOpen={isCetakModalOpen}
        onClose={() => setIsCetakModalOpen(false)}
        selectedClass={selectedClass}
        rangeDisplayLabel={rangeDisplayLabel}
        manualDays={manualDays}
        studentStats={filteredSortedStudents}
        summaryMetrics={summaryMetrics}
        waliKelas={waliKelas}
        kepsek={kepsek}
        settings={settings}
      />
    </div>
  );
}
