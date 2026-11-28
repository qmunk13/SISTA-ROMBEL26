import React, { useState, useEffect } from 'react';
import { 
  Settings as SettingsIcon, Shield, Sliders, Globe, Calendar, 
  Newspaper, Image, FileInput, Database, FileSpreadsheet,
  Wrench, Link2, Check
} from 'lucide-react';
import Settings from './Settings';
import MasterDatabaseViewer from '../components/audit/MasterDatabaseViewer';
import RoleAccessMatrix from '../components/pengaturan/RoleAccessMatrix';
import KonfigurasiUmumTab from '../components/pengaturan/KonfigurasiUmumTab';
import CmsPublikTab from '../components/pengaturan/CmsPublikTab';
import JadwalKegiatanTab from '../components/pengaturan/JadwalKegiatanTab';
import KelolaBeritaTab from '../components/pengaturan/KelolaBeritaTab';
import MediaUnduhanTab from '../components/pengaturan/MediaUnduhanTab';
import KonfigurasiFormTab from '../components/pengaturan/KonfigurasiFormTab';
import { MASTER_TABLES_137 } from '../data/masterDatabase137';
import { downloadMenuStructureExcel } from '../data/menuDataStructureExport';
import CustomDropdown from '../components/common/CustomDropdown';
import { initDatabaseCleanup } from '../utils/databaseCleanup';
import SupabaseConfigTab from '../components/pengaturan/SupabaseConfigTab';
import { useActiveRole } from '../lib/permissions';

interface PengaturanPageProps {
  initialSubTab?: string;
}

const normalizePengaturanSubTab = (sub?: string): string => {
  const clean = String(sub || '').toLowerCase().trim();
  if (clean === 'profil-npsn' || clean === 'tahun-semester' || clean === 'konfigurasi-umum') return 'konfigurasi-umum';
  if (clean === 'hak-akses') return 'hak-akses';
  if (clean === 'integrasi-gas' || clean === 'settings') return 'settings';
  if (clean === 'supabase' || clean === 'koneksi-supabase' || clean === 'api-supabase') return 'supabase';
  if (clean === 'preferensi' || clean === 'cms-publik') return 'cms-publik';
  if (clean === 'database-master' || clean === 'jadwal-kegiatan' || clean === 'kelola-berita' || clean === 'media-unduhan' || clean === 'konfigurasi-form') return clean;
  return 'settings';
};

