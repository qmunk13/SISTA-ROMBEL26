import { parseNumeric } from './keuanganNormalizers';

const JAKARTA_TZ = 'Asia/Jakarta';

function formatJakartaYmd(date: Date): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: JAKARTA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  } catch {
    const jakartaMs = date.getTime() + 7 * 60 * 60 * 1000;
    const jDate = new Date(jakartaMs);
    const y = jDate.getUTCFullYear();
    const m = String(jDate.getUTCMonth() + 1).padStart(2, '0');
    const d = String(jDate.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

export function getTodayJakartaYmd(): string {
  return formatJakartaYmd(new Date());
}

/**
 * Normalizes Google Sheet dates (plain YYYY-MM-DD, DD/MM/YYYY, Excel serial, or ISO UTC timestamps
 * like '2025-06-27T17:00:00.000Z') to Asia/Jakarta YYYY-MM-DD without off-by-one day shifts.
 */
export function parseDateJakarta(val: any): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    return formatJakartaYmd(val);
  }
  if (typeof val === 'number') {
    if (val > 20000 && val < 70000) {
      const utcDays = Math.floor(val - 25569);
      const d = new Date(utcDays * 86400 * 1000);
      if (!isNaN(d.getTime())) {
        const y = d.getUTCFullYear();
        const m = String(d.getUTCMonth() + 1).padStart(2, '0');
        const day = String(d.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      }
    }
    return '';
  }

  const str = String(val).trim();
  if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';

  // ISO datetime with time & offset/Z (e.g. "2025-06-27T17:00:00.000Z") -> convert using Asia/Jakarta
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
    const parsedIso = new Date(str);
    if (!isNaN(parsedIso.getTime())) {
      return formatJakartaYmd(parsedIso);
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }

  // YYYY-MM-DD or YYYY/MM/DD
  const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
  }

  const ymdPrefixMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})\b/);
  if (ymdPrefixMatch) {
    return `${ymdPrefixMatch[1]}-${ymdPrefixMatch[2].padStart(2, '0')}-${ymdPrefixMatch[3].padStart(2, '0')}`;
  }

  const parsed = new Date(str);
  if (!isNaN(parsed.getTime()) && str.length >= 8) {
    return formatJakartaYmd(parsed);
  }

  return '';
}

export function normalizeNoPdktToken(raw: any): string {
  const cleaned = String(raw ?? '')
    .replace(/^'+/, '')
    .replace(/^SIS_?/i, '')
    .trim()
    .replace(/[^a-zA-Z0-9-]/g, '')
    .toUpperCase();
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned) && cleaned.length < 3) {
    return cleaned.padStart(3, '0');
  }
  return cleaned;
}

export function extractNopdktForKas(row: any, ...refCandidates: string[]): string {
  const direct = normalizeNoPdktToken(
    row?.NoPDKT ?? row?.nopdkt ?? row?.NoPdkt ?? row?.noPdkt ??
    row?.SiswaID ?? row?.siswaId ?? row?.NIS ?? row?.nis ?? ''
  );
  if (direct) return direct;

  for (const ref of refCandidates) {
    const m = String(ref || '').trim().match(/^(?:TAG|TGH|BAY|BYR|INV|TAB|TAR|KM|KK)_([A-Za-z0-9]+)_/i);
    if (m && m[1]) {
      const tok = normalizeNoPdktToken(m[1]);
      if (tok) return tok;
    }
  }
  return '';
}

export function isTagihanDerivedKasEntry(row: any): boolean {
  const rawId = String(row?.KasID || row?.kasId || row?.id || '').trim().toUpperCase();
  const kRef = String(row?.Referensi || row?.referensi || '').trim().toUpperCase();
  const ket = String(row?.Keterangan || row?.keterangan || '').trim();
  const isKeluar = String(row?.Jenis || row?.jenis || '').toUpperCase().includes('KELUAR') || rawId.startsWith('KK_');
  return (
    kRef.startsWith('TAG_') ||
    kRef.startsWith('TGH_') ||
    rawId.startsWith('KAS_TGH_') ||
    (isKeluar && /^Tagihan:\s*/i.test(ket))
  );
}

