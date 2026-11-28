import React, { useState, useEffect, useMemo } from 'react';
import {
  Users, Calendar, BookOpen, CheckSquare, Award, UserPlus, FileText,
  ShieldAlert, CreditCard, Megaphone, TrendingUp, StickyNote, ArrowUpCircle, Printer, Search
} from 'lucide-react';
const SpmbPage = React.lazy(() => import('../../pages/SpmbPage'));
const BkPage = React.lazy(() => import('../../pages/BkPage'));
import KenaikanKelas from '../../pages/KenaikanKelas';
import PerizinanSiswaTab from '../akademik/PerizinanSiswaTab';
import RaporAkhirTab from '../akademik/RaporAkhirTab';
import SiberikaModuleView from './SiberikaModuleView';
import { useStore } from '../../store';
import { matchStatusActive, getGoogleDriveDirectImageUrl } from '../../lib/utils';

interface KesiswaanModuleProps {
  initialSubTab?: string;
  onNavigateTab?: (tab: string, subTab?: string) => void;
}

const KESISWAAN_TABS = [
  { id: 'jadwal-mpls', label: 'MPLS: Jadwal MPLS', icon: Calendar },
  { id: 'materi-mpls', label: 'MPLS: Materi MPLS', icon: BookOpen },
  { id: 'kehadiran-mpls', label: 'MPLS: Kehadiran MPLS', icon: CheckSquare },
  { id: 'evaluasi-mpls', label: 'MPLS: Evaluasi MPLS', icon: Award },
  { id: 'pendaftaran', label: 'Pendaftaran Siswa', icon: UserPlus },
  { id: 'perizinan', label: 'Perizinan Siswa', icon: FileText },
  { id: 'bk', label: 'Bimbingan Konseling', icon: ShieldAlert },
  { id: 'tata-tertib', label: 'Tata Tertib Sekolah', icon: ShieldAlert },
  { id: 'catatan-pelanggaran', label: 'Catatan Pelanggaran', icon: ShieldAlert },
  { id: 'dasbor-pelanggaran', label: 'Dasbor Pelanggaran', icon: ShieldAlert },
  { id: 'poin-prestasi', label: 'Poin Prestasi Siswa', icon: Award },
  { id: 'kartu-pelajar', label: 'Kartu Pelajar', icon: CreditCard },
  { id: 'pengumuman-keluarga', label: 'Pengumuman Keluarga', icon: Megaphone },
  { id: 'laporan-kemajuan', label: 'Laporan Kemajuan', icon: TrendingUp },
  { id: 'catatan-khusus', label: 'Catatan Khusus Siswa', icon: StickyNote },
  { id: 'kenaikan-kelas', label: 'Kenaikan Kelas', icon: ArrowUpCircle },
];

