import { db } from '../data/db';
import { getStoredGasUrl } from '../utils/gasSync';
import {
  PenugasanSoalItem,
  PublishValidationResult,
  EssayGradingStatus
} from '../types/penugasanSoal';
import { validatePublishReadiness } from '../utils/penugasanScoring';
import { matchSubjectLoose } from '../lib/academicSubjects';

async function parseResponseJsonSafe(res: Response): Promise<any> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    if (text.includes('Starting Server...') || text.trim().toLowerCase().startsWith('<!doctype html')) {
      const warmupMsg = 'Server backend sedang memulai ulang (warmup). Tunggu beberapa detik lalu coba kembali.';
      return {
        success: false,
        _isWarmupHtml: true,
        reason: warmupMsg,
        error: warmupMsg
      };
    }
    if (res.status === 504 || text.toLowerCase().includes('gateway time-out')) {
      const msg = 'Waktu proses server habis (504 Timeout). Coba kurangi jumlah topik/soal atau klik ulangi (cache PDF sudah aktif).';
      return {
        success: false,
        reason: msg,
        error: msg
      };
    }
    const msg = `Respons server tidak valid (HTTP ${res.status}): ${text.slice(0, 140)}`;
    return {
      success: false,
      reason: msg,
      error: msg
    };
  }
}

async function fetchJsonWithWarmupRetry(url: string, init: RequestInit, retries = 5): Promise<{ res: Response; data: any }> {
  let lastRes!: Response;
  let lastData: any = {};
  for (let i = 0; i <= retries; i++) {
    lastRes = await fetch(url, init);
    lastData = await parseResponseJsonSafe(lastRes);
    if (!lastData?._isWarmupHtml || i === retries) {
      return { res: lastRes, data: lastData };
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  return { res: lastRes, data: lastData };
}

export interface SilabusMaterialVerifyResult {
  success: boolean;
  statusMateri: 'TERVERIFIKASI' | 'MATERI_TIDAK_DAPAT_DIAKSES';
  reason: string;
  charCount: number;
  accessMethod: string;
  previewText?: string;
}

export interface SilabusGenerateResult {
  success: boolean;
  silabusId: string;
  kodeSubTugas: string;
  judulPenugasan: string;
  statusMateri: 'TERVERIFIKASI' | 'MATERI_TIDAK_DAPAT_DIAKSES';
  ringkasanMateri?: string;
  modelUsed?: string;
  totalSoal?: number;
  totalBobot?: number;
  soalList?: PenugasanSoalItem[];
  validation?: PublishValidationResult;
  error?: string;
  errorCode?: string;
  httpStatus?: number;
}

export interface AiEssayGradeResult {
  success: boolean;
  statusPenilaianEsai: EssayGradingStatus;
  score: number | null;
  maxWeight: number;
  feedbackAi: string;
  criteriaMatch?: string;
}

export async function verifySilabusMaterial(
  fileUrl: string,
  materiText?: string
): Promise<SilabusMaterialVerifyResult> {
  try {
    const { data } = await fetchJsonWithWarmupRetry('/api/material/verify-extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileUrl,
        materiText,
        scriptUrl: getStoredGasUrl()
      })
    });
    return {
      success: Boolean(data?.success),
      statusMateri: data?.statusMateri === 'TERVERIFIKASI' ? 'TERVERIFIKASI' : 'MATERI_TIDAK_DAPAT_DIAKSES',
      reason: String(data?.reason || data?.error || 'Tidak ada respons verifikasi.'),
      charCount: Number(data?.charCount || 0),
      accessMethod: String(data?.accessMethod || 'none'),
      previewText: data?.previewText
    };
  } catch (err: any) {
    return {
      success: false,
      statusMateri: 'MATERI_TIDAK_DAPAT_DIAKSES',
      reason: err?.message || 'Gagal menghubungi server verifikasi materi.',
      charCount: 0,
      accessMethod: 'error'
    };
  }
}

