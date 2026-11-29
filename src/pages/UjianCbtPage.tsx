import React, { useState, useMemo, useEffect } from 'react';
import { 
  Laptop, Award, FileQuestion, Calendar, Key, 
  Eye, CheckCircle2, RefreshCw, Sparkles, FileText
} from 'lucide-react';
import { db } from '../data/db';
import { useStore } from '../store';
import { deduplicateUjianSessions } from '../utils/cbtScheduleSync';
import { pullCbtDataFromGoogleSheets, syncAndLinkAllSessionsAndBankSoal, deduplicateBankSoalPackages } from '../utils/cbtGoogleSheetService';
import CbtDashboardTab from '../components/cbt/CbtDashboardTab';
import JadwalUjianTab from '../components/cbt/JadwalUjianTab';
import BankSoalTab from '../components/cbt/BankSoalTab';
import TokenUjianTab from '../components/cbt/TokenUjianTab';
import ProktorPengawasanTab from '../components/cbt/ProktorPengawasanTab';
import HasilUjianTab from '../components/cbt/HasilUjianTab';
import RaporPendidikanTab from '../components/cbt/RaporPendidikanTab';
import DokumenUjianTab from '../components/cbt/DokumenUjianTab';
import SilabusGeneratorTab from '../components/penugasan/SilabusGeneratorTab';
import SimulasiPengerjaanTugasModal from '../components/penugasan/SimulasiPengerjaanTugasModal';
import Swal from 'sweetalert2';

interface UjianCbtPageProps {
  initialSubTab?: string;
}

