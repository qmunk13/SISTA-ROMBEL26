// Data Master Seeding: Mapel, Tahun Ajaran, Semester, Hari Libur & Pos Biaya
// Murni Kosong (Empty Default) - Mengambil Sepenuhnya dari Google Spreadsheet (1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro)

export interface MasterMapelItem {
  id: string;
  mapelId: string;
  kode: string;
  nama: string;
  namaMapel: string;
  kkm: number;
  guruId: string;
  kelompok: string;
  status: string;
  jenjang: string;
  kelas: string;
  guruPengampu: string;
  guru: string;
  jp: number;
  bebanJp: number;
  kategori?: string;
  fase?: string;
}

export interface MasterTahunAjaranItem {
  id: string;
  taId: string;
  tahun: string;
  nama: string;
  tahunAjaran: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  status: string;
  aktif: string;
  deskripsi: string;
  kurikulum: string;
  semester?: string;
  rentang?: string;
  rentangWaktu?: string;
  periode?: string;
  [key: string]: any;
}

export interface MasterSemesterItem {
  id: string;
  semesterId: string;
  nama: string;
  taId: string;
  tahunPelajaran: string;
  tahunAjaran?: string;
  semester: string;
  tanggalMulai?: string;
  tanggalSelesai?: string;
  aktif: string;
  status?: string;
  tipe: 'ODD' | 'EVEN' | string;
  [key: string]: any;
}

export interface MasterHariLiburItem {
  id: string;
  hariLiburId: string;
  tanggal: string;
  tanggalSelesai: string;
  nama: string;
  agenda?: string;
  jenis: string;
  tahunAjaran: string;
  keterangan: string;
  hari?: string;
}

export interface MasterJenjangItem {
  id: string;
  jenjangId: string;
  kode: string;
  namaJenjang: string;
  nama?: string;
  tingkatAwal: string;
  tingkatTengah?: string;
  tingkatAkhir: string;
  keterangan: string;
  aktif: string;
  status?: string;
}

// Master Jenjang - Murni kosong diambil dari Sheet JENJANG
export const SEED_JENJANG: MasterJenjangItem[] = [];

export interface MasterTarifBiayaItem {
  id: string;
  biayaId: string;
  kode: string;
  kodeBiaya: string;
  namaPos: string;
  namaBiaya: string;
  kategori: string;
  jenjang: string;
  target_Kelas: string;
  kelas: string;
  kelasId: string;
  nominal: number;
  periode: string;
  frekuensi: string;
  wajib: string;
  status: string;
  keterangan: string;
  jurusanId?: string;
}

export interface MasterClassItem {
  id: string;
  kelasId: string;
  cls: string;
  namaKelas: string;
  jenjangId: string;
  tingkat: string;
  waliKelasId: string;
  namaWaliKelas: string;
  namatutor: string;
  wali: string;
  ruangan: string;
  kapasitas: number;
  tahunAjaran: string;
  status: string;
}

// Master Kelas - Murni kosong diambil dari Sheet KELAS di Google Spreadsheet
export const SEED_CLASSES: MasterClassItem[] = [];

// Master Mata Pelajaran - Murni kosong diambil dari Sheet MAPEL di Google Spreadsheet
export const SEED_MAPEL: MasterMapelItem[] = [];

// Master Tahun Ajaran - Murni kosong diambil dari Sheet TAHUN_AJARAN
export const SEED_TAHUN_AJARAN: MasterTahunAjaranItem[] = [];

// Master Semester - Murni kosong diambil dari Sheet SEMESTER
export const SEED_SEMESTER: MasterSemesterItem[] = [];

// Master Hari Libur - Murni kosong diambil dari Sheet HARI_LIBUR
export const SEED_HARI_LIBUR: MasterHariLiburItem[] = [];

// Master Pos Biaya - Kosong (dikelola secara eksklusif di modul Keuangan)
export const SEED_TARIF_BIAYA: MasterTarifBiayaItem[] = [];
