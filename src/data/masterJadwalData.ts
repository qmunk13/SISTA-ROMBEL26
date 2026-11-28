// Jadwal Pelajaran Rombongan Belajar (Rombel) KTCT Tambora
// 100% Bersumber dari Google Spreadsheet (Sheet JADWAL) - Tanpa data dummy / lokal statis
import { db } from './db';

export interface MasterJadwalRow {
  no: number;
  jenjang: 'Paket A' | 'Paket B' | 'Paket C' | string;
  kelas: string; // '4' - '12'
  tidakBekerja: {
    tersedia: boolean;
    hari: 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu' | 'Minggu' | string;
    jam: string;
    jamMulai: string;
    jamSelesai: string;
    label: string;
  };
  aktifBekerja: {
    tersedia: boolean;
    hari: 'Senin' | 'Selasa' | 'Rabu' | 'Kamis' | 'Jumat' | 'Sabtu' | 'Minggu' | string;
    jam: string;
    jamMulai: string;
    jamSelesai: string;
    label: string;
  };
  mataPembelajaran: string;
  daftarMapel: string[];
}

// Kosong secara default — semua data jadwal wajib berasal dari Sheet JADWAL Spreadsheet
export const MASTER_JADWAL_ROWS: MasterJadwalRow[] = [];

export function generateJadwalItemsFromMaster(
  _defaultTahunAjaran: string = '2026/2027',
  _defaultSemester: 'Ganjil' | 'Genap' = 'Ganjil'
) {
  return [];
}

/**
 * Mengambil jadwal mingguan aktual siswa dari database yang disinkronkan langsung dengan Sheet JADWAL Spreadsheet
 * Berdasarkan Kelas dan Status Bekerja / Kelompok Belajar
 */
export function getStudentPersonalJadwal(
  studentClass: string | number,
  statusBekerjaOrKelompok?: string,
  defaultTahunAjaran: string = '2026/2027',
  defaultSemester: 'Ganjil' | 'Genap' = 'Ganjil'
) {
  const cleanClass = String(studentClass || '').replace(/\D/g, '') || String(studentClass || '').trim();
  const statusStr = String(statusBekerjaOrKelompok || '').toLowerCase();
  const isWorking = (cleanClass === '11' || cleanClass === '12') ||
    statusStr.includes('aktif') ||
    statusStr.includes('kerja') ||
    statusStr.includes('malam');

  const rawLists = [
    ...(Array.isArray(db.get('jadwal_rombel')) ? db.get<any>('jadwal_rombel') : []),
    ...(Array.isArray(db.get('academic_schedules')) ? db.get<any>('academic_schedules') : []),
    ...(Array.isArray(db.get('jadwal_pelajaran')) ? db.get<any>('jadwal_pelajaran') : []),
    ...(Array.isArray(db.get('jadwal')) ? db.get<any>('jadwal') : []),
    ...(Array.isArray(db.get('JADWAL')) ? db.get<any>('JADWAL') : [])
  ];

  const isExam = (item: any) => {
    if (!item) return true;
    const id = String(item.JadwalID || item.id || '').toUpperCase();
    if (id.startsWith('JDW-STS-') || id.startsWith('SES-STS-') || id.startsWith('CBT-') || id.startsWith('UJIAN-')) return true;
    const kat = String(item.Kategori || item.kategori || '').toLowerCase();
    return kat.includes('ujian') || kat.includes('cbt') || kat.includes('sts');
  };

  const seen = new Set<string>();
  const matched: any[] = [];

  rawLists.forEach((j: any) => {
    if (!j || isExam(j)) return;
    const jClassRaw = String(j.KelasID || j.NamaKelas || j.kelas || '').trim();
    const jClassDigit = jClassRaw.replace(/\D/g, '');
    const matchCls = cleanClass ? (jClassDigit ? jClassDigit === cleanClass : jClassRaw.toLowerCase() === cleanClass.toLowerCase()) : true;
    if (!matchCls) return;

    const katRaw = String(j.KategoriBelajar || j.kategoriBelajar || 'Semua').trim();
    const katLow = katRaw.toLowerCase();
    const matchKat =
      !katRaw ||
      katLow === 'semua' ||
      katLow === 'all' ||
      (isWorking ? katLow.includes('aktif') || katLow.includes('malam') : !katLow.includes('aktif'));
    if (!matchKat) return;

    const hari = String(j.Hari || j.hari || '').trim();
    const jamMulai = String(j.JamMulai || j.jamMulai || '').trim();
    const jamSelesai = String(j.JamSelesai || j.jamSelesai || '').trim();
    const mapel = String(j.NamaMapel || j.mataPelajaran || j.mapel || 'Mata Pelajaran').trim();
    const dedupKey = `${hari}|${jamMulai}|${jClassDigit || jClassRaw}|${mapel}`.toLowerCase();
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);

    const kNum = parseInt(jClassDigit || '0', 10);
    const jenjang = j.Jenjang || j.jenjang || (kNum >= 10 ? 'Paket C' : kNum >= 7 ? 'Paket B' : 'Paket A');

    matched.push({
      id: j.JadwalID || j.id || `JDW-${matched.length + 1}`,
      masterNo: matched.length + 1,
      pertemuanKe: matched.length + 1,
      jenjang,
      kelas: jClassDigit || jClassRaw,
      hari: hari || '-',
      jam: jamMulai && jamSelesai ? `${jamMulai} - ${jamSelesai}` : (jamMulai || '-'),
      jamMulai: jamMulai || '-',
      jamSelesai: jamSelesai || '-',
      mapel,
      mataPelajaran: mapel,
      daftarMapel: Array.isArray(j.daftarMapel) ? j.daftarMapel : mapel.split(/[,;]+/).map((s: string) => s.trim()).filter(Boolean),
      kategoriBelajar: katRaw || (isWorking ? 'Aktif Bekerja' : 'Tidak Bekerja'),
      shiftLabel: isWorking ? '🌙 Sesi Malam / Minggu' : '☀️ Sesi Siang / Minggu',
      guru: j.NamaGuru || j.guru || '-',
      ruang: j.Ruangan || j.ruang || '-',
      semester: j.SemesterID || j.semester || defaultSemester,
      tahunAjaran: j.TAID || j.tahunAjaran || defaultTahunAjaran,
      isPersonal: true
    });
  });

  return matched;
}
