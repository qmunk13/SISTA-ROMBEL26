/**
 * Database Cleanup Utility
 * Membersihkan data duplikat, baris kosong (null/undefined/blank),
 * serta memulihkan integritas relasi antara Bank Soal dan Penugasan KBM di ERP & Google Sheets.
 */

import { db } from '../data/db';
import { useStore } from '../store';
import { getStoredGasUrl } from './gasSync';
import { fetchFromGAS } from '../lib/api';
import Swal from 'sweetalert2';

export interface CleanupReport {
  timestamp: string;
  totalRemoved: number;
  totalCleaned: number;
  details: {
    bankSoal: { before: number; after: number; removed: number };
    soalButir: { before: number; after: number; removed: number };
    penugasan: { before: number; after: number; removed: number };
    silabus: { before: number; after: number; removed: number };
    siswa: { before: number; after: number; removed: number };
    keuangan: { before: number; after: number; removed: number };
  };
  spreadsheetSynced: boolean;
  message: string;
}

/**
 * Normalisasi string kunci untuk deduplikasi
 */
function cleanKey(val: any): string {
  if (val === undefined || val === null) return '';
  return String(val).trim().toLowerCase();
}

/**
 * 1. Pembersihan Bank Soal (cbt_bank_soal, cbt_questions, BANK_SOAL)
 */
export function cleanupBankSoal(): { cleaned: any[]; removedCount: number; beforeCount: number } {
  const rawList = (db.get('cbt_bank_soal') || db.get('cbt_questions') || db.get('BANK_SOAL') || []) as any[];
  const beforeCount = Array.isArray(rawList) ? rawList.length : 0;

  if (!Array.isArray(rawList) || rawList.length === 0) {
    return { cleaned: [], removedCount: 0, beforeCount: 0 };
  }

  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();
  const cleaned: any[] = [];

  rawList.forEach((item: any, idx: number) => {
    if (!item || typeof item !== 'object') return;

    const id = String(item.id || item.BankSoalID || item.bankSoalId || '').trim();
    const mapel = String(item.mapel || item.Mapel || item.namaMapel || '').trim();
    const topik = String(item.topik || item.Topik || item.temaModul || item.topikSubTugas || '').trim();
    const kodeSub = String(item.kodeSubTugas || item.KodeSubTugas || '').trim();
    const kelas = String(item.kelas || item.Kelas || '').replace(/\D/g, '');

    // Abaikan baris kosong total
    if (!id && !mapel && !topik) return;
    if (mapel.toLowerCase() === 'undefined' || topik.toLowerCase() === 'undefined') return;

    // Bersihkan butir soal di dalam paket
    let soalList: any[] = [];
    if (Array.isArray(item.soalList)) {
      soalList = item.soalList;
    } else if (typeof item.SoalJSON === 'string') {
      try {
        soalList = JSON.parse(item.SoalJSON);
      } catch {
        soalList = [];
      }
    }

    const cleanedSoalList = (soalList || []).filter((s: any) => {
      if (!s || typeof s !== 'object') return false;
      const q = String(s.pertanyaan || s.soal || s.Pertanyaan || '').trim();
      return q.length > 2 && q !== '-' && q !== 'undefined';
    }).map((s: any, sIdx: number) => ({
      ...s,
      id: s.id || sIdx + 1,
      pertanyaan: s.pertanyaan || s.soal || s.Pertanyaan || `Soal No. ${sIdx + 1}`,
      kunci: String(s.kunci || s.Kunci || s.kunciJawaban || 'a').toLowerCase().trim(),
      bobot: Number(s.bobot || s.Bobot || 5) || 5
    }));

    // Natural signature untuk deteksi paket kembar
    const signature = `${cleanKey(mapel)}__${cleanKey(kelas)}__${cleanKey(kodeSub || topik)}`;
    const idKey = cleanKey(id);

    if (idKey && seenIds.has(idKey)) {
      return; // Duplikat ID
    }

    if (signature && signature !== '____' && seenSignatures.has(signature)) {
      // Jika signature sama tetapi paket ini punya butir soal lebih banyak, timpa yang lama
      const existingIdx = cleaned.findIndex(c => `${cleanKey(c.mapel)}__${cleanKey(c.kelas)}__${cleanKey(c.kodeSubTugas || c.topik)}` === signature);
      if (existingIdx !== -1 && cleanedSoalList.length > (cleaned[existingIdx].soalList?.length || 0)) {
        cleaned[existingIdx] = {
          ...item,
          id: id || cleaned[existingIdx].id,
          soalList: cleanedSoalList,
          jumlahSoal: cleanedSoalList.length,
          JumlahSoal: cleanedSoalList.length,
          SoalJSON: JSON.stringify(cleanedSoalList)
        };
      }
      return;
    }

    if (idKey) seenIds.add(idKey);
    if (signature && signature !== '____') seenSignatures.add(signature);

    cleaned.push({
      ...item,
      id: id || `BNK-${cleaned.length + 1}`,
      BankSoalID: id || `BNK-${cleaned.length + 1}`,
      mapel: mapel || 'Mata Pelajaran',
      kelas: kelas || '4',
      soalList: cleanedSoalList,
      jumlahSoal: cleanedSoalList.length,
      JumlahSoal: cleanedSoalList.length,
      SoalJSON: JSON.stringify(cleanedSoalList),
      updatedAt: item.updatedAt || new Date().toISOString().slice(0, 10)
    });
  });

  const removedCount = Math.max(0, beforeCount - cleaned.length);

  // Simpan hasil pembersihan ke database lokal
  db.set('cbt_bank_soal', cleaned, { skipPush: true });
  db.set('cbt_questions', cleaned, { skipPush: true });
  db.set('BANK_SOAL', cleaned, { skipPush: true });
  db.set('bank_soal', cleaned, { skipPush: true });

  return { cleaned, removedCount, beforeCount };
}

