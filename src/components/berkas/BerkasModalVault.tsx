import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Student } from '../../types';
import { 
  STUDENT_DOC_CONFIGS, 
  STUDENT_SUPPORT_DOC_CONFIGS,
  DocItemConfig,
  DOC_KEY_TO_SHEET_COLUMN,
  getStudentCompleteness, 
  getStudentDocRequirement, 
  getSupportDocRequirement,
  getStudentDocValue,
  isAyahDeceased,
  isIbuDeceased,
  isStudentBelumDapodik,
  RAPOR_JENIS_OPTIONS,
  RAPOR_SEMESTER_OPTIONS,
  getStudentBerkasRaporList,
  NormalizedBerkasRapor,
  buildBerkasSiswaId,
  createBerkasSiswaRowPayload,
  getDocDisplayTitle
} from '../../lib/berkasRules';
import { 
  cn, 
  formatClassLabel, 
  getGoogleDriveDirectImageUrl,
  triggerPrint
} from '../../lib/utils';
import { 
  X, 
  CheckCircle2, 
  AlertCircle, 
  CloudUpload, 
  Eye, 
  Trash2, 
  ExternalLink, 
  RefreshCw, 
  FileText, 
  PlusCircle, 
  Printer, 
  Check,
  Search,
  Sparkles,
  Layers,
  Upload,
  ClipboardPaste,
  ChevronLeft,
  ChevronRight,
  Zap,
  BookOpen
} from 'lucide-react';
import { fetchFromGAS, uploadFileToGAS } from '../../lib/api';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { GOOGLE_DRIVE_FOLDERS, DEFAULT_APP_CONFIG } from '../../data/config';
import { autoSyncEngine } from '../../data/autoSyncEngine';
import Swal from 'sweetalert2';

interface BerkasModalVaultProps {
  student: Student;
  onClose: () => void;
  onPreviewDoc: (preview: { title: string; url: string; studentName: string }) => void;
  onPrevStudent?: () => void;
  onNextStudent?: () => void;
  studentPositionLabel?: string;
}

interface BatchUploadDraftItem {
  id: string;
  file: File;
  targetDocKey: string;
  customTitle?: string;
  autoMatched: boolean;
  previewUrl?: string;
}

const CUSTOM_DOC_PREFIX = '__custom__:';

const CUSTOM_CATEGORY_OPTIONS: Array<{ value: string; label: string; shortLabel: string }> = [
  { value: 'Prestasi & Piagam', label: '🏆 Prestasi & Piagam (BERKAS_SISWA)', shortLabel: '+ Berkas: Prestasi / Piagam' },
  { value: 'Kesehatan / Medis', label: '🩺 Kesehatan / Surat Dokter (BERKAS_SISWA)', shortLabel: '+ Berkas: Kesehatan / Surat Dokter' },
  { value: 'Bantuan Sosial / KIP', label: '💳 Kartu BPJS / KIS / PIP (BERKAS_SISWA)', shortLabel: '+ Berkas: BPJS / KIS / Bansos' },
  { value: 'Portofolio / Karya', label: '🎨 Portofolio / Karya Siswa (BERKAS_SISWA)', shortLabel: '+ Berkas: Portofolio / Karya' },
  { value: 'Berkas Tambahan', label: '📁 Berkas Tambahan Umum (BERKAS_SISWA)', shortLabel: '+ Berkas: Tambahan Umum' }
];

const CUSTOM_DOC_PRESETS: Array<{ name: string; category: string }> = [
  { name: 'Piagam / Sertifikat Lomba', category: 'Prestasi & Piagam' },
  { name: 'Surat Keterangan Dokter', category: 'Kesehatan / Medis' },
  { name: 'Surat Keterangan Sehat', category: 'Kesehatan / Medis' },
  { name: 'Kartu BPJS / KIS', category: 'Bantuan Sosial / KIP' },
  { name: 'Kartu PIP / KIP', category: 'Bantuan Sosial / KIP' },
  { name: 'Portofolio / Karya Siswa', category: 'Portofolio / Karya' }
];

const ALL_SINGLE_SLOT_CONFIGS: DocItemConfig[] = [
  ...STUDENT_DOC_CONFIGS,
  ...STUDENT_SUPPORT_DOC_CONFIGS
];

function deriveTitleFromFilename(filename: string): string {
  const base = filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!base) return 'Berkas Tambahan';
  return base.replace(/\b\w/g, ch => ch.toUpperCase());
}

function formatBytesShort(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Deteksi cerdas berbasis kata/token agar tidak salah tebak (mis. "foto_kk.jpg" tetap masuk KK, bukan Pas Foto).
// Mendukung 17 dokumen resmi, 5 kolom sosial Sheet SISWA, dan kategori berkas tambahan multi-baris BERKAS_SISWA.
function detectDocKeyFromFilename(filename: string): { key: string; autoMatched: boolean } {
  const baseName = filename.replace(/\.[^/.]+$/, '');
  const lower = baseName.toLowerCase();
  const clean = lower.replace(/[^a-z0-9]/g, '');
  const tokens = new Set(lower.replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean));

  // Prioritaskan dokumen kematian & sosial spesifik sebelum kata umum "ayah"/"ibu"/"foto"
  if (
    clean.includes('kematianayah') ||
    ((tokens.has('kematian') || tokens.has('meninggal') || tokens.has('wafat') || tokens.has('alm')) && (tokens.has('ayah') || tokens.has('bapak')))
  ) {
    return { key: 'suratKematianAyahUrl', autoMatched: true };
  }
  if (
    clean.includes('kematianibu') ||
    ((tokens.has('kematian') || tokens.has('meninggal') || tokens.has('wafat') || tokens.has('almh')) && (tokens.has('ibu') || tokens.has('mama') || tokens.has('bunda')))
  ) {
    return { key: 'suratKematianIbuUrl', autoMatched: true };
  }
  if (clean.includes('rekeningkjp') || clean.includes('bukukjp') || clean.includes('bankdki') || ((tokens.has('rekening') || tokens.has('tabungan')) && tokens.has('kjp'))) {
    return { key: 'bukuRekeningKjpUrl', autoMatched: true };
  }
  if (clean.includes('kartukjp') || tokens.has('kjp')) {
    return { key: 'kartuKjpUrl', autoMatched: true };
  }
  if (clean.includes('sktm') || clean.includes('tidakmampu') || tokens.has('sktm')) {
    return { key: 'sktmUrl', autoMatched: true };
  }

  // 17 Dokumen resmi utama
  if (clean.includes('ktpayah') || tokens.has('ayah') || tokens.has('bapak')) {
    return { key: 'ktpAyahUrl', autoMatched: true };
  }
  if (clean.includes('ktpibu') || tokens.has('ibu') || tokens.has('mama') || tokens.has('bunda')) {
    return { key: 'ktpIbuUrl', autoMatched: true };
  }
  if (clean.includes('ktpwali') || tokens.has('wali')) {
    return { key: 'ktpWaliUrl', autoMatched: true };
  }
  if (clean.includes('kartukeluarga') || tokens.has('kk') || tokens.has('keluarga')) {
    return { key: 'kartuKeluargaUrl', autoMatched: true };
  }
  if (clean.includes('aktakelahiran') || tokens.has('akta') || tokens.has('akte')) {
    return { key: 'aktaKelahiranUrl', autoMatched: true };
  }
  if (clean.includes('ktpanak') || tokens.has('kia')) {
    return { key: 'kiaUrl', autoMatched: true };
  }
  if (clean.includes('ijazah') || clean.includes('ijasah') || tokens.has('ijazah') || tokens.has('ijasah')) {
    return { key: 'ijazahUrl', autoMatched: true };
  }
  if (clean.includes('suratketeranganlulus') || clean.includes('keteranganlulus') || tokens.has('skl')) {
    return { key: 'sklUrl', autoMatched: true };
  }
  if (clean.includes('rapor') || clean.includes('rapot') || tokens.has('rapor') || tokens.has('raport')) {
    return { key: 'raporUrl', autoMatched: true };
  }
  if (clean.includes('suratpindah') || tokens.has('pindah') || tokens.has('mutasi')) {
    return { key: 'suratPindahUrl', autoMatched: true };
  }
  if (clean.includes('domisili') || tokens.has('domisili') || tokens.has('kip')) {
    return { key: 'suratDomisiliUrl', autoMatched: true };
  }
  if (clean.includes('pernyataan') || tokens.has('pernyataan')) {
    return { key: 'suratPernyataanUrl', autoMatched: true };
  }
  if (clean.includes('kesanggupan') || tokens.has('kesanggupan')) {
    return { key: 'suratKesanggupanUrl', autoMatched: true };
  }
  if (clean.includes('formpendaftaran') || tokens.has('pendaftaran') || tokens.has('formulir') || tokens.has('form')) {
    return { key: 'formPendaftaranUrl', autoMatched: true };
  }
  if (clean.includes('suratketerangan') || tokens.has('suket')) {
    return { key: 'suKetUrl', autoMatched: true };
  }
  if (clean.includes('pasfoto') || tokens.has('foto') || tokens.has('3x4') || tokens.has('4x6')) {
    return { key: 'fotoUrl', autoMatched: true };
  }

  // Berkas tambahan multi-baris (tersimpan di Sheet BERKAS_SISWA)
  if (tokens.has('prestasi') || tokens.has('piagam') || tokens.has('sertifikat') || tokens.has('juara') || tokens.has('lomba') || tokens.has('medali')) {
    return { key: `${CUSTOM_DOC_PREFIX}Prestasi & Piagam`, autoMatched: true };
  }
  if (clean.includes('suratdokter') || clean.includes('suratsakit') || clean.includes('suratsehat') || tokens.has('dokter') || tokens.has('medis') || tokens.has('sakit') || tokens.has('sehat') || tokens.has('klinik') || tokens.has('puskesmas')) {
    return { key: `${CUSTOM_DOC_PREFIX}Kesehatan / Medis`, autoMatched: true };
  }
  if (tokens.has('bpjs') || tokens.has('kis') || tokens.has('asuransi') || tokens.has('pip') || tokens.has('pkh') || tokens.has('bansos')) {
    return { key: `${CUSTOM_DOC_PREFIX}Bantuan Sosial / KIP`, autoMatched: true };
  }
  if (tokens.has('tpq') || tokens.has('tpa') || tokens.has('madrasah') || tokens.has('diniyah') || tokens.has('tahfidz')) {
    return { key: `${CUSTOM_DOC_PREFIX}Pendidikan Keagamaan`, autoMatched: true };
  }
  if (tokens.has('portofolio') || tokens.has('karya')) {
    return { key: `${CUSTOM_DOC_PREFIX}Portofolio / Karya`, autoMatched: true };
  }

  return { key: '', autoMatched: false };
}

