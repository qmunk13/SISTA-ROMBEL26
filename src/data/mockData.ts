import {
  User,
  Siswa,
  Guru,
  OrangTua,
  Kelas,
  Mapel,
  SPMBPendaftar,
  Ujian,
  Soal,
  HasilUjian,
  Tugas,
  HasilTugas,
  Absensi,
  Biaya,
  Tagihan,
  Pembayaran,
  Tabungan,
  Barang,
  PeminjamanBarang,
  Bimbingan,
  Pelanggaran,
  LogAktivitas,
  WebConfig,
  WebGalleryItem,
  WebDownloadItem,
  FormFieldConfig,
  LogUjian,
  Jenjang,
  HariLibur,
  AgendaGuru,
  NilaiSiswa,
  Invoice,
  DokumenArsip,
  JenisUjian
} from '../types';

// Requested students data list
export const requestedStudentsData: any[] = [];

// ==========================================
// 57 SHEET PRODUCTION DATABASE STRUCTURE
// ==========================================

// 1. SETTING (Columns: key, value)
export const initialSetting: any[] = [];

// 2. USERS (Columns: id, username, email, password, role, name, status, passHash, nopdkt, mustChangePass, createdAt, updatedAt)
export const initialUsers: User[] = [];

// 3. ROLE (Columns: id, namaRole, deskripsi, level, createdAt)
export const initialRole: any[] = [];

// 4. MENU (Columns: idMenu, namaMenu, icon, route, parentMenu, urutan, aktif)
export const initialMenu: any[] = [];

// 5. HAK_AKSES (Columns: id, role, menuId, dapatLihat, dapatTambah, dapatEdit, dapatHapus)
export const initialHakAkses: any[] = [];

// 6. LOGS (Columns: LogID, ts, who, action, meta, Device)
export const initialLogs: LogAktivitas[] = [];

// 7. AUDIT_LOG (Columns: id, timestamp, username, role, action, detail, ipAddress)
export const initialAuditLog: LogAktivitas[] = [];

// 8. NOTIFIKASI (Columns: idNotif, userId, judul, pesan, tipe, status, createdAt)
export const initialNotifikasi: any[] = [];

// 9. SISWA (Columns: nopdkt, Tahun Masuk, NISN, Nama Lengkap, Jenis Kelamin, Tempat Lahir, Tanggal Lahir, NIK, Anak ke, Saudara, Agama, Golongan Darah, Tinggi Badan (cm), Berat Badan (kg), Prestasi, Hobi, Catatan Penting, Alamat, RT, RW, Kelurahan, Kecamatan, Kota, Provinsi, Kode Pos, Jenis Tinggal, Alat Transportasi, Nomor HP Aktif, E-Mail, Asal Sekolah, SKHUN, Penerima KPS, No. KPS, Pas Foto, Nomor Kartu Keluarga, Nama Ayah, NIK Ayah, Tempat Lahir Ayah, Tanggal Lahir Ayah, Pendidikan Ayah, Pekerjaan Ayah, Penghasilan Ayah, Tlp. Ayah, Nama Ibu, NIK Ibu, Tempat Lahir Ibu, Tanggal Lahir Ibu, Pendidikan Ibu, Pekerjaan Ibu, Penghasilan Ibu, Tlp. Ibu, Nama Wali, Tempat Lahir Wali, Tanggal Lahir Wali, Pendidikan Wali, Pekerjaan Wali, Penghasilan Wali, Hubungan, Tlp. Wali, Akta Kelahiran, Kartu Keluarga, KTP / KIA, KTP Ayah, KTP Ibu, Ijazah, KTP Wali, Rapor, S. Pindah, Surat Keterangan Domisili dari RT, RW, & Kelurahan, Catatan Berkas, Status Terbaru, Kelas Saat ini)
export const initialSiswa: Siswa[] = [];

// 10. GURU (Columns: GuruID, kelasId, Nama Lengkap, Jenis Kelamin, Tempat Lahir, Tanggal Lahir, NIK, Email, Status, Foto, CreatedAt, UpdatedAt)
export const initialGuru: Guru[] = [];

// 11. ORANG_TUA (Columns: idOrtu, No. PDKT, namaAyah, nikAyah, namaIbu, nikIbu, noHp, namawali, alamat)
export const initialOrangTua: OrangTua[] = [];