export default function UjianCbtPage({ initialSubTab }: UjianCbtPageProps = {}) {
  const { teachers, students } = useStore();
  const [docMode, setDocMode] = useState<'kartu-ujian' | 'berita-acara' | 'daftar-hadir' | 'lembar-jawaban'>(() => {
    const clean = String(initialSubTab || '').toLowerCase().trim();
    if (clean === 'kartu-ujian' || clean === 'berita-acara' || clean === 'daftar-hadir' || clean === 'lembar-jawaban') {
      return clean;
    }
    return 'kartu-ujian';
  });
  const [previewPacket, setPreviewPacket] = useState<any | null>(null);
  const [activeSubTab, setActiveSubTab] = useState(() => {
    if (!initialSubTab) return 'dashboard';
    const clean = String(initialSubTab).toLowerCase().trim();
    if (clean === 'kartu-ujian' || clean === 'berita-acara' || clean === 'daftar-hadir' || clean === 'lembar-jawaban') {
      return 'dokumen-cbt';
    }
    if (clean === 'daftar-ujian' || clean === 'ujian' || clean === 'jadwal-ujian' || clean === 'jadwal') {
      return 'daftar-ujian';
    }
    return clean;
  });

  // Reactive subtab synchronization from sidebar menu navigation
  useEffect(() => {
    if (initialSubTab) {
      const clean = String(initialSubTab).toLowerCase().trim();
      if (clean === 'daftar-ujian' || clean === 'ujian' || clean === 'jadwal-ujian' || clean === 'jadwal') {
        setActiveSubTab('daftar-ujian');
      } else if (clean === 'bank-soal' || clean === 'bank-soal-cbt' || clean === 'soal') {
        setActiveSubTab('bank-soal');
      } else if (clean === 'buat-paket-soal' || clean === 'generator-silabus' || clean === 'generator') {
        setActiveSubTab('buat-paket-soal');
      } else if (clean === 'token' || clean === 'token-ujian') {
        setActiveSubTab('token-ujian');
      } else if (clean === 'proktor' || clean === 'pengawasan' || clean === 'pelanggaran-log') {
        setActiveSubTab('proktor');
      } else if (clean === 'hasil' || clean === 'hasil-ujian' || clean === 'hasil-analisis') {
        setActiveSubTab('hasil-ujian');
      } else if (clean === 'rapor' || clean === 'rapor-pendidikan') {
        setActiveSubTab('rapor-pendidikan');
      } else if (clean === 'kartu-ujian' || clean === 'berita-acara' || clean === 'daftar-hadir' || clean === 'lembar-jawaban') {
        setDocMode(clean);
        setActiveSubTab('dokumen-cbt');
      } else if (clean === 'dokumen-cbt') {
        setActiveSubTab('dokumen-cbt');
      } else if (clean === 'dashboard') {
        setActiveSubTab('dashboard');
      } else {
        setActiveSubTab(initialSubTab);
      }
    }
  }, [initialSubTab]);
  const [navContext, setNavContext] = useState<any>(null);
  const [isPullingGoogleSheets, setIsPullingGoogleSheets] = useState(false);
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string>('');

  const subTabs = [
    { id: 'dashboard', label: 'Dashboard Ujian', icon: Laptop },
    { id: 'buat-paket-soal', label: 'AI Generator Soal & Naskah', icon: Sparkles },
    { id: 'bank-soal', label: 'Bank Soal Ujian', icon: FileQuestion },
    { id: 'daftar-ujian', label: 'Daftar & Jadwal Ujian', icon: Calendar },
    { id: 'token-ujian', label: 'Token & Keamanan', icon: Key },
    { id: 'proktor', label: 'Monitoring Peserta', icon: Eye },
    { id: 'hasil-ujian', label: 'Hasil & Nilai Ujian', icon: CheckCircle2 },
    { id: 'dokumen-cbt', label: 'Dokumen Ujian', icon: FileText },
    { id: 'rapor-pendidikan', label: 'Rapor Pendidikan', icon: Award },
  ];

  const handleSubTabChange = (tabId: string, context?: any) => {
    if (context !== undefined) {
      setNavContext(context);
    }
    const clean = String(tabId || '').toLowerCase().trim();
    if (clean === 'kartu-ujian' || clean === 'berita-acara' || clean === 'daftar-hadir' || clean === 'lembar-jawaban') {
      setDocMode(clean as any);
      setActiveSubTab('dokumen-cbt');
    } else if (clean === 'daftar-ujian' || clean === 'ujian' || clean === 'jadwal-ujian' || clean === 'jadwal') {
      setActiveSubTab('daftar-ujian');
    } else {
      setActiveSubTab(tabId);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    const scrollContainer = document.querySelector('.overflow-y-auto');
    if (scrollContainer) {
      scrollContainer.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  // Ujian List Persistence from db - Cleaned and persistent for manual input
  const [ujianList, setUjianList] = useState<any[]>(() => {
    const fromDb = db.get('ujian_cbt');
    if (Array.isArray(fromDb)) {
      return deduplicateUjianSessions(fromDb);
    }
    return [];
  });

  const [dbRefresh, setDbRefresh] = useState(0);

  // Manual Trigger to Pull Fresh CBT Data from Google Spreadsheet
  const handlePullCbtData = async (silent: boolean = false) => {
    setIsPullingGoogleSheets(true);
    try {
      const res = await pullCbtDataFromGoogleSheets();
      const updatedUjian = db.get('ujian_cbt') || [];
      const deduped = deduplicateUjianSessions(Array.isArray(updatedUjian) ? updatedUjian : []);
      setUjianList(deduped);
      setDbRefresh(prev => prev + 1);
      setLastSyncedLabel(new Date().toLocaleTimeString('id-ID'));

      if (!silent) {
        Swal.fire({
          title: 'Data CBT Tersinkron dari Google Sheet!',
          html: `
            <div class="text-left text-xs space-y-2 text-slate-600">
              <p>✅ <b>${res.totalUjian} Sesi Ujian</b> dari Sheet <code>UJIAN</code> (100% Terhubung Bank Soal)</p>
              <p>✅ <b>${res.totalToken} Token Ujian</b> dari Sheet <code>TOKEN</code></p>
              <p>✅ <b>${res.totalBankSoal} Paket Bank Soal</b> dari Sheet <code>BANK_SOAL</code></p>
              <p>✅ <b>${res.totalSoal} Butir Soal</b> dari Sheet <code>SOAL</code></p>
              <p>✅ <b>${res.totalHasil} Hasil Ujian</b> dari Sheet <code>HASIL_UJIAN</code></p>
              <p>✅ <b>${res.totalRapor || 0} Indikator Mutu</b> dari Sheet <code>RAPOR_PENDIDIKAN</code></p>
              <p class="text-emerald-700 font-bold mt-2">Seluruh jadwal sesi kini telah terintegrasi 1-ke-1 dengan paket butir soal resminya.</p>
            </div>
          `,
          icon: 'success',
          confirmButtonColor: '#2563eb'
        });
      }
    } catch (err: any) {
      console.error('Error pull CBT data:', err);
      if (!silent) {
        Swal.fire({
          title: 'Gagal Menarik Data CBT',
          text: err?.message || 'Pastikan koneksi Google Apps Script atau Spreadsheet aktif.',
          icon: 'error',
          confirmButtonColor: '#2563eb'
        });
      }
    } finally {
      setIsPullingGoogleSheets(false);
    }
  };

  useEffect(() => {
    const isWiped = typeof window !== 'undefined' && localStorage.getItem('erp_schedules_manually_wiped') === 'true';
    if (!isWiped) {
      try {
        const linkResult = syncAndLinkAllSessionsAndBankSoal();
        if (linkResult && linkResult.ujian && linkResult.ujian.length > 0) {
          setUjianList(linkResult.ujian);
        }
      } catch (e) {
        console.warn('Initial CBT link error:', e);
      }
    } else {
      setUjianList([]);
    }

    handlePullCbtData(true);

    const handleDbChange = () => {
      const raw = db.get('ujian_cbt');
      if (Array.isArray(raw)) {
        setUjianList(deduplicateUjianSessions(raw));
      }
      setDbRefresh(prev => prev + 1);
    };

    window.addEventListener('erp-db-updated', handleDbChange);
    window.addEventListener('storage', handleDbChange);
    return () => {
      window.removeEventListener('erp-db-updated', handleDbChange);
      window.removeEventListener('storage', handleDbChange);
    };
  }, []);

  const saveUjianDb = (list: any[], skipPush = false) => {
    setUjianList(list);
    db.set('ujian_cbt', list, { skipPush });
    db.set('cbt_exams', list, { skipPush });
  };

  // Bank Soal list for dashboard summary count from db
  const bankSoalList = useMemo(() => {
    const fromDb = db.get('cbt_bank_soal');
    return Array.isArray(fromDb) ? deduplicateBankSoalPackages(fromDb) : [];
  }, [activeSubTab, dbRefresh]);

  // Dynamic token active
  const tokenActive = useMemo(() => {
    const tokens = db.get('cbt_token_history');
    const active = Array.isArray(tokens) ? tokens.find((t: any) => t.status === 'Aktif') : null;
    return active?.token || '-';
  }, [activeSubTab, dbRefresh]);

  return (
    <div className="space-y-5 w-full pb-12">
      {/* Clean Blue & White Educational Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs no-print">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100 shrink-0">
            <Laptop size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Manajemen Ujian CBT
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Generator soal semester MASTER_SILABUS, bank soal tervalidasi, pelaksanaan ujian, pemantauan peserta, dan analisis nilai
              {lastSyncedLabel ? ` · Tersinkron ${lastSyncedLabel}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-center">
          <button
            onClick={() => handlePullCbtData(false)}
            disabled={isPullingGoogleSheets}
            className="w-full sm:w-auto min-h-[42px] px-4 py-2 bg-white hover:bg-blue-50 text-blue-700 text-xs font-semibold rounded-xl border border-blue-200 transition flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] cursor-pointer"
            title="Tarik pembaruan data UJIAN, TOKEN, SOAL, HASIL langsung dari Google Spreadsheet"
          >
            <RefreshCw size={15} className={isPullingGoogleSheets ? 'animate-spin text-blue-600' : 'text-blue-600'} />
            <span>{isPullingGoogleSheets ? 'Menarik Sheet...' : 'Sinkron Google Sheet'}</span>
          </button>
        </div>
      </div>

      {/* Sub-Navigation: Mobile Dropdown Selector */}
      <div className="md:hidden bg-white p-3 rounded-2xl border border-slate-200 shadow-xs no-print">
        <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block mb-1.5">
          Navigasi Manajemen Ujian
        </label>
        <div className="relative">
          <select
            value={activeSubTab}
            onChange={(e) => handleSubTabChange(e.target.value)}
            className="w-full min-h-[44px] pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 appearance-none transition"
          >
            {subTabs.map((tab) => (
              <option key={tab.id} value={tab.id}>
                {tab.label}
              </option>
            ))}
          </select>
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400 text-xs">
            ▼
          </div>
        </div>
      </div>

      {/* Desktop Sub Tabs Navigation (Clean Horizontal Scroll Bar) */}
      <div className="hidden md:flex items-center gap-1.5 overflow-x-auto bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs scrollbar-none no-print">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleSubTabChange(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-blue-700'
              }`}
            >
              <Icon size={15} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* RENDER DEDICATED SUB-TAB VIEWS */}
      {activeSubTab === 'dashboard' && (
        <CbtDashboardTab 
          onNavigateTab={handleSubTabChange}
          ujianList={ujianList}
          bankSoalList={bankSoalList}
          tokenActive={tokenActive}
        />
      )}

      {activeSubTab === 'daftar-ujian' && (
        <JadwalUjianTab 
          ujianList={ujianList}
          setUjianList={setUjianList}
          onSaveDb={saveUjianDb}
          initialDraft={navContext}
          onNavigateTab={handleSubTabChange}
        />
      )}

      {activeSubTab === 'bank-soal' && (
        <BankSoalTab onNavigateTab={handleSubTabChange} />
      )}

      {activeSubTab === 'buat-paket-soal' && (
        <SilabusGeneratorTab
          mode="cbt"
          existingTugasList={bankSoalList}
          onTasksUpdated={() => setDbRefresh((prev) => prev + 1)}
          onOpenPreview={(pkt) => setPreviewPacket(pkt)}
          onNavigateToBankSoal={() => handleSubTabChange('bank-soal')}
          onNavigateToCreateExam={(pkt) => handleSubTabChange('daftar-ujian', { bankSoalId: pkt?.id || pkt?.BankSoalID, prefillPackage: pkt })}
        />
      )}

      {activeSubTab === 'token-ujian' && (
        <TokenUjianTab />
      )}

      {activeSubTab === 'proktor' && (
        <ProktorPengawasanTab />
      )}

      {activeSubTab === 'hasil-ujian' && (
        <HasilUjianTab />
      )}

      {activeSubTab === 'rapor-pendidikan' && (
        <RaporPendidikanTab />
      )}

      {activeSubTab === 'dokumen-cbt' && (
        <DokumenUjianTab
          docMode={docMode}
          setDocMode={setDocMode}
          ujianList={ujianList}
        />
      )}

      {previewPacket && (
        <SimulasiPengerjaanTugasModal
          isOpen={!!previewPacket}
          onClose={() => setPreviewPacket(null)}
          examTitle={previewPacket.judul}
          examId={previewPacket.id}
          kelas={previewPacket.kelas || ''}
          durasiMenit={60}
          questions={Array.isArray(previewPacket.soalList) ? previewPacket.soalList : []}
          mode="cbt"
          isPreview={true}
          examMeta={previewPacket}
        />
      )}
    </div>
  );
}

