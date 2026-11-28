import { db } from '../data/db';
import { useStore, cleanStudentClass } from '../store';
import { ensureAdminSessionToken } from '../lib/adminSession';
import { syncUserAccountsFromMasterData } from './studentSyncHelper';
import { pullSpecificSheetFromGas, pullAllSheetsFromGas } from './gasSync';
import { 
  normalizePembayaranRow, 
  deduplicatePembayaranList, 
  normalizeTabunganRow, 
  deduplicateTabunganList, 
  normalizeBiayaRow,
  normalizeTagihanRow,
  deduplicateTagihanList,
  deduplicateKasList
} from '../lib/keuanganNormalizers';
import { normalizeAndMergeAbsensi } from '../data/autoSyncEngine';

let isSyncing = false;
let inFlightCoreSyncPromise: Promise<CoreSyncResult> | null = null;
let lastSyncedAtTime = 0;

export interface CoreSyncResult {
  success: boolean;
  message: string;
  counts: {
    siswa: number;
    guru: number;
    pembayaran: number;
    tagihan: number;
    tabungan: number;
    biaya: number;
    kas?: number;
    absensi?: number;
  };
}

/**
 * Sinkronisasi data inti Google Spreadsheet (SISWA, GURU, PEMBAYARAN, TAGIHAN, TABUNGAN, BIAYA, KAS, ABSENSI)
 * langsung dari endpoint server berkecepatan tinggi dengan fallback otomatis ke Google Apps Script.
 */
