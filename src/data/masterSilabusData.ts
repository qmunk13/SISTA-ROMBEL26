// SKEMA DATA SILABUS MASTER KURIKULUM MERDEKA & KESETARAAN
// Murni kosong (Empty Default) - Seluruh data bersumber 100% dari Google Spreadsheet (Sheet MASTER_SILABUS)

export interface MasterSilabusItem {
  id: string;
  no: number;
  noModul: number;
  namaModulLengkap: string;
  kodePaket: string;
  tingkat: number;
  kelas: number;
  paket: 'A' | 'B' | 'C';
  semester: 'SM-I' | 'SM-II';
  mataPelajaran: string;
  mapel: string;
  singkatan: string;
  sing: string;
  noModulAngka: number;
  modul: number;
  namaModulBab: string;
  temaModul: string;
  noSubModul: number;
  subKe: string;
  singkatanDanJudul: string;
  kodeSubTugas: string;
  judulSubModul: string;
  topikSubTugas: string;
  statusSoal: string;
  status: string;
  keterangan: string;
  catatan: string;
}

export type SilabusItemRow = MasterSilabusItem;

// Murni kosong — sumber data resmi hanya dari Google Spreadsheet Sheet MASTER_SILABUS
export const MASTER_SILABUS_DATA: MasterSilabusItem[] = [];

export const SILABUS_MASTER_ROWS: MasterSilabusItem[] = MASTER_SILABUS_DATA;
