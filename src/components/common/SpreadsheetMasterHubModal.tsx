import React, { useState, useEffect } from 'react';
import { 
  FileSpreadsheet, Download, RefreshCw, Copy, Check, Trash2, 
  ExternalLink, CheckCircle2, AlertCircle, Database, Layers, Sparkles, 
  Code2, ArrowRight, ShieldCheck, X, Search, Table
} from 'lucide-react';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import { MASTER_TABLES_137 } from '../../data/masterDatabase137';
import { DEFAULT_APP_CONFIG } from '../../data/config';
import { getStoredGasUrl, saveStoredGasUrl, getStoredSpreadsheetUrl, saveStoredSpreadsheetUrl } from '../../utils/gasSync';
import { autoSyncEngine } from '../../data/autoSyncEngine';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';
import { db } from '../../data/db';

interface SpreadsheetMasterHubModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function SpreadsheetMasterHubModal({ isOpen, onClose }: SpreadsheetMasterHubModalProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'download' | 'script' | 'sync'>('overview');
  const [gasUrl, setGasUrl] = useState(() => getStoredGasUrl() || DEFAULT_APP_CONFIG.gasUrl || '');
  const [spreadsheetUrl, setSpreadsheetUrl] = useState(() => getStoredSpreadsheetUrl() || `https://docs.google.com/spreadsheets/d/${DEFAULT_APP_CONFIG.spreadsheetId}/edit`);
  const [isSyncing, setIsSyncing] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedHeadersMap, setCopiedHeadersMap] = useState<Record<string, boolean>>({});
  const [searchTable, setSearchTable] = useState('');
  const [isExportingExcel, setIsExportingExcel] = useState(false);

  useEffect(() => {
    setGasUrl(getStoredGasUrl() || DEFAULT_APP_CONFIG.gasUrl || '');
    setSpreadsheetUrl(getStoredSpreadsheetUrl() || `https://docs.google.com/spreadsheets/d/${DEFAULT_APP_CONFIG.spreadsheetId}/edit`);
  }, [isOpen]);

  if (!isOpen) return null;

  // Filter tables
  const filteredTables = MASTER_TABLES_137.filter(t => {
    const q = searchTable.toLowerCase().trim();
    if (!q) return true;
    return t.name.toLowerCase().includes(q) || 
           t.category.toLowerCase().includes(q) || 
           t.description.toLowerCase().includes(q) ||
           t.headers.some(h => h.toLowerCase().includes(q));
  });

  const totalSheets = MASTER_TABLES_137.length;

  // 1. GENERATE EXCEL WITH ALL MASTER SHEETS AND REAL HEADERS
  const handleDownloadAllSheetsExcel = () => {
    try {
      setIsExportingExcel(true);
      Swal.fire({
        title: `Menyusun File Excel ${totalSheets} Sheet...`,
        text: `Sistem sedang membuat workbook Excel dengan ${totalSheets} sheet dan seluruh baris header standar resmi.`,
        allowOutsideClick: false,
        didOpen: () => {
          Swal.showLoading();
        }
      });

      setTimeout(() => {
        try {
          const wb = XLSX.utils.book_new();

          // Add each table as a sheet in the workbook
          MASTER_TABLES_137.forEach((tbl) => {
            // Sheet name max 31 chars in Excel
            const sheetName = tbl.name.slice(0, 31);
            // Row 1: Headers
            const wsData = [tbl.headers];
            const ws = XLSX.utils.aoa_to_sheet(wsData);
            
            // Set auto column width based on header length
            const colWidths = tbl.headers.map(h => ({ wch: Math.max(h.length + 4, 12) }));
            ws['!cols'] = colWidths;

            XLSX.utils.book_append_sheet(wb, ws, sheetName);
          });

          // Write and save the workbook
          const filename = `Template_Google_Spreadsheet_${totalSheets}_Sheets_${new Date().toISOString().slice(0, 10)}.xlsx`;
          XLSX.writeFile(wb, filename);

          Swal.close();
          setIsExportingExcel(false);

          Swal.fire({
            icon: 'success',
            title: 'File Excel Berhasil Dibuat! 🎉',
            html: `<div class="text-xs text-slate-600 text-left space-y-2">
              <p>File <b>${filename}</b> berisi <b>${totalSheets} Sheet</b> resmi lengkap dengan seluruh nama kolom header standar Dapodik & ERP.</p>
              <p class="font-semibold text-emerald-700">Cara Pakai:</p>
              <ol class="list-decimal pl-4 space-y-1">
                <li>Buka Google Drive (<a href="https://drive.google.com" target="_blank" class="text-blue-600 underline">drive.google.com</a>).</li>
                <li>Upload file Excel ini ke Google Drive.</li>
                <li>Buka file lalu klik <b>File &rarr; Simpan sebagai Google Spreadsheet</b>.</li>
                <li>Google Spreadsheet Anda kini 100% siap digunakan dengan seluruh ${totalSheets} sheet resmi!</li>
              </ol>
            </div>`,
            confirmButtonColor: '#10b981'
          });
        } catch (err: any) {
          setIsExportingExcel(false);
          Swal.fire('Gagal Membuat Excel', err.message || 'Terjadi kesalahan sistem saat mengekspor.', 'error');
        }
      }, 300);
    } catch (err: any) {
      setIsExportingExcel(false);
      Swal.fire('Gagal', err.message, 'error');
    }
  };

  // 2. GENERATE FULL GOOGLE APPS SCRIPT CODE TO CREATE ALL MASTER SHEETS
  const generateGasScriptCode = () => {
    const tableDefinitions = MASTER_TABLES_137.map(t => {
      return `    { name: "${t.name}", headers: ${JSON.stringify(t.headers)} }`;
    }).join(',\n');

    return `/**
 * SKRIP OTOMATIS GENERATOR ${totalSheets} SHEET GOOGLE SPREADSHEET
 * Karang Taruna Kecamatan Tambora (KTCT) - SISTA ROMBEL ERP
 * 
 * CARA MENGGUNAKAN:
 * 1. Buka Google Spreadsheet Anda.
 * 2. Klik menu 'Ekstensi' -> 'Apps Script'.
 * 3. Hapus kode bawaan, lalu tempel (paste) seluruh skrip di bawah ini.
 * 4. Pilih fungsi 'setupAll${totalSheets}SheetsWithHeaders' lalu klik tombol 'Jalankan' (Run).
 * 5. Berikan izin saat diminta.
 * 6. Seluruh ${totalSheets} Sheet beserta seluruh header resmi akan otomatis terbuat!
 */

function setupAll${totalSheets}SheetsWithHeaders() {
  var SPREADSHEET_ID = "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";
  var ss = null;
  try { ss = SpreadsheetApp.openById(SPREADSHEET_ID); } catch (e) {}
  if (!ss) ss = SpreadsheetApp.getActiveSpreadsheet();
  const tables = [
${tableDefinitions}
  ];

  Logger.log("Memulai pembuatan " + tables.length + " sheet resmi...");

  tables.forEach(function(tbl, index) {
    var sheet = ss.getSheetByName(tbl.name);
    if (!sheet) {
      sheet = ss.insertSheet(tbl.name);
      Logger.log("Membuat sheet baru: " + tbl.name);
    } else {
      Logger.log("Sheet sudah ada: " + tbl.name);
    }

    // Set header pada baris ke-1 jika belum ada
    if (tbl.headers && tbl.headers.length > 0) {
      var range = sheet.getRange(1, 1, 1, tbl.headers.length);
      range.setValues([tbl.headers]);
      
      // Styling Header Resmi
      range.setFontWeight("bold");
      range.setBackground("#1e293b"); // slate-800
      range.setFontColor("#ffffff");
      sheet.setFrozenRows(1);
    }
  });

  // Hapus Sheet1 default jika ada dan bukan satu-satunya
  var defaultSheet = ss.getSheetByName("Sheet1") || ss.getSheetByName("Sheet 1");
  if (defaultSheet && ss.getSheets().length > 1) {
    try {
      ss.deleteSheet(defaultSheet);
    } catch (e) {}
  }

  Logger.log("✓ SELESAI! Seluruh ${totalSheets} sheet dan header berhasil diinisialisasi 100%.");
  SpreadsheetApp.getUi().alert("Berhasil! Seluruh ${totalSheets} Sheet dan header resmi standar Dapodik/ERP telah selesai dibuat.");
}

// Alias kompatibilitas untuk pemanggil versi sebelumnya
function setupAll88SheetsWithHeaders() {
  return setupAll${totalSheets}SheetsWithHeaders();
}
`;
  };

  const handleCopyScript = () => {
    navigator.clipboard.writeText(generateGasScriptCode());
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2500);
    Swal.fire({
      icon: 'success',
      title: 'Skrip Google Apps Script Tersalin! 📋',
      text: `Buka Google Spreadsheet -> Ekstensi -> Apps Script -> Paste kode dan jalankan setupAll${totalSheets}SheetsWithHeaders().`,
      timer: 3000,
      showConfirmButton: false
    });
  };

  const handleCopySingleHeader = (tableName: string, headers: string[]) => {
    navigator.clipboard.writeText(headers.join('\t'));
    setCopiedHeadersMap(prev => ({ ...prev, [tableName]: true }));
    setTimeout(() => {
      setCopiedHeadersMap(prev => ({ ...prev, [tableName]: false }));
    }, 2000);
  };

  // 3. PULL REAL DATA FROM SPREADSHEET
  const handlePullRealData = async () => {
    try {
      setIsSyncing(true);
      Swal.fire({
        title: 'Menghubungkan ke Google Spreadsheet...',
        text: 'Menarik baris data aktual langsung dari Google Apps Script Web App.',
        allowOutsideClick: false,
        didOpen: () => {
          Swal.showLoading();
        }
      });

      const res = await autoSyncEngine.pullAndApplyAllSheets({ silent: false });
      await syncCoreSpreadsheetData({ force: true });
      setIsSyncing(false);
      Swal.close();

      if (res.success) {
        Swal.fire({
          icon: 'success',
          title: 'Sinkronisasi Real Data Berhasil! 🎉',
          text: res.message || 'Semua data terbaru dari Google Spreadsheet berhasil ditarik ke aplikasi.',
          confirmButtonColor: '#10b981'
        });
      } else {
        Swal.fire({
          icon: 'info',
          title: 'Status Sinkronisasi',
          text: res.message || 'Data lokal telah diperbarui. Pastikan URL Google Apps Script valid.',
          confirmButtonColor: '#3b82f6'
        });
      }
    } catch (err: any) {
      setIsSyncing(false);
      Swal.fire('Gagal Sinkronisasi', err.message || 'Tidak dapat menghubungi server Spreadsheet.', 'error');
    }
  };

  // 4. PURGE DUMMY DATA PERMANENTLY
  const handlePurgeDummyData = () => {
    Swal.fire({
      title: 'Bersihkan Data Sampel?',
      text: 'Semua data dummy lokal (buku sampel, riwayat simulasi, dll.) akan dibersihkan agar aplikasi hanya memuat data riil dari Google Spreadsheet.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Ya, Bersihkan Data Sampel',
      cancelButtonText: 'Batal'
    }).then((result) => {
      if (result.isConfirmed) {
        // Clear mock data keys
        const mockKeys = [
          'perpus_buku', 'perpus_pinjam', 'sarpras_barang', 'sarpras_ruangan',
          'sarpras_pinjam', 'sarpras_rawat', 'cbt_token_history', 'cbt_student_logs',
          'bk_pelanggaran_dummy', 'sample_students_dummy'
        ];
        mockKeys.forEach(k => {
          try {
            localStorage.removeItem(`erp_${k}`);
            localStorage.removeItem(k);
          } catch {}
          db.set(k, []);
        });

        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'all' } }));
        Swal.fire({
          icon: 'success',
          title: 'Data Sampel Dibersihkan!',
          text: 'Database kini bersih dan murni siap menerima data resmi dari Google Spreadsheet.',
          confirmButtonColor: '#10b981'
        });
      }
    });
  };

  // 5. SAVE SETTINGS
  const handleSaveConnectionSettings = () => {
    saveStoredGasUrl(gasUrl);
    saveStoredSpreadsheetUrl(spreadsheetUrl);
    localStorage.setItem('sista_gas_url', gasUrl);
    localStorage.setItem('sista_spreadsheet_url', spreadsheetUrl);

    Swal.fire({
      icon: 'success',
      title: 'Pengaturan Disimpan!',
      text: 'Koneksi Google Spreadsheet & Apps Script berhasil diperbarui.',
      timer: 2000,
      showConfirmButton: false
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in">
      <div className="bg-slate-900 border border-slate-700/80 rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
        
        {/* Modal Header */}
        <div className="p-5 sm:p-6 border-b border-slate-800 bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
              <FileSpreadsheet size={26} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                  Google Spreadsheet Master Hub
                </span>
                <span className="text-[10px] text-slate-400">Total {totalSheets} Sheet Resmi</span>
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mt-0.5">
                Pengelola Database & Generator {totalSheets} Sheet Google Spreadsheet
              </h2>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-800 bg-slate-950/60 px-6 gap-2 overflow-x-auto scrollbar-none">
          <button
            onClick={() => setActiveTab('overview')}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
              activeTab === 'overview'
                ? 'border-emerald-500 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Database size={15} />
            <span>Koneksi & Sinkronisasi</span>
          </button>

          <button
            onClick={() => setActiveTab('download')}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
              activeTab === 'download'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Download size={15} />
            <span>Download Template Excel ({totalSheets} Sheet)</span>
          </button>

          <button
            onClick={() => setActiveTab('script')}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
              activeTab === 'script'
                ? 'border-amber-500 text-amber-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Code2 size={15} />
            <span>Skrip Auto-Generate (Apps Script)</span>
          </button>

          <button
            onClick={() => setActiveTab('sync')}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition flex items-center gap-2 cursor-pointer ${
              activeTab === 'sync'
                ? 'border-sky-500 text-sky-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Table size={15} />
            <span>Katalog Seluruh Header Kolom</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          
          {/* TAB 1: OVERVIEW & REAL CONNECTION */}
          {activeTab === 'overview' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="bg-gradient-to-r from-emerald-950/40 via-teal-950/30 to-slate-900 p-5 rounded-2xl border border-emerald-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse inline-block" />
                    <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Status Otoritas Data: Single Source of Truth</span>
                  </div>
                  <h3 className="text-base font-black text-white">Google Spreadsheet Terhubung (Production Mode)</h3>
                  <p className="text-xs text-slate-300 max-w-xl leading-relaxed">
                    Aplikasi mengambil seluruh data secara real-time dari Google Spreadsheet. Jika spreadsheet Anda belum memiliki {totalSheets} sheet, klik tab <b>Download Template Excel</b> atau jalankan <b>Skrip Auto-Generate</b>.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    onClick={handlePullRealData}
                    disabled={isSyncing}
                    className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-emerald-900/40 cursor-pointer active:scale-95 disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
                    <span>{isSyncing ? 'Menyinkronkan...' : 'Tarik Data Real Sekarang'}</span>
                  </button>

                  <button
                    onClick={handlePurgeDummyData}
                    className="px-3.5 py-2.5 bg-rose-950/60 hover:bg-rose-900 text-rose-300 border border-rose-800/60 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                    title="Bersihkan data sampel lokal"
                  >
                    <Trash2 size={14} />
                    <span>Hapus Data Sampel</span>
                  </button>
                </div>
              </div>

              {/* URL Configurations */}
              <div className="bg-slate-950/80 p-5 rounded-2xl border border-slate-800 space-y-4">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <ShieldCheck size={16} className="text-indigo-400" />
                  Konfigurasi Spreadsheet & Endpoint GAS
                </h4>

                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-slate-400 block mb-1">
                      URL Google Spreadsheet (ID Spreadsheet):
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={spreadsheetUrl}
                        onChange={(e) => setSpreadsheetUrl(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                        className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                      />
                      <a
                        href={spreadsheetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                      >
                        <ExternalLink size={14} />
                        <span>Buka Sheet</span>
                      </a>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-400 block mb-1">
                      URL Deployment Google Apps Script (Web App /exec):
                    </label>
                    <input
                      type="text"
                      value={gasUrl}
                      onChange={(e) => setGasUrl(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      onClick={handleSaveConnectionSettings}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md shadow-indigo-900/50"
                    >
                      <Check size={14} />
                      <span>Simpan Perubahan Endpoint</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: DOWNLOAD ALL MASTER SHEETS EXCEL TEMPLATE */}
          {activeTab === 'download' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="bg-gradient-to-br from-indigo-950/50 via-slate-900 to-purple-950/40 p-6 rounded-3xl border border-indigo-500/30 text-center space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center mx-auto border border-indigo-500/30 shadow-lg">
                  <Download size={32} />
                </div>
                <div className="space-y-1">
                  <h3 className="text-xl font-black text-white">Download Template Master {totalSheets} Sheet (.xlsx)</h3>
                  <p className="text-xs text-slate-300 max-w-lg mx-auto leading-relaxed">
                    Satu file Excel yang sudah otomatis berisikan <b>seluruh {totalSheets} lembar sheet</b> resmi dengan <b>seluruh nama kolom header standar Dapodik 2027 & sistem ERP</b>.
                  </p>
                </div>

                <div className="pt-2">
                  <button
                    onClick={handleDownloadAllSheetsExcel}
                    disabled={isExportingExcel}
                    className="px-6 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white rounded-2xl text-xs font-black transition flex items-center gap-2.5 mx-auto shadow-xl shadow-emerald-900/50 cursor-pointer active:scale-95 disabled:opacity-50"
                  >
                    <FileSpreadsheet size={18} />
                    <span>{isExportingExcel ? 'Sedang Menyusun Excel...' : `Unduh Template ${totalSheets} Sheet Excel (.xlsx)`}</span>
                  </button>
                </div>
              </div>

              <div className="bg-slate-950/60 p-5 rounded-2xl border border-slate-800 space-y-3 text-xs text-slate-300">
                <h4 className="font-bold text-white uppercase tracking-wider text-[11px]">4 Langkah Mudah Import ke Google Spreadsheet:</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 space-y-1">
                    <span className="font-bold text-indigo-400 block">1. Unduh File Excel</span>
                    <p className="text-[11px] text-slate-400">Klik tombol di atas untuk mengunduh template Excel {totalSheets} sheet ke perangkat Anda.</p>
                  </div>
                  <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 space-y-1">
                    <span className="font-bold text-indigo-400 block">2. Upload ke Google Drive</span>
                    <p className="text-[11px] text-slate-400">Buka Google Drive Anda, seret (drag-and-drop) file Excel yang sudah diunduh tadi.</p>
                  </div>
                  <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 space-y-1">
                    <span className="font-bold text-indigo-400 block">3. Simpan Sebagai Google Sheet</span>
                    <p className="text-[11px] text-slate-400">Buka file di Google Drive, lalu klik <b>File &rarr; Simpan sebagai Google Spreadsheet</b>.</p>
                  </div>
                  <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800 space-y-1">
                    <span className="font-bold text-indigo-400 block">4. Selesai & Hubungkan!</span>
                    <p className="text-[11px] text-slate-400">Salin URL Spreadsheet baru Anda ke form pengaturan di aplikasi. Semua sheet siap pakai!</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: AUTO-GENERATE APPS SCRIPT CODE */}
          {activeTab === 'script' && (
            <div className="space-y-4 animate-in fade-in">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-white">Skrip Otomatis Google Apps Script</h3>
                  <p className="text-xs text-slate-400">Salin skrip ini dan jalankan langsung di Google Apps Script untuk membuat semua {totalSheets} sheet secara instan.</p>
                </div>
                <button
                  onClick={handleCopyScript}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  {copiedScript ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedScript ? 'Tersalin ke Clipboard!' : 'Salin Seluruh Skrip GAS'}</span>
                </button>
              </div>

              <div className="relative">
                <pre className="p-4 bg-slate-950 border border-slate-800 rounded-2xl text-[11px] font-mono text-emerald-400 max-h-96 overflow-y-auto scrollbar-thin">
                  {generateGasScriptCode()}
                </pre>
              </div>
            </div>
          )}

          {/* TAB 4: HEADER CATALOG FOR ALL TABLES */}
          {activeTab === 'sync' && (
            <div className="space-y-4 animate-in fade-in">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={searchTable}
                    onChange={(e) => setSearchTable(e.target.value)}
                    placeholder="Cari tabel atau nama header (contoh: SISWA, GURU, TAGIHAN, KAS)..."
                    className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <span className="text-xs text-slate-400 font-bold self-center">
                  Menampilkan {filteredTables.length} dari {totalSheets} Sheet
                </span>
              </div>

              <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                {filteredTables.map((tbl) => {
                  const isCopied = !!copiedHeadersMap[tbl.name];
                  return (
                    <div key={tbl.name} className="p-4 bg-slate-950/70 border border-slate-800/80 rounded-2xl space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-indigo-500/20 text-indigo-400 font-mono text-[10px] font-bold flex items-center justify-center border border-indigo-500/30">
                            {tbl.id}
                          </span>
                          <span className="font-black text-white text-xs">{tbl.name}</span>
                          <span className="text-[10px] text-slate-400 px-2 py-0.5 rounded bg-slate-800 border border-slate-700">
                            {tbl.category}
                          </span>
                        </div>
                        <button
                          onClick={() => handleCopySingleHeader(tbl.name, tbl.headers)}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
                        >
                          {isCopied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                          <span>{isCopied ? 'Tersalin!' : 'Salin Header'}</span>
                        </button>
                      </div>

                      <p className="text-[11px] text-slate-400 leading-relaxed">{tbl.description}</p>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {tbl.headers.map((h, i) => (
                          <span
                            key={i}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                              h === tbl.primaryKey
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/30 font-bold'
                                : 'bg-slate-900 text-slate-300 border-slate-800'
                            }`}
                          >
                            {h}
                            {h === tbl.primaryKey && <span className="ml-1 text-[8px] text-amber-400">PK</span>}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Sparkles size={14} className="text-amber-400" />
            <span>Format tabel 100% kompatibel dengan Google Apps Script {totalSheets} Sheets.</span>
          </div>

          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Tutup
          </button>
        </div>

      </div>
    </div>
  );
}
