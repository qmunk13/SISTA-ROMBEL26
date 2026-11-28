import React, { useState } from 'react';
import { 
  ShieldAlert, HeartHandshake, AlertTriangle, Award, Compass, Link2, Check
} from 'lucide-react';
import BkDashboardTab from '../components/bk/BkDashboardTab';
import KonselingTab from '../components/bk/KonselingTab';
import PelanggaranTab from '../components/bk/PelanggaranTab';
import PrestasiTab from '../components/bk/PrestasiTab';
import KarirRekomendasiTab from '../components/bk/KarirRekomendasiTab';
import CustomDropdown from '../components/common/CustomDropdown';
import { useActiveRole } from '../lib/permissions';

interface BkPageProps {
  initialSubTab?: string;
}

export default function BkPage({ initialSubTab = 'dashboard' }: BkPageProps) {
  const { role } = useActiveRole();
  const isAdminRole =
    role.level <= 2 ||
    ['RL-001', 'RL-002', 'RL-003', 'RL-004'].includes(role.id) ||
    Boolean(role.generalActions?.canManageSettings);
  const [copiedPenilaianLink, setCopiedPenilaianLink] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'dashboard' | 'konseling' | 'pelanggaran' | 'prestasi' | 'karir'>('dashboard');

  const handleCopyPenilaianLink = async () => {
    const targetUrl = `${window.location.origin}/?page=penilaian-non-dapodik`;
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedPenilaianLink(true);
      setTimeout(() => setCopiedPenilaianLink(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = targetUrl;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedPenilaianLink(true);
      setTimeout(() => setCopiedPenilaianLink(false), 2500);
    }
  };

  React.useEffect(() => {
    if (initialSubTab) {
      const clean = String(initialSubTab).toLowerCase().trim();
      if (clean === 'konseling' || clean === 'konseling-individu') {
        setActiveSubTab('konseling');
      } else if (clean === 'pelanggaran' || clean === 'pelanggaran-tata-tertib' || clean === 'poin') {
        setActiveSubTab('pelanggaran');
      } else if (clean === 'prestasi' || clean === 'prestasi-penghargaan') {
        setActiveSubTab('prestasi');
      } else if (clean === 'karir' || clean === 'karir-studi-lanjut') {
        setActiveSubTab('karir');
      } else {
        setActiveSubTab('dashboard');
      }
    }
  }, [initialSubTab]);

  const subTabs = [
    { id: 'dashboard', label: 'BK Dashboard', icon: ShieldAlert },
    { id: 'konseling', label: 'Konseling Siswa', icon: HeartHandshake },
    { id: 'pelanggaran', label: 'Catatan Pelanggaran & Poin', icon: AlertTriangle },
    { id: 'prestasi', label: 'Prestasi Siswa', icon: Award },
    { id: 'karir', label: 'Karir & Rekomendasi', icon: Compass },
  ];

  const handleSubTabChange = (tabId: string) => {
    setActiveSubTab(tabId as any);
    window.scrollTo({ top: 0, behavior: 'instant' });
    const scrollContainer = document.querySelector('.overflow-y-auto');
    if (scrollContainer) {
      scrollContainer.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100/80 shadow-2xs shrink-0">
            <ShieldAlert size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">
              Bimbingan Konseling & Prestasi
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Layanan bimbingan siswa, pendataan poin pelanggaran/sanksi, pendataan kejuaraan prestasi, & rekomendasi minat bakat.
            </p>
          </div>
        </div>
        {isAdminRole && (
          <button
            type="button"
            onClick={handleCopyPenilaianLink}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-violet-600 hover:bg-violet-500 active:scale-95 text-white rounded-2xl text-xs font-bold shadow-sm transition cursor-pointer shrink-0"
            title="Salin tautan unlisted form Penilaian Non-Dapodik (tanpa login)"
          >
            {copiedPenilaianLink ? <Check size={15} /> : <Link2 size={15} />}
            <span>{copiedPenilaianLink ? 'Link Penilaian Tersalin!' : 'Salin Link Penilaian'}</span>
          </button>
        )}
      </div>

      {/* Sub-Navigation: Mobile Dropdown */}
      <div className="md:hidden bg-white p-3 rounded-2xl border border-slate-200/80 shadow-xs">
        <CustomDropdown
          id="bk-subtab-mobile"
          label="Pilih Sub-Menu BK & Prestasi:"
          value={activeSubTab}
          onChange={(val) => handleSubTabChange(val)}
          options={subTabs.map(tab => ({ value: tab.id, label: tab.label }))}
          placeholder="Pilih Sub-Menu..."
        />
      </div>

      {/* Sub Tabs: Desktop Pill Tabs */}
      <div className="hidden md:flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleSubTabChange(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap active:scale-95 ${
                isActive
                  ? 'bg-rose-600 text-white shadow-md shadow-rose-200'
                  : 'bg-white/80 text-slate-600 hover:bg-white hover:text-rose-600 border border-slate-200/80'
              }`}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab View Rendering */}
      {activeSubTab === 'dashboard' && (
        <BkDashboardTab onNavigate={(tab) => handleSubTabChange(tab)} />
      )}

      {activeSubTab === 'konseling' && (
        <KonselingTab />
      )}

      {activeSubTab === 'pelanggaran' && (
        <PelanggaranTab />
      )}

      {activeSubTab === 'prestasi' && (
        <PrestasiTab />
      )}

      {activeSubTab === 'karir' && (
        <KarirRekomendasiTab />
      )}
    </div>
  );
}
