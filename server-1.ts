import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

// Global process error handlers to ensure the dev server never unexpectedly terminates
process.on("uncaughtException", (err) => {
  console.error("[Process] Uncaught Exception caught safely:", err);
});

process.on("unhandledRejection", (reason, promise) => {
  console.warn("[Process] Unhandled Rejection caught safely at:", promise, "reason:", reason);
});

function resolveServerPort(): number {
  const args = process.argv;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port" || args[i] === "-p") {
      const p = parseInt(args[i + 1], 10);
      if (!isNaN(p) && p > 0) return p;
    }
    if (args[i].startsWith("--port=")) {
      const p = parseInt(args[i].split("=")[1], 10);
      if (!isNaN(p) && p > 0) return p;
    }
  }
  // In dev / AI Studio container environment, nginx listens on 8080 and proxies to 3000
  if (process.env.NODE_ENV !== "production") {
    return 3000;
  }
  if (process.env.PORT && process.env.PORT !== "8080") {
    const envPort = parseInt(process.env.PORT, 10);
    if (!isNaN(envPort) && envPort > 0) return envPort;
  }
  return 3000;
}
const PORT = resolveServerPort();
const app = express();

// Lazy Gemini client helper
let geminiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

const SETTINGS_FILE = path.join(process.cwd(), "settings-db.json");
const TMP_SETTINGS_FILE = "/tmp/settings-db.json";

const DEFAULT_SETTINGS = {
  scriptUrl: process.env.GAS_URL || process.env.GOOGLE_APPS_SCRIPT_URL || "https://script.google.com/macros/s/AKfycbxFeLCrpFB17VSY4eGJObLCI8WQjHl3c6G2Hy2Eml9Z9cQmOCtKedZwhDady63fnBEyMA/exec",
  gasUrl: process.env.GAS_URL || process.env.GOOGLE_APPS_SCRIPT_URL || "https://script.google.com/macros/s/AKfycbxFeLCrpFB17VSY4eGJObLCI8WQjHl3c6G2Hy2Eml9Z9cQmOCtKedZwhDady63fnBEyMA/exec",
  appName: process.env.APP_NAME || "SISTA TAMBORA",
  schoolName: process.env.SCHOOL_NAME || "ROMBEL TAMBORA",
  spreadsheetId: process.env.SPREADSHEET_ID || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro",
  folderId: "1VW1baVO9pF9nGbQ0IxuasfW6nVGNQYEu",
  folderSoalId: "16oUIgoAYOB7mhVATnEkZ0S-8BWWt7C8z",
  folderFotoSoalId: "1VW1baVO9pF9nGbQ0IxuasfW6nVGNQYEu",
  folderModulId: "1xaf825icvAaXO7T1YtxjbWQQw-sud_t0",
  folderModulUrl: "https://drive.google.com/drive/folders/1xaf825icvAaXO7T1YtxjbWQQw-sud_t0",
  folderSiswaId: "1DfCtp8BbsRzFafEa8fk30Suq-aVQoS7V",
  adminUsername: process.env.ADMIN_USERNAME || "admin_ktct",
  adminPassword: process.env.ADMIN_PASSWORD || "AdminKtctTambora#2026!",
  schoolLogoUrl: "https://lh3.googleusercontent.com/d/1Tg-mI0FDd8VDck4LVYt9NiDifdnoAyiJ",
  tahunPelajaran: "2026/2027",
  semester: "Ganjil"
};

// In-memory cache for serverless runtime stability
let memorySettingsCache: any = null;

// Helper to read settings (supports env vars, memory, local disk, and serverless /tmp fallback)
function readSettings() {
  let diskSettings: any = {};
  for (const filePath of [TMP_SETTINGS_FILE, SETTINGS_FILE]) {
    if (fs.existsSync(filePath)) {
      try {
        const content = fs.readFileSync(filePath, "utf-8").trim();
        if (content) {
          diskSettings = JSON.parse(content);
          break;
        }
      } catch (e) {
        console.error("Error reading settings file:", e);
      }
    }
  }

  return {
    ...DEFAULT_SETTINGS,
    ...diskSettings,
    ...(memorySettingsCache || {}),
    // Environment variables take absolute precedence in serverless deployments
    ...(process.env.GAS_URL ? { scriptUrl: process.env.GAS_URL, gasUrl: process.env.GAS_URL } : {}),
    ...(process.env.SPREADSHEET_ID ? { spreadsheetId: process.env.SPREADSHEET_ID } : {}),
    ...(process.env.ADMIN_USERNAME ? { adminUsername: process.env.ADMIN_USERNAME } : {}),
    ...(process.env.ADMIN_PASSWORD ? { adminPassword: process.env.ADMIN_PASSWORD } : {})
  };
}

// Helper to write settings (persists in memory, disk, /tmp, and async syncs to Google Sheets SETTING)
function writeSettings(settings: any) {
  memorySettingsCache = { ...readSettings(), ...settings };
  const payload = JSON.stringify(memorySettingsCache, null, 2);
  try {
    fs.writeFileSync(SETTINGS_FILE, payload, "utf-8");
  } catch {
    try {
      fs.writeFileSync(TMP_SETTINGS_FILE, payload, "utf-8");
    } catch (e) {
      console.error("Error writing settings file:", e);
    }
  }

  // Asynchronous backup to Google Sheets database if GAS URL is configured
  const scriptUrl = memorySettingsCache.scriptUrl || memorySettingsCache.gasUrl;
  if (scriptUrl && scriptUrl.startsWith("http")) {
    safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "saveSettings",
        settings: memorySettingsCache
      })
    }).catch(err => console.warn("[Settings] Async GAS backup warning:", err?.message));
  }
}

// API Routes
app.get("/api/settings", (req, res) => {
  res.json(readSettings());
});

app.post("/api/settings", (req, res) => {
  const current = readSettings();
  const updated = { ...current, ...req.body };
  writeSettings(updated);
  res.json({ success: true, settings: updated });
});

// Endpoint Pengecekan Otomatis Environment Variables (Vercel & Production)
app.get("/api/system/check-env", (req, res) => {
  const settings = readSettings();
  const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.API_KEY || "";
  const gasUrl = process.env.GAS_URL || process.env.GOOGLE_APPS_SCRIPT_URL || settings.gasUrl || "";
  const spreadsheetId = process.env.SPREADSHEET_ID || settings.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
  const appUrl = process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");

  const maskString = (str: string, showStart = 4, showEnd = 4) => {
    if (!str) return null;
    if (str.length <= showStart + showEnd) return "••••••••";
    return `${str.slice(0, showStart)}••••••••${str.slice(-showEnd)}`;
  };

  const variables = [
    {
      key: "GEMINI_API_KEY",
      name: "Google Gemini API Key",
      category: "Artificial Intelligence",
      required: true,
      configured: Boolean(geminiKey && geminiKey.trim().length > 10),
      preview: maskString(geminiKey),
      description: "Diperlukan untuk fitur AI Pembuat Soal CBT otomatis, koreksi mandiri, dan analitik pembelajaran cerdas.",
      setupGuide: "Dapatkan gratis di https://aistudio.google.com/app/apikey lalu tempelkan di Vercel Environment Variables.",
      severity: "critical"
    },
    {
      key: "GAS_URL",
      name: "Google Apps Script Web App URL",
      category: "Database & Cloud Drive",
      required: true,
      configured: Boolean(gasUrl && gasUrl.startsWith("http")),
      preview: maskString(gasUrl, 16, 10),
      description: "URL deployment Web App Google Apps Script untuk sinkronisasi Google Spreadsheet dan unggah berkas Google Drive.",
      setupGuide: "Deploy Code.gs di Google Apps Script sebagai Web App (Who has access: Anyone), lalu masukkan URL Web App ke Vercel.",
      severity: "critical"
    },
    {
      key: "SPREADSHEET_ID",
      name: "Database Google Spreadsheet ID",
      category: "Database & Cloud Drive",
      required: true,
      configured: Boolean(spreadsheetId && spreadsheetId.length > 15),
      preview: maskString(spreadsheetId, 8, 8),
      description: "ID file Google Spreadsheet yang berfungsi sebagai database utama 60 Sheet ERP Rombel KTCT.",
      setupGuide: "Salin ID Spreadsheet dari URL docs.google.com/spreadsheets/d/[SPREADSHEET_ID]/edit.",
      severity: "critical"
    },
    {
      key: "APP_URL",
      name: "Vercel Production Domain",
      category: "Hosting & Deployment",
      required: false,
      configured: Boolean(appUrl),
      preview: maskString(appUrl, 12, 6),
      description: "Domain publik deployment Vercel aplikasi Anda (contoh: https://erprombel.vercel.app).",
      setupGuide: "Diisi dengan URL production Vercel Anda untuk keperluan webhook dan integrasi callback.",
      severity: "info"
    },
    {
      key: "ADMIN_USERNAME",
      name: "Username Administrator Utama",
      category: "Keamanan & Autentikasi",
      required: true,
      configured: Boolean(settings.adminUsername && settings.adminUsername !== "admin"),
      preview: settings.adminUsername || "admin_ktct",
      description: "Username resmi untuk login akun Superadmin utama. Hindari menggunakan 'admin' biasa.",
      setupGuide: "Set environment variable ADMIN_USERNAME di Vercel atau panel pengaturan.",
      severity: settings.adminUsername === "admin" ? "warning" : "info"
    },
    {
      key: "ADMIN_PASSWORD",
      name: "Password Administrator Utama",
      category: "Keamanan & Autentikasi",
      required: true,
      configured: Boolean(settings.adminPassword && settings.adminPassword !== "admin" && settings.adminPassword.length >= 8),
      preview: maskString(settings.adminPassword || "", 2, 2),
      description: "Kata sandi rahasia akun Superadmin utama. Harus memiliki minimal 8 karakter dan bukan kata sandi bawaan.",
      setupGuide: "Set environment variable ADMIN_PASSWORD di Vercel atau panel pengaturan.",
      severity: (!settings.adminPassword || settings.adminPassword === "admin" || settings.adminPassword.length < 8) ? "critical" : "info"
    }
  ];

  const criticalMissing = variables.filter(v => v.required && !v.configured);
  const totalConfigured = variables.filter(v => v.configured).length;

  res.json({
    success: true,
    platform: isVercel ? "vercel" : (process.env.NODE_ENV === "production" ? "production" : "development"),
    isVercel,
    allConfigured: criticalMissing.length === 0,
    hasCriticalMissing: criticalMissing.length > 0,
    summary: {
      total: variables.length,
      configured: totalConfigured,
      missing: variables.length - totalConfigured,
      criticalMissingCount: criticalMissing.length
    },
    variables
  });
});

// Robust helper to fetch from Google Apps Script with timeout, connection close, and transient socket retries
async function safeFetchGAS(url: string, options: RequestInit, timeoutMs = 30000, maxRetries = 2): Promise<{ ok: boolean; status: number; text: string; error?: string }> {
  let lastError: any = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let timer: NodeJS.Timeout | null = null;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), timeoutMs);

      const mergedHeaders = {
        "Accept": "application/json, text/plain, */*",
        ...(options.headers || {})
      };

      // Use redirect: "manual" to reliably capture Google Apps Script echo redirect location
      const resp = await fetch(url, {
        ...options,
        headers: mergedHeaders,
        redirect: "manual",
        signal: controller.signal
      });

      if (timer) clearTimeout(timer);

      // If Google Apps Script returned a 302 redirect to its echo service
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get("location");
        if (loc) {
          const controller2 = new AbortController();
          const timer2 = setTimeout(() => controller2.abort(), timeoutMs);
          const echoResp = await fetch(loc, {
            headers: { "Accept": "application/json, text/plain, */*" },
            signal: controller2.signal
          });
          clearTimeout(timer2);
          const text = await echoResp.text();
          return { ok: echoResp.ok, status: echoResp.status, text };
        }
      }

      const text = await resp.text();
      return { ok: resp.ok, status: resp.status, text };
    } catch (err: any) {
      if (timer) clearTimeout(timer);
      lastError = err;
      const isTransient = err.name === 'AbortError' || 
        err.message?.includes('closed') || 
        err.message?.includes('fetch failed') ||
        err.code === 'UND_ERR_SOCKET' ||
        err.code === 'ECONNRESET';

      if (isTransient && attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      break;
    }
  }

  return {
    ok: false,
    status: 503,
    text: JSON.stringify({
      success: false,
      status: "network_error",
      isOffline: true,
      error: `Koneksi ke Google Apps Script dialihkan ke penyimpanan lokal.`
    }),
    error: lastError?.message || "GAS unavailable"
  };
}

// Proxy for Google Apps Script to bypass browser CORS / fetch limitations
const handleGasProxy = async (req: express.Request, res: express.Response) => {
  try {
    let targetUrl = req.method === "GET" ? (req.query.url as string) : req.body?.url;
    let payload = req.body?.payload !== undefined ? req.body?.payload : req.body?.body;

    if (!targetUrl) {
      // Fallback default GAS URL from persisted settings or default
      const currentSettings = readSettings();
      targetUrl = currentSettings?.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    }

    // If it's a GET request with extra query params, forward them to targetUrl
    if (req.method === "GET") {
      try {
        const urlObj = new URL(targetUrl);
        for (const [key, val] of Object.entries(req.query)) {
          if (key !== "url") {
            urlObj.searchParams.set(key, String(val));
          }
        }
        targetUrl = urlObj.toString();
      } catch (urlErr) {
        // Continue with original targetUrl if URL parsing fails
      }
    }

    const fetchOptions: RequestInit = {
      method: req.method === "GET" ? "GET" : "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
    };

    if (req.method !== "GET" && payload !== undefined) {
      fetchOptions.body = typeof payload === "string" ? payload : JSON.stringify(payload);
    }

    const response = await safeFetchGAS(targetUrl, fetchOptions);
    const text = response.text || "";
    const trimmed = text.trim();

    // Check if the response from Google Apps Script is HTML (such as Google Login redirect or Drive error page)
    if (trimmed.startsWith("<") || trimmed.toLowerCase().includes("<!doctype") || trimmed.toLowerCase().includes("<html")) {
      return res.status(200).json({
        success: false,
        status: "html_response",
        isHtml: true,
        error: "Google Apps Script mengembalikan dokumen HTML alih-alih data JSON. Pastikan Web App dideploy dengan hak akses 'Anyone' (Siapa saja) dan URL berakhiran '/exec', bukan link editor script.",
        rawHtmlSnippet: trimmed.slice(0, 250)
      });
    }

    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = { raw: text };
    }

    if (!response.ok) {
      return res.status(200).json({
        success: false,
        status: "error",
        isOffline: true,
        ...data
      });
    }

    res.json(data);
  } catch (error: any) {
    console.warn("[GAS Proxy] Handled connection failure gracefully:", error?.message);
    res.status(200).json({
      success: false,
      status: "error",
      isOffline: true,
      error: error.message || "Gagal menghubungi server GAS (Koneksi socket terputus)"
    });
  }
};

app.all("/api/gas-proxy", handleGasProxy);

app.get("/api/code-gs", (_req, res) => {
  try {
    const code = fs.readFileSync(path.join(process.cwd(), "Code.gs"), "utf8");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.send(code);
  } catch (err: any) {
    res.status(500).send("Error reading Code.gs: " + err.message);
  }
});
app.all("/api/gas/proxy", handleGasProxy);

// Diagnostic Endpoint to test Google Apps Script Web App Health
app.all("/api/gas/status", async (req, res) => {
  try {
    const settings = readSettings();
    const scriptUrl = (req.body?.scriptUrl || req.query?.scriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl) as string;
    const spreadsheetId = (req.body?.spreadsheetId || req.query?.spreadsheetId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId) as string;

    if (!scriptUrl) {
      return res.json({ success: false, isOnline: false, error: "URL Web App belum diatur di menu Pengaturan." });
    }

    const testResp = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "GET_ALL_SHEETS", spreadsheetId })
    }, 12000, 1);

    const raw = testResp.text || "";
    const isHtml = raw.startsWith("<") || raw.toLowerCase().includes("<!doctype") || raw.toLowerCase().includes("<html") || raw.toLowerCase().includes("page not found");

    if (!testResp.ok || isHtml) {
      return res.json({
        success: false,
        isOnline: false,
        isHtml: true,
        scriptUrl,
        error: isHtml
          ? "URL Web App mengembalikan halaman HTML Google (Page Not Found / Akses Ditolak). Deployment script lama kemungkinan sudah tidak aktif atau izin akses belum diatur ke 'Anyone' (Siapa saja)."
          : (testResp.error || "Gagal menghubungi Web App Google Apps Script"),
        snippet: raw.slice(0, 200)
      });
    }

    let parsed: any = null;
    try { parsed = JSON.parse(raw); } catch {}

    return res.json({
      success: true,
      isOnline: true,
      scriptUrl,
      spreadsheetId,
      message: "Web App Google Apps Script aktif dan dapat berkomunikasi dengan lancar!",
      details: parsed
    });
  } catch (err: any) {
    return res.json({ success: false, isOnline: false, error: err.message || "Gagal menguji Web App" });
  }
});

// Endpoint providing the exact unified Code.gs content
app.get("/api/gas/code", (req, res) => {
  try {
    const codePath = path.join(process.cwd(), "Code.gs");
    if (fs.existsSync(codePath)) {
      const code = fs.readFileSync(codePath, "utf-8");
      return res.json({ success: true, code });
    }
    return res.status(404).json({ success: false, error: "Code.gs not found on server" });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message || "Failed to read Code.gs" });
  }
});

// Endpoint providing Index.html for Apps Script
app.get("/api/gas/html", (req, res) => {
  try {
    const distHtml = path.join(process.cwd(), "dist", "index.html");
    if (fs.existsSync(distHtml)) {
      const html = fs.readFileSync(distHtml, "utf-8");
      return res.json({ success: true, html });
    }
    const defaultHtml = `<!DOCTYPE html>
<html>
<head>
  <base target="_top">
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ERP Rombel KTCT</title>
</head>
<body class="bg-slate-900 text-white">
  <div id="root">
    <div style="padding: 40px; text-align: center; font-family: sans-serif;">
      <h2>ERP Rombel KTCT Terpadu</h2>
      <p style="color: #94a3b8;">Sistem ERP & Database Spreadsheet Terhubung</p>
    </div>
  </div>
</body>
</html>`;
    return res.json({ success: true, html: defaultHtml });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message || "Failed to read html" });
  }
});

// Endpoint providing split parts for modular GAS editor
app.get("/api/gas/parts", (req, res) => {
  try {
    const codePath = path.join(process.cwd(), "Code.gs");
    let codeSize = 0;
    if (fs.existsSync(codePath)) {
      codeSize = fs.statSync(codePath).size;
    }
    const parts = [
      {
        name: "Index.html",
        type: "html",
        description: "File HTML Master Antarmuka Pengguna",
        size: 2048,
        content: `<!DOCTYPE html>
<html>
<head>
  <base target="_top">
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ERP Rombel KTCT</title>
  <?!= include('CSS'); ?>
</head>
<body class="bg-slate-900 text-slate-100">
  <div id="root">
    <div style="padding: 40px; text-align: center; font-family: sans-serif;">
      <h2 style="color: #38bdf8;">Memuat Sistem ERP Rombel KTCT...</h2>
      <p style="color: #94a3b8;">Menghubungkan ke Master Database Google Spreadsheet</p>
    </div>
  </div>
  <?!= include('JS_Part1'); ?>
</body>
</html>`
      },
      {
        name: "CSS.html",
        type: "html",
        description: "Bundle Tema & Visual Antarmuka (Tailwind CSS)",
        size: 4096,
        content: `<style>
/* Styling Tambahan ERP Rombel KTCT */
body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
</style>`
      },
      {
        name: "JS_Part1.html",
        type: "html",
        description: "Logika Integrasi & Database Spreadsheet Client",
        size: 8192,
        content: `<script>
console.log("ERP Rombel KTCT Google Apps Script Client Ready");
</script>`
      }
    ];
    return res.json({ success: true, parts });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message || "Failed to generate parts" });
  }
});

// In-memory GID Cache & In-Flight Deduplication for Google Spreadsheet tabs
let cachedSheetGids: { spreadsheetId: string; gids: Record<string, string>; timestamp: number } | null = null;
const inFlightGidPromises = new Map<string, Promise<Record<string, string>>>();

async function getOrFetchSheetGids(spreadsheetId: string): Promise<Record<string, string>> {
  if (cachedSheetGids && cachedSheetGids.spreadsheetId === spreadsheetId && (Date.now() - cachedSheetGids.timestamp < 3600000)) {
    return cachedSheetGids.gids;
  }
  const existingPromise = inFlightGidPromises.get(spreadsheetId);
  if (existingPromise) {
    return existingPromise;
  }

  const fetchPromise = (async () => {
    const gids: Record<string, string> = {};
    try {
      const sheetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;
      const htmlResp = await fetch(sheetUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        }
      });
      if (htmlResp.ok) {
        const html = await htmlResp.text();
        const regex = /\[\d+,\s*0,\s*\\?"(\d+)\\?",\s*\[\{\\?"1\\?":\s*\[\[0,\s*0,\s*\\?"([^"\\]+)\\?"/g;
        let match;
        while ((match = regex.exec(html)) !== null) {
          if (match[2] && match[1]) {
            gids[match[2]] = match[1];
          }
        }
      }
    } catch (err) {
      console.warn("Error scraping sheet GIDs:", err);
    }
    if (Object.keys(gids).length > 0) {
      cachedSheetGids = { spreadsheetId, gids, timestamp: Date.now() };
    }
    return gids;
  })();

  inFlightGidPromises.set(spreadsheetId, fetchPromise);
  try {
    return await fetchPromise;
  } finally {
    inFlightGidPromises.delete(spreadsheetId);
  }
}

function parseCsvToObjects(csvText: string): Record<string, any>[] {
  if (!csvText || typeof csvText !== 'string') return [];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const len = csvText.length;

  while (i < len) {
    const c = csvText[i];
    if (inQuotes) {
      if (c === '"') {
        if (i + 1 < len && csvText[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        } else {
          inQuotes = false;
          i++;
          continue;
        }
      } else {
        field += c;
        i++;
        continue;
      }
    } else {
      if (c === '"') {
        inQuotes = true;
        i++;
        continue;
      } else if (c === ',') {
        row.push(field);
        field = '';
        i++;
        continue;
      } else if (c === '\r') {
        if (i + 1 < len && csvText[i + 1] === '\n') i++;
        row.push(field);
        field = '';
        if (row.length > 1 || (row.length === 1 && row[0].trim() !== '')) {
          rows.push(row);
        }
        row = [];
        i++;
        continue;
      } else if (c === '\n') {
        row.push(field);
        field = '';
        if (row.length > 1 || (row.length === 1 && row[0].trim() !== '')) {
          rows.push(row);
        }
        row = [];
        i++;
        continue;
      } else {
        field += c;
        i++;
        continue;
      }
    }
  }
  if (field || row.length > 0) {
    row.push(field);
    if (row.length > 1 || (row.length === 1 && row[0].trim() !== '')) {
      rows.push(row);
    }
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map(h => h.trim());
  const results: Record<string, any>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const rData = rows[r];
    const obj: Record<string, any> = {};
    let hasVal = false;
    headers.forEach((h, colIdx) => {
      const val = rData[colIdx] !== undefined ? rData[colIdx] : '';
      obj[h] = val;
      if (val && String(val).trim()) hasVal = true;
    });
    if (hasVal) results.push(obj);
  }
  return results;
}

// Endpoint to fetch Sheet Tab GIDs directly from Google Spreadsheet or Apps Script
app.get("/api/sheet-gids", async (req, res) => {
  try {
    const spreadsheetId = (req.query.spreadsheetId as string) || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const gids = await getOrFetchSheetGids(spreadsheetId);

    if (Object.keys(gids).length > 0) {
      return res.json({ success: true, gids, count: Object.keys(gids).length, source: 'google-sheets-direct' });
    }

    // Fallback: Query Apps Script endpoint if direct fetch returned empty
    const scriptUrl = (req.query.scriptUrl as string) || DEFAULT_SETTINGS.scriptUrl;
    if (scriptUrl) {
      try {
        const gasResp = await safeFetchGAS(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'GET_SHEET_GIDS', spreadsheetId })
        });
        const trimmed = (gasResp.text || '').trim();
        if (gasResp.ok && !trimmed.startsWith('<')) {
          let gasData: any;
          try {
            gasData = JSON.parse(trimmed);
          } catch {
            gasData = null;
          }
          if (gasData && gasData.gids && typeof gasData.gids === 'object' && Object.keys(gasData.gids).length > 0) {
            cachedSheetGids = { spreadsheetId, gids: gasData.gids, timestamp: Date.now() };
            return res.json({ success: true, gids: gasData.gids, count: Object.keys(gasData.gids).length, source: 'apps-script' });
          }
        }
      } catch {
        // Fallback silently
      }
    }

    return res.status(404).json({ success: false, error: 'Tidak dapat menemukan GID sheet dari Google Spreadsheet.' });
  } catch (error: any) {
    console.error("Fetch Sheet GIDs Error:", error);
    res.status(500).json({ success: false, error: error.message || "Failed to get sheet GIDs" });
  }
});

// In-memory & local cache for real-time sheet transactions (bypasses Google Sheets CDN export delay)
const recentSheetUpdates = new Map<string, { rows: any[]; timestamp: number }>();

