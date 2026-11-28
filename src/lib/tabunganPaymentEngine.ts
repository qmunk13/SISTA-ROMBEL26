import { parseNumeric, parseDateString } from './keuanganNormalizers';

export type PaymentSheetName = 'TABUNGAN' | 'KAS' | 'TAGIHAN' | 'PEMBAYARAN' | 'INVOICE';

export interface SheetGateway {
  readSheet: (sheetName: PaymentSheetName | string) => Promise<any[]>;
  appendRow: (sheetName: PaymentSheetName | string, row: Record<string, any>) => Promise<void>;
  updateRow?: (sheetName: PaymentSheetName | string, idKey: string, idValue: string, patch: Record<string, any>) => Promise<void>;
  syncSheet: (sheetName: PaymentSheetName | string, rows: Record<string, any>[], forceTruncate?: boolean) => Promise<void>;
  deleteRecord: (sheetName: PaymentSheetName | string, idKey: string, idValue: string) => Promise<void>;
}

export interface TabunganBillPaymentInput {
  tagihanIds?: string[];
  tagihanId?: string;
  siswaId?: string;
  nopdkt?: string;
  nisn?: string;
  namaSiswa?: string;
  kelas?: string;
  nominal: number;
  tanggal?: string;
  metode?: string;
  metodePembayaran?: string;
  petugas?: string;
  catatan?: string;
  idempotencyKey?: string;
}

export interface AllocatedTagihanDetail {
  tagihanId: string;
  namaBiaya: string;
  totalTagihan: number;
  totalBayarSebelum: number;
  nominalDibayar: number;
  totalBayarSesudah: number;
  sisaSebelum: number;
  sisaSesudah: number;
  statusSesudah: 'SEBAGIAN' | 'LUNAS';
  pembayaranId?: string;
  invoiceId?: string;
  tabunganId?: string;
  kasId?: string;
  keterangan?: string;
}

export interface TabunganBillPaymentResult {
  success: boolean;
  statusCode: number;
  message: string;
  deduplicated?: boolean;
  rolledBack?: boolean;
  failedStage?: string;
  rollbackDetails?: { sheet: string; restored: boolean; error?: string }[];
  transaction?: {
    idempotencyKey: string;
    pembayaranId: string;
    invoiceId: string;
    tabunganId: string;
    kasId: string;
    pembayaranIds?: string[];
    invoiceIds?: string[];
    tabunganIds?: string[];
    kasIds?: string[];
    tagihanIds: string[];
    siswaId: string;
    nopdkt: string;
    namaSiswa: string;
    kelas: string;
    tanggal: string;
    metodePembayaran: 'TABUNGAN';
    nominal: number;
    saldoTabunganSebelum: number;
    saldoTabunganSesudah: number;
    allocations: AllocatedTagihanDetail[];
    tabunganRow: Record<string, any>;
    kasRow: Record<string, any>;
    pembayaranRow: Record<string, any>;
    invoiceRow: Record<string, any>;
    tabunganRows?: Record<string, any>[];
    kasRows?: Record<string, any>[];
    pembayaranRows?: Record<string, any>[];
    invoiceRows?: Record<string, any>[];
  };
  updatedSnapshots?: {
    tabunganRows: any[];
    kasRows: any[];
    tagihanRows: any[];
    pembayaranRows: any[];
    invoiceRows: any[];
  };
}

// Concurrency & Idempotency Registries
const lockQueues = new Map<string, Promise<void>>();
const inFlightIdempotency = new Map<string, Promise<TabunganBillPaymentResult>>();
const completedIdempotency = new Map<string, { timestamp: number; result: TabunganBillPaymentResult }>();
const IDEMPOTENCY_TTL_MS = 15 * 60 * 1000;

function pruneCompletedIdempotency() {
  const now = Date.now();
  for (const [key, entry] of completedIdempotency.entries()) {
    if (now - entry.timestamp > IDEMPOTENCY_TTL_MS) {
      completedIdempotency.delete(key);
    }
  }
}

export function clearPaymentEngineCachesForTest() {
  inFlightIdempotency.clear();
  completedIdempotency.clear();
}

async function withSerializedLocks<T>(lockKeys: string[], fn: () => Promise<T>): Promise<T> {
  const sortedKeys = Array.from(new Set(lockKeys.filter(Boolean))).sort();
  if (sortedKeys.length === 0) return fn();

  const acquireOne = async (key: string): Promise<() => void> => {
    const prev = lockQueues.get(key) || Promise.resolve();
    let releaseFn!: () => void;
    const current = new Promise<void>((resolve) => {
      releaseFn = resolve;
    });
    const chained = prev.then(() => current);
    lockQueues.set(key, chained);
    await prev;
    return () => {
      releaseFn();
      if (lockQueues.get(key) === chained) {
        lockQueues.delete(key);
      }
    };
  };

  const releases: Array<() => void> = [];
  try {
    for (const k of sortedKeys) {
      releases.push(await acquireOne(k));
    }
    return await fn();
  } finally {
    for (let i = releases.length - 1; i >= 0; i--) {
      releases[i]();
    }
  }
}

function normalizeIdToken(val: any): string {
  if (val === undefined || val === null) return '';
  const str = String(val).trim();
  if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';
  return str.toUpperCase();
}

function extractStructuredIdCode(val: any): string {
  const m = String(val || '').trim().match(/^(?:TAG|TGH|BAY|BYR|INV|TAB|TAR|KM|KK|SIS)_([A-Za-z0-9-]+?)(?:_|$)/i);
  return m && m[1] ? m[1] : '';
}

export function buildStudentIdentityTokens(candidate: {
  siswaId?: any;
  nopdkt?: any;
  nisn?: any;
  nis?: any;
  namaSiswa?: any;
}): { idTokens: Set<string>; nameToken: string } {
  const idTokens = new Set<string>();
  const rawIds = [candidate.siswaId, candidate.nopdkt, candidate.nisn, candidate.nis];
  for (const r of rawIds) {
    const tok = normalizeIdToken(r);
    if (!tok) continue;
    idTokens.add(tok);
    const stripped = tok.replace(/^SIS_?/i, '');
    if (stripped) idTokens.add(stripped);
    if (/^\d+$/.test(stripped)) {
      idTokens.add(String(Number(stripped)));
      idTokens.add(stripped.padStart(3, '0'));
    }
  }
  // NamaSiswa hanya disimpan untuk tampilan/pesan, BUKAN sebagai identitas pencocokan utama.
  const nameToken = String(candidate.namaSiswa || '').trim().toLowerCase();
  return { idTokens, nameToken };
}

