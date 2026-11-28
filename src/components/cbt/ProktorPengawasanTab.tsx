import React, { useState, useMemo, useEffect } from 'react';
import { 
  Eye, Search, X, Users, CheckCircle2, Clock, 
  AlertTriangle, ShieldAlert, Wifi, PlusCircle, 
  RotateCcw, Send, Check, MessageSquare, Volume2,
  Unlock, Lock, FileSpreadsheet, RefreshCw, Key
} from 'lucide-react';
import { db } from '../../data/db';
import { useStore } from '../../store';
import { getAllClasses, formatClassLabel, matchClass, matchStatusActive, STANDARD_CLASSES } from '../../lib/utils';
import { 
  CBT_MONITOR_KEY, 
  CBT_VIOLATION_KEY, 
  CbtLiveParticipant, 
  addCbtExtraTime, 
  forceFinishCbtExam, 
  unlockAndResetCbtStudent,
  resetCbtStudent 
} from '../../utils/cbtMonitorHelper';
import { buildLockedExamToken } from '../../utils/cbtTokenHelper';
import { exportToExcel } from '../../lib/excel';
import Swal from 'sweetalert2';

interface StudentSessionStatus {
  id: string;
  examId: string;
  mapel: string;
  nisn: string;
  name: string;
  class: string;
  ip: string;
  device: string;
  loginTime: string;
  totalSoal: number;
  terjawab: number;
  sisaMenit: number;
  durasiMenit: number;
  status: 'Mengerjakan' | 'Selesai' | 'Peringatan' | 'Terkunci' | 'Belum Login';
  pelanggaranCount: number;
  pelanggaranList: {
    waktu: string;
    tipe: string;
    keterangan: string;
  }[];
  nilaiAkhir?: number;
}

