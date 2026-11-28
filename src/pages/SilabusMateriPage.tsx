import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  FileSpreadsheet, Folder, BookOpen, Search, Filter, Plus, Edit, Trash2, 
  ExternalLink, Download, Upload, CheckCircle2, AlertCircle, RefreshCw, 
  Save, Eye, Link, Link2, Send, HelpCircle, Layers, ArrowRight, Check, X,
  FileText, Calendar, Users, Sparkles, ChevronLeft, ChevronRight, HardDrive
} from 'lucide-react';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import { db } from '../data/db';
import { useStore } from '../store';
import { formatClassLabel, extractGoogleDriveFileId } from '../lib/utils';
import { renameGoogleDriveFile, uploadFileToGAS } from '../lib/api';
import { getStoredGasUrl } from '../utils/gasSync';
import { generateCpAtpListFromKurikulumModul } from '../data/cpAtpData';
import { 
  generateCurriculumDriveCatalog, 
  sanitizeScannedDriveFiles, 
  deriveFileNameFromUrlAndItem 
} from '../utils/curriculumDriveCatalog';
import { GOOGLE_DRIVE_MODUL_FOLDER_ID, GOOGLE_DRIVE_MODUL_FOLDER_URL } from '../data/soalGenerator';

const SilabusBerkasTab = React.lazy(() => import('../components/penugasan/SilabusBerkasTab'));

export interface SilabusItemRow {
  id?: string;
  no: number;
  paket?: string;
  kodePaket: string;
  namaModulLengkap?: string;
  kelas: string;
  tingkatKelas?: string;
  semester: 'Ganjil' | 'Genap' | string;
  mataPelajaran: string;
  sing: string;
  modul: number;
  temaModul: string;
  subKe: number;
  kodeSubTugas: string;
  topikSubTugas: string;
  status: string;
  tenggatWaktuDefault?: string;
  fileUrl?: string;
  FileUrl?: string;
  pdfUrl?: string;
  linkMateri?: string;
  fileName?: string;
  soalTersedia?: boolean;
}

export interface KurikulumModulItem {
  id: string;
  kode: string;
  mataPelajaran: string;
  temaModul: string;
  paket: string;
  modulNo: number;
  subBab: string[];
}