export async function generateSilabus20Soal(
  silabus: any,
  opts?: { materiText?: string; pdfBase64List?: string[] }
): Promise<SilabusGenerateResult> {
  const silabusId = String(silabus?.id || '');
  const kodeSubTugas = String(silabus?.kodeSubTugas || silabusId || '');
  const judulPenugasan = String(silabus?.topikSubTugas || silabus?.temaModul || 'Penugasan');

  try {
    const { res, data } = await fetchJsonWithWarmupRetry('/api/ai/generate-silabus-soal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        silabus,
        fileUrl: silabus?.fileUrl || '',
        materiText: opts?.materiText || '',
        pdfBase64List: opts?.pdfBase64List || [],
        scriptUrl: getStoredGasUrl()
      })
    });
    if (!res.ok || !data?.success || !Array.isArray(data.soalList)) {
      return {
        success: false,
        silabusId,
        kodeSubTugas,
        judulPenugasan,
        statusMateri: data?.statusMateri === 'MATERI_TIDAK_DAPAT_DIAKSES'
          ? 'MATERI_TIDAK_DAPAT_DIAKSES'
          : 'TERVERIFIKASI',
        error: data?.error || data?.message || 'Gagal membuat soal dari materi silabus.',
        errorCode: data?.errorCode,
        httpStatus: res.status
      };
    }

    const validation = validatePublishReadiness(data.soalList, {
      statusMateri: data.statusMateri
    });

    return {
      success: true,
      silabusId: data.silabusId || silabusId,
      kodeSubTugas: data.kodeSubTugas || kodeSubTugas,
      judulPenugasan: data.judulPenugasan || judulPenugasan,
      statusMateri: 'TERVERIFIKASI',
      ringkasanMateri: data.ringkasanMateri,
      modelUsed: data.modelUsed,
      totalSoal: data.totalSoal,
      totalBobot: data.totalBobot,
      soalList: data.soalList,
      validation
    };
  } catch (err: any) {
    return {
      success: false,
      silabusId,
      kodeSubTugas,
      judulPenugasan,
      statusMateri: 'MATERI_TIDAK_DAPAT_DIAKSES',
      error: err?.message || 'Koneksi server gagal saat generate soal.'
    };
  }
}

export async function gradeEssayWithAI(params: {
  question: string;
  idealAnswer?: string;
  rubric?: string;
  studentAnswer: string;
  maxWeight?: number;
  mapel?: string;
  kelas?: string;
}): Promise<AiEssayGradeResult> {
  const numericMax = Math.max(1, Number(params.maxWeight) || 15);
  try {
    const { data } = await fetchJsonWithWarmupRetry('/api/ai/grade-essay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...params,
        maxWeight: numericMax
      })
    }, 1);
    if (data?.statusPenilaianEsai === 'TERDINILAI_AI' && data.score !== null && data.score !== undefined) {
      return {
        success: true,
        statusPenilaianEsai: 'TERDINILAI_AI',
        score: Number(data.score),
        maxWeight: numericMax,
        feedbackAi: String(data.feedbackAi || 'Dinilai otomatis berdasarkan rubrik.'),
        criteriaMatch: data.criteriaMatch
      };
    }
    return {
      success: false,
      statusPenilaianEsai: 'MENUNGGU_PENILAIAN',
      score: null,
      maxWeight: numericMax,
      feedbackAi: String(data?.feedbackAi || 'Menunggu penilaian guru.')
    };
  } catch {
    return {
      success: false,
      statusPenilaianEsai: 'MENUNGGU_PENILAIAN',
      score: null,
      maxWeight: numericMax,
      feedbackAi: 'Menunggu penilaian guru (koneksi offline / AI sibuk).'
    };
  }
}

/**
 * Cek apakah sebuah tugas / kodeSubTugas sudah memiliki riwayat pengerjaan siswa
 * agar regenerasi soal tidak pernah merusak data & nilai historis.
 */
