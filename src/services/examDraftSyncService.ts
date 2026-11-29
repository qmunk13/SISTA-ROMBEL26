import { db } from '../data/db';
import { PenugasanSoalItem, ExamEvaluationSummary, EssayGradingStatus } from '../types/penugasanSoal';
import { calculateExamScore, EssayScoreOverrideItem } from '../utils/penugasanScoring';
import { gradeEssayWithAI } from './aiPenugasanService';
import { submitCbtExamResult, CbtSubmissionPayload } from './cbtSubmissionService';
import { getStoredGasUrl } from '../utils/gasSync';

const DRAFT_KEY_PREFIX = 'sista_exam_draft_v1_';
const OFFLINE_QUEUE_KEY = 'sista_offline_submit_queue_v1';

export type DraftSyncState = 'IDLE' | 'MENYIMPAN' | 'TERSIMPAN' | 'OFFLINE' | 'GAGAL_MENYIMPAN';

export interface StoredStudentDraft {
  mode: 'penugasan' | 'cbt';
  targetId: string;
  studentKey: string;
  answers: Record<string, any>;
  currentIndex: number;
  flaggedIds: string[];
  startedAt: string;
  updatedAt: string;
  remainingSeconds?: number;
}

export interface OfflineQueuedSubmission {
  queueId: string;
  mode: 'penugasan' | 'cbt';
  queuedAt: string;
  payload: any;
}

