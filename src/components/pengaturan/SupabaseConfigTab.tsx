import React, { useState, useEffect, useCallback } from 'react';
import {
  Database,
  ShieldCheck,
  Key,
  Lock,
  Eye,
  EyeOff,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Zap,
  Save,
  Trash2,
  Copy,
  Check,
  Server,
  Code2,
  Unlock,
  BookOpen,
  ChevronDown,
  ChevronUp,
  UploadCloud,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useActiveRole } from '../../lib/permissions';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { AuthService } from '../../services/authService';
import {
  getAdminBearerToken,
  requestAdminToken,
  clearAdminBearerToken,
} from '../../lib/adminSession';

interface MaskedSupabaseConfig {
  enabled: boolean;
  supabaseUrl: string;
  syncMode: 'standby' | 'dual_write' | 'read_only';
  schemaName: string;
  source: 'env' | 'runtime' | 'mixed' | 'none';
  hasRuntimeOverride: boolean;
  hasAnonKey: boolean;
  anonKeyPreview: string | null;
  hasServiceRoleKey: boolean;
  serviceRoleKeyPreview: string | null;
  hasDbUrl: boolean;
  dbUrlPreview: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  lastTestResult: SupabaseTestResult | null;
}

interface SupabaseTestResult {
  ok: boolean;
  testedAt: string;
  latencyMs: number;
  restOk: boolean;
  restStatus: number;
  restMessage: string;
  pgOk: boolean;
  pgTested: boolean;
  pgMessage: string;
  dbName: string | null;
  pgVersion: string | null;
  mirrorTableReady: boolean;
}

const SUPABASE_SQL_SETUP = `-- Jalankan di Supabase Dashboard -> SQL Editor
CREATE TABLE IF NOT EXISTS public.erp_sheet_records (
  sheet_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (sheet_name, record_id)
);

CREATE INDEX IF NOT EXISTS idx_erp_sheet_name
  ON public.erp_sheet_records (sheet_name);

-- Aktifkan Row Level Security (RLS) agar data hanya diakses melalui server backend
ALTER TABLE public.erp_sheet_records ENABLE ROW LEVEL SECURITY;`;

const ADMIN_ROLE_IDS = new Set(['RL-001', 'RL-002', 'RL-003', 'RL-004']);

