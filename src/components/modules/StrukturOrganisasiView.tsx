import React, { useState, useEffect, useMemo } from 'react';
import { 
  Network, Plus, Edit3, Trash2, Printer, Download, Save, X, 
  Upload, User, ShieldCheck, Mail, Phone, Briefcase, Award,
  Sparkles, CheckCircle2, ChevronRight, Eye, RefreshCw, Layers
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { useStore } from '../../store';

export interface PejabatOrganisasi {
  id: string;
  namaPejabat: string;
  gelar?: string;
  jabatan: string;
  levelHierarki: 'Pembina / Komite' | 'Kepala Sekolah' | 'Manajemen & TU' | 'Wakil Kepala Sekolah' | 'Koordinator & Guru';
  nipNuptk?: string;
  fotoUrl?: string;
  noTelepon?: string;
  email?: string;
  tupoksi: string;
  status: 'Aktif' | 'Nonaktif';
}

export const STRUKTUR_ORGANISASI_HEADERS = [
  'ID',
  'NamaPejabat',
  'Gelar',
  'Jabatan',
  'LevelHierarki',
  'NIP_NUPTK',
  'FotoUrl',
  'NoTelepon',
  'Email',
  'Tupoksi',
  'Status'
];

export interface StrukturOrganisasiViewProps {
  initialSubTab?: string;
  onBack?: () => void;
}

export default function StrukturOrganisasiView({ initialSubTab, onBack }: StrukturOrganisasiViewProps = {}) {
  const { settings } = useStore();
  const [organisasiList, setOrganisasiList] = useState<PejabatOrganisasi[]>(() => {
    try {
      const fromDb = db.get('struktur_organisasi') || db.get('STRUKTUR_ORGANISASI');
      if (Array.isArray(fromDb) && fromDb.length > 0) {
        return fromDb;
      }
    } catch {}
    return [];
  });

  const [filterLevel, setFilterLevel] = useState<string>('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPejabat, setSelectedPejabat] = useState<PejabatOrganisasi | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PejabatOrganisasi | null>(null);

  // Subtab reactive listener
  useEffect(() => {
    if (initialSubTab) {
      const clean = String(initialSubTab).toLowerCase().trim();
      if (clean === 'input-pejabat' || clean === 'input' || clean === 'tambah') {
        openAddModal();
      } else if (clean === 'daftar-pejabat' || clean === 'daftar') {
        setFilterLevel('Semua');
        const el = document.getElementById('table-daftar-pejabat');
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      } else if (clean === 'sinkron-gas' || clean === 'sinkron') {
        handleExportSpreadsheetFormat();
      }
    }
  }, [initialSubTab]);

  // Form State
  const [formNama, setFormNama] = useState('');
  const [formGelar, setFormGelar] = useState('');
  const [formJabatan, setFormJabatan] = useState('');
  const [formLevel, setFormLevel] = useState<PejabatOrganisasi['levelHierarki']>('Wakil Kepala Sekolah');
  const [formNip, setFormNip] = useState('');
  const [formFotoUrl, setFormFotoUrl] = useState('');
  const [formTelepon, setFormTelepon] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formTupoksi, setFormTupoksi] = useState('');
  const [formStatus, setFormStatus] = useState<'Aktif' | 'Nonaktif'>('Aktif');

  // Save to DB whenever list changes
  const saveOrganisasiList = (list: PejabatOrganisasi[]) => {
    setOrganisasiList(list);
    db.set('struktur_organisasi', list);
    db.set('STRUKTUR_ORGANISASI', list);
  };

  const openAddModal = () => {
    setEditingItem(null);
    setFormNama('');
    setFormGelar('');
    setFormJabatan('');
    setFormLevel('Wakil Kepala Sekolah');
    setFormNip('');
    setFormFotoUrl('');
    setFormTelepon('');
    setFormEmail('');
    setFormTupoksi('');
    setFormStatus('Aktif');
    setIsModalOpen(true);
  };

  const openEditModal = (pejabat: PejabatOrganisasi, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingItem(pejabat);
    setFormNama(pejabat.namaPejabat);
    setFormGelar(pejabat.gelar || '');
    setFormJabatan(pejabat.jabatan);
    setFormLevel(pejabat.levelHierarki);
    setFormNip(pejabat.nipNuptk || '');
    setFormFotoUrl(pejabat.fotoUrl || '');
    setFormTelepon(pejabat.noTelepon || '');
    setFormEmail(pejabat.email || '');
    setFormTupoksi(pejabat.tupoksi || '');
    setFormStatus(pejabat.status);
    setIsModalOpen(true);
  };

  const handleDeletePejabat = (id: string, nama: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    Swal.fire({
      title: 'Hapus Pejabat?',
      text: `Apakah Anda yakin ingin menghapus "${nama}" dari struktur organisasi?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    }).then((result) => {
      if (result.isConfirmed) {
        const updated = organisasiList.filter(item => item.id !== id);
        saveOrganisasiList(updated);
        Swal.fire('Terhapus!', 'Pejabat berhasil dihapus dari struktur organisasi.', 'success');
      }
    });
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formNama.trim() || !formJabatan.trim()) {
      Swal.fire('Gagal', 'Nama Pejabat dan Jabatan wajib diisi.', 'error');
      return;
    }

    if (editingItem) {
      const updated = organisasiList.map(item => {
        if (item.id === editingItem.id) {
          return {
            ...item,
            namaPejabat: formNama.trim(),
            gelar: formGelar.trim(),
            jabatan: formJabatan.trim(),
            levelHierarki: formLevel,
            nipNuptk: formNip.trim() || '-',
            fotoUrl: formFotoUrl.trim(),
            noTelepon: formTelepon.trim(),
            email: formEmail.trim(),
            tupoksi: formTupoksi.trim(),
            status: formStatus
          };
        }
        return item;
      });
      saveOrganisasiList(updated);
      Swal.fire('Berhasil Disimpan!', 'Informasi pejabat berhasil diperbarui.', 'success');
    } else {
      const newPejabat: PejabatOrganisasi = {
        id: `PEJ-${String(Date.now()).slice(-4)}`,
        namaPejabat: formNama.trim(),
        gelar: formGelar.trim(),
        jabatan: formJabatan.trim(),
        levelHierarki: formLevel,
        nipNuptk: formNip.trim() || '-',
        fotoUrl: formFotoUrl.trim(),
        noTelepon: formTelepon.trim(),
        email: formEmail.trim(),
        tupoksi: formTupoksi.trim(),
        status: formStatus
      };
      saveOrganisasiList([...organisasiList, newPejabat]);
      Swal.fire('Berhasil Ditambahkan!', 'Pejabat baru berhasil ditambahkan ke struktur organisasi.', 'success');
    }

    setIsModalOpen(false);
  };

  const handleExportSpreadsheetFormat = () => {
    const csvContent = [
      STRUKTUR_ORGANISASI_HEADERS.join(','),
      ...organisasiList.map(p => [
        `"${p.id}"`,
        `"${p.namaPejabat}"`,
        `"${p.gelar || ''}"`,
        `"${p.jabatan}"`,
        `"${p.levelHierarki}"`,
        `"${p.nipNuptk || '-'}"`,
        `"${p.fotoUrl || ''}"`,
        `"${p.noTelepon || ''}"`,
        `"${p.email || ''}"`,
        `"${(p.tupoksi || '').replace(/"/g, '""')}"`,
        `"${p.status}"`
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `STRUKTUR_ORGANISASI_KTCT_TAMBORA_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    Swal.fire('Terekspor!', 'File skema spreadsheet STRUKTUR_ORGANISASI berhasil diunduh.', 'success');
  };

  // Group by Hierarchical Levels
  const filteredList = useMemo(() => {
    return organisasiList.filter(p => {
      const matchLevel = filterLevel === 'Semua' || p.levelHierarki === filterLevel;
      const matchSearch = !searchQuery.trim() || 
        p.namaPejabat.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.jabatan.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (p.nipNuptk && p.nipNuptk.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchLevel && matchSearch;
    });
  }, [organisasiList, filterLevel, searchQuery]);

  const pimpinanItems = filteredList.filter(p => p.levelHierarki === 'Pembina / Komite' || p.levelHierarki === 'Kepala Sekolah');
  const manajemenItems = filteredList.filter(p => p.levelHierarki === 'Manajemen & TU');
  const wakasekItems = filteredList.filter(p => p.levelHierarki === 'Wakil Kepala Sekolah');
  const koordinatorItems = filteredList.filter(p => p.levelHierarki === 'Koordinator & Guru');

  return (
    <div className="space-y-6 w-full animate-in fade-in pb-16">
      {/* Header Banner with 3D Visual Glow & Actions */}
      <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 p-6 sm:p-8 rounded-3xl border border-indigo-500/30 shadow-2xl relative overflow-hidden flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 text-white">
        <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-64 h-64 bg-amber-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="flex items-start sm:items-center gap-4 relative z-10">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-3xl bg-gradient-to-tr from-indigo-500 to-purple-600 p-0.5 shadow-xl shadow-indigo-500/30 shrink-0">
            <div className="w-full h-full bg-slate-900 rounded-[22px] flex items-center justify-center">
              <Network size={28} className="text-indigo-400 animate-pulse" />
            </div>
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-0.5 rounded-full text-[10px] font-black tracking-widest uppercase bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                Bagan Interaktif 3D & Foto Resmi
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                Sheet: STRUKTUR_ORGANISASI
              </span>
            </div>
            <h1 className="text-xl sm:text-3xl font-black tracking-tight text-white">
              Struktur Organisasi & Tata Kelola
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl font-medium leading-relaxed">
              Bagan kepengurusan lengkap, profil pejabat, pembagian tugas pokok & fungsi (TUPOKSI), serta integrasi database master spreadsheet.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 relative z-10 self-stretch sm:self-auto">
          {onBack && (
            <button
              onClick={onBack}
              className="px-3.5 py-2.5 bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <span>&larr; Beranda</span>
            </button>
          )}

          <button
            onClick={openAddModal}
            className="flex-1 sm:flex-initial px-4 py-2.5 bg-gradient-to-r from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700 active:scale-95 text-white rounded-xl text-xs font-black transition flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/25 cursor-pointer"
          >
            <Plus size={16} />
            <span>+ Input Pejabat Baru</span>
          </button>

          <button
            onClick={handleExportSpreadsheetFormat}
            className="px-3.5 py-2.5 bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            title="Unduh format tabel resmi STRUKTUR_ORGANISASI untuk Google Spreadsheet"
          >
            <Download size={14} className="text-emerald-400" />
            <span className="hidden sm:inline">Format Sheet</span>
          </button>

          <button
            onClick={() => window.print()}
            className="px-3.5 py-2.5 bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            title="Cetak Bagan Struktur Organisasi Resmi"
          >
            <Printer size={14} className="text-sky-400" />
            <span className="hidden sm:inline">Cetak 3D</span>
          </button>
        </div>
      </div>

      {/* Filter and Control Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
          <span className="text-xs font-extrabold text-slate-400 uppercase tracking-wider shrink-0 pl-1">
            Hierarki:
          </span>
          {['Semua', 'Pembina / Komite', 'Kepala Sekolah', 'Manajemen & TU', 'Wakil Kepala Sekolah', 'Koordinator & Guru'].map((level) => (
            <button
              key={level}
              onClick={() => setFilterLevel(level)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                filterLevel === level
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              {level}
            </button>
          ))}
        </div>

        <div className="w-full sm:w-72">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama pejabat, NIP, atau jabatan..."
            className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition"
          />
        </div>
      </div>

      {/* 3D HIERARCHICAL ORGANIGRAM DISPLAY */}
      <div className="space-y-10">
        {/* LEVEL 1: PIMPINAN (Dewan Pembina / Komite & Kepala Sekolah) */}
        {pimpinanItems.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-xs shadow-amber-500/50" />
              <h2 className="text-xs sm:text-sm font-black text-slate-900 uppercase tracking-wider">
                Eselon I & II: Dewan Pembina & Pimpinan Satuan Pendidikan
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
              {pimpinanItems.map((pejabat, pIdx) => (
                <div
                  key={`pimpinan-${pejabat.id || 'row'}-${pIdx}`}
                  onClick={() => setSelectedPejabat(pejabat)}
                  className="group relative bg-white/90 backdrop-blur-md rounded-3xl p-6 border-2 border-slate-200 hover:border-indigo-500 shadow-lg hover:shadow-2xl hover:-translate-y-1 transition-all duration-300 cursor-pointer overflow-hidden"
                >
                  <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-br from-indigo-500/10 to-purple-500/10 rounded-bl-full pointer-events-none group-hover:scale-110 transition-transform" />

                  <div className="flex items-start gap-4">
                    {/* Photo with 3D Ring */}
                    <div className="relative shrink-0">
                      <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden shadow-md ring-4 ring-indigo-50 group-hover:ring-indigo-200 transition-all bg-slate-100 flex items-center justify-center">
                        {pejabat.fotoUrl ? (
                          <img
                            src={pejabat.fotoUrl}
                            alt={pejabat.namaPejabat}
                            className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <User size={32} className="text-slate-400" />
                        )}
                      </div>
                      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center text-white" title="Status Aktif">
                        <CheckCircle2 size={12} />
                      </span>
                    </div>

                    <div className="space-y-1 min-w-0 flex-1">
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
                        {pejabat.jabatan}
                      </span>
                      <h3 className="text-base sm:text-lg font-black text-slate-900 leading-snug group-hover:text-indigo-600 transition-colors">
                        {pejabat.namaPejabat}
                      </h3>
                      <p className="text-[11px] font-mono text-slate-500">
                        NIP: {pejabat.nipNuptk || '-'}
                      </p>
                      <p className="text-xs text-slate-600 line-clamp-2 pt-1 font-medium">
                        {pejabat.tupoksi}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span className="text-[11px] font-semibold text-indigo-600 flex items-center gap-1">
                      <Eye size={12} /> Klik untuk rincian TUPOKSI
                    </span>
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={(e) => openEditModal(pejabat, e)}
                        className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                        title="Edit Data Pejabat"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        onClick={(e) => handleDeletePejabat(pejabat.id, pejabat.namaPejabat, e)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                        title="Hapus Pejabat"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* LEVEL 2: TATA USAHA & BENDAHARA */}
        {manajemenItems.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs shadow-emerald-500/50" />
              <h2 className="text-xs sm:text-sm font-black text-slate-900 uppercase tracking-wider">
                Eselon III: Tata Usaha & Administrasi Keuangan
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {manajemenItems.map((pejabat, mIdx) => (
                <div
                  key={`manajemen-${pejabat.id || 'row'}-${mIdx}`}
                  onClick={() => setSelectedPejabat(pejabat)}
                  className="group bg-white rounded-3xl p-5 border border-slate-200 hover:border-emerald-500 shadow-md hover:shadow-xl hover:-translate-y-1 transition-all duration-300 cursor-pointer flex flex-col justify-between"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-16 h-16 rounded-2xl overflow-hidden shadow-sm shrink-0 bg-slate-100 ring-2 ring-emerald-50 flex items-center justify-center">
                      {pejabat.fotoUrl ? (
                        <img
                          src={pejabat.fotoUrl}
                          alt={pejabat.namaPejabat}
                          className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform"
                        />
                      ) : (
                        <User size={24} className="text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <span className="inline-block px-2 py-0.2 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {pejabat.jabatan}
                      </span>
                      <h4 className="font-black text-sm text-slate-900 truncate group-hover:text-emerald-700 transition-colors">
                        {pejabat.namaPejabat}
                      </h4>
                      <p className="text-[10px] font-mono text-slate-400">
                        NIP: {pejabat.nipNuptk || '-'}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500 line-clamp-2 mt-3 font-medium">
                    {pejabat.tupoksi}
                  </p>

                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span className="text-[11px] text-emerald-600 font-bold">Rincian & Tupoksi &rarr;</span>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={(e) => openEditModal(pejabat, e)}
                        className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        onClick={(e) => handleDeletePejabat(pejabat.id, pejabat.namaPejabat, e)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* LEVEL 3: WAKIL KEPALA SEKOLAH (Kurikulum, Kesiswaan, Sarpras, Humas) */}
        {wakasekItems.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 shadow-xs shadow-indigo-500/50" />
              <h2 className="text-xs sm:text-sm font-black text-slate-900 uppercase tracking-wider">
                Eselon IV: Wakil Kepala Sekolah & Bidang Manajerial
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {wakasekItems.map((pejabat, wIdx) => (
                <div
                  key={`wakasek-${pejabat.id || 'row'}-${wIdx}`}
                  onClick={() => setSelectedPejabat(pejabat)}
                  className="group bg-white rounded-3xl p-5 border border-slate-200 hover:border-indigo-500 shadow-md hover:shadow-xl hover:-translate-y-1.5 transition-all duration-300 cursor-pointer flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-slate-100 shadow-xs flex items-center justify-center">
                      {pejabat.fotoUrl ? (
                        <img
                          src={pejabat.fotoUrl}
                          alt={pejabat.namaPejabat}
                          className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <User size={40} className="text-slate-300" />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-3">
                        <span className="text-[10px] text-white font-bold flex items-center gap-1">
                          <Eye size={12} /> Buka Profil
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="inline-block px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-100">
                        {pejabat.jabatan}
                      </span>
                      <h4 className="font-black text-sm text-slate-900 leading-snug group-hover:text-indigo-600 transition-colors line-clamp-1">
                        {pejabat.namaPejabat}
                      </h4>
                      <p className="text-[10px] font-mono text-slate-400">
                        NIP: {pejabat.nipNuptk || '-'}
                      </p>
                    </div>

                    <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                      {pejabat.tupoksi}
                    </p>
                  </div>

                  <div className="mt-4 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                    <span className="text-[10px] font-bold text-slate-400">Status: {pejabat.status}</span>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={(e) => openEditModal(pejabat, e)}
                        className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-md transition"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        onClick={(e) => handleDeletePejabat(pejabat.id, pejabat.namaPejabat, e)}
                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* LEVEL 4: KOORDINATOR & GURU */}
        {koordinatorItems.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 rounded-full bg-cyan-500 shadow-xs shadow-cyan-500/50" />
              <h2 className="text-xs sm:text-sm font-black text-slate-900 uppercase tracking-wider">
                Eselon V: Koordinator Layanan, BK & Dewan Pengajar
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {koordinatorItems.map((pejabat, kIdx) => (
                <div
                  key={`koor-${pejabat.id || 'row'}-${kIdx}`}
                  onClick={() => setSelectedPejabat(pejabat)}
                  className="bg-white p-4 rounded-2xl border border-slate-200 hover:border-cyan-500 shadow-xs hover:shadow-md transition cursor-pointer flex items-center gap-3.5"
                >
                  <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 bg-slate-100 flex items-center justify-center">
                    {pejabat.fotoUrl ? (
                      <img
                        src={pejabat.fotoUrl}
                        alt={pejabat.namaPejabat}
                        className="w-full h-full object-cover object-center"
                      />
                    ) : (
                      <User size={22} className="text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[9px] font-bold text-cyan-700 bg-cyan-50 px-2 py-0.2 rounded-md">
                      {pejabat.jabatan}
                    </span>
                    <h4 className="font-black text-xs text-slate-900 truncate mt-0.5">
                      {pejabat.namaPejabat}
                    </h4>
                    <p className="text-[10px] text-slate-400 truncate">
                      NIP: {pejabat.nipNuptk || '-'}
                    </p>
                  </div>
                  <ChevronRight size={16} className="text-slate-300" />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Empty State when no data in Google Sheets */}
      {filteredList.length === 0 && (
        <div className="bg-white rounded-3xl p-10 border border-slate-200 text-center space-y-2 shadow-xs">
          <Network size={32} className="mx-auto text-slate-300" />
          <h3 className="text-sm font-black text-slate-800">Belum Ada Data Struktur Organisasi</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Data pejabat organisasi disinkronkan dari Google Spreadsheet (Sheet STRUKTUR_ORGANISASI) atau dapat ditambahkan secara manual.
          </p>
        </div>
      )}

      {/* DETAIL DRAWER / MODAL */}
      {selectedPejabat && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-6 animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-2xl overflow-hidden shadow-md ring-4 ring-indigo-50 bg-slate-100 shrink-0 flex items-center justify-center">
                  {selectedPejabat.fotoUrl ? (
                    <img
                      src={selectedPejabat.fotoUrl}
                      alt={selectedPejabat.namaPejabat}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User size={30} className="text-slate-400" />
                  )}
                </div>
                <div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {selectedPejabat.jabatan}
                  </span>
                  <h3 className="text-xl font-black text-slate-900 mt-1">
                    {selectedPejabat.namaPejabat}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">
                    NIP/NUPTK: {selectedPejabat.nipNuptk || '-'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedPejabat(null)}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Information Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-0.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Hierarki Tingkat:</span>
                <p className="font-bold text-slate-800">{selectedPejabat.levelHierarki}</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-0.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Status Keaktifan:</span>
                <p className="font-bold text-emerald-700">{selectedPejabat.status}</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-0.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Nomor HP / WhatsApp:</span>
                <p className="font-bold text-slate-800">{selectedPejabat.noTelepon || '-'}</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-0.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Email Resmi:</span>
                <p className="font-bold text-slate-800 truncate">{selectedPejabat.email || '-'}</p>
              </div>
            </div>

            {/* TUPOKSI Section */}
            <div className="space-y-2">
              <h4 className="text-xs font-black uppercase text-slate-900 tracking-wider flex items-center gap-1.5">
                <Award size={14} className="text-indigo-600" />
                <span>Tugas Pokok & Fungsi (TUPOKSI Resmi)</span>
              </h4>
              <div className="p-4 bg-indigo-50/50 rounded-2xl border border-indigo-100 text-xs text-slate-700 leading-relaxed font-medium">
                {selectedPejabat.tupoksi || 'Belum ada rincian tugas pokok dan fungsi.'}
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={() => {
                  const p = selectedPejabat;
                  setSelectedPejabat(null);
                  openEditModal(p);
                }}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5"
              >
                <Edit3 size={14} />
                <span>Edit Informasi Pejabat</span>
              </button>
              <button
                onClick={() => setSelectedPejabat(null)}
                className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL INPUT / EDIT FORM PEJABAT */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-slate-100 space-y-5 animate-in zoom-in-95 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  <Network size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {editingItem ? 'Edit Data Pejabat Organisasi' : 'Input Pejabat Organisasi Baru'}
                  </h3>
                  <p className="text-[11px] text-slate-400">Sinkronisasi langsung ke Google Spreadsheet</p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl transition"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700">Nama Lengkap Pejabat *</label>
                  <input
                    type="text"
                    required
                    value={formNama}
                    onChange={(e) => setFormNama(e.target.value)}
                    placeholder="Contoh: Drs. H. Mulyadi, M.Pd."
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Jabatan / Posisi *</label>
                  <input
                    type="text"
                    required
                    value={formJabatan}
                    onChange={(e) => setFormJabatan(e.target.value)}
                    placeholder="Contoh: Kepala Sekolah / Wakasek"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Level Hierarki *</label>
                  <select
                    value={formLevel}
                    onChange={(e) => setFormLevel(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500 bg-white"
                  >
                    <option value="Pembina / Komite">Eselon I - Pembina / Komite</option>
                    <option value="Kepala Sekolah">Eselon II - Kepala Sekolah</option>
                    <option value="Manajemen & TU">Eselon III - Manajemen & TU</option>
                    <option value="Wakil Kepala Sekolah">Eselon IV - Wakil Kepala Sekolah</option>
                    <option value="Koordinator & Guru">Eselon V - Koordinator & Guru</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">NIP / NUPTK</label>
                  <input
                    type="text"
                    value={formNip}
                    onChange={(e) => setFormNip(e.target.value)}
                    placeholder="19680512 199403 1 004"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Nomor Telepon / WA</label>
                  <input
                    type="text"
                    value={formTelepon}
                    onChange={(e) => setFormTelepon(e.target.value)}
                    placeholder="0812-xxxx-xxxx"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700">Email Resmi</label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="nama.ktct@gmail.com"
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700">URL Foto Profil Pejabat</label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={formFotoUrl}
                      onChange={(e) => setFormFotoUrl(e.target.value)}
                      placeholder="https://... atau direct Google Drive link"
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
                    />
                    {formFotoUrl && (
                      <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-slate-200 bg-slate-100">
                        <img src={formFotoUrl} alt="Preview" className="w-full h-full object-cover" />
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-slate-700">Tugas Pokok & Fungsi (TUPOKSI)</label>
                  <textarea
                    rows={3}
                    value={formTupoksi}
                    onChange={(e) => setFormTupoksi(e.target.value)}
                    placeholder="Rincian wewenang, tanggung jawab, dan tugas pokok jabatan..."
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Status Keaktifan</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl outline-none focus:border-indigo-500 bg-white"
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Nonaktif">Nonaktif</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 shadow-md shadow-indigo-600/30"
                >
                  <Save size={14} />
                  <span>Simpan Data</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
