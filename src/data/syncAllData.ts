import { db } from './db';
import { DEFAULT_APP_CONFIG } from './config';
import { generateDapodikValidasiRows } from '../lib/dapodikValidator';
import { MASTER_REFERENSI_DATA } from './masterReferensiData';
import { validateKurikulumModulSchema, validateMasterSilabusSchema } from './kurikulumModulData';
import { isDummyQuestion } from './soalGenerator';
import { deduplicateBankSoalPackages, deduplicateUjianSessions, deduplicateTokens } from '../utils/cbtDeduplication';
import { isUjianRowDeleted, isTokenRowDeleted } from '../services/cbtQuestionDirectService';
import { normalizeSemesterType } from '../lib/semester';
import {
  formatBiayaForSheet,
  formatTagihanForSheet,
  formatPembayaranForSheet,
  formatTabunganForSheet,
  parseNumeric
} from '../lib/keuanganNormalizers';
import { matchStatusActive } from '../lib/utils';
import {
  calculateSmartPercentage,
  getEffectiveDaysForMonth,
  getSavedKbmMeetingDatesMap,
  getSavedKbmMonthlyReference,
  getSavedMonthlyEffectiveDays,
  resolveStudentActiveStartDate
} from '../lib/attendanceKbmEngine';
import { buildUnifiedBerkasSiswaRowsFromStudents } from '../lib/berkasRules';
import { extractAnnualYearStatuses } from '../services/kenaikanKelasService';
import { generateKenaikanKelasFromStudents } from '../services/kenaikanKelasService';

export interface SyncPayloadResult {
  totalTables: number;
  totalRecords: number;
  tables: { [tableName: string]: any[] };
}

/**
 * Mengumpulkan seluruh data yang tersimpan di aplikasi (Store & LocalStorage DB)
 * untuk dikirimkan secara serentak ke Google Spreadsheet.
 */
