import { DEFAULT_APP_CONFIG, normalizeProductionGasUrl } from '../data/config';
import { fetchFromGAS } from './api';
import { parseCSV } from '../utils/googleSheetSync';
import {
  executeTabunganBillPayment,
  SheetGateway,
  TabunganBillPaymentInput,
  TabunganBillPaymentResult,
} from './tabunganPaymentEngine';

export interface SafeJsonResponse {
  ok: boolean;
  status: number;
  isHtml: boolean;
  isJson: boolean;
  json: any;
  text: string;
}

export function looksLikeHtml(text: string): boolean {
  const trimmed = String(text || '').trim().toLowerCase();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('<') ||
    trimmed.includes('<!doctype') ||
    trimmed.includes('<html') ||
    trimmed.includes('<head>')
  );
}

export async function parseJsonResponseSafe(res: Response): Promise<SafeJsonResponse> {
  const text = await res.text().catch(() => '');
  const isHtml = looksLikeHtml(text);
  let json: any = null;
  let isJson = false;

  if (!isHtml && text.trim()) {
    try {
      json = JSON.parse(text);
      isJson = true;
    } catch {
      isJson = false;
    }
  }

  return {
    ok: res.ok,
    status: res.status,
    isHtml,
    isJson,
    json,
    text,
  };
}

export function shouldFallbackToClientGateway(parsed: Pick<SafeJsonResponse, 'isHtml' | 'isJson' | 'status'>): boolean {
  return parsed.isHtml || !parsed.isJson || parsed.status === 404 || parsed.status === 405;
}

