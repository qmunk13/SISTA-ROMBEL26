import React, { useState, useEffect, useRef } from 'react';
import { 
  Bell, 
  Volume2, 
  Users, 
  Clock, 
  CheckCircle2, 
  Printer, 
  ChevronRight, 
  RotateCcw, 
  ArrowRight,
  Monitor,
  Settings,
  Sparkles,
  Play
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';

interface AntrianItem {
  id: string;
  nomor: string;
  layanan: string;
  kodeLayanan: string;
  loket?: number;
  waktuAmbil: string;
  waktuPanggil?: string;
  status: 'Menunggu' | 'Dipanggil' | 'Dilayani' | 'Selesai';
}

const LAYANAN_LIST = [
  { kode: 'A', nama: 'Customer Service & Informasi', deskripsi: 'Konsultasi PPDB, tamu umum, dan informasi sekolah', loket: [1, 2] },
  { kode: 'B', nama: 'Tata Usaha & Ijazah', deskripsi: 'Legalisir, surat keterangan, mutasi, dan dokumen siswa', loket: [2, 3] },
  { kode: 'C', nama: 'Keuangan & SPP', deskripsi: 'Pembayaran SPPku, tabungan siswa, dan kwitansi', loket: [3, 4] },
  { kode: 'D', nama: 'Bimbingan Konseling & Pengaduan', deskripsi: 'Konsultasi wali murid, konseling siswa, dan pengaduan', loket: [4] }
];

type AntrianTab = 'display' | 'ambil' | 'petugas' | 'pengaturan' | 'jenis-layanan' | 'manajemen-loket';

const normalizeAntrianTab = (sub?: string): AntrianTab => {
  const clean = String(sub || '').toLowerCase().trim();
  if (clean === 'ambil-nomor' || clean === 'ambil') return 'ambil';
  if (clean === 'panel-petugas' || clean === 'petugas') return 'petugas';
  if (clean === 'pengaturan-suara' || clean === 'pengaturan') return 'pengaturan';
  if (clean === 'jenis-layanan') return 'jenis-layanan';
  if (clean === 'manajemen-loket') return 'manajemen-loket';
  return 'display';
};

interface AntrianLoketModuleProps {
  initialSubTab?: string;
}

export default function AntrianLoketModule({ initialSubTab }: AntrianLoketModuleProps = {}) {
  const [activeTab, setActiveTab] = useState<AntrianTab>(() => normalizeAntrianTab(initialSubTab));

  useEffect(() => {
    if (initialSubTab) {
      setActiveTab(normalizeAntrianTab(initialSubTab));
    }
  }, [initialSubTab]);
  
  // Antrian state with db & local storage persistence (starts clean without dummy items)
  const [antrianList, setAntrianList] = useState<AntrianItem[]>(() => {
    try {
      const fromDb = db.get<AntrianItem>('antrian') || db.get<AntrianItem>('ANTRIAN');
      if (Array.isArray(fromDb) && fromDb.length > 0) return fromDb;
      const saved = localStorage.getItem('erp_antrian_data');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [nomorSedangDipanggil, setNomorSedangDipanggil] = useState<AntrianItem | null>(() => {
    return antrianList.find(a => a.status === 'Dilayani' || a.status === 'Dipanggil') || null;
  });

  const [petugasLoket, setPetugasLoket] = useState<number>(1);
  const [runningText, setRunningText] = useState('Selamat Datang di Pelayanan Terpadu Satu Pintu (PTSP) Rombel KTCT Tambora • Buka Setiap Hari Kerja Pukul 08:00 - 15:00 WIB • Budayakan Tertib Mengantre');
  const [suaraSpeed, setSuaraSpeed] = useState<number>(0.9);

  useEffect(() => {
    try {
      localStorage.setItem('erp_antrian_data', JSON.stringify(antrianList));
      db.set('antrian', antrianList);
      db.set('ANTRIAN', antrianList, { skipPush: true });
    } catch {}
  }, [antrianList]);

  useEffect(() => {
    const loketRows = LAYANAN_LIST.map((l, idx) => ({
      LoketID: `LKT-${l.kode}`,
      KodeLayanan: l.kode,
      NamaLayanan: l.nama,
      NomorLoket: `Loket ${l.loket.join(', ')}`,
      NamaPetugas: `Petugas Loket ${idx + 1}`,
      Deskripsi: l.deskripsi,
      StatusLoket: 'Aktif',
      PengaturanSuaraTTS: `Kecepatan ${suaraSpeed}x | ${runningText.slice(0, 40)}`,
      UpdatedAt: new Date().toISOString()
    }));
    db.set('antrian_loket', loketRows, { skipPush: true });
  }, [suaraSpeed, runningText]);

  // Audio synthesis chime and Text-To-Speech for calling number
  const panggilNomorSuara = (item: AntrianItem, targetLoket: number) => {
    try {
      // 1. Play Ding-dong chime using Web Audio API
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        
        // Note 1 (E5)
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.frequency.setValueAtTime(659.25, now);
        gain1.gain.setValueAtTime(0.25, now);
        gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.start(now);
        osc1.stop(now + 0.5);

        // Note 2 (C5)
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.frequency.setValueAtTime(523.25, now + 0.3);
        gain2.gain.setValueAtTime(0.25, now + 0.3);
        gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(now + 0.3);
        osc2.stop(now + 0.9);
      }
    } catch (e) {
      console.warn('Audio chime warning:', e);
    }

    // 2. Play Web Speech Synthesis TTS
    if ('speechSynthesis' in window) {
      setTimeout(() => {
        const text = `Nomor antrian... ${item.nomor.split('-').join(' ')}, silakan menuju ke loket... ${targetLoket}`;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'id-ID';
        utterance.rate = suaraSpeed;
        utterance.pitch = 1.0;
        window.speechSynthesis.speak(utterance);
      }, 700);
    }
  };

  const handlePanggilBerikutnya = (loketNum: number) => {
    const nextItem = antrianList.find(a => a.status === 'Menunggu');
    if (!nextItem) {
      Swal.fire({
        title: 'Tidak Ada Antrian',
        text: 'Saat ini tidak ada nomor antrian yang sedang menunggu.',
        icon: 'info',
        confirmButtonColor: '#3b82f6'
      });
      return;
    }

    const updated = antrianList.map(item => {
      if (item.id === nextItem.id) {
        return {
          ...item,
          loket: loketNum,
          status: 'Dilayani' as const,
          waktuPanggil: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
        };
      }
      return item;
    });

    setAntrianList(updated);
    const resolvedItem = { ...nextItem, loket: loketNum, status: 'Dilayani' as const };
    setNomorSedangDipanggil(resolvedItem);
    panggilNomorSuara(resolvedItem, loketNum);
  };

  const handlePanggilUlang = () => {
    if (!nomorSedangDipanggil) return;
    panggilNomorSuara(nomorSedangDipanggil, nomorSedangDipanggil.loket || petugasLoket);
  };

  const handleSelesaikanAntrian = () => {
    if (!nomorSedangDipanggil) return;
    const updated = antrianList.map(item => {
      if (item.id === nomorSedangDipanggil.id) {
        return { ...item, status: 'Selesai' as const };
      }
      return item;
    });
    setAntrianList(updated);
    setNomorSedangDipanggil(null);
    Swal.fire({
      toast: true,
      position: 'top-end',
      icon: 'success',
      title: `Antrian ${nomorSedangDipanggil.nomor} selesai`,
      showConfirmButton: false,
      timer: 2000
    });
  };

  const handleAmbilNomor = (layanan: typeof LAYANAN_LIST[0]) => {
    const countLayanan = antrianList.filter(a => a.kodeLayanan === layanan.kode).length + 1;
    const nomorStr = `${layanan.kode}-${String(countLayanan).padStart(3, '0')}`;
    const newItem: AntrianItem = {
      id: Date.now().toString(),
      nomor: nomorStr,
      layanan: layanan.nama,
      kodeLayanan: layanan.kode,
      waktuAmbil: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      status: 'Menunggu'
    };

    setAntrianList([...antrianList, newItem]);

    Swal.fire({
      title: 'Tiket Antrian Dicetak',
      html: `
        <div class="p-4 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-2">
          <p class="text-xs text-slate-500 font-bold uppercase tracking-wider">PTSP Rombel KTCT</p>
          <div class="text-3xl font-black text-blue-600 font-mono tracking-tight">${nomorStr}</div>
          <p class="text-xs font-bold text-slate-800">${layanan.nama}</p>
          <p class="text-[10px] text-slate-400">Waktu: ${newItem.waktuAmbil} WIB</p>
          <p class="text-[11px] text-slate-600 pt-1">Silakan tunggu panggilan pada display layar.</p>
        </div>
      `,
      icon: 'success',
      confirmButtonText: 'Cetak / Selesai',
      confirmButtonColor: '#2563eb'
    });
  };

  const totalHariIni = antrianList.length;
  const totalMenunggu = antrianList.filter(a => a.status === 'Menunggu').length;
  const totalSelesai = antrianList.filter(a => a.status === 'Selesai').length;

  return (
    <div className="space-y-6 w-full animate-in fade-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shadow-2xs">
            <Bell size={24} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">Sistem Antrian Loket & PTSP</h1>
            <p className="text-xs text-slate-500 font-medium">
              Display antrian bersuara otomatis, panel panggilan loket petugas, dan pencetakan tiket mandiri.
            </p>
          </div>
        </div>

        {/* Sub-tab Navigation */}
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
          <button
            onClick={() => setActiveTab('display')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'display' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Monitor size={14} />
            <span>Display & Dashboard</span>
          </button>
          <button
            onClick={() => setActiveTab('ambil')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'ambil' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Printer size={14} />
            <span>Ambil Nomor</span>
          </button>
          <button
            onClick={() => setActiveTab('jenis-layanan')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'jenis-layanan' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Jenis Layanan
          </button>
          <button
            onClick={() => setActiveTab('manajemen-loket')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeTab === 'manajemen-loket' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Manajemen Loket
          </button>
          <button
            onClick={() => setActiveTab('petugas')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'petugas' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users size={14} />
            <span>Panel Petugas</span>
          </button>
          <button
            onClick={() => setActiveTab('pengaturan')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'pengaturan' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Settings size={14} />
            <span>Pengaturan Suara</span>
          </button>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 bg-white rounded-2xl border border-slate-200/80 shadow-2xs">
          <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Hari Ini</p>
          <p className="text-2xl font-black text-slate-800 mt-1">{totalHariIni}</p>
        </div>
        <div className="p-4 bg-amber-50/80 rounded-2xl border border-amber-200 shadow-2xs">
          <p className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">Sedang Menunggu</p>
          <p className="text-2xl font-black text-amber-900 mt-1">{totalMenunggu}</p>
        </div>
        <div className="p-4 bg-emerald-50/80 rounded-2xl border border-emerald-200 shadow-2xs">
          <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">Sedang Dilayani</p>
          <p className="text-2xl font-black text-emerald-900 mt-1">{nomorSedangDipanggil ? nomorSedangDipanggil.nomor : '-'}</p>
        </div>
        <div className="p-4 bg-blue-50/80 rounded-2xl border border-blue-200 shadow-2xs">
          <p className="text-[11px] font-bold text-blue-700 uppercase tracking-wider">Selesai Dilayani</p>
          <p className="text-2xl font-black text-blue-900 mt-1">{totalSelesai}</p>
        </div>
      </div>

      {/* DISPLAY LAYAR UTAMA (TV / SCREEN MODE) */}
      {activeTab === 'display' && (
        <div className="space-y-4">
          <div className="bg-slate-950 text-white p-6 sm:p-10 rounded-3xl border border-slate-800 shadow-2xl relative overflow-hidden">
            {/* Background Glow */}
            <div className="absolute top-0 right-0 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
            
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-center relative z-10">
              {/* Active Called Box */}
              <div className="lg:col-span-2 bg-slate-900/90 border border-emerald-500/30 p-8 rounded-3xl shadow-inner text-center space-y-4">
                <span className="inline-block px-4 py-1.5 rounded-full text-xs font-black tracking-widest uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  NOMOR SEDANG DIPANGGIL
                </span>

                <div className="text-6xl sm:text-8xl font-black font-mono tracking-tight text-white drop-shadow-md animate-pulse">
                  {nomorSedangDipanggil ? nomorSedangDipanggil.nomor : '---'}
                </div>

                <div className="p-3 bg-slate-800/80 rounded-2xl border border-slate-700/80 max-w-md mx-auto">
                  <p className="text-xs text-slate-400">Layanan:</p>
                  <p className="text-base font-bold text-emerald-300">
                    {nomorSedangDipanggil ? nomorSedangDipanggil.layanan : 'Menunggu Panggilan Baru'}
                  </p>
                </div>

                <div className="flex items-center justify-center gap-3 pt-2">
                  <span className="text-sm font-semibold text-slate-400">SILAKAN MENUJU KE:</span>
                  <span className="px-5 py-2 bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-black text-xl rounded-xl shadow-lg">
                    LOKET {nomorSedangDipanggil?.loket || petugasLoket}
                  </span>
                </div>
              </div>

              {/* Status Loket Grid */}
              <div className="space-y-3">
                <h3 className="text-xs font-black text-slate-400 uppercase tracking-wider">Status Antrian Loket</h3>
                <div className="grid grid-cols-1 gap-2.5">
                  {[1, 2, 3, 4].map(loketNum => {
                    const servingItem = antrianList.find(a => a.loket === loketNum && (a.status === 'Dilayani' || a.status === 'Dipanggil'));
                    return (
                      <div key={loketNum} className="p-3.5 bg-slate-900/80 rounded-2xl border border-slate-800 flex items-center justify-between">
                        <div>
                          <p className="text-xs font-bold text-slate-400">Loket {loketNum}</p>
                          <p className="text-xs text-slate-500">
                            {LAYANAN_LIST[loketNum - 1]?.nama || 'Pelayanan Umum'}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className={`text-lg font-black font-mono px-3 py-1 rounded-xl ${
                            servingItem ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40' : 'bg-slate-800 text-slate-500'
                          }`}>
                            {servingItem ? servingItem.nomor : 'KOSONG'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Running Text Ticker */}
            <div className="mt-8 pt-4 border-t border-slate-800/80 overflow-hidden flex items-center gap-3">
              <span className="px-2.5 py-1 bg-emerald-600 text-[10px] font-black rounded-lg text-white shrink-0 uppercase tracking-wider">
                INFO PTSP
              </span>
              <div className="overflow-hidden whitespace-nowrap text-xs text-slate-300 font-medium w-full">
                <span className="inline-block animate-marquee">{runningText}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KIOS AMBIL TIKET MANDIRI */}
      {activeTab === 'ambil' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <h2 className="text-xl font-black text-slate-900">Pilih Jenis Layanan</h2>
            <p className="text-xs text-slate-500">
              Sentuh atau klik jenis layanan di bawah ini untuk mencetak nomor antrian Anda.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-3xl mx-auto">
            {LAYANAN_LIST.map(layanan => (
              <button
                key={layanan.kode}
                onClick={() => handleAmbilNomor(layanan)}
                className="p-5 rounded-2xl border-2 border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 text-left transition-all active:scale-95 group shadow-2xs cursor-pointer flex flex-col justify-between h-40"
              >
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 font-black text-lg flex items-center justify-center font-mono">
                    {layanan.kode}
                  </span>
                  <span className="text-[10px] font-bold text-slate-400 group-hover:text-emerald-700">
                    Tiket Baru &rarr;
                  </span>
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900 group-hover:text-emerald-950">{layanan.nama}</h3>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2">{layanan.deskripsi}</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* JENIS LAYANAN & MANAJEMEN LOKET */}
      {activeTab === 'jenis-layanan' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <h2 className="text-base font-black text-slate-900">Daftar Jenis Layanan PTSP</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {LAYANAN_LIST.map(l => (
              <div key={l.kode} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="flex justify-between">
                  <span className="font-mono font-black text-emerald-700">Kode Layanan: {l.kode}</span>
                  <span className="text-slate-500">Loket {l.loket.join(', ')}</span>
                </div>
                <p className="font-black text-slate-900">{l.nama}</p>
                <p className="text-slate-500">{l.deskripsi}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'manajemen-loket' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <h2 className="text-base font-black text-slate-900">Manajemen Status Loket Pelayanan</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {[1, 2, 3, 4].map(n => (
              <div key={n} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-black text-slate-900">Loket {n}</p>
                <p className="text-slate-500">{LAYANAN_LIST[n - 1]?.nama}</p>
                <button onClick={() => { setPetugasLoket(n); setActiveTab('petugas'); }} className="px-3 py-1.5 bg-emerald-600 text-white rounded-xl font-bold text-[11px] cursor-pointer">
                  Kelola Loket {n}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PANEL PETUGAS LOKET */}
      {activeTab === 'petugas' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-black text-slate-900">Panel Petugas Loket</h2>
              <p className="text-xs text-slate-500">Panggil antrian siswa / wali murid dengan suara otomatis.</p>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-600">Loket Anda:</label>
              <select
                value={petugasLoket}
                onChange={(e) => setPetugasLoket(Number(e.target.value))}
                className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800"
              >
                <option value={1}>Loket 1 (Customer Service)</option>
                <option value={2}>Loket 2 (Tata Usaha)</option>
                <option value={3}>Loket 3 (Keuangan & SPP)</option>
                <option value={4}>Loket 4 (BK & Pengaduan)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            {/* Action Box */}
            <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 space-y-4 text-center">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">
                SEDANG DILAYANI DI LOKET {petugasLoket}
              </span>
              <div className="text-5xl font-black font-mono text-slate-900">
                {nomorSedangDipanggil ? nomorSedangDipanggil.nomor : '-'}
              </div>
              <p className="text-xs text-slate-500">
                {nomorSedangDipanggil ? nomorSedangDipanggil.layanan : 'Belum ada antrian aktif'}
              </p>

              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handlePanggilBerikutnya(petugasLoket)}
                  className="px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-200 transition active:scale-95 flex items-center gap-2 cursor-pointer"
                >
                  <Play size={14} className="fill-white" />
                  <span>Panggil Antrian Berikutnya</span>
                </button>

                <button
                  type="button"
                  disabled={!nomorSedangDipanggil}
                  onClick={handlePanggilUlang}
                  className="px-4 py-3 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Volume2 size={14} />
                  <span>Panggil Ulang</span>
                </button>

                <button
                  type="button"
                  disabled={!nomorSedangDipanggil}
                  onClick={handleSelesaikanAntrian}
                  className="px-4 py-3 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 size={14} />
                  <span>Selesaikan</span>
                </button>
              </div>
            </div>

            {/* Waiting Queue List */}
            <div className="space-y-3">
              <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider">
                Daftar Antrian Menunggu ({totalMenunggu})
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {antrianList.filter(a => a.status === 'Menunggu').length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                    Tidak ada antrian yang sedang menunggu.
                  </div>
                ) : (
                  antrianList.filter(a => a.status === 'Menunggu').map((item, idx) => (
                    <div key={`antrian-${item.id || 'row'}-${idx}`} className="p-3 bg-white rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-3">
                        <span className="w-6 h-6 rounded-lg bg-slate-100 text-slate-600 font-bold flex items-center justify-center text-[10px]">
                          {idx + 1}
                        </span>
                        <div>
                          <p className="font-mono font-bold text-slate-900">{item.nomor}</p>
                          <p className="text-[10px] text-slate-500">{item.layanan}</p>
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono">{item.waktuAmbil} WIB</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PENGATURAN SUARA & RUNNING TEXT */}
      {activeTab === 'pengaturan' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6 max-w-2xl mx-auto">
          <h2 className="text-lg font-black text-slate-900">Pengaturan Suara Panggilan & Running Text</h2>

          <div className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">Teks Berjalan Running Text Display</label>
              <textarea
                rows={3}
                value={runningText}
                onChange={(e) => setRunningText(e.target.value)}
                className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-700">Kecepatan Suara Panggilan ({suaraSpeed}x)</label>
              <input
                type="range"
                min="0.6"
                max="1.3"
                step="0.05"
                value={suaraSpeed}
                onChange={(e) => setSuaraSpeed(Number(e.target.value))}
                className="w-full"
              />
            </div>

            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => panggilNomorSuara({ nomor: 'A-001', layanan: 'Uji Suara', id: 'test', kodeLayanan: 'A', waktuAmbil: '08:00', status: 'Dipanggil' }, 1)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Volume2 size={14} />
                <span>Uji Coba Suara Panggilan</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAntrianList([]);
                  setNomorSedangDipanggil(null);
                  Swal.fire('Reset Berhasil', 'Seluruh data nomor antrian hari ini telah di-reset.', 'success');
                }}
                className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Reset Antrian Hari Ini
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
