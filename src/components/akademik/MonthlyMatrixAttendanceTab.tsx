import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import Swal from 'sweetalert2';
import {
  Calendar,
  CheckCircle2,
  Paintbrush,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Users,
  ExternalLink,
  BookmarkCheck,
  Check,
  RefreshCw,
  FileSpreadsheet,
  Upload,
  ClipboardPaste,
  X,
  Info,
  Trash2,
} from 'lucide-react';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { Student } from '../../types';
import {
  formatClassLabel,
  getAllClasses,
  matchClass,
  matchStatusActive,
  sortStudentsByStatusAndName,
  standardizeDate,
} from '../../lib/utils';
import {
  calculateSmartPercentage,
  getEffectiveDaysForMonth,
  getSavedKbmMeetingDatesForMonth,
  getSavedMonthlyEffectiveDays,
  MONTH_NAMES_ID,
  resolveStudentActiveStartDate,
  saveGlobalKbmEffectiveDaysAndDates,
} from '../../lib/attendanceKbmEngine';
import {
  downloadMonthlyAttendanceTemplateExcel,
  parseAttendancePastedText,
  parseAttendanceSpreadsheetFile,
  ParseAttendanceResult,
  pullFreshAbsensiFromSheets,
} from '../../lib/attendanceSpreadsheetHelper';
import { autoSyncEngine } from '../../data/autoSyncEngine';
import CustomDropdown from '../common/CustomDropdown';

type MatrixCellStatus = 'H' | 'S' | 'I' | 'A' | '';
type BrushMode = 'cycle' | 'H' | 'S' | 'I' | 'A' | 'clear';

const DAY_SHORT_ID = ['Mg', 'Sn', 'Sl', 'Rb', 'Km', 'Jm', 'Sb'];