// 12. KELAS (Columns: id, nama, wali, aktif, createdAt, jenjang)
export const initialKelas: Kelas[] = [];

// 13. WEB_DOWNLOADS (Columns: id, judul, deskripsi, fileSize, fileType, fileUrl, tanggal)
export const initialWebDownloads: WebDownloadItem[] = [];

// 14. WEB_GALLERY (Columns: id, judul, imageUrl, deskripsi, tanggal)
export const initialWebGallery: WebGalleryItem[] = [];

// 15. FORM_FIELDS (Columns: key, label, type, grid, required, show)
export const initialFormFields: FormFieldConfig[] = [];

// 16. WEB_CONFIG
export const initialWebConfig: WebConfig = {
  appName: "",
  judulSidebar: "",
  logoUrl: "/logo-rombel.png",
  profileImageUrl: "",
  kepalaSekolahImageUrl: "",
  beritaImageUrl: "",
  heroImageUrl: "",
  teksHero: "",
  heroBaris1: "",
  heroBaris2: "",
  heroSubteks: "",
  footerJudul: "",
  footerAlamat: "",
  footerTelepon: "",
  footerEmail: "",
  footerHakCipta: "",
  linkFb: "",
  linkIg: "",
  linkYt: "",
  linkTg: "",
  pendaftaranStatus: "",
  runningText: "",
  alur1_judul: "",
  alur1_desc: "",
  alur2_judul: "",
  alur2_desc: "",
  alur3_judul: "",
  alur3_desc: "",
  alur4_judul: "",
  alur4_desc: "",
  visi: "",
  misi: ""
};

// 17. JENJANG (Columns: JenjangID, NamaJenjang, Kode)
export const initialJenjang: Jenjang[] = [];

// 18. MAPEL (Columns: MapelID, Kode, NamaMapel, KKM, GuruID)
export const initialMapel: Mapel[] = [];

// 19. TAHUN_AJARAN (Columns: id_TA, namaTA, deskripsi, status)
export const initialTahunAjaran: any[] = [];

// 20. SEMESTER (Columns: SemesterID, nama_semester, tipe, status)
export const initialSemester: any[] = [];

// 21. HARI_LIBUR (Columns: Tanggal, Nama, Jenis)
export const initialHariLibur: HariLibur[] = [];

// 22. JADWAL (Columns: NO_JADWAL, ID_JADWAL, ID_UJIAN, MAPEL, JENJANG, KELAS, TANGGAL, JAM_MULAI, JAM_SELESAI, DURASI, TOKEN, STATUS, TAHUN_AJARAN)
export const initialJadwal: any[] = [];

// 23. AGENDA (Columns: idAgenda, judul, kategori, tanggal, waktu, lokasi, keterangan)
export const initialAgenda: AgendaGuru[] = [];

// 24. NILAI (Columns: idNilai, nopdkt, kelasId, mapelId, semester, tahunAjaran, nilaiTugas, nilaiUTS, nilaiUAS, nilaiAkhir)
export const initialNilai: NilaiSiswa[] = [];

// 25. RAPOR (Columns: idRapor, nopdkt, kelasId, semester, tahunAjaran, rataRata, peringkat, catatanWali, statusRapor)
export const initialRapor: any[] = [];

// 26. KENAIKAN_KELAS (Columns: id, nopdkt, kelasAsal, kelasTujuan, tahunAjaran, statusKenaikan, tanggal, catatan)
export const initialKenaikanKelas: any[] = [];

// 27. KELULUSAN (Columns: id, nopdkt, tahunLulus, noIjazah, statusKelulusan, tglLulus, catatan)
export const initialKelulusan: any[] = [];

// 28. ABSENSI (Columns: id_Absensi, tanggal, nopdkt, kelasId, jamDatang, JamPulang, keterangan, status, latitude, longitude, jarakSekolah, buktiFoto, catatanIzin, longitude 2)
export const initialAbsensi: Absensi[] = [];

// 29. ABSENSI_GURU (Columns: id, guruId, tanggal, jamMasuk, jamKeluar, status, keterangan, buktiFoto)
export const initialAbsensiGuru: any[] = [];

// 30. QR_LOG (Columns: id, nopdkt, typeScan, timestamp, deviceInfo, status)
export const initialQrLog: any[] = [];

// 31. BANK_SOAL (Columns: idSoal, idUjian, mapel, jenjang, kelas, tipe, soal, gambar, a, b, c, d, kunci, bobot)
export const initialBankSoal: Soal[] = [];

