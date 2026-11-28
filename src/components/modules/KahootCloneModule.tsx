import React, { useState, useEffect, useMemo } from 'react';
import { 
  Flame, 
  Trophy, 
  Play, 
  CheckCircle2,
  Users,
  FileQuestion
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useStore } from '../../store';
import { db } from '../../data/db';
import BankSoalTab from '../cbt/BankSoalTab';

interface KahootQuestion {
  id: string | number;
  question: string;
  options: {
    color: 'red' | 'blue' | 'yellow' | 'green';
    text: string;
    isCorrect: boolean;
  }[];
  timeLimit: number;
}

interface KahootCloneModuleProps {
  initialSubTab?: string;
}

export default function KahootCloneModule({ initialSubTab }: KahootCloneModuleProps = {}) {
  const { students } = useStore();
  const [activeTab, setActiveTab] = useState<'arena' | 'room' | 'bank-pertanyaan'>(() => {
    const clean = String(initialSubTab || '').toLowerCase().trim();
    if (clean === 'room' || clean === 'bank-pertanyaan') return clean;
    return 'arena';
  });

  useEffect(() => {
    if (initialSubTab) {
      const clean = String(initialSubTab).toLowerCase().trim();
      if (clean === 'room' || clean === 'bank-pertanyaan' || clean === 'arena') {
        setActiveTab(clean as any);
      }
    }
  }, [initialSubTab]);

  const [gameState, setGameState] = useState<'lobby' | 'playing' | 'revealed' | 'finished'>('lobby');
  const [gamePin] = useState('782-901');
  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(15);
  const [selectedAnswerColor, setSelectedAnswerColor] = useState<string | null>(null);
  const [userScore, setUserScore] = useState(0);

  const players = useMemo(() => {
    return students.map(s => s.name || s.nama).filter(Boolean).slice(0, 24);
  }, [students]);

  const liveQuestions: KahootQuestion[] = useMemo(() => {
    const raw = (db.get('cbt_soal') || db.get('SOAL') || []) as any[];
    if (!Array.isArray(raw)) return [];
    const colors: Array<'red' | 'blue' | 'yellow' | 'green'> = ['red', 'blue', 'yellow', 'green'];
    return raw
      .filter(q => (q.soal || q.Pertanyaan) && (q.a || q.PilihanA))
      .slice(0, 15)
      .map((q, idx) => {
        const key = String(q.kunci || q.kunciJawaban || q.KunciJawaban || 'A').trim().toUpperCase();
        const opts = [
          { key: 'A', text: q.a || q.PilihanA || '' },
          { key: 'B', text: q.b || q.PilihanB || '' },
          { key: 'C', text: q.c || q.PilihanC || '' },
          { key: 'D', text: q.d || q.PilihanD || '' },
        ].filter(o => o.text);
        return {
          id: q.idSoal || q.id || idx + 1,
          question: q.soal || q.Pertanyaan,
          timeLimit: 15,
          options: opts.map((o, i) => ({
            color: colors[i % 4],
            text: o.text,
            isCorrect: o.key === key || o.text.toUpperCase() === key
          }))
        };
      });
  }, [activeTab]);

  const currentQ = liveQuestions[currentQIndex];

  useEffect(() => {
    let timer: any = null;
    if (gameState === 'playing' && timeLeft > 0) {
      timer = setInterval(() => {
        setTimeLeft(prev => prev - 1);
      }, 1000);
    } else if (gameState === 'playing' && timeLeft === 0) {
      setGameState('revealed');
    }
    return () => clearInterval(timer);
  }, [gameState, timeLeft]);

  const handleStartGame = () => {
    if (liveQuestions.length === 0) {
      setActiveTab('bank-pertanyaan');
      return;
    }
    setCurrentQIndex(0);
    setUserScore(0);
    setTimeLeft(liveQuestions[0].timeLimit);
    setSelectedAnswerColor(null);
    setGameState('playing');
  };

  const handlePickAnswer = (color: string, isCorrect: boolean) => {
    if (gameState !== 'playing' || selectedAnswerColor) return;
    setSelectedAnswerColor(color);
    if (isCorrect) {
      const addedPoints = Math.round(500 + timeLeft * 30);
      setUserScore(prev => prev + addedPoints);
      confetti({ particleCount: 35, spread: 60, origin: { y: 0.7 } });
    }
    setGameState('revealed');
  };

  const handleNextQuestion = () => {
    if (currentQIndex + 1 < liveQuestions.length) {
      const nextIdx = currentQIndex + 1;
      setCurrentQIndex(nextIdx);
      setTimeLeft(liveQuestions[nextIdx].timeLimit);
      setSelectedAnswerColor(null);
      setGameState('playing');
    } else {
      setGameState('finished');
      confetti({ particleCount: 100, spread: 90, origin: { y: 0.5 } });
    }
  };

  return (
    <div className="space-y-6 w-full animate-in fade-in pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100 shadow-2xs shrink-0">
            <Flame size={24} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">29. Kahoot! Live</h1>
            <p className="text-xs text-slate-500 font-medium">
              Arena Kuis Live, Daftar Room, dan Bank Pertanyaan tersambung ke Sheet SOAL Google Spreadsheet.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
          {[
            { id: 'arena', label: 'Arena Kuis Live', icon: Flame },
            { id: 'room', label: 'Daftar Room', icon: Users },
            { id: 'bank-pertanyaan', label: `Bank Pertanyaan (${liveQuestions.length})`, icon: FileQuestion },
          ].map(t => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === t.id ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon size={13} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'bank-pertanyaan' && <BankSoalTab />}

      {activeTab === 'room' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <h2 className="text-base font-black text-slate-900">Daftar Room Kuis Live Aktif</h2>
          <div className="p-5 rounded-2xl bg-slate-900 text-white flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <span className="text-[10px] font-black uppercase text-purple-300">ROOM UTAMA</span>
              <p className="text-lg font-black font-mono">PIN: {gamePin}</p>
              <p className="text-xs text-slate-400">{liveQuestions.length} butir pertanyaan dari Sheet SOAL • {players.length} peserta terdata</p>
            </div>
            <button onClick={() => setActiveTab('arena')} className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold cursor-pointer">
              Masuk ke Arena &rarr;
            </button>
          </div>
        </div>
      )}

      {activeTab === 'arena' && (
        <>
          {gameState === 'lobby' && (
            <div className="bg-slate-900 text-white p-8 sm:p-12 rounded-3xl border border-slate-800 shadow-2xl text-center space-y-8 relative overflow-hidden">
              <div className="max-w-md mx-auto space-y-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-purple-400 bg-purple-900/60 px-4 py-1.5 rounded-full border border-purple-700">
                  PIN ROOM KUIS LIVE
                </span>
                <div className="text-5xl sm:text-7xl font-black font-mono tracking-tight text-amber-400 drop-shadow">
                  {gamePin}
                </div>
                <p className="text-xs text-slate-300">
                  Pertanyaan dimuat otomatis dari Sheet SOAL ({liveQuestions.length} butir tersedia).
                </p>
              </div>

              <div className="space-y-3 max-w-lg mx-auto">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Daftar Peserta dari Master Siswa ({players.length}):
                </h3>
                {players.length === 0 ? (
                  <p className="text-xs text-slate-400">Belum ada data siswa tersinkronisasi dari Google Spreadsheet.</p>
                ) : (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {players.map((p, i) => (
                      <span key={i} className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-xl text-xs font-bold text-slate-200 shadow-xs">
                        {p}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-4">
                <button
                  onClick={handleStartGame}
                  className="px-8 py-3.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-slate-950 font-black text-sm rounded-2xl shadow-xl transition active:scale-95 cursor-pointer flex items-center gap-2 mx-auto"
                >
                  <Play size={18} className="fill-slate-950" />
                  <span>{liveQuestions.length > 0 ? 'Mulai Kuis Kahoot Sekarang!' : 'Isi Bank Pertanyaan Terlebih Dahulu'}</span>
                </button>
              </div>
            </div>
          )}

          {(gameState === 'playing' || gameState === 'revealed') && currentQ && (
            <div className="bg-slate-950 text-white p-6 sm:p-10 rounded-3xl border border-slate-800 shadow-2xl space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <span className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-700 flex items-center justify-center text-xl font-mono font-black text-amber-400">
                    {timeLeft}
                  </span>
                  <div>
                    <p className="text-[10px] text-slate-400 uppercase font-black">Pertanyaan #{currentQIndex + 1} dari {liveQuestions.length}</p>
                    <p className="text-xs font-bold text-slate-200">Skor Anda: {userScore} Poin</p>
                  </div>
                </div>

                {gameState === 'revealed' && (
                  <button
                    onClick={handleNextQuestion}
                    className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer"
                  >
                    {currentQIndex + 1 < liveQuestions.length ? 'Pertanyaan Berikutnya →' : 'Lihat Hasil Akhir'}
                  </button>
                )}
              </div>

              <div className="p-8 bg-slate-900/90 rounded-3xl border border-slate-700/80 text-center shadow-inner">
                <h2 className="text-xl sm:text-2xl font-black text-white leading-relaxed">
                  {currentQ.question}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {currentQ.options.map((opt, idx) => {
                  const bgColors: Record<string, string> = {
                    red: 'bg-rose-600 hover:bg-rose-500',
                    blue: 'bg-blue-600 hover:bg-blue-500',
                    yellow: 'bg-amber-500 hover:bg-amber-400',
                    green: 'bg-emerald-600 hover:bg-emerald-500'
                  };
                  const symbols: Record<string, string> = { red: '▲', blue: '◆', yellow: '●', green: '■' };
                  const isRevealed = gameState === 'revealed';

                  return (
                    <button
                      key={idx}
                      disabled={gameState === 'revealed'}
                      onClick={() => handlePickAnswer(opt.color, opt.isCorrect)}
                      className={`p-6 rounded-3xl text-left transition-all active:scale-95 cursor-pointer shadow-lg flex items-center justify-between text-white font-black text-base sm:text-lg ${bgColors[opt.color]} ${
                        isRevealed && !opt.isCorrect ? 'opacity-30' : ''
                      } ${isRevealed && opt.isCorrect ? 'ring-4 ring-white animate-pulse' : ''}`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="text-2xl font-mono opacity-80">{symbols[opt.color]}</span>
                        <span>{opt.text}</span>
                      </div>
                      {isRevealed && opt.isCorrect && <CheckCircle2 size={24} className="text-white" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {gameState === 'finished' && (
            <div className="bg-slate-900 text-white p-8 sm:p-12 rounded-3xl border border-slate-800 shadow-2xl text-center space-y-6">
              <div className="w-16 h-16 rounded-3xl bg-amber-500 text-slate-950 flex items-center justify-center mx-auto shadow-lg">
                <Trophy size={32} />
              </div>
              <div className="space-y-1">
                <h2 className="text-2xl sm:text-3xl font-black text-white">Kuis Selesai!</h2>
                <p className="text-xs text-slate-400">Total Skor Akhir Anda: <strong className="text-amber-400 font-mono text-base">{userScore} Poin</strong></p>
              </div>
              <div className="pt-4">
                <button
                  onClick={() => setGameState('lobby')}
                  className="px-6 py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Mainkan Lagi / Kembali ke Lobby
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
