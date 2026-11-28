import { db } from '../data/db';
import { autoSyncEngine } from '../data/autoSyncEngine';
import { formatClockTime } from '../lib/utils';
import { deduplicateUjianSessions, deduplicateTokens } from './cbtDeduplication';
import { recordDeletedUjianIds } from '../services/cbtQuestionDirectService';

export { deduplicateUjianSessions, deduplicateTokens };






/**
 * Menyinkronkan Sesi Ujian CBT ke:
 * 1. Modul CBT (ujian_cbt & cbt_exams)
 * 2. Token Ujian (cbt_token_history & cbt_tokens)
 * 3. Jadwal Ujian CBT (cbt_schedules, jadwal_ujian)
 * 4. Antrian Google Spreadsheet Sync (Sheet UJIAN & TOKEN)
 */
export function syncStsToAllSystems(customList?: any[], options?: { skipAutoPush?: boolean }) {
  const skipAutoPush = Boolean(options?.skipAutoPush);
  const rawUjian = db.get('ujian_cbt');
  const existingUjian = Array.isArray(rawUjian) ? rawUjian : [];
  const sourceList = Array.isArray(customList) ? customList : existingUjian;

  // 1. Simpan ke CBT Exams (Dinamis sesuai seluruh jadwal yang ada)
  const fullUjian = deduplicateUjianSessions(sourceList);
  db.set('ujian_cbt', fullUjian, { skipPush: true });
  db.set('cbt_exams', fullUjian, { skipPush: true });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'ujian_cbt', skipPush: skipAutoPush } }));
  }

  // 2. Simpan ke Token History (1 Token per 1 Sesi)
  const sessionTokens = fullUjian.map((item: any) => ({
    id: `tok-${item.id || item.UjianID}`,
    sesiId: item.id || item.UjianID,
    UjianID: item.id || item.UjianID,
    mapel: item.mapel || item.Mapel,
    kelas: item.kelas || item.Kelas,
    token: item.token || item.Token,
    waktuDibuat: '19:30 WIB',
    kedaluwarsa: `${item.tglDisplay || item.tgl || ''}, 22:00 WIB`,
    status: 'Aktif' as const,
    proktor: item.pengawas || item.proktor || 'Guru Pengawas'
  }));
  const fullTokens = deduplicateTokens(sessionTokens);
  db.set('cbt_token_history', fullTokens, { skipPush: true });
  db.set('cbt_tokens', fullTokens, { skipPush: true });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_token_history', skipPush: skipAutoPush } }));
  }

  // 3. Simpan ke Jadwal Ujian CBT (Bukan Jadwal Pelajaran Mingguan!)
  // Jadwal Ujian bersifat insidental/berkala, terpisah dari Jadwal KBM Mingguan rutin 3x pertemuan
  const stsSchedules = sourceList.map((item, idx) => {
      let hari = 'Senin';
      try {
        const d = new Date(item.tgl);
        if (!isNaN(d.getTime())) {
          const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
          hari = days[d.getDay()] || 'Senin';
        }
      } catch {}

    return {
      id: `JDW-STS-26-${String(idx + 1).padStart(3, '0')}`,
      JadwalID: `JDW-STS-26-${String(idx + 1).padStart(3, '0')}`,
      Hari: hari,
      hari: hari,
      Tanggal: item.tgl,
      tgl: item.tgl,
      tglDisplay: item.tglDisplay,
      JamMulai: item.jamMulai,
      jamMulai: item.jamMulai,
      JamSelesai: item.jamSelesai,
      jamSelesai: item.jamSelesai,
      Jam: `${item.jamMulai} - ${item.jamSelesai} WIB`,
      jam: `${item.jamMulai} - ${item.jamSelesai} WIB`,
      Kelas: item.kelas,
      kelas: item.kelas,
      NamaKelas: item.kelas,
      Mapel: item.mapel,
      mapel: item.mapel,
      NamaMapel: item.mapel,
      Guru: item.pengawas || 'Guru Pengampu / Proktor',
      guru: item.pengawas || 'Guru Pengampu / Proktor',
      NamaGuru: item.pengawas || 'Guru Pengampu / Proktor',
      Ruangan: `Ruang CBT (${item.kelas})`,
      ruang: `Ruang CBT (${item.kelas})`,
      TahunAjaran: '2026/2027',
      tahunAjaran: '2026/2027',
      Semester: 'Ganjil',
      semester: 'Ganjil',
      Status: item.status || 'Terjadwal',
      status: item.status || 'Terjadwal',
      Kategori: 'Ujian STS Ganjil',
      kategori: 'Ujian STS Ganjil',
      kategoriBelajar: 'Semua',
      Token: item.token,
      token: item.token,
      UjianID: item.id
    };
  });

  db.set('cbt_schedules', stsSchedules, { skipPush: true });
  db.set('jadwal_ujian', stsSchedules, { skipPush: true });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_schedules', skipPush: skipAutoPush } }));
  }

  // 4. Bersihkan Jadwal Pelajaran Mingguan dari kontaminasi jadwal ujian
  // Jadwal Mingguan KTCT Tambora secara ketat menganut Skema 3x Pertemuan Sinkron per Minggu (Senin, Rabu/Kamis, Minggu)
  const isExamItem = (item: any) => {
    if (!item) return false;
    const id = String(item.id || item.JadwalID || item.UjianID || '').toUpperCase();
    if (id.startsWith('JDW-STS-') || id.startsWith('SES-STS-') || id.startsWith('CBT-') || id.startsWith('UJIAN-')) return true;
    const kat = String(item.Kategori || item.kategori || '').toLowerCase();
    if (kat.includes('ujian') || kat.includes('cbt') || kat.includes('sts') || kat.includes('sas') || kat.includes('asesmen')) return true;
    const r = String(item.Ruang || item.ruang || item.Ruangan || '').toLowerCase();
    if (r.includes('ruang cbt') || r.includes('laboratorium cbt')) return true;
    if (item.Token || item.token || item.UjianID || item.ujianId) return true;
    return false;
  };

  const rawWeekly = (db.get('jadwal_rombel') || db.get('academic_schedules') || db.get('jadwal_pelajaran') || db.get('schedule') || []) as any[];
  const cleanWeekly = Array.isArray(rawWeekly) ? rawWeekly.filter((j: any) => !isExamItem(j)) : [];

  db.set('academic_schedules', cleanWeekly, { skipPush: true });
  db.set('jadwal_rombel', cleanWeekly, { skipPush: true });
  db.set('jadwal_pelajaran', cleanWeekly, { skipPush: true });
  db.set('schedule', cleanWeekly, { skipPush: true });
  db.set('jadwal', cleanWeekly, { skipPush: true });
  db.set('JADWAL', cleanWeekly, { skipPush: true });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'academic_schedules', skipPush: skipAutoPush } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'jadwal_rombel', skipPush: skipAutoPush } }));
  }

  // 5. Push ke Google Spreadsheet antrean tabel CBT (paksa truncate agar sesi terhapus tidak muncul lagi)
  if (!skipAutoPush) {
    try {
      ['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN'].forEach((t) =>
        autoSyncEngine.markTableSavedLocally(t, 120000)
      );
      autoSyncEngine
        .pushSpecificTables(['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN'], {
          forceTruncate: true
        })
        .catch(() => {});
      if (cleanWeekly.length > 0) {
        autoSyncEngine.pushSpecificTables(['JADWAL']).catch(() => {});
      }
    } catch (err) {
      console.warn('AutoSync push error:', err);
    }
  }

  return { fullUjian, fullTokens, stsSchedules, cleanWeeklySchedules: cleanWeekly };
}

