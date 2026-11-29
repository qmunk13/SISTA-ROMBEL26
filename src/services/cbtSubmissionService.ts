import { db } from '../data/db';
import { getStoredGasUrl } from '../utils/gasSync';
import { DEFAULT_APP_CONFIG } from '../data/config';
import { recordCbtHeartbeat } from '../utils/cbtMonitorHelper';

const RECENT_CBT_RESULTS_KEY = 'sista_recent_cbt_results_v1';
const OFFLINE_QUEUE_KEY = 'sista_offline_submit_queue_v1';
const RECENT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface CbtSubmissionPayload {
  idHasil?: string;
  HasilUjianID?: string;
  idUjian?: string;
  UjianID?: string;
  ujianId?: string;
  idJadwal?: string;
  bankSoalId?: string;
  mapel?: string;
  namaUjian?: string;
  jenjang?: string;
  kelas?: string;
  nisn?: string;
  namaSiswa?: string;
  studentId?: string;
  siswaId?: string;
  nilaiMentah?: number;
  nilaiAkhir?: number;
  nilai?: number;
  benar?: number;
  salah?: number;
  totalSoal?: number;
  pelanggaran?: number;
  status?: string;
  durasi?: string;
  durasiPengerjaan?: string;
  tahunAjaran?: string;
  semester?: string;
  jenisAsesmen?: string;
  token?: string;
  guru?: string;
  waktuMulai?: string;
  waktuSelesai?: string;
  jawabanDetail?: Array<{
    nomorSoal: number;
    jawabanSiswa: string;
    kunci: string;
    isCorrect: boolean;
    bobot?: number;
  }>;
  [key: string]: any;
}

function cleanStudentDigits(val: any): string {
  return String(val || '').replace(/^'+/, '').replace(/\D/g, '').trim();
}

function normalizeExamIdVariants(idVal: any): string[] {
  const raw = String(idVal || '').trim().toLowerCase();
  if (!raw || raw === '-') return [];
  const variants = new Set<string>([raw]);
  if (raw.startsWith('jdw-')) variants.add(raw.replace(/^jdw-/, 'ses-'));
  if (raw.startsWith('ses-')) variants.add(raw.replace(/^ses-/, 'jdw-'));
  return Array.from(variants);
}

function extractResultExamKeys(row: any): string[] {
  const keys = new Set<string>();
  [
    row?.UjianID,
    row?.ujianId,
    row?.idUjian,
    row?.examId,
    row?.IdJadwal,
    row?.idJadwal,
    row?.BankSoalID,
    row?.bankSoalId
  ].forEach((val) => {
    normalizeExamIdVariants(val).forEach((v) => keys.add(v));
  });
  return Array.from(keys);
}

function extractResultStudentKeys(row: any): { nisn: string; siswaId: string; nama: string } {
  const nisn = cleanStudentDigits(row?.NISN || row?.nisn);
  const siswaId = String(row?.SiswaID || row?.siswaId || row?.studentId || '').replace(/^SIS_/, '').trim().toLowerCase();
  const nama = String(row?.NamaSiswa || row?.namaSiswa || row?.nama || '').trim().toLowerCase();
  return { nisn, siswaId, nama };
}

function isSameCbtResultIdentity(a: any, b: any): boolean {
  const keysA = extractResultExamKeys(a);
  const keysB = extractResultExamKeys(b);
  const hasExamOverlap = keysA.some((k) => keysB.includes(k));
  const titleA = String(a?.NamaUjian || a?.namaUjian || a?.examName || '').trim().toLowerCase();
  const titleB = String(b?.NamaUjian || b?.namaUjian || b?.examName || '').trim().toLowerCase();
  const sameExam = hasExamOverlap || (Boolean(titleA) && titleA === titleB && keysA.length === 0 && keysB.length === 0);
  if (!sameExam) return false;

  const stuA = extractResultStudentKeys(a);
  const stuB = extractResultStudentKeys(b);
  if (stuA.nisn.length >= 6 && stuB.nisn.length >= 6) {
    return stuA.nisn === stuB.nisn;
  }
  if (stuA.siswaId && stuB.siswaId && stuA.siswaId === stuB.siswaId) {
    return true;
  }
  if (stuA.nama && stuB.nama && stuA.nama === stuB.nama) {
    return true;
  }
  return false;
}

export function getRecentLocalCbtResults(): any[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RECENT_CBT_RESULTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter((item) => {
      const ts = new Date(item?.createdAt || item?.CreatedAt || item?.waktuSelesai || item?.WaktuSelesai || 0).getTime();
      return !ts || now - ts <= RECENT_TTL_MS;
    });
  } catch {
    return [];
  }
}

