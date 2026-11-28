import React, { useState, useRef, useEffect, useMemo } from 'react';
import { 
  Wrench, 
  RotateCw, 
  Play, 
  Pause, 
  RotateCcw,
  Trash2,
  Calculator,
  ArrowLeftRight,
  Clock,
  BarChart2,
  GitBranch,
  MapPin,
  Box
} from 'lucide-react';
import confetti from 'canvas-confetti';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { isDummyQuestion } from '../../data/soalGenerator';

const TOOLS_LIST = [
  { id: 'pomodoro', nama: 'Pomodoro Timer', deskripsi: 'Pengatur waktu fokus 25 menit belajar dan 5 menit istirahat dengan alarm.' },
  { id: 'alat-3d', nama: 'Alat Peraga 3D', deskripsi: 'Visualisasi interaktif bangun ruang geometri 3D (Kubus, Balok, Bola, Piramida).' },
  { id: 'kalkulator', nama: 'Kalkulator', deskripsi: 'Kalkulator ilmiah dan aritmetika cepat untuk kelas.' },
  { id: 'konversi', nama: 'Konversi', deskripsi: 'Konversi satuan panjang, massa, suhu, waktu, dan luas.' },
  { id: 'papan-tulis', nama: 'Papan Tulis', deskripsi: 'Kanvas interaktif untuk menggambar diagram, rumus, dan catatan KBM.' },
  { id: 'timer-stopwatch', nama: 'Timer & Stopwatch', deskripsi: 'Stopwatch presisi milidetik dengan pencatat waktu putaran (lap).' },
  { id: 'polling', nama: 'Polling System', deskripsi: 'Voting cepat di kelas untuk diskusi dan kesepakatan kelompok.' },
  { id: 'mind-mapping', nama: 'Mind Mapping', deskripsi: 'Pembuat peta konsep topik pelajaran secara hierarkis.' },
  { id: 'peta-interaktif', nama: 'Peta Interaktif', deskripsi: 'Eksplorasi wilayah provinsi Indonesia & zona waktu pembelajaran IPS.' },
  { id: 'spin-wheel', nama: 'Spin Wheel (Roda Putar)', deskripsi: 'Putar roda keberuntungan untuk memilih nama siswa secara acak dan adil.' },
  { id: 'duck-race', nama: 'Duck Race (Balapan Bebek)', deskripsi: 'Balapan bebek seru untuk menentukan kelompok atau pemenang tugas.' },
  { id: 'flashcard', nama: 'Flashcard Pintar', deskripsi: 'Kartu memori bolak-balik untuk menghafal definisi rumus dan istilah.' }
];

const normalizeToolId = (sub?: string): string => {
  const clean = String(sub || '').toLowerCase().trim();
  if (clean === 'whiteboard' || clean === 'papan-tulis') return 'papan-tulis';
  if (TOOLS_LIST.some(t => t.id === clean)) return clean;
  return 'pomodoro';
};

interface AlatPembelajaranModuleProps {
  initialSubTab?: string;
}

