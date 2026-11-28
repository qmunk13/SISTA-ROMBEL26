import React from 'react';
import { ShieldCheck, TableProperties, Heart } from 'lucide-react';

export const Footer: React.FC = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="mt-12 pt-6 pb-8 border-t border-slate-200/80 text-xs text-slate-500 no-print">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-[11px] shadow-2xs">
            S
          </div>
          <div className="text-left">
            <p className="font-bold text-slate-800 tracking-tight">
              SI-SEKOLAH TERPADU · Rombel KTCT Tambora
            </p>
            <p className="text-[10px] text-slate-400">
              Sistem Informasi Manajemen Sekolah & Enterprise ERP · T.A 2026/2027
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 text-[11px]">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 border border-slate-200/60 font-mono">
            <TableProperties size={13} className="text-emerald-600" />
            <span>Spreadsheet: 1GM1G3objUi...</span>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 font-medium">
            <ShieldCheck size={13} />
            <span>Enkripsi AES-256 & 2FA Terverifikasi</span>
          </div>
        </div>

        <div className="text-[11px] text-slate-400 text-center sm:text-right">
          <p>© {currentYear} Hak Cipta Dilindungi Undang-Undang.</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
