import React, { useState, useEffect, useMemo } from 'react';
import { 
  CalendarDays, Users, Shield, Plus, Trash2,
  Download, Save, X, Search, Filter
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { useStore } from '../../store';

export interface PiketGuruItem {
  id: string;
  hari: string;
  tanggal: string;
  namaGuru: string;
  nip: string;
  areaPiket: string;
  jamMulai: string;
  jamSelesai: string;
  catatanKejadian: string;
  status: 'Bertugas' | 'Izin' | 'Selesai';
}

export interface PiketSiswaItem {
  id: string;
  kelas: string;
  hari: string;
  namaSiswa: string;
  nisn: string;
  tugasPiket: string;
  statusPelaksanaan: 'Tuntas' | 'Belum' | 'Dispensasi';
  nilaiKebersihan: number;
}

export interface BukuTamuGerbangItem {
  id: string;
  tanggal: string;
  jamMasuk: string;
  jamKeluar: string;
  namaTamu: string;
  asalInstansi: string;
  noTelepon: string;
  tujuanKunjungan: string;
  bertemuDengan: string;
  catatanSatpam: string;
  status: 'Di Lokasi' | 'Selesai' | 'Ditolak';
}

export const PIKET_GURU_HEADERS = [
  'ID', 'Hari', 'Tanggal', 'NamaGuru', 'NIP', 'AreaPiket', 'JamMulai', 'JamSelesai', 'CatatanKejadian', 'Status'
];

export const PIKET_SISWA_HEADERS = [
  'ID', 'Kelas', 'Hari', 'NamaSiswa', 'NISN', 'TugasPiket', 'StatusPelaksanaan', 'NilaiKebersihan'
];

export const BUKU_TAMU_GERBANG_HEADERS = [
  'ID', 'Tanggal', 'JamMasuk', 'JamKeluar', 'NamaTamu', 'AsalInstansi', 'NoTelepon', 'TujuanKunjungan', 'BertemuDengan', 'CatatanSatpam', 'Status'
];

// Strictly empty initial lists - NO dummy/mock data
const DEFAULT_PIKET_GURU: PiketGuruItem[] = [];
const DEFAULT_PIKET_SISWA: PiketSiswaItem[] = [];
const DEFAULT_BUKU_TAMU: BukuTamuGerbangItem[] = [];

// Helper to filter out any legacy dummy records from localStorage/cache
const isDummyGuru = (item: any): boolean => {
  if (!item) return true;
  const dummyIds = ['PKG-001', 'PKG-002', 'PKG-003'];
  const dummyNames = ['Siti Rohmah, S.Pd.', 'Bambang Trianto, S.Pd.', 'Ahmad Faisal, S.T.'];
  return dummyIds.includes(item.id) || dummyNames.some(name => String(item.namaGuru || '').includes(name));
};

const isDummySiswa = (item: any): boolean => {
  if (!item) return true;
  const dummyIds = ['PKS-001', 'PKS-002', 'PKS-003'];
  const dummyNames = ['Achmad Fauzi', 'Aisyah Putri', 'Budi Santoso'];
  return dummyIds.includes(item.id) || dummyNames.some(name => String(item.namaSiswa || '').includes(name));
};

const isDummyTamu = (item: any): boolean => {
  if (!item) return true;
  const dummyIds = ['TM-001', 'TM-002'];
  const dummyNames = ['Bapak H. Darmawan', 'Ibu Ratna Kumala'];
  return dummyIds.includes(item.id) || dummyNames.some(name => String(item.namaTamu || '').includes(name));
};

interface JadwalPiketModuleProps {
  initialSubTab?: string;
}

export default function JadwalPiketModule({ initialSubTab = 'piket-guru' }: JadwalPiketModuleProps) {
  const { teachers, students } = useStore();
  const [activeSubTab, setActiveSubTab] = useState(() => {
    if (initialSubTab === 'piket-siswa') return 'piket-siswa';
    if (initialSubTab === 'buku-piket-gerbang') return 'buku-piket-gerbang';
    return 'piket-guru';
  });

  useEffect(() => {
    if (initialSubTab) {
      if (initialSubTab === 'piket-guru' || initialSubTab === 'piket-siswa' || initialSubTab === 'buku-piket-gerbang') {
        setActiveSubTab(initialSubTab);
      }
    }
  }, [initialSubTab]);

  // Data Collections initialized without dummy data, purging any legacy dummy records from cache
  const [piketGuruList, setPiketGuruList] = useState<PiketGuruItem[]>(() => {
    try {
      const fromDb = db.get('piket_guru') || db.get('PIKET_GURU');
      if (Array.isArray(fromDb) && fromDb.length > 0) {
        const clean = fromDb.filter(item => !isDummyGuru(item));
        if (clean.length !== fromDb.length) {
          db.set('piket_guru', clean);
          db.set('PIKET_GURU', clean);
        }
        return clean;
      }
    } catch {}
    return DEFAULT_PIKET_GURU;
  });

  const [piketSiswaList, setPiketSiswaList] = useState<PiketSiswaItem[]>(() => {
    try {
      const fromDb = db.get('piket_siswa') || db.get('PIKET_SISWA');
      if (Array.isArray(fromDb) && fromDb.length > 0) {
        const clean = fromDb.filter(item => !isDummySiswa(item));
        if (clean.length !== fromDb.length) {
          db.set('piket_siswa', clean);
          db.set('PIKET_SISWA', clean);
        }
        return clean;
      }
    } catch {}
    return DEFAULT_PIKET_SISWA;
  });

  const [bukuTamuList, setBukuTamuList] = useState<BukuTamuGerbangItem[]>(() => {
    try {
      const fromDb = db.get('buku_tamu_gerbang') || db.get('BUKU_TAMU_GERBANG');
      if (Array.isArray(fromDb) && fromDb.length > 0) {
        const clean = fromDb.filter(item => !isDummyTamu(item));
        if (clean.length !== fromDb.length) {
          db.set('buku_tamu_gerbang', clean);
          db.set('BUKU_TAMU_GERBANG', clean);
        }
        return clean;
      }
    } catch {}
    return DEFAULT_BUKU_TAMU;
  });

  // Deep purge on mount to guarantee zero lingering dummy items in storage
  useEffect(() => {
    try {
      const checkAndClean = (key: string, isDummyFn: (item: any) => boolean, setter: (items: any[]) => void) => {
        const stored = db.get(key);
        if (Array.isArray(stored)) {
          const cleaned = stored.filter(item => !isDummyFn(item));
          if (cleaned.length !== stored.length) {
            db.set(key, cleaned);
            setter(cleaned);
          }
        }
      };

      checkAndClean('piket_guru', isDummyGuru, setPiketGuruList);
      checkAndClean('PIKET_GURU', isDummyGuru, setPiketGuruList);
      checkAndClean('piket_siswa', isDummySiswa, setPiketSiswaList);
      checkAndClean('PIKET_SISWA', isDummySiswa, setPiketSiswaList);
      checkAndClean('buku_tamu_gerbang', isDummyTamu, setBukuTamuList);
      checkAndClean('BUKU_TAMU_GERBANG', isDummyTamu, setBukuTamuList);
    } catch (e) {
      console.warn('Piket purge error:', e);
    }
  }, []);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterHari, setFilterHari] = useState('Semua');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalType, setModalType] = useState<'guru' | 'siswa' | 'tamu'>('guru');

  // Form Guru Piket
  const [formGuruHari, setFormGuruHari] = useState('Senin');
  const [formGuruTanggal, setFormGuruTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [formGuruNama, setFormGuruNama] = useState('');
  const [formGuruNip, setFormGuruNip] = useState('');
  const [formGuruArea, setFormGuruArea] = useState('Gerbang Utama & Pos Kedatangan');
  const [formGuruJamMulai, setFormGuruJamMulai] = useState('13:00');
  const [formGuruJamSelesai, setFormGuruJamSelesai] = useState('17:00');
  const [formGuruCatatan, setFormGuruCatatan] = useState('');
  const [formGuruStatus, setFormGuruStatus] = useState<PiketGuruItem['status']>('Bertugas');

  // Form Siswa Piket
  const [formSiswaKelas, setFormSiswaKelas] = useState('Kelas 4');
  const [formSiswaHari, setFormSiswaHari] = useState('Senin');
  const [formSiswaNama, setFormSiswaNama] = useState('');
  const [formSiswaNisn, setFormSiswaNisn] = useState('');
  const [formSiswaTugas, setFormSiswaTugas] = useState('Menyapu & Mengepel Ruang Kelas');
  const [formSiswaStatus, setFormSiswaStatus] = useState<PiketSiswaItem['statusPelaksanaan']>('Tuntas');
  const [formSiswaNilai, setFormSiswaNilai] = useState(90);

  // Form Tamu Gerbang
  const [formTamuTanggal, setFormTamuTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [formTamuJamMasuk, setFormTamuJamMasuk] = useState('13:00');
  const [formTamuJamKeluar, setFormTamuJamKeluar] = useState('-');
  const [formTamuNama, setFormTamuNama] = useState('');
  const [formTamuInstansi, setFormTamuInstansi] = useState('');
  const [formTamuTelepon, setFormTamuTelepon] = useState('');
  const [formTamuTujuan, setFormTamuTujuan] = useState('');
  const [formTamuBertemu, setFormTamuBertemu] = useState('');
  const [formTamuCatatan, setFormTamuCatatan] = useState('');
  const [formTamuStatus, setFormTamuStatus] = useState<BukuTamuGerbangItem['status']>('Di Lokasi');

  // Persistence helpers
  const savePiketGuru = (list: PiketGuruItem[]) => {
    setPiketGuruList(list);
    db.set('piket_guru', list);
    db.set('PIKET_GURU', list);
  };

  const savePiketSiswa = (list: PiketSiswaItem[]) => {
    setPiketSiswaList(list);
    db.set('piket_siswa', list);
    db.set('PIKET_SISWA', list);
  };

  const saveBukuTamu = (list: BukuTamuGerbangItem[]) => {
    setBukuTamuList(list);
    db.set('buku_tamu_gerbang', list);
    db.set('BUKU_TAMU_GERBANG', list);
  };

  const openFormModal = (type: 'guru' | 'siswa' | 'tamu') => {
    setModalType(type);
    if (type === 'guru') {
      const firstTeacher = teachers?.[0];
      setFormGuruNama(firstTeacher?.name || '');
      setFormGuruNip(firstTeacher?.nip || '-');
      setFormGuruCatatan('');
      setFormGuruTanggal(new Date().toISOString().slice(0, 10));
    } else if (type === 'siswa') {
      const firstStudent = students?.[0];
      setFormSiswaNama(firstStudent?.name || '');
      setFormSiswaNisn(firstStudent?.nisn || '-');
      setFormSiswaKelas(firstStudent?.kelas || 'Kelas 4');
    } else {
      setFormTamuNama('');
      setFormTamuInstansi('');
      setFormTamuTelepon('');
      setFormTamuTujuan('');
      setFormTamuBertemu('Kepala Sekolah');
      setFormTamuCatatan('');
      setFormTamuJamMasuk(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':'));
    }
    setIsModalOpen(true);
  };

  const handleTeacherSelect = (teacherName: string) => {
    setFormGuruNama(teacherName);
    const found = teachers?.find(t => t.name === teacherName);
    if (found) {
      setFormGuruNip(found.nip || '-');
    }
  };

  const handleStudentSelect = (studentName: string) => {
    setFormSiswaNama(studentName);
    const found = students?.find(s => s.name === studentName);
    if (found) {
      setFormSiswaNisn(found.nisn || '-');
      if (found.kelas) setFormSiswaKelas(found.kelas);
    }
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (modalType === 'guru') {
      if (!formGuruNama.trim()) {
        Swal.fire('Perhatian', 'Nama Guru Piket wajib diisi.', 'warning');
        return;
      }
      const newItem: PiketGuruItem = {
        id: `PKG-${Date.now().toString().slice(-6)}`,
        hari: formGuruHari,
        tanggal: formGuruTanggal,
        namaGuru: formGuruNama.trim(),
        nip: formGuruNip.trim() || '-',
        areaPiket: formGuruArea,
        jamMulai: formGuruJamMulai,
        jamSelesai: formGuruJamSelesai,
        catatanKejadian: formGuruCatatan.trim() || 'Bertugas dengan tertib.',
        status: formGuruStatus
      };
      savePiketGuru([newItem, ...piketGuruList]);
      Swal.fire('Tersimpan!', 'Jadwal & Catatan Piket Guru berhasil ditambahkan.', 'success');
    } else if (modalType === 'siswa') {
      if (!formSiswaNama.trim()) {
        Swal.fire('Perhatian', 'Nama Siswa wajib diisi.', 'warning');
        return;
      }
      const newItem: PiketSiswaItem = {
        id: `PKS-${Date.now().toString().slice(-6)}`,
        kelas: formSiswaKelas,
        hari: formSiswaHari,
        namaSiswa: formSiswaNama.trim(),
        nisn: formSiswaNisn.trim() || '-',
        tugasPiket: formSiswaTugas,
        statusPelaksanaan: formSiswaStatus,
        nilaiKebersihan: Number(formSiswaNilai) || 90
      };
      savePiketSiswa([newItem, ...piketSiswaList]);
      Swal.fire('Tersimpan!', 'Jadwal Piket Kebersihan Siswa berhasil ditambahkan.', 'success');
    } else {
      if (!formTamuNama.trim() || !formTamuTujuan.trim()) {
        Swal.fire('Perhatian', 'Nama Tamu dan Tujuan Kunjungan wajib diisi.', 'warning');
        return;
      }
      const newItem: BukuTamuGerbangItem = {
        id: `TM-${Date.now().toString().slice(-6)}`,
        tanggal: formTamuTanggal,
        jamMasuk: formTamuJamMasuk,
        jamKeluar: formTamuJamKeluar,
        namaTamu: formTamuNama.trim(),
        asalInstansi: formTamuInstansi.trim() || 'Umum / Orang Tua',
        noTelepon: formTamuTelepon.trim() || '-',
        tujuanKunjungan: formTamuTujuan.trim(),
        bertemuDengan: formTamuBertemu.trim() || 'Staf Tata Usaha',
        catatanSatpam: formTamuCatatan.trim() || 'Kunjungan tercatat di buku pos gerbang.',
        status: formTamuStatus
      };
      saveBukuTamu([newItem, ...bukuTamuList]);
      Swal.fire('Tersimpan!', 'Buku Kunjungan Tamu Pos Gerbang berhasil disimpan.', 'success');
    }
    setIsModalOpen(false);
  };

  const handleExportCsv = (type: 'guru' | 'siswa' | 'tamu') => {
    let headers: string[] = [];
    let rows: any[] = [];
    let filename = '';

    if (type === 'guru') {
      headers = PIKET_GURU_HEADERS;
      rows = piketGuruList.map(p => [
        `"${p.id}"`, `"${p.hari}"`, `"${p.tanggal}"`, `"${p.namaGuru}"`, `"${p.nip}"`,
        `"${p.areaPiket}"`, `"${p.jamMulai}"`, `"${p.jamSelesai}"`, `"${p.catatanKejadian.replace(/"/g, '""')}"`, `"${p.status}"`
      ]);
      filename = 'PIKET_GURU';
    } else if (type === 'siswa') {
      headers = PIKET_SISWA_HEADERS;
      rows = piketSiswaList.map(p => [
        `"${p.id}"`, `"${p.kelas}"`, `"${p.hari}"`, `"${p.namaSiswa}"`, `"${p.nisn}"`,
        `"${p.tugasPiket}"`, `"${p.statusPelaksanaan}"`, `"${p.nilaiKebersihan}"`
      ]);
      filename = 'PIKET_SISWA';
    } else {
      headers = BUKU_TAMU_GERBANG_HEADERS;
      rows = bukuTamuList.map(t => [
        `"${t.id}"`, `"${t.tanggal}"`, `"${t.jamMasuk}"`, `"${t.jamKeluar}"`, `"${t.namaTamu}"`,
        `"${t.asalInstansi}"`, `"${t.noTelepon}"`, `"${t.tujuanKunjungan.replace(/"/g, '""')}"`,
        `"${t.bertemuDengan}"`, `"${t.catatanSatpam.replace(/"/g, '""')}"`, `"${t.status}"`
      ]);
      filename = 'BUKU_TAMU_GERBANG';
    }

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${filename}_KTCT_TAMBORA_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    Swal.fire('Terekspor!', `Format Google Spreadsheet untuk Sheet "${filename}" berhasil diunduh.`, 'success');
  };

  // Filtered queries
  const filteredGuru = useMemo(() => {
    return piketGuruList.filter(item => {
      const matchSearch = !searchQuery || 
        item.namaGuru.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.areaPiket.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.catatanKejadian.toLowerCase().includes(searchQuery.toLowerCase());
      const matchHari = filterHari === 'Semua' || item.hari === filterHari;
      return matchSearch && matchHari;
    });
  }, [piketGuruList, searchQuery, filterHari]);

  const filteredSiswa = useMemo(() => {
    return piketSiswaList.filter(item => {
      const matchSearch = !searchQuery || 
        item.namaSiswa.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.kelas.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.tugasPiket.toLowerCase().includes(searchQuery.toLowerCase());
      const matchHari = filterHari === 'Semua' || item.hari === filterHari;
      return matchSearch && matchHari;
    });
  }, [piketSiswaList, searchQuery, filterHari]);

  const filteredTamu = useMemo(() => {
    return bukuTamuList.filter(item => {
      return !searchQuery || 
        item.namaTamu.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.asalInstansi.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.tujuanKunjungan.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.bertemuDengan.toLowerCase().includes(searchQuery.toLowerCase());
    });
  }, [bukuTamuList, searchQuery]);

  return (
    <div className="space-y-6 w-full animate-in fade-in pb-16">
      {/* Module Title Banner */}
      <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white p-6 sm:p-8 rounded-3xl border border-blue-500/30 shadow-xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center shrink-0">
            <CalendarDays size={28} className="text-blue-300" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500/20 text-blue-300 border border-blue-400/30">
                Modul Operasional Harian
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                Database Google Spreadsheet
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black mt-1">
              Jadwal Piket & Buku Tamu Pos Gerbang
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 font-medium">
              Manajemen piket guru, ketertiban kebersihan kelas siswa, dan buku tamu pos keamanan gerbang.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-stretch sm:self-auto">
          <button
            onClick={() => openFormModal(activeSubTab === 'piket-guru' ? 'guru' : activeSubTab === 'piket-siswa' ? 'siswa' : 'tamu')}
            className="flex-1 sm:flex-initial px-4 py-2.5 bg-blue-600 hover:bg-blue-500 active:scale-95 text-white rounded-xl text-xs font-black transition flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 cursor-pointer"
          >
            <Plus size={16} />
            <span>
              {activeSubTab === 'piket-guru' ? '+ Catat Piket Guru' : activeSubTab === 'piket-siswa' ? '+ Regu Piket Siswa' : '+ Catat Tamu Masuk'}
            </span>
          </button>
          <button
            onClick={() => handleExportCsv(activeSubTab === 'piket-guru' ? 'guru' : activeSubTab === 'piket-siswa' ? 'siswa' : 'tamu')}
            className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            title="Ekspor tabel sesuai header resmi Google Spreadsheet"
          >
            <Download size={14} className="text-emerald-400" />
            <span className="hidden sm:inline">Format Sheet</span>
          </button>
        </div>
      </div>

      {/* 3 Dedicated Sub-Menu Tabs */}
      <div className="bg-white p-2 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-1.5 overflow-x-auto scrollbar-none no-print">
        {[
          { id: 'piket-guru', label: '1. Piket Guru Harian', desc: 'Jadwal & Catatan Harian Guru', icon: Shield, count: piketGuruList.length },
          { id: 'piket-siswa', label: '2. Piket Kebersihan Siswa', desc: 'Regu Piket Kelas & Nilai', icon: Users, count: piketSiswaList.length },
          { id: 'buku-piket-gerbang', label: '3. Buku Piket Pos Gerbang', desc: 'Buku Tamu Digital & Satpam', icon: CalendarDays, count: bukuTamuList.length }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id)}
              className={`flex-1 min-w-[200px] flex items-center justify-between p-3 rounded-xl transition cursor-pointer text-left ${
                isActive
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                  : 'bg-transparent text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}>
                  <Icon size={16} />
                </span>
                <div>
                  <h4 className="text-xs font-black leading-tight">{tab.label}</h4>
                  <p className={`text-[10px] ${isActive ? 'text-blue-100' : 'text-slate-400'}`}>{tab.desc}</p>
                </div>
              </div>
              <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
              }`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari data piket atau tamu..."
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500 focus:bg-white transition"
          />
        </div>

        {activeSubTab !== 'buku-piket-gerbang' && (
          <div className="flex items-center gap-2 self-stretch sm:self-auto">
            <Filter size={14} className="text-slate-400 shrink-0" />
            <select
              value={filterHari}
              onChange={(e) => setFilterHari(e.target.value)}
              className="bg-slate-50 border border-slate-200 text-xs rounded-xl px-3 py-2 font-bold text-slate-700 outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="Semua">Semua Hari</option>
              <option value="Senin">Senin</option>
              <option value="Selasa">Selasa</option>
              <option value="Rabu">Rabu</option>
              <option value="Kamis">Kamis</option>
              <option value="Jumat">Jumat</option>
              <option value="Sabtu">Sabtu</option>
              <option value="Minggu">Minggu</option>
            </select>
          </div>
        )}
      </div>

      {/* SUBTAB 1: JADWAL & CATATAN PIKET GURU */}
      {activeSubTab === 'piket-guru' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Shield size={18} className="text-blue-600" />
                <span>Jadwal & Buku Catatan Piket Guru Harian</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tersinkron dengan Sheet: <code className="font-mono font-bold text-blue-600">JADWAL_PIKET</code> (ID, Hari, Tanggal, NamaGuru, NIP, AreaPiket, JamMulai, JamSelesai, CatatanKejadian, Status).
              </p>
            </div>
            <button
              onClick={() => openFormModal('guru')}
              className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
            >
              <Plus size={14} />
              <span>+ Tambah Catatan Guru Piket</span>
            </button>
          </div>

          {filteredGuru.length === 0 ? (
            <div className="py-16 text-center text-slate-400 space-y-3">
              <div className="w-16 h-16 rounded-3xl bg-blue-50 text-blue-500 flex items-center justify-center mx-auto border border-blue-100 shadow-xs">
                <Shield size={32} />
              </div>
              <h4 className="text-sm font-black text-slate-700">Belum Ada Jadwal Piket Guru</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Daftar piket guru masih kosong. Seluruh isian dummy telah dihapus. Klik tombol di bawah untuk menambahkan jadwal tugas piket guru asli.
              </p>
              <button
                onClick={() => openFormModal('guru')}
                className="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
              >
                <Plus size={14} />
                <span>+ Catat Piket Guru Pertama</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 font-black border-b border-slate-200">
                    <th className="p-3 rounded-l-xl">No</th>
                    <th className="p-3">Hari & Tanggal</th>
                    <th className="p-3">Nama Guru Piket</th>
                    <th className="p-3">Area / Pos Piket</th>
                    <th className="p-3 text-center">Waktu Tugas</th>
                    <th className="p-3">Catatan Kejadian / Laporan</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3 rounded-r-xl text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredGuru.map((item, idx) => (
                    <tr key={`piket-guru-${item.id || 'row'}-${idx}`} className="hover:bg-slate-50 transition">
                      <td className="p-3 font-bold text-slate-400">{idx + 1}</td>
                      <td className="p-3">
                        <span className="font-bold text-slate-900 block">{item.hari}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{item.tanggal}</span>
                      </td>
                      <td className="p-3">
                        <span className="font-black text-slate-900 block">{item.namaGuru}</span>
                        <span className="text-[10px] text-slate-400 font-mono">NIP: {item.nip}</span>
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold text-[10px] border border-blue-200">
                          {item.areaPiket}
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono font-bold text-slate-700">
                        {item.jamMulai} - {item.jamSelesai}
                      </td>
                      <td className="p-3 max-w-xs text-slate-600 font-medium">
                        {item.catatanKejadian}
                      </td>
                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          item.status === 'Bertugas' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => {
                            const updated = piketGuruList.filter(p => p.id !== item.id);
                            savePiketGuru(updated);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                          title="Hapus"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: JADWAL PIKET KEBERSIHAN SISWA */}
      {activeSubTab === 'piket-siswa' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Users size={18} className="text-blue-600" />
                <span>Jadwal Piket Kebersihan Kelas Siswa</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tersinkron dengan Sheet: <code className="font-mono font-bold text-blue-600">PIKET_SISWA</code> (ID, Kelas, Hari, NamaSiswa, NISN, TugasPiket, StatusPelaksanaan, NilaiKebersihan).
              </p>
            </div>
            <button
              onClick={() => openFormModal('siswa')}
              className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
            >
              <Plus size={14} />
              <span>+ Input Jadwal Piket Siswa</span>
            </button>
          </div>

          {filteredSiswa.length === 0 ? (
            <div className="py-16 text-center text-slate-400 space-y-3">
              <div className="w-16 h-16 rounded-3xl bg-indigo-50 text-indigo-500 flex items-center justify-center mx-auto border border-indigo-100 shadow-xs">
                <Users size={32} />
              </div>
              <h4 className="text-sm font-black text-slate-700">Belum Ada Jadwal Piket Siswa</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Daftar regu piket kebersihan kelas siswa masih kosong. Seluruh isian dummy telah dihapus. Klik tombol di bawah untuk membuat regu piket kelas siswa.
              </p>
              <button
                onClick={() => openFormModal('siswa')}
                className="mt-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
              >
                <Plus size={14} />
                <span>+ Input Jadwal Piket Siswa</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 font-black border-b border-slate-200">
                    <th className="p-3 rounded-l-xl">No</th>
                    <th className="p-3">Kelas & Rombel</th>
                    <th className="p-3">Hari Bertugas</th>
                    <th className="p-3">Nama Siswa</th>
                    <th className="p-3">Rincian Tugas Kebersihan</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3 text-center">Skor Nilai</th>
                    <th className="p-3 rounded-r-xl text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSiswa.map((item, idx) => (
                    <tr key={`piket-siswa-${item.id || 'row'}-${idx}`} className="hover:bg-slate-50 transition">
                      <td className="p-3 font-bold text-slate-400">{idx + 1}</td>
                      <td className="p-3">
                        <span className="font-black text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200 text-[10px]">
                          {item.kelas}
                        </span>
                      </td>
                      <td className="p-3 font-bold text-slate-800">{item.hari}</td>
                      <td className="p-3">
                        <span className="font-black text-slate-900 block">{item.namaSiswa}</span>
                        <span className="text-[10px] text-slate-400 font-mono">NISN: {item.nisn}</span>
                      </td>
                      <td className="p-3 text-slate-600 font-medium">
                        {item.tugasPiket}
                      </td>
                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          item.statusPelaksanaan === 'Tuntas' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {item.statusPelaksanaan}
                        </span>
                      </td>
                      <td className="p-3 text-center font-mono font-black text-blue-700 text-sm">
                        {item.nilaiKebersihan}
                      </td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => {
                            const updated = piketSiswaList.filter(p => p.id !== item.id);
                            savePiketSiswa(updated);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: BUKU PIKET POS GERBANG & TAMU */}
      {activeSubTab === 'buku-piket-gerbang' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <CalendarDays size={18} className="text-blue-600" />
                <span>Buku Kunjungan Tamu Pos Gerbang Digital</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Tersinkron dengan Sheet: <code className="font-mono font-bold text-blue-600">BUKU_TAMU_GERBANG</code> (ID, Tanggal, JamMasuk, JamKeluar, NamaTamu, AsalInstansi, NoTelepon, TujuanKunjungan, BertemuDengan, CatatanSatpam, Status).
              </p>
            </div>
            <button
              onClick={() => openFormModal('tamu')}
              className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
            >
              <Plus size={14} />
              <span>+ Catat Tamu Baru</span>
            </button>
          </div>

          {filteredTamu.length === 0 ? (
            <div className="py-16 text-center text-slate-400 space-y-3">
              <div className="w-16 h-16 rounded-3xl bg-amber-50 text-amber-500 flex items-center justify-center mx-auto border border-amber-100 shadow-xs">
                <CalendarDays size={32} />
              </div>
              <h4 className="text-sm font-black text-slate-700">Belum Ada Catatan Tamu Pos Gerbang</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Buku kunjungan tamu pos keamanan gerbang masih kosong. Seluruh isian dummy telah dibersihkan. Klik tombol di bawah untuk mencatat tamu yang berkunjung.
              </p>
              <button
                onClick={() => openFormModal('tamu')}
                className="mt-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer inline-flex items-center gap-1.5"
              >
                <Plus size={14} />
                <span>+ Catat Tamu Masuk</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 font-black border-b border-slate-200">
                    <th className="p-3 rounded-l-xl">No</th>
                    <th className="p-3">Tanggal & Jam</th>
                    <th className="p-3">Nama Tamu & Asal Instansi</th>
                    <th className="p-3">Kontak / Telepon</th>
                    <th className="p-3">Tujuan Kunjungan</th>
                    <th className="p-3">Menemui Siapa</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3 rounded-r-xl text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTamu.map((item, idx) => (
                    <tr key={`piket-tamu-${item.id || 'row'}-${idx}`} className="hover:bg-slate-50 transition">
                      <td className="p-3 font-bold text-slate-400">{idx + 1}</td>
                      <td className="p-3">
                        <span className="font-bold text-slate-900 block">{item.tanggal}</span>
                        <span className="text-[10px] text-slate-500 font-mono font-bold">
                          Masuk: {item.jamMasuk} • Keluar: {item.jamKeluar}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className="font-black text-slate-900 block">{item.namaTamu}</span>
                        <span className="text-[10px] text-blue-600 font-bold">{item.asalInstansi}</span>
                      </td>
                      <td className="p-3 font-mono text-slate-600">{item.noTelepon}</td>
                      <td className="p-3 max-w-xs text-slate-700 font-medium">
                        {item.tujuanKunjungan}
                      </td>
                      <td className="p-3 font-bold text-slate-800">
                        {item.bertemuDengan}
                      </td>
                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          item.status === 'Di Lokasi' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => {
                            const updated = bukuTamuList.filter(t => t.id !== item.id);
                            saveBukuTamu(updated);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* INPUT MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-4 border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-black text-slate-900 text-base">
                {modalType === 'guru' ? 'Tambah Jadwal Piket Guru' : modalType === 'siswa' ? 'Input Regu Piket Siswa' : 'Pencatatan Tamu Masuk Pos Gerbang'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="space-y-3.5 text-xs">
              {modalType === 'guru' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Hari Piket</label>
                      <select value={formGuruHari} onChange={(e) => setFormGuruHari(e.target.value)} className="w-full p-2 border rounded-xl bg-white">
                        {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'].map(h => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Tanggal</label>
                      <input type="date" value={formGuruTanggal} onChange={(e) => setFormGuruTanggal(e.target.value)} className="w-full p-2 border rounded-xl" />
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Nama Guru Piket *</label>
                    {teachers && teachers.length > 0 ? (
                      <div className="space-y-1.5">
                        <select
                          value={formGuruNama}
                          onChange={(e) => handleTeacherSelect(e.target.value)}
                          className="w-full p-2 border rounded-xl bg-white font-medium"
                        >
                          <option value="">-- Pilih Guru dari Database --</option>
                          {teachers.map((t, tIdx) => (
                            <option key={`piket-teacher-opt-${t.id || 't'}-${tIdx}`} value={t.name}>
                              {t.name} {t.nip ? `(NIP: ${t.nip})` : ''}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          required
                          value={formGuruNama}
                          onChange={(e) => setFormGuruNama(e.target.value)}
                          placeholder="Atau ketik nama guru..."
                          className="w-full p-2 border rounded-xl"
                        />
                      </div>
                    ) : (
                      <input
                        type="text"
                        required
                        value={formGuruNama}
                        onChange={(e) => setFormGuruNama(e.target.value)}
                        placeholder="Nama lengkap guru piket"
                        className="w-full p-2 border rounded-xl"
                      />
                    )}
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">NIP / NUPTK</label>
                    <input type="text" value={formGuruNip} onChange={(e) => setFormGuruNip(e.target.value)} placeholder="Nomor Induk Pegawai" className="w-full p-2 border rounded-xl" />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Area / Pos Piket</label>
                    <select value={formGuruArea} onChange={(e) => setFormGuruArea(e.target.value)} className="w-full p-2 border rounded-xl bg-white">
                      <option value="Gerbang Utama & Pos Kedatangan">Gerbang Utama & Pos Kedatangan</option>
                      <option value="Lobi Akademik & Ruang Kelas Lt. 2">Lobi Akademik & Ruang Kelas Lt. 2</option>
                      <option value="Area Lapangan & Lab Komputer">Area Lapangan & Lab Komputer</option>
                      <option value="Kantin Sehat & Area Belakang">Kantin Sehat & Area Belakang</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Jam Mulai</label>
                      <input type="text" value={formGuruJamMulai} onChange={(e) => setFormGuruJamMulai(e.target.value)} placeholder="13:00" className="w-full p-2 border rounded-xl" />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Jam Selesai</label>
                      <input type="text" value={formGuruJamSelesai} onChange={(e) => setFormGuruJamSelesai(e.target.value)} placeholder="17:30" className="w-full p-2 border rounded-xl" />
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Catatan / Kejadian Harian</label>
                    <textarea rows={2} value={formGuruCatatan} onChange={(e) => setFormGuruCatatan(e.target.value)} placeholder="Catatan kondisi KBM, keterlambatan, fasilitas..." className="w-full p-2 border rounded-xl" />
                  </div>
                </>
              )}

              {modalType === 'siswa' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Kelas</label>
                      <select value={formSiswaKelas} onChange={(e) => setFormSiswaKelas(e.target.value)} className="w-full p-2 border rounded-xl bg-white">
                        {['Kelas 4', 'Kelas 5', 'Kelas 6', 'Kelas 7', 'Kelas 8', 'Kelas 9', 'Kelas 10', 'Kelas 11', 'Kelas 12'].map(k => <option key={k} value={k}>{k}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Hari</label>
                      <select value={formSiswaHari} onChange={(e) => setFormSiswaHari(e.target.value)} className="w-full p-2 border rounded-xl bg-white">
                        {['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'].map(h => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Nama Siswa *</label>
                    {students && students.length > 0 ? (
                      <div className="space-y-1.5">
                        <select
                          value={formSiswaNama}
                          onChange={(e) => handleStudentSelect(e.target.value)}
                          className="w-full p-2 border rounded-xl bg-white font-medium"
                        >
                          <option value="">-- Pilih Siswa dari Database --</option>
                          {students.map((s, sIdx) => (
                            <option key={`piket-student-opt-${s.id || 's'}-${sIdx}`} value={s.name}>
                              {s.name} {s.kelas ? `(${s.kelas})` : ''}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          required
                          value={formSiswaNama}
                          onChange={(e) => setFormSiswaNama(e.target.value)}
                          placeholder="Atau ketik nama siswa..."
                          className="w-full p-2 border rounded-xl"
                        />
                      </div>
                    ) : (
                      <input
                        type="text"
                        required
                        value={formSiswaNama}
                        onChange={(e) => setFormSiswaNama(e.target.value)}
                        placeholder="Nama lengkap siswa"
                        className="w-full p-2 border rounded-xl"
                      />
                    )}
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">NISN</label>
                    <input type="text" value={formSiswaNisn} onChange={(e) => setFormSiswaNisn(e.target.value)} placeholder="Nomor Induk Siswa Nasional" className="w-full p-2 border rounded-xl" />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Rincian Tugas Piket</label>
                    <input type="text" value={formSiswaTugas} onChange={(e) => setFormSiswaTugas(e.target.value)} placeholder="Menyapu, pel, buang sampah, papan tulis..." className="w-full p-2 border rounded-xl" />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Status</label>
                      <select value={formSiswaStatus} onChange={(e) => setFormSiswaStatus(e.target.value as any)} className="w-full p-2 border rounded-xl bg-white">
                        <option value="Tuntas">Tuntas</option>
                        <option value="Belum">Belum</option>
                        <option value="Dispensasi">Dispensasi</option>
                      </select>
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Skor Kebersihan (1-100)</label>
                      <input type="number" min={50} max={100} value={formSiswaNilai} onChange={(e) => setFormSiswaNilai(Number(e.target.value))} className="w-full p-2 border rounded-xl font-mono" />
                    </div>
                  </div>
                </>
              )}

              {modalType === 'tamu' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Tanggal</label>
                      <input type="date" value={formTamuTanggal} onChange={(e) => setFormTamuTanggal(e.target.value)} className="w-full p-2 border rounded-xl" />
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Jam Masuk</label>
                      <input type="text" value={formTamuJamMasuk} onChange={(e) => setFormTamuJamMasuk(e.target.value)} placeholder="13:30" className="w-full p-2 border rounded-xl" />
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Nama Tamu *</label>
                    <input type="text" required value={formTamuNama} onChange={(e) => setFormTamuNama(e.target.value)} placeholder="Nama lengkap tamu" className="w-full p-2 border rounded-xl" />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Asal Instansi / Hubungan</label>
                    <input type="text" value={formTamuInstansi} onChange={(e) => setFormTamuInstansi(e.target.value)} placeholder="Kelurahan Tambora / Orang Tua Murid / Dinas" className="w-full p-2 border rounded-xl" />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">No. Kontak / WhatsApp</label>
                    <input type="text" value={formTamuTelepon} onChange={(e) => setFormTamuTelepon(e.target.value)} placeholder="0812-xxxx-xxxx" className="w-full p-2 border rounded-xl" />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Tujuan Kunjungan *</label>
                    <input type="text" required value={formTamuTujuan} onChange={(e) => setFormTamuTujuan(e.target.value)} placeholder="Keperluan konsultasi / dinas / antar berkas" className="w-full p-2 border rounded-xl" />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Bertemu Dengan</label>
                    <input type="text" value={formTamuBertemu} onChange={(e) => setFormTamuBertemu(e.target.value)} placeholder="Kepala Sekolah / Staf Tata Usaha" className="w-full p-2 border rounded-xl" />
                  </div>
                </>
              )}

              <div className="flex gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 py-2 bg-slate-100 text-slate-700 rounded-xl font-bold cursor-pointer">
                  Batal
                </button>
                <button type="submit" className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold flex items-center justify-center gap-1 shadow-md cursor-pointer">
                  <Save size={13} />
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
