import React, { useState, useEffect, useMemo } from 'react';
import {
  BookOpen,
  FileQuestion,
  Sparkles,
  Play,
  RotateCcw,
  Award,
  Users,
  CheckCircle2,
  HelpCircle,
  CheckSquare,
  FileSpreadsheet,
  LayoutDashboard,
  FileText,
  Clock,
  ExternalLink,
  ArrowRight,
  Layers
} from 'lucide-react';
import BankSoalTab from '../cbt/BankSoalTab';
const PenugasanPage = React.lazy(() => import('../../pages/PenugasanPage'));
const SilabusMateriPage = React.lazy(() => import('../../pages/SilabusMateriPage'));
import { db } from '../../data/db';
import { useStore } from '../../store';
import { matchClass, matchStatusActive } from '../../lib/utils';
import confetti from 'canvas-confetti';

interface ELearningModuleProps {
  initialSubTab?: string;
}

type ELearningSubTab =
  | 'dashboard'
  | 'materi-silabus'
  | 'penugasan'
  | 'bank-soal'
  | 'kuis-interaktif'
  | 'ice-breaking';

function resolveELearningSubTab(raw?: string): ELearningSubTab {
  const clean = String(raw || '').toLowerCase().trim();
  if (clean === 'kuis-interaktif' || clean === 'kuis') return 'kuis-interaktif';
  if (clean === 'ice-breaking') return 'ice-breaking';
  if (clean === 'penugasan' || clean === 'tugas') return 'penugasan';
  if (clean === 'materi-silabus' || clean === 'silabus' || clean === 'materi') return 'materi-silabus';
  if (clean === 'bank-soal') return 'bank-soal';
  return 'dashboard';
}