function extractRowStudentTokens(row: any): { idTokens: Set<string>; nameToken: string } {
  const codeFromRowId =
    extractStructuredIdCode(row?.TagihanID ?? row?.tagihanId) ||
    extractStructuredIdCode(row?.TabunganID ?? row?.tabunganId) ||
    extractStructuredIdCode(row?.PembayaranID ?? row?.pembayaranId) ||
    extractStructuredIdCode(row?.InvoiceID ?? row?.invoiceId) ||
    extractStructuredIdCode(row?.KasID ?? row?.kasId) ||
    extractStructuredIdCode(row?.id);

  return buildStudentIdentityTokens({
    siswaId: row?.SiswaID ?? row?.siswaId,
    nopdkt: row?.NoPDKT ?? row?.nopdkt ?? row?.NoPdkt ?? row?.noPdkt ?? codeFromRowId,
    nisn: row?.NISN ?? row?.nisn,
    nis: row?.NIS ?? row?.nis,
    namaSiswa: row?.NamaSiswa ?? row?.namaSiswa ?? row?.['Nama Siswa'] ?? row?.nama
  });
}

function doesRowMatchStudent(row: any, target: { idTokens: Set<string>; nameToken: string }): boolean {
  const rowTok = extractRowStudentTokens(row);
  if (target.idTokens.size === 0 || rowTok.idTokens.size === 0) {
    return false;
  }
  for (const tok of target.idTokens) {
    if (rowTok.idTokens.has(tok)) return true;
  }
  return false;
}

export function classifyTabunganRow(row: any): { jenis: 'SETOR' | 'TARIK'; nominal: number } {
  const explicitId = String(row?.TabunganID || row?.tabunganId || row?.id || '').trim().toUpperCase();
  const rawDebit = parseNumeric(row?.Debit ?? row?.debit ?? row?.Masuk ?? row?.masuk ?? row?.Setor ?? row?.setor ?? 0);
  const rawKredit = parseNumeric(row?.Kredit ?? row?.kredit ?? row?.Keluar ?? row?.keluar ?? row?.Tarik ?? row?.tarik ?? 0);
  const rawJenis = String(row?.Jenis ?? row?.jenis ?? row?.JenisTransaksi ?? row?.jenisTransaksi ?? row?.Tipe ?? row?.tipe ?? '').toUpperCase().trim();
  const rawKet = String(row?.Keterangan ?? row?.keterangan ?? row?.Catatan ?? row?.catatan ?? '').toLowerCase().trim();

  let jenis: 'SETOR' | 'TARIK' = 'SETOR';
  if (
    rawJenis.includes('SETOR') || rawJenis.includes('MASUK') ||
    rawJenis.includes('DEPOSIT') || rawJenis.includes('SIMPAN') ||
    rawJenis.includes('DEBIT') || rawJenis === 'DB'
  ) {
    jenis = 'SETOR';
  } else if (
    rawJenis.includes('TARIK') || rawJenis.includes('PENARIKAN') ||
    rawJenis.includes('KELUAR') || rawJenis.includes('AMBIL') ||
    rawJenis.includes('KREDIT') || rawJenis.includes('WITHDRAW') || rawJenis === 'CR'
  ) {
    jenis = 'TARIK';
  } else if (explicitId.startsWith('TAR_')) {
    jenis = 'TARIK';
  } else if (explicitId.startsWith('TAB_')) {
    jenis = 'SETOR';
  } else if (rawKredit > 0 && rawDebit === 0) {
    jenis = 'TARIK';
  } else if (rawDebit > 0 && rawKredit === 0) {
    jenis = 'SETOR';
  } else if (rawKet.includes('tarik') || rawKet.includes('penarikan') || rawKet.includes('potong')) {
    jenis = 'TARIK';
  }

  const fallbackNom = parseNumeric(row?.Nominal ?? row?.nominal ?? row?.Jumlah ?? row?.jumlah ?? row?.Total ?? row?.total ?? 0);
  const nominal = jenis === 'TARIK'
    ? (rawKredit > 0 ? rawKredit : (rawDebit > 0 ? rawDebit : fallbackNom))
    : (rawDebit > 0 ? rawDebit : (rawKredit > 0 ? rawKredit : fallbackNom));

  return { jenis, nominal: Math.max(0, nominal) };
}

export function extractClassFromText(text?: any): string {
  const str = String(text || '').trim();
  if (!str) return '';
  if (/\bALUMNI\b/i.test(str)) return 'ALUMNI';
  const paketMatch = str.match(/\b(?:A([4-6])|B([7-9])|C(1[0-2]))\b/i);
  if (paketMatch) {
    return String(paketMatch[1] || paketMatch[2] || paketMatch[3]);
  }
  const kelasMatch = str.match(/\bKelas\s*(1[0-2]|[1-9])\b/i);
  if (kelasMatch) {
    return String(kelasMatch[1]);
  }
  return '';
}

export function computeStudentTabunganBalance(
  tabunganRows: any[],
  target: { idTokens: Set<string>; nameToken: string },
  upToDateYmd?: string
): number {
  let totalSetor = 0;
  let totalTarik = 0;
  const cutoff = upToDateYmd ? parseDateString(upToDateYmd) : '';
  for (const row of tabunganRows) {
    if (!row || !doesRowMatchStudent(row, target)) continue;
    const status = String(row?.Status || row?.status || 'SUKSES').toUpperCase();
    if (status === 'BATAL' || status === 'DIBATALKAN' || status === 'VOID' || status === 'GAGAL') continue;
    if (cutoff) {
      const rowYmd = parseDateString(row?.Tanggal ?? row?.tanggal ?? row?.CreatedAt ?? row?.createdAt ?? '');
      if (rowYmd && rowYmd > cutoff) continue;
    }
    const { jenis, nominal } = classifyTabunganRow(row);
    if (jenis === 'TARIK') totalTarik += nominal;
    else totalSetor += nominal;
  }
  return Math.max(0, totalSetor - totalTarik);
}

export interface StudentCandidateIdentity {
  siswaId?: any;
  nopdkt?: any;
  nisn?: any;
  nis?: any;
  namaSiswa?: any;
}

export interface StudentTabunganBalanceIndex {
  hasData: boolean;
  resolveStudent: (candidate: StudentCandidateIdentity) => any | undefined;
  getSaldo: (candidate: StudentCandidateIdentity) => number | null;
}

