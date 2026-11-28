import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  CheckSquare, FileText, CheckCircle2, Search, Plus, Filter, X, Clock, Calendar, Check,
  Eye, Edit, Trash2, Save, AlertTriangle, Users, Award, BookOpen, AlertCircle, RefreshCw, Send,
  Sparkles, Layers, ListOrdered, Download, ArrowRight, UploadCloud, ChevronLeft, ChevronRight,
  FileSpreadsheet, HelpCircle, Copy, Folder, FolderOpen, ChevronDown, Link, Link2, ExternalLink,
  Undo2, Image as ImageIcon, Camera, Share2, MessageCircle, Laptop, Play, FileCode, Bell
} from 'lucide-react';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import { db } from '../data/db';
import { useStore } from '../store';
import { matchClass, matchStatusActive, getAllClasses, formatClassLabel, formatClassNumber, STANDARD_CLASSES, normalizeClassName, extractGoogleDriveFileId } from '../lib/utils';
import { KurikulumModulItem, SilabusItemRow, validateKurikulumModulSchema, validateMasterSilabusSchema } from '../data/kurikulumModulData';
import { generateCpAtpListFromKurikulumModul } from '../data/cpAtpData';
import { fetchFromGAS, renameGoogleDriveFile, uploadFileToGAS } from '../lib/api';
import { getStoredGasUrl } from '../utils/gasSync';
import { pullCbtDataFromGoogleSheets } from '../utils/cbtGoogleSheetService';
import { DEFAULT_APP_CONFIG } from '../data/config';
import { createBankSoalPackageFromSilabus, GOOGLE_DRIVE_MODUL_FOLDER_ID } from '../data/soalGenerator';
import { generateCurriculumDriveCatalog, sanitizeScannedDriveFiles, deriveFileNameFromUrlAndItem } from '../utils/curriculumDriveCatalog';
import SimulasiPengerjaanTugasModal from '../components/penugasan/SimulasiPengerjaanTugasModal';
import FormatSpreadsheetModal from '../components/penugasan/FormatSpreadsheetModal';
import SilabusGeneratorTab from '../components/penugasan/SilabusGeneratorTab';
import PemeriksaanPenilaianTab from '../components/penugasan/PemeriksaanPenilaianTab';
import { 
  PenugasanSoalItem, 
  SOAL_SPREADSHEET_COLUMNS,
  ExamEvaluationSummary 
} from '../types/penugasanSoal';
import { 
  downloadExcelTemplateSoal15Kolom, 
  normalizeAnyQuestionToPenugasanItem,
  getOptionsArray 
} from '../utils/penugasanScoring';
import { 
  DAFTAR_JENIS_TUGAS, 
  getJenisTugasConfig, 
  getJenisTugasBadge, 
  JenisTugasItem 
} from '../data/jenisTugasData';

interface TugasItem {
  id: string;
  noExcel?: number;
  silabusNo?: number;
  kodeSubTugas?: string;
  kodeModul?: string;
  unitCode?: string;
  subKe?: string;
  subBab?: string;
  temaModul?: string;
  singkatan?: string;
  modulNo?: string;
  paket?: string;
  semester?: string;
  rentangJadwal?: string;
  tanggalMulai?: string;
  jadwalTugas?: string;
  judul: string;
  mapel: string;
  kelas: string;
  tingkatKelas?: string;
  tenggat: string;
  kategori?: string;
  deskripsi?: string;
  kumpul: number;
  totalSiswa: number;
  status: 'Aktif' | 'Menunggu' | 'Selesai' | 'Tidak Aktif' | string;
  isAccGuru?: boolean;
  statusAcc?: boolean;
  avg: number;
  createdAt: string;
  isAutoGrading?: boolean;
  soalList?: any[];
}

interface SubmissionItem {
  tugasId: string;
  studentId: string;
  studentName: string;
  nisn: string;
  kelas: string;
  status: 'Sudah Mengumpulkan' | 'Belum Mengumpulkan' | 'Terlambat';
  submittedAt?: string;
  nilai?: number | null;
  catatanGuru?: string;
  jawabanDetail?: { [key: number]: string };
  textJawaban?: string;
  fileLink?: string;
  fotoBuktiUrl?: string;
}

export const PETUNJUK_PENGERJAAN_LIST = [
  '1. Kerjakan tugas secara mandiri, jujur, dan teliti.',
  '2. Dilarang menyontek atau menyalin pekerjaan peserta didik lain.',
  '3. Kumpulkan tugas sebelum batas tanggal dan waktu tenggat berakhir.',
  '4. Baca dan pahami setiap instruksi soal serta materi pembelajaran dengan cermat.',
  '5. Periksa kembali seluruh jawaban sebelum menekan tombol Kirim/Selesai.',
  '6. Gunakan modul kurikulum dan buku sumber acuan resmi yang telah dibagikan.',
  '7. Tuliskan jawaban atau langkah kerja dengan rapi, jelas, dan terstruktur.',
  '8. Pastikan format berkas unggahan (PDF/Foto) terlihat jelas dan tidak buram.',
  '9. Jika mengalami kesulitan atau kendala teknis, segera hubungi Guru Pengampu.',
  '10. Keterlambatan pengumpulan tanpa konfirmasi akan mempengaruhi evaluasi nilai.',
  '11. Simpan bukti pengiriman tugas setelah proses pengunggahan selesai.',
  '12. Gunakan bahasa Indonesia yang baik, benar, dan santun dalam menuliskan jawaban.',
  '13. Kerjakan butir soal secara berurutan mulai dari yang paling Anda kuasai.',
  '14. Patuhi norma etika akademik dan tata tertib kegiatan belajar mengajar (KBM).',
  '15. Selamat mengerjakan, semoga memperoleh hasil terbaik dan ilmu yang berkah!'
];

export function computeTaskStatus(task: {
  tanggalMulai?: string;
  tenggat?: string;
  isAccGuru?: boolean;
  statusAcc?: boolean;
  status?: string;
  kumpul?: number;
  soalList?: any[];
}): 'Aktif' | 'Menunggu' | 'Selesai' | 'Tidak Aktif' {
  // 1. Status Selesai jika telah di-ACC oleh Guru
  if (task.isAccGuru || task.statusAcc || task.status === 'Selesai' || task.status === 'Selesai Dinilai') {
    return 'Selesai';
  }

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const startStr = task.tanggalMulai || todayStr;
  const endStr = task.tenggat || todayStr;

  // Konversi ke Date object untuk presisi perbandingan waktu
  const startObj = new Date(startStr + 'T00:00:00');
  const endObj = new Date(endStr + 'T23:59:59');

  // 1. Waktu selesai sudah lewat → Tidak Aktif
  if (endObj && now > endObj) {
    return 'Tidak Aktif';
  }

  // 3. Belum masuk waktu mulai → Tidak Aktif
  if (startObj && now < startObj) {
    return 'Tidak Aktif';
  }

  // 4. Sudah masuk waktu mulai & belum ada soal ATAU menunggu ACC guru setelah dikumpulkan siswa → Menunggu
  const hasSoal = Array.isArray(task.soalList) && task.soalList.length > 0;
  if (startObj && endObj && now >= startObj && now <= endObj) {
    if (!hasSoal || (task.kumpul && task.kumpul > 0 && !task.isAccGuru)) {
      return 'Menunggu';
    }
    // 2. Sudah masuk waktu mulai, belum selesai & ada soal → Aktif
    return 'Aktif';
  }

  return 'Tidak Aktif';
}