/**
 * 2. Pembersihan & Relasi Penugasan (tugas_kbm, PENUGASAN, tugas)
 */
export function cleanupPenugasan(cleanedBankSoal?: any[]): { cleaned: any[]; removedCount: number; beforeCount: number } {
  const rawTasks = (db.get('tugas_kbm') || db.get('PENUGASAN') || db.get('tugas') || []) as any[];
  const beforeCount = Array.isArray(rawTasks) ? rawTasks.length : 0;

  if (!Array.isArray(rawTasks) || rawTasks.length === 0) {
    return { cleaned: [], removedCount: 0, beforeCount: 0 };
  }

  const bankList = cleanedBankSoal || (db.get('cbt_bank_soal') as any[]) || [];
  const bankBySubTugas = new Map<string, any>();
  const bankById = new Map<string, any>();

  bankList.forEach(b => {
    if (b.kodeSubTugas) bankBySubTugas.set(cleanKey(b.kodeSubTugas), b);
    if (b.id) bankById.set(cleanKey(b.id), b);
    if (b.BankSoalID) bankById.set(cleanKey(b.BankSoalID), b);
  });

  const seenTaskKeys = new Set<string>();
  const cleaned: any[] = [];

  rawTasks.forEach((task: any, idx: number) => {
    if (!task || typeof task !== 'object') return;

    const id = String(task.id || task.TugasID || task.idTugas || '').trim();
    const judul = String(task.judul || task.Judul || task.nama || task.namaTugas || '').trim();
    const mapel = String(task.mapel || task.Mapel || task.mataPelajaran || '').trim();
    const kelas = String(task.kelas || task.Kelas || '').replace(/\D/g, '');
    const kodeSub = String(task.kodeSubTugas || task.KodeSubTugas || task.unitCode || '').trim();

    // Buang baris kosong tanpa judul dan ID
    if (!id && !judul) return;
    if (judul.toLowerCase() === 'undefined' || judul === '-' || judul.length < 2) return;

    // Relasikan dengan Bank Soal yang sah
    let matchedBank = bankById.get(cleanKey(id)) || 
                      (kodeSub ? bankBySubTugas.get(cleanKey(kodeSub)) : null) ||
                      (task.bankSoalId ? bankById.get(cleanKey(task.bankSoalId)) : null);

    let soalList = Array.isArray(task.soalList) ? task.soalList : [];
    if (soalList.length === 0 && matchedBank && Array.isArray(matchedBank.soalList) && matchedBank.soalList.length > 0) {
      soalList = matchedBank.soalList;
    }

    // Bersihkan butir soal dari tugas
    soalList = soalList.filter((s: any) => {
      if (!s) return false;
      const q = String(s.pertanyaan || s.soal || '').trim();
      return q.length > 1 && q !== '-';
    });

    const uniqueKey = `${cleanKey(judul)}__${cleanKey(kelas)}__${cleanKey(kodeSub || mapel)}`;
    if (seenTaskKeys.has(uniqueKey)) {
      return; // Lewati duplikat tugas
    }
    seenTaskKeys.add(uniqueKey);

    cleaned.push({
      ...task,
      id: id || `TGS-${idx + 1}`,
      TugasID: id || `TGS-${idx + 1}`,
      judul: judul,
      mapel: mapel || (matchedBank ? matchedBank.mapel : 'Mata Pelajaran'),
      kelas: kelas || '4',
      kodeSubTugas: kodeSub || (matchedBank ? matchedBank.kodeSubTugas : undefined),
      soalList: soalList,
      totalSoal: soalList.length,
      status: task.status || 'Aktif Mengumpulkan',
      updatedAt: task.updatedAt || new Date().toISOString().slice(0, 10)
    });
  });

  const removedCount = Math.max(0, beforeCount - cleaned.length);

  db.set('tugas_kbm', cleaned, { skipPush: true });
  db.set('PENUGASAN', cleaned, { skipPush: true });
  db.set('tugas', cleaned, { skipPush: true });

  return { cleaned, removedCount, beforeCount };
}