export function getAllAppDataForSync(storeStudents: any[] = [], storeTeachers: any[] = [], currentSettings: any = {}): { [tableName: string]: any[] } {
  const dataMap: { [tableName: string]: any[] } = {};

  // 1. SISTEM & AUTENTIKASI
  const currentTP = (currentSettings.tahunPelajaran || currentSettings.activeAcademicYear || '2026/2027').trim();
  const currentSem = (currentSettings.semester === 'Genap' || currentSettings.activeSemester === 'Genap') ? 'Genap' : 'Ganjil';

  const savedKbmMonthlyDays = getSavedMonthlyEffectiveDays();
  const savedKbmMeetingDates = getSavedKbmMeetingDatesMap();
  const savedKbmRef = getSavedKbmMonthlyReference();

  const profileSettings = {
    ...DEFAULT_APP_CONFIG,
    ...currentSettings,
    ...(db.getSingle('profil_sekolah') || {}),
    kbmEffectiveDaysMonthly: currentSettings.kbmEffectiveDaysMonthly || savedKbmMonthlyDays,
    kbmMeetingDatesMonthly: currentSettings.kbmMeetingDatesMonthly || savedKbmMeetingDates,
    ...(savedKbmRef || currentSettings.kbmReferenceAllMonths
      ? { kbmReferenceAllMonths: currentSettings.kbmReferenceAllMonths || savedKbmRef }
      : {}),
    tahunPelajaran: currentTP,
    activeAcademicYear: currentTP,
    tahunAjaranAktif: currentTP,
    semester: currentSem,
    activeSemester: currentSem,
    semesterAktif: currentSem
  };

  const settingMetadata: Record<string, { desc: string; cat: string }> = {
    schoolName: { desc: 'Nama Resmi Lembaga / Sekolah', cat: 'Profil Lembaga' },
    schoolAddress: { desc: 'Alamat Lengkap Satuan Pendidikan', cat: 'Profil Lembaga' },
    schoolPhone: { desc: 'Nomor Telepon Resmi Sekolah', cat: 'Kontak Lembaga' },
    schoolEmail: { desc: 'Alamat Email Resmi Sekolah', cat: 'Kontak Lembaga' },
    schoolNpsn: { desc: 'Nomor Pokok Sekolah Nasional (NPSN)', cat: 'Legalitas Lembaga' },
    schoolNss: { desc: 'Nomor Statistik Sekolah (NSS)', cat: 'Legalitas Lembaga' },
    headmaster: { desc: 'Nama Lengkap Kepala Sekolah', cat: 'Pimpinan Lembaga' },
    nipHeadmaster: { desc: 'NIP / NUPTK Kepala Sekolah', cat: 'Pimpinan Lembaga' },
    scriptUrl: { desc: 'URL Endpoint Google Apps Script (Web App)', cat: 'Integrasi Cloud' },
    gasUrl: { desc: 'URL Cadangan Google Apps Script', cat: 'Integrasi Cloud' },
    spreadsheetId: { desc: 'ID Google Spreadsheet Master Database', cat: 'Integrasi Cloud' },
    driveFolderId: { desc: 'ID Root Folder Google Drive Penyimpanan Berkas', cat: 'Integrasi Cloud' },
    activeAcademicYear: { desc: 'Tahun Ajaran Aktif Berjalan', cat: 'Akademik' },
    activeSemester: { desc: 'Semester Aktif Berjalan', cat: 'Akademik' },
    tahunPelajaran: { desc: 'Tahun Pelajaran Sistem', cat: 'Akademik' },
    tahunAjaranAktif: { desc: 'Tahun Ajaran Aktif Terpilih', cat: 'Akademik' },
    semester: { desc: 'Semester Sistem (Ganjil/Genap)', cat: 'Akademik' },
    semesterAktif: { desc: 'Semester Aktif Terpilih', cat: 'Akademik' },
    kbmEffectiveDaysMonthly: { desc: 'Acuan Hari Efektif KBM per Bulan (Semua Kelas)', cat: 'Akademik' },
    kbmMeetingDatesMonthly: { desc: 'Tanggal Pertemuan KBM Resmi per Bulan (Semua Kelas)', cat: 'Akademik' },
    kbmReferenceAllMonths: { desc: 'Data Acuan Resmi 12 Bulan Hari Efektif KBM', cat: 'Akademik' },
    appVersion: { desc: 'Versi Rilis Aplikasi SISTA ERP', cat: 'Sistem' },
    systemStatus: { desc: 'Status Operasional Sistem Aplikasi', cat: 'Sistem' },
    theme: { desc: 'Tema Tampilan Antarmuka Pengguna', cat: 'Pengaturan Tampilan' },
  };

  const nowIso = new Date().toISOString();
  const nowDateStr = nowIso.split('T')[0];

  // Helper format NISN/NIK/ID agar angka 0 di depan (leading zero) tidak hilang saat diekspor ke Google Sheets
  const formatTextSafe = (val: any) => {
    if (val === undefined || val === null || val === '') return '-';
    const str = String(val).trim();
    if (!str || str === '-') return '-';
    return str.startsWith("'") ? str : `'${str}`;
  };

  dataMap['SETTING'] = Object.keys(profileSettings).map(k => ({
    Key: k,
    Value: typeof profileSettings[k] === 'object' ? JSON.stringify(profileSettings[k]) : String(profileSettings[k] ?? ''),
    Deskripsi: settingMetadata[k]?.desc || `Pengaturan Sistem untuk konfigurasi [${k}]`,
    Kategori: settingMetadata[k]?.cat || 'Konfigurasi Sistem',
    UpdatedAt: nowIso
  }));

  const dbReferensi = db.get('referensi');
  dataMap['REFERENSI'] = (dbReferensi && dbReferensi.length > 0) ? dbReferensi : [];
  const dbUsers = db.get('users');
  const rawUsers = (dbUsers && dbUsers.length > 0) ? dbUsers : [];
  dataMap['USERS'] = rawUsers.map((u: any, idx: number) => ({
    UserID: formatTextSafe(u.UserID || u.userId || u.id || `USR_${String(idx + 1).padStart(3, '0')}`),
    Username: u.Username || u.username || `user${idx + 1}`,
    Password: String(u.Password || u.password || '').trim(),
    RoleID: u.RoleID || u.roleId || u.role || 'RL-001',
    Nama: u.Nama || u.name || u.namaLengkap || u.NamaLengkap || 'Pengguna Sistem',
    NIP_NISN: formatTextSafe(u.NIP_NISN || u.nip_nisn || u.nip || u.nisn || u.nopdkt || '-'),
    Email: u.Email || u.email || '',
    NoHP: formatTextSafe(u.NoHP || u.noHp || u.phone || ''),
    Status: u.Status || u.status || 'Aktif',
    LastLogin: u.LastLogin || u.lastLogin || nowIso,
    Token: u.Token || u.token || '',
    CreatedAt: u.CreatedAt || u.createdAt || nowIso,
    UpdatedAt: u.UpdatedAt || u.updatedAt || nowIso
  }));
  const dbRole = db.get('role');
  const rawRoles = (dbRole && dbRole.length > 0) ? dbRole : [];
  dataMap['ROLE'] = rawRoles.map((r: any, idx: number) => ({
    RoleID: r.RoleID || r.roleId || r.id || `RL-${String(idx + 1).padStart(3, '0')}`,
    NamaRole: r.NamaRole || r.namaRole || r.name || `ROLE_${idx + 1}`,
    Kategori: r.Kategori || r.kategori || 'Sistem & IT',
    Keterangan: r.Keterangan || r.deskripsi || r.keterangan || '-',
    JumlahUser: Number(r.JumlahUser || r.jumlahUser || 1),
    Aktif: r.Aktif || r.aktif || 'YA'
  }));

  const dbMenu = db.get('menu');
  const rawMenus = (dbMenu && dbMenu.length > 0) ? dbMenu : [];
  dataMap['MENU'] = rawMenus.map((m: any, idx: number) => ({
    MenuID: m.MenuID || m.idMenu || m.id || `MN-${String(idx + 1).padStart(2, '0')}`,
    ParentID: m.ParentID || m.parentMenu || m.parentId || 'ROOT',
    NamaMenu: m.NamaMenu || m.namaMenu || m.title || `Menu ${idx + 1}`,
    Icon: m.Icon || m.icon || 'Folder',
    URL: m.URL || m.route || m.url || m.path || `/menu-${idx + 1}`,
    Urutan: Number(m.Urutan || m.urutan || idx + 1),
    Status: m.Status || m.aktif || 'AKTIF'
  }));

  const dbHakAkses = db.get('hak_akses');
  const rawHakAkses = (dbHakAkses && dbHakAkses.length > 0) ? dbHakAkses : [];
  dataMap['HAK_AKSES'] = rawHakAkses.map((h: any, idx: number) => ({
    HakAksesID: h.HakAksesID || h.hakAksesId || h.id || `HA-${String(idx + 1).padStart(3, '0')}`,
    RoleID: h.RoleID || h.roleId || (h.role ? (h.role.startsWith('RL-') ? h.role : `RL-${h.role}`) : `RL-001`),
    MenuID: h.MenuID || h.menuId || h.menu || 'MN-01',
    Create: h.Create || h.canCreate || h.dapatTambah || 'TIDAK',
    Read: h.Read || h.canRead || h.dapatLihat || 'YA',
    Update: h.Update || h.canEdit || h.dapatEdit || 'TIDAK',
    Delete: h.Delete || h.canDelete || h.dapatHapus || 'TIDAK',
    Approve: h.Approve || h.canApprove || 'TIDAK',
    Export: h.Export || h.canExport || 'YA',
    Import: h.Import || h.canImport || 'TIDAK'
  }));

  // SESSIONS
  const rawSessions = db.get('session');
  const rawSessionsPlural = db.get('sessions');
  const combinedSessions = [...rawSessions, ...rawSessionsPlural];
  if (combinedSessions.length > 0) {
    dataMap['SESSIONS'] = combinedSessions.map((s: any, idx: number) => ({
      SessionID: s.SessionID || s.sessionId || s.id || `SES-${Date.now()}-${idx + 1}`,
      UserID: s.UserID || s.userId || 'USR-ADMIN',
      Username: s.Username || s.username || s.user || 'Administrator',
      Token: s.Token || s.token || `token-${Math.random().toString(36).substring(2, 12)}`,
      IPAddress: s.IPAddress || s.ipAddress || s.ip || '127.0.0.1',
      Device: s.Device || s.device || 'Desktop PC (Web Browser)',
      LoginAt: s.LoginAt || s.loginAt || s.createdAt || nowIso,
      ExpiredAt: s.ExpiredAt || s.expiredAt || new Date(Date.now() + 86400000).toISOString(),
      Status: s.Status || s.status || 'Aktif'
    }));
  } else {
    dataMap['SESSIONS'] = [];
  }

  // LOG
  const rawLogs = db.get('logs');
  const rawActLogs = db.get('activity_logs');
  const auditLogsForFallback = db.get('audit_logs');
  const combinedLogs = [...rawLogs, ...rawActLogs];

  if (combinedLogs.length > 0) {
    dataMap['LOG'] = combinedLogs.map((l: any, idx: number) => ({
      LogID: l.LogID || l.logId || l.id || `LOG-${Date.now()}-${idx + 1}`,
      UserID: l.UserID || l.userId || 'USR-ADMIN',
      Username: l.Username || l.username || l.user || 'Administrator',
      Tanggal: l.Tanggal || l.tanggal || (l.timestamp ? String(l.timestamp).split(' ')[0] : nowDateStr),
      Aktivitas: l.Aktivitas || l.aktivitas || l.rincian || l.action || 'Aktivitas Sistem Aplikasi',
      Modul: l.Modul || l.modul || 'Sistem',
      IP: l.IP || l.ip || l.ipAddress || '127.0.0.1',
      Device: l.Device || l.device || 'Desktop PC',
      Browser: l.Browser || l.browser || 'Google Chrome / Browser App',
      CreatedAt: l.CreatedAt || l.createdAt || l.timestamp || nowIso
    }));
  } else if (auditLogsForFallback.length > 0) {
    dataMap['LOG'] = auditLogsForFallback.map((a: any, idx: number) => ({
      LogID: a.id || `LOG-${Date.now()}-${idx + 1}`,
      UserID: a.userId || 'USR-ADMIN',
      Username: a.user || 'Administrator',
      Tanggal: a.timestamp ? String(a.timestamp).split(' ')[0] : nowDateStr,
      Aktivitas: `[${a.aksi || 'AKSES'}] ${a.target || 'Modul'}: ${a.rincian || 'Aktivitas Pengguna'}`,
      Modul: a.modul || 'Sistem',
      IP: a.ipAddress || '127.0.0.1',
      Device: 'Desktop PC',
      Browser: 'Google Chrome / Browser App',
      CreatedAt: a.timestamp || nowIso
    }));
  } else {
    dataMap['LOG'] = [];
  }

  // AUDIT_LOG
  const rawAudit = db.get('audit_log');
  const rawAuditLogs = db.get('audit_logs');
  const combinedAudit = [...rawAudit, ...rawAuditLogs];

  if (combinedAudit.length > 0) {
    dataMap['AUDIT_LOG'] = combinedAudit.map((a: any, idx: number) => ({
      AuditID: a.AuditID || a.auditId || a.id || `AUDIT-${Date.now()}-${idx + 1}`,
      UserID: a.UserID || a.userId || 'USR-ADMIN',
      Username: a.Username || a.username || a.user || 'Administrator',
      Tabel: a.Tabel || a.tabel || a.table || a.modul || 'SISWA',
      RecordID: a.RecordID || a.recordId || a.target || 'REC-ALL',
      Field: a.Field || a.field || a.aksi || 'UPDATE',
      ValueLama: a.ValueLama !== undefined ? String(a.ValueLama) : (a.valueLama !== undefined ? String(a.valueLama) : '-'),
      ValueBaru: a.ValueBaru !== undefined ? String(a.ValueBaru) : (a.valueBaru !== undefined ? String(a.valueBaru) : (a.rincian || 'Selesai')),
      Tanggal: a.Tanggal || a.tanggal || (a.timestamp ? String(a.timestamp).split(' ')[0] : nowDateStr),
      CreatedAt: a.CreatedAt || a.createdAt || a.timestamp || nowIso
    }));
  } else {
    dataMap['AUDIT_LOG'] = [];
  }

  dataMap['NOTIFIKASI'] = db.get('notifikasi');

  // 2. KESISWAAN & GTK
  const students = storeStudents && storeStudents.length > 0 ? storeStudents : db.get('students');
  dataMap['SISWA'] = (students || []).map((s: any, idx: number) => {
    const cleanRt = String(s.rt || s.RT || '').replace(/^RT[\s.:]*/i, '').trim();
    const cleanRw = String(s.rw || s.RW || '').replace(/^RW[\s.:]*/i, '').trim();
    const pdkt = formatTextSafe(s.NoPDKT || s.nopdkt || s.nis || `PDKT-${idx + 1}`);
    return {
      NoPDKT: pdkt,
      TahunMasuk: s.TahunMasuk || '',
      NISN: formatTextSafe(s.NISN),
      NamaLengkap: s.NamaLengkap || '',
      JenisKelamin: s.JenisKelamin || 'L',
      TempatLahir: s.TempatLahir || '',
      TanggalLahir: s.TanggalLahir || '',
      NIK: formatTextSafe(s.NIK),
      AnakKe: s.AnakKe || '',
      Saudara: s.Saudara || '',
      Agama: s.Agama || 'Islam',
      GolonganDarah: s.GolonganDarah || '-',
      TinggiBadan: s.TinggiBadan || '',
      BeratBadan: s.BeratBadan || '',
      Prestasi: s.Prestasi || '',
      Hobi: s.Hobi || '',
      CatatanPenting: s.CatatanPenting || '',
      Alamat: s.Alamat || '',
      RT: cleanRt || s.RT || '-',
      RW: cleanRw || s.RW || '-',
      Kelurahan: s.Kelurahan || '',
      Kecamatan: s.Kecamatan || 'Tambora',
      Kota: s.Kota || 'Jakarta Barat',
      Provinsi: s.Provinsi || 'DKI Jakarta',
      KodePos: s.KodePos || '11220',
      JenisTinggal: s.JenisTinggal || '',
      AlatTransportasi: s.AlatTransportasi || '',
      NomorHP: formatTextSafe(s.NomorHP),
      Email: s.Email || '',
      AsalSekolah: s.AsalSekolah || s.sekolahAsal || '',
      SKHUN: s.SKHUN || s.skhun || '',
      PenerimaKPS: s.PenerimaKPS || s.penerimaKps || 'Tidak',
      PenerimaKJP: (s.penerimaKjp === true || String(s.PenerimaKJP || s.penerimaKjp || '').toLowerCase() === 'ya' || String(s.PenerimaKJP || s.penerimaKjp || '').toLowerCase().includes('kjp')) ? 'Ya' : 'Tidak',
      NomorKJP: formatTextSafe(s.NomorKJP || s.nomorKjp || ''),
      BankKJP: s.BankKJP || s.bankKjp || '',
      NoRekeningKJP: formatTextSafe(s.NoRekeningKJP || s.noRekeningKjp || ''),
      PenerimaPIP: (s.penerimaPip === true || String(s.PenerimaPIP || s.penerimaPip || '').toLowerCase() === 'ya' || String(s.PenerimaPIP || s.penerimaPip || '').toLowerCase().includes('pip')) ? 'Ya' : 'Tidak',
      NomorPIP: formatTextSafe(s.NomorPIP || s.nomorPip || ''),
      PenerimaSantunan: s.PenerimaSantunan || (s.penerimaSantunan === true ? 'Ya' : s.penerimaSantunan || 'Tidak'),
      PasFoto: s.PasFoto || s.pasFoto || s.fotoUrl || s.foto || s.Foto || s.photo || '',
      NomorKartuKeluarga: formatTextSafe(s.NomorKartuKeluarga || s.noKk),
      NamaAyah: s.NamaAyah || s.namaAyah || '',
      NIKAyah: formatTextSafe(s.NIKAyah || s.nikAyah),
      TempatLahirAyah: s.TempatLahirAyah || s.tempatLahirAyah || '',
      TanggalLahirAyah: s.TanggalLahirAyah || s.tanggalLahirAyah || '',
      PendidikanAyah: s.PendidikanAyah || s.pendidikanAyah || '',
      PekerjaanAyah: s.PekerjaanAyah || s.pekerjaanAyah || '',
      PenghasilanAyah: s.PenghasilanAyah || s.penghasilanAyah || '',
      TeleponAyah: formatTextSafe(s.TeleponAyah || s.tlpAyah),
      StatusAyah: s.StatusAyah || s.statusAyah || '',
      NamaIbu: s.NamaIbu || s.namaIbu || '',
      NIKIbu: formatTextSafe(s.NIKIbu || s.nikIbu),
      TempatLahirIbu: s.TempatLahirIbu || s.tempatLahirIbu || '',
      TanggalLahirIbu: s.TanggalLahirIbu || s.tanggalLahirIbu || '',
      PendidikanIbu: s.PendidikanIbu || s.pendidikanIbu || '',
      PekerjaanIbu: s.PekerjaanIbu || s.pekerjaanIbu || '',
      PenghasilanIbu: s.PenghasilanIbu || s.penghasilanIbu || '',
      TeleponIbu: formatTextSafe(s.TeleponIbu || s.tlpIbu),
      StatusIbu: s.StatusIbu || s.statusIbu || '',
      StatusYatim: s.StatusYatim || s.statusYatim || '',
      NamaWali: s.NamaWali || s.namaWali || '',
      TempatLahirWali: s.TempatLahirWali || s.tempatLahirWali || '',
      TanggalLahirWali: s.TanggalLahirWali || s.tanggalLahirWali || '',
      PendidikanWali: s.PendidikanWali || s.pendidikanWali || '',
      PekerjaanWali: s.PekerjaanWali || s.pekerjaanWali || '',
      PenghasilanWali: s.PenghasilanWali || s.penghasilanWali || '',
      Hubungan: s.Hubungan || s.hubunganWali || '',
      TeleponWali: formatTextSafe(s.TeleponWali || s.tlpWali),
      AktaKelahiran: s.AktaKelahiran || s.aktaKelahiranUrl || s.akteUrl || s.akta || '',
      KartuKeluarga: s.KartuKeluarga || s.kartuKeluargaUrl || s.kkUrl || s.kk || '',
      KIA: s.KIA || s.kiaUrl || s.ktpAnakUrl || '',
      KTPAyah: s.KTPAyah || s.ktpAyahUrl || s.ktpAyah || '',
      KTPIbu: s.KTPIbu || s.ktpIbuUrl || s.ktpIbu || '',
      Ijazah: s.Ijazah || s.ijazahUrl || s.linkIjazah || '',
      SKL: s.SKL || s.sklUrl || s.suratKeteranganLulusUrl || '',
      KTPWali: s.KTPWali || s.ktpWaliUrl || s.ktpWali || '',
      Rapor: s.Rapor || s.raporUrl || s.rapotUrl || '',
      SuratPindah: s.SuratPindah || s.suratPindahUrl || '',
      SuratKeterangan: s.SuratKeterangan || s.suKetUrl || s.dokumenLainUrl || s.berkasUrl || '',
      SuratDomisili: s.SuratDomisili || s.suratDomisiliUrl || s.kipUrl || '',
      FormPendaftaran: s.FormPendaftaran || s.formPendaftaranUrl || s.formUrl || '',
      SPernyataan: s.SPernyataan || s.suratPernyataanUrl || s.sPernyataanUrl || s.pernyataanUrl || '',
      SKesanggupan: s.SKesanggupan || s.suratKesanggupanUrl || s.sKesanggupanUrl || s.kesanggupanUrl || '',
      BerkasLainnya: s.BerkasLainnya || s.berkasLainnyaUrl || s.berkasLainnya || '',
      SKTMUrl: s.SKTMUrl || s.sktmUrl || '',
      KartuKJPUrl: s.KartuKJPUrl || s.kartuKjpUrl || '',
      BukuRekeningKJPUrl: s.BukuRekeningKJPUrl || s.BukuRekeningKJP || s.bukuRekeningKjpUrl || '',
      SuratKematianAyahUrl: s.SuratKematianAyahUrl || s.SuratKematianAyah || s.suratKematianAyahUrl || '',
      SuratKematianIbuUrl: s.SuratKematianIbuUrl || s.SuratKematianIbu || s.suratKematianIbuUrl || '',
      Status: s.Status || s.status || 'Aktif',
      KelasSaatIni: s.KelasSaatIni || s.class || s.kelas || '',
      ...extractAnnualYearStatuses(s)
    };
  });

  const teachers = storeTeachers && storeTeachers.length > 0 ? storeTeachers : db.get('teachers');
  dataMap['GURU'] = (teachers || []).map((t: any, idx: number) => ({
    ...t,
    id: formatTextSafe(t.id || t.nip || `GURU-${idx + 1}`),
    nip: formatTextSafe(t.nip || t.NIP || ''),
    nik: formatTextSafe(t.nik || t.NIK || ''),
    phone: formatTextSafe(t.phone || t.noHp || t.telepon || '')
  }));

  // Auto-generate Ortu & Yatim jika belum ada
  const savedOrtu = db.get('orang_tua');
  if (savedOrtu.length > 0) {
    dataMap['ORANG_TUA'] = savedOrtu.map((o: any, idx: number) => ({
      ...o,
      OrtuID: formatTextSafe(o.OrtuID || o.ortuId || `ORTU-${idx + 1}`),
      SiswaID: formatTextSafe(o.SiswaID || o.siswaId || `SISWA-${idx + 1}`),
      NISN: formatTextSafe(o.NISN || o.nisn),
      NIK: formatTextSafe(o.NIK || o.nik),
      NoHP: formatTextSafe(o.NoHP || o.noHp || o.phone)
    }));
  } else {
    dataMap['ORANG_TUA'] = [];
  }

  // 3. AKADEMIK & KURIKULUM
  const dbClasses = db.get('rombel');
  const rawClasses = dbClasses.length > 0 ? dbClasses : (db.get('academic_classes').length > 0 ? db.get('academic_classes') : []);
  dataMap['KELAS'] = (rawClasses || []).map((c: any, idx: number) => {
    const cls = String(c?.NamaKelas ?? c?.namaKelas ?? c?.cls ?? c?.Kelas ?? c?.kelas ?? '').trim();
    const kelasId = String(c?.KelasID ?? c?.kelasId ?? c?.id ?? '').trim() || (cls ? `KLS_${cls}` : `KLS_${idx + 1}`);
    const isAlumni = cls.toUpperCase() === 'LULUS' || cls.toUpperCase() === 'ALUMNI' || kelasId.toUpperCase() === 'ALUMNI' || String(c?.Status ?? c?.status ?? '').toUpperCase() === 'ALUMNI';
    const jenjangId = String(c?.JenjangID ?? c?.jenjangId ?? '').trim() || (
      ['4', '5', '6'].includes(cls) ? 'J001' : ['7', '8', '9'].includes(cls) ? 'J002' : isAlumni ? 'Rombel10' : 'J003'
    );
    const tingkat = String(c?.Tingkat ?? c?.tingkat ?? '').trim() || (
      ['4', '5', '6'].includes(cls) ? `Paket A Kelas ${cls}` : ['7', '8', '9'].includes(cls) ? `Paket B Kelas ${cls}` : ['10', '11', '12'].includes(cls) ? `Paket C Kelas ${cls}` : isAlumni ? 'ALUMNI' : `Kelas ${cls}`
    );
    const waliKelasId = String(c?.WaliKelasID ?? c?.waliKelasId ?? '').trim() || (isAlumni ? '-' : 'GR_001');
    const namaWaliKelas = String(c?.NamaWaliKelas ?? c?.namaWaliKelas ?? c?.NamaTutor ?? c?.namatutor ?? c?.wali ?? '').trim() || (isAlumni ? '-' : 'Belum Ditentukan');
    const namaTutor = String(c?.NamaTutor ?? c?.namatutor ?? c?.NamaWaliKelas ?? c?.namaWaliKelas ?? c?.wali ?? '').trim() || namaWaliKelas;
    const ruangan = c?.Ruangan !== undefined && c?.Ruangan !== null && String(c.Ruangan).trim() !== ''
      ? String(c.Ruangan).trim()
      : (c?.ruangan !== undefined && c?.ruangan !== null && String(c.ruangan).trim() !== '' ? String(c.ruangan).trim() : (isAlumni ? '-' : '1'));
    const rawKap = c?.Kapasitas ?? c?.kapasitas;
    const parsedKap = rawKap !== undefined && rawKap !== null && String(rawKap).trim() !== '' && String(rawKap).trim() !== '-' ? Number(rawKap) : (isAlumni ? 0 : 36);
    const status = String(c?.Status ?? c?.status ?? '').trim() || (isAlumni ? 'ALUMNI' : 'AKTIF');
    const tahunAjaran = String(c?.TahunAjaran ?? c?.tahunAjaran ?? '').trim() || (isAlumni || status.toUpperCase() === 'ALUMNI' ? '-' : '2026/2027');

    return {
      KelasID: kelasId,
      NamaKelas: cls || kelasId,
      JenjangID: jenjangId,
      Tingkat: tingkat,
      WaliKelasID: waliKelasId,
      NamaWaliKelas: namaWaliKelas,
      NamaTutor: namaTutor,
      Ruangan: ruangan,
      Kapasitas: isNaN(parsedKap) ? (isAlumni ? 0 : 36) : parsedKap,
      TahunAjaran: tahunAjaran,
      Status: status
    };
  });

  const dbJenjang = db.get('jenjang');
  dataMap['JENJANG'] = dbJenjang.length > 0 ? dbJenjang : (db.get('academic_jenjang').length > 0 ? db.get('academic_jenjang') : []);

  const dbMapel = db.get('mapel');
  dataMap['MAPEL'] = dbMapel.length > 0 ? dbMapel : (db.get('academic_subjects').length > 0 ? db.get('academic_subjects') : []);

  const dbTA = db.get('tahun_ajaran');
  const rawTA = dbTA.length > 0 ? dbTA : (db.get('academic_years').length > 0 ? db.get('academic_years') : []);
  dataMap['TAHUN_AJARAN'] = (rawTA || []).map((t: any, idx: number) => {
    const taId = t.TAID || t.taId || t.id || `TA-${idx + 1}`;
    const nama = t.Nama || t.nama || t.tahun || t.tahunPelajaran || t.tahunAjaran || '';
    const tm = t.TahunMulai || t.tahunMulai || (nama.includes('/') ? nama.split('/')[0] : '');
    const ts = t.TahunSelesai || t.tahunSelesai || (nama.includes('/') ? nama.split('/')[1] : '');
    const tglMulai = t.TanggalMulai || t.tanggalMulai || '';
    const tglSelesai = t.TanggalSelesai || t.tanggalSelesai || '';
    const isAktif = (t.Aktif || t.aktif || '').toUpperCase() === 'YA' || t.status === 'Aktif' || t.isActive === true;

    return {
      TAID: taId,
      Nama: nama,
      TahunMulai: tm,
      TahunSelesai: ts,
      TanggalMulai: tglMulai,
      TanggalSelesai: tglSelesai,
      Aktif: isAktif ? 'YA' : 'TIDAK'
    };
  });

  const dbSem = db.get('semester');
  const rawSem = dbSem.length > 0 ? dbSem : (db.get('academic_semesters').length > 0 ? db.get('academic_semesters') : []);
  dataMap['SEMESTER'] = (rawSem || []).map((s: any) => {
    const tp = (s.TahunPelajaran || s.tahunPelajaran || s.tahunAjaran || s.tahun || '2026/2027').trim();
    const semType = normalizeSemesterType(s);
    const sid = s.SemesterID || s.semesterId || s.id || `SEM-${tp.split('/')[0] || '2026'}-${semType === 'Ganjil' ? '1' : '2'}`;
    const taId = s.TahunAjaranID || s.tahunAjaranId || s.taId || '';
    const semName = semType;
    const nama = s.Nama || s.nama || `${tp} ${semName}`;
    const tglMulai = s.TanggalMulai || s.tanggalMulai || s.startDate || '';
    const tglSelesai = s.TanggalSelesai || s.tanggalSelesai || s.endDate || '';
    const isAktif = (s.Aktif || s.aktif || '').toUpperCase() === 'YA' || s.status === 'Aktif' || s.isActive === true;

    return {
      SemesterID: sid,
      Nama: nama,
      TahunAjaranID: taId,
      TahunPelajaran: tp,
      Semester: semName,
      TanggalMulai: tglMulai,
      TanggalSelesai: tglSelesai,
      Aktif: isAktif ? 'YA' : 'TIDAK'
    };
  });

  const rawLibur = db.get('hari_libur');
  const liburSource = rawLibur.length > 0 ? rawLibur : (db.get('academic_holidays').length > 0 ? db.get('academic_holidays') : []);
  dataMap['HARI_LIBUR'] = (liburSource || []).map((l: any, idx: number) => {
    const hId = l.hariLiburId || l.HariLiburID || l.id || `H${idx + 1}`;
    const tglMulai = l.tanggal || l.Tanggal || l.tanggalMulai || l.tgl || '';
    const tglSelesai = l.tanggalSelesai || l.TanggalSelesai || l.tglSelesai || tglMulai;
    const namaLibur = l.nama || l.Nama || l.agenda || l.Agenda || l.kegiatan || '';
    const jenisLibur = l.jenis || l.Jenis || l.kategori || 'Libur Nasional / Libur Umum';
    const ta = l.tahunAjaran || l.TahunAjaran || l.tahun || '2026/2027';
    const ket = l.keterangan !== undefined ? l.keterangan : (l.Keterangan !== undefined ? l.Keterangan : '');

    return {
      HariLiburID: hId,
      Tanggal: tglMulai,
      TanggalSelesai: tglSelesai,
      Nama: namaLibur,
      Jenis: jenisLibur,
      TahunAjaran: ta,
      Keterangan: ket
    };
  });

  const rawSchedules = (db.get('academic_schedules') || db.get('jadwal_rombel') || db.get('jadwal_pelajaran') || db.get('jadwal') || []) as any[];
  const validSchedules = Array.isArray(rawSchedules)
    ? rawSchedules.filter((j: any) => j && !String(j.id || '').startsWith('jdw-init-'))
    : [];
  // Standardize headers for Google Spreadsheet JADWAL sheet
  dataMap['JADWAL'] = validSchedules.map((j: any, idx: number) => ({
    JadwalID: j.JadwalID || j.id || `JDW-${String(idx + 1).padStart(3, '0')}`,
    Hari: j.Hari || j.hari || 'Senin',
    JamMulai: j.JamMulai || j.jamMulai || '13:00',
    JamSelesai: j.JamSelesai || j.jamSelesai || '15:00',
    KelasID: j.KelasID || j.kelas || j.NamaKelas || '4',
    NamaKelas: j.NamaKelas || j.kelas || 'Kelas 4',
    MapelID: j.MapelID || j.kodeMapel || j.mapel || 'MAPEL',
    NamaMapel: j.NamaMapel || j.mataPelajaran || j.mapel || 'Mata Pelajaran',
    GuruID: j.GuruID || j.guruId || 'GURU',
    NamaGuru: j.NamaGuru || j.guru || 'Tutor Pengampu',
    Ruangan: j.Ruangan || j.ruang || 'Ruang KBM',
    TAID: j.TAID || j.tahunAjaran || currentSettings.tahunPelajaran || '2026/2027',
    SemesterID: j.SemesterID || j.semester || currentSettings.semester || 'Ganjil',
    Status: j.Status || j.status || 'Aktif',
    KategoriBelajar: j.KategoriBelajar || j.kategoriBelajar || 'Semua',
    MateriPokok: j.MateriPokok || j.materiPokok || '-',
    KodeModul: j.KodeModul || j.kodeModul || '-',
    TemaModul: j.TemaModul || j.temaModul || '-',
    CreatedAt: j.CreatedAt || j.createdAt || new Date().toISOString(),
    UpdatedAt: j.UpdatedAt || j.updatedAt || new Date().toISOString()
  }));

  const rawAgendas = db.get('academic_agendas');
  const sourceAgendas = rawAgendas.length > 0 ? rawAgendas : (db.get('agenda') || []);
  dataMap['AGENDA'] = (Array.isArray(sourceAgendas) ? sourceAgendas : []).map((a: any, idx: number) => ({
    AgendaID: formatTextSafe(a.AgendaID || a.id || `AGD-${String(idx + 1).padStart(4, '0')}`),
    Tanggal: formatTextSafe(a.Tanggal || a.tanggal || new Date().toISOString().slice(0, 10)),
    GuruID: formatTextSafe(a.GuruID || a.guruId || 'GUR-001'),
    NamaGuru: a.NamaGuru || a.namaGuru || teachers[0]?.name || 'Tim Guru',
    MapelID: formatTextSafe(a.MapelID || a.mapelId || 'MP-001'),
    NamaMapel: a.NamaMapel || a.namaMapel || a.kategori || 'Umum',
    KelasID: formatTextSafe(a.KelasID || a.kelasId || 'KLS-001'),
    NamaKelas: a.NamaKelas || a.namaKelas || 'Semua Kelas',
    JamKe: formatTextSafe(a.JamKe || a.jamKe || '1-2'),
    MateriPokok: a.MateriPokok || a.materiPokok || a.judul || 'Agenda Kegiatan',
    KegiatanPembelajaran: a.KegiatanPembelajaran || a.kegiatanPembelajaran || a.keterangan || '-',
    KehadiranSiswa: a.KehadiranSiswa || a.kehadiranSiswa || 'Lengkap',
    Hambatan: a.Hambatan || a.hambatan || '-',
    TindakLanjut: a.TindakLanjut || a.tindakLanjut || '-',
    Status: a.Status || a.status || 'Selesai',
    CreatedAt: formatTextSafe(a.CreatedAt || a.createdAt || new Date().toISOString()),
    UpdatedAt: formatTextSafe(a.UpdatedAt || a.updatedAt || new Date().toISOString())
  }));

  // NILAI (Buku Induk Penilaian Terpadu: Kanonik 25 kolom & terdeduplikasi ketat)
  const nilaiDedupeMap = new Map<string, any>();
  const upsertNilaiRow = (row: any) => {
    const cleanNisn = String(row.NISN || '-').replace(/^'+/, '').trim();
    const dedupeKey = [
      cleanNisn && cleanNisn !== '-' ? cleanNisn : String(row.SiswaID || '').trim(),
      String(row.Mapel || '').trim().toLowerCase(),
      String(row.Semester || 'Ganjil').trim().toLowerCase(),
      String(row.TahunAjaran || '2026/2027').trim(),
      String(row.TipePenilaian || 'FORMATIF_DAN_SUMATIF').trim().toUpperCase(),
      String(row.TipePenilaian || '').toUpperCase() === 'PENUGASAN' ? String(row.JudulPenilaian || '').trim().toLowerCase() : ''
    ].join('::');
    const existing = nilaiDedupeMap.get(dedupeKey);
    if (!existing) {
      nilaiDedupeMap.set(dedupeKey, row);
    } else {
      const prevTs = Date.parse(existing.UpdatedAt || existing.CreatedAt || '') || 0;
      const currTs = Date.parse(row.UpdatedAt || row.CreatedAt || '') || 0;
      if (currTs >= prevTs) {
        nilaiDedupeMap.set(dedupeKey, { ...existing, ...row, NilaiID: existing.NilaiID || row.NilaiID });
      }
    }
  };

  // 1. Nilai dari Input Guru Akademik & Kurikulum (Formatif TP1-4, STS, SAS)
  const rawGrades = db.get('academic_grades') || [];
  const rawGradesMap = db.get('nilai_akademik_map') as any;
  const gradesMap = rawGradesMap && typeof rawGradesMap === 'object' && !Array.isArray(rawGradesMap) ? rawGradesMap : {};

  if (Array.isArray(rawGrades) && rawGrades.length > 0) {
    rawGrades.forEach((g: any, idx: number) => {
      const cleanGNisn = String(g.NISN || g.nisn || '').replace(/^'+/, '').trim();
      const student = (students || []).find((s: any) => s.id === g.SiswaID || s.id === g.studentId || (cleanGNisn && String(s.nisn || '').replace(/^'+/, '') === cleanGNisn));
      const sId = g.SiswaID || g.studentId || (student ? student.id : `SIS-${idx + 1}`);
      const nisnVal = cleanGNisn || (student ? String(student.nisn || '').replace(/^'+/, '') : '-');
      const namaVal = g.NamaSiswa || (student ? student.name : `Siswa ${sId}`);
      const kelasVal = g.Kelas || (student ? student.class : '');
      const mapelVal = g.Mapel || g.mataPelajaran || 'Mata Pelajaran';
      const detail = g.detailScores && typeof g.detailScores === 'object' ? g.detailScores : null;
      const nAkhir = Number(g.NilaiAkhir ?? g.nilaiAkhir ?? detail?.nilaiAkhir ?? g.NilaiAngka ?? 0);
      const kkmVal = Number(g.KKM || 75);
      const predikat = g.Predikat || (nAkhir >= 90 ? 'A' : nAkhir >= 80 ? 'B' : nAkhir >= 75 ? 'C' : 'D');
      const statusTuntas = g.StatusTuntas || (nAkhir >= kkmVal ? 'TUNTAS' : 'REMEDIAL');
      const rowId = g.NilaiID || `NIL-GURU-${idx + 1}`;
      const formatifVal = g.NilaiFormatif_TP ?? detail?.rataFormatif ?? (g.tp1 || g.tp2 ? `${g.tp1 || ''} / ${g.tp2 || ''}` : '');

      upsertNilaiRow({
        NilaiID: rowId,
        SiswaID: sId,
        NISN: nisnVal !== '-' ? `'${nisnVal}` : '-',
        NamaSiswa: namaVal,
        Kelas: kelasVal,
        Mapel: mapelVal,
        Guru: g.Guru || g.guru || 'Guru Mata Pelajaran',
        Semester: g.Semester || g.semester || 'Ganjil',
        TahunAjaran: g.TahunAjaran || g.tahunAjaran || '2026/2027',
        TipePenilaian: g.TipePenilaian || (String(g.SumberPenilaian || '').includes('CBT') ? 'UJIAN_CBT' : 'FORMATIF_DAN_SUMATIF'),
        SumberNilai: g.SumberNilai || 'Buku Nilai Guru Akademik',
        JudulPenilaian: g.JudulPenilaian || `Penilaian ${mapelVal}`,
        NilaiAngka: nAkhir,
        NilaiFormatif_TP: formatifVal !== undefined && formatifVal !== null ? String(formatifVal) : '',
        NilaiUTS_STS: g.NilaiUTS_STS ?? detail?.sts ?? g.sts ?? g.NilaiUTS ?? '',
        NilaiUAS_SAS: g.NilaiUAS_SAS ?? detail?.sas ?? g.sas ?? g.NilaiUAS ?? '',
        NilaiAkhir: nAkhir,
        KKM: kkmVal,
        Predikat: predikat,
        CapaianKompetensi: g.CapaianKompetensi || g.ketercapaian || (nAkhir >= kkmVal ? 'Tercapai dengan sangat baik' : 'Perlu pendampingan belajar'),
        StatusTuntas: statusTuntas,
        Keterangan: g.Keterangan || g.Catatan || 'Nilai Buku Akademik',
        TanggalPenilaian: g.TanggalPenilaian || g.TanggalInput || nowDateStr,
        CreatedAt: g.CreatedAt || new Date().toISOString(),
        UpdatedAt: g.UpdatedAt || new Date().toISOString()
      });
    });
  }

  if (Object.keys(gradesMap).length > 0) {
    Object.entries(gradesMap).forEach(([key, g]: [string, any], idx: number) => {
      if (/^\d+$/.test(key) || !g || typeof g !== 'object') return;
      const parts = key.split('_');
      if (parts.length < 3) return;
      const rawIdentifier = g.studentId || parts[0];
      const semester = g.semester || parts[1] || 'Ganjil';
      const mapel = g.mataPelajaran || parts.slice(2).join('_') || 'Mata Pelajaran';
      const cleanIdent = String(rawIdentifier || '').replace(/^'+/, '').trim();
      const student = (students || []).find((s: any) =>
        s.id === rawIdentifier ||
        String(s.nisn || '').replace(/^'+/, '') === cleanIdent ||
        (s.name && (s.name.toLowerCase() === cleanIdent.toLowerCase() || s.name.toLowerCase() === (g.studentName || '').toLowerCase()))
      );
      if (!student && rawIdentifier === g.studentName) return; // Skip redundant name-keyed alias if already matched via ID/NISN
      const studentId = student ? student.id : rawIdentifier;
      const nisnClean = student ? String(student.nisn || '').replace(/^'+/, '') : (cleanIdent.match(/^\d+$/) ? cleanIdent : '-');
      const nAkhir = Number(g.nilaiAkhir ?? (g.tp1 && g.sts ? Math.round((Number(g.tp1 || 0) + Number(g.sts || 0)) / 2) : 0));
      const kkmVal = 75;
      const predikat = nAkhir >= 90 ? 'A' : nAkhir >= 80 ? 'B' : nAkhir >= 75 ? 'C' : 'D';
      const statusTuntas = nAkhir >= kkmVal ? 'TUNTAS' : 'REMEDIAL';

      const existsAlready = Array.from(nilaiDedupeMap.values()).some((ex: any) => {
        const exNisn = String(ex.NISN || '').replace(/^'+/, '').trim();
        const sameStu = ex.SiswaID === studentId || (nisnClean !== '-' && exNisn === nisnClean);
        return sameStu && String(ex.Mapel || '').toLowerCase() === mapel.toLowerCase() && String(ex.Semester || '').toLowerCase() === semester.toLowerCase();
      });

      if (!existsAlready) {
        upsertNilaiRow({
          NilaiID: `NIL-MAP-${studentId}-${semester}-${mapel}`.replace(/\s+/g, '_'),
          SiswaID: studentId,
          NISN: nisnClean !== '-' ? `'${nisnClean}` : '-',
          NamaSiswa: student ? student.name : (g.studentName || `Siswa ${studentId}`),
          Kelas: student ? student.class : '4A',
          Mapel: mapel,
          Guru: g.guru || 'Guru Pengampu',
          Semester: semester,
          TahunAjaran: g.tahunAjaran || '2026/2027',
          TipePenilaian: 'FORMATIF_DAN_SUMATIF',
          SumberNilai: 'Buku Nilai Guru Akademik',
          JudulPenilaian: `Input Nilai Mapel ${mapel} Semester ${semester}`,
          NilaiAngka: nAkhir,
          NilaiFormatif_TP: g.rataFormatif ?? (g.tp1 !== undefined ? `TP1:${g.tp1 ?? '-'} TP2:${g.tp2 ?? '-'}` : ''),
          NilaiUTS_STS: g.sts ?? '',
          NilaiUAS_SAS: g.sas ?? '',
          NilaiAkhir: nAkhir,
          KKM: kkmVal,
          Predikat: predikat,
          CapaianKompetensi: g.ketercapaian || g.deskripsiTinggi || (nAkhir >= kkmVal ? 'Menunjukkan penguasaan kompetensi dengan baik' : 'Memerlukan latihan tambahan'),
          StatusTuntas: statusTuntas,
          Keterangan: 'Nilai Input Formatif & Sumatif Modul Guru Akademik',
          TanggalPenilaian: nowDateStr,
          CreatedAt: new Date().toISOString(),
          UpdatedAt: new Date().toISOString()
        });
      }
    });
  }

  // 2. Nilai Otomatis dari Modul Penugasan Siswa (KBM / Silabus)
  const rawTugasSubmissions = (db.get('hasil_tugas_kbm') as any[]) || (db.get('assignment_submissions') as any[]) || [];
  rawTugasSubmissions.forEach((t: any, idx: number) => {
    const cleanTNisn = String(t.nisn || t.NISN || '').replace(/^'+/, '').trim();
    const student = (students || []).find((s: any) => s.id === t.studentId || s.id === t.SiswaID || (cleanTNisn && String(s.nisn || '').replace(/^'+/, '') === cleanTNisn) || (t.nama && s.name && s.name.toLowerCase() === t.nama.toLowerCase()));
    const sId = t.studentId || t.SiswaID || (student ? student.id : `SIS-${idx + 1}`);
    const nisnVal = cleanTNisn || (student ? String(student.nisn || '').replace(/^'+/, '') : '-');
    const skor = Number(t.NilaiAkhir ?? t.nilai ?? t.score ?? t.Nilai ?? 0);
    const kkmVal = 75;
    const judulTugas = t.JudulTugas || t.judulTugas || t.topik || t.namaTugas || `Penugasan Modul ${t.mapel || t.Mapel || 'KBM'}`;
    const mapel = t.mapel || t.Mapel || 'Mata Pelajaran';
    const predikat = skor >= 90 ? 'A' : skor >= 80 ? 'B' : skor >= 75 ? 'C' : 'D';

    upsertNilaiRow({
      NilaiID: t.PengumpulanID || t.id || t.submissionId || `NIL-TGS-${idx + 1}`,
      SiswaID: sId,
      NISN: nisnVal !== '-' ? `'${nisnVal}` : '-',
      NamaSiswa: student ? student.name : (t.NamaSiswa || t.nama || t.studentName || `Siswa ${sId}`),
      Kelas: student ? student.class : (t.Kelas || t.kelas || '4A'),
      Mapel: mapel,
      Guru: t.guru || 'Guru Pembimbing',
      Semester: t.semester || 'Ganjil',
      TahunAjaran: t.tahunAjaran || '2026/2027',
      TipePenilaian: 'PENUGASAN',
      SumberNilai: 'Modul Penugasan Siswa',
      JudulPenilaian: judulTugas,
      NilaiAngka: skor,
      NilaiFormatif_TP: String(skor),
      NilaiUTS_STS: '',
      NilaiUAS_SAS: '',
      NilaiAkhir: skor,
      KKM: kkmVal,
      Predikat: predikat,
      CapaianKompetensi: t.feedback || (skor >= kkmVal ? 'Tugas terselesaikan dengan tuntas' : 'Perlu perbaikan tugas modul'),
      StatusTuntas: skor >= kkmVal ? 'TUNTAS' : 'REMEDIAL',
      Keterangan: `Nilai Otomatis Penugasan Modul: ${judulTugas}`,
      TanggalPenilaian: t.WaktuKumpul ? String(t.WaktuKumpul).slice(0, 10) : (t.submittedAt ? String(t.submittedAt).slice(0, 10) : nowDateStr),
      CreatedAt: t.createdAt || new Date().toISOString(),
      UpdatedAt: t.updatedAt || new Date().toISOString()
    });
  });

  // 3. Nilai Otomatis dari Ujian Online CBT
  const rawCbtResults = (db.get('cbt_exam_results') as any[]) || (db.get('cbt_hasil_siswa') as any[]) || (db.get('cbt_results') as any[]) || [];
  rawCbtResults.forEach((c: any, idx: number) => {
    const cleanCNisn = String(c.nisn || c.NISN || '').replace(/^'+/, '').trim();
    const student = (students || []).find((s: any) => s.id === c.studentId || s.id === c.SiswaID || (cleanCNisn && String(s.nisn || '').replace(/^'+/, '') === cleanCNisn) || (c.nama && s.name && s.name.toLowerCase() === c.nama.toLowerCase()));
    const sId = c.studentId || c.SiswaID || (student ? student.id : `SIS-${idx + 1}`);
    const nisnVal = cleanCNisn || (student ? String(student.nisn || '').replace(/^'+/, '') : '-');
    const skor = Number(c.nilaiAkhir ?? c.Nilai ?? c.nilai ?? c.score ?? 0);
    const kkmVal = 75;
    const namaUjian = c.NamaUjian || c.namaUjian || c.nama || c.ujianName || `Ujian CBT ${c.mapel || c.Mapel || 'Online'}`;
    const mapel = c.mapel || c.Mapel || namaUjian || 'Mata Pelajaran';
    const predikat = skor >= 90 ? 'A' : skor >= 80 ? 'B' : skor >= 75 ? 'C' : 'D';

    upsertNilaiRow({
      NilaiID: c.HasilUjianID || c.id || c.resultId || `NIL-CBT-${idx + 1}`,
      SiswaID: sId,
      NISN: nisnVal !== '-' ? `'${nisnVal}` : '-',
      NamaSiswa: student ? student.name : (c.NamaSiswa || c.namaSiswa || c.nama || c.studentName || `Siswa ${sId}`),
      Kelas: student ? student.class : (c.Kelas || c.kelas || '4A'),
      Mapel: mapel,
      Guru: c.proktor || c.guru || 'Proktor CBT',
      Semester: c.semester || 'Ganjil',
      TahunAjaran: c.tahunAjaran || '2026/2027',
      TipePenilaian: 'UJIAN_CBT',
      SumberNilai: 'Ujian CBT Online',
      JudulPenilaian: namaUjian,
      NilaiAngka: skor,
      NilaiFormatif_TP: '',
      NilaiUTS_STS: String(skor),
      NilaiUAS_SAS: '',
      NilaiAkhir: skor,
      KKM: kkmVal,
      Predikat: predikat,
      CapaianKompetensi: `Hasil Ujian CBT (Benar: ${c.Benar ?? c.benar ?? '-'}, Salah: ${c.Salah ?? c.salah ?? '-'}, Pelanggaran: ${c.Pelanggaran ?? c.pelanggaran ?? 0})`,
      StatusTuntas: skor >= kkmVal ? 'TUNTAS' : 'REMEDIAL',
      Keterangan: `Nilai Otomatis Hasil Ujian CBT: ${namaUjian}`,
      TanggalPenilaian: c.tanggal || (c.WaktuSelesai ? String(c.WaktuSelesai).slice(0, 10) : nowDateStr),
      CreatedAt: c.CreatedAt || c.createdAt || new Date().toISOString(),
      UpdatedAt: c.UpdatedAt || c.updatedAt || new Date().toISOString()
    });
  });

  dataMap['NILAI'] = Array.from(nilaiDedupeMap.values());

  const rawReports = db.get('academic_reports');
  dataMap['RAPOR'] = rawReports.length > 0 ? rawReports : db.get('rapor');

  const rawPromotions = db.get('academic_promotions');
  const basePromotions = rawPromotions.length > 0 ? rawPromotions : db.get('kenaikan_kelas');
  if (storeStudents && storeStudents.length > 0) {
    const { records: mergedPromotions, addedCount, removedStaleCount } = generateKenaikanKelasFromStudents(storeStudents, currentTP, basePromotions);
    if (addedCount > 0 || removedStaleCount > 0 || mergedPromotions.length !== (basePromotions?.length || 0)) {
      db.set('academic_promotions', mergedPromotions, { skipPush: true });
      db.set('kenaikan_kelas', mergedPromotions, { skipPush: true });
    }
    dataMap['KENAIKAN_KELAS'] = mergedPromotions;
  } else {
    dataMap['KENAIKAN_KELAS'] = basePromotions;
  }
  dataMap['KELULUSAN'] = db.get('academic_graduations');

  // 4. PRESENSI, PERIZINAN & QR CODE
  const rawAbsensi = db.get('absensi');
  const rawAttendances = db.get('attendances');
  const sourceAbsensi = rawAbsensi.length > 0 ? rawAbsensi : rawAttendances;
  
  // Format exact official headers: AbsenID, Tanggal, SiswaID, NISN, NamaSiswa, KelasID, NamaKelas, JamMasuk, JamPulang, Status, Keterangan, Lokasi, Latitude, Longitude, QRCode, PetugasID, CreatedAt, UpdatedAt
  dataMap['ABSENSI'] = (sourceAbsensi || []).map((a: any, idx: number) => {
    const student = (students || []).find((s: any) => s.id === a.studentId || (a.nisn && s.nisn === a.nisn) || (s.name && a.name && s.name.toLowerCase() === a.name.toLowerCase()));
    const timeVal = a.time || a.JamMasuk || a.jamMasuk || a.jam || '07:30';
    const statusVal = a.status || a.Status || 'H';
    let statusFormatted = 'Hadir';
    if (statusVal === 'H' || statusVal === 'Hadir') statusFormatted = 'Hadir';
    else if (statusVal === 'S' || statusVal === 'Sakit') statusFormatted = 'Sakit';
    else if (statusVal === 'I' || statusVal === 'Izin') statusFormatted = 'Izin';
    else if (statusVal === 'A' || statusVal === 'Alpa') statusFormatted = 'Alpa';
    else if (statusVal === 'T' || statusVal === 'Terlambat') statusFormatted = 'Terlambat';

    return {
      AbsenID: a.AbsenID || a.absenId || a.id || `ABS-${Date.now()}-${idx + 1}`,
      Tanggal: a.Tanggal || a.tanggal || a.date || nowDateStr,
      SiswaID: a.SiswaID || a.siswaId || a.studentId || (student ? student.id : `SISWA-${idx + 1}`),
      NISN: formatTextSafe(a.NISN || a.nisn || (student ? student.nisn : '-')),
      NamaSiswa: a.NamaSiswa || a.namaSiswa || a.name || (student ? student.name : 'Siswa'),
      KelasID: a.KelasID || a.kelasId || a.classId || a.class || (student ? student.class : '1A'),
      NamaKelas: a.NamaKelas || a.namaKelas || (a.class ? `Kelas ${a.class}` : (student ? `Kelas ${student.class}` : 'Kelas 1A')),
      JamMasuk: a.JamMasuk || a.jamMasuk || (a.type === 'Pulang' ? '' : timeVal),
      JamPulang: a.JamPulang || a.jamPulang || (a.type === 'Pulang' ? timeVal : ''),
      Status: statusFormatted,
      Keterangan: a.Keterangan || a.keterangan || a.note || a.catatan || (a.method ? `Via ${a.method}` : '-'),
      Lokasi: a.Lokasi || a.lokasi || 'Sekolah / PKBM Tambora',
      Latitude: a.Latitude || a.latitude || '',
      Longitude: a.Longitude || a.longitude || '',
      QRCode: a.QRCode || a.qrCode || (a.nisn ? `QR-${a.nisn}` : (student ? `QR-${student.nisn || student.id}` : '')),
      PetugasID: a.PetugasID || a.petugasId || a.recordedBy || 'Admin / Wali Kelas',
      CreatedAt: a.CreatedAt || a.createdAt || nowIso,
      UpdatedAt: a.UpdatedAt || a.updatedAt || nowIso
    };
  });

  const rawAbsensiGuru = db.get('absensi_guru');
  const rawTeacherAttendances = db.get('teacher_attendances');
  dataMap['ABSENSI_GURU'] = rawAbsensiGuru.length > 0 ? rawAbsensiGuru : rawTeacherAttendances;

  const rawPerizinan = db.get('perizinan_siswa');
  dataMap['PERIZINAN'] = rawPerizinan.length > 0 ? rawPerizinan : db.get('perizinan');

  const rawQrLogs = db.get('recent_qr_scans');
  dataMap['QR_LOG'] = rawQrLogs.length > 0 ? rawQrLogs : db.get('qr_logs');

  // REKAP_PRESENSI (Agregasi Otomatis Kehadiran Bulanan Siswa per Kelas)
  // Headers: RekapID, PeriodeBulan, TahunAjaran, Semester, Kelas, SiswaID, NISN, NamaSiswa, Hadir, Izin, Sakit, Alpa, Terlambat, PersentaseHadir
  const activeTaObj = (dataMap['TAHUN_AJARAN'] || []).find((t: any) => t.Aktif === 'YA' || t.aktif === 'YA' || t.status === 'Aktif' || t.isActive);
  const activeTaStr = String(activeTaObj?.Nama || activeTaObj?.nama || currentSettings?.tahunPelajaran || db.get('active_tahun_ajaran') || '2026/2027');

  const activeSemObj = (dataMap['SEMESTER'] || []).find((s: any) => s.Aktif === 'YA' || s.aktif === 'YA' || s.status === 'Aktif' || s.isActive);
  const activeSemStr = activeSemObj ? normalizeSemesterType(activeSemObj) : String(currentSettings?.semester || currentSettings?.activeSemester || db.get('active_semester') || 'Ganjil');

  const currentMonthYear = nowDateStr.substring(0, 7);

  const rekapMap = new Map<string, {
    siswaId: string;
    nisn: string;
    nama: string;
    kelas: string;
    bulan: string;
    hadir: number;
    izin: number;
    sakit: number;
    alpa: number;
    terlambat: number;
  }>();

  // 4. REKAP_PRESENSI (Berdasarkan log aktual atau rekaman yang tersimpan)
  const absensiRecords = dataMap['ABSENSI'] || [];
  const generatedRekapList: any[] = [];

  if (absensiRecords.length > 0) {
    absensiRecords.forEach((ab: any) => {
      const sId = String(ab.SiswaID || ab.siswaId || '-');
      const tgl = String(ab.Tanggal || nowDateStr);
      const bulan = tgl.length >= 7 ? tgl.substring(0, 7) : currentMonthYear;
      const key = `${sId}_${bulan}`;

      if (!rekapMap.has(key)) {
        rekapMap.set(key, {
          siswaId: sId,
          nisn: formatTextSafe(ab.NISN || ab.nisn),
          nama: ab.NamaSiswa || 'Siswa',
          kelas: ab.KelasID || ab.NamaKelas || '1A',
          bulan: bulan,
          hadir: 0,
          izin: 0,
          sakit: 0,
          alpa: 0,
          terlambat: 0
        });
      }

      const rec = rekapMap.get(key)!;
      const st = String(ab.Status || '').toLowerCase();
      if (st.includes('hadir') || st === 'h') rec.hadir++;
      else if (st.includes('izin') || st === 'i') rec.izin++;
      else if (st.includes('sakit') || st === 's') rec.sakit++;
      else if (st.includes('alpa') || st === 'a') rec.alpa++;
      else if (st.includes('terlambat') || st === 't') rec.terlambat++;
    });

    const savedMonthlyDays = getSavedMonthlyEffectiveDays();
    const studentById = new Map<string, any>();
    (storeStudents || []).forEach((st: any) => {
      if (!st) return;
      if (st.id) studentById.set(String(st.id).trim().toLowerCase(), st);
      if (st.nopdkt) studentById.set(String(st.nopdkt).trim().toLowerCase(), st);
      if (st.nisn) studentById.set(String(st.nisn).trim().toLowerCase(), st);
    });

    rekapMap.forEach((v) => {
      const totalHari = v.hadir + v.izin + v.sakit + v.alpa + v.terlambat;
      const ymMatch = String(v.bulan || '').match(/^(\d{4})-(\d{2})$/);
      const calYear = ymMatch ? parseInt(ymMatch[1], 10) : new Date().getFullYear();
      const monthIdx = ymMatch ? parseInt(ymMatch[2], 10) - 1 : new Date().getMonth();
      const matchedStudent =
        studentById.get(String(v.siswaId || '').trim().toLowerCase()) ||
        studentById.get(String(v.nisn || '').trim().toLowerCase());
      const evalTaStartYear = monthIdx >= 6 ? calYear : calYear - 1;
      const effDays = getEffectiveDaysForMonth(
        monthIdx,
        calYear,
        savedMonthlyDays,
        resolveStudentActiveStartDate(matchedStudent, evalTaStartYear),
        totalHari
      );
      const persentase = calculateSmartPercentage(v.hadir + v.terlambat, v.sakit, v.izin, effDays);
      generatedRekapList.push({
        RekapID: `RKP-${v.bulan.replace('-', '')}-${v.siswaId}`,
        PeriodeBulan: v.bulan,
        TahunAjaran: activeTaStr,
        Semester: activeSemStr,
        Kelas: v.kelas,
        SiswaID: v.siswaId,
        NISN: v.nisn,
        NamaSiswa: v.nama,
        Hadir: v.hadir,
        Izin: v.izin,
        Sakit: v.sakit,
        Alpa: v.alpa,
        Terlambat: v.terlambat,
        PersentaseHadir: `${persentase}%`
      });
    });
  }

  const rawSavedRekap = db.get('rekap_presensi');
  const finalRekapList = generatedRekapList.length > 0 ? generatedRekapList : (Array.isArray(rawSavedRekap) && rawSavedRekap.length > 0 ? rawSavedRekap : []);
  dataMap['REKAP_PRESENSI'] = finalRekapList;
  if (finalRekapList.length > 0) {
    db.set('rekap_presensi', finalRekapList, { skipPush: true });
  }

  // 5. CBT & UJIAN ONLINE (Murni non-dummy)
  const rawBankSoal = db.get('cbt_bank_soal');
  let bankSoalList = (rawBankSoal && rawBankSoal.length > 0) ? rawBankSoal : (db.get('cbt_questions') || []);
  if (!Array.isArray(bankSoalList)) bankSoalList = [];
  
  // Buang paket dummy otomatis dan deduplikasi
  bankSoalList = deduplicateBankSoalPackages(bankSoalList);

  dataMap['BANK_SOAL'] = (bankSoalList || []).map((b: any, idx: number) => {
    const rawK = String(b.Kelas || b.kelas || '4');
    const cleanK = rawK.replace(/[A-Za-z]/g, '').trim() || '4';
    const rawSoalList = Array.isArray(b.soalList) ? b.soalList : [];
    const validSoalList = rawSoalList.filter((s: any) => !isDummyQuestion(s));

    const rawJenis = b.JenisAsesmen || b.jenisAsesmen || b.JenisUjian || b.jenisUjian || '';
    let resolvedJenis = rawJenis;
    if (!resolvedJenis || resolvedJenis === 'Sumatif Tengah Semester (STS)') {
      const bId = String(b.BankSoalID || b.id || '').toUpperCase();
      const bTopik = String(b.Topik || b.topik || '').toLowerCase();
      if (bId.includes('2210') || bId.includes('HARIAN') || bTopik.includes('harian') || b.silabusNo || b.SilabusNo) {
        resolvedJenis = 'Sumatif Harian';
      } else if (bId.includes('SAS')) {
        resolvedJenis = 'Sumatif Akhir Semester (SAS)';
      } else if (bId.includes('PAT') || bId.includes('SAT')) {
        resolvedJenis = 'Penilaian Akhir Tahun (PAT / SAT)';
      } else if (rawJenis) {
        resolvedJenis = rawJenis;
      } else {
        resolvedJenis = 'Sumatif Harian';
      }
    }

    const resolvedDurasi = Number(b.Durasi || b.durasi || b.durasiMenit || b.DurasiMenit) || 60;

    return {
      BankSoalID: b.BankSoalID || b.id || `BNK-${idx + 1}`,
      Mapel: b.Mapel || b.mapel || 'Mata Pelajaran',
      Kelas: cleanK,
      Kurikulum: b.Kurikulum || b.kurikulum || 'Kurikulum Merdeka',
      JenisAsesmen: resolvedJenis,
      Durasi: resolvedDurasi,
      Guru: b.Guru || b.guru || 'Guru Pengampu',
      Topik: b.Topik || b.topik || b.Bab || b.bab || b.SubBab || b.subBab || b.temaModul || '',
      KodeSubTugas: b.KodeSubTugas || b.kodeSubTugas || b.singkatanDanJudul || '',
      SilabusNo: b.SilabusNo !== undefined ? b.SilabusNo : (b.silabusNo !== undefined ? b.silabusNo : (b.no !== undefined ? b.no : '')),
      Bab: b.Bab || b.bab || b.temaModul || '',
      SubBab: b.SubBab || b.subBab || b.topikSubTugas || b.topik || '',
      JumlahSoal: validSoalList.length || (Number(b.JumlahSoal || b.jumlahSoal) || 0),
      TipeSoal: b.TipeSoal || b.tipeSoal || 'Pilihan Ganda',
      Kesulitan: b.Kesulitan || b.kesulitan || 'Sedang (50%)',
      Status: b.Status || b.status || 'Siap Digunakan',
      SoalJSON: JSON.stringify(validSoalList),
      CreatedAt: b.CreatedAt || b.createdAt || b.updatedAt || new Date().toISOString(),
      UpdatedAt: b.UpdatedAt || b.updatedAt || new Date().toISOString()
    };
  });

  const isSchedulesWiped =
    typeof window !== 'undefined' && localStorage.getItem('erp_schedules_manually_wiped') === 'true';
  const rawUjian = db.get('ujian_cbt');
  let ujianList = isSchedulesWiped
    ? []
    : ((Array.isArray(rawUjian) && rawUjian.length > 0) ? rawUjian : (db.get('cbt_exams') || []));
  if (!Array.isArray(ujianList)) {
    ujianList = [];
  }
  // Hapus jadwal dummy 01 Oktober 2026 & yang sudah di-tombstone / duplikat
  ujianList = deduplicateUjianSessions(
    (ujianList || []).filter((u: any) => {
      if (!u || isUjianRowDeleted(u)) return false;
      const t = String(u.Tanggal || u.tgl || u.tanggal || u.tglDisplay || '');
      return !t.includes('10-01') && !t.includes('01 Okt') && !t.includes('2026-10-01');
    })
  );
  dataMap['UJIAN'] = ujianList.map((u: any, idx: number) => {
    const rawK = String(u.Kelas || u.kelas || '4').trim();
    const bankId = u.BankSoalID || u.bankSoalId || '';
    return {
      UjianID: u.UjianID || u.id || `UJN-${idx + 1}`,
      BankSoalID: bankId,
      NamaUjian: u.NamaUjian || u.namaUjian || u.nama || u.mapel || 'Ujian CBT',
      Mapel: u.Mapel || u.mapel || 'Mata Pelajaran',
      Kelas: rawK,
      JenisUjian: u.JenisUjian || u.jenis || u.jenisUjian || 'Sumatif',
      Tanggal: u.Tanggal || u.tgl || u.tanggal || nowDateStr,
      JamMulai: u.JamMulai || u.jamMulai || '07:30',
      JamSelesai: u.JamSelesai || u.jamSelesai || '09:00',
      Durasi: u.Durasi || u.durasi || '90 Menit',
      Peserta: u.Peserta || u.peserta || 0,
      Proktor: u.Proktor || u.proktor || u.pengawas || 'Proktor Sekolah',
      JumlahSoal: u.JumlahSoal || u.jumlahSoal || (u.soal ? String(u.soal) : '20 Soal'),
      AcakSoal: u.AcakSoal !== undefined ? String(u.AcakSoal) : (u.acakSoal ? 'YA' : 'TIDAK'),
      AcakOpsi: u.AcakOpsi !== undefined ? String(u.AcakOpsi) : (u.acakOpsi ? 'YA' : 'TIDAK'),
      TampilkanNilai: u.TampilkanNilai !== undefined ? String(u.TampilkanNilai) : (u.tampilkanNilai ? 'YA' : 'TIDAK'),
      Token: u.Token || u.token || 'CBT999',
      Status: u.Status || u.status || 'Terjadwal',
      NilaiRataRata: u.NilaiRataRata || u.avg || 0,
      CreatedAt: u.CreatedAt || u.createdAt || new Date().toISOString(),
      UpdatedAt: u.UpdatedAt || u.updatedAt || new Date().toISOString()
    };
  });

  const rawTokens = db.get('cbt_token_history');
  let tokenList = isSchedulesWiped
    ? []
    : (Array.isArray(rawTokens) && rawTokens.length > 0 ? rawTokens : (db.get('cbt_tokens') || []));
  tokenList = deduplicateTokens((tokenList || []).filter((t: any) => t && !isTokenRowDeleted(t)));
  if (!isSchedulesWiped && tokenList.length === 0 && ujianList.length > 0) {
    tokenList = (ujianList || []).map((item: any) => ({
      id: `tok-${item.id || item.UjianID}`,
      sesiId: item.id || item.UjianID,
      mapel: item.mapel || item.Mapel,
      kelas: item.kelas || item.Kelas,
      token: item.token || item.Token || 'CBT001',
      status: 'Aktif'
    }));
  }
  dataMap['TOKEN'] = tokenList.map((t: any, idx: number) => ({
    TokenID: t.TokenID || t.id || `TKN-${idx + 1}`,
    UjianID: t.UjianID || t.ujianId || t.sesiId || t.idUjian || '-',
    NamaUjian: t.NamaUjian || t.namaUjian || t.mapel || 'Sesi Ujian Aktif',
    Kelas: t.Kelas || t.kelas || 'Semua Kelas',
    Token: t.Token || t.token || 'CBT001',
    Tanggal: t.Tanggal || t.tanggal || nowDateStr,
    JamMulai: t.JamMulai || t.jamMulai || '07:30',
    JamSelesai: t.JamSelesai || t.jamSelesai || '16:00',
    DurasiMenit: t.DurasiMenit || t.durasi || 90,
    Status: t.Status || t.status || 'Aktif',
    CreatedAt: t.CreatedAt || t.createdAt || new Date().toISOString()
  }));

  // Alias untuk kompatibilitas nama sheet ganda pada spreadsheet pengguna
  dataMap['CBT_UJIAN'] = dataMap['UJIAN'];
  dataMap['CBT_TOKEN'] = dataMap['TOKEN'];
  dataMap['JADWAL_UJIAN'] = dataMap['UJIAN'];

  // SOAL (Ekstraksi butir soal murni non-dummy dari Bank Soal atau tabel soal tersendiri)
  const rawSoal = (db.get('cbt_exam_questions') as any[]) || (db.get('soal') as any[]) || [];
  const soalMap = new Map<string, any>();

  // 1. Ambil dari butir soal bank_soal (hanya butir soal asli non-dummy)
  if (Array.isArray(bankSoalList) && bankSoalList.length > 0) {
    bankSoalList.forEach((bnk: any, bIdx: number) => {
      const bankId = bnk.id || bnk.BankSoalID || `BNK-${bIdx + 1}`;
      let soalList: any[] = [];

      if (Array.isArray(bnk.soalList) && bnk.soalList.length > 0) {
        soalList = bnk.soalList;
      } else if (bnk.SoalJSON && typeof bnk.SoalJSON === 'string') {
        try {
          soalList = JSON.parse(bnk.SoalJSON);
        } catch {
          soalList = [];
        }
      }

      // Buang soal dummy
      soalList = soalList.filter(s => !isDummyQuestion(s));

      soalList.forEach((s: any, sIdx: number) => {
        const nomor = Number(s.id || s.NomorSoal || s.nomor || sIdx + 1);
        const dedupeKey = `${bankId}-${nomor}`;
        const canonicalId = `SOAL-${bankId}-${nomor}`;

        const mapelName = bnk.mapel || bnk.Mapel || s.mapel || s.Mapel || 'Mata Pelajaran';
        const kelasName = String(bnk.kelas || bnk.Kelas || s.kelas || s.Kelas || '4').replace(/[A-Za-z]/g, '').trim() || '4';
        const jenjangName = bnk.jenjang || bnk.Jenjang || s.jenjang || (Number(kelasName) <= 6 ? 'Paket A' : Number(kelasName) <= 9 ? 'Paket B' : 'Paket C');

        soalMap.set(dedupeKey, {
          DetailSoalID: canonicalId,
          UjianID: bnk.ujianId || bankId,
          BankSoalID: bankId,
          MataPelajaran: mapelName,
          Kelas: kelasName,
          Jenjang: jenjangName,
          NomorSoal: nomor,
          Pertanyaan: s.pertanyaan || s.Pertanyaan || s.soal || '-',
          TipeSoal: s.tipe || s.TipeSoal || 'Pilihan Ganda',
          PilihanA: s.opsi?.a || s.a || s.opsiA || s.pilihanA || s.PilihanA || '',
          PilihanB: s.opsi?.b || s.b || s.opsiB || s.pilihanB || s.PilihanB || '',
          PilihanC: s.opsi?.c || s.c || s.opsiC || s.pilihanC || s.PilihanC || '',
          PilihanD: s.opsi?.d || s.d || s.opsiD || s.pilihanD || s.PilihanD || '',
          PilihanE: s.opsi?.e || s.e || s.opsiE || s.pilihanE || s.PilihanE || '',
          KunciJawaban: String(s.kunci || s.kunciJawaban || s.KunciJawaban || 'a').toLowerCase(),
          PembahasanRasional: s.pembahasan || s.Pembahasan || s.PembahasanRasional || '',
          Bobot: Number(s.bobot || s.Bobot || 5),
          CreatedAt: bnk.updatedAt || new Date().toISOString()
        });
      });
    });
  }

  // 2. Gabungkan dengan rawSoal non-dummy HANYA untuk soal mandiri yang paket bank-nya belum terdaftar
  // (Jika bankId sudah terdaftar di bankSoalList, maka bankSoalList adalah otoritas tunggal untuk butir soal paket tersebut)
  const knownBankIds = new Set(
    (bankSoalList || []).map((bnk: any) => String(bnk.id || bnk.BankSoalID || '').trim()).filter(Boolean)
  );

  if (Array.isArray(rawSoal) && rawSoal.length > 0) {
    rawSoal.forEach((s: any, idx: number) => {
      if (isDummyQuestion(s)) return;
      const bankId = String(s.BankSoalID || s.bankSoalId || s.UjianID || s.ujianId || `BNK-${idx + 1}`).trim();
      
      // Proteksi krusial: Jika paket bank soal sudah ada di bankSoalList, jangan pulihkan kembali butir soal yang telah dihapus
      if (knownBankIds.has(bankId)) {
        return;
      }

      const nomor = Number(s.NomorSoal || s.nomor || s.id || idx + 1);
      const dedupeKey = `${bankId}-${nomor}`;
      const canonicalId = `SOAL-${bankId}-${nomor}`;

      const existing = soalMap.get(dedupeKey);
      const mapelName = s.MataPelajaran || s['Mata Pelajaran'] || s.mataPelajaran || s.Mapel || s.mapel || existing?.MataPelajaran || 'Mata Pelajaran';
      const kelasName = String(s.Kelas || s.kelas || existing?.Kelas || '4').replace(/[A-Za-z]/g, '').trim() || '4';
      const jenjangName = s.Jenjang || s.jenjang || existing?.Jenjang || (Number(kelasName) <= 6 ? 'Paket A' : Number(kelasName) <= 9 ? 'Paket B' : 'Paket C');

      soalMap.set(dedupeKey, {
        DetailSoalID: canonicalId,
        UjianID: s.UjianID || s.ujianId || existing?.UjianID || bankId,
        BankSoalID: bankId,
        MataPelajaran: mapelName,
        Kelas: kelasName,
        Jenjang: jenjangName,
        NomorSoal: nomor,
        Pertanyaan: s.Pertanyaan || s.pertanyaan || s.soal || existing?.Pertanyaan || '-',
        TipeSoal: s.TipeSoal || s.tipe || existing?.TipeSoal || 'Pilihan Ganda',
        PilihanA: s.PilihanA || s.opsiA || s.opsi?.a || s.a || existing?.PilihanA || '',
        PilihanB: s.PilihanB || s.opsiB || s.opsi?.b || s.b || existing?.PilihanB || '',
        PilihanC: s.PilihanC || s.opsiC || s.opsi?.c || s.c || existing?.PilihanC || '',
        PilihanD: s.PilihanD || s.opsiD || s.opsi?.d || s.d || existing?.PilihanD || '',
        PilihanE: s.PilihanE || s.opsiE || s.opsi?.e || s.e || existing?.PilihanE || '',
        KunciJawaban: String(s.KunciJawaban || s.kunci || s.kunciJawaban || existing?.KunciJawaban || 'a').toLowerCase(),
        PembahasanRasional: s.PembahasanRasional || s.Pembahasan || s.pembahasan || existing?.PembahasanRasional || '',
        Bobot: Number(s.Bobot || s.bobot || existing?.Bobot || 5),
        CreatedAt: s.CreatedAt || s.createdAt || new Date().toISOString()
      });
    });
  }

  const finalSoalList = Array.from(soalMap.values());
  dataMap['SOAL'] = finalSoalList;

  // Pastikan cbt_exam_questions & soal di local DB juga terisi rapi
  if (finalSoalList.length > 0 && (!rawSoal || rawSoal.length === 0)) {
    db.set('cbt_exam_questions', finalSoalList, { skipPush: true });
    db.set('soal', finalSoalList, { skipPush: true });
  }

  const rawJawaban = db.get('cbt_answers');
  dataMap['JAWABAN'] = rawJawaban && rawJawaban.length > 0 ? rawJawaban : db.get('jawaban_ujian');

  const rawHasil = db.get('cbt_exam_results');
  const rawCbtSyncResults = db.get('cbt_results');
  const baseHasilList = (Array.isArray(rawHasil) && rawHasil.length > 0 ? rawHasil : (Array.isArray(rawCbtSyncResults) ? rawCbtSyncResults : [])) as any[];
  // Pastikan hasil penugasan, simulasi, dan baris kosong TIDAK diekspor ke sheet HASIL_UJIAN peserta
  const hasilMap = new Map<string, any>();
  baseHasilList.forEach((h: any, idx: number) => {
    if (!h || typeof h !== 'object') return;
    const uIdRaw = String(h.UjianID || h.idUjian || h.ujianId || h.examId || h.idJadwal || '').trim();
    const idHRaw = String(h.HasilUjianID || h.idHasil || h.id || '').trim();
    const nameRaw = String(h.NamaUjian || h.namaUjian || h.mapel || h.Mapel || '').trim();
    const nameLower = nameRaw.toLowerCase();
    const uIdUpper = uIdRaw.toUpperCase();
    const idHUpper = idHRaw.toUpperCase();
    if (
      h.isTugas ||
      h.isPenugasan ||
      h.type === 'PENUGASAN' ||
      h.isSimulation ||
      uIdUpper.startsWith('TGS') ||
      uIdUpper.startsWith('PST') ||
      uIdUpper.startsWith('SIM-') ||
      idHUpper.includes('TGS') ||
      idHUpper.includes('PST') ||
      idHUpper.includes('SUB-') ||
      idHUpper.startsWith('SIM-') ||
      nameLower.startsWith('tugas ') ||
      nameLower.includes('penugasan')
    ) {
      return;
    }

    const cleanNisn = String(h.NISN || h.nisn || h.username || '').replace(/^'+/, '').trim();
    const rawSiswaId = String(h.SiswaID || h.siswaId || h.studentId || '').replace(/^SIS_/, '').trim();
    const safeSiswaId = rawSiswaId && !rawSiswaId.toUpperCase().startsWith('HSL-') ? rawSiswaId : (cleanNisn || '-');
    const namaSiswa = String(h.NamaSiswa || h.namaSiswa || h.studentName || h.nama || h.name || '').trim();
    if (!cleanNisn && !namaSiswa && !uIdRaw) return;

    const benar = Number(h.Benar ?? h.benar ?? h.jmlBenar ?? 0) || 0;
    const salah = Number(h.Salah ?? h.salah ?? h.jmlSalah ?? 0) || 0;
    const totalSoal = Number(h.TotalSoal ?? h.totalSoal ?? 0) || (benar + salah);
    const kosong = Number(h.Kosong ?? h.kosong ?? h.jmlKosong ?? Math.max(0, totalSoal - (benar + salah))) || 0;
    const nilai = Number(h.Nilai ?? h.nilaiAkhir ?? h.NilaiAkhir ?? h.nilai ?? h.score ?? 0) || 0;
    const predikat = String(h.Predikat || h.predikat || (nilai >= 90 ? 'A' : nilai >= 80 ? 'B' : nilai >= 70 ? 'C' : 'D')).trim();
    const waktuSelesai = String(h.WaktuSelesai || h.waktuSelesai || h.submittedAt || h.CreatedAt || h.createdAt || new Date().toISOString()).trim();
    const createdAt = String(h.CreatedAt || h.createdAt || waktuSelesai).trim();
    const safeUjianId = uIdRaw || '-';
    const safeIdJadwal = String(h.IdJadwal || h.idJadwal || safeUjianId).trim() || '-';

    let jawabanStr = typeof h.JawabanDetailJSON === 'string'
      ? h.JawabanDetailJSON
      : JSON.stringify(h.jawabanDetail || []);
    if (jawabanStr.length > 40000) {
      try {
        const parsed = JSON.parse(jawabanStr);
        if (Array.isArray(parsed)) {
          jawabanStr = JSON.stringify(parsed.map((item: any, i: number) => ({
            no: item?.no ?? item?.nomorSoal ?? i + 1,
            jawabanSiswa: item?.jawabanSiswa ?? item?.jawaban ?? '',
            kunci: item?.kunci ?? item?.kunciJawaban ?? '',
            isCorrect: Boolean(item?.isCorrect),
            bobot: Number(item?.bobot ?? 1) || 1
          })));
        }
      } catch {}
    }

    const rowObj = {
      HasilUjianID: idHRaw || `HSL-${Date.now()}-${idx + 1}`,
      UjianID: safeUjianId,
      NamaUjian: nameRaw || 'Ujian CBT',
      SiswaID: safeSiswaId,
      NISN: cleanNisn ? formatTextSafe(cleanNisn) : '-',
      NamaSiswa: namaSiswa || 'Siswa',
      Kelas: String(h.Kelas || h.kelas || h.class || '-').trim(),
      Benar: benar,
      Salah: salah,
      TotalSoal: totalSoal,
      Nilai: nilai,
      Ranking: Number(h.Ranking || h.ranking || h.rank || 1) || 1,
      StatusTuntas: String(h.StatusTuntas || h.statusTuntas || h.status || h.Status || (nilai >= 75 ? 'TUNTAS' : 'REMEDIAL')).trim(),
      WaktuSelesai: waktuSelesai,
      CreatedAt: createdAt,
      NilaiMentah: Number(h.NilaiMentah ?? h.nilaiMentah ?? nilai) || 0,
      Pelanggaran: Number(h.Pelanggaran ?? h.pelanggaran ?? 0) || 0,
      Durasi: String(h.Durasi || h.durasi || '30 Menit').trim(),
      IdJadwal: safeIdJadwal,
      JawabanDetailJSON: jawabanStr.slice(0, 48000),
      Kosong: kosong,
      Predikat: predikat,
      Penalti: Number(h.Penalti ?? h.penalti ?? 0) || 0
    };

    const studentKey = (cleanNisn && cleanNisn !== '-')
      ? cleanNisn.toLowerCase()
      : (safeSiswaId && safeSiswaId !== '-' ? safeSiswaId.toLowerCase() : rowObj.NamaSiswa.toLowerCase());
    const examKey = safeUjianId !== '-' ? safeUjianId.toLowerCase() : `nama:${rowObj.NamaUjian.toLowerCase()}`;
    const dedupeKey = `${examKey}::${studentKey}`;

    const prev = hasilMap.get(dedupeKey);
    if (!prev) {
      hasilMap.set(dedupeKey, rowObj);
    } else {
      const prevTime = Date.parse(prev.WaktuSelesai || prev.CreatedAt || '') || 0;
      const currTime = Date.parse(rowObj.WaktuSelesai || rowObj.CreatedAt || '') || 0;
      if (currTime >= prevTime) {
        hasilMap.set(dedupeKey, {
          ...prev,
          ...rowObj,
          HasilUjianID: prev.HasilUjianID || rowObj.HasilUjianID,
          JawabanDetailJSON: rowObj.JawabanDetailJSON && rowObj.JawabanDetailJSON !== '[]' ? rowObj.JawabanDetailJSON : prev.JawabanDetailJSON
        });
      }
    }
  });

  const cleanHasilList = Array.from(hasilMap.values());
  const groupedHasil = new Map<string, any[]>();
  cleanHasilList.forEach((row) => {
    const gk = row.UjianID !== '-' ? row.UjianID.toLowerCase() : row.NamaUjian.toLowerCase();
    const grp = groupedHasil.get(gk) || [];
    grp.push(row);
    groupedHasil.set(gk, grp);
  });
  groupedHasil.forEach((grp) => {
    grp.sort((a, b) => (Number(b.Nilai) || 0) - (Number(a.Nilai) || 0));
    grp.forEach((row, rIdx) => {
      row.Ranking = rIdx + 1;
    });
  });
  dataMap['HASIL_UJIAN'] = cleanHasilList;

  const rawDraft = db.get('exam_drafts');
  const baseDraftList = (Array.isArray(rawDraft) && rawDraft.length > 0 ? rawDraft : (db.get('cbt_draft_answers') || [])) as any[];
  const draftMap = new Map<string, any>();
  baseDraftList.forEach((d: any, idx: number) => {
    const cleanNisn = String(d.NISN || d.nisn || d.SiswaID || d.siswaId || '').replace(/^'+/, '').trim();
    const ujianId = String(d.UjianID || d.ujianId || d.TugasID || d.tugasId || '-').trim();
    const statusUpper = String(d.Status || d.status || '').trim().toUpperCase();
    if (statusUpper === 'SELESAI' || statusUpper === 'SUBMITTED') return;
    const jawabanJson = typeof d.JawabanJSON === 'string' && d.JawabanJSON
      ? d.JawabanJSON
      : JSON.stringify({
          targetId: ujianId,
          tugasId: d.TugasID || d.tugasId,
          currentIndex: d.CurrentIndex ?? d.currentIndex ?? 0,
          status: d.Status || d.status || 'SEDANG_DIKERJAKAN',
          answers: d.AnswersJSON || d.answers || {}
        });
    draftMap.set(`${ujianId}::${cleanNisn || idx}`, {
      DraftID: d.DraftID || d.draftId || `DFT-${ujianId}-${cleanNisn || idx + 1}`,
      UjianID: ujianId,
      SiswaID: d.SiswaID || d.siswaId || cleanNisn || '-',
      NISN: cleanNisn ? formatTextSafe(cleanNisn) : '-',
      Username: d.Username || d.username || d.NamaSiswa || d.namaSiswa || cleanNisn || 'Siswa',
      JawabanJSON: jawabanJson,
      SisaWaktu: Number(d.SisaWaktu ?? d.sisaWaktu ?? 0) || 0,
      LastSync: d.LastSync || d.lastSync || d.UpdatedAt || new Date().toISOString(),
      Timestamp: d.Timestamp || d.timestamp || d.UpdatedAt || new Date().toISOString()
    });
  });
  dataMap['DRAFT_JAWABAN'] = Array.from(draftMap.values());

  const rawLog = db.get('exam_logs');
  const baseLogList = (Array.isArray(rawLog) && rawLog.length > 0 ? rawLog : (db.get('cbt_proktor_logs') || [])) as any[];
  const logMap = new Map<string, any>();
  baseLogList.forEach((l: any, idx: number) => {
    const cleanNisn = String(l.NISN || l.nisn || '').replace(/^'+/, '').trim();
    const uId = String(l.UjianID || l.ujianId || l.idUjian || '-').trim();
    const status = String(l.Status || l.status || 'SELESAI').trim().toUpperCase();
    const dedupeKey = status === 'SELESAI'
      ? `${uId.toLowerCase()}::${(cleanNisn || l.NamaSiswa || '').toLowerCase()}::SELESAI`
      : `${uId.toLowerCase()}::${(cleanNisn || idx)}::${status}::${l.LogUjianID || idx}`;
    logMap.set(dedupeKey, {
      LogUjianID: l.LogUjianID || l.id || `LOG-CBT-${uId}-${cleanNisn || idx + 1}`,
      UjianID: uId,
      SiswaID: l.SiswaID || l.siswaId || cleanNisn || '-',
      NISN: cleanNisn ? formatTextSafe(cleanNisn) : '-',
      NamaSiswa: l.NamaSiswa || l.namaSiswa || 'Siswa',
      Jenjang: l.Jenjang || l.jenjang || 'SMA',
      Kelas: l.Kelas || l.kelas || '-',
      Waktu: l.Waktu || l.waktu || new Date().toISOString(),
      Aktivitas: l.Aktivitas || l.aktivitas || 'Selesai Ujian CBT',
      Pelanggaran: Number(l.Pelanggaran ?? l.pelanggaran ?? 0) || 0,
      Token: l.Token || l.token || '-',
      IPAddress: l.IPAddress || l.ipAddress || '127.0.0.1',
      Status: status,
      DeviceInfo: l.DeviceInfo || l.deviceInfo || 'Portal Siswa CBT',
      Browser: l.Browser || l.browser || 'Web',
      Keterangan: l.Keterangan || l.keterangan || ''
    });
  });
  dataMap['LOG_UJIAN'] = Array.from(logMap.values());
  dataMap['ANALISIS_SOAL'] = db.get('cbt_analysis');

  // CBT Rapor Pendidikan (Asesmen Nasional, Mutu & Dimensi Kemdikbud)
  const rawRaporPendidikan = db.get('rapor_pendidikan_list') || [];
  dataMap['RAPOR_PENDIDIKAN'] = (Array.isArray(rawRaporPendidikan) ? rawRaporPendidikan : []).map((d: any, idx: number) => ({
    DimensiID: d.id || `DIM-${idx + 1}`,
    Tahun: d.tahun || '2026/2027',
    Kode: d.kode || 'A.1',
    NamaDimensi: d.nama || 'Dimensi Mutu',
    Skor: Number(d.skor) || 0,
    Delta: Number(d.delta) || 0,
    Kategori: d.kategori || 'Cakap',
    Warna: d.color || 'emerald',
    Deskripsi: d.deskripsi || '',
    RataNasional: Number(d.nasionalAvg) || 0,
    RataKabupaten: Number(d.kabupatenAvg) || 0,
    IndikatorJSON: JSON.stringify(d.indikatorList || []),
    RekomendasiBenahi: d.rekomendasiBenahi || '',
    UpdatedAt: new Date().toISOString()
  }));

  // 6. SPMB & PENDAFTARAN
  dataMap['PENDAFTAR'] = db.get('spmb_applicants');
  dataMap['BERKAS'] = db.get('spmb_files');
  dataMap['SELEKSI'] = db.get('spmb_selections');
  dataMap['DAFTAR_ULANG'] = db.get('spmb_re_registrations');
  dataMap['SPMB_PENDAFTAR'] = db.get('spmb_pendaftar');
  dataMap['SPMB_VERIFIKASI'] = db.get('spmb_verifikasi');
  dataMap['SPMB_SELEKSI'] = db.get('spmb_seleksi');
  dataMap['SPMB_PENGUMUMAN'] = db.get('spmb_pengumuman');
  dataMap['SPMB_DAFTAR_ULANG'] = db.get('spmb_daftar_ulang');

  // 7. KEUANGAN, TAGIHAN & KAS
  const dbKeuanganBiaya = db.get('keuangan_biaya');
  const dbSheetBiaya = db.get('BIAYA');
  const dbBiaya = db.get('tarif');
  const rawBiaya = dbKeuanganBiaya.length > 0 ? dbKeuanganBiaya : (dbSheetBiaya.length > 0 ? dbSheetBiaya : (dbBiaya.length > 0 ? dbBiaya : []));
  dataMap['BIAYA'] = rawBiaya.map((b: any, i: number) => formatBiayaForSheet(b, i));
  const dbKeuanganTagihan = db.get('keuangan_tagihan') || [];
  const dbSheetTagihan = db.get('TAGIHAN') || [];
  const rawTagihan = dbKeuanganTagihan.length > 0 ? dbKeuanganTagihan : dbSheetTagihan;
  dataMap['TAGIHAN'] = rawTagihan.map((t: any, i: number) => formatTagihanForSheet(t, i));

  const dbKeuanganBayar = db.get('keuangan_pembayaran') || [];
  const dbSheetBayar = db.get('PEMBAYARAN') || [];
  const dbInvoices = db.get('keuangan_invoices') || [];
  const rawBayar = dbKeuanganBayar.length > 0 ? dbKeuanganBayar : (dbSheetBayar.length > 0 ? dbSheetBayar : dbInvoices);
  dataMap['PEMBAYARAN'] = rawBayar.map((p: any, i: number) => formatPembayaranForSheet(p, i));

  const dbKeuanganTab = db.get('keuangan_tabungan') || [];
  const dbSheetTab = db.get('TABUNGAN') || [];
  const rawTab = dbKeuanganTab.length > 0 ? dbKeuanganTab : dbSheetTab;
  dataMap['TABUNGAN'] = rawTab.map((tb: any, i: number) => formatTabunganForSheet(tb, i));

  const dbKas = db.get('KAS') || [];
  const rawKas = dbKas.length > 0 ? dbKas : (db.get('keuangan_kas') || []);
  dataMap['KAS'] = rawKas.map((k: any, idx: number) => {
    const jenis = String(k.Jenis || k.jenis || 'MASUK').toUpperCase().includes('KELUAR') ? 'KELUAR' : 'MASUK';
    const rawNom = parseNumeric(k.Nominal ?? k.nominal ?? 0);
    const masukVal = parseNumeric(k.Masuk ?? k.Debit ?? k.debit ?? (jenis === 'MASUK' ? rawNom : 0));
    const keluarVal = parseNumeric(k.Keluar ?? k.Kredit ?? k.kredit ?? (jenis === 'KELUAR' ? rawNom : 0));
    const nom = rawNom > 0 ? rawNom : (jenis === 'MASUK' ? masukVal : keluarVal);
    return {
      KasID: k.KasID || k.id || `KAS_${idx + 1}`,
      Tanggal: k.Tanggal || k.tanggal || new Date().toISOString().slice(0, 10),
      Kategori: k.Kategori || k.kategori || 'Operasional',
      Jenis: jenis,
      Masuk: jenis === 'MASUK' ? (masukVal > 0 ? masukVal : nom) : 0,
      Keluar: jenis === 'KELUAR' ? (keluarVal > 0 ? keluarVal : nom) : 0,
      Nominal: nom,
      Keterangan: k.Keterangan || k.keterangan || '',
      Petugas: k.Petugas || k.petugas || 'Bendahara',
      Referensi: k.Referensi || k.referensi || '-',
      Status: k.Status || k.status || 'VERIFIKASI',
      CreatedAt: k.CreatedAt || k.createdAt || new Date().toISOString(),
      UpdatedAt: k.UpdatedAt || k.updatedAt || new Date().toISOString()
    };
  });

  const dbInvoicesRaw = db.get('keuangan_invoices') || [];
  const rawInvoices = dbInvoicesRaw.length > 0 ? dbInvoicesRaw : rawBayar;
  dataMap['INVOICE'] = rawInvoices.map((inv: any, idx: number) => ({
    InvoiceID: inv.InvoiceID || inv.invoiceId || inv.id || `INV_${idx + 1}`,
    PembayaranID: inv.PembayaranID || inv.pembayaranId || inv.id || `BAY_${idx + 1}`,
    TagihanID: inv.TagihanID || inv.tagihanId || (inv.tagihanIds && inv.tagihanIds[0]) || '',
    SiswaID: inv.SiswaID || inv.siswaId || '',
    NamaSiswa: inv.NamaSiswa || inv.namaSiswa || '',
    Kelas: inv.Kelas || inv.namaKelas || inv.kelasId || '',
    Tanggal: inv.Tanggal || inv.tanggal || inv.tglBayar || new Date().toISOString().slice(0, 10),
    MetodePembayaran: inv.MetodePembayaran || inv.metodePembayaran || inv.metode || 'CASH',
    Total: parseNumeric(inv.Total ?? inv.total ?? inv.nominal ?? inv.jumlah ?? 0),
    Status: inv.Status || inv.status || 'PAID',
    Catatan: inv.Catatan || inv.catatan || inv.keterangan || ''
  }));

  dataMap['PENGELUARAN'] = db.get('keuangan_pengeluaran') || [];
  dataMap['JURNAL_UMUM'] = db.get('keuangan_jurnal') || [];

  // 8. BK (BIMBINGAN KONSELING)
  dataMap['BIMBINGAN'] = db.get('bk_counselings');
  dataMap['PELANGGARAN'] = db.get('bk_violations');

  // 9. PERPUSTAKAAN
  const perpusBuku = db.get('perpus_buku');
  dataMap['BUKU'] = perpusBuku.length > 0 ? perpusBuku : db.get('library_books');
  const perpusPinjam = db.get('perpus_pinjam');
  dataMap['PEMINJAMAN'] = perpusPinjam.length > 0 ? perpusPinjam : db.get('library_borrowings');
  dataMap['DENDA'] = db.get('library_fines');

  // 10. SARPRAS & INVENTARIS
  dataMap['BARANG'] = db.get('sarpras_items');
  dataMap['PEMELIHARAAN'] = db.get('sarpras_maintenance');
  dataMap['PEMINJAMAN_BARANG'] = db.get('sarpras_borrowings');

  // 11. ARSIP & DOKUMEN
  dataMap['FILE'] = db.get('archived_files');
  dataMap['ARSIP'] = db.get('archived_documents');

  const rawUnifiedBerkasRows = buildUnifiedBerkasSiswaRowsFromStudents(
    students || [],
    db.get('berkas_siswa') || [],
    'Admin'
  );
  db.set('berkas_siswa', rawUnifiedBerkasRows, { skipPush: true });
  dataMap['BERKAS_SISWA'] = rawUnifiedBerkasRows.map((row) => ({
    ...row,
    NoPDKT: formatTextSafe(row.NoPDKT),
    NISN: formatTextSafe(row.NISN)
  }));

  const raporBerkasMap = new Map<string, any>();
  const savedRaporBerkasRows = db.get('berkas_rapor') || [];
  if (Array.isArray(savedRaporBerkasRows)) {
    savedRaporBerkasRows.forEach((row: any) => {
      const brid = String(row.BerkasRaporID || row.berkasRaporId || row.id || '').trim();
      const url = String(row.FileUrl || row.fileUrl || row.url || '').trim();
      if (!url) return;
      const dedupeKey = brid || `${String(row.NoPDKT || row.noPdkt || '')}__${String(row.Kelas || '')}__${String(row.Semester || '')}__${url}`;
      raporBerkasMap.set(dedupeKey, {
        BerkasRaporID: brid || dedupeKey,
        NoPDKT: formatTextSafe(row.NoPDKT || row.noPdkt || ''),
        NISN: formatTextSafe(row.NISN || row.nisn || ''),
        NamaSiswa: row.NamaSiswa || row.namaSiswa || '',
        Kelas: row.Kelas || row.kelas || '',
        TahunPelajaran: row.TahunPelajaran || row.tahunPelajaran || activeTaStr || '2026/2027',
        Semester: row.Semester || row.semester || activeSemStr || 'Ganjil',
        JenisRapor: row.JenisRapor || row.jenisRapor || 'SAS / Akhir Semester',
        NamaDokumen: row.NamaDokumen || row.namaDokumen || row.name || 'Buku Rapor',
        FileUrl: url,
        TipeFile: row.TipeFile || row.fileType || 'application/pdf',
        Catatan: row.Catatan || row.catatan || '',
        TanggalUpload: row.TanggalUpload || row.uploadDate || new Date().toLocaleDateString('id-ID'),
        DiunggahOleh: row.DiunggahOleh || row.uploadedBy || 'Admin',
        CreatedAt: row.CreatedAt || row.createdAt || new Date().toISOString(),
        UpdatedAt: row.UpdatedAt || row.updatedAt || new Date().toISOString()
      });
    });
  }
  dataMap['BERKAS_RAPOR'] = Array.from(raporBerkasMap.values());

  // 12. DASHBOARD, BACKUP & KOMUNITAS
  dataMap['DASHBOARD_CACHE'] = db.get('dashboard_cache');
  dataMap['BACKUP'] = db.get('backup_logs');
  dataMap['SUARA_KOMUNITAS'] = db.get('suara_komunitas');

  // 13. ALUMNI
  dataMap['ALUMNI'] = db.get('alumni');

  // 14. FORM BUILDER, CMS & VALIDASI DAPODIK
  dataMap['FORM_FIELDS'] = db.get('form_fields');

  const rawWebCfg = db.get('web_config');
  const webCfgObj = (Array.isArray(rawWebCfg) && rawWebCfg[0]) ? rawWebCfg[0] : (rawWebCfg && typeof rawWebCfg === 'object' && !Array.isArray(rawWebCfg) ? rawWebCfg : {});
  dataMap['WEB_CONFIG'] = [{
    appName: profileSettings.appName || webCfgObj.appName || '',
    subJudulNavbar: profileSettings.subJudulNavbar || webCfgObj.subJudulNavbar || '',
    judulSidebar: profileSettings.judulSidebar || webCfgObj.judulSidebar || '',
    logoUrl: profileSettings.schoolLogoUrl || webCfgObj.logoUrl || '',
    heroImageUrl: webCfgObj.heroImageUrl || '',
    teksHero: webCfgObj.heroHeadline || webCfgObj.teksHero || '',
    heroBaris1: webCfgObj.heroHeadline || webCfgObj.heroBaris1 || '',
    heroBaris2: webCfgObj.heroBaris2 || '',
    heroSubteks: webCfgObj.heroSubheadline || webCfgObj.heroSubteks || '',
    footerJudul: webCfgObj.footerJudul || profileSettings.schoolName || '',
    footerAlamat: webCfgObj.footerAlamat || profileSettings.schoolAddress || '',
    footerTelepon: webCfgObj.footerTelepon || profileSettings.schoolPhone || '',
    footerEmail: webCfgObj.footerEmail || profileSettings.schoolEmail || '',
    footerHakCipta: webCfgObj.footerHakCipta || '',
    linkFb: webCfgObj.facebookUrl || webCfgObj.linkFb || '',
    linkIg: webCfgObj.instagramUrl || webCfgObj.linkIg || '',
    linkYt: webCfgObj.youtubeUrl || webCfgObj.linkYt || '',
    linkTg: webCfgObj.linkTg || '',
    pendaftaranStatus: webCfgObj.pendaftaranStatus || '',
    runningText: webCfgObj.runningText || '',
    alur1_judul: webCfgObj.alur1_judul || '',
    alur1_desc: webCfgObj.alur1_desc || '',
    alur2_judul: webCfgObj.alur2_judul || '',
    alur2_desc: webCfgObj.alur2_desc || '',
    alur3_judul: webCfgObj.alur3_judul || '',
    alur3_desc: webCfgObj.alur3_desc || '',
    alur4_judul: webCfgObj.alur4_judul || '',
    alur4_desc: webCfgObj.alur4_desc || '',
    visi: webCfgObj.visiSekolah || webCfgObj.visi || '',
    misi: webCfgObj.misiSekolah || webCfgObj.misi || ''
  }];
  
  const savedDapodik = db.get('dapodik_validations');
  if (savedDapodik && savedDapodik.length > 0) {
    dataMap['DAPODIK_VALIDASI'] = savedDapodik;
  } else {
    dataMap['DAPODIK_VALIDASI'] = generateDapodikValidasiRows(students, profileSettings.academicYear || '2026/2027');
  }

  // 15. TUGAS, PRESTASI, SURAT, YATIM, EKSKUL, WA & MADING
  const savedTugas = db.get('tugas_kbm') || db.get('assignments') || [];
  dataMap['TUGAS'] = (Array.isArray(savedTugas) ? savedTugas : []).map((t: any, idx: number) => ({
    TugasID: formatTextSafe(t.TugasID || t.id || `TGS-${String(idx + 1).padStart(5, '0')}`),
    Judul: t.Judul || t.judul || 'Tugas KBM',
    Mapel: t.Mapel || t.mapel || 'Umum',
    Kelas: t.Kelas || t.kelas || '4A',
    Guru: t.Guru || t.guru || teachers[0]?.name || 'Tim Guru',
    Tenggat: formatTextSafe(t.Tenggat || t.tenggat || new Date().toISOString().slice(0, 10)),
    Kategori: t.Kategori || t.kategori || 'Kuis Pilihan Ganda (Auto-Grading)',
    Petunjuk: t.Petunjuk || t.deskripsi || '',
    Kumpul: Number(t.Kumpul || t.kumpul || 0),
    TotalSiswa: Number(t.TotalSiswa || t.totalSiswa || 0),
    Status: t.Status || t.status || 'Aktif Mengumpulkan',
    NilaiRataRata: Number(t.NilaiRataRata || t.avg || 0),
    CreatedAt: formatTextSafe(t.CreatedAt || t.createdAt || new Date().toISOString().slice(0, 10)),
    UpdatedAt: formatTextSafe(t.UpdatedAt || t.updatedAt || new Date().toISOString().slice(0, 10))
  }));

  const savedSubs = db.get('hasil_tugas_kbm') || db.get('assignment_submissions') || [];
  dataMap['PENGUMPULAN_TUGAS'] = (Array.isArray(savedSubs) ? savedSubs : []).map((p: any, idx: number) => {
    const parentTask = (Array.isArray(savedTugas) ? savedTugas : []).find((t: any) => (t.id || t.TugasID) === (p.tugasId || p.TugasID));
    return {
      PengumpulanID: formatTextSafe(p.PengumpulanID || p.id || `PST-${p.tugasId || p.TugasID || 'TGS'}-${p.studentId || p.SiswaID || idx + 1}`),
      TugasID: formatTextSafe(p.TugasID || p.tugasId || ''),
      JudulTugas: p.JudulTugas || p.judulTugas || parentTask?.judul || parentTask?.Judul || 'Tugas Siswa',
      SiswaID: formatTextSafe(p.SiswaID || p.studentId || ''),
      NISN: formatTextSafe(p.NISN || p.nisn || '-'),
      NamaSiswa: p.NamaSiswa || p.studentName || p.name || 'Siswa',
      Kelas: p.Kelas || p.kelas || '',
      Status: p.Status || p.status || 'Belum Mengumpulkan',
      Nilai: p.Nilai !== undefined && p.Nilai !== '' && p.Nilai !== null ? Number(p.Nilai) : (p.nilai !== undefined && p.nilai !== '' && p.nilai !== null ? Number(p.nilai) : ''),
      CatatanGuru: p.CatatanGuru || p.catatanGuru || '',
      FileUrl: p.FileUrl || p.fileUrl || '',
      WaktuKumpul: formatTextSafe(p.WaktuKumpul || p.submittedAt || ''),
      CreatedAt: formatTextSafe(p.CreatedAt || p.createdAt || new Date().toISOString().slice(0, 10))
    };
  });

  dataMap['PRESTASI_SISWA'] = db.get('student_achievements');
  dataMap['SURAT_MASUK'] = db.get('letters_incoming');
  dataMap['SURAT_KELUAR'] = db.get('letters_outgoing');
  dataMap['EKSKUL'] = db.get('ekskul_list');
  dataMap['EKSKUL_ANGGOTA'] = db.get('ekskul_members');
  dataMap['WA_LOG'] = db.get('wa_messages');
  const rawMading = db.get('mading_articles') || [];
  const rawBerita = db.get('berita') || db.get('web_news') || [];
  const combinedMading = rawMading.length > 0 ? rawMading : rawBerita;
  dataMap['MADING_BERITA'] = (Array.isArray(combinedMading) ? combinedMading : []).map((m: any, idx: number) => ({
    id: formatTextSafe(m.id || m.BeritaID || `BRT-${String(idx + 1).padStart(4, '0')}`),
    judul: m.judul || m.Judul || 'Informasi Rombel',
    kategori: m.kategori || m.Kategori || 'Pengumuman',
    ringkasan: m.ringkasan || m.Ringkasan || '',
    isi: m.isi || m.konten || m.Isi || '',
    penulis: m.penulis || m.Penulis || 'Admin Rombel',
    tanggal: formatTextSafe(m.tanggal || m.Tanggal || new Date().toISOString().slice(0, 10)),
    status: m.status || m.Status || 'Published',
    views: Number(m.views || m.Views || 0),
    likes: Number(m.likes || m.Likes || 0),
    pin: Boolean(m.pin || m.isPinned || false)
  }));

  const savedYatim = db.get('yatim_piatu');
  if (savedYatim.length > 0) {
    dataMap['YATIM_PIATU'] = savedYatim.map((y: any, idx: number) => ({
      ...y,
      YatimID: formatTextSafe(y.YatimID || y.yatimId || `YTM-${idx + 1}`),
      NoPDKT: formatTextSafe(y.NoPDKT || y.noPdkt || y.nis || y.id),
      NISN: formatTextSafe(y.NISN || y.nisn),
      NoHPWali: formatTextSafe(y.NoHPWali || y.noHpWali || y.noHp)
    }));
  } else {
    dataMap['YATIM_PIATU'] = students
      .filter((s: any) => {
        const st = String(s.status || '').toUpperCase().trim();
        if (
          st === 'TIDAK AKTIF' ||
          st === 'NONAKTIF' ||
          st === 'NON-AKTIF' ||
          st.includes('TIDAK') ||
          st.includes('NON') ||
          st.includes('LULUS') ||
          st.includes('PINDAH') ||
          st.includes('KELUAR') ||
          st.includes('MUTASI')
        ) {
          return false;
        }
        return s.statusYatim && s.statusYatim !== 'Lengkap';
      })
      .map((s: any, idx: number) => ({
        YatimID: `YTM-${s.id || idx + 1}`,
        NoPDKT: formatTextSafe(s.nis || s.id),
        NISN: formatTextSafe(s.nisn || s.NISN),
        NamaSiswa: s.name || s.NamaLengkap || 'Siswa',
        Kelas: s.class || '1A',
        StatusYatim: s.statusYatim,
        NamaAyah: s.namaAyah || '-',
        StatusAyah: s.statusAyah || 'Masih Hidup',
        NamaIbu: s.namaIbu || '-',
        StatusIbu: s.statusIbu || 'Masih Hidup',
        NamaWali: s.namaWali || '-',
        NoHPWali: formatTextSafe(s.tlpWali || s.noHp || '-'),
        Alamat: s.address || '-',
        PenerimaKPS_PIP: s.penerimaKps || 'Tidak',
        PenerimaPIP: (s.penerimaPip === true || String(s.PenerimaPIP || s.penerimaPip || '').toLowerCase() === 'ya') ? 'Ya' : 'Tidak',
        NomorPIP: formatTextSafe(s.NomorPIP || s.nomorPip || '-'),
        PenerimaKJP: (s.penerimaKjp === true || String(s.PenerimaKJP || s.penerimaKjp || '').toLowerCase() === 'ya') ? 'Ya' : 'Tidak',
        NomorKJP: formatTextSafe(s.NomorKJP || s.nomorKjp || '-'),
        Keterangan: `Siswa terdaftar status ${s.statusYatim}`
      }));
  }

  // REKAP_SISWA_KELURAHAN (Hanya Siswa Aktif: Nama, RW, Kelurahan, Kelas, Status)
  dataMap['REKAP_SISWA_KELURAHAN'] = (students || [])
    .filter((s: any) => matchStatusActive(s.status || s.Status || s.statusTerbaru))
    .map((s: any, idx: number) => {
    const rawAddress = String(s.address || s.Alamat || s.alamat || '').trim();
    let kel = String(s.kelurahan || s.Kelurahan || s.kel || '').trim();
    let rw = String(s.rw || s.RW || '').trim();
    let rt = String(s.rt || s.RT || '').trim();

    if (!kel && rawAddress) {
      const matchKel = rawAddress.match(/(?:Kelurahan|Desa|Kel\.)\s+([A-Za-z\s]+?)(?:,|$|\s+RT|\s+RW)/i);
      if (matchKel && matchKel[1]) {
        kel = matchKel[1].trim();
      }
    }
    if (!kel) kel = '-';

    if (!rw && rawAddress) {
      const matchRw = rawAddress.match(/RW[\s.:]*0?([0-9]+)/i);
      if (matchRw && matchRw[1]) {
        const n = parseInt(matchRw[1], 10);
        rw = !isNaN(n) ? String(n < 10 ? '0' + n : n) : matchRw[1];
      }
    } else if (rw && rw !== '-') {
      const cleanRw = rw.replace(/^RW[\s.:]*/i, '').trim();
      const rwNum = cleanRw.replace(/[^0-9]/g, '');
      if (rwNum) {
        const n = parseInt(rwNum, 10);
        rw = !isNaN(n) ? String(n < 10 ? '0' + n : n) : rwNum;
      } else {
        rw = cleanRw;
      }
    }
    if (!rw) rw = '-';

    if (!rt && rawAddress) {
      const matchRt = rawAddress.match(/RT[\s.:]*0?([0-9]+)/i);
      if (matchRt && matchRt[1]) {
        const n = parseInt(matchRt[1], 10);
        rt = !isNaN(n) ? String(n < 10 ? '0' + n : n) : matchRt[1];
      }
    } else if (rt && rt !== '-') {
      const cleanRt = rt.replace(/^RT[\s.:]*/i, '').trim();
      const rtNum = cleanRt.replace(/[^0-9]/g, '');
      if (rtNum) {
        const n = parseInt(rtNum, 10);
        rt = !isNaN(n) ? String(n < 10 ? '0' + n : n) : rtNum;
      } else {
        rt = cleanRt;
      }
    }
    if (!rt) rt = '-';

    return {
      RekapKelurahanID: `RKL-${String(idx + 1).padStart(4, '0')}`,
      NamaSiswa: s.name || s.NamaLengkap || s.nama || 'Siswa',
      NISN: formatTextSafe(s.nisn || s.NISN || s.nis || '-'),
      RW: rw,
      RT: rt,
      Kelurahan: kel,
      Kecamatan: s.kecamatan || s.Kecamatan || 'Tambora',
      Kota: s.kota || s.Kota || 'Jakarta Barat',
      Kelas: s.class || s.KelasSaatini || s.kelas || '1A',
      Status: s.status || s.Status || 'Aktif',
      JenisKelamin: s.gender || s.JenisKelamin || 'L',
      Alamat: rawAddress || '-',
      NamaAyah: s.namaAyah || s.NamaAyah || s.fatherName || '-',
      NamaIbu: s.namaIbu || s.NamaIbu || '-',
      NoHP: formatTextSafe(s.phone || s.noHp || s.NomorHP || s.tlpAyah || s.tlpIbu || '-'),
      StatusYatim: s.statusYatim || s.StatusYatim || 'Lengkap',
      CreatedAt: s.createdAt || nowIso,
      UpdatedAt: s.updatedAt || nowIso
    };
  });

  // 16. MASTER SILABUS & KURIKULUM MODUL DOKUMEN MASTER (LANGSUNG DARI DB / SPREADSHEET)
  const savedSilabus = db.get('master_silabus') || [];
  const validatedSilabus = validateMasterSilabusSchema(savedSilabus);
  
  // Cache tautan file dari LocalStorage untuk proteksi link
  let persistedLinks: Record<string, any> = {};
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('sista_silabus_file_links');
      if (stored) persistedLinks = JSON.parse(stored);
    } catch {
      persistedLinks = {};
    }
  }

  dataMap['MASTER_SILABUS'] = validatedSilabus.validatedData.map((r: any, idx: number) => {
    const kId = String(r.id || '').trim();
    const kNo = String(r.no || idx + 1).trim();
    const kKode = String(r.kodeSubTugas || '').trim();
    const fallback = (kId && persistedLinks[kId]) || (kNo && (persistedLinks[kNo] || persistedLinks[`NO_${kNo}`])) || (kKode && persistedLinks[kKode]);
    
    const fallbackUrl = fallback ? (fallback.fileUrl || fallback.u || fallback.url || '') : '';
    const fileUrl = r.fileUrl || r.FileUrl || r.pdfUrl || r.PdfUrl || r.linkMateri || fallbackUrl;
    const fileName = r.fileName || r.FileName || fallback?.fileName || fallback?.n || (fileUrl ? `Modul_${r.no || idx + 1}_${r.NamaMapel || 'Silabus'}.pdf` : '');

    return {
      id: r.id || `MS-${r.no || idx + 1}-${r.subKe || '1'}-${idx + 1}`,
      no: Number(r.no) || idx + 1,
      kodeJenjang: r.kodeJenjang || r.kodePaket || '',
      Jenjang: r.Jenjang || r.paket || '',
      kelas: r.kelas || '',
      semester: r.semester || 'SM-I',
      kodeMapel: r.kodeMapel || r.singkatan || '',
      NamaMapel: r.NamaMapel || r.mataPelajaran || '',
      noModul: r.noModul || 1,
      temaModul: r.temaModul || '',
      subKe: r.subKe || `Unit 1`,
      kodeSubTugas: r.kodeSubTugas || '',
      topikSubTugas: r.topikSubTugas || '',
      status: r.status || 'Tersedia',
      keterangan: r.keterangan || '',
      fileUrl,
      fileName
    };
  });

  const savedKurikulum = db.get('kurikulum_modul') || [];
  const validatedKurikulum = validateKurikulumModulSchema(savedKurikulum);
  dataMap['KURIKULUM_MODUL'] = validatedKurikulum.validatedData.map((m: any, idx: number) => ({
    id: m.id || `MOD-${idx + 1}`,
    noModul: m.noModul || idx + 1,
    kodeModul: m.kodeModul || '',
    judulModul: m.judulModul || '',
    kodeMapel: m.kodeMapel || '',
    NamaMapel: m.NamaMapel || '',
    Jenjang: m.Jenjang || '',
    kelas: m.kelas || '',
    semester: m.semester || '',
    Unit: m.Unit || '',
    materiPokok: m.materiPokok ? (Array.isArray(m.materiPokok) ? m.materiPokok.join(', ') : String(m.materiPokok)) : ''
  }));

  // 17. CP_ATP (CAPAIAN PEMBELAJARAN & ALUR TUJUAN PEMBELAJARAN KURIKULUM MERDEKA)
  const savedCpAtp = db.get('cp_atp');
  const activeCpAtpList = Array.isArray(savedCpAtp) ? savedCpAtp : [];
  dataMap['CP_ATP'] = activeCpAtpList.map((item: any, idx: number) => ({
    CpaID: formatTextSafe(item.CpaID || item.id || `CP-ATP-${idx + 1}`),
    Mapel: formatTextSafe(item.Mapel || item.mapel || 'Umum'),
    Fase: formatTextSafe(item.Fase || item.fase || 'Fase B'),
    Elemen: formatTextSafe(item.Elemen || item.elemen || 'Pemahaman Konsep'),
    CapaianPembelajaran: formatTextSafe(item.CapaianPembelajaran || item.capaian || item.cp || '-'),
    TujuanPembelajaran: formatTextSafe(item.TujuanPembelajaran || item.tujuan || item.tp || '-'),
    AlurTujuan: formatTextSafe(item.AlurTujuan || item.alur || item.atp || '-'),
    Kelas: formatTextSafe(item.Kelas || item.kelas || 'Kelas 4'),
    Semester: formatTextSafe(item.Semester || item.semester || 'Ganjil')
  }));

  // 18. MATERI_DIGITAL
  const savedMateri = db.get('materi_digital') || db.get('digital_materials') || [];
  dataMap['MATERI_DIGITAL'] = (Array.isArray(savedMateri) ? savedMateri : []).map((mat: any, idx: number) => ({
    MateriID: formatTextSafe(mat.MateriID || mat.id || `MAT-${idx + 1}`),
    Judul: formatTextSafe(mat.Judul || mat.judul || 'Materi Pembelajaran'),
    Mapel: formatTextSafe(mat.Mapel || mat.mapel || 'Umum'),
    Kelas: formatTextSafe(mat.Kelas || mat.kelas || 'Semua Kelas'),
    Guru: formatTextSafe(mat.Guru || mat.guru || 'Guru Pengampu'),
    Deskripsi: formatTextSafe(mat.Deskripsi || mat.deskripsi || '-'),
    FileUrl: formatTextSafe(mat.FileUrl || mat.fileUrl || ''),
    TipeMateri: formatTextSafe(mat.TipeMateri || mat.tipe || 'PDF'),
    UkuranFile: formatTextSafe(mat.UkuranFile || mat.ukuran || '2 MB'),
    Status: formatTextSafe(mat.Status || mat.status || 'Tersedia'),
    CreatedAt: formatTextSafe(mat.CreatedAt || mat.createdAt || new Date().toISOString().slice(0, 10))
  }));

  // 19. RIWAYAT_GENERATOR (TERPADU SEMESTER & PER-TOPIK)
  const savedRiwayatGen = db.get('riwayat_generator') || db.get('RIWAYAT_GENERATOR') || [];
  dataMap['RIWAYAT_GENERATOR'] = (Array.isArray(savedRiwayatGen) ? savedRiwayatGen : []).map((r: any) => ({
    WAKTU: formatTextSafe(r.WAKTU || r.waktu || ''),
    JENIS: formatTextSafe(r.JENIS || r.jenis || 'Manual'),
    JENJANG: formatTextSafe(r.JENJANG || r.jenjang || '-'),
    KELAS: formatTextSafe(r.KELAS || r.kelas || '-'),
    SEMESTER: formatTextSafe(r.SEMESTER || r.semester || '-'),
    MAPEL: formatTextSafe(r.MAPEL || r.mapel || '-'),
    JUMLAH: Number(r.JUMLAH ?? r.jumlah ?? 0),
    STATUS: formatTextSafe(r.STATUS || r.status || 'BERHASIL'),
    CATATAN: formatTextSafe(r.CATATAN || r.catatan || '-')
  }));

  // 20. SARPRAS LANJUTAN, KOKURIKULER & PERSURATAN
  dataMap['SARPRAS_RUANGAN'] = db.get('sarpras_ruangan') || db.get('ruangan_aset') || [];
  dataMap['SARPRAS_USULAN'] = db.get('sarpras_usulan') || [];
  dataMap['SARPRAS_PEMERIKSAAN'] = db.get('sarpras_pemeriksaan') || [];
  dataMap['SARPRAS_PENGADAAN'] = db.get('sarpras_pengadaan') || [];
  dataMap['KOKURIKULER'] = db.get('kokurikuler') || [];
  dataMap['SURAT_PENGAJUAN'] = db.get('surat_pengajuan') || [];
  dataMap['TEMPLATE_SURAT'] = db.get('template_surat') || [];

  return dataMap;
}
