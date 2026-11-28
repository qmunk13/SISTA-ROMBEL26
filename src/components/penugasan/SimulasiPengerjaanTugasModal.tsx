import React from 'react';
import { PenugasanSoalItem, ExamEvaluationSummary } from '../../types/penugasanSoal';
import MobileExamAssignmentSolver from '../shared/MobileExamAssignmentSolver';

interface SimulasiPengerjaanTugasModalProps {
  isOpen: boolean;
  onClose: () => void;
  examTitle: string;
  examId?: string;
  kelas?: string;
  durasiMenit?: number;
  questions: PenugasanSoalItem[];
  studentInfo?: {
    id?: string;
    name?: string;
    kelas?: string;
    nisn?: string;
  };
  student?: {
    id?: string;
    name?: string;
    kelas?: string;
    class?: string;
    nisn?: string;
  };
  enableAntiCheat?: boolean;
  isPreview?: boolean;
  mode?: 'penugasan' | 'cbt';
  examMeta?: any;
  onSaveResult?: (result: ExamEvaluationSummary) => void;
}

export default function SimulasiPengerjaanTugasModal({
  isOpen,
  onClose,
  examTitle,
  examId = '',
  kelas = '',
  durasiMenit = 60,
  questions,
  studentInfo,
  student,
  enableAntiCheat = false,
  isPreview,
  mode = 'penugasan',
  examMeta,
  onSaveResult
}: SimulasiPengerjaanTugasModalProps) {
  const activeStudent = student || studentInfo || { id: 'PREVIEW', name: 'Peserta Didik', kelas: kelas || '' };
  const firstQ = questions?.[0];
  const derivedMapel = firstQ?.MAPEL || examMeta?.mapel || 'Penugasan';
  const derivedKelas = kelas || activeStudent.kelas || (activeStudent as any).class || firstQ?.KELAS || '';
  const effectivePreview = isPreview !== undefined ? isPreview : !onSaveResult;

  return (
    <MobileExamAssignmentSolver
      isOpen={isOpen}
      onClose={onClose}
      mode={mode}
      examId={examId || firstQ?.MAPEL_ID || 'TGS-001'}
      examTitle={examTitle}
      mapel={derivedMapel}
      kelas={derivedKelas}
      durasiMenit={durasiMenit}
      questions={questions}
      student={activeStudent}
      examMeta={examMeta}
      isPreview={effectivePreview}
      enableAntiCheat={mode === 'cbt' ? enableAntiCheat : false}
      requireToken={mode === 'cbt' && !effectivePreview}
      onCompleted={({ summary }) => {
        onSaveResult?.(summary);
      }}
    />
  );
}