export function isDerivedKasEntry(row: any): boolean {
  const rawId = String(row?.KasID || row?.kasId || row?.id || '').trim().toUpperCase();
  const kRef = String(row?.Referensi || row?.referensi || rawId).trim().toUpperCase();
  return (
    kRef.startsWith('TAG_') ||
    kRef.startsWith('TGH_') ||
    kRef.startsWith('BAY_') ||
    kRef.startsWith('BYR_') ||
    kRef.startsWith('INV_') ||
    rawId.startsWith('KAS_TGH_') ||
    rawId.startsWith('KAS_BYR_') ||
    isTagihanDerivedKasEntry(row)
  );
}

export function extractDerivedRefsFromText(text: any): string[] {
  const str = String(text || '').trim().toUpperCase();
  if (!str) return [];
  const matches = str.match(/\b(?:TAG|TGH|BAY|BYR|INV)_[A-Z0-9]+_[A-Z0-9_]+\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

export class KasIdAllocator {
  private usedIds = new Set<string>();
  private maxSeqByPrefix = new Map<string, number>();

  constructor(initialReservedIds: Iterable<string> = []) {
    for (const id of initialReservedIds) {
      this.reserve(id);
    }
  }

  public has(id: string): boolean {
    return this.usedIds.has(String(id || '').trim().toUpperCase());
  }

  public reserve(rawId: string): void {
    const id = String(rawId || '').trim().toUpperCase();
    if (!id) return;
    this.usedIds.add(id);

    const mStudent = id.match(/^(KM|KK)_([A-Z0-9-]+)_(\d+)/);
    if (mStudent) {
      const seqPrefix = `${mStudent[1]}_${normalizeNoPdktToken(mStudent[2])}_`;
      const seq = parseInt(mStudent[3], 10);
      if (!isNaN(seq)) {
        this.maxSeqByPrefix.set(seqPrefix, Math.max(this.maxSeqByPrefix.get(seqPrefix) || 0, seq));
      }
      return;
    }

    const mGeneral = id.match(/^(KM|KK)_(\d+)/);
    if (mGeneral) {
      const seqPrefix = `${mGeneral[1]}_`;
      const seq = parseInt(mGeneral[2], 10);
      if (!isNaN(seq)) {
        this.maxSeqByPrefix.set(seqPrefix, Math.max(this.maxSeqByPrefix.get(seqPrefix) || 0, seq));
      }
    }
  }

  public allocate(jenis: 'MASUK' | 'KELUAR', nopdkt: string): string {
    const prefix = jenis === 'KELUAR' ? 'KK' : 'KM';
    const cleanNopdkt = normalizeNoPdktToken(nopdkt);
    const seqPrefix = cleanNopdkt ? `${prefix}_${cleanNopdkt}_` : `${prefix}_`;
    let seq = Math.max((this.maxSeqByPrefix.get(seqPrefix) || 0) + 1, 1);
    let candidate = `${seqPrefix}${String(seq).padStart(3, '0')}`;
    while (this.usedIds.has(candidate)) {
      seq++;
      candidate = `${seqPrefix}${String(seq).padStart(3, '0')}`;
    }
    this.maxSeqByPrefix.set(seqPrefix, seq);
    this.usedIds.add(candidate);
    return candidate;
  }
}

export interface ConsolidatedKasResult {
  kasList: any[];
  pengeluaranList: any[];
  totalMasuk: number;
  totalKeluar: number;
  saldo: number;
}

/**
 * Rebuilds the complete authoritative KAS and PENGELUARAN ledgers from TAGIHAN, PEMBAYARAN, and manual KAS rows.
 * - Parses Indonesian thousands-formatted strings accurately via parseNumeric()
 * - Eliminates KasID collisions and map overwrite bugs
 * - Recovers missing payment dates from TAGIHAN / TABUNGAN / CreatedAt instead of defaulting to today
 */
export function buildConsolidatedKasAndPengeluaran(params: {
  tagihanRows: any[];
  pembayaranRows: any[];
  existingKasRows: any[];
  localKas?: any[];
  tabunganRows?: any[];
}): ConsolidatedKasResult {
  const {
    tagihanRows = [],
    pembayaranRows = [],
    existingKasRows = [],
    localKas = [],
    tabunganRows = []
  } = params;

  const today = getTodayJakartaYmd();
  const nowIso = new Date().toISOString();
  const allocator = new KasIdAllocator();
  const kasById = new Map<string, any>();
  const existingKasIdByRef = new Map<string, string>();
  const claimedPreservedIds = new Set<string>();

  // Helper lookups for missing dates & student info
  const tagihanById = new Map<string, any>();
  tagihanRows.forEach((t) => {
    const tId = String(t?.TagihanID || t?.tagihanId || t?.id || '').trim().toUpperCase();
    if (tId) tagihanById.set(tId, t);
  });

  const tabunganDateByInv = new Map<string, string>();
  tabunganRows.forEach((tb) => {
    const tgl = parseDateJakarta(tb?.Tanggal || tb?.tanggal);
    if (!tgl) return;
    const refs = extractDerivedRefsFromText(tb?.Keterangan || tb?.keterangan || tb?.Catatan || tb?.catatan);
    refs.forEach((ref) => {
      if (!tabunganDateByInv.has(ref)) tabunganDateByInv.set(ref, tgl);
    });
  });

  const parseKasRowNominal = (k: any, isKeluar: boolean): number => {
    const n1 = parseNumeric(k?.Nominal ?? k?.nominal ?? 0);
    const n2 = parseNumeric(
      isKeluar
        ? (k?.Keluar ?? k?.keluar ?? k?.Kredit ?? k?.kredit ?? 0)
        : (k?.Masuk ?? k?.masuk ?? k?.Debit ?? k?.debit ?? 0)
    );
    if (n2 > 0 && n1 > 0) return Math.max(n1, n2);
    return n1 > 0 ? n1 : n2;
  };

  // 1a. Record clean structured IDs from authoritative existingKasRows (first pass)
  (Array.isArray(existingKasRows) ? existingKasRows : []).forEach((k) => {
    if (!k) return;
    const rawId = String(k.KasID || k.kasId || k.id || '').trim();
    const kRef = String(k.Referensi || k.referensi || '').trim().toUpperCase();
    const isCleanStructuredKasId = /^(KM|KK)_(?:[A-Z0-9-]+_)?\d{3,}$/i.test(rawId);

    if (kRef && kRef !== '-' && isCleanStructuredKasId && !claimedPreservedIds.has(rawId.toUpperCase())) {
      if (!existingKasIdByRef.has(kRef)) {
        existingKasIdByRef.set(kRef, rawId);
        claimedPreservedIds.add(rawId.toUpperCase());
      }
    }

    if (!isDerivedKasEntry(k)) {
      const isKeluar = String(k.Jenis || k.jenis || '').toUpperCase().includes('KELUAR');
      const nom = parseKasRowNominal(k, isKeluar);
      if (nom > 0) {
        let kId = rawId;
        if (!kId || allocator.has(kId)) {
          kId = allocator.allocate(isKeluar ? 'KELUAR' : 'MASUK', extractNopdktForKas(k, kRef));
        } else {
          allocator.reserve(kId);
        }
        const tgl = parseDateJakarta(k.Tanggal || k.tanggal) || parseDateJakarta(k.CreatedAt || k.createdAt) || today;
        kasById.set(kId.toUpperCase(), {
          KasID: kId,
          Tanggal: tgl,
          Jenis: isKeluar ? 'KELUAR' : 'MASUK',
          Kategori: k.Kategori || k.kategori || (isKeluar ? 'Operasional' : 'Pemasukan Kas'),
          Nominal: nom,
          Masuk: isKeluar ? 0 : nom,
          Keluar: isKeluar ? nom : 0,
          Debit: isKeluar ? 0 : nom,
          Kredit: isKeluar ? nom : 0,
          Saldo: 0,
          Keterangan: k.Keterangan || k.keterangan || 'Transaksi Kas',
          Petugas: k.Petugas || k.petugas || k.PetugasID || 'Bendahara',
          PetugasID: k.Petugas || k.petugas || k.PetugasID || 'Bendahara',
          Referensi: k.Referensi || k.referensi || '-',
          Status: k.Status || k.status || 'SUKSES',
          CreatedAt: k.CreatedAt || k.createdAt || nowIso,
          UpdatedAt: nowIso
        });
      }
    }
  });

  // 1b. Do NOT merge unseen rows from localKas over authoritative Sheet KAS rows.
  // Manual Kas Masuk/Kas Keluar rows are written directly to Sheet KAS on save,
  // so rows absent from existingKasRows were intentionally deleted and must remain deleted.
  void localKas;

  // Deduplicate pembayaranRows by PembayaranID / InvoiceID before building KM_
  const uniquePembayaranMap = new Map<string, any>();
  (Array.isArray(pembayaranRows) ? pembayaranRows : []).forEach((p, idx) => {
    if (!p) return;
    const pId = String(p.PembayaranID || p.pembayaranId || p.InvoiceID || p.id || '').trim().toUpperCase();
    const invRef = String(p.InvoiceID || p.invoiceId || pId).trim().toUpperCase();
    const dedupKey = pId || invRef || `ROW_${idx}`;
    if (!uniquePembayaranMap.has(dedupKey)) {
      uniquePembayaranMap.set(dedupKey, p);
    }
  });
  const deduplicatedPembayaranRows = Array.from(uniquePembayaranMap.values());

  // Pre-reserve ALL valid existing KM_ IDs belonging to current PEMBAYARAN rows
  // so no new auto-generated ID can collide with a preserved row later in the loop!
  const reservedPembayaranKasId = new Map<string, string>();
  deduplicatedPembayaranRows.forEach((p) => {
    const pId = String(p?.PembayaranID || p?.pembayaranId || p?.InvoiceID || p?.id || '').trim().toUpperCase();
    const invRef = String(p?.InvoiceID || p?.invoiceId || pId).trim().toUpperCase();
    if (!pId && !invRef) return;
    const preserved = existingKasIdByRef.get(invRef) || existingKasIdByRef.get(pId);
    if (preserved && preserved.toUpperCase().startsWith('KM_') && !allocator.has(preserved)) {
      allocator.reserve(preserved);
      if (invRef) reservedPembayaranKasId.set(invRef, preserved);
      if (pId) reservedPembayaranKasId.set(pId, preserved);
    }
  });

  // 3A. Tagihan Siswa -> Kas Keluar Otomatis (KK_<NOPDKT>_<seq>), dikelompokkan per Nama Tagihannya
  const uniqueTagihanMap = new Map<string, any>();
  (Array.isArray(tagihanRows) ? tagihanRows : []).forEach((t, idx) => {
    if (!t) return;
    const tId = String(t.TagihanID || t.tagihanId || t.id || '').trim().toUpperCase();
    const dedupKey = tId || `TGH_ROW_${idx}`;
    if (!uniqueTagihanMap.has(dedupKey)) {
      uniqueTagihanMap.set(dedupKey, t);
    }
  });
  const deduplicatedTagihanRows = Array.from(uniqueTagihanMap.values());

  // Pre-reserve ALL valid existing KK_ IDs belonging to current TAGIHAN rows
  const reservedTagihanKasId = new Map<string, string>();
  deduplicatedTagihanRows.forEach((t) => {
    const tId = String(t?.TagihanID || t?.tagihanId || t?.id || '').trim().toUpperCase();
    if (!tId) return;
    const preserved = existingKasIdByRef.get(tId);
    if (preserved && preserved.toUpperCase().startsWith('KK_') && !allocator.has(preserved)) {
      allocator.reserve(preserved);
      reservedTagihanKasId.set(tId, preserved);
    }
  });

  deduplicatedTagihanRows.forEach((tgh) => {
    if (!tgh) return;
    const tId = String(tgh.TagihanID || tgh.tagihanId || tgh.id || '').trim();
    if (!tId) return;

    const totalTagihanField = parseNumeric(tgh.TotalTagihan ?? tgh.totalTagihan ?? 0);
    const rawNom = parseNumeric(tgh.Nominal ?? tgh.nominalAsli ?? tgh.nominal ?? 0);
    const diskon = parseNumeric(tgh.Diskon ?? tgh.diskon ?? 0);
    const denda = parseNumeric(tgh.Denda ?? tgh.denda ?? 0);
    const tNominal = totalTagihanField > 0 ? totalTagihanField : Math.max(0, rawNom - diskon + denda);
    if (tNominal <= 0) return;

    const kasId = reservedTagihanKasId.get(tId.toUpperCase()) ||
      allocator.allocate('KELUAR', extractNopdktForKas(tgh, tId));

    const tgl = parseDateJakarta(tgh.TanggalTagihan || tgh.tanggalTagihan || tgh.tanggal) ||
      parseDateJakarta(tgh.CreatedAt || tgh.createdAt) ||
      today;

    const namaBiaya = String(tgh.NamaBiaya || tgh.namaBiaya || tgh.PosBiaya || tgh.posBiaya || 'Tagihan Biaya Siswa').trim() || 'Tagihan Biaya Siswa';
    const namaSiswa = String(tgh.NamaSiswa || tgh.namaSiswa || 'Siswa').trim();
    const kelas = String(tgh.Kelas || tgh.kelas || tgh.KelasNama || tgh.kelasNama || '').trim();
    const periode = String(tgh.Periode || tgh.periode || '').trim();
    const ket = `Tagihan: ${namaBiaya}${periode ? ` (${periode})` : ''} - ${namaSiswa}${kelas ? ` (${kelas})` : ''}`;

    kasById.set(kasId.toUpperCase(), {
      KasID: kasId,
      Tanggal: tgl,
      Jenis: 'KELUAR',
      Kategori: namaBiaya,
      Nominal: tNominal,
      Masuk: 0,
      Keluar: tNominal,
      Debit: 0,
      Kredit: tNominal,
      Saldo: 0,
      Keterangan: ket,
      Petugas: tgh.Petugas || tgh.petugas || tgh.PetugasID || tgh.petugasId || 'Bendahara Sekolah',
      PetugasID: tgh.Petugas || tgh.petugas || tgh.PetugasID || tgh.petugasId || 'Bendahara Sekolah',
      Referensi: tId,
      Status: tgh.Status || tgh.status || 'AKTIF',
      CreatedAt: tgh.CreatedAt || tgh.createdAt || nowIso,
      UpdatedAt: nowIso
    });
  });

  // 3B. Pembayaran / Invoice -> Kas Masuk (KM_<NOPDKT>_<seq>)
  deduplicatedPembayaranRows.forEach((p) => {
    if (!p) return;
    const pId = String(p.PembayaranID || p.pembayaranId || p.InvoiceID || p.id || '').trim();
    const invRef = String(p.InvoiceID || p.invoiceId || pId).trim();
    if (!pId && !invRef) return;

    const nom = parseNumeric(p.Nominal ?? p.nominal ?? p.Total ?? p.total ?? p.totalBayar ?? 0);
    if (nom <= 0) return;

    const kasId = reservedPembayaranKasId.get(invRef.toUpperCase()) ||
      reservedPembayaranKasId.get(pId.toUpperCase()) ||
      allocator.allocate('MASUK', extractNopdktForKas(p, pId, invRef));

    const matchedTagihan = tagihanById.get(String(p.TagihanID || p.tagihanId || '').trim().toUpperCase());
    const tgl = parseDateJakarta(p.Tanggal || p.tanggal || p.tglBayar) ||
      parseDateJakarta(matchedTagihan?.TanggalBayar || matchedTagihan?.tanggalBayar) ||
      tabunganDateByInv.get(invRef.toUpperCase()) ||
      tabunganDateByInv.get(pId.toUpperCase()) ||
      parseDateJakarta(p.CreatedAt || p.createdAt) ||
      today;

    const catText = String(p.Catatan || p.catatan || p.Keterangan || p.keterangan || 'Kwitansi').trim();
    const namaSiswa = String(p.NamaSiswa || p.namaSiswa || matchedTagihan?.NamaSiswa || 'Siswa').trim();
    const kelas = String(p.Kelas || p.kelas || matchedTagihan?.Kelas || '').trim();
    const ket = `Pembayaran: ${catText} - ${namaSiswa}${kelas ? ` (${kelas})` : ''} - Kwitansi: ${invRef}`;

    kasById.set(kasId.toUpperCase(), {
      KasID: kasId,
      Tanggal: tgl,
      Jenis: 'MASUK',
      Kategori: 'Pembayaran Siswa',
      Nominal: nom,
      Masuk: nom,
      Keluar: 0,
      Debit: nom,
      Kredit: 0,
      Saldo: 0,
      Keterangan: ket,
      Petugas: p.Petugas || p.petugas || p.PetugasID || 'Kasir / Bendahara',
      PetugasID: p.Petugas || p.petugas || p.PetugasID || 'Kasir / Bendahara',
      Referensi: invRef,
      Status: p.Status === 'PAID' || !p.Status ? 'LUNAS' : p.Status,
      CreatedAt: p.CreatedAt || nowIso,
      UpdatedAt: nowIso
    });
  });

  // 4. Sort chronologically and compute running balance
  const kasList = Array.from(kasById.values());
  kasList.sort((a, b) => {
    const tA = new Date(a.Tanggal).getTime() || 0;
    const tB = new Date(b.Tanggal).getTime() || 0;
    if (tA !== tB) return tA - tB;
    return String(a.KasID || '').localeCompare(String(b.KasID || ''), 'id', { numeric: true });
  });

  let runningSaldo = 0;
  let totalMasuk = 0;
  let totalKeluar = 0;
  kasList.forEach((it) => {
    const nom = parseNumeric(it.Nominal);
    it.Nominal = nom;
    if (it.Jenis === 'MASUK') {
      it.Masuk = nom;
      it.Keluar = 0;
      it.Debit = nom;
      it.Kredit = 0;
      runningSaldo += nom;
      totalMasuk += nom;
    } else {
      it.Masuk = 0;
      it.Keluar = nom;
      it.Debit = 0;
      it.Kredit = nom;
      runningSaldo -= nom;
      totalKeluar += nom;
    }
    it.Saldo = runningSaldo;
  });

  // 5. Derive PENGELUARAN ledger cleanly from operational KELUAR rows (excluding student Tagihan piutang rows)
  const pengeluaranList = kasList
    .filter((it) => it.Jenis === 'KELUAR' && !isTagihanDerivedKasEntry(it))
    .map((it) => ({
      PengeluaranID: String(it.KasID).replace(/^(?:KAS_|KK_)/, 'PGL_'),
      Tanggal: it.Tanggal,
      Kategori: it.Kategori || 'Pengeluaran Kas',
      NamaPengeluaran: it.Keterangan || 'Pengeluaran Kas',
      Nominal: it.Nominal,
      Penerima: (it.Keterangan || '').includes(' - ')
        ? String(it.Keterangan).split(' - ')[1]?.split('(')[0]?.trim() || 'Penerima'
        : 'Penerima',
      MetodePembayaran: 'KAS',
      BuktiUrl: '-',
      PetugasID: it.PetugasID || it.Petugas || 'Bendahara Sekolah',
      Keterangan: it.Keterangan || '-',
      Status: it.Status || 'SUKSES',
      CreatedAt: it.CreatedAt || nowIso,
      UpdatedAt: nowIso
    }));

  return {
    kasList,
    pengeluaranList,
    totalMasuk,
    totalKeluar,
    saldo: runningSaldo
  };
}

/**
 * Mirrors saved/updated TAGIHAN rows into existing KAS rows cleanly without duplicating keys,
 * corrupting Indonesian thousands formats, or colliding on KasID.
 */
export function mirrorTagihanToKasRows(
  existingKasRows: any[],
  tagihanItems: any[],
  options?: { pruneMissingTagihan?: boolean }
): any[] {
  const today = getTodayJakartaYmd();
  const nowIso = new Date().toISOString();
  const allocator = new KasIdAllocator();
  const kasById = new Map<string, any>();
  const kasIdByTagihanRef = new Map<string, string>();

  const activeTagihanIds = new Set<string>();
  (Array.isArray(tagihanItems) ? tagihanItems : []).forEach((tgh) => {
    const tId = String(tgh?.TagihanID || tgh?.tagihanId || tgh?.id || '').trim().toUpperCase();
    if (tId) activeTagihanIds.add(tId);
  });

  (Array.isArray(existingKasRows) ? existingKasRows : []).forEach((k) => {
    if (!k) return;
    if (options?.pruneMissingTagihan && isTagihanDerivedKasEntry(k)) {
      const refUp = String(k.Referensi || k.referensi || '').trim().toUpperCase();
      if (!refUp || !activeTagihanIds.has(refUp)) {
        return; // Drop Tagihan-derived KAS row when Tagihan was deleted
      }
    }
    const rawId = String(k.KasID || k.kasId || k.id || '').trim();
    const isKeluar = String(k.Jenis || k.jenis || '').toUpperCase().includes('KELUAR') || rawId.toUpperCase().startsWith('KK_');
    const finalId = (!rawId || allocator.has(rawId))
      ? allocator.allocate(isKeluar ? 'KELUAR' : 'MASUK', extractNopdktForKas(k, String(k.Referensi || '')))
      : rawId;
    allocator.reserve(finalId);

    const refUpper = String(k.Referensi || k.referensi || '').trim().toUpperCase();
    if (refUpper && refUpper !== '-' && finalId.toUpperCase().startsWith('KK_') && !kasIdByTagihanRef.has(refUpper)) {
      kasIdByTagihanRef.set(refUpper, finalId);
    }

    const nom = parseNumeric(k.Nominal ?? k.nominal ?? (isKeluar ? (k.Keluar ?? k.Kredit) : (k.Masuk ?? k.Debit)) ?? 0);
    kasById.set(finalId.toUpperCase(), {
      ...k,
      KasID: finalId,
      Nominal: nom > 0 ? nom : parseNumeric(isKeluar ? (k.Keluar ?? k.Kredit) : (k.Masuk ?? k.Debit)),
      Masuk: isKeluar ? 0 : (nom > 0 ? nom : parseNumeric(k.Masuk ?? k.Debit)),
      Keluar: isKeluar ? (nom > 0 ? nom : parseNumeric(k.Keluar ?? k.Kredit)) : 0
    });
  });

  (Array.isArray(tagihanItems) ? tagihanItems : []).forEach((tgh) => {
    if (!tgh) return;
    const tId = String(tgh.TagihanID || tgh.tagihanId || tgh.id || '').trim();
    if (!tId) return;

    const totalTagihanField = parseNumeric(tgh.TotalTagihan ?? tgh.totalTagihan ?? 0);
    const rawNom = parseNumeric(tgh.Nominal ?? tgh.nominalAsli ?? tgh.nominal ?? 0);
    const diskon = parseNumeric(tgh.Diskon ?? tgh.diskon ?? 0);
    const denda = parseNumeric(tgh.Denda ?? tgh.denda ?? 0);
    const tNominal = totalTagihanField > 0 ? totalTagihanField : Math.max(0, rawNom - diskon + denda);
    if (tNominal <= 0) return;

    const existingKasId = kasIdByTagihanRef.get(tId.toUpperCase());
    const kasId = existingKasId || allocator.allocate('KELUAR', extractNopdktForKas(tgh, tId));
    if (!existingKasId) {
      kasIdByTagihanRef.set(tId.toUpperCase(), kasId);
    }

    const prev = kasById.get(kasId.toUpperCase());
    const tgl = parseDateJakarta(tgh.TanggalTagihan || tgh.tanggalTagihan || tgh.tanggal) ||
      parseDateJakarta(tgh.CreatedAt || tgh.createdAt) ||
      today;

    const namaBiaya = String(tgh.NamaBiaya || tgh.namaBiaya || tgh.PosBiaya || tgh.posBiaya || 'Tagihan Biaya Siswa').trim() || 'Tagihan Biaya Siswa';
    const namaSiswa = String(tgh.NamaSiswa || tgh.namaSiswa || 'Siswa').trim();
    const kelas = String(tgh.Kelas || tgh.kelas || tgh.KelasNama || tgh.kelasNama || '').trim();
    const periode = String(tgh.Periode || tgh.periode || '').trim();

    const kasItem = {
      KasID: kasId,
      Tanggal: tgl,
      Jenis: 'KELUAR',
      Kategori: namaBiaya,
      Nominal: tNominal,
      Masuk: 0,
      Keluar: tNominal,
      Debit: 0,
      Kredit: tNominal,
      Saldo: prev?.Saldo ?? 0,
      Keterangan: `Tagihan: ${namaBiaya}${periode ? ` (${periode})` : ''} - ${namaSiswa}${kelas ? ` (${kelas})` : ''}`,
      Petugas: tgh.Petugas || tgh.PetugasID || 'Bendahara Sekolah',
      PetugasID: tgh.Petugas || tgh.PetugasID || 'Bendahara Sekolah',
      Referensi: tId,
      Status: tgh.Status || tgh.status || 'AKTIF',
      CreatedAt: prev?.CreatedAt || tgh.CreatedAt || nowIso,
      UpdatedAt: nowIso
    };
    kasById.set(kasId.toUpperCase(), kasItem);
  });

  const result = Array.from(kasById.values());
  result.sort((a, b) => {
    const tA = new Date(a.Tanggal || 0).getTime() || 0;
    const tB = new Date(b.Tanggal || 0).getTime() || 0;
    if (tA !== tB) return tA - tB;
    return String(a.KasID || '').localeCompare(String(b.KasID || ''), 'id', { numeric: true });
  });
  let runningSaldo = 0;
  result.forEach((it) => {
    const isKeluar = String(it.Jenis || '').toUpperCase().includes('KELUAR');
    const nom = parseNumeric(it.Nominal);
    if (isKeluar) runningSaldo -= nom;
    else runningSaldo += nom;
    it.Saldo = runningSaldo;
  });
  return result;
}
