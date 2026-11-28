import { Student } from '../types';
import { db } from '../data/db';
import { useStore } from '../store';
import { autoSyncEngine } from '../data/autoSyncEngine';
import { fetchFromGAS, assertGasWriteSuccess } from '../lib/api';
import { generateDapodikValidasiRows } from '../lib/dapodikValidator';
import { buildUnifiedBerkasSiswaRowsFromStudents } from '../lib/berkasRules';
import { generateId } from '../lib/utils';

export type BiodataApprovalStatus = 'Menunggu ACC' | 'Disetujui' | 'Ditolak' | 'Digantikan';

export interface BiodataFieldDiffItem {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface BiodataEditRequest {
  id: string;
  RequestID: string;
  SiswaID: string;
  studentId: string;
  NISN: string;
  nisn: string;
  NIS: string;
  nis: string;
  NamaSiswa: string;
  studentName: string;
  Kelas: string;
  studentClass: string;
  DiajukanOleh: string;
  TanggalPengajuan: string;
  FieldDiubah: string;
  DiffRingkas: string;
  DataLamaJSON: string;
  DataBaruJSON: string;
  StatusApproval: BiodataApprovalStatus;
  DiprosesOleh: string;
  TanggalACC: string;
  CatatanAdmin: string;
  changes?: BiodataFieldDiffItem[];
}

/**
 * Field administratif inti yang dikunci pada mode pengajuan siswa
 * agar struktur Dapodik, Rombel, KJP/PIP, dan Status tidak berubah sembarangan.
 */
export const LOCKED_STUDENT_FIELDS = new Set<string>([
  'nis',
  'nisn',
  'noPdkt',
  'nopdkt',
  'class',
  'kelas',
  'tahunMasuk',
  'TahunMasuk',
  'tahunAjaran',
  'status',
  'statusVerifikasiKerja',
  'penerimaKjp',
  'nomorKjp',
  'bankKjp',
  'noRekeningKjp',
  'penerimaPip',
  'nomorPip',
  'penerimaSantunan',
]);

/**
 * Label bahasa Indonesia resmi untuk perbandingan Old vs New saat Admin ACC.
 */
export const BIODATA_FIELD_LABELS: Array<{ key: keyof Student | string; label: string; aliases?: string[] }> = [
  { key: 'name', label: 'Nama Lengkap', aliases: ['nama', 'NamaLengkap'] },
  { key: 'nik', label: 'NIK Siswa', aliases: ['NIK'] },
  { key: 'pob', label: 'Tempat Lahir', aliases: ['tempatLahir', 'TempatLahir'] },
  { key: 'dob', label: 'Tanggal Lahir', aliases: ['tanggalLahir', 'TanggalLahir'] },
  { key: 'gender', label: 'Jenis Kelamin', aliases: ['jenisKelamin', 'jk'] },
  { key: 'agama', label: 'Agama', aliases: ['religion', 'Agama'] },
  { key: 'golonganDarah', label: 'Golongan Darah', aliases: ['bloodType', 'GolonganDarah'] },
  { key: 'anakKe', label: 'Anak Ke-', aliases: ['birthOrder', 'AnakKe'] },
  { key: 'saudara', label: 'Jumlah Saudara', aliases: ['siblingCount', 'Saudara'] },
  { key: 'tinggiBadan', label: 'Tinggi Badan (cm)', aliases: ['height', 'TinggiBadan'] },
  { key: 'beratBadan', label: 'Berat Badan (kg)', aliases: ['weight', 'BeratBadan'] },
  { key: 'hobi', label: 'Hobi', aliases: ['hobby', 'Hobi'] },
  { key: 'prestasi', label: 'Cita-Cita / Prestasi', aliases: ['ambition', 'citaCita', 'Prestasi'] },
  { key: 'catatanPenting', label: 'Catatan Khusus / Medis', aliases: ['specialNeeds', 'CatatanPenting'] },
  { key: 'sekolahAsal', label: 'Sekolah Asal', aliases: ['previousSchool', 'AsalSekolah'] },
  { key: 'ijazahNo', label: 'No. Ijazah / SKHUN', aliases: ['skhun', 'diplomaNumber', 'SKHUN'] },

  // Pekerjaan & Shift
  { key: 'statusBekerja', label: 'Status Pekerjaan', aliases: ['workingStatus'] },
  { key: 'kelompokBelajar', label: 'Kelompok / Shift Belajar', aliases: ['shiftBelajar', 'workShift'] },
  { key: 'namaTempatKerja', label: 'Nama Tempat Kerja', aliases: ['workPlace'] },
  { key: 'pekerjaanSiswa', label: 'Posisi / Pekerjaan Siswa', aliases: ['jenisPekerjaan', 'workPosition'] },
  { key: 'jamKerjaMulai', label: 'Jam Mulai Kerja' },
  { key: 'jamKerjaSelesai', label: 'Jam Selesai Kerja' },
  { key: 'suratKeteranganKerjaUrl', label: 'Link Surat Keterangan Kerja', aliases: ['buktiSuratKerjaUrl', 'workCertificateUrl'] },

  // Alamat & Kontak
  { key: 'address', label: 'Alamat Lengkap', aliases: ['alamat', 'Alamat'] },
  { key: 'rt', label: 'RT', aliases: ['RT'] },
  { key: 'rw', label: 'RW', aliases: ['RW'] },
  { key: 'kelurahan', label: 'Kelurahan / Desa', aliases: ['Kelurahan', 'desa', 'village'] },
  { key: 'kecamatan', label: 'Kecamatan', aliases: ['Kecamatan', 'district'] },
  { key: 'kota', label: 'Kabupaten / Kota', aliases: ['Kota', 'kabupaten', 'city'] },
  { key: 'provinsi', label: 'Provinsi', aliases: ['Provinsi', 'province'] },
  { key: 'kodePos', label: 'Kode Pos', aliases: ['KodePos', 'postalCode'] },
  { key: 'jenisTinggal', label: 'Jenis Tinggal', aliases: ['JenisTinggal', 'residenceType'] },
  { key: 'alatTransportasi', label: 'Alat Transportasi', aliases: ['AlatTransportasi', 'transportasi', 'transportation'] },
  { key: 'phone', label: 'No. HP / WhatsApp Siswa', aliases: ['noHp', 'NoHP', 'telepon'] },
  { key: 'email', label: 'Email Siswa', aliases: ['Email'] },

  // Data Ayah
  { key: 'namaAyah', label: 'Nama Ayah', aliases: ['fatherName', 'Ayah'] },
  { key: 'nikAyah', label: 'NIK Ayah', aliases: ['fatherNik', 'NIKAyah'] },
  { key: 'statusAyah', label: 'Status Ayah', aliases: ['fatherStatus'] },
  { key: 'tempatLahirAyah', label: 'Tempat Lahir Ayah' },
  { key: 'tanggalLahirAyah', label: 'Tanggal Lahir Ayah' },
  { key: 'pendidikanAyah', label: 'Pendidikan Ayah', aliases: ['fatherEducation'] },
  { key: 'pekerjaanAyah', label: 'Pekerjaan Ayah', aliases: ['fatherJob'] },
  { key: 'penghasilanAyah', label: 'Penghasilan Ayah', aliases: ['fatherIncome'] },
  { key: 'tlpAyah', label: 'No. HP Ayah', aliases: ['fatherPhone', 'parentPhone'] },

  // Data Ibu
  { key: 'namaIbu', label: 'Nama Ibu Kandung', aliases: ['NamaIbu', 'motherName', 'Ibu'] },
  { key: 'nikIbu', label: 'NIK Ibu', aliases: ['motherNik', 'NIKIbu'] },
  { key: 'statusIbu', label: 'Status Ibu', aliases: ['motherStatus'] },
  { key: 'statusYatim', label: 'Status Yatim / Piatu', aliases: ['orphanStatus'] },
  { key: 'tempatLahirIbu', label: 'Tempat Lahir Ibu' },
  { key: 'tanggalLahirIbu', label: 'Tanggal Lahir Ibu' },
  { key: 'pendidikanIbu', label: 'Pendidikan Ibu', aliases: ['motherEducation'] },
  { key: 'pekerjaanIbu', label: 'Pekerjaan Ibu', aliases: ['motherJob'] },
  { key: 'penghasilanIbu', label: 'Penghasilan Ibu', aliases: ['motherIncome'] },
  { key: 'tlpIbu', label: 'No. HP Ibu', aliases: ['motherPhone'] },

  // Data Wali
  { key: 'namaWali', label: 'Nama Wali', aliases: ['guardianName'] },
  { key: 'hubunganWali', label: 'Hubungan Wali', aliases: ['guardianRelation'] },
  { key: 'pekerjaanWali', label: 'Pekerjaan Wali', aliases: ['guardianJob'] },
  { key: 'pendidikanWali', label: 'Pendidikan Wali', aliases: ['guardianEducation'] },
  { key: 'penghasilanWali', label: 'Penghasilan Wali', aliases: ['guardianIncome'] },
  { key: 'tlpWali', label: 'No. HP Wali', aliases: ['guardianPhone'] },

  // Berkas & KK
  { key: 'noKk', label: 'No. Kartu Keluarga (KK)', aliases: ['NoKK', 'kkNumber'] },
  { key: 'penerimaKps', label: 'Penerima KPS/PKH/KKS' },
  { key: 'sktmUrl', label: 'Link SKTM' },
  { key: 'kartuKjpUrl', label: 'Link Kartu KJP' },
  { key: 'bukuRekeningKjpUrl', label: 'Link Buku Rekening KJP' },
  { key: 'fotoUrl', label: 'Link Pas Foto', aliases: ['pasFoto'] },
  { key: 'aktaKelahiranUrl', label: 'Link Akta Kelahiran', aliases: ['akteUrl', 'birthCertUrl'] },
  { key: 'kartuKeluargaUrl', label: 'Link Kartu Keluarga (KK)', aliases: ['kkUrl'] },
  { key: 'ktpAyahUrl', label: 'Link KTP Ayah', aliases: ['fatherKtpUrl'] },
  { key: 'ktpIbuUrl', label: 'Link KTP Ibu', aliases: ['motherKtpUrl'] },
  { key: 'ijazahUrl', label: 'Link Ijazah', aliases: ['diplomaUrl'] },
  { key: 'sklUrl', label: 'Link SKL', aliases: ['SKL'] },
  { key: 'raporUrl', label: 'Link Rapor', aliases: ['rapotUrl', 'reportCardUrl'] },
  { key: 'dokumenLainUrl', label: 'Link Dokumen Pendukung', aliases: ['berkasLainnyaUrl', 'otherDocUrl'] },
];

function readAnyValue(obj: any, key: string, aliases: string[] = []): string {
  if (!obj) return '';
  const candidates = [key, ...aliases];
  for (const c of candidates) {
    const val = obj[c];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

export function buildStudentDiff(originalStudent: Student, proposedStudent: Student) {
  const changes: BiodataFieldDiffItem[] = [];
  const dataLamaObj: Record<string, any> = {};
  const dataBaruObj: Record<string, any> = {};

  BIODATA_FIELD_LABELS.forEach(({ key, label, aliases }) => {
    const fieldStr = String(key);
    if (LOCKED_STUDENT_FIELDS.has(fieldStr)) return;

    const oldVal = readAnyValue(originalStudent, fieldStr, aliases);
    const newVal = readAnyValue(proposedStudent, fieldStr, aliases);

    if (oldVal !== newVal) {
      changes.push({
        field: fieldStr,
        label,
        oldValue: oldVal || '-',
        newValue: newVal || '-',
      });
      dataLamaObj[fieldStr] = oldVal;
      dataBaruObj[fieldStr] = newVal;
      (aliases || []).forEach((alias) => {
        dataBaruObj[alias] = newVal;
      });
    }
  });

  // Preserve compound sync fields when start/end work hours changed
  if (proposedStudent.jamKerja !== originalStudent.jamKerja && proposedStudent.jamKerja) {
    dataBaruObj.jamKerja = proposedStudent.jamKerja;
    dataBaruObj.workHours = proposedStudent.jamKerja;
  }

  return {
    changes,
    dataLamaObj,
    dataBaruObj,
    fieldDiubahStr: changes.map((c) => c.label).join(', '),
    diffRingkasStr: changes.map((c) => `${c.label}: "${c.oldValue}" → "${c.newValue}"`).join(' | '),
  };
}

export function normalizeBiodataEditRequest(row: any): BiodataEditRequest {
  let parsedLama: Record<string, any> = {};
  let parsedBaru: Record<string, any> = {};
  try {
    parsedLama = typeof row?.DataLamaJSON === 'string' && row.DataLamaJSON ? JSON.parse(row.DataLamaJSON) : (row?.DataLamaJSON || {});
  } catch {}
  try {
    parsedBaru = typeof row?.DataBaruJSON === 'string' && row.DataBaruJSON ? JSON.parse(row.DataBaruJSON) : (row?.DataBaruJSON || {});
  } catch {}

  const changes: BiodataFieldDiffItem[] = Array.isArray(row?.changes)
    ? row.changes
    : Object.keys(parsedBaru).map((field) => {
        const meta = BIODATA_FIELD_LABELS.find((m) => String(m.key) === field);
        if (!meta) return null;
        return {
          field,
          label: meta.label,
          oldValue: String(parsedLama[field] ?? '-').trim() || '-',
          newValue: String(parsedBaru[field] ?? '-').trim() || '-',
        };
      }).filter((x): x is BiodataFieldDiffItem => Boolean(x));

  // Deduplicate alias keys inside normalized changes
  const dedupedChanges: BiodataFieldDiffItem[] = [];
  const seenFields = new Set<string>();
  changes.forEach((c) => {
    if (!seenFields.has(c.field)) {
      seenFields.add(c.field);
      dedupedChanges.push(c);
    }
  });

  const reqId = String(row?.RequestID || row?.id || `REQ-BIO-${generateId()}`).trim();
  const siswaId = String(row?.SiswaID || row?.studentId || '').trim();
  const nisn = String(row?.NISN || row?.nisn || '').trim();
  const nis = String(row?.NIS || row?.nis || '').trim();
  const namaSiswa = String(row?.NamaSiswa || row?.studentName || 'Siswa').trim();
  const kelas = String(row?.Kelas || row?.studentClass || '-').trim();
  const statusRaw = String(row?.StatusApproval || row?.status || 'Menunggu ACC').trim();

  return {
    id: reqId,
    RequestID: reqId,
    SiswaID: siswaId,
    studentId: siswaId,
    NISN: nisn,
    nisn,
    NIS: nis,
    nis,
    NamaSiswa: namaSiswa,
    studentName: namaSiswa,
    Kelas: kelas,
    studentClass: kelas,
    DiajukanOleh: String(row?.DiajukanOleh || namaSiswa).trim(),
    TanggalPengajuan: String(row?.TanggalPengajuan || row?.createdAt || new Date().toISOString()).trim(),
    FieldDiubah: String(row?.FieldDiubah || dedupedChanges.map((c) => c.label).join(', ')),
    DiffRingkas: String(row?.DiffRingkas || dedupedChanges.map((c) => `${c.label}: ${c.oldValue} → ${c.newValue}`).join(' | ')),
    DataLamaJSON: typeof row?.DataLamaJSON === 'string' ? row.DataLamaJSON : JSON.stringify(parsedLama),
    DataBaruJSON: typeof row?.DataBaruJSON === 'string' ? row.DataBaruJSON : JSON.stringify(parsedBaru),
    StatusApproval: (statusRaw === 'Disetujui' || statusRaw === 'Ditolak' || statusRaw === 'Digantikan') ? statusRaw : 'Menunggu ACC',
    DiprosesOleh: String(row?.DiprosesOleh || '').trim(),
    TanggalACC: String(row?.TanggalACC || '').trim(),
    CatatanAdmin: String(row?.CatatanAdmin || '').trim(),
    changes: dedupedChanges,
  };
}

export function getAllBiodataEditRequests(): BiodataEditRequest[] {
  const raw = (db.get<any>('pengajuan_edit_biodata') || []) as any[];
  return raw.map(normalizeBiodataEditRequest).sort((a, b) => {
    const ta = new Date(a.TanggalPengajuan).getTime() || 0;
    const tb = new Date(b.TanggalPengajuan).getTime() || 0;
    return tb - ta;
  });
}

export function getStudentBiodataEditRequests(student: Partial<Student> | null | undefined): BiodataEditRequest[] {
  if (!student) return [];
  const all = getAllBiodataEditRequests();
  const sId = String(student.id || '').trim().toLowerCase();
  const sNisn = String(student.nisn || '').replace(/\D/g, '');
  const sNis = String(student.nis || (student as any).nopdkt || '').trim().toLowerCase();

  return all.filter((req) => {
    const rId = String(req.SiswaID || '').trim().toLowerCase();
    const rNisn = String(req.NISN || '').replace(/\D/g, '');
    const rNis = String(req.NIS || '').trim().toLowerCase();
    if (sId && rId && sId === rId) return true;
    if (sNisn && rNisn && sNisn === rNisn) return true;
    if (sNis && rNis && sNis === rNis) return true;
    return false;
  });
}

export async function submitBiodataEditRequest(params: {
  student: Student;
  proposedStudent: Student;
  requesterName?: string;
}): Promise<{ ok: boolean; reason?: 'no_changes'; request?: BiodataEditRequest }> {
  const { student, proposedStudent, requesterName } = params;
  const diff = buildStudentDiff(student, proposedStudent);

  if (diff.changes.length === 0) {
    return { ok: false, reason: 'no_changes' };
  }

  const nowIso = new Date().toISOString();
  const requestId = `REQ-BIO-${Date.now()}`;
  const namaSiswa = String(student.name || (student as any).nama || 'Siswa').trim();

  const newRequest: BiodataEditRequest = {
    id: requestId,
    RequestID: requestId,
    SiswaID: String(student.id || ''),
    studentId: String(student.id || ''),
    NISN: String(student.nisn || ''),
    nisn: String(student.nisn || ''),
    NIS: String(student.nis || (student as any).nopdkt || ''),
    nis: String(student.nis || (student as any).nopdkt || ''),
    NamaSiswa: namaSiswa,
    studentName: namaSiswa,
    Kelas: String(student.class || (student as any).kelas || '-'),
    studentClass: String(student.class || (student as any).kelas || '-'),
    DiajukanOleh: requesterName || `${namaSiswa} (Siswa)`,
    TanggalPengajuan: nowIso,
    FieldDiubah: diff.fieldDiubahStr,
    DiffRingkas: diff.diffRingkasStr,
    DataLamaJSON: JSON.stringify(diff.dataLamaObj),
    DataBaruJSON: JSON.stringify(diff.dataBaruObj),
    StatusApproval: 'Menunggu ACC',
    DiprosesOleh: '',
    TanggalACC: '',
    CatatanAdmin: '',
    changes: diff.changes,
  };

  // Tandai antrean lama milik siswa yang masih 'Menunggu ACC' sebagai 'Digantikan' agar rapi
  const existing = getAllBiodataEditRequests();
  const sId = String(student.id || '').trim().toLowerCase();
  const sNisn = String(student.nisn || '').replace(/\D/g, '');
  const updatedQueue = [
    newRequest,
    ...existing.map((r) => {
      const sameStudent =
        (sId && r.SiswaID.toLowerCase() === sId) ||
        (sNisn && r.NISN.replace(/\D/g, '') === sNisn);
      if (sameStudent && r.StatusApproval === 'Menunggu ACC') {
        return { ...r, StatusApproval: 'Digantikan' as BiodataApprovalStatus, CatatanAdmin: 'Digantikan oleh pengajuan terbaru dari siswa.' };
      }
      return r;
    }),
  ];

  autoSyncEngine.markTableSavedLocally('PENGAJUAN_EDIT_BIODATA', 120000);
  autoSyncEngine.markTableSavedLocally('NOTIFIKASI', 120000);
  db.set('pengajuan_edit_biodata', updatedQueue, { skipPush: true });

  // Buat Notifikasi Admin di tabel notifikasi
  const notifId = `NTF-${generateId()}`;
  const existingNotifs = (db.get<any>('notifikasi') || []) as any[];
  const adminNotif = {
    id: notifId,
    NotifID: notifId,
    UserID: 'ADMIN',
    targetRole: 'ADMIN',
    Judul: `Usulan Edit Biodata Siswa: ${namaSiswa}`,
    judul: `Usulan Edit Biodata Siswa: ${namaSiswa}`,
    title: `Usulan Edit Biodata Siswa: ${namaSiswa}`,
    Pesan: `${namaSiswa} (Kelas ${newRequest.Kelas}) mengajukan perubahan ${diff.changes.length} kolom (${diff.fieldDiubahStr}). Menunggu ACC Admin di Master Siswa.`,
    pesan: `${namaSiswa} (Kelas ${newRequest.Kelas}) mengajukan perubahan ${diff.changes.length} kolom (${diff.fieldDiubahStr}). Menunggu ACC Admin di Master Siswa.`,
    isi: `${namaSiswa} (Kelas ${newRequest.Kelas}) mengajukan perubahan: ${diff.diffRingkasStr}`,
    body: `${namaSiswa} (Kelas ${newRequest.Kelas}) mengajukan perubahan ${diff.changes.length} kolom (${diff.fieldDiubahStr}).`,
    Jenis: 'Biodata',
    jenis: 'Biodata',
    category: 'Biodata',
    Status: 'Unread',
    status: 'Unread',
    dibaca: false,
    read: false,
    warna: 'amber',
    Tanggal: nowIso,
    tanggal: nowIso,
    createdAt: nowIso,
    requestId,
    studentId: student.id,
  };
  db.set('notifikasi', [adminNotif, ...existingNotifs], { skipPush: true });

  try {
    window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'pengajuan_edit_biodata' } }));
  } catch {}

  try {
    await autoSyncEngine.pushSpecificTables(['PENGAJUAN_EDIT_BIODATA', 'NOTIFIKASI']);
  } catch (err) {
    console.warn('Sync pengajuan_edit_biodata warning (saved locally):', err);
  }

  return { ok: true, request: newRequest };
}