// 32. UJIAN (Columns: idJadwal, idUjian, mapel, jenjang, kelas, tanggal, jamMulai, jamSelesai, durasi, token, status, tahunAjaran)
export const initialUjian: Ujian[] = [];

// 33. LOG_UJIAN (Columns: NO_LOG, NISN, NAMA_SISWA, JENJANG, KELAS, STATUS, Waktu, Pelanggaran, TOKEN, ID_JADWAL)
export const initialLogUjianList: LogUjian[] = [];

// 34. TOKEN (Columns: TokenID, UjianID, Token, Aktif)
export const initialToken: any[] = [];

// 35. DRAFT_JAWABAN (Columns: timestamp, examId, username, jawaban, sisaWaktu)
export const initialDraftJawaban: any[] = [];

// 36. HASIL_UJIAN (Columns: ID_HASIL, idAsesmen, ID_UJIAN, JENJANG, KELAS, MAPEL, NISN, NAMA_SISWA, NILAI, BENAR, SALAH, TOTAL_SOAL, PELANGGARAN, WAKTU_MULAI, STATUS, TAHUN_AJARAN, NILAI_AKHIR, WAKTU_SELESAI, DURASI, ID_JADWAL)
export const initialHasilUjian: HasilUjian[] = [];

// 37. JENIS_UJIAN (Columns: idAsesmen, kategori, jenisAsesmen, singkatan, jenjang, kelas, semester, status)
export const initialJenisUjian: JenisUjian[] = [];

// 38. TUGAS (Columns: idTugas, mapel, judul, deskripsi, kelas, tanggalMulai, tanggalSelesai, durasi, tahunAjaran)
export const initialTugas: Tugas[] = [];

// 39. HASIL_TUGAS (Columns: id, idTugas, mapel, kelas, nopdkt, nisn, namaSiswa, nilaiAkhir, jawabanEsai, status, tanggal, catatanGuru)
export const initialHasilTugas: HasilTugas[] = [];

// 40. ANALISIS_SOAL (Columns: idAnalis, idUjian, mapel, tingkatKesukaran, dayaPembeda, efektivitasPengecoh, statusSoal)
export const initialAnalisisSoal: any[] = [];

// 41. SPMB_PENDAFTAR (Columns: kodePendaftaran, tanggalDaftar, status, nama, nisn, nik, nis, tempatLahir, tglLahir, jk, agama, golonganDarah, tinggiBadan, beratBadan, alamat, namaAyah, pekerjaanAyah, namaIbu, pekerjaanIbu, noHp, alamatOrtu, kelas, tahunMasuk, riwayatPendidikan, prestasi, hobi, catatanPenting, pasFoto, kk, akta, ktpKia, ktpOrtu, ijazah, rapor, domisili, catatanAdmin)
export const initialSPMBPendaftar: SPMBPendaftar[] = [];

// 42. BIAYA (Columns: No, BiayaID, KodeBiaya, NamaBiaya, Kategori, Jenjang, Target_Kelas, KelasID, SiswaID, NamaSiswa, Nominal, Periode, Wajib, Status, Keterangan, CreatedAt, UpdatedAt)
export const initialBiaya: Biaya[] = [];

// 43. TAGIHAN (Columns: id, nopdkt, kelasId, biayaId, namaBiaya, nominal, periode, jatuhTempo, status, paidAt, paidBy, createdAt, paidAmount, remainingAmount, paymentType, namasiswa)
export const initialTagihan: Tagihan[] = [];

// 44. PEMBAYARAN (Columns: id, tagihanId, nopdkt, kelasId, tglBayar, metode, jumlah, catatan, createdBy, createdAt, invoiceId, tagihanIds, namasiswa, Kode PDKT)
export const initialPembayaran: Pembayaran[] = [];

// 45. TABUNGAN (Columns: id, nopdkt, tanggal, jenis, nominal, catatan, createdBy, createdAt, namasiswa, inv)
export const initialTabungan: Tabungan[] = [];

// 46. KAS (Columns: KasID, Tanggal, Jenis, Nominal, Keterangan)
export const initialKas: any[] = [];

// 47. PENGELUARAN (Columns: PengeluaranID, Tanggal, Kategori, Nominal, Keterangan)
export const initialPengeluaran: any[] = [];