export function hasExistingSubmissionsForTask(taskIdOrCode: string): boolean {
  const key = String(taskIdOrCode || '').trim().toUpperCase();
  if (!key) return false;

  const subLists = [
    ...(db.get<any>('hasil_tugas_kbm') || []),
    ...(db.get<any>('PENGUMPULAN_TUGAS') || []),
    ...(db.get<any>('HASIL_TUGAS') || []),
    ...(db.get<any>('hasil_ujian') || [])
  ];

  return subLists.some((s: any) => {
    const tid = String(s?.TugasID || s?.tugasId || s?.KodeSubTugas || s?.kodeSubTugas || s?.UjianID || s?.idUjian || '')
      .trim()
      .toUpperCase();
    return tid === key;
  });
}

export type NormalizedSemesterLabel = 'Ganjil' | 'Genap' | '';

export function normalizeSemesterLabel(raw: any): NormalizedSemesterLabel {
  const s = String(raw ?? '').trim().toUpperCase();
  if (!s) return '';
  if (
    s === '1' ||
    s === 'I' ||
    s === 'SM-I' ||
    s === 'SM I' ||
    s === 'SM-1' ||
    s === 'SM 1' ||
    s.includes('GANJIL') ||
    s === 'SEMESTER 1' ||
    s === 'SEMESTER I'
  ) {
    return 'Ganjil';
  }
  if (
    s === '2' ||
    s === 'II' ||
    s === 'SM-II' ||
    s === 'SM II' ||
    s === 'SM-2' ||
    s === 'SM 2' ||
    s.includes('GENAP') ||
    s === 'SEMESTER 2' ||
    s === 'SEMESTER II'
  ) {
    return 'Genap';
  }
  return '';
}

export interface SemesterCompositionBreakdown {
  total: number;
  pg: number;
  pgKompleks: number;
  bs: number;
  jodoh: number;
  esai: number;
}

export function computeProportionalComposition(jumlahSoal: number): SemesterCompositionBreakdown {
  const total = Math.max(5, Math.min(100, Math.round(Number(jumlahSoal) || 40)));
  const targets = [
    { key: 'pg', pct: 0.5 },
    { key: 'pgKompleks', pct: 0.2 },
    { key: 'bs', pct: 0.15 },
    { key: 'jodoh', pct: 0.1 },
    { key: 'esai', pct: 0.05 }
  ] as const;

  const counts: Record<string, number> = {};
  const remainders: { key: string; rem: number }[] = [];
  let sum = 0;

  for (const t of targets) {
    const exact = total * t.pct;
    const floored = Math.floor(exact);
    counts[t.key] = floored;
    sum += floored;
    remainders.push({ key: t.key, rem: exact - floored });
  }

  // Ensure at least 1 ESAI when total >= 5
  if (counts.esai === 0 && total >= 5) {
    counts.esai = 1;
    sum += 1;
  }

  if (sum < total) {
    remainders.sort((a, b) => b.rem - a.rem);
    let idx = 0;
    while (sum < total) {
      counts[remainders[idx % remainders.length].key] += 1;
      sum += 1;
      idx += 1;
    }
  } else if (sum > total) {
    // Trim from largest bucket (pg) if rounding pushed over
    while (sum > total && counts.pg > 1) {
      counts.pg -= 1;
      sum -= 1;
    }
  }

  return {
    total,
    pg: counts.pg,
    pgKompleks: counts.pgKompleks,
    bs: counts.bs,
    jodoh: counts.jodoh,
    esai: counts.esai
  };
}

