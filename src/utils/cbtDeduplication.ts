import { formatClockTime } from '../lib/utils';
import { isDummyBankSoalPackage } from '../data/soalGenerator';

export function normalizeExamDateWib(raw: any): string {
  const str = String(raw || '').trim();
  if (!str) return '2026-09-28';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (str.includes('T')) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
      return wib.toISOString().slice(0, 10);
    }
  }
  return str;
}

/**
 * Deduplikasi sesi ujian CBT untuk mencegah double counting
 * dan memastikan sesi ujian murni non-corrupt dari Google Spreadsheet (mendukung penambahan sesi baru secara dinamis).
 */
export function deduplicateUjianSessions(list: any[]): any[] {
  if (!Array.isArray(list) || list.length === 0) {
    return [];
  }
  const seenIds = new Set<string>();
  const seenComposite = new Set<string>();
  const result: any[] = [];

  for (const item of list) {
    if (!item) continue;
    const rawId = String(item.id || item.UjianID || item.ujianId || item.sesiId || '').trim();
    const id = rawId.startsWith('JDW-STS-26-')
      ? String(item.UjianID || item.idUjian || rawId.replace(/^JDW-/, 'SES-')).trim()
      : rawId;

    if (id.startsWith('SIM-') || item.isSimulation || item.isDummy) {
      continue;
    }

    const rawMapel = String(item.mapel || item.Mapel || item.namaUjian || item.NamaUjian || '').trim();
    const rawKelas = String(item.kelas || item.Kelas || '').trim();
    const rawTgl = String(item.tgl || item.tanggal || item.Tanggal || item.tglDisplay || '').trim();
    const rawToken = String(item.token || item.Token || '').trim();
    const rawStatus = String(item.status || item.Status || '').trim();

    // Filter out corrupted CSV-shifted rows (e.g., SES-STS-26-115..117 where Kelas='Paket A (Kls 4', Tanggal='6)', Token='TIDAK', Status='YA')
    if (
      !rawMapel ||
      !rawKelas ||
      rawToken.toUpperCase() === 'TIDAK' ||
      rawStatus.toUpperCase() === 'YA' ||
      rawKelas.includes('(') ||
      rawTgl.endsWith(')') ||
      rawTgl.includes('10-01') ||
      rawTgl.includes('01 Okt') ||
      rawTgl.includes('2026-10-01')
    ) {
      continue;
    }

    const cleanMapelKey = rawMapel.toLowerCase().replace(/[^a-z0-9]/g, '');
    const cleanKelasKey = rawKelas.toLowerCase().replace(/[^0-9a-z]/g, '');
    const normalizedTgl = normalizeExamDateWib(item.tgl || item.tanggal || item.Tanggal || item.tglDisplay);
    const jamMulai = formatClockTime(item.jamMulai || item.JamMulai, '19:30');
    const compositeKey = `${cleanMapelKey}|${cleanKelasKey}|${normalizedTgl}|${jamMulai}`;

    if (id && seenIds.has(id.toLowerCase())) {
      continue; // ID duplikat
    }
    if (!id && seenComposite.has(compositeKey)) {
      continue; // Sesi persis sama tanpa ID
    }

    if (id) seenIds.add(id.toLowerCase());
    seenComposite.add(compositeKey);

    const jenis = String(item.jenis || item.Jenis || item.JenisUjian || item.jenisUjian || 'Sumatif Tengah Semester (STS)').trim();
    const durasi = String(item.durasi || item.Durasi || (item.durasiMenit ? `${item.durasiMenit} Menit` : '90 Menit')).trim();
    const durasiMenit = Number(String(item.durasiMenit || durasi).replace(/\D/g, '')) || 90;
    const proktor = String(item.proktor || item.Proktor || item.pengawas || item.Pengawas || 'Guru Kelas').trim();
    const soal = String(item.soal || item.Soal || item.jumlahSoal || item.JumlahSoal || '30 Butir Soal (PG)').trim();
    const peserta = item.peserta !== undefined ? item.peserta : (item.Peserta !== undefined ? item.Peserta : 0);
    const namaUjian = String(item.namaUjian || item.NamaUjian || rawMapel || 'Ujian').trim();

    result.push({
      ...item,
      id: id || item.id,
      UjianID: id || item.UjianID || item.id,
      mapel: rawMapel,
      Mapel: rawMapel,
      namaUjian,
      NamaUjian: namaUjian,
      kelas: rawKelas,
      Kelas: rawKelas,
      tgl: normalizedTgl,
      tanggal: normalizedTgl,
      jamMulai: formatClockTime(item.jamMulai || item.JamMulai, '19:30'),
      jamSelesai: formatClockTime(item.jamSelesai || item.JamSelesai, '22:00'),
      token: rawToken,
      status: rawStatus || 'Terjadwal',
      jenis,
      Jenis: jenis,
      JenisUjian: jenis,
      jenisUjian: jenis,
      durasi,
      Durasi: durasi,
      durasiMenit,
      proktor,
      Proktor: proktor,
      pengawas: proktor,
      soal,
      Soal: soal,
      jumlahSoal: soal,
      peserta,
      Peserta: peserta,
      bankSoalId: item.bankSoalId || item.BankSoalID || undefined,
      BankSoalID: item.BankSoalID || item.bankSoalId || undefined,
      soalList: Array.isArray(item.soalList) ? item.soalList : undefined,
      avg: Number(item.avg ?? item.Avg ?? 0) || 0,
      semester: item.semester || item.Semester || 'Ganjil',
      tahunAjaran: item.tahunAjaran || item.TahunAjaran || '2026/2027',
      acakSoal: item.acakSoal !== undefined ? item.acakSoal : (String(item.AcakSoal || '').toLowerCase() === 'ya' || item.AcakSoal === true),
      acakOpsi: item.acakOpsi !== undefined ? item.acakOpsi : (String(item.AcakOpsi || '').toLowerCase() === 'ya' || item.AcakOpsi === true),
      tampilkanNilai: item.tampilkanNilai !== undefined ? item.tampilkanNilai : (String(item.TampilkanNilai || '').toLowerCase() === 'ya' || item.TampilkanNilai === true)
    });
  }

  return result;
}