/**
 * 3. Pembersihan Silabus (master_silabus)
 */
export function cleanupSilabus(): { cleaned: any[]; removedCount: number; beforeCount: number } {
  const rawSilabus = (db.get('master_silabus') || []) as any[];
  const beforeCount = Array.isArray(rawSilabus) ? rawSilabus.length : 0;

  if (!Array.isArray(rawSilabus) || rawSilabus.length === 0) {
    return { cleaned: [], removedCount: 0, beforeCount: 0 };
  }

  const seen = new Set<string>();
  const cleaned: any[] = [];

  rawSilabus.forEach((row: any, idx: number) => {
    if (!row || typeof row !== 'object') return;
    const mapel = String(row.mataPelajaran || row.mapel || '').trim();
    const topik = String(row.topikSubTugas || row.temaModul || '').trim();
    const kodeSub = String(row.kodeSubTugas || '').trim();
    const kelas = String(row.kelas || '').replace(/\D/g, '');

    if (!mapel && !topik && !kodeSub) return;

    const signature = kodeSub ? cleanKey(kodeSub) : `${cleanKey(mapel)}__${cleanKey(kelas)}__${cleanKey(topik)}`;
    if (signature && seen.has(signature)) return;
    if (signature) seen.add(signature);

    cleaned.push({
      ...row,
      no: idx + 1,
      kelas: kelas || '4',
      mataPelajaran: mapel,
      topikSubTugas: topik
    });
  });

  const removedCount = Math.max(0, beforeCount - cleaned.length);
  db.set('master_silabus', cleaned, { skipPush: true });

  return { cleaned, removedCount, beforeCount };
}

/**
 * Eksekusi Rutin Pembersihan Total Database (Database Cleanup Engine)
 */
