import React, { useState } from 'react';
import { 
  Sparkles, 
  BookOpen, 
  FileText, 
  Smile, 
  CreditCard, 
  Users, 
  Printer, 
  Copy, 
  Check, 
  Send,
  Download,
  Calendar,
  Layers
} from 'lucide-react';
import { db } from '../../data/db';
import { useStore } from '../../store';

interface GuruPintarModuleProps {
  initialSubTab?: string;
}

export default function GuruPintarModule({ initialSubTab = 'jurnal' }: GuruPintarModuleProps = {}) {
  const { teachers, students } = useStore();
  const [activeSubTab, setActiveSubTab] = useState<'jurnal' | 'kartu-guru' | 'arsip' | 'guru-wali' | 'wali-kelas' | 'rpp' | 'ice-breaking'>(() => {
    const clean = String(initialSubTab || 'jurnal').toLowerCase().trim();
    if (clean === 'kartu-guru' || clean === 'arsip' || clean === 'guru-wali' || clean === 'wali-kelas' || clean === 'rpp' || clean === 'ice-breaking') {
      return clean;
    }
    return 'jurnal';
  });

  React.useEffect(() => {
    if (initialSubTab) {
      const clean = String(initialSubTab).toLowerCase().trim();
      if (clean === 'kartu-guru' || clean === 'arsip' || clean === 'guru-wali' || clean === 'wali-kelas' || clean === 'rpp' || clean === 'ice-breaking' || clean === 'jurnal') {
        setActiveSubTab(clean);
      }
    }
  }, [initialSubTab]);

  // AI RPP Generator Form
  const [mapelRpp, setMapelRpp] = useState('Bahasa Indonesia');
  const [kelasRpp, setKelasRpp] = useState('4');
  const [topikRpp, setTopikRpp] = useState('Teks Prosedur & Menulis Petunjuk Praktis');
  const [alokasiWaktu, setAlokasiWaktu] = useState('2 JP (2 x 35 Menit)');
  const [isGeneratingRpp, setIsGeneratingRpp] = useState(false);
  const [generatedRppResult, setGeneratedRppResult] = useState<string | null>(null);

  // Ice Breaking
  const [iceBreakingCategory, setIceBreakingCategory] = useState<'fokus' | 'gerak' | 'humor'>('fokus');
  const iceBreakingList = [
    { nama: 'Tepuk 1, 2, 3, Siap!', tipe: 'fokus', petunjuk: 'Guru menyebut angka 1 (tepuk sekali), 2 (tepuk dua kali), 3 (tepuk paha), Siap (duduk hening bersedekap). Melatih ketangkasan telinga siswa.' },
    { nama: 'Tebak Gerak Hewan Cepat', tipe: 'gerak', petunjuk: 'Siswa memperagakan gerakan hewan tanpa suara, teman sekelompok menebak dalam waktu 10 detik.' },
    { nama: 'Sambung Kalimat Jenaka', tipe: 'humor', petunjuk: 'Tiap baris siswa melanjutkan 1 kata lucu untuk merangkai satu cerita utuh yang menggelitik.' },
    { nama: 'Simon Berkata (Versi Indonesia)', tipe: 'fokus', petunjuk: 'Patuhi instruksi HANYA jika diawali kata "Guru Berkata". Mengeliminasi rasa kantuk di jam siang.' }
  ];

  // Jurnal Mengajar State (from live db, zero dummy seed)
  const [jurnalList, setJurnalList] = useState<any[]>(() => {
    const saved = db.get<any>('jurnal_mengajar') || db.get<any>('AGENDA_GURU');
    return Array.isArray(saved) ? saved : [];
  });

  // Arsip Dokumen Guru (from live db)
  const [arsipList, setArsipList] = useState<any[]>(() => {
    const saved = db.get<any>('guru_arsip');
    return Array.isArray(saved) ? saved : [];
  });

  const handleGenerateRpp = () => {
    setIsGeneratingRpp(true);
    setTimeout(() => {
      const result = `MODUL AJAR KURIKULUM MERDEKA
MATA PELAJARAN: ${mapelRpp.toUpperCase()}
KELAS / SEMESTER: KELAS ${kelasRpp} / GANJIL
TOPIK / MATERI: ${topikRpp}
ALOKASI WAKTU: ${alokasiWaktu}

I. TUJUAN PEMBELAJARAN:
1. Peserta didik mampu mengidentifikasi struktur teks ${topikRpp} dengan teliti.
2. Peserta didik dapat menyusun langkah-langkah kerja secara sistematis dan runtut.
3. Peserta didik mempresentasikan hasil karya secara mandiri dan percaya diri.

II. PROFIL PELAJAR PANCASILA:
• Beriman, bertakwa kepada Tuhan YME, dan berakhlak mulia
• Gotong royong dan bernalar kritis
• Kreatif dan mandiri

III. KEGIATAN PEMBELAJARAN:
A. Pendahuluan (10 Menit):
   • Salam pembuka, doa bersama, dan presensi siswa.
   • Apersepsi dan pemanasan melalui ice breaking fokus 2 menit.
B. Kegiatan Inti (50 Menit):
   • Eksplorasi konsep dan penayangan contoh materi kontekstual.
   • Pembagian kelompok kerja untuk berdiskusi aktif.
   • Pengerjaan lembar kerja peserta didik (LKPD).
C. Penutup (10 Menit):
   • Refleksi bersama siswa mengenai materi yang dipelajari.
   • Doa penutup dan salam perpisahan.

IV. ASESMEN:
• Formatif: Observasi keaktifan diskusi kelompok.
• Sumatif: Lembar tugas mandiri dan kuis pemahaman.`;
      
      setGeneratedRppResult(result);
      setIsGeneratingRpp(false);
    }, 1200);
  };

  return (
    <div className="space-y-6 w-full animate-in fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100 shadow-2xs">
            <Sparkles size={24} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">Guru Pintar (Smart Educator Hub)</h1>
            <p className="text-xs text-slate-500 font-medium">
              Generator RPP AI Kurikulum Merdeka, Ice Breaking kelas, Jurnal Mengajar guru, dan Kartu Tanda Pengenal Guru.
            </p>
          </div>
        </div>

        {/* Tab Selector */}
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
          {[
            { id: 'jurnal', label: 'Jurnal Mengajar' },
            { id: 'kartu-guru', label: 'Kartu Guru' },
            { id: 'arsip', label: 'Arsip' },
            { id: 'guru-wali', label: 'Guru Wali' },
            { id: 'wali-kelas', label: 'Wali Kelas' },
            { id: 'rpp', label: 'Modul Ajar' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setActiveSubTab(t.id as any)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeSubTab === t.id ? 'bg-white text-purple-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* GENERATOR RPP AI VIEW */}
      {activeSubTab === 'rpp' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="max-w-xl mx-auto space-y-4">
            <div className="text-center space-y-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-purple-600 bg-purple-50 px-3 py-1 rounded-full border border-purple-100">
                GENERATOR MODUL AJAR KURIKULUM MERDEKA
              </span>
              <h2 className="text-lg font-black text-slate-900">Buat Perangkat Pembelajaran Otomatis</h2>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Mata Pelajaran</label>
                <input
                  type="text"
                  value={mapelRpp}
                  onChange={(e) => setMapelRpp(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Kelas</label>
                <select
                  value={kelasRpp}
                  onChange={(e) => setKelasRpp(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                >
                  {['4', '5', '6', '7', '8', '9', '10', '11', '12'].map(k => (
                    <option key={k} value={k}>Kelas {k}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Topik / Materi Pembelajaran</label>
              <input
                type="text"
                value={topikRpp}
                onChange={(e) => setTopikRpp(e.target.value)}
                className="w-full p-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold"
                placeholder="Contoh: Ekosistem dan Rantai Makanan"
              />
            </div>

            <button
              type="button"
              disabled={isGeneratingRpp}
              onClick={handleGenerateRpp}
              className="w-full py-3 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white rounded-xl font-bold text-xs shadow-md shadow-purple-200 transition active:scale-95 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Sparkles size={16} />
              <span>{isGeneratingRpp ? 'Sedang Menyusun Modul Ajar...' : 'Generate Modul Ajar RPP Sekarang'}</span>
            </button>
          </div>

          {generatedRppResult && (
            <div className="p-5 bg-slate-50 rounded-2xl border border-slate-200 space-y-3 animate-in fade-in max-w-3xl mx-auto">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <span className="text-xs font-bold text-slate-700">Hasil RPP / Modul Ajar Terstruktur:</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(generatedRppResult);
                      Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: 'Tersalin ke clipboard!', timer: 1500, showConfirmButton: false });
                    }}
                    className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold flex items-center gap-1"
                  >
                    <Copy size={12} />
                    <span>Salin</span>
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold flex items-center gap-1"
                  >
                    <Printer size={12} />
                    <span>Cetak PDF</span>
                  </button>
                </div>
              </div>
              <pre className="text-xs text-slate-800 whitespace-pre-wrap font-mono bg-white p-4 rounded-xl border border-slate-200 max-h-96 overflow-y-auto">
                {generatedRppResult}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* ICE BREAKING VIEW */}
      {activeSubTab === 'ice-breaking' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-black text-slate-900">Kumpulan Ide Ice Breaking Kelas</h2>
              <p className="text-xs text-slate-500">Mencairkan suasana kelas, meningkatkan fokus dan semangat belajar siswa.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {iceBreakingList.map((item, idx) => (
              <div key={idx} className="p-5 bg-purple-50/50 rounded-2xl border border-purple-200 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-purple-950">{item.nama}</h3>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-purple-200 text-purple-800">
                    {item.tipe}
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{item.petunjuk}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* JURNAL MENGAJAR VIEW */}
      {activeSubTab === 'jurnal' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex justify-between items-center pb-2 border-b border-slate-100">
            <div>
              <h2 className="text-base font-black text-slate-900">Jurnal Mengajar Guru Terpadu</h2>
              <p className="text-xs text-slate-500">Dokumentasi ketercapaian materi dan catatan perkembangan kelas.</p>
            </div>
            <button
              onClick={() => Swal.fire('Entri Jurnal', 'Formulir jurnal mengajar harian siap diisi.', 'info')}
              className="px-3.5 py-2 bg-purple-600 text-white rounded-xl text-xs font-bold"
            >
              + Catat Jurnal Hari Ini
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 uppercase text-[10px]">
                <tr>
                  <th className="p-3 pl-4">Tanggal</th>
                  <th className="p-3">Kelas</th>
                  <th className="p-3">Mata Pelajaran</th>
                  <th className="p-3">Materi Pembelajaran</th>
                  <th className="p-3">Kehadiran</th>
                  <th className="p-3 pr-4">Catatan KBM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jurnalList.map(j => (
                  <tr key={j.id} className="hover:bg-slate-50">
                    <td className="p-3 pl-4 font-mono font-bold text-slate-700">{j.tanggal}</td>
                    <td className="p-3 font-bold">{j.kelas}</td>
                    <td className="p-3 font-semibold text-purple-700">{j.mapel}</td>
                    <td className="p-3">{j.materi}</td>
                    <td className="p-3 font-mono">{j.absensi}</td>
                    <td className="p-3 pr-4 text-slate-500 text-[11px]">{j.catatan}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* KARTU GURU VIEW */}
      {activeSubTab === 'kartu-guru' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs max-w-md mx-auto space-y-6 text-center">
          <div>
            <h2 className="text-lg font-black text-slate-900">Kartu Tanda Pengenal Guru Digital</h2>
            <p className="text-xs text-slate-500">Identitas resmi tenaga kependidikan Rombel KTCT Tambora.</p>
          </div>

          {/* Teacher Card Preview */}
          <div className="w-full h-56 rounded-3xl bg-gradient-to-tr from-purple-800 via-indigo-900 to-slate-900 text-white p-6 shadow-2xl relative overflow-hidden flex flex-col justify-between text-left border border-purple-500/30">
            <div className="flex justify-between items-start">
              <div>
                <p className="text-[10px] font-bold text-purple-300 tracking-wider uppercase">ROMBEL KTCT TAMBORA</p>
                <p className="text-xs font-black">KARTU TANDA PENGENAL GURU</p>
              </div>
              <span className="w-8 h-8 rounded-xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center text-xs">
                🎓
              </span>
            </div>

            <div>
              <p className="text-base font-black tracking-tight text-white">USTADZ / GURU PENGAMPU</p>
              <p className="text-xs text-purple-200 font-mono">NUPTK: 8245-7612-9012-0091</p>
              <p className="text-[10px] text-purple-300 mt-1">Mata Pelajaran: Bahasa Indonesia & Al-Qur'an</p>
            </div>

            <div className="flex justify-between items-end pt-2 border-t border-purple-700/50 text-[10px] text-purple-300">
              <span>Berlaku s/d: TP 2026/2027</span>
              <span className="font-mono">KTCT-GR-2026</span>
            </div>
          </div>

          <button
            onClick={() => window.print()}
            className="px-6 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 mx-auto cursor-pointer"
          >
            <Printer size={14} />
            <span>Cetak Kartu Tanda Pengenal</span>
          </button>
        </div>
      )}

      {/* ARSIP PERANGKAT GURU */}
      {activeSubTab === 'arsip' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-black text-slate-900">Arsip Perangkat & Administrasi Guru</h2>
              <p className="text-xs text-slate-500">Penyimpanan dokumen RPP, silabus, SK mengajar, dan portofolio guru.</p>
            </div>
            <button
              onClick={() => {
                const judul = window.prompt('Judul Dokumen Arsip:');
                if (!judul) return;
                const tautan = window.prompt('Tautan Google Drive / Keterangan:') || '-';
                const updated = [{ id: `ARS-${Date.now().toString().slice(-4)}`, judul, tautan, tanggal: new Date().toISOString().slice(0, 10) }, ...arsipList];
                setArsipList(updated);
                db.set('guru_arsip', updated);
              }}
              className="px-3.5 py-2 bg-purple-600 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              + Tambah Arsip
            </button>
          </div>
          {arsipList.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-100">
              Belum ada arsip guru tersimpan di database.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {arsipList.map(item => (
                <div key={item.id} className="p-4 rounded-2xl border border-slate-200 flex justify-between items-center text-xs">
                  <div>
                    <p className="font-bold text-slate-900">{item.judul}</p>
                    <p className="text-slate-500 text-[11px]">{item.tanggal} • {item.tautan}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* GURU WALI (Pendampingan Akademik Personal) */}
      {activeSubTab === 'guru-wali' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-black text-slate-900">Daftar Guru Wali & Pendamping Siswa</h2>
            <p className="text-xs text-slate-500">Data tenaga pendidik aktif dari Google Spreadsheet Sheet GURU ({teachers.length} guru).</p>
          </div>
          {teachers.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-100">
              Belum ada data guru tersinkronisasi dari Google Spreadsheet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {teachers.map((t, idx) => (
                <div key={t.id || idx} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
                  <p className="font-black text-slate-900">{t.name || t.nama || '-'}</p>
                  <p className="text-[11px] text-purple-700 font-bold">{t.jabatan || 'Guru Pengampu'}</p>
                  <p className="text-[11px] text-slate-500 font-mono">NUPTK/NIP: {t.nuptk || t.nip || '-'}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* WALI KELAS (Pengampu Rombongan Belajar) */}
      {activeSubTab === 'wali-kelas' && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h2 className="text-base font-black text-slate-900">Daftar Wali Kelas & Rombongan Belajar</h2>
            <p className="text-xs text-slate-500">Pembagian wali kelas berdasarkan data Sheet GURU & SISWA.</p>
          </div>
          {teachers.filter(t => t.waliKelas || (t.class && t.class !== 'None')).length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 bg-slate-50 rounded-2xl border border-slate-100">
              Belum ada penugasan wali kelas tercatat di Sheet GURU ({teachers.length} guru tersedia, total {students.length} siswa).
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="p-3">Nama Wali Kelas</th>
                    <th className="p-3">Rombel / Kelas Ampuan</th>
                    <th className="p-3">Jabatan</th>
                    <th className="p-3">Kontak</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teachers
                    .filter(t => t.waliKelas || (t.class && t.class !== 'None'))
                    .map((t, idx) => (
                      <tr key={t.id || idx} className="hover:bg-slate-50">
                        <td className="p-3 font-bold text-slate-900">{t.name || t.nama}</td>
                        <td className="p-3 font-black text-indigo-700">{t.waliKelas || t.class}</td>
                        <td className="p-3">{t.jabatan || 'Wali Kelas'}</td>
                        <td className="p-3 font-mono">{t.phone || t.noHp || '-'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