export function recordRecentLocalCbtResult(result: any): void {
  if (typeof window === 'undefined' || !result) return;
  try {
    const compact = { ...result };
    delete compact.JawabanDetailJSON;
    delete compact.jawabanDetail;
    const existing = getRecentLocalCbtResults().filter((r) => !isSameCbtResultIdentity(r, compact));
    const next = [compact, ...existing].slice(0, 50);
    localStorage.setItem(RECENT_CBT_RESULTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota warning
  }
}

function getQueuedCbtResultEntries(): any[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((item: any) => item?.mode === 'cbt' && item?.payload)
      .map((item: any) => {
        const p = item.payload;
        const examId = String(p.idUjian || p.UjianID || p.ujianId || p.idJadwal || 'UJ-001').trim();
        const cleanNisn = String(p.nisn || p.NISN || '').replace(/^'+/, '').trim();
        const finalNilai = Number(p.nilaiAkhir ?? p.nilai ?? p.nilaiMentah ?? 0);
        return {
          ...p,
          id: p.HasilUjianID || p.idHasil || `HSL-OFFLINE-${examId}`,
          HasilUjianID: p.HasilUjianID || p.idHasil || `HSL-OFFLINE-${examId}`,
          UjianID: examId,
          idUjian: examId,
          IdJadwal: p.idJadwal || examId,
          idJadwal: p.idJadwal || examId,
          BankSoalID: p.bankSoalId || examId,
          bankSoalId: p.bankSoalId || examId,
          SiswaID: p.siswaId || p.studentId || cleanNisn,
          NISN: cleanNisn,
          nisn: cleanNisn,
          NamaSiswa: p.namaSiswa,
          NamaUjian: p.namaUjian || p.mapel,
          Mapel: p.mapel,
          Nilai: finalNilai,
          nilaiAkhir: finalNilai,
          StatusTuntas: p.status || (finalNilai >= 65 ? 'LULUS' : 'REMEDIAL'),
          WaktuSelesai: p.waktuSelesai || item.queuedAt || new Date().toISOString(),
          CreatedAt: item.queuedAt || p.waktuSelesai || new Date().toISOString(),
          isOfflineQueued: true
        };
      });
  } catch {
    return [];
  }
}

/**
 * Menggabungkan HASIL_UJIAN dari Google Sheet dengan hasil CBT lokal terbaru / antrean offline
 * agar hasil ujian yang baru saja dikerjakan siswa tidak terhapus saat auto-sync berjalan
 * sebelum Google Sheet sempat mempropagasi baris terbaru.
 */
export function mergeRemoteWithLocalCbtResults(remoteRows: any[]): any[] {
  const safeRemote = Array.isArray(remoteRows) ? remoteRows.filter(Boolean) : [];
  const merged = [...safeRemote];
  const now = Date.now();
  const RECENT_WINDOW_MS = 30 * 60 * 1000;

  const currentLocal = [
    ...((db.get('hasil_ujian') as any[]) || []),
    ...((db.get('cbt_exam_results') as any[]) || [])
  ].filter((row) => {
    if (!row) return false;
    if (row.isOfflineQueued) return true;
    const ts = new Date(row.CreatedAt || row.createdAt || row.WaktuSelesai || row.waktuSelesai || 0).getTime();
    return Boolean(ts && now - ts <= RECENT_WINDOW_MS);
  });

  const protectedLocalRows = [
    ...getQueuedCbtResultEntries(),
    ...getRecentLocalCbtResults(),
    ...currentLocal
  ];

  protectedLocalRows.forEach((localRow) => {
    if (!localRow) return;
    const existsInRemote = merged.some((r) => isSameCbtResultIdentity(r, localRow));
    if (!existsInRemote) {
      merged.unshift(localRow);
    }
  });

  return merged;
}

export function buildNormalizedCbtResult(payload: CbtSubmissionPayload): {
  normalizedResult: Record<string, any>;
  idHasil: string;
  finalNilai: number;
  cleanNisn: string;
  examId: string;
  targetStudentId: string;
  targetKelas: string;
  targetNisn: string;
  targetNama: string;
  jawabanDetail: any[];
  nowIso: string;
  nowDate: string;
} {
  const nowIso = new Date().toISOString();
  const nowDate = nowIso.slice(0, 10);
  const idHasil = payload.HasilUjianID || payload.idHasil || `HSL-${Date.now()}`;
  const finalNilai = Number(payload.nilaiAkhir ?? payload.nilai ?? payload.nilaiMentah ?? 0);
  const finalStatus = payload.status || (finalNilai >= 65 ? 'LULUS' : 'REMEDIAL');

  const cleanNisn = String(payload.nisn || payload.NISN || '').replace(/^'+/, '').trim();
  const examId = String(payload.idUjian || payload.UjianID || payload.ujianId || payload.idJadwal || 'UJ-001').trim();
  const idJadwal = String(payload.idJadwal || payload.IdJadwal || examId || 'JDW-001').trim();
  const bankSoalId = String(payload.bankSoalId || payload.BankSoalID || examId).trim();
  const jawabanDetail = Array.isArray(payload.jawabanDetail) ? payload.jawabanDetail : [];

  const allStudents = (db.get('students') as any[]) || (db.get('users') as any[]) || [];
  const studentRef = allStudents.find((s: any) =>
    (cleanNisn && (String(s.nisn || '').replace(/^'+/, '') === cleanNisn || s.nis === cleanNisn || s.username === cleanNisn)) ||
    (payload.studentId && (s.id === payload.studentId || s.siswaId === payload.studentId)) ||
    (payload.namaSiswa && s.name && s.name.trim().toLowerCase() === payload.namaSiswa.trim().toLowerCase())
  );
  const targetStudentId = String(payload.studentId || payload.siswaId || studentRef?.id || cleanNisn || `SIS-${Date.now()}`).trim();
  const targetKelas = payload.kelas || studentRef?.class || studentRef?.kelas || studentRef?.rombel || 'Kelas X';
  const targetNisn = cleanNisn || String(studentRef?.nisn || studentRef?.nis || '-').replace(/^'+/, '');
  const targetNama = payload.namaSiswa || studentRef?.name || studentRef?.nama || 'Siswa';

  const normalizedResult: Record<string, any> = {
    id: idHasil,
    HasilUjianID: idHasil,
    idHasil: idHasil,
    UjianID: examId,
    idUjian: examId,
    ujianId: examId,
    IdJadwal: idJadwal,
    idJadwal: idJadwal,
    BankSoalID: bankSoalId,
    bankSoalId: bankSoalId,
    Mapel: payload.mapel,
    mapel: payload.mapel,
    NamaUjian: payload.namaUjian || payload.mapel,
    namaUjian: payload.namaUjian || payload.mapel,
    jenjang: payload.jenjang || 'SMA',
    Kelas: targetKelas,
    kelas: targetKelas,
    SiswaID: targetStudentId,
    siswaId: targetStudentId,
    studentId: targetStudentId,
    nisn: cleanNisn,
    NISN: cleanNisn,
    namaSiswa: targetNama,
    NamaSiswa: targetNama,
    nilai: finalNilai,
    Nilai: finalNilai,
    nilaiMentah: payload.nilaiMentah ?? finalNilai,
    nilaiAkhir: finalNilai,
    NilaiAkhir: finalNilai,
    benar: payload.benar,
    Benar: payload.benar,
    salah: payload.salah,
    Salah: payload.salah,
    totalSoal: payload.totalSoal,
    TotalSoal: payload.totalSoal,
    pelanggaran: payload.pelanggaran || 0,
    Pelanggaran: payload.pelanggaran || 0,
    status: finalStatus,
    Status: finalStatus,
    StatusTuntas: finalStatus,
    waktuMulai: payload.waktuMulai || nowIso,
    waktuSelesai: payload.waktuSelesai || nowIso,
    WaktuSelesai: payload.waktuSelesai || nowIso,
    tanggal: nowDate,
    durasi: payload.durasi || payload.durasiPengerjaan || '30 Menit',
    tahunAjaran: payload.tahunAjaran || '2026/2027',
    semester: payload.semester || 'Ganjil',
    idAsesmen: examId || 'AS-01',
    jenisAsesmen: payload.jenisAsesmen || 'SUMATIF',
    token: payload.token || '-',
    JawabanDetailJSON: jawabanDetail.length > 0 ? JSON.stringify(jawabanDetail) : undefined,
    skorEsai: payload.skorEsai,
    statusPenilaianEsai: payload.statusPenilaianEsai,
    alasanNilaiAi: payload.alasanNilaiAi,
    allowOverwrite: payload.allowOverwrite,
    createdAt: nowIso,
    CreatedAt: nowIso
  };

  return {
    normalizedResult,
    idHasil,
    finalNilai,
    cleanNisn,
    examId,
    targetStudentId,
    targetKelas,
    targetNisn,
    targetNama,
    jawabanDetail,
    nowIso,
    nowDate
  };
}

/**
 * Menyimpan hasil ujian CBT langsung ke local MockDb, log selesai, monitoring live, draft cleanup,
 * buku nilai, dan localStorage backup agar portal siswa langsung mengunci kartu ujian meski offline.
 */
export function persistCbtResultLocally(payload: CbtSubmissionPayload): {
  normalizedResult: Record<string, any>;
  idHasil: string;
  finalNilai: number;
  examId: string;
  jawabanDetail: any[];
} {
  const {
    normalizedResult,
    idHasil,
    finalNilai,
    cleanNisn,
    examId,
    targetStudentId,
    targetKelas,
    targetNisn,
    targetNama,
    jawabanDetail,
    nowIso,
    nowDate
  } = buildNormalizedCbtResult(payload);

  try {
    const existingHasil = (db.get('hasil_ujian') as any[]) || [];
    const filteredHasil = existingHasil.filter((h) => !isSameCbtResultIdentity(h, normalizedResult));
    db.set('hasil_ujian', [normalizedResult, ...filteredHasil], { skipPush: true });

    const existingCbtResults = (db.get('cbt_exam_results') as any[]) || [];
    const filteredCbtResults = existingCbtResults.filter((r) => !isSameCbtResultIdentity(r, normalizedResult));
    db.set('cbt_exam_results', [normalizedResult, ...filteredCbtResults], { skipPush: true });
    db.set('cbt_results', [normalizedResult, ...filteredCbtResults], { skipPush: true });

    recordRecentLocalCbtResult(normalizedResult);

    // Simpan rincian JAWABAN lokal agar Lembar Jawaban & cache sinkron
    if (jawabanDetail.length > 0) {
      const existingJwb = (db.get('cbt_answers') as any[]) || [];
      const newJwbRows = jawabanDetail.map((jd, idx) => ({
        JawabanID: `JAW-${examId}-${cleanNisn || targetStudentId}-${jd.nomorSoal || idx + 1}`,
        UjianID: examId,
        SiswaID: targetStudentId,
        NISN: cleanNisn,
        NamaSiswa: targetNama,
        Kelas: targetKelas || '-',
        BankSoalID: payload.bankSoalId || examId,
        NomorSoal: jd.nomorSoal || idx + 1,
        JawabanSiswa: jd.jawabanSiswa || '-',
        KunciJawaban: jd.kunci || '-',
        IsCorrect: jd.isCorrect ? 'BENAR' : 'SALAH',
        Nilai: jd.isCorrect ? (jd.bobot || 1) : 0,
        Tanggal: nowDate,
        CreatedAt: nowIso
      }));
      const newJwbIds = new Set(newJwbRows.map(j => j.JawabanID));
      const mergedJwb = [...existingJwb.filter(j => !newJwbIds.has(j.JawabanID || j.id)), ...newJwbRows];
      db.set('cbt_answers', mergedJwb, { skipPush: true });
      db.set('jawaban_ujian', mergedJwb, { skipPush: true });
    }

    // Hapus draft lokal pada cache exam_drafts & cbt_draft_answers
    const examVariants = new Set([
      ...normalizeExamIdVariants(examId),
      ...normalizeExamIdVariants(payload.idJadwal),
      ...normalizeExamIdVariants(payload.bankSoalId)
    ]);
    for (const draftKey of ['exam_drafts', 'cbt_draft_answers']) {
      const drafts = (db.get(draftKey) as any[]) || [];
      if (Array.isArray(drafts) && drafts.length > 0) {
        const cleanedDrafts = drafts.filter(d => {
          const dEx = String(d.UjianID || d.ujianId || d.TugasID || d.tugasId || '').trim().toLowerCase();
          const dNisn = String(d.NISN || d.nisn || d.SiswaID || d.siswaId || '').replace(/^'+/, '').trim();
          const dStu = String(d.SiswaID || d.siswaId || '').replace(/^SIS_/, '').trim().toLowerCase();
          const sameStu = (cleanNisn && dNisn === cleanNisn) || (targetStudentId && dStu === targetStudentId.toLowerCase());
          return !(examVariants.has(dEx) && sameStu);
        });
        db.set(draftKey, cleanedDrafts, { skipPush: true });
      }
    }

    // Update log ujian lokal (deduplikasi per UjianID + NISN)
    const existingLogs = (db.get('exam_logs') as any[]) || [];
    const filteredLogs = existingLogs.filter(l => {
      const lEx = String(l.UjianID || l.ujianId || '').trim().toLowerCase();
      const lNisn = String(l.NISN || l.nisn || '').replace(/^'+/, '').trim();
      const lStatus = String(l.Status || l.status || '').toUpperCase();
      return !(examVariants.has(lEx) && cleanNisn && lNisn === cleanNisn && lStatus === 'SELESAI');
    });
    const newLog = {
      LogUjianID: `LOG-CBT-${examId}-${cleanNisn || targetStudentId}`,
      UjianID: examId,
      SiswaID: targetStudentId,
      NISN: cleanNisn,
      NamaSiswa: targetNama,
      Jenjang: payload.jenjang || 'SMA',
      Kelas: targetKelas || '-',
      Waktu: nowIso,
      Aktivitas: `Selesai mengerjakan ujian ${payload.mapel || 'CBT'} (Nilai: ${finalNilai})`,
      Pelanggaran: payload.pelanggaran || 0,
      Token: payload.token || '-',
      IPAddress: '127.0.0.1',
      Status: 'SELESAI'
    };
    const mergedLogs = [newLog, ...filteredLogs];
    db.set('exam_logs', mergedLogs, { skipPush: true });
    db.set('cbt_proktor_logs', mergedLogs, { skipPush: true });

    try {
      recordCbtHeartbeat({
        studentId: targetStudentId,
        examId,
        name: targetNama,
        nisn: cleanNisn,
        class: targetKelas,
        totalSoal: Number(payload.totalSoal || jawabanDetail.length || 0),
        terjawab: Number(payload.totalSoal || jawabanDetail.length || 0),
        sisaDetik: 0,
        status: 'Selesai'
      });
    } catch {}

    // 1.b. Sinkronisasi otomatis ke Buku Nilai Akademik & Rapor (hanya kolom kanonik 25 kolom NILAI)
    const mapel = normalizedResult.mapel || payload.mapel || 'Mata Pelajaran';
    const semester = normalizedResult.semester || payload.semester || 'Ganjil';
    const tahunAjaran = normalizedResult.tahunAjaran || payload.tahunAjaran || '2026/2027';
    const jenisUpper = String(payload.jenisAsesmen || payload.namaUjian || examId || '').toUpperCase();
    const isSts = jenisUpper.includes('STS') || jenisUpper.includes('UTS') || jenisUpper.includes('TENGAH');
    const isSas = jenisUpper.includes('SAS') || jenisUpper.includes('UAS') || jenisUpper.includes('AKHIR');

    const currentNilaiList = ((db.get('nilai') as any[]) || []).filter(Boolean);
    const existingNilaiIdx = currentNilaiList.findIndex((m: any) => {
      const mNisn = String(m.NISN || m.nisn || '').replace(/^'+/, '').trim();
      const matchS = m.SiswaID === targetStudentId || (targetNisn !== '-' && mNisn === targetNisn);
      const matchM = String(m.Mapel || m.mataPelajaran || '').trim().toLowerCase() === mapel.trim().toLowerCase();
      const matchSem = !m.Semester || String(m.Semester).toLowerCase() === semester.toLowerCase();
      const matchTipe = String(m.TipePenilaian || '').toUpperCase() === 'UJIAN_CBT';
      return matchS && matchM && matchSem && matchTipe;
    });

    const prevRecord = existingNilaiIdx >= 0 ? currentNilaiList[existingNilaiIdx] : {};
    const formatifVal = prevRecord.NilaiFormatif_TP ?? '';
    const stsVal = isSts ? finalNilai : (isSas ? (prevRecord.NilaiUTS_STS ?? '') : finalNilai);
    const sasVal = isSas ? finalNilai : (prevRecord.NilaiUAS_SAS ?? '');
    const calculatedNA = finalNilai;

    const capaianTinggi = calculatedNA >= 80
      ? `Menunjukkan penguasaan capaian pembelajaran yang sangat baik pada materi ${mapel}.`
      : calculatedNA >= 70
        ? `Menunjukkan penguasaan materi ${mapel} yang memadai, perlu pendampingan pada sub-kompetensi tertentu.`
        : '';
    const capaianRendah = calculatedNA < 70
      ? `Perlu peningkatan dan pendampingan remedial intensif pada kompetensi ${mapel}.`
      : '';

    const newNilaiRecord = {
      NilaiID: prevRecord.NilaiID || `NIL_CBT_${examId}_${targetNisn || targetStudentId}`,
      SiswaID: targetStudentId,
      NISN: targetNisn,
      NamaSiswa: targetNama,
      Kelas: targetKelas,
      Mapel: mapel,
      Guru: payload.guru || prevRecord.Guru || 'Guru Pengampu',
      Semester: semester,
      TahunAjaran: tahunAjaran,
      TipePenilaian: 'UJIAN_CBT',
      SumberNilai: 'Ujian CBT Online',
      JudulPenilaian: payload.namaUjian || mapel,
      NilaiAngka: calculatedNA,
      NilaiFormatif_TP: formatifVal,
      NilaiUTS_STS: stsVal,
      NilaiUAS_SAS: sasVal,
      NilaiAkhir: calculatedNA,
      KKM: 75,
      Predikat: calculatedNA >= 90 ? 'A' : calculatedNA >= 80 ? 'B' : calculatedNA >= 70 ? 'C' : 'D',
      CapaianKompetensi: `${capaianTinggi} ${capaianRendah}`.trim() || 'Tercapai sesuai standar kompetensi.',
      StatusTuntas: calculatedNA >= 75 ? 'TUNTAS' : 'REMEDIAL',
      Keterangan: `Selesai CBT (Benar: ${payload.benar ?? 0}, Salah: ${payload.salah ?? 0}, Pelanggaran: ${payload.pelanggaran ?? 0})`,
      TanggalPenilaian: nowDate,
      CreatedAt: prevRecord.CreatedAt || nowIso,
      UpdatedAt: nowIso
    };

    if (existingNilaiIdx >= 0) {
      currentNilaiList[existingNilaiIdx] = newNilaiRecord;
    } else {
      currentNilaiList.push(newNilaiRecord);
    }
    db.set('nilai', currentNilaiList, { skipPush: true });
    db.set('academic_grades', currentNilaiList, { skipPush: true });

    try {
      const rawGradesMap = db.get('nilai_akademik_map') as any;
      const currentGradesMap: Record<string, any> =
        rawGradesMap && typeof rawGradesMap === 'object' && !Array.isArray(rawGradesMap)
          ? { ...rawGradesMap }
          : {};
      const gradeKeys = [
        `${targetStudentId}_${semester}_${mapel}`,
        `${targetNisn}_${semester}_${mapel}`,
        `${targetNama}_${semester}_${mapel}`
      ];
      const entryMap = {
        nilaiAkhir: calculatedNA,
        rataFormatif: Number(formatifVal) || calculatedNA,
        sts: Number(stsVal) || 0,
        sas: Number(sasVal) || 0,
        deskripsiTinggi: capaianTinggi,
        deskripsiRendah: capaianRendah
      };
      gradeKeys.forEach(k => { currentGradesMap[k] = entryMap; });
      db.set('nilai_akademik_map', currentGradesMap, { skipPush: true });
    } catch {}
  } catch (errDb) {
    console.warn('[persistCbtResultLocally] Local DB store error:', errDb);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp-cbt-updated', { detail: { action: 'SUBMIT_UJIAN', idHasil, nilai: finalNilai, examId } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'hasil_ujian', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_results', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'nilai', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'nilai_akademik_map', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'exam_logs', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_answers', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'HASIL_UJIAN', skipPush: true } }));
  }

  return { normalizedResult, idHasil, finalNilai, examId, jawabanDetail };
}

export async function submitCbtExamResult(payload: CbtSubmissionPayload): Promise<{
  success: boolean;
  message: string;
  idHasil?: string;
  nilai?: number;
}> {
  // 1. Simpan segera ke database lokal MockDb & localStorage backup agar status ujian langsung terkunci
  const { normalizedResult, idHasil, finalNilai, examId, jawabanDetail } = persistCbtResultLocally(payload);

  // 2. Kirim langsung ke Google Spreadsheet via Backend API (/api/cbt/submit-ujian)
  let backendSuccess = false;
  let backendMsg = '';
  try {
    const res = await fetch('/api/cbt/submit-ujian', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submission: normalizedResult,
        jawabanDetail,
        scriptUrl: getStoredGasUrl()
      })
    });
    const data = await res.json();
    if (data?.success) {
      backendSuccess = true;
      backendMsg = data.message || '';
    }
  } catch (fetchErr) {
    console.warn('[submitCbtExamResult] Backend API push error:', fetchErr);
  }

  // 3. Fallback darurat ke GAS submitHasilUjian HANYA jika backend API gagal (hindari double-write & duplikasi LOG_UJIAN)
  if (!backendSuccess) {
    try {
      const scriptUrl = getStoredGasUrl();
      if (scriptUrl) {
        const gasRes = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'submitHasilUjian',
            idUjian: normalizedResult.idUjian,
            idJadwal: normalizedResult.idJadwal,
            mapel: normalizedResult.mapel,
            jenjang: normalizedResult.jenjang,
            kelas: normalizedResult.kelas,
            nisn: normalizedResult.nisn,
            namaSiswa: normalizedResult.namaSiswa,
            nilaiMentah: normalizedResult.nilaiMentah,
            nilaiAkhir: normalizedResult.nilaiAkhir,
            benar: normalizedResult.benar,
            salah: normalizedResult.salah,
            totalSoal: normalizedResult.totalSoal,
            pelanggaran: normalizedResult.pelanggaran,
            status: normalizedResult.status,
            durasi: normalizedResult.durasi,
            tahunAjaran: normalizedResult.tahunAjaran,
            token: normalizedResult.token
          })
        });
        if (gasRes.ok) {
          backendSuccess = true;
          backendMsg = 'Hasil ujian berhasil disimpan melalui jalur cadangan GAS!';
        }
      }
    } catch (errGas) {
      console.warn('[submitCbtExamResult] Direct GAS fallback error:', errGas);
    }
  }

  // 4. Trigger universal system events (skipPush: true agar tidak memicu AutoSync push ganda)
  window.dispatchEvent(new CustomEvent('erp-cbt-updated', { detail: { action: 'SUBMIT_UJIAN', idHasil, nilai: finalNilai, examId } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'hasil_ujian', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_results', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'exam_logs', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'HASIL_UJIAN', skipPush: true } }));

  return {
    success: backendSuccess,
    message: backendMsg || 'Hasil ujian berhasil disimpan & disinkronkan ke Google Spreadsheet!',
    idHasil,
    nilai: finalNilai
  };
}
