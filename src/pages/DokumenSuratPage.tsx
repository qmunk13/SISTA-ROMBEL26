import React, { useState, useEffect } from 'react';
import { 
  FileText, FolderArchive, Mail, Send, FileCode, FilePlus2, Plus, Trash2, CheckCircle2 
} from 'lucide-react';
import { ensureDokumenSeedData } from '../data/dokumenSeed';
import { db } from '../data/db';
import { autoSyncEngine } from '../data/autoSyncEngine';
import DokumenDashboardTab from '../components/dokumen/DokumenDashboardTab';
import ArsipDigitalTab from '../components/dokumen/ArsipDigitalTab';
import SuratMasukTab from '../components/dokumen/SuratMasukTab';
import SuratKeluarTab from '../components/dokumen/SuratKeluarTab';
import TemplateSuratTab from '../components/dokumen/TemplateSuratTab';
import CustomDropdown from '../components/common/CustomDropdown';
import Swal from 'sweetalert2';

interface DokumenSuratPageProps {
  initialSubTab?: string;
}

const normalizeDokumenSubTab = (sub?: string): string => {
  const clean = String(sub || '').toLowerCase().trim();
  if (clean === 'masuk-keluar' || clean === 'surat-masuk') return 'surat-masuk';
  if (clean === 'pengajuan' || clean === 'pengajuan-online') return 'pengajuan-online';
  if (clean === 'surat-keluar') return 'surat-keluar';
  if (clean === 'arsip-digital' || clean === 'arsip') return 'arsip-digital';
  if (clean === 'template-surat' || clean === 'template') return 'template-surat';
  if (clean === 'dashboard') return 'dashboard';
  return clean || 'dashboard';
};

