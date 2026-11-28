import React, { useState, useEffect } from 'react';
import { 
  Vote, 
  Users, 
  CheckCircle2, 
  BarChart3, 
  ShieldCheck, 
  Award, 
  Lock, 
  KeyRound, 
  Sparkles
} from 'lucide-react';
import Swal from 'sweetalert2';
import confetti from 'canvas-confetti';
import { db } from '../../data/db';

interface PaslonItem {
  noUrut: number;
  namaKetua: string;
  namaWakil: string;
  kelasKetua: string;
  kelasWakil: string;
  visi: string;
  misi: string[];
  suara: number;
  fotoKetuaUrl: string;
  fotoWakilUrl: string;
  warnaTema: string;
}

interface EVotingOsisModuleProps {
  initialSubTab?: string;
}

const normalizeEVotingTab = (sub?: string): 'bilik' | 'hasil' | 'kandidat' | 'dpt' => {
  const clean = String(sub || '').toLowerCase().trim();
  if (clean === 'kandidat') return 'kandidat';
  if (clean === 'hasil-suara' || clean === 'hasil') return 'hasil';
  if (clean === 'dpt') return 'dpt';
  return 'bilik';
};

export default function EVotingOsisModule({ initialSubTab }: EVotingOsisModuleProps = {}) {
  const [activeTab, setActiveTab] = useState<'bilik' | 'hasil' | 'kandidat' | 'dpt'>(() => normalizeEVotingTab(initialSubTab));

  useEffect(() => {
    if (initialSubTab) {
      setActiveTab(normalizeEVotingTab(initialSubTab));
    }
  }, [initialSubTab]);
  const [sudahMemilih, setSudahMemilih] = useState(false);
  const [nisnVoter, setNisnVoter] = useState('');

  const [paslonList, setPaslonList] = useState<PaslonItem[]>(() => {
    const saved = db.get<PaslonItem>('osis_paslon') || db.get<PaslonItem>('OSIS_PASLON');
    return Array.isArray(saved) ? saved : [];
  });

  const totalSuara = paslonList.reduce((acc, p) => acc + p.suara, 0);

  const handleCoblos = (paslon: PaslonItem) => {
    if (sudahMemilih) {
      Swal.fire('Perhatian', 'Hak suara Anda telah digunakan pada pemilihan ini.', 'warning');
      return;
    }

    Swal.fire({
      title: `Konfirmasi Pilihan Paslon #${paslon.noUrut}`,
      html: `
        <div class="text-xs text-slate-600 space-y-2">
          <p>Apakah Anda yakin memilih pasangan:</p>
          <div class="p-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 text-sm">
            ${paslon.namaKetua} & ${paslon.namaWakil}
          </div>
          <p class="text-[11px] text-slate-400">Pilihan bersifat rahasia, langsung, dan tidak dapat diubah setelah konfirmasi.</p>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Gunakan Hak Suara',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#2563eb'
    }).then((res) => {
      if (res.isConfirmed) {
        setPaslonList(paslonList.map(p => p.noUrut === paslon.noUrut ? { ...p, suara: p.suara + 1 } : p));
        setSudahMemilih(true);
        confetti({ particleCount: 70, spread: 80, origin: { y: 0.6 } });
        Swal.fire({
          title: 'Suara Anda Berhasil Dicatat!',
          text: 'Terima kasih telah berpartisipasi dalam Pemilihan Ketua & Wakil Ketua OSIS.',
          icon: 'success'
        });
      }
    });
  };

  return (
    <div className="space-y-6 w-full animate-in fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100 shadow-2xs">
            <Vote size={24} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">E-Voting Pemilihan Ketua OSIS</h1>
            <p className="text-xs text-slate-500 font-medium">
              Sistem pemilihan umum digital siswa berbasis Luber Jurdil dengan perolehan suara real-time.
            </p>
          </div>
        </div>

        {/* Sub-tab Navigation */}
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
          <button
            onClick={() => setActiveTab('bilik')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              activeTab === 'bilik' ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Bilik Suara
          </button>
          <button
            onClick={() => setActiveTab('hasil')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              activeTab === 'hasil' ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Hasil Real-time
          </button>
          <button
            onClick={() => setActiveTab('kandidat')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              activeTab === 'kandidat' ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Visi & Misi Paslon
          </button>
        </div>
      </div>

      {/* BILIK SUARA VOTING */}
      {activeTab === 'bilik' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="text-center max-w-xl mx-auto space-y-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-purple-600 bg-purple-50 px-3 py-1 rounded-full border border-purple-100">
              SURAT SUARA ELEKTRONIK
            </span>
            <h2 className="text-xl font-black text-slate-900">Pilih Pasangan Calon Ketua & Wakil OSIS</h2>
            <p className="text-xs text-slate-500">
              Gunakan hak pilih Anda dengan bijak. Klik tombol "Coblos Paslon" pada kandidat pilihan Anda.
            </p>
          </div>

          {paslonList.length === 0 ? (
            <div className="p-10 text-center bg-slate-50 border border-slate-200 rounded-3xl space-y-2 max-w-xl mx-auto">
              <Vote size={32} className="mx-auto text-slate-300" />
              <h3 className="text-sm font-black text-slate-800">Belum Ada Pasangan Calon Terdaftar</h3>
              <p className="text-xs text-slate-500">Data kandidat E-Voting OSIS dimuat dari database Google Spreadsheet.</p>
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
            {paslonList.map(paslon => (
              <div 
                key={paslon.noUrut}
                className="bg-white rounded-3xl border-2 border-slate-200 hover:border-purple-500 p-6 shadow-sm hover:shadow-md transition-all space-y-5 text-center relative overflow-hidden"
              >
                {/* Number Badge */}
                <div className="w-14 h-14 rounded-2xl bg-purple-600 text-white font-mono font-black text-2xl flex items-center justify-center mx-auto shadow-md">
                  {paslon.noUrut}
                </div>

                {/* Candidate Info */}
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">{paslon.namaKetua}</h3>
                  <p className="text-xs text-slate-500">& {paslon.namaWakil}</p>
                  <span className="text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md inline-block mt-1">
                    Kelas {paslon.kelasKetua} & {paslon.kelasWakil}
                  </span>
                </div>

                {/* Visi preview */}
                <p className="text-xs text-slate-600 italic bg-slate-50 p-3 rounded-2xl border border-slate-100 line-clamp-2">
                  "{paslon.visi}"
                </p>

                <button
                  type="button"
                  disabled={sudahMemilih}
                  onClick={() => handleCoblos(paslon)}
                  className={`w-full py-3 rounded-2xl font-black text-xs shadow-md transition active:scale-95 cursor-pointer ${
                    sudahMemilih
                      ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                      : 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-200'
                  }`}
                >
                  {sudahMemilih ? 'Hak Suara Telah Digunakan' : `Coblos Paslon No. ${paslon.noUrut}`}
                </button>
              </div>
            ))}
          </div>
          )}
        </div>
      )}

      {/* HASIL SUARA REAL-TIME */}
      {activeTab === 'hasil' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-lg font-black text-slate-900">Perolehan Suara Pemilihan OSIS Real-Time</h2>
              <p className="text-xs text-slate-500">Total {totalSuara} suara sah telah tercatat dalam sistem.</p>
            </div>
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
              <span>Live Count Aktif</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {paslonList.map(paslon => {
              const persentase = totalSuara > 0 ? ((paslon.suara / totalSuara) * 100).toFixed(1) : '0';
              return (
                <div key={paslon.noUrut} className="p-6 bg-slate-50 rounded-3xl border border-slate-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="w-10 h-10 rounded-xl bg-purple-600 text-white font-mono font-black text-lg flex items-center justify-center">
                      {paslon.noUrut}
                    </span>
                    <span className="text-2xl font-black font-mono text-purple-950">{persentase}%</span>
                  </div>

                  <div>
                    <h3 className="font-black text-base text-slate-900">{paslon.namaKetua}</h3>
                    <p className="text-xs text-slate-500">& {paslon.namaWakil}</p>
                  </div>

                  <div className="w-full h-3 bg-slate-200 rounded-full overflow-hidden">
                    <div style={{ width: `${persentase}%` }} className="h-full bg-purple-600 rounded-full transition-all duration-1000" />
                  </div>

                  <p className="text-xs text-slate-600 font-bold">
                    Perolehan: <strong className="text-purple-700">{paslon.suara} Suara</strong>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* VISI & MISI PASLON */}
      {activeTab === 'kandidat' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {paslonList.map(paslon => (
            <div key={paslon.noUrut} className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-purple-600 text-white font-mono font-black text-lg flex items-center justify-center">
                  {paslon.noUrut}
                </span>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">{paslon.namaKetua} & {paslon.namaWakil}</h3>
                  <p className="text-xs text-slate-400">Kandidat No. Urut #{paslon.noUrut}</p>
                </div>
              </div>

              <div className="space-y-1.5 pt-2">
                <span className="text-[10px] font-black uppercase text-purple-700">Visi Kandidat:</span>
                <p className="text-xs text-slate-700 leading-relaxed font-semibold">"{paslon.visi}"</p>
              </div>

              <div className="space-y-1.5 pt-2">
                <span className="text-[10px] font-black uppercase text-purple-700">Misi Program Kerja:</span>
                <ul className="text-xs text-slate-600 space-y-1.5 list-disc pl-4">
                  {paslon.misi.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
