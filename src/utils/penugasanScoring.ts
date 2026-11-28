import * as XLSX from 'xlsx';
import { 
  PenugasanSoalItem, 
  QuestionEvaluationResult, 
  ExamEvaluationSummary, 
  SoalType, 
  MatchingPair,
  EssayGradingStatus,
  PublishValidationResult,
  STANDARD_20_SOAL_COMPOSITION,
  SOAL_SPREADSHEET_COLUMNS 
} from '../types/penugasanSoal';

export interface EssayScoreOverrideItem {
  score: number | null;
  status?: EssayGradingStatus;
  feedbackAi?: string;
}

export function getDefaultWeightByType(type: SoalType): number {
  switch (type) {
    case 'PG':
      return STANDARD_20_SOAL_COMPOSITION.PG.weight; // 3
    case 'PG_KOMPLEKS':
      return STANDARD_20_SOAL_COMPOSITION.PG_KOMPLEKS.weight; // 5
    case 'BS':
      return STANDARD_20_SOAL_COMPOSITION.BS.weight; // 5
    case 'JODOH':
      return STANDARD_20_SOAL_COMPOSITION.JODOH.weight; // 10
    case 'Esai':
      return STANDARD_20_SOAL_COMPOSITION.Esai.weight; // 15
    default:
      return 5;
  }
}

/**
 * Helper: Strip HTML tags, remove non-breaking spaces, trim, and convert to lowercase
 * Digunakan agar perbandingan teks antara jawaban siswa dan kunci di spreadsheet 100% akurat
 */
export function stripHtml(str: any): string {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Helper: Hapus prefix label topik/materi seperti "[Topik: Keragaman Budaya Negeriku]" atau "1. [Topik: ...]"
 * dari teks pertanyaan agar naskah soal bersih dan profesional.
 */
export function stripQuestionTopicPrefix(text: any): string {
  if (text === undefined || text === null) return '';
  let s = String(text);
  // Hapus awalan nomor + [Topik: ...] atau [Topik: ...] di mana saja di awal/tengah
  s = s.replace(/^\s*(?:\d+[\.\)]\s*)?\[\s*(?:Topik|Materi|Tema|Bab|Sub\s*Topik|Subtopik|Kode|Sumber)\s*:\s*[^\]]*\]\s*[:\-–—]?\s*/gi, '');
  s = s.replace(/\[\s*(?:Topik|Materi|Tema|Bab|Sub\s*Topik|Subtopik|Kode|Sumber)\s*:\s*[^\]]*\]\s*/gi, '');
  s = s.replace(/^\s*(?:\d+[\.\)]\s*)?(?:Topik|Sub\s*Topik)\s*:\s*[^\n.?!]{3,90}[\n:\-–—]+\s*/gi, '');
  s = s.replace(/[ \t]{2,}/g, ' ').trim();
  if (s.length > 0) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  return s;
}

/**
 * Helper: Parse JSON aman tanpa melempar exception
 */
export function parseJsonSafe<T = any>(val: any, fallback: T): T {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'object') return val as T;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed) as T;
      } catch {
        return fallback;
      }
    }
  }
  return fallback;
}

/**
 * Helper: Ekstrak array opsi dari properti Options soal (bisa string JSON atau array langsung)
 */
export function getOptionsArray(q: PenugasanSoalItem): any[] {
  if (!q.Options) return [];
  if (Array.isArray(q.Options)) return q.Options;
  return parseJsonSafe<any[]>(q.Options, []);
}

/**
 * Evaluasi satu butir soal berdasarkan tipe soal sesuai logika Apps Script Code.gs
 */