export default function DokumenSuratPage({ initialSubTab }: DokumenSuratPageProps = {}) {
  const [activeSubTab, setActiveSubTab] = useState(() => normalizeDokumenSubTab(initialSubTab));
  const [pengajuanList, setPengajuanList] = useState<any[]>(() => {
    const saved = db.get<any>('surat_pengajuan') || db.get<any>('SURAT_PENGAJUAN');
    return Array.isArray(saved) ? saved : [];
  });
  const [formPengajuan, setFormPengajuan] = useState({
    NamaPemohon: '',
    Peran: 'Siswa / Wali Murid',
    Kelas: '',
    JenisSurat: 'Surat Keterangan Siswa Aktif',
    Keperluan: ''
  });

  useEffect(() => {
    ensureDokumenSeedData();
    const refreshFromDb = () => {
      const saved = db.get<any>('surat_pengajuan') || db.get<any>('SURAT_PENGAJUAN');
      if (Array.isArray(saved)) setPengajuanList(saved);
    };
    window.addEventListener('erp-db-updated', refreshFromDb);
    window.addEventListener('erp-db-synced', refreshFromDb);
    return () => {
      window.removeEventListener('erp-db-updated', refreshFromDb);
      window.removeEventListener('erp-db-synced', refreshFromDb);
    };
  }, []);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(normalizeDokumenSubTab(initialSubTab));
    }
  }, [initialSubTab]);

  const savePengajuan = async (items: any[]) => {
    setPengajuanList(items);
    db.set('surat_pengajuan', items, { skipPush: true });
    db.set('SURAT_PENGAJUAN', items, { skipPush: true });
    try {
      await autoSyncEngine.pushSpecificTables(['SURAT_PENGAJUAN'], { forceTruncate: items.length === 0 });
    } catch (err: any) {
      Swal.fire('Gagal Menyimpan ke Spreadsheet', err?.message || 'Cek koneksi Google Apps Script.', 'error');
    }
  };

  const handleAddPengajuan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formPengajuan.NamaPemohon.trim()) return;
    const newRow = {
      PengajuanID: `AJU-${Date.now().toString().slice(-5)}`,
      TanggalPengajuan: new Date().toISOString().slice(0, 10),
      PemohonID: `PMH-${Date.now().toString().slice(-4)}`,
      NamaPemohon: formPengajuan.NamaPemohon.trim(),
      Peran: formPengajuan.Peran,
      Kelas: formPengajuan.Kelas.trim() || '-',
      JenisSurat: formPengajuan.JenisSurat,
      Keperluan: formPengajuan.Keperluan.trim() || 'Keperluan administrasi resmi',
      DataPendukungJSON: '{}',
      StatusPengajuan: 'Menunggu Verifikasi TU',
      NomorSuratTerbit: '-',
      FileSuratUrl: '',
      DiprosesOleh: 'Admin TU',
      Catatan: '-',
      CreatedAt: new Date().toISOString()
    };
    setFormPengajuan({ NamaPemohon: '', Peran: 'Siswa / Wali Murid', Kelas: '', JenisSurat: 'Surat Keterangan Siswa Aktif', Keperluan: '' });
    await savePengajuan([newRow, ...pengajuanList]);
  };

  const subTabs = [
    { id: 'dashboard', label: 'Dokumen Dashboard', icon: FileText },
    { id: 'arsip-digital', label: 'Arsip Digital Sekolah', icon: FolderArchive },
    { id: 'surat-masuk', label: 'Surat Masuk & Disposisi', icon: Mail },
    { id: 'surat-keluar', label: 'Surat Keluar Resmi', icon: Send },
    { id: 'pengajuan-online', label: `Pengajuan Surat Online (${pengajuanList.length})`, icon: FilePlus2 },
    { id: 'template-surat', label: 'Master Template Surat', icon: FileCode },
  ];

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Title */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center border border-sky-100/80 shadow-2xs flex-shrink-0">
            <FileText size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">
              Dokumen & Persuratan Digital
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Manajemen arsip digital resmi, surat masuk/keluar, pengajuan surat online, & template naskah dinas.
            </p>
          </div>
        </div>
      </div>

      {/* Sub-Navigation: Mobile Dropdown Selector & Desktop Pill Tabs */}
      <div className="md:hidden bg-white p-3 rounded-2xl border border-slate-200/80 shadow-xs">
        <CustomDropdown
          id="dokumen-subtab-mobile"
          label="Pilih Sub-Menu Surat & Dokumen:"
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

      {/* Tab Contents */}
      {activeSubTab === 'dashboard' && (
        <DokumenDashboardTab onNavigateTab={(tab) => setActiveSubTab(tab)} />
      )}

      {activeSubTab === 'arsip-digital' && (
        <ArsipDigitalTab />
      )}

      {activeSubTab === 'surat-masuk' && (
        <SuratMasukTab />
      )}

      {activeSubTab === 'surat-keluar' && (
        <SuratKeluarTab />
      )}

      {activeSubTab === 'pengajuan-online' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
          <div>
            <h2 className="text-base font-black text-slate-900">Layanan Pengajuan Surat Online (Siswa, Orang Tua & GTK)</h2>
            <p className="text-xs text-slate-500">Tersinkronisasi dengan Sheet <code className="font-mono font-bold text-indigo-600">SURAT_PENGAJUAN</code>.</p>
          </div>

          <form onSubmit={handleAddPengajuan} className="grid grid-cols-1 md:grid-cols-6 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs">
            <input
              type="text"
              required
              placeholder="Nama Pemohon *"
              value={formPengajuan.NamaPemohon}
              onChange={(e) => setFormPengajuan({ ...formPengajuan, NamaPemohon: e.target.value })}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold"
            />
            <select
              value={formPengajuan.Peran}
              onChange={(e) => setFormPengajuan({ ...formPengajuan, Peran: e.target.value })}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold"
            >
              <option value="Siswa / Wali Murid">Siswa / Wali Murid</option>
              <option value="Guru / GTK">Guru / GTK</option>
              <option value="Alumni">Alumni</option>
            </select>
            <input
              type="text"
              placeholder="Kelas / Rombel"
              value={formPengajuan.Kelas}
              onChange={(e) => setFormPengajuan({ ...formPengajuan, Kelas: e.target.value })}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl"
            />
            <select
              value={formPengajuan.JenisSurat}
              onChange={(e) => setFormPengajuan({ ...formPengajuan, JenisSurat: e.target.value })}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold"
            >
              <option value="Surat Keterangan Siswa Aktif">Ket. Siswa Aktif</option>
              <option value="Surat Keterangan Kelakuan Baik">Ket. Kelakuan Baik</option>
              <option value="Surat Keterangan Lulus (SKL)">Ket. Lulus (SKL)</option>
              <option value="Surat Pindah / Mutasi">Surat Mutasi / Pindah</option>
              <option value="Surat Tugas / Izin GTK">Surat Tugas / Izin</option>
            </select>
            <input
              type="text"
              placeholder="Keperluan / Tujuan"
              value={formPengajuan.Keperluan}
              onChange={(e) => setFormPengajuan({ ...formPengajuan, Keperluan: e.target.value })}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl"
            />
            <button type="submit" className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer">
              <Plus size={14} />
              <span>Ajukan Surat</span>
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 font-extrabold uppercase text-[10px]">
                <tr>
                  <th className="p-3">Kode Ajuan</th>
                  <th className="p-3">Tanggal</th>
                  <th className="p-3">Pemohon & Kelas</th>
                  <th className="p-3">Jenis Surat</th>
                  <th className="p-3">Keperluan</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pengajuanList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400 font-semibold">
                      Belum ada pengajuan surat online di Sheet SURAT_PENGAJUAN.
                    </td>
                  </tr>
                ) : (
                  pengajuanList.map((row: any, idx: number) => (
                    <tr key={row.PengajuanID || idx} className="hover:bg-slate-50">
                      <td className="p-3 font-mono font-bold text-indigo-700">{row.PengajuanID}</td>
                      <td className="p-3 font-mono">{row.TanggalPengajuan}</td>
                      <td className="p-3">
                        <p className="font-bold text-slate-900">{row.NamaPemohon}</p>
                        <span className="text-[10px] text-slate-500">{row.Peran} • {row.Kelas}</span>
                      </td>
                      <td className="p-3 font-semibold">{row.JenisSurat}</td>
                      <td className="p-3 text-slate-600">{row.Keperluan}</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${row.StatusPengajuan === 'Selesai / Terbit' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                          {row.StatusPengajuan}
                        </span>
                      </td>
                      <td className="p-3 text-center flex items-center justify-center gap-1">
                        {row.StatusPengajuan !== 'Selesai / Terbit' && (
                          <button
                            onClick={() => {
                              const updated = pengajuanList.map((p: any, i: number) =>
                                i === idx ? { ...p, StatusPengajuan: 'Selesai / Terbit', NomorSuratTerbit: `421/${String(idx + 1).padStart(3, '0')}/KTCT/${new Date().getFullYear()}` } : p
                              );
                              savePengajuan(updated);
                            }}
                            title="Terbitkan & Setujui"
                            className="p-1 text-emerald-600 hover:bg-emerald-50 rounded"
                          >
                            <CheckCircle2 size={14} />
                          </button>
                        )}
                        <button
                          onClick={() => savePengajuan(pengajuanList.filter((_: any, i: number) => i !== idx))}
                          className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === 'template-surat' && (
        <TemplateSuratTab />
      )}
    </div>
  );
}