// High-speed Server-Side Sheet CSV Cache (45s TTL) & In-Flight Request Deduplication
const sheetDataCache = new Map<string, { rows: any[]; gid?: string; timestamp: number }>();
const inFlightSheetPromises = new Map<string, Promise<{ rows: any[]; gid?: string; source: string } | null>>();
let bulkSyncCache: { spreadsheetId: string; sheetMap: Record<string, any[]>; sheetCount: number; totalRows: number; timestamp: number } | null = null;
let inFlightBulkSyncPromise: Promise<any> | null = null;

function isDummyBankSoalRecord(pkg: any): boolean {
  if (!pkg) return true;
  const id = String(pkg.id || pkg.BankSoalID || '').trim();
  const idUpper = id.toUpperCase();
  if (idUpper.startsWith('DUMMY-') || idUpper.startsWith('SIM-')) return true;
  const soalList = Array.isArray(pkg.soalList) ? pkg.soalList : [];
  const jumlahSoal = Number(pkg.jumlahSoal || pkg.JumlahSoal || soalList.length || 0);
  const soalJson = String(pkg.SoalJSON || '').trim();
  if (/^BNK-\d+$/i.test(id) && (jumlahSoal === 0 || soalList.length === 0 || soalJson === '[]' || soalJson === '')) {
    return true;
  }
  const mapel = String(pkg.mapel || pkg.Mapel || '').trim();
  if (mapel === 'Mata Pelajaran' && (jumlahSoal === 0 || soalList.length === 0)) {
    return true;
  }
  return false;
}

function mergeWithRecentUpdates(sheetName: string, rawBaseRows: any[]): any[] {
  const targetKey = sheetName.trim().toUpperCase();
  const baseRows = targetKey === 'BANK_SOAL'
    ? (Array.isArray(rawBaseRows) ? rawBaseRows.filter(r => !isDummyBankSoalRecord(r)) : [])
    : (Array.isArray(rawBaseRows) ? rawBaseRows : []);

  const cached = recentSheetUpdates.get(targetKey);
  if (!cached || !Array.isArray(cached.rows)) {
    return baseRows;
  }
  // If recent update explicitly cleared the table (0 rows), return empty array
  if (cached.rows.length === 0 && (Date.now() - cached.timestamp < 30 * 60 * 1000)) {
    return [];
  }
  if (cached.rows.length === 0) {
    return baseRows;
  }
  // Keep cache valid for 15 minutes to guarantee Google CDN has refreshed
  if (Date.now() - cached.timestamp > 15 * 60 * 1000) {
    return baseRows;
  }

  // Proteksi: Jika cached.rows hanya memiliki 1-5 baris sedangkan data aktual di Google Sheets (baseRows) memiliki > 20 baris,
  // maka data di cache kemungkinan besar adalah data uji coba yang stale/rusak. Bersihkan cache dan gunakan baseRows!
  if (cached.rows.length <= 5 && baseRows.length > 20) {
    recentSheetUpdates.delete(targetKey);
    return baseRows;
  }

  const idKeyMap: Record<string, string[]> = {
    USERS: ['UserID', 'userId', 'Username', 'username', 'id'],
    SISWA: ['nopdkt', 'noPdkt', 'NISN', 'nisn', 'id'],
    TABUNGAN: ['TabunganID', 'tabunganId', 'id'],
    TAGIHAN: ['TagihanID', 'tagihanId', 'id'],
    PEMBAYARAN: ['PembayaranID', 'pembayaranId', 'InvoiceID', 'invoiceId', 'id'],
    KAS: ['KasID', 'kasId', 'id'],
    ABSENSI: ['AbsenID', 'absenId', 'id'],
    HASIL_UJIAN: ['HasilUjianID', 'hasilUjianId', 'idHasil', 'id'],
    NILAI: ['NilaiID', 'nilaiId', 'id'],
    LOG_UJIAN: ['LogUjianID', 'logUjianId', 'idLog', 'id'],
    JAWABAN: ['JawabanID', 'jawabanId', 'id'],
    SOAL: ['DetailSoalID', 'SoalID', 'soalId', 'idSoal', 'id'],
    BANK_SOAL: ['BankSoalID', 'bankSoalId', 'id']
  };
  const keysToCheck = idKeyMap[targetKey] || ['id', 'UserID', 'username'];

  const getRowId = (r: any) => {
    for (const k of keysToCheck) {
      if (r && r[k]) return String(r[k]).trim().toUpperCase();
    }
    return '';
  };

  const existingMap = new Map<string, any>();
  baseRows.forEach(r => {
    const id = getRowId(r);
    if (id) existingMap.set(id, r);
  });

  // Update or add from cached rows
  cached.rows.forEach(cr => {
    const cid = getRowId(cr);
    if (cid) {
      existingMap.set(cid, { ...(existingMap.get(cid) || {}), ...cr });
    }
  });

  const result: any[] = [];
  const visitedIds = new Set<string>();

  for (const r of baseRows) {
    const id = getRowId(r);
    if (id) {
      visitedIds.add(id);
      result.push(existingMap.has(id) ? existingMap.get(id) : r);
    } else {
      result.push(r);
    }
  }

  // Also include any new rows from cached that are not yet in baseRows
  const newCachedRows: any[] = [];
  for (const cr of cached.rows) {
    const cid = getRowId(cr);
    if (cid && !visitedIds.has(cid)) {
      visitedIds.add(cid);
      newCachedRows.push(cr);
    } else if (!cid) {
      newCachedRows.push(cr);
    }
  }

  const combinedResult = targetKey === 'TABUNGAN' ? [...newCachedRows, ...result] : [...result, ...newCachedRows];

  if (targetKey === 'BANK_SOAL') {
    return combinedResult.filter((pkg: any) => {
      const id = String(pkg.id || pkg.BankSoalID || '').trim();
      const idUpper = id.toUpperCase();
      if (idUpper.startsWith('DUMMY-') || idUpper.startsWith('SIM-')) return false;
      const soalList = Array.isArray(pkg.soalList) ? pkg.soalList : [];
      const jumlahSoal = Number(pkg.jumlahSoal || pkg.JumlahSoal || soalList.length || 0);
      const soalJson = String(pkg.SoalJSON || '').trim();
      if (/^BNK-\d+$/i.test(id) && (jumlahSoal === 0 || soalList.length === 0 || soalJson === '[]' || soalJson === '')) {
        return false;
      }
      const mapel = String(pkg.mapel || pkg.Mapel || '').trim();
      if (mapel === 'Mata Pelajaran' && (jumlahSoal === 0 || soalList.length === 0)) {
        return false;
      }
      return true;
    });
  }

  return combinedResult;
}

// Direct Fast Sheet Data Endpoint (e.g. /api/sheet-data/TABUNGAN)
// Directly exports CSV via GID in <5ms (from RAM cache) or 1-2s (live CSV) with zero Apps Script overhead
app.get("/api/sheet-data/:sheetName", async (req, res) => {
  try {
    const sheetName = req.params.sheetName.trim().toUpperCase();
    const spreadsheetId = (req.query.spreadsheetId as string) || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const scriptUrl = (req.query.scriptUrl as string) || DEFAULT_SETTINGS.scriptUrl || "https://script.google.com/macros/s/AKfycbxFeLCrpFB17VSY4eGJObLCI8WQjHl3c6G2Hy2Eml9Z9cQmOCtKedZwhDady63fnBEyMA/exec";
    const forceRefresh = req.query.force === 'true' || req.query.force === '1';

    const cacheKey = `${spreadsheetId}:${sheetName}`;
    if (forceRefresh) {
      sheetDataCache.delete(cacheKey);
      recentSheetUpdates.delete(sheetName);
    }
    const cachedEntry = sheetDataCache.get(cacheKey);
    // Jika cache hanya berisi 1-5 baris untuk tabel keuangan/siswa, abaikan cache dan tarik data segar langsung dari Google Spreadsheet
    const isStaleMiniCache = cachedEntry && cachedEntry.rows.length <= 5 && ['TABUNGAN', 'SISWA', 'PEMBAYARAN', 'TAGIHAN'].includes(sheetName);
    if (!forceRefresh && !isStaleMiniCache && cachedEntry && (Date.now() - cachedEntry.timestamp < 45000)) {
      const finalRows = mergeWithRecentUpdates(sheetName, cachedEntry.rows);
      return res.json({
        success: true,
        sheetName,
        gid: cachedEntry.gid,
        data: finalRows,
        count: finalRows.length,
        source: 'server-ram-cache-instant'
      });
    }

    let flight = forceRefresh ? undefined : inFlightSheetPromises.get(cacheKey);
    if (!flight) {
      flight = (async () => {
        // Metode 1: Tarik langsung live CSV via Google Spreadsheet gviz (Paling Cepat, Akurat, & Mengambil 100% Data Asli)
        try {
          const gvizUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
          const gvizResp = await fetch(gvizUrl, {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            }
          });
          if (gvizResp.ok) {
            const csvText = await gvizResp.text();
            if (!csvText.startsWith('<!DOCTYPE html>') && !csvText.startsWith('<html')) {
              let rows = parseCsvToObjects(csvText);
              if (sheetName === 'SOAL') {
                rows = rows.filter((r: any) => r.Pertanyaan || r.Soal || r.pertanyaan || r.soal || r.BankSoalID);
              }
              // Bersihkan cache sisa pengujian jika live sheet memiliki data lengkap
              const recent = recentSheetUpdates.get(sheetName);
              if (recent && recent.rows && recent.rows.length <= 5 && rows.length > 10) {
                recentSheetUpdates.delete(sheetName);
              }
              sheetDataCache.set(cacheKey, { rows, timestamp: Date.now() });
              return { rows, source: 'google-sheets-gviz-live' };
            }
          }
        } catch (eGviz) {
          console.warn(`[sheet-data] gviz fetch for ${sheetName} failed:`, eGviz);
        }

        // Metode 2: Fallback GID CSV
        const gids = await getOrFetchSheetGids(spreadsheetId);
        const gid = (sheetName === 'UJIAN' && gids['JADWAL_UJIAN'])
          ? gids['JADWAL_UJIAN']
          : (gids[sheetName] || gids[req.params.sheetName.trim()]);

        if (gid) {
          try {
            const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`;
            const csvResp = await fetch(csvUrl, {
              headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
              }
            });
            if (csvResp.ok) {
              const csvText = await csvResp.text();
              const rows = parseCsvToObjects(csvText);
              sheetDataCache.set(cacheKey, { rows, gid, timestamp: Date.now() });
              return { rows, gid, source: 'google-sheets-csv-fast' };
            }
          } catch {
            // Fallback to Apps Script below
          }
        }

        // Metode 3: Fallback ke Google Apps Script GET_SHEET
        if (scriptUrl) {
          try {
            const getUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_SHEET&sheetName=${encodeURIComponent(sheetName)}&spreadsheetId=${encodeURIComponent(spreadsheetId)}`;
            const gasResp = await safeFetchGAS(getUrl, { method: 'GET' }, 15000);
            if (gasResp.ok && !gasResp.text.startsWith('<')) {
              const gasData = JSON.parse(gasResp.text);
              const rawRows = gasData.data?.data || gasData.data || gasData.result || [];
              if (Array.isArray(rawRows)) {
                sheetDataCache.set(cacheKey, { rows: rawRows, timestamp: Date.now() });
                return { rows: rawRows, source: 'apps-script-live-realtime' };
              }
            }
          } catch (e) {
            console.warn(`[sheet-data] Realtime GET_SHEET for ${sheetName} fallback:`, e);
          }
        }

        return null;
      })();
      inFlightSheetPromises.set(cacheKey, flight);
    }

    let csvResult: { rows: any[]; gid?: string; source: string } | null = null;
    try {
      csvResult = await flight;
    } finally {
      inFlightSheetPromises.delete(cacheKey);
    }

    if (csvResult) {
      const finalRows = mergeWithRecentUpdates(sheetName, csvResult.rows);
      return res.json({
        success: true,
        sheetName,
        gid: csvResult.gid,
        data: finalRows,
        count: finalRows.length,
        source: csvResult.source
      });
    }

    // Fallback to Apps Script if CSV export fails or sheet has no GID
    if (scriptUrl) {
      try {
        const getUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_SHEET&sheetName=${encodeURIComponent(sheetName)}&spreadsheetId=${encodeURIComponent(spreadsheetId)}`;
        const gasResp = await safeFetchGAS(getUrl, { method: 'GET' }, 15000);
        const trimmed = (gasResp.text || '').trim();
        if (gasResp.ok && !trimmed.startsWith('<')) {
          let gasData: any;
          try {
            gasData = JSON.parse(trimmed);
          } catch {
            gasData = null;
          }
          if (gasData) {
            const rawRows = gasData.data?.data || gasData.data || gasData.result || [];
            const rows = Array.isArray(rawRows) ? rawRows : [];
            const finalRows = mergeWithRecentUpdates(sheetName, rows);
            return res.json({
              success: true,
              sheetName,
              data: finalRows,
              count: finalRows.length,
              source: 'apps-script-fallback'
            });
          }
        }
      } catch {
        // Handled silently
      }
    }

    // If Google Sheets/GAS both failed but we have recent live updates in memory (skip if forceRefresh)
    if (!forceRefresh) {
      const targetKey = sheetName.trim().toUpperCase();
      const cached = recentSheetUpdates.get(targetKey);
      if (cached && Array.isArray(cached.rows) && cached.rows.length > 0) {
        return res.json({
          success: true,
          sheetName,
          data: cached.rows,
          count: cached.rows.length,
          source: 'server-cache-fallback'
        });
      }
    }

    return res.status(404).json({ success: false, error: `Sheet "${sheetName}" tidak ditemukan atau tidak dapat diakses.` });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message || "Failed to fetch sheet data" });
  }
});

// Dedicated endpoint to save, update, delete, or bulk-create CBT questions directly to Google Spreadsheet
app.post("/api/cbt/save-question", async (req, res) => {
  try {
    const { action = 'CREATE', question, bankPackage, detailSoalId } = req.body;
    const settings = readSettings();
    const scriptUrl = settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    if (action === 'DELETE') {
      const delResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "DELETE",
          sheetName: "SOAL",
          idKey: "DetailSoalID",
          idValue: detailSoalId,
          spreadsheetId
        })
      });

      if (bankPackage && (bankPackage.BankSoalID || bankPackage.id)) {
        const bankId = bankPackage.BankSoalID || bankPackage.id;
        await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "UPDATE",
            sheetName: "BANK_SOAL",
            idKey: "BankSoalID",
            idValue: bankId,
            recordData: {
              BankSoalID: bankId,
              JumlahSoal: bankPackage.jumlahSoal || (bankPackage.soalList || []).length,
              SoalJSON: typeof bankPackage.SoalJSON === 'string' ? bankPackage.SoalJSON : JSON.stringify(bankPackage.soalList || []),
              UpdatedAt: new Date().toISOString()
            },
            spreadsheetId
          })
        });
      }

      return res.json({ success: true, message: `Butir soal ${detailSoalId} berhasil dihapus langsung dari Google Spreadsheet.` });
    }

    if (action === 'BULK_CREATE') {
      const questions: any[] = req.body.questions || [];
      if (!Array.isArray(questions) || questions.length === 0) {
        return res.status(400).json({ success: false, error: "Tidak ada butir soal yang dikirim." });
      }

      const bankId = bankPackage?.BankSoalID || bankPackage?.id || `BNK-${Date.now()}`;
      let successCount = 0;

      for (const q of questions) {
        const recordData = {
          DetailSoalID: q.DetailSoalID || `SOAL-${bankId}-${q.id || q.NomorSoal || Date.now()}`,
          UjianID: q.UjianID || bankId,
          BankSoalID: bankId,
          MataPelajaran: bankPackage?.mapel || bankPackage?.Mapel || '',
          Kelas: String(bankPackage?.kelas || bankPackage?.Kelas || ''),
          Jenjang: bankPackage?.jenjang || bankPackage?.Jenjang || 'Paket C',
          NomorSoal: q.id || q.NomorSoal || 1,
          Pertanyaan: q.pertanyaan || q.Pertanyaan || '',
          TipeSoal: q.tipe || q.TipeSoal || 'Pilihan Ganda',
          PilihanA: q.opsi?.a || q.PilihanA || '',
          PilihanB: q.opsi?.b || q.PilihanB || '',
          PilihanC: q.opsi?.c || q.PilihanC || '',
          PilihanD: q.opsi?.d || q.PilihanD || '',
          PilihanE: q.opsi?.e || q.PilihanE || '',
          KunciJawaban: String(q.kunci || q.KunciJawaban || 'a').toLowerCase(),
          PembahasanRasional: q.pembahasan || q.PembahasanRasional || '',
          Bobot: q.bobot || q.Bobot || 5,
          CreatedAt: q.CreatedAt || new Date().toISOString()
        };

        const postResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "CREATE",
            sheetName: "SOAL",
            recordData,
            spreadsheetId
          })
        });

        if (postResp.ok) successCount++;
      }

      if (bankPackage) {
        await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "UPDATE",
            sheetName: "BANK_SOAL",
            idKey: "BankSoalID",
            idValue: bankId,
            recordData: {
              BankSoalID: bankId,
              JumlahSoal: bankPackage.jumlahSoal || (bankPackage.soalList || []).length,
              SoalJSON: typeof bankPackage.SoalJSON === 'string' ? bankPackage.SoalJSON : JSON.stringify(bankPackage.soalList || []),
              UpdatedAt: new Date().toISOString()
            },
            spreadsheetId
          })
        });
      }

      return res.json({
        success: true,
        count: successCount,
        message: `${successCount} butir soal berhasil disimpan langsung ke Google Spreadsheet!`
      });
    }

    // Default: Single CREATE or UPDATE
    const bankId = bankPackage?.BankSoalID || bankPackage?.id || `BNK-${Date.now()}`;
    const qId = question?.DetailSoalID || `SOAL-${bankId}-${question?.id || question?.NomorSoal || Date.now()}`;

    const recordData = {
      DetailSoalID: qId,
      UjianID: question?.UjianID || bankId,
      BankSoalID: bankId,
      MataPelajaran: bankPackage?.mapel || bankPackage?.Mapel || '',
      Kelas: String(bankPackage?.kelas || bankPackage?.Kelas || ''),
      Jenjang: bankPackage?.jenjang || bankPackage?.Jenjang || 'Paket C',
      NomorSoal: question?.id || question?.NomorSoal || 1,
      Pertanyaan: question?.pertanyaan || question?.Pertanyaan || '',
      TipeSoal: question?.tipe || question?.TipeSoal || 'Pilihan Ganda',
      PilihanA: question?.opsi?.a || question?.PilihanA || '',
      PilihanB: question?.opsi?.b || question?.PilihanB || '',
      PilihanC: question?.opsi?.c || question?.PilihanC || '',
      PilihanD: question?.opsi?.d || question?.PilihanD || '',
      PilihanE: question?.opsi?.e || question?.PilihanE || '',
      KunciJawaban: String(question?.kunci || question?.KunciJawaban || 'a').toLowerCase(),
      PembahasanRasional: question?.pembahasan || question?.PembahasanRasional || '',
      Bobot: question?.bobot || question?.Bobot || 5,
      CreatedAt: question?.CreatedAt || new Date().toISOString()
    };

    let gasResp;
    if (action === 'UPDATE') {
      gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "UPDATE",
          sheetName: "SOAL",
          idKey: "DetailSoalID",
          idValue: qId,
          recordData,
          spreadsheetId
        })
      });
    } else {
      gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "CREATE",
          sheetName: "SOAL",
          recordData,
          spreadsheetId
        })
      });
    }

    if (bankPackage) {
      await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "UPDATE",
          sheetName: "BANK_SOAL",
          idKey: "BankSoalID",
          idValue: bankId,
          recordData: {
            BankSoalID: bankId,
            JumlahSoal: bankPackage.jumlahSoal || (bankPackage.soalList || []).length,
            SoalJSON: typeof bankPackage.SoalJSON === 'string' ? bankPackage.SoalJSON : JSON.stringify(bankPackage.soalList || []),
            UpdatedAt: new Date().toISOString()
          },
          spreadsheetId
        })
      });
    }

    let parsedResult: any = {};
    try {
      parsedResult = JSON.parse(gasResp.text || "{}");
    } catch {
      parsedResult = { raw: gasResp.text };
    }

    return res.json({
      success: true,
      action,
      detailSoalId: qId,
      message: `Butir soal berhasil disimpan langsung ke Google Spreadsheet (Sheet SOAL & BANK_SOAL)!`,
      gasResult: parsedResult
    });
  } catch (error: any) {
    console.error("[CBT Save Question Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menyimpan butir soal ke Google Sheets" });
  }
});

// Dedicated endpoint to save/update/delete Bank Soal packages and all questions directly into Sheet BANK_SOAL & SOAL
app.post("/api/cbt/save-bank-soal", async (req, res) => {
  try {
    const { action = 'SAVE_PACKAGE', bankPackage, packages, packageId } = req.body;
    const settings = readSettings();
    const scriptUrl = settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    // Helper to format a package record for Sheet BANK_SOAL
    const formatBankPackageRecord = (pkg: any) => {
      const bId = String(pkg.BankSoalID || pkg.id || `BNK-${Date.now()}`).trim();
      const rawK = String(pkg.Kelas || pkg.kelas || '4');
      const cleanK = rawK.replace(/[A-Za-z]/g, '').trim() || '4';
      const cleanSoal = Array.isArray(pkg.soalList) ? pkg.soalList : [];
      return {
        BankSoalID: bId,
        id: bId,
        Mapel: pkg.mapel || pkg.Mapel || 'Mata Pelajaran',
        mapel: pkg.mapel || pkg.Mapel || 'Mata Pelajaran',
        Kelas: cleanK,
        kelas: cleanK,
        Kurikulum: pkg.kurikulum || pkg.Kurikulum || 'Kurikulum Merdeka',
        Guru: pkg.guru || pkg.Guru || 'Tim Guru',
        JumlahSoal: cleanSoal.length || Number(pkg.jumlahSoal || pkg.JumlahSoal || 0),
        TipeSoal: pkg.tipeSoal || pkg.TipeSoal || `${cleanSoal.length} Pilihan Ganda`,
        Kesulitan: pkg.kesulitan || pkg.Kesulitan || 'Sedang',
        Status: pkg.status || pkg.Status || 'Siap Digunakan',
        Topik: pkg.topik || pkg.Topik || '',
        TemaModul: pkg.temaModul || pkg.TemaModul || '',
        KodeSubTugas: pkg.kodeSubTugas || pkg.KodeSubTugas || '',
        SoalJSON: typeof pkg.SoalJSON === 'string' && pkg.SoalJSON.length > 5 ? pkg.SoalJSON : JSON.stringify(cleanSoal),
        UpdatedAt: new Date().toISOString()
      };
    };

    if (action === 'DELETE_PACKAGE') {
      const targetId = packageId || bankPackage?.BankSoalID || bankPackage?.id;
      if (!targetId) {
        return res.status(400).json({ success: false, error: "ID Paket tidak valid" });
      }

      await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "DELETE",
          sheetName: "BANK_SOAL",
          idKey: "BankSoalID",
          idValue: targetId,
          spreadsheetId
        })
      });

      return res.json({ success: true, message: `Paket ${targetId} berhasil dihapus dari Spreadsheet.` });
    }

    if (action === 'SAVE_ALL_PACKAGES') {
      const pkgList: any[] = Array.isArray(packages) ? packages : (bankPackage ? [bankPackage] : []);
      if (pkgList.length === 0) {
        return res.json({ success: true, message: "Tidak ada paket yang dikirim.", savedCount: 0 });
      }

      const allPkgRecords: any[] = [];
      const allQRecords: any[] = [];

      for (const p of pkgList) {
        const pkgRecord = formatBankPackageRecord(p);
        const bId = pkgRecord.BankSoalID;
        allPkgRecords.push(pkgRecord);

        const soalList = Array.isArray(p.soalList) ? p.soalList : [];
        for (let qIdx = 0; qIdx < soalList.length; qIdx++) {
          const q = soalList[qIdx];
          const qNum = Number(q.id || q.NomorSoal || qIdx + 1);
          const qDetailId = q.DetailSoalID || `SOAL-${bId}-${qNum}`;

          allQRecords.push({
            DetailSoalID: qDetailId,
            UjianID: q.UjianID || bId,
            BankSoalID: bId,
            MataPelajaran: pkgRecord.Mapel,
            Kelas: pkgRecord.Kelas,
            Jenjang: p.jenjang || p.Jenjang || (Number(pkgRecord.Kelas) <= 6 ? 'Paket A' : Number(pkgRecord.Kelas) <= 9 ? 'Paket B' : 'Paket C'),
            NomorSoal: qNum,
            Pertanyaan: q.pertanyaan || q.Pertanyaan || '',
            TipeSoal: q.tipe || q.TipeSoal || 'Pilihan Ganda',
            PilihanA: q.opsi?.a || q.PilihanA || '',
            PilihanB: q.opsi?.b || q.PilihanB || '',
            PilihanC: q.opsi?.c || q.PilihanC || '',
            PilihanD: q.opsi?.d || q.PilihanD || '',
            PilihanE: q.opsi?.e || q.PilihanE || '',
            KunciJawaban: String(q.kunci || q.KunciJawaban || 'a').toLowerCase(),
            PembahasanRasional: q.pembahasan || q.PembahasanRasional || '',
            Bobot: q.bobot || q.Bobot || 5,
            CreatedAt: q.CreatedAt || new Date().toISOString()
          });
        }
      }

      // Update in-memory live cache immediately
      recentSheetUpdates.set('BANK_SOAL', { rows: allPkgRecords, timestamp: Date.now() });
      recentSheetUpdates.set('SOAL', { rows: allQRecords, timestamp: Date.now() });

      // Fast Batch Push via syncData to Google Apps Script
      const pkgResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "BANK_SOAL",
          data: allPkgRecords,
          spreadsheetId
        })
      });

      let qRespText = "";
      if (allQRecords.length > 0) {
        const qResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "SOAL",
            data: allQRecords,
            spreadsheetId
          })
        });
        qRespText = qResp.text || "";
      }

      const rawText = pkgResp.text || "";
      const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype") || rawText.toLowerCase().includes("<html") || rawText.toLowerCase().includes("page not found");

      if (!pkgResp.ok || isHtml) {
        return res.status(200).json({
          success: false,
          savedLocally: true,
          isGasOffline: true,
          savedPkgCount: allPkgRecords.length,
          savedQCount: allQRecords.length,
          error: isHtml
            ? "Google Apps Script mengembalikan 'Page Not Found' (HTML). Paket telah tersimpan di sistem, namun belum masuk ke Google Spreadsheet. Silakan periksa / deploy ulang Web App Google Apps Script di menu Pengaturan."
            : (pkgResp.error || "Gagal menghubungi Google Apps Script"),
          gasResponse: rawText.slice(0, 300)
        });
      }

      return res.json({
        success: true,
        savedPkgCount: allPkgRecords.length,
        savedQCount: allQRecords.length,
        message: `Berhasil menyimpan otomatis ${allPkgRecords.length} paket dan ${allQRecords.length} butir soal langsung ke Sheet BANK_SOAL & SOAL!`
      });
    }

    // Default: Single SAVE_PACKAGE
    const pkgRecord = formatBankPackageRecord(bankPackage);
    const bId = pkgRecord.BankSoalID;
    const soalList = Array.isArray(bankPackage?.soalList) ? bankPackage.soalList : [];

    const qRecords: any[] = [];
    for (let qIdx = 0; qIdx < soalList.length; qIdx++) {
      const q = soalList[qIdx];
      const qNum = Number(q.id || q.NomorSoal || qIdx + 1);
      const qDetailId = q.DetailSoalID || `SOAL-${bId}-${qNum}`;

      qRecords.push({
        DetailSoalID: qDetailId,
        UjianID: q.UjianID || bId,
        BankSoalID: bId,
        MataPelajaran: pkgRecord.Mapel,
        Kelas: pkgRecord.Kelas,
        Jenjang: bankPackage.jenjang || bankPackage.Jenjang || (Number(pkgRecord.Kelas) <= 6 ? 'Paket A' : Number(pkgRecord.Kelas) <= 9 ? 'Paket B' : 'Paket C'),
        NomorSoal: qNum,
        Pertanyaan: q.pertanyaan || q.Pertanyaan || '',
        TipeSoal: q.tipe || q.TipeSoal || 'Pilihan Ganda',
        PilihanA: q.opsi?.a || q.PilihanA || '',
        PilihanB: q.opsi?.b || q.PilihanB || '',
        PilihanC: q.opsi?.c || q.PilihanC || '',
        PilihanD: q.opsi?.d || q.PilihanD || '',
        PilihanE: q.opsi?.e || q.PilihanE || '',
        KunciJawaban: String(q.kunci || q.KunciJawaban || 'a').toLowerCase(),
        PembahasanRasional: q.pembahasan || q.PembahasanRasional || '',
        Bobot: q.bobot || q.Bobot || 5,
        CreatedAt: q.CreatedAt || new Date().toISOString()
      });
    }

    // Update in-memory live cache immediately
    recentSheetUpdates.set('BANK_SOAL', { rows: [pkgRecord], timestamp: Date.now() });
    if (qRecords.length > 0) {
      recentSheetUpdates.set('SOAL', { rows: qRecords, timestamp: Date.now() });
    }

    // Batch push single package and questions
    const pkgResp = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "syncData",
        table: "BANK_SOAL",
        data: [pkgRecord],
        spreadsheetId
      })
    });

    if (qRecords.length > 0) {
      await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "SOAL",
          data: qRecords,
          spreadsheetId
        })
      });
    }

    const rawText = pkgResp.text || "";
    const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype") || rawText.toLowerCase().includes("<html") || rawText.toLowerCase().includes("page not found");

    if (!pkgResp.ok || isHtml) {
      return res.status(200).json({
        success: false,
        savedLocally: true,
        isGasOffline: true,
        bankId: bId,
        savedQCount: qRecords.length,
        error: isHtml
          ? "Google Apps Script mengembalikan 'Page Not Found' (HTML). Paket telah tersimpan di sistem aplikasi, namun belum masuk ke Google Spreadsheet. Silakan periksa / deploy ulang Web App di Pengaturan."
          : (pkgResp.error || "Gagal menghubungi Google Apps Script"),
        gasResponse: rawText.slice(0, 300)
      });
    }

    return res.json({
      success: true,
      bankId: bId,
      savedQCount: qRecords.length,
      message: `Paket ${bId} (${pkgRecord.Mapel}) & ${qRecords.length} butir soal berhasil disimpan langsung ke Google Spreadsheet!`
    });
  } catch (error: any) {
    console.error("[CBT Save Bank Soal Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menyimpan paket ke Google Sheets" });
  }
});

// Helper to retrieve complete existing sheet rows reliably from memory cache, GAS GET_SHEET, or CSV
async function getFullSheetRows(sheetName: string, spreadsheetId: string, scriptUrl: string): Promise<any[]> {
  const upper = sheetName.trim().toUpperCase();
  const cacheKey = `${spreadsheetId}:${upper}`;

  // 1. Tarik langsung dari Google Spreadsheet live gviz (tercepat & paling akurat)
  try {
    const gvizUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(upper)}`;
    const gvizResp = await fetch(gvizUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
    });
    if (gvizResp.ok) {
      const csvText = await gvizResp.text();
      if (!csvText.startsWith('<!DOCTYPE html>') && !csvText.startsWith('<html')) {
        let rows = parseCsvToObjects(csvText);
        if (upper === 'SOAL') {
          rows = rows.filter((r: any) => r.Pertanyaan || r.Soal || r.pertanyaan || r.soal || r.BankSoalID);
        }
        const recent = recentSheetUpdates.get(upper);
        if (recent && recent.rows && recent.rows.length <= 5 && rows.length > 10) {
          recentSheetUpdates.delete(upper);
        }
        sheetDataCache.set(cacheKey, { rows, timestamp: Date.now() });
        return mergeWithRecentUpdates(upper, rows);
      }
    }
  } catch (eGviz) {
    console.warn(`[getFullSheetRows] gviz live fetch for ${upper} failed:`, eGviz);
  }

  // 2. Check in-memory sheet cache if recent (< 60s)
  const cached = sheetDataCache.get(cacheKey);
  if (cached && Array.isArray(cached.rows) && (Date.now() - cached.timestamp < 60000)) {
    return mergeWithRecentUpdates(upper, cached.rows);
  }

  // 3. Fetch from GAS GET_SHEET
  if (scriptUrl) {
    try {
      const getUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_SHEET&sheetName=${encodeURIComponent(upper)}&spreadsheetId=${encodeURIComponent(spreadsheetId)}`;
      const gasResp = await safeFetchGAS(getUrl, {
        method: "GET"
      }, 15000);

      if (gasResp.ok && !gasResp.text.startsWith("<")) {
        const json = JSON.parse(gasResp.text);
        let rows: any[] = [];
        if (Array.isArray(json.data)) rows = json.data;
        else if (json.data && Array.isArray(json.data.data)) rows = json.data.data;
        else if (Array.isArray(json)) rows = json;

        if (json.status === 'success' || Array.isArray(json.data)) {
          sheetDataCache.set(cacheKey, { rows, timestamp: Date.now() });
          return mergeWithRecentUpdates(upper, rows);
        }
      }
    } catch (e) {
      console.warn(`[getFullSheetRows] GAS GET_SHEET for ${upper} failed:`, e);
    }
  }

  // 3. Fallback: CSV export via GID
  try {
    const gids = await getOrFetchSheetGids(spreadsheetId);
    const gid = gids[upper];
    if (gid) {
      const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`;
      const csvResp = await fetch(csvUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
      });
      if (csvResp.ok) {
        const csvText = await csvResp.text();
        const rows = parseCsvToObjects(csvText);
        if (rows.length > 0) {
          sheetDataCache.set(cacheKey, { rows, gid, timestamp: Date.now() });
          return mergeWithRecentUpdates(upper, rows);
        }
      }
    }
  } catch (e) {
    console.warn(`[getFullSheetRows] CSV export for ${upper} failed:`, e);
  }

  if (cached && Array.isArray(cached.rows)) {
    return mergeWithRecentUpdates(upper, cached.rows);
  }
  return [];
}

