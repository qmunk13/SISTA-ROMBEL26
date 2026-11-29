import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  X,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Send,
  Grid,
  Flag,
  Lock,
  Wifi,
  WifiOff,
  Save,
  Award,
  Download,
  ShieldAlert,
  Sparkles,
  Check
} from 'lucide-react';
import Swal from 'sweetalert2';
import {
  PenugasanSoalItem,
  SoalType,
  MatchingPair,
  ExamEvaluationSummary,
  EssayGradingStatus
} from '../../types/penugasanSoal';
import {
  calculateExamScore,
  getOptionsArray,
  exportExamResultToExcel
} from '../../utils/penugasanScoring';
import {
  validateExamSchedule,
  syncServerTimeOffset
} from '../../utils/examScheduleValidation';
import {
  saveLocalDraft,
  loadLocalDraft,
  clearLocalDraft,
  syncDraftToServer,
  enqueueOfflineSubmission,
  getOfflineSubmissionQueue,
  registerOfflineReconnectSync,
  gradeAllEssaysAndSummarize,
  submitPenugasanComplete,
  DraftSyncState
} from '../../services/examDraftSyncService';
import {
  submitCbtExamResult,
  persistCbtResultLocally,
  getRecentLocalCbtResults
} from '../../services/cbtSubmissionService';
import { recordCbtHeartbeat, recordCbtViolation } from '../../utils/cbtMonitorHelper';
import { db } from '../../data/db';

export interface MobileExamAssignmentSolverProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'penugasan' | 'cbt';
  examId: string;
  examTitle: string;
  mapel: string;
  kelas: string;
  jenjang?: string;
  semester?: string;
  durasiMenit?: number;
  questions: PenugasanSoalItem[];
  student?: {
    id?: string;
    name?: string;
    nama?: string;
    nisn?: string;
    nis?: string;
    class?: string;
    kelas?: string;
  } | null;
  examMeta?: any;
  isPreview?: boolean;
  enableAntiCheat?: boolean;
  requireToken?: boolean;
  onCompleted?: (payload: {
    summary: ExamEvaluationSummary;
    essayStatus?: EssayGradingStatus;
    queuedOffline?: boolean;
  }) => void;
}