export async function syncCoreSpreadsheetData(options?: { force?: boolean }): Promise<CoreSyncResult> {
  if (inFlightCoreSyncPromise) {
    return inFlightCoreSyncPromise;
  }

  const now = Date.now();
  // Cegah spamming sync berulang dalam rentang 5 menit (300.000 ms) jika tidak dipaksa
  if (isSyncing || (!options?.force && now - lastSyncedAtTime < 300000)) {
    const currentStudents = useStore.getState().students || [];
    const currentTeachers = useStore.getState().teachers || [];
    const currentPembayaran = db.get('keuangan_pembayaran') || db.get('PEMBAYARAN') || [];
    const currentTagihan = db.get('keuangan_tagihan') || db.get('TAGIHAN') || [];
    const currentTabungan = db.get('keuangan_tabungan') || db.get('TABUNGAN') || [];
    const currentBiaya = db.get('keuangan_biaya') || db.get('BIAYA') || [];
    const currentKas = db.get('keuangan_kas') || db.get('KAS') || [];
    const currentAbsensi = db.get('absensi') || db.get('ABSENSI') || [];
    return {
      success: true,
      message: 'Sinkronisasi inti sedang berjalan atau data masih segar.',
      counts: {
        siswa: currentStudents.length,
        guru: currentTeachers.length,
        pembayaran: currentPembayaran.length,
        tagihan: currentTagihan.length,
        tabungan: currentTabungan.length,
        biaya: currentBiaya.length,
        kas: currentKas.length,
        absensi: currentAbsensi.length
      }
    };
  }

  isSyncing = true;
  const counts = { siswa: 0, guru: 0, pembayaran: 0, tagihan: 0, tabungan: 0, biaya: 0, kas: 0, absensi: 0 };

  inFlightCoreSyncPromise = (async (): Promise<CoreSyncResult> => {
  try {
    // 1. Coba tarik serentak 1-request (/api/sync-all-sheets) agar tidak menumpuk 8 request GAS paralel
    const pullOpts = { force: options?.force };
    const bulkResult = await pullAllSheetsFromGas(undefined, pullOpts).catch(() => ({ success: false, data: undefined }));
    const bulkMap = (bulkResult?.success && bulkResult.data && typeof bulkResult.data === 'object') ? bulkResult.data : null;

    const pickFromBulkOrPull = async (sheetKey: string): Promise<PromiseSettledResult<{ success: boolean; data?: any[]; message: string }>> => {
      if (bulkMap) {
        const upper = sheetKey.toUpperCase();
        const lower = sheetKey.toLowerCase();
        const rows = bulkMap[upper] ?? bulkMap[sheetKey] ?? bulkMap[lower];
        if (Array.isArray(rows)) {
          return {
            status: 'fulfilled',
            value: { success: true, data: rows, message: `Loaded ${sheetKey} from bulk sync` }
          };
        }
      }
      try {
        const res = await pullSpecificSheetFromGas(sheetKey, undefined, pullOpts);
        return { status: 'fulfilled', value: res };
      } catch (err) {
        return { status: 'rejected', reason: err };
      }
    };

    const [resSiswa, resGuru, resPembayaran, resInvoice, resTagihan, resTabungan, resBiaya, resKas, resAbsensi] = await Promise.all([
      pickFromBulkOrPull('SISWA'),
      pickFromBulkOrPull('GURU'),
      pickFromBulkOrPull('PEMBAYARAN'),
      pickFromBulkOrPull('INVOICE'),
      pickFromBulkOrPull('TAGIHAN'),
      pickFromBulkOrPull('TABUNGAN'),
      pickFromBulkOrPull('BIAYA'),
      pickFromBulkOrPull('KAS'),
      pickFromBulkOrPull('ABSENSI'),
    ]);

    // Handle SISWA
    if (resSiswa.status === 'fulfilled' && resSiswa.value?.success && Array.isArray(resSiswa.value.data)) {
      const rawSiswa = resSiswa.value.data;
      const seenIds = new Set<string>();
      const cleaned = rawSiswa
        .map((s: any, idx: number) => {
          const item = cleanStudentClass(s);
          if (!item) return item;
          if (!item.id || seenIds.has(item.id)) {
            item.id = `${item.id || 'siswa'}-${idx + 1}`;
          }
          seenIds.add(item.id);
          return item;
        })
        .filter((s: any) => s && s.name && s.name.trim().length > 0 && s.name !== '-' && s.name !== 'undefined');

      useStore.getState().setStudents(cleaned);
      db.set('students', cleaned, { skipPush: true });
      db.set('siswa', cleaned, { skipPush: true });
      db.set('SISWA', cleaned, { skipPush: true });
      counts.siswa = cleaned.length;
      try {
        syncUserAccountsFromMasterData();
      } catch (e) {
        console.warn('syncUserAccounts error in coreDataSync:', e);
      }
    } else {
      counts.siswa = (useStore.getState().students || []).length;
      try {
        syncUserAccountsFromMasterData();
      } catch {}
    }

    // Handle GURU
    if (resGuru.status === 'fulfilled' && resGuru.value?.success && Array.isArray(resGuru.value.data)) {
      const rawGuru = resGuru.value.data;
      const cleanedGuru = rawGuru
        .filter((g: any) => {
          if (!g) return false;
          const name = String(g.Nama || g.name || g.NamaLengkap || g.nama || g.NamaGuru || '').trim();
          return name.length > 1 && name !== 'undefined' && name !== '-';
        })
        .map((g: any, idx: number) => {
          const id = g.id || g.GuruID || g.guruId || g.ID || `GURU-${idx + 1}`;
          const name = String(g.name || g.Nama || g.NamaLengkap || g.nama || g.namaLengkap || g.NamaGuru || '').trim();
          const nip = String(g.nip || g.NIP || g.nuptk || g.NUPTK || g.nik || g.NIK || '').trim();
          const nuptk = String(g.nuptk || g.NUPTK || '').trim();
          const nik = String(g.nik || g.NIK || '').trim();
          const email = g.email || g.Email || '';
          const phone = g.phone || g.NoHP || g['No HP'] || g.Telepon || g.telepon || g.noHp || '';
          const status = g.status || g.Status || 'Aktif';
          const tanggalLahir = g.tanggalLahir || g.TanggalLahir || g['Tanggal Lahir'] || g.dob || g.tglLahir || '';
          const fotoUrl = g.fotoUrl || g.Foto || g['Foto Profil'] || g.foto || g.photo || '';
          const jabatan = g.jabatan || g.Jabatan || '';
          const gelar = g.gelar || g.Gelar || '';
          const waliKelas = g.waliKelas || g.WaliKelas || '';
          return {
            ...g,
            id,
            name,
            Nama: name,
            gelar,
            nip,
            nuptk,
            nik,
            email,
            phone,
            noHp: phone,
            jabatan,
            waliKelas,
            tanggalLahir,
            TanggalLahir: tanggalLahir,
            fotoUrl,
            Foto: fotoUrl,
            status
          };
        });

      useStore.getState().setTeachers(cleanedGuru);
      db.set('teachers', cleanedGuru, { skipPush: true });
      db.set('guru', cleanedGuru, { skipPush: true });
      db.set('GURU', cleanedGuru, { skipPush: true });
      db.set('master_guru', cleanedGuru, { skipPush: true });
      counts.guru = cleanedGuru.length;
    } else {
      counts.guru = (useStore.getState().teachers || []).length;
    }

    const allStudents = useStore.getState().students || [];

    // Handle PEMBAYARAN + INVOICE (single canonical key keuangan_pembayaran; gabungkan dulu sebelum deduplikasi)
    const hasPembayaranSuccess = resPembayaran.status === 'fulfilled' && resPembayaran.value?.success && Array.isArray(resPembayaran.value.data);
    const hasInvoiceSuccess = resInvoice.status === 'fulfilled' && resInvoice.value?.success && Array.isArray(resInvoice.value.data);
    if (hasPembayaranSuccess || hasInvoiceSuccess) {
      const rawPembayaran = hasPembayaranSuccess ? (resPembayaran as PromiseFulfilledResult<{ success: boolean; data?: any[] }>).value.data! : [];
      const rawInvoice = hasInvoiceSuccess ? (resInvoice as PromiseFulfilledResult<{ success: boolean; data?: any[] }>).value.data! : [];
      const combinedRaw = [...rawPembayaran, ...rawInvoice];
      const normalized = combinedRaw.map((r: any, idx: number) => normalizePembayaranRow(r, idx, allStudents));
      const deduped = deduplicatePembayaranList(normalized);

      db.set('keuangan_pembayaran', deduped, { skipPush: true });
      db.set('keuangan_invoices', deduped, { skipPush: true });
      db.set('PEMBAYARAN', deduped, { skipPush: true });
      counts.pembayaran = deduped.length;
    } else {
      counts.pembayaran = (db.get('keuangan_pembayaran') || []).length;
    }

    // Handle TAGIHAN
    if (resTagihan.status === 'fulfilled' && resTagihan.value?.success && Array.isArray(resTagihan.value.data)) {
      const rawTagihan = resTagihan.value.data;
      const normalizedTagihan = rawTagihan.map((r: any, idx: number) => normalizeTagihanRow(r, idx, allStudents));
      const dedupedTagihan = deduplicateTagihanList(normalizedTagihan);

      db.set('keuangan_tagihan', dedupedTagihan, { skipPush: true });
      db.set('TAGIHAN', dedupedTagihan, { skipPush: true });
      counts.tagihan = dedupedTagihan.length;
    } else {
      counts.tagihan = (db.get('keuangan_tagihan') || db.get('TAGIHAN') || []).length;
    }

    // Handle TABUNGAN
    if (resTabungan.status === 'fulfilled' && resTabungan.value?.success && Array.isArray(resTabungan.value.data)) {
      const rawTabungan = resTabungan.value.data;
      const normalizedTab = deduplicateTabunganList(rawTabungan.map((r: any, idx: number) => normalizeTabunganRow(r, idx, allStudents)));
      db.set('keuangan_tabungan', normalizedTab, { skipPush: true });
      db.set('TABUNGAN', normalizedTab, { skipPush: true });
      counts.tabungan = normalizedTab.length;
    } else {
      counts.tabungan = (db.get('keuangan_tabungan') || []).length;
    }

    // Handle BIAYA
    if (resBiaya.status === 'fulfilled' && resBiaya.value?.success && Array.isArray(resBiaya.value.data)) {
      const rawBiaya = resBiaya.value.data;
      const normalizedBiaya = rawBiaya.map((r: any, idx: number) => normalizeBiayaRow(r, idx));
      db.set('keuangan_biaya', normalizedBiaya, { skipPush: true });
      db.set('BIAYA', normalizedBiaya, { skipPush: true });
      counts.biaya = normalizedBiaya.length;
    } else {
      counts.biaya = (db.get('keuangan_biaya') || []).length;
    }

    // Handle KAS
    if (resKas.status === 'fulfilled' && resKas.value?.success && Array.isArray(resKas.value.data)) {
      const rawKas = resKas.value.data;
      const normalizedKas = deduplicateKasList(rawKas);
      db.set('keuangan_kas', normalizedKas, { skipPush: true });
      db.set('KAS', normalizedKas, { skipPush: true });
      counts.kas = normalizedKas.length;
    } else {
      counts.kas = (db.get('keuangan_kas') || db.get('KAS') || []).length;
    }

    // Handle ABSENSI
    const autoSyncRef = typeof window !== 'undefined' ? (window as any).__erpAutoSyncEngine : null;
    const absensiRecentlyProtected = Boolean(autoSyncRef?.isTableRecentlyEdited?.('ABSENSI', options?.force ? 90000 : 180000));
    if (!absensiRecentlyProtected && resAbsensi.status === 'fulfilled' && resAbsensi.value?.success && Array.isArray(resAbsensi.value.data)) {
      const rawAbsensi = resAbsensi.value.data;
      const localAbsensi = (db.get('absensi') as any[]) || [];
      const normalizedAbs = normalizeAndMergeAbsensi(localAbsensi, rawAbsensi, allStudents);
      db.set('absensi', normalizedAbs, { skipPush: true });
      db.set('attendances', normalizedAbs, { skipPush: true });
      db.set('ABSENSI', normalizedAbs, { skipPush: true });
      counts.absensi = normalizedAbs.length;
    } else {
      counts.absensi = (db.get('absensi') || db.get('ABSENSI') || []).length;
    }

    const coreResults = [resSiswa, resGuru, resPembayaran, resInvoice, resTagihan, resTabungan, resBiaya, resKas, resAbsensi];
    const anyRemoteSucceeded = coreResults.some(
      (r) => r.status === 'fulfilled' && r.value?.success && Array.isArray(r.value.data)
    );

    if (!anyRemoteSucceeded) {
      return {
        success: false,
        message: 'Gagal mengakses Google Spreadsheet untuk seluruh sheet inti. Periksa koneksi server atau izin Spreadsheet.',
        counts
      };
    }

    lastSyncedAtTime = Date.now();
    const timeStr = new Date().toLocaleTimeString('id-ID');
    useStore.getState().setLastSyncedAt(timeStr);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'all_synced', skipPush: true } }));
      window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { source: 'core_sync' } }));
    }

    return {
      success: true,
      message: `✓ Berhasil menyinkronkan data Google Spreadsheet (${counts.siswa} Siswa, ${counts.guru} Guru, ${counts.pembayaran} Pembayaran, ${counts.tagihan} Tagihan, ${counts.tabungan} Tabungan, ${counts.biaya} Biaya, ${counts.kas} Kas, ${counts.absensi} Presensi)!`,
      counts
    };
  } catch (err: any) {
    console.error('Error in syncCoreSpreadsheetData:', err);
    return {
      success: false,
      message: 'Gagal menyinkronkan data: ' + (err?.message || String(err)),
      counts
    };
  } finally {
    isSyncing = false;
    inFlightCoreSyncPromise = null;
  }
  })();

  return inFlightCoreSyncPromise;
}

