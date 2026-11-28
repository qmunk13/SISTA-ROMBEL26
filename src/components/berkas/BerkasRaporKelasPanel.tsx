import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Student } from '../../types';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { fetchFromGAS, uploadFileToGAS } from '../../lib/api';
import { GOOGLE_DRIVE_FOLDERS, DEFAULT_APP_CONFIG } from '../../data/config';
import { exportToExcel } from '../../lib/excel';
import CustomDropdown from '../common/CustomDropdown';
import TablePagination from '../common/TablePagination';
import {
  cn,
  matchClass,
  getAllClasses,
  formatClassLabel,
  STANDARD_CLASSES,
  getGoogleDriveDirectImageUrl
} from '../../lib/utils';
import {
  RAPOR_JENIS_OPTIONS,
  RAPOR_SEMESTER_OPTIONS,
  NormalizedBerkasRapor,
  normalizeBerkasRaporRow,
  doesBerkasRaporMatchStudent,
  getStudentBerkasRaporList,
  matchStudentFromRaporFilename,
  getStudentDocValue
} from '../../lib/berkasRules';
import {
  BookOpen,
  CloudUpload,
  CheckCircle2,
  AlertCircle,
  Search,
  X,
  Eye,
  ExternalLink,
  Trash2,
  RefreshCw,
  FileText,
  Download,
  Zap,
  History,
  Link2,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Calendar
} from 'lucide-react';
import Swal from 'sweetalert2';

interface BerkasRaporKelasPanelProps {
  students: Student[];
  onPreviewDoc: (preview: { title: string; url: string; studentName: string }) => void;
  onOpenStudentVault?: (student: Student) => void;
}

interface BatchRaporDraftItem {
  id: string;
  file: File;
  targetStudentId: string;
  confidence: 'id' | 'name-exact' | 'name-partial' | 'none';
  customTitle: string;
  previewUrl?: string;
}

