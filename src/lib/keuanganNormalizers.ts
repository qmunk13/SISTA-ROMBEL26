import type { KeuanganTagihan, KeuanganInvoice, KeuanganTabungan, KeuanganBiaya, KeuanganKas } from '../data/keuanganSeed';
import { db } from '../data/db';
import { normalizeClassName } from './utils';

// Helper to clean raw numeric strings
export function parseNumeric(val: any): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  let str = String(val).trim();
  if (!str) return 0;
  // Remove "Rp", "IDR", spaces
  str = str.replace(/^(?:Rp|IDR)\.?\s*/i, '').trim();

  // If format is like 2.700.000,00 (Indonesian format with comma decimal)
  if (str.includes('.') && str.includes(',')) {
    // 2.700.000,50 -> remove dots, replace comma with dot
    str = str.replace(/\./g, '').replace(',', '.');
  } else if (str.includes('.')) {
    // Count occurrences of '.'
    const dotParts = str.split('.');
    if (dotParts.length > 2) {
      // E.g. 2.700.000 -> thousand separators
      str = str.replace(/\./g, '');
    } else if (dotParts.length === 2) {
      // E.g. 180.000 or 232.500 -> if the part after dot is 3 digits, in Indonesian rupiah it is a thousand separator
      if (dotParts[1].length === 3) {
        str = str.replace(/\./g, '');
      }
    }
  } else if (str.includes(',')) {
    // E.g. 180,000 (US) or 180,50 (ID decimal)
    const commaParts = str.split(',');
    if (commaParts.length > 2 || (commaParts.length === 2 && commaParts[1].length === 3)) {
      str = str.replace(/,/g, '');
    } else {
      str = str.replace(',', '.');
    }
  }

  const cleaned = str.replace(/[^0-9.-]+/g, '');
  const num = Number(cleaned);
  return isNaN(num) ? 0 : num;
}

// Helper to get today's calendar date in Asia/Jakarta (YYYY-MM-DD)
export function getTodayJakartaYmd(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  } catch {
    const jakarta = new Date(Date.now() + 7 * 60 * 60 * 1000);
    return `${jakarta.getUTCFullYear()}-${String(jakarta.getUTCMonth() + 1).padStart(2, '0')}-${String(jakarta.getUTCDate()).padStart(2, '0')}`;
  }
}

// Helper to safely parse dates from Excel (serial numbers, Date objects, strings)
export function parseDateString(val: any): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'number') {
    // Excel serial number (days since 1899-12-30)
    if (val > 20000 && val < 70000) {
      const utc_days = Math.floor(val - 25569);
      const utc_value = utc_days * 86400;
      const date_info = new Date(utc_value * 1000);
      if (!isNaN(date_info.getTime())) {
        const y = date_info.getUTCFullYear();
        const m = String(date_info.getUTCMonth() + 1).padStart(2, '0');
        const d = String(date_info.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    return String(val);
  }
  const str = String(val).trim();
  if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';

  // Case: ISO datetime with time & offset/Z (e.g. "2025-06-27T17:00:00.000Z" -> "2025-06-28" in Asia/Jakarta)
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
    const parsedIso = new Date(str);
    if (!isNaN(parsedIso.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Jakarta',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(parsedIso);
      } catch {
        const jakarta = new Date(parsedIso.getTime() + 7 * 60 * 60 * 1000);
        return `${jakarta.getUTCFullYear()}-${String(jakarta.getUTCMonth() + 1).padStart(2, '0')}-${String(jakarta.getUTCDate()).padStart(2, '0')}`;
      }
    }
  }

  // Case: DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = dmyMatch[1].padStart(2, '0');
    const m = dmyMatch[2].padStart(2, '0');
    const y = dmyMatch[3];
    return `${y}-${m}-${d}`;
  }

  // Case: YYYY-MM-DD or starts with YYYY-MM-DD
  const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymdMatch) {
    const y = ymdMatch[1];
    const m = ymdMatch[2].padStart(2, '0');
    const d = ymdMatch[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // Case: Date parseable
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime()) && str.length >= 8) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return str;
}

// Helper to filter out template guide instructions / spreadsheet header hints
export function cleanKeterangan(raw?: any): string {
  if (!raw || raw === '-') return '';
  const normalized = String(raw).replace(/\u00a0/g, ' ').trim();
  if (!normalized || normalized === '-') return '';
  const lower = normalized.toLowerCase();

  // Filter out any template header tooltips or guide instructions that leaked from the spreadsheet
  const templateKeywords = [
    'kode unik tagihan',
    'otomatis dibuatkan jika kosong',
    'nis atau id siswa',
    'nama lengkap siswa',
    'kelas siswa saat tagihan',
    'kode tarif dari',
    'nama pos biaya',
    'tahun ajaran saat tagihan',
    'semester ganjil / genap',
    'tanggal terbit tagihan',
    'batas pembayaran',
    'nominal asli pos biaya',
    'potongan biaya',
    'nominal bersih',
    'jumlah yang sudah dibayar',
    'sisa tunggakan',
    'status tagihan',
    'catatan kasir / keterangan tambahan'
  ];

  for (const kw of templateKeywords) {
    if (lower.includes(kw)) {
      return '';
    }
  }

  return normalized;
}

const studentMapCache = new WeakMap<any[], Map<string, any>>();

function addKeyVariations(map: Map<string, any>, rawKey: any, student: any) {
  if (!rawKey) return;
  const str = String(rawKey).trim();
  if (!str || str === '-' || str === 'undefined' || str === 'null') return;
  map.set(str, student);
  map.set(str.toLowerCase(), student);
  if (/^\d+$/.test(str)) {
    map.set(str.padStart(3, '0'), student);
    map.set(String(Number(str)), student);
  }
}

export function getStudentLookupMap(studentsList?: any[]): Map<string, any> | null {
  if (!studentsList || studentsList.length === 0) return null;
  if (studentMapCache.has(studentsList)) {
    return studentMapCache.get(studentsList)!;
  }
  const map = new Map<string, any>();
  for (let i = 0; i < studentsList.length; i++) {
    const s = studentsList[i];
    if (!s) continue;
    addKeyVariations(map, s.id, s);
    addKeyVariations(map, s.nis, s);
    addKeyVariations(map, s.nisn, s);
    addKeyVariations(map, s.nopdkt || s.NoPDKT || s.NoPdkt || s.noPdkt, s);
    addKeyVariations(map, s.registrationCode, s);
    addKeyVariations(map, s.no_pendaftaran, s);
    // Dilarang menggunakan NamaSiswa sebagai key lookup karena terdapat siswa dengan nama yang sama
  }
  studentMapCache.set(studentsList, map);
  return map;
}

// Helper to extract student nopdkt from structured IDs like TAG_005_001, BAY_005_001, INV_005_001, TAB_005_001, TAR_005_001, KM_005_001, KK_005_001
function extractStudentIdFromStructuredId(rawId: string): string {
  if (!rawId) return '';
  const match = String(rawId).trim().match(/^(?:TAG|TGH|BAY|BYR|INV|TAB|TAR|KM|KK)_([A-Za-z0-9]+)_/i);
  return match ? match[1] : '';
}

