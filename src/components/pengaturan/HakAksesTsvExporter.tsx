import React, { useState } from 'react';
import { Sparkles, Copy, Check, Download } from 'lucide-react';
import { db } from '../../data/db';
import { ALL_32_ROLES } from '../../data/rolesData';

export default function HakAksesTsvExporter() {
  const [copied, setCopied] = useState(false);

  const rawHakAkses = db.get<any>('hak_akses') || db.get<any>('HAK_AKSES') || [];

  const normalizeItem = (item: any) => {
    const roleIdToName: Record<string, string> = {};
    const roleNameToId: Record<string, string> = {};
    ALL_32_ROLES.forEach(r => {
      roleIdToName[r.id] = r.namaRole;
      roleNameToId[r.namaRole] = r.id;
    });

    const roleId = item.RoleID || roleNameToId[item.role] || '';
    const roleName = item.role || roleIdToName[roleId] || roleId || '';
    const id = item.HakAksesID || item.id || '';
    const menuId = item.MenuID || item.menuId || '';
    const canRead = item.Read ?? item.dapatLihat ?? 'TIDAK';
    const canCreate = item.Create ?? item.dapatTambah ?? 'TIDAK';
    const canUpdate = item.Update ?? item.dapatEdit ?? 'TIDAK';
    const canDelete = item.Delete ?? item.dapatHapus ?? 'TIDAK';
    const canApprove = item.Approve ?? (['SUPERADMIN', 'ADMIN', 'KETUA_YAYASAN', 'KEPALA_SEKOLAH', 'WAKASEK_KURIKULUM', 'WAKASEK_KESISWAAN', 'BK', 'BENDAHARA'].includes(roleName) ? 'YA' : 'TIDAK');
    const canExport = item.Export ?? (canRead === 'YA' && !['GUEST', 'CALON_SISWA', 'ORTU_CALON_SISWA'].includes(roleName) ? 'YA' : 'TIDAK');
    const canImport = item.Import ?? (['SUPERADMIN', 'ADMIN', 'SYSTEM_ADMINISTRATOR', 'DEVELOPER', 'OPERATOR'].includes(roleName) ? 'YA' : 'TIDAK');

    return {
      id,
      roleId,
      roleName,
      menuId,
      canCreate,
      canRead,
      canUpdate,
      canDelete,
      canApprove,
      canExport,
      canImport,
    };
  };

  const handleCopy15ColumnsTsv = () => {
    const headers = [
      'HakAksesID',
      'RoleID',
      'MenuID',
      'Create',
      'Read',
      'Update',
      'Delete',
      'Approve',
      'Export',
      'Import',
      'role',
      'dapatLihat',
      'dapatTambah',
      'dapatEdit',
      'dapatHapus'
    ];

    const rows = rawHakAkses.map(raw => {
      const n = normalizeItem(raw);
      return [
        n.id,
        n.roleId,
        n.menuId,
        n.canCreate,
        n.canRead,
        n.canUpdate,
        n.canDelete,
        n.canApprove,
        n.canExport,
        n.canImport,
        n.roleName,
        n.canRead,
        n.canCreate,
        n.canUpdate,
        n.canDelete
      ].join('\t');
    });

    const fullTsv = [headers.join('\t'), ...rows].join('\n');
    navigator.clipboard.writeText(fullTsv).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 4000);
    });
  };

  const handleDownloadCsv = () => {
    const headers = ['id', 'role', 'menuId', 'dapatLihat', 'dapatTambah', 'dapatEdit', 'dapatHapus'];
    const rows = rawHakAkses.map(raw => {
      const n = normalizeItem(raw);
      return [n.id, n.roleName, n.menuId, n.canRead, n.canCreate, n.canUpdate, n.canDelete].join(',');
    });

    const fullCsv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([fullCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'HAK_AKSES_MASTER_DATA.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleCopy7ColumnsTsv = () => {
    const headers = ['id', 'role', 'menuId', 'dapatLihat', 'dapatTambah', 'dapatEdit', 'dapatHapus'];
    const rows = rawHakAkses.map(raw => {
      const n = normalizeItem(raw);
      return [n.id, n.roleName, n.menuId, n.canRead, n.canCreate, n.canUpdate, n.canDelete].join('\t');
    });

    const fullTsv = [headers.join('\t'), ...rows].join('\n');
    navigator.clipboard.writeText(fullTsv).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 4000);
    });
  };

  return (
    <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 flex-shrink-0">
            <Sparkles size={20} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Salin / Unduh Master Data HAK_AKSES ({rawHakAkses.length} Baris)</h3>
            <p className="text-xs text-slate-500 font-medium">Klik tombol di bawah untuk menyalin format lengkap 15 kolom (HakAksesID, RoleID, MenuID, CRUD, dll) atau 7 kolom.</p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleCopy15ColumnsTsv}
            className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-indigo-600 hover:bg-indigo-700 text-white active:scale-95'
            }`}
          >
            {copied ? <Check size={16} /> : <Copy size={16} />}
            <span>{copied ? 'Tersalin ke Clipboard!' : 'Salin 15 Kolom Lengkap (TSV)'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy7ColumnsTsv}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
            title="Salin format ringkas 7 kolom"
          >
            <Copy size={14} />
            <span>7 Kolom</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadCsv}
            className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
            title="Download CSV file"
          >
            <Download size={14} />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {copied && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl text-xs font-medium flex items-center gap-2 animate-in fade-in duration-200">
          <Check size={16} className="text-emerald-600 flex-shrink-0" />
          <span><strong>{rawHakAkses.length} baris berhasil disalin!</strong> Sekarang buka Google Spreadsheet pada sheet <code>HAK_AKSES</code>, pilih sel <code>A1</code>, lalu tekan <code>Ctrl + V</code>.</span>
        </div>
      )}
    </div>
  );
}
