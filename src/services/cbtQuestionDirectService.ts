/**
 * CBT Question Direct Persistence Service
 * Menjamin setiap penambahan, pengubahan, dan penghapusan butir soal
 * langsung tersimpan seketika (real-time) ke Google Spreadsheet
 * (Sheet SOAL & Sheet BANK_SOAL) tanpa terhalang proteksi tabel penuh.
 */

import { db } from '../data/db';

const DELETED_BANK_SOAL_STORAGE_KEY = 'erp_deleted_bank_soal_ids';
const DELETED_SOAL_STORAGE_KEY = 'erp_deleted_soal_ids';
const TOMBSTONE_TTL_MS = 30 * 60 * 1000;

function readTombstoneMap(storageKey: string): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const cleaned: Record<string, number> = {};
    let mutated = false;
    for (const [k, ts] of Object.entries(parsed)) {
      const numTs = Number(ts);
      if (k && Number.isFinite(numTs) && now - numTs <= TOMBSTONE_TTL_MS) {
        cleaned[k] = numTs;
      } else {
        mutated = true;
      }
    }
    if (mutated) {
      localStorage.setItem(storageKey, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return {};
  }
}

function writeTombstoneMap(storageKey: string, map: Record<string, number>) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {}
}

export function recordDeletedBankSoalIds(ids: (string | number | undefined | null)[]) {
  const map = readTombstoneMap(DELETED_BANK_SOAL_STORAGE_KEY);
  const now = Date.now();
  ids.forEach((raw) => {
    const key = String(raw || '').trim().toUpperCase();
    if (key) map[key] = now;
  });
  writeTombstoneMap(DELETED_BANK_SOAL_STORAGE_KEY, map);
}

export function clearDeletedBankSoalId(id: string | number | undefined | null) {
  const key = String(id || '').trim().toUpperCase();
  if (!key) return;
  const map = readTombstoneMap(DELETED_BANK_SOAL_STORAGE_KEY);
  if (map[key] !== undefined) {
    delete map[key];
    writeTombstoneMap(DELETED_BANK_SOAL_STORAGE_KEY, map);
  }
}

export function getDeletedBankSoalIdSet(): Set<string> {
  return new Set(Object.keys(readTombstoneMap(DELETED_BANK_SOAL_STORAGE_KEY)));
}

export function isBankSoalIdDeleted(pkgOrId: any, deletedSet?: Set<string>): boolean {
  const set = deletedSet || getDeletedBankSoalIdSet();
  if (set.size === 0) return false;
  if (typeof pkgOrId === 'string' || typeof pkgOrId === 'number') {
    const k = String(pkgOrId || '').trim().toUpperCase();
    return Boolean(k && set.has(k));
  }
  if (!pkgOrId || typeof pkgOrId !== 'object') return false;
  const candidates = [pkgOrId.BankSoalID, pkgOrId.bankSoalId, pkgOrId.id]
    .map((v) => String(v || '').trim().toUpperCase())
    .filter(Boolean);
  return candidates.some((c) => set.has(c));
}

export function recordDeletedSoalIds(ids: (string | number | undefined | null)[]) {
  const map = readTombstoneMap(DELETED_SOAL_STORAGE_KEY);
  const now = Date.now();
  ids.forEach((raw) => {
    const key = String(raw || '').trim().toUpperCase();
    if (key) map[key] = now;
  });
  writeTombstoneMap(DELETED_SOAL_STORAGE_KEY, map);
}

export function clearDeletedSoalIds(ids: (string | number | undefined | null)[]) {
  const map = readTombstoneMap(DELETED_SOAL_STORAGE_KEY);
  let changed = false;
  ids.forEach((raw) => {
    const key = String(raw || '').trim().toUpperCase();
    if (key && map[key] !== undefined) {
      delete map[key];
      changed = true;
    }
  });
  if (changed) writeTombstoneMap(DELETED_SOAL_STORAGE_KEY, map);
}

export function getDeletedSoalIdSet(): Set<string> {
  return new Set(Object.keys(readTombstoneMap(DELETED_SOAL_STORAGE_KEY)));
}