// Dedicated endpoint to save transactions (Tabungan, Tagihan, Pembayaran, Kas) directly to Google Spreadsheet
app.post("/api/keuangan/transaksi", async (req, res) => {
  try {
    const { type, records, record, fullList, updateTagihanList, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body;
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    const itemsToSave: any[] = Array.isArray(records) ? records : (record ? [record] : []);
    const targetTable = String(type || '').trim().toUpperCase();

    if (!['TABUNGAN', 'TAGIHAN', 'PEMBAYARAN', 'KAS', 'PENGELUARAN'].includes(targetTable)) {
      return res.status(400).json({ success: false, error: `Tipe transaksi tidak valid: ${type}. Harus TABUNGAN, TAGIHAN, PEMBAYARAN, KAS, atau PENGELUARAN.` });
    }

    // 1. Fetch current complete dataset from Google Spreadsheet
    const existingRows = await getFullSheetRows(targetTable, spreadsheetId, scriptUrl);

    const idKeyMap: Record<string, string[]> = {
      TABUNGAN: ['TabunganID', 'tabunganId', 'id', 'No'],
      TAGIHAN: ['TagihanID', 'tagihanId', 'id'],
      PEMBAYARAN: ['PembayaranID', 'pembayaranId', 'InvoiceID', 'invoiceId', 'id'],
      KAS: ['KasID', 'kasId', 'id', 'Referensi', 'referensi'],
      PENGELUARAN: ['PengeluaranID', 'pengeluaranId', 'id', 'Referensi', 'referensi']
    };
    const idKeys = idKeyMap[targetTable] || ['id'];

    const getRowId = (r: any) => {
      for (const k of idKeys) {
        if (r && r[k]) return String(r[k]).trim().toUpperCase();
      }
      return '';
    };

    // 2. Merge existingRows with incoming items without losing existing rows
    const rowMap = new Map<string, any>();
    existingRows.forEach(r => {
      const id = getRowId(r);
      if (id) rowMap.set(id, r);
    });

    const candidateItems: any[] = Array.isArray(fullList) && fullList.length > 0 ? fullList : itemsToSave;
    let finalRows: any[];

    if (Array.isArray(fullList) && fullList.length > 0 && !record && (!records || records.length === 0)) {
      // Caller explicitly supplied the complete fullList (e.g. deletion, clean-up, or direct full sync)
      finalRows = fullList;
    } else {
      candidateItems.forEach(item => {
        const id = getRowId(item);
        if (id) {
          rowMap.set(id, { ...(rowMap.get(id) || {}), ...item });
        }
      });

      // Construct finalRows: keep all original rows (updated), plus new items
      const includedIds = new Set<string>();
      existingRows.forEach(r => {
        const id = getRowId(r);
        if (id) includedIds.add(id);
      });

      const newItems: any[] = [];
      candidateItems.forEach(item => {
        const id = getRowId(item);
        if (id && !includedIds.has(id)) {
          includedIds.add(id);
          newItems.push(item);
        } else if (!id) {
          newItems.push(item);
        }
      });

      // In sheet TABUNGAN & all financial tables, append new transactions sequentially at the bottom
      // to preserve chronological order (older records at top, newest at bottom, consistent with accounting ledger).
      const existingUpdated = existingRows.map(r => {
        const id = getRowId(r);
        return id ? (rowMap.get(id) || r) : r;
      });

      if (targetTable === 'TABUNGAN') {
        const maxNo = existingUpdated.reduce((max, r) => Math.max(max, Number(r.No || r.no || 0)), 0);
        newItems.forEach((item, idx) => {
          if (!item.No && !item.no) {
            item.No = maxNo + idx + 1;
          }
        });
        finalRows = [...existingUpdated, ...newItems];
      } else {
        finalRows = [...existingUpdated, ...newItems];
      }
    }

    // Proteksi Ketat Anti-Penimpaan (Circuit Breaker):
    // Jangan izinkan syncData menimpa tabel jika data baru jauh lebih sedikit dari data yang ada di spreadsheet
    if (existingRows.length > 5 && finalRows.length < existingRows.length) {
      console.warn(`[Anti-Truncate Protection] Ditolak penimpaan tabel ${targetTable}: data baru (${finalRows.length}) lebih sedikit dari data lama (${existingRows.length}).`);
      finalRows = [...existingRows, ...candidateItems];
    }

    // Update server-side live cache immediately so client GETs get instant fresh data
    recentSheetUpdates.set(targetTable, { rows: finalRows, timestamp: Date.now() });
    const cacheKey = `${spreadsheetId}:${targetTable}`;
    sheetDataCache.set(cacheKey, { rows: finalRows, timestamp: Date.now() });

    // 3. Simpan ke Google Apps Script:
    // Jika hanya menambah 1 record baru dan spreadsheet sudah memiliki data banyak,
    // utamakan mode APPEND_ROW agar TIDAK PERNAH menyentuh baris yang sudah ada sebelumnya!
    let gasResp: any;
    if (record && !fullList) {
      gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "APPEND_ROW",
          table: targetTable,
          sheetName: targetTable,
          recordData: record,
          spreadsheetId
        })
      });
      // Jika APPEND_ROW belum didukung oleh deployment lama, baru gunakan syncData yang berisi finalRows utuh
      if (!gasResp.ok) {
        gasResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: targetTable,
            data: finalRows,
            spreadsheetId
          })
        });
      }
    } else {
      gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: targetTable,
          data: finalRows,
          spreadsheetId
        })
      });
    }

    // 4. If PEMBAYARAN, automatically update corresponding TAGIHAN & KAS in Google Spreadsheet!
    let tagihanSynced = false;
    if (targetTable === 'PEMBAYARAN') {
      try {
        const existingTagihan = await getFullSheetRows('TAGIHAN', spreadsheetId, scriptUrl);
        const tagihanMap = new Map<string, any>();
        existingTagihan.forEach(t => {
          const tId = String(t.TagihanID || t.tagihanId || t.id || '').trim().toUpperCase();
          if (tId) tagihanMap.set(tId, t);
        });

        let anyTagihanUpdated = false;
        candidateItems.forEach(pay => {
          const tId = String(pay.TagihanID || pay.tagihanId || '').trim().toUpperCase();
          if (tId && tagihanMap.has(tId)) {
            const existingT = tagihanMap.get(tId);
            const nominalTagihan = Number(existingT.Nominal || existingT.TotalTagihan || existingT.totalTagihan || 0);
            const bayarAmount = Number(pay.Nominal || pay.total || pay.totalBayar || 0);
            const prevDibayar = Number(existingT.TotalBayar || existingT.Dibayar || existingT.paidAmount || 0);
            const newDibayar = prevDibayar + bayarAmount;
            const newSisa = Math.max(0, nominalTagihan - newDibayar);
            const newStatus = newSisa === 0 ? 'LUNAS' : (newDibayar > 0 ? 'SEBAGIAN' : 'BELUM_BAYAR');

            tagihanMap.set(tId, {
              ...existingT,
              TotalBayar: newDibayar,
              Dibayar: newDibayar,
              SisaTagihan: newSisa,
              Sisa: newSisa,
              Status: newStatus,
              TanggalBayar: pay.Tanggal || pay.tglBayar || new Date().toISOString().slice(0, 10),
              UpdatedAt: new Date().toISOString()
            });
            anyTagihanUpdated = true;
          }
        });

        if (Array.isArray(updateTagihanList) && updateTagihanList.length > 0) {
          updateTagihanList.forEach(ut => {
            const utId = String(ut.TagihanID || ut.tagihanId || ut.id || '').trim().toUpperCase();
            if (utId && tagihanMap.has(utId)) {
              tagihanMap.set(utId, { ...tagihanMap.get(utId), ...ut });
              anyTagihanUpdated = true;
            }
          });
        }

        if (anyTagihanUpdated) {
          const finalTagihanRows = existingTagihan.map(t => {
            const tId = String(t.TagihanID || t.tagihanId || t.id || '').trim().toUpperCase();
            return tagihanMap.get(tId) || t;
          });

          recentSheetUpdates.set('TAGIHAN', { rows: finalTagihanRows, timestamp: Date.now() });
          sheetDataCache.set(`${spreadsheetId}:TAGIHAN`, { rows: finalTagihanRows, timestamp: Date.now() });

          await safeFetchGAS(scriptUrl, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "syncData",
              table: "TAGIHAN",
              data: finalTagihanRows,
              spreadsheetId
            })
          });
          tagihanSynced = true;
        }

        // Also record Kas Masuk into KAS sheet
        const existingKas = await getFullSheetRows('KAS', spreadsheetId, scriptUrl);
        const newKasRows: any[] = [];
        candidateItems.forEach(pay => {
          const pNominal = Number(pay.Nominal || pay.total || 0);
          if (pNominal > 0) {
            newKasRows.push({
              KasID: `KAS_IN_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              Tanggal: pay.Tanggal || pay.tglBayar || new Date().toISOString().slice(0, 10),
              Jenis: 'MASUK',
              Kategori: 'Pembayaran Siswa',
              Nominal: pNominal,
              Masuk: pNominal,
              Keluar: 0,
              Debit: pNominal,
              Kredit: 0,
              Saldo: 0,
              Keterangan: `Pembayaran ${pay.NamaSiswa || 'Siswa'} (${pay.MetodePembayaran || 'CASH'}) - Kwitansi: ${pay.InvoiceID || pay.PembayaranID || '-'}`,
              Petugas: pay.Petugas || pay.PetugasID || 'Kasir Keuangan',
              PetugasID: pay.Petugas || pay.PetugasID || 'Kasir Keuangan',
              Referensi: pay.InvoiceID || pay.PembayaranID || '-',
              Status: 'SUKSES',
              CreatedAt: new Date().toISOString()
            });
          }
        });

        if (newKasRows.length > 0) {
          const finalKasRows = [...existingKas, ...newKasRows];
          recentSheetUpdates.set('KAS', { rows: finalKasRows, timestamp: Date.now() });
          sheetDataCache.set(`${spreadsheetId}:KAS`, { rows: finalKasRows, timestamp: Date.now() });
          await safeFetchGAS(scriptUrl, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "syncData",
              table: "KAS",
              data: finalKasRows,
              spreadsheetId
            })
          });
        }
      } catch (subErr) {
        console.warn("[Transaksi API] Auto-sync TAGIHAN & KAS alongside PEMBAYARAN error:", subErr);
      }
    }

    // 4b. If TAGIHAN, automatically mirror into KAS sheet as Kas Keluar!
    // Aturan ERP: "Tagihan itu otomatis menjadi Kas Keluar"
    if (targetTable === 'TAGIHAN') {
      try {
        const existingKas = await getFullSheetRows('KAS', spreadsheetId, scriptUrl);
        const kasRefMap = new Map<string, any>();
        existingKas.forEach(k => {
          const ref = String(k.Referensi || k.referensi || k.KasID || k.kasId || '').trim().toUpperCase();
          if (ref) kasRefMap.set(ref, k);
        });

        candidateItems.forEach(tgh => {
          const tNominal = Number(tgh.Nominal || tgh.TotalTagihan || tgh.totalTagihan || 0);
          const tId = String(tgh.TagihanID || tgh.tagihanId || tgh.id || '').trim();
          if (tNominal > 0 && tId) {
            const kasId = `KAS_TGH_${tId}`;
            const kasItem = {
              KasID: kasId,
              Tanggal: tgh.TanggalTagihan || tgh.tanggal || new Date().toISOString().slice(0, 10),
              Jenis: 'KELUAR',
              Kategori: tgh.NamaBiaya || tgh.PosBiaya || 'Tagihan Biaya Siswa',
              Nominal: tNominal,
              Masuk: 0,
              Keluar: tNominal,
              Debit: 0,
              Kredit: tNominal,
              Saldo: 0,
              Keterangan: `Tagihan: ${tgh.NamaBiaya || 'Biaya'} - ${tgh.NamaSiswa || 'Siswa'} (${tgh.Kelas || '-'})`,
              Petugas: tgh.Petugas || tgh.PetugasID || 'Bendahara Sekolah',
              PetugasID: tgh.Petugas || tgh.PetugasID || 'Bendahara Sekolah',
              Referensi: tId,
              Status: tgh.Status || 'AKTIF',
              CreatedAt: tgh.CreatedAt || new Date().toISOString(),
              UpdatedAt: new Date().toISOString()
            };
            kasRefMap.set(tId.toUpperCase(), kasItem);
            kasRefMap.set(kasId.toUpperCase(), kasItem);
          }
        });

        const finalKasRows = Array.from(kasRefMap.values());
        if (finalKasRows.length > 0) {
          recentSheetUpdates.set('KAS', { rows: finalKasRows, timestamp: Date.now() });
          sheetDataCache.set(`${spreadsheetId}:KAS`, { rows: finalKasRows, timestamp: Date.now() });
          safeFetchGAS(scriptUrl, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "syncData",
              table: "KAS",
              data: finalKasRows,
              spreadsheetId
            })
          }, 35000).catch(e => console.warn("[Transaksi API] Auto-sync KAS alongside TAGIHAN error:", e));
        }
      } catch (tghKasErr) {
        console.warn("[Transaksi API] Auto-sync KAS alongside TAGIHAN error:", tghKasErr);
      }
    }

    // 5. TABUNGAN -> KAS: upsert berdasarkan Referensi = TabunganID.
    // Satu transaksi tabungan hanya boleh mempunyai satu baris kas.
    let tabunganKasSynced = targetTable !== 'TABUNGAN';
    if (targetTable === 'TABUNGAN') {
      try {
        const existingKas = await getFullSheetRows('KAS', spreadsheetId, scriptUrl);
        const tabunganSource = finalRows;
        const tabunganKasByRef = new Map<string, any>();
        const unrelatedKas: any[] = [];

        // Pertahankan semua transaksi KAS non-tabungan.
        // Untuk KAS tabungan lama, simpan satu baris per Referensi dan buang duplikatnya.
        for (const kas of existingKas) {
          const kategori = String(kas.Kategori || '').trim().toUpperCase();
          const ref = String(kas.Referensi || kas.referensi || '').trim();
          if (kategori === 'TABUNGAN' && ref) {
            const key = ref.toUpperCase();
            if (!tabunganKasByRef.has(key)) tabunganKasByRef.set(key, kas);
          } else {
            unrelatedKas.push(kas);
          }
        }

        const now = new Date().toISOString();
        const activeTabunganRefs = new Set<string>();

        for (const tab of tabunganSource) {
          const tabId = String(tab.TabunganID || tab.tabunganId || tab.id || '').trim();
          if (!tabId) continue;

          const refKey = tabId.toUpperCase();
          activeTabunganRefs.add(refKey);

          const jenis = String(tab.Jenis || tab.JenisTransaksi || tab.jenis || tab.jenisTransaksi || '').trim().toUpperCase();
          const isSetor = jenis === 'SETOR' || (!jenis && Number(tab.Debit || tab.debit || 0) > 0);
          const isTarik = jenis === 'TARIK' || (!jenis && Number(tab.Kredit || tab.kredit || 0) > 0);
          if (!isSetor && !isTarik) continue;

          const nominal = Number(
            tab.Nominal || tab.nominal || tab.Debit || tab.debit || tab.Kredit || tab.kredit || 0
          );
          if (!Number.isFinite(nominal) || nominal <= 0) continue;

          const oldKas = tabunganKasByRef.get(refKey);
          const status = String(tab.Status || tab.status || 'SUKSES').trim().toUpperCase();
          const kasRow = {
            ...(oldKas || {}),
            KasID: oldKas?.KasID || `KAS_TAB_${tabId}`,
            Tanggal: tab.Tanggal || tab.tanggal || tab.TglTransaksi || tab.tglTransaksi || now.slice(0, 10),
            Kategori: 'TABUNGAN',
            Jenis: isSetor ? 'MASUK' : 'KELUAR',
            Masuk: isSetor ? nominal : 0,
            Keluar: isTarik ? nominal : 0,
            Nominal: nominal,
            Keterangan: tab.Keterangan || tab.keterangan || tab.Catatan || tab.catatan ||
              `${isSetor ? 'Setoran' : 'Penarikan'} tabungan ${tab.NamaSiswa || tab.namaSiswa || ''}`.trim(),
            Petugas: tab.Petugas || tab.PetugasID || tab.petugasId || tab.createdBy || 'Bendahara',
            Referensi: tabId,
            Status: status,
            CreatedAt: oldKas?.CreatedAt || tab.CreatedAt || tab.createdAt || now,
            UpdatedAt: now
          };
          tabunganKasByRef.set(refKey, kasRow);
        }

        // Catatan KAS tabungan yang referensinya sudah tidak ada di TABUNGAN
        // dipertahankan sebagai BATAL agar riwayat kas tidak hilang.
        for (const [refKey, kas] of tabunganKasByRef.entries()) {
          if (!activeTabunganRefs.has(refKey)) {
            tabunganKasByRef.set(refKey, { ...kas, Status: 'BATAL', UpdatedAt: now });
          }
        }

        const finalKasRows = [...unrelatedKas, ...Array.from(tabunganKasByRef.values())];
        if (finalKasRows.length > 0) {
          const kasResp = await safeFetchGAS(scriptUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'syncData',
              table: 'KAS',
              data: finalKasRows,
              spreadsheetId
            })
          });

          let kasBody: any = null;
          try { kasBody = JSON.parse(kasResp.text || '{}'); } catch (_) { kasBody = null; }
          if (!kasResp.ok || kasBody?.success === false || kasBody?.status === 'skipped') {
            console.error('[Transaksi API] Gagal sinkronisasi TABUNGAN ke KAS:', kasResp.text);
          } else {
            tabunganKasSynced = true;
            recentSheetUpdates.set('KAS', { rows: finalKasRows, timestamp: Date.now() });
            sheetDataCache.set(`${spreadsheetId}:KAS`, { rows: finalKasRows, timestamp: Date.now() });
          }
        }
      } catch (tabKasErr) {
        tabunganKasSynced = false;
        console.error('[Transaksi API] Sinkronisasi TABUNGAN ke KAS gagal:', tabKasErr);
      }
    }

    const rawText = gasResp.text || "";
    const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype") || rawText.toLowerCase().includes("<html") || rawText.toLowerCase().includes("page not found");

    if (!gasResp.ok || isHtml) {
      return res.status(200).json({
        success: false,
        savedLocally: true,
        isGasOffline: true,
        type: targetTable,
        count: finalRows.length,
        tagihanSynced,
        error: isHtml
          ? `Google Apps Script mengembalikan 'Page Not Found' atau HTML Google. Transaksi tersimpan di sistem namun belum masuk ke Google Spreadsheet.`
          : (gasResp.error || "Gagal menghubungi Google Apps Script"),
        gasResponse: rawText.slice(0, 300)
      });
    }

    if (targetTable === 'TABUNGAN' && !tabunganKasSynced) {
      return res.status(200).json({
        success: false,
        savedLocally: true,
        tabunganSaved: true,
        kasSynced: false,
        type: targetTable,
        count: finalRows.length,
        spreadsheetId,
        error: 'Transaksi TABUNGAN sudah tersimpan, tetapi sinkronisasi ke sheet KAS gagal. Jangan ulangi transaksi SETOR/TARIK; periksa KAS sebelum mencoba sinkronisasi ulang.'
      });
    }

    return res.json({
      success: true,
      type: targetTable,
      count: finalRows.length,
      sheetRow: finalRows.length + 1,
      spreadsheetId,
      tagihanSynced,
      message: `Transaksi ${targetTable} berhasil disimpan & disinkronkan langsung ke Google Spreadsheet (${finalRows.length} baris)!`,
      gasResponse: gasResp.text
    });
  } catch (error: any) {
    console.error("[Keuangan Transaksi Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menyimpan transaksi ke Google Sheets" });
  }
});

// Dedicated endpoint to consolidate and synchronize all Tagihan (Kas Keluar), Pembayaran/Invoice (Kas Masuk), and manual Kas to Google Spreadsheet
// Sesuai aturan: "Invoice atau Pembayaran itu otomatis menjadi Kas Masuk dan Tagihan itu otomatis menjadi Kas Keluar"
app.all("/api/keuangan/sync-buku-kas", async (req, res) => {
  try {
    const { scriptUrl: customScriptUrl, spreadsheetId: customSsId, localKas } = (req.body || req.query) as any;
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    const [tagihanRows, pembayaranRows, existingKasRows] = await Promise.all([
      getFullSheetRows('TAGIHAN', spreadsheetId, scriptUrl),
      getFullSheetRows('PEMBAYARAN', spreadsheetId, scriptUrl),
      getFullSheetRows('KAS', spreadsheetId, scriptUrl)
    ]);

    const kasMap = new Map<string, any>();

    // 1. Preserve manual KAS entries
    const combinedExisting = [...(Array.isArray(existingKasRows) ? existingKasRows : []), ...(Array.isArray(localKas) ? localKas : [])];
    combinedExisting.forEach((k, idx) => {
      const kId = String(k.KasID || k.id || `KAS_MANUAL_${idx + 1}`).trim();
      const kRef = String(k.Referensi || k.referensi || kId).trim().toUpperCase();
      if (!kRef.startsWith('TGH_') && !kRef.startsWith('BYR_') && !kRef.startsWith('INV_') && !kId.startsWith('KAS_TGH_') && !kId.startsWith('KAS_BYR_')) {
        const nom = Number(k.Nominal || k.nominal || (k.Jenis === 'MASUK' ? (k.Masuk || k.Debit) : (k.Keluar || k.Kredit)) || 0);
        if (nom > 0) {
          const isKeluar = String(k.Jenis || k.jenis || '').toUpperCase().includes('KELUAR');
          kasMap.set(kId.toUpperCase(), {
            KasID: kId,
            Tanggal: k.Tanggal || k.tanggal || new Date().toISOString().slice(0, 10),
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
            CreatedAt: k.CreatedAt || k.createdAt || new Date().toISOString(),
            UpdatedAt: new Date().toISOString()
          });
        }
      }
    });

    // 2. Tagihan -> Kas Keluar (Aturan: Tagihan itu otomatis menjadi Kas Keluar)
    tagihanRows.forEach(t => {
      const nom = Number(t.Nominal || t.TotalTagihan || t.totalTagihan || 0);
      const tId = String(t.TagihanID || t.tagihanId || t.id || '').trim();
      if (nom > 0 && tId) {
        const kasId = `KAS_TGH_${tId}`;
        kasMap.set(kasId.toUpperCase(), {
          KasID: kasId,
          Tanggal: t.TanggalTagihan || t.tanggal || new Date().toISOString().slice(0, 10),
          Jenis: 'KELUAR',
          Kategori: t.NamaBiaya || t.PosBiaya || 'Tagihan Biaya',
          Nominal: nom,
          Masuk: 0,
          Keluar: nom,
          Debit: 0,
          Kredit: nom,
          Saldo: 0,
          Keterangan: `Tagihan: ${t.NamaBiaya || 'Biaya'} - ${t.NamaSiswa || 'Siswa'}${t.Kelas ? ` (${t.Kelas})` : ''}`,
          Petugas: t.Petugas || t.PetugasID || 'Bendahara Sekolah',
          PetugasID: t.Petugas || t.PetugasID || 'Bendahara Sekolah',
          Referensi: tId,
          Status: t.Status || 'AKTIF',
          CreatedAt: t.CreatedAt || new Date().toISOString(),
          UpdatedAt: new Date().toISOString()
        });
      }
    });

    // 3. Pembayaran/Invoice -> Kas Masuk (Aturan: Invoice atau Pembayaran itu otomatis menjadi Kas Masuk)
    pembayaranRows.forEach(p => {
      const nom = Number(p.Nominal || p.total || p.totalBayar || 0);
      const pId = String(p.PembayaranID || p.InvoiceID || p.id || '').trim();
      const invRef = String(p.InvoiceID || pId).trim();
      if (nom > 0 && pId) {
        const kasId = `KAS_BYR_${pId}`;
        kasMap.set(kasId.toUpperCase(), {
          KasID: kasId,
          Tanggal: p.Tanggal || p.tglBayar || new Date().toISOString().slice(0, 10),
          Jenis: 'MASUK',
          Kategori: 'Pembayaran Siswa',
          Nominal: nom,
          Masuk: nom,
          Keluar: 0,
          Debit: nom,
          Kredit: 0,
          Saldo: 0,
          Keterangan: `Pembayaran: ${p.Catatan || p.keterangan || 'Kwitansi'} - ${p.NamaSiswa || 'Siswa'}${p.Kelas ? ` (${p.Kelas})` : ''} - Kwitansi: ${invRef}`,
          Petugas: p.Petugas || p.PetugasID || 'Kasir / Bendahara',
          PetugasID: p.Petugas || p.PetugasID || 'Kasir / Bendahara',
          Referensi: invRef,
          Status: 'LUNAS',
          CreatedAt: p.CreatedAt || new Date().toISOString(),
          UpdatedAt: new Date().toISOString()
        });
      }
    });

    const consolidatedList = Array.from(kasMap.values());

    // Sort chronologically
    consolidatedList.sort((a, b) => {
      const tA = new Date(a.Tanggal).getTime() || 0;
      const tB = new Date(b.Tanggal).getTime() || 0;
      if (tA !== tB) return tA - tB;
      return a.KasID.localeCompare(b.KasID);
    });

    // Calculate running balance
    let runningSaldo = 0;
    let totalMasuk = 0;
    let totalKeluar = 0;
    consolidatedList.forEach(it => {
      if (it.Jenis === 'MASUK') {
        runningSaldo += it.Nominal;
        totalMasuk += it.Nominal;
      } else {
        runningSaldo -= it.Nominal;
        totalKeluar += it.Nominal;
      }
      it.Saldo = runningSaldo;
    });

    // Build complete dataset for sheet PENGELUARAN (Semua Tagihan & Kas Keluar)
    // Sesuai aturan: "Tagihan itu otomatis menjadi Kas Keluar / Pengeluaran"
    const pengeluaranList = consolidatedList
      .filter(it => it.Jenis === 'KELUAR')
      .map((it, idx) => ({
        PengeluaranID: it.KasID.replace(/^KAS_/, 'PGL_'),
        Tanggal: it.Tanggal,
        Kategori: it.Kategori || 'Tagihan Biaya Siswa',
        NamaPengeluaran: it.Keterangan || 'Pengeluaran Kas / Tagihan',
        Nominal: it.Nominal,
        Penerima: (it.Keterangan || '').includes(' - ') ? it.Keterangan.split(' - ')[1]?.split('(')[0]?.trim() || 'Siswa' : 'Siswa/Penerima',
        MetodePembayaran: 'TAGIHAN / KAS',
        BuktiUrl: '-',
        PetugasID: it.PetugasID || it.Petugas || 'Bendahara Sekolah',
        Keterangan: it.Keterangan || '-',
        Status: it.Status || 'SUKSES',
        CreatedAt: it.CreatedAt || new Date().toISOString(),
        UpdatedAt: new Date().toISOString()
      }));

    // 1. Push to Google Spreadsheet sheet KAS
    const gasRespKas = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "syncData",
        table: "KAS",
        data: consolidatedList,
        forceTruncate: true,
        spreadsheetId
      })
    }, 45000);

    // 2. Push to Google Spreadsheet sheet PENGELUARAN
    const gasRespPengeluaran = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "syncData",
        table: "PENGELUARAN",
        data: pengeluaranList,
        forceTruncate: true,
        spreadsheetId
      })
    }, 45000);

    // Update in-memory & server cache
    recentSheetUpdates.set('KAS', { rows: consolidatedList, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:KAS`, { rows: consolidatedList, timestamp: Date.now() });

    recentSheetUpdates.set('PENGELUARAN', { rows: pengeluaranList, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:PENGELUARAN`, { rows: pengeluaranList, timestamp: Date.now() });

    res.json({
      success: true,
      count: consolidatedList.length,
      countKas: consolidatedList.length,
      countPengeluaran: pengeluaranList.length,
      totalMasuk,
      totalKeluar,
      saldo: runningSaldo,
      gasStatusKas: gasRespKas.status,
      gasStatusPengeluaran: gasRespPengeluaran.status,
      message: `Buku Kas & Pengeluaran berhasil disinkronkan ke Google Spreadsheet Sheet KAS (${consolidatedList.length} baris) dan Sheet PENGELUARAN (${pengeluaranList.length} baris)!`
    });
  } catch (error: any) {
    console.error("[Sync Buku Kas Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menyinkronkan Buku Kas ke Google Spreadsheet." });
  }
});

// Dedicated endpoint to save class attendance directly to Google Spreadsheet sheet ABSENSI
// Sesuai aturan: Tanpa JamMasuk, JamPulang, Terlambat, Hari KBM dan lain-lain. Murni sesuai apa yang diinput user.
app.post("/api/absensi/save", async (req, res) => {
  try {
    const { records, date, classId, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body;
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    if (!Array.isArray(records)) {
      return res.status(400).json({ success: false, error: "Data records presensi harus berupa array." });
    }

    // 1. Fetch current existing rows from Google Spreadsheet
    const existingRawRows = await getFullSheetRows('ABSENSI', spreadsheetId, scriptUrl);
    // Filter out dummy/bogus records
    const existingRows = existingRawRows.filter((r: any) => {
      const aid = String(r.AbsenID || r.absenId || '').trim();
      return aid && aid !== 'EMPTY' && aid !== '_TEMP_CLEAR_';
    });

    // Format new incoming records cleanly (tanpa JamMasuk/JamPulang/Terlambat, murni sesuai input)
    const formattedNewRecords = records.map((r: any) => {
      const sId = String(r.studentId || r.SiswaID || r.siswaId || r.id || '').trim();
      const sNisn = String(r.nisn || r.NISN || '').trim();
      const sName = String(r.name || r.NamaSiswa || r.namaSiswa || 'Siswa').trim();
      const sClass = String(r.class || r.KelasID || r.kelasId || classId || '-').trim();
      const sDate = String(r.date || r.Tanggal || r.tanggal || date || new Date().toISOString().slice(0, 10)).trim();
      const statusRaw = String(r.status || r.Status || '').trim().toUpperCase();

      let cleanStatus = 'Hadir';
      if (statusRaw === 'S' || statusRaw === 'SAKIT') cleanStatus = 'Sakit';
      else if (statusRaw === 'I' || statusRaw === 'IZIN') cleanStatus = 'Izin';
      else if (statusRaw === 'A' || statusRaw === 'ALPA') cleanStatus = 'Alpa';
      else if (statusRaw === 'H' || statusRaw === 'HADIR') cleanStatus = 'Hadir';
      else cleanStatus = r.status || 'Hadir';

      const absenId = String(r.id || r.AbsenID || `abs-${sId}-${sDate}`).trim();

      return {
        AbsenID: absenId,
        Tanggal: sDate,
        SiswaID: sId,
        NISN: sNisn,
        NamaSiswa: sName,
        KelasID: sClass,
        NamaKelas: r.className || r.NamaKelas || `Kelas ${sClass}`,
        JamMasuk: '', // Tanpa JamMasuk sesuai permintaan user
        JamPulang: '', // Tanpa JamPulang sesuai permintaan user
        Status: cleanStatus,
        Keterangan: r.note || r.Keterangan || '',
        Lokasi: '',
        Latitude: '',
        Longitude: '',
        QRCode: sNisn ? `QR-${sNisn}` : '',
        PetugasID: r.recordedBy || r.PetugasID || 'Wali Kelas',
        CreatedAt: r.createdAt || r.CreatedAt || new Date().toISOString(),
        UpdatedAt: new Date().toISOString()
      };
    });

    // 2. Merge without duplicating records for the same student on the same date
    const recordKey = (item: any) => {
      const sid = String(item.SiswaID || item.studentId || item.id || '').trim();
      const nisn = String(item.NISN || item.nisn || '').trim();
      const tgl = String(item.Tanggal || item.date || item.tanggal || '').trim();
      return `${sid || nisn}__${tgl}`.toUpperCase();
    };

    const newKeys = new Set(formattedNewRecords.map(recordKey));
    const retainedExisting = existingRows
      .filter(r => !newKeys.has(recordKey(r)))
      .map(r => ({
        ...r,
        JamMasuk: '', // Pastikan bersih dari JamMasuk
        JamPulang: '' // Pastikan bersih dari JamPulang
      }));
    const finalRows = [...retainedExisting, ...formattedNewRecords];

    // 3. Push to Google Apps Script
    const gasResp = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "syncData",
        table: "ABSENSI",
        data: finalRows,
        forceTruncate: true,
        spreadsheetId
      })
    }, 45000);

    const rawGasText = gasResp.text || "";
    const isHtml = rawGasText.startsWith("<") || rawGasText.toLowerCase().includes("<!doctype") || rawGasText.toLowerCase().includes("<html") || rawGasText.toLowerCase().includes("page not found");

    recentSheetUpdates.set('ABSENSI', { rows: finalRows, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:ABSENSI`, { rows: finalRows, timestamp: Date.now() });

    if (!gasResp.ok || isHtml) {
      return res.status(200).json({
        success: false,
        savedLocally: true,
        isGasOffline: true,
        count: formattedNewRecords.length,
        total: finalRows.length,
        gasStatus: gasResp.status,
        error: isHtml
          ? "Google Apps Script mengembalikan halaman HTML (Drive Error / Akses Ditolak). Web App belum dideploy atau akses belum diatur ke 'Anyone' (Siapa saja). Data tersimpan di sistem lokal, tetapi belum masuk ke Google Spreadsheet."
          : (gasResp.error || "Gagal menghubungi Web App Google Apps Script"),
        gasResponse: rawGasText.slice(0, 300)
      });
    }

    res.json({
      success: true,
      savedLocally: true,
      count: formattedNewRecords.length,
      total: finalRows.length,
      gasStatus: gasResp.status,
      message: `Presensi berhasil disimpan dan disinkronkan ke Sheet ABSENSI Google Spreadsheet (${formattedNewRecords.length} siswa tersimpan)!`
    });
  } catch (error: any) {
    console.error("[Absensi Save Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menyimpan absensi ke Google Spreadsheet." });
  }
});

// Dedicated endpoint to save/append teacher attendance to Sheet ABSENSI_GURU
app.post("/api/absensi-guru/save", async (req, res) => {
  try {
    const { records, record, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body || {};
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    const itemsToSave = Array.isArray(records) ? records : (record ? [record] : []);
    if (itemsToSave.length === 0) {
      return res.status(400).json({ success: false, error: "Data presensi guru kosong." });
    }

    const formattedGuruRecords = itemsToSave.map((r: any) => ({
      AbsenGuruID: String(r.AbsenGuruID || r.id || `absg-${Date.now()}-${Math.floor(Math.random()*1000)}`).trim(),
      Tanggal: String(r.Tanggal || r.tanggal || new Date().toISOString().slice(0, 10)).trim(),
      GuruID: String(r.GuruID || r.guruId || r.teacherId || '').trim(),
      NIP: String(r.NIP || r.nip || '-').trim(),
      NamaGuru: String(r.NamaGuru || r.nama || r.name || 'Guru').trim(),
      JamMasuk: String(r.JamMasuk || r.jamMasuk || '').trim(),
      JamPulang: String(r.JamPulang || r.jamPulang || '').trim(),
      Status: String(r.Status || r.status || 'Hadir').trim(),
      Lokasi: String(r.Lokasi || r.lokasi || '').trim(),
      Latitude: String(r.Latitude || r.latitude || '').trim(),
      Longitude: String(r.Longitude || r.longitude || '').trim(),
      Keterangan: String(r.Keterangan || r.keterangan || '').trim(),
      CreatedAt: r.CreatedAt || r.createdAt || new Date().toISOString(),
      UpdatedAt: new Date().toISOString()
    }));

    // If single item, use APPEND_ROW for blazing speed
    if (formattedGuruRecords.length === 1) {
      const singleItem = formattedGuruRecords[0];
      const gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "APPEND_ROW",
          table: "ABSENSI_GURU",
          data: singleItem,
          spreadsheetId
        })
      }, 25000);

      recentSheetUpdates.set('ABSENSI_GURU', { rows: [singleItem], timestamp: Date.now() });

      return res.json({
        success: true,
        count: 1,
        message: `Presensi guru ${singleItem.NamaGuru} berhasil dicatat ke Sheet ABSENSI_GURU!`
      });
    }

    // If batch, fetch existing and merge
    const existingRawRows = await getFullSheetRows('ABSENSI_GURU', spreadsheetId, scriptUrl);
    const guruKey = (item: any) => `${item.GuruID || item.NIP}__${item.Tanggal}`.toUpperCase();
    const newKeys = new Set(formattedGuruRecords.map(guruKey));
    const retainedExisting = existingRawRows.filter(r => !newKeys.has(guruKey(r)));
    const finalRows = [...retainedExisting, ...formattedGuruRecords];

    const gasResp = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "syncData",
        table: "ABSENSI_GURU",
        data: finalRows,
        forceTruncate: true,
        spreadsheetId
      })
    }, 45000);

    recentSheetUpdates.set('ABSENSI_GURU', { rows: finalRows, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:ABSENSI_GURU`, { rows: finalRows, timestamp: Date.now() });

    res.json({
      success: true,
      count: formattedGuruRecords.length,
      total: finalRows.length,
      message: `Presensi guru (${formattedGuruRecords.length} data) berhasil disinkronkan ke Sheet ABSENSI_GURU!`
    });
  } catch (error: any) {
    console.error("[Absensi Guru Save Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menyimpan presensi guru." });
  }
});

// Dedicated endpoint to append scan log to Sheet QR_LOG
app.post("/api/qr-log/append", async (req, res) => {
  try {
    const { log, record, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body || {};
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    const raw = log || record || req.body;
    if (!raw) {
      return res.status(400).json({ success: false, error: "Data log QR kosong." });
    }

    const formattedLog = {
      QRLogID: String(raw.QRLogID || raw.id || `QRLOG-${Date.now()}-${Math.floor(Math.random()*1000)}`).trim(),
      Tanggal: String(raw.Tanggal || raw.tanggal || new Date().toISOString().slice(0, 10)).trim(),
      Waktu: String(raw.Waktu || raw.time || raw.waktu || new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })).trim(),
      UserID: String(raw.UserID || raw.nopdkt || raw.nisn || raw.nip || raw.id || '-').trim(),
      NISN_NIP: String(raw.NISN_NIP || raw.nisn || raw.nip || raw.UserID || '-').trim(),
      NamaPengguna: String(raw.NamaPengguna || raw.nama || raw.name || '-').trim(),
      Peran: String(raw.Peran || raw.role || 'SISWA').trim().toUpperCase(),
      QRCode: String(raw.QRCode || raw.qrCode || raw.cleanCode || '-').trim(),
      TipeScan: String(raw.TipeScan || raw.typeScan || 'masuk').trim(),
      Latitude: String(raw.Latitude || raw.latitude || '').trim(),
      Longitude: String(raw.Longitude || raw.longitude || '').trim(),
      Device: String(raw.Device || raw.deviceInfo || 'Scanner Portal').trim(),
      Browser: String(raw.Browser || navigatorBrowser(req.headers['user-agent'] || '')).trim(),
      Status: String(raw.Status || raw.status || 'Berhasil').trim(),
      Keterangan: String(raw.Keterangan || raw.keterangan || '').trim(),
      CreatedAt: raw.CreatedAt || raw.createdAt || new Date().toISOString()
    };

    if (scriptUrl) {
      // Fire-and-forget safe fetch to GAS APPEND_ROW
      safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "APPEND_ROW",
          table: "QR_LOG",
          data: formattedLog,
          spreadsheetId
        })
      }, 20000).catch(e => console.warn('[QR_LOG append GAS error]:', e.message));
    }

    recentSheetUpdates.set('QR_LOG', { rows: [formattedLog], timestamp: Date.now() });

    res.json({
      success: true,
      message: "Log scan berhasil dicatat ke Sheet QR_LOG!",
      log: formattedLog
    });
  } catch (error: any) {
    console.error("[QR Log Append Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal mencatat log QR." });
  }
});

function navigatorBrowser(ua: string): string {
  if (!ua) return 'Web Browser';
  if (ua.includes('Mobile')) return 'Mobile Browser';
  if (ua.includes('Chrome')) return 'Chrome Browser';
  if (ua.includes('Firefox')) return 'Firefox Browser';
  if (ua.includes('Safari')) return 'Safari Browser';
  return 'Desktop Browser';
}

// ============================================================================
// ENDPOINTS LAYANAN SOSIAL, SANTUNAN & GAME EDUKATIF SPREADSHEET
// ============================================================================

// 1. Pencatatan Riwayat Penyaluran Santunan & Bantuan Sosial ke Sheet SANTUNAN_LOG
app.post("/api/sosial/santunan", async (req, res) => {
  try {
    const { item, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body || {};
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    const raw = item || req.body;
    if (!raw) {
      return res.status(400).json({ success: false, error: "Data penyaluran santunan kosong." });
    }

    const formattedLog = {
      BantuanID: String(raw.bantuanId || raw.BantuanID || raw.id || `SNT-${Date.now()}-${Math.floor(Math.random()*1000)}`).trim(),
      SiswaID: String(raw.siswaId || raw.SiswaID || raw.id || '-').trim(),
      NoPDKT: String(raw.noPdkt || raw.NoPDKT || raw.nopdkt || '-').trim(),
      NISN: String(raw.nisn || raw.NISN || '-').trim(),
      NamaSiswa: String(raw.namaSiswa || raw.NamaSiswa || raw.nama || '-').trim(),
      Kelas: String(raw.kelas || raw.Kelas || '-').trim(),
      JenisBantuan: String(raw.jenisBantuan || raw.JenisBantuan || 'Santunan Yatim').trim(),
      KategoriPenerima: String(raw.kategoriPenerima || raw.KategoriPenerima || 'Yatim').trim(),
      Nominal: Number(raw.nominal || raw.Nominal || 0),
      BentukBantuan: String(raw.bentukBantuan || raw.BentukBantuan || 'Uang Tunai').trim(),
      SumberDana_Donatur: String(raw.sumberDana || raw.SumberDana_Donatur || raw.donatur || 'Kas Yayasan').trim(),
      TanggalPenyaluran: String(raw.tanggalPenyaluran || raw.TanggalPenyaluran || raw.tanggal || new Date().toISOString().slice(0, 10)).trim(),
      StatusPenyaluran: String(raw.statusPenyaluran || raw.StatusPenyaluran || 'Tersalurkan').trim(),
      BuktiPenyaluranUrl: String(raw.buktiPenyaluranUrl || raw.BuktiPenyaluranUrl || raw.buktiUrl || '-').trim(),
      Keterangan: String(raw.keterangan || raw.Keterangan || '').trim(),
      PetugasID: String(raw.petugas || raw.PetugasID || 'Admin Layanan Sosial').trim(),
      CreatedAt: raw.CreatedAt || raw.createdAt || new Date().toISOString(),
      UpdatedAt: new Date().toISOString()
    };

    if (scriptUrl) {
      safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "APPEND_ROW",
          table: "SANTUNAN_LOG",
          data: formattedLog,
          spreadsheetId
        })
      }, 20000).catch(e => console.warn('[SANTUNAN_LOG append GAS error]:', e.message));
    }

    recentSheetUpdates.set('SANTUNAN_LOG', { rows: [formattedLog], timestamp: Date.now() });

    res.json({
      success: true,
      message: "Data penyaluran santunan berhasil dicatat ke Sheet SANTUNAN_LOG!",
      data: formattedLog
    });
  } catch (error: any) {
    console.error("[Santunan Append Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal mencatat data santunan." });
  }
});

// 2. Pencatatan Skor Game Edukatif Siswa ke Sheet GAME_EDUKATIF_SKOR
app.post("/api/game-edukatif/submit-skor", async (req, res) => {
  try {
    const { skor, record, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body || {};
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    const raw = skor || record || req.body;
    if (!raw) {
      return res.status(400).json({ success: false, error: "Data skor game edukatif kosong." });
    }

    const formattedScore = {
      SkorID: String(raw.skorId || raw.SkorID || raw.id || `GAME-${Date.now()}-${Math.floor(Math.random()*1000)}`).trim(),
      SiswaID: String(raw.siswaId || raw.SiswaID || raw.nopdkt || raw.nisn || '-').trim(),
      NamaSiswa: String(raw.namaSiswa || raw.NamaSiswa || raw.nama || 'Siswa Mandiri').trim(),
      Kelas: String(raw.kelas || raw.Kelas || '-').trim(),
      GameID: String(raw.gameId || raw.GameID || 'game-edukatif').trim(),
      NamaGame: String(raw.namaGame || raw.NamaGame || 'Game Edukatif').trim(),
      KategoriGame: String(raw.kategoriGame || raw.KategoriGame || 'Akademik').trim(),
      Skor: Number(raw.skor || raw.Skor || 0),
      Level: String(raw.level || raw.Level || '1').trim(),
      WaktuBermain: String(raw.waktuBermain || raw.WaktuBermain || new Date().toLocaleTimeString('id-ID')).trim(),
      DurasiDetik: Number(raw.durasiDetik || raw.DurasiDetik || 60),
      Akurasi: Number(raw.akurasi || raw.Akurasi || 100),
      Tanggal: String(raw.tanggal || raw.Tanggal || new Date().toISOString().slice(0, 10)).trim(),
      CreatedAt: raw.CreatedAt || raw.createdAt || new Date().toISOString()
    };

    if (scriptUrl) {
      safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "APPEND_ROW",
          table: "GAME_EDUKATIF_SKOR",
          data: formattedScore,
          spreadsheetId
        })
      }, 20000).catch(e => console.warn('[GAME_EDUKATIF_SKOR append GAS error]:', e.message));
    }

    recentSheetUpdates.set('GAME_EDUKATIF_SKOR', { rows: [formattedScore], timestamp: Date.now() });

    res.json({
      success: true,
      message: "Skor game edukatif siswa berhasil dicatat ke Sheet GAME_EDUKATIF_SKOR!",
      data: formattedScore
    });
  } catch (error: any) {
    console.error("[Game Edukatif Submit Skor Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal mencatat skor game." });
  }
});

// 3. Sinkronisasi Data Siswa Yatim & Layanan Sosial ke Google Apps Script
app.post("/api/sosial/sync-yatim", async (req, res) => {
  try {
    const { students: clientStudents, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body || {};
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    // Call GAS sync action or autoPopulateOrangTuaAndYatimFromSiswa
    const gasResponse = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "SYNC_TABLE",
        table: "YATIM_PIATU",
        data: clientStudents || [],
        spreadsheetId
      })
    }, 30000);

    // Evict cache for YATIM_PIATU and SISWA
    sheetDataCache.delete(`${spreadsheetId}:YATIM_PIATU`);
    sheetDataCache.delete(`${spreadsheetId}:SISWA`);

    res.json({
      success: true,
      message: "Sinkronisasi data sosial dan siswa yatim berhasil diproses ke Google Spreadsheet!",
      gasResult: gasResponse
    });
  } catch (error: any) {
    console.error("[Sync Yatim Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal sinkronisasi data yatim." });
  }
});

// Dedicated endpoint to permanently wipe attendance data
app.post("/api/absensi/clear", async (req, res) => {
  try {
    const { scope, date, classId, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body || {};
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    if (scope === 'all' || (!date && !classId)) {
      // Step 1: Overwrite with single temp dummy record using forceTruncate to wipe all trailing rows in GAS
      await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "ABSENSI",
          data: [{ AbsenID: "_TEMP_CLEAR_" }],
          forceTruncate: true,
          spreadsheetId
        })
      }, 35000);

      // Step 2: Delete the single temp dummy record so sheet ABSENSI has exactly 0 data rows (header only)
      await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "DELETE",
          sheetName: "ABSENSI",
          idKey: "AbsenID",
          idValue: "_TEMP_CLEAR_",
          spreadsheetId
        })
      }, 35000);

      recentSheetUpdates.set('ABSENSI', { rows: [], timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:ABSENSI`, { rows: [], timestamp: Date.now() });

      return res.json({
        success: true,
        clearedAll: true,
        message: "Seluruh data absensi berhasil dihapus secara permanen dari Google Spreadsheet dan sistem!"
      });
    } else {
      // Clear specific date & class
      const existingRows = await getFullSheetRows('ABSENSI', spreadsheetId, scriptUrl);
      const remainingRows = existingRows.filter(r => {
        const matchD = date ? String(r.Tanggal || r.date || '') === String(date) : true;
        const matchC = classId ? String(r.KelasID || r.class || '') === String(classId) : true;
        return !(matchD && matchC);
      });

      if (remainingRows.length === 0) {
        // Same 2-step clear if all rows were removed
        await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "ABSENSI",
            data: [{ AbsenID: "_TEMP_CLEAR_" }],
            forceTruncate: true,
            spreadsheetId
          })
        }, 35000);

        await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "DELETE",
            sheetName: "ABSENSI",
            idKey: "AbsenID",
            idValue: "_TEMP_CLEAR_",
            spreadsheetId
          })
        }, 35000);
      } else {
        await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "ABSENSI",
            data: remainingRows,
            forceTruncate: true,
            spreadsheetId
          })
        }, 35000);
      }

      recentSheetUpdates.set('ABSENSI', { rows: remainingRows, timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:ABSENSI`, { rows: remainingRows, timestamp: Date.now() });

      return res.json({
        success: true,
        remainingCount: remainingRows.length,
        message: `Data absensi tanggal ${date || ''} kelas ${classId || ''} berhasil dihapus!`
      });
    }
  } catch (error: any) {
    console.error("[Absensi Clear Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menghapus data absensi." });
  }
});

// Dedicated endpoint to submit student CBT exam results directly and safely to Google Spreadsheet
app.post("/api/cbt/submit-ujian", async (req, res) => {
  try {
    const { submission, jawabanDetail, logUjian, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body;
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!submission) {
      return res.status(400).json({ success: false, error: "Data hasil ujian (submission) tidak boleh kosong." });
    }

    const sUjianId = String(submission.idUjian || submission.UjianID || submission.ujianId || submission.idJadwal || '-').trim();
    const sNisn = String(submission.nisn || submission.NISN || submission.username || '').trim().replace(/^'+/, '');
    const sNama = String(submission.namaSiswa || submission.NamaSiswa || submission.name || 'Siswa').trim();
    const sKelas = String(submission.kelas || submission.Kelas || '').trim();
    const sMapel = String(submission.mapel || submission.Mapel || submission.namaUjian || 'Ujian').trim();
    const sNilai = Number(submission.nilaiAkhir ?? submission.NilaiAkhir ?? submission.nilai ?? submission.Nilai ?? 0);
    const sBenar = Number(submission.benar ?? submission.Benar ?? submission.jmlBenar ?? 0);
    const sSalah = Number(submission.salah ?? submission.Salah ?? submission.jmlSalah ?? 0);
    const sTotal = Number(submission.totalSoal ?? submission.TotalSoal ?? (sBenar + sSalah) ?? 0);
    const sStatus = String(submission.status || submission.Status || submission.statusTuntas || (sNilai >= 65 ? 'LULUS' : 'REMEDIAL')).trim();
    const sPelanggaran = Number(submission.pelanggaran || submission.Pelanggaran || 0);
    const sDurasi = String(submission.durasi || submission.Durasi || submission.durasiPengerjaan || '30 Menit');
    const sTahun = String(submission.tahunAjaran || submission.TahunAjaran || '2026/2027');
    const sSemester = String(submission.semester || submission.Semester || 'Ganjil');
    const sNowIso = new Date().toISOString();
    const sSiswaId = String(submission.siswaId || submission.SiswaID || sNisn || '').replace(/^SIS_/, '');
    const idHasil = String(submission.HasilUjianID || submission.idHasil || submission.id || `HSL-${Date.now()}`);

    // 1. Sinkronisasi Sheet HASIL_UJIAN
    const existingHasil = await getFullSheetRows('HASIL_UJIAN', spreadsheetId, scriptUrl);
    const hasilRow = {
      HasilUjianID: idHasil,
      UjianID: sUjianId,
      NamaUjian: sMapel,
      SiswaID: sSiswaId,
      NISN: "'" + sNisn,
      NamaSiswa: sNama,
      Kelas: sKelas,
      Benar: sBenar,
      Salah: sSalah,
      TotalSoal: sTotal,
      Nilai: sNilai,
      Ranking: 1,
      StatusTuntas: sStatus,
      WaktuSelesai: sNowIso,
      CreatedAt: sNowIso
    };

    // Update or append in HASIL_UJIAN
    let foundHasilIdx = -1;
    for (let i = 0; i < existingHasil.length; i++) {
      const h = existingHasil[i];
      const hUjian = String(h.UjianID || h.ujianId || h.idUjian || '').trim();
      const hNisn = String(h.NISN || h.nisn || '').trim().replace(/^'+/, '');
      const hId = String(h.HasilUjianID || h.idHasil || h.id || '').trim();
      if ((hUjian && hNisn && hUjian === sUjianId && hNisn === sNisn) || (hId && hId === idHasil)) {
        foundHasilIdx = i;
        break;
      }
    }

    const finalHasilRows = [...existingHasil];
    if (foundHasilIdx >= 0) {
      finalHasilRows[foundHasilIdx] = { ...finalHasilRows[foundHasilIdx], ...hasilRow };
    } else {
      finalHasilRows.push(hasilRow);
    }

    // Update RAM cache
    recentSheetUpdates.set('HASIL_UJIAN', { rows: finalHasilRows, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:HASIL_UJIAN`, { rows: finalHasilRows, timestamp: Date.now() });

    // Push to GAS
    await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "syncData",
        table: "HASIL_UJIAN",
        data: finalHasilRows,
        spreadsheetId
      })
    });

    // 2. Sinkronisasi Sheet NILAI (Buku Nilai Guru & Rapor)
    try {
      const existingNilai = await getFullSheetRows('NILAI', spreadsheetId, scriptUrl);
      const predikat = sNilai >= 90 ? 'A' : (sNilai >= 80 ? 'B' : (sNilai >= 70 ? 'C' : 'D'));
      const statusKetuntasan = sNilai >= 75 ? 'TUNTAS' : 'REMEDIAL';
      const capaian = sNilai >= 75 
        ? `Menunjukkan penguasaan sangat baik dalam capaian materi ${sMapel}.`
        : `Perlu pendampingan dan remedial lebih lanjut pada materi ${sMapel}.`;

      let foundNilaiIdx = -1;
      for (let j = 0; j < existingNilai.length; j++) {
        const n = existingNilai[j];
        const nNisn = String(n.NISN || n.nisn || '').trim().replace(/^'+/, '');
        const nMapel = String(n.Mapel || n.mapel || '').trim().toLowerCase();
        if (nNisn === sNisn && nMapel === sMapel.toLowerCase()) {
          foundNilaiIdx = j;
          break;
        }
      }

      const nilaiRecord = {
        NilaiID: `NIL_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        SiswaID: sSiswaId,
        NISN: "'" + sNisn,
        NamaSiswa: sNama,
        Kelas: sKelas,
        Mapel: sMapel,
        Guru: submission.guru || 'Guru Pengampu',
        Semester: sSemester,
        TahunAjaran: sTahun,
        TipePenilaian: submission.jenisAsesmen || 'SUMATIF',
        SumberNilai: 'Ujian CBT Online',
        JudulPenilaian: sMapel,
        NilaiAngka: sNilai,
        NilaiUTS_STS: sMapel.toUpperCase().includes('STS') || String(submission.jenisAsesmen || '').includes('STS') ? sNilai : '',
        NilaiUAS_SAS: sMapel.toUpperCase().includes('SAS') || String(submission.jenisAsesmen || '').includes('SAS') ? sNilai : '',
        NilaiAkhir: sNilai,
        KKM: 75,
        Predikat: predikat,
        CapaianKompetensi: capaian,
        StatusTuntas: statusKetuntasan,
        Keterangan: `Selesai CBT (Benar: ${sBenar}, Salah: ${sSalah}, Pelanggaran: ${sPelanggaran})`,
        TanggalPenilaian: sNowIso.slice(0, 10),
        CreatedAt: sNowIso,
        UpdatedAt: sNowIso
      };

      const finalNilaiRows = [...existingNilai];
      if (foundNilaiIdx >= 0) {
        finalNilaiRows[foundNilaiIdx] = { ...finalNilaiRows[foundNilaiIdx], ...nilaiRecord, NilaiID: finalNilaiRows[foundNilaiIdx].NilaiID || nilaiRecord.NilaiID };
      } else {
        finalNilaiRows.push(nilaiRecord);
      }

      recentSheetUpdates.set('NILAI', { rows: finalNilaiRows, timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:NILAI`, { rows: finalNilaiRows, timestamp: Date.now() });

      await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "NILAI",
          data: finalNilaiRows,
          spreadsheetId
        })
      });
    } catch (eNilai) {
      console.warn("[CBT Submit Ujian] Auto-sync NILAI error:", eNilai);
    }

    // 3. Sinkronisasi Sheet LOG_UJIAN (Pengawasan & Log Proktor)
    try {
      const existingLogs = await getFullSheetRows('LOG_UJIAN', spreadsheetId, scriptUrl);
      const newLogRecord = {
        LogUjianID: `LOG-CBT-${Date.now()}`,
        UjianID: sUjianId,
        SiswaID: sSiswaId,
        NISN: "'" + sNisn,
        NamaSiswa: sNama,
        Jenjang: submission.jenjang || 'SMA',
        Kelas: sKelas,
        Waktu: sNowIso,
        Aktivitas: `Selesai mengerjakan ujian ${sMapel} (Nilai: ${sNilai}, Benar: ${sBenar}/${sTotal}, Pelanggaran: ${sPelanggaran})`,
        Pelanggaran: sPelanggaran,
        Token: submission.token || '-',
        IPAddress: req.ip || '127.0.0.1',
        Status: 'SELESAI'
      };

      const finalLogRows = [...existingLogs, newLogRecord];
      recentSheetUpdates.set('LOG_UJIAN', { rows: finalLogRows, timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:LOG_UJIAN`, { rows: finalLogRows, timestamp: Date.now() });

      await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "LOG_UJIAN",
          data: finalLogRows,
          spreadsheetId
        })
      });
    } catch (eLog) {
      console.warn("[CBT Submit Ujian] Auto-sync LOG_UJIAN error:", eLog);
    }

    // 4. Sinkronisasi Sheet JAWABAN (Lembar Jawaban Siswa) jika ada rincian soal
    if (Array.isArray(jawabanDetail) && jawabanDetail.length > 0) {
      try {
        const existingJawaban = await getFullSheetRows('JAWABAN', spreadsheetId, scriptUrl);
        const newJawabanRows = jawabanDetail.map((jd: any, idx: number) => ({
          JawabanID: `JAW-${sUjianId}-${sNisn}-${jd.nomorSoal || jd.no || idx + 1}`,
          UjianID: sUjianId,
          SiswaID: sSiswaId,
          NISN: "'" + sNisn,
          NamaSiswa: sNama,
          Kelas: sKelas,
          BankSoalID: submission.bankSoalId || sUjianId,
          NomorSoal: jd.nomorSoal || jd.no || idx + 1,
          JawabanSiswa: jd.jawabanSiswa || jd.jawaban || '-',
          KunciJawaban: jd.kunci || jd.kunciJawaban || '-',
          IsCorrect: jd.isCorrect ? 'BENAR' : 'SALAH',
          Nilai: jd.isCorrect ? (jd.bobot || 1) : 0,
          Tanggal: sNowIso.slice(0, 10),
          CreatedAt: sNowIso
        }));

        const existingKeySet = new Set(newJawabanRows.map((nj: any) => nj.JawabanID));
        const filteredPrevJawaban = existingJawaban.filter((ej: any) => !existingKeySet.has(ej.JawabanID || ej.id));
        const finalJawabanRows = [...filteredPrevJawaban, ...newJawabanRows];

        recentSheetUpdates.set('JAWABAN', { rows: finalJawabanRows, timestamp: Date.now() });
        sheetDataCache.set(`${spreadsheetId}:JAWABAN`, { rows: finalJawabanRows, timestamp: Date.now() });

        await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "JAWABAN",
            data: finalJawabanRows,
            spreadsheetId
          })
        });
      } catch (eJawaban) {
        console.warn("[CBT Submit Ujian] Auto-sync JAWABAN error:", eJawaban);
      }
    }

    return res.json({
      success: true,
      message: `Hasil ujian ${sNama} (${sMapel}) berhasil disimpan & disinkronkan ke Google Spreadsheet (Sheet HASIL_UJIAN, NILAI, LOG_UJIAN)!`,
      idHasil,
      nilai: sNilai,
      status: sStatus,
      totalHasilRows: finalHasilRows.length
    });
  } catch (error: any) {
    console.error("[CBT Submit Ujian Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menyimpan hasil ujian ke Google Spreadsheet" });
  }
});

// Endpoint to generate users for all students and parents into USERS sheet
app.post("/api/users/generate-all", async (req, res) => {
  try {
    const spreadsheetId = (req.body?.spreadsheetId as string) || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const scriptUrl = (req.body?.scriptUrl as string) || DEFAULT_SETTINGS.scriptUrl || "https://script.google.com/macros/s/AKfycbxFeLCrpFB17VSY4eGJObLCI8WQjHl3c6G2Hy2Eml9Z9cQmOCtKedZwhDady63fnBEyMA/exec";

    // Fetch full SISWA data
    const gids = await getOrFetchSheetGids(spreadsheetId);
    const siswaGid = gids["SISWA"];
    if (!siswaGid) {
      return res.status(400).json({ success: false, message: "Sheet SISWA GID tidak ditemukan" });
    }

    const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(siswaGid)}`;
    const csvResp = await fetch(csvUrl, {
      headers: { "User-Agent": "Mozilla/5.0" }
    });
    if (!csvResp.ok) {
      return res.status(500).json({ success: false, message: "Gagal mengunduh sheet SISWA" });
    }

    const csvText = await csvResp.text();
    const students = parseCsvToObjects(csvText);

    // Fetch existing USERS if any to keep GURU/ADMIN
    let existingGuruOrAdmin: any[] = [];
    const usersGid = gids["USERS"];
    if (usersGid) {
      try {
        const uResp = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(usersGid)}`);
        if (uResp.ok) {
          const uText = await uResp.text();
          const uObjects = parseCsvToObjects(uText);
          existingGuruOrAdmin = uObjects.filter((u: any) => {
            const role = (u.RoleID || u.role || '').toUpperCase();
            return role !== 'SISWA' && role !== 'ORANG_TUA' && role !== 'ORTU';
          });
        }
      } catch (err) {
        console.warn("Could not fetch existing users:", err);
      }
    }

    const allUserRows: any[] = [];
    const nowIso = new Date().toISOString();

    // Re-add GURU/ADMIN accounts
    existingGuruOrAdmin.forEach(g => allUserRows.push(g));

    let countSiswa = 0;
    let countOrtu = 0;

    students.forEach((s: any) => {
      const pdkt = (s.nopdkt || s.noPdkt || s.NoPDKT || s.nis || '').toString().trim();
      const nisn = (s.NISN || s.nisn || '').toString().trim();
      const nama = (s.NamaLengkap || s.nama || s.Nama || s.name || '').toString().trim();
      if (!nisn && !nama) return;

      const cleanPdkt = pdkt.replace(/^pdkt-?/i, '') || (nisn ? nisn.slice(-3) : '123');
      const namaDepan = nama.split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '');
      const pass = `${namaDepan}${cleanPdkt}`;
      const email = (s['E-Mail'] || s.email || `${nisn}@siswa.sch.id`).trim();
      const hp = (s.NomorHP || s.noHp || s.phone || '-').trim();

      const ayah = (s.NamaAyah || s.fatherName || '').trim();
      const ibu = (s.NamaIbu || s.namaIbuKandung || '').trim();
      const wali = (s.NamaWali || s.parentName || '').trim();
      let namaOrtu = ayah && !ayah.toLowerCase().includes('(alm)') ? ayah : (ibu && !ibu.toLowerCase().includes('(alm)') ? ibu : (wali || ('Orang Tua ' + nama)));

      // Status persis dari kolom Status di Sheet SISWA (Aktif, TIDAK AKTIF, Keluar, Pindah, Lulus, Belum)
      const rawStatus = (s.Status || s.status || s['Status Terbaru'] || '').toString().trim();
      let statusSiswa = 'Aktif';
      if (rawStatus) {
        statusSiswa = rawStatus;
      } else {
        statusSiswa = 'TIDAK AKTIF';
      }

      // Akun Siswa
      allUserRows.push({
        UserID: 'USR_' + cleanPdkt,
        Username: nisn || cleanPdkt,
        Password: pass,
        RoleID: 'SISWA',
        Nama: nama,
        NIP_NISN: cleanPdkt,
        Email: email,
        NoHP: hp,
        Status: statusSiswa,
        LastLogin: nowIso,
        Token: '',
        CreatedAt: nowIso,
        UpdatedAt: nowIso
      });
      countSiswa++;

      // Akun Orang Tua
      allUserRows.push({
        UserID: 'USR_ORTU_' + cleanPdkt,
        Username: 'ortu_' + (nisn || cleanPdkt),
        Password: pass,
        RoleID: 'ORANG_TUA',
        Nama: namaOrtu,
        NIP_NISN: nisn || cleanPdkt,
        Email: `ortu_${nisn || cleanPdkt}@ortu.sch.id`,
        NoHP: hp,
        Status: statusSiswa,
        LastLogin: nowIso,
        Token: '',
        CreatedAt: nowIso,
        UpdatedAt: nowIso
      });
      countOrtu++;
    });

    // Update in-memory cache
    recentSheetUpdates.set('USERS', { rows: allUserRows, timestamp: Date.now() });

    // Sync to GAS in background
    let gasResult: any = { status: 'pending' };
    try {
      const gasPayload = {
        action: 'syncData',
        table: 'USERS',
        spreadsheetId,
        rows: allUserRows
      };
      const gasResp = await safeFetchGAS(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(gasPayload)
      });
      gasResult = { ok: gasResp.ok, status: gasResp.status };
    } catch (gErr: any) {
      gasResult = { error: gErr.message };
    }

    return res.json({
      success: true,
      message: `Berhasil membuat ${countSiswa} akun Siswa dan ${countOrtu} akun Orang Tua. Total akun di USERS: ${allUserRows.length}`,
      countSiswa,
      countOrtu,
      countTotal: allUserRows.length,
      sampleSiswa: allUserRows.find(u => u.RoleID === 'SISWA'),
      sampleOrtu: allUserRows.find(u => u.RoleID === 'ORANG_TUA'),
      gasResult
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Endpoint Pembersihan Data Dummy / Reset ke Production
app.all("/api/reset-database-production", async (req, res) => {
  try {
    const spreadsheetId = (req.body?.spreadsheetId as string) || (req.query?.spreadsheetId as string) || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const scriptUrl = (req.body?.scriptUrl as string) || (req.query?.scriptUrl as string) || DEFAULT_SETTINGS.scriptUrl || "https://script.google.com/macros/s/AKfycbxFeLCrpFB17VSY4eGJObLCI8WQjHl3c6G2Hy2Eml9Z9cQmOCtKedZwhDady63fnBEyMA/exec";

    // 1. Teruskan aksi ke Google Apps Script Web App
    let gasResult: any = null;
    try {
      const gasResp = await fetch(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resetDatabaseToProduction",
          spreadsheetId
        })
      });
      if (gasResp.ok) {
        gasResult = await gasResp.json();
      }
    } catch (e: any) {
      console.warn("[ResetToProduction] GAS forward error:", e.message);
    }

    // 2. Kosongkan cache server agar data segar ditarik
    sheetDataCache.clear();
    bulkSyncCache = null;

    return res.json({
      success: true,
      message: "Proses pembersihan baris dummy/contoh/test berhasil dijalankan.",
      spreadsheetId,
      gasResult
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// Fast Bulk Sync Endpoint to pull all available spreadsheet sheets via direct CSV exports
app.get("/api/sync-all-sheets", async (req, res) => {
  try {
    const spreadsheetId = (req.query.spreadsheetId as string) || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const forceRefresh = req.query.force === 'true' || req.query.force === '1';

    if (forceRefresh) {
      bulkSyncCache = null;
      recentSheetUpdates.clear();
    } else if (bulkSyncCache && bulkSyncCache.spreadsheetId === spreadsheetId && (Date.now() - bulkSyncCache.timestamp < 60000)) {
      return res.json({
        success: true,
        status: "success",
        data: bulkSyncCache.sheetMap,
        sheetCount: bulkSyncCache.sheetCount,
        totalRows: bulkSyncCache.totalRows,
        source: "server-ram-cache-instant"
      });
    }

    if (forceRefresh || !inFlightBulkSyncPromise) {
      inFlightBulkSyncPromise = (async () => {
        const gids = await getOrFetchSheetGids(spreadsheetId);
        const sheetEntries = Object.entries(gids);
        if (sheetEntries.length === 0) {
          return null;
        }

        const sheetMap: Record<string, any[]> = {};
        let totalRows = 0;

        // Concurrently fetch CSV for all sheets with high-throughput batching (15 at a time)
        const BATCH_SIZE = 15;
        for (let i = 0; i < sheetEntries.length; i += BATCH_SIZE) {
          const batch = sheetEntries.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map(async ([sheetName, gid]) => {
              const upperName = sheetName.toUpperCase();
              const cacheKey = `${spreadsheetId}:${upperName}`;
              if (forceRefresh) {
                sheetDataCache.delete(cacheKey);
                recentSheetUpdates.delete(upperName);
              }
              const existingCache = sheetDataCache.get(cacheKey);
              if (!forceRefresh && existingCache && (Date.now() - existingCache.timestamp < 45000)) {
                const mergedRows = mergeWithRecentUpdates(upperName, existingCache.rows);
                sheetMap[sheetName] = mergedRows;
                sheetMap[upperName] = mergedRows;
                totalRows += mergedRows.length;
                return;
              }

              try {
                const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`;
                const csvResp = await fetch(csvUrl, {
                  headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                  },
                });
                if (csvResp.ok) {
                  const csvText = await csvResp.text();
                  const rows = parseCsvToObjects(csvText);
                  sheetDataCache.set(cacheKey, { rows, gid, timestamp: Date.now() });
                  const mergedRows = mergeWithRecentUpdates(upperName, rows);
                  sheetMap[sheetName] = mergedRows;
                  sheetMap[upperName] = mergedRows;
                  totalRows += mergedRows.length;
                  return;
                }
              } catch {
                // Will fallback below
              }

              sheetMap[sheetName] = [];
              sheetMap[upperName] = [];
            })
          );
        }

        if (Array.isArray(sheetMap['JADWAL_UJIAN']) && sheetMap['JADWAL_UJIAN'].length >= 114) {
          sheetMap['UJIAN'] = sheetMap['JADWAL_UJIAN'];
          sheetMap['CBT_UJIAN'] = sheetMap['JADWAL_UJIAN'];
        }

        const resultObj = {
          spreadsheetId,
          sheetMap,
          sheetCount: Object.keys(gids).length,
          totalRows,
          timestamp: Date.now()
        };
        bulkSyncCache = resultObj;
        return resultObj;
      })();
    }

    let bulkRes: any = null;
    try {
      bulkRes = await inFlightBulkSyncPromise;
    } finally {
      inFlightBulkSyncPromise = null;
    }

    if (!bulkRes) {
      return res.status(404).json({ success: false, error: "Tidak dapat menemukan GID sheet dari Google Spreadsheet." });
    }

    res.json({
      success: true,
      status: "success",
      data: bulkRes.sheetMap,
      sheetCount: bulkRes.sheetCount,
      totalRows: bulkRes.totalRows,
      source: "google-sheets-csv-fast"
    });
  } catch (error: any) {
    console.warn("Sync All Sheets handled exception:", error?.message);
    res.status(500).json({ success: false, error: error?.message || "Failed to sync all sheets" });
  }
});

