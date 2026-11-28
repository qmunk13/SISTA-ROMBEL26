import React, { useState, useEffect, useMemo } from 'react';
import { 
  Gamepad2, 
  Trophy, 
  Sparkles, 
  Play, 
  RotateCcw, 
  Award, 
  CheckCircle2, 
  XCircle,
  HelpCircle,
  Clock,
  Star
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { db } from '../../data/db';
import { isDummyQuestion } from '../../data/soalGenerator';

const ALL_20_GAMES = [
  { id: 'math-speed', nama: '1. Matematika Cepat (Speed Math)', mapel: 'Matematika', level: 'Mudah - Mahir', deskripsi: 'Uji kecepatan berhitung tambah, kurang, kali, dan bagi dalam 30 detik.' },
  { id: 'science-puzzle', nama: '2. Teka-teki Sains & Alam', mapel: 'IPA / Sains', level: 'Menengah', deskripsi: 'Tebak fenomena alam, organ tubuh, fotosintesis, dan unsur tata surya.' },
  { id: 'history-quiz', nama: '3. Kuis Sejarah & Pahlawan', mapel: 'IPS / Sejarah', level: 'Menengah', deskripsi: 'Mengenal pahlawan kemerdekaan, peristiwa bersejarah, dan peninggalan kerajaan.' },
  { id: 'english-spelling', nama: '4. Spelling Inggris (Vocabulary)', mapel: 'Bahasa Inggris', level: 'Dasar', deskripsi: 'Susun huruf acak menjadi kosa kata bahasa Inggris yang benar.' },
  { id: 'grammar-master', nama: '5. Grammar Master', mapel: 'Bahasa Inggris', level: 'Menengah', deskripsi: 'Tentukan tenses dan struktur kata bahasa Inggris yang tepat.' },
  { id: 'geography-flags', nama: '6. Geografi & Bendera Dunia', mapel: 'Geografi', level: 'Menengah', deskripsi: 'Tebak ibu kota provinsi Indonesia dan negara-negara di dunia.' },
  { id: 'word-chain', nama: '7. Rantai Kata KBBI', mapel: 'Bahasa Indonesia', level: 'Semua Umur', deskripsi: 'Lanjutkan kata terakhir dengan huruf penutup kata sebelumnya.' },
  { id: 'tebak-kata', nama: '8. Tebak Kata & Antonim/Sinonim', mapel: 'Bahasa Indonesia', level: 'Dasar', deskripsi: 'Tebak sinonim dan antonim kata bahasa Indonesia baku.' },
  { id: 'kuis-umum', nama: '9. Kuis Cerdas Cermat Umum', mapel: 'Pengetahuan Umum', level: 'Semua Umur', deskripsi: 'Pertanyaan acak seputar wawasan nasional dan internasional.' },
  { id: 'millionaire', nama: '10. Kuis Siapa Berani Juara', mapel: 'Campuran', level: 'Bertingkat', deskripsi: 'Piramida pertanyaan 10 tingkat untuk meraih gelar Juara Kelas.' },
  { id: 'ular-tangga', nama: '11. Ular Tangga Edukatif', mapel: 'Kuis Interaktif', level: 'Ceria', deskripsi: 'Lempar dadu digital, jawab soal kurikulum untuk naik tangga.' },
  { id: 'adventure-quest', nama: '12. Petualangan Pengetahuan', mapel: 'Multi-Mapel', level: 'Misi', deskripsi: 'Selesaikan 5 pos tantangan lintas mata pelajaran sekolah.' },
  { id: 'memory-park', nama: '13. Taman Memori Edukasi', mapel: 'Konsentrasi', level: 'Asah Otak', deskripsi: 'Mencocokkan kartu bergambar istilah dan definisi yang sama.' },
  { id: 'block-puzzle', nama: '14. Susun Balok Pintar (Tangram)', mapel: 'Geometri', level: 'Spasial', deskripsi: 'Menata bangun datar untuk membentuk siluet objek utuh.' },
  { id: 'matching-pairs', nama: '15. Permainan Mencocokkan', mapel: 'Sains & Sosial', level: 'Dasar', deskripsi: 'Hubungkan gambar pahlawan, hewan, atau rumus ke pasangannya.' },
  { id: 'word-search', nama: '16. Teka-Teki Cari Kata (Wordsearch)', mapel: 'Literasi', level: 'Menyenangkan', deskripsi: 'Temukan 8 kata kunci pembelajaran dalam kisi-kisi huruf acak.' },
  { id: 'true-false', nama: '17. Kuis Cepat Benar / Salah', mapel: 'Logika', level: 'Cepat', deskripsi: 'Tentukan kebenaran pernyataan ilmu pengetahuan dalam 5 detik.' },
  { id: 'sentence-builder', nama: '18. Menyusun Kalimat Efektif', mapel: 'Bahasa Indonesia', level: 'Menengah', deskripsi: 'Tata urutan SPOK kata-kata acak menjadi kalimat efektif sempurna.' },
  { id: 'agama-quiz', nama: '19. Kuis Pendidikan Agama & Moral', mapel: 'PAI & Budi Pekerti', level: 'Semua Jenjang', deskripsi: 'Kisah nabi, rukun iman, nilai toleransi, dan akhlak terpuji.' },
  { id: 'quran-quiz', nama: '20. Kuis Al-Qur\'an & Tajwid', mapel: 'Agama Islam', level: 'Tahfidz & Tajwid', deskripsi: 'Tebak hukum nun sukun, nama surat, dan arti ayat pilihan.' },
  { id: 'simulasi-gerhana', nama: 'Simulasi Gerhana Matahari & Bulan', mapel: 'IPA / Astronomi', level: 'Eksperimen', deskripsi: 'Pelajari posisi Matahari, Bumi, dan Bulan saat gerhana total & sebagian.' },
  { id: 'petualangan-sejarah', nama: 'Petualangan Sejarah Nusantara', mapel: 'Sejarah', level: 'Misi', deskripsi: 'Jejak kerajaan nusantara hingga proklamasi kemerdekaan RI.' },
  { id: 'flashcard', nama: 'Flashcard Interaktif Multi-Mapel', mapel: 'Memori Aktif', level: 'Semua Jenjang', deskripsi: 'Kartu hafalan cepat rumus, definisi, dan kosakata penting.' }
];

const GAME_ID_ALIAS: Record<string, string> = {
  'kuis-sejarah': 'history-quiz',
  'spelling-inggris': 'english-spelling',
  'grammar-master': 'grammar-master',
  'geografi-bendera': 'geography-flags',
  'rantai-kata': 'word-chain',
  'tebak-kata': 'tebak-kata',
  'kuis-umum': 'kuis-umum',
  'kuis-millionaire': 'millionaire',
  'ular-tangga': 'ular-tangga',
  'petualangan-pengetahuan': 'adventure-quest',
  'taman-memori': 'memory-park',
  'susun-balok': 'block-puzzle',
  'simulasi-gerhana': 'simulasi-gerhana',
  'petualangan-sejarah': 'petualangan-sejarah',
  'pilih-pasangan': 'matching-pairs',
  'flashcard': 'flashcard',
  'teka-teki': 'word-search',
};

interface GameEdukatifModuleProps {
  initialSubTab?: string;
}

export default function GameEdukatifModule({ initialSubTab }: GameEdukatifModuleProps = {}) {
  const [selectedGameId, setSelectedGameId] = useState<string>(() => {
    const clean = String(initialSubTab || '').toLowerCase().trim();
    return GAME_ID_ALIAS[clean] || (ALL_20_GAMES.some(g => g.id === clean) ? clean : 'math-speed');
  });

  useEffect(() => {
    if (initialSubTab) {
      const clean = String(initialSubTab).toLowerCase().trim();
      const mapped = GAME_ID_ALIAS[clean] || clean;
      if (ALL_20_GAMES.some(g => g.id === mapped)) {
        setSelectedGameId(mapped);
        setQuizIdx(0);
      }
    }
  }, [initialSubTab]);
  
  // Math speed game state
  const [mathNum1, setMathNum1] = useState(12);
  const [mathNum2, setMathNum2] = useState(8);
  const [mathOp, setMathOp] = useState<'+' | '-' | 'x'>('+');
  const [mathOptions, setMathOptions] = useState<number[]>([20, 18, 22, 19]);
  const [mathScore, setMathScore] = useState(0);
  const [mathStreak, setMathStreak] = useState(0);

  // General quiz state for other games
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizScore, setQuizScore] = useState(0);

  const currentQuestions = useMemo(() => {
    const selectedGame = ALL_20_GAMES.find(g => g.id === selectedGameId);
    const targetMapel = String(selectedGame?.mapel || '').toLowerCase();

    const bankPackages = [
      ...((db.get('bank_soal') as any[]) || []),
      ...((db.get('BANK_SOAL') as any[]) || [])
    ];
    const fromPackages = bankPackages.flatMap((pkg: any) =>
      (Array.isArray(pkg?.soalList) ? pkg.soalList : []).map((q: any) => ({
        ...q,
        __pkgMapel: pkg?.mapel || pkg?.Mapel || ''
      }))
    );

    const standalone = [
      ...((db.get('cbt_exam_questions') as any[]) || []),
      ...((db.get('soal') as any[]) || []),
      ...((db.get('SOAL') as any[]) || [])
    ];

    const normalized = [...standalone, ...fromPackages]
      .filter(q => q && !isDummyQuestion(q))
      .map(q => {
        const qText = String(q.pertanyaan || q.Pertanyaan || q.PERTANYAAN || q.soal || q.q || '').trim();
        let opts: string[] = [];
        if (Array.isArray(q.Options)) opts = q.Options.map((o: any) => String(o || '').trim()).filter(Boolean);
        else if (Array.isArray(q.options)) opts = q.options.map((o: any) => String(o || '').trim()).filter(Boolean);
        else if (q.opsi && typeof q.opsi === 'object') {
          opts = [q.opsi.a, q.opsi.b, q.opsi.c, q.opsi.d, q.opsi.e]
            .map((o: any) => String(o || '').trim())
            .filter(Boolean);
        }

        const rawKey = String(q.kunci || q.CorrectAnswer || q.correctAnswer || '').trim();
        let resolvedKey = rawKey;
        const letterIdx = ['A', 'B', 'C', 'D', 'E'].indexOf(rawKey.toUpperCase());
        if (letterIdx >= 0 && opts[letterIdx]) {
          resolvedKey = opts[letterIdx];
        }

        const qMapel = String(q.mapel || q.Mapel || q.MAPEL || q.mataPelajaran || q.__pkgMapel || '').toLowerCase();
        return {
          q: qText,
          opts,
          key: resolvedKey,
          exp: String(q.pembahasan || '').trim(),
          mapel: qMapel
        };
      })
      .filter(item => item.q && item.opts.length >= 2 && item.key);

    const uniqueByText = Array.from(new Map(normalized.map(item => [item.q, item])).values());
    const generalCategories = ['pengetahuan umum', 'campuran', 'kuis interaktif', 'multi-mapel', 'konsentrasi', 'literasi', 'logika', 'memori aktif'];
    const isGeneral = generalCategories.some(cat => targetMapel.includes(cat));

    if (isGeneral) {
      return uniqueByText;
    }

    const keywords = targetMapel.split(/[/,&\s]+/).map(k => k.trim()).filter(k => k.length >= 3);
    const subjectFiltered = uniqueByText.filter(item =>
      keywords.some(kw => item.mapel.includes(kw))
    );

    return subjectFiltered.length > 0 ? subjectFiltered : uniqueByText;
  }, [selectedGameId]);

  const generateNewMath = () => {
    const n1 = Math.floor(Math.random() * 20) + 5;
    const n2 = Math.floor(Math.random() * 15) + 3;
    const ops: ('+' | '-' | 'x')[] = ['+', '-', 'x'];
    const op = ops[Math.floor(Math.random() * ops.length)];
    
    const correct = op === '+' ? n1 + n2 : op === '-' ? n1 - n2 : n1 * (n2 % 6 + 2);
    const n2Resolved = op === 'x' ? (n2 % 6 + 2) : n2;

    const opt1 = correct + (Math.random() > 0.5 ? 2 : -2);
    const opt2 = correct + (Math.random() > 0.5 ? 5 : -3);
    const opt3 = correct + (Math.random() > 0.5 ? 10 : -5);
    const shuffled = [correct, opt1, opt2, opt3].sort(() => Math.random() - 0.5);

    setMathNum1(n1);
    setMathNum2(n2Resolved);
    setMathOp(op);
    setMathOptions(shuffled);
  };

  const handleMathAnswer = (val: number) => {
    const correct = mathOp === '+' ? mathNum1 + mathNum2 : mathOp === '-' ? mathNum1 - mathNum2 : mathNum1 * mathNum2;
    if (val === correct) {
      setMathScore(prev => prev + 10);
      setMathStreak(prev => prev + 1);
      confetti({ particleCount: 30, spread: 60, origin: { y: 0.7 } });
      generateNewMath();
    } else {
      setMathStreak(0);
      generateNewMath();
    }
  };

  const handleQuizAnswer = (selectedOpt: string) => {
    const curQ = currentQuestions[quizIdx % currentQuestions.length];
    if (selectedOpt === curQ.key) {
      setQuizScore(prev => prev + 10);
      confetti({ particleCount: 40, spread: 70, origin: { y: 0.7 } });
    }
    setQuizIdx(prev => (prev + 1) % currentQuestions.length);
  };

  return (
    <div className="space-y-6 w-full animate-in fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-fuchsia-50 text-fuchsia-600 flex items-center justify-center border border-fuchsia-100 shadow-2xs">
            <Gamepad2 size={24} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">Pusat 20 Game Edukatif Sekolah</h1>
            <p className="text-xs text-slate-500 font-medium">
              Permainan edukasi asah otak, matematika cepat, sains, spelling, dan kuis cerdas cermat interaktif.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 text-amber-900 border border-amber-200 rounded-xl text-xs font-bold">
            <Trophy size={14} className="text-amber-600" />
            <span>Skor: {selectedGameId === 'math-speed' ? mathScore : quizScore} Poin</span>
          </div>
        </div>
      </div>

      {/* Main Game Arena */}
      <div className="bg-slate-900 text-white p-6 sm:p-8 rounded-3xl border border-slate-800 shadow-xl space-y-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <span className="text-[10px] font-black uppercase tracking-widest text-fuchsia-400">
              ARENA GAME AKTIF
            </span>
            <h2 className="text-lg font-black text-white mt-0.5">
              {ALL_20_GAMES.find(g => g.id === selectedGameId)?.nama}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setMathScore(0);
                setMathStreak(0);
                setQuizScore(0);
                setQuizIdx(0);
                generateNewMath();
              }}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs transition flex items-center gap-1"
              title="Reset Permainan"
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </div>

        {/* MATH SPEED GAME VIEW */}
        {selectedGameId === 'math-speed' ? (
          <div className="max-w-md mx-auto text-center space-y-6 py-4">
            <div className="text-xs text-slate-400">
              Pilih hasil perhitungan yang benar secepat mungkin:
            </div>

            <div className="p-6 bg-slate-800/80 rounded-3xl border border-slate-700 text-5xl font-black font-mono tracking-tight text-amber-300 shadow-inner">
              {mathNum1} {mathOp} {mathNum2} = ?
            </div>

            <div className="grid grid-cols-2 gap-3">
              {mathOptions.map((opt, i) => (
                <button
                  key={i}
                  onClick={() => handleMathAnswer(opt)}
                  className="py-4 px-6 bg-gradient-to-r from-fuchsia-600 to-indigo-600 hover:from-fuchsia-500 hover:to-indigo-500 text-white font-mono text-2xl font-black rounded-2xl shadow-lg transition active:scale-95 cursor-pointer"
                >
                  {opt}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-center gap-4 text-xs font-bold text-slate-400">
              <span>🔥 Streak: <strong className="text-amber-400">{mathStreak}</strong> Berturut-turut</span>
              <span>⭐ Total Skor: <strong className="text-emerald-400">{mathScore}</strong></span>
            </div>
          </div>
        ) : (
          /* GENERAL QUIZ ARENA VIEW */
          <div className="max-w-xl mx-auto space-y-6 py-4">
            {currentQuestions.length === 0 ? (
              <div className="p-8 bg-slate-800/80 rounded-2xl border border-slate-700 text-center space-y-2">
                <HelpCircle size={28} className="mx-auto text-slate-400" />
                <h3 className="text-sm font-black text-white">Belum Ada Soal Kuis di Bank Soal</h3>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Tambahkan butir soal terlebih dahulu pada menu Bank Soal CBT atau sinkronkan data Google Spreadsheet agar kuis interaktif ini menampilkan pertanyaan riil.
                </p>
              </div>
            ) : (() => {
              const q = currentQuestions[quizIdx % currentQuestions.length];
              return (
                <div className="space-y-5">
                  <div className="p-5 bg-slate-800/90 rounded-2xl border border-slate-700 text-sm font-bold text-slate-100 leading-relaxed text-center">
                    {q.q}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {q.opts.map((opt, idx) => (
                      <button
                        key={idx}
                        onClick={() => handleQuizAnswer(opt)}
                        className="p-4 bg-slate-800 hover:bg-fuchsia-600 border border-slate-700 hover:border-fuchsia-500 text-left font-bold text-xs rounded-2xl transition active:scale-95 cursor-pointer flex items-center justify-between group"
                      >
                        <span>{opt}</span>
                        <ChevronRightIcon className="text-slate-500 group-hover:text-white" />
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-slate-800">
                    <span>Soal #{(quizIdx % currentQuestions.length) + 1} dari {currentQuestions.length}</span>
                    <span>Skor: <strong className="text-amber-400">{quizScore}</strong> Poin</span>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* 20 Games Grid Catalog */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
        <h2 className="text-base font-black text-slate-900">Katalog Lengkap 20 Game Edukatif</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {ALL_20_GAMES.map(game => (
            <button
              key={game.id}
              onClick={() => {
                setSelectedGameId(game.id);
                setQuizIdx(0);
                if (game.id === 'math-speed') generateNewMath();
              }}
              className={`p-4 rounded-2xl border-2 text-left transition-all active:scale-95 cursor-pointer flex flex-col justify-between h-36 ${
                selectedGameId === game.id
                  ? 'border-fuchsia-600 bg-fuchsia-50/50 shadow-sm'
                  : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50'
              }`}
            >
              <div>
                <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600 inline-block mb-1">
                  {game.mapel}
                </span>
                <h3 className="font-extrabold text-xs text-slate-900 line-clamp-1">{game.nama}</h3>
                <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">{game.deskripsi}</p>
              </div>
              <span className="text-[10px] font-bold text-fuchsia-600 mt-2 flex items-center gap-1">
                <Play size={10} className="fill-fuchsia-600" />
                <span>{selectedGameId === game.id ? 'Sedang Dimainkan' : 'Mainkan Game'}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function ChevronRightIcon(props: any) {
  return (
    <svg {...props} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6"/>
    </svg>
  );
}
