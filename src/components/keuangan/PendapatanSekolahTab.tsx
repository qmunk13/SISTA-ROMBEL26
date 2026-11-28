import React, { useState, useMemo, useEffect } from 'react';
import { 
  TrendingUp, Search, Plus, Filter, Download, ArrowUpRight,
  DollarSign, CheckCircle2, FileSpreadsheet, Calendar, X, Sparkles
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { exportToExcel } from '../../lib/excel';
import { parseNumeric, generateStructuredKasId } from '../../lib/keuanganNormalizers';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';

function loadRealPendapatanFromDb(): any[] {
  const fromKas = (db.get<any>('keuangan_kas') || db.get<any>('KAS') || []).filter(
    (k: any) => String(k.jenis || k.Jenis || '').toUpperCase() === 'MASUK' || parseNumeric(k.masuk ?? k.Masuk ?? k.debit ?? k.Debit ?? 0) > 0
  );
  const fromPendapatan = (db.get<any>('keuangan_pendapatan') || db.get<any>('PENDAPATAN') || []);
  const byKey = new Map<string, any>();

  fromKas.forEach((k: any, i: number) => {
    const id = String(k.id || k.KasID || `KAS_KM_${i + 1}`).trim();
    const ref = String(k.referensi || k.Referensi || k.noReferensi || k.KasID || id).trim();
    byKey.set(id.toUpperCase(), {
      id,
      nomorRef: ref !== '-' ? ref : id,
      sumber: k.kategori || k.Kategori || 'Pemasukan Kas',
      uraian: k.keterangan || k.Keterangan || k.uraian || k.Uraian || '-',
      tanggal: String(k.tanggal || k.Tanggal || '').slice(0, 10) || '-',
      nominal: parseNumeric(k.nominal ?? k.Nominal ?? k.masuk ?? k.Masuk ?? k.debit ?? k.Debit ?? 0),
      petugas: k.petugas || k.Petugas || 'Bendahara Sekolah'
    });
  });

  if (Array.isArray(fromPendapatan)) {
    fromPendapatan.forEach((p: any, i: number) => {
      const id = String(p.id || p.PendapatanID || p.pendapatanId || p.KasID || `PD_${i + 1}`).trim();
      const ref = String(p.referensi || p.Referensi || p.KasID || id).trim();
      const existing = byKey.get(id.toUpperCase()) || (ref !== '-' ? byKey.get(ref.toUpperCase()) : undefined);
      if (existing) return;
      byKey.set(id.toUpperCase(), {
        id,
        nomorRef: ref !== '-' ? ref : id,
        sumber: p.sumber || p.Sumber || p.kategori || p.Kategori || 'Pemasukan Kas',
        uraian: p.uraian || p.Uraian || p.keterangan || p.Keterangan || '-',
        tanggal: String(p.tanggal || p.Tanggal || '').slice(0, 10) || '-',
        nominal: parseNumeric(p.nominal ?? p.Nominal ?? p.masuk ?? p.Masuk ?? 0),
        petugas: p.petugas || p.Petugas || 'Bendahara Sekolah'
      });
    });
  }

  return Array.from(byKey.values()).sort((a, b) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')));
}

export default function PendapatanSekolahTab() {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterSumber, setFilterSumber] = useState('');
  const [filterBulan, setFilterBulan] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form states (bersih tanpa nilai dummy bawaan)
  const [formSumber, setFormSumber] = useState('Dana BOS');
  const [formNominal, setFormNominal] = useState(0);
  const [formTanggal, setFormTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [formKeterangan, setFormKeterangan] = useState('');

  // Load revenues strictly from real KAS & PENDAPATAN (zero dummy fallback)
  const [pendapatanList, setPendapatanList] = useState<any[]>(() => loadRealPendapatanFromDb());

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active) return;
      setPendapatanList(loadRealPendapatanFromDb());
    };

    refresh();

    syncCoreSpreadsheetData().then(refresh).catch(() => {});
    pullSpecificSheetFromGas('PENDAPATAN')
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          db.set('keuangan_pendapatan', res.data, { skipPush: true });
          db.set('PENDAPATAN', res.data, { skipPush: true });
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

  const filteredPendapatan = useMemo(() => {
    return pendapatanList.filter(item => {
      const q = searchTerm.toLowerCase();
      const matchQ = !searchTerm || 
        String(item.uraian || '').toLowerCase().includes(q) || 
        String(item.sumber || '').toLowerCase().includes(q) || 
        String(item.nomorRef || '').toLowerCase().includes(q);
      const matchS = !filterSumber || item.sumber === filterSumber;
      const matchB = !filterBulan || String(item.tanggal || '').startsWith(filterBulan);
      return matchQ && matchS && matchB;
    });
  }, [pendapatanList, searchTerm, filterSumber, filterBulan]);

  const totalPendapatan = useMemo(() => {
    return filteredPendapatan.reduce((acc, curr) => acc + parseNumeric(curr.nominal), 0);
  }, [filteredPendapatan]);

  const topSumber = useMemo(() => {
    if (filteredPendapatan.length === 0) return '-';
    const totals = new Map<string, number>();
    filteredPendapatan.forEach(item => {
      const src = String(item.sumber || 'Lain-lain').trim();
      totals.set(src, (totals.get(src) || 0) + parseNumeric(item.nominal));
    });
    let best = '-';
    let bestAmt = -1;
    totals.forEach((amt, src) => {
      if (amt > bestAmt) {
        bestAmt = amt;
        best = src;
      }
    });
    return best;
  }, [filteredPendapatan]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nom = parseNumeric(formNominal);
    if (nom <= 0) {
      Swal.fire({ icon: 'warning', title: 'Nominal Tidak Valid', text: 'Nominal pendapatan harus lebih dari Rp 0.' });
      return;
    }

    const currentKas = db.get<any>('keuangan_kas') || db.get<any>('KAS') || [];
    const kasId = generateStructuredKasId('MASUK', formTanggal, currentKas);
    const newItem = {
      id: kasId,
      nomorRef: kasId,
      sumber: formSumber,
      uraian: formKeterangan,
      tanggal: formTanggal,
      nominal: nom,
      petugas: 'Bendahara Sekolah'
    };

    const nowIso = new Date().toISOString();
    const kasItem = {
      id: kasId,
      KasID: kasId,
      Tanggal: formTanggal,
      Kategori: formSumber,
      Jenis: 'MASUK',
      Masuk: nom,
      Keluar: 0,
      Nominal: nom,
      Debit: nom,
      Kredit: 0,
      Saldo: 0,
      Keterangan: formKeterangan,
      Petugas: 'Bendahara Sekolah',
      PetugasID: 'Bendahara Sekolah',
      Referensi: '-',
      Status: 'SUKSES',
      CreatedAt: nowIso,
      UpdatedAt: nowIso,
      tanggal: formTanggal,
      jenis: 'MASUK',
      kategori: formSumber,
      nominal: nom,
      keterangan: formKeterangan,
      petugas: 'Bendahara Sekolah',
      referensi: '-'
    };

    try {
      const res = await fetch('/api/keuangan/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'KAS', record: kasItem })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Gagal mencatat pendapatan ke Sheet KAS');
      }
      setPendapatanList([newItem, ...pendapatanList]);
      db.set('keuangan_kas', [...currentKas, kasItem], { skipPush: true });
      db.set('KAS', [...currentKas, kasItem], { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_kas' } }));
      setFormNominal(0);
      setFormKeterangan('');
      setIsModalOpen(false);

      Swal.fire({
        icon: 'success',
        title: 'Penerimaan Pendapatan Dicatat',
        text: `Pendapatan Rp ${nom.toLocaleString('id-ID')} dari ${formSumber} berhasil dibukukan ke Sheet KAS.`,
        confirmButtonColor: '#059669'
      });
    } catch (err: any) {
      Swal.fire({ icon: 'error', title: 'Gagal Mencatat Pendapatan', text: err?.message || 'Gagal menghubungi server.' });
    }
  };

  const handleExport = () => {
    const data = filteredPendapatan.map((p, i) => ({
      No: i + 1,
      'No. Referensi': p.nomorRef,
      'Sumber Pendapatan': p.sumber,
      'Uraian Penerimaan': p.uraian,
      'Tanggal Penerimaan': p.tanggal,
      'Nominal (Rp)': p.nominal,
      'Petugas Pencatat': p.petugas
    }));
    exportToExcel(data, `Rekap_Pendapatan_Sekolah_${new Date().toISOString().slice(0, 10)}`);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-900 to-slate-900 text-white border border-emerald-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-emerald-300">
            <span className="text-xs font-bold uppercase tracking-wider">Total Pendapatan Terbukukan</span>
            <TrendingUp size={18} className="text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-white">
            Rp {totalPendapatan.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-emerald-200">Total penerimaan kas sekolah periode terpilih</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Jumlah Transaksi Masuk</span>
            <DollarSign size={18} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {filteredPendapatan.length} Transaksi
          </div>
          <p className="text-[11px] text-slate-400">Tersinkronisasi otomatis dengan Buku Kas Umum</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Pos Pendapatan Terbanyak</span>
            <FileSpreadsheet size={18} className="text-blue-600" />
          </div>
          <div className="text-xl font-black text-slate-900 truncate">
            {topSumber}
          </div>
          <p className="text-[11px] text-slate-400">Berdasarkan data pemasukan aktual</p>
        </div>
      </div>

      {/* Filter and Action Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari uraian, nomor bukti, atau sumber..."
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
            <option value="Dana BOS">Dana BOS</option>
            <option value="SPP & Iuran Belajar">SPP & Iuran Belajar</option>
            <option value="Sumbangan & Donasi">Sumbangan & Donasi</option>
            <option value="Pendaftaran Siswa Baru">Pendaftaran Siswa Baru</option>
            <option value="Bagi Hasil Kantin & Koperasi">Bagi Hasil Kantin & Koperasi</option>
          </select>

          <input
            type="month"
            value={filterBulan}
            onChange={(e) => setFilterBulan(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          />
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
            <span>Catat Pendapatan Baru</span>
          </button>
        </div>
      </div>

      {/* Table Pendapatan */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-bold text-slate-500 uppercase">
                <th className="p-3.5 pl-4">No. Bukti / Ref</th>
                <th className="p-3.5">Tanggal</th>
                <th className="p-3.5">Sumber Dana</th>
                <th className="p-3.5">Uraian Penerimaan</th>
                <th className="p-3.5 text-right">Nominal (Rp)</th>
                <th className="p-3.5 pr-4 text-center">Petugas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredPendapatan.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    Tidak ditemukan data penerimaan pendapatan.
                  </td>
                </tr>
              ) : (
                filteredPendapatan.map(item => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition">
                    <td className="p-3.5 pl-4 font-mono font-bold text-emerald-800 whitespace-nowrap">
                      {item.nomorRef}
                    </td>
                    <td className="p-3.5 font-mono text-slate-600 whitespace-nowrap">
                      {item.tanggal}
                    </td>
                    <td className="p-3.5 whitespace-nowrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {item.sumber}
                      </span>
                    </td>
                    <td className="p-3.5 font-bold text-slate-900">
                      {item.uraian}
                    </td>
                    <td className="p-3.5 text-right font-mono font-black text-emerald-700 text-sm whitespace-nowrap">
                      Rp {Number(item.nominal).toLocaleString('id-ID')}
                    </td>
                    <td className="p-3.5 pr-4 text-center text-slate-500 whitespace-nowrap">
                      {item.petugas}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Catat Pendapatan */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                <Plus size={18} className="text-emerald-600" />
                Catat Penerimaan Pendapatan
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Sumber Pendapatan</label>
                <select
                  value={formSumber}
                  onChange={(e) => setFormSumber(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-emerald-500 transition"
                >
                  <option value="Dana BOS">Dana BOS</option>
                  <option value="SPP & Iuran Belajar">SPP & Iuran Belajar</option>
                  <option value="Sumbangan & Donasi">Sumbangan & Donasi</option>
                  <option value="Pendaftaran Siswa Baru">Pendaftaran Siswa Baru</option>
                  <option value="Bagi Hasil Kantin & Koperasi">Bagi Hasil Kantin & Koperasi</option>
                  <option value="Lain-lain">Pendapatan Lain-lain</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Penerimaan</label>
                <input
                  type="date"
                  required
                  value={formTanggal}
                  onChange={(e) => setFormTanggal(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:border-emerald-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nominal Penerimaan (Rp)</label>
                <input
                  type="number"
                  min="10000"
                  step="10000"
                  required
                  value={formNominal}
                  onChange={(e) => setFormNominal(Number(e.target.value) || 0)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black focus:bg-white focus:border-emerald-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Uraian / Keterangan</label>
                <textarea
                  rows={2}
                  required
                  value={formKeterangan}
                  onChange={(e) => setFormKeterangan(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-emerald-500 transition"
                />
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
                  Simpan Penerimaan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