export default function KesiswaanModule({ initialSubTab = 'jadwal-mpls', onNavigateTab }: KesiswaanModuleProps) {
  const [activeSub, setActiveSub] = useState<string>(initialSubTab || 'jadwal-mpls');
  const { students, settings } = useStore();
  const [cardSearch, setCardSearch] = useState('');

  useEffect(() => {
    if (initialSubTab) {
      setActiveSub(initialSubTab);
    }
  }, [initialSubTab]);

  const activeStudents = useMemo(() => {
    const q = cardSearch.toLowerCase().trim();
    return students
      .filter(s => s && matchStatusActive(s.status))
      .filter(s => {
        if (!q) return true;
        return (
          String(s.name || s.nama || '').toLowerCase().includes(q) ||
          String(s.nis || s.nopdkt || s.nisn || '').toLowerCase().includes(q) ||
          String(s.class || s.kelas || '').toLowerCase().includes(q)
        );
      });
  }, [students, cardSearch]);

  const renderContent = () => {
    switch (activeSub) {
      case 'pendaftaran':
        return (
          <React.Suspense fallback={<div className="p-8 text-center text-xs font-bold text-slate-400">Memuat modul SPMB...</div>}>
            <SpmbPage initialSubTab="pendaftar" />
          </React.Suspense>
        );
      case 'perizinan':
        return <PerizinanSiswaTab />;
      case 'bk':
        return (
          <React.Suspense fallback={<div className="p-8 text-center text-xs font-bold text-slate-400">Memuat modul BK...</div>}>
            <BkPage initialSubTab="konseling" />
          </React.Suspense>
        );
      case 'tata-tertib':
      case 'catatan-pelanggaran':
        return (
          <React.Suspense fallback={<div className="p-8 text-center text-xs font-bold text-slate-400">Memuat modul BK...</div>}>
            <BkPage initialSubTab="pelanggaran" />
          </React.Suspense>
        );
      case 'dasbor-pelanggaran':
        return (
          <React.Suspense fallback={<div className="p-8 text-center text-xs font-bold text-slate-400">Memuat modul BK...</div>}>
            <BkPage initialSubTab="dashboard" />
          </React.Suspense>
        );
      case 'poin-prestasi':
        return (
          <React.Suspense fallback={<div className="p-8 text-center text-xs font-bold text-slate-400">Memuat modul BK...</div>}>
            <BkPage initialSubTab="prestasi" />
          </React.Suspense>
        );
      case 'laporan-kemajuan':
        return <RaporAkhirTab />;
      case 'kenaikan-kelas':
        return <KenaikanKelas />;
      case 'kartu-pelajar':
        return (
          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-black text-slate-900">Kartu Pelajar Digital (Data Siswa Aktif)</h2>
                <p className="text-xs text-slate-500">Menampilkan {activeStudents.length} siswa aktif langsung dari Google Spreadsheet.</p>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={cardSearch}
                    onChange={(e) => setCardSearch(e.target.value)}
                    placeholder="Cari nama, NIS, atau kelas..."
                    className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-amber-500"
                  />
                </div>
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 no-print"
                >
                  <Printer size={14} />
                  <span>Cetak</span>
                </button>
              </div>
            </div>

            {activeStudents.length === 0 ? (
              <div className="p-10 text-center bg-slate-50 rounded-2xl border border-slate-200 text-xs text-slate-500 font-semibold">
                Belum ada data siswa aktif yang sesuai pencarian.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {activeStudents.slice(0, 24).map((s, idx) => {
                  const foto = getGoogleDriveDirectImageUrl(s.fotoUrl || s.pasFoto || '');
                  const nama = s.name || s.nama || '-';
                  const nis = s.nopdkt || s.nis || s.nisn || '-';
                  const kelas = s.class || s.kelas || '-';
                  return (
                    <div
                      key={s.id || idx}
                      className="rounded-2xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-5 border border-indigo-500/30 shadow-md flex flex-col justify-between gap-4"
                    >
                      <div className="flex justify-between items-start border-b border-white/10 pb-2.5">
                        <div>
                          <p className="text-[9px] font-black uppercase tracking-widest text-amber-300">KARTU TANDA PELAJAR</p>
                          <p className="text-xs font-black truncate">{settings.schoolName || 'Rombel KTCT Tambora'}</p>
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-bold">Kelas {kelas}</span>
                      </div>

                      <div className="flex items-center gap-3.5">
                        <div className="w-14 h-16 rounded-xl bg-white/10 border border-white/20 overflow-hidden shrink-0 flex items-center justify-center text-sm font-black">
                          {foto ? (
                            <img src={foto} alt={nama} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                          ) : (
                            nama.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <h3 className="font-black text-sm truncate">{nama}</h3>
                          <p className="text-[11px] font-mono text-indigo-200">No. PDKT / NIS: {nis}</p>
                          <p className="text-[11px] font-mono text-slate-300">NISN: {s.nisn || '-'}</p>
                        </div>
                      </div>

                      <div className="flex justify-between items-center text-[10px] text-slate-400 pt-2 border-t border-white/10">
                        <span>Status: <strong className="text-emerald-300">{s.status || 'AKTIF'}</strong></span>
                        <span>TP {settings.tahunPelajaran || '2026/2027'}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      default:
        return <SiberikaModuleView moduleId="kesiswaan" subTabId={activeSub} onNavigateTab={onNavigateTab} />;
    }
  };

  return (
    <div className="space-y-5 w-full pb-12 animate-in fade-in">
      <div className="bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4 no-print">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shadow-2xs shrink-0">
            <Users size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">8. Kesiswaan, MPLS & Pembinaan Siswa</h1>
            <p className="text-xs text-slate-500 font-medium">
              MPLS, Pendaftaran Siswa Baru, Perizinan, BK, Tata Tertib, Pelanggaran, Poin Prestasi, Kartu Pelajar & Kenaikan Kelas.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {KESISWAAN_TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeSub === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveSub(t.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                }`}
              >
                <Icon size={13} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {renderContent()}
    </div>
  );
}