function normalizeJenjangToken(raw?: string): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === 'SEMUA' || s === 'ALL') return '';
  if (s.includes('PAKET A') || /\bSD\b/.test(s) || /\bMI\b/.test(s) || s === 'A') return 'PAKET A';
  if (s.includes('PAKET B') || /\bSMP\b/.test(s) || /\bMTS\b/.test(s) || s === 'B') return 'PAKET B';
  if (s.includes('PAKET C') || /\bSMA\b/.test(s) || /\bSMK\b/.test(s) || /\bMA\b/.test(s) || s === 'C') return 'PAKET C';
  return s;
}

export function aggregateSemesterSilabusTopics(
  rows: any[],
  filters: {
    semester: string;
    jenjang?: string;
    kelas?: string;
    kodeMapel?: string;
    namaMapel?: string;
  }
): any[] {
  const targetSem = normalizeSemesterLabel(filters.semester);
  const targetJenjangRaw = String(filters.jenjang || '').trim().toUpperCase();
  const targetJenjangNorm = normalizeJenjangToken(filters.jenjang);
  const targetKelas = String(filters.kelas || '').replace(/^kelas\s*/i, '').trim().toUpperCase();
  const targetKodeMapel = String(filters.kodeMapel || '').trim().toUpperCase();
  const targetNamaMapel = String(filters.namaMapel || '').trim().toUpperCase();

  const seenKeys = new Set<string>();
  const matched = (rows || []).filter((r) => {
    if (!r) return false;
    const rowStatus = String(r.status || 'AKTIF').trim().toUpperCase();
    if (rowStatus === 'NONAKTIF' || rowStatus === 'ARSIP' || rowStatus === 'HAPUS') return false;

    const rSemNorm = normalizeSemesterLabel(r.semester);
    if (targetSem && rSemNorm && rSemNorm !== targetSem) return false;

    const rJenjangRaw = String(r.Jenjang || r.jenjang || '').trim().toUpperCase();
    const rJenjangNorm = normalizeJenjangToken(rJenjangRaw);
    if (targetJenjangRaw && targetJenjangRaw !== 'SEMUA' && rJenjangRaw) {
      if (rJenjangRaw !== targetJenjangRaw && (!targetJenjangNorm || !rJenjangNorm || rJenjangNorm !== targetJenjangNorm)) {
        return false;
      }
    }

    const rKelasRaw = String(r.kelas || r.Kelas || '').replace(/^kelas\s*/i, '').trim().toUpperCase();
    const rKelasNum = rKelasRaw.match(/\d+/)?.[0] || '';
    const targetKelasNum = targetKelas.match(/\d+/)?.[0] || '';
    if (targetKelas && targetKelas !== 'SEMUA' && rKelasRaw) {
      if (targetKelasNum && rKelasNum) {
        if (rKelasNum !== targetKelasNum) return false;
      } else if (rKelasRaw !== targetKelas) {
        return false;
      }
    }

    const topikVal = String(r.topikSubTugas || r['topik Sub Tugas'] || r.judulSubModul || r.temaModul || '').trim();
    if (!topikVal) return false;

    const rKodeMapel = String(r.kodeMapel || '').trim().toUpperCase();
    const rNamaMapel = String(r.NamaMapel || r.namaMapel || r.mataPelajaran || r.mapel || '').trim().toUpperCase();
    if (targetKodeMapel && targetNamaMapel) {
      const exactMatch = rKodeMapel === targetKodeMapel || rNamaMapel === targetNamaMapel;
      const looseMatch = matchSubjectLoose(rNamaMapel, targetNamaMapel) || matchSubjectLoose(rKodeMapel, targetKodeMapel);
      if (!exactMatch && !looseMatch) return false;
    } else if (targetNamaMapel) {
      if (!rNamaMapel) return false;
      if (rNamaMapel !== targetNamaMapel && !matchSubjectLoose(rNamaMapel, targetNamaMapel)) return false;
    } else if (targetKodeMapel) {
      if (!rKodeMapel) return false;
      if (rKodeMapel !== targetKodeMapel && !matchSubjectLoose(rKodeMapel, targetKodeMapel)) return false;
    }

    const dedupeKey = `${String(r.id || '').trim().toUpperCase()}::${String(r.kodeSubTugas || '').trim().toUpperCase()}::${topikVal.toUpperCase()}`;
    if (seenKeys.has(dedupeKey)) return false;
    seenKeys.add(dedupeKey);
    return true;
  });

  return matched.sort((a, b) => {
    const ma = Number(a.noModul || 0);
    const mb = Number(b.noModul || 0);
    if (ma !== mb) return ma - mb;
    const sa = Number(a.subKe || 0);
    const sb = Number(b.subKe || 0);
    if (sa !== sb) return sa - sb;
    return Number(a.no || 0) - Number(b.no || 0);
  });
}