export function evaluateSingleQuestion(
  q: PenugasanSoalItem,
  idx: number,
  userAnswer: any,
  manualEssayScoreTotal?: number | null,
  totalEssayWeight?: number,
  essayItemGrade?: EssayScoreOverrideItem | null
): QuestionEvaluationResult {
  const qId = q.SOAL_ID || `Q-${idx + 1}`;
  const type: SoalType = (q.TIPE as SoalType) || 'PG';
  const weight = Number(q.BOBOT) > 0 ? Number(q.BOBOT) : getDefaultWeightByType(type);
  const rawKey = q.CorrectAnswer;
  const optionsArr = getOptionsArray(q);

  let pointEarned = 0;
  let status: 'BENAR' | 'BENAR SEBAGIAN' | 'SALAH' | 'MENUNGGU KOREKSI' | 'DINILAI' = 'SALAH';
  let pairs: MatchingPair[] | undefined = undefined;
  let statusPenilaianEsai: EssayGradingStatus | undefined = undefined;
  let feedbackAi: string | undefined = undefined;

  // ============================================================
  // A. PILIHAN GANDA (PG) BIASA
  // Kunci guru bisa berupa HURUF ("B") atau TEKS LANGSUNG ("Pensil")
  // ============================================================
  if (type === 'PG') {
    const cleanUser = stripHtml(userAnswer);
    const cleanKey = String(rawKey || '').trim();
    const mapHuruf = ['A', 'B', 'C', 'D', 'E'];
    const keyIndex = mapHuruf.indexOf(cleanKey.toUpperCase());

    let isCorrect = false;
    if (keyIndex !== -1 && optionsArr[keyIndex]) {
      const correctText = stripHtml(optionsArr[keyIndex]);
      if (cleanUser === correctText && correctText !== '') isCorrect = true;
    } else {
      if (cleanUser === stripHtml(cleanKey) && cleanUser !== '') isCorrect = true;
    }

    if (isCorrect) {
      pointEarned = weight;
      status = 'BENAR';
    } else {
      pointEarned = 0;
      status = 'SALAH';
    }
  }

  // ============================================================
  // B. PILIHAN GANDA KOMPLEKS (PG_KOMPLEKS)
  // Kunci bisa berupa array huruf ["A", "C"] atau array teks
  // Nilai parsial: (benar / total kunci) * bobot, jika 0 jawaban salah!
  // ============================================================
  else if (type === 'PG_KOMPLEKS') {
    let keyArr: any[] = [];
    try {
      const parsed = typeof rawKey === 'string' ? JSON.parse(rawKey) : rawKey;
      keyArr = Array.isArray(parsed) ? parsed : [];
    } catch {
      keyArr = String(rawKey || '').split(',').map(s => s.trim()).filter(Boolean);
    }

    let userArr: any[] = [];
    if (Array.isArray(userAnswer)) {
      userArr = userAnswer;
    } else {
      try {
        const parsed = typeof userAnswer === 'string' ? JSON.parse(userAnswer) : userAnswer;
        userArr = Array.isArray(parsed) ? parsed : [];
      } catch {
        userArr = String(userAnswer || '').split(',').map(s => s.trim()).filter(Boolean);
      }
    }

    const mapHuruf = ['A', 'B', 'C', 'D', 'E'];
    const realKeyValues = keyArr.map(k => {
      const cleanK = String(k).trim().toUpperCase();
      const idx = mapHuruf.indexOf(cleanK);
      if (idx !== -1 && optionsArr[idx]) {
        return stripHtml(optionsArr[idx]);
      }
      return stripHtml(k);
    }).filter(v => v !== '');

    const realUserValues = userArr.map(u => stripHtml(u)).filter(v => v !== '');

    const uniqueUserValues = Array.from(new Set(realUserValues));
    let matchCount = 0;
    let wrongCount = 0;

    uniqueUserValues.forEach(val => {
      if (realKeyValues.includes(val)) matchCount++;
      else wrongCount++;
    });

    if (realKeyValues.length > 0 && matchCount > 0) {
      if (wrongCount === 0 && matchCount === realKeyValues.length) {
        pointEarned = weight;
        status = 'BENAR';
      } else {
        // Skor parsial adil: opsi benar dihargai proporsional, dikurangi penalti jika ada opsi keliru
        const netCorrect = Math.max(0, matchCount - wrongCount * 0.5);
        const partialScore = (netCorrect / realKeyValues.length) * weight;
        pointEarned = Math.min(weight * 0.9, Math.max(0, partialScore));
        status = pointEarned > 0 ? 'BENAR SEBAGIAN' : 'SALAH';
      }
    } else {
      pointEarned = 0;
      status = 'SALAH';
    }
  }

  // ============================================================
  // C. BENAR / SALAH (BS) — Mendukung Pernyataan Tunggal & Multi-Baris AKM
  // ============================================================
  else if (type === 'BS') {
    const isStandaloneKey = typeof rawKey === 'string' && !rawKey.trim().startsWith('{');
    if (isStandaloneKey) {
      const kVal = stripHtml(rawKey);
      const uVal = typeof userAnswer === 'object' && userAnswer !== null
        ? stripHtml(userAnswer['0'] ?? Object.values(userAnswer)[0] ?? '')
        : stripHtml(userAnswer);
      const isMatch = Boolean(uVal) && (
        kVal === uVal ||
        (kVal === 'benar' && uVal === 'sesuai') ||
        (kVal === 'salah' && uVal === 'tidak sesuai') ||
        (kVal === 'sesuai' && uVal === 'benar') ||
        (kVal === 'tidak sesuai' && uVal === 'salah')
      );
      pointEarned = isMatch ? weight : 0;
      status = isMatch ? 'BENAR' : 'SALAH';
    } else {
      let keyObj: Record<string, string> = {};
      if (typeof rawKey === 'object' && rawKey !== null) {
        keyObj = rawKey as Record<string, string>;
      } else {
        try {
          keyObj = JSON.parse(String(rawKey || '{}'));
        } catch {
          keyObj = { "0": String(rawKey || 'Benar') };
        }
      }

      let ansObj: Record<string, string> = {};
      if (typeof userAnswer === 'object' && userAnswer !== null && !Array.isArray(userAnswer)) {
        ansObj = userAnswer;
      } else {
        try {
          ansObj = JSON.parse(String(userAnswer || '{}'));
        } catch {
          ansObj = { "0": String(userAnswer || '') };
        }
      }

      const totalRows = Object.keys(keyObj).length;
      if (totalRows > 0) {
        let matches = 0;
        for (const k in keyObj) {
          const kVal = stripHtml(keyObj[k]);
          const uVal = stripHtml(ansObj[k]);

          const isMatch = (kVal === uVal) ||
            (kVal === 'benar' && uVal === 'sesuai') ||
            (kVal === 'salah' && uVal === 'tidak sesuai') ||
            (kVal === 'sesuai' && uVal === 'benar') ||
            (kVal === 'tidak sesuai' && uVal === 'salah');

          if (isMatch) matches++;
        }

        pointEarned = (matches / totalRows) * weight;
        if (matches === totalRows) status = 'BENAR';
        else if (matches > 0) status = 'BENAR SEBAGIAN';
        else status = 'SALAH';
      } else {
        pointEarned = 0;
        status = 'SALAH';
      }
    }
  }

  // ============================================================
  // D. MENJODOHKAN (JODOH / MATCHING)
  // Options berupa array objek [{q: "Premis", a: "Jawaban"}]
  // Siswa menjawab dalam format objek {"Premis": "Jawaban"}
  // ============================================================
  else if (type === 'JODOH') {
    let correctPairs: MatchingPair[] = [];
    if (Array.isArray(optionsArr) && optionsArr.length > 0 && typeof optionsArr[0] === 'object' && optionsArr[0].q) {
      correctPairs = optionsArr as MatchingPair[];
    } else {
      try {
        const parsedKey = typeof rawKey === 'string' ? JSON.parse(rawKey) : rawKey;
        if (Array.isArray(parsedKey)) correctPairs = parsedKey;
      } catch {
        correctPairs = [];
      }
    }
    pairs = correctPairs;

    let ansMap: Record<string, string> = {};
    if (typeof userAnswer === 'object' && userAnswer !== null && !Array.isArray(userAnswer)) {
      ansMap = userAnswer;
    } else {
      try {
        ansMap = JSON.parse(String(userAnswer || '{}'));
      } catch {
        ansMap = {};
      }
    }

    if (correctPairs.length > 0) {
      let matches = 0;
      correctPairs.forEach(pair => {
        const expected = stripHtml(pair.a);
        const actual = stripHtml(ansMap[pair.q]);
        if (expected && expected === actual) matches++;
      });

      pointEarned = (matches / correctPairs.length) * weight;
      if (matches === correctPairs.length) status = 'BENAR';
      else if (matches > 0) status = 'BENAR SEBAGIAN';
      else status = 'SALAH';
    } else {
      pointEarned = 0;
      status = 'SALAH';
    }
  }

  // ============================================================
  // E. ESAI (URAIAN)
  // Menunggu penilaian manual dari guru. Jika guru menginput nilai,
  // didistribusikan proporsional ke bobot soal esai.
  // ============================================================
  else if (type === 'Esai') {
    if (essayItemGrade && essayItemGrade.score !== null && essayItemGrade.score !== undefined && !isNaN(Number(essayItemGrade.score))) {
      pointEarned = Math.min(weight, Math.max(0, Number(essayItemGrade.score)));
      status = 'DINILAI';
      statusPenilaianEsai = essayItemGrade.status || 'TERDINILAI_AI';
      feedbackAi = essayItemGrade.feedbackAi;
    } else if (manualEssayScoreTotal !== undefined && manualEssayScoreTotal !== null && (totalEssayWeight || 0) > 0) {
      pointEarned = (weight / (totalEssayWeight || 1)) * manualEssayScoreTotal;
      status = 'DINILAI';
      statusPenilaianEsai = 'DINILAI_GURU';
    } else {
      pointEarned = 0;
      status = 'MENUNGGU KOREKSI';
      statusPenilaianEsai = essayItemGrade?.status || 'MENUNGGU_PENILAIAN';
      feedbackAi = essayItemGrade?.feedbackAi;
    }
  }

  // Formatting display text for report
  let displayAnswer = '-';
  if (userAnswer !== undefined && userAnswer !== null && userAnswer !== '') {
    if (Array.isArray(userAnswer)) {
      displayAnswer = userAnswer.join(', ');
    } else if (typeof userAnswer === 'object') {
      displayAnswer = Object.entries(userAnswer).map(([k, v]) => `${k} → ${v}`).join(' | ');
    } else {
      displayAnswer = String(userAnswer);
    }
  }

  let displayKey = String(rawKey || '-');
  if (type === 'JODOH' && pairs && pairs.length > 0) {
    displayKey = pairs.map(p => `${p.q} → ${p.a}`).join(' | ');
  } else if (type === 'BS') {
    try {
      const obj = typeof rawKey === 'string' && rawKey.trim().startsWith('{') ? JSON.parse(rawKey) : rawKey;
      if (obj && typeof obj === 'object') {
        displayKey = Object.entries(obj).map(([k, v]) => `${Number(k) + 1}. ${v}`).join(', ');
      }
    } catch {}
  } else if (type === 'Esai') {
    displayKey = q.contohJawabanIdeal || (rawKey ? String(rawKey) : '(Rubrik Penilaian)');
  }

  return {
    no: idx + 1,
    id: qId,
    type,
    question: q.PERTANYAAN || '',
    studentAns: displayAnswer,
    rawStudentAns: userAnswer,
    key: displayKey,
    status,
    point: Number(pointEarned.toFixed(2)),
    weight,
    pairs,
    pembahasan: q.pembahasan,
    idealAnswer: q.contohJawabanIdeal,
    rubric: q.rubrikPenilaian,
    feedbackAi,
    statusPenilaianEsai
  };
}

