import React, { useState } from 'react';
import { Database, Search, Table, Key, FileSpreadsheet, Copy, Check, ChevronRight } from 'lucide-react';
import { MASTER_TABLES_137, TableSchema } from '../../data/masterDatabase137';

export const MasterDatabaseViewer: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Semua');
  const [selectedTable, setSelectedTable] = useState<TableSchema>(MASTER_TABLES_137[0]);
  const [copied, setCopied] = useState(false);

  // Extract unique categories
  const categories = ['Semua', ...Array.from(new Set(MASTER_TABLES_137.map(t => t.category)))];

  // Filter tables
  const filteredTables = MASTER_TABLES_137.filter(t => {
    const q = searchQuery.toLowerCase();
    const matchesSearch = t.name.toLowerCase().includes(q) || 
                          t.description.toLowerCase().includes(q) ||
                          t.headers.some(h => h.toLowerCase().includes(q));
    const matchesCategory = selectedCategory === 'Semua' || t.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const handleCopyHeaders = (table: TableSchema) => {
    navigator.clipboard.writeText(table.headers.join('\t'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Overview Header */}
      <div className="bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shadow-2xs">
            <Database size={22} />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900">
              Master Skema Database ({MASTER_TABLES_137.length} Lembar Tabel)
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Struktur tabel standar Google Spreadsheet produksi SI-SEKOLAH & ERP Rombel KTCT
            </p>
          </div>
        </div>

        <div className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200/70 font-mono">
          ID: 1GM1G3objUiH7gLrW...
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-8 relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Cari nama tabel, deskripsi, atau nama field header..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200/80 rounded-2xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div className="md:col-span-4">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-white border border-slate-200/80 rounded-2xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Layout Split: Table List & Table Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Table List Column */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-4 shadow-xs space-y-2 max-h-[640px] overflow-y-auto">
          <div className="flex items-center justify-between px-2 pb-2 border-b border-slate-100 text-xs font-bold text-slate-500">
            <span>Daftar Sheet ({filteredTables.length})</span>
            <span>Kategori</span>
          </div>

          <div className="space-y-1">
            {filteredTables.map((tbl) => {
              const isSelected = selectedTable.id === tbl.id && selectedTable.name === tbl.name;
              return (
                <button
                  key={`${tbl.id}-${tbl.name}`}
                  onClick={() => setSelectedTable(tbl)}
                  className={`w-full p-3 rounded-2xl text-left text-xs transition-all flex items-center justify-between cursor-pointer border ${
                    isSelected
                      ? 'bg-indigo-50/80 border-indigo-300 text-indigo-950 font-bold shadow-2xs'
                      : 'bg-white hover:bg-slate-50 border-slate-100 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 pr-2">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 text-xs ${
                      isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}>
                      <Table size={13} />
                    </div>
                    <div className="truncate">
                      <p className="font-bold text-slate-900 leading-tight truncate">
                        {tbl.name}
                      </p>
                      <p className="text-[10px] text-slate-400 truncate mt-0.5">
                        {tbl.headers.length} Kolom · PK: {tbl.primaryKey}
                      </p>
                    </div>
                  </div>

                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 font-semibold flex-shrink-0">
                    {tbl.category.split('.')[0] || 'Modul'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Table Detail Column */}
        <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200/80 p-6 shadow-xs space-y-5">
          {selectedTable ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold text-indigo-600 mb-1">
                    <span>{selectedTable.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>Tabel #{selectedTable.id}</span>
                  </div>
                  <h3 className="text-xl font-black text-slate-900 flex items-center gap-2">
                    <span>Sheet: {selectedTable.name}</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    {selectedTable.description}
                  </p>
                </div>

                <button
                  onClick={() => handleCopyHeaders(selectedTable)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 self-start sm:self-auto border border-slate-200/80 cursor-pointer"
                  title="Salin baris header untuk ditempel ke Google Sheets"
                >
                  {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  <span>{copied ? 'Header Tersalin!' : 'Salin Header TSV'}</span>
                </button>
              </div>

              {/* Primary Key and Stats */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-indigo-50/50 rounded-2xl border border-indigo-100">
                  <span className="text-slate-500 block text-[11px] font-medium">Kunci Utama (Primary Key):</span>
                  <div className="flex items-center gap-1.5 font-bold font-mono text-indigo-700 text-sm mt-0.5">
                    <Key size={14} />
                    <span>{selectedTable.primaryKey}</span>
                  </div>
                </div>

                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80">
                  <span className="text-slate-500 block text-[11px] font-medium">Jumlah Atribut Kolom:</span>
                  <span className="font-bold font-mono text-slate-800 text-sm mt-0.5 block">
                    {selectedTable.headers.length} Kolom Terdaftar
                  </span>
                </div>
              </div>

              {/* Columns Grid */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-700 block">
                  Daftar Header Kolom ({selectedTable.headers.length}):
                </span>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-80 overflow-y-auto p-1">
                  {selectedTable.headers.map((hdr, idx) => {
                    const isPk = hdr === selectedTable.primaryKey;
                    return (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                          isPk
                            ? 'bg-amber-50/70 border-amber-300 text-amber-950 font-bold'
                            : 'bg-slate-50/80 border-slate-200/60 text-slate-700 font-medium'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="text-[10px] font-mono text-slate-400">
                            {idx + 1}.
                          </span>
                          <span className="truncate font-mono text-[11px]">{hdr}</span>
                        </div>
                        {isPk && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-200 text-amber-800 font-bold ml-1">
                            PK
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="text-center py-12 text-slate-400 text-xs">
              Pilih tabel dari daftar di sebelah kiri untuk melihat rincian skema.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MasterDatabaseViewer;