export async function executeDatabaseCleanup(options?: { syncToSpreadsheet?: boolean }): Promise<CleanupReport> {
  const syncToSheets = options?.syncToSpreadsheet ?? true;

  // 1. Bersihkan Bank Soal
  const bankResult = cleanupBankSoal();

  // 2. Bersihkan & sinkronkan relasi Penugasan
  const penugasanResult = cleanupPenugasan(bankResult.cleaned);

  // 3. Bersihkan Silabus
  const silabusResult = cleanupSilabus();

  // 4. Bersihkan Siswa (Hapus baris kosong tanpa nama & NOPDKT)
  const currentStudents = useStore.getState().students || [];
  const beforeSiswa = currentStudents.length;
  const cleanedSiswa = currentStudents.filter(s => {
    if (!s) return false;
    const name = String(s.name || s.nama || '').trim();
    const nopdkt = String(s.nopdkt || s.nis || s.nisn || s.nik || '').trim();
    return (name.length > 1 && name !== '-' && name !== 'undefined') || (nopdkt.length > 2 && nopdkt !== '-');
  });
  if (cleanedSiswa.length !== beforeSiswa) {
    useStore.getState().setStudents(cleanedSiswa);
    db.set('students', cleanedSiswa, { skipPush: true });
    db.set('siswa', cleanedSiswa, { skipPush: true });
    db.set('SISWA', cleanedSiswa, { skipPush: true });
  }
  const removedSiswa = Math.max(0, beforeSiswa - cleanedSiswa.length);

  // 5. Bersihkan data Keuangan
  const rawTagihan = (db.get('keuangan_tagihan') || []) as any[];
  const beforeTagihan = rawTagihan.length;
  const seenTagihan = new Set<string>();
  const cleanedTagihan = rawTagihan.filter((t: any) => {
    if (!t) return false;
    const id = String(t.id || t.TagihanID || '').trim();
    if (!id || seenTagihan.has(id)) return false;
    seenTagihan.add(id);
    return true;
  });
  db.set('keuangan_tagihan', cleanedTagihan, { skipPush: true });
  db.set('TAGIHAN', cleanedTagihan, { skipPush: true });
  const removedKeuangan = Math.max(0, beforeTagihan - cleanedTagihan.length);

  // Hitung total data terhapus & tersisa
  const totalRemoved = bankResult.removedCount + penugasanResult.removedCount + silabusResult.removedCount + removedSiswa + removedKeuangan;
  const totalCleaned = bankResult.cleaned.length + penugasanResult.cleaned.length + silabusResult.cleaned.length + cleanedSiswa.length + cleanedTagihan.length;

  let spreadsheetSynced = false;

  // 6. Sinkronkan ke Google Spreadsheet jika GAS URL tersedia
  if (syncToSheets) {
    const gasUrl = getStoredGasUrl();
    if (gasUrl) {
      try {
        const payload: Record<string, any[]> = {
          BANK_SOAL: bankResult.cleaned,
          PENUGASAN: penugasanResult.cleaned,
          MASTER_SILABUS: silabusResult.cleaned,
          SISWA: cleanedSiswa
        };

        await fetchFromGAS(gasUrl, {
          action: 'MASS_SYNC_ALL',
          allData: payload,
          allDataJson: JSON.stringify(payload),
          forceTruncate: false
        });
        spreadsheetSynced = true;
      } catch (gasErr: any) {
        console.warn('Google Sheets cleanup sync notice:', gasErr?.message);
      }
    }
  }

  // Notifikasi event ke seluruh UI
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cleanup_completed' } }));

  return {
    timestamp: new Date().toLocaleString('id-ID'),
    totalRemoved,
    totalCleaned,
    details: {
      bankSoal: { before: bankResult.beforeCount, after: bankResult.cleaned.length, removed: bankResult.removedCount },
      soalButir: { before: 0, after: 0, removed: 0 },
      penugasan: { before: penugasanResult.beforeCount, after: penugasanResult.cleaned.length, removed: penugasanResult.removedCount },
      silabus: { before: silabusResult.beforeCount, after: silabusResult.cleaned.length, removed: silabusResult.removedCount },
      siswa: { before: beforeSiswa, after: cleanedSiswa.length, removed: removedSiswa },
      keuangan: { before: beforeTagihan, after: cleanedTagihan.length, removed: removedKeuangan }
    },
    spreadsheetSynced,
    message: totalRemoved > 0 
      ? `Pembersihan berhasil: ${totalRemoved} data duplikat/rusak dihapus. Integritas Bank Soal & Penugasan pulih.`
      : 'Database sudah bersih: Tidak ditemukan data duplikat atau baris kosong yang merusak relasi.'
  };
}