/**
 * Evaluasi seluruh ujian siswa sekaligus dan hitung skor akhir 0 - 100
 */
export function calculateExamScore(
  questions: PenugasanSoalItem[],
  userAnswers: Record<string, any>,
  manualEssayScoreTotal?: number | null,
  perQuestionEssayGrades?: Record<string, EssayScoreOverrideItem>
): ExamEvaluationSummary {
  if (!questions || questions.length === 0) {
    return {
      success: false,
      finalScore: 0,
      totalPoints: 0,
      maxPoints: 0,
      objectivePoints: 0,
      essayPoints: 0,
      hasPendingEssay: false,
      predicate: 'Belum Tuntas',
      predicateColor: 'rose',
      stats: { total: 0, correct: 0, partial: 0, wrong: 0, essayCount: 0 },
      details: []
    };
  }

  let totalEssayWeight = 0;
  let essayCount = 0;
  questions.forEach(q => {
    if (q.TIPE === 'Esai') {
      essayCount++;
      totalEssayWeight += Number(q.BOBOT) > 0 ? Number(q.BOBOT) : getDefaultWeightByType('Esai');
    }
  });

  let totalPoints = 0;
  let maxPoints = 0;
  let objectivePoints = 0;
  let essayPoints = 0;
  let correctCount = 0;
  let partialCount = 0;
  let wrongCount = 0;
  let pendingEssayCount = 0;
  let overallEssayStatus: EssayGradingStatus | undefined = undefined;

  const details: QuestionEvaluationResult[] = [];

  questions.forEach((q, idx) => {
    const qId = q.SOAL_ID || `Q-${idx + 1}`;
    const userAns = userAnswers[qId];
    const weight = Number(q.BOBOT) > 0 ? Number(q.BOBOT) : getDefaultWeightByType((q.TIPE as SoalType) || 'PG');
    maxPoints += weight;

    const essayOverride = perQuestionEssayGrades?.[qId] || null;
    const evaluated = evaluateSingleQuestion(q, idx, userAns, manualEssayScoreTotal, totalEssayWeight, essayOverride);
    details.push(evaluated);

    totalPoints += evaluated.point;

    if (q.TIPE === 'Esai') {
      essayPoints += evaluated.point;
      if (evaluated.status === 'MENUNGGU KOREKSI') {
        pendingEssayCount++;
      } else if (evaluated.statusPenilaianEsai) {
        overallEssayStatus = evaluated.statusPenilaianEsai;
      }
    } else {
      objectivePoints += evaluated.point;
    }

    if (evaluated.status === 'BENAR' || evaluated.status === 'DINILAI') correctCount++;
    else if (evaluated.status === 'BENAR SEBAGIAN') partialCount++;
    else if (evaluated.status === 'SALAH') wrongCount++;
  });

  const finalScore = maxPoints > 0 ? Math.round((totalPoints / maxPoints) * 100) : 0;
  const hasPendingEssay = essayCount > 0 && pendingEssayCount > 0;

  let predicate: 'Lulus / Tuntas' | 'Cukup' | 'Belum Tuntas' = 'Belum Tuntas';
  let predicateColor: 'emerald' | 'amber' | 'rose' = 'rose';

  if (finalScore >= 75) {
    predicate = 'Lulus / Tuntas';
    predicateColor = 'emerald';
  } else if (finalScore >= 60) {
    predicate = 'Cukup';
    predicateColor = 'amber';
  } else {
    predicate = 'Belum Tuntas';
    predicateColor = 'rose';
  }

  return {
    success: true,
    finalScore,
    totalPoints: Number(totalPoints.toFixed(2)),
    maxPoints,
    objectivePoints: Number(objectivePoints.toFixed(2)),
    essayPoints: Number(essayPoints.toFixed(2)),
    hasPendingEssay,
    statusPenilaianEsai: hasPendingEssay ? 'MENUNGGU_PENILAIAN' : overallEssayStatus,
    predicate,
    predicateColor,
    stats: {
      total: questions.length,
      correct: correctCount,
      partial: partialCount,
      wrong: wrongCount,
      essayCount
    },
    details
  };
}