export default function BerkasModalVault({
  student,
  onClose,
  onPreviewDoc,
  onPrevStudent,
  onNextStudent,
  studentPositionLabel
}: BerkasModalVaultProps) {
  const { settings, updateStudent, setIsSyncingGlobal, setLastSyncedAt } = useStore();
  
  // Ambil state siswa terkini (live) agar update berkas berturut-turut tidak saling menimpa
  const liveStudent = useStore(state => state.students.find(s => s.id === student.id)) || student;

  const [activeTabCategory, setActiveTabCategory] = useState<string>('ALL');
  const [docSearchTerm, setDocSearchTerm] = useState('');
  
  // Custom Doc State
  const [isAddingCustomDoc, setIsAddingCustomDoc] = useState(false);
  const [customDocName, setCustomDocName] = useState('');
  const [customDocCategory, setCustomDocCategory] = useState('Prestasi & Piagam');
  const [customDocUrl, setCustomDocUrl] = useState('');
  const [customDocMode, setCustomDocMode] = useState<'file' | 'link'>('file');
  const [isCustomDocUploading, setIsCustomDocUploading] = useState(false);
  const customDocFileInputRef = useRef<HTMLInputElement | null>(null);
  const customSectionRef = useRef<HTMLDivElement | null>(null);

  // Per-Class / Per-Semester Rapor History State (BERKAS_RAPOR)
  const [raporRowsVersion, setRaporRowsVersion] = useState(0);
  const [isAddingClassRapor, setIsAddingClassRapor] = useState(false);
  const [raporKelasInput, setRaporKelasInput] = useState(liveStudent.class || '');
  const [raporTpInput, setRaporTpInput] = useState(settings?.tahunPelajaran || '2026/2027');
  const [raporSemInput, setRaporSemInput] = useState<'Ganjil' | 'Genap'>(
    String(settings?.semester || '').toLowerCase().includes('genap') ? 'Genap' : 'Ganjil'
  );
  const [raporJenisInput, setRaporJenisInput] = useState<string>(RAPOR_JENIS_OPTIONS[0]);
  const [isUploadingClassRapor, setIsUploadingClassRapor] = useState(false);
  const classRaporFileInputRef = useRef<HTMLInputElement | null>(null);

  // Concurrent per-slot upload & non-blocking UX state
  const [uploadingSlots, setUploadingSlots] = useState<
    Record<string, { stage: 'compressing' | 'uploading'; fileName: string }>
  >({});
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);
  const [isBatchDragOver, setIsBatchDragOver] = useState(false);
  const [batchQueue, setBatchQueue] = useState<BatchUploadDraftItem[]>([]);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [inlineToast, setInlineToast] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  const [manualUrlInput, setManualUrlInput] = useState<{ [docKey: string]: string }>({});
  const [activeUrlTab, setActiveUrlTab] = useState<{ [docKey: string]: 'file' | 'link' }>({});
  const [sheetSyncState, setSheetSyncState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [isClosingSave, setIsClosingSave] = useState(false);

  const pendingSheetUpdatesRef = useRef<Record<string, any>>({});
  const pendingStudentSnapshotRef = useRef<Student>(liveStudent);
  const syncInFlightRef = useRef<Promise<boolean> | null>(null);
  const isMountedRef = useRef(true);
  const toastTimerRef = useRef<number | null>(null);
  const batchFileInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRefs = useRef<{ [key: string]: HTMLInputElement | null }>({});

  useEffect(() => {
    pendingStudentSnapshotRef.current = liveStudent;
  }, [liveStudent]);

  useEffect(() => {
    isMountedRef.current = true;
    const onDbUpdate = (e: any) => {
      if (!e?.detail?.key || e.detail.key === 'berkas_rapor') {
        setRaporRowsVersion(v => v + 1);
      }
    };
    window.addEventListener('erp-db-updated', onDbUpdate);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('erp-db-updated', onDbUpdate);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((type: 'success' | 'info' | 'error', text: string) => {
    if (!isMountedRef.current) return;
    setInlineToast({ type, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      if (isMountedRef.current) setInlineToast(null);
    }, 4500);
  }, []);

  const stats = getStudentCompleteness(liveStudent);
  const customDocsList = Array.isArray(liveStudent.customDocs) ? liveStudent.customDocs : [];
  const photoUrl = getStudentDocValue(liveStudent, 'fotoUrl') || liveStudent.fotoUrl || liveStudent.pasFoto || (liveStudent as any).PasFoto || (liveStudent as any).foto;

  const ayahDead = isAyahDeceased(liveStudent);
  const ibuDead = isIbuDeceased(liveStudent);
  const isBelumDapodik = isStudentBelumDapodik(liveStudent);
  const activeUploadCount = Object.keys(uploadingSlots).length;

  const revokeDraftPreviews = useCallback((items: BatchUploadDraftItem[]) => {
    items.forEach(it => {
      if (it.previewUrl) {
        try { URL.revokeObjectURL(it.previewUrl); } catch {}
      }
    });
  }, []);

  // Reset batch queue & drag states cleanly when stepping to another student
  useEffect(() => {
    setBatchQueue(prev => {
      revokeDraftPreviews(prev);
      return [];
    });
    setManualUrlInput({});
    setDocSearchTerm('');
    setRaporKelasInput(liveStudent.class || '');
    setIsAddingClassRapor(false);
  }, [liveStudent.id, liveStudent.class, revokeDraftPreviews]);

  const studentClassRapors = React.useMemo(() => {
    const raw = (db.get('berkas_rapor') as any[]) || [];
    return getStudentBerkasRaporList(raw, liveStudent);
  }, [liveStudent, raporRowsVersion]);

  const handleUploadClassRaporInModal = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const activeScriptUrl = (settings.scriptUrl || (settings as any).gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
    if (!activeScriptUrl) {
      showToast('error', 'URL Google Apps Script belum dikonfigurasi.');
      return;
    }

    const nopdkt = String(liveStudent.NoPDKT || liveStudent.nopdkt || liveStudent.nis || liveStudent.id || '').trim();
    const nisn = String(liveStudent.NISN || liveStudent.nisn || '').trim();
    const targetKelas = raporKelasInput.trim() || liveStudent.class || 'Umum';
    const cleanName = (liveStudent.name || 'Siswa').trim().replace(/[^a-zA-Z0-9\s]/g, '').replace(/\s+/g, '_');
    const fileExt = file.name.includes('.') ? file.name.split('.').pop() : 'pdf';
    const tpSafe = raporTpInput.replace(/\//g, '-');
    const shortJenis = raporJenisInput.split('/')[0].trim().replace(/[^a-zA-Z0-9]/g, '_');
    const customFilename = `${nopdkt ? `[${nopdkt}]_` : ''}RAPOR_${formatClassLabel(targetKelas, true).replace(/\s+/g, '')}_${tpSafe}_${raporSemInput}_${shortJenis}_${cleanName}.${fileExt}`;
    const targetFolderId = settings.folderRaporId || GOOGLE_DRIVE_FOLDERS.F12_RAPOR_DAN_LEGER_NILAI;

    setIsUploadingClassRapor(true);
    try {
      const res = await uploadFileToGAS(
        activeScriptUrl,
        file,
        targetFolderId,
        customFilename,
        {
          studentId: liveStudent.id,
          nopdkt,
          studentName: liveStudent.name,
          studentClass: targetKelas,
          subFolder: `Rapor ${tpSafe} (${raporSemInput})/${formatClassLabel(targetKelas, true)}`,
          nisn,
          docKey: 'berkas_rapor',
          modul: 'BERKAS_RAPOR',
          kategori: `${raporJenisInput} (${raporTpInput} - ${raporSemInput})`,
          uploadedBy: 'Admin'
        },
        { maxDim: 1400, quality: 0.78 }
      );

      const fileUrl = res?.directUrl || res?.url || (typeof res === 'string' ? res : '');
      if (!fileUrl) throw new Error('Gagal menerima URL berkas dari Google Drive.');

      const nowIso = new Date().toISOString();
      const brid = `BR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const payload: NormalizedBerkasRapor = {
        id: brid,
        BerkasRaporID: brid,
        NoPDKT: nopdkt,
        NISN: nisn,
        NamaSiswa: liveStudent.name || '',
        Kelas: targetKelas,
        TahunPelajaran: raporTpInput,
        Semester: raporSemInput,
        JenisRapor: raporJenisInput,
        NamaDokumen: `Rapor ${raporJenisInput} - ${formatClassLabel(targetKelas, true)} (${raporSemInput} ${raporTpInput})`,
        FileUrl: fileUrl,
        TipeFile: file.type || 'application/pdf',
        Catatan: '',
        TanggalUpload: new Date().toLocaleDateString('id-ID'),
        DiunggahOleh: 'Admin',
        CreatedAt: nowIso,
        UpdatedAt: nowIso
      };

      const existingRaw = (db.get('berkas_rapor') as any[]) || [];
      db.set('berkas_rapor', [payload, ...existingRaw], { skipPush: true });
      setRaporRowsVersion(v => v + 1);
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'berkas_rapor', skipPush: true } }));

      const spreadsheetId = settings.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
      void fetchFromGAS(activeScriptUrl, {
        action: 'CREATE',
        table: 'BERKAS_RAPOR',
        sheetName: 'BERKAS_RAPOR',
        recordData: payload,
        spreadsheetId
      }).then(r => {
        if (r?.success) setLastSyncedAt(new Date().toLocaleTimeString('id-ID'));
      }).catch(() => {});

      setIsAddingClassRapor(false);
      showToast('success', `Rapor ${formatClassLabel(targetKelas, true)} (${raporSemInput} ${raporTpInput}) tersimpan ke BERKAS_RAPOR!`);
    } catch (err: any) {
      showToast('error', `Gagal upload rapor: ${err?.message || 'Kendala koneksi'}`);
    } finally {
      if (isMountedRef.current) setIsUploadingClassRapor(false);
    }
  };

  const handleDeleteClassRaporInModal = async (item: NormalizedBerkasRapor) => {
    const confirm = await Swal.fire({
      title: 'Hapus Rapor Kelas?',
      text: `Hapus "${item.NamaDokumen}" dari Sheet BERKAS_RAPOR?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    });
    if (!confirm.isConfirmed) return;

    const existingRaw = (db.get('berkas_rapor') as any[]) || [];
    db.set(
      'berkas_rapor',
      existingRaw.filter(r => String(r.BerkasRaporID || r.id || '') !== item.BerkasRaporID),
      { skipPush: true }
    );
    setRaporRowsVersion(v => v + 1);
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'berkas_rapor', skipPush: true } }));

    const activeScriptUrl = (settings.scriptUrl || (settings as any).gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
    const spreadsheetId = settings.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
    if (activeScriptUrl) {
      void fetchFromGAS(activeScriptUrl, {
        action: 'DELETE',
        table: 'BERKAS_RAPOR',
        sheetName: 'BERKAS_RAPOR',
        idKey: 'BerkasRaporID',
        idValue: item.BerkasRaporID,
        spreadsheetId
      }).catch(() => {});
    }
    showToast('info', `Rapor "${item.NamaDokumen}" dihapus.`);
  };

  // Revoke any remaining blob URLs on unmount
  useEffect(() => {
    return () => {
      setBatchQueue(prev => {
        revokeDraftPreviews(prev);
        return prev;
      });
    };
  }, [revokeDraftPreviews]);

  // Sinkronisasi cepat per 1 baris siswa (action UPDATE) tanpa menulis ulang seluruh tabel SISWA / MASS_SYNC_ALL
  const flushStudentRowSync = (studentSnapshot: Student, newSheetFields?: Record<string, any>): Promise<boolean> => {
    pendingStudentSnapshotRef.current = studentSnapshot;
    if (newSheetFields) {
      pendingSheetUpdatesRef.current = {
        ...pendingSheetUpdatesRef.current,
        ...newSheetFields
      };
    }

    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const run = (async (): Promise<boolean> => {
      const activeScriptUrl = (settings.scriptUrl || (settings as any).gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
      const spreadsheetId = settings.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
      if (!activeScriptUrl) return false;

      if (isMountedRef.current) setSheetSyncState('saving');
      setIsSyncingGlobal(true);

      let allOk = true;
      try {
        while (Object.keys(pendingSheetUpdatesRef.current).length > 0) {
          const snap = pendingStudentSnapshotRef.current;
          const batch = { ...pendingSheetUpdatesRef.current };
          pendingSheetUpdatesRef.current = {};

          const nopdkt = String(
            snap.NoPDKT || (snap as any).nopdkt || snap.nis || ''
          ).trim();
          const nisn = String(snap.NISN || snap.nisn || '').trim();

          let updatedSingleRow = false;
          if (nopdkt || nisn) {
            const primaryKey = nopdkt ? 'NoPDKT' : 'NISN';
            const primaryVal = nopdkt || nisn;
            const res = await fetchFromGAS(activeScriptUrl, {
              action: 'UPDATE',
              table: 'SISWA',
              sheetName: 'SISWA',
              idKey: primaryKey,
              idValue: primaryVal,
              recordData: batch,
              spreadsheetId
            }).catch(() => null);

            if (res && res.success) {
              updatedSingleRow = true;
            } else if (nopdkt && nisn) {
              const fallbackRes = await fetchFromGAS(activeScriptUrl, {
                action: 'UPDATE',
                table: 'SISWA',
                sheetName: 'SISWA',
                idKey: 'NISN',
                idValue: nisn,
                recordData: batch,
                spreadsheetId
              }).catch(() => null);
              if (fallbackRes && fallbackRes.success) {
                updatedSingleRow = true;
              }
            }
          }

          if (!updatedSingleRow) {
            const fullRes = await autoSyncEngine.pushSpecificTables(['SISWA']);
            if (!fullRes.success) {
              allOk = false;
              pendingSheetUpdatesRef.current = {
                ...batch,
                ...pendingSheetUpdatesRef.current
              };
              break;
            }
          }
        }

        if (allOk) {
          setLastSyncedAt(new Date().toLocaleTimeString('id-ID'));
          if (isMountedRef.current) setSheetSyncState('saved');
        } else if (isMountedRef.current) {
          setSheetSyncState('error');
        }
        return allOk;
      } catch (e) {
        console.error('Sync document update failed:', e);
        if (isMountedRef.current) setSheetSyncState('error');
        return false;
      } finally {
        syncInFlightRef.current = null;
        setIsSyncingGlobal(false);
      }
    })();

    syncInFlightRef.current = run;
    return run;
  };

  const handleFinishAndSave = async () => {
    if (syncInFlightRef.current || Object.keys(pendingSheetUpdatesRef.current).length > 0) {
      setIsClosingSave(true);
      await flushStudentRowSync(liveStudent);
      if (isMountedRef.current) setIsClosingSave(false);
    }
    onClose();
  };

  const handleStepStudent = async (stepFn?: () => void) => {
    if (!stepFn) return;
    if (activeUploadCount > 0 || isBatchRunning || isCustomDocUploading) {
      showToast('info', 'Tunggu sebentar hingga unggahan yang sedang berjalan selesai terlebih dahulu.');
      return;
    }
    if (syncInFlightRef.current || Object.keys(pendingSheetUpdatesRef.current).length > 0) {
      await flushStudentRowSync(liveStudent);
    }
    stepFn();
  };

  // Upsert 1 baris dokumen ke Sheet BERKAS_SISWA (mencoba UPDATE berdasarkan BerkasID, lalu CREATE jika belum ada)
  const upsertBerkasSiswaRow = useCallback(async (
    rowPayload: ReturnType<typeof createBerkasSiswaRowPayload>
  ): Promise<boolean> => {
    try {
      const existingRows = (db.get('berkas_siswa') as any[]) || [];
      const filtered = existingRows.filter(
        r => String(r.BerkasID || r.berkasId || r.id || '').trim().toUpperCase() !== rowPayload.BerkasID.toUpperCase()
      );
      db.set('berkas_siswa', [...filtered, rowPayload], { skipPush: true });
    } catch {}

    const activeScriptUrl = (settings.scriptUrl || (settings as any).gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
    const spreadsheetId = settings.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
    if (!activeScriptUrl) return false;

    if (isMountedRef.current) setSheetSyncState('saving');
    try {
      let res = await fetchFromGAS(activeScriptUrl, {
        action: 'UPDATE',
        table: 'BERKAS_SISWA',
        sheetName: 'BERKAS_SISWA',
        idKey: 'BerkasID',
        idValue: rowPayload.BerkasID,
        recordData: rowPayload,
        spreadsheetId
      }).catch(() => null);

      if (!res || !res.success) {
        res = await fetchFromGAS(activeScriptUrl, {
          action: 'CREATE',
          table: 'BERKAS_SISWA',
          sheetName: 'BERKAS_SISWA',
          recordData: rowPayload,
          spreadsheetId
        }).catch(() => null);
      }

      if (res && res.success) {
        setLastSyncedAt(new Date().toLocaleTimeString('id-ID'));
        if (isMountedRef.current) setSheetSyncState('saved');
        fetch(`/api/sheet-data/BERKAS_SISWA?force=true&spreadsheetId=${encodeURIComponent(spreadsheetId)}&scriptUrl=${encodeURIComponent(activeScriptUrl)}`).catch(() => {});
        return true;
      }
      if (isMountedRef.current) setSheetSyncState('error');
      return false;
    } catch {
      if (isMountedRef.current) setSheetSyncState('error');
      return false;
    }
  }, [settings, setLastSyncedAt]);

  // Sinkronisasi berkas tambahan multi-baris langsung ke Sheet BERKAS_SISWA (tanpa mengubah kolom Sheet SISWA)
  const syncCustomDocToBerkasSiswa = useCallback(async (
    docItem: NonNullable<Student['customDocs']>[number],
    targetStudent: Student
  ): Promise<boolean> => {
    const rowPayload = createBerkasSiswaRowPayload(targetStudent, {
      berkasId: docItem.id,
      category: docItem.category || 'Berkas Tambahan',
      docName: docItem.name || 'Berkas Tambahan',
      fileUrl: docItem.url || '',
      fileType: docItem.fileType || 'pdf/image',
      keterangan: '',
      uploadDate: docItem.uploadDate || new Date().toLocaleDateString('id-ID'),
      uploadedBy: 'Admin'
    });
    return upsertBerkasSiswaRow(rowPayload);
  }, [upsertBerkasSiswaRow]);

  const deleteCustomDocFromBerkasSiswa = useCallback(async (docId: string): Promise<boolean> => {
    try {
      const existingRows = (db.get('berkas_siswa') as any[]) || [];
      db.set('berkas_siswa', existingRows.filter(r => String(r.BerkasID || r.id || '') !== docId), { skipPush: true });
    } catch {}

    const activeScriptUrl = (settings.scriptUrl || (settings as any).gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
    const spreadsheetId = settings.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
    if (!activeScriptUrl) return false;

    if (isMountedRef.current) setSheetSyncState('saving');
    try {
      const res = await fetchFromGAS(activeScriptUrl, {
        action: 'DELETE',
        table: 'BERKAS_SISWA',
        sheetName: 'BERKAS_SISWA',
        idKey: 'BerkasID',
        idValue: docId,
        spreadsheetId
      }).catch(() => null);

      if (res && res.success) {
        setLastSyncedAt(new Date().toLocaleTimeString('id-ID'));
        if (isMountedRef.current) setSheetSyncState('saved');
        fetch(`/api/sheet-data/BERKAS_SISWA?force=true&spreadsheetId=${encodeURIComponent(spreadsheetId)}&scriptUrl=${encodeURIComponent(activeScriptUrl)}`).catch(() => {});
        return true;
      }
      if (isMountedRef.current) setSheetSyncState('saved');
      return false;
    } catch {
      return false;
    }
  }, [settings, setLastSyncedAt]);

  // Core upload executor (non-blocking & supports concurrent slots + drag-drop + batch queue)
  const uploadSingleStandardFile = useCallback(async (docConfig: DocItemConfig, file: File): Promise<boolean> => {
    const docKeyStr = String(docConfig.key);
    const targetStudent = liveStudent;
    const startedAt = Date.now();

    try {
      setUploadingSlots(prev => ({
        ...prev,
        [docKeyStr]: { stage: 'compressing', fileName: file.name }
      }));

      const nopdkt = (targetStudent.nis || (targetStudent as any).noPDKT || (targetStudent as any).nopdkt || targetStudent.id || '').toString().trim();
      const studentCleanName = (targetStudent.name || 'Siswa').trim();
      const studentFolderName = nopdkt ? `[${nopdkt}] ${studentCleanName}` : studentCleanName;
      const fileExt = file.name.includes('.') ? file.name.split('.').pop() : '';
      const customFilename = `${nopdkt ? '[' + nopdkt + ']_' : ''}${docConfig.shortLabel}_${studentCleanName.replace(/[^a-zA-Z0-9]/g, '_')}${fileExt ? '.' + fileExt : ''}`;

      const isPasFoto = docConfig.key === 'fotoUrl' || docConfig.key === 'pasFoto' || docKeyStr.toLowerCase().includes('foto');
      const targetFolderId = isPasFoto 
        ? (settings.folderPasFotoSiswaId || GOOGLE_DRIVE_FOLDERS.F02_PAS_FOTO_SISWA)
        : (settings.folderSiswaId || GOOGLE_DRIVE_FOLDERS.F01_BERKAS_SISWA_AKTIF);

      const activeScriptUrl = (settings.scriptUrl || (settings as any).gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
      if (!activeScriptUrl) {
        throw new Error("URL Google Apps Script belum dikonfigurasi pada menu Pengaturan.");
      }

      const res = await uploadFileToGAS(
        activeScriptUrl, 
        file, 
        targetFolderId, 
        customFilename,
        {
          studentId: targetStudent.id,
          nopdkt: nopdkt,
          studentName: targetStudent.name,
          studentClass: targetStudent.class,
          subFolder: studentFolderName,
          nisn: targetStudent.nisn,
          docKey: docKeyStr,
          modul: 'BERKAS_SISWA',
          kategori: docConfig.label,
          uploadedBy: 'Admin'
        },
        {
          maxDim: isPasFoto ? 960 : 1280,
          quality: isPasFoto ? 0.78 : 0.72,
          onStageChange: (stage) => {
            if (!isMountedRef.current) return;
            setUploadingSlots(prev =>
              prev[docKeyStr] ? { ...prev, [docKeyStr]: { ...prev[docKeyStr], stage } } : prev
            );
          }
        }
      );

      const fileUrl = res?.directUrl || res?.url || (typeof res === 'string' ? res : '');
      if (!fileUrl) {
        throw new Error("Tidak menerima tautan berkas dari Google Drive.");
      }

      const sheetCol = DOC_KEY_TO_SHEET_COLUMN[docKeyStr] || docKeyStr;
      const updatePayload: Record<string, any> = {
        [docConfig.key]: fileUrl,
        [sheetCol]: fileUrl,
        updatedAt: new Date().toISOString()
      };

      if (isPasFoto) {
        updatePayload['PasFoto'] = fileUrl;
        updatePayload['pasFoto'] = fileUrl;
        updatePayload['fotoUrl'] = fileUrl;
        updatePayload['Foto'] = fileUrl;
        updatePayload['foto'] = fileUrl;
      }

      updateStudent(targetStudent.id, updatePayload, { skipPush: true });
      void flushStudentRowSync(targetStudent, { [sheetCol]: fileUrl });

      const stdBerkasId = buildBerkasSiswaId(targetStudent, docKeyStr);
      const stdRowPayload = createBerkasSiswaRowPayload(targetStudent, {
        berkasId: stdBerkasId,
        category: docConfig.category,
        docName: getDocDisplayTitle(docConfig),
        fileUrl,
        fileType: file.type || 'pdf/image',
        keterangan: 'Berkas Resmi Siswa',
        uploadedBy: 'Admin'
      });
      void upsertBerkasSiswaRow(stdRowPayload);

      const sec = ((Date.now() - startedAt) / 1000).toFixed(1);
      const origSize = res.originalBytes ?? file.size;
      const finalSize = res.finalBytes ?? file.size;
      const sizeText = finalSize < origSize * 0.9
        ? `${formatBytesShort(origSize)} → ${formatBytesShort(finalSize)}`
        : formatBytesShort(finalSize);
      showToast('success', `${docConfig.shortLabel} tersimpan ke Drive (${sizeText} • ${sec} dtk)`);
      return true;
    } catch (err: any) {
      showToast('error', `Gagal upload ${docConfig.shortLabel}: ${err?.message || 'Kendala koneksi'}`);
      return false;
    } finally {
      if (isMountedRef.current) {
        setUploadingSlots(prev => {
          const next = { ...prev };
          delete next[docKeyStr];
          return next;
        });
      }
    }
  }, [liveStudent, settings, updateStudent, upsertBerkasSiswaRow, showToast]);

  // Input change handler for individual card
  const handleFileUpload = async (docConfig: DocItemConfig, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;
    await uploadSingleStandardFile(docConfig, file);
  };

  // Batch multi-file queueing + clipboard paste
  const enqueueFilesToBatch = useCallback((files: FileList | File[]) => {
    const arr = Array.from(files).filter(f =>
      f.type.startsWith('image/') || f.type === 'application/pdf' || /\.(pdf|png|jpe?g|webp)$/i.test(f.name)
    );
    if (arr.length === 0) {
      showToast('error', 'Hanya file gambar (JPG/PNG/WEBP) atau PDF yang didukung.');
      return;
    }

    const drafts: BatchUploadDraftItem[] = arr.map((file, idx) => {
      const detected = detectDocKeyFromFilename(file.name);
      const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
      return {
        id: `batch_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        targetDocKey: detected.key,
        customTitle: detected.key.startsWith(CUSTOM_DOC_PREFIX) ? deriveTitleFromFilename(file.name) : undefined,
        autoMatched: detected.autoMatched,
        previewUrl: isImg ? URL.createObjectURL(file) : undefined
      };
    });

    const autoCount = drafts.filter(d => d.autoMatched).length;
    setBatchQueue(prev => [...prev, ...drafts]);
    if (autoCount === drafts.length) {
      showToast('info', `${drafts.length} file ditambahkan & dikenali otomatis. Cek slot tujuan lalu klik "Unggah Semua"!`);
    } else {
      showToast('info', `${drafts.length} file ditambahkan (${drafts.length - autoCount} perlu dipilih jenis dokumennya lewat pratinjau foto).`);
    }
  }, [showToast]);

  // Support Ctrl+V paste image directly anywhere inside modal (when not typing in URL/name input)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          const f = items[i].getAsFile();
          if (f) {
            const named = f.name === 'image.png'
              ? new File([f], `paste_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`, { type: f.type })
              : f;
            pastedFiles.push(named);
          }
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        enqueueFilesToBatch(pastedFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [enqueueFilesToBatch]);

  // Executor upload custom doc (dipakai baik oleh form "+ Berkas Lainnya" maupun Drop Zone Multi-File)
  const uploadCustomDocFileInternal = useCallback(async (
    file: File,
    docTitle: string,
    category: string
  ): Promise<boolean> => {
    const activeScriptUrl = (settings.scriptUrl || (settings as any).gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
    if (!activeScriptUrl) {
      showToast('error', 'URL Google Apps Script belum dikonfigurasi.');
      return false;
    }

    const targetStudent = useStore.getState().students.find(s => s.id === liveStudent.id) || liveStudent;
    const nopdkt = (targetStudent.nis || (targetStudent as any).noPDKT || (targetStudent as any).nopdkt || targetStudent.id || '').toString().trim();
    const studentCleanName = (targetStudent.name || 'Siswa').trim();
    const studentFolderName = nopdkt ? `[${nopdkt}] ${studentCleanName}` : studentCleanName;
    const fileExt = file.name.includes('.') ? file.name.split('.').pop() : '';
    const safeTitle = docTitle.replace(/[^a-zA-Z0-9]/g, '_') || 'Dokumen';
    const customFilename = `${nopdkt ? '[' + nopdkt + ']_' : ''}TAMBAHAN_${safeTitle}${fileExt ? '.' + fileExt : ''}`;
    const targetFolderId = settings.folderSiswaId || GOOGLE_DRIVE_FOLDERS.F01_BERKAS_SISWA_AKTIF;

    try {
      const res = await uploadFileToGAS(
        activeScriptUrl,
        file,
        targetFolderId,
        customFilename,
        {
          studentId: targetStudent.id,
          nopdkt: nopdkt,
          studentName: targetStudent.name,
          studentClass: targetStudent.class,
          subFolder: studentFolderName,
          nisn: targetStudent.nisn,
          docKey: 'custom_doc',
          modul: 'BERKAS_SISWA',
          kategori: category || 'Berkas Tambahan',
          uploadedBy: 'Admin'
        },
        {
          maxDim: 1280,
          quality: 0.72
        }
      );

      const fileUrl = res?.directUrl || res?.url || (typeof res === 'string' ? res : '');
      if (!fileUrl) {
        throw new Error('Gagal memperoleh tautan berkas dari Google Drive.');
      }

      const freshestStudent = useStore.getState().students.find(s => s.id === targetStudent.id) || targetStudent;
      const existingCustomDocs = Array.isArray(freshestStudent.customDocs) ? freshestStudent.customDocs : [];
      const existingBerkasRows = (db.get('berkas_siswa') as any[]) || [];
      const existingIdsSet = new Set<string>([
        ...existingCustomDocs.map(d => String(d.id || '').trim().toUpperCase()),
        ...existingBerkasRows.map(r => String(r?.BerkasID || r?.berkasId || r?.id || '').trim().toUpperCase())
      ]);

      const newCustomDoc = {
        id: buildBerkasSiswaId(freshestStudent, docTitle, existingIdsSet),
        name: docTitle,
        url: fileUrl,
        uploadDate: new Date().toLocaleDateString('id-ID'),
        category: category || 'Berkas Tambahan',
        fileType: file.type || 'application/pdf'
      };

      const updatedDocs = [...existingCustomDocs, newCustomDoc];

      updateStudent(targetStudent.id, { customDocs: updatedDocs, updatedAt: new Date().toISOString() }, { skipPush: true });
      void syncCustomDocToBerkasSiswa(newCustomDoc, freshestStudent);
      return true;
    } catch (err: any) {
      showToast('error', `Gagal mengunggah "${docTitle}": ${err?.message || 'Kendala koneksi'}`);
      return false;
    }
  }, [liveStudent, settings, updateStudent, syncCustomDocToBerkasSiswa, showToast]);

  // Execute batch uploads with concurrency = 3 (mendukung 17 berkas utama, 5 berkas sosial, dan berkas tambahan BERKAS_SISWA)
  const handleRunBatchUpload = async () => {
    if (batchQueue.length === 0 || isBatchRunning) return;

    const unassignedCount = batchQueue.filter(q => !q.targetDocKey).length;
    if (unassignedCount > 0) {
      showToast('error', `Ada ${unassignedCount} file yang belum dipilih jenis dokumennya. Pilih dulu di dropdown masing-masing.`);
      return;
    }

    // Cek slot duplikat hanya untuk slot kolom tunggal SISWA (berkas tambahan __custom__:* boleh lebih dari satu)
    const seenKeys = new Set<string>();
    let hasDuplicate = false;
    for (const q of batchQueue) {
      if (q.targetDocKey.startsWith(CUSTOM_DOC_PREFIX)) continue;
      if (seenKeys.has(q.targetDocKey)) {
        hasDuplicate = true;
        break;
      }
      seenKeys.add(q.targetDocKey);
    }
    if (hasDuplicate) {
      showToast('error', 'Ada 2 file mengarah ke kolom dokumen yang sama. Pastikan setiap file memilih slot berbeda.');
      return;
    }

    setIsBatchRunning(true);
    const itemsToProcess = [...batchQueue];
    const concurrency = 3;
    let cursor = 0;
    let successCount = 0;
    const failedItems: BatchUploadDraftItem[] = [];

    const worker = async () => {
      while (cursor < itemsToProcess.length) {
        const currentIdx = cursor++;
        const item = itemsToProcess[currentIdx];
        let ok = false;

        if (item.targetDocKey.startsWith(CUSTOM_DOC_PREFIX)) {
          const category = item.targetDocKey.slice(CUSTOM_DOC_PREFIX.length) || 'Berkas Tambahan';
          const title = (item.customTitle || deriveTitleFromFilename(item.file.name) || 'Berkas Tambahan').trim();
          ok = await uploadCustomDocFileInternal(item.file, title, category);
        } else {
          const cfg = ALL_SINGLE_SLOT_CONFIGS.find(d => String(d.key) === item.targetDocKey);
          if (cfg) {
            ok = await uploadSingleStandardFile(cfg, item.file);
          }
        }

        if (ok) {
          successCount++;
          if (item.previewUrl) {
            try { URL.revokeObjectURL(item.previewUrl); } catch {}
          }
          if (isMountedRef.current) {
            setBatchQueue(prev => prev.filter(q => q.id !== item.id));
          }
        } else {
          failedItems.push(item);
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, itemsToProcess.length) }, () => worker()));
      if (isMountedRef.current) {
        setBatchQueue(failedItems);
        if (failedItems.length === 0) {
          showToast('success', `Mantap! ${successCount} berkas selesai diunggah sekaligus ke Google Drive & Spreadsheet.`);
        } else {
          showToast('error', `${successCount} berhasil, ${failedItems.length} berkas gagal — Anda bisa coba klik Unggah ulang.`);
        }
      }
    } finally {
      if (isMountedRef.current) setIsBatchRunning(false);
    }
  };

  // Save manual URL link
  const handleSaveManualUrl = async (docConfig: DocItemConfig) => {
    const url = manualUrlInput[String(docConfig.key)]?.trim();
    if (!url) return;

    const isPasFoto = docConfig.key === 'fotoUrl' || docConfig.key === 'pasFoto' || String(docConfig.key).toLowerCase().includes('foto');
    const sheetCol = DOC_KEY_TO_SHEET_COLUMN[String(docConfig.key)] || String(docConfig.key);
    const updatePayload: Record<string, any> = {
      [docConfig.key]: url,
      [sheetCol]: url,
      updatedAt: new Date().toISOString()
    };

    if (isPasFoto) {
      updatePayload['PasFoto'] = url;
      updatePayload['pasFoto'] = url;
      updatePayload['fotoUrl'] = url;
    }

    updateStudent(liveStudent.id, updatePayload, { skipPush: true });
    setManualUrlInput(prev => ({ ...prev, [String(docConfig.key)]: '' }));
    void flushStudentRowSync(liveStudent, { [sheetCol]: url });

    const stdBerkasId = buildBerkasSiswaId(liveStudent, String(docConfig.key));
    const stdRowPayload = createBerkasSiswaRowPayload(liveStudent, {
      berkasId: stdBerkasId,
      category: docConfig.category,
      docName: getDocDisplayTitle(docConfig),
      fileUrl: url,
      fileType: 'link',
      keterangan: 'Berkas Resmi Siswa',
      uploadedBy: 'Admin'
    });
    void upsertBerkasSiswaRow(stdRowPayload);

    showToast('success', `Tautan ${docConfig.shortLabel} berhasil disimpan!`);
  };

  // Remove standard or social document
  const handleRemoveDoc = async (docConfig: DocItemConfig) => {
    const result = await Swal.fire({
      title: 'Hapus Berkas?',
      text: `Apakah Anda yakin ingin menghapus berkas ${docConfig.label} untuk siswa ${liveStudent.name}?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    });

    if (!result.isConfirmed) return;

    const isPasFoto = docConfig.key === 'fotoUrl' || docConfig.key === 'pasFoto';
    const sheetCol = DOC_KEY_TO_SHEET_COLUMN[String(docConfig.key)] || String(docConfig.key);
    const updatePayload: Record<string, any> = {
      [docConfig.key]: '',
      [sheetCol]: '',
      updatedAt: new Date().toISOString()
    };

    if (isPasFoto) {
      updatePayload['PasFoto'] = '';
      updatePayload['pasFoto'] = '';
      updatePayload['fotoUrl'] = '';
    }

    updateStudent(liveStudent.id, updatePayload, { skipPush: true });
    void flushStudentRowSync(liveStudent, { [sheetCol]: '' });
    void deleteCustomDocFromBerkasSiswa(buildBerkasSiswaId(liveStudent, String(docConfig.key)));
    showToast('info', `Tautan ${docConfig.shortLabel} dihapus.`);
  };

  // Upload custom document (to Drive + row in Sheet BERKAS_SISWA)
  const handleCustomDocFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const docTitle = customDocName.trim() || deriveTitleFromFilename(file.name);
    const category = customDocCategory || 'Berkas Tambahan';

    try {
      setIsCustomDocUploading(true);
      const ok = await uploadCustomDocFileInternal(file, docTitle, category);
      if (ok) {
        setCustomDocName('');
        setCustomDocUrl('');
        setIsAddingCustomDoc(false);
        showToast('success', `Berkas tambahan "${docTitle}" tersimpan ke Drive & Sheet BERKAS_SISWA.`);
      }
    } finally {
      if (isMountedRef.current) setIsCustomDocUploading(false);
      if (e.target) e.target.value = '';
    }
  };

  // Save custom doc link (to Sheet BERKAS_SISWA)
  const handleSaveCustomDocLink = async () => {
    const docTitle = customDocName.trim();
    const url = customDocUrl.trim();

    if (!docTitle) {
      Swal.fire({ icon: 'warning', title: 'Perhatian', text: 'Silakan masukkan nama berkas.' });
      return;
    }
    if (!url) {
      Swal.fire({ icon: 'warning', title: 'Perhatian', text: 'Silakan masukkan URL Google Drive.' });
      return;
    }

    const existingCustomDocs = Array.isArray(liveStudent.customDocs) ? liveStudent.customDocs : [];
    const existingBerkasRows = (db.get('berkas_siswa') as any[]) || [];
    const existingIdsSet = new Set<string>([
      ...existingCustomDocs.map(d => String(d.id || '').trim().toUpperCase()),
      ...existingBerkasRows.map(r => String(r?.BerkasID || r?.berkasId || r?.id || '').trim().toUpperCase())
    ]);

    const newCustomDoc = {
      id: buildBerkasSiswaId(liveStudent, docTitle, existingIdsSet),
      name: docTitle,
      url: url,
      uploadDate: new Date().toLocaleDateString('id-ID'),
      category: customDocCategory || 'Berkas Tambahan',
      fileType: 'link'
    };

    const updatedDocs = [...existingCustomDocs, newCustomDoc];

    updateStudent(liveStudent.id, { customDocs: updatedDocs, updatedAt: new Date().toISOString() }, { skipPush: true });
    setCustomDocName('');
    setCustomDocUrl('');
    setIsAddingCustomDoc(false);
    void syncCustomDocToBerkasSiswa(newCustomDoc, liveStudent);
    showToast('success', `Tautan "${docTitle}" disimpan ke Sheet BERKAS_SISWA.`);
  };

  // Delete custom doc (and remove matching row from Sheet BERKAS_SISWA)
  const handleDeleteCustomDoc = async (docId: string, docName: string) => {
    const res = await Swal.fire({
      title: 'Hapus Berkas?',
      text: `Hapus berkas "${docName}" dari daftar siswa dan Sheet BERKAS_SISWA?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal'
    });

    if (!res.isConfirmed) return;

    const existingCustomDocs = Array.isArray(liveStudent.customDocs) ? liveStudent.customDocs : [];
    const updatedDocs = existingCustomDocs.filter(d => d.id !== docId);

    updateStudent(liveStudent.id, { customDocs: updatedDocs, updatedAt: new Date().toISOString() }, { skipPush: true });
    void deleteCustomDocFromBerkasSiswa(docId);
    showToast('info', `Berkas "${docName}" dihapus.`);
  };

  // Filter docs by category & search
  const filteredDocs = activeTabCategory === 'SOSIAL'
    ? []
    : STUDENT_DOC_CONFIGS.filter(doc => {
        if (activeTabCategory === 'MISSING') {
          const val = getStudentDocValue(liveStudent, doc.key);
          const isPresent = Boolean(val && val.trim() !== '');
          const req = getStudentDocRequirement(String(doc.key), liveStudent);
          if (isPresent || !req.required) return false;
        } else if (activeTabCategory === 'IDENTITAS') {
          if (doc.category !== 'Identitas Pokok' && doc.category !== 'Identitas Siswa') return false;
        } else if (activeTabCategory === 'Pendukung Tambahan') {
          if (doc.category !== 'Pendukung Tambahan' && doc.category !== 'Mutasi & Legalitas') return false;
        } else if (activeTabCategory !== 'ALL' && doc.category !== activeTabCategory) {
          return false;
        }
        if (docSearchTerm) {
          const q = docSearchTerm.toLowerCase();
          return doc.label.toLowerCase().includes(q) || doc.description.toLowerCase().includes(q);
        }
        return true;
      });

  const filteredSupportDocs = (activeTabCategory === 'ALL' || activeTabCategory === 'SOSIAL')
    ? STUDENT_SUPPORT_DOC_CONFIGS.filter(doc => {
        if (!docSearchTerm) return true;
        const q = docSearchTerm.toLowerCase();
        return doc.label.toLowerCase().includes(q) || doc.description.toLowerCase().includes(q);
      })
    : [];

  const supportDocsUploadedCount = STUDENT_SUPPORT_DOC_CONFIGS.filter(d => {
    const val = getStudentDocValue(liveStudent, d.key);
    return Boolean(val && val.trim() !== '');
  }).length;

  const categories = [
    { id: 'ALL', label: `Semua Berkas (${STUDENT_DOC_CONFIGS.length})` },
    { id: 'MISSING', label: `Belum Ada & Wajib (${stats.missingRequiredCount})` },
    { id: 'IDENTITAS', label: 'Identitas Siswa & Pokok' },
    { id: 'Identitas Orang Tua', label: 'Identitas Orang Tua' },
    { id: 'Administrasi Pendaftaran', label: 'Form & Pernyataan' },
    { id: 'Riwayat Pendidikan', label: 'Ijazah, SKL & Rapor' },
    { id: 'Pendukung Tambahan', label: 'Pendukung & Mutasi' },
    { id: 'SOSIAL', label: `Sosial, KJP & Keluarga (${supportDocsUploadedCount}/${STUDENT_SUPPORT_DOC_CONFIGS.length})` }
  ];

  return (
    <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-md z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-200 print-modal-container">
      <div id="printable-area" className="bg-white rounded-3xl max-w-[97vw] 2xl:max-w-[1440px] w-full shadow-2xl overflow-hidden animate-in zoom-in-95 my-auto max-h-[96vh] flex flex-col border border-slate-200 printable-container print-modal-content print:border-none print:shadow-none print:max-h-none print:overflow-visible">
        {/* Modern Header Banner */}
        <div className="p-3 sm:px-5 sm:py-3.5 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white flex justify-between items-center gap-3 flex-shrink-0 relative overflow-hidden">
          <div className="absolute -right-10 -top-10 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
          
          <div className="flex items-center gap-3.5 sm:gap-4 relative z-10 min-w-0">
            <div className="w-13 h-13 sm:w-16 sm:h-16 rounded-2xl bg-white/10 backdrop-blur-md border-2 border-white/20 flex items-center justify-center text-white text-xl sm:text-2xl font-black flex-shrink-0 overflow-hidden shadow-lg relative">
              <span className="text-xl sm:text-2xl font-black">{liveStudent.name ? liveStudent.name.charAt(0).toUpperCase() : 'S'}</span>
              {photoUrl && (
                <img 
                  src={getGoogleDriveDirectImageUrl(photoUrl)} 
                  alt={liveStudent.name}
                  className="absolute inset-0 w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => { 
                    const imgEl = e.currentTarget;
                    const driveId = photoUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/)?.[1] || photoUrl.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1];
                    if (driveId && !imgEl.dataset.retried) {
                      imgEl.dataset.retried = 'true';
                      imgEl.src = `https://drive.google.com/thumbnail?id=${driveId}&sz=w800`;
                    } else {
                      imgEl.style.display = 'none';
                    }
                  }}
                />
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] sm:text-[11px] font-black tracking-wide">
                  {formatClassLabel(liveStudent.class, true)}
                </span>
                <span className="text-xs text-slate-300 font-mono">
                  NIS: {liveStudent.nis || '-'} • NISN: {liveStudent.nisn || '-'}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white/10 text-slate-200 text-[10px] font-bold">
                  Kondisi: {liveStudent.statusYatim || 'Lengkap'}
                </span>
                {isBelumDapodik && (
                  <span className="px-2 py-0.5 rounded-md bg-sky-500/25 text-sky-200 border border-sky-400/40 text-[10px] font-black">
                    Belum Dapodik (S.Pindah Wajib)
                  </span>
                )}
              </div>
              <h2 className="text-lg sm:text-2xl font-black mt-1 tracking-tight text-white truncate">
                {liveStudent.name}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-300/90 mt-0.5 truncate">
                Ayah: <span className="text-white font-semibold">{liveStudent.namaAyah || '-'}</span> ({ayahDead ? 'Almarhum' : 'Masih Hidup'}) • Ibu: <span className="text-white font-semibold">{liveStudent.namaIbu || '-'}</span> ({ibuDead ? 'Almarhumah' : 'Masih Hidup'})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 relative z-10 shrink-0">
            {(onPrevStudent || onNextStudent) && (
              <div className="hidden sm:flex items-center gap-1 bg-white/10 p-1 rounded-2xl border border-white/10">
                <button
                  type="button"
                  disabled={!onPrevStudent}
                  onClick={() => handleStepStudent(onPrevStudent)}
                  className="p-1.5 rounded-xl hover:bg-white/15 text-white disabled:opacity-35 transition cursor-pointer"
                  title="Siswa Sebelumnya"
                >
                  <ChevronLeft size={16} />
                </button>
                {studentPositionLabel && (
                  <span className="px-2 text-[10px] font-black text-amber-200 tabular-nums">
                    {studentPositionLabel}
                  </span>
                )}
                <button
                  type="button"
                  disabled={!onNextStudent}
                  onClick={() => handleStepStudent(onNextStudent)}
                  className="p-1.5 rounded-xl hover:bg-white/15 text-white disabled:opacity-35 transition cursor-pointer"
                  title="Siswa Berikutnya"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}

            <button
              onClick={handleFinishAndSave}
              className="w-9 h-9 rounded-2xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition active:scale-95 border border-white/10 cursor-pointer"
              title="Tutup & Sinkronkan"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Live Completeness Status Bar */}
        <div className="px-4 sm:px-5 py-2 bg-slate-50 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={cn(
              "w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs border shadow-xs",
              stats.isComplete 
                ? "bg-emerald-100 border-emerald-200 text-emerald-800" 
                : "bg-amber-100 border-amber-300 text-amber-900"
            )}>
              {stats.percent}%
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black text-slate-800 uppercase tracking-wide">
                  Status Validasi:
                </span>
                <span className={cn(
                  "px-2 py-0.5 rounded-full text-[10px] font-black border",
                  stats.isComplete 
                    ? "bg-emerald-100 border-emerald-300 text-emerald-800" 
                    : "bg-amber-100 border-amber-300 text-amber-900"
                )}>
                  {stats.isComplete ? 'SEMUA BERKAS WAJIB TERPENUHI' : `KURANG ${stats.missingRequiredCount} BERKAS WAJIB`}
                </span>
                <span className="text-[11px] text-slate-500">
                  ({stats.requiredUploaded}/{stats.requiredTotal} wajib • Total: <strong className="text-slate-800">{stats.uploadedCount} berkas</strong>)
                </span>
                {activeUploadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-200 flex items-center gap-1">
                    <RefreshCw size={10} className="animate-spin" />
                    <span>{activeUploadCount} Mengunggah...</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setIsAddingCustomDoc(true);
                setTimeout(() => customSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
              }}
              className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
            >
              <PlusCircle size={13} />
              <span>+ Berkas Lainnya</span>
            </button>

            <button
              onClick={() => triggerPrint()}
              className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Printer size={13} />
              <span>Cetak Rekap</span>
            </button>
          </div>
        </div>

        {/* Inline Non-Blocking Toast Feedback (menggantikan popup Swal berulang) */}
        {inlineToast && (
          <div
            className={cn(
              "px-5 py-2 text-xs font-bold flex items-center justify-between gap-2 border-b animate-in fade-in duration-150",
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
            <button onClick={() => setInlineToast(null)} className="opacity-60 hover:opacity-100">
              <X size={13} />
            </button>
          </div>
        )}

        {/* Category Filter & Search Inside Modal */}
        <div className="px-4 sm:px-5 py-2.5 bg-white border-b border-slate-100 flex flex-col lg:flex-row justify-between items-center gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap w-full lg:w-auto">
            {categories.map(cat => (
              <button
                key={cat.id}
                onClick={() => setActiveTabCategory(cat.id)}
                className={cn(
                  "px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all whitespace-nowrap active:scale-95 cursor-pointer",
                  activeTabCategory === cat.id 
                    ? (cat.id === 'MISSING' ? "bg-amber-500 text-slate-950 font-black shadow-xs" : "bg-slate-900 text-white shadow-xs")
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                )}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-56 shrink-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
            <input
              type="text"
              placeholder="Cari jenis dokumen..."
              value={docSearchTerm}
              onChange={(e) => setDocSearchTerm(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
            />
          </div>
        </div>

        {/* Document Grid Body */}
        <div className="p-3 sm:p-4 space-y-3.5 overflow-y-auto flex-1 bg-slate-50/50">
          {/* ZONA DROP KILAT MULTI-FILE & CTRL+V */}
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
                enqueueFilesToBatch(e.dataTransfer.files);
              }
            }}
            className={cn(
              "rounded-2xl border-2 border-dashed px-3.5 py-2.5 transition-all",
              isBatchDragOver
                ? "bg-indigo-50 border-indigo-500 shadow-sm scale-[1.005]"
                : "bg-gradient-to-r from-indigo-50/60 via-white to-amber-50/60 border-indigo-200/80"
            )}
          >
            <input
              ref={batchFileInputRef}
              type="file"
              multiple
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) enqueueFilesToBatch(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center flex-shrink-0 shadow-xs">
                  <Zap size={17} />
                </div>
                <div>
                  <div className="text-xs font-black text-slate-900 flex items-center gap-1.5 flex-wrap">
                    <span>Upload Cepat Multi-Berkas</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                      Paralel 3× Lebih Cepat
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => batchFileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition flex items-center justify-center gap-1.5 shrink-0 shadow-xs active:scale-95 cursor-pointer"
              >
                <Upload size={13} />
                <span>Pilih Banyak File</span>
              </button>
            </div>

            {batchQueue.length > 0 && (() => {
              const unassignedCount = batchQueue.filter(q => !q.targetDocKey).length;
              const keyCounts: Record<string, number> = {};
              batchQueue.forEach(q => {
                if (q.targetDocKey && !q.targetDocKey.startsWith(CUSTOM_DOC_PREFIX)) {
                  keyCounts[q.targetDocKey] = (keyCounts[q.targetDocKey] || 0) + 1;
                }
              });
              const hasDuplicates = Object.values(keyCounts).some(c => c > 1);
              return (
                <div className="mt-3 pt-3 border-t border-indigo-100 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-indigo-900 flex items-center gap-1.5">
                      <ClipboardPaste size={13} />
                      <span>
                        {batchQueue.length} File Siap Diunggah
                        {unassignedCount > 0 && (
                          <span className="ml-1.5 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px]">
                            {unassignedCount} belum dipilih slotnya
                          </span>
                        )}
                        {hasDuplicates && (
                          <span className="ml-1.5 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px]">
                            Ada slot ganda!
                          </span>
                        )}
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBatchRunning}
                        onClick={() => {
                          revokeDraftPreviews(batchQueue);
                          setBatchQueue([]);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-45 cursor-pointer"
                      >
                        Batal Antrean
                      </button>
                      <button
                        type="button"
                        disabled={isBatchRunning || unassignedCount > 0 || hasDuplicates}
                        onClick={handleRunBatchUpload}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
                        title={
                          unassignedCount > 0
                            ? 'Pilih dulu jenis dokumen untuk file yang masih kosong'
                            : hasDuplicates
                            ? 'Pastikan tidak ada 2 file ke slot dokumen yang sama'
                            : 'Unggah seluruh berkas di antrean secara paralel'
                        }
                      >
                        {isBatchRunning ? (
                          <>
                            <RefreshCw size={12} className="animate-spin" />
                            <span>Mengunggah Paralel...</span>
                          </>
                        ) : (
                          <>
                            <CloudUpload size={13} />
                            <span>
                              {unassignedCount > 0
                                ? `Pilih Dulu Tujuan (${unassignedCount})`
                                : `Unggah Semua (${batchQueue.length})`}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {batchQueue.map(item => {
                      const isMissingTarget = !item.targetDocKey;
                      const isDuplicateTarget = Boolean(item.targetDocKey && keyCounts[item.targetDocKey] > 1);
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "flex items-center justify-between gap-2.5 p-2 rounded-xl bg-white border shadow-2xs text-xs",
                            isDuplicateTarget
                              ? "border-rose-300 bg-rose-50/40"
                              : isMissingTarget
                              ? "border-amber-300 bg-amber-50/40"
                              : "border-indigo-100"
                          )}
                        >
                          {/* Thumbnail Preview (untuk melihat isi foto bila nama file acak dari WA/HP) */}
                          <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center flex-shrink-0 overflow-hidden">
                            {item.previewUrl ? (
                              <img
                                src={item.previewUrl}
                                alt={item.file.name}
                                className="w-full h-full object-cover cursor-pointer"
                                title="Klik untuk perbesar pratinjau"
                                onClick={() =>
                                  onPreviewDoc({
                                    title: `Pratinjau: ${item.file.name}`,
                                    url: item.previewUrl!,
                                    studentName: liveStudent.name
                                  })
                                }
                              />
                            ) : (
                              <FileText size={18} className="text-rose-500" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-slate-800 truncate text-[11px]">{item.file.name}</p>
                            {item.targetDocKey.startsWith(CUSTOM_DOC_PREFIX) ? (
                              <input
                                type="text"
                                value={item.customTitle ?? deriveTitleFromFilename(item.file.name)}
                                disabled={isBatchRunning}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setBatchQueue(prev =>
                                    prev.map(q => q.id === item.id ? { ...q, customTitle: val } : q)
                                  );
                                }}
                                placeholder="Nama berkas di Sheet BERKAS_SISWA..."
                                className="mt-1 w-full px-2 py-0.5 bg-purple-50 border border-purple-200 rounded-md text-[10px] font-bold text-purple-900 focus:outline-none focus:border-purple-500"
                              />
                            ) : (
                              <p className="text-[10px] text-slate-500">
                                {formatBytesShort(item.file.size)} •{' '}
                                {isDuplicateTarget ? (
                                  <span className="text-rose-600 font-bold">Slot sama dengan file lain!</span>
                                ) : item.autoMatched ? (
                                  <span className="text-emerald-700 font-bold">✓ Terdeteksi dari nama</span>
                                ) : isMissingTarget ? (
                                  <span className="text-amber-700 font-bold">Pilih jenis dokumen →</span>
                                ) : (
                                  <span className="text-indigo-700 font-bold">✓ Siap diunggah</span>
                                )}
                              </p>
                            )}
                          </div>

                          <select
                            value={item.targetDocKey}
                            disabled={isBatchRunning}
                            onChange={(e) => {
                              const newKey = e.target.value;
                              setBatchQueue(prev =>
                                prev.map(q =>
                                  q.id === item.id
                                    ? {
                                        ...q,
                                        targetDocKey: newKey,
                                        customTitle:
                                          newKey.startsWith(CUSTOM_DOC_PREFIX) && !q.customTitle
                                            ? deriveTitleFromFilename(q.file.name)
                                            : q.customTitle
                                      }
                                    : q
                                )
                              );
                            }}
                            className={cn(
                              "px-2 py-1.5 rounded-lg border text-[11px] font-bold max-w-[165px]",
                              isDuplicateTarget
                                ? "border-rose-400 bg-rose-50 text-rose-800"
                                : isMissingTarget
                                ? "border-amber-400 bg-amber-50 text-amber-900"
                                : item.targetDocKey.startsWith(CUSTOM_DOC_PREFIX)
                                ? "border-purple-300 bg-purple-50 text-purple-900"
                                : "border-slate-200 bg-slate-50 text-slate-800"
                            )}
                          >
                            <option value="">-- Pilih Jenis --</option>
                            <optgroup label="17 Berkas Resmi Utama">
                              {STUDENT_DOC_CONFIGS.map(d => (
                                <option key={String(d.key)} value={String(d.key)}>{d.shortLabel}</option>
                              ))}
                            </optgroup>
                            <optgroup label="5 Berkas Sosial &amp; Keluarga (SISWA)">
                              {STUDENT_SUPPORT_DOC_CONFIGS.map(d => (
                                <option key={String(d.key)} value={String(d.key)}>{d.shortLabel}</option>
                              ))}
                            </optgroup>
                            <optgroup label="Berkas Tambahan (Multi-Baris BERKAS_SISWA)">
                              {CUSTOM_CATEGORY_OPTIONS.map(opt => (
                                <option key={opt.value} value={`${CUSTOM_DOC_PREFIX}${opt.value}`}>
                                  {opt.shortLabel}
                                </option>
                              ))}
                            </optgroup>
                          </select>

                          <button
                            type="button"
                            disabled={isBatchRunning}
                            onClick={() => {
                              if (item.previewUrl) {
                                try { URL.revokeObjectURL(item.previewUrl); } catch {}
                              }
                              setBatchQueue(prev => prev.filter(q => q.id !== item.id));
                            }}
                            className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
                            title="Hapus dari antrean"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* STANDARD 17 DOCUMENTS + 5 SOCIAL/FAMILY DOCUMENTS */}
          <div className="space-y-6">
            {filteredDocs.length === 0 && filteredSupportDocs.length === 0 ? (
              <div className="p-8 bg-white rounded-2xl border border-slate-200 text-center text-xs text-slate-500 font-semibold">
                {activeTabCategory === 'MISSING'
                  ? 'Semua dokumen wajib untuk siswa ini sudah terpenuhi!'
                  : 'Tidak ada jenis dokumen yang cocok dengan pencarian Anda.'}
              </div>
            ) : (
              <>
                {filteredDocs.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
                    {filteredDocs.map(doc => {
                      const docKeyStr = String(doc.key);
                      const currentVal = getStudentDocValue(liveStudent, doc.key);
                      const isPresent = Boolean(currentVal && currentVal.trim() !== '');
                      const req = getStudentDocRequirement(docKeyStr, liveStudent);
                      const slotJob = uploadingSlots[docKeyStr];
                      const isBusy = Boolean(slotJob);
                      const isDragged = dragOverSlot === docKeyStr;
                      const currentMode = activeUrlTab[docKeyStr] || 'file';

                      return (
                        <div 
                          key={docKeyStr}
                          title={req.reason}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOverSlot(docKeyStr);
                          }}
                          onDragLeave={(e) => {
                            e.stopPropagation();
                            setDragOverSlot(prev => (prev === docKeyStr ? null : prev));
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOverSlot(null);
                            const droppedFile = e.dataTransfer?.files?.[0];
                            if (droppedFile) {
                              void uploadSingleStandardFile(doc, droppedFile);
                            }
                          }}
                          className={cn(
                            "p-2.5 rounded-2xl border transition-all duration-200 flex flex-col justify-between gap-2 shadow-2xs hover:shadow-xs",
                            isDragged
                              ? "bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300 scale-[1.01]"
                              : isPresent 
                                ? "bg-white border-emerald-200/90" 
                                : req.required 
                                  ? "bg-amber-50/70 border-amber-300" 
                                  : "bg-white border-slate-200/80"
                          )}
                        >
                          {/* Header */}
                          <div className="space-y-1">
                            <div className="flex items-start justify-between gap-1.5">
                              <span className="font-black text-slate-900 text-[11px] leading-snug line-clamp-1">
                                {doc.label}
                              </span>
                              {isBusy ? (
                                <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-300 font-bold text-[9px] flex items-center gap-1 flex-shrink-0">
                                  <RefreshCw size={9} className="animate-spin" />
                                  <span>{slotJob.stage === 'compressing' ? 'Kompres' : 'Upload'}</span>
                                </span>
                              ) : isPresent ? (
                                <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-[9px] flex items-center gap-0.5 flex-shrink-0">
                                  <CheckCircle2 size={10} className="text-emerald-600" />
                                  <span>Ada</span>
                                </span>
                              ) : (
                                <span className={cn(
                                  "px-1.5 py-0.5 rounded-full font-bold text-[9px] flex items-center gap-0.5 flex-shrink-0 border",
                                  req.required 
                                    ? "bg-amber-100 border-amber-300 text-amber-800" 
                                    : "bg-slate-100 border-slate-200 text-slate-500"
                                )}>
                                  <AlertCircle size={9} />
                                  <span>{req.required ? 'Belum' : 'Kosong'}</span>
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 flex-wrap">
                              <span className={cn(
                                "px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-tight border",
                                req.badgeType === 'mandatory'
                                  ? "bg-rose-100 border-rose-200 text-rose-700"
                                  : req.required
                                    ? "bg-amber-100 border-amber-300 text-amber-800"
                                    : "bg-slate-100 border-slate-200 text-slate-600"
                              )}>
                                {req.ruleLabel}
                              </span>
                            </div>
                          </div>

                          {/* Content & Action Area */}
                          {isPresent ? (
                            <div className="px-2 py-1.5 bg-slate-50 rounded-xl border border-slate-200/80 flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 overflow-hidden">
                                <div className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                                  <FileText size={12} />
                                </div>
                                <span className="text-[10px] font-bold text-slate-700 truncate">
                                  Tersimpan
                                </span>
                              </div>

                              <div className="flex items-center gap-1 flex-shrink-0">
                                <button
                                  onClick={() => onPreviewDoc({ title: doc.label, url: currentVal, studentName: liveStudent.name })}
                                  className="p-1.5 rounded-lg bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 transition shadow-2xs cursor-pointer"
                                  title="Lihat Berkas"
                                >
                                  <Eye size={12} />
                                </button>
                                
                                {!currentVal?.startsWith('data:') && (
                                  <a
                                    href={currentVal}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 transition shadow-2xs"
                                    title="Buka di Tab Google Drive"
                                  >
                                    <ExternalLink size={12} />
                                  </a>
                                )}

                                <button
                                  onClick={() => handleRemoveDoc(doc)}
                                  className="p-1.5 rounded-lg bg-white border border-slate-200 text-rose-600 hover:bg-rose-50 transition shadow-2xs cursor-pointer"
                                  title="Hapus Berkas Ini"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              {currentMode === 'file' ? (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="file"
                                    accept="image/*,application/pdf"
                                    ref={el => { fileInputRefs.current[docKeyStr] = el; }}
                                    onChange={(e) => handleFileUpload(doc, e)}
                                    className="hidden"
                                  />
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => fileInputRefs.current[docKeyStr]?.click()}
                                    className="flex-1 py-1.5 px-2 rounded-xl border border-dashed border-amber-300 hover:border-amber-500 bg-amber-50/50 hover:bg-amber-100/60 text-amber-900 text-[10px] font-bold transition flex items-center justify-center gap-1 active:scale-98 disabled:opacity-60 shadow-2xs cursor-pointer truncate"
                                    title="Klik atau seret PDF/Foto langsung ke kartu ini"
                                  >
                                    {isBusy ? (
                                      <>
                                        <RefreshCw size={11} className="animate-spin text-amber-600 shrink-0" />
                                        <span className="truncate">
                                          {slotJob.stage === 'compressing' ? 'Kompres...' : 'Upload...'}
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <CloudUpload size={12} className="text-amber-600 shrink-0" />
                                        <span className="truncate">Upload / Drop</span>
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setActiveUrlTab(prev => ({ ...prev, [docKeyStr]: 'link' }))}
                                    className="px-2 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold transition shrink-0 cursor-pointer"
                                    title="Tempel Link Google Drive"
                                  >
                                    Link
                                  </button>
                                </div>
                              ) : (
                                <div className="flex gap-1">
                                  <input
                                    type="url"
                                    placeholder="Link Drive..."
                                    value={manualUrlInput[docKeyStr] || ''}
                                    onChange={(e) => setManualUrlInput(prev => ({ ...prev, [docKeyStr]: e.target.value }))}
                                    className="flex-1 min-w-0 px-2 py-1.5 bg-white border border-slate-200 rounded-xl text-[10px] text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleSaveManualUrl(doc)}
                                    className="px-2 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[10px] font-bold shadow-xs active:scale-95 cursor-pointer shrink-0"
                                  >
                                    OK
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setActiveUrlTab(prev => ({ ...prev, [docKeyStr]: 'file' }))}
                                    className="px-1.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-[10px] font-bold cursor-pointer shrink-0"
                                    title="Kembali ke Upload File"
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {filteredSupportDocs.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-black uppercase tracking-wider text-sky-900 flex items-center gap-1.5">
                        <Sparkles size={14} className="text-sky-600" />
                        <span>Berkas Sosial, KJP &amp; Keluarga</span>
                      </h3>
                      <span className="text-[11px] text-slate-500">
                        SKTM, Kartu KJP Plus, Rekening Bank DKI &amp; Akta Kematian Orang Tua
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
                      {filteredSupportDocs.map(doc => {
                        const docKeyStr = String(doc.key);
                        const currentVal = getStudentDocValue(liveStudent, doc.key);
                        const isPresent = Boolean(currentVal && currentVal.trim() !== '');
                        const req = getSupportDocRequirement(docKeyStr, liveStudent);
                        const slotJob = uploadingSlots[docKeyStr];
                        const isBusy = Boolean(slotJob);
                        const isDragged = dragOverSlot === docKeyStr;
                        const currentMode = activeUrlTab[docKeyStr] || 'file';

                        return (
                          <div
                            key={docKeyStr}
                            title={req.reason}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverSlot(docKeyStr);
                            }}
                            onDragLeave={(e) => {
                              e.stopPropagation();
                              setDragOverSlot(prev => (prev === docKeyStr ? null : prev));
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverSlot(null);
                              const droppedFile = e.dataTransfer?.files?.[0];
                              if (droppedFile) {
                                void uploadSingleStandardFile(doc, droppedFile);
                              }
                            }}
                            className={cn(
                              "p-2.5 rounded-2xl border transition-all duration-200 flex flex-col justify-between gap-2 shadow-2xs hover:shadow-xs",
                              isDragged
                                ? "bg-sky-50 border-sky-500 ring-2 ring-sky-300 scale-[1.01]"
                                : isPresent
                                  ? "bg-white border-emerald-200/90"
                                  : req.badgeType === 'conditional'
                                    ? "bg-sky-50/50 border-sky-300"
                                    : "bg-white border-slate-200/80"
                            )}
                          >
                            <div className="space-y-1">
                              <div className="flex items-start justify-between gap-1.5">
                                <span className="font-black text-slate-900 text-[11px] leading-snug line-clamp-1">{doc.label}</span>
                                {isBusy ? (
                                  <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-300 font-bold text-[9px] flex items-center gap-1 flex-shrink-0">
                                    <RefreshCw size={9} className="animate-spin" />
                                    <span>{slotJob.stage === 'compressing' ? 'Kompres' : 'Upload'}</span>
                                  </span>
                                ) : isPresent ? (
                                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-[9px] flex items-center gap-0.5 flex-shrink-0">
                                    <CheckCircle2 size={10} className="text-emerald-600" />
                                    <span>Ada</span>
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-full font-bold text-[9px] flex items-center gap-0.5 flex-shrink-0 border bg-slate-100 border-slate-200 text-slate-500">
                                    <AlertCircle size={9} />
                                    <span>Opsional</span>
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 flex-wrap">
                                <span className={cn(
                                  "px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-tight border",
                                  req.badgeType === 'conditional'
                                    ? "bg-sky-100 border-sky-300 text-sky-800"
                                    : "bg-slate-100 border-slate-200 text-slate-600"
                                )}>
                                  {req.ruleLabel}
                                </span>
                              </div>
                            </div>

                            {isPresent ? (
                              <div className="px-2 py-1.5 bg-slate-50 rounded-xl border border-slate-200/80 flex items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5 overflow-hidden">
                                  <div className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0">
                                    <FileText size={12} />
                                  </div>
                                  <span className="text-[10px] font-bold text-slate-700 truncate">Tersimpan</span>
                                </div>
                                <div className="flex items-center gap-1 flex-shrink-0">
                                  <button
                                    onClick={() => onPreviewDoc({ title: doc.label, url: currentVal, studentName: liveStudent.name })}
                                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-indigo-600 hover:bg-indigo-50 transition shadow-2xs cursor-pointer"
                                    title="Lihat Berkas"
                                  >
                                    <Eye size={12} />
                                  </button>
                                  {!currentVal?.startsWith('data:') && (
                                    <a
                                      href={currentVal}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 transition shadow-2xs"
                                      title="Buka di Tab Google Drive"
                                    >
                                      <ExternalLink size={12} />
                                    </a>
                                  )}
                                  <button
                                    onClick={() => handleRemoveDoc(doc)}
                                    className="p-1.5 rounded-lg bg-white border border-slate-200 text-rose-600 hover:bg-rose-50 transition shadow-2xs cursor-pointer"
                                    title="Hapus Berkas Ini"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                {currentMode === 'file' ? (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="file"
                                      accept="image/*,application/pdf"
                                      ref={el => { fileInputRefs.current[docKeyStr] = el; }}
                                      onChange={(e) => handleFileUpload(doc, e)}
                                      className="hidden"
                                    />
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => fileInputRefs.current[docKeyStr]?.click()}
                                      className="flex-1 py-1.5 px-2 rounded-xl border border-dashed border-sky-300 hover:border-sky-500 bg-sky-50/50 hover:bg-sky-100/60 text-sky-900 text-[10px] font-bold transition flex items-center justify-center gap-1 active:scale-98 disabled:opacity-60 shadow-2xs cursor-pointer truncate"
                                      title="Klik atau seret PDF/Foto langsung ke kartu ini"
                                    >
                                      {isBusy ? (
                                        <>
                                          <RefreshCw size={11} className="animate-spin text-sky-600 shrink-0" />
                                          <span className="truncate">
                                            {slotJob.stage === 'compressing' ? 'Kompres...' : 'Upload...'}
                                          </span>
                                        </>
                                      ) : (
                                        <>
                                          <CloudUpload size={12} className="text-sky-600 shrink-0" />
                                          <span className="truncate">Upload / Drop</span>
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setActiveUrlTab(prev => ({ ...prev, [docKeyStr]: 'link' }))}
                                      className="px-2 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold transition shrink-0 cursor-pointer"
                                      title="Tempel Link Google Drive"
                                    >
                                      Link
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex gap-1">
                                    <input
                                      type="url"
                                      placeholder="Link Drive..."
                                      value={manualUrlInput[docKeyStr] || ''}
                                      onChange={(e) => setManualUrlInput(prev => ({ ...prev, [docKeyStr]: e.target.value }))}
                                      className="flex-1 min-w-0 px-2 py-1.5 bg-white border border-slate-200 rounded-xl text-[10px] text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleSaveManualUrl(doc)}
                                      className="px-2 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-[10px] font-bold shadow-xs active:scale-95 cursor-pointer shrink-0"
                                    >
                                      OK
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setActiveUrlTab(prev => ({ ...prev, [docKeyStr]: 'file' }))}
                                      className="px-1.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-[10px] font-bold cursor-pointer shrink-0"
                                      title="Kembali ke Upload File"
                                    >
                                      <X size={11} />
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {/* ARSIP RAPOR PER KELAS & SEMESTER (MULTI-ROW SHEET BERKAS_RAPOR) */}
                {(activeTabCategory === 'ALL' || activeTabCategory === 'Riwayat Pendidikan') && (
                  <div className="pt-4 border-t border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-black uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                          <BookOpen size={15} className="text-indigo-600" />
                          <span>Riwayat Rapor per Kelas &amp; Semester (Sheet BERKAS_RAPOR)</span>
                          <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black">
                            {studentClassRapors.length} File
                          </span>
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Menyimpan scan/PDF rapor tiap kelas &amp; tiap semester tanpa menimpa rapor semester sebelumnya.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsAddingClassRapor(prev => !prev)}
                        className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <PlusCircle size={13} />
                        <span>{isAddingClassRapor ? 'Tutup Form' : '+ Upload Rapor Kelas/Semester'}</span>
                      </button>
                    </div>

                    {isAddingClassRapor && (
                      <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <div>
                            <label className="text-[10px] font-bold text-slate-600 block mb-1">Kelas</label>
                            <input
                              type="text"
                              value={raporKelasInput}
                              onChange={(e) => setRaporKelasInput(e.target.value)}
                              placeholder="Mis. 7A"
                              className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-600 block mb-1">Tahun Pelajaran</label>
                            <input
                              type="text"
                              value={raporTpInput}
                              onChange={(e) => setRaporTpInput(e.target.value)}
                              placeholder="2026/2027"
                              className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-600 block mb-1">Semester</label>
                            <select
                              value={raporSemInput}
                              onChange={(e) => setRaporSemInput(e.target.value as 'Ganjil' | 'Genap')}
                              className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800"
                            >
                              {RAPOR_SEMESTER_OPTIONS.map(s => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-600 block mb-1">Jenis Rapor</label>
                            <select
                              value={raporJenisInput}
                              onChange={(e) => setRaporJenisInput(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800"
                            >
                              {RAPOR_JENIS_OPTIONS.map(j => (
                                <option key={j} value={j}>{j}</option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div>
                          <input
                            ref={classRaporFileInputRef}
                            type="file"
                            accept="application/pdf,image/*"
                            onChange={handleUploadClassRaporInModal}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={isUploadingClassRapor}
                            onClick={() => classRaporFileInputRef.current?.click()}
                            className="w-full py-2 px-3 rounded-xl border border-dashed border-indigo-300 hover:border-indigo-500 bg-white text-indigo-800 text-xs font-bold flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
                          >
                            {isUploadingClassRapor ? (
                              <>
                                <RefreshCw size={14} className="animate-spin" />
                                <span>Mengunggah Rapor ke Drive &amp; BERKAS_RAPOR...</span>
                              </>
                            ) : (
                              <>
                                <CloudUpload size={14} />
                                <span>Pilih PDF / Scan Rapor ({formatClassLabel(raporKelasInput || liveStudent.class, true)} • {raporSemInput} {raporTpInput})</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {studentClassRapors.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                        {studentClassRapors.map(r => (
                          <div
                            key={r.BerkasRaporID}
                            className="p-3 bg-white rounded-2xl border border-indigo-200/80 shadow-2xs flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2.5 overflow-hidden">
                              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center flex-shrink-0">
                                <BookOpen size={15} />
                              </div>
                              <div className="overflow-hidden">
                                <p className="text-xs font-extrabold text-slate-900 truncate">{r.NamaDokumen}</p>
                                <p className="text-[10px] text-slate-500 truncate">
                                  {formatClassLabel(r.Kelas, true)} • {r.Semester} TP {r.TahunPelajaran} • {r.TanggalUpload || '-'}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() => onPreviewDoc({ title: r.NamaDokumen, url: r.FileUrl, studentName: liveStudent.name })}
                                className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                                title="Pratinjau Rapor"
                              >
                                <Eye size={13} />
                              </button>
                              <a
                                href={r.FileUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100"
                                title="Buka di Google Drive"
                              >
                                <ExternalLink size={13} />
                              </a>
                              <button
                                type="button"
                                onClick={() => void handleDeleteClassRaporInModal(r)}
                                className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Hapus Berkas Rapor"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 italic bg-white p-3.5 rounded-2xl text-center border border-dashed border-slate-200">
                        Belum ada arsip rapor per kelas/semester di Sheet BERKAS_RAPOR untuk siswa ini.
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* CUSTOM DOCUMENTS SECTION (MULTI-ROW SHEET BERKAS_SISWA) */}
          <div ref={customSectionRef} className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                  <Layers size={15} className="text-purple-600" />
                  <span>Berkas Tambahan Tanpa Batas (Sheet BERKAS_SISWA)</span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tambahkan sertifikat lomba, piagam, surat dokter, kartu BPJS/KIS, dll. Tersimpan rapi di tab <strong>BERKAS_SISWA</strong> (tanpa menambah kolom Sheet SISWA).
                </p>
              </div>

              {!isAddingCustomDoc && (
                <button
                  onClick={() => setIsAddingCustomDoc(true)}
                  className="px-3 py-1.5 rounded-xl bg-purple-50 text-purple-700 border border-purple-200 text-xs font-bold hover:bg-purple-100 transition flex items-center gap-1.5 shadow-2xs active:scale-95 cursor-pointer"
                >
                  <PlusCircle size={13} />
                  <span>Tambah Berkas</span>
                </button>
              )}
            </div>

            {isAddingCustomDoc && (
              <div className="p-4 bg-purple-50/80 border border-purple-200 rounded-2xl space-y-3 animate-in fade-in">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-purple-900">
                    Tambah Berkas Tambahan Baru (Auto Simpan ke BERKAS_SISWA)
                  </h4>
                  <button
                    onClick={() => setIsAddingCustomDoc(false)}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X size={15} />
                  </button>
                </div>

                {/* 1-Click Quick Name & Category Chips */}
                <div>
                  <span className="text-[10px] font-bold text-purple-800 block mb-1.5">
                    Pilih Cepat Jenis Berkas (Opsional — atau ketik sendiri di bawah):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {CUSTOM_DOC_PRESETS.map(preset => (
                      <button
                        key={preset.name}
                        type="button"
                        onClick={() => {
                          setCustomDocName(preset.name);
                          setCustomDocCategory(preset.category);
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer",
                          customDocName === preset.name
                            ? "bg-purple-600 text-white border-purple-600 shadow-2xs"
                            : "bg-white text-purple-800 border-purple-200 hover:bg-purple-100"
                        )}
                      >
                        + {preset.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Nama Berkas / Dokumen *
                    </label>
                    <input
                      type="text"
                      placeholder="Misal: Piagam Juara 1 OSN / Surat Dokter / Kartu BPJS"
                      value={customDocName}
                      onChange={(e) => setCustomDocName(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Kategori Berkas
                    </label>
                    <select
                      value={customDocCategory}
                      onChange={(e) => setCustomDocCategory(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
                    >
                      {CUSTOM_CATEGORY_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex gap-3 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setCustomDocMode('file')}
                      className={cn("pb-1 cursor-pointer", customDocMode === 'file' ? "text-purple-700 border-b-2 border-purple-600" : "text-slate-500")}
                    >
                      Upload File (PDF/Foto)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomDocMode('link')}
                      className={cn("pb-1 cursor-pointer", customDocMode === 'link' ? "text-purple-700 border-b-2 border-purple-600" : "text-slate-500")}
                    >
                      Input Link Google Drive
                    </button>
                  </div>

                  {customDocMode === 'file' ? (
                    <div>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        ref={customDocFileInputRef}
                        onChange={handleCustomDocFileUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={isCustomDocUploading}
                        onClick={() => customDocFileInputRef.current?.click()}
                        className="w-full py-2.5 px-3 rounded-xl border border-dashed border-purple-300 hover:border-purple-500 bg-white text-purple-800 text-xs font-bold transition flex items-center justify-center gap-2 active:scale-98 disabled:opacity-50 cursor-pointer"
                      >
                        {isCustomDocUploading ? (
                          <>
                            <RefreshCw size={14} className="animate-spin text-purple-600" />
                            <span>Mengunggah berkas ke Google Drive...</span>
                          </>
                        ) : (
                          <>
                            <CloudUpload size={14} className="text-purple-600" />
                            <span>Pilih File PDF / Foto untuk Disimpan</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        type="url"
                        placeholder="https://drive.google.com/file/d/..."
                        value={customDocUrl}
                        onChange={(e) => setCustomDocUrl(e.target.value)}
                        className="flex-1 px-3 py-2 bg-white border border-purple-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                      <button
                        type="button"
                        onClick={handleSaveCustomDocLink}
                        className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold shadow-xs active:scale-95 cursor-pointer"
                      >
                        Simpan Berkas
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Custom Docs List */}
            <div className="mt-3">
              {customDocsList.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
                  {customDocsList.map(cd => (
                    <div 
                      key={cd.id}
                      className="p-3 bg-white rounded-2xl border border-purple-200/90 shadow-2xs flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 overflow-hidden">
                        <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center flex-shrink-0">
                          <FileText size={16} />
                        </div>
                        <div className="overflow-hidden">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="text-xs font-extrabold text-slate-900 truncate">
                              {cd.name}
                            </p>
                            {cd.id && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[9px] font-bold border border-slate-200 truncate max-w-[140px]">
                                {cd.id}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-400 truncate">
                            {cd.category || 'Berkas Tambahan'} • {cd.uploadDate || '-'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          onClick={() => onPreviewDoc({ title: cd.name, url: cd.url, studentName: liveStudent.name })}
                          className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-purple-600 hover:bg-purple-50 transition cursor-pointer"
                          title="Lihat Berkas"
                        >
                          <Eye size={14} />
                        </button>

                        {!cd.url?.startsWith('data:') && (
                          <a
                            href={cd.url}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100 transition"
                            title="Buka Link Asli"
                          >
                            <ExternalLink size={14} />
                          </a>
                        )}

                        <button
                          onClick={() => handleDeleteCustomDoc(cd.id, cd.name)}
                          className="p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Hapus Berkas"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-400 italic bg-white p-4 rounded-2xl text-center border border-dashed border-slate-200">
                  Belum ada berkas tambahan khusus untuk siswa ini.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 px-6 bg-white border-t border-slate-200 flex flex-wrap justify-between items-center gap-3 flex-shrink-0">
          <div className="text-[11px] font-bold flex items-center gap-2">
            {sheetSyncState === 'saving' && (
              <span className="text-amber-700 flex items-center gap-1.5">
                <RefreshCw size={13} className="animate-spin text-amber-600" />
                <span>Menyimpan tautan ke Google Spreadsheet...</span>
              </span>
            )}
            {sheetSyncState === 'saved' && (
              <span className="text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 size={13} className="text-emerald-600" />
                <span>Semua perubahan tersimpan di Google Drive &amp; Spreadsheet</span>
              </span>
            )}
            {sheetSyncState === 'error' && (
              <span className="text-rose-700 flex items-center gap-1.5">
                <AlertCircle size={13} className="text-rose-600" />
                <span>Sinkronisasi Spreadsheet tertunda — klik Selesai &amp; Simpan untuk mencoba ulang</span>
              </span>
            )}
            {sheetSyncState === 'idle' && (
              <span className="text-slate-400 font-medium">
                Gambar otomatis dikompresi &amp; dikirim via biner paralel agar 3× lebih cepat
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {onPrevStudent && (
              <button
                type="button"
                onClick={() => handleStepStudent(onPrevStudent)}
                className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft size={14} />
                <span>Sebelumnya</span>
              </button>
            )}
            {onNextStudent && (
              <button
                type="button"
                onClick={() => handleStepStudent(onNextStudent)}
                className="px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-black rounded-xl transition flex items-center gap-1 cursor-pointer"
              >
                <span>Siswa Berikutnya</span>
                <ChevronRight size={14} />
              </button>
            )}
            <button
              onClick={handleFinishAndSave}
              disabled={isClosingSave || activeUploadCount > 0 || isBatchRunning || isCustomDocUploading}
              className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-black rounded-xl transition active:scale-95 shadow-md disabled:opacity-60 flex items-center gap-2 cursor-pointer"
            >
              {activeUploadCount > 0 || isBatchRunning || isCustomDocUploading ? (
                <>
                  <RefreshCw size={13} className="animate-spin" />
                  <span>Mengunggah ({activeUploadCount || 1})...</span>
                </>
              ) : isClosingSave ? (
                <>
                  <RefreshCw size={13} className="animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <span>Selesai &amp; Simpan</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