export async function processBiodataEditDecision(params: {
  requestId: string;
  decision: 'Disetujui' | 'Ditolak';
  adminName: string;
  catatanAdmin?: string;
}): Promise<{ ok: boolean; updatedRequest?: BiodataEditRequest; error?: string }> {
  const { requestId, decision, adminName, catatanAdmin = '' } = params;
  const queue = getAllBiodataEditRequests();
  const target = queue.find((r) => r.RequestID === requestId || r.id === requestId);
  if (!target) {
    return { ok: false, error: 'Data pengajuan tidak ditemukan.' };
  }

  const nowIso = new Date().toISOString();
  const updatedReq: BiodataEditRequest = {
    ...target,
    StatusApproval: decision,
    DiprosesOleh: adminName,
    TanggalACC: nowIso,
    CatatanAdmin: catatanAdmin.trim() || (decision === 'Disetujui' ? 'Disetujui oleh Admin dan diterapkan ke Sheet SISWA.' : 'Ditolak oleh Admin.'),
  };

  const nextQueue = queue.map((r) => (r.RequestID === target.RequestID ? updatedReq : r));

  autoSyncEngine.markTableSavedLocally('PENGAJUAN_EDIT_BIODATA', 120000);
  autoSyncEngine.markTableSavedLocally('NOTIFIKASI', 120000);

  if (decision === 'Disetujui') {
    let parsedBaru: Record<string, any> = {};
    try {
      parsedBaru = JSON.parse(target.DataBaruJSON || '{}');
    } catch {}

    // Filter out any locked fields defensively before applying to SISWA
    LOCKED_STUDENT_FIELDS.forEach((locked) => {
      delete parsedBaru[locked];
    });

    const storeState = useStore.getState();
    const currentStudents = (storeState.students as any[])?.length
      ? ([...storeState.students] as any[])
      : ((db.get<any>('students') || []) as any[]);

    let matchedStudent: any = null;
    const tId = String(target.SiswaID || '').trim().toLowerCase();
    const tNisn = String(target.NISN || '').replace(/\D/g, '');
    const tNis = String(target.NIS || '').trim().toLowerCase();

    const updatedStudents = currentStudents.map((s) => {
      const sId = String(s.id || '').trim().toLowerCase();
      const sNisn = String(s.nisn || '').replace(/\D/g, '');
      const sNis = String(s.nis || s.nopdkt || '').trim().toLowerCase();

      const isMatch =
        (tId && sId === tId) ||
        (tNisn && sNisn === tNisn) ||
        (tNis && sNis === tNis);

      if (isMatch) {
        matchedStudent = {
          ...s,
          ...parsedBaru,
          updatedAt: nowIso,
        };
        return matchedStudent;
      }
      return s;
    });

    if (matchedStudent) {
      ['SISWA', 'ORANG_TUA', 'YATIM_PIATU', 'DAPODIK_VALIDASI', 'BERKAS_SISWA'].forEach((t) =>
        autoSyncEngine.markTableSavedLocally(t, 120000)
      );

      if (storeState.updateStudent) {
        storeState.updateStudent(matchedStudent.id, matchedStudent, { skipPush: true });
      }
      db.set('students', updatedStudents, { skipPush: true });

      const allRombel = (db.get<any>('siswa_rombel') || []) as any[];
      const updatedRombel = allRombel.map((r) => {
        const rId = String(r.id || '').trim().toLowerCase();
        const rNisn = String(r.nisn || '').replace(/\D/g, '');
        if ((tId && rId === tId) || (tNisn && rNisn === tNisn)) {
          return { ...r, ...parsedBaru, updatedAt: nowIso };
        }
        return r;
      });
      db.set('siswa_rombel', updatedRombel, { skipPush: true });

      const storeSettings = storeState.settings;
      const dapodikRows = generateDapodikValidasiRows(updatedStudents, storeSettings.academicYear || '2026/2027');
      db.set('dapodik_validations', dapodikRows, { skipPush: true });

      try {
        const berkasRows = buildUnifiedBerkasSiswaRowsFromStudents(updatedStudents, storeSettings.academicYear || '2026/2027');
        db.set('berkas_siswa', berkasRows, { skipPush: true });
      } catch {}

      const scriptEndpoint = storeSettings.scriptUrl || (storeSettings as any).gasUrl;
      if (scriptEndpoint) {
        const resSync = await fetchFromGAS(scriptEndpoint, {
          action: 'sync',
          data: updatedStudents,
          teachers: storeState.teachers,
          spreadsheetId: storeSettings.spreadsheetId,
        });
        assertGasWriteSuccess(resSync, 'ACC Perubahan Biodata Siswa (Sheet SISWA)');

        await autoSyncEngine.pushSpecificTables(['DAPODIK_VALIDASI', 'BERKAS_SISWA']);
        try {
          await fetchFromGAS(scriptEndpoint, {
            action: 'AUTO_POPULATE_ORTU_YATIM',
            spreadsheetId: storeSettings.spreadsheetId,
          });
        } catch {}
      }
    }
  }

  db.set('pengajuan_edit_biodata', nextQueue, { skipPush: true });

  // Notifikasi balik ke siswa bersangkutan
  const notifId = `NTF-${generateId()}`;
  const existingNotifs = (db.get<any>('notifikasi') || []) as any[];
  const studentNotif = {
    id: notifId,
    NotifID: notifId,
    UserID: target.NISN || target.SiswaID || target.NamaSiswa,
    targetStudentId: target.SiswaID,
    targetNisn: target.NISN,
    Judul: decision === 'Disetujui' ? 'Perubahan Biodata Disetujui Admin' : 'Perubahan Biodata Ditolak Admin',
    judul: decision === 'Disetujui' ? 'Perubahan Biodata Disetujui Admin' : 'Perubahan Biodata Ditolak Admin',
    title: decision === 'Disetujui' ? 'Perubahan Biodata Disetujui Admin' : 'Perubahan Biodata Ditolak Admin',
    Pesan:
      decision === 'Disetujui'
        ? `Perubahan pada (${target.FieldDiubah}) telah di-ACC oleh ${adminName} dan resmi tersimpan di Sheet SISWA.`
        : `Pengajuan perubahan (${target.FieldDiubah}) ditolak oleh ${adminName}. Catatan: ${updatedReq.CatatanAdmin}`,
    pesan:
      decision === 'Disetujui'
        ? `Perubahan pada (${target.FieldDiubah}) telah di-ACC oleh ${adminName} dan resmi tersimpan di Sheet SISWA.`
        : `Pengajuan perubahan (${target.FieldDiubah}) ditolak oleh ${adminName}. Catatan: ${updatedReq.CatatanAdmin}`,
    isi: updatedReq.CatatanAdmin,
    Jenis: 'Biodata',
    jenis: 'Biodata',
    category: 'Biodata',
    Status: 'Unread',
    status: 'Unread',
    dibaca: false,
    read: false,
    warna: decision === 'Disetujui' ? 'emerald' : 'rose',
    Tanggal: nowIso,
    tanggal: nowIso,
    createdAt: nowIso,
    requestId: target.RequestID,
  };
  db.set('notifikasi', [studentNotif, ...existingNotifs], { skipPush: true });

  try {
    window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'pengajuan_edit_biodata' } }));
  } catch {}

  try {
    await autoSyncEngine.pushSpecificTables(['PENGAJUAN_EDIT_BIODATA', 'NOTIFIKASI']);
  } catch (err) {
    console.warn('Push PENGAJUAN_EDIT_BIODATA decision warning:', err);
  }

  return { ok: true, updatedRequest: updatedReq };
}