/**
 * Validator Ketat Sebelum Paket Soal Diterbitkan (Publish Gate)
 * Memastikan tepat 20 soal, 5 tipe, bobot tepat 100, materi terverifikasi, tanpa duplikasi & tanpa gambar.
 */
export function validatePublishReadiness(
  questions: PenugasanSoalItem[],
  options?: { statusMateri?: string; skipCompositionStrict?: boolean }
): PublishValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: Record<SoalType, number> = {
    PG: 0,
    PG_KOMPLEKS: 0,
    BS: 0,
    JODOH: 0,
    Esai: 0
  };

  if (options?.statusMateri === 'MATERI_TIDAK_DAPAT_DIAKSES') {
    errors.push('Materi fileUrl tidak dapat diakses (MATERI_TIDAK_DAPAT_DIAKSES). Paket tidak boleh diterbitkan.');
  }

  if (!Array.isArray(questions) || questions.length === 0) {
    return {
      valid: false,
      canPublish: false,
      errors: ['Belum ada butir soal pada paket ini.'],
      warnings: [],
      counts,
      totalQuestions: 0,
      totalWeight: 0
    };
  }

  let totalWeight = 0;
  const seenStems = new Set<string>();

  questions.forEach((q, idx) => {
    const tipe: SoalType = (q.TIPE as SoalType) || 'PG';
    counts[tipe] = (counts[tipe] || 0) + 1;
    const w = Number(q.BOBOT) > 0 ? Number(q.BOBOT) : getDefaultWeightByType(tipe);
    totalWeight += w;

    const stem = stripHtml(q.PERTANYAAN || '');
    if (!stem || stem.length < 6) {
      errors.push(`Soal #${idx + 1}: Teks pertanyaan terlalu singkat atau kosong.`);
    } else if (seenStems.has(stem)) {
      errors.push(`Soal #${idx + 1}: Terdeteksi pertanyaan duplikat / sama persis dengan soal lain.`);
    } else {
      seenStems.add(stem);
    }

    // Strict text-only enforcement
    const rawQ = String(q.PERTANYAAN || '');
    if ((q.GAMBAR_URL && String(q.GAMBAR_URL).trim() !== '') || /<img\b|lh3\.googleusercontent\.com/i.test(rawQ)) {
      errors.push(`Soal #${idx + 1}: Mengandung gambar atau URL gambar (wajib teks murni tanpa gambar).`);
    }

    if (tipe === 'PG') {
      const opts = getOptionsArray(q);
      if (opts.length < 4) errors.push(`Soal #${idx + 1} (PG): Minimal 4 opsi jawaban.`);
      if (!String(q.CorrectAnswer || '').trim()) errors.push(`Soal #${idx + 1} (PG): Kunci jawaban belum diisi.`);
    } else if (tipe === 'PG_KOMPLEKS') {
      const opts = getOptionsArray(q);
      const keys = parseJsonSafe<any[]>(q.CorrectAnswer, []);
      if (opts.length < 4) errors.push(`Soal #${idx + 1} (PG Kompleks): Minimal 4 opsi jawaban.`);
      if (!Array.isArray(keys) || keys.length < 2) errors.push(`Soal #${idx + 1} (PG Kompleks): Minimal harus ada 2 kunci jawaban benar.`);
    } else if (tipe === 'BS') {
      if (!String(q.CorrectAnswer || '').trim()) errors.push(`Soal #${idx + 1} (Benar/Salah): Kunci jawaban belum diisi.`);
    } else if (tipe === 'JODOH') {
      const pairs = getOptionsArray(q);
      if (!Array.isArray(pairs) || pairs.length < STANDARD_20_SOAL_COMPOSITION.JODOH.minPairs) {
        errors.push(`Soal #${idx + 1} (Menjodohkan): Minimal harus memiliki ${STANDARD_20_SOAL_COMPOSITION.JODOH.minPairs} pasangan.`);
      }
    } else if (tipe === 'Esai') {
      if (!String(q.contohJawabanIdeal || q.CorrectAnswer || '').trim()) {
        errors.push(`Soal #${idx + 1} (Esai): Contoh jawaban ideal / kunci esai belum diisi.`);
      }
      if (!String(q.rubrikPenilaian || '').trim()) {
        warnings.push(`Soal #${idx + 1} (Esai): Rubrik penilaian disarankan diisi agar penilaian AI semakin presisi.`);
      }
    }
  });

  if (!options?.skipCompositionStrict) {
    if (questions.length !== STANDARD_20_SOAL_COMPOSITION.totalCount) {
      errors.push(`Jumlah soal harus tepat ${STANDARD_20_SOAL_COMPOSITION.totalCount} (saat ini: ${questions.length}).`);
    }
    if (counts.PG !== STANDARD_20_SOAL_COMPOSITION.PG.count) errors.push(`Jumlah PG harus tepat ${STANDARD_20_SOAL_COMPOSITION.PG.count} (saat ini: ${counts.PG}).`);
    if (counts.PG_KOMPLEKS !== STANDARD_20_SOAL_COMPOSITION.PG_KOMPLEKS.count) errors.push(`Jumlah PG Kompleks harus tepat ${STANDARD_20_SOAL_COMPOSITION.PG_KOMPLEKS.count} (saat ini: ${counts.PG_KOMPLEKS}).`);
    if (counts.BS !== STANDARD_20_SOAL_COMPOSITION.BS.count) errors.push(`Jumlah Benar/Salah harus tepat ${STANDARD_20_SOAL_COMPOSITION.BS.count} (saat ini: ${counts.BS}).`);
    if (counts.JODOH !== STANDARD_20_SOAL_COMPOSITION.JODOH.count) errors.push(`Jumlah Menjodohkan harus tepat ${STANDARD_20_SOAL_COMPOSITION.JODOH.count} (saat ini: ${counts.JODOH}).`);
    if (counts.Esai !== STANDARD_20_SOAL_COMPOSITION.Esai.count) errors.push(`Jumlah Esai harus tepat ${STANDARD_20_SOAL_COMPOSITION.Esai.count} (saat ini: ${counts.Esai}).`);
    if (Math.round(totalWeight) !== STANDARD_20_SOAL_COMPOSITION.totalWeight) {
      errors.push(`Total bobot nilai harus tepat ${STANDARD_20_SOAL_COMPOSITION.totalWeight} (saat ini: ${totalWeight}).`);
    }
  }

  return {
    valid: errors.length === 0,
    canPublish: errors.length === 0,
    errors,
    warnings,
    counts,
    totalQuestions: questions.length,
    totalWeight
  };
}