export interface TopicVerificationStatus {
  id: string;
  kodeSubTugas: string;
  topikSubTugas: string;
  temaModul?: string;
  subKe?: number | string;
  fileName?: string;
  fileUrl?: string;
  statusMateri: 'TERVERIFIKASI' | 'MATERI_TIDAK_DAPAT_DIAKSES';
  reason: string;
  charCount: number;
}

export interface CbtSemesterGenerateResult {
  success: boolean;
  tahunAjaran: string;
  semester: 'Ganjil' | 'Genap';
  jenjang: string;
  kelas: string;
  kodeMapel: string;
  namaMapel: string;
  statusValidasi: 'TERVALIDASI' | 'DRAFT';
  partialCoverageWarning?: boolean;
  composition?: SemesterCompositionBreakdown;
  topicStatusList: TopicVerificationStatus[];
  coveredTopicsCount: number;
  totalTopicsCount: number;
  modelUsed?: string;
  totalSoal?: number;
  totalBobot?: number;
  ringkasanMateri?: string;
  soalList?: PenugasanSoalItem[];
  validation?: PublishValidationResult;
  error?: string;
  errorCode?: string;
  httpStatus?: number;
}

export async function generateCbtSemesterSoal(params: {
  tahunAjaran: string;
  semester: 'Ganjil' | 'Genap';
  jenjang: string;
  kelas: string;
  kodeMapel: string;
  namaMapel: string;
  jumlahSoal: number;
  composition?: {
    pg: number;
    pgKompleks: number;
    bs: number;
    jodoh: number;
    esai: number;
  };
  topics: any[];
  pdfBase64Map?: Record<string, string[]>;
  materiTextMap?: Record<string, string>;
}): Promise<CbtSemesterGenerateResult> {
  try {
    const { res, data } = await fetchJsonWithWarmupRetry('/api/ai/generate-cbt-semester-soal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...params,
        scriptUrl: getStoredGasUrl()
      })
    });
    if (!res.ok || !data?.success || !Array.isArray(data.soalList)) {
      return {
        success: false,
        tahunAjaran: params.tahunAjaran,
        semester: params.semester,
        jenjang: params.jenjang,
        kelas: params.kelas,
        kodeMapel: params.kodeMapel,
        namaMapel: params.namaMapel,
        statusValidasi: 'DRAFT',
        topicStatusList: Array.isArray(data?.topicStatusList) ? data.topicStatusList : [],
        coveredTopicsCount: Number(data?.coveredTopicsCount || 0),
        totalTopicsCount: params.topics.length,
        error: data?.error || data?.message || 'Gagal menyusun soal ujian semester dari MASTER_SILABUS.',
        errorCode: data?.errorCode,
        httpStatus: res.status
      };
    }

    const validation = validatePublishReadiness(data.soalList, {
      statusMateri: data.partialCoverageWarning ? 'MATERI_TIDAK_DAPAT_DIAKSES' : 'TERVERIFIKASI',
      skipCompositionStrict: Number(params.jumlahSoal) !== 20
    });

    return {
      success: true,
      tahunAjaran: data.tahunAjaran || params.tahunAjaran,
      semester: data.semester || params.semester,
      jenjang: data.jenjang || params.jenjang,
      kelas: data.kelas || params.kelas,
      kodeMapel: data.kodeMapel || params.kodeMapel,
      namaMapel: data.namaMapel || params.namaMapel,
      statusValidasi: data.statusValidasi === 'TERVALIDASI' && validation.canPublish ? 'TERVALIDASI' : 'DRAFT',
      partialCoverageWarning: Boolean(data.partialCoverageWarning),
      composition: data.composition,
      topicStatusList: Array.isArray(data.topicStatusList) ? data.topicStatusList : [],
      coveredTopicsCount: Number(data.coveredTopicsCount || 0),
      totalTopicsCount: Number(data.totalTopicsCount || params.topics.length),
      modelUsed: data.modelUsed,
      totalSoal: data.totalSoal,
      totalBobot: data.totalBobot,
      ringkasanMateri: data.ringkasanMateri,
      soalList: data.soalList,
      validation
    };
  } catch (err: any) {
    return {
      success: false,
      tahunAjaran: params.tahunAjaran,
      semester: params.semester,
      jenjang: params.jenjang,
      kelas: params.kelas,
      kodeMapel: params.kodeMapel,
      namaMapel: params.namaMapel,
      statusValidasi: 'DRAFT',
      topicStatusList: [],
      coveredTopicsCount: 0,
      totalTopicsCount: params.topics.length,
      error: err?.message || 'Koneksi server gagal saat generate soal ujian semester.'
    };
  }
}