export default function AlatPembelajaranModule({ initialSubTab }: AlatPembelajaranModuleProps = {}) {
  const { students } = useStore();
  const [activeTool, setActiveTool] = useState<string>(() => normalizeToolId(initialSubTab));

  useEffect(() => {
    if (initialSubTab) {
      setActiveTool(normalizeToolId(initialSubTab));
    }
  }, [initialSubTab]);

  // Spin Wheel State loaded from live students
  const [studentNames, setStudentNames] = useState<string>('');
  useEffect(() => {
    const names = students.map(s => s.name || s.nama).filter(Boolean).slice(0, 30).join('\n');
    if (names && !studentNames) {
      setStudentNames(names);
    }
  }, [students]);

  const [selectedStudent, setSelectedStudent] = useState<string | null>(null);
  const [isSpinning, setIsSpinning] = useState(false);
  const [wheelRotation, setWheelRotation] = useState(0);

  // Pomodoro State
  const [pomodoroSeconds, setPomodoroSeconds] = useState(25 * 60);
  const [isPomoRunning, setIsPomoRunning] = useState(false);
  const [pomoMode, setPomoMode] = useState<'work' | 'break'>('work');

  // Whiteboard Canvas State
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawColor, setDrawColor] = useState('#2563eb');
  const [lineWidth, setLineWidth] = useState(3);

  // Flashcard State (sourced from live Bank Soal)
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [flashcardIdx, setFlashcardIdx] = useState(0);
  const liveFlashcards = useMemo(() => {
    const bankPackages = [
      ...((db.get('bank_soal') as any[]) || []),
      ...((db.get('BANK_SOAL') as any[]) || [])
    ];
    const fromPackages = bankPackages.flatMap((pkg: any) =>
      Array.isArray(pkg?.soalList) ? pkg.soalList : []
    );
    const standalone = [
      ...((db.get('cbt_exam_questions') as any[]) || []),
      ...((db.get('soal') as any[]) || []),
      ...((db.get('SOAL') as any[]) || [])
    ];

    const cards = [...standalone, ...fromPackages]
      .filter(q => q && !isDummyQuestion(q))
      .map(q => {
        const front = String(q.pertanyaan || q.Pertanyaan || q.PERTANYAAN || q.soal || q.q || '').trim();
        let opts: string[] = [];
        if (Array.isArray(q.Options)) opts = q.Options.map((o: any) => String(o || '').trim()).filter(Boolean);
        else if (Array.isArray(q.options)) opts = q.options.map((o: any) => String(o || '').trim()).filter(Boolean);
        else if (q.opsi && typeof q.opsi === 'object') {
          opts = [q.opsi.a, q.opsi.b, q.opsi.c, q.opsi.d, q.opsi.e]
            .map((o: any) => String(o || '').trim())
            .filter(Boolean);
        }
        const rawKey = String(q.kunci || q.CorrectAnswer || q.correctAnswer || '').trim();
        const letterIdx = ['A', 'B', 'C', 'D', 'E'].indexOf(rawKey.toUpperCase());
        const resolvedKey = letterIdx >= 0 && opts[letterIdx] ? opts[letterIdx] : rawKey;
        const back = [resolvedKey, String(q.pembahasan || '').trim()].filter(Boolean).join(' — ');
        return { front, back };
      })
      .filter(c => c.front && c.back);

    return Array.from(new Map(cards.map(c => [c.front, c])).values());
  }, []);

  // Calculator State
  const [calcExpr, setCalcExpr] = useState('');
  const [calcResult, setCalcResult] = useState('0');

  // Unit Converter State
  const [convCategory, setConvCategory] = useState<'panjang' | 'suhu' | 'massa'>('panjang');
  const [convVal, setConvVal] = useState<number>(1);

  // Stopwatch State
  const [swMs, setSwMs] = useState(0);
  const [swRunning, setSwRunning] = useState(false);
  const [swLaps, setSwLaps] = useState<string[]>([]);

  // 3D Viewer State
  const [shape3d, setShape3d] = useState<'kubus' | 'balok' | 'bola' | 'piramida'>('kubus');
  const [rot3d, setRot3d] = useState({ x: 20, y: 35 });

  // Polling System State
  const [pollQuestion, setPollQuestion] = useState('Pilih metode belajar hari ini:');
  const [pollOptions, setPollOptions] = useState([
    { label: 'Diskusi Kelompok', votes: 0 },
    { label: 'Praktik Langsung', votes: 0 },
    { label: 'Kuis Interaktif', votes: 0 },
  ]);

  // Mind Mapping State
  const [mindTopic, setMindTopic] = useState('Topik Utama Pembelajaran');
  const [mindBranches, setMindBranches] = useState<string[]>([]);
  const [newBranch, setNewBranch] = useState('');

  // Duck Race State
  const [duckProgress, setDuckProgress] = useState<number[]>([0, 0, 0, 0]);
  const [isRacing, setIsRacing] = useState(false);
  const raceTimerRef = useRef<any>(null);

  useEffect(() => {
    return () => {
      if (raceTimerRef.current) clearInterval(raceTimerRef.current);
    };
  }, []);

  const handleStartDuckRace = () => {
    if (isRacing) return;
    if (raceTimerRef.current) clearInterval(raceTimerRef.current);
    setDuckProgress([0, 0, 0, 0]);
    setIsRacing(true);

    const teamNames = ['Kelompok 1 (Kuning)', 'Kelompok 2 (Biru)', 'Kelompok 3 (Hijau)', 'Kelompok 4 (Merah)'];
    let current = [0, 0, 0, 0];

    raceTimerRef.current = setInterval(() => {
      current = current.map(p => Math.min(100, p + Math.floor(Math.random() * 14) + 3));
      setDuckProgress([...current]);
      const winnerIdx = current.findIndex(p => p >= 100);
      if (winnerIdx !== -1) {
        clearInterval(raceTimerRef.current);
        raceTimerRef.current = null;
        setIsRacing(false);
        confetti({ particleCount: 50 });
        Swal.fire({
          title: 'Balapan Selesai!',
          text: `${teamNames[winnerIdx]} mencapai garis finis terlebih dahulu.`,
          icon: 'success'
        });
      }
    }, 220);
  };

  // Peta Interaktif State
  const [selectedRegion, setSelectedRegion] = useState('DKI Jakarta (WIB)');

  // Pomodoro timer effect
  useEffect(() => {
    let interval: any = null;
    if (isPomoRunning && pomodoroSeconds > 0) {
      interval = setInterval(() => {
        setPomodoroSeconds(prev => prev - 1);
      }, 1000);
    } else if (pomodoroSeconds === 0 && isPomoRunning) {
      confetti();
      setIsPomoRunning(false);
    }
    return () => clearInterval(interval);
  }, [isPomoRunning, pomodoroSeconds]);

  // Stopwatch effect
  useEffect(() => {
    let timer: any = null;
    if (swRunning) {
      timer = setInterval(() => setSwMs(prev => prev + 100), 100);
    }
    return () => clearInterval(timer);
  }, [swRunning]);

  // Spin Wheel Action
  const handleSpinWheel = () => {
    const list = studentNames.split('\n').map(s => s.trim()).filter(Boolean);
    if (list.length === 0) {
      Swal.fire('Data Kosong', 'Masukkan daftar nama atau sinkronkan data siswa dari Spreadsheet terlebih dahulu.', 'info');
      return;
    }
    setIsSpinning(true);
    setSelectedStudent(null);

    const randomDeg = Math.floor(Math.random() * 360) + 1440;
    setWheelRotation(prev => prev + randomDeg);

    setTimeout(() => {
      const chosen = list[Math.floor(Math.random() * list.length)];
      setSelectedStudent(chosen);
      setIsSpinning(false);
      confetti({ particleCount: 70, spread: 80, origin: { y: 0.6 } });
    }, 3000);
  };

  // Canvas Drawing
  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
    setIsDrawing(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const stopDrawing = () => setIsDrawing(false);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const formatPomoTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const formatStopwatch = (ms: number) => {
    const mins = Math.floor(ms / 60000);
    const secs = Math.floor((ms % 60000) / 1000);
    const tenths = Math.floor((ms % 1000) / 100);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  };

  const handleEvalCalc = () => {
    try {
      const sanitized = calcExpr.replace(/[^0-9+\-*/(). ]/g, '');
      if (!sanitized) return;
      const val = Function(`"use strict"; return (${sanitized})`)();
      setCalcResult(String(val));
    } catch {
      setCalcResult('Error');
    }
  };

  return (
    <div className="space-y-6 w-full animate-in fade-in pb-12">
      {/* Header */}
      <div className="flex flex-col gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shadow-2xs shrink-0">
            <Wrench size={24} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">25. Alat Pembelajaran & Mini Tools KBM</h1>
            <p className="text-xs text-slate-500 font-medium">
              Pomodoro, Alat Peraga 3D, Kalkulator, Konversi, Papan Tulis, Stopwatch, Polling, Mind Mapping, & Peta Interaktif.
            </p>
          </div>
        </div>

        {/* Tool selector pills */}
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl">
          {TOOLS_LIST.map(tool => (
            <button
              key={tool.id}
              onClick={() => setActiveTool(tool.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeTool === tool.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tool.nama.split('(')[0].trim()}
            </button>
          ))}
        </div>
      </div>

      {/* POMODORO TIMER */}
      {activeTool === 'pomodoro' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs max-w-lg mx-auto text-center space-y-6">
          <div>
            <h2 className="text-xl font-black text-slate-900">Pomodoro Timer KBM</h2>
            <p className="text-xs text-slate-500">Membantu siswa tetap fokus selama proses pembelajaran.</p>
          </div>
          <div className="flex justify-center gap-2">
            <button onClick={() => { setIsPomoRunning(false); setPomoMode('work'); setPomodoroSeconds(25 * 60); }} className={`px-3 py-1 rounded-xl text-xs font-bold cursor-pointer ${pomoMode === 'work' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600'}`}>Fokus 25m</button>
            <button onClick={() => { setIsPomoRunning(false); setPomoMode('break'); setPomodoroSeconds(5 * 60); }} className={`px-3 py-1 rounded-xl text-xs font-bold cursor-pointer ${pomoMode === 'break' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}>Istirahat 5m</button>
          </div>
          <div className="p-8 bg-slate-900 text-white rounded-3xl shadow-xl space-y-3">
            <span className="text-[10px] uppercase font-black tracking-widest text-rose-400">
              {pomoMode === 'work' ? 'SESI BELAJAR FOKUS (25 MENIT)' : 'WAKTU ISTIRAHAT (5 MENIT)'}
            </span>
            <div className="text-6xl sm:text-7xl font-black font-mono tracking-tight text-white drop-shadow">
              {formatPomoTime(pomodoroSeconds)}
            </div>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button onClick={() => setIsPomoRunning(!isPomoRunning)} className="px-6 py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer">
              {isPomoRunning ? <Pause size={15} /> : <Play size={15} className="fill-white" />}
              <span>{isPomoRunning ? 'Jeda Timer' : 'Mulai Timer'}</span>
            </button>
            <button onClick={() => { setIsPomoRunning(false); setPomodoroSeconds(pomoMode === 'work' ? 25 * 60 : 5 * 60); }} className="px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer">
              <RotateCcw size={14} />
              <span>Reset</span>
            </button>
          </div>
        </div>
      )}

      {/* ALAT PERAGA 3D */}
      {activeTool === 'alat-3d' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <div>
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2"><Box size={18} className="text-indigo-600" /> Alat Peraga Geometri 3D Interaktif</h2>
              <p className="text-xs text-slate-500">Pilih bangun ruang dan atur sudut rotasi 3D untuk menjelaskan sifat ruang ke siswa.</p>
            </div>
            <div className="flex gap-1.5">
              {(['kubus', 'balok', 'bola', 'piramida'] as const).map(sh => (
                <button key={sh} onClick={() => setShape3d(sh)} className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase cursor-pointer ${shape3d === sh ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}>{sh}</button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <div className="h-64 bg-slate-900 rounded-3xl flex items-center justify-center overflow-hidden perspective-distant">
              <div
                style={{ transform: `rotateX(${rot3d.x}deg) rotateY(${rot3d.y}deg)` }}
                className={`transition-transform duration-300 border-2 border-indigo-400 bg-indigo-500/30 flex items-center justify-center text-white font-black text-xs uppercase shadow-2xl ${
                  shape3d === 'bola' ? 'w-36 h-36 rounded-full' : shape3d === 'balok' ? 'w-48 h-28 rounded-xl' : shape3d === 'piramida' ? 'w-36 h-36 rotate-45 rounded-md' : 'w-36 h-36 rounded-xl'
                }`}
              >
                {shape3d}
              </div>
            </div>
            <div className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Rotasi Sumbu X ({rot3d.x}°)</label>
                <input type="range" min="-180" max="180" value={rot3d.x} onChange={e => setRot3d({ ...rot3d, x: Number(e.target.value) })} className="w-full" />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Rotasi Sumbu Y ({rot3d.y}°)</label>
                <input type="range" min="-180" max="180" value={rot3d.y} onChange={e => setRot3d({ ...rot3d, y: Number(e.target.value) })} className="w-full" />
              </div>
              <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-100 space-y-1">
                <p className="font-black text-indigo-950 uppercase">{shape3d}</p>
                <p className="text-indigo-800">
                  {shape3d === 'kubus' && 'Volume = s³ • Luas Permukaan = 6 × s² • 6 Sisi, 12 Rusuk, 8 Titik Sudut'}
                  {shape3d === 'balok' && 'Volume = p × l × t • Luas Permukaan = 2(pl + pt + lt) • 6 Sisi, 12 Rusuk'}
                  {shape3d === 'bola' && 'Volume = 4/3 × π × r³ • Luas Permukaan = 4 × π × r² • 1 Sisi Lengkung'}
                  {shape3d === 'piramida' && 'Volume = 1/3 × Luas Alas × t • 5 Sisi, 8 Rusuk, 5 Titik Sudut'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KALKULATOR */}
      {activeTool === 'kalkulator' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs max-w-sm mx-auto space-y-4">
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2"><Calculator size={18} className="text-blue-600" /> Kalkulator Kelas</h2>
          <div className="p-4 bg-slate-900 text-white rounded-2xl text-right space-y-1">
            <input
              type="text"
              value={calcExpr}
              onChange={(e) => setCalcExpr(e.target.value)}
              placeholder="0"
              className="w-full bg-transparent text-right text-sm font-mono text-slate-400 outline-none"
            />
            <div className="text-3xl font-black font-mono truncate">{calcResult}</div>
          </div>
          <div className="grid grid-cols-4 gap-2 text-sm font-black">
            {['7','8','9','/','4','5','6','*','1','2','3','-','0','.','=','+'].map(k => (
              <button
                key={k}
                onClick={() => k === '=' ? handleEvalCalc() : setCalcExpr(prev => prev + k)}
                className={`py-3 rounded-xl cursor-pointer transition ${k === '=' ? 'bg-blue-600 text-white' : ['+','-','*','/'].includes(k) ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'}`}
              >
                {k}
              </button>
            ))}
          </div>
          <button onClick={() => { setCalcExpr(''); setCalcResult('0'); }} className="w-full py-2 bg-rose-50 text-rose-700 font-bold text-xs rounded-xl cursor-pointer">Bersihkan (C)</button>
        </div>
      )}

      {/* KONVERSI SATUAN */}
      {activeTool === 'konversi' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs max-w-xl mx-auto space-y-5">
          <div className="flex justify-between items-center">
            <h2 className="text-base font-black text-slate-900 flex items-center gap-2"><ArrowLeftRight size={18} className="text-emerald-600" /> Konversi Satuan IPA & Matematika</h2>
            <div className="flex gap-1">
              {(['panjang', 'suhu', 'massa'] as const).map(c => (
                <button key={c} onClick={() => setConvCategory(c)} className={`px-3 py-1 rounded-xl text-xs font-bold capitalize cursor-pointer ${convCategory === c ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'}`}>{c}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">Masukkan Nilai ({convCategory === 'panjang' ? 'Meter' : convCategory === 'suhu' ? 'Celsius (°C)' : 'Kilogram'})</label>
            <input type="number" value={convVal} onChange={e => setConvVal(Number(e.target.value))} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-black text-sm" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            {convCategory === 'panjang' && (
              <>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Kilometer (km)</p><p className="font-mono font-black text-base">{(convVal / 1000).toFixed(4)}</p></div>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Sentimeter (cm)</p><p className="font-mono font-black text-base">{(convVal * 100).toLocaleString()}</p></div>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Milimeter (mm)</p><p className="font-mono font-black text-base">{(convVal * 1000).toLocaleString()}</p></div>
              </>
            )}
            {convCategory === 'suhu' && (
              <>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Fahrenheit (°F)</p><p className="font-mono font-black text-base">{((convVal * 9) / 5 + 32).toFixed(2)}</p></div>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Kelvin (K)</p><p className="font-mono font-black text-base">{(convVal + 273.15).toFixed(2)}</p></div>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Reamur (°R)</p><p className="font-mono font-black text-base">{((convVal * 4) / 5).toFixed(2)}</p></div>
              </>
            )}
            {convCategory === 'massa' && (
              <>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Gram (g)</p><p className="font-mono font-black text-base">{(convVal * 1000).toLocaleString()}</p></div>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Ons (hg)</p><p className="font-mono font-black text-base">{(convVal * 10).toLocaleString()}</p></div>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200"><p className="text-slate-500">Ton</p><p className="font-mono font-black text-base">{(convVal / 1000).toFixed(4)}</p></div>
              </>
            )}
          </div>
        </div>
      )}

      {/* PAPAN TULIS DIGITAL */}
      {activeTool === 'papan-tulis' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-black text-slate-900">Papan Tulis Digital (Whiteboard)</h2>
              <p className="text-xs text-slate-500">Tulis rumus atau sketsa langsung menggunakan mouse atau layar sentuh.</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                {['#2563eb', '#dc2626', '#16a34a', '#d97706', '#0f172a'].map(color => (
                  <button
                    key={color}
                    onClick={() => setDrawColor(color)}
                    style={{ backgroundColor: color }}
                    className={`w-6 h-6 rounded-lg transition-transform ${drawColor === color ? 'scale-125 ring-2 ring-slate-400' : ''}`}
                  />
                ))}
              </div>
              <button type="button" onClick={clearCanvas} className="px-3 py-1.5 bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer">
                <Trash2 size={13} />
                <span>Bersihkan</span>
              </button>
            </div>
          </div>
          <div className="border-2 border-dashed border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
            <canvas
              ref={canvasRef}
              width={800}
              height={400}
              onMouseDown={startDrawing}
              onMouseMove={draw}
              onMouseUp={stopDrawing}
              onMouseLeave={stopDrawing}
              className="w-full h-80 bg-white cursor-crosshair touch-none"
            />
          </div>
        </div>
      )}

      {/* TIMER & STOPWATCH */}
      {activeTool === 'timer-stopwatch' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs max-w-lg mx-auto text-center space-y-6">
          <h2 className="text-xl font-black text-slate-900 flex items-center justify-center gap-2"><Clock size={20} className="text-amber-600" /> Stopwatch Praktikum & Olahraga</h2>
          <div className="p-8 bg-slate-900 text-white rounded-3xl text-5xl font-black font-mono">{formatStopwatch(swMs)}</div>
          <div className="flex justify-center gap-2.5">
            <button onClick={() => setSwRunning(!swRunning)} className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-bold cursor-pointer">{swRunning ? 'Berhenti' : 'Mulai'}</button>
            <button onClick={() => setSwLaps([formatStopwatch(swMs), ...swLaps])} disabled={!swRunning} className="px-4 py-2.5 bg-indigo-600 disabled:opacity-40 text-white rounded-xl text-xs font-bold cursor-pointer">Catat Lap</button>
            <button onClick={() => { setSwRunning(false); setSwMs(0); setSwLaps([]); }} className="px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold cursor-pointer">Reset</button>
          </div>
          {swLaps.length > 0 && (
            <div className="text-left bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-1 text-xs font-mono max-h-40 overflow-y-auto">
              {swLaps.map((l, i) => <div key={i}>Lap #{swLaps.length - i}: <strong>{l}</strong></div>)}
            </div>
          )}
        </div>
      )}

      {/* POLLING SYSTEM */}
      {activeTool === 'polling' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs max-w-2xl mx-auto space-y-5">
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2"><BarChart2 size={18} className="text-purple-600" /> Polling Cepat Kelas</h2>
          <input type="text" value={pollQuestion} onChange={e => setPollQuestion(e.target.value)} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold" />
          <div className="space-y-3">
            {pollOptions.map((opt, i) => {
              const total = pollOptions.reduce((a, b) => a + b.votes, 0);
              const pct = total > 0 ? Math.round((opt.votes / total) * 100) : 0;
              return (
                <div key={i} className="p-3.5 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex justify-between items-center text-xs font-bold">
                    <span>{opt.label}</span>
                    <button onClick={() => setPollOptions(pollOptions.map((o, idx) => idx === i ? { ...o, votes: o.votes + 1 } : o))} className="px-3 py-1 bg-purple-600 text-white rounded-lg cursor-pointer">+1 Suara ({opt.votes})</button>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div style={{ width: `${pct}%` }} className="h-full bg-purple-600 transition-all" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MIND MAPPING */}
      {activeTool === 'mind-mapping' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <h2 className="text-lg font-black text-slate-900 flex items-center gap-2"><GitBranch size={18} className="text-teal-600" /> Peta Konsep (Mind Mapping)</h2>
            <div className="flex gap-2 w-full sm:w-auto">
              <input type="text" value={newBranch} onChange={e => setNewBranch(e.target.value)} placeholder="Tambah cabang materi..." className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs flex-1" />
              <button onClick={() => { if (newBranch.trim()) { setMindBranches([...mindBranches, newBranch.trim()]); setNewBranch(''); } }} className="px-4 py-2 bg-teal-600 text-white rounded-xl text-xs font-bold cursor-pointer">Tambah</button>
            </div>
          </div>
          <div className="p-6 bg-slate-50 rounded-3xl border border-slate-200 flex flex-col items-center gap-6">
            <input value={mindTopic} onChange={e => setMindTopic(e.target.value)} className="px-6 py-3 bg-slate-900 text-white font-black text-sm rounded-2xl text-center shadow-lg" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full">
              {mindBranches.map((b, i) => (
                <div key={i} className="p-4 bg-white rounded-2xl border-2 border-teal-200 flex justify-between items-center text-xs font-bold text-slate-800 shadow-2xs">
                  <span>{b}</span>
                  <button onClick={() => setMindBranches(mindBranches.filter((_, idx) => idx !== i))} className="text-rose-500 hover:text-rose-700 cursor-pointer"><Trash2 size={13} /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* PETA INTERAKTIF */}
      {activeTool === 'peta-interaktif' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-5">
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2"><MapPin size={18} className="text-rose-600" /> Peta Interaktif Wilayah Nusantara</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {[
              { name: 'DKI Jakarta (WIB)', info: 'Pusat Pemerintahan • Zona Waktu UTC+7' },
              { name: 'Jawa Barat & Banten (WIB)', info: 'Wilayah Priangan • Zona Waktu UTC+7' },
              { name: 'Bali & Nusa Tenggara (WITA)', info: 'Kepulauan Sunda Kecil • Zona Waktu UTC+8' },
              { name: 'Maluku & Papua (WIT)', info: 'Kawasan Timur Indonesia • Zona Waktu UTC+9' },
            ].map(r => (
              <button
                key={r.name}
                onClick={() => setSelectedRegion(r.name)}
                className={`p-4 rounded-2xl border text-left transition cursor-pointer ${selectedRegion === r.name ? 'bg-rose-50 border-rose-500 text-rose-950' : 'bg-slate-50 border-slate-200 text-slate-700'}`}
              >
                <p className="font-black">{r.name}</p>
                <p className="text-[11px] opacity-80 mt-1">{r.info}</p>
              </button>
            ))}
          </div>
          <div className="p-5 bg-slate-900 text-white rounded-2xl text-xs">
            <p className="font-black text-amber-300">Wilayah Aktif: {selectedRegion}</p>
            <p className="text-slate-300 mt-1">Gunakan peta zona wilayah ini untuk pembelajaran Geografi, IPS, dan pembagian waktu nasional.</p>
          </div>
        </div>
      )}

      {/* SPIN WHEEL */}
      {activeTool === 'spin-wheel' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
            <div className="space-y-3">
              <label className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                Daftar Nama Siswa (1 per baris):
              </label>
              <textarea
                rows={8}
                value={studentNames}
                onChange={(e) => setStudentNames(e.target.value)}
                placeholder="Ketik daftar nama atau muat dari Data Siswa..."
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium text-slate-800"
              />
              <p className="text-[11px] text-slate-400">
                Total: <strong>{studentNames.split('\n').filter(Boolean).length} siswa</strong> terdaftar.
              </p>
            </div>
            <div className="md:col-span-2 flex flex-col items-center justify-center text-center space-y-5">
              <div className="relative w-64 h-64 sm:w-72 sm:h-72">
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 z-20 text-rose-600 font-black text-3xl">▼</div>
                <div
                  style={{
                    transform: `rotate(${wheelRotation}deg)`,
                    transition: isSpinning ? 'transform 3s cubic-bezier(0.15, 0.9, 0.2, 1)' : 'none'
                  }}
                  className="w-full h-full rounded-full border-8 border-slate-900 bg-gradient-to-tr from-amber-400 via-rose-500 to-indigo-600 shadow-2xl flex items-center justify-center relative overflow-hidden"
                >
                  <div className="w-20 h-20 rounded-full bg-slate-900 text-white font-black text-xs flex items-center justify-center shadow-md z-10 border-4 border-white">
                    {isSpinning ? 'MEMUTAR...' : 'PUTAR'}
                  </div>
                </div>
              </div>
              {selectedStudent && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-1 animate-in zoom-in-95">
                  <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider">Siswa Terpilih:</span>
                  <div className="text-2xl font-black text-emerald-950">{selectedStudent}</div>
                </div>
              )}
              <button
                type="button"
                disabled={isSpinning}
                onClick={handleSpinWheel}
                className="px-8 py-3.5 bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-600 hover:to-rose-700 text-white rounded-2xl font-black text-sm shadow-lg shadow-rose-200 transition active:scale-95 cursor-pointer disabled:opacity-50 flex items-center gap-2"
              >
                <RotateCw size={16} className={isSpinning ? 'animate-spin' : ''} />
                <span>{isSpinning ? 'Sedang Memutar Roda...' : 'Putar Roda Sekarang!'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DUCK RACE */}
      {activeTool === 'duck-race' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-black text-slate-900">Balapan Bebek Ceria (Duck Race)</h2>
              <p className="text-xs text-slate-500">Bebek dengan kecepatan acak berlari menuju garis finis.</p>
            </div>
            <button
              onClick={handleStartDuckRace}
              disabled={isRacing}
              className="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-slate-950 font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
            >
              {isRacing ? 'Balapan Berlangsung...' : 'Mulai Balapan Bebek 🏁'}
            </button>
          </div>
          <div className="space-y-4 p-5 bg-sky-50/80 rounded-3xl border border-sky-200">
            {[
              { nama: 'Kelompok 1 (Kuning)', icon: '🦆', color: 'bg-amber-400', progress: `${duckProgress[0]}%` },
              { nama: 'Kelompok 2 (Biru)', icon: '🦆', color: 'bg-blue-400', progress: `${duckProgress[1]}%` },
              { nama: 'Kelompok 3 (Hijau)', icon: '🦆', color: 'bg-emerald-400', progress: `${duckProgress[2]}%` },
              { nama: 'Kelompok 4 (Merah)', icon: '🦆', color: 'bg-rose-400', progress: `${duckProgress[3]}%` }
            ].map((duck, idx) => (
              <div key={idx} className="space-y-1">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span>{duck.nama}</span>
                  <span className="font-mono text-[11px]">{duck.progress}</span>
                </div>
                <div className="w-full h-8 bg-sky-200/80 rounded-2xl p-1 relative overflow-hidden flex items-center">
                  <div style={{ width: duck.progress }} className={`h-full ${duck.color} rounded-xl transition-all duration-200 flex items-center justify-end pr-2 text-sm shadow-xs`}>
                    <span>{duck.icon}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* FLASHCARD */}
      {activeTool === 'flashcard' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs max-w-lg mx-auto text-center space-y-6">
          <div>
            <h2 className="text-xl font-black text-slate-900">Flashcard Pintar Interaktif</h2>
            <p className="text-xs text-slate-500">Klik pada kartu untuk membalik dan melihat jawaban.</p>
          </div>
          {liveFlashcards.length === 0 ? (
            <div className="p-8 rounded-3xl border border-dashed border-slate-300 bg-slate-50 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700">Belum Ada Kartu Flashcard Tersedia</p>
              <p className="text-xs text-slate-500">
                Tambahkan butir soal pada menu Bank Soal CBT atau sinkronkan Google Spreadsheet agar kartu flashcard terisi otomatis dari materi resmi sekolah.
              </p>
            </div>
          ) : (
            <>
              <div
                onClick={() => setFlashcardFlipped(!flashcardFlipped)}
                className="h-56 p-6 rounded-3xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50 to-purple-50 flex flex-col items-center justify-center cursor-pointer shadow-md transition-all active:scale-95 select-none"
              >
                <span className="text-[10px] font-black uppercase tracking-wider text-indigo-500 mb-2">
                  {flashcardFlipped ? 'JAWABAN / PENJELASAN' : 'PERTANYAAN # ' + ((flashcardIdx % liveFlashcards.length) + 1)}
                </span>
                <p className="text-base sm:text-lg font-black text-slate-900 px-4 line-clamp-4">
                  {flashcardFlipped
                    ? liveFlashcards[flashcardIdx % liveFlashcards.length].back
                    : liveFlashcards[flashcardIdx % liveFlashcards.length].front}
                </p>
                <span className="text-[11px] text-slate-400 mt-4">(Sentuh kartu untuk membalik)</span>
              </div>
              <div className="flex items-center justify-between pt-2">
                <button onClick={() => { setFlashcardFlipped(false); setFlashcardIdx(prev => (prev - 1 + liveFlashcards.length) % liveFlashcards.length); }} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer">&larr; Sebelumnya</button>
                <span className="text-xs font-bold text-slate-500">{(flashcardIdx % liveFlashcards.length) + 1} / {liveFlashcards.length}</span>
                <button onClick={() => { setFlashcardFlipped(false); setFlashcardIdx(prev => (prev + 1) % liveFlashcards.length); }} className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer">Berikutnya &rarr;</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