// Deterministic Natural Key for Tagihan to prevent multiplication and duplicate bloating
export function getTagihanNaturalKey(item: any, idx?: number): string {
  if (!item) return '';
  if (item._naturalKey) return item._naturalKey;
  const explicitId = String(item.TagihanID || item.tagihanId || item.id || '').trim();
  if (explicitId && explicitId.startsWith('TGH_NAT_')) {
    return explicitId;
  }
  const bId = String(item.biayaId || item.KodeBiaya || item.kodeBiaya || item.namaBiaya || item.NamaBiaya || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const sem = String(item.semester || item.Semester || item.semesterId || item.SemesterID || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

  if (explicitId && !explicitId.startsWith('remote_')) {
    return bId || sem ? `${explicitId}__${bId}_${sem}` : explicitId;
  }
  if (item.No !== undefined && item.No !== null && String(item.No).trim() !== '' && String(item.No).trim() !== '-') {
    return `TGH_ROW_${String(item.No).trim()}`;
  }
  const sId = String(item.siswaId || item.SiswaID || item.NoPDKT || item.nopdkt || item.NoPdkt || item.noPdkt || item.nis || item.NIS || item.namaSiswa || item.NamaSiswa || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const per = String(item.periode || item.Periode || item.tahunAjaranId || item.tahunAjaran || item.TahunAjaran || item.tanggalTagihan || item.TanggalTagihan || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const nom = Number(item.totalTagihan ?? item.TotalTagihan ?? item.nominal ?? item.Nominal ?? 0);

  return `TGH_NAT_${sId}_${bId}_${per}_${sem}_${nom}`;
}

export function deduplicateTagihanList<T = any>(list: T[]): T[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  if ((list as any)._deduped === true) return list;
  const map = new Map<string, T>();
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item) continue;
    const key = getTagihanNaturalKey(item, i);
    if (!map.has(key)) {
      map.set(key, item);
    }
  }
  const res = Array.from(map.values());
  (res as any)._deduped = true;
  return res;
}

// Normalizer for Sheet TAGIHAN / Excel / TSV
// Header resmi: No | TagihanID | NoPDKT | NamaSiswa | Kelas | KodeBiaya | NamaBiaya | TahunAjaran | Semester | TanggalTagihan | JatuhTempo | Nominal | Diskon | TotalTagihan | TanggalBayar | TotalBayar | SisaTagihan | Status | Keterangan
export function normalizeTagihanRow(item: any, idx: number, studentsList?: any[]): KeuanganTagihan {
  if (item && item._norm === true) {
    if (item.namaSiswa && !String(item.namaSiswa).startsWith('Siswa (')) {
      return item as KeuanganTagihan;
    }
    if (studentsList && studentsList.length > 0) {
      const lookupMap = getStudentLookupMap(studentsList);
      const found = lookupMap?.get(item.siswaId) || lookupMap?.get(item.nopdkt);
      if (found) {
        item.namaSiswa = String(found.name || item.namaSiswa).trim();
        if (!item.kelasNama || item.kelasNama === 'Semua Kelas') {
          item.kelasNama = String(found.class || 'Semua Kelas').trim();
          item.kelasId = item.kelasNama;
        }
      }
    }
    return item as KeuanganTagihan;
  }

  const naturalKey = getTagihanNaturalKey(item, idx);
  const explicitId = String(item.TagihanID || item.tagihanId || item.id || '').trim();
  const id = (explicitId && !explicitId.startsWith('remote_'))
    ? explicitId
    : (item.No ? `TGH_ROW_${item.No}` : (naturalKey || `TGH_ROW_${idx + 1}`));
  const invoiceId = item.InvoiceID || item.invoiceId || '-';

  // Nomor Pendaftaran (nopdkt / NoPDKT) & ID Siswa
  const fallbackIdFromTag = extractStudentIdFromStructuredId(explicitId);
  const nopdkt = String(
    item.NoPDKT || item.nopdkt || item.NoPdkt || item.noPdkt || 
    item.NoPendaftaran || item.no_pendaftaran || item.NoDaftar || 
    fallbackIdFromTag || ''
  ).trim();
  const siswaId = String(
    item.SiswaID || item.siswaId || nopdkt || item.nis || item.NIS || fallbackIdFromTag || ''
  ).trim();
  
  // Find student if name is not given or correlate via O(1) lookupMap
  let namaSiswa = String(item.NamaSiswa || item.namaSiswa || item['Nama Siswa'] || item.nama || '').trim();
  const rawKelas = item.Kelas !== undefined && item.Kelas !== null && item.Kelas !== '' ? item.Kelas : (item.kelas || item.KelasID || item.kelasId || item.Target_Kelas || item.kelasNama || item.targetKelas || '');
  let kelasNama = String(rawKelas || '').trim();
  let nis = String(item.NoPDKT || item.nopdkt || item.NoPdkt || item.NIS || item.nis || item.NISN || item.nisn || nopdkt || '').trim();

  if (studentsList && studentsList.length > 0 && (siswaId || nopdkt || fallbackIdFromTag)) {
    const lookupMap = getStudentLookupMap(studentsList);
    if (lookupMap) {
      const found =
        (siswaId && lookupMap.get(siswaId)) ||
        (nopdkt && lookupMap.get(nopdkt)) ||
        (fallbackIdFromTag && lookupMap.get(fallbackIdFromTag)) ||
        (item.NISN || item.nisn ? lookupMap.get(String(item.NISN || item.nisn).trim()) : undefined);
      if (found) {
        if (!namaSiswa || namaSiswa === 'Siswa') namaSiswa = String(found.name || '').trim();
        if (!kelasNama || kelasNama === 'Semua Kelas') kelasNama = String(found.class || '').trim();
        if (!nis || nis === '-') nis = String(found.nopdkt || found.nis || found.nisn || nopdkt || nis).trim();
      }
    }
  }
  if (!namaSiswa) namaSiswa = `Siswa (${nopdkt || siswaId || idx + 1})`;
  if (!kelasNama) kelasNama = 'Semua Kelas';

  const kodeBiaya = item.KodeBiaya || item.kodeBiaya || item.BiayaID || item.biayaId || '';
  const biayaId = kodeBiaya || item.BiayaID || item.biayaId || '';
  const namaBiaya = item.NamaBiaya || item.namaBiaya || item['Nama Biaya'] || item.posBiaya || 'Iuran Pendidikan';

  const rawTA = String(item.TahunAjaran || item.tahunAjaran || item.TahunAjaranID || item.tahunAjaranId || item.TA || item.ta || '2025/2026').trim();
  const tahunAjaranId = rawTA || '2025/2026';
  const semesterId = String(item.Semester || item.semester || item.SemesterID || item.semesterId || 'Ganjil').trim();

  const tanggalTagihan = parseDateString(item.TanggalTagihan || item.tanggalTagihan || item.Tanggal || item.tanggal || item.TglTagihan) || new Date().toISOString().slice(0, 10);
  const jatuhTempo = parseDateString(item.JatuhTempo || item.jatuhTempo || item.TanggalJatuhTempo || item.tanggalJatuhTempo || item.Tempo) || tanggalTagihan;
  const tanggalBayar = parseDateString(item.TanggalBayar || item.tanggalBayar || item.TglBayar || item.tglBayar || item.PaidAt || item.paidAt) || '';
  const rawKeterangan = String(item.Keterangan || item.keterangan || item.Catatan || item.catatan || '').trim();
  const keterangan = cleanKeterangan(rawKeterangan);

  const nominalAsli = parseNumeric(item.Nominal ?? item.nominal ?? item.NominalAsli ?? item.nominalAsli ?? item.tarif ?? item.Tarif ?? item.Jumlah ?? item.jumlah ?? 0);
  const diskon = parseNumeric(item.Diskon ?? item.diskon ?? item.Potongan ?? item.potongan ?? 0);
  const denda = parseNumeric(item.Denda ?? item.denda ?? 0);
  
  // Total Tagihan: jika ada di kolom Sheet (TotalTagihan / Total Tagihan / Total) gunakan itu, jika kosong hitung Nominal - Diskon + Denda
  let totalTagihan = parseNumeric(
    item.TotalTagihan ?? item.totalTagihan ?? item['Total Tagihan'] ?? 
    item.Total ?? item.total ?? 0
  );
  if (totalTagihan === 0 && (nominalAsli > 0 || diskon > 0 || denda > 0)) {
    totalTagihan = Math.max(0, nominalAsli - diskon + denda);
  }
  
  // Sudah Bayar / Total Bayar: tangkap berbagai variasi nama kolom dari Google Sheets / Excel
  let paidAmount = parseNumeric(
    item.TotalBayar ?? item.totalBayar ?? item['Total Bayar'] ??
    item.SudahBayar ?? item.sudahBayar ?? item['Sudah Bayar'] ??
    item.Dibayar ?? item.dibayar ?? item.Terbayar ?? item.terbayar ??
    item.JumlahBayar ?? item.jumlahBayar ?? item['Jumlah Bayar'] ??
    item.JmlBayar ?? item.jmlBayar ?? item['Jml Bayar'] ??
    item.Bayar ?? item.bayar ??
    item.PaidAmount ?? item.paidAmount ?? 0
  );

  const statusRaw = String(item.Status || item.status || '').toUpperCase();

  // Jika status LUNAS tapi nominal bayar kosong, anggap lunas penuh
  if (statusRaw.includes('LUNAS') && paidAmount === 0 && totalTagihan > 0) {
    paidAmount = totalTagihan;
  }

  // Sisa Tunggakan: Total Tagihan - Sudah Bayar
  let sisaTagihan = parseNumeric(
    item.SisaTagihan ?? item.sisaTagihan ?? item['Sisa Tagihan'] ??
    item.SisaTunggakan ?? item.sisaTunggakan ?? item['Sisa Tunggakan'] ??
    item.Tunggakan ?? item.tunggakan ??
    item.Sisa ?? item.sisa ??
    item.RemainingAmount ?? item.remainingAmount
  );

  if (statusRaw.includes('LUNAS') || (paidAmount >= totalTagihan && totalTagihan > 0)) {
    sisaTagihan = 0;
  } else if (
    item.SisaTagihan === undefined && 
    item.sisaTagihan === undefined && 
    item['Sisa Tagihan'] === undefined &&
    item.SisaTunggakan === undefined &&
    item['Sisa Tunggakan'] === undefined
  ) {
    sisaTagihan = Math.max(0, (totalTagihan || nominalAsli) - paidAmount);
  } else if (sisaTagihan === 0 && paidAmount === 0 && totalTagihan > 0 && !statusRaw.includes('LUNAS')) {
    sisaTagihan = totalTagihan;
  }
  let status: 'BELUM' | 'SEBAGIAN' | 'LUNAS' = 'BELUM';
  if (statusRaw.includes('LUNAS') || sisaTagihan <= 0) {
    status = 'LUNAS';
    sisaTagihan = 0;
  } else if (statusRaw.includes('SEBAGIAN') || paidAmount > 0) {
    status = 'SEBAGIAN';
  }

  const petugasId = item.PetugasID || item.petugasId || item.paidBy || item.createdBy || 'Admin / Kasir Keuangan';
  const paidAt = tanggalBayar || (status === 'LUNAS' ? tanggalTagihan : '');
  const paidBy = item.PaidBy || item.paidBy || (status === 'LUNAS' ? petugasId : '');
  const paymentType = item.PaymentType || item.paymentType || (status === 'SEBAGIAN' ? 'CICILAN' : 'FULL');

  const createdAt = parseDateString(item.CreatedAt || item.createdAt) || tanggalTagihan || new Date().toISOString().slice(0, 10);
  const updatedAt = parseDateString(item.UpdatedAt || item.updatedAt) || new Date().toISOString().slice(0, 10);

  const rawPeriode = String(item.Periode || item.periode || '').trim();
  const periode = rawPeriode || (tanggalTagihan ? String(tanggalTagihan).slice(0, 7) : `${tahunAjaranId.slice(0, 4)}-07`);

  const grossTagihan = totalTagihan || nominalAsli;

  return {
    id,
    tagihanId: id,
    invoiceId,
    nopdkt,
    siswaId: siswaId || nopdkt,
    namaSiswa,
    nis,
    kelasId: kelasNama,
    kelasNama,
    kodeBiaya,
    biayaId,
    namaBiaya,
    tahunAjaranId,
    semesterId,
    tanggalTagihan,
    tanggalJatuhTempo: jatuhTempo,
    jatuhTempo,
    tanggalBayar,
    nominal: grossTagihan,
    nominalAsli: nominalAsli || grossTagihan,
    diskon,
    denda,
    totalTagihan: grossTagihan,
    totalBayar: paidAmount,
    paidAmount,
    sisaTagihan,
    tunggakan: sisaTagihan,
    periode,
    status,
    keterangan: keterangan || '',
    petugasId,
    paidAt,
    paidBy,
    paymentType,
    createdAt,
    updatedAt,
    _norm: true,
    _naturalKey: naturalKey,
  } as any;
}

// Deterministic Natural Key for Pembayaran to prevent multiplication and duplicate bloating
export function getPembayaranNaturalKey(item: any, idx?: number): string {
  if (!item) return '';
  if (item._naturalKey) return item._naturalKey;
  const explicitId = String(item.pembayaranId || item.PembayaranID || item.noKwitansi || item.NoBukti || item.id || '').trim();
  if (explicitId && !explicitId.startsWith('remote_') && !explicitId.startsWith('BYR_NAT_')) {
    return explicitId;
  }
  if (item.No !== undefined && item.No !== null && String(item.No).trim() !== '' && String(item.No).trim() !== '-') {
    return `BYR_ROW_${String(item.No).trim()}`;
  }
  const invId = String(item.invoiceId || item.InvoiceID || '').trim();
  if (invId && !invId.startsWith('remote_') && invId !== '-') {
    return `BYR_INV_${invId}`;
  }
  const sId = String(item.siswaId || item.SiswaID || item.NoPDKT || item.nopdkt || item.NoPdkt || item.noPdkt || item.nis || item.NIS || item.namaSiswa || item.NamaSiswa || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const tgl = String(item.tanggal || item.Tanggal || item.tglBayar || item.CreatedAt || item.createdAt || '').slice(0, 10).trim();
  const nom = Number(item.nominal ?? item.Nominal ?? item.total ?? item.Total ?? item.totalBayar ?? 0);
  const tghId = String(item.tagihanId || item.TagihanID || '').trim();

  return `BYR_NAT_${sId}_${tgl}_${nom}${tghId ? `_${tghId}` : ''}`;
}

// Robust date parser that handles Indonesian DD/MM/YYYY, ISO strings, timestamps, and date-times
export function parseDateSafe(dateVal: any): number {
  if (!dateVal) return 0;
  if (typeof dateVal === 'number' && dateVal > 0) return dateVal;
  const str = String(dateVal).trim();
  if (!str || str === '-' || str === 'undefined' || str === 'null') return 0;

  // 1. Check DD/MM/YYYY or DD-MM-YYYY (Indonesian format with optional time)
  const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]) - 1;
    const year = Number(dmyMatch[3]);
    const hours = Number(dmyMatch[4] || 0);
    const minutes = Number(dmyMatch[5] || 0);
    const seconds = Number(dmyMatch[6] || 0);
    const parsed = new Date(year, month, day, hours, minutes, seconds).getTime();
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }

  // 2. Standard ISO / YYYY-MM-DD
  const standardParsed = new Date(str).getTime();
  if (!isNaN(standardParsed) && standardParsed > 0) return standardParsed;

  // 3. Fallback: extract numeric epoch timestamp from string if present
  const numMatch = str.match(/\d{10,14}/);
  if (numMatch) {
    const val = Number(numMatch[0]);
    if (val > 1000000000) return val;
  }

  return 0;
}

export function deduplicatePembayaranList<T = any>(list: T[]): T[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  if ((list as any)._deduped === true) return list;
  const map = new Map<string, T>();
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item) continue;
    const key = getPembayaranNaturalKey(item, i);
    if (!map.has(key)) {
      map.set(key, item);
    }
  }
  const res = Array.from(map.values());
  (res as any)._deduped = true;
  return res;
}

