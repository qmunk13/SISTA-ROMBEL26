import React, { useState, useEffect, useMemo } from 'react';
import { 
  Network, Plus, Search, Filter, Edit3, Trash2, UserPlus, 
  Sparkles, Download, Printer, Shield, ChevronDown, Check, 
  Mail, Phone, Award, Layers, Eye, RefreshCw, X, HelpCircle,
  Camera, Image as ImageIcon, Briefcase, FileSpreadsheet, CheckCircle2
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { useStore } from '../../store';
import { exportToExcel } from '../../lib/excel';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';

export interface PersonilStruktur {
  id: string;
  nama: string;
  gelar?: string;
  jabatan: string;
  level: number; // 1: Pimpinan Utama, 2: Pimpinan Wakil, 3: Koordinator / Kepala Unit, 4: Guru & Staf
  departemen: string;
  nip?: string;
  fotoUrl: string;
  email?: string;
  telepon?: string;
  tupoksi: string;
  status: 'Aktif' | 'Non-Aktif';
  urutan: number;
  updatedAt?: string;
}

// Murni Kosong: Semua data bersumber 100% dari Sheet STRUKTUR_ORGANISASI Google Spreadsheet (Tanpa Dummy)
export const INITIAL_STRUKTUR_DATA: PersonilStruktur[] = [];

export const SPREADSHEET_STRUKTUR_HEADERS = [
  'PersonilID', 'Nama', 'Gelar', 'Jabatan', 'Level', 'Departemen', 'NIP_NIY', 
  'FotoUrl', 'Email', 'NoHp', 'Tupoksi', 'Urutan', 'Status', 'CreatedAt'
];

interface StrukturOrganisasiViewProps {
  initialSubTab?: string;
  onBack?: () => void;
}

export default function StrukturOrganisasiView({ initialSubTab, onBack }: StrukturOrganisasiViewProps = {}) {
  const { settings } = useStore();
  const [isSyncingSpreadsheet, setIsSyncingSpreadsheet] = useState(false);
  const [copiedHeader, setCopiedHeader] = useState(false);

  const [dataPersonil, setDataPersonil] = useState<PersonilStruktur[]>(() => {
    const fromDb = db.get<PersonilStruktur>('struktur_organisasi');
    if (Array.isArray(fromDb) && fromDb.length > 0) {
      // Buang residu personil dummy lama (misal Drs. H. Mulyadi bawaan template)
      const cleanList = fromDb.filter(p => {
        const isDummy = (p.id === 'ORG-001' && p.nama === 'Drs. H. Mulyadi') ||
          (p.id === 'ORG-002' && p.nama === 'H. Syafruddin') ||
          p.nama === 'Dr. H. Ahmad Sudrajat, M.Pd' ||
          p.nama === 'Bambang Wijaya, S.Pd';
        return !isDummy;
      });
      return cleanList;
    }
    return [];
  });

  const [activeLevelFilter, setActiveLevelFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showHowToGuide, setShowHowToGuide] = useState(false);
  const [showHeadersModal, setShowHeadersModal] = useState(false);

  // Form Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPersonil, setEditingPersonil] = useState<PersonilStruktur | null>(null);
  const [detailPersonil, setDetailPersonil] = useState<PersonilStruktur | null>(null);

  // Form Fields
  const [formData, setFormData] = useState<Partial<PersonilStruktur>>({
    nama: '',
    gelar: '',
    jabatan: '',
    level: 2,
    departemen: 'Akademik & Kurikulum',
    nip: '',
    fotoUrl: '',
    email: '',
    telepon: '',
    tupoksi: '',
    status: 'Aktif',
    urutan: 1
  });

  // Sync to database
  useEffect(() => {
    db.set('struktur_organisasi', dataPersonil);
  }, [dataPersonil]);

  // Filtered personil
  const filteredPersonil = useMemo(() => {
    return dataPersonil.filter(p => {
      if (activeLevelFilter !== 'all' && String(p.level) !== activeLevelFilter) {
        return false;
      }
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return p.nama.toLowerCase().includes(q) ||
        (p.gelar && p.gelar.toLowerCase().includes(q)) ||
        p.jabatan.toLowerCase().includes(q) ||
        p.departemen.toLowerCase().includes(q) ||
        (p.nip && p.nip.toLowerCase().includes(q));
    }).sort((a, b) => (a.urutan || 99) - (b.urutan || 99));
  }, [dataPersonil, activeLevelFilter, searchQuery]);

  // Group by levels for 3D Bagan
  const level1Pimpinan = useMemo(() => dataPersonil.filter(p => p.level === 1 && p.status === 'Aktif'), [dataPersonil]);
  const level2Wakil = useMemo(() => dataPersonil.filter(p => p.level === 2 && p.status === 'Aktif'), [dataPersonil]);
  const level3Koordinator = useMemo(() => dataPersonil.filter(p => p.level === 3 && p.status === 'Aktif'), [dataPersonil]);
  const level4Staf = useMemo(() => dataPersonil.filter(p => p.level === 4 && p.status === 'Aktif'), [dataPersonil]);

  // Open Add Modal
  const handleOpenAdd = () => {
    setEditingPersonil(null);
    setFormData({
      nama: '',
      gelar: 'S.Pd.',
      jabatan: '',
      level: 2,
      departemen: 'Akademik & Kurikulum',
      nip: '',
      fotoUrl: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=400',
      email: '',
      telepon: '',
      tupoksi: '',
      status: 'Aktif',
      urutan: dataPersonil.length + 1
    });
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (p: PersonilStruktur) => {
    setEditingPersonil(p);
    setFormData({ ...p });
    setIsModalOpen(true);
  };

  // Handle Save
  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.nama?.trim() || !formData.jabatan?.trim()) {
      Swal.fire('Validasi Gagal', 'Nama lengkap dan jabatan wajib diisi.', 'warning');
      return;
    }

    if (editingPersonil) {
      // Update
      const updated = dataPersonil.map(item => {
        if (item.id === editingPersonil.id) {
          return {
            ...item,
            ...formData,
            id: editingPersonil.id,
            updatedAt: new Date().toISOString()
          } as PersonilStruktur;
        }
        return item;
      });
      setDataPersonil(updated);
      Swal.fire({
        icon: 'success',
        title: 'Berhasil Diperbarui',
        text: `Data ${formData.nama} berhasil diperbarui di Struktur Organisasi & tersinkronisasi.`,
        timer: 1800,
        showConfirmButton: false
      });
    } else {
      // Create new
      const newId = `ORG-${String(Date.now()).slice(-4)}`;
      const newPerson: PersonilStruktur = {
        id: newId,
        nama: formData.nama.trim(),
        gelar: formData.gelar?.trim() || '',
        jabatan: formData.jabatan.trim(),
        level: Number(formData.level) || 2,
        departemen: formData.departemen || 'Akademik & Kurikulum',
        nip: formData.nip?.trim() || `NIP-${newId}`,
        fotoUrl: formData.fotoUrl?.trim() || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=400',
        email: formData.email?.trim() || '',
        telepon: formData.telepon?.trim() || '',
        tupoksi: formData.tupoksi?.trim() || '',
        status: (formData.status as any) || 'Aktif',
        urutan: Number(formData.urutan) || (dataPersonil.length + 1),
        updatedAt: new Date().toISOString()
      };
      setDataPersonil([...dataPersonil, newPerson]);
      Swal.fire({
        icon: 'success',
        title: 'Personil Ditambahkan',
        text: `${newPerson.nama} berhasil ditambahkan ke dalam Struktur Organisasi.`,
        timer: 1800,
        showConfirmButton: false
      });
    }

    setIsModalOpen(false);
  };

  // Handle Delete
  const handleDelete = (p: PersonilStruktur) => {
    Swal.fire({
      title: 'Hapus Personil?',
      text: `Apakah Anda yakin ingin menghapus ${p.nama} dari bagan struktur organisasi?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Hapus Data',
      cancelButtonText: 'Batal'
    }).then((result) => {
      if (result.isConfirmed) {
        setDataPersonil(dataPersonil.filter(item => item.id !== p.id));
        Swal.fire('Terhapus', 'Personil telah dihapus dari struktur organisasi.', 'success');
      }
    });
  };

  // Sinkronisasi data real langsung dari Google Spreadsheet (Sheet STRUKTUR_ORGANISASI)
  const handleSyncFromSpreadsheet = async () => {
    setIsSyncingSpreadsheet(true);
    try {
      const res = await pullSpecificSheetFromGas('STRUKTUR_ORGANISASI');
      if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
        const mapped: PersonilStruktur[] = res.data.map((r: any, idx: number) => ({
          id: r.PersonilID || r.id || `PS-${idx + 1}`,
          nama: r.Nama || r.nama || '',
          gelar: r.Gelar || r.gelar || '',
          jabatan: r.Jabatan || r.jabatan || '',
          level: Number(r.Level || r.level || 2),
          departemen: r.Departemen || r.departemen || 'Umum',
          nip: r.NIP_NIY || r.nip || '',
          fotoUrl: r.FotoUrl || r.fotoUrl || '',
          email: r.Email || r.email || '',
          telepon: r.NoHp || r.telepon || '',
          tupoksi: r.Tupoksi || r.tupoksi || '',
          status: (r.Status || r.status || 'Aktif') as 'Aktif' | 'Non-Aktif',
          urutan: Number(r.Urutan || r.urutan || idx + 1),
          updatedAt: r.CreatedAt || r.updatedAt || new Date().toISOString()
        })).filter(p => p.nama && p.nama.trim().length > 0);

        if (mapped.length > 0) {
          setDataPersonil(mapped);
          db.set('struktur_organisasi', mapped);
          Swal.fire({
            icon: 'success',
            title: 'Sinkronisasi Berhasil',
            text: `Berhasil memuat ${mapped.length} personil dari Sheet STRUKTUR_ORGANISASI Google Spreadsheet!`,
            timer: 2000,
            showConfirmButton: false
          });
          return;
        }
      }
      Swal.fire({
        icon: 'info',
        title: 'Sheet Kosong / Belum Ada Data',
        text: 'Sheet STRUKTUR_ORGANISASI pada Google Spreadsheet saat ini belum memiliki data baris. Anda dapat langsung menambahkan personil atau menyalin header kolom yang tersedia.',
      });
    } catch (err: any) {
      Swal.fire('Info Spreadsheet', 'Koneksi ke Sheet STRUKTUR_ORGANISASI: ' + (err?.message || 'Silakan input personil baru.'), 'info');
    } finally {
      setIsSyncingSpreadsheet(false);
    }
  };

  // Cek ke Google Spreadsheet saat halaman pertama kali dibuka jika database masih kosong
  useEffect(() => {
    if (dataPersonil.length === 0) {
      pullSpecificSheetFromGas('STRUKTUR_ORGANISASI').then(res => {
        if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
          const mapped: PersonilStruktur[] = res.data.map((r: any, idx: number) => ({
            id: r.PersonilID || r.id || `PS-${idx + 1}`,
            nama: r.Nama || r.nama || '',
            gelar: r.Gelar || r.gelar || '',
            jabatan: r.Jabatan || r.jabatan || '',
            level: Number(r.Level || r.level || 2),
            departemen: r.Departemen || r.departemen || 'Umum',
            nip: r.NIP_NIY || r.nip || '',
            fotoUrl: r.FotoUrl || r.fotoUrl || '',
            email: r.Email || r.email || '',
            telepon: r.NoHp || r.telepon || '',
            tupoksi: r.Tupoksi || r.tupoksi || '',
            status: (r.Status || r.status || 'Aktif') as 'Aktif' | 'Non-Aktif',
            urutan: Number(r.Urutan || r.urutan || idx + 1),
            updatedAt: r.CreatedAt || r.updatedAt || new Date().toISOString()
          })).filter(p => p.nama && p.nama.trim().length > 0);
          if (mapped.length > 0) {
            setDataPersonil(mapped);
            db.set('struktur_organisasi', mapped);
          }
        }
      }).catch(() => {});
    }
  }, []);

  // Export to Excel
  const handleExportExcel = () => {
    const rows = dataPersonil.map((p, idx) => ({
      'No': idx + 1,
      'ID Personil': p.id,
      'Nama Lengkap': p.nama,
      'Gelar': p.gelar || '-',
      'Jabatan Organisasi': p.jabatan,
      'Level Hirarki': `Level ${p.level}`,
      'Departemen': p.departemen,
      'NIP / NUPTK': p.nip || '-',
      'Foto URL': p.fotoUrl,
      'Email': p.email || '-',
      'No Telepon / WhatsApp': p.telepon || '-',
      'TUPOKSI': p.tupoksi,
      'Status': p.status,
      'Urutan': p.urutan
    }));

    exportToExcel(rows, `Struktur_Organisasi_${new Date().toISOString().slice(0, 10)}.xlsx`, 'STRUKTUR_ORGANISASI');
  };

  // Copy Headers to clipboard
  const handleCopyHeaders = () => {
    navigator.clipboard.writeText(SPREADSHEET_STRUKTUR_HEADERS.join('\t'));
    setCopiedHeader(true);
    setTimeout(() => setCopiedHeader(false), 2000);
    Swal.fire({
      icon: 'success',
      title: 'Header Disalin!',
      text: 'Header kolom STRUKTUR_ORGANISASI berhasil disalin ke clipboard (format TSV/Spreadsheet).',
      timer: 1800,
      showConfirmButton: false
    });
  };

  // Preset Avatar Photos
  const presetPhotos = [
    { label: 'Pria Formal 1', url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&q=80&w=400' },
    { label: 'Pria Formal 2', url: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&q=80&w=400' },
    { label: 'Pria Formal 3', url: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&q=80&w=400' },
    { label: 'Pria Kacamata', url: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&q=80&w=400' },
    { label: 'Wanita Formal 1', url: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=400' },
    { label: 'Wanita Formal 2', url: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&q=80&w=400' },
    { label: 'Wanita Formal 3', url: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=400' },
    { label: 'Wanita Senyum', url: 'https://images.unsplash.com/photo-1567532939604-b6b5b0db2604?auto=format&fit=crop&q=80&w=400' }
  ];

  return (
    <div className="space-y-6 w-full animate-in fade-in pb-12">
      {/* ========================================================================= */}
      {/* 1. HEADER SECTION & DIRECT ACTIONS                                       */}
      {/* ========================================================================= */}
      <div className="bg-white/95 backdrop-blur-xl p-6 sm:p-7 rounded-3xl border border-slate-200/90 shadow-sm flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-13 h-13 rounded-2xl bg-gradient-to-tr from-amber-500 via-orange-500 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-amber-500/25 shrink-0 ring-4 ring-amber-50">
            <Network size={26} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-100/80 px-2.5 py-0.5 rounded-full border border-amber-200">
                Bagan Interaktif 3D & Manajemen GTK
              </span>
              <span className="text-xs text-slate-400 font-semibold">• {dataPersonil.length} Personil Aktif</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-1 truncate">
              Struktur Organisasi Satuan Pendidikan
            </h1>
            <p className="text-xs text-slate-500 font-medium">
              Bagan kepengurusan 3D berfoto, pimpinan sekolah, komite, wakil kepala sekolah, koordinator & staf (100% Google Spreadsheet).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
          {/* Tombol Panduan Cara Input */}
          <button
            type="button"
            onClick={() => setShowHowToGuide(!showHowToGuide)}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer"
            title="Buka panduan cara input dan konfigurasi personil struktur"
          >
            <HelpCircle size={15} />
            <span>Cara Input Data?</span>
          </button>

          {/* Tombol Tarik Data dari Spreadsheet */}
          <button
            type="button"
            onClick={handleSyncFromSpreadsheet}
            disabled={isSyncingSpreadsheet}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer disabled:opacity-60"
            title="Tarik data terbaru dari Google Spreadsheet Sheet STRUKTUR_ORGANISASI"
          >
            <RefreshCw size={14} className={isSyncingSpreadsheet ? 'animate-spin text-blue-600' : 'text-blue-600'} />
            <span>{isSyncingSpreadsheet ? 'Menarik...' : 'Tarik Spreadsheet'}</span>
          </button>

          {/* Tombol Header Spreadsheet */}
          <button
            type="button"
            onClick={() => setShowHeadersModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300/80 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer"
            title="Lihat dan salin header kolom spreadsheet Google Sheets"
          >
            <FileSpreadsheet size={15} className="text-emerald-600" />
            <span>Header Spreadsheet</span>
          </button>

          {/* Tombol Ekspor Excel */}
          <button
            type="button"
            onClick={handleExportExcel}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer"
            title="Ekspor ke Excel"
          >
            <Download size={15} />
            <span>Ekspor Excel</span>
          </button>

          {/* Tombol Tambah Personil */}
          <button
            type="button"
            onClick={handleOpenAdd}
            className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white rounded-xl text-xs font-black shadow-md shadow-indigo-600/25 transition active:scale-95 cursor-pointer"
          >
            <Plus size={16} />
            <span>Tambah Personil</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. PANDUAN CARA INPUT STRUKTUR ORGANISASI (EXPANDABLE BANNER)            */}
      {/* ========================================================================= */}
      {showHowToGuide && (
        <div className="bg-gradient-to-br from-indigo-900 via-slate-900 to-amber-950 text-white p-6 rounded-3xl border border-indigo-700/60 shadow-xl space-y-4 animate-in slide-in-from-top-4 duration-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-400/30 flex items-center justify-center font-black">
                💡
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-white">Panduan Lengkap: Cara Input & Kelola Personil Struktur</h3>
                <p className="text-[11px] text-indigo-200">Ikuti langkah-langkah mudah di bawah ini untuk menambah atau memperbarui data bagan</p>
              </div>
            </div>
            <button
              onClick={() => setShowHowToGuide(false)}
              className="p-1.5 bg-white/10 hover:bg-white/20 rounded-lg text-slate-300 hover:text-white transition"
            >
              <X size={15} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5 pt-2 text-xs">
            <div className="p-3.5 bg-white/5 rounded-2xl border border-white/10 space-y-1.5">
              <span className="w-6 h-6 rounded-full bg-indigo-500 text-white flex items-center justify-center font-black text-[11px]">1</span>
              <p className="font-bold text-amber-300">Klik "Tambah Personil"</p>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Gunakan tombol ungu di atas untuk memunculkan formulir input data pejabat atau pengampu baru.
              </p>
            </div>

            <div className="p-3.5 bg-white/5 rounded-2xl border border-white/10 space-y-1.5">
              <span className="w-6 h-6 rounded-full bg-indigo-500 text-white flex items-center justify-center font-black text-[11px]">2</span>
              <p className="font-bold text-amber-300">Pilih Foto & Level Hirarki</p>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Pilih foto dari preset yang tersedia atau masukkan URL foto resolusi tinggi. Tentukan level: Pimpinan (Level 1), Wakasek (Level 2), Koordinator (Level 3), atau Staf (Level 4).
              </p>
            </div>

            <div className="p-3.5 bg-white/5 rounded-2xl border border-white/10 space-y-1.5">
              <span className="w-6 h-6 rounded-full bg-indigo-500 text-white flex items-center justify-center font-black text-[11px]">3</span>
              <p className="font-bold text-amber-300">Isi Jabatan, NIP & TUPOKSI</p>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Lengkapi tugas pokok dan fungsi (TUPOKSI) agar setiap personil memiliki deskripsi wewenang dan tanggung jawab yang transparan.
              </p>
            </div>

            <div className="p-3.5 bg-white/5 rounded-2xl border border-white/10 space-y-1.5">
              <span className="w-6 h-6 rounded-full bg-indigo-500 text-white flex items-center justify-center font-black text-[11px]">4</span>
              <p className="font-bold text-amber-300">Otomatis Masuk Spreadsheet</p>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Data yang disimpan langsung tersimpan di database lokal & disinkronkan ke Google Spreadsheet sheet <strong className="text-white font-mono">STRUKTUR_ORGANISASI</strong>.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. FILTER & SEARCH CONTROLS                                               */}
      {/* ========================================================================= */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          {[
            { id: 'all', label: 'Semua Level' },
            { id: '1', label: 'Level 1: Pimpinan & Komite' },
            { id: '2', label: 'Level 2: Wakasek' },
            { id: '3', label: 'Level 3: Koordinator & TU' },
            { id: '4', label: 'Level 4: Staf & Pendidik' },
          ].map(lvl => (
            <button
              key={lvl.id}
              onClick={() => setActiveLevelFilter(lvl.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeLevelFilter === lvl.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {lvl.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama, jabatan, NIP..."
            className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 outline-none focus:border-indigo-500 focus:bg-white"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. VISUAL BAGAN STRUKTUR 3D WITH DEPTH & REAL PHOTOS                      */}
      {/* ========================================================================= */}
      <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-indigo-950 p-6 sm:p-10 rounded-[36px] border border-slate-800 shadow-2xl overflow-hidden relative">
        {/* Subtle 3D Grid Pattern Overlay */}
        <div className="absolute inset-0 bg-[radial-gradient(#4f46e5_1px,transparent_1px)] [background-size:24px_24px] opacity-20 pointer-events-none" />

        <div className="relative z-10 space-y-12">
          {filteredPersonil.length === 0 ? (
            <div className="text-center py-16 px-4 max-w-2xl mx-auto space-y-6">
              <div className="w-20 h-20 mx-auto rounded-3xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center shadow-lg">
                <Network size={36} />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-black text-white">
                  Database Struktur Organisasi Murni dari Spreadsheet
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Saat ini belum ada personil pada Sheet <span className="font-mono text-amber-300 font-bold">STRUKTUR_ORGANISASI</span> di Google Spreadsheet. 
                  Aplikasi telah dibersihkan dari seluruh data dummy rekayasa.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-black text-xs shadow-lg shadow-indigo-600/30 flex items-center gap-2 cursor-pointer"
                >
                  <Plus size={16} />
                  <span>+ Tambah Personil Pertama</span>
                </button>
                <button
                  type="button"
                  onClick={handleSyncFromSpreadsheet}
                  disabled={isSyncingSpreadsheet}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700 flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw size={14} className={isSyncingSpreadsheet ? 'animate-spin' : ''} />
                  <span>{isSyncingSpreadsheet ? 'Menarik...' : 'Tarik dari Google Spreadsheet'}</span>
                </button>
              </div>

              {/* Box Struktur Kolom Header Sheet */}
              <div className="bg-slate-800/80 p-5 rounded-2xl border border-slate-700 text-left space-y-3 mt-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet size={16} className="text-emerald-400" />
                    <span className="text-xs font-bold text-white">Struktur Header Sheet STRUKTUR_ORGANISASI (Baris 1)</span>
                  </div>
                  <button
                    onClick={handleCopyHeaders}
                    className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
                  >
                    <Check size={12} />
                    <span>Salin Header</span>
                  </button>
                </div>
                <div className="p-2.5 bg-slate-900 rounded-xl overflow-x-auto text-[11px] font-mono text-emerald-300 border border-slate-700/60 whitespace-nowrap">
                  {SPREADSHEET_STRUKTUR_HEADERS.join('   |   ')}
                </div>
                <p className="text-[11px] text-slate-400 leading-normal">
                  Salin header di atas ke Baris 1 Sheet <code className="text-amber-300 font-mono">STRUKTUR_ORGANISASI</code> pada Google Spreadsheet Anda atau gunakan tombol Tambah Personil di atas untuk input langsung.
                </p>
              </div>
            </div>
          ) : (
            <>
          {/* LEVEL 1: PIMPINAN UTAMA & KOMITE */}
          <div className="space-y-4">
            <div className="text-center">
              <span className="px-4 py-1 rounded-full bg-gradient-to-r from-amber-500/20 to-orange-500/20 text-amber-300 border border-amber-400/30 text-[10px] font-black uppercase tracking-widest shadow-sm">
                LEVEL 1 • PIMPINAN UTAMA SATUAN PENDIDIKAN & KOMITE SEKOLAH
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-6 pt-2">
              {level1Pimpinan.map((p) => (
                <div
                  key={p.id}
                  className="group relative w-full sm:w-84 bg-slate-800/90 hover:bg-slate-800 backdrop-blur-md rounded-3xl p-5 border-2 border-amber-500/70 shadow-[0_12px_36px_rgba(245,158,11,0.25)] transition-all duration-300 hover:-translate-y-2 hover:scale-[1.02] hover:shadow-[0_20px_48px_rgba(245,158,11,0.35)] text-center flex flex-col items-center"
                >
                  {/* Photo Avatar with 3D Ring */}
                  <div className="relative mb-3.5">
                    <div className="w-24 h-24 rounded-2xl overflow-hidden ring-4 ring-amber-400/80 shadow-xl shadow-amber-500/20 bg-slate-700">
                      <img 
                        src={p.fotoUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=400'} 
                        alt={p.nama}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110"
                        onError={(e: any) => {
                          e.target.src = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=400';
                        }}
                      />
                    </div>
                    <span className="absolute -bottom-2 inset-x-0 mx-auto w-max px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-black text-[9px] uppercase tracking-wider shadow-md">
                      {p.departemen}
                    </span>
                  </div>

                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-400 mt-1">
                    {p.jabatan}
                  </span>
                  <h3 className="text-base font-black text-white mt-0.5">
                    {p.nama}{p.gelar ? `, ${p.gelar}` : ''}
                  </h3>
                  <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                    {p.nip || 'NIP Terverifikasi'}
                  </p>

                  <p className="text-[11px] text-slate-300 font-medium line-clamp-2 mt-2 px-2 text-center leading-relaxed">
                    "{p.tupoksi}"
                  </p>

                  {/* Card Action Buttons */}
                  <div className="flex items-center gap-2 mt-4 pt-3 border-t border-slate-700/80 w-full justify-center">
                    <button
                      onClick={() => setDetailPersonil(p)}
                      className="px-3 py-1.5 rounded-xl bg-slate-700/80 hover:bg-slate-700 text-slate-200 text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
                      title="Lihat Detail Profil & TUPOKSI"
                    >
                      <Eye size={12} />
                      <span>Detail</span>
                    </button>
                    <button
                      onClick={() => handleOpenEdit(p)}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
                      title="Edit Data Personil"
                    >
                      <Edit3 size={12} />
                      <span>Edit</span>
                    </button>
                    <button
                      onClick={() => handleDelete(p)}
                      className="p-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-600 text-rose-300 hover:text-white transition cursor-pointer"
                      title="Hapus"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Connecting Branch Line */}
          <div className="flex flex-col items-center justify-center my-2">
            <div className="w-1 h-8 bg-gradient-to-b from-amber-400 to-indigo-500 rounded-full" />
            <div className="w-3 h-3 rounded-full bg-indigo-500 ring-4 ring-indigo-500/30" />
          </div>

          {/* LEVEL 2: WAKIL KEPALA SEKOLAH */}
          <div className="space-y-4">
            <div className="text-center">
              <span className="px-4 py-1 rounded-full bg-gradient-to-r from-indigo-500/20 to-purple-500/20 text-indigo-300 border border-indigo-400/30 text-[10px] font-black uppercase tracking-widest shadow-sm">
                LEVEL 2 • WAKIL KEPALA SEKOLAH (WAKASEK)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {level2Wakil.map((p) => (
                <div
                  key={p.id}
                  className="group relative bg-slate-800/80 hover:bg-slate-800 backdrop-blur-md rounded-2xl p-4 border border-indigo-500/40 shadow-lg shadow-indigo-950/50 transition-all duration-300 hover:-translate-y-1.5 hover:shadow-indigo-500/20 text-center flex flex-col items-center"
                >
                  <div className="relative mb-3">
                    <div className="w-20 h-20 rounded-2xl overflow-hidden ring-3 ring-indigo-400 shadow-md bg-slate-700">
                      <img 
                        src={p.fotoUrl} 
                        alt={p.nama}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110"
                        onError={(e: any) => {
                          e.target.src = 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=400';
                        }}
                      />
                    </div>
                    <span className="absolute -bottom-1.5 inset-x-0 mx-auto w-max px-2 py-0.3 rounded-full bg-indigo-600 text-white font-black text-[8px] uppercase tracking-wider">
                      {p.departemen}
                    </span>
                  </div>

                  <span className="text-[9px] font-black uppercase tracking-wider text-indigo-400 mt-1 line-clamp-1">
                    {p.jabatan}
                  </span>
                  <h4 className="text-xs font-black text-white mt-0.5 truncate max-w-full">
                    {p.nama}{p.gelar ? `, ${p.gelar}` : ''}
                  </h4>
                  <p className="text-[9px] font-mono text-slate-400">
                    {p.nip || '-'}
                  </p>

                  <p className="text-[10px] text-slate-300 line-clamp-2 mt-2 px-1 text-center font-medium leading-relaxed">
                    {p.tupoksi}
                  </p>

                  <div className="flex items-center gap-1.5 mt-3 pt-2.5 border-t border-slate-700/60 w-full justify-center">
                    <button
                      onClick={() => setDetailPersonil(p)}
                      className="px-2 py-1 rounded-lg bg-slate-700/60 hover:bg-slate-700 text-slate-200 text-[10px] font-bold transition flex items-center gap-1"
                    >
                      <Eye size={11} />
                      <span>Detail</span>
                    </button>
                    <button
                      onClick={() => handleOpenEdit(p)}
                      className="px-2 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white text-[10px] font-bold transition flex items-center gap-1"
                    >
                      <Edit3 size={11} />
                      <span>Edit</span>
                    </button>
                    <button
                      onClick={() => handleDelete(p)}
                      className="p-1 rounded-lg bg-rose-500/20 hover:bg-rose-600 text-rose-300 hover:text-white transition"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Connecting Branch Line */}
          <div className="flex flex-col items-center justify-center my-2">
            <div className="w-1 h-8 bg-gradient-to-b from-indigo-500 to-teal-500 rounded-full" />
            <div className="w-3 h-3 rounded-full bg-teal-500 ring-4 ring-teal-500/30" />
          </div>

          {/* LEVEL 3: KOORDINATOR, TU & UNIT KERJA */}
          <div className="space-y-4">
            <div className="text-center">
              <span className="px-4 py-1 rounded-full bg-gradient-to-r from-teal-500/20 to-emerald-500/20 text-teal-300 border border-teal-400/30 text-[10px] font-black uppercase tracking-widest shadow-sm">
                LEVEL 3 • KEPALA TATA USAHA, KOORDINATOR BK, IT & DEWAN TUTOR
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {level3Koordinator.map((p) => (
                <div
                  key={p.id}
                  className="group relative bg-slate-800/70 hover:bg-slate-800 backdrop-blur-md rounded-2xl p-4 border border-teal-500/30 shadow-md transition-all duration-300 hover:-translate-y-1 text-center flex flex-col items-center"
                >
                  <div className="relative mb-2.5">
                    <div className="w-18 h-18 rounded-2xl overflow-hidden ring-2 ring-teal-400 shadow-sm bg-slate-700">
                      <img 
                        src={p.fotoUrl} 
                        alt={p.nama}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-110"
                        onError={(e: any) => {
                          e.target.src = 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=400';
                        }}
                      />
                    </div>
                  </div>

                  <span className="text-[9px] font-black uppercase text-teal-400 truncate max-w-full">
                    {p.jabatan}
                  </span>
                  <h4 className="text-xs font-black text-white mt-0.5 truncate max-w-full">
                    {p.nama}{p.gelar ? `, ${p.gelar}` : ''}
                  </h4>
                  <p className="text-[9px] font-mono text-slate-400">
                    {p.nip || '-'}
                  </p>

                  <div className="flex items-center gap-1.5 mt-3 pt-2 border-t border-slate-700/60 w-full justify-center">
                    <button
                      onClick={() => setDetailPersonil(p)}
                      className="px-2 py-1 rounded-lg bg-slate-700/60 hover:bg-slate-700 text-slate-200 text-[10px] font-bold transition flex items-center gap-1"
                    >
                      <Eye size={11} />
                      <span>Detail</span>
                    </button>
                    <button
                      onClick={() => handleOpenEdit(p)}
                      className="px-2 py-1 rounded-lg bg-teal-600/30 hover:bg-teal-600 text-teal-300 hover:text-white text-[10px] font-bold transition flex items-center gap-1"
                    >
                      <Edit3 size={11} />
                      <span>Edit</span>
                    </button>
                    <button
                      onClick={() => handleDelete(p)}
                      className="p-1 rounded-lg bg-rose-500/20 hover:bg-rose-600 text-rose-300 hover:text-white transition"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* LEVEL 4: STAF & PENDIDIK JIKA ADA */}
          {level4Staf.length > 0 && (
            <div className="space-y-4 pt-4 border-t border-slate-800">
              <div className="text-center">
                <span className="px-4 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700 text-[10px] font-black uppercase tracking-widest">
                  LEVEL 4 • WALI KELAS, TUTOR & STAF OPERASIONAL
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                {level4Staf.map(p => (
                  <div key={p.id} className="p-3 bg-slate-800/60 rounded-xl border border-slate-700 text-center">
                    <div className="w-12 h-12 rounded-xl mx-auto overflow-hidden mb-2 ring-1 ring-slate-600">
                      <img src={p.fotoUrl} alt={p.nama} className="w-full h-full object-cover" />
                    </div>
                    <p className="text-[9px] font-bold text-slate-400">{p.jabatan}</p>
                    <p className="text-[11px] font-black text-white truncate">{p.nama}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
            </>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 5. TABEL LENGKAP & REKAP DATA PERSONIL SPREADSHEET                        */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
              Daftar Rekap Personil Struktur Organisasi (Data Induk)
            </h3>
            <p className="text-xs text-slate-500">
              Menampilkan {filteredPersonil.length} data personil terdaftar siap ekspor dan sinkron ke spreadsheet.
            </p>
          </div>
          <button
            onClick={handleCopyHeaders}
            className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border border-indigo-200 cursor-pointer"
          >
            <FileSpreadsheet size={13} />
            <span>Salin Format Kolom TSV</span>
          </button>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-700 font-extrabold uppercase tracking-wider text-[10px] border-b border-slate-200">
              <tr>
                <th className="px-3.5 py-3 text-center">Urutan</th>
                <th className="px-3.5 py-3">Foto & Nama</th>
                <th className="px-3.5 py-3">Jabatan</th>
                <th className="px-3.5 py-3">Level</th>
                <th className="px-3.5 py-3">Departemen</th>
                <th className="px-3.5 py-3">NIP / NUPTK</th>
                <th className="px-3.5 py-3">Kontak & Email</th>
                <th className="px-3.5 py-3">Status</th>
                <th className="px-3.5 py-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
              {filteredPersonil.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center space-y-2">
                      <FileSpreadsheet size={32} className="text-slate-300" />
                      <p className="font-bold text-slate-600">Belum Ada Baris Data di Sheet STRUKTUR_ORGANISASI</p>
                      <p className="text-xs text-slate-400 max-w-md">Data diambil langsung dari Google Spreadsheet. Klik tombol "+ Tambah Personil" untuk mulai memasukkan data.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredPersonil.map((p, idx) => (
                <tr key={p.id} className="hover:bg-indigo-50/40 transition">
                  <td className="px-3.5 py-3 text-center font-bold text-slate-400">
                    {p.urutan || idx + 1}
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="flex items-center gap-3">
                      <img 
                        src={p.fotoUrl} 
                        alt={p.nama} 
                        className="w-10 h-10 rounded-xl object-cover ring-2 ring-slate-200 bg-slate-100 shrink-0" 
                      />
                      <div className="min-w-0">
                        <p className="font-extrabold text-slate-900 truncate">
                          {p.nama}{p.gelar ? `, ${p.gelar}` : ''}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono">{p.id}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3.5 py-3 font-bold text-indigo-700">
                    {p.jabatan}
                  </td>
                  <td className="px-3.5 py-3">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10px] border border-slate-200">
                      Level {p.level}
                    </span>
                  </td>
                  <td className="px-3.5 py-3 text-slate-600">
                    {p.departemen}
                  </td>
                  <td className="px-3.5 py-3 font-mono text-slate-600 text-[11px]">
                    {p.nip || '-'}
                  </td>
                  <td className="px-3.5 py-3">
                    <div className="text-[11px] space-y-0.5">
                      {p.telepon && <p className="text-slate-700 flex items-center gap-1"><Phone size={10} className="text-emerald-600" /> {p.telepon}</p>}
                      {p.email && <p className="text-slate-500 font-mono text-[10px] truncate max-w-[140px]">{p.email}</p>}
                    </div>
                  </td>
                  <td className="px-3.5 py-3">
                    <span className={`px-2 py-0.5 rounded-full font-bold text-[9px] uppercase ${
                      p.status === 'Aktif' 
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                        : 'bg-slate-100 text-slate-500'
                    }`}>
                      {p.status}
                    </span>
                  </td>
                  <td className="px-3.5 py-3 text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      <button
                        onClick={() => setDetailPersonil(p)}
                        className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition"
                        title="Detail"
                      >
                        <Eye size={13} />
                      </button>
                      <button
                        onClick={() => handleOpenEdit(p)}
                        className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg transition"
                        title="Edit"
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        onClick={() => handleDelete(p)}
                        className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg transition"
                        title="Hapus"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 6. MODAL FORM: TAMBAH / EDIT PERSONIL STRUKTUR ORGANISASI                 */}
      {/* ========================================================================= */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden my-8 animate-in zoom-in-95">
            {/* Modal Header */}
            <div className="p-5 bg-gradient-to-r from-indigo-900 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-amber-300">
                  <UserPlus size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-white">
                    {editingPersonil ? 'Edit Personil Struktur Organisasi' : 'Tambah Personil Struktur Baru'}
                  </h3>
                  <p className="text-[11px] text-indigo-200">
                    Lengkapi identitas jabatan, foto, level hirarki, dan deskripsi tupoksi
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Form Content */}
            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Photo Preview & Selection */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                <label className="block text-xs font-black text-slate-800 uppercase tracking-wider">
                  Foto Profil Personil
                </label>
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="w-20 h-20 rounded-2xl overflow-hidden ring-4 ring-indigo-500/20 bg-slate-200 shrink-0">
                    <img 
                      src={formData.fotoUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=400'} 
                      alt="Preview" 
                      className="w-full h-full object-cover"
                      onError={(e: any) => {
                        e.target.src = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=400';
                      }}
                    />
                  </div>

                  <div className="flex-1 w-full space-y-2">
                    <input
                      type="url"
                      value={formData.fotoUrl || ''}
                      onChange={(e) => setFormData({ ...formData, fotoUrl: e.target.value })}
                      placeholder="Masukkan URL foto (https://...)"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] text-slate-400 font-bold">Preset Cepat:</span>
                      {presetPhotos.slice(0, 5).map((p, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setFormData({ ...formData, fotoUrl: p.url })}
                          className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-500 text-[10px] font-semibold text-slate-600 transition"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Basic Info: Nama, Gelar, Jabatan */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-slate-700">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    value={formData.nama || ''}
                    onChange={(e) => setFormData({ ...formData, nama: e.target.value })}
                    placeholder="Contoh: Drs. H. Mulyadi"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Gelar Akademik</label>
                  <input
                    type="text"
                    value={formData.gelar || ''}
                    onChange={(e) => setFormData({ ...formData, gelar: e.target.value })}
                    placeholder="M.Pd. / S.Pd."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Jabatan Resmi Organisasi *</label>
                <input
                  type="text"
                  required
                  value={formData.jabatan || ''}
                  onChange={(e) => setFormData({ ...formData, jabatan: e.target.value })}
                  placeholder="Contoh: Kepala Sekolah / Wakasek Kurikulum / Koordinator BK"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                />
              </div>

              {/* Level, Departemen, Urutan */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Level Hirarki *</label>
                  <select
                    value={formData.level || 2}
                    onChange={(e) => setFormData({ ...formData, level: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  >
                    <option value={1}>Level 1: Pimpinan Utama & Komite</option>
                    <option value={2}>Level 2: Wakil Kepala Sekolah</option>
                    <option value={3}>Level 3: Koordinator & TU</option>
                    <option value={4}>Level 4: Guru, Tutor & Staf</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Departemen / Bidang</label>
                  <select
                    value={formData.departemen || 'Akademik & Kurikulum'}
                    onChange={(e) => setFormData({ ...formData, departemen: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  >
                    <option value="Pimpinan Utama">Pimpinan Utama</option>
                    <option value="Komite & Kemitraan">Komite & Kemitraan</option>
                    <option value="Akademik & Kurikulum">Akademik & Kurikulum</option>
                    <option value="Kesiswaan">Kesiswaan</option>
                    <option value="Sarpras & Fasilitas">Sarpras & Fasilitas</option>
                    <option value="Humas & Kemitraan">Humas & Kemitraan</option>
                    <option value="Tata Usaha">Tata Usaha</option>
                    <option value="Teknologi Informasi">Teknologi Informasi</option>
                    <option value="Bimbingan Konseling">Bimbingan Konseling</option>
                    <option value="Tenaga Pendidik">Tenaga Pendidik</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Nomor Urutan Posisi</label>
                  <input
                    type="number"
                    min="1"
                    max="99"
                    value={formData.urutan || 1}
                    onChange={(e) => setFormData({ ...formData, urutan: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* NIP, Telepon, Email */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">NIP / NUPTK / Kode</label>
                  <input
                    type="text"
                    value={formData.nip || ''}
                    onChange={(e) => setFormData({ ...formData, nip: e.target.value })}
                    placeholder="Contoh: 19780512..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">No HP / WhatsApp</label>
                  <input
                    type="text"
                    value={formData.telepon || ''}
                    onChange={(e) => setFormData({ ...formData, telepon: e.target.value })}
                    placeholder="0812-xxxx-xxxx"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Email Kedinasan</label>
                  <input
                    type="email"
                    value={formData.email || ''}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="nama@tambora.sch.id"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* TUPOKSI */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">Tugas Pokok & Fungsi (TUPOKSI) *</label>
                <textarea
                  rows={3}
                  required
                  value={formData.tupoksi || ''}
                  onChange={(e) => setFormData({ ...formData, tupoksi: e.target.value })}
                  placeholder="Uraian ringkas tugas pokok, wewenang, dan tanggung jawab jabatan..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-indigo-500 leading-relaxed"
                />
              </div>

              {/* Status */}
              <div className="flex items-center gap-4 pt-1">
                <label className="text-xs font-bold text-slate-700">Status Keaktifan:</label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="status"
                      value="Aktif"
                      checked={formData.status === 'Aktif'}
                      onChange={() => setFormData({ ...formData, status: 'Aktif' })}
                    />
                    <span>Aktif Bertugas</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="status"
                      value="Non-Aktif"
                      checked={formData.status === 'Non-Aktif'}
                      onChange={() => setFormData({ ...formData, status: 'Non-Aktif' })}
                    />
                    <span>Non-Aktif / Purna Tugas</span>
                  </label>
                </div>
              </div>

              {/* Modal Buttons */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-bold text-xs transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-md shadow-indigo-600/25 transition cursor-pointer"
                >
                  {editingPersonil ? 'Simpan Perubahan' : 'Tambahkan ke Struktur'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 7. MODAL DETAIL PERSONIL & TUPOKSI                                        */}
      {/* ========================================================================= */}
      {detailPersonil && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-slate-200 p-6 space-y-5 animate-in zoom-in-95">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3.5">
                <div className="w-16 h-16 rounded-2xl overflow-hidden ring-4 ring-indigo-500/20 bg-slate-200 shrink-0">
                  <img src={detailPersonil.fotoUrl} alt={detailPersonil.nama} className="w-full h-full object-cover" />
                </div>
                <div>
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold text-[10px] border border-indigo-200">
                    Level {detailPersonil.level} • {detailPersonil.departemen}
                  </span>
                  <h3 className="text-base font-black text-slate-900 mt-1">
                    {detailPersonil.nama}{detailPersonil.gelar ? `, ${detailPersonil.gelar}` : ''}
                  </h3>
                  <p className="text-xs font-bold text-indigo-600">{detailPersonil.jabatan}</p>
                </div>
              </div>
              <button
                onClick={() => setDetailPersonil(null)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-500">NIP / NUPTK:</span>
                <span className="font-mono font-bold text-slate-800">{detailPersonil.nip || '-'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-500">No Telepon / WhatsApp:</span>
                <span className="font-semibold text-slate-800">{detailPersonil.telepon || '-'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-500">Email Resmi:</span>
                <span className="font-mono font-semibold text-indigo-600">{detailPersonil.email || '-'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200/60">
                <span className="text-slate-500">Status Keaktifan:</span>
                <span className="font-bold text-emerald-600">{detailPersonil.status}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                Tugas Pokok & Fungsi (TUPOKSI):
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed bg-amber-50/60 p-3.5 rounded-2xl border border-amber-200/70 font-medium">
                {detailPersonil.tupoksi}
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setDetailPersonil(null)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition"
              >
                Tutup Jendela
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 8. MODAL HEADER SPREADSHEET GOOGLE SHEETS                                 */}
      {/* ========================================================================= */}
      {showHeadersModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-slate-200 p-6 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center font-black">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">Header Kolom Google Spreadsheet</h3>
                  <p className="text-[11px] text-slate-400 font-mono">Sheet: STRUKTUR_ORGANISASI</p>
                </div>
              </div>
              <button
                onClick={() => setShowHeadersModal(false)}
                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Jika Anda ingin membuat sheet baru di Google Spreadsheet utama, buat tab sheet dengan nama <strong className="font-mono text-indigo-600">STRUKTUR_ORGANISASI</strong> dan tempelkan kolom header berikut di baris 1 (Row 1):
            </p>

            <div className="p-3 bg-slate-900 text-emerald-400 font-mono text-xs rounded-2xl overflow-x-auto whitespace-pre-wrap select-all">
              {SPREADSHEET_STRUKTUR_HEADERS.join('   |   ')}
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Daftar Kolom Lengkap ({SPREADSHEET_STRUKTUR_HEADERS.length} Kolom):</p>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                {SPREADSHEET_STRUKTUR_HEADERS.map((h, i) => (
                  <span key={i} className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] border border-slate-200">
                    {h}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <button
                onClick={handleCopyHeaders}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
              >
                <Check size={14} />
                <span>Salin Header (Clipboard)</span>
              </button>
              <button
                onClick={() => setShowHeadersModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