/**
 * MENGHAPUS SEMUA JADWAL UJIAN CBT KE AKAR-AKARNYA SECARA PERMANEN
 * Menghapus dari memori db, localStorage, IndexedDB, token sesi, dan Google Spreadsheet
 */
export async function purgeAllExamSchedulesPermanently(): Promise<{ success: boolean; message?: string }> {
  const collectIds = (keys: string[]) => {
    const ids: string[] = [];
    for (const k of keys) {
      const arr = db.get(k);
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const val = item?.id || item?.UjianID || item?.JadwalID || item?.TokenID || item?.sesiId;
          if (val) ids.push(String(val));
        }
      }
    }
    return Array.from(new Set(ids));
  };
  const purgedIds = collectIds(['ujian_cbt', 'cbt_exams', 'ujian', 'cbt_schedules', 'jadwal_ujian', 'cbt_token_history', 'cbt_tokens']);
  recordDeletedUjianIds(purgedIds);

  ['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN', 'ujian_cbt'].forEach((t) =>
    autoSyncEngine.markTableSavedLocally(t, 180000)
  );

  // 1. Kosongkan seluruh tabel memori terkait sesi ujian CBT tanpa memicu push queue duplikat
  db.set('ujian_cbt', [], { skipPush: true });
  db.set('cbt_exams', [], { skipPush: true });
  db.set('ujian', [], { skipPush: true });
  db.set('cbt_schedules', [], { skipPush: true });
  db.set('jadwal_ujian', [], { skipPush: true });
  db.set('cbt_sessions', [], { skipPush: true });
  db.set('cbt_token_history', [], { skipPush: true });
  db.set('cbt_tokens', [], { skipPush: true });
  db.set('tokens', [], { skipPush: true });

  // 2. Hapus permanen seluruh kunci di localStorage & sessionStorage
  if (typeof window !== 'undefined') {
    const keysToRemove = [
      'erp_ujian_cbt', 'erp_cbt_exams', 'erp_ujian', 'erp_UJIAN', 'erp_cbt_ujian', 'erp_CBT_UJIAN',
      'erp_cbt_schedules', 'erp_jadwal_ujian', 'erp_JADWAL_UJIAN', 'erp_cbt_sessions',
      'erp_cbt_token_history', 'erp_cbt_tokens', 'erp_tokens', 'erp_TOKEN', 'erp_CBT_TOKEN'
    ];
    keysToRemove.forEach(k => {
      try { localStorage.removeItem(k); } catch {}
      try { sessionStorage.removeItem(k); } catch {}
    });

    // 3. Lepaskan penanda bahwa jadwal telah dikosongkan total secara manual
    try {
      localStorage.setItem('erp_schedules_manually_wiped', 'true');
    } catch {}

    // 4. Trigger universal custom events
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'ujian_cbt', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_schedules', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'jadwal_ujian', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_token_history', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-cbt-updated', { detail: { action: 'PURGE_ALL_SCHEDULES' } }));
  }

  // 5. Bersihkan cache server & hapus permanen di Google Spreadsheet via server + pushSpecificTables
  try {
    await fetch('/api/cbt/delete-schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purgeAll: true, deletedIds: purgedIds })
    }).catch(() => null);

    await autoSyncEngine.pushSpecificTables(
      ['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN'],
      { forceTruncate: true, deletedIds: purgedIds }
    );
    return { success: true };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Gagal mengosongkan spreadsheet' };
  }
}