// Normalizer for Sheet PEMBAYARAN / Invoices / TSV
export function normalizePembayaranRow(item: any, idx: number, studentsList?: any[]): KeuanganInvoice {
  if (item && item._norm === true) {
    if (item.namaSiswa && !String(item.namaSiswa).startsWith('Siswa (')) {
      return item as KeuanganInvoice;
    }
    if (studentsList && studentsList.length > 0) {
      const lookupMap = getStudentLookupMap(studentsList);
      const found = lookupMap?.get(item.siswaId);
      if (found) {
        item.namaSiswa = found.name || item.namaSiswa;
        if (!item.namaKelas) {
          item.namaKelas = found.class || '';
          item.kelasId = item.namaKelas;
        }
      }
    }
    return item as KeuanganInvoice;
  }

  const naturalKey = getPembayaranNaturalKey(item, idx);
  const explicitId = String(item.PembayaranID || item.pembayaranId || item.id || '').trim();
  const pembayaranId = (explicitId && !explicitId.startsWith('remote_'))
    ? explicitId
    : (item.No ? `BYR_ROW_${item.No}` : (naturalKey || `BYR_ROW_${idx + 1}`));
  const id = pembayaranId.startsWith('INV_') ? pembayaranId : `INV_${pembayaranId}`;
  const invoiceId = item.InvoiceID || item.invoiceId || `INV-${String(pembayaranId).replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || String(idx + 1).padStart(5, '0')}`;
  const tagihanId = item.TagihanID || item.tagihanId || '';
  
  const fallbackIdFromBay = extractStudentIdFromStructuredId(explicitId) || extractStudentIdFromStructuredId(tagihanId);
  const siswaId = String(item.SiswaID || item.siswaId || item.NoPDKT || item.nopdkt || item.NoPdkt || item.noPdkt || fallbackIdFromBay || '').trim();
  let namaSiswa = item.NamaSiswa || item.namaSiswa || item['Nama Siswa'] || item['NAMA SISWA'] || item.nama || '';
  let namaKelas = item.Kelas || item.kelas || item.KelasID || item.kelasId || item.namaKelas || '';

  if (studentsList && studentsList.length > 0 && (siswaId || fallbackIdFromBay)) {
    const lookupMap = getStudentLookupMap(studentsList);
    const found = lookupMap
      ? (lookupMap.get(siswaId) ||
         lookupMap.get(fallbackIdFromBay) ||
         lookupMap.get(String(item.nis || item.NIS || '').trim()) ||
         lookupMap.get(String(item.nisn || item.NISN || '').trim()))
      : null;
    if (found) {
      if (!namaSiswa || namaSiswa === 'Siswa') namaSiswa = found.name;
      if (!namaKelas) namaKelas = found.class || namaKelas;
    }
  }
  if (!namaSiswa) namaSiswa = `Siswa (${siswaId || idx + 1})`;

  const tanggal = parseDateString(item.Tanggal || item.tanggal || item.TglBayar || item.tglBayar || item.CreatedAt || item.createdAt) || new Date().toISOString().slice(0, 10);
  const nominal = parseNumeric(item.Nominal ?? item.nominal ?? item.Jumlah ?? item.jumlah ?? item.Total ?? item.total ?? 0);
  
  const metode = (item.MetodePembayaran || item.metodePembayaran || item.Metode || item.metode || 'CASH').toString().toUpperCase();
  const bank = item.Bank || item.bank || '-';
  const noReferensi = item.NoReferensi || item.noReferensi || item.noRef || '-';
  const petugasId = item.PetugasID || item.petugasId || item.CreatedBy || item.createdBy || 'Admin / Kasir Keuangan';
  const catatan = item.Catatan || item.catatan || item.Keterangan || item.keterangan || 'Pembayaran Biaya Pendidikan';
  const status = (item.Status || item.status || 'PAID').toString().toUpperCase();

  let tagihanIds: string[] = [];
  if (item.TagihanIDs || item.tagihanIds) {
    const rawIds = item.TagihanIDs || item.tagihanIds;
    if (Array.isArray(rawIds)) tagihanIds = rawIds;
    else if (typeof rawIds === 'string') {
      try {
        tagihanIds = JSON.parse(rawIds);
      } catch {
        tagihanIds = rawIds.replace(/[\[\]"]/g, '').split(',').map(s => s.trim()).filter(Boolean);
      }
    }
  }
  if (tagihanIds.length === 0 && tagihanId) {
    tagihanIds = [tagihanId];
  }

  const rawTA = String(item.TahunAjaran || item.tahunAjaran || item.TahunAjaranID || item.tahunAjaranId || item.TA || item.ta || '').trim();
  const rawSem = String(item.Semester || item.semester || item.SemesterID || item.semesterId || '').trim();

  const createdAt = parseDateString(item.CreatedAt || item.createdAt) || tanggal;
  const updatedAt = parseDateString(item.UpdatedAt || item.updatedAt) || new Date().toISOString().slice(0, 10);

  return {
    id,
    pembayaranId,
    tagihanId,
    invoiceId,
    siswaId,
    namaSiswa,
    kelasId: namaKelas,
    namaKelas,
    tanggal,
    tglBayar: tanggal,
    nominal,
    total: nominal,
    metodePembayaran: metode,
    metode,
    noReferensi,
    bank,
    petugasId,
    createdBy: petugasId,
    keterangan: catatan,
    catatan,
    status,
    tagihanIds,
    tahunAjaranId: rawTA || undefined,
    semesterId: rawSem || undefined,
    items: [{
      namaBiaya: catatan,
      periode: String(tanggal).slice(0, 7),
      nominal
    }],
    createdAt,
    updatedAt,
    _norm: true,
    _naturalKey: naturalKey,
  } as any;
}

/**
 * Natural Transaction Key generator for Sheet TABUNGAN
 * Ensures duplicate transactions (even if array is merged, raw from sheet, or saved in older ID formats)
 * resolve to the exact same canonical deterministic key.
 */
export function getTabunganNaturalKey(item: any): string {
  if (!item) return '';
  if (item._naturalKey) return item._naturalKey;

  const explicitId = String(item.TabunganID || item.tabunganId || item.id || item.NoTransaksi || '').trim();

  // 1. Official Google Spreadsheet TabunganID format (dated): TAB_xxx_yyyymmdd_zzz or TAB_xxx_yyyy-mm-dd_zzz
  const matchOfficial = explicitId.match(/^(TAB|TAR)_([A-Za-z0-9]+)_(\d{4}-?\d{2}-?\d{2}|\d{8})_(\d+)$/i);
  if (matchOfficial) {
    const type = matchOfficial[1].toUpperCase() === 'TAR' ? 'TARIK' : 'SETOR';
    const sId = matchOfficial[2].toLowerCase();
    const rawTgl = matchOfficial[3];
    const tgl = rawTgl.length === 8 ? `${rawTgl.slice(0, 4)}-${rawTgl.slice(4, 6)}-${rawTgl.slice(6, 8)}` : rawTgl;
    const counter = matchOfficial[4];
    return `TAB_SIG_${sId}_${tgl}_${type}_${counter}`;
  }

  // 1b. Modern structured Google Spreadsheet TabunganID format (date-less): TAB_NOPDKT_SEQ or TAR_NOPDKT_SEQ (e.g. TAB_243_001, TAR_337_001)
  const matchModern = explicitId.match(/^(TAB|TAR)_([A-Za-z0-9-]+)_(\d+)$/i);
  if (matchModern) {
    const type = matchModern[1].toUpperCase() === 'TAR' ? 'TARIK' : 'SETOR';
    const rawSid = matchModern[2].replace(/^SIS_?/i, '').toLowerCase();
    const sId = /^\d+$/.test(rawSid) && rawSid.length < 3 ? rawSid.padStart(3, '0') : rawSid;
    const seq = matchModern[3];
    return `TAB_ID_${type}_${sId}_${seq}`;
  }

  // 2. Previously generated TAB_NAT_ format: TAB_NAT_xxx_yyyy-mm-dd_SETOR/TARIK_nominal_counter
  const matchNat = explicitId.match(/^TAB_NAT_([A-Za-z0-9]+)_(\d{4}-\d{2}-\d{2})_(SETOR|TARIK)(?:_\d+)?(?:_(\d+))?$/i);
  if (matchNat) {
    const sId = matchNat[1].toLowerCase();
    const tgl = matchNat[2];
    const type = matchNat[3].toUpperCase();
    const counter = matchNat[4] || '001';
    return `TAB_SIG_${sId}_${tgl}_${type}_${counter}`;
  }

  // 2b. Preserve any other explicit non-placeholder TabunganID cleanly
  if (explicitId && !/^remote_/i.test(explicitId) && !/^TAB_\d+$/i.test(explicitId)) {
    return `TAB_EXPLICIT_${explicitId.toUpperCase()}`;
  }

  // 3. Fallback from item properties (student ID/name + date + type + counter/no)
  const sId = String(item.siswaId || item.SiswaID || item.NoPDKT || item.nopdkt || item.NoPdkt || item.noPdkt || item.nis || item.NIS || item.namaSiswa || item.NamaSiswa || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const tgl = String(item.tanggal || item.Tanggal || item.createdAt || item.CreatedAt || '').slice(0, 10).trim();
  const jns = String(item.jenis || item.jenisTransaksi || item.JenisTransaksi || item.Jenis || '').toUpperCase().trim().includes('TARIK') ? 'TARIK' : 'SETOR';

  const counterMatch = explicitId.match(/_(\d+)$/);
  const rawNo = item.No ?? item.no;
  const counter = counterMatch ? counterMatch[1] : (rawNo !== undefined && rawNo !== null && String(rawNo).trim() !== '' ? `NO${String(rawNo).trim()}` : '001');

  return `TAB_SIG_${sId}_${tgl}_${jns}_${counter}`;
}

/**
 * Deduplicate tabungan records completely to prevent duplicate and bloated counting
 */
export function deduplicateTabunganList<T = any>(list: T[]): T[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  if ((list as any)._deduped === true) return list;
  const map = new Map<string, T>();
  for (const item of list) {
    if (!item) continue;
    const key = getTabunganNaturalKey(item);
    if (!key) continue;
    if (!map.has(key)) {
      map.set(key, item);
    } else {
      // Prioritize the record that has official TabunganID or structured row numbers
      const existing: any = map.get(key);
      const isIncomingOfficial = (item as any).TabunganID && /^(?:TAB|TAR)_/i.test((item as any).TabunganID);
      const isExistingOfficial = existing?.TabunganID && /^(?:TAB|TAR)_/i.test(existing.TabunganID);
      if (isIncomingOfficial && !isExistingOfficial) {
        map.set(key, item);
      } else if (isIncomingOfficial && isExistingOfficial) {
        if ((item as any).no && !(existing as any).no) {
          map.set(key, item);
        }
      }
    }
  }
  const res = Array.from(map.values());
  (res as any)._deduped = true;
  return res;
}

export interface TabunganSummaryTotals {
  totalSetor: number;
  totalTarik: number;
  totalNet: number;
  setorCount: number;
  tarikCount: number;
  totalCount: number;
}

/**
 * Hitung Total Tabungan konsisten di seluruh modul: Total Tabungan = Jumlah SETOR - Jumlah TARIK
 */
export function summarizeTabunganTotals(list: any[]): TabunganSummaryTotals {
  if (!Array.isArray(list) || list.length === 0) {
    return { totalSetor: 0, totalTarik: 0, totalNet: 0, setorCount: 0, tarikCount: 0, totalCount: 0 };
  }
  let totalSetor = 0;
  let totalTarik = 0;
  let setorCount = 0;
  let tarikCount = 0;

  for (const t of list) {
    if (!t) continue;
    const rawJ = String(t.jenis || t.jenisTransaksi || t.Jenis || t.JenisTransaksi || '').toUpperCase().trim();
    const rawId = String(t.TabunganID || t.tabunganId || t.id || '').toUpperCase().trim();
    const debitVal = parseNumeric(t.debit ?? t.Debit ?? t.setor ?? t.Setor ?? 0);
    const kreditVal = parseNumeric(t.kredit ?? t.Kredit ?? t.tarik ?? t.Tarik ?? 0);
    const nomFallback = parseNumeric(t.nominal ?? t.Nominal ?? 0);

    const isTarik =
      rawJ.includes('TARIK') ||
      rawJ.includes('KELUAR') ||
      rawJ.includes('KREDIT') ||
      rawJ === 'CR' ||
      (!rawJ.includes('SETOR') && rawId.startsWith('TAR_')) ||
      (!rawJ && kreditVal > 0 && debitVal === 0);

    if (isTarik) {
      const amt = kreditVal > 0 ? kreditVal : (nomFallback > 0 ? nomFallback : debitVal);
      totalTarik += amt;
      tarikCount++;
    } else {
      const amt = debitVal > 0 ? debitVal : (nomFallback > 0 ? nomFallback : kreditVal);
      totalSetor += amt;
      setorCount++;
    }
  }

  return {
    totalSetor,
    totalTarik,
    totalNet: totalSetor - totalTarik,
    setorCount,
    tarikCount,
    totalCount: setorCount + tarikCount
  };
}

// Normalizer for Sheet TABUNGAN / Excel / TSV
// Header resmi: id | siswaId | tanggal | jenis | nominal | catatan | createdBy | createdAt
// Variasi fleksibel: No | TabunganID | SiswaID | nopdkt | NIS | NamaSiswa | Kelas | Tanggal | JenisTransaksi | Debit | Kredit | Nominal | Saldo | Catatan | PetugasID
export function normalizeTabunganRow(item: any, idx: number, studentsList?: any[]): KeuanganTabungan {
  if (item && item._norm === true) {
    if (item.namaSiswa && !String(item.namaSiswa).startsWith('Siswa (')) {
      return item as KeuanganTabungan;
    }
    if (studentsList && studentsList.length > 0) {
      const lookupMap = getStudentLookupMap(studentsList);
      const found = lookupMap?.get(item.siswaId);
      if (found) {
        item.namaSiswa = String(found.name || item.namaSiswa).trim();
        if (!item.studentClass || item.studentClass === 'Semua Kelas') {
          item.studentClass = String(found.class || 'Semua Kelas').trim();
          item.kelasNama = item.studentClass;
        }
      }
    }
    return item as KeuanganTabungan;
  }

  const explicitId = String(item.TabunganID || item.tabunganId || item.id || item.NoTransaksi || '').trim();
  const naturalKey = getTabunganNaturalKey(item);
  const rawNo = (item.no !== undefined && item.no !== null && String(item.no).trim() !== '' && String(item.no).trim() !== '-')
    ? Number(String(item.no).replace(/\D/g, ''))
    : (item.No !== undefined && item.No !== null && String(item.No).trim() !== '' && String(item.No).trim() !== '-')
    ? Number(String(item.No).replace(/\D/g, ''))
    : undefined;

  const id = (explicitId && !/^TAB_\d+$/.test(explicitId) && !explicitId.startsWith('remote_') && !explicitId.startsWith('tab_'))
    ? explicitId
    : (rawNo ? `TAB_${rawNo}` : naturalKey || `TAB_${idx + 1}`);

  const fallbackIdFromTab = extractStudentIdFromStructuredId(explicitId);
  const nopdkt = String(item.NoPDKT || item.nopdkt || item.NoPdkt || item.noPdkt || item.NoPendaftaran || item.no_pendaftaran || item.NoDaftar || fallbackIdFromTab || '').trim();
  const nisn = String(item.NISN || item.nisn || '').trim();
  const siswaId = String(item.SiswaID || item.siswaId || nopdkt || item.nis || item.NIS || nisn || fallbackIdFromTab || '').trim();
  
  let namaSiswa = String(item.NamaSiswa || item.namaSiswa || item['Nama Siswa'] || item.nama || item.name || '').trim();
  const rawKelas = item.StudentClass !== undefined && item.StudentClass !== null && item.StudentClass !== '' 
    ? item.StudentClass 
    : (item.studentClass || item.Kelas || item.kelas || item.KelasID || item.kelasId || item.kelasNama || '');
  let studentClass = String(rawKelas || '').trim();

  if (studentsList && studentsList.length > 0 && (siswaId || nopdkt || nisn || fallbackIdFromTab)) {
    const lookupMap = getStudentLookupMap(studentsList);
    if (lookupMap) {
      const found =
        (siswaId && lookupMap.get(siswaId)) ||
        (nopdkt && lookupMap.get(nopdkt)) ||
        (nisn && lookupMap.get(nisn)) ||
        (fallbackIdFromTab && lookupMap.get(fallbackIdFromTab));
      if (found) {
        if (!namaSiswa || namaSiswa === 'Siswa') namaSiswa = String(found.name || '').trim();
        if (!studentClass) studentClass = String(found.class || '').trim();
      }
    }
  }
  if (!namaSiswa) namaSiswa = `Siswa (${nopdkt || siswaId || idx + 1})`;
  if (!studentClass) studentClass = 'Semua Kelas';

  const tanggal = parseDateString(item.Tanggal || item.tanggal || item.CreatedAt || item.createdAt || item.Tgl) || new Date().toISOString().slice(0, 10);
  
  // Analisis nilai Debit & Kredit secara numerik
  const rawDebit = parseNumeric(item.Debit ?? item.debit ?? item.Masuk ?? item.masuk ?? item.Setor ?? item.setor ?? item.Pemasukan ?? item.pemasukan ?? 0);
  const rawKredit = parseNumeric(item.Kredit ?? item.kredit ?? item.Keluar ?? item.keluar ?? item.Tarik ?? item.tarik ?? item.Pengeluaran ?? item.pengeluaran ?? 0);

  // Analisis jenis transaksi dari teks kolom
  const rawJenis = String(item.JenisTransaksi || item.jenisTransaksi || item.Jenis || item.jenis || item.Tipe || item.tipe || item.Type || item.type || '').toUpperCase().trim();
  const rawCatatan = String(item.Catatan || item.catatan || item.Keterangan || item.keterangan || item.Deskripsi || item.deskripsi || '').toLowerCase().trim();

  // Penentuan jenis transaksi secara hierarkis (prioritas kolom Jenis & prefiks ID terlebih dahulu)
  let jenis: 'SETOR' | 'TARIK' = 'SETOR';
  if (
    rawJenis.includes('SETOR') || 
    rawJenis.includes('SETORAN') || 
    rawJenis.includes('MASUK') || 
    rawJenis.includes('DEPOSIT') || 
    rawJenis.includes('SIMPAN') || 
    rawJenis.includes('DEBIT') || 
    rawJenis === 'DB'
  ) {
    jenis = 'SETOR';
  } else if (
    rawJenis.includes('TARIK') || 
    rawJenis.includes('PENARIKAN') || 
    rawJenis.includes('KELUAR') || 
    rawJenis.includes('AMBIL') || 
    rawJenis.includes('KREDIT') || 
    rawJenis.includes('WITHDRAW') || 
    rawJenis === 'CR'
  ) {
    jenis = 'TARIK';
  } else if (explicitId.toUpperCase().startsWith('TAR_')) {
    // Prefiks ID penarikan resmi dari Google Spreadsheet
    jenis = 'TARIK';
  } else if (explicitId.toUpperCase().startsWith('TAB_')) {
    // Prefiks ID setoran resmi dari Google Spreadsheet
    jenis = 'SETOR';
  } else if (rawKredit > 0 && rawDebit === 0) {
    jenis = 'TARIK';
  } else if (rawDebit > 0 && rawKredit === 0) {
    jenis = 'SETOR';
  } else {
    // Fallback deteksi catatan HANYA jika rawJenis, prefiks ID, dan Debit/Kredit kosong/ambigu
    const isExpenseNote = 
      rawCatatan.includes('tarik') || 
      rawCatatan.includes('ambil') || 
      rawCatatan.includes('penarikan') || 
      rawCatatan.includes('keluar') ||
      rawCatatan.includes('potong') ||
      rawCatatan.includes('pengembalian') ||
      rawCatatan.includes('untuk keperluan');
    jenis = isExpenseNote ? 'TARIK' : 'SETOR';
  }

  // Hitung nominal riil mutasi
  let nominal = 0;
  if (jenis === 'TARIK') {
    nominal = rawKredit > 0 ? rawKredit : (rawDebit > 0 ? rawDebit : parseNumeric(item.Nominal ?? item.nominal ?? item.Jumlah ?? item.jumlah ?? item.Total ?? item.total ?? 0));
  } else {
    nominal = rawDebit > 0 ? rawDebit : (rawKredit > 0 ? rawKredit : parseNumeric(item.Nominal ?? item.nominal ?? item.Jumlah ?? item.jumlah ?? item.Total ?? item.total ?? 0));
  }

  const debit = jenis === 'SETOR' ? nominal : 0;
  const kredit = jenis === 'TARIK' ? nominal : 0;

  const hasExplicitNum = (v: any): boolean => {
    if (v === undefined || v === null) return false;
    const s = String(v).trim();
    return s !== '' && s !== '-' && s.toLowerCase() !== 'null' && s.toLowerCase() !== 'undefined';
  };
  const rawPrevVal = item.saldoSebelumnya ?? item.SaldoSebelumnya ?? item.saldo_sebelumnya ?? item.saldoAwal ?? item.SaldoAwal;
  const rawAfterVal = item.SaldoAkhir ?? item.saldoAkhir ?? item.saldoSetelahnya ?? item.SaldoSetelahnya ?? item.saldoSesudahnya ?? item.SaldoSesudahnya ?? item.Saldo ?? item.saldo;
  const parsedPrev = hasExplicitNum(rawPrevVal) ? parseNumeric(rawPrevVal) : undefined;
  const parsedAfter = hasExplicitNum(rawAfterVal) ? parseNumeric(rawAfterVal) : undefined;
  const saldo = parsedAfter ?? 0;

  const petugasId = item.PetugasID || item.petugasId || item.CreatedBy || item.createdBy || item.Petugas || item.petugas || 'Bendahara';
  const catatan = String(item.Catatan || item.catatan || item.Keterangan || item.keterangan || (jenis === 'SETOR' ? 'Setoran Tabungan Siswa' : 'Penarikan Tabungan Siswa')).trim();
  const status = String(item.Status || item.status || 'SUKSES').toUpperCase();

  const rawCreatedAt = String(item.CreatedAt ?? item.createdAt ?? '').trim();
  const createdAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawCreatedAt)
    ? rawCreatedAt
    : (parseDateString(rawCreatedAt) || tanggal);
  const rawUpdatedAt = String(item.UpdatedAt ?? item.updatedAt ?? '').trim();
  const updatedAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawUpdatedAt)
    ? rawUpdatedAt
    : (parseDateString(rawUpdatedAt) || new Date().toISOString().slice(0, 10));

  return {
    id,
    no: rawNo,
    No: rawNo,
    tabunganId: id,
    TabunganID: id,
    siswaId,
    nopdkt,
    nisn,
    namaSiswa,
    studentClass,
    kelasNama: studentClass,
    tanggal,
    jenisTransaksi: jenis,
    jenis,
    debit,
    kredit,
    nominal,
    saldoSebelumnya: parsedPrev,
    saldoSesudahnya: parsedAfter,
    saldoSetelahnya: parsedAfter,
    saldoAkhir: parsedAfter,
    saldo,
    petugasId,
    catatan,
    keterangan: catatan,
    status,
    createdBy: petugasId,
    createdAt,
    updatedAt,
    _norm: true,
    _naturalKey: naturalKey,
  } as any;
}

// Formatter to serialize KeuanganTagihan into Google Sheets TAGIHAN headers
export function formatTagihanForSheet(t: KeuanganTagihan, idx: number) {
  const nominal = Number(t.nominalAsli || t.nominal || 0);
  const diskon = Number(t.diskon || 0);
  const denda = Number(t.denda || 0);
  const totalTagihan = Number(t.totalTagihan || (nominal - diskon + denda));
  const totalBayar = Number(t.totalBayar ?? t.paidAmount ?? 0);
  const sisa = Math.max(0, Number(t.sisaTagihan ?? (totalTagihan - totalBayar)));

  const anyT = t as any;
  const nopdktVal = t.nopdkt || t.nis || t.siswaId || '';
  const tglTagihan = parseDateString(t.tanggalTagihan || t.createdAt) || getTodayJakartaYmd();
  const jtTagihan = parseDateString(t.tanggalJatuhTempo || t.jatuhTempo || tglTagihan) || '';
  const tglBayar = parseDateString(t.paidAt || t.tanggalBayar) || '';
  return {
    TagihanID: t.tagihanId || t.id || generateStructuredTagihanId(tglTagihan, nopdktVal, []),
    nopdkt: nopdktVal,
    NamaSiswa: t.namaSiswa || '',
    Kelas: t.kelasNama || t.kelasId || '',
    KodeBiaya: t.kodeBiaya || t.biayaId || '',
    NamaBiaya: t.namaBiaya || '',
    TahunAjaran: t.tahunAjaranId || anyT.tahunAjaran || '2025/2026',
    Semester: t.semesterId || anyT.semester || 'Ganjil',
    TanggalTagihan: tglTagihan,
    JatuhTempo: jtTagihan,
    Nominal: nominal,
    Diskon: diskon,
    TotalTagihan: totalTagihan,
    TanggalBayar: tglBayar,
    TotalBayar: totalBayar,
    SisaTagihan: sisa,
    Status: t.status || (sisa === 0 ? 'LUNAS' : (totalBayar > 0 ? 'SEBAGIAN' : 'BELUM_BAYAR')),
    Keterangan: cleanKeterangan(t.keterangan || anyT.catatan || '')
  };
}

// Formatter to serialize KeuanganInvoice into Google Sheets PEMBAYARAN headers
export function formatPembayaranForSheet(p: KeuanganInvoice, idx: number) {
  const tglBayar = parseDateString(p.tanggal || p.tglBayar || p.createdAt) || getTodayJakartaYmd();
  const sId = p.siswaId || '';
  return {
    PembayaranID: p.pembayaranId || p.id || generateStructuredPembayaranId(tglBayar, sId, []),
    TagihanID: p.tagihanId || (p.tagihanIds && p.tagihanIds[0]) || '',
    InvoiceID: p.invoiceId || generateStructuredInvoiceId(tglBayar, sId, []),
    SiswaID: sId,
    NamaSiswa: p.namaSiswa || '',
    Kelas: p.namaKelas || p.kelasId || '',
    Tanggal: tglBayar,
    MetodePembayaran: p.metodePembayaran || p.metode || 'CASH',
    Nominal: Number(p.nominal || p.total || 0),
    Status: p.status || 'PAID',
    Catatan: p.catatan || p.keterangan || ''
  };
}

// Formatter to serialize KeuanganTabungan into Google Sheets TABUNGAN headers
export function formatTabunganForSheet(t: KeuanganTabungan, idx: number) {
  const isSetor = t.jenis === 'SETOR' || t.jenisTransaksi === 'SETOR';
  const nom = Number(t.nominal || 0);
  const debit = Number(t.debit ?? (isSetor ? nom : 0));
  const kredit = Number(t.kredit ?? (!isSetor ? nom : 0));
  const anyT = t as any;
  const hasPrev = anyT.saldoSebelumnya !== undefined && anyT.saldoSebelumnya !== null && String(anyT.saldoSebelumnya).trim() !== ''
    || (anyT.SaldoSebelumnya !== undefined && anyT.SaldoSebelumnya !== null && String(anyT.SaldoSebelumnya).trim() !== '');
  const rawAfterCandidate = anyT.saldoSetelahnya ?? anyT.saldoSesudahnya ?? anyT.saldoAkhir ?? anyT.SaldoAkhir;
  const hasAfter = (rawAfterCandidate !== undefined && rawAfterCandidate !== null && String(rawAfterCandidate).trim() !== '')
    || (t.saldo !== undefined && t.saldo !== null && (t.saldo !== 0 || hasPrev));

  let saldoPrev = hasPrev ? parseNumeric(anyT.saldoSebelumnya ?? anyT.SaldoSebelumnya) : 0;
  let saldoAfter: number;
  if (hasAfter) {
    saldoAfter = parseNumeric(rawAfterCandidate ?? t.saldo);
    if (!hasPrev) {
      saldoPrev = isSetor ? saldoAfter - nom : saldoAfter + nom;
    }
  } else if (hasPrev) {
    saldoAfter = isSetor ? saldoPrev + nom : saldoPrev - nom;
  } else {
    saldoAfter = isSetor ? nom : 0;
  }

  const tgl = parseDateString(t.tanggal || t.tglTransaksi || t.createdAt) || getTodayJakartaYmd();
  const sId = t.siswaId || '';
  const tabId = t.tabunganId || t.id || generateStructuredTabunganId(isSetor ? 'SETOR' : 'TARIK', tgl, anyT.nopdkt || sId, []);
  const sName = t.namaSiswa || '';
  const kName = t.namaKelas || t.kelasNama || t.kelasId || t.studentClass || t.kelas || '';

  return {
    No: anyT.no || anyT.No || (idx + 1),
    TabunganID: tabId,
    id: tabId,
    NoPDKT: anyT.NoPDKT || anyT.nopdkt || anyT.noPdkt || ( /^\d+$/.test(String(sId).replace(/^SIS_?/i, '')) ? String(sId).replace(/^SIS_?/i, '').padStart(3, '0') : '' ),
    SiswaID: sId,
    siswaId: sId,
    NISN: t.nisn || '',
    NamaSiswa: sName,
    namaSiswa: sName,
    KelasID: t.kelasId || '',
    NamaKelas: kName,
    Kelas: kName,
    Tanggal: tgl,
    TglTransaksi: tgl,
    Jenis: isSetor ? 'SETOR' : 'TARIK',
    JenisTransaksi: isSetor ? 'SETOR' : 'TARIK',
    Debit: debit,
    Kredit: kredit,
    Nominal: nom,
    saldoSebelumnya: saldoPrev,
    SaldoSebelumnya: saldoPrev,
    SaldoSetelahnya: saldoAfter,
    SaldoSesudahnya: saldoAfter,
    SaldoAkhir: saldoAfter,
    saldoAkhir: saldoAfter,
    Saldo: saldoAfter,
    PetugasID: t.petugasId || t.createdBy || 'Bendahara',
    Keterangan: t.catatan || t.keterangan || (isSetor ? 'Setoran Tabungan' : 'Penarikan Tabungan'),
    Status: t.status || 'SUKSES',
    CreatedAt: t.createdAt || new Date().toISOString(),
    UpdatedAt: t.updatedAt || new Date().toISOString(),
    Catatan: t.catatan || t.keterangan || ''
  };
}

/**
 * Recalculate per-student running saldoSebelumnya & SaldoAkhir in sheet ledger order.
 * Preserves input array order & non-balance fields for safe backfill & sync.
 */
export function recalculateTabunganBalances<T extends Record<string, any>>(
  rows: T[],
  studentsList?: any[]
): {
  rows: T[];
  updatedCount: number;
  studentCount: number;
} {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { rows: [], updatedCount: 0, studentCount: 0 };
  }

  const studentMap = new Map<string, string>();
  (studentsList || []).forEach((s: any) => {
    if (!s) return;
    const rawNp = String(s.NoPDKT || s.NOPDKT || s.nopdkt || s.noPdkt || s.SiswaID || s.id || '').replace(/^'+/, '').replace(/^SIS_?/i, '').trim();
    const npPadded = /^\d+$/.test(rawNp) && rawNp.length < 3 ? rawNp.padStart(3, '0') : rawNp;
    const nisn = String(s.NISN || s.nisn || '').replace(/^'+/, '').trim();
    const canonical = npPadded || nisn || String(s.id || '').trim();
    if (!canonical) return;
    if (rawNp) studentMap.set(`ID:${rawNp.toUpperCase()}`, canonical);
    if (npPadded) studentMap.set(`ID:${npPadded.toUpperCase()}`, canonical);
    if (s.id) studentMap.set(`ID:${String(s.id).trim().toUpperCase()}`, canonical);
    if (s.nis) studentMap.set(`ID:${String(s.nis).trim().toUpperCase()}`, canonical);
    if (nisn) studentMap.set(`NISN:${nisn}`, canonical);
  });

  const resolveCanonicalKey = (r: any, idx: number): string => {
    const rawSid = String(r?.SiswaID ?? r?.siswaId ?? r?.NoPDKT ?? r?.nopdkt ?? '').replace(/^'+/, '').replace(/^SIS_?/i, '').trim();
    const sidPadded = /^\d+$/.test(rawSid) && rawSid.length < 3 ? rawSid.padStart(3, '0') : rawSid;
    const idFromTab = extractStudentIdFromStructuredId(String(r?.TabunganID ?? r?.tabunganId ?? r?.id ?? ''));
    const tabPadded = /^\d+$/.test(idFromTab) && idFromTab.length < 3 ? idFromTab.padStart(3, '0') : idFromTab;
    const nisn = String(r?.NISN ?? r?.nisn ?? '').replace(/^'+/, '').trim();

    return (
      (rawSid && studentMap.get(`ID:${rawSid.toUpperCase()}`)) ||
      (sidPadded && studentMap.get(`ID:${sidPadded.toUpperCase()}`)) ||
      (idFromTab && studentMap.get(`ID:${idFromTab.toUpperCase()}`)) ||
      (tabPadded && studentMap.get(`ID:${tabPadded.toUpperCase()}`)) ||
      (nisn && studentMap.get(`NISN:${nisn}`)) ||
      sidPadded ||
      tabPadded ||
      nisn ||
      `ROW_${idx}`
    );
  };

  const toDateMs = (r: any): number => {
    const ymd = parseDateString(r?.Tanggal ?? r?.tanggal ?? r?.tglTransaksi ?? r?.CreatedAt ?? r?.createdAt ?? '');
    if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return Number.MAX_SAFE_INTEGER;
    const ms = new Date(`${ymd.slice(0, 10)}T00:00:00Z`).getTime();
    return isNaN(ms) ? Number.MAX_SAFE_INTEGER : ms;
  };

  const getJenisOrder = (r: any): number => {
    if (!r) return 1;
    const rawJenis = String(r.Jenis ?? r.jenis ?? r.JenisTransaksi ?? r.jenisTransaksi ?? '').toUpperCase().trim();
    const explicitId = String(r.TabunganID ?? r.tabunganId ?? r.id ?? '').toUpperCase().trim();
    const debitVal = parseNumeric(r.Debit ?? r.debit ?? r.Masuk ?? r.masuk ?? 0);
    const kreditVal = parseNumeric(r.Kredit ?? r.kredit ?? r.Keluar ?? r.keluar ?? 0);
    if (rawJenis.includes('SETOR') || rawJenis.includes('MASUK')) return 0;
    if (
      rawJenis.includes('TARIK') || rawJenis.includes('PENARIKAN') || rawJenis.includes('KELUAR') || rawJenis === 'CR' ||
      explicitId.startsWith('TAR_') || (kreditVal > 0 && debitVal === 0)
    ) {
      return 1;
    }
    return 0;
  };

  const chronologicalOrder = rows
    .map((row, origIdx) => ({
      row,
      origIdx,
      timeMs: row ? toDateMs(row) : Number.MAX_SAFE_INTEGER,
      jenisOrder: getJenisOrder(row),
      noVal: row ? parseNumeric(row.No ?? row.no ?? 0) : 0
    }))
    .sort((a, b) => {
      if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
      if (a.jenisOrder !== b.jenisOrder) return a.jenisOrder - b.jenisOrder;
      if (a.noVal > 0 && b.noVal > 0 && a.noVal !== b.noVal) return a.noVal - b.noVal;
      return a.origIdx - b.origIdx;
    });

  const balances = new Map<string, number>();
  let updatedCount = 0;
  const resultRows: T[] = new Array(rows.length);

  for (const entry of chronologicalOrder) {
    const { row, origIdx } = entry;
    if (!row) {
      resultRows[origIdx] = row;
      continue;
    }

    const key = resolveCanonicalKey(row, origIdx);
    const prevBal = balances.get(key) || 0;

    const status = String(row.Status ?? row.status ?? 'SUKSES').toUpperCase().trim();
    const isVoid = status === 'BATAL' || status === 'DIBATALKAN' || status === 'CANCELLED' || status === 'VOID' || status === 'GAGAL';

    const rawJenis = String(row.Jenis ?? row.jenis ?? row.JenisTransaksi ?? row.jenisTransaksi ?? '').toUpperCase().trim();
    const explicitId = String(row.TabunganID ?? row.tabunganId ?? row.id ?? '').toUpperCase().trim();
    const debitVal = parseNumeric(row.Debit ?? row.debit ?? row.Masuk ?? row.masuk ?? 0);
    const kreditVal = parseNumeric(row.Kredit ?? row.kredit ?? row.Keluar ?? row.keluar ?? 0);
    const nominalVal = parseNumeric(row.Nominal ?? row.nominal ?? 0);

    const isTarik =
      rawJenis.includes('TARIK') || rawJenis.includes('PENARIKAN') || rawJenis.includes('KELUAR') || rawJenis === 'CR' ||
      (!rawJenis.includes('SETOR') && !rawJenis.includes('MASUK') && (explicitId.startsWith('TAR_') || (kreditVal > 0 && debitVal === 0)));

    let afterBal = prevBal;
    if (!isVoid) {
      if (isTarik) {
        const amt = kreditVal > 0 ? kreditVal : (debitVal > 0 ? debitVal : nominalVal);
        afterBal = prevBal - amt;
      } else {
        const amt = debitVal > 0 ? debitVal : (kreditVal > 0 ? kreditVal : nominalVal);
        afterBal = prevBal + amt;
      }
      balances.set(key, afterBal);
    }

    const existingPrevRaw = row.saldoSebelumnya ?? row.SaldoSebelumnya;
    const existingAfterRaw = row.SaldoAkhir ?? row.saldoAkhir;
    const prevBlank = existingPrevRaw === undefined || existingPrevRaw === null || String(existingPrevRaw).trim() === '';
    const afterBlank = existingAfterRaw === undefined || existingAfterRaw === null || String(existingAfterRaw).trim() === '';

    const rawTgl = row.Tanggal ?? row.tanggal ?? row.TglTransaksi ?? row.tglTransaksi;
    const cleanedTgl = rawTgl !== undefined && rawTgl !== null && String(rawTgl).trim() !== ''
      ? parseDateString(rawTgl)
      : '';
    const isValidCleanYmd = Boolean(cleanedTgl && /^\d{4}-\d{2}-\d{2}$/.test(cleanedTgl));
    const dateNeedsFix = isValidCleanYmd && (
      ('Tanggal' in row && String(row.Tanggal ?? '').trim() !== cleanedTgl) ||
      ('tanggal' in row && String(row.tanggal ?? '').trim() !== cleanedTgl) ||
      ('TglTransaksi' in row && String(row.TglTransaksi ?? '').trim() !== cleanedTgl) ||
      ('tglTransaksi' in row && String(row.tglTransaksi ?? '').trim() !== cleanedTgl)
    );

    if (prevBlank || afterBlank || parseNumeric(existingPrevRaw) !== prevBal || parseNumeric(existingAfterRaw) !== afterBal || dateNeedsFix) {
      updatedCount++;
    }

    const nextRow: any = {
      ...row,
      saldoSebelumnya: prevBal,
      SaldoAkhir: afterBal
    };
    if (isValidCleanYmd) {
      if ('Tanggal' in row || !('tanggal' in row)) nextRow.Tanggal = cleanedTgl;
      if ('tanggal' in row) nextRow.tanggal = cleanedTgl;
      if ('TglTransaksi' in row) nextRow.TglTransaksi = cleanedTgl;
      if ('tglTransaksi' in row) nextRow.tglTransaksi = cleanedTgl;
    }
    if ('SaldoSebelumnya' in row) nextRow.SaldoSebelumnya = prevBal;
    if ('saldoAkhir' in row || (row as any)._norm) nextRow.saldoAkhir = afterBal;
    if ('saldoSesudahnya' in row || (row as any)._norm) nextRow.saldoSesudahnya = afterBal;
    if ('saldoSetelahnya' in row || (row as any)._norm) nextRow.saldoSetelahnya = afterBal;
    if ('saldo' in row || (row as any)._norm) nextRow.saldo = afterBal;

    resultRows[origIdx] = nextRow as T;
  }

  return {
    rows: resultRows,
    updatedCount,
    studentCount: balances.size
  };
}

/**
 * Validasi batch penarikan TABUNGAN agar tidak ada siswa yang saldonya menjadi negatif
 * setelah mempertimbangkan urutan kronologis transaksi yang sudah ada + batch baru.
 */
export function validateTabunganBatchTarik(
  existingRows: any[],
  newItems: any[],
  studentsList: any[] = []
): {
  valid: boolean;
  error?: string;
  studentLabel?: string;
  availableBalance?: number;
  requestedAmount?: number;
} {
  if (!Array.isArray(newItems) || newItems.length === 0) {
    return { valid: true };
  }

  const taggedNewIds = new Set<string>();
  const taggedPool = [
    ...(existingRows || []).map((r) => ({ ...r })),
    ...newItems.map((item, idx) => {
      const marker = `__BATCH_NEW_${idx}_${String(item?.TabunganID || item?.tabunganId || item?.id || '').trim()}`;
      taggedNewIds.add(marker);
      return { ...item, __batchMarker: marker };
    })
  ];

  const { rows: simulated } = recalculateTabunganBalances(taggedPool, studentsList);
  for (const row of simulated) {
    const marker = (row as any)?.__batchMarker;
    if (!marker || !taggedNewIds.has(marker)) continue;
    const rawJenis = String(row?.Jenis ?? row?.jenis ?? row?.JenisTransaksi ?? row?.jenisTransaksi ?? '').toUpperCase().trim();
    const rawId = String(row?.TabunganID ?? row?.tabunganId ?? row?.id ?? '').toUpperCase().trim();
    const isTarik = rawJenis.includes('TARIK') || (!rawJenis.includes('SETOR') && rawId.startsWith('TAR_'));
    if (!isTarik) continue;

    const afterBal = Number((row as any).SaldoAkhir ?? (row as any).saldoAkhir ?? 0);
    const prevBal = Number((row as any).saldoSebelumnya ?? (row as any).SaldoSebelumnya ?? 0);
    const reqAmt = parseNumeric(row?.Nominal ?? row?.nominal ?? row?.Kredit ?? row?.kredit ?? 0);
    if (reqAmt <= 0) {
      return {
        valid: false,
        error: `Nominal penarikan untuk ${row?.NamaSiswa || row?.namaSiswa || row?.NoPDKT || 'siswa'} harus lebih besar dari Rp 0.`
      };
    }
    if (afterBal < 0) {
      const label = `${row?.NamaSiswa || row?.namaSiswa || 'Siswa'} (${row?.NoPDKT || row?.nopdkt || row?.SiswaID || '-'})`;
      return {
        valid: false,
        studentLabel: label,
        availableBalance: Math.max(0, prevBal),
        requestedAmount: reqAmt,
        error: `Saldo TABUNGAN ${label} tidak mencukupi. Saldo tersedia pada tanggal tsb: Rp ${Math.max(0, prevBal).toLocaleString('id-ID')}, ditarik: Rp ${reqAmt.toLocaleString('id-ID')}.`
      };
    }
  }

  return { valid: true };
}

/**
 * Konversi tanggal menjadi format kompak TTTTBBDD (misal 2026-07-01 -> 20260701)
 */
export function formatCompactDate(tanggal?: string): string {
  if (!tanggal) {
    return getTodayJakartaYmd().replace(/-/g, '');
  }
  const parsed = parseDateString(tanggal);
  const cleanStr = parsed || String(tanggal).trim();
  const match = cleanStr.match(/(\d{4})[^\d]?(\d{2})[^\d]?(\d{2})/);
  if (match) {
    return `${match[1]}${match[2]}${match[3]}`;
  }
  return cleanStr.replace(/[^0-9]/g, '').slice(0, 8) || getTodayJakartaYmd().replace(/-/g, '');
}

/**
 * Generator ID terstruktur umum tanpa tanggal dan tanpa suffix acak:
 * PREFIX_NOPDKT_nomorUrut (atau PREFIX_nomorUrut jika non-siswa)
 * Nomor urut ke berapa dihitung spesifik per siswa tersebut (akumulasi riwayat transaksi siswa tsb).
 * Contoh:
 * - SETOR ke-1: TAB_001_001
 * - TARIK ke-1: TAR_001_001
 * - TAGIHAN ke-1: TAG_001_001
 * - PEMBAYARAN ke-1: BAY_001_001
 * - INVOICE ke-1: INV_001_001
 * - KAS MASUK ke-1: KM_001_001
 * - KAS KELUAR ke-1: KK_001_001
 */
export function generateStructuredId(
  prefix: string,
  _tanggal?: string,
  nopdkt?: string,
  existingList: Array<any> = [],
  idKey: string = 'id'
): string {
  const strippedNopdkt = nopdkt
    ? String(nopdkt).replace(/^'+/, '').replace(/^SIS_?/i, '').trim().replace(/[^a-zA-Z0-9-]/g, '').toUpperCase()
    : '';
  const cleanNopdkt = /^\d+$/.test(strippedNopdkt) && strippedNopdkt.length < 3
    ? strippedNopdkt.padStart(3, '0')
    : strippedNopdkt;
  const prefixUpper = prefix.trim().toUpperCase();

  let maxSeq = 0;
  let matchCount = 0;
  const existingIdSet = new Set<string>();

  const extractAllIdCandidates = (item: any): string[] => {
    if (!item) return [];
    return [
      item[idKey],
      item.TabunganID,
      item.tabunganId,
      item.TagihanID,
      item.tagihanId,
      item.InvoiceID,
      item.invoiceId,
      item.PembayaranID,
      item.pembayaranId,
      item.KasID,
      item.kasId,
      item.id
    ]
      .filter(v => v !== undefined && v !== null && String(v).trim() !== '' && String(v).trim() !== '-')
      .map(v => String(v).trim().toUpperCase());
  };

  existingList.forEach(item => {
    extractAllIdCandidates(item).forEach(v => existingIdSet.add(v));
  });

  if (cleanNopdkt) {
    // Nomor urut ke berapa sesuai siswa tersebut (ketahuan berapa kali siswa tsb bertransaksi)
    const studentPrefix = `${prefixUpper}_${cleanNopdkt}_`;

    existingList.forEach(item => {
      if (!item) return;
      const allIds = extractAllIdCandidates(item);
      const matchedPrefixId = allIds.find(c => c.startsWith(studentPrefix));
      const matchedGenericPrefixId = allIds.find(c => c.startsWith(`${prefixUpper}_`));
      const rawId = matchedPrefixId || matchedGenericPrefixId || allIds[0] || '';
      const itemNopdktRaw = String(
        item.nopdkt || item.noPdkt || item.NoPDKT || item.nis || item.NIS || item.siswaId || item.SiswaID || ''
      ).replace(/^'+/, '').trim().toUpperCase();
      const itemNopdktClean = itemNopdktRaw.replace(/[^A-Z0-9-]/g, '');

      const isIdMatch = Boolean(matchedPrefixId);
      const isStudentFieldMatch = Boolean(itemNopdktClean && itemNopdktClean === cleanNopdkt);
      const isStudentMatch = isIdMatch || isStudentFieldMatch;

      if (isStudentMatch) {
        // Filter jenis jika transaksi TABUNGAN atau KAS
        const itemJenis = String(item.jenis || item.Jenis || item.jenisTransaksi || item.JenisTransaksi || '').toUpperCase();
        if (prefixUpper === 'TAB' && (itemJenis === 'TARIK' || rawId.startsWith('TAR_'))) return;
        if (prefixUpper === 'TAR' && (itemJenis === 'SETOR' || rawId.startsWith('TAB_') || (!itemJenis && !rawId.startsWith('TAR_')))) return;
        if (prefixUpper === 'KM' && (itemJenis === 'KELUAR' || rawId.startsWith('KK_'))) return;
        if (prefixUpper === 'KK' && (itemJenis === 'MASUK' || rawId.startsWith('KM_') || (!itemJenis && !rawId.startsWith('KK_')))) return;

        matchCount++;
        let parsedSeq = 0;
        if (isIdMatch) {
          const rest = rawId.slice(studentPrefix.length).replace(/^\d{8}_/, '');
          const m = rest.match(/^(\d+)/);
          if (m) parsedSeq = parseInt(m[1], 10) || 0;
        } else {
          const stripped = rawId.replace(/_[A-Z0-9]{4}$/, '');
          const m = stripped.match(/_(\d{1,5})$/);
          if (m) parsedSeq = parseInt(m[1], 10) || 0;
        }
        if (parsedSeq > maxSeq) {
          maxSeq = parsedSeq;
        }
      }
    });

    let nextSeq = Math.max(matchCount + 1, maxSeq + 1, 1);
    let candidate = `${prefixUpper}_${cleanNopdkt}_${String(nextSeq).padStart(3, '0')}`;
    while (existingIdSet.has(candidate.toUpperCase())) {
      nextSeq++;
      candidate = `${prefixUpper}_${cleanNopdkt}_${String(nextSeq).padStart(3, '0')}`;
    }
    return candidate;
  } else {
    // Transaksi non-siswa (misal Buku Kas Umum KM / KK tanpa NOPDKT)
    const basePrefix = `${prefixUpper}_`;

    existingList.forEach(item => {
      if (!item) return;
      const rawId = extractAllIdCandidates(item)[0] || '';

      if (rawId.startsWith(basePrefix)) {
        matchCount++;
        const rest = rawId.slice(basePrefix.length).replace(/^\d{8}_/, '');
        const stripped = rest.replace(/_[A-Z0-9]{4}$/, '');
        const match = stripped.match(/^(?:[A-Z0-9]+_)?(\d+)$/);
        if (match) {
          const parsed = parseInt(match[1], 10);
          if (!isNaN(parsed) && parsed > maxSeq) {
            maxSeq = parsed;
          }
        }
      }
    });

    let nextSeq = Math.max(matchCount + 1, maxSeq + 1, 1);
    let candidate = `${prefixUpper}_${String(nextSeq).padStart(3, '0')}`;
    while (existingIdSet.has(candidate.toUpperCase())) {
      nextSeq++;
      candidate = `${prefixUpper}_${String(nextSeq).padStart(3, '0')}`;
    }
    return candidate;
  }
}

/**
 * Menghasilkan TabunganID otomatis terstruktur:
 * - Kalau SETOR : TAB_NOPDKT_nomor urut (Contoh: TAB_001_001)
 * - Kalau TARIK : TAR_NOPDKT_nomor urut (Contoh: TAR_001_001)
 */
export function generateStructuredTabunganId(
  arg1?: string,
  arg2?: string,
  arg3?: any,
  arg4?: any
): string {
  let jenis = 'SETOR';
  let tanggal = '';
  let nopdkt = '';
  let existingList: any[] = [];

  if (arg1 && (String(arg1).toUpperCase() === 'SETOR' || String(arg1).toUpperCase() === 'TARIK')) {
    jenis = String(arg1).toUpperCase();
    tanggal = arg2 || '';
    nopdkt = typeof arg3 === 'string' ? arg3 : '';
    existingList = Array.isArray(arg4) ? arg4 : (Array.isArray(arg3) ? arg3 : []);
  } else {
    // Pola lama: generateStructuredTabunganId(tanggal, nopdkt, existingList)
    tanggal = arg1 || '';
    nopdkt = typeof arg2 === 'string' ? arg2 : '';
    existingList = Array.isArray(arg3) ? arg3 : [];
    jenis = 'SETOR';
  }

  const prefix = jenis === 'TARIK' ? 'TAR' : 'TAB';
  return generateStructuredId(prefix, tanggal, nopdkt, existingList, 'tabunganId');
}

/**
 * Menghasilkan TagihanID otomatis terstruktur:
 * TAG_NOPDKT_nomor urut (Contoh: TAG_001_001)
 */
export function generateStructuredTagihanId(
  tanggal?: string,
  nopdkt?: string,
  existingList: Array<any> = []
): string {
  return generateStructuredId('TAG', tanggal, nopdkt, existingList, 'tagihanId');
}

/**
 * Menghasilkan InvoiceID otomatis terstruktur:
 * INV_NOPDKT_nomor urut (Contoh: INV_001_001)
 */
export function generateStructuredInvoiceId(
  tanggal?: string,
  nopdkt?: string,
  existingList: Array<any> = []
): string {
  return generateStructuredId('INV', tanggal, nopdkt, existingList, 'invoiceId');
}

/**
 * Menghasilkan PembayaranID otomatis terstruktur:
 * BAY_NOPDKT_nomor urut (Contoh: BAY_001_001)
 */
export function generateStructuredPembayaranId(
  tanggal?: string,
  nopdkt?: string,
  existingList: Array<any> = []
): string {
  return generateStructuredId('BAY', tanggal, nopdkt, existingList, 'pembayaranId');
}

/**
 * Menghasilkan KasID otomatis terstruktur untuk Buku Kas:
 * - Kas Masuk : KM_NOPDKT_nomor urut (Contoh: KM_001_001) atau KM_001 jika umum
 * - Kas Keluar: KK_NOPDKT_nomor urut (Contoh: KK_001_001) atau KK_001 jika umum
 */
export function generateStructuredKasId(
  jenis: 'MASUK' | 'KELUAR' | string = 'MASUK',
  tanggal?: string,
  existingList: Array<any> = [],
  nopdkt?: string
): string {
  const prefix = String(jenis).toUpperCase() === 'KELUAR' ? 'KK' : 'KM';
  return generateStructuredId(prefix, tanggal, nopdkt, existingList, 'KasID');
}

// Helper to resolve official KelasID (A4..A6, B7..B9, C10..C12, or A4-A6/B7-B9/C10-C12) from Target_Kelas string
export function resolveBiayaKelasId(targetKelas: string, existingKelasId = ''): string {
  const explicit = String(existingKelasId || '').trim();
  const clean = String(targetKelas || '').trim();
  if (!clean || /semua/i.test(clean)) return '';
  if (explicit) return explicit;
  const lower = clean.toLowerCase();
  if (lower.includes('paket a')) return 'A4-A6';
  if (lower.includes('paket b')) return 'B7-B9';
  if (lower.includes('paket c')) return 'C10-C12';
  const num = parseInt(clean.replace(/\D/g, ''), 10);
  if (!isNaN(num)) {
    if (num >= 4 && num <= 6) return `A${num}`;
    if (num >= 7 && num <= 9) return `B${num}`;
    if (num >= 10 && num <= 12) return `C${num}`;
  }
  return '';
}

// Formatter to serialize KeuanganBiaya into Google Sheets BIAYA headers (17 kolom resmi)
export function formatBiayaForSheet(b: any, idx: number) {
  const nom = parseNumeric(b?.nominal ?? b?.Nominal ?? 0);
  const rawStat = String(b?.status || b?.Status || '').trim().toUpperCase();
  const stat =
    rawStat === 'AKTIF' || rawStat === 'NONAKTIF'
      ? rawStat
      : rawStat.includes('NON')
      ? 'NONAKTIF'
      : b?.aktif === false
      ? 'NONAKTIF'
      : 'AKTIF';
  const rawSiswaId = String(b?.siswaId ?? b?.SiswaID ?? '').trim();
  const cleanSiswaId = rawSiswaId === '-' ? '' : rawSiswaId;
  const targetKelas = String(
    b?.targetKelas || b?.Target_Kelas || b?.TargetKelas || b?.kelasNama || b?.kelas || 'Semua Kelas'
  ).trim();
  const kelasId = resolveBiayaKelasId(targetKelas, b?.kelasId || b?.KelasID || '');
  return {
    No: idx + 1,
    BiayaID: b?.biayaId || b?.BiayaID || b?.id || `BYA_${idx + 1}`,
    KodeBiaya: b?.kodeBiaya || b?.KodeBiaya || b?.kode || `BYA-${String(idx + 1).padStart(3, '0')}`,
    NamaBiaya: b?.namaBiaya || b?.NamaBiaya || b?.namaPos || b?.nama || '',
    Kategori: String(b?.kategori ?? b?.Kategori ?? '').trim(),
    Jenjang: String(b?.jenjang ?? b?.Jenjang ?? '').trim(),
    Target_Kelas: targetKelas || 'Semua Kelas',
    KelasID: kelasId,
    SiswaID: cleanSiswaId,
    NamaSiswa: cleanSiswaId ? (b?.namaSiswa || b?.NamaSiswa || 'Semua Siswa') : 'Semua Siswa',
    Nominal: nom,
    Periode: b?.periode || b?.Periode || b?.frekuensi || 'Bulanan',
    Wajib: b?.wajib || b?.Wajib || (rawStat === 'WAJIB' || rawStat === 'SUKARELA' || rawStat === 'PILIHAN' ? b?.status : 'Wajib'),
    Status: stat,
    Keterangan: b?.keterangan ?? b?.Keterangan ?? '',
    CreatedAt: b?.createdAt || b?.CreatedAt || new Date().toISOString(),
    UpdatedAt: b?.updatedAt || b?.UpdatedAt || new Date().toISOString(),
  };
}

// Normalizer for Sheet BIAYA / Excel / TSV
// Header resmi: No | BiayaID | KodeBiaya | NamaBiaya | Kategori | Jenjang | Target_Kelas | KelasID | SiswaID | NamaSiswa | Nominal | Periode | Wajib | Status | Keterangan | CreatedAt | UpdatedAt
export function normalizeBiayaRow(item: any, idx: number): KeuanganBiaya {
  if (!item) item = {};
  const id = String(item.BiayaID || item.biayaId || item.id || item.kode || `BYA_${idx + 1}`).trim();
  const kodeBiaya = String(item.KodeBiaya || item.kodeBiaya || item.kode || item.BiayaID || item.id || `BYA-${String(idx + 1).padStart(3, '0')}`).trim();
  const namaBiaya = String(item.NamaBiaya || item.namaBiaya || item.namaPos || item.nama || item.posBiaya || `Pos Biaya ${idx + 1}`).trim();

  const rawNominal = item.Nominal ?? item.nominal ?? item.tarif ?? item.jumlah ?? 0;
  const nominal = parseNumeric(rawNominal);

  const kategori = String(item.Kategori ?? item.kategori ?? '').trim();
  const jenjang = String(item.Jenjang ?? item.jenjang ?? '').trim();
  const targetKelas = String(item.Target_Kelas || item.targetKelas || item.TargetKelas || item.kelas || item.kelasNama || 'Semua Kelas').trim();
  const kelasId = resolveBiayaKelasId(targetKelas, item.KelasID || item.kelasId || '');
  const rawSiswaId = String(item.SiswaID ?? item.siswaId ?? '').trim();
  const siswaId = rawSiswaId === '-' ? '' : rawSiswaId;
  const namaSiswa = String(item.NamaSiswa || item.namaSiswa || 'Semua Siswa').trim();
  const periode = String(item.Periode || item.periode || item.frekuensi || 'Bulanan').trim();
  const wajib = String(item.Wajib || item.wajib || item.statusWajib || 'Wajib').trim();
  const statusRaw = String(item.Status || item.status || (item.aktif !== false ? 'AKTIF' : 'NONAKTIF')).toUpperCase();
  const status = statusRaw.includes('NON') ? 'NONAKTIF' : 'AKTIF';
  const keterangan = String(item.Keterangan ?? item.keterangan ?? item.deskripsi ?? '').trim();

  return {
    id,
    biayaId: id,
    kodeBiaya,
    nama: namaBiaya,
    namaBiaya,
    kategori,
    jenjang,
    targetKelas,
    kelasId,
    kelasNama: targetKelas,
    siswaId,
    namaSiswa: siswaId ? namaSiswa : 'Semua Siswa',
    nominal,
    periode,
    wajib,
    status,
    aktif: status === 'AKTIF',
    keterangan,
    createdAt: parseDateString(item.CreatedAt || item.createdAt) || new Date().toISOString().slice(0, 10),
    updatedAt: parseDateString(item.UpdatedAt || item.updatedAt) || new Date().toISOString().slice(0, 10),
  };
}

export function normalizeMasterTarifItem(item: any, idx: number) {
  const norm = normalizeBiayaRow(item, idx);
  return {
    ...norm,
    id: norm.id || norm.biayaId,
    kode: norm.kodeBiaya || norm.id || `BYA-${String(idx + 1).padStart(3, '0')}`,
    namaPos: norm.namaBiaya || norm.nama || `Pos Biaya ${idx + 1}`,
    nama: norm.namaBiaya || norm.nama,
    frekuensi: norm.periode || 'Bulanan',
    nominal: Number(norm.nominal) || 0,
    kelas: norm.targetKelas || 'Semua Kelas',
    status: norm.wajib || 'Wajib',
    kategori: norm.kategori || '',
    jenjang: norm.jenjang || '',
  };
}

// Normalizer for Sheet KAS / Buku Kas Umum
// Header resmi: KasID | Tanggal | Jenis | Kategori | Keterangan | Nominal | Petugas | Referensi
export function normalizeKasRow(item: any, idx: number): KeuanganKas {
  if (!item) item = {};
  const explicitId = String(item.KasID || item.kasId || item.id || item.NoTransaksi || '').trim();
  const tanggal = parseDateString(item.Tanggal || item.tanggal || item.CreatedAt || item.createdAt) || new Date().toISOString().slice(0, 10);
  const rawJenis = String(item.Jenis || item.jenis || item.Tipe || item.tipe || '').toUpperCase().trim();
  const rawDebit = parseNumeric(item.Debit ?? item.debit ?? item.Masuk ?? item.masuk ?? 0);
  const rawKredit = parseNumeric(item.Kredit ?? item.kredit ?? item.Keluar ?? item.keluar ?? 0);

  let jenis: 'MASUK' | 'KELUAR' = 'MASUK';
  const idUpper = explicitId.toUpperCase();
  if (rawJenis.includes('KELUAR') || rawJenis.includes('PENGELUARAN') || rawJenis.includes('TAGIHAN') || idUpper.startsWith('KK_') || idUpper.includes('TGH') || idUpper.includes('OUT')) {
    jenis = 'KELUAR';
  } else if (rawJenis.includes('MASUK') || rawJenis.includes('PENERIMAAN') || rawJenis.includes('BAYAR') || idUpper.startsWith('KM_') || idUpper.includes('BYR') || idUpper.includes('INV') || idUpper.includes('IN')) {
    jenis = 'MASUK';
  } else if (rawKredit > 0 && rawDebit === 0) {
    jenis = 'KELUAR';
  }

  const rawNomDirect = parseNumeric(item.Nominal ?? item.nominal ?? 0);
  const rawSideNominal = jenis === 'MASUK' ? rawDebit : rawKredit;
  const rawJumlahNominal = parseNumeric(item.Jumlah ?? item.jumlah ?? 0);
  const nominal = rawNomDirect > 0 && rawSideNominal > 0
    ? Math.max(rawNomDirect, rawSideNominal)
    : (rawNomDirect > 0 ? rawNomDirect : (rawSideNominal > 0 ? rawSideNominal : rawJumlahNominal));
  const kategori = String(item.Kategori || item.kategori || (jenis === 'MASUK' ? 'Pembayaran Siswa' : 'Tagihan Biaya Siswa')).trim();
  const keterangan = String(item.Keterangan || item.keterangan || item.Uraian || item.uraian || item.Catatan || item.catatan || 'Transaksi Kas').trim();
  const petugas = String(item.Petugas || item.petugas || item.PetugasID || item.petugasId || (jenis === 'MASUK' ? 'Kasir Keuangan' : 'Bendahara Sekolah')).trim();
  const referensi = String(item.Referensi || item.referensi || item.NoBukti || item.noBukti || '-').trim();
  const saldo = parseNumeric(item.Saldo ?? item.saldo ?? 0);
  const rawNopdktTok = String(
    item.NoPDKT || item.nopdkt || item.SiswaID || item.siswaId || extractStudentIdFromStructuredId(referensi) || ''
  ).replace(/^'+/, '').replace(/^SIS_?/i, '').trim().replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();
  const rawNopdktKas = /^\d+$/.test(rawNopdktTok) && rawNopdktTok.length < 3
    ? rawNopdktTok.padStart(3, '0')
    : rawNopdktTok;
  const kasPrefix = jenis === 'KELUAR' ? 'KK' : 'KM';
  const id = (explicitId && !explicitId.startsWith('remote_'))
    ? explicitId
    : (rawNopdktKas ? `${kasPrefix}_${rawNopdktKas}_${String(idx + 1).padStart(3, '0')}` : `${kasPrefix}_${String(idx + 1).padStart(3, '0')}`);

  return {
    id,
    tanggal,
    kategori,
    jenis,
    nominal,
    keterangan,
    petugas,
    referensi,
    saldo,
    createdAt: parseDateString(item.CreatedAt || item.createdAt) || tanggal
  };
}

export function deduplicateKasList(list: any[]): KeuanganKas[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  const map = new Map<string, KeuanganKas>();
  list.forEach((raw, idx) => {
    if (!raw) return;
    const item = normalizeKasRow(raw, idx);
    const key = `${item.id}__${item.tanggal}__${item.jenis}__${item.nominal}`;
    if (!map.has(item.id) && !map.has(key)) {
      map.set(item.id, item);
    }
  });
  return Array.from(map.values());
}

/**
 * Universal matcher for finance records (Tagihan, Pembayaran, Tabungan) with student profile.
 * Supports NoPDKT, NIS, NISN, SiswaID, structured ID codes (e.g. TGH_005_...), and full name matching.
 */
export function isStudentFinanceMatch(row: any, student: any): boolean {
  if (!row || !student) return false;

  const to3Digits = (val: any): string => {
    if (!val) return '';
    const d = String(val).replace(/\D/g, '');
    return d.length < 3 ? d.padStart(3, '0') : d;
  };

  // Student identifiers
  const sId = String(student.id || '').replace(/^SIS_/, '').trim().toLowerCase();
  const sIdClean = sId.replace(/\D/g, '');
  const sId3 = to3Digits(sId);

  const sNopdkt = String(student.nopdkt || student.noPdkt || student.NoPDKT || student.nis || '').trim();
  const sNopdktClean = sNopdkt.replace(/\D/g, '');
  const sNopdkt3 = to3Digits(sNopdkt);

  const sNisn = String(student.nisn || student.NISN || '').replace(/\D/g, '').trim();
  const sNisnNoZero = sNisn.replace(/^0+/, '');

  const sClass = normalizeClassName(student.class || student.kelas || student.rombel || student.KelasSaatini || '');
  const sClassDigits = sClass.replace(/\D/g, '');

  const sReg = String(student.registrationCode || student.no_pendaftaran || student.NoPendaftaran || student.noDaftar || '').trim();
  const sRegClean = sReg.replace(/\D/g, '');
  const sReg3 = to3Digits(sReg);

  // Row identifiers
  const rSiswaId = String(row.SiswaID || row.siswaId || row.studentId || row.idSiswa || '').replace(/^SIS_/, '').trim().toLowerCase();
  const rSiswaIdClean = rSiswaId.replace(/\D/g, '');
  const rSiswaId3 = to3Digits(rSiswaId);

  const rNopdkt = String(row.NoPDKT || row.nopdkt || row.noPdkt || row.NoPdkt || row['Kode PDKT'] || row.NoPendaftaran || row.no_pendaftaran || '').trim();
  const rNopdktClean = rNopdkt.replace(/\D/g, '');
  const rNopdkt3 = to3Digits(rNopdkt);

  const rNis = String(row.nis || row.NIS || '').replace(/\D/g, '').trim();
  const rNisClean = rNis.replace(/\D/g, '');
  const rNis3 = to3Digits(rNis);

  const rNisn = String(row.nisn || row.NISN || '').replace(/\D/g, '').trim();
  const rNisnNoZero = rNisn.replace(/^0+/, '');

  const rClass = normalizeClassName(row.Kelas || row.kelas || row.NamaKelas || row.rombel || row.class || row.StudentClass || row.studentClass || '');
  const rClassDigits = rClass.replace(/\D/g, '');

  // Structured ID code (e.g., TGH_061_20250701_001 -> 061 or BYR_008_... -> 008)
  const codeMatch = String(row.TagihanID || row.tagihanId || row.PembayaranID || row.pembayaranId || row.TabunganID || row.tabunganId || row.id || '').match(/^(?:TGH|TAG|BYR|BAY|INV|TAB|TAR|SIS)_([A-Za-z0-9]+)/i);
  const codeFromId = codeMatch ? codeMatch[1].toLowerCase() : '';
  const codeClean = codeFromId.replace(/\D/g, '');
  const code3 = to3Digits(codeFromId);

  // =========================================================================
  // STEP 0: CONFLICT DISQUALIFICATION (FAIL FAST!)
  // Jika row dan profil siswa sama-sama mencantumkan identitas tapi NILAINYA BERBEDA,
  // maka PASTI BUKAN siswa yang sama (Contoh: INTAN NoPDKT 061 vs INTAN NoPDKT 008).
  // Dilarang keras melanjutkan ke pencocokan nama bila identitas utama bertentangan!
  // =========================================================================

  // 0a. Konflik NISN (min 6 digit)
  if (sNisn.length >= 6 && rNisn.length >= 6) {
    if (sNisn !== rNisn && sNisnNoZero !== rNisnNoZero) {
      return false;
    }
  }

  // 0b. Konflik NoPDKT / NIS
  if (sNopdktClean && rNopdktClean) {
    if (sNopdktClean !== rNopdktClean && sNopdkt3 !== rNopdkt3) {
      return false;
    }
  }

  // 0c. Konflik kode pada TagihanID / PembayaranID (misal ID berkode 008 padahal student 061)
  if (codeClean && (sNopdktClean || sIdClean)) {
    const studentCodes = [sNopdktClean, sNopdkt3, sIdClean, sId3, sRegClean, sReg3].filter(Boolean);
    const rowCodes = [codeClean, code3].filter(Boolean);
    if (codeClean.length <= 4 && rowCodes.length > 0 && studentCodes.length > 0) {
      if (!studentCodes.some(sc => rowCodes.includes(sc))) {
        return false;
      }
    }
  }

  // 0d. Konflik SiswaID
  if (rSiswaIdClean && sIdClean && rSiswaIdClean.length >= 2 && sIdClean.length >= 2) {
    if (rSiswaIdClean !== sIdClean && rSiswaId3 !== sId3) {
      return false;
    }
  }

  // 0e. Konflik Tingkat Kelas (misal Kelas 10 vs Kelas 9)
  // PENTING: Siswa sah memiliki riwayat tagihan/kwitansi dari kelas sebelumnya (misal riwayat Kelas 8 saat sudah Kelas 9).
  // Jika terdapat kecocokan identitas unik positif (NoPDKT, NISN, SiswaID, atau kode ID transaksi),
  // maka riwayat kelas sebelumnya tetap dipertahankan.
  // Diskualifikasi kelas HANYA berlaku bila TIDAK ada ID unik yang cocok positif (hanya nama/data lemah).
  const hasPositiveId = (
    (sNisn.length >= 6 && rNisn.length >= 6 && (sNisn === rNisn || sNisnNoZero === rNisnNoZero)) ||
    (sNopdktClean && rNopdktClean && (sNopdktClean === rNopdktClean || (sNopdkt3 && sNopdkt3 === rNopdkt3))) ||
    (rSiswaId && (rSiswaId === sId || rSiswaIdClean === sIdClean || (rSiswaId3 && rSiswaId3 === sId3))) ||
    (codeClean && (sNopdktClean || sIdClean) && [sNopdktClean, sNopdkt3, sIdClean, sId3, sRegClean, sReg3].filter(Boolean).includes(codeClean))
  );

  if (!hasPositiveId && sClassDigits && rClassDigits && sClassDigits !== rClassDigits) {
    return false;
  }

  // =========================================================================
  // STEP 1: POSITIVE IDENTIFIER MATCH
  // =========================================================================

  // 1a. NISN cocok
  if (sNisn.length >= 6 && rNisn.length >= 6) {
    if (sNisn === rNisn || sNisnNoZero === rNisnNoZero) {
      return true;
    }
  }

  // 1b. NoPDKT / NIS cocok
  if (sNopdktClean && rNopdktClean) {
    if (sNopdktClean === rNopdktClean || (sNopdkt3 && sNopdkt3 === rNopdkt3)) {
      return true;
    }
  }

  // 1c. SiswaID cocok
  if (rSiswaId && (rSiswaId === sId || rSiswaIdClean === sIdClean || (rSiswaId3 && rSiswaId3 === sId3))) {
    return true;
  }

  // 1d. Kode embedded ID cocok
  if (codeClean && (sNopdktClean || sIdClean)) {
    const studentCodes = [sNopdktClean, sNopdkt3, sIdClean, sId3].filter(Boolean);
    if (studentCodes.includes(codeClean) || (code3 && studentCodes.includes(code3))) {
      return true;
    }
  }

  // =========================================================================
  // STEP 2: PENYAMAAN NAMA DINONAKTIFKAN
  // Dilarang mencocokkan berdasarkan NamaSiswa karena terdapat siswa dengan nama sama.
  // =========================================================================
  return false;
}

export interface StudentFinanceSummary {
  tagihan: any[];
  pembayaran: any[];
  tabungan: {
    saldo: number;
    riwayat: any[];
  };
  totalTagihan: number;
  totalBayar: number;
  sisaTagihan: number;
  isLunas: boolean;
  unpaidCount: number;
}

/**
 * Universal single source of truth for student finance data across Portal Siswa, Portal Orang Tua, and Admin.
 * Guarantees 100% reconciliation and zero discrepancy.
 */
export function getStudentFinanceData(student: any, studentsList?: any[]): StudentFinanceSummary {
  if (!student) {
    return {
      tagihan: [],
      pembayaran: [],
      tabungan: { saldo: 0, riwayat: [] },
      totalTagihan: 0,
      totalBayar: 0,
      sisaTagihan: 0,
      isLunas: true,
      unpaidCount: 0
    };
  }

  // 1. Tagihan (Bills)
  const allRawTagihan = [
    ...((db.get('keuangan_tagihan') as any[]) || []),
    ...((db.get('TAGIHAN') as any[]) || []),
    ...((db.get('tagihan') as any[]) || []),
    ...((db.get('bills') as any[]) || [])
  ];

  const tagihanMap = new Map<string, any>();
  allRawTagihan.forEach((raw, idx) => {
    if (!isStudentFinanceMatch(raw, student)) return;
    const norm = normalizeTagihanRow(raw, idx, studentsList);
    const key = norm.id && !norm.id.startsWith('TGH_ROW_')
      ? norm.id
      : (norm.kodeBiaya ? `${norm.kodeBiaya}_${norm.periode || norm.jatuhTempo}` : `${norm.namaBiaya}_${norm.jatuhTempo}_${norm.nominalAsli}`);
    
    if (!tagihanMap.has(key)) {
      const total = Number(norm.totalTagihan ?? norm.nominalAsli ?? norm.nominal ?? 0);
      const bayar = Number(norm.totalBayar ?? norm.paidAmount ?? 0);
      const sisa = norm.sisaTagihan !== undefined ? Number(norm.sisaTagihan) : Math.max(0, total - bayar);
      const statusRaw = String(norm.status || '').toUpperCase();
      const status = statusRaw.includes('LUNAS') || sisa <= 0 ? 'Lunas' : bayar > 0 ? 'Sebagian' : 'Belum Bayar';

      tagihanMap.set(key, {
        id: norm.id || key,
        tagihanId: norm.id || key,
        judul: norm.namaBiaya || 'Tagihan Biaya Siswa',
        namaBiaya: norm.namaBiaya || 'Tagihan Biaya Siswa',
        kodeBiaya: norm.kodeBiaya || '',
        nominal: total,
        totalTagihan: total,
        totalBayar: bayar,
        paidAmount: bayar,
        sisaTagihan: Math.max(0, sisa),
        jatuhTempo: norm.jatuhTempo || norm.tanggalJatuhTempo || '-',
        tanggal: norm.tanggalTagihan || '-',
        periode: norm.periode || '-',
        tahunAjaran: norm.tahunAjaranId || '2025/2026',
        semester: norm.semesterId || 'Ganjil',
        status,
        keterangan: norm.keterangan || '',
        raw: norm
      });
    }
  });
  const myTagihan = Array.from(tagihanMap.values());

  // 2. Pembayaran (Payments & Receipts)
  const allRawPembayaran = [
    ...((db.get('keuangan_pembayaran') as any[]) || []),
    ...((db.get('keuangan_invoices') as any[]) || []),
    ...((db.get('PEMBAYARAN') as any[]) || []),
    ...((db.get('INVOICE') as any[]) || []),
    ...((db.get('pembayaran') as any[]) || []),
    ...((db.get('payments') as any[]) || [])
  ];

  const pembayaranMap = new Map<string, any>();
  allRawPembayaran.forEach((raw, idx) => {
    if (!isStudentFinanceMatch(raw, student)) return;
    const norm = normalizePembayaranRow(raw, idx, studentsList);
    const key = (norm as any)._naturalKey || (norm.pembayaranId && !norm.pembayaranId.startsWith('remote_') ? norm.pembayaranId : '') || norm.invoiceId || norm.id || `BYR_${norm.siswaId}_${norm.tanggal}_${norm.total}_${idx}`;
    
    if (!pembayaranMap.has(key)) {
      const payNote = norm.catatan || norm.keterangan || 'Biaya Pendidikan';
      pembayaranMap.set(key, {
        id: norm.id || key,
        pembayaranId: norm.pembayaranId || norm.id,
        invoiceId: norm.invoiceId || norm.pembayaranId || norm.id,
        noKwitansi: norm.invoiceId || norm.pembayaranId || norm.id || 'KW-SAH',
        siswaId: norm.siswaId || student?.nopdkt || student?.id || '',
        namaSiswa: norm.namaSiswa && !String(norm.namaSiswa).startsWith('Siswa (') ? norm.namaSiswa : (student?.name || norm.namaSiswa || '-'),
        namaKelas: norm.namaKelas || student?.class || '-',
        kelasId: norm.kelasId || norm.namaKelas || student?.class || '-',
        namaBiaya: payNote,
        catatan: payNote,
        keterangan: payNote,
        nominal: Number(norm.total ?? norm.nominal ?? 0),
        total: Number(norm.total ?? norm.nominal ?? 0),
        tanggal: norm.tanggal || norm.tglBayar || '-',
        tglBayar: norm.tglBayar || norm.tanggal || '-',
        metode: norm.metodePembayaran || norm.metode || 'Tunai (Kasir)',
        petugas: norm.petugasId || norm.createdBy || 'Bendahara Sekolah',
        petugasKasir: norm.petugasId || norm.createdBy || 'Bendahara Sekolah',
        createdBy: norm.createdBy || norm.petugasId || 'Bendahara Sekolah',
        items: norm.items,
        status: 'Sah / Lunas',
        raw: norm
      });
    }
  });
  const myPembayaran = Array.from(pembayaranMap.values()).sort((a, b) => {
    const timeA = parseDateSafe(a.tanggal || a.raw?.createdAt || a.raw?.tglBayar);
    const timeB = parseDateSafe(b.tanggal || b.raw?.createdAt || b.raw?.tglBayar);
    if (timeA !== timeB) return timeB - timeA;
    return String(b.invoiceId || b.id || '').localeCompare(String(a.invoiceId || a.id || ''));
  });

  // 3. Tabungan (Savings)
  const allRawTabungan = [
    ...((db.get('keuangan_tabungan') as any[]) || []),
    ...((db.get('TABUNGAN') as any[]) || []),
    ...((db.get('tabungan') as any[]) || []),
    ...((db.get('savings') as any[]) || []),
    ...((db.get('tabungan_siswa') as any[]) || [])
  ];

  const tabunganMap = new Map<string, any>();
  allRawTabungan.forEach((raw, idx) => {
    if (!isStudentFinanceMatch(raw, student)) return;
    const norm = normalizeTabunganRow(raw, idx, studentsList);
    const key = norm.id && !norm.id.startsWith('TAB_')
      ? norm.id
      : `${norm.tanggal}_${norm.nominal}_${norm.jenis}_${(norm.catatan || '').toLowerCase().slice(0, 15)}`;
    if (!tabunganMap.has(key)) {
      const isSetor = norm.jenis === 'SETOR';
      const resolvedNote = String(norm.catatan || (norm as any).keterangan || '').trim() || (isSetor ? 'Setoran Tabungan' : 'Penarikan Tabungan');
      tabunganMap.set(key, {
        id: norm.id || key,
        jenis: norm.jenis,
        isSetor,
        nominal: norm.nominal,
        tanggal: norm.tanggal || '-',
        catatan: resolvedNote,
        keterangan: resolvedNote,
        saldoSetelah: norm.saldo || 0,
        petugas: norm.petugasId || 'Bendahara'
      });
    }
  });
  const tabRiwayat = Array.from(tabunganMap.values()).sort((a, b) => {
    const timeA = parseDateSafe(a.tanggal);
    const timeB = parseDateSafe(b.tanggal);
    if (timeA !== timeB) return timeB - timeA;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });

  let tabSaldo = 0;
  tabRiwayat.forEach(item => {
    if (item.isSetor) tabSaldo += item.nominal;
    else tabSaldo -= item.nominal;
  });
  tabSaldo = Math.max(0, tabSaldo);

  // Summaries
  const totalTagihan = myTagihan.reduce((s, t) => s + Number(t.totalTagihan || t.nominal || 0), 0);
  const totalBayarDariTagihan = myTagihan.reduce((s, t) => s + Number(t.totalBayar || 0), 0);
  const totalBayarDariKwitansi = myPembayaran.reduce((s, p) => s + Number(p.nominal || 0), 0);
  const totalBayar = Math.max(totalBayarDariTagihan, totalBayarDariKwitansi);
  const unpaid = myTagihan.filter(t => t.status !== 'Lunas' && t.status !== 'PAID' && t.status !== 'LUNAS' && Number(t.sisaTagihan) > 0);
  const sisaTagihan = unpaid.reduce((s, t) => s + Number(t.sisaTagihan || 0), 0);
  const isLunas = myTagihan.length === 0 || unpaid.length === 0 || sisaTagihan <= 0;

  return {
    tagihan: myTagihan,
    pembayaran: myPembayaran,
    tabungan: { saldo: tabSaldo, riwayat: tabRiwayat },
    totalTagihan,
    totalBayar,
    sisaTagihan,
    isLunas,
    unpaidCount: unpaid.length
  };
}


