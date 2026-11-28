import React, { useState, useMemo, useEffect } from 'react';
import { 
  TrendingDown, Search, Plus, Filter, Download, ArrowDownRight,
  DollarSign, CheckCircle2, FileSpreadsheet, Calendar, X, Sparkles,
  Receipt, Upload
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { exportToExcel } from '../../lib/excel';
import { parseNumeric, generateStructuredKasId } from '../../lib/keuanganNormalizers';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';

function loadRealPengeluaranFromDb(): any[] {
  const fromKas = (db.get<any>('keuangan_kas') || db.get<any>('KAS') || []).filter((k: any) => {
    const isKeluar =
      String(k.jenis || k.Jenis || '').toUpperCase() === 'KELUAR' ||
      parseNumeric(k.keluar ?? k.Keluar ?? k.kredit ?? k.Kredit ?? 0) > 0;
    if (!isKeluar) return false;
    const refUpper = String(k.referensi || k.Referensi || '').trim().toUpperCase();
    const ketStr = String(k.keterangan || k.Keterangan || '').trim();
    const kasIdUpper = String(k.id || k.KasID || '').trim().toUpperCase();
    if (
      refUpper.startsWith('TAG_') ||
      refUpper.startsWith('TGH_') ||
      kasIdUpper.startsWith('KAS_TGH_') ||
      /^Tagihan:\s*/i.test(ketStr)
    ) {
      return false;
    }
    return true;
  });

  const fromPengeluaran = (db.get<any>('keuangan_pengeluaran') || db.get<any>('PENGELUARAN') || []);
  const byKey = new Map<string, any>();

  fromKas.forEach((k: any, i: number) => {
    const id = String(k.id || k.KasID || `KAS_KK_${i + 1}`).trim();
    const ref = String(k.referensi || k.Referensi || k.noReferensi || k.KasID || id).trim();
    const item = {
      id,
      nomorRef: ref !== '-' ? ref : id,
      kategori: k.kategori || k.Kategori || 'Pengeluaran Kas',
      penerima: k.penerima || k.Penerima || '-',
      uraian: k.keterangan || k.Keterangan || k.uraian || k.Uraian || '-',
      tanggal: String(k.tanggal || k.Tanggal || '').slice(0, 10) || '-',
      nominal: parseNumeric(k.nominal ?? k.Nominal ?? k.keluar ?? k.Keluar ?? k.kredit ?? k.Kredit ?? 0),
      petugas: k.petugas || k.Petugas || 'Bendahara Sekolah'
    };
    byKey.set(id.toUpperCase(), item);
  });

  if (Array.isArray(fromPengeluaran)) {
    fromPengeluaran.forEach((p: any, i: number) => {
      const id = String(p.id || p.PengeluaranID || p.pengeluaranId || p.KasID || `PG_${i + 1}`).trim();
      const ref = String(p.referensi || p.Referensi || p.KasID || id).trim();
      const existing = byKey.get(id.toUpperCase()) || (ref !== '-' ? byKey.get(ref.toUpperCase()) : undefined);
      if (existing) return;
      byKey.set(id.toUpperCase(), {
        id,
        nomorRef: ref !== '-' ? ref : id,
        kategori: p.kategori || p.Kategori || 'Pengeluaran Kas',
        penerima: p.penerima || p.Penerima || '-',
        uraian: p.keterangan || p.Keterangan || p.uraian || p.Uraian || '-',
        tanggal: String(p.tanggal || p.Tanggal || '').slice(0, 10) || '-',
        nominal: parseNumeric(p.nominal ?? p.Nominal ?? p.keluar ?? p.Keluar ?? 0),
        petugas: p.petugas || p.Petugas || 'Bendahara Sekolah'
      });
    });
  }

  return Array.from(byKey.values()).sort((a, b) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')));
}

export default function PengeluaranSekolahTab() {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterKategori, setFilterKategori] = useState('');
  const [filterBulan, setFilterBulan] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form states (bersih tanpa nilai dummy bawaan)
  const [formKategori, setFormKategori] = useState('Operasional & ATK');
  const [formPenerima, setFormPenerima] = useState('');
  const [formNominal, setFormNominal] = useState(0);
  const [formTanggal, setFormTanggal] = useState(new Date().toISOString().slice(0, 10));
  const [formKeterangan, setFormKeterangan] = useState('');
  const [formNoBukti, setFormNoBukti] = useState('');

  // Load expenses strictly from real KAS & PENGELUARAN (zero dummy fallback)
  const [pengeluaranList, setPengeluaranList] = useState<any[]>(() => loadRealPengeluaranFromDb());

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active) return;
      setPengeluaranList(loadRealPengeluaranFromDb());
    };

    refresh();

    syncCoreSpreadsheetData().then(refresh).catch(() => {});
    pullSpecificSheetFromGas('PENGELUARAN')
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          db.set('keuangan_pengeluaran', res.data, { skipPush: true });
          db.set('PENGELUARAN', res.data, { skipPush: true });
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

  const filteredPengeluaran = useMemo(() => {
    return pengeluaranList.filter(item => {
      const q = searchTerm.toLowerCase();
      const matchQ = !searchTerm || 
        String(item.uraian || '').toLowerCase().includes(q) || 
        String(item.kategori || '').toLowerCase().includes(q) || 
        String(item.penerima || '').toLowerCase().includes(q) || 
        String(item.nomorRef || '').toLowerCase().includes(q);
      const matchK = !filterKategori || item.kategori === filterKategori;
      const matchB = !filterBulan || String(item.tanggal || '').startsWith(filterBulan);
      return matchQ && matchK && matchB;
    });
  }, [pengeluaranList, searchTerm, filterKategori, filterBulan]);

  const totalPengeluaran = useMemo(() => {
    return filteredPengeluaran.reduce((acc, curr) => acc + parseNumeric(curr.nominal), 0);
  }, [filteredPengeluaran]);

  const topKategori = useMemo(() => {
    if (filteredPengeluaran.length === 0) return '-';
    const totals = new Map<string, number>();
    filteredPengeluaran.forEach(item => {
      const cat = String(item.kategori || 'Lain-lain').trim();
      totals.set(cat, (totals.get(cat) || 0) + parseNumeric(item.nominal));
    });
    let best = '-';
    let bestAmt = -1;
    totals.forEach((amt, cat) => {
      if (amt > bestAmt) {
        bestAmt = amt;
        best = cat;
      }
    });
    return best;
  }, [filteredPengeluaran]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nom = parseNumeric(formNominal);
    if (nom <= 0) {
      Swal.fire({ icon: 'warning', title: 'Nominal Tidak Valid', text: 'Nominal pengeluaran harus lebih dari Rp 0.' });
      return;
    }

    const currentKas = db.get<any>('keuangan_kas') || db.get<any>('KAS') || [];
    const kasId = generateStructuredKasId('KELUAR', formTanggal, currentKas);
    const refText = formNoBukti.trim() || '-';
    const newItem = {
      id: kasId,
      nomorRef: refText !== '-' ? refText : kasId,
      kategori: formKategori,
      penerima: formPenerima || '-',
      uraian: formKeterangan,
      tanggal: formTanggal,
      nominal: nom,
      petugas: 'Bendahara Pengeluaran'
    };

    const nowIso = new Date().toISOString();
    const keteranganFull = formPenerima.trim()
      ? `${formKeterangan} (Penerima: ${formPenerima.trim()})`
      : formKeterangan;
    const kasItem = {
      id: kasId,
      KasID: kasId,
      Tanggal: formTanggal,
      Kategori: formKategori,
      Jenis: 'KELUAR',
      Masuk: 0,
      Keluar: nom,
      Nominal: nom,
      Debit: 0,
      Kredit: nom,
      Saldo: 0,
      Keterangan: keteranganFull,
      Petugas: 'Bendahara Pengeluaran',
      PetugasID: 'Bendahara Pengeluaran',
      Referensi: refText,
      Status: 'SUKSES',
      CreatedAt: nowIso,
      UpdatedAt: nowIso,
      tanggal: formTanggal,
      jenis: 'KELUAR',
      kategori: formKategori,
      nominal: nom,
      keterangan: keteranganFull,
      petugas: 'Bendahara Pengeluaran',
      referensi: refText
    };

    try {
      const res = await fetch('/api/keuangan/transaksi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'KAS', record: kasItem })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Gagal mencatat pengeluaran ke Sheet KAS');
      }
      setPengeluaranList([newItem, ...pengeluaranList]);
      db.set('keuangan_kas', [...currentKas, kasItem], { skipPush: true });
      db.set('KAS', [...currentKas, kasItem], { skipPush: true });
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_kas' } }));
      setFormPenerima('');
      setFormNominal(0);
      setFormKeterangan('');
      setFormNoBukti('');
      setIsModalOpen(false);

      Swal.fire({
        icon: 'success',
        title: 'Pengeluaran Berhasil Dicatat',
        text: `Pengeluaran Rp ${nom.toLocaleString('id-ID')} untuk ${formKategori} berhasil dibukukan ke Sheet KAS.`,
        confirmButtonColor: '#059669'
      });
    } catch (err: any) {
      Swal.fire({ icon: 'error', title: 'Gagal Mencatat Pengeluaran', text: err?.message || 'Gagal menghubungi server.' });
    }
  };

  const handleExport = () => {
    const data = filteredPengeluaran.map((p, i) => ({
      No: i + 1,
      'No. Bukti / Ref': p.nomorRef,
      'Kategori Belanja': p.kategori,
      'Penerima / Toko': p.penerima,
      'Uraian Pengeluaran': p.uraian,
      'Tanggal Belanja': p.tanggal,
      'Nominal (Rp)': p.nominal,
      'Petugas': p.petugas
    }));
    exportToExcel(data, `Rekap_Pengeluaran_Sekolah_${new Date().toISOString().slice(0, 10)}`);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-gradient-to-br from-rose-900 to-slate-900 text-white border border-rose-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-rose-300">
            <span className="text-xs font-bold uppercase tracking-wider">Total Pengeluaran Kas</span>
            <TrendingDown size={18} className="text-rose-400" />
          </div>
          <div className="text-2xl font-black text-white">
            Rp {totalPengeluaran.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-rose-200">Total belanja operasional sekolah terverifikasi</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Bukti Kas Keluar</span>
            <Receipt size={18} className="text-rose-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {filteredPengeluaran.length} Transaksi
          </div>
          <p className="text-[11px] text-slate-400">Tercatat nomor KK pada Buku Kas Umum</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Alokasi Utama Belanja</span>
            <FileSpreadsheet size={18} className="text-amber-600" />
          </div>
          <div className="text-xl font-black text-slate-900 truncate">
            {topKategori}
          </div>
          <p className="text-[11px] text-slate-400">Berdasarkan data pengeluaran aktual</p>
        </div>
      </div>

      {/* Filter and Action Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari uraian pengeluaran, nomor KK, toko..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            />
          </div>

          <select
            value={filterKategori}
            onChange={(e) => setFilterKategori(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="">Semua Kategori Belanja</option>
            <option value="Operasional & ATK">Operasional & ATK</option>
            <option value="Honorarium Guru">Honorarium Guru</option>
            <option value="Langganan Daya & Jasa">Langganan Daya & Jasa</option>
            <option value="Pemeliharaan Sarpras">Pemeliharaan Sarpras</option>
            <option value="Kegiatan Kesiswaan & Ujian">Kegiatan Kesiswaan & Ujian</option>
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
            className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-xs transition flex items-center gap-1.5"
          >
            <Plus size={14} />
            <span>Catat Pengeluaran Baru</span>
          </button>
        </div>
      </div>

      {/* Table Pengeluaran */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-bold text-slate-500 uppercase">
                <th className="p-3.5 pl-4">No. KK / Ref</th>
                <th className="p-3.5">Tanggal</th>
                <th className="p-3.5">Kategori</th>
                <th className="p-3.5">Penerima / Rekanan</th>
                <th className="p-3.5">Uraian Pengeluaran</th>
                <th className="p-3.5 text-right">Nominal (Rp)</th>
                <th className="p-3.5 pr-4 text-center">Petugas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredPengeluaran.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    Tidak ditemukan data pengeluaran kas.
                  </td>
                </tr>
              ) : (
                filteredPengeluaran.map(item => (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition">
                    <td className="p-3.5 pl-4 font-mono font-bold text-rose-800 whitespace-nowrap">
                      {item.nomorRef}
                    </td>
                    <td className="p-3.5 font-mono text-slate-600 whitespace-nowrap">
                      {item.tanggal}
                    </td>
                    <td className="p-3.5 whitespace-nowrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                        {item.kategori}
                      </span>
                    </td>
                    <td className="p-3.5 font-semibold text-slate-800">
                      {item.penerima}
                    </td>
                    <td className="p-3.5 font-bold text-slate-900">
                      {item.uraian}
                    </td>
                    <td className="p-3.5 text-right font-mono font-black text-rose-700 text-sm whitespace-nowrap">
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

      {/* Modal Catat Pengeluaran */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                <Plus size={18} className="text-rose-600" />
                Catat Pengeluaran Kas (KK)
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Kategori Belanja</label>
                  <select
                    value={formKategori}
                    onChange={(e) => setFormKategori(e.target.value)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-rose-500 transition"
                  >
                    <option value="Operasional & ATK">Operasional & ATK</option>
                    <option value="Honorarium Guru">Honorarium Guru</option>
                    <option value="Langganan Daya & Jasa">Langganan Daya & Jasa</option>
                    <option value="Pemeliharaan Sarpras">Pemeliharaan Sarpras</option>
                    <option value="Kegiatan Kesiswaan & Ujian">Kegiatan Kesiswaan & Ujian</option>
                    <option value="Konsumsi & Rapat">Konsumsi & Rapat</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Belanja</label>
                  <input
                    type="date"
                    required
                    value={formTanggal}
                    onChange={(e) => setFormTanggal(e.target.value)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:border-rose-500 transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Penerima Dana / Nama Toko</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Toko Buku Gramedia / Guru Pengajar"
                  value={formPenerima}
                  onChange={(e) => setFormPenerima(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-rose-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nominal Pengeluaran (Rp)</label>
                <input
                  type="number"
                  min="1000"
                  step="5000"
                  required
                  value={formNominal}
                  onChange={(e) => setFormNominal(Number(e.target.value) || 0)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black focus:bg-white focus:border-rose-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Uraian / Keterangan Belanja</label>
                <textarea
                  rows={2}
                  required
                  value={formKeterangan}
                  onChange={(e) => setFormKeterangan(e.target.value)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-rose-500 transition"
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
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black shadow-xs transition"
                >
                  Simpan Pengeluaran
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
