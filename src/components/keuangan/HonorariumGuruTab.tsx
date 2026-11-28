import React, { useState, useMemo, useEffect } from 'react';
import { 
  Users, Search, Plus, Filter, Download, DollarSign, CheckCircle2, 
  Printer, FileSpreadsheet, Calendar, UserCheck, Sparkles, X, Clock
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { exportToExcel } from '../../lib/excel';
import { getGoogleDriveDirectImageUrl } from '../../lib/utils';
import { parseNumeric } from '../../lib/keuanganNormalizers';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';

function normalizeHonorariumList(rows: any[]): any[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((h: any, idx: number) => ({
    id: h.id || h.HonorID || h.honorId || `HNR_${idx + 1}`,
    teacherId: h.teacherId || h.GuruID || h.guruId || '',
    namaGuru: String(h.namaGuru || h.NamaGuru || h.nama || '-').trim(),
    mapel: String(h.mapel || h.Mapel || h.mataPelajaran || 'Tenaga Pendidik').trim(),
    periodeBulan: String(h.periodeBulan || h.PeriodeBulan || h.bulan || '').trim(),
    jamMengajar: parseNumeric(h.jamMengajar ?? h.JamMengajar ?? 0),
    tarifPerJam: parseNumeric(h.tarifPerJam ?? h.TarifPerJam ?? 0),
    tunjanganWali: parseNumeric(h.tunjanganWali ?? h.TunjanganWali ?? 0),
    tunjanganKehadiran: parseNumeric(h.tunjanganKehadiran ?? h.TunjanganKehadiran ?? 0),
    potongan: parseNumeric(h.potongan ?? h.Potongan ?? 0),
    totalHonor: parseNumeric(h.totalHonor ?? h.TotalHonor ?? h.nominal ?? 0),
    tanggalBayar: String(h.tanggalBayar || h.TanggalBayar || h.tanggal || '').slice(0, 10),
    status: String(h.status || h.Status || 'LUNAS').trim(),
    noSlip: String(h.noSlip || h.NoSlip || h.id || `SLIP-${idx + 1}`).trim()
  }));
}

function syncHonorariumMonthlyToBku(records: any[]) {
  const paidRecords = (Array.isArray(records) ? records : []).filter((h: any) =>
    String(h.status || '').toUpperCase() === 'LUNAS' && /^\d{4}-\d{2}$/.test(String(h.periodeBulan || ''))
  );
  if (paidRecords.length === 0) return;
  // Jangan menulis ulang KAS sebelum proses tarik Google Spreadsheet selesai.
  if (!db.isCanonKeyExplicitlySet('keuangan_kas')) return;

  const grouped = new Map<string, any[]>();
  paidRecords.forEach((record: any) => {
    const period = String(record.periodeBulan);
    grouped.set(period, [...(grouped.get(period) || []), record]);
  });

  const rawKas = db.get<any>('keuangan_kas') || db.get<any>('KAS') || [];
  const kasRows = Array.isArray(rawKas) ? [...rawKas] : [];
  let changed = false;

  grouped.forEach((items, period) => {
    const total = items.reduce((sum: number, item: any) => sum + parseNumeric(item.totalHonor), 0);
    if (total <= 0) return;
    const latestDate = items.map((item: any) => String(item.tanggalBayar || '')).filter(Boolean).sort().slice(-1)[0] || `${period}-01`;
    const kasId = `KAS_HONOR_${period.replace('-', '')}`;
    const index = kasRows.findIndex((row: any) =>
      String(row.KasID || row.kasId || row.id || '').trim().toUpperCase() === kasId.toUpperCase()
    );
    const previous = index >= 0 ? kasRows[index] : {};
    const nextRow = {
      ...previous,
      KasID: kasId,
      Tanggal: latestDate,
      Kategori: 'Honorarium Guru',
      Jenis: 'KELUAR',
      Masuk: 0,
      Keluar: total,
      Nominal: total,
      Keterangan: `Rekap honorarium guru bulan ${period} (${items.length} slip/guru)`,
      Petugas: 'Bendahara Sekolah',
      Referensi: `HONORARIUM_${period.replace('-', '')}`,
      Status: 'AKTIF',
      CreatedAt: previous.CreatedAt || previous.createdAt || new Date().toISOString(),
      UpdatedAt: new Date().toISOString()
    };

    const isSame = index >= 0 &&
      parseNumeric(previous.Nominal ?? previous.nominal ?? 0) === total &&
      String(previous.Keterangan || previous.keterangan || '') === nextRow.Keterangan &&
      String(previous.Jenis || previous.jenis || '').toUpperCase() === 'KELUAR';
    if (isSame) return;
    if (index >= 0) kasRows[index] = nextRow;
    else kasRows.push(nextRow);
    changed = true;
  });

  if (changed) {
    db.set('keuangan_kas', kasRows, { skipPush: true });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'keuangan_kas' } }));
    }
  }
}