/**
 * Deduplikasi Token Riwayat Ujian
 */
export function deduplicateTokens(list: any[]): any[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const result: any[] = [];

  for (const item of list) {
    if (!item) continue;
    const rawSesi = String(item.sesiId || item.UjianID || item.ujianId || item.id || '').replace(/^tok-/, '').trim();
    const token = String(item.token || item.Token || '').trim();
    if (token.toUpperCase() === 'TIDAK') continue;
    const key = rawSesi || token;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    result.push({
      ...item,
      id: item.id || `tok-${rawSesi}`,
      sesiId: rawSesi || item.sesiId,
      UjianID: rawSesi || item.UjianID,
      token: item.token || item.Token,
      status: item.status || 'Aktif'
    });
  }
  return result;
}

/**
 * Deduplikasi Paket Bank Soal
 */
export function deduplicateBankSoalPackages(packages: any[]): any[] {
  if (!Array.isArray(packages)) return [];
  const seenIds = new Set<string>();
  const result: any[] = [];

  // Prioritaskan paket yang memiliki butir soal asli (soalList > 0) dan non-dummy
  const sorted = [...packages].sort((a, b) => {
    const aDummy = isDummyBankSoalPackage(a) ? 1 : 0;
    const bDummy = isDummyBankSoalPackage(b) ? 1 : 0;
    if (aDummy !== bDummy) return aDummy - bDummy;
    const aLen = Array.isArray(a?.soalList) ? a.soalList.length : (Number(a?.jumlahSoal || a?.JumlahSoal) || 0);
    const bLen = Array.isArray(b?.soalList) ? b.soalList.length : (Number(b?.jumlahSoal || b?.JumlahSoal) || 0);
    return bLen - aLen;
  });

  for (const pkg of sorted) {
    if (!pkg) continue;
    if (isDummyBankSoalPackage(pkg)) continue;

    const rawId = String(pkg.id || pkg.BankSoalID || '').trim();
    const idKey = rawId.toLowerCase();

    // Mencegah duplikasi ID persis, tetapi membebaskan penambahan paket baru
    if (idKey && seenIds.has(idKey)) continue;

    if (idKey) seenIds.add(idKey);
    result.push(pkg);
  }

  return result;
}
