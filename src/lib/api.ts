import { Student } from '../types';
import { DEFAULT_APP_CONFIG, normalizeProductionGasUrl } from '../data/config';

// Converts a File to Base64
export const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = error => reject(error);
  });
};

const MAX_GAS_UPLOAD_BYTES = 18 * 1024 * 1024; // 18 MB raw (~24 MB base64, aman di bawah batas 32 MB Cloud Run)

export interface UploadOptimizationOptions {
  maxDim?: number;
  quality?: number;
  skipThresholdBytes?: number;
  onStageChange?: (
    stage: 'compressing' | 'uploading',
    detail?: { originalBytes: number; finalBytes: number; durationMs?: number }
  ) => void;
}

// Kompres gambar di browser menggunakan createImageBitmap + Canvas agar unggahan Google Drive jauh lebih cepat dan ringan
const optimizeImageFileForUpload = async (
  file: File,
  opts?: UploadOptimizationOptions
): Promise<File> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return file;
  const type = (file.type || '').toLowerCase();
  if (!type.startsWith('image/') || type.includes('svg') || type.includes('gif')) return file;
  const skipThreshold = opts?.skipThresholdBytes ?? 120 * 1024;
  if (file.size <= skipThreshold) return file;

  const maxDim = opts?.maxDim ?? 1280;
  const quality = opts?.quality ?? (file.size > 1500 * 1024 ? 0.72 : 0.76);

  const renderResized = (w: number, h: number, drawSource: CanvasImageSource): Promise<File> => {
    return new Promise((resolve) => {
      try {
        let width = w;
        let height = h;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(file);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(drawSource, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) return resolve(file);
            const cleanBase = file.name.replace(/\.[^/.]+$/, '');
            resolve(new File([blob], `${cleanBase}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          quality
        );
      } catch {
        resolve(file);
      }
    });
  };

  // Jalur cepat asinkron off-main-thread via createImageBitmap
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const out = await renderResized(bitmap.width, bitmap.height, bitmap);
      try { bitmap.close(); } catch {}
      return out;
    } catch {
      // Fallback ke HTMLImageElement bila format tidak didukung createImageBitmap
    }
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        URL.revokeObjectURL(objectUrl);
        const out = await renderResized(img.width, img.height, img);
        resolve(out);
      } catch {
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
};

export const assertGasWriteSuccess = (
  res: any,
  contextLabel = 'Sinkronisasi Spreadsheet',
  options?: { allowSkipped?: boolean }
) => {
  if (!res) {
    throw new Error(`${contextLabel} gagal: Server tidak memberikan respons.`);
  }
  if (
    res.success === false ||
    res.status === 'error' ||
    res.status === 'offline_fallback' ||
    res.status === 'html_response' ||
    res.isOffline === true ||
    res.isHtml === true ||
    Boolean(res.error)
  ) {
    throw new Error(String(res.error || res.message || `${contextLabel} gagal disimpan ke Google Spreadsheet.`));
  }
  if (res.status === 'skipped' && !options?.allowSkipped) {
    throw new Error(String(res.message || `${contextLabel} ditolak oleh proteksi server (skipped).`));
  }
  return res;
};

const isGasIframeRuntime =
  typeof window !== 'undefined' &&
  (Boolean((window as any).google?.script?.run) ||
    window.location.hostname.includes('googleusercontent.com') ||
    window.location.hostname.includes('script.google.com'));

let preferBackendGasProxy = typeof window !== 'undefined' && !isGasIframeRuntime;

export const fetchFromGAS = async (url: string, payload: any) => {
  const resolvedUrl = normalizeProductionGasUrl(url);
  if (!resolvedUrl) throw new Error("Google Apps Script URL is not configured. Go to Settings.");
  
  // Circuit Breaker: Cegah transmisi array kosong pada aksi tulis/sinkron sheet kecuali forceTruncate/forceWipeEmpty diaktifkan
  const syncWriteActions = ['syncData', 'syncTable', 'SYNC_SHEET', 'sync', 'SYNC', 'SYNC_DATA', 'SYNC_TABLE', 'db_import'];
  const isForcedEmptyTruncate = Boolean(payload?.forceTruncate || payload?.forceWipeEmpty);
  if (payload && syncWriteActions.includes(payload.action) && !isForcedEmptyTruncate) {
    const candidateData = payload.data ?? payload.records ?? payload.students;
    if (Array.isArray(candidateData) && candidateData.length === 0) {
      console.warn(`[Anti-Empty Circuit Breaker] Mencegah pengiriman payload kosong ke GAS action '${payload.action}' tabel '${payload.table || payload.sheetName || 'target'}'.`);
      return {
        status: 'skipped',
        success: true,
        ok: true,
        message: `Proteksi Keamanan Aktif: Pengiriman data kosong ke sheet '${payload.table || payload.sheetName || 'target'}' dicegah agar data di spreadsheet tidak terhapus.`
      };
    }
  }

  const targetSpreadsheetId = payload?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
  const enrichedPayload = {
    spreadsheetId: targetSpreadsheetId,
    ...payload
  };
  const isUploadAction = ['upload', 'UPLOAD', 'uploadFile', 'upload_pdf_drive'].includes(String(enrichedPayload?.action || ''));
  const isNonIdempotentWrite = [
    'upload', 'UPLOAD', 'uploadFile', 'upload_pdf_drive',
    'APPEND_ROW', 'appendRow', 'CREATE', 'SAVE_RECORD', 'SAVE_SUARA_KOMUNITAS',
    'tabungan_add', 'TABUNGAN_ADD', 'tambah_tabungan', 'bayar_add', 'submitPembayaran', 'SUBMIT_PEMBAYARAN'
  ].includes(String(enrichedPayload?.action || ''));

  let directErrorMsg = '';
  const tryDirectFetch = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), isUploadAction || isNonIdempotentWrite ? 48000 : 30000);
    try {
      const response = await fetch(resolvedUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8'
        },
        body: JSON.stringify(enrichedPayload),
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }

      const text = await response.text();
      const trimmed = text.trim();
      if (trimmed.startsWith('<') || trimmed.toLowerCase().includes('<!doctype') || trimmed.toLowerCase().includes('<html')) {
        throw new Error("Google Apps Script mengembalikan dokumen HTML alih-alih JSON (izin 'Anyone' belum aktif atau redirect Google).");
      }

      let data: any;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }

      if (data && data.error) {
        throw new Error(data.error);
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  };

  // Attempt via backend proxy (/api/gas-proxy) - avoids CORS redirect errors in browsers
  const executeProxy = async (retryCount = 0): Promise<any> => {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), isUploadAction || isNonIdempotentWrite ? 54000 : 35000);
    try {
      const proxyRes = await fetch('/api/gas-proxy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: resolvedUrl,
          payload: enrichedPayload,
        }),
        signal: controller.signal,
      });

      if (proxyRes.status === 404) {
        // Running on static host without Express backend proxy
        preferBackendGasProxy = false;
        throw new Error('NO_PROXY_ROUTE');
      }

      if (proxyRes.status === 413) {
        return {
          success: false,
          status: 'error',
          message: 'Ukuran berkas terlalu besar untuk dikirim ke server proxy. Silakan perkecil ukuran file (maks 18 MB) atau gunakan Link Google Drive.',
          data: null
        };
      }

      const resText = await proxyRes.text().catch(() => '');
      const trimmed = resText.trim();

      const isHtml = trimmed.startsWith('<') || trimmed.toLowerCase().includes('<!doctype') || trimmed.toLowerCase().includes('<html');

      if (isHtml) {
        preferBackendGasProxy = false;
        throw new Error('NO_PROXY_ROUTE');
      }

      let data: any;
      try {
        data = JSON.parse(resText);
      } catch {
        return {
          success: false,
          status: 'error',
          isOffline: true,
          message: `Format respons proxy server bukan JSON valid: ${resText.slice(0, 100)}`,
          data: null
        };
      }

      if (data && (data.isOffline || data.status === 'network_error')) {
        return {
          success: false,
          status: 'offline_fallback',
          isOffline: true,
          message: data.message || data.error || 'Server Google Apps Script sedang offline atau koneksi terputus.',
          data: null
        };
      }

      if (data && (data.isHtml || data.status === 'html_response')) {
        return {
          success: false,
          status: 'html_response',
          isHtml: true,
          message: data.error || 'Google Apps Script mengembalikan dokumen HTML alih-alih data JSON.',
          data: null
        };
      }

      if (!proxyRes.ok) {
        const errMsg = data?.error || data?.message || `Server Proxy Error: HTTP ${proxyRes.status} ${proxyRes.statusText}`;
        return {
          success: false,
          status: 'error',
          message: errMsg,
          data: null
        };
      }

      if (data && data.error && !data.success) {
        return data;
      }

      if (data && data.raw && typeof data.raw === 'string') {
        const rawTrimmed = data.raw.trim();
        if (rawTrimmed.startsWith('<') || rawTrimmed.toLowerCase().includes('<!doctype') || rawTrimmed.toLowerCase().includes('<html')) {
          return {
            success: false,
            status: 'html_response',
            isHtml: true,
            message: "Google Apps Script mengembalikan halaman web HTML, bukan data JSON.",
            data: null
          };
        }
      }

      return data;
    } catch (proxyErr: any) {
      if (proxyErr?.message === 'NO_PROXY_ROUTE') {
        throw proxyErr;
      }
      if (proxyErr?.name === 'AbortError') {
        throw new Error('Waktu tunggu respons Google Apps Script habis (> 50 detik). Periksa Google Spreadsheet sebelum mencoba ulang.');
      }
      const elapsedMs = Date.now() - startedAt;
      if (!isNonIdempotentWrite && retryCount < 1 && elapsedMs < 8000 && proxyErr?.message?.includes('Failed to fetch')) {
        await new Promise(r => setTimeout(r, 1000));
        return executeProxy(retryCount + 1);
      }
      throw proxyErr;
    } finally {
      clearTimeout(timer);
    }
  };

  if (preferBackendGasProxy) {
    try {
      return await executeProxy();
    } catch (proxyErr: any) {
      // Only fall back to direct fetch if proxy endpoint itself is unavailable (NO_PROXY_ROUTE) or read-only/idempotent
      if (isNonIdempotentWrite && proxyErr?.message !== 'NO_PROXY_ROUTE') {
        return {
          success: false,
          status: 'offline_fallback',
          isOffline: true,
          message: proxyErr?.message || 'Koneksi proxy terputus saat menulis data.',
          data: null
        };
      }
      try {
        return await tryDirectFetch();
      } catch (directErr: any) {
        directErrorMsg = directErr?.message || String(directErr);
        return {
          success: false,
          status: 'offline_fallback',
          isOffline: true,
          message: `Gagal menghubungi server sync atau Google Apps Script (Proxy: ${proxyErr?.message || 'Failed to fetch'}, Direct: ${directErrorMsg}).`,
          data: null
        };
      }
    }
  }

  try {
    return await tryDirectFetch();
  } catch (directErr: any) {
    directErrorMsg = directErr?.message || String(directErr);
    preferBackendGasProxy = true;
  }

  try {
    return await executeProxy();
  } catch (proxyErr: any) {
    return {
      success: false,
      status: 'offline_fallback',
      isOffline: true,
      message: `Gagal menghubungi server sync atau Google Apps Script (Direct: ${directErrorMsg || 'CORS/Network error'}, Proxy: ${proxyErr?.message || 'Failed to fetch'}).`,
      data: null
    };
  }
};

let preferFastBinaryDriveUpload = typeof window !== 'undefined';

export const uploadFileToGAS = async (
  url: string, 
  file: File, 
  folderNameOrFolderId: string = "SI_Siswa_Uploads", 
  customFilename?: string,
  extraMeta?: {
    studentId?: string;
    nopdkt?: string;
    studentName?: string;
    studentClass?: string;
    subFolder?: string;
    nisn?: string;
    docKey?: string;
    modul?: string;
    kategori?: string;
    uploadedBy?: string;
    nip?: string;
    teacherName?: string;
    [key: string]: any;
  },
  options?: UploadOptimizationOptions
): Promise<{ success: boolean; url: string; fileId?: string; directUrl?: string; folderName?: string; folderUrl?: string; folderId?: string; originalBytes?: number; finalBytes?: number }> => {
  const targetGasUrl = normalizeProductionGasUrl(url || DEFAULT_APP_CONFIG.scriptUrl || DEFAULT_APP_CONFIG.gasUrl || '');
  options?.onStageChange?.('compressing', { originalBytes: file.size, finalBytes: file.size });
  const processedFile = await optimizeImageFileForUpload(file, options);

  if (processedFile.size > MAX_GAS_UPLOAD_BYTES) {
    const mb = (processedFile.size / (1024 * 1024)).toFixed(1);
    throw new Error(`Ukuran file (${mb} MB) melebihi batas maksimal 18 MB untuk unggah langsung. Silakan perkecil/kompres file atau gunakan opsi Link Google Drive.`);
  }

  options?.onStageChange?.('uploading', { originalBytes: file.size, finalBytes: processedFile.size });

  // Google Drive folder ID is typically 25+ alphanumeric characters (may contain _ and -) without whitespace
  const trimmedFolder = (folderNameOrFolderId || "").trim();
  const isLikelyFolderId = trimmedFolder.length >= 25 && /^[a-zA-Z0-9_-]+$/.test(trimmedFolder);
  
  const targetFilename = (customFilename && processedFile !== file && processedFile.type === 'image/jpeg')
    ? `${customFilename.replace(/\.[^/.]+$/, '')}.jpg`
    : (customFilename || processedFile.name);

  const metaFields = {
    filename: targetFilename,
    mimeType: processedFile.type || 'application/octet-stream',
    folderName: isLikelyFolderId ? "SI_Siswa_Uploads" : (trimmedFolder || "SI_Siswa_Uploads"),
    folderId: isLikelyFolderId ? trimmedFolder : undefined,
    ...(extraMeta || {})
  };

  let res: any = null;

  // Jalur cepat biner langsung (/api/drive/upload) agar hemat ~33% bandwidth & bebas konversi Base64 di browser
  if (preferFastBinaryDriveUpload) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 54000);
      try {
        const metaHeader = encodeURIComponent(
          JSON.stringify({
            url: targetGasUrl,
            spreadsheetId: DEFAULT_APP_CONFIG.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro",
            ...metaFields,
          })
        );
        const fastResp = await fetch('/api/drive/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Upload-Meta': metaHeader,
          },
          body: processedFile,
          signal: controller.signal,
        });

        if (fastResp.status === 404) {
          preferFastBinaryDriveUpload = false;
        } else {
          const text = await fastResp.text().catch(() => '');
          if (text.trim().startsWith('<')) {
            preferFastBinaryDriveUpload = false;
          } else {
            res = JSON.parse(text);
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (fastErr: any) {
      if (fastErr?.name === 'AbortError') {
        throw new Error('Waktu unggah habis (> 54 detik). Periksa koneksi atau ukuran file.');
      }
      // Fallback ke fetchFromGAS jika route biner tidak tersedia
    }
  }

  if (!res) {
    const base64Data = await fileToBase64(processedFile);
    const base64Content = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const payload = {
      action: 'upload',
      ...metaFields,
      base64: base64Content,
    };
    res = await fetchFromGAS(targetGasUrl, payload);
  }

  if (!res || res.status === 'error' || res.success === false || res.error) {
    let errMsg = String(res?.error || res?.message || "Gagal mengunggah berkas ke Google Drive");
    if (errMsg.includes('DriveApp') || errMsg.includes('Akses ditolak') || errMsg.includes('Access denied') || errMsg.includes('permission')) {
      errMsg = "Izin Google Drive (DriveApp) belum aktif pada Google Apps Script Anda. Buka editor Apps Script, pilih fungsi 'otorisasiDrive' di toolbar atas, klik 'Jalankan' (Run ▶) lalu izinkan akses, kemudian klik 'Deploy' > 'Deployment Baru'.";
    } else if (errMsg.includes('Failed to fetch')) {
      errMsg = "Koneksi unggah ke server terputus (Failed to fetch). Pastikan koneksi stabil, ukuran file < 18 MB, dan coba unggah ulang (atau gunakan tab Link Google Drive).";
    }
    throw new Error(errMsg);
  }
  const finalUrl = res.directUrl || res.url || res.viewUrl || '';
  if (!finalUrl) {
    throw new Error("Gagal memperoleh URL Google Drive dari Google Apps Script.");
  }
  return {
    ...res,
    success: true,
    url: finalUrl,
    directUrl: res.directUrl || finalUrl,
    originalBytes: file.size,
    finalBytes: processedFile.size,
  };
};

export const renameGoogleDriveFile = async (
  gasUrl: string,
  fileIdOrUrl: string,
  newName: string
): Promise<{ success: boolean; fileId?: string; oldName?: string; newName?: string; message?: string }> => {
  // Extract 25+ character Google Drive ID if full URL is passed
  let fileId = fileIdOrUrl;
  const match = String(fileIdOrUrl).match(/[-\w]{25,}/);
  if (match) {
    fileId = match[0];
  }
  if (!fileId) throw new Error("ID berkas Google Drive tidak ditemukan dari URL/input.");

  const payload = {
    action: 'RENAME_DRIVE_FILE',
    fileId,
    newName
  };

  const res = await fetchFromGAS(gasUrl, payload);
  if (!res || res.error || res.status === 'error' || res.success === false) {
    const rawMsg = res?.error || res?.message || 'Gagal mengubah nama berkas di Google Drive';
    let errMsg = String(rawMsg);
    if (errMsg.includes('Aksi tidak dikenal') || errMsg.includes('unknown action')) {
      errMsg = "DEPLOYMENT_OUTDATED: Google Apps Script di akun Anda belum diperbarui dengan versi terbaru yang memiliki fitur RENAME_DRIVE_FILE. Harap salin kode script terbaru lalu lakukan 'Kelola Deployment' -> 'Versi Baru' di Apps Script.";
    } else if (errMsg.includes('DriveApp') || errMsg.includes('Akses ditolak') || errMsg.includes('Access denied') || errMsg.includes('terkait izin')) {
      errMsg = "IZIN_DRIVE_BELUM_AKTIF: Izin DriveApp belum diotorisasi pada Google Apps Script Anda. Buka editor Google Apps Script, jalankan fungsi 'otorisasiDrive' (atau 'setup') sekali untuk memberi izin akses Google Drive.";
    } else if (errMsg.includes('tidak ditemukan') || errMsg.includes('File not found')) {
      errMsg = "BERKAS_TIDAK_DITEMUKAN: Berkas Google Drive tidak ditemukan atau akun Google Apps Script Anda tidak memiliki hak akses edit ke berkas tersebut.";
    }
    throw new Error(errMsg);
  }
  return res;
};

export const getGoogleDriveFileInfo = async (
  gasUrl: string,
  fileIdOrUrl: string
): Promise<{ success: boolean; id?: string; name?: string; fileName?: string; mimeType?: string; size?: number; url?: string }> => {
  let fileId = fileIdOrUrl;
  const match = String(fileIdOrUrl).match(/[-\w]{25,}/);
  if (match) {
    fileId = match[0];
  }
  if (!fileId) throw new Error("ID berkas Google Drive tidak ditemukan.");

  const payload = {
    action: 'GET_DRIVE_FILE_INFO',
    fileId
  };

  const res = await fetchFromGAS(gasUrl, payload);
  if (!res || res.error || res.status === 'error' || res.success === false) {
    const rawMsg = res?.error || res?.message || 'Gagal mengambil info berkas Google Drive';
    throw new Error(String(rawMsg));
  }
  return res;
};