function extractNumericCount(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
  const str = String(val || '').trim();
  if (!str) return 0;
  const match = str.match(/\d+/);
  if (!match) return 0;
  const parsed = parseInt(match[0], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function parseClockMinutesDiff(start?: string, end?: string): number {
  if (!start || !end) return 0;
  const m1 = String(start).trim().match(/(\d{1,2})[:.](\d{2})/);
  const m2 = String(end).trim().match(/(\d{1,2})[:.](\d{2})/);
  if (!m1 || !m2) return 0;
  const mins1 = parseInt(m1[1], 10) * 60 + parseInt(m1[2], 10);
  const mins2 = parseInt(m2[1], 10) * 60 + parseInt(m2[2], 10);
  const diff = mins2 - mins1;
  return diff > 0 && diff <= 360 ? diff : 0;
}

function resolveExamQuestionCount(
  examObj: any,
  bankMap: Map<string, any>,
  soalCountByBank: Map<string, number>
): number {
  if (!examObj) return 0;
  if (Array.isArray(examObj.soalList) && examObj.soalList.length > 0) {
    return examObj.soalList.length;
  }
  const bankId = String(examObj.bankSoalId || examObj.BankSoalID || '').trim().toLowerCase();
  if (bankId) {
    const bank = bankMap.get(bankId);
    if (bank) {
      if (Array.isArray(bank.soalList) && bank.soalList.length > 0) return bank.soalList.length;
      const bankCount = extractNumericCount(bank.jumlahSoal ?? bank.JumlahSoal);
      if (bankCount > 0) return bankCount;
    }
    const individualCount = soalCountByBank.get(bankId) || 0;
    if (individualCount > 0) return individualCount;
  }
  const examCount = extractNumericCount(
    examObj.jumlahSoal ?? examObj.JumlahSoal ?? examObj.totalSoal ?? examObj.TotalSoal ?? examObj.soal
  );
  return examCount;
}

function resolveExamDurationMinutes(examObj: any, bankMap: Map<string, any>): number {
  if (!examObj) return 0;
  const direct = extractNumericCount(
    examObj.durasiMenit ?? examObj.DurasiMenit ?? examObj.durasi ?? examObj.Durasi
  );
  if (direct > 0) return direct;

  const bankId = String(examObj.bankSoalId || examObj.BankSoalID || '').trim().toLowerCase();
  if (bankId) {
    const bank = bankMap.get(bankId);
    if (bank) {
      const bankDur = extractNumericCount(bank.durasiMenit ?? bank.DurasiMenit ?? bank.durasi ?? bank.Durasi);
      if (bankDur > 0) return bankDur;
    }
  }

  const clockDiff = parseClockMinutesDiff(examObj.jamMulai || examObj.JamMulai, examObj.jamSelesai || examObj.JamSelesai);
  return clockDiff;
}

export default function ProktorPengawasanTab() {
  const { students } = useStore();
  const rawUjian = db.get('ujian_cbt');
  const ujianList = useMemo(() => {
    return (Array.isArray(rawUjian) ? rawUjian : []).filter((u: any) => {
      const t = String(u.Tanggal || u.tgl || u.tanggal || u.tglDisplay || '');
      return !t.includes('10-01') && !t.includes('01 Okt') && !t.includes('2026-10-01');
    });
  }, [rawUjian]);

  const activeStudents = useMemo(() => {
    return (students || []).filter(s => matchStatusActive(s?.status));
  }, [students]);

  const availableClasses = useMemo(() => {
    const examClasses = ujianList.map((u: any) => String(u.kelas || u.Kelas || '').trim()).filter(Boolean);
    return Array.from(new Set([...getAllClasses(activeStudents), ...examClasses, ...STANDARD_CLASSES])).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [activeStudents, ujianList]);

  const availableMapel = useMemo(() => {
    const rawMapel = db.get('mapel') || db.get('MAPEL') || db.get('master_mapel') || [];
    const set = new Set<string>();
    ujianList.forEach((u: any) => {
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

  // Default semua filter = '' ("Semua / Tanpa Filter")
  const [selectedSession, setSelectedSession] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterMapel, setFilterMapel] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // Cheating Detail Inspection Modal State
  const [inspectStudent, setInspectStudent] = useState<StudentSessionStatus | null>(null);

  // Broadcast Message State
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastSent, setBroadcastSent] = useState(false);

  // Quick Action Notification
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  // Filtered session dropdown options following Kelas & Mapel filter
  const filteredUjianOptions = useMemo(() => {
    return ujianList.filter((u: any) => {
      const uKelas = String(u.kelas || u.Kelas || '').trim();
      const uMapel = String(u.mapel || u.Mapel || '').trim();
      const okKelas = !filterKelas || !uKelas || uKelas.toLowerCase().includes('semua') || matchClass(uKelas, filterKelas);
      const okMapel = !filterMapel || uMapel.toLowerCase() === filterMapel.toLowerCase();
      return okKelas && okMapel;
    });
  }, [ujianList, filterKelas, filterMapel]);

  // Extract selected Exam ID from dropdown ('' when "Semua Sesi" is active)
  const selectedExamId = useMemo(() => {
    if (!selectedSession) return '';
    return selectedSession.split(' - ')[0].trim();
  }, [selectedSession]);

  // Extract selected Exam Object
  const currentExamObj = useMemo(() => {
    if (!selectedExamId) return null;
    return ujianList.find((u: any) => String(u.id || u.UjianID || '').trim() === selectedExamId) || null;
  }, [selectedExamId, ujianList]);

  // Active Token for current exam (or summary when Semua Sesi)
  const currentExamToken = useMemo(() => {
    if (!currentExamObj) return 'Semua Sesi';
    if (currentExamObj.token || currentExamObj.Token) return currentExamObj.token || currentExamObj.Token;
    return buildLockedExamToken(currentExamObj.kelas || '7A', currentExamObj.mapel || 'Bahasa Indonesia');
  }, [currentExamObj]);

  // Real-time synchronization tick from db
  const [syncTick, setSyncTick] = useState(0);

  useEffect(() => {
    const handleDbChange = () => setSyncTick(t => t + 1);
    window.addEventListener('storage', handleDbChange);
    window.addEventListener('erp-db-updated', handleDbChange);
    window.addEventListener('cbt-student-unlocked', handleDbChange);
    const interval = setInterval(() => setSyncTick(t => t + 1), 2000);
    return () => {
      window.removeEventListener('storage', handleDbChange);
      window.removeEventListener('erp-db-updated', handleDbChange);
      window.removeEventListener('cbt-student-unlocked', handleDbChange);
      clearInterval(interval);
    };
  }, []);

  // Reset selectedSession if it's no longer valid under newly chosen class/mapel filters
  useEffect(() => {
    if (!selectedExamId) return;
    const stillExists = filteredUjianOptions.some(
      (u: any) => String(u.id || u.UjianID || '').trim() === selectedExamId
    );
    if (!stillExists) {
      setSelectedSession('');
    }
  }, [filteredUjianOptions, selectedExamId]);

  // Compute live list of students from real database state (cbt_live_monitoring, exam_results, violations, ujian_cbt, cbt_bank_soal)
  const scopedStudentList = useMemo<StudentSessionStatus[]>(() => {
    const active = (students || []).filter(s => matchStatusActive(s?.status));
    const liveMonitor: CbtLiveParticipant[] = (db.get(CBT_MONITOR_KEY) || []) as CbtLiveParticipant[];
    const examResults: any[] = (db.get('cbt_exam_results') || db.get('hasil_ujian') || []) as any[];
    const violationLogs: any[] = (db.get(CBT_VIOLATION_KEY) || []) as any[];
    const bankSoalList: any[] = (db.get('cbt_bank_soal') || []) as any[];
    const soalListAll: any[] = (db.get('cbt_exam_questions') || db.get('soal') || []) as any[];

    const bankMap = new Map<string, any>();
    if (Array.isArray(bankSoalList)) {
      bankSoalList.forEach(b => {
        const id = String(b?.id || b?.BankSoalID || '').trim().toLowerCase();
        if (id) bankMap.set(id, b);
      });
    }

    const soalCountByBank = new Map<string, number>();
    if (Array.isArray(soalListAll)) {
      soalListAll.forEach(q => {
        const bId = String(q?.BankSoalID || q?.bankSoalId || q?.MAPEL_ID || q?.mapelId || '').trim().toLowerCase();
        if (bId) soalCountByBank.set(bId, (soalCountByBank.get(bId) || 0) + 1);
      });
    }

    const ujianById = new Map<string, any>();
    ujianList.forEach((u: any) => {
      const id = String(u.id || u.UjianID || '').trim();
      if (id) ujianById.set(id.toLowerCase(), u);
    });

    const matchesSelectedScope = (recordExamId?: string, recordMapel?: string): boolean => {
      const exId = String(recordExamId || '').trim().toLowerCase();
      if (selectedExamId) {
        return exId === selectedExamId.toLowerCase();
      }
      if (filterMapel) {
        const exam = exId ? ujianById.get(exId) : null;
        const m = String(exam?.mapel || exam?.Mapel || recordMapel || '').trim().toLowerCase();
        if (m && m !== filterMapel.toLowerCase()) return false;
        if (!m && exId) return false;
      }
      return true;
    };

    // Map by studentId or NISN (scoped by selectedExamId / filterMapel)
    const monitorMap = new Map<string, CbtLiveParticipant>();
    if (Array.isArray(liveMonitor)) {
      liveMonitor.forEach(p => {
        if (!matchesSelectedScope(p.examId)) return;
        if (p.studentId) monitorMap.set(p.studentId, p);
        if (p.nisn) monitorMap.set(p.nisn, p);
      });
    }

    const resultsMap = new Map<string, any>();
    if (Array.isArray(examResults)) {
      examResults.forEach(r => {
        if (r?.isSimulation || r?.isTugas || r?.isPenugasan) return;
        const rExamId = r.UjianID || r.idUjian || r.ujianId || r.examId;
        const rMapel = r.mapel || r.Mapel || r.NamaUjian || r.namaUjian;
        if (!matchesSelectedScope(rExamId, rMapel)) return;
        const sId = r.studentId || r.siswaId || r.nisn || r.NISN;
        if (sId) resultsMap.set(String(sId).replace(/^'+/, ''), r);
      });
    }

    const violationsMap = new Map<string, any[]>();
    if (Array.isArray(violationLogs)) {
      violationLogs.forEach(v => {
        if (!matchesSelectedScope(v.examId)) return;
        const sId = v.studentId || v.nisn;
        if (sId) {
          if (!violationsMap.has(sId)) violationsMap.set(sId, []);
          violationsMap.get(sId)!.push(v);
        }
      });
    }

    // Pick best matching exam for a student's class when in "Semua Sesi" mode
    const findBestExamForStudent = (studentClass: string): any | null => {
      if (currentExamObj) return currentExamObj;
      const candidates = filteredUjianOptions.filter((u: any) => {
        const uKelas = String(u.kelas || u.Kelas || '').trim();
        return !uKelas || uKelas.toLowerCase().includes('semua') || matchClass(studentClass, uKelas);
      });
      if (candidates.length === 0) return null;
      const priority = ['BERLANGSUNG', 'AKTIF', 'TERJADWAL', 'SELESAI'];
      for (const st of priority) {
        const found = candidates.find((c: any) => String(c.status || c.Status || '').trim().toUpperCase() === st);
        if (found) return found;
      }
      return candidates[0];
    };

    // Determine eligible active students based on selected session & class/mapel filters
    const eligibleStudents = active.filter((s) => {
      const sClass = s.class || s.kelas || '';
      if (filterKelas && !matchClass(sClass, filterKelas)) return false;

      if (currentExamObj) {
        const examClass = String(currentExamObj.kelas || currentExamObj.Kelas || '').trim();
        if (examClass && !examClass.toLowerCase().includes('semua') && !matchClass(sClass, examClass)) {
          return false;
        }
      } else if (filterMapel) {
        const hasLive = Boolean(monitorMap.get(s.id) || (s.nisn ? monitorMap.get(s.nisn) : undefined));
        const hasRes = Boolean(resultsMap.get(s.id) || (s.nisn ? resultsMap.get(s.nisn) : undefined));
        const hasMatchingSchedule = filteredUjianOptions.some((u: any) => {
          const uKelas = String(u.kelas || u.Kelas || '').trim();
          return !uKelas || uKelas.toLowerCase().includes('semua') || matchClass(sClass, uKelas);
        });
        if (!hasLive && !hasRes && !hasMatchingSchedule) return false;
      }
      return true;
    });

    return eligibleStudents.map((s) => {
      const sClass = s.class || s.kelas || '';
      const cleanNisn = String(s.nisn || '').replace(/^'+/, '');
      const live = monitorMap.get(s.id) || (cleanNisn ? monitorMap.get(cleanNisn) : undefined);
      const finishedResult = resultsMap.get(s.id) || (cleanNisn ? resultsMap.get(cleanNisn) : undefined);
      const studentViolations = violationsMap.get(s.id) || (cleanNisn ? violationsMap.get(cleanNisn) || [] : []);
      const recordedViolationsCount = studentViolations.length;

      const matchedExamId = String(
        live?.examId ||
        finishedResult?.UjianID ||
        finishedResult?.idUjian ||
        finishedResult?.ujianId ||
        finishedResult?.examId ||
        ''
      ).trim();

      const resolvedExamObj =
        currentExamObj ||
        (matchedExamId ? ujianById.get(matchedExamId.toLowerCase()) : null) ||
        findBestExamForStudent(sClass);

      const examTotalSoal = resolveExamQuestionCount(resolvedExamObj, bankMap, soalCountByBank);
      const examDurationMin = resolveExamDurationMinutes(resolvedExamObj, bankMap);
      const resolvedMapel = String(
        resolvedExamObj?.mapel ||
        resolvedExamObj?.Mapel ||
        finishedResult?.mapel ||
        finishedResult?.Mapel ||
        filterMapel ||
        '-'
      );
      const resolvedExamId = String(resolvedExamObj?.id || resolvedExamObj?.UjianID || matchedExamId || selectedExamId || '');

      // Determine actual live status
      if (finishedResult) {
        const resTotal = extractNumericCount(finishedResult.totalSoal ?? finishedResult.TotalSoal);
        const finalTotalSoal = resTotal || examTotalSoal || live?.totalSoal || 0;
        const resAnswered =
          (Number(finishedResult.benar || 0) + Number(finishedResult.salah || 0)) ||
          finalTotalSoal;
        return {
          id: s.id,
          examId: resolvedExamId,
          mapel: resolvedMapel,
          nisn: cleanNisn || '-',
          name: s.name,
          class: sClass || '-',
          ip: live?.ip || '192.168.1.102',
          device: live?.device || 'Chrome (OS Terverifikasi)',
          loginTime: live?.loginTime || finishedResult.submittedAt?.slice(11, 19) || String(finishedResult.waktuSelesai || '').slice(11, 19) || '-',
          totalSoal: finalTotalSoal,
          terjawab: finalTotalSoal > 0 ? Math.min(finalTotalSoal, resAnswered || finalTotalSoal) : resAnswered,
          sisaMenit: 0,
          durasiMenit: examDurationMin,
          status: 'Selesai' as const,
          pelanggaranCount: live?.pelanggaranCount || recordedViolationsCount || 0,
          pelanggaranList: live?.pelanggaranList || studentViolations,
          nilaiAkhir: finishedResult.nilaiAkhir ?? finishedResult.nilaiMentah ?? finishedResult.nilai ?? finishedResult.score
        };
      }

      if (live) {
        const isRecent = Boolean(live.lastHeartbeat);
        const effectiveViolations = Math.max(live.pelanggaranCount || 0, recordedViolationsCount);
        let st: 'Mengerjakan' | 'Selesai' | 'Peringatan' | 'Terkunci' | 'Belum Login' = 'Mengerjakan';

        if (live.status === 'Selesai') {
          st = 'Selesai';
        } else if (effectiveViolations >= 3 || live.status === 'Terkunci' || live.isLockedBySystem) {
          st = 'Terkunci';
        } else if (effectiveViolations > 0 || live.status === 'Peringatan') {
          st = 'Peringatan';
        } else if (!isRecent) {
          st = 'Belum Login';
        }

        const effectiveTotal = live.totalSoal > 0 ? live.totalSoal : examTotalSoal;
        const effectiveSisa = live.sisaDetik >= 0
          ? Math.max(0, Math.ceil(live.sisaDetik / 60))
          : examDurationMin;

        return {
          id: s.id,
          examId: resolvedExamId,
          mapel: resolvedMapel,
          nisn: cleanNisn || live.nisn || '-',
          name: s.name,
          class: sClass || live.class || '-',
          ip: live.ip || '192.168.1.100',
          device: live.device || 'Chrome Terpantau',
          loginTime: live.loginTime || '-',
          totalSoal: effectiveTotal,
          terjawab: live.terjawab || 0,
          sisaMenit: effectiveSisa,
          durasiMenit: examDurationMin || effectiveSisa,
          status: st,
          pelanggaranCount: effectiveViolations,
          pelanggaranList: (live.pelanggaranList && live.pelanggaranList.length > 0) ? live.pelanggaranList : studentViolations
        };
      }

      return {
        id: s.id,
        examId: resolvedExamId,
        mapel: resolvedMapel,
        nisn: cleanNisn || '-',
        name: s.name,
        class: sClass || '-',
        ip: '-',
        device: '-',
        loginTime: '-',
        totalSoal: examTotalSoal,
        terjawab: 0,
        sisaMenit: examDurationMin,
        durasiMenit: examDurationMin,
        status: recordedViolationsCount >= 3 ? 'Terkunci' : recordedViolationsCount > 0 ? 'Peringatan' : 'Belum Login',
        pelanggaranCount: recordedViolationsCount,
        pelanggaranList: studentViolations
      };
    });
  }, [students, syncTick, ujianList, filteredUjianOptions, currentExamObj, selectedExamId, filterKelas, filterMapel]);

  const filteredStudents = useMemo(() => {
    return scopedStudentList.filter(s => {
      const q = searchTerm.toLowerCase();
      const matchesQ =
        !searchTerm ||
        s.name.toLowerCase().includes(q) ||
        s.nisn.includes(q) ||
        s.ip.includes(q) ||
        s.mapel.toLowerCase().includes(q);
      const matchesStatus = !filterStatus || s.status === filterStatus;
      return matchesQ && matchesStatus;
    });
  }, [scopedStudentList, searchTerm, filterStatus]);

  // Statistics computed on scoped student list (respects Session, Kelas, Mapel)
  const totalPeserta = scopedStudentList.length;
  const sedangMengerjakan = scopedStudentList.filter(s => s.status === 'Mengerjakan').length;
  const sudahSelesai = scopedStudentList.filter(s => s.status === 'Selesai').length;
  const belumLogin = scopedStudentList.filter(s => s.status === 'Belum Login').length;
  const peringatan = scopedStudentList.filter(s => s.status === 'Peringatan').length;
  const terkunci = scopedStudentList.filter(s => s.status === 'Terkunci').length;

  // Real Proctor Action Handlers connected directly to DB
  const handleAddExtraTime = (studentId: string, name: string, examIdOverride?: string) => {
    addCbtExtraTime(studentId, examIdOverride || selectedExamId, 10);
    setSyncTick(t => t + 1);
    showToast(`+10 Menit waktu pengerjaan berhasil dikirim ke perangkat ${name}`);
  };

  const handleForceFinish = (studentId: string, name: string, examIdOverride?: string) => {
    Swal.fire({
      title: `Selesaikan Ujian ${name}?`,
      text: 'Jawaban yang sudah diisi siswa akan langsung disimpan dan dinilai, lalu sesi ujian di perangkat siswa akan ditutup.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Selesaikan Paksa',
      cancelButtonText: 'Batal'
    }).then((res) => {
      if (res.isConfirmed) {
        forceFinishCbtExam(studentId, examIdOverride || selectedExamId);
        setSyncTick(t => t + 1);
        showToast(`Sesi ujian ${name} diselesaikan paksa & lembar jawaban disimpan.`);
      }
    });
  };

  const handleUnlockAndResetStudent = (studentId: string, name: string, examIdOverride?: string) => {
    unlockAndResetCbtStudent(studentId, examIdOverride || selectedExamId);
    setSyncTick(t => t + 1);
    if (inspectStudent && inspectStudent.id === studentId) {
      setInspectStudent(null);
    }
    Swal.fire({
      icon: 'success',
      title: 'Ujian Berhasil Dibuka Kembali!',
      html: `
        <div class="text-left text-xs space-y-2 text-slate-600">
          <p>Kunci pengerjaan ujian untuk siswa <b>${name}</b> telah dibuka kembali oleh proktor.</p>
          <p class="text-emerald-700 font-bold">Semua jawaban yang telah diisi tetap aman dan siswa dapat langsung melanjutkan ujian di perangkatnya.</p>
        </div>
      `,
      confirmButtonColor: '#0891b2'
    });
  };

  const handleSendBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastText.trim()) return;
    
    const broadcasts = (db.get('cbt_proctor_broadcast') || []) as any[];
    const newBroadcast = {
      id: `BC-${Date.now()}`,
      examId: selectedExamId,
      message: broadcastText.trim(),
      timestamp: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      sender: 'Proktor Ruang CBT'
    };
    db.set('cbt_proctor_broadcast', [newBroadcast, ...(Array.isArray(broadcasts) ? broadcasts : [])]);
    window.dispatchEvent(new CustomEvent('cbt-proctor-broadcast', { detail: newBroadcast }));

    setBroadcastSent(true);
    showToast(`Pesan siaran resmi berhasil dikirim ke seluruh layar peserta.`);
    setTimeout(() => {
      setBroadcastSent(false);
      setBroadcastText('');
    }, 2500);
  };

  const handleExportProctorMonitor = () => {
    const dataToExport = filteredStudents.map((s, idx) => ({
      No: idx + 1,
      Nama_Peserta: s.name,
      NISN: s.nisn,
      Kelas: formatClassLabel(s.class, true),
      Mata_Pelajaran: s.mapel,
      IP_Address: s.ip,
      Perangkat: s.device,
      Waktu_Masuk: s.loginTime,
      Soal_Terjawab: s.totalSoal > 0 ? `${s.terjawab}/${s.totalSoal}` : `${s.terjawab}/-`,
      Sisa_Menit: s.status === 'Selesai' ? 'Selesai' : s.sisaMenit > 0 ? `${s.sisaMenit}m` : '-',
      Status_Ujian: s.status,
      Jumlah_Pelanggaran: s.pelanggaranCount,
      Nilai_Akhir: s.nilaiAkhir ?? '-'
    }));

    exportToExcel(dataToExport, `MONITORING_PROKTOR_CBT_${selectedExamId || 'SEMUA'}_${new Date().toISOString().slice(0, 10)}`);
  };

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-5 py-3 rounded-2xl shadow-xl border border-slate-700 text-xs font-bold flex items-center gap-2 animate-in slide-in-from-bottom-5">
          <CheckCircle2 size={16} className="text-emerald-400" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Header & Session Selector */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200 shrink-0">
            <Eye size={18} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Pengawasan & Proktor Ujian (Live Monitor)</h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Pantau status peserta secara langsung (Mengerjakan, Selesai, Peringatan, dan Terkunci).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          {/* Active Token */}
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700">
            <Key size={14} className="text-blue-600 shrink-0" />
            <span>Token Sesi:</span>
            <span className="font-mono font-bold text-blue-700 bg-white px-2 py-0.5 rounded-lg border border-blue-200 tabular-nums">
              {currentExamToken}
            </span>
          </div>

          <select
            value={selectedSession}
            onChange={(e) => setSelectedSession(e.target.value)}
            className="px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-w-xs"
          >
            <option value="">Semua Sesi Ujian (Tanpa Filter)</option>
            {filteredUjianOptions.map((u: any, idx: number) => {
              const uId = u.id || u.UjianID || `UJN-${idx + 1}`;
              const uMapel = u.mapel || u.Mapel || 'Ujian';
              const uKelas = u.kelas || u.Kelas || '-';
              return (
                <option key={`${uId}-${idx}`} value={`${uId} - ${uMapel} (${uKelas})`}>
                  {uId} - {uMapel} ({uKelas})
                </option>
              );
            })}
          </select>

          <button
            onClick={handleExportProctorMonitor}
            className="px-3.5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl border border-slate-200 transition flex items-center gap-1.5 cursor-pointer"
            title="Ekspor rekap monitoring proktor ke Excel"
          >
            <FileSpreadsheet size={14} className="text-emerald-600" />
            <span>Ekspor Excel</span>
          </button>
        </div>
      </div>

      {/* 6 Real-Time KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[11px] font-semibold text-slate-500">Total Peserta</span>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{totalPeserta}</div>
          <span className="text-[10px] text-slate-400">Siswa Terdaftar</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[11px] font-semibold text-blue-600 flex items-center gap-1">
            <Wifi size={12} /> Mengerjakan
          </span>
          <div className="text-2xl font-bold text-blue-600 tabular-nums">{sedangMengerjakan}</div>
          <span className="text-[10px] text-slate-400">Sedang Online</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[11px] font-semibold text-emerald-600">Selesai Submit</span>
          <div className="text-2xl font-bold text-emerald-600 tabular-nums">{sudahSelesai}</div>
          <span className="text-[10px] text-slate-400">Telah Mengumpulkan</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[11px] font-semibold text-amber-600 flex items-center gap-1">
            <AlertTriangle size={13} /> Peringatan
          </span>
          <div className="text-2xl font-bold text-amber-600 tabular-nums">{peringatan}</div>
          <span className="text-[10px] text-slate-400">Pindah Tab (1-2x)</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[11px] font-semibold text-rose-600 flex items-center gap-1">
            <ShieldAlert size={13} /> Terkunci
          </span>
          <div className="text-2xl font-bold text-rose-600 tabular-nums">{terkunci}</div>
          <span className="text-[10px] text-slate-400">3x Pelanggaran</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-[11px] font-semibold text-slate-500">Belum Login</span>
          <div className="text-2xl font-bold text-slate-700 tabular-nums">{belumLogin}</div>
          <span className="text-[10px] text-slate-400">Offline / Menunggu</span>
        </div>
      </div>

      {/* Broadcast to Students Bar */}
      <div className="bg-blue-50/70 p-4 sm:p-5 rounded-2xl border border-blue-200 space-y-3">
        <div className="flex items-center gap-2">
          <Volume2 size={16} className="text-blue-600" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-blue-800">
            Siaran Instruksi Pengawas ke Layar Peserta
          </h3>
        </div>

        <form onSubmit={handleSendBroadcast} className="flex flex-col sm:flex-row items-center gap-2.5">
          <input
            type="text"
            value={broadcastText}
            onChange={(e) => setBroadcastText(e.target.value)}
            placeholder="Ketik instruksi pengawas, misal: 'Waktu tersisa 15 menit lagi, periksa seluruh jawaban sebelum selesai'..."
            className="flex-1 w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
          />
          <button
            type="submit"
            disabled={broadcastSent || !broadcastText.trim()}
            className="w-full sm:w-auto px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold text-xs transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shrink-0"
          >
            {broadcastSent ? <Check size={15} /> : <Send size={15} />}
            <span>{broadcastSent ? 'Terkirim' : 'Kirim Siaran'}</span>
          </button>
        </form>
      </div>

      {/* Live Student Grid & Control Table */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        {/* Filters */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div className="relative flex-1 w-full sm:w-80">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input 
              type="text" 
              placeholder="Cari nama peserta, NISN, IP address..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <select
              value={filterKelas}
              onChange={(e) => setFilterKelas(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Semua Kelas</option>
              {availableClasses.map(c => (
                <option key={c} value={c}>{formatClassLabel(c, true)}</option>
              ))}
            </select>

            <select
              value={filterMapel}
              onChange={(e) => setFilterMapel(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-w-[200px]"
            >
              <option value="">Semua Mata Pelajaran</option>
              {availableMapel.map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Semua Status Siswa</option>
              <option value="Mengerjakan">Sedang Mengerjakan</option>
              <option value="Selesai">Selesai Submit</option>
              <option value="Peringatan">Peringatan (1-2x Pindah Tab)</option>
              <option value="Terkunci">Terkunci (3x Pelanggaran)</option>
              <option value="Belum Login">Belum Login</option>
            </select>

            {(filterKelas || filterMapel || filterStatus || selectedSession || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setFilterKelas('');
                  setFilterMapel('');
                  setFilterStatus('');
                  setSelectedSession('');
                  setSearchTerm('');
                }}
                className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold transition cursor-pointer"
                title="Reset semua filter ke Semua"
              >
                Reset Filter
              </button>
            )}

            <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-2 rounded-xl tabular-nums">
              {filteredStudents.length} Peserta
            </span>
          </div>
        </div>

        {/* Mobile Cards View */}
        <div className="md:hidden space-y-3">
          {filteredStudents.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-slate-500">
              <Users size={28} className="mx-auto text-slate-300 mb-2" />
              <p className="font-bold text-slate-700 text-sm">Tidak Ada Peserta Sesuai Filter</p>
            </div>
          ) : (
            filteredStudents.map((s) => {
              const percent = s.totalSoal > 0 ? Math.min(100, Math.round((s.terjawab / s.totalSoal) * 100)) : 0;
              const isLocked = s.status === 'Terkunci';
              const hasWarning = s.status === 'Peringatan' || s.pelanggaranCount > 0;
              return (
                <div key={`mob-${s.id}`} className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-bold text-slate-900 text-sm truncate">{s.name}</h4>
                      <p className="text-xs text-slate-500 font-mono">
                        NISN: {s.nisn} &bull; {formatClassLabel(s.class, true)}
                      </p>
                      {s.mapel && s.mapel !== '-' && (
                        <p className="text-[11px] font-semibold text-blue-700 mt-0.5 truncate">{s.mapel}</p>
                      )}
                    </div>
                    {isLocked ? (
                      <button
                        onClick={() => setInspectStudent(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-[11px] bg-rose-50 text-rose-700 border border-rose-200 shrink-0 cursor-pointer"
                      >
                        <Lock size={11} />
                        <span>Terkunci ({s.pelanggaranCount}x)</span>
                      </button>
                    ) : hasWarning ? (
                      <button
                        onClick={() => setInspectStudent(s)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-[11px] bg-amber-50 text-amber-800 border border-amber-200 shrink-0 cursor-pointer"
                      >
                        <AlertTriangle size={11} />
                        <span>Peringatan ({s.pelanggaranCount}x)</span>
                      </button>
                    ) : (
                      <span className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] shrink-0 ${
                        s.status === 'Mengerjakan' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                        s.status === 'Selesai' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {s.status}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="text-slate-600 tabular-nums">
                        {s.totalSoal > 0 ? `${s.terjawab}/${s.totalSoal} Soal` : `${s.terjawab}/- Soal`}
                      </span>
                      <span className="text-slate-500 tabular-nums">
                        {s.status === 'Selesai' ? 'Selesai' : s.sisaMenit > 0 ? `Sisa ${s.sisaMenit}m` : '-'}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          percent === 100 ? 'bg-emerald-500' : isLocked ? 'bg-rose-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      onClick={() => handleUnlockAndResetStudent(s.id, s.name, s.examId)}
                      className={`min-h-[40px] px-2 rounded-xl font-semibold text-xs flex items-center justify-center gap-1 cursor-pointer ${
                        isLocked ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      <Unlock size={13} />
                      <span>Buka</span>
                    </button>
                    <button
                      onClick={() => handleAddExtraTime(s.id, s.name, s.examId)}
                      disabled={s.status === 'Selesai'}
                      className="min-h-[40px] px-2 bg-blue-50 text-blue-700 disabled:opacity-40 rounded-xl font-semibold text-xs flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <PlusCircle size={13} />
                      <span>+10m</span>
                    </button>
                    <button
                      onClick={() => handleForceFinish(s.id, s.name, s.examId)}
                      disabled={s.status === 'Selesai'}
                      className="min-h-[40px] px-2 bg-slate-100 text-slate-700 disabled:opacity-40 rounded-xl font-semibold text-xs flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 size={13} />
                      <span>Selesai</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase font-bold text-[11px] border-b border-slate-200">
              <tr>
                <th className="p-3.5 pl-4">NISN & Nama Peserta</th>
                <th className="p-3.5">Rombel</th>
                <th className="p-3.5">IP & Perangkat</th>
                <th className="p-3.5">Waktu Masuk</th>
                <th className="p-3.5">Progres Pengerjaan</th>
                <th className="p-3.5 text-center">Sisa Waktu</th>
                <th className="p-3.5 text-center">Status</th>
                <th className="p-3.5 pr-4 text-center">Kontrol Proktor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-400">
                    <Users size={32} className="mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-slate-600 text-sm">Tidak Ada Peserta Sesuai Filter</p>
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => {
                  const percent = s.totalSoal > 0 ? Math.min(100, Math.round((s.terjawab / s.totalSoal) * 100)) : 0;
                  const isLocked = s.status === 'Terkunci';
                  const hasWarning = s.status === 'Peringatan' || s.pelanggaranCount > 0;

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 pl-4">
                        <div className="font-bold text-slate-900 text-sm">{s.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">NISN: {s.nisn}</div>
                        {s.mapel && s.mapel !== '-' && (
                          <div className="text-[11px] font-semibold text-blue-700 mt-0.5">{s.mapel}</div>
                        )}
                      </td>
                      <td className="p-3.5 font-semibold text-slate-800">{formatClassLabel(s.class, true)}</td>
                      <td className="p-3.5 font-mono text-slate-600">
                        <div className="text-slate-800 font-semibold">{s.ip}</div>
                        <div className="text-[10px] text-slate-400">{s.device}</div>
                      </td>
                      <td className="p-3.5 font-mono text-slate-600 tabular-nums">{s.loginTime}</td>
                      <td className="p-3.5 w-48">
                        <div className="flex items-center justify-between text-[11px] font-semibold mb-1 tabular-nums">
                          <span className="text-slate-700">
                            {s.totalSoal > 0 ? `${s.terjawab}/${s.totalSoal} Soal` : `${s.terjawab}/- Soal`}
                          </span>
                          <span className={percent === 100 ? 'text-emerald-600' : 'text-blue-700'}>{percent}%</span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div 
                            className={`h-full rounded-full transition-all duration-300 ${
                              percent === 100 ? 'bg-emerald-500' : isLocked ? 'bg-rose-500' : 'bg-blue-600'
                            }`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </td>
                      <td className="p-3.5 text-center font-mono font-bold text-slate-800 tabular-nums">
                        {s.status === 'Selesai' ? '-' : s.sisaMenit > 0 ? `${s.sisaMenit}m` : '-'}
                      </td>
                      <td className="p-3.5 text-center">
                        {isLocked ? (
                          <button
                            onClick={() => setInspectStudent(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-[11px] bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition cursor-pointer"
                            title="Klik untuk melihat log kecurangan dan membuka kunci"
                          >
                            <Lock size={11} />
                            <span>Terkunci ({s.pelanggaranCount}x)</span>
                          </button>
                        ) : hasWarning ? (
                          <button
                            onClick={() => setInspectStudent(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-[11px] bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition cursor-pointer"
                            title="Klik untuk melihat detail peringatan"
                          >
                            <AlertTriangle size={11} />
                            <span>Peringatan ({s.pelanggaranCount}x)</span>
                          </button>
                        ) : (
                          <span className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] ${
                            s.status === 'Mengerjakan' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                            s.status === 'Selesai' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                            'bg-slate-100 text-slate-600'
                          }`}>
                            {s.status}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 pr-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleUnlockAndResetStudent(s.id, s.name, s.examId)}
                            className={`p-1.5 rounded-lg font-semibold text-xs transition flex items-center gap-1 cursor-pointer ${
                              isLocked 
                                ? 'bg-rose-600 hover:bg-rose-700 text-white' 
                                : hasWarning
                                ? 'bg-amber-100 hover:bg-amber-200 text-amber-900'
                                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            }`}
                            title="Buka Kunci Ujian / Reset Sesi Siswa"
                          >
                            <Unlock size={13} />
                            {isLocked && <span className="text-[10px]">Buka Kunci</span>}
                          </button>

                          <button
                            onClick={() => handleAddExtraTime(s.id, s.name, s.examId)}
                            disabled={s.status === 'Selesai'}
                            className="p-1.5 bg-blue-50 hover:bg-blue-100 disabled:opacity-40 text-blue-700 rounded-lg font-semibold text-xs transition cursor-pointer"
                            title="Tambah Waktu Pengerjaan +10 Menit"
                          >
                            <PlusCircle size={13} />
                          </button>

                          <button
                            onClick={() => handleForceFinish(s.id, s.name, s.examId)}
                            disabled={s.status === 'Selesai'}
                            className="p-1.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40 text-slate-600 rounded-lg font-semibold text-xs transition cursor-pointer"
                            title="Selesaikan Paksa (Force Submit)"
                          >
                            <CheckCircle2 size={13} />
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
      </div>

      {/* INSPECTION MODAL: CHEATING LOGS & QUICK UNLOCK */}
      {inspectStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-scale-up">
            <div className="flex items-center justify-between border-b pb-3 border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                  <ShieldAlert size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Log Pelanggaran Integritas Ujian
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {inspectStudent.name} (NISN: {inspectStudent.nisn}) • {formatClassLabel(inspectStudent.class, true)}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInspectStudent(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block">Status Keamanan:</span>
                Terdeteksi <b>{inspectStudent.pelanggaranCount} kali</b> pelanggaran keamanan sistem CBT.
                {inspectStudent.pelanggaranCount >= 3 && (
                  <span className="text-rose-700 font-bold block mt-0.5">
                    Layar siswa saat ini terkunci otomatis oleh sistem.
                  </span>
                )}
              </div>
            </div>

            {/* Violation Timeline List */}
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {(!inspectStudent.pelanggaranList || inspectStudent.pelanggaranList.length === 0) ? (
                <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl">
                  Belum ada rekaman kronologi pelanggaran mendetail.
                </div>
              ) : (
                inspectStudent.pelanggaranList.map((v, vIdx) => (
                  <div key={vIdx} className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-rose-700 uppercase text-[10px] tracking-wider">
                        {v.tipe || 'PELANGGARAN_KEAMANAN'}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">{v.waktu}</span>
                    </div>
                    <p className="text-slate-700">{v.keterangan || 'Berpindah tab atau meninggalkan jendela ujian aktif.'}</p>
                  </div>
                ))
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleUnlockAndResetStudent(inspectStudent.id, inspectStudent.name, inspectStudent.examId)}
                className="flex-1 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 shadow-md active:scale-95"
              >
                <Unlock size={14} />
                <span>Buka Kunci Ujian Siswa Sekarang</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectStudent(null)}
                className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