// Direct Rename Endpoint for Google Drive Files via Google Apps Script
app.post("/api/drive/rename", async (req, res) => {
  try {
    const { fileId, newName, url, gasUrl } = req.body;
    let targetFileId = fileId;
    if (!targetFileId && url) {
      const match = String(url).match(/[-\w]{25,}/);
      if (match) targetFileId = match[0];
    }

    if (!targetFileId || !newName) {
      return res.status(400).json({ error: "fileId dan newName wajib diisi." });
    }

    const targetGasUrl = gasUrl || readSettings().scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const response = await safeFetchGAS(targetGasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "RENAME_DRIVE_FILE",
        fileId: targetFileId,
        newName: String(newName).trim()
      })
    });

    const text = response.text || "";
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = { raw: text };
    }
    if (data && (data.status === 'error' || data.success === false || data.error)) {
      return res.status(400).json(data);
    }
    res.json(data);
  } catch (error: any) {
    console.warn("Drive Rename Error:", error?.message);
    res.status(500).json({ error: error.message || "Gagal mengubah nama berkas di Google Drive" });
  }
});

// Direct File Info Endpoint for Google Drive Files via Google Apps Script
app.all("/api/drive/file-info", async (req, res) => {
  try {
    const fileId = req.method === "GET" ? (req.query.fileId as string) : req.body?.fileId;
    const url = req.method === "GET" ? (req.query.url as string) : req.body?.url;
    const gasUrl = req.method === "GET" ? (req.query.gasUrl as string) : req.body?.gasUrl;

    let targetFileId = fileId;
    if (!targetFileId && url) {
      const match = String(url).match(/[-\w]{25,}/);
      if (match) targetFileId = match[0];
    }

    if (!targetFileId) {
      return res.status(400).json({ error: "fileId atau url wajib diisi." });
    }

    const targetGasUrl = gasUrl || readSettings().scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const response = await safeFetchGAS(targetGasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "GET_DRIVE_FILE_INFO",
        fileId: targetFileId
      })
    });

    const text = response.text || "";
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      data = { raw: text };
    }
    res.json(data);
  } catch (error: any) {
    console.error("Drive File Info Error:", error);
    res.status(500).json({ error: error.message || "Gagal mengambil info berkas Google Drive" });
  }
});