export function isSoalRowDeleted(
  q: any,
  deletedBankIds?: Set<string>,
  deletedSoalIds?: Set<string>
): boolean {
  if (!q || typeof q !== 'object') return false;
  const bankSet = deletedBankIds || getDeletedBankSoalIdSet();
  const soalSet = deletedSoalIds || getDeletedSoalIdSet();
  if (bankSet.size === 0 && soalSet.size === 0) return false;

  const qIds = [q.SOAL_ID, q.DetailSoalID, q.SoalID, q.soalId, q.id]
    .map((v) => String(v || '').trim().toUpperCase())
    .filter(Boolean);
  if (qIds.some((id) => soalSet.has(id))) return true;

  const parentIds = [q.BankSoalID, q.bankSoalId, q.UjianID, q.ujianId, q.MAPEL_ID, q.mapelId]
    .map((v) => String(v || '').trim().toUpperCase())
    .filter(Boolean);
  if (parentIds.some((id) => bankSet.has(id))) return true;

  return false;
}

export interface CbtQuestionPayload {
  id?: number | string;
  nomorSoal?: number | string;
  NomorSoal?: number | string;
  DetailSoalID?: string;
  SOAL_ID?: string;
  MAPEL_ID?: string;
  TIPE?: string;
  PERTANYAAN?: string;
  GAMBAR_URL?: string;
  Options?: any;
  CorrectAnswer?: any;
  IsRequired?: boolean | string;
  BOBOT?: number;
  MAPEL?: string;
  'tema Modul'?: string;
  'sub Ke'?: string | number;
  'kode Sub Tugas'?: string;
  'topik Sub Tugas'?: string;
  KELAS?: string;
  UjianID?: string;
  BankSoalID?: string;
  pertanyaan?: string;
  Pertanyaan?: string;
  tipe?: string;
  TipeSoal?: string;
  options?: any;
  opsi?: {
    a?: string;
    b?: string;
    c?: string;
    d?: string;
    e?: string;
  };
  PilihanA?: string;
  PilihanB?: string;
  PilihanC?: string;
  PilihanD?: string;
  PilihanE?: string;
  kunci?: any;
  KunciJawaban?: any;
  bobot?: number;
  Bobot?: number;
  pembahasan?: string;
  PembahasanRasional?: string;
  gambar?: string;
  LinkGambar?: string;
  CreatedAt?: string;
}

export interface CbtSaveResponse {
  success: boolean;
  action?: string;
  detailSoalId?: string;
  message?: string;
  error?: string;
  gasResult?: any;
}

/**
 * Menyimpan butir soal baru atau pembaruan butir soal langsung ke Google Spreadsheet
 */
export async function saveQuestionDirect(
  bankPackage: any,
  question: CbtQuestionPayload,
  isEdit = false
): Promise<CbtSaveResponse> {
  try {
    const resp = await fetch('/api/cbt/save-question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: isEdit ? 'UPDATE' : 'CREATE',
        bankPackage,
        question
      })
    });

    const data: CbtSaveResponse = await resp.json();
    return data;
  } catch (err: any) {
    console.warn('[cbtQuestionDirectService] Fallback directly via gas-proxy:', err);
    // Client-side fallback via /api/gas-proxy
    return saveQuestionViaGasProxy(bankPackage, question, isEdit ? 'UPDATE' : 'CREATE');
  }
}

/**
 * Menyimpan sejumlah butir soal secara massal (Bulk Paste) langsung ke Google Spreadsheet
 */
export async function saveBulkQuestionsDirect(
  bankPackage: any,
  questions: CbtQuestionPayload[]
): Promise<CbtSaveResponse> {
  try {
    const resp = await fetch('/api/cbt/save-question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'BULK_CREATE',
        bankPackage,
        questions
      })
    });

    const data: CbtSaveResponse = await resp.json();
    return data;
  } catch (err: any) {
    console.warn('[cbtQuestionDirectService] Bulk create fallback via gas-proxy:', err);
    let count = 0;
    for (const q of questions) {
      const res = await saveQuestionViaGasProxy(bankPackage, q, 'CREATE');
      if (res.success) count++;
    }
    return {
      success: count > 0,
      message: `${count} dari ${questions.length} butir soal berhasil disimpan ke Google Spreadsheet.`
    };
  }
}

/**
 * Menghapus butir soal tertentu langsung dari Google Spreadsheet
 */
export async function deleteQuestionDirect(
  bankPackage: any,
  detailSoalId: string,
  candidateIds?: string[]
): Promise<CbtSaveResponse> {
  const allCandidates = Array.from(
    new Set([detailSoalId, ...(candidateIds || [])].map((v) => String(v || '').trim()).filter(Boolean))
  );
  recordDeletedSoalIds(allCandidates);

  try {
    const resp = await fetch('/api/cbt/save-question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'DELETE',
        bankPackage,
        detailSoalId,
        candidateIds: allCandidates
      })
    });

    const data: CbtSaveResponse = await resp.json();
    return data;
  } catch (err: any) {
    console.warn('[cbtQuestionDirectService] Delete fallback via gas-proxy:', err);
    return deleteQuestionViaGasProxy(bankPackage, detailSoalId);
  }
}

