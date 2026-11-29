import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Printer, Search, X, FileText, Users, CreditCard, ClipboardCheck,
  Filter, RefreshCw, CheckCircle2, Clock, UserX
} from 'lucide-react';
import { db } from '../../data/db';
import { useStore } from '../../store';
import {
  getAllClasses,
  formatClassLabel,
  matchClass,
  matchStatusActive,
  STANDARD_CLASSES,
  triggerPrint,
} from '../../lib/utils';
import HasilUjianTab from './HasilUjianTab';
import KartuUjianBatchPanel from './KartuUjianBatchPanel';

export type DokumenCbtMode = 'kartu-ujian' | 'berita-acara' | 'daftar-hadir' | 'lembar-jawaban';

interface DokumenUjianTabProps {
  docMode: DokumenCbtMode;
  setDocMode: React.Dispatch<React.SetStateAction<DokumenCbtMode>>;
  ujianList: any[];
}

function extractNum(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
  const m = String(val || '').trim().match(/\d+/);
  return m ? parseInt(m[0], 10) || 0 : 0;
}

function cleanIdToken(val: any): string {
  return String(val || '').replace(/^'+/, '').trim().toLowerCase();
}

function normalizeNameToken(val: any): string {
  return String(val || '')
    .toLowerCase()
    .replace(/[.,\-_'"/\\()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMapelToken(val: any): string {
  return String(val || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function resolveSessionMeta(u: any, bankMap: Map<string, any>) {
  const bankId = String(u?.bankSoalId || u?.BankSoalID || '').trim().toLowerCase();
  const bank = bankId ? bankMap.get(bankId) : undefined;
  const jumlahSoal =
    (Array.isArray(u?.soalList) && u.soalList.length) ||
    (Array.isArray(bank?.soalList) && bank.soalList.length) ||
    extractNum(u?.jumlahSoal ?? u?.JumlahSoal ?? u?.soal) ||
    extractNum(bank?.jumlahSoal ?? bank?.JumlahSoal);
  const durasiMenit =
    extractNum(u?.durasiMenit ?? u?.DurasiMenit ?? u?.durasi ?? u?.Durasi) ||
    extractNum(bank?.durasiMenit ?? bank?.DurasiMenit ?? bank?.durasi ?? bank?.Durasi);

  return {
    id: String(u?.id || u?.UjianID || '-'),
    namaUjian: String(u?.namaUjian || u?.NamaUjian || u?.mapel || u?.Mapel || 'Ujian CBT'),
    mapel: String(u?.mapel || u?.Mapel || '-'),
    kelas: String(u?.kelas || u?.Kelas || '-'),
    tanggal: String(u?.tanggal || u?.Tanggal || u?.tglDisplay || u?.tgl || '-'),
    jamMulai: String(u?.jamMulai || u?.JamMulai || '-'),
    jamSelesai: String(u?.jamSelesai || u?.JamSelesai || '-'),
    ruang: String(u?.ruang || u?.Ruang || u?.ruangan || u?.Ruangan || 'Ruang CBT'),
    durasiLabel: durasiMenit > 0 ? `${durasiMenit} Menit` : String(u?.durasi || u?.Durasi || '-'),
    soalLabel: jumlahSoal > 0 ? `${jumlahSoal} Soal` : String(u?.jumlahSoal || u?.JumlahSoal || '-'),
    token: String(u?.token || u?.Token || '-'),
    proktor: String(u?.proktor || u?.Proktor || u?.pengawas || 'Proktor / Pengawas Ruang'),
    proktorNip: String(u?.proktorNip || u?.nipProktor || '-'),
    status: String(u?.status || u?.Status || 'Terjadwal'),
  };
}

interface AttendanceInfo {
  label: string;
  waktu: string;
  type: 'selesai' | 'online' | 'belum';
}

export default function DokumenUjianTab({ docMode, setDocMode, ujianList }: DokumenUjianTabProps) {
  const { students, settings } = useStore();

  // Default semua filter = '' ("Semua / Tanpa Filter")
  const [filterKelas, setFilterKelas] = useState('');
  const [filterMapel, setFilterMapel] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [dbRefresh, setDbRefresh] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const lastFetchedModeRef = useRef<string>('');

  useEffect(() => {
    const bump = () => setDbRefresh((v) => v + 1);
    window.addEventListener('erp-db-updated', bump);
    window.addEventListener('erp-cbt-updated', bump);
    window.addEventListener('storage', bump);
    return () => {
      window.removeEventListener('erp-db-updated', bump);
      window.removeEventListener('erp-cbt-updated', bump);
      window.removeEventListener('storage', bump);
    };
  }, []);

  const handleRefreshAttendance = useCallback(async (silent: boolean = false) => {
    setIsRefreshing(true);
    try {
      const [resHasil, resLog] = await Promise.all([
        fetch('/api/sheet-data/HASIL_UJIAN?refresh=true').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/sheet-data/LOG_UJIAN?refresh=true').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);

      let updated = false;
      if (resHasil?.success && Array.isArray(resHasil.data)) {
        const cleanHasil = resHasil.data.filter(
          (r: any) => r && !r.isSimulation && (r.UjianID || r.HasilUjianID || r.NISN || r.NamaSiswa)
        );
        db.set('cbt_exam_results', cleanHasil, { skipPush: true });
        db.set('hasil_ujian', cleanHasil, { skipPush: true });
        updated = true;
      }

      if (resLog?.success && Array.isArray(resLog.data)) {
        const cleanLogs = resLog.data.filter(
          (l: any) => l && (l.LogUjianID || l.UjianID || l.NISN || l.NamaSiswa)
        );
        db.set('exam_logs', cleanLogs, { skipPush: true });
        db.set('cbt_proktor_logs', cleanLogs, { skipPush: true });
        updated = true;
      }

      if (updated) {
        setDbRefresh((v) => v + 1);
        window.dispatchEvent(new CustomEvent('erp-cbt-updated', { detail: { source: 'DokumenUjianTab' } }));
      }
    } catch (e) {
      if (!silent) console.warn('[DokumenUjianTab] Refresh attendance error:', e);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  // Auto-sync HASIL_UJIAN & LOG_UJIAN once when entering Daftar Hadir or Berita Acara
  useEffect(() => {
    if ((docMode === 'daftar-hadir' || docMode === 'berita-acara') && lastFetchedModeRef.current !== docMode) {
      lastFetchedModeRef.current = docMode;
      handleRefreshAttendance(true);
    }
  }, [docMode, handleRefreshAttendance]);

  const activeStudents = useMemo(() => {
    return (students || [])
      .filter((s) => matchStatusActive(s?.status))
      .sort((a, b) => {
        const clsCmp = String(a.class || a.kelas || '').localeCompare(String(b.class || b.kelas || ''), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
        if (clsCmp !== 0) return clsCmp;
        return String(a.name || a.nama || '').localeCompare(String(b.name || b.nama || ''), 'id');
      });
  }, [students]);

  const availableClasses = useMemo(() => {
    const examClasses = (ujianList || []).map((u: any) => String(u.kelas || u.Kelas || '').trim()).filter(Boolean);
    return Array.from(new Set([...getAllClasses(activeStudents), ...examClasses, ...STANDARD_CLASSES]))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [activeStudents, ujianList]);

  const availableMapel = useMemo(() => {
    const rawMapel = db.get('mapel') || db.get('MAPEL') || db.get('master_mapel') || [];
    const set = new Set<string>();
    (ujianList || []).forEach((u: any) => {
      const m = String(u.mapel || u.Mapel || '').trim();
      if (m) set.add(m);
    });
    if (Array.isArray(rawMapel)) {
      rawMapel.forEach((m: any) => {
        const name = String(m.nama || m.Nama || m.namaMapel || m.NamaMapel || m.mapel || m.Mapel || m.Nama_Mapel || '').trim();
        if (name) set.add(name);
      });
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [ujianList]);

  const bankMap = useMemo(() => {
    const rawBank = (db.get('cbt_bank_soal') || []) as any[];
    const map = new Map<string, any>();
    if (Array.isArray(rawBank)) {
      rawBank.forEach((b) => {
        const id = String(b?.id || b?.BankSoalID || '').trim().toLowerCase();
        if (id) map.set(id, b);
      });
    }
    return map;
  }, [ujianList, dbRefresh]);

  const filteredUjianList = useMemo(() => {
    return (ujianList || []).filter((u: any) => {
      const uId = String(u.id || u.UjianID || '').trim();
      const uKelas = String(u.kelas || u.Kelas || '').trim();
      const uMapel = String(u.mapel || u.Mapel || '').trim();
      const okSession = !selectedSessionId || uId === selectedSessionId;
      const okKelas = !filterKelas || !uKelas || uKelas.toLowerCase().includes('semua') || matchClass(uKelas, filterKelas);
      const okMapel = !filterMapel || uMapel.toLowerCase() === filterMapel.toLowerCase();
      return okSession && okKelas && okMapel;
    });
  }, [ujianList, selectedSessionId, filterKelas, filterMapel]);

  const selectedExamObj = useMemo(() => {
    if (!selectedSessionId) return null;
    return (ujianList || []).find((u: any) => String(u.id || u.UjianID || '').trim() === selectedSessionId) || null;
  }, [ujianList, selectedSessionId]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeStudents.filter((s) => {
      const sClass = String(s.class || s.kelas || '').trim();
      const sName = String(s.name || s.nama || '').toLowerCase();
      const sNisn = String(s.nisn || s.nopdkt || s.nis || '').replace(/^'+/, '').toLowerCase();

      if (filterKelas && !matchClass(sClass, filterKelas)) return false;

      if (selectedExamObj) {
        const exClass = String(selectedExamObj.kelas || selectedExamObj.Kelas || '').trim();
        if (exClass && !exClass.toLowerCase().includes('semua') && !matchClass(sClass, exClass)) {
          return false;
        }
      } else if (filterMapel) {
        const hasExamForClass = filteredUjianList.some((u: any) => {
          const uKelas = String(u.kelas || u.Kelas || '').trim();
          return !uKelas || uKelas.toLowerCase().includes('semua') || matchClass(sClass, uKelas);
        });
        if (!hasExamForClass) return false;
      }

      if (q && !sName.includes(q) && !sNisn.includes(q)) return false;
      return true;
    });
  }, [activeStudents, filterKelas, filterMapel, selectedExamObj, filteredUjianList, searchTerm]);

  // Real attendance/completion lookup from cbt_exam_results, exam_logs & cbt_live_monitoring
  const examResults = useMemo(() => {
    const resCbt = (db.get('cbt_exam_results') as any[]) || [];
    const resHasil = (db.get('hasil_ujian') as any[]) || [];
    const combined = [...(Array.isArray(resCbt) ? resCbt : []), ...(Array.isArray(resHasil) ? resHasil : [])];
    return combined.filter((r) => {
      if (!r || r?.isSimulation || r?.isTugas || r?.isPenugasan || r?.type === 'PENUGASAN') return false;
      const uId = String(r.UjianID || r.ujianId || r.examId || '').trim().toUpperCase();
      const hId = String(r.HasilUjianID || r.id || '').trim().toUpperCase();
      if (uId.startsWith('TGS') || hId.includes('TGS') || hId.startsWith('SUB-')) return false;
      return true;
    });
  }, [ujianList, docMode, dbRefresh]);

  const liveMonitor = useMemo(() => {
    const raw = (db.get('cbt_live_monitoring') || []) as any[];
    return Array.isArray(raw) ? raw : [];
  }, [ujianList, docMode, dbRefresh]);

  const examLogs = useMemo(() => {
    const fromLogs = (db.get('exam_logs') as any[]) || [];
    const fromProktor = (db.get('cbt_proktor_logs') as any[]) || [];
    return [...(Array.isArray(fromLogs) ? fromLogs : []), ...(Array.isArray(fromProktor) ? fromProktor : [])].filter(Boolean);
  }, [ujianList, docMode, dbRefresh]);

  // Lookup exam mapel by UjianID
  const examMapelById = useMemo(() => {
    const m = new Map<string, string>();
    (ujianList || []).forEach((u: any) => {
      const id = cleanIdToken(u?.id || u?.UjianID);
      const mapel = normalizeMapelToken(u?.mapel || u?.Mapel);
      if (id && mapel) m.set(id, mapel);
    });
    return m;
  }, [ujianList]);

  const allowedFilteredSessionIds = useMemo(() => {
    return new Set(
      filteredUjianList
        .map((u: any) => cleanIdToken(u?.id || u?.UjianID))
        .filter((id) => Boolean(id) && id !== '-')
    );
  }, [filteredUjianList]);

  const matchStudentIdentity = useCallback((row: any, student: any): boolean => {
    const sIds = new Set(
      [student?.id, student?.SiswaID, student?.nisn, student?.NISN, student?.nopdkt, student?.nis]
        .map(cleanIdToken)
        .filter((v) => v && v !== '-')
    );
    const rIds = [
      row?.SiswaID,
      row?.siswaId,
      row?.studentId,
      row?.NISN,
      row?.nisn,
      row?.nopdkt,
      row?.nis,
      row?.Username,
    ]
      .map(cleanIdToken)
      .filter((v) => v && v !== '-');

    if (rIds.some((id) => sIds.has(id))) return true;

    const sName = normalizeNameToken(student?.name || student?.nama || student?.NamaLengkap);
    const rName = normalizeNameToken(row?.NamaSiswa || row?.namaSiswa || row?.studentName || row?.nama || row?.name);
    if (sName && rName && sName.length >= 3 && sName === rName) {
      const sCls = String(student?.class || student?.kelas || '').replace(/\D/g, '');
      const rCls = String(row?.Kelas || row?.kelas || '').replace(/\D/g, '');
      return !sCls || !rCls || sCls === rCls;
    }
    return false;
  }, []);

  const doesRecordMatchFilter = useCallback(
    (row: any): boolean => {
      const rEx = cleanIdToken(row?.UjianID || row?.idUjian || row?.ujianId || row?.examId || row?.IdJadwal || row?.idJadwal);
      const rJdw = cleanIdToken(row?.IdJadwal || row?.idJadwal);

      if (selectedSessionId) {
        const target = cleanIdToken(selectedSessionId);
        return rEx === target || (Boolean(rJdw) && rJdw === target);
      }

      if (filterMapel) {
        const targetMapel = normalizeMapelToken(filterMapel);
        const rMapel = normalizeMapelToken(row?.Mapel || row?.mapel || (rEx ? examMapelById.get(rEx) : ''));
        if (rMapel) {
          if (rMapel === targetMapel) return true;
        }
        if (allowedFilteredSessionIds.size > 0) {
          return (Boolean(rEx) && allowedFilteredSessionIds.has(rEx)) || (Boolean(rJdw) && allowedFilteredSessionIds.has(rJdw));
        }
        return false;
      }

      return true;
    },
    [selectedSessionId, filterMapel, examMapelById, allowedFilteredSessionIds]
  );

  const getStudentAttendanceInfo = useCallback(
    (student: any): AttendanceInfo => {
      // 1. Check completed exam results first
      const matchedResult = examResults.find((r) => doesRecordMatchFilter(r) && matchStudentIdentity(r, student));
      if (matchedResult) {
        const rawTime = String(
          matchedResult.WaktuSelesai || matchedResult.waktuSelesai || matchedResult.submittedAt || matchedResult.CreatedAt || ''
        ).trim();
        const shortTime = rawTime ? rawTime.replace('T', ' ').slice(0, 16) : '';
        return { label: 'Hadir (Selesai)', waktu: shortTime, type: 'selesai' };
      }

      // 2. Check LOG_UJIAN / exam_logs
      const studentLogs = examLogs.filter((l) => doesRecordMatchFilter(l) && matchStudentIdentity(l, student));
      if (studentLogs.length > 0) {
        const finishedLog = studentLogs.find((l) => {
          const act = String(l.Aktivitas || l.aktivitas || l.Status || l.status || '').toUpperCase();
          return act.includes('SELESAI') || act.includes('SUBMIT') || act.includes('LULUS') || act.includes('REMEDIAL');
        });
        const picked = finishedLog || studentLogs[0];
        const rawTime = String(picked.Waktu || picked.waktu || picked.timestamp || '').trim();
        const shortTime = rawTime ? rawTime.replace('T', ' ').slice(0, 16) : '';
        if (finishedLog) {
          return { label: 'Hadir (Selesai)', waktu: shortTime, type: 'selesai' };
        }
        return { label: 'Hadir (Online)', waktu: shortTime, type: 'online' };
      }

      // 3. Check live monitoring
      const live = liveMonitor.find((p) => doesRecordMatchFilter(p) && matchStudentIdentity(p, student));
      if (live) {
        const isDone = String(live.status || '').toLowerCase() === 'selesai';
        return {
          label: isDone ? 'Hadir (Selesai)' : 'Hadir (Online)',
          waktu: String(live.lastActive || '').slice(0, 16),
          type: isDone ? 'selesai' : 'online',
        };
      }

      return { label: 'Belum Hadir', waktu: '-', type: 'belum' };
    },
    [examResults, examLogs, liveMonitor, doesRecordMatchFilter, matchStudentIdentity]
  );

  const attendanceSummary = useMemo(() => {
    let selesai = 0;
    let online = 0;
    let belum = 0;
    filteredStudents.forEach((s) => {
      const info = getStudentAttendanceInfo(s);
      if (info.type === 'selesai') selesai += 1;
      else if (info.type === 'online') online += 1;
      else belum += 1;
    });
    return {
      total: filteredStudents.length,
      selesai,
      online,
      hadir: selesai + online,
      belum,
    };
  }, [filteredStudents, getStudentAttendanceInfo]);

  const resetAllFilters = () => {
    setFilterKelas('');
    setFilterMapel('');
    setSelectedSessionId('');
    setSearchTerm('');
  };

  const hasActiveFilter = Boolean(filterKelas || filterMapel || selectedSessionId || searchTerm);
  const selectedSessionMeta = useMemo(
    () => (selectedExamObj ? resolveSessionMeta(selectedExamObj, bankMap) : null),
    [selectedExamObj, bankMap]
  );
  const formattedToday = useMemo(() => {
    try {
      return new Date().toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, []);

  return (
    <div className="space-y-4">
      {/* Document Mode Sub-Tabs */}
      <div className="bg-white p-2 rounded-2xl border border-slate-200 flex flex-wrap items-center gap-1.5 no-print">
        {[
          { id: 'kartu-ujian', label: 'Kartu Peserta Ujian', icon: CreditCard },
          { id: 'berita-acara', label: 'Berita Acara Ujian', icon: FileText },
          { id: 'daftar-hadir', label: 'Daftar Hadir Peserta', icon: ClipboardCheck },
          { id: 'lembar-jawaban', label: 'Lembar Jawaban Siswa', icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setDocMode(item.id as DokumenCbtMode)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
                docMode === item.id
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon size={14} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Shared Filter Bar (for Kartu Ujian, Berita Acara, Daftar Hadir; Lembar Jawaban has its own built-in filter bar) */}
      {docMode !== 'lembar-jawaban' && (
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 mr-1">
              <Filter size={14} className="text-blue-600" />
              <span>Filter:</span>
            </div>

            <select
              value={filterKelas}
              onChange={(e) => {
                setFilterKelas(e.target.value);
                setSelectedSessionId('');
              }}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Semua Kelas</option>
              {availableClasses.map((c) => (
                <option key={c} value={c}>
                  {formatClassLabel(c, true)}
                </option>
              ))}
            </select>

            <select
              value={filterMapel}
              onChange={(e) => {
                setFilterMapel(e.target.value);
                setSelectedSessionId('');
              }}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-w-[200px]"
            >
              <option value="">Semua Mata Pelajaran</option>
              {availableMapel.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-w-xs"
            >
              <option value="">Semua Sesi Ujian (Tanpa Filter)</option>
              {ujianList
                .filter((u: any) => {
                  const uK = String(u.kelas || u.Kelas || '');
                  const uM = String(u.mapel || u.Mapel || '');
                  const okK = !filterKelas || !uK || uK.toLowerCase().includes('semua') || matchClass(uK, filterKelas);
                  const okM = !filterMapel || uM.toLowerCase() === filterMapel.toLowerCase();
                  return okK && okM;
                })
                .map((u: any, idx: number) => {
                  const uId = String(u.id || u.UjianID || `UJN-${idx + 1}`);
                  return (
                    <option key={`${uId}-${idx}`} value={uId}>
                      {uId} - {u.mapel || u.Mapel} ({u.kelas || u.Kelas})
                    </option>
                  );
                })}
            </select>

            {(docMode === 'kartu-ujian' || docMode === 'daftar-hadir') && (
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama atau NISN..."
                  className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold transition cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-2 rounded-xl tabular-nums">
            {docMode === 'berita-acara'
              ? `${filteredUjianList.length} Sesi Ujian`
              : `${filteredStudents.length} Peserta Aktif`}
          </div>
        </div>
      )}

      {/* 1. KARTU PESERTA UJIAN DEPAN & BELAKANG (210 x 160 mm) */}
      {docMode === 'kartu-ujian' && (
        <KartuUjianBatchPanel
          students={filteredStudents}
          ujianList={ujianList}
          filterKelas={filterKelas}
          setFilterKelas={setFilterKelas}
          availableClasses={availableClasses}
        />
      )}

      {/* 2. BERITA ACARA PELAKSANAAN UJIAN */}
      {docMode === 'berita-acara' && (
        <div
          id="printable-area"
          className="printable-container bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6 print:border-none print:shadow-none print:p-0"
        >
          <div className="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-slate-100 no-print">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Berita Acara Pelaksanaan Ujian</h2>
              <p className="text-xs text-slate-500">
                Dokumen resmi berita acara per sesi ujian ({filteredUjianList.length} sesi ditampilkan).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleRefreshAttendance(false)}
                disabled={isRefreshing}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
                <span>{isRefreshing ? 'Memuat...' : 'Sinkron Status'}</span>
              </button>
              <button
                type="button"
                onClick={triggerPrint}
                disabled={filteredUjianList.length === 0}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5"
              >
                <Printer size={14} />
                <span>Cetak Berita Acara</span>
              </button>
            </div>
          </div>

          {filteredUjianList.length === 0 ? (
            <p className="text-xs text-slate-400 p-8 text-center">
              Belum ada sesi ujian yang sesuai dengan filter.
            </p>
          ) : (
            <div className="space-y-6">
              {filteredUjianList.map((u, idx) => {
                const meta = resolveSessionMeta(u, bankMap);
                const metaIdLower = meta.id.toLowerCase();
                const registeredForClass = activeStudents.filter((s) => {
                  const sCls = String(s.class || s.kelas || '').trim();
                  return !meta.kelas || meta.kelas === '-' || meta.kelas.toLowerCase().includes('semua') || matchClass(sCls, meta.kelas);
                });
                const finishedForSession = examResults.filter((r) => {
                  const rEx = cleanIdToken(r.UjianID || r.idUjian || r.ujianId || r.examId || r.IdJadwal);
                  return rEx === metaIdLower;
                });
                const loggedForSession = examLogs.filter((l) => {
                  const lEx = cleanIdToken(l.UjianID || l.idUjian || l.ujianId || l.examId || l.IdJadwal);
                  return lEx === metaIdLower;
                });
                const onlineForSession = liveMonitor.filter((p) => {
                  const pEx = cleanIdToken(p.examId || p.UjianID);
                  return pEx === metaIdLower;
                });

                const hadirCount = new Set([
                  ...finishedForSession.map((r) => cleanIdToken(r.nisn || r.NISN || r.studentId || r.SiswaID || r.NamaSiswa)),
                  ...loggedForSession.map((l) => cleanIdToken(l.nisn || l.NISN || l.SiswaID || l.NamaSiswa)),
                  ...onlineForSession.map((p) => cleanIdToken(p.nisn || p.studentId || p.name)),
                ].filter((v) => Boolean(v) && v !== '-')).size;
                const totalTerdaftar = registeredForClass.length || Number(u.peserta || u.Peserta || 0);
                const tidakHadirCount = Math.max(0, totalTerdaftar - hadirCount);

                return (
                  <div
                    key={meta.id + idx}
                    className={`p-6 rounded-2xl border border-slate-300 bg-white space-y-5 text-xs text-slate-900 break-inside-avoid print:border-none print:p-2 ${
                      idx < filteredUjianList.length - 1 ? 'print:page-break-after' : ''
                    }`}
                  >
                    <div className="text-center pb-3 border-b-2 border-slate-900 space-y-0.5">
                      <p className="text-xs font-bold uppercase tracking-widest text-slate-700">
                        {settings.schoolName || 'ROMBEL TAMBORA'}
                      </p>
                      <h3 className="text-sm sm:text-base font-extrabold uppercase">
                        BERITA ACARA PELAKSANAAN UJIAN CBT
                      </h3>
                      <p className="text-[11px] text-slate-600">
                        Tahun Pelajaran {settings.tahunPelajaran || '2026/2027'} &bull; Kode Sesi: <span className="font-mono font-bold">{meta.id}</span>
                      </p>
                    </div>

                    <p className="leading-relaxed">
                      Pada tanggal <strong>{meta.tanggal}</strong> pukul <strong>{meta.jamMulai} - {meta.jamSelesai} WIB</strong>, telah diselenggarakan Asesmen Berbasis Komputer (CBT) dengan rincian sebagai berikut:
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 bg-slate-50 p-4 rounded-xl border border-slate-200 print:bg-white">
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Nama Ujian</span>
                        <span className="font-bold text-right">{meta.namaUjian}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Mata Pelajaran</span>
                        <span className="font-bold text-right">{meta.mapel}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Kelas / Rombel</span>
                        <span className="font-bold">{formatClassLabel(meta.kelas, true)}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Durasi &amp; Jumlah Soal</span>
                        <span className="font-bold">{meta.durasiLabel} &bull; {meta.soalLabel}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Token Sesi</span>
                        <span className="font-mono font-bold">{meta.token}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Status Sesi</span>
                        <span className="font-bold uppercase">{meta.status}</span>
                      </div>
                      <div className="flex justify-between pt-1">
                        <span className="text-slate-500">Peserta Terdaftar</span>
                        <span className="font-bold tabular-nums">{totalTerdaftar} Peserta</span>
                      </div>
                      <div className="flex justify-between pt-1">
                        <span className="text-slate-500">Hadir / Tidak Hadir</span>
                        <span className="font-bold tabular-nums">{hadirCount} Hadir / {tidakHadirCount} Belum Hadir</span>
                      </div>
                    </div>

                    <div className="border border-slate-300 rounded-xl p-3 space-y-1">
                      <p className="font-bold text-[11px] uppercase text-slate-600">Catatan Pelaksanaan Ujian:</p>
                      <p className="text-slate-600 italic">
                        Pelaksanaan ujian berjalan dengan tertib dan lancar sesuai tata tertib pengawasan CBT.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-6 pt-4 text-xs">
                      <div className="space-y-12">
                        <p>Proktor / Pengawas Ruang</p>
                        <div>
                          <p className="font-bold underline">{meta.proktor}</p>
                          <p className="text-[10px] text-slate-500 font-mono">NIP. {meta.proktorNip}</p>
                        </div>
                      </div>
                      <div className="space-y-12">
                        <p>Mengetahui, Kepala Sekolah</p>
                        <div>
                          <p className="font-bold underline">{settings.headmasterName || 'Kepala Sekolah'}</p>
                          <p className="text-[10px] text-slate-500 font-mono">NIP. {settings.headmasterNip || '-'}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. DAFTAR HADIR PESERTA UJIAN */}
      {docMode === 'daftar-hadir' && (
        <div
          id="printable-area"
          className="printable-container bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5 print:border-none print:shadow-none print:p-0"
        >
          <div className="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-slate-100 no-print">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Daftar Hadir Peserta Ujian</h2>
              <p className="text-xs text-slate-500">
                Presensi peserta aktif ({filteredStudents.length} peserta) tersinkron langsung dengan HASIL_UJIAN &amp; LOG_UJIAN.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleRefreshAttendance(false)}
                disabled={isRefreshing}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
                <span>{isRefreshing ? 'Menyinkronkan...' : 'Refresh Kehadiran'}</span>
              </button>
              <button
                type="button"
                onClick={triggerPrint}
                disabled={filteredStudents.length === 0}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5"
              >
                <Printer size={14} />
                <span>Cetak Daftar Hadir</span>
              </button>
            </div>
          </div>

          {/* Screen Attendance Summary Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 no-print">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium text-slate-500">Total Peserta</p>
                <p className="text-lg font-bold text-slate-900 tabular-nums">{attendanceSummary.total}</p>
              </div>
              <Users size={18} className="text-slate-400" />
            </div>
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium text-emerald-700">Hadir / Selesai</p>
                <p className="text-lg font-bold text-emerald-800 tabular-nums">{attendanceSummary.selesai}</p>
              </div>
              <CheckCircle2 size={18} className="text-emerald-600" />
            </div>
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium text-blue-700">Sedang Mengerjakan</p>
                <p className="text-lg font-bold text-blue-800 tabular-nums">{attendanceSummary.online}</p>
              </div>
              <Clock size={18} className="text-blue-600" />
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-medium text-amber-700">Belum Hadir</p>
                <p className="text-lg font-bold text-amber-800 tabular-nums">{attendanceSummary.belum}</p>
              </div>
              <UserX size={18} className="text-amber-600" />
            </div>
          </div>

          {/* Printable Header */}
          <div className="text-center pb-3 border-b-2 border-slate-900 space-y-0.5">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-700">
              {settings.schoolName || 'ROMBEL TAMBORA'}
            </p>
            <h3 className="text-base font-extrabold uppercase text-slate-900">DAFTAR HADIR PESERTA UJIAN CBT</h3>
            <p className="text-[11px] text-slate-600">
              Tahun Pelajaran {settings.tahunPelajaran || '2026/2027'}
              {settings.semester ? ` · Semester ${settings.semester}` : ''}
            </p>
          </div>

          {/* Printable Session Metadata Box */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-1.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-[11px] print:bg-white print:border-slate-400">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Kelas / Rombel:</span>
              <span className="font-bold text-slate-900 text-right">
                {selectedSessionMeta
                  ? formatClassLabel(selectedSessionMeta.kelas, true)
                  : filterKelas
                    ? formatClassLabel(filterKelas, true)
                    : 'Semua Kelas'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Mata Pelajaran:</span>
              <span className="font-bold text-slate-900 text-right">
                {selectedSessionMeta ? selectedSessionMeta.mapel : filterMapel || 'Semua Mata Pelajaran'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Kode / Token Sesi:</span>
              <span className="font-mono font-bold text-slate-900 text-right">
                {selectedSessionMeta ? `${selectedSessionMeta.id} (${selectedSessionMeta.token})` : 'Semua Sesi'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Hari / Tanggal:</span>
              <span className="font-semibold text-slate-900 text-right">
                {selectedSessionMeta ? selectedSessionMeta.tanggal : formattedToday}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Waktu / Ruang:</span>
              <span className="font-semibold text-slate-900 text-right">
                {selectedSessionMeta
                  ? `${selectedSessionMeta.jamMulai} - ${selectedSessionMeta.jamSelesai} (${selectedSessionMeta.ruang})`
                  : 'Sesuai Jadwal CBT'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Kehadiran CBT:</span>
              <span className="font-bold text-slate-900 text-right tabular-nums">
                {attendanceSummary.hadir} / {attendanceSummary.total} Hadir
              </span>
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            <p className="text-xs text-slate-400 p-8 text-center">
              Tidak ada peserta aktif yang sesuai filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="print-table w-full text-xs text-left border-collapse border border-slate-400">
                <thead className="bg-slate-100 text-slate-800 font-bold uppercase text-[10px] print:table-header-group">
                  <tr>
                    <th className="p-2.5 border border-slate-400 text-center w-10">No</th>
                    <th className="p-2.5 border border-slate-400 w-36">No. PDKT / NISN</th>
                    <th className="p-2.5 border border-slate-400">Nama Peserta</th>
                    <th className="p-2.5 border border-slate-400 w-24">Kelas</th>
                    <th className="p-2.5 border border-slate-400 text-center w-36">Status &amp; Waktu</th>
                    <th className="p-2.5 border border-slate-400 text-center w-52">Tanda Tangan</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.map((s, idx) => {
                    const attendance = getStudentAttendanceInfo(s);
                    const cleanNisn = String(s.nisn || s.nopdkt || s.nis || '-').replace(/^'+/, '');
                    const isOddRow = idx % 2 === 0;
                    return (
                      <tr key={s.id || idx} className="hover:bg-slate-50/70 break-inside-avoid">
                        <td className="p-2 border border-slate-400 text-center tabular-nums font-medium">{idx + 1}</td>
                        <td className="p-2 border border-slate-400 font-mono tabular-nums text-[11px]">{cleanNisn}</td>
                        <td className="p-2 border border-slate-400 font-semibold text-slate-900">{s.name || s.nama}</td>
                        <td className="p-2 border border-slate-400 text-slate-700">
                          {formatClassLabel(s.class || s.kelas || '-', true)}
                        </td>
                        <td className="p-2 border border-slate-400 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                              attendance.type === 'selesai'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 print:border-none print:bg-transparent print:text-slate-900'
                                : attendance.type === 'online'
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200 print:border-none print:bg-transparent print:text-slate-900'
                                  : 'text-slate-400 print:text-slate-600'
                            }`}
                          >
                            {attendance.label}
                          </span>
                          {attendance.waktu && attendance.waktu !== '-' && (
                            <div className="text-[9px] text-slate-500 font-mono mt-0.5">{attendance.waktu}</div>
                          )}
                        </td>
                        <td className="p-2 border border-slate-400 text-[11px] text-slate-700 font-mono align-middle">
                          <div className="min-h-[28px] grid grid-cols-2 items-center gap-2">
                            <span className={isOddRow ? 'text-left' : 'invisible'}>
                              {idx + 1}. ..............
                            </span>
                            <span className={!isOddRow ? 'text-left' : 'invisible'}>
                              {idx + 1}. ..............
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Print Summary & Signature Footer */}
          <div className="grid grid-cols-2 gap-6 pt-4 text-xs text-slate-900 break-inside-avoid">
            <div className="space-y-12">
              <div>
                <p className="text-[11px] text-slate-500 mb-1">
                  Rekap: {attendanceSummary.hadir} Hadir / {attendanceSummary.belum} Belum Hadir
                </p>
                <p>Pengawas Ruang / Proktor</p>
              </div>
              <div>
                <p className="font-bold underline">
                  {selectedSessionMeta ? selectedSessionMeta.proktor : '( ............................................ )'}
                </p>
                <p className="text-[10px] text-slate-500 font-mono">
                  NIP. {selectedSessionMeta ? selectedSessionMeta.proktorNip : '-'}
                </p>
              </div>
            </div>
            <div className="space-y-12 text-right sm:text-left">
              <div>
                <p className="text-[11px] text-slate-600 mb-1">
                  {settings.city || 'Jakarta'}, {formattedToday}
                </p>
                <p>Mengetahui, Kepala Sekolah</p>
              </div>
              <div>
                <p className="font-bold underline">{settings.headmasterName || 'Kepala Sekolah'}</p>
                <p className="text-[10px] text-slate-500 font-mono">NIP. {settings.headmasterNip || '-'}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. LEMBAR JAWABAN SISWA */}
      {docMode === 'lembar-jawaban' && <HasilUjianTab />}
    </div>
  );
}