function formatBytesShort(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function BerkasRaporKelasPanel({
  students,
  onPreviewDoc,
  onOpenStudentVault
}: BerkasRaporKelasPanelProps) {
  const { settings, updateStudent, setLastSyncedAt } = useStore();

  const availableClasses = useMemo(() => {
    return Array.from(new Set([...getAllClasses(students), ...STANDARD_CLASSES])).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [students]);

  const firstPopulatedClass = useMemo(() => {
    const counts = new Map<string, number>();
    students.forEach(s => {
      const c = String(s.class || '').trim();
      if (c && c !== '-') counts.set(c, (counts.get(c) || 0) + 1);
    });
    const first = availableClasses.find(c => (counts.get(c) || 0) > 0);
    return first || availableClasses[0] || '';
  }, [students, availableClasses]);

  const [selectedClass, setSelectedClass] = useState<string>(firstPopulatedClass);
  const [selectedTahunPelajaran, setSelectedTahunPelajaran] = useState<string>(
    settings?.tahunPelajaran || '2026/2027'
  );
  const [selectedSemester, setSelectedSemester] = useState<'Ganjil' | 'Genap'>(
    String(settings?.semester || '').toLowerCase().includes('genap') ? 'Genap' : 'Ganjil'
  );
  const [selectedJenisRapor, setSelectedJenisRapor] = useState<string>(RAPOR_JENIS_OPTIONS[0]);
  const [filterJenisView, setFilterJenisView] = useState<string>('ALL');
  const [filterUploadStatus, setFilterUploadStatus] = useState<'all' | 'uploaded' | 'missing'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [syncRaporToSiswaColumn, setSyncRaporToSiswaColumn] = useState(true);

  const [berkasRaporRows, setBerkasRaporRows] = useState<NormalizedBerkasRapor[]>(() => {
    const raw = (db.get('berkas_rapor') as any[]) || [];
    return raw.map((r, i) => normalizeBerkasRaporRow(r, i)).filter(Boolean) as NormalizedBerkasRapor[];
  });
  const [isLoadingRemote, setIsLoadingRemote] = useState(false);

  const [uploadingStudentIds, setUploadingStudentIds] = useState<
    Record<string, { stage: 'compressing' | 'uploading'; fileName: string }>
  >({});
  const [dragOverStudentId, setDragOverStudentId] = useState<string | null>(null);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});
  const [manualLinkStudentId, setManualLinkStudentId] = useState<string | null>(null);
  const [manualLinkUrl, setManualLinkUrl] = useState('');

  // Batch upload queue
  const [batchQueue, setBatchQueue] = useState<BatchRaporDraftItem[]>([]);
  const [isBatchDragOver, setIsBatchDragOver] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [inlineToast, setInlineToast] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const isMountedRef = useRef(true);
  const toastTimerRef = useRef<number | null>(null);
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const rowFileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!selectedClass && firstPopulatedClass) {
      setSelectedClass(firstPopulatedClass);
    }
  }, [selectedClass, firstPopulatedClass]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedClass, selectedTahunPelajaran, selectedSemester, filterJenisView, filterUploadStatus, searchTerm]);

  const reloadLocalRows = useCallback(() => {
    const raw = (db.get('berkas_rapor') as any[]) || [];
    const normalized = raw.map((r, i) => normalizeBerkasRaporRow(r, i)).filter(Boolean) as NormalizedBerkasRapor[];
    if (isMountedRef.current) setBerkasRaporRows(normalized);
  }, []);

  const hydrateFromRemote = useCallback(async (force = false) => {
    try {
      setIsLoadingRemote(true);
      const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
      const scriptUrl = (settings?.scriptUrl || (settings as any)?.gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
      const params = new URLSearchParams();
      if (spreadsheetId) params.set('spreadsheetId', spreadsheetId);
      if (scriptUrl) params.set('scriptUrl', scriptUrl);
      if (force) params.set('force', 'true');

      const resp = await fetch(`/api/sheet-data/BERKAS_RAPOR?${params.toString()}`);
      if (!resp.ok || !isMountedRef.current) return;
      const json = await resp.json();
      const rows = Array.isArray(json?.data) ? json.data : null;
      if (!rows || !isMountedRef.current) return;
      db.set('berkas_rapor', rows, { skipPush: true });
      reloadLocalRows();
    } catch {
      // Ignore silent fetch errors when offline
    } finally {
      if (isMountedRef.current) setIsLoadingRemote(false);
    }
  }, [settings?.spreadsheetId, settings?.scriptUrl, reloadLocalRows]);

  useEffect(() => {
    isMountedRef.current = true;
    void hydrateFromRemote(false);
    const onDbUpdate = (e: any) => {
      if (!e?.detail?.key || e.detail.key === 'berkas_rapor') {
        reloadLocalRows();
      }
    };
    window.addEventListener('erp-db-updated', onDbUpdate);
    return () => {
      isMountedRef.current = false;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      window.removeEventListener('erp-db-updated', onDbUpdate);
    };
  }, [hydrateFromRemote, reloadLocalRows]);

  const showToast = useCallback((type: 'success' | 'info' | 'error', text: string) => {
    if (!isMountedRef.current) return;
    setInlineToast({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setInlineToast(null);
    }, 5000);
  }, []);

  // Academic years options
  const availableTahunPelajaran = useMemo(() => {
    const yearsSet = new Set<string>([
      settings?.tahunPelajaran || '2026/2027',
      '2027/2028',
      '2026/2027',
      '2025/2026',
      '2024/2025',
      '2023/2024'
    ]);
    const academicRows = (db.get('academic_years') as any[]) || [];
    academicRows.forEach((ay: any) => {
      const lbl = String(ay.TahunPelajaran || ay.tahunAjaran || ay.name || '').trim();
      if (lbl) yearsSet.add(lbl);
    });
    berkasRaporRows.forEach(r => {
      if (r.TahunPelajaran) yearsSet.add(r.TahunPelajaran);
    });
    return Array.from(yearsSet).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  }, [settings?.tahunPelajaran, berkasRaporRows]);

  // Students inside currently chosen Class (or all if 'ALL')
  const classStudents = useMemo(() => {
    return students
      .filter(s => {
        if (selectedClass && selectedClass !== 'ALL') {
          return matchClass(s.class, selectedClass);
        }
        return true;
      })
      .sort((a, b) => {
        const cmpClass = String(a.class || '').localeCompare(String(b.class || ''), undefined, { numeric: true });
        if (cmpClass !== 0) return cmpClass;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
  }, [students, selectedClass]);

  const buildRowTermMatches = useCallback((student: Student) => {
    const allStudentRapors = getStudentBerkasRaporList(berkasRaporRows, student);
    const currentTermRapors = allStudentRapors.filter(r => {
      const sameTp = !selectedTahunPelajaran || r.TahunPelajaran === selectedTahunPelajaran;
      const sameSem = !selectedSemester || r.Semester.toLowerCase() === selectedSemester.toLowerCase();
      const sameClass = !selectedClass || selectedClass === 'ALL' || !r.Kelas || matchClass(r.Kelas, selectedClass);
      const sameJenis = filterJenisView === 'ALL' || r.JenisRapor === filterJenisView;
      return sameTp && sameSem && sameClass && sameJenis;
    });
    const otherRapors = allStudentRapors.filter(r => !currentTermRapors.some(c => c.id === r.id));
    return { allStudentRapors, currentTermRapors, otherRapors };
  }, [berkasRaporRows, selectedTahunPelajaran, selectedSemester, selectedClass, filterJenisView]);

  const classStats = useMemo(() => {
    let uploadedStudents = 0;
    let totalFilesInTerm = 0;
    classStudents.forEach(s => {
      const { currentTermRapors } = buildRowTermMatches(s);
      if (currentTermRapors.length > 0) uploadedStudents++;
      totalFilesInTerm += currentTermRapors.length;
    });
    const total = classStudents.length;
    const missing = Math.max(0, total - uploadedStudents);
    const percent = total > 0 ? Math.round((uploadedStudents / total) * 100) : 0;
    return { total, uploadedStudents, missing, percent, totalFilesInTerm };
  }, [classStudents, buildRowTermMatches]);

  const filteredClassStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return classStudents.filter(s => {
      if (q) {
        const matchesQ =
          String(s.name || '').toLowerCase().includes(q) ||
          String(s.nopdkt || s.nis || '').toLowerCase().includes(q) ||
          String(s.nisn || '').toLowerCase().includes(q);
        if (!matchesQ) return false;
      }
      if (filterUploadStatus !== 'all') {
        const { currentTermRapors } = buildRowTermMatches(s);
        if (filterUploadStatus === 'uploaded' && currentTermRapors.length === 0) return false;
        if (filterUploadStatus === 'missing' && currentTermRapors.length > 0) return false;
      }
      return true;
    });
  }, [classStudents, searchTerm, filterUploadStatus, buildRowTermMatches]);

  const totalPages = Math.ceil(filteredClassStudents.length / pageSize) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStudents = useMemo(() => {
    return filteredClassStudents.slice((safePage - 1) * pageSize, safePage * pageSize);
  }, [filteredClassStudents, safePage, pageSize]);

  // Save a BerkasRapor record to local DB & Google Sheet BERKAS_RAPOR
  const persistBerkasRaporRow = useCallback(async (
    student: Student,
    fileUrl: string,
    docTitle: string,
    fileType: string,
    notes = ''
  ): Promise<boolean> => {
    const nopdkt = String(student.NoPDKT || student.nopdkt || student.nis || student.id || '').trim();
    const nisn = String(student.NISN || student.nisn || '').trim();
    const targetKelas = selectedClass && selectedClass !== 'ALL' ? selectedClass : (student.class || '');
    const nowIso = new Date().toISOString();
    const berkasRaporId = `BR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const rowPayload: NormalizedBerkasRapor = {
      id: berkasRaporId,
      BerkasRaporID: berkasRaporId,
      NoPDKT: nopdkt,
      NISN: nisn,
      NamaSiswa: student.name || '',
      Kelas: targetKelas,
      TahunPelajaran: selectedTahunPelajaran,
      Semester: selectedSemester,
      JenisRapor: selectedJenisRapor,
      NamaDokumen: docTitle,
      FileUrl: fileUrl,
      TipeFile: fileType,
      Catatan: notes,
      TanggalUpload: new Date().toLocaleDateString('id-ID'),
      DiunggahOleh: 'Admin',
      CreatedAt: nowIso,
      UpdatedAt: nowIso
    };

    try {
      const existingRaw = (db.get('berkas_rapor') as any[]) || [];
      db.set('berkas_rapor', [rowPayload, ...existingRaw], { skipPush: true });
      reloadLocalRows();
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'berkas_rapor', skipPush: true } }));
    } catch {}

    // Opsional sinkron ke kolom utama SISWA.Rapor jika masih kosong
    const activeScriptUrl = (settings?.scriptUrl || (settings as any)?.gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
    const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;

    if (syncRaporToSiswaColumn && !getStudentDocValue(student, 'raporUrl')) {
      updateStudent(student.id, { raporUrl: fileUrl, Rapor: fileUrl, updatedAt: nowIso }, { skipPush: true });
      if (activeScriptUrl && (nopdkt || nisn)) {
        void fetchFromGAS(activeScriptUrl, {
          action: 'UPDATE',
          table: 'SISWA',
          sheetName: 'SISWA',
          idKey: nopdkt ? 'NoPDKT' : 'NISN',
          idValue: nopdkt || nisn,
          recordData: { Rapor: fileUrl },
          spreadsheetId
        }).catch(() => {});
      }
    }

    if (!activeScriptUrl) return true;

    try {
      const res = await fetchFromGAS(activeScriptUrl, {
        action: 'CREATE',
        table: 'BERKAS_RAPOR',
        sheetName: 'BERKAS_RAPOR',
        recordData: rowPayload,
        spreadsheetId
      }).catch(() => null);

      if (res && res.success) {
        setLastSyncedAt(new Date().toLocaleTimeString('id-ID'));
        fetch(`/api/sheet-data/BERKAS_RAPOR?force=true&spreadsheetId=${encodeURIComponent(spreadsheetId)}&scriptUrl=${encodeURIComponent(activeScriptUrl)}`).catch(() => {});
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [selectedClass, selectedTahunPelajaran, selectedSemester, selectedJenisRapor, syncRaporToSiswaColumn, settings, updateStudent, setLastSyncedAt, reloadLocalRows]);

  // Upload a single file for a student
  const uploadRaporForStudent = useCallback(async (
    student: Student,
    file: File,
    customTitle?: string
  ): Promise<boolean> => {
    const activeScriptUrl = (settings?.scriptUrl || (settings as any)?.gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
    if (!activeScriptUrl) {
      showToast('error', 'URL Google Apps Script belum dikonfigurasi pada menu Pengaturan.');
      return false;
    }

    const nopdkt = String(student.NoPDKT || student.nopdkt || student.nis || student.id || '').trim();
    const targetKelas = selectedClass && selectedClass !== 'ALL' ? selectedClass : (student.class || 'Umum');
    const cleanName = (student.name || 'Siswa').trim().replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_');
    const fileExt = file.name.includes('.') ? file.name.split('.').pop() : 'pdf';
    const shortJenis = selectedJenisRapor.split('/')[0].trim().replace(/[^a-zA-Z0-9]/g, '_');
    const tpSafe = selectedTahunPelajaran.replace(/\//g, '-');
    const customFilename = `${nopdkt ? `[${nopdkt}]_` : ''}RAPOR_${formatClassLabel(targetKelas, true).replace(/\s+/g, '')}_${tpSafe}_${selectedSemester}_${shortJenis}_${cleanName}.${fileExt}`;
    const targetFolderId = settings?.folderRaporId || GOOGLE_DRIVE_FOLDERS.F12_RAPOR_DAN_LEGER_NILAI;
    const subFolder = `Rapor ${tpSafe} (${selectedSemester})/${formatClassLabel(targetKelas, true)}`;

    setUploadingStudentIds(prev => ({
      ...prev,
      [student.id]: { stage: 'compressing', fileName: file.name }
    }));

    try {
      const res = await uploadFileToGAS(
        activeScriptUrl,
        file,
        targetFolderId,
        customFilename,
        {
          studentId: student.id,
          nopdkt,
          studentName: student.name,
          studentClass: targetKelas,
          subFolder,
          nisn: student.nisn,
          docKey: 'berkas_rapor',
          modul: 'BERKAS_RAPOR',
          kategori: `${selectedJenisRapor} (${selectedTahunPelajaran} - ${selectedSemester})`,
          uploadedBy: 'Admin'
        },
        {
          maxDim: 1400,
          quality: 0.78,
          onStageChange: (stage) => {
            if (!isMountedRef.current) return;
            setUploadingStudentIds(prev =>
              prev[student.id] ? { ...prev, [student.id]: { ...prev[student.id], stage } } : prev
            );
          }
        }
      );

      const fileUrl = res?.directUrl || res?.url || (typeof res === 'string' ? res : '');
      if (!fileUrl) {
        throw new Error('Tidak menerima tautan berkas dari Google Drive.');
      }

      const defaultTitle = customTitle?.trim() || `Rapor ${selectedJenisRapor} - ${formatClassLabel(targetKelas, true)} (${selectedSemester} ${selectedTahunPelajaran})`;
      const synced = await persistBerkasRaporRow(student, fileUrl, defaultTitle, file.type || 'application/pdf');
      showToast(
        synced ? 'success' : 'info',
        synced
          ? `Rapor ${student.name} tersimpan ke Google Drive & Sheet BERKAS_RAPOR.`
          : `Rapor ${student.name} masuk Drive, sinkronisasi Sheet akan diulang di latar belakang.`
      );
      return true;
    } catch (err: any) {
      showToast('error', `Gagal upload rapor ${student.name}: ${err?.message || 'Kendala koneksi'}`);
      return false;
    } finally {
      if (isMountedRef.current) {
        setUploadingStudentIds(prev => {
          const next = { ...prev };
          delete next[student.id];
          return next;
        });
      }
    }
  }, [settings, selectedClass, selectedTahunPelajaran, selectedSemester, selectedJenisRapor, persistBerkasRaporRow, showToast]);

  // Delete rapor record from Sheet BERKAS_RAPOR
  const handleDeleteRaporRow = async (item: NormalizedBerkasRapor) => {
    const confirm = await Swal.fire({
      title: 'Hapus Berkas Rapor?',
      text: `Hapus "${item.NamaDokumen}" (${item.NamaSiswa}) dari arsip BERKAS_RAPOR?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    });
    if (!confirm.isConfirmed) return;

    try {
      const existingRaw = (db.get('berkas_rapor') as any[]) || [];
      db.set(
        'berkas_rapor',
        existingRaw.filter(r => String(r.BerkasRaporID || r.id || '') !== item.BerkasRaporID),
        { skipPush: true }
      );
      reloadLocalRows();
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'berkas_rapor', skipPush: true } }));
    } catch {}

    const activeScriptUrl = (settings?.scriptUrl || (settings as any)?.gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
    const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
    if (activeScriptUrl) {
      await fetchFromGAS(activeScriptUrl, {
        action: 'DELETE',
        table: 'BERKAS_RAPOR',
        sheetName: 'BERKAS_RAPOR',
        idKey: 'BerkasRaporID',
        idValue: item.BerkasRaporID,
        spreadsheetId
      }).catch(() => null);
      fetch(`/api/sheet-data/BERKAS_RAPOR?force=true&spreadsheetId=${encodeURIComponent(spreadsheetId)}&scriptUrl=${encodeURIComponent(activeScriptUrl)}`).catch(() => {});
    }
    showToast('info', `Berkas rapor "${item.NamaDokumen}" dihapus.`);
  };

  // Manual Drive Link save for a single student row
  const handleSaveManualLinkForStudent = async (student: Student) => {
    const url = manualLinkUrl.trim();
    if (!url) {
      showToast('error', 'Masukkan link Google Drive terlebih dahulu.');
      return;
    }
    const targetKelas = selectedClass && selectedClass !== 'ALL' ? selectedClass : (student.class || '');
    const title = `Rapor ${selectedJenisRapor} - ${formatClassLabel(targetKelas, true)} (${selectedSemester} ${selectedTahunPelajaran})`;
    await persistBerkasRaporRow(student, url, title, 'link');
    setManualLinkStudentId(null);
    setManualLinkUrl('');
    showToast('success', `Link rapor ${student.name} disimpan ke Sheet BERKAS_RAPOR.`);
  };

  // Queue batch files for selected class with smart filename->student matching
  const enqueueBatchRaporFiles = useCallback((files: FileList | File[]) => {
    const arr = Array.from(files).filter(f =>
      f.type === 'application/pdf' || f.type.startsWith('image/') || /\.(pdf|png|jpe?g|webp)$/i.test(f.name)
    );
    if (arr.length === 0) {
      showToast('error', 'Hanya file PDF atau gambar (JPG/PNG/WEBP) yang didukung.');
      return;
    }

    const pool = classStudents.length > 0 ? classStudents : students;
    const drafts: BatchRaporDraftItem[] = arr.map((file, idx) => {
      let match = matchStudentFromRaporFilename(file.name, pool);
      if (!match.student && pool !== students) {
        match = matchStudentFromRaporFilename(file.name, students);
      }
      const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
      const targetKelas = match.student?.class || (selectedClass !== 'ALL' ? selectedClass : '');
      return {
        id: `brq_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        targetStudentId: match.student?.id || '',
        confidence: match.confidence,
        customTitle: `Rapor ${selectedJenisRapor} - ${formatClassLabel(targetKelas, true)} (${selectedSemester} ${selectedTahunPelajaran})`,
        previewUrl: isImg ? URL.createObjectURL(file) : undefined
      };
    });

    const matchedCount = drafts.filter(d => d.targetStudentId).length;
    setBatchQueue(prev => [...prev, ...drafts]);
    showToast(
      matchedCount === drafts.length ? 'success' : 'info',
      `${drafts.length} file rapor ditambahkan: ${matchedCount} otomatis cocok dengan siswa${matchedCount < drafts.length ? `, ${drafts.length - matchedCount} perlu dipilih siswanya` : ''}.`
    );
  }, [classStudents, students, selectedClass, selectedJenisRapor, selectedSemester, selectedTahunPelajaran, showToast]);

  const handleRunBatchRaporUpload = async () => {
    if (batchQueue.length === 0 || isBatchRunning) return;
    const unassigned = batchQueue.filter(q => !q.targetStudentId).length;
    if (unassigned > 0) {
      showToast('error', `Masih ada ${unassigned} file yang belum dipasangkan dengan nama siswa.`);
      return;
    }

    setIsBatchRunning(true);
    const items = [...batchQueue];
    let cursor = 0;
    let okCount = 0;
    const failed: BatchRaporDraftItem[] = [];

    const worker = async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        const item = items[idx];
        const targetStudent = students.find(s => s.id === item.targetStudentId);
        if (!targetStudent) {
          failed.push(item);
          continue;
        }
        const ok = await uploadRaporForStudent(targetStudent, item.file, item.customTitle);
        if (ok) {
          okCount++;
          if (item.previewUrl) {
            try { URL.revokeObjectURL(item.previewUrl); } catch {}
          }
          if (isMountedRef.current) {
            setBatchQueue(prev => prev.filter(q => q.id !== item.id));
          }
        } else {
          failed.push(item);
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => worker()));
      if (isMountedRef.current) {
        setBatchQueue(failed);
        showToast(
          failed.length === 0 ? 'success' : 'error',
          failed.length === 0
            ? `Selesai! ${okCount} file rapor se-kelas berhasil diunggah paralel ke Drive & BERKAS_RAPOR.`
            : `${okCount} rapor berhasil, ${failed.length} gagal — silakan coba ulang.`
        );
      }
    } finally {
      if (isMountedRef.current) setIsBatchRunning(false);
    }
  };

  const handleExportRaporRecap = () => {
    const rows = filteredClassStudents.map((s, idx) => {
      const { currentTermRapors, allStudentRapors } = buildRowTermMatches(s);
      return {
        'No': idx + 1,
        'No. PDKT / NIS': s.nopdkt || s.nis || '-',
        'NISN': s.nisn || '-',
        'Nama Siswa': s.name,
        'Kelas': s.class || '-',
        'Tahun Pelajaran': selectedTahunPelajaran,
        'Semester': selectedSemester,
        'Status Rapor Periode Ini': currentTermRapors.length > 0 ? 'SUDAH DIUNGGAH' : 'BELUM ADA',
        'Jumlah File Periode Ini': currentTermRapors.length,
        'Link Rapor Terbaru': currentTermRapors[0]?.FileUrl || '-',
        'Jenis Rapor': currentTermRapors[0]?.JenisRapor || '-',
        'Tanggal Upload': currentTermRapors[0]?.TanggalUpload || '-',
        'Total Riwayat Rapor (Semua Kelas)': allStudentRapors.length
      };
    });
    const classLabel = selectedClass === 'ALL' ? 'Semua_Rombel' : formatClassLabel(selectedClass, true).replace(/\s+/g, '_');
    exportToExcel(
      rows,
      `Rekap_Berkas_Rapor_${classLabel}_${selectedTahunPelajaran.replace(/\//g, '-')}_${selectedSemester}.xlsx`,
      'Berkas Rapor'
    );
  };

  const dropdownStudentOptions = useMemo(() => {
    const priorityIds = new Set(classStudents.map(s => s.id));
    const ordered = [
      ...classStudents,
      ...students.filter(s => !priorityIds.has(s.id))
    ];
    return ordered;
  }, [classStudents, students]);

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* 1. CONTROL BAR: PILIH KELAS, TAHUN PELAJARAN, SEMESTER, JENIS RAPOR */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 to-sky-600 text-white flex items-center justify-center flex-shrink-0 shadow-sm">
              <BookOpen size={21} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-slate-900">
                  Arsip Berkas Rapor per Kelas &amp; Semester
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black">
                  Sheet BERKAS_RAPOR
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Simpan scan/PDF rapor tiap kelas, tiap semester, &amp; tiap tahun pelajaran tanpa menimpa rapor semester sebelumnya.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void hydrateFromRemote(true)}
              disabled={isLoadingRemote}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={13} className={isLoadingRemote ? 'animate-spin' : ''} />
              <span>Segarkan Data</span>
            </button>
            <button
              type="button"
              onClick={handleExportRaporRecap}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <Download size={13} />
              <span>Export Rekap Rapor</span>
            </button>
          </div>
        </div>

        {/* Filter Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1">
              Kelas / Rombel
            </label>
            <CustomDropdown
              id="rapor-filter-class"
              value={selectedClass}
              onChange={(val) => setSelectedClass(val)}
              options={[
                { value: 'ALL', label: `Semua Rombel (${students.length} Siswa)` },
                ...availableClasses.map(c => ({
                  value: c,
                  label: `${formatClassLabel(c, true)} (${students.filter(s => matchClass(s.class, c)).length})`
                }))
              ]}
              placeholder="Pilih Kelas..."
              searchable
            />
          </div>

          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1">
              Tahun Pelajaran
            </label>
            <CustomDropdown
              id="rapor-filter-tp"
              value={selectedTahunPelajaran}
              onChange={(val) => setSelectedTahunPelajaran(val)}
              options={availableTahunPelajaran.map(tp => ({
                value: tp,
                label: `TP ${tp}`
              }))}
              icon={<Calendar size={14} />}
            />
          </div>

          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1">
              Semester
            </label>
            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl border border-slate-200 h-[38px]">
              {RAPOR_SEMESTER_OPTIONS.map(sem => (
                <button
                  key={sem}
                  type="button"
                  onClick={() => setSelectedSemester(sem)}
                  className={cn(
                    "rounded-lg text-xs font-black transition cursor-pointer",
                    selectedSemester === sem
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  {sem}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1">
              Jenis Rapor (Upload)
            </label>
            <CustomDropdown
              id="rapor-upload-jenis"
              value={selectedJenisRapor}
              onChange={(val) => setSelectedJenisRapor(val)}
              options={RAPOR_JENIS_OPTIONS.map(j => ({ value: j, label: j }))}
            />
          </div>

          <div>
            <label className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1">
              Cari Siswa
            </label>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Nama / NoPDKT / NISN..."
                className="w-full h-[38px] pl-8 pr-7 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Summary Progress & Status Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setFilterUploadStatus('all')}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer",
                filterUploadStatus === 'all' ? "bg-indigo-600 text-white font-black shadow-2xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              )}
            >
              Semua Siswa ({classStats.total})
            </button>
            <button
              type="button"
              onClick={() => setFilterUploadStatus('uploaded')}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer",
                filterUploadStatus === 'uploaded' ? "bg-emerald-600 text-white font-black shadow-2xs" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
              )}
            >
              <CheckCircle2 size={13} />
              <span>Sudah Ada Rapor ({classStats.uploadedStudents})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilterUploadStatus('missing')}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer",
                filterUploadStatus === 'missing' ? "bg-amber-500 text-slate-950 font-black shadow-2xs" : "bg-amber-50 text-amber-800 hover:bg-amber-100"
              )}
            >
              <AlertCircle size={13} />
              <span>Belum Diunggah ({classStats.missing})</span>
            </button>

            <div className="w-44">
              <CustomDropdown
                id="rapor-filter-jenis-view"
                value={filterJenisView}
                onChange={(val) => setFilterJenisView(val)}
                options={[
                  { value: 'ALL', label: 'Tampil: Semua Jenis Rapor' },
                  ...RAPOR_JENIS_OPTIONS.map(j => ({ value: j, label: j }))
                ]}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-black text-slate-800">
                Kelengkapan Rapor {selectedClass === 'ALL' ? 'Semua Kelas' : formatClassLabel(selectedClass, true)}: {classStats.percent}%
              </div>
              <div className="text-[10px] text-slate-500">
                {classStats.uploadedStudents}/{classStats.total} siswa • {classStats.totalFilesInTerm} file periode ini
              </div>
            </div>
            <div className="w-24 h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
              <div
                className={cn(
                  "h-full transition-all duration-300",
                  classStats.percent >= 100 ? "bg-emerald-500" : classStats.percent >= 50 ? "bg-indigo-500" : "bg-amber-500"
                )}
                style={{ width: `${classStats.percent}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {inlineToast && (
        <div
          className={cn(
            "px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 border shadow-xs animate-in fade-in duration-150",
            inlineToast.type === 'success'
              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
              : inlineToast.type === 'error'
              ? "bg-rose-50 text-rose-800 border-rose-200"
              : "bg-indigo-50 text-indigo-800 border-indigo-200"
          )}
        >
          <div className="flex items-center gap-2">
            {inlineToast.type === 'success' ? <CheckCircle2 size={14} /> : inlineToast.type === 'error' ? <AlertCircle size={14} /> : <Zap size={14} />}
            <span>{inlineToast.text}</span>
          </div>
          <button type="button" onClick={() => setInlineToast(null)} className="opacity-60 hover:opacity-100 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* 2. ZONA BATCH UPLOAD RAPOR SE-KELAS (PARALEL 3x) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsBatchDragOver(true);
        }}
        onDragLeave={() => setIsBatchDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsBatchDragOver(false);
          if (e.dataTransfer?.files?.length) {
            enqueueBatchRaporFiles(e.dataTransfer.files);
          }
        }}
        className={cn(
          "rounded-3xl border-2 border-dashed p-4 sm:p-5 transition-all",
          isBatchDragOver
            ? "bg-indigo-50 border-indigo-500 shadow-md scale-[1.005]"
            : "bg-gradient-to-r from-indigo-50/70 via-white to-sky-50/70 border-indigo-200"
        )}
      >
        <input
          ref={batchInputRef}
          type="file"
          multiple
          accept="application/pdf,image/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) enqueueBatchRaporFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center flex-shrink-0 shadow-xs">
              <Zap size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs sm:text-sm font-black text-slate-900">
                  Upload Massal Rapor Se-Kelas (Drag &amp; Drop Banyak File Sekaligus)
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                  Auto-Cocok Nama / NIS + Paralel 3×
                </span>
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Seret seluruh PDF/foto rapor <strong>{selectedClass === 'ALL' ? 'siswa' : formatClassLabel(selectedClass, true)}</strong> ({selectedSemester} TP {selectedTahunPelajaran}) ke kotak ini. Nama file berisi nama/NoPDKT/NISN akan otomatis dipasangkan ke siswa!
              </p>
              <label className="inline-flex items-center gap-1.5 mt-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncRaporToSiswaColumn}
                  onChange={(e) => setSyncRaporToSiswaColumn(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Otomatis isi slot Rapor utama siswa di profil jika masih kosong</span>
              </label>
            </div>
          </div>

          <button
            type="button"
            onClick={() => batchInputRef.current?.click()}
            className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center justify-center gap-2 shadow-xs flex-shrink-0 cursor-pointer"
          >
            <CloudUpload size={15} />
            <span>Pilih File Rapor Sekaligus</span>
          </button>
        </div>

        {/* Batch Queue Preview */}
        {batchQueue.length > 0 && (() => {
          const unassigned = batchQueue.filter(q => !q.targetStudentId).length;
          return (
            <div className="mt-4 pt-3 border-t border-indigo-200/70 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-slate-800 flex items-center gap-2">
                  <span>{batchQueue.length} File Rapor Dalam Antrean</span>
                  {unassigned > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                      {unassigned} belum dipilih siswanya
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isBatchRunning}
                    onClick={() => {
                      batchQueue.forEach(it => it.previewUrl && URL.revokeObjectURL(it.previewUrl));
                      setBatchQueue([]);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                  >
                    Batal Antrean
                  </button>
                  <button
                    type="button"
                    disabled={isBatchRunning || unassigned > 0}
                    onClick={handleRunBatchRaporUpload}
                    className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    {isBatchRunning ? (
                      <>
                        <RefreshCw size={13} className="animate-spin" />
                        <span>Mengunggah Paralel...</span>
                      </>
                    ) : (
                      <>
                        <CloudUpload size={13} />
                        <span>
                          {unassigned > 0
                            ? `Pilih Siswa Dulu (${unassigned})`
                            : `Unggah Semua Rapor (${batchQueue.length})`}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                {batchQueue.map(item => {
                  const isMissing = !item.targetStudentId;
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        "p-2.5 rounded-2xl bg-white border flex items-center gap-2.5 shadow-2xs text-xs",
                        isMissing ? "border-amber-300 bg-amber-50/40" : "border-indigo-100"
                      )}
                    >
                      <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center flex-shrink-0 overflow-hidden">
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="w-full h-full object-cover cursor-pointer"
                            onClick={() =>
                              onPreviewDoc({
                                title: `Pratinjau: ${item.file.name}`,
                                url: item.previewUrl!,
                                studentName: students.find(s => s.id === item.targetStudentId)?.name || 'Antrean Rapor'
                              })
                            }
                          />
                        ) : (
                          <FileText size={18} className="text-rose-500" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-bold text-slate-800 truncate text-[11px]">{item.file.name}</p>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] text-slate-400">{formatBytesShort(item.file.size)}</span>
                          {item.confidence !== 'none' ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                              {item.confidence === 'id' ? '✓ Cocok NIS/NoPDKT' : '✓ Cocok Nama'}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black">
                              Pilih Siswa →
                            </span>
                          )}
                        </div>
                      </div>

                      <select
                        value={item.targetStudentId}
                        disabled={isBatchRunning}
                        onChange={(e) => {
                          const sid = e.target.value;
                          const st = students.find(x => x.id === sid);
                          const kls = st?.class || (selectedClass !== 'ALL' ? selectedClass : '');
                          setBatchQueue(prev =>
                            prev.map(q =>
                              q.id === item.id
                                ? {
                                    ...q,
                                    targetStudentId: sid,
                                    customTitle: `Rapor ${selectedJenisRapor} - ${formatClassLabel(kls, true)} (${selectedSemester} ${selectedTahunPelajaran})`
                                  }
                                : q
                            )
                          );
                        }}
                        className={cn(
                          "px-2 py-1.5 rounded-xl border text-[11px] font-bold max-w-[180px]",
                          isMissing ? "border-amber-400 bg-amber-50 text-amber-900" : "border-slate-200 bg-slate-50 text-slate-800"
                        )}
                      >
                        <option value="">-- Pilih Siswa --</option>
                        {dropdownStudentOptions.map(s => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({formatClassLabel(s.class, true)} • {s.nopdkt || s.nis || s.nisn || '-'})
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={isBatchRunning}
                        onClick={() => {
                          if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
                          setBatchQueue(prev => prev.filter(q => q.id !== item.id));
                        }}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Hapus dari antrean"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {/* 3. TABEL SISWA & BERKAS RAPOR PER KELAS */}
      {filteredClassStudents.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-3xl border border-slate-200/90 shadow-xs space-y-2">
          <BookOpen size={30} className="mx-auto text-slate-300" />
          <h3 className="text-sm font-black text-slate-800">Tidak Ada Siswa Pada Filter Ini</h3>
          <p className="text-xs text-slate-400">
            Coba pilih kelas lain atau ubah filter pencarian &amp; status rapor di atas.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="p-3.5 pl-5 w-10">No</th>
                  <th className="p-3.5">Identitas Siswa</th>
                  <th className="p-3.5 text-center w-32">Status Periode Ini</th>
                  <th className="p-3.5">Berkas Rapor ({selectedSemester} • TP {selectedTahunPelajaran})</th>
                  <th className="p-3.5 pr-5 text-right w-56">Aksi Cepat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedStudents.map((student, idx) => {
                  const rowNum = (safePage - 1) * pageSize + idx + 1;
                  const { currentTermRapors, otherRapors } = buildRowTermMatches(student);
                  const isBusy = Boolean(uploadingStudentIds[student.id]);
                  const busyJob = uploadingStudentIds[student.id];
                  const isDragged = dragOverStudentId === student.id;
                  const isExpanded = Boolean(expandedHistoryIds[student.id]);
                  const photoUrl = getStudentDocValue(student, 'fotoUrl');

                  return (
                    <React.Fragment key={student.id}>
                      <tr
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverStudentId(student.id);
                        }}
                        onDragLeave={() => setDragOverStudentId(prev => (prev === student.id ? null : prev))}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOverStudentId(null);
                          const file = e.dataTransfer?.files?.[0];
                          if (file) void uploadRaporForStudent(student, file);
                        }}
                        className={cn(
                          "transition",
                          isDragged
                            ? "bg-indigo-50 ring-2 ring-inset ring-indigo-400"
                            : "hover:bg-slate-50/70"
                        )}
                      >
                        <td className="p-3.5 pl-5 font-bold text-slate-400 align-top">{rowNum}</td>

                        {/* Identitas Siswa */}
                        <td className="p-3.5 align-top">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-slate-800 text-white flex items-center justify-center font-black text-xs overflow-hidden flex-shrink-0">
                              {photoUrl ? (
                                <img
                                  src={getGoogleDriveDirectImageUrl(photoUrl)}
                                  alt={student.name}
                                  className="w-full h-full object-cover"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <span>{student.name?.charAt(0).toUpperCase() || 'S'}</span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-extrabold text-slate-900 truncate">{student.name}</div>
                              <div className="text-[10px] text-slate-500 flex items-center gap-1.5 flex-wrap mt-0.5">
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                                  {formatClassLabel(student.class, true)}
                                </span>
                                <span className="font-mono">NoPDKT: {student.nopdkt || student.nis || '-'}</span>
                                {student.nisn && <span className="font-mono">• NISN: {student.nisn}</span>}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Status */}
                        <td className="p-3.5 text-center align-top">
                          {isBusy ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-black">
                              <RefreshCw size={11} className="animate-spin" />
                              <span>{busyJob.stage === 'compressing' ? 'Kompres...' : 'Upload...'}</span>
                            </span>
                          ) : currentTermRapors.length > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black">
                              <CheckCircle2 size={11} />
                              <span>Ada ({currentTermRapors.length})</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-black">
                              <AlertCircle size={11} />
                              <span>Belum Ada</span>
                            </span>
                          )}
                        </td>

                        {/* Berkas Rapor Periode Ini */}
                        <td className="p-3.5 align-top">
                          <div className="space-y-1.5">
                            {currentTermRapors.length > 0 ? (
                              currentTermRapors.map(r => (
                                <div
                                  key={r.BerkasRaporID}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-800 text-[11px] truncate">{r.NamaDokumen}</div>
                                    <div className="text-[10px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                                      <span className="px-1.5 py-0.2 rounded bg-white border border-emerald-200 text-emerald-800 font-bold">
                                        {r.JenisRapor}
                                      </span>
                                      <span>• {r.TanggalUpload || '-'}</span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 flex-shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onPreviewDoc({
                                          title: r.NamaDokumen,
                                          url: r.FileUrl,
                                          studentName: student.name
                                        })
                                      }
                                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                                      title="Pratinjau Rapor"
                                    >
                                      <Eye size={13} />
                                    </button>
                                    <a
                                      href={r.FileUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                      title="Buka Google Drive"
                                    >
                                      <ExternalLink size={13} />
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteRaporRow(r)}
                                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="Hapus Berkas Rapor"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                </div>
                              ))
                            ) : (
                              <div className="text-[11px] text-slate-400 italic py-1">
                                Seret PDF/foto rapor ke baris ini atau klik Upload Rapor →
                              </div>
                            )}

                            {/* Riwayat Kelas/Semester Lain */}
                            {otherRapors.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedHistoryIds(prev => ({ ...prev, [student.id]: !prev[student.id] }))
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-bold transition cursor-pointer"
                              >
                                <History size={11} />
                                <span>Riwayat Kelas/Term Lain: {otherRapors.length} file</span>
                                {isExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                              </button>
                            )}

                            {/* Inline Link Input */}
                            {manualLinkStudentId === student.id && (
                              <div className="flex items-center gap-1.5 pt-1">
                                <input
                                  type="url"
                                  value={manualLinkUrl}
                                  onChange={(e) => setManualLinkUrl(e.target.value)}
                                  placeholder="https://drive.google.com/file/d/..."
                                  className="flex-1 px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-[11px] text-slate-800 focus:outline-none focus:border-indigo-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveManualLinkForStudent(student)}
                                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] font-black cursor-pointer"
                                >
                                  Simpan
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setManualLinkStudentId(null);
                                    setManualLinkUrl('');
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                                >
                                  <X size={13} />
                                </button>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Actions */}
                        <td className="p-3.5 pr-5 text-right align-top">
                          <input
                            type="file"
                            accept="application/pdf,image/*"
                            className="hidden"
                            ref={el => { rowFileInputRefs.current[student.id] = el; }}
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = '';
                              if (f) void uploadRaporForStudent(student, f);
                            }}
                          />
                          <div className="inline-flex items-center gap-1.5 justify-end flex-wrap">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => rowFileInputRefs.current[student.id]?.click()}
                              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black flex items-center gap-1.5 shadow-2xs transition disabled:opacity-60 cursor-pointer"
                            >
                              <CloudUpload size={13} />
                              <span>{currentTermRapors.length > 0 ? '+ Rapor' : 'Upload Rapor'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setManualLinkStudentId(prev => (prev === student.id ? null : student.id));
                                setManualLinkUrl('');
                              }}
                              className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition cursor-pointer"
                              title="Tempel Link Google Drive Rapor"
                            >
                              <Link2 size={13} />
                            </button>
                            {onOpenStudentVault && (
                              <button
                                type="button"
                                onClick={() => onOpenStudentVault(student)}
                                className="p-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 transition cursor-pointer"
                                title="Buka Vault Lengkap 17 Berkas Siswa"
                              >
                                <FolderOpen size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Other Class/Term History Row */}
                      {isExpanded && otherRapors.length > 0 && (
                        <tr className="bg-indigo-50/40">
                          <td colSpan={5} className="px-5 py-3 border-t border-indigo-100">
                            <div className="text-[10px] font-black uppercase tracking-wider text-indigo-800 mb-2 flex items-center gap-1.5">
                              <History size={12} />
                              <span>Riwayat Rapor {student.name} di Kelas / Semester Lain ({otherRapors.length} Berkas)</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {otherRapors.map(r => (
                                <div
                                  key={r.BerkasRaporID}
                                  className="p-2.5 rounded-xl bg-white border border-indigo-200/80 flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="text-[11px] font-extrabold text-slate-800 truncate">{r.NamaDokumen}</div>
                                    <div className="text-[10px] text-slate-500 truncate">
                                      {formatClassLabel(r.Kelas, true)} • {r.Semester} TP {r.TahunPelajaran} • {r.JenisRapor}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 flex-shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onPreviewDoc({
                                          title: r.NamaDokumen,
                                          url: r.FileUrl,
                                          studentName: student.name
                                        })
                                      }
                                      className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                                    >
                                      <Eye size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteRaporRow(r)}
                                      className="p-1.5 rounded-lg bg-slate-50 border border-slate-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <TablePagination
            currentPage={currentPage}
            totalItems={filteredClassStudents.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            itemLabel="siswa"
          />
        </div>
      )}
    </div>
  );
}
