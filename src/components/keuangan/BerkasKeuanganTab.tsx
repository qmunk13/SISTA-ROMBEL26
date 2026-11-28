import React, { useState, useMemo, useEffect } from 'react';
import {
  FileText, Plus, Search, Filter, Download, ExternalLink, Trash2,
  CheckCircle2, Clock, AlertCircle, FileSpreadsheet, FolderArchive,
  UploadCloud, Tag, Eye, ShieldCheck
} from 'lucide-react';
import { db } from '../../data/db';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';
import Swal from 'sweetalert2';

interface BerkasKeuanganItem {
  id: string;
  nomorBerkas: string;
  namaBerkas: string;
  kategori: 'LPJ_BOS' | 'LPJ_BOP' | 'KWITANSI_MATERAI' | 'BUKTI_TRANSFER' | 'REKENING_KORAN' | 'NOTA_BELANJA' | 'SPJ_KEGIATAN' | 'LAINNYA';
  tahunAnggaran: string;
  tanggalUpload: string;
  diunggahOleh: string;
  fileUrl: string;
  fileSize: string;
  status: 'DRAF' | 'VERIFIKASI' | 'DISETUJUI';
  keterangan: string;
}

export default function BerkasKeuanganTab() {
  const [berkasList, setBerkasList] = useState<BerkasKeuanganItem[]>(() => {
    const saved = db.get('keuangan_berkas') || db.get('BERKAS_KEUANGAN');
    return Array.isArray(saved) ? saved : [];
  });

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active) return;
      const saved = db.get('keuangan_berkas') || db.get('BERKAS_KEUANGAN') || [];
      setBerkasList(Array.isArray(saved) ? saved : []);
    };

    pullSpecificSheetFromGas('BERKAS_KEUANGAN')
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          db.set('keuangan_berkas', res.data, { skipPush: true });
          db.set('BERKAS_KEUANGAN', res.data, { skipPush: true });
          setBerkasList(res.data);
        }
      })
      .catch(() => {});

    window.addEventListener('erp-db-updated', refresh);
    window.addEventListener('erp-db-synced', refresh);
    window.addEventListener('erp-keuangan-cleared', refresh);
    return () => {
      active = false;
      window.removeEventListener('erp-db-updated', refresh);
      window.removeEventListener('erp-db-synced', refresh);
      window.removeEventListener('erp-keuangan-cleared', refresh);
    };
  }, []);

  const [search, setSearch] = useState('');
  const [filterKategori, setFilterKategori] = useState<string>('SEMUA');
  const [filterStatus, setFilterStatus] = useState<string>('SEMUA');
  const [showAddModal, setShowAddModal] = useState(false);

  const [formData, setFormData] = useState({
    nomorBerkas: '',
    namaBerkas: '',
    kategori: 'LPJ_BOS' as BerkasKeuanganItem['kategori'],
    tahunAnggaran: '2026/2027',
    tanggalUpload: new Date().toISOString().slice(0, 10),
    diunggahOleh: 'Bendahara Sekolah',
    fileUrl: '',
    fileSize: '',
    status: 'DRAF' as BerkasKeuanganItem['status'],
    keterangan: ''
  });

  const saveList = (newList: BerkasKeuanganItem[]) => {
    setBerkasList(newList);
    db.set('keuangan_berkas', newList);
    db.set('BERKAS_KEUANGAN', newList, { skipPush: true });
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_berkas' } }));
  };

  const filteredList = useMemo(() => {
    return berkasList.filter(item => {
      const matchSearch =
        (item.namaBerkas || '').toLowerCase().includes(search.toLowerCase()) ||
        (item.nomorBerkas || '').toLowerCase().includes(search.toLowerCase()) ||
        (item.keterangan || '').toLowerCase().includes(search.toLowerCase());
      const matchKategori = filterKategori === 'SEMUA' || item.kategori === filterKategori;
      const matchStatus = filterStatus === 'SEMUA' || item.status === filterStatus;
      return matchSearch && matchKategori && matchStatus;
    });
  }, [berkasList, search, filterKategori, filterStatus]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.namaBerkas.trim()) {
      Swal.fire({ icon: 'warning', title: 'Data Belum Lengkap', text: 'Nama berkas dokumen wajib diisi!' });
      return;
    }

    const nextSeq = String(berkasList.length + 1).padStart(3, '0');
    const newDoc: BerkasKeuanganItem = {
      id: `DOC_BKS_${Date.now()}`,
      nomorBerkas: formData.nomorBerkas.trim() || `DOC/${new Date().getFullYear()}/${nextSeq}`,
      namaBerkas: formData.namaBerkas.trim(),
      kategori: formData.kategori,
      tahunAnggaran: formData.tahunAnggaran,
      tanggalUpload: formData.tanggalUpload,
      diunggahOleh: formData.diunggahOleh,
      fileUrl: formData.fileUrl.trim(),
      fileSize: formData.fileSize || '-',
      status: formData.status,
      keterangan: formData.keterangan.trim()
    };

    saveList([newDoc, ...berkasList]);
    setShowAddModal(false);
    Swal.fire({
      icon: 'success',
      title: 'Berkas Tersimpan',
      text: 'Dokumen keuangan berhasil diarsipkan secara digital.',
      timer: 1800,
      showConfirmButton: false
    });
  };

  const handleDelete = (id: string, nama: string) => {
    Swal.fire({
      title: 'Hapus Berkas?',
      text: `Apakah Anda yakin ingin menghapus arsip "${nama}"?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus'
    }).then(res => {
      if (res.isConfirmed) {
        saveList(berkasList.filter(b => b.id !== id));
        Swal.fire({ icon: 'success', title: 'Terhapus', timer: 1200, showConfirmButton: false });
      }
    });
  };

  const handleUpdateStatus = (id: string, currentStatus: BerkasKeuanganItem['status']) => {
    const nextStatus: BerkasKeuanganItem['status'] = currentStatus === 'DRAF' ? 'VERIFIKASI' : currentStatus === 'VERIFIKASI' ? 'DISETUJUI' : 'DRAF';
    const updated: BerkasKeuanganItem[] = berkasList.map(b => b.id === id ? { ...b, status: nextStatus } : b);
    saveList(updated);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Action */}
      <div className="bg-slate-900 border border-slate-800 text-white rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 relative z-10">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-emerald-500/20 text-emerald-400 rounded-full text-xs font-bold mb-3 border border-emerald-500/30">
              <FolderArchive size={14} />
              <span>Arsip Digital Berkas Keuangan Terpadu</span>
            </div>
            <h2 className="text-2xl font-black tracking-tight">Berkas & LPJ Keuangan Sah</h2>
            <p className="text-sm text-slate-400 mt-1 max-w-xl">
              Pengarsipan dokumen LPJ BOS/BOP, kwitansi bermaterai, bukti transfer bank, nota belanja fisik, dan audit rekening koran sekolah.
            </p>
          </div>
          <button
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 px-5 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-black text-xs shadow-lg shadow-emerald-900/40 transition active:scale-95"
          >
            <Plus size={16} />
            <span>Unggah Berkas Baru</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-slate-900/60 backdrop-blur-md border border-slate-800/80 p-4 rounded-2xl flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Cari nama berkas, nomor dokumen, atau keterangan..."
              className="w-full bg-slate-950/80 border border-slate-800 rounded-xl pl-10 pr-4 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5 text-xs">
            <Filter size={13} className="text-slate-400" />
            <span className="text-slate-400">Kategori:</span>
            <select
              value={filterKategori}
              onChange={e => setFilterKategori(e.target.value)}
              className="bg-transparent text-white focus:outline-none cursor-pointer font-bold"
            >
              <option value="SEMUA" className="bg-slate-900">Semua Kategori</option>
              <option value="LPJ_BOS" className="bg-slate-900">LPJ BOS</option>
              <option value="LPJ_BOP" className="bg-slate-900">LPJ BOP</option>
              <option value="KWITANSI_MATERAI" className="bg-slate-900">Kwitansi Materai</option>
              <option value="BUKTI_TRANSFER" className="bg-slate-900">Bukti Transfer</option>
              <option value="REKENING_KORAN" className="bg-slate-900">Rekening Koran</option>
              <option value="NOTA_BELANJA" className="bg-slate-900">Nota Belanja</option>
              <option value="SPJ_KEGIATAN" className="bg-slate-900">SPJ Kegiatan</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-xl px-3 py-1.5 text-xs">
            <Tag size={13} className="text-slate-400" />
            <span className="text-slate-400">Status:</span>
            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className="bg-transparent text-white focus:outline-none cursor-pointer font-bold"
            >
              <option value="SEMUA" className="bg-slate-900">Semua Status</option>
              <option value="DRAF" className="bg-slate-900">Draf</option>
              <option value="VERIFIKASI" className="bg-slate-900">Verifikasi</option>
              <option value="DISETUJUI" className="bg-slate-900">Disetujui</option>
            </select>
          </div>
        </div>
      </div>

      {/* Document List Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredList.map(item => {
          const isApproved = item.status === 'DISETUJUI';
          const isVerif = item.status === 'VERIFIKASI';

          return (
            <div
              key={item.id}
              className="bg-slate-900/70 border border-slate-800 rounded-2xl p-5 hover:border-slate-700 transition flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center flex-shrink-0">
                      <FileText size={20} />
                    </div>
                    <div>
                      <span className="text-[10px] font-mono font-bold text-slate-400 bg-slate-800/80 px-2 py-0.5 rounded-md border border-slate-700">
                        {item.nomorBerkas}
                      </span>
                      <h4 className="text-sm font-black text-white mt-1 leading-snug line-clamp-2">
                        {item.namaBerkas}
                      </h4>
                    </div>
                  </div>

                  <button
                    onClick={() => handleUpdateStatus(item.id, item.status)}
                    title="Klik untuk mengubah alur verifikasi dokumen"
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-full border transition flex items-center gap-1 ${
                      isApproved
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : isVerif
                        ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    {isApproved ? <CheckCircle2 size={11} /> : isVerif ? <Clock size={11} /> : <AlertCircle size={11} />}
                    <span>{item.status}</span>
                  </button>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed bg-slate-950/60 p-3 rounded-xl border border-slate-800/60">
                  {item.keterangan || 'Tidak ada catatan dokumen khusus.'}
                </p>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 pt-1">
                  <span className="px-2 py-0.5 bg-slate-800 rounded-md border border-slate-700 text-slate-300 font-bold">
                    {item.kategori.replace('_', ' ')}
                  </span>
                  <span>•</span>
                  <span>TA: <strong className="text-white">{item.tahunAnggaran}</strong></span>
                  <span>•</span>
                  <span>Oleh: <strong className="text-slate-300">{item.diunggahOleh}</strong></span>
                  <span>•</span>
                  <span>{item.tanggalUpload}</span>
                  <span>•</span>
                  <span className="font-mono text-slate-500">{item.fileSize}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
                <a
                  href={item.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition"
                >
                  <ExternalLink size={13} className="text-emerald-400" />
                  <span>Buka Berkas Drive</span>
                </a>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleDelete(item.id, item.namaBerkas)}
                    className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                    title="Hapus Arsip Berkas"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filteredList.length === 0 && (
        <div className="bg-slate-900/40 border border-slate-800/60 rounded-3xl p-12 text-center">
          <FolderArchive size={40} className="mx-auto text-slate-600 mb-3" />
          <h4 className="text-base font-bold text-white">Tidak Ada Berkas Ditemukan</h4>
          <p className="text-xs text-slate-400 max-w-sm mx-auto mt-1">
            Gunakan tombol "Unggah Berkas Baru" untuk mengarsipkan dokumen LPJ, kwitansi materai, atau bukti transfer secara tertib.
          </p>
        </div>
      )}

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-800 max-w-lg w-full rounded-3xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <UploadCloud size={18} />
                </div>
                <div>
                  <h3 className="font-black text-white text-base">Unggah Berkas & LPJ Keuangan</h3>
                  <p className="text-[11px] text-slate-400">Arsipkan bukti transaksi sah dan pelaporan</p>
                </div>
              </div>
              <button onClick={() => setShowAddModal(false)} className="text-slate-400 hover:text-white">✕</button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Nama Dokumen / Berkas *</label>
                <input
                  type="text"
                  required
                  value={formData.namaBerkas}
                  onChange={e => setFormData({ ...formData, namaBerkas: e.target.value })}
                  placeholder="Contoh: LPJ BOS Reguler Triwulan II 2026"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1">Nomor Berkas / Surat</label>
                  <input
                    type="text"
                    value={formData.nomorBerkas}
                    onChange={e => setFormData({ ...formData, nomorBerkas: e.target.value })}
                    placeholder="Contoh: BOS/2026/04"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1">Kategori Berkas</label>
                  <select
                    value={formData.kategori}
                    onChange={e => setFormData({ ...formData, kategori: e.target.value as any })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="LPJ_BOS">LPJ BOS</option>
                    <option value="LPJ_BOP">LPJ BOP</option>
                    <option value="KWITANSI_MATERAI">Kwitansi Bermaterai</option>
                    <option value="BUKTI_TRANSFER">Bukti Transfer</option>
                    <option value="REKENING_KORAN">Rekening Koran</option>
                    <option value="NOTA_BELANJA">Nota Belanja</option>
                    <option value="SPJ_KEGIATAN">SPJ Kegiatan</option>
                    <option value="LAINNYA">Lainnya</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1">Tahun Anggaran</label>
                  <input
                    type="text"
                    value={formData.tahunAnggaran}
                    onChange={e => setFormData({ ...formData, tahunAnggaran: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1">Status Pengesahan</label>
                  <select
                    value={formData.status}
                    onChange={e => setFormData({ ...formData, status: e.target.value as any })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="DRAF">DRAF</option>
                    <option value="VERIFIKASI">VERIFIKASI</option>
                    <option value="DISETUJUI">DISETUJUI (Sah)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Link File Dokumen (Google Drive / Cloud)</label>
                <input
                  type="url"
                  value={formData.fileUrl}
                  onChange={e => setFormData({ ...formData, fileUrl: e.target.value })}
                  placeholder="https://drive.google.com/file/d/..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">Catatan / Keterangan</label>
                <textarea
                  rows={2}
                  value={formData.keterangan}
                  onChange={e => setFormData({ ...formData, keterangan: e.target.value })}
                  placeholder="Catatan tambahan kelengkapan dokumen..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-400 hover:text-white rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-black bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl shadow-md transition"
                >
                  Simpan Berkas
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