function buildDraftStorageKey(mode: 'penugasan' | 'cbt', targetId: string, studentKey: string): string {
  const safeTarget = String(targetId || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeStudent = String(studentKey || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${DRAFT_KEY_PREFIX}${mode}_${safeTarget}_${safeStudent}`;
}

export function saveLocalDraft(draft: StoredStudentDraft): void {
  if (typeof window === 'undefined') return;
  try {
    const key = buildDraftStorageKey(draft.mode, draft.targetId, draft.studentKey);
    localStorage.setItem(key, JSON.stringify({ ...draft, updatedAt: new Date().toISOString() }));
  } catch {
    // Ignore storage quota warning
  }
}

export function loadLocalDraft(
  mode: 'penugasan' | 'cbt',
  targetId: string,
  studentKey: string
): StoredStudentDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const key = buildDraftStorageKey(mode, targetId, studentKey);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredStudentDraft) : null;
  } catch {
    return null;
  }
}

export function clearLocalDraft(mode: 'penugasan' | 'cbt', targetId: string, studentKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    const key = buildDraftStorageKey(mode, targetId, studentKey);
    localStorage.removeItem(key);
  } catch {}
}

export function listActiveStudentDrafts(studentKey: string): StoredStudentDraft[] {
  if (typeof window === 'undefined') return [];
  const safeStudent = String(studentKey || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const result: StoredStudentDraft[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(DRAFT_KEY_PREFIX)) continue;
      if (safeStudent && !k.endsWith(`_${safeStudent}`)) continue;
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as StoredStudentDraft;
        if (parsed?.targetId) result.push(parsed);
      } catch {}
    }
  } catch {}
  return result;
}

export async function syncDraftToServer(params: {
  mode: 'penugasan' | 'cbt';
  targetId: string;
  studentId: string;
  nisn: string;
  namaSiswa: string;
  kelas: string;
  answers: Record<string, any>;
  currentIndex: number;
  remainingSeconds?: number;
}): Promise<{ ok: boolean; status: DraftSyncState }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, status: 'OFFLINE' };
  }
  try {
    const res = await fetch('/api/penugasan/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tugasId: params.mode === 'penugasan' ? params.targetId : undefined,
        ujianId: params.mode === 'cbt' ? params.targetId : undefined,
        siswaId: params.studentId,
        nisn: params.nisn,
        namaSiswa: params.namaSiswa,
        kelas: params.kelas,
        answers: params.answers,
        currentIndex: params.currentIndex,
        remainingSeconds: params.remainingSeconds ?? 0,
        status: 'SEDANG_DIKERJAKAN',
        scriptUrl: getStoredGasUrl()
      })
    });
    if (!res.ok) return { ok: false, status: 'GAGAL_MENYIMPAN' };
    return { ok: true, status: 'TERSIMPAN' };
  } catch {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, status: 'OFFLINE' };
    }
    return { ok: false, status: 'GAGAL_MENYIMPAN' };
  }
}

export function getOfflineSubmissionQueue(): OfflineQueuedSubmission[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineSubmission(item: OfflineQueuedSubmission): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = getOfflineSubmissionQueue().filter((q) => q.queueId !== item.queueId);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([...existing, item]));
  } catch {}
}

export async function flushOfflineSubmissionQueue(): Promise<{ flushed: number; remaining: number }> {
  const queue = getOfflineSubmissionQueue();
  if (queue.length === 0) return { flushed: 0, remaining: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { flushed: 0, remaining: queue.length };
  }

  const stillPending: OfflineQueuedSubmission[] = [];
  let flushed = 0;

  for (const item of queue) {
    try {
      if (item.mode === 'penugasan') {
        const res = await fetch('/api/penugasan/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            submission: item.payload,
            scriptUrl: getStoredGasUrl()
          })
        });
        if (res.ok) {
          flushed++;
        } else {
          stillPending.push(item);
        }
      } else {
        const res = await submitCbtExamResult(item.payload as CbtSubmissionPayload);
        if (res.success) {
          flushed++;
        } else {
          stillPending.push(item);
        }
      }
    } catch {
      stillPending.push(item);
    }
  }

  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(stillPending));
  } catch {}

  return { flushed, remaining: stillPending.length };
}

let offlineListenerRegistered = false;
export function registerOfflineReconnectSync(): void {
  if (typeof window === 'undefined' || offlineListenerRegistered) return;
  offlineListenerRegistered = true;
  window.addEventListener('online', () => {
    flushOfflineSubmissionQueue().catch(() => {});
  });
}

export async function gradeAllEssaysAndSummarize(params: {
  questions: PenugasanSoalItem[];
  answers: Record<string, any>;
  mapel: string;
  kelas: string;
}): Promise<{
  summary: ExamEvaluationSummary;
  essayGrades: Record<string, EssayScoreOverrideItem>;
  essayScoreTotal: number | null;
  essayStatus: EssayGradingStatus;
  combinedEssayFeedback: string;
}> {
  const { questions, answers, mapel, kelas } = params;
  const essayQuestions = questions.filter((q) => q.TIPE === 'Esai');
  const essayGrades: Record<string, EssayScoreOverrideItem> = {};
  let anyPending = false;
  let totalEssayEarned = 0;
  const feedbacks: string[] = [];

  for (let i = 0; i < essayQuestions.length; i++) {
    const q = essayQuestions[i];
    const qId = q.SOAL_ID || `Q-${i + 1}`;
    const studentAnswer = String(answers[qId] || '').trim();
    const maxW = Number(q.BOBOT) > 0 ? Number(q.BOBOT) : 15;

    const gradeRes = await gradeEssayWithAI({
      question: q.PERTANYAAN,
      idealAnswer: q.contohJawabanIdeal || q.CorrectAnswer || '',
      rubric: q.rubrikPenilaian || '',
      studentAnswer,
      maxWeight: maxW,
      mapel,
      kelas
    });

    essayGrades[qId] = {
      score: gradeRes.score,
      status: gradeRes.statusPenilaianEsai,
      feedbackAi: gradeRes.feedbackAi
    };

    if (gradeRes.statusPenilaianEsai === 'MENUNGGU_PENILAIAN' || gradeRes.score === null) {
      anyPending = true;
    } else {
      totalEssayEarned += Number(gradeRes.score);
    }
    if (gradeRes.feedbackAi) {
      feedbacks.push(gradeRes.feedbackAi);
    }
  }

  const summary = calculateExamScore(questions, answers, null, essayGrades);
  const essayStatus: EssayGradingStatus =
    essayQuestions.length === 0
      ? 'TERDINILAI_AI'
      : anyPending
        ? 'MENUNGGU_PENILAIAN'
        : 'TERDINILAI_AI';

  return {
    summary,
    essayGrades,
    essayScoreTotal: essayQuestions.length === 0 ? 0 : anyPending ? null : Number(totalEssayEarned.toFixed(2)),
    essayStatus,
    combinedEssayFeedback: feedbacks.join(' | ')
  };
}

export async function submitPenugasanComplete(params: {
  tugasId: string;
  kodeSubTugas?: string;
  judulTugas: string;
  mapel: string;
  kelas: string;
  studentId: string;
  nisn: string;
  namaSiswa: string;
  questions: PenugasanSoalItem[];
  answers: Record<string, any>;
  startedAt?: string;
}): Promise<{
  success: boolean;
  queuedOffline?: boolean;
  summary: ExamEvaluationSummary;
  essayStatus: EssayGradingStatus;
  message: string;
}> {
  const {
    tugasId,
    kodeSubTugas,
    judulTugas,
    mapel,
    kelas,
    studentId,
    nisn,
    namaSiswa,
    questions,
    answers,
    startedAt
  } = params;

  const {
    summary,
    essayScoreTotal,
    essayStatus,
    combinedEssayFeedback
  } = await gradeAllEssaysAndSummarize({ questions, answers, mapel, kelas });

  const nowIso = new Date().toISOString();
  const cleanNisn = String(nisn || studentId || '').trim().replace(/^'+/, '');

  const submissionPayload = {
    PengumpulanID: `KUMPUL-${tugasId}-${cleanNisn}`,
    TugasID: tugasId,
    KodeSubTugas: kodeSubTugas || tugasId,
    JudulTugas: judulTugas,
    Mapel: mapel,
    SiswaID: studentId || cleanNisn,
    NISN: cleanNisn,
    NamaSiswa: namaSiswa,
    Kelas: kelas,
    SkorObjektif: summary.objectivePoints,
    SkorEsai: essayScoreTotal,
    NilaiAkhir: summary.finalScore,
    StatusPenilaianEsai: essayStatus,
    AlasanNilaiAi: combinedEssayFeedback,
    Status: essayStatus === 'MENUNGGU_PENILAIAN' ? 'MENUNGGU_PENILAIAN' : 'SELESAI',
    answers,
    AnswersJSON: JSON.stringify(answers),
    WaktuMulai: startedAt || nowIso,
    WaktuKumpul: nowIso
  };

  // Update local db immediately for instant PortalSiswa state reflection
  const existing = db.get<any>('hasil_tugas_kbm') || [];
  const filtered = existing.filter(
    (r: any) =>
      !(String(r.TugasID || r.tugasId || '') === tugasId &&
        String(r.NISN || r.nisn || r.SiswaID || '').replace(/^'+/, '') === cleanNisn)
  );
  const nextList = [submissionPayload, ...filtered];
  db.set('hasil_tugas_kbm', nextList, { skipPush: true });
  db.set('PENGUMPULAN_TUGAS', nextList, { skipPush: true });

  // Prune completed draft from local draft cache too
  for (const draftKey of ['exam_drafts', 'cbt_draft_answers']) {
    const drafts = (db.get(draftKey) as any[]) || [];
    if (Array.isArray(drafts) && drafts.length > 0) {
      const cleanedDrafts = drafts.filter((d: any) => {
        const dEx = String(d.TugasID || d.tugasId || d.UjianID || d.ujianId || '').trim();
        const dNisn = String(d.NISN || d.nisn || d.SiswaID || d.siswaId || '').replace(/^'+/, '').trim();
        return !(dEx === tugasId && dNisn === cleanNisn);
      });
      db.set(draftKey, cleanedDrafts, { skipPush: true });
    }
  }

  const studentDraftKey = cleanNisn || studentId || namaSiswa;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueueOfflineSubmission({
      queueId: `penugasan-${tugasId}-${cleanNisn}`,
      mode: 'penugasan',
      queuedAt: nowIso,
      payload: submissionPayload
    });
    clearLocalDraft('penugasan', tugasId, studentDraftKey);
    return {
      success: true,
      queuedOffline: true,
      summary,
      essayStatus,
      message: 'Koneksi sedang offline. Jawaban disimpan di antrean aman dan akan terkirim otomatis saat online.'
    };
  }

  try {
    const res = await fetch('/api/penugasan/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submission: submissionPayload,
        scriptUrl: getStoredGasUrl()
      })
    });
    const data = await res.json();
    if (res.ok && data?.success) {
      clearLocalDraft('penugasan', tugasId, studentDraftKey);
      return {
        success: true,
        queuedOffline: false,
        summary,
        essayStatus,
        message: data.message || 'Tugas berhasil dikumpulkan dan dinilai!'
      };
    }
  } catch {}

  // Enqueue offline fallback if API unreachable
  enqueueOfflineSubmission({
    queueId: `penugasan-${tugasId}-${cleanNisn}`,
    mode: 'penugasan',
    queuedAt: nowIso,
    payload: submissionPayload
  });
  clearLocalDraft('penugasan', tugasId, studentDraftKey);

  return {
    success: true,
    queuedOffline: true,
    summary,
    essayStatus,
    message: 'Koneksi ke server terputus sesaat. Jawaban aman di antrean pengiriman otomatis.'
  };
}