function toYmd(year: number, monthIdx: number, day: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export default function MonthlyMatrixAttendanceTab() {
  const { students, teachers, settings, setSettings } = useStore();
  const allClasses = useMemo(() => getAllClasses(students), [students]);

  const [selectedClass, setSelectedClass] = useState<string>(() => allClasses[0] || '');
  const [selectedMonth, setSelectedMonth] = useState<number>(() => new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());
  const [includeInactive, setIncludeInactive] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [brushMode, setBrushMode] = useState<BrushMode>('cycle');
  const [showDayPicker, setShowDayPicker] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSavingKbm, setIsSavingKbm] = useState<boolean>(false);
  const [isPullingSheets, setIsPullingSheets] = useState<boolean>(false);
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [kbmRefreshTick, setKbmRefreshTick] = useState<number>(0);
  const [absensiRefreshTick, setAbsensiRefreshTick] = useState<number>(0);

  const isDirtyRef = useRef<boolean>(false);
  const lastScopeKeyRef = useRef<string>('');

  // Import / Paste Spreadsheet modal state
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [pastedSheetText, setPastedSheetText] = useState<string>('');
  const [parsedImportResult, setParsedImportResult] = useState<ParseAttendanceResult | null>(null);
  const [importBusy, setImportBusy] = useState<boolean>(false);

  // Matrix state key: `${studentId}__${ymd}` -> 'H' | 'S' | 'I' | 'A' | ''
  const [matrixMap, setMatrixMap] = useState<Record<string, MatrixCellStatus>>({});
  const [activeDays, setActiveDays] = useState<number[]>([]);

  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  useEffect(() => {
    const onDbUpdated = (e: any) => {
      const k = e?.detail?.key;
      const isSkipPush = Boolean(e?.detail?.skipPush);
      if (
        !k ||
        k === 'kbm_effective_days_monthly' ||
        k === 'kbm_meeting_dates_monthly' ||
        k === 'kbm_reference_all_months' ||
        k === 'kbm_effective_days' ||
        k === 'settings'
      ) {
        setKbmRefreshTick((t) => t + 1);
      }
      // Jangan pernah menimpa data matriks yang sedang diedit (isDirty) atau event skipPush lokal saat menyimpan
      if (!isDirtyRef.current && !isSkipPush && (!k || k === 'absensi' || k === 'all_synced')) {
        setAbsensiRefreshTick((t) => t + 1);
      }
    };
    window.addEventListener('erp-db-updated', onDbUpdated);
    return () => window.removeEventListener('erp-db-updated', onDbUpdated);
  }, []);

  useEffect(() => {
    if (!selectedClass && allClasses.length > 0) {
      setSelectedClass(allClasses[0]);
    }
  }, [allClasses, selectedClass]);

  const classDropdownOptions = useMemo(() => {
    return allClasses.map((cls) => {
      const cnt = students.filter((s) => {
        if (!s) return false;
        if (!includeInactive && !matchStatusActive(s.status)) return false;
        return matchClass(s.class, cls);
      }).length;
      return {
        value: cls,
        label: formatClassLabel(cls, true),
        badge: `${cnt} Siswa`,
      };
    });
  }, [allClasses, students, includeInactive]);

  const classStudents: Student[] = useMemo(() => {
    if (!selectedClass) return [];
    const list = students.filter((s) => {
      if (!s) return false;
      if (!includeInactive && !matchStatusActive(s.status)) return false;
      return matchClass(s.class, selectedClass);
    });
    return sortStudentsByStatusAndName(list);
  }, [students, selectedClass, includeInactive]);

  const displayedStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return classStudents;
    return classStudents.filter(
      (s) =>
        String(s.name || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q)
    );
  }, [classStudents, searchQuery]);

  const daysInMonth = useMemo(() => {
    return new Date(selectedYear, selectedMonth + 1, 0).getDate();
  }, [selectedYear, selectedMonth]);

  const savedMonthlyDaysMap = useMemo(() => {
    return getSavedMonthlyEffectiveDays();
  }, [selectedMonth, kbmRefreshTick]);

  const officialEffectiveDays = useMemo(() => {
    return Math.max(0, Number(savedMonthlyDaysMap[selectedMonth] ?? 0));
  }, [savedMonthlyDaysMap, selectedMonth]);

  const savedMeetingDatesForMonth = useMemo(() => {
    return getSavedKbmMeetingDatesForMonth(selectedYear, selectedMonth);
  }, [selectedYear, selectedMonth, kbmRefreshTick]);

  const [effectiveDaysInput, setEffectiveDaysInput] = useState<number>(() => officialEffectiveDays);

  useEffect(() => {
    setEffectiveDaysInput(officialEffectiveDays);
  }, [officialEffectiveDays, selectedMonth]);

  const liveMonthlyDaysOverride = useMemo(() => {
    return {
      ...savedMonthlyDaysMap,
      [selectedMonth]: Math.max(0, Math.min(31, Number(effectiveDaysInput) || 0)),
    };
  }, [savedMonthlyDaysMap, selectedMonth, effectiveDaysInput]);

  const isKbmDirty = useMemo(() => {
    const sortedActive = [...activeDays].sort((a, b) => a - b);
    const sortedSaved = [...savedMeetingDatesForMonth].sort((a, b) => a - b);
    const datesChanged =
      sortedSaved.length === 0 ||
      sortedActive.length !== sortedSaved.length ||
      sortedActive.some((d, idx) => d !== sortedSaved[idx]);
    const acuanChanged = effectiveDaysInput !== officialEffectiveDays;
    return datesChanged || acuanChanged;
  }, [activeDays, savedMeetingDatesForMonth, effectiveDaysInput, officialEffectiveDays]);

  const waliKelas = useMemo(() => {
    if (!selectedClass) return null;
    return teachers.find(
      (t) =>
        t &&
        (matchClass(t.class, selectedClass) ||
          matchClass((t as any).waliKelas, selectedClass) ||
          matchClass((t as any).rombel, selectedClass))
    );
  }, [teachers, selectedClass]);

  const yearOptions = useMemo(() => {
    const cur = new Date().getFullYear();
    return Array.from({ length: 5 }, (_, i) => cur - 2 + i);
  }, []);

  // Load existing month attendance from DB & discover populated days
  const [savedDaysWithData, setSavedDaysWithData] = useState<number[]>([]);

  const loadMonthDataFromDb = useCallback(() => {
    const existingAbsensi = (db.get('absensi') as any[]) || [];
    const nextMatrix: Record<string, MatrixCellStatus> = {};
    const populatedDaySet = new Set<number>();
    const prefixYm = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-`;
    const cleanNisn = (v: any) => String(v ?? '').trim().replace(/^'+/, '');

    classStudents.forEach((stu) => {
      const sId = String(stu.id).trim();
      const sNisn = cleanNisn(stu.nisn || (stu as any).NISN || '');
      const sNis = cleanNisn(stu.nis || '');
      const sName = String(stu.name || '').trim().toLowerCase();

      existingAbsensi.forEach((rec: any) => {
        const rawD = rec.date || rec.Tanggal || rec.tanggal || rec.tgl || '';
        const stdD = standardizeDate(rawD) || rawD;
        if (!stdD.startsWith(prefixYm)) return;

        const aId = String(rec.studentId || rec.SiswaID || rec.siswaId || rec.id || '').trim();
        const aNisn = cleanNisn(rec.nisn || rec.NISN || '');
        const aNis = cleanNisn(rec.nis || '');
        const aName = String(rec.name || rec.NamaSiswa || rec.nama || '').trim().toLowerCase();

        const isMatch =
          (aId && aId === sId) ||
          (sNisn && aNisn === sNisn) ||
          (sNis && aNis === sNis) ||
          (sName && aName === sName);
        if (!isMatch) return;

        const stRaw = String(rec.status || rec.Status || '').trim().toUpperCase();
        let code: MatrixCellStatus = '';
        if (stRaw.startsWith('H') || stRaw.startsWith('T')) code = 'H';
        else if (stRaw.startsWith('S')) code = 'S';
        else if (stRaw.startsWith('I')) code = 'I';
        else if (stRaw.startsWith('A')) code = 'A';

        if (code) {
          nextMatrix[`${stu.id}__${stdD}`] = code;
          const dNum = parseInt(stdD.slice(8, 10), 10);
          if (!isNaN(dNum) && dNum >= 1 && dNum <= daysInMonth) {
            populatedDaySet.add(dNum);
          }
        }
      });
    });

    const populatedSorted = Array.from(populatedDaySet).sort((a, b) => a - b);
    const savedGlobalDates = getSavedKbmMeetingDatesForMonth(selectedYear, selectedMonth);
    setSavedDaysWithData(populatedSorted);
    setMatrixMap(nextMatrix);
    isDirtyRef.current = false;
    setIsDirty(false);

    if (savedGlobalDates.length > 0 && populatedSorted.length > 0) {
      setActiveDays(
        Array.from(new Set([...savedGlobalDates, ...populatedSorted])).sort((a, b) => a - b)
      );
    } else if (savedGlobalDates.length > 0) {
      setActiveDays(savedGlobalDates);
    } else if (populatedSorted.length > 0) {
      setActiveDays(populatedSorted);
    } else {
      // Default helpful preset: all weekends (Sabtu & Minggu) if no saved KBM schedule yet
      const defaultDays: number[] = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const dow = new Date(selectedYear, selectedMonth, d).getDay();
        if (dow === 0 || dow === 6) defaultDays.push(d);
      }
      setActiveDays(defaultDays);
    }
  }, [classStudents, selectedYear, selectedMonth, daysInMonth, absensiRefreshTick]);

  const classStudentSignature = useMemo(
    () => classStudents.map((s) => s.id).join(','),
    [classStudents]
  );

  useEffect(() => {
    const scopeKey = `${selectedClass}__${selectedYear}__${selectedMonth}__${includeInactive ? 1 : 0}__${classStudentSignature}__${absensiRefreshTick}`;
    if (lastScopeKeyRef.current !== scopeKey) {
      lastScopeKeyRef.current = scopeKey;
      loadMonthDataFromDb();
    }
  }, [
    selectedClass,
    selectedYear,
    selectedMonth,
    includeInactive,
    classStudentSignature,
    absensiRefreshTick,
    loadMonthDataFromDb,
  ]);

  // Save Tanggal Pertemuan KBM + Acuan Hari Efektif KBM globally for ALL classes
  const handleSaveGlobalKbmConfig = async (overrideEffectiveDays?: number) => {
    const targetEffectiveDays = Math.max(
      0,
      Math.min(31, Number(overrideEffectiveDays ?? effectiveDaysInput) || 0)
    );
    try {
      setIsSavingKbm(true);
      await saveGlobalKbmEffectiveDaysAndDates({
        year: selectedYear,
        monthIdx: selectedMonth,
        meetingDays: activeDays,
        monthEffectiveDays: targetEffectiveDays,
        tahunPelajaran: settings.tahunPelajaran || '2026/2027',
        savedBy: waliKelas?.name || 'Tim Kurikulum / Wali Kelas',
        currentSettings: settings,
        onUpdateSettings: setSettings,
      });
      setEffectiveDaysInput(targetEffectiveDays);
      setKbmRefreshTick((t) => t + 1);
      autoSyncEngine.pushSpecificTables(['SETTING']).catch(() => {});

      Swal.fire({
        icon: 'success',
        title: `Jadwal KBM & Acuan ${MONTH_NAMES_ID[selectedMonth]} Disimpan!`,
        html: `
          <div class="text-left text-xs text-slate-700 space-y-1.5">
            <p>Pengaturan telah disimpan <b>secara global dan berlaku untuk SEMUA KELAS</b>:</p>
            <div class="p-3 bg-indigo-50 border border-indigo-200 rounded-xl space-y-1">
              <div class="flex justify-between">
                <span class="text-slate-600 font-bold">Bulan / Tahun:</span>
                <span class="font-black text-indigo-900">${MONTH_NAMES_ID[selectedMonth]} ${selectedYear}</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-600 font-bold">Tanggal Pertemuan KBM:</span>
                <span class="font-black text-indigo-900">${activeDays.length} Tanggal (${activeDays.join(', ') || '-'})</span>
              </div>
              <div class="flex justify-between">
                <span class="text-slate-600 font-bold">Acuan Hari Efektif KBM:</span>
                <span class="font-black text-emerald-700">${targetEffectiveDays} Hari</span>
              </div>
            </div>
            <p class="text-[11px] text-emerald-700 font-bold">
              ✓ Saat pindah ke kelas lain, tanggal pertemuan ini otomatis muncul dan persentase seluruh kelas mengikuti acuan ini.
            </p>
          </div>
        `,
        confirmButtonColor: '#4f46e5',
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan Pengaturan KBM',
        text: err?.message || 'Terjadi kendala saat menyimpan tanggal pertemuan & acuan KBM.',
      });
    } finally {
      setIsSavingKbm(false);
    }
  };

  // Day preset helpers
  const applyDayPreset = (
    preset: 'saved-kbm' | 'saved' | 'weekends' | 'fri-sun' | 'mon-fri' | 'mon-sat' | 'all'
  ) => {
    if (preset === 'saved-kbm') {
      if (savedMeetingDatesForMonth.length > 0) {
        setActiveDays(savedMeetingDatesForMonth);
      } else {
        Swal.fire({
          icon: 'info',
          title: 'Belum Ada Tanggal KBM Tersimpan',
          text: 'Pilih tanggal pertemuan lalu klik "Simpan Tgl KBM & Acuan (Semua Kelas)".',
          timer: 2600,
          showConfirmButton: false,
        });
      }
      return;
    }

    if (preset === 'saved') {
      if (savedDaysWithData.length > 0) {
        setActiveDays(savedDaysWithData);
      } else {
        Swal.fire({
          icon: 'info',
          title: 'Belum Ada Tanggal Terisi',
          text: 'Bulan ini belum memiliki data absen kelas ini. Silakan pilih pola hari (misal: Sabtu & Minggu atau Senin–Jumat) atau klik angka tanggal secara manual.',
          timer: 2600,
          showConfirmButton: false,
        });
      }
      return;
    }

    const days: number[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const dow = new Date(selectedYear, selectedMonth, d).getDay(); // 0=Mg..6=Sb
      if (preset === 'all') days.push(d);
      else if (preset === 'weekends' && (dow === 0 || dow === 6)) days.push(d);
      else if (preset === 'fri-sun' && (dow === 5 || dow === 6 || dow === 0)) days.push(d);
      else if (preset === 'mon-fri' && dow >= 1 && dow <= 5) days.push(d);
      else if (preset === 'mon-sat' && dow >= 1 && dow <= 6) days.push(d);
    }
    setActiveDays(days);
  };

  const toggleDayColumn = (dayNum: number) => {
    setActiveDays((prev) =>
      prev.includes(dayNum)
        ? prev.filter((d) => d !== dayNum)
        : [...prev, dayNum].sort((a, b) => a - b)
    );
  };

  // Cell click handler obeying brushMode
  const handleCellClick = (studentId: string, ymd: string) => {
    const key = `${studentId}__${ymd}`;
    const current: MatrixCellStatus = matrixMap[key] || '';
    let next: MatrixCellStatus = '';

    if (brushMode === 'cycle') {
      const order: MatrixCellStatus[] = ['', 'H', 'S', 'I', 'A'];
      const idx = order.indexOf(current);
      next = order[(idx + 1) % order.length];
    } else if (brushMode === 'clear') {
      next = '';
    } else {
      next = current === brushMode ? '' : brushMode;
    }

    setMatrixMap((prev) => ({
      ...prev,
      [key]: next,
    }));
    isDirtyRef.current = true;
    setIsDirty(true);
  };

  // Fill all empty cells in currently activeDays as Hadir ('H')
  const handleFillEmptyAsHadir = () => {
    if (activeDays.length === 0 || displayedStudents.length === 0) return;
    setMatrixMap((prev) => {
      const next = { ...prev };
      displayedStudents.forEach((stu) => {
        activeDays.forEach((d) => {
          const ymd = toYmd(selectedYear, selectedMonth, d);
          const key = `${stu.id}__${ymd}`;
          if (!next[key]) {
            next[key] = 'H';
          }
        });
      });
      return next;
    });
    isDirtyRef.current = true;
    setIsDirty(true);
  };

  // Fill/clear entire column (all displayed students on date d) obeying active brushMode
  const handleColumnFillHadir = (dayNum: number) => {
    const ymd = toYmd(selectedYear, selectedMonth, dayNum);
    const targetStatus: MatrixCellStatus =
      brushMode === 'clear'
        ? ''
        : brushMode === 'S' || brushMode === 'I' || brushMode === 'A'
        ? brushMode
        : 'H';
    const allAlreadyTarget =
      targetStatus !== '' &&
      displayedStudents.every((stu) => matrixMap[`${stu.id}__${ymd}`] === targetStatus);
    const nextValue: MatrixCellStatus =
      brushMode === 'clear' ? '' : allAlreadyTarget ? '' : targetStatus;

    setMatrixMap((prev) => {
      const next = { ...prev };
      displayedStudents.forEach((stu) => {
        next[`${stu.id}__${ymd}`] = nextValue;
      });
      return next;
    });
    isDirtyRef.current = true;
    setIsDirty(true);
  };

  // Fill/clear entire row (student across all activeDays) obeying active brushMode
  const handleRowFillHadir = (studentId: string) => {
    if (activeDays.length === 0) return;
    const targetStatus: MatrixCellStatus =
      brushMode === 'clear'
        ? ''
        : brushMode === 'S' || brushMode === 'I' || brushMode === 'A'
        ? brushMode
        : 'H';
    const allAlreadyTarget =
      targetStatus !== '' &&
      activeDays.every(
        (d) => matrixMap[`${studentId}__${toYmd(selectedYear, selectedMonth, d)}`] === targetStatus
      );
    const nextValue: MatrixCellStatus =
      brushMode === 'clear' ? '' : allAlreadyTarget ? '' : targetStatus;

    setMatrixMap((prev) => {
      const next = { ...prev };
      activeDays.forEach((d) => {
        const ymd = toYmd(selectedYear, selectedMonth, d);
        next[`${studentId}__${ymd}`] = nextValue;
      });
      return next;
    });
    isDirtyRef.current = true;
    setIsDirty(true);
  };

  // Clear entire matrix for currently selected class + month (locally or permanently in Google Sheet)
  const handleClearClassMonth = async () => {
    if (classStudents.length === 0) return;
    const result = await Swal.fire({
      icon: 'warning',
      title: `Kosongkan Matriks ${formatClassLabel(selectedClass, true)}?`,
      html: `
        <div class="text-left text-xs text-slate-700 space-y-2">
          <p>Pilih cara mengosongkan absensi <b>${formatClassLabel(selectedClass, true)}</b> bulan <b>${MONTH_NAMES_ID[selectedMonth]} ${selectedYear}</b>:</p>
          <ul class="list-disc pl-4 space-y-1 text-[11px]">
            <li><b>Kosongkan &amp; Hapus Permanen</b>: langsung menghapus catatan kelas &amp; bulan ini di Google Sheet <code>ABSENSI</code>.</li>
            <li><b>Kosongkan di Tabel Saja</b>: hanya membersihkan tampilan agar Anda bisa mengisi ulang sebelum menekan Simpan.</li>
          </ul>
        </div>
      `,
      showCancelButton: true,
      showDenyButton: true,
      confirmButtonText: 'Kosongkan & Hapus Permanen',
      denyButtonText: 'Kosongkan di Tabel Saja',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#e11d48',
      denyButtonColor: '#4f46e5',
    });

    if (result.isDismissed) return;

    const clearedMap: Record<string, MatrixCellStatus> = { ...matrixMap };
    for (let d = 1; d <= daysInMonth; d++) {
      const ymd = toYmd(selectedYear, selectedMonth, d);
      classStudents.forEach((stu) => {
        clearedMap[`${stu.id}__${ymd}`] = '';
      });
    }
    setMatrixMap(clearedMap);

    if (result.isConfirmed) {
      await handleSaveMonthMatrix(clearedMap, { forceCloudClear: true });
    } else if (result.isDenied) {
      isDirtyRef.current = true;
      setIsDirty(true);
    }
  };

  const handlePullFreshSheets = async () => {
    try {
      setIsPullingSheets(true);
      const res = await pullFreshAbsensiFromSheets(students);
      isDirtyRef.current = false;
      setIsDirty(false);
      lastScopeKeyRef.current = '';
      setAbsensiRefreshTick((t) => t + 1);
      Swal.fire({
        icon: 'success',
        title: 'Sheet ABSENSI Disinkronkan!',
        text: res.message,
        timer: 2200,
        showConfirmButton: false,
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menarik Data Sheet',
        text: err?.message || 'Tidak dapat terhubung ke Sheet ABSENSI.',
      });
    } finally {
      setIsPullingSheets(false);
    }
  };

  const handleDownloadMatrixExcelTemplate = () => {
    if (classStudents.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Tidak Ada Siswa',
        text: 'Pilih kelas yang memiliki daftar siswa terlebih dahulu.',
      });
      return;
    }
    downloadMonthlyAttendanceTemplateExcel({
      className: selectedClass,
      monthIdx: selectedMonth,
      year: selectedYear,
      students: classStudents,
      activeDays,
      matrixMap,
    });
  };

  const handleUploadSpreadsheetFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setImportBusy(true);
      const result = await parseAttendanceSpreadsheetFile({
        file,
        students: classStudents.length > 0 ? students : students,
        selectedYear,
        selectedMonth,
      });
      setParsedImportResult(result);
    } catch (err: any) {
      setParsedImportResult({
        format: 'unknown',
        entries: [],
        matchedStudentCount: 0,
        unmatchedRows: [],
        detectedDays: [],
        error: err?.message || 'Gagal membaca file Excel/CSV.',
      });
    } finally {
      setImportBusy(false);
      e.target.value = '';
    }
  };

  const handleAnalyzePastedText = (textValue?: string) => {
    const targetText = textValue ?? pastedSheetText;
    if (!targetText.trim()) {
      setParsedImportResult(null);
      return;
    }
    const result = parseAttendancePastedText({
      text: targetText,
      students,
      selectedYear,
      selectedMonth,
    });
    setParsedImportResult(result);
  };

  const handleApplyParsedSpreadsheet = async (alsoSaveToSheets: boolean) => {
    if (!parsedImportResult || parsedImportResult.entries.length === 0) return;

    const nextMap: Record<string, MatrixCellStatus> = { ...matrixMap };
    const monthPrefix = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-`;
    let appliedCount = 0;

    parsedImportResult.entries.forEach((entry) => {
      if (entry.ymd.startsWith(monthPrefix)) {
        nextMap[`${entry.studentId}__${entry.ymd}`] = entry.status;
        appliedCount++;
      }
    });

    if (parsedImportResult.detectedDays.length > 0) {
      setActiveDays((prev) =>
        Array.from(new Set([...prev, ...parsedImportResult.detectedDays])).sort((a, b) => a - b)
      );
    }

    setMatrixMap(nextMap);
    isDirtyRef.current = true;
    setIsDirty(true);
    setShowImportModal(false);
    setParsedImportResult(null);
    setPastedSheetText('');

    if (alsoSaveToSheets) {
      await handleSaveMonthMatrix(nextMap);
    } else {
      Swal.fire({
        icon: 'success',
        title: 'Data Spreadsheet Diterapkan!',
        text: `${appliedCount} sel kehadiran berhasil dimasukkan ke tabel matriks. Klik "Simpan ${MONTH_NAMES_ID[selectedMonth]}" untuk menyimpannya permanen ke Google Sheets.`,
        confirmButtonColor: '#4f46e5',
      });
    }
  };

  // Save entire month for this class to DB & Google Sheet ABSENSI (WYSIWYG: hanya menyimpan activeDays yang dicentang)
  const handleSaveMonthMatrix = async (
    overrideMap?: Record<string, MatrixCellStatus>,
    options?: { forceCloudClear?: boolean }
  ) => {
    if (classStudents.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Tidak Ada Siswa',
        text: 'Tidak ada siswa terdaftar pada kelas ini.',
      });
      return;
    }

    try {
      setIsSaving(true);
      const sourceMatrix = overrideMap || matrixMap;
      const cleanNisn = (v: any) => String(v ?? '').trim().replace(/^'+/, '');
      const prefixYm = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-`;
      const nowIso = new Date().toISOString();
      const classStudentIds = new Set(classStudents.map((s) => String(s.id).trim()));
      const classStudentNisns = new Set(
        classStudents.map((s) => cleanNisn(s.nisn || (s as any).NISN || '')).filter(Boolean)
      );
      const classStudentNames = new Set(
        classStudents.map((s) => String(s.name || '').trim().toLowerCase())
      );

      // Hanya simpan tanggal yang sedang dipilih di Tanggal Pertemuan KBM (activeDays),
      // sehingga tanggal yang tidak dicentang / dihapus tidak diam-diam tersimpan kembali.
      const sortedActiveDays = Array.from(
        new Set(activeDays.filter((d) => d >= 1 && d <= daysInMonth))
      ).sort((a, b) => a - b);

      const newRecords: any[] = [];
      sortedActiveDays.forEach((d) => {
        const ymd = toYmd(selectedYear, selectedMonth, d);
        classStudents.forEach((stu) => {
          const st = sourceMatrix[`${stu.id}__${ymd}`] || '';
          if (!st) return;
          const statusLabel =
            st === 'S' ? 'Sakit' : st === 'I' ? 'Izin' : st === 'A' ? 'Alpa' : 'Hadir';
          newRecords.push({
            id: `abs-${stu.id}-${ymd}`,
            studentId: stu.id,
            nisn: cleanNisn(stu.nisn || (stu as any).NISN || stu.nis || '') || '-',
            name: stu.name,
            class: stu.class || selectedClass,
            date: ymd,
            time: '',
            status: st,
            statusLabel,
            note: '',
            session: 'Matriks Bulanan',
            method: 'Input Matriks 1 Bulan',
            recordedBy: waliKelas?.name || 'Wali Kelas',
            updatedAt: nowIso,
          });
        });
      });

      // Remove old records for this class in this month, then prepend newRecords
      const existingAll = (db.get('absensi') as any[]) || [];
      let hadPreviousSaved = false;
      const retainedOther = existingAll.filter((rec: any) => {
        const rawD = rec.date || rec.Tanggal || rec.tanggal || rec.tgl || '';
        const stdD = standardizeDate(rawD) || rawD;
        if (!stdD.startsWith(prefixYm)) return true;

        const aId = String(rec.studentId || rec.SiswaID || rec.siswaId || rec.id || '').trim();
        const aNisn = cleanNisn(rec.nisn || rec.NISN || '');
        const aName = String(rec.name || rec.NamaSiswa || rec.nama || '').trim().toLowerCase();
        const isThisClassStudent =
          classStudentIds.has(aId) ||
          (aNisn && classStudentNisns.has(aNisn)) ||
          classStudentNames.has(aName);
        if (isThisClassStudent) hadPreviousSaved = true;
        return !isThisClassStudent;
      });

      const merged = [...newRecords, ...retainedOther];
      db.set('absensi', merged, { skipPush: true });
      db.set('attendances', merged, { skipPush: true });
      autoSyncEngine.markTableSavedLocally('ABSENSI', 120000);
      autoSyncEngine.markTableSavedLocally('REKAP_PRESENSI', 120000);
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'absensi', skipPush: true } }));

      let gasSuccess = false;
      let gasMessage = '';
      if (newRecords.length > 0 || hadPreviousSaved || savedDaysWithData.length > 0 || options?.forceCloudClear) {
        try {
          const resp = await fetch('/api/absensi/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              records: newRecords,
              date: `${prefixYm}01`,
              classId: selectedClass,
              clearScope: {
                monthPrefix: prefixYm,
                studentIds: Array.from(classStudentIds),
                nisns: Array.from(classStudentNisns),
                names: Array.from(classStudentNames),
              },
              spreadsheetId:
                settings.spreadsheetId || '1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro',
              scriptUrl: settings.scriptUrl,
            }),
          });
          const resData = await resp.json();
          if (resData.success && !resData.isGasOffline) {
            gasSuccess = true;
            gasMessage = resData.message || '';
          } else {
            gasMessage = resData.error || 'Apps Script belum merespons';
            autoSyncEngine.queueDbKey('absensi');
          }
        } catch (err: any) {
          gasMessage = err?.message || 'Koneksi sync tertunda';
          autoSyncEngine.queueDbKey('absensi');
        }
      }

      isDirtyRef.current = false;
      setIsDirty(false);
      // Bersihkan sisa sel pada tanggal yang tidak termasuk activeDays agar tampilan lokal konsisten dengan Google Sheet
      const activeDaySet = new Set(sortedActiveDays);
      setMatrixMap((prev) => {
        const cleaned = { ...prev };
        for (let d = 1; d <= daysInMonth; d++) {
          if (!activeDaySet.has(d)) {
            const ymd = toYmd(selectedYear, selectedMonth, d);
            classStudents.forEach((stu) => {
              delete cleaned[`${stu.id}__${ymd}`];
            });
          }
        }
        return cleaned;
      });
      setSavedDaysWithData(
        Array.from(new Set(newRecords.map((r) => parseInt(r.date.slice(8, 10), 10)))).sort(
          (a, b) => a - b
        )
      );

      Swal.fire({
        icon: gasSuccess || (newRecords.length === 0 && !hadPreviousSaved && !options?.forceCloudClear) ? 'success' : 'info',
        title: `Matriks ${MONTH_NAMES_ID[selectedMonth]} ${selectedYear} Tersimpan!`,
        html: `
          <div class="text-xs text-slate-700 space-y-1.5">
            <p>Kelas <b>${formatClassLabel(selectedClass, true)}</b> • <b>${newRecords.length}</b> catatan kehadiran berhasil disimpan &amp; dilindungi dari overwrite cache.</p>
            ${
              (newRecords.length > 0 || hadPreviousSaved || options?.forceCloudClear) && !gasSuccess
                ? `<p class="text-amber-700">Catatan sync Google Sheet: ${gasMessage}</p>`
                : ''
            }
          </div>
        `,
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan Matriks',
        text: err?.message || 'Terjadi kendala saat menyimpan matriks bulanan.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in">
      {/* Banner */}
      <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-violet-700 rounded-3xl p-5 sm:p-6 text-white shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-xl text-indigo-50 text-[11px] font-black uppercase tracking-wider mb-2">
              <Sparkles size={13} className="text-amber-300" /> Mode Buku Absen Bulanan • 1 Kelas 1 Layar
            </div>
            <h2 className="text-lg sm:text-2xl font-black tracking-tight">
              Input Matriks Kehadiran 1 Bulan Sekaligus
            </h2>
            <p className="text-xs sm:text-sm text-indigo-100/90 mt-1 max-w-2xl font-medium">
              Cocok untuk rapel absen kertas! Pilih kelas &amp; bulan, centang tanggal pertemuan KBM, klik <strong>&ldquo;Isi Sel Kosong Jadi Hadir (H)&rdquo;</strong>, lalu tap hanya yang Sakit / Izin / Alpa saja.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePullFreshSheets}
              disabled={isPullingSheets}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white text-indigo-800 hover:bg-indigo-50 rounded-xl text-xs font-black shadow-xs transition cursor-pointer disabled:opacity-60"
              title="Tarik data terbaru hasil edit langsung dari Sheet ABSENSI Google Spreadsheet"
            >
              <RefreshCw size={13} className={isPullingSheets ? 'animate-spin' : ''} />
              <span>{isPullingSheets ? 'Menarik Sheet...' : 'Tarik Segar dari Sheet'}</span>
            </button>
            <a
              href={`https://docs.google.com/spreadsheets/d/${
                settings.spreadsheetId || '1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro'
              }/edit`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/15 hover:bg-white/25 text-white rounded-xl text-xs font-bold border border-white/25 transition shrink-0"
            >
              <span>Buka Sheet ABSENSI</span>
              <ExternalLink size={13} />
            </a>
          </div>
        </div>
      </div>

      {/* Filter Kelas, Bulan, Tahun, Pencarian */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="text-[11px] font-black text-slate-600 uppercase tracking-wider block mb-1.5">
              1. Pilih Kelas
            </label>
            <CustomDropdown
              id="matrix-select-class"
              value={selectedClass}
              onChange={(val) => setSelectedClass(val)}
              options={classDropdownOptions}
              searchable={classDropdownOptions.length > 5}
            />
          </div>

          <div>
            <label className="text-[11px] font-black text-slate-600 uppercase tracking-wider block mb-1.5">
              2. Pilih Bulan
            </label>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs sm:text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {MONTH_NAMES_ID.map((m, idx) => (
                <option key={m} value={idx}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-black text-slate-600 uppercase tracking-wider block mb-1.5">
              3. Tahun Kalender
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs sm:text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-[11px] font-black text-slate-600 uppercase tracking-wider block mb-1.5">
              4. Cari Siswa
            </label>
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nama / NISN..."
                className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
        </div>

        {/* Picker Tanggal KBM & Acuan Hari Efektif KBM Global (Semua Kelas) */}
        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-3">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Calendar size={15} className="text-indigo-600" />
              <span className="text-xs font-black text-slate-800">
                Tanggal Pertemuan KBM ({activeDays.length} hari dipilih)
              </span>
              {savedMeetingDatesForMonth.length > 0 && !isKbmDirty ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10.5px] font-black">
                  <Check size={11} /> Tersimpan Global (Semua Kelas)
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10.5px] font-black">
                  Belum Disimpan Global
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 bg-white px-3 py-2 rounded-2xl border border-indigo-200/80 shadow-2xs">
              <label className="text-[11px] font-black text-indigo-900 whitespace-nowrap">
                Acuan Hari Efektif {MONTH_NAMES_ID[selectedMonth]} (Semua Kelas):
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={31}
                  value={effectiveDaysInput}
                  onChange={(e) => {
                    const v = Math.max(0, Math.min(31, parseInt(e.target.value, 10) || 0));
                    setEffectiveDaysInput(v);
                  }}
                  className="w-16 px-2 py-1 rounded-xl border border-indigo-300 bg-indigo-50/60 text-center text-xs font-black text-indigo-950 focus:outline-none focus:ring-2 focus:ring-indigo-500 tabular-nums"
                />
                <span className="text-[11px] font-bold text-slate-600">Hari</span>
              </div>
              {activeDays.length > 0 && effectiveDaysInput !== activeDays.length && (
                <button
                  type="button"
                  onClick={() => setEffectiveDaysInput(activeDays.length)}
                  className="px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10.5px] font-black cursor-pointer transition"
                  title="Samakan Acuan Hari Efektif dengan jumlah tanggal yang dipilih"
                >
                  Samakan ({activeDays.length} Hari)
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSaveGlobalKbmConfig()}
                disabled={isSavingKbm}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-black shadow-xs transition cursor-pointer"
                title="Simpan Tanggal Pertemuan KBM dan Acuan Hari Efektif bulan ini untuk seluruh kelas"
              >
                <BookmarkCheck size={13} />
                <span>
                  {isSavingKbm ? 'Menyimpan...' : 'Simpan Tgl KBM & Acuan (Semua Kelas)'}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
            <div className="flex flex-wrap items-center gap-1.5">
              {savedMeetingDatesForMonth.length > 0 && (
                <button
                  type="button"
                  onClick={() => applyDayPreset('saved-kbm')}
                  className="px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-[11px] font-black text-indigo-800 cursor-pointer"
                >
                  Jadwal KBM Tersimpan ({savedMeetingDatesForMonth.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => applyDayPreset('saved')}
                className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 text-[11px] font-bold text-slate-700 cursor-pointer"
              >
                Tgl Terisi Kelas Ini ({savedDaysWithData.length})
              </button>
              <button
                type="button"
                onClick={() => applyDayPreset('weekends')}
                className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 text-[11px] font-bold text-slate-700 cursor-pointer"
              >
                Sabtu &amp; Minggu
              </button>
              <button
                type="button"
                onClick={() => applyDayPreset('fri-sun')}
                className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 text-[11px] font-bold text-slate-700 cursor-pointer"
              >
                Jumat–Minggu
              </button>
              <button
                type="button"
                onClick={() => applyDayPreset('mon-fri')}
                className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 text-[11px] font-bold text-slate-700 cursor-pointer"
              >
                Senin–Jumat
              </button>
              <button
                type="button"
                onClick={() => applyDayPreset('mon-sat')}
                className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 text-[11px] font-bold text-slate-700 cursor-pointer"
              >
                Senin–Sabtu
              </button>
              <button
                type="button"
                onClick={() => applyDayPreset('all')}
                className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 text-[11px] font-bold text-slate-700 cursor-pointer"
              >
                Semua (1–{daysInMonth})
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowDayPicker((v) => !v)}
              className="px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700 text-[11px] font-black cursor-pointer"
            >
              {showDayPicker ? 'Sembunyikan Kalender' : 'Pilih Tgl Manual'}
            </button>
          </div>

          {showDayPicker && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                const dow = new Date(selectedYear, selectedMonth, d).getDay();
                const isSelected = activeDays.includes(d);
                const hasSaved = savedDaysWithData.includes(d);
                const isSavedGlobalKbm = savedMeetingDatesForMonth.includes(d);
                const isWeekend = dow === 0 || dow === 6;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleDayColumn(d)}
                    className={`relative w-10 py-1.5 rounded-xl border text-center transition cursor-pointer flex flex-col items-center leading-tight ${
                      isSelected
                        ? 'bg-indigo-600 border-indigo-600 text-white shadow-2xs'
                        : isWeekend
                        ? 'bg-amber-50/70 border-amber-200 text-amber-900 hover:bg-amber-100'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                    title={`${d} ${MONTH_NAMES_ID[selectedMonth]} ${selectedYear}${
                      isSavedGlobalKbm ? ' • Jadwal KBM Tersimpan (Semua Kelas)' : ''
                    }${hasSaved ? ' • Ada Presensi Kelas Ini' : ''}`}
                  >
                    <span className="text-[9px] font-bold opacity-80">{DAY_SHORT_ID[dow]}</span>
                    <span className="text-xs font-black tabular-nums">{d}</span>
                    {(hasSaved || isSavedGlobalKbm) && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full mt-0.5 ${
                          hasSaved
                            ? isSelected
                              ? 'bg-emerald-300'
                              : 'bg-emerald-500'
                            : isSelected
                            ? 'bg-amber-300'
                            : 'bg-indigo-500'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Brush Mode & Bulk Fill Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-black text-slate-600 uppercase tracking-wider flex items-center gap-1 mr-1">
              <Paintbrush size={13} className="text-indigo-600" /> Kuas Klik:
            </span>
            {(
              [
                { id: 'cycle', label: 'Putar (H→S→I→A)', activeClass: 'bg-indigo-600 text-white border-indigo-600' },
                { id: 'H', label: 'H (Hadir)', activeClass: 'bg-emerald-600 text-white border-emerald-600' },
                { id: 'S', label: 'S (Sakit)', activeClass: 'bg-amber-500 text-white border-amber-500' },
                { id: 'I', label: 'I (Izin)', activeClass: 'bg-blue-600 text-white border-blue-600' },
                { id: 'A', label: 'A (Alpa)', activeClass: 'bg-rose-600 text-white border-rose-600' },
                { id: 'clear', label: 'Hapus (-)', activeClass: 'bg-slate-700 text-white border-slate-700' },
              ] as Array<{ id: BrushMode; label: string; activeClass: string }>
            ).map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setBrushMode(b.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-black border transition cursor-pointer ${
                  brushMode === b.id
                    ? b.activeClass
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 mr-1 cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600"
              />
              <span>Termasuk Tidak Aktif</span>
            </label>

            <button
              type="button"
              onClick={handleDownloadMatrixExcelTemplate}
              disabled={classStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 disabled:opacity-45 rounded-xl text-xs font-black transition cursor-pointer"
              title="Unduh file Excel template siap isi untuk kelas & bulan ini"
            >
              <FileSpreadsheet size={14} />
              <span>Template Excel</span>
            </button>

            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 rounded-xl text-xs font-black transition cursor-pointer"
              title="Upload file Excel/CSV atau Copy-Paste langsung tabel dari Google Sheets / Excel"
            >
              <ClipboardPaste size={14} />
              <span>Impor / Paste Sheet</span>
            </button>

            <button
              type="button"
              onClick={handleFillEmptyAsHadir}
              disabled={activeDays.length === 0 || displayedStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white rounded-xl text-xs font-black shadow-xs transition cursor-pointer"
            >
              <CheckCircle2 size={14} />
              <span>Isi Sel Kosong Jadi Hadir (H)</span>
            </button>

            <button
              type="button"
              onClick={handleClearClassMonth}
              disabled={classStudents.length === 0 || isSaving}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 disabled:opacity-45 rounded-xl text-xs font-black transition cursor-pointer"
              title="Kosongkan seluruh isian matriks kelas & bulan ini (bisa di tabel saja atau sekalian hapus permanen di Google Sheet)"
            >
              <Trash2 size={13} />
              <span>Kosongkan Bulan Ini</span>
            </button>

            <button
              type="button"
              onClick={loadMonthDataFromDb}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              title="Kembalikan ke data tersimpan"
            >
              <RotateCcw size={13} />
              <span>Muat Ulang</span>
            </button>

            <button
              type="button"
              onClick={() => handleSaveMonthMatrix()}
              disabled={isSaving || classStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-sm transition cursor-pointer"
            >
              <Save size={14} />
              <span>{isSaving ? 'Menyimpan...' : `Simpan ${MONTH_NAMES_ID[selectedMonth]}`}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Matrix Table */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-black text-slate-800">
            <Users size={15} className="text-indigo-600" />
            <span>
              {formatClassLabel(selectedClass, true)} • {MONTH_NAMES_ID[selectedMonth]} {selectedYear} ({displayedStudents.length} Siswa)
            </span>
            {isDirty && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                Ada Perubahan Belum Disimpan
              </span>
            )}
          </div>
          <span className="text-[11px] font-semibold text-slate-500">
            Klik angka tanggal di header kolom atau tombol samping nama untuk mengisi/menghapus massal sesuai kuas aktif, atau klik sel satu per satu.
          </span>
        </div>

        {displayedStudents.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-400 font-semibold">
            Tidak ada siswa terdaftar pada kelas atau pencarian ini.
          </div>
        ) : activeDays.length === 0 ? (
          <div className="p-12 text-center text-xs text-slate-500 font-semibold">
            Pilih minimal 1 tanggal pertemuan di atas (misalnya klik tombol preset <strong>Sabtu &amp; Minggu</strong> atau <strong>Senin–Jumat</strong>).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/90 border-b border-slate-200 text-slate-700">
                  <th className="sticky left-0 z-20 bg-slate-100 py-2.5 px-2.5 text-center font-black w-10 border-r border-slate-200">
                    No
                  </th>
                  <th className="sticky left-10 z-20 bg-slate-100 py-2.5 px-3 text-left font-black min-w-[200px] border-r border-slate-200">
                    Nama Siswa
                  </th>
                  {activeDays.map((d) => {
                    const dow = new Date(selectedYear, selectedMonth, d).getDay();
                    return (
                      <th
                        key={d}
                        className="py-1.5 px-1 text-center font-black min-w-[40px] border-r border-slate-200"
                      >
                        <button
                          type="button"
                          onClick={() => handleColumnFillHadir(d)}
                          className={`w-full py-1 rounded-lg transition cursor-pointer flex flex-col items-center leading-tight ${
                            brushMode === 'clear'
                              ? 'hover:bg-rose-100 text-slate-800 hover:text-rose-800'
                              : 'hover:bg-emerald-100 text-slate-800 hover:text-emerald-900'
                          }`}
                          title={
                            brushMode === 'clear'
                              ? `Klik untuk mengosongkan seluruh tanggal ${d}`
                              : `Klik untuk mengisi/toggle seluruh tanggal ${d} sesuai kuas aktif (${
                                  brushMode === 'cycle' ? 'H' : brushMode
                                })`
                          }
                        >
                          <span className="text-[9px] font-bold text-slate-500">
                            {DAY_SHORT_ID[dow]}
                          </span>
                          <span className="text-xs font-black tabular-nums">{d}</span>
                        </button>
                      </th>
                    );
                  })}
                  <th className="py-2 px-2 text-center font-black text-emerald-700 bg-emerald-50/70 w-9 border-r border-slate-200">
                    H
                  </th>
                  <th className="py-2 px-2 text-center font-black text-amber-700 bg-amber-50/70 w-9 border-r border-slate-200">
                    S
                  </th>
                  <th className="py-2 px-2 text-center font-black text-blue-700 bg-blue-50/70 w-9 border-r border-slate-200">
                    I
                  </th>
                  <th className="py-2 px-2 text-center font-black text-rose-700 bg-rose-50/70 w-9 border-r border-slate-200">
                    A
                  </th>
                  <th className="py-2 px-2.5 text-center font-black text-indigo-800 bg-indigo-50/80 min-w-[54px]">
                    %
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedStudents.map((stu, idx) => {
                  let h = 0;
                  let s = 0;
                  let iz = 0;
                  let a = 0;
                  activeDays.forEach((d) => {
                    const st = matrixMap[`${stu.id}__${toYmd(selectedYear, selectedMonth, d)}`] || '';
                    if (st === 'H') h++;
                    else if (st === 'S') s++;
                    else if (st === 'I') iz++;
                    else if (st === 'A') a++;
                  });
                  const totalLogged = h + s + iz + a;
                  const activeStartDate = resolveStudentActiveStartDate(stu);
                  const stuEffDays = getEffectiveDaysForMonth(
                    selectedMonth,
                    selectedYear,
                    liveMonthlyDaysOverride,
                    activeStartDate,
                    totalLogged
                  );
                  const pct = calculateSmartPercentage(h, s, iz, stuEffDays);
                  const rowBtnLabel =
                    brushMode === 'clear'
                      ? 'Kosongkan'
                      : brushMode === 'S' || brushMode === 'I' || brushMode === 'A'
                      ? `Semua ${brushMode}`
                      : 'Semua H';

                  return (
                    <tr key={stu.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="sticky left-0 z-10 bg-white py-2 px-2.5 text-center font-bold text-slate-400 border-r border-slate-200 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="sticky left-10 z-10 bg-white py-2 px-3 border-r border-slate-200">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-extrabold text-slate-900 truncate max-w-[155px]">
                              {stu.name}
                            </p>
                            <p className="text-[10px] font-mono text-slate-400">
                              {stu.nisn || stu.nis || '-'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRowFillHadir(stu.id)}
                            className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-black shrink-0 cursor-pointer ${
                              brushMode === 'clear'
                                ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                            }`}
                            title={
                              brushMode === 'clear'
                                ? `Kosongkan semua tanggal terpilih untuk ${stu.name}`
                                : `Isi/toggle semua tanggal terpilih untuk ${stu.name} sesuai kuas aktif`
                            }
                          >
                            {rowBtnLabel}
                          </button>
                        </div>
                      </td>

                      {activeDays.map((d) => {
                        const ymd = toYmd(selectedYear, selectedMonth, d);
                        const val: MatrixCellStatus = matrixMap[`${stu.id}__${ymd}`] || '';
                        const cellCls =
                          val === 'H'
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                            : val === 'S'
                            ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                            : val === 'I'
                            ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                            : val === 'A'
                            ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                            : 'bg-slate-50 text-slate-300 border-slate-200 hover:border-indigo-300 hover:text-indigo-500';
                        return (
                          <td key={d} className="p-1 text-center border-r border-slate-100">
                            <button
                              type="button"
                              onClick={() => handleCellClick(stu.id, ymd)}
                              className={`w-8 h-8 rounded-xl border font-black text-xs transition active:scale-90 cursor-pointer ${cellCls}`}
                            >
                              {val || '·'}
                            </button>
                          </td>
                        );
                      })}

                      <td className="py-2 px-2 text-center font-black text-emerald-700 bg-emerald-50/40 border-r border-slate-200 tabular-nums">
                        {h}
                      </td>
                      <td className="py-2 px-2 text-center font-black text-amber-700 bg-amber-50/40 border-r border-slate-200 tabular-nums">
                        {s}
                      </td>
                      <td className="py-2 px-2 text-center font-black text-blue-700 bg-blue-50/40 border-r border-slate-200 tabular-nums">
                        {iz}
                      </td>
                      <td className="py-2 px-2 text-center font-black text-rose-700 bg-rose-50/40 border-r border-slate-200 tabular-nums">
                        {a}
                      </td>
                      <td className="py-2 px-2.5 text-center font-black text-indigo-900 bg-indigo-50/50 tabular-nums">
                        {pct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Impor File Excel/CSV atau Copy-Paste Langsung dari Google Sheets */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white w-full max-w-3xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-700 to-violet-700 text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-black">
                  Impor / Paste Presensi dari Excel atau Google Sheets
                </h3>
                <p className="text-xs text-indigo-100 mt-0.5">
                  Kelas {formatClassLabel(selectedClass, true)} • {MONTH_NAMES_ID[selectedMonth]} {selectedYear}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowImportModal(false);
                  setParsedImportResult(null);
                }}
                className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              {/* Cara 1: Upload File Excel/CSV */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-black text-slate-900 flex items-center gap-1.5">
                    <Upload size={15} className="text-indigo-600" />
                    <span>Cara 1: Upload File Excel / CSV (.xlsx / .csv)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadMatrixExcelTemplate}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-black cursor-pointer"
                  >
                    <FileSpreadsheet size={12} />
                    <span>Unduh Template Kelas Ini</span>
                  </button>
                </div>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleUploadSpreadsheetFile}
                  disabled={importBusy}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-black file:bg-indigo-600 file:text-white hover:file:bg-indigo-700 cursor-pointer"
                />
              </div>

              {/* Cara 2: Copy-Paste Langsung dari Google Sheets / Excel */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-black text-slate-900 flex items-center gap-1.5">
                    <ClipboardPaste size={15} className="text-violet-600" />
                    <span>Cara 2: Blok &amp; Copy di Google Sheets / Excel, lalu Paste di Sini</span>
                  </div>
                  {pastedSheetText && (
                    <button
                      type="button"
                      onClick={() => {
                        setPastedSheetText('');
                        setParsedImportResult(null);
                      }}
                      className="text-[11px] font-bold text-slate-500 hover:text-rose-600 cursor-pointer"
                    >
                      Bersihkan
                    </button>
                  )}
                </div>
                <textarea
                  rows={5}
                  value={pastedSheetText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPastedSheetText(val);
                    handleAnalyzePastedText(val);
                  }}
                  placeholder={`Tempel (Ctrl+V) tabel dari Excel atau Google Sheets ke kotak ini (ikut sertakan baris judul kolom).\nMendukung tabel Matriks (Nama/NISN × Tanggal) maupun baris Sheet ABSENSI (Tanggal, NamaSiswa/NISN, Status).`}
                  className="w-full p-3 rounded-2xl border border-slate-300 bg-slate-50 font-mono text-[11px] text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* Preview Hasil Parsing */}
              {parsedImportResult && (
                <div
                  className={`rounded-2xl border p-4 space-y-2 ${
                    parsedImportResult.error || parsedImportResult.entries.length === 0
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  {parsedImportResult.error ? (
                    <p className="font-bold">{parsedImportResult.error}</p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-black">
                          ✓ Terbaca {parsedImportResult.entries.length} sel kehadiran ({parsedImportResult.matchedStudentCount} siswa cocok)
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-white/80 text-[10.5px] font-black border border-emerald-200">
                          Format: {parsedImportResult.format === 'matrix' ? 'Matriks Bulanan' : 'Tabel Sheet ABSENSI'}
                        </span>
                      </div>
                      {parsedImportResult.detectedDays.length > 0 && (
                        <p className="text-[11px] font-semibold">
                          Tanggal terdeteksi di bulan {MONTH_NAMES_ID[selectedMonth]}:{' '}
                          <strong>{parsedImportResult.detectedDays.join(', ')}</strong>
                        </p>
                      )}
                      {parsedImportResult.unmatchedRows.length > 0 && (
                        <p className="text-[11px] text-amber-800 font-semibold">
                          {parsedImportResult.unmatchedRows.length} baris tidak cocok dengan nama/NISN siswa (contoh: {parsedImportResult.unmatchedRows.slice(0, 3).join(', ')}).
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Panduan Isi Langsung di Google Sheet ABSENSI */}
              <div className="rounded-2xl bg-indigo-50/70 border border-indigo-200 p-4 space-y-1.5 text-[11px] text-indigo-950">
                <div className="font-black flex items-center gap-1.5 text-indigo-900">
                  <Info size={14} />
                  <span>Tips Jika Mengisi Langsung di Google Sheet ABSENSI:</span>
                </div>
                <p>
                  Cukup isi kolom <strong>Tanggal</strong> (format <code>YYYY-MM-DD</code>, misal <code>2026-11-07</code>),{' '}
                  <strong>NISN</strong> atau <strong>NamaSiswa</strong>, dan <strong>Status</strong> (<code>Hadir</code> / <code>Sakit</code> / <code>Izin</code> / <code>Alpa</code> atau singkat <code>H/S/I/A</code>). Kolom <code>AbsenID</code> &amp; <code>JamMasuk</code> boleh dikosongkan, lalu klik tombol <strong>&ldquo;Tarik Segar dari Sheet&rdquo;</strong>.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowImportModal(false);
                  setParsedImportResult(null);
                }}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={!parsedImportResult || parsedImportResult.entries.length === 0 || isSaving}
                onClick={() => handleApplyParsedSpreadsheet(false)}
                className="px-4 py-2 rounded-xl bg-indigo-100 hover:bg-indigo-200 disabled:opacity-45 text-indigo-900 text-xs font-black cursor-pointer"
              >
                Terapkan ke Matriks Saja
              </button>
              <button
                type="button"
                disabled={!parsedImportResult || parsedImportResult.entries.length === 0 || isSaving}
                onClick={() => handleApplyParsedSpreadsheet(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-black shadow-xs cursor-pointer"
              >
                <Save size={14} />
                <span>Terapkan &amp; Simpan ke Google Sheets</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
