import React, { useState, useEffect } from 'react';
import { 
  CheckCircle2, AlertTriangle, X, RefreshCw, Copy, ExternalLink, 
  ShieldCheck, Server, Key, Database, Globe, ChevronRight, HelpCircle
} from 'lucide-react';
import { runVercelEnvCheck, generateVercelEnvTemplate, EnvCheckReport, EnvVariableInfo } from '../../utils/envChecker';

interface VercelEnvModalProps {
  forceOpen?: boolean;
  onClose?: () => void;
}

export default function VercelEnvModal({ forceOpen = false, onClose }: VercelEnvModalProps) {
  const [isOpen, setIsOpen] = useState(forceOpen);
  const [report, setReport] = useState<EnvCheckReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'status' | 'guide'>('status');

  const checkEnvironment = async (isManual = false) => {
    setIsLoading(true);
    try {
      const data = await runVercelEnvCheck(isManual);
      setReport(data);

      // Otomatis buka jika di Vercel dan ada variabel wajib yang belum dikonfigurasi
      if (!isManual && (forceOpen || (data.isVercel && data.hasCriticalMissing))) {
        // Cek apakah user pernah menutup modal di session ini
        const dismissed = sessionStorage.getItem('erp_env_modal_dismissed');
        if (!dismissed) {
          setIsOpen(true);
        }
      }
    } catch (e) {
      console.warn('Env check error:', e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    checkEnvironment();

    const handleOpenEvent = () => {
      setIsOpen(true);
      checkEnvironment(true);
    };

    window.addEventListener('erp-open-env-check', handleOpenEvent);
    return () => window.removeEventListener('erp-open-env-check', handleOpenEvent);
  }, []);

  useEffect(() => {
    if (forceOpen) {
      setIsOpen(true);
    }
  }, [forceOpen]);

  const handleDismiss = () => {
    setIsOpen(false);
    sessionStorage.setItem('erp_env_modal_dismissed', 'true');
    if (onClose) onClose();
  };

  const handleCopyTemplate = () => {
    const text = generateVercelEnvTemplate();
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl max-w-2xl w-full p-6 sm:p-7 shadow-2xl text-slate-100 flex flex-col max-h-[90vh] overflow-hidden animate-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-inner ${
              report?.hasCriticalMissing
                ? 'bg-amber-500/10 border border-amber-500/30 text-amber-400'
                : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
            }`}>
              {report?.hasCriticalMissing ? <AlertTriangle size={22} /> : <ShieldCheck size={22} />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black text-white tracking-tight">
                  Pemeriksaan Environment Variables
                </h3>
                {report?.isVercel ? (
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                    Vercel
                  </span>
                ) : (
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                    {report?.platform || 'Local'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Verifikasi otomatis kunci API dan konfigurasi cloud sebelum aplikasi diakses pengguna.
              </p>
            </div>
          </div>

          <button
            onClick={handleDismiss}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
            title="Tutup Modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex items-center gap-2 pt-4 pb-2 shrink-0">
          <button
            onClick={() => setActiveTab('status')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
              activeTab === 'status'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-800/60 text-slate-400 hover:text-white'
            }`}
          >
            <Key size={13} />
            <span>Status Variabel</span>
            {report?.summary && (
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                report.hasCriticalMissing ? 'bg-amber-500 text-slate-950' : 'bg-emerald-500 text-slate-950'
              }`}>
                {report.summary.configured}/{report.summary.total}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('guide')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
              activeTab === 'guide'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-slate-800/60 text-slate-400 hover:text-white'
            }`}
          >
            <HelpCircle size={13} />
            <span>Panduan Pasang di Vercel</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-4 py-2 [scrollbar-width:thin]">
          {activeTab === 'status' ? (
            <>
              {/* Summary Banner */}
              <div className={`p-4 rounded-2xl border text-xs flex items-start gap-3 ${
                report?.hasCriticalMissing
                  ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              }`}>
                {report?.hasCriticalMissing ? (
                  <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 size={18} className="text-emerald-400 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <div className="font-black text-sm">
                    {report?.hasCriticalMissing
                      ? `${report?.summary.criticalMissingCount} Variabel Kunci Belum Terpasang di Vercel`
                      : 'Semua Environment Variables Wajib Telah Siap'}
                  </div>
                  <p className="text-[11px] opacity-90 leading-relaxed">
                    {report?.hasCriticalMissing
                      ? 'Layanan AI dan integrasi cloud mungkin berjalan dengan batasan sampai variabel di bawah ditambahkan di Vercel Project Settings.'
                      : 'Kunci API Gemini, Google Apps Script, dan Spreadsheet ID telah terkonfigurasi dengan baik untuk produksi.'}
                  </p>
                </div>
              </div>

              {/* Variable Cards */}
              <div className="space-y-2.5">
                {report?.variables.map((v) => (
                  <div 
                    key={v.key}
                    className="p-3.5 bg-slate-800/40 border border-slate-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-700 transition"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-xs text-blue-400 bg-blue-500/10 border border-blue-500/20 px-2 py-0.5 rounded">
                          {v.key}
                        </span>
                        <span className="text-xs font-black text-white">{v.name}</span>
                        {v.required && (
                          <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            Wajib
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        {v.description}
                      </p>
                      {v.preview && (
                        <div className="text-[10px] font-mono text-slate-500 pt-0.5">
                          Nilai saat ini: <span className="text-slate-300">{v.preview}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                      {v.configured ? (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          <CheckCircle2 size={13} />
                          <span>Terpasang</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-black bg-rose-500/15 text-rose-400 border border-rose-500/30">
                          <AlertTriangle size={13} />
                          <span>Belum Diatur</span>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            /* Tab: Panduan Pasang di Vercel */
            <div className="space-y-3.5 text-xs">
              <div className="bg-slate-800/50 p-4 rounded-2xl border border-slate-700/80 space-y-2">
                <h4 className="font-black text-white text-sm flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px]">1</span>
                  Langkah Menyiapkan Environment Variables di Vercel:
                </h4>
                <ol className="list-decimal pl-5 space-y-1.5 text-slate-300 leading-relaxed text-[11px]">
                  <li>Buka dashboard Vercel Anda di <strong>https://vercel.com/dashboard</strong>.</li>
                  <li>Pilih project aplikasi ERP Rombel KTCT ini.</li>
                  <li>Klik menu <strong>Settings</strong> di navigasi atas project, lalu pilih sub-menu <strong>Environment Variables</strong>.</li>
                  <li>Tambahkan variabel <code>GEMINI_API_KEY</code>, <code>GAS_URL</code>, dan <code>SPREADSHEET_ID</code>.</li>
                  <li>Setelah disimpan, buka tab <strong>Deployments</strong> lalu klik titik tiga pada deployment terbaru &rarr; <strong>Redeploy</strong> agar perubahan ENV aktif.</li>
                </ol>
              </div>

              <div className="bg-slate-800/50 p-4 rounded-2xl border border-slate-700/80 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-black text-white text-xs flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px]">2</span>
                    Template .env Siap Salin untuk Vercel:
                  </h4>
                  <button
                    onClick={handleCopyTemplate}
                    className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-[10px] transition flex items-center gap-1"
                  >
                    <Copy size={11} />
                    <span>{copied ? 'Tersalin!' : 'Salin Semua'}</span>
                  </button>
                </div>
                <pre className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl text-[10px] font-mono text-cyan-300 overflow-x-auto leading-relaxed">
                  {generateVercelEnvTemplate()}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => checkEnvironment(true)}
            disabled={isLoading}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={isLoading ? 'animate-spin text-blue-400' : ''} />
            <span>{isLoading ? 'Sedang Memeriksa...' : 'Cek Ulang Konfigurasi'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyTemplate}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <Copy size={13} />
              <span>{copied ? '✓ Tersalin' : 'Salin Template .env'}</span>
            </button>

            <button
              type="button"
              onClick={handleDismiss}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black transition flex items-center gap-1 shadow-md shadow-blue-900/40 active:scale-95 cursor-pointer"
            >
              <span>Lanjutkan ke Aplikasi</span>
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
