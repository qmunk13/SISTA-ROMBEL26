import React, { useMemo } from 'react';
import { PenugasanSoalItem } from '../../types/penugasanSoal';
import { normalizeAnyQuestionToPenugasanItem } from '../../utils/penugasanScoring';
import { generatePedagogicalQuestions } from '../../utils/cbtGoogleSheetService';
import MobileExamAssignmentSolver from '../shared/MobileExamAssignmentSolver';

interface QuestionItem {
  id: number | string;
  pertanyaan: string;
  tipe: 'Pilihan Ganda';
  opsi: {
    a: string;
    b: string;
    c: string;
    d: string;
    e?: string;
  };
  kunci: string;
  bobot: number;
  pembahasan?: string;
  gambar?: string;
  gambarUrl?: string;
  imageUrl?: string;
  LinkGambar?: string;
}

interface KuisPilihanGandaModalProps {
  isOpen: boolean;
  onClose: () => void;
  tugas: {
    id: string;
    judul: string;
    mapel: string;
    kelas: string;
    tenggat?: string;
    soalList?: Array<QuestionItem | PenugasanSoalItem | any>;
    isCbtExam?: boolean;
    isExam?: boolean;
    isTugas?: boolean;
    isPenugasan?: boolean;
    type?: string;
    kategori?: string;
    jenjang?: string;
    durasi?: number | string;
    waktu?: number | string;
    jenis?: string;
    [key: string]: any;
  } | null;
  student?: {
    id?: string;
    name?: string;
    nama?: string;
    nisn?: string;
    class?: string;
    [key: string]: any;
  } | null;
  onQuizCompleted?: (score: number, correctCount: number, totalCount: number) => void;
}

function parseDurationMinutes(rawDuration: any): number {
  if (typeof rawDuration === 'number' && !isNaN(rawDuration) && rawDuration > 0) {
    return rawDuration;
  }
  const match = String(rawDuration || '').match(/(\d+)/);
  if (match?.[1]) {
    const val = parseInt(match[1], 10);
    if (val > 0) return val;
  }
  return 60;
}

export default function KuisPilihanGandaModal({
  isOpen,
  onClose,
  tugas,
  student,
  onQuizCompleted
}: KuisPilihanGandaModalProps) {
  const isCbt = Boolean(tugas?.isCbtExam || tugas?.isExam || tugas?.type === 'CBT_EXAM');

  const normalizedQuestions = useMemo<PenugasanSoalItem[]>(() => {
    if (!tugas) return [];
    const sourceList =
      Array.isArray(tugas.soalList) && tugas.soalList.length > 0
        ? tugas.soalList
        : generatePedagogicalQuestions(
            tugas.mapel || 'Mata Pelajaran',
            tugas.kelas || student?.class || '4',
            20
          );

    return sourceList.map((q: any, idx: number) => {
      const item = normalizeAnyQuestionToPenugasanItem(q, idx, tugas.id);
      return {
        ...item,
        GAMBAR_URL: '', // Strictly text-only exam/quiz view
        pembahasan: item.pembahasan || q.pembahasan,
        contohJawabanIdeal: item.contohJawabanIdeal || q.contohJawabanIdeal,
        rubrikPenilaian: item.rubrikPenilaian || q.rubrikPenilaian
      };
    });
  }, [tugas, student?.class]);

  if (!isOpen || !tugas) return null;

  const durationMinutes = parseDurationMinutes(tugas.durasi ?? tugas.waktu ?? 60);

  return (
    <MobileExamAssignmentSolver
      isOpen={isOpen}
      onClose={onClose}
      mode={isCbt ? 'cbt' : 'penugasan'}
      examId={tugas.id}
      examTitle={tugas.judul || tugas.mapel || 'Evaluasi Pembelajaran'}
      mapel={tugas.mapel || 'Mata Pelajaran'}
      kelas={tugas.kelas || student?.class || ''}
      jenjang={tugas.jenjang || ''}
      durasiMenit={durationMinutes}
      questions={normalizedQuestions}
      student={student}
      examMeta={tugas}
      isPreview={Boolean(tugas.isPreview)}
      enableAntiCheat={isCbt && !tugas.isPreview}
      requireToken={isCbt && !tugas.isPreview}
      onCompleted={({ summary }) => {
        onQuizCompleted?.(summary.finalScore, summary.stats.correct, summary.stats.total);
      }}
    />
  );
}