export interface ResetProductionResult {
  success: boolean;
  message: string;
  deletedCount?: number;
  details?: Record<string, number>;
  alreadyExecuted?: boolean;
}

const DUMMY_WORD_REGEX = /\b(dummy|contoh|test|testing|sample|fiktif)\b/i;

/**
 * Memeriksa apakah nilai / string mengandung indikator kata data tiruan/dummy
 */
export function containsDummyKeyword(value: any): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') {
    return DUMMY_WORD_REGEX.test(value);
  }
  if (typeof value === 'object') {
    try {
      const serialized = JSON.stringify(value);
      return DUMMY_WORD_REGEX.test(serialized);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Membersihkan data dummy/contoh/test dari Google Spreadsheet (via server/GAS)
 * dan local storage saat pertama kali aplikasi dijalankan di lingkungan produksi.
 */
export async function resetDatabaseToProduction(options?: { force?: boolean; dryRun?: boolean }): Promise<ResetProductionResult> {
  const isForce = !!options?.force;
  const isDryRun = !!options?.dryRun;
  const isProd = typeof window !== 'undefined' && (
    (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') ||
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.PROD) ||
    (!window.location.hostname.includes('localhost') && !window.location.hostname.includes('127.0.0.1'))
  );

  // Jika bukan lingkungan produksi dan tidak dipaksa, lewati
  if (!isProd && !isForce) {
    return {
      success: true,
      message: 'Dilewati: bukan lingkungan produksi.',
      alreadyExecuted: false
    };
  }

  let totalDeleted = 0;
  let details: Record<string, number> = {};
  let remoteSuccess = false;
  let remoteErrorMsg = '';

  // 1. Eksekusi pembersihan di server backend / Google Apps Script (wajib token admin)
  try {
    const token = await ensureAdminSessionToken();
    if (!token) {
      return {
        success: false,
        message: 'Dibatalkan: Autentikasi Admin diperlukan untuk membersihkan database produksi.'
      };
    }

    const state = useStore.getState();
    const res = await fetch('/api/reset-database-production', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        force: true,
        dryRun: isDryRun,
        spreadsheetId: state.settings?.spreadsheetId,
        scriptUrl: state.settings?.scriptUrl
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      const gasRes = data?.gasResult || {};
      totalDeleted = Number(gasRes.removedCount ?? gasRes.deletedCount ?? 0) || 0;
      details = gasRes.details || {};
      remoteSuccess = true;
    } else {
      remoteErrorMsg = data?.message || data?.error || `HTTP ${res.status} saat membersihkan Google Spreadsheet.`;
    }
  } catch (err: any) {
    remoteErrorMsg = err?.message || 'Koneksi ke server pembersihan Spreadsheet gagal.';
  }

  if (!remoteSuccess) {
    return {
      success: false,
      message: remoteErrorMsg || 'Gagal menghubungi Google Spreadsheet untuk pembersihan database produksi.'
    };
  }

  // 2. Pembersihan memori runtime browser
  try {
    const keysToCheck = [
      'piket_guru', 'piket_siswa', 'buku_tamu',
      'students', 'siswa', 'SISWA',
      'keuangan_pembayaran', 'PEMBAYARAN',
      'keuangan_tagihan', 'TAGIHAN',
      'keuangan_tabungan', 'TABUNGAN',
      'keuangan_biaya', 'BIAYA',
      'keuangan_kas', 'KAS',
      'absensi', 'ABSENSI'
    ];

    keysToCheck.forEach(key => {
      const current = db.get(key);
      if (Array.isArray(current) && current.length > 0) {
        const cleaned = current.filter((item: any) => !containsDummyKeyword(item));
        if (cleaned.length !== current.length) {
          db.set(key, cleaned, { skipPush: true });
        }
      }
    });

    const currentStoreStudents = useStore.getState().students || [];
    const cleanStoreStudents = currentStoreStudents.filter((s: any) => !containsDummyKeyword(s));
    if (cleanStoreStudents.length !== currentStoreStudents.length) {
      useStore.getState().setStudents(cleanStoreStudents);
    }
  } catch (cleanErr) {
    console.warn('[resetDatabaseToProduction] Memory clean warning:', cleanErr);
  }

  // 3. Tarik ulang data bersih dari Google Spreadsheet
  try {
    await syncCoreSpreadsheetData({ force: true });
  } catch (syncErr) {
    console.warn('[resetDatabaseToProduction] Re-sync error:', syncErr);
  }

  return {
    success: true,
    message: totalDeleted > 0
      ? `Database produksi berhasil dibersihkan! ${totalDeleted} baris teks dummy/contoh/test telah dihapus dari Google Spreadsheet.`
      : 'Pemeriksaan database produksi selesai. Tidak ditemukan baris dummy atau spreadsheet sudah dalam kondisi bersih.',
    deletedCount: totalDeleted,
    details
  };
}

