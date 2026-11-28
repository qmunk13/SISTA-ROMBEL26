import React, { useState, useEffect } from 'react';
import { 
  Package, Building2, Repeat, Wrench, Boxes, ClipboardCheck, ShoppingCart, Plus, Trash2 
} from 'lucide-react';
import { ensureSarprasSeedData } from '../data/sarprasSeed';
import { db } from '../data/db';
import { autoSyncEngine } from '../data/autoSyncEngine';
import InventarisDashboardTab from '../components/sarpras/InventarisDashboardTab';
import DaftarBarangSarprasTab from '../components/sarpras/DaftarBarangSarprasTab';
import DenahRuanganAsetTab from '../components/sarpras/DenahRuanganAsetTab';
import MutasiPeminjamanSarprasTab from '../components/sarpras/MutasiPeminjamanSarprasTab';
import PerawatanKondisiRusakTab from '../components/sarpras/PerawatanKondisiRusakTab';
import CustomDropdown from '../components/common/CustomDropdown';
import Swal from 'sweetalert2';

interface InventarisPageProps {
  initialSubTab?: string;
}

export default function InventarisPage({ initialSubTab = 'dashboard' }: InventarisPageProps) {
  const [activeSubTab, setActiveSubTab] = useState(initialSubTab);
  const [usulanList, setUsulanList] = useState<any[]>(() => {
    const saved = db.get<any>('sarpras_usulan') || db.get<any>('SARPRAS_USULAN');
    return Array.isArray(saved) ? saved : [];
  });
  const [pengadaanList, setPengadaanList] = useState<any[]>(() => {
    const saved = db.get<any>('sarpras_pengadaan') || db.get<any>('SARPRAS_PENGADAAN');
    return Array.isArray(saved) ? saved : [];
  });
  const [pemeriksaanList, setPemeriksaanList] = useState<any[]>(() => {
    const saved = db.get<any>('sarpras_pemeriksaan') || db.get<any>('SARPRAS_PEMERIKSAAN');
    return Array.isArray(saved) ? saved : [];
  });

  const [usulanForm, setUsulanForm] = useState({ NamaBarang: '', Kategori: 'Elektronik / TIK', Jumlah: '1', EstimasiHarga: '0', UnitPengusul: '' });
  const [periksaForm, setPeriksaForm] = useState({ NamaRuangan: '', NamaBarang: '', KondisiFisik: 'Baik / Layak', Pemeriksa: '', CatatanTemuan: '' });

  useEffect(() => {
    ensureSarprasSeedData();
    const refreshFromDb = () => {
      const u = db.get<any>('sarpras_usulan') || db.get<any>('SARPRAS_USULAN');
      if (Array.isArray(u)) setUsulanList(u);
      const p = db.get<any>('sarpras_pengadaan') || db.get<any>('SARPRAS_PENGADAAN');
      if (Array.isArray(p)) setPengadaanList(p);
      const c = db.get<any>('sarpras_pemeriksaan') || db.get<any>('SARPRAS_PEMERIKSAAN');
      if (Array.isArray(c)) setPemeriksaanList(c);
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
      const clean = String(initialSubTab).toLowerCase().trim();
      if (clean === 'daftar-barang' || clean === 'inventaris' || clean === 'inventaris-barang' || clean === 'kib') {
        setActiveSubTab('daftar-barang');
      } else if (clean === 'denah-ruangan' || clean === 'data-sarpras' || clean === 'denah-interaktif') {
        setActiveSubTab('denah-ruangan');
      } else if (clean === 'mutasi-pinjam' || clean === 'peminjaman' || clean === 'peminjaman-sarpras' || clean === 'pinjam') {
        setActiveSubTab('mutasi-pinjam');
      } else if (clean === 'perawatan-rusak' || clean === 'pemeliharaan' || clean === 'rusak') {
        setActiveSubTab('perawatan-rusak');
      } else if (clean === 'pemeriksaan' || clean === 'pemeriksaan-fasilitas') {
        setActiveSubTab('pemeriksaan-fasilitas');
      } else if (clean === 'usulan' || clean === 'pengadaan' || clean === 'pengadaan-barang' || clean === 'usulan-pengadaan') {
        setActiveSubTab('usulan-pengadaan');
      } else if (clean === 'dashboard') {
        setActiveSubTab('dashboard');
      } else {
        setActiveSubTab(initialSubTab);
      }
    }
  }, [initialSubTab]);

  const persistUsulan = async (next: any[]) => {
    setUsulanList(next);
    db.set('sarpras_usulan', next, { skipPush: true });
    db.set('SARPRAS_USULAN', next, { skipPush: true });
    await autoSyncEngine.pushSpecificTables(['SARPRAS_USULAN'], { forceTruncate: next.length === 0 });
  };

  const persistPengadaan = async (next: any[]) => {
    setPengadaanList(next);
    db.set('sarpras_pengadaan', next, { skipPush: true });
    db.set('SARPRAS_PENGADAAN', next, { skipPush: true });
    await autoSyncEngine.pushSpecificTables(['SARPRAS_PENGADAAN'], { forceTruncate: next.length === 0 });
  };

  const persistPemeriksaan = async (next: any[]) => {
    setPemeriksaanList(next);
    db.set('sarpras_pemeriksaan', next, { skipPush: true });
    db.set('SARPRAS_PEMERIKSAAN', next, { skipPush: true });
    await autoSyncEngine.pushSpecificTables(['SARPRAS_PEMERIKSAAN'], { forceTruncate: next.length === 0 });
  };

  const handleAddUsulan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usulanForm.NamaBarang.trim()) return;
    const jml = Number(usulanForm.Jumlah) || 1;
    const hrg = Number(usulanForm.EstimasiHarga) || 0;
    const row = {
      UsulanID: `USL-${Date.now().toString().slice(-5)}`,
      Tanggal: new Date().toISOString().slice(0, 10),
      Jenis: 'Usulan Kebutuhan',
      NamaBarang: usulanForm.NamaBarang.trim(),
      Kategori: usulanForm.Kategori,
      Jumlah: jml,
      Satuan: 'Unit',
      EstimasiHarga: hrg,
      TotalEstimasi: jml * hrg,
      UnitPengusul: usulanForm.UnitPengusul.trim() || 'Waka Sarpras',
      Prioritas: 'Tinggi',
      AlasanKebutuhan: 'Mendukung kelancaran KBM',
      StatusPersetujuan: 'Menunggu ACC Kepsek',
      DisetujuiOleh: '-',
      CreatedAt: new Date().toISOString()
    };
    const updated = [row, ...usulanList];
    setUsulanForm({ NamaBarang: '', Kategori: 'Elektronik / TIK', Jumlah: '1', EstimasiHarga: '0', UnitPengusul: '' });
    try {
      await persistUsulan(updated);
    } catch (err: any) {
      Swal.fire('Gagal Menyimpan ke Spreadsheet', err?.message || 'Cek koneksi Google Apps Script.', 'error');
    }
  };

  const handleRealisasiPengadaan = async (u: any) => {
    const newPengadaan = {
      PengadaanID: `PGD-${Date.now().toString().slice(-5)}`,
      Tanggal: new Date().toISOString().slice(0, 10),
      UsulanID: u.UsulanID,
      NamaBarang: u.NamaBarang,
      Kategori: u.Kategori,
      Jumlah: u.Jumlah,
      Satuan: u.Satuan || 'Unit',
      HargaSatuan: u.EstimasiHarga || 0,
      TotalBiaya: u.TotalEstimasi || 0,
      SumberDana: 'BOS / Operasional Sekolah',
      Vendor_Toko: 'Rekanan Resmi',
      NoFaktur_PO: `PO-${Date.now().toString().slice(-4)}`,
      StatusPengadaan: 'Selesai Diterima',
      PenanggungJawab: 'Bendahara & Tim Pengadaan',
      CreatedAt: new Date().toISOString()
    };
    const nextPengadaan = [newPengadaan, ...pengadaanList];
    const nextUsulan = usulanList.map(item => item.UsulanID === u.UsulanID ? { ...item, StatusPersetujuan: 'Sudah Diadakan' } : item);
    try {
      await Promise.all([persistPengadaan(nextPengadaan), persistUsulan(nextUsulan)]);
    } catch (err: any) {
      Swal.fire('Gagal Menyimpan ke Spreadsheet', err?.message || 'Cek koneksi Google Apps Script.', 'error');
    }
  };

  const handleAddPemeriksaan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!periksaForm.NamaRuangan.trim()) return;
    const row = {
      PemeriksaanSarprasID: `CHK-${Date.now().toString().slice(-5)}`,
      Tanggal: new Date().toISOString().slice(0, 10),
      RuanganID: '-',
      NamaRuangan: periksaForm.NamaRuangan.trim(),
      BarangID: '-',
      NamaBarang: periksaForm.NamaBarang.trim() || 'Seluruh Fasilitas Ruang',
      KondisiFisik: periksaForm.KondisiFisik,
      Kelayakan: periksaForm.KondisiFisik.includes('Baik') ? 'Layak Pakai' : 'Perlu Perbaikan',
      Pemeriksa: periksaForm.Pemeriksa.trim() || 'Tim Sarpras',
      CatatanTemuan: periksaForm.CatatanTemuan.trim() || 'Tidak ada catatan khusus',
      StatusTindakLanjut: periksaForm.KondisiFisik.includes('Baik') ? 'Selesai' : 'Dijadwalkan Servis',
      CreatedAt: new Date().toISOString()
    };
    const updated = [row, ...pemeriksaanList];
    setPeriksaForm({ NamaRuangan: '', NamaBarang: '', KondisiFisik: 'Baik / Layak', Pemeriksa: '', CatatanTemuan: '' });
    try {
      await persistPemeriksaan(updated);
    } catch (err: any) {
      Swal.fire('Gagal Menyimpan ke Spreadsheet', err?.message || 'Cek koneksi Google Apps Script.', 'error');
    }
  };

  const subTabs = [
    { id: 'dashboard', label: 'Inventaris Dashboard', icon: Package, count: null },
    { id: 'daftar-barang', label: 'Daftar Barang & KIB', icon: Boxes, count: null },
    { id: 'denah-ruangan', label: 'Denah & Ruangan Aset', icon: Building2, count: null },
    { id: 'mutasi-pinjam', label: 'Peminjaman Sarpras', icon: Repeat, count: null },
    { id: 'pemeriksaan-fasilitas', label: `Pemeriksaan Fasilitas (${pemeriksaanList.length})`, icon: ClipboardCheck, count: null },
    { id: 'usulan-pengadaan', label: `Usulan & Pengadaan (${usulanList.length})`, icon: ShoppingCart, count: null },
    { id: 'perawatan-rusak', label: 'Perawatan & Rusak', icon: Wrench, count: null },
  ];

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Title Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center border border-orange-100/80 shadow-2xs flex-shrink-0">
            <Package size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">
              Inventaris & Sarpras
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Pendataan aset barang KIB A-F, denah ruangan, peminjaman, pemeriksaan fasilitas, usulan & pengadaan barang.
            </p>
          </div>
        </div>
      </div>

      {/* Sub-Navigation: Mobile Dropdown Selector & Desktop Pill Tabs */}
      <div className="md:hidden bg-white p-3 rounded-2xl border border-slate-200/80 shadow-xs">
        <CustomDropdown
          id="sarpras-subtab-mobile"
          label="Pilih Sub-Menu Sarpras:"
          value={activeSubTab}
          onChange={(val) => setActiveSubTab(val)}
          options={subTabs.map(tab => ({ value: tab.id, label: tab.label }))}
          placeholder="Pilih Sub-Menu..."
        />
      </div>

      {/* Desktop Tabs */}
      <div className="hidden md:flex items-center gap-2 p-1.5 bg-slate-200/60 rounded-2xl w-fit border border-slate-300/40 overflow-x-auto max-w-full">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition active:scale-95 whitespace-nowrap ${
                isActive
                  ? 'bg-white text-orange-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Icon size={16} className={isActive ? 'text-orange-600' : 'text-slate-400'} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab Contents */}
      {activeSubTab === 'dashboard' && (
        <InventarisDashboardTab onNavigateTab={(tabId) => setActiveSubTab(tabId)} />
      )}

      {activeSubTab === 'daftar-barang' && (
        <DaftarBarangSarprasTab />
      )}

      {activeSubTab === 'denah-ruangan' && (
        <DenahRuanganAsetTab />
      )}

      {activeSubTab === 'mutasi-pinjam' && (
        <MutasiPeminjamanSarprasTab />
      )}

      {activeSubTab === 'pemeriksaan-fasilitas' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
          <div>
            <h2 className="text-base font-black text-slate-900">Checklist Pemeriksaan Berkala Fasilitas & Ruangan</h2>
            <p className="text-xs text-slate-500">Tersinkronisasi dengan Sheet <code className="font-mono font-bold text-orange-700">SARPRAS_PEMERIKSAAN</code>.</p>
          </div>
          <form onSubmit={handleAddPemeriksaan} className="grid grid-cols-1 md:grid-cols-6 gap-3 p-4 bg-orange-50/50 rounded-2xl border border-orange-100 text-xs">
            <input type="text" required placeholder="Nama Ruangan / Area *" value={periksaForm.NamaRuangan} onChange={e => setPeriksaForm({ ...periksaForm, NamaRuangan: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold" />
            <input type="text" placeholder="Fasilitas / Barang" value={periksaForm.NamaBarang} onChange={e => setPeriksaForm({ ...periksaForm, NamaBarang: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl" />
            <select value={periksaForm.KondisiFisik} onChange={e => setPeriksaForm({ ...periksaForm, KondisiFisik: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold">
              <option value="Baik / Layak">Baik / Layak</option>
              <option value="Rusak Ringan">Rusak Ringan</option>
              <option value="Rusak Berat">Rusak Berat</option>
            </select>
            <input type="text" placeholder="Petugas Pemeriksa" value={periksaForm.Pemeriksa} onChange={e => setPeriksaForm({ ...periksaForm, Pemeriksa: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl" />
            <input type="text" placeholder="Temuan / Catatan" value={periksaForm.CatatanTemuan} onChange={e => setPeriksaForm({ ...periksaForm, CatatanTemuan: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl" />
            <button type="submit" className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer">
              <Plus size={14} />
              <span>Catat Inspeksi</span>
            </button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-600 font-extrabold uppercase text-[10px]">
                <tr>
                  <th className="p-3">ID</th>
                  <th className="p-3">Tanggal</th>
                  <th className="p-3">Ruangan / Fasilitas</th>
                  <th className="p-3">Kondisi Fisik</th>
                  <th className="p-3">Pemeriksa</th>
                  <th className="p-3">Catatan Temuan</th>
                  <th className="p-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pemeriksaanList.length === 0 ? (
                  <tr><td colSpan={7} className="p-8 text-center text-slate-400 font-semibold">Belum ada laporan pemeriksaan fasilitas di Sheet SARPRAS_PEMERIKSAAN.</td></tr>
                ) : (
                  pemeriksaanList.map((row: any, idx: number) => (
                    <tr key={row.PemeriksaanSarprasID || idx} className="hover:bg-slate-50">
                      <td className="p-3 font-mono font-bold text-orange-700">{row.PemeriksaanSarprasID}</td>
                      <td className="p-3 font-mono">{row.Tanggal}</td>
                      <td className="p-3 font-bold text-slate-900">{row.NamaRuangan} <span className="font-normal text-slate-500">({row.NamaBarang})</span></td>
                      <td className="p-3"><span className="px-2 py-0.5 rounded bg-orange-50 text-orange-800 font-bold">{row.KondisiFisik}</span></td>
                      <td className="p-3">{row.Pemeriksa}</td>
                      <td className="p-3 text-slate-600">{row.CatatanTemuan}</td>
                      <td className="p-3 text-center">
                        <button onClick={() => {
                          const updated = pemeriksaanList.filter((_: any, i: number) => i !== idx);
                          persistPemeriksaan(updated).catch((err: any) => Swal.fire('Gagal Menghapus', err?.message || 'Error GAS', 'error'));
                        }} className="p-1 text-rose-500 hover:bg-rose-50 rounded"><Trash2 size={13} /></button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === 'usulan-pengadaan' && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-5">
            <div>
              <h2 className="text-base font-black text-slate-900">Usulan Kebutuhan & Pengadaan Barang Baru</h2>
              <p className="text-xs text-slate-500">Tersinkronisasi dengan Sheet <code className="font-mono font-bold text-orange-700">SARPRAS_USULAN</code> & <code className="font-mono font-bold text-orange-700">SARPRAS_PENGADAAN</code>.</p>
            </div>
            <form onSubmit={handleAddUsulan} className="grid grid-cols-1 md:grid-cols-6 gap-3 p-4 bg-orange-50/50 rounded-2xl border border-orange-100 text-xs">
              <input type="text" required placeholder="Nama Barang Diusulkan *" value={usulanForm.NamaBarang} onChange={e => setUsulanForm({ ...usulanForm, NamaBarang: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold" />
              <select value={usulanForm.Kategori} onChange={e => setUsulanForm({ ...usulanForm, Kategori: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold">
                <option value="Elektronik / TIK">Elektronik / TIK</option>
                <option value="Mebel & Kelas">Mebel & Kelas</option>
                <option value="Alat Peraga & Lab">Alat Peraga & Lab</option>
                <option value="ATK & Kebersihan">ATK & Kebersihan</option>
              </select>
              <input type="number" min="1" placeholder="Jumlah" value={usulanForm.Jumlah} onChange={e => setUsulanForm({ ...usulanForm, Jumlah: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl" />
              <input type="number" min="0" placeholder="Estimasi Harga (Rp)" value={usulanForm.EstimasiHarga} onChange={e => setUsulanForm({ ...usulanForm, EstimasiHarga: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl" />
              <input type="text" placeholder="Unit Pengusul" value={usulanForm.UnitPengusul} onChange={e => setUsulanForm({ ...usulanForm, UnitPengusul: e.target.value })} className="px-3 py-2 bg-white border border-slate-200 rounded-xl" />
              <button type="submit" className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                <Plus size={14} />
                <span>Ajukan Usulan</span>
              </button>
            </form>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-slate-600 font-extrabold uppercase text-[10px]">
                  <tr>
                    <th className="p-3">ID Usulan</th>
                    <th className="p-3">Barang</th>
                    <th className="p-3">Jumlah</th>
                    <th className="p-3">Total Estimasi</th>
                    <th className="p-3">Pengusul</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-center">Realisasi Pengadaan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usulanList.length === 0 ? (
                    <tr><td colSpan={7} className="p-6 text-center text-slate-400 font-semibold">Belum ada usulan kebutuhan barang pada Sheet SARPRAS_USULAN.</td></tr>
                  ) : (
                    usulanList.map((u: any, idx: number) => (
                      <tr key={u.UsulanID || idx} className="hover:bg-slate-50">
                        <td className="p-3 font-mono font-bold text-orange-700">{u.UsulanID}</td>
                        <td className="p-3 font-bold text-slate-900">{u.NamaBarang} <span className="text-[10px] font-normal text-slate-500">({u.Kategori})</span></td>
                        <td className="p-3 font-mono">{u.Jumlah} {u.Satuan || 'Unit'}</td>
                        <td className="p-3 font-mono font-bold">Rp {Number(u.TotalEstimasi || 0).toLocaleString('id-ID')}</td>
                        <td className="p-3">{u.UnitPengusul}</td>
                        <td className="p-3"><span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[10px]">{u.StatusPersetujuan}</span></td>
                        <td className="p-3 text-center flex items-center justify-center gap-2">
                          {u.StatusPersetujuan !== 'Sudah Diadakan' && (
                            <button onClick={() => handleRealisasiPengadaan(u)} className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold cursor-pointer">
                              Realisasikan PO
                            </button>
                          )}
                          <button onClick={() => {
                            const updated = usulanList.filter((_: any, i: number) => i !== idx);
                            persistUsulan(updated).catch((err: any) => Swal.fire('Gagal Menghapus', err?.message || 'Error GAS', 'error'));
                          }} className="p-1 text-rose-500 hover:bg-rose-50 rounded"><Trash2 size={13} /></button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <h3 className="text-sm font-black text-slate-900">Riwayat Realisasi Pengadaan Barang (Sheet: SARPRAS_PENGADAAN)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-slate-600 font-extrabold uppercase text-[10px]">
                  <tr>
                    <th className="p-3">ID Pengadaan</th>
                    <th className="p-3">Tanggal</th>
                    <th className="p-3">Barang</th>
                    <th className="p-3">No Faktur / PO</th>
                    <th className="p-3">Total Biaya</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pengadaanList.length === 0 ? (
                    <tr><td colSpan={6} className="p-6 text-center text-slate-400 font-semibold">Belum ada realisasi pengadaan barang pada Sheet SARPRAS_PENGADAAN.</td></tr>
                  ) : (
                    pengadaanList.map((p: any, idx: number) => (
                      <tr key={p.PengadaanID || idx} className="hover:bg-slate-50">
                        <td className="p-3 font-mono font-bold text-emerald-700">{p.PengadaanID}</td>
                        <td className="p-3 font-mono">{p.Tanggal}</td>
                        <td className="p-3 font-bold text-slate-900">{p.NamaBarang} ({p.Jumlah} {p.Satuan})</td>
                        <td className="p-3 font-mono">{p.NoFaktur_PO}</td>
                        <td className="p-3 font-mono font-bold">Rp {Number(p.TotalBiaya || 0).toLocaleString('id-ID')}</td>
                        <td className="p-3"><span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">{p.StatusPengadaan}</span></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'perawatan-rusak' && (
        <PerawatanKondisiRusakTab />
      )}
    </div>
  );
}
