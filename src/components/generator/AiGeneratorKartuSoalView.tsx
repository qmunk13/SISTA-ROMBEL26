import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Sparkles,
  Play,
  Square,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  FileText,
  ExternalLink,
  Lock,
  Send,
  Search,
  Layers,
  Upload,
  Calendar,
  Eye,
  Printer,
  Copy,
  Download,
  FileCode,
  FileCheck2,
  Cpu,
  BookOpen,
  RotateCcw,
  Save,
  X,
  Check,
  FileSpreadsheet,
  History
} from 'lucide-react';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { useStore } from '../../store';
import { getAllClasses, normalizeClassName } from '../../lib/utils';
import { getMapelNamesForClass, matchSubjectLoose } from '../../lib/academicSubjects';
import { extractPdfText } from '../../utils/pdfExtractor';
import {
  parseBatchInputText,
  validatePublishReadiness,
  normalizeAnyQuestionToPenugasanItem,
  stripQuestionTopicPrefix
} from '../../utils/penugasanScoring';
import { saveBankPackageDirect } from '../../services/cbtQuestionDirectService';
import {
  generateSilabus20Soal,
  verifySilabusMaterial,
  hasExistingSubmissionsForTask,
  normalizeSemesterLabel,
  computeProportionalComposition,
  aggregateSemesterSilabusTopics,
  generateCbtSemesterSoal,
  isBankSoalProtected,
  type TopicVerificationStatus,
  type CbtSemesterGenerateResult
} from '../../services/aiPenugasanService';
import { type SoalPilihanGanda } from '../../data/soalGenerator';
import { PenugasanSoalItem, SilabusBatchProgressItem } from '../../types/penugasanSoal';
import { getMasterTahunAjaranDropdown, getMasterSemesterDropdown } from '../../utils/masterDropdowns';
import { generateQuestionsFromMateriText, shuffleOptionsAndSetKey } from '../../utils/pdfQuestionGenerator';

export interface UnifiedGeneratorProps {
  existingTugasList?: any[];
  onTasksUpdated?: (nextTugasList: any[], newQuestions: PenugasanSoalItem[]) => void;
  onOpenPreview?: (task: any) => void;
  mode?: 'penugasan' | 'cbt';
  onNavigateToBankSoal?: () => void;
  onNavigateToCreateExam?: (packet: any) => void;
}

interface KisiKisiItem {
  no: number;
  cp: string;
  materi: string;
  indikator: string;
  level: string;
  bentuk: string;
  kesukaran: string;
}

interface KartuSoalItem {
  no: number;
  bentuk: 'Pilihan Ganda' | 'Isian Singkat' | 'Uraian / Esai' | string;
  level: string;
  kesukaran: string;
  cp: string;
  materi: string;
  indikator: string;
  stimulus?: string;
  pertanyaan: string;
  opsi: Record<string, string> | null;
  kunci: string;
  pedomanSkor: string;
}

interface RubrikUraianItem {
  no: number;
  indikator: string;
  kriteria: {
    sangatBaik: string;
    baik: string;
    cukup: string;
    kurang: string;
  };
  skorMaks: number;
}

interface Tahap1Data {
  kisiKisi: KisiKisiItem[];
  kartuSoal: KartuSoalItem[];
  rekapitulasi: {
    kunciPG: { no: number; kunci: string; skorMaks: number }[];
    kunciIsian: { no: number; kunci: string; variasi: string; skorMaks: number }[];
    rubrikUraian: RubrikUraianItem[];
    rumusNilai: string;
    kktp: { interval: string; kategori: string; intervensi: string }[];
  };
}

interface AssessmentMeta {
  sekolah: string;
  alamatSekolah: string;
  teleponSekolah: string;
  kabupaten: string;
  kepalaSekolah: string;
  nipKepala: string;
  mapel: string;
  jenjang: string;
  kelas: string;
  fase: string;
  kurikulum: string;
  jenisAsesmen: string;
  waktu: string;
  totalSoal: number;
  kognitif: string;
  countPG: number;
  countPgKompleks: number;
  countBS: number;
  countJodoh: number;
  countIsian: number;
  countUraian: number;
  opsiKeys: string[];
  cp: string;
  catatan: string;
  ta: string;
  tanggal: string;
  guru: string;
  nipGuru: string;
}

type SourceMode = 'manual' | 'pdf' | 'silabus' | 'batch';
type DocTabType = 'tahap1_preview' | 'doc1_naskah' | 'doc2_ljs' | 'doc3_kunci';
type PaperSizeType = 'A4' | 'F4';
type ExcelFormatType = 'topik' | 'semester';

interface RiwayatGeneratorRow {
  WAKTU: string;
  JENIS: string;
  JENJANG: string;
  KELAS: string;
  SEMESTER: string;
  MAPEL: string;
  JUMLAH: number;
  STATUS: string;
  CATATAN: string;
}

function normalizeGradeToken(raw: any): string {
  const s = String(raw || '').replace(/^kelas\s*/i, '').trim().toUpperCase();
  if (!s) return '';
  const numMatch = s.match(/\d+/);
  return numMatch ? numMatch[0] : s;
}

function normalizeJenjangToken(raw: any): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === 'SEMUA' || s === 'ALL') return '';
  if (s.includes('PAKET A') || /\bSD\b/.test(s) || /\bMI\b/.test(s) || s === 'A') return 'PAKET A';
  if (s.includes('PAKET B') || /\bSMP\b/.test(s) || /\bMTS\b/.test(s) || s === 'B') return 'PAKET B';
  if (s.includes('PAKET C') || /\bSMA\b/.test(s) || /\bSMK\b/.test(s) || /\bMA\b/.test(s) || s === 'C') return 'PAKET C';
  return s;
}

const ID_MONTH_MAP: Record<string, number> = {
  januari: 1, jan: 1,
  februari: 2, feb: 2, pebruari: 2,
  maret: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  agustus: 8, agu: 8, agt: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10,
  november: 11, nov: 11, nopember: 11,
  desember: 12, des: 12
};