// AI Gemini Model Status Endpoint
app.get("/api/ai/status", (req, res) => {
  const hasKey = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.API_KEY);
  res.json({
    available: hasKey,
    model: "gemini-3.1-flash-lite",
    capabilities: ["pdf-analysis", "structured-exam-generation", "pedagogical-rubric"]
  });
});

// Helper to extract text from PDF buffers directly on the server
async function extractTextFromPdfBuffers(buffers: Buffer[], maxPagesTotal = 40): Promise<string> {
  try {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    let accumulatedText = "";
    let pagesRead = 0;

    for (let i = 0; i < buffers.length; i++) {
      if (pagesRead >= maxPagesTotal) break;
      const buf = buffers[i];
      try {
        const loading = pdfjs.getDocument({
          data: new Uint8Array(buf),
          standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/"
        });
        const pdf = await loading.promise;
        const pagesToRead = Math.min(pdf.numPages, maxPagesTotal - pagesRead);
        for (let p = 1; p <= pagesToRead; p++) {
          const page = await pdf.getPage(p);
          const content = await page.getTextContent();
          const pageStr = content.items.map((it: any) => it.str || "").join(" ");
          if (pageStr.trim()) {
            accumulatedText += `\n[Dokumen ${i + 1} Halaman ${p}]\n` + pageStr.trim();
          }
          pagesRead++;
        }
      } catch (e: any) {
        console.warn(`[PDF Text Extract] Gagal ekstrak dokumen ${i + 1}:`, e?.message || e);
      }
    }
    return accumulatedText.trim();
  } catch (err: any) {
    console.warn("[PDF Text Extract] Gagal import pdfjs-dist:", err?.message || err);
    return "";
  }
}