export function buildStudentTabunganBalanceIndex(
  tabunganRows: any[],
  students: any[] = []
): StudentTabunganBalanceIndex {
  const tokenToStudentKey = new Map<string, string>();
  const studentByKey = new Map<string, any>();

  (students || []).forEach((s, idx) => {
    if (!s) return;
    const key = `ST_${idx}`;
    studentByKey.set(key, s);
    const tok = buildStudentIdentityTokens({
      siswaId: s.id ?? s.SiswaID,
      nopdkt: s.nopdkt ?? s.NoPDKT ?? s.noPdkt,
      nisn: s.nisn ?? s.NISN,
      nis: s.nis ?? s.NIS,
      namaSiswa: s.name ?? s.NamaSiswa ?? s.nama
    });
    tok.idTokens.forEach((t) => {
      if (!tokenToStudentKey.has(t)) tokenToStudentKey.set(t, key);
    });
  });

  const findStudentKey = (tok: { idTokens: Set<string>; nameToken: string }): string | undefined => {
    for (const idTok of tok.idTokens) {
      const hit = tokenToStudentKey.get(idTok);
      if (hit) return hit;
    }
    return undefined;
  };

  const resolveStudent = (candidate: StudentCandidateIdentity) => {
    const tok = buildStudentIdentityTokens(candidate);
    const key = findStudentKey(tok);
    return key ? studentByKey.get(key) : undefined;
  };

  const hasData = Array.isArray(tabunganRows) && tabunganRows.length > 0;
  if (!hasData) {
    return {
      hasData: false,
      resolveStudent,
      getSaldo: () => null
    };
  }

  const canonSaldo = new Map<string, number>();
  const fallbackById = new Map<string, number>();

  for (const row of tabunganRows) {
    if (!row) continue;
    const status = String(row?.Status || row?.status || 'SUKSES').toUpperCase();
    if (status === 'BATAL' || status === 'DIBATALKAN' || status === 'VOID' || status === 'GAGAL') continue;

    const { jenis, nominal } = classifyTabunganRow(row);
    const delta = jenis === 'TARIK' ? -nominal : nominal;
    const tok = extractRowStudentTokens(row);

    const stKey = findStudentKey(tok);
    if (stKey) {
      canonSaldo.set(stKey, (canonSaldo.get(stKey) || 0) + delta);
    } else {
      tok.idTokens.forEach((t) => {
        fallbackById.set(t, (fallbackById.get(t) || 0) + delta);
      });
    }
  }

  const getSaldo = (candidate: StudentCandidateIdentity): number | null => {
    const tok = buildStudentIdentityTokens(candidate);
    const stKey = findStudentKey(tok);
    if (stKey) {
      return Math.max(0, canonSaldo.get(stKey) || 0);
    }
    for (const idTok of tok.idTokens) {
      if (fallbackById.has(idTok)) {
        return Math.max(0, fallbackById.get(idTok) || 0);
      }
    }
    return 0;
  };

  return { hasData: true, resolveStudent, getSaldo };
}