function parseDateToIsoLocal(raw: any): string {
  const s = String(raw || '').trim();
  if (!s || s === '-') return '';
  const isoMatch = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const slashMatch = s.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if (slashMatch) {
    return `${slashMatch[3]}-${slashMatch[2].padStart(2, '0')}-${slashMatch[1].padStart(2, '0')}`;
  }
  const idMatch = s.toLowerCase().match(/(\d{1,2})\s+([a-z]+)\s+(\d{4})/);
  if (idMatch) {
    const mon = ID_MONTH_MAP[idMatch[2]];
    if (mon) {
      return `${idMatch[3]}-${String(mon).padStart(2, '0')}-${idMatch[1].padStart(2, '0')}`;
    }
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

function formatIndonesianDayDate(input: Date | string): string {
  let d: Date;
  if (input instanceof Date) {
    d = input;
  } else {
    const iso = parseDateToIsoLocal(input);
    if (iso) {
      const [y, m, day] = iso.split('-').map(Number);
      d = new Date(y, m - 1, day);
    } else {
      return String(input || '').trim();
    }
  }
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

function inferJenjangFromKelas(kelas: string): string {
  const num = parseInt(String(kelas).replace(/\D/g, ''), 10);
  if (!Number.isFinite(num)) return 'Paket A (SD / MI)';
  if (num <= 6) return 'Paket A (SD / MI)';
  if (num <= 9) return 'Paket B (SMP / MTs)';
  return 'Paket C (SMA / MA)';
}

function inferFaseFromKelas(kelas: string): string {
  const num = parseInt(String(kelas).replace(/\D/g, ''), 10);
  if (!Number.isFinite(num)) return 'Fase B';
  if (num <= 2) return 'Fase A';
  if (num <= 4) return 'Fase B';
  if (num <= 6) return 'Fase C';
  if (num <= 9) return 'Fase D';
  if (num === 10) return 'Fase E';
  return 'Fase F';
}

function getOpsiKeysForJenjang(jenjang: string, kelas: string): string[] {
  const upperJ = String(jenjang || '').toUpperCase();
  const num = parseInt(String(kelas).replace(/\D/g, ''), 10);
  if (upperJ.includes('SMA') || upperJ.includes('SMK') || upperJ.includes('PAKET C') || (Number.isFinite(num) && num >= 10)) {
    return ['A', 'B', 'C', 'D', 'E'];
  }
  return ['A', 'B', 'C', 'D'];
}

function convertErpSoalListToTahap1(
  soalList: PenugasanSoalItem[],
  meta: AssessmentMeta
): Tahap1Data {
  const kisiKisi: KisiKisiItem[] = [];
  const kartuSoal: KartuSoalItem[] = [];
  const kunciPG: { no: number; kunci: string; skorMaks: number }[] = [];
  const kunciIsian: { no: number; kunci: string; variasi: string; skorMaks: number }[] = [];
  const rubrikUraian: RubrikUraianItem[] = [];

  soalList.forEach((s, idx) => {
    const no = idx + 1;
    const rawTipe = String(s.TIPE || 'PG').toUpperCase();
    const isEsai = rawTipe === 'ESAI';
    const isIsian = rawTipe === 'ISIAN' || rawTipe === 'ISIAN_SINGKAT';
    const isPgKompleks = rawTipe === 'PG_KOMPLEKS';
    const isBS = rawTipe === 'BS';
    const isJodoh = rawTipe === 'JODOH';
    const isPG = rawTipe === 'PG' || isPgKompleks;

    const materi = String(s.topikSubTugas || s.temaModul || meta.mapel || 'Materi Pokok').trim();
    const bobot = Number(s.BOBOT || s.POIN || (isEsai ? 15 : 3)) || 1;
    const kesukaran = String(s.KESULITAN || (isEsai ? 'Sukar' : idx % 3 === 0 ? 'Sedang' : 'Mudah'));
    const level = isEsai ? 'L3 / C5 (Analisis & Evaluasi)' : isPgKompleks || isJodoh || isBS ? 'L2 / C3 (Penerapan)' : 'L1 / C2 (Pemahaman)';

    let bentukLabel = 'Pilihan Ganda';
    if (isEsai) bentukLabel = 'Uraian / Esai';
    else if (isIsian) bentukLabel = 'Isian Singkat';
    else if (isPgKompleks) bentukLabel = 'PG Kompleks';
    else if (isBS) bentukLabel = 'Benar / Salah';
    else if (isJodoh) bentukLabel = 'Menjodohkan';

    let opsiMap: Record<string, string> | null = null;
    let kunciStr = Array.isArray(s.CorrectAnswer)
      ? s.CorrectAnswer.join(', ')
      : String(s.CorrectAnswer || s.KUNCI || '').trim();

    if (isPG) {
      let arr: string[] = [];
      if (Array.isArray(s.Options)) {
        arr = s.Options.map((o: any) => (typeof o === 'string' ? o : JSON.stringify(o)));
      } else if (typeof s.Options === 'string' && s.Options.trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(s.Options);
          if (Array.isArray(parsed)) arr = parsed.map((o: any) => (typeof o === 'string' ? o : JSON.stringify(o)));
        } catch {
          arr = [];
        }
      }
      if (arr.length === 0) {
        arr = [s.OPSI_A, s.OPSI_B, s.OPSI_C, s.OPSI_D, s.OPSI_E].filter(Boolean) as string[];
      }
      const keys = meta.opsiKeys;
      opsiMap = {};
      arr.forEach((val, oIdx) => {
        if (keys[oIdx]) {
          opsiMap![keys[oIdx]] = val;
        } else {
          opsiMap![String.fromCharCode(65 + oIdx)] = val;
        }
      });

      if (isPgKompleks) {
        let ansItems: string[] = [];
        if (Array.isArray(s.CorrectAnswer)) {
          ansItems = s.CorrectAnswer.map((x: any) => String(x).trim());
        } else {
          const trimmed = kunciStr.trim();
          if (trimmed.startsWith('[')) {
            try {
              const parsedAns = JSON.parse(trimmed);
              if (Array.isArray(parsedAns)) ansItems = parsedAns.map((x: any) => String(x).trim());
            } catch {
              ansItems = trimmed.split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
            }
          } else {
            ansItems = trimmed.split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
          }
        }
        const mappedLetters = ansItems.map((ans) => {
          const found = Object.entries(opsiMap || {}).find(
            ([k, v]) => k.toUpperCase() === ans.toUpperCase() || v.trim().toLowerCase() === ans.toLowerCase()
          );
          return found ? found[0] : ans;
        });
        if (mappedLetters.length > 0) kunciStr = mappedLetters.join(', ');
      } else {
        const matchedEntry = Object.entries(opsiMap).find(([, v]) => v.trim().toLowerCase() === kunciStr.toLowerCase());
        if (matchedEntry) kunciStr = matchedEntry[0];
      }
    } else if (isBS) {
      let arr: string[] = [];
      try {
        const parsed = typeof s.Options === 'string' ? JSON.parse(s.Options) : s.Options;
        if (Array.isArray(parsed)) arr = parsed.map(String);
      } catch {}
      opsiMap = arr.length > 0
        ? arr.reduce((acc: Record<string, string>, val, i) => {
            acc[String.fromCharCode(65 + i)] = val;
            return acc;
          }, {})
        : { A: 'Benar', B: 'Salah' };
    } else if (isJodoh) {
      try {
        const pairs = typeof s.Options === 'string' ? JSON.parse(s.Options) : s.Options;
        if (Array.isArray(pairs) && pairs.length > 0) {
          opsiMap = {};
          const keyPairs: string[] = [];
          pairs.forEach((p: any, pIdx: number) => {
            const numKey = String(pIdx + 1);
            const qText = String(p?.q ?? p?.premis ?? p ?? '').trim();
            const aText = String(p?.a ?? p?.pasangan ?? '').trim();
            opsiMap![numKey] = aText ? `${qText} ↔ ${aText}` : qText;
            if (aText) keyPairs.push(`${numKey}-${String.fromCharCode(65 + pIdx)} (${aText})`);
          });
          if (!kunciStr || kunciStr.toLowerCase() === 'auto-check') {
            kunciStr = keyPairs.join('; ');
          }
        }
      } catch {}
    }

    const finalQuestion = stripQuestionTopicPrefix(String(s.PERTANYAAN || ''));

    kisiKisi.push({
      no,
      cp: meta.cp || materi,
      materi,
      indikator: `Peserta didik mampu memahami dan menyelesaikan soal terkait ${materi}.`,
      level,
      bentuk: bentukLabel,
      kesukaran
    });

    kartuSoal.push({
      no,
      bentuk: bentukLabel,
      level,
      kesukaran,
      cp: meta.cp || materi,
      materi,
      indikator: `Peserta didik mampu menyelesaikan indikator materi ${materi}.`,
      pertanyaan: finalQuestion,
      opsi: opsiMap,
      kunci: kunciStr || '-',
      pedomanSkor: isEsai
        ? String(s.rubrikPenilaian || `Skor Maksimal ${bobot}`)
        : `Jawaban benar mendapat skor ${bobot}`
    });

    if (bentukLabel === 'Pilihan Ganda' || bentukLabel === 'PG Kompleks' || bentukLabel === 'Benar / Salah') {
      kunciPG.push({ no, kunci: kunciStr || 'A', skorMaks: bobot });
    } else if (bentukLabel === 'Isian Singkat' || bentukLabel === 'Menjodohkan') {
      kunciIsian.push({
        no,
        kunci: kunciStr || '-',
        variasi: bentukLabel === 'Menjodohkan' ? 'Pasangan konsep tepat' : 'Jawaban kontekstual setara',
        skorMaks: bobot
      });
    } else {
      rubrikUraian.push({
        no,
        indikator: `Pemahaman & analisis ${materi}`,
        kriteria: {
          sangatBaik: String(s.contohJawabanIdeal || 'Menjawab lengkap, logis, dan tepat sesuai materi.'),
          baik: 'Menjawab tepat namun penjelasan masih ringkas.',
          cukup: 'Menjawab sebagian konsep dengan argumen dasar.',
          kurang: 'Jawaban kurang relevan atau tidak lengkap.'
        },
        skorMaks: bobot
      });
    }
  });

  return {
    kisiKisi,
    kartuSoal,
    rekapitulasi: {
      kunciPG,
      kunciIsian,
      rubrikUraian,
      rumusNilai: 'Nilai Akhir = (Total Skor Perolehan / Total Skor Maksimal) x 100',
      kktp: [
        { interval: '0 - 69', kategori: 'Perlu Bimbingan', intervensi: 'Remedial pada seluruh indikator yang belum tuntas.' },
        { interval: '70 - 79', kategori: 'Cukup', intervensi: 'Remedial terarah melalui latihan terbimbing.' },
        { interval: '80 - 89', kategori: 'Baik', intervensi: 'Penguatan konsep dan latihan HOTS mandiri.' },
        { interval: '90 - 100', kategori: 'Sangat Baik', intervensi: 'Program pengayaan materi kontekstual.' }
      ]
    }
  };
}

function sanitizeHeuristicText(raw: string): string {
  return stripQuestionTopicPrefix(
    String(raw || '')
      .replace(/\[Dokumen\s*\d+\s*Halaman\s*\d+\]/gi, ' ')
      .replace(/---\s*Halaman\s*\d+(?:\s*dari\s*\d+)?\s*---/gi, ' ')
      .replace(/\bMODUL\s+TEM[A]?\s*\d+[^\n]*/gi, ' ')
      .replace(/Modul\s+Dinamis\s*:[^\n]*/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function generateHeuristicTahap1(meta: AssessmentMeta, pdfContext: string): Tahap1Data {
  const kisiKisi: KisiKisiItem[] = [];
  const kartuSoal: KartuSoalItem[] = [];
  const kunciPG: { no: number; kunci: string; skorMaks: number }[] = [];
  const kunciIsian: { no: number; kunci: string; variasi: string; skorMaks: number }[] = [];
  const rubrikUraian: RubrikUraianItem[] = [];

  let currentNo = 1;
  const opsiKeys = meta.opsiKeys && meta.opsiKeys.length >= 4 ? meta.opsiKeys : ['A', 'B', 'C', 'D'];
  const isSMA = opsiKeys.length >= 5;
  const cpShort = meta.cp ? (meta.cp.length > 70 ? meta.cp.slice(0, 70) + '...' : meta.cp) : `Materi Pokok ${meta.mapel}`;

  const cleanPdfText = sanitizeHeuristicText(pdfContext);
  const totalPoolNeed = Math.max(meta.countPG + meta.countPgKompleks, 5);
  const pdfPool: SoalPilihanGanda[] =
    cleanPdfText.length >= 80
      ? generateQuestionsFromMateriText({
          materiText: pdfContext,
          mapel: meta.mapel || 'Mata Pelajaran',
          topik: meta.cp || meta.mapel || 'Materi Pokok',
          kelas: meta.kelas || '4',
          jumlahSoal: totalPoolNeed
        }).soalList
      : [];

  if (meta.countPG > 0) {
    for (let i = 1; i <= meta.countPG; i++) {
      const no = currentNo++;
      const isHots = i % 3 === 0;
      const level = isHots ? 'L3 / C4 (Menganalisis)' : i % 2 === 0 ? 'L2 / C3 (Menerapkan)' : 'L1 / C2 (Memahami)';
      const kesukaran = isHots ? 'Sukar' : i % 2 === 0 ? 'Sedang' : 'Mudah';

      const tpl: SoalPilihanGanda | undefined = pdfPool[i - 1];

      const rawOpsiObj = tpl?.opsi || ({} as Record<string, string>);
      const letterOrder: ('a' | 'b' | 'c' | 'd' | 'e')[] = isSMA
        ? ['a', 'b', 'c', 'd', 'e']
        : ['a', 'b', 'c', 'd'];

      const rawKey = String(tpl?.kunci || 'a').trim().toLowerCase() as 'a' | 'b' | 'c' | 'd' | 'e';
      const rawCorrectText =
        rawOpsiObj[rawKey] ||
        rawOpsiObj.a ||
        `Pemahaman konsep pokok ${meta.mapel} (${cpShort}) yang tepat`;
      const rawDistractors = letterOrder
        .filter((k) => k !== rawKey)
        .map((k) => rawOpsiObj[k])
        .filter((v): v is string => Boolean(v && String(v).trim()));

      const shuffled = shuffleOptionsAndSetKey(rawCorrectText, rawDistractors, isSMA);
      const opsiObj: Record<string, string> = {};
      opsiKeys.forEach((upperK, idx) => {
        const lowerK = (['a', 'b', 'c', 'd', 'e'] as const)[idx];
        opsiObj[upperK] = (lowerK && shuffled.opsi[lowerK]) || `Pilihan konsep ${upperK} terkait ${meta.mapel}`;
      });
      const correctKey = shuffled.kunci.toUpperCase();

      const rawPertanyaan = String(tpl?.pertanyaan || '').trim();
      let cleanStimulus = '';
      let cleanQuestionText =
        rawPertanyaan || `Pernyataan manakah yang paling tepat sesuai dengan konsep ${meta.mapel} (${cpShort})?`;

      const quoteParts = rawPertanyaan.split('\n\n');
      if (quoteParts.length >= 3 && quoteParts[0].toLowerCase().includes('bacalah kutipan')) {
        cleanStimulus = sanitizeHeuristicText(quoteParts[1].replace(/^"|"$/g, ''));
        cleanQuestionText = sanitizeHeuristicText(quoteParts.slice(2).join(' '));
      } else {
        cleanQuestionText = sanitizeHeuristicText(cleanQuestionText);
      }

      kisiKisi.push({
        no,
        cp: cpShort,
        materi: `${meta.mapel} Unit ${i}`,
        indikator: `Peserta didik mampu mengidentifikasi dan menganalisis konsep pokok ${meta.mapel}.`,
        level,
        bentuk: 'Pilihan Ganda',
        kesukaran
      });

      kartuSoal.push({
        no,
        bentuk: 'Pilihan Ganda',
        level,
        kesukaran,
        cp: meta.cp || cpShort,
        materi: `Materi ${meta.mapel} Bagian ${i}`,
        indikator: `Peserta didik mampu menentukan jawaban tepat terkait ${cpShort}.`,
        stimulus: cleanStimulus || undefined,
        pertanyaan: cleanQuestionText,
        opsi: opsiObj,
        kunci: correctKey,
        pedomanSkor: 'Jawaban Benar = 1 | Salah / Kosong = 0'
      });

      kunciPG.push({ no, kunci: correctKey, skorMaks: 1 });
    }
  }

  for (let p = 1; p <= (meta.countPgKompleks || 0); p++) {
    const no = currentNo++;
    const opsiObj: Record<string, string> = {};
    opsiKeys.forEach((k, idx) => {
      opsiObj[k] =
        idx === 0
          ? `Prinsip utama konsep ${cpShort} yang berlaku secara kontekstual`
          : idx === 2
          ? `Penerapan tepat dari materi ${meta.mapel} (${cpShort}) dalam aktivitas sehari-hari`
          : `Pernyataan pengalih ${k} yang tidak sesuai kaidah ${meta.mapel}`;
    });
    const kunciKmp = opsiKeys.includes('C') ? 'A, C' : 'A, B';
    kisiKisi.push({
      no,
      cp: cpShort,
      materi: `Analisis Multi-Konsep ${meta.mapel}`,
      indikator: `Peserta didik mampu memilih lebih dari satu pernyataan benar terkait ${cpShort}.`,
      level: 'L2 / C4 (Analisis)',
      bentuk: 'PG Kompleks',
      kesukaran: 'Sedang'
    });
    kartuSoal.push({
      no,
      bentuk: 'PG Kompleks',
      level: 'L2 / C4 (Analisis)',
      kesukaran: 'Sedang',
      cp: meta.cp || cpShort,
      materi: `Multi-Konsep ${meta.mapel} #${p}`,
      indikator: `Peserta didik mampu mengidentifikasi lebih dari satu jawaban tepat pada materi ${cpShort}.`,
      pertanyaan: `Pilihlah dua pernyataan yang paling tepat mengenai "${cpShort}" pada mata pelajaran ${meta.mapel}!`,
      opsi: opsiObj,
      kunci: kunciKmp,
      pedomanSkor: 'Semua pilihan benar = 2 | Sebagian = 1 | Salah = 0'
    });
    kunciPG.push({ no, kunci: kunciKmp, skorMaks: 2 });
  }

  for (let b = 1; b <= (meta.countBS || 0); b++) {
    const no = currentNo++;
    const isTrue = b % 2 === 1;
    const kunciBS = isTrue ? 'Benar' : 'Salah';
    kisiKisi.push({
      no,
      cp: cpShort,
      materi: `Verifikasi Konsep ${meta.mapel}`,
      indikator: `Peserta didik mampu menilai kebenaran pernyataan terkait ${cpShort}.`,
      level: 'L1 / C2 (Pemahaman)',
      bentuk: 'Benar / Salah',
      kesukaran: 'Mudah'
    });
    kartuSoal.push({
      no,
      bentuk: 'Benar / Salah',
      level: 'L1 / C2 (Pemahaman)',
      kesukaran: 'Mudah',
      cp: meta.cp || cpShort,
      materi: `Evaluasi Pernyataan ${meta.mapel} #${b}`,
      indikator: `Peserta didik mampu membedakan pernyataan benar dan keliru tentang ${cpShort}.`,
      pertanyaan: isTrue
        ? `Pernyataan: Pemahaman terhadap materi "${cpShort}" membantu siswa menerapkan konsep ${meta.mapel} dengan benar.`
        : `Pernyataan: Konsep "${cpShort}" dalam ${meta.mapel} sama sekali tidak memiliki keterkaitan dengan penerapan praktis.`,
      opsi: { A: 'Benar', B: 'Salah' },
      kunci: kunciBS,
      pedomanSkor: 'Benar = 1 | Salah = 0'
    });
    kunciPG.push({ no, kunci: kunciBS, skorMaks: 1 });
  }

  for (let m = 1; m <= (meta.countJodoh || 0); m++) {
    const no = currentNo++;
    const pasanganOpsi = {
      '1': `Konsep Inti ${cpShort} ↔ Gagasan pokok pembelajaran ${meta.mapel}`,
      '2': `Penerapan Praktis ↔ Implementasi nyata dalam kehidupan`,
      '3': `Analisis Faktor ↔ Peninjauan sebab-akibat konsep`,
      '4': `Evaluasi Hasil ↔ Penilaian ketepatan solusi`
    };
    const kunciJdh = '1-A, 2-B, 3-C, 4-D';
    kisiKisi.push({
      no,
      cp: cpShort,
      materi: `Pemadanan Konsep ${meta.mapel}`,
      indikator: `Peserta didik mampu memasangkan konsep dan pengertian terkait ${cpShort}.`,
      level: 'L2 / C3 (Penerapan)',
      bentuk: 'Menjodohkan',
      kesukaran: 'Sedang'
    });
    kartuSoal.push({
      no,
      bentuk: 'Menjodohkan',
      level: 'L2 / C3 (Penerapan)',
      kesukaran: 'Sedang',
      cp: meta.cp || cpShort,
      materi: `Pasangan Konsep ${meta.mapel} #${m}`,
      indikator: `Peserta didik mampu mencocokkan premis dan jawaban pada topik ${cpShort}.`,
      pertanyaan: `Pasangkan pernyataan kolom kiri dengan jawaban yang sesuai pada topik "${cpShort}"!`,
      opsi: pasanganOpsi,
      kunci: kunciJdh,
      pedomanSkor: 'Setiap pasangan tepat bernilai 1 (Maksimal 4)'
    });
    kunciIsian.push({
      no,
      kunci: kunciJdh,
      variasi: 'Semua pasangan konsep cocok',
      skorMaks: 4
    });
  }

  for (let j = 1; j <= meta.countIsian; j++) {
    const no = currentNo++;
    kisiKisi.push({
      no,
      cp: cpShort,
      materi: `Istilah & Kaidah Kunci ${meta.mapel}`,
      indikator: `Peserta didik mampu menuliskan istilah atau konsep kunci pada materi ${cpShort}.`,
      level: 'L2 / C3 (Aplikasi)',
      bentuk: 'Isian Singkat',
      kesukaran: 'Sedang'
    });
    kartuSoal.push({
      no,
      bentuk: 'Isian Singkat',
      level: 'L2 / C3 (Aplikasi)',
      kesukaran: 'Sedang',
      cp: meta.cp || cpShort,
      materi: `Konsep Inti ${meta.mapel}`,
      indikator: `Peserta didik mampu melengkapi pernyataan terkait ${cpShort}.`,
      pertanyaan: `Konsep utama dalam pembelajaran ${meta.mapel} pada topik "${cpShort}" disebut ...`,
      opsi: null,
      kunci: `Prinsip Inti ${meta.mapel}`,
      pedomanSkor: 'Tepat = 2 | Mendekati = 1 | Salah = 0'
    });
    kunciIsian.push({
      no,
      kunci: `Prinsip Inti ${meta.mapel}`,
      variasi: 'Istilah padanan yang relevan sesuai konteks modul',
      skorMaks: 2
    });
  }

  for (let k = 1; k <= meta.countUraian; k++) {
    const no = currentNo++;
    kisiKisi.push({
      no,
      cp: cpShort,
      materi: `Analisis Masalah Kontekstual ${meta.mapel}`,
      indikator: `Peserta didik mampu menjelaskan dan memberikan solusi terkait studi kasus ${cpShort}.`,
      level: 'L3 / C5 (Evaluasi HOTS)',
      bentuk: 'Uraian / Esai',
      kesukaran: 'Sukar'
    });
    kartuSoal.push({
      no,
      bentuk: 'Uraian / Esai',
      level: 'L3 / C5 (Evaluasi HOTS)',
      kesukaran: 'Sukar',
      cp: meta.cp || cpShort,
      materi: `Penerapan & Analisis ${meta.mapel}`,
      indikator: `Peserta didik mampu menyusun argumentasi logis berdasarkan konsep ${meta.mapel}.`,
      stimulus: `Dalam konteks kehidupan sehari-hari, pemahaman konsep ${cpShort} sangat memengaruhi ketepatan pengambilan keputusan.`,
      pertanyaan: `Jelaskan 2 penerapan penting dari materi "${cpShort}" pada mata pelajaran ${meta.mapel} dan berikan alasannya!`,
      opsi: null,
      kunci: 'Uraian memuat 2 contoh penerapan konkret beserta penjelasan sebab-akibat yang logis.',
      pedomanSkor: 'Rubrik Analitik Skala 1 - 5 (Skor Maksimal 5)'
    });
    rubrikUraian.push({
      no,
      indikator: `Menjelaskan 2 penerapan dan alasan logis terkait ${cpShort}.`,
      kriteria: {
        sangatBaik: 'Menjelaskan 2 penerapan tepat dengan alasan logis dan komprehensif (Skor 5).',
        baik: 'Menjelaskan 2 penerapan tepat namun alasan masih singkat (Skor 4).',
        cukup: 'Hanya menjelaskan 1 penerapan dengan cukup jelas (Skor 2-3).',
        kurang: 'Jawaban kurang relevan atau tidak menyentuh inti soal (Skor 1).'
      },
      skorMaks: 5
    });
  }

  return {
    kisiKisi,
    kartuSoal,
    rekapitulasi: {
      kunciPG,
      kunciIsian,
      rubrikUraian,
      rumusNilai: 'Nilai Akhir = (Total Skor Perolehan / Total Skor Maksimal) x 100',
      kktp: [
        { interval: '0 - 69', kategori: 'Perlu Bimbingan', intervensi: 'Remedial penuh pada indikator yang belum tercapai.' },
        { interval: '70 - 79', kategori: 'Cukup', intervensi: 'Remedial terarah dengan latihan terbimbing.' },
        { interval: '80 - 89', kategori: 'Baik', intervensi: 'Penguatan materi konseptual dan soal penalaran.' },
        { interval: '90 - 100', kategori: 'Sangat Baik', intervensi: 'Program pengayaan materi lanjutan dan proyek.' }
      ]
    }
  };
}

export default function AiGeneratorKartuSoalView({
  existingTugasList = [],
  onTasksUpdated,
  onOpenPreview,
  mode = 'cbt',
  onNavigateToBankSoal,
  onNavigateToCreateExam
}: UnifiedGeneratorProps) {
  const { settings, user, students } = useStore();
  const isCbtMode = mode === 'cbt';

  // Active workspace & navigation states
  const [sourceMode, setSourceMode] = useState<SourceMode>('manual');
  const [activeDocTab, setActiveDocTab] = useState<DocTabType>('tahap1_preview');
  const [isTahap1Generated, setIsTahap1Generated] = useState(false);
  const [isGeneratingStage1, setIsGeneratingStage1] = useState(false);
  const [lastAiModelUsed, setLastAiModelUsed] = useState<string>('');
  const [showStage2Panel, setShowStage2Panel] = useState(true);
  const [showAiStatusModal, setShowAiStatusModal] = useState(false);
  const [aiServerStatus, setAiServerStatus] = useState<any | null>(null);
  const [isLoadingAiStatus, setIsLoadingAiStatus] = useState(false);
  const [dbSyncVersion, setDbSyncVersion] = useState(0);
  const [isCustomMapelMode, setIsCustomMapelMode] = useState(false);

  // Listen to Sheet sync events so Class/Mapel/TahunAjaran/Silabus dropdowns always stay fresh
  useEffect(() => {
    const handleSync = () => {
      setDbSyncVersion((v) => v + 1);
      setSilabusVersion((v) => v + 1);
    };
    window.addEventListener('erp-db-updated', handleSync);
    window.addEventListener('erp-db-synced', handleSync);
    return () => {
      window.removeEventListener('erp-db-updated', handleSync);
      window.removeEventListener('erp-db-synced', handleSync);
    };
  }, []);

  // Class list synced from active database
  const classOptions = useMemo(() => {
    const dynamic = getAllClasses(students || []);
    if (dynamic.length > 0) return dynamic;
    return ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  }, [students, dbSyncVersion]);

  // Master Tahun Ajaran & Semester dropdown options
  const masterTAOptions = useMemo(
    () => getMasterTahunAjaranDropdown(),
    [dbSyncVersion, settings?.tahunPelajaran, settings?.semester]
  );

  // Teacher list lookup for default NIP
  const teachersList = useMemo(() => {
    const t = db.get<any>('teachers') || db.get<any>('DATA_GURU') || [];
    return Array.isArray(t) ? t : [];
  }, [dbSyncVersion]);

  const matchedTeacher = useMemo(() => {
    const activeName = String(user?.name || '').trim().toLowerCase();
    if (!activeName) return null;
    return teachersList.find((t: any) => String(t?.nama || t?.name || '').trim().toLowerCase() === activeName) || null;
  }, [teachersList, user]);

  // Stage 1 Form Inputs (Unified across Manual, PDF, MASTER_SILABUS Semester/Topik, Batch)
  const [sekolah, setSekolah] = useState(() => settings?.schoolName || settings?.namaSekolah || '');
  const [kelas, setKelas] = useState(() => classOptions[0] || '4');
  const [jenjang, setJenjang] = useState(() => inferJenjangFromKelas(classOptions[0] || '4'));
  const [fase, setFase] = useState(() => inferFaseFromKelas(classOptions[0] || '4'));

  const [semTahunAjaran, setSemTahunAjaran] = useState(() => masterTAOptions.activeYear || settings?.tahunPelajaran || '2026/2027');
  const [semSemester, setSemSemester] = useState<'Ganjil' | 'Genap'>(() =>
    settings?.semester === 'Genap' ? 'Genap' : 'Ganjil'
  );
  const [activeSemesterLabel, setActiveSemesterLabel] = useState<string>(() => settings?.semester || 'Ganjil');
  const [taSemester, setTaSemester] = useState(() => {
    const tp = masterTAOptions.activeYear || settings?.tahunPelajaran || '2026/2027';
    const sm = settings?.semester === 'Genap' ? 'Genap' : 'Ganjil';
    return `${tp} – Semester ${sm}`;
  });
  const hasManualTaEditRef = useRef(false);
  const hasManualTanggalEditRef = useRef(false);
  const [silabusVersion, setSilabusVersion] = useState(0);
  const [isLoadingSilabus, setIsLoadingSilabus] = useState(false);

  const [kurikulum, setKurikulum] = useState('Kurikulum Merdeka (Kemdikbudristek)');
  const [jenisAsesmen, setJenisAsesmen] = useState('Sumatif Akhir Semester (SAS)');
  const [waktu, setWaktu] = useState('90 Menit');
  const [totalSoal, setTotalSoal] = useState(30);
  const [kognitif, setKognitif] = useState('Proporsional Standar (L1: 30%, L2: 50%, L3: 20%)');

  // Unified 6-Type Composition (default proportional 30 soal: PG 15 | Kmp 6 | BS 5 | Jdh 3 | Isian 0 | Esai 1)
  const initialComp = useMemo(() => computeProportionalComposition(30), []);
  const [countPG, setCountPG] = useState(initialComp.pg);
  const [countPgKompleks, setCountPgKompleks] = useState(initialComp.pgKompleks);
  const [countBS, setCountBS] = useState(initialComp.bs);
  const [countJodoh, setCountJodoh] = useState(initialComp.jodoh);
  const [countIsian, setCountIsian] = useState(0);
  const [countUraian, setCountUraian] = useState(initialComp.esai);
  const [cpMateri, setCpMateri] = useState('');
  const [catatanStimulus, setCatatanStimulus] = useState('');

  // Stage 2 Metadata Inputs (prefilled from real settings/user, never hardcoded names)
  const [tanggalUjian, setTanggalUjian] = useState(() => formatIndonesianDayDate(new Date()));
  const [guruPengampu, setGuruPengampu] = useState(() => user?.name || '');
  const [nipGuru, setNipGuru] = useState(() => String(matchedTeacher?.nip || matchedTeacher?.NIP || '-'));

  // PDF Source State
  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfExtractedText, setPdfExtractedText] = useState('');
  const [pdfBase64, setPdfBase64] = useState('');
  const [isReadingPdf, setIsReadingPdf] = useState(false);

  // Batch Pipe (|) State (integrated from BatchInputSoalModal)
  const [batchMapelId, setBatchMapelId] = useState('');
  const [batchText, setBatchText] = useState('');

  // MASTER_SILABUS State (synchronized with unified Kelas, Jenjang, Semester, Mapel, TotalSoal & Composition)
  const [silabusScope, setSilabusScope] = useState<'semester' | 'topik'>('semester');
  const [topikFilterAllMapel, setTopikFilterAllMapel] = useState(false);
  const [topikFilterAllSemester, setTopikFilterAllSemester] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isRunningBatchSilabus, setIsRunningBatchSilabus] = useState(false);
  const [batchProgress, setBatchProgress] = useState<Record<string, SilabusBatchProgressItem>>({});
  const [statsBar, setStatsBar] = useState({ total: 0, done: 0, success: 0, blocked: 0, failed: 0 });
  const stopFlagRef = useRef(false);

  const [topicChecks, setTopicChecks] = useState<Record<string, TopicVerificationStatus>>({});
  const [topicManualPdfs, setTopicManualPdfs] = useState<Record<string, string[]>>({});
  const [topicManualNames, setTopicManualNames] = useState<Record<string, string>>({});
  const [isCheckingAllTopics, setIsCheckingAllTopics] = useState(false);
  const [isGeneratingSemester, setIsGeneratingSemester] = useState(false);
  const [lastSemesterResult, setLastSemesterResult] = useState<CbtSemesterGenerateResult | null>(null);

  const taSemesterDropdownOptions = useMemo(() => {
    const opts: string[] = [];
    masterTAOptions.years.forEach((yr) => {
      opts.push(`${yr} – Semester Ganjil`);
      opts.push(`${yr} – Semester Genap`);
    });
    if (taSemester && !opts.includes(taSemester)) {
      opts.unshift(taSemester);
    }
    return opts;
  }, [masterTAOptions.years, taSemester]);

  // Auto-sync Tahun Ajaran & Semester when settings/master TA loads or updates
  useEffect(() => {
    const activeYr = masterTAOptions.activeYear || settings?.tahunPelajaran;
    const activeSem: 'Ganjil' | 'Genap' = settings?.semester === 'Genap' ? 'Genap' : 'Ganjil';
    if (!hasManualTaEditRef.current && activeYr) {
      setSemTahunAjaran(activeYr);
      setSemSemester(activeSem);
      setActiveSemesterLabel(activeSem);
      setTaSemester(`${activeYr} – Semester ${activeSem}`);
    }
  }, [masterTAOptions.activeYear, settings?.tahunPelajaran, settings?.semester]);

  // Auto-sync NIP & Sekolah when settings/teachers finish loading
  useEffect(() => {
    if (!sekolah && (settings?.schoolName || settings?.namaSekolah)) {
      setSekolah(settings.schoolName || settings.namaSekolah || '');
    }
    if ((nipGuru === '-' || !nipGuru) && (matchedTeacher?.nip || matchedTeacher?.NIP)) {
      setNipGuru(String(matchedTeacher.nip || matchedTeacher.NIP));
    }
  }, [settings?.schoolName, settings?.namaSekolah, matchedTeacher, sekolah, nipGuru]);

  // Listen to global semester change events
  useEffect(() => {
    const onGlobalSemChanged = (e: any) => {
      const nextTP = e?.detail?.tahunPelajaran;
      const nextSem = e?.detail?.semester === 'Genap' ? 'Genap' : e?.detail?.semester === 'Ganjil' ? 'Ganjil' : null;
      if (nextTP && nextSem) {
        hasManualTaEditRef.current = false;
        setSemTahunAjaran(nextTP);
        setSemSemester(nextSem);
        setActiveSemesterLabel(nextSem);
        setTaSemester(`${nextTP} – Semester ${nextSem}`);
      }
    };
    window.addEventListener('academic-semester-changed', onGlobalSemChanged);
    return () => window.removeEventListener('academic-semester-changed', onGlobalSemChanged);
  }, []);

  // Generated Output Data & Paper / History States
  const [paperSize, setPaperSize] = useState<PaperSizeType>(isCbtMode ? 'F4' : 'A4');
  const [activeExcelFormat, setActiveExcelFormat] = useState<ExcelFormatType>('topik');
  const [showRiwayatModal, setShowRiwayatModal] = useState(false);
  const [riwayatList, setRiwayatList] = useState<RiwayatGeneratorRow[]>(() => {
    const saved = db.get<RiwayatGeneratorRow>('riwayat_generator') || db.get<RiwayatGeneratorRow>('RIWAYAT_GENERATOR') || [];
    return Array.isArray(saved) ? saved : [];
  });
  const [tahap1Data, setTahap1Data] = useState<Tahap1Data | null>(null);
  const [generatedMeta, setGeneratedMeta] = useState<AssessmentMeta | null>(null);
  const [erpSoalList, setErpSoalList] = useState<PenugasanSoalItem[]>([]);
  const [lastSavedCbtPacket, setLastSavedCbtPacket] = useState<any | null>(null);
  const [selectedSavedBankId, setSelectedSavedBankId] = useState<string>('');
  const [downloadFilterTA, setDownloadFilterTA] = useState<string>('Semua');
  const [downloadFilterSemester, setDownloadFilterSemester] = useState<string>('Semua');
  const [downloadFilterKelas, setDownloadFilterKelas] = useState<string>('Semua');
  const [isRefreshingSavedBanks, setIsRefreshingSavedBanks] = useState(false);

  const docContainerRef = useRef<HTMLDivElement>(null);

  const appendRiwayatGenerator = (entry: Omit<RiwayatGeneratorRow, 'WAKTU'>) => {
    const waktu = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(new Date());

    const row: RiwayatGeneratorRow = {
      WAKTU: waktu,
      JENIS: entry.JENIS || '-',
      JENJANG: entry.JENJANG || '-',
      KELAS: entry.KELAS || '-',
      SEMESTER: entry.SEMESTER || '-',
      MAPEL: entry.MAPEL || '-',
      JUMLAH: Number(entry.JUMLAH || 0),
      STATUS: entry.STATUS || 'BERHASIL',
      CATATAN: entry.CATATAN || '-'
    };

    setRiwayatList((prev) => {
      const next = [row, ...prev].slice(0, 300);
      db.set('riwayat_generator', next);
      db.set('RIWAYAT_GENERATOR', next);
      return next;
    });
  };

  // Load MASTER_SILABUS if empty
  useEffect(() => {
    const existing =
      (db.get<any>('master_silabus') || []).length > 0
        ? db.get<any>('master_silabus')
        : (db.get<any>('MASTER_SILABUS') || []);
    if (Array.isArray(existing) && existing.length > 0) return;

    let cancelled = false;
    setIsLoadingSilabus(true);
    fetch('/api/sheet-data/MASTER_SILABUS')
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const rows = Array.isArray(d?.data) ? d.data : Array.isArray(d?.rows) ? d.rows : [];
        if (rows.length > 0) {
          db.set('master_silabus', rows, { skipPush: true });
          setSilabusVersion((v) => v + 1);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingSilabus(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const silabusRows = useMemo(() => {
    const raw =
      (db.get<any>('master_silabus') || []).length > 0
        ? db.get<any>('master_silabus')
        : (db.get<any>('MASTER_SILABUS') || []).length > 0
          ? db.get<any>('MASTER_SILABUS')
          : db.get<any>('silabus_master') || [];
    const fileLinks = (db.get<any>('sista_silabus_file_links') as Record<string, any>) || {};

    return (Array.isArray(raw) ? raw : []).map((r: any, idx: number) => {
      const id = String(r.id || r.ID || `SLB-${idx + 1}`).trim();
      const kodeSubTugas = String(r.kodeSubTugas || r['kode Sub Tugas'] || r.KodeSubTugas || id).trim();
      const linked = fileLinks[id] || fileLinks[kodeSubTugas] || {};
      const fileUrl = String(r.fileUrl || r.FileUrl || r.linkMateri || linked.fileUrl || linked.url || '').trim();
      const fileName = String(r.fileName || r.FileName || linked.fileName || '').trim();
      const rJenjang = String(r.Jenjang || r.jenjang || (r.paket ? `Paket ${r.paket}` : '') || '').trim();
      const rawKelas = String(r.kelas ?? r.KELAS ?? r.Kelas ?? '').trim();
      const rawSemester = String(r.semester ?? r.Semester ?? '').trim();
      const namaMapel = String(r.NamaMapel || r.namaMapel || r.mataPelajaran || r.mapel || '').trim();
      const topikSubTugas = String(r.topikSubTugas || r['topik Sub Tugas'] || r.judulSubModul || r.temaModul || '').trim();

      return {
        ...r,
        id,
        kodeSubTugas,
        Jenjang: rJenjang,
        jenjangNorm: normalizeJenjangToken(rJenjang),
        kelas: rawKelas,
        kelasNum: normalizeGradeToken(rawKelas),
        semester: rawSemester,
        semesterNorm: normalizeSemesterLabel(rawSemester),
        kodeMapel: String(r.kodeMapel || r.singkatan || '').trim(),
        NamaMapel: namaMapel,
        temaModul: String(r.temaModul || r.namaModulBab || '').trim(),
        subKe: r.subKe ?? r.noSubModul ?? 1,
        topikSubTugas,
        fileUrl,
        fileName
      };
    });
  }, [existingTugasList, silabusVersion]);

  // STRICT Class-Accurate Subject Filtering (Synced 100% with Kelas, Jenjang & Semester)
  const selectedKelasNum = useMemo(() => normalizeGradeToken(kelas), [kelas]);
  const selectedJenjangNorm = useMemo(() => normalizeJenjangToken(jenjang), [jenjang]);

  const silabusRowsForClass = useMemo(() => {
    return silabusRows.filter((r) => {
      if (!r.topikSubTugas) return false;
      if (selectedKelasNum && r.kelasNum && r.kelasNum !== selectedKelasNum) return false;
      if (!selectedKelasNum && kelas.trim()) {
        if (String(r.kelas).toLowerCase() !== kelas.trim().toLowerCase()) return false;
      }
      if (selectedJenjangNorm && r.jenjangNorm && r.jenjangNorm !== selectedJenjangNorm) return false;
      return true;
    });
  }, [silabusRows, selectedKelasNum, selectedJenjangNorm, kelas]);

  const silabusTopicCountsByMapel = useMemo(() => {
    const counts = new Map<string, number>();
    const filterBySemester = silabusScope === 'semester' || !topikFilterAllSemester;
    silabusRowsForClass.forEach((r) => {
      if (filterBySemester && r.semesterNorm && r.semesterNorm !== semSemester) return;
      if (!r.NamaMapel) return;
      counts.set(r.NamaMapel, (counts.get(r.NamaMapel) || 0) + 1);
    });
    return counts;
  }, [silabusRowsForClass, semSemester, silabusScope, topikFilterAllSemester]);

  const silabusMapelForClass = useMemo(() => {
    const names = new Set<string>();
    silabusRowsForClass.forEach((r) => {
      if (r.semesterNorm && r.semesterNorm !== semSemester) return;
      if (r.NamaMapel) names.add(r.NamaMapel);
    });
    // If specific semester had 0 rows for that class, fallback to all semesters of that class
    if (names.size === 0) {
      silabusRowsForClass.forEach((r) => {
        if (r.NamaMapel) names.add(r.NamaMapel);
      });
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'id'));
  }, [silabusRowsForClass, semSemester]);

  const mapelForSelectedClass = useMemo(() => {
    if (sourceMode === 'silabus' && silabusMapelForClass.length > 0) {
      return silabusMapelForClass;
    }
    const merged = new Set<string>();
    silabusMapelForClass.forEach((m) => merged.add(m));
    getMapelNamesForClass(kelas).forEach((m) => merged.add(m));
    return Array.from(merged).sort((a, b) => a.localeCompare(b, 'id'));
  }, [sourceMode, silabusMapelForClass, kelas, dbSyncVersion]);

  const [mapel, setMapel] = useState<string>(() => mapelForSelectedClass[0] || '');

  useEffect(() => {
    if (!isCustomMapelMode && mapelForSelectedClass.length > 0 && !mapelForSelectedClass.includes(mapel)) {
      setMapel(mapelForSelectedClass[0]);
    }
  }, [kelas, semSemester, sourceMode, mapelForSelectedClass, isCustomMapelMode]);

  // Listen to unified generator prefill requests (from PenugasanPage etc.)
  useEffect(() => {
    const applyPrefill = () => {
      try {
        const raw = sessionStorage.getItem('unified_soal_prefill');
        if (!raw) return;
        const payload = JSON.parse(raw);
        sessionStorage.removeItem('unified_soal_prefill');
        if (payload.sourceMode) setSourceMode(payload.sourceMode);
        if (payload.targetMapelId) setBatchMapelId(payload.targetMapelId);
        if (payload.kelas) {
          const nk = normalizeClassName(payload.kelas) || payload.kelas;
          setKelas(nk);
          setJenjang(inferJenjangFromKelas(nk));
          setFase(inferFaseFromKelas(nk));
        }
        if (payload.mapel) setMapel(payload.mapel);
        if (payload.judul) setCpMateri(payload.judul);
      } catch {}
    };
    applyPrefill();
    window.addEventListener('unified-soal-prefill', applyPrefill);
    return () => window.removeEventListener('unified-soal-prefill', applyPrefill);
  }, []);

  // Saved Bank Soal CBT packages available for instant Naskah F4 / LJS / Kunci / Excel / Word export
  const savedBankPackages = useMemo(() => {
    const rawA = db.get<any>('cbt_bank_soal') || [];
    const rawB = db.get<any>('BANK_SOAL') || [];
    const merged = [
      ...(Array.isArray(rawA) ? rawA : []),
      ...(Array.isArray(rawB) ? rawB : []),
      ...(Array.isArray(existingTugasList) ? existingTugasList : [])
    ];
    const byId = new Map<string, any>();
    merged.forEach((pkg: any) => {
      if (!pkg) return;
      const bId = String(pkg.BankSoalID || pkg.id || '').trim();
      if (!bId || (pkg.SOAL_ID && !pkg.BankSoalID && !pkg.soalList && !pkg.SoalJSON)) return;
      const judulStr = String(pkg.Judul || pkg.judul || pkg.NamaPaket || '');
      const rawTA = String(pkg.TahunAjaran || pkg.tahunAjaran || '').trim();
      const taMatch = judulStr.match(/20\d{2}\/20\d{2}/);
      const inferredTA = rawTA || (taMatch ? taMatch[0] : (bId.includes('SAS26') ? '2026/2027' : (masterTAOptions.activeYear || '2026/2027')));
      const rawSem = String(pkg.Semester || pkg.semester || '').trim();
      const inferredSem = rawSem
        ? (normalizeSemesterLabel(rawSem) === 'Genap' ? 'Genap' : 'Ganjil')
        : (judulStr.toLowerCase().includes('genap') ? 'Genap' : 'Ganjil');
      const inferredKelas = normalizeGradeToken(pkg.Kelas || pkg.kelas) || String(pkg.Kelas || pkg.kelas || '').trim();
      const normalizedPkg = {
        ...pkg,
        _resolvedTA: inferredTA,
        _resolvedSemester: inferredSem,
        _resolvedKelas: inferredKelas
      };
      if (!byId.has(bId)) {
        byId.set(bId, normalizedPkg);
      } else {
        const prev = byId.get(bId);
        const prevCount = Array.isArray(prev?.soalList) ? prev.soalList.length : Number(prev?.JumlahSoal || prev?.jumlahSoal || 0);
        const curCount = Array.isArray(pkg?.soalList) ? pkg.soalList.length : Number(pkg?.JumlahSoal || pkg?.jumlahSoal || 0);
        if (curCount > prevCount) byId.set(bId, normalizedPkg);
      }
    });
    return Array.from(byId.values()).sort((a, b) => {
      const ka = Number(normalizeGradeToken(a.Kelas || a.kelas) || 99);
      const kb = Number(normalizeGradeToken(b.Kelas || b.kelas) || 99);
      if (ka !== kb) return ka - kb;
      return String(a.Mapel || a.mapel || '').localeCompare(String(b.Mapel || b.mapel || ''), 'id');
    });
  }, [existingTugasList, dbSyncVersion, masterTAOptions.activeYear]);

  const downloadFilterTAOptions = useMemo(() => {
    const set = new Set<string>(masterTAOptions.years || []);
    savedBankPackages.forEach((p) => {
      if (p._resolvedTA) set.add(String(p._resolvedTA));
    });
    return Array.from(set).filter(Boolean).sort().reverse();
  }, [masterTAOptions.years, savedBankPackages]);

  const downloadFilterKelasOptions = useMemo(() => {
    const set = new Set<string>();
    savedBankPackages.forEach((p) => {
      if (p._resolvedKelas) set.add(String(p._resolvedKelas));
    });
    return Array.from(set).filter(Boolean).sort((a, b) => Number(a) - Number(b));
  }, [savedBankPackages]);

  const filteredSavedBankPackages = useMemo(() => {
    return savedBankPackages.filter((p) => {
      if (downloadFilterTA !== 'Semua' && p._resolvedTA !== downloadFilterTA) return false;
      if (downloadFilterSemester !== 'Semua' && p._resolvedSemester !== downloadFilterSemester) return false;
      if (downloadFilterKelas !== 'Semua' && String(p._resolvedKelas) !== String(downloadFilterKelas)) return false;
      return true;
    });
  }, [savedBankPackages, downloadFilterTA, downloadFilterSemester, downloadFilterKelas]);

  const handleRefreshSavedBankPackages = async () => {
    setIsRefreshingSavedBanks(true);
    try {
      const [resB, resS] = await Promise.all([
        fetch('/api/sheet-data/BANK_SOAL?force=true').then((r) => r.json()).catch(() => null),
        fetch('/api/sheet-data/SOAL?force=true').then((r) => r.json()).catch(() => null)
      ]);
      const bankRows = Array.isArray(resB?.data) ? resB.data : [];
      const soalRows = Array.isArray(resS?.data) ? resS.data : [];
      if (soalRows.length > 0) {
        db.set('soal', soalRows, { skipPush: true });
        db.set('SOAL', soalRows, { skipPush: true });
        db.set('cbt_exam_questions', soalRows, { skipPush: true });
      }
      if (bankRows.length > 0) {
        const hydrated = bankRows.map((b: any) => {
          const bId = String(b.BankSoalID || b.id || '').trim();
          let parsedSoal: any[] = Array.isArray(b.soalList) ? b.soalList : [];
          if (parsedSoal.length === 0 && typeof b.SoalJSON === 'string' && b.SoalJSON.trim().startsWith('[')) {
            try {
              parsedSoal = JSON.parse(b.SoalJSON);
            } catch {}
          }
          if (parsedSoal.length === 0 && soalRows.length > 0 && bId) {
            parsedSoal = soalRows.filter((s: any) => String(s.BankSoalID || s.UjianID || s.MAPEL_ID || '').trim() === bId);
          }
          return {
            ...b,
            id: bId,
            BankSoalID: bId,
            mapel: b.Mapel || b.mapel || '',
            kelas: String(b.Kelas || b.kelas || '4'),
            jenjang: b.Jenjang || b.jenjang || inferJenjangFromKelas(String(b.Kelas || b.kelas || '4')),
            semester: b.Semester || b.semester || 'Ganjil',
            tahunAjaran: b.TahunAjaran || b.tahunAjaran || semTahunAjaran,
            judul: b.Judul || b.judul || b.NamaPaket || `${b.Mapel || b.mapel} Kelas ${b.Kelas || b.kelas}`,
            jumlahSoal: parsedSoal.length || Number(b.JumlahSoal || b.jumlahSoal || 0),
            soalList: parsedSoal
          };
        });
        db.set('cbt_bank_soal', hydrated, { skipPush: true });
        db.set('BANK_SOAL', hydrated, { skipPush: true });
      }
      setDbSyncVersion((v) => v + 1);
    } finally {
      setIsRefreshingSavedBanks(false);
    }
  };

  const loadSavedBankPackageIntoViewer = async (
    pkg: any,
    options?: { defaultPaper?: PaperSizeType; defaultDocTab?: DocTabType; silent?: boolean }
  ) => {
    if (!pkg) return;
    const bId = String(pkg.BankSoalID || pkg.id || '').trim();
    let rawSoal: any[] = Array.isArray(pkg.soalList) ? pkg.soalList : [];
    if (rawSoal.length === 0 && typeof pkg.SoalJSON === 'string' && pkg.SoalJSON.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(pkg.SoalJSON);
        if (Array.isArray(parsed)) rawSoal = parsed;
      } catch {}
    }
    if (rawSoal.length === 0 && bId) {
      const localSoalA = db.get<any>('soal') || [];
      const localSoalB = db.get<any>('cbt_exam_questions') || [];
      const pool = [...(Array.isArray(localSoalA) ? localSoalA : []), ...(Array.isArray(localSoalB) ? localSoalB : [])];
      rawSoal = pool.filter((s: any) => String(s?.BankSoalID || s?.UjianID || s?.MAPEL_ID || '').trim() === bId);
    }
    if (rawSoal.length === 0 && bId) {
      try {
        const r = await fetch('/api/sheet-data/SOAL');
        const j = await r.json();
        const rows = Array.isArray(j?.data) ? j.data : [];
        rawSoal = rows.filter((s: any) => String(s?.BankSoalID || s?.UjianID || s?.MAPEL_ID || '').trim() === bId);
      } catch {}
    }

    if (rawSoal.length === 0) {
      if (!options?.silent) {
        Swal.fire({
          icon: 'warning',
          title: 'Butir Soal Kosong',
          text: `Paket "${pkg.judul || pkg.mapel || bId}" belum memiliki butir soal yang dapat dimuat.`
        });
      }
      return;
    }

    const resolvedKelas = normalizeGradeToken(pkg.Kelas || pkg.kelas) || String(pkg.Kelas || pkg.kelas || kelas || '4');
    const resolvedJenjang = String(pkg.Jenjang || pkg.jenjang || inferJenjangFromKelas(resolvedKelas));
    const resolvedFase = inferFaseFromKelas(resolvedKelas);
    const resolvedMapel = String(pkg.Mapel || pkg.mapel || mapel || 'Mata Pelajaran').trim();
    const resolvedSem: 'Ganjil' | 'Genap' = normalizeSemesterLabel(pkg.Semester || pkg.semester || semSemester) === 'Genap' ? 'Genap' : 'Ganjil';
    const resolvedTA = String(pkg.TahunAjaran || pkg.tahunAjaran || semTahunAjaran || '2026/2027').trim();
    const resolvedJenis = String(pkg.JenisUjian || pkg.jenisUjian || pkg.JenisAsesmen || pkg.jenisAsesmen || 'Sumatif Akhir Semester (SAS)').trim();
    const resolvedDurasiRaw = String(pkg.Durasi || pkg.durasi || '30').replace(/\D/g, '') || '30';
    const resolvedTopic = String(pkg.TopikSubTugas || pkg.topikSubTugas || pkg.Topik || pkg.topik || pkg.TemaModul || pkg.temaModul || resolvedMapel).trim();

    const normalizedSoal: PenugasanSoalItem[] = rawSoal.map((q: any, idx: number) => {
      const base = normalizeAnyQuestionToPenugasanItem(q, idx, bId);
      return {
        ...base,
        SOAL_ID: base.SOAL_ID || `SOAL-${bId}-${idx + 1}`,
        MAPEL_ID: bId,
        PERTANYAAN: stripQuestionTopicPrefix(base.PERTANYAAN || q.Pertanyaan || q.pertanyaan || ''),
        MAPEL: base.MAPEL || resolvedMapel,
        KELAS: base.KELAS || resolvedKelas,
        temaModul: base.temaModul || q['tema Modul'] || q.temaModul || pkg.TemaModul || resolvedJenis,
        topikSubTugas: base.topikSubTugas || q['topik Sub Tugas'] || q.topikSubTugas || resolvedTopic,
        kodeSubTugas: base.kodeSubTugas || q['kode Sub Tugas'] || q.kodeSubTugas || bId,
        pembahasan: stripQuestionTopicPrefix(q.pembahasan || q.PembahasanRasional || ''),
        contohJawabanIdeal: stripQuestionTopicPrefix(q.contohJawabanIdeal || q.ContohJawaban || base.CorrectAnswer || ''),
        rubrikPenilaian: stripQuestionTopicPrefix(q.rubrikPenilaian || q.Rubrik || ''),
        semester: resolvedSem
      } as PenugasanSoalItem;
    });

    const cPG = normalizedSoal.filter((q) => q.TIPE === 'PG').length;
    const cPGK = normalizedSoal.filter((q) => q.TIPE === 'PG_KOMPLEKS').length;
    const cBS = normalizedSoal.filter((q) => q.TIPE === 'BS').length;
    const cJdh = normalizedSoal.filter((q) => q.TIPE === 'JODOH').length;
    const cIsian = normalizedSoal.filter((q, idx) => {
      const rawT = String(rawSoal[idx]?.TIPE || rawSoal[idx]?.TipeSoal || q.TIPE || '').toUpperCase();
      return rawT === 'ISIAN' || rawT === 'ISIAN_SINGKAT' || rawT === 'ISIAN SINGKAT';
    }).length;
    const cEsai = normalizedSoal.filter((q, idx) => {
      const rawT = String(rawSoal[idx]?.TIPE || rawSoal[idx]?.TipeSoal || q.TIPE || '').toUpperCase();
      return q.TIPE === 'Esai' && !(rawT === 'ISIAN' || rawT === 'ISIAN_SINGKAT' || rawT === 'ISIAN SINGKAT');
    }).length;

    const soalForTahap1: PenugasanSoalItem[] = normalizedSoal.map((item, idx) => {
      const rawT = String(rawSoal[idx]?.TIPE || rawSoal[idx]?.TipeSoal || '').toUpperCase();
      if (rawT === 'ISIAN' || rawT === 'ISIAN_SINGKAT' || rawT === 'ISIAN SINGKAT') {
        return { ...item, TIPE: 'Isian' as any };
      }
      return item;
    });

    hasManualTaEditRef.current = false;
    hasManualTanggalEditRef.current = false;
    setSelectedSavedBankId(bId);
    setPaperSize(options?.defaultPaper || 'F4');
    setKelas(resolvedKelas);
    setJenjang(resolvedJenjang);
    setFase(resolvedFase);
    setMapel(resolvedMapel);
    setSemSemester(resolvedSem);
    setActiveSemesterLabel(resolvedSem);
    setSemTahunAjaran(resolvedTA);
    setTaSemester(`${resolvedTA} – Semester ${resolvedSem}`);
    setJenisAsesmen(resolvedJenis);
    setWaktu(`${resolvedDurasiRaw} Menit`);
    setTotalSoal(normalizedSoal.length);
    setCountPG(cPG);
    setCountPgKompleks(cPGK);
    setCountBS(cBS);
    setCountJodoh(cJdh);
    setCountIsian(cIsian);
    setCountUraian(cEsai);
    setCpMateri(resolvedTopic);
    if (pkg.Guru || pkg.guru) setGuruPengampu(String(pkg.Guru || pkg.guru));

    const nextMeta: AssessmentMeta = {
      ...buildCurrentMeta(),
      mapel: resolvedMapel,
      jenjang: resolvedJenjang,
      kelas: resolvedKelas,
      fase: resolvedFase,
      jenisAsesmen: resolvedJenis,
      waktu: `${resolvedDurasiRaw} Menit`,
      totalSoal: normalizedSoal.length,
      countPG: cPG,
      countPgKompleks: cPGK,
      countBS: cBS,
      countJodoh: cJdh,
      countIsian: cIsian,
      countUraian: cEsai,
      opsiKeys: getOpsiKeysForJenjang(resolvedJenjang, resolvedKelas),
      cp: resolvedTopic,
      ta: `${resolvedTA} – Semester ${resolvedSem}`,
      guru: String(pkg.Guru || pkg.guru || guruPengampu || user?.name || '-')
    };

    setActiveExcelFormat('semester');
    setTahap1Data(convertErpSoalListToTahap1(soalForTahap1, nextMeta));
    setGeneratedMeta(nextMeta);
    setErpSoalList(normalizedSoal);
    setLastSavedCbtPacket(pkg);
    setIsTahap1Generated(true);
    setShowStage2Panel(true);
    setLastAiModelUsed(`Bank Soal CBT (${bId})`);
    setActiveDocTab(options?.defaultDocTab || 'doc1_naskah');
  };

  useEffect(() => {
    const consumeBankBridge = () => {
      try {
        const raw = sessionStorage.getItem('load_bank_soal_to_generator');
        if (!raw) return;
        const payload = JSON.parse(raw);
        sessionStorage.removeItem('load_bank_soal_to_generator');
        if (payload?.bankPackage) {
          loadSavedBankPackageIntoViewer(payload.bankPackage, {
            defaultPaper: payload.paperSize || 'F4',
            defaultDocTab: payload.docTab || 'doc1_naskah',
            silent: false
          });
        }
      } catch {}
    };
    consumeBankBridge();
    window.addEventListener('load-bank-soal-to-generator', consumeBankBridge);
    return () => window.removeEventListener('load-bank-soal-to-generator', consumeBankBridge);
  }, []);

  const semesterTopics = useMemo(() => {
    if (!mapel) return [];
    return aggregateSemesterSilabusTopics(silabusRowsForClass, {
      semester: semSemester,
      jenjang: jenjang || undefined,
      kelas: selectedKelasNum || kelas || undefined,
      namaMapel: mapel
    });
  }, [silabusRowsForClass, semSemester, jenjang, selectedKelasNum, kelas, mapel]);

  // Exam schedules lookup (for automatic Hari & Tanggal Ujian selection in Tahap 2)
  const examScheduleCandidates = useMemo(() => {
    const rawA = db.get<any>('cbt_schedules') || [];
    const rawB = db.get<any>('jadwal_ujian') || [];
    const rawC = db.get<any>('cbt_exams') || [];
    const combined = [...(Array.isArray(rawA) ? rawA : []), ...(Array.isArray(rawB) ? rawB : []), ...(Array.isArray(rawC) ? rawC : [])];
    const seen = new Set<string>();
    const list: { id: string; label: string; isoDate: string; formattedDate: string; mapel: string; kelas: string; isMatch: boolean }[] = [];
    combined.forEach((sc: any, idx: number) => {
      if (!sc) return;
      const rawDate = sc.tanggalMulai || sc.tanggal || sc.tglUjian || sc.tanggalUjian || sc.startDate || '';
      const isoDate = parseDateToIsoLocal(rawDate);
      if (!isoDate) return;
      const scMapel = String(sc.mapel || sc.namaMapel || sc.mataPelajaran || '').trim();
      const scKelas = String(sc.kelas || sc.targetKelas || '').trim();
      const scJudul = String(sc.judul || sc.namaUjian || sc.paketNama || `${scMapel} Kelas ${scKelas}`).trim();
      const formattedDate = formatIndonesianDayDate(isoDate);
      const dedupeKey = `${isoDate}::${scMapel.toLowerCase()}::${scKelas.toLowerCase()}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      const mapelMatches = Boolean(mapel && scMapel && (scMapel.toLowerCase() === mapel.trim().toLowerCase() || matchSubjectLoose(scMapel, mapel)));
      const scKelasNum = normalizeGradeToken(scKelas);
      const kelasMatches = !selectedKelasNum || !scKelasNum || scKelasNum === selectedKelasNum;
      list.push({
        id: String(sc.id || sc.ujianId || `SCH-${idx + 1}`),
        label: `${formattedDate} — ${scMapel || scJudul}${scKelas ? ` (Kls ${scKelas})` : ''}`,
        isoDate,
        formattedDate,
        mapel: scMapel,
        kelas: scKelas,
        isMatch: mapelMatches && kelasMatches
      });
    });
    return list.sort((a, b) => Number(b.isMatch) - Number(a.isMatch) || a.isoDate.localeCompare(b.isoDate));
  }, [mapel, selectedKelasNum, dbSyncVersion]);

  const matchedExamSchedule = useMemo(
    () => examScheduleCandidates.find((s) => s.isMatch) || null,
    [examScheduleCandidates]
  );

  // Auto-sync Hari & Tanggal Ujian from matching JADWAL_UJIAN when kelas/mapel changes (unless manually edited)
  useEffect(() => {
    if (!hasManualTanggalEditRef.current && matchedExamSchedule?.formattedDate) {
      setTanggalUjian(matchedExamSchedule.formattedDate);
    }
  }, [matchedExamSchedule]);

  const tanggalUjianIso = useMemo(() => parseDateToIsoLocal(tanggalUjian), [tanggalUjian]);

  const handleAutoSelectTaSemester = () => {
    hasManualTaEditRef.current = false;
    const activeYr = masterTAOptions.activeYear || settings?.tahunPelajaran || '2026/2027';
    const activeSem: 'Ganjil' | 'Genap' = settings?.semester === 'Genap' ? 'Genap' : 'Ganjil';
    setSemTahunAjaran(activeYr);
    setSemSemester(activeSem);
    setActiveSemesterLabel(activeSem);
    setTaSemester(`${activeYr} – Semester ${activeSem}`);
  };

  const handleAutoSelectTanggalUjian = () => {
    hasManualTanggalEditRef.current = false;
    if (matchedExamSchedule?.formattedDate) {
      setTanggalUjian(matchedExamSchedule.formattedDate);
    } else {
      setTanggalUjian(formatIndonesianDayDate(new Date()));
    }
  };

  const filteredSilabusRows = useMemo(() => {
    return silabusRowsForClass.filter((r) => {
      if (!topikFilterAllSemester && r.semesterNorm && r.semesterNorm !== semSemester) return false;
      if (!topikFilterAllMapel && mapel && r.NamaMapel.toLowerCase() !== mapel.trim().toLowerCase()) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        const hay = `${r.topikSubTugas} ${r.kodeSubTugas} ${r.NamaMapel} ${r.temaModul} ${r.fileName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return Boolean(r.topikSubTugas);
    });
  }, [silabusRowsForClass, topikFilterAllSemester, topikFilterAllMapel, semSemester, mapel, searchText]);

  const existingTaskMap = useMemo(() => {
    const map = new Map<string, any>();
    const sourceList = isCbtMode
      ? (db.get<any>('cbt_bank_soal') || existingTugasList || [])
      : (existingTugasList || []);
    sourceList.forEach((t) => {
      const k1 = String(t.kodeSubTugas || '').trim();
      const k2 = String(t.silabusId || '').trim();
      const k3 = String(t.id || t.BankSoalID || '').trim();
      if (k1) map.set(k1, t);
      if (k2) map.set(k2, t);
      if (k3) map.set(k3, t);
    });
    return map;
  }, [existingTugasList, isCbtMode]);

  // Parsed Batch Preview (Pipe format)
  const parsedBatchQuestions: PenugasanSoalItem[] = useMemo(() => {
    if (!batchText.trim()) return [];
    const res = parseBatchInputText(batchText, batchMapelId || `BATCH-${mapel || 'GEN'}`);
    return Array.isArray(res) ? res : [];
  }, [batchText, batchMapelId, mapel]);

  const allocatedCount = countPG + countPgKompleks + countBS + countJodoh + countIsian + countUraian;
  const isAllocationValid = allocatedCount === totalSoal && totalSoal > 0;

  const applyTotalAndProportionalComposition = (nextTotal: number) => {
    const clamped = Math.max(1, Math.min(100, Number(nextTotal) || 10));
    setTotalSoal(clamped);
    const comp = computeProportionalComposition(clamped);
    setCountPG(comp.pg);
    setCountPgKompleks(comp.pgKompleks);
    setCountBS(comp.bs);
    setCountJodoh(comp.jodoh);
    setCountIsian(0);
    setCountUraian(comp.esai);
  };

  const handleAutoDistributeClassic = () => {
    const t = Math.max(1, Number(totalSoal) || 10);
    const pg = Math.round(t * 0.6);
    const isian = Math.round(t * 0.2);
    const uraian = Math.max(0, t - pg - isian);
    setCountPG(pg);
    setCountPgKompleks(0);
    setCountBS(0);
    setCountJodoh(0);
    setCountIsian(isian);
    setCountUraian(uraian);
  };

  const buildCurrentMeta = (): AssessmentMeta => ({
    sekolah: sekolah.trim() || settings?.schoolName || settings?.namaSekolah || '-',
    alamatSekolah: settings?.alamat || '-',
    teleponSekolah: settings?.telepon || settings?.kontak || '-',
    kabupaten: settings?.kabupaten || settings?.provinsi || '-',
    kepalaSekolah: settings?.schoolPrincipal || '-',
    nipKepala: settings?.schoolPrincipalNip || '-',
    mapel: mapel.trim() || 'Mata Pelajaran',
    jenjang,
    kelas,
    fase,
    kurikulum,
    jenisAsesmen,
    waktu,
    totalSoal,
    kognitif,
    countPG,
    countPgKompleks,
    countBS,
    countJodoh,
    countIsian,
    countUraian,
    opsiKeys: getOpsiKeysForJenjang(jenjang, kelas),
    cp: cpMateri.trim() || `Penguasaan Kompetensi ${mapel}`,
    catatan: catatanStimulus.trim(),
    ta: taSemester.trim() || `${semTahunAjaran} – Semester ${semSemester}`,
    tanggal: tanggalUjian.trim() || '-',
    guru: guruPengampu.trim() || user?.name || '-',
    nipGuru: nipGuru.trim() || '-'
  });

  const handleClassChange = (nextClass: string) => {
    setKelas(nextClass);
    setJenjang(inferJenjangFromKelas(nextClass));
    setFase(inferFaseFromKelas(nextClass));
    setSelectedIds([]);
    setTopicChecks({});
  };

  const handleSemesterChange = (nextSem: 'Ganjil' | 'Genap') => {
    hasManualTaEditRef.current = true;
    setSemSemester(nextSem);
    setActiveSemesterLabel(nextSem);
    setTaSemester(`${semTahunAjaran} – Semester ${nextSem}`);
    setTopicChecks({});
    setSelectedIds([]);
  };

  const handleTahunAjaranChange = (nextYear: string) => {
    hasManualTaEditRef.current = true;
    setSemTahunAjaran(nextYear);
    setTaSemester(`${nextYear} – Semester ${semSemester}`);
  };

  const handlePdfUpload = async (file?: File) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      Swal.fire({ icon: 'warning', title: 'Format PDF Saja', text: 'Mohon unggah berkas berformat .pdf.' });
      return;
    }
    setIsReadingPdf(true);
    setPdfFileName(file.name);
    try {
      const text = await extractPdfText(file, 25);
      setPdfExtractedText(text || '');
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        setPdfBase64(res.includes(',') ? res.split(',')[1] : res);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.warn('PDF read error:', err);
    } finally {
      setIsReadingPdf(false);
    }
  };

  const handleOpenAiStatus = async () => {
    setShowAiStatusModal(true);
    setIsLoadingAiStatus(true);
    try {
      const r = await fetch('/api/ai/status');
      const d = await r.json();
      setAiServerStatus(d);
    } catch {
      setAiServerStatus(null);
    } finally {
      setIsLoadingAiStatus(false);
    }
  };

  const handleResetSession = () => {
    setTahap1Data(null);
    setGeneratedMeta(null);
    setErpSoalList([]);
    setIsTahap1Generated(false);
    setActiveDocTab('tahap1_preview');
    setLastAiModelUsed('');
    setLastSavedCbtPacket(null);
  };

  // Convert Tahap 1 kartuSoal into standardized PenugasanSoalItem[] so it can be saved directly to Bank Soal / Penugasan
  const convertTahap1ToErpSoal = (data: Tahap1Data, meta: AssessmentMeta, pkgId: string): PenugasanSoalItem[] => {
    const pgWeight = data.kartuSoal.length > 0 ? Math.max(1, Math.floor(100 / data.kartuSoal.length)) : 5;
    const resolvedSem = activeSemesterLabel || (meta.ta.toLowerCase().includes('genap') ? 'Genap' : 'Ganjil');
    return data.kartuSoal.map((ks, idx) => {
      const bLower = String(ks.bentuk || '').toLowerCase();
      let tipe: PenugasanSoalItem['TIPE'] = 'Esai';
      if (bLower.includes('kompleks')) tipe = 'PG_KOMPLEKS';
      else if (bLower.includes('benar') || bLower.includes('salah')) tipe = 'BS';
      else if (bLower.includes('jodoh')) tipe = 'JODOH';
      else if (bLower.includes('pilihan ganda')) tipe = 'PG';
      else tipe = 'Esai';

      const isChoiceType = tipe === 'PG' || tipe === 'PG_KOMPLEKS' || tipe === 'BS';
      const opsiArr = ks.opsi ? Object.values(ks.opsi) : [];
      let optionsJson = '[]';
      let correctVal: any = ks.kunci;

      if (tipe === 'PG') {
        optionsJson = JSON.stringify(opsiArr);
        correctVal = ks.opsi && ks.opsi[ks.kunci] ? ks.opsi[ks.kunci] : ks.kunci;
      } else if (tipe === 'PG_KOMPLEKS') {
        optionsJson = JSON.stringify(opsiArr);
        const keyParts = String(ks.kunci || '').split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
        correctVal = JSON.stringify(keyParts.map((k) => (ks.opsi && ks.opsi[k] ? ks.opsi[k] : k)));
      } else if (tipe === 'BS') {
        optionsJson = JSON.stringify(['Benar', 'Salah']);
        correctVal = String(ks.kunci || '').toLowerCase().includes('salah') ? 'Salah' : 'Benar';
      } else if (tipe === 'JODOH') {
        const pairs = ks.opsi
          ? Object.values(ks.opsi).map((rowText) => {
              const parts = String(rowText).split('↔').map((x) => x.trim());
              return { q: parts[0] || rowText, a: parts[1] || '' };
            })
          : [];
        optionsJson = JSON.stringify(pairs);
        correctVal = 'Auto-Check';
      }

      const cleanStem = stripQuestionTopicPrefix(ks.pertanyaan);
      const cleanStim = ks.stimulus ? stripQuestionTopicPrefix(ks.stimulus) : '';
      return {
        SOAL_ID: `Q-${pkgId}-${idx + 1}`,
        MAPEL_ID: pkgId,
        TIPE: tipe,
        PERTANYAAN: cleanStim ? `${cleanStim}\n\n${cleanStem}` : cleanStem,
        GAMBAR_URL: '',
        Options: optionsJson,
        CorrectAnswer: correctVal,
        IsRequired: true,
        BOBOT: pgWeight,
        MAPEL: meta.mapel,
        temaModul: meta.jenisAsesmen,
        subKe: idx + 1,
        kodeSubTugas: pkgId,
        topikSubTugas: ks.materi || meta.cp,
        KELAS: meta.kelas,
        semester: resolvedSem,
        KUNCI: ks.kunci,
        POIN: pgWeight,
        KESULITAN: ks.kesukaran,
        contohJawabanIdeal: !isChoiceType && tipe !== 'JODOH' ? ks.kunci : undefined,
        rubrikPenilaian: !isChoiceType && tipe !== 'JODOH' ? ks.pedomanSkor : undefined,
        sumberMateriStatus: 'TERVERIFIKASI',
        textOnlyVerified: true
      };
    });
  };

  // Stage 1 Execution: AI Server + Seamless Heuristic Fallback
  const handleGenerateTahap1 = async () => {
    if (!mapel.trim() || !kelas.trim()) {
      Swal.fire({ icon: 'warning', title: 'Lengkapi Metadata', text: 'Mata Pelajaran dan Kelas wajib diisi.' });
      return;
    }
    if (!isAllocationValid) {
      Swal.fire({
        icon: 'warning',
        title: 'Komposisi Tidak Cocok',
        text: `Jumlah rincian soal (${allocatedCount}) harus sama dengan Total Butir Soal (${totalSoal}). Klik "Bagi Rata Otomatis" bila perlu.`
      });
      return;
    }
    if (sourceMode === 'manual' && !cpMateri.trim()) {
      Swal.fire({ icon: 'warning', title: 'CP / Materi Kosong', text: 'Mohon tuliskan Capaian Pembelajaran atau lingkup materi pokok.' });
      return;
    }
    if (sourceMode === 'pdf' && !pdfExtractedText && !pdfBase64) {
      Swal.fire({ icon: 'warning', title: 'Berkas PDF Belum Diunggah', text: 'Silakan unggah berkas PDF modul ajar terlebih dahulu.' });
      return;
    }

    const meta = buildCurrentMeta();
    setIsGeneratingStage1(true);

    try {
      const res = await fetch('/api/ai/generate-kartu-soal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...meta,
          pdfBase64: sourceMode === 'pdf' ? pdfBase64 : '',
          materiText: sourceMode === 'pdf' ? pdfExtractedText : ''
        })
      });
      const json = await res.json();

      let finalData: Tahap1Data;
      let usedModelLabel =
        res.status === 401 || json?.errorCode === 'API_KEY_INVALID'
          ? 'Curriculum Heuristic Engine (API Key Gemini tidak aktif)'
          : 'Curriculum Heuristic Engine';

      if (json?.success && json?.data && Array.isArray(json.data.kartuSoal) && json.data.kartuSoal.length > 0) {
        const rawData = json.data as Tahap1Data;
        finalData = {
          ...rawData,
          kartuSoal: rawData.kartuSoal.map((ks) => ({
            ...ks,
            pertanyaan: stripQuestionTopicPrefix(ks.pertanyaan),
            stimulus: ks.stimulus ? stripQuestionTopicPrefix(ks.stimulus) : ks.stimulus
          }))
        };
        usedModelLabel = String(json.modelUsed || 'Gemini AI');
      } else {
        finalData = generateHeuristicTahap1(meta, sourceMode === 'pdf' ? pdfExtractedText : '');
      }

      const pkgId = `GEN-${meta.mapel.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}-K${meta.kelas.replace(/\s+/g, '')}-${Date.now().toString().slice(-4)}`;
      const semFromTa = meta.ta.toLowerCase().includes('genap') ? 'Genap' : 'Ganjil';
      setActiveSemesterLabel(semFromTa);
      setActiveExcelFormat('topik');
      setTahap1Data(finalData);
      setGeneratedMeta(meta);
      setErpSoalList(convertTahap1ToErpSoal(finalData, meta, pkgId));
      setIsTahap1Generated(true);
      setLastAiModelUsed(usedModelLabel);
      setShowStage2Panel(true);
      setActiveDocTab('tahap1_preview');

      appendRiwayatGenerator({
        JENIS: sourceMode === 'pdf' ? 'PDF' : 'Manual',
        JENJANG: meta.jenjang,
        KELAS: meta.kelas,
        SEMESTER: semFromTa,
        MAPEL: meta.mapel,
        JUMLAH: finalData.kartuSoal.length,
        STATUS: 'BERHASIL',
        CATATAN: `${meta.jenisAsesmen} (${usedModelLabel})`
      });

      Swal.fire({
        icon: 'success',
        title: 'Tahap 1 Selesai!',
        text: `${finalData.kartuSoal.length} Kisi-Kisi, Kartu Soal, & Rubrik disusun (${usedModelLabel}).`,
        timer: 2200,
        showConfirmButton: false
      });
    } catch {
      const metaFallback = buildCurrentMeta();
      const finalData = generateHeuristicTahap1(metaFallback, sourceMode === 'pdf' ? pdfExtractedText : '');
      const pkgId = `GEN-${metaFallback.mapel.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}-${Date.now().toString().slice(-4)}`;
      const semFromTa = metaFallback.ta.toLowerCase().includes('genap') ? 'Genap' : 'Ganjil';
      setActiveSemesterLabel(semFromTa);
      setActiveExcelFormat('topik');
      setTahap1Data(finalData);
      setGeneratedMeta(metaFallback);
      setErpSoalList(convertTahap1ToErpSoal(finalData, metaFallback, pkgId));
      setIsTahap1Generated(true);
      setLastAiModelUsed('Curriculum Heuristic Engine');
      setActiveDocTab('tahap1_preview');

      appendRiwayatGenerator({
        JENIS: sourceMode === 'pdf' ? 'PDF' : 'Manual',
        JENJANG: metaFallback.jenjang,
        KELAS: metaFallback.kelas,
        SEMESTER: semFromTa,
        MAPEL: metaFallback.mapel,
        JUMLAH: finalData.kartuSoal.length,
        STATUS: 'FALLBACK',
        CATATAN: `${metaFallback.jenisAsesmen} (Curriculum Heuristic Engine)`
      });
    } finally {
      setIsGeneratingStage1(false);
    }
  };

  // Batch Pipe Commit -> Converts directly into Stage 1 + ERP Soal List
  const handleCommitBatchToStage1 = () => {
    if (parsedBatchQuestions.length === 0) {
      Swal.fire({ icon: 'warning', title: 'Belum Ada Soal Valid', text: 'Tempelkan baris soal berpemisah pipa (|) terlebih dahulu.' });
      return;
    }
    const meta = buildCurrentMeta();
    const semFromTa = meta.ta.toLowerCase().includes('genap') ? 'Genap' : 'Ganjil';
    const enrichedBatch = parsedBatchQuestions.map((q, i) => ({
      ...q,
      MAPEL: q.MAPEL || meta.mapel,
      KELAS: q.KELAS || meta.kelas,
      semester: (q as any).semester || semFromTa,
      temaModul: q.temaModul || meta.jenisAsesmen,
      subKe: q.subKe ?? i + 1,
      kodeSubTugas: q.kodeSubTugas || batchMapelId || q.MAPEL_ID,
      topikSubTugas: q.topikSubTugas || meta.cp
    }));
    const converted = convertErpSoalListToTahap1(enrichedBatch, meta);
    setActiveSemesterLabel(semFromTa);
    setActiveExcelFormat('topik');
    setTahap1Data(converted);
    setGeneratedMeta({ ...meta, totalSoal: enrichedBatch.length });
    setErpSoalList(enrichedBatch);
    setIsTahap1Generated(true);
    setLastAiModelUsed('Batch Parser (Code.gs Format)');
    setActiveDocTab('doc1_naskah');

    appendRiwayatGenerator({
      JENIS: 'Batch',
      JENJANG: meta.jenjang,
      KELAS: meta.kelas,
      SEMESTER: semFromTa,
      MAPEL: meta.mapel,
      JUMLAH: enrichedBatch.length,
      STATUS: 'BERHASIL',
      CATATAN: `Batch Pipa (${batchMapelId || 'AUTO'})`
    });

    Swal.fire({
      icon: 'success',
      title: `${enrichedBatch.length} Soal Batch Dimuat!`,
      text: `Kisi-Kisi, Kartu Soal, Naskah ${paperSize}, LJS, dan Kunci Jawaban otomatis terbentuk.`,
      timer: 2200,
      showConfirmButton: false
    });
  };

  // MASTER_SILABUS Semester Handlers
  const handleCheckSingleSemesterTopic = async (topic: any) => {
    const res = await verifySilabusMaterial(topic.fileUrl || '');
    setTopicChecks((prev) => ({
      ...prev,
      [topic.id]: {
        id: topic.id,
        kodeSubTugas: topic.kodeSubTugas,
        topikSubTugas: topic.topikSubTugas,
        temaModul: topic.temaModul,
        subKe: topic.subKe,
        fileName: topic.fileName,
        fileUrl: topic.fileUrl,
        statusMateri: res.statusMateri,
        reason: res.reason,
        charCount: res.charCount
      }
    }));
    return res;
  };

  const handleVerifyAllSemesterTopics = async () => {
    if (semesterTopics.length === 0) return;
    setIsCheckingAllTopics(true);
    for (const topic of semesterTopics) {
      await handleCheckSingleSemesterTopic(topic);
    }
    setIsCheckingAllTopics(false);
  };

  const handleUploadTopicPdf = (topicId: string, file?: File) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      Swal.fire({ icon: 'warning', title: 'Format PDF Saja', text: 'Silakan pilih berkas PDF materi untuk topik ini.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const cleanB64 = result.includes(',') ? result.split(',')[1] : result;
      if (cleanB64) {
        setTopicManualPdfs((prev) => ({ ...prev, [topicId]: [cleanB64] }));
        setTopicManualNames((prev) => ({ ...prev, [topicId]: file.name }));
        setTopicChecks((prev) => ({
          ...prev,
          [topicId]: {
            id: topicId,
            kodeSubTugas: prev[topicId]?.kodeSubTugas || topicId,
            topikSubTugas: prev[topicId]?.topikSubTugas || '',
            statusMateri: 'TERVERIFIKASI',
            reason: `PDF lokal "${file.name}" siap dibaca.`,
            charCount: file.size
          }
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  const saveCbtPacketWithProtection = (
    packetTitle: string,
    basePkgId: string,
    resolvedMapel: string,
    resolvedKodeMapel: string,
    resolvedKelas: string,
    resolvedJenjang: string,
    resolvedSemester: string,
    soalItems: PenugasanSoalItem[],
    extraMeta: Record<string, any> = {}
  ) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('erp_bank_soal_wiped');
        localStorage.removeItem('bank_soal_purged_user_request_8_160');
      } catch {}
    }

    const cleanedSoalItems: PenugasanSoalItem[] = soalItems.map((q) => ({
      ...q,
      PERTANYAAN: stripQuestionTopicPrefix(q.PERTANYAAN || (q as any).pertanyaan || ''),
      pertanyaan: stripQuestionTopicPrefix((q as any).pertanyaan || q.PERTANYAAN || '')
    } as any));

    const existingBanksRaw = db.get<any>('cbt_bank_soal') || db.get<any>('BANK_SOAL') || [];
    const existingBanks = (Array.isArray(existingBanksRaw) ? existingBanksRaw : []).filter(
      (b: any) => b && (b.soalList || b.SoalJSON || b.BankSoalID || b.id) && !(b.SOAL_ID && !b.BankSoalID && !b.soalList)
    );
    const existingSame = existingBanks.find((b: any) => b.id === basePkgId || b.BankSoalID === basePkgId);
    const protection = existingSame ? isBankSoalProtected(existingSame.id) : { protected: false };
    const nextVersion = existingSame ? Number(existingSame.versiSoal || 1) + 1 : 1;
    const finalPkgId = protection.protected ? `${basePkgId}-V${nextVersion}` : basePkgId;

    const nowIso = new Date().toISOString();
    const cbtPacket = {
      id: finalPkgId,
      BankSoalID: finalPkgId,
      bankSoalId: finalPkgId,
      judul: packetTitle,
      Judul: packetTitle,
      namaPaket: packetTitle,
      NamaPaket: packetTitle,
      mapel: resolvedMapel,
      Mapel: resolvedMapel,
      kodeMapel: resolvedKodeMapel,
      kelas: resolvedKelas,
      Kelas: resolvedKelas,
      jenjang: resolvedJenjang,
      Jenjang: resolvedJenjang,
      semester: resolvedSemester,
      Semester: resolvedSemester,
      tahunAjaran: semTahunAjaran,
      TahunAjaran: semTahunAjaran,
      versiSoal: nextVersion,
      statusValidasi: extraMeta.statusValidasi || 'TERVALIDASI',
      statusMateri: extraMeta.statusMateri || 'TERVERIFIKASI',
      status: extraMeta.status || 'Siap Digunakan',
      Status: extraMeta.status || 'Siap Digunakan',
      isPublished: extraMeta.isPublished ?? true,
      textOnlyVerified: true,
      jumlahSoal: cleanedSoalItems.length,
      JumlahSoal: cleanedSoalItems.length,
      totalBobot: extraMeta.totalBobot || cleanedSoalItems.reduce((s, q) => s + (Number(q.BOBOT) || 0), 0) || 100,
      soalList: cleanedSoalItems,
      SoalJSON: JSON.stringify(cleanedSoalItems),
      createdAt: nowIso.slice(0, 10),
      updatedAt: nowIso.slice(0, 10),
      UpdatedAt: nowIso,
      _savedLocalAt: Date.now(),
      _isLocalUserCreated: true,
      ...extraMeta
    };

    const filteredBanks = existingBanks.filter((b: any) => b.id !== finalPkgId && b.BankSoalID !== finalPkgId);
    const nextBanks = [cbtPacket, ...filteredBanks];
    db.set('cbt_bank_soal', nextBanks);
    db.set('BANK_SOAL', nextBanks);
    db.set('bank_soal', nextBanks);
    db.set('cbt_questions', nextBanks);

    // Individual questions MUST ONLY go to cbt_exam_questions / soal / SOAL (NEVER cbt_questions!)
    const existingExamSoal = (db.get<any>('cbt_exam_questions') || db.get<any>('SOAL') || []).filter(
      (q: any) => q && q.BankSoalID !== finalPkgId && q.bankSoalId !== finalPkgId
    );
    const mappedSoal = cleanedSoalItems.map((q, qIdx) => {
      const qNum = Number((q as any).id || (q as any).NomorSoal || q.subKe || qIdx + 1);
      const qDetailId = (q as any).DetailSoalID || q.SOAL_ID || `SOAL-${finalPkgId}-${qNum}`;
      let optsArr: any[] = [];
      try {
        optsArr = Array.isArray(q.Options) ? q.Options : JSON.parse(String(q.Options || '[]'));
      } catch {
        optsArr = [];
      }
      return {
        ...q,
        id: qNum,
        DetailSoalID: qDetailId,
        SOAL_ID: q.SOAL_ID || qDetailId,
        BankSoalID: finalPkgId,
        bankSoalId: finalPkgId,
        UjianID: finalPkgId,
        NomorSoal: qNum,
        Pertanyaan: q.PERTANYAAN,
        pertanyaan: q.PERTANYAAN,
        TipeSoal: q.TIPE || 'PG',
        tipe: q.TIPE || 'PG',
        PilihanA: typeof optsArr[0] === 'string' ? optsArr[0] : '',
        PilihanB: typeof optsArr[1] === 'string' ? optsArr[1] : '',
        PilihanC: typeof optsArr[2] === 'string' ? optsArr[2] : '',
        PilihanD: typeof optsArr[3] === 'string' ? optsArr[3] : '',
        PilihanE: typeof optsArr[4] === 'string' ? optsArr[4] : '',
        KunciJawaban: typeof q.CorrectAnswer === 'string' ? q.CorrectAnswer : JSON.stringify(q.CorrectAnswer || ''),
        Bobot: Number(q.BOBOT || 5),
        MataPelajaran: q.MAPEL || resolvedMapel,
        Kelas: q.KELAS || resolvedKelas,
        Jenjang: resolvedJenjang,
        versiSoal: nextVersion,
        GAMBAR_URL: q.GAMBAR_URL || ''
      };
    });
    const nextExamSoal = [...mappedSoal, ...existingExamSoal];
    db.set('cbt_exam_questions', nextExamSoal);
    db.set('soal', nextExamSoal);
    db.set('SOAL', nextExamSoal);

    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_bank_soal' } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_questions' } }));
    setLastSavedCbtPacket(cbtPacket);
    onTasksUpdated?.(nextBanks, cleanedSoalItems);

    const syncPromise = saveBankPackageDirect(cbtPacket).catch((err) => ({
      success: false,
      message: err?.message || 'Gagal menyinkronkan ke Google Spreadsheet'
    }));

    return { cbtPacket, nextVersion, protection, syncPromise };
  };

  const handleGenerateSemesterPackage = async () => {
    if (!mapel || semesterTopics.length === 0) {
      Swal.fire({
        icon: 'info',
        title: 'Pilih Cakupan Materi Semester',
        text: `Pilih Semester, Kelas, dan Mata Pelajaran (Sesuai Kelas ${kelas}) yang memiliki topik di MASTER_SILABUS.`
      });
      return;
    }

    const firstTopic = semesterTopics[0];
    const resolvedJenjang = jenjang || firstTopic?.Jenjang || inferJenjangFromKelas(kelas || '4');
    const resolvedKelas = selectedKelasNum || kelas || firstTopic?.kelas || '4';
    const resolvedKodeMapel = firstTopic?.kodeMapel || mapel.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase();

    const targetTotal = Math.max(5, totalSoal || 30);
    const activeComp = isAllocationValid
      ? {
          pg: countPG,
          pgKompleks: countPgKompleks,
          bs: countBS,
          jodoh: countJodoh,
          esai: countIsian + countUraian
        }
      : computeProportionalComposition(targetTotal);

    setIsGeneratingSemester(true);
    setLastSemesterResult(null);

    let genRes = await generateCbtSemesterSoal({
      tahunAjaran: semTahunAjaran,
      semester: semSemester,
      jenjang: resolvedJenjang,
      kelas: resolvedKelas,
      kodeMapel: resolvedKodeMapel,
      namaMapel: mapel,
      jumlahSoal: targetTotal,
      composition: activeComp,
      topics: semesterTopics,
      pdfBase64Map: topicManualPdfs
    });

    setIsGeneratingSemester(false);
    setLastSemesterResult(genRes);

    if (Array.isArray(genRes.topicStatusList) && genRes.topicStatusList.length > 0) {
      const updatedMap: Record<string, TopicVerificationStatus> = {};
      genRes.topicStatusList.forEach((st) => {
        updatedMap[st.id] = st;
      });
      setTopicChecks((prev) => ({ ...prev, ...updatedMap }));
    }

    if (!genRes.success || !genRes.soalList || genRes.soalList.length === 0) {
      appendRiwayatGenerator({
        JENIS: 'Semester',
        JENJANG: resolvedJenjang,
        KELAS: resolvedKelas,
        SEMESTER: semSemester,
        MAPEL: mapel,
        JUMLAH: 0,
        STATUS: 'GAGAL',
        CATATAN: genRes.error || 'Materi PDF belum dapat diakses.'
      });
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyusun Soal Semester',
        text: genRes.error || 'Materi PDF belum dapat diakses. Gunakan tombol Uji Materi atau unggah PDF manual.'
      });
      return;
    }

    const topicSummaryNames = Array.from(
      new Set(genRes.topicStatusList.filter((t) => t.statusMateri === 'TERVERIFIKASI').map((t) => t.topikSubTugas))
    );
    const packetTitle = `Ujian Semester ${semSemester} ${semTahunAjaran} — ${mapel} (${resolvedJenjang} Kelas ${resolvedKelas})`;
    const basePkgId = `CBT-SEM-${semTahunAjaran.replace(/[^0-9]/g, '')}-${semSemester.toUpperCase()}-${resolvedKodeMapel}-K${resolvedKelas.replace(/\s+/g, '')}`;

    const enrichedSemesterSoal = genRes.soalList.map((item) => ({
      ...item,
      PERTANYAAN: stripQuestionTopicPrefix(item.PERTANYAAN || (item as any).pertanyaan || ''),
      pertanyaan: stripQuestionTopicPrefix((item as any).pertanyaan || item.PERTANYAAN || ''),
      MAPEL: item.MAPEL || mapel,
      KELAS: item.KELAS || resolvedKelas,
      semester: (item as any).semester || semSemester
    }));

    const { cbtPacket, nextVersion, protection, syncPromise } = saveCbtPacketWithProtection(
      packetTitle,
      basePkgId,
      mapel,
      resolvedKodeMapel,
      resolvedKelas,
      resolvedJenjang,
      semSemester,
      enrichedSemesterSoal,
      {
        jenisUjian: semSemester === 'Ganjil' ? 'SAS Ganjil' : 'SAS Genap',
        topik: topicSummaryNames.join(' · '),
        topikSubTugas: topicSummaryNames.join(', '),
        temaModul: `Cakupan Semester ${semSemester} (${genRes.coveredTopicsCount}/${genRes.totalTopicsCount} Topik Silabus)`,
        statusValidasi: genRes.statusValidasi,
        statusMateri: genRes.partialCoverageWarning ? 'SEBAGIAN_TERVERIFIKASI' : 'TERVERIFIKASI',
        status: genRes.statusValidasi === 'TERVALIDASI' ? 'Siap Digunakan' : 'DRAFT',
        isPublished: genRes.statusValidasi === 'TERVALIDASI',
        topicStatusList: genRes.topicStatusList,
        composition: genRes.composition
      }
    );

    const sheetSyncRes = await syncPromise;

    setJenisAsesmen(semSemester === 'Ganjil' ? 'Sumatif Akhir Semester (SAS) Ganjil' : 'Sumatif Akhir Semester (SAS) Genap');
    setCpMateri(topicSummaryNames.join(', ') || mapel);
    setActiveSemesterLabel(semSemester);
    setActiveExcelFormat('semester');

    const projectedMeta: AssessmentMeta = {
      ...buildCurrentMeta(),
      mapel,
      kelas: resolvedKelas,
      jenjang: resolvedJenjang,
      fase: inferFaseFromKelas(resolvedKelas),
      jenisAsesmen: semSemester === 'Ganjil' ? 'Sumatif Akhir Semester (SAS) Ganjil' : 'Sumatif Akhir Semester (SAS) Genap',
      totalSoal: enrichedSemesterSoal.length,
      cp: topicSummaryNames.join(', ') || mapel
    };
    setTahap1Data(convertErpSoalListToTahap1(enrichedSemesterSoal, projectedMeta));
    setGeneratedMeta(projectedMeta);
    setErpSoalList(enrichedSemesterSoal);
    setIsTahap1Generated(true);
    setLastAiModelUsed(genRes.modelUsed || 'Gemini AI Semester');
    setActiveDocTab('doc1_naskah');

    appendRiwayatGenerator({
      JENIS: 'Semester',
      JENJANG: resolvedJenjang,
      KELAS: resolvedKelas,
      SEMESTER: semSemester,
      MAPEL: mapel,
      JUMLAH: enrichedSemesterSoal.length,
      STATUS: genRes.statusValidasi === 'TERVALIDASI' ? 'BERHASIL' : 'SEBAGIAN',
      CATATAN: `Cakupan ${genRes.coveredTopicsCount}/${genRes.totalTopicsCount} topik • v${nextVersion} (${genRes.modelUsed || 'AI'})`
    });

    Swal.fire({
      icon: genRes.statusValidasi === 'TERVALIDASI' ? 'success' : 'warning',
      title: `Paket Soal Semester ${semSemester} Tersimpan!`,
      html: `
        <div class="text-left text-xs space-y-2 text-slate-600">
          <p><strong>${cbtPacket.judul}</strong> (${enrichedSemesterSoal.length} butir soal, v${nextVersion}${protection.protected ? ' versi baru' : ''})</p>
          <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <div>📍 <strong>Menu Aplikasi:</strong> <code>7. Manajemen Ujian → Bank Soal Ujian</code> &amp; <code>6. E-Learning → Bank Soal</code></div>
            <div>📊 <strong>Google Spreadsheet:</strong> Sheet <code>BANK_SOAL</code> (paket) &amp; Sheet <code>SOAL</code> (butir soal)</div>
            <div>🔄 <strong>Status Sync Sheet:</strong> ${sheetSyncRes?.success ? '<span class="text-emerald-700 font-bold">Berhasil tersimpan ke Google Sheets</span>' : `<span class="text-amber-700 font-bold">Tersimpan di aplikasi lokal (${sheetSyncRes?.message || 'sinkronisasi otomatis tertunda'})</span>`}</div>
          </div>
          <p class="text-[11px] text-slate-500">Siap dicetak (${paperSize}), ekspor Excel, atau dijadikan Penugasan KBM (Sheet <code>TUGAS</code>).</p>
        </div>
      `,
      confirmButtonColor: '#2563eb'
    });
  };

  // Batch 20-soal Per Topik MASTER_SILABUS
  const runBatchSilabusGeneration = async (targetRows: any[]) => {
    if (targetRows.length === 0) {
      Swal.fire({ icon: 'info', title: 'Pilih Baris Silabus', text: 'Centang minimal 1 baris MASTER_SILABUS.' });
      return;
    }

    stopFlagRef.current = false;
    setIsRunningBatchSilabus(true);
    setStatsBar({ total: targetRows.length, done: 0, success: 0, blocked: 0, failed: 0 });

    let workingTugasList = [...(db.get<any>('tugas_kbm') || existingTugasList || [])];
    let workingBankSoal = [...(db.get<PenugasanSoalItem>('soal_penugasan_master') || [])];
    const accQuestions: PenugasanSoalItem[] = [];
    let doneCount = 0;
    let successCount = 0;
    let blockedCount = 0;
    let failedCount = 0;

    for (const row of targetRows) {
      if (stopFlagRef.current) break;
      const existing = existingTaskMap.get(row.kodeSubTugas) || existingTaskMap.get(row.id);
      const hasHistory =
        hasExistingSubmissionsForTask(row.kodeSubTugas) ||
        (existing && hasExistingSubmissionsForTask(existing.id));

      if (hasHistory) {
        doneCount++;
        blockedCount++;
        appendRiwayatGenerator({
          JENIS: 'Per-Topik',
          JENJANG: row.Jenjang || inferJenjangFromKelas(row.kelas),
          KELAS: row.kelas,
          SEMESTER: normalizeSemesterLabel(row.semester) || row.semester || '-',
          MAPEL: row.NamaMapel,
          JUMLAH: 0,
          STATUS: 'TERKUNCI',
          CATATAN: `[${row.kodeSubTugas}] ${row.topikSubTugas} — Terkunci ada riwayat siswa`
        });
        setBatchProgress((prev) => ({
          ...prev,
          [row.id]: {
            silabusId: row.id,
            kodeSubTugas: row.kodeSubTugas,
            judul: row.topikSubTugas,
            mapel: row.NamaMapel,
            kelas: row.kelas,
            status: 'TERKUNCI_ADA_RIWAYAT',
            message: 'Terkunci: sudah ada pengumpulan siswa.'
          }
        }));
        setStatsBar({ total: targetRows.length, done: doneCount, success: successCount, blocked: blockedCount, failed: failedCount });
        continue;
      }

      setBatchProgress((prev) => ({
        ...prev,
        [row.id]: {
          silabusId: row.id,
          kodeSubTugas: row.kodeSubTugas,
          judul: row.topikSubTugas,
          mapel: row.NamaMapel,
          kelas: row.kelas,
          status: 'PROSES',
          message: 'Menyusun 20 soal teks murni dari materi silabus...'
        }
      }));

      let genRes = await generateSilabus20Soal(row);

      doneCount++;
      const resolvedRowSem = normalizeSemesterLabel(row.semester) || row.semester || 'Ganjil';
      if (!genRes.success || !genRes.soalList) {
        const isUnreadable = genRes.statusMateri === 'MATERI_TIDAK_DAPAT_DIAKSES';
        if (isUnreadable) blockedCount++;
        else failedCount++;

        appendRiwayatGenerator({
          JENIS: 'Per-Topik',
          JENJANG: row.Jenjang || inferJenjangFromKelas(row.kelas),
          KELAS: row.kelas,
          SEMESTER: resolvedRowSem,
          MAPEL: row.NamaMapel,
          JUMLAH: 0,
          STATUS: isUnreadable ? 'MATERI_TIDAK_DAPAT_DIAKSES' : 'GAGAL',
          CATATAN: `[${row.kodeSubTugas}] ${row.topikSubTugas} — ${genRes.error || 'Gagal'}`
        });

        setBatchProgress((prev) => ({
          ...prev,
          [row.id]: {
            silabusId: row.id,
            kodeSubTugas: row.kodeSubTugas,
            judul: row.topikSubTugas,
            mapel: row.NamaMapel,
            kelas: row.kelas,
            status: isUnreadable ? 'MATERI_TIDAK_DAPAT_DIAKSES' : 'GAGAL',
            message: genRes.error || 'Gagal menyusun soal.'
          }
        }));
      } else {
        successCount++;
        const enrichedTopicSoal = genRes.soalList.map((q) => ({
          ...q,
          PERTANYAAN: stripQuestionTopicPrefix(q.PERTANYAAN || (q as any).pertanyaan || ''),
          pertanyaan: stripQuestionTopicPrefix((q as any).pertanyaan || q.PERTANYAAN || ''),
          MAPEL: q.MAPEL || row.NamaMapel,
          temaModul: q.temaModul || row.temaModul || '',
          subKe: q.subKe ?? row.subKe ?? 1,
          kodeSubTugas: q.kodeSubTugas || row.kodeSubTugas,
          topikSubTugas: q.topikSubTugas || row.topikSubTugas,
          KELAS: q.KELAS || row.kelas,
          semester: (q as any).semester || resolvedRowSem
        }));

        const taskId = existing?.id || `TGS-${row.kodeSubTugas}`;
        const prevVersion = Number(existing?.versiSoal || 0);
        const readyTask = {
          ...(existing || {}),
          id: taskId,
          silabusId: row.id,
          kodeSubTugas: row.kodeSubTugas,
          judul: row.topikSubTugas,
          mapel: row.NamaMapel,
          kelas: row.kelas,
          jenjang: row.Jenjang,
          semester: resolvedRowSem,
          temaModul: row.temaModul,
          subKe: String(row.subKe || 1),
          fileUrl: row.fileUrl,
          fileName: row.fileName,
          statusMateri: 'TERVERIFIKASI',
          status: 'DRAFT',
          versiSoal: prevVersion + 1,
          isAutoGrading: true,
          totalSoal: enrichedTopicSoal.length,
          totalBobot: 100,
          tenggat: existing?.tenggat || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
          kumpul: existing?.kumpul || 0,
          totalSiswa: existing?.totalSiswa || 0,
          avg: existing?.avg || 0,
          createdAt: existing?.createdAt || new Date().toISOString().slice(0, 10),
          soalList: enrichedTopicSoal
        };

        workingTugasList = [readyTask, ...workingTugasList.filter((t) => t.id !== taskId && t.kodeSubTugas !== row.kodeSubTugas)];
        workingBankSoal = [
          ...enrichedTopicSoal,
          ...workingBankSoal.filter((q) => q.MAPEL_ID !== row.kodeSubTugas && q.MAPEL_ID !== taskId)
        ];
        accQuestions.push(...enrichedTopicSoal);

        if (!isCbtMode) {
          db.set('tugas_kbm', workingTugasList);
          db.set('soal_penugasan_master', workingBankSoal);
        } else {
          const cbtPkgId = `CBT-PKG-${row.kodeSubTugas}`;
          saveCbtPacketWithProtection(
            row.topikSubTugas,
            cbtPkgId,
            row.NamaMapel,
            row.kodeMapel || row.NamaMapel.slice(0, 6).toUpperCase(),
            row.kelas,
            row.Jenjang,
            resolvedRowSem,
            enrichedTopicSoal,
            { silabusId: row.id, kodeSubTugas: row.kodeSubTugas, status: 'Siap Digunakan', temaModul: row.temaModul }
          );
        }

        // Load latest generated topic into Stage 1 + Stage 2 viewer!
        const topicMeta: AssessmentMeta = {
          ...buildCurrentMeta(),
          mapel: row.NamaMapel,
          kelas: row.kelas || kelas,
          jenjang: row.Jenjang || inferJenjangFromKelas(row.kelas || kelas),
          fase: inferFaseFromKelas(row.kelas || kelas),
          totalSoal: enrichedTopicSoal.length,
          cp: row.topikSubTugas
        };
        setActiveSemesterLabel(resolvedRowSem);
        setActiveExcelFormat('topik');
        setTahap1Data(convertErpSoalListToTahap1(enrichedTopicSoal, topicMeta));
        setGeneratedMeta(topicMeta);
        setErpSoalList(enrichedTopicSoal);
        setIsTahap1Generated(true);
        setLastAiModelUsed(genRes.modelUsed || 'MASTER_SILABUS AI');

        appendRiwayatGenerator({
          JENIS: 'Per-Topik',
          JENJANG: row.Jenjang || inferJenjangFromKelas(row.kelas),
          KELAS: row.kelas,
          SEMESTER: resolvedRowSem,
          MAPEL: row.NamaMapel,
          JUMLAH: enrichedTopicSoal.length,
          STATUS: 'BERHASIL',
          CATATAN: `[${row.kodeSubTugas}] ${row.topikSubTugas} (${genRes.modelUsed || 'AI'})`
        });

        setBatchProgress((prev) => ({
          ...prev,
          [row.id]: {
            silabusId: row.id,
            kodeSubTugas: row.kodeSubTugas,
            judul: row.topikSubTugas,
            mapel: row.NamaMapel,
            kelas: row.kelas,
            status: 'DRAFT_SIAP',
            message: `${enrichedTopicSoal.length} soal tersimpan & siap dicetak / ekspor.`
          }
        }));
      }

      setStatsBar({ total: targetRows.length, done: doneCount, success: successCount, blocked: blockedCount, failed: failedCount });
    }

    onTasksUpdated?.(workingTugasList, accQuestions);
    setIsRunningBatchSilabus(false);
  };

  // Explicit Save Buttons to ERP Modules (Bank Soal CBT or Tugas KBM)
  const handleSaveToBankSoalCbt = async () => {
    if (!generatedMeta || erpSoalList.length === 0) {
      Swal.fire({ icon: 'info', title: 'Belum Ada Soal', text: 'Susun Tahap 1 atau muat soal Batch/Silabus terlebih dahulu.' });
      return;
    }
    const basePkgId = `CBT-GEN-${generatedMeta.mapel.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}-K${generatedMeta.kelas.replace(/\s+/g, '')}`;
    const packetTitle = `${generatedMeta.jenisAsesmen} — ${generatedMeta.mapel} (Kelas ${generatedMeta.kelas})`;
    const { cbtPacket, nextVersion, protection, syncPromise } = saveCbtPacketWithProtection(
      packetTitle,
      basePkgId,
      generatedMeta.mapel,
      generatedMeta.mapel.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase(),
      generatedMeta.kelas,
      generatedMeta.jenjang,
      activeSemesterLabel || settings?.semester || 'Ganjil',
      erpSoalList,
      { temaModul: generatedMeta.cp, jenisUjian: generatedMeta.jenisAsesmen }
    );

    const sheetSyncRes = await syncPromise;

    Swal.fire({
      icon: 'success',
      title: 'Tersimpan ke Bank Soal CBT!',
      html: `
        <div class="text-left text-xs space-y-2 text-slate-600">
          <p>Paket <strong>"${cbtPacket.judul}"</strong> (<code>${cbtPacket.id}</code> · v${nextVersion}${protection.protected ? ' versi baru otomatis' : ''}, ${erpSoalList.length} soal) siap dipakai.</p>
          <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <div>📍 <strong>Menu Aplikasi:</strong> <code>7. Manajemen Ujian → Bank Soal Ujian</code>, <code>6. E-Learning → Bank Soal</code>, &amp; modal <code>Bank Soal</code> di Penugasan</div>
            <div>📊 <strong>Google Spreadsheet:</strong> Sheet <code>BANK_SOAL</code> &amp; Sheet <code>SOAL</code></div>
            <div>🔄 <strong>Status Sync Sheet:</strong> ${sheetSyncRes?.success ? '<span class="text-emerald-700 font-bold">Berhasil disimpan ke Google Sheets</span>' : `<span class="text-amber-700 font-bold">Tersimpan di aplikasi lokal (${sheetSyncRes?.message || 'menunggu sinkronisasi Sheet'})</span>`}</div>
          </div>
          <p class="text-[11px] text-slate-500">Ingin langsung terbit sebagai tugas harian siswa? Klik tombol <strong>"Simpan ke Penugasan KBM"</strong> (tersimpan ke Sheet <code>TUGAS</code>).</p>
        </div>
      `
    });
  };

  const handleSaveToPenugasanKbm = () => {
    if (!generatedMeta || erpSoalList.length === 0) {
      Swal.fire({ icon: 'info', title: 'Belum Ada Soal', text: 'Susun Tahap 1 terlebih dahulu.' });
      return;
    }
    const taskId = batchMapelId.trim() || `TGS-GEN-${generatedMeta.mapel.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}-K${generatedMeta.kelas.replace(/\s+/g, '')}`;
    if (hasExistingSubmissionsForTask(taskId)) {
      Swal.fire({
        icon: 'warning',
        title: 'Tugas Memiliki Riwayat Siswa',
        text: `Kode tugas "${taskId}" sudah memiliki pengumpulan siswa. Gunakan Kode Mapel/Tugas baru agar data nilai historis aman.`
      });
      return;
    }

    const cleanedTaskSoal = erpSoalList.map((q) => ({
      ...q,
      PERTANYAAN: stripQuestionTopicPrefix(q.PERTANYAAN || (q as any).pertanyaan || '')
    }));

    const totalBobot = cleanedTaskSoal.reduce((s, q) => s + (Number(q.BOBOT) || 0), 0) || 100;
    const newTask = {
      id: taskId,
      kodeSubTugas: taskId,
      judul: `${generatedMeta.jenisAsesmen} ${generatedMeta.mapel}`,
      mapel: generatedMeta.mapel,
      kelas: generatedMeta.kelas,
      jenjang: generatedMeta.jenjang,
      jenisTugas: 'Kuis / Ujian',
      deskripsi: generatedMeta.cp,
      status: 'DITERBITKAN',
      isPublished: true,
      isAutoGrading: true,
      totalSoal: cleanedTaskSoal.length,
      totalBobot,
      tenggat: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      kumpul: 0,
      totalSiswa: 0,
      avg: 0,
      createdAt: new Date().toISOString().slice(0, 10),
      soalList: cleanedTaskSoal
    };

    const existingTugas = db.get<any>('tugas_kbm') || existingTugasList || [];
    const nextTugas = [newTask, ...existingTugas.filter((t: any) => t.id !== taskId)];
    db.set('tugas_kbm', nextTugas);
    db.set('TUGAS', nextTugas);

    const existingMaster = db.get<PenugasanSoalItem>('soal_penugasan_master') || [];
    const nextMaster = [...cleanedTaskSoal, ...existingMaster.filter((q) => q.MAPEL_ID !== taskId)];
    db.set('soal_penugasan_master', nextMaster);

    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'tugas_kbm' } }));
    onTasksUpdated?.(nextTugas, cleanedTaskSoal);
    Swal.fire({
      icon: 'success',
      title: 'Tersimpan ke Penugasan KBM!',
      html: `
        <div class="text-left text-xs space-y-1.5 text-slate-600">
          <p>Tugas <strong>"${newTask.judul}"</strong> (${cleanedTaskSoal.length} soal) telah diterbitkan ke Kelas ${generatedMeta.kelas}.</p>
          <p>📍 <strong>Menu:</strong> <code>6. E-Learning → Penugasan</code> &bull; 📊 <strong>Sheet:</strong> <code>TUGAS</code></p>
        </div>
      `
    });
  };

  // Document Utility Actions (Copy Text, Word .doc Export, Excel .xlsx Export, Print A4/F4)
  const copyActiveDocumentText = () => {
    const el = docContainerRef.current;
    if (!el || !el.innerText.trim()) {
      Swal.fire({ icon: 'warning', title: 'Dokumen Kosong', text: 'Generate dokumen terlebih dahulu.' });
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = el.innerText;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand('copy');
      Swal.fire({ icon: 'success', title: 'Teks Disalin!', text: 'Seluruh isi dokumen aktif berhasil disalin.', timer: 1800, showConfirmButton: false });
    } catch {
      Swal.fire({ icon: 'error', title: 'Gagal Menyalin', text: 'Clipboard browser diblokir.' });
    } finally {
      document.body.removeChild(ta);
    }
  };

  const handlePrintWithPaperSize = () => {
    let styleEl = document.getElementById('generator-dynamic-page-size-style') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'generator-dynamic-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent =
      paperSize === 'F4'
        ? `@media print { @page { size: 215mm 330mm; margin: 12mm; } }`
        : `@media print { @page { size: A4 portrait; margin: 12mm; } }`;
    setTimeout(() => {
      window.print();
    }, 80);
  };

  const exportToWordDocx = () => {
    const el = docContainerRef.current;
    if (!el || !el.innerHTML.trim()) {
      Swal.fire({ icon: 'warning', title: 'Belum Ada Dokumen', text: 'Generate dokumen terlebih dahulu.' });
      return;
    }
    const meta = generatedMeta || buildCurrentMeta();
    const docName = `Asesmen_${meta.mapel.replace(/[^A-Za-z0-9]/g, '_')}_Kelas${meta.kelas}_${paperSize}_${activeDocTab}.doc`;
    const wordPageSize = paperSize === 'F4' ? '215mm 330mm' : '595.3pt 841.9pt';
    const htmlDoc = `
      <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
      <head>
        <meta charset='utf-8'>
        <title>${docName}</title>
        <style>
          @page Section1 { size: ${wordPageSize}; margin: 1.8cm 1.8cm; }
          div.Section1 { page: Section1; }
          body { font-family: 'Times New Roman', serif; font-size: 11pt; line-height: 1.35; color: #000; }
          table { border-collapse: collapse; width: 100%; margin-bottom: 10pt; }
          th, td { border: 1px solid #000; padding: 4pt 6pt; font-size: 10pt; vertical-align: top; }
          .kop-border-double { border-bottom: 3px double #000; padding-bottom: 6pt; margin-bottom: 10pt; }
        </style>
      </head>
      <body><div class="Section1">${el.innerHTML}</div></body>
      </html>
    `;
    const blob = new Blob(['\ufeff' + htmlDoc], { type: 'application/msword;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = docName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  };

  const exportToExcelWorkbook = (formatType: ExcelFormatType = activeExcelFormat) => {
    const meta = generatedMeta || buildCurrentMeta();
    const resolvedSem = activeSemesterLabel || (meta.ta.toLowerCase().includes('genap') ? 'Genap' : 'Ganjil');
    const sourceItems: PenugasanSoalItem[] =
      erpSoalList.length > 0
        ? erpSoalList
        : tahap1Data
        ? convertTahap1ToErpSoal(
            tahap1Data,
            meta,
            `GEN-${meta.mapel.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}-K${meta.kelas}`
          )
        : [];

    if (sourceItems.length === 0 && riwayatList.length === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Belum Ada Soal atau Riwayat',
        text: 'Generate soal terlebih dahulu sebelum mengekspor ke Excel.'
      });
      return;
    }

    const wb = XLSX.utils.book_new();

    if (formatType === 'topik') {
      const headersTopik = [
        'SOAL_ID',
        'MAPEL_ID',
        'TIPE',
        'PERTANYAAN',
        'GAMBAR_URL',
        'Options',
        'CorrectAnswer',
        'IsRequired',
        'BOBOT',
        'MAPEL',
        'tema Modul',
        'sub Ke',
        'kode Sub Tugas',
        'topik Sub Tugas',
        'KELAS',
        'semester'
      ];
      const rowsTopik = sourceItems.map((q, idx) => ({
        SOAL_ID: q.SOAL_ID || `Q-${idx + 1}`,
        MAPEL_ID: q.MAPEL_ID || q.kodeSubTugas || '-',
        TIPE: q.TIPE || 'PG',
        PERTANYAAN: q.PERTANYAAN || '',
        GAMBAR_URL: q.GAMBAR_URL || '',
        Options: typeof q.Options === 'string' ? q.Options : JSON.stringify(q.Options || []),
        CorrectAnswer: q.CorrectAnswer ?? q.KUNCI ?? '',
        IsRequired: q.IsRequired ?? true,
        BOBOT: Number(q.BOBOT ?? q.POIN ?? 5),
        MAPEL: q.MAPEL || meta.mapel,
        'tema Modul': q.temaModul || meta.jenisAsesmen || '',
        'sub Ke': q.subKe ?? idx + 1,
        'kode Sub Tugas': q.kodeSubTugas || q.MAPEL_ID || '',
        'topik Sub Tugas': q.topikSubTugas || meta.cp || '',
        KELAS: q.KELAS || meta.kelas,
        semester: (q as any).semester || resolvedSem
      }));
      const wsTopik = XLSX.utils.json_to_sheet(rowsTopik, { header: headersTopik });
      wsTopik['!cols'] = [
        { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 48 }, { wch: 22 }, { wch: 36 },
        { wch: 24 }, { wch: 11 }, { wch: 8 }, { wch: 22 }, { wch: 24 }, { wch: 8 },
        { wch: 18 }, { wch: 30 }, { wch: 10 }, { wch: 12 }
      ];
      XLSX.utils.book_append_sheet(wb, wsTopik, 'SOAL_PER_TOPIK');
    } else {
      const headersSemester = [
        'SOAL_ID',
        'MAPEL_ID',
        'TIPE',
        'PERTANYAAN',
        'GAMBAR_URL',
        'Options',
        'CorrectAnswer',
        'IsRequired',
        'BOBOT',
        'MAPEL',
        'KELAS',
        'semester'
      ];
      const rowsSemester = sourceItems.map((q, idx) => ({
        SOAL_ID: q.SOAL_ID || `Q-${idx + 1}`,
        MAPEL_ID: q.MAPEL_ID || q.kodeSubTugas || '-',
        TIPE: q.TIPE || 'PG',
        PERTANYAAN: q.PERTANYAAN || '',
        GAMBAR_URL: q.GAMBAR_URL || '',
        Options: typeof q.Options === 'string' ? q.Options : JSON.stringify(q.Options || []),
        CorrectAnswer: q.CorrectAnswer ?? q.KUNCI ?? '',
        IsRequired: q.IsRequired ?? true,
        BOBOT: Number(q.BOBOT ?? q.POIN ?? 5),
        MAPEL: q.MAPEL || meta.mapel,
        KELAS: q.KELAS || meta.kelas,
        semester: (q as any).semester || resolvedSem
      }));
      const wsSemester = XLSX.utils.json_to_sheet(rowsSemester, { header: headersSemester });
      wsSemester['!cols'] = [
        { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 48 }, { wch: 22 }, { wch: 36 },
        { wch: 24 }, { wch: 11 }, { wch: 8 }, { wch: 22 }, { wch: 10 }, { wch: 12 }
      ];
      XLSX.utils.book_append_sheet(wb, wsSemester, 'SOAL_SEMESTER');
    }

    // Unified single RIWAYAT_GENERATOR sheet (Per-Topik & Semester)
    const riwayatHeaders = ['WAKTU', 'JENIS', 'JENJANG', 'KELAS', 'SEMESTER', 'MAPEL', 'JUMLAH', 'STATUS', 'CATATAN'];
    const riwayatRows = riwayatList.map((r) => ({
      WAKTU: r.WAKTU,
      JENIS: r.JENIS,
      JENJANG: r.JENJANG,
      KELAS: r.KELAS,
      SEMESTER: r.SEMESTER,
      MAPEL: r.MAPEL,
      JUMLAH: r.JUMLAH,
      STATUS: r.STATUS,
      CATATAN: r.CATATAN
    }));
    const wsRiwayat = XLSX.utils.json_to_sheet(riwayatRows, { header: riwayatHeaders });
    wsRiwayat['!cols'] = [
      { wch: 20 }, { wch: 12 }, { wch: 18 }, { wch: 10 }, { wch: 12 },
      { wch: 24 }, { wch: 9 }, { wch: 22 }, { wch: 44 }
    ];
    XLSX.utils.book_append_sheet(wb, wsRiwayat, 'RIWAYAT_GENERATOR');

    const safeMapel = meta.mapel.replace(/[^A-Za-z0-9_-]+/g, '_');
    const safeKelas = String(meta.kelas || '-').replace(/[^A-Za-z0-9_-]+/g, '_');
    const fileLabel = formatType === 'semester' ? 'Semester' : 'Per_Topik';
    XLSX.writeFile(
      wb,
      `Soal_${fileLabel}_${safeMapel}_Kelas_${safeKelas}_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  const metaForView = useMemo(() => {
    if (!generatedMeta) return buildCurrentMeta();
    return {
      ...generatedMeta,
      ta: taSemester.trim() || generatedMeta.ta,
      tanggal: tanggalUjian.trim() || generatedMeta.tanggal,
      guru: guruPengampu.trim() || generatedMeta.guru,
      nipGuru: nipGuru.trim() || generatedMeta.nipGuru
    };
  }, [generatedMeta, taSemester, tanggalUjian, guruPengampu, nipGuru]);

  const pgList = useMemo(() => (tahap1Data?.kartuSoal || []).filter((k) => k.bentuk === 'Pilihan Ganda'), [tahap1Data]);
  const pgKompleksList = useMemo(() => (tahap1Data?.kartuSoal || []).filter((k) => k.bentuk === 'PG Kompleks'), [tahap1Data]);
  const bsList = useMemo(() => (tahap1Data?.kartuSoal || []).filter((k) => k.bentuk === 'Benar / Salah'), [tahap1Data]);
  const jodohList = useMemo(() => (tahap1Data?.kartuSoal || []).filter((k) => k.bentuk === 'Menjodohkan'), [tahap1Data]);
  const isianList = useMemo(() => (tahap1Data?.kartuSoal || []).filter((k) => k.bentuk === 'Isian Singkat'), [tahap1Data]);
  const uraianList = useMemo(() => (tahap1Data?.kartuSoal || []).filter((k) => k.bentuk.includes('Uraian')), [tahap1Data]);

  const toRomanSection = (idx: number) => ['I', 'II', 'III', 'IV', 'V', 'VI'][idx] || String(idx + 1);
  const naskahSectionMap = useMemo(() => {
    const activeSections: string[] = [];
    if (pgList.length > 0) activeSections.push('pg');
    if (pgKompleksList.length > 0) activeSections.push('pgk');
    if (bsList.length > 0) activeSections.push('bs');
    if (jodohList.length > 0) activeSections.push('jodoh');
    if (isianList.length > 0) activeSections.push('isian');
    if (uraianList.length > 0) activeSections.push('uraian');
    const getPrefix = (key: string) => {
      if (activeSections.length <= 1) return '';
      const pos = activeSections.indexOf(key);
      return pos >= 0 ? `${toRomanSection(pos)}. ` : '';
    };
    return { activeSections, getPrefix };
  }, [pgList.length, pgKompleksList.length, bsList.length, jodohList.length, isianList.length, uraianList.length]);

  return (
    <div className="space-y-4">
      {/* HEADER BAR GENERATOR */}
      <div className="bg-slate-900/95 backdrop-blur-md text-white rounded-2xl border border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center shadow">
            <Cpu className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-bold text-sm sm:text-base tracking-tight text-white">
                AI Generator Kisi-Kisi, Kartu Soal & Naskah Ujian Terpadu
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30 rounded">
                3-in-1 A4/F4 + Excel + CBT + Penugasan
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Tahap 1: Kisi-Kisi & Kartu Soal &bull; Tahap 2: Naskah A4/F4, LJS, Kunci &bull; Ekspor Excel (.xlsx) &amp; RIWAYAT_GENERATOR
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setShowRiwayatModal(true)}
            className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 transition inline-flex items-center gap-1.5 cursor-pointer font-semibold"
          >
            <History size={13} />
            <span>Riwayat ({riwayatList.length})</span>
          </button>

          <button
            type="button"
            onClick={handleResetSession}
            className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>Reset Sesi</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAiStatus}
            className="text-xs px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 transition inline-flex items-center gap-1.5 cursor-pointer font-semibold"
          >
            <Sparkles size={13} />
            <span>Status AI</span>
          </button>
        </div>
      </div>

      {/* MAIN GRID: LEFT CONFIG + RIGHT WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (PANEL INPUT TAHAP 1 & TAHAP 2) */}
        <div className="lg:col-span-5 space-y-5 no-print">
          {/* PANEL TAHAP 1 */}
          <div className="bg-slate-900 text-slate-100 rounded-2xl border border-slate-800 shadow-lg overflow-hidden">
            <div className="p-4 bg-gradient-to-r from-slate-800 to-slate-900 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-blue-600 text-white text-xs font-bold flex items-center justify-center shadow">1</span>
                <div>
                  <h3 className="font-bold text-sm text-white">Tahap 1: Generator Soal &amp; Kisi-Kisi</h3>
                  <p className="text-[11px] text-slate-400">Manual, Upload PDF, MASTER_SILABUS, atau Batch Teks (|)</p>
                </div>
              </div>
              <span className={`text-[10px] font-semibold px-2.5 py-1 rounded ${isTahap1Generated ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60' : 'bg-blue-950/60 text-blue-300 border border-blue-700/50'}`}>
                {isTahap1Generated ? 'Tahap 1 Selesai' : 'Siap Disusun'}
              </span>
            </div>

            <div className="p-4 space-y-4 text-xs">
              {/* 0. MUAT & DOWNLOAD PAKET BANK SOAL CBT TERSIMPAN */}
              <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/35 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-emerald-300 flex items-center gap-1.5 text-[11px]">
                    <Download size={13} /> Download Paket Bank Soal ({filteredSavedBankPackages.length}/{savedBankPackages.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleRefreshSavedBankPackages}
                    disabled={isRefreshingSavedBanks}
                    className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/30 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    title="Tarik paket terbaru dari Sheet BANK_SOAL & SOAL"
                  >
                    <RefreshCw size={10} className={isRefreshingSavedBanks ? 'animate-spin' : ''} />
                    <span>{isRefreshingSavedBanks ? 'Memuat...' : 'Sinkron Sheet'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={downloadFilterTA}
                    onChange={(e) => setDownloadFilterTA(e.target.value)}
                    title="Filter Tahun Ajaran"
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[10px] text-slate-200 cursor-pointer"
                  >
                    <option value="Semua">TA: Semua</option>
                    {downloadFilterTAOptions.map((ta) => (
                      <option key={ta} value={ta}>{ta}</option>
                    ))}
                  </select>
                  <select
                    value={downloadFilterSemester}
                    onChange={(e) => setDownloadFilterSemester(e.target.value)}
                    title="Filter Semester"
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[10px] text-slate-200 cursor-pointer"
                  >
                    <option value="Semua">Sem: Semua</option>
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                  <select
                    value={downloadFilterKelas}
                    onChange={(e) => setDownloadFilterKelas(e.target.value)}
                    title="Filter Kelas"
                    className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[10px] text-slate-200 cursor-pointer"
                  >
                    <option value="Semua">Kls: Semua</option>
                    {downloadFilterKelasOptions.map((kls) => (
                      <option key={kls} value={kls}>Kelas {kls}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={selectedSavedBankId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedSavedBankId(val);
                      const found = filteredSavedBankPackages.find((p) => String(p.BankSoalID || p.id || '').trim() === val)
                        || savedBankPackages.find((p) => String(p.BankSoalID || p.id || '').trim() === val);
                      if (found) {
                        loadSavedBankPackageIntoViewer(found, { defaultPaper: 'F4', defaultDocTab: 'doc1_naskah' });
                      }
                    }}
                    className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white text-[11px] cursor-pointer"
                  >
                    <option value="">-- Pilih Paket Bank Soal CBT ({filteredSavedBankPackages.length} paket) --</option>
                    {filteredSavedBankPackages.map((p) => {
                      const id = String(p.BankSoalID || p.id || '').trim();
                      const kls = p.Kelas || p.kelas || '-';
                      const mpl = p.Mapel || p.mapel || '-';
                      const cnt = Array.isArray(p.soalList) ? p.soalList.length : Number(p.JumlahSoal || p.jumlahSoal || 0);
                      return (
                        <option key={id} value={id}>
                          Kls {kls} · {p._resolvedSemester} ({p._resolvedTA}) · {mpl} ({cnt} Soal) [{id}]
                        </option>
                      );
                    })}
                  </select>
                </div>
                <p className="text-[10px] text-slate-400">
                  Muat paket dari Sheet <code>BANK_SOAL</code> untuk langsung membuka <strong>Kisi-Kisi &amp; Kartu Soal</strong>, <strong>1. Naskah F4</strong>, <strong>2. LJS Siswa</strong>, <strong>3. Kunci &amp; Rubrik</strong>, <strong>Excel</strong>, &amp; <strong>Word (F4)</strong>.
                </p>
              </div>

              {/* PILIHAN SUMBER REFERENSI (4 CARDS) */}
              <div>
                <label className="block font-semibold text-slate-300 mb-2">Sumber Referensi Pembuatan Soal</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
                  {[
                    { id: 'manual' as SourceMode, title: 'Input Manual', sub: 'Teks CP / Materi' },
                    { id: 'pdf' as SourceMode, title: 'Upload PDF', sub: 'Ekstraksi Otomatis' },
                    { id: 'silabus' as SourceMode, title: 'MASTER_SILABUS', sub: 'Semester / 20 Soal' },
                    { id: 'batch' as SourceMode, title: 'Batch Teks (|)', sub: '5 Tipe Sekaligus' }
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSourceMode(item.id)}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        sourceMode === item.id
                          ? 'bg-blue-900/40 border-blue-500 text-white shadow-xs'
                          : 'bg-slate-800/70 border-slate-700 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="font-bold text-xs flex items-center justify-between">
                        <span>{item.title}</span>
                        {sourceMode === item.id && <Check size={13} className="text-blue-400" />}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{item.sub}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. IDENTITAS SEKOLAH, KELAS, SEMESTER & MATA PELAJARAN (TERPADU - SATU SUMBER) */}
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div className="text-[10px] font-bold uppercase tracking-wider text-blue-300">
                  Identitas, Kelas, Semester &amp; Mata Pelajaran
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Satuan Pendidikan / Nama Sekolah</label>
                  <input
                    type="text"
                    value={sekolah}
                    onChange={(e) => setSekolah(e.target.value)}
                    placeholder="Nama satuan pendidikan..."
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Tahun Ajaran</label>
                    <select
                      value={semTahunAjaran}
                      onChange={(e) => handleTahunAjaranChange(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                    >
                      {!masterTAOptions.years.includes(semTahunAjaran) && semTahunAjaran && (
                        <option value={semTahunAjaran}>{semTahunAjaran}</option>
                      )}
                      {masterTAOptions.years.map((yr) => (
                        <option key={yr} value={yr}>{yr}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Semester</label>
                    <select
                      value={semSemester}
                      onChange={(e) => handleSemesterChange(e.target.value as 'Ganjil' | 'Genap')}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                    >
                      <option value="Ganjil">Semester Ganjil</option>
                      <option value="Genap">Semester Genap</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Kelas</label>
                    <select
                      value={kelas}
                      onChange={(e) => handleClassChange(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                    >
                      {classOptions.map((c) => (
                        <option key={c} value={c}>Kelas {c}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Jenjang &amp; Fase</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={jenjang}
                        onChange={(e) => setJenjang(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded-xl px-2 py-2 text-white text-[11px]"
                      >
                        <option value="Paket A (SD / MI)">Paket A / SD</option>
                        <option value="Paket B (SMP / MTs)">Paket B / SMP</option>
                        <option value="Paket C (SMA / MA)">Paket C / SMA</option>
                        <option value="SMK / Kejuruan">SMK</option>
                      </select>
                      <select
                        value={fase}
                        onChange={(e) => setFase(e.target.value)}
                        className="bg-slate-800 border border-slate-700 rounded-xl px-2 py-2 text-white text-[11px]"
                      >
                        <option value="Fase A">Fase A</option>
                        <option value="Fase B">Fase B</option>
                        <option value="Fase C">Fase C</option>
                        <option value="Fase D">Fase D</option>
                        <option value="Fase E">Fase E</option>
                        <option value="Fase F">Fase F</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Mata Pelajaran (Sesuai Kelas {kelas})
                    </label>
                    {!isCustomMapelMode ? (
                      <select
                        value={mapel}
                        onChange={(e) => {
                          if (e.target.value === '__CUSTOM__') {
                            setIsCustomMapelMode(true);
                          } else {
                            setMapel(e.target.value);
                            setTopicChecks({});
                            setSelectedIds([]);
                          }
                        }}
                        className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                      >
                        {mapel && !mapelForSelectedClass.includes(mapel) && (
                          <option value={mapel}>{mapel}</option>
                        )}
                        {mapelForSelectedClass.map((m) => {
                          const cnt = silabusTopicCountsByMapel.get(m) || 0;
                          return (
                            <option key={m} value={m}>
                              {sourceMode === 'silabus' && cnt > 0 ? `${m} (${cnt} Topik)` : m}
                            </option>
                          );
                        })}
                        <option value="__CUSTOM__">-- Ketik Mapel Manual --</option>
                      </select>
                    ) : (
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={mapel}
                          onChange={(e) => setMapel(e.target.value)}
                          placeholder="Ketik nama mapel..."
                          className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setIsCustomMapelMode(false);
                            if (mapelForSelectedClass.length > 0 && !mapelForSelectedClass.includes(mapel)) {
                              setMapel(mapelForSelectedClass[0]);
                            }
                          }}
                          className="px-2.5 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-xl text-[11px] font-semibold shrink-0 cursor-pointer"
                          title="Kembali ke daftar mapel"
                        >
                          Daftar
                        </button>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Kurikulum Acuan</label>
                    <select
                      value={kurikulum}
                      onChange={(e) => setKurikulum(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white"
                    >
                      <option value="Kurikulum Merdeka (Kemdikbudristek)">Kurikulum Merdeka</option>
                      <option value="Kurikulum 2013 (K-13 Revisi)">Kurikulum 2013</option>
                      <option value="Kesetaraan Pendidikan Nonformal">Kurikulum Kesetaraan</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Jenis Asesmen</label>
                    <select
                      value={jenisAsesmen}
                      onChange={(e) => setJenisAsesmen(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-2.5 py-2 text-white text-[11px]"
                    >
                      <option value="Sumatif Akhir Semester (SAS)">SAS (Akhir Semester)</option>
                      <option value="Sumatif Tengah Semester (STS)">STS (Tengah Semester)</option>
                      <option value="Asesmen Formatif Harian">Formatif Harian</option>
                      <option value="Asesmen Sumatif Lingkup Materi">Sumatif Lingkup Materi</option>
                      <option value="Tryout / Ujian Sekolah">Ujian Sekolah</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Alokasi Waktu</label>
                    <input
                      type="text"
                      value={waktu}
                      onChange={(e) => setWaktu(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-2.5 py-2 text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Sebaran Level Kognitif</label>
                  <select
                    value={kognitif}
                    onChange={(e) => setKognitif(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  >
                    <option value="Proporsional Standar (L1: 30%, L2: 50%, L3: 20%)">Proporsional Standar (L1: 30%, L2: 50%, L3: 20%)</option>
                    <option value="Dominan HOTS Penalaran (L1: 15%, L2: 35%, L3: 50%)">Dominan HOTS / AKM (L3: 50%)</option>
                    <option value="Literasi & Pemahaman Dasar (L1: 60%, L2: 30%, L3: 10%)">Pemahaman Dasar (L1: 60%)</option>
                  </select>
                </div>

                {/* 3. TOTAL SOAL & KOMPOSISI 6 TIPE BUTIR SOAL (SATU PANEL TERPADU) */}
                <div className="p-3.5 bg-slate-800/80 border border-slate-700 rounded-xl space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-blue-300">Total Soal &amp; Komposisi 6 Tipe</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => applyTotalAndProportionalComposition(totalSoal)}
                        className="text-[10px] bg-blue-600/80 hover:bg-blue-500 px-2 py-1 rounded text-white font-semibold cursor-pointer"
                      >
                        Proporsional CBT
                      </button>
                      <button
                        type="button"
                        onClick={handleAutoDistributeClassic}
                        className="text-[10px] bg-slate-700 hover:bg-slate-600 px-2 py-1 rounded text-slate-200 cursor-pointer"
                      >
                        Cetak Klasik
                      </button>
                    </div>
                  </div>

                  {/* Preset & Total Soal Input */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/70 p-2 rounded-lg border border-slate-700">
                    <div className="flex flex-wrap items-center gap-1">
                      {[10, 20, 30, 40, 50, 60].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => applyTotalAndProportionalComposition(preset)}
                          className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                            totalSoal === preset ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-400">Custom:</span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={totalSoal}
                        onChange={(e) => applyTotalAndProportionalComposition(Number(e.target.value) || 10)}
                        className="w-14 px-2 py-1 bg-slate-900 border border-slate-600 rounded-lg text-[11px] text-center text-white font-bold"
                      />
                    </div>
                  </div>

                  {/* 6 Tipe Soal Inputs */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">
                        PG ({getOpsiKeysForJenjang(jenjang, kelas).length === 5 ? 'A–E' : 'A–D'})
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={countPG}
                        onChange={(e) => setCountPG(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-center text-white font-bold"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">PG Kompleks</span>
                      <input
                        type="number"
                        min={0}
                        value={countPgKompleks}
                        onChange={(e) => setCountPgKompleks(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-center text-white font-bold"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">Benar / Salah</span>
                      <input
                        type="number"
                        min={0}
                        value={countBS}
                        onChange={(e) => setCountBS(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-center text-white font-bold"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">Menjodohkan</span>
                      <input
                        type="number"
                        min={0}
                        value={countJodoh}
                        onChange={(e) => setCountJodoh(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-center text-white font-bold"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">Isian Singkat</span>
                      <input
                        type="number"
                        min={0}
                        value={countIsian}
                        onChange={(e) => setCountIsian(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-center text-white font-bold"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">Uraian / Esai</span>
                      <input
                        type="number"
                        min={0}
                        value={countUraian}
                        onChange={(e) => setCountUraian(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-center text-white font-bold"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] pt-1.5 border-t border-slate-700/70">
                    <span className="text-slate-400 font-mono">
                      PG:{countPG} | Kmp:{countPgKompleks} | BS:{countBS} | Jdh:{countJodoh} | Is:{countIsian} | E:{countUraian}
                    </span>
                    <span className={`font-bold ${isAllocationValid ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {allocatedCount}/{totalSoal} {isAllocationValid ? '✓ Cocok' : '⚠ Belum cocok'}
                    </span>
                  </div>
                </div>
              </div>

              {/* 4. PANEL AKSI SUMBER TERPILIH */}
              {sourceMode === 'pdf' && (
                <div className="p-3.5 rounded-xl bg-slate-800/80 border border-blue-500/40 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-300">Upload Modul / Buku Siswa (.PDF)</span>
                    {isReadingPdf && <span className="text-[10px] text-amber-300 animate-pulse">Membaca halaman PDF...</span>}
                  </div>
                  <label className="block border-2 border-dashed border-slate-600 hover:border-blue-400 rounded-xl p-4 text-center cursor-pointer transition bg-slate-900/50">
                    <Upload className="w-6 h-6 text-blue-400 mx-auto mb-1" />
                    <div className="font-semibold text-slate-200">
                      {pdfFileName ? pdfFileName : 'Klik untuk memilih berkas PDF'}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {pdfExtractedText
                        ? `${pdfExtractedText.length.toLocaleString('id-ID')} karakter teks terekstrak`
                        : 'Mendukung ekstraksi teks otomatis & upload langsung ke AI'}
                    </div>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={(e) => handlePdfUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              )}

              {sourceMode === 'silabus' && (
                <div className="p-3.5 rounded-xl bg-slate-800/90 border border-blue-500/40 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="font-bold text-blue-300 flex items-center gap-1.5">
                        <Layers size={14} /> MASTER_SILABUS ({silabusRows.length} Baris)
                      </span>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        Filter Aktif: <strong className="text-slate-200">Kelas {kelas}</strong> • Sem. <strong className="text-slate-200">{semSemester}</strong> • <strong className="text-blue-200">{mapel || 'Pilih Mapel'}</strong>
                      </div>
                    </div>
                    <div className="flex bg-slate-900 p-0.5 rounded-lg border border-slate-700">
                      <button
                        type="button"
                        onClick={() => setSilabusScope('semester')}
                        className={`px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                          silabusScope === 'semester' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Ujian Semester ({totalSoal})
                      </button>
                      <button
                        type="button"
                        onClick={() => setSilabusScope('topik')}
                        className={`px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
                          silabusScope === 'topik' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Per-Topik (20 Soal)
                      </button>
                    </div>
                  </div>

                  {isLoadingSilabus && (
                    <div className="text-[11px] text-amber-300 flex items-center gap-2">
                      <RefreshCw size={12} className="animate-spin" /> Memuat baris MASTER_SILABUS dari server...
                    </div>
                  )}

                  {silabusScope === 'semester' ? (
                    <div className="space-y-3">
                      {semesterTopics.length > 0 ? (
                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-300 font-semibold">{semesterTopics.length} Topik Terdeteksi ({mapel})</span>
                            <button
                              type="button"
                              disabled={isCheckingAllTopics}
                              onClick={handleVerifyAllSemesterTopics}
                              className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw size={10} className={isCheckingAllTopics ? 'animate-spin' : ''} />
                              <span>Uji Materi</span>
                            </button>
                          </div>
                          {semesterTopics.map((tp, idx) => {
                            const st = topicChecks[tp.id];
                            const hasManual = Boolean(topicManualPdfs[tp.id]?.length);
                            return (
                              <div key={tp.id} className="p-2 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-between gap-2 text-[11px]">
                                <div className="min-w-0">
                                  <div className="font-semibold text-white truncate">
                                    {idx + 1}. {tp.topikSubTugas}
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {hasManual ? `PDF Lokal: ${topicManualNames[tp.id]}` : tp.fileName || tp.kodeSubTugas}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {st && (
                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                      st.statusMateri === 'TERVERIFIKASI' ? 'bg-emerald-900 text-emerald-300' : 'bg-rose-900 text-rose-300'
                                    }`}>
                                      {st.statusMateri === 'TERVERIFIKASI' ? 'OK' : 'Gagal'}
                                    </span>
                                  )}
                                  <label className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded cursor-pointer text-[10px]">
                                    PDF
                                    <input
                                      type="file"
                                      accept=".pdf,application/pdf"
                                      className="hidden"
                                      onChange={(e) => handleUploadTopicPdf(tp.id, e.target.files?.[0])}
                                    />
                                  </label>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-700 text-[11px] text-slate-400 text-center">
                          Belum ada topik untuk <strong>{mapel || 'mapel ini'}</strong> di Kelas {kelas} Semester {semSemester}.
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isGeneratingSemester || !mapel || semesterTopics.length === 0}
                        onClick={handleGenerateSemesterPackage}
                        className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Sparkles size={14} />
                        <span>
                          {isGeneratingSemester
                            ? 'Menyusun Ujian Semester...'
                            : `Susun Ujian Semester (${totalSoal} Soal) + Naskah ${paperSize}`}
                        </span>
                      </button>

                      {lastSemesterResult && (
                        <div className="text-[11px] p-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-300">
                          Cakupan: <strong>{lastSemesterResult.coveredTopicsCount}/{lastSemesterResult.totalTopicsCount}</strong> topik
                          {lastSemesterResult.modelUsed ? ` • Engine: ${lastSemesterResult.modelUsed}` : ''}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] bg-slate-900/60 p-2 rounded-lg border border-slate-700">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={topikFilterAllMapel}
                              onChange={(e) => setTopikFilterAllMapel(e.target.checked)}
                              className="rounded text-blue-600"
                            />
                            <span>Semua Mapel Kelas {kelas}</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={topikFilterAllSemester}
                              onChange={(e) => setTopikFilterAllSemester(e.target.checked)}
                              className="rounded text-blue-600"
                            />
                            <span>Ganjil + Genap</span>
                          </label>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedIds(filteredSilabusRows.map((r) => r.id))}
                            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-blue-300 font-semibold cursor-pointer"
                          >
                            Pilih Semua
                          </button>
                          {selectedIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedIds([])}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                        <input
                          type="text"
                          value={searchText}
                          onChange={(e) => setSearchText(e.target.value)}
                          placeholder={`Cari topik Kelas ${kelas}...`}
                          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-[11px]"
                        />
                      </div>

                      <div className="text-[10px] text-slate-400 flex items-center justify-between">
                        <span>Menampilkan <strong className="text-slate-200">{filteredSilabusRows.length}</strong> topik Kelas {kelas}</span>
                        {selectedIds.length > 0 && (
                          <span className="text-blue-300 font-semibold">{selectedIds.length} terpilih</span>
                        )}
                      </div>

                      <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                        {filteredSilabusRows.map((row) => {
                          const checked = selectedIds.includes(row.id);
                          const prog = batchProgress[row.id];
                          return (
                            <label
                              key={row.id}
                              className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer text-[11px] ${
                                checked ? 'bg-blue-950/60 border-blue-500' : 'bg-slate-900 border-slate-700 hover:border-slate-600'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedIds((prev) =>
                                    prev.includes(row.id) ? prev.filter((x) => x !== row.id) : [...prev, row.id]
                                  )
                                }
                                className="mt-0.5 rounded text-blue-600"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-white truncate">{row.topikSubTugas}</div>
                                <div className="text-[10px] text-slate-400">
                                  {row.NamaMapel} • Kelas {row.kelas} • {row.semester || semSemester} • {row.kodeSubTugas}
                                </div>
                                {prog && (
                                  <div className={`text-[10px] mt-0.5 font-semibold ${
                                    prog.status === 'DRAFT_SIAP' ? 'text-emerald-400' : prog.status === 'GAGAL' ? 'text-rose-400' : 'text-amber-300'
                                  }`}>
                                    {prog.message}
                                  </div>
                                )}
                              </div>
                            </label>
                          );
                        })}
                        {filteredSilabusRows.length === 0 && (
                          <div className="p-3 rounded-lg bg-slate-900 border border-slate-700 text-center text-[11px] text-slate-400">
                            Tidak ada baris silabus untuk filter saat ini.
                          </div>
                        )}
                      </div>

                      {statsBar.total > 0 && (
                        <div className="text-[10px] bg-slate-900 p-2 rounded-lg border border-slate-700 text-slate-300 flex justify-between">
                          <span>Progres: {statsBar.done}/{statsBar.total}</span>
                          <span className="text-emerald-400">Siap: {statsBar.success} | Terkunci: {statsBar.blocked}</span>
                        </div>
                      )}

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isRunningBatchSilabus || selectedIds.length === 0}
                          onClick={() => runBatchSilabusGeneration(filteredSilabusRows.filter((r) => selectedIds.includes(r.id)))}
                          className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Play size={13} />
                          <span>{isRunningBatchSilabus ? 'Memproses...' : `Generate (${selectedIds.length} Terpilih)`}</span>
                        </button>
                        {isRunningBatchSilabus && (
                          <button
                            type="button"
                            onClick={() => {
                              stopFlagRef.current = true;
                            }}
                            className="px-3 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Square size={12} /> Stop
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {sourceMode === 'batch' && (
                <div className="p-3.5 rounded-xl bg-slate-800/90 border border-amber-500/40 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-amber-300 flex items-center gap-1.5">
                      <FileCode size={14} /> Input Batch Cepat Format Pipa (|)
                    </span>
                  </div>
                  <p className="text-[10px] font-mono text-amber-200/80">
                    TIPE | PERTANYAAN | A | B | C | D | E | KUNCI | POIN
                  </p>
                  <input
                    type="text"
                    value={batchMapelId}
                    onChange={(e) => setBatchMapelId(e.target.value)}
                    placeholder="Kode Paket / MAPEL_ID (mis: BACA-A4-TG-1)"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white font-mono text-xs"
                  />
                  <textarea
                    rows={6}
                    value={batchText}
                    onChange={(e) => setBatchText(e.target.value)}
                    placeholder="PG | Pertanyaan... | A | B | C | D | E | A | 10"
                    className="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 font-mono text-[11px]"
                  />
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">
                      Terdeteksi: <strong className="text-amber-400">{parsedBatchQuestions.length} Butir Valid</strong>
                    </span>
                    <button
                      type="button"
                      disabled={parsedBatchQuestions.length === 0}
                      onClick={handleCommitBatchToStage1}
                      className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 rounded-lg font-black text-xs cursor-pointer"
                    >
                      Konversi ke Kisi-Kisi &amp; Naskah {paperSize}
                    </button>
                  </div>
                </div>
              )}

              {(sourceMode === 'manual' || sourceMode === 'pdf') && (
                <div className="space-y-3">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Capaian Pembelajaran (CP) / Materi Pokok</label>
                    <textarea
                      rows={3}
                      value={cpMateri}
                      onChange={(e) => setCpMateri(e.target.value)}
                      placeholder="Tuliskan CP, tujuan pembelajaran, atau pokok bahasan yang diujikan..."
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Catatan Khusus Stimulus (Opsional)</label>
                    <input
                      type="text"
                      value={catatanStimulus}
                      onChange={(e) => setCatatanStimulus(e.target.value)}
                      placeholder="Misal: Sertakan studi kasus kehidupan sehari-hari atau tabel data..."
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isGeneratingStage1}
                    onClick={handleGenerateTahap1}
                    className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white font-bold rounded-xl shadow-lg transition inline-flex items-center justify-center gap-2 text-sm cursor-pointer"
                  >
                    {isGeneratingStage1 ? <RefreshCw size={16} className="animate-spin" /> : <Sparkles size={16} />}
                    <span>{isGeneratingStage1 ? 'Menyusun Kisi-Kisi & Kartu Soal...' : 'Generate Tahap 1 (Kisi-Kisi & Kartu Soal)'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* PANEL TAHAP 2 & INTEGRASI SIMPAN ERP */}
          <div className={`bg-slate-900 text-slate-100 rounded-2xl border border-slate-800 shadow-lg overflow-hidden transition-opacity ${
            isTahap1Generated ? 'opacity-100' : 'opacity-55 pointer-events-none'
          }`}>
            <button
              type="button"
              onClick={() => setShowStage2Panel((v) => !v)}
              className="w-full p-4 bg-gradient-to-r from-slate-800 to-slate-900 border-b border-slate-800 flex items-center justify-between text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shadow">2</span>
                <div>
                  <h3 className="font-bold text-sm text-white">Tahap 2: Naskah Ujian {paperSize} &amp; Simpan ERP</h3>
                  <p className="text-[11px] text-slate-400">
                    {isTahap1Generated
                      ? `Tersinkron (${tahap1Data?.kartuSoal.length || 0} soal • ${lastAiModelUsed})`
                      : `Selesaikan Tahap 1 untuk membuka dokumen cetak ${paperSize}`}
                  </p>
                </div>
              </div>
              <span className={`text-[10px] font-bold px-2.5 py-1 rounded ${isTahap1Generated ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700/60' : 'bg-slate-800 text-slate-400'}`}>
                {isTahap1Generated ? 'Terbuka' : 'Terkunci'}
              </span>
            </button>

            {showStage2Panel && (
              <div className="p-4 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="font-semibold text-slate-300">Tahun Ajaran &amp; Semester</label>
                      <button
                        type="button"
                        onClick={handleAutoSelectTaSemester}
                        className="px-1.5 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-500/40 text-[10px] font-bold cursor-pointer"
                        title="Pilih otomatis sesuai Pengaturan Tahun Pelajaran & Semester aktif"
                      >
                        Auto
                      </button>
                    </div>
                    <select
                      value={taSemester}
                      onChange={(e) => {
                        const val = e.target.value;
                        hasManualTaEditRef.current = true;
                        setTaSemester(val);
                        const nextSem: 'Ganjil' | 'Genap' = val.toLowerCase().includes('genap') ? 'Genap' : 'Ganjil';
                        setSemSemester(nextSem);
                        setActiveSemesterLabel(nextSem);
                        const yrMatch = val.match(/\d{4}\/\d{4}/);
                        if (yrMatch) setSemTahunAjaran(yrMatch[0]);
                      }}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white cursor-pointer"
                    >
                      {taSemesterDropdownOptions.map((opt) => {
                        const isSysActive = opt === `${masterTAOptions.activeYear || settings?.tahunPelajaran || '2026/2027'} – Semester ${settings?.semester === 'Genap' ? 'Genap' : 'Ganjil'}`;
                        return (
                          <option key={opt} value={opt}>
                            {isSysActive ? `${opt} (Aktif)` : opt}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <label className="font-semibold text-slate-300">Hari &amp; Tanggal Ujian</label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={handleAutoSelectTanggalUjian}
                          className="px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold cursor-pointer"
                          title={matchedExamSchedule ? `Otomatis dari Jadwal Ujian: ${matchedExamSchedule.formattedDate}` : 'Otomatis pakai tanggal hari ini'}
                        >
                          {matchedExamSchedule ? 'Auto Jadwal' : 'Auto'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            hasManualTanggalEditRef.current = true;
                            setTanggalUjian(formatIndonesianDayDate(new Date()));
                          }}
                          className="px-1.5 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 text-[10px] font-semibold cursor-pointer"
                          title="Set ke hari ini"
                        >
                          Hari Ini
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        value={tanggalUjianIso}
                        onChange={(e) => {
                          if (!e.target.value) return;
                          hasManualTanggalEditRef.current = true;
                          setTanggalUjian(formatIndonesianDayDate(e.target.value));
                        }}
                        className="w-10 shrink-0 bg-slate-800 border border-slate-700 rounded-xl px-2 py-2 text-white cursor-pointer [color-scheme:dark]"
                        title="Pilih tanggal dari kalender (otomatis format Hari & Tanggal)"
                      />
                      <input
                        type="text"
                        value={tanggalUjian}
                        onChange={(e) => {
                          hasManualTanggalEditRef.current = true;
                          setTanggalUjian(e.target.value);
                        }}
                        placeholder="Senin, 1 Desember 2026"
                        className="w-full min-w-0 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                    {examScheduleCandidates.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          if (!e.target.value) return;
                          hasManualTanggalEditRef.current = true;
                          setTanggalUjian(e.target.value);
                        }}
                        className="mt-1.5 w-full bg-slate-800/90 border border-slate-700 rounded-lg px-2.5 py-1 text-[11px] text-emerald-300 cursor-pointer"
                      >
                        <option value="">📅 Pilih otomatis dari Jadwal Ujian CBT...</option>
                        {examScheduleCandidates.map((sc) => (
                          <option key={sc.id} value={sc.formattedDate}>
                            {sc.isMatch ? '★ ' : ''}{sc.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">Guru Pengampu Mapel</label>
                    <input
                      type="text"
                      value={guruPengampu}
                      onChange={(e) => setGuruPengampu(e.target.value)}
                      placeholder="Nama guru pengampu..."
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">NIP / ID Guru</label>
                    <input
                      type="text"
                      value={nipGuru}
                      onChange={(e) => setNipGuru(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                </div>

                {/* Tombol Switch Dokumen Cetak */}
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveDocTab('doc1_naskah')}
                    className="w-full py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold rounded-xl shadow inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FileCheck2 size={15} />
                    <span>Tampilkan Naskah Soal Ujian {paperSize}</span>
                  </button>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveDocTab('doc1_naskah')}
                      className="py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg text-[11px] font-semibold cursor-pointer"
                    >
                      Naskah Soal
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveDocTab('doc2_ljs')}
                      className="py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg text-[11px] font-semibold cursor-pointer"
                    >
                      LJS Siswa
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveDocTab('doc3_kunci')}
                      className="py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-lg text-[11px] font-semibold cursor-pointer"
                    >
                      Kunci &amp; Rubrik
                    </button>
                  </div>
                </div>

                {/* SIMPAN KE DATABASE ERP */}
                <div className="pt-3 border-t border-slate-800 space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Integrasi Database ERP Rombel KTCT
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleSaveToBankSoalCbt}
                      className="py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-[11px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Save size={13} />
                      <span>Simpan Bank Soal CBT</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveToPenugasanKbm}
                      className="py-2 px-3 bg-sky-600 hover:bg-sky-500 text-white font-bold rounded-xl text-[11px] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Send size={13} />
                      <span>Simpan Tugas KBM</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {onOpenPreview && erpSoalList.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPreview({
                            id: `PREVIEW-${Date.now()}`,
                            judul: `${metaForView.jenisAsesmen} ${metaForView.mapel}`,
                            kelas: metaForView.kelas,
                            soalList: erpSoalList
                          })
                        }
                        className="flex-1 py-1.5 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Eye size={12} /> <span>Simulasi CBT</span>
                      </button>
                    )}
                    {onNavigateToBankSoal && (
                      <button
                        type="button"
                        onClick={onNavigateToBankSoal}
                        className="flex-1 py-1.5 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <BookOpen size={12} /> <span>Lihat Bank Soal</span>
                      </button>
                    )}
                    {onNavigateToCreateExam && lastSavedCbtPacket && (
                      <button
                        type="button"
                        onClick={() => onNavigateToCreateExam(lastSavedCbtPacket)}
                        className="w-full py-2 px-3 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Calendar size={12} /> <span>Buat Jadwal Ujian CBT dari Paket Ini</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (WORKSPACE PREVIEW DOKUMEN A4) */}
        <div className="lg:col-span-7 flex flex-col">
          {/* TOOLBAR PREVIEW */}
          <div className="bg-slate-900 rounded-t-2xl border border-slate-800 p-2.5 flex flex-wrap items-center justify-between gap-2 no-print">
            <div className="flex flex-wrap items-center gap-1">
              {[
                { id: 'tahap1_preview' as DocTabType, label: 'Kisi-Kisi & Kartu Soal' },
                { id: 'doc1_naskah' as DocTabType, label: `1. Naskah ${paperSize}` },
                { id: 'doc2_ljs' as DocTabType, label: '2. LJS Siswa' },
                { id: 'doc3_kunci' as DocTabType, label: '3. Kunci & Rubrik' }
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveDocTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    activeDocTab === t.id
                      ? 'bg-blue-600 text-white shadow'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as PaperSizeType)}
                title="Pilih ukuran kertas cetak & Word"
                className="px-2 py-1.5 bg-slate-800 border border-slate-700 text-amber-300 rounded-lg text-xs font-bold cursor-pointer"
              >
                <option value="A4">Kertas A4</option>
                <option value="F4">Kertas F4</option>
              </select>
              <button
                type="button"
                onClick={copyActiveDocumentText}
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy size={13} /> <span>Salin</span>
              </button>
              <button
                type="button"
                onClick={() => exportToExcelWorkbook('topik')}
                title="Ekspor format Per-Topik (16 kolom + RIWAYAT_GENERATOR)"
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer border ${
                  activeExcelFormat === 'topik'
                    ? 'bg-teal-600/25 text-teal-200 border-teal-500/50 hover:bg-teal-600/35'
                    : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                }`}
              >
                <FileSpreadsheet size={13} /> <span>Excel Per-Topik</span>
              </button>
              <button
                type="button"
                onClick={() => exportToExcelWorkbook('semester')}
                title="Ekspor format Semester (12 kolom + RIWAYAT_GENERATOR)"
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer border ${
                  activeExcelFormat === 'semester'
                    ? 'bg-teal-600/25 text-teal-200 border-teal-500/50 hover:bg-teal-600/35'
                    : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                }`}
              >
                <FileSpreadsheet size={13} /> <span>Excel Semester</span>
              </button>
              <button
                type="button"
                onClick={exportToWordDocx}
                className="px-2.5 py-1.5 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/30 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Download size={13} /> <span>Word ({paperSize})</span>
              </button>
              <button
                type="button"
                onClick={handlePrintWithPaperSize}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Printer size={13} /> <span>Cetak {paperSize}</span>
              </button>
            </div>
          </div>

          {/* PREVIEW CONTAINER */}
          <div className="bg-slate-950/60 border-x border-b border-slate-800 rounded-b-2xl p-4 sm:p-6 min-h-[680px]">
            {!isTahap1Generated || !tahap1Data ? (
              <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-8 text-center max-w-xl mx-auto my-8 space-y-4 no-print">
                <div className="w-16 h-16 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center mx-auto text-blue-400">
                  <Sparkles size={30} />
                </div>
                <h3 className="text-lg font-bold text-white">Workspace Asesmen &amp; Download Naskah F4 Siap</h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Pilih sumber soal di panel sebelah kiri atau pilih langsung <strong>Paket Bank Soal CBT Tersimpan</strong> di bawah ini untuk membuka <strong>Kisi-Kisi &amp; Kartu Soal</strong>, <strong>1. Naskah {paperSize}</strong>, <strong>2. LJS Siswa</strong>, <strong>3. Kunci &amp; Rubrik</strong>, <strong>Excel</strong>, &amp; <strong>Word ({paperSize})</strong>.
                </p>
                {savedBankPackages.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 text-left space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-emerald-300">
                      <span>Paket Bank Soal Tersedia ({filteredSavedBankPackages.length} / {savedBankPackages.length})</span>
                      <button
                        type="button"
                        onClick={handleRefreshSavedBankPackages}
                        className="text-[10px] text-blue-300 hover:underline cursor-pointer"
                      >
                        {isRefreshingSavedBanks ? 'Menarik Sheet...' : 'Segarkan dari Sheet'}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        value={downloadFilterTA}
                        onChange={(e) => setDownloadFilterTA(e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <option value="Semua">Tahun Ajaran: Semua</option>
                        {downloadFilterTAOptions.map((ta) => (
                          <option key={ta} value={ta}>{ta}</option>
                        ))}
                      </select>
                      <select
                        value={downloadFilterSemester}
                        onChange={(e) => setDownloadFilterSemester(e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <option value="Semua">Semester: Semua</option>
                        <option value="Ganjil">Ganjil</option>
                        <option value="Genap">Genap</option>
                      </select>
                      <select
                        value={downloadFilterKelas}
                        onChange={(e) => setDownloadFilterKelas(e.target.value)}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200 cursor-pointer"
                      >
                        <option value="Semua">Kelas: Semua</option>
                        {downloadFilterKelasOptions.map((kls) => (
                          <option key={kls} value={kls}>Kelas {kls}</option>
                        ))}
                      </select>
                    </div>
                    <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                      {filteredSavedBankPackages.length === 0 ? (
                        <div className="p-4 text-center rounded-xl bg-slate-800/50 border border-slate-700 text-xs text-slate-400">
                          Tidak ada paket bank soal untuk kombinasi filter ini. Ubah filter ke <strong>Semua</strong>.
                        </div>
                      ) : (
                        filteredSavedBankPackages.map((p) => {
                          const id = String(p.BankSoalID || p.id || '').trim();
                          const kls = p.Kelas || p.kelas || '-';
                          const mpl = p.Mapel || p.mapel || '-';
                          const cnt = Array.isArray(p.soalList) ? p.soalList.length : Number(p.JumlahSoal || p.jumlahSoal || 0);
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => loadSavedBankPackageIntoViewer(p, { defaultPaper: 'F4', defaultDocTab: 'doc1_naskah' })}
                              className="w-full p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-emerald-500/50 flex items-center justify-between gap-2 text-left transition cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {mpl} — Kelas {kls} <span className="text-[10px] font-normal text-emerald-300">({p._resolvedSemester} {p._resolvedTA})</span>
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono truncate">{id} · {cnt} Soal</div>
                              </div>
                              <span className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-600/25 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold inline-flex items-center gap-1">
                                <Download size={11} /> Buka Naskah F4
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div id="printable-area" data-printable="true" ref={docContainerRef}>
                {/* TAB 1: KISI-KISI & KARTU SOAL */}
                {activeDocTab === 'tahap1_preview' && (
                  <div className={`${paperSize === 'F4' ? 'f4-page' : 'a4-page'} text-slate-800`}>
                    <div className="text-center pb-4 mb-6 border-b border-slate-300">
                      <span className="text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full uppercase tracking-wider">
                        Fondasi Asesmen Akademik
                      </span>
                      <h2 className="text-xl font-extrabold uppercase mt-2 tracking-tight text-slate-900">
                        KISI-KISI &amp; KARTU SOAL ASESMEN SUMATIF
                      </h2>
                      <p className="text-xs text-slate-600 font-medium mt-1">
                        {metaForView.sekolah} &bull; {metaForView.mapel} &bull; Kelas {metaForView.kelas} ({metaForView.fase}) &bull; {metaForView.kurikulum}
                      </p>
                    </div>

                    {/* BAGIAN I: MATRIKS KISI-KISI */}
                    <div className="mb-8">
                      <h3 className="text-sm font-bold uppercase bg-slate-100 p-2 border-l-4 border-blue-600 mb-3 text-slate-800 flex items-center justify-between">
                        <span>BAGIAN I: MATRIKS KISI-KISI SOAL</span>
                        <span className="text-[11px] font-normal text-slate-500">Total: {tahap1Data.kisiKisi.length} Butir</span>
                      </h3>
                      <div className="overflow-x-auto">
                        <table className="w-full text-[11px] border-collapse border border-slate-300">
                          <thead>
                            <tr className="bg-slate-100 text-slate-700 font-bold">
                              <th className="border border-slate-300 p-2 text-center w-10">No</th>
                              <th className="border border-slate-300 p-2 text-left">Elemen / CP</th>
                              <th className="border border-slate-300 p-2 text-left">Materi Pokok</th>
                              <th className="border border-slate-300 p-2 text-left">Indikator Soal</th>
                              <th className="border border-slate-300 p-2 text-center w-20">Level</th>
                              <th className="border border-slate-300 p-2 text-center w-24">Bentuk</th>
                              <th className="border border-slate-300 p-2 text-center w-20">Kesukaran</th>
                            </tr>
                          </thead>
                          <tbody>
                            {tahap1Data.kisiKisi.map((item) => (
                              <tr key={item.no}>
                                <td className="border border-slate-300 p-2 text-center font-bold">{item.no}</td>
                                <td className="border border-slate-300 p-2">{item.cp}</td>
                                <td className="border border-slate-300 p-2 font-medium">{item.materi}</td>
                                <td className="border border-slate-300 p-2">{item.indikator}</td>
                                <td className="border border-slate-300 p-2 text-center">{item.level}</td>
                                <td className="border border-slate-300 p-2 text-center">{item.bentuk}</td>
                                <td className="border border-slate-300 p-2 text-center">{item.kesukaran}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* BAGIAN II: KARTU SOAL */}
                    <div className="mb-8">
                      <h3 className="text-sm font-bold uppercase bg-slate-100 p-2 border-l-4 border-indigo-600 mb-4 text-slate-800">
                        BAGIAN II: KARTU SOAL LENGKAP
                      </h3>
                      <div className="space-y-4">
                        {tahap1Data.kartuSoal.map((ks) => (
                          <div key={ks.no} className="border border-slate-300 rounded-xl overflow-hidden bg-white break-inside-avoid">
                            <div className="bg-slate-50 border-b border-slate-200 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-slate-900 bg-white border border-slate-300 px-2.5 py-0.5 rounded">
                                Kartu Soal No. {ks.no}
                              </span>
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="bg-blue-100 text-blue-800 px-2 py-0.5 rounded">{ks.bentuk}</span>
                                <span className="bg-purple-100 text-purple-800 px-2 py-0.5 rounded">{ks.level}</span>
                                <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded">{ks.kesukaran}</span>
                              </div>
                            </div>
                            <div className="p-3.5 space-y-2.5 text-xs">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px] text-slate-600 bg-slate-50 p-2 rounded border border-slate-100">
                                <div><strong className="text-slate-800">CP:</strong> {ks.cp}</div>
                                <div><strong className="text-slate-800">Materi:</strong> {ks.materi}</div>
                                <div className="md:col-span-2"><strong className="text-slate-800">Indikator:</strong> {ks.indikator}</div>
                              </div>
                              {ks.stimulus && (
                                <div className="bg-blue-50/50 border border-blue-100 p-2.5 rounded">
                                  <span className="font-bold text-[11px] text-blue-900 block mb-0.5">Stimulus:</span>
                                  <p className="text-slate-700 italic">{ks.stimulus}</p>
                                </div>
                              )}
                              <div>
                                <span className="font-bold text-slate-900 block mb-0.5">Pertanyaan:</span>
                                <p className="text-slate-800 font-medium">{ks.pertanyaan}</p>
                              </div>
                              {ks.opsi && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {Object.entries(ks.opsi).map(([k, v]) => (
                                    <div key={k} className="p-1.5 border border-slate-200 rounded bg-white flex items-start gap-1.5">
                                      <span className="font-bold text-blue-700">{k}.</span>
                                      <span className="text-slate-700">{v}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <div>
                                  <strong className="text-emerald-700">Kunci:</strong>{' '}
                                  <span className="font-bold bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded border border-emerald-200">
                                    {ks.kunci}
                                  </span>
                                </div>
                                <div className="text-slate-500 italic">
                                  <strong>Pedoman:</strong> {ks.pedomanSkor}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* BAGIAN III: REKAPITULASI & KKTP */}
                    <div>
                      <h3 className="text-sm font-bold uppercase bg-slate-100 p-2 border-l-4 border-emerald-600 mb-3 text-slate-800">
                        BAGIAN III: REKAPITULASI KUNCI &amp; INTERVAL KKTP
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        <div className="border border-slate-300 rounded-lg p-3 bg-white text-xs">
                          <span className="font-bold text-slate-900 block mb-1">Rumus Nilai Akhir (0–100):</span>
                          <div className="p-2 bg-slate-100 rounded text-center font-mono font-bold text-blue-800 text-[11px] border border-slate-200">
                            {tahap1Data.rekapitulasi.rumusNilai}
                          </div>
                        </div>
                        <div className="border border-slate-300 rounded-lg p-3 bg-white text-xs">
                          <span className="font-bold text-slate-900 block mb-2">Tabel Interval KKTP:</span>
                          <table className="w-full text-[11px] border-collapse border border-slate-300">
                            <thead>
                              <tr className="bg-slate-100 font-bold text-center">
                                <th className="border border-slate-300 p-1">Interval</th>
                                <th className="border border-slate-300 p-1">Kategori</th>
                                <th className="border border-slate-300 p-1 text-left">Tindak Lanjut</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tahap1Data.rekapitulasi.kktp.map((kt, idx) => (
                                <tr key={idx}>
                                  <td className="border border-slate-300 p-1 text-center font-semibold">{kt.interval}</td>
                                  <td className="border border-slate-300 p-1 text-center">{kt.kategori}</td>
                                  <td className="border border-slate-300 p-1 text-slate-600">{kt.intervensi}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: DOKUMEN 1 — NASKAH SOAL UJIAN */}
                {activeDocTab === 'doc1_naskah' && (
                  <div className={`${paperSize === 'F4' ? 'f4-page' : 'a4-page'} text-black font-serif-exam text-sm leading-relaxed`}>
                    <div className="text-center pb-3 mb-4 kop-border-double">
                      <h4 className="text-xs font-bold uppercase tracking-widest text-slate-700">
                        {metaForView.kabupaten !== '-' ? `SATUAN PENDIDIKAN KABUPATEN / KOTA ${metaForView.kabupaten}` : 'SATUAN PENDIDIKAN'}
                      </h4>
                      <h2 className="text-lg font-bold uppercase tracking-wider text-black">{metaForView.sekolah}</h2>
                      <p className="text-xs italic text-slate-600">
                        {metaForView.alamatSekolah !== '-' ? `Alamat: ${metaForView.alamatSekolah}` : ''}
                        {metaForView.teleponSekolah !== '-' ? ` • Telp: ${metaForView.teleponSekolah}` : ''}
                      </p>
                    </div>

                    <div className="text-center mb-5">
                      <h3 className="text-base font-bold uppercase tracking-wide underline underline-offset-4">
                        {metaForView.jenisAsesmen}
                      </h3>
                      <p className="text-xs font-bold uppercase mt-1">TAHUN AJARAN {metaForView.ta}</p>
                    </div>

                    <div className="border border-black p-3 mb-5 text-xs">
                      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
                        <div className="flex"><span className="w-28 font-bold">Mata Pelajaran</span><span>: {metaForView.mapel}</span></div>
                        <div className="flex"><span className="w-28 font-bold">Hari / Tanggal</span><span>: {metaForView.tanggal}</span></div>
                        <div className="flex"><span className="w-28 font-bold">Kelas / Fase</span><span>: Kelas {metaForView.kelas} ({metaForView.fase})</span></div>
                        <div className="flex"><span className="w-28 font-bold">Alokasi Waktu</span><span>: {metaForView.waktu}</span></div>
                        <div className="flex"><span className="w-28 font-bold">Nama Peserta</span><span>: ............................................</span></div>
                        <div className="flex"><span className="w-28 font-bold">Nomor Peserta</span><span>: ............................................</span></div>
                      </div>
                    </div>

                    <div className="border border-black p-3 mb-6 text-xs bg-slate-50/50">
                      <span className="font-bold block uppercase mb-1.5 underline">PETUNJUK UMUM:</span>
                      <ol className="list-decimal list-inside space-y-0.5 text-justify leading-normal">
                        <li>Berdoalah sebelum memulai mengerjakan soal ujian.</li>
                        <li>Tuliskan identitas diri secara lengkap pada lembar jawaban yang tersedia.</li>
                        <li>Bacalah setiap butir soal dengan saksama sebelum menjawab.</li>
                        <li>Laporkan kepada pengawas apabila terdapat naskah soal yang kurang jelas.</li>
                        <li>Dahulukan menjawab soal-soal yang dianggap paling mudah.</li>
                        <li>Tidak diperkenankan menggunakan alat bantu hitung atau gawai tanpa izin pengawas.</li>
                        <li>Periksalah kembali pekerjaan Anda sebelum diserahkan kepada pengawas.</li>
                      </ol>
                    </div>

                    {pgList.length > 0 && (
                      <div className="mb-6">
                        <div className="font-bold text-xs uppercase bg-black text-white p-1.5 px-3 mb-4">
                          {naskahSectionMap.getPrefix('pg')}PILIHAN GANDA (Pilihlah satu jawaban yang paling tepat!)
                        </div>
                        <div className="space-y-4 text-xs text-justify">
                          {pgList.map((item) => (
                            <div key={item.no} className="break-inside-avoid">
                              {item.stimulus && (
                                <div className="mb-2 p-2 bg-slate-100 border-l-2 border-black italic leading-relaxed">
                                  {item.stimulus}
                                </div>
                              )}
                              <div className="flex items-start gap-2 mb-1.5 font-medium">
                                <span className="font-bold">{item.no}.</span>
                                <span>{item.pertanyaan}</span>
                              </div>
                              {item.opsi && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pl-5">
                                  {Object.entries(item.opsi).map(([k, v]) => (
                                    <div key={k} className="flex items-start gap-1.5">
                                      <span className="font-bold">{k}.</span>
                                      <span>{v}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {pgKompleksList.length > 0 && (
                      <div className="mb-6">
                        <div className="font-bold text-xs uppercase bg-black text-white p-1.5 px-3 mb-4">
                          {naskahSectionMap.getPrefix('pgk')}PILIHAN GANDA KOMPLEKS (Pilihlah lebih dari satu jawaban yang benar!)
                        </div>
                        <div className="space-y-4 text-xs text-justify">
                          {pgKompleksList.map((item) => (
                            <div key={item.no} className="break-inside-avoid">
                              {item.stimulus && (
                                <div className="mb-2 p-2 bg-slate-100 border-l-2 border-black italic leading-relaxed">
                                  {item.stimulus}
                                </div>
                              )}
                              <div className="flex items-start gap-2 mb-1.5 font-medium">
                                <span className="font-bold">{item.no}.</span>
                                <span>{item.pertanyaan}</span>
                              </div>
                              {item.opsi && (
                                <div className="space-y-1 pl-5">
                                  {Object.entries(item.opsi).map(([k, v]) => (
                                    <div key={k} className="flex items-start gap-2">
                                      <span className="font-mono">☐</span>
                                      <span className="font-bold">{k}.</span>
                                      <span>{v}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {bsList.length > 0 && (
                      <div className="mb-6">
                        <div className="font-bold text-xs uppercase bg-black text-white p-1.5 px-3 mb-4">
                          {naskahSectionMap.getPrefix('bs')}BENAR / SALAH (Tentukan pernyataan berikut Benar atau Salah!)
                        </div>
                        <div className="space-y-3 text-xs">
                          {bsList.map((item) => (
                            <div key={item.no} className="break-inside-avoid border-b border-slate-200 pb-2">
                              {item.stimulus && <p className="mb-1 italic text-slate-700">[Wacana: {item.stimulus}]</p>}
                              <div className="flex items-start justify-between gap-4">
                                <div className="flex items-start gap-2 flex-1">
                                  <span className="font-bold">{item.no}.</span>
                                  <span>{item.pertanyaan}</span>
                                </div>
                                <div className="shrink-0 font-bold text-[11px] flex items-center gap-3">
                                  <span>( B )</span>
                                  <span>( S )</span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {jodohList.length > 0 && (
                      <div className="mb-6">
                        <div className="font-bold text-xs uppercase bg-black text-white p-1.5 px-3 mb-4">
                          {naskahSectionMap.getPrefix('jodoh')}MENJODOHKAN (Pasangkan pernyataan dengan jawaban yang sesuai!)
                        </div>
                        <div className="space-y-4 text-xs">
                          {jodohList.map((item) => (
                            <div key={item.no} className="break-inside-avoid">
                              {item.stimulus && <p className="mb-1 italic text-slate-700">[Wacana: {item.stimulus}]</p>}
                              <div className="flex items-start gap-2 mb-2 font-medium">
                                <span className="font-bold">{item.no}.</span>
                                <span>{item.pertanyaan}</span>
                              </div>
                              {item.opsi && (
                                <table className="w-full border-collapse border border-black text-[11px] ml-4" style={{ width: 'calc(100% - 1rem)' }}>
                                  <thead>
                                    <tr className="bg-slate-100 font-bold">
                                      <th className="border border-black p-1.5 w-10 text-center">No</th>
                                      <th className="border border-black p-1.5 text-left">Pernyataan / Premis</th>
                                      <th className="border border-black p-1.5 text-left">Pilihan Pasangan</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {Object.entries(item.opsi).map(([k, v], idx) => {
                                      const parts = String(v).split('↔').map((s) => s.trim());
                                      return (
                                        <tr key={k}>
                                          <td className="border border-black p-1.5 text-center font-bold">{idx + 1}</td>
                                          <td className="border border-black p-1.5">{parts[0] || v}</td>
                                          <td className="border border-black p-1.5 font-mono">...... ( {parts[1] || '-'} )</td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {isianList.length > 0 && (
                      <div className="mb-6">
                        <div className="font-bold text-xs uppercase bg-black text-white p-1.5 px-3 mb-4">
                          {naskahSectionMap.getPrefix('isian')}ISIAN SINGKAT (Isilah dengan jawaban ringkas dan tepat!)
                        </div>
                        <div className="space-y-3 text-xs">
                          {isianList.map((item) => (
                            <div key={item.no} className="break-inside-avoid">
                              {item.stimulus && <p className="mb-1 italic text-slate-700">[Wacana: {item.stimulus}]</p>}
                              <div className="flex items-start gap-2">
                                <span className="font-bold">{item.no}.</span>
                                <span>{item.pertanyaan}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {uraianList.length > 0 && (
                      <div className="mb-6">
                        <div className="font-bold text-xs uppercase bg-black text-white p-1.5 px-3 mb-4">
                          {naskahSectionMap.getPrefix('uraian')}URAIAN / ESAI (Jawablah dengan jelas dan terstruktur!)
                        </div>
                        <div className="space-y-4 text-xs">
                          {uraianList.map((item) => (
                            <div key={item.no} className="break-inside-avoid">
                              {item.stimulus && (
                                <div className="mb-1.5 p-2 bg-slate-50 border border-slate-300 italic text-justify">
                                  {item.stimulus}
                                </div>
                              )}
                              <div className="flex items-start gap-2 font-medium">
                                <span className="font-bold">{item.no}.</span>
                                <span>{item.pertanyaan}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-8 pt-4 border-t border-black text-center text-xs font-bold uppercase tracking-widest">
                      --- SELAMAT MENGERJAKAN ---
                    </div>
                  </div>
                )}

                {/* TAB 3: DOKUMEN 2 — LEMBAR JAWABAN SISWA (LJS) */}
                {activeDocTab === 'doc2_ljs' && (
                  <div className={`${paperSize === 'F4' ? 'f4-page' : 'a4-page'} text-black font-serif-exam text-xs leading-normal`}>
                    <div className="text-center pb-2 mb-3 kop-border-double">
                      <h3 className="text-xs font-bold uppercase tracking-wider">LEMBAR JAWABAN SISWA (LJS)</h3>
                      <h2 className="text-sm font-bold uppercase text-black">
                        {metaForView.jenisAsesmen} - {metaForView.sekolah}
                      </h2>
                      <p className="text-[11px] text-slate-600">
                        Mata Pelajaran: {metaForView.mapel} | Tahun Ajaran: {metaForView.ta}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 border border-black p-2.5 mb-3 text-[11px]">
                      <div>
                        <div className="mb-1"><span className="inline-block w-24 font-bold">Nama Lengkap</span>: ..................................................</div>
                        <div><span className="inline-block w-24 font-bold">Nomor Peserta</span>: ..................................................</div>
                      </div>
                      <div>
                        <div className="mb-1"><span className="inline-block w-24 font-bold">Kelas / Fase</span>: Kelas {metaForView.kelas} ({metaForView.fase})</div>
                        <div><span className="inline-block w-24 font-bold">Hari / Tanggal</span>: {metaForView.tanggal}</div>
                      </div>
                    </div>

                    <div className="border border-black p-2 mb-4 text-[10px] bg-slate-50">
                      <strong>Petunjuk:</strong> Berilah tanda silang [X] pada pilihan ganda, centang [✓] pada PG Kompleks, lingkari (B)/(S) untuk Benar-Salah, atau tuliskan jawaban singkat/uraian di kolom yang tersedia.
                    </div>

                    {pgList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-[11px] uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('pg')}LEMBAR JAWABAN PILIHAN GANDA
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          {pgList.map((item) => (
                            <div key={item.no} className="border border-slate-300 p-1.5 rounded flex items-center justify-between">
                              <span className="font-bold w-6 text-center">{item.no}.</span>
                              <div className="flex items-center gap-1 font-mono text-slate-800">
                                {metaForView.opsiKeys.map((k) => (
                                  <span key={k}>({k})</span>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {pgKompleksList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-[11px] uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('pgk')}LEMBAR JAWABAN PG KOMPLEKS
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                          {pgKompleksList.map((item) => (
                            <div key={item.no} className="border border-slate-300 p-1.5 rounded flex items-center justify-between">
                              <span className="font-bold w-6 text-center">{item.no}.</span>
                              <div className="flex items-center gap-1.5 font-mono text-slate-800">
                                {metaForView.opsiKeys.map((k) => (
                                  <span key={k}>☐{k}</span>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {bsList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-[11px] uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('bs')}LEMBAR JAWABAN BENAR / SALAH
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          {bsList.map((item) => (
                            <div key={item.no} className="border border-slate-300 p-1.5 rounded flex items-center justify-between">
                              <span className="font-bold w-6 text-center">{item.no}.</span>
                              <div className="flex items-center gap-2 font-mono text-slate-800">
                                <span>(B)</span>
                                <span>(S)</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {jodohList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-[11px] uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('jodoh')}LEMBAR JAWABAN MENJODOHKAN
                        </div>
                        <div className="space-y-2">
                          {jodohList.map((item) => (
                            <div key={item.no} className="border border-black p-2 flex items-start gap-2">
                              <span className="font-bold w-8 text-center">{item.no}.</span>
                              <div className="flex-1 text-[11px]">Pasangan: 1 ↔ .... , 2 ↔ .... , 3 ↔ ....</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {isianList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-[11px] uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('isian')}LEMBAR JAWABAN ISIAN SINGKAT
                        </div>
                        <div className="space-y-2">
                          {isianList.map((item) => (
                            <div key={item.no} className="border border-black p-2 flex items-start gap-2">
                              <span className="font-bold w-6 text-center">{item.no}.</span>
                              <div className="flex-1 border-b border-dotted border-black min-h-[20px]" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {uraianList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-[11px] uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('uraian')}LEMBAR JAWABAN URAIAN
                        </div>
                        <div className="space-y-3">
                          {uraianList.map((item) => (
                            <div key={item.no} className="border border-black p-2.5">
                              <div className="font-bold mb-1">Nomor {item.no}:</div>
                              <div className="space-y-3 pt-1">
                                <div className="border-b border-slate-300 h-4" />
                                <div className="border-b border-slate-300 h-4" />
                                <div className="border-b border-slate-300 h-4" />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-6 pt-4 border-t border-black grid grid-cols-2 gap-4 items-start">
                      <table className="w-full text-center border-collapse border border-black text-[10px]">
                        <thead>
                          <tr className="bg-slate-100 font-bold">
                            <th className="border border-black p-1">Skor PG / Obj</th>
                            <th className="border border-black p-1">Skor Isian</th>
                            <th className="border border-black p-1">Skor Uraian</th>
                            <th className="border border-black p-1 bg-slate-200">Nilai Akhir</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="h-10">
                            <td className="border border-black" />
                            <td className="border border-black" />
                            <td className="border border-black" />
                            <td className="border border-black font-bold" />
                          </tr>
                        </tbody>
                      </table>
                      <div className="grid grid-cols-3 text-center text-[10px]">
                        <div><p>Peserta,</p><div className="h-12" /><p>( ............ )</p></div>
                        <div><p>Pengawas,</p><div className="h-12" /><p>( ............ )</p></div>
                        <div><p>Pemeriksa,</p><div className="h-12" /><p>( ............ )</p></div>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 4: DOKUMEN 3 — KUNCI JAWABAN & RUBRIK GURU */}
                {activeDocTab === 'doc3_kunci' && (
                  <div className={`${paperSize === 'F4' ? 'f4-page' : 'a4-page'} text-black font-serif-exam text-xs leading-relaxed`}>
                    <div className="bg-red-700 text-white font-bold text-center py-1 text-xs tracking-widest mb-3 uppercase">
                      DOKUMEN GURU – RAHASIA – TIDAK UNTUK DIBAGIKAN KEPADA SISWA
                    </div>

                    <div className="text-center pb-2 mb-4 kop-border-double">
                      <h2 className="text-sm font-bold uppercase text-black">KUNCI JAWABAN &amp; PEDOMAN PENSKORAN</h2>
                      <h3 className="text-xs font-bold uppercase text-slate-700">
                        {metaForView.jenisAsesmen} &bull; {metaForView.sekolah}
                      </h3>
                      <p className="text-[11px] text-slate-600">
                        Mata Pelajaran: {metaForView.mapel} | Kelas: {metaForView.kelas} ({metaForView.fase}) | TA: {metaForView.ta}
                      </p>
                    </div>

                    {pgList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-xs uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('pg')}KUNCI JAWABAN PILIHAN GANDA
                        </div>
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-100 font-bold text-center">
                              <th className="border border-black p-1.5 w-10">No</th>
                              <th className="border border-black p-1.5 w-16">Kunci</th>
                              <th className="border border-black p-1.5 text-left">Lingkup Materi</th>
                              <th className="border border-black p-1.5 text-center w-24">Level</th>
                              <th className="border border-black p-1.5 text-center w-16">Skor</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pgList.map((item) => (
                              <tr key={item.no}>
                                <td className="border border-black p-1 text-center font-bold">{item.no}</td>
                                <td className="border border-black p-1 text-center font-bold">{item.kunci}</td>
                                <td className="border border-black p-1">{item.materi}</td>
                                <td className="border border-black p-1 text-center">{item.level}</td>
                                <td className="border border-black p-1 text-center">1</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {pgKompleksList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-xs uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('pgk')}KUNCI JAWABAN PG KOMPLEKS
                        </div>
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-100 font-bold text-center">
                              <th className="border border-black p-1.5 w-10">No</th>
                              <th className="border border-black p-1.5 w-24">Kunci</th>
                              <th className="border border-black p-1.5 text-left">Lingkup Materi</th>
                              <th className="border border-black p-1.5 text-center w-20">Skor</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pgKompleksList.map((item) => (
                              <tr key={item.no}>
                                <td className="border border-black p-1 text-center font-bold">{item.no}</td>
                                <td className="border border-black p-1 text-center font-bold">{item.kunci}</td>
                                <td className="border border-black p-1">{item.materi}</td>
                                <td className="border border-black p-1 text-center">2</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {bsList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-xs uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('bs')}KUNCI JAWABAN BENAR / SALAH
                        </div>
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-100 font-bold text-center">
                              <th className="border border-black p-1.5 w-10">No</th>
                              <th className="border border-black p-1.5 w-24">Kunci</th>
                              <th className="border border-black p-1.5 text-left">Lingkup Materi</th>
                              <th className="border border-black p-1.5 text-center w-16">Skor</th>
                            </tr>
                          </thead>
                          <tbody>
                            {bsList.map((item) => (
                              <tr key={item.no}>
                                <td className="border border-black p-1 text-center font-bold">{item.no}</td>
                                <td className="border border-black p-1 text-center font-bold">{item.kunci}</td>
                                <td className="border border-black p-1">{item.materi}</td>
                                <td className="border border-black p-1 text-center">1</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {jodohList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-xs uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('jodoh')}KUNCI JAWABAN MENJODOHKAN
                        </div>
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-100 font-bold text-center">
                              <th className="border border-black p-1.5 w-10">No</th>
                              <th className="border border-black p-1.5 text-left">Pasangan Kunci</th>
                              <th className="border border-black p-1.5 text-center w-16">Skor</th>
                            </tr>
                          </thead>
                          <tbody>
                            {jodohList.map((item) => (
                              <tr key={item.no}>
                                <td className="border border-black p-1 text-center font-bold">{item.no}</td>
                                <td className="border border-black p-1 font-semibold">
                                  {item.opsi ? Object.values(item.opsi).join(' | ') : item.kunci}
                                </td>
                                <td className="border border-black p-1 text-center">3</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {isianList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-xs uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('isian')}KUNCI JAWABAN ISIAN SINGKAT
                        </div>
                        <table className="w-full border-collapse border border-black text-[11px]">
                          <thead>
                            <tr className="bg-slate-100 font-bold text-center">
                              <th className="border border-black p-1.5 w-10">No</th>
                              <th className="border border-black p-1.5 text-left">Kunci Jawaban</th>
                              <th className="border border-black p-1.5 text-center w-20">Skor Maks</th>
                            </tr>
                          </thead>
                          <tbody>
                            {isianList.map((item) => (
                              <tr key={item.no}>
                                <td className="border border-black p-1 text-center font-bold">{item.no}</td>
                                <td className="border border-black p-1 font-semibold">{item.kunci}</td>
                                <td className="border border-black p-1 text-center">2</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {uraianList.length > 0 && (
                      <div className="mb-5">
                        <div className="font-bold text-xs uppercase bg-black text-white px-2 py-1 mb-2">
                          {naskahSectionMap.getPrefix('uraian')}RUBRIK PENSKORAN ANALITIK URAIAN
                        </div>
                        <div className="space-y-3">
                          {tahap1Data.rekapitulasi.rubrikUraian.map((ru) => (
                            <div key={ru.no} className="border border-black p-2.5 text-[11px] break-inside-avoid">
                              <div className="font-bold text-xs mb-1.5 border-b border-black pb-1 flex justify-between">
                                <span>Nomor {ru.no}: {ru.indikator}</span>
                                <span>Skor Maks: {ru.skorMaks}</span>
                              </div>
                              <table className="w-full border-collapse border border-black text-[10px]">
                                <tbody>
                                  <tr>
                                    <td className="border border-black p-1 font-bold w-24 text-center">Sangat Baik</td>
                                    <td className="border border-black p-1">{ru.kriteria.sangatBaik}</td>
                                  </tr>
                                  <tr>
                                    <td className="border border-black p-1 font-bold text-center">Baik</td>
                                    <td className="border border-black p-1">{ru.kriteria.baik}</td>
                                  </tr>
                                  <tr>
                                    <td className="border border-black p-1 font-bold text-center">Cukup</td>
                                    <td className="border border-black p-1">{ru.kriteria.cukup}</td>
                                  </tr>
                                  <tr>
                                    <td className="border border-black p-1 font-bold text-center">Kurang</td>
                                    <td className="border border-black p-1">{ru.kriteria.kurang}</td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-8 pt-4 border-t border-black flex justify-between items-start text-center text-xs">
                      <div>
                        <p>Mengetahui,</p>
                        <p className="font-bold">Kepala Satuan Pendidikan</p>
                        <div className="h-14" />
                        <p className="font-bold underline">{metaForView.kepalaSekolah}</p>
                        <p className="text-[10px]">NIP. {metaForView.nipKepala}</p>
                      </div>
                      <div>
                        <p>Ditetapkan, {metaForView.tanggal}</p>
                        <p className="font-bold">Guru Pengampu Mata Pelajaran</p>
                        <div className="h-14" />
                        <p className="font-bold underline">{metaForView.guru}</p>
                        <p className="text-[10px]">NIP. {metaForView.nipGuru}</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MODAL STATUS SERVER AI */}
      {showAiStatusModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-5 text-white space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Cpu className="text-blue-400" size={18} />
                <h3 className="font-bold text-sm">Status Engine AI Server</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAiStatusModal(false)}
                className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {isLoadingAiStatus ? (
              <div className="py-4 text-center text-xs text-slate-400">Memeriksa konektivitas server AI...</div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-between">
                  <span className="text-slate-300">Kunci Gemini Server:</span>
                  <span className={`font-bold px-2 py-0.5 rounded ${(aiServerStatus?.configured || aiServerStatus?.available) ? 'bg-emerald-900/70 text-emerald-300' : 'bg-amber-900/70 text-amber-300'}`}>
                    {(aiServerStatus?.configured || aiServerStatus?.available) ? 'Terkonfigurasi' : 'Heuristic Fallback Aktif'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Generator ini berjalan melalui proxy aman server (`/api/ai/generate-kartu-soal` &amp; `/api/ai/generate-cbt-semester-soal`) dengan pengalihan model otomatis dan Curriculum Heuristic Engine apabila kuota API terbatas.
                </p>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowAiStatusModal(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL RIWAYAT GENERATOR TERPADU (RIWAYAT_GENERATOR) */}
      {showRiwayatModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 no-print">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-5xl w-full p-5 text-white space-y-4 shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 shrink-0">
              <div className="flex items-center gap-2">
                <History className="text-amber-400" size={18} />
                <div>
                  <h3 className="font-bold text-sm">RIWAYAT_GENERATOR (Semester &amp; Per-Topik Terpadu)</h3>
                  <p className="text-[11px] text-slate-400">
                    Seluruh aktivitas generator tersimpan dalam satu sheet terpadu dan ikut diekspor ke Excel (.xlsx).
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportToExcelWorkbook(activeExcelFormat)}
                  className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet size={13} />
                  <span>Ekspor Excel + Riwayat</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRiwayatModal(false)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="overflow-auto flex-1 border border-slate-800 rounded-xl">
              <table className="w-full text-[11px] border-collapse">
                <thead className="bg-slate-800 text-slate-200 sticky top-0">
                  <tr>
                    <th className="p-2 text-left border-b border-slate-700">WAKTU</th>
                    <th className="p-2 text-left border-b border-slate-700">JENIS</th>
                    <th className="p-2 text-left border-b border-slate-700">JENJANG</th>
                    <th className="p-2 text-center border-b border-slate-700">KELAS</th>
                    <th className="p-2 text-center border-b border-slate-700">SEMESTER</th>
                    <th className="p-2 text-left border-b border-slate-700">MAPEL</th>
                    <th className="p-2 text-center border-b border-slate-700">JUMLAH</th>
                    <th className="p-2 text-center border-b border-slate-700">STATUS</th>
                    <th className="p-2 text-left border-b border-slate-700">CATATAN</th>
                  </tr>
                </thead>
                <tbody>
                  {riwayatList.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-400">
                        Belum ada riwayat generator. Riwayat otomatis tercatat setiap kali menyusun soal Semester, Per-Topik, Manual, PDF, atau Batch.
                      </td>
                    </tr>
                  ) : (
                    riwayatList.map((item, idx) => (
                      <tr key={idx} className="border-b border-slate-800/80 hover:bg-slate-800/40">
                        <td className="p-2 font-mono whitespace-nowrap text-slate-300">{item.WAKTU}</td>
                        <td className="p-2 font-bold text-blue-300">{item.JENIS}</td>
                        <td className="p-2 text-slate-300">{item.JENJANG}</td>
                        <td className="p-2 text-center font-bold">{item.KELAS}</td>
                        <td className="p-2 text-center">{item.SEMESTER}</td>
                        <td className="p-2 font-semibold text-white">{item.MAPEL}</td>
                        <td className="p-2 text-center font-bold text-amber-300">{item.JUMLAH}</td>
                        <td className="p-2 text-center">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            item.STATUS === 'BERHASIL'
                              ? 'bg-emerald-900/70 text-emerald-300'
                              : item.STATUS === 'GAGAL' || item.STATUS === 'MATERI_TIDAK_DAPAT_DIAKSES'
                              ? 'bg-rose-900/70 text-rose-300'
                              : 'bg-amber-900/70 text-amber-300'
                          }`}>
                            {item.STATUS}
                          </span>
                        </td>
                        <td className="p-2 text-slate-300">{item.CATATAN}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
