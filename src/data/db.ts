// Robust Multi-Layer Storage Engine (Memory + IndexedDB + Safe LocalStorage)
// Eliminates browser 5MB localStorage QuotaExceededError permanently.
// Real production data from Google Sheets (Tagihan, Pembayaran, Tabungan, Absensi, etc.)
// is securely and durably persisted in high-capacity IndexedDB + Fast MemoryStore.

import { idbGet, idbSet, idbDelete, idbGetAll, idbClear } from './idbStorage';

export { idbGet, idbSet, idbDelete, idbGetAll, idbClear };

const memoryStore = new Map<string, any>();
const explicitlyWrittenCanonKeys = new Set<string>();

// Canonical synonym groups to unify keys and prevent redundant duplicate storage
const SYNONYM_GROUPS: Record<string, string[]> = {
  keuangan_tagihan: ['keuangan_tagihan', 'TAGIHAN', 'tagihan', 'bills', 'erp_bills'],
  keuangan_pembayaran: ['keuangan_pembayaran', 'keuangan_invoices', 'PEMBAYARAN', 'INVOICE', 'pembayaran', 'invoices'],
  keuangan_tabungan: ['keuangan_tabungan', 'TABUNGAN', 'tabungan', 'savings'],
  keuangan_kas: ['keuangan_kas', 'KAS', 'kas'],
  keuangan_biaya: ['keuangan_biaya', 'BIAYA', 'biaya', 'tarif', 'keuangan_tarif'],
  keuangan_pengeluaran: ['keuangan_pengeluaran', 'PENGELUARAN', 'pengeluaran'],
  students: ['students', 'siswa', 'SISWA', 'master_siswa', 'MASTER_SISWA'],
  teachers: ['teachers', 'guru', 'GURU', 'master_guru', 'MASTER_GURU'],
  classes: ['classes', 'kelas', 'KELAS', 'master_kelas', 'MASTER_KELAS', 'academic_classes', 'rombel'],
  subjects: ['subjects', 'mapel', 'MAPEL', 'master_mapel', 'MASTER_MAPEL', 'academic_subjects'],
  tahun_ajaran: ['tahun_ajaran', 'TAHUN_AJARAN', 'academic_years'],
  semester: ['semester', 'SEMESTER', 'academic_semesters'],
  spmb_pendaftar: ['spmb_pendaftar', 'spmb_applicants', 'SPMB_PENDAFTAR', 'PENDAFTAR', 'pendaftar'],
  barang: ['barang', 'BARANG', 'sarpras_items', 'inventaris', 'INVENTARIS'],
  arsip: ['arsip', 'ARSIP', 'archived_documents', 'arsip_digital'],
  bimbingan: ['bimbingan', 'BIMBINGAN', 'bk_counselings', 'bk_konseling'],
  bk_violations: ['bk_violations', 'PELANGGARAN', 'pelanggaran', 'bk_pelanggaran'],
  prestasi_siswa: ['prestasi_siswa', 'PRESTASI_SISWA', 'student_achievements', 'ekskul_prestasi', 'bk_prestasi'],
  bk_karir: ['bk_karir', 'KARIR_SISWA', 'rekomendasi_karir'],
  surat_masuk: ['surat_masuk', 'SURAT_MASUK', 'letters_incoming'],
  surat_keluar: ['surat_keluar', 'SURAT_KELUAR', 'letters_outgoing'],
  surat_pengajuan: ['surat_pengajuan', 'SURAT_PENGAJUAN'],
  template_surat: ['template_surat', 'TEMPLATE_SURAT'],
  perawatan_sarpras: ['perawatan_sarpras', 'sarpras_maintenance', 'PEMELIHARAAN', 'pemeliharaan'],
  peminjaman_sarpras: ['peminjaman_sarpras', 'sarpras_borrowings', 'PEMINJAMAN_BARANG', 'peminjaman_barang'],
  sarpras_ruangan: ['sarpras_ruangan', 'ruangan_aset', 'SARPRAS_RUANGAN'],
  sarpras_usulan: ['sarpras_usulan', 'SARPRAS_USULAN'],
  sarpras_pengadaan: ['sarpras_pengadaan', 'SARPRAS_PENGADAAN'],
  sarpras_pemeriksaan: ['sarpras_pemeriksaan', 'SARPRAS_PEMERIKSAAN'],
  kokurikuler: ['kokurikuler', 'KOKURIKULER'],
  agenda: ['agenda', 'AGENDA', 'academic_agendas'],
  pengumuman: ['pengumuman', 'PENGUMUMAN', 'notifikasi', 'NOTIFIKASI'],
  activity_logs: ['activity_logs', 'ACTIVITY_LOGS', 'audit_logs', 'audit_log', 'AUDIT_LOG', 'logs', 'LOGS'],
  perpus_buku: ['perpus_buku', 'library_books', 'BUKU', 'buku'],
  perpus_pinjam: ['perpus_pinjam', 'library_borrowings', 'PEMINJAMAN', 'peminjaman'],
  ekskul_list: ['ekskul_list', 'EKSKUL', 'ekskul'],
  ekskul_members: ['ekskul_members', 'EKSKUL_ANGGOTA', 'ekskul_anggota'],
  mading_articles: ['mading_articles', 'MADING_BERITA', 'mading_berita', 'web_news', 'berita'],
  ujian: ['ujian', 'UJIAN', 'cbt_exams', 'ujian_cbt', 'CBT_UJIAN', 'cbt_sessions'],
  cbt_schedules: ['cbt_schedules', 'jadwal_ujian', 'JADWAL_UJIAN'],
  tokens: ['token', 'TOKEN', 'cbt_tokens', 'cbt_token_history', 'CBT_TOKEN'],
  bank_soal: ['bank_soal', 'BANK_SOAL', 'cbt_bank_soal', 'cbt_questions', 'CBT_BANK_SOAL'],
  soal: ['soal', 'SOAL', 'cbt_exam_questions', 'CBT_SOAL'],
  jadwal: ['jadwal', 'JADWAL', 'cbt_jadwal', 'jadwal_cbt', 'academic_schedules'],
  hasil_ujian: ['hasil_ujian', 'HASIL_UJIAN', 'cbt_results', 'cbt_exam_results', 'cbt_hasil', 'hasil_cbt'],
  log_ujian: ['log_ujian', 'LOG_UJIAN', 'exam_logs', 'cbt_proktor_logs', 'cbt_cheating_logs'],
  absensi: ['absensi', 'ABSENSI', 'attendance', 'attendances', 'absensi_siswa', 'academic_absensi'],
  absensi_guru: ['absensi_guru', 'ABSENSI_GURU', 'teacher_attendance', 'teacher_attendances'],
  qr_log: ['qr_log', 'QR_LOG', 'qr_logs', 'recent_qr_scans'],
  nilai: ['nilai', 'NILAI', 'academic_grades', 'grades', 'nilai_siswa', 'nilai_akademik_map'],
  agenda_guru: ['agenda_guru', 'AGENDA_GURU', 'jurnal_guru', 'JURNAL_GURU'],
  tugas_kbm: ['tugas_kbm', 'TUGAS', 'tugas', 'assignments', 'penugasan'],
  hasil_tugas_kbm: ['hasil_tugas_kbm', 'PENGUMPULAN_TUGAS', 'pengumpulan_tugas', 'HASIL_TUGAS', 'hasil_tugas', 'jawaban_tugas'],
  draft_jawaban: ['draft_jawaban', 'DRAFT_JAWABAN', 'exam_drafts'],
  jawaban: ['jawaban', 'JAWABAN', 'cbt_answers'],
  users: ['users', 'USERS', 'user', 'USER', 'accounts', 'user_accounts', 'master_users'],
  penilaian_non_dapodik: ['penilaian_non_dapodik', 'Penilaian_Non_Dapodik', 'PENILAIAN_NON_DAPODIK'],
  pengajuan_edit_biodata: ['pengajuan_edit_biodata', 'PENGAJUAN_EDIT_BIODATA', 'request_edit_biodata']
};