/**
 * Parser Input Batch Soal (Copy-Paste Text)
 * Diambil langsung dari implementasi showBatchForm() & parseBatchText() di Code.gs
 */
export function parseBatchInputText(rawText: string, defaultExamId = 'TGS-AUTO-001'): {
  results: PenugasanSoalItem[];
  errors: string[];
} {
  const results: PenugasanSoalItem[] = [];
  const errors: string[] = [];
  const blocks = rawText.trim().split(/\n\s*\n/);

  blocks.forEach((block, blockIdx) => {
    const lines = block.trim().split('\n').map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length === 0) return;

    let questionText = '';
    const options: string[] = [];
    let answerLetter = '';
    const optionMap: Record<string, string> = {};

    lines.forEach(line => {
      if (/^(jawaban|kunci|answer|jawab)\s*:/i.test(line)) {
        const match = line.match(/:\s*([A-Ea-e])/);
        if (match) answerLetter = match[1].toUpperCase();
        return;
      }
      const optMatch = line.match(/^([A-Ea-e])[.)]\s+(.+)/);
      if (optMatch) {
        const letter = optMatch[1].toUpperCase();
        const text = optMatch[2].trim();
        optionMap[letter] = text;
        options.push(text);
        return;
      }
      const numMatch = line.match(/^(?:No\.?\s*)?\d+[.)]\s+(.+)/);
      if (numMatch) {
        questionText = numMatch[1].trim();
        return;
      }
      if (questionText && options.length === 0) {
        questionText += '\n' + line;
      }
    });

    if (!questionText) {
      errors.push(`Blok ${blockIdx + 1}: Teks pertanyaan tidak ditemukan.`);
      return;
    }
    if (options.length < 2) {
      errors.push(`Blok ${blockIdx + 1}: Pilihan jawaban kurang (minimal 2). Soal: "${questionText.substring(0, 40)}..."`);
      return;
    }

    let correctText = '';
    if (answerLetter && optionMap[answerLetter]) {
      correctText = optionMap[answerLetter];
    } else if (answerLetter) {
      errors.push(`Blok ${blockIdx + 1}: Huruf kunci "${answerLetter}" tidak ada di opsi.`);
      return;
    }

    results.push({
      SOAL_ID: `Q-BATCH-${Date.now().toString().slice(-4)}-${blockIdx + 1}`,
      MAPEL_ID: defaultExamId,
      TIPE: 'PG',
      PERTANYAAN: questionText,
      GAMBAR_URL: '',
      Options: JSON.stringify(options),
      CorrectAnswer: correctText,
      IsRequired: 'TRUE',
      BOBOT: 5,
      MAPEL: 'Umum',
      temaModul: 'Batch Soal',
      subKe: 1,
      kodeSubTugas: `BTCH-${blockIdx + 1}`,
      topikSubTugas: questionText.substring(0, 30),
      KELAS: '4'
    });
  });

  return { results, errors };
}