/**
 * Entry point interaktif yang dapat dipanggil dari menu Settings atau Panel Admin
 */
export async function initDatabaseCleanup(options?: { promptConfirm?: boolean }): Promise<CleanupReport | null> {
  const shouldPrompt = options?.promptConfirm ?? true;

  if (shouldPrompt) {
    const confirm = await Swal.fire({
      title: 'Jalankan Database Cleanup?',
      html: `
        <div style="text-align: left; font-size: 13px; line-height: 1.6;">
          <p>Fitur ini akan melakukan sanitasi menyeluruh:</p>
          <ul style="margin-left: 20px; list-style-type: disc;">
            <li>Menghapus baris duplikat & baris kosong (null) di <strong>Bank Soal</strong></li>
            <li>Memulihkan relasi soal pada modul <strong>Penugasan Siswa</strong></li>
            <li>Membersihkan baris kosong pada <strong>Silabus & Siswa</strong></li>
            <li>Menyinkronkan data bersih ke Google Spreadsheet</li>
          </ul>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#4f46e5',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Bersihkan Sekarang',
      cancelButtonText: 'Batal'
    });

    if (!confirm.isConfirmed) {
      return null;
    }
  }

  Swal.fire({
    title: 'Sedang Membersihkan Database...',
    text: 'Memeriksa duplikasi data dan merekonsiliasi relasi Bank Soal & Penugasan...',
    allowOutsideClick: false,
    didOpen: () => {
      Swal.showLoading();
    }
  });

  try {
    const report = await executeDatabaseCleanup({ syncToSpreadsheet: true });

    await Swal.fire({
      title: 'Pembersihan Selesai!',
      html: `
        <div style="text-align: left; font-size: 13px; line-height: 1.6;">
          <p style="font-weight: bold; color: #16a34a; margin-bottom: 8px;">
            ${report.message}
          </p>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px; margin-top: 8px;">
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
              <span>Bank Soal:</span>
              <strong>${report.details.bankSoal.after} paket (dibersihkan: ${report.details.bankSoal.removed})</strong>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
              <span>Penugasan Siswa:</span>
              <strong>${report.details.penugasan.after} tugas (dibersihkan: ${report.details.penugasan.removed})</strong>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 4px;">
              <span>Silabus Kurikulum:</span>
              <strong>${report.details.silabus.after} silabus (dibersihkan: ${report.details.silabus.removed})</strong>
            </div>
            <div style="display: flex; justify-content: space-between;">
              <span>Sinkronisasi Spreadsheet:</span>
              <strong style="color: ${report.spreadsheetSynced ? '#16a34a' : '#d97706'}">
                ${report.spreadsheetSynced ? '✓ Berhasil disinkronkan' : 'Tersimpan lokal'}
              </strong>
            </div>
          </div>
        </div>
      `,
      icon: 'success',
      confirmButtonColor: '#4f46e5'
    });

    return report;
  } catch (err: any) {
    Swal.fire({
      title: 'Gagal Menjalankan Cleanup',
      text: err?.message || 'Terjadi kesalahan saat membersihkan data.',
      icon: 'error',
      confirmButtonColor: '#e11d48'
    });
    return null;
  }
}
