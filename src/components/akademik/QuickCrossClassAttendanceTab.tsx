import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Swal from 'sweetalert2';
import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HeartPulse,
  FileText,
  XCircle,
  Search,
  Users,
  Save,
  Sparkles,
  Trash2,
  CheckCheck,
  Layers,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { Student } from '../../types';
import {
  formatClassLabel,
  getAllClasses,
  getLocalDateString,
  getTodayDateString,
  matchClass,
  matchStatusActive,
  sortStudentsByStatusAndName,
  standardizeDate,
} from '../../lib/utils';
import { autoSyncEngine } from '../../data/autoSyncEngine';
import { pullFreshAbsensiFromSheets } from '../../lib/attendanceSpreadsheetHelper';
import StudentPhoto from './StudentPhoto';

export type ExceptionStatus = 'S' | 'I' | 'A';

interface ExceptionItem {
  studentId: string;
  status: ExceptionStatus;
  note: string;
}

function resolveJenjangGroup(cls: string): 'Paket A' | 'Paket B' | 'Paket C' | 'Lainnya' {
  const low = String(cls || '').toLowerCase();
  const numMatch = low.match(/\d+/);
  const num = numMatch ? parseInt(numMatch[0], 10) : NaN;
  if (low.includes('paket a') || (!isNaN(num) && num >= 1 && num <= 6)) return 'Paket A';
  if (low.includes('paket b') || (!isNaN(num) && num >= 7 && num <= 9)) return 'Paket B';
  if (low.includes('paket c') || (!isNaN(num) && num >= 10 && num <= 12)) return 'Paket C';
  return 'Lainnya';
}