export async function fetchSheetGvizRows(
  sheetName: string,
  spreadsheetId: string = DEFAULT_APP_CONFIG.spreadsheetId
): Promise<any[]> {
  const upper = sheetName.trim().toUpperCase();
  const targetSsId = (spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId || '1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro').trim();
  const gvizUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(targetSsId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(upper)}&_t=${Date.now()}`;

  const resp = await fetch(gvizUrl, { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error(`Sheet "${upper}" pada Google Spreadsheet (${targetSsId}) tidak dapat diakses (HTTP ${resp.status}).`);
  }

  const csvText = await resp.text();
  if (looksLikeHtml(csvText)) {
    throw new Error(`Google Spreadsheet mengembalikan halaman HTML untuk sheet "${upper}". Pastikan akses Spreadsheet adalah "Anyone with the link - Viewer".`);
  }

  return parseCSV(csvText);
}

export async function fetchSheetDataWithGvizFallback(
  sheetName: string,
  spreadsheetId: string = DEFAULT_APP_CONFIG.spreadsheetId,
  options?: { force?: boolean; bypassRecent?: boolean; scriptUrl?: string }
): Promise<{ data: any[]; source: string }> {
  const upper = sheetName.trim().toUpperCase();
  const targetSsId = (spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId || '1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro').trim();

  const query = new URLSearchParams();
  if (options?.force) query.set('force', 'true');
  if (options?.bypassRecent) query.set('bypassRecent', 'true');
  if (targetSsId) query.set('spreadsheetId', targetSsId);
  const qs = query.toString();

  try {
    const res = await fetch(`/api/sheet-data/${encodeURIComponent(upper)}${qs ? `?${qs}` : ''}`);
    const parsed = await parseJsonResponseSafe(res);
    if (res.ok && parsed.isJson && parsed.json?.success && Array.isArray(parsed.json.data)) {
      return { data: parsed.json.data, source: parsed.json.source || 'backend-api' };
    }
  } catch {
    // Fallback ke Google Sheets gviz langsung di browser
  }

  const gvizRows = await fetchSheetGvizRows(upper, targetSsId);
  return { data: gvizRows, source: 'browser-gviz-live' };
}

function assertBrowserGasSuccess(res: any, contextLabel: string) {
  if (!res) {
    throw new Error(`${contextLabel}: Tidak ada respons dari Google Apps Script.`);
  }
  if (res.isHtml || res.status === 'html_response') {
    throw new Error(`${contextLabel}: Google Apps Script mengembalikan halaman HTML (otorisasi 'Anyone' belum aktif atau URL Deployment salah).`);
  }
  if (res.isOffline || res.status === 'offline_fallback' || res.status === 'network_error') {
    throw new Error(`${contextLabel}: ${res.message || res.error || 'Gagal terhubung ke Google Apps Script.'}`);
  }
  if (res.success === false || res.status === 'error' || res.status === 'skipped' || res.error) {
    throw new Error(`${contextLabel}: ${res.message || res.error || 'Operasi ditolak oleh Google Apps Script.'}`);
  }
}

function extractGasRows(res: any): any[] {
  if (!res) return [];
  if (Array.isArray(res.data)) return res.data;
  if (res.data && Array.isArray(res.data.data)) return res.data.data;
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.result)) return res.result;
  return [];
}

const verifiedBrowserGasCache = new Map<string, number>();

export async function verifyBrowserGasReadiness(spreadsheetId: string, scriptUrl: string): Promise<void> {
  const targetSsId = (spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId).trim();
  const targetUrl = normalizeProductionGasUrl(scriptUrl);
  if (!targetUrl) {
    throw new Error('Script URL Google Apps Script belum dikonfigurasi di Pengaturan Database.');
  }

  const cacheKey = `${targetSsId}::${targetUrl}`;
  const cachedUntil = verifiedBrowserGasCache.get(cacheKey) || 0;
  if (Date.now() < cachedUntil) {
    return;
  }

  const pingRes = await fetchFromGAS(targetUrl, {
    action: 'ping',
    spreadsheetId: targetSsId,
  });

  if (pingRes?.isHtml || pingRes?.status === 'html_response') {
    throw new Error("URL Web App Google Apps Script mengembalikan HTML (otorisasi belum aktif atau URL salah). Periksa Deployment Apps Script.");
  }
  if (pingRes?.isOffline || pingRes?.status === 'offline_fallback') {
    throw new Error(`Tidak dapat terhubung ke Google Apps Script: ${pingRes?.message || 'Koneksi gagal'}`);
  }

  if (pingRes?.success && pingRes?.online) {
    if (pingRes.spreadsheetId && String(pingRes.spreadsheetId).trim() !== targetSsId) {
      throw new Error(`Google Apps Script terhubung ke Spreadsheet "${pingRes.spreadsheetId}", bukan "${targetSsId}".`);
    }
    verifiedBrowserGasCache.set(cacheKey, Date.now() + 30000);
    return;
  }

  const msgLower = String(pingRes?.message || pingRes?.error || '').toLowerCase();
  if (msgLower.includes('aksi tidak dikenal')) {
    const [gasInvRes, gvizInvRows] = await Promise.all([
      fetchFromGAS(targetUrl, { action: 'GET_SHEET', sheetName: 'INVOICE', spreadsheetId: targetSsId }),
      fetchSheetGvizRows('INVOICE', targetSsId).catch(() => [] as any[]),
    ]);
    const gasInvRows = extractGasRows(gasInvRes);
    if (gvizInvRows.length === 0 && gasInvRows.length > 0) {
      throw new Error(
        `Web App Google Apps Script masih menjalankan versi lama yang terhubung ke Spreadsheet lain (INVOICE GAS berisi ${gasInvRows.length} baris, sedangkan Spreadsheet produksi ${targetSsId} kosong). Silakan salin isi file Code.gs terbaru ke editor Apps Script lalu klik Deploy -> New deployment.`
      );
    }

    const [gasTagRes, gvizTagRows] = await Promise.all([
      fetchFromGAS(targetUrl, { action: 'GET_SHEET', sheetName: 'TAGIHAN', spreadsheetId: targetSsId }),
      fetchSheetGvizRows('TAGIHAN', targetSsId).catch(() => [] as any[]),
    ]);
    const gasTagRows = extractGasRows(gasTagRes);
    if (gvizTagRows.length > 0 && gasTagRows.length > 0) {
      const gvizFirstId = String(gvizTagRows[0]?.TagihanID || '').trim().toUpperCase();
      const gasHasMatch = gasTagRows.some((r: any) => String(r?.TagihanID || '').trim().toUpperCase() === gvizFirstId);
      if (gvizFirstId && !gasHasMatch) {
        throw new Error(
          `Web App Google Apps Script terhubung ke Spreadsheet yang berbeda dari ${targetSsId} (TagihanID "${gvizFirstId}" tidak cocok). Silakan deploy ulang Code.gs terbaru pada Web App Google Apps Script.`
        );
      }
    }
  }

  verifiedBrowserGasCache.set(cacheKey, Date.now() + 30000);
}

export function createClientGasSheetGateway(spreadsheetId: string, scriptUrl: string): SheetGateway {
  const targetSsId = (spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId).trim();
  const targetUrl = normalizeProductionGasUrl(scriptUrl);

  return {
    readSheet: async (sheetName: string) => {
      const upper = sheetName.trim().toUpperCase();
      try {
        return await fetchSheetGvizRows(upper, targetSsId);
      } catch (gvizErr) {
        const gasRes = await fetchFromGAS(targetUrl, {
          action: 'GET_SHEET',
          sheetName: upper,
          spreadsheetId: targetSsId,
        });
        assertBrowserGasSuccess(gasRes, `Baca ${upper}`);
        return extractGasRows(gasRes);
      }
    },
    appendRow: async (sheetName: string, row: Record<string, any>) => {
      const upper = sheetName.trim().toUpperCase();
      let gasRes = await fetchFromGAS(targetUrl, {
        action: 'APPEND_ROW',
        table: upper,
        sheetName: upper,
        recordData: row,
        spreadsheetId: targetSsId,
      });
      if (String(gasRes?.message || gasRes?.error || '').toLowerCase().includes('aksi tidak dikenal')) {
        gasRes = await fetchFromGAS(targetUrl, {
          action: 'CREATE',
          table: upper,
          sheetName: upper,
          recordData: row,
          spreadsheetId: targetSsId,
        });
      }
      assertBrowserGasSuccess(gasRes, `Append ${upper}`);
    },
    updateRow: async (sheetName: string, idKey: string, idValue: string, patch: Record<string, any>) => {
      const upper = sheetName.trim().toUpperCase();
      const gasRes = await fetchFromGAS(targetUrl, {
        action: 'UPDATE',
        sheetName: upper,
        table: upper,
        idKey,
        idValue,
        recordData: patch,
        spreadsheetId: targetSsId,
      });
      assertBrowserGasSuccess(gasRes, `Update ${upper}`);
    },
    syncSheet: async (sheetName: string, rows: Record<string, any>[], forceTruncate: boolean = false) => {
      const upper = sheetName.trim().toUpperCase();
      if (!Array.isArray(rows) || rows.length === 0) return;
      const gasRes = await fetchFromGAS(targetUrl, {
        action: 'syncData',
        table: upper,
        sheetName: upper,
        data: rows,
        spreadsheetId: targetSsId,
        forceTruncate,
      });
      assertBrowserGasSuccess(gasRes, `Sync ${upper}`);
    },
    deleteRecord: async (sheetName: string, idKey: string, idValue: string) => {
      const upper = sheetName.trim().toUpperCase();
      const gasRes = await fetchFromGAS(targetUrl, {
        action: 'DELETE',
        sheetName: upper,
        table: upper,
        idKey,
        idValue,
        spreadsheetId: targetSsId,
      });
      const msgLower = String(gasRes?.message || gasRes?.error || '').toLowerCase();
      if (msgLower.includes('data tidak ditemukan') || msgLower.includes('kosong')) {
        return;
      }
      assertBrowserGasSuccess(gasRes, `Rollback Delete ${upper}`);
    },
  };
}

export async function executeClientTabunganBillPayment(
  payload: TabunganBillPaymentInput,
  spreadsheetId: string,
  scriptUrl: string
): Promise<TabunganBillPaymentResult> {
  const targetSsId = (spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId).trim();
  const targetUrl = normalizeProductionGasUrl(scriptUrl);
  if (!targetUrl) {
    return {
      success: false,
      statusCode: 400,
      message: 'Script URL Google Apps Script belum dikonfigurasi.',
    };
  }

  try {
    await verifyBrowserGasReadiness(targetSsId, targetUrl);
  } catch (err: any) {
    return {
      success: false,
      statusCode: 503,
      message: err?.message || 'Web App Google Apps Script belum siap.',
    };
  }

  const gateway = createClientGasSheetGateway(targetSsId, targetUrl);
  return executeTabunganBillPayment(gateway, payload);
}