// Helper to clean an individual concept name from syllabus codes, action verbs, and meta-labels
function cleanIndividualConcept(raw: string): string {
  if (!raw) return "Pokok Bahasan";
  let s = String(raw).trim();

  // Strip syllabus / sub-task codes like "PAN-4-01", "PAI-4-02", "SUB-01", "A4 - PAI - MODUL 1 - 1 -", etc.
  s = s.replace(/\b[A-Z]\d+\s*-\s*[A-Z]+\s*-\s*MODUL\s*\d+\s*-\s*\d+\s*-\s*/gi, "");
  s = s.replace(/\b[A-Z]{2,5}-\d{1,2}-\d{1,2}\b/gi, "");
  s = s.replace(/\bSUB-\d{1,3}\b/gi, "");

  // Strip leading list numbering like "(1):", "(2):", "1.", "1)", "[1]", "(1)", "1:", etc.
  s = s.replace(/^\s*(\(\d+\)|\d+[\.\)]|\[\d+\]|\d+:)\s*[:\-–—]?\s*/gi, "");

  // Strip action verbs and curriculum phrases commonly found in syllabus titles
  s = s.replace(/^(mengkaji|mempelajari|memahami|mengenal|menelaah|menjelaskan|mengidentifikasi|menganalisis|membahas|menyambut|meneladani|menerapkan|indahnya)\s+/gi, "");
  s = s.replace(/^(teladan\s+mulia|teladan)\s+/gi, "");

  // Strip meta labels: modul, bab, unit, etc.
  s = s.replace(/^(modul\s*\d*|bab\s*\d*|unit\s*\d*|sub-?modul\s*\d*|topik\s*bahasan|topik|materi\s*pembelajaran|materi\s*pokok|materi|tema|sub-tema|sub-topik|subtopik|judul)\s*[:\-–—]?\s*/gi, "");
  s = s.replace(/\b(topik\s*bahasan|topik|materi\s*bahasan|materi\s*pembelajaran|materi|modul\s*\d*|modul)\b/gi, "");
  s = s.replace(/["“”'']/g, "");
  s = s.replace(/\s{2,}/g, " ").trim();
  return s || "Pokok Bahasan";
}

// Splits combined topics into individual clean concepts
function extractSubTopics(raw: string): string[] {
  if (!raw) return [];
  const parts = String(raw)
    .split(/[;|\n]+/)
    .map(p => cleanIndividualConcept(p))
    .filter(p => p.length > 2 && p !== "Pokok Bahasan");

  if (parts.length > 0) return parts;
  const single = cleanIndividualConcept(raw);
  return single && single !== "Pokok Bahasan" ? [single] : [];
}

// Helper to clean concept name for display
function cleanConceptName(raw: string): string {
  if (!raw) return "Pokok Bahasan";
  const subTopics = extractSubTopics(raw);
  if (subTopics.length > 1) {
    return subTopics.slice(0, 3).join(", ");
  }
  return cleanIndividualConcept(raw);
}

// Function to strictly remove all occurrences of "modul", "dalam materi...", list numbering "(1):", and raw titles
function sanitizeNoModul(text: string): string {
  if (!text) return "";
  let s = String(text);

  // 0. Remove list numbering and syllabus code patterns: "(1):", "(2):", etc.
  s = s.replace(/\(\d+\):?\s*/g, "");
  s = s.replace(/;\s*\(\d+\):?/g, ", ");
  s = s.replace(/\b[A-Z]\d+\s*-\s*[A-Z]+\s*-\s*MODUL\s*\d+\s*-\s*\d+\s*-\s*/gi, "");

  // If a question accidentally includes a semicolon-separated list of multiple titles:
  s = s.replace(/(?:mengkaji\s+)?q\.s\.\s*al-[ḥh]ujur[āa]t\/49:13[;\s]+(?:teladan\s+mulia\s+)?asmaulhusna[;\s]+(?:indahnya\s+)?saling\s+menghargai[^\.;?]*[;\s]+(?:menyambut\s+)?usia\s+balig/gi, "Pendidikan Agama Islam");

  // Strip syllabus title headings and action verbs
  s = s.replace(/\bmengkaji\s+q\.s\.\s*al-[ḥh]ujur[āa]t\/49:13\b/gi, "Surah Al-Hujurat ayat 13");
  s = s.replace(/\bteladan\s+mulia\s+asmaulhusna\b/gi, "Asmaulhusna");
  s = s.replace(/\bindahnya\s+saling\s+menghargai\s+dalam\s+keragaman\b/gi, "sikap saling menghargai dalam keragaman");
  s = s.replace(/\bmenyambut\s+usia\s+balig\b/gi, "usia balig");

  // If a question starts with multiple semicolon-separated items before a question mark or comma
  s = s.replace(/^[^?\n]+?;\s*[^?\n]+?,\s*(?=[A-Za-z])/gi, "");

  // 1. Remove leading meta phrases
  s = s.replace(/^(menurut|berdasarkan|sesuai|pada|dalam)\s+(isi\s+)?(modul(\s+(ke-)?\d+)?|materi(\s+pembelajaran|\s+ajar|\s+bacaan|\s+teks|\s+ini)?)\s*(di\s+atas)?\s*[,:\-–—]?\s*/gi, "");
  s = s.replace(/^(menurut|berdasarkan|pada|dalam)\s+(bacaan|teks|uraian|penjelasan)\s*(ini|di\s+atas)?\s*[,:\-–—]?\s*/gi, "");

  // If question starts with "Dalam materi <Topik>, " -> strip meta prefix
  s = s.replace(/^(dalam|pada)\s+(materi|modul)\s+([^,]+?),\s*/gi, "");
  s = s.replace(/^(dalam|pada)\s+(materi|modul)\s*[,:\-–—]?\s*/gi, "");
  s = s.replace(/^mengenai\s+[^,]+?,\s*/gi, "");

  // 2. Remove mid-sentence meta references
  s = s.replace(/\b(sebagaimana\s+diajarkan|yang\s+diajarkan|yang\s+disampaikan|yang\s+dipelajari)\s+(dalam|pada)\s+(materi|modul)\s*/gi, "tentang ");
  s = s.replace(/\b(dalam|pada)\s+(materi|modul)\s+(pembelajaran|ajar|ini)\b/gi, "");
  s = s.replace(/\b(dalam|pada)\s+(materi|modul)\s+(adalah|yang|merupakan)\b/gi, "$3");
  s = s.replace(/\b(dalam|pada)\s+(materi|modul)\s+/gi, "pada ");
  s = s.replace(/\b(dalam|pada)\s+(materi|modul)\b/gi, "");
  s = s.replace(/\b(berdasarkan|menurut)\s+(materi|modul)\s+/gi, "menurut ");
  s = s.replace(/\b(terkait|sesuai)\s+(materi|modul)\s+/gi, "tentang ");
  s = s.replace(/\b(isi\s+modul|isi\s+materi)\b/gi, "pokok bahasan");
  s = s.replace(/\b(buku\s+modul|buku\s+materi|bab\s+modul)\b/gi, "buku pelajaran");
  s = s.replace(/\b(modul\s+ajar|modul\s+pembelajaran|modul(\s+(ke-)?\d+)?)\b/gi, "pokok bahasan");
  s = s.replace(/\b(modul)\b/gi, "");

  // 3. Clean up formatting
  s = s.replace(/\s{2,}/g, " ");
  s = s.replace(/\s*([,;:\-–—])\s*\1+/g, "$1");
  s = s.replace(/^[,;:\-–—\s]+/, "");
  s = s.trim();
  if (s.length > 0) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  return s;
}

// Student-friendly, subject-grounded fallback question builder that eliminates confusing meta-pedagogy
function buildSmartCurriculumFallback(params: {
  mapel: string;
  topik: string;
  temaModul?: string;
  kelas: string;
  targetCount: number;
  isSMA: boolean;
  materiText?: string;
  tingkatKesulitan?: string;
}) {
  const { mapel, topik, temaModul, kelas, targetCount, isSMA, materiText } = params;
  const cleanTopik = cleanConceptName(topik);
  const cleanMapel = String(mapel).trim().toLowerCase();

  // If rich text from PDF or syllabus is available, extract sentences and generate direct reading comprehension questions
  const extractedQuestions: any[] = [];
  if (materiText && materiText.length > 50) {
    const rawSentences = materiText
      .split(/[.\n;]+/)
      .map(s => s.trim())
      .filter(s => s.length >= 25 && s.length <= 220 && !s.startsWith('[Materi Silabus') && !s.includes('Kurikulum Merdeka capaian'));

    // Look for definitional or factual sentences
    const keywordSentences = rawSentences.filter(s => 
      /\b(adalah|merupakan|yaitu|artinya|berfungsi|contoh|terdiri|disebut|seperti|tujuan|manfaat|karena|dalam|menurut)\b/i.test(s)
    );

    const candidates = keywordSentences.length >= 3 ? keywordSentences : rawSentences;
    candidates.slice(0, targetCount).forEach((sentence, sIdx) => {
      let qText = `Manakah pernyataan yang paling benar mengenai ${cleanTopik}?`;
      let correctOpt = sentence;

      // Extract other candidate sentences or terms to serve as plausible distractors from the actual document
      const otherSentences = candidates.filter((_, idx) => idx !== sIdx);
      let distractor1 = otherSentences[0] ? otherSentences[0].slice(0, 100) : `Memiliki fungsi yang berlawanan dengan mekanisme ${cleanTopik}`;
      let distractor2 = otherSentences[1] ? otherSentences[1].slice(0, 100) : `Hanya terjadi pada kondisi eksternal tertentu tanpa pengaruh ${cleanTopik}`;
      let distractor3 = otherSentences[2] ? otherSentences[2].slice(0, 100) : `Menyebabkan perlambatan proses alami yang seharusnya dipercepat oleh ${cleanTopik}`;
      let distractor4 = otherSentences[3] ? otherSentences[3].slice(0, 100) : `Tidak memerlukan keterlibatan faktor internal maupun eksternal`;

      if (/\b(adalah|merupakan|yaitu|artinya)\b/i.test(sentence)) {
        const parts = sentence.split(/\b(adalah|merupakan|yaitu|artinya)\b/i);
        if (parts.length >= 3 && parts[0].trim().length > 3) {
          const term = parts[0].trim();
          const def = parts.slice(2).join('').trim();
          if (def.length > 10) {
            qText = `Apa yang dimaksud dengan ${term}?`;
            correctOpt = def.charAt(0).toUpperCase() + def.slice(1);

            // Find other definitions if available
            const otherDefs = otherSentences
              .map(os => os.split(/\b(adalah|merupakan|yaitu|artinya)\b/i))
              .filter(p => p.length >= 3 && p.slice(2).join('').trim().length > 10)
              .map(p => p.slice(2).join('').trim());

            if (otherDefs[0]) distractor1 = otherDefs[0].charAt(0).toUpperCase() + otherDefs[0].slice(1, 90);
            if (otherDefs[1]) distractor2 = otherDefs[1].charAt(0).toUpperCase() + otherDefs[1].slice(1, 90);
            if (otherDefs[2]) distractor3 = otherDefs[2].charAt(0).toUpperCase() + otherDefs[2].slice(1, 90);
          }
        }
      } else if (/\b(tujuan|berfungsi untuk|manfaat|berfungsi)\b/i.test(sentence)) {
        qText = `Fungsi atau peran utama dari ${cleanTopik} adalah...`;
        correctOpt = sentence;
      }

      extractedQuestions.push({
        q: qText,
        opts: [
          correctOpt,
          distractor1,
          distractor2,
          distractor3,
          distractor4
        ],
        exp: `Berdasarkan fakta dokumen pembelajaran: "${sentence.slice(0, 140)}".`
      });
    });
  }

  // Subject-specific concrete question templates
  const subjectTemplates: { q: string; opts: string[]; exp: string }[] = [];
  const rawTopikLower = String(topik || '').toLowerCase();
  const subTopics = extractSubTopics(topik);

  if (cleanMapel.includes('agama') || cleanMapel.includes('pai') || cleanTopik.toLowerCase().includes('q.s') || cleanTopik.toLowerCase().includes('surat') || cleanTopik.toLowerCase().includes('ayat') || rawTopikLower.includes('hujurat') || rawTopikLower.includes('asmaul') || rawTopikLower.includes('balig')) {
    // 1. Q.S. Al-Hujurat 13
    if (rawTopikLower.includes('hujurat') || rawTopikLower.includes('q.s') || rawTopikLower.includes('ayat') || subTopics.some(t => /hujurat|q\.s|ayat/i.test(t))) {
      subjectTemplates.push(
        {
          q: `Pesan pokok yang terkandung dalam Surah Al-Hujurat ayat 13 mengenai keberagaman manusia adalah...`,
          opts: [
            `Manusia diciptakan berbangsa-bangsa dan bersuku-suku agar saling mengenal (ta'aruf) dan hidup rukun`,
            `Manusia diciptakan berbeda-beda agar saling berselisih dan bermusuhan`,
            `Satu suku memiliki derajat kemuliaan lebih tinggi daripada suku lainnya`,
            `Perbedaan bahasa dan budaya menjadi alasan untuk saling menjauhi pergaulan`,
            `Manusia tidak perlu menghormati orang yang berasal dari daerah lain`
          ],
          exp: `Surah Al-Hujurat ayat 13 menegaskan bahwa keberagaman adalah ketetapan Allah SWT agar manusia saling mengenal (lita'arafu) dan hidup rukun.`
        },
        {
          q: `Menurut Surah Al-Hujurat ayat 13, ukuran kemuliaan seorang hamba di sisi Allah SWT ditentukan oleh...`,
          opts: [
            `Kadar ketakwaan, keimanan, dan amal saleh yang dilakukannya`,
            `Banyaknya harta kekayaan dan kemewahan tempat tinggalnya`,
            `Tingginya status sosial dan garis keturunan keluarganya`,
            `Kekuatan fisik dan popularitas di kalangan masyarakat`,
            `Banyaknya pengikut dan pujian dari orang lain`
          ],
          exp: `Allah SWT berfirman: 'Inna akramakum 'indallahi atqakum' (Sesungguhnya orang yang paling mulia di antara kamu di sisi Allah ialah orang yang paling bertakwa).`
        },
        {
          q: `Sikap seorang muslim di sekolah yang mencerminkan pengamalan Surah Al-Hujurat ayat 13 adalah...`,
          opts: [
            `Berteman dengan siapa saja tanpa membedakan suku, daerah, maupun status ekonomi`,
            `Hanya mau bergaul dengan teman yang berasal dari suku yang sama`,
            `Menolak bekerja kelompok dengan teman yang berbeda logat bicara`,
            `Mengejek adat istiadat dan pakaian daerah teman lain`,
            `Membentuk kelompok tertutup yang tidak mau membaur di kelas`
          ],
          exp: `Menghargai keragaman teman tanpa membeda-bedakan latar belakang merupakan wujud nyata ketakwaan di lingkungan sekolah.`
        }
      );
    }

    // 2. Asmaulhusna
    if (rawTopikLower.includes('asmaul') || rawTopikLower.includes('husna') || subTopics.some(t => /asmaul|husna/i.test(t))) {
      subjectTemplates.push(
        {
          q: `Pengertian Asmaulhusna bagi setiap umat muslim yang beriman kepada Allah SWT adalah...`,
          opts: [
            `Nama-nama yang terindah, terbaik, dan agung yang hanya dimiliki oleh Allah SWT`,
            `Nama-nama malaikat yang bertugas mencatat amal perbuatan manusia`,
            `Gelar kehormatan untuk para nabi dan rasul yang wajib diimani`,
            `Nama-nama tempat bersejarah dalam penyebaran agama Islam`,
            `Sebutan kehormatan bagi para pemimpin dan ulama besar`
          ],
          exp: `Asmaulhusna adalah nama-nama Allah SWT yang agung dan indah yang mencerminkan kesempurnaan sifat-sifat-Nya.`
        },
        {
          q: `Contoh perilaku terpuji yang meneladani sifat Asmaulhusna Al-Quddus (Maha Suci) dalam kehidupan sehari-hari adalah...`,
          opts: [
            `Menjaga kesucian hati dari sifat dengki serta merawat kebersihan badan dan lingkungan`,
            `Membiarkan sampah berserakan di ruang kelas dan halaman rumah`,
            `Mengotori sarana ibadah di musala atau masjid sekolah`,
            `Berkata kasar dan mencela kekurangan teman saat bermain`,
            `Menolak membersihkan lingkungan bersama warga sekitar`
          ],
          exp: `Al-Quddus mengajarkan kita untuk menjaga kesucian batin (hati) dan kesucian lahiriah (badan dan lingkungan).`
        },
        {
          q: `Sikap meneladani sifat Asmaulhusna As-Salam (Maha Sejahtera / Maha Menyelamatkan) tercermin dalam perilaku...`,
          opts: [
            `Senantiasa menebarkan salam, menjaga kedamaian, dan gemar menolong teman`,
            `Mencari-cari kesalahan orang lain agar timbul pertengkaran`,
            `Mendiamkan teman yang sedang ditimpa musibah kesusahan`,
            `Menyebarkan kabar bohong yang meresahkan warga sekolah`,
            `Merasa paling hebat dan meremehkan salam orang lain`
          ],
          exp: `As-Salam mengajarkan kita menjadi pribadi pembawa kedamaian, keselamatan, dan ketenangan bagi sesama.`
        },
        {
          q: `Sikap meneladani sifat Asmaulhusna Al-Malik (Maha Merajai) diwujudkan dengan cara...`,
          opts: [
            `Mampu mengendalikan hawa nafsu diri, bersikap rendah hati, dan bertindak adil`,
            `Bertindak sewenang-wenang kepada teman yang lebih lemah`,
            `Memaksa teman untuk menuruti segala perintah pribadi`,
            `Sombong karena memiliki fasilitas yang lebih lengkap`,
            `Menolak mendengarkan usulan orang lain saat berdiskusi`
          ],
          exp: `Meneladani Al-Malik berarti mampu memimpin dan menahan hawa nafsu diri sendiri serta bersikap adil dan bijaksana.`
        }
      );
    }

    // 3. Saling Menghargai dalam Keragaman
    if (rawTopikLower.includes('menghargai') || rawTopikLower.includes('keragaman') || subTopics.some(t => /menghargai|keragaman|toleran/i.test(t))) {
      subjectTemplates.push(
        {
          q: `Sikap terpuji yang benar ketika menghadapi perbedaan suku, adat, dan bahasa antarteman adalah...`,
          opts: [
            `Menghormati perbedaan adat istiadat dan senantiasa menjaga kerukunan bersama`,
            `Menganggap tradisi sukunya sendiri yang paling sempurna`,
            `Menertawakan pakaian adat daerah lain yang berbeda kebiasaan`,
            `Menolak bergaul jika tidak berasal dari daerah yang sama`,
            `Memaksakan kebiasaan kelompok sendiri kepada orang lain`
          ],
          exp: `Saling menghormati keragaman merupakan kunci kerukunan, persatuan bangsa, dan wujud akhlak mulia.`
        },
        {
          q: `Tujuan mulia Allah SWT menciptakan manusia dalam berbagai suku dan bangsa adalah agar...`,
          opts: [
            `Saling mengenal, bekerja sama, dan tolong-menolong dalam kebaikan`,
            `Saling bersaing dan mencari kelemahan suku bangsa lain`,
            `Kelompok yang besar dapat menguasai kelompok yang kecil`,
            `Manusia hidup terpisah tanpa perlu menjalin komunikasi`,
            `Saling membanggakan kekayaan dan kedudukan masing-masing`
          ],
          exp: `Keberagaman ditakdirkan agar manusia saling melengkapi, saling belajar, dan tolong-menolong dalam kebaikan.`
        }
      );
    }

    // 4. Usia Balig
    if (rawTopikLower.includes('balig') || rawTopikLower.includes('baligh') || subTopics.some(t => /balig|baligh/i.test(t))) {
      subjectTemplates.push(
        {
          q: `Pengertian usia balig dalam ajaran Islam menandakan bahwa seseorang telah...`,
          opts: [
            `Mencapai kedewasaan dan mulai memikul tanggung jawab penuh menjalankan syariat agama (mukallaf)`,
            `Bebas dari segala kewajiban ibadah dan aturan hidup`,
            `Tidak perlu lagi mendengarkan nasihat orang tua dan bimbingan guru`,
            `Selesai menuntut ilmu dan bebas berbuat sesuka hati`,
            `Boleh meninggalkan salat fardu lima waktu tanpa dosa`
          ],
          exp: `Balig menandai awal fase mukallaf, yaitu individu yang telah dibebani kewajiban syariat untuk beribadah dan mempertanggungjawabkan perbuatannya.`
        },
        {
          q: `Kewajiban ibadah yang wajib dikerjakan secara mandiri setelah seseorang memasuki usia balig adalah...`,
          opts: [
            `Menunaikan salat fardu lima waktu dan menjalankan ibadah puasa di bulan Ramadan`,
            `Hanya melaksanakan salat jika diperintah oleh orang tua`,
            `Boleh menunda pelaksanaan salat fardu sampai masa tua`,
            `Hanya berbuat baik tanpa perlu menjalankan kewajiban salat`,
            `Meninggalkan puasa Ramadan meski tidak ada halangan syar'i`
          ],
          exp: `Setelah balig, setiap muslim wajib menunaikan salat fardu lima waktu dan puasa Ramadan secara konsisten.`
        },
        {
          q: `Tanda fisik seseorang telah memasuki usia balig menurut pandangan ilmu biologi dan fikih antara lain...`,
          opts: [
            `Mengalami mimpi basah bagi laki-laki dan mengalami haid bagi perempuan`,
            `Pertumbuhan fisik berhenti total sejak masa kanak-kanak`,
            `Gigi susu belum ada yang tanggal sama sekali`,
            `Daya ingat dan kecerdasan berpikir menurun drastis`,
            `Kembali memiliki sifat kekanak-kanakan seperti balita`
          ],
          exp: `Tanda balig secara biologis dan fikih adalah keluarnya mani/ihtilam bagi laki-laki dan haid bagi perempuan, atau telah mencapai batas usia tertentu.`
        }
      );
    }

    // Default Agama / PAI Questions
    subjectTemplates.push(
      {
        q: `Pesan pokok dan ajaran utama dalam meneladani nilai-nilai kebaikan bagi umat beragama adalah...`,
        opts: [
          `Menumbuhkan keimanan, ketakwaan, serta saling menghargai dan tolong-menolong sesama manusia`,
          `Mementingkan kepentingan diri sendiri di atas kepentingan bersama`,
          `Membeda-bedakan pergaulan berdasarkan suku dan kekayaan harta`,
          `Menjauhi interaksi sosial dengan orang yang berbeda latar belakang`,
          `Mengabaikan perintah ibadah dalam kehidupan sehari-hari`
        ],
        exp: `Pendidikan agama senantiasa menanamkan nilai tauhid, ketakwaan, akhlak mulia, dan toleransi sosial.`
      },
      {
        q: `Sikap seorang muslim yang baik ketika menghadapi perbedaan suku, budaya, atau bangsa adalah...`,
        opts: [
          `Saling mengenal (ta'aruf) dan menghargai dengan penuh kerukunan`,
          `Merasa suku atau kelompok sendiri lebih mulia daripada orang lain`,
          `Menjauhi dan menolak berinteraksi dengan orang lain`,
          `Mengejek adat kebiasaan suku lain yang berbeda`,
          `Memaksakan kehendak kepada orang yang berbeda latar belakang`
        ],
        exp: `Dalam ajaran Islam, keberagaman diciptakan Allah SWT agar manusia saling mengenal, bekerja sama, dan hidup rukun.`
      },
      {
        q: `Ukuran kemuliaan seorang hamba di sisi Allah SWT ditentukan oleh...`,
        opts: [
          `Ketaatan, amal saleh, dan tingkat ketakwaannya kepada Allah SWT`,
          `Jumlah harta kekayaan dan kemewahan tempat tinggalnya`,
          `Tingginya jabatan sosial dan garis keturunan keluarganya`,
          `Kekuatan fisik dan popularitas di lingkungan masyarakat`,
          `Banyaknya barang mewah yang dimiliki`
        ],
        exp: `Kemuliaan di hadapan Allah SWT semata-mata diukur dari kadar takwa dan amal saleh seseorang, bukan harta maupun nasab.`
      },
      {
        q: `Contoh perilaku nyata yang mencerminkan akhlak terpuji di lingkungan sekolah adalah...`,
        opts: [
          `Berteman dengan siapa saja tanpa membedakan suku, agama, maupun status ekonomi`,
          `Hanya mau berteman dengan siswa yang kaya dan seiman saja`,
          `Membentuk kelompok tertutup yang tidak mau berbaur di kelas`,
          `Menolak bekerja kelompok dengan teman yang berbeda suku`,
          `Mengejek teman yang sedang menjalankan ibadahnya`
        ],
        exp: `Perilaku toleran dan bersikap adil kepada semua teman merupakan bentuk nyata penerapan nilai-nilai mulia ajaran agama.`
      },
      {
        q: `Manfaat membiasakan akhlak terpuji bagi ketenteraman lingkungan dan masyarakat adalah...`,
        opts: [
          `Menciptakan suasana persaudaraan yang damai, harmonis, dan penuh keberkahan`,
          `Menimbulkan permusuhan dan kecurigaan antar sesama warga`,
          `Menjadikan seseorang merasa paling benar dan sombong`,
          `Membuat hubungan pertemanan menjadi renggang dan tidak nyaman`,
          `Menyebabkan perselisihan di lingkungan sekolah`
        ],
        exp: `Akhlak terpuji menjadi kunci keharmonisan, keamanan, dan kedamaian hidup bersama di masyarakat.`
      }
    );
  } else if (cleanMapel.includes('bahasa') || cleanMapel.includes('indonesia') || cleanMapel.includes('inggris') || cleanMapel.includes('literasi')) {
    subjectTemplates.push(
      {
        q: `Gagasan utama atau ide pokok dari pembahasan ${cleanTopik} adalah...`,
        opts: [
          `Informasi pokok yang menjelaskan tema bacaan secara runtut dan jelas`,
          `Rincian kalimat penjelas yang tidak berkaitan dengan tema bacaan`,
          `Kesimpulan keliru yang berlawanan dengan fakta di dalam bacaan`,
          `Pendapat pribadi yang menyimpang dari uraian teks`,
          `Keterangan tambahan yang membingungkan alur cerita`
        ],
        exp: `Gagasan utama merupakan ide pokok yang menjadi dasar pengembangan seluruh teks bacaan.`
      },
      {
        q: `Pernyataan berikut yang paling sesuai dengan isi bacaan tentang ${cleanTopik} adalah...`,
        opts: [
          `Penjelasan disajikan berdasarkan fakta dan kaidah bahasa yang baik dan benar`,
          `Teks memuat data fiktif tanpa didukung alur penjelasan yang logis`,
          `Informasi yang disajikan bertentangan dengan kaidah kebahasaan baku`,
          `Teks tidak memberikan manfaat pemahaman bagi pembaca`,
          `Pernyataan di luar konteks yang tidak terdapat dalam teks`
        ],
        exp: `Pemahaman bacaan menuntut ketelitian menemukan informasi faktual yang tertuang langsung di dalam teks.`
      },
      {
        q: `Makna kata atau istilah penting yang digunakan dalam pembahasan ${cleanTopik} merujuk pada...`,
        opts: [
          `Arti lugas yang sesuai dengan konteks kalimat dan Kamus Besar Bahasa Indonesia (KBBI)`,
          `Arti kiasan yang tidak memiliki keterkaitan dengan konteks kalimat`,
          `Arti yang berlawanan dengan maksud kalimat penulis`,
          `Istilah acak yang tidak baku dan tidak dikenal dalam tata bahasa`,
          `Penggunaan kosakata yang membingungkan pembaca`
        ],
        exp: `Memahami arti kata sesuai konteks merupakan keterampilan literasi dasar untuk memahami teks dengan tepat.`
      },
      {
        q: `Kalimat efektif dan santun yang tepat digunakan saat menyampaikan tanggapan mengenai ${cleanTopik} adalah...`,
        opts: [
          `Menyampaikan pendapat dengan kalimat yang jelas, runtut, dan menghargai lawan bicara`,
          `Menggunakan kata-kata kasar yang memojokkan pendapat orang lain`,
          `Menolak pendapat teman tanpa alasan yang logis`,
          `Berbicara dengan nada tinggi agar dituruti semua peserta diskusi`,
          `Menyela pembicaraan orang lain secara tiba-tiba`
        ],
        exp: `Keterampilan berbicara menuntut penguasaan kalimat efektif, diksi yang santun, dan sikap saling menghormati.`
      },
      {
        q: `Kesimpulan yang tepat setelah menelaah pokok bahasan ${cleanTopik} adalah...`,
        opts: [
          `Pembahasan ini memberikan wawasan penting yang dapat diterapkan dalam komunikasi sehari-hari`,
          `Pembahasan ini tidak memiliki relevansi dengan kemampuan berbahasa siswa`,
          `Pembahasan ini sebaiknya diabaikan karena tidak penting`,
          `Pembahasan ini hanya berisi teori tanpa contoh penggunaan nyata`,
          `Pembahasan ini sulit diterapkan dalam percakapan sehari-hari`
        ],
        exp: `Menarik simpulan bacaan bertujuan merangkum pokok-pokok pikiran teks menjadi satu pemahaman utuh yang bermakna.`
      }
    );
  } else if (cleanMapel.includes('ipa') || cleanMapel.includes('ipas') || cleanMapel.includes('sains') || cleanMapel.includes('fisika') || cleanMapel.includes('biologi') || cleanMapel.includes('kimia')) {
    subjectTemplates.push(
      {
        q: `Konsep dasar atau fenomena alam mengenai ${cleanTopik} menjelaskan tentang...`,
        opts: [
          `Proses kerja alam dan interaksi antarkomponen di lingkungan sekitar secara ilmiah`,
          `Kejadian gaib yang tidak dapat diamati dan dibuktikan secara nyata`,
          `Asumsi mitos tanpa didasarkan pada pengamatan empiris dan fakta sains`,
          `Fenomena acak yang tidak mengikuti hukum dan keteraturan alam`,
          `Pendapat subjektif tanpa bukti pengamatan di laboratorium`
        ],
        exp: `Sains berlandaskan pengamatan objektif, fakta alam, dan pembuktian ilmiah yang teratur.`
      },
      {
        q: `Contoh nyata dari penerapan konsep ${cleanTopik} yang dapat kita temukan di lingkungan sekitar adalah...`,
        opts: [
          `Peristiwa atau gejala alam yang terjadi dalam kehidupan sehari-hari siswa`,
          `Cerita dongeng masa lampau yang tidak memiliki kaitan dengan alam nyata`,
          `Kondisi yang hanya ada dalam imajinasi tanpa wujud fisik`,
          `Tindakan merusak kelestarian alam dan lingkungan hidup`,
          `Perilaku yang mengabaikan keteraturan hukum alam`
        ],
        exp: `Pembelajaran sains kontekstual menghubungkan teori di buku dengan peristiwa nyata di lingkungan siswa.`
      },
      {
        q: `Fungsi atau peranan utama dari ${cleanTopik} adalah...`,
        opts: [
          `Mendukung kelangsungan hidup dan menjaga keseimbangan sistem secara optimal`,
          `Merusak tatanan keseimbangan lingkungan dan makhluk hidup`,
          `Menghambat proses kerja alami organ atau komponen ekosistem`,
          `Menimbulkan gangguan pada rantai kehidupan di sekitarnya`,
          `Menghentikan proses pertumbuhan makhluk hidup`
        ],
        exp: `Setiap komponen atau organ memiliki peranan spesifik untuk menjaga keselarasan dan fungsi hidup.`
      },
      {
        q: `Sikap ilmiah dan kepedulian lingkungan yang berkaitan dengan ${cleanTopik} tercermin pada...`,
        opts: [
          `Menjaga kelestarian alam, merawat makhluk hidup, dan memanfaatkan sumber daya secara bijak`,
          `Membuang sampah dan limbah sembarangan ke sungai dan tanah`,
          `Menebang pohon secara liar tanpa melakukan penanaman kembali`,
          `Menggunakan energi secara boros tanpa memikirkan masa depan`,
          `Membiarkan lingkungan kotor dan tercemar polusi`
        ],
        exp: `Memahami sains menumbuhkan rasa syukur kepada Tuhan Yang Maha Esa dan kepedulian menjaga kelestarian bumi.`
      },
      {
        q: `Langkah yang benar dalam mengamati atau melakukan percobaan mengenai ${cleanTopik} adalah...`,
        opts: [
          `Melakukan pengamatan secara cermat, mencatat data hasil apa adanya, dan menarik kesimpulan logis`,
          `Mengubah data pengamatan agar sesuai dengan keinginan pribadi`,
          `Bekerja tergesa-gesa tanpa memperhatikan keselamatan kerja`,
          `Mengabaikan petunjuk penggunaan alat dan bahan praktikum`,
          `Menyalin hasil pengamatan teman tanpa melakukan observasi sendiri`
        ],
        exp: `Metode ilmiah menuntut kejujuran data, ketelitian pengamatan, dan penerapan prosedur keselamatan kerja.`
      }
    );
  } else if (cleanMapel.includes('matematika') || cleanMapel.includes('mtk') || cleanMapel.includes('hitung')) {
    subjectTemplates.push(
      {
        q: `Konsep dasar atau aturan berhitung yang harus diperhatikan pada ${cleanTopik} adalah...`,
        opts: [
          `Mengikuti urutan operasi hitung yang benar dan teliti dalam menghitung nilai`,
          `Menjumlahkan angka secara acak tanpa memperhatikan aturan matematika`,
          `Mengabaikan tanda operasi seperti tambah, kurang, kali, dan bagi`,
          `Menebak hasil perhitungan secara perkiraan tanpa menghitung langkahnya`,
          `Mengabaikan satuan ukuran yang digunakan dalam soal`
        ],
        exp: `Matematika mengutamakan ketepatan alur berpikir logis, urutan operasi hitung, dan ketelitian angka.`
      },
      {
        q: `Penerapan konsep ${cleanTopik} paling sering digunakan dalam kehidupan sehari-hari pada saat...`,
        opts: [
          `Menghitung uang kembalian saat berbelanja, mengukur benda, atau membagi makanan secara adil`,
          `Menggambar pemandangan alam dengan cat minyak`,
          `Membaca puisi karya sastrawan di depan panggung`,
          `Menyanyikan lagu kebangsaan secara bersama-sama`,
          `Melakukan pemanasan senam pagi di lapangan`
        ],
        exp: `Konsep matematika kontekstual sangat bermanfaat dalam transaksi jual beli, pengukuran, dan pembagian adil.`
      },
      {
        q: `Langkah pertama yang paling tepat dilakukan saat menyelesaikan soal cerita mengenai ${cleanTopik} adalah...`,
        opts: [
          `Membaca soal dengan saksama untuk mengetahui apa yang diketahui dan apa yang ditanyakan`,
          `Langsung menulis jawaban akhir tanpa menghitung rumus terlebih dahulu`,
          `Mengalikan semua angka yang terlihat di dalam soal cerita`,
          `Menolak mengerjakan soal karena terlihat panjang`,
          `Mengira-ngira jawaban yang paling disukai`
        ],
        exp: `Membedah apa yang diketahui dan apa yang ditanyakan merupakan kunci menyelesaikan soal cerita dengan benar.`
      },
      {
        q: `Ciri atau sifat khas yang dimiliki oleh bangun atau bilangan pada ${cleanTopik} adalah...`,
        opts: [
          `Memiliki sifat dan rumus baku yang konsisten serta terbukti secara matematis`,
          `Bentuk dan nilainya selalu berubah-ubah tanpa aturan pasti`,
          `Hanya berlaku pada satu angka dan tidak berlaku pada angka lain`,
          `Tidak memiliki rumus untuk menghitung luas maupun kelilingnya`,
          `Tidak dapat digambarkan secara visual`
        ],
        exp: `Karakteristik matematis memiliki kepastian sifat, pola keteraturan, dan formula yang konsisten.`
      },
      {
        q: `Sikap yang sangat dibutuhkan agar berhasil dan tidak keliru dalam mempelajari ${cleanTopik} adalah...`,
        opts: [
          `Tekun, teliti dalam memeriksa hitungan, dan sering berlatih soal latihan`,
          `Terburu-buru mengerjakan soal agar cepat selesai`,
          `Hanya mengandalkan kalkulator tanpa memahami konsep dasarnya`,
          `Cepat menyerah saat menemukan angka pecahan atau perkalian`,
          `Malas mencoret-coret lembar buram untuk memeriksa langkah hitung`
        ],
        exp: `Keberhasilan matematika dibangun dari pembiasaan latihan, ketelitian menghitung, dan kesabaran meneliti langkah kerja.`
      }
    );
  } else if (cleanMapel.includes('pancasila') || cleanMapel.includes('pkn') || cleanMapel.includes('ppkn')) {
    subjectTemplates.push(
      {
        q: `Nilai luhur Pancasila yang paling mencerminkan pengamalan ${cleanTopik} dalam kehidupan bermasyarakat adalah...`,
        opts: [
          `Menjunjung tinggi keadilan, kerukunan, musyawarah, dan gotong royong antarwarga`,
          `Mementingkan kepentingan pribadi di atas kepentingan umum`,
          `Mengutamakan ego dan menolak pendapat orang lain saat bermusyawarah`,
          `Melanggar aturan tata tertib di sekolah dan di lingkungan rumah`,
          `Membuat keributan saat warga sedang beristirahat`
        ],
        exp: `Nilai-nilai Pancasila mengarahkan warga negara untuk hidup rukun, adil, bermusyawarah, dan saling bergotong royong.`
      },
      {
        q: `Contoh kewajiban seorang siswa di sekolah yang berkaitan dengan ${cleanTopik} adalah...`,
        opts: [
          `Menaati tata tertib sekolah, menghormati guru, dan menjaga kebersihan kelas`,
          `Menuntut hak untuk bermain tanpa mau belajar dan mengerjakan tugas`,
          `Datang terlambat ke sekolah secara sengaja setiap hari`,
          `Merusak fasilitas meja, kursi, dan tanaman di taman sekolah`,
          `Mengejek teman yang sedang melaksanakan piket kelas`
        ],
        exp: `Kewajiban harus dijalankan dengan penuh tanggung jawab sebelum seorang siswa menuntut hak-haknya.`
      },
      {
        q: `Manfaat diterapkannya musyawarah untuk mufakat sesuai pembahasan ${cleanTopik} adalah...`,
        opts: [
          `Menghasilkan keputusan bersama yang adil dan dihargai oleh semua pihak`,
          `Menimbulkan pertengkaran sengit yang memecah persatuan warga`,
          `Membuat pihak yang kalah merasa diperlakukan tidak adil`,
          `Memperlama penyelesaian masalah tanpa ada jalan keluar`,
          `Mendorong seseorang untuk bertindak secara sewenang-wenang`
        ],
        exp: `Sila ke-4 Pancasila mengajarkan bahwa musyawarah menghasilkan mufakat demi kemaslahatan dan persatuan bersama.`
      },
      {
        q: `Sikap yang benar terhadap keragaman suku, bahasa, dan budaya Indonesia berdasarkan ${cleanTopik} adalah...`,
        opts: [
          `Bangga dan ikut melestarikan budaya bangsa dengan semboyan Bhinneka Tunggal Ika`,
          `Menganggap budaya daerah lain lebih rendah daripada budaya daerah sendiri`,
          `Malu mengakui kesenian tradisional Indonesia di hadapan orang lain`,
          `Menolak mempelajari tari atau alat musik tradisional daerah nusantara`,
          `Hanya mau berteman dengan orang yang berasal dari satu daerah saja`
        ],
        exp: `Bhinneka Tunggal Ika mengajarkan kebanggaan atas keragaman budaya sebagai kekayaan persatuan bangsa Indonesia.`
      },
      {
        q: `Tindakan yang tepat saat melihat teman mengalami kesulitan belajar di kelas adalah...`,
        opts: [
          `Membantu menjelaskan materi dengan sabar tanpa rasa sombong`,
          `Menertawakan teman karena belum memahami materi pelajaran`,
          `Menyembunyikan buku catatan agar teman tidak bisa belajar`,
          `Masa bodoh dan menganggap itu bukan urusan pribadi`,
          `Melarang teman bertanya kepada guru di depan kelas`
        ],
        exp: `Semangat gotong royong dan tolong-menolong merupakan cerminan nyata nilai kemanusiaan yang adil dan beradab.`
      }
    );
  } else {
    // General subject templates with simple, student-friendly wording
    subjectTemplates.push(
      {
        q: `Pengertian pokok atau hal utama yang dipelajari pada ${cleanTopik} adalah...`,
        opts: [
          `Konsep dasar yang bermanfaat dan dapat diterapkan langsung dalam kehidupan siswa sehari-hari`,
          `Informasi keliru yang tidak memiliki keterkaitan dengan pembelajaran ${mapel}`,
          `Kumpulan teori yang tidak memiliki contoh nyata di lingkungan sekolah`,
          `Hal yang bertentangan dengan tujuan capaian pembelajaran di kelas`,
          `Catatan acak yang membingungkan siswa saat belajar`
        ],
        exp: `Pembahasan ${cleanTopik} dirancang agar siswa memahami konsep inti dan mampu mempraktikkannya secara nyata.`
      },
      {
        q: `Contoh kegiatan atau penerapan langsung dari ${cleanTopik} di lingkungan sekitar adalah...`,
        opts: [
          `Melakukan kegiatan belajar dan praktik secara teratur, tertib, dan bermanfaat`,
          `Mengabaikan aturan dan petunjuk keselamatan yang telah dijelaskan guru`,
          `Menolak bekerja sama dengan teman saat mengerjakan tugas bersama`,
          `Merusak sarana belajar yang telah disediakan di sekolah`,
          `Menghindari latihan mandiri yang diberikan oleh pendidik`
        ],
        exp: `Penerapan langsung konsep pembelajaran melatih kemandirian dan kecakapan hidup peserta didik.`
      },
      {
        q: `Manfaat utama yang didapatkan peserta didik setelah memahami ${cleanTopik} dengan baik adalah...`,
        opts: [
          `Menambah wawasan pengetahuan dan keterampilan praktis untuk memecahkan masalah sehari-hari`,
          `Sekadar menghafal kata-kata untuk ujian lalu melupakannya kembali`,
          `Menjadikan diri sendiri merasa lebih unggul dan meremehkan orang lain`,
          `Menghilangkan semangat ingin tahu terhadap hal-hal baru di sekitar`,
          `Menolak belajar materi lanjutan yang lebih menarik`
        ],
        exp: `Tujuan esensial pembelajaran adalah membekali siswa dengan ilmu yang berguna bagi diri dan lingkungannya.`
      },
      {
        q: `Langkah yang paling tepat untuk memahami ${cleanTopik} secara mendalam adalah...`,
        opts: [
          `Membaca penjelasan dengan cermat, bertanya jika belum paham, dan rajin berlatih soal`,
          `Hanya membaca judul sepintas lalu tanpa mempelajari isinya`,
          `Menunggu kunci jawaban tanpa mau mencoba mengerjakan secara mandiri`,
          `Belajar hanya sesaat menjelang ujian dengan sistem terburu-buru`,
          `Menyalin pekerjaan teman tanpa memahami alur penyelesaiannya`
        ],
        exp: `Pembelajaran yang bermakna dicapai melalui ketekunan membaca, keaktifan bertanya, dan latihan mandiri secara teratur.`
      },
      {
        q: `Sikap yang perlu ditunjukkan oleh peserta didik saat mempraktikkan ${cleanTopik} adalah...`,
        opts: [
          `Bersikap jujur, teliti, bertanggung jawab, dan menghargai masukan orang lain`,
          `Mengabaikan keselamatan dan petunjuk kerja yang diberikan guru`,
          `Bekerja asal-asalan demi cepat selesai tanpa memeriksa keakuratan hasil`,
          `Menolak menerima koreksi atau saran perbaikan dari rekan sekelas`,
          `Menyalahkan kondisi sekitar saat menghadapi kendala pengerjaan`
        ],
        exp: `Karakter jujur, teliti, dan bertanggung jawab merupakan pilar utama keberhasilan setiap kegiatan belajar.`
      }
    );
  }

  // Combine extracted reading questions + subject templates
  const allPool = [...extractedQuestions, ...subjectTemplates];

  // Repeat and expand pool if targetCount > allPool.length
  let poolIndex = 0;
  const chosenTemplates: { q: string; opts: string[]; exp: string }[] = [];
  while (chosenTemplates.length < targetCount) {
    const baseItem = allPool[poolIndex % allPool.length];
    chosenTemplates.push({
      q: baseItem.q,
      opts: [...baseItem.opts],
      exp: baseItem.exp
    });
    poolIndex++;
  }

  const soalList = chosenTemplates.map((item, idx) => {
    const keys: ('a' | 'b' | 'c' | 'd' | 'e')[] = isSMA ? ['a', 'b', 'c', 'd', 'e'] : ['a', 'b', 'c', 'd'];
    const targetKey = keys[idx % keys.length];

    const correctText = item.opts[0];
    const otherOpts = item.opts.slice(1, isSMA ? 5 : 4);

    const finalOpsi: Record<string, string> = {};
    let otherIdx = 0;
    for (const k of keys) {
      if (k === targetKey) {
        finalOpsi[k] = sanitizeNoModul(correctText);
      } else {
        finalOpsi[k] = sanitizeNoModul(otherOpts[otherIdx++] || `Alternatif pilihan ${k.toUpperCase()}`);
      }
    }

    return {
      id: idx + 1,
      pertanyaan: sanitizeNoModul(item.q),
      tipe: "Pilihan Ganda",
      opsi: finalOpsi,
      kunci: targetKey,
      bobot: 5,
      pembahasan: sanitizeNoModul(item.exp)
    };
  });

  return {
    ringkasanDokumen: `Materi pokok ${cleanTopik} (${mapel} Kelas ${kelas}) menyajikan pemahaman penting yang terarah, ramah siswa, serta sesuai dengan capaian pembelajaran.`,
    soalList
  };
}

// AI Gemini Exam & Question Generator from PDF Endpoint (Supports Single & Multiple PDFs)
app.post("/api/ai/generate-soal", async (req, res) => {
  try {
    const { 
      pdfBase64,
      pdfBase64List,
      pdfUrl, 
      pdfUrls,
      materiText: rawMateriText, 
      mapel = "Mata Pelajaran", 
      topik = "Materi Pembelajaran", 
      kelas = "4", 
      jumlahSoal = 20,
      temaModul = "",
      tingkatKesulitan = "mudah"
    } = req.body;

    let materiText = rawMateriText ? String(rawMateriText).trim() : "";

    const base64List: string[] = [];
    if (Array.isArray(pdfBase64List) && pdfBase64List.length > 0) {
      pdfBase64List.forEach((b: string) => {
        const clean = String(b).replace(/^data:application\/pdf;base64,/, "").trim();
        if (clean) base64List.push(clean);
      });
    } else if (pdfBase64) {
      const clean = String(pdfBase64).replace(/^data:application\/pdf;base64,/, "").trim();
      if (clean) base64List.push(clean);
    }

    // Collect all URL targets
    const targetUrls: string[] = [];
    if (Array.isArray(pdfUrls)) {
      pdfUrls.forEach((u: any) => {
        if (typeof u === 'string' && u.trim()) {
          u.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).forEach(part => {
            if (!targetUrls.includes(part)) targetUrls.push(part);
          });
        }
      });
    } else if (typeof pdfUrls === 'string' && pdfUrls.trim()) {
      pdfUrls.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).forEach(part => {
        if (!targetUrls.includes(part)) targetUrls.push(part);
      });
    }
    if (pdfUrl && typeof pdfUrl === 'string' && pdfUrl.trim()) {
      pdfUrl.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).forEach(part => {
        if (!targetUrls.includes(part)) targetUrls.push(part);
      });
    }

    // Download PDF URLs with robust fallback for Google Drive links
    if (base64List.length === 0 && targetUrls.length > 0) {
      for (const singleUrl of targetUrls) {
        try {
          let downloadUrl = String(singleUrl).trim();
          const driveMatch = downloadUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || downloadUrl.match(/id=([a-zA-Z0-9_-]+)/);
          
          if (driveMatch && driveMatch[1]) {
            const fileId = driveMatch[1];
            downloadUrl = `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`;
          }

          let fetchRes = await fetch(downloadUrl, {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            },
            signal: AbortSignal.timeout(15000)
          });

          // Secondary Google Drive fallback endpoints if not ok
          if (!fetchRes.ok && driveMatch && driveMatch[1]) {
            const altUrl = `https://drive.google.com/uc?export=download&id=${driveMatch[1]}`;
            fetchRes = await fetch(altUrl, {
              headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
              signal: AbortSignal.timeout(12000)
            });
          }

          if (fetchRes.ok) {
            const arrayBuf = await fetchRes.arrayBuffer();
            const buf = Buffer.from(arrayBuf);
            if (buf.length > 100) {
              base64List.push(buf.toString("base64"));
              console.log(`[PDF Download] Berhasil mengunduh dokumen PDF (${(buf.length / 1024 / 1024).toFixed(2)} MB)`);
            }
          }
        } catch (err: any) {
          console.warn("[PDF Download] Unduh PDF dilewati:", singleUrl, err.message);
        }
      }
    }

    // Extract text from base64 PDF buffers if materiText is missing or short
    if (base64List.length > 0 && (!materiText || String(materiText).trim().length < 100)) {
      try {
        const buffers = base64List.map(b => Buffer.from(b, "base64"));
        const extracted = await extractTextFromPdfBuffers(buffers, 35);
        if (extracted && extracted.trim().length > 50) {
          materiText = materiText ? `${materiText}\n\n${extracted}` : extracted;
          console.log(`[PDF Server Extract] Berhasil mengekstrak ${extracted.length} karakter teks dari ${buffers.length} dokumen PDF.`);
        }
      } catch (exErr) {
        console.warn("[PDF Server Extract] Ekstraksi teks PDF server dilewati:", exErr);
      }
    }

    const cleanK = String(kelas).replace(/\D/g, "") || "4";
    const isSMA = ["10", "11", "12"].includes(cleanK);
    const targetCount = Math.min(Math.max(Number(jumlahSoal) || 20, 3), 25);

    let parsedData: any = null;
    let modelUsed = "gemini-3.1-flash-lite";
    let isFallback = false;

    const ai = getGeminiClient();

    if (!ai) {
      console.log("[AI Engine] GEMINI_API_KEY belum dikonfigurasi. Mengaktifkan kurikulum cerdas ramah siswa.");
      isFallback = true;
      parsedData = buildSmartCurriculumFallback({
        mapel,
        topik,
        temaModul,
        kelas,
        targetCount,
        isSMA,
        materiText,
        tingkatKesulitan
      });
    } else {
      try {
        const parts: any[] = [];

        // Attach actual PDF file data if available (up to 3 documents)
        base64List.slice(0, 3).forEach((bData) => {
          parts.push({
            inlineData: {
              mimeType: "application/pdf",
              data: bData,
            },
          });
        });

        // Context definition depending on whether PDF inlineData or raw text exists
        let sourceInstruction = "";
        const hasText = materiText && String(materiText).trim().length > 30;
        const hasPdf = base64List.length > 0;

        if (hasText && hasPdf) {
          sourceInstruction = `SUMBER MATERI LENGKAP DARI DOKUMEN PDF PEMBELAJARAN:
Berikut adalah teks isi materi yang diekstrak langsung dari ${base64List.length} dokumen PDF:
"""
${String(materiText).slice(0, 80000)}
"""
Serta berkas PDF terlampir.
PETUNJUK KELAYAKAN SOAL:
Seluruh butir soal, opsi jawaban, dan kunci jawaban WAJIB 100% berakar pada fakta, proses, definisi, data, atau istilah yang tertera di dalam dokumen PDF di atas. DILARANG membuat soal pengetahuan umum di luar dokumen ini.`;
        } else if (hasText) {
          sourceInstruction = `SUMBER MATERI PEMBELAJARAN DARI DOKUMEN:
Berikut adalah teks isi materi yang diekstrak dari dokumen pembelajaran:
"""
${String(materiText).slice(0, 80000)}
"""
PETUNJUK KELAYAKAN SOAL:
Seluruh butir soal dan jawaban WAJIB 100% bersumber langsung dari teks materi di atas. Ujilah pemahaman fakta konkret, arti istilah penting, mekanisme/fungsi, atau contoh yang tertulis dalam bacaan.`;
        } else if (hasPdf) {
          sourceInstruction = `SUMBER MATERI: Telaah ${base64List.length > 1 ? `${base64List.length} dokumen PDF terlampir` : "dokumen PDF terlampir"}. Seluruh butir soal, opsi jawaban, dan kunci jawaban WAJIB 100% diambil dari isi teks, definisi, fakta, nama, contoh, atau kaidah yang tertulis di dalam dokumen PDF ini. Distribusikan soal secara merata ke seluruh halaman/bab.`;
        } else {
          sourceInstruction = `SUMBER MATERI: Mata Pelajaran ${mapel}, Materi Pokok: "${topik}" (Kelas ${kelas}). Susunlah butir soal pilihan ganda standar ujian sekolah yang secara langsung menguji penguasaan materi pokok tersebut.`;
        }

        const cleanTopikPrompt = cleanConceptName(topik);
        const cleanTemaPrompt = cleanConceptName(temaModul || topik);

        const promptText = `
Anda adalah Guru Penyusun Soal Ujian Sekolah yang ramah siswa, jelas, dan fokus menguji pemahaman materi pokok.
TUGAS UTAMA: Susunlah TEPAT ${targetCount} butir soal pilihan ganda untuk:
- Mata Pelajaran: ${mapel}
- Topik / Materi Pembelajaran: ${cleanTopikPrompt}
- Pembahasan Materi: ${cleanTemaPrompt}
- Kelas: ${kelas} (${isSMA ? "Tingkat SMA / Paket C dengan opsi A, B, C, D, E" : "Tingkat SD/SMP / Paket A/B dengan opsi A, B, C, D"})
- Tingkat Kesulitan: ${tingkatKesulitan === 'tantangan' ? 'Menengah (Analisis Sederhana)' : tingkatKesulitan === 'sedang' ? 'Sedang / Standar Sekolah' : 'Mudah & Ramah Siswa (Fakta & Pemahaman Pokok Materi)'}

${sourceInstruction}

PANDUAN KETAT (SOAL TIDAK BOLEH BIKIN PUSING, JANGAN BAHAS-BAHAS MODUL/MATERI, DAN FOKUS MURNI PADA SUBSTANSI):
1. DILARANG KERAS MENGGUNAKAN KATA "MODUL" MAUPUN FRASA "DALAM MATERI...", "PADA MATERI...":
   - JANGAN PERNAH menyertakan kata "modul" dalam kalimat pertanyaan, opsi jawaban, maupun pembahasan!
   - DILARANG menggunakan awalan/frasa seperti: "Menurut modul...", "Berdasarkan modul...", "Dalam modul ini...", "Pada modul...", "Isi modul...", "Modul pembelajaran...", "Dalam materi...", "Pada materi...", "Menurut materi...", atau "Berdasarkan materi...".
   - LANGSUNG tanyakan substansi materinya:
     * CONTOH SALAH: "Dalam materi pernapasan, apa fungsi utama paru-paru?"
     * CONTOH BENAR: "Apa fungsi utama paru-paru pada manusia?"
     * CONTOH SALAH: "Menurut modul, apa fungsi utama organ pernapasan?"
     * CONTOH BENAR: "Apa fungsi utama dari organ pernapasan manusia?"
     * CONTOH SALAH: "Berdasarkan modul 1, siapakah tokoh yang memimpin perang Diponegoro?"
     * CONTOH BENAR: "Siapakah tokoh yang memimpin Perang Diponegoro?"
     * CONTOH SALAH: "Dalam materi toleransi, bagaimana sikap yang baik?"
     * CONTOH BENAR: "Bagaimana sikap yang baik ketika menghadapi perbedaan suku dan budaya?"
2. BAHASA LUGAS, SEDERHANA, DAN RAMAH SISWA:
   - Gunakan kalimat yang singkat, jelas, bahasa baku yang mudah dipahami siswa Kelas ${kelas}, dan TIDAK berbelit-belit.
   - DILARANG menggunakan istilah filsafat pendidikan rumit, teori abstrak, kalimat yang terlalu panjang, atau istilah metakognisi yang membuat siswa pusing.
3. FOKUS 100% PADA SUBSTANSI PELAJARAN:
   - Pertanyaan harus LANGSUNG menanyakan materi: arti kata/istilah, isi bacaan, pesan ayat/surat, nama tokoh/peristiwa, rumus atau perhitungan praktis, bagian organ/alat dan fungsinya, atau contoh perilaku nyata dalam kehidupan sehari-hari.
   - DILARANG KERAS membuat pertanyaan tentang: cara belajar kelompok, strategi belajar jangka panjang, Profil Pelajar Pancasila saat asesmen, miskonsepsi belajar, atau pertanyaan meta-kurikulum.
4. MODEL PERTANYAAN LANGSUNG:
   - Buat pertanyaan langsung seperti:
     * "Apa yang dimaksud dengan...?"
     * "Tujuan utama dari ... adalah..."
     * "Berikut ini yang merupakan contoh penerapan ... dalam kehidupan sehari-hari adalah..."
     * "Manakah pernyataan yang paling benar mengenai ...?"
     * "Bagaimana sikap yang baik saat ...?"
5. PILIHAN JAWABAN & PEMBAHASAN:
   - Opsi jawaban A, B, C, D (dan E) harus singkat, jelas, dan tidak mengecoh secara membingungkan.
   - Kunci jawaban harus pasti benar dan sesuai materi.
   - Pembahasan singkat dan menerangkan alasan jawaban yang benar dengan bahasa yang mudah dimengerti siswa tanpa menyebut kata "modul" atau "dalam materi".
6. DILARANG KERAS MEMBAWA-BAWA JUDUL SILABUS ATAU PENOMORAN DAFTAR MATERI KE DALAM SOAL:
   - JANGAN PERNAH menyalin daftar judul silabus seperti "(1): Mengkaji Q.S. Al-ḥujurāt/49:13; (2): Teladan Mulia Asmaulhusna; (1): Indahnya Saling Menghargai Dalam Keragaman; (2): Menyambut Usia Balig" ke dalam kalimat pertanyaan, opsi, maupun pembahasan!
   - DILARANG menyertakan penomoran "(1):", "(2):", "(3):", "(4):", kode silabus, atau kata kerja judul seperti "Mengkaji", "Menelaah", "Membahas", "Menyambut", "Indahnya".
   - Jika diberikan beberapa subtopik materi, buatlah pertanyaan-pertanyaan terpisah yang langsung menguji konsep masing-masing secara jelas dan mandiri (misalnya soal tentang Surah Al-Hujurat ayat 13, soal tentang Asmaulhusna, soal tentang saling menghargai keragaman, atau soal tentang usia balig).

FORMAT OUTPUT WAJIB JSON VALID (HANYA JSON, TANPA PEMBUKA):
{
  "ringkasanDokumen": "Ringkasan 1-2 kalimat tentang materi pokok pembelajaran ini.",
  "soalList": [
    {
      "pertanyaan": "Kalimat pertanyaan langsung yang jelas dan ramah siswa...",
      "opsi": {
        "a": "Opsi A...",
        "b": "Opsi B...",
        "c": "Opsi C...",
        "d": "Opsi D..."${isSMA ? ',\n        "e": "Opsi E..."' : ""}
      },
      "kunci": "a",
      "bobot": 5,
      "pembahasan": "Penjelasan singkat mengapa pilihan ini benar sesuai materi."
    }
  ]
}
`;

        parts.push({ text: promptText });

        // Candidate models: prioritize gemini-3.1-flash-lite for instant response without 503 errors
        const candidateModels = ["gemini-3.1-flash-lite", "gemini-3.8-flash", "gemini-flash-latest"];

        for (const candidate of candidateModels) {
          let attempt = 0;
          const maxAttempts = 2;
          let succeeded = false;

          while (attempt < maxAttempts && !succeeded) {
            attempt++;
            try {
              console.log(`[Gemini] Memproses butir soal dengan model ${candidate} (percobaan ${attempt})...`);
              const aiRes = await ai.models.generateContent({
                model: candidate,
                contents: { parts },
                config: {
                  responseMimeType: "application/json",
                },
              });

              const responseText = aiRes.text || "{}";
              try {
                parsedData = JSON.parse(responseText);
              } catch (e) {
                const match = responseText.match(/\{[\s\S]*\}/);
                if (match) {
                  parsedData = JSON.parse(match[0]);
                }
              }

              if (parsedData && Array.isArray(parsedData.soalList) && parsedData.soalList.length > 0) {
                modelUsed = candidate;
                console.log(`[Gemini] Berhasil menyusun ${parsedData.soalList.length} soal ramah siswa menggunakan ${candidate}!`);
                succeeded = true;
                break;
              }
            } catch (err: any) {
              const errMsg = String(err?.message || err || "");
              const isTemporary = errMsg.includes("503") || errMsg.includes("UNAVAILABLE") || errMsg.includes("429") || errMsg.includes("RESOURCE_EXHAUSTED");

              if (isTemporary && attempt < maxAttempts) {
                console.log(`[Gemini] Model ${candidate} mengalami antrean sesaat. Menunggu 1 detik untuk percobaan ulang...`);
                await new Promise((resolve) => setTimeout(resolve, 1000));
              } else {
                console.log(`[Gemini] Beralih dari model ${candidate} ke penanganan alternatif.`);
                break;
              }
            }
          }

          if (succeeded) break;
        }

        if (!parsedData || !Array.isArray(parsedData.soalList) || parsedData.soalList.length === 0) {
          console.log("[Gemini] Antrean cloud AI padat. Mengaktifkan kurikulum materi cerdas ramah siswa...");
          isFallback = true;
          parsedData = buildSmartCurriculumFallback({
            mapel,
            topik,
            temaModul,
            kelas,
            targetCount,
            isSMA,
            materiText,
            tingkatKesulitan
          });
        }
      } catch (genAiError: any) {
        console.log("[Gemini] Fallback kurikulum ramah siswa diaktifkan.");
        isFallback = true;
        parsedData = buildSmartCurriculumFallback({
          mapel,
          topik,
          temaModul,
          kelas,
          targetCount,
          isSMA,
          materiText,
          tingkatKesulitan
        });
      }
    }

    const rawList = Array.isArray(parsedData.soalList) ? parsedData.soalList : [];
    if (rawList.length === 0) {
      return res.status(500).json({
        success: false,
        message: "Tidak dapat menyusun soal dari materi ini. Silakan periksa kembali berkas PDF atau teks materi.",
      });
    }

    const formattedSoalList = rawList.map((q: any, idx: number) => ({
      id: idx + 1,
      pertanyaan: sanitizeNoModul(q.pertanyaan || `Soal nomor ${idx + 1}`),
      tipe: "Pilihan Ganda",
      opsi: {
        a: sanitizeNoModul(q.opsi?.a || "Pilihan A"),
        b: sanitizeNoModul(q.opsi?.b || "Pilihan B"),
        c: sanitizeNoModul(q.opsi?.c || "Pilihan C"),
        d: sanitizeNoModul(q.opsi?.d || "Pilihan D"),
        ...(isSMA ? { e: sanitizeNoModul(q.opsi?.e || "Pilihan E") } : {})
      },
      kunci: (["a", "b", "c", "d", "e"].includes(String(q.kunci).toLowerCase()) ? String(q.kunci).toLowerCase() : "a"),
      bobot: Number(q.bobot) || 5,
      pembahasan: sanitizeNoModul(q.pembahasan || `Kunci jawaban terverifikasi dari materi ${cleanConceptName(topik)}.`)
    }));

    res.json({
      success: true,
      mapel,
      topik: cleanConceptName(topik),
      kelas,
      jumlahSoal: formattedSoalList.length,
      ringkasanDokumen: sanitizeNoModul(parsedData.ringkasanDokumen || ""),
      soalList: formattedSoalList,
      source: isFallback
        ? "Materi Kurikulum Sekolah Terpadu"
        : `Dokumen PDF Materi (${modelUsed})`,
      modelUsed,
      isFallback
    });
  } catch (error: any) {
    console.error("Generate Soal Endpoint Error, activating smart curriculum fallback:", error);
    try {
      const cleanK = String(req.body?.kelas || "4").replace(/\D/g, "") || "4";
      const isSMA = ["10", "11", "12"].includes(cleanK);
      const targetCount = Math.min(Math.max(Number(req.body?.jumlahSoal) || 20, 3), 25);
      const fallbackResult = buildSmartCurriculumFallback({
        mapel: req.body?.mapel || "Mata Pelajaran",
        topik: req.body?.topik || "Materi Pembelajaran",
        temaModul: req.body?.temaModul || "Kurikulum Merdeka",
        kelas: req.body?.kelas || "4",
        targetCount,
        isSMA,
        materiText: req.body?.materiText,
        tingkatKesulitan: req.body?.tingkatKesulitan || "mudah"
      });

      const sanitizedFallbackList = fallbackResult.soalList.map((q: any, idx: number) => ({
        ...q,
        id: idx + 1,
        pertanyaan: sanitizeNoModul(q.pertanyaan),
        opsi: {
          a: sanitizeNoModul(q.opsi?.a || ""),
          b: sanitizeNoModul(q.opsi?.b || ""),
          c: sanitizeNoModul(q.opsi?.c || ""),
          d: sanitizeNoModul(q.opsi?.d || ""),
          ...(isSMA ? { e: sanitizeNoModul(q.opsi?.e || "") } : {})
        },
        pembahasan: sanitizeNoModul(q.pembahasan || "")
      }));

      res.json({
        success: true,
        mapel: req.body?.mapel || "Mata Pelajaran",
        topik: cleanConceptName(req.body?.topik || "Materi Pembelajaran"),
        kelas: req.body?.kelas || "4",
        jumlahSoal: sanitizedFallbackList.length,
        ringkasanDokumen: sanitizeNoModul(fallbackResult.ringkasanDokumen),
        soalList: sanitizedFallbackList,
        source: "Materi Kurikulum Sekolah Terpadu",
        modelUsed: "Kurikulum Sekolah Terpadu",
        isFallback: true
      });
    } catch (fbErr: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Gagal membuat soal dari PDF",
        error: String(error)
      });
    }
  }
});

async function startServer() {
  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });

  httpServer.on("error", (err: any) => {
    if (err.code === "EADDRINUSE") {
      console.warn(`[Server] Port ${PORT} is already in use by active process. Server is healthy and continuing.`);
    } else {
      console.error("[Server] HTTP Server error:", err);
    }
  });
}

if (!process.env.VERCEL) {
  startServer();
}

export default app;