/**
 * Proteksi paket Bank Soal CBT agar tidak terhapus/tertimpa apabila sudah dipakai
 * pada ujian terjadwal/aktif/selesai atau sudah memiliki jawaban/hasil siswa.
 */
export function isBankSoalProtected(bankSoalId: string): { protected: boolean; reason?: string } {
  const key = String(bankSoalId || '').trim().toUpperCase();
  if (!key) return { protected: false };

  const exams = [
    ...(db.get<any>('ujian') || []),
    ...(db.get<any>('ujian_cbt') || []),
    ...(db.get<any>('cbt_ujian') || [])
  ];
  const linkedExams = exams.filter((u: any) => {
    const bId = String(u?.BankSoalID || u?.bankSoalId || u?.KodeBank || u?.kodeBank || '').trim().toUpperCase();
    return bId === key;
  });

  const activeOrDoneExam = linkedExams.find((u: any) => {
    const st = String(u?.Status || u?.status || '').trim().toUpperCase();
    return ['TERJADWAL', 'AKTIF', 'BERLANGSUNG', 'SELESAI'].includes(st);
  });
  if (activeOrDoneExam) {
    return {
      protected: true,
      reason: `Terhubung ke ujian "${activeOrDoneExam.JudulUjian || activeOrDoneExam.judul || activeOrDoneExam.UjianID || ''}" (${activeOrDoneExam.Status || activeOrDoneExam.status || 'AKTIF'}).`
    };
  }

  const linkedExamIds = new Set(
    linkedExams.map((u: any) => String(u?.UjianID || u?.id || u?.idUjian || '').trim().toUpperCase()).filter(Boolean)
  );

  const results = [
    ...(db.get<any>('hasil_ujian') || []),
    ...(db.get<any>('cbt_exam_results') || []),
    ...(db.get<any>('jawaban') || []),
    ...(db.get<any>('draft_jawaban') || [])
  ];

  const hasResult = results.some((r: any) => {
    const bId = String(r?.BankSoalID || r?.bankSoalId || '').trim().toUpperCase();
    const uId = String(r?.UjianID || r?.ujianId || r?.idUjian || '').trim().toUpperCase();
    return bId === key || (uId && linkedExamIds.has(uId));
  });

  if (hasResult) {
    return {
      protected: true,
      reason: 'Paket soal sudah memiliki riwayat pengerjaan atau nilai siswa.'
    };
  }

  return { protected: false };
}