export default function SilabusMateriPage() {
  const { students, settings } = useStore();
  const [activeTab, setActiveTab] = useState<'katalog' | 'berkas' | 'cp-atp'>('katalog');

  // Search & Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [filterPaket, setFilterPaket] = useState<string>('SEMUA');
  const [filterKelas, setFilterKelas] = useState<string>('');
  const [filterSemester, setFilterSemester] = useState<string>('SEMUA');
  const [filterStatus, setFilterStatus] = useState<string>('');

  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);
  const [cpAtpPage, setCpAtpPage] = useState<number>(1);

  // Notifications
  const [syncToast, setSyncToast] = useState<string | null>(null);

  // Silabus & Modul Data
  const [silabusRows, setSilabusRows] = useState<SilabusItemRow[]>(() => {
    const fromDb = db.get('master_silabus');
    return (fromDb && Array.isArray(fromDb)) ? fromDb : [];
  });

  const [kurikulumModulList, setKurikulumModulList] = useState<KurikulumModulItem[]>(() => {
    const fromDb = db.get('kurikulum_modul');
    return (fromDb && Array.isArray(fromDb)) ? fromDb : [];
  });

  // Modals
  const [quickLinkPdfModal, setQuickLinkPdfModal] = useState<SilabusItemRow | null>(null);
  const [quickPdfUrl, setQuickPdfUrl] = useState<string>('');
  const [quickPdfName, setQuickPdfName] = useState<string>('');
  const [renamePhysicalFileOnDrive, setRenamePhysicalFileOnDrive] = useState<boolean>(true);
  const [showBulkLinkPdfModal, setShowBulkLinkPdfModal] = useState(false);
  const [selectedSilabusKeys, setSelectedSilabusKeys] = useState<string[]>([]);
  const [bulkLinkPdfUrl, setBulkLinkPdfUrl] = useState('');
  const [bulkLinkPdfSource, setBulkLinkPdfSource] = useState<'URL' | 'UPLOAD'>('URL');
  const [assignSilabusModal, setAssignSilabusModal] = useState<SilabusItemRow | null>(null);
  const [silabusModalMode, setSilabusModalMode] = useState<'add' | 'edit' | null>(null);
  const [selectedSilabusItem, setSelectedSilabusItem] = useState<SilabusItemRow | null>(null);

  // Silabus Form State
  const [silabusForm, setSilabusForm] = useState<SilabusItemRow>({
    no: 1,
    kelas: '4',
    semester: 'Ganjil',
    mataPelajaran: '',
    sing: '',
    modul: 1,
    subKe: 1,
    temaModul: '',
    kodePaket: 'MOD-A4',
    kodeSubTugas: '',
    topikSubTugas: '',
    status: 'Tersedia'
  });

  // Assign Form State
  const [assignForm, setAssignForm] = useState({
    targetKelas: '4',
    judul: '',
    kategori: 'Kuis & Modul Pembelajaran',
    tenggat: '',
    deskripsi: '',
    isAutoGrading: true
  });

  // Listen to DB updates
  useEffect(() => {
    const handleDbChange = () => {
      const fromDb = db.get('master_silabus');
      if (fromDb && Array.isArray(fromDb)) {
        setSilabusRows(fromDb);
      }
      const modulDb = db.get('kurikulum_modul');
      if (modulDb && Array.isArray(modulDb)) {
        setKurikulumModulList(modulDb);
      }
    };
    window.addEventListener('erp-db-updated', handleDbChange);
    window.addEventListener('storage', handleDbChange);
    return () => {
      window.removeEventListener('erp-db-updated', handleDbChange);
      window.removeEventListener('storage', handleDbChange);
    };
  }, []);

  // Filtered Silabus Rows
  const filteredSilabus = useMemo(() => {
    return silabusRows.filter((r) => {
      const q = String(searchTerm || '').toLowerCase();
      const matchQ = !searchTerm ||
        String(r.mataPelajaran || '').toLowerCase().includes(q) ||
        String(r.temaModul || '').toLowerCase().includes(q) ||
        String(r.topikSubTugas || '').toLowerCase().includes(q) ||
        String(r.kodeSubTugas || '').toLowerCase().includes(q);

      const rKelasStr = String(r.kelas || '').replace(/\D/g, '');
      const filterKelasDigit = filterKelas.replace(/\D/g, '');
      const matchK = !filterKelas || (filterKelasDigit ? rKelasStr === filterKelasDigit : r.kelas === filterKelas);

      const matchP = filterPaket === 'SEMUA' || (r.paket || (['4','5','6'].includes(rKelasStr) ? 'A' : ['7','8','9'].includes(rKelasStr) ? 'B' : 'C')) === filterPaket;
      const matchS = filterSemester === 'SEMUA' || r.semester === filterSemester;

      let matchStat = true;
      if (filterStatus === 'ADA_PDF') {
        matchStat = !!(r.fileUrl || r.FileUrl || r.pdfUrl || r.linkMateri);
      } else if (filterStatus === 'BELUM_PDF') {
        matchStat = !(r.fileUrl || r.FileUrl || r.pdfUrl || r.linkMateri);
      }

      return matchQ && matchK && matchP && matchS && matchStat;
    });
  }, [silabusRows, searchTerm, filterPaket, filterKelas, filterSemester, filterStatus]);

  // Paginated Silabus
  const totalPages = Math.ceil(filteredSilabus.length / pageSize) || 1;
  const paginatedSilabus = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredSilabus.slice(start, start + pageSize);
  }, [filteredSilabus, currentPage, pageSize]);

  // Quick stats
  const stats = useMemo(() => {
    const total = silabusRows.length;
    const adaPdf = silabusRows.filter(r => !!(r.fileUrl || r.FileUrl || r.pdfUrl || r.linkMateri)).length;
    const paketA = silabusRows.filter(r => ['4', '5', '6'].includes(String(r.kelas).replace(/\D/g, ''))).length;
    const paketB = silabusRows.filter(r => ['7', '8', '9'].includes(String(r.kelas).replace(/\D/g, ''))).length;
    const paketC = silabusRows.filter(r => ['10', '11', '12'].includes(String(r.kelas).replace(/\D/g, ''))).length;
    return { total, adaPdf, belumPdf: total - adaPdf, paketA, paketB, paketC };
  }, [silabusRows]);

  // Handle Save Quick Link PDF
  const handleSaveQuickLinkPdf = async () => {
    if (!quickLinkPdfModal || !quickPdfUrl.trim()) return;

    try {
      const updatedRows = silabusRows.map(r => {
        if (r.no === quickLinkPdfModal.no || r.kodeSubTugas === quickLinkPdfModal.kodeSubTugas) {
          return {
            ...r,
            fileUrl: quickPdfUrl.trim(),
            FileUrl: quickPdfUrl.trim(),
            pdfUrl: quickPdfUrl.trim(),
            linkMateri: quickPdfUrl.trim(),
            fileName: quickPdfName.trim() || undefined
          };
        }
        return r;
      });

      setSilabusRows(updatedRows);
      db.set('master_silabus', updatedRows);

      // Optionally rename physical Google Drive file
      const driveFileId = extractGoogleDriveFileId(quickPdfUrl);
      if (driveFileId && renamePhysicalFileOnDrive && quickPdfName.trim()) {
        try {
          const gasUrl = getStoredGasUrl();
          if (gasUrl) {
            await renameGoogleDriveFile(gasUrl, driveFileId, quickPdfName.trim());
          }
        } catch (err) {
          console.warn('Rename drive file warning:', err);
        }
      }

      setQuickLinkPdfModal(null);
      setSyncToast('Link berkas modul silabus berhasil disimpan!');
      setTimeout(() => setSyncToast(null), 3000);
    } catch (err: any) {
      alert('Gagal menyimpan link berkas: ' + (err?.message || err));
    }
  };

  // Export 15 Kolom Bersih Excel
  const handleExportSilabusExcel = () => {
    try {
      const exportData = silabusRows.map((r, idx) => ({
        'No': r.no || idx + 1,
        'Paket': r.paket || (['4','5','6'].includes(String(r.kelas)) ? 'A' : ['7','8','9'].includes(String(r.kelas)) ? 'B' : 'C'),
        'Kode Paket': r.kodePaket || `MOD-${r.paket}${r.kelas}`,
        'Kelas': r.kelas,
        'Semester': r.semester,
        'Mata Pelajaran': r.mataPelajaran,
        'Singkatan': r.sing,
        'Modul': r.modul,
        'Tema Modul': r.temaModul,
        'Sub Ke': r.subKe,
        'Kode Sub Tugas': r.kodeSubTugas,
        'Topik Sub Tugas': r.topikSubTugas,
        'Status': r.status || 'Tersedia',
        'Link Berkas PDF': r.fileUrl || r.FileUrl || r.pdfUrl || r.linkMateri || '',
        'Nama File': r.fileName || ''
      }));

      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'MASTER_SILABUS');
      XLSX.writeFile(wb, `MASTER_SILABUS_KTCT_${new Date().toISOString().slice(0, 10)}.xlsx`);

      setSyncToast(`Berhasil mengekspor ${exportData.length} baris silabus ke file Excel!`);
      setTimeout(() => setSyncToast(null), 3000);
    } catch (err: any) {
      alert('Gagal mengekspor data: ' + (err?.message || err));
    }
  };

  // Handle Confirm Assign to Penugasan Siswa
  const handleConfirmAssignSilabus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignSilabusModal) return;

    try {
      const existingTasks = (db.get('tugas_kbm') || []) as any[];
      const newTask = {
        id: `TGS-${assignSilabusModal.kodeSubTugas || Date.now()}`,
        kodeSubTugas: assignSilabusModal.kodeSubTugas,
        kodeModul: assignSilabusModal.kodePaket,
        judul: assignForm.judul || `${assignSilabusModal.mataPelajaran} - ${assignSilabusModal.topikSubTugas}`,
        mapel: assignSilabusModal.mataPelajaran,
        kelas: assignForm.targetKelas,
        tenggat: assignForm.tenggat || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        kategori: assignForm.kategori,
        deskripsi: assignForm.deskripsi || `Penugasan Silabus [${assignSilabusModal.kodeSubTugas}]: ${assignSilabusModal.temaModul}`,
        status: 'Aktif Mengumpulkan',
        kumpul: 0,
        totalSiswa: 32,
        avg: 0,
        createdAt: new Date().toISOString().slice(0, 10),
        isAutoGrading: assignForm.isAutoGrading,
        soalList: []
      };

      const updatedTasks = [newTask, ...existingTasks];
      db.set('tugas_kbm', updatedTasks);
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'tugas_kbm' } }));

      setAssignSilabusModal(null);
      Swal.fire({
        icon: 'success',
        title: 'Berhasil Ditugaskan!',
        html: `Tugas <strong>${newTask.judul}</strong> untuk Kelas ${newTask.kelas} telah berhasil ditambahkan ke menu <strong>Penugasan KBM Siswa</strong>.`,
        confirmButtonColor: '#e11d48'
      });
    } catch (err: any) {
      alert('Gagal menugaskan: ' + (err?.message || err));
    }
  };

  return (
    <div className="space-y-6 w-full pb-16 animate-in fade-in">
      {/* Toast Notification */}
      {syncToast && (
        <div className="fixed top-5 right-5 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-2xl flex items-center gap-2 text-xs font-bold border border-slate-700 animate-in slide-in-from-top-4">
          <CheckCircle2 size={16} className="text-emerald-400" />
          <span>{syncToast}</span>
        </div>
      )}

      {/* Main Header Banner */}
      <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100/80 shadow-xs shrink-0">
            <BookOpen size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900">
                Katalog Silabus Kurikulum & Berkas Materi
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                {stats.total} Modul Resmi
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Manajemen 434 baris silabus kurikulum Paket A, B, C dan berkas modul fisik Google Drive terstandar.
            </p>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <a
            href={GOOGLE_DRIVE_MODUL_FOLDER_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            title="Buka Folder Google Drive Utama Modul Pembelajaran"
          >
            <Folder size={14} className="text-sky-600" />
            <span>Folder Google Drive</span>
            <ExternalLink size={12} />
          </a>

          <button
            type="button"
            onClick={handleExportSilabusExcel}
            className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            title="Ekspor Seluruh Silabus Kurikulum ke Excel (.xlsx)"
          >
            <Download size={14} className="text-emerald-600" />
            <span>Ekspor Excel (15 Kolom)</span>
          </button>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveTab('katalog')}
          className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
            activeTab === 'katalog'
              ? 'bg-rose-600 text-white shadow-md shadow-rose-200 font-black'
              : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/80'
          }`}
        >
          <FileSpreadsheet size={15} />
          <span>Katalog Silabus Kurikulum</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] ${
            activeTab === 'katalog' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
          }`}>
            {stats.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('berkas')}
          className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
            activeTab === 'berkas'
              ? 'bg-rose-600 text-white shadow-md shadow-rose-200 font-black'
              : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/80'
          }`}
        >
          <HardDrive size={15} />
          <span>Berkas Materi & Modul Drive</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] ${
            activeTab === 'berkas' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
          }`}>
            {stats.adaPdf} Berkas
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('cp-atp')}
          className={`px-4 py-2.5 rounded-2xl text-xs font-bold transition flex items-center gap-2 shrink-0 cursor-pointer ${
            activeTab === 'cp-atp'
              ? 'bg-rose-600 text-white shadow-md shadow-rose-200 font-black'
              : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/80'
          }`}
        >
          <BookOpen size={15} />
          <span>Struktur Capaian Pembelajaran (CP/ATP)</span>
        </button>
      </div>

      {/* TAB 1: KATALOG SILABUS MASTER (15 KOLOM) */}
      {activeTab === 'katalog' && (
        <div className="space-y-4">
          {/* Summary Stat Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Modul</span>
              <span className="text-xl font-black text-slate-900 mt-0.5 block">{stats.total}</span>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Ada Berkas PDF</span>
              <span className="text-xl font-black text-emerald-600 mt-0.5 block">{stats.adaPdf}</span>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Belum Ada PDF</span>
              <span className="text-xl font-black text-amber-600 mt-0.5 block">{stats.belumPdf}</span>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Paket A (SD)</span>
              <span className="text-xl font-black text-blue-600 mt-0.5 block">{stats.paketA}</span>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Paket B (SMP)</span>
              <span className="text-xl font-black text-indigo-600 mt-0.5 block">{stats.paketB}</span>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase block">Paket C (SMA)</span>
              <span className="text-xl font-black text-purple-600 mt-0.5 block">{stats.paketC}</span>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="lg:col-span-2 relative">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari mata pelajaran, judul modul, kode sub-tugas..."
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full pl-9 pr-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>

              <div>
                <select
                  value={filterPaket}
                  onChange={(e) => {
                    setFilterPaket(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                >
                  <option value="SEMUA">Semua Jenjang Paket</option>
                  <option value="A">Paket A (Setara SD - Kelas 4-6)</option>
                  <option value="B">Paket B (Setara SMP - Kelas 7-9)</option>
                  <option value="C">Paket C (Setara SMA - Kelas 10-12)</option>
                </select>
              </div>

              <div>
                <select
                  value={filterKelas}
                  onChange={(e) => {
                    setFilterKelas(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                >
                  <option value="">Semua Tingkat Kelas</option>
                  {['4', '5', '6', '7', '8', '9', '10', '11', '12'].map(k => (
                    <option key={k} value={k}>Kelas {k}</option>
                  ))}
                </select>
              </div>

              <div>
                <select
                  value={filterStatus}
                  onChange={(e) => {
                    setFilterStatus(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                >
                  <option value="">Semua Status Berkas</option>
                  <option value="ADA_PDF">✓ Sudah Ada Berkas PDF</option>
                  <option value="BELUM_PDF">⏳ Belum Ada Berkas PDF</option>
                </select>
              </div>
            </div>
          </div>

          {/* Table View */}
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 uppercase font-black text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="p-3.5 pl-4 text-center w-12">No</th>
                    <th className="p-3.5">Jenjang / Kelas</th>
                    <th className="p-3.5">Kode</th>
                    <th className="p-3.5">Mata Pelajaran</th>
                    <th className="p-3.5">Tema Modul</th>
                    <th className="p-3.5">Topik Sub-Tugas</th>
                    <th className="p-3.5 text-center">Berkas PDF</th>
                    <th className="p-3.5 pr-4 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {paginatedSilabus.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-400 font-bold">
                        Tidak ada silabus yang sesuai dengan pencarian / filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedSilabus.map((row, idx) => {
                      const fileLink = row.fileUrl || row.FileUrl || row.pdfUrl || row.linkMateri;
                      const globalIndex = (currentPage - 1) * pageSize + idx + 1;
                      return (
                        <tr key={row.no || idx} className="hover:bg-slate-50/70 transition">
                          <td className="p-3 pl-4 text-center font-mono text-slate-400 font-bold">
                            {globalIndex}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-md font-bold text-[10px] bg-slate-100 text-slate-800 border border-slate-200">
                              Kelas {row.kelas} ({row.semester || 'Ganjil'})
                            </span>
                          </td>
                          <td className="p-3 font-mono font-bold text-rose-600 text-[11px]">
                            {row.kodeSubTugas || row.kodePaket || '-'}
                          </td>
                          <td className="p-3 font-black text-slate-900">
                            {row.mataPelajaran}
                          </td>
                          <td className="p-3 text-slate-600 max-w-xs truncate">
                            {row.temaModul || '-'}
                          </td>
                          <td className="p-3 font-semibold text-slate-800 max-w-sm truncate">
                            {row.topikSubTugas}
                          </td>
                          <td className="p-3 text-center">
                            {fileLink ? (
                              <a
                                href={fileLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 font-bold text-[10px] transition"
                              >
                                <Check size={11} />
                                <span>Buka PDF</span>
                                <ExternalLink size={9} />
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setQuickLinkPdfModal(row);
                                  setQuickPdfUrl('');
                                  const { fileName } = deriveFileNameFromUrlAndItem('', row, []);
                                  setQuickPdfName(fileName);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 font-bold text-[10px] transition cursor-pointer"
                              >
                                <Link size={10} />
                                <span>Tautkan</span>
                              </button>
                            )}
                          </td>
                          <td className="p-3 pr-4 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setAssignSilabusModal(row);
                                  setAssignForm({
                                    targetKelas: String(row.kelas).replace(/\D/g, '') || '4',
                                    judul: `${row.mataPelajaran} - ${row.topikSubTugas}`,
                                    kategori: 'Kuis & Modul Pembelajaran',
                                    tenggat: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
                                    deskripsi: `Penugasan Modul Silabus: ${row.topikSubTugas} (${row.temaModul}).`,
                                    isAutoGrading: true
                                  });
                                }}
                                className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-xs font-bold transition flex items-center gap-1 border border-rose-200 cursor-pointer shadow-2xs"
                                title="Jadikan Tugas KBM Siswa"
                              >
                                <Send size={11} />
                                <span>Tugaskan</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <span className="text-slate-500 font-medium">
                  Menampilkan {filteredSilabus.length > 0 ? (currentPage - 1) * pageSize + 1 : 0} - {Math.min(currentPage * pageSize, filteredSilabus.length)} dari {filteredSilabus.length} silabus
                </span>

                <div className="flex items-center gap-1.5 border-l border-slate-200 pl-3">
                  <span className="text-slate-400 text-[11px] font-medium">Per Halaman:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
                  >
                    <option value={15}>15</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 transition flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft size={14} />
                    <span>Sebelumnya</span>
                  </button>

                  <span className="font-mono font-black text-slate-800">
                    Hal {currentPage} / {totalPages}
                  </span>

                  <button
                    type="button"
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-100 transition flex items-center gap-1 cursor-pointer"
                  >
                    <span>Selanjutnya</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BERKAS MATERI & SILABUS GOOGLE DRIVE (LAZY LOADED) */}
      {activeTab === 'berkas' && (
        <div className="space-y-4">
          <React.Suspense fallback={
            <div className="bg-white p-12 rounded-3xl border border-slate-200 shadow-xs text-center space-y-4">
              <div className="w-10 h-10 border-4 border-rose-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <div className="space-y-1">
                <h4 className="text-sm font-black text-slate-800">Memuat Katalog Berkas Materi Drive...</h4>
                <p className="text-xs text-slate-400">Menyiapkan daftar materi, pemetaan modul, dan berkas silabus.</p>
              </div>
            </div>
          }>
            <SilabusBerkasTab />
          </React.Suspense>
        </div>
      )}

      {/* TAB 3: STRUKTUR CAPAIAN PEMBELAJARAN (CP/ATP) */}
      {activeTab === 'cp-atp' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900">
                Struktur Capaian Pembelajaran & Alur Tujuan Pembelajaran (CP/ATP)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Pemetaan kurikulum resmi per semester dan tingkat kelas untuk evaluasi capaian belajar siswa.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {kurikulumModulList.slice((cpAtpPage - 1) * 12, cpAtpPage * 12).map((modul) => (
              <div key={modul.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-rose-100 text-rose-800">
                    {modul.kode}
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">
                    Paket {modul.paket} &bull; Modul {modul.modulNo}
                  </span>
                </div>
                <h4 className="text-xs font-black text-slate-900">{modul.mataPelajaran}</h4>
                <p className="text-[11px] text-slate-600 font-medium">{modul.temaModul}</p>
                {Array.isArray(modul.subBab) && modul.subBab.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/60 space-y-1">
                    <span className="text-[9px] font-bold text-slate-400 uppercase">Sub-Bab Pembelajaran:</span>
                    <ul className="text-[11px] text-slate-600 list-disc list-inside space-y-0.5">
                      {modul.subBab.slice(0, 3).map((sub, i) => (
                        <li key={i} className="truncate">{sub}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>

          {kurikulumModulList.length > 12 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-bold text-slate-700">
              <span className="text-slate-500 font-medium">
                Menampilkan {(cpAtpPage - 1) * 12 + 1} - {Math.min(cpAtpPage * 12, kurikulumModulList.length)} dari {kurikulumModulList.length} modul
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cpAtpPage === 1}
                  onClick={() => setCpAtpPage(p => Math.max(1, p - 1))}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl disabled:opacity-40 cursor-pointer hover:bg-slate-100 transition"
                >
                  Sebelumnya
                </button>
                <span className="font-mono text-slate-900 font-black">
                  Hal {cpAtpPage} / {Math.ceil(kurikulumModulList.length / 12) || 1}
                </span>
                <button
                  type="button"
                  disabled={cpAtpPage >= Math.ceil(kurikulumModulList.length / 12)}
                  onClick={() => setCpAtpPage(p => Math.min(Math.ceil(kurikulumModulList.length / 12), p + 1))}
                  className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl disabled:opacity-40 cursor-pointer hover:bg-slate-100 transition"
                >
                  Selanjutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* QUICK LINK PDF MODAL */}
      {quickLinkPdfModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Link size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Tautkan Berkas Modul PDF</h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {quickLinkPdfModal.mataPelajaran} &bull; Kelas {quickLinkPdfModal.kelas}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickLinkPdfModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs space-y-1">
              <div className="font-bold text-slate-800">{quickLinkPdfModal.topikSubTugas}</div>
              <div className="text-[11px] text-slate-500">Kode: {quickLinkPdfModal.kodeSubTugas} &bull; Modul {quickLinkPdfModal.modul}</div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Link URL Berkas Google Drive / Web PDF *</label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/file/d/..."
                  value={quickPdfUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuickPdfUrl(val);
                    if (val.trim()) {
                      const { fileName } = deriveFileNameFromUrlAndItem(val, quickLinkPdfModal, []);
                      setQuickPdfName(fileName);
                    }
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">Nama Tampilan Berkas Standar Silabus</label>
                <input
                  type="text"
                  placeholder="Contoh: Modul_1_Bahasa_Indonesia_Kls4.pdf"
                  value={quickPdfName}
                  onChange={(e) => setQuickPdfName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>

              {extractGoogleDriveFileId(quickPdfUrl) && (
                <label className="flex items-start gap-2 p-3 bg-sky-50 rounded-xl border border-sky-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={renamePhysicalFileOnDrive}
                    onChange={(e) => setRenamePhysicalFileOnDrive(e.target.checked)}
                    className="mt-0.5 rounded text-sky-600 cursor-pointer"
                  />
                  <span className="text-[11px] font-bold text-sky-900">
                    Ubah otomatis nama fisik berkas di Google Drive sesuai nama di atas
                  </span>
                </label>
              )}
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setQuickLinkPdfModal(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!quickPdfUrl.trim()}
                onClick={handleSaveQuickLinkPdf}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-xs transition disabled:opacity-40"
              >
                Simpan & Tautkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ASSIGN SILABUS MODAL */}
      {assignSilabusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <Send size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">Tetapkan Tugas KBM Siswa</h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {assignSilabusModal.mataPelajaran} &bull; Kelas {assignSilabusModal.kelas}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssignSilabusModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleConfirmAssignSilabus} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700">Judul Penugasan Siswa *</label>
                <input
                  type="text"
                  required
                  value={assignForm.judul}
                  onChange={(e) => setAssignForm({ ...assignForm, judul: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Target Kelas *</label>
                  <select
                    value={assignForm.targetKelas}
                    onChange={(e) => setAssignForm({ ...assignForm, targetKelas: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  >
                    {['4', '5', '6', '7', '8', '9', '10', '11', '12'].map(c => (
                      <option key={c} value={c}>{formatClassLabel(c, true)}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Tenggat Waktu *</label>
                  <input
                    type="date"
                    required
                    value={assignForm.tenggat}
                    onChange={(e) => setAssignForm({ ...assignForm, tenggat: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700">Instruksi Guru untuk Siswa</label>
                <textarea
                  rows={3}
                  value={assignForm.deskripsi}
                  onChange={(e) => setAssignForm({ ...assignForm, deskripsi: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 resize-none"
                  placeholder="Petunjuk pengerjaan tugas..."
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAssignSilabusModal(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-xs transition"
                >
                  Tugaskan Sekarang
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