export function parseTaskDeadlineMs(tenggat?: string): number | null {
  const raw = String(tenggat || '').trim();
  if (!raw || raw === '-') return null;

  // YYYY-MM-DD -> akhir hari (23:59:59 waktu lokal)
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}T23:59:59`);
    return Number.isFinite(dt.getTime()) ? dt.getTime() : null;
  }

  // DD/MM/YYYY atau DD-MM-YYYY -> akhir hari (23:59:59 waktu lokal)
  const dmY = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmY) {
    const dt = new Date(Number(dmY[3]), Number(dmY[2]) - 1, Number(dmY[1]), 23, 59, 59);
    return Number.isFinite(dt.getTime()) ? dt.getTime() : null;
  }

  const parsed = new Date(raw).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

export function getDeadlineReminderInfo(
  task: {
    tenggat?: string;
    isAccGuru?: boolean;
    statusAcc?: boolean;
    status?: string;
  },
  nowMs: number = Date.now()
): { isUrgent: boolean; remainingMs: number; label: string } {
  if (
    task.isAccGuru ||
    task.statusAcc ||
    task.status === 'Selesai' ||
    task.status === 'Selesai Dinilai'
  ) {
    return { isUrgent: false, remainingMs: 0, label: '' };
  }

  const deadlineMs = parseTaskDeadlineMs(task.tenggat);
  if (deadlineMs === null) {
    return { isUrgent: false, remainingMs: 0, label: '' };
  }

  const remainingMs = deadlineMs - nowMs;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  if (remainingMs <= 0 || remainingMs > ONE_DAY_MS) {
    return { isUrgent: false, remainingMs, label: '' };
  }

  const totalMinutes = Math.max(1, Math.floor(remainingMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const label = hours > 0 ? `${hours}j ${mins}m lagi` : `${totalMinutes} mnt lagi`;

  return { isUrgent: true, remainingMs, label };
}

export function getResolvedTaskStatus(t: TugasItem): 'Aktif' | 'Menunggu' | 'Selesai' | 'Tidak Aktif' {
  return computeTaskStatus(t);
}

export default function PenugasanPage() {
  const { students, settings } = useStore();
  const [activeSubTab, setActiveSubTab] = useState('daftar-tugas');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterKategori, setFilterKategori] = useState('');
  const [filterPaket, setFilterPaket] = useState<string>('SEMUA'); // 'SEMUA', 'A', 'B', 'C'
  const [filterSemester, setFilterSemester] = useState<string>('SEMUA'); // 'SEMUA', 'Ganjil', 'Genap'
  const [filterUrgentDeadline, setFilterUrgentDeadline] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'tabel' | 'grup-kelas'>('tabel'); // 'tabel' | 'grup-kelas'
  const [syncToast, setSyncToast] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showDeadlinePopover, setShowDeadlinePopover] = useState<boolean>(false);
  const [dismissedDeadlineBanner, setDismissedDeadlineBanner] = useState<boolean>(false);
  const deadlinePopoverRef = useRef<HTMLDivElement | null>(null);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [viewDetailModal, setViewDetailModal] = useState<TugasItem | null>(null);
  const [editModal, setEditModal] = useState<TugasItem | null>(null);
  const [deleteModal, setDeleteModal] = useState<{ id: string; name: string } | null>(null);
  const [inspectSubmissionModal, setInspectSubmissionModal] = useState<{
    student: any;
    submission: any;
    tugas: TugasItem;
  } | null>(null);

  // Popup Modal Penugasan dari Silabus Master
  const [assignSilabusModal, setAssignSilabusModal] = useState<any | null>(null);
  const [assignForm, setAssignForm] = useState({
    targetKelas: '4',
    judul: '',
    kategori: 'Kuis & Modul Pembelajaran',
    tenggat: '',
    deskripsi: '',
    isAutoGrading: true
  });

  // New Tugas Form State
  const [newTugas, setNewTugas] = useState<{
    judul: string;
    mapel: string;
    kelas: string;
    tanggalMulai: string;
    tenggat: string;
    kategori: string;
    deskripsi: string;
    isAutoGrading?: boolean;
    soalList?: any[];
  }>({
    judul: '',
    mapel: '',
    kelas: '',
    tanggalMulai: new Date().toISOString().slice(0, 10),
    tenggat: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    kategori: 'Kuis Pilihan Ganda (Auto-Grading)',
    deskripsi: '1. Kerjakan tugas secara mandiri, jujur, dan teliti.\n2. Dilarang menyontek atau menyalin pekerjaan peserta didik lain.\n3. Kumpulkan tugas sebelum batas tanggal dan waktu tenggat berakhir.',
    isAutoGrading: true,
    soalList: []
  });

  // Question builder state inside "Buat Tugas KBM Baru"
  const [showAddQuestionBox, setShowAddQuestionBox] = useState<boolean>(false);
  const [editingQuestionIndex, setEditingQuestionIndex] = useState<number | null>(null);
  const [newQuestionForm, setNewQuestionForm] = useState({
    pertanyaan: '',
    opsiA: '',
    opsiB: '',
    opsiC: '',
    opsiD: '',
    kunci: 'A',
    pembahasan: ''
  });

  // Dedicated Bank Soal Modal State & Filters
  const [showBankSoalModal, setShowBankSoalModal] = useState<boolean>(false);
  const [bankSoalSearch, setBankSoalSearch] = useState<string>('');
  const [bankSoalKelasFilter, setBankSoalKelasFilter] = useState<string>('SEMUA');
  const [bankSoalMapelFilter, setBankSoalMapelFilter] = useState<string>('SEMUA');
  const [bankSoalPreviewPkg, setBankSoalPreviewPkg] = useState<any | null>(null);
  const [selectedSilabusTopic, setSelectedSilabusTopic] = useState<string>('');

  // Selected Tugas for Pengumpulan Tab
  const [selectedTugasId, setSelectedTugasId] = useState<string>('');

  // Master Soal List 15 Kolom sesuai Format Spreadsheet & Code.gs
  const [masterSoalList, setMasterSoalList] = useState<PenugasanSoalItem[]>(() => {
    const isWiped = typeof window !== 'undefined' && localStorage.getItem('erp_bank_soal_wiped') === 'true';
    if (isWiped) return [];
    const saved = db.get('soal_penugasan_master') as PenugasanSoalItem[];
    if (saved && Array.isArray(saved)) {
      return saved;
    }
    return [];
  });

  // Simulation Modal & State
  const [showSimulasiModal, setShowSimulasiModal] = useState<boolean>(false);
  const [simulasiModalConfig, setSimulasiModalConfig] = useState<{
    examTitle: string;
    examId: string;
    kelas: string;
    durasiMenit: number;
    questions: PenugasanSoalItem[];
  } | null>(null);

  // Format Spreadsheet Info Modal
  const [showSpreadsheetFormatModal, setShowSpreadsheetFormatModal] = useState<boolean>(false);
  const [selectedSimulasiTaskKey, setSelectedSimulasiTaskKey] = useState<string>('');
  const [simulasiStudentName, setSimulasiStudentName] = useState<string>('');
  const [simulasiStudentNisn, setSimulasiStudentNisn] = useState<string>('');
  const [simulasiDurasi, setSimulasiDurasi] = useState<number>(30);
  const [simulasiAntiCheat, setSimulasiAntiCheat] = useState<boolean>(true);
  
  // Stored Tugas & Submissions - 100% dari Google Spreadsheet / DB
  const [tugasList, setTugasList] = useState<TugasItem[]>(() => {
    const saved = db.get('tugas_kbm') as TugasItem[];
    return Array.isArray(saved)
      ? saved.filter(t => !String(t.id || '').startsWith('TGS-MS-'))
      : [];
  });

  const [submissions, setSubmissions] = useState<SubmissionItem[]>(() => {
    const saved = db.get('hasil_tugas_kbm') as SubmissionItem[];
    return Array.isArray(saved) ? saved : [];
  });

  // Flexible Class Matching Helper for Tasks
  const isTaskMatchingClass = (t: TugasItem, filter: string): boolean => {
    if (!filter || filter === '' || filter === 'SEMUA' || filter === 'ALL') return true;
    
    const cleanFilter = normalizeClassName(filter);
    const cleanTaskClass = normalizeClassName(t.kelas);
    const cleanTingkat = normalizeClassName(t.tingkatKelas || '');

    // Exact match (e.g. '4A' === '4A' or '4' === '4')
    if (cleanTaskClass === cleanFilter || cleanTingkat === cleanFilter) return true;

    // Extract number from filter (e.g. '4' from '4' or 'KELAS4' or 'A4')
    const filterDigit = cleanFilter.replace(/\D/g, '');
    const taskDigit = cleanTaskClass.replace(/\D/g, '');

    if (filterDigit) {
      if (cleanFilter === filterDigit || cleanFilter === `KELAS${filterDigit}` || cleanFilter === `K${filterDigit}`) {
        if (taskDigit === filterDigit) return true;
        if (t.tingkatKelas && t.tingkatKelas.includes(filterDigit)) return true;
        if (t.kodeModul && (t.kodeModul.includes(`A${filterDigit}`) || t.kodeModul.includes(`B${filterDigit}`) || t.kodeModul.includes(`C${filterDigit}`))) return true;
      }
    }

    return matchClass(t.kelas, filter);
  };

  // Distinct Classes extracted from both tasks and student roster
  const allDistinctClasses = useMemo(() => {
    const set = new Set<string>();
    ['4', '5', '6', '7', '8', '9', '10', '11', '12'].forEach(c => set.add(c));
    tugasList.forEach(t => {
      if (t.kelas) set.add(normalizeClassName(t.kelas));
    });
    students.forEach(s => {
      if (s.class) set.add(normalizeClassName(s.class));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [tugasList, students]);

  // Count tasks per class level (Kelas 4 s/d Kelas 12)
  const classCounts = useMemo(() => {
    const counts: { [key: string]: number } = {
      '4': 0, '5': 0, '6': 0, '7': 0, '8': 0, '9': 0, '10': 0, '11': 0, '12': 0
    };
    tugasList.forEach(t => {
      const digit = normalizeClassName(t.kelas).replace(/\D/g, '') || normalizeClassName(t.tingkatKelas || '').replace(/\D/g, '');
      if (digit && counts[digit] !== undefined) {
        counts[digit]++;
      }
    });
    return counts;
  }, [tugasList]);

  // Unique Classes from students or defaults
  const availableClasses = useMemo(() => {
    return Array.from(new Set([...getAllClasses(students), ...STANDARD_CLASSES])).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [students]);

  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50); // 25, 50, 100, 250, 500, 1000

  // UI Dropdown States for cleaned-up menus
  const [showSilabusMenu, setShowSilabusMenu] = useState<boolean>(false);
  const [showHeaderActionMenu, setShowHeaderActionMenu] = useState<boolean>(false);

  // Excel Import / Export Modals
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importParsedData, setImportParsedData] = useState<any[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reactive trigger for Bank Soal & Local DB updates
  const [bankSoalRefresh, setBankSoalRefresh] = useState(0);

  useEffect(() => {
    const handleDbChange = () => setBankSoalRefresh(prev => prev + 1);
    window.addEventListener('erp-db-updated', handleDbChange);
    window.addEventListener('storage', handleDbChange);
    return () => {
      window.removeEventListener('erp-db-updated', handleDbChange);
      window.removeEventListener('storage', handleDbChange);
    };
  }, []);

  // Bank Soal List for quick task generation from CBT Bank Soal
  const bankSoalList = useMemo(() => {
    const isWiped = typeof window !== 'undefined' && localStorage.getItem('erp_bank_soal_wiped') === 'true';
    if (isWiped) return [];

    const rawCbt = db.get('cbt_bank_soal') || [];
    const rawBank = db.get('BANK_SOAL') || [];
    const rawBankLower = db.get('bank_soal') || [];
    const rawQuestions = db.get('cbt_questions') || [];
    const combinedRaw = [
      ...(Array.isArray(rawCbt) ? rawCbt : []),
      ...(Array.isArray(rawBank) ? rawBank : []),
      ...(Array.isArray(rawBankLower) ? rawBankLower : []),
      ...(Array.isArray(rawQuestions) ? rawQuestions : [])
    ];
    if (combinedRaw.length === 0) return [];

    const seenIds = new Set<string>();
    const uniqueRaw: any[] = [];
    combinedRaw.forEach(item => {
      if (!item) return;
      // Abaikan baris butir soal mentah yang tidak berbentuk paket Bank Soal
      const looksLikeFlatQuestion = Boolean((item.SOAL_ID || item.DetailSoalID || item.PERTANYAAN || item.Pertanyaan) && !item.soalList && !item.SoalJSON && !item.NamaPaket && !item.judul);
      if (looksLikeFlatQuestion) return;
      const idKey = String(item.id || item.BankSoalID || '').trim();
      if (idKey && !seenIds.has(idKey)) {
        seenIds.add(idKey);
        uniqueRaw.push(item);
      } else if (!idKey) {
        uniqueRaw.push(item);
      }
    });

    return uniqueRaw.map((b: any, idx: number) => {
      const id = b.id || b.BankSoalID || `BNK-${idx + 1}`;
      const mapel = b.mapel || b.Mapel || 'Mata Pelajaran';
      const judulPaket = b.judul || b.Judul || b.namaPaket || b.NamaPaket || '';
      const rawKelas = String(b.kelas || b.Kelas || '4');
      const kelas = rawKelas.replace(/[A-Za-z]/g, '').trim() || '4';
      const kurikulum = b.kurikulum || b.Kurikulum || 'Kurikulum Merdeka';
      const guru = b.guru || b.Guru || 'Tim Guru';
      const status = b.status || b.Status || 'Siap Digunakan';
      
      let soalList: any[] = [];
      if (Array.isArray(b.soalList) && b.soalList.length > 0) {
        soalList = b.soalList;
      } else if (b.SoalJSON && typeof b.SoalJSON === 'string') {
        try {
          soalList = JSON.parse(b.SoalJSON);
        } catch {
          soalList = [];
        }
      }
      const jumlahSoal = soalList.length || Number(b.jumlahSoal || b.JumlahSoal || 0);

      const rawJenis = b.JenisAsesmen || b.jenisAsesmen || b.JenisUjian || b.jenisUjian || '';
      let resolvedJenis = rawJenis;
      if (!resolvedJenis || resolvedJenis === 'Sumatif Tengah Semester (STS)') {
        const bIdStr = String(id).toUpperCase();
        const bTopikStr = String(b.topik || b.Topik || '').toLowerCase();
        if (bIdStr.includes('2210') || bIdStr.includes('HARIAN') || bTopikStr.includes('harian') || b.silabusNo || b.SilabusNo) {
          resolvedJenis = 'Sumatif Harian';
        } else if (bIdStr.includes('SAS')) {
          resolvedJenis = 'Sumatif Akhir Semester (SAS)';
        } else if (bIdStr.includes('PAT') || bIdStr.includes('SAT')) {
          resolvedJenis = 'Penilaian Akhir Tahun (PAT / SAT)';
        } else if (rawJenis) {
          resolvedJenis = rawJenis;
        } else {
          resolvedJenis = 'Sumatif Harian';
        }
      }

      return {
        id,
        BankSoalID: id,
        judul: judulPaket,
        namaPaket: judulPaket,
        mapel,
        Mapel: mapel,
        kelas,
        Kelas: kelas,
        kurikulum,
        Kurikulum: kurikulum,
        guru,
        Guru: guru,
        topik: b.topik || b.Topik || b.Bab || b.bab || b.subBab || b.SubBab || b.temaModul || `Materi ${mapel}`,
        jumlahSoal,
        JumlahSoal: jumlahSoal,
        tipeSoal: b.tipeSoal || b.TipeSoal || `${jumlahSoal} Pilihan Ganda (Auto-Grading)`,
        status,
        Status: status,
        soalList,
        SoalJSON: JSON.stringify(soalList),
        silabusNo: b.silabusNo !== undefined ? b.silabusNo : (b.SilabusNo !== undefined ? b.SilabusNo : (b.no !== undefined ? b.no : undefined)),
        SilabusNo: b.SilabusNo !== undefined ? b.SilabusNo : (b.silabusNo !== undefined ? b.silabusNo : (b.no !== undefined ? b.no : undefined)),
        silabusId: b.silabusId || b.SilabusID || b.silabus_id || '',
        kodeSubTugas: b.kodeSubTugas || b.KodeSubTugas || b.singkatanDanJudul || '',
        topikSubTugas: b.topikSubTugas || b.TopikSubTugas || '',
        temaModul: b.temaModul || b.TemaModul || '',
        subKe: b.subKe || b.SubKe || '',
        jenisUjian: resolvedJenis,
        jenisAsesmen: resolvedJenis,
        durasi: Number(b.durasi || b.Durasi || b.durasiMenit || b.DurasiMenit) || 60
      };
    });
  }, [showAddModal, bankSoalRefresh]);

  // Sync with DB on changes - also dual-write to legacy and modern keys
  const saveTugasList = (updated: TugasItem[]) => {
    setTugasList(updated);
    db.set('tugas_kbm', updated);
    db.set('assignments', updated);
    db.set('tugas', updated);
    db.set('TUGAS', updated);
    db.set('tugas_list', updated);
    db.set('penugasan', updated);
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'tugas_kbm' } }));
    window.dispatchEvent(new Event('storage'));
  };

  const saveSubmissions = (updated: SubmissionItem[]) => {
    setSubmissions(updated);
    db.set('hasil_tugas_kbm', updated);
    db.set('assignment_submissions', updated);
    db.set('tugas_submissions', updated);
    db.set('PENGUMPULAN_TUGAS', updated);
    db.set('pengumpulan_tugas', updated);
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'hasil_tugas_kbm' } }));
    window.dispatchEvent(new Event('storage'));
  };

  // Export current filtered / all tasks to real Excel .xlsx file
  const handleExportExcel = () => {
    try {
      const dataToExport = filteredTugas.map((t, idx) => ({
        'No': idx + 1,
        'Kode Tugas': t.id,
        'ID Tugas': t.id,
        'Kode Modul': t.kodeModul || '',
        'Paket': t.paket || (() => {
          const kStr = String(t.kelas || '');
          return (kStr.startsWith('4') || kStr.startsWith('5') || kStr.startsWith('6')) ? 'A' : (kStr.startsWith('7') || kStr.startsWith('8') || kStr.startsWith('9')) ? 'B' : 'C';
        })(),
        'Tingkat Kelas': t.tingkatKelas || `Kelas ${t.kelas}`,
        'Kelas': formatClassNumber(t.kelas) || t.kelas,
        'Rombel': t.kelas,
        'Semester': t.semester || 'Ganjil',
        'Mata Pelajaran': t.mapel,
        'Judul / Unit Pembelajaran': t.judul,
        'Kategori': t.kategori || 'Kuis Pilihan Ganda (Auto-Grading)',
        'Tanggal Mulai': t.tanggalMulai || t.createdAt || new Date().toISOString().slice(0, 10),
        'Tenggat Waktu': t.tenggat,
        'Status Pengumpulan': getResolvedTaskStatus(t),
        'Jumlah Terkumpul': t.kumpul,
        'Total Siswa': t.totalSiswa,
        'Rata-rata Nilai': t.avg || 0,
        'Deskripsi': t.deskripsi || ''
      }));

      const ws = XLSX.utils.json_to_sheet(dataToExport);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Daftar_Tugas_KBM');
      XLSX.writeFile(wb, `Silabus_Tugas_KBM_Lengkap_${new Date().toISOString().slice(0, 10)}.xlsx`);

      setSyncToast(`Berhasil mengekspor ${dataToExport.length} baris tugas ke file Excel (.xlsx)!`);
      setTimeout(() => setSyncToast(null), 3500);
    } catch (err) {
      console.error('Export error:', err);
      alert('Gagal mengekspor data ke Excel.');
    }
  };

  // Helper to parse dates from various Excel formats (Date object, serial number, string)
  const parseExcelDate = (val: any, defaultDaysAhead: number = 7): string => {
    if (!val) {
      const d = new Date();
      d.setDate(d.getDate() + defaultDaysAhead);
      return d.toISOString().slice(0, 10);
    }
    if (val instanceof Date) {
      return !isNaN(val.getTime()) ? val.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    }
    if (typeof val === 'number') {
      // Excel serial date format (days since 1899-12-30)
      const d = new Date(Math.round((val - 25569) * 86400 * 1000));
      if (!isNaN(d.getTime())) {
        return d.toISOString().slice(0, 10);
      }
    }
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return s;
    }
    const dmyMatch = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
    if (dmyMatch) {
      const [, day, month, year] = dmyMatch;
      return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    }
    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
    const d = new Date();
    d.setDate(d.getDate() + defaultDaysAhead);
    return d.toISOString().slice(0, 10);
  };

  // Helper to flexibly find cell values from Excel row regardless of casing, whitespace, or aliases
  const getExcelRowVal = (row: any, candidates: string[], fallback: string = ''): any => {
    for (const c of candidates) {
      if (row[c] !== undefined && row[c] !== null && String(row[c]).trim() !== '') {
        return row[c];
      }
    }
    const keys = Object.keys(row);
    for (const c of candidates) {
      const normC = c.toLowerCase().replace(/[^a-z0-9]/g, '');
      const matchedKey = keys.find(k => k.toLowerCase().replace(/[^a-z0-9]/g, '') === normC);
      if (matchedKey && row[matchedKey] !== undefined && row[matchedKey] !== null && String(row[matchedKey]).trim() !== '') {
        return row[matchedKey];
      }
    }
    return fallback;
  };

  // Handle User Uploading their own Excel file (.xlsx / .xls / .csv)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportFileName(file.name);
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        const buffer = evt.target?.result as ArrayBuffer;
        if (!buffer || buffer.byteLength === 0) {
          Swal.fire({
            icon: 'error',
            title: 'File Kosong',
            text: 'File yang Anda pilih tidak memiliki data atau berukuran 0 bytes.'
          });
          return;
        }

        const data = new Uint8Array(buffer);
        const wb = XLSX.read(data, { type: 'array', cellDates: true });
        
        if (!wb.SheetNames || wb.SheetNames.length === 0) {
          Swal.fire({
            icon: 'warning',
            title: 'Sheet Tidak Ditemukan',
            text: 'Buku kerja Excel tidak memiliki lembar kerja (worksheet).'
          });
          return;
        }

        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        const rawJson: any[] = XLSX.utils.sheet_to_json(ws, { defval: '' });

        if (!rawJson || rawJson.length === 0) {
          Swal.fire({
            icon: 'warning',
            title: 'Spreadsheet Kosong',
            text: 'Tidak ada baris data tugas yang ditemukan pada sheet pertama file Excel Anda. Pastikan baris data memiliki header kolom yang jelas.'
          });
          return;
        }

        const todayStr = new Date().toISOString().slice(0, 10);
        const mapped: TugasItem[] = rawJson.map((row, idx) => {
          const rawId = getExcelRowVal(row, ['ID Tugas', 'ID', 'Id', 'id', 'Kode Tugas', 'Tugas ID']);
          const id = rawId ? String(rawId).trim() : `TGS-IMP-${Date.now()}-${String(idx + 1).padStart(4, '0')}`;
          
          const kode = String(getExcelRowVal(row, ['Kode Modul', 'Kode', 'kode', 'KODE', 'Kode Sub Tugas', 'Unit Code'], '')).trim();
          
          const rawKelas = String(getExcelRowVal(row, ['Kelas', 'Rombel', 'kelas', 'rombel', 'Tingkat Kelas', 'Tingkat', 'Class'], '4')).trim();
          const cleanClass = formatClassNumber(rawKelas) || rawKelas.replace(/\D/g, '') || '4';
          
          const paket = String(getExcelRowVal(row, ['Paket', 'paket'], '')).trim() || (() => {
            const kStr = String(cleanClass || '');
            return (kStr.startsWith('4') || kStr.startsWith('5') || kStr.startsWith('6')) ? 'A' : (kStr.startsWith('7') || kStr.startsWith('8') || kStr.startsWith('9')) ? 'B' : 'C';
          })();
          
          const mapel = String(getExcelRowVal(row, ['Mata Pelajaran', 'Mapel', 'mapel', 'MATA PELAJARAN', 'Subjek'], 'Umum')).trim();
          const judul = String(getExcelRowVal(row, ['Judul / Unit Pembelajaran', 'Judul', 'judul', 'Unit Pembelajaran', 'Tema', 'Materi', 'Sub Bab', 'Topik', 'Nama Tugas'], `Tugas Materi ${idx + 1}`)).trim();
          
          const rawMulai = getExcelRowVal(row, ['Tanggal Mulai', 'Mulai', 'Tanggal Mulai KBM', 'Start Date', 'Tanggal']);
          const tanggalMulai = rawMulai ? parseExcelDate(rawMulai, 0) : todayStr;

          const rawTenggat = getExcelRowVal(row, ['Tenggat Waktu', 'Tenggat', 'tenggat', 'Deadline', 'Batas Waktu', 'Due Date', 'Jadwal']);
          const tenggat = rawTenggat ? parseExcelDate(rawTenggat, 7) : (() => {
            const d = new Date();
            d.setDate(d.getDate() + (idx % 14 + 5));
            return d.toISOString().slice(0, 10);
          })();

          const rawStatus = String(getExcelRowVal(row, ['Status Pengumpulan', 'Status Tugas', 'Status', 'status'], '')).trim();
          let status: 'Aktif' | 'Menunggu' | 'Selesai' | 'Tidak Aktif' = 'Aktif';
          const lowerSt = rawStatus.toLowerCase();
          if (lowerSt.includes('selesai') || lowerSt.includes('acc')) {
            status = 'Selesai';
          } else if (lowerSt.includes('tunggu') || lowerSt.includes('menunggu')) {
            status = 'Menunggu';
          } else if (lowerSt.includes('tidak') || lowerSt.includes('non') || lowerSt.includes('tutup') || lowerSt.includes('kadaluarsa')) {
            status = 'Tidak Aktif';
          } else if (lowerSt.includes('aktif')) {
            status = 'Aktif';
          } else {
            if (todayStr >= tanggalMulai && todayStr <= tenggat) {
              status = 'Aktif';
            } else {
              status = 'Tidak Aktif';
            }
          }

          const kategori = String(getExcelRowVal(row, ['Kategori', 'kategori', 'Jenis'], 'Kuis Pilihan Ganda (Auto-Grading)')).trim();
          const deskripsi = String(getExcelRowVal(row, ['Deskripsi', 'deskripsi', 'Petunjuk', 'Keterangan'], `Tugas Silabus ${mapel} Kelas ${cleanClass} - ${judul}`)).trim();
          const semester = String(getExcelRowVal(row, ['Semester', 'semester'], 'Ganjil')).trim();
          
          const kumpul = Number(getExcelRowVal(row, ['Jumlah Terkumpul', 'kumpul', 'Terkumpul'], '0')) || 0;
          const totalSiswa = Number(getExcelRowVal(row, ['Total Siswa', 'totalSiswa', 'Siswa'], '32')) || 32;
          const avg = Number(getExcelRowVal(row, ['Rata-rata Nilai', 'avg', 'Nilai Rata-rata', 'Nilai'], '0')) || 0;

          let soalList: any[] = [];
          const rawSoalList = row['soalList'];
          const rawSoalJson = row['SoalJSON'] || row['soalJson'] || row['soal_json'];
          if (Array.isArray(rawSoalList)) {
            soalList = rawSoalList;
          } else if (rawSoalJson) {
            try {
              soalList = typeof rawSoalJson === 'string' ? JSON.parse(rawSoalJson) : rawSoalJson;
            } catch {
              soalList = [];
            }
          }

          return {
            id,
            kodeModul: kode,
            paket,
            kelas: cleanClass,
            tingkatKelas: formatClassLabel(cleanClass, true) || `Kelas ${cleanClass}`,
            semester,
            mapel,
            judul,
            tanggalMulai,
            tenggat,
            kategori,
            deskripsi,
            kumpul,
            totalSiswa,
            status,
            isAccGuru: status === 'Selesai',
            statusAcc: status === 'Selesai',
            avg,
            createdAt: todayStr,
            isAutoGrading: false,
            soalList
          };
        });

        setImportParsedData(mapped);
        setImportModalOpen(true);
      } catch (err: any) {
        console.error('Parse Excel error:', err);
        Swal.fire({
          icon: 'error',
          title: 'Gagal Membaca File Excel',
          text: `Pastikan file dalam format .xlsx, .xls, atau .csv yang valid. Detail: ${err?.message || 'Format tidak didukung'}`
        });
      }
    };

    reader.onerror = (err) => {
      console.error('FileReader error:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Membuka File',
        text: 'Terjadi kesalahan saat membaca file dari komputer Anda.'
      });
    };

    reader.readAsArrayBuffer(file);
    // Reset file input so user can choose same file again if needed
    e.target.value = '';
  };

  // Commit imported rows to state and local storage
  const handleCommitImport = (mode: 'replace' | 'merge') => {
    if (importParsedData.length === 0) return;
    setIsImporting(true);

    setTimeout(() => {
      let finalData: TugasItem[] = [];
      if (mode === 'replace') {
        finalData = importParsedData;
      } else {
        // Merge without duplicate IDs
        const existingIds = new Set(tugasList.map(t => t.id));
        const newOnes = importParsedData.map((d, i) => {
          if (existingIds.has(d.id)) {
            return { ...d, id: `TGS-IMP-${Date.now()}-${i + 1}` };
          }
          return d;
        });
        finalData = [...tugasList, ...newOnes];
      }

      saveTugasList(finalData);
      setIsImporting(false);
      setImportModalOpen(false);
      const count = importParsedData.length;
      setImportParsedData([]);
      setCurrentPage(1);

      Swal.fire({
        title: 'Impor Excel Berhasil! 🎉',
        text: `Berhasil mengimpor ${count} tugas KBM ke sistem. Total sekarang: ${finalData.length} tugas aktif.`,
        icon: 'success',
        timer: 3000,
        showConfirmButton: false
      });
      setSyncToast(`Sukses mengimpor ${count} baris tugas dari Excel! Total sekarang ${finalData.length} tugas.`);
      setTimeout(() => setSyncToast(null), 4000);
    }, 300);
  };

  // Live clock update every 60s & click-outside handler for deadline notification popover
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!showDeadlinePopover) return;
    const handleOutside = (ev: MouseEvent) => {
      if (deadlinePopoverRef.current && !deadlinePopoverRef.current.contains(ev.target as Node)) {
        setShowDeadlinePopover(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showDeadlinePopover]);

  // Daftar tugas dengan tenggat waktu kurang dari 24 jam
  const urgentDeadlineTasks = useMemo(() => {
    return tugasList
      .map((task) => ({
        task,
        info: getDeadlineReminderInfo(task, nowMs)
      }))
      .filter((item) => item.info.isUrgent)
      .sort((a, b) => a.info.remainingMs - b.info.remainingMs);
  }, [tugasList, nowMs]);

  const urgentTaskIdSet = useMemo(() => {
    return new Set(urgentDeadlineTasks.map((u) => u.task.id));
  }, [urgentDeadlineTasks]);

  // Filtered Tugas List with Paket, Class & Semester support
  const filteredTugas = useMemo(() => {
    return tugasList.filter((t) => {
      const q = String(searchTerm || '').toLowerCase();
      const judul = String(t.judul || '').toLowerCase();
      const mapel = String(t.mapel || '').toLowerCase();
      const kelas = String(t.kelas || '').toLowerCase();
      const kode = String(t.kodeModul || '').toLowerCase();

      const matchesQ = !searchTerm || judul.includes(q) || mapel.includes(q) || kelas.includes(q) || kode.includes(q);
      const matchesKelas = isTaskMatchingClass(t, filterKelas);
      const resolvedSt = getResolvedTaskStatus(t);
      const matchesStatus = !filterStatus || filterStatus === 'SEMUA' || resolvedSt === filterStatus || t.status === filterStatus;
      const matchesKategori = !filterKategori || t.kategori === filterKategori;
      
      const tKelasStr = String(t.kelas || '');
      const matchesPaket = filterPaket === 'SEMUA' || t.paket === filterPaket || 
        (filterPaket === 'A' && (tKelasStr.startsWith('4') || tKelasStr.startsWith('5') || tKelasStr.startsWith('6'))) ||
        (filterPaket === 'B' && (tKelasStr.startsWith('7') || tKelasStr.startsWith('8') || tKelasStr.startsWith('9'))) ||
        (filterPaket === 'C' && (tKelasStr.startsWith('10') || tKelasStr.startsWith('11') || tKelasStr.startsWith('12')));
      
      const matchesSemester = filterSemester === 'SEMUA' || t.semester === filterSemester;
      const matchesUrgent = !filterUrgentDeadline || urgentTaskIdSet.has(t.id);

      return matchesQ && matchesKelas && matchesStatus && matchesKategori && matchesPaket && matchesSemester && matchesUrgent;
    });
  }, [tugasList, searchTerm, filterKelas, filterStatus, filterKategori, filterPaket, filterSemester, filterUrgentDeadline, urgentTaskIdSet]);

  // Pagination Calculations
  const totalPages = Math.max(1, Math.ceil(filteredTugas.length / (pageSize || 50)));
  const paginatedTugas = useMemo(() => {
    if (pageSize >= 9999) return filteredTugas;
    const start = (currentPage - 1) * pageSize;
    return filteredTugas.slice(start, start + pageSize);
  }, [filteredTugas, currentPage, pageSize]);

  // Reset to page 1 whenever filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterKelas, filterStatus, filterKategori, filterPaket, filterSemester, filterUrgentDeadline, pageSize]);

  // Dynamic Statistics
  const stats = useMemo(() => {
    const totalTugas = tugasList.length;
    let tugasAktif = 0;
    let tugasMenunggu = 0;
    let tugasSelesai = 0;
    let tugasTidakAktif = 0;
    
    let totalKumpul = 0;
    let totalTarget = 0;
    let sumAvg = 0;
    let countAvg = 0;

    tugasList.forEach(t => {
      const st = getResolvedTaskStatus(t);
      if (st === 'Aktif') tugasAktif++;
      else if (st === 'Menunggu') tugasMenunggu++;
      else if (st === 'Selesai') tugasSelesai++;
      else if (st === 'Tidak Aktif') tugasTidakAktif++;

      totalKumpul += Number(t.kumpul || 0);
      totalTarget += Number(t.totalSiswa || 0);
      if (t.avg && t.avg > 0) {
        sumAvg += Number(t.avg);
        countAvg += 1;
      }
    });

    const tingkatPenyerahan = totalTarget > 0 ? ((totalKumpul / totalTarget) * 100).toFixed(1) : '0';
    const overallAvg = countAvg > 0 ? (sumAvg / countAvg).toFixed(1) : '-';

    return {
      totalTugas,
      tugasAktif,
      tugasSelesai,
      totalKumpul,
      tingkatPenyerahan,
      overallAvg
    };
  }, [tugasList]);

  // Set default selected task for submission tab if not set
  useEffect(() => {
    if (tugasList.length > 0 && !selectedTugasId) {
      setSelectedTugasId(tugasList[0].id);
    }
  }, [tugasList, selectedTugasId]);

  // Dynamic Silabus & Kurikulum State (Loaded from MASTER_SILABUS & KURIKULUM_MODUL Sheets / Local DB)
  const [silabusRows, setSilabusRows] = useState<SilabusItemRow[]>(() => {
    const fromDb = db.get('master_silabus');
    return (fromDb && Array.isArray(fromDb)) ? fromDb : [];
  });

  const [kurikulumModulList, setKurikulumModulList] = useState<KurikulumModulItem[]>(() => {
    const fromDb = db.get('kurikulum_modul');
    return (fromDb && Array.isArray(fromDb)) ? fromDb : [];
  });

  const [isSyncingSheets, setIsSyncingSheets] = useState(false);
  const [isUploadingSheets, setIsUploadingSheets] = useState(false);
  const [isFromSpreadsheet, setIsFromSpreadsheet] = useState<boolean>(() => {
    const fromDb = db.get('master_silabus');
    return !!(fromDb && Array.isArray(fromDb) && fromDb.length > 0);
  });

  // Modal to Add / Edit Silabus Row
  const [silabusModalMode, setSilabusModalMode] = useState<'add' | 'edit' | null>(null);
  const [selectedSilabusItem, setSelectedSilabusItem] = useState<any | null>(null);
  const [silabusForm, setSilabusForm] = useState({
    no: 1,
    kodePaket: 'MOD-A4',
    kelas: '4',
    semester: 'Ganjil',
    mataPelajaran: 'Bahasa Indonesia',
    sing: 'BI',
    modul: 1,
    temaModul: '',
    subKe: 1,
    kodeSubTugas: 'BI-A4-1-1',
    topikSubTugas: '',
    status: 'Tersedia'
  });

  // Auto fetch from Google Sheets in background on component mount
  useEffect(() => {
    const fetchLiveCurriculumData = async () => {
      try {
        const scriptUrl = settings?.scriptUrl || settings?.gasUrl || getStoredGasUrl() || (db.getSingle('profil_sekolah') as any)?.gasUrl || (db.getSingle('profil_sekolah') as any)?.scriptUrl || DEFAULT_APP_CONFIG.gasUrl;
        if (!scriptUrl) return;

        // Fetch KURIKULUM_MODUL
        const resModul = await fetchFromGAS(scriptUrl, {
          action: 'GET_SHEET',
          sheetName: 'KURIKULUM_MODUL'
        });
        let pulledModul: any[] = [];
        if (resModul && resModul.data && Array.isArray(resModul.data) && resModul.data.length > 0) {
          pulledModul = resModul.data;
        } else if (resModul && Array.isArray(resModul) && resModul.length > 0) {
          pulledModul = resModul;
        }
        if (pulledModul.length > 0) {
          const validation = validateKurikulumModulSchema(pulledModul);
          if (validation.validatedData && validation.validatedData.length > 0) {
            db.set('kurikulum_modul', validation.validatedData, { skipPush: true });
            setKurikulumModulList(validation.validatedData);
          }
        }

        // Fetch MASTER_SILABUS
        const resSilabus = await fetchFromGAS(scriptUrl, {
          action: 'GET_SHEET',
          sheetName: 'MASTER_SILABUS'
        });
        let pulledSilabus: any[] = [];
        if (resSilabus && resSilabus.data && Array.isArray(resSilabus.data) && resSilabus.data.length > 0) {
          pulledSilabus = resSilabus.data;
        } else if (resSilabus && Array.isArray(resSilabus) && resSilabus.length > 0) {
          pulledSilabus = resSilabus;
        }
        if (pulledSilabus.length > 0) {
          const silabusValidation = validateMasterSilabusSchema(pulledSilabus);
          if (silabusValidation.validatedData && silabusValidation.validatedData.length > 0) {
            // Ambil referensi berkas lokal & LocalStorage agar tautan berkas tidak tertimpa/hilang
            const existingLocal = (db.get('master_silabus') || []) as any[];
            let persistedStorageLinks: Record<string, any> = {};
            try {
              const stored = localStorage.getItem('sista_silabus_file_links');
              if (stored) persistedStorageLinks = JSON.parse(stored);
            } catch {
              persistedStorageLinks = {};
            }

            const localFileMap = new Map<string, any>();
            existingLocal.forEach(item => {
              const kId = String(item.id || '').trim();
              const kNo = String(item.no || '').trim();
              const kKode = String(item.kodeSubTugas || '').trim();
              const fileData = {
                fileUrl: item.fileUrl || item.FileUrl || item.pdfUrl || '',
                fileName: item.fileName || item.FileName || '',
                directUrl: item.directUrl || item.DirectUrl || '',
                driveId: item.driveId || item.DriveId || '',
                uploadedAt: item.uploadedAt || ''
              };
              if (fileData.fileUrl) {
                if (kId) localFileMap.set(kId, fileData);
                if (kNo) localFileMap.set(`NO_${kNo}`, fileData);
                if (kKode) localFileMap.set(kKode, fileData);
              }
            });

            // Sinkronkan juga dari LocalStorage ke localFileMap
            Object.keys(persistedStorageLinks).forEach(k => {
              const val = persistedStorageLinks[k];
              if (val && val.fileUrl && !localFileMap.has(k)) {
                localFileMap.set(k, val);
              }
            });

            const mergedSilabus = silabusValidation.validatedData.map(row => {
              const kId = String(row.id || '').trim();
              const kNo = String(row.no || '').trim();
              const kKode = String(row.kodeSubTugas || '').trim();
              const matchedLocal = (kId && localFileMap.get(kId)) || (kNo && localFileMap.get(`NO_${kNo}`)) || (kKode && localFileMap.get(kKode));
              
              if (matchedLocal && !row.fileUrl) {
                return {
                  ...row,
                  fileUrl: matchedLocal.fileUrl,
                  FileUrl: matchedLocal.fileUrl,
                  pdfUrl: matchedLocal.fileUrl,
                  fileName: row.fileName || matchedLocal.fileName,
                  directUrl: row.directUrl || matchedLocal.directUrl,
                  driveId: row.driveId || matchedLocal.driveId,
                  uploadedAt: row.uploadedAt || matchedLocal.uploadedAt
                };
              }

              // Jika remote row membawa link baru, simpan ke memori persisten (hindari data: base64 besar)
              if (row.fileUrl && !row.fileUrl.startsWith('data:') && row.fileUrl.length <= 2000 && (kId || kNo || kKode)) {
                const linkEntry = {
                  id: kId,
                  no: kNo,
                  fileUrl: row.fileUrl,
                  fileName: row.fileName,
                  directUrl: row.directUrl,
                  driveId: row.driveId,
                  uploadedAt: row.uploadedAt || new Date().toISOString()
                };
                if (kId) persistedStorageLinks[kId] = linkEntry;
                if (kNo) persistedStorageLinks[`NO_${kNo}`] = linkEntry;
                if (kKode) persistedStorageLinks[kKode] = linkEntry;
              }

              return row;
            });

            try {
              localStorage.setItem('sista_silabus_file_links', JSON.stringify(persistedStorageLinks));
            } catch {
              try {
                localStorage.removeItem('sista_cached_drive_modul_files');
                localStorage.setItem('sista_silabus_file_links', JSON.stringify(persistedStorageLinks));
              } catch {
                // ignore
              }
            }

            db.set('master_silabus', mergedSilabus, { skipPush: true });
            setSilabusRows(mergedSilabus);
            setIsFromSpreadsheet(true);
          }
        }
      } catch (err) {
        console.warn("Background auto-sync for curriculum modul/silabus:", err);
      }
    };

    fetchLiveCurriculumData();
  }, [settings?.scriptUrl, settings?.gasUrl]);
  useEffect(() => {
    const handleUpdate = (e?: any) => {
      const detailKey = e?.detail?.key;
      if (!detailKey || detailKey === 'master_silabus' || detailKey === 'kurikulum_modul') {
        const fromDbSilabus = db.get('master_silabus');
        if (fromDbSilabus && Array.isArray(fromDbSilabus)) {
          setSilabusRows(fromDbSilabus);
          setIsFromSpreadsheet(fromDbSilabus.length > 0);
        }
        const fromDbModul = db.get('kurikulum_modul');
        if (fromDbModul && Array.isArray(fromDbModul)) {
          setKurikulumModulList(fromDbModul);
        }
      }
      if (!detailKey || detailKey === 'tugas_kbm' || detailKey === 'assignments') {
        const fromDbTugas = (db.get('tugas_kbm') || db.get('assignments')) as TugasItem[];
        if (fromDbTugas && Array.isArray(fromDbTugas)) {
          setTugasList(fromDbTugas);
        }
      }
      if (!detailKey || detailKey === 'hasil_tugas_kbm' || detailKey === 'assignment_submissions') {
        const fromDbSubs = (db.get('hasil_tugas_kbm') || db.get('assignment_submissions')) as SubmissionItem[];
        if (fromDbSubs && Array.isArray(fromDbSubs)) {
          setSubmissions(fromDbSubs);
        }
      }
    };
    window.addEventListener('erp-db-updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('erp-db-updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  // Helper to Pull Live Silabus & Modul from Google Spreadsheet
  const handlePullSilabusFromSpreadsheet = async () => {
    setIsSyncingSheets(true);
    setSyncToast('Menghubungi Google Apps Script untuk menarik data...');
    try {
      const scriptUrl = settings?.scriptUrl || settings?.gasUrl || getStoredGasUrl() || (db.getSingle('profil_sekolah') as any)?.gasUrl || (db.getSingle('profil_sekolah') as any)?.scriptUrl || DEFAULT_APP_CONFIG.gasUrl;
      if (!scriptUrl) {
        alert('URL Google Apps Script belum dikonfigurasi. Silakan simpan URL Web App Anda di menu Pengaturan.');
        return;
      }
      
      const resSilabus = await fetchFromGAS(scriptUrl, {
        action: 'GET_SHEET',
        sheetName: 'MASTER_SILABUS'
      });

      let pulledSilabus: any[] = [];
      if (resSilabus && resSilabus.data && Array.isArray(resSilabus.data) && resSilabus.data.length > 0) {
        pulledSilabus = resSilabus.data;
      } else if (resSilabus && Array.isArray(resSilabus)) {
        pulledSilabus = resSilabus;
      }

      const resModul = await fetchFromGAS(scriptUrl, {
        action: 'GET_SHEET',
        sheetName: 'KURIKULUM_MODUL'
      });

      let pulledModul: any[] = [];
      if (resModul && resModul.data && Array.isArray(resModul.data) && resModul.data.length > 0) {
        pulledModul = resModul.data;
      } else if (resModul && Array.isArray(resModul)) {
        pulledModul = resModul;
      }

      if (pulledSilabus.length > 0) {
        const silabusValidation = validateMasterSilabusSchema(pulledSilabus);
        const existingLocal = (db.get('master_silabus') || []) as any[];
        let persistedStorageLinks: Record<string, any> = {};
        try {
          const stored = localStorage.getItem('sista_silabus_file_links');
          if (stored) persistedStorageLinks = JSON.parse(stored);
        } catch {
          persistedStorageLinks = {};
        }

        const localFileMap = new Map<string, any>();
        existingLocal.forEach(item => {
          const kId = String(item.id || '').trim();
          const kNo = String(item.no || '').trim();
          const kKode = String(item.kodeSubTugas || '').trim();
          const fileData = {
            fileUrl: item.fileUrl || item.FileUrl || item.pdfUrl || '',
            fileName: item.fileName || item.FileName || '',
            directUrl: item.directUrl || item.DirectUrl || '',
            driveId: item.driveId || item.DriveId || '',
            uploadedAt: item.uploadedAt || ''
          };
          if (fileData.fileUrl) {
            if (kId) localFileMap.set(kId, fileData);
            if (kNo) localFileMap.set(`NO_${kNo}`, fileData);
            if (kKode) localFileMap.set(kKode, fileData);
          }
        });

        Object.keys(persistedStorageLinks).forEach(k => {
          const val = persistedStorageLinks[k];
          if (val && val.fileUrl && !localFileMap.has(k)) {
            localFileMap.set(k, val);
          }
        });

        const mergedSilabus = silabusValidation.validatedData.map(row => {
          const kId = String(row.id || '').trim();
          const kNo = String(row.no || '').trim();
          const kKode = String(row.kodeSubTugas || '').trim();
          const matchedLocal = (kId && localFileMap.get(kId)) || (kNo && localFileMap.get(`NO_${kNo}`)) || (kKode && localFileMap.get(kKode));
          
          if (matchedLocal && !row.fileUrl) {
            return {
              ...row,
              fileUrl: matchedLocal.fileUrl,
              FileUrl: matchedLocal.fileUrl,
              pdfUrl: matchedLocal.fileUrl,
              fileName: row.fileName || matchedLocal.fileName,
              directUrl: row.directUrl || matchedLocal.directUrl,
              driveId: row.driveId || matchedLocal.driveId,
              uploadedAt: row.uploadedAt || matchedLocal.uploadedAt
            };
          }

          if (row.fileUrl && !row.fileUrl.startsWith('data:') && row.fileUrl.length <= 2000 && (kId || kNo || kKode)) {
            const linkEntry = {
              id: kId,
              no: kNo,
              fileUrl: row.fileUrl,
              fileName: row.fileName,
              directUrl: row.directUrl,
              driveId: row.driveId,
              uploadedAt: row.uploadedAt || new Date().toISOString()
            };
            if (kId) persistedStorageLinks[kId] = linkEntry;
            if (kNo) persistedStorageLinks[`NO_${kNo}`] = linkEntry;
            if (kKode) persistedStorageLinks[kKode] = linkEntry;
          }

          return row;
        });

        try {
          localStorage.setItem('sista_silabus_file_links', JSON.stringify(persistedStorageLinks));
        } catch {
          try {
            localStorage.removeItem('sista_cached_drive_modul_files');
            localStorage.setItem('sista_silabus_file_links', JSON.stringify(persistedStorageLinks));
          } catch {
            // ignore
          }
        }

        db.set('master_silabus', mergedSilabus);
        setSilabusRows(mergedSilabus);
        setIsFromSpreadsheet(true);
      }
      if (pulledModul.length > 0) {
        db.set('kurikulum_modul', pulledModul);
        setKurikulumModulList(pulledModul);
      }

      if (pulledSilabus.length === 0 && pulledModul.length === 0) {
        setSyncToast('Sheet MASTER_SILABUS & KURIKULUM_MODUL di spreadsheet masih kosong. Silakan gunakan tombol "Unggah ke Spreadsheet".');
      } else {
        setSyncToast(`Berhasil menarik ${pulledSilabus.length || silabusRows.length} data Silabus & ${pulledModul.length || kurikulumModulList.length} Modul langsung dari Google Spreadsheet!`);
      }
      setTimeout(() => setSyncToast(null), 5000);
    } catch (err: any) {
      console.error("Error pulling silabus:", err);
      alert('Gagal mengambil data dari Google Spreadsheet:\n' + (err?.message || err) + '\n\nPastikan URL Web App Google Apps Script telah disetel dan di-deploy dengan hak akses "Anyone".');
    } finally {
      setIsSyncingSheets(false);
    }
  };

  // Helper to Push Live Silabus & Modul dataset to Google Spreadsheet
  const handlePushSilabusToSpreadsheet = async () => {
    const totalSilabus = silabusRows.length;
    const totalModul = kurikulumModulList.length;

    if (!confirm(`Unggah ${totalSilabus} Sub-Tugas Silabus dan ${totalModul} Modul ke Google Spreadsheet (sheet MASTER_SILABUS & KURIKULUM_MODUL)?`)) {
      return;
    }
    
    setIsUploadingSheets(true);
    setSyncToast('Menyiapkan data dan menghubungkan ke Google Apps Script...');
    
    try {
      const scriptUrl = settings?.scriptUrl || settings?.gasUrl || getStoredGasUrl() || (db.getSingle('profil_sekolah') as any)?.gasUrl || (db.getSingle('profil_sekolah') as any)?.scriptUrl || DEFAULT_APP_CONFIG.gasUrl;
      if (!scriptUrl) {
        alert('URL Google Apps Script belum dikonfigurasi. Silakan simpan URL Web App Anda di menu Pengaturan.');
        return;
      }

      // 1. Simpan ke database lokal terlebih dahulu agar selalu aman
      db.set('master_silabus', silabusRows);
      db.set('kurikulum_modul', kurikulumModulList);

      // Cache tautan file persisten dari LocalStorage untuk mencegah kehilangan link
      let persistedStorageLinks: Record<string, any> = {};
      try {
        const stored = localStorage.getItem('sista_silabus_file_links');
        if (stored) persistedStorageLinks = JSON.parse(stored);
      } catch {
        persistedStorageLinks = {};
      }

      // 2. Format 15+2 kolom standar MASTER_SILABUS dengan proteksi tautan berkas
      const cleanSilabusRows = silabusRows.map((r, idx) => {
        const kId = String(r.id || '').trim();
        const kNo = String(r.no || idx + 1).trim();
        const kKode = String(r.kodeSubTugas || '').trim();
        const fallback = (kId && persistedStorageLinks[kId]) || (kNo && (persistedStorageLinks[kNo] || persistedStorageLinks[`NO_${kNo}`])) || (kKode && persistedStorageLinks[kKode]);
        const fileUrl = r.fileUrl || r.FileUrl || r.pdfUrl || r.PdfUrl || r.linkMateri || fallback?.fileUrl || '';
        const fileName = r.fileName || r.FileName || fallback?.fileName || (fileUrl ? `Modul_${r.no || idx + 1}_${r.NamaMapel || r.mataPelajaran || 'Silabus'}.pdf` : '');

        return {
          id: r.id || `MS-${r.no || idx + 1}-${r.subKe || '1'}-${idx + 1}`,
          no: Number(r.no) || idx + 1,
          kodeJenjang: r.kodeJenjang || r.kodePaket || r.namaModulLengkap || '',
          Jenjang: r.Jenjang || r.paket || (['4', '5', '6'].includes(String(r.kelas)) ? 'A' : ['7', '8', '9'].includes(String(r.kelas)) ? 'B' : 'C'),
          kelas: r.kelas || '',
          semester: r.semester || 'SM-I',
          kodeMapel: r.kodeMapel || r.singkatan || r.sing || '',
          NamaMapel: r.NamaMapel || r.mataPelajaran || r.mapel || '',
          noModul: r.noModul || r.modulNo || r.noModulAngka || r.modul || 1,
          temaModul: r.temaModul || r.namaModulBab || r.babUnit || '',
          subKe: r.subKe || `Unit ${r.noSubModul || 1}`,
          kodeSubTugas: r.kodeSubTugas || r.singkatanDanJudul || '',
          topikSubTugas: r.topikSubTugas || r.judulSubModul || '',
          status: r.status || r.statusSoal || 'Tersedia',
          keterangan: r.keterangan || r.catatan || '',
          fileUrl,
          fileName
        };
      });

      // 3. Format 11 kolom standar KURIKULUM_MODUL
      const cleanModulRows = kurikulumModulList.map((m, idx) => ({
        id: m.id || `MOD-${idx + 1}`,
        noModul: m.noModul || m.modulNo || idx + 1,
        kodeModul: m.kodeModul || m.kode || '',
        judulModul: m.judulModul || m.nama || m.temaModul || '',
        kodeMapel: m.kodeMapel || m.singkatan || m.singkatanMapel || '',
        NamaMapel: m.NamaMapel || m.mataPelajaran || m.mapel || '',
        Jenjang: m.Jenjang || m.paket || '',
        kelas: m.kelas || '',
        semester: m.semester || '',
        Unit: m.Unit || m.babUnit || '',
        materiPokok: m.materiPokok ? (Array.isArray(m.materiPokok) ? m.materiPokok.join(', ') : String(m.materiPokok)) : ''
      }));

      setSyncToast(`[1/2] Mengunggah ${cleanSilabusRows.length} data MASTER_SILABUS...`);

      // 4. Kirim MASTER_SILABUS (dengan batching bila jumlah baris besar)
      const BATCH_SIZE = 300;
      if (cleanSilabusRows.length <= BATCH_SIZE) {
        const resSilabus = await fetchFromGAS(scriptUrl, {
          action: 'SYNC_SHEET',
          sheetName: 'MASTER_SILABUS',
          table: 'MASTER_SILABUS',
          data: cleanSilabusRows,
          append: false
        });
        if (resSilabus?.status === 'error' || resSilabus?.error) {
          throw new Error(resSilabus.message || resSilabus.error || 'Gagal sinkron MASTER_SILABUS');
        }
      } else {
        // First batch: clear and insert
        const firstChunk = cleanSilabusRows.slice(0, BATCH_SIZE);
        await fetchFromGAS(scriptUrl, {
          action: 'SYNC_SHEET',
          sheetName: 'MASTER_SILABUS',
          table: 'MASTER_SILABUS',
          data: firstChunk,
          append: false
        });

        // Remaining batches: append
        for (let i = BATCH_SIZE; i < cleanSilabusRows.length; i += BATCH_SIZE) {
          const chunk = cleanSilabusRows.slice(i, i + BATCH_SIZE);
          setSyncToast(`[1/2] Mengunggah MASTER_SILABUS baris ${i + 1} - ${Math.min(i + BATCH_SIZE, cleanSilabusRows.length)}...`);
          await fetchFromGAS(scriptUrl, {
            action: 'SYNC_SHEET',
            sheetName: 'MASTER_SILABUS',
            table: 'MASTER_SILABUS',
            data: chunk,
            append: true
          });
        }
      }

      setSyncToast(`[2/2] Mengunggah ${cleanModulRows.length} data KURIKULUM_MODUL...`);

      // 5. Kirim KURIKULUM_MODUL
      if (cleanModulRows.length <= BATCH_SIZE) {
        const resModul = await fetchFromGAS(scriptUrl, {
          action: 'SYNC_SHEET',
          sheetName: 'KURIKULUM_MODUL',
          table: 'KURIKULUM_MODUL',
          data: cleanModulRows,
          append: false
        });
        if (resModul?.status === 'error' || resModul?.error) {
          throw new Error(resModul.message || resModul.error || 'Gagal sinkron KURIKULUM_MODUL');
        }
      } else {
        const firstModulChunk = cleanModulRows.slice(0, BATCH_SIZE);
        await fetchFromGAS(scriptUrl, {
          action: 'SYNC_SHEET',
          sheetName: 'KURIKULUM_MODUL',
          table: 'KURIKULUM_MODUL',
          data: firstModulChunk,
          append: false
        });

        for (let i = BATCH_SIZE; i < cleanModulRows.length; i += BATCH_SIZE) {
          const chunk = cleanModulRows.slice(i, i + BATCH_SIZE);
          setSyncToast(`[2/3] Mengunggah KURIKULUM_MODUL baris ${i + 1} - ${Math.min(i + BATCH_SIZE, cleanModulRows.length)}...`);
          await fetchFromGAS(scriptUrl, {
            action: 'SYNC_SHEET',
            sheetName: 'KURIKULUM_MODUL',
            table: 'KURIKULUM_MODUL',
            data: chunk,
            append: true
          });
        }
      }

      // 6. Auto-Formulasikan dan Kirim Sheet CP_ATP (9 Kolom Standar)
      setSyncToast(`[3/3] Memformulasikan dan mengunggah data CP_ATP...`);
      const synthesizedCpAtp = generateCpAtpListFromKurikulumModul(kurikulumModulList, silabusRows);
      db.set('cp_atp', synthesizedCpAtp);

      const cleanCpAtpRows = synthesizedCpAtp.map((item, idx) => ({
        CpaID: item.CpaID || `CP-${idx + 1}`,
        Mapel: item.Mapel || 'Umum',
        Fase: item.Fase || 'Fase B',
        Elemen: item.Elemen || 'Pemahaman Konsep',
        CapaianPembelajaran: item.CapaianPembelajaran || '-',
        TujuanPembelajaran: item.TujuanPembelajaran || '-',
        AlurTujuan: item.AlurTujuan || '-',
        Kelas: item.Kelas || 'Kelas 4',
        Semester: item.Semester || 'Ganjil'
      }));

      if (cleanCpAtpRows.length > 0) {
        await fetchFromGAS(scriptUrl, {
          action: 'SYNC_SHEET',
          sheetName: 'CP_ATP',
          table: 'CP_ATP',
          data: cleanCpAtpRows,
          append: false
        });
      }

      setIsFromSpreadsheet(true);
      setSyncToast(`Sukses! ${cleanSilabusRows.length} Silabus, ${cleanModulRows.length} Modul & ${cleanCpAtpRows.length} CP/ATP berhasil diunggah ke Google Spreadsheet!`);
      setTimeout(() => setSyncToast(null), 6000);
      alert(`Berhasil!\n\n1. ${cleanSilabusRows.length} baris data MASTER_SILABUS\n2. ${cleanModulRows.length} data KURIKULUM_MODUL\n3. ${cleanCpAtpRows.length} Capaian & Alur Pembelajaran (CP_ATP)\n\nSemua data telah sukses diintegrasikan dan diunggah ke Google Spreadsheet Anda.`);
    } catch (err: any) {
      console.error("Gagal unggah silabus ke spreadsheet:", err);
      const errMsg = err?.message || JSON.stringify(err);
      alert(
        `Pemberitahuan Sinkronisasi:\n${errMsg}\n\n` +
        `Catatan:\n` +
        `1. Data Silabus & Modul telah disimpan dengan aman di database lokal aplikasi.\n` +
        `2. Pastikan Anda telah menerapkan kode Code.gs terbaru di Apps Script dan melakukan Deploy Ulang (Web App -> Anyone).\n` +
        `3. Anda juga dapat menggunakan tombol 'Unduh Excel Master (15 Kolom Rapi)' lalu mengimpornya langsung ke Google Sheets.`
      );
    } finally {
      setIsUploadingSheets(false);
    }
  };

  const handleOpenAddSilabusModal = () => {
    const nextNo = silabusRows.length > 0 ? Math.max(...silabusRows.map(r => Number(r.no) || 0)) + 1 : 1;
    const defaultKelas = silabusKelas !== 'SEMUA' ? silabusKelas : '4';
    const defaultPaket = ['4', '5', '6'].includes(defaultKelas) ? 'A' : ['7', '8', '9'].includes(defaultKelas) ? 'B' : 'C';
    setSilabusForm({
      no: nextNo,
      kodePaket: `MOD-${defaultPaket}${defaultKelas}`,
      kelas: defaultKelas,
      semester: silabusSemester !== 'SEMUA' ? silabusSemester : 'Ganjil',
      mataPelajaran: silabusMapel !== 'SEMUA' ? silabusMapel : 'Bahasa Indonesia',
      sing: 'BI',
      modul: 1,
      temaModul: 'Mengenal Lingkungan Belajar',
      subKe: 1,
      kodeSubTugas: `BI-${defaultPaket}${defaultKelas}-1-${nextNo}`,
      topikSubTugas: '',
      status: 'Tersedia'
    });
    setSelectedSilabusItem(null);
    setSilabusModalMode('add');
  };

  const handleOpenEditSilabusModal = (r: any) => {
    setSelectedSilabusItem(r);
    setSilabusForm({
      no: r.no,
      kodePaket: r.kodePaket || '',
      kelas: String(r.kelas || '4'),
      semester: r.semester || 'Ganjil',
      mataPelajaran: r.mataPelajaran || '',
      sing: r.sing || '',
      modul: Number(r.modul) || 1,
      temaModul: r.temaModul || '',
      subKe: Number(r.subKe) || 1,
      kodeSubTugas: r.kodeSubTugas || '',
      topikSubTugas: r.topikSubTugas || '',
      status: r.status || 'Tersedia'
    });
    setSilabusModalMode('edit');
  };

  const handleSaveSilabusForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!silabusForm.topikSubTugas.trim() || !silabusForm.mataPelajaran.trim()) {
      alert('Mohon isi Mata Pelajaran dan Topik Sub-Tugas.');
      return;
    }

    const calculatedPaket = ['4', '5', '6'].includes(silabusForm.kelas) ? 'A' : ['7', '8', '9'].includes(silabusForm.kelas) ? 'B' : 'C';

    if (silabusModalMode === 'add') {
      const newItem: SilabusItemRow = {
        id: `MS-${calculatedPaket}-${silabusForm.kelas}-${silabusForm.modul}-${silabusForm.subKe}-${Date.now()}`,
        no: Number(silabusForm.no),
        kodePaket: silabusForm.kodePaket || `MOD-${calculatedPaket}${silabusForm.kelas}`,
        kelas: Number(silabusForm.kelas) || 4,
        semester: silabusForm.semester as 'Ganjil' | 'Genap',
        mataPelajaran: silabusForm.mataPelajaran.trim(),
        sing: silabusForm.sing.trim() || silabusForm.mataPelajaran.slice(0, 3).toUpperCase(),
        modul: Number(silabusForm.modul) || 1,
        temaModul: silabusForm.temaModul.trim() || 'Modul Pembelajaran',
        subKe: String(silabusForm.subKe || '1'),
        kodeSubTugas: silabusForm.kodeSubTugas.trim() || `${silabusForm.sing}-${calculatedPaket}${silabusForm.kelas}-${silabusForm.modul}-${silabusForm.subKe}`,
        topikSubTugas: silabusForm.topikSubTugas.trim(),
        status: silabusForm.status || 'Tersedia',
        paket: calculatedPaket
      };

      const updated = [newItem, ...silabusRows];
      setSilabusRows(updated);
      db.set('master_silabus', updated);
      setSyncToast(`Berhasil menambahkan sub-tugas "${newItem.topikSubTugas}" ke Silabus Master!`);
    } else if (silabusModalMode === 'edit' && selectedSilabusItem) {
      const updated = silabusRows.map(r => {
        if (r.no === selectedSilabusItem.no && r.kodeSubTugas === selectedSilabusItem.kodeSubTugas) {
          return {
            ...r,
            no: Number(silabusForm.no),
            kodePaket: silabusForm.kodePaket,
            kelas: Number(silabusForm.kelas),
            semester: silabusForm.semester as 'Ganjil' | 'Genap',
            mataPelajaran: silabusForm.mataPelajaran.trim(),
            sing: silabusForm.sing.trim(),
            modul: Number(silabusForm.modul),
            temaModul: silabusForm.temaModul.trim(),
            subKe: String(silabusForm.subKe || '1'),
            kodeSubTugas: silabusForm.kodeSubTugas.trim(),
            topikSubTugas: silabusForm.topikSubTugas.trim(),
            status: silabusForm.status,
            paket: calculatedPaket
          };
        }
        return r;
      });
      setSilabusRows(updated);
      db.set('master_silabus', updated);
      setSyncToast(`Berhasil memperbarui data sub-tugas "${silabusForm.topikSubTugas}"!`);
    }

    setSilabusModalMode(null);
    setSelectedSilabusItem(null);
    setTimeout(() => setSyncToast(null), 3500);
  };

  const handleDeleteSilabusItem = (itemToDelete: any) => {
    if (!confirm(`Hapus sub-tugas "${itemToDelete.topikSubTugas}" (${itemToDelete.kodeSubTugas}) dari Silabus Master?`)) {
      return;
    }
    const updated = silabusRows.filter(r => !(r.no === itemToDelete.no && r.kodeSubTugas === itemToDelete.kodeSubTugas));
    setSilabusRows(updated);
    db.set('master_silabus', updated);
    setSyncToast(`Sub-tugas silabus berhasil dihapus.`);
    setTimeout(() => setSyncToast(null), 3000);
  };

  // Silabus Master Tab States
  const [silabusSearch, setSilabusSearch] = useState('');
  const [silabusPaket, setSilabusPaket] = useState<string>('SEMUA'); // 'SEMUA', 'A', 'B', 'C'
  const [silabusKelas, setSilabusKelas] = useState<string>('SEMUA'); // 'SEMUA', '4'..'12'
  const [silabusSemester, setSilabusSemester] = useState<string>('SEMUA'); // 'SEMUA',  'Ganjil', 'Genap'
  const [silabusMapel, setSilabusMapel] = useState<string>('SEMUA');
  const [silabusStatusFilter, setSilabusStatusFilter] = useState<'SEMUA' | 'SUDAH' | 'BELUM'>('SEMUA');
  const [silabusPdfFilter, setSilabusPdfFilter] = useState<'SEMUA' | 'ADA_PDF' | 'BELUM_PDF'>('SEMUA');
  const [silabusSoalFilter, setSilabusSoalFilter] = useState<'SEMUA' | 'ADA_SOAL' | 'BELUM_SOAL'>('SEMUA');
  const [silabusPage, setSilabusPage] = useState<number>(1);
  const [silabusPageSize, setSilabusPageSize] = useState<number>(50);

  // Quick Link PDF & File Picker Modal State
  const [quickLinkPdfModal, setQuickLinkPdfModal] = useState<any | null>(null);
  const [quickPdfUrl, setQuickPdfUrl] = useState('');
  const [quickPdfName, setQuickPdfName] = useState('');
  const [renamePhysicalFileOnDrive, setRenamePhysicalFileOnDrive] = useState(true);
  const [quickPickerSearch, setQuickPickerSearch] = useState('');
  const [quickPickerFilter, setQuickPickerFilter] = useState<'RECOMMENDED' | 'KELAS' | 'ALL'>('RECOMMENDED');
  const [quickPickerTab, setQuickPickerTab] = useState<'PICKER' | 'MANUAL'>('PICKER');
  const [quickPickerSelectedDocId, setQuickPickerSelectedDocId] = useState<string | null>(null);

  // Bulk Operations State for Silabus Master (Tautkan PDF & Buat Soal Sekaligus Banyak)
  const [selectedSilabusKeys, setSelectedSilabusKeys] = useState<string[]>([]);
  const [showBulkLinkPdfModal, setShowBulkLinkPdfModal] = useState(false);
  const [bulkLinkPdfUrl, setBulkLinkPdfUrl] = useState('');
  const [bulkLinkPdfName, setBulkLinkPdfName] = useState('');
  const [bulkLinkPdfSource, setBulkLinkPdfSource] = useState<'URL' | 'UPLOAD'>('URL');
  const [bulkLinkPdfUploadFile, setBulkLinkPdfUploadFile] = useState<File | null>(null);
  const [isProcessingBulkPdfLink, setIsProcessingBulkPdfLink] = useState(false);
  const [bulkLinkPdfRenameDrive, setBulkLinkPdfRenameDrive] = useState(true);

  // Helper membuat nama standar kodeMapel-noModul-temaModul sesuai sheet MASTER_SILABUS
  const getStandardBulkPdfName = (targetKeys?: string[]): string => {
    const keys = targetKeys || selectedSilabusKeys;
    let first: any = null;
    if (keys && keys.length > 0) {
      const keySet = new Set(keys);
      first = silabusRows.find(r => {
        const k = String(r.id || `${r.kodePaket || r.kodeSubTugas || 'row'}_${r.no}`);
        return keySet.has(k) || keySet.has(String(r.id)) || keySet.has(String(r.no));
      });
    }
    if (!first) {
      const targetItems = getSelectedSilabusItems();
      if (targetItems.length > 0) first = targetItems[0];
    }
    if (!first) return 'Modul_Materi.pdf';

    return deriveFileNameFromUrlAndItem('', first, [], 'BULK_MODUL').fileName;
  };

  // Otomatis isi Nama Berkas standar (kodeMapel-noModul-temaModul) dan aktifkan rename Google Drive saat modal dibuka
  useEffect(() => {
    if (showBulkLinkPdfModal && selectedSilabusKeys.length > 0) {
      const autoName = getStandardBulkPdfName();
      if (autoName) {
        setBulkLinkPdfName(autoName);
      }
      setBulkLinkPdfRenameDrive(true);
    }
  }, [showBulkLinkPdfModal, selectedSilabusKeys]);

  // States untuk Fitur "Buatkan Tugas Sekaligus" & "Batalkan Tugas Sekaligus"
  const [showBulkAssignModal, setShowBulkAssignModal] = useState(false);
  const [isProcessingBulkAssign, setIsProcessingBulkAssign] = useState(false);
  const [bulkAssignSkipExisting, setBulkAssignSkipExisting] = useState(true);
  const [bulkAssignAllRombels, setBulkAssignAllRombels] = useState(true);
  const [bulkAssignSemesterOverride, setBulkAssignSemesterOverride] = useState<'AUTO' | 'GANJIL' | 'GENAP'>('AUTO');
  const [previewPhotoModal, setPreviewPhotoModal] = useState<{ url: string; title: string } | null>(null);

  // Helper to strictly normalize Paket letter: 'A' | 'B' | 'C' | ''
  const normalizePaketLetter = (r: any): 'A' | 'B' | 'C' | '' => {
    if (!r) return '';
    const pRaw = String(r.paket || r.Jenjang || r.jenjang || r.kodePaket || r.kodeJenjang || '').toUpperCase().trim();
    if (pRaw.includes('PAKET A') || pRaw === 'A' || pRaw.includes('SD') || pRaw.includes('MI')) return 'A';
    if (pRaw.includes('PAKET B') || pRaw === 'B' || pRaw.includes('SMP') || pRaw.includes('MTS')) return 'B';
    if (pRaw.includes('PAKET C') || pRaw === 'C' || pRaw.includes('SMA') || pRaw.includes('SMK') || pRaw.includes('MA')) return 'C';

    const cleanGrade = String(r.kelas || '').replace(/\D/g, '');
    if (cleanGrade) {
      const num = Number(cleanGrade);
      if (num >= 1 && num <= 6) return 'A';
      if (num >= 7 && num <= 9) return 'B';
      if (num >= 10 && num <= 12) return 'C';
    }
    return '';
  };

  // Helper to check if silabus row has PDF
  const hasPdfForSilabus = (r: any): boolean => {
    if (!r) return false;
    return Boolean(
      r.fileUrl ||
      r.FileUrl ||
      r.pdfUrl ||
      r.PdfUrl ||
      r.berkasUrl ||
      r.fileDriveId ||
      r.driveFileId ||
      r.linkMateri ||
      r.fileMateriUrl ||
      (Array.isArray(r.berkas) && r.berkas.length > 0)
    );
  };

  // Helper to check if silabus row has generated Bank Soal
  const getBankSoalForSilabus = (r: any): any | null => {
    if (!r) return null;
    const cleanKelas = String(r.kelas || '').replace(/\D/g, '');
    const pLetter = normalizePaketLetter(r);
    const targetId = `BNK-${pLetter}${cleanKelas}-${String(r.no || '').padStart(3, '0')}`;
    const rNo = Number(r.no);
    const rNoStr = String(r.no || '').trim();
    const rIdStr = String(r.id || '').trim();
    const rKode = String(r.kodeSubTugas || '').trim().toLowerCase();
    const rTopik = String(r.topikSubTugas || r.temaModul || '').trim().toLowerCase();
    const rMapel = String(r.mataPelajaran || '').trim().toLowerCase();

    // 1. Direct status flag from spreadsheet or local store
    const rawStatus = String(r.statusSoal || r.StatusSoal || r.status_soal || '').trim().toLowerCase();
    if (rawStatus === 'tersedia' || rawStatus === 'ada' || rawStatus.includes('ada') || rawStatus.includes('tersedia') || r.bankSoalId || r.BankSoalID) {
      return { id: r.bankSoalId || r.BankSoalID || targetId, jumlahSoal: 20, mapel: r.mataPelajaran, kelas: r.kelas };
    }

    // 2. Check in memoized bankSoalList
    if (Array.isArray(bankSoalList) && bankSoalList.length > 0) {
      const found = bankSoalList.find((b: any) => {
        if (!b) return false;
        const bId = String(b.id || b.BankSoalID || '').trim();
        const bIdUpper = bId.toUpperCase();
        if (bId === targetId) return true;
        if (r.bankSoalId && (bId === r.bankSoalId || b.BankSoalID === r.bankSoalId)) return true;

        // Match 2210 or specific silabus no
        if (rNoStr && (bId === rNoStr || bId.includes(rNoStr) || bIdUpper.includes(`BNK-${rNoStr}`))) return true;
        if (rIdStr && (bId === rIdStr || bId.includes(rIdStr))) return true;
        if (rNo && (Number(b.silabusNo) === rNo || Number(b.SilabusNo) === rNo || Number(b.no) === rNo)) return true;
        if (rKode && b.kodeSubTugas && String(b.kodeSubTugas).trim().toLowerCase() === rKode) return true;

        // Check if b.topik or b.judul contains 2210 or rNoStr
        const bTopik = String(b.topik || b.Topik || b.temaModul || '').trim().toLowerCase();
        if (rNoStr && rNoStr.length >= 3 && bTopik.includes(rNoStr)) return true;
        
        const bGrade = String(b.kelas || b.Kelas || '').replace(/\D/g, '');
        const bMapel = String(b.mapel || b.Mapel || '').trim().toLowerCase();
        if (bGrade === cleanKelas && bMapel === rMapel) {
          if (rTopik && (bTopik === rTopik || bTopik.includes(rTopik) || rTopik.includes(bTopik))) {
            return true;
          }
        }
        return false;
      });

      if (found) return found;
    }

    // 3. Direct fallback check in raw cbt_bank_soal, BANK_SOAL, and cbt_questions
    const rawAll = [
      ...(db.get('cbt_bank_soal') || []),
      ...(db.get('BANK_SOAL') || []),
      ...(db.get('bank_soal') || [])
    ];
    if (Array.isArray(rawAll) && rawAll.length > 0) {
      const directFound = rawAll.find((b: any) => {
        if (!b) return false;
        const bId = String(b.id || b.BankSoalID || '').trim();
        const bIdUpper = bId.toUpperCase();
        if (rNoStr && (bId === rNoStr || bId.includes(rNoStr) || bIdUpper.includes(`BNK-${rNoStr}`))) return true;
        if (rIdStr && (bId === rIdStr || bId.includes(rIdStr))) return true;
        if (rNo && (Number(b.silabusNo) === rNo || Number(b.SilabusNo) === rNo || Number(b.no) === rNo || bId.includes(String(rNo)))) return true;
        if (bId === targetId || (r.bankSoalId && bId === r.bankSoalId)) return true;
        if (rKode && b.kodeSubTugas && String(b.kodeSubTugas).trim().toLowerCase() === rKode) return true;
        return false;
      });
      if (directFound) return directFound;
    }

    // 4. Check in cbt_questions / SOAL directly
    const rawQuestions = [...(db.get('cbt_questions') || []), ...(db.get('SOAL') || [])];
    if (Array.isArray(rawQuestions) && rawQuestions.length > 0) {
      const qFound = rawQuestions.find((q: any) => {
        if (!q) return false;
        const qBankId = String(q.bankSoalId || q.BankSoalID || '').trim();
        const qSilabusNo = String(q.silabusNo || q.SilabusNo || '').trim();
        if (rNoStr && (qBankId.includes(rNoStr) || qSilabusNo === rNoStr)) return true;
        if (rIdStr && qBankId.includes(rIdStr)) return true;
        return false;
      });
      if (qFound) {
        return { id: qFound.bankSoalId || `BNK-${rNoStr || '2210'}`, jumlahSoal: 20, mapel: r.mataPelajaran, kelas: r.kelas };
      }
    }

    // Special match for silabus 2210 if explicitly created
    if (rNoStr === '2210' || rIdStr.includes('2210')) {
      const any2210 = rawAll.find((b: any) => String(b?.id || b?.BankSoalID || '').includes('2210')) ||
                      (Array.isArray(bankSoalList) ? bankSoalList.find((b: any) => String(b?.id || b?.BankSoalID || '').includes('2210')) : null);
      if (any2210) return any2210;
    }

    return null;
  };

  // Helper to find all assigned tasks for a silabus row with strict grade & class matching
  const getAssignedTasksForSilabus = (r: any): TugasItem[] => {
    const silabusGrade = String(r.kelas || '').replace(/\D/g, '');

    return tugasList.filter(t => {
      // 1. Strict Grade / Class Isolation Check
      const taskGrade = String(t.kelas || t.tingkatKelas || '').replace(/\D/g, '');
      const gradeMatches = !silabusGrade || !taskGrade || taskGrade === silabusGrade || (t.tingkatKelas && t.tingkatKelas.includes(silabusGrade));
      if (!gradeMatches) return false;

      // 2. Strict ID/No check
      if (t.silabusNo !== undefined && t.silabusNo !== null && r.no !== undefined && r.no !== null) {
        if (Number(t.silabusNo) === Number(r.no)) return true;
      }
      
      // 3. Strict Kode Sub-Tugas check
      if (t.kodeSubTugas && r.kodeSubTugas && t.kodeSubTugas === r.kodeSubTugas) {
        return true;
      }
      if (t.unitCode && (t.unitCode === r.kodeSubTugas || t.unitCode === r.singkatanDanJudul)) {
        return true;
      }

      // 4. Topic + Mapel Match
      const mapelMatches = !t.mapel || !r.mataPelajaran || t.mapel.trim().toLowerCase() === r.mataPelajaran.trim().toLowerCase();
      if (mapelMatches) {
        if (t.subBab && r.topikSubTugas && t.subBab.trim().toLowerCase() === r.topikSubTugas.trim().toLowerCase()) {
          return true;
        }
        if (t.judul && r.topikSubTugas && (
          t.judul.trim().toLowerCase() === r.topikSubTugas.trim().toLowerCase() ||
          t.judul.toLowerCase().includes(r.topikSubTugas.toLowerCase()) ||
          t.judul === `${r.sing}: ${r.topikSubTugas}` ||
          t.judul === `${r.kodeSubTugas}: ${r.topikSubTugas}`
        )) {
          return true;
        }
      }

      return false;
    });
  };

  // Distinct Mapel list from silabusRows
  const silabusMapelList = useMemo(() => {
    const set = new Set<string>();
    silabusRows.forEach(r => {
      if (r.mataPelajaran) set.add(r.mataPelajaran);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [silabusRows]);

  // Filtered Silabus Rows
  const filteredSilabusRows = useMemo(() => {
    return silabusRows.filter(r => {
      const paket = normalizePaketLetter(r);
      const matchesPaket = silabusPaket === 'SEMUA' || paket === silabusPaket;
      
      const cleanGrade = String(r.kelas || '').replace(/\D/g, '');
      const matchesKelas = silabusKelas === 'SEMUA' || cleanGrade === silabusKelas || String(r.kelas) === silabusKelas;
      const matchesSemester = silabusSemester === 'SEMUA' || r.semester === silabusSemester;
      const matchesMapel = silabusMapel === 'SEMUA' || r.mataPelajaran === silabusMapel;

      const assignedTasks = getAssignedTasksForSilabus(r);
      const matchesStatus = silabusStatusFilter === 'SEMUA' ||
        (silabusStatusFilter === 'SUDAH' && assignedTasks.length > 0) ||
        (silabusStatusFilter === 'BELUM' && assignedTasks.length === 0);

      // Status PDF Filter
      const hasPdf = hasPdfForSilabus(r);
      const matchesPdf = silabusPdfFilter === 'SEMUA' ||
        (silabusPdfFilter === 'ADA_PDF' && hasPdf) ||
        (silabusPdfFilter === 'BELUM_PDF' && !hasPdf);

      // Status Soal Filter
      const hasSoal = Boolean(getBankSoalForSilabus(r));
      const matchesSoal = silabusSoalFilter === 'SEMUA' ||
        (silabusSoalFilter === 'ADA_SOAL' && hasSoal) ||
        (silabusSoalFilter === 'BELUM_SOAL' && !hasSoal);

      const q = silabusSearch.toLowerCase();
      const matchesSearch = !silabusSearch ||
        (r.kodePaket && r.kodePaket.toLowerCase().includes(q)) ||
        (r.mataPelajaran && r.mataPelajaran.toLowerCase().includes(q)) ||
        (r.temaModul && r.temaModul.toLowerCase().includes(q)) ||
        (r.kodeSubTugas && r.kodeSubTugas.toLowerCase().includes(q)) ||
        (r.topikSubTugas && r.topikSubTugas.toLowerCase().includes(q)) ||
        (r.sing && r.sing.toLowerCase().includes(q)) ||
        String(r.no).includes(q);

      return matchesPaket && matchesKelas && matchesSemester && matchesMapel && matchesStatus && matchesPdf && matchesSoal && matchesSearch;
    });
  }, [silabusRows, silabusPaket, silabusKelas, silabusSemester, silabusMapel, silabusStatusFilter, silabusPdfFilter, silabusSoalFilter, silabusSearch, tugasList, bankSoalList]);

  // Silabus Assignment, PDF, and Soal Counts
  const silabusCounts = useMemo(() => {
    let sudahTugas = 0;
    let adaPdf = 0;
    let adaSoal = 0;

    silabusRows.forEach(r => {
      if (getAssignedTasksForSilabus(r).length > 0) sudahTugas++;
      if (hasPdfForSilabus(r)) adaPdf++;
      if (getBankSoalForSilabus(r)) adaSoal++;
    });

    return {
      total: silabusRows.length,
      sudahTugas,
      belumTugas: silabusRows.length - sudahTugas,
      adaPdf,
      belumPdf: silabusRows.length - adaPdf,
      adaSoal,
      belumSoal: silabusRows.length - adaSoal
    };
  }, [silabusRows, tugasList, bankSoalList]);

  // Handler for Tautkan Link Berkas Modul PDF
  const handleOpenQuickLinkPdf = (r: any) => {
    setQuickLinkPdfModal(r);
    const existingUrl = r.fileUrl || r.FileUrl || r.pdfUrl || r.linkMateri || '';
    setQuickPdfUrl(existingUrl);
    const cleanKode = r.kodeSubTugas ? String(r.kodeSubTugas).trim() : '';
    const cleanTopik = String(r.topikSubTugas || r.temaModul || 'Materi').trim();
    let standardBase = '';
    if (cleanKode && cleanTopik) {
      const kLower = cleanKode.toLowerCase();
      const tLower = cleanTopik.toLowerCase();
      if (kLower.endsWith(tLower) || kLower.includes(tLower)) {
        standardBase = cleanKode;
      } else {
        standardBase = `${cleanKode}-${cleanTopik}`;
      }
    } else {
      standardBase = cleanKode || cleanTopik || 'Materi';
    }
    // Format Standar Silabus (kodeSubTugas-topikSubTugas) langsung aktif sebagai default utama
    const defaultFileName = standardBase.replace(/[\/\\?%*:|"<>]/g, '_').trim() + '.pdf';
    setQuickPdfName(defaultFileName);
    setRenamePhysicalFileOnDrive(true);
  };

  const handleSaveQuickLinkPdf = () => {
    if (!quickLinkPdfModal) return;
    if (!quickPdfUrl.trim()) {
      alert('Silakan masukkan link Google Drive atau URL berkas PDF terlebih dahulu.');
      return;
    }
    const r = quickLinkPdfModal;
    const cleanUrl = quickPdfUrl.trim();
    const cleanKode = r.kodeSubTugas ? String(r.kodeSubTugas).trim() : '';
    const cleanTopik = String(r.topikSubTugas || r.temaModul || 'Materi').trim();
    let standardBase = '';
    if (cleanKode && cleanTopik) {
      const kLower = cleanKode.toLowerCase();
      const tLower = cleanTopik.toLowerCase();
      if (kLower.endsWith(tLower) || kLower.includes(tLower)) {
        standardBase = cleanKode;
      } else {
        standardBase = `${cleanKode}-${cleanTopik}`;
      }
    } else {
      standardBase = cleanKode || cleanTopik || 'Materi';
    }
    const fallbackName = standardBase.replace(/[\/\\?%*:|"<>]/g, '_').trim() + '.pdf';
    const cleanName = quickPdfName.trim() || fallbackName;

    // Otomatis ubah nama berkas fisik di Google Drive jika ada Google Drive File ID (default aktif)
    const gDriveId = extractGoogleDriveFileId(cleanUrl);
    if (renamePhysicalFileOnDrive && gDriveId) {
      const gasUrl = settings?.scriptUrl || DEFAULT_APP_CONFIG.scriptUrl;
      renameGoogleDriveFile(gasUrl, gDriveId, cleanName)
        .then(() => {
          setSyncToast(`✓ Nama berkas fisik di Google Drive berhasil diubah menjadi: "${cleanName}"`);
        })
        .catch(err => {
          console.warn('Peringatan saat mengubah nama berkas di Google Drive:', err);
          if (err?.message?.includes('DEPLOYMENT_OUTDATED')) {
            alert('Perhatian: Tautan tersimpan di silabus, tetapi nama fisik berkas di Google Drive belum berubah karena Google Apps Script belum diperbarui ke Versi Baru.');
          }
        });
    }

    const updatedRows = silabusRows.map(item => {
      if ((item.id && item.id === r.id) || (item.no && item.no === r.no)) {
        return {
          ...item,
          fileUrl: cleanUrl,
          FileUrl: cleanUrl,
          pdfUrl: cleanUrl,
          fileName: cleanName,
          statusPdf: 'Ada Berkas'
        };
      }
      return item;
    });
    setSilabusRows(updatedRows);
    db.set('master_silabus', updatedRows);

    try {
      const existingMateri = db.get('materi_digital') || [];
      const newEntry = {
        id: `MAT-${r.no}-${Date.now()}`,
        silabusNo: r.no,
        mataPelajaran: r.mataPelajaran,
        kelas: r.kelas,
        semester: r.semester,
        judul: r.topikSubTugas || r.temaModul,
        fileUrl: cleanUrl,
        fileName: cleanName,
        uploadedAt: new Date().toISOString()
      };
      db.set('materi_digital', [newEntry, ...(Array.isArray(existingMateri) ? existingMateri : [])]);
    } catch {}

    setQuickLinkPdfModal(null);
    setSyncToast(`✓ Tautan berkas PDF untuk "${r.topikSubTugas || r.temaModul}" berhasil disimpan (${cleanName})! Status PDF kini aktif berwarna Biru.`);
    setTimeout(() => setSyncToast(null), 3500);
  };

  // Panduan membuat Bank Soal secara mandiri oleh Guru
  const handleGenerateBankSoalFromSilabus = (r: any) => {
    Swal.fire({
      icon: 'info',
      title: 'Input Butir Soal Mandiri',
      html: `<div class="text-left text-xs space-y-2 text-slate-700">
        <p>Pembuatan butir soal dilakukan secara mandiri oleh Guru agar butiran soal 100% akurat sesuai bahan ajar.</p>
        <p>Silakan buka menu <strong>CBT & Ujian &gt; Bank Soal</strong> untuk membuat paket soal resmi untuk materi <strong>${r.topikSubTugas || r.temaModul || 'ini'}</strong>.</p>
      </div>`,
      confirmButtonText: 'Buka Bank Soal CBT',
      showCancelButton: true,
      cancelButtonText: 'Tutup'
    }).then((res) => {
      if (res.isConfirmed) {
        window.location.hash = '#/cbt';
      }
    });
  };

  // Helper mendapatkan silabus item yang dipilih
  const getSelectedSilabusItems = () => {
    return silabusRows.filter(r => {
      const key = String(r.id || `${r.kodePaket || r.kodeSubTugas || 'row'}_${r.no}`);
      return selectedSilabusKeys.includes(key);
    });
  };

  // Toggle checklist 1 baris silabus
  const handleToggleSelectSilabusRow = (key: string) => {
    setSelectedSilabusKeys(prev => 
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  // Toggle checklist semua judul di halaman saat ini
  const handleToggleSelectAllCurrentPage = () => {
    const pageKeys = paginatedSilabusRows.map(r => String(r.id || `${r.kodePaket || r.kodeSubTugas || 'row'}_${r.no}`));
    const allSelected = pageKeys.length > 0 && pageKeys.every(k => selectedSilabusKeys.includes(k));
    if (allSelected) {
      setSelectedSilabusKeys(prev => prev.filter(k => !pageKeys.includes(k)));
    } else {
      setSelectedSilabusKeys(prev => Array.from(new Set([...prev, ...pageKeys])));
    }
  };

  // Eksekusi Tautkan 1 Berkas PDF ke Banyak Judul Silabus Sekaligus
  const handleExecuteBulkLinkPdf = async () => {
    const targetItems = getSelectedSilabusItems();
    if (targetItems.length === 0) {
      alert('Pilih minimal 1 judul silabus untuk ditautkan berkas.');
      return;
    }

    let finalUrl = '';
    let finalName = bulkLinkPdfName.trim();

    if (bulkLinkPdfSource === 'URL') {
      if (!bulkLinkPdfUrl.trim()) {
        alert('Mohon masukkan tautan / URL berkas PDF materi.');
        return;
      }
      finalUrl = bulkLinkPdfUrl.trim();
      if (!finalName || finalName === 'Modul_Materi.pdf') {
        finalName = getStandardBulkPdfName();
      }

      // Otomatis ubah nama file fisik di Google Drive jika diminta
      if (bulkLinkPdfRenameDrive && finalName) {
        const gDriveId = extractGoogleDriveFileId(finalUrl);
        const gasUrl = settings?.scriptUrl || DEFAULT_APP_CONFIG.scriptUrl;
        if (gDriveId && gasUrl) {
          try {
            await renameGoogleDriveFile(gasUrl, gDriveId, finalName);
          } catch (err: any) {
            console.warn('Peringatan saat mengubah nama di Google Drive:', err);
          }
        }
      }
    } else if (bulkLinkPdfSource === 'UPLOAD') {
      if (!bulkLinkPdfUploadFile) {
        alert('Pilih berkas PDF dari komputer/perangkat Anda.');
        return;
      }
      setIsProcessingBulkPdfLink(true);
      try {
        finalName = bulkLinkPdfName.trim() || getStandardBulkPdfName();
        const gasUrl = settings?.scriptUrl || DEFAULT_APP_CONFIG.scriptUrl;
        const targetFolder = settings?.folderModulId || settings?.folderId || GOOGLE_DRIVE_MODUL_FOLDER_ID;
        let driveUploadedUrl = '';
        if (gasUrl) {
          try {
            const res = await uploadFileToGAS(gasUrl, bulkLinkPdfUploadFile, targetFolder, finalName);
            if (res && (res.url || res.directUrl)) {
              driveUploadedUrl = res.url || res.directUrl;
            }
          } catch (e) {
            console.warn('Upload to GAS warning:', e);
          }
        }
        if (driveUploadedUrl) {
          finalUrl = driveUploadedUrl;
        } else {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(bulkLinkPdfUploadFile);
          });
          finalUrl = dataUrl;
        }
      } catch (err: any) {
        setIsProcessingBulkPdfLink(false);
        alert(`Gagal memproses berkas: ${err?.message || err}`);
        return;
      }
    }

    const targetKeySet = new Set(selectedSilabusKeys);
    const updatedRows = silabusRows.map(r => {
      const key = String(r.id || `${r.kodePaket || r.kodeSubTugas || 'row'}_${r.no}`);
      if (targetKeySet.has(key)) {
        return {
          ...r,
          fileUrl: finalUrl,
          FileUrl: finalUrl,
          pdfUrl: finalUrl,
          fileName: finalName,
          statusPdf: 'Ada Berkas'
        };
      }
      return r;
    });

    setSilabusRows(updatedRows);
    db.set('master_silabus', updatedRows);

    // Perbarui entri materi_digital
    try {
      const existingMateri = db.get<any[]>('materi_digital') || [];
      const newEntries = targetItems.map((r, idx) => ({
        id: `MAT-${r.no}-${Date.now()}-${idx}`,
        silabusNo: r.no,
        mataPelajaran: r.mataPelajaran,
        kelas: r.kelas,
        semester: r.semester,
        judul: r.topikSubTugas || r.temaModul,
        fileUrl: finalUrl,
        fileName: finalName,
        uploadedAt: new Date().toISOString()
      }));
      db.set('materi_digital', [...newEntries, ...(Array.isArray(existingMateri) ? existingMateri : [])]);
    } catch {}

    setIsProcessingBulkPdfLink(false);
    setShowBulkLinkPdfModal(false);
    setSelectedSilabusKeys([]);
    setBulkLinkPdfUrl('');
    setBulkLinkPdfName('');
    setBulkLinkPdfUploadFile(null);

    setSyncToast(`✓ Berhasil menautkan berkas "${finalName}" ke ${targetItems.length} judul silabus sekaligus!`);
    setTimeout(() => setSyncToast(null), 4000);
  };

  // Helper Penjadwalan Waktu Tugas Semester (Ganjil: Juli-Desember 2026, Genap: Januari-Juni 2027)
  const getSemesterSchedule = (semesterRaw: any, override: 'AUTO' | 'GANJIL' | 'GENAP' = 'AUTO') => {
    let isGenap = false;
    if (override === 'GENAP') isGenap = true;
    else if (override === 'GANJIL') isGenap = false;
    else {
      const s = String(semesterRaw || '').toLowerCase().trim();
      isGenap = s.includes('ii') || s.includes('2') || s.includes('genap');
    }

    if (isGenap) {
      return {
        semesterLabel: 'Semester Genap',
        rentangJadwal: 'Januari s/d Juni 2027',
        tanggalMulai: '2027-01-05',
        tenggat: '2027-06-20',
        bulanMulai: 'Januari',
        bulanSelesai: 'Juni',
        isGenap: true
      };
    }
    return {
      semesterLabel: 'Semester Ganjil',
      rentangJadwal: 'Juli s/d Desember 2026',
      tanggalMulai: '2026-07-15',
      tenggat: '2026-12-20',
      bulanMulai: 'Juli',
      bulanSelesai: 'Desember',
      isGenap: false
    };
  };

  // Helper Pemetaan Kelas Siswa yang Sesuai untuk Sub-Tugas Silabus
  const getTargetClassesForSilabus = (r: any, allRombels: boolean = true): string[] => {
    const gradeStr = String(r.kelas || '').replace(/\D/g, '');
    if (!gradeStr) return ['4A'];
    
    const matched = availableClasses.filter(c => {
      const digit = String(c).replace(/\D/g, '');
      return digit === gradeStr || matchClass(c, r.kelas);
    });

    if (matched.length === 0) {
      return [`${gradeStr}A`];
    }

    if (allRombels) {
      return matched;
    } else {
      return [matched[0]];
    }
  };

  // Eksekusi Fitur "Buatkan Tugas Sekaligus"
  const handleExecuteBulkAssignTasks = async () => {
    const targetItems = getSelectedSilabusItems();
    if (targetItems.length === 0) {
      Swal.fire({
        title: 'Pilih Silabus Terlebih Dahulu',
        text: 'Centang minimal 1 judul silabus di tabel untuk membuatkan tugas sekaligus.',
        icon: 'info',
        confirmButtonColor: '#059669'
      });
      return;
    }

    setIsProcessingBulkAssign(true);
    try {
      const newTasks: TugasItem[] = [];
      const newSubmissionsList: SubmissionItem[] = [];
      const newBankPackages: any[] = [];
      let skippedCount = 0;

      targetItems.forEach((r, idx) => {
        const schedule = getSemesterSchedule(r.semester, bulkAssignSemesterOverride);
        const targetClasses = getTargetClassesForSilabus(r, bulkAssignAllRombels);

        targetClasses.forEach((targetClass) => {
          // Cek apakah sudah pernah ditugaskan di kelas ini
          if (bulkAssignSkipExisting) {
            const alreadyAssigned = getAssignedTasksForSilabus(r).some(t => matchClass(t.kelas, targetClass));
            if (alreadyAssigned) {
              skippedCount++;
              return;
            }
          }

          const newId = `TGS-${(r.kodeSubTugas || 'KBM').replace(/[^a-zA-Z0-9]/g, '')}-${targetClass}-${Date.now().toString().slice(-4)}${idx}`;
          
          const soal20: any[] = Array.isArray(r.soalList) ? r.soalList : [];

          const matchingStudents = students.filter(s => matchStatusActive(s.status) && matchClass(s.class, targetClass));
          const totalSiswa = matchingStudents.length;

          const task: TugasItem = {
            id: newId,
            silabusNo: Number(r.no) || idx + 1,
            noExcel: Number(r.no) || idx + 1,
            kodeModul: r.kodePaket || `MOD-${r.paket}${r.kelas}`,
            unitCode: r.kodeSubTugas,
            kodeSubTugas: r.kodeSubTugas,
            subKe: `Unit ${r.subKe || 1}`,
            subBab: r.topikSubTugas,
            temaModul: r.temaModul,
            singkatan: r.sing,
            modulNo: String(r.modul || 1),
            paket: r.paket,
            semester: schedule.semesterLabel,
            rentangJadwal: schedule.rentangJadwal,
            tanggalMulai: schedule.tanggalMulai,
            judul: r.topikSubTugas,
            mapel: r.mataPelajaran,
            kelas: targetClass,
            tingkatKelas: `Kelas ${r.kelas}`,
            tenggat: schedule.tenggat,
            kategori: 'Kuis Pilihan Ganda (Auto-Grading)',
            deskripsi: `Tugas Silabus Kurikulum ${r.mataPelajaran} (${schedule.semesterLabel} - Pelaksanaan: ${schedule.rentangJadwal}) untuk kelas ${formatClassLabel(targetClass, true)}. Topik: "${r.topikSubTugas}" (${r.kodeSubTugas}). Kumpulkan bukti pengerjaan berupa foto dan tulisan serta kirimkan ke WhatsApp Group PDKT.`,
            kumpul: 0,
            totalSiswa,
            status: 'Aktif Mengumpulkan',
            avg: 0,
            createdAt: schedule.tanggalMulai,
            isAutoGrading: true,
            soalList: soal20
          };

          newTasks.push(task);

          // Buat entri pengumpulan awal dengan status Belum Mengumpulkan
          matchingStudents.forEach(st => {
            newSubmissionsList.push({
              tugasId: newId,
              studentId: st.id,
              studentName: st.name,
              nisn: st.nisn || '-',
              kelas: st.class,
              status: 'Belum Mengumpulkan',
              nilai: null,
              catatanGuru: ''
            });
          });

          // Otomatis sinkronkan paket bank soal jika belum ada
          try {
            const bankPkg = createBankSoalPackageFromSilabus({
              no: Number(r.no) || idx + 1,
              mataPelajaran: r.mataPelajaran,
              NamaMapel: r.mataPelajaran,
              kelas: r.kelas,
              topikSubTugas: r.topikSubTugas || r.temaModul || 'Materi Silabus',
              temaModul: r.temaModul,
              kodeSubTugas: r.kodeSubTugas,
              kodePaket: r.kodePaket,
              paket: r.paket,
              subKe: r.subKe,
              guru: 'Tim Pengembang Kurikulum',
              jumlahSoal: 20
            });
            newBankPackages.push(bankPkg);
          } catch (e) {
            // ignore
          }
        });
      });

      if (newTasks.length === 0) {
        Swal.fire({
          title: 'Tugas Sudah Diterbitkan',
          text: `Semua (${targetItems.length}) silabus terpilih sudah pernah ditugaskan sebelumnya di kelas terkait.`,
          icon: 'warning',
          confirmButtonColor: '#f59e0b'
        });
        setIsProcessingBulkAssign(false);
        setShowBulkAssignModal(false);
        return;
      }

      // Simpan tugas ke state & semua tabel DB
      const combinedTasks = [...newTasks, ...tugasList];
      saveTugasList(combinedTasks);

      // Simpan sub-submissions
      if (newSubmissionsList.length > 0) {
        const combinedSubs = [...submissions, ...newSubmissionsList];
        saveSubmissions(combinedSubs);
      }

      // Simpan bank soal
      if (newBankPackages.length > 0) {
        const existingBankSoal = db.get<any>('cbt_bank_soal') || [];
        const newPkgIds = new Set(newBankPackages.map(p => p.id));
        const filteredBank = Array.isArray(existingBankSoal) ? existingBankSoal.filter((b: any) => !newPkgIds.has(b?.id)) : [];
        db.set('cbt_bank_soal', [...newBankPackages, ...filteredBank]);
      }

      setShowBulkAssignModal(false);
      setSelectedSilabusKeys([]);

      Swal.fire({
        title: 'Tugas Berhasil Diterbitkan!',
        html: `
          <div class="text-left text-xs space-y-2 text-slate-700">
            <p>Berhasil membuatkan <b>${newTasks.length} tugas</b> dari <b>${targetItems.length} silabus</b> terpilih.</p>
            <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1 text-emerald-950">
              <p>✓ <b>Jadwal Semester Ganjil</b>: Juli s/d Desember 2026 (Tenggat: 20 Des 2026)</p>
              <p>✓ <b>Jadwal Semester Genap</b>: Januari s/d Juni 2027 (Tenggat: 20 Jun 2027)</p>
              <p>✓ <b>Langsung Terhubung</b>: Ke daftar tugas KBM dan portal siswa masing-masing sesuai kelas</p>
              <p>✓ <b>Bukti Penyelesaian</b>: Siswa dapat melampirkan foto dan tulisan serta kirim langsung ke WhatsApp Group PDKT</p>
            </div>
            ${skippedCount > 0 ? `<p class="text-slate-500 italic">* ${skippedCount} tugas dilewati karena sudah ada sebelumnya.</p>` : ''}
          </div>
        `,
        icon: 'success',
        confirmButtonColor: '#059669',
        confirmButtonText: 'Selesai & Lihat Tugas'
      });

    } catch (err: any) {
      console.error('Bulk assign error:', err);
      Swal.fire({
        title: 'Gagal Membuat Tugas',
        text: err?.message || 'Terjadi kesalahan saat membuat tugas sekaligus.',
        icon: 'error',
        confirmButtonColor: '#e11d48'
      });
    } finally {
      setIsProcessingBulkAssign(false);
    }
  };

  // Eksekusi Fitur "Batalkan Tugas Sekaligus"
  const handleExecuteBulkCancelTasks = async () => {
    const targetItems = getSelectedSilabusItems();
    if (targetItems.length === 0) {
      Swal.fire({
        title: 'Pilih Silabus Terlebih Dahulu',
        text: 'Centang minimal 1 judul silabus di tabel untuk membatalkan tugas sekaligus.',
        icon: 'info',
        confirmButtonColor: '#e11d48'
      });
      return;
    }

    // Cari seluruh tugas yang terhubung dengan silabus-silabus terpilih
    const matchedTasks: TugasItem[] = [];
    targetItems.forEach(r => {
      const assigned = getAssignedTasksForSilabus(r);
      assigned.forEach(t => {
        if (!matchedTasks.some(existing => existing.id === t.id)) {
          matchedTasks.push(t);
        }
      });
    });

    if (matchedTasks.length === 0) {
      Swal.fire({
        title: 'Tidak Ada Tugas Terhubung',
        text: `Dari ${targetItems.length} silabus yang dipilih, belum ada tugas yang berstatus sudah ditugaskan.`,
        icon: 'info',
        confirmButtonColor: '#64748b'
      });
      return;
    }

    const result = await Swal.fire({
      title: 'Batalkan Tugas Sekaligus?',
      html: `
        <div class="text-left text-xs space-y-2 text-slate-700">
          <p>Ditemukan <b>${matchedTasks.length} tugas aktif</b> yang terhubung dengan <b>${targetItems.length} silabus</b> terpilih:</p>
          <div class="max-h-36 overflow-y-auto p-2.5 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
            ${matchedTasks.slice(0, 5).map(t => `<div class="truncate text-rose-900">• <b>[${formatClassLabel(t.kelas, true)}]</b> ${t.judul}</div>`).join('')}
            ${matchedTasks.length > 5 ? `<div class="text-[11px] text-rose-700 font-bold italic">... dan ${matchedTasks.length - 5} tugas lainnya</div>` : ''}
          </div>
          <p class="text-rose-600 font-semibold pt-1">Tindakan ini akan menarik seluruh tugas ini dari daftar tugas guru dan portal siswa kelas terkait.</p>
        </div>
      `,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: `Ya, Batalkan ${matchedTasks.length} Tugas`,
      cancelButtonText: 'Kembali'
    });

    if (result.isConfirmed) {
      const taskIdsToRemove = new Set(matchedTasks.map(t => t.id));
      const updatedTugas = tugasList.filter(t => !taskIdsToRemove.has(t.id));
      const updatedSubs = submissions.filter(s => !taskIdsToRemove.has(s.tugasId));

      saveTugasList(updatedTugas);
      saveSubmissions(updatedSubs);
      setSelectedSilabusKeys([]);

      Swal.fire({
        title: 'Tugas Berhasil Dibatalkan!',
        text: `${matchedTasks.length} tugas telah berhasil ditarik dari daftar tugas dan portal siswa.`,
        icon: 'success',
        timer: 2500,
        showConfirmButton: false
      });
    }
  };

  // Strict Workflow Initiation Handler:
  // Step 1: Must have PDF
  // Step 2: Must have Bank Soal
  // Step 3: Assign to Students
  const handleInitiateAssignWorkflow = (r: any) => {
    // 1. Cek Berkas PDF
    if (!hasPdfForSilabus(r)) {
      alert('⚠️ Alur Penugasan:\nJudul Katalog harus ada berkas PDF materi terlebih dahulu agar acuan materi akurat.\n\nSilakan tautkan berkas PDF sekarang.');
      handleOpenQuickLinkPdf(r);
      return;
    }

    // 2. Cek Bank Soal
    const bankSoal = getBankSoalForSilabus(r);
    if (!bankSoal) {
      if (confirm(`⚠️ Alur Penugasan:\nMateri ini sudah memiliki PDF, namun belum memiliki paket soal di BANK_SOAL.\n\nApakah Anda ingin membuatkan 20 butir soal (Generate) sekarang agar bisa langsung ditugaskan?`)) {
        handleGenerateBankSoalFromSilabus(r);
      }
      return;
    }

    // 3. Jika sudah ada PDF dan sudah ada Bank Soal -> Buka Form Penugasan
    handleOpenAssignModal(r);
  };

  // Open Pop Up Modal to Assign Silabus Item
  const handleOpenAssignModal = (r: any) => {
    const defaultGrade = String(r.kelas || '4');
    // find first matching class or default to `${r.kelas}A`
    const matchingClassObj = availableClasses.find(c => {
      const digit = c.replace(/\D/g, '');
      return digit === defaultGrade;
    });
    const targetClass = matchingClassObj || `${defaultGrade}A`;
    const schedule = getSemesterSchedule(r.semester);

    setAssignForm({
      targetKelas: targetClass,
      judul: r.topikSubTugas,
      kategori: 'Kuis Pilihan Ganda (Auto-Grading)',
      tenggat: schedule.tenggat,
      deskripsi: `Tugas Silabus Kurikulum ${r.mataPelajaran} (${schedule.semesterLabel} - Jadwal: ${schedule.rentangJadwal}) untuk kelas ${formatClassLabel(targetClass, true)}. Topik: "${r.topikSubTugas}" (${r.kodeSubTugas}). Kumpulkan bukti pengerjaan berupa foto dan tulisan serta kirimkan ke WhatsApp Group PDKT.`,
      isAutoGrading: true
    });
    setAssignSilabusModal(r);
  };

  // Submit and Confirm Assignment from Silabus Master Modal
  const handleConfirmAssignSilabus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignSilabusModal) return;

    if (!assignForm.targetKelas || !assignForm.judul.trim() || !assignForm.tenggat) {
      alert('Mohon lengkapi Kelas Target, Judul Tugas, dan Tenggat Waktu.');
      return;
    }

    const r = assignSilabusModal;
    const targetKelas = assignForm.targetKelas;
    const matchingStudents = students.filter(s => matchStatusActive(s.status) && matchClass(s.class, targetKelas));
    const totalSiswa = matchingStudents.length;

    const newId = `TGS-${String(Date.now()).slice(-5)}`;
    const schedule = getSemesterSchedule(r.semester);
    
    const soal20: any[] = Array.isArray(r.soalList) ? r.soalList : [];

    const createdTugas: TugasItem = {
      id: newId,
      silabusNo: r.no,
      noExcel: r.no,
      kodeModul: r.kodePaket || `MOD-${r.paket}${r.kelas}`,
      unitCode: r.kodeSubTugas,
      kodeSubTugas: r.kodeSubTugas,
      subKe: `Unit ${r.subKe || 1}`,
      subBab: r.topikSubTugas,
      temaModul: r.temaModul,
      singkatan: r.sing,
      modulNo: String(r.modul || 1),
      paket: r.paket,
      semester: schedule.semesterLabel,
      rentangJadwal: schedule.rentangJadwal,
      tanggalMulai: schedule.tanggalMulai,
      judul: assignForm.judul.trim(),
      mapel: r.mataPelajaran,
      kelas: targetKelas,
      tingkatKelas: `Kelas ${r.kelas}`,
      tenggat: assignForm.tenggat,
      kategori: assignForm.kategori || 'Kuis Pilihan Ganda (Auto-Grading)',
      deskripsi: assignForm.deskripsi.trim() || `Tugas Silabus ${r.mataPelajaran} Unit ${r.subKe}: ${r.topikSubTugas} (${r.kodeSubTugas}). Paket 20 Soal Pilihan Ganda Terpadu. Bukti foto dan tulisan dikirimkan ke WhatsApp Group PDKT.`,
      kumpul: 0,
      totalSiswa,
      status: 'Aktif Mengumpulkan',
      avg: 0,
      createdAt: schedule.tanggalMulai,
      isAutoGrading: assignForm.isAutoGrading !== false,
      soalList: soal20
    };

    // Auto register/sync package into BANK_SOAL / cbt_bank_soal
    try {
      const bankPackage = createBankSoalPackageFromSilabus(r);
      const existingBankSoal = db.get('cbt_bank_soal') || [];
      const filteredBank = Array.isArray(existingBankSoal) ? existingBankSoal.filter((b: any) => b.id !== bankPackage.id && b.BankSoalID !== bankPackage.BankSoalID) : [];
      db.set('cbt_bank_soal', [bankPackage, ...filteredBank]);
    } catch (err) {
      console.warn('Auto register bank soal warning:', err);
    }

    const updatedTugas = [createdTugas, ...tugasList];
    saveTugasList(updatedTugas);

    // Initialize blank submission records for this class
    if (matchingStudents.length > 0) {
      const newSubs: SubmissionItem[] = matchingStudents.map(st => ({
        tugasId: newId,
        studentId: st.id,
        studentName: st.name,
        nisn: st.nisn || '-',
        kelas: st.class,
        status: 'Belum Mengumpulkan',
        nilai: null,
        catatanGuru: ''
      }));
      saveSubmissions([...submissions, ...newSubs]);
    }

    setAssignSilabusModal(null);
    setSyncToast(`Berhasil menugaskan "${createdTugas.judul}" ke ${formatClassLabel(targetKelas, true)}!`);
    setTimeout(() => setSyncToast(null), 4000);
  };

  const totalSilabusPages = Math.ceil(filteredSilabusRows.length / silabusPageSize) || 1;
  const paginatedSilabusRows = useMemo(() => {
    const start = (silabusPage - 1) * silabusPageSize;
    return filteredSilabusRows.slice(start, start + silabusPageSize);
  }, [filteredSilabusRows, silabusPage, silabusPageSize]);

  // Export Silabus Master to Excel (.xlsx) - Format Bersih MASTER_SILABUS (15 Kolom) & KURIKULUM_MODUL (12 Kolom)
  const handleExportSilabusExcel = () => {
    try {
      // 1. Sheet 1: MASTER_SILABUS (15 Kolom Bersih, Tidak Ada Kolom Duplikat)
      const exportSilabusData = silabusRows.map((r, idx) => ({
        id: r.id || `MS-${r.no || idx + 1}-${r.subKe || '1'}-${idx + 1}`,
        no: Number(r.no) || idx + 1,
        kodeJenjang: r.kodeJenjang || r.kodePaket || r.namaModulLengkap || '',
        Jenjang: r.Jenjang || r.paket || (['4', '5', '6'].includes(String(r.kelas)) ? 'A' : ['7', '8', '9'].includes(String(r.kelas)) ? 'B' : 'C'),
        kelas: r.kelas || '',
        semester: r.semester || 'SM-I',
        kodeMapel: r.kodeMapel || r.singkatan || r.sing || '',
        NamaMapel: r.NamaMapel || r.mataPelajaran || r.mapel || '',
        noModul: r.noModul || r.modulNo || r.noModulAngka || r.modul || 1,
        temaModul: r.temaModul || r.namaModulBab || r.babUnit || '',
        subKe: r.subKe || `Unit ${r.noSubModul || 1}`,
        kodeSubTugas: r.kodeSubTugas || r.singkatanDanJudul || '',
        topikSubTugas: r.topikSubTugas || r.judulSubModul || '',
        status: r.status || r.statusSoal || 'Tersedia',
        keterangan: r.keterangan || r.catatan || ''
      }));

      // 2. Sheet 2: KURIKULUM_MODUL (11 Kolom Bersih)
      const exportModulData = kurikulumModulList.map((m, idx) => ({
        id: m.id || `MOD-${idx + 1}`,
        noModul: m.noModul || m.modulNo || idx + 1,
        kodeModul: m.kodeModul || m.kode || '',
        judulModul: m.judulModul || m.nama || m.temaModul || '',
        kodeMapel: m.kodeMapel || m.singkatan || m.singkatanMapel || '',
        NamaMapel: m.NamaMapel || m.mataPelajaran || m.mapel || '',
        Jenjang: m.Jenjang || m.paket || '',
        kelas: m.kelas || '',
        semester: m.semester || '',
        Unit: m.Unit || m.babUnit || '',
        materiPokok: m.materiPokok ? (Array.isArray(m.materiPokok) ? m.materiPokok.join(', ') : String(m.materiPokok)) : ''
      }));

      const wb = XLSX.utils.book_new();

      const wsSilabus = XLSX.utils.json_to_sheet(exportSilabusData);
      XLSX.utils.book_append_sheet(wb, wsSilabus, 'MASTER_SILABUS');

      const wsModul = XLSX.utils.json_to_sheet(exportModulData);
      XLSX.utils.book_append_sheet(wb, wsModul, 'KURIKULUM_MODUL');

      XLSX.writeFile(wb, `MASTER_SILABUS_BERSIH_${new Date().toISOString().slice(0, 10)}.xlsx`);

      setSyncToast(`Berhasil mengekspor ${exportSilabusData.length} baris MASTER_SILABUS (15 kolom bersih) & ${exportModulData.length} Modul ke Excel!`);
      setTimeout(() => setSyncToast(null), 4000);
    } catch (err: any) {
      console.error(err);
      alert('Gagal mengekspor data: ' + (err?.message || err));
    }
  };

  const subTabs = [
    { id: 'dashboard', label: 'Dashboard Penugasan', icon: CheckSquare },
    { id: 'buat-penugasan', label: 'Buat Penugasan', icon: Plus },
    { id: 'generator-silabus', label: 'Generator Soal Otomatis', icon: Sparkles },
    { id: 'daftar-tugas', label: 'Daftar Penugasan', icon: FileText, count: tugasList.length, urgentCount: urgentDeadlineTasks.length },
    { id: 'simulasi-tugas', label: 'Bank Soal & Simulasi', icon: Laptop },
    { id: 'pengumpulan', label: 'Pengumpulan Siswa', icon: CheckCircle2, count: submissions.filter(s => s.status !== 'Belum Mengumpulkan').length },
    { id: 'pemeriksaan-nilai', label: 'Pemeriksaan & Penilaian', icon: Award },
    { id: 'rekap-nilai', label: 'Rekap Nilai', icon: FileSpreadsheet },
    { id: 'riwayat-penugasan', label: 'Riwayat Penugasan', icon: Clock },
  ];

  const handleSubTabChange = (tabId: string) => {
    setActiveSubTab(tabId);
    setSearchTerm('');
    setFilterKelas('');
    setFilterStatus('');
    setFilterKategori('');
    setFilterUrgentDeadline(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // Dynamic Subjects filtered by chosen Kelas in modal Buat Tugas
  const availableMapelForNewTugas = useMemo(() => {
    if (!newTugas.kelas) return [];
    const set = new Set<string>();
    silabusRows.forEach(r => {
      const cleanR = String(r.kelas || '').replace(/\D/g, '');
      const cleanK = String(newTugas.kelas).replace(/\D/g, '');
      if (cleanR === cleanK || matchClass(r.kelas, newTugas.kelas)) {
        if (r.mataPelajaran) set.add(r.mataPelajaran);
      }
    });
    if (set.size === 0) {
      ['Bahasa Indonesia', 'Matematika', 'Ilmu Pengetahuan Alam (IPA)', 'Ilmu Pengetahuan Sosial (IPS)', 'Pendidikan Pancasila (PPKn)', 'Pendidikan Agama & Budi Pekerti', 'Bahasa Inggris', 'Seni Budaya', 'Pendidikan Jasmani & Olahraga (PJOK)'].forEach(m => set.add(m));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [newTugas.kelas, silabusRows]);

  // Dynamic Judul Tugas / topikSubTugas filtered by chosen Kelas & Mapel
  const availableTopicsForNewTugas = useMemo(() => {
    if (!newTugas.kelas || !newTugas.mapel) return [];
    const set = new Set<string>();
    silabusRows.forEach(r => {
      const cleanR = String(r.kelas || '').replace(/\D/g, '');
      const cleanK = String(newTugas.kelas).replace(/\D/g, '');
      const matchK = cleanR === cleanK || matchClass(r.kelas, newTugas.kelas);
      const matchM = r.mataPelajaran && r.mataPelajaran.toLowerCase() === newTugas.mapel.toLowerCase();
      if (matchK && matchM) {
        if (r.topikSubTugas && r.topikSubTugas.trim()) set.add(r.topikSubTugas.trim());
        else if (r.temaModul && r.temaModul.trim()) set.add(r.temaModul.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [newTugas.kelas, newTugas.mapel, silabusRows]);

  // Helper handlers for question builder in new task modal
  const handleSaveQuestionToNewTugas = () => {
    if (!newQuestionForm.pertanyaan.trim()) {
      Swal.fire({
        icon: 'warning',
        title: 'Teks Soal Kosong',
        text: 'Mohon isi teks pertanyaan tugas terlebih dahulu.'
      });
      return;
    }

    const newQuestionItem = {
      no: editingQuestionIndex !== null ? editingQuestionIndex + 1 : (newTugas.soalList?.length || 0) + 1,
      soal: newQuestionForm.pertanyaan.trim(),
      pertanyaan: newQuestionForm.pertanyaan.trim(),
      opsiA: newQuestionForm.opsiA.trim() || 'Pilihan A',
      opsiB: newQuestionForm.opsiB.trim() || 'Pilihan B',
      opsiC: newQuestionForm.opsiC.trim() || 'Pilihan C',
      opsiD: newQuestionForm.opsiD.trim() || 'Pilihan D',
      options: [
        newQuestionForm.opsiA.trim() || 'Pilihan A',
        newQuestionForm.opsiB.trim() || 'Pilihan B',
        newQuestionForm.opsiC.trim() || 'Pilihan C',
        newQuestionForm.opsiD.trim() || 'Pilihan D',
      ],
      kunci: newQuestionForm.kunci,
      kunciJawaban: newQuestionForm.kunci,
      jawabanBenar: newQuestionForm.kunci,
      pembahasan: newQuestionForm.pembahasan.trim(),
      tipe: 'PILIHAN_GANDA'
    };

    let updatedList = [...(newTugas.soalList || [])];
    if (editingQuestionIndex !== null && editingQuestionIndex >= 0) {
      updatedList[editingQuestionIndex] = newQuestionItem;
    } else {
      updatedList.push(newQuestionItem);
    }

    setNewTugas({ ...newTugas, soalList: updatedList });
    setNewQuestionForm({
      pertanyaan: '',
      opsiA: '',
      opsiB: '',
      opsiC: '',
      opsiD: '',
      kunci: 'A',
      pembahasan: ''
    });
    setEditingQuestionIndex(null);
    setShowAddQuestionBox(false);
  };

  const openUnifiedSoalGenerator = (opts: { sourceMode?: 'manual' | 'pdf' | 'silabus' | 'batch'; targetMapelId?: string; kelas?: string; mapel?: string; judul?: string }) => {
    try {
      sessionStorage.setItem('unified_soal_prefill', JSON.stringify(opts));
      window.dispatchEvent(new CustomEvent('unified-soal-prefill'));
    } catch {}
    handleSubTabChange('generator-silabus');
  };

  const handleDeleteQuestionFromNewTugas = (index: number) => {
    const updated = (newTugas.soalList || []).filter((_, i) => i !== index);
    setNewTugas({ ...newTugas, soalList: updated });
  };

  // Create Task Action
  const handleCreateTugas = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTugas.judul.trim() || !newTugas.mapel.trim() || !newTugas.kelas || !newTugas.tenggat) {
      alert('Mohon lengkapi Judul, Mata Pelajaran, Kelas, dan Tenggat Waktu tugas.');
      return;
    }

    const classStudentsCount = students.filter(s => matchStatusActive(s.status) && matchClass(s.class, newTugas.kelas)).length;
    const totalSiswa = classStudentsCount;

    const id = `TGS-${String(Date.now()).slice(-4)}`;
    
    const soal20 = (newTugas.soalList && newTugas.soalList.length > 0)
      ? newTugas.soalList
      : [];

    const initialStatus = computeTaskStatus({
      tanggalMulai: newTugas.tanggalMulai,
      tenggat: newTugas.tenggat,
      kumpul: 0,
      isAccGuru: false
    });

    const createdItem: TugasItem = {
      id,
      judul: newTugas.judul.trim(),
      mapel: newTugas.mapel.trim(),
      kelas: newTugas.kelas,
      tingkatKelas: String(newTugas.kelas || '').replace(/\D/g, '') || '4',
      tanggalMulai: newTugas.tanggalMulai,
      tenggat: newTugas.tenggat,
      kategori: newTugas.kategori || 'Kuis Pilihan Ganda (Auto-Grading)',
      deskripsi: newTugas.deskripsi.trim() || '1. Kerjakan tugas secara mandiri, jujur, dan teliti.\n2. Dilarang menyontek atau menyalin pekerjaan peserta didik lain.\n3. Kumpulkan tugas sebelum batas tanggal dan waktu tenggat berakhir.',
      kumpul: 0,
      totalSiswa,
      status: initialStatus,
      isAccGuru: false,
      avg: 0,
      createdAt: new Date().toISOString().split('T')[0],
      isAutoGrading: newTugas.isAutoGrading !== false,
      soalList: soal20
    };

    const updated = [createdItem, ...tugasList];
    saveTugasList(updated);

    // Initialize blank submission records for this class
    const matchingStudents = students.filter(s => matchStatusActive(s.status) && matchClass(s.class, newTugas.kelas));
    if (matchingStudents.length > 0) {
      const newSubs: SubmissionItem[] = matchingStudents.map(st => ({
        tugasId: id,
        studentId: st.id,
        studentName: st.name,
        nisn: st.nisn || '-',
        kelas: st.class,
        status: 'Belum Mengumpulkan',
        nilai: null,
        catatanGuru: ''
      }));
      saveSubmissions([...submissions, ...newSubs]);
    }

    setNewTugas({
      judul: '',
      mapel: '',
      kelas: '',
      tanggalMulai: new Date().toISOString().slice(0, 10),
      tenggat: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      kategori: 'Kuis Pilihan Ganda (Auto-Grading)',
      deskripsi: '1. Kerjakan tugas secara mandiri, jujur, dan teliti.\n2. Dilarang menyontek atau menyalin pekerjaan peserta didik lain.\n3. Kumpulkan tugas sebelum batas tanggal dan waktu tenggat berakhir.',
      isAutoGrading: true,
      soalList: []
    });
    setSelectedSilabusTopic('');
    setShowAddModal(false);
    setActiveSubTab('daftar-tugas');
    setSyncToast(`Tugas KBM baru [${id}] berhasil diterbitkan dengan status ${initialStatus}!`);
    setTimeout(() => setSyncToast(null), 3500);
  };

  // Handler for ACC Guru (Status -> Selesai)
  const handleAccGuru = (task: TugasItem) => {
    Swal.fire({
      title: 'Konfirmasi ACC Guru',
      html: `Apakah Anda ingin meng-ACC tugas <strong>"${task.judul}"</strong>?<br/><span class="text-xs text-slate-500">Status tugas akan otomatis diset menjadi <strong>Selesai</strong>.</span>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#10b981',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, ACC Sekarang',
      cancelButtonText: 'Batal'
    }).then((res) => {
      if (res.isConfirmed) {
        const updated = tugasList.map(t => {
          if (t.id === task.id) {
            return {
              ...t,
              status: 'Selesai',
              isAccGuru: true,
              statusAcc: true
            };
          }
          return t;
        });
        saveTugasList(updated);
        setSyncToast(`✓ Tugas [${task.id}] telah di-ACC Guru dan berstatus Selesai.`);
        setTimeout(() => setSyncToast(null), 3500);
      }
    });
  };

  // Edit Task Action
  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModal) return;

    const computedStatus = computeTaskStatus({
      tanggalMulai: editModal.tanggalMulai,
      tenggat: editModal.tenggat,
      kumpul: editModal.kumpul,
      isAccGuru: editModal.isAccGuru || editModal.status === 'Selesai',
      status: editModal.status,
      soalList: editModal.soalList
    });

    const updated = tugasList.map(t => {
      if (t.id === editModal.id) {
        return {
          ...t,
          ...editModal,
          status: computedStatus,
          isAccGuru: computedStatus === 'Selesai',
          statusAcc: computedStatus === 'Selesai',
          avg: Number(editModal.avg || 0)
        };
      }
      return t;
    });

    saveTugasList(updated);
    setEditModal(null);
    Swal.fire({
      icon: 'success',
      title: 'Tugas Diperbarui',
      text: `Perubahan tugas ${editModal.judul} berhasil disimpan dengan status ${computedStatus}.`,
      timer: 2000,
      showConfirmButton: false
    });
  };

  // Delete Task Action
  const handleConfirmDelete = () => {
    if (!deleteModal) return;
    const updated = tugasList.filter(t => t.id !== deleteModal.id);
    saveTugasList(updated);
    // Also clean up submissions
    const cleanSubs = submissions.filter(s => s.tugasId !== deleteModal.id);
    saveSubmissions(cleanSubs);
    if (selectedTugasId === deleteModal.id) {
      setSelectedTugasId(updated[0]?.id || '');
    }
    setDeleteModal(null);
  };

  // Grading / Submission update for a student
  const handleUpdateStudentSubmission = (
    studentId: string, 
    status: 'Sudah Mengumpulkan' | 'Belum Mengumpulkan' | 'Terlambat', 
    nilai: number | null, 
    catatanGuru: string
  ) => {
    if (!selectedTugasId) return;

    let updatedSubs = [...submissions];
    const existingIndex = updatedSubs.findIndex(s => s.tugasId === selectedTugasId && s.studentId === studentId);
    
    if (existingIndex >= 0) {
      updatedSubs[existingIndex] = {
        ...updatedSubs[existingIndex],
        status,
        nilai,
        catatanGuru,
        submittedAt: status !== 'Belum Mengumpulkan' ? (updatedSubs[existingIndex].submittedAt || new Date().toLocaleString('id-ID')) : undefined
      };
    } else {
      const student = students.find(s => s.id === studentId);
      updatedSubs.push({
        tugasId: selectedTugasId,
        studentId,
        studentName: student?.name || 'Siswa',
        nisn: student?.nisn || '-',
        kelas: student?.class || '',
        status,
        nilai,
        catatanGuru,
        submittedAt: status !== 'Belum Mengumpulkan' ? new Date().toLocaleString('id-ID') : undefined
      });
    }

    saveSubmissions(updatedSubs);

    // Recalculate parent task kumpul & avg
    const taskSubs = updatedSubs.filter(s => s.tugasId === selectedTugasId);
    const kumpulCount = taskSubs.filter(s => s.status === 'Sudah Mengumpulkan' || s.status === 'Terlambat').length;
    const gradedSubs = taskSubs.filter(s => s.nilai !== null && s.nilai !== undefined);
    const avgScore = gradedSubs.length > 0 
      ? Math.round(gradedSubs.reduce((acc, curr) => acc + Number(curr.nilai || 0), 0) / gradedSubs.length)
      : 0;

    const taskStatus = kumpulCount >= (taskSubs.length || 1) && gradedSubs.length === taskSubs.length 
      ? 'Selesai Dinilai' 
      : kumpulCount > 0 ? 'Menunggu Penilaian' : 'Aktif Mengumpulkan';

    const updatedTugas = tugasList.map(t => {
      if (t.id === selectedTugasId) {
        return {
          ...t,
          kumpul: kumpulCount,
          avg: avgScore,
          status: taskStatus as any
        };
      }
      return t;
    });

    saveTugasList(updatedTugas);
  };

  const selectedTugas = tugasList.find(t => t.id === selectedTugasId);
  const studentsInSelectedClass = useMemo(() => {
    if (!selectedTugas) return [];
    return students
      .filter(s => matchStatusActive(s.status) && matchClass(s.class, selectedTugas.kelas))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'id'));
  }, [students, selectedTugas]);

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Title & Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-100/80 shadow-2xs flex-shrink-0">
            <CheckSquare size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">
              Penugasan KBM Siswa
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Manajemen pembagian tugas KBM, pemantauan status pengumpulan, & pemberian umpan balik nilai.
            </p>
          </div>
        </div>

        {/* Header Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Quick Summary Pill */}
          <div className="hidden sm:flex items-center gap-2 px-3.5 py-2 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-semibold text-slate-600">
            <span><strong className="text-slate-900">{stats.totalTugas}</strong> Tugas</span>
            <span className="text-slate-300">•</span>
            <span className="text-emerald-700 font-bold">{stats.tugasAktif} Aktif</span>
            <span className="text-slate-300">•</span>
            <span>{stats.tingkatPenyerahan}% Kumpul</span>
          </div>

          {/* Notification Badge Pengingat Tenggat < 24 Jam */}
          <div className="relative" ref={deadlinePopoverRef}>
            <button
              type="button"
              onClick={() => setShowDeadlinePopover((prev) => !prev)}
              className={`relative px-3.5 py-2.5 rounded-2xl text-xs font-black border transition active:scale-95 flex items-center gap-2 cursor-pointer ${
                urgentDeadlineTasks.length > 0
                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 shadow-xs'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200/80'
              }`}
              title={
                urgentDeadlineTasks.length > 0
                  ? `${urgentDeadlineTasks.length} tugas memiliki tenggat waktu kurang dari 24 jam`
                  : 'Tidak ada tugas dengan tenggat waktu kurang dari 24 jam'
              }
            >
              <span className="relative inline-flex items-center justify-center">
                <Bell
                  size={16}
                  className={urgentDeadlineTasks.length > 0 ? 'text-amber-600' : 'text-slate-400'}
                />
                {urgentDeadlineTasks.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-600" />
                  </span>
                )}
              </span>
              <span className="hidden sm:inline">Pengingat</span>
              <span
                className={`min-w-[20px] h-5 px-1.5 rounded-full inline-flex items-center justify-center text-[10px] font-black ${
                  urgentDeadlineTasks.length > 0
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {urgentDeadlineTasks.length}
              </span>
            </button>

            {showDeadlinePopover && (
              <div className="absolute right-0 mt-2 w-[310px] sm:w-[370px] bg-white rounded-2xl border border-slate-200 shadow-2xl z-40 overflow-hidden animate-in fade-in slide-in-from-top-2">
                <div className="px-4 py-3 bg-gradient-to-r from-amber-50 to-rose-50 border-b border-amber-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={16} className="text-rose-600 flex-shrink-0" />
                    <div>
                      <p className="text-xs font-black text-slate-900">
                        Pengingat Tenggat &lt; 24 Jam
                      </p>
                      <p className="text-[10px] text-slate-500 font-medium">
                        {urgentDeadlineTasks.length > 0
                          ? `${urgentDeadlineTasks.length} tugas KBM segera berakhir`
                          : 'Semua tugas masih di luar batas 24 jam'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDeadlinePopover(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-white/70 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {urgentDeadlineTasks.length === 0 ? (
                    <div className="p-6 text-center space-y-1.5">
                      <CheckCircle2 size={26} className="mx-auto text-emerald-500" />
                      <p className="text-xs font-bold text-slate-700">
                        Tidak Ada Tenggat Mendesak
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Saat ini belum ada tugas aktif dengan tenggat kurang dari 24 jam.
                      </p>
                    </div>
                  ) : (
                    urgentDeadlineTasks.slice(0, 8).map(({ task, info }, idx) => (
                      <div key={`urgent-task-${task.id || 't'}-${idx}`} className="p-3.5 hover:bg-slate-50 transition space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-black text-slate-900 truncate">
                              {task.judul}
                            </p>
                            <p className="text-[11px] text-slate-500 font-medium truncate">
                              {task.mapel} • {formatClassLabel(task.kelas, true)}
                            </p>
                          </div>
                          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-black">
                            <Clock size={10} />
                            {info.label}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                          <span className="font-mono">Tenggat: {task.tenggat}</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setViewDetailModal(task);
                                setShowDeadlinePopover(false);
                              }}
                              className="px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold cursor-pointer"
                            >
                              Detail
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTugasId(task.id);
                                setActiveSubTab('pengumpulan');
                                setShowDeadlinePopover(false);
                              }}
                              className="px-2 py-0.5 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold cursor-pointer"
                            >
                              Nilai ({task.kumpul}/{task.totalSiswa})
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {urgentDeadlineTasks.length > 0 && (
                  <div className="p-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubTab('daftar-tugas');
                        setFilterUrgentDeadline(true);
                        setShowDeadlinePopover(false);
                      }}
                      className="w-full py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition cursor-pointer"
                    >
                      Tampilkan Semua Tugas Tenggat &lt; 24 Jam ({urgentDeadlineTasks.length})
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              const today = new Date().toISOString().slice(0, 10);
              const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
              setNewTugas({
                judul: '',
                mapel: '',
                kelas: '4',
                tanggalMulai: today,
                tenggat: nextWeek,
                kategori: 'Kuis Pilihan Ganda (Auto-Grading)',
                deskripsi: '1. Kerjakan tugas secara mandiri, jujur, dan teliti.\n2. Dilarang menyontek atau menyalin pekerjaan peserta didik lain.\n3. Kumpulkan tugas sebelum batas tanggal dan waktu tenggat berakhir.',
                isAutoGrading: true,
                soalList: []
              });
              setSelectedSilabusTopic('');
              setShowAddModal(true);
            }}
            className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl text-xs font-black shadow-md shadow-rose-200 transition active:scale-95 flex items-center gap-2 cursor-pointer"
          >
            <Plus size={16} />
            <span>+ Buat Tugas Manual</span>
          </button>

          <button
            type="button"
            onClick={() => setShowBankSoalModal(true)}
            className="px-3.5 py-2.5 bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200/80 rounded-2xl text-xs font-black transition active:scale-95 flex items-center gap-1.5 cursor-pointer"
            title="Kelola Bank Soal CBT & Google Spreadsheet"
          >
            <BookOpen size={15} className="text-cyan-600" />
            <span>Bank Soal CBT ({bankSoalList.length})</span>
          </button>
        </div>
      </div>

      {/* Reminder Alert Banner jika ada tugas dengan tenggat < 24 jam */}
      {urgentDeadlineTasks.length > 0 && !dismissedDeadlineBanner && (
        <div className="bg-gradient-to-r from-amber-50 via-rose-50/70 to-amber-50 border border-amber-300/90 text-slate-800 px-4 py-3 rounded-2xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs animate-in fade-in slide-in-from-top-2">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Bell size={16} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black text-rose-800">
                  Pengingat Tenggat &lt; 24 Jam
                </span>
                <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black">
                  {urgentDeadlineTasks.length} Tugas
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Terdekat: <strong className="text-slate-900">{urgentDeadlineTasks[0].task.judul}</strong> ({urgentDeadlineTasks[0].task.mapel} • {formatClassLabel(urgentDeadlineTasks[0].task.kelas, true)}) — berakhir{' '}
                <strong className="text-rose-700">{urgentDeadlineTasks[0].info.label}</strong>.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('daftar-tugas');
                setFilterUrgentDeadline(true);
              }}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-black transition cursor-pointer"
            >
              Filter Tugas Mendesak
            </button>
            <button
              type="button"
              onClick={() => setDismissedDeadlineBanner(true)}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-white/80 rounded-lg transition cursor-pointer"
              title="Tutup banner pengingat"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Sync Toast Notification */}
      {syncToast && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-2xl text-xs font-bold flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-600 flex-shrink-0" />
            <span>{syncToast}</span>
          </div>
          <button onClick={() => setSyncToast(null)} className="text-emerald-500 hover:text-emerald-700">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Sub-Navigation */}
      <div className="md:hidden bg-white p-3 rounded-2xl border border-slate-200/80 shadow-xs">
        <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">
          Pilih Sub-Menu Penugasan:
        </label>
        <div className="relative">
          <select
            value={activeSubTab}
            onChange={(e) => handleSubTabChange(e.target.value)}
            className="w-full pl-3.5 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 appearance-none transition"
          >
            {subTabs.map((tab) => (
              <option key={tab.id} value={tab.id}>
                {tab.label} {tab.count !== undefined ? `(${tab.count})` : ''} {tab.urgentCount ? `• ${tab.urgentCount} Tenggat <24j` : ''}
              </option>
            ))}
          </select>
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
            ▼
          </div>
        </div>
      </div>

      <div className="hidden md:flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleSubTabChange(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all whitespace-nowrap active:scale-95 cursor-pointer ${
                isActive
                  ? 'bg-rose-600 text-white shadow-md shadow-rose-200 font-black'
                  : 'bg-white text-slate-600 hover:bg-slate-50 hover:text-rose-600 border border-slate-200/80 shadow-2xs'
              }`}
            >
              <Icon size={16} className={isActive ? 'text-white' : 'text-slate-400'} />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}>
                  {tab.count}
                </span>
              )}
              {tab.urgentCount !== undefined && tab.urgentCount > 0 && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-black ${
                    isActive
                      ? 'bg-amber-300 text-amber-950'
                      : 'bg-rose-600 text-white animate-pulse'
                  }`}
                  title={`${tab.urgentCount} tugas memiliki tenggat waktu kurang dari 24 jam`}
                >
                  <Bell size={10} />
                  {tab.urgentCount} &lt;24j
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* REDIRECT NOTICE IF OLD SILABUS TABS ACCESSED */}
      {(activeSubTab === 'silabus-master' || activeSubTab === 'berkas-silabus') && (
        <div className="bg-white p-8 rounded-3xl border border-slate-200/80 shadow-xs text-center space-y-4 max-w-xl mx-auto my-6 animate-in fade-in">
          <div className="w-14 h-14 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto border border-rose-100">
            <BookOpen size={28} />
          </div>
          <div>
            <h3 className="text-base font-black text-slate-900">
              Katalog Silabus & Berkas Materi Telah Dipindahkan ke Menu Khusus
            </h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Agar menu Penugasan terasa jauh lebih ringan dan cepat saat dibuka, seluruh Katalog Silabus Kurikulum dan Berkas Materi Google Drive kini memiliki ruang kerja khusus tersendiri di bilah menu sidebar.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(new CustomEvent('switch-erp-tab', { detail: 'silabus-materi' }));
            }}
            className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl transition shadow-md shadow-rose-200 inline-flex items-center gap-2 cursor-pointer"
          >
            <BookOpen size={14} />
            <span>Buka Menu Silabus & Materi Sekarang</span>
          </button>
        </div>
      )}
      {/* BUAT PENUGASAN TAB */}
      {activeSubTab === 'buat-penugasan' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-black text-slate-900">Buat Penugasan Baru</h3>
              <p className="text-xs text-slate-500 mt-1">
                Buat penugasan manual per kelas &amp; mata pelajaran atau susun langsung dari topik MASTER_SILABUS.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus size={15} />
                <span>Buka Form Buat Penugasan</span>
              </button>
              <button
                type="button"
                onClick={() => handleSubTabChange('generator-silabus')}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Sparkles size={15} />
                <span>Generator Otomatis Silabus</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GENERATOR SOAL OTOMATIS (MASTER_SILABUS) TAB */}
      {activeSubTab === 'generator-silabus' && (
        <SilabusGeneratorTab
          mode="penugasan"
          existingTugasList={tugasList}
          onTasksUpdated={(nextTugas, newQs) => {
            saveTugasList(nextTugas);
            if (newQs.length > 0) {
              const mergedBank = [...newQs, ...masterSoalList.filter(m => !newQs.some(n => n.SOAL_ID === m.SOAL_ID))];
              setMasterSoalList(mergedBank);
              db.set('soal_penugasan_master', mergedBank);
            }
          }}
          onOpenPreview={(task) => {
            setSimulasiModalConfig({
              examTitle: task.judul,
              examId: task.id,
              kelas: task.kelas || '4',
              durasiMenit: 60,
              questions: Array.isArray(task.soalList) ? task.soalList : []
            });
            setShowSimulasiModal(true);
          }}
        />
      )}

      {/* PEMERIKSAAN & PENILAIAN ESAI AI TAB */}
      {activeSubTab === 'pemeriksaan-nilai' && (
        <PemeriksaanPenilaianTab
          tugasList={tugasList}
          submissions={submissions}
          onSubmissionsUpdated={(nextSubs) => {
            saveSubmissions(nextSubs);
          }}
        />
      )}

      {/* REKAP NILAI PENUGASAN TAB */}
      {activeSubTab === 'rekap-nilai' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-black text-slate-900">Rekapitulasi Nilai Penugasan</h3>
              <p className="text-xs text-slate-500">Ringkasan rata-rata nilai dan progres pengumpulan seluruh penugasan aktif.</p>
            </div>
            <button
              type="button"
              onClick={() => handleSubTabChange('pemeriksaan-nilai')}
              className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold cursor-pointer"
            >
              Buka Pemeriksaan Esai
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                  <th className="p-3">Kode</th>
                  <th className="p-3">Judul Penugasan</th>
                  <th className="p-3">Kelas &amp; Mapel</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Dikumpulkan</th>
                  <th className="p-3">Rata-Rata Nilai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tugasList.slice(0, 100).map((t) => {
                  const taskSubs = submissions.filter(
                    (s) => s.tugasId === t.id && s.status !== 'Belum Mengumpulkan'
                  );
                  const avgScore =
                    taskSubs.length > 0
                      ? Math.round(
                          taskSubs.reduce((acc, cur) => acc + (Number(cur.nilai) || 0), 0) / taskSubs.length
                        )
                      : Number(t.avg || 0);
                  return (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="p-3 font-mono font-bold text-slate-700">{t.kodeSubTugas || t.id}</td>
                      <td className="p-3 font-semibold text-slate-900">{t.judul}</td>
                      <td className="p-3 text-slate-600">Kelas {t.kelas} • {t.mapel}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[10px]">
                          {t.status}
                        </span>
                      </td>
                      <td className="p-3 font-semibold text-blue-700">{taskSubs.length} Siswa</td>
                      <td className="p-3 font-extrabold text-emerald-700">{avgScore}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* RIWAYAT PENUGASAN TAB */}
      {activeSubTab === 'riwayat-penugasan' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
          <h3 className="text-base font-black text-slate-900">Riwayat Penugasan (Selesai &amp; Diarsipkan)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {tugasList
              .filter((t) => ['SELESAI', 'DIBATALKAN', 'TIDAK AKTIF'].includes(String(t.status || '').toUpperCase()))
              .slice(0, 60)
              .map((t) => (
                <div key={t.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{t.judul}</p>
                    <p className="text-[11px] text-slate-500">
                      Kelas {t.kelas} • {t.mapel} • Tenggat: {t.tenggat || '-'}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-700 shrink-0">
                    {t.status}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* DASHBOARD TAB */}
      {activeSubTab === 'dashboard' && (
        <div className="space-y-6 animate-in fade-in">
          {/* Dynamic KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div 
              onClick={() => handleSubTabChange('daftar-tugas')}
              className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-1.5 cursor-pointer hover:border-rose-300 transition group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">Tugas Terdaftar</span>
                <span className="p-1.5 rounded-xl bg-rose-50 text-rose-600">
                  <FileText size={16} />
                </span>
              </div>
              <div className="text-3xl font-black text-rose-600">
                {stats.totalTugas} <span className="text-xs font-bold text-slate-400">Tugas</span>
              </div>
              <p className="text-[11px] text-rose-600 font-bold group-hover:underline flex items-center gap-1">
                <span>{stats.tugasAktif} Tugas Aktif</span> &rarr;
              </p>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">Tingkat Penyerahan</span>
                <span className="p-1.5 rounded-xl bg-emerald-50 text-emerald-600">
                  <CheckCircle2 size={16} />
                </span>
              </div>
              <div className="text-3xl font-black text-emerald-600">
                {stats.tingkatPenyerahan}%
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                {stats.totalKumpul} lembar tugas diserahkan
              </p>
            </div>

            <div 
              onClick={() => handleSubTabChange('pengumpulan')}
              className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-1.5 cursor-pointer hover:border-purple-300 transition group"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500">Tugas Selesai Dinilai</span>
                <span className="p-1.5 rounded-xl bg-purple-50 text-purple-600">
                  <Award size={16} />
                </span>
              </div>
              <div className="text-3xl font-black text-purple-600">
                {stats.tugasSelesai} <span className="text-xs font-bold text-slate-400">Tugas</span>
              </div>
              <p className="text-[11px] text-purple-600 font-bold group-hover:underline flex items-center gap-1">
                <span>Rata-rata Nilai: {stats.overallAvg}</span> &rarr;
              </p>
            </div>
          </div>

          {/* Quick Actions & Recent Tasks */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h2 className="text-sm font-black text-slate-800 flex items-center gap-2">
                <Clock size={16} className="text-rose-600" />
                Daftar Tugas KBM Terkini
              </h2>
              {tugasList.length > 0 && (
                <button 
                  onClick={() => handleSubTabChange('daftar-tugas')}
                  className="text-xs font-bold text-rose-600 hover:underline"
                >
                  Lihat Semua ({tugasList.length})
                </button>
              )}
            </div>

            {tugasList.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <div className="w-14 h-14 bg-rose-50 text-rose-500 rounded-2xl flex items-center justify-center mx-auto border border-rose-100">
                  <CheckSquare size={28} />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-800">Belum Ada Tugas KBM</h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    Buat tugas pembelajaran pertama untuk memulai pembagian tugas dan penilaian siswa.
                  </p>
                </div>
                <button
                  onClick={() => setShowAddModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition"
                >
                  <Plus size={14} />
                  <span>Tambah Tugas KBM</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {tugasList.slice(0, 6).map((t, idx) => (
                  <div 
                    key={`recent-task-${t.id || 't'}-${idx}`}
                    className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/80 hover:bg-white hover:border-rose-300 transition space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-rose-100/70 text-rose-700 font-mono font-bold text-[10px]">
                        {t.id}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                        t.status === 'Selesai Dinilai' ? 'bg-emerald-100 text-emerald-800' :
                        t.status === 'Menunggu Penilaian' ? 'bg-amber-100 text-amber-800' :
                        'bg-sky-100 text-sky-800'
                      }`}>
                        {t.status}
                      </span>
                    </div>

                    <div>
                      <h4 className="font-extrabold text-slate-900 text-sm line-clamp-1">{t.judul}</h4>
                      <p className="text-xs text-slate-500 font-medium mt-0.5 flex items-center gap-1.5">
                        <span>{t.mapel}</span> &bull; 
                        <span className="font-bold text-slate-700">{formatClassLabel(t.kelas, true)}</span>
                      </p>
                    </div>

                    <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="flex items-center gap-1">
                          <Calendar size={12} className="text-slate-400" />
                          Tenggat: {t.tenggat}
                        </span>
                        {(() => {
                          const rem = getDeadlineReminderInfo(t, nowMs);
                          if (!rem.isUrgent) return null;
                          return (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200 text-[9px] font-black animate-pulse">
                              <Bell size={9} />
                              &lt;24j ({rem.label})
                            </span>
                          );
                        })()}
                      </div>
                      <span className="font-bold text-slate-700 shrink-0">
                        {t.kumpul}/{t.totalSiswa} Terkumpul
                      </span>
                    </div>

                    <div className="pt-1 flex items-center gap-2">
                      <button
                        onClick={() => {
                          setSelectedTugasId(t.id);
                          setActiveSubTab('pengumpulan');
                        }}
                        className="w-full py-1.5 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-rose-600 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1"
                      >
                        <CheckCircle2 size={13} />
                        <span>Nilai Pengumpulan</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* DAFTAR TUGAS KBM TAB */}
      {activeSubTab === 'daftar-tugas' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-5">
          {/* Unified Clean Filter & Toolbar */}
          <div className="bg-slate-50/80 p-4 rounded-2xl border border-slate-200/80 space-y-3">
            {/* Top row: Search & Primary Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
              {/* Search Bar */}
              <div className="lg:col-span-3 relative">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input 
                  type="text" 
                  placeholder="Cari judul tugas, modul, mapel, kelas..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 font-medium"
                />
                {searchTerm && (
                  <button onClick={() => setSearchTerm('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer">
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Paket Filter */}
              <div className="lg:col-span-2">
                <select
                  value={filterPaket}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFilterPaket(val);
                    if (val === 'A' && !['4', '5', '6'].includes(filterKelas.replace(/\D/g, ''))) setFilterKelas('');
                    else if (val === 'B' && !['7', '8', '9'].includes(filterKelas.replace(/\D/g, ''))) setFilterKelas('');
                    else if (val === 'C' && !['10', '11', '12'].includes(filterKelas.replace(/\D/g, ''))) setFilterKelas('');
                  }}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                >
                  <option value="SEMUA">Semua Jenjang / Paket</option>
                  <option value="A">Paket A (SD - Kls 4-6)</option>
                  <option value="B">Paket B (SMP - Kls 7-9)</option>
                  <option value="C">Paket C (SMA - Kls 10-12)</option>
                </select>
              </div>

              {/* Kelas Filter */}
              <div className="lg:col-span-2">
                <select
                  value={filterKelas}
                  onChange={(e) => setFilterKelas(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                >
                  <option value="">Semua Kelas</option>
                  {(filterPaket === 'SEMUA' || filterPaket === 'A') && (
                    <optgroup label="Paket A (SD)">
                      <option value="4">Kelas 4 ({classCounts['4'] || 0} Tugas)</option>
                      <option value="5">Kelas 5 ({classCounts['5'] || 0} Tugas)</option>
                      <option value="6">Kelas 6 ({classCounts['6'] || 0} Tugas)</option>
                    </optgroup>
                  )}
                  {(filterPaket === 'SEMUA' || filterPaket === 'B') && (
                    <optgroup label="Paket B (SMP)">
                      <option value="7">Kelas 7 ({classCounts['7'] || 0} Tugas)</option>
                      <option value="8">Kelas 8 ({classCounts['8'] || 0} Tugas)</option>
                      <option value="9">Kelas 9 ({classCounts['9'] || 0} Tugas)</option>
                    </optgroup>
                  )}
                  {(filterPaket === 'SEMUA' || filterPaket === 'C') && (
                    <optgroup label="Paket C (SMA)">
                      <option value="10">Kelas 10 ({classCounts['10'] || 0} Tugas)</option>
                      <option value="11">Kelas 11 ({classCounts['11'] || 0} Tugas)</option>
                      <option value="12">Kelas 12 ({classCounts['12'] || 0} Tugas)</option>
                    </optgroup>
                  )}
                  <optgroup label="Kelas Spesifik">
                    {allDistinctClasses.filter(c => !['4','5','6','7','8','9','10','11','12'].includes(c)).map(c => {
                      const studentCount = students.filter(s => matchStatusActive(s.status) && matchClass(s.class, c)).length;
                      return (
                        <option key={c} value={c}>
                          Kelas {formatClassNumber(c)} ({studentCount} Siswa)
                        </option>
                      );
                    })}
                  </optgroup>
                </select>
              </div>

              {/* Jenis Tugas Filter */}
              <div className="lg:col-span-2">
                <select
                  value={filterKategori}
                  onChange={(e) => setFilterKategori(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                  title="Filter Berdasarkan Jenis Tugas"
                >
                  <option value="">Semua Jenis Tugas ({DAFTAR_JENIS_TUGAS.length})</option>
                  {DAFTAR_JENIS_TUGAS.map((jt) => (
                    <option key={jt.id} value={jt.id}>
                      {jt.nama} ({jt.sub})
                    </option>
                  ))}
                </select>
              </div>

              {/* Status Filter */}
              <div className="lg:col-span-2">
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                >
                  <option value="">Semua Status</option>
                  <option value="Aktif">Aktif</option>
                  <option value="Menunggu">Menunggu ACC</option>
                  <option value="Selesai">Selesai (ACC)</option>
                  <option value="Tidak Aktif">Tidak Aktif</option>
                </select>
              </div>

              {/* Semester Filter */}
              <div className="lg:col-span-1">
                <select
                  value={filterSemester}
                  onChange={(e) => setFilterSemester(e.target.value)}
                  className="w-full px-2 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                >
                  <option value="SEMUA">Semua Sem.</option>
                  <option value="Ganjil">Ganjil</option>
                  <option value="Genap">Genap</option>
                </select>
              </div>
            </div>

            {/* Bottom row: Counter, Reset, View Mode & Excel Tools */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-200/60 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-slate-600">
                  Menampilkan <strong className="text-slate-900">{filteredTugas.length}</strong> dari <strong className="text-slate-900">{tugasList.length}</strong> tugas
                </span>
                {(urgentDeadlineTasks.length > 0 || filterUrgentDeadline) && (
                  <button
                    type="button"
                    onClick={() => setFilterUrgentDeadline((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 text-[11px] font-black px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                      filterUrgentDeadline
                        ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                        : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                    }`}
                    title="Filter khusus tugas dengan tenggat waktu kurang dari 24 jam"
                  >
                    <Bell size={12} />
                    <span>Tenggat &lt; 24 Jam ({urgentDeadlineTasks.length})</span>
                  </button>
                )}
                {(searchTerm || filterPaket !== 'SEMUA' || filterKelas || filterSemester !== 'SEMUA' || filterStatus || filterKategori || filterUrgentDeadline) && (
                  <button
                    onClick={() => {
                      setSearchTerm('');
                      setFilterPaket('SEMUA');
                      setFilterKelas('');
                      setFilterSemester('SEMUA');
                      setFilterStatus('');
                      setFilterKategori('');
                      setFilterUrgentDeadline(false);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg transition cursor-pointer"
                  >
                    <X size={12} />
                    <span>Reset Filter</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {/* View Mode Toggle */}
                <div className="flex items-center bg-white p-0.5 rounded-xl border border-slate-200 shadow-2xs">
                  <button
                    onClick={() => setViewMode('tabel')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      viewMode === 'tabel'
                        ? 'bg-slate-900 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ListOrdered size={13} />
                    <span>Tabel</span>
                  </button>
                  <button
                    onClick={() => setViewMode('grup-kelas')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      viewMode === 'grup-kelas'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Layers size={13} />
                    <span>Pisah Per Kelas</span>
                  </button>
                </div>

                {/* Excel Import / Export */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx, .xls, .csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/vnd.ms-excel, text/csv"
                  className="hidden"
                  style={{ display: 'none' }}
                  onChange={handleFileUpload}
                />
                <button
                  type="button"
                  onClick={() => {
                    if (fileInputRef.current) {
                      fileInputRef.current.value = '';
                      fileInputRef.current.click();
                    }
                  }}
                  className="px-3 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title="Impor file Excel (.xlsx / .xls / .csv)"
                >
                  <UploadCloud size={13} className="text-slate-500" />
                  <span>Impor Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="px-3 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title="Ekspor ke file Excel (.xlsx)"
                >
                  <Download size={13} className="text-emerald-600" />
                  <span>Ekspor Excel</span>
                </button>

                {/* Simulasi Player Button */}
                <button
                  type="button"
                  onClick={() => {
                    const taskToRun = tugasList.find(t => t.id === selectedSimulasiTaskKey) || tugasList[0] || null;
                    const questions = taskToRun?.soalList && taskToRun.soalList.length > 0
                      ? taskToRun.soalList.map((q: any, i: number) => normalizeAnyQuestionToPenugasanItem(q, i, taskToRun.id))
                      : [];
                    if (questions.length === 0) {
                      Swal.fire('Belum Ada Butir Soal', 'Pilih paket tugas dari Google Spreadsheet yang sudah memiliki daftar butir soal.', 'info');
                      return;
                    }
                    setSimulasiModalConfig({
                      examTitle: taskToRun.judul,
                      examId: taskToRun.id,
                      kelas: taskToRun.kelas,
                      durasiMenit: 30,
                      questions
                    });
                    setShowSimulasiModal(true);
                  }}
                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title="Jalankan Simulasi Player Soal Siswa (5 Tipe Soal)"
                >
                  <Play size={12} className="fill-white" />
                  <span>Simulasi Player</span>
                </button>

                {/* Format Soal Spreadsheet */}
                <button
                  type="button"
                  onClick={() => setShowSpreadsheetFormatModal(true)}
                  className="px-3 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title="Lihat Format Soal Spreadsheet (15 Kolom) & Unduh Template"
                >
                  <FileSpreadsheet size={13} className="text-indigo-600" />
                  <span>Format Spreadsheet</span>
                </button>

                {/* Input Soal Batch (Teks) -> Unified Generator */}
                <button
                  type="button"
                  onClick={() => openUnifiedSoalGenerator({ sourceMode: 'batch', targetMapelId: selectedSimulasiTaskKey })}
                  className="px-3 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title="Buka Input Soal Batch di AI Generator Terpadu"
                >
                  <FileCode size={13} className="text-amber-700" />
                  <span>Input Batch</span>
                </button>

                {/* Shortcut to Dedicated Silabus & Materi Sidebar Menu */}
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent('switch-erp-tab', { detail: 'silabus-materi' }))}
                  className="px-3 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title="Buka Menu Khusus: Katalog Silabus Kurikulum & Berkas Materi"
                >
                  <BookOpen size={13} className="text-rose-600" />
                  <span>Silabus & Materi ↗</span>
                </button>

                {/* Reset / Kosongkan Bank Soal to 0 according to Spreadsheet */}
                <button
                  type="button"
                  onClick={() => {
                    Swal.fire({
                      title: 'Kosongkan Bank Soal?',
                      html: `Apakah Anda ingin mengosongkan Bank Soal menjadi <strong>0 Soal</strong>?<br/><span class="text-xs text-slate-500">Hal ini untuk menyesuaikan dengan spreadsheet <strong>1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro</strong> yang butir soalnya telah Anda hapus.</span>`,
                      icon: 'warning',
                      showCancelButton: true,
                      confirmButtonColor: '#e11d48',
                      cancelButtonColor: '#64748b',
                      confirmButtonText: 'Ya, Kosongkan (0 Soal)',
                      cancelButtonText: 'Batal'
                    }).then((res) => {
                      if (res.isConfirmed) {
                        setMasterSoalList([]);
                        db.set('soal_penugasan_master', []);
                        db.set('cbt_bank_soal', []);
                        db.set('BANK_SOAL', []);
                        db.set('bank_soal', []);
                        db.set('cbt_questions', []);
                        db.set('cbt_exam_questions', []);
                        db.set('soal', []);
                        db.set('SOAL', []);
                        localStorage.setItem('erp_bank_soal_wiped', 'true');
                        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_bank_soal' } }));
                        setSyncToast('✓ Bank Soal berhasil dikosongkan (0 Soal)! Sesuai status Spreadsheet.');
                        setTimeout(() => setSyncToast(null), 3500);
                      }
                    });
                  }}
                  className="px-3 py-1 bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 border border-slate-200 hover:border-rose-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title="Kosongkan Bank Soal agar menjadi 0 butir soal sesuai Spreadsheet yang telah dihapus"
                >
                  <Trash2 size={12} />
                  <span>Kosongkan Bank Soal</span>
                </button>
              </div>
            </div>
          </div>

          {/* EMPTY STATE WHEN ALL TASKS ARE CLEARED */}
          {tugasList.length === 0 ? (
            <div className="bg-white p-10 sm:p-14 rounded-3xl border border-dashed border-slate-300 text-center space-y-4 shadow-2xs max-w-2xl mx-auto my-6">
              <div className="w-16 h-16 rounded-3xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-100 shadow-xs">
                <FileSpreadsheet size={32} />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-black text-slate-900">Belum Ada Tugas KBM yang Ditugaskan</h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  Silakan buka tab <strong>"Tabel Silabus Master"</strong> untuk memilih materi kurikulum dan menugaskannya langsung ke kelas siswa, atau buat tugas secara manual.
                </p>
              </div>
              <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('silabus-master')}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl text-xs font-black shadow-md shadow-rose-200 transition active:scale-95 flex items-center gap-2 cursor-pointer"
                >
                  <CheckSquare size={16} />
                  <span>Buka Tabel Silabus Master</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddModal(true)}
                  className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-2xl text-xs font-bold shadow-xs transition active:scale-95 flex items-center gap-2 cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Tambah Tugas Manual</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (fileInputRef.current) {
                      fileInputRef.current.value = '';
                      fileInputRef.current.click();
                    }
                  }}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300/80 rounded-2xl text-xs font-bold transition active:scale-95 flex items-center gap-2 cursor-pointer"
                >
                  <UploadCloud size={15} />
                  <span>Impor Excel (.xlsx)</span>
                </button>
              </div>
            </div>
          ) : viewMode === 'grup-kelas' ? (
            /* VIEW MODE: GROUPED BY CLASS (PISAH PER KELAS) */
            <div className="space-y-6">
              {['4', '5', '6', '7', '8', '9', '10', '11', '12'].map((grade) => {
                const gradeTasks = filteredTugas.filter(t => isTaskMatchingClass(t, grade));
                if (gradeTasks.length === 0 && filterKelas && !isTaskMatchingClass({ kelas: `${grade}A` } as any, filterKelas)) {
                  return null;
                }
                if (gradeTasks.length === 0) return null;

                const paketBadge = Number(grade) <= 6 
                  ? { name: 'SD / Paket A', bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200' }
                  : Number(grade) <= 9 
                  ? { name: 'SMP / Paket B', bg: 'bg-sky-50', text: 'text-sky-800', border: 'border-sky-200' }
                  : { name: 'SMA / Paket C', bg: 'bg-purple-50', text: 'text-purple-800', border: 'border-purple-200' };

                return (
                  <div key={grade} className="bg-slate-50/70 p-5 rounded-3xl border border-slate-200/80 space-y-3.5 shadow-2xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80">
                      <div className="flex items-center gap-2.5">
                        <span className={`px-2.5 py-1 rounded-xl text-xs font-black border ${paketBadge.bg} ${paketBadge.text} ${paketBadge.border}`}>
                          {paketBadge.name}
                        </span>
                        <h3 className="text-base font-black text-slate-900">
                          Kelas {grade}
                        </h3>
                        <span className="text-xs text-slate-500 font-bold bg-white px-2.5 py-0.5 rounded-lg border border-slate-200">
                          {gradeTasks.length} Tugas Modul
                        </span>
                      </div>

                      <button
                        onClick={() => {
                          setSelectedTugasId(gradeTasks[0]?.id || '');
                          setActiveSubTab('pengumpulan');
                        }}
                        className="px-3 py-1 bg-white hover:bg-rose-50 border border-slate-200 text-rose-600 rounded-xl text-xs font-bold transition flex items-center gap-1 shadow-2xs"
                      >
                        <CheckCircle2 size={13} />
                        <span>Buka Penilaian Kelas {grade}</span>
                      </button>
                    </div>

                    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50/90 text-slate-600 uppercase font-bold text-[10px] border-b border-slate-200">
                          <tr>
                            <th className="p-3 pl-4">Kode</th>
                            <th className="p-3">Judul Tugas Pembelajaran</th>
                            <th className="p-3">Mata Pelajaran</th>
                            <th className="p-3">Kelas</th>
                            <th className="p-3">Jadwal (Mulai - Tenggat)</th>
                            <th className="p-3 text-center">Pengumpulan</th>
                            <th className="p-3 text-center">Status</th>
                            <th className="p-3 pr-4 text-center">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                          {gradeTasks.map((t, idx) => (
                            <tr key={`grade-task-${t.id || 't'}-${idx}`} className="hover:bg-slate-50/80 transition">
                              <td className="p-3 pl-4 font-mono font-bold text-rose-700">
                                {t.id}
                              </td>
                              <td className="p-3">
                                <div className="font-bold text-slate-900 text-xs">{t.judul}</div>
                                <div className="flex flex-wrap items-center gap-1 mt-1">
                                  {t.kategori && (() => {
                                    const cfg = getJenisTugasConfig(t.kategori);
                                    return (
                                      <span 
                                        title={cfg.deskripsi}
                                        className={`inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded border cursor-help ${cfg.badgeClass}`}
                                      >
                                        <span>{cfg.nama}</span>
                                        <span className="opacity-75 font-normal">({cfg.sub})</span>
                                      </span>
                                    );
                                  })()}
                                  {t.kodeModul && (
                                    <span className="text-[9px] text-indigo-700 font-bold bg-indigo-50 px-1.5 py-0.5 rounded">
                                      {t.kodeModul}
                                    </span>
                                  )}
                                  {t.soalList && t.soalList.length > 0 && (
                                    <span className="text-[9px] text-amber-700 font-bold bg-amber-50 px-1.5 py-0.5 rounded">
                                      {t.soalList.length} Soal PG
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="p-3 font-semibold text-slate-800">{t.mapel}</td>
                              <td className="p-3 font-bold text-slate-700">{formatClassNumber(t.kelas)}</td>
                              <td className="p-3 font-mono text-[11px]">
                                <div className="flex flex-col gap-0.5">
                                  <span className="text-[10px] text-slate-500 font-medium flex items-center gap-1">
                                    <Clock size={10} className="text-slate-400" />
                                    <span>Mulai: <strong className="text-slate-700">{t.tanggalMulai || t.createdAt || '-'}</strong></span>
                                  </span>
                                  <span className="text-[10px] text-rose-700 font-bold flex items-center gap-1">
                                    <Calendar size={10} className="text-rose-500" />
                                    <span>Tenggat: {t.tenggat || '-'}</span>
                                  </span>
                                  {(() => {
                                    const rem = getDeadlineReminderInfo(t, nowMs);
                                    if (!rem.isUrgent) return null;
                                    return (
                                      <span className="inline-flex w-fit items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200 text-[9px] font-black font-sans animate-pulse">
                                        <Bell size={9} />
                                        &lt; 24 Jam ({rem.label})
                                      </span>
                                    );
                                  })()}
                                </div>
                              </td>
                              <td className="p-3 text-center font-bold font-mono text-slate-800">
                                {t.kumpul}/{t.totalSiswa}
                              </td>
                              <td className="p-3 text-center">
                                {(() => {
                                  const currentSt = getResolvedTaskStatus(t);
                                  const badgeColor = 
                                    currentSt === 'Selesai' ? 'bg-blue-100 text-blue-800 border-blue-200' :
                                    currentSt === 'Menunggu' ? 'bg-amber-100 text-amber-800 border-amber-200' :
                                    currentSt === 'Aktif' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' :
                                    'bg-slate-100 text-slate-700 border-slate-200';
                                  return (
                                    <span className={`px-2 py-0.5 rounded-full font-bold text-[9px] border ${badgeColor}`}>
                                      {currentSt}
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="p-3 pr-4 text-center">
                                <div className="flex items-center justify-center gap-1">
                                  {(getResolvedTaskStatus(t) === 'Menunggu' || getResolvedTaskStatus(t) === 'Aktif') && (
                                    <button
                                      onClick={() => handleAccGuru(t)}
                                      className="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md font-bold text-[10px] transition"
                                      title="ACC Guru"
                                    >
                                      ACC
                                    </button>
                                  )}
                                  <button
                                    onClick={() => {
                                      setSelectedTugasId(t.id);
                                      setActiveSubTab('pengumpulan');
                                    }}
                                    className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-md font-bold text-[10px] transition"
                                    title="Nilai"
                                  >
                                    Nilai
                                  </button>
                                  <button
                                    onClick={() => setViewDetailModal(t)}
                                    className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-md font-bold text-[10px] transition"
                                    title="Detail"
                                  >
                                    Lihat
                                  </button>
                                  <button
                                    onClick={() => setEditModal({ ...t })}
                                    className="px-2 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-md font-bold text-[10px] transition"
                                    title="Edit"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    onClick={() => setDeleteModal({ id: t.id, name: t.judul })}
                                    className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-md font-bold text-[10px] transition"
                                    title="Hapus"
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* STANDARD TABLE VIEW */
            <div className="space-y-3">
              <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50/90 text-slate-600 uppercase font-bold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="p-3.5 pl-4">Kode</th>
                      <th className="p-3.5">Judul Tugas Pembelajaran</th>
                      <th className="p-3.5">Mata Pelajaran</th>
                      <th className="p-3.5">Kelas</th>
                      <th className="p-3.5">Jadwal (Mulai - Tenggat)</th>
                      <th className="p-3.5 text-center">Pengumpulan</th>
                      <th className="p-3.5 text-center">Status</th>
                      <th className="p-3.5 text-center">Rata-rata Nilai</th>
                      <th className="p-3.5 pr-4 text-center">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {paginatedTugas.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-12 text-center text-slate-400">
                          <CheckSquare size={36} className="mx-auto text-slate-300 mb-2.5" />
                          <p className="font-bold text-slate-700 text-sm">Tidak Ada Tugas KBM Ditemukan</p>
                          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                            Belum ada tugas yang cocok dengan filter. Klik tombol "Buat Tugas Baru" atau ubah pilihan kelas.
                          </p>
                        </td>
                      </tr>
                    ) : (
                      paginatedTugas.map((t, idx) => (
                        <tr key={`page-task-${t.id || 't'}-${idx}`} className="hover:bg-slate-50/80 transition">
                          <td className="p-3.5 pl-4 font-mono font-bold text-rose-700">
                            <div>{t.id}</div>
                            {t.kodeModul && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[9px] font-bold">
                                {t.kodeModul}
                              </span>
                            )}
                          </td>
                          <td className="p-3.5">
                            <div className="font-bold text-slate-900 text-sm">{t.judul}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              {t.kategori && (() => {
                                const cfg = getJenisTugasConfig(t.kategori);
                                return (
                                  <span 
                                    title={cfg.deskripsi}
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 cursor-help ${cfg.badgeClass}`}
                                  >
                                    <span>{cfg.nama}</span>
                                    <span className="text-[9px] opacity-75 font-normal">({cfg.sub})</span>
                                  </span>
                                );
                              })()}
                              {t.soalList && t.soalList.length > 0 && (
                                <span className="text-[10px] text-amber-700 font-bold bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-md flex items-center gap-1">
                                  <Sparkles size={11} className="text-amber-500" />
                                  {t.soalList.length} Soal PG (Auto-Grading)
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-3.5 font-semibold text-slate-800">{t.mapel}</td>
                          <td className="p-3.5">
                            {(() => {
                              const kStr = String(t.kelas || '');
                              const isPaketA = kStr.startsWith('4') || kStr.startsWith('5') || kStr.startsWith('6');
                              const isPaketB = kStr.startsWith('7') || kStr.startsWith('8') || kStr.startsWith('9');
                              return (
                                <span className={`px-2 py-0.5 font-bold rounded-md text-[10px] border ${
                                  isPaketA
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : isPaketB
                                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                                    : 'bg-purple-50 text-purple-800 border-purple-200'
                                }`}>
                                  {formatClassNumber(t.kelas)}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="p-3.5">
                            <div className="flex flex-col gap-0.5 text-xs">
                              <span className="font-mono text-slate-500 text-[11px] flex items-center gap-1">
                                <Clock size={11} className="text-slate-400" />
                                <span>Mulai: <strong className="text-slate-700">{t.tanggalMulai || t.createdAt || '-'}</strong></span>
                              </span>
                              <span className="font-mono text-rose-700 font-bold text-[11px] flex items-center gap-1">
                                <Calendar size={11} className="text-rose-500" />
                                <span>Tenggat: {t.tenggat || '-'}</span>
                              </span>
                              {(() => {
                                const rem = getDeadlineReminderInfo(t, nowMs);
                                if (!rem.isUrgent) return null;
                                return (
                                  <span className="inline-flex w-fit items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-700 border border-rose-200 text-[9px] font-black animate-pulse">
                                    <Bell size={9} />
                                    &lt; 24 Jam ({rem.label})
                                  </span>
                                );
                              })()}
                            </div>
                          </td>
                          <td className="p-3.5 text-center font-bold text-slate-800 font-mono">
                            {t.kumpul}/{t.totalSiswa}
                          </td>
                          <td className="p-3.5 text-center">
                            {(() => {
                              const currentSt = getResolvedTaskStatus(t);
                              const badgeColor = 
                                currentSt === 'Selesai' ? 'bg-blue-100 text-blue-800 border-blue-200' :
                                currentSt === 'Menunggu' ? 'bg-amber-100 text-amber-800 border-amber-200' :
                                currentSt === 'Aktif' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' :
                                'bg-slate-100 text-slate-700 border-slate-200';
                              return (
                                <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] border ${badgeColor}`}>
                                  {currentSt}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="p-3.5 text-center font-bold text-rose-700">
                            {t.avg > 0 ? t.avg : '-'}
                          </td>
                          <td className="p-3.5 pr-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {(getResolvedTaskStatus(t) === 'Menunggu' || getResolvedTaskStatus(t) === 'Aktif') && (
                                <button
                                  onClick={() => handleAccGuru(t)}
                                  className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg font-bold text-[11px] transition flex items-center gap-1 cursor-pointer"
                                  title="ACC Guru (Selesaikan Tugas)"
                                >
                                  <Check size={11} />
                                  <span>ACC</span>
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  const questions = (t.soalList && t.soalList.length > 0)
                                    ? t.soalList.map((q: any, i: number) => normalizeAnyQuestionToPenugasanItem(q, i, t.id))
                                    : [];
                                  if (questions.length === 0) {
                                    Swal.fire('Soal Kosong', 'Paket tugas ini belum memiliki butir soal.', 'info');
                                    return;
                                  }
                                  setSimulasiModalConfig({
                                    examTitle: t.judul,
                                    examId: t.id,
                                    kelas: t.kelas,
                                    durasiMenit: 30,
                                    questions
                                  });
                                  setShowSimulasiModal(true);
                                }}
                                className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg font-bold text-[11px] transition flex items-center gap-1 cursor-pointer"
                                title="Jalankan Simulasi Player Soal Siswa (5 Tipe Soal)"
                              >
                                <Play size={11} className="fill-emerald-600 text-emerald-600" />
                                <span className="hidden sm:inline">Simulasi</span>
                              </button>
                              <button
                                onClick={() => {
                                  setSelectedTugasId(t.id);
                                  setActiveSubTab('pengumpulan');
                                }}
                                className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg font-bold text-[11px] transition flex items-center gap-1 cursor-pointer"
                                title="Penilaian"
                              >
                                <CheckCircle2 size={12} />
                                <span className="hidden sm:inline">Nilai</span>
                              </button>
                              <button
                                onClick={() => setViewDetailModal(t)}
                                className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg font-bold text-[11px] transition flex items-center gap-1 cursor-pointer"
                                title="Lihat Detail"
                              >
                                <Eye size={12} />
                                <span className="hidden sm:inline">Lihat</span>
                              </button>
                              <button
                                onClick={() => setEditModal({ ...t })}
                                className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-lg font-bold text-[11px] transition flex items-center gap-1 cursor-pointer"
                                title="Edit Data"
                              >
                                <Edit size={12} />
                                <span className="hidden sm:inline">Edit</span>
                              </button>
                              <button
                                onClick={() => setDeleteModal({ id: t.id, name: t.judul })}
                                className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg font-bold text-[11px] transition flex items-center gap-1 cursor-pointer"
                                title="Hapus Data"
                              >
                                <Trash2 size={12} />
                                <span className="hidden sm:inline">Hapus</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* PAGINATION CONTROLS */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-2xs">
                <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-600">
                  <span>
                    Menampilkan <strong className="text-slate-900">{filteredTugas.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}</strong> - <strong className="text-slate-900">{Math.min(currentPage * pageSize, filteredTugas.length)}</strong> dari <strong className="text-rose-600 font-black">{filteredTugas.length}</strong> Tugas
                  </span>

                  <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
                    <span className="text-slate-400 text-[11px] font-bold">Baris per halaman:</span>
                    <select
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={250}>250</option>
                      <option value={500}>500</option>
                      <option value={99999}>Semua ({filteredTugas.length})</option>
                    </select>
                  </div>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setCurrentPage(1)}
                      disabled={currentPage === 1}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition"
                      title="Halaman Pertama"
                    >
                      «
                    </button>
                    <button
                      onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                      disabled={currentPage === 1}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition flex items-center gap-1"
                    >
                      <ChevronLeft size={14} />
                      <span className="hidden sm:inline">Prev</span>
                    </button>

                    <div className="flex items-center gap-1 px-1 text-xs font-bold text-slate-700">
                      <span>Hal</span>
                      <input
                        type="number"
                        min={1}
                        max={totalPages}
                        value={currentPage}
                        onChange={(e) => {
                          const val = parseInt(e.target.value);
                          if (!isNaN(val) && val >= 1 && val <= totalPages) {
                            setCurrentPage(val);
                          }
                        }}
                        className="w-12 px-1.5 py-1 text-center font-black bg-slate-50 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-rose-500/20"
                      />
                      <span>dari {totalPages}</span>
                    </div>

                    <button
                      onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                      disabled={currentPage === totalPages}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition flex items-center gap-1"
                    >
                      <span className="hidden sm:inline">Next</span>
                      <ChevronRight size={14} />
                    </button>
                    <button
                      onClick={() => setCurrentPage(totalPages)}
                      disabled={currentPage === totalPages}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition"
                      title="Halaman Terakhir"
                    >
                      »
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SIMULASI PENGERJAAN TUGAS TAB (5 TIPE SOAL: PG, PG_KOMPLEKS, BS, JODOH, ESAI) */}
      {activeSubTab === 'simulasi-tugas' && (
        <div className="space-y-6 animate-in fade-in">
          {/* Hero Banner Showcase */}
          <div className="p-6 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl border border-indigo-900/50 shadow-xl space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-500/30 text-indigo-200 border border-indigo-400/30 flex items-center gap-1.5">
                    <Sparkles size={12} className="text-amber-400" />
                    Simulasi Player & Engine Soal AKM V3.3
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                    Paritas 100% Code.gs & Apps Script
                  </span>
                </div>
                <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                  Simulasi Pengerjaan Tugas & Evaluasi 5 Tipe Soal
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Guru dan Administrator dapat menguji langsung pengalaman siswa mengerjakan tugas berformat standar Google Spreadsheet 15 Kolom: 
                  <strong className="text-sky-300"> Pilihan Ganda</strong>, 
                  <strong className="text-purple-300"> PG Kompleks</strong>, 
                  <strong className="text-amber-300"> Benar/Salah AKM</strong>, 
                  <strong className="text-rose-300"> Menjodohkan (Matching)</strong>, dan 
                  <strong className="text-emerald-300"> Esai</strong> lengkap dengan penilaian otomatis, partial credit, dan anti-nyontek.
                </p>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-center shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const taskToRun = tugasList.find(t => t.id === selectedSimulasiTaskKey) || tugasList[0] || null;
                    const questions = (taskToRun && taskToRun.soalList && taskToRun.soalList.length > 0)
                      ? taskToRun.soalList.map((q: any, i: number) => normalizeAnyQuestionToPenugasanItem(q, i, taskToRun.id))
                      : [];
                    if (questions.length === 0) {
                      Swal.fire('Belum Ada Soal', 'Pilih paket tugas dari Google Spreadsheet yang memiliki soal terlebih dahulu.', 'info');
                      return;
                    }
                    setSimulasiModalConfig({
                      examTitle: taskToRun.judul,
                      examId: taskToRun.id,
                      kelas: taskToRun.kelas,
                      durasiMenit: simulasiDurasi,
                      questions
                    });
                    setShowSimulasiModal(true);
                  }}
                  className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs rounded-xl shadow-lg shadow-emerald-900/30 transition flex items-center gap-2 active:scale-95 cursor-pointer"
                >
                  <Play size={14} className="fill-slate-950" />
                  <span>Jalankan Player Simulasi Siswa</span>
                </button>

                <button
                  type="button"
                  onClick={() => downloadExcelTemplateSoal15Kolom()}
                  className="px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-bold text-xs rounded-xl border border-white/15 transition flex items-center gap-1.5 cursor-pointer"
                  title="Unduh Template Excel 15 Kolom Resmi"
                >
                  <Download size={13} className="text-emerald-400" />
                  <span>Unduh Template .xlsx</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSpreadsheetFormatModal(true)}
                  className="px-3.5 py-2.5 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 font-bold text-xs rounded-xl border border-indigo-400/30 transition flex items-center gap-1.5 cursor-pointer"
                  title="Lihat Format Soal Spreadsheet 15 Kolom Lengkap"
                >
                  <FileSpreadsheet size={13} className="text-indigo-400" />
                  <span>Format Spreadsheet</span>
                </button>

                <button
                  type="button"
                  onClick={() => openUnifiedSoalGenerator({ sourceMode: 'batch', targetMapelId: selectedSimulasiTaskKey })}
                  className="px-3.5 py-2.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-bold text-xs rounded-xl border border-amber-400/30 transition flex items-center gap-1.5 cursor-pointer"
                  title="Buka Input Soal Batch di AI Generator Terpadu"
                >
                  <FileCode size={13} className="text-amber-400" />
                  <span>Input Batch Soal</span>
                </button>
              </div>
            </div>

            {/* 5 Question Types Explanation Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2">
              <div className="p-3 bg-white/5 border border-white/10 rounded-2xl space-y-1">
                <span className="text-[11px] font-black text-sky-400 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-sky-400" />
                  1. PG (Pilihan Ganda)
                </span>
                <p className="text-[10px] text-slate-300">1 Jawaban benar (A/B/C/D/E). Poin penuh jika benar, 0 jika salah.</p>
              </div>

              <div className="p-3 bg-white/5 border border-white/10 rounded-2xl space-y-1">
                <span className="text-[11px] font-black text-purple-400 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-purple-400" />
                  2. PG_KOMPLEKS
                </span>
                <p className="text-[10px] text-slate-300">Jawaban jamak (koma: A,C,D). Partial credit pintar proporsional.</p>
              </div>

              <div className="p-3 bg-white/5 border border-white/10 rounded-2xl space-y-1">
                <span className="text-[11px] font-black text-amber-400 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  3. BS (Benar / Salah)
                </span>
                <p className="text-[10px] text-slate-300">Pernyataan matriks AKM format JSON {"{\"1\":\"B\",\"2\":\"S\"}"}. Skor per-pernyataan.</p>
              </div>

              <div className="p-3 bg-white/5 border border-white/10 rounded-2xl space-y-1">
                <span className="text-[11px] font-black text-rose-400 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-rose-400" />
                  4. JODOH (Matching)
                </span>
                <p className="text-[10px] text-slate-300">Menjodohkan premis kiri & kanan interaktif format JSON. Skor per pasangan.</p>
              </div>

              <div className="p-3 bg-white/5 border border-white/10 rounded-2xl space-y-1">
                <span className="text-[11px] font-black text-emerald-400 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  5. Esai (Uraian)
                </span>
                <p className="text-[10px] text-slate-300">Uraian bebas, auto-save teks, kunci rubrik pembanding, & opsi skor manual.</p>
              </div>
            </div>
          </div>

          {/* Configuration & Test Setup */}
          <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Konfigurasi Uji Coba Simulasi Siswa
                </h3>
                <p className="text-xs text-slate-500">
                  Atur paket tugas, profil siswa tiruan, dan mode pengawas sebelum menjalankan simulasi.
                </p>
              </div>
              <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-3 py-1 rounded-xl">
                Tersedia {tugasList.length} Paket Tugas Spreadsheet
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {/* Task Selector */}
              <div className="space-y-1 lg:col-span-2">
                <label className="font-bold text-slate-700 block">Pilih Paket Tugas / Soal yang Diuji:</label>
                <select
                  value={selectedSimulasiTaskKey}
                  onChange={(e) => setSelectedSimulasiTaskKey(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
                >
                  <option value="">-- Pilih Paket Tugas dari Google Spreadsheet --</option>
                  {tugasList.map((t, idx) => (
                    <option key={`sim-task-${t.id || 't'}-${idx}`} value={t.id}>
                      [{t.id}] {t.judul} - Kelas {t.kelas} ({t.mapel})
                    </option>
                  ))}
                </select>
              </div>

              {/* Student Name */}
              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">Nama Siswa Simulasi:</label>
                <input
                  type="text"
                  value={simulasiStudentName}
                  onChange={(e) => setSimulasiStudentName(e.target.value)}
                  placeholder="Nama Siswa"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              {/* NISN */}
              <div className="space-y-1">
                <label className="font-bold text-slate-700 block">NISN Siswa Simulasi:</label>
                <input
                  type="text"
                  value={simulasiStudentNisn}
                  onChange={(e) => setSimulasiStudentNisn(e.target.value)}
                  placeholder="NISN"
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-600">Durasi Pengerjaan:</span>
                  <select
                    value={simulasiDurasi}
                    onChange={(e) => setSimulasiDurasi(Number(e.target.value))}
                    className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg font-bold text-xs text-slate-800 cursor-pointer"
                  >
                    <option value={15}>15 Menit</option>
                    <option value={30}>30 Menit</option>
                    <option value={45}>45 Menit</option>
                    <option value={60}>60 Menit</option>
                    <option value={90}>90 Menit</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={simulasiAntiCheat}
                    onChange={(e) => setSimulasiAntiCheat(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500 h-4 w-4"
                  />
                  <span>Aktifkan Sistem Anti-Nyontek (Deteksi Pindah Tab & Layar)</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => {
                  const taskToRun = tugasList.find(t => t.id === selectedSimulasiTaskKey) || tugasList[0] || null;
                  const questions = (taskToRun && taskToRun.soalList && taskToRun.soalList.length > 0)
                    ? taskToRun.soalList.map((q: any, i: number) => normalizeAnyQuestionToPenugasanItem(q, i, taskToRun.id))
                    : [];
                  if (questions.length === 0) {
                    Swal.fire('Belum Ada Soal', 'Pilih paket tugas dari Google Spreadsheet yang memiliki soal.', 'info');
                    return;
                  }
                  setSimulasiModalConfig({
                    examTitle: taskToRun.judul,
                    examId: taskToRun.id,
                    kelas: taskToRun.kelas,
                    durasiMenit: simulasiDurasi,
                    questions
                  });
                  setShowSimulasiModal(true);
                }}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-black text-xs shadow-md shadow-emerald-200 transition flex items-center gap-2 active:scale-95 cursor-pointer"
              >
                <Play size={13} className="fill-white" />
                <span>Mulai Simulasi Mode Siswa</span>
              </button>
            </div>
          </div>

          {/* Live Questions Preview Card */}
          {(() => {
            const taskToRun = tugasList.find(t => t.id === selectedSimulasiTaskKey) || tugasList[0] || null;
            const activeQuestions = (taskToRun && taskToRun.soalList && taskToRun.soalList.length > 0)
              ? taskToRun.soalList.map((q: any, i: number) => normalizeAnyQuestionToPenugasanItem(q, i, taskToRun.id))
              : [];

            const totalPoin = activeQuestions.reduce((sum, q) => sum + (Number(q.BOBOT || q.POIN) || 10), 0);
            const pgCount = activeQuestions.filter(q => q.TIPE === 'PG').length;
            const pgKompCount = activeQuestions.filter(q => q.TIPE === 'PG_KOMPLEKS').length;
            const bsCount = activeQuestions.filter(q => q.TIPE === 'BS').length;
            const jodohCount = activeQuestions.filter(q => q.TIPE === 'JODOH').length;
            const esaiCount = activeQuestions.filter(q => q.TIPE === 'Esai').length;

            return (
              <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <BookOpen size={16} className="text-indigo-600" />
                      <span>Rincian Butir Soal ({activeQuestions.length} Soal &bull; Total {totalPoin} Poin)</span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      Tugas: <strong>{taskToRun ? taskToRun.judul : 'Belum dipilih / kosong di Spreadsheet'}</strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200">{pgCount} PG</span>
                    <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200">{pgKompCount} PG Kompleks</span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200">{bsCount} Benar/Salah</span>
                    <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200">{jodohCount} Menjodohkan</span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">{esaiCount} Esai</span>
                  </div>
                </div>

                {/* Question Items Table / Grid */}
                <div className="space-y-3">
                  {activeQuestions.map((q, idx) => (
                    <div 
                      key={q.SOAL_ID || idx}
                      className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 hover:bg-white hover:border-indigo-300 transition space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-slate-900 text-white font-mono font-bold flex items-center justify-center text-[11px]">
                            {idx + 1}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${
                            q.TIPE === 'PG' ? 'bg-sky-100 text-sky-800 border border-sky-200' :
                            q.TIPE === 'PG_KOMPLEKS' ? 'bg-purple-100 text-purple-800 border border-purple-200' :
                            q.TIPE === 'BS' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                            q.TIPE === 'JODOH' ? 'bg-rose-100 text-rose-800 border border-rose-200' :
                            'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}>
                            {q.TIPE}
                          </span>
                          <span className="font-mono text-slate-400 text-[11px] font-bold">
                            {q.SOAL_ID}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-emerald-700 font-mono bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            {q.BOBOT || q.POIN || 10} Poin
                          </span>
                          {(q.KESULITAN || (q as any).difficulty) && (
                            <span className="text-[10px] text-slate-500 font-semibold bg-white px-2 py-0.5 rounded border border-slate-200">
                              {q.KESULITAN || (q as any).difficulty}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Question Text (Teks Murni) */}
                      <div className="font-bold text-slate-800 text-xs leading-relaxed whitespace-pre-line">
                        {String(q.PERTANYAAN || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}
                      </div>

                      {/* Options & Answer Key */}
                      <div className="pt-2 border-t border-slate-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
                          {getOptionsArray(q).map((opt: any, optIdx: number) => {
                            const label = typeof opt === 'object' && opt !== null
                              ? (opt.q ? `${opt.q} ➔ ${opt.a}` : opt.text || JSON.stringify(opt))
                              : String(opt);
                            return (
                              <span key={optIdx} className="bg-white px-2 py-0.5 rounded border border-slate-200 text-[10px]">
                                {label}
                              </span>
                            );
                          })}
                        </div>

                        <div className="font-mono font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded-lg border border-indigo-200 shrink-0">
                          Kunci: {q.CorrectAnswer || q.KUNCI || '-'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">
                    Semua butir soal di atas dievaluasi secara otomatis oleh engine penilaian Apps Script (Code.gs).
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSimulasiModalConfig({
                        examTitle: taskToRun ? taskToRun.judul : 'Simulasi Ujian & Penugasan AKM (Format 5 Tipe Soal)',
                        examId: selectedSimulasiTaskKey,
                        kelas: taskToRun ? taskToRun.kelas : '4',
                        durasiMenit: simulasiDurasi,
                        questions: activeQuestions
                      });
                      setShowSimulasiModal(true);
                    }}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play size={12} className="fill-white" />
                    <span>Uji Coba Sekarang</span>
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* HASIL PENGUMPULAN & NILAI TAB */}
      {activeSubTab === 'pengumpulan' && (
        <div className="space-y-5 animate-in fade-in">
          {/* Task Selector Card */}
          <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1 flex-1 w-full">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    Pilih Tugas KBM untuk Penilaian:
                  </label>
                  {filterKelas && (
                    <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-md">
                      Difilter: {formatClassLabel(filterKelas, true)}
                    </span>
                  )}
                </div>

                {tugasList.length === 0 ? (
                  <p className="text-xs text-rose-600 font-bold">Belum ada tugas dibuat. Silakan buat tugas terlebih dahulu.</p>
                ) : (
                  <select
                    value={selectedTugasId}
                    onChange={(e) => setSelectedTugasId(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 cursor-pointer"
                  >
                    <optgroup label="Paket A (Kelas 4 - 6 SD)">
                      {tugasList
                        .filter(t => isTaskMatchingClass(t, '4') || isTaskMatchingClass(t, '5') || isTaskMatchingClass(t, '6'))
                        .map((t, idx) => (
                          <option key={`paketa-task-${t.id || 't'}-${idx}`} value={t.id}>
                            [{t.id}] {t.judul} - {formatClassLabel(t.kelas, true)} ({t.mapel})
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Paket B (Kelas 7 - 9 SMP)">
                      {tugasList
                        .filter(t => isTaskMatchingClass(t, '7') || isTaskMatchingClass(t, '8') || isTaskMatchingClass(t, '9'))
                        .map((t, idx) => (
                          <option key={`paketb-task-${t.id || 't'}-${idx}`} value={t.id}>
                            [{t.id}] {t.judul} - {formatClassLabel(t.kelas, true)} ({t.mapel})
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Paket C (Kelas 10 - 12 SMA)">
                      {tugasList
                        .filter(t => isTaskMatchingClass(t, '10') || isTaskMatchingClass(t, '11') || isTaskMatchingClass(t, '12'))
                        .map((t, idx) => (
                          <option key={`paketc-task-${t.id || 't'}-${idx}`} value={t.id}>
                            [{t.id}] {t.judul} - {formatClassLabel(t.kelas, true)} ({t.mapel})
                          </option>
                        ))}
                    </optgroup>
                  </select>
                )}
              </div>

              {selectedTugas && (
                <div className="flex flex-wrap items-center gap-3 text-xs bg-slate-50 p-3 rounded-2xl border border-slate-100 flex-shrink-0">
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold">Kelas</span>
                    <span className="font-black text-slate-900">{formatClassLabel(selectedTugas.kelas, true)}</span>
                  </div>
                  <div className="h-6 w-px bg-slate-200" />
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold">Tenggat Waktu</span>
                    <span className="font-bold text-slate-800">{selectedTugas.tenggat}</span>
                  </div>
                  <div className="h-6 w-px bg-slate-200" />
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold">Terkumpul</span>
                    <span className="font-bold text-rose-600">{selectedTugas.kumpul} Siswa</span>
                  </div>
                  <div className="h-6 w-px bg-slate-200" />
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold">Rata-rata Nilai</span>
                    <span className="font-bold text-emerald-600">{selectedTugas.avg > 0 ? selectedTugas.avg : '-'}</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Student Grading List */}
          {selectedTugas ? (
            <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-black text-slate-900">Lembar Pengumpulan & Nilai Siswa ({formatClassLabel(selectedTugas.kelas, true)})</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Input nilai dan status penyerahan untuk setiap siswa di kelas ini.</p>
                </div>
                <span className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-xl">
                  Total Siswa: {studentsInSelectedClass.length}
                </span>
              </div>

              {studentsInSelectedClass.length === 0 ? (
                <div className="py-12 text-center text-slate-400">
                  <Users size={32} className="mx-auto text-slate-300 mb-2" />
                  <p className="font-bold text-slate-700 text-sm">Belum Ada Siswa Terdaftar di {formatClassLabel(selectedTugas.kelas, true)}</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Silakan daftarkan siswa melalui menu Data Siswa / SPMB.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 uppercase font-bold text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="p-3.5 pl-4">No</th>
                        <th className="p-3.5">NISN / ID</th>
                        <th className="p-3.5">Nama Siswa</th>
                        <th className="p-3.5 text-center">Status Pengumpulan</th>
                        <th className="p-3.5 text-center">Waktu Kumpul</th>
                        <th className="p-3.5 text-center">Nilai (0-100)</th>
                        <th className="p-3.5">Catatan / Umpan Balik Guru</th>
                        <th className="p-3.5 pr-4 text-center">Lembar Jawaban</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {studentsInSelectedClass.map((student, idx) => {
                        const sub = submissions.find(s => s.tugasId === selectedTugasId && s.studentId === student.id);
                        const currentStatus = sub?.status || 'Belum Mengumpulkan';
                        const currentNilai = sub?.nilai ?? '';
                        const currentCatatan = sub?.catatanGuru || '';

                        return (
                          <tr key={`penugasan-student-${student.id || 's'}-${idx}`} className="hover:bg-slate-50/80 transition">
                            <td className="p-3.5 pl-4 font-bold text-slate-400">{idx + 1}</td>
                            <td className="p-3.5 font-mono text-slate-600">{student.nisn || student.id}</td>
                            <td className="p-3.5 font-bold text-slate-900">{student.name}</td>
                            <td className="p-3.5 text-center">
                              <select
                                value={currentStatus}
                                onChange={(e) => handleUpdateStudentSubmission(
                                  student.id, 
                                  e.target.value as any, 
                                  currentNilai !== '' ? Number(currentNilai) : null, 
                                  currentCatatan
                                )}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                  currentStatus === 'Sudah Mengumpulkan' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                                  currentStatus === 'Terlambat' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                                  'bg-rose-50 text-rose-700 border-rose-200'
                                }`}
                              >
                                <option value="Belum Mengumpulkan">Belum Mengumpulkan</option>
                                <option value="Sudah Mengumpulkan">Sudah Mengumpulkan</option>
                                <option value="Terlambat">Terlambat</option>
                              </select>
                            </td>
                            <td className="p-3.5 text-center font-mono text-[11px] text-slate-500">
                              {sub?.submittedAt || '-'}
                            </td>
                            <td className="p-3.5 text-center">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                placeholder="0-100"
                                value={currentNilai}
                                onChange={(e) => handleUpdateStudentSubmission(
                                  student.id, 
                                  currentStatus, 
                                  e.target.value !== '' ? Number(e.target.value) : null, 
                                  currentCatatan
                                )}
                                className="w-20 px-2.5 py-1 text-center bg-slate-50 border border-slate-200 rounded-lg font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                              />
                            </td>
                            <td className="p-3.5">
                              <input
                                type="text"
                                placeholder="Tulis masukan untuk siswa..."
                                value={currentCatatan}
                                onChange={(e) => handleUpdateStudentSubmission(
                                  student.id, 
                                  currentStatus, 
                                  currentNilai !== '' ? Number(currentNilai) : null, 
                                  e.target.value
                                )}
                                className="w-full px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                              />
                            </td>
                            <td className="p-3.5 pr-4 text-center">
                              {sub && sub.status !== 'Belum Mengumpulkan' ? (
                                <button
                                  type="button"
                                  onClick={() => setInspectSubmissionModal({
                                    student,
                                    submission: sub,
                                    tugas: selectedTugas
                                  })}
                                  className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold transition flex items-center gap-1 mx-auto cursor-pointer border border-indigo-200 shadow-2xs"
                                  title="Lihat rincian lembar jawaban siswa"
                                >
                                  <Eye size={12} />
                                  <span>{sub.jawabanDetail || selectedTugas.isAutoGrading ? 'Jawaban Kuis' : 'Lihat Jawaban'}</span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400 italic">Belum Mengumpulkan</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white p-12 rounded-3xl border border-slate-200/80 text-center text-slate-400">
              <CheckSquare size={36} className="mx-auto text-slate-300 mb-2" />
              <p className="font-bold text-slate-700">Pilih Tugas KBM untuk Menampilkan Lembar Penilaian</p>
            </div>
          )}
        </div>
      )}

      {/* CREATE MODAL (TAMBAH TUGAS) */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                  <Plus size={18} />
                </div>
                <h3 className="text-base font-black text-slate-900">Buat Tugas KBM Baru</h3>
              </div>
              <button 
                onClick={() => setShowAddModal(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateTugas} className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
              {/* 1. Pilih Kelas Terlebih Dahulu */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-rose-100 text-rose-700 text-[10px] flex items-center justify-center font-black">1</span>
                    Pilih Kelas
                  </span>
                  <span className="text-rose-500 font-bold">* Wajib</span>
                </label>
                <select
                  required
                  value={newTugas.kelas}
                  onChange={(e) => {
                    const c = e.target.value;
                    setNewTugas({ ...newTugas, kelas: c, mapel: '', judul: '' });
                    setSelectedSilabusTopic('');
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                >
                  <option value="">-- Pilih Kelas Terlebih Dahulu --</option>
                  {['4', '5', '6', '7', '8', '9', '10', '11', '12'].map(c => {
                    const studentCount = students.filter(s => matchStatusActive(s.status) && matchClass(s.class, c)).length;
                    return (
                      <option key={c} value={c}>
                        Kelas {c} {studentCount > 0 ? `(${studentCount} Siswa Terdaftar)` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* 2. Filter Mata Pelajaran Berdasarkan Kelas */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-rose-100 text-rose-700 text-[10px] flex items-center justify-center font-black">2</span>
                    Mata Pelajaran
                  </span>
                  <span className="text-slate-400 font-normal text-[10px]">(Tersaring untuk Kelas {newTugas.kelas || '-'})</span>
                </label>
                <select
                  required
                  disabled={!newTugas.kelas}
                  value={newTugas.mapel}
                  onChange={(e) => {
                    const m = e.target.value;
                    setNewTugas({ ...newTugas, mapel: m, judul: '' });
                    setSelectedSilabusTopic('');
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">{newTugas.kelas ? '-- Pilih Mata Pelajaran --' : 'Pilih Kelas Terlebih Dahulu'}</option>
                  {availableMapelForNewTugas.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>

              {/* 3. Filter Judul Tugas (topikSubTugas yang ada di silabus) */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-rose-100 text-rose-700 text-[10px] flex items-center justify-center font-black">3</span>
                    Judul Tugas (Topik Silabus)
                  </span>
                  <span className="text-rose-500 font-bold">* Wajib</span>
                </label>
                <select
                  disabled={!newTugas.mapel}
                  value={selectedSilabusTopic}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedSilabusTopic(val);
                    if (val && val !== '__CUSTOM__') {
                      setNewTugas({ ...newTugas, judul: val });
                    } else if (val === '__CUSTOM__') {
                      setNewTugas({ ...newTugas, judul: '' });
                    }
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 disabled:bg-slate-100 disabled:text-slate-400"
                >
                  <option value="">{newTugas.mapel ? '-- Pilih Topik Sub Tugas Silabus --' : 'Pilih Mata Pelajaran Terlebih Dahulu'}</option>
                  {availableTopicsForNewTugas.map((t, idx) => (
                    <option key={`topik-${idx}`} value={t}>{t}</option>
                  ))}
                  <option value="__CUSTOM__">+ Tulis Judul Tugas Kustom / Mandiri</option>
                </select>

                {/* Input Manual jika memilih kustom atau ingin mengubah judul */}
                {(selectedSilabusTopic === '__CUSTOM__' || availableTopicsForNewTugas.length === 0 || !availableTopicsForNewTugas.includes(newTugas.judul)) && (
                  <input
                    type="text"
                    required
                    placeholder="Ketikkan Judul Tugas KBM..."
                    value={newTugas.judul}
                    onChange={(e) => setNewTugas({ ...newTugas, judul: e.target.value })}
                    className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                )}
              </div>

              {/* 4. Rentang Tanggal Mulai s/d Selesai & Sistem Status Otomatis */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                  <span className="w-4 h-4 rounded-full bg-rose-100 text-rose-700 text-[10px] flex items-center justify-center font-black">4</span>
                  <span>Rentang Tanggal & Tenggat Waktu</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600">Tanggal Mulai <span className="text-rose-500">*</span></label>
                    <input
                      type="date"
                      required
                      value={newTugas.tanggalMulai}
                      onChange={(e) => setNewTugas({ ...newTugas, tanggalMulai: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-600">Tanggal Selesai (Tenggat) <span className="text-rose-500">*</span></label>
                    <input
                      type="date"
                      required
                      value={newTugas.tenggat}
                      onChange={(e) => setNewTugas({ ...newTugas, tenggat: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    />
                  </div>
                </div>

                {/* Status Tugas Otomatis yang Terbaca Sistem */}
                <div className="flex items-center justify-between text-xs bg-white px-3 py-2 rounded-xl border border-slate-200">
                  <span className="text-slate-600 font-medium">Status Tugas Terbaca Sistem:</span>
                  {(() => {
                    const st = computeTaskStatus({ tanggalMulai: newTugas.tanggalMulai, tenggat: newTugas.tenggat, kumpul: 0, isAccGuru: false });
                    return (
                      <span className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] border ${
                        st === 'Aktif' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}>
                        {st}
                      </span>
                    );
                  })()}
                </div>

                <div className="text-[10px] text-slate-500 leading-tight space-y-0.5 pt-1 border-t border-slate-200/60">
                  <div>• <strong>Aktif</strong> : berada di dalam rentang tanggal tersebut</div>
                  <div>• <strong>Menunggu</strong> : telah dikerjakan siswa menunggu ACC guru</div>
                  <div>• <strong>Selesai</strong> : telah di-ACC guru</div>
                  <div>• <strong>Tidak Aktif</strong> : tidak berada di dalam rentang tanggal tersebut</div>
                </div>
              </div>

              {/* 5. Jenis Tugas / Format Penilaian */}
              <div className="space-y-2 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-rose-100 text-rose-700 text-[10px] flex items-center justify-center font-black">5</span>
                    <span>Jenis Tugas / Format Pengerjaan</span>
                  </label>
                  <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                    {newTugas.kategori}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {DAFTAR_JENIS_TUGAS.map((cat) => {
                    const isSelected = newTugas.kategori === cat.id || newTugas.kategori === cat.nama;
                    const IconComp = cat.icon;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setNewTugas({
                          ...newTugas,
                          kategori: cat.id
                        })}
                        className={`p-3 text-left rounded-2xl border transition cursor-pointer flex flex-col justify-between gap-2 relative ${
                          isSelected
                            ? 'bg-white border-rose-500 shadow-xs ring-2 ring-rose-500/20'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5 w-full">
                          <div className="flex items-center gap-2">
                            <div className={`p-1.5 rounded-xl border shrink-0 ${cat.colorClass}`}>
                              <IconComp size={15} />
                            </div>
                            <div>
                              <p className="text-xs font-black text-slate-900 leading-snug">{cat.nama}</p>
                              <span className="text-[10px] font-bold text-slate-500">{cat.sub}</span>
                            </div>
                          </div>
                          {isSelected && (
                            <span className="w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center text-[10px] font-black shrink-0 shadow-2xs">
                              ✓
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed font-normal">
                          {cat.deskripsi}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 6. Penambahan Soal & Butir Tugas */}
              <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="w-4 h-4 rounded-full bg-rose-100 text-rose-700 text-[10px] flex items-center justify-center font-black">6</span>
                    <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                      Penambahan Soal & Butir Tugas ({newTugas.soalList?.length || 0} Soal)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingQuestionIndex(null);
                        setNewQuestionForm({
                          pertanyaan: '',
                          opsiA: '',
                          opsiB: '',
                          opsiC: '',
                          opsiD: '',
                          kunci: 'A',
                          pembahasan: ''
                        });
                        setShowAddQuestionBox(true);
                      }}
                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold flex items-center gap-1 transition shadow-2xs cursor-pointer"
                    >
                      <Plus size={11} />
                      <span>+ Tambah Soal Manual</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowAddModal(false);
                        openUnifiedSoalGenerator({
                          sourceMode: 'manual',
                          kelas: newTugas.kelas,
                          mapel: newTugas.mapel,
                          judul: newTugas.judul
                        });
                      }}
                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold flex items-center gap-1 transition cursor-pointer"
                      title="Susun Kisi-Kisi, Kartu Soal & Naskah di AI Generator Terpadu"
                    >
                      <Sparkles size={11} />
                      <span>Buat Soal di AI Generator ↗</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowBankSoalModal(true)}
                      className="px-2 py-1 bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 rounded-lg font-semibold transition cursor-pointer flex items-center gap-1"
                      title="Ambil soal yang tersedia di Bank Soal CBT"
                    >
                      <BookOpen size={11} className="text-cyan-600" />
                      <span>Bank Soal CBT</span>
                    </button>

                    {(newTugas.soalList && newTugas.soalList.length > 0) && (
                      <button
                        type="button"
                        onClick={() => setNewTugas({ ...newTugas, soalList: [] })}
                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg font-semibold transition cursor-pointer"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Question Input Form */}
                {showAddQuestionBox && (
                  <div className="p-3 bg-white rounded-xl border-2 border-rose-300 space-y-3 animate-in fade-in">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-100 text-xs font-bold text-slate-800">
                      <span>{editingQuestionIndex !== null ? `Edit Butir Soal #${editingQuestionIndex + 1}` : '+ Input Butir Soal Baru'}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddQuestionBox(false);
                          setEditingQuestionIndex(null);
                        }}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-slate-600">Pertanyaan Soal:</label>
                      <textarea
                        rows={2}
                        value={newQuestionForm.pertanyaan}
                        onChange={(e) => setNewQuestionForm({ ...newQuestionForm, pertanyaan: e.target.value })}
                        placeholder="Ketikkan bunyi teks soal / pertanyaan tugas di sini..."
                        className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[10px] font-bold text-slate-500">Pilihan A:</span>
                        <input
                          type="text"
                          value={newQuestionForm.opsiA}
                          onChange={(e) => setNewQuestionForm({ ...newQuestionForm, opsiA: e.target.value })}
                          placeholder="Jawaban opsi A"
                          className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-500">Pilihan B:</span>
                        <input
                          type="text"
                          value={newQuestionForm.opsiB}
                          onChange={(e) => setNewQuestionForm({ ...newQuestionForm, opsiB: e.target.value })}
                          placeholder="Jawaban opsi B"
                          className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-500">Pilihan C:</span>
                        <input
                          type="text"
                          value={newQuestionForm.opsiC}
                          onChange={(e) => setNewQuestionForm({ ...newQuestionForm, opsiC: e.target.value })}
                          placeholder="Jawaban opsi C"
                          className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-500">Pilihan D:</span>
                        <input
                          type="text"
                          value={newQuestionForm.opsiD}
                          onChange={(e) => setNewQuestionForm({ ...newQuestionForm, opsiD: e.target.value })}
                          placeholder="Jawaban opsi D"
                          className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block">Kunci Jawaban Benar:</label>
                        <select
                          value={newQuestionForm.kunci}
                          onChange={(e) => setNewQuestionForm({ ...newQuestionForm, kunci: e.target.value })}
                          className="w-full p-1.5 bg-emerald-50 border border-emerald-300 rounded-lg text-xs font-bold text-emerald-900"
                        >
                          <option value="A">Kunci Jawaban: A</option>
                          <option value="B">Kunci Jawaban: B</option>
                          <option value="C">Kunci Jawaban: C</option>
                          <option value="D">Kunci Jawaban: D</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-700 block">Pembahasan (Opsional):</label>
                        <input
                          type="text"
                          value={newQuestionForm.pembahasan}
                          onChange={(e) => setNewQuestionForm({ ...newQuestionForm, pembahasan: e.target.value })}
                          placeholder="Penjelasan jawaban..."
                          className="w-full p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddQuestionBox(false);
                          setEditingQuestionIndex(null);
                        }}
                        className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveQuestionToNewTugas}
                        className="px-4 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold shadow-2xs"
                      >
                        Simpan Butir Soal
                      </button>
                    </div>
                  </div>
                )}

                {/* Question List Preview */}
                {(!newTugas.soalList || newTugas.soalList.length === 0) ? (
                  <div className="p-3 bg-white rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-400">
                    <p className="font-semibold text-slate-600">Belum ada butir soal yang ditambahkan</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Klik <strong>"+ Tambah Soal Manual"</strong> untuk membuat soal sendiri atau klik <strong>"5 / 10 Soal Otomatis"</strong> untuk memuat template kurikulum.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {newTugas.soalList.map((q: any, qIdx: number) => {
                      const qText = q.soal || q.pertanyaan || `Soal Nomor ${qIdx + 1}`;
                      const keyAns = q.kunci || q.kunciJawaban || q.jawabanBenar || 'A';
                      return (
                        <div
                          key={`q-${qIdx}`}
                          className="p-2.5 bg-white rounded-xl border border-slate-200 flex items-start justify-between gap-2 text-xs hover:border-slate-300 transition"
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10px] flex items-center justify-center shrink-0">
                                {qIdx + 1}
                              </span>
                              <p className="font-bold text-slate-900 truncate text-[11px]">{qText}</p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 pl-6">
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
                                Kunci: {keyAns}
                              </span>
                              {q.opsiA && (
                                <span className="truncate max-w-[200px]">A: {q.opsiA}</span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingQuestionIndex(qIdx);
                                setNewQuestionForm({
                                  pertanyaan: q.soal || q.pertanyaan || '',
                                  opsiA: q.opsiA || (q.options ? q.options[0] : ''),
                                  opsiB: q.opsiB || (q.options ? q.options[1] : ''),
                                  opsiC: q.opsiC || (q.options ? q.options[2] : ''),
                                  opsiD: q.opsiD || (q.options ? q.options[3] : ''),
                                  kunci: keyAns,
                                  pembahasan: q.pembahasan || ''
                                });
                                setShowAddQuestionBox(true);
                              }}
                              className="p-1 hover:bg-slate-100 text-slate-500 hover:text-slate-800 rounded transition"
                              title="Edit Soal"
                            >
                              <Edit size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteQuestionFromNewTugas(qIdx)}
                              className="p-1 hover:bg-rose-50 text-rose-500 hover:text-rose-700 rounded transition"
                              title="Hapus Soal"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 6. Petunjuk Pengerjaan Umum (15 Pilihan Standar) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Petunjuk Pengerjaan ({PETUNJUK_PENGERJAAN_LIST.length} Pilihan Cepat)
                  </label>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setNewTugas({ ...newTugas, deskripsi: PETUNJUK_PENGERJAAN_LIST.slice(0, 5).join('\n') })}
                      className="text-rose-600 hover:text-rose-700 font-bold underline cursor-pointer"
                    >
                      Pilih Standar (1-5)
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setNewTugas({ ...newTugas, deskripsi: PETUNJUK_PENGERJAAN_LIST.join('\n') })}
                      className="text-indigo-600 hover:text-indigo-700 font-bold underline cursor-pointer"
                    >
                      Pilih Semua
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setNewTugas({ ...newTugas, deskripsi: '' })}
                      className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
                    >
                      Bersihkan
                    </button>
                  </div>
                </div>

                {/* Filter Chips / Pilihan Petunjuk */}
                <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  {PETUNJUK_PENGERJAAN_LIST.map((item, idx) => {
                    const isIncluded = newTugas.deskripsi.includes(item);
                    return (
                      <button
                        key={`chip-${idx}`}
                        type="button"
                        onClick={() => {
                          if (isIncluded) {
                            const lines = newTugas.deskripsi.split('\n').filter(l => l.trim() !== item.trim());
                            setNewTugas({ ...newTugas, deskripsi: lines.join('\n') });
                          } else {
                            const curr = newTugas.deskripsi ? `${newTugas.deskripsi}\n${item}` : item;
                            setNewTugas({ ...newTugas, deskripsi: curr });
                          }
                        }}
                        className={`text-[10px] px-2 py-1 rounded-lg font-medium transition cursor-pointer border ${
                          isIncluded
                            ? 'bg-rose-100 border-rose-300 text-rose-800 font-bold'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {item.slice(0, 32)}...
                      </button>
                    );
                  })}
                </div>

                <textarea
                  rows={3}
                  placeholder="Tuliskan petunjuk pengerjaan atau klik pilihan di atas..."
                  value={newTugas.deskripsi}
                  onChange={(e) => setNewTugas({ ...newTugas, deskripsi: e.target.value })}
                  className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 resize-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition flex items-center gap-1.5"
                >
                  <Plus size={14} />
                  <span>Simpan Tugas</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DEDICATED BANK SOAL CBT & SPREADSHEET MODAL */}
      {showBankSoalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-cyan-50 text-cyan-700 flex items-center justify-center font-bold">
                  <BookOpen size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Bank Soal KBM & CBT Online</h3>
                  <p className="text-[11px] text-slate-500">
                    Sinkronisasi data butir soal dengan Google Spreadsheet <strong>1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro</strong>
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setShowBankSoalModal(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            {/* Info Status Banner */}
            <div className="p-3 bg-gradient-to-r from-cyan-50 to-sky-50 border border-cyan-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <div className={`w-2.5 h-2.5 rounded-full ${bankSoalList.length > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                <span className="font-bold text-slate-800">
                  Status Database: <strong className="text-cyan-900">{bankSoalList.length} Paket Soal</strong> ({bankSoalList.reduce((acc, b) => acc + (b.jumlahSoal || (b.soalList ? b.soalList.length : 0)), 0)} butir soal)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    localStorage.removeItem('erp_bank_soal_wiped');
                    localStorage.removeItem('bank_soal_purged_user_request_8_160');
                    const pullRes = await pullCbtDataFromGoogleSheets();
                    setBankSoalRefresh(prev => prev + 1);
                    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_bank_soal', skipPush: true } }));
                    Swal.fire({
                      title: pullRes.success ? 'Sinkronisasi Berhasil' : 'Sinkronisasi Selesai',
                      html: pullRes.totalBankSoal > 0
                        ? `Berhasil menarik <strong>${pullRes.totalBankSoal} Paket Soal</strong> (${pullRes.totalSoal} butir soal) dari Sheet <code>BANK_SOAL</code> &amp; <code>SOAL</code>.`
                        : `Sheet <code>BANK_SOAL</code> &amp; <code>SOAL</code> di Google Spreadsheet saat ini memiliki <strong>0 Paket Soal</strong>.`,
                      icon: pullRes.success ? 'success' : 'info'
                    });
                  }}
                  className="px-3 py-1 bg-white hover:bg-cyan-100 text-cyan-800 border border-cyan-300 rounded-xl text-xs font-bold transition flex items-center gap-1 shadow-2xs"
                >
                  <RefreshCw size={12} />
                  <span>Tarik dari Spreadsheet</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    Swal.fire({
                      title: 'Kosongkan Bank Soal?',
                      html: 'Apakah Anda ingin mengosongkan Bank Soal lokal menjadi <strong>0 Soal</strong> sesuai kondisi spreadsheet yang telah Anda hapus?',
                      icon: 'warning',
                      showCancelButton: true,
                      confirmButtonColor: '#e11d48',
                      cancelButtonColor: '#64748b',
                      confirmButtonText: 'Ya, Kosongkan (0 Soal)',
                      cancelButtonText: 'Batal'
                    }).then((res) => {
                      if (res.isConfirmed) {
                        setMasterSoalList([]);
                        db.set('soal_penugasan_master', []);
                        db.set('cbt_bank_soal', []);
                        db.set('BANK_SOAL', []);
                        db.set('bank_soal', []);
                        db.set('cbt_questions', []);
                        db.set('cbt_exam_questions', []);
                        db.set('soal', []);
                        db.set('SOAL', []);
                        localStorage.setItem('erp_bank_soal_wiped', 'true');
                        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_bank_soal' } }));
                        setSyncToast('✓ Bank Soal berhasil dikosongkan (0 Soal)! Sesuai status Spreadsheet.');
                        setTimeout(() => setSyncToast(null), 3500);
                      }
                    });
                  }}
                  className="px-3 py-1 bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 rounded-xl text-xs font-bold transition flex items-center gap-1 shadow-2xs"
                >
                  <Trash2 size={12} />
                  <span>Kosongkan (0 Soal)</span>
                </button>
              </div>
            </div>

            {/* Content List or Empty State */}
            <div className="flex-1 overflow-y-auto space-y-3">
              {bankSoalList.length === 0 ? (
                <div className="py-12 px-6 text-center space-y-3 bg-slate-50 rounded-2xl border border-dashed border-slate-200">
                  <div className="w-14 h-14 bg-cyan-50 text-cyan-600 rounded-2xl flex items-center justify-center mx-auto border border-cyan-100">
                    <FileSpreadsheet size={28} />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-800">Bank Soal Saat Ini Kosong (0 Paket Soal)</h4>
                    <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">
                      Sesuai dengan Google Spreadsheet <strong>1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro</strong> yang seluruh butir soalnya telah Anda hapus. Sistem membaca data kosong secara akurat.
                    </p>
                  </div>
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowBankSoalModal(false);
                        openUnifiedSoalGenerator({ sourceMode: 'batch', targetMapelId: selectedSimulasiTaskKey });
                      }}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      <FileCode size={14} />
                      <span>Input Batch / AI Generator</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowBankSoalModal(false);
                        setShowSpreadsheetFormatModal(true);
                      }}
                      className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileSpreadsheet size={14} className="text-emerald-600" />
                      <span>Format Spreadsheet</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowBankSoalModal(false);
                        window.dispatchEvent(new CustomEvent('switch-erp-tab', { detail: 'cbt' }));
                      }}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookOpen size={14} className="text-amber-400" />
                      <span>Buka Menu CBT Online</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="p-2.5 pl-3">Kode Paket</th>
                          <th className="p-2.5">Mata Pelajaran</th>
                          <th className="p-2.5">Kelas</th>
                          <th className="p-2.5 text-center">Jumlah Soal</th>
                          <th className="p-2.5 pr-3 text-center">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {bankSoalList.map((pkg: any) => {
                          const qCount = pkg.jumlahSoal || (pkg.soalList ? pkg.soalList.length : 0);
                          return (
                            <tr key={pkg.id || pkg.BankSoalID} className="hover:bg-slate-50/80">
                              <td className="p-2.5 pl-3 font-mono font-bold text-cyan-800">{pkg.id || pkg.BankSoalID}</td>
                              <td className="p-2.5 font-bold text-slate-900">
                                <div>{pkg.judul || pkg.namaPaket || pkg.mapel || pkg.Mapel}</div>
                                {(pkg.judul || pkg.namaPaket) && <div className="text-[10px] font-medium text-slate-500">{pkg.mapel || pkg.Mapel}</div>}
                              </td>
                              <td className="p-2.5 font-bold text-slate-700">{formatClassNumber(pkg.kelas || pkg.Kelas)}</td>
                              <td className="p-2.5 text-center font-bold text-slate-800">{qCount} Soal</td>
                              <td className="p-2.5 pr-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowBankSoalModal(false);
                                    const rawK = String(pkg.kelas || pkg.Kelas || '4').replace(/\D/g, '') || '4';
                                    const today = new Date().toISOString().slice(0, 10);
                                    const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
                                    setNewTugas({
                                      judul: pkg.judul || pkg.namaPaket || `Latihan Penugasan: ${pkg.mapel || pkg.Mapel}`,
                                      mapel: pkg.mapel || pkg.Mapel || 'Mata Pelajaran',
                                      kelas: rawK,
                                      tanggalMulai: today,
                                      tenggat: nextWeek,
                                      kategori: 'Kuis Pilihan Ganda (Auto-Grading)',
                                      deskripsi: `Penugasan ditarik dari Bank Soal CBT [${pkg.id || pkg.BankSoalID}]. Terdiri dari ${qCount} butir soal.\n1. Kerjakan tugas secara mandiri, jujur, dan teliti.\n2. Dilarang menyontek atau menyalin jawaban peserta didik lain.\n3. Kumpulkan sebelum batas tenggat berakhir.`,
                                      isAutoGrading: true,
                                      soalList: pkg.soalList || []
                                    });
                                    setShowAddModal(true);
                                  }}
                                  className="px-2.5 py-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg font-bold text-[11px] transition shadow-2xs"
                                >
                                  Gunakan untuk Tugas
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DETAIL MODAL (LIHAT) */}
      {viewDetailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                  <Eye size={18} />
                </div>
                <h3 className="text-base font-black text-slate-900">Detail Tugas KBM Siswa</h3>
              </div>
              <button 
                onClick={() => setViewDetailModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2.5 max-h-[60vh] overflow-y-auto pr-1">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Kode Tugas</span>
                <span className="font-mono font-black text-rose-600">{viewDetailModal.id}</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Judul Tugas</span>
                <span className="font-extrabold text-slate-900 text-right">{viewDetailModal.judul}</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Mata Pelajaran</span>
                <span className="font-extrabold text-slate-900">{viewDetailModal.mapel}</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Kelas</span>
                <span className="font-extrabold text-slate-900">{formatClassLabel(viewDetailModal.kelas, true)}</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Tanggal Mulai</span>
                <span className="font-mono font-extrabold text-slate-900">{viewDetailModal.tanggalMulai || viewDetailModal.createdAt || '-'}</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Tenggat Waktu</span>
                <span className="font-mono font-extrabold text-rose-700">{viewDetailModal.tenggat || '-'}</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1.5 text-xs">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-slate-500">Jenis Tugas</span>
                  <span className={`px-2.5 py-0.5 rounded-lg font-bold text-[10px] border ${getJenisTugasBadge(viewDetailModal.kategori)}`}>
                    {getJenisTugasConfig(viewDetailModal.kategori).nama} ({getJenisTugasConfig(viewDetailModal.kategori).sub})
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 font-normal leading-relaxed pt-1 border-t border-slate-200/60">
                  {getJenisTugasConfig(viewDetailModal.kategori).deskripsi}
                </p>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Progres Pengumpulan</span>
                <span className="font-extrabold text-slate-900">{viewDetailModal.kumpul} / {viewDetailModal.totalSiswa} Siswa</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Status Tugas (Sistem)</span>
                <span className="font-extrabold text-slate-900">
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                    getResolvedTaskStatus(viewDetailModal) === 'Selesai' ? 'bg-blue-100 text-blue-800 border-blue-200' :
                    getResolvedTaskStatus(viewDetailModal) === 'Menunggu' ? 'bg-amber-100 text-amber-800 border-amber-200' :
                    getResolvedTaskStatus(viewDetailModal) === 'Aktif' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' :
                    'bg-slate-100 text-slate-700 border-slate-200'
                  }`}>
                    {getResolvedTaskStatus(viewDetailModal)}
                  </span>
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-500">Rata-rata Nilai</span>
                <span className="font-extrabold text-slate-900">{viewDetailModal.avg > 0 ? `${viewDetailModal.avg} Poin` : 'Belum Ada Nilai'}</span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1 text-xs">
                <span className="font-bold text-slate-500 block">Petunjuk Pengerjaan</span>
                <p className="font-medium text-slate-800 leading-relaxed">{viewDetailModal.deskripsi || '-'}</p>
              </div>

              {/* Soal Pilihan Ganda (Auto-Grading 20 Soal) */}
              {Array.isArray(viewDetailModal.soalList) && viewDetailModal.soalList.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-rose-50/50 border border-rose-100 space-y-3 text-xs">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <span className="font-black text-rose-900 flex items-center gap-1.5">
                      <BookOpen size={14} className="text-rose-600" />
                      Paket Soal Pilihan Ganda ({viewDetailModal.soalList.length} Butir Soal)
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-rose-200/70 text-rose-900 font-bold text-[10px]">
                        Auto-Grading
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2.5 max-h-[35vh] overflow-y-auto pr-1">
                    {viewDetailModal.soalList.map((soal: any, idx: number) => (
                      <div key={soal.id || idx} className="p-3 bg-white rounded-xl border border-rose-100/80 shadow-2xs space-y-1.5">
                        <div className="font-bold text-slate-900 flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="w-5 h-5 rounded-md bg-rose-600 text-white text-[10px] font-black flex items-center justify-center">
                              {idx + 1}
                            </span>
                            <span>{soal.pertanyaan}</span>
                          </div>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono font-bold shrink-0">
                            {soal.bobot || 5} Poin
                          </span>
                        </div>

                        {soal.opsi && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                            {Object.entries(soal.opsi).map(([optKey, optVal]) => {
                              const isKey = (soal.kunci || soal.kunciJawaban || soal.KunciJawaban) && 
                                String(soal.kunci || soal.kunciJawaban || soal.KunciJawaban).toLowerCase() === optKey.toLowerCase();
                              return (
                                <div
                                  key={optKey}
                                  className={`p-1.5 rounded-lg text-[11px] font-medium border flex items-center gap-1.5 ${
                                    isKey
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold'
                                      : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-black uppercase shrink-0 ${
                                    isKey ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                                  }`}>
                                    {optKey}
                                  </span>
                                  <span className="truncate">{String(optVal)}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {(soal.pembahasan || soal.PembahasanRasional || soal.Pembahasan) && (
                          <div className="text-[10px] text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100">
                            <strong className="text-indigo-700">Pembahasan Rasional:</strong> {soal.pembahasan || soal.PembahasanRasional || soal.Pembahasan}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setViewDetailModal(null)}
                className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition"
              >
                Tutup Tampilan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EDIT MODAL (EDIT) */}
      {editModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                  <Edit size={18} />
                </div>
                <h3 className="text-base font-black text-slate-900">Edit Tugas: {editModal.judul}</h3>
              </div>
              <button 
                onClick={() => setEditModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3.5 max-h-[60vh] overflow-y-auto pr-1">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Judul Tugas</label>
                <input
                  type="text"
                  required
                  value={editModal.judul || ''}
                  onChange={(e) => setEditModal({ ...editModal, judul: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Mata Pelajaran</label>
                  <input
                    type="text"
                    required
                    value={editModal.mapel || ''}
                    onChange={(e) => setEditModal({ ...editModal, mapel: e.target.value })}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Kelas</label>
                  <select
                    value={editModal.kelas || ''}
                    onChange={(e) => setEditModal({ ...editModal, kelas: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  >
                    {availableClasses.map(c => {
                      const count = students.filter(s => matchStatusActive(s.status) && matchClass(s.class, c)).length;
                      return (
                        <option key={c} value={c}>{formatClassLabel(c, true)} ({count} Siswa)</option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Tanggal Mulai KBM</label>
                  <input
                    type="date"
                    required
                    value={editModal.tanggalMulai || ''}
                    onChange={(e) => setEditModal({ ...editModal, tanggalMulai: e.target.value })}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Tenggat Waktu Selesai</label>
                  <input
                    type="date"
                    required
                    value={editModal.tenggat || ''}
                    onChange={(e) => setEditModal({ ...editModal, tenggat: e.target.value })}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Jenis Tugas</label>
                  <select
                    value={editModal.kategori || 'Tugas LKS'}
                    onChange={(e) => setEditModal({ ...editModal, kategori: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  >
                    {DAFTAR_JENIS_TUGAS.map((jt) => (
                      <option key={jt.id} value={jt.id}>
                        {jt.nama} ({jt.sub})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Status Tugas</label>
                  <select
                    value={editModal.status || 'Aktif'}
                    onChange={(e) => setEditModal({ ...editModal, status: e.target.value as any })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Menunggu">Menunggu</option>
                    <option value="Selesai">Selesai</option>
                    <option value="Tidak Aktif">Tidak Aktif</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">Petunjuk Pengerjaan</label>
                <textarea
                  rows={2}
                  value={editModal.deskripsi || ''}
                  onChange={(e) => setEditModal({ ...editModal, deskripsi: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 resize-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditModal(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition flex items-center gap-1.5"
                >
                  <Save size={14} />
                  <span>Simpan Perubahan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL (HAPUS) */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
              <AlertTriangle size={24} />
            </div>
            
            <div className="text-center space-y-1">
              <h3 className="text-base font-black text-slate-900">Hapus Tugas Pembelajaran</h3>
              <p className="text-xs text-slate-500">
                Apakah Anda yakin ingin menghapus tugas <strong className="text-slate-800">"{deleteModal.name}"</strong>? Seluruh data pengumpulan tugas ini juga akan dihapus.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteModal(null)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex-1"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition flex items-center justify-center gap-1.5 flex-1"
              >
                <Trash2 size={14} />
                <span>Ya, Hapus</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EXCEL IMPORT PREVIEW & COMMIT MODAL */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold border border-emerald-100">
                  <FileSpreadsheet size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Preview Impor File Excel Silabus
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    File: <strong className="text-emerald-700">{importFileName}</strong> &bull; Ditemukan <strong className="text-slate-900">{importParsedData.length} baris tugas</strong>
                  </p>
                </div>
              </div>
              <button 
                onClick={() => {
                  setImportModalOpen(false);
                  setImportParsedData([]);
                }}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-emerald-50/70 p-3.5 rounded-2xl border border-emerald-200/80 text-xs text-emerald-900 flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-600 flex-shrink-0 mt-0.5" />
              <div>
                <strong>Format spreadsheet terbaca dengan sukses!</strong>
                <p className="text-emerald-700 text-[11px] mt-0.5">
                  Sistem otomatis mendeteksi kolom No, Kode Modul, Tingkat Kelas, Mata Pelajaran, Judul Sub-Bab, dan Tenggat Waktu dari {importParsedData.length} baris data Anda.
                </p>
              </div>
            </div>

            {/* Table Preview (first 10 rows) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                <span>Contoh 10 Baris Pertama yang Terbaca:</span>
                <span className="text-[11px] text-slate-400 font-normal">Total {importParsedData.length} data siap dimasukkan</span>
              </div>
              <div className="max-h-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[10px] sticky top-0 border-b border-slate-200">
                    <tr>
                      <th className="p-2.5 pl-3">No</th>
                      <th className="p-2.5">Kode</th>
                      <th className="p-2.5">Judul / Sub-Bab</th>
                      <th className="p-2.5">Mata Pelajaran</th>
                      <th className="p-2.5">Kelas</th>
                      <th className="p-2.5">Tenggat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {importParsedData.slice(0, 10).map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/70">
                        <td className="p-2.5 pl-3 font-mono text-slate-400">{idx + 1}</td>
                        <td className="p-2.5 font-mono text-rose-600 font-bold text-[11px]">{row.kodeModul || row.id}</td>
                        <td className="p-2.5 font-bold text-slate-900">{row.judul}</td>
                        <td className="p-2.5 text-slate-600">{row.mapel}</td>
                        <td className="p-2.5 font-bold">{row.kelas}</td>
                        <td className="p-2.5 font-mono text-slate-500">{row.tenggat}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Action Selection */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100">
              <div className="text-[11px] text-slate-500">
                Pilih metode penyimpanan ke database:
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => {
                    setImportModalOpen(false);
                    setImportParsedData([]);
                  }}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex-1 sm:flex-initial"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => handleCommitImport('merge')}
                  className="px-4 py-2.5 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 flex-1 sm:flex-initial cursor-pointer"
                  title="Tambahkan data ini ke daftar tugas yang sudah ada"
                >
                  <Plus size={14} />
                  <span>Gabungkan (Merge)</span>
                </button>
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => handleCommitImport('replace')}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-200 transition flex items-center justify-center gap-1.5 flex-1 sm:flex-initial cursor-pointer"
                  title="Ganti semua data tugas dengan data dari file Excel ini"
                >
                  <Check size={14} />
                  <span>Ganti Semua Data ({importParsedData.length} Baris)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* POPUP MODAL: TUGASKAN DARI SILABUS MASTER */}
      {assignSilabusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-5">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold border border-rose-100 shadow-2xs">
                  <CheckSquare size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Formulir Penugasan Silabus KBM
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Tetapkan materi silabus resmi menjadi tugas aktif siswa di kelas
                  </p>
                </div>
              </div>
              <button
                onClick={() => setAssignSilabusModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Silabus Item Information Card */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-md text-[11px] font-black border ${
                    assignSilabusModal.paket === 'A' ? 'bg-amber-100 text-amber-900 border-amber-200' :
                    assignSilabusModal.paket === 'B' ? 'bg-sky-100 text-sky-900 border-sky-200' : 'bg-purple-100 text-purple-900 border-purple-200'
                  }`}>
                    Paket {assignSilabusModal.paket} &bull; Kelas {assignSilabusModal.kelas}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[11px] font-bold">
                    Semester {assignSilabusModal.semester}
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-slate-500">
                  No. {assignSilabusModal.no}
                </span>
              </div>

              <div>
                <div className="text-xs font-bold text-slate-500">{assignSilabusModal.mataPelajaran} &bull; Modul {assignSilabusModal.modul} ({assignSilabusModal.temaModul})</div>
                <div className="text-sm font-black text-slate-900 mt-0.5">
                  {assignSilabusModal.topikSubTugas}
                </div>
                <div className="text-[11px] font-mono text-rose-600 font-bold mt-1">
                  {assignSilabusModal.kodeSubTugas}
                </div>
              </div>
            </div>

            {/* Assignment Configuration Form */}
            <form onSubmit={handleConfirmAssignSilabus} className="space-y-3.5 max-h-[55vh] overflow-y-auto pr-1">
              {/* Target Kelas & Tenggat */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1">
                    <Users size={12} className="text-rose-600" />
                    <span>Target Kelas *</span>
                  </label>
                  <select
                    value={assignForm.targetKelas}
                    onChange={(e) => setAssignForm({ ...assignForm, targetKelas: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                    required
                  >
                    {availableClasses.map(c => {
                      const count = students.filter(s => matchStatusActive(s.status) && matchClass(s.class, c)).length;
                      return (
                        <option key={c} value={c}>
                          {formatClassLabel(c, true)} ({count} Siswa Aktif)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1">
                    <Calendar size={12} className="text-rose-600" />
                    <span>Tenggat Waktu *</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={assignForm.tenggat}
                    onChange={(e) => setAssignForm({ ...assignForm, tenggat: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                  />
                </div>
              </div>

              {/* Judul Tugas & Kategori */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Judul Penugasan Siswa *
                </label>
                <input
                  type="text"
                  required
                  value={assignForm.judul}
                  onChange={(e) => setAssignForm({ ...assignForm, judul: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                  placeholder="Judul penugasan KBM..."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    Kategori Penugasan
                  </label>
                  <select
                    value={assignForm.kategori}
                    onChange={(e) => setAssignForm({ ...assignForm, kategori: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                  >
                    <option value="Kuis & Modul Pembelajaran">Kuis & Modul Pembelajaran</option>
                    <option value="Tugas Harian / Individu">Tugas Harian / Individu</option>
                    <option value="Ulangan Harian / Asesmen">Ulangan Harian / Asesmen</option>
                    <option value="Proyek & Portofolio">Proyek & Portofolio</option>
                    <option value="Latihan & PR">Latihan & PR</option>
                  </select>
                </div>

                <div className="space-y-1 flex flex-col justify-end">
                  <label className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100 transition">
                    <input
                      type="checkbox"
                      checked={assignForm.isAutoGrading}
                      onChange={(e) => setAssignForm({ ...assignForm, isAutoGrading: e.target.checked })}
                      className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500 cursor-pointer"
                    />
                    <span className="text-xs font-bold text-slate-700">Penilaian Otomatis (Auto-Grading)</span>
                  </label>
                </div>
              </div>

              {/* Petunjuk & Instruksi Guru */}
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Instruksi / Petunjuk Guru untuk Siswa
                </label>
                <textarea
                  rows={3}
                  value={assignForm.deskripsi}
                  onChange={(e) => setAssignForm({ ...assignForm, deskripsi: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 resize-none"
                  placeholder="Tuliskan petunjuk pengerjaan..."
                />
              </div>

              {/* Info box */}
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
                <HelpCircle size={15} className="text-amber-600 flex-shrink-0 mt-0.5" />
                <p>
                  Setelah tombol <strong>"Tugaskan Sekarang"</strong> ditekan, data tugas ini akan langsung otomatis disinkronkan ke tab <strong>"Daftar Tugas KBM Siswa"</strong> dan tercatat pada status silabus.
                </p>
              </div>

              {/* Actions */}
              <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAssignSilabusModal(null)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-md shadow-rose-200 transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Send size={14} />
                  <span>Tugaskan Sekarang</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD / EDIT SILABUS ROW MODAL */}
      {silabusModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
                  {silabusModalMode === 'add' ? <Plus size={18} /> : <Edit size={18} />}
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {silabusModalMode === 'add' ? 'Tambah Sub-Tugas Silabus' : 'Edit Sub-Tugas Silabus'}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {silabusModalMode === 'add' ? 'Tambahkan entri baru ke master silabus kurikulum' : `Mengedit data sub-tugas No #${silabusForm.no}`}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => {
                  setSilabusModalMode(null);
                  setSelectedSilabusItem(null);
                }}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveSilabusForm} className="space-y-3 max-h-[70vh] overflow-y-auto pr-1">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Kelas <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={silabusForm.kelas}
                    onChange={(e) => {
                      const k = e.target.value;
                      const p = ['4', '5', '6'].includes(k) ? 'A' : ['7', '8', '9'].includes(k) ? 'B' : 'C';
                      setSilabusForm({
                        ...silabusForm,
                        kelas: k,
                        kodePaket: `MOD-${p}${k}`
                      });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  >
                    {['4', '5', '6', '7', '8', '9', '10', '11', '12'].map(g => (
                      <option key={g} value={g}>Kelas {g}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Semester
                  </label>
                  <select
                    value={silabusForm.semester}
                    onChange={(e) => setSilabusForm({ ...silabusForm, semester: e.target.value as any })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    No. Urut
                  </label>
                  <input
                    type="number"
                    value={silabusForm.no}
                    onChange={(e) => setSilabusForm({ ...silabusForm, no: Number(e.target.value) || 1 })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2 space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Mata Pelajaran <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={silabusForm.mataPelajaran}
                    onChange={(e) => setSilabusForm({ ...silabusForm, mataPelajaran: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    placeholder="Contoh: Bahasa Indonesia"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Singkatan
                  </label>
                  <input
                    type="text"
                    value={silabusForm.sing}
                    onChange={(e) => setSilabusForm({ ...silabusForm, sing: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 uppercase"
                    placeholder="BI"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Modul Ke-
                  </label>
                  <input
                    type="number"
                    value={silabusForm.modul}
                    onChange={(e) => setSilabusForm({ ...silabusForm, modul: Number(e.target.value) || 1 })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Sub Ke-
                  </label>
                  <input
                    type="number"
                    value={silabusForm.subKe}
                    onChange={(e) => setSilabusForm({ ...silabusForm, subKe: Number(e.target.value) || 1 })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                  Tema Modul
                </label>
                <input
                  type="text"
                  value={silabusForm.temaModul}
                  onChange={(e) => setSilabusForm({ ...silabusForm, temaModul: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                  placeholder="Contoh: Lingkungan Sahabat Kita"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Kode Sub-Tugas
                  </label>
                  <input
                    type="text"
                    value={silabusForm.kodeSubTugas}
                    onChange={(e) => setSilabusForm({ ...silabusForm, kodeSubTugas: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    placeholder="BI-A4-1-1"
                  />
                </div>

                <div className="col-span-2 space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Status
                  </label>
                  <input
                    type="text"
                    value={silabusForm.status}
                    onChange={(e) => setSilabusForm({ ...silabusForm, status: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                    placeholder="Tersedia"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                  Topik Sub-Tugas <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={2}
                  required
                  value={silabusForm.topikSubTugas}
                  onChange={(e) => setSilabusForm({ ...silabusForm, topikSubTugas: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20 resize-none"
                  placeholder="Contoh: Mengidentifikasi Teks Nonfiksi"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setSilabusModalMode(null);
                    setSelectedSilabusItem(null);
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-md shadow-rose-200 transition flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Save size={14} />
                  <span>Simpan Data</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* POPUP MODAL: INSPEKSI LEMBAR JAWABAN SISWA */}
      {inspectSubmissionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  <Award size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Lembar Jawaban: {inspectSubmissionModal.student.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {inspectSubmissionModal.tugas.judul} &bull; Kelas {formatClassLabel(inspectSubmissionModal.student.class || inspectSubmissionModal.tugas.kelas, true)} &bull; NISN: {inspectSubmissionModal.student.nisn || '-'}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setInspectSubmissionModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
              {/* Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">Status Pengumpulan</span>
                  <span className="text-xs font-black text-emerald-700 mt-0.5 block">
                    {inspectSubmissionModal.submission?.status || 'Sudah Mengumpulkan'}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">Waktu Kumpul</span>
                  <span className="text-xs font-mono font-bold text-slate-800 mt-0.5 block">
                    {inspectSubmissionModal.submission?.submittedAt || '-'}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">Skor Saat Ini</span>
                  <span className="text-base font-black text-rose-600 mt-0.5 block">
                    {inspectSubmissionModal.submission?.nilai ?? '-'} / 100
                  </span>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">Tipe Pengerjaan</span>
                  <span className="text-xs font-bold text-indigo-700 mt-0.5 block">
                    {inspectSubmissionModal.submission?.jawabanDetail || inspectSubmissionModal.tugas.isAutoGrading ? 'Kuis Soal Langsung' : 'Dokumen / Teks'}
                  </span>
                </div>
              </div>

              {/* SECTION A: LANGSUNG MENGERJAKAN SOAL (KUIS PILIHAN GANDA / AUTO-GRADING) */}
              {Array.isArray(inspectSubmissionModal.tugas.soalList) && inspectSubmissionModal.tugas.soalList.length > 0 && (
                <div className="p-4 bg-amber-50/50 border border-amber-200/80 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles size={14} className="text-amber-600" />
                      Rincian Pengerjaan Soal Kuis ({inspectSubmissionModal.tugas.soalList.length} Butir Soal)
                    </h4>
                    <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md">
                      Auto-Grading
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {inspectSubmissionModal.tugas.soalList.map((soal: any, sIdx: number) => {
                      const userAns = inspectSubmissionModal.submission?.jawabanDetail?.[soal.id || (sIdx + 1)];
                      const kunci = String(soal.kunci || '').toLowerCase();
                      const isAnswered = userAns !== undefined && userAns !== null && userAns !== '';
                      const isCorrect = isAnswered && String(userAns).toLowerCase() === kunci;

                      return (
                        <div 
                          key={soal.id || sIdx} 
                          className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                            !isAnswered ? 'bg-slate-50 border-slate-200' :
                            isCorrect ? 'bg-emerald-50/60 border-emerald-200' : 'bg-rose-50/60 border-rose-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2">
                              <span className={`w-5 h-5 rounded-md text-[10px] font-black flex items-center justify-center shrink-0 ${
                                isCorrect ? 'bg-emerald-600 text-white' : isAnswered ? 'bg-rose-600 text-white' : 'bg-slate-300 text-slate-700'
                              }`}>
                                {sIdx + 1}
                              </span>
                              <span className="font-bold text-slate-900">{soal.pertanyaan}</span>
                            </div>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                              !isAnswered ? 'bg-slate-200 text-slate-700' :
                              isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {!isAnswered ? 'Tidak Dijawab' : isCorrect ? 'Benar (+Poin)' : 'Salah'}
                            </span>
                          </div>

                          {/* Options display */}
                          {soal.opsi && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 pl-7">
                              {Object.entries(soal.opsi).map(([optKey, optVal]: [string, any]) => {
                                const isUserChoice = String(userAns).toLowerCase() === optKey.toLowerCase();
                                const isKeyChoice = kunci === optKey.toLowerCase();

                                return (
                                  <div 
                                    key={optKey}
                                    className={`p-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 ${
                                      isUserChoice && isKeyChoice ? 'bg-emerald-100 border-emerald-300 font-bold text-emerald-900' :
                                      isUserChoice && !isKeyChoice ? 'bg-rose-100 border-rose-300 font-bold text-rose-900' :
                                      isKeyChoice ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold' :
                                      'bg-white border-slate-200 text-slate-600'
                                    }`}
                                  >
                                    <span className="uppercase font-mono font-black">{optKey}.</span>
                                    <span className="truncate">{String(optVal)}</span>
                                    {isUserChoice && <span className="text-[9px] px-1 bg-white rounded font-bold ml-auto shrink-0">(Pilihan Siswa)</span>}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {soal.pembahasan && (
                            <p className="text-[10px] text-slate-500 italic pl-7 pt-0.5">
                              Pembahasan: {soal.pembahasan}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* SECTION B: BUKTI PENYELESAIAN TUGAS (FOTO, TULISAN & BERKAS) */}
              {(inspectSubmissionModal.submission?.fotoBuktiUrl || inspectSubmissionModal.submission?.textJawaban || inspectSubmissionModal.submission?.fileLink) && (
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <FileText size={14} className="text-indigo-600" />
                      Bukti Penyelesaian Tugas (Foto & Tulisan)
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        const student = inspectSubmissionModal.student;
                        const tugas = inspectSubmissionModal.tugas;
                        const sub = inspectSubmissionModal.submission;
                        const msg = `*BUKTI PENYELESAIAN TUGAS - WHATSAPP GROUP PDKT*\n` +
                          `-----------------------------------------\n` +
                          `• *Nama Siswa:* ${student.name}\n` +
                          `• *NISN / Kelas:* ${student.nisn || '-'} / ${formatClassLabel(student.class, true)}\n` +
                          `• *Mata Pelajaran:* ${tugas.mapel}\n` +
                          `• *Judul Tugas:* ${tugas.judul}\n` +
                          `• *Jadwal:* ${tugas.rentangJadwal || tugas.semester || '-'}\n` +
                          `• *Waktu Kumpul:* ${sub?.submittedAt || new Date().toLocaleString('id-ID')}\n` +
                          (sub?.textJawaban ? `• *Tulisan/Catatan:* ${sub.textJawaban}\n` : '') +
                          (sub?.fileLink ? `• *Link Dokumen:* ${sub.fileLink}\n` : '') +
                          (sub?.fotoBuktiUrl ? `• *Lampiran Foto Bukti:* Terlampir di sistem portal\n` : '') +
                          `-----------------------------------------\n` +
                          `_Telah diverifikasi oleh Guru Pengajar melalui Portal Akademik KTCT Tambora._`;
                        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
                      }}
                      className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                      title="Bagikan ringkasan bukti tugas ke WhatsApp Group PDKT"
                    >
                      <Share2 size={12} />
                      <span>Kirim ke WhatsApp Group PDKT</span>
                    </button>
                  </div>

                  {/* Foto Bukti Penyelesaian */}
                  {inspectSubmissionModal.submission?.fotoBuktiUrl && (
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
                        <Camera size={12} className="text-emerald-600" />
                        Foto Bukti Pengerjaan Tugas:
                      </span>
                      <div className="flex items-start gap-3 p-2 bg-white border border-slate-200 rounded-xl">
                        <img
                          src={inspectSubmissionModal.submission.fotoBuktiUrl}
                          alt="Foto Bukti Tugas"
                          className="w-24 h-24 object-cover rounded-lg border border-slate-200 cursor-pointer hover:opacity-90 transition shrink-0"
                          onClick={() => setPreviewPhotoModal({
                            url: inspectSubmissionModal.submission?.fotoBuktiUrl || '',
                            title: `${inspectSubmissionModal.student.name} - ${inspectSubmissionModal.tugas.judul}`
                          })}
                        />
                        <div className="space-y-1.5 text-xs py-1">
                          <p className="font-bold text-slate-800">Lampiran Foto Bukti Pengerjaan</p>
                          <p className="text-[11px] text-slate-500">Klik pada gambar untuk memperbesar foto bukti pengerjaan tugas siswa.</p>
                          <button
                            type="button"
                            onClick={() => setPreviewPhotoModal({
                              url: inspectSubmissionModal.submission?.fotoBuktiUrl || '',
                              title: `${inspectSubmissionModal.student.name} - ${inspectSubmissionModal.tugas.judul}`
                            })}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800"
                          >
                            <Eye size={12} />
                            <span>Perbesar Tampilan Foto</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {inspectSubmissionModal.submission?.textJawaban && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-slate-500 uppercase">Jawaban / Catatan Tertulis Siswa:</span>
                      <div className="p-3 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                        {inspectSubmissionModal.submission.textJawaban}
                      </div>
                    </div>
                  )}

                  {inspectSubmissionModal.submission?.fileLink && (
                    <div className="space-y-1">
                      <span className="text-[10px] font-bold text-slate-500 uppercase">Tautan Berkas Tugas:</span>
                      <div>
                        <a
                          href={inspectSubmissionModal.submission.fileLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition"
                        >
                          <BookOpen size={13} />
                          <span>Buka Dokumen / Link Tugas Siswa</span>
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* SECTION C: EDIT NILAI & MASUKAN GURU */}
              <div className="p-4 bg-rose-50/50 border border-rose-100 rounded-2xl space-y-3">
                <h4 className="text-xs font-black text-rose-950 uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-rose-600" />
                  Penyesuaian Nilai & Masukan Guru
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-700">Nilai Akhir (0-100)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      defaultValue={inspectSubmissionModal.submission?.nilai ?? ''}
                      id="modal-submission-nilai"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                      placeholder="0-100"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-bold text-slate-700">Catatan / Umpan Balik untuk Siswa</label>
                    <input
                      type="text"
                      defaultValue={inspectSubmissionModal.submission?.catatanGuru || ''}
                      id="modal-submission-catatan"
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
                      placeholder="Catatan hasil koreksi atau apresiasi guru..."
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const nilaiInput = document.getElementById('modal-submission-nilai') as HTMLInputElement;
                      const catatanInput = document.getElementById('modal-submission-catatan') as HTMLInputElement;
                      const parsedNilai = nilaiInput && nilaiInput.value !== '' ? Number(nilaiInput.value) : null;
                      const catatanVal = catatanInput ? catatanInput.value : '';

                      handleUpdateStudentSubmission(
                        inspectSubmissionModal.student.id,
                        (inspectSubmissionModal.submission?.status as any) || 'Sudah Mengumpulkan',
                        parsedNilai,
                        catatanVal
                      );
                      setInspectSubmissionModal(null);
                      setSyncToast(`Nilai siswa ${inspectSubmissionModal.student.name} berhasil diperbarui!`);
                    }}
                    className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Save size={13} />
                    <span>Simpan Perubahan Nilai</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setInspectSubmissionModal(null)}
                className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition cursor-pointer"
              >
                Tutup Lembar Jawaban
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK LINK PDF & FILE PICKER MODAL FOR SILABUS */}
      {quickLinkPdfModal && (() => {
        const targetKelas = String(quickLinkPdfModal.kelas || '').replace(/[A-Za-z]/g, '').trim();
        const targetMapel = (quickLinkPdfModal.mataPelajaran || '').trim().toLowerCase();
        
        let allDocs: any[] = [];
        try {
          const cached = localStorage.getItem('sista_cached_drive_modul_files');
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
              allDocs = sanitizeScannedDriveFiles(parsed);
            }
          }
          if (allDocs.length === 0) {
            allDocs = sanitizeScannedDriveFiles(generateCurriculumDriveCatalog(silabusRows));
          }
        } catch {
          allDocs = sanitizeScannedDriveFiles(generateCurriculumDriveCatalog(silabusRows));
        }

        const handleManualUrlChange = (newUrl: string) => {
          setQuickPdfUrl(newUrl);
          if (newUrl.trim()) {
            const { fileName } = deriveFileNameFromUrlAndItem(newUrl, quickLinkPdfModal, allDocs);
            setQuickPdfName(fileName);
          }
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in">
            <div className="bg-white rounded-3xl max-w-3xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 flex flex-col max-h-[92vh] space-y-4">
              
              {/* Header Modal */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                    <BookOpen size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span>Tautkan Link Berkas Modul</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[11px] font-bold">
                        Google Drive
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500">Salin dan tempelkan tautan berkas Google Drive untuk modul materi ini</p>
                  </div>
                </div>
                <button 
                  onClick={() => setQuickLinkPdfModal(null)}
                  className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition cursor-pointer"
                  title="Tutup dialog"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Rincian Silabus Target */}
              <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-2xl space-y-1 shrink-0">
                <div className="text-[11px] font-bold text-blue-900 uppercase">
                  {quickLinkPdfModal.mataPelajaran} • Kelas {quickLinkPdfModal.kelas} ({quickLinkPdfModal.semester})
                </div>
                <div className="text-sm font-black text-slate-900">
                  {quickLinkPdfModal.topikSubTugas}
                </div>
                <div className="text-xs text-slate-500 font-mono">
                  Kode: {quickLinkPdfModal.kodeSubTugas} | Modul {quickLinkPdfModal.modul}: {quickLinkPdfModal.temaModul}
                </div>
              </div>


                <div className="space-y-4 text-xs flex-1 min-h-0 overflow-y-auto">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <Link size={13} className="text-blue-600" />
                      <span>Link Berkas PDF Google Drive / URL Web</span>
                      <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="url"
                      placeholder="https://drive.google.com/file/d/... atau https://..."
                      value={quickPdfUrl}
                      onChange={(e) => handleManualUrlChange(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      autoFocus
                    />
                    <p className="text-[11px] text-slate-400">
                      Masukkan tautan berkas PDF yang dapat diakses publik atau diatur "Siapa saja yang memiliki tautan".
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">Nama Tampilan Berkas</label>
                    <input
                      type="text"
                      placeholder="Contoh: Modul_1_Bahasa_Indonesia_Kls4.pdf"
                      value={quickPdfName}
                      onChange={(e) => setQuickPdfName(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                    <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                      <span>💡 Format Standar Silabus otomatis terisi saat memilih berkas atau memasukkan URL.</span>
                      <button
                        type="button"
                        onClick={() => {
                          const { fileName } = deriveFileNameFromUrlAndItem('', quickLinkPdfModal, allDocs);
                          setQuickPdfName(fileName);
                        }}
                        className="text-blue-600 hover:text-blue-800 font-bold hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw size={10} /> Format Standar Silabus
                      </button>
                    </div>

                    {extractGoogleDriveFileId(quickPdfUrl) && (
                      <div className="p-2.5 bg-sky-50/70 border border-sky-200 rounded-xl mt-2">
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={renamePhysicalFileOnDrive}
                            onChange={(e) => setRenamePhysicalFileOnDrive(e.target.checked)}
                            className="rounded text-sky-600 focus:ring-sky-500 cursor-pointer mt-0.5"
                          />
                          <div>
                            <span className="text-xs font-bold text-sky-950 flex items-center gap-1.5">
                              <span>Ubah nama berkas fisik di Google Drive saat tombol "Simpan & Tautkan" diklik</span>
                              <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-full">
                                Default Aktif
                              </span>
                            </span>
                            <span className="text-[10px] text-sky-700 block mt-0.5">
                              Nama file fisik di Google Drive Anda akan langsung berganti sesuai nama di atas via DriveApp.setName().
                            </span>
                          </div>
                        </label>
                      </div>
                    )}
                  </div>
                </div>

              {/* Footer */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={() => setQuickLinkPdfModal(null)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!quickPdfUrl.trim()}
                  onClick={handleSaveQuickLinkPdf}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Save size={14} />
                  <span>Simpan & Tautkan ke Silabus</span>
                </button>
              </div>

            </div>
          </div>
        );
      })()}

      {/* MODAL: TAUTKAN BERKAS PDF SEKALIGUS KE BANYAK JUDUL SILABUS */}
      {showBulkLinkPdfModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Link2 size={20} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    Tautkan PDF Sekaligus Banyak
                  </h3>
                  <p className="text-xs text-slate-500">
                    Mentautkan 1 berkas ke <strong>{selectedSilabusKeys.length}</strong> judul silabus terpilih
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkLinkPdfModal(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Selected Items Preview */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl max-h-36 overflow-y-auto space-y-1">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-black uppercase text-slate-500 block">
                  Target Judul Silabus ({getSelectedSilabusItems().filter(item => !item.fileUrl && !item.FileUrl && !item.pdfUrl && !item.linkMateri).length} judul):
                </span>
                <span className="text-[10px] text-blue-600 font-bold">
                  Hanya yang belum ada PDF
                </span>
              </div>
              {getSelectedSilabusItems()
                .filter(item => !item.fileUrl && !item.FileUrl && !item.pdfUrl && !item.linkMateri)
                .slice(0, 6).map((item, idx) => (
                <div key={idx} className="text-xs text-slate-700 truncate font-medium flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span>
                  <span><strong>[{item.kelas} - {item.mataPelajaran}]</strong> {item.topikSubTugas || item.temaModul}</span>
                </div>
              ))}
              {getSelectedSilabusItems().filter(item => !item.fileUrl && !item.FileUrl && !item.pdfUrl && !item.linkMateri).length > 6 && (
                <div className="text-[11px] text-slate-400 italic pt-1">
                  ... dan {getSelectedSilabusItems().filter(item => !item.fileUrl && !item.FileUrl && !item.pdfUrl && !item.linkMateri).length - 6} judul silabus lainnya
                </div>
              )}
              {selectedSilabusKeys.length === 0 && (
                <div className="text-xs text-amber-800 space-y-1 py-1">
                  <p className="font-semibold">Belum ada judul yang dicentang. Pilih dari daftar yang belum ada PDF:</p>
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {silabusRows
                      .filter(r => !r.fileUrl && !r.FileUrl && !r.pdfUrl && !r.linkMateri)
                      .slice(0, 20).map((r, i) => {
                        const key = String(r.id || `${r.kodePaket || r.kodeSubTugas || 'row'}_${r.no}`);
                        return (
                          <label key={key} className="flex items-center gap-1.5 text-[11px] cursor-pointer hover:bg-slate-100 p-1 rounded">
                            <input
                              type="checkbox"
                              checked={selectedSilabusKeys.includes(key)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedSilabusKeys(prev => [...prev, key]);
                                else setSelectedSilabusKeys(prev => prev.filter(k => k !== key));
                              }}
                              className="rounded text-blue-600"
                            />
                            <span className="truncate">[{r.kelas} - {r.mataPelajaran}] {r.topikSubTugas || r.temaModul}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>

            {/* Source Selection Tab */}
            <div className="flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setBulkLinkPdfSource('URL')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                  bulkLinkPdfSource === 'URL' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Tautan / URL Web / Drive
              </button>
              <button
                type="button"
                onClick={() => setBulkLinkPdfSource('UPLOAD')}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition ${
                  bulkLinkPdfSource === 'UPLOAD' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Unggah Berkas PDF
              </button>
            </div>

            {bulkLinkPdfSource === 'URL' ? (
              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                  URL Berkas PDF / Google Drive <span className="text-rose-500">*</span>
                </label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/file/d/... atau URL PDF materi"
                  value={bulkLinkPdfUrl}
                  onChange={(e) => setBulkLinkPdfUrl(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
            ) : (
              <div className="space-y-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                    Pilih File PDF dari Komputer / Perangkat <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      setBulkLinkPdfUploadFile(file);
                      if (file && !bulkLinkPdfName) {
                        setBulkLinkPdfName(file.name);
                      }
                    }}
                    className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                  />
                </div>
                {bulkLinkPdfUploadFile && (
                  <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 font-semibold flex items-center gap-2">
                    <FileText size={14} className="text-blue-600" />
                    <span className="truncate">{bulkLinkPdfUploadFile.name} ({(bulkLinkPdfUploadFile.size / 1024 / 1024).toFixed(2)} MB)</span>
                  </div>
                )}
              </div>
            )}

            {/* Nama Berkas & Opsi Google Drive Rename */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-black text-slate-700 uppercase tracking-wider">
                  Nama Berkas (kodeMapel-noModul-temaModul)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const stdName = getStandardBulkPdfName();
                    setBulkLinkPdfName(stdName);
                  }}
                  className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles size={11} />
                  <span>⚡ Reset Format Otomatis</span>
                </button>
              </div>
              <input
                type="text"
                placeholder="Contoh: C12-BING-11-With My Pleasure.pdf"
                value={bulkLinkPdfName}
                onChange={(e) => setBulkLinkPdfName(e.target.value)}
                className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              <label className="flex items-center gap-2 text-xs text-slate-800 font-bold cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={bulkLinkPdfRenameDrive}
                  onChange={(e) => setBulkLinkPdfRenameDrive(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                />
                <span>✓ Otomatis ganti nama berkas fisik di Google Drive sesuai format</span>
              </label>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowBulkLinkPdfModal(false)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isProcessingBulkPdfLink}
                onClick={handleExecuteBulkLinkPdf}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
              >
                <Save size={14} />
                <span>{isProcessingBulkPdfLink ? 'Memproses...' : `Tautkan ke (${selectedSilabusKeys.length}) Judul`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: BUATKAN TUGAS SEKALIGUS (SERENTAK TERHUBUNG KE PORTAL SISWA & JADWAL SEMESTER) */}
      {showBulkAssignModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-5 my-8">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 shadow-xs">
                  <Send size={24} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Buatkan Tugas Sekaligus ke Portal Siswa</h3>
                  <p className="text-xs text-slate-500">
                    Otomatis terhubung ke daftar tugas KBM dan portal siswa masing-masing kelas terpilih.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkAssignModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100 transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Aturan Jadwal Semester */}
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-black text-emerald-950">
                <Calendar size={15} className="text-emerald-700" />
                <span>Standarisasi Waktu & Jadwal Tugas Semester</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 bg-white/80 border border-emerald-200 rounded-xl space-y-1">
                  <span className="font-bold text-emerald-900 flex items-center gap-1">
                    <CheckCircle2 size={12} className="text-emerald-600" />
                    Semester Ganjil
                  </span>
                  <p className="text-slate-600">Juli s/d Desember 2026</p>
                  <p className="text-slate-500 font-mono text-[10px]">Mulai: 15 Juli 2026 • Tenggat: 20 Des 2026</p>
                </div>
                <div className="p-2.5 bg-white/80 border border-emerald-200 rounded-xl space-y-1">
                  <span className="font-bold text-emerald-900 flex items-center gap-1">
                    <CheckCircle2 size={12} className="text-emerald-600" />
                    Semester Genap
                  </span>
                  <p className="text-slate-600">Januari s/d Juni 2027</p>
                  <p className="text-slate-500 font-mono text-[10px]">Mulai: 5 Jan 2027 • Tenggat: 20 Jun 2027</p>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <label className="text-xs font-bold text-emerald-900 shrink-0">Opsi Penentuan Semester:</label>
                <select
                  value={bulkAssignSemesterOverride}
                  onChange={(e: any) => setBulkAssignSemesterOverride(e.target.value)}
                  className="w-full text-xs font-semibold p-2 bg-white border border-emerald-200 rounded-xl text-slate-800 outline-hidden"
                >
                  <option value="AUTO">Otomatis deteksi dari kolom Semester di Silabus</option>
                  <option value="GANJIL">Paksa semua ke Semester Ganjil (Juli - Desember)</option>
                  <option value="GENAP">Paksa semua ke Semester Genap (Januari - Juni)</option>
                </select>
              </div>
            </div>

            {/* Pengaturan Penugasan */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5 text-xs">
              <span className="font-black text-slate-800 block uppercase tracking-wider text-[10px]">
                Opsi Distribusi & Validasi Kelas
              </span>
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkAssignAllRombels}
                  onChange={(e) => setBulkAssignAllRombels(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                />
                <span className="font-medium">
                  Distribusikan ke semua kelas paralel (Contoh: Kelas 4 otomatis ditugaskan ke 4A dan 4B)
                </span>
              </label>
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkAssignSkipExisting}
                  onChange={(e) => setBulkAssignSkipExisting(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
                />
                <span className="font-medium">
                  Lewati jika judul tugas sudah pernah diterbitkan di kelas yang sama
                </span>
              </label>
            </div>

            {/* Bukti Penyelesaian & WhatsApp Info */}
            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-2xl text-xs space-y-1 text-amber-950">
              <span className="font-bold flex items-center gap-1">
                <Share2 size={13} className="text-amber-700" />
                Bukti Penyelesaian Tugas Siswa (WhatsApp Group PDKT)
              </span>
              <p className="text-[11px] text-amber-900 leading-relaxed">
                Tugas yang dibuatkan sudah dilengkapi dengan modul kuis interaktif 20 butir PG auto-grading serta form pengumpulan bukti penyelesaian tugas (berupa Foto dan Tulisan) yang langsung tersambung dan dapat dikirimkan ke WhatsApp Group PDKT.
              </p>
            </div>

            {/* Daftar Silabus Terpilih */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>Daftar {selectedSilabusKeys.length} Judul Silabus Terpilih:</span>
                <span className="text-[11px] text-slate-400 font-mono">Paket A, B, C</span>
              </div>
              <div className="max-h-40 overflow-y-auto p-3 bg-slate-50 border border-slate-200 rounded-2xl space-y-1.5 divide-y divide-slate-100">
                {getSelectedSilabusItems().map((item, idx) => {
                  const schedule = getSemesterSchedule(item.semester, bulkAssignSemesterOverride);
                  return (
                    <div key={idx} className="pt-1.5 first:pt-0 text-xs flex items-center justify-between gap-2">
                      <div className="truncate font-medium text-slate-800">
                        <strong className="text-emerald-700">[{item.kelas} - {item.mataPelajaran}]</strong> {item.topikSubTugas || item.temaModul}
                      </div>
                      <span className="text-[10px] font-bold text-slate-500 shrink-0 bg-white px-2 py-0.5 rounded border border-slate-200">
                        {schedule.semesterLabel} ({schedule.bulanMulai}-{schedule.bulanSelesai})
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowBulkAssignModal(false)}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isProcessingBulkAssign}
                onClick={handleExecuteBulkAssignTasks}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 shadow-md shadow-emerald-200 active:scale-95 cursor-pointer"
              >
                <Send size={14} />
                <span>
                  {isProcessingBulkAssign ? 'Menerbitkan Tugas...' : `Terbitkan ${selectedSilabusKeys.length} Tugas Sekarang`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX PREVIEW FOTO BUKTI */}
      {previewPhotoModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 rounded-3xl max-w-2xl w-full p-4 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-white px-2">
              <div className="text-xs font-bold truncate">
                <span>Foto Bukti: </span>
                <span className="text-slate-300 font-normal">{previewPhotoModal.title}</span>
              </div>
              <button
                onClick={() => setPreviewPhotoModal(null)}
                className="p-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="max-h-[70vh] flex items-center justify-center overflow-hidden rounded-2xl bg-black">
              <img
                src={previewPhotoModal.url}
                alt={previewPhotoModal.title}
                className="max-h-[70vh] w-auto object-contain rounded-xl"
              />
            </div>
            <div className="flex items-center justify-between px-2 pt-1 text-xs">
              <a
                href={previewPhotoModal.url}
                download="bukti_tugas.jpg"
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-400 hover:text-indigo-300 font-bold flex items-center gap-1"
              >
                <Download size={13} />
                <span>Unduh Foto Bukti</span>
              </a>
              <button
                onClick={() => setPreviewPhotoModal(null)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SIMULASI PENGERJAAN TUGAS MODAL (PLAYER) */}
      {showSimulasiModal && simulasiModalConfig && (
        <SimulasiPengerjaanTugasModal
          isOpen={showSimulasiModal}
          onClose={() => setShowSimulasiModal(false)}
          examTitle={simulasiModalConfig.examTitle}
          examId={simulasiModalConfig.examId}
          kelas={simulasiModalConfig.kelas}
          durasiMenit={simulasiModalConfig.durasiMenit}
          questions={simulasiModalConfig.questions}
          student={{
            name: simulasiStudentName,
            nisn: simulasiStudentNisn,
            class: simulasiModalConfig.kelas
          }}
          enableAntiCheat={simulasiAntiCheat}
        />
      )}

      {/* FORMAT SPREADSHEET (15 KOLOM) MODAL */}
      {showSpreadsheetFormatModal && (
        <FormatSpreadsheetModal
          isOpen={showSpreadsheetFormatModal}
          onClose={() => setShowSpreadsheetFormatModal(false)}
        />
      )}

      {/* End of Page */}
    </div>
  );
}