/**
 * Fallback langsung via /api/gas-proxy jika backend endpoint tidak merespon
 */
async function saveQuestionViaGasProxy(
  bankPackage: any,
  question: CbtQuestionPayload,
  action: 'CREATE' | 'UPDATE'
): Promise<CbtSaveResponse> {
  const bankId = bankPackage?.BankSoalID || bankPackage?.id || `BNK-${Date.now()}`;
  const qId = question?.SOAL_ID || question?.DetailSoalID || `SOAL-${bankId}-${question?.id || question?.NomorSoal || Date.now()}`;

  // Formulate Options JSON string
  let optionsStr = '';
  if (question?.Options !== undefined) {
    optionsStr = typeof question.Options === 'string' ? question.Options : JSON.stringify(question.Options);
  } else if (question?.options !== undefined) {
    optionsStr = typeof question.options === 'string' ? question.options : JSON.stringify(question.options);
  } else if (question?.opsi) {
    optionsStr = JSON.stringify([question.opsi.a, question.opsi.b, question.opsi.c, question.opsi.d, question.opsi.e].filter(Boolean));
  }

  const rawKey = question?.CorrectAnswer || question?.KunciJawaban || question?.kunci || 'a';
  const correctStr = typeof rawKey === 'object' ? JSON.stringify(rawKey) : String(rawKey);
  const tipeVal = question?.TIPE || question?.tipe || question?.TipeSoal || 'PG';
  const bobotVal = question?.BOBOT !== undefined ? Number(question.BOBOT) : (question?.bobot || question?.Bobot || 5);

  const recordData = {
    // Exact Spreadsheet Headers from user image:
    SOAL_ID: qId,
    MAPEL_ID: question?.MAPEL_ID || bankPackage?.mapelId || bankId,
    TIPE: tipeVal,
    PERTANYAAN: question?.PERTANYAAN || question?.pertanyaan || question?.Pertanyaan || '',
    GAMBAR_URL: question?.GAMBAR_URL || question?.LinkGambar || question?.gambar || '',
    Options: optionsStr,
    CorrectAnswer: correctStr,
    IsRequired: question?.IsRequired !== undefined ? String(question.IsRequired).toUpperCase() : 'TRUE',
    BOBOT: bobotVal,
    MAPEL: question?.MAPEL || bankPackage?.mapel || bankPackage?.Mapel || '',
    'tema Modul': question?.['tema Modul'] || bankPackage?.temaModul || '',
    'sub Ke': question?.['sub Ke'] || bankPackage?.subKe || '1',
    'kode Sub Tugas': question?.['kode Sub Tugas'] || bankPackage?.kodeSubTugas || '',
    'topik Sub Tugas': question?.['topik Sub Tugas'] || bankPackage?.topikSubTugas || '',
    KELAS: String(question?.KELAS || bankPackage?.kelas || bankPackage?.Kelas || ''),

    // Backward-compatible aliases:
    DetailSoalID: qId,
    UjianID: question?.UjianID || bankId,
    BankSoalID: bankId,
    MataPelajaran: bankPackage?.mapel || bankPackage?.Mapel || '',
    Kelas: String(bankPackage?.kelas || bankPackage?.Kelas || ''),
    Jenjang: bankPackage?.jenjang || bankPackage?.Jenjang || 'Paket C',
    NomorSoal: question?.id || question?.NomorSoal || 1,
    Pertanyaan: question?.PERTANYAAN || question?.pertanyaan || question?.Pertanyaan || '',
    TipeSoal: tipeVal,
    PilihanA: question?.opsi?.a || question?.PilihanA || '',
    PilihanB: question?.opsi?.b || question?.PilihanB || '',
    PilihanC: question?.opsi?.c || question?.PilihanC || '',
    PilihanD: question?.opsi?.d || question?.PilihanD || '',
    PilihanE: question?.opsi?.e || question?.PilihanE || '',
    KunciJawaban: correctStr,
    PembahasanRasional: question?.pembahasan || question?.PembahasanRasional || '',
    Bobot: bobotVal,
    CreatedAt: question?.CreatedAt || new Date().toISOString()
  };

  const payload: any = {
    action,
    sheetName: 'SOAL',
    recordData
  };

  if (action === 'UPDATE') {
    payload.idKey = 'SOAL_ID';
    payload.idValue = qId;
  }

  const res = await fetch('/api/gas-proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload })
  });

  const json = await res.json();
  const ok = json?.status === 'success' || json?.success === true;

  // Juga perbarui paket di Sheet BANK_SOAL
  if (bankPackage && ok) {
    try {
      await fetch('/api/gas-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: {
            action: 'UPDATE',
            sheetName: 'BANK_SOAL',
            idKey: 'BankSoalID',
            idValue: bankId,
            recordData: {
              BankSoalID: bankId,
              JumlahSoal: bankPackage.jumlahSoal || (bankPackage.soalList || []).length,
              SoalJSON: typeof bankPackage.SoalJSON === 'string' ? bankPackage.SoalJSON : JSON.stringify(bankPackage.soalList || []),
              UpdatedAt: new Date().toISOString()
            }
          }
        })
      });
    } catch {}
  }

  return {
    success: ok,
    detailSoalId: qId,
    message: ok ? 'Butir soal berhasil disimpan langsung ke Google Spreadsheet!' : (json?.message || 'Gagal menyimpan butir soal'),
    gasResult: json
  };
}