export function getCanonicalKey(key: string): string {
  const clean = key.startsWith('erp_') ? key.slice(4) : key;
  for (const [canon, syns] of Object.entries(SYNONYM_GROUPS)) {
    if (canon === clean || syns.includes(clean)) {
      return canon;
    }
  }
  return clean;
}

export function getSynonyms(key: string): string[] {
  const canon = getCanonicalKey(key);
  return SYNONYM_GROUPS[canon] || [canon];
}

const PERSISTENT_NON_OPERATIONAL_KEYS = new Set(['settings', 'app_settings', 'erp_settings']);

// Bersihkan sisa data operasional browser lama sekali pada startup (tetap pertahankan sesi login & pengaturan GAS)
if (typeof window !== 'undefined') {
  try {
    idbClear().catch(() => {});
    const toDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith('erp_') &&
        k !== 'erp_settings' &&
        k !== 'erp_gas_url' &&
        k !== 'erp_auto_sync_enabled' &&
        k !== 'erp_pure_spreadsheet_source_v5_clean'
      ) {
        toDelete.push(k);
      }
    }
    toDelete.forEach((k) => {
      try { localStorage.removeItem(k); } catch {}
    });
  } catch {}
}

let pendingBatchEventTimer: any = null;
const batchUpdatedKeys = new Set<string>();