export default function PengaturanPage({ initialSubTab }: PengaturanPageProps = {}) {
  const { role } = useActiveRole();
  const isAdminRole =
    role.level <= 2 ||
    ['RL-001', 'RL-002', 'RL-003', 'RL-004'].includes(role.id) ||
    Boolean(role.generalActions?.canManageSettings);

  const [copiedPenilaianLink, setCopiedPenilaianLink] = useState(false);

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

  const [activeSubTab, setActiveSubTab] = useState(() => {
    const normalized = normalizePengaturanSubTab(initialSubTab);
    return normalized === 'supabase' && !isAdminRole ? 'settings' : normalized;
  });

  useEffect(() => {
    if (initialSubTab) {
      const normalized = normalizePengaturanSubTab(initialSubTab);
      setActiveSubTab(normalized === 'supabase' && !isAdminRole ? 'settings' : normalized);
    }
  }, [initialSubTab, isAdminRole]);

  const totalSheets = MASTER_TABLES_137.length;

  const subTabs = [
    { id: 'settings', label: 'Integrasi Spreadsheet & GAS', icon: SettingsIcon },
    ...(isAdminRole ? [{ id: 'supabase', label: 'Koneksi API Supabase', icon: Database }] : []),
    { id: 'database-master', label: `Master Database (${totalSheets} Tabel)`, icon: Database },
    { id: 'hak-akses', label: 'Hak Akses & Role', icon: Shield },
    { id: 'konfigurasi-umum', label: 'Konfigurasi Umum', icon: Sliders },
    { id: 'cms-publik', label: 'CMS Portal Publik', icon: Globe },
    { id: 'jadwal-kegiatan', label: 'Jadwal & Kalender Kerja', icon: Calendar },
    { id: 'kelola-berita', label: 'Kelola Berita & Pengumuman', icon: Newspaper },
    { id: 'media-unduhan', label: 'Media Galeri & Unduhan', icon: Image },
    { id: 'konfigurasi-form', label: 'Konfigurasi Form SPMB', icon: FileInput },
  ];

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Title & Direct Actions */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shadow-2xs flex-shrink-0">
            <SettingsIcon size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">
              Pengaturan System & Profil
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Pengaturan URL integrasi Google Apps Script, matriks hak akses pengguna, konfigurasi CMS publik, & kustomisasi formulir.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          {isAdminRole && (
            <button
              type="button"
              onClick={handleCopyPenilaianLink}
              className="flex items-center justify-center gap-2 px-4 py-3 bg-violet-600 hover:bg-violet-500 active:scale-95 text-white rounded-2xl text-xs sm:text-sm font-black shadow-lg shadow-violet-600/20 transition cursor-pointer border border-violet-500 flex-1 sm:flex-initial"
              title="Salin tautan unlisted form Penilaian Non-Dapodik (tanpa login)"
            >
              {copiedPenilaianLink ? <Check size={16} /> : <Link2 size={16} />}
              <span>{copiedPenilaianLink ? 'LINK TERSALIN!' : 'SALIN LINK PENILAIAN'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => initDatabaseCleanup()}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white rounded-2xl text-xs sm:text-sm font-black shadow-lg shadow-indigo-600/20 transition cursor-pointer border border-indigo-500 flex-1 sm:flex-initial"
            title="Bersihkan baris duplikat, baris kosong & pulihkan relasi Bank Soal & Penugasan"
          >
            <Wrench size={16} />
            <span>DATABASE CLEANUP</span>
          </button>

          <button
            type="button"
            onClick={downloadMenuStructureExcel}
            className="flex items-center justify-center gap-2 px-4 py-3 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-2xl text-xs sm:text-sm font-black shadow-lg shadow-emerald-600/20 transition cursor-pointer border border-emerald-500 flex-1 sm:flex-initial"
            title="Download file Excel pemetaan struktur menu dan sheet spreadsheet"
          >
            <FileSpreadsheet size={16} />
            <span>EXCEL STRUKTUR (.XLSX)</span>
          </button>
        </div>
      </div>

      {/* Sub-Navigation: Mobile Dropdown Selector & Desktop Pill Tabs */}
      <div className="md:hidden bg-white p-3 rounded-2xl border border-slate-200/80 shadow-xs">
        <CustomDropdown
          id="pengaturan-subtab-mobile"
          label="Pilih Sub-Menu Pengaturan:"
          value={activeSubTab}
          onChange={(val) => setActiveSubTab(val)}
          options={subTabs.map(tab => ({ value: tab.id, label: tab.label }))}
          placeholder="Pilih Sub-Menu..."
        />
      </div>

      {/* Sub Tabs */}
      <div className="hidden md:flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap active:scale-95 ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                  : 'bg-white/80 text-slate-600 hover:bg-white hover:text-indigo-600 border border-slate-200/80'
              }`}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeSubTab === 'database-master' && <MasterDatabaseViewer />}
      {activeSubTab === 'settings' && <Settings />}
      {activeSubTab === 'supabase' && <SupabaseConfigTab />}
      {activeSubTab === 'hak-akses' && <RoleAccessMatrix />}
      {activeSubTab === 'konfigurasi-umum' && <KonfigurasiUmumTab />}
      {activeSubTab === 'cms-publik' && <CmsPublikTab />}
      {activeSubTab === 'jadwal-kegiatan' && <JadwalKegiatanTab />}
      {activeSubTab === 'kelola-berita' && <KelolaBeritaTab />}
      {activeSubTab === 'media-unduhan' && <MediaUnduhanTab />}
      {activeSubTab === 'konfigurasi-form' && <KonfigurasiFormTab />}
    </div>
  );
}