// 48. INVOICE (Columns: id, invoiceId, nopdkt, kelasId, tglBayar, metode, total, status, createdBy, createdAt, NAma Siswa)
export const initialInvoice: Invoice[] = [];

// 49. BIMBINGAN (Columns: id, No.PDKT, nama_siswa, kelasId, tanggal, jenis, topik, solusi, guruWali)
export const initialBimbingan: Bimbingan[] = [];

// 50. PELANGGARAN (Columns: ID_PELANGGARAN, ID_UJIAN, NISN, NAMA_SISWA, JENJANG, KELAS, PELANGGARAN, WAKTU, TOKEN, KETERANGAN)
export const initialPelanggaran: Pelanggaran[] = [];

// 51. BARANG (Columns: id_barang, nama, kategori, jumlah, Lokasi, Kondisi)
export const initialBarang: Barang[] = [];

// 52. PEMELIHARAAN (Columns: idPemeliharaan, barangId, tanggal, jenisKerusakan, biaya, status, keterangan)
export const initialPemeliharaan: any[] = [];

// 53. PEMINJAMAN_BARANG (Columns: id, siswaId, barangId, tglPinjam, tglKembali, tglDikembalikan, status)
export const initialPeminjamanBarang: PeminjamanBarang[] = [];

// 54. FILE (Columns: idFile, namaFile, fileUrl, size, mimeType, uploadedBy, createdAt)
export const initialFile: any[] = [];

// 55. ARSIP (Columns: idArsip, noDokumen, judulDokumen, kategori, tglDokumen, fileUrl, keterangan)
export const initialArsip: DokumenArsip[] = [];

// 56. BACKUP (Columns: idBackup, filename, fileUrl, size, createdAt, status)
export const initialBackup: any[] = [];

// 57. RIWAYAT_SISWA (Columns: TAHUN MASUK, NO PDKT, NAMA LENGKAP, JENIS KELAMIN, NISN, KELAS, STATUS, TAHUN AJARAN, KETERANGAN)
export const initialRiwayatSiswa: any[] = [];

// ==========================================
// BACKWARD COMPATIBILITY FALLBACK ALIASES
// (For legacy app modules referencing old exports)
// ==========================================
export const initialSoal: Soal[] = initialBankSoal;
export const initialMasterSiswa: Siswa[] = initialSiswa;
export const initialBuku: any[] = [];
export const initialPeminjamanBuku: any[] = [];
export const initialKeuanganConfig: any[] = [];

// ==========================================
// HELPER TSV PARSERS & LOCAL DB UTILS
// ==========================================
export function parseTSVSoal(tsv: string): Soal[] {
  const lines = tsv.trim().split('\n');
  if (lines.length <= 1) return [];
  const headers = lines[0].split('\t').map(h => h.trim());
  return lines.slice(1).map((line, idx) => {
    const vals = line.split('\t').map(v => v.trim());
    const obj: any = { idSoal: `SOAL_${idx + 1}` };
    headers.forEach((h, i) => {
      if (vals[i] !== undefined) obj[h] = vals[i];
    });
    return obj as Soal;
  });
}

export function parseTSVLogUjian(tsv: string): LogUjian[] {
  const lines = tsv.trim().split('\n');
  if (lines.length <= 1) return [];
  const headers = lines[0].split('\t').map(h => h.trim());
  return lines.slice(1).map((line, idx) => {
    const vals = line.split('\t').map(v => v.trim());
    const obj: any = { NO_LOG: idx + 1 };
    headers.forEach((h, i) => {
      if (vals[i] !== undefined) obj[h] = vals[i];
    });
    return obj as LogUjian;
  });
}

export function restorePristineTsvStudents() {
  // In-memory purge/reset handled directly via db.ts purgeAllData
}

export function initLocalDatabaseIfEmpty() {
  // Database tables are kept strictly in memory and remote database (Google Apps Script).
  // No operational tables are written to browser localStorage.
}

// Storage service compatibility constants
export const INITIAL_USERS = initialUsers;
export const INITIAL_STUDENTS = initialSiswa;
export const INITIAL_SCHEDULES: any[] = [];
export const INITIAL_QUESTIONS: any[] = [];
export const INITIAL_SUBMISSIONS: any[] = [];
export const INITIAL_VIOLATIONS: any[] = [];
export const INITIAL_NOTIFICATIONS: any[] = [];