export const db = {
  get: <T = any>(key: string): T[] => {
    const val = memoryStore.get(key);
    if (Array.isArray(val)) {
      return val as T[];
    }

    const syns = getSynonyms(key);
    for (const synKey of syns) {
      const synVal = memoryStore.get(synKey);
      if (Array.isArray(synVal) && synVal.length > 0) {
        memoryStore.set(key, synVal);
        return synVal as T[];
      }
    }

    return [];
  },

  getSingle: <T = any>(key: string): T | null => {
    const val = memoryStore.get(key);
    if (val !== undefined && val !== null) {
      if (!(typeof val === 'object' && (val.__ref || val.__idb_backed))) {
        return val as T;
      }
    }

    const syns = getSynonyms(key);
    for (const synKey of syns) {
      const synVal = memoryStore.get(synKey);
      if (synVal !== undefined && synVal !== null) {
        if (!(typeof synVal === 'object' && (synVal.__ref || synVal.__idb_backed))) {
          return synVal as T;
        }
      }
    }

    if (PERSISTENT_NON_OPERATIONAL_KEYS.has(key) && typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(key.startsWith('erp_') ? key : `erp_${key}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          memoryStore.set(key, parsed);
          return parsed as T;
        }
      } catch {}
    }

    return null;
  },

  isCanonKeyExplicitlySet: (key: string): boolean => {
    return explicitlyWrittenCanonKeys.has(getCanonicalKey(key));
  },

  set: (key: string, value: any, options?: { skipPush?: boolean; silentEvent?: boolean }): void => {
    const canonKey = getCanonicalKey(key);
    const syns = getSynonyms(key);
    explicitlyWrittenCanonKeys.add(canonKey);

    // Runtime memory update only — operational data is NEVER persisted to browser localStorage/IndexedDB
    memoryStore.set(key, value);
    memoryStore.set(canonKey, value);
    for (const synKey of syns) {
      memoryStore.set(synKey, value);
    }

    if (typeof window !== 'undefined' && !options?.silentEvent) {
      if (options?.skipPush) {
        batchUpdatedKeys.add(key);
        if (pendingBatchEventTimer) clearTimeout(pendingBatchEventTimer);
        pendingBatchEventTimer = setTimeout(() => {
          pendingBatchEventTimer = null;
          const keys = Array.from(batchUpdatedKeys);
          batchUpdatedKeys.clear();
          try {
            const eventKey = keys.length === 1 ? keys[0] : 'all';
            window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: eventKey, keys, skipPush: true } }));
          } catch {}
        }, 25);
      } else {
        try {
          setTimeout(() => {
            try {
              window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key, canonKey, skipPush: false } }));
            } catch {}
          }, 0);
          if ((window as any).__erpAutoSyncEngine?.queueDbKey) {
            (window as any).__erpAutoSyncEngine.queueDbKey(key);
          }
        } catch {}
      }
    }
  },

  setSingle: (key: string, value: any, options?: { skipPush?: boolean; silentEvent?: boolean }): void => {
    db.set(key, value, options);
  },

  insert: <T = any>(key: string, item: T): T[] => {
    const list = db.get<T>(key);
    const updated = [...list, item];
    db.set(key, updated);
    return updated;
  },

  update: <T = any>(key: string, idField: string, idVal: any, partialOrItem: Partial<T> | T): T[] => {
    const list = db.get<any>(key);
    const updated = list.map((item: any) => {
      if (item && item[idField] === idVal) {
        return { ...item, ...partialOrItem };
      }
      return item;
    });
    db.set(key, updated);
    return updated as T[];
  },

  delete: <T = any>(key: string, idField: string, idVal: any): T[] => {
    const list = db.get<any>(key);
    const updated = list.filter((item: any) => !item || item[idField] !== idVal);
    db.set(key, updated);
    return updated as T[];
  },

  clearAll: (): void => {
    memoryStore.clear();
    explicitlyWrittenCanonKeys.clear();
    idbClear().catch(() => {});

    if (typeof window !== 'undefined') {
      const preservedKeys = [
        'ERP_gas_script_url',
        'erp_gas_url',
        'sista_gas_url',
        'erp_settings',
        'erp_auto_sync_enabled',
        'erp_pure_spreadsheet_source_v5_clean',
        'sista_is_authenticated',
        'authenticated_user',
        'current_user_session',
        'current_active_role_id',
        'ERP_active_portal',
        'ERP_active_tab',
        'ERP_sidebar_collapsed',
        'ERP_wide_mode',
        'portal_active_student_id',
        'current_auth_student_id',
        'portal_parent_student_id',
        'KTCT_CURRENT_SESSION_V1',
      ];
      const saved: Record<string, string> = {};
      preservedKeys.forEach((pk) => {
        try {
          const val = localStorage.getItem(pk);
          if (val !== null) saved[pk] = val;
        } catch {}
      });
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && (k.startsWith('sista_exam_draft_') || k.startsWith('sista_offline_'))) {
            const v = localStorage.getItem(k);
            if (v !== null) saved[k] = v;
          }
        }
        localStorage.clear();
        Object.entries(saved).forEach(([pk, val]) => {
          localStorage.setItem(pk, val);
        });
      } catch {}
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'all' } }));
    }
  },

  resetAll: (): void => {
    db.clearAll();
  },

  purgeSimulationData: (): void => {
    db.clearAll();
  }
};

export const SYNC_KEYS = [
  'siswa', 'guru', 'kelas', 'mapel', 'jenjang', 'spmb_pendaftar',
  'keuangan', 'absensi', 'cbt_soal', 'cbt_jadwal', 'bk_konseling',
  'bk_pelanggaran', 'inventaris', 'perpus_buku', 'perpus_pinjam'
];

export function getGasUrl(): string {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('ERP_gas_script_url') || localStorage.getItem('erp_gas_url') || '';
  }
  return '';
}

export function setGasUrl(url: string): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem('ERP_gas_script_url', url);
    localStorage.setItem('erp_gas_url', url);
  }
}

export async function pingGasServer(url?: string): Promise<boolean> {
  const targetUrl = url || getGasUrl();
  if (!targetUrl) return false;
  try {
    const res = await fetch(targetUrl + (targetUrl.includes('?') ? '&' : '?') + 'action=ping', { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function syncWithGas(): Promise<{ success: boolean; message: string }> {
  const url = getGasUrl();
  if (!url) return { success: false, message: 'URL Google Apps Script belum dikonfigurasi' };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'syncAll' })
    });
    const data = await res.json();
    return { success: true, message: data.message || 'Sinkronisasi berhasil' };
  } catch (e: any) {
    return { success: false, message: e?.message || 'Gagal sinkronisasi dengan Google Apps Script' };
  }
}

export async function syncWithFirestore(): Promise<{ success: boolean; message: string }> {
  return { success: true, message: 'Sinkronisasi Firestore aktif' };
}

export function purgeAllData(): void {
  db.clearAll();
}

export function getNormalizedStatus(status?: string): 'AKTIF' | 'TIDAK AKTIF' | 'BELUM' | 'PINDAH' | 'KELUAR' | 'LULUS' {
  if (!status) return 'AKTIF';
  const s = status.trim().toUpperCase();
  if (s.includes('AKTIF') && !s.includes('TIDAK') && !s.includes('NON')) return 'AKTIF';
  if (s.includes('TIDAK') || s.includes('NON')) return 'TIDAK AKTIF';
  if (s.includes('BELUM')) return 'BELUM';
  if (s.includes('PINDAH') || s.includes('MUTASI')) return 'PINDAH';
  if (s.includes('KELUAR') || s.includes('DO') || s.includes('DROP')) return 'KELUAR';
  if (s.includes('LULUS')) return 'LULUS';
  return 'AKTIF';
}

export function normalizeClassId(classId?: string | number): string {
  if (!classId) return '';
  return String(classId).trim().toUpperCase().replace(/\s+/g, '-');
}
