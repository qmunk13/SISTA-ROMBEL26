import React, { useState, useEffect } from 'react';
import { DatabaseBackup, Archive, FileSpreadsheet, RefreshCw, Trash2, Download } from 'lucide-react';
import Swal from 'sweetalert2';
const RiwayatArsipPage = React.lazy(() => import('../../pages/RiwayatArsipPage'));
import MasterDatabaseViewer from '../audit/MasterDatabaseViewer';
import LogAuditDigitalTab from '../riwayat/LogAuditDigitalTab';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';
import { autoSyncEngine } from '../../data/autoSyncEngine';
import { initDatabaseCleanup } from '../../utils/databaseCleanup';
import { db } from '../../data/db';

interface BackupHapusDataModuleProps {
  initialSubTab?: string;
}

const BACKUP_TABS = [
  { id: 'arsip', label: 'Arsip Data', icon: Archive },
  { id: 'ekspor-spreadsheet', label: 'Ekspor Spreadsheet', icon: FileSpreadsheet },
  { id: 'pemulihan', label: 'Pemulihan Cadangan', icon: RefreshCw },
  { id: 'pembersihan-log', label: 'Pembersihan Log', icon: Trash2 },
];

export default function BackupHapusDataModule({ initialSubTab = 'arsip' }: BackupHapusDataModuleProps) {
  const [activeSub, setActiveSub] = useState<string>(initialSubTab || 'arsip');
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    if (initialSubTab) {
      setActiveSub(initialSubTab);
    }
  }, [initialSubTab]);

  const handleDownloadJsonBackup = () => {
    try {
      const payload: Record<string, any> = {};
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('erp_') || key.startsWith('sista_'))) {
          try {
            payload[key] = JSON.parse(localStorage.getItem(key) || 'null');
          } catch {
            payload[key] = localStorage.getItem(key);
          }
        }
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SISTA_ROMBEL_BACKUP_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      Swal.fire('Berhasil', 'Cadangan JSON lengkap berhasil diunduh.', 'success');
    } catch (err: any) {
      Swal.fire('Gagal', err?.message || 'Gagal mengunduh cadangan JSON.', 'error');
    }
  };

  const handlePullFromSpreadsheet = async () => {
    setIsSyncing(true);
    try {
      await syncCoreSpreadsheetData({ force: true });
      await autoSyncEngine.pullAndApplyAllSheets({ force: true, silent: true });
      Swal.fire('Tersinkronisasi', 'Seluruh data berhasil dipulihkan dari Google Spreadsheet utama.', 'success');
    } catch (err: any) {
      Swal.fire('Gagal', err?.message || 'Gagal sinkron dari Google Spreadsheet.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleClearLogs = () => {
    Swal.fire({
      title: 'Bersihkan Log & Duplikasi Cache?',
      text: 'Membersihkan log aktivitas lokal dan menormalkan cache tanpa menghapus data di Google Spreadsheet.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Bersihkan',
      cancelButtonText: 'Batal'
    }).then((res) => {
      if (res.isConfirmed) {
        db.set('audit_logs', [], { skipPush: true });
        initDatabaseCleanup();
        Swal.fire('Selesai', 'Log lokal dan cache duplikat berhasil dibersihkan.', 'success');
      }
    });
  };

  return (
    <div className="space-y-5 w-full pb-12 animate-in fade-in">
      <div className="bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-4 no-print">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center border border-slate-200 shadow-2xs shrink-0">
            <DatabaseBackup size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">34. Backup & Hapus Data</h1>
            <p className="text-xs text-slate-500 font-medium">
              Arsip Data, Ekspor Master Spreadsheet, Pemulihan Cadangan 2-Arah, dan Pembersihan Log Sistem.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          {BACKUP_TABS.map((t) => {
            const Icon = t.icon;
            const isActive = activeSub === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveSub(t.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                }`}
              >
                <Icon size={14} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeSub === 'arsip' && (
        <React.Suspense fallback={<div className="p-8 text-center text-xs font-bold text-slate-400">Memuat arsip data...</div>}>
          <RiwayatArsipPage />
        </React.Suspense>
      )}
      {activeSub === 'ekspor-spreadsheet' && <MasterDatabaseViewer />}
      {activeSub === 'pemulihan' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-base font-black text-slate-900">Pulihkan dari Google Spreadsheet</h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Menarik ulang seluruh sheet aktif dari Google Spreadsheet utama (`1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro`) dan menggantikan cache lokal agar 100% akurat.
            </p>
            <button
              onClick={handlePullFromSpreadsheet}
              disabled={isSyncing}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
              <span>{isSyncing ? 'Menyinkronkan...' : 'Tarik & Pulihkan Semua Sheet'}</span>
            </button>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-base font-black text-slate-900">Unduh Cadangan Lengkap (JSON)</h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Simpan snapshot seluruh tabel operasional lokal ke dalam berkas JSON untuk arsip keamanan internal sekolah.
            </p>
            <button
              onClick={handleDownloadJsonBackup}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <Download size={14} />
              <span>Unduh Cadangan (.JSON)</span>
            </button>
          </div>
        </div>
      )}
      {activeSub === 'pembersihan-log' && (
        <div className="space-y-4">
          <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-black text-slate-900">Pembersihan Log & Sanitasi Cache</h2>
              <p className="text-xs text-slate-500">Hapus riwayat log lokal atau bersihkan entri duplikat dengan aman.</p>
            </div>
            <button
              onClick={handleClearLogs}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 size={14} />
              <span>Bersihkan Log Lokal</span>
            </button>
          </div>
          <LogAuditDigitalTab />
        </div>
      )}
    </div>
  );
}