export default function ELearningModule({ initialSubTab = 'dashboard' }: ELearningModuleProps) {
  const { students } = useStore();
  const [activeSubTab, setActiveSubTab] = useState<ELearningSubTab>(() => resolveELearningSubTab(initialSubTab));
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    setActiveSubTab(resolveELearningSubTab(initialSubTab));
  }, [initialSubTab]);

  useEffect(() => {
    const onDbChange = () => setRefreshTick((t) => t + 1);
    window.addEventListener('erp-db-updated', onDbChange);
    window.addEventListener('storage', onDbChange);
    return () => {
      window.removeEventListener('erp-db-updated', onDbChange);
      window.removeEventListener('storage', onDbChange);
    };
  }, []);

  // Real DB metrics for Dashboard E-Learning (zero fabricated numbers)
  const dashboardStats = useMemo(() => {
    const silabusRaw = (db.get('master_silabus') || db.get('MASTER_SILABUS') || []) as any[];
    const silabusList = Array.isArray(silabusRaw) ? silabusRaw : [];

    const mapelRaw = (db.get('mata_pelajaran') || db.get('mapel') || []) as any[];
    const mapelSet = new Set<string>();
    if (Array.isArray(mapelRaw)) {
      mapelRaw.forEach((m: any) => {
        const name = String(m?.nama || m?.NamaMapel || m?.mapel || m?.name || '').trim();
        if (name) mapelSet.add(name.toLowerCase());
      });
    }
    silabusList.forEach((s: any) => {
      const name = String(s?.NamaMapel || s?.mataPelajaran || s?.mapel || '').trim();
      if (name) mapelSet.add(name.toLowerCase());
    });

    const tugasSources = [
      ...((db.get('tugas_kbm') as any[]) || []),
      ...((db.get('TUGAS') as any[]) || []),
      ...((db.get('assignments') as any[]) || []),
      ...((db.get('tugas') as any[]) || [])
    ];
    const tugasMap = new Map<string, any>();
    tugasSources.forEach((t: any) => {
      const id = String(t?.id || t?.TugasID || t?.idTugas || '').trim();
      if (id && !tugasMap.has(id) && !id.startsWith('TGS-MS-')) {
        tugasMap.set(id, t);
      }
    });
    const tugasList = Array.from(tugasMap.values());
    tugasList.forEach((t: any) => {
      const name = String(t?.mapel || t?.Mapel || '').trim();
      if (name) mapelSet.add(name.toLowerCase());
    });

    const subSources = [
      ...((db.get('hasil_tugas_kbm') as any[]) || []),
      ...((db.get('PENGUMPULAN_TUGAS') as any[]) || []),
      ...((db.get('assignment_submissions') as any[]) || [])
    ];
    const validSubmittedStatuses = new Set([
      'SUDAH MENGUMPULKAN',
      'SELESAI',
      'SUDAH DINILAI',
      'MENUNGGU_PENILAIAN',
      'TERDINILAI_AI',
      'DINILAI_GURU'
    ]);
    const submittedKeySet = new Set<string>();
    subSources.forEach((s: any, idx: number) => {
      const st = String(s?.status || s?.Status || '').trim().toUpperCase();
      const rawScore = s?.NilaiAkhir ?? s?.nilaiAkhir ?? s?.Nilai ?? s?.nilai;
      const hasScore = rawScore !== null && rawScore !== undefined && String(rawScore).trim() !== '';
      const isSubmitted =
        (validSubmittedStatuses.has(st) || hasScore) &&
        st !== 'BELUM MENGUMPULKAN' &&
        st !== 'BELUM DIKERJAKAN' &&
        st !== 'SEDANG_DIKERJAKAN';
      if (isSubmitted) {
        const tId = String(s?.tugasId || s?.TugasID || '').trim();
        const sKey = String(s?.nisn || s?.NISN || s?.studentId || s?.SiswaID || idx).trim();
        if (tId) submittedKeySet.add(`${tId}::${sKey}`);
      }
    });

    const activeStudents = (students || []).filter((s) => matchStatusActive(s?.status));
    let totalExpectedSubmissions = 0;
    let totalRecordedCollectedFromTasks = 0;

    tugasList.forEach((t: any) => {
      const tKelas = String(t?.kelas || t?.Kelas || t?.tingkatKelas || '').trim();
      const matchingStudents = tKelas
        ? activeStudents.filter((st) => matchClass(st.class, tKelas)).length
        : activeStudents.length;
      const fallbackTarget = Number(t?.totalSiswa || 0);
      totalExpectedSubmissions += matchingStudents > 0 ? matchingStudents : fallbackTarget;
      totalRecordedCollectedFromTasks += Number(t?.kumpul || 0);
    });

    const sudahDikumpulkan = Math.max(submittedKeySet.size, totalRecordedCollectedFromTasks);
    const belumDikumpulkan = Math.max(0, totalExpectedSubmissions - sudahDikumpulkan);

    const materiWithPdf = silabusList.filter(
      (r: any) => Boolean(r?.fileUrl || r?.FileUrl || r?.pdfUrl || r?.linkMateri)
    );
    const materiTerbaru = [...(materiWithPdf.length > 0 ? materiWithPdf : silabusList)]
      .slice(-6)
      .reverse();

    return {
      totalMapel: mapelSet.size,
      totalMateri: silabusList.length,
      totalMateriPdf: materiWithPdf.length,
      totalPenugasan: tugasList.length,
      belumDikumpulkan,
      sudahDikumpulkan,
      materiTerbaruCount: materiWithPdf.length,
      materiTerbaru,
      recentTugas: tugasList.slice(0, 5)
    };
  }, [students, refreshTick]);

  // Live questions from Spreadsheet/DB for Kuis Interaktif
  const liveQuestions = useMemo(() => {
    const rawSoal = (db.get('cbt_soal') || db.get('SOAL') || []) as any[];
    if (!Array.isArray(rawSoal)) return [];
    return rawSoal
      .filter((q) => (q.soal || q.Pertanyaan) && (q.a || q.PilihanA))
      .slice(0, 20)
      .map((q, idx) => ({
        id: q.idSoal || q.id || idx + 1,
        mapel: q.mapel || q.Mapel || q.MataPelajaran || 'Umum',
        pertanyaan: q.soal || q.Pertanyaan || '',
        options: [
          { key: 'A', text: q.a || q.PilihanA || '' },
          { key: 'B', text: q.b || q.PilihanB || '' },
          { key: 'C', text: q.c || q.PilihanC || '' },
          { key: 'D', text: q.d || q.PilihanD || '' }
        ].filter((o) => o.text),
        kunci: String(q.kunci || q.kunciJawaban || q.KunciJawaban || 'A').trim().toUpperCase()
      }));
  }, [activeSubTab, refreshTick]);

  const [quizIndex, setQuizIndex] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [quizFinished, setQuizFinished] = useState(false);

  // Ice breaking wheel / random student picker from real students
  const [pickedStudent, setPickedStudent] = useState<string | null>(null);
  const [iceCategory, setIceCategory] = useState<'semua' | 'fokus' | 'gerak' | 'literasi'>('semua');

  const iceActivities = [
    { title: 'Tepuk Fokus 1-2-3', category: 'fokus', guide: 'Instruksikan tepuk 1x untuk angka ganjil, 2x untuk kelipatan genap, diam untuk kata "Fokus!".' },
    { title: 'Rantai Kata Beruntun', category: 'literasi', guide: 'Siswa terpilih menyebutkan 1 kata sesuai materi, siswa berikutnya melanjutkan dari huruf terakhir.' },
    { title: 'Senam Peregangan 60 Detik', category: 'gerak', guide: 'Regangkan tangan ke atas, putar bahu kiri-kanan 8 hitungan untuk menyegarkan konsentrasi kelas.' },
    { title: 'Tebak Konsep Cepat', category: 'literasi', guide: 'Satu siswa menjelaskan istilah pelajaran tanpa menyebut kata aslinya dalam 20 detik.' }
  ];

  const handlePickRandomStudent = () => {
    const activeList = students.filter((s) => s && (s.name || s.nama));
    if (activeList.length === 0) {
      setPickedStudent('Belum ada data siswa tersinkronisasi dari Google Spreadsheet.');
      return;
    }
    const chosen = activeList[Math.floor(Math.random() * activeList.length)];
    setPickedStudent(`${chosen.name || chosen.nama} (${chosen.class || chosen.kelas || '-'})`);
    confetti({ particleCount: 40, spread: 60, origin: { y: 0.7 } });
  };

  const handleAnswerQuiz = (optKey: string) => {
    if (selectedAnswer || !liveQuestions[quizIndex]) return;
    setSelectedAnswer(optKey);
    const currentQ = liveQuestions[quizIndex];
    if (optKey === currentQ.kunci || currentQ.options.find((o) => o.key === optKey)?.text.toUpperCase() === currentQ.kunci) {
      setQuizScore((prev) => prev + 10);
      confetti({ particleCount: 30, spread: 50, origin: { y: 0.7 } });
    }
  };

  const handleNextQuiz = () => {
    if (quizIndex + 1 < liveQuestions.length) {
      setQuizIndex((prev) => prev + 1);
      setSelectedAnswer(null);
    } else {
      setQuizFinished(true);
    }
  };

  const subTabs: Array<{ id: ELearningSubTab; label: string; icon: React.ComponentType<any> }> = [
    { id: 'dashboard', label: 'Dashboard Pembelajaran', icon: LayoutDashboard },
    { id: 'materi-silabus', label: 'Materi Pembelajaran', icon: FileSpreadsheet },
    { id: 'penugasan', label: 'Penugasan', icon: CheckSquare },
    { id: 'bank-soal', label: 'Bank Soal', icon: FileQuestion },
    { id: 'kuis-interaktif', label: 'Kuis Interaktif', icon: Play },
    { id: 'ice-breaking', label: 'Ice Breaking', icon: Sparkles }
  ];

  return (
    <div className="space-y-6 w-full pb-12 animate-in fade-in">
      {/* Unified Header + Navigation Bar */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200 shrink-0">
              <BookOpen size={22} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">E-Learning & Pembelajaran</h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                Pusat pengelolaan materi silabus, penugasan siswa, bank soal, dan kuis interaktif.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-xl border border-slate-200/70">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const isActive = activeSubTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveSubTab(t.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* DASHBOARD E-LEARNING (6 REAL-DB KPI CARDS + LATEST MATERIALS) */}
      {activeSubTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-xs font-semibold text-slate-500 block">Total Mata Pelajaran</span>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">{dashboardStats.totalMapel}</div>
              <span className="text-[11px] text-slate-400">Aktif di silabus</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-xs font-semibold text-slate-500 block">Total Materi</span>
              <div className="text-2xl font-bold text-blue-600 tabular-nums">{dashboardStats.totalMateri}</div>
              <span className="text-[11px] text-slate-400">Topik MASTER_SILABUS</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-xs font-semibold text-slate-500 block">Total Penugasan</span>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">{dashboardStats.totalPenugasan}</div>
              <span className="text-[11px] text-slate-400">Tugas terdaftar</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-xs font-semibold text-amber-700 block">Belum Dikumpulkan</span>
              <div className="text-2xl font-bold text-amber-600 tabular-nums">{dashboardStats.belumDikumpulkan}</div>
              <span className="text-[11px] text-slate-400">Menunggu siswa</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-xs font-semibold text-emerald-700 block">Sudah Dikumpulkan</span>
              <div className="text-2xl font-bold text-emerald-600 tabular-nums">{dashboardStats.sudahDikumpulkan}</div>
              <span className="text-[11px] text-slate-400">Rekam pengumpulan</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <span className="text-xs font-semibold text-blue-700 block">Materi Terbaru (PDF)</span>
              <div className="text-2xl font-bold text-blue-700 tabular-nums">{dashboardStats.materiTerbaruCount}</div>
              <span className="text-[11px] text-slate-400">Berkas siap dibaca</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Latest Silabus Materials */}
            <div className="lg:col-span-7 bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <FileText size={18} className="text-blue-600" />
                  <h2 className="text-base font-bold text-slate-900">Materi Pembelajaran Terbaru</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('materi-silabus')}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                >
                  <span>Lihat Semua</span>
                  <ArrowRight size={13} />
                </button>
              </div>

              {dashboardStats.materiTerbaru.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500">
                  Belum ada data materi di MASTER_SILABUS. Sinkronkan sheet terlebih dahulu pada menu Materi Pembelajaran.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {dashboardStats.materiTerbaru.map((item: any, idx: number) => {
                    const fileLink = item.fileUrl || item.FileUrl || item.pdfUrl || item.linkMateri;
                    return (
                      <div
                        key={item.id || item.kodeSubTugas || idx}
                        className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                            <span className="text-blue-700">{item.NamaMapel || item.mataPelajaran || 'Mapel'}</span>
                            <span className="text-slate-300">&bull;</span>
                            <span className="text-slate-500">Kelas {item.kelas || '-'} ({item.semester || 'Ganjil'})</span>
                          </div>
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {item.topikSubTugas || item.temaModul || 'Topik Silabus'}
                          </p>
                        </div>
                        {fileLink ? (
                          <a
                            href={fileLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-1.5 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 self-start sm:self-center"
                          >
                            <span>Buka Materi</span>
                            <ExternalLink size={12} />
                          </a>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-400 shrink-0">Belum bertaut PDF</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Quick Navigation & Recent Assignments */}
            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Layers size={18} className="text-blue-600" />
                  <h2 className="text-base font-bold text-slate-900">Akses Cepat Pembelajaran</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('penugasan')}
                    className="w-full p-3.5 rounded-xl bg-blue-50/70 hover:bg-blue-50 border border-blue-200 text-left transition flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">Kelola Penugasan Siswa</p>
                      <p className="text-xs text-slate-500">Buat tugas dari MASTER_SILABUS & periksa nilai</p>
                    </div>
                    <ArrowRight size={16} className="text-blue-600 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSubTab('bank-soal')}
                    className="w-full p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-left transition flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">Bank Soal Pembelajaran</p>
                      <p className="text-xs text-slate-500">Lihat, duplikasi versi, dan kelola paket soal</p>
                    </div>
                    <ArrowRight size={16} className="text-slate-600 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSubTab('kuis-interaktif')}
                    className="w-full p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-left transition flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900">Kuis Interaktif Kelas</p>
                      <p className="text-xs text-slate-500">Latihan soal cepat berbasis data Spreadsheet</p>
                    </div>
                    <ArrowRight size={16} className="text-slate-600 shrink-0" />
                  </button>
                </div>
              </div>

              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Clock size={16} className="text-blue-600" />
                    <span>Penugasan Terbaru</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('penugasan')}
                    className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
                  >
                    Buka Modul
                  </button>
                </div>
                {dashboardStats.recentTugas.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center">Belum ada penugasan aktif.</p>
                ) : (
                  <div className="space-y-2">
                    {dashboardStats.recentTugas.map((t: any, idx: number) => (
                      <div key={t.id || idx} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{t.judul || t.Judul || 'Tugas KBM'}</p>
                          <p className="text-[11px] text-slate-500">{t.mapel || t.Mapel || '-'} &bull; Kelas {t.kelas || '-'}</p>
                        </div>
                        <span className="text-[11px] font-semibold text-slate-600 shrink-0 tabular-nums">
                          {t.tenggat || '-'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'bank-soal' && <BankSoalTab />}

      {activeSubTab === 'kuis-interaktif' && (
        <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Arena Kuis Interaktif</h2>
              <p className="text-xs text-slate-500">Butir pertanyaan dimuat langsung dari Sheet SOAL di Google Spreadsheet.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-bold flex items-center gap-1.5 tabular-nums">
                <Award size={14} />
                <span>Skor: {quizScore}</span>
              </span>
              <button
                onClick={() => {
                  setQuizIndex(0);
                  setQuizScore(0);
                  setSelectedAnswer(null);
                  setQuizFinished(false);
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Ulangi</span>
              </button>
            </div>
          </div>

          {liveQuestions.length === 0 ? (
            <div className="p-10 text-center bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
              <HelpCircle size={36} className="mx-auto text-slate-300" />
              <h3 className="text-sm font-bold text-slate-800">Belum Ada Soal di Sheet SOAL</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Tambahkan butir soal melalui tab Bank Soal atau sinkronkan sheet BANK_SOAL & SOAL dari Google Spreadsheet untuk memulai kuis interaktif.
              </p>
              <button
                onClick={() => setActiveSubTab('bank-soal')}
                className="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                Kelola Bank Soal &rarr;
              </button>
            </div>
          ) : quizFinished ? (
            <div className="p-8 text-center bg-emerald-50 border border-emerald-200 rounded-2xl space-y-3">
              <CheckCircle2 size={42} className="mx-auto text-emerald-600" />
              <h3 className="text-xl font-bold text-emerald-950">Kuis Selesai!</h3>
              <p className="text-sm font-semibold text-emerald-700 tabular-nums">
                Total Skor Anda: {quizScore} Poin dari {liveQuestions.length} Soal
              </p>
            </div>
          ) : (
            <div className="space-y-4 max-w-3xl mx-auto">
              <div className="flex justify-between text-xs font-semibold text-slate-500 tabular-nums">
                <span>Soal {quizIndex + 1} dari {liveQuestions.length}</span>
                <span className="px-2.5 py-0.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
                  {liveQuestions[quizIndex].mapel}
                </span>
              </div>
              <div className="p-5 bg-slate-50 text-slate-900 border border-slate-200 rounded-2xl font-semibold text-base sm:text-lg leading-relaxed">
                {liveQuestions[quizIndex].pertanyaan}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {liveQuestions[quizIndex].options.map((opt) => {
                  const isChosen = selectedAnswer === opt.key;
                  const isCorrect = opt.key === liveQuestions[quizIndex].kunci;
                  let cls = 'bg-white hover:bg-blue-50 border-slate-200 text-slate-800';
                  if (selectedAnswer) {
                    if (isCorrect) cls = 'bg-emerald-50 border-emerald-500 text-emerald-900';
                    else if (isChosen) cls = 'bg-rose-50 border-rose-500 text-rose-900';
                  }
                  return (
                    <button
                      key={opt.key}
                      onClick={() => handleAnswerQuiz(opt.key)}
                      disabled={!!selectedAnswer}
                      className={`p-4 rounded-xl border-2 text-left text-sm font-semibold transition flex items-start gap-2.5 cursor-pointer ${cls}`}
                    >
                      <span className="w-7 h-7 rounded-lg bg-slate-100 border border-slate-300 flex items-center justify-center shrink-0 font-bold text-xs">
                        {opt.key}
                      </span>
                      <span className="pt-0.5">{opt.text}</span>
                    </button>
                  );
                })}
              </div>
              {selectedAnswer && (
                <div className="flex justify-end">
                  <button
                    onClick={handleNextQuiz}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    {quizIndex + 1 < liveQuestions.length ? 'Soal Berikutnya →' : 'Lihat Hasil Akhir'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'ice-breaking' && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Users size={18} className="text-blue-600" />
                <span>Pengacak Pemimpin Ice Breaking (Dari Data Siswa Aktif)</span>
              </h2>
              <p className="text-xs text-slate-500">Pilih siswa secara acak untuk memimpin pemanasan atau menjawab tantangan kelas.</p>
              {pickedStudent && (
                <div className="mt-2 px-4 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-900 inline-block">
                  Terpilih: {pickedStudent}
                </div>
              )}
            </div>
            <button
              onClick={handlePickRandomStudent}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition cursor-pointer shrink-0"
            >
              Acak Nama Siswa
            </button>
          </div>

          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Panduan Aktivitas Ice Breaking</h3>
              <div className="flex gap-1.5">
                {(['semua', 'fokus', 'gerak', 'literasi'] as const).map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setIceCategory(cat)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold uppercase cursor-pointer ${
                      iceCategory === cat ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {iceActivities
                .filter((a) => iceCategory === 'semua' || a.category === iceCategory)
                .map((act, idx) => (
                  <div key={idx} className="p-4 rounded-xl bg-blue-50/50 border border-blue-200/80 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-sm text-slate-900">{act.title}</h4>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-blue-100 text-blue-800">{act.category}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{act.guide}</p>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      <React.Suspense fallback={<div className="p-8 text-center text-xs font-semibold text-slate-400">Memuat modul...</div>}>
        {activeSubTab === 'penugasan' && <PenugasanPage />}
        {activeSubTab === 'materi-silabus' && <SilabusMateriPage />}
      </React.Suspense>
    </div>
  );
}