export default function QuickCrossClassAttendanceTab() {
  const { students, teachers, settings } = useStore();
  const allClasses = useMemo(() => getAllClasses(students), [students]);

  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayDateString());
  const [selectedClasses, setSelectedClasses] = useState<string[]>(() => allClasses);
  const [includeInactive, setIncludeInactive] = useState<boolean>(false);
  const [autoMarkRemainingHadir, setAutoMarkRemainingHadir] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [exceptionsMap, setExceptionsMap] = useState<Record<string, ExceptionItem>>({});
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isPullingSheets, setIsPullingSheets] = useState<boolean>(false);
  const [lastSaveInfo, setLastSaveInfo] = useState<string>('');

  // Keep selectedClasses initialized when allClasses loads
  useEffect(() => {
    if (allClasses.length > 0 && selectedClasses.length === 0) {
      setSelectedClasses(allClasses);
    }
  }, [allClasses]);

  const classStudentCounts = useMemo(() => {
    const map = new Map<string, number>();
    allClasses.forEach((cls) => {
      const cnt = students.filter((s) => {
        if (!s) return false;
        if (!includeInactive && !matchStatusActive(s.status)) return false;
        return matchClass(s.class, cls);
      }).length;
      map.set(cls, cnt);
    });
    return map;
  }, [allClasses, students, includeInactive]);

  const targetStudents: Student[] = useMemo(() => {
    if (selectedClasses.length === 0) return [];
    const list = students.filter((s) => {
      if (!s) return false;
      if (!includeInactive && !matchStatusActive(s.status)) return false;
      return selectedClasses.some((cls) => matchClass(s.class, cls));
    });
    return sortStudentsByStatusAndName(list);
  }, [students, selectedClasses, includeInactive]);

  // Load existing attendance & approved Perizinan for selectedDate
  const loadExistingForDate = useCallback(() => {
    const stdDate = standardizeDate(selectedDate) || selectedDate;
    const absensi = (db.get('absensi') as any[]) || [];
    const nextExceptions: Record<string, ExceptionItem> = {};
    let existingCount = 0;

    targetStudents.forEach((s) => {
      const sId = String(s.id).trim();
      const sNisn = String(s.nisn || (s as any).NISN || '').trim();
      const sNis = String(s.nis || '').trim();
      const sName = String(s.name || '').trim().toLowerCase();

      const rec = absensi.find((a: any) => {
        const rawD = a.date || a.Tanggal || a.tanggal || a.tgl || '';
        const aD = standardizeDate(rawD) || rawD;
        if (aD !== stdDate) return false;
        const aId = String(a.studentId || a.SiswaID || a.siswaId || a.id || '').trim();
        const aNisn = String(a.nisn || a.NISN || '').trim();
        const aNis = String(a.nis || '').trim();
        const aName = String(a.name || a.NamaSiswa || a.nama || '').trim().toLowerCase();
        return (
          (aId && aId === sId) ||
          (sNisn && aNisn === sNisn) ||
          (sNis && aNis === sNis) ||
          (sName && aName === sName)
        );
      });

      if (rec) {
        existingCount++;
        const stRaw = String(rec.status || rec.Status || '').trim().toUpperCase();
        if (stRaw.startsWith('S')) {
          nextExceptions[s.id] = {
            studentId: s.id,
            status: 'S',
            note: rec.note || rec.Keterangan || '',
          };
        } else if (stRaw.startsWith('I')) {
          nextExceptions[s.id] = {
            studentId: s.id,
            status: 'I',
            note: rec.note || rec.Keterangan || '',
          };
        } else if (stRaw.startsWith('A')) {
          nextExceptions[s.id] = {
            studentId: s.id,
            status: 'A',
            note: rec.note || rec.Keterangan || '',
          };
        }
      }
    });

    setExceptionsMap(nextExceptions);
    setLastSaveInfo(
      existingCount > 0
        ? `Ditemukan ${existingCount} data presensi tersimpan pada tanggal ini.`
        : ''
    );
  }, [selectedDate, targetStudents]);

  useEffect(() => {
    loadExistingForDate();
  }, [loadExistingForDate]);

  useEffect(() => {
    const onDbUpdated = (e: any) => {
      const k = e?.detail?.key;
      if (!k || k === 'absensi' || k === 'all_synced') {
        loadExistingForDate();
      }
    };
    window.addEventListener('erp-db-updated', onDbUpdated);
    return () => window.removeEventListener('erp-db-updated', onDbUpdated);
  }, [loadExistingForDate]);

  const handlePullFreshSheets = async () => {
    try {
      setIsPullingSheets(true);
      const res = await pullFreshAbsensiFromSheets(students);
      loadExistingForDate();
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

  // Approved Perizinan suggestions on selectedDate
  const perizinanTodaySuggestions = useMemo(() => {
    const stdDate = standardizeDate(selectedDate) || selectedDate;
    const rawPerizinan = [
      ...((db.get('PERIZINAN') as any[]) || []),
      ...((db.get('perizinan_siswa') as any[]) || []),
      ...((db.get('perizinan') as any[]) || []),
    ];
    const matches: Array<{ student: Student; status: ExceptionStatus; note: string }> = [];
    const seenIds = new Set<string>();

    rawPerizinan.forEach((p: any) => {
      if (!p) return;
      const startD = standardizeDate(p.tanggalMulai || p.tanggal || p.Tanggal || '') || '';
      const endD = standardizeDate(p.tanggalSelesai || startD) || startD;
      if (!startD || stdDate < startD || stdDate > endD) return;
      const approval = String(p.status || p.Status || 'Disetujui').toLowerCase();
      if (approval.includes('tolak')) return;

      const stu = targetStudents.find((s) => {
        const pSid = String(p.siswaId || p.SiswaID || p.studentId || '').trim();
        const pNisn = String(p.nisn || p.NISN || '').trim();
        const pName = String(p.namaSiswa || p.NamaSiswa || p.nama || '').trim().toLowerCase();
        return (
          (pSid && pSid === String(s.id).trim()) ||
          (pNisn && pNisn === String(s.nisn || '').trim()) ||
          (pName && pName === String(s.name || '').trim().toLowerCase())
        );
      });
      if (!stu || seenIds.has(stu.id)) return;
      seenIds.add(stu.id);
      const jenisRaw = String(p.jenis || p.Jenis || p.kategori || '').toLowerCase();
      const st: ExceptionStatus = jenisRaw.includes('sakit') ? 'S' : 'I';
      matches.push({
        student: stu,
        status: st,
        note: String(p.alasan || p.keterangan || p.Keterangan || 'Surat Izin/Sakit'),
      });
    });
    return matches;
  }, [selectedDate, targetStudents]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return targetStudents.slice(0, 12);
    return targetStudents
      .filter((s) => {
        const name = String(s.name || '').toLowerCase();
        const nisn = String(s.nisn || '').toLowerCase();
        const cls = String(s.class || '').toLowerCase();
        return name.includes(q) || nisn.includes(q) || cls.includes(q);
      })
      .slice(0, 20);
  }, [targetStudents, searchQuery]);

  const setStudentException = (studentId: string, status: ExceptionStatus, defaultNote = '') => {
    setExceptionsMap((prev) => {
      const existing = prev[studentId];
      if (existing && existing.status === status && !defaultNote) {
        const copy = { ...prev };
        delete copy[studentId];
        return copy;
      }
      return {
        ...prev,
        [studentId]: {
          studentId,
          status,
          note: existing?.note || defaultNote,
        },
      };
    });
  };

  const updateExceptionNote = (studentId: string, note: string) => {
    setExceptionsMap((prev) => {
      const existing = prev[studentId];
      if (!existing) return prev;
      return {
        ...prev,
        [studentId]: {
          ...existing,
          note,
        },
      };
    });
  };

  const removeException = (studentId: string) => {
    setExceptionsMap((prev) => {
      const copy = { ...prev };
      delete copy[studentId];
      return copy;
    });
  };

  const applyAllPerizinanSuggestions = () => {
    if (perizinanTodaySuggestions.length === 0) return;
    setExceptionsMap((prev) => {
      const next = { ...prev };
      perizinanTodaySuggestions.forEach(({ student, status, note }) => {
        next[student.id] = {
          studentId: student.id,
          status,
          note: next[student.id]?.note || note,
        };
      });
      return next;
    });
  };

  const toggleClass = (cls: string) => {
    setSelectedClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  const selectByJenjang = (group: 'ALL' | 'Paket A' | 'Paket B' | 'Paket C') => {
    if (group === 'ALL') {
      setSelectedClasses(allClasses);
      return;
    }
    const matched = allClasses.filter((c) => resolveJenjangGroup(c) === group);
    setSelectedClasses(matched);
  };

  const shiftSelectedDate = (deltaDays: number) => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    dt.setDate(dt.getDate() + deltaDays);
    setSelectedDate(getLocalDateString(dt));
  };

  const exceptionList = useMemo(() => {
    return Object.values(exceptionsMap)
      .map((ex) => {
        const stu = targetStudents.find((s) => s.id === ex.studentId);
        return stu ? { ...ex, student: stu } : null;
      })
      .filter(Boolean) as Array<ExceptionItem & { student: Student }>;
  }, [exceptionsMap, targetStudents]);

  const countsPreview = useMemo(() => {
    let sakit = 0;
    let izin = 0;
    let alpa = 0;
    exceptionList.forEach((ex) => {
      if (ex.status === 'S') sakit++;
      else if (ex.status === 'I') izin++;
      else alpa++;
    });
    const hadir = autoMarkRemainingHadir
      ? Math.max(0, targetStudents.length - exceptionList.length)
      : 0;
    return {
      totalStudents: targetStudents.length,
      hadir,
      sakit,
      izin,
      alpa,
      toSaveCount: autoMarkRemainingHadir ? targetStudents.length : exceptionList.length,
    };
  }, [targetStudents, exceptionList, autoMarkRemainingHadir]);

  const formattedIndoDate = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    if (isNaN(dt.getTime())) return selectedDate;
    return dt.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [selectedDate]);

  const handleSaveCrossClass = async () => {
    if (targetStudents.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Belum Ada Kelas Dipilih',
        text: 'Pilih minimal 1 kelas yang aktif KBM pada tanggal ini.',
      });
      return;
    }

    if (!autoMarkRemainingHadir && exceptionList.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Belum Ada Siswa Ditandai',
        text: 'Tandai minimal 1 siswa atau aktifkan opsi catat Hadir otomatis untuk siswa lainnya.',
      });
      return;
    }

    try {
      setIsSaving(true);
      const stdDate = standardizeDate(selectedDate) || selectedDate;
      const nowIso = new Date().toISOString();

      const recordsToSave: any[] = [];
      targetStudents.forEach((stu) => {
        const ex = exceptionsMap[stu.id];
        if (!ex && !autoMarkRemainingHadir) return;
        const statusCode: 'H' | 'S' | 'I' | 'A' = ex ? ex.status : 'H';
        const statusLabel =
          statusCode === 'S'
            ? 'Sakit'
            : statusCode === 'I'
            ? 'Izin'
            : statusCode === 'A'
            ? 'Alpa'
            : 'Hadir';
        const wali = teachers.find(
          (t) =>
            t &&
            (matchClass(t.class, stu.class) ||
              matchClass((t as any).waliKelas, stu.class) ||
              matchClass((t as any).rombel, stu.class))
        );

        recordsToSave.push({
          id: `abs-${stu.id}-${stdDate}`,
          studentId: stu.id,
          nisn: stu.nisn || (stu as any).NISN || stu.nis || '-',
          name: stu.name,
          class: stu.class,
          date: stdDate,
          time: '',
          status: statusCode,
          statusLabel,
          note: ex?.note || '',
          session: 'Presensi Harian (Lintas Kelas)',
          method: 'Input Cepat Lintas Kelas',
          recordedBy: wali?.name || 'Pengurus Rombel',
          updatedAt: nowIso,
        });
      });

      const targetIds = new Set(recordsToSave.map((r) => String(r.studentId).trim()));
      const existingAll = (db.get('absensi') as any[]) || [];
      const retainedOther = existingAll.filter((a: any) => {
        const rawD = a.date || a.Tanggal || a.tanggal || a.tgl || '';
        const aD = standardizeDate(rawD) || rawD;
        if (aD !== stdDate) return true;
        const aId = String(a.studentId || a.SiswaID || a.siswaId || a.id || '').trim();
        return !targetIds.has(aId);
      });

      const merged = [...recordsToSave, ...retainedOther];
      db.set('absensi', merged, { skipPush: true });
      db.set('attendances', merged, { skipPush: true });
      autoSyncEngine.markTableSavedLocally('ABSENSI', 120000);
      autoSyncEngine.markTableSavedLocally('REKAP_PRESENSI', 120000);
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'absensi', skipPush: true } }));

      let gasSuccess = false;
      let gasMessage = '';
      try {
        const resp = await fetch('/api/absensi/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            records: recordsToSave,
            date: stdDate,
            classId: selectedClasses.length === 1 ? selectedClasses[0] : 'ALL',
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

      const saveTime = new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastSaveInfo(
        gasSuccess
          ? `Tersimpan ke Google Sheets (${recordsToSave.length} siswa • ${saveTime})`
          : `Tersimpan di sistem lokal (${recordsToSave.length} siswa • ${saveTime})`
      );

      const resModal = await Swal.fire({
        icon: gasSuccess ? 'success' : 'info',
        title: `Presensi ${formattedIndoDate} Tersimpan!`,
        html: `
          <div class="text-left text-xs space-y-2 text-slate-700">
            <p>Sebanyak <b>${recordsToSave.length} siswa</b> dari <b>${selectedClasses.length} kelas</b> berhasil dicatat:</p>
            <div class="grid grid-cols-4 gap-2 text-center pt-1">
              <div class="p-2 rounded-xl bg-emerald-50 border border-emerald-200"><div class="text-[10px] font-bold text-emerald-700">HADIR</div><div class="text-base font-black text-emerald-900">${countsPreview.hadir}</div></div>
              <div class="p-2 rounded-xl bg-amber-50 border border-amber-200"><div class="text-[10px] font-bold text-amber-700">SAKIT</div><div class="text-base font-black text-amber-900">${countsPreview.sakit}</div></div>
              <div class="p-2 rounded-xl bg-blue-50 border border-blue-200"><div class="text-[10px] font-bold text-blue-700">IZIN</div><div class="text-base font-black text-blue-900">${countsPreview.izin}</div></div>
              <div class="p-2 rounded-xl bg-rose-50 border border-rose-200"><div class="text-[10px] font-bold text-rose-700">ALPA</div><div class="text-base font-black text-rose-900">${countsPreview.alpa}</div></div>
            </div>
            ${
              !gasSuccess
                ? `<p class="text-[11px] text-amber-700 pt-1">Catatan sync Sheet: ${gasMessage}</p>`
                : ''
            }
          </div>
        `,
        showCancelButton: true,
        confirmButtonText: 'Lanjut ke Tanggal Berikutnya →',
        cancelButtonText: 'Tetap di Tanggal Ini',
        confirmButtonColor: '#4f46e5',
        cancelButtonColor: '#64748b',
      });

      if (resModal.isConfirmed) {
        shiftSelectedDate(1);
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Terjadi kesalahan saat menyimpan presensi lintas kelas.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in">
      {/* Info Banner */}
      <div className="bg-gradient-to-r from-emerald-700 via-teal-600 to-cyan-600 rounded-3xl p-5 sm:p-6 text-white shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/15 rounded-xl text-emerald-50 text-[11px] font-black uppercase tracking-wider mb-2">
              <Sparkles size={13} className="text-amber-300" /> Mode Paling Praktis • Tanpa Pindah-Pindah Kelas
            </div>
            <h2 className="text-lg sm:text-2xl font-black tracking-tight">
              Cukup Tandai Siswa yang Tidak Masuk (S / I / A)
            </h2>
            <p className="text-xs sm:text-sm text-emerald-50/90 mt-1 max-w-2xl font-medium">
              Tidak perlu buka kelas satu per satu! Pilih tanggal, cari nama anak yang Sakit/Izin/Alpa saja dari semua kelas, lalu simpan sekali klik — anak lainnya otomatis tercatat <strong>Hadir (H)</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePullFreshSheets}
              disabled={isPullingSheets}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white text-emerald-800 hover:bg-emerald-50 rounded-xl text-xs font-black shadow-xs transition cursor-pointer disabled:opacity-60"
              title="Tarik data terbaru hasil edit langsung dari Google Spreadsheet Sheet ABSENSI"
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/15 hover:bg-white/25 text-white rounded-xl text-xs font-bold border border-white/25 transition"
            >
              <span>Buka Sheet ABSENSI</span>
              <ExternalLink size={13} />
            </a>
          </div>
        </div>
      </div>

      {/* Step 1: Tanggal & Cakupan Kelas */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-xs p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Tanggal Selector */}
          <div className="lg:col-span-5 space-y-2">
            <label className="text-[11px] font-black text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
              <Calendar size={14} className="text-emerald-600" />
              1. Pilih Tanggal Presensi
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftSelectedDate(-1)}
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                title="Tanggal Sebelumnya"
              >
                <ChevronLeft size={16} />
              </button>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={() => shiftSelectedDate(1)}
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition cursor-pointer"
                title="Tanggal Berikutnya"
              >
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(getTodayDateString())}
                className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-black transition cursor-pointer"
              >
                Hari Ini
              </button>
            </div>
            <p className="text-xs font-bold text-slate-700">
              {formattedIndoDate}
              {lastSaveInfo && (
                <span className="ml-2 text-emerald-700 font-extrabold">• {lastSaveInfo}</span>
              )}
            </p>
          </div>

          {/* Kelas Selector */}
          <div className="lg:col-span-7 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-black text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                <Layers size={14} className="text-emerald-600" />
                2. Kelas yang Masuk Pada Tanggal Ini ({selectedClasses.length}/{allClasses.length} Kelas • {targetStudents.length} Siswa)
              </label>
              <div className="flex flex-wrap items-center gap-1">
                {(['ALL', 'Paket A', 'Paket B', 'Paket C'] as const).map((grp) => (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => selectByJenjang(grp)}
                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-800 text-[10.5px] font-extrabold transition cursor-pointer"
                  >
                    {grp === 'ALL' ? 'Semua Kelas' : grp}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedClasses([])}
                  className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10.5px] font-bold transition cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {allClasses.map((cls) => {
                const active = selectedClasses.includes(cls);
                const cnt = classStudentCounts.get(cls) || 0;
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleClass(cls)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? 'bg-emerald-600 border-emerald-600 text-white shadow-2xs'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span>{formatClassLabel(cls, false)}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0 rounded-full font-black ${
                        active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {cnt}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Surat Perizinan Auto-Detect Bar */}
        {perizinanTodaySuggestions.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="text-xs text-blue-950 font-semibold">
              <strong className="text-blue-900">
                Terdeteksi {perizinanTodaySuggestions.length} data Perizinan / Surat Sakit
              </strong>{' '}
              pada tanggal {selectedDate}:{' '}
              <span className="text-blue-800">
                {perizinanTodaySuggestions
                  .slice(0, 4)
                  .map((p) => `${p.student.name} (${p.status})`)
                  .join(', ')}
                {perizinanTodaySuggestions.length > 4 ? '...' : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={applyAllPerizinanSuggestions}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shrink-0 transition cursor-pointer"
            >
              Terapkan Semua Izin/Sakit Otomatis
            </button>
          </div>
        )}
      </div>

      {/* Step 2: Two-column Quick Picker & Marked Exceptions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Instant Student Search & Quick S/I/A Buttons */}
        <div className="lg:col-span-6 bg-white rounded-3xl border border-slate-200 shadow-xs p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900">
                3. Cari & Tandai Siswa yang Tidak Masuk
              </h3>
              <p className="text-[11px] text-slate-500">
                Ketik nama atau kelas, lalu klik langsung S (Sakit), I (Izin), atau A (Alpa).
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              <span>Termasuk Tidak Aktif</span>
            </label>
          </div>

          <div className="relative">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ketik nama siswa, NISN, atau kelas (misal: 8A)..."
              className="w-full pl-10 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-slate-700"
              >
                ✕
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto pr-1">
            {searchResults.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 font-medium">
                {targetStudents.length === 0
                  ? 'Pilih minimal 1 kelas terlebih dahulu.'
                  : 'Tidak ada siswa yang cocok dengan pencarian.'}
              </div>
            ) : (
              searchResults.map((stu) => {
                const activeEx = exceptionsMap[stu.id]?.status;
                return (
                  <div
                    key={stu.id}
                    className={`py-2.5 px-2 flex items-center justify-between gap-2 rounded-xl transition ${
                      activeEx ? 'bg-amber-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StudentPhoto student={stu} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 truncate">
                          {stu.name}
                        </p>
                        <p className="text-[10.5px] font-semibold text-slate-500">
                          {formatClassLabel(stu.class, false)} • NISN: {stu.nisn || '-'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setStudentException(stu.id, 'S')}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black transition cursor-pointer ${
                          activeEx === 'S'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                        title="Tandai Sakit"
                      >
                        Sakit
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudentException(stu.id, 'I')}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black transition cursor-pointer ${
                          activeEx === 'I'
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200'
                        }`}
                        title="Tandai Izin"
                      >
                        Izin
                      </button>
                      <button
                        type="button"
                        onClick={() => setStudentException(stu.id, 'A')}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black transition cursor-pointer ${
                          activeEx === 'A'
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200'
                        }`}
                        title="Tandai Alpa"
                      >
                        Alpa
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: List of Marked Exceptions + Save Bar */}
        <div className="lg:col-span-6 bg-white rounded-3xl border border-slate-200 shadow-xs p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  4. Daftar Siswa Tidak Masuk ({exceptionList.length} Anak)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Tambahkan catatan singkat jika perlu, atau kosongkan bila semua masuk.
                </p>
              </div>
              {exceptionList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExceptionsMap({})}
                  className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 text-[11px] font-bold transition cursor-pointer"
                >
                  Hapus Daftar
                </button>
              )}
            </div>

            {exceptionList.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-emerald-200 bg-emerald-50/40 p-8 text-center space-y-1.5">
                <CheckCircle2 size={28} className="mx-auto text-emerald-500" />
                <p className="text-xs font-black text-emerald-900">
                  Belum Ada Siswa yang Ditandai Sakit / Izin / Alpa
                </p>
                <p className="text-[11px] text-emerald-700">
                  Kalau seluruh siswa masuk semua pada tanggal ini, Bapak/Ibu bisa langsung klik tombol Simpan di bawah!
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                {exceptionList.map(({ student, status, note }) => (
                  <div
                    key={student.id}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-xl font-black text-xs flex items-center justify-center shrink-0 text-white ${
                          status === 'S'
                            ? 'bg-amber-500'
                            : status === 'I'
                            ? 'bg-blue-600'
                            : 'bg-rose-600'
                        }`}
                      >
                        {status}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-slate-900 truncate">
                          {student.name}
                        </p>
                        <p className="text-[10px] font-bold text-slate-500">
                          {formatClassLabel(student.class, false)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:w-[220px]">
                      <input
                        type="text"
                        value={note}
                        onChange={(e) => updateExceptionNote(student.id, e.target.value)}
                        placeholder="Catatan/alasan (opsional)..."
                        className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl text-[11px] text-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => removeException(student.id)}
                        className="p-1.5 rounded-xl bg-white border border-slate-200 hover:bg-rose-50 hover:text-rose-600 text-slate-400 transition cursor-pointer"
                        title="Hapus dari daftar tidak masuk (jadi Hadir)"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Summary & Save Button */}
          <div className="space-y-3 pt-3 border-t border-slate-100">
            <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 cursor-pointer">
              <input
                type="checkbox"
                checked={autoMarkRemainingHadir}
                onChange={(e) => setAutoMarkRemainingHadir(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-600 border-emerald-300"
              />
              <span className="text-xs font-extrabold text-emerald-950">
                Siswa lainnya di {selectedClasses.length} kelas terpilih ({countsPreview.hadir} anak) otomatis dicatat <strong>Hadir (H)</strong>
              </span>
            </label>

            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="p-2 rounded-2xl bg-emerald-50 border border-emerald-200">
                <span className="text-[10px] font-black text-emerald-700 block">HADIR</span>
                <span className="text-base font-black text-emerald-900 tabular-nums">
                  {countsPreview.hadir}
                </span>
              </div>
              <div className="p-2 rounded-2xl bg-amber-50 border border-amber-200">
                <span className="text-[10px] font-black text-amber-700 block">SAKIT</span>
                <span className="text-base font-black text-amber-900 tabular-nums">
                  {countsPreview.sakit}
                </span>
              </div>
              <div className="p-2 rounded-2xl bg-blue-50 border border-blue-200">
                <span className="text-[10px] font-black text-blue-700 block">IZIN</span>
                <span className="text-base font-black text-blue-900 tabular-nums">
                  {countsPreview.izin}
                </span>
              </div>
              <div className="p-2 rounded-2xl bg-rose-50 border border-rose-200">
                <span className="text-[10px] font-black text-rose-700 block">ALPA</span>
                <span className="text-base font-black text-rose-900 tabular-nums">
                  {countsPreview.alpa}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveCrossClass}
              disabled={isSaving || countsPreview.toSaveCount === 0}
              className="w-full py-3 px-5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs sm:text-sm rounded-2xl shadow-md shadow-emerald-200/70 flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.99]"
            >
              <Save size={16} />
              <span>
                {isSaving
                  ? 'Menyimpan ke Database & Sheet ABSENSI...'
                  : `Simpan Presensi ${countsPreview.toSaveCount} Siswa (${selectedClasses.length} Kelas)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