function extractStudentSortMeta(candidate: StudentCandidateIdentity, matchedSt?: any) {
  const rawCode = String(
    candidate.nopdkt ||
      matchedSt?.nopdkt ||
      matchedSt?.NoPDKT ||
      candidate.nis ||
      matchedSt?.nis ||
      candidate.siswaId ||
      matchedSt?.id ||
      ''
  )
    .replace(/^'+/, '')
    .replace(/^SIS_?/i, '')
    .trim();

  const isNumeric = /^\d+$/.test(rawCode);
  return {
    hasNum: isNumeric ? 0 : rawCode ? 1 : 2,
    num: isNumeric ? parseInt(rawCode, 10) : Number.MAX_SAFE_INTEGER,
    code: rawCode.toUpperCase(),
    name: String(candidate.namaSiswa || matchedSt?.name || matchedSt?.NamaSiswa || '').trim().toLowerCase()
  };
}

export function sortTagihanWithSavingsPriority<T>(
  items: T[],
  balanceIndex: StudentTabunganBalanceIndex,
  extractors: {
    getCandidate: (item: T) => StudentCandidateIdentity;
    getPeriodKey?: (item: T) => string;
    getTagihanId?: (item: T) => string;
  }
): T[] {
  const decorated = items.map((item, idx) => {
    const cand = extractors.getCandidate(item);
    const matchedSt = balanceIndex.resolveStudent(cand);
    const enrichedCand: StudentCandidateIdentity = {
      siswaId: cand.siswaId || matchedSt?.id,
      nopdkt: cand.nopdkt || matchedSt?.nopdkt,
      nisn: cand.nisn || matchedSt?.nisn,
      nis: cand.nis || matchedSt?.nis,
      namaSiswa: cand.namaSiswa || matchedSt?.name
    };
    const saldo = balanceIndex.hasData ? (balanceIndex.getSaldo(enrichedCand) ?? 0) : 0;
    const noSaldoTier = balanceIndex.hasData ? (saldo > 0 ? 0 : 1) : 0;
    const studentMeta = extractStudentSortMeta(enrichedCand, matchedSt);
    const periodKey = String(extractors.getPeriodKey?.(item) || '').trim();
    const tagihanId = String(extractors.getTagihanId?.(item) || '').trim();

    return { item, idx, noSaldoTier, studentMeta, periodKey, tagihanId };
  });

  decorated.sort((a, b) => {
    if (a.noSaldoTier !== b.noSaldoTier) return a.noSaldoTier - b.noSaldoTier;
    if (a.studentMeta.hasNum !== b.studentMeta.hasNum) return a.studentMeta.hasNum - b.studentMeta.hasNum;
    if (a.studentMeta.num !== b.studentMeta.num) return a.studentMeta.num - b.studentMeta.num;
    const codeCmp = a.studentMeta.code.localeCompare(b.studentMeta.code, 'id', { numeric: true });
    if (codeCmp !== 0) return codeCmp;
    const nameCmp = a.studentMeta.name.localeCompare(b.studentMeta.name, 'id');
    if (nameCmp !== 0) return nameCmp;
    const periodCmp = a.periodKey.localeCompare(b.periodKey, 'id', { numeric: true });
    if (periodCmp !== 0) return periodCmp;
    const idCmp = a.tagihanId.localeCompare(b.tagihanId, 'id', { numeric: true });
    if (idCmp !== 0) return idCmp;
    return a.idx - b.idx;
  });

  return decorated.map((d) => d.item);
}

function getTagihanAmounts(row: any): {
  tagihanId: string;
  namaBiaya: string;
  nominalAsli: number;
  diskon: number;
  totalTagihan: number;
  totalBayar: number;
  sisaTagihan: number;
  status: string;
} {
  const tagihanId = String(row?.TagihanID ?? row?.tagihanId ?? row?.id ?? '').trim();
  const namaBiaya = String(row?.NamaBiaya ?? row?.namaBiaya ?? row?.['Nama Biaya'] ?? 'Tagihan Pendidikan').trim();
  const nominalAsli = parseNumeric(row?.Nominal ?? row?.nominal ?? row?.NominalAsli ?? 0);
  const diskon = parseNumeric(row?.Diskon ?? row?.diskon ?? 0);
  let totalTagihan = parseNumeric(row?.TotalTagihan ?? row?.totalTagihan ?? row?.['Total Tagihan'] ?? row?.Total ?? 0);
  if (totalTagihan <= 0 && nominalAsli > 0) {
    totalTagihan = Math.max(0, nominalAsli - diskon);
  }
  let totalBayar = parseNumeric(row?.TotalBayar ?? row?.totalBayar ?? row?.SudahBayar ?? row?.sudahBayar ?? row?.paidAmount ?? 0);
  const status = String(row?.Status ?? row?.status ?? 'BELUM_BAYAR').toUpperCase().trim();
  if (status === 'LUNAS' && totalBayar === 0 && totalTagihan > 0) {
    totalBayar = totalTagihan;
  }
  let sisaTagihan = parseNumeric(row?.SisaTagihan ?? row?.sisaTagihan ?? row?.['Sisa Tagihan'] ?? -1);
  if (status === 'LUNAS') {
    sisaTagihan = 0;
  } else if (sisaTagihan < 0) {
    sisaTagihan = Math.max(0, totalTagihan - totalBayar);
  }
  return {
    tagihanId,
    namaBiaya,
    nominalAsli,
    diskon,
    totalTagihan,
    totalBayar,
    sisaTagihan: Math.max(0, sisaTagihan),
    status
  };
}

function generateUniqueTxSuffix(): string {
  return Math.random().toString(36).substring(2, 6).toUpperCase();
}

function resolveStudentCode(rawNopdkt?: any, rawSiswaId?: any, rawTagihanId?: any): string {
  const fromTag = String(rawTagihanId || '').trim().match(/^(?:TAG|TGH|BAY|BYR|INV|TAB|TAR|KM|KK)_([A-Za-z0-9]+)_/i)?.[1] || '';
  const candidate = String(rawNopdkt || fromTag || rawSiswaId || '')
    .replace(/^'+/, '')
    .replace(/^SIS_?/i, '')
    .replace(/[^a-zA-Z0-9-]/g, '')
    .trim()
    .toUpperCase();
  if (!candidate) return '000';
  if (/^\d+$/.test(candidate) && candidate.length < 3) {
    return candidate.padStart(3, '0');
  }
  return candidate;
}

function nextStructuredStudentTxId(rows: any[], idFields: string[], prefixStart: string): string {
  const upperPrefix = prefixStart.toUpperCase();
  let maxSeq = 0;
  let matchCount = 0;
  const existingIds = new Set<string>();

  for (const r of rows) {
    if (!r) continue;
    let countedRow = false;
    for (const f of idFields) {
      const val = String(r[f] || '').trim().toUpperCase();
      if (!val) continue;
      existingIds.add(val);
      if (val.startsWith(upperPrefix)) {
        if (!countedRow) {
          matchCount++;
          countedRow = true;
        }
        // Mendukung format standar PREFIX_NOPDKT_001 maupun format lama PREFIX_NOPDKT_YYYYMMDD_001_70BW
        const rest = val.slice(upperPrefix.length).replace(/^\d{8}_/, '').replace(/_[A-Z0-9]{4}$/, '');
        const m = rest.match(/^(\d+)/);
        if (m) {
          const parsed = parseInt(m[1], 10);
          if (!isNaN(parsed) && parsed > maxSeq) maxSeq = parsed;
        }
      }
    }
  }

  let nextNum = Math.max(matchCount + 1, maxSeq + 1, 1);
  let candidate = `${prefixStart}${String(nextNum).padStart(3, '0')}`;
  while (existingIds.has(candidate.toUpperCase())) {
    nextNum++;
    candidate = `${prefixStart}${String(nextNum).padStart(3, '0')}`;
  }
  return candidate;
}

/**
 * Eksekutor Pembayaran Tagihan Wajib Via TABUNGAN (Atomik-Aman + Kompensasi Rollback 5 Sheet)
 */
export async function executeTabunganBillPayment(
  gateway: SheetGateway,
  input: TabunganBillPaymentInput
): Promise<TabunganBillPaymentResult> {
  // 1. Validasi aturan utama metode pembayaran (HANYA TABUNGAN!)
  const rawMethod = String(input.metodePembayaran ?? input.metode ?? 'TABUNGAN').trim().toUpperCase();
  if (rawMethod && rawMethod !== 'TABUNGAN' && !rawMethod.startsWith('TABUNGAN')) {
    return {
      success: false,
      statusCode: 400,
      message: `Metode pembayaran "${rawMethod}" ditolak. ROMBEL hanya menerima pembayaran tagihan melalui saldo TABUNGAN siswa.`
    };
  }

  // 2. Validasi nominal pembayaran
  const nominal = Number(input.nominal);
  if (!Number.isFinite(nominal) || nominal <= 0) {
    return {
      success: false,
      statusCode: 400,
      message: 'Nominal pembayaran harus berupa angka positif lebih dari 0.'
    };
  }

  // 3. Validasi daftar TagihanID
  const requestedTagihanIds = Array.from(
    new Set(
      [
        ...(Array.isArray(input.tagihanIds) ? input.tagihanIds : []),
        ...(input.tagihanId ? [input.tagihanId] : [])
      ]
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )
  );

  if (requestedTagihanIds.length === 0) {
    return {
      success: false,
      statusCode: 400,
      message: 'Minimal 1 TagihanID harus dipilih untuk melakukan pembayaran.'
    };
  }

  const idempotencyKey = String(input.idempotencyKey || '').trim() ||
    `AUTO_IDEM_${requestedTagihanIds.join('_')}_${nominal}_${Date.now()}_${generateUniqueTxSuffix()}`;

  // 4. Deduplikasi idempotency (anti double-click / double-submit)
  pruneCompletedIdempotency();
  const cachedCompleted = completedIdempotency.get(idempotencyKey);
  if (cachedCompleted) {
    return {
      ...cachedCompleted.result,
      deduplicated: true
    };
  }
  const existingFlight = inFlightIdempotency.get(idempotencyKey);
  if (existingFlight) {
    const res = await existingFlight;
    return { ...res, deduplicated: true };
  }

  const runPromise = (async (): Promise<TabunganBillPaymentResult> => {
    const preIdentity = buildStudentIdentityTokens({
      siswaId: input.siswaId,
      nopdkt: input.nopdkt,
      nisn: input.nisn,
      namaSiswa: input.namaSiswa
    });
    const lockKeys = [
      ...Array.from(preIdentity.idTokens).map((t) => `STUDENT_${t}`),
      ...requestedTagihanIds.map((t) => `TAGIHAN_${t.toUpperCase()}`)
    ];

    return withSerializedLocks(lockKeys, async (): Promise<TabunganBillPaymentResult> => {
      // Check idempotency again inside lock in case an identical request just committed
      const postLockCached = completedIdempotency.get(idempotencyKey);
      if (postLockCached) {
        return { ...postLockCached.result, deduplicated: true };
      }

      // 5. Baca Snapshot Resmi dari Google Spreadsheet (FAIL-LOUD jika gagal baca)
      let tagihanSnapshot: any[];
      let tabunganSnapshot: any[];
      let kasSnapshot: any[];
      let pembayaranSnapshot: any[];
      let invoiceSnapshot: any[];

      try {
        [tagihanSnapshot, tabunganSnapshot, kasSnapshot, pembayaranSnapshot, invoiceSnapshot] = await Promise.all([
          gateway.readSheet('TAGIHAN'),
          gateway.readSheet('TABUNGAN'),
          gateway.readSheet('KAS'),
          gateway.readSheet('PEMBAYARAN'),
          gateway.readSheet('INVOICE')
        ]);
      } catch (readErr: any) {
        return {
          success: false,
          statusCode: 503,
          message: `Gagal membaca data sumber dari Google Spreadsheet: ${readErr?.message || String(readErr)}. Transaksi dibatalkan tanpa mengubah data.`
        };
      }

      // 6. Temukan & validasi baris TAGIHAN target
      const cleanIdToken = (val: any) => String(val ?? '').replace(/^'+/, '').trim().toUpperCase();
      const matchedTagihanIndices: number[] = [];
      for (const reqId of requestedTagihanIds) {
        const cleanReq = cleanIdToken(reqId);
        const idx = tagihanSnapshot.findIndex(
          (row) => cleanIdToken(row?.TagihanID ?? row?.tagihanId ?? row?.id ?? '') === cleanReq
        );
        if (idx === -1) {
          return {
            success: false,
            statusCode: 404,
            message: `Tagihan dengan ID "${reqId}" tidak ditemukan di sheet TAGIHAN.`
          };
        }
        matchedTagihanIndices.push(idx);
      }

      const firstTagihan = tagihanSnapshot[matchedTagihanIndices[0]];
      const resolvedNoPdkt = String(
        input.nopdkt || firstTagihan?.NoPDKT || firstTagihan?.nopdkt || input.siswaId || firstTagihan?.SiswaID || ''
      ).trim();
      const resolvedSiswaId = String(
        input.siswaId || firstTagihan?.SiswaID || firstTagihan?.NoPDKT || resolvedNoPdkt || ''
      ).trim();
      const resolvedNisn = String(input.nisn || firstTagihan?.NISN || '').trim();
      const resolvedNamaSiswa = String(
        input.namaSiswa || firstTagihan?.NamaSiswa || firstTagihan?.namaSiswa || ''
      ).trim();
      const firstTagihanClassFromDesc = extractClassFromText(
        firstTagihan?.NamaBiaya ?? firstTagihan?.namaBiaya ?? firstTagihan?.Keterangan ?? ''
      );
      const resolvedKelas = String(
        firstTagihanClassFromDesc || firstTagihan?.Kelas || firstTagihan?.kelas || input.kelas || ''
      ).trim();

      const studentIdentity = buildStudentIdentityTokens({
        siswaId: resolvedSiswaId,
        nopdkt: resolvedNoPdkt,
        nisn: resolvedNisn,
        namaSiswa: resolvedNamaSiswa
      });

      // Pastikan semua tagihan milik siswa yang sama
      let totalSisaTagihan = 0;
      const targetInfos = matchedTagihanIndices.map((idx) => {
        const raw = tagihanSnapshot[idx];
        const info = getTagihanAmounts(raw);
        totalSisaTagihan += info.sisaTagihan;
        return { idx, raw, info };
      });

      for (const target of targetInfos) {
        if (!doesRowMatchStudent(target.raw, studentIdentity)) {
          return {
            success: false,
            statusCode: 400,
            message: `Tagihan "${target.info.tagihanId}" bukan milik siswa ${resolvedNamaSiswa || resolvedSiswaId}. Pembayaran multi-tagihan hanya diperbolehkan untuk siswa yang sama.`
          };
        }
      }

      if (totalSisaTagihan <= 0) {
        return {
          success: false,
          statusCode: 400,
          message: 'Tagihan yang dipilih sudah LUNAS (sisa tagihan = Rp 0).'
        };
      }

      if (nominal > totalSisaTagihan) {
        return {
          success: false,
          statusCode: 400,
          message: `Nominal pembayaran (Rp ${nominal.toLocaleString('id-ID')}) melebihi sisa tagihan (Rp ${totalSisaTagihan.toLocaleString('id-ID')}).`
        };
      }

      // 7. Hitung & validasi saldo TABUNGAN riil dari Spreadsheet (total & kronologis pada tanggal transaksi)
      const todayJakarta = (() => {
        try {
          return new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Jakarta',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
          }).format(new Date());
        } catch {
          const j = new Date(Date.now() + 7 * 60 * 60 * 1000);
          return `${j.getUTCFullYear()}-${String(j.getUTCMonth() + 1).padStart(2, '0')}-${String(j.getUTCDate()).padStart(2, '0')}`;
        }
      })();
      const tanggal = parseDateString(input.tanggal) || todayJakarta;
      const saldoTotal = computeStudentTabunganBalance(tabunganSnapshot, studentIdentity);
      const saldoSebelum = computeStudentTabunganBalance(tabunganSnapshot, studentIdentity, tanggal);
      if (saldoTotal < nominal) {
        return {
          success: false,
          statusCode: 400,
          message: `Saldo TABUNGAN siswa ${resolvedNamaSiswa || resolvedSiswaId} tidak mencukupi. Saldo tersedia: Rp ${saldoTotal.toLocaleString('id-ID')}, dibutuhkan: Rp ${nominal.toLocaleString('id-ID')}.`
        };
      }

      // 8. Hitung alokasi & mutasi terpisah per TagihanID across 5 sheets
      let remainingToAllocate = nominal;
      let runningSaldo = saldoSebelum;
      const nowIso = new Date().toISOString();
      const petugas = String(input.petugas || 'Bendahara Sekolah').trim();
      const studentCode = resolveStudentCode(resolvedNoPdkt, resolvedSiswaId, firstTagihan?.TagihanID ?? firstTagihan?.tagihanId);

      const workingTabunganRows = [...tabunganSnapshot];
      const workingKasRows = [...kasSnapshot];
      const workingPembayaranRows = [...pembayaranSnapshot];
      const workingInvoiceRows = [...invoiceSnapshot];

      const maxNoTabungan = tabunganSnapshot.reduce((max, r) => {
        const n = parseNumeric(r?.No ?? r?.no ?? 0);
        return !isNaN(n) && n > max ? n : max;
      }, tabunganSnapshot.length);

      const updatedTagihanRows = tagihanSnapshot.map((r) => ({ ...r }));
      const allocations: AllocatedTagihanDetail[] = [];

      const tabunganRowsToAppend: Record<string, any>[] = [];
      const kasRowsToAppend: Record<string, any>[] = [];
      const pembayaranRowsToAppend: Record<string, any>[] = [];
      const invoiceRowsToAppend: Record<string, any>[] = [];

      const tagihanOriginalPatches: Array<{
        tagihanId: string;
        patch: Record<string, any>;
        restorePatch: Record<string, any>;
      }> = [];

      const customCatatan = String(input.catatan || '').trim();

      for (const target of targetInfos) {
        if (remainingToAllocate <= 0) break;
        const payForThis = Math.min(remainingToAllocate, target.info.sisaTagihan);
        if (payForThis <= 0) continue;

        const newTotalBayar = target.info.totalBayar + payForThis;
        const newSisa = Math.max(0, target.info.totalTagihan - newTotalBayar);
        const newStatus: 'SEBAGIAN' | 'LUNAS' = newSisa === 0 ? 'LUNAS' : 'SEBAGIAN';
        const hadPriorPayment = target.info.totalBayar > 0;
        const jenisBayarLabel = newStatus === 'LUNAS'
          ? (hadPriorPayment ? 'Pelunasan' : 'Bayar')
          : 'Cicilan';

        // Generate ID unik berurutan untuk masing-masing tagihan yang dibayar
        const itemTabunganId = nextStructuredStudentTxId(workingTabunganRows, ['TabunganID', 'tabunganId', 'id'], `TAR_${studentCode}_`);
        const itemPembayaranId = nextStructuredStudentTxId(workingPembayaranRows, ['PembayaranID', 'pembayaranId', 'id'], `BAY_${studentCode}_`);
        const itemInvoiceId = nextStructuredStudentTxId(workingInvoiceRows, ['InvoiceID', 'invoiceId', 'id'], `INV_${studentCode}_`);
        const itemKasId = nextStructuredStudentTxId(workingKasRows, ['KasID', 'kasId', 'id'], `KM_${studentCode}_`);

        const itemSaldoSebelum = runningSaldo;
        const itemSaldoSesudah = Math.max(0, itemSaldoSebelum - payForThis);
        runningSaldo = itemSaldoSesudah;

        const itemTagihanId = target.info.tagihanId;
        const itemBiaya = target.info.namaBiaya || itemTagihanId;
        const itemKelas = String(
          extractClassFromText(itemBiaya) ||
          target.raw?.Kelas ||
          target.raw?.kelas ||
          resolvedKelas
        ).trim();

        const stripCicilanWhenLunas = (text: string): string => {
          return String(text || '')
            .replace(/\bCicilan(?:\s+\d+\s+Tagihan(?:\s+Sekaligus)?)?\b/gi, jenisBayarLabel)
            .replace(/\bPembayaran\s+\d+\s+Tagihan(?:\s+Sekaligus)?\b/gi, jenisBayarLabel)
            .replace(/\s+/g, ' ')
            .trim();
        };

        let itemCatatan: string;
        if (customCatatan) {
          if (newStatus === 'LUNAS') {
            const sanitizedCustom = stripCicilanWhenLunas(customCatatan);
            const hasBiaya = Boolean(itemBiaya && sanitizedCustom.toLowerCase().includes(itemBiaya.toLowerCase()));
            const isMultiSummaryNote = /^\s*(?:Bayar|Pelunasan)\b(?:\s*\(|$)/i.test(sanitizedCustom) || /\b\d+\s+Tagihan\b/i.test(customCatatan);
            if (isMultiSummaryNote || !sanitizedCustom) {
              itemCatatan = `${jenisBayarLabel} ${itemBiaya} [${itemInvoiceId}]`;
            } else {
              itemCatatan = hasBiaya ? `${sanitizedCustom} [${itemInvoiceId}]` : `${sanitizedCustom} (${itemBiaya}) [${itemInvoiceId}]`;
            }
          } else {
            const hasBiayaInCustom = Boolean(itemBiaya && customCatatan.toLowerCase().includes(itemBiaya.toLowerCase()));
            itemCatatan = hasBiayaInCustom ? `${customCatatan} [${itemInvoiceId}]` : `${customCatatan} (${itemBiaya}) [${itemInvoiceId}]`;
          }
        } else {
          itemCatatan = `${jenisBayarLabel} Tagihan (${itemBiaya} / ${itemTagihanId}) via Saldo Tabungan [${itemInvoiceId}]`;
        }

        // 1) Baris TAGIHAN (update baris tagihan masing-masing + isi kolom Keterangan)
        // Jika status akhir sudah LUNAS, bersihkan kata "Cicilan" dari keterangan agar tidak membingungkan.
        const existingRow = updatedTagihanRows[target.idx];
        const rawPrevKet = existingRow?.Keterangan ?? existingRow?.keterangan ?? '';
        let cleanPrevKet = String(rawPrevKet).trim() === '-' ? '' : String(rawPrevKet).trim();
        if (newStatus === 'LUNAS' && cleanPrevKet) {
          cleanPrevKet = cleanPrevKet.replace(/\bCicilan\b/gi, 'Pembayaran').replace(/\s+/g, ' ').trim();
        }
        const nextKeterangan = cleanPrevKet
          ? (cleanPrevKet.includes(itemInvoiceId) ? cleanPrevKet : `${cleanPrevKet}; ${itemCatatan}`)
          : itemCatatan;

        const nextPatch = {
          TanggalBayar: tanggal,
          TotalBayar: newTotalBayar,
          SisaTagihan: newSisa,
          Status: newStatus,
          Keterangan: nextKeterangan
        };
        tagihanOriginalPatches.push({
          tagihanId: itemTagihanId,
          patch: nextPatch,
          restorePatch: {
            TanggalBayar: existingRow?.TanggalBayar ?? existingRow?.tanggalBayar ?? '',
            TotalBayar: existingRow?.TotalBayar ?? existingRow?.totalBayar ?? target.info.totalBayar,
            SisaTagihan: existingRow?.SisaTagihan ?? existingRow?.sisaTagihan ?? target.info.sisaTagihan,
            Status: existingRow?.Status ?? existingRow?.status ?? target.info.status,
            Keterangan: rawPrevKet
          }
        });

        updatedTagihanRows[target.idx] = {
          ...existingRow,
          ...nextPatch
        };

        // 2) Baris TABUNGAN (1 baris penarikan per TagihanID, saldoSebelumnya -> SaldoAkhir berantai)
        const itemTabunganRow = {
          No: maxNoTabungan + tabunganRowsToAppend.length + 1,
          TabunganID: itemTabunganId,
          SiswaID: resolvedSiswaId || resolvedNoPdkt,
          NISN: resolvedNisn,
          NamaSiswa: resolvedNamaSiswa,
          Kelas: itemKelas,
          Tanggal: tanggal,
          Jenis: 'TARIK',
          Debit: 0,
          Kredit: payForThis,
          saldoSebelumnya: itemSaldoSebelum,
          SaldoAkhir: itemSaldoSesudah,
          PetugasID: petugas,
          Keterangan: `Penarikan Tabungan untuk ${jenisBayarLabel} Tagihan ${itemBiaya} (${itemTagihanId}) - Ref ${itemInvoiceId}`,
          Status: 'SUKSES',
          CreatedAt: nowIso
        };
        tabunganRowsToAppend.push(itemTabunganRow);
        workingTabunganRows.push(itemTabunganRow);

        // 3) Baris KAS (1 baris kas masuk per TagihanID)
        const itemKasRow = {
          KasID: itemKasId,
          Tanggal: tanggal,
          Kategori: 'Pembayaran Tagihan',
          Jenis: 'MASUK',
          Masuk: payForThis,
          Keluar: 0,
          Nominal: payForThis,
          Keterangan: `${jenisBayarLabel} Tagihan Siswa ${resolvedNamaSiswa} (${itemBiaya} / ${itemTagihanId}) - Sumber Dana TABUNGAN`,
          Petugas: petugas,
          Referensi: itemInvoiceId,
          Status: 'TERCATAT',
          CreatedAt: nowIso,
          UpdatedAt: nowIso
        };
        kasRowsToAppend.push(itemKasRow);
        workingKasRows.push(itemKasRow);

        // 4) Baris PEMBAYARAN (1 baris pembayaran per TagihanID)
        const itemPembayaranRow = {
          PembayaranID: itemPembayaranId,
          TagihanID: itemTagihanId,
          InvoiceID: itemInvoiceId,
          SiswaID: resolvedSiswaId || resolvedNoPdkt,
          NamaSiswa: resolvedNamaSiswa,
          Kelas: itemKelas,
          Tanggal: tanggal,
          MetodePembayaran: 'TABUNGAN',
          Nominal: payForThis,
          Status: 'PAID',
          Catatan: itemCatatan
        };
        pembayaranRowsToAppend.push(itemPembayaranRow);
        workingPembayaranRows.push(itemPembayaranRow);

        // 5) Baris INVOICE (1 baris invoice per TagihanID)
        const itemInvoiceRow = {
          InvoiceID: itemInvoiceId,
          PembayaranID: itemPembayaranId,
          TagihanID: itemTagihanId,
          SiswaID: resolvedSiswaId || resolvedNoPdkt,
          NamaSiswa: resolvedNamaSiswa,
          Kelas: itemKelas,
          Tanggal: tanggal,
          MetodePembayaran: 'TABUNGAN',
          Total: payForThis,
          Status: 'PAID',
          Catatan: itemCatatan
        };
        invoiceRowsToAppend.push(itemInvoiceRow);
        workingInvoiceRows.push(itemInvoiceRow);

        allocations.push({
          tagihanId: itemTagihanId,
          namaBiaya: target.info.namaBiaya,
          totalTagihan: target.info.totalTagihan,
          totalBayarSebelum: target.info.totalBayar,
          nominalDibayar: payForThis,
          totalBayarSesudah: newTotalBayar,
          sisaSebelum: target.info.sisaTagihan,
          sisaSesudah: newSisa,
          statusSesudah: newStatus,
          pembayaranId: itemPembayaranId,
          invoiceId: itemInvoiceId,
          tabunganId: itemTabunganId,
          kasId: itemKasId,
          keterangan: nextKeterangan
        });

        remainingToAllocate -= payForThis;
      }

      const saldoSesudah = runningSaldo;
      const primaryTabunganRow = tabunganRowsToAppend[0];
      const primaryKasRow = kasRowsToAppend[0];
      const primaryPembayaranRow = pembayaranRowsToAppend[0];
      const primaryInvoiceRow = invoiceRowsToAppend[0];
      const tabunganId = primaryTabunganRow?.TabunganID || '';
      const kasId = primaryKasRow?.KasID || '';
      const pembayaranId = primaryPembayaranRow?.PembayaranID || '';
      const invoiceId = primaryInvoiceRow?.InvoiceID || '';

      // 10. Eksekusi penulisan 5 sheet (per-baris untuk setiap tagihan) dengan pelacakan & rollback penuh jika gagal
      const writtenStages: PaymentSheetName[] = [];
      const markStageWritten = (stage: PaymentSheetName) => {
        if (!writtenStages.includes(stage)) {
          writtenStages.push(stage);
        }
      };

      const appendedTabunganIds: string[] = [];
      const appendedKasIds: string[] = [];
      const appendedPembayaranIds: string[] = [];
      const appendedInvoiceIds: string[] = [];
      let tagihanUsedUpdateRow = false;

      const deleteIdsOrSyncSnapshot = async (
        sheet: PaymentSheetName,
        idKey: string,
        ids: string[],
        snapshot: any[]
      ) => {
        try {
          for (let k = ids.length - 1; k >= 0; k--) {
            await gateway.deleteRecord(sheet, idKey, ids[k]);
          }
        } catch {
          if (snapshot.length > 0) {
            await gateway.syncSheet(sheet, snapshot, true);
          } else {
            throw new Error(`Gagal rollback ${sheet}`);
          }
        }
      };

      const rollbackAll = async (failedStage: string, errMsg: string): Promise<TabunganBillPaymentResult> => {
        const rollbackDetails: { sheet: string; restored: boolean; error?: string }[] = [];

        for (let i = writtenStages.length - 1; i >= 0; i--) {
          const sheet = writtenStages[i];
          try {
            if (sheet === 'TAGIHAN') {
              if (tagihanUsedUpdateRow && gateway.updateRow) {
                for (const item of tagihanOriginalPatches) {
                  await gateway.updateRow('TAGIHAN', 'TagihanID', item.tagihanId, item.restorePatch);
                }
              } else {
                await gateway.syncSheet('TAGIHAN', tagihanSnapshot, true);
              }
            } else if (sheet === 'TABUNGAN') {
              await deleteIdsOrSyncSnapshot('TABUNGAN', 'TabunganID', appendedTabunganIds, tabunganSnapshot);
            } else if (sheet === 'KAS') {
              await deleteIdsOrSyncSnapshot('KAS', 'KasID', appendedKasIds, kasSnapshot);
            } else if (sheet === 'PEMBAYARAN') {
              await deleteIdsOrSyncSnapshot('PEMBAYARAN', 'PembayaranID', appendedPembayaranIds, pembayaranSnapshot);
            } else if (sheet === 'INVOICE') {
              await deleteIdsOrSyncSnapshot('INVOICE', 'InvoiceID', appendedInvoiceIds, invoiceSnapshot);
            }
            rollbackDetails.push({ sheet, restored: true });
          } catch (rbErr: any) {
            rollbackDetails.push({
              sheet,
              restored: false,
              error: rbErr?.message || String(rbErr)
            });
          }
        }

        const allRestored = rollbackDetails.every((d) => d.restored);
        return {
          success: false,
          statusCode: 502,
          rolledBack: allRestored,
          failedStage,
          rollbackDetails,
          message: allRestored
            ? `Pembayaran gagal saat menyimpan ke sheet ${failedStage} (${errMsg}). Seluruh perubahan sebelumnya telah dibatalkan (rollback) ke kondisi semula.`
            : `Pembayaran gagal saat menyimpan ke sheet ${failedStage} (${errMsg}) dan sebagian rollback gagal (${rollbackDetails.filter((d) => !d.restored).map((d) => d.sheet).join(', ')}).`
        };
      };

      try {
        for (const row of tabunganRowsToAppend) {
          await gateway.appendRow('TABUNGAN', row);
          appendedTabunganIds.push(row.TabunganID);
          markStageWritten('TABUNGAN');
        }
      } catch (err: any) {
        return await rollbackAll('TABUNGAN', err?.message || String(err));
      }

      try {
        for (const row of kasRowsToAppend) {
          await gateway.appendRow('KAS', row);
          appendedKasIds.push(row.KasID);
          markStageWritten('KAS');
        }
      } catch (err: any) {
        return await rollbackAll('KAS', err?.message || String(err));
      }

      try {
        if (gateway.updateRow && tagihanOriginalPatches.length > 0) {
          let rowUpdateWorked = true;
          for (const item of tagihanOriginalPatches) {
            try {
              await gateway.updateRow('TAGIHAN', 'TagihanID', item.tagihanId, item.patch);
              tagihanUsedUpdateRow = true;
            } catch (updErr: any) {
              const msg = String(updErr?.message || '');
              if (msg.toLowerCase().includes('aksi tidak dikenal') || msg.toLowerCase().includes('tidak ditemukan')) {
                rowUpdateWorked = false;
                break;
              }
              throw updErr;
            }
          }
          if (!rowUpdateWorked) {
            tagihanUsedUpdateRow = false;
            await gateway.syncSheet('TAGIHAN', updatedTagihanRows, true);
          }
        } else {
          await gateway.syncSheet('TAGIHAN', updatedTagihanRows, true);
        }
        markStageWritten('TAGIHAN');
      } catch (err: any) {
        return await rollbackAll('TAGIHAN', err?.message || String(err));
      }

      try {
        for (const row of pembayaranRowsToAppend) {
          await gateway.appendRow('PEMBAYARAN', row);
          appendedPembayaranIds.push(row.PembayaranID);
          markStageWritten('PEMBAYARAN');
        }
      } catch (err: any) {
        return await rollbackAll('PEMBAYARAN', err?.message || String(err));
      }

      try {
        for (const row of invoiceRowsToAppend) {
          await gateway.appendRow('INVOICE', row);
          appendedInvoiceIds.push(row.InvoiceID);
          markStageWritten('INVOICE');
        }
      } catch (err: any) {
        return await rollbackAll('INVOICE', err?.message || String(err));
      }

      const finalStatusLabel = allocations.every((a) => a.statusSesudah === 'LUNAS') ? 'LUNAS' : 'SEBAGIAN';
      const multiCountNote = allocations.length > 1 ? ` (${allocations.length} transaksi terpisah per sheet)` : '';
      const successResult: TabunganBillPaymentResult = {
        success: true,
        statusCode: 200,
        message: `Pembayaran Rp ${nominal.toLocaleString('id-ID')} via TABUNGAN berhasil dicatat (${finalStatusLabel})${multiCountNote} dan tersinkron ke 5 sheet Spreadsheet.`,
        transaction: {
          idempotencyKey,
          pembayaranId,
          invoiceId,
          tabunganId,
          kasId,
          pembayaranIds: pembayaranRowsToAppend.map((r) => r.PembayaranID),
          invoiceIds: invoiceRowsToAppend.map((r) => r.InvoiceID),
          tabunganIds: tabunganRowsToAppend.map((r) => r.TabunganID),
          kasIds: kasRowsToAppend.map((r) => r.KasID),
          tagihanIds: allocations.map((a) => a.tagihanId),
          siswaId: resolvedSiswaId || resolvedNoPdkt,
          nopdkt: resolvedNoPdkt,
          namaSiswa: resolvedNamaSiswa,
          kelas: resolvedKelas,
          tanggal,
          metodePembayaran: 'TABUNGAN',
          nominal,
          saldoTabunganSebelum: saldoSebelum,
          saldoTabunganSesudah: saldoSesudah,
          allocations,
          tabunganRow: primaryTabunganRow,
          kasRow: primaryKasRow,
          pembayaranRow: primaryPembayaranRow,
          invoiceRow: primaryInvoiceRow,
          tabunganRows: tabunganRowsToAppend,
          kasRows: kasRowsToAppend,
          pembayaranRows: pembayaranRowsToAppend,
          invoiceRows: invoiceRowsToAppend
        },
        updatedSnapshots: {
          tabunganRows: [...tabunganSnapshot, ...tabunganRowsToAppend],
          kasRows: [...kasSnapshot, ...kasRowsToAppend],
          tagihanRows: updatedTagihanRows,
          pembayaranRows: [...pembayaranSnapshot, ...pembayaranRowsToAppend],
          invoiceRows: [...invoiceSnapshot, ...invoiceRowsToAppend]
        }
      };

      completedIdempotency.set(idempotencyKey, { timestamp: Date.now(), result: successResult });
      return successResult;
    });
  })();

  inFlightIdempotency.set(idempotencyKey, runPromise);
  try {
    return await runPromise;
  } finally {
    inFlightIdempotency.delete(idempotencyKey);
  }
}
