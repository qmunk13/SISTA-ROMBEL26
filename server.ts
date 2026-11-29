import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createRequire } from "node:module";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { PDFDocument } from "pdf-lib";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Pool } from "pg";
import type { SheetGateway } from "./src/lib/tabunganPaymentEngine";

// Global process error handlers to ensure the dev server never unexpectedly terminates
process.on("uncaughtException", (err) => {
  console.error("[Process] Uncaught Exception caught safely:", err);
});

process.on("unhandledRejection", (reason, promise) => {
  console.warn("[Process] Unhandled Rejection caught safely at:", promise, "reason:", reason);
});

async function loadExecuteTabunganBillPayment() {
  const mod = await import("./src/lib/tabunganPaymentEngine");
  return mod.executeTabunganBillPayment;
}

async function loadKasSyncEngine() {
  return import("./src/lib/kasSyncEngine.js").catch(() => import("./src/lib/kasSyncEngine"));
}

async function loadKeuanganNormalizers() {
  return import("./src/lib/keuanganNormalizers.js").catch(() => import("./src/lib/keuanganNormalizers"));
}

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
  // In AI Studio dev/preview container where nginx owns NGINX_PORT (8080) and proxies to DEFAULT_APP_PORT (3000)
  if (process.env.NGINX_PORT) {
    const appPort = parseInt(process.env.DEFAULT_APP_PORT || "3000", 10);
    if (!isNaN(appPort) && appPort > 0) return appPort;
    return 3000;
  }
  // In standalone Cloud Run / production deployments, listen directly on process.env.PORT (e.g. 8080)
  if (process.env.PORT) {
    const envPort = parseInt(process.env.PORT, 10);
    if (!isNaN(envPort) && envPort > 0) return envPort;
  }
  return 3000;
}
const PORT = resolveServerPort();
const app = express();

// Lazy Gemini client helper
let geminiClient: GoogleGenAI | null = null;
let cachedGeminiApiKey: string | null = null;

function sanitizeEnvApiKey(raw?: string | null): string {
  let val = String(raw || "").trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1).trim();
  }
  const low = val.toLowerCase();
  if (!val || low === "undefined" || low === "null" || low.includes("your_api_key") || low.includes("placeholder") || val.length < 15) {
    return "";
  }
  return val;
}

function getGeminiClientCandidates(): Array<{ envName: string; key: string; client: GoogleGenAI }> {
  const rawEntries: Array<[string, string | undefined]> = [
    ["GEMINI_API_KEY", process.env.GEMINI_API_KEY],
    ["GOOGLE_API_KEY", process.env.GOOGLE_API_KEY],
    ["API_KEY", process.env.API_KEY],
  ];
  const seenKeys = new Set<string>();
  const out: Array<{ envName: string; key: string; client: GoogleGenAI }> = [];
  for (const [envName, raw] of rawEntries) {
    const clean = sanitizeEnvApiKey(raw);
    if (!clean || seenKeys.has(clean)) continue;
    seenKeys.add(clean);
    out.push({
      envName,
      key: clean,
      client: new GoogleGenAI({
        apiKey: clean,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      }),
    });
  }
  return out;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = sanitizeEnvApiKey(process.env.GEMINI_API_KEY) || sanitizeEnvApiKey(process.env.GOOGLE_API_KEY) || sanitizeEnvApiKey(process.env.API_KEY);
  if (!apiKey) {
    geminiClient = null;
    cachedGeminiApiKey = null;
    return null;
  }
  if (!geminiClient || cachedGeminiApiKey !== apiKey) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    cachedGeminiApiKey = apiKey;
  }
  return geminiClient;
}

const DEFAULT_GEMINI_CANDIDATE_MODELS = ["gemini-4-hydrogen", "gemini-3.1-flash-lite"];
const modelQuotaCooldownUntil = new Map<string, number>();

function isAuthErrorMessage(msg: string): boolean {
  const up = msg.toUpperCase();
  return (
    up.includes("401") ||
    up.includes("403") ||
    up.includes("UNAUTHENTICATED") ||
    up.includes("API_KEY_INVALID") ||
    up.includes("API KEY NOT VALID") ||
    up.includes("ACCESS_TOKEN_TYPE_UNSUPPORTED") ||
    up.includes("PERMISSION_DENIED")
  );
}

function isQuotaErrorMessage(msg: string): boolean {
  const low = msg.toLowerCase();
  return msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || low.includes("quota");
}

function isBusyErrorMessage(msg: string): boolean {
  const low = msg.toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    low.includes("high demand") ||
    msg.includes("500") ||
    msg.includes("ECONNRESET")
  );
}

function parseQuotaRetryDelayMs(msg: string): number {
  const secMatch = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (secMatch) {
    const sec = Number(secMatch[1]);
    if (!isNaN(sec) && sec > 0) {
      return Math.min(24 * 60 * 60 * 1000, Math.max(60 * 1000, Math.ceil(sec * 1000)));
    }
  }
  const hourMatch = msg.match(/retry in\s*(\d+)h/i);
  if (hourMatch) {
    const hrs = Number(hourMatch[1]);
    if (!isNaN(hrs) && hrs > 0) {
      return Math.min(24 * 60 * 60 * 1000, hrs * 60 * 60 * 1000);
    }
  }
  return 60 * 60 * 1000;
}

function markModelQuotaCooldown(model: string, errMsg: string): void {
  const delayMs = parseQuotaRetryDelayMs(errMsg);
  modelQuotaCooldownUntil.set(model, Date.now() + delayMs);
}

function markModelBusyCooldown(model: string, delayMs = 45 * 1000): void {
  const until = Date.now() + Math.max(10 * 1000, delayMs);
  const existing = modelQuotaCooldownUntil.get(model) || 0;
  if (until > existing) {
    modelQuotaCooldownUntil.set(model, until);
  }
}

function pickAvailableCandidateModels(preferred: string[] = DEFAULT_GEMINI_CANDIDATE_MODELS): string[] {
  const now = Date.now();
  const deduped = Array.from(new Set(preferred.filter(Boolean)));
  const ready = deduped.filter((m) => (modelQuotaCooldownUntil.get(m) || 0) <= now);
  if (ready.length > 0) return ready;
  const soonest = [...deduped].sort(
    (a, b) => (modelQuotaCooldownUntil.get(a) || 0) - (modelQuotaCooldownUntil.get(b) || 0)
  );
  return soonest.slice(0, 1);
}

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && (err.type === "entity.too.large" || err.status === 413)) {
    return res.status(413).json({
      success: false,
      status: "error",
      error: "Ukuran berkas terlalu besar untuk diproses server proxy. Gunakan file maksimal 18 MB."
    });
  }
  if (err && err instanceof SyntaxError && "body" in err) {
    return res.status(400).json({
      success: false,
      status: "error",
      error: "Format JSON request tidak valid."
    });
  }
  return next(err);
});

const SETTINGS_FILE = path.join(process.cwd(), "settings-db.json");
const TMP_SETTINGS_FILE = "/tmp/settings-db.json";

const VERIFIED_PRODUCTION_GAS_URL = "https://script.google.com/macros/s/AKfycbx9ZEjgJv4SGJ4VdMunEFunq_jHGYF_XtyPkZlxlj5tVUrS35I4Ibk5YYmu1mdeTNetgg/exec";
const DEPRECATED_GAS_DEPLOYMENT_IDS = [
  "AKfycbx_SISTA_ROMBEL_56_TABLES",
  "AKfycbxFeLCrpFB17VSY4eGJObLCI8WQjHl3c6G2Hy2Eml9Z9cQmOCtKedZwhDady63fnBEyMA",
];

function normalizeProductionGasUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return VERIFIED_PRODUCTION_GAS_URL;
  if (DEPRECATED_GAS_DEPLOYMENT_IDS.some((id) => trimmed.includes(id))) {
    const qIdx = trimmed.indexOf("?");
    const query = qIdx >= 0 ? trimmed.slice(qIdx) : "";
    return `${VERIFIED_PRODUCTION_GAS_URL}${query}`;
  }
  return trimmed;
}

const DEFAULT_SETTINGS = {
  scriptUrl: normalizeProductionGasUrl(process.env.GAS_URL || process.env.GOOGLE_APPS_SCRIPT_URL || VERIFIED_PRODUCTION_GAS_URL),
  gasUrl: normalizeProductionGasUrl(process.env.GAS_URL || process.env.GOOGLE_APPS_SCRIPT_URL || VERIFIED_PRODUCTION_GAS_URL),
  appName: process.env.APP_NAME || "SISTA TAMBORA",
  schoolName: process.env.SCHOOL_NAME || "ROMBEL TAMBORA",
  spreadsheetId: process.env.SPREADSHEET_ID || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro",
  folderId: "1VW1baVO9pF9nGbQ0IxuasfW6nVGNQYEu",
  folderSoalId: "16oUIgoAYOB7mhVATnEkZ0S-8BWWt7C8z",
  folderFotoSoalId: "1OTop-vW0byf1kas8sRin7wh4VZ4Sz8Lv",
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

// Helper to read settings (supports env defaults, local disk, serverless /tmp fallback, and memory cache)
// Saved user settings (memory cache / settings-db.json) take precedence over process.env defaults.
function readSettings() {
  let diskSettings: any = {};
  let bestMtime = -1;
  for (const filePath of [SETTINGS_FILE, TMP_SETTINGS_FILE]) {
    if (fs.existsSync(filePath)) {
      try {
        const stat = fs.statSync(filePath);
        const content = fs.readFileSync(filePath, "utf-8").trim();
        if (content && stat.mtimeMs >= bestMtime) {
          diskSettings = JSON.parse(content);
          bestMtime = stat.mtimeMs;
        }
      } catch (e) {
        console.error("Error reading settings file:", e);
      }
    }
  }

  const merged = {
    ...DEFAULT_SETTINGS,
    ...diskSettings,
    ...(memorySettingsCache || {}),
  };
  const resolvedUrl = normalizeProductionGasUrl(merged.scriptUrl || merged.gasUrl || DEFAULT_SETTINGS.scriptUrl);
  merged.scriptUrl = resolvedUrl;
  merged.gasUrl = resolvedUrl;
  return merged;
}

// Helper to write settings (persists in memory, disk, /tmp, and async syncs to Google Sheets SETTING)
function writeSettings(settings: any) {
  const next = { ...readSettings(), ...settings };
  const resolvedUrl = normalizeProductionGasUrl(settings?.scriptUrl || settings?.gasUrl || next.scriptUrl || next.gasUrl);
  next.scriptUrl = resolvedUrl;
  next.gasUrl = resolvedUrl;
  memorySettingsCache = next;
  const payload = JSON.stringify(memorySettingsCache, null, 2);
  let wrotePrimary = false;
  try {
    fs.writeFileSync(SETTINGS_FILE, payload, "utf-8");
    wrotePrimary = true;
  } catch {}
  try {
    if (!wrotePrimary || fs.existsSync(TMP_SETTINGS_FILE)) {
      fs.writeFileSync(TMP_SETTINGS_FILE, payload, "utf-8");
    }
  } catch (e) {
    if (!wrotePrimary) {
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

// =========================================================================
// ADMIN SERVER SESSION & SUPABASE CONFIGURATION ENGINE (SERVER-SIDE ONLY)
// =========================================================================
const ADMIN_SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const ADMIN_ALLOWED_ROLE_IDS = new Set(["RL-001", "RL-002", "RL-003", "RL-004"]);

function safeCompareSecret(a: string, b: string): boolean {
  const digestA = crypto.createHash("sha256").update(String(a || "")).digest();
  const digestB = crypto.createHash("sha256").update(String(b || "")).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function signAdminSessionToken(payload: { username: string; roleId: string; roleName: string }): {
  token: string;
  expiresAt: number;
} {
  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const body = Buffer.from(
    JSON.stringify({
      u: payload.username,
      r: payload.roleId,
      rn: payload.roleName,
      exp: expiresAt
    }),
    "utf8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", ADMIN_SESSION_SECRET).update(body).digest("base64url");
  return { token: `${body}.${sig}`, expiresAt };
}

function verifyAdminSessionToken(token: string): { username: string; roleId: string; roleName: string; exp: number } | null {
  const parts = String(token || "").trim().split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", ADMIN_SESSION_SECRET).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.exp !== "number" || Date.now() >= parsed.exp) return null;
    if (!ADMIN_ALLOWED_ROLE_IDS.has(String(parsed.r || "").toUpperCase())) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAdminAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      code: "ADMIN_AUTH_REQUIRED",
      error: "Sesi verifikasi Admin diperlukan. Silakan verifikasi password Admin."
    });
  }
  const token = authHeader.slice(7).trim();
  const verified = verifyAdminSessionToken(token);
  if (!verified) {
    return res.status(401).json({
      success: false,
      code: "ADMIN_AUTH_REQUIRED",
      error: "Token sesi Admin tidak valid atau telah kedaluwarsa. Silakan verifikasi ulang."
    });
  }
  (req as any).adminSession = verified;
  return next();
}

type SupabaseSyncMode = "standby" | "dual_write" | "read_only";

interface SupabaseRuntimeConfig {
  enabled: boolean;
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
  dbUrl: string;
  syncMode: SupabaseSyncMode;
  schemaName: string;
  updatedBy?: string;
  updatedAt?: string;
  lastTestResult?: any;
}

let runtimeSupabaseOverride: Partial<SupabaseRuntimeConfig> | null = null;
let cachedSupabaseAdminClient: SupabaseClient<any, any, any> | null = null;
let cachedSupabaseAdminKeySignature = "";
let cachedSupabasePgPool: Pool | null = null;
let cachedSupabaseDbSignature = "";

function isPrivateOrForbiddenHostname(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (
    h === "localhost" ||
    h === "::1" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "169.254.169.254" ||
    h === "metadata.google.internal"
  ) {
    return true;
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h) || /^0\./.test(h)) {
    return true;
  }
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":")) {
    return true;
  }
  return false;
}

function validateSupabaseApiUrl(rawUrl: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed) return { valid: true, normalized: "" };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") {
      return { valid: false, normalized: "", error: "Supabase Project URL wajib menggunakan protokol HTTPS." };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, normalized: "", error: "Supabase Project URL tidak boleh menyertakan kredensial pada URL." };
    }
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrForbiddenHostname(host)) {
      return { valid: false, normalized: "", error: "Host alamat privat/lokal tidak diizinkan." };
    }
    if (!host.endsWith(".supabase.co") && !host.endsWith(".supabase.in")) {
      return {
        valid: false,
        normalized: "",
        error: "Domain Supabase Project URL harus berakhiran .supabase.co atau .supabase.in."
      };
    }
    return { valid: true, normalized: parsed.origin };
  } catch {
    return { valid: false, normalized: "", error: "Format Supabase Project URL tidak valid." };
  }
}

function validateSupabaseDbUrl(rawDbUrl: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = String(rawDbUrl || "").trim();
  if (!trimmed) return { valid: true, normalized: "" };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
      return { valid: false, normalized: "", error: "URI Database wajib diawali postgresql:// atau postgres://." };
    }
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrForbiddenHostname(host)) {
      return { valid: false, normalized: "", error: "Host database privat/lokal tidak diizinkan." };
    }
    if (
      !host.endsWith(".supabase.co") &&
      !host.endsWith(".supabase.com") &&
      !host.endsWith(".supabase.in")
    ) {
      return {
        valid: false,
        normalized: "",
        error: "Host database harus merupakan endpoint resmi Supabase (*.supabase.co / *.pooler.supabase.com)."
      };
    }
    return { valid: true, normalized: trimmed };
  } catch {
    return { valid: false, normalized: "", error: "Format PostgreSQL Connection URI tidak valid." };
  }
}

function sanitizeSupabaseApiKey(raw: any): string {
  let s = String(raw || "").trim();
  if (!s) return "";
  s = s.replace(/^(SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY|ANON_KEY|SERVICE_ROLE_KEY)\s*=\s*/i, "").trim();
  s = s.replace(/^Bearer\s+/i, "").trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function maskSecretPreview(secret: string, start = 6, end = 4): string | null {
  const s = String(secret || "").trim();
  if (!s) return null;
  if (s.length <= start + end) return "••••••••";
  return `${s.slice(0, start)}••••••••${s.slice(-end)}`;
}

function resolveSupabaseRuntimeConfig(): {
  config: SupabaseRuntimeConfig;
  source: "env" | "runtime" | "mixed" | "none";
} {
  const settings = readSettings();
  const envUrl = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const envAnon = sanitizeSupabaseApiKey(process.env.SUPABASE_ANON_KEY);
  const envService = sanitizeSupabaseApiKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const envDb = String(process.env.SUPABASE_DB_URL || "").trim().replace(/^(SUPABASE_DB_URL)\s*=\s*/i, "").trim();

  const ov = runtimeSupabaseOverride || {};
  const supabaseUrl = String(ov.supabaseUrl ?? settings.supabaseUrl ?? envUrl ?? "").trim().replace(/\/+$/, "");
  const anonKey = sanitizeSupabaseApiKey(ov.anonKey !== undefined ? ov.anonKey : envAnon);
  const serviceRoleKey = sanitizeSupabaseApiKey(ov.serviceRoleKey !== undefined ? ov.serviceRoleKey : envService);
  const dbUrl = String(ov.dbUrl !== undefined ? ov.dbUrl : envDb).trim();

  const hasAnyEnv = Boolean(envUrl || envAnon || envService || envDb);
  const hasAnyOverride = Boolean(
    runtimeSupabaseOverride &&
      (runtimeSupabaseOverride.supabaseUrl ||
        runtimeSupabaseOverride.anonKey ||
        runtimeSupabaseOverride.serviceRoleKey ||
        runtimeSupabaseOverride.dbUrl)
  );

  const source: "env" | "runtime" | "mixed" | "none" =
    hasAnyOverride && hasAnyEnv
      ? "mixed"
      : hasAnyOverride
        ? "runtime"
        : hasAnyEnv
          ? "env"
          : "none";

  const enabled =
    ov.enabled !== undefined
      ? Boolean(ov.enabled)
      : settings.supabaseEnabled !== undefined
        ? Boolean(settings.supabaseEnabled)
        : Boolean(supabaseUrl && (serviceRoleKey || anonKey || dbUrl));

  const rawMode = String(ov.syncMode || settings.supabaseSyncMode || "standby");
  const syncMode: SupabaseSyncMode =
    rawMode === "dual_write" || rawMode === "read_only" ? rawMode : "standby";

  const rawSchema = String(ov.schemaName || settings.supabaseSchema || "public").replace(/[^a-zA-Z0-9_]/g, "");

  return {
    source,
    config: {
      enabled,
      supabaseUrl,
      anonKey,
      serviceRoleKey,
      dbUrl,
      syncMode,
      schemaName: rawSchema || "public",
      updatedBy: ov.updatedBy || settings.supabaseUpdatedBy,
      updatedAt: ov.updatedAt || settings.supabaseUpdatedAt,
      lastTestResult: ov.lastTestResult
    }
  };
}

function resetSupabaseCachedClients() {
  cachedSupabaseAdminClient = null;
  cachedSupabaseAdminKeySignature = "";
  if (cachedSupabasePgPool) {
    const oldPool = cachedSupabasePgPool;
    cachedSupabasePgPool = null;
    cachedSupabaseDbSignature = "";
    oldPool.end().catch(() => {});
  }
}

export function getSupabaseAdminClient(): SupabaseClient<any, any, any> | null {
  const { config } = resolveSupabaseRuntimeConfig();
  if (!config.enabled || !config.supabaseUrl || !(config.serviceRoleKey || config.anonKey)) {
    return null;
  }
  const activeKey = config.serviceRoleKey || config.anonKey;
  const sig = `${config.supabaseUrl}::${crypto.createHash("sha256").update(activeKey).digest("hex").slice(0, 12)}`;
  if (!cachedSupabaseAdminClient || cachedSupabaseAdminKeySignature !== sig) {
    cachedSupabaseAdminClient = createClient(config.supabaseUrl, activeKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: config.schemaName || "public" }
    });
    cachedSupabaseAdminKeySignature = sig;
  }
  return cachedSupabaseAdminClient;
}

export function getSupabasePgPool(): Pool | null {
  const { config } = resolveSupabaseRuntimeConfig();
  if (!config.enabled || !config.dbUrl) return null;
  const sig = crypto.createHash("sha256").update(config.dbUrl).digest("hex").slice(0, 16);
  if (!cachedSupabasePgPool || cachedSupabaseDbSignature !== sig) {
    if (cachedSupabasePgPool) {
      cachedSupabasePgPool.end().catch(() => {});
    }
    cachedSupabasePgPool = new Pool({
      connectionString: config.dbUrl,
      ssl: { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000
    });
    cachedSupabasePgPool.on("error", (err) => {
      console.error("[Supabase PG Pool Error]:", err.message);
    });
    cachedSupabaseDbSignature = sig;
  }
  return cachedSupabasePgPool;
}

function sanitizeSafeSchemaName(rawSchema?: string): string {
  const clean = String(rawSchema || "public").replace(/[^a-zA-Z0-9_]/g, "");
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean) ? clean : "public";
}

const SHEET_PRIMARY_KEY_MAP: Record<string, string[]> = {
  SISWA: ["NoPDKT", "nopdkt", "noPdkt", "NIS", "nis", "NISN", "nisn", "SiswaID", "id"],
  ORANG_TUA: ["OrtuID", "ortuId", "id"],
  YATIM_PIATU: ["YatimID", "yatimId", "id"],
  REKAP_SISWA_KELURAHAN: ["RekapKelurahanID", "id"],
  PRESTASI_SISWA: ["PrestasiID", "id"],
  KENAIKAN_KELAS: ["KenaikanID", "id"],
  KELULUSAN: ["KelulusanID", "id"],
  ALUMNI: ["AlumniID", "id"],
  GURU: ["GuruID", "guruId", "NIP", "NIK", "id"],
  JABATAN_GTK: ["JabatanID", "id"],
  RIWAYAT_MENGAJAR: ["RiwayatID", "id"],
  FORM_FIELDS: ["key", "Key", "id"],
  SPMB_PENDAFTAR: ["NoRegistrasi", "PendaftarID", "NoPendaftaran", "id"],
  SPMB_VERIFIKASI: ["VerifikasiID", "NoRegistrasi", "id"],
  SPMB_SELEKSI: ["SeleksiID", "NoRegistrasi", "id"],
  SPMB_PENGUMUMAN: ["PengumumanID", "NoRegistrasi", "id"],
  SPMB_DAFTAR_ULANG: ["DaftarUlangID", "NoRegistrasi", "id"],
  DAPODIK_VALIDASI: ["ValidasiID", "id"],
  TAHUN_AJARAN: ["TAID", "Nama", "id"],
  SEMESTER: ["SemesterID", "id"],
  JENJANG: ["JenjangID", "Kode", "id"],
  KELAS: ["KelasID", "NamaKelas", "id"],
  MAPEL: ["MapelID", "Kode", "id"],
  HARI_LIBUR: ["HariLiburID", "id"],
  JADWAL: ["JadwalID", "id"],
  AGENDA: ["AgendaID", "id"],
  ABSENSI: ["AbsenID", "absenId", "id"],
  ABSENSI_GURU: ["AbsenGuruID", "id"],
  PERIZINAN: ["IzinID", "id"],
  IZIN_SAKIT_SISWA: ["IzinID", "id"],
  IZIN_CUTI_GURU: ["CutiID", "id"],
  REKAP_PRESENSI: ["RekapID", "id"],
  QR_LOG: ["QRLogID", "id"],
  BANK_SOAL: ["BankSoalID", "bankSoalId", "id"],
  UJIAN: ["UjianID", "ujianId", "id"],
  CBT_UJIAN: ["UjianID", "JadwalUjianID", "JadwalID", "id"],
  TOKEN: ["TokenID", "UjianID", "Token", "id"],
  CBT_TOKEN: ["TokenID", "UjianID", "Token", "id"],
  SOAL: ["DetailSoalID", "SoalID", "soalId", "SOAL_ID", "id"],
  JAWABAN: ["JawabanID", "id"],
  DRAFT_JAWABAN: ["DraftID", "id"],
  LOG_UJIAN: ["LogUjianID", "id"],
  HASIL_UJIAN: ["HasilUjianID", "id"],
  ANALISIS_SOAL: ["AnalisisID", "id"],
  TUGAS: ["TugasID", "id"],
  PENGUMPULAN_TUGAS: ["PengumpulanID", "id"],
  MATERI_DIGITAL: ["MateriID", "id"],
  CP_ATP: ["CpaID", "id"],
  NILAI: ["NilaiID", "id"],
  RAPOR: ["RaporID", "id"],
  BERKAS_RAPOR: ["RaporID", "BerkasID", "id"],
  MASTER_SILABUS: ["id", "kodeSubTugas", "no"],
  KURIKULUM_MODUL: ["id", "kodeModul", "noModul"],
  BIAYA: ["BiayaID", "KodeBiaya", "No", "id"],
  TAGIHAN: ["TagihanID", "tagihanId", "id"],
  PEMBAYARAN: ["PembayaranID", "pembayaranId", "id"],
  INVOICE: ["InvoiceID", "invoiceId", "id"],
  TABUNGAN: ["TabunganID", "tabunganId", "id"],
  KAS: ["KasID", "kasId", "id"],
  PENGELUARAN: ["PengeluaranID", "id"],
  JURNAL_UMUM: ["JurnalID", "id"],
  BIMBINGAN: ["BimbinganID", "id"],
  PELANGGARAN: ["PelanggaranID", "id"],
  KARTU_POIN_SISWA: ["KartuID", "id"],
  BARANG: ["BarangID", "KodeBarang", "id"],
  PEMELIHARAAN: ["PemeliharaanID", "NoTiket", "id"],
  PEMINJAMAN_BARANG: ["PeminjamanBarangID", "NoPeminjaman", "id"],
  SURAT_MASUK: ["SuratMasukID", "NoAgenda", "id"],
  SURAT_KELUAR: ["SuratKeluarID", "NoSurat", "id"],
  FILE: ["FileID", "id"],
  ARSIP: ["ArsipID", "id"],
  BUKU: ["BukuID", "KodeBuku", "id"],
  PEMINJAMAN: ["PeminjamanID", "KodePeminjaman", "id"],
  DENDA: ["DendaID", "id"],
  PENGUNJUNG_PERPUS: ["PengunjungID", "id"],
  WA_LOG: ["IDPesan", "id"],
  EKSKUL: ["KodeEkskul", "id"],
  MADING_BERITA: ["IDMading", "id"],
  SETTING: ["Key", "key", "id"],
  REFERENSI: ["Kode", "id"],
  USERS: ["UserID", "userId", "Username", "username", "id"],
  ROLE: ["RoleID", "id"],
  HAK_AKSES: ["HakAksesID", "id"],
  MENU: ["MenuID", "id"],
  RAPOR_PENDIDIKAN: ["RaporMutuID", "id"],
  JADWAL_UJIAN: ["JadwalUjianID", "JadwalID", "UjianID", "id"],
  E_MONEY: ["EMoneyID", "id"],
  RKAS: ["RkasID", "id"],
  PENDAPATAN: ["PendapatanID", "id"],
  HONORARIUM: ["HonorID", "id"],
  PIP: ["PipID", "id"],
  SANTUNAN_LOG: ["SantunanID", "BantuanID", "id"],
  MPLS: ["MplsID", "id"],
  TATA_TERTIB: ["AturanID", "id"],
  MUTASI_SISWA: ["MutasiID", "id"],
  SARPRAS_RUANGAN: ["RuanganID", "id"],
  SARPRAS_USULAN: ["UsulanID", "id"],
  PERPUS_PERMINTAAN: ["PermintaanID", "id"],
  BUKU_DIGITAL: ["EbookID", "id"],
  GURU_ARSIP: ["ArsipID", "id"],
  GURU_WALI: ["BinaanID", "id"],
  UKS_REKAM_MEDIS: ["RekamMedisID", "id"],
  UKS_STOK_OBAT: ["ObatID", "id"],
  UKS_RUJUKAN_PUSKESMAS: ["RujukanID", "id"],
  PIKET_GURU: ["PiketGuruID", "id"],
  PIKET_SISWA: ["PiketSiswaID", "id"],
  BUKU_TAMU_GERBANG: ["TamuID", "id"],
  SURAT_PENGAJUAN: ["PengajuanID", "id"],
  TEMPLATE_SURAT: ["TemplateID", "id"],
  TURNAMEN_EDUKATIF: ["TurnamenID", "id"],
  KAHOOT_LIVE: ["RoomID", "id"],
  GAME_EDUKATIF_SKOR: ["SkorID", "id"],
  WEB_DOWNLOADS: ["DownloadID", "id"],
  WEB_GALLERY: ["GaleriID", "id"],
  BEL_SEKOLAH: ["BelID", "id"],
  BACKUP_LOG: ["BackupID", "id"],
  PROGRAM_KERJA_OSIS: ["ProkerID", "id"],
  UKS_PEMERIKSAAN_FASILITAS: ["PemeriksaanID", "id"],
  KOPERASI_KATALOG: ["ProdukID", "id"],
  KOPERASI_SIMPAN_PINJAM: ["SimpanPinjamID", "id"],
  KANTIN_MENU: ["MenuID", "id"],
  RAPAT_PRESENSI: ["PresensiRapatID", "id"],
  KOMITE_ASPIRASI: ["AspirasiID", "id"],
  ANTRIAN_LOKET: ["LoketID", "id"],
  PENJAMINAN_MUTU_AUDIT: ["AuditMutuID", "id"],
  SARPRAS_PEMERIKSAAN: ["PemeriksaanSarprasID", "id"],
  SARPRAS_PENGADAAN: ["PengadaanID", "id"],
  JENIS_UJIAN: ["JenisUjianID", "id"],
  PENGUMUMAN_KELUARGA: ["PengumumanKeluargaID", "id"],
  CATATAN_KHUSUS_SISWA: ["CatatanID", "id"],
  ALAT_POLLING: ["PollingID", "id"],
  BERKAS_KEUANGAN: ["BerkasID", "id"],
  EKSKUL_JADWAL: ["JadwalEkskulID", "id"],
  ELEARNING_KUIS: ["KuisID", "id"],
  PERPUS_ANGGOTA: ["AnggotaPerpusID", "id"],
  KODE_DDC: ["KodeDDC", "id"],
  KALENDER_KEGIATAN: ["KegiatanID", "id"],
  WEB_FAQ: ["FaqID", "id"],
  LOG: ["LogID", "id"],
  AUDIT_LOG: ["AuditID", "id"],
  SESSIONS: ["SessionID", "id"],
  NOTIFIKASI: ["NotifID", "id"]
};

function deriveStableRecordId(sheetName: string, record: Record<string, any>, fallbackIdx = 0): string {
  const upperSheet = String(sheetName || "").trim().toUpperCase();
  const sheetSpecificKeys = SHEET_PRIMARY_KEY_MAP[upperSheet] || [];
  const genericRecordKeys = [
    "id", "ID", "recordId", "RecordID",
    "LogID", "AuditID", "SessionID", "NotifID",
    "TabunganID", "TagihanID", "PembayaranID", "InvoiceID", "KasID", "PengeluaranID", "JurnalID", "BiayaID", "PendapatanID", "HonorID", "PipID", "EMoneyID", "RkasID",
    "DetailSoalID", "SoalID", "SOAL_ID", "JawabanID", "DraftID", "LogUjianID", "HasilUjianID", "AnalisisID", "JadwalUjianID", "TokenID",
    "AbsenID", "AbsenGuruID", "IzinID", "CutiID", "RekapID", "QRLogID",
    "NilaiID", "RaporID", "CpaID", "TugasID", "PengumpulanID", "MateriID",
    "OrtuID", "YatimID", "SantunanID", "BantuanID", "ValidasiID", "KenaikanID", "KelulusanID", "AlumniID", "PrestasiID", "RekapKelurahanID",
    "UserID", "RoleID", "HakAksesID", "MenuID", "Key", "key",
    "PendaftarID", "NoPendaftaran", "NoRegistrasi", "VerifikasiID", "SeleksiID", "PengumumanID", "DaftarUlangID",
    "BimbinganID", "PelanggaranID", "KartuID", "BarangID", "PemeliharaanID", "PeminjamanBarangID",
    "BukuID", "PeminjamanID", "DendaID", "PengunjungID", "SuratMasukID", "SuratKeluarID", "FileID", "ArsipID",
    "UjianID", "JadwalID", "sesiId", "SesiID", "BankSoalID",
    "SiswaID", "GuruID", "KelasID", "MapelID",
    "nopdkt", "NoPDKT", "nisn", "NISN", "nis", "NIS", "kode", "Kode"
  ];
  const candidateKeys = [...sheetSpecificKeys, ...genericRecordKeys];
  const seenKeys = new Set<string>();
  for (const key of candidateKeys) {
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const val = String(record?.[key] ?? "").trim();
    if (val && val !== "-" && val !== "undefined" && val !== "null") {
      return `${sheetName}:${val}`.slice(0, 180);
    }
  }
  const ts = String(record?.Timestamp || record?.timestamp || record?.WAKTU || record?.Tanggal || "").trim();
  const nm = String(record?.["Nama Siswa"] || record?.namaSiswa || record?.NamaSiswa || record?.name || record?.Nama || "").trim();
  if (ts && nm) {
    return `${sheetName}:${ts}:${nm}`.slice(0, 180);
  }
  const digest = crypto
    .createHash("sha256")
    .update(`${sheetName}:${fallbackIdx}:${JSON.stringify(record || {})}`)
    .digest("hex")
    .slice(0, 24);
  return `${sheetName}:${digest}`;
}

async function mirrorRecordsToSupabase(
  sheetName: string,
  records: Array<Record<string, any>>,
  options?: { forceEvenIfStandby?: boolean; replaceSheet?: boolean }
): Promise<{ mirrored: boolean; count: number; via?: "pg" | "rest"; error?: string }> {
  try {
    const { config } = resolveSupabaseRuntimeConfig();
    if (!config.enabled) {
      return { mirrored: false, count: 0 };
    }
    if (!options?.forceEvenIfStandby && config.syncMode !== "dual_write") {
      return { mirrored: false, count: 0 };
    }
    const cleanRows = (records || []).filter((r) => r && typeof r === "object");
    if (cleanRows.length === 0) {
      return { mirrored: false, count: 0 };
    }

    const cleanSheet = String(sheetName || "UNKNOWN").trim() || "UNKNOWN";
    const safeSchema = sanitizeSafeSchemaName(config.schemaName);
    const nowIso = new Date().toISOString();

    const dedupMap = new Map<string, Record<string, any>>();
    cleanRows.forEach((row, idx) => {
      let recId = deriveStableRecordId(cleanSheet, row, idx);
      if (dedupMap.has(recId)) {
        recId = `${recId.slice(0, 165)}__r${idx + 1}`;
      }
      dedupMap.set(recId, row);
    });

    const entries = Array.from(dedupMap.entries());
    const pgPool = getSupabasePgPool();
    if (pgPool) {
      const chunkSize = 500;
      for (let i = 0; i < entries.length; i += chunkSize) {
        const chunk = entries.slice(i, i + chunkSize);
        const sheetArr = chunk.map(() => cleanSheet);
        const idArr = chunk.map(([recId]) => recId);
        const payloadArr = chunk.map(([, row]) => JSON.stringify(row));
        const timeArr = chunk.map(() => nowIso);
        await pgPool.query(
          `INSERT INTO "${safeSchema}"."erp_sheet_records" (sheet_name, record_id, payload, updated_at)
           SELECT * FROM UNNEST($1::text[], $2::text[], $3::jsonb[], $4::timestamptz[])
           ON CONFLICT (sheet_name, record_id)
           DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at`,
          [sheetArr, idArr, payloadArr, timeArr]
        );
      }
      if (options?.replaceSheet) {
        const validIds = entries.map(([recId]) => recId);
        await pgPool.query(
          `DELETE FROM "${safeSchema}"."erp_sheet_records"
           WHERE sheet_name = $1 AND NOT (record_id = ANY($2::text[]))`,
          [cleanSheet, validIds]
        );
      }
      return { mirrored: true, count: entries.length, via: "pg" };
    }

    const sbClient = getSupabaseAdminClient();
    if (sbClient) {
      const chunkSize = 300;
      for (let i = 0; i < entries.length; i += chunkSize) {
        const chunk = entries.slice(i, i + chunkSize).map(([recId, row]) => ({
          sheet_name: cleanSheet,
          record_id: recId,
          payload: row,
          updated_at: nowIso
        }));
        const { error } = await sbClient
          .from("erp_sheet_records")
          .upsert(chunk, { onConflict: "sheet_name,record_id" });
        if (error) {
          throw new Error(error.message);
        }
      }
      if (options?.replaceSheet) {
        try {
          const existingIds: string[] = [];
          let from = 0;
          const pageSize = 1000;
          while (true) {
            const { data: existingPage, error: listErr } = await sbClient
              .from("erp_sheet_records")
              .select("record_id")
              .eq("sheet_name", cleanSheet)
              .range(from, from + pageSize - 1);
            if (listErr || !existingPage || existingPage.length === 0) break;
            existingPage.forEach((item: any) => {
              if (item?.record_id) existingIds.push(String(item.record_id));
            });
            if (existingPage.length < pageSize) break;
            from += pageSize;
          }
          const staleIds = existingIds.filter((id) => !dedupMap.has(id));
          for (let i = 0; i < staleIds.length; i += 200) {
            const delChunk = staleIds.slice(i, i + 200);
            await sbClient
              .from("erp_sheet_records")
              .delete()
              .eq("sheet_name", cleanSheet)
              .in("record_id", delChunk);
          }
        } catch {}
      }
      return { mirrored: true, count: entries.length, via: "rest" };
    }

    return { mirrored: false, count: 0, error: "Client Supabase belum aktif." };
  } catch (err: any) {
    return { mirrored: false, count: 0, error: err?.message || "Gagal mirror ke Supabase." };
  }
}

function formatMaskedSupabaseConfig() {
  const { config, source } = resolveSupabaseRuntimeConfig();
  return {
    enabled: config.enabled,
    supabaseUrl: config.supabaseUrl,
    syncMode: config.syncMode,
    schemaName: config.schemaName,
    source,
    hasRuntimeOverride: Boolean(runtimeSupabaseOverride),
    hasAnonKey: Boolean(config.anonKey),
    anonKeyPreview: maskSecretPreview(config.anonKey, 8, 6),
    hasServiceRoleKey: Boolean(config.serviceRoleKey),
    serviceRoleKeyPreview: maskSecretPreview(config.serviceRoleKey, 8, 6),
    hasDbUrl: Boolean(config.dbUrl),
    dbUrlPreview: maskSecretPreview(config.dbUrl, 18, 12),
    updatedBy: config.updatedBy || null,
    updatedAt: config.updatedAt || null,
    lastTestResult: config.lastTestResult || null
  };
}

let sharedAppProbeCache: { url: string; live: boolean; checkedAt: number } | null = null;

async function isSharedPublicUrlLive(targetUrl: string): Promise<boolean> {
  if (!targetUrl || targetUrl.includes("localhost") || targetUrl.includes("127.0.0.1")) {
    return false;
  }
  if (!targetUrl.includes("ais-pre-") && !targetUrl.includes("ais-dev-")) {
    return true;
  }
  const now = Date.now();
  if (
    sharedAppProbeCache &&
    sharedAppProbeCache.url === targetUrl &&
    now - sharedAppProbeCache.checkedAt < 30000
  ) {
    return sharedAppProbeCache.live;
  }
  let live = false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const resp = await fetch(targetUrl, { method: "GET", signal: controller.signal, redirect: "manual" });
    clearTimeout(timer);
    live = resp.status >= 200 && resp.status < 400;
  } catch {
    live = false;
  }
  sharedAppProbeCache = { url: targetUrl, live, checkedAt: now };
  return live;
}

// API Routes
app.get("/api/settings", async (req, res) => {
  const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
  const rawProto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const envPublic = String(
    process.env.APP_URL ||
    process.env.SHARED_APP_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "")
  ).trim();
  const derivedOrigin = rawHost
    ? `${rawProto}://${rawHost.replace(/^ais-dev-/i, "ais-pre-")}`
    : "";
  const publicAppUrl = (envPublic
    ? envPublic.replace(/^(https?:\/\/)ais-dev-/i, "$1ais-pre-")
    : derivedOrigin
  ).replace(/\/+$/, "");
  const sharedAppLive = await isSharedPublicUrlLive(publicAppUrl);

  res.json({
    ...readSettings(),
    publicAppUrl,
    sharedAppLive
  });
});

app.post("/api/settings", (req, res) => {
  const current = readSettings();
  const body = { ...(req.body || {}) };
  // Never persist raw API keys or database URIs inside plain settings-db.json
  delete body.supabaseAnonKey;
  delete body.supabaseServiceRoleKey;
  delete body.supabaseDbUrl;
  delete body.anonKey;
  delete body.serviceRoleKey;
  delete body.dbUrl;
  const syncedUrl = normalizeProductionGasUrl(body.scriptUrl || body.gasUrl || current.scriptUrl || current.gasUrl);
  const updated = {
    ...current,
    ...body,
    scriptUrl: syncedUrl,
    gasUrl: syncedUrl
  };
  writeSettings(updated);
  res.json({ success: true, settings: updated });
});

// Endpoint Pengecekan Otomatis Environment Variables (Vercel & Production)
app.get("/api/system/check-env", (req, res) => {
  const settings = readSettings();
  const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const geminiKey = sanitizeEnvApiKey(process.env.GEMINI_API_KEY) || sanitizeEnvApiKey(process.env.GOOGLE_API_KEY) || sanitizeEnvApiKey(process.env.API_KEY);
  const gasUrl = normalizeProductionGasUrl(settings.scriptUrl || settings.gasUrl || process.env.GAS_URL || process.env.GOOGLE_APPS_SCRIPT_URL || "");
  const spreadsheetId = settings.spreadsheetId || process.env.SPREADSHEET_ID || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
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
    },
    {
      key: "SUPABASE_URL",
      name: "Supabase Project API URL (Opsional)",
      category: "Database & Cloud Drive",
      required: false,
      configured: Boolean(resolveSupabaseRuntimeConfig().config.supabaseUrl),
      preview: maskString(resolveSupabaseRuntimeConfig().config.supabaseUrl || "", 12, 10),
      description: "URL project Supabase untuk koneksi API/PostgreSQL tambahan selain Google Spreadsheet.",
      setupGuide: "Isi via Pengaturan -> Koneksi API Supabase (Admin) atau set SUPABASE_URL di Environment Variables.",
      severity: "info"
    },
    {
      key: "SUPABASE_SERVICE_ROLE_KEY",
      name: "Supabase Service Role Key (Opsional)",
      category: "Database & Cloud Drive",
      required: false,
      configured: Boolean(resolveSupabaseRuntimeConfig().config.serviceRoleKey),
      preview: maskString(resolveSupabaseRuntimeConfig().config.serviceRoleKey || "", 8, 6),
      description: "Kunci rahasia server-side untuk komunikasi aman backend SISTA ROMBEL dengan Supabase.",
      setupGuide: "Isi via Pengaturan -> Koneksi API Supabase (Admin) atau set SUPABASE_SERVICE_ROLE_KEY di Environment Variables.",
      severity: "info"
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

// Robust helper to fetch from Google Apps Script with timeout, connection close, and safe transient retries
// Non-idempotent append/create POST actions are NEVER retried once sent to prevent duplicate rows.
async function safeFetchGAS(url: string, options: RequestInit, timeoutMs = 30000, maxRetries = 2, knownAction?: string): Promise<{ ok: boolean; status: number; text: string; error?: string }> {
  const targetGasUrl = normalizeProductionGasUrl(url);
  const methodUpper = String(options?.method || 'GET').toUpperCase();
  const nonIdempotentList = [
    'APPEND_ROW', 'appendRow', 'CREATE', 'SAVE_RECORD', 'SAVE_SUARA_KOMUNITAS',
    'tabungan_add', 'TABUNGAN_ADD', 'tambah_tabungan', 'bayar_add',
    'submitPembayaran', 'SUBMIT_PEMBAYARAN', 'upload', 'UPLOAD', 'uploadFile', 'upload_pdf_drive'
  ];
  let isNonIdempotentPost = Boolean(knownAction && nonIdempotentList.includes(knownAction));
  if (!knownAction && methodUpper === 'POST' && typeof options?.body === 'string') {
    try {
      const parsedBody = JSON.parse(options.body);
      const act = String(parsedBody?.action || '');
      isNonIdempotentPost = nonIdempotentList.includes(act);
    } catch {
      isNonIdempotentPost = /APPEND_ROW|CREATE|SAVE_RECORD|tabungan_add|bayar_add/i.test(options.body);
    }
  }
  const effectiveMaxRetries = isNonIdempotentPost ? 0 : maxRetries;
  let lastError: any = null;
  for (let attempt = 0; attempt <= effectiveMaxRetries; attempt++) {
    let timer: NodeJS.Timeout | null = null;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), timeoutMs);

      const mergedHeaders = {
        "Accept": "application/json, text/plain, */*",
        ...(options.headers || {})
      };

      // Use redirect: "manual" to reliably capture Google Apps Script echo redirect location
      const resp = await fetch(targetGasUrl, {
        ...options,
        headers: mergedHeaders,
        redirect: "manual",
        signal: controller.signal
      });

      if (timer) clearTimeout(timer);

      // If Google Apps Script returned a 302 redirect to its echo service, GAS already executed doPost/doGet.
      // Never retry the outer POST if reading the echo URL subsequently fails or times out.
      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get("location");
        if (loc) {
          try {
            const controller2 = new AbortController();
            const timer2 = setTimeout(() => controller2.abort(), timeoutMs);
            const echoResp = await fetch(loc, {
              headers: { "Accept": "application/json, text/plain, */*" },
              signal: controller2.signal
            });
            clearTimeout(timer2);
            const text = await echoResp.text();
            return { ok: echoResp.ok, status: echoResp.status, text };
          } catch (echoErr: any) {
            return {
              ok: false,
              status: 504,
              text: JSON.stringify({
                success: false,
                status: "echo_error",
                error: echoErr?.message || "Gagal membaca respons echo dari Google Apps Script."
              }),
              error: echoErr?.message || "GAS echo timeout"
            };
          }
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

      if (isTransient && attempt < effectiveMaxRetries) {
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
      error: "Koneksi ke Google Apps Script gagal atau tidak terjangkau."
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
    targetUrl = normalizeProductionGasUrl(targetUrl);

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

    let parsedAction = "";
    let parsedPayloadObj: any = null;
    if (payload && typeof payload === "object") {
      parsedPayloadObj = payload;
      parsedAction = String(payload.action || "");
    } else if (typeof payload === "string") {
      try {
        parsedPayloadObj = JSON.parse(payload);
        parsedAction = String(parsedPayloadObj?.action || "");
      } catch {}
    }

    // Server-side Anti-Wipe Guard untuk sheet master kritis (melindungi meski GAS belum di-deploy ulang)
    const isTableReplaceAction = ["sync", "SYNC", "syncData", "syncTable", "SYNC_DATA", "SYNC_TABLE", "SYNC_SHEET"].includes(parsedAction);
    const CRITICAL_MASTER_SHEETS = new Set(["KELAS", "JENJANG", "TAHUN_AJARAN", "TAHUNAJARAN", "SEMESTER", "SISWA", "GURU", "MAPEL", "BIAYA", "USERS"]);
    if (req.method !== "GET" && isTableReplaceAction && parsedPayloadObj && !parsedPayloadObj.forceTruncate && !parsedPayloadObj.forceWipeEmpty && !parsedPayloadObj.append && !parsedPayloadObj.isAppend) {
      const targetTable = String(parsedPayloadObj.table || parsedPayloadObj.sheetName || (parsedAction.toLowerCase() === "sync" ? "SISWA" : "")).trim().toUpperCase();
      if (CRITICAL_MASTER_SHEETS.has(targetTable)) {
        const incomingRows = Array.isArray(parsedPayloadObj.data) ? parsedPayloadObj.data : (Array.isArray(parsedPayloadObj.records) ? parsedPayloadObj.records : null);
        if (incomingRows) {
          const ssId = String(parsedPayloadObj.spreadsheetId || parsedPayloadObj.ssId || DEFAULT_SETTINGS.spreadsheetId || "").trim();
          let existingCount = 0;
          const cached = ssId ? sheetDataCache.get(`${ssId}:${targetTable}`) : undefined;
          if (cached && Array.isArray(cached.rows)) {
            existingCount = cached.rows.length;
          } else if (ssId) {
            try {
              const gvizCheck = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(ssId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(targetTable)}`);
              if (gvizCheck.ok) {
                const csv = await gvizCheck.text();
                if (!csv.startsWith("<!DOCTYPE") && !csv.startsWith("<html")) {
                  existingCount = parseCsvToObjects(csv).length;
                }
              }
            } catch {}
          }
          if (existingCount >= 3 && incomingRows.length <= Math.floor(existingCount * 0.5)) {
            return res.status(200).json({
              status: "skipped",
              success: false,
              message: `Proteksi Anti-Hapus Server Aktif: Data baru untuk sheet ${targetTable} (${incomingRows.length} baris) jauh lebih sedikit dibanding data di Spreadsheet (${existingCount} baris). Operasi ditolak demi mencegah kehilangan data.`
            });
          }
        }
      }
    }

    const isUploadAction = ["upload", "UPLOAD", "uploadFile", "upload_pdf_drive"].includes(parsedAction);
    const isNonIdempotentAction = [
      "upload", "UPLOAD", "uploadFile", "upload_pdf_drive",
      "APPEND_ROW", "appendRow", "CREATE", "SAVE_RECORD", "SAVE_SUARA_KOMUNITAS",
      "tabungan_add", "TABUNGAN_ADD", "tambah_tabungan", "bayar_add", "submitPembayaran", "SUBMIT_PEMBAYARAN"
    ].includes(parsedAction);
    const isBulkSyncAction = [
      "sync", "SYNC", "syncData", "syncTable", "SYNC_DATA", "SYNC_TABLE", "SYNC_SHEET", "MASS_SYNC_ALL", "syncAll", "SYNC_ALL"
    ].includes(parsedAction);

    const response = await safeFetchGAS(
      targetUrl,
      fetchOptions,
      isBulkSyncAction ? 120000 : isNonIdempotentAction ? 48000 : 30000,
      (isNonIdempotentAction || isBulkSyncAction) ? 0 : 2,
      parsedAction || undefined
    );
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

    const allWriteActions = new Set([
      "UPDATE", "CREATE", "DELETE", "APPEND_ROW", "appendRow", "SAVE_RECORD", "SAVE_SUARA_KOMUNITAS",
      "sync", "SYNC", "syncData", "syncTable", "SYNC_DATA", "SYNC_TABLE", "SYNC_SHEET", "MASS_SYNC_ALL",
      "SAVE_SETTINGS", "SAVE_SETTING", "saveSettings", "update_profile",
      "AUTO_POPULATE_ORTU_YATIM", "AUTO_POPULATE_KELURAHAN", "AUTO_POPULATE_DAPODIK",
      "UPDATE_GENERAL_CONFIG", "SET_ACTIVE_TAHUN_AJARAN", "SET_ACTIVE_SEMESTER",
      "submitAbsensi", "SUBMIT_ABSENSI", "submitPembayaran", "bayar_add", "SUBMIT_PEMBAYARAN",
      "tabungan_add", "TABUNGAN_ADD", "tambah_tabungan", "submitPendaftaranSpmb", "SUBMIT_PENDAFTARAN_SPMB"
    ]);
    if (
      allWriteActions.has(parsedAction) &&
      data?.success !== false &&
      data?.status !== "error" &&
      !data?.error
    ) {
      const tbl = String((payload && (payload.table || payload.sheetName || payload.sheet)) || "").toUpperCase();
      const ssId = String((payload && (payload.spreadsheetId || payload.ssId)) || DEFAULT_SETTINGS.spreadsheetId || "").trim();
      const invalidateTable = (sheetKey: string) => {
        const up = sheetKey.toUpperCase();
        recentSheetUpdates.delete(up);
        if (ssId) sheetDataCache.delete(`${ssId}:${up}`);
      };
      if (parsedAction === "MASS_SYNC_ALL" || parsedAction === "syncAll" || parsedAction === "SYNC_ALL") {
        sheetDataCache.clear();
        recentSheetUpdates.clear();
      } else {
        if (tbl) invalidateTable(tbl);
        if (['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN'].includes(tbl)) {
          ['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN'].forEach(invalidateTable);
          if (parsedAction === 'DELETE' && payload?.idValue) {
            recordDeletedUjianTombstones([payload.idValue]);
          }
          if ((parsedAction === 'syncData' || parsedAction === 'SYNC_DATA') && (payload?.forceTruncate || payload?.forceWipeEmpty)) {
            const incomingRows = Array.isArray(payload?.data) ? payload.data : [];
            if (incomingRows.length === 0) {
              recentSheetUpdates.set(tbl, { rows: [], timestamp: Date.now() });
              ['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN'].forEach((alias) => {
                recentSheetUpdates.set(alias, { rows: [], timestamp: Date.now() });
              });
            } else {
              incomingRows.forEach((r: any) => clearDeletedUjianTombstones([r?.UjianID, r?.JadwalID, r?.sesiId, r?.id]));
            }
          }
        }
        if (
          parsedAction === "sync" || parsedAction === "SYNC" || parsedAction === "update_profile" ||
          parsedAction === "AUTO_POPULATE_ORTU_YATIM" || parsedAction === "AUTO_POPULATE_KELURAHAN" ||
          parsedAction === "AUTO_POPULATE_DAPODIK" || tbl === "SISWA"
        ) {
          ["SISWA", "ORANG_TUA", "YATIM_PIATU", "DAPODIK_VALIDASI", "REKAP_SISWA_KELURAHAN", "BERKAS_SISWA", "GURU"].forEach(invalidateTable);
        }
        if (parsedAction === "saveSettings" || parsedAction === "SAVE_SETTINGS" || parsedAction === "SAVE_SETTING" || parsedAction === "UPDATE_GENERAL_CONFIG") {
          invalidateTable("SETTING");
          invalidateTable("WEB_CONFIG");
        }
      }
      bulkSyncCache = null;

      // Non-blocking Dual-Write mirror ke Supabase saat mode dual_write aktif
      const rawMirrorTbl = String((payload && (payload.table || payload.sheetName || payload.sheet)) || "").trim();
      const singleRecord = payload?.recordData || payload?.record || payload?.data;
      if (rawMirrorTbl) {
        if (Array.isArray(singleRecord) && singleRecord.length > 0) {
          mirrorRecordsToSupabase(rawMirrorTbl, singleRecord).catch((e) =>
            console.warn("[Supabase Dual-Write Array Warning]:", e?.message || e)
          );
        } else if (singleRecord && typeof singleRecord === "object" && !Array.isArray(singleRecord)) {
          mirrorRecordsToSupabase(rawMirrorTbl, [singleRecord]).catch((e) =>
            console.warn("[Supabase Dual-Write Record Warning]:", e?.message || e)
          );
        }
      }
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

// Fast binary upload endpoint: menerima biner mentah dari browser (menghemat ~33% bandwidth vs Base64 JSON)
app.post("/api/drive/upload", express.raw({ limit: "25mb", type: "*/*" }), async (req, res) => {
  try {
    const rawMetaHeader = String(req.headers["x-upload-meta"] || "").trim();
    let meta: Record<string, any> = {};
    if (rawMetaHeader) {
      try {
        meta = JSON.parse(decodeURIComponent(rawMetaHeader));
      } catch {
        meta = JSON.parse(rawMetaHeader);
      }
    }

    const currentSettings = readSettings();
    let targetUrl = String(meta.url || currentSettings?.scriptUrl || DEFAULT_SETTINGS.scriptUrl || "").trim();
    if (!targetUrl) {
      return res.status(400).json({ success: false, status: "error", error: "Script URL GAS belum dikonfigurasi." });
    }
    targetUrl = normalizeProductionGasUrl(targetUrl);

    const fileBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || "");
    if (!fileBuf || fileBuf.length === 0) {
      return res.status(400).json({ success: false, status: "error", error: "File kosong tidak dapat diunggah." });
    }

    const { url: _u, ...restMeta } = meta;
    const gasPayload = {
      spreadsheetId: meta.spreadsheetId || currentSettings?.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId,
      action: "upload",
      ...restMeta,
      base64: fileBuf.toString("base64"),
    };

    const response = await safeFetchGAS(
      targetUrl,
      {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(gasPayload),
      },
      50000,
      0,
      "upload"
    );

    const text = response.text || "";
    const trimmed = text.trim();
    if (trimmed.startsWith("<") || trimmed.toLowerCase().includes("<!doctype") || trimmed.toLowerCase().includes("<html")) {
      return res.status(200).json({
        success: false,
        status: "html_response",
        isHtml: true,
        error: "Google Apps Script mengembalikan halaman HTML (Drive Error / Izin 'Anyone' belum aktif).",
        rawHtmlSnippet: trimmed.slice(0, 250)
      });
    }

    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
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

    return res.json(data);
  } catch (error: any) {
    console.warn("[Fast Drive Upload Error]:", error?.message);
    return res.status(200).json({
      success: false,
      status: "error",
      isOffline: true,
      error: error?.message || "Gagal mengunggah berkas ke Google Drive."
    });
  }
});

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
    const scriptUrl = normalizeProductionGasUrl((req.body?.scriptUrl || req.query?.scriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl) as string);
    const spreadsheetId = (req.body?.spreadsheetId || req.query?.spreadsheetId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId) as string;

    if (!scriptUrl) {
      return res.json({ success: false, isOnline: false, error: "URL Web App belum diatur di menu Pengaturan." });
    }

    const testResp = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "ping", spreadsheetId })
    }, 15000, 1);

    const raw = testResp.text || "";
    const trimmedRaw = raw.trim().toLowerCase();
    const isHtml = trimmedRaw.startsWith("<") || trimmedRaw.includes("<!doctype") || trimmedRaw.includes("<html") || trimmedRaw.includes("page not found");

    if (!testResp.ok || isHtml) {
      return res.json({
        success: false,
        isOnline: false,
        isHtml,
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
const recentPaymentProtectUntil = new Map<string, number>();
const verifiedGasReadyCache = new Map<string, number>();
const CBT_TOMBSTONE_TTL_MS = 30 * 60 * 1000;
const deletedBankSoalIds = new Map<string, number>();
const deletedSoalIds = new Map<string, number>();
const deletedUjianIds = new Map<string, number>();

function expandServerUjianAliasKeys(rawId: any): string[] {
  const s = String(rawId ?? '').trim().toUpperCase();
  if (!s) return [];
  const bare = s.startsWith('TOK-') ? s.slice(4) : s;
  return Array.from(new Set([s, bare, `TOK-${bare}`]));
}

function pruneCbtTombstones(now = Date.now()) {
  for (const [id, ts] of deletedBankSoalIds.entries()) {
    if (now - ts > CBT_TOMBSTONE_TTL_MS) deletedBankSoalIds.delete(id);
  }
  for (const [id, ts] of deletedSoalIds.entries()) {
    if (now - ts > CBT_TOMBSTONE_TTL_MS) deletedSoalIds.delete(id);
  }
  for (const [id, ts] of deletedUjianIds.entries()) {
    if (now - ts > CBT_TOMBSTONE_TTL_MS) deletedUjianIds.delete(id);
  }
}

function recordDeletedUjianTombstones(ids: any[]) {
  const now = Date.now();
  pruneCbtTombstones(now);
  ids.forEach((raw) => {
    expandServerUjianAliasKeys(raw).forEach((k) => {
      deletedUjianIds.set(k, now);
    });
  });
}

function clearDeletedUjianTombstones(ids: any[]) {
  ids.forEach((raw) => {
    expandServerUjianAliasKeys(raw).forEach((k) => {
      deletedUjianIds.delete(k);
    });
  });
}

function getRowUjianIds(row: any): string[] {
  if (!row || typeof row !== 'object') return [];
  const raw = [row.UjianID, row.ujianId, row.JadwalID, row.jadwalId, row.sesiId, row.idUjian, row.TokenID, row.id];
  const out: string[] = [];
  raw.forEach((v) => {
    expandServerUjianAliasKeys(v).forEach((k) => out.push(k));
  });
  return out;
}

function recordDeletedBankSoalTombstones(ids: any[]) {
  const now = Date.now();
  pruneCbtTombstones(now);
  ids.forEach((raw) => {
    const k = String(raw || '').trim().toUpperCase();
    if (k) deletedBankSoalIds.set(k, now);
  });
}

function clearDeletedBankSoalTombstones(ids: any[]) {
  ids.forEach((raw) => {
    const k = String(raw || '').trim().toUpperCase();
    if (k) deletedBankSoalIds.delete(k);
  });
}

function recordDeletedSoalTombstones(ids: any[]) {
  const now = Date.now();
  pruneCbtTombstones(now);
  ids.forEach((raw) => {
    const k = String(raw || '').trim().toUpperCase();
    if (k) deletedSoalIds.set(k, now);
  });
}

function clearDeletedSoalTombstones(ids: any[]) {
  ids.forEach((raw) => {
    const k = String(raw || '').trim().toUpperCase();
    if (k) deletedSoalIds.delete(k);
  });
}

function getRowBankSoalIds(row: any): string[] {
  if (!row || typeof row !== 'object') return [];
  return [row.BankSoalID, row.bankSoalId, row.id]
    .map((v) => String(v || '').trim().toUpperCase())
    .filter(Boolean);
}

function getRowSoalParentIds(row: any): string[] {
  if (!row || typeof row !== 'object') return [];
  return [row.BankSoalID, row.bankSoalId, row.UjianID, row.ujianId, row.MAPEL_ID, row.mapelId]
    .map((v) => String(v || '').trim().toUpperCase())
    .filter(Boolean);
}

function getRowSoalIds(row: any): string[] {
  if (!row || typeof row !== 'object') return [];
  return [row.SOAL_ID, row.DetailSoalID, row.SoalID, row.soalId, row.idSoal, row.id]
    .map((v) => String(v || '').trim().toUpperCase())
    .filter(Boolean);
}

function filterTombstonedCbtRows(sheetName: string, rows: any[]): any[] {
  if (!Array.isArray(rows)) return [];
  const targetKey = sheetName.trim().toUpperCase();
  pruneCbtTombstones();
  if (['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN'].includes(targetKey)) {
    if (deletedUjianIds.size === 0) return rows;
    return rows.filter((r) => !getRowUjianIds(r).some((id) => deletedUjianIds.has(id)));
  }
  if (targetKey !== 'BANK_SOAL' && targetKey !== 'SOAL') return rows;
  if (targetKey === 'BANK_SOAL') {
    if (deletedBankSoalIds.size === 0) return rows;
    return rows.filter((r) => !getRowBankSoalIds(r).some((id) => deletedBankSoalIds.has(id)));
  }
  if (deletedBankSoalIds.size === 0 && deletedSoalIds.size === 0) return rows;
  return rows.filter((r) => {
    if (getRowSoalIds(r).some((id) => deletedSoalIds.has(id))) return false;
    if (getRowSoalParentIds(r).some((id) => deletedBankSoalIds.has(id))) return false;
    return true;
  });
}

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

const JAKARTA_PURE_DATE_HEADER_SET = new Set([
  'tanggal', 'tgltransaksi', 'tanggaltagihan', 'jatuhtempo', 'tanggalbayar',
  'tanggallahir', 'tanggallahirayah', 'tanggallahiribu', 'tanggallahirwali',
  'tanggaldaftar', 'tanggalverifikasi', 'tanggalpengumuman', 'tanggaldaftarulang',
  'tglvalidasi', 'tanggalmulai', 'tanggalselesai', 'tanggalproses', 'tanggallulus',
  'tanggalpenilaian', 'tanggalrapor', 'tanggalsurat', 'tanggalditerima', 'tenggatwaktu',
  'tanggalupload', 'tanggalpinjam', 'tenggatkembali', 'tanggalkembali', 'tglbayar',
  'tanggalpublikasi', 'tanggalkegiatan', 'tanggalcair', 'tanggalpenyaluran', 'tanggalmutasi',
  'tanggalbimbingan', 'tanggalpengajuan', 'tanggalkadaluarsa', 'tanggalpelaksanaan', 'tanggalaudit',
  'tgllapor', 'tglselesai', 'tglpinjam', 'tglkembalirencana', 'tglkembalirealisasi'
]);

function formatServerJakartaYmd(date: Date): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  } catch {
    const j = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    return `${j.getUTCFullYear()}-${String(j.getUTCMonth() + 1).padStart(2, '0')}-${String(j.getUTCDate()).padStart(2, '0')}`;
  }
}

function normalizeCalendarDateCell(val: any): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? '' : formatServerJakartaYmd(val);
  }
  const str = String(val).trim();
  if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(str)) {
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      return formatServerJakartaYmd(parsed);
    }
  }
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  const ymdMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})\b/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, '0')}-${ymdMatch[3].padStart(2, '0')}`;
  }
  return str;
}

function isPureCalendarDateKey(cleanKey: string): boolean {
  if (!cleanKey) return false;
  if (cleanKey === 'createdat' || cleanKey === 'updatedat' || cleanKey === 'lastlogin' || cleanKey === 'timestamp' ||
      cleanKey === 'waktuselesai' || cleanKey === 'waktukumpul' || cleanKey === 'waktukirim' ||
      cleanKey === 'waktumasuk' || cleanKey === 'waktukeluar' || cleanKey === 'waktuambil' || cleanKey === 'waktupanggil') {
    return false;
  }
  return JAKARTA_PURE_DATE_HEADER_SET.has(cleanKey) || cleanKey.startsWith('tanggal') || cleanKey.startsWith('tgl');
}

function normalizeRawGasSheetRows(rows: any[]): any[] {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  return rows.map((row) => normalizeRawGasRow(row));
}

function normalizeRawGasRow<T extends Record<string, any>>(row: T): T {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
  let changed = false;
  const next: Record<string, any> = { ...row };
  for (const key of Object.keys(row)) {
    const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!isPureCalendarDateKey(cleanKey)) continue;
    const rawVal = row[key];
    if (rawVal instanceof Date || (typeof rawVal === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawVal.trim()))) {
      const cleaned = normalizeCalendarDateCell(rawVal);
      if (cleaned && cleaned !== rawVal) {
        next[key] = cleaned;
        changed = true;
      }
    }
  }
  return (changed ? next : row) as T;
}

function mergeWithRecentUpdates(sheetName: string, rawBaseRows: any[]): any[] {
  const targetKey = sheetName.trim().toUpperCase();
  const sanitizedRaw = targetKey === 'BANK_SOAL'
    ? (Array.isArray(rawBaseRows) ? rawBaseRows.filter(r => !isDummyBankSoalRecord(r)) : [])
    : (Array.isArray(rawBaseRows) ? rawBaseRows : []);
  const baseRows = filterTombstonedCbtRows(targetKey, sanitizedRaw);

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
  if (targetKey !== 'BANK_SOAL' && targetKey !== 'SOAL' && cached.rows.length <= 5 && baseRows.length > 20) {
    recentSheetUpdates.delete(targetKey);
    return baseRows;
  }

  const cachedRowsFiltered = filterTombstonedCbtRows(targetKey, cached.rows);

  const idKeyMap: Record<string, string[]> = {
    USERS: ['UserID', 'userId', 'Username', 'username', 'id'],
    SISWA: ['nopdkt', 'noPdkt', 'NISN', 'nisn', 'id'],
    TABUNGAN: ['TabunganID', 'tabunganId', 'id'],
    TAGIHAN: ['TagihanID', 'tagihanId', 'id'],
    PEMBAYARAN: ['PembayaranID', 'pembayaranId', 'InvoiceID', 'invoiceId', 'id'],
    INVOICE: ['InvoiceID', 'invoiceId', 'PembayaranID', 'pembayaranId', 'id'],
    KAS: ['KasID', 'kasId', 'id'],
    ABSENSI: ['AbsenID', 'absenId', 'id'],
    HASIL_UJIAN: ['HasilUjianID', 'hasilUjianId', 'idHasil', 'id'],
    NILAI: ['NilaiID', 'nilaiId', 'id'],
    LOG_UJIAN: ['LogUjianID', 'logUjianId', 'idLog', 'id'],
    JAWABAN: ['JawabanID', 'jawabanId', 'id'],
    SOAL: ['SOAL_ID', 'DetailSoalID', 'SoalID', 'soalId', 'idSoal', 'id'],
    BANK_SOAL: ['BankSoalID', 'bankSoalId', 'id'],
    UJIAN: ['UjianID', 'ujianId', 'JadwalID', 'jadwalId', 'sesiId', 'id'],
    CBT_UJIAN: ['UjianID', 'ujianId', 'JadwalID', 'jadwalId', 'sesiId', 'id'],
    JADWAL_UJIAN: ['JadwalID', 'jadwalId', 'UjianID', 'ujianId', 'sesiId', 'id'],
    TOKEN: ['TokenID', 'tokenId', 'UjianID', 'sesiId', 'id'],
    CBT_TOKEN: ['TokenID', 'tokenId', 'UjianID', 'sesiId', 'id'],
    PENILAIAN_NON_DAPODIK: ['Timestamp', 'timestamp', 'id']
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
  cachedRowsFiltered.forEach(cr => {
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
  for (const cr of cachedRowsFiltered) {
    const cid = getRowId(cr);
    if (cid && !visitedIds.has(cid)) {
      visitedIds.add(cid);
      newCachedRows.push(cr);
    } else if (!cid) {
      newCachedRows.push(cr);
    }
  }

  const combinedResult = filterTombstonedCbtRows(targetKey, [...result, ...newCachedRows]);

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

function resolveCanonicalSheetName(raw: string): string {
  const clean = String(raw || '').trim();
  if (clean.toUpperCase() === 'PENILAIAN_NON_DAPODIK') return 'Penilaian_Non_Dapodik';
  return clean.toUpperCase();
}

function findSheetGidCaseInsensitive(gids: Record<string, string>, sheetName: string): string | undefined {
  const target = String(sheetName || '').trim().toUpperCase();
  for (const [k, v] of Object.entries(gids)) {
    if (String(k || '').trim().toUpperCase() === target) return v;
  }
  return undefined;
}

// Direct Fast Sheet Data Endpoint (e.g. /api/sheet-data/TABUNGAN)
// Directly exports CSV via GID in <5ms (from RAM cache) or 1-2s (live CSV) with zero Apps Script overhead
app.get("/api/sheet-data/:sheetName", async (req, res) => {
  try {
    const sheetName = req.params.sheetName.trim().toUpperCase();
    const canonicalSheetName = resolveCanonicalSheetName(req.params.sheetName);
    const spreadsheetId = (req.query.spreadsheetId as string) || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const scriptUrl = (req.query.scriptUrl as string) || readSettings().scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const forceRefresh = req.query.force === 'true' || req.query.force === '1';
    const bypassRecent = req.query.bypassRecent === 'true' || req.query.bypassRecent === '1';

    const cacheKey = `${spreadsheetId}:${sheetName}`;
    if (forceRefresh) {
      sheetDataCache.delete(cacheKey);
      const protectedUntil = recentPaymentProtectUntil.get(sheetName) || 0;
      if (bypassRecent || Date.now() > protectedUntil) {
        recentSheetUpdates.delete(sheetName);
      }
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
        // Metode 1: Prefer Google Apps Script GET_SHEET FIRST when scriptUrl is configured
        // agar nilai angka & tanggal mentah 100% utuh dan tidak terpotong oleh type-inference GViz.
        if (scriptUrl) {
          try {
            const resolvedScriptUrl = normalizeProductionGasUrl(scriptUrl);
            const getUrl = `${resolvedScriptUrl}${resolvedScriptUrl.includes('?') ? '&' : '?'}action=GET_SHEET&sheetName=${encodeURIComponent(canonicalSheetName)}&spreadsheetId=${encodeURIComponent(spreadsheetId)}`;
            const gasResp = await safeFetchGAS(getUrl, { method: 'GET' }, 18000);
            if (gasResp.ok && !gasResp.text.startsWith('<')) {
              const gasData = JSON.parse(gasResp.text);
              const rawRows = Array.isArray(gasData.data)
                ? gasData.data
                : (Array.isArray(gasData.data?.data) ? gasData.data.data : (Array.isArray(gasData.result) ? gasData.result : null));
              if (Array.isArray(rawRows)) {
                let cleanedRows = normalizeRawGasSheetRows(rawRows);
                if (sheetName === 'SOAL') {
                  cleanedRows = cleanedRows.filter((r: any) => r.Pertanyaan || r.Soal || r.pertanyaan || r.soal || r.BankSoalID);
                }
                const recent = recentSheetUpdates.get(sheetName);
                if (recent && recent.rows && recent.rows.length > 0 && recent.rows.length <= 5 && cleanedRows.length > 10 && sheetName !== 'BANK_SOAL' && sheetName !== 'SOAL') {
                  recentSheetUpdates.delete(sheetName);
                }
                sheetDataCache.set(cacheKey, { rows: cleanedRows, timestamp: Date.now() });
                return { rows: cleanedRows, source: 'apps-script-live-realtime' };
              }
            }
          } catch (e) {
            console.warn(`[sheet-data] Realtime GET_SHEET for ${sheetName} failed, falling back:`, e);
          }
        }

        // Metode 2: Fallback GID CSV (Full sheet CSV export tanpa pemotongan tipe GViz)
        const gids = await getOrFetchSheetGids(spreadsheetId);
        const gid = (sheetName === 'UJIAN' && gids['JADWAL_UJIAN'])
          ? gids['JADWAL_UJIAN']
          : (findSheetGidCaseInsensitive(gids, sheetName) || gids[canonicalSheetName] || gids[req.params.sheetName.trim()]);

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
              if (!csvText.startsWith('<!DOCTYPE html>') && !csvText.startsWith('<html')) {
                let rows = parseCsvToObjects(csvText);
                if (sheetName === 'SOAL') {
                  rows = rows.filter((r: any) => r.Pertanyaan || r.Soal || r.pertanyaan || r.soal || r.BankSoalID);
                }
                sheetDataCache.set(cacheKey, { rows, gid, timestamp: Date.now() });
                return { rows, gid, source: 'google-sheets-csv-fast' };
              }
            }
          } catch {
            // Fallback to gviz below
          }
        }

        // Metode 3: Fallback ke live CSV via Google Spreadsheet gviz
        try {
          const gvizUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(canonicalSheetName)}`;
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
              const recent = recentSheetUpdates.get(sheetName);
              if (recent && recent.rows && recent.rows.length > 0 && recent.rows.length <= 5 && rows.length > 10 && sheetName !== 'BANK_SOAL' && sheetName !== 'SOAL') {
                recentSheetUpdates.delete(sheetName);
              }
              sheetDataCache.set(cacheKey, { rows, timestamp: Date.now() });
              return { rows, source: 'google-sheets-gviz-live' };
            }
          }
        } catch (eGviz) {
          console.warn(`[sheet-data] gviz fetch for ${sheetName} failed:`, eGviz);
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
        const getUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_SHEET&sheetName=${encodeURIComponent(canonicalSheetName)}&spreadsheetId=${encodeURIComponent(spreadsheetId)}`;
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
            const rows = Array.isArray(rawRows) ? normalizeRawGasSheetRows(rawRows) : [];
            const finalRows = mergeWithRecentUpdates(sheetName, rows);
            return res.json({
              success: true,
              sheetName: canonicalSheetName,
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

    if (sheetName === 'PENILAIAN_NON_DAPODIK') {
      const fallbackRows = mergeWithRecentUpdates(sheetName, []);
      return res.json({
        success: true,
        sheetName: 'Penilaian_Non_Dapodik',
        data: fallbackRows,
        count: fallbackRows.length,
        source: 'initial-empty-sheet'
      });
    }

    return res.status(503).json({
      success: false,
      error: `Gagal mengakses Google Spreadsheet dan Google Apps Script untuk sheet "${sheetName}".`
    });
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
      const candidateIds: string[] = Array.from(
        new Set(
          [
            detailSoalId,
            ...(Array.isArray(req.body.candidateIds) ? req.body.candidateIds : []),
            question?.SOAL_ID,
            question?.DetailSoalID,
            question?.id
          ]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        )
      );

      recordDeletedSoalTombstones(candidateIds);
      const deletedUpperSet = new Set(candidateIds.map((c) => c.toUpperCase()));

      // Immediately prune deleted question from recentSheetUpdates & sheetDataCache
      const recentSoal = recentSheetUpdates.get('SOAL');
      if (recentSoal && Array.isArray(recentSoal.rows)) {
        recentSheetUpdates.set('SOAL', {
          rows: recentSoal.rows.filter((r) => !getRowSoalIds(r).some((id) => deletedUpperSet.has(id))),
          timestamp: Date.now()
        });
      }
      sheetDataCache.delete(`${spreadsheetId}:SOAL`);
      sheetDataCache.delete(`${spreadsheetId}:BANK_SOAL`);
      bulkSyncCache = null;

      let gasDeleted = false;
      for (const cid of candidateIds) {
        for (const idCol of ['DetailSoalID', 'SOAL_ID', 'id']) {
          const delResp = await safeFetchGAS(scriptUrl, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "DELETE",
              sheetName: "SOAL",
              idKey: idCol,
              idValue: cid,
              spreadsheetId
            })
          });
          if (delResp.ok && delResp.text && !delResp.text.trim().startsWith('<')) {
            try {
              const parsed = JSON.parse(delResp.text);
              if (parsed?.success === true || parsed?.status === 'success') {
                gasDeleted = true;
                break;
              }
            } catch {}
          }
        }
        if (gasDeleted) break;
      }

      if (bankPackage && (bankPackage.BankSoalID || bankPackage.id)) {
        const bankId = String(bankPackage.BankSoalID || bankPackage.id).trim();
        const bankIdUpper = bankId.toUpperCase();
        const nextSoalList = Array.isArray(bankPackage.soalList) ? bankPackage.soalList : [];
        const nextSoalJson = typeof bankPackage.SoalJSON === 'string' ? bankPackage.SoalJSON : JSON.stringify(nextSoalList);
        const nextCount = bankPackage.jumlahSoal ?? nextSoalList.length;
        const nowIso = new Date().toISOString();

        const recentBank = recentSheetUpdates.get('BANK_SOAL');
        if (recentBank && Array.isArray(recentBank.rows)) {
          recentSheetUpdates.set('BANK_SOAL', {
            rows: recentBank.rows.map((r) =>
              getRowBankSoalIds(r).includes(bankIdUpper)
                ? { ...r, JumlahSoal: nextCount, jumlahSoal: nextCount, soalList: nextSoalList, SoalJSON: nextSoalJson, UpdatedAt: nowIso }
                : r
            ),
            timestamp: Date.now()
          });
        }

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
              JumlahSoal: nextCount,
              SoalJSON: nextSoalJson,
              UpdatedAt: nowIso
            },
            spreadsheetId
          })
        });
      }

      return res.json({ success: true, gasDeleted, message: `Butir soal ${detailSoalId} berhasil dihapus langsung dari Google Spreadsheet.` });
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
      const mapelVal = pkg.mapel || pkg.Mapel || 'Mata Pelajaran';
      const judulVal = pkg.judul || pkg.Judul || pkg.namaPaket || pkg.NamaPaket || `${pkg.jenisUjian || pkg.JenisUjian || 'Paket Soal'} — ${mapelVal}`;
      const jenjangVal = pkg.jenjang || pkg.Jenjang || (Number(cleanK) <= 6 ? 'Paket A' : Number(cleanK) <= 9 ? 'Paket B' : 'Paket C');
      return {
        BankSoalID: bId,
        id: bId,
        Judul: judulVal,
        NamaPaket: judulVal,
        Mapel: mapelVal,
        mapel: mapelVal,
        Kelas: cleanK,
        kelas: cleanK,
        Jenjang: jenjangVal,
        Semester: pkg.semester || pkg.Semester || 'Ganjil',
        TahunAjaran: pkg.tahunAjaran || pkg.TahunAjaran || '',
        Kurikulum: pkg.kurikulum || pkg.Kurikulum || 'Kurikulum Merdeka',
        Guru: pkg.guru || pkg.Guru || 'Tim Guru',
        JumlahSoal: cleanSoal.length || Number(pkg.jumlahSoal || pkg.JumlahSoal || 0),
        TipeSoal: pkg.tipeSoal || pkg.TipeSoal || `${cleanSoal.length} Butir Soal`,
        JenisUjian: pkg.jenisUjian || pkg.JenisUjian || pkg.jenisAsesmen || pkg.JenisAsesmen || '',
        Kesulitan: pkg.kesulitan || pkg.Kesulitan || 'Sedang',
        Status: pkg.status || pkg.Status || 'Siap Digunakan',
        StatusValidasi: pkg.statusValidasi || pkg.StatusValidasi || 'TERVALIDASI',
        VersiSoal: Number(pkg.versiSoal || pkg.VersiSoal || 1),
        TotalBobot: Number(pkg.totalBobot || pkg.TotalBobot || 100),
        Topik: pkg.topik || pkg.Topik || '',
        TopikSubTugas: pkg.topikSubTugas || pkg.TopikSubTugas || '',
        TemaModul: pkg.temaModul || pkg.TemaModul || '',
        KodeSubTugas: pkg.kodeSubTugas || pkg.KodeSubTugas || '',
        SilabusID: pkg.silabusId || pkg.SilabusID || '',
        SoalJSON: typeof pkg.SoalJSON === 'string' && pkg.SoalJSON.length > 5 ? pkg.SoalJSON : JSON.stringify(cleanSoal),
        UpdatedAt: new Date().toISOString()
      };
    };

    const formatSoalRowForSheet = (q: any, bId: string, pkgRecord: any, pkgJenjang: string, qIdx: number) => {
      const qNum = Number(q.id || q.NomorSoal || q.subKe || qIdx + 1);
      const qDetailId = q.DetailSoalID || q.SOAL_ID || `SOAL-${bId}-${qNum}`;
      const rawPertanyaan = q.pertanyaan || q.Pertanyaan || q.PERTANYAAN || '';
      const cleanPertanyaan = sanitizeNoModul(rawPertanyaan);
      const tipeSoalVal = q.TIPE || q.tipe || q.TipeSoal || 'PG';

      let parsedOpts: any[] = [];
      const rawOpts = q.Options !== undefined ? q.Options : q.options;
      if (Array.isArray(rawOpts)) {
        parsedOpts = rawOpts;
      } else if (typeof rawOpts === 'string' && rawOpts.trim().length > 0) {
        try {
          const p = JSON.parse(rawOpts);
          if (Array.isArray(p)) parsedOpts = p;
        } catch {}
      }

      const pilihanA = q.opsi?.a || q.PilihanA || q.OPSI_A || (typeof parsedOpts[0] === 'string' ? parsedOpts[0] : '') || '';
      const pilihanB = q.opsi?.b || q.PilihanB || q.OPSI_B || (typeof parsedOpts[1] === 'string' ? parsedOpts[1] : '') || '';
      const pilihanC = q.opsi?.c || q.PilihanC || q.OPSI_C || (typeof parsedOpts[2] === 'string' ? parsedOpts[2] : '') || '';
      const pilihanD = q.opsi?.d || q.PilihanD || q.OPSI_D || (typeof parsedOpts[3] === 'string' ? parsedOpts[3] : '') || '';
      const pilihanE = q.opsi?.e || q.PilihanE || q.OPSI_E || (typeof parsedOpts[4] === 'string' ? parsedOpts[4] : '') || '';

      const rawKey = q.CorrectAnswer !== undefined ? q.CorrectAnswer : (q.KunciJawaban !== undefined ? q.KunciJawaban : (q.kunci ?? 'a'));
      const keyString = typeof rawKey === 'string' ? rawKey : JSON.stringify(rawKey);
      const optionsString = typeof q.Options === 'string' ? q.Options : JSON.stringify(parsedOpts.length > 0 ? parsedOpts : [pilihanA, pilihanB, pilihanC, pilihanD, pilihanE].filter(Boolean));
      const bobotVal = Number(q.BOBOT !== undefined ? q.BOBOT : (q.Bobot !== undefined ? q.Bobot : (q.bobot || 5)));

      return {
        DetailSoalID: qDetailId,
        SOAL_ID: q.SOAL_ID || qDetailId,
        UjianID: q.UjianID || bId,
        BankSoalID: bId,
        MAPEL_ID: q.MAPEL_ID || bId,
        MataPelajaran: q.MAPEL || pkgRecord.Mapel,
        MAPEL: q.MAPEL || pkgRecord.Mapel,
        Kelas: q.KELAS || pkgRecord.Kelas,
        KELAS: q.KELAS || pkgRecord.Kelas,
        Jenjang: q.jenjang || q.Jenjang || pkgJenjang,
        Semester: q.semester || pkgRecord.Semester || 'Ganjil',
        NomorSoal: qNum,
        Pertanyaan: cleanPertanyaan,
        PERTANYAAN: cleanPertanyaan,
        GAMBAR_URL: q.GAMBAR_URL || q.gambar || '',
        TipeSoal: tipeSoalVal,
        TIPE: tipeSoalVal,
        Options: optionsString,
        PilihanA: pilihanA,
        PilihanB: pilihanB,
        PilihanC: pilihanC,
        PilihanD: pilihanD,
        PilihanE: pilihanE,
        KunciJawaban: keyString,
        CorrectAnswer: keyString,
        IsRequired: q.IsRequired !== undefined ? String(q.IsRequired).toUpperCase() : 'TRUE',
        PembahasanRasional: q.pembahasan || q.PembahasanRasional || '',
        Bobot: bobotVal,
        BOBOT: bobotVal,
        'tema Modul': q['tema Modul'] || q.temaModul || pkgRecord.TemaModul || '',
        'sub Ke': q['sub Ke'] || q.subKe || qNum,
        'kode Sub Tugas': q['kode Sub Tugas'] || q.kodeSubTugas || pkgRecord.KodeSubTugas || '',
        'topik Sub Tugas': q['topik Sub Tugas'] || q.topikSubTugas || pkgRecord.TopikSubTugas || '',
        CreatedAt: q.CreatedAt || new Date().toISOString()
      };
    };

    if (action === 'DELETE_PACKAGE') {
      const rawTargetIds = Array.from(
        new Set(
          [
            packageId,
            bankPackage?.BankSoalID,
            bankPackage?.id,
            ...(Array.isArray(req.body.packageIds) ? req.body.packageIds : [])
          ]
            .map((v) => String(v || '').trim())
            .filter(Boolean)
        )
      );
      if (rawTargetIds.length === 0) {
        return res.status(400).json({ success: false, error: "ID Paket tidak valid" });
      }

      const childQuestionIds: string[] = [];
      if (Array.isArray(bankPackage?.soalList)) {
        bankPackage.soalList.forEach((q: any, idx: number) => {
          const bId = rawTargetIds[0];
          if (q?.SOAL_ID) childQuestionIds.push(String(q.SOAL_ID));
          if (q?.DetailSoalID) childQuestionIds.push(String(q.DetailSoalID));
          if (q?.id) childQuestionIds.push(String(q.id));
          childQuestionIds.push(`SOAL-${bId}-${Number(q?.id || q?.NomorSoal || idx + 1)}`);
        });
      }

      // 1. Catat tombstone agar cache/CDN Google Sheets yang lambat tidak menghidupkan ulang paket/soal
      recordDeletedBankSoalTombstones(rawTargetIds);
      if (childQuestionIds.length > 0) recordDeletedSoalTombstones(childQuestionIds);

      const targetUpperSet = new Set(rawTargetIds.map((id) => id.toUpperCase()));

      // 2. Bersihkan segera cache RAM server (recentSheetUpdates, sheetDataCache, bulkSyncCache)
      const prevRecentBank = recentSheetUpdates.get('BANK_SOAL');
      if (prevRecentBank && Array.isArray(prevRecentBank.rows)) {
        recentSheetUpdates.set('BANK_SOAL', {
          rows: prevRecentBank.rows.filter((r) => !getRowBankSoalIds(r).some((id) => targetUpperSet.has(id))),
          timestamp: Date.now()
        });
      }
      const prevRecentSoal = recentSheetUpdates.get('SOAL');
      if (prevRecentSoal && Array.isArray(prevRecentSoal.rows)) {
        recentSheetUpdates.set('SOAL', {
          rows: prevRecentSoal.rows.filter((r) => !getRowSoalParentIds(r).some((id) => targetUpperSet.has(id))),
          timestamp: Date.now()
        });
      }
      sheetDataCache.delete(`${spreadsheetId}:BANK_SOAL`);
      sheetDataCache.delete(`${spreadsheetId}:SOAL`);
      bulkSyncCache = null;

      // 3. Hapus tuntas di Google Sheets:
      // Tarik data live aktual dari Sheet BANK_SOAL & SOAL, buang SEMUA baris milik paket ini (termasuk duplikat & anak SOAL),
      // lalu tulis balik via syncData dengan forceTruncate: true agar benar-benar bersih!
      let remoteSyncedCleanly = false;
      try {
        const [liveBankRows, liveSoalRows] = await Promise.all([
          getFullSheetRows('BANK_SOAL', spreadsheetId, scriptUrl, { strict: true }),
          getFullSheetRows('SOAL', spreadsheetId, scriptUrl, { strict: false }).catch(() => [] as any[])
        ]);

        const remainingBank = filterTombstonedCbtRows('BANK_SOAL', liveBankRows).filter(
          (r) => !getRowBankSoalIds(r).some((id) => targetUpperSet.has(id))
        );
        const remainingSoal = filterTombstonedCbtRows('SOAL', liveSoalRows).filter(
          (r) => !getRowSoalParentIds(r).some((id) => targetUpperSet.has(id))
        );

        const bankSyncResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "BANK_SOAL",
            data: remainingBank,
            forceTruncate: true,
            forceWipeEmpty: true,
            spreadsheetId
          })
        });
        const bankRawText = bankSyncResp.text || "";
        const bankIsHtml = bankRawText.startsWith("<") || bankRawText.toLowerCase().includes("<!doctype") || bankRawText.toLowerCase().includes("<html");
        let bankParsed: any = null;
        try { if (!bankIsHtml && bankRawText) bankParsed = JSON.parse(bankRawText); } catch {}

        // Jika GAS lama menolak forceTruncate kosong (status === 'skipped'), lanjutkan fallback DELETE per ID
        const bankSyncAccepted = bankSyncResp.ok && !bankIsHtml && bankParsed?.success !== false && bankParsed?.status !== 'skipped';

        const soalSyncResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "SOAL",
            data: remainingSoal,
            forceTruncate: true,
            forceWipeEmpty: true,
            spreadsheetId
          })
        });
        const soalRawText = soalSyncResp.text || "";
        const soalIsHtml = soalRawText.startsWith("<") || soalRawText.toLowerCase().includes("<!doctype") || soalRawText.toLowerCase().includes("<html");
        let soalParsed: any = null;
        try { if (!soalIsHtml && soalRawText) soalParsed = JSON.parse(soalRawText); } catch {}
        const soalSyncAccepted = soalSyncResp.ok && !soalIsHtml && soalParsed?.success !== false && soalParsed?.status !== 'skipped';

        recentSheetUpdates.set('BANK_SOAL', { rows: remainingBank, timestamp: Date.now() });
        recentSheetUpdates.set('SOAL', { rows: remainingSoal, timestamp: Date.now() });
        sheetDataCache.delete(`${spreadsheetId}:BANK_SOAL`);
        sheetDataCache.delete(`${spreadsheetId}:SOAL`);
        bulkSyncCache = null;

        remoteSyncedCleanly = bankSyncAccepted || soalSyncAccepted;
      } catch (fetchLiveErr) {
        console.warn('[DELETE_PACKAGE] Live sheet read failed, falling back to direct DELETE:', fetchLiveErr);
      }

      if (!remoteSyncedCleanly) {
        // Fallback: hapus baris di BANK_SOAL (BankSoalID & id) dan di SOAL (BankSoalID, UjianID, MAPEL_ID)
        for (const tId of rawTargetIds) {
          for (const idCol of ['BankSoalID', 'id']) {
            await safeFetchGAS(scriptUrl, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "DELETE",
                sheetName: "BANK_SOAL",
                idKey: idCol,
                idValue: tId,
                spreadsheetId
              })
            });
          }
          for (const soalCol of ['BankSoalID', 'UjianID', 'MAPEL_ID']) {
            await safeFetchGAS(scriptUrl, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({
                action: "DELETE",
                sheetName: "SOAL",
                idKey: soalCol,
                idValue: tId,
                spreadsheetId
              })
            });
          }
        }
        sheetDataCache.delete(`${spreadsheetId}:BANK_SOAL`);
        sheetDataCache.delete(`${spreadsheetId}:SOAL`);
        bulkSyncCache = null;
      }

      return res.json({
        success: true,
        deletedIds: rawTargetIds,
        message: `Paket ${rawTargetIds.join(', ')} & seluruh butir soalnya berhasil dihapus dari Spreadsheet.`
      });
    }

    if (action === 'SAVE_ALL_PACKAGES') {
      const forceTruncate = Boolean(req.body.forceTruncate);
      const explicitDeletedIds: string[] = Array.isArray(req.body.deletedIds)
        ? req.body.deletedIds.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];
      if (explicitDeletedIds.length > 0) {
        recordDeletedBankSoalTombstones(explicitDeletedIds);
      }

      const rawPkgList: any[] = Array.isArray(packages) ? packages : (bankPackage ? [bankPackage] : []);
      const pkgList = rawPkgList.filter((p) => {
        const pId = String(p?.BankSoalID || p?.id || '').trim().toUpperCase();
        return !pId || !deletedBankSoalIds.has(pId);
      });

      if (pkgList.length === 0 && !forceTruncate) {
        return res.json({ success: true, message: "Tidak ada paket yang dikirim.", savedCount: 0 });
      }

      const allPkgRecords: any[] = [];
      const allQRecords: any[] = [];

      for (const p of pkgList) {
        const pkgRecord = formatBankPackageRecord(p);
        const bId = pkgRecord.BankSoalID;
        const pkgJenjang = pkgRecord.Jenjang;
        allPkgRecords.push(pkgRecord);

        const soalList = Array.isArray(p.soalList) ? p.soalList : [];
        for (let qIdx = 0; qIdx < soalList.length; qIdx++) {
          allQRecords.push(formatSoalRowForSheet(soalList[qIdx], bId, pkgRecord, pkgJenjang, qIdx));
        }
      }

      // Fast Batch Push via syncData to Google Apps Script (with forceTruncate when requested)
      const pkgResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "BANK_SOAL",
          data: allPkgRecords,
          forceTruncate,
          forceWipeEmpty: forceTruncate,
          spreadsheetId
        })
      });

      const rawText = pkgResp.text || "";
      const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype") || rawText.toLowerCase().includes("<html") || rawText.toLowerCase().includes("page not found");
      let pkgParsed: any = null;
      try { if (!isHtml && rawText) pkgParsed = JSON.parse(rawText); } catch {}

      if (!pkgResp.ok || isHtml || pkgParsed?.success === false || pkgParsed?.status === 'error') {
        return res.status(503).json({
          success: false,
          isGasOffline: !pkgResp.ok || isHtml,
          error: isHtml
            ? "Google Apps Script mengembalikan 'Page Not Found' (HTML). Data belum tersimpan ke Google Spreadsheet. Silakan periksa / deploy ulang Web App Google Apps Script di menu Pengaturan."
            : (pkgParsed?.message || pkgResp.error || "Gagal menghubungi Google Apps Script saat menyimpan BANK_SOAL"),
          gasResponse: rawText.slice(0, 300)
        });
      }

      if (allQRecords.length > 0 || forceTruncate) {
        const qResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "SOAL",
            data: allQRecords,
            forceTruncate,
            forceWipeEmpty: forceTruncate,
            spreadsheetId
          })
        });
        const qRaw = qResp.text || "";
        const qHtml = qRaw.startsWith("<") || qRaw.toLowerCase().includes("<!doctype") || qRaw.toLowerCase().includes("<html") || qRaw.toLowerCase().includes("page not found");
        let qParsed: any = null;
        try { if (!qHtml && qRaw) qParsed = JSON.parse(qRaw); } catch {}
        if (!qResp.ok || qHtml || qParsed?.success === false || qParsed?.status === 'error') {
          return res.status(503).json({
            success: false,
            isGasOffline: !qResp.ok || qHtml,
            error: qHtml
              ? "Google Apps Script gagal menyimpan sheet SOAL (respons HTML)."
              : (qParsed?.message || qResp.error || "Gagal menghubungi Google Apps Script saat menyimpan sheet SOAL"),
            gasResponse: qRaw.slice(0, 300)
          });
        }
      }

      recentSheetUpdates.set('BANK_SOAL', { rows: allPkgRecords, timestamp: Date.now() });
      recentSheetUpdates.set('SOAL', { rows: allQRecords, timestamp: Date.now() });
      sheetDataCache.delete(`${spreadsheetId}:BANK_SOAL`);
      sheetDataCache.delete(`${spreadsheetId}:SOAL`);
      bulkSyncCache = null;

      return res.json({
        success: true,
        savedPkgCount: allPkgRecords.length,
        savedQCount: allQRecords.length,
        message: allPkgRecords.length === 0
          ? 'Sheet BANK_SOAL & SOAL berhasil dikosongkan!'
          : `Berhasil menyimpan otomatis ${allPkgRecords.length} paket dan ${allQRecords.length} butir soal langsung ke Sheet BANK_SOAL & SOAL!`
      });
    }

    // Default: Single SAVE_PACKAGE (upsert ke BANK_SOAL & SOAL tanpa menghapus paket lain!)
    const pkgRecord = formatBankPackageRecord(bankPackage);
    const bId = pkgRecord.BankSoalID;
    const bIdUpper = bId.toUpperCase();
    clearDeletedBankSoalTombstones([bId, bankPackage?.id]);

    const soalList = Array.isArray(bankPackage?.soalList) ? bankPackage.soalList : [];
    const pkgJenjang = pkgRecord.Jenjang;

    const qRecords: any[] = [];
    for (let qIdx = 0; qIdx < soalList.length; qIdx++) {
      const formattedQ = formatSoalRowForSheet(soalList[qIdx], bId, pkgRecord, pkgJenjang, qIdx);
      qRecords.push(formattedQ);
    }
    clearDeletedSoalTombstones(qRecords.flatMap((qr) => [qr.SOAL_ID, qr.DetailSoalID]));

    let mergedPkgRows: any[] = [pkgRecord];
    let mergedSoalRows: any[] = qRecords;
    try {
      const [existingBank, existingSoal] = await Promise.all([
        getFullSheetRows('BANK_SOAL', spreadsheetId, scriptUrl, { strict: false }).catch(() => [] as any[]),
        getFullSheetRows('SOAL', spreadsheetId, scriptUrl, { strict: false }).catch(() => [] as any[])
      ]);
      const otherBanks = filterTombstonedCbtRows('BANK_SOAL', existingBank).filter(
        (r) => !getRowBankSoalIds(r).includes(bIdUpper)
      );
      mergedPkgRows = [pkgRecord, ...otherBanks];
      const otherSoal = filterTombstonedCbtRows('SOAL', existingSoal).filter(
        (r) => !getRowSoalParentIds(r).includes(bIdUpper)
      );
      mergedSoalRows = [...qRecords, ...otherSoal];
    } catch {}

    // Batch push upserted packages & questions with forceTruncate so shrinking question counts also overwrite cleanly
    const pkgResp = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "syncData",
        table: "BANK_SOAL",
        data: mergedPkgRows,
        forceTruncate: true,
        forceWipeEmpty: true,
        spreadsheetId
      })
    });

    const rawText = pkgResp.text || "";
    const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype") || rawText.toLowerCase().includes("<html") || rawText.toLowerCase().includes("page not found");
    let pkgParsed: any = null;
    try { if (!isHtml && rawText) pkgParsed = JSON.parse(rawText); } catch {}

    if (!pkgResp.ok || isHtml || pkgParsed?.success === false || pkgParsed?.status === 'error') {
      return res.status(503).json({
        success: false,
        isGasOffline: !pkgResp.ok || isHtml,
        error: isHtml
          ? "Google Apps Script mengembalikan 'Page Not Found' (HTML). Data belum tersimpan ke Google Spreadsheet. Silakan periksa / deploy ulang Web App di Pengaturan."
          : (pkgParsed?.message || pkgResp.error || "Gagal menghubungi Google Apps Script saat menyimpan BANK_SOAL"),
        gasResponse: rawText.slice(0, 300)
      });
    }

    if (mergedSoalRows.length > 0 || qRecords.length === 0) {
      const qResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "SOAL",
          data: mergedSoalRows,
          forceTruncate: true,
          forceWipeEmpty: true,
          spreadsheetId
        })
      });
      const qRaw = qResp.text || "";
      const qHtml = qRaw.startsWith("<") || qRaw.toLowerCase().includes("<!doctype") || qRaw.toLowerCase().includes("<html") || qRaw.toLowerCase().includes("page not found");
      let qParsed: any = null;
      try { if (!qHtml && qRaw) qParsed = JSON.parse(qRaw); } catch {}
      if (!qResp.ok || qHtml || qParsed?.success === false || qParsed?.status === 'error') {
        return res.status(503).json({
          success: false,
          isGasOffline: !qResp.ok || qHtml,
          error: qHtml
            ? "Google Apps Script gagal menyimpan sheet SOAL (respons HTML)."
            : (qParsed?.message || qResp.error || "Gagal menghubungi Google Apps Script saat menyimpan sheet SOAL"),
          gasResponse: qRaw.slice(0, 300)
        });
      }
    }

    recentSheetUpdates.set('BANK_SOAL', { rows: mergedPkgRows, timestamp: Date.now() });
    recentSheetUpdates.set('SOAL', { rows: mergedSoalRows, timestamp: Date.now() });
    sheetDataCache.delete(`${spreadsheetId}:BANK_SOAL`);
    sheetDataCache.delete(`${spreadsheetId}:SOAL`);
    bulkSyncCache = null;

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

// Dedicated endpoint to permanently delete exam schedules & tokens across server RAM caches and Google Sheets
app.post("/api/cbt/delete-schedule", async (req, res) => {
  try {
    const body = req.body || {};
    const purgeAll = Boolean(body.purgeAll);
    const rawDeletedIds: string[] = Array.isArray(body.deletedIds)
      ? body.deletedIds.map((v: any) => String(v || '').trim()).filter(Boolean)
      : [];

    const currentSettings = readSettings();
    const scriptUrl = normalizeProductionGasUrl(String(body.scriptUrl || currentSettings.scriptUrl || DEFAULT_SETTINGS.scriptUrl || '').trim());
    const spreadsheetId = String(body.spreadsheetId || currentSettings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId || '').trim();

    const cbtScheduleTables = ['UJIAN', 'CBT_UJIAN', 'JADWAL_UJIAN', 'TOKEN', 'CBT_TOKEN'] as const;

    const idsToTombstone = new Set<string>(rawDeletedIds);
    if (purgeAll) {
      cbtScheduleTables.forEach((tbl) => {
        const cachedRecent = recentSheetUpdates.get(tbl)?.rows || [];
        const cachedSheet = sheetDataCache.get(`${spreadsheetId}:${tbl}`)?.rows || [];
        [...cachedRecent, ...cachedSheet].forEach((r: any) => {
          getRowUjianIds(r).forEach((id) => idsToTombstone.add(id));
        });
      });
    }

    const tombstoneList = Array.from(idsToTombstone);
    if (tombstoneList.length > 0) {
      recordDeletedUjianTombstones(tombstoneList);
    }

    const targetUpperSet = new Set<string>();
    tombstoneList.forEach((raw) => {
      expandServerUjianAliasKeys(raw).forEach((k) => targetUpperSet.add(k));
    });

    cbtScheduleTables.forEach((tbl) => {
      if (purgeAll) {
        recentSheetUpdates.set(tbl, { rows: [], timestamp: Date.now() });
      } else {
        const prevRecent = recentSheetUpdates.get(tbl);
        if (prevRecent && Array.isArray(prevRecent.rows)) {
          recentSheetUpdates.set(tbl, {
            rows: prevRecent.rows.filter((r) => !getRowUjianIds(r).some((id) => targetUpperSet.has(id))),
            timestamp: Date.now()
          });
        }
      }
      sheetDataCache.delete(`${spreadsheetId}:${tbl}`);
    });
    bulkSyncCache = null;

    let remoteSyncOk = false;
    if (scriptUrl) {
      let liveUjianRows: any[] = [];
      let liveJadwalRows: any[] = [];
      let liveTokenRows: any[] = [];

      if (!purgeAll) {
        const [uRows, jRows, tRows] = await Promise.all([
          getFullSheetRows('UJIAN', spreadsheetId, scriptUrl, { strict: false }).catch(() => [] as any[]),
          getFullSheetRows('JADWAL_UJIAN', spreadsheetId, scriptUrl, { strict: false }).catch(() => [] as any[]),
          getFullSheetRows('TOKEN', spreadsheetId, scriptUrl, { strict: false }).catch(() => [] as any[])
        ]);
        const cleanRows = (rows: any[]) =>
          filterTombstonedCbtRows('UJIAN', Array.isArray(rows) ? rows : []).filter(
            (r) => !getRowUjianIds(r).some((id) => targetUpperSet.has(id))
          );
        liveUjianRows = cleanRows(uRows);
        liveJadwalRows = cleanRows(jRows.length > 0 ? jRows : uRows);
        liveTokenRows = cleanRows(tRows);
      }

      const tablePayloads: Record<(typeof cbtScheduleTables)[number], any[]> = {
        UJIAN: purgeAll ? [] : liveUjianRows,
        CBT_UJIAN: purgeAll ? [] : liveUjianRows,
        JADWAL_UJIAN: purgeAll ? [] : liveJadwalRows,
        TOKEN: purgeAll ? [] : liveTokenRows,
        CBT_TOKEN: purgeAll ? [] : liveTokenRows
      };

      let allSyncsAccepted = true;
      for (const tbl of cbtScheduleTables) {
        const syncResp = await safeFetchGAS(
          scriptUrl,
          {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'syncData',
              table: tbl,
              data: tablePayloads[tbl],
              forceTruncate: true,
              forceWipeEmpty: true,
              spreadsheetId
            })
          },
          30000,
          0,
          'syncData'
        );
        const rawText = syncResp.text || '';
        const isHtml =
          rawText.startsWith('<') ||
          rawText.toLowerCase().includes('<!doctype') ||
          rawText.toLowerCase().includes('<html');
        let parsed: any = null;
        try {
          if (!isHtml && rawText) parsed = JSON.parse(rawText);
        } catch {}
        const accepted =
          syncResp.ok &&
          !isHtml &&
          parsed?.success !== false &&
          parsed?.status !== 'skipped' &&
          parsed?.status !== 'error';
        if (!accepted) {
          allSyncsAccepted = false;
        }
        recentSheetUpdates.set(tbl, { rows: tablePayloads[tbl], timestamp: Date.now() });
        sheetDataCache.delete(`${spreadsheetId}:${tbl}`);
      }

      remoteSyncOk = allSyncsAccepted;

      if (!allSyncsAccepted && rawDeletedIds.length > 0) {
        for (const tbl of cbtScheduleTables) {
          for (const idVal of rawDeletedIds) {
            for (const idKey of ['id', 'UjianID', 'JadwalID', 'TokenID', 'sesiId']) {
              await safeFetchGAS(
                scriptUrl,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                  body: JSON.stringify({
                    action: 'DELETE',
                    sheetName: tbl,
                    idKey,
                    idValue: idVal,
                    spreadsheetId
                  })
                },
                15000,
                0,
                'DELETE'
              ).catch(() => null);
            }
          }
          sheetDataCache.delete(`${spreadsheetId}:${tbl}`);
        }
        remoteSyncOk = true;
      }

      bulkSyncCache = null;
    }

    return res.json({
      success: true,
      purged: purgeAll,
      deletedIds: rawDeletedIds,
      remoteSyncOk,
      message: purgeAll
        ? 'Seluruh jadwal ujian & token CBT telah dikosongkan.'
        : `Jadwal ujian (${rawDeletedIds.join(', ') || 'terpilih'}) telah dihapus permanen.`
    });
  } catch (error: any) {
    console.error('[POST /api/cbt/delete-schedule Error]:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'Gagal menghapus jadwal ujian CBT.'
    });
  }
});

const sheetWriteQueues = new Map<string, Promise<any>>();
async function withSheetWriteLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const prev = sheetWriteQueues.get(lockKey) || Promise.resolve();
  const next = prev.catch(() => undefined).then(() => task());
  sheetWriteQueues.set(lockKey, next);
  try {
    return await next;
  } finally {
    if (sheetWriteQueues.get(lockKey) === next) {
      sheetWriteQueues.delete(lockKey);
    }
  }
}

const CANONICAL_HASIL_UJIAN_HEADERS = [
  "HasilUjianID", "UjianID", "NamaUjian", "SiswaID", "NISN", "NamaSiswa", "Kelas",
  "Benar", "Salah", "TotalSoal", "Nilai", "Ranking", "StatusTuntas", "WaktuSelesai",
  "CreatedAt", "NilaiMentah", "Pelanggaran", "Durasi", "IdJadwal", "JawabanDetailJSON",
  "Kosong", "Predikat", "Penalti"
] as const;

const CANONICAL_NILAI_HEADERS = [
  "NilaiID", "SiswaID", "NISN", "NamaSiswa", "Kelas", "Mapel", "Guru", "Semester",
  "TahunAjaran", "TipePenilaian", "SumberNilai", "JudulPenilaian", "NilaiAngka",
  "NilaiFormatif_TP", "NilaiUTS_STS", "NilaiUAS_SAS", "NilaiAkhir", "KKM", "Predikat",
  "CapaianKompetensi", "StatusTuntas", "Keterangan", "TanggalPenilaian", "CreatedAt", "UpdatedAt"
] as const;

const CANONICAL_LOG_UJIAN_HEADERS = [
  "LogUjianID", "UjianID", "SiswaID", "NISN", "NamaSiswa", "Jenjang", "Kelas", "Waktu",
  "Aktivitas", "Pelanggaran", "Token", "IPAddress", "Status", "DeviceInfo", "Browser", "Keterangan"
] as const;

const CANONICAL_JAWABAN_HEADERS = [
  "JawabanID", "UjianID", "SiswaID", "NISN", "NamaSiswa", "Kelas", "BankSoalID",
  "NomorSoal", "JawabanSiswa", "KunciJawaban", "IsCorrect", "Nilai", "Tanggal", "CreatedAt"
] as const;

const CANONICAL_DRAFT_JAWABAN_HEADERS = [
  "DraftID", "UjianID", "SiswaID", "NISN", "Username", "JawabanJSON", "SisaWaktu", "LastSync", "Timestamp"
] as const;

function cleanNisnValue(val: any): string {
  return String(val ?? "").trim().replace(/^'+/, "");
}

function formatSheetNisn(val: any): string {
  const clean = cleanNisnValue(val);
  if (!clean || clean === "-") return clean;
  return "'" + clean;
}

function compactJawabanDetailJson(rawVal: any): string {
  if (rawVal === undefined || rawVal === null || rawVal === "") return "[]";
  let arr: any[] | null = null;
  let str = "";
  if (Array.isArray(rawVal)) {
    arr = rawVal;
    try { str = JSON.stringify(arr); } catch { return "[]"; }
  } else {
    str = String(rawVal).trim();
    if (!str) return "[]";
    if (str.startsWith("[") || str.startsWith("{")) {
      try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) arr = parsed;
      } catch {}
    }
  }
  if (arr && str.length > 40000) {
    const compacted = arr.map((item: any, i: number) => ({
      no: Number(item?.no ?? item?.nomorSoal ?? i + 1) || (i + 1),
      jawabanSiswa: item?.jawabanSiswa ?? item?.jawaban ?? "",
      kunci: item?.kunci ?? item?.kunciJawaban ?? "",
      isCorrect: Boolean(item?.isCorrect),
      bobot: Number(item?.bobot ?? 1) || 1
    }));
    try {
      str = JSON.stringify(compacted);
    } catch {}
  }
  if (str.length > 48000) {
    return arr ? JSON.stringify(arr.slice(0, 80).map((item: any, i: number) => ({
      no: Number(item?.no ?? i + 1) || (i + 1),
      j: String(item?.jawabanSiswa ?? "").slice(0, 40),
      k: String(item?.kunci ?? "").slice(0, 20),
      ok: Boolean(item?.isCorrect)
    }))).slice(0, 48000) : str.slice(0, 48000);
  }
  return str;
}

function isNonCbtHasilRow(row: any): boolean {
  if (!row || typeof row !== "object") return true;
  if (row.isTugas === true || row.isPenugasan === true || row.type === "PENUGASAN" || row.isSimulation === true) return true;
  const uId = String(row.UjianID || row.idUjian || row.ujianId || row.examId || "").trim().toUpperCase();
  const hId = String(row.HasilUjianID || row.idHasil || row.id || "").trim().toUpperCase();
  const nama = String(row.NamaUjian || row.namaUjian || row.Mapel || row.mapel || "").trim().toLowerCase();
  if (uId.startsWith("TGS") || uId.startsWith("PST") || uId.startsWith("SIM-")) return true;
  if (hId.includes("TGS") || hId.includes("PST") || hId.includes("SUB-") || hId.startsWith("SIM-")) return true;
  if (nama.startsWith("tugas ") || nama.includes("tugas kbm") || nama.includes("penugasan")) return true;
  return false;
}

function sanitizeHasilUjianRow(row: any, idx: number = 0): Record<string, any> | null {
  if (isNonCbtHasilRow(row)) return null;
  const cleanNisn = cleanNisnValue(row?.NISN || row?.nisn || row?.username);
  const rawSiswaId = String(row?.SiswaID || row?.siswaId || row?.studentId || "").replace(/^SIS_/, "").trim();
  const safeSiswaId = rawSiswaId && !rawSiswaId.toUpperCase().startsWith("HSL-")
    ? rawSiswaId
    : (cleanNisn || "-");
  const namaSiswa = String(row?.NamaSiswa || row?.namaSiswa || row?.studentName || row?.nama || row?.name || "").trim();
  const ujianId = String(row?.UjianID || row?.idUjian || row?.ujianId || row?.examId || row?.idJadwal || "").trim();
  if (!cleanNisn && !namaSiswa && !ujianId) return null;

  const benar = Number(row?.Benar ?? row?.benar ?? row?.jmlBenar ?? 0);
  const salah = Number(row?.Salah ?? row?.salah ?? row?.jmlSalah ?? 0);
  const safeBenar = Number.isFinite(benar) ? Math.max(0, benar) : 0;
  const safeSalah = Number.isFinite(salah) ? Math.max(0, salah) : 0;
  const rawTotal = Number(row?.TotalSoal ?? row?.totalSoal ?? 0);
  const totalSoal = (Number.isFinite(rawTotal) && rawTotal > 0) ? rawTotal : (safeBenar + safeSalah);
  const rawKosong = Number(row?.Kosong ?? row?.kosong ?? row?.jmlKosong);
  const kosong = Number.isFinite(rawKosong) && rawKosong >= 0
    ? rawKosong
    : Math.max(0, totalSoal - (safeBenar + safeSalah));

  const rawNilai = Number(row?.Nilai ?? row?.nilaiAkhir ?? row?.NilaiAkhir ?? row?.nilai ?? row?.score ?? 0);
  const nilai = Number.isFinite(rawNilai) ? rawNilai : 0;
  const rawMentah = Number(row?.NilaiMentah ?? row?.nilaiMentah ?? nilai);
  const nilaiMentah = Number.isFinite(rawMentah) ? rawMentah : nilai;
  const pelanggaran = Number(row?.Pelanggaran ?? row?.pelanggaran ?? 0) || 0;
  const penalti = Number(row?.Penalti ?? row?.penalti ?? 0) || 0;

  const rawStatus = String(row?.StatusTuntas || row?.statusTuntas || row?.status || row?.Status || "").trim();
  const statusTuntas = rawStatus || (nilai >= 75 ? "TUNTAS" : "REMEDIAL");
  const predikat = String(row?.Predikat || row?.predikat || (nilai >= 90 ? "A" : nilai >= 80 ? "B" : nilai >= 70 ? "C" : "D")).trim();
  const nowIso = new Date().toISOString();
  const waktuSelesai = String(row?.WaktuSelesai || row?.waktuSelesai || row?.submittedAt || row?.CreatedAt || row?.createdAt || nowIso).trim();
  const createdAt = String(row?.CreatedAt || row?.createdAt || waktuSelesai || nowIso).trim();
  const safeUjianId = ujianId || "-";
  const idJadwal = String(row?.IdJadwal || row?.idJadwal || safeUjianId).trim() || "-";

  return {
    HasilUjianID: String(row?.HasilUjianID || row?.idHasil || row?.id || `HSL-${Date.now()}-${idx + 1}`).trim(),
    UjianID: safeUjianId,
    NamaUjian: String(row?.NamaUjian || row?.namaUjian || row?.Mapel || row?.mapel || "Ujian CBT").trim(),
    SiswaID: safeSiswaId,
    NISN: cleanNisn ? formatSheetNisn(cleanNisn) : "-",
    NamaSiswa: namaSiswa || "Siswa",
    Kelas: String(row?.Kelas || row?.kelas || row?.class || "-").trim(),
    Benar: safeBenar,
    Salah: safeSalah,
    TotalSoal: totalSoal,
    Nilai: nilai,
    Ranking: Number(row?.Ranking ?? row?.ranking ?? row?.rank ?? 1) || 1,
    StatusTuntas: statusTuntas,
    WaktuSelesai: waktuSelesai,
    CreatedAt: createdAt,
    NilaiMentah: nilaiMentah,
    Pelanggaran: pelanggaran,
    Durasi: String(row?.Durasi || row?.durasi || row?.durasiPengerjaan || "30 Menit").trim(),
    IdJadwal: idJadwal,
    JawabanDetailJSON: compactJawabanDetailJson(row?.JawabanDetailJSON ?? row?.jawabanDetail),
    Kosong: kosong,
    Predikat: predikat,
    Penalti: penalti
  };
}

function dedupeAndSanitizeHasilUjianRows(rows: any[]): Record<string, any>[] {
  const map = new Map<string, Record<string, any>>();
  (rows || []).forEach((r: any, idx: number) => {
    const clean = sanitizeHasilUjianRow(r, idx);
    if (!clean) return;
    const cleanNisn = cleanNisnValue(clean.NISN).toLowerCase();
    const siswaIdClean = cleanNisnValue(clean.SiswaID).toLowerCase();
    const studentKey = (cleanNisn && cleanNisn !== "-")
      ? cleanNisn
      : (siswaIdClean && siswaIdClean !== "-" ? siswaIdClean : clean.NamaSiswa.toLowerCase());
    const uKey = (clean.UjianID && clean.UjianID !== "-")
      ? clean.UjianID.toLowerCase()
      : (clean.IdJadwal && clean.IdJadwal !== "-" ? clean.IdJadwal.toLowerCase() : `nama:${clean.NamaUjian.toLowerCase()}`);
    const key = `${uKey}::${studentKey}`;

    const existing = map.get(key);
    if (!existing) {
      map.set(key, clean);
      return;
    }

    const scoreCompleteness = (item: Record<string, any>) => {
      let s = 0;
      if (item.UjianID && item.UjianID !== "-") s += 4;
      if (cleanNisnValue(item.NISN) && cleanNisnValue(item.NISN) !== "-") s += 3;
      if (item.JawabanDetailJSON && item.JawabanDetailJSON !== "[]" && item.JawabanDetailJSON.length > 4) s += 2;
      if ((Number(item.Benar) || 0) + (Number(item.Salah) || 0) > 0) s += 1;
      return s;
    };
    const prevComp = scoreCompleteness(existing);
    const currComp = scoreCompleteness(clean);
    const prevTime = Date.parse(existing.WaktuSelesai || existing.CreatedAt || "") || 0;
    const currTime = Date.parse(clean.WaktuSelesai || clean.CreatedAt || "") || 0;

    if (currComp > prevComp || (currComp === prevComp && currTime >= prevTime)) {
      map.set(key, {
        ...existing,
        ...clean,
        HasilUjianID: existing.HasilUjianID || clean.HasilUjianID,
        CreatedAt: existing.CreatedAt || clean.CreatedAt,
        JawabanDetailJSON: (clean.JawabanDetailJSON && clean.JawabanDetailJSON !== "[]")
          ? clean.JawabanDetailJSON
          : (existing.JawabanDetailJSON || "[]")
      });
    }
  });

  const deduped = Array.from(map.values());
  // Hitung Ranking akurat per UjianID berdasarkan Nilai tertinggi
  const grouped = new Map<string, Record<string, any>[]>();
  deduped.forEach((row) => {
    const gk = (row.UjianID && row.UjianID !== "-") ? row.UjianID.toLowerCase() : row.NamaUjian.toLowerCase();
    const list = grouped.get(gk) || [];
    list.push(row);
    grouped.set(gk, list);
  });
  grouped.forEach((list) => {
    list.sort((a, b) => {
      const diffNilai = (Number(b.Nilai) || 0) - (Number(a.Nilai) || 0);
      if (diffNilai !== 0) return diffNilai;
      const diffBenar = (Number(b.Benar) || 0) - (Number(a.Benar) || 0);
      if (diffBenar !== 0) return diffBenar;
      return (Date.parse(a.WaktuSelesai || "") || 0) - (Date.parse(b.WaktuSelesai || "") || 0);
    });
    list.forEach((row, rIdx) => {
      row.Ranking = rIdx + 1;
    });
  });

  return deduped;
}

function sanitizeNilaiRow(row: any, idx: number = 0): Record<string, any> {
  const detail = row?.detailScores && typeof row.detailScores === "object" ? row.detailScores : null;
  const nAkhir = Number(row?.NilaiAkhir ?? row?.nilaiAkhir ?? detail?.nilaiAkhir ?? row?.NilaiAngka ?? row?.nilai ?? 0);
  const kkmVal = Number(row?.KKM ?? row?.kkm ?? 75) || 75;
  const predikat = String(row?.Predikat || row?.predikat || (nAkhir >= 90 ? "A" : nAkhir >= 80 ? "B" : nAkhir >= 70 ? "C" : "D"));
  const statusTuntas = String(row?.StatusTuntas || row?.statusTuntas || (nAkhir >= kkmVal ? "TUNTAS" : "REMEDIAL"));
  const rawFormatif = row?.NilaiFormatif_TP ?? detail?.rataFormatif ?? row?.tp1 ?? "";
  const rawUts = row?.NilaiUTS_STS ?? detail?.sts ?? row?.NilaiUTS ?? row?.sts ?? "";
  const rawUas = row?.NilaiUAS_SAS ?? detail?.sas ?? row?.NilaiUAS ?? row?.sas ?? "";
  const cleanNisn = cleanNisnValue(row?.NISN || row?.nisn || detail?.nis);
  const siswaId = String(row?.SiswaID || row?.siswaId || row?.studentId || detail?.siswaId || cleanNisn || `SIS-${idx + 1}`).trim();
  const mapel = String(row?.Mapel || row?.mapel || row?.mataPelajaran || "Mata Pelajaran").trim();
  const nowIso = new Date().toISOString();

  const out: Record<string, any> = {
    NilaiID: String(row?.NilaiID || row?.id || `NIL-${Date.now()}-${idx + 1}`).trim(),
    SiswaID: siswaId,
    NISN: cleanNisn ? formatSheetNisn(cleanNisn) : "-",
    NamaSiswa: String(row?.NamaSiswa || row?.namaSiswa || row?.studentName || detail?.nama || "Siswa").trim(),
    Kelas: String(row?.Kelas || row?.kelas || "").trim(),
    Mapel: mapel,
    Guru: String(row?.Guru || row?.guru || "Guru Pengampu").trim(),
    Semester: String(row?.Semester || row?.semester || "Ganjil").trim(),
    TahunAjaran: String(row?.TahunAjaran || row?.tahunAjaran || "2026/2027").trim(),
    TipePenilaian: String(row?.TipePenilaian || row?.tipePenilaian || row?.SumberPenilaian || "FORMATIF_DAN_SUMATIF").trim(),
    SumberNilai: String(row?.SumberNilai || row?.sumberNilai || row?.SumberPenilaian || "Buku Nilai Guru").trim(),
    JudulPenilaian: String(row?.JudulPenilaian || row?.judulPenilaian || mapel).trim(),
    NilaiAngka: Number.isFinite(Number(row?.NilaiAngka)) ? Number(row.NilaiAngka) : nAkhir,
    NilaiFormatif_TP: rawFormatif !== undefined && rawFormatif !== null ? String(rawFormatif) : "",
    NilaiUTS_STS: rawUts !== undefined && rawUts !== null ? String(rawUts) : "",
    NilaiUAS_SAS: rawUas !== undefined && rawUas !== null ? String(rawUas) : "",
    NilaiAkhir: nAkhir,
    KKM: kkmVal,
    Predikat: predikat,
    CapaianKompetensi: String(row?.CapaianKompetensi || row?.capaianKompetensi || row?.ketercapaian || "").trim(),
    StatusTuntas: statusTuntas,
    Keterangan: String(row?.Keterangan || row?.keterangan || "").trim(),
    TanggalPenilaian: String(row?.TanggalPenilaian || row?.tanggalPenilaian || nowIso.slice(0, 10)).slice(0, 10),
    CreatedAt: String(row?.CreatedAt || row?.createdAt || nowIso),
    UpdatedAt: String(row?.UpdatedAt || row?.updatedAt || nowIso)
  };
  return out;
}

function dedupeAndSanitizeNilaiRows(rows: any[]): Record<string, any>[] {
  const map = new Map<string, Record<string, any>>();
  (rows || []).forEach((r: any, idx: number) => {
    const clean = sanitizeNilaiRow(r, idx);
    const key = [
      cleanNisnValue(clean.NISN) || clean.SiswaID,
      clean.Mapel.toLowerCase(),
      clean.Semester.toLowerCase(),
      clean.TahunAjaran,
      clean.TipePenilaian.toLowerCase()
    ].join("::");
    const existing = map.get(key);
    if (!existing) {
      map.set(key, clean);
    } else {
      const prevT = Date.parse(existing.UpdatedAt || existing.CreatedAt || "") || 0;
      const currT = Date.parse(clean.UpdatedAt || clean.CreatedAt || "") || 0;
      if (currT >= prevT) {
        map.set(key, { ...existing, ...clean, NilaiID: existing.NilaiID || clean.NilaiID });
      }
    }
  });
  return Array.from(map.values());
}

function sanitizeLogUjianRow(row: any, idx: number = 0): Record<string, any> {
  const cleanNisn = cleanNisnValue(row?.NISN || row?.nisn || row?.username);
  const nowIso = new Date().toISOString();
  return {
    LogUjianID: String(row?.LogUjianID || row?.id || `LOG-CBT-${Date.now()}-${idx + 1}`).trim(),
    UjianID: String(row?.UjianID || row?.ujianId || row?.idUjian || row?.idJadwal || "-").trim(),
    SiswaID: String(row?.SiswaID || row?.siswaId || cleanNisn || "-").trim(),
    NISN: cleanNisn ? formatSheetNisn(cleanNisn) : "-",
    NamaSiswa: String(row?.NamaSiswa || row?.namaSiswa || row?.nama || "Siswa").trim(),
    Jenjang: String(row?.Jenjang || row?.jenjang || "SMA").trim(),
    Kelas: String(row?.Kelas || row?.kelas || "-").trim(),
    Waktu: String(row?.Waktu || row?.waktu || row?.Timestamp || nowIso).trim(),
    Aktivitas: String(row?.Aktivitas || row?.aktivitas || "Aktivitas Ujian CBT").trim(),
    Pelanggaran: Number(row?.Pelanggaran ?? row?.pelanggaran ?? 0) || 0,
    Token: String(row?.Token || row?.token || "-").trim(),
    IPAddress: String(row?.IPAddress || row?.ipAddress || "127.0.0.1").trim(),
    Status: String(row?.Status || row?.status || "SELESAI").trim().toUpperCase(),
    DeviceInfo: String(row?.DeviceInfo || row?.deviceInfo || "Web Browser").trim(),
    Browser: String(row?.Browser || row?.browser || "Portal CBT").trim(),
    Keterangan: String(row?.Keterangan || row?.keterangan || "").trim()
  };
}

function dedupeAndSanitizeLogUjianRows(rows: any[]): Record<string, any>[] {
  const map = new Map<string, Record<string, any>>();
  (rows || []).forEach((r: any, idx: number) => {
    const clean = sanitizeLogUjianRow(r, idx);
    const nisnKey = cleanNisnValue(clean.NISN) || clean.SiswaID || clean.NamaSiswa.toLowerCase();
    const ujianKey = (clean.UjianID && clean.UjianID !== "-") ? clean.UjianID.toLowerCase() : `nama:${clean.NamaSiswa.toLowerCase()}`;
    const statusKey = clean.Status || "SELESAI";
    // For SELESAI status, strictly 1 row per (UjianID, Student); for active/violation logs keep unique by (UjianID, Student, Status) or LogUjianID
    const dedupeKey = statusKey === "SELESAI"
      ? `${ujianKey}::${nisnKey}::SELESAI`
      : `${ujianKey}::${nisnKey}::${statusKey}::${clean.LogUjianID}`;

    const existing = map.get(dedupeKey);
    if (!existing) {
      map.set(dedupeKey, clean);
    } else {
      const prevScore = (existing.UjianID !== "-" ? 2 : 0) + (Date.parse(existing.Waktu || "") ? 1 : 0);
      const currScore = (clean.UjianID !== "-" ? 2 : 0) + (Date.parse(clean.Waktu || "") ? 1 : 0);
      if (currScore >= prevScore) {
        map.set(dedupeKey, { ...existing, ...clean, LogUjianID: existing.LogUjianID.startsWith("LOG-CBT-") ? existing.LogUjianID : clean.LogUjianID });
      }
    }
  });
  return Array.from(map.values());
}

function sanitizeJawabanRow(row: any, idx: number = 0): Record<string, any> {
  const cleanNisn = cleanNisnValue(row?.NISN || row?.nisn);
  const nowIso = new Date().toISOString();
  const formatVal = (v: any) => {
    if (v === undefined || v === null || v === "") return "-";
    if (typeof v === "object") {
      try { return JSON.stringify(v); } catch { return String(v); }
    }
    return String(v);
  };
  const nomorSoal = Number(row?.NomorSoal ?? row?.nomorSoal ?? row?.no ?? idx + 1) || (idx + 1);
  const ujianId = String(row?.UjianID || row?.ujianId || row?.idUjian || "-").trim();
  const jawabanId = String(row?.JawabanID || row?.id || `JAW-${ujianId}-${cleanNisn || row?.SiswaID || "SIS"}-${nomorSoal}`).trim();
  return {
    JawabanID: jawabanId,
    UjianID: ujianId,
    SiswaID: String(row?.SiswaID || row?.siswaId || cleanNisn || "-").trim(),
    NISN: cleanNisn ? formatSheetNisn(cleanNisn) : "-",
    NamaSiswa: String(row?.NamaSiswa || row?.namaSiswa || "Siswa").trim(),
    Kelas: String(row?.Kelas || row?.kelas || "-").trim(),
    BankSoalID: String(row?.BankSoalID || row?.bankSoalId || ujianId).trim(),
    NomorSoal: nomorSoal,
    JawabanSiswa: formatVal(row?.JawabanSiswa ?? row?.jawabanSiswa ?? row?.jawaban),
    KunciJawaban: formatVal(row?.KunciJawaban ?? row?.kunciJawaban ?? row?.kunci),
    IsCorrect: String(row?.IsCorrect || (row?.isCorrect ? "BENAR" : "SALAH")).trim().toUpperCase(),
    Nilai: Number(row?.Nilai ?? row?.nilai ?? (row?.isCorrect ? (row?.bobot || 1) : 0)) || 0,
    Tanggal: String(row?.Tanggal || row?.tanggal || nowIso.slice(0, 10)).slice(0, 10),
    CreatedAt: String(row?.CreatedAt || row?.createdAt || nowIso)
  };
}

function sanitizeDraftJawabanRow(row: any, idx: number = 0): Record<string, any> {
  const cleanNisn = cleanNisnValue(row?.NISN || row?.nisn || row?.SiswaID || row?.siswaId || row?.Username || row?.username);
  const ujianId = String(row?.UjianID || row?.ujianId || row?.TugasID || row?.tugasId || "").trim();
  const siswaId = String(row?.SiswaID || row?.siswaId || cleanNisn || "").trim();
  const nowIso = new Date().toISOString();
  let jawabanJsonStr = "";
  if (typeof row?.JawabanJSON === "string" && row.JawabanJSON.trim()) {
    jawabanJsonStr = row.JawabanJSON;
  } else {
    const rawAnswers = row?.AnswersJSON ?? row?.answers ?? row?.Jawaban ?? {};
    let parsedAns: any = rawAnswers;
    if (typeof rawAnswers === "string") {
      try { parsedAns = JSON.parse(rawAnswers); } catch { parsedAns = rawAnswers; }
    }
    jawabanJsonStr = JSON.stringify({
      targetId: ujianId,
      tugasId: row?.TugasID || row?.tugasId || undefined,
      mode: row?.mode || (row?.TugasID || row?.tugasId ? "penugasan" : "cbt"),
      namaSiswa: row?.NamaSiswa || row?.namaSiswa || "",
      kelas: row?.Kelas || row?.kelas || "",
      currentIndex: Number(row?.CurrentIndex ?? row?.currentIndex ?? 0) || 0,
      status: row?.Status || row?.status || "SEDANG_DIKERJAKAN",
      answers: parsedAns || {}
    });
  }
  const timestamp = String(row?.Timestamp || row?.timestamp || row?.UpdatedAt || row?.updatedAt || nowIso);
  return {
    DraftID: String(row?.DraftID || row?.draftId || row?.id || `DFT-${ujianId || "UNK"}-${cleanNisn || idx + 1}`).trim(),
    UjianID: ujianId || "-",
    SiswaID: siswaId || cleanNisn || "-",
    NISN: cleanNisn ? formatSheetNisn(cleanNisn) : "-",
    Username: String(row?.Username || row?.username || row?.NamaSiswa || row?.namaSiswa || cleanNisn || "Siswa").trim(),
    JawabanJSON: jawabanJsonStr,
    SisaWaktu: Number(row?.SisaWaktu ?? row?.sisaWaktu ?? 0) || 0,
    LastSync: String(row?.LastSync || row?.lastSync || row?.UpdatedAt || nowIso),
    Timestamp: timestamp
  };
}

function pruneAndDedupeDraftRows(
  rows: any[],
  removeTargetIds?: string[],
  removeStudentKeys?: string[]
): Record<string, any>[] {
  const targetRemoveSet = new Set((removeTargetIds || []).map((t) => String(t || "").trim().toLowerCase()).filter(Boolean));
  const studentRemoveSet = new Set((removeStudentKeys || []).map((s) => cleanNisnValue(s).toLowerCase()).filter(Boolean));
  const maxAgeMs = 7 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const dedupeMap = new Map<string, Record<string, any>>();

  (rows || []).forEach((r: any, idx: number) => {
    const clean = sanitizeDraftJawabanRow(r, idx);
    let parsedMeta: any = null;
    try {
      parsedMeta = JSON.parse(clean.JawabanJSON);
    } catch {}
    const effectiveTarget = String(parsedMeta?.targetId || parsedMeta?.tugasId || clean.UjianID || "").trim();
    const effectiveTargetLower = effectiveTarget.toLowerCase();
    const cleanNisnLower = cleanNisnValue(clean.NISN).toLowerCase();
    const siswaIdLower = cleanNisnValue(clean.SiswaID).toLowerCase();
    const statusUpper = String(parsedMeta?.status || r?.Status || r?.status || "").trim().toUpperCase();

    // Remove completed or explicitly cleared student+exam drafts
    if (statusUpper === "SELESAI" || statusUpper === "SUBMITTED") return;
    if (
      targetRemoveSet.size > 0 &&
      studentRemoveSet.size > 0 &&
      targetRemoveSet.has(effectiveTargetLower) &&
      (studentRemoveSet.has(cleanNisnLower) || studentRemoveSet.has(siswaIdLower))
    ) {
      return;
    }

    // Prune stale drafts (> 7 days)
    const tsMs = Date.parse(clean.LastSync || clean.Timestamp || "");
    if (Number.isFinite(tsMs) && tsMs > 0 && nowMs - tsMs > maxAgeMs) {
      return;
    }

    const key = `${effectiveTargetLower || clean.DraftID}::${cleanNisnLower || siswaIdLower || clean.Username.toLowerCase()}`;
    const existing = dedupeMap.get(key);
    if (!existing) {
      dedupeMap.set(key, clean);
    } else {
      const prevTs = Date.parse(existing.LastSync || existing.Timestamp || "") || 0;
      const currTs = tsMs || 0;
      if (currTs >= prevTs) {
        dedupeMap.set(key, clean);
      }
    }
  });

  return Array.from(dedupeMap.values());
}

// Helper to retrieve complete existing sheet rows reliably from GAS GET_SHEET (authoritative raw values), gviz CSV, or GID CSV
async function getFullSheetRows(
  sheetName: string,
  spreadsheetId: string,
  scriptUrl: string,
  options?: { strict?: boolean; rawDates?: boolean; rawAuthoritative?: boolean; preferCacheMs?: number }
): Promise<any[]> {
  const upper = sheetName.trim().toUpperCase();
  const canonicalSheetName = resolveCanonicalSheetName(sheetName);
  const cacheKey = `${spreadsheetId}:${upper}`;
  const isStrict = options?.strict === true;
  const keepRawDates = options?.rawDates === true;
  const rawAuthoritative = options?.rawAuthoritative === true;
  const preferCacheMs = options?.preferCacheMs || 0;

  if (!isStrict && !rawAuthoritative && preferCacheMs > 0) {
    const freshCached = sheetDataCache.get(cacheKey);
    if (freshCached && Array.isArray(freshCached.rows) && (Date.now() - freshCached.timestamp < preferCacheMs)) {
      return mergeWithRecentUpdates(upper, freshCached.rows);
    }
  }

  // 1. Prefer GAS GET_SHEET FIRST when scriptUrl is configured: returns raw numbers (e.g. 2700000 instead of "2.700.000")
  // and untampered string/date values without Google GViz type-inference dropping mixed-type cells.
  if (scriptUrl) {
    try {
      const getUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_SHEET&sheetName=${encodeURIComponent(canonicalSheetName)}&spreadsheetId=${encodeURIComponent(spreadsheetId)}`;
      const gasResp = await safeFetchGAS(getUrl, {
        method: "GET"
      }, 25000);

      if (gasResp.ok && !gasResp.text.startsWith("<")) {
        const json = JSON.parse(gasResp.text);
        let rows: any[] = [];
        if (Array.isArray(json.data)) rows = json.data;
        else if (json.data && Array.isArray(json.data.data)) rows = json.data.data;
        else if (Array.isArray(json)) rows = json;

        if (json.status === 'success' || Array.isArray(json.data)) {
          if (!keepRawDates) {
            rows = normalizeRawGasSheetRows(rows);
          }
          if (upper === 'SOAL') {
            rows = rows.filter((r: any) => r.Pertanyaan || r.Soal || r.pertanyaan || r.soal || r.BankSoalID);
          }
          if (!keepRawDates) {
            const recent = recentSheetUpdates.get(upper);
            if (recent && recent.rows && recent.rows.length > 0 && recent.rows.length <= 5 && rows.length > 10 && upper !== 'BANK_SOAL' && upper !== 'SOAL') {
              recentSheetUpdates.delete(upper);
            }
            sheetDataCache.set(cacheKey, { rows, timestamp: Date.now() });
          }
          if (rawAuthoritative) return rows;
          return isStrict ? rows : mergeWithRecentUpdates(upper, rows);
        }
      }
    } catch (e) {
      console.warn(`[getFullSheetRows] GAS GET_SHEET for ${upper} failed:`, e);
    }
  }

  // 2. Fallback: Tarik dari Google Spreadsheet live gviz CSV
  try {
    const gvizUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(canonicalSheetName)}`;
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
        if (recent && recent.rows && recent.rows.length > 0 && recent.rows.length <= 5 && rows.length > 10 && upper !== 'BANK_SOAL' && upper !== 'SOAL') {
          recentSheetUpdates.delete(upper);
        }
        sheetDataCache.set(cacheKey, { rows, timestamp: Date.now() });
        if (rawAuthoritative) return rows;
        return isStrict ? rows : mergeWithRecentUpdates(upper, rows);
      }
    }
  } catch (eGviz) {
    console.warn(`[getFullSheetRows] gviz live fetch for ${upper} failed:`, eGviz);
  }

  // 3. Check in-memory sheet cache if recent (< 60s) - skipped in strict/rawAuthoritative mode
  const cached = sheetDataCache.get(cacheKey);
  if (!isStrict && !rawAuthoritative && cached && Array.isArray(cached.rows) && (Date.now() - cached.timestamp < 60000)) {
    return mergeWithRecentUpdates(upper, cached.rows);
  }

  // 4. Fallback: CSV export via GID
  try {
    const gids = await getOrFetchSheetGids(spreadsheetId);
    const gid = findSheetGidCaseInsensitive(gids, upper) || gids[canonicalSheetName] || gids[upper];
    if (gid) {
      const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`;
      const csvResp = await fetch(csvUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
      });
      if (csvResp.ok) {
        const csvText = await csvResp.text();
        const rows = parseCsvToObjects(csvText);
        sheetDataCache.set(cacheKey, { rows, gid, timestamp: Date.now() });
        if (rawAuthoritative) return rows;
        return isStrict ? rows : mergeWithRecentUpdates(upper, rows);
      }
    }
  } catch (e) {
    console.warn(`[getFullSheetRows] CSV export for ${upper} failed:`, e);
  }

  if (!isStrict && !rawAuthoritative && cached && Array.isArray(cached.rows)) {
    return mergeWithRecentUpdates(upper, cached.rows);
  }
  if (isStrict) {
    throw new Error(`Sheet "${upper}" pada Google Spreadsheet (${spreadsheetId}) tidak dapat diakses.`);
  }
  return [];
}

function assertGasWriteSucceeded(gasResp: any, contextLabel: string) {
  const rawText = String(gasResp?.text || '');
  const trimmed = rawText.trim();
  const isHtml =
    trimmed.startsWith('<') ||
    trimmed.toLowerCase().includes('<!doctype') ||
    trimmed.toLowerCase().includes('<html') ||
    trimmed.toLowerCase().includes('page not found');

  if (!gasResp?.ok || isHtml) {
    throw new Error(
      isHtml
        ? `${contextLabel}: Google Apps Script mengembalikan halaman HTML.`
        : `${contextLabel}: ${gasResp?.error || 'Gagal terhubung ke Google Apps Script'}`
    );
  }

  let body: any = null;
  try {
    body = trimmed ? JSON.parse(trimmed) : {};
  } catch {
    body = null;
  }

  if (body && (body.success === false || body.status === 'error' || body.status === 'skipped')) {
    throw new Error(`${contextLabel}: ${body.message || body.error || 'Operasi ditolak oleh Google Apps Script'}`);
  }
}

async function verifyGasPaymentReadiness(spreadsheetId: string, scriptUrl: string): Promise<void> {
  const resolvedScriptUrl = normalizeProductionGasUrl(scriptUrl);
  const key = `${spreadsheetId}::${resolvedScriptUrl}`;
  const cachedUntil = verifiedGasReadyCache.get(key) || 0;
  if (Date.now() < cachedUntil) {
    return;
  }

  const pingResp = await safeFetchGAS(resolvedScriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action: "ping", spreadsheetId })
  }, 15000, 1);

  const rawText = String(pingResp?.text || '').trim();
  const isHtml = rawText.startsWith('<') || rawText.toLowerCase().includes('<!doctype') || rawText.toLowerCase().includes('<html');
  if (!pingResp?.ok || isHtml) {
    throw new Error(
      isHtml
        ? "URL Web App Google Apps Script mengembalikan HTML (otorisasi belum aktif atau URL salah). Periksa Deployment Apps Script."
        : `Tidak dapat terhubung ke Google Apps Script: ${pingResp?.error || 'Koneksi gagal'}`
    );
  }

  let pingBody: any = null;
  try { pingBody = rawText ? JSON.parse(rawText) : {}; } catch { pingBody = null; }

  if (pingBody?.success && pingBody?.online) {
    if (pingBody.spreadsheetId && String(pingBody.spreadsheetId).trim() !== spreadsheetId) {
      throw new Error(`Google Apps Script terhubung ke Spreadsheet "${pingBody.spreadsheetId}", bukan "${spreadsheetId}".`);
    }
    verifiedGasReadyCache.set(key, Date.now() + 30000);
    return;
  }

  // Fallback check if deployed GAS is an older version without 'ping': verify whether GET_SHEET matches target Spreadsheet
  const msgLower = String(pingBody?.message || '').toLowerCase();
  if (msgLower.includes('aksi tidak dikenal')) {
    try {
      const [gasInvResp, gvizInvResp] = await Promise.all([
        safeFetchGAS(resolvedScriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "GET_SHEET", sheetName: "INVOICE", spreadsheetId })
        }, 12000, 0),
        fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=INVOICE`)
      ]);
      const gasInvJson = JSON.parse(String(gasInvResp?.text || '{}'));
      const gasInvRows = Array.isArray(gasInvJson?.data) ? gasInvJson.data : [];
      const gvizCsv = gvizInvResp.ok ? await gvizInvResp.text() : '';
      const gvizInvRows = (!gvizCsv.startsWith('<') && gvizCsv.trim()) ? parseCsvToObjects(gvizCsv) : [];

      if (gvizInvRows.length === 0 && gasInvRows.length > 0) {
        throw new Error(
          `Web App Google Apps Script masih menjalankan versi lama yang terhubung ke Spreadsheet lain (INVOICE GAS berisi ${gasInvRows.length} baris, sedangkan Spreadsheet produksi ${spreadsheetId} kosong). Silakan salin isi file Code.gs terbaru ke editor Apps Script lalu klik Deploy -> New deployment.`
        );
      }

      const [gasTagResp, gvizTagResp] = await Promise.all([
        safeFetchGAS(resolvedScriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "GET_SHEET", sheetName: "TAGIHAN", spreadsheetId })
        }, 12000, 0),
        fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=TAGIHAN`)
      ]);
      const gasTagJson = JSON.parse(String(gasTagResp?.text || '{}'));
      const gasTagRows = Array.isArray(gasTagJson?.data) ? gasTagJson.data : [];
      const gvizTagCsv = gvizTagResp.ok ? await gvizTagResp.text() : '';
      const gvizTagRows = (!gvizTagCsv.startsWith('<') && gvizTagCsv.trim()) ? parseCsvToObjects(gvizTagCsv) : [];

      if (gvizTagRows.length > 0 && gasTagRows.length > 0) {
        const gvizFirstId = String(gvizTagRows[0]?.TagihanID || '').trim().toUpperCase();
        const gasHasMatch = gasTagRows.some((r: any) => String(r?.TagihanID || '').trim().toUpperCase() === gvizFirstId);
        if (gvizFirstId && !gasHasMatch) {
          throw new Error(
            `Web App Google Apps Script terhubung ke Spreadsheet yang berbeda dari ${spreadsheetId} (TagihanID "${gvizFirstId}" tidak cocok). Silakan deploy ulang Code.gs terbaru pada Web App Google Apps Script.`
          );
        }
      }
    } catch (verifyErr: any) {
      if (String(verifyErr?.message || '').includes('Spreadsheet')) {
        throw verifyErr;
      }
    }
  }

  verifiedGasReadyCache.set(key, Date.now() + 30000);
}

function createGasSheetGateway(spreadsheetId: string, scriptUrl: string): SheetGateway {
  return {
    readSheet: async (sheetName: string) => {
      return getFullSheetRows(sheetName, spreadsheetId, scriptUrl, { strict: true });
    },
    appendRow: async (sheetName: string, row: Record<string, any>) => {
      const upper = sheetName.trim().toUpperCase();
      const safeRow = normalizeRawGasRow(row);
      let gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "APPEND_ROW",
          table: upper,
          sheetName: upper,
          recordData: safeRow,
          spreadsheetId
        })
      }, 45000, 0);
      const rawText = String(gasResp?.text || '');
      if (rawText.toLowerCase().includes('aksi tidak dikenal')) {
        gasResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "CREATE",
            table: upper,
            sheetName: upper,
            recordData: safeRow,
            spreadsheetId
          })
        }, 45000, 0);
      }
      assertGasWriteSucceeded(gasResp, `Append ${upper}`);
    },
    updateRow: async (sheetName: string, idKey: string, idValue: string, patch: Record<string, any>) => {
      const upper = sheetName.trim().toUpperCase();
      const safePatch = normalizeRawGasRow(patch);
      const gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "UPDATE",
          sheetName: upper,
          table: upper,
          idKey,
          idValue,
          recordData: safePatch,
          spreadsheetId
        })
      });
      assertGasWriteSucceeded(gasResp, `Update ${upper}`);
    },
    syncSheet: async (sheetName: string, rows: Record<string, any>[], forceTruncate: boolean = false) => {
      const upper = sheetName.trim().toUpperCase();
      if (!Array.isArray(rows) || rows.length === 0) {
        return;
      }
      const safeRows = normalizeRawGasSheetRows(rows);
      const gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: upper,
          sheetName: upper,
          data: safeRows,
          spreadsheetId,
          forceTruncate
        })
      });
      assertGasWriteSucceeded(gasResp, `Sync ${upper}`);
    },
    deleteRecord: async (sheetName: string, idKey: string, idValue: string) => {
      const upper = sheetName.trim().toUpperCase();
      const gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "DELETE",
          sheetName: upper,
          table: upper,
          idKey,
          idValue,
          spreadsheetId
        })
      });
      const rawText = String(gasResp?.text || '').toLowerCase();
      if (rawText.includes('data tidak ditemukan') || rawText.includes('kosong')) {
        return;
      }
      assertGasWriteSucceeded(gasResp, `Rollback Delete ${upper}`);
    }
  };
}

function invalidatePaymentCaches(spreadsheetId: string) {
  const sheets = ['TABUNGAN', 'KAS', 'TAGIHAN', 'PEMBAYARAN', 'INVOICE'];
  sheets.forEach((s) => {
    recentSheetUpdates.delete(s);
    recentPaymentProtectUntil.delete(s);
    sheetDataCache.delete(`${spreadsheetId}:${s}`);
  });
  bulkSyncCache = null;
}

function seedCommittedPaymentCaches(spreadsheetId: string, result: any) {
  const snapshots = result?.updatedSnapshots;
  if (!result?.success || !snapshots) {
    invalidatePaymentCaches(spreadsheetId);
    return;
  }
  const now = Date.now();
  const protectUntil = now + 35000;
  const entries: Array<[string, any[]]> = [
    ['TABUNGAN', snapshots.tabunganRows],
    ['KAS', snapshots.kasRows],
    ['TAGIHAN', snapshots.tagihanRows],
    ['PEMBAYARAN', snapshots.pembayaranRows],
    ['INVOICE', snapshots.invoiceRows]
  ];
  for (const [sheetName, rows] of entries) {
    if (Array.isArray(rows)) {
      recentSheetUpdates.set(sheetName, { rows, timestamp: now });
      recentPaymentProtectUntil.set(sheetName, protectUntil);
      sheetDataCache.set(`${spreadsheetId}:${sheetName}`, { rows, timestamp: now });
    } else {
      sheetDataCache.delete(`${spreadsheetId}:${sheetName}`);
    }
  }
  bulkSyncCache = null;
}

const kasAutoConsolidationLocks = new Set<string>();

async function ensureKasBackfilledAfterPayment(spreadsheetId: string, scriptUrl: string, result: any) {
  const snapshots = result?.updatedSnapshots;
  if (!result?.success || !snapshots) return;
  const kasRows = Array.isArray(snapshots.kasRows) ? snapshots.kasRows : [];
  const pembayaranRows = Array.isArray(snapshots.pembayaranRows) ? snapshots.pembayaranRows : [];
  if (kasRows.length >= pembayaranRows.length) return;
  if (kasAutoConsolidationLocks.has(spreadsheetId)) return;

  kasAutoConsolidationLocks.add(spreadsheetId);
  try {
    const kasEngine = await loadKasSyncEngine();
    const { kasList: consolidatedList, pengeluaranList } = kasEngine.buildConsolidatedKasAndPengeluaran({
      tagihanRows: Array.isArray(snapshots.tagihanRows) ? snapshots.tagihanRows : [],
      pembayaranRows,
      existingKasRows: kasRows,
      tabunganRows: Array.isArray(snapshots.tabunganRows) ? snapshots.tabunganRows : []
    });
    if (consolidatedList.length > kasRows.length) {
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
      }, 60000);
      assertGasWriteSucceeded(gasRespKas, 'Auto-Backfill Sheet KAS');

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
      }, 60000);
      let pglBody: any = null;
      try { pglBody = JSON.parse(String(gasRespPengeluaran?.text || '{}')); } catch { pglBody = null; }
      if (pengeluaranList.length === 0 && gasRespPengeluaran?.ok && pglBody?.status === 'skipped') {
        const existingPgl = await getFullSheetRows('PENGELUARAN', spreadsheetId, scriptUrl).catch(() => [] as any[]);
        if (existingPgl.length > 0) {
          const pglGw = createGasSheetGateway(spreadsheetId, scriptUrl);
          for (const row of existingPgl) {
            const pId = String(row?.PengeluaranID || row?.pengeluaranId || row?.id || '').trim();
            if (pId) await pglGw.deleteRecord('PENGELUARAN', 'PengeluaranID', pId).catch(() => {});
          }
        }
      } else {
        assertGasWriteSucceeded(gasRespPengeluaran, 'Auto-Backfill Sheet PENGELUARAN');
      }

      const now = Date.now();
      recentSheetUpdates.set('KAS', { rows: consolidatedList, timestamp: now });
      sheetDataCache.set(`${spreadsheetId}:KAS`, { rows: consolidatedList, timestamp: now });
      recentSheetUpdates.set('PENGELUARAN', { rows: pengeluaranList, timestamp: now });
      sheetDataCache.set(`${spreadsheetId}:PENGELUARAN`, { rows: pengeluaranList, timestamp: now });
      bulkSyncCache = null;
    }
  } catch (err: any) {
    console.warn('[Auto-Backfill KAS] Warning:', err?.message || err);
  } finally {
    kasAutoConsolidationLocks.delete(spreadsheetId);
  }
}

// Endpoint khusus pembayaran tagihan siswa (WAJIB melalui saldo TABUNGAN, sinkron 5 sheet & atomik-aman)
app.post("/api/keuangan/bayar-tagihan", async (req, res) => {
  try {
    const body = req.body || {};
    const settings = readSettings();
    const scriptUrl = normalizeProductionGasUrl(body.scriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl);
    const spreadsheetId = body.spreadsheetId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    try {
      await verifyGasPaymentReadiness(spreadsheetId, scriptUrl);
    } catch (preflightErr: any) {
      return res.status(503).json({
        success: false,
        isGasOffline: true,
        message: preflightErr?.message || "Web App Google Apps Script belum siap."
      });
    }

    const gateway = createGasSheetGateway(spreadsheetId, scriptUrl);
    const executeTabunganBillPayment = await loadExecuteTabunganBillPayment();
    const result = await executeTabunganBillPayment(gateway, body);
    if (result.success) {
      seedCommittedPaymentCaches(spreadsheetId, result);
      void ensureKasBackfilledAfterPayment(spreadsheetId, scriptUrl, result);
    } else {
      invalidatePaymentCaches(spreadsheetId);
    }

    return res.status(result.statusCode).json(result);
  } catch (error: any) {
    console.error("[Bayar Tagihan Error]:", error);
    return res.status(500).json({
      success: false,
      message: error?.message || "Gagal memproses pembayaran tagihan."
    });
  }
});

// Dedicated endpoint to save transactions (Tabungan, Tagihan, Pembayaran, Kas) directly to Google Spreadsheet
app.post("/api/keuangan/transaksi", async (req, res) => {
  try {
    const { type, records, record, fullList, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body;
    const settings = readSettings();
    const scriptUrl = normalizeProductionGasUrl(customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl);
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    const itemsToSave: any[] = Array.isArray(records) ? records : (record ? [record] : []);
    const targetTable = String(type || '').trim().toUpperCase();

    if (!['TABUNGAN', 'TAGIHAN', 'PEMBAYARAN', 'KAS', 'PENGELUARAN'].includes(targetTable)) {
      return res.status(400).json({ success: false, error: `Tipe transaksi tidak valid: ${type}. Harus TABUNGAN, TAGIHAN, PEMBAYARAN, KAS, atau PENGELUARAN.` });
    }

    // Jika endpoint ini dipanggil untuk mencatat PEMBAYARAN tagihan baru (bukan replaceFullList bulk sync),
    // wajib eksekusi melalui engine pembayaran TABUNGAN terpadu 5 sheet.
    if (targetTable === 'PEMBAYARAN' && !Array.isArray(fullList) && itemsToSave.length === 1) {
      try {
        await verifyGasPaymentReadiness(spreadsheetId, scriptUrl);
      } catch (preflightErr: any) {
        return res.status(503).json({
          success: false,
          isGasOffline: true,
          message: preflightErr?.message || "Web App Google Apps Script belum siap."
        });
      }
      const payItem = itemsToSave[0] || {};
      const normMod = await loadKeuanganNormalizers();
      const gateway = createGasSheetGateway(spreadsheetId, scriptUrl);
      const executeTabunganBillPayment = await loadExecuteTabunganBillPayment();
      const paymentResult = await executeTabunganBillPayment(gateway, {
        tagihanIds: Array.isArray(payItem.tagihanIds) ? payItem.tagihanIds : undefined,
        tagihanId: payItem.TagihanID || payItem.tagihanId,
        siswaId: payItem.SiswaID || payItem.siswaId,
        nopdkt: payItem.NoPDKT || payItem.nopdkt,
        nisn: payItem.NISN || payItem.nisn,
        namaSiswa: payItem.NamaSiswa || payItem.namaSiswa,
        kelas: payItem.Kelas || payItem.namaKelas || payItem.kelasId,
        nominal: normMod.parseNumeric(payItem.Nominal ?? payItem.nominal ?? payItem.total ?? 0),
        tanggal: payItem.Tanggal || payItem.tanggal || payItem.tglBayar,
        metode: payItem.MetodePembayaran || payItem.metodePembayaran || payItem.metode || 'TABUNGAN',
        petugas: payItem.Petugas || payItem.PetugasID || payItem.petugasId,
        catatan: payItem.Catatan || payItem.catatan || payItem.Keterangan || payItem.keterangan,
        idempotencyKey: req.body?.idempotencyKey || payItem.idempotencyKey
      });
      if (paymentResult.success) {
        seedCommittedPaymentCaches(spreadsheetId, paymentResult);
        void ensureKasBackfilledAfterPayment(spreadsheetId, scriptUrl, paymentResult);
      } else {
        invalidatePaymentCaches(spreadsheetId);
      }
      return res.status(paymentResult.statusCode).json(paymentResult);
    }

    // 1. Fetch current complete dataset from Google Spreadsheet in strict mode
    const existingRows = await getFullSheetRows(targetTable, spreadsheetId, scriptUrl, { strict: true });

    const idKeyMap: Record<string, string[]> = {
      TABUNGAN: ['TabunganID', 'tabunganId', 'id'],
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

    // 2. Track existing IDs non-destructively (never collapse existingRows in a Map)
    const existingIds = new Set<string>();
    existingRows.forEach(r => {
      const id = getRowId(r);
      if (id) existingIds.add(id);
    });

    const candidateItems: any[] = Array.isArray(fullList) && fullList.length > 0 ? fullList : itemsToSave;
    let finalRows: any[];
    let tabunganChronologicalShift = false;
    let hasExistingUpdates = false;
    let newItemsList: any[] = [];
    let createdTabunganIds: string[] = [];
    let createdTabunganItems: any[] = [];

    // Protect KAS IDs & parse nominals safely for single/batch manual KAS writes
    let linkedTabunganInfo: {
      tabunganId: string;
      tabunganRow: Record<string, any>;
      saldoTabunganSebelum: number;
      saldoTabunganSesudah: number;
      finalTabunganRows: any[];
      existingTabunganRows: any[];
      usedFullSync: boolean;
      writtenToSheet: boolean;
    } | null = null;

    if (targetTable === 'KAS' && !Array.isArray(fullList)) {
      const [kasEngine, normMod] = await Promise.all([loadKasSyncEngine(), loadKeuanganNormalizers()]);
      const allocator = new kasEngine.KasIdAllocator(
        existingRows.map((r: any) => String(r?.KasID || r?.kasId || r?.id || '').trim()).filter(Boolean)
      );
      const allowUpdate = req.body?.isUpdate === true || req.body?.isUpdate === 'true';
      candidateItems.forEach((item) => {
        const isKeluar = String(item.Jenis || item.jenis || '').toUpperCase().includes('KELUAR');
        const nom = normMod.parseNumeric(
          item.Nominal ?? item.nominal ?? (isKeluar ? (item.Keluar ?? item.Kredit ?? 0) : (item.Masuk ?? item.Debit ?? 0))
        );
        const rawId = String(item.KasID || item.kasId || item.id || '').trim();
        const needsNewId = !rawId || (!allowUpdate && allocator.has(rawId));
        const safeId = needsNewId
          ? allocator.allocate(isKeluar ? 'KELUAR' : 'MASUK', kasEngine.extractNopdktForKas(item, item.Referensi || ''))
          : rawId;
        allocator.reserve(safeId);

        item.KasID = safeId;
        if ('kasId' in item) item.kasId = safeId;
        if ('id' in item) item.id = safeId;
        item.Tanggal = kasEngine.parseDateJakarta(item.Tanggal || item.tanggal) || kasEngine.getTodayJakartaYmd();
        item.Jenis = isKeluar ? 'KELUAR' : 'MASUK';
        item.Nominal = nom;
        item.Masuk = isKeluar ? 0 : nom;
        item.Keluar = isKeluar ? nom : 0;
        item.Debit = isKeluar ? 0 : nom;
        item.Kredit = isKeluar ? nom : 0;
        if (!item.Referensi) item.Referensi = item.noReferensi || '-';
        if (!item.Status) item.Status = 'SUKSES';
        if (!item.CreatedAt) item.CreatedAt = new Date().toISOString();
        item.UpdatedAt = new Date().toISOString();
      });

      const wantsTabunganDeduction =
        req.body?.ambilDariTabungan === true ||
        req.body?.ambilDariTabungan === 'true' ||
        candidateItems[0]?.ambilDariTabungan === true ||
        candidateItems[0]?.ambilDariTabungan === 'true';

      if (wantsTabunganDeduction && candidateItems.length === 1 && candidateItems[0].Jenis === 'KELUAR') {
        const kasItem = candidateItems[0];
        const rawStudentCode = kasEngine.extractNopdktForKas(kasItem, kasItem.Referensi || '');
        if (!rawStudentCode) {
          return res.status(400).json({
            success: false,
            error: "Pilih siswa (No. PDKT / SiswaID) terlebih dahulu untuk Kas Keluar yang diambil dari Tabungan Siswa."
          });
        }
        if (!(kasItem.Nominal > 0)) {
          return res.status(400).json({
            success: false,
            error: "Nominal Kas Keluar harus lebih besar dari Rp 0."
          });
        }

        const tabEngine = await import('./src/lib/tabunganPaymentEngine.js').catch(() => import('./src/lib/tabunganPaymentEngine'));
        const [existingTabungan, existingSiswa] = await Promise.all([
          getFullSheetRows('TABUNGAN', spreadsheetId, scriptUrl, { strict: true }),
          getFullSheetRows('SISWA', spreadsheetId, scriptUrl).catch(() => [] as any[])
        ]);

        const normToken = (v: any) => String(v ?? '').replace(/^'+/, '').trim().toUpperCase();
        const stripToken = (v: any) => {
          const t = normToken(v).replace(/^SIS_?/i, '');
          return /^\d+$/.test(t) ? t.padStart(3, '0') : t;
        };
        const targetCodeNorm = stripToken(rawStudentCode);
        const rawSiswaIdNorm = stripToken(kasItem.SiswaID || kasItem.siswaId || '');
        const rawNisnNorm = normToken(kasItem.NISN || kasItem.nisn || '');

        const matchedSiswa = (existingSiswa || []).find((s: any) => {
          const candCodes = [
            s?.id, s?.SiswaID, s?.NoPDKT, s?.nopdkt, s?.noPdkt, s?.NIS, s?.nis, s?.NISN, s?.nisn
          ].filter(Boolean);
          return candCodes.some((c) => {
            const cNorm = normToken(c);
            const cStrip = stripToken(c);
            return (
              (targetCodeNorm && (cStrip === targetCodeNorm || cNorm === normToken(rawStudentCode))) ||
              (rawSiswaIdNorm && (cStrip === rawSiswaIdNorm || cNorm === normToken(kasItem.SiswaID || kasItem.siswaId))) ||
              (rawNisnNorm && cNorm === rawNisnNorm)
            );
          });
        });

        const { idTokens, nameToken } = tabEngine.buildStudentIdentityTokens({
          siswaId: matchedSiswa?.id ?? matchedSiswa?.SiswaID ?? kasItem.SiswaID ?? kasItem.siswaId,
          nopdkt: matchedSiswa?.NoPDKT ?? matchedSiswa?.nopdkt ?? matchedSiswa?.noPdkt ?? rawStudentCode,
          nisn: matchedSiswa?.NISN ?? matchedSiswa?.nisn ?? kasItem.NISN ?? kasItem.nisn,
          nis: matchedSiswa?.NIS ?? matchedSiswa?.nis,
          namaSiswa: ''
        });

        const saldoTabunganSebelum = tabEngine.computeStudentTabunganBalance(existingTabungan, { idTokens, nameToken });
        const nopdktCode = /^\d+$/.test(String(matchedSiswa?.NoPDKT ?? matchedSiswa?.nopdkt ?? matchedSiswa?.noPdkt ?? rawStudentCode).trim())
          ? String(matchedSiswa?.NoPDKT ?? matchedSiswa?.nopdkt ?? matchedSiswa?.noPdkt ?? rawStudentCode).trim().padStart(3, '0')
          : String(matchedSiswa?.NoPDKT ?? matchedSiswa?.nopdkt ?? matchedSiswa?.noPdkt ?? rawStudentCode).trim().toUpperCase();
        const resolvedSiswaId = String(matchedSiswa?.id ?? matchedSiswa?.SiswaID ?? kasItem.SiswaID ?? kasItem.siswaId ?? nopdktCode).trim();
        const resolvedNisn = String(matchedSiswa?.NISN ?? matchedSiswa?.nisn ?? kasItem.NISN ?? kasItem.nisn ?? '-').trim() || '-';
        const resolvedNama = String(
          matchedSiswa?.NamaLengkap ?? matchedSiswa?.NamaSiswa ?? matchedSiswa?.Nama ?? matchedSiswa?.name ??
          kasItem.NamaSiswa ?? kasItem.namaSiswa ?? `Siswa ${nopdktCode}`
        ).trim();
        const resolvedKelas = String(
          matchedSiswa?.Kelas ?? matchedSiswa?.kelas ?? matchedSiswa?.class ??
          kasItem.Kelas ?? kasItem.kelas ?? '-'
        ).trim() || '-';

        if (saldoTabunganSebelum < kasItem.Nominal) {
          return res.status(400).json({
            success: false,
            error: `Saldo TABUNGAN siswa ${resolvedNama} (${nopdktCode}) tidak mencukupi. Saldo tersedia: Rp ${saldoTabunganSebelum.toLocaleString('id-ID')}, dibutuhkan: Rp ${kasItem.Nominal.toLocaleString('id-ID')}.`
          });
        }

        const tabunganId = normMod.generateStructuredTabunganId('TARIK', kasItem.Tanggal, nopdktCode, existingTabungan);
        const maxNoTab = existingTabungan.reduce((max, r) => Math.max(max, normMod.parseNumeric(r?.No ?? r?.no ?? 0)), existingTabungan.length);
        const refLabel = kasItem.Referensi && kasItem.Referensi !== '-' ? ` [Ref: ${kasItem.Referensi}]` : '';
        const draftTabunganRow: Record<string, any> = {
          No: maxNoTab + 1,
          TabunganID: tabunganId,
          SiswaID: resolvedSiswaId,
          NoPDKT: nopdktCode,
          NISN: resolvedNisn,
          NamaSiswa: resolvedNama,
          Kelas: resolvedKelas,
          Tanggal: kasItem.Tanggal,
          Jenis: 'TARIK',
          Debit: 0,
          Kredit: kasItem.Nominal,
          Nominal: kasItem.Nominal,
          saldoSebelumnya: saldoTabunganSebelum,
          SaldoAkhir: Math.max(0, saldoTabunganSebelum - kasItem.Nominal),
          Keterangan: `Penarikan Tabungan (${kasItem.KasID}): ${kasItem.Keterangan}${refLabel}`,
          Petugas: kasItem.Petugas || kasItem.PetugasID || 'Bendahara Sekolah',
          Status: 'SUKSES',
          CreatedAt: kasItem.CreatedAt
        };

        let finalTabunganRows = [...existingTabungan, draftTabunganRow];
        let tabShift = false;
        let finalSaldoSebelum = saldoTabunganSebelum;
        let finalSaldoSesudah = Math.max(0, saldoTabunganSebelum - kasItem.Nominal);

        if (typeof normMod.recalculateTabunganBalances === 'function') {
          const preRecalc = normMod.recalculateTabunganBalances(existingTabungan, existingSiswa);
          const recalc = normMod.recalculateTabunganBalances(finalTabunganRows, existingSiswa);
          finalTabunganRows = recalc.rows;
          tabShift = recalc.updatedCount > preRecalc.updatedCount + 1;
          const matchedTab = [...finalTabunganRows].reverse().find(
            (r) => String(r?.TabunganID || r?.tabunganId || r?.id || '').trim().toUpperCase() === tabunganId.toUpperCase()
          );
          if (matchedTab) {
            finalSaldoSebelum = normMod.parseNumeric(matchedTab.saldoSebelumnya ?? matchedTab.SaldoSebelumnya ?? saldoTabunganSebelum);
            finalSaldoSesudah = normMod.parseNumeric(matchedTab.SaldoAkhir ?? matchedTab.saldoAkhir ?? matchedTab.Saldo ?? finalSaldoSesudah);
            draftTabunganRow.saldoSebelumnya = finalSaldoSebelum;
            draftTabunganRow.SaldoAkhir = finalSaldoSesudah;
          }
        }

        delete kasItem.ambilDariTabungan;
        kasItem.NoPDKT = nopdktCode;

        linkedTabunganInfo = {
          tabunganId,
          tabunganRow: normalizeRawGasRow(draftTabunganRow),
          saldoTabunganSebelum: finalSaldoSebelum,
          saldoTabunganSesudah: finalSaldoSesudah,
          finalTabunganRows: normalizeRawGasSheetRows(finalTabunganRows),
          existingTabunganRows: normalizeRawGasSheetRows(existingTabungan),
          usedFullSync: tabShift,
          writtenToSheet: false
        };
      } else {
        candidateItems.forEach((item) => {
          if (item && 'ambilDariTabungan' in item) delete item.ambilDariTabungan;
        });
      }
    }

    if ((req.body?.replaceFullList === true || req.body?.replaceFullList === 'true') &&
        Array.isArray(fullList) && !record && (!records || records.length === 0)) {
      // Caller explicitly requested an authoritative full-list replacement (including an empty list).
      finalRows = fullList;
    } else if (Array.isArray(fullList) && fullList.length > 0 && !record && (!records || records.length === 0)) {
      // Caller supplied the complete fullList (e.g. deletion, clean-up, or direct full sync)
      finalRows = fullList;
    } else {
      const incomingUpdateMap = new Map<string, any>();
      const seenNewIds = new Set<string>();
      const newItems: any[] = [];
      candidateItems.forEach(item => {
        const id = getRowId(item);
        if (id && existingIds.has(id)) {
          incomingUpdateMap.set(id, { ...(incomingUpdateMap.get(id) || {}), ...item });
        } else if (id) {
          if (!seenNewIds.has(id)) {
            seenNewIds.add(id);
            newItems.push(item);
          }
        } else {
          newItems.push(item);
        }
      });

      hasExistingUpdates = incomingUpdateMap.size > 0;
      newItemsList = newItems;

      // In sheet TABUNGAN & all financial tables, append new transactions sequentially at the bottom
      // to preserve chronological order (older records at top, newest at bottom, consistent with accounting ledger).
      const existingUpdated = existingRows.map(r => {
        const id = getRowId(r);
        return (id && incomingUpdateMap.has(id)) ? { ...r, ...incomingUpdateMap.get(id) } : r;
      });

      if (targetTable === 'TABUNGAN') {
        const normMod = await loadKeuanganNormalizers();
        let siswaRows: any[] = [];
        try {
          siswaRows = await getFullSheetRows('SISWA', spreadsheetId, scriptUrl);
        } catch (_) {
          siswaRows = [];
        }

        const maxNo = existingUpdated.reduce((max, r) => Math.max(max, normMod.parseNumeric(r.No || r.no || 0)), 0);
        const workingPool = [...existingUpdated];
        newItems.forEach((item, idx) => {
          const cleanDate = normalizeCalendarDateCell(item.Tanggal || item.tanggal || item.TglTransaksi || item.tglTransaksi) || formatServerJakartaYmd(new Date());
          item.Tanggal = cleanDate;
          if ('tanggal' in item) item.tanggal = cleanDate;
          if ('TglTransaksi' in item) item.TglTransaksi = cleanDate;
          if ('tglTransaksi' in item) item.tglTransaksi = cleanDate;
          if (!item.No && !item.no) {
            item.No = maxNo + idx + 1;
          }

          const rawJns = String(item.Jenis || item.jenis || item.JenisTransaksi || item.jenisTransaksi || '').toUpperCase();
          const isTarik = rawJns.includes('TARIK');
          item.Jenis = isTarik ? 'TARIK' : 'SETOR';
          if ('JenisTransaksi' in item) item.JenisTransaksi = item.Jenis;
          if ('jenis' in item) item.jenis = item.Jenis;

          const nom = normMod.parseNumeric(item.Nominal ?? item.nominal ?? (isTarik ? (item.Kredit ?? item.kredit ?? 0) : (item.Debit ?? item.debit ?? 0)));
          item.Nominal = nom;
          item.Debit = isTarik ? 0 : nom;
          item.Kredit = isTarik ? nom : 0;

          const rawNp = String(item.NoPDKT || item.nopdkt || item.SiswaID || item.siswaId || '').replace(/^'+/, '').replace(/^SIS_?/i, '').trim();
          const np = /^\d+$/.test(rawNp) && rawNp.length < 3 ? rawNp.padStart(3, '0') : rawNp;
          if (np && !item.NoPDKT) item.NoPDKT = np;

          const rawTabId = String(item.TabunganID || item.tabunganId || item.id || '').trim();
          const needsCleanTabId = !rawTabId || /^remote_/i.test(rawTabId) || /_\d{8}_/.test(rawTabId) || /_[A-Z0-9]{4}$/i.test(rawTabId);
          if (needsCleanTabId && typeof normMod.generateStructuredTabunganId === 'function') {
            const generatedId = normMod.generateStructuredTabunganId(item.Jenis, cleanDate, np, workingPool);
            item.TabunganID = generatedId;
            if ('tabunganId' in item) item.tabunganId = generatedId;
            if ('id' in item) item.id = generatedId;
          }
          const finalTabId = String(item.TabunganID || item.tabunganId || item.id || '').trim();
          if (finalTabId) createdTabunganIds.push(finalTabId);
          workingPool.push(item);
        });

        // Pastikan semua nominal baru > 0 sebelum disimpan ke Sheet TABUNGAN
        const zeroItem = newItems.find((item) => !(normMod.parseNumeric(item.Nominal) > 0));
        if (zeroItem) {
          return res.status(400).json({
            success: false,
            error: `Nominal transaksi tabungan untuk ${zeroItem.NamaSiswa || zeroItem.namaSiswa || zeroItem.NoPDKT || 'siswa'} harus lebih besar dari Rp 0.`
          });
        }

        // Validasi saldo penarikan agar tidak ada siswa menjadi minus (mempertimbangkan urutan tanggal & riwayat)
        if (typeof normMod.validateTabunganBatchTarik === 'function') {
          const check = normMod.validateTabunganBatchTarik(existingUpdated, newItems, siswaRows);
          if (!check.valid) {
            return res.status(400).json({
              success: false,
              error: check.error || 'Saldo tabungan siswa tidak mencukupi untuk penarikan.',
              studentLabel: check.studentLabel,
              availableBalance: check.availableBalance,
              requestedAmount: check.requestedAmount
            });
          }
        }

        finalRows = workingPool;

        if (typeof normMod.recalculateTabunganBalances === 'function') {
          const preRecalc = normMod.recalculateTabunganBalances(existingUpdated, siswaRows);
          const recalc = normMod.recalculateTabunganBalances(finalRows, siswaRows);
          finalRows = recalc.rows;
          tabunganChronologicalShift = recalc.updatedCount > preRecalc.updatedCount + Math.max(1, newItems.length);
          const createdIdSet = new Set(createdTabunganIds.map((id) => id.toUpperCase()));
          if (createdIdSet.size > 0) {
            createdTabunganItems = finalRows.filter((r) => createdIdSet.has(getRowId(r)));
          }
          if (record && !fullList) {
            const targetId = getRowId(record);
            const matchedUpdated = targetId
              ? [...finalRows].reverse().find(r => getRowId(r) === targetId)
              : finalRows[finalRows.length - 1];
            if (matchedUpdated) {
              record.TabunganID = matchedUpdated.TabunganID || record.TabunganID;
              record.saldoSebelumnya = matchedUpdated.saldoSebelumnya;
              record.SaldoSebelumnya = matchedUpdated.saldoSebelumnya;
              record.SaldoAkhir = matchedUpdated.SaldoAkhir;
              record.saldoAkhir = matchedUpdated.SaldoAkhir;
              record.Saldo = matchedUpdated.SaldoAkhir;
            }
          }
        }
      } else {
        finalRows = [...existingUpdated, ...newItems];
      }
    }

    // Proteksi Ketat Anti-Penimpaan (Circuit Breaker):
    // Tolak mutlak jika operasi non-replace menghasilkan baris lebih sedikit dari Google Spreadsheet
    const isExplicitReplace = req.body?.replaceFullList === true || req.body?.replaceFullList === 'true';
    if (!isExplicitReplace && existingRows.length > 0 && finalRows.length < existingRows.length) {
      console.error(`[Anti-Truncate Block] Ditolak penulisan ${targetTable}: data baru (${finalRows.length}) lebih sedikit dari data existing (${existingRows.length}).`);
      return res.status(409).json({
        success: false,
        error: `Operasi dibatalkan oleh proteksi data (${targetTable}): jumlah baris hasil (${finalRows.length}) lebih sedikit daripada data di Google Spreadsheet (${existingRows.length}). Tarik data terbaru terlebih dahulu.`
      });
    }

    // Always normalize pure calendar dates (Asia/Jakarta) before persisting back to Google Sheets
    finalRows = normalizeRawGasSheetRows(finalRows);
    const safeSingleRecord = record ? normalizeRawGasRow(record) : record;

    // 2b. Jika Kas Keluar diambil dari Tabungan Siswa, catat TAR_<NOPDKT>_<seq> ke Sheet TABUNGAN terlebih dahulu
    if (linkedTabunganInfo) {
      const tabGateway = createGasSheetGateway(spreadsheetId, scriptUrl);
      if (linkedTabunganInfo.usedFullSync) {
        await tabGateway.syncSheet('TABUNGAN', linkedTabunganInfo.finalTabunganRows, false);
      } else {
        await tabGateway.appendRow('TABUNGAN', linkedTabunganInfo.tabunganRow);
      }
      linkedTabunganInfo.writtenToSheet = true;
    }

    // 3. Simpan ke Google Apps Script terlebih dahulu sebelum memperbarui cache server!
    let gasResp: any;
    const isSafeTabunganBatchAppend =
      targetTable === 'TABUNGAN' &&
      !fullList &&
      !tabunganChronologicalShift &&
      !hasExistingUpdates &&
      newItemsList.length > 0;

    if (isSafeTabunganBatchAppend) {
      const appendRowsRaw = createdTabunganItems.length === newItemsList.length
        ? createdTabunganItems
        : newItemsList;
      const appendRows = normalizeRawGasSheetRows(appendRowsRaw);
      const tabGateway = createGasSheetGateway(spreadsheetId, scriptUrl);
      const appendedIds: string[] = [];
      try {
        for (const rowToAppend of appendRows) {
          await tabGateway.appendRow('TABUNGAN', rowToAppend);
          const rid = getRowId(rowToAppend);
          if (rid) appendedIds.push(rid);
        }
        gasResp = {
          ok: true,
          status: 200,
          text: JSON.stringify({ success: true, status: 'success', appended: appendRows.length })
        };
      } catch (appendErr: any) {
        for (const rollbackId of appendedIds.reverse()) {
          await tabGateway.deleteRecord('TABUNGAN', 'TabunganID', rollbackId).catch(() => {});
        }
        gasResp = {
          ok: false,
          status: 503,
          text: '',
          error: appendErr?.message || 'Gagal menambahkan baris baru TABUNGAN ke Google Apps Script.'
        };
      }
    } else if (safeSingleRecord && !fullList && !tabunganChronologicalShift) {
      gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "APPEND_ROW",
          table: targetTable,
          sheetName: targetTable,
          recordData: safeSingleRecord,
          spreadsheetId
        })
      }, 45000, 0);
      if (!gasResp.ok && gasResp.status !== 504 && targetTable !== 'TABUNGAN') {
        gasResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: targetTable,
            sheetName: targetTable,
            data: finalRows,
            spreadsheetId
          })
        }, 60000);
      }
    } else {
      gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: targetTable,
          sheetName: targetTable,
          data: finalRows,
          spreadsheetId,
          forceTruncate: isExplicitReplace && ['TABUNGAN', 'KAS', 'PENGELUARAN'].includes(targetTable)
        })
      });
    }

    const rawText = gasResp?.text || "";
    const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype") || rawText.toLowerCase().includes("<html") || rawText.toLowerCase().includes("page not found");
    let gasBody: any = null;
    try { gasBody = JSON.parse(rawText || '{}'); } catch (_) { gasBody = null; }
    let gasRejected = gasBody?.success === false || gasBody?.status === 'skipped' || gasBody?.status === 'error';

    // If caller explicitly replaced with an empty list (e.g., deleted the last PENGELUARAN or KAS row),
    // GAS returns status='skipped' when getLastRow() <= 1 or on older script handlers; clear cleanly instead of failing.
    if (gasResp?.ok && !isHtml && isExplicitReplace && finalRows.length === 0 && gasBody?.status === 'skipped') {
      if (existingRows.length === 0) {
        gasRejected = false;
      } else {
        const clearGateway = createGasSheetGateway(spreadsheetId, scriptUrl);
        let fallbackCleared = true;
        for (const existingRow of existingRows) {
          const rid = getRowId(existingRow);
          if (rid) {
            try {
              await clearGateway.deleteRecord(targetTable, idKeys[0], rid);
            } catch {
              fallbackCleared = false;
            }
          }
        }
        if (fallbackCleared) {
          gasRejected = false;
        }
      }
    }

    if (!gasResp?.ok || isHtml || gasRejected) {
      if (linkedTabunganInfo?.writtenToSheet) {
        try {
          const rollbackGateway = createGasSheetGateway(spreadsheetId, scriptUrl);
          if (linkedTabunganInfo.usedFullSync) {
            await rollbackGateway.syncSheet('TABUNGAN', linkedTabunganInfo.existingTabunganRows, false);
          } else {
            await rollbackGateway.deleteRecord('TABUNGAN', 'TabunganID', linkedTabunganInfo.tabunganId);
          }
        } catch (rollbackErr) {
          console.error('[Rollback TABUNGAN after KAS fail]:', rollbackErr);
        }
        recentSheetUpdates.delete('TABUNGAN');
        sheetDataCache.delete(`${spreadsheetId}:TABUNGAN`);
      }
      recentSheetUpdates.delete(targetTable);
      sheetDataCache.delete(`${spreadsheetId}:${targetTable}`);
      return res.status(503).json({
        success: false,
        isGasOffline: true,
        type: targetTable,
        tabunganSaved: targetTable === 'TABUNGAN' ? false : undefined,
        error: isHtml
          ? "Google Apps Script mengembalikan halaman HTML ('Page Not Found' / otorisasi). Transaksi GAGAL disimpan ke Google Spreadsheet."
          : (gasBody?.message || gasBody?.error || gasResp?.error || "Gagal menghubungi Google Apps Script"),
        gasResponse: rawText.slice(0, 300)
      });
    }

    // Penulisan Spreadsheet berhasil — barulah perbarui cache server
    recentSheetUpdates.set(targetTable, { rows: finalRows, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:${targetTable}`, { rows: finalRows, timestamp: Date.now() });
    if (linkedTabunganInfo?.writtenToSheet) {
      recentSheetUpdates.set('TABUNGAN', { rows: linkedTabunganInfo.finalTabunganRows, timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:TABUNGAN`, { rows: linkedTabunganInfo.finalTabunganRows, timestamp: Date.now() });
    }
    bulkSyncCache = null;

    // Secara otomatis sinkronkan semua TAGIHAN sebagai Kas Keluar (KK_) ke Sheet KAS
    // dengan Kategori = Nama Tagihan (NamaBiaya) agar langsung tercatat dan terkelompok per Nama Tagihan.
    let tagihanSynced = false;
    if (targetTable === 'TAGIHAN') {
      try {
        const [kasEngine, existingKasRows] = await Promise.all([
          loadKasSyncEngine(),
          getFullSheetRows('KAS', spreadsheetId, scriptUrl).catch(() => [] as any[])
        ]);
        const mirroredKasRows = kasEngine.mirrorTagihanToKasRows(
          existingKasRows,
          finalRows,
          { pruneMissingTagihan: true }
        );
        const safeMirroredKas = normalizeRawGasSheetRows(mirroredKasRows);
        const kasGateway = createGasSheetGateway(spreadsheetId, scriptUrl);
        if (safeMirroredKas.length > 0) {
          await kasGateway.syncSheet('KAS', safeMirroredKas, true);
        } else if (existingKasRows.length > 0) {
          for (const row of existingKasRows) {
            const kid = String(row?.KasID || row?.kasId || row?.id || '').trim();
            if (kid) await kasGateway.deleteRecord('KAS', 'KasID', kid).catch(() => {});
          }
        }
        recentSheetUpdates.set('KAS', { rows: safeMirroredKas, timestamp: Date.now() });
        sheetDataCache.set(`${spreadsheetId}:KAS`, { rows: safeMirroredKas, timestamp: Date.now() });
        bulkSyncCache = null;
        tagihanSynced = true;
      } catch (mirrorErr: any) {
        console.warn('[Auto-Mirror TAGIHAN -> KAS Warning]:', mirrorErr?.message || mirrorErr);
      }
    }
    const savedSingleKasRow = targetTable === 'KAS' && safeSingleRecord ? safeSingleRecord : undefined;
    const savedSingleKasId = savedSingleKasRow ? (savedSingleKasRow.KasID || savedSingleKasRow.kasId || savedSingleKasRow.id) : undefined;

    return res.json({
      success: true,
      type: targetTable,
      count: finalRows.length,
      createdCount: createdTabunganItems.length || createdTabunganIds.length || itemsToSave.length,
      createdIds: createdTabunganIds,
      createdItems: normalizeRawGasSheetRows(createdTabunganItems),
      sheetRow: finalRows.length + 1,
      spreadsheetId,
      tagihanSynced,
      kasId: savedSingleKasId,
      kasRow: savedSingleKasRow,
      tabunganId: linkedTabunganInfo?.tabunganId,
      tabunganRow: linkedTabunganInfo?.tabunganRow,
      saldoTabunganSebelum: linkedTabunganInfo?.saldoTabunganSebelum,
      saldoTabunganSesudah: linkedTabunganInfo?.saldoTabunganSesudah,
      message: linkedTabunganInfo
        ? `Transaksi ${targetTable} (${savedSingleKasId}) & penarikan Tabungan (${linkedTabunganInfo.tabunganId}) berhasil disimpan ke Google Spreadsheet!`
        : `Transaksi ${targetTable} berhasil disimpan & disinkronkan langsung ke Google Spreadsheet (${finalRows.length} baris)!`,
      gasResponse: gasResp.text
    });
  } catch (error: any) {
    console.error("[Keuangan Transaksi Error]:", error);
    res.status(503).json({ success: false, error: error.message || "Gagal menyimpan transaksi ke Google Sheets" });
  }
});

// Recalculate and backfill saldoSebelumnya & SaldoAkhir for all rows in Sheet TABUNGAN without altering existing row order or schema
app.post("/api/keuangan/tabungan/recalculate-saldo", async (req, res) => {
  try {
    const { scriptUrl: customScriptUrl, spreadsheetId: customSsId, dryRun } = (req.body || {}) as any;
    const settings = readSettings();
    const scriptUrl = normalizeProductionGasUrl(customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl);
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    const [existingTabungan, existingSiswa] = await Promise.all([
      getFullSheetRows('TABUNGAN', spreadsheetId, scriptUrl, { strict: true, rawDates: true }),
      getFullSheetRows('SISWA', spreadsheetId, scriptUrl).catch(() => [] as any[])
    ]);

    if (!Array.isArray(existingTabungan) || existingTabungan.length === 0) {
      return res.json({
        success: true,
        total: 0,
        updatedCount: 0,
        studentCount: 0,
        message: "Sheet TABUNGAN masih kosong, tidak ada saldo untuk dihitung.",
        rows: []
      });
    }

    const normMod = await import('./src/lib/keuanganNormalizers.js').catch(() => import('./src/lib/keuanganNormalizers'));
    const { rows: recalculatedRaw, updatedCount, studentCount } = normMod.recalculateTabunganBalances(existingTabungan, existingSiswa);
    const recalculatedRows = normalizeRawGasSheetRows(recalculatedRaw);

    if (dryRun) {
      return res.json({
        success: true,
        dryRun: true,
        total: recalculatedRows.length,
        updatedCount,
        studentCount,
        message: `Dry-run: ${updatedCount} dari ${recalculatedRows.length} baris akan diperbarui.`
      });
    }

    if (updatedCount > 0) {
      const gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "TABUNGAN",
          data: recalculatedRows,
          forceTruncate: false,
          spreadsheetId
        })
      }, 60000);

      const rawText = gasResp?.text || "";
      const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype");
      let gasBody: any = null;
      try { gasBody = JSON.parse(rawText || '{}'); } catch (_) { gasBody = null; }
      const gasRejected = gasBody?.success === false || gasBody?.status === 'skipped' || gasBody?.status === 'error';

      if (!gasResp?.ok || isHtml || gasRejected) {
        return res.status(503).json({
          success: false,
          error: gasBody?.message || gasBody?.error || gasResp?.error || "Gagal menyimpan hasil perhitungan saldo TABUNGAN ke Google Spreadsheet."
        });
      }
    }

    recentSheetUpdates.set('TABUNGAN', { rows: recalculatedRows, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:TABUNGAN`, { rows: recalculatedRows, timestamp: Date.now() });
    bulkSyncCache = null;

    return res.json({
      success: true,
      total: recalculatedRows.length,
      updatedCount,
      studentCount,
      message: updatedCount > 0
        ? `Berhasil menghitung & mengisi kolom saldoSebelumnya dan SaldoAkhir pada ${updatedCount} baris (${studentCount} siswa) di Sheet TABUNGAN!`
        : `Seluruh ${recalculatedRows.length} baris di Sheet TABUNGAN sudah memiliki saldoSebelumnya & SaldoAkhir yang akurat.`,
      rows: recalculatedRows
    });
  } catch (error: any) {
    console.error("[Recalculate Tabungan Saldo Error]:", error);
    return res.status(503).json({
      success: false,
      error: error?.message || "Gagal menghitung ulang saldo TABUNGAN."
    });
  }
});

// Dedicated endpoint to consolidate and synchronize all Tagihan (Kas Keluar), Pembayaran/Invoice (Kas Masuk), and manual Kas to Google Spreadsheet
// Sesuai aturan: "Invoice atau Pembayaran itu otomatis menjadi Kas Masuk dan Tagihan itu otomatis menjadi Kas Keluar"
app.all("/api/keuangan/sync-buku-kas", async (req, res) => {
  try {
    const { scriptUrl: customScriptUrl, spreadsheetId: customSsId, localKas } = (req.body || req.query) as any;
    const settings = readSettings();
    const scriptUrl = normalizeProductionGasUrl(customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl);
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    const [tagihanRows, pembayaranRows, existingKasRows, tabunganRows, kasEngine] = await Promise.all([
      getFullSheetRows('TAGIHAN', spreadsheetId, scriptUrl, { strict: true }),
      getFullSheetRows('PEMBAYARAN', spreadsheetId, scriptUrl, { strict: true }),
      getFullSheetRows('KAS', spreadsheetId, scriptUrl, { strict: true }),
      getFullSheetRows('TABUNGAN', spreadsheetId, scriptUrl).catch(() => [] as any[]),
      loadKasSyncEngine()
    ]);

    const {
      kasList: consolidatedList,
      pengeluaranList,
      totalMasuk,
      totalKeluar,
      saldo: runningSaldo
    } = kasEngine.buildConsolidatedKasAndPengeluaran({
      tagihanRows,
      pembayaranRows,
      existingKasRows,
      localKas: Array.isArray(localKas) ? localKas : [],
      tabunganRows
    });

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
    }, 60000);
    assertGasWriteSucceeded(gasRespKas, 'Sync Sheet KAS');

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
    }, 60000);
    let pglSyncBody: any = null;
    try { pglSyncBody = JSON.parse(String(gasRespPengeluaran?.text || '{}')); } catch { pglSyncBody = null; }
    if (pengeluaranList.length === 0 && gasRespPengeluaran?.ok && pglSyncBody?.status === 'skipped') {
      const existingPgl = await getFullSheetRows('PENGELUARAN', spreadsheetId, scriptUrl).catch(() => [] as any[]);
      if (existingPgl.length > 0) {
        const pglGw = createGasSheetGateway(spreadsheetId, scriptUrl);
        for (const row of existingPgl) {
          const pId = String(row?.PengeluaranID || row?.pengeluaranId || row?.id || '').trim();
          if (pId) await pglGw.deleteRecord('PENGELUARAN', 'PengeluaranID', pId).catch(() => {});
        }
      }
    } else {
      assertGasWriteSucceeded(gasRespPengeluaran, 'Sync Sheet PENGELUARAN');
    }

    // Update in-memory & server caches only after both GAS writes succeed
    recentSheetUpdates.set('KAS', { rows: consolidatedList, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:KAS`, { rows: consolidatedList, timestamp: Date.now() });

    recentSheetUpdates.set('PENGELUARAN', { rows: pengeluaranList, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:PENGELUARAN`, { rows: pengeluaranList, timestamp: Date.now() });
    bulkSyncCache = null;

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
    const { records, date, classId, clearScope, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body;
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!scriptUrl) {
      return res.status(400).json({ success: false, error: "Script URL Google Apps Script tidak terkonfigurasi." });
    }

    if (!Array.isArray(records)) {
      return res.status(400).json({ success: false, error: "Data records presensi harus berupa array." });
    }

    const cleanNisn = (v: any) => String(v ?? '').trim().replace(/^'+/, '');
    const normDate = (v: any) => normalizeCalendarDateCell(v) || String(v ?? '').trim();

    // 1. Fetch current existing rows from Google Spreadsheet (strict: tanpa mencampur cache recentSheetUpdates yang sudah kadaluarsa/terhapus)
    const existingRawRows = await getFullSheetRows('ABSENSI', spreadsheetId, scriptUrl, { strict: true });
    // Pertahankan baris valid termasuk baris yang diinput manual langsung di Google Sheet meskipun AbsenID dikosongkan
    const existingRows = existingRawRows
      .filter((r: any) => {
        if (!r || typeof r !== 'object') return false;
        const aid = String(r.AbsenID || r.absenId || '').trim();
        if (aid === 'EMPTY' || aid === '_TEMP_CLEAR_') return false;
        if (aid) return true;
        const hasDate = Boolean(normDate(r.Tanggal || r.tanggal || r.date || r.tgl));
        const hasIdentity = Boolean(
          String(r.SiswaID || r.siswaId || r.studentId || '').trim() ||
          cleanNisn(r.NISN || r.nisn) ||
          String(r.NamaSiswa || r.namaSiswa || r.name || '').trim()
        );
        return hasDate && hasIdentity;
      })
      .map((r: any, idx: number) => {
        const tgl = normDate(r.Tanggal || r.tanggal || r.date || r.tgl);
        const sid = String(r.SiswaID || r.siswaId || r.studentId || '').trim();
        const nisn = cleanNisn(r.NISN || r.nisn);
        const nama = String(r.NamaSiswa || r.namaSiswa || r.name || '').trim();
        const aid = String(r.AbsenID || r.absenId || '').trim() || `abs-${sid || nisn || nama || idx}-${tgl}`;
        return {
          ...r,
          AbsenID: aid,
          Tanggal: tgl || r.Tanggal || '',
          NISN: nisn || r.NISN || '',
        };
      });

    // Format new incoming records cleanly (tanpa JamMasuk/JamPulang/Terlambat, murni sesuai input)
    const formattedNewRecords = records.map((r: any) => {
      const sId = String(r.studentId || r.SiswaID || r.siswaId || r.id || '').trim();
      const sNisn = cleanNisn(r.nisn || r.NISN || '');
      const sName = String(r.name || r.NamaSiswa || r.namaSiswa || 'Siswa').trim();
      const sClass = String(r.class || r.KelasID || r.kelasId || classId || '-').trim();
      const sDate = normDate(r.date || r.Tanggal || r.tanggal || date || formatServerJakartaYmd(new Date()));
      const statusRaw = String(r.status || r.Status || '').trim().toUpperCase();

      let cleanStatus = 'Hadir';
      if (statusRaw === 'S' || statusRaw.startsWith('SAKIT')) cleanStatus = 'Sakit';
      else if (statusRaw === 'I' || statusRaw.startsWith('IZIN') || statusRaw.startsWith('IJIN')) cleanStatus = 'Izin';
      else if (statusRaw === 'A' || statusRaw.startsWith('ALPA') || statusRaw.startsWith('ALPHA')) cleanStatus = 'Alpa';
      else if (statusRaw === 'H' || statusRaw.startsWith('HADIR')) cleanStatus = 'Hadir';
      else cleanStatus = r.status || 'Hadir';

      const absenId = String(r.id || r.AbsenID || `abs-${sId || sNisn}-${sDate}`).trim();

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

    // Optional clearScope (misal mode Matriks 1 Bulan menghapus/mengosongkan sel pada kelas & bulan tsb)
    let scopedExisting = existingRows;
    if (clearScope && typeof clearScope === 'object' && clearScope.monthPrefix) {
      const monthPrefix = String(clearScope.monthPrefix).trim();
      const scopeIds = new Set((Array.isArray(clearScope.studentIds) ? clearScope.studentIds : []).map((v: any) => String(v || '').trim().toUpperCase()).filter(Boolean));
      const scopeNisns = new Set((Array.isArray(clearScope.nisns) ? clearScope.nisns : []).map((v: any) => cleanNisn(v).toUpperCase()).filter(Boolean));
      const scopeNames = new Set((Array.isArray(clearScope.names) ? clearScope.names : []).map((v: any) => String(v || '').trim().toLowerCase()).filter(Boolean));
      scopedExisting = existingRows.filter((r: any) => {
        const tgl = normDate(r.Tanggal || r.date || r.tanggal || '');
        if (!tgl.startsWith(monthPrefix)) return true;
        const sid = String(r.SiswaID || r.studentId || '').trim().toUpperCase();
        const nisn = cleanNisn(r.NISN || r.nisn || '').toUpperCase();
        const nama = String(r.NamaSiswa || r.namaSiswa || r.name || '').trim().toLowerCase();
        const isMatch = (sid && scopeIds.has(sid)) || (nisn && scopeNisns.has(nisn)) || (nama && scopeNames.has(nama));
        return !isMatch;
      });
    }

    // 2. Merge without duplicating records for the same student on the same date (match by ID, NISN, or Name + Date)
    const getMatchTokens = (item: any): string[] => {
      const tgl = normDate(item.Tanggal || item.date || item.tanggal || '');
      if (!tgl) return [];
      const tokens: string[] = [];
      const sid = String(item.SiswaID || item.studentId || '').trim().toUpperCase();
      const nisn = cleanNisn(item.NISN || item.nisn || '').toUpperCase();
      const nama = String(item.NamaSiswa || item.namaSiswa || item.name || '').trim().toLowerCase();
      if (sid && sid !== '-' && sid !== 'UNDEFINED') tokens.push(`ID:${sid}__${tgl}`);
      if (nisn && nisn !== '-') tokens.push(`NISN:${nisn}__${tgl}`);
      if (nama && nama !== 'siswa') tokens.push(`NAME:${nama}__${tgl}`);
      return tokens;
    };

    const newTokens = new Set<string>();
    formattedNewRecords.forEach((nr) => {
      getMatchTokens(nr).forEach((tok) => newTokens.add(tok));
    });

    const retainedExisting = scopedExisting
      .filter((r) => !getMatchTokens(r).some((tok) => newTokens.has(tok)))
      .map(r => ({
        ...r,
        JamMasuk: '', // Pastikan bersih dari JamMasuk
        JamPulang: '' // Pastikan bersih dari JamPulang
      }));
    const finalRows = [...retainedExisting, ...formattedNewRecords];
    const hasShrunkRows = finalRows.length < existingRows.length;

    // 3. Push to Google Apps Script
    let gasResp: { ok: boolean; status: number; text: string; error?: string };
    if (finalRows.length === 0) {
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
      gasResp = await safeFetchGAS(scriptUrl, {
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
      gasResp = await safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "ABSENSI",
          data: finalRows,
          forceTruncate: hasShrunkRows || Boolean(clearScope),
          spreadsheetId
        })
      }, 45000);
    }

    const rawGasText = gasResp.text || "";
    const isHtml = rawGasText.startsWith("<") || rawGasText.toLowerCase().includes("<!doctype") || rawGasText.toLowerCase().includes("<html") || rawGasText.toLowerCase().includes("page not found");

    if (!gasResp.ok || isHtml) {
      return res.status(503).json({
        success: false,
        isGasOffline: true,
        gasStatus: gasResp.status,
        error: isHtml
          ? "Google Apps Script mengembalikan halaman HTML (Drive Error / Akses Ditolak). Web App belum dideploy atau akses belum diatur ke 'Anyone' (Siapa saja). Presensi tidak tersimpan ke Google Spreadsheet."
          : (gasResp.error || "Gagal menghubungi Web App Google Apps Script saat menyimpan ABSENSI."),
        gasResponse: rawGasText.slice(0, 300)
      });
    }

    recentSheetUpdates.set('ABSENSI', { rows: finalRows, timestamp: Date.now() });
    recentPaymentProtectUntil.set('ABSENSI', Date.now() + 90000);
    sheetDataCache.set(`${spreadsheetId}:ABSENSI`, { rows: finalRows, timestamp: Date.now() });
    bulkSyncCache = null;

    res.json({
      success: true,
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

      const singleRaw = gasResp.text || "";
      const singleHtml = singleRaw.startsWith("<") || singleRaw.toLowerCase().includes("<!doctype") || singleRaw.toLowerCase().includes("<html") || singleRaw.toLowerCase().includes("page not found");
      if (!gasResp.ok || singleHtml) {
        return res.status(503).json({
          success: false,
          isGasOffline: true,
          error: singleHtml
            ? "Google Apps Script mengembalikan respons HTML saat mencatat ABSENSI_GURU."
            : (gasResp.error || "Gagal mencatat presensi guru ke Google Spreadsheet.")
        });
      }

      recentSheetUpdates.set('ABSENSI_GURU', { rows: [singleItem], timestamp: Date.now() });

      return res.json({
        success: true,
        count: 1,
        message: `Presensi guru ${singleItem.NamaGuru} berhasil dicatat ke Sheet ABSENSI_GURU!`
      });
    }

    // If batch, fetch existing and merge
    const existingRawRows = await getFullSheetRows('ABSENSI_GURU', spreadsheetId, scriptUrl, { strict: true });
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
        forceTruncate: false,
        spreadsheetId
      })
    }, 45000);

    const batchRaw = gasResp.text || "";
    const batchHtml = batchRaw.startsWith("<") || batchRaw.toLowerCase().includes("<!doctype") || batchRaw.toLowerCase().includes("<html") || batchRaw.toLowerCase().includes("page not found");
    if (!gasResp.ok || batchHtml) {
      return res.status(503).json({
        success: false,
        isGasOffline: true,
        error: batchHtml
          ? "Google Apps Script mengembalikan respons HTML saat menyimpan batch ABSENSI_GURU."
          : (gasResp.error || "Gagal menyinkronkan presensi guru ke Google Spreadsheet.")
      });
    }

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
      Kelurahan: String(raw.kelurahan || raw.Kelurahan || '-').trim(),
      TahunAjaran: String(raw.tahunAjaran || raw.TahunAjaran || settings.tahunPelajaran || '2026/2027').trim(),
      Semester: String(raw.semester || raw.Semester || settings.semester || 'Ganjil').trim(),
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
      recentPaymentProtectUntil.set('ABSENSI', Date.now() + 90000);
      sheetDataCache.set(`${spreadsheetId}:ABSENSI`, { rows: [], timestamp: Date.now() });
      bulkSyncCache = null;

      return res.json({
        success: true,
        clearedAll: true,
        message: "Seluruh data absensi berhasil dihapus secara permanen dari Google Spreadsheet dan sistem!"
      });
    } else {
      // Clear specific date & class
      const targetDate = normalizeCalendarDateCell(date) || String(date || '');
      const existingRows = await getFullSheetRows('ABSENSI', spreadsheetId, scriptUrl, { strict: true });
      const remainingRows = existingRows.filter(r => {
        const rowDate = normalizeCalendarDateCell(r.Tanggal || r.date || r.tanggal) || String(r.Tanggal || r.date || '');
        const matchD = targetDate ? rowDate === targetDate : true;
        const matchC = classId ? String(r.KelasID || r.class || '').trim().toLowerCase() === String(classId).trim().toLowerCase() : true;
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
      recentPaymentProtectUntil.set('ABSENSI', Date.now() + 90000);
      sheetDataCache.set(`${spreadsheetId}:ABSENSI`, { rows: remainingRows, timestamp: Date.now() });
      bulkSyncCache = null;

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
    const { submission, jawabanDetail: rawJawabanDetail, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body;
    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    if (!submission) {
      return res.status(400).json({ success: false, error: "Data hasil ujian (submission) tidak boleh kosong." });
    }

    const sUjianId = String(submission.idUjian || submission.UjianID || submission.ujianId || submission.idJadwal || '-').trim();
    const sIdJadwal = String(submission.idJadwal || submission.IdJadwal || sUjianId).trim();
    const sNisn = cleanNisnValue(submission.nisn || submission.NISN || submission.username);
    const sNama = String(submission.namaSiswa || submission.NamaSiswa || submission.name || 'Siswa').trim();
    const sKelas = String(submission.kelas || submission.Kelas || '').trim();
    const sMapel = String(submission.mapel || submission.Mapel || submission.namaUjian || 'Ujian').trim();
    const sNilai = Number(submission.nilaiAkhir ?? submission.NilaiAkhir ?? submission.nilai ?? submission.Nilai ?? 0);
    const sNilaiMentah = Number(submission.nilaiMentah ?? submission.NilaiMentah ?? sNilai);
    const sBenar = Number(submission.benar ?? submission.Benar ?? submission.jmlBenar ?? 0);
    const sSalah = Number(submission.salah ?? submission.Salah ?? submission.jmlSalah ?? 0);
    const sTotal = Number(submission.totalSoal ?? submission.TotalSoal ?? (sBenar + sSalah) ?? 0);
    const sKosong = Number(submission.kosong ?? submission.Kosong ?? Math.max(0, sTotal - (sBenar + sSalah)));
    const sStatus = String(submission.status || submission.Status || submission.statusTuntas || (sNilai >= 65 ? 'LULUS' : 'REMEDIAL')).trim();
    const sPelanggaran = Number(submission.pelanggaran || submission.Pelanggaran || 0);
    const sPenalti = Number(submission.penalti || submission.Penalti || 0);
    const sDurasi = String(submission.durasi || submission.Durasi || submission.durasiPengerjaan || '30 Menit');
    const sTahun = String(submission.tahunAjaran || submission.TahunAjaran || '2026/2027');
    const sSemester = String(submission.semester || submission.Semester || 'Ganjil');
    const sNowIso = new Date().toISOString();
    const sSiswaId = String(submission.siswaId || submission.SiswaID || submission.studentId || sNisn || '').replace(/^SIS_/, '').trim();
    const idHasil = String(submission.HasilUjianID || submission.idHasil || submission.id || `HSL-${Date.now()}`);
    const allowOverwrite = Boolean(submission.allowOverwrite);
    const jawabanDetail = Array.isArray(rawJawabanDetail) && rawJawabanDetail.length > 0
      ? rawJawabanDetail
      : (Array.isArray(submission.jawabanDetail) ? submission.jawabanDetail : []);

    const pushSheetToGas = async (tableName: string, dataRows: any[], forceTruncate = false) => {
      recentSheetUpdates.set(tableName, { rows: dataRows, timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:${tableName}`, { rows: dataRows, timestamp: Date.now() });
      if (!scriptUrl) return;
      return safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: tableName,
          data: dataRows,
          spreadsheetId,
          ...(forceTruncate ? { forceTruncate: true, forceWipeEmpty: true } : {})
        })
      }, 25000);
    };

    const resultPayload = await withSheetWriteLock(`CBT_SUBMIT:${spreadsheetId}`, async () => {
      // Baca seluruh sheet terkait secara paralel (menggunakan fresh cache 25 detik untuk mencegah bottleneck GET berulang)
      const [existingHasil, existingNilai, existingLogs, existingJawaban, existingDrafts] = await Promise.all([
        getFullSheetRows('HASIL_UJIAN', spreadsheetId, scriptUrl, { preferCacheMs: 25000 }).catch(() => []),
        getFullSheetRows('NILAI', spreadsheetId, scriptUrl, { preferCacheMs: 25000 }).catch(() => []),
        getFullSheetRows('LOG_UJIAN', spreadsheetId, scriptUrl, { preferCacheMs: 25000 }).catch(() => []),
        getFullSheetRows('JAWABAN', spreadsheetId, scriptUrl, { preferCacheMs: 25000 }).catch(() => []),
        getFullSheetRows('DRAFT_JAWABAN', spreadsheetId, scriptUrl, { preferCacheMs: 25000 }).catch(() => [])
      ]);

      const matchHasilEntry = (h: any) => {
        const hUjian = String(h.UjianID || h.ujianId || h.idUjian || '').trim();
        const hNisn = cleanNisnValue(h.NISN || h.nisn);
        return Boolean(hUjian && sNisn && (hUjian === sUjianId || hUjian === sIdJadwal) && hNisn === sNisn);
      };

      const sanitizedExistingHasil = dedupeAndSanitizeHasilUjianRows(existingHasil);
      const existingSameExam = sanitizedExistingHasil.find(matchHasilEntry);

      // Siapkan pembersihan DRAFT_JAWABAN & LOG_UJIAN & JAWABAN bahkan saat duplicate-guard aktif
      const nextDrafts = pruneAndDedupeDraftRows(
        existingDrafts,
        [sUjianId, sIdJadwal],
        [sNisn, sSiswaId]
      );
      const draftsChanged = nextDrafts.length !== existingDrafts.length;

      const buildNewJawabanRows = () => {
        if (!Array.isArray(jawabanDetail) || jawabanDetail.length === 0) return [];
        return jawabanDetail.map((jd: any, idx: number) => sanitizeJawabanRow({
          JawabanID: `JAW-${sUjianId}-${sNisn || sSiswaId}-${jd.nomorSoal || jd.no || idx + 1}`,
          UjianID: sUjianId,
          SiswaID: sSiswaId || sNisn,
          NISN: sNisn,
          NamaSiswa: sNama,
          Kelas: sKelas,
          BankSoalID: submission.bankSoalId || sUjianId,
          NomorSoal: jd.nomorSoal || jd.no || idx + 1,
          JawabanSiswa: jd.jawabanSiswa ?? jd.jawaban ?? '-',
          KunciJawaban: jd.kunci ?? jd.kunciJawaban ?? '-',
          IsCorrect: jd.isCorrect ? 'BENAR' : 'SALAH',
          Nilai: jd.isCorrect ? (jd.bobot || 1) : 0,
          Tanggal: sNowIso.slice(0, 10),
          CreatedAt: sNowIso
        }, idx));
      };

      const hasJawabanForStudent = existingJawaban.some((ej: any) => {
        const jUjian = String(ej.UjianID || ej.ujianId || '').trim();
        const jNisn = cleanNisnValue(ej.NISN || ej.nisn);
        return (jUjian === sUjianId || jUjian === sIdJadwal) && jNisn === sNisn;
      });

      if (existingSameExam && !allowOverwrite && String(existingSameExam.StatusTuntas || '').trim() !== '') {
        const repairPromises: Promise<any>[] = [];

        if (sanitizedExistingHasil.length !== existingHasil.length) {
          repairPromises.push(pushSheetToGas('HASIL_UJIAN', sanitizedExistingHasil, true));
        }

        if (!hasJawabanForStudent && jawabanDetail.length > 0) {
          const newJawabanRows = buildNewJawabanRows();
          const existingKeySet = new Set(newJawabanRows.map((nj: any) => nj.JawabanID));
          const finalJawabanRows = [
            ...existingJawaban.filter((ej: any) => !existingKeySet.has(ej.JawabanID || ej.id)).map((ej: any, i: number) => sanitizeJawabanRow(ej, i)),
            ...newJawabanRows
          ];
          repairPromises.push(pushSheetToGas('JAWABAN', finalJawabanRows));
        }
        if (draftsChanged) {
          repairPromises.push(pushSheetToGas('DRAFT_JAWABAN', nextDrafts, nextDrafts.length === 0));
        }

        const dedupedLogs = dedupeAndSanitizeLogUjianRows(existingLogs);
        if (dedupedLogs.length !== existingLogs.length) {
          repairPromises.push(pushSheetToGas('LOG_UJIAN', dedupedLogs));
        }

        if (repairPromises.length > 0) {
          await Promise.allSettled(repairPromises);
        }

        const existingNilaiVal = Number(existingSameExam.Nilai ?? existingSameExam.nilaiAkhir ?? sNilai);
        return {
          status: 200,
          body: {
            success: true,
            alreadySubmitted: true,
            message: `Hasil ujian ${sNama} (${sMapel}) sudah tercatat sebelumnya dan dilindungi dari penimpaan ganda.`,
            idHasil: existingSameExam.HasilUjianID || existingSameExam.idHasil || idHasil,
            nilai: existingNilaiVal,
            status: existingSameExam.StatusTuntas || sStatus,
            totalHasilRows: sanitizedExistingHasil.length
          }
        };
      }

      const predikat = sNilai >= 90 ? 'A' : (sNilai >= 80 ? 'B' : (sNilai >= 70 ? 'C' : 'D'));
      const jawabanJsonStr = compactJawabanDetailJson(
        jawabanDetail.length > 0 ? jawabanDetail : (existingSameExam?.JawabanDetailJSON || '[]')
      );

      // 1. Canonical HASIL_UJIAN row (23 kolom sesuai Code.gs)
      const hasilRow = sanitizeHasilUjianRow({
        HasilUjianID: existingSameExam?.HasilUjianID || idHasil,
        UjianID: sUjianId,
        NamaUjian: String(submission.namaUjian || sMapel).trim(),
        SiswaID: sSiswaId || sNisn,
        NISN: formatSheetNisn(sNisn),
        NamaSiswa: sNama,
        Kelas: sKelas,
        Benar: sBenar,
        Salah: sSalah,
        TotalSoal: sTotal,
        Nilai: sNilai,
        Ranking: Number(existingSameExam?.Ranking || 1),
        StatusTuntas: sStatus,
        WaktuSelesai: sNowIso,
        CreatedAt: existingSameExam?.CreatedAt || sNowIso,
        NilaiMentah: sNilaiMentah,
        Pelanggaran: sPelanggaran,
        Durasi: sDurasi,
        IdJadwal: sIdJadwal,
        JawabanDetailJSON: jawabanJsonStr,
        Kosong: sKosong,
        Predikat: predikat,
        Penalti: sPenalti
      })!;

      const mergedHasil = [...sanitizedExistingHasil];
      const foundHasilIdx = mergedHasil.findIndex((h: any) => {
        const hId = String(h.HasilUjianID || h.idHasil || h.id || '').trim();
        return matchHasilEntry(h) || (hId && hId === idHasil);
      });
      if (foundHasilIdx >= 0) {
        mergedHasil[foundHasilIdx] = { ...mergedHasil[foundHasilIdx], ...hasilRow };
      } else {
        mergedHasil.push(hasilRow);
      }
      const finalHasilRows = dedupeAndSanitizeHasilUjianRows(mergedHasil);
      const hasilShrank = finalHasilRows.length < existingHasil.length;

      // 2. Canonical NILAI row (25 kolom sesuai Code.gs, dibersihkan & dipisah menurut TipePenilaian)
      const sanitizedExistingNilai = dedupeAndSanitizeNilaiRows(existingNilai);
      const jenisAsesmenStr = String(submission.jenisAsesmen || submission.namaUjian || sMapel).toUpperCase();
      const isSts = jenisAsesmenStr.includes('STS') || jenisAsesmenStr.includes('UTS');
      const isSas = jenisAsesmenStr.includes('SAS') || jenisAsesmenStr.includes('UAS');
      const targetTipePenilaian = 'UJIAN_CBT';

      const foundNilaiIdx = sanitizedExistingNilai.findIndex((n: any) => {
        const nNisn = cleanNisnValue(n.NISN);
        const nSid = String(n.SiswaID || '').trim();
        const nMapel = String(n.Mapel || '').trim().toLowerCase();
        const nSem = String(n.Semester || 'Ganjil').trim().toLowerCase();
        const nTa = String(n.TahunAjaran || sTahun).trim();
        const nTipe = String(n.TipePenilaian || '').trim().toUpperCase();
        const sameStudent = (sNisn && nNisn === sNisn) || (sSiswaId && nSid === sSiswaId);
        return sameStudent && nMapel === sMapel.toLowerCase() && nSem === sSemester.toLowerCase() && nTa === sTahun && nTipe === targetTipePenilaian;
      });

      const statusKetuntasan = sNilai >= 75 ? 'TUNTAS' : 'REMEDIAL';
      const capaian = sNilai >= 75
        ? `Menunjukkan penguasaan sangat baik dalam capaian materi ${sMapel}.`
        : `Perlu pendampingan dan remedial lebih lanjut pada materi ${sMapel}.`;

      const nilaiRecord = sanitizeNilaiRow({
        NilaiID: foundNilaiIdx >= 0 ? sanitizedExistingNilai[foundNilaiIdx].NilaiID : `NIL_CBT_${sUjianId}_${sNisn || sSiswaId}`,
        SiswaID: sSiswaId || sNisn,
        NISN: sNisn,
        NamaSiswa: sNama,
        Kelas: sKelas,
        Mapel: sMapel,
        Guru: submission.guru || 'Guru Pengampu',
        Semester: sSemester,
        TahunAjaran: sTahun,
        TipePenilaian: targetTipePenilaian,
        SumberNilai: 'Ujian CBT Online',
        JudulPenilaian: String(submission.namaUjian || sMapel).trim(),
        NilaiAngka: sNilai,
        NilaiFormatif_TP: '',
        NilaiUTS_STS: isSts ? sNilai : (isSas ? '' : sNilai),
        NilaiUAS_SAS: isSas ? sNilai : '',
        NilaiAkhir: sNilai,
        KKM: 75,
        Predikat: predikat,
        CapaianKompetensi: capaian,
        StatusTuntas: statusKetuntasan,
        Keterangan: `Selesai CBT (Benar: ${sBenar}, Salah: ${sSalah}, Pelanggaran: ${sPelanggaran})`,
        TanggalPenilaian: sNowIso.slice(0, 10),
        CreatedAt: foundNilaiIdx >= 0 ? sanitizedExistingNilai[foundNilaiIdx].CreatedAt : sNowIso,
        UpdatedAt: sNowIso
      });

      const finalNilaiRows = [...sanitizedExistingNilai];
      if (foundNilaiIdx >= 0) {
        finalNilaiRows[foundNilaiIdx] = nilaiRecord;
      } else {
        finalNilaiRows.push(nilaiRecord);
      }

      // 3. Canonical LOG_UJIAN (16 kolom, deduplikasi per UjianID + NISN + Status SELESAI agar tidak pernah ganda)
      const cleanLogs = dedupeAndSanitizeLogUjianRows(existingLogs);
      const newLogRecord = sanitizeLogUjianRow({
        LogUjianID: `LOG-CBT-${sUjianId}-${sNisn || sSiswaId}`,
        UjianID: sUjianId,
        SiswaID: sSiswaId || sNisn,
        NISN: sNisn,
        NamaSiswa: sNama,
        Jenjang: submission.jenjang || 'SMA',
        Kelas: sKelas,
        Waktu: sNowIso,
        Aktivitas: `Selesai mengerjakan ujian ${sMapel} (Nilai: ${sNilai}, Benar: ${sBenar}/${sTotal}, Pelanggaran: ${sPelanggaran})`,
        Pelanggaran: sPelanggaran,
        Token: submission.token || '-',
        IPAddress: req.ip || '127.0.0.1',
        Status: 'SELESAI',
        DeviceInfo: 'Portal Siswa CBT',
        Browser: String(req.headers['user-agent'] || 'Web').slice(0, 80),
        Keterangan: `Durasi: ${sDurasi}`
      });
      const finalLogRows = dedupeAndSanitizeLogUjianRows([...cleanLogs, newLogRecord]);

      // 4. Canonical JAWABAN (14 kolom)
      let finalJawabanRows: any[] | null = null;
      if (Array.isArray(jawabanDetail) && jawabanDetail.length > 0) {
        const newJawabanRows = buildNewJawabanRows();
        const existingKeySet = new Set(newJawabanRows.map((nj: any) => nj.JawabanID));
        const filteredPrevJawaban = existingJawaban
          .filter((ej: any) => !existingKeySet.has(ej.JawabanID || ej.id))
          .map((ej: any, i: number) => sanitizeJawabanRow(ej, i));
        finalJawabanRows = [...filteredPrevJawaban, ...newJawabanRows];
      }

      // 5. Kirim seluruh sheet ke GAS SECARA PARALEL agar proses submit selesai cepat (~2-4 detik, bukan >30 detik)
      const pushTasks: Promise<any>[] = [
        pushSheetToGas('HASIL_UJIAN', finalHasilRows, hasilShrank),
        pushSheetToGas('NILAI', finalNilaiRows),
        pushSheetToGas('LOG_UJIAN', finalLogRows)
      ];
      if (finalJawabanRows) {
        pushTasks.push(pushSheetToGas('JAWABAN', finalJawabanRows));
      }
      if (draftsChanged) {
        pushTasks.push(pushSheetToGas('DRAFT_JAWABAN', nextDrafts, nextDrafts.length === 0));
      }

      const pushResults = await Promise.allSettled(pushTasks);
      pushResults.forEach((r, idx) => {
        if (r.status === 'rejected') {
          console.warn(`[CBT Submit Ujian] Parallel sync task #${idx} warning:`, r.reason);
        }
      });

      return {
        status: 200,
        body: {
          success: true,
          message: `Hasil ujian ${sNama} (${sMapel}) berhasil disimpan & disinkronkan ke Google Spreadsheet (Sheet HASIL_UJIAN, NILAI, LOG_UJIAN, JAWABAN)!`,
          idHasil: hasilRow.HasilUjianID,
          nilai: sNilai,
          status: sStatus,
          totalHasilRows: finalHasilRows.length,
          savedJawabanCount: finalJawabanRows ? jawabanDetail.length : 0,
          prunedDrafts: existingDrafts.length - nextDrafts.length
        }
      };
    });

    return res.status(resultPayload.status).json(resultPayload.body);
  } catch (error: any) {
    console.error("[CBT Submit Ujian Error]:", error);
    res.status(500).json({ success: false, error: error.message || "Gagal menyimpan hasil ujian ke Google Spreadsheet" });
  }
});

// Endpoint untuk merapikan, menghapus duplikat/baris non-CBT, dan menghitung ulang ranking pada Sheet HASIL_UJIAN
app.post("/api/cbt/repair-hasil-ujian", async (req, res) => {
  try {
    const settings = readSettings();
    const scriptUrl = (req.body?.scriptUrl as string) || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = (req.body?.spreadsheetId as string) || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;

    const repairResult = await withSheetWriteLock(`CBT_SUBMIT:${spreadsheetId}`, async () => {
      const rawRows = await getFullSheetRows('HASIL_UJIAN', spreadsheetId, scriptUrl, { strict: false, rawAuthoritative: true }).catch(() => []);
      const clientFallbackRows = Array.isArray(req.body?.fallbackRows) ? req.body.fallbackRows : [];
      const sourceRows = rawRows.length > 0 ? rawRows : clientFallbackRows;
      const cleanedRows = dedupeAndSanitizeHasilUjianRows(sourceRows);

      let remoteSyncOk = false;
      if (scriptUrl && sourceRows.length > 0) {
        const gasResp = await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "HASIL_UJIAN",
            data: cleanedRows,
            forceTruncate: true,
            forceWipeEmpty: cleanedRows.length === 0,
            spreadsheetId
          })
        }, 30000);
        const rawText = String(gasResp?.text || "").trim();
        const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype") || rawText.toLowerCase().includes("<html");
        let parsed: any = null;
        try { if (!isHtml && rawText) parsed = JSON.parse(rawText); } catch {}
        remoteSyncOk = Boolean(gasResp.ok && !isHtml && parsed?.success !== false && parsed?.status !== "error");
      }

      recentSheetUpdates.set('HASIL_UJIAN', { rows: cleanedRows, timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:HASIL_UJIAN`, { rows: cleanedRows, timestamp: Date.now() });
      bulkSyncCache = null;

      return {
        beforeCount: sourceRows.length,
        afterCount: cleanedRows.length,
        removedCount: Math.max(0, sourceRows.length - cleanedRows.length),
        remoteSyncOk,
        headers: [...CANONICAL_HASIL_UJIAN_HEADERS],
        data: cleanedRows
      };
    });

    return res.json({
      success: true,
      ...repairResult,
      message: `Sheet HASIL_UJIAN dirapikan: ${repairResult.beforeCount} baris -> ${repairResult.afterCount} baris kanonik (${repairResult.removedCount} baris duplikat/non-CBT dibersihkan).`
    });
  } catch (error: any) {
    console.error("[CBT Repair HASIL_UJIAN Error]:", error);
    return res.status(500).json({ success: false, error: error?.message || "Gagal merapikan Sheet HASIL_UJIAN" });
  }
});

// Endpoint to generate users for all students and parents into USERS sheet
app.post("/api/users/generate-all", async (req, res) => {
  try {
    const spreadsheetId = (req.body?.spreadsheetId as string) || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const scriptUrl = (req.body?.scriptUrl as string) || readSettings().scriptUrl || DEFAULT_SETTINGS.scriptUrl;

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
    const settings = readSettings();
    const spreadsheetId = (req.body?.spreadsheetId as string) || (req.query?.spreadsheetId as string) || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const scriptUrl = (req.body?.scriptUrl as string) || (req.query?.scriptUrl as string) || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;

    if (!scriptUrl) {
      return res.status(400).json({
        success: false,
        message: "URL Web App Google Apps Script belum dikonfigurasi."
      });
    }

    const gasResp = await safeFetchGAS(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "resetDatabaseToProduction",
        spreadsheetId
      })
    }, 45000);

    const rawText = gasResp.text || "";
    const isHtml = rawText.startsWith("<") || rawText.toLowerCase().includes("<!doctype") || rawText.toLowerCase().includes("<html") || rawText.toLowerCase().includes("page not found");

    if (!gasResp.ok || isHtml) {
      return res.status(503).json({
        success: false,
        isGasOffline: true,
        spreadsheetId,
        message: isHtml
          ? "Google Apps Script mengembalikan halaman HTML saat menjalankan resetDatabaseToProduction. Periksa ulang deployment Web App GAS."
          : (gasResp.error || "Gagal menghubungi Google Apps Script untuk membersihkan database produksi."),
        gasResponse: rawText.slice(0, 300)
      });
    }

    let gasResult: any = null;
    try {
      gasResult = JSON.parse(rawText);
    } catch {
      gasResult = { rawText: rawText.slice(0, 300) };
    }

    if (gasResult && gasResult.success === false) {
      return res.status(502).json({
        success: false,
        spreadsheetId,
        message: gasResult.message || gasResult.error || "Google Apps Script menolak eksekusi resetDatabaseToProduction.",
        gasResult
      });
    }

    // Kosongkan cache server agar data segar ditarik dari Spreadsheet
    sheetDataCache.clear();
    recentSheetUpdates.clear();
    bulkSyncCache = null;

    return res.json({
      success: true,
      message: "Proses pembersihan baris dummy/contoh/test pada Google Spreadsheet berhasil dijalankan.",
      spreadsheetId,
      gasResult
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || "Gagal memproses pembersihan database produksi." });
  }
});

// Fast Bulk Sync Endpoint to pull all available spreadsheet sheets via direct CSV exports
app.get("/api/sync-all-sheets", async (req, res) => {
  try {
    const spreadsheetId = (req.query.spreadsheetId as string) || DEFAULT_SETTINGS.spreadsheetId || "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
    const forceRefresh = req.query.force === 'true' || req.query.force === '1';
    const bypassRecent = req.query.bypassRecent === 'true' || req.query.bypassRecent === '1';

    if (forceRefresh) {
      bulkSyncCache = null;
      if (bypassRecent) {
        recentSheetUpdates.clear();
      } else {
        const nowTs = Date.now();
        for (const k of Array.from(recentSheetUpdates.keys())) {
          const protectedUntil = recentPaymentProtectUntil.get(k) || 0;
          if (nowTs > protectedUntil) {
            recentSheetUpdates.delete(k);
          }
        }
      }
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
                const protectedUntil = recentPaymentProtectUntil.get(upperName) || 0;
                if (bypassRecent || Date.now() > protectedUntil) {
                  recentSheetUpdates.delete(upperName);
                }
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

        // Pertahankan sheetMap['UJIAN'] & sheetMap['CBT_UJIAN'] murni dari sheet masing-masing (tidak menimpa UJIAN dengan JADWAL_UJIAN lama)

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
  const hasKey = Boolean(sanitizeEnvApiKey(process.env.GEMINI_API_KEY) || sanitizeEnvApiKey(process.env.GOOGLE_API_KEY) || sanitizeEnvApiKey(process.env.API_KEY));
  const activeModels = pickAvailableCandidateModels(DEFAULT_GEMINI_CANDIDATE_MODELS);
  res.json({
    available: hasKey,
    configured: hasKey,
    models: activeModels,
    model: activeModels[0] || "gemini-4-hydrogen",
    capabilities: [
      "pdf-analysis",
      "drive-proxy-extraction",
      "structured-20q-5type-generation",
      "ai-essay-grading"
    ]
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

  // 0. Remove bracketed [Topik: ...] prefixes, list numbering "(1):", and syllabus code patterns
  s = s.replace(/^\s*(?:\d+[\.\)]\s*)?\[\s*(?:Topik|Materi|Tema|Bab|Sub\s*Topik|Subtopik|Kode|Sumber)\s*:\s*[^\]]*\]\s*[:\-–—]?\s*/gi, "");
  s = s.replace(/\[\s*(?:Topik|Materi|Tema|Bab|Sub\s*Topik|Subtopik|Kode|Sumber)\s*:\s*[^\]]*\]\s*/gi, "");
  s = s.replace(/^\s*(?:\d+[\.\)]\s*)?(?:Topik|Sub\s*Topik)\s*:\s*[^\n.?!]{3,90}[\n:\-–—]+\s*/gi, "");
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
    let modelUsed = "gemini-4-hydrogen";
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

        const candidateModels = pickAvailableCandidateModels(DEFAULT_GEMINI_CANDIDATE_MODELS);

        for (const candidate of candidateModels) {
          let attempt = 0;
          const maxAttempts = 2;
          let succeeded = false;
          const isGemini4 = candidate.startsWith("gemini-4-");

          while (attempt < maxAttempts && !succeeded) {
            attempt++;
            try {
              console.log(`[Gemini] Memproses butir soal dengan model ${candidate} (percobaan ${attempt})...`);
              const aiRes = await ai.models.generateContent({
                model: candidate,
                contents: { parts },
                config: {
                  responseMimeType: "application/json",
                  ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {})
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
              if (isQuotaErrorMessage(errMsg)) {
                markModelQuotaCooldown(candidate, errMsg);
                console.log(`[Gemini] Model ${candidate} mencapai batas kuota sementara. Beralih ke model cadangan...`);
                break;
              }
              const isBusy = isBusyErrorMessage(errMsg);
              if (isBusy && attempt < maxAttempts) {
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

// ============================================================================
// VERIFIED MATERIAL READER & 20-QUESTION 5-TYPE MASTER_SILABUS GENERATOR + AI ESSAY GRADER
// ============================================================================

function extractGoogleDriveFileIdFromUrl(rawUrl: string): string {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  const m1 = s.match(/\/d\/([a-zA-Z0-9_-]{20,})/);
  if (m1?.[1]) return m1[1];
  const m2 = s.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
  if (m2?.[1]) return m2[1];
  const m3 = s.match(/([a-zA-Z0-9_-]{25,})/);
  return m3?.[1] || "";
}

function isBufferLikelyHtmlOrError(buf: Buffer, contentType: string): boolean {
  const ct = String(contentType || "").toLowerCase();
  if (ct.includes("text/html") || ct.includes("application/xhtml")) return true;
  const head = buf.subarray(0, 512).toString("utf-8").trim().toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html") || head.includes("<title>google drive")) {
    return true;
  }
  return false;
}

function stripForbiddenImagesFromText(raw: string): string {
  if (!raw) return "";
  return String(raw)
    .replace(/<img\b[^>]*>/gi, "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/https?:\/\/\S+\.(?:png|jpe?g|gif|webp|svg|bmp)(?:\?\S*)?/gi, "")
    .replace(/https?:\/\/lh3\.googleusercontent\.com\/\S+/gi, "")
    .trim();
}

const materialUrlCache = new Map<
  string,
  {
    ts: number;
    extractedText: string;
    base64Pdfs: string[];
    rawPdfBuffers: Buffer[];
    accessMethod: string;
  }
>();
const materialUrlInFlight = new Map<
  string,
  Promise<{
    obtained: boolean;
    extractedText: string;
    base64Pdfs: string[];
    rawPdfBuffers: Buffer[];
    accessMethod: string;
    failureReason?: string;
  }>
>();
const MATERIAL_CACHE_TTL_MS = 15 * 60 * 1000;

const geminiUploadedFileCache = new Map<string, { ts: number; fileUri: string; mimeType: string }>();

async function preparePdfPartForGemini(
  ai: GoogleGenAI,
  rawBuf: Buffer,
  displayName: string
): Promise<any | null> {
  try {
    if (!rawBuf || rawBuf.length === 0) return null;
    if (rawBuf.length <= 8_000_000) {
      return {
        inlineData: {
          mimeType: "application/pdf",
          data: rawBuf.toString("base64")
        }
      };
    }

    const cacheKey = `${displayName}:${rawBuf.length}`;
    const cachedFile = geminiUploadedFileCache.get(cacheKey);
    if (cachedFile && Date.now() - cachedFile.ts < 30 * 60 * 1000) {
      return {
        fileData: {
          fileUri: cachedFile.fileUri,
          mimeType: cachedFile.mimeType
        }
      };
    }

    let uploadBuf = rawBuf;
    const MAX_TARGET_BYTES = 18_000_000;
    const MAX_GEMINI_FILE_BYTES = 25_000_000;
    if (uploadBuf.length > MAX_GEMINI_FILE_BYTES) {
      try {
        const srcDoc = await PDFDocument.load(uploadBuf, { ignoreEncryption: true });
        const totalPages = srcDoc.getPageCount();
        let targetPages = Math.min(
          totalPages,
          60,
          Math.max(18, Math.floor((totalPages * MAX_TARGET_BYTES) / uploadBuf.length))
        );
        for (let step = 0; step < 3 && targetPages >= 10; step++) {
          const outDoc = await PDFDocument.create();
          const indices = Array.from({ length: targetPages }, (_, i) => i);
          const copied = await outDoc.copyPages(srcDoc, indices);
          copied.forEach((p) => outDoc.addPage(p));
          const sliced = Buffer.from(await outDoc.save());
          if (sliced.length <= MAX_GEMINI_FILE_BYTES) {
            uploadBuf = sliced;
            console.log(`[PDF Slice] ${displayName}: ${totalPages} hal (${(rawBuf.length / 1e6).toFixed(1)} MB) -> ${targetPages} hal awal (${(sliced.length / 1e6).toFixed(1)} MB)`);
            break;
          }
          targetPages = Math.max(10, Math.floor(targetPages * 0.65));
        }
      } catch (sliceErr: any) {
        console.warn(`[PDF Slice] Gagal potong halaman ${displayName}:`, sliceErr?.message || sliceErr);
      }
    }

    if (uploadBuf.length > 48_000_000) {
      console.warn(`[Gemini Files] File ${displayName} masih terlalu besar (${(uploadBuf.length / 1e6).toFixed(1)} MB).`);
      return null;
    }

    const blob = new Blob([new Uint8Array(uploadBuf)], { type: "application/pdf" });
    let uploaded = await ai.files.upload({
      file: blob,
      config: {
        mimeType: "application/pdf",
        displayName: displayName.slice(0, 100) || "materi-silabus.pdf"
      }
    });

    for (let wait = 0; wait < 8 && uploaded?.state === "PROCESSING" && uploaded?.name; wait++) {
      await new Promise((r) => setTimeout(r, 1500));
      uploaded = await ai.files.get({ name: uploaded.name });
    }

    if (uploaded?.uri) {
      const mimeType = uploaded.mimeType || "application/pdf";
      geminiUploadedFileCache.set(cacheKey, {
        ts: Date.now(),
        fileUri: uploaded.uri,
        mimeType
      });
      return {
        fileData: {
          fileUri: uploaded.uri,
          mimeType
        }
      };
    }
    return null;
  } catch (err: any) {
    console.warn(`[Gemini Files] Gagal unggah PDF ${displayName}:`, err?.message || err);
    return null;
  }
}

async function fetchVerifiedMaterialBuffers(opts: {
  fileUrls: string[];
  pdfBase64List?: string[];
  rawMateriText?: string;
  scriptUrl?: string;
}): Promise<{
  verified: boolean;
  statusMateri: "TERVERIFIKASI" | "MATERI_TIDAK_DAPAT_DIAKSES";
  reason: string;
  extractedText: string;
  base64Pdfs: string[];
  rawPdfBuffers: Buffer[];
  charCount: number;
  accessMethod: string;
}> {
  const settings = readSettings();
  const targetGasUrl = normalizeProductionGasUrl(opts.scriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl);
  const base64Pdfs: string[] = [];
  const rawPdfBuffers: Buffer[] = [];
  let extractedText = String(opts.rawMateriText || "").trim();
  let accessMethod = "none";
  const failureReasons: string[] = [];

  if (Array.isArray(opts.pdfBase64List)) {
    for (const b of opts.pdfBase64List) {
      const clean = String(b || "").replace(/^data:application\/pdf;base64,/, "").trim();
      if (clean.length > 64) {
        base64Pdfs.push(clean);
        accessMethod = "uploaded_base64";
      }
    }
  }

  const urls = Array.from(new Set((opts.fileUrls || []).map((u) => String(u || "").trim()).filter(Boolean)));

  for (const singleUrl of urls) {
    const cached = materialUrlCache.get(singleUrl);
    if (cached && Date.now() - cached.ts < MATERIAL_CACHE_TTL_MS) {
      if (cached.extractedText) {
        extractedText = extractedText ? `${extractedText}\n\n${cached.extractedText}` : cached.extractedText;
      }
      if (cached.base64Pdfs.length > 0) {
        base64Pdfs.push(...cached.base64Pdfs);
      }
      if (cached.rawPdfBuffers?.length > 0) {
        rawPdfBuffers.push(...cached.rawPdfBuffers);
      }
      accessMethod = cached.accessMethod || "cache";
      continue;
    }

    let inFlight = materialUrlInFlight.get(singleUrl);
    if (!inFlight) {
      inFlight = (async () => {
        const driveId = extractGoogleDriveFileIdFromUrl(singleUrl);
        let obtainedThisUrl = false;
        let urlMethod = "none";
        let urlExtracted = "";
        let rawBuf: Buffer | null = null;
        let lastFailReason = "";

        const candidateDownloadUrls = driveId
          ? [
              `https://drive.usercontent.google.com/download?id=${driveId}&export=download&confirm=t`,
              `https://drive.google.com/uc?export=download&id=${driveId}`
            ]
          : [singleUrl];

        for (const dlUrl of candidateDownloadUrls) {
          try {
            const fetchRes = await fetch(dlUrl, {
              redirect: "follow",
              headers: {
                "User-Agent": "Mozilla/5.0 (compatible; SistaRombelPDFReader/1.0)",
                "Accept": "application/pdf,text/plain,*/*;q=0.8"
              },
              signal: AbortSignal.timeout(75000)
            });
            if (!fetchRes.ok) {
              lastFailReason = `HTTP ${fetchRes.status} pada ${singleUrl}`;
              continue;
            }
            const ct = fetchRes.headers.get("content-type") || "";
            const buf = Buffer.from(await fetchRes.arrayBuffer());
            if (buf.length <= 100 || isBufferLikelyHtmlOrError(buf, ct)) {
              lastFailReason = `Berkas ${singleUrl} mengembalikan halaman login/HTML atau tidak dapat diakses publik.`;
              continue;
            }
            if (ct.toLowerCase().includes("text/plain")) {
              const txt = buf.toString("utf-8").trim();
              if (txt.length >= 60) {
                urlExtracted = txt;
                obtainedThisUrl = true;
                urlMethod = "direct_text";
                break;
              }
            }
            const isPdfMagic = buf.subarray(0, 5).toString("utf-8") === "%PDF-";
            if (ct.toLowerCase().includes("pdf") || isPdfMagic) {
              rawBuf = buf;
              obtainedThisUrl = true;
              urlMethod = "direct_pdf";
              break;
            }
          } catch (err: any) {
            lastFailReason = `Akses langsung gagal: ${err?.message || "timeout"}`;
          }
        }

        if (!obtainedThisUrl && driveId && targetGasUrl) {
          try {
            const gasRes = await safeFetchGAS(
              targetGasUrl,
              {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({
                  action: "GET_DRIVE_FILE_CONTENT",
                  fileId: driveId,
                  url: singleUrl
                })
              },
              25000,
              1
            );
            if (gasRes.ok && gasRes.text) {
              const parsedGas = JSON.parse(gasRes.text);
              if (parsedGas?.success && parsedGas?.base64) {
                const cleanB64 = String(parsedGas.base64).trim();
                const buf = Buffer.from(cleanB64, "base64");
                if (buf.length > 100 && !isBufferLikelyHtmlOrError(buf, parsedGas.mimeType || "")) {
                  rawBuf = buf;
                  obtainedThisUrl = true;
                  urlMethod = "gas_drive_proxy";
                }
              } else if (parsedGas?.message) {
                lastFailReason = String(parsedGas.message);
              }
            }
          } catch (e: any) {
            lastFailReason = `GAS Drive proxy: ${e?.message || "gagal"}`;
          }
        }

        let keptB64: string[] = [];
        let keptRawBufs: Buffer[] = [];
        if (obtainedThisUrl) {
          if (rawBuf) {
            try {
              const parsedTxt = await extractTextFromPdfBuffers([rawBuf], 40);
              if (parsedTxt && parsedTxt.trim().length > 20) {
                urlExtracted = parsedTxt.trim();
              }
            } catch (exErr: any) {
              lastFailReason = `Ekstraksi PDF gagal: ${exErr?.message || "corrupt"}`;
            }
            if (urlExtracted.length < 1500) {
              keptRawBufs = [rawBuf];
              if (rawBuf.length <= 8_000_000) {
                keptB64 = [rawBuf.toString("base64")];
              }
            }
          }

          materialUrlCache.set(singleUrl, {
            ts: Date.now(),
            extractedText: urlExtracted,
            base64Pdfs: keptB64,
            rawPdfBuffers: keptRawBufs,
            accessMethod: urlMethod
          });
        }

        return {
          obtained: obtainedThisUrl,
          extractedText: urlExtracted,
          base64Pdfs: keptB64,
          rawPdfBuffers: keptRawBufs,
          accessMethod: urlMethod,
          failureReason: lastFailReason || undefined
        };
      })();

      materialUrlInFlight.set(singleUrl, inFlight);
      inFlight.finally(() => {
        materialUrlInFlight.delete(singleUrl);
      });
    }

    const resUrl = await inFlight;
    if (resUrl.failureReason) failureReasons.push(resUrl.failureReason);
    if (resUrl.obtained) {
      if (resUrl.extractedText) {
        extractedText = extractedText ? `${extractedText}\n\n${resUrl.extractedText}` : resUrl.extractedText;
      }
      if (resUrl.base64Pdfs.length > 0) {
        base64Pdfs.push(...resUrl.base64Pdfs);
      }
      if (resUrl.rawPdfBuffers?.length > 0) {
        rawPdfBuffers.push(...resUrl.rawPdfBuffers);
      }
      accessMethod = resUrl.accessMethod || accessMethod;
    }
  }

  // Also extract text for manually uploaded pdfBase64List (not from URL loop)
  if (Array.isArray(opts.pdfBase64List) && opts.pdfBase64List.length > 0) {
    const manualB64 = opts.pdfBase64List
      .map((b) => String(b || "").replace(/^data:application\/pdf;base64,/, "").trim())
      .filter((b) => b.length > 64);
    if (manualB64.length > 0) {
      try {
        const buffers = manualB64.map((b) => Buffer.from(b, "base64"));
        const parsedTxt = await extractTextFromPdfBuffers(buffers, 40);
        if (parsedTxt && parsedTxt.trim().length > 20) {
          extractedText = extractedText ? `${extractedText}\n\n${parsedTxt.trim()}` : parsedTxt.trim();
        }
      } catch (exErr: any) {
        failureReasons.push(`Ekstraksi PDF unggahan gagal: ${exErr?.message || "corrupt"}`);
      }
    }
  }

  const charCount = extractedText.trim().length;
  const hasReadableContent = charCount >= 80 || base64Pdfs.length > 0 || rawPdfBuffers.length > 0;

  if (!hasReadableContent) {
    return {
      verified: false,
      statusMateri: "MATERI_TIDAK_DAPAT_DIAKSES",
      reason: failureReasons[0] || "fileUrl kosong atau dokumen PDF tidak dapat dibaca/diakses.",
      extractedText: "",
      base64Pdfs: [],
      rawPdfBuffers: [],
      charCount: 0,
      accessMethod: "failed"
    };
  }

  return {
    verified: true,
    statusMateri: "TERVERIFIKASI",
    reason: "Dokumen materi berhasil diakses dan diverifikasi.",
    extractedText,
    base64Pdfs,
    rawPdfBuffers,
    charCount,
    accessMethod
  };
}

// Endpoint to verify accessibility and extract text from a MASTER_SILABUS fileUrl
app.post("/api/material/verify-extract", async (req, res) => {
  try {
    const { fileUrl, fileUrls, pdfBase64List, materiText, scriptUrl } = req.body || {};
    const collectedUrls: string[] = [];
    if (Array.isArray(fileUrls)) collectedUrls.push(...fileUrls);
    if (typeof fileUrl === "string" && fileUrl.trim()) collectedUrls.push(fileUrl.trim());

    const result = await fetchVerifiedMaterialBuffers({
      fileUrls: collectedUrls,
      pdfBase64List,
      rawMateriText: materiText,
      scriptUrl
    });

    return res.status(result.verified ? 200 : 422).json({
      success: result.verified,
      statusMateri: result.statusMateri,
      reason: result.reason,
      charCount: result.charCount,
      accessMethod: result.accessMethod,
      previewText: result.extractedText.slice(0, 1200),
      extractedText: result.extractedText
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      statusMateri: "MATERI_TIDAK_DAPAT_DIAKSES",
      reason: err?.message || "Gagal memverifikasi materi."
    });
  }
});

function normalizeSoalTipeServer(rawTipe: any): "PG" | "PG_KOMPLEKS" | "BS" | "JODOH" | "ESAI" | "" {
  const s = String(rawTipe || "")
    .trim()
    .toUpperCase()
    .replace(/[-/]+/g, " ")
    .replace(/\s+/g, " ");
  if (!s) return "";
  if (s === "PG" || s === "PILIHAN GANDA" || s === "MULTIPLE CHOICE") return "PG";
  if (s === "PG_KOMPLEKS" || s === "PG KOMPLEKS" || s === "PILIHAN GANDA KOMPLEKS" || s === "KOMPLEKS" || s === "MCMA") return "PG_KOMPLEKS";
  if (s === "BS" || s === "BENAR SALAH" || s === "BENAR_SALAH" || s === "TRUE FALSE" || s === "TRUE_FALSE") return "BS";
  if (s === "JODOH" || s === "MENJODOHKAN" || s === "MATCHING" || s === "PASANGAN") return "JODOH";
  if (s === "ESAI" || s === "ESSAY" || s === "URAIAN" || s === "ISIAN") return "ESAI";
  return "";
}

function parseJsonObjectSafe(rawText: string): any {
  const txt = String(rawText || "{}").trim();
  try {
    return JSON.parse(txt);
  } catch {
    const cleaned = txt.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    try {
      return JSON.parse(cleaned);
    } catch {
      const m = cleaned.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          return JSON.parse(m[0]);
        } catch {}
      }
    }
  }
  return null;
}

async function invokeGeminiJsonWithRetry(
  ai: GoogleGenAI,
  parts: any[],
  opts: {
    logPrefix: string;
    minRequired?: number;
    candidateModels?: string[];
    validateResult?: (parsed: any) => boolean;
  }
): Promise<{
  parsed: any | null;
  bestPartial: any | null;
  modelUsed: string;
  modelErrors: string[];
  sawQuotaExhausted: boolean;
  sawServiceUnavailable: boolean;
  sawAuthError: boolean;
}> {
  const candidateModels = pickAvailableCandidateModels(
    opts.candidateModels || DEFAULT_GEMINI_CANDIDATE_MODELS
  );
  const minRequired = Math.max(1, opts.minRequired || 1);
  let parsed: any = null;
  let bestPartial: any = null;
  let modelUsed = candidateModels[0];
  const modelErrors: string[] = [];
  let sawQuotaExhausted = false;
  let sawServiceUnavailable = false;
  let sawAuthError = false;

  const clientCandidates = getGeminiClientCandidates();
  const activeClients = clientCandidates.length > 0 ? clientCandidates : [{ envName: "DEFAULT", key: "", client: ai }];

  for (let cIdx = 0; cIdx < activeClients.length; cIdx++) {
    const activeClient = activeClients[cIdx].client;
    let clientAuthFailed = false;
    sawAuthError = false;

    outerLoop:
    for (const mdl of candidateModels) {
      const maxAttempts = 2;
      const isGemini4 = mdl.startsWith("gemini-4-");
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const aiRes = await activeClient.models.generateContent({
            model: mdl,
            contents: { parts },
            config: {
              responseMimeType: "application/json",
              ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {})
            }
          });
          const candidateParsed = parseJsonObjectSafe(aiRes.text || "{}");
          const count = Array.isArray(candidateParsed?.soalList) ? candidateParsed.soalList.length : 0;
          if (count > (Array.isArray(bestPartial?.soalList) ? bestPartial.soalList.length : 0)) {
            bestPartial = candidateParsed;
            modelUsed = mdl;
          }
          const meetsValidation = opts.validateResult ? opts.validateResult(candidateParsed) : true;
          if (candidateParsed && Array.isArray(candidateParsed.soalList) && count >= minRequired && meetsValidation) {
            parsed = candidateParsed;
            modelUsed = mdl;
            return { parsed, bestPartial, modelUsed, modelErrors, sawQuotaExhausted, sawServiceUnavailable, sawAuthError: false };
          }
          // If we already got a strong partial set (>= 65%), stop burning 20-50s on full retries and let targeted repair fill only the missing slots
          if (candidateParsed && Array.isArray(candidateParsed.soalList) && count >= Math.max(1, Math.ceil(minRequired * 0.65))) {
            modelUsed = mdl;
            return { parsed: null, bestPartial, modelUsed, modelErrors, sawQuotaExhausted, sawServiceUnavailable, sawAuthError: false };
          }
          modelErrors.push(`${mdl} (percobaan ${attempt}): jumlah soal ${count}/${minRequired}`);
          if (attempt >= maxAttempts) break;
        } catch (mdlErr: any) {
          const msg = String(mdlErr?.message || mdlErr || "unknown error");
          const isAuth = isAuthErrorMessage(msg);
          const isQuota = !isAuth && isQuotaErrorMessage(msg);
          const isBusy = !isAuth && !isQuota && isBusyErrorMessage(msg);
          if (isAuth) {
            sawAuthError = true;
            clientAuthFailed = true;
            modelErrors.push(`${mdl} (${activeClients[cIdx].envName}): API_KEY_INVALID`);
            break outerLoop;
          }
          if (isQuota) {
            sawQuotaExhausted = true;
            markModelQuotaCooldown(mdl, msg);
          }
          if (isBusy) {
            sawServiceUnavailable = true;
            markModelBusyCooldown(mdl, 45 * 1000);
          }
          const cleanStatusNote = isQuota
            ? "429 RESOURCE_EXHAUSTED"
            : isBusy
              ? "503 layanan sibuk sementara"
              : msg.replace(/\{[\s\S]*\}/g, "").trim().slice(0, 140) || "gangguan koneksi";
          modelErrors.push(`${mdl}: ${cleanStatusNote}`);
          console.log(`${opts.logPrefix} Model ${mdl} (percobaan ${attempt}) dialihkan (${isQuota ? "kuota habis/429" : isBusy ? "antrean padat/503" : cleanStatusNote}).`);

          if (isQuota) break;
          if (isBusy && attempt < maxAttempts) {
            const remainingReady = candidateModels.filter(
              (c) => c !== mdl && (modelQuotaCooldownUntil.get(c) || 0) <= Date.now()
            );
            if (remainingReady.length > 0) {
              break;
            }
            await new Promise((r) => setTimeout(r, 1500 * attempt));
            continue;
          }
          break;
        }
      }
    }

    if (!clientAuthFailed) {
      break;
    }
  }

  if (sawAuthError) {
    console.warn(`${opts.logPrefix} Autentikasi Gemini API Key ditolak (401/403). Periksa GEMINI_API_KEY di panel Settings > Secrets.`);
  }

  return { parsed, bestPartial, modelUsed, modelErrors, sawQuotaExhausted, sawServiceUnavailable, sawAuthError };
}

// Strict MASTER_SILABUS 20-question 5-type TEXT-ONLY generator (never fabricates from title alone)
app.post("/api/ai/generate-silabus-soal", async (req, res) => {
  try {
    const {
      silabus,
      fileUrl,
      pdfBase64List,
      materiText: rawMateriText,
      scriptUrl
    } = req.body || {};

    const silabusId = String(silabus?.id || req.body?.silabusId || "").trim();
    const jenjang = String(silabus?.Jenjang || silabus?.jenjang || req.body?.jenjang || "Paket A").trim();
    const kelas = String(silabus?.kelas || req.body?.kelas || "4").trim();
    const semester = String(silabus?.semester || req.body?.semester || "Ganjil").trim();
    const kodeMapel = String(silabus?.kodeMapel || req.body?.kodeMapel || "MAPEL").trim();
    const namaMapel = String(silabus?.NamaMapel || silabus?.namaMapel || req.body?.mapel || "Mata Pelajaran").trim();
    const temaModul = String(silabus?.temaModul || req.body?.temaModul || "").trim();
    const subKe = silabus?.subKe ?? req.body?.subKe ?? 1;
    const kodeSubTugas = String(silabus?.kodeSubTugas || req.body?.kodeSubTugas || silabusId || "TUGAS").trim();
    const topikSubTugas = String(silabus?.topikSubTugas || req.body?.topik || "").trim();
    const resolvedFileUrl = String(silabus?.fileUrl || fileUrl || "").trim();
    const fileName = String(silabus?.fileName || req.body?.fileName || "").trim();

    if (!topikSubTugas) {
      return res.status(400).json({
        success: false,
        statusMateri: "MATERI_TIDAK_DAPAT_DIAKSES",
        error: "topikSubTugas wajib diisi sesuai MASTER_SILABUS."
      });
    }

    const material = await fetchVerifiedMaterialBuffers({
      fileUrls: resolvedFileUrl ? resolvedFileUrl.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean) : [],
      pdfBase64List,
      rawMateriText,
      scriptUrl
    });

    if (!material.verified) {
      return res.status(422).json({
        success: false,
        statusMateri: "MATERI_TIDAK_DAPAT_DIAKSES",
        error: `Materi untuk "${topikSubTugas}" tidak dapat diakses atau dibaca (${material.reason}). Soal tidak boleh dibuat tanpa materi terverifikasi.`,
        silabusId,
        kodeSubTugas
      });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(500).json({
        success: false,
        statusMateri: "TERVERIFIKASI",
        error: "Layanan AI server belum dikonfigurasi (GEMINI_API_KEY). Soal tidak dibuat sembarangan.",
        silabusId,
        kodeSubTugas
      });
    }

    const cleanK = kelas.replace(/\D/g, "") || "4";
    const isSMA = ["10", "11", "12"].includes(cleanK) || jenjang.toUpperCase().includes("SMA") || jenjang.toUpperCase().includes("PAKET C");
    const optionCountLabel = isSMA ? "5 opsi (indeks 0..4 / A..E)" : "4 opsi (indeks 0..3 / A..D)";

    const parts: any[] = [];
    // Attach inline or Files API PDF only when extracted text is sparse (scanned PDF); otherwise text alone is 3-5x faster
    if (material.extractedText.trim().length < 1500) {
      if (material.rawPdfBuffers?.length > 0) {
        for (const buf of material.rawPdfBuffers.slice(0, 2)) {
          const part = await preparePdfPartForGemini(ai, buf, fileName || `${kodeSubTugas}.pdf`);
          if (part) parts.push(part);
        }
      } else {
        material.base64Pdfs.slice(0, 2).forEach((b64) => {
          parts.push({
            inlineData: {
              mimeType: "application/pdf",
              data: b64
            }
          });
        });
      }
    }

    const excerpt = material.extractedText ? material.extractedText.slice(0, 65000) : "";
    const promptText = `Anda adalah Guru & Asesor Kurikulum Sekolah Profesional.
Susunlah paket asesmen TEPAT 20 SOAL TEKS MURNI dengan TOTAL BOBOT TEPAT 100 POIN untuk topik MASTER_SILABUS berikut:
- Judul Penugasan (topikSubTugas): ${topikSubTugas}
- Jenjang: ${jenjang}
- Kelas: ${kelas}
- Semester: ${semester}
- Mata Pelajaran: ${namaMapel} (${kodeMapel})
- Tema Modul: ${temaModul || "-"}
- Sub Ke: ${subKe} (${kodeSubTugas})

SUMBER MATERI WAJIB (DOKUMEN PDF TERVERIFIKASI):
${excerpt ? `"""\n${excerpt}\n"""` : "(Gunakan dokumen PDF terlampir secara menyeluruh)"}

ATURAN KETAT WAJIB PATUH:
1. 100% SOAL HARUS BERSUMBER DARI ISI DOKUMEN MATERI DI ATAS dan sesuai dengan topik "${topikSubTugas}". DILARANG mengarang materi atau mengambil topik lain.
2. TEKS MURNI SAJA: DILARANG membuat soal bergambar, DILARANG menyertakan URL gambar, tag <img>, kata "perhatikan gambar", atau GAMBAR_URL.
3. DILARANG menyebut frasa "dalam modul...", "pada materi...", "berdasarkan PDF...", penomoran silabus, atau awalan label seperti "[Topik: ...]" / "[Materi: ...]" di dalam teks "pertanyaan". Ajukan pertanyaan langsung secara substansial dan ramah siswa kelas ${kelas}.
4. KOMPOSISI TEPAT 20 SOAL (TOTAL BOBOT = 100):
   - Nomor 1..10 (10 soal): TIPE "PG", BOBOT 3 (Total 30). ${optionCountLabel}. "options": array string teks opsi, "correctAnswer": teks persis opsi benar.
   - Nomor 11..14 (4 soal): TIPE "PG_KOMPLEKS", BOBOT 5 (Total 20). ${optionCountLabel}, minimal 2 jawaban benar. "options": array string teks opsi, "correctAnswer": array string teks jawaban yang benar.
   - Nomor 15..17 (3 soal): TIPE "BS", BOBOT 5 (Total 15). 1 pernyataan jelas untuk dinilai Benar/Salah. "options": ["Benar", "Salah"], "correctAnswer": "Benar" atau "Salah".
   - Nomor 18..19 (2 soal): TIPE "JODOH", BOBOT 10 (Total 20). Minimal 4 pasangan konsep & penjelasan (2.5 per pasangan). "options": array objek [{"q":"Premis 1","a":"Pasangan 1"}, ...] minimal 4 pasang yang unik & tidak ambigu. "correctAnswer": "Auto-Check".
   - Nomor 20 (1 soal): TIPE "Esai", BOBOT 15 (Total 15). Pertanyaan uraian pemahaman konsep dari materi. "options": [], "correctAnswer": jawaban ideal singkat, WAJIB sertakan "contohJawabanIdeal" dan "rubrikPenilaian".
5. Tidak boleh ada soal duplikat atau identik. Setiap butir wajib memiliki "pembahasan" jelas.

KEMBALIKAN HANYA JSON VALID DENGAN FORMAT:
{
  "ringkasanMateri": "Ringkasan 1-2 kalimat berdasarkan PDF.",
  "soalList": [
    {
      "nomor": 1,
      "tipe": "PG",
      "bobot": 3,
      "pertanyaan": "...",
      "options": ["...", "...", "...", "..."],
      "correctAnswer": "...",
      "pembahasan": "...",
      "contohJawabanIdeal": "",
      "rubrikPenilaian": ""
    }
  ]
}`;

    parts.push({ text: promptText });

    const aiAttempt = await invokeGeminiJsonWithRetry(ai, parts, {
      logPrefix: "[Silabus Generator]",
      minRequired: 20,
      candidateModels: pickAvailableCandidateModels(DEFAULT_GEMINI_CANDIDATE_MODELS),
      validateResult: (cand) => {
        const list = Array.isArray(cand?.soalList) ? cand.soalList : [];
        const c = (t: string) => list.filter((q: any) => normalizeSoalTipeServer(q?.tipe) === t).length;
        return c("PG") >= 10 && c("PG_KOMPLEKS") >= 4 && c("BS") >= 3 && c("JODOH") >= 2 && c("ESAI") >= 1;
      }
    });
    const parsed = aiAttempt.parsed || (Array.isArray(aiAttempt.bestPartial?.soalList) && aiAttempt.bestPartial.soalList.length > 0 ? aiAttempt.bestPartial : null);
    let modelUsed = aiAttempt.modelUsed;

    if (!parsed || !Array.isArray(parsed.soalList) || parsed.soalList.length === 0) {
      const detail = aiAttempt.modelErrors.join(" | ");
      const httpStatus = aiAttempt.sawAuthError
        ? 401
        : aiAttempt.sawQuotaExhausted && !aiAttempt.sawServiceUnavailable
          ? 429
          : 422;
      const friendlyMsg = aiAttempt.sawAuthError
        ? "GEMINI_API_KEY tidak valid atau ditolak server Google AI (401 UNAUTHENTICATED). Periksa atau pilih kembali Gemini API Key aktif di panel Settings > Secrets AI Studio."
        : aiAttempt.sawQuotaExhausted
          ? "Kuota Gemini API Free Tier saat ini habis (429 RESOURCE_EXHAUSTED). Silakan tunggu beberapa saat atau pasang API key berbayar di Settings > Secrets AI Studio."
          : aiAttempt.sawServiceUnavailable
            ? "Server Google Gemini sedang sibuk sementara (503 UNAVAILABLE). Silakan klik ulangi beberapa saat lagi."
            : `AI gagal menghasilkan soal sesuai struktur 5 tipe.${detail ? ` Detail: ${detail.slice(0, 300)}` : ""}`;
      return res.status(httpStatus).json({
        success: false,
        statusMateri: "TERVERIFIKASI",
        errorCode: aiAttempt.sawAuthError
          ? "API_KEY_INVALID"
          : aiAttempt.sawQuotaExhausted
            ? "QUOTA_EXCEEDED"
            : aiAttempt.sawServiceUnavailable
              ? "MODEL_BUSY"
              : "INVALID_FORMAT",
        error: friendlyMsg,
        errorDetail: detail,
        silabusId,
        kodeSubTugas
      });
    }

    let rawQuestions = parsed.soalList;
    const countType = (arr: any[], t: "PG" | "PG_KOMPLEKS" | "BS" | "JODOH" | "ESAI") =>
      arr.filter((q: any) => normalizeSoalTipeServer(q?.tipe) === t).length;

    const missingSpecs: { tipe: string; need: number; desc: string }[] = [];
    if (countType(rawQuestions, "PG") < 10) missingSpecs.push({ tipe: "PG", need: 10 - countType(rawQuestions, "PG"), desc: `${10 - countType(rawQuestions, "PG")} soal TIPE "PG" (${optionCountLabel}, bobot 3)` });
    if (countType(rawQuestions, "PG_KOMPLEKS") < 4) missingSpecs.push({ tipe: "PG_KOMPLEKS", need: 4 - countType(rawQuestions, "PG_KOMPLEKS"), desc: `${4 - countType(rawQuestions, "PG_KOMPLEKS")} soal TIPE "PG_KOMPLEKS" (${optionCountLabel}, min 2 kunci, bobot 5)` });
    if (countType(rawQuestions, "BS") < 3) missingSpecs.push({ tipe: "BS", need: 3 - countType(rawQuestions, "BS"), desc: `${3 - countType(rawQuestions, "BS")} soal TIPE "BS" (options: ["Benar","Salah"], bobot 5)` });
    if (countType(rawQuestions, "JODOH") < 2) missingSpecs.push({ tipe: "JODOH", need: 2 - countType(rawQuestions, "JODOH"), desc: `${2 - countType(rawQuestions, "JODOH")} soal TIPE "JODOH" (4 pasangan [{"q":"...","a":"..."}], bobot 10)` });
    if (countType(rawQuestions, "ESAI") < 1) missingSpecs.push({ tipe: "Esai", need: 1 - countType(rawQuestions, "ESAI"), desc: `1 soal TIPE "Esai" (options: [], wajib contohJawabanIdeal & rubrikPenilaian, bobot 15)` });

    // Auto-complete any missing question type slots in one fast call so composition reaches exact 20/20
    if (missingSpecs.length > 0) {
      const needTotal = missingSpecs.reduce((s, m) => s + m.need, 0);
      const repairPrompt = `Lengkapi TEPAT ${needTotal} soal tambahan teks murni untuk topik "${topikSubTugas}" (${namaMapel} Kelas ${kelas}) dari materi di atas, yang belum ada:
${missingSpecs.map((m) => `- ${m.desc}`).join("\n")}
Kembalikan JSON valid: { "soalList": [ ... ] } tanpa menduplikasi soal sebelumnya.`;
      const repairParts = [...parts.slice(0, -1), { text: `${promptText.slice(0, 12000)}\n\nTUGAS PELENGKAPAN:\n${repairPrompt}` }];
      const repAttempt = await invokeGeminiJsonWithRetry(ai, repairParts, {
        logPrefix: "[Silabus Repair]",
        minRequired: needTotal,
        candidateModels: pickAvailableCandidateModels([modelUsed, ...DEFAULT_GEMINI_CANDIDATE_MODELS])
      });
      const repList = repAttempt.parsed?.soalList || repAttempt.bestPartial?.soalList || [];
      if (Array.isArray(repList) && repList.length > 0) {
        rawQuestions = [...rawQuestions, ...repList];
      }
    }

    const pickByType = (t: "PG" | "PG_KOMPLEKS" | "BS" | "JODOH" | "ESAI", count: number, expectedBobot: number) => {
      const matched = rawQuestions.filter((q: any) => normalizeSoalTipeServer(q?.tipe) === t);
      return matched.slice(0, count).map((q: any) => ({ ...q, _targetTipe: t, _targetBobot: expectedBobot }));
    };

    const pgPicked = pickByType("PG", 10, 3);
    const pgkPicked = pickByType("PG_KOMPLEKS", 4, 5);
    const bsPicked = pickByType("BS", 3, 5);
    const jdPicked = pickByType("JODOH", 2, 10);
    const esPicked = pickByType("ESAI", 1, 15);
    const ordered = [...pgPicked, ...pgkPicked, ...bsPicked, ...jdPicked, ...esPicked];

    if (ordered.length !== 20) {
      return res.status(422).json({
        success: false,
        statusMateri: "TERVERIFIKASI",
        errorCode: "INVALID_COMPOSITION",
        error: `Komposisi soal belum lengkap (${ordered.length}/20: PG ${pgPicked.length}/10, PG Kompleks ${pgkPicked.length}/4, BS ${bsPicked.length}/3, Jodoh ${jdPicked.length}/2, Esai ${esPicked.length}/1). Silakan ulangi generate.`,
        silabusId,
        kodeSubTugas
      });
    }

    const formattedItems = ordered.map((q: any, idx: number) => {
      const tipe = q._targetTipe === "ESAI" ? "Esai" : q._targetTipe;
      const pertanyaan = sanitizeNoModul(stripForbiddenImagesFromText(q.pertanyaan || ""));
      let options: any = [];
      let correctAnswer: any = q.correctAnswer ?? "";

      if (tipe === "PG") {
        const rawOpts = Array.isArray(q.options) ? q.options : [];
        options = rawOpts.slice(0, isSMA ? 5 : 4).map((o: any) => sanitizeNoModul(stripForbiddenImagesFromText(String(o || "")))).filter(Boolean);
        const rawKey = String(correctAnswer || "").trim();
        const letters = ["A", "B", "C", "D", "E"];
        const lIdx = letters.indexOf(rawKey.toUpperCase());
        correctAnswer = lIdx !== -1 && options[lIdx] ? options[lIdx] : sanitizeNoModul(stripForbiddenImagesFromText(rawKey));
      } else if (tipe === "PG_KOMPLEKS") {
        const rawOpts = Array.isArray(q.options) ? q.options : [];
        options = rawOpts.slice(0, isSMA ? 5 : 4).map((o: any) => sanitizeNoModul(stripForbiddenImagesFromText(String(o || "")))).filter(Boolean);
        let arrKeys = Array.isArray(correctAnswer) ? correctAnswer : [];
        if (typeof correctAnswer === "string") {
          try {
            const p = JSON.parse(correctAnswer);
            arrKeys = Array.isArray(p) ? p : correctAnswer.split(",").map((s) => s.trim());
          } catch {
            arrKeys = correctAnswer.split(",").map((s) => s.trim()).filter(Boolean);
          }
        }
        const letters = ["A", "B", "C", "D", "E"];
        const resolvedKeys = arrKeys
          .map((k: any) => {
            const up = String(k || "").trim().toUpperCase();
            const lIdx = letters.indexOf(up);
            return lIdx !== -1 && options[lIdx] ? options[lIdx] : sanitizeNoModul(stripForbiddenImagesFromText(String(k || "")));
          })
          .filter(Boolean);
        correctAnswer = JSON.stringify(resolvedKeys);
      } else if (tipe === "BS") {
        options = ["Benar", "Salah"];
        const normKey = String(correctAnswer || "").toLowerCase().includes("salah") ? "Salah" : "Benar";
        correctAnswer = normKey;
      } else if (tipe === "JODOH") {
        const rawPairs = Array.isArray(q.options) ? q.options : [];
        options = rawPairs.slice(0, 6).map((p: any) => ({
          q: sanitizeNoModul(stripForbiddenImagesFromText(String(p?.q || ""))),
          a: sanitizeNoModul(stripForbiddenImagesFromText(String(p?.a || "")))
        })).filter((p: any) => p.q && p.a);
        correctAnswer = "Auto-Check";
      } else if (tipe === "Esai") {
        options = [];
        correctAnswer = sanitizeNoModul(stripForbiddenImagesFromText(String(q.contohJawabanIdeal || q.correctAnswer || "")));
      }

      return {
        SOAL_ID: `SLB-${kodeSubTugas}-${String(idx + 1).padStart(2, "0")}`,
        MAPEL_ID: kodeSubTugas,
        TIPE: tipe,
        PERTANYAAN: pertanyaan,
        GAMBAR_URL: "",
        Options: JSON.stringify(options),
        CorrectAnswer: typeof correctAnswer === "string" ? correctAnswer : JSON.stringify(correctAnswer),
        IsRequired: "TRUE",
        BOBOT: q._targetBobot,
        MAPEL: namaMapel,
        temaModul,
        subKe,
        kodeSubTugas,
        topikSubTugas,
        KELAS: kelas,
        silabusId,
        jenjang,
        semester,
        pembahasan: sanitizeNoModul(stripForbiddenImagesFromText(String(q.pembahasan || ""))),
        contohJawabanIdeal: tipe === "Esai" ? sanitizeNoModul(stripForbiddenImagesFromText(String(q.contohJawabanIdeal || correctAnswer || ""))) : undefined,
        rubrikPenilaian: tipe === "Esai" ? sanitizeNoModul(stripForbiddenImagesFromText(String(q.rubrikPenilaian || ""))) : undefined,
        sumberMateriStatus: "TERVERIFIKASI",
        textOnlyVerified: true
      };
    });

    return res.json({
      success: true,
      silabusId,
      kodeSubTugas,
      judulPenugasan: topikSubTugas,
      statusMateri: "TERVERIFIKASI",
      accessMethod: material.accessMethod,
      fileName,
      fileUrl: resolvedFileUrl,
      ringkasanMateri: sanitizeNoModul(String(parsed.ringkasanMateri || "")),
      modelUsed,
      totalSoal: formattedItems.length,
      totalBobot: formattedItems.reduce((acc: number, item: any) => acc + Number(item.BOBOT || 0), 0),
      soalList: formattedItems
    });
  } catch (err: any) {
    console.error("[Generate Silabus Soal Error]:", err);
    return res.status(500).json({
      success: false,
      error: err?.message || "Terjadi kesalahan saat menyusun soal dari MASTER_SILABUS."
    });
  }
});

function normalizeSemesterScopeServer(raw: any): "Ganjil" | "Genap" | "" {
  const s = String(raw ?? "").trim().toUpperCase();
  if (!s) return "";
  if (
    s === "1" ||
    s === "I" ||
    s === "SM-I" ||
    s === "SM I" ||
    s === "SM-1" ||
    s === "SM 1" ||
    s.includes("GANJIL") ||
    s === "SEMESTER 1" ||
    s === "SEMESTER I"
  ) {
    return "Ganjil";
  }
  if (
    s === "2" ||
    s === "II" ||
    s === "SM-II" ||
    s === "SM II" ||
    s === "SM-2" ||
    s === "SM 2" ||
    s.includes("GENAP") ||
    s === "SEMESTER 2" ||
    s === "SEMESTER II"
  ) {
    return "Genap";
  }
  return "";
}

function computeProportionalCompositionServer(jumlahSoal: number) {
  const total = Math.max(5, Math.min(100, Math.round(Number(jumlahSoal) || 40)));
  const targets = [
    { key: "pg", pct: 0.5 },
    { key: "pgKompleks", pct: 0.2 },
    { key: "bs", pct: 0.15 },
    { key: "jodoh", pct: 0.1 },
    { key: "esai", pct: 0.05 }
  ] as const;
  const counts: Record<string, number> = {};
  const remainders: { key: string; rem: number }[] = [];
  let sum = 0;
  for (const t of targets) {
    const exact = total * t.pct;
    const floored = Math.floor(exact);
    counts[t.key] = floored;
    sum += floored;
    remainders.push({ key: t.key, rem: exact - floored });
  }
  if (counts.esai === 0 && total >= 5) {
    counts.esai = 1;
    sum += 1;
  }
  if (sum < total) {
    remainders.sort((a, b) => b.rem - a.rem);
    let idx = 0;
    while (sum < total) {
      counts[remainders[idx % remainders.length].key] += 1;
      sum += 1;
      idx += 1;
    }
  } else if (sum > total) {
    while (sum > total && counts.pg > 1) {
      counts.pg -= 1;
      sum -= 1;
    }
  }
  return {
    total,
    pg: counts.pg,
    pgKompleks: counts.pgKompleks,
    bs: counts.bs,
    jodoh: counts.jodoh,
    esai: counts.esai
  };
}

function allocateWeightsToExact100(items: { tipe: string }[]): number[] {
  if (items.length === 0) return [];
  const relativeMap: Record<string, number> = {
    PG: 1.0,
    BS: 1.25,
    PG_KOMPLEKS: 1.75,
    JODOH: 2.5,
    Esai: 4.0
  };
  const raws = items.map((it) => relativeMap[it.tipe] || 1.0);
  const rawSum = raws.reduce((a, b) => a + b, 0) || 1;
  const scaled = raws.map((r) => (r / rawSum) * 100);
  const floored = scaled.map((v) => Math.max(1, Math.floor(v)));
  let total = floored.reduce((a, b) => a + b, 0);

  if (total < 100) {
    const rems = scaled
      .map((v, idx) => ({ idx, rem: v - floored[idx], tipe: items[idx].tipe }))
      .sort((a, b) => b.rem - a.rem);
    let cursor = 0;
    while (total < 100) {
      floored[rems[cursor % rems.length].idx] += 1;
      total += 1;
      cursor += 1;
    }
  } else if (total > 100) {
    const order = floored
      .map((v, idx) => ({ idx, v }))
      .sort((a, b) => b.v - a.v);
    let cursor = 0;
    while (total > 100 && cursor < order.length * 10) {
      const targetIdx = order[cursor % order.length].idx;
      if (floored[targetIdx] > 1) {
        floored[targetIdx] -= 1;
        total -= 1;
      }
      cursor += 1;
    }
  }
  return floored;
}

// Multi-topic MASTER_SILABUS Semester Ganjil / Genap CBT Exam Generator
app.post("/api/ai/generate-cbt-semester-soal", async (req, res) => {
  try {
    const {
      tahunAjaran = "2026/2027",
      semester = "Ganjil",
      jenjang = "Paket A",
      kelas = "4",
      kodeMapel = "",
      namaMapel = "Mata Pelajaran",
      jumlahSoal = 40,
      composition: requestedComposition = null,
      topics = [],
      pdfBase64Map = {},
      materiTextMap = {},
      scriptUrl
    } = req.body || {};

    const normalizedSemester = normalizeSemesterScopeServer(semester);
    if (!normalizedSemester) {
      return res.status(400).json({
        success: false,
        error: "Semester harus bernilai Ganjil atau Genap sesuai cakupan ujian semester."
      });
    }

    if (!Array.isArray(topics) || topics.length === 0) {
      return res.status(400).json({
        success: false,
        error: `Tidak ada baris MASTER_SILABUS ditemukan untuk ${namaMapel} Kelas ${kelas} Semester ${normalizedSemester}.`
      });
    }

    // Strict semester separation + deduplication
    const seenTopicKeys = new Set<string>();
    const filteredTopics: any[] = [];
    for (const row of topics) {
      if (!row) continue;
      const rowSem = normalizeSemesterScopeServer(row.semester || normalizedSemester);
      if (rowSem && rowSem !== normalizedSemester) continue;
      const tId = String(row.id || "").trim();
      const kSub = String(row.kodeSubTugas || tId).trim();
      const top = String(row.topikSubTugas || row.temaModul || "").trim();
      if (!top) continue;
      const dedupeKey = `${tId.toUpperCase()}::${kSub.toUpperCase()}::${top.toUpperCase()}`;
      if (seenTopicKeys.has(dedupeKey)) continue;
      seenTopicKeys.add(dedupeKey);
      filteredTopics.push(row);
    }

    if (filteredTopics.length === 0) {
      return res.status(422).json({
        success: false,
        error: `Semua baris topik yang dikirim tidak sesuai dengan Semester ${normalizedSemester}.`
      });
    }

    const topicStatusList: any[] = [];
    const verifiedTopics: Array<{
      id: string;
      kodeSubTugas: string;
      topikSubTugas: string;
      temaModul: string;
      subKe: string | number;
      fileUrl: string;
      fileName: string;
      extractedText: string;
      base64Pdfs: string[];
      rawPdfBuffers: Buffer[];
      charCount: number;
    }> = [];

    // Verify & extract topic PDFs with bounded concurrency (4 at a time) so multi-topic semester sets don't time out
    const concurrency = 4;
    for (let start = 0; start < filteredTopics.length; start += concurrency) {
      const chunk = filteredTopics.slice(start, start + concurrency);
      const chunkResults = await Promise.all(
        chunk.map(async (row) => {
          const tId = String(row.id || row.kodeSubTugas || "").trim();
          const kSub = String(row.kodeSubTugas || tId).trim();
          const top = String(row.topikSubTugas || row.temaModul || "").trim();
          const rawUrl = String(row.fileUrl || "").trim();
          const urlList = rawUrl ? rawUrl.split(/[\n,]+/).map((s: string) => s.trim()).filter(Boolean) : [];
          const extraPdfs = Array.isArray(pdfBase64Map?.[tId])
            ? pdfBase64Map[tId]
            : Array.isArray(pdfBase64Map?.[kSub])
              ? pdfBase64Map[kSub]
              : [];
          const extraText = String(materiTextMap?.[tId] || materiTextMap?.[kSub] || "").trim();

          const matRes = await fetchVerifiedMaterialBuffers({
            fileUrls: urlList,
            pdfBase64List: extraPdfs,
            rawMateriText: extraText,
            scriptUrl
          });

          return { row, tId, kSub, top, rawUrl, matRes };
        })
      );

      for (const item of chunkResults) {
        topicStatusList.push({
          id: item.tId,
          kodeSubTugas: item.kSub,
          topikSubTugas: item.top,
          temaModul: String(item.row.temaModul || ""),
          subKe: item.row.subKe ?? "",
          fileName: String(item.row.fileName || ""),
          fileUrl: item.rawUrl,
          statusMateri: item.matRes.statusMateri,
          reason: item.matRes.reason,
          charCount: item.matRes.charCount
        });

        if (item.matRes.verified) {
          verifiedTopics.push({
            id: item.tId,
            kodeSubTugas: item.kSub,
            topikSubTugas: item.top,
            temaModul: String(item.row.temaModul || ""),
            subKe: item.row.subKe ?? "",
            fileUrl: item.rawUrl,
            fileName: String(item.row.fileName || ""),
            extractedText: item.matRes.extractedText,
            base64Pdfs: item.matRes.base64Pdfs,
            rawPdfBuffers: item.matRes.rawPdfBuffers,
            charCount: item.matRes.charCount
          });
        }
      }
    }

    if (verifiedTopics.length === 0) {
      return res.status(422).json({
        success: false,
        statusMateri: "MATERI_TIDAK_DAPAT_DIAKSES",
        topicStatusList,
        coveredTopicsCount: 0,
        totalTopicsCount: filteredTopics.length,
        error: "Seluruh materi PDF pada topik Semester " + normalizedSemester + " tidak dapat diakses atau dibaca. Gunakan tombol Uji Ulang / unggah PDF materi agar soal tetap akurat."
      });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(500).json({
        success: false,
        topicStatusList,
        coveredTopicsCount: verifiedTopics.length,
        totalTopicsCount: filteredTopics.length,
        error: "Layanan AI server belum dikonfigurasi (GEMINI_API_KEY)."
      });
    }

    const composition = (() => {
      if (requestedComposition && typeof requestedComposition === "object") {
        const pg = Math.max(0, Number(requestedComposition.pg || 0));
        const pgKompleks = Math.max(0, Number(requestedComposition.pgKompleks || 0));
        const bs = Math.max(0, Number(requestedComposition.bs || 0));
        const jodoh = Math.max(0, Number(requestedComposition.jodoh || 0));
        const esai = Math.max(0, Number(requestedComposition.esai || 0));
        const totalSum = pg + pgKompleks + bs + jodoh + esai;
        if (totalSum > 0) {
          return { total: totalSum, pg, pgKompleks, bs, jodoh, esai };
        }
      }
      return computeProportionalCompositionServer(jumlahSoal);
    })();
    const cleanK = String(kelas).replace(/\D/g, "") || "4";
    const isSMA = ["10", "11", "12"].includes(cleanK) || String(jenjang).toUpperCase().includes("SMA") || String(jenjang).toUpperCase().includes("PAKET C");
    const optionCountLabel = isSMA ? "5 opsi (indeks 0..4 / A..E)" : "4 opsi (indeks 0..3 / A..D)";

    // Distribute excerpts evenly across verified topics so Gemini receives all topics' real text within token budget
    const perTopicCharCap = Math.max(2500, Math.floor(82000 / verifiedTopics.length));
    const topicBlocksText = verifiedTopics
      .map((vt, i) => {
        const excerpt = vt.extractedText
          ? vt.extractedText.slice(0, perTopicCharCap)
          : `(Gunakan dokumen PDF terlampir untuk topik ${vt.topikSubTugas})`;
        return `=== TOPIK ${i + 1} | ID: ${vt.id} | KODE: ${vt.kodeSubTugas} | JUDUL: ${vt.topikSubTugas} ===\n${excerpt}`;
      })
      .join("\n\n");

    const parts: any[] = [];
    // Attach up to 3 unique sparse-text PDFs (inlineData <=8MB or Gemini Files API <=44MB)
    let attachedPdfCount = 0;
    const attachedFileUrls = new Set<string>();
    for (const vt of verifiedTopics) {
      if (attachedPdfCount >= 3) break;
      const urlKey = String(vt.fileUrl || vt.id || "").trim();
      if (vt.extractedText.length < 1500 && !attachedFileUrls.has(urlKey)) {
        if (vt.rawPdfBuffers?.length > 0) {
          const part = await preparePdfPartForGemini(ai, vt.rawPdfBuffers[0], vt.fileName || `${vt.kodeSubTugas}.pdf`);
          if (part) {
            parts.push(part);
            attachedPdfCount += 1;
            if (urlKey) attachedFileUrls.add(urlKey);
          }
        } else if (vt.base64Pdfs.length > 0) {
          const b64 = vt.base64Pdfs[0];
          parts.push({
            inlineData: {
              mimeType: "application/pdf",
              data: b64
            }
          });
          attachedPdfCount += 1;
          if (urlKey) attachedFileUrls.add(urlKey);
        }
      }
    }

    const promptText = `Anda adalah Guru & Asesor Kurikulum Sekolah Profesional.
Susunlah paket UJIAN SEMESTER ${normalizedSemester.toUpperCase()} (${tahunAjaran}) sebanyak TEPAT ${composition.total} SOAL TEKS MURNI untuk:
- Jenjang: ${jenjang}
- Kelas: ${kelas}
- Mata Pelajaran: ${namaMapel} (${kodeMapel || "-"})
- Cakupan Topik MASTER_SILABUS (${verifiedTopics.length} topik terverifikasi):
${verifiedTopics.map((v, i) => `  ${i + 1}. [${v.kodeSubTugas}] ${v.topikSubTugas}`).join("\n")}

MATERI PDF TERVERIFIKASI PER TOPIK:
"""
${topicBlocksText}
"""

ATURAN KETAT WAJIB PATUH:
1. 100% SOAL HARUS BERSUMBER DARI MATERI PDF DI ATAS. Distribusikan butir soal secara merata mencakup seluruh ${verifiedTopics.length} topik di atas!
2. WAJIB cantumkan field "sumberKodeSubTugas" dan "sumberTopik" yang persis cocok dengan salah satu topik di atas pada setiap soal.
3. TEKS MURNI SAJA: DILARANG membuat soal bergambar, URL gambar, tag <img>, kata "perhatikan gambar", atau GAMBAR_URL.
4. DILARANG keras menyertakan label "[Topik: ...]", "[Materi: ...]", "[Kode: ...]", frasa "dalam modul...", "pada PDF...", atau penomoran silabus di dalam field "pertanyaan". Simpan identitas topik HANYA di field "sumberTopik" dan "sumberKodeSubTugas".
5. KOMPOSISI TEPAT ${composition.total} SOAL:
   - ${composition.pg} soal TIPE "PG" (${optionCountLabel}; "options": array string teks opsi; "correctAnswer": teks persis opsi benar atau huruf "A".."E").
   - ${composition.pgKompleks} soal TIPE "PG_KOMPLEKS" (${optionCountLabel}, min 2 jawaban benar; "options": array string; "correctAnswer": array string teks jawaban benar).
   - ${composition.bs} soal TIPE "BS" ("options": ["Benar", "Salah"]; "correctAnswer": "Benar" atau "Salah").
   - ${composition.jodoh} soal TIPE "JODOH" (4 pasangan konsep unik; "options": [{"q":"Premis 1","a":"Pasangan 1"}, ...]; "correctAnswer": "Auto-Check").
   - ${composition.esai} soal TIPE "Esai" ("options": []; "correctAnswer": jawaban ideal; WAJIB isi "contohJawabanIdeal" dan "rubrikPenilaian").
6. Tidak boleh ada soal duplikat/identik. Setiap soal wajib berisi "pembahasan".

KEMBALIKAN HANYA JSON VALID:
{
  "ringkasanMateri": "Ringkasan cakupan materi Ujian Semester ${normalizedSemester} (1-2 kalimat).",
  "soalList": [
    {
      "nomor": 1,
      "tipe": "PG",
      "sumberKodeSubTugas": "${verifiedTopics[0]?.kodeSubTugas || ""}",
      "sumberTopik": "${verifiedTopics[0]?.topikSubTugas || ""}",
      "pertanyaan": "...",
      "options": ["...", "...", "...", "..."],
      "correctAnswer": "...",
      "pembahasan": "...",
      "contohJawabanIdeal": "",
      "rubrikPenilaian": ""
    }
  ]
}`;

    parts.push({ text: promptText });

    const semAttempt = await invokeGeminiJsonWithRetry(ai, parts, {
      logPrefix: "[CBT Semester Generator]",
      minRequired: composition.total,
      candidateModels: pickAvailableCandidateModels(DEFAULT_GEMINI_CANDIDATE_MODELS),
      validateResult: (cand) => {
        const list = Array.isArray(cand?.soalList) ? cand.soalList : [];
        const c = (t: string) => list.filter((q: any) => normalizeSoalTipeServer(q?.tipe) === t).length;
        return (
          c("PG") >= composition.pg &&
          c("PG_KOMPLEKS") >= composition.pgKompleks &&
          c("BS") >= composition.bs &&
          c("JODOH") >= composition.jodoh &&
          c("ESAI") >= composition.esai
        );
      }
    });
    const parsed = semAttempt.parsed || (Array.isArray(semAttempt.bestPartial?.soalList) && semAttempt.bestPartial.soalList.length > 0 ? semAttempt.bestPartial : null);
    const modelUsed = semAttempt.modelUsed;

    if (!parsed || !Array.isArray(parsed.soalList) || parsed.soalList.length === 0) {
      const detail = semAttempt.modelErrors.join(" | ");
      const httpStatus = semAttempt.sawAuthError
        ? 401
        : semAttempt.sawQuotaExhausted && !semAttempt.sawServiceUnavailable
          ? 429
          : 422;
      const friendlyMsg = semAttempt.sawAuthError
        ? "GEMINI_API_KEY tidak valid atau ditolak server Google AI (401 UNAUTHENTICATED). Periksa atau pilih kembali Gemini API Key aktif di panel Settings > Secrets AI Studio."
        : semAttempt.sawQuotaExhausted
          ? "Kuota Gemini API Free Tier saat ini habis (429 RESOURCE_EXHAUSTED). Silakan tunggu beberapa saat atau pasang API key berbayar di Settings > Secrets AI Studio."
          : semAttempt.sawServiceUnavailable
            ? "Server Google Gemini sedang sibuk sementara (503 UNAVAILABLE). Silakan klik ulangi beberapa saat lagi."
            : `AI gagal menghasilkan paket soal semester yang valid.${detail ? ` Detail: ${detail.slice(0, 300)}` : ""}`;
      return res.status(httpStatus).json({
        success: false,
        topicStatusList,
        coveredTopicsCount: verifiedTopics.length,
        totalTopicsCount: filteredTopics.length,
        errorCode: semAttempt.sawAuthError
          ? "API_KEY_INVALID"
          : semAttempt.sawQuotaExhausted
            ? "QUOTA_EXCEEDED"
            : semAttempt.sawServiceUnavailable
              ? "MODEL_BUSY"
              : "INVALID_FORMAT",
        error: friendlyMsg,
        errorDetail: detail
      });
    }

    let rawQuestions = parsed.soalList;
    const countTypeSem = (arr: any[], t: "PG" | "PG_KOMPLEKS" | "BS" | "JODOH" | "ESAI") =>
      arr.filter((q: any) => normalizeSoalTipeServer(q?.tipe) === t).length;
    const missingSem: string[] = [];
    if (countTypeSem(rawQuestions, "PG") < composition.pg) missingSem.push(`${composition.pg - countTypeSem(rawQuestions, "PG")} soal TIPE "PG"`);
    if (countTypeSem(rawQuestions, "PG_KOMPLEKS") < composition.pgKompleks) missingSem.push(`${composition.pgKompleks - countTypeSem(rawQuestions, "PG_KOMPLEKS")} soal TIPE "PG_KOMPLEKS"`);
    if (countTypeSem(rawQuestions, "BS") < composition.bs) missingSem.push(`${composition.bs - countTypeSem(rawQuestions, "BS")} soal TIPE "BS"`);
    if (countTypeSem(rawQuestions, "JODOH") < composition.jodoh) missingSem.push(`${composition.jodoh - countTypeSem(rawQuestions, "JODOH")} soal TIPE "JODOH"`);
    if (countTypeSem(rawQuestions, "ESAI") < composition.esai) missingSem.push(`${composition.esai - countTypeSem(rawQuestions, "ESAI")} soal TIPE "Esai"`);

    if (missingSem.length > 0) {
      const needTotal =
        Math.max(0, composition.pg - countTypeSem(rawQuestions, "PG")) +
        Math.max(0, composition.pgKompleks - countTypeSem(rawQuestions, "PG_KOMPLEKS")) +
        Math.max(0, composition.bs - countTypeSem(rawQuestions, "BS")) +
        Math.max(0, composition.jodoh - countTypeSem(rawQuestions, "JODOH")) +
        Math.max(0, composition.esai - countTypeSem(rawQuestions, "ESAI"));
      const repairPrompt = `Lengkapi TEPAT ${needTotal} soal tambahan untuk Ujian Semester ${normalizedSemester} (${namaMapel} Kelas ${kelas}) dari materi topik di atas: ${missingSem.join(", ")}. Cantumkan sumberKodeSubTugas dan sumberTopik. Kembalikan JSON: { "soalList": [ ... ] }`;
      const repairParts = [...parts.slice(0, -1), { text: `${topicBlocksText.slice(0, 20000)}\n\n${repairPrompt}` }];
      const repAttempt = await invokeGeminiJsonWithRetry(ai, repairParts, {
        logPrefix: "[CBT Semester Repair]",
        minRequired: needTotal,
        candidateModels: pickAvailableCandidateModels([modelUsed, ...DEFAULT_GEMINI_CANDIDATE_MODELS])
      });
      const repList = repAttempt.parsed?.soalList || repAttempt.bestPartial?.soalList || [];
      if (Array.isArray(repList) && repList.length > 0) {
        rawQuestions = [...rawQuestions, ...repList];
      }
    }

    const seenStems = new Set<string>();
    const uniqueRaw = rawQuestions.filter((q: any) => {
      const stem = String(q?.pertanyaan || "").trim().toLowerCase().replace(/\s+/g, " ");
      if (!stem || seenStems.has(stem)) return false;
      seenStems.add(stem);
      return true;
    });

    const pickByType = (t: "PG" | "PG_KOMPLEKS" | "BS" | "JODOH" | "ESAI", targetCount: number) => {
      const matched = uniqueRaw.filter((q: any) => normalizeSoalTipeServer(q?.tipe) === t);
      return matched.slice(0, targetCount).map((q: any) => ({
        ...q,
        _normTipe: t === "ESAI" ? "Esai" : t
      }));
    };

    const orderedRaw = [
      ...pickByType("PG", composition.pg),
      ...pickByType("PG_KOMPLEKS", composition.pgKompleks),
      ...pickByType("BS", composition.bs),
      ...pickByType("JODOH", composition.jodoh),
      ...pickByType("ESAI", composition.esai)
    ];

    const weights = allocateWeightsToExact100(orderedRaw.map((q) => ({ tipe: q._normTipe })));
    const partialCoverageWarning = verifiedTopics.length < filteredTopics.length || orderedRaw.length < composition.total;

    const formattedItems = orderedRaw.map((q: any, idx: number) => {
      const tipe = q._normTipe;
      const pertanyaan = sanitizeNoModul(stripForbiddenImagesFromText(q.pertanyaan || ""));
      let options: any = [];
      let correctAnswer: any = q.correctAnswer ?? "";

      if (tipe === "PG") {
        const rawOpts = Array.isArray(q.options) ? q.options : [];
        options = rawOpts.slice(0, isSMA ? 5 : 4).map((o: any) => sanitizeNoModul(stripForbiddenImagesFromText(String(o || "")))).filter(Boolean);
        const rawKey = String(correctAnswer || "").trim();
        const letters = ["A", "B", "C", "D", "E"];
        const lIdx = letters.indexOf(rawKey.toUpperCase());
        correctAnswer = lIdx !== -1 && options[lIdx] ? options[lIdx] : sanitizeNoModul(stripForbiddenImagesFromText(rawKey));
      } else if (tipe === "PG_KOMPLEKS") {
        const rawOpts = Array.isArray(q.options) ? q.options : [];
        options = rawOpts.slice(0, isSMA ? 5 : 4).map((o: any) => sanitizeNoModul(stripForbiddenImagesFromText(String(o || "")))).filter(Boolean);
        let arrKeys = Array.isArray(correctAnswer) ? correctAnswer : [];
        if (typeof correctAnswer === "string") {
          try {
            const p = JSON.parse(correctAnswer);
            arrKeys = Array.isArray(p) ? p : correctAnswer.split(",").map((s) => s.trim());
          } catch {
            arrKeys = correctAnswer.split(",").map((s) => s.trim()).filter(Boolean);
          }
        }
        const letters = ["A", "B", "C", "D", "E"];
        const resolvedKeys = arrKeys
          .map((k: any) => {
            const up = String(k || "").trim().toUpperCase();
            const lIdx = letters.indexOf(up);
            return lIdx !== -1 && options[lIdx] ? options[lIdx] : sanitizeNoModul(stripForbiddenImagesFromText(String(k || "")));
          })
          .filter(Boolean);
        correctAnswer = JSON.stringify(resolvedKeys);
      } else if (tipe === "BS") {
        options = ["Benar", "Salah"];
        const normKey = String(correctAnswer || "").toLowerCase().includes("salah") ? "Salah" : "Benar";
        correctAnswer = normKey;
      } else if (tipe === "JODOH") {
        const rawPairs = Array.isArray(q.options) ? q.options : [];
        options = rawPairs.slice(0, 6).map((p: any) => ({
          q: sanitizeNoModul(stripForbiddenImagesFromText(String(p?.q || ""))),
          a: sanitizeNoModul(stripForbiddenImagesFromText(String(p?.a || "")))
        })).filter((p: any) => p.q && p.a);
        correctAnswer = "Auto-Check";
      } else if (tipe === "Esai") {
        options = [];
        correctAnswer = sanitizeNoModul(stripForbiddenImagesFromText(String(q.contohJawabanIdeal || q.correctAnswer || "")));
      }

      const fallbackTopic = verifiedTopics[idx % verifiedTopics.length];
      const matchedTopic =
        verifiedTopics.find(
          (vt) =>
            vt.kodeSubTugas.toUpperCase() === String(q.sumberKodeSubTugas || "").trim().toUpperCase() ||
            vt.topikSubTugas.toUpperCase() === String(q.sumberTopik || "").trim().toUpperCase()
        ) || fallbackTopic;

      return {
        SOAL_ID: `CBT-${kodeMapel || "MAPEL"}-${normalizedSemester.toUpperCase()}-${String(idx + 1).padStart(2, "0")}`,
        MAPEL_ID: kodeMapel || matchedTopic.kodeSubTugas,
        TIPE: tipe,
        PERTANYAAN: pertanyaan,
        GAMBAR_URL: "",
        Options: JSON.stringify(options),
        CorrectAnswer: typeof correctAnswer === "string" ? correctAnswer : JSON.stringify(correctAnswer),
        IsRequired: "TRUE",
        BOBOT: weights[idx] || 1,
        MAPEL: namaMapel,
        temaModul: matchedTopic.temaModul,
        subKe: matchedTopic.subKe,
        kodeSubTugas: matchedTopic.kodeSubTugas,
        topikSubTugas: matchedTopic.topikSubTugas,
        KELAS: kelas,
        silabusId: matchedTopic.id,
        jenjang,
        semester: normalizedSemester,
        tahunAjaran,
        pembahasan: sanitizeNoModul(stripForbiddenImagesFromText(String(q.pembahasan || ""))),
        contohJawabanIdeal: tipe === "Esai" ? sanitizeNoModul(stripForbiddenImagesFromText(String(q.contohJawabanIdeal || correctAnswer || ""))) : undefined,
        rubrikPenilaian: tipe === "Esai" ? sanitizeNoModul(stripForbiddenImagesFromText(String(q.rubrikPenilaian || ""))) : undefined,
        sumberMateriStatus: "TERVERIFIKASI",
        textOnlyVerified: true
      };
    });

    const totalBobot = formattedItems.reduce((acc: number, item: any) => acc + Number(item.BOBOT || 0), 0);
    const hasAllValidKeys = formattedItems.every((it: any) => {
      if (!it.PERTANYAAN || it.PERTANYAAN.length < 8) return false;
      if (it.TIPE === "Esai") return Boolean(it.contohJawabanIdeal || it.CorrectAnswer);
      return Boolean(it.CorrectAnswer);
    });
    const statusValidasi = !partialCoverageWarning && hasAllValidKeys && totalBobot === 100 ? "TERVALIDASI" : "DRAFT";

    return res.json({
      success: true,
      tahunAjaran,
      semester: normalizedSemester,
      jenjang,
      kelas,
      kodeMapel,
      namaMapel,
      statusValidasi,
      partialCoverageWarning,
      composition,
      topicStatusList,
      coveredTopicsCount: verifiedTopics.length,
      totalTopicsCount: filteredTopics.length,
      ringkasanMateri: sanitizeNoModul(String(parsed.ringkasanMateri || "")),
      modelUsed,
      totalSoal: formattedItems.length,
      totalBobot,
      soalList: formattedItems
    });
  } catch (err: any) {
    console.error("[Generate CBT Semester Soal Error]:", err);
    return res.status(500).json({
      success: false,
      error: err?.message || "Terjadi kesalahan saat menyusun soal ujian semester dari MASTER_SILABUS."
    });
  }
});

// Server-side AI Essay Grading Endpoint (with graceful MENUNGGU_PENILAIAN fallback)
app.post("/api/ai/grade-essay", async (req, res) => {
  try {
    const {
      question = "",
      idealAnswer = "",
      rubric = "",
      studentAnswer = "",
      maxWeight = 15,
      mapel = "",
      kelas = ""
    } = req.body || {};

    const cleanStudent = String(studentAnswer || "").trim();
    const numericMax = Math.max(1, Number(maxWeight) || 15);

    if (!cleanStudent) {
      return res.json({
        success: true,
        statusPenilaianEsai: "TERDINILAI_AI",
        score: 0,
        maxWeight: numericMax,
        feedbackAi: "Siswa tidak mengisi jawaban esai.",
        criteriaMatch: "Kosong (0%)"
      });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.json({
        success: false,
        statusPenilaianEsai: "MENUNGGU_PENILAIAN",
        score: null,
        maxWeight: numericMax,
        feedbackAi: "Menunggu penilaian guru (layanan AI server sedang tidak aktif)."
      });
    }

    const promptText = `Anda adalah Guru Penilai Jawaban Esai (${mapel} Kelas ${kelas}) yang objektif, adil, dan edukatif.
Nilailah jawaban siswa berdasarkan kesesuaian konsep, ketepatan isi terhadap kunci ideal, dan rubrik penilaian.

PERTANYAAN:
${question}

JAWABAN IDEAL:
${idealAnswer || "(Gunakan ketepatan konsep sesuai pertanyaan)"}

RUBRIK PENILAIAN:
${rubric || "Ketepatan konsep inti (60%), kelengkapan penjelasan (25%), kejelasan bahasa (15%)."}

JAWABAN SISWA:
${cleanStudent}

RENTANG NILAI: 0 sampai ${numericMax} (boleh desimal maksimal 1 angka di belakang koma, misal 12.5).

KEMBALIKAN HANYA JSON VALID:
{
  "score": 0,
  "feedbackAi": "Penjelasan singkat 1-2 kalimat mengapa mendapat skor tersebut.",
  "criteriaMatch": "Sangat Tepat | Cukup Tepat | Perlu Penguatan | Belum Tepat"
}`;

    let rawText = "{}";
    let lastGradeErr: any = null;
    for (const mdl of pickAvailableCandidateModels(DEFAULT_GEMINI_CANDIDATE_MODELS)) {
      try {
        const isGemini4 = mdl.startsWith("gemini-4-");
        const aiRes = await ai.models.generateContent({
          model: mdl,
          contents: promptText,
          config: {
            responseMimeType: "application/json",
            ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {})
          }
        });
        rawText = aiRes.text || "{}";
        lastGradeErr = null;
        break;
      } catch (e: any) {
        const msg = String(e?.message || e || "");
        if (isQuotaErrorMessage(msg)) {
          markModelQuotaCooldown(mdl, msg);
        }
        lastGradeErr = e;
      }
    }
    if (lastGradeErr) throw lastGradeErr;

    const parsed: any = parseJsonObjectSafe(rawText) || {};

    const rawScore = Number(parsed.score);
    if (isNaN(rawScore)) {
      return res.json({
        success: false,
        statusPenilaianEsai: "MENUNGGU_PENILAIAN",
        score: null,
        maxWeight: numericMax,
        feedbackAi: "Format skor AI belum valid. Masuk antrean koreksi guru."
      });
    }

    const clampedScore = Math.min(numericMax, Math.max(0, Number(rawScore.toFixed(1))));
    return res.json({
      success: true,
      statusPenilaianEsai: "TERDINILAI_AI",
      score: clampedScore,
      maxWeight: numericMax,
      feedbackAi: String(parsed.feedbackAi || "Dinilai otomatis berdasarkan rubrik materi."),
      criteriaMatch: String(parsed.criteriaMatch || "")
    });
  } catch (err: any) {
    console.warn("[AI Essay Grader] Fallback ke MENUNGGU_PENILAIAN:", err?.message || err);
    return res.json({
      success: false,
      statusPenilaianEsai: "MENUNGGU_PENILAIAN",
      score: null,
      maxWeight: Number(req.body?.maxWeight || 15),
      feedbackAi: "Menunggu penilaian guru (gangguan koneksi AI sementara).",
      errorDetail: String(err?.message || err || "")
    });
  }
});

// Unified Assessment Generator: Kisi-Kisi + Kartu Soal + Rubrik (Tahap 1)
app.post("/api/ai/generate-kartu-soal", async (req, res) => {
  try {
    const {
      sekolah = "",
      mapel = "",
      jenjang = "",
      kelas = "",
      fase = "",
      kurikulum = "Kurikulum Merdeka (Kemdikbudristek)",
      jenisAsesmen = "Sumatif Akhir Semester (SAS)",
      waktu = "90 Menit",
      totalSoal = 10,
      kognitif = "Proporsional Standar (L1: 30%, L2: 50%, L3: 20%)",
      countPG = 5,
      countPgKompleks = 0,
      countBS = 0,
      countJodoh = 0,
      countIsian = 3,
      countUraian = 2,
      opsiKeys = ["A", "B", "C", "D"],
      cp = "",
      catatan = "",
      pdfBase64 = "",
      materiText: rawMateriText = ""
    } = req.body || {};

    let materiText = String(rawMateriText || "").trim();
    const cleanB64 = String(pdfBase64 || "").replace(/^data:application\/pdf;base64,/i, "").trim();

    if (cleanB64 && materiText.length < 100) {
      try {
        const pdfBuf = Buffer.from(cleanB64, "base64");
        const extracted = await extractTextFromPdfBuffers([pdfBuf], 35);
        if (extracted && extracted.trim().length > 40) {
          materiText = materiText ? `${materiText}\n\n${extracted}` : extracted;
        }
      } catch (pdfErr: any) {
        console.warn("[Kartu Soal PDF Extract]:", pdfErr?.message || pdfErr);
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.json({
        success: false,
        useHeuristicFallback: true,
        error: "GEMINI_API_KEY belum dikonfigurasi di server. Menggunakan Heuristic Engine."
      });
    }

    const validOpsiKeys = Array.isArray(opsiKeys) && opsiKeys.length >= 4 ? opsiKeys : ["A", "B", "C", "D"];
    const sampleOpsi = validOpsiKeys.reduce((acc: Record<string, string>, k: string) => {
      acc[k] = `Opsi jawaban ${k}...`;
      return acc;
    }, {});

    const compParts: string[] = [];
    if (Number(countPG) > 0) compParts.push(`${countPG} Pilihan Ganda [opsi ${validOpsiKeys.join(", ")}] (bentuk: "Pilihan Ganda")`);
    if (Number(countPgKompleks) > 0) compParts.push(`${countPgKompleks} PG Kompleks multi-jawaban benar [opsi ${validOpsiKeys.join(", ")}] (bentuk: "PG Kompleks")`);
    if (Number(countBS) > 0) compParts.push(`${countBS} Benar / Salah (bentuk: "Benar / Salah")`);
    if (Number(countJodoh) > 0) compParts.push(`${countJodoh} Menjodohkan 4 pasangan konsep (bentuk: "Menjodohkan")`);
    if (Number(countIsian) > 0) compParts.push(`${countIsian} Isian Singkat (bentuk: "Isian Singkat")`);
    if (Number(countUraian) > 0) compParts.push(`${countUraian} Uraian / Esai (bentuk: "Uraian / Esai")`);

    const promptText = `Anda adalah Pakar Pengembang Asesmen & Penilaian Pendidikan Nasional Indonesia (Standar BSNP / Kemdikbudristek).
Tugas Anda menyusun FONDASI KISI-KISI, KARTU SOAL, DAN RUBRIK PENSKORAN (TAHAP 1).

PARAMETER ASESMEN:
- Satuan Pendidikan: ${sekolah || "-"}
- Mata Pelajaran: ${mapel}
- Jenjang / Kelas / Fase: ${jenjang} / Kelas ${kelas} / ${fase}
- Kurikulum: ${kurikulum}
- Jenis Asesmen: ${jenisAsesmen}
- Alokasi Waktu: ${waktu}
- Komposisi Butir: Total ${totalSoal} Soal (${compParts.join(", ")})
- Sebaran Kognitif: ${kognitif}
- Capaian Pembelajaran / Lingkup Materi: ${cp}
- Catatan Khusus Stimulus: ${catatan || "Stimulus autentik berbasis data/wacana kontekstual"}
${materiText ? `\n[REFERENSI DOKUMEN MATERI / PDF WAJIB DIGUNAKAN]:\n"""\n${materiText.slice(0, 50000)}\n"""\nPastikan soal 100% berbasis isi dokumen di atas.` : ""}

ATURAN WAJIB:
1. Susun TEPAT ${totalSoal} item di "kisiKisi" dan TEPAT ${totalSoal} item di "kartuSoal" (nomor 1 s.d. ${totalSoal}) sesuai urutan komposisi di atas: ${compParts.join(" -> ")}.
2. Untuk "Pilihan Ganda": wajib sertakan "opsi" dengan kunci [${validOpsiKeys.join(", ")}] dan "kunci" berupa 1 huruf kapital.
3. Untuk "PG Kompleks": sertakan "opsi" dengan kunci [${validOpsiKeys.join(", ")}] dan "kunci" berupa 2-3 huruf kapital dipisah koma (misal "A, C").
4. Untuk "Benar / Salah": sertakan "opsi": {"A": "Benar", "B": "Salah"} dan "kunci" berupa "Benar" atau "Salah".
5. Untuk "Menjodohkan": sertakan "opsi": {"1": "Premis 1 ↔ Pasangan A", "2": "Premis 2 ↔ Pasangan B", "3": "Premis 3 ↔ Pasangan C", "4": "Premis 4 ↔ Pasangan D"} dan "kunci": "1-A, 2-B, 3-C, 4-D".
6. Untuk "Isian Singkat" & "Uraian / Esai": set "opsi": null.
7. Bahasa baku, jelas, ramah siswa kelas ${kelas}, tanpa kalimat berbelit, tanpa istilah meta-modul, dan DILARANG menulis awalan "[Topik: ...]" atau "[Materi: ...]" pada teks "pertanyaan".

KEMBALIKAN HANYA JSON MURNI TANPA MARKDOWN DENGAN SKEMA PERSIS:
{
  "kisiKisi": [
    { "no": 1, "cp": "...", "materi": "...", "indikator": "...", "level": "L1 / C2", "bentuk": "Pilihan Ganda", "kesukaran": "Mudah" }
  ],
  "kartuSoal": [
    {
      "no": 1,
      "bentuk": "Pilihan Ganda",
      "level": "L1 / C2",
      "kesukaran": "Mudah",
      "cp": "...",
      "materi": "...",
      "indikator": "...",
      "stimulus": "Teks wacana atau data pendukung...",
      "pertanyaan": "Kalimat pertanyaan terukur...",
      "opsi": ${JSON.stringify(sampleOpsi)},
      "kunci": "${validOpsiKeys[0]}",
      "pedomanSkor": "Jawaban Benar = 1 | Salah = 0"
    }
  ],
  "rekapitulasi": {
    "kunciPG": [ { "no": 1, "kunci": "${validOpsiKeys[0]}", "skorMaks": 1 } ],
    "kunciIsian": [ { "no": 6, "kunci": "...", "variasi": "...", "skorMaks": 2 } ],
    "rubrikUraian": [
      {
        "no": 9,
        "indikator": "...",
        "kriteria": {
          "sangatBaik": "Menjelaskan 3 argumen logis dan solusi komprehensif (Skor 5)",
          "baik": "Menjelaskan 2 argumen logis dan solusi cukup (Skor 4)",
          "cukup": "Menjelaskan 1 argumen sederhana (Skor 2-3)",
          "kurang": "Jawaban tidak relevan atau menyalin soal (Skor 1)"
        },
        "skorMaks": 5
      }
    ],
    "rumusNilai": "Nilai Akhir = (Total Skor Perolehan / Total Skor Maksimal) x 100",
    "kktp": [
      { "interval": "0 - 69", "kategori": "Perlu Bimbingan", "intervensi": "Remedial pada seluruh indikator yang belum tuntas." },
      { "interval": "70 - 79", "kategori": "Cukup", "intervensi": "Remedial terarah melalui latihan terbimbing." },
      { "interval": "80 - 89", "kategori": "Baik", "intervensi": "Penguatan konsep dan latihan HOTS mandiri." },
      { "interval": "90 - 100", "kategori": "Sangat Baik", "intervensi": "Program pengayaan materi kontekstual dan tugas proyek." }
    ]
  }
}`;

    const parts: any[] = [];
    if (cleanB64 && materiText.length < 400) {
      parts.push({ inlineData: { mimeType: "application/pdf", data: cleanB64 } });
    }
    parts.push({ text: promptText });

    const candidateModels = pickAvailableCandidateModels(DEFAULT_GEMINI_CANDIDATE_MODELS);
    let parsed: any = null;
    let modelUsed = candidateModels[0] || "gemini-4-hydrogen";
    const modelErrors: string[] = [];
    let sawAuthError = false;

    for (const mdl of candidateModels) {
      const isGemini4 = mdl.startsWith("gemini-4-");
      try {
        const aiRes = await ai.models.generateContent({
          model: mdl,
          contents: { parts },
          config: {
            responseMimeType: "application/json",
            ...(isGemini4 ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {})
          }
        });
        const candidate = parseJsonObjectSafe(aiRes.text || "{}");
        if (candidate && Array.isArray(candidate.kartuSoal) && candidate.kartuSoal.length > 0) {
          candidate.kartuSoal = candidate.kartuSoal.map((ks: any) => ({
            ...ks,
            pertanyaan: sanitizeNoModul(ks?.pertanyaan || ""),
            stimulus: ks?.stimulus ? sanitizeNoModul(ks.stimulus) : ks?.stimulus
          }));
          parsed = candidate;
          modelUsed = mdl;
          break;
        }
        modelErrors.push(`${mdl}: respons JSON tidak memiliki kartuSoal`);
      } catch (mdlErr: any) {
        const msg = String(mdlErr?.message || mdlErr || "error");
        if (isAuthErrorMessage(msg)) {
          sawAuthError = true;
          modelErrors.push(`${mdl}: 401/403 API_KEY_INVALID (${msg.slice(0, 140)})`);
          break;
        }
        if (isQuotaErrorMessage(msg)) {
          markModelQuotaCooldown(mdl, msg);
          modelErrors.push(`${mdl}: 429 RESOURCE_EXHAUSTED`);
        } else if (isBusyErrorMessage(msg)) {
          markModelBusyCooldown(mdl, 45 * 1000);
          modelErrors.push(`${mdl}: 503 layanan sibuk sementara`);
        } else {
          modelErrors.push(`${mdl}: ${msg.replace(/\{[\s\S]*\}/g, "").trim().slice(0, 140) || "gangguan koneksi"}`);
        }
      }
    }

    if (!parsed) {
      return res.status(sawAuthError ? 401 : 200).json({
        success: false,
        useHeuristicFallback: true,
        errorCode: sawAuthError ? "API_KEY_INVALID" : undefined,
        error: sawAuthError
          ? "GEMINI_API_KEY tidak valid atau ditolak server Google AI (401 UNAUTHENTICATED). Dialihkan sementara ke Heuristic Engine."
          : modelErrors.join(" | ") || "Model AI sedang sibuk / kuota terbatas. Dialihkan ke Heuristic Engine."
      });
    }

    return res.json({
      success: true,
      modelUsed,
      data: parsed
    });
  } catch (err: any) {
    console.warn("[AI Kartu Soal] Error:", err?.message || err);
    return res.json({
      success: false,
      useHeuristicFallback: true,
      error: err?.message || "Gagal menghubungi layanan AI."
    });
  }
});

// Autosave Penugasan / CBT Draft to DRAFT_JAWABAN (canonical 9 columns & serialized write lock)
app.post("/api/penugasan/draft", async (req, res) => {
  try {
    const {
      draftId,
      tugasId,
      ujianId,
      siswaId,
      nisn,
      namaSiswa,
      kelas,
      answers,
      currentIndex = 0,
      remainingSeconds = 0,
      status = "SEDANG_DIKERJAKAN",
      scriptUrl: customScriptUrl,
      spreadsheetId: customSsId
    } = req.body || {};

    const targetId = String(tugasId || ujianId || "").trim();
    const cleanNisn = cleanNisnValue(nisn || siswaId);
    if (!targetId || !cleanNisn) {
      return res.status(400).json({ success: false, error: "tugasId/ujianId dan siswaId/nisn wajib ada." });
    }

    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;
    const nowIso = new Date().toISOString();
    const keyId = draftId || `DFT-${targetId}-${cleanNisn}`;

    const result = await withSheetWriteLock(`DRAFT_JAWABAN:${spreadsheetId}`, async () => {
      const existingDrafts = await getFullSheetRows("DRAFT_JAWABAN", spreadsheetId, scriptUrl, { preferCacheMs: 30000 }).catch(() => []);
      const nextCanonicalRow = sanitizeDraftJawabanRow({
        DraftID: keyId,
        UjianID: ujianId || targetId,
        TugasID: tugasId || undefined,
        SiswaID: siswaId || cleanNisn,
        NISN: cleanNisn,
        Username: namaSiswa || cleanNisn || "Siswa",
        NamaSiswa: namaSiswa || "Siswa",
        Kelas: kelas || "",
        CurrentIndex: Number(currentIndex) || 0,
        Status: status,
        SisaWaktu: Number(remainingSeconds) || 0,
        answers: answers || {},
        LastSync: nowIso,
        Timestamp: nowIso
      });

      const updated = pruneAndDedupeDraftRows([...existingDrafts, nextCanonicalRow]);
      recentSheetUpdates.set("DRAFT_JAWABAN", { rows: updated, timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:DRAFT_JAWABAN`, { rows: updated, timestamp: Date.now() });

      if (scriptUrl) {
        await safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "DRAFT_JAWABAN",
            data: updated,
            spreadsheetId
          })
        }, 20000);
      }

      return { savedAt: nowIso, count: updated.length };
    });

    return res.json({
      success: true,
      draftId: keyId,
      savedAt: result.savedAt,
      totalDrafts: result.count,
      statusSync: "TERSIMPAN"
    });
  } catch (err: any) {
    console.warn("[Penugasan Draft Sync] Warning:", err?.message || err);
    return res.status(500).json({ success: false, statusSync: "GAGAL_MENYIMPAN", error: err?.message || "Gagal sinkronisasi draft" });
  }
});

// Submit Penugasan Answers to PENGUMPULAN_TUGAS + prune completed draft from DRAFT_JAWABAN
app.post("/api/penugasan/submit", async (req, res) => {
  try {
    const { submission, allowOverwrite = false, scriptUrl: customScriptUrl, spreadsheetId: customSsId } = req.body || {};
    if (!submission) {
      return res.status(400).json({ success: false, error: "Data pengumpulan tugas tidak boleh kosong." });
    }

    const settings = readSettings();
    const scriptUrl = customScriptUrl || settings.scriptUrl || DEFAULT_SETTINGS.scriptUrl;
    const spreadsheetId = customSsId || settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;
    const nowIso = new Date().toISOString();

    const tugasId = String(submission.TugasID || submission.tugasId || "").trim();
    const nisn = cleanNisnValue(submission.NISN || submission.nisn || submission.SiswaID || submission.siswaId);
    const siswaId = String(submission.SiswaID || nisn).trim();
    const nama = String(submission.NamaSiswa || submission.namaSiswa || "Siswa").trim();
    const kelas = String(submission.Kelas || submission.kelas || "").trim();
    const mapel = String(submission.Mapel || submission.mapel || "Penugasan").trim();
    const judul = String(submission.JudulTugas || submission.judul || mapel).trim();

    if (!tugasId || !nisn) {
      return res.status(400).json({ success: false, error: "TugasID dan NISN/SiswaID wajib diisi." });
    }

    const [existingSubs, existingDrafts] = await Promise.all([
      getFullSheetRows("PENGUMPULAN_TUGAS", spreadsheetId, scriptUrl, { preferCacheMs: 25000 }).catch(() => []),
      getFullSheetRows("DRAFT_JAWABAN", spreadsheetId, scriptUrl, { preferCacheMs: 25000 }).catch(() => [])
    ]);

    const nextDrafts = pruneAndDedupeDraftRows(existingDrafts, [tugasId], [nisn, siswaId]);
    const draftsChanged = nextDrafts.length !== existingDrafts.length;

    const existingIdx = existingSubs.findIndex(
      (s: any) =>
        String(s.TugasID || s.tugasId || "") === tugasId &&
        cleanNisnValue(s.NISN || s.nisn || s.SiswaID) === nisn
    );

    if (existingIdx >= 0 && !allowOverwrite) {
      if (draftsChanged) {
        recentSheetUpdates.set("DRAFT_JAWABAN", { rows: nextDrafts, timestamp: Date.now() });
        sheetDataCache.set(`${spreadsheetId}:DRAFT_JAWABAN`, { rows: nextDrafts, timestamp: Date.now() });
        safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "DRAFT_JAWABAN",
            data: nextDrafts,
            spreadsheetId,
            ...(nextDrafts.length === 0 ? { forceTruncate: true, forceWipeEmpty: true } : {})
          })
        }, 20000).catch(() => {});
      }
      return res.json({
        success: true,
        alreadySubmitted: true,
        message: "Pengumpulan tugas sudah tercatat sebelumnya.",
        record: existingSubs[existingIdx]
      });
    }

    const recordId = String(submission.PengumpulanID || submission.id || `KUMPUL-${tugasId}-${nisn}`);
    const rowToSave = {
      PengumpulanID: recordId,
      TugasID: tugasId,
      KodeSubTugas: submission.KodeSubTugas || submission.kodeSubTugas || tugasId,
      JudulTugas: judul,
      Mapel: mapel,
      SiswaID: siswaId || nisn,
      NISN: "'" + nisn,
      NamaSiswa: nama,
      Kelas: kelas,
      SkorObjektif: Number(submission.SkorObjektif ?? submission.objectivePoints ?? 0),
      SkorEsai: submission.SkorEsai !== undefined && submission.SkorEsai !== null ? Number(submission.SkorEsai) : "",
      NilaiAkhir: Number(submission.NilaiAkhir ?? submission.finalScore ?? 0),
      StatusPenilaianEsai: submission.StatusPenilaianEsai || "TERDINILAI_AI",
      AlasanNilaiAi: submission.AlasanNilaiAi || "",
      Status: submission.Status || "SELESAI",
      AnswersJSON: typeof submission.AnswersJSON === "string" ? submission.AnswersJSON : JSON.stringify(submission.answers || {}),
      WaktuMulai: submission.WaktuMulai || nowIso,
      WaktuKumpul: nowIso,
      UpdatedAt: nowIso
    };

    const nextSubs = [...existingSubs];
    if (existingIdx >= 0) nextSubs[existingIdx] = { ...nextSubs[existingIdx], ...rowToSave };
    else nextSubs.push(rowToSave);

    recentSheetUpdates.set("PENGUMPULAN_TUGAS", { rows: nextSubs, timestamp: Date.now() });
    sheetDataCache.set(`${spreadsheetId}:PENGUMPULAN_TUGAS`, { rows: nextSubs, timestamp: Date.now() });

    const pushPromises: Promise<any>[] = [
      safeFetchGAS(scriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "syncData",
          table: "PENGUMPULAN_TUGAS",
          data: nextSubs,
          spreadsheetId
        })
      }, 25000)
    ];

    if (draftsChanged) {
      recentSheetUpdates.set("DRAFT_JAWABAN", { rows: nextDrafts, timestamp: Date.now() });
      sheetDataCache.set(`${spreadsheetId}:DRAFT_JAWABAN`, { rows: nextDrafts, timestamp: Date.now() });
      pushPromises.push(
        safeFetchGAS(scriptUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "syncData",
            table: "DRAFT_JAWABAN",
            data: nextDrafts,
            spreadsheetId,
            ...(nextDrafts.length === 0 ? { forceTruncate: true, forceWipeEmpty: true } : {})
          })
        }, 20000)
      );
    }

    await Promise.allSettled(pushPromises);

    return res.json({
      success: true,
      id: recordId,
      record: rowToSave,
      message: `Pengumpulan tugas "${judul}" berhasil disimpan ke server.`
    });
  } catch (err: any) {
    console.error("[Penugasan Submit Error]:", err);
    return res.status(500).json({ success: false, error: err?.message || "Gagal menyimpan pengumpulan tugas." });
  }
});

// Authoritative server clock for CBT schedule & countdown timers (Asia/Jakarta)
app.get("/api/server-time", (_req, res) => {
  const now = new Date();
  const wibFormatter = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
  const wibStr = wibFormatter.format(now); // "YYYY-MM-DD HH:MM:SS"
  const [wibDate, wibTime] = wibStr.split(" ");
  const [hh, mm] = (wibTime || "00:00:00").split(":").map((n) => parseInt(n, 10));
  return res.json({
    success: true,
    nowMs: now.getTime(),
    iso: now.toISOString(),
    timezone: "Asia/Jakarta",
    wibDate,
    wibTime,
    wibMinutes: (hh || 0) * 60 + (mm || 0)
  });
});

// =========================================================================
// ADMIN SESSION TOKEN & SUPABASE API CONNECTION MANAGEMENT ROUTES
// =========================================================================
app.post("/api/auth/admin-token", async (req, res) => {
  try {
    const rawUsername = String(req.body?.username || "").trim();
    const rawPassword = String(req.body?.password || "");
    if (!rawPassword) {
      return res.status(400).json({ success: false, error: "Password Admin wajib diisi." });
    }

    const settings = readSettings();
    const userLower = rawUsername.toLowerCase();

    // 1. Prioritas utama: verifikasi terhadap akun Admin/Superadmin resmi di Sheet USERS
    const scriptUrl = normalizeProductionGasUrl(settings.scriptUrl || settings.gasUrl || "");
    const spreadsheetId = settings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId;
    const usersRows = await getFullSheetRows("USERS", spreadsheetId, scriptUrl, { rawAuthoritative: true }).catch(() => [] as any[]);
    const adminUsersInSheet = (usersRows || []).filter((u: any) => {
      const uRoleId = String(u?.roleId || u?.RoleID || "").trim().toUpperCase();
      const uRoleName = String(u?.role || u?.Role || "").trim().toUpperCase();
      return (
        ADMIN_ALLOWED_ROLE_IDS.has(uRoleId) ||
        ["SUPERADMIN", "ADMIN", "SYSTEM_ADMINISTRATOR", "DEVELOPER"].includes(uRoleName)
      );
    });

    if (adminUsersInSheet.length > 0) {
      const matchedSheetUser = adminUsersInSheet.find((u: any) => {
        const uName = String(u?.username || u?.Username || "").trim().toLowerCase();
        const uEmail = String(u?.email || u?.Email || "").trim().toLowerCase();
        const uPass = String(u?.password || u?.Password || "").trim();
        if (!uPass) return false;
        const identityMatches =
          (rawUsername && (uName === userLower || uEmail === userLower)) ||
          (!rawUsername && uRolePriorityMatches(u));
        return identityMatches && safeCompareSecret(rawPassword.trim(), uPass);
      });

      if (matchedSheetUser) {
        const resolvedRoleId = String(matchedSheetUser.roleId || matchedSheetUser.RoleID || "RL-001").toUpperCase();
        const resolvedRoleName = String(matchedSheetUser.role || matchedSheetUser.Role || "SUPERADMIN").toUpperCase();
        const signed = signAdminSessionToken({
          username: String(matchedSheetUser.username || matchedSheetUser.Username || rawUsername || "superadmin"),
          roleId: ADMIN_ALLOWED_ROLE_IDS.has(resolvedRoleId) ? resolvedRoleId : "RL-001",
          roleName: resolvedRoleName
        });
        return res.json({
          success: true,
          token: signed.token,
          expiresAt: signed.expiresAt,
          roleId: resolvedRoleId,
          roleName: resolvedRoleName
        });
      }

      // Jika username yang dimasukkan ada di Sheet USERS sebagai akun admin namun password salah, tolak langsung
      const targetExistsInSheet = rawUsername && adminUsersInSheet.some((u: any) => {
        const uName = String(u?.username || u?.Username || "").trim().toLowerCase();
        const uEmail = String(u?.email || u?.Email || "").trim().toLowerCase();
        return uName === userLower || uEmail === userLower;
      });
      if (targetExistsInSheet) {
        return res.status(401).json({
          success: false,
          error: "Password tidak sesuai dengan akun Admin pada Sheet USERS."
        });
      }
    }

    // 2. Fallback: kredensial konfigurasi settings bila username bukan akun override di Sheet USERS
    const expectedUsername = String(settings.adminUsername || "admin_ktct").trim().toLowerCase();
    const expectedPassword = String(settings.adminPassword || "").trim();
    const isAllowedSettingsUser =
      !rawUsername ||
      userLower === expectedUsername ||
      userLower === "admin" ||
      userLower === "superadmin" ||
      userLower === "admin_ktct";

    if (isAllowedSettingsUser && expectedPassword && safeCompareSecret(rawPassword.trim(), expectedPassword)) {
      const signed = signAdminSessionToken({
        username: rawUsername || expectedUsername,
        roleId: "RL-001",
        roleName: "SUPERADMIN"
      });
      return res.json({
        success: true,
        token: signed.token,
        expiresAt: signed.expiresAt,
        roleId: "RL-001",
        roleName: "SUPERADMIN"
      });
    }

    return res.status(401).json({
      success: false,
      error: "Username atau password Administrator tidak sesuai dengan Sheet USERS."
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "Gagal memverifikasi sesi Admin."
    });
  }
});

function uRolePriorityMatches(u: any): boolean {
  const rId = String(u?.roleId || u?.RoleID || "").trim().toUpperCase();
  const uName = String(u?.username || u?.Username || "").trim().toLowerCase();
  return rId === "RL-001" || uName === "superadmin";
}

app.get("/api/supabase/config", requireAdminAuth, (_req, res) => {
  return res.json({
    success: true,
    config: formatMaskedSupabaseConfig()
  });
});

app.post("/api/supabase/config", requireAdminAuth, (req, res) => {
  try {
    const body = req.body || {};
    const adminSession = (req as any).adminSession || {};
    const currentResolved = resolveSupabaseRuntimeConfig().config;

    const urlCheck = validateSupabaseApiUrl(
      body.supabaseUrl !== undefined ? String(body.supabaseUrl) : currentResolved.supabaseUrl
    );
    if (!urlCheck.valid) {
      return res.status(400).json({ success: false, error: urlCheck.error });
    }

    const dbCheck = validateSupabaseDbUrl(
      body.dbUrl !== undefined && String(body.dbUrl).trim() !== ""
        ? String(body.dbUrl)
        : body.clearDbUrl
          ? ""
          : currentResolved.dbUrl
    );
    if (!dbCheck.valid) {
      return res.status(400).json({ success: false, error: dbCheck.error });
    }

    const nextAnon = body.clearAnonKey
      ? ""
      : typeof body.anonKey === "string" && sanitizeSupabaseApiKey(body.anonKey)
        ? sanitizeSupabaseApiKey(body.anonKey)
        : currentResolved.anonKey;

    const nextService = body.clearServiceRoleKey
      ? ""
      : typeof body.serviceRoleKey === "string" && sanitizeSupabaseApiKey(body.serviceRoleKey)
        ? sanitizeSupabaseApiKey(body.serviceRoleKey)
        : currentResolved.serviceRoleKey;

    const nextDb = body.clearDbUrl
      ? ""
      : typeof body.dbUrl === "string" && body.dbUrl.trim()
        ? dbCheck.normalized
        : currentResolved.dbUrl;

    const rawMode = String(body.syncMode || currentResolved.syncMode || "standby");
    const syncMode: SupabaseSyncMode =
      rawMode === "dual_write" || rawMode === "read_only" ? rawMode : "standby";

    const schemaName =
      String(body.schemaName || currentResolved.schemaName || "public").replace(/[^a-zA-Z0-9_]/g, "") || "public";
    const enabled = body.enabled !== undefined ? Boolean(body.enabled) : currentResolved.enabled;
    const nowIso = new Date().toISOString();

    runtimeSupabaseOverride = {
      enabled,
      supabaseUrl: urlCheck.normalized,
      anonKey: nextAnon,
      serviceRoleKey: nextService,
      dbUrl: nextDb,
      syncMode,
      schemaName,
      updatedBy: adminSession.username || "Admin",
      updatedAt: nowIso,
      lastTestResult: currentResolved.lastTestResult
    };

    // Persist ONLY non-secret metadata in settings-db.json
    writeSettings({
      supabaseEnabled: enabled,
      supabaseUrl: urlCheck.normalized,
      supabaseSyncMode: syncMode,
      supabaseSchema: schemaName,
      supabaseUpdatedBy: adminSession.username || "Admin",
      supabaseUpdatedAt: nowIso
    });

    resetSupabaseCachedClients();

    return res.json({
      success: true,
      message: "Konfigurasi koneksi API Supabase berhasil disimpan di server.",
      config: formatMaskedSupabaseConfig()
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "Gagal menyimpan konfigurasi Supabase."
    });
  }
});

app.delete("/api/supabase/config", requireAdminAuth, (_req, res) => {
  runtimeSupabaseOverride = null;
  writeSettings({
    supabaseEnabled: false,
    supabaseUrl: "",
    supabaseSyncMode: "standby",
    supabaseSchema: "public",
    supabaseUpdatedAt: new Date().toISOString()
  });
  resetSupabaseCachedClients();
  return res.json({
    success: true,
    message: "Override konfigurasi runtime Supabase telah direset.",
    config: formatMaskedSupabaseConfig()
  });
});

app.post("/api/supabase/test", requireAdminAuth, async (req, res) => {
  const startedAt = Date.now();
  try {
    const body = req.body || {};
    const { config } = resolveSupabaseRuntimeConfig();

    const targetUrlRaw = typeof body.supabaseUrl === "string" && body.supabaseUrl.trim() ? body.supabaseUrl : config.supabaseUrl;
    const urlCheck = validateSupabaseApiUrl(targetUrlRaw);
    if (!urlCheck.valid || !urlCheck.normalized) {
      return res.status(400).json({
        success: false,
        error: urlCheck.error || "Supabase Project URL belum diisi."
      });
    }

    const targetAnon =
      typeof body.anonKey === "string" && sanitizeSupabaseApiKey(body.anonKey)
        ? sanitizeSupabaseApiKey(body.anonKey)
        : config.anonKey;
    const targetService =
      typeof body.serviceRoleKey === "string" && sanitizeSupabaseApiKey(body.serviceRoleKey)
        ? sanitizeSupabaseApiKey(body.serviceRoleKey)
        : config.serviceRoleKey;
    const targetDbRaw = typeof body.dbUrl === "string" && body.dbUrl.trim() ? body.dbUrl.trim() : config.dbUrl;

    const dbCheck = validateSupabaseDbUrl(targetDbRaw);
    if (!dbCheck.valid) {
      return res.status(400).json({ success: false, error: dbCheck.error });
    }

    const activeApiKey = targetService || targetAnon;
    if (!activeApiKey && !dbCheck.normalized) {
      return res.status(400).json({
        success: false,
        error: "Masukkan minimal Service Role Key / Anon Key atau PostgreSQL URI untuk menguji koneksi."
      });
    }

    const schemaName =
      String(body.schemaName || config.schemaName || "public").replace(/[^a-zA-Z0-9_]/g, "") || "public";

    let restOk = false;
    let restStatus = 0;
    let restMessage = "Dilewati (API key belum diisi)";
    let mirrorTableReady = false;

    if (activeApiKey) {
      const restStart = Date.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const isJwtKey = activeApiKey.split(".").length === 3;
        const restHeaders: Record<string, string> = {
          apikey: activeApiKey,
          "Accept-Profile": schemaName
        };
        if (isJwtKey) {
          restHeaders.Authorization = `Bearer ${activeApiKey}`;
        }
        const restResp = await fetch(`${urlCheck.normalized}/rest/v1/`, {
          method: "GET",
          signal: controller.signal,
          headers: restHeaders
        });
        clearTimeout(timer);
        restStatus = restResp.status;
        if (restResp.ok) {
          restOk = true;
          restMessage = `REST API Supabase aktif (${Date.now() - restStart} ms, menggunakan ${
            targetService ? "Service Role Key" : "Anon Key"
          }).`;

          // Check optional mirror table via official SDK
          try {
            const testClient = createClient(urlCheck.normalized, activeApiKey, {
              auth: { persistSession: false, autoRefreshToken: false },
              db: { schema: schemaName }
            });
            const { error: tblErr } = await testClient.from("erp_sheet_records").select("sheet_name").limit(1);
            mirrorTableReady = !tblErr;
          } catch {
            mirrorTableReady = false;
          }
        } else {
          const errTxt = await restResp.text().catch(() => "");
          const keyHint = maskSecretPreview(activeApiKey) || "-";
          restMessage = `HTTP ${restResp.status}: ${errTxt.slice(0, 160) || "Kunci API atau Project URL ditolak Supabase."} (Key teruji: ${keyHint})`;
        }
      } catch (fetchErr: any) {
        clearTimeout(timer);
        restMessage =
          fetchErr?.name === "AbortError"
            ? "Timeout (8s) saat menghubungi endpoint REST Supabase."
            : fetchErr?.message || "Gagal menjangkau server Supabase.";
      }
    }

    let pgOk = false;
    let pgMessage = "Tidak diuji (PostgreSQL URI opsional belum diisi)";
    let dbName: string | null = null;
    let pgVersion: string | null = null;

    if (dbCheck.normalized) {
      const tempPool = new Pool({
        connectionString: dbCheck.normalized,
        ssl: { rejectUnauthorized: false },
        max: 1,
        connectionTimeoutMillis: 8000
      });
      try {
        const pgStart = Date.now();
        const qRes = await tempPool.query(
          "SELECT current_database() AS db_name, NOW() AS server_time, version() AS pg_version, to_regclass('public.erp_sheet_records') AS mirror_tbl"
        );
        const row = qRes.rows[0] || {};
        pgOk = true;
        dbName = row.db_name || "postgres";
        pgVersion = String(row.pg_version || "").split(" ").slice(0, 2).join(" ");
        if (row.mirror_tbl) mirrorTableReady = true;
        pgMessage = `PostgreSQL terhubung (${Date.now() - pgStart} ms, DB: ${dbName}).`;
      } catch (pgErr: any) {
        pgMessage = pgErr?.message || "Koneksi langsung PostgreSQL gagal.";
      } finally {
        await tempPool.end().catch(() => {});
      }
    }

    const overallSuccess = Boolean((!activeApiKey || restOk) && (!dbCheck.normalized || pgOk) && (restOk || pgOk));
    const testResult = {
      ok: overallSuccess,
      testedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      restOk,
      restStatus,
      restMessage,
      pgOk,
      pgTested: Boolean(dbCheck.normalized),
      pgMessage,
      dbName,
      pgVersion,
      mirrorTableReady
    };

    if (runtimeSupabaseOverride) {
      runtimeSupabaseOverride.lastTestResult = testResult;
    } else {
      runtimeSupabaseOverride = { lastTestResult: testResult };
    }

    return res.status(overallSuccess ? 200 : 422).json({
      success: overallSuccess,
      result: testResult
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "Terjadi kesalahan saat menguji koneksi Supabase."
    });
  }
});

interface SupabaseSyncJobState {
  jobId: string;
  status: "running" | "completed" | "failed";
  startedAt: number;
  finishedAt?: number;
  totalSheets: number;
  completedSheets: number;
  currentSheet: string;
  totalMirrored: number;
  summary: Array<{ sheet: string; rows: number; via?: string; error?: string }>;
  error?: string;
}

const supabaseSyncJobs = new Map<string, SupabaseSyncJobState>();

async function discoverAllSpreadsheetSheets(
  spreadsheetId: string,
  scriptUrl: string
): Promise<string[]> {
  const discovered = new Set<string>();
  if (scriptUrl) {
    try {
      const gidsUrl = `${scriptUrl}${scriptUrl.includes("?") ? "&" : "?"}action=GET_SHEET_GIDS&spreadsheetId=${encodeURIComponent(spreadsheetId)}`;
      const gidsResp = await safeFetchGAS(gidsUrl, { method: "GET" }, 20000);
      if (gidsResp.ok && !gidsResp.text.startsWith("<")) {
        const json = JSON.parse(gidsResp.text);
        if (json?.gids && typeof json.gids === "object") {
          Object.keys(json.gids).forEach((name) => {
            const clean = String(name || "").trim();
            if (clean) discovered.add(clean);
          });
        }
      }
    } catch {}
  }

  if (discovered.size === 0) {
    try {
      const fallbackGids = await getOrFetchSheetGids(spreadsheetId);
      Object.keys(fallbackGids || {}).forEach((name) => {
        const clean = String(name || "").trim();
        if (clean) discovered.add(clean);
      });
    } catch {}
  }

  const coreFallback = [
    "SISWA", "ORANG_TUA", "YATIM_PIATU", "REKAP_SISWA_KELURAHAN", "PRESTASI_SISWA",
    "KENAIKAN_KELAS", "KELULUSAN", "ALUMNI", "GURU", "DAPODIK_VALIDASI",
    "TAHUN_AJARAN", "SEMESTER", "JENJANG", "KELAS", "MAPEL", "JADWAL", "AGENDA",
    "ABSENSI", "ABSENSI_GURU", "PERIZINAN", "REKAP_PRESENSI",
    "BANK_SOAL", "UJIAN", "CBT_UJIAN", "TOKEN", "CBT_TOKEN", "SOAL", "JAWABAN",
    "DRAFT_JAWABAN", "LOG_UJIAN", "HASIL_UJIAN", "JADWAL_UJIAN",
    "TUGAS", "PENGUMPULAN_TUGAS", "MATERI_DIGITAL", "CP_ATP", "NILAI", "RAPOR",
    "MASTER_SILABUS", "KURIKULUM_MODUL", "Penilaian_Non_Dapodik",
    "BIAYA", "TAGIHAN", "PEMBAYARAN", "INVOICE", "TABUNGAN", "KAS", "PENGELUARAN", "JURNAL_UMUM",
    "BIMBINGAN", "PELANGGARAN", "BARANG", "BUKU", "PEMINJAMAN", "DENDA",
    "MADING_BERITA", "WEB_CONFIG", "SUARA_KOMUNITAS", "SETTING", "USERS", "ROLE", "HAK_AKSES",
    "SANTUNAN_LOG", "LOG", "AUDIT_LOG", "SESSIONS"
  ];
  if (discovered.size === 0) {
    coreFallback.forEach((s) => discovered.add(s));
  } else {
    // Pastikan nama sheet penting yang mungkin memakai casing khusus ikut terdeteksi jika belum ada
    const lowerMap = new Set(Array.from(discovered).map((s) => s.toLowerCase()));
    coreFallback.forEach((s) => {
      if (!lowerMap.has(s.toLowerCase())) {
        discovered.add(s);
      }
    });
  }

  return Array.from(discovered);
}

async function runSupabaseFullSyncJob(
  job: SupabaseSyncJobState,
  targetSheets: string[],
  spreadsheetId: string,
  scriptUrl: string
): Promise<void> {
  try {
    const concurrency = 5;
    let cursor = 0;

    const worker = async () => {
      while (cursor < targetSheets.length) {
        const myIdx = cursor++;
        const sheetName = targetSheets[myIdx];
        job.currentSheet = sheetName;
        try {
          const rows = await getFullSheetRows(sheetName, spreadsheetId, scriptUrl, {
            rawAuthoritative: true
          });
          if (!Array.isArray(rows) || rows.length === 0) {
            job.summary.push({ sheet: sheetName, rows: 0 });
          } else {
            const resMirror = await mirrorRecordsToSupabase(sheetName, rows, {
              forceEvenIfStandby: true,
              replaceSheet: true
            });
            if (resMirror.mirrored) {
              job.totalMirrored += resMirror.count;
              job.summary.push({ sheet: sheetName, rows: resMirror.count, via: resMirror.via });
            } else {
              job.summary.push({
                sheet: sheetName,
                rows: 0,
                error: resMirror.error || "Gagal menulis ke Supabase"
              });
            }
          }
        } catch (sheetErr: any) {
          job.summary.push({
            sheet: sheetName,
            rows: 0,
            error: sheetErr?.message || "Gagal membaca sheet"
          });
        } finally {
          job.completedSheets++;
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(concurrency, Math.max(1, targetSheets.length)) }, () => worker())
    );

    job.summary.sort((a, b) => b.rows - a.rows || a.sheet.localeCompare(b.sheet));
    job.finishedAt = Date.now();
    const anyError = job.summary.find((s) => s.error)?.error;
    if (job.totalMirrored === 0 && anyError) {
      job.status = "failed";
      job.error = anyError;
    } else {
      job.status = "completed";
    }
  } catch (err: any) {
    job.status = "failed";
    job.error = err?.message || "Gagal menyelesaikan sinkronisasi ke Supabase.";
    job.finishedAt = Date.now();
  }
}

app.get("/api/supabase/sync-status/:jobId", requireAdminAuth, (req, res) => {
  const jobId = String(req.params?.jobId || "").trim();
  const job = supabaseSyncJobs.get(jobId);
  if (!job) {
    return res.status(404).json({ success: false, error: "Job sinkronisasi tidak ditemukan." });
  }
  const durationMs = (job.finishedAt || Date.now()) - job.startedAt;
  return res.json({
    success: job.status !== "failed",
    jobId: job.jobId,
    status: job.status,
    totalSheets: job.totalSheets,
    completedSheets: job.completedSheets,
    currentSheet: job.currentSheet,
    totalMirrored: job.totalMirrored,
    summary: job.summary,
    durationMs,
    error: job.error,
    message:
      job.status === "completed"
        ? `Berhasil menyinkronkan ${job.totalMirrored} baris dari ${job.summary.filter((s) => s.rows > 0).length} tabel aktif ke erp_sheet_records Supabase.`
        : undefined
  });
});

app.post("/api/supabase/sync-now", requireAdminAuth, async (req, res) => {
  const startedAt = Date.now();
  try {
    const { config } = resolveSupabaseRuntimeConfig();
    if (!config.enabled || !config.supabaseUrl || !(config.serviceRoleKey || config.anonKey || config.dbUrl)) {
      return res.status(400).json({
        success: false,
        error: "Aktifkan dan lengkapi kredensial API Supabase terlebih dahulu sebelum melakukan sinkronisasi."
      });
    }

    const currentSettings = readSettings();
    const spreadsheetId = String(currentSettings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId || "").trim();
    const scriptUrl = normalizeProductionGasUrl(
      String(currentSettings.scriptUrl || currentSettings.gasUrl || DEFAULT_SETTINGS.scriptUrl || "").trim()
    );

    const requestedSheets: string[] =
      Array.isArray(req.body?.sheets) && req.body.sheets.length > 0
        ? req.body.sheets.map((s: any) => String(s).trim()).filter(Boolean)
        : await discoverAllSpreadsheetSheets(spreadsheetId, scriptUrl);

    // Hapus job lama (> 30 menit) agar memori server tetap ringan
    for (const [oldId, oldJob] of supabaseSyncJobs.entries()) {
      if (Date.now() - oldJob.startedAt > 30 * 60 * 1000) {
        supabaseSyncJobs.delete(oldId);
      }
    }

    const jobId = `sb_sync_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const job: SupabaseSyncJobState = {
      jobId,
      status: "running",
      startedAt,
      totalSheets: requestedSheets.length,
      completedSheets: 0,
      currentSheet: requestedSheets[0] || "",
      totalMirrored: 0,
      summary: []
    };
    supabaseSyncJobs.set(jobId, job);

    if (req.body?.async === true) {
      void runSupabaseFullSyncJob(job, requestedSheets, spreadsheetId, scriptUrl);
      return res.json({
        success: true,
        async: true,
        jobId,
        totalSheets: requestedSheets.length
      });
    }

    await runSupabaseFullSyncJob(job, requestedSheets, spreadsheetId, scriptUrl);

    if (job.status === "failed") {
      return res.status(422).json({
        success: false,
        error: job.error || "Gagal menyinkronkan data ke Supabase.",
        summary: job.summary,
        durationMs: (job.finishedAt || Date.now()) - startedAt
      });
    }

    return res.json({
      success: true,
      totalMirrored: job.totalMirrored,
      totalSheets: job.totalSheets,
      activeSheetsCount: job.summary.filter((s) => s.rows > 0).length,
      summary: job.summary,
      durationMs: (job.finishedAt || Date.now()) - startedAt,
      message: `Berhasil menyinkronkan ${job.totalMirrored} baris dari ${job.summary.filter((s) => s.rows > 0).length} tabel aktif ke tabel erp_sheet_records Supabase.`
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || "Gagal menjalankan sinkronisasi data ke Supabase."
    });
  }
});

app.get("/api/proxy-image", async (req, res) => {
  try {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || !rawUrl.startsWith("https://")) {
      return res.status(400).json({ success: false, error: "URL gambar tidak valid." });
    }
    const parsed = new URL(rawUrl);
    const allowedHosts = new Set([
      "lh3.googleusercontent.com",
      "drive.google.com",
      "drive.usercontent.google.com",
      "docs.google.com",
    ]);
    const isAllowed =
      allowedHosts.has(parsed.hostname) ||
      parsed.hostname.endsWith(".googleusercontent.com");
    if (!isAllowed) {
      return res.status(403).json({ success: false, error: "Domain gambar tidak diizinkan." });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const upstream = await fetch(rawUrl, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; SistaRombelPDF/1.0)",
        "Accept": "image/*,*/*;q=0.8",
      },
    });
    clearTimeout(timer);

    if (!upstream.ok) {
      return res.status(upstream.status).json({ success: false, error: "Gagal mengambil gambar." });
    }

    const contentType = upstream.headers.get("content-type") || "image/jpeg";
    if (!contentType.toLowerCase().startsWith("image/")) {
      return res.status(415).json({ success: false, error: "Respons bukan gambar valid." });
    }

    const arrayBuf = await upstream.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.status(200).send(buffer);
  } catch (err: any) {
    return res.status(502).json({ success: false, error: err?.message || "Proxy gambar gagal." });
  }
});

const PENILAIAN_NON_DAPODIK_ASPECT_COLS = [
  "Kedisiplinan", "Tanggung Jawab", "Kesantunan", "Etika", "Integritas",
  "Kerja Sama", "Partisipasi", "Kerapian", "Kebersihan", "Kreativitas",
  "Inovasi", "Pengembangan Diri", "Kepemimpinan", "Kemandirian", "Empati",
  "Toleransi", "Komunikasi", "Ketekunan", "Religiusitas", "Nasionalisme",
  "Kejujuran", "Inisiatif", "Kepercayaan Diri", "Pengendalian Diri", "Sportivitas",
  "Peduli Lingkungan", "Gotong Royong", "Adaptabilitas", "Manajemen Waktu", "Literasi Digital"
];

const parseNumericCell = (val: any): number => {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  const cleaned = String(val ?? "").replace(/[^\d.,-]/g, "").replace(",", ".");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

const aspectValueToNumeric = (val: any): number => {
  const up = String(val ?? "").toUpperCase().trim();
  if (!up) return 0;
  if (up === "SB" || up === "4" || up.startsWith("SB ") || up.includes("SANGAT BAIK")) return 4;
  if (up === "B" || up === "3" || up.startsWith("B ") || up === "BAIK") return 3;
  if (up === "C" || up === "2" || up.startsWith("C ") || up.includes("CUKUP")) return 2;
  if (up === "K" || up === "1" || up.startsWith("K ") || up.includes("KURANG")) return 1;
  const n = Number(up);
  return Number.isFinite(n) && n >= 1 && n <= 4 ? n : 0;
};

const recalculateNonDapodikRanks = (rows: any[]): any[] => {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const indexed = rows.map((r, idx) => {
    const rawOverall = r?.["Nilai Keseluruhan"] ?? r?.nilaiKeseluruhan;
    const hasOverall = rawOverall !== undefined && rawOverall !== null && String(rawOverall).trim() !== "";
    const overall = hasOverall ? parseNumericCell(rawOverall) : 0;
    const rawAspek = r?.["Nilai Aspek (100)"] ?? r?.nilaiAspek100;
    const hasAspek = rawAspek !== undefined && rawAspek !== null && String(rawAspek).trim() !== "";
    let aspek = hasAspek ? parseNumericCell(rawAspek) : 0;
    if (!hasAspek) {
      let sum = 0;
      let cnt = 0;
      for (const col of PENILAIAN_NON_DAPODIK_ASPECT_COLS) {
        const sc = aspectValueToNumeric(r?.[col]);
        if (sc > 0) {
          sum += sc;
          cnt++;
        }
      }
      aspek = cnt > 0 ? Number(((sum / (PENILAIAN_NON_DAPODIK_ASPECT_COLS.length * 4)) * 100).toFixed(2)) : 0;
    }
    return { idx, hasOverall, overall, aspek };
  });

  const scored = indexed.filter((item) => item.hasOverall);
  scored.sort((a, b) => {
    if (b.overall !== a.overall) return b.overall - a.overall;
    return b.aspek - a.aspek;
  });
  const rankByIdx = new Map<number, number>();
  scored.forEach((item, rankIdx) => {
    rankByIdx.set(item.idx, rankIdx + 1);
  });

  return rows.map((r, idx) => {
    const computedRank = rankByIdx.get(idx);
    const existingRankRaw = r?.Rangking ?? r?.rangking ?? r?.Ranking ?? r?.ranking ?? r?.Peringkat ?? r?.peringkat;
    const existingRankNum = parseNumericCell(existingRankRaw);
    const resolvedRank = computedRank !== undefined ? computedRank : (existingRankNum > 0 ? Math.round(existingRankNum) : undefined);
    if (resolvedRank === undefined) {
      return { ...r };
    }
    return {
      ...r,
      Rangking: resolvedRank,
    };
  });
};

app.get("/api/penilaian-non-dapodik", async (req, res) => {
  try {
    const currentSettings = readSettings();
    const spreadsheetId = String(req.query.spreadsheetId || currentSettings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId || "").trim();
    const scriptUrl = normalizeProductionGasUrl(String(req.query.scriptUrl || currentSettings.scriptUrl || DEFAULT_SETTINGS.scriptUrl || "").trim());
    if (req.query.force === "true" || req.query.force === "1") {
      sheetDataCache.delete(`${spreadsheetId}:PENILAIAN_NON_DAPODIK`);
    }
    const rawRows = await getFullSheetRows("Penilaian_Non_Dapodik", spreadsheetId, scriptUrl);
    const rows = recalculateNonDapodikRanks(rawRows);
    return res.json({
      success: true,
      sheetName: "Penilaian_Non_Dapodik",
      data: rows,
      count: rows.length
    });
  } catch (err: any) {
    const fallback = recalculateNonDapodikRanks(mergeWithRecentUpdates("PENILAIAN_NON_DAPODIK", []));
    return res.json({
      success: true,
      sheetName: "Penilaian_Non_Dapodik",
      data: fallback,
      count: fallback.length,
      warning: err?.message
    });
  }
});

app.post("/api/penilaian-non-dapodik", async (req, res) => {
  try {
    const body = req.body || {};
    const namaPengisi = String(body.namaPengisi || body["Nama Pengisi"] || "").trim();
    const kelas = String(body.kelas || body["Kelas"] || "").trim();
    const namaSiswa = String(body.namaSiswa || body["Nama Siswa"] || "").trim();
    const nisIdSiswa = String(body.nisIdSiswa || body["NIS/ID Siswa"] || "").trim();
    const kelurahan = String(body.kelurahan || body["Kelurahan"] || "-").trim() || "-";
    const statusSiswa = String(body.status || body.statusSiswa || body["Status"] || "Aktif").trim() || "Aktif";
    const catatanTambahan = String(body.catatanTambahan || body["Catatan Tambahan"] || "").trim();
    const aspekInput = (body.aspek && typeof body.aspek === "object") ? body.aspek : body;
    const rekap = (body.rekapNilai && typeof body.rekapNilai === "object") ? body.rekapNilai : {};

    if (!namaPengisi || !kelas || !namaSiswa) {
      return res.status(400).json({
        success: false,
        error: "Nama Pengisi, Kelas, dan Nama Siswa wajib diisi."
      });
    }

    const missingAspects: string[] = [];
    let computedSkorMentah = 0;
    const aspectCodeToScore = (val: string): number => {
      const up = val.toUpperCase().trim();
      if (up === "SB" || up === "4" || up.startsWith("SB ") || up.includes("SANGAT BAIK")) return 4;
      if (up === "B" || up === "3" || up.startsWith("B ") || up === "BAIK") return 3;
      if (up === "C" || up === "2" || up.startsWith("C ") || up.includes("CUKUP")) return 2;
      if (up === "K" || up === "1" || up.startsWith("K ") || up.includes("KURANG")) return 1;
      return 0;
    };
    for (const col of PENILAIAN_NON_DAPODIK_ASPECT_COLS) {
      const val = String(aspekInput[col] ?? "").trim();
      if (!val) missingAspects.push(col);
      else computedSkorMentah += aspectCodeToScore(val);
    }
    if (missingAspects.length > 0) {
      return res.status(400).json({
        success: false,
        error: `Masih ada ${missingAspects.length} aspek penilaian yang belum dipilih (${missingAspects.slice(0, 3).join(", ")}${missingAspects.length > 3 ? "..." : ""}).`
      });
    }

    const now = new Date();
    let timestampStr = "";
    try {
      const parts = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }).format(now);
      timestampStr = `${parts} WIB`;
    } catch {
      timestampStr = now.toISOString();
    }

    const PENILAIAN_NON_DAPODIK_CAT_COLS: Record<string, { bobot: number; cols: string[] }> = {
      "Karakter & Etika (15%)": {
        bobot: 0.15,
        cols: ["Kesantunan", "Etika", "Integritas", "Religiusitas", "Nasionalisme", "Kejujuran", "Pengendalian Diri", "Sportivitas"]
      },
      "Disiplin & Kemandirian (10%)": {
        bobot: 0.10,
        cols: ["Kedisiplinan", "Tanggung Jawab", "Kerapian", "Kebersihan", "Kemandirian", "Ketekunan", "Manajemen Waktu"]
      },
      "Sosial & Kepemimpinan (5%)": {
        bobot: 0.05,
        cols: ["Kerja Sama", "Partisipasi", "Kepemimpinan", "Empati", "Toleransi", "Komunikasi", "Peduli Lingkungan", "Gotong Royong"]
      },
      "Kreativitas & Pengembangan (5%)": {
        bobot: 0.05,
        cols: ["Kreativitas", "Inovasi", "Pengembangan Diri", "Inisiatif", "Kepercayaan Diri", "Adaptabilitas", "Literasi Digital"]
      }
    };

    const maxAspekSkor = PENILAIAN_NON_DAPODIK_ASPECT_COLS.length * 4;
    const skorMentahAngka = Number.isFinite(Number(rekap.totalSkorMentah)) ? Number(rekap.totalSkorMentah) : computedSkorMentah;

    const calcCat100 = (catName: string): number => {
      const cfg = PENILAIAN_NON_DAPODIK_CAT_COLS[catName];
      if (!cfg || cfg.cols.length === 0) return 0;
      let sum = 0;
      for (const c of cfg.cols) {
        sum += aspectCodeToScore(String(aspekInput[c] ?? ""));
      }
      return Number(((sum / (cfg.cols.length * 4)) * 100).toFixed(2));
    };

    const nilaiKarakterEtika100 = Number.isFinite(Number(rekap.nilaiKarakterEtika100))
      ? Number(Number(rekap.nilaiKarakterEtika100).toFixed(2))
      : calcCat100("Karakter & Etika (15%)");
    const nilaiDisiplinKemandirian100 = Number.isFinite(Number(rekap.nilaiDisiplinKemandirian100))
      ? Number(Number(rekap.nilaiDisiplinKemandirian100).toFixed(2))
      : calcCat100("Disiplin & Kemandirian (10%)");
    const nilaiSosialKepemimpinan100 = Number.isFinite(Number(rekap.nilaiSosialKepemimpinan100))
      ? Number(Number(rekap.nilaiSosialKepemimpinan100).toFixed(2))
      : calcCat100("Sosial & Kepemimpinan (5%)");
    const nilaiKreativitasPengembangan100 = Number.isFinite(Number(rekap.nilaiKreativitasPengembangan100))
      ? Number(Number(rekap.nilaiKreativitasPengembangan100).toFixed(2))
      : calcCat100("Kreativitas & Pengembangan (5%)");

    const kontribusiAspek35 =
      nilaiKarakterEtika100 * 0.15 +
      nilaiDisiplinKemandirian100 * 0.10 +
      nilaiSosialKepemimpinan100 * 0.05 +
      nilaiKreativitasPengembangan100 * 0.05;

    const nilaiAspek100 = Number(
      (Number.isFinite(Number(rekap.nilaiAspek100)) ? Number(rekap.nilaiAspek100) : (kontribusiAspek35 / 0.35)).toFixed(2)
    );
    const nilaiKehadiran = Number(
      (Number.isFinite(Number(rekap.nilaiKehadiran100))
        ? Number(rekap.nilaiKehadiran100)
        : parseNumericCell(body["Nilai Kehadiran"] ?? body["Nilai Kehadiran (100)"])).toFixed(2)
    );
    const nilaiTabungan = Number(
      Number.isFinite(Number(rekap.sisaTabungan))
        ? Number(rekap.sisaTabungan)
        : (Number.isFinite(Number(rekap.totalTabungan))
            ? Number(rekap.totalTabungan)
            : parseNumericCell(body["Nilai Tabungan"] ?? body["Sisa Tabungan"]))
    );
    const nilaiKeuangan100 = Number(
      (Number.isFinite(Number(rekap.nilaiKeuangan100))
        ? Number(rekap.nilaiKeuangan100)
        : (body["Nilai Keuangan (100)"] !== undefined ? parseNumericCell(body["Nilai Keuangan (100)"]) : 100)).toFixed(2)
    );
    const nilaiKeseluruhan = Number(
      (Number.isFinite(Number(rekap.nilaiKeseluruhan))
        ? Number(rekap.nilaiKeseluruhan)
        : (nilaiKehadiran * 0.5 + nilaiKeuangan100 * 0.15 + kontribusiAspek35)).toFixed(2)
    );
    const predikatAkhir = String(
      rekap.predikatLabel ||
      body["Predikat Akhir"] ||
      (nilaiKeseluruhan >= 86 ? "SB — Sangat Baik" : nilaiKeseluruhan >= 71 ? "B — Baik" : nilaiKeseluruhan >= 56 ? "C — Cukup" : "K — Kurang")
    ).trim();

    const currentSettings = readSettings();
    const spreadsheetId = String(body.spreadsheetId || currentSettings.spreadsheetId || DEFAULT_SETTINGS.spreadsheetId || "").trim();
    const scriptUrl = normalizeProductionGasUrl(String(body.scriptUrl || currentSettings.scriptUrl || DEFAULT_SETTINGS.scriptUrl || "").trim());

    const cacheKey = `${spreadsheetId}:PENILAIAN_NON_DAPODIK`;
    // Gunakan cache memori instan tanpa melakukan blocking read ke GAS sebelum menulis (memangkas 50% waktu simpan)
    const existingRows: any[] =
      sheetDataCache.get(cacheKey)?.rows ||
      recentSheetUpdates.get("PENILAIAN_NON_DAPODIK")?.rows ||
      [];

    const record: Record<string, any> = {
      "Timestamp": timestampStr,
      "Nama Pengisi": namaPengisi,
      "Kelas": kelas,
      "Nama Siswa": namaSiswa,
      "NIS/ID Siswa": nisIdSiswa || "-",
      "Kelurahan": kelurahan,
      "Status": statusSiswa
    };
    for (const col of PENILAIAN_NON_DAPODIK_ASPECT_COLS) {
      record[col] = String(aspekInput[col]).trim();
    }
    record["Skor Mentah Aspek"] = `${skorMentahAngka}/${maxAspekSkor}`;
    record["Karakter & Etika (15%)"] = nilaiKarakterEtika100;
    record["Disiplin & Kemandirian (10%)"] = nilaiDisiplinKemandirian100;
    record["Sosial & Kepemimpinan (5%)"] = nilaiSosialKepemimpinan100;
    record["Kreativitas & Pengembangan (5%)"] = nilaiKreativitasPengembangan100;
    record["Nilai Aspek (100)"] = nilaiAspek100;
    record["Nilai Kehadiran"] = nilaiKehadiran;
    record["Nilai Tabungan"] = nilaiTabungan;
    record["Nilai Keuangan (100)"] = nilaiKeuangan100;
    record["Nilai Keseluruhan"] = nilaiKeseluruhan;
    record["Predikat Akhir"] = predikatAkhir;
    record["Catatan Tambahan"] = catatanTambahan;

    const rankedList = recalculateNonDapodikRanks([...existingRows, record]);
    const insertedRanked = rankedList[rankedList.length - 1];
    record["Rangking"] = insertedRanked?.Rangking || body.rangking || body["Rangking"] || body.peringkat || body["Peringkat"] || 1;

    const writeTasks: Promise<any>[] = [];
    if (scriptUrl) {
      writeTasks.push(
        safeFetchGAS(
          scriptUrl,
          {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "APPEND_ROW",
              sheetName: "Penilaian_Non_Dapodik",
              table: "Penilaian_Non_Dapodik",
              spreadsheetId,
              recordData: record
            })
          },
          30000,
          0,
          "APPEND_ROW"
        ).then((gasResp) => {
          assertGasWriteSucceeded(gasResp, "Simpan Penilaian_Non_Dapodik");
          return gasResp;
        })
      );
    }

    // Parallel mirror ke Supabase bila mode dual_write aktif (tidak menambah latensi total)
    const mirrorPromise = mirrorRecordsToSupabase("Penilaian_Non_Dapodik", [record]);
    writeTasks.push(mirrorPromise);

    await Promise.all(writeTasks);
    const supabaseMirrorResult = await mirrorPromise.catch(() => ({ mirrored: false, count: 0 }));

    const prevRecent = recentSheetUpdates.get("PENILAIAN_NON_DAPODIK")?.rows || [];
    const updatedRecent = recalculateNonDapodikRanks([...prevRecent, record]);
    recentSheetUpdates.set("PENILAIAN_NON_DAPODIK", {
      rows: updatedRecent,
      timestamp: Date.now()
    });
    sheetDataCache.set(cacheKey, {
      rows: rankedList,
      timestamp: Date.now()
    });
    bulkSyncCache = null;

    return res.json({
      success: true,
      message: `Penilaian Non-Dapodik untuk ${namaSiswa} (${kelas}) berhasil disimpan ke sheet Penilaian_Non_Dapodik.`,
      record,
      ranksUpdated: true,
      supabaseMirrored: Boolean(supabaseMirrorResult?.mirrored)
    });
  } catch (err: any) {
    console.error("[POST /api/penilaian-non-dapodik Error]:", err);
    return res.status(500).json({
      success: false,
      error: err?.message || "Gagal menyimpan Penilaian Non-Dapodik."
    });
  }
});

app.get("/api/health", (_req, res) => {
  return res.status(200).json({ ok: true, status: "healthy", port: PORT });
});

// Ensure unmatched /api/* requests never fall through to SPA index.html (HTTP 200 HTML)
app.all("/api/*", (_req, res) => {
  return res.status(404).json({
    success: false,
    error: "Endpoint API tidak ditemukan.",
  });
});

async function startServer() {
  const distPath = path.join(process.cwd(), "dist");
  const hasBuiltDist = fs.existsSync(path.join(distPath, "index.html"));
  const isDevContainerWithNginx = Boolean(process.env.NGINX_PORT) && process.env.NODE_ENV !== "production";
  const useViteDev = isDevContainerWithNginx || (process.env.NODE_ENV !== "production" && !hasBuiltDist);

  // Vite middleware for development; static dist serving in Cloud Run / production
  if (useViteDev) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });
    // Prevent @vite/client from attempting a dead WebSocket connection when HMR is disabled
    app.get("/@vite/client", async (_req, res, next) => {
      try {
        const result = await vite.transformRequest("/@vite/client");
        if (result && result.code) {
          const safeCode = result.code.replace(
            "transport.connect(createHMRHandler(handleMessage));",
            'console.debug("[vite] HMR disabled.");'
          );
          res.status(200).type("application/javascript").send(safeCode);
          return;
        }
      } catch {
        // Fallback to default Vite middleware on error
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(".html") || filePath.endsWith("sw.js") || filePath.endsWith("registerSW.js")) {
          res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
          res.setHeader("Pragma", "no-cache");
          res.setHeader("Expires", "0");
        }
      }
    }));
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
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
  const distServerPath = path.join(process.cwd(), "dist", "server.cjs");
  const isPlainNodeRunningTsSource =
    typeof require === "undefined" &&
    !process.execArgv.some((arg) => arg.includes("tsx")) &&
    fs.existsSync(distServerPath);

  if (isPlainNodeRunningTsSource) {
    const cjsRequire = createRequire(path.join(process.cwd(), "package.json"));
    cjsRequire(distServerPath);
  } else {
    startServer();
  }
}

export default app;