/**
 * Fallback delete via /api/gas-proxy
 */
async function deleteQuestionViaGasProxy(
  bankPackage: any,
  detailSoalId: string
): Promise<CbtSaveResponse> {
  const bankId = bankPackage?.BankSoalID || bankPackage?.id || '';

  const res = await fetch('/api/gas-proxy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      payload: {
        action: 'DELETE',
        sheetName: 'SOAL',
        idKey: 'DetailSoalID',
        idValue: detailSoalId
      }
    })
  });

  const json = await res.json();
  const ok = json?.status === 'success' || json?.success === true;

  if (bankPackage && ok) {
    try {
      await fetch('/api/gas-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: {
            action: 'UPDATE',
            sheetName: 'BANK_SOAL',
            idKey: 'BankSoalID',
            idValue: bankId,
            recordData: {
              BankSoalID: bankId,
              JumlahSoal: bankPackage.jumlahSoal || (bankPackage.soalList || []).length,
              SoalJSON: typeof bankPackage.SoalJSON === 'string' ? bankPackage.SoalJSON : JSON.stringify(bankPackage.soalList || []),
              UpdatedAt: new Date().toISOString()
            }
          }
        })
      });
    } catch {}
  }

  return {
    success: ok,
    message: ok ? 'Butir soal berhasil dihapus dari Google Spreadsheet' : (json?.message || 'Gagal menghapus butir soal'),
    gasResult: json
  };
}

/**
 * Menyimpan satu paket Bank Soal beserta seluruh butir soalnya langsung ke Google Spreadsheet
 */
export async function saveBankPackageDirect(bankPackage: any): Promise<CbtSaveResponse> {
  const pkgId = bankPackage?.BankSoalID || bankPackage?.id;
  if (pkgId) clearDeletedBankSoalId(pkgId);
  if (Array.isArray(bankPackage?.soalList)) {
    clearDeletedSoalIds(bankPackage.soalList.flatMap((q: any) => [q?.SOAL_ID, q?.DetailSoalID, q?.id]));
  }
  try {
    const resp = await fetch('/api/cbt/save-bank-soal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'SAVE_PACKAGE',
        bankPackage
      })
    });
    const data = await resp.json();
    return data;
  } catch (err: any) {
    console.warn('[cbtQuestionDirectService] Fallback saveBankPackageDirect via gas-proxy:', err);
    // Fallback: simpan butir soal satu per satu jika API lokal gagal
    const soalList = Array.isArray(bankPackage?.soalList) ? bankPackage.soalList : [];
    if (soalList.length > 0) {
      return saveBulkQuestionsDirect(bankPackage, soalList);
    }
    return { success: false, message: err?.message || 'Gagal menyimpan paket ke spreadsheet' };
  }
}

/**
 * Menyimpan / menyinkronkan seluruh paket Bank Soal beserta seluruh butir soalnya langsung ke Google Spreadsheet
 */
