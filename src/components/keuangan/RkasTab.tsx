import React, { useState, useMemo, useEffect } from 'react';
import { 
  FileSpreadsheet, Plus, Search, Filter, TrendingUp, TrendingDown,
  DollarSign, CheckCircle2, AlertCircle, Edit, Trash2, X, Download,
  Layers, Calendar, Sparkles
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { exportToExcel } from '../../lib/excel';
import { parseNumeric } from '../../lib/keuanganNormalizers';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';

function normalizeRkasList(rows: any[]): any[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((r: any, idx: number) => ({
    id: r.id || r.RkasID || r.rkasId || `RKS_${idx + 1}`,
    kode: String(r.kode || r.Kode || r.kodeAkun || `${idx + 1}`).trim(),
    program: String(r.program || r.Program || r.namaProgram || '').trim(),
    kegiatan: String(r.kegiatan || r.Kegiatan || r.uraianKegiatan || '').trim(),
    sumberDana: String(r.sumberDana || r.SumberDana || r.sumber || 'BOS Reguler').trim(),
    anggaran: parseNumeric(r.anggaran ?? r.Anggaran ?? r.pagu ?? 0),
    realisasi: parseNumeric(r.realisasi ?? r.Realisasi ?? 0),
    tahun: String(r.tahun || r.Tahun || r.tahunAnggaran || '2026/2027').trim(),
  }));
}

export default function RkasTab() {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSumber, setFilterSumber] = useState('');
  const [filterTahun, setFilterTahun] = useState('2026/2027');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form state (bersih tanpa nilai dummy)
  const [formKode, setFormKode] = useState('');
  const [formProgram, setFormProgram] = useState('');
  const [formKegiatan, setFormKegiatan] = useState('');
  const [formSumber, setFormSumber] = useState('BOS Reguler');
  const [formAnggaran, setFormAnggaran] = useState(0);
  const [formRealisasi, setFormRealisasi] = useState(0);

  // RKAS data loaded purely from Google Spreadsheet cache
  const [rkasList, setRkasList] = useState<any[]>(() => {
    const saved = db.get<any>('keuangan_rkas') || db.get<any>('RKAS');
    return normalizeRkasList(Array.isArray(saved) ? saved : []);
  });

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active) return;
      const saved = db.get<any>('keuangan_rkas') || db.get<any>('RKAS') || [];
      setRkasList(normalizeRkasList(Array.isArray(saved) ? saved : []));
    };

    refresh();
    pullSpecificSheetFromGas('RKAS')
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          const normalized = normalizeRkasList(res.data);
          db.set('keuangan_rkas', normalized, { skipPush: true });
          db.set('RKAS', normalized, { skipPush: true });
          refresh();
        }
      })
      .catch(() => {});

    window.addEventListener('erp-db-updated', refresh);
    window.addEventListener('erp-db-synced', refresh);
    window.addEventListener('erp-keuangan-updated', refresh);
    window.addEventListener('erp-keuangan-cleared', refresh);
    return () => {
      active = false;
      window.removeEventListener('erp-db-updated', refresh);
      window.removeEventListener('erp-db-synced', refresh);
      window.removeEventListener('erp-keuangan-updated', refresh);
      window.removeEventListener('erp-keuangan-cleared', refresh);
    };
  }, []);

  const filteredRkas = useMemo(() => {
    return rkasList.filter(item => {
      const q = searchTerm.toLowerCase();
      const matchQ = !searchTerm || 
        String(item.program || '').toLowerCase().includes(q) || 
        String(item.kegiatan || '').toLowerCase().includes(q) || 
        String(item.kode || '').toLowerCase().includes(q);
      const matchS = !filterSumber || item.sumberDana === filterSumber;
      const matchT = !filterTahun || item.tahun === filterTahun;
      return matchQ && matchS && matchT;
    });
  }, [rkasList, searchTerm, filterSumber, filterTahun]);

  const summary = useMemo(() => {
    let totAnggaran = 0;
    let totRealisasi = 0;
    filteredRkas.forEach(r => {
      totAnggaran += Number(r.anggaran) || 0;
      totRealisasi += Number(r.realisasi) || 0;
    });
    const sisa = totAnggaran - totRealisasi;
    const persentase = totAnggaran > 0 ? ((totRealisasi / totAnggaran) * 100).toFixed(1) : '0';
    return { totAnggaran, totRealisasi, sisa, persentase };
  }, [filteredRkas]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const anggaranVal = Number(formAnggaran) || 0;
    if (anggaranVal <= 0) {
      Swal.fire({ icon: 'warning', title: 'Anggaran Tidak Valid', text: 'Pagu anggaran harus lebih dari Rp 0.' });
      return;
    }
    const newItem = {
      id: `RKS_${Date.now()}`,
      kode: formKode || `0${rkasList.length + 1}.01`,
      program: formProgram,
      kegiatan: formKegiatan,
      sumberDana: formSumber,
      anggaran: anggaranVal,
      realisasi: Number(formRealisasi) || 0,
      tahun: filterTahun,
    };

    const updated = [...rkasList, newItem];
    setRkasList(updated);
    db.set('keuangan_rkas', updated);
    db.set('RKAS', updated, { skipPush: true });
    setFormKode('');
    setFormProgram('');
    setFormKegiatan('');
    setFormAnggaran(0);
    setFormRealisasi(0);
    setIsModalOpen(false);

    Swal.fire({
      icon: 'success',
      title: 'Item RKAS Berhasil Ditambahkan',
      text: `${formKegiatan} telah dicatat dalam rencana anggaran.`,
      confirmButtonColor: '#059669'
    });
  };

  const handleExport = () => {
    const data = filteredRkas.map((r, i) => ({
      No: i + 1,
      'Kode Program': r.kode,
      'Standar / Program': r.program,
      'Uraian Kegiatan': r.kegiatan,
      'Sumber Dana': r.sumberDana,
      'Tahun Anggaran': r.tahun,
      'Anggaran (Rp)': r.anggaran,
      'Realisasi (Rp)': r.realisasi,
      'Sisa Alokasi (Rp)': r.anggaran - r.realisasi,
      'Persentase Capaian': r.anggaran > 0 ? `${((r.realisasi / r.anggaran) * 100).toFixed(1)}%` : '0%'
    }));
    exportToExcel(data, `RKAS_Rombel_Tambora_${filterTahun.replace('/', '_')}`);
  };

  return (
    <div className="space-y-6">
      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Total Pagu RKAS</span>
            <DollarSign size={18} className="text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            Rp {summary.totAnggaran.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-slate-400">Total rencana belanja periode {filterTahun}</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Realisasi Serapan</span>
            <TrendingUp size={18} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700">
            Rp {summary.totRealisasi.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-slate-400">Terserap {summary.persentase}% dari total anggaran</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Sisa Pagu Anggaran</span>
            <TrendingDown size={18} className="text-blue-600" />
          </div>
          <div className="text-2xl font-black text-blue-700">
            Rp {summary.sisa.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-slate-400">Dana belum terserap / sisa alokasi</p>
        </div>

        <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-900 to-slate-900 text-white border border-indigo-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-indigo-300">
            <span className="text-xs font-bold uppercase tracking-wider">Target Capaian</span>
            <CheckCircle2 size={18} className="text-indigo-400" />
          </div>
          <div className="text-2xl font-black text-white">
            {summary.persentase}%
          </div>
          <div className="w-full bg-indigo-950 rounded-full h-2 overflow-hidden mt-1">
            <div className="bg-emerald-400 h-full rounded-full" style={{ width: `${Math.min(100, Number(summary.persentase))}%` }}></div>
          </div>
        </div>
      </div>

      {/* Filter and Action Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari program atau uraian kegiatan..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <select
            value={filterSumber}
            onChange={(e) => setFilterSumber(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="">Semua Sumber Dana</option>
            <option value="BOS Reguler">BOS Reguler</option>
            <option value="BOS Kinerja">BOS Kinerja</option>
            <option value="Yayasan / SPP">Yayasan / SPP</option>
            <option value="Bantuan Pemprov">Bantuan Pemprov</option>
          </select>

          <select
            value={filterTahun}
            onChange={(e) => setFilterTahun(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="2025/2026">TA 2025/2026</option>
            <option value="2026/2027">TA 2026/2027</option>
            <option value="2027/2028">TA 2027/2028</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleExport}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
          >
            <Download size={13} />
            <span>Ekspor Excel</span>
          </button>
          <button
            onClick={() => setIsModalOpen(true)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs transition flex items-center gap-1.5"
          >
            <Plus size={14} />
            <span>Tambah Item RKAS</span>
          </button>
        </div>
      </div>

      {/* RKAS Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-bold text-slate-500 uppercase">
                <th className="p-3.5 pl-4">Kode</th>
                <th className="p-3.5">Standar & Program</th>
                <th className="p-3.5">Uraian Kegiatan</th>
                <th className="p-3.5">Sumber Dana</th>
                <th className="p-3.5 text-right">Pagu Anggaran</th>
                <th className="p-3.5 text-right">Realisasi</th>
                <th className="p-3.5 text-right">Sisa Anggaran</th>
                <th className="p-3.5 pr-4 text-center">Serapan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredRkas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    Tidak ditemukan data rencana anggaran.
                  </td>
                </tr>
              ) : (
                filteredRkas.map(item => {
                  const sisa = (item.anggaran || 0) - (item.realisasi || 0);
                  const pct = item.anggaran > 0 ? ((item.realisasi / item.anggaran) * 100).toFixed(0) : '0';

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 pl-4 font-mono font-bold text-slate-800">
                        {item.kode}
                      </td>
                      <td className="p-3.5 font-bold text-slate-900">
                        {item.program}
                      </td>
                      <td className="p-3.5 text-slate-600">
                        {item.kegiatan}
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {item.sumberDana}
                        </span>
                      </td>
                      <td className="p-3.5 text-right font-mono font-bold text-slate-800 whitespace-nowrap">
                        Rp {Number(item.anggaran).toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right font-mono font-black text-emerald-700 whitespace-nowrap">
                        Rp {Number(item.realisasi).toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right font-mono font-bold text-blue-700 whitespace-nowrap">
                        Rp {sisa.toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 pr-4 text-center whitespace-nowrap">
                        <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black bg-emerald-100 text-emerald-800">
                          {pct}%
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Tambah RKAS */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                <Plus size={18} className="text-emerald-600" />
                Tambah Rencana Anggaran (RKAS)
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Kode Akun / Program</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: 04.02"
                    value={formKode}
                    onChange={(e) => setFormKode(e.target.value)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:border-emerald-500 transition"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Sumber Dana</label>
                  <select
                    value={formSumber}
                    onChange={(e) => setFormSumber(e.target.value)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:border-emerald-500 transition"
                  >
                    <option value="BOS Reguler">BOS Reguler</option>
                    <option value="BOS Kinerja">BOS Kinerja</option>
                    <option value="Yayasan / SPP">Yayasan / SPP</option>
                    <option value="Bantuan Pemprov">Bantuan Pemprov</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nama Standar / Program</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Pengembangan Sarana & Prasarana"
                  value={formProgram}
                  onChange={(e) => setFormProgram(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-emerald-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Uraian Rencana Kegiatan</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Pembelian Perangkat Jaringan & Server CBT"
                  value={formKegiatan}
                  onChange={(e) => setFormKegiatan(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-emerald-500 transition"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Pagu Anggaran (Rp)</label>
                  <input
                    type="number"
                    min="100000"
                    step="50000"
                    required
                    value={formAnggaran}
                    onChange={(e) => setFormAnggaran(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black focus:bg-white focus:border-emerald-500 transition"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Realisasi Saat Ini (Rp)</label>
                  <input
                    type="number"
                    min="0"
                    step="50000"
                    value={formRealisasi}
                    onChange={(e) => setFormRealisasi(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black focus:bg-white focus:border-emerald-500 transition"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-xs transition"
                >
                  Simpan RKAS
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