function deterministicShuffle(items: string[], seedStr: string): string[] {
  const arr = [...items];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function MobileExamAssignmentSolver({
  isOpen,
  onClose,
  mode,
  examId,
  examTitle,
  mapel,
  kelas,
  jenjang = '',
  semester = 'Ganjil',
  durasiMenit = 60,
  questions,
  student,
  examMeta,
  isPreview = false,
  enableAntiCheat = false,
  requireToken = false,
  onCompleted
}: MobileExamAssignmentSolverProps) {
  const studentName = student?.name || student?.nama || 'Peserta Didik';
  const studentNisn = String(student?.nisn || student?.nis || student?.id || '').trim().replace(/^'+/, '');
  const studentId = String(student?.id || studentNisn || 'preview-user');
  const studentKey = studentNisn || studentId || studentName;
  const studentKelas = student?.kelas || student?.class || kelas || '';

  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [syncState, setSyncState] = useState<DraftSyncState>('IDLE');
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [summary, setSummary] = useState<ExamEvaluationSummary | null>(null);
  const [essayStatus, setEssayStatus] = useState<EssayGradingStatus | undefined>(undefined);
  const [queuedOfflineResult, setQueuedOfflineResult] = useState(false);
  const [startedAt, setStartedAt] = useState<string>(new Date().toISOString());

  // CBT Token & Schedule Gate
  const [hasEnteredExam, setHasEnteredExam] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [serverSyncDone, setServerSyncDone] = useState(false);

  // CBT Timer & Security
  const effectiveDurationSec = Math.max(5, Number(durasiMenit) || 60) * 60;
  const [timeLeft, setTimeLeft] = useState<number>(effectiveDurationSec);
  const [violationCount, setViolationCount] = useState(0);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);

  const autosaveTimerRef = useRef<any>(null);
  const hasForceSubmittedRef = useRef(false);
  const submitLockRef = useRef(false);
  const mainScrollRef = useRef<HTMLElement>(null);

  // Clean text-only view questions list
  const normalizedQuestions = useMemo(() => {
    return (questions || []).map((q, idx) => ({
      ...q,
      SOAL_ID: q.SOAL_ID || `Q-${idx + 1}`,
      TIPE: (q.TIPE as SoalType) || 'PG'
    }));
  }, [questions]);

  // Guard: deteksi apakah siswa sudah pernah menyelesaikan ujian CBT ini (local db, cache, antrean offline, atau log selesai)
  const existingCbtCompletion = useMemo(() => {
    if (!isOpen || mode !== 'cbt' || isPreview) return null;

    const expandVariants = (val: any): string[] => {
      const s = String(val || '').trim().toLowerCase();
      if (!s || s === '-') return [];
      const out = [s];
      if (s.startsWith('jdw-')) out.push(s.replace(/^jdw-/, 'ses-'));
      if (s.startsWith('ses-')) out.push(s.replace(/^ses-/, 'jdw-'));
      return out;
    };

    const targetIds = new Set<string>([
      ...expandVariants(examId),
      ...expandVariants(examMeta?.UjianID),
      ...expandVariants(examMeta?.ujianId),
      ...expandVariants(examMeta?.idJadwal),
      ...expandVariants(examMeta?.IdJadwal),
      ...expandVariants(examMeta?.bankSoalId),
      ...expandVariants(examMeta?.BankSoalID)
    ]);
    const targetTitles = new Set<string>(
      [examTitle, examMeta?.namaUjian, examMeta?.NamaUjian, examMeta?.judul]
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean)
    );

    const cleanDigits = (v: any) => String(v || '').replace(/^'+/, '').replace(/\D/g, '').trim();
    const sNisn = cleanDigits(studentNisn);
    const sIdClean = String(studentId || '').replace(/^SIS_/, '').trim().toLowerCase();
    const sIdDigits = cleanDigits(sIdClean);
    const sName = String(studentName || '').trim().toLowerCase();

    const matchesStudent = (row: any): boolean => {
      if (!row) return false;
      const rNisn = cleanDigits(row.NISN || row.nisn);
      if (sNisn.length >= 6 && rNisn.length >= 6) {
        return sNisn === rNisn;
      }
      const rSiswaId = String(row.SiswaID || row.siswaId || row.studentId || '').replace(/^SIS_/, '').trim().toLowerCase();
      const rSiswaDigits = cleanDigits(rSiswaId);
      if (rSiswaId && sIdClean && (rSiswaId === sIdClean || (rSiswaDigits && sIdDigits && rSiswaDigits === sIdDigits))) {
        return true;
      }
      const rName = String(row.NamaSiswa || row.namaSiswa || row.name || row.nama || '').trim().toLowerCase();
      return Boolean(sName && rName && sName === rName);
    };

    const matchesExam = (row: any): boolean => {
      if (!row) return false;
      const rowIds = [
        ...expandVariants(row.UjianID),
        ...expandVariants(row.ujianId),
        ...expandVariants(row.idUjian),
        ...expandVariants(row.examId),
        ...expandVariants(row.IdJadwal),
        ...expandVariants(row.idJadwal),
        ...expandVariants(row.BankSoalID),
        ...expandVariants(row.bankSoalId)
      ];
      if (rowIds.some((id) => targetIds.has(id))) return true;
      const rowTitle = String(row.NamaUjian || row.namaUjian || row.examName || row.judul || '').trim().toLowerCase();
      if (rowIds.length === 0 && rowTitle && targetTitles.has(rowTitle)) return true;
      return false;
    };

    const queuedCbt = getOfflineSubmissionQueue()
      .filter((q) => q.mode === 'cbt' && q.payload)
      .map((q) => q.payload);

    const hasilSources = [
      ...((db.get('hasil_ujian') as any[]) || []),
      ...((db.get('cbt_exam_results') as any[]) || []),
      ...((db.get('cbt_results') as any[]) || []),
      ...getRecentLocalCbtResults(),
      ...queuedCbt
    ];

    const matchedHasil = hasilSources.find((h) => {
      if (!matchesStudent(h) || !matchesExam(h)) return false;
      const uId = String(h.UjianID || h.idUjian || h.examId || '').toUpperCase();
      const hId = String(h.HasilUjianID || h.id || '').toUpperCase();
      return !h.isTugas && !h.isPenugasan && h.type !== 'PENUGASAN' && !uId.startsWith('TGS') && !hId.includes('TGS');
    });

    if (matchedHasil) {
      return {
        nilai: Number(matchedHasil.Nilai ?? matchedHasil.nilaiAkhir ?? matchedHasil.nilai ?? 0),
        waktuSelesai: matchedHasil.WaktuSelesai || matchedHasil.waktuSelesai || matchedHasil.CreatedAt || '',
        status: matchedHasil.StatusTuntas || matchedHasil.Status || matchedHasil.status || 'Selesai'
      };
    }

    const logSources = [
      ...((db.get('exam_logs') as any[]) || []),
      ...((db.get('cbt_proktor_logs') as any[]) || [])
    ];
    const matchedLog = logSources.find((l) => {
      const st = String(l?.Status || l?.status || '').trim().toUpperCase();
      return st === 'SELESAI' && matchesStudent(l) && matchesExam(l);
    });
    if (matchedLog) {
      return {
        nilai: undefined,
        waktuSelesai: matchedLog.Waktu || matchedLog.waktu || '',
        status: 'Selesai'
      };
    }

    const liveList = (db.get('cbt_live_monitoring') as any[]) || [];
    const matchedLive = liveList.find((p) => {
      return (
        p &&
        p.status === 'Selesai' &&
        !p.isUnlockedByProctor &&
        matchesStudent(p) &&
        matchesExam({ examId: p.examId })
      );
    });
    if (matchedLive) {
      return {
        nilai: undefined,
        waktuSelesai: matchedLive.lastHeartbeat || '',
        status: 'Selesai'
      };
    }

    return null;
  }, [isOpen, mode, isPreview, examId, examMeta, examTitle, studentNisn, studentId, studentName]);

  // Monitor network connectivity
  useEffect(() => {
    registerOfflineReconnectSync();
    const onOnline = () => setIsOnline(true);
    const onOffline = () => {
      setIsOnline(false);
      setSyncState('OFFLINE');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Initialize solver & load local draft when opened
  useEffect(() => {
    if (!isOpen) return;

    hasForceSubmittedRef.current = false;
    submitLockRef.current = false;
    setIsFinished(false);
    setSummary(null);
    setQueuedOfflineResult(false);
    setEssayStatus(undefined);
    setIsDrawerOpen(false);
    setTokenInput('');
    setTokenError(null);
    setViolationCount(0);
    setWarningMessage(null);

    const shouldGateCbt = mode === 'cbt' && !isPreview;
    setHasEnteredExam(!shouldGateCbt);

    if (shouldGateCbt) {
      setServerSyncDone(false);
      syncServerTimeOffset().finally(() => setServerSyncDone(true));
    } else {
      setServerSyncDone(true);
    }

    const existingDraft = !isPreview ? loadLocalDraft(mode, examId, studentKey) : null;
    if (existingDraft) {
      setAnswers(existingDraft.answers || {});
      setCurrentIdx(
        Math.min(
          Math.max(0, Number(existingDraft.currentIndex) || 0),
          Math.max(0, normalizedQuestions.length - 1)
        )
      );
      setFlaggedIds(Array.isArray(existingDraft.flaggedIds) ? existingDraft.flaggedIds : []);
      setStartedAt(existingDraft.startedAt || new Date().toISOString());
      setTimeLeft(
        existingDraft.remainingSeconds && existingDraft.remainingSeconds > 10
          ? existingDraft.remainingSeconds
          : effectiveDurationSec
      );
      setSyncState(navigator.onLine ? 'TERSIMPAN' : 'OFFLINE');
    } else {
      setAnswers({});
      setCurrentIdx(0);
      setFlaggedIds([]);
      setStartedAt(new Date().toISOString());
      setTimeLeft(effectiveDurationSec);
      setSyncState('IDLE');
    }
  }, [isOpen, mode, examId, studentKey, effectiveDurationSec, isPreview, normalizedQuestions.length]);

  const handleRetrySaveDraft = useCallback(async () => {
    if (isPreview || isFinished) return;
    if (!navigator.onLine) {
      setSyncState('OFFLINE');
      return;
    }
    setSyncState('MENYIMPAN');
    const res = await syncDraftToServer({
      mode,
      targetId: examId,
      studentId,
      nisn: studentNisn,
      namaSiswa: studentName,
      kelas: studentKelas,
      answers,
      currentIndex: currentIdx
    });
    setSyncState(res.status);
  }, [isPreview, isFinished, mode, examId, studentId, studentNisn, studentName, studentKelas, answers, currentIdx]);

  // Persist local draft immediately & schedule server autosave
  const triggerAutosave = useCallback(
    (nextAnswers: Record<string, any>, nextIdx: number, nextFlags: string[], secRemaining?: number) => {
      if (isPreview || isFinished) return;

      saveLocalDraft({
        mode,
        targetId: examId,
        studentKey,
        answers: nextAnswers,
        currentIndex: nextIdx,
        flaggedIds: nextFlags,
        startedAt,
        updatedAt: new Date().toISOString(),
        remainingSeconds: secRemaining
      });

      if (!navigator.onLine) {
        setSyncState('OFFLINE');
        return;
      }

      setSyncState('MENYIMPAN');
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = setTimeout(async () => {
        if (submitLockRef.current || isFinished) return;
        const res = await syncDraftToServer({
          mode,
          targetId: examId,
          studentId,
          nisn: studentNisn,
          namaSiswa: studentName,
          kelas: studentKelas,
          answers: nextAnswers,
          currentIndex: nextIdx,
          remainingSeconds: secRemaining
        });
        setSyncState(res.status);
      }, 15000);
    },
    [mode, examId, studentKey, startedAt, isPreview, isFinished, studentId, studentNisn, studentName, studentKelas]
  );

  // Submit handler
  const executeFinalSubmit = useCallback(
    async (autoReason?: string) => {
      if (submitLockRef.current || isSubmitting || isFinished) return;
      if (autosaveTimerRef.current) {
        clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      submitLockRef.current = true;
      setIsSubmitting(true);

      try {
        if (mode === 'penugasan') {
          if (isPreview) {
            const { summary: evalSum, essayStatus: esStatus } = await gradeAllEssaysAndSummarize({
              questions: normalizedQuestions,
              answers,
              mapel,
              kelas: studentKelas
            });
            setSummary(evalSum);
            setEssayStatus(esStatus);
            setIsFinished(true);
            onCompleted?.({ summary: evalSum, essayStatus: esStatus, queuedOffline: false });
          } else {
            const res = await submitPenugasanComplete({
              tugasId: examId,
              kodeSubTugas: examMeta?.kodeSubTugas || examId,
              judulTugas: examTitle,
              mapel,
              kelas: studentKelas,
              studentId,
              nisn: studentNisn,
              namaSiswa: studentName,
              questions: normalizedQuestions,
              answers,
              startedAt
            });
            setSummary(res.summary);
            setEssayStatus(res.essayStatus);
            setQueuedOfflineResult(Boolean(res.queuedOffline));
            setIsFinished(true);
            onCompleted?.({
              summary: res.summary,
              essayStatus: res.essayStatus,
              queuedOffline: res.queuedOffline
            });
          }
        } else {
          // CBT Exam Submission
          const {
            summary: evalSum,
            essayScoreTotal,
            essayStatus: esStatus,
            combinedEssayFeedback
          } = await gradeAllEssaysAndSummarize({
            questions: normalizedQuestions,
            answers,
            mapel,
            kelas: studentKelas
          });

          if (!isPreview) {
            const jawabanDetail = evalSum.details.map((d) => ({
              nomorSoal: d.no,
              jawabanSiswa: d.studentAns,
              kunci: d.key,
              isCorrect: d.status === 'BENAR' || d.status === 'DINILAI',
              bobot: d.weight
            }));

            const cbtPayload = {
              idUjian: examId,
              UjianID: examId,
              idJadwal: examMeta?.idJadwal || examId,
              bankSoalId: examMeta?.bankSoalId || examId,
              mapel,
              namaUjian: examTitle,
              jenjang: jenjang || examMeta?.jenjang || 'SMA',
              kelas: studentKelas,
              nisn: studentNisn,
              namaSiswa: studentName,
              studentId,
              siswaId: studentId,
              nilaiMentah: evalSum.totalPoints,
              nilaiAkhir: evalSum.finalScore,
              nilai: evalSum.finalScore,
              benar: evalSum.stats.correct,
              salah: evalSum.stats.wrong,
              totalSoal: evalSum.stats.total,
              pelanggaran: violationCount,
              status: evalSum.finalScore >= 65 ? 'LULUS' : 'REMEDIAL',
              durasi: `${Math.max(1, Math.round((effectiveDurationSec - timeLeft) / 60))} Menit`,
              semester,
              jenisAsesmen: examMeta?.jenis || 'CBT_ONLINE',
              token: tokenInput || examMeta?.token || '-',
              waktuMulai: startedAt,
              waktuSelesai: new Date().toISOString(),
              skorEsai: essayScoreTotal ?? undefined,
              statusPenilaianEsai: esStatus,
              alasanNilaiAi: combinedEssayFeedback,
              jawabanDetail
            };

            if (!navigator.onLine) {
              persistCbtResultLocally(cbtPayload);
              enqueueOfflineSubmission({
                queueId: `cbt-${examId}-${studentNisn || studentId}`,
                mode: 'cbt',
                queuedAt: new Date().toISOString(),
                payload: cbtPayload
              });
              setQueuedOfflineResult(true);
            } else {
              const apiRes = await submitCbtExamResult(cbtPayload);
              if (!apiRes.success) {
                enqueueOfflineSubmission({
                  queueId: `cbt-${examId}-${studentNisn || studentId}`,
                  mode: 'cbt',
                  queuedAt: new Date().toISOString(),
                  payload: cbtPayload
                });
                setQueuedOfflineResult(true);
              }
            }
            recordCbtHeartbeat({
              studentId,
              examId,
              name: studentName,
              nisn: studentNisn,
              class: studentKelas,
              totalSoal: normalizedQuestions.length,
              terjawab: normalizedQuestions.length,
              sisaDetik: 0,
              status: 'Selesai'
            });
            clearLocalDraft('cbt', examId, studentKey);
          }

          setSummary(evalSum);
          setEssayStatus(esStatus);
          setIsFinished(true);
          onCompleted?.({
            summary: evalSum,
            essayStatus: esStatus,
            queuedOffline: !navigator.onLine
          });
        }

        if (autoReason) {
          Swal.fire({
            icon: 'info',
            title: 'Waktu Selesai',
            text: autoReason,
            timer: 3000,
            showConfirmButton: false
          });
        }
      } catch (err: any) {
        Swal.fire({
          icon: 'error',
          title: 'Gagal Mengumpulkan',
          text: err?.message || 'Terjadi kendala saat menyimpan jawaban.'
        });
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    },
    [
      isSubmitting,
      isFinished,
      mode,
      isPreview,
      normalizedQuestions,
      answers,
      mapel,
      studentKelas,
      examId,
      examMeta,
      examTitle,
      studentId,
      studentNisn,
      studentName,
      startedAt,
      jenjang,
      violationCount,
      effectiveDurationSec,
      timeLeft,
      semester,
      tokenInput,
      studentKey,
      onCompleted
    ]
  );

  // CBT Countdown & Periodic Heartbeat (only when CBT active)
  useEffect(() => {
    if (!isOpen || !hasEnteredExam || isFinished || mode !== 'cbt') return;

    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          if (!hasForceSubmittedRef.current && !isPreview) {
            hasForceSubmittedRef.current = true;
            executeFinalSubmit('Waktu ujian CBT telah berakhir. Jawaban Anda otomatis dikumpulkan.');
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isOpen, hasEnteredExam, isFinished, mode, isPreview, executeFinalSubmit]);

  // CBT Heartbeat
  useEffect(() => {
    if (!isOpen || !hasEnteredExam || isFinished || mode !== 'cbt' || isPreview) return;
    const heartbeat = setInterval(() => {
      const answeredCount = Object.values(answers).filter((v) => {
        if (Array.isArray(v)) return v.length > 0;
        if (v && typeof v === 'object') return Object.keys(v).length > 0;
        return String(v || '').trim().length > 0;
      }).length;
      recordCbtHeartbeat({
        studentId,
        examId,
        name: studentName,
        nisn: studentNisn,
        class: studentKelas,
        totalSoal: normalizedQuestions.length,
        terjawab: answeredCount,
        sisaDetik: timeLeft,
        status: violationCount > 0 ? 'Peringatan' : 'Mengerjakan'
      });
    }, 10000);
    return () => clearInterval(heartbeat);
  }, [
    isOpen,
    hasEnteredExam,
    isFinished,
    mode,
    isPreview,
    answers,
    examId,
    examTitle,
    studentId,
    studentName,
    studentNisn,
    studentKelas,
    normalizedQuestions.length,
    timeLeft,
    violationCount
  ]);

  // Optional CBT Anti-Cheat (disabled on regular Penugasan!)
  // Debounced slightly on mobile so accidental Android notification/keyboard flickers don't false-trigger
  useEffect(() => {
    if (!isOpen || !hasEnteredExam || isFinished || mode !== 'cbt' || !enableAntiCheat || isPreview) {
      return;
    }
    let hiddenTimer: any = null;
    const handleVisibility = () => {
      if (document.hidden) {
        if (hiddenTimer) clearTimeout(hiddenTimer);
        hiddenTimer = setTimeout(() => {
          if (!document.hidden) return;
          setViolationCount((v) => {
            const nextV = v + 1;
            recordCbtViolation({
              studentId,
              examId,
              name: studentName,
              nisn: studentNisn,
              class: studentKelas,
              tipe: 'PINDAH_TAB',
              keterangan: 'Meninggalkan tab ujian CBT'
            });
            setWarningMessage(
              `Peringatan Pelanggaran #${nextV}: Mohon tetap berada di halaman ujian CBT selama sesi berlangsung.`
            );
            return nextV;
          });
        }, 900);
      } else if (hiddenTimer) {
        clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      if (hiddenTimer) clearTimeout(hiddenTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isOpen, hasEnteredExam, isFinished, mode, enableAntiCheat, isPreview, examId, examTitle, studentId, studentName, studentNisn, studentKelas]);

  if (!isOpen) return null;

  const currentQuestion = normalizedQuestions[currentIdx];

  const isQuestionAnswered = (q: PenugasanSoalItem): boolean => {
    const val = answers[q.SOAL_ID];
    if (val === undefined || val === null) return false;
    if (typeof val === 'string') return val.trim().length > 0;
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'object') {
      if (q.TIPE === 'JODOH') {
        const pairs = getOptionsArray(q) as MatchingPair[];
        return pairs.length > 0 && pairs.every((p) => Boolean(String(val[p.q] || '').trim()));
      }
      return Object.values(val).some((x) => String(x || '').trim().length > 0);
    }
    return false;
  };

  const answeredCount = normalizedQuestions.filter(isQuestionAnswered).length;

  const handleAnswerChange = (qId: string, nextVal: any) => {
    const nextAnswers = { ...answers, [qId]: nextVal };
    setAnswers(nextAnswers);
    triggerAutosave(nextAnswers, currentIdx, flaggedIds, timeLeft);
  };

  const handleNavigate = (targetIndex: number) => {
    const clamped = Math.min(Math.max(0, targetIndex), normalizedQuestions.length - 1);
    setCurrentIdx(clamped);
    setIsDrawerOpen(false);
    triggerAutosave(answers, clamped, flaggedIds, timeLeft);
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const toggleFlag = (qId: string) => {
    const nextFlags = flaggedIds.includes(qId)
      ? flaggedIds.filter((f) => f !== qId)
      : [...flaggedIds, qId];
    setFlaggedIds(nextFlags);
    triggerAutosave(answers, currentIdx, nextFlags, timeLeft);
  };

  const handleConfirmSubmitClick = async () => {
    const unanswered = normalizedQuestions.length - answeredCount;
    const confirmRes = await Swal.fire({
      title: mode === 'cbt' ? 'Akhiri & Kumpulkan Ujian?' : 'Kumpulkan Penugasan?',
      html:
        unanswered > 0
          ? `Masih ada <b>${unanswered} soal</b> yang belum terjawab (${answeredCount}/${normalizedQuestions.length} terisi). Tetap kumpulkan sekarang?`
          : `Semua <b>${normalizedQuestions.length} soal</b> sudah terjawab. Kirim jawaban untuk dinilai sekarang?`,
      icon: unanswered > 0 ? 'warning' : 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Kumpulkan',
      cancelButtonText: 'Periksa Lagi',
      confirmButtonColor: '#2563EB'
    });
    if (confirmRes.isConfirmed) {
      executeFinalSubmit();
    }
  };

  const handleVerifyCbtGate = () => {
    if (existingCbtCompletion) {
      setTokenError(
        `Anda sudah menyelesaikan ujian ini sebelumnya${
          existingCbtCompletion.nilai !== undefined ? ` (Nilai: ${existingCbtCompletion.nilai})` : ''
        }. Ujian hanya dapat dikerjakan satu kali.`
      );
      return;
    }

    const scheduleInfo = validateExamSchedule(
      { ...(examMeta || {}), allowBypass: false },
      false
    );
    if (!scheduleInfo.isOpen) {
      setTokenError(scheduleInfo.detailedMessage);
      return;
    }

    if (requireToken || Boolean(examMeta?.token)) {
      const entered = tokenInput.trim().toUpperCase();
      const expected = String(examMeta?.token || '').trim().toUpperCase();
      const tokenRows = (db.get<any>('cbt_token_history') || []).concat(db.get<any>('TOKEN') || []);
      const activeSheetTokens = tokenRows
        .filter((t: any) => !t.status || String(t.status).toLowerCase() === 'aktif')
        .map((t: any) => String(t.token || t.Token || '').trim().toUpperCase())
        .filter(Boolean);

      if (!entered) {
        setTokenError('Masukkan Token Ujian resmi dari pengawas/proktor.');
        return;
      }
      const isMatch =
        (expected && entered === expected) ||
        (!expected && activeSheetTokens.includes(entered)) ||
        (expected && activeSheetTokens.includes(entered));

      if (!isMatch) {
        setTokenError('Token ujian tidak valid atau sudah kedaluwarsa. Periksa kembali token dari pengawas.');
        return;
      }
    }

    setTokenError(null);
    setHasEnteredExam(true);
  };

  // =========================================================================
  // GATE SCREEN: CBT SCHEDULE & TOKEN VALIDATION (CLEAN LIGHT BLUE THEME)
  // =========================================================================
  if (mode === 'cbt' && !hasEnteredExam && !isPreview) {
    const scheduleInfo = validateExamSchedule({ ...(examMeta || {}), allowBypass: false }, false);
    const isAlreadyCompleted = Boolean(existingCbtCompletion);
    return (
      <div className="fixed inset-0 z-[120] bg-slate-50 flex flex-col overflow-y-auto overflow-x-hidden">
        <header className="bg-white border-b border-slate-200 px-3.5 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2.5 shrink-0">
          <div className="min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600 block">
              Ujian CBT Online
            </span>
            <h1 className="text-base sm:text-[20px] font-bold text-slate-900 leading-tight truncate">{examTitle}</h1>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3.5 sm:px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            Kembali
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-7 space-y-5">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-blue-700">{mapel} • Kelas {studentKelas}</p>
              <h2 className="text-[22px] font-bold text-slate-900">
                {isAlreadyCompleted ? 'Ujian Sudah Diselesaikan' : 'Konfirmasi Mulai Ujian'}
              </h2>
              <p className="text-[15px] text-slate-600">
                Peserta: <span className="font-semibold text-slate-900">{studentName}</span>
                {studentNisn ? ` (${studentNisn})` : ''}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase">Jumlah Soal</p>
                <p className="text-lg font-bold text-slate-900">{normalizedQuestions.length} Butir</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase">Durasi Waktu</p>
                <p className="text-lg font-bold text-slate-900">{Math.round(effectiveDurationSec / 60)} Menit</p>
              </div>
              <div className="col-span-2 pt-2 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-500 uppercase">Status Jadwal (Waktu Server WIB)</p>
                <p className={`text-[15px] font-bold mt-0.5 ${
                  isAlreadyCompleted ? 'text-slate-700' : scheduleInfo.isOpen ? 'text-emerald-700' : 'text-amber-700'
                }`}>
                  {isAlreadyCompleted
                    ? '🔒 Sudah Dikerjakan (Terkunci)'
                    : serverSyncDone
                      ? scheduleInfo.statusLabel
                      : 'Menyinkronkan waktu server...'}
                </p>
                <p className="text-sm text-slate-600 mt-0.5">
                  {isAlreadyCompleted
                    ? `Anda telah mengumpulkan ujian ini${existingCbtCompletion?.nilai !== undefined ? ` dengan skor akhir ${existingCbtCompletion.nilai}` : ''}. Hubungi pengawas/proktor jika diperlukan buka kunci.`
                    : scheduleInfo.detailedMessage}
                </p>
              </div>
            </div>

            {isAlreadyCompleted ? (
              <div className="p-4 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 text-sm font-semibold flex items-start gap-2.5">
                <Lock className="w-5 h-5 shrink-0 mt-0.5 text-slate-600" />
                <span>
                  Ujian ini sudah Anda selesaikan{existingCbtCompletion?.nilai !== undefined ? ` (Nilai: ${existingCbtCompletion.nilai})` : ''} dan otomatis terkunci agar tidak dapat dikerjakan ulang.
                </span>
              </div>
            ) : (
              (requireToken || Boolean(examMeta?.token)) && (
                <div className="space-y-2">
                  <label className="block text-[15px] font-semibold text-slate-800">
                    Masukkan Token Ujian
                  </label>
                  <input
                    type="text"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                    placeholder="Contoh: X7K9P2"
                    className="w-full min-h-[52px] px-4 rounded-xl border border-slate-300 bg-white text-slate-900 text-lg font-bold tracking-widest uppercase focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              )
            )}

            {tokenError && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[15px] font-medium flex items-start gap-2.5">
                <Lock className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{tokenError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleVerifyCbtGate}
              disabled={!serverSyncDone || !scheduleInfo.isOpen || isAlreadyCompleted}
              className="w-full min-h-[52px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed text-white text-[17px] font-bold transition-colors flex items-center justify-center gap-2"
            >
              {isAlreadyCompleted ? (
                <>
                  <Lock className="w-5 h-5" />
                  <span>Sudah Dikerjakan (Terkunci)</span>
                </>
              ) : (
                <span>Mulai Mengerjakan Ujian</span>
              )}
            </button>
          </div>
        </main>
      </div>
    );
  }

  // =========================================================================
  // FINISH SUMMARY SCREEN
  // =========================================================================
  if (isFinished && summary) {
    return (
      <div className="fixed inset-0 z-[120] bg-slate-50 flex flex-col overflow-y-auto overflow-x-hidden">
        <header className="bg-white border-b border-slate-200 px-4 py-3.5 sticky top-0 z-10">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                {mode === 'cbt' ? 'Hasil Ujian CBT' : 'Hasil Penugasan'}
              </p>
              <h1 className="text-[20px] sm:text-[22px] font-bold text-slate-900 leading-tight">{examTitle}</h1>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-4 rounded-xl bg-blue-600 text-white font-semibold hover:bg-blue-700"
            >
              Selesai
            </button>
          </div>
        </header>

        <main className="max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-5 pb-12">
          {queuedOfflineResult && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-[15px] flex items-start gap-3">
              <WifiOff className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
              <div>
                <p className="font-bold">Tersimpan di Antrean Offline</p>
                <p>Jawaban Anda sudah disimpan aman di perangkat dan akan terkirim ke server secara otomatis saat koneksi internet tersambung kembali.</p>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-[15px] font-medium text-slate-600">{mapel} • {studentName}</p>
                <div className="flex items-baseline gap-2 mt-1">
                  <span className="text-4xl font-extrabold text-blue-700">{summary.finalScore}</span>
                  <span className="text-lg font-semibold text-slate-500">/ 100</span>
                </div>
                <p className="text-[15px] font-semibold text-slate-700 mt-1">
                  Predikat: <span className="text-blue-700">{summary.predicate}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => exportExamResultToExcel(summary, examTitle, studentName, studentNisn || studentId)}
                  className="min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold flex items-center gap-2 hover:bg-slate-50"
                >
                  <Download className="w-4 h-4" />
                  Unduh Rekap Excel
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-200">
              <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                <p className="text-xs font-semibold text-slate-500">Skor Objektif</p>
                <p className="text-lg font-bold text-slate-900">{summary.objectivePoints}</p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                <p className="text-xs font-semibold text-slate-500">Skor Esai</p>
                <p className="text-lg font-bold text-slate-900">
                  {essayStatus === 'MENUNGGU_PENILAIAN' ? 'Menunggu Guru' : summary.essayPoints}
                </p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                <p className="text-xs font-semibold text-slate-500">Total Poin</p>
                <p className="text-lg font-bold text-slate-900">{summary.totalPoints} / {summary.maxPoints}</p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                <p className="text-xs font-semibold text-slate-500">Benar / Total</p>
                <p className="text-lg font-bold text-slate-900">{summary.stats.correct} / {summary.stats.total}</p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-[18px] font-bold text-slate-900">Rincian Evaluasi Jawaban</h2>
            {summary.details.map((d) => (
              <div key={d.id} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-blue-700">
                    Soal #{d.no} ({d.type})
                  </span>
                  <span className="text-sm font-bold text-slate-800">
                    Poin: {d.point} / {d.weight} • {d.status}
                  </span>
                </div>
                <p className="text-[16px] font-medium text-slate-900 leading-relaxed">{d.question}</p>
                <div className="text-[15px] text-slate-700 bg-slate-50 rounded-xl p-3 space-y-1">
                  <p><span className="font-semibold">Jawaban Anda:</span> {d.studentAns}</p>
                  <p><span className="font-semibold">Kunci / Acuan:</span> {d.key}</p>
                  {d.feedbackAi && (
                    <p className="text-blue-800 pt-1">
                      <span className="font-semibold">Catatan Penilai AI:</span> {d.feedbackAi}
                    </p>
                  )}
                  {d.pembahasan && (
                    <p className="text-slate-600 pt-1">
                      <span className="font-semibold">Pembahasan:</span> {d.pembahasan}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </main>
      </div>
    );
  }

  // =========================================================================
  // MAIN MOBILE-FIRST SOLVER INTERFACE (1 COLUMN, LIGHT BLUE/WHITE, TEXT-ONLY)
  // =========================================================================
  if (!currentQuestion) {
    return (
      <div className="fixed inset-0 z-[120] bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-md w-full text-center space-y-4">
          <AlertTriangle className="w-10 h-10 text-amber-600 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900">Butir Soal Belum Tersedia</h2>
          <p className="text-[15px] text-slate-600">Paket soal untuk sesi ini masih kosong atau belum diterbitkan.</p>
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[48px] rounded-xl bg-blue-600 text-white font-bold"
          >
            Kembali
          </button>
        </div>
      </div>
    );
  }

  const qId = currentQuestion.SOAL_ID;
  const qType: SoalType = currentQuestion.TIPE || 'PG';
  const currentVal = answers[qId];
  const isFlagged = flaggedIds.includes(qId);
  const optionsArr = getOptionsArray(currentQuestion);

  return (
    <div className="fixed inset-0 z-[120] bg-slate-50 text-slate-900 flex flex-col overflow-x-hidden">
      {/* Top Sticky Header - Compact on Mobile so Questions Stay Primary */}
      <header className="bg-white border-b border-slate-200 px-3 sm:px-4 py-2 sm:py-3 shrink-0 shadow-xs">
        <div className="max-w-3xl mx-auto flex flex-col gap-1.5 sm:gap-2">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-[17px] font-bold text-blue-700 truncate">
                {mapel} • Kelas {studentKelas || kelas}
              </p>
              <h1 className="text-sm sm:text-[22px] font-bold text-slate-900 leading-snug line-clamp-1 sm:line-clamp-none break-words">
                {examTitle}
              </h1>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="min-h-[40px] min-w-[40px] sm:min-h-[44px] sm:min-w-[44px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs sm:text-[15px] pt-1 border-t border-slate-100">
            <div className="flex items-center gap-2 sm:gap-3 font-semibold text-slate-700 tabular-nums min-w-0">
              <span className="shrink-0">Terisi: {answeredCount}/{normalizedQuestions.length}</span>
              <span className="text-slate-300 shrink-0">|</span>
              <span className={`inline-flex items-center gap-1 truncate ${
                syncState === 'OFFLINE' || !isOnline
                  ? 'text-amber-700'
                  : syncState === 'GAGAL_MENYIMPAN'
                    ? 'text-rose-700'
                    : syncState === 'MENYIMPAN'
                      ? 'text-blue-600'
                      : 'text-emerald-700'
              }`}>
                {(!isOnline || syncState === 'OFFLINE') ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Offline (Lokal)</span>
                  </>
                ) : syncState === 'GAGAL_MENYIMPAN' ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Gagal Simpan</span>
                  </>
                ) : syncState === 'MENYIMPAN' ? (
                  <>
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <Wifi className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Tersimpan</span>
                  </>
                )}
              </span>
            </div>

            {mode === 'cbt' && (
              <div className={`inline-flex items-center gap-1 px-2.5 py-0.5 sm:py-1 rounded-lg font-bold tabular-nums shrink-0 ${
                timeLeft <= 300 ? 'bg-rose-50 text-rose-700 border border-rose-200 animate-pulse' : 'bg-blue-50 text-blue-700 border border-blue-200'
              }`}>
                <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>{formatSeconds(timeLeft)}</span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Retry Banner on Sync Failure */}
      {syncState === 'GAGAL_MENYIMPAN' && isOnline && (
        <div className="bg-rose-50 border-b border-rose-200 px-3 sm:px-4 py-2 text-rose-900 text-xs sm:text-[14px] font-medium flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-700" />
            <span className="truncate">Tersimpan lokal (gagal sinkron server).</span>
          </div>
          <button
            type="button"
            onClick={handleRetrySaveDraft}
            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Anti-Cheat Banner (CBT only) */}
      {warningMessage && (
        <div className="bg-amber-50 border-b border-amber-200 px-3 sm:px-4 py-2 text-amber-900 text-xs sm:text-[14px] font-medium flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700" />
            <span>{warningMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setWarningMessage(null)}
            className="text-xs font-bold text-amber-800 underline shrink-0 cursor-pointer px-2 py-1"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Main Single-Column Question Scroll Area */}
      <main ref={mainScrollRef} className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-4 py-3.5 sm:py-5 pb-28 overscroll-contain">
        <div className="max-w-3xl mx-auto space-y-4">
          {/* Question Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-7 space-y-4 sm:space-y-5">
            {/* Number & Type Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base sm:text-[20px] font-extrabold text-blue-700">
                  Soal {currentIdx + 1} / {normalizedQuestions.length}
                </span>
                <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-blue-50 text-blue-800 text-xs sm:text-[14px] font-bold border border-blue-100">
                  {qType === 'PG'
                    ? 'Pilihan Ganda'
                    : qType === 'PG_KOMPLEKS'
                      ? 'PG Kompleks (Multi-Pilih)'
                      : qType === 'BS'
                        ? 'Benar / Salah'
                        : qType === 'JODOH'
                          ? 'Menjodohkan'
                          : 'Uraian / Esai'}
                </span>
              </div>
              <span className="text-xs sm:text-[15px] font-semibold text-slate-600">
                Bobot: {currentQuestion.BOBOT || 5} Poin
              </span>
            </div>

            {/* Question Stem — Large Readable Font, Strictly Text Only */}
            <div className="text-[16px] sm:text-[19px] leading-relaxed text-slate-900 font-medium whitespace-pre-line break-words">
              {currentQuestion.PERTANYAAN}
            </div>

            {/* Answer Controls by Question Type */}
            {qType === 'PG' && (
              <div className="space-y-3 pt-1">
                {optionsArr.map((optText: string, oIdx: number) => {
                  const cleanOpt = String(optText || '').trim();
                  const letter = ['A', 'B', 'C', 'D', 'E'][oIdx] || String(oIdx + 1);
                  const isSelected = String(currentVal || '') === cleanOpt;
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      onClick={() => handleAnswerChange(qId, cleanOpt)}
                      className={`w-full min-h-[54px] px-4 py-3.5 rounded-xl border-2 text-left flex items-start gap-3.5 transition-all ${
                        isSelected
                          ? 'bg-blue-50 border-blue-600 text-slate-900 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-800 hover:border-blue-300 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center text-[16px] font-bold shrink-0 mt-0.5 ${
                          isSelected
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {letter}
                      </span>
                      <span className="text-[17px] sm:text-[18px] leading-snug break-words flex-1 pt-0.5">
                        {cleanOpt}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {qType === 'PG_KOMPLEKS' && (
              <div className="space-y-3 pt-1">
                <p className="text-[14px] sm:text-[15px] font-semibold text-blue-700 bg-blue-50 border border-blue-100 rounded-xl px-3.5 py-2">
                  Pilih lebih dari satu jawaban yang benar:
                </p>
                {optionsArr.map((optText: string, oIdx: number) => {
                  const cleanOpt = String(optText || '').trim();
                  const selectedArr: string[] = Array.isArray(currentVal) ? currentVal : [];
                  const isChecked = selectedArr.includes(cleanOpt);
                  return (
                    <button
                      key={oIdx}
                      type="button"
                      onClick={() => {
                        const nextArr = isChecked
                          ? selectedArr.filter((item) => item !== cleanOpt)
                          : [...selectedArr, cleanOpt];
                        handleAnswerChange(qId, nextArr);
                      }}
                      className={`w-full min-h-[54px] px-4 py-3.5 rounded-xl border-2 text-left flex items-start gap-3.5 transition-all ${
                        isChecked
                          ? 'bg-blue-50 border-blue-600 text-slate-900'
                          : 'bg-white border-slate-200 text-slate-800 hover:border-blue-300'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 mt-0.5 border-2 ${
                          isChecked
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-white border-slate-300'
                        }`}
                      >
                        {isChecked && <Check className="w-4 h-4 stroke-[3]" />}
                      </span>
                      <span className="text-[17px] sm:text-[18px] leading-snug break-words flex-1">
                        {cleanOpt}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {qType === 'BS' && (() => {
              const rawKeyStr = String(currentQuestion.CorrectAnswer || '');
              const isMultiStatement =
                rawKeyStr.trim().startsWith('{') &&
                optionsArr.length > 0 &&
                !['benar', 'salah'].includes(String(optionsArr[0] || '').trim().toLowerCase());

              if (isMultiStatement) {
                const ansMap: Record<string, string> =
                  currentVal && typeof currentVal === 'object' ? currentVal : {};
                return (
                  <div className="space-y-4 pt-1">
                    {optionsArr.map((stmt: string, sIdx: number) => {
                      const picked = ansMap[String(sIdx)] || '';
                      return (
                        <div key={sIdx} className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                          <p className="text-[17px] sm:text-[18px] text-slate-900 leading-snug">
                            <span className="font-bold text-blue-700 mr-2">{sIdx + 1}.</span>
                            {stmt}
                          </p>
                          <div className="grid grid-cols-2 gap-3">
                            {['Benar', 'Salah'].map((choice) => {
                              const active = picked === choice;
                              return (
                                <button
                                  key={choice}
                                  type="button"
                                  onClick={() =>
                                    handleAnswerChange(qId, { ...ansMap, [String(sIdx)]: choice })
                                  }
                                  className={`min-h-[50px] rounded-xl border-2 text-[17px] font-bold transition-all ${
                                    active
                                      ? 'bg-blue-600 border-blue-600 text-white'
                                      : 'bg-white border-slate-300 text-slate-800 hover:border-blue-400'
                                  }`}
                                >
                                  {choice}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              }

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
                  {['Benar', 'Salah'].map((choice) => {
                    const active = String(currentVal || '') === choice;
                    return (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => handleAnswerChange(qId, choice)}
                        className={`min-h-[58px] px-5 py-3.5 rounded-xl border-2 text-[18px] font-bold flex items-center justify-center gap-2.5 transition-all ${
                          active
                            ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                            : 'bg-white border-slate-300 text-slate-900 hover:border-blue-400 hover:bg-slate-50'
                        }`}
                      >
                        {active && <CheckCircle2 className="w-5 h-5" />}
                        <span>{choice}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}

            {qType === 'JODOH' && (() => {
              const pairs = optionsArr as MatchingPair[];
              const rightChoices = deterministicShuffle(
                pairs.map((p) => String(p.a || '')).filter(Boolean),
                `${examId}-${qId}`
              );
              const ansMap: Record<string, string> =
                currentVal && typeof currentVal === 'object' ? currentVal : {};

              return (
                <div className="space-y-4 pt-1">
                  <p className="text-[14px] sm:text-[15px] font-semibold text-blue-700 bg-blue-50 border border-blue-100 rounded-xl px-3.5 py-2">
                    Pasangkan setiap pernyataan dengan jawaban yang paling sesuai:
                  </p>
                  {pairs.map((pair, pIdx) => {
                    const chosenRight = ansMap[pair.q] || '';
                    return (
                      <div
                        key={pIdx}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5"
                      >
                        <p className="text-[17px] sm:text-[18px] font-semibold text-slate-900 leading-snug break-words">
                          <span className="text-blue-700 mr-2">{pIdx + 1}.</span>
                          {pair.q}
                        </p>
                        <select
                          value={chosenRight}
                          onChange={(e) =>
                            handleAnswerChange(qId, { ...ansMap, [pair.q]: e.target.value })
                          }
                          className="w-full min-h-[50px] px-3.5 py-2.5 rounded-xl border-2 border-slate-300 bg-white text-slate-900 text-[16px] sm:text-[17px] font-medium focus:outline-none focus:border-blue-600"
                        >
                          <option value="">-- Pilih Pasangan Jawaban --</option>
                          {rightChoices.map((rc, rcIdx) => (
                            <option key={rcIdx} value={rc}>
                              {rc}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {qType === 'Esai' && (
              <div className="space-y-3 pt-1">
                <p className="text-[14px] sm:text-[15px] text-slate-600">
                  Tuliskan jawaban Anda dengan lengkap, runtut, dan jelas:
                </p>
                <textarea
                  value={typeof currentVal === 'string' ? currentVal : ''}
                  onChange={(e) => handleAnswerChange(qId, e.target.value)}
                  placeholder="Ketik jawaban uraian Anda di sini..."
                  className="w-full min-h-[190px] p-4 rounded-xl border-2 border-slate-300 bg-white text-slate-900 text-[17px] sm:text-[18px] leading-relaxed focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                />
                <div className="flex items-center justify-between text-[14px] text-slate-500">
                  <span>Panjang jawaban: {String(currentVal || '').length} karakter</span>
                  <span>Dinilai otomatis & dapat ditinjau guru</span>
                </div>
              </div>
            )}

            {/* Flag Ragu-ragu button */}
            <div className="pt-2 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => toggleFlag(qId)}
                className={`min-h-[48px] px-4 rounded-xl border font-semibold text-[15px] flex items-center gap-2 transition-colors ${
                  isFlagged
                    ? 'bg-amber-50 border-amber-400 text-amber-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Flag className="w-4 h-4" />
                <span>{isFlagged ? 'Ditandai Ragu-ragu' : 'Tandai Ragu-ragu'}</span>
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Collapsible Question Number Drawer */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-[130] bg-slate-900/40 flex flex-col justify-end" onClick={() => setIsDrawerOpen(false)}>
          <div
            className="bg-white rounded-t-2xl border-t border-slate-200 p-5 max-h-[75vh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Daftar Nomor Soal ({answeredCount}/{normalizedQuestions.length} Terisi)
              </h3>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="min-h-[44px] px-3 rounded-xl border border-slate-200 text-slate-700 font-semibold"
              >
                Tutup
              </button>
            </div>
            <div className="grid grid-cols-5 sm:grid-cols-10 gap-2.5">
              {normalizedQuestions.map((q, idx) => {
                const answered = isQuestionAnswered(q);
                const flagged = flaggedIds.includes(q.SOAL_ID);
                const isCurrent = idx === currentIdx;
                return (
                  <button
                    key={q.SOAL_ID}
                    type="button"
                    onClick={() => handleNavigate(idx)}
                    className={`min-h-[48px] rounded-xl font-bold text-[16px] border-2 transition-all ${
                      isCurrent
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : flagged
                          ? 'border-amber-400 bg-amber-50 text-amber-900'
                          : answered
                            ? 'border-blue-500 bg-blue-50 text-blue-800'
                            : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-4 text-sm text-slate-600 pt-2 border-t border-slate-100">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-blue-50 border border-blue-500 inline-block" /> Terjawab
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-amber-50 border border-amber-400 inline-block" /> Ragu-ragu
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded bg-white border border-slate-300 inline-block" /> Belum Dijawab
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Thumb-Friendly Sticky Bottom Navigation Bar */}
      <footer className="bg-white/95 backdrop-blur-md border-t border-slate-200 px-2.5 sm:px-4 pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] fixed bottom-0 left-0 right-0 z-20">
        <div className="max-w-3xl mx-auto grid grid-cols-3 gap-1.5 sm:gap-2.5">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => handleNavigate(currentIdx - 1)}
            className="min-h-[48px] px-2 sm:px-3 rounded-xl border border-slate-300 bg-white text-slate-800 disabled:opacity-40 font-bold text-xs min-[380px]:text-sm sm:text-[15px] flex items-center justify-center gap-1 cursor-pointer active:scale-[0.98] transition"
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span className="hidden min-[420px]:inline">SEBELUMNYA</span>
            <span className="min-[420px]:hidden">Sblm</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className="min-h-[48px] px-2 sm:px-3 rounded-xl border border-blue-200 bg-blue-50 text-blue-800 font-bold text-xs min-[380px]:text-sm sm:text-[15px] flex items-center justify-center gap-1 cursor-pointer active:scale-[0.98] transition tabular-nums"
          >
            <Grid className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            <span>{currentIdx + 1}/{normalizedQuestions.length}</span>
          </button>

          {currentIdx < normalizedQuestions.length - 1 ? (
            <button
              type="button"
              onClick={() => handleNavigate(currentIdx + 1)}
              className="min-h-[48px] px-2 sm:px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs min-[380px]:text-sm sm:text-[15px] flex items-center justify-center gap-1 cursor-pointer active:scale-[0.98] transition"
            >
              <span className="hidden min-[420px]:inline">SELANJUTNYA</span>
              <span className="min-[420px]:hidden">Lanjut</span>
              <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleConfirmSubmitClick}
              className="min-h-[48px] px-2 sm:px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white font-bold text-xs min-[380px]:text-sm sm:text-[15px] flex items-center justify-center gap-1 cursor-pointer active:scale-[0.98] transition"
            >
              <Send className="w-4 h-4 shrink-0" />
              <span className="hidden min-[420px]:inline">{isSubmitting ? 'MENGIRIM...' : 'KUMPULKAN'}</span>
              <span className="min-[420px]:hidden">{isSubmitting ? 'Kirim...' : 'Kumpulkan'}</span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