export default function SupabaseConfigTab() {
  const { role } = useActiveRole();
  const { settings } = useStore();

  const isAdminRole =
    role.level <= 2 ||
    ADMIN_ROLE_IDS.has(role.id) ||
    Boolean(role.generalActions?.canManageSettings);

  const resolvePreferredAdminUsername = useCallback((): string => {
    try {
      const rawAuth =
        sessionStorage.getItem('authenticated_user') ||
        localStorage.getItem('authenticated_user');
      if (rawAuth) {
        const parsed = JSON.parse(rawAuth);
        const roleId = String(parsed?.roleId || parsed?.RoleID || '').toUpperCase();
        const roleName = String(parsed?.role || parsed?.Role || '').toUpperCase();
        if (
          ADMIN_ROLE_IDS.has(roleId) ||
          ['SUPERADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'DEVELOPER'].includes(roleName)
        ) {
          const uname = String(parsed?.username || parsed?.Username || '').trim();
          if (uname) return uname;
        }
      }
    } catch {}

    try {
      const pool = AuthService.getLoadedUsers();
      const usersList = pool.length > 0 ? pool : (db.get<any>('users') || []);
      const sheetAdmin = usersList.find((u: any) => {
        const rId = String(u?.roleId || u?.RoleID || '').toUpperCase();
        const rName = String(u?.role || u?.Role || '').toUpperCase();
        const uName = String(u?.username || u?.Username || '').toLowerCase();
        return rId === 'RL-001' || rName === 'SUPERADMIN' || uName === 'superadmin';
      });
      const sheetUname = String(sheetAdmin?.username || sheetAdmin?.Username || '').trim();
      if (sheetUname) return sheetUname;
    } catch {}

    return settings?.adminUsername || 'superadmin';
  }, [settings?.adminUsername]);

  const [hasToken, setHasToken] = useState(() => Boolean(getAdminBearerToken()));
  const [unlockUsername, setUnlockUsername] = useState(() => resolvePreferredAdminUsername());
  const [unlockPassword, setUnlockPassword] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  const [config, setConfig] = useState<MaskedSupabaseConfig | null>(null);
  const [isLoadingConfig, setIsLoadingConfig] = useState(false);

  // Form states (secrets never pre-filled raw from server)
  const [enabled, setEnabled] = useState(false);
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [serviceRoleKey, setServiceRoleKey] = useState('');
  const [dbUrl, setDbUrl] = useState('');
  const [syncMode, setSyncMode] = useState<'standby' | 'dual_write' | 'read_only'>('standby');
  const [schemaName, setSchemaName] = useState('public');

  const [showAnon, setShowAnon] = useState(false);
  const [showServiceKey, setShowServiceKey] = useState(false);
  const [showDbUrl, setShowDbUrl] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [syncProgress, setSyncProgress] = useState<{
    completedSheets: number;
    totalSheets: number;
    currentSheet: string;
    totalMirrored: number;
  } | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [testResult, setTestResult] = useState<SupabaseTestResult | null>(null);
  const [showSqlGuide, setShowSqlGuide] = useState(false);
  const [showStepGuide, setShowStepGuide] = useState(true);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  useEffect(() => {
    setUnlockUsername(resolvePreferredAdminUsername());
    if (!hasToken) {
      AuthService.fetchUsersFromSpreadsheet(settings?.spreadsheetId)
        .then(() => {
          setUnlockUsername(resolvePreferredAdminUsername());
        })
        .catch(() => {});
    }
  }, [hasToken, settings?.spreadsheetId, resolvePreferredAdminUsername]);

  const loadConfig = useCallback(async () => {
    const token = getAdminBearerToken();
    if (!token) {
      setHasToken(false);
      return;
    }
    setIsLoadingConfig(true);
    try {
      const res = await fetch('/api/supabase/config', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        clearAdminBearerToken();
        setHasToken(false);
        return;
      }
      const data = await res.json();
      if (res.ok && data?.success && data.config) {
        const cfg: MaskedSupabaseConfig = data.config;
        setConfig(cfg);
        setEnabled(Boolean(cfg.enabled));
        setSupabaseUrl(cfg.supabaseUrl || '');
        setSyncMode(cfg.syncMode || 'standby');
        setSchemaName(cfg.schemaName || 'public');
        if (cfg.lastTestResult) {
          setTestResult(cfg.lastTestResult);
        }
      }
    } catch (err) {
      console.warn('Gagal memuat konfigurasi Supabase:', err);
    } finally {
      setIsLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    if (isAdminRole && hasToken) {
      loadConfig();
    }
  }, [isAdminRole, hasToken, loadConfig]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError('');
    if (!unlockPassword.trim()) {
      setUnlockError('Masukkan password Administrator untuk membuka panel konfigurasi.');
      return;
    }
    setIsUnlocking(true);
    try {
      const res = await requestAdminToken(unlockUsername.trim(), unlockPassword);
      if (res.success) {
        setUnlockPassword('');
        setHasToken(true);
      } else {
        setUnlockError(res.error || 'Password Administrator tidak sesuai.');
      }
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = getAdminBearerToken();
    if (!token) {
      setHasToken(false);
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('/api/supabase/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          enabled,
          supabaseUrl: supabaseUrl.trim(),
          anonKey: anonKey.trim() || undefined,
          serviceRoleKey: serviceRoleKey.trim() || undefined,
          dbUrl: dbUrl.trim() || undefined,
          syncMode,
          schemaName: schemaName.trim() || 'public',
        }),
      });
      if (res.status === 401) {
        clearAdminBearerToken();
        setHasToken(false);
        return;
      }
      const data = await res.json();
      if (!res.ok || !data?.success) {
        Swal.fire({
          icon: 'error',
          title: 'Gagal Menyimpan Konfigurasi',
          text: data?.error || 'Periksa kembali URL dan format kunci API Supabase.',
          confirmButtonColor: '#4f46e5',
        });
        return;
      }

      setConfig(data.config);
      setAnonKey('');
      setServiceRoleKey('');
      setDbUrl('');
      Swal.fire({
        icon: 'success',
        title: 'Konfigurasi Supabase Tersimpan',
        text: 'Kredensial API Supabase aktif di memori server dengan aman. Untuk permanen saat redeploy, salin juga ke Environment Variables.',
        confirmButtonColor: '#10b981',
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Koneksi Server Gagal',
        text: err?.message || 'Tidak dapat menghubungi backend server.',
        confirmButtonColor: '#4f46e5',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    const token = getAdminBearerToken();
    if (!token) {
      setHasToken(false);
      return;
    }

    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/supabase/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          supabaseUrl: supabaseUrl.trim() || undefined,
          anonKey: anonKey.trim() || undefined,
          serviceRoleKey: serviceRoleKey.trim() || undefined,
          dbUrl: dbUrl.trim() || undefined,
          schemaName: schemaName.trim() || 'public',
        }),
      });
      if (res.status === 401) {
        clearAdminBearerToken();
        setHasToken(false);
        return;
      }
      const data = await res.json();
      if (data?.result) {
        setTestResult(data.result);
      } else if (!res.ok) {
        Swal.fire({
          icon: 'warning',
          title: 'Uji Koneksi Belum Berhasil',
          text: data?.error || 'Pastikan URL dan kunci API Supabase sudah diisi dengan benar.',
          confirmButtonColor: '#4f46e5',
        });
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menguji Koneksi',
        text: err?.message || 'Terjadi kesalahan saat menguji koneksi Supabase.',
        confirmButtonColor: '#4f46e5',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleResetRuntime = async () => {
    const confirm = await Swal.fire({
      icon: 'warning',
      title: 'Reset Override Konfigurasi Supabase?',
      text: 'Konfigurasi runtime yang dimasukkan lewat UI akan dihapus dan dikembalikan ke Environment Variables server.',
      showCancelButton: true,
      confirmButtonText: 'Ya, Reset',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#e11d48',
    });
    if (!confirm.isConfirmed) return;

    const token = getAdminBearerToken();
    if (!token) {
      setHasToken(false);
      return;
    }
    setIsResetting(true);
    try {
      const res = await fetch('/api/supabase/config', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data?.success) {
        setConfig(data.config);
        setEnabled(Boolean(data.config?.enabled));
        setSupabaseUrl(data.config?.supabaseUrl || '');
        setAnonKey('');
        setServiceRoleKey('');
        setDbUrl('');
        setTestResult(null);
        Swal.fire({
          icon: 'success',
          title: 'Konfigurasi Direset',
          text: 'Override runtime Supabase telah dihapus.',
          confirmButtonColor: '#10b981',
        });
      }
    } finally {
      setIsResetting(false);
    }
  };

  const handleSyncNow = async () => {
    const token = getAdminBearerToken();
    if (!token) {
      setHasToken(false);
      return;
    }
    setIsSyncingNow(true);
    setSyncProgress(null);
    try {
      const res = await fetch('/api/supabase/sync-now', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ async: true }),
      });
      if (res.status === 401) {
        clearAdminBearerToken();
        setHasToken(false);
        return;
      }
      let finalData = await res.json();
      if (!res.ok || !finalData?.success) {
        Swal.fire({
          icon: 'warning',
          title: 'Sinkronisasi Supabase Belum Berhasil',
          text:
            finalData?.error ||
            'Pastikan konfigurasi Supabase sudah disimpan, aktif, dan tabel erp_sheet_records telah dibuat melalui SQL Setup.',
          confirmButtonColor: '#4f46e5',
        });
        return;
      }

      if (finalData?.async && finalData?.jobId) {
        const jobId = String(finalData.jobId);
        setSyncProgress({
          completedSheets: 0,
          totalSheets: Number(finalData.totalSheets || 0),
          currentSheet: 'Memulai pemindaian seluruh sheet...',
          totalMirrored: 0,
        });

        while (true) {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          const activeToken = getAdminBearerToken();
          if (!activeToken) {
            setHasToken(false);
            return;
          }
          const pollRes = await fetch(`/api/supabase/sync-status/${encodeURIComponent(jobId)}`, {
            headers: { Authorization: `Bearer ${activeToken}` },
          });
          if (pollRes.status === 401) {
            clearAdminBearerToken();
            setHasToken(false);
            return;
          }
          const pollData = await pollRes.json();
          setSyncProgress({
            completedSheets: Number(pollData.completedSheets || 0),
            totalSheets: Number(pollData.totalSheets || finalData.totalSheets || 0),
            currentSheet: String(pollData.currentSheet || ''),
            totalMirrored: Number(pollData.totalMirrored || 0),
          });
          if (pollData.status === 'completed' || pollData.status === 'failed') {
            finalData = pollData;
            break;
          }
        }

        if (finalData.status === 'failed' || !finalData.success) {
          Swal.fire({
            icon: 'warning',
            title: 'Sinkronisasi Supabase Belum Berhasil',
            text:
              finalData?.error ||
              'Pastikan tabel erp_sheet_records telah dibuat melalui SQL Setup.',
            confirmButtonColor: '#4f46e5',
          });
          return;
        }
      }

      const activeSheets = Array.isArray(finalData.summary)
        ? finalData.summary.filter((s: any) => s.rows > 0)
        : [];
      const detailLines = activeSheets
        .map((s: any) => `• ${s.sheet}: ${Number(s.rows || 0).toLocaleString('id-ID')} baris`)
        .join('<br/>');
      Swal.fire({
        icon: 'success',
        title: 'Sinkronisasi ke Supabase Selesai!',
        html: `<div class="text-xs text-slate-600 space-y-2 text-left">
          <p>${finalData.message || `Total ${Number(finalData.totalMirrored || 0).toLocaleString('id-ID')} baris berhasil disinkronkan dari ${activeSheets.length} tabel aktif.`}</p>
          ${detailLines ? `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 font-mono text-[11px] max-h-72 overflow-y-auto leading-relaxed">${detailLines}</div>` : ''}
          <p class="text-[11px] text-slate-400">Waktu proses: ${finalData.durationMs || 0} ms • Total dipindai: ${finalData.totalSheets || activeSheets.length} sheet</p>
        </div>`,
        confirmButtonColor: '#059669',
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyinkronkan',
        text: err?.message || 'Tidak dapat terhubung ke server.',
        confirmButtonColor: '#4f46e5',
      });
    } finally {
      setIsSyncingNow(false);
      setSyncProgress(null);
    }
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(SUPABASE_SQL_SETUP);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2500);
  };

  const handleCopyEnvTemplate = () => {
    const template = [
      `SUPABASE_URL=${supabaseUrl.trim() || 'https://<project-ref>.supabase.co'}`,
      `SUPABASE_ANON_KEY=`,
      `SUPABASE_SERVICE_ROLE_KEY=`,
      `SUPABASE_DB_URL=postgresql://postgres.<project-ref>:<PASSWORD>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true`,
    ].join('\n');
    navigator.clipboard.writeText(template);
    setCopiedEnv(true);
    setTimeout(() => setCopiedEnv(false), 2500);
  };

  if (!isAdminRole) {
    return (
      <div className="max-w-2xl mx-auto bg-white p-8 rounded-3xl border border-rose-200 shadow-sm text-center space-y-3">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200">
          <Lock size={26} />
        </div>
        <h3 className="text-lg font-black text-slate-900">Akses Khusus Administrator</h3>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          Role aktif Anda (<strong>{role.namaRole}</strong>) tidak memiliki izin untuk mengelola konfigurasi API database Supabase.
        </p>
      </div>
    );
  }

  if (!hasToken) {
    return (
      <div className="max-w-lg mx-auto bg-white p-6 sm:p-8 rounded-3xl border border-indigo-100 shadow-lg space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shrink-0">
            <ShieldCheck size={24} />
          </div>
          <div>
            <h3 className="text-lg font-black text-slate-900">Verifikasi Keamanan Admin</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Konfigurasi koneksi API & database Supabase dilindungi verifikasi server.
            </p>
          </div>
        </div>

        <form onSubmit={handleUnlock} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5">Username Admin (Sesuai Sheet USERS)</label>
            <input
              type="text"
              value={unlockUsername}
              onChange={(e) => setUnlockUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              placeholder="superadmin"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Gunakan Username &amp; Password akun Admin/Superadmin resmi di Sheet <code>USERS</code>.
            </p>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5">Password Administrator</label>
            <input
              type="password"
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              placeholder="Masukkan password sesuai Sheet USERS..."
              autoFocus
            />
          </div>

          {unlockError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{unlockError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isUnlocking}
            className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-black text-xs sm:text-sm rounded-2xl shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
          >
            {isUnlocking ? <RefreshCw size={16} className="animate-spin" /> : <Unlock size={16} />}
            <span>{isUnlocking ? 'Memverifikasi...' : 'Buka Panel Koneksi Supabase'}</span>
          </button>
        </form>
      </div>
    );
  }

  const isConfigured = Boolean(
    config?.supabaseUrl && (config?.hasServiceRoleKey || config?.hasAnonKey || config?.hasDbUrl)
  );

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-10">
      {/* Header Banner */}
      <div className="bg-white/90 p-5 sm:p-6 rounded-3xl border border-indigo-100 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200 shrink-0">
            <Database size={24} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                Koneksi API & Database Supabase
              </h2>
              <span
                className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
                  enabled && isConfigured
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : isConfigured
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {enabled && isConfigured
                  ? 'Aktif'
                  : isConfigured
                    ? 'Terkonfigurasi (Standby)'
                    : 'Belum Dikonfigurasi'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Hubungkan backend SISTA ROMBEL ke Supabase PostgreSQL & REST API secara aman (kunci rahasia hanya disimpan di server).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={isTesting || isLoadingConfig}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-2xl shadow-sm transition cursor-pointer flex-1 md:flex-initial"
          >
            {isTesting ? <RefreshCw size={15} className="animate-spin" /> : <Zap size={15} />}
            <span>{isTesting ? 'Menguji Koneksi...' : 'Uji Koneksi Sekarang'}</span>
          </button>
          {enabled && isConfigured && (
            <button
              type="button"
              onClick={handleSyncNow}
              disabled={isSyncingNow || isLoadingConfig}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs rounded-2xl shadow-sm transition cursor-pointer"
            >
              {isSyncingNow ? <RefreshCw size={15} className="animate-spin" /> : <UploadCloud size={15} />}
              <span>{isSyncingNow ? 'Menyinkronkan...' : 'Sync Data ke Supabase'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSqlGuide((prev) => !prev)}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-2xl transition cursor-pointer"
          >
            <Code2 size={15} />
            <span>{showSqlGuide ? 'Tutup SQL Setup' : 'SQL Tabel & RLS'}</span>
          </button>
        </div>
      </div>

      {isSyncingNow && syncProgress && (
        <div className="bg-indigo-50/90 border border-indigo-200 p-4 rounded-3xl space-y-2.5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-black text-indigo-900">
              <RefreshCw size={15} className="animate-spin text-indigo-600" />
              <span>
                Menyinkronkan seluruh tabel ke Supabase ({syncProgress.completedSheets}/{syncProgress.totalSheets || '?'} sheet)
              </span>
            </div>
            <span className="font-mono font-bold text-indigo-700 bg-white px-2.5 py-0.5 rounded-full border border-indigo-200">
              {syncProgress.totalMirrored.toLocaleString('id-ID')} baris tersimpan
            </span>
          </div>
          <div className="w-full h-2.5 bg-indigo-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-600 transition-all duration-300 rounded-full"
              style={{
                width: `${
                  syncProgress.totalSheets > 0
                    ? Math.min(100, Math.round((syncProgress.completedSheets / syncProgress.totalSheets) * 100))
                    : 15
                }%`,
              }}
            />
          </div>
          {syncProgress.currentSheet && (
            <p className="text-[11px] text-indigo-700 font-mono">
              Sedang memproses sheet: <strong>{syncProgress.currentSheet}</strong>
            </p>
          )}
        </div>
      )}

      {/* Panduan Tahap-demi-Tahap Konfigurasi Supabase */}
      <div className="bg-white rounded-3xl border border-indigo-100/90 shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => setShowStepGuide((prev) => !prev)}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 transition cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <BookOpen size={18} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">
                Panduan Tahap-demi-Tahap Koneksi Database Supabase (6 Langkah)
              </h3>
              <p className="text-[11px] text-slate-500">
                Ikuti urutan langkah berikut untuk menghubungkan SISTA ke database PostgreSQL & REST API Supabase.
              </p>
            </div>
          </div>
          {showStepGuide ? (
            <ChevronUp size={18} className="text-slate-400 shrink-0" />
          ) : (
            <ChevronDown size={18} className="text-slate-400 shrink-0" />
          )}
        </button>

        {showStepGuide && (
          <div className="px-5 pb-5 pt-2 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
              <p className="font-black text-indigo-700">Tahap 1 — Buat Project di Supabase</p>
              <p className="text-slate-600 leading-relaxed">
                Masuk ke <strong>supabase.com/dashboard</strong>, klik <strong>New Project</strong>, pilih Region terdekat (mis. <em>Southeast Asia / Singapore</em>), lalu catat Password Database yang Anda buat.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
              <p className="font-black text-indigo-700">Tahap 2 — Buat Tabel & RLS via SQL Editor</p>
              <p className="text-slate-600 leading-relaxed">
                Klik tombol <strong>SQL Tabel &amp; RLS</strong> di atas, salin seluruh query, buka menu <strong>SQL Editor</strong> di Supabase Dashboard, tempel lalu klik <strong>Run</strong> untuk membuat tabel <code>public.erp_sheet_records</code>.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
              <p className="font-black text-indigo-700">Tahap 3 — Salin Project URL &amp; API Keys</p>
              <p className="text-slate-600 leading-relaxed">
                Buka <strong>Project Settings &gt; API</strong>. Salin <strong>Project URL</strong> (<code>https://xxx.supabase.co</code>), <strong>anon public key</strong>, dan <strong>service_role key</strong> (rahasia server).
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
              <p className="font-black text-indigo-700">Tahap 4 — Salin URI PostgreSQL Pooler (Port 6543)</p>
              <p className="text-slate-600 leading-relaxed">
                Klik tombol <strong>Connect</strong> di header Dashboard Supabase &gt; tab <strong>Transaction Pooler (port 6543)</strong>. Salin Connection String dan ganti <code>[YOUR-PASSWORD]</code> dengan password database Anda.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
              <p className="font-black text-indigo-700">Tahap 5 — Simpan, Uji Koneksi &amp; Pilih Mode</p>
              <p className="text-slate-600 leading-relaxed">
                Masukkan kredensial pada form di bawah, centang <strong>Aktifkan Supabase</strong>, pilih mode <strong>Dual-Write Mirror</strong> bila ingin menyalin otomatis ke Supabase + Sheets, klik <strong>Simpan</strong> lalu <strong>Uji Koneksi Sekarang</strong>.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
              <p className="font-black text-indigo-700">Tahap 6 — Simpan Permanen di Secrets / .env</p>
              <p className="text-slate-600 leading-relaxed">
                Agar tetap aktif setelah server restart/deploy, klik <strong>Salin Template .env</strong> lalu masukkan 4 variabel (<code>SUPABASE_URL</code>, <code>SUPABASE_ANON_KEY</code>, <code>SUPABASE_SERVICE_ROLE_KEY</code>, <code>SUPABASE_DB_URL</code>) ke file <code>.env</code> atau Secrets hosting Anda.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Status Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Server size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-slate-500">Sumber Konfigurasi</p>
            <p className="text-xs font-black text-slate-900 truncate">
              {config?.source === 'env'
                ? 'Environment Variables (.env / Secrets)'
                : config?.source === 'mixed'
                  ? 'Env + Override Runtime Admin'
                  : config?.source === 'runtime'
                    ? 'Runtime Server Admin'
                    : 'Belum Tersedia'}
            </p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Key size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-slate-500">Status Kunci Server</p>
            <p className="text-xs font-black text-slate-900 truncate">
              {config?.hasServiceRoleKey
                ? `Service Role (${config.serviceRoleKeyPreview})`
                : config?.hasAnonKey
                  ? `Anon Key (${config.anonKeyPreview})`
                  : 'Kunci API Belum Diisi'}
            </p>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <Database size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-slate-500">Koneksi PostgreSQL Pooler</p>
            <p className="text-xs font-black text-slate-900 truncate">
              {config?.hasDbUrl ? `Aktif (${config.dbUrlPreview})` : 'Opsional (Belum Diisi)'}
            </p>
          </div>
        </div>
      </div>

      {/* Live Test Result Panel */}
      {testResult && (
        <div
          className={`p-5 rounded-3xl border space-y-3 ${
            testResult.ok
              ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
              : 'bg-rose-50/80 border-rose-200 text-rose-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {testResult.ok ? (
                <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle size={20} className="text-rose-600 shrink-0" />
              )}
              <h4 className="font-black text-sm">
                {testResult.ok ? 'Koneksi Supabase Terverifikasi Berhasil' : 'Pengujian Koneksi Menemukan Kendala'}
              </h4>
            </div>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white/80 border border-black/10">
              Latensi: {testResult.latencyMs} ms
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-2xl bg-white/80 border border-black/5 space-y-1">
              <p className="font-bold text-slate-700 flex items-center justify-between">
                <span>1. Supabase REST API</span>
                <span className={testResult.restOk ? 'text-emerald-600' : 'text-rose-600'}>
                  {testResult.restOk ? 'OK' : `Status ${testResult.restStatus || 'ERR'}`}
                </span>
              </p>
              <p className="text-slate-600">{testResult.restMessage}</p>
            </div>

            <div className="p-3 rounded-2xl bg-white/80 border border-black/5 space-y-1">
              <p className="font-bold text-slate-700 flex items-center justify-between">
                <span>2. Koneksi Langsung PostgreSQL</span>
                <span className={testResult.pgOk ? 'text-emerald-600' : testResult.pgTested ? 'text-rose-600' : 'text-slate-400'}>
                  {testResult.pgOk ? 'OK' : testResult.pgTested ? 'GAGAL' : 'DILEWATI'}
                </span>
              </p>
              <p className="text-slate-600">{testResult.pgMessage}</p>
            </div>
          </div>

          <p className="text-[11px] font-medium text-slate-700">
            Status Tabel Mirror <code>erp_sheet_records</code>:{' '}
            <strong>
              {testResult.mirrorTableReady
                ? 'Siap digunakan'
                : 'Belum dibuat (klik "SQL Tabel & RLS" di atas untuk menyalin query pembuatan tabel)'}
            </strong>
          </p>
        </div>
      )}

      {/* Optional SQL Guide Panel */}
      {showSqlGuide && (
        <div className="bg-slate-900 text-slate-100 p-5 rounded-3xl border border-slate-800 space-y-3 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-black text-sm text-white">Query SQL Inisialisasi Tabel & RLS Supabase</h4>
              <p className="text-[11px] text-slate-400">
                Salin dan jalankan di Supabase Dashboard &gt; SQL Editor sebelum mengaktifkan sinkronisasi.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopySql}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer"
            >
              {copiedSql ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiedSql ? 'SQL Tersalin' : 'Salin SQL'}</span>
            </button>
          </div>
          <pre className="bg-slate-950 p-4 rounded-2xl text-[11px] font-mono text-emerald-300 overflow-x-auto leading-relaxed">
            <code>{SUPABASE_SQL_SETUP}</code>
          </pre>
        </div>
      )}

      {/* Configuration Form */}
      <form
        onSubmit={handleSave}
        className="bg-white p-5 sm:p-8 rounded-3xl border border-slate-200/80 shadow-sm space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base sm:text-lg font-black text-slate-900">Pengaturan Kredensial Supabase</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Kosongkan kolom kunci jika ingin mempertahankan nilai kunci yang sudah tersimpan di server.
            </p>
          </div>

          <label className="inline-flex items-center gap-3 px-3.5 py-2 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer select-none">
            <span className="text-xs font-bold text-slate-700">Aktifkan Supabase</span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
            />
          </label>
        </div>

        <div className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 block mb-1.5">
              Supabase Project URL <span className="text-rose-500">*</span>
            </label>
            <input
              type="url"
              value={supabaseUrl}
              onChange={(e) => setSupabaseUrl(e.target.value)}
              placeholder="https://abcdefghijklmno.supabase.co"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-xs sm:text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Salin dari Supabase Dashboard &gt; Project Settings &gt; API &gt; Project URL.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-slate-700">Anon / Public Key (Opsional)</label>
                {config?.hasAnonKey && (
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    Tersimpan: {config.anonKeyPreview}
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  type={showAnon ? 'text' : 'password'}
                  value={anonKey}
                  onChange={(e) => setAnonKey(e.target.value)}
                  placeholder={config?.hasAnonKey ? 'Isi hanya jika ingin mengganti Anon Key...' : 'eyJhbGciOi...'}
                  autoComplete="off"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-200 font-mono text-xs focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAnon((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                  aria-label="Toggle Anon Key visibility"
                >
                  {showAnon ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-slate-700">
                  Service Role Key (Server-Only)
                </label>
                {config?.hasServiceRoleKey && (
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    Tersimpan: {config.serviceRoleKeyPreview}
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  type={showServiceKey ? 'text' : 'password'}
                  value={serviceRoleKey}
                  onChange={(e) => setServiceRoleKey(e.target.value)}
                  placeholder={config?.hasServiceRoleKey ? 'Isi hanya jika ingin mengganti Service Key...' : 'eyJhbGciOi...'}
                  autoComplete="off"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-200 font-mono text-xs focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowServiceKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                  aria-label="Toggle Service Role Key visibility"
                >
                  {showServiceKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-700">
                PostgreSQL Connection URI — Pooler (Opsional untuk Koneksi SQL Langsung)
              </label>
              {config?.hasDbUrl && (
                <span className="text-[10px] font-bold text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded-full">
                  Tersimpan: {config.dbUrlPreview}
                </span>
              )}
            </div>
            <div className="relative">
              <input
                type={showDbUrl ? 'text' : 'password'}
                value={dbUrl}
                onChange={(e) => setDbUrl(e.target.value)}
                placeholder={
                  config?.hasDbUrl
                    ? 'Isi hanya jika ingin mengganti PostgreSQL URI...'
                    : 'postgresql://postgres.<ref>:<PASSWORD>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true'
                }
                autoComplete="off"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-200 font-mono text-xs focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowDbUrl((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                aria-label="Toggle PostgreSQL URI visibility"
              >
                {showDbUrl ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              Gunakan <strong>Transaction Pooler (port 6543)</strong> atau <strong>Session Pooler (port 5432)</strong> agar kompatibel dengan jaringan IPv4 serverless.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1.5">Mode Integrasi</label>
              <select
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value as any)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm font-semibold bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              >
                <option value="standby">Standby / Siap Pakai (Google Sheets Tetap Utama)</option>
                <option value="dual_write">Dual-Write Mirror (Sheets + Supabase)</option>
                <option value="read_only">Read-Only & Diagnostik</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1.5">Schema Database</label>
              <input
                type="text"
                value={schemaName}
                onChange={(e) => setSchemaName(e.target.value)}
                placeholder="public"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-xs sm:text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              />
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={isSaving}
            className="flex items-center justify-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-black text-xs sm:text-sm rounded-2xl shadow-md transition cursor-pointer"
          >
            {isSaving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{isSaving ? 'Menyimpan...' : 'Simpan Konfigurasi ke Server'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyEnvTemplate}
            className="flex items-center justify-center gap-1.5 px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-2xl transition cursor-pointer"
          >
            {copiedEnv ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
            <span>{copiedEnv ? 'Template .env Tersalin' : 'Salin Template .env'}</span>
          </button>

          {config?.hasRuntimeOverride && (
            <button
              type="button"
              onClick={handleResetRuntime}
              disabled={isResetting}
              className="flex items-center justify-center gap-1.5 px-4 py-3 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs rounded-2xl border border-rose-200 transition cursor-pointer ml-auto"
            >
              <Trash2 size={15} />
              <span>{isResetting ? 'Mereset...' : 'Reset Runtime'}</span>
            </button>
          )}
        </div>

        <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-100 text-[11px] text-indigo-900 leading-relaxed flex items-start gap-2.5">
          <ShieldCheck size={17} className="text-indigo-600 shrink-0 mt-0.5" />
          <div>
            <strong>Keamanan Kredensial:</strong> Service Role Key dan PostgreSQL URI hanya diproses di server (<code>server.ts</code>), tidak pernah disimpan di <code>localStorage</code> browser maupun dikirim balik dalam bentuk teks asli. Untuk deployment produksi permanen di Vercel / AI Studio, tempelkan nilai yang sama ke menu <strong>Environment Variables / Settings &gt; Secrets</strong>.
          </div>
        </div>
      </form>
    </div>
  );
}
