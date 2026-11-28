import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  Clock,
  Sparkles,
  Save,
  Search,
  RefreshCw,
  Award
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { gradeEssayWithAI } from '../../services/aiPenugasanService';
import { PenugasanSoalItem } from '../../types/penugasanSoal';
import { getStoredGasUrl } from '../../utils/gasSync';

interface PemeriksaanPenilaianTabProps {
  tugasList: any[];
  submissions: any[];
  onSubmissionsUpdated: (nextList: any[]) => void;
}

export default function PemeriksaanPenilaianTab({
  tugasList,
  submissions,
  onSubmissionsUpdated
}: PemeriksaanPenilaianTabProps) {
  const [filterKelas, setFilterKelas] = useState('');
  const [filterStatusEsai, setFilterStatusEsai] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [overrideScores, setOverrideScores] = useState<Record<string, string>>({});
  const [regradingId, setRegradingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);

  const taskLookup = useMemo(() => {
    const map = new Map<string, any>();
    (tugasList || []).forEach((t) => {
      if (t.id) map.set(String(t.id), t);
      if (t.kodeSubTugas) map.set(String(t.kodeSubTugas), t);
    });
    return map;
  }, [tugasList]);

  const normalizedRecords = useMemo(() => {
    const fromPengumpulan = db.get<any>('PENGUMPULAN_TUGAS') || [];
    const merged = [...submissions, ...fromPengumpulan];
    const dedup = new Map<string, any>();
    merged.forEach((r) => {
      const tId = String(r.TugasID || r.tugasId || '').trim();
      const sId = String(r.NISN || r.nisn || r.SiswaID || r.studentId || '').trim().replace(/^'+/, '');
      if (!tId || !sId) return;
      const key = `${tId}__${sId}`;
      const existing = dedup.get(key) || {};
      dedup.set(key, { ...existing, ...r, _rowKey: key });
    });
    return Array.from(dedup.values()).filter((r) => {
      const st = String(r.Status || r.status || '').toLowerCase();
      return st !== 'belum mengumpulkan';
    });
  }, [submissions]);

  const filteredRecords = useMemo(() => {
    return normalizedRecords.filter((r) => {
      const kls = String(r.Kelas || r.kelas || '').trim();
      const esSt = String(r.StatusPenilaianEsai || r.statusPenilaianEsai || 'TERDINILAI_AI');
      if (filterKelas && kls !== filterKelas) return false;
      if (filterStatusEsai && esSt !== filterStatusEsai) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hay = `${r.NamaSiswa || r.studentName || ''} ${r.JudulTugas || r.Mapel || ''} ${r.NISN || r.nisn || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [normalizedRecords, filterKelas, filterStatusEsai, searchQuery]);

  const classList = useMemo(() => {
    const set = new Set<string>();
    normalizedRecords.forEach((r) => {
      const k = String(r.Kelas || r.kelas || '').trim();
      if (k) set.add(k);
    });
    return Array.from(set).sort();
  }, [normalizedRecords]);

  const extractEssayInfo = (record: any): {
    question?: PenugasanSoalItem;
    studentAnswer: string;
    maxWeight: number;
  } => {
    const task = taskLookup.get(String(record.TugasID || record.tugasId || '')) || null;
    const soalList: PenugasanSoalItem[] = Array.isArray(task?.soalList) ? task.soalList : [];
    const essayQ = soalList.find((q) => q.TIPE === 'Esai');
    let answersObj: Record<string, any> = {};
    try {
      answersObj =
        typeof record.AnswersJSON === 'string'
          ? JSON.parse(record.AnswersJSON)
          : record.answers || record.jawabanDetail || {};
    } catch {}
    const studentAnswer = essayQ
      ? String(answersObj[essayQ.SOAL_ID] || record.textJawaban || '').trim()
      : String(record.textJawaban || '').trim();

    return {
      question: essayQ,
      studentAnswer,
      maxWeight: Number(essayQ?.BOBOT || 15)
    };
  };

  const handleSaveManualOrRegrade = async (
    record: any,
    nextEssayScore: number,
    nextStatus: 'TERDINILAI_AI' | 'DINILAI_GURU',
    feedbackText?: string
  ) => {
    const rowKey = record._rowKey;
    setSavingId(rowKey);
    try {
      const objPoints = Number(record.SkorObjektif ?? 0);
      const { maxWeight } = extractEssayInfo(record);
      const clampedEssay = Math.min(maxWeight, Math.max(0, Number(nextEssayScore) || 0));
      const newFinal = Math.min(100, Math.round(objPoints + clampedEssay));

      const updatedPayload = {
        ...record,
        SkorEsai: clampedEssay,
        NilaiAkhir: newFinal,
        nilai: newFinal,
        StatusPenilaianEsai: nextStatus,
        Status: 'SELESAI',
        status: 'Sudah Mengumpulkan',
        AlasanNilaiAi: feedbackText ?? record.AlasanNilaiAi ?? '',
        catatanGuru: feedbackText ?? record.catatanGuru ?? `Nilai akhir diperbarui (${nextStatus})`
      };

      await fetch('/api/penugasan/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submission: updatedPayload,
          allowOverwrite: true,
          scriptUrl: getStoredGasUrl()
        })
      });

      const currentAll = db.get<any>('hasil_tugas_kbm') || submissions || [];
      const tId = String(record.TugasID || record.tugasId || '');
      const sId = String(record.NISN || record.nisn || record.SiswaID || '').replace(/^'+/, '');
      const nextAll = [
        updatedPayload,
        ...currentAll.filter(
          (x: any) =>
            !(String(x.TugasID || x.tugasId || '') === tId &&
              String(x.NISN || x.nisn || x.SiswaID || '').replace(/^'+/, '') === sId)
        )
      ];
      db.set('hasil_tugas_kbm', nextAll);
      db.set('PENGUMPULAN_TUGAS', nextAll);
      onSubmissionsUpdated(nextAll);

      Swal.fire({
        icon: 'success',
        title: 'Nilai Disimpan',
        text: `Nilai akhir ${record.NamaSiswa || record.studentName}: ${newFinal}`,
        timer: 1800,
        showConfirmButton: false
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan Nilai',
        text: err?.message || 'Coba ulangi sesaat lagi.'
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleTriggerAiRegrade = async (record: any) => {
    const rowKey = record._rowKey;
    const { question, studentAnswer, maxWeight } = extractEssayInfo(record);
    if (!question) {
      Swal.fire({
        icon: 'info',
        title: 'Soal Esai Tidak Ditemukan',
        text: 'Paket soal untuk tugas ini tidak memiliki butir Esai atau belum dimuat.'
      });
      return;
    }
    setRegradingId(rowKey);
    try {
      const res = await gradeEssayWithAI({
        question: question.PERTANYAAN,
        idealAnswer: question.contohJawabanIdeal || question.CorrectAnswer || '',
        rubric: question.rubrikPenilaian || '',
        studentAnswer,
        maxWeight,
        mapel: record.Mapel || question.MAPEL || '',
        kelas: record.Kelas || record.kelas || ''
      });
      if (res.statusPenilaianEsai === 'TERDINILAI_AI' && res.score !== null) {
        await handleSaveManualOrRegrade(record, res.score, 'TERDINILAI_AI', res.feedbackAi);
      } else {
        Swal.fire({
          icon: 'warning',
          title: 'AI Belum Tersedia',
          text: res.feedbackAi
        });
      }
    } finally {
      setRegradingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <select
          value={filterKelas}
          onChange={(e) => setFilterKelas(e.target.value)}
          className="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
        >
          <option value="">Semua Kelas</option>
          {classList.map((k) => (
            <option key={k} value={k}>Kelas {k}</option>
          ))}
        </select>

        <select
          value={filterStatusEsai}
          onChange={(e) => setFilterStatusEsai(e.target.value)}
          className="px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
        >
          <option value="">Semua Status Penilaian Esai</option>
          <option value="MENUNGGU_PENILAIAN">Menunggu Penilaian Guru</option>
          <option value="TERDINILAI_AI">Dinilai Otomatis AI</option>
          <option value="DINILAI_GURU">Dikoreksi / Override Guru</option>
        </select>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama siswa / NISN / judul tugas..."
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800"
          />
        </div>
      </div>

      <div className="space-y-3">
        {filteredRecords.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            Belum ada pengumpulan penugasan yang memerlukan pemeriksaan pada filter ini.
          </div>
        ) : (
          filteredRecords.slice(0, 60).map((rec) => {
            const rowKey = rec._rowKey;
            const { question, studentAnswer, maxWeight } = extractEssayInfo(rec);
            const essayStatus = String(rec.StatusPenilaianEsai || 'TERDINILAI_AI');
            const inputVal =
              overrideScores[rowKey] !== undefined
                ? overrideScores[rowKey]
                : rec.SkorEsai !== undefined && rec.SkorEsai !== '' && rec.SkorEsai !== null
                  ? String(rec.SkorEsai)
                  : '';

            return (
              <div key={rowKey} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3 shadow-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-bold text-slate-900">
                        {rec.NamaSiswa || rec.studentName}
                      </h4>
                      <span className="text-xs text-slate-500 font-mono">
                        ({String(rec.NISN || rec.nisn || '').replace(/^'+/, '')} • Kls {rec.Kelas || rec.kelas})
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-blue-700 mt-0.5">
                      {rec.JudulTugas || rec.Mapel || rec.TugasID}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                      essayStatus === 'MENUNGGU_PENILAIAN'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : essayStatus === 'DINILAI_GURU'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-blue-50 text-blue-800 border border-blue-200'
                    }`}>
                      {essayStatus === 'MENUNGGU_PENILAIAN' ? <Clock className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      <span>{essayStatus}</span>
                    </span>
                    <span className="px-3 py-1 rounded-lg bg-slate-900 text-white text-xs font-extrabold inline-flex items-center gap-1">
                      <Award className="w-3.5 h-3.5" />
                      <span>Nilai: {rec.NilaiAkhir ?? rec.nilai ?? 0}</span>
                    </span>
                  </div>
                </div>

                {question && (
                  <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5 space-y-2 text-xs">
                    <p className="font-bold text-slate-800">Soal Esai (Maks {maxWeight} Poin): {question.PERTANYAAN}</p>
                    <p className="text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200">
                      <span className="font-bold text-slate-900">Jawaban Siswa: </span>
                      {studentAnswer || '(Kosong)'}
                    </p>
                    {rec.AlasanNilaiAi && (
                      <p className="text-blue-800">
                        <span className="font-bold">Evaluasi AI: </span>
                        {rec.AlasanNilaiAi}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
                  <div className="flex flex-wrap items-center gap-3 text-slate-600">
                    <span>Skor Objektif: <strong>{rec.SkorObjektif ?? 0}</strong></span>
                    <span>Skor Esai: <strong>{rec.SkorEsai !== '' && rec.SkorEsai !== undefined ? rec.SkorEsai : 'Belum'}</strong> / {maxWeight}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={regradingId === rowKey}
                      onClick={() => handleTriggerAiRegrade(rec)}
                      className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {regradingId === rowKey ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      <span>Nilai Ulang AI</span>
                    </button>

                    <input
                      type="number"
                      min={0}
                      max={maxWeight}
                      step="0.5"
                      value={inputVal}
                      onChange={(e) => setOverrideScores((p) => ({ ...p, [rowKey]: e.target.value }))}
                      placeholder={`0-${maxWeight}`}
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-900"
                    />

                    <button
                      type="button"
                      disabled={savingId === rowKey || inputVal === ''}
                      onClick={() => handleSaveManualOrRegrade(rec, Number(inputVal), 'DINILAI_GURU', 'Nilai esai ditetapkan oleh guru.')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>Simpan Nilai Guru</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