/**
 * Buat dan unduh file template Excel 15 kolom persis seperti gambar yang diberikan pengguna
 */
export function downloadExcelTemplateSoal15Kolom(sampleData: any[] = []): void {
  const exportRows = (Array.isArray(sampleData) ? sampleData : []).map(s => ({
    'SOAL_ID': s.SOAL_ID,
    'MAPEL_ID': s.MAPEL_ID,
    'TIPE': s.TIPE,
    'PERTANYAAN': s.PERTANYAAN,
    'GAMBAR_URL': s.GAMBAR_URL || '',
    'Options': typeof s.Options === 'string' ? s.Options : JSON.stringify(s.Options),
    'CorrectAnswer': s.CorrectAnswer,
    'IsRequired': s.IsRequired ? 'TRUE' : 'FALSE',
    'BOBOT': s.BOBOT || 5,
    'MAPEL': s.MAPEL || '',
    'tema Modul': s.temaModul || '',
    'sub Ke': s.subKe || 1,
    'kode Sub Tugas': s.kodeSubTugas || '',
    'topik Sub Tugas': s.topikSubTugas || '',
    'KELAS': s.KELAS || '4'
  }));

  const ws = exportRows.length > 0
    ? XLSX.utils.json_to_sheet(exportRows, { header: SOAL_SPREADSHEET_COLUMNS })
    : XLSX.utils.aoa_to_sheet([SOAL_SPREADSHEET_COLUMNS]);
  // Atur lebar kolom
  ws['!cols'] = [
    { wch: 14 }, // SOAL_ID
    { wch: 16 }, // MAPEL_ID
    { wch: 14 }, // TIPE
    { wch: 45 }, // PERTANYAAN
    { wch: 20 }, // GAMBAR_URL
    { wch: 45 }, // Options
    { wch: 30 }, // CorrectAnswer
    { wch: 12 }, // IsRequired
    { wch: 10 }, // BOBOT
    { wch: 18 }, // MAPEL
    { wch: 20 }, // tema Modul
    { wch: 10 }, // sub Ke
    { wch: 18 }, // kode Sub Tugas
    { wch: 22 }, // topik Sub Tugas
    { wch: 10 }, // KELAS
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BANK_SOAL');
  XLSX.writeFile(wb, `Template_Soal_Penugasan_15_Kolom_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Unduh Laporan Rekap Nilai Ujian Siswa ke Excel (.xlsx) dengan formula dan layout rapi
 */
export function exportExamResultToExcel(
  summary: ExamEvaluationSummary,
  examTitle: string,
  studentName: string,
  studentId: string
): void {
  const datePrinted = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });

  const headerRows = [
    ['LAPORAN HASIL PENUGASAN & EVALUASI BELAJAR SISWA'],
    ['Sistem Informasi Akademik ERP Rombel KTCT'],
    [''],
    ['Nama Siswa', `: ${studentName}`, '', '', 'Mata Pelajaran / Tugas', `: ${examTitle}`],
    ['ID Peserta / NISN', `: ${studentId}`, '', '', 'Tanggal Evaluasi', `: ${datePrinted}`],
    ['Skor Akhir', `: ${summary.finalScore} / 100 (${summary.predicate})`, '', '', 'Status', `: ${summary.hasPendingEssay ? 'Sebagian Menunggu Koreksi Guru' : 'Selesai Dinilai'}`],
    [''],
    ['NO', 'TIPE SOAL', 'PERTANYAAN', 'JAWABAN SISWA', 'KUNCI JAWABAN', 'STATUS', 'POIN / BOBOT']
  ];

  const tableRows = summary.details.map(d => [
    d.no,
    d.type,
    stripHtml(d.question),
    d.studentAns,
    d.key,
    d.status,
    `${d.point} / ${d.weight}`
  ]);

  const footerRows = [
    [''],
    ['', '', '', '', '', 'POIN OBJEKTIF (PG/BS/JODOH)', summary.objectivePoints],
    ['', '', '', '', '', 'POIN ESAI (KOREKSI GURU)', summary.hasPendingEssay ? 'Menunggu' : summary.essayPoints],
    ['', '', '', '', '', 'TOTAL POIN DIPEROLEH', summary.totalPoints],
    ['', '', '', '', '', 'TOTAL BOBOT MAKSIMAL', summary.maxPoints],
    ['', '', '', '', '', 'SKOR AKHIR (SKALA 100)', summary.finalScore],
    [''],
    ['', 'Mengetahui,', '', '', '', `Dicetak pada: ${datePrinted}`, ''],
    ['', 'Orang Tua / Wali Siswa', '', '', '', 'Guru Mata Pelajaran', ''],
    [''],
    [''],
    ['', '( ................................ )', '', '', '', '( ................................ )', '']
  ];

  const allRows = [...headerRows, ...tableRows, ...footerRows];
  const ws = XLSX.utils.aoa_to_sheet(allRows);

  ws['!cols'] = [
    { wch: 6 },
    { wch: 15 },
    { wch: 45 },
    { wch: 30 },
    { wch: 30 },
    { wch: 20 },
    { wch: 15 }
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Hasil_Ujian');
  const cleanName = studentName.replace(/[^a-zA-Z0-9]/g, '_');
  XLSX.writeFile(wb, `Hasil_Ujian_${cleanName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

/**
 * Konversi serbaguna dari format soal apa pun (soalGenerator, cbt_bank_soal, spreadsheet)
 * menjadi objek standar PenugasanSoalItem 15 kolom
 */
export function normalizeAnyQuestionToPenugasanItem(
  raw: any,
  index: number,
  defaultExamId = ''
): PenugasanSoalItem {
  if (!raw) {
    return {
      SOAL_ID: `Q-${String(index + 1).padStart(6, '0')}`,
      MAPEL_ID: defaultExamId,
      TIPE: 'PG',
      PERTANYAAN: '',
      GAMBAR_URL: '',
      Options: '[]',
      CorrectAnswer: '',
      IsRequired: 'TRUE',
      BOBOT: 0,
      MAPEL: '',
      temaModul: '',
      subKe: 1,
      kodeSubTugas: '',
      topikSubTugas: '',
      KELAS: ''
    };
  }

  // 1. SOAL_ID
  const soalId = String(raw.SOAL_ID || raw.id || raw.QuestionID || `Q-${String(index + 1).padStart(6, '0')}`).trim();
  
  // 2. MAPEL_ID
  const mapelId = String(raw.MAPEL_ID || raw.ExamID || raw.examId || raw.tugasId || defaultExamId).trim();

  // 3. TIPE
  let tipeRaw = String(raw.TIPE || raw.Type || raw.tipe || raw.type || 'PG').trim().toUpperCase();
  let tipe: SoalType = 'PG';
  if (tipeRaw === 'PG_KOMPLEKS' || tipeRaw === 'PG KOMPLEKS' || tipeRaw === 'COMPLEX_PG') tipe = 'PG_KOMPLEKS';
  else if (tipeRaw === 'BS' || tipeRaw === 'BENAR SALAH' || tipeRaw === 'BENAR_SALAH' || tipeRaw === 'TRUE_FALSE') tipe = 'BS';
  else if (tipeRaw === 'JODOH' || tipeRaw === 'MATCHING' || tipeRaw === 'MENJODOHKAN') tipe = 'JODOH';
  else if (tipeRaw === 'ESAI' || tipeRaw === 'ESSAY' || tipeRaw === 'URAIAN' || tipeRaw === 'ISIAN' || tipeRaw === 'ISIAN_SINGKAT' || tipeRaw === 'ISIAN SINGKAT') tipe = 'Esai';
  else tipe = 'PG';

  // 4. PERTANYAAN
  const pertanyaan = stripQuestionTopicPrefix(String(raw.PERTANYAAN || raw.Content || raw.pertanyaan || raw.soal || raw.question || '').trim());

  // 5. GAMBAR_URL
  const gambarUrl = String(raw.GAMBAR_URL || raw.ImageURL || raw.gambar || raw.gambarUrl || raw.LinkGambar || raw.image || '').trim();

  // 6. Options
  let options = raw.Options !== undefined ? raw.Options : (raw.options !== undefined ? raw.options : raw.opsi);
  if (options && typeof options === 'object' && !Array.isArray(options) && (options.a || options.A)) {
    // Jika opsi format {a: "...", b: "...", c: "...", d: "...", e: "..."}
    const arr = [options.a || options.A, options.b || options.B, options.c || options.C, options.d || options.D, options.e || options.E].filter(Boolean);
    options = JSON.stringify(arr);
  } else if (Array.isArray(options)) {
    options = JSON.stringify(options);
  } else if (typeof options !== 'string') {
    options = '[]';
  }

  // 7. CorrectAnswer
  let correctAnswer = raw.CorrectAnswer !== undefined ? raw.CorrectAnswer : (raw.kunci !== undefined ? raw.kunci : (raw.kunciJawaban || raw.key || ''));
  if (typeof correctAnswer === 'object') {
    correctAnswer = JSON.stringify(correctAnswer);
  } else {
    correctAnswer = String(correctAnswer || '').trim();
  }

  // 8. IsRequired
  const reqRaw = raw.IsRequired !== undefined ? raw.IsRequired : raw.isRequired;
  const isRequired = (reqRaw === true || String(reqRaw).toUpperCase() === 'TRUE') ? 'TRUE' : 'FALSE';

  // 9. BOBOT
  const bobot = Number(raw.BOBOT || raw.bobot || raw.Point || raw.point || 5) || 5;

  return {
    SOAL_ID: soalId,
    MAPEL_ID: mapelId,
    TIPE: tipe,
    PERTANYAAN: pertanyaan,
    GAMBAR_URL: gambarUrl || undefined,
    Options: options,
    CorrectAnswer: correctAnswer,
    IsRequired: isRequired,
    BOBOT: bobot,
    MAPEL: raw.MAPEL || raw.mapel || raw.subject || '',
    temaModul: raw['tema Modul'] || raw.temaModul || raw.tema || '',
    subKe: raw['sub Ke'] || raw.subKe || 1,
    kodeSubTugas: raw['kode Sub Tugas'] || raw.kodeSubTugas || raw.kode || '',
    topikSubTugas: raw['topik Sub Tugas'] || raw.topikSubTugas || raw.topik || '',
    KELAS: String(raw.KELAS || raw.kelas || '4')
  };
}

