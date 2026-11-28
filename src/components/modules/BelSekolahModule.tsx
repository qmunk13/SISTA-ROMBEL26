import React, { useState, useEffect } from 'react';
import { 
  Volume2, 
  VolumeX, 
  Play, 
  Square, 
  Clock, 
  Plus, 
  Trash2, 
  AlertTriangle, 
  CheckCircle2, 
  BellRing,
  Sparkles
} from 'lucide-react';
import Swal from 'sweetalert2';

interface JadwalBelItem {
  id: string;
  waktu: string;
  nama: string;
  keterangan: string;
  hari: string;
  tipe: 'Masuk' | 'Istirahat' | 'Pulang' | 'Upacara' | 'Khusus';
  aktif: boolean;
}

export default function BelSekolahModule() {
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeSoundName, setActiveSoundName] = useState<string>('');
  const [currentTime, setCurrentTime] = useState(new Date().toLocaleTimeString('id-ID'));

  // Schedule list
  const [jadwalBelList, setJadwalBelList] = useState<JadwalBelItem[]>(() => {
    try {
      const saved = localStorage.getItem('erp_jadwal_bel');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [
      { id: '1', waktu: '07:00', nama: 'Bel Masuk Sekolah & Upacara', keterangan: 'Seluruh siswa dan guru berkumpul di halaman / kelas', hari: 'Senin - Jumat', tipe: 'Masuk', aktif: true },
      { id: '2', waktu: '09:30', nama: 'Bel Istirahat Pertama', keterangan: 'Waktu istirahat dan makan sehat (30 Menit)', hari: 'Senin - Jumat', tipe: 'Istirahat', aktif: true },
      { id: '3', waktu: '10:00', nama: 'Bel Masuk Setelah Istirahat 1', keterangan: 'Siswa kembali ke ruang kelas untuk KBM jam ke-4', hari: 'Senin - Jumat', tipe: 'Masuk', aktif: true },
      { id: '4', waktu: '12:00', nama: 'Bel Istirahat Kedua & Sholat Dzuhur', keterangan: 'Istirahat siang, sholat berjamaah, dan makan siang', hari: 'Senin - Jumat', tipe: 'Istirahat', aktif: true },
      { id: '5', waktu: '12:45', nama: 'Bel Masuk Setelah Istirahat 2', keterangan: 'Melanjutkan KBM sesi siang', hari: 'Senin - Jumat', tipe: 'Masuk', aktif: true },
      { id: '6', waktu: '14:30', nama: 'Bel Pulang Sekolah', keterangan: 'KBM selesai, doa penutup bersama, siswa kembali ke rumah', hari: 'Senin - Kamis', tipe: 'Pulang', aktif: true },
      { id: '7', waktu: '11:30', nama: 'Bel Pulang Sholat Jumat', keterangan: 'KBM hari Jumat selesai untuk persiapan Sholat Jumat', hari: 'Jumat', tipe: 'Pulang', aktif: true },
    ];
  });

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString('id-ID'));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('erp_jadwal_bel', JSON.stringify(jadwalBelList));
    } catch {}
  }, [jadwalBelList]);

  // Web Audio Synthesizer Westminster Quarters chime
  const playSynthesizedChime = (type: 'westminster' | 'short' | 'emergency') => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      setIsPlaying(true);

      if (type === 'emergency') {
        setActiveSoundName('Sirine Siaga Darurat');
        // Siren sound
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        osc.connect(gain);
        gain.connect(ctx.destination);

        // Modulate frequency up and down
        osc.frequency.setValueAtTime(600, ctx.currentTime);
        osc.frequency.linearRampToValueAtTime(1000, ctx.currentTime + 0.6);
        osc.frequency.linearRampToValueAtTime(600, ctx.currentTime + 1.2);
        osc.frequency.linearRampToValueAtTime(1000, ctx.currentTime + 1.8);
        osc.frequency.linearRampToValueAtTime(600, ctx.currentTime + 2.4);

        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 2.6);

        setTimeout(() => setIsPlaying(false), 2600);
        return;
      }

      if (type === 'short') {
        setActiveSoundName('Nada Bel Singkat (Ding-Dong)');
        const notes = [
          { f: 523.25, time: 0, duration: 0.5 }, // C5
          { f: 659.25, time: 0.3, duration: 0.7 } // E5
        ];

        notes.forEach(note => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(note.f, ctx.currentTime + note.time);
          gain.gain.setValueAtTime(0.3, ctx.currentTime + note.time);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + note.time + note.duration);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime + note.time);
          osc.stop(ctx.currentTime + note.time + note.duration);
        });

        setTimeout(() => setIsPlaying(false), 1200);
        return;
      }

      // Classic 4-note Westminster Chime: G#4, F#4, E4, B3 or simplified: E5, C5, D5, G4
      setActiveSoundName('Lagu Bel Westminster Quarters');
      const melody = [
        { f: 659.25, t: 0, d: 0.6 },    // E5
        { f: 523.25, t: 0.5, d: 0.6 },  // C5
        { f: 587.33, t: 1.0, d: 0.6 },  // D5
        { f: 392.00, t: 1.5, d: 1.2 },  // G4
        // Second measure
        { f: 523.25, t: 2.3, d: 0.6 },  // C5
        { f: 587.33, t: 2.8, d: 0.6 },  // D5
        { f: 659.25, t: 3.3, d: 0.6 },  // E5
        { f: 523.25, t: 3.8, d: 1.4 }   // C5
      ];

      melody.forEach(note => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.f, ctx.currentTime + note.t);
        gain.gain.setValueAtTime(0.35, ctx.currentTime + note.t);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + note.t + note.d);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + note.t);
        osc.stop(ctx.currentTime + note.t + note.d);
      });

      setTimeout(() => setIsPlaying(false), 5400);
    } catch (e) {
      console.warn('Audio play warning:', e);
      setIsPlaying(false);
    }
  };

  const toggleAktif = (id: string) => {
    setJadwalBelList(jadwalBelList.map(j => j.id === id ? { ...j, aktif: !j.aktif } : j));
  };

  return (
    <div className="space-y-6 w-full animate-in fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shadow-2xs">
            <BellRing size={24} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">Bel Sekolah Otomatis & Manual</h1>
            <p className="text-xs text-slate-500 font-medium">
              Pengatur jadwal bel pergantian jam pelajaran, synthesizer suara Westminster, dan tombol darurat.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-2xl font-mono text-xs font-bold shadow-xs">
          <Clock size={14} className="text-amber-400" />
          <span>Waktu Sistem: {currentTime} WIB</span>
        </div>
      </div>

      {/* Manual Sound Trigger Buttons */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
            <Volume2 size={18} className="text-amber-600" />
            <span>Panel Kontrol Bunyikan Bel Manual</span>
          </h2>
          {isPlaying && (
            <span className="px-3 py-1 bg-amber-100 text-amber-800 border border-amber-200 rounded-full text-xs font-bold animate-pulse flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-600" />
              <span>Memutar: {activeSoundName}</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            disabled={isPlaying}
            onClick={() => playSynthesizedChime('westminster')}
            className="p-4 bg-gradient-to-br from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white rounded-2xl font-bold text-xs shadow-md shadow-amber-200 transition active:scale-95 flex flex-col justify-between h-28 cursor-pointer disabled:opacity-50 text-left"
          >
            <div className="flex items-center justify-between w-full">
              <span className="p-2 bg-white/20 rounded-xl">
                <Play size={16} className="fill-white" />
              </span>
              <span className="text-[10px] uppercase font-black tracking-wider opacity-80">Standar 8 Ketukan</span>
            </div>
            <div>
              <p className="text-sm font-black">Bel Masuk / Pergantian Jam</p>
              <p className="text-[10px] text-amber-100">Lagu Westminster Quarters</p>
            </div>
          </button>

          <button
            type="button"
            disabled={isPlaying}
            onClick={() => playSynthesizedChime('short')}
            className="p-4 bg-gradient-to-br from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white rounded-2xl font-bold text-xs shadow-md shadow-blue-200 transition active:scale-95 flex flex-col justify-between h-28 cursor-pointer disabled:opacity-50 text-left"
          >
            <div className="flex items-center justify-between w-full">
              <span className="p-2 bg-white/20 rounded-xl">
                <Play size={16} className="fill-white" />
              </span>
              <span className="text-[10px] uppercase font-black tracking-wider opacity-80">2 Ketukan</span>
            </div>
            <div>
              <p className="text-sm font-black">Bel Ding-Dong Singkat</p>
              <p className="text-[10px] text-blue-100">Pengingat istirahat / pengumuman</p>
            </div>
          </button>

          <button
            type="button"
            disabled={isPlaying}
            onClick={() => {
              playSynthesizedChime('westminster');
              setTimeout(() => {
                const utterance = new SpeechSynthesisUtterance('Perhatian, waktu kegiatan belajar mengajar hari ini telah selesai. Selamat beristirahat dan hati-hati di jalan.');
                utterance.lang = 'id-ID';
                window.speechSynthesis?.speak(utterance);
              }, 5500);
            }}
            className="p-4 bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white rounded-2xl font-bold text-xs shadow-md shadow-emerald-200 transition active:scale-95 flex flex-col justify-between h-28 cursor-pointer disabled:opacity-50 text-left"
          >
            <div className="flex items-center justify-between w-full">
              <span className="p-2 bg-white/20 rounded-xl">
                <Play size={16} className="fill-white" />
              </span>
              <span className="text-[10px] uppercase font-black tracking-wider opacity-80">Bel + Suara</span>
            </div>
            <div>
              <p className="text-sm font-black">Bel Pulang Sekolah</p>
              <p className="text-[10px] text-emerald-100">Chime + Pengumuman Suara</p>
            </div>
          </button>

          <button
            type="button"
            disabled={isPlaying}
            onClick={() => playSynthesizedChime('emergency')}
            className="p-4 bg-gradient-to-br from-rose-600 to-red-700 hover:from-rose-700 hover:to-red-800 text-white rounded-2xl font-bold text-xs shadow-md shadow-rose-200 transition active:scale-95 flex flex-col justify-between h-28 cursor-pointer disabled:opacity-50 text-left"
          >
            <div className="flex items-center justify-between w-full">
              <span className="p-2 bg-white/20 rounded-xl">
                <AlertTriangle size={16} />
              </span>
              <span className="text-[10px] uppercase font-black tracking-wider opacity-80">Darurat</span>
            </div>
            <div>
              <p className="text-sm font-black">Sirine Peringatan Bahaya</p>
              <p className="text-[10px] text-rose-200">Gempa, kebakaran, atau evakuasi</p>
            </div>
          </button>
        </div>
      </div>

      {/* Schedule Table */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h2 className="text-base font-black text-slate-900">Jadwal Bel Otomatis KBM</h2>
            <p className="text-xs text-slate-500">Sistem memicu nada suara otomatis sesuai waktu terjadwal di bawah ini.</p>
          </div>

          <button
            type="button"
            onClick={() => {
              Swal.fire({
                title: 'Tambah Jadwal Bel',
                html: `
                  <div class="space-y-3 text-left text-xs">
                    <div>
                      <label class="font-bold block text-slate-700 mb-1">Nama Sesi / Jam</label>
                      <input id="swal-nama" class="w-full p-2.5 border border-slate-300 rounded-xl" placeholder="Contoh: Bel Masuk Jam Ke-5" />
                    </div>
                    <div>
                      <label class="font-bold block text-slate-700 mb-1">Waktu (HH:MM)</label>
                      <input id="swal-waktu" type="time" class="w-full p-2.5 border border-slate-300 rounded-xl" value="11:00" />
                    </div>
                    <div>
                      <label class="font-bold block text-slate-700 mb-1">Hari Berlaku</label>
                      <input id="swal-hari" class="w-full p-2.5 border border-slate-300 rounded-xl" value="Senin - Jumat" />
                    </div>
                  </div>
                `,
                showCancelButton: true,
                confirmButtonText: 'Simpan Jadwal',
                confirmButtonColor: '#f59e0b',
                preConfirm: () => {
                  const nama = (document.getElementById('swal-nama') as HTMLInputElement)?.value;
                  const waktu = (document.getElementById('swal-waktu') as HTMLInputElement)?.value;
                  const hari = (document.getElementById('swal-hari') as HTMLInputElement)?.value;
                  if (!nama || !waktu) {
                    Swal.showValidationMessage('Nama dan waktu wajib diisi');
                    return false;
                  }
                  return { nama, waktu, hari };
                }
              }).then((res) => {
                if (res.isConfirmed && res.value) {
                  const newItem: JadwalBelItem = {
                    id: Date.now().toString(),
                    nama: res.value.nama,
                    waktu: res.value.waktu,
                    hari: res.value.hari,
                    keterangan: 'Jadwal kustom KBM',
                    tipe: 'Khusus',
                    aktif: true
                  };
                  setJadwalBelList([...jadwalBelList, newItem]);
                  Swal.fire('Tersimpan', 'Jadwal bel berhasil ditambahkan.', 'success');
                }
              });
            }}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
          >
            <Plus size={14} />
            <span>Tambah Jadwal Bel</span>
          </button>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase font-bold text-[10px] border-b border-slate-200">
              <tr>
                <th className="p-3 pl-4">Waktu</th>
                <th className="p-3">Nama Kegiatan</th>
                <th className="p-3">Hari Berlaku</th>
                <th className="p-3">Keterangan</th>
                <th className="p-3 text-center">Status Otomatis</th>
                <th className="p-3 pr-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {jadwalBelList.map(item => (
                <tr key={item.id} className="hover:bg-slate-50/80 transition">
                  <td className="p-3 pl-4 font-mono font-black text-amber-700 text-sm">{item.waktu}</td>
                  <td className="p-3 font-bold text-slate-900">{item.nama}</td>
                  <td className="p-3 text-slate-600">{item.hari}</td>
                  <td className="p-3 text-slate-500 text-[11px]">{item.keterangan}</td>
                  <td className="p-3 text-center">
                    <button
                      type="button"
                      onClick={() => toggleAktif(item.id)}
                      className={`px-3 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer ${
                        item.aktif 
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {item.aktif ? '✓ Aktif' : 'Nonaktif'}
                    </button>
                  </td>
                  <td className="p-3 pr-4 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => playSynthesizedChime('westminster')}
                        className="p-1.5 bg-slate-100 hover:bg-amber-100 text-slate-600 hover:text-amber-800 rounded-lg transition"
                        title="Uji coba bunyikan bel ini"
                      >
                        <Volume2 size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setJadwalBelList(jadwalBelList.filter(j => j.id !== item.id));
                        }}
                        className="p-1.5 bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-600 rounded-lg transition"
                        title="Hapus jadwal"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