export default function HonorariumGuruTab() {
  const { teachers } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterBulan, setFilterBulan] = useState(() => new Date().toISOString().slice(0, 7));
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedTeacherId, setSelectedTeacherId] = useState('');

  // Form states (mulai dari 0 agar tidak terisi angka dummy)
  const [jamMengajar, setJamMengajar] = useState(0);
  const [tarifPerJam, setTarifPerJam] = useState(0);
  const [tunjanganWali, setTunjanganWali] = useState(0);
  const [tunjanganKehadiran, setTunjanganKehadiran] = useState(0);
  const [potongan, setPotongan] = useState(0);
  const [statusBayar, setStatusBayar] = useState('LUNAS');

  // Load honorarium records purely from Google Spreadsheet cache
  const [honorList, setHonorList] = useState<any[]>(() => {
    const saved = db.get<any>('keuangan_honorarium') || db.get<any>('HONORARIUM');
    return normalizeHonorariumList(Array.isArray(saved) ? saved : []);
  });

  useEffect(() => {
    let active = true;
    const refreshHonor = () => {
      if (!active) return;
      const saved = db.get<any>('keuangan_honorarium') || db.get<any>('HONORARIUM') || [];
      setHonorList(normalizeHonorariumList(Array.isArray(saved) ? saved : []));
    };

    pullSpecificSheetFromGas('HONORARIUM')
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          const normalized = normalizeHonorariumList(res.data);
          db.set('keuangan_honorarium', normalized, { skipPush: true });
          db.set('HONORARIUM', normalized, { skipPush: true });
          setHonorList(normalized);
        }
      })
      .catch(() => {});

    const handleCleared = () => setHonorList([]);
    window.addEventListener('erp-db-synced', refreshHonor);
    window.addEventListener('erp-keuangan-cleared', handleCleared);
    return () => {
      active = false;
      window.removeEventListener('erp-db-synced', refreshHonor);
      window.removeEventListener('erp-keuangan-cleared', handleCleared);
    };
  }, []);

  // Saat modul dibuka, data honor berubah, atau Sheet KAS selesai ditarik, sinkronkan rekap per bulan.
  useEffect(() => {
    const sync = () => syncHonorariumMonthlyToBku(honorList);
    const handleDbUpdated = (event: any) => {
      const key = event.detail?.key;
      if (!key || key === 'keuangan_kas' || key === 'KAS' || key === 'keuangan_all' || key === 'all') sync();
    };
    sync();
    window.addEventListener('erp-db-updated', handleDbUpdated);
    window.addEventListener('erp-db-synced', sync);
    return () => {
      window.removeEventListener('erp-db-updated', handleDbUpdated);
      window.removeEventListener('erp-db-synced', sync);
    };
  }, [honorList]);

  const filteredHonor = useMemo(() => {
    return honorList.filter(h => {
      const q = searchTerm.toLowerCase();
      const matchQ = !searchTerm || 
        String(h.namaGuru || '').toLowerCase().includes(q) || 
        String(h.mapel || '').toLowerCase().includes(q) || 
        String(h.noSlip || '').toLowerCase().includes(q);
      const matchB = !filterBulan || h.periodeBulan === filterBulan;
      return matchQ && matchB;
    });
  }, [honorList, searchTerm, filterBulan]);

  const summary = useMemo(() => {
    let totalNominal = 0;
    let totalJam = 0;
    filteredHonor.forEach(h => {
      totalNominal += Number(h.totalHonor) || 0;
      totalJam += Number(h.jamMengajar) || 0;
    });
    return { totalNominal, totalJam, totalGuru: filteredHonor.length };
  }, [filteredHonor]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = teachers.find(item => item.id === selectedTeacherId);
    if (!t) return;

    const total = (jamMengajar * tarifPerJam) + tunjanganWali + tunjanganKehadiran - potongan;
    if (total <= 0) {
      Swal.fire({ icon: 'warning', title: 'Nominal Tidak Valid', text: 'Total honorarium netto harus lebih dari Rp 0.' });
      return;
    }
    const newId = `HNR_${t.id}_${Date.now()}`;
    const slipNo = `SLIP-${filterBulan.replace('-', '')}-${String(honorList.length + 1).padStart(3, '0')}`;

    const newRecord = {
      id: newId,
      teacherId: t.id,
      namaGuru: t.nama || t.name,
      mapel: t.mapel || t.mataPelajaran || 'Tenaga Pendidik',
      periodeBulan: filterBulan,
      jamMengajar,
      tarifPerJam,
      tunjanganWali,
      tunjanganKehadiran,
      potongan,
      totalHonor: total,
      tanggalBayar: new Date().toISOString().slice(0, 10),
      status: statusBayar,
      noSlip: slipNo
    };

    const updated = [newRecord, ...honorList];
    setHonorList(updated);
    db.set('keuangan_honorarium', updated);
    db.set('HONORARIUM', updated, { skipPush: true });



    setIsModalOpen(false);

    Swal.fire({
      icon: 'success',
      title: 'Honorarium Berhasil Disimpan',
      text: `Slip ${slipNo} untuk ${t.nama || t.name} total Rp ${total.toLocaleString('id-ID')} telah disimpan. Rekap honorarium berstatus LUNAS akan diperbarui otomatis di Buku Kas Umum per bulan.`,
      confirmButtonColor: '#059669'
    });
  };

  const handlePrintSlip = (item: any) => {
    Swal.fire({
      title: 'Slip Honorarium Guru',
      html: `
        <div class="text-left text-xs space-y-2 border border-slate-200 p-4 rounded-xl bg-slate-50 font-mono">
          <div class="text-center font-bold text-sm border-b pb-2 mb-2 text-slate-800">
            ROMBONGAN BELAJAR KTCT TAMBORA<br>
            <span class="text-xs font-normal text-slate-500">Bukti Penerimaan Honorarium Guru</span>
          </div>
          <div class="grid grid-cols-2 gap-1 text-[11px]">
            <div>No. Slip: <b>${item.noSlip}</b></div>
            <div class="text-right">Periode: <b>${item.periodeBulan}</b></div>
            <div>Nama: <b>${item.namaGuru}</b></div>
            <div class="text-right">Bidang: <b>${item.mapel}</b></div>
          </div>
          <div class="border-t pt-2 space-y-1 text-slate-700">
            <div class="flex justify-between">
              <span>Honor Mengajar (${item.jamMengajar} Jam x Rp ${item.tarifPerJam.toLocaleString('id-ID')})</span>
              <span>Rp ${(item.jamMengajar * item.tarifPerJam).toLocaleString('id-ID')}</span>
            </div>
            <div class="flex justify-between">
              <span>Tunjangan Wali Kelas</span>
              <span>Rp ${Number(item.tunjanganWali).toLocaleString('id-ID')}</span>
            </div>
            <div class="flex justify-between">
              <span>Tunjangan Kehadiran / Kinerja</span>
              <span>Rp ${Number(item.tunjanganKehadiran).toLocaleString('id-ID')}</span>
            </div>
            ${item.potongan > 0 ? `
            <div class="flex justify-between text-rose-600">
              <span>Potongan Kasbon / Lainnya</span>
              <span>- Rp ${Number(item.potongan).toLocaleString('id-ID')}</span>
            </div>` : ''}
          </div>
          <div class="border-t border-slate-300 pt-2 flex justify-between font-black text-sm text-emerald-800">
            <span>TOTAL DITERIMA (NETTO)</span>
            <span>Rp ${Number(item.totalHonor).toLocaleString('id-ID')}</span>
          </div>
          <div class="text-right text-[10px] text-slate-400 pt-2">
            Dibayarkan pada: ${item.tanggalBayar} • Status: ${item.status}
          </div>
        </div>
      `,
      confirmButtonText: 'Cetak Dokumen',
      showCancelButton: true,
      cancelButtonText: 'Tutup',
      confirmButtonColor: '#059669',
      cancelButtonColor: '#64748b'
    }).then(res => {
      if (res.isConfirmed) {
        window.print();
      }
    });
  };

  const handleExport = () => {
    const data = filteredHonor.map((h, i) => ({
      No: i + 1,
      'No. Slip': h.noSlip,
      'Nama Guru': h.namaGuru,
      'Mata Pelajaran': h.mapel,
      'Bulan': h.periodeBulan,
      'Jam Mengajar': h.jamMengajar,
      'Honor Mengajar (Rp)': h.jamMengajar * h.tarifPerJam,
      'Tunjangan Wali (Rp)': h.tunjanganWali,
      'Tunjangan Kehadiran (Rp)': h.tunjanganKehadiran,
      'Total Netto (Rp)': h.totalHonor,
      'Tanggal Bayar': h.tanggalBayar,
      'Status': h.status
    }));
    exportToExcel(data, `Rekap_Honorarium_Guru_${filterBulan}`);
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-900 to-slate-900 text-white border border-indigo-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-indigo-300">
            <span className="text-xs font-bold uppercase tracking-wider">Total Penyaluran Honor</span>
            <DollarSign size={18} className="text-indigo-400" />
          </div>
          <div className="text-2xl font-black text-white">
            Rp {summary.totalNominal.toLocaleString('id-ID')}
          </div>
          <p className="text-[11px] text-indigo-200">Total honorarium guru periode {filterBulan}</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Guru Penerima</span>
            <UserCheck size={18} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {summary.totalGuru} Guru & Pendidik
          </div>
          <p className="text-[11px] text-slate-400">Total slip honorarium diterbitkan</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Total Jam Mengajar</span>
            <Clock size={18} className="text-blue-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {summary.totalJam} Jam Tatap Muka
          </div>
          <p className="text-[11px] text-slate-400">Akumulasi beban jam mengajar aktif</p>
        </div>
      </div>

      {/* Filter and Action Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari nama guru, mapel, atau nomor slip..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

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
            onClick={() => {
              if (teachers.length > 0) setSelectedTeacherId(teachers[0].id);
              setIsModalOpen(true);
            }}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-xs transition flex items-center gap-1.5"
          >
            <Plus size={14} />
            <span>Buat Slip Honor Guru</span>
          </button>
        </div>
      </div>

      {/* Table Honorarium */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-bold text-slate-500 uppercase">
                <th className="p-3.5 pl-4">No. Slip</th>
                <th className="p-3.5">Nama Guru / Pendidik</th>
                <th className="p-3.5">Bidang / Mapel</th>
                <th className="p-3.5 text-center">Beban Jam</th>
                <th className="p-3.5 text-right">Honor Jam</th>
                <th className="p-3.5 text-right">Tunjangan</th>
                <th className="p-3.5 text-right">Total Netto</th>
                <th className="p-3.5 pr-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredHonor.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    Belum ada data slip honorarium untuk periode bulan ini.
                  </td>
                </tr>
              ) : (
                filteredHonor.map(item => {
                  const tObj = teachers.find(t => t.id === item.teacherId);
                  const rawPhoto = tObj?.fotoUrl || (tObj as any)?.foto || (tObj as any)?.photo;
                  const directPhoto = rawPhoto ? getGoogleDriveDirectImageUrl(rawPhoto) : '';

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 pl-4 font-mono font-bold text-indigo-700 whitespace-nowrap">
                        {item.noSlip}
                      </td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                            {directPhoto ? (
                              <img src={directPhoto} alt={item.namaGuru} className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-xs font-bold text-slate-500">{item.namaGuru.charAt(0)}</span>
                            )}
                          </div>
                          <div>
                            <div className="font-black text-slate-900 text-sm">{item.namaGuru}</div>
                            <div className="text-[10px] text-slate-400 font-mono">ID: {item.teacherId}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5 font-semibold text-slate-800 whitespace-nowrap">
                        {item.mapel}
                      </td>
                      <td className="p-3.5 text-center font-mono font-bold whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800">
                          {item.jamMengajar} Jam
                        </span>
                      </td>
                      <td className="p-3.5 text-right font-mono text-slate-700 whitespace-nowrap">
                        Rp {(item.jamMengajar * item.tarifPerJam).toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right font-mono text-slate-700 whitespace-nowrap">
                        Rp {(Number(item.tunjanganWali) + Number(item.tunjanganKehadiran)).toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 text-right font-mono font-black text-emerald-700 text-sm whitespace-nowrap">
                        Rp {Number(item.totalHonor).toLocaleString('id-ID')}
                      </td>
                      <td className="p-3.5 pr-4 text-center whitespace-nowrap">
                        <button
                          onClick={() => handlePrintSlip(item)}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 text-indigo-700 border border-slate-200 hover:border-indigo-200 rounded-lg font-bold text-[11px] transition flex items-center gap-1 mx-auto"
                        >
                          <Printer size={12} />
                          <span>Slip</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Buat Slip Honor */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                <Plus size={18} className="text-indigo-600" />
                Buat Slip Honorarium Guru
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Pilih Guru / Pendidik</label>
                <select
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-indigo-500 transition"
                >
                  {teachers.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.nama || t.name} — {t.mapel || t.mataPelajaran || 'Guru'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Total Jam Mengajar</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={jamMengajar}
                    onChange={(e) => setJamMengajar(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black focus:bg-white focus:border-indigo-500 transition"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tarif per Jam (Rp)</label>
                  <input
                    type="number"
                    min="10000"
                    step="5000"
                    required
                    value={tarifPerJam}
                    onChange={(e) => setTarifPerJam(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black focus:bg-white focus:border-indigo-500 transition"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tunjangan Wali Kelas (Rp)</label>
                  <input
                    type="number"
                    min="0"
                    step="25000"
                    value={tunjanganWali}
                    onChange={(e) => setTunjanganWali(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:border-indigo-500 transition"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Tunjangan Kehadiran (Rp)</label>
                  <input
                    type="number"
                    min="0"
                    step="25000"
                    value={tunjanganKehadiran}
                    onChange={(e) => setTunjanganKehadiran(Number(e.target.value) || 0)}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:bg-white focus:border-indigo-500 transition"
                  />
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-indigo-50/80 border border-indigo-200 flex items-center justify-between font-mono">
                <span className="text-xs font-bold text-indigo-900">Total Netto:</span>
                <span className="text-base font-black text-indigo-700">
                  Rp {((jamMengajar * tarifPerJam) + tunjanganWali + tunjanganKehadiran - potongan).toLocaleString('id-ID')}
                </span>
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
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-xs transition"
                >
                  Simpan Slip Honor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