export async function saveAllBankPackagesDirect(
  packages: any[],
  options?: { forceTruncate?: boolean; deletedIds?: string[] }
): Promise<CbtSaveResponse & { savedPkgCount?: number; savedQCount?: number }> {
  if (Array.isArray(options?.deletedIds) && options!.deletedIds.length > 0) {
    recordDeletedBankSoalIds(options!.deletedIds);
  }
  try {
    const resp = await fetch('/api/cbt/save-bank-soal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'SAVE_ALL_PACKAGES',
        packages,
        forceTruncate: Boolean(options?.forceTruncate),
        deletedIds: options?.deletedIds
      })
    });
    const data = await resp.json();
    return data;
  } catch (err: any) {
    console.warn('[cbtQuestionDirectService] Error saveAllBankPackagesDirect:', err);
    return { success: false, message: err?.message || 'Gagal menyimpan paket ke spreadsheet' };
  }
}

/**
 * Menghapus paket Bank Soal dari Google Spreadsheet
 */
export async function deleteBankPackageDirect(bankPackage: any): Promise<CbtSaveResponse> {
  const pkgIds = [bankPackage?.BankSoalID, bankPackage?.id].filter(Boolean).map(String);
  recordDeletedBankSoalIds(pkgIds);
  if (Array.isArray(bankPackage?.soalList)) {
    const bId = pkgIds[0] || '';
    const qIds = bankPackage.soalList.flatMap((q: any, idx: number) => [
      q?.SOAL_ID,
      q?.DetailSoalID,
      q?.id,
      bId ? `SOAL-${bId}-${Number(q?.id || q?.NomorSoal || idx + 1)}` : ''
    ]);
    recordDeletedSoalIds(qIds);
  }
  try {
    const resp = await fetch('/api/cbt/save-bank-soal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'DELETE_PACKAGE',
        bankPackage,
        packageId: bankPackage?.BankSoalID || bankPackage?.id,
        packageIds: pkgIds
      })
    });
    const data = await resp.json();
    return data;
  } catch (err: any) {
    console.warn('[cbtQuestionDirectService] Error deleteBankPackageDirect:', err);
    return { success: false, message: err?.message || 'Gagal menghapus paket dari spreadsheet' };
  }
}

const DELETED_UJIAN_STORAGE_KEY = 'erp_deleted_ujian_ids';

export function expandUjianAliasKeys(rawId: any): string[] {
  const s = String(rawId ?? '').trim().toUpperCase();
  if (!s) return [];
  const bare = s.startsWith('TOK-') ? s.slice(4) : s;
  return Array.from(new Set([s, bare, `TOK-${bare}`]));
}

export function getDeletedUjianIdSet(): Set<string> {
  const out = new Set<string>();
  if (typeof window === 'undefined') return out;
  try {
    const raw = localStorage.getItem(DELETED_UJIAN_STORAGE_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      parsed.forEach((v) => {
        expandUjianAliasKeys(v).forEach((k) => out.add(k));
      });
    }
  } catch {}
  return out;
}

export function recordDeletedUjianIds(ids: any[]) {
  if (typeof window === 'undefined' || !Array.isArray(ids) || ids.length === 0) return;
  try {
    const current = getDeletedUjianIdSet();
    ids.forEach((raw) => {
      expandUjianAliasKeys(raw).forEach((k) => current.add(k));
    });
    localStorage.setItem(DELETED_UJIAN_STORAGE_KEY, JSON.stringify(Array.from(current).slice(-600)));
  } catch {}
}

export function clearDeletedUjianIds(ids: any[]) {
  if (typeof window === 'undefined' || !Array.isArray(ids) || ids.length === 0) return;
  try {
    const current = getDeletedUjianIdSet();
    ids.forEach((raw) => {
      expandUjianAliasKeys(raw).forEach((k) => current.delete(k));
    });
    localStorage.setItem(DELETED_UJIAN_STORAGE_KEY, JSON.stringify(Array.from(current)));
  } catch {}
}

export function isUjianRowDeleted(row: any, deletedSet?: Set<string>): boolean {
  const set = deletedSet || getDeletedUjianIdSet();
  if (set.size === 0 || !row) return false;
  const candidates = [row.UjianID, row.ujianId, row.JadwalID, row.jadwalId, row.sesiId, row.idUjian, row.id];
  return candidates.some((v) => expandUjianAliasKeys(v).some((k) => set.has(k)));
}

export function isTokenRowDeleted(row: any, deletedSet?: Set<string>): boolean {
  const set = deletedSet || getDeletedUjianIdSet();
  if (set.size === 0 || !row) return false;
  const candidates = [row.UjianID, row.ujianId, row.sesiId, row.idUjian, row.TokenID, row.id];
  return candidates.some((v) => expandUjianAliasKeys(v).some((k) => set.has(k)));
}


