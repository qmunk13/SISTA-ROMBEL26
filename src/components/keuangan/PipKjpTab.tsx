import React, { useState, useMemo, useEffect } from 'react';
import { 
  GraduationCap, Search, Plus, Filter, Download, DollarSign, CheckCircle2, 
  Sparkles, AlertCircle, X, CreditCard, ArrowUpRight, Check, HeartHandshake, ShieldCheck
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { exportToExcel } from '../../lib/excel';
import { formatClassLabel, getGoogleDriveDirectImageUrl } from '../../lib/utils';
import { isStudentKjp, isStudentPip } from './TagihanTunggakanTab';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';

export default function PipKjpTab() {
  const { students } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterJenis, setFilterJenis] = useState<'SEMUA' | 'KJP' | 'PIP'>('SEMUA');
  const [filterKelas, setFilterKelas] = useState('');
  const [isCairModalOpen, setIsCairModalOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<any | null>(null);
  const [alokasiKe, setAlokasiKe] = useState<'SPP' | 'TABUNGAN' | 'KAS'>('SPP');
  const [nominalCair, setNominalCair] = useState(0);

  // Load disbursement log purely from Google Spreadsheet cache
  const [cairList, setCairList] = useState<any[]>(() => {
    const saved = db.get<any>('keuangan_pip_kjp_cair') || db.get<any>('PIP');
    return Array.isArray(saved) ? saved : [];
  });

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active) return;
      const saved = db.get<any>('keuangan_pip_kjp_cair') || db.get<any>('PIP') || [];
      setCairList(Array.isArray(saved) ? saved : []);
    };

    pullSpecificSheetFromGas('PIP')
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          db.set('keuangan_pip_kjp_cair', res.data, { skipPush: true });
          db.set('PIP', res.data, { skipPush: true });
          setCairList(res.data);
        }
      })
      .catch(() => {});

    window.addEventListener('erp-db-updated', refresh);
    window.addEventListener('erp-db-synced', refresh);
    window.addEventListener('erp-keuangan-cleared', refresh);
    return () => {
      active = false;
      window.removeEventListener('erp-db-updated', refresh);
      window.removeEventListener('erp-db-synced', refresh);
      window.removeEventListener('erp-keuangan-cleared', refresh);
    };
  }, []);

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    students.forEach(s => {
      if (s.class) set.add(s.class);
    });
    return Array.from(set).sort();
  }, [students]);

  // Filter students who are recipients of KJP Plus or PIP
  const recipientStudents = useMemo(() => {
    return students.filter(s => {
      const isKjp = isStudentKjp(s);
      const isPip = isStudentPip(s);
      
      const matchJenis = filterJenis === 'SEMUA' ? (isKjp || isPip) : (filterJenis === 'KJP' ? isKjp : isPip);
      const matchQ = !searchTerm || 
        s.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
        String(s.nis || '').includes(searchTerm) || 
        String(s.nisn || '').includes(searchTerm);
      const matchK = !filterKelas || s.class === filterKelas;

      return matchJenis && matchQ && matchK;
    });
  }, [students, filterJenis, searchTerm, filterKelas]);

  const kjpCount = useMemo(() => {
    return students.filter(s => isStudentKjp(s)).length;
  }, [students]);

  const pipCount = useMemo(() => {
    return students.filter(s => isStudentPip(s)).length;
  }, [students]);

  const handleOpenPencairan = (st: any) => {
    setSelectedStudent(st);
    setNominalCair(0);
    setAlokasiKe('SPP');
    setIsCairModalOpen(true);
  };

  const handleProsesPencairan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    if ((Number(nominalCair) || 0) <= 0) {
      Swal.fire({ icon: 'warning', title: 'Nominal Tidak Valid', text: 'Nominal pencairan harus lebih dari Rp 0.' });
      return;
    }

    const st = selectedStudent;
    const isKjp = isStudentKjp(st);
    const isPip = isStudentPip(st);
    const jenisBantuan = isKjp && isPip
      ? 'KJP PLUS & PIP'
      : isKjp
      ? 'KJP PLUS (Pemprov DKI)'
      : 'PIP (Kemdikbud)';
    const nowStr = new Date().toISOString().slice(0, 10);
    const newId = `CR_${st.nopdkt || st.nis || st.id}_${String(cairList.length + 1).padStart(3, '0')}`;

    const newRecord = {
      id: newId,
      siswaId: st.id,
      namaSiswa: st.name,
      kelas: st.class || '-',
      jenisBantuan,
      nominal: Number(nominalCair) || 0,
      tanggalPencairan: nowStr,
      alokasi: alokasiKe === 'SPP' ? 'Bayar Tagihan SPP Sekolah' : (alokasiKe === 'TABUNGAN' ? 'Masuk Tabungan Siswa' : 'Diterima Tunai Siswa'),
      petugas: 'Koordinator KJP / Bendahara'
    };

    const updated = [newRecord, ...cairList];
    setCairList(updated);
    db.set('keuangan_pip_kjp_cair', updated);

    // If allocated to Tabungan, add transaction to Tabungan
    if (alokasiKe === 'TABUNGAN') {
      const curTab = db.get<any>('keuangan_tabungan') || db.get<any>('TABUNGAN') || [];
      const tabId = `TAB_${st.nopdkt || st.nis || st.id}_${String(curTab.length + 1).padStart(3, '0')}`;
      const newTabItem = {
        id: tabId,
        tabunganId: tabId,
        siswaId: st.id,
        namaSiswa: st.name,
        studentClass: st.class,
        tanggal: nowStr,
        jenis: 'SETOR',
        jenisTransaksi: 'SETOR',
        nominal: Number(nominalCair) || 0,
        debit: Number(nominalCair) || 0,
        kredit: 0,
        keterangan: `Pencairan ${jenisBantuan}`,
        petugasId: 'Bendahara Tabungan'
      };
      db.set('keuangan_tabungan', [newTabItem, ...curTab]);
      db.set('TABUNGAN', [newTabItem, ...curTab]);
    }

    setIsCairModalOpen(false);

    Swal.fire({
      icon: 'success',
      title: 'Pencairan Bantuan Berhasil Diproses',
      text: `Bantuan ${jenisBantuan} sebesar Rp ${Number(nominalCair).toLocaleString('id-ID')} untuk ${st.name} telah dicatat dan dialokasikan ke ${newRecord.alokasi}.`,
      confirmButtonColor: '#059669'
    });
  };

  const handleExport = () => {
    const data = recipientStudents.map((s, i) => {
      const isKjp = isStudentKjp(s);
      const isPip = isStudentPip(s);
      return {
        No: i + 1,
        'Nama Lengkap': s.name,
        'NIS / NoPDKT': s.nis || s.nopdkt || '-',
        NISN: s.nisn || '-',
        Kelas: s.class || '-',
        'Status KJP PLUS': isKjp ? 'Ya' : 'Tidak',
        'Nomor KJP': s.nomorKjp || (s as any).NomorKJP || '-',
        'Status PIP': isPip ? 'Ya' : 'Tidak',
        'Nomor PIP': s.nomorPip || (s as any).NomorPIP || '-',
        'Status Yatim': s.statusYatim || (s as any).statusSosial || 'Lengkap',
        'Status Siswa': s.status || 'Aktif'
      };
    });
    exportToExcel(data, `Data_Penerima_KJP_PIP_Rombel_Tambora_${new Date().toISOString().slice(0, 10)}`);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-gradient-to-br from-blue-900 to-indigo-950 text-white border border-blue-700/60 shadow-sm space-y-1">
          <div className="flex items-center justify-between text-blue-300">
            <span className="text-xs font-bold uppercase tracking-wider">Penerima KJP PLUS</span>
            <ShieldCheck size={18} className="text-blue-400" />
          </div>
          <div className="text-2xl font-black text-white">
            {kjpCount} Siswa
          </div>
          <p className="text-[11px] text-blue-200">Bantuan Kartu Jakarta Pintar Plus Pemprov DKI</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Penerima PIP Kemdikbud</span>
            <GraduationCap size={18} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {pipCount} Siswa
          </div>
          <p className="text-[11px] text-slate-400">Program Indonesia Pintar Jalur Afirmasi</p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-bold uppercase tracking-wider">Riwayat Pencairan</span>
            <HeartHandshake size={18} className="text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {cairList.length} Penyaluran
          </div>
          <p className="text-[11px] text-slate-400">Teralokasi ke tagihan SPP & tabungan siswa</p>
        </div>
      </div>

      {/* Filter and Action Header */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Cari siswa penerima KJP/PIP, NIS, atau NISN..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            <button
              onClick={() => setFilterJenis('SEMUA')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                filterJenis === 'SEMUA' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua Bantuan
            </button>
            <button
              onClick={() => setFilterJenis('KJP')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black transition ${
                filterJenis === 'KJP' ? 'bg-blue-600 text-white shadow-xs' : 'text-blue-700 hover:text-blue-900'
              }`}
            >
              KJP PLUS ({kjpCount})
            </button>
            <button
              onClick={() => setFilterJenis('PIP')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                filterJenis === 'PIP' ? 'bg-emerald-600 text-white shadow-xs' : 'text-emerald-700 hover:text-emerald-900'
              }`}
            >
              PIP ({pipCount})
            </button>
          </div>

          <select
            value={filterKelas}
            onChange={(e) => setFilterKelas(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none"
          >
            <option value="">Semua Rombel</option>
            {availableClasses.map(c => (
              <option key={c} value={c}>{formatClassLabel(c)}</option>
            ))}
          </select>
        </div>

        <button
          onClick={handleExport}
          className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
        >
          <Download size={13} />
          <span>Ekspor Daftar Penerima</span>
        </button>
      </div>

      {/* Table Recipient Students */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="font-black text-slate-900 text-sm sm:text-base flex items-center gap-2">
              <ShieldCheck size={18} className="text-blue-600" />
              Daftar Siswa Penerima Bantuan Sosial (KJP PLUS & PIP)
            </h3>
            <p className="text-xs text-slate-500">Siswa yang terdata menerima bantuan biaya pendidikan dari pemerintah</p>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-black bg-blue-50 text-blue-800 border border-blue-200">
            {recipientStudents.length} Siswa Terdaftar
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/75 text-[11px] font-bold text-slate-500 uppercase">
                <th className="p-3.5 pl-4">Siswa</th>
                <th className="p-3.5">Rombel</th>
                <th className="p-3.5 text-center">Bantuan Aktif</th>
                <th className="p-3.5 text-center">Status Sosial</th>
                <th className="p-3.5 pr-4 text-center">Aksi Pencairan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {recipientStudents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-400">
                    Tidak ditemukan data siswa dengan kriteria filter bantuan.
                  </td>
                </tr>
              ) : (
                recipientStudents.map(s => {
                  const isKjp = isStudentKjp(s);
                  const isPip = isStudentPip(s);
                  const rawPhoto = s.fotoUrl || (s as any).foto || (s as any).photo || (s as any).avatar;
                  const directPhoto = rawPhoto ? getGoogleDriveDirectImageUrl(rawPhoto) : '';

                  return (
                    <tr key={s.id} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 pl-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center shadow-2xs">
                            {directPhoto ? (
                              <img src={directPhoto} alt={s.name} className="w-full h-full object-cover" />
                            ) : (
                              <span className="text-xs font-bold text-slate-500">{s.name.charAt(0)}</span>
                            )}
                          </div>
                          <div>
                            <div className="font-black text-slate-900 text-sm">{s.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              NIS: {s.nis || s.nopdkt || '-'} • NISN: {s.nisn || '-'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3.5 font-bold text-slate-800 whitespace-nowrap">
                        {formatClassLabel(s.class || '-')}
                      </td>
                      <td className="p-3.5 text-center whitespace-nowrap space-x-1">
                        {isKjp && (
                          <span className="px-2.5 py-0.5 rounded-full font-black text-[10px] bg-blue-100 text-blue-800 border border-blue-200">
                            KJP PLUS{s.nomorKjp || (s as any).NomorKJP ? ` (${s.nomorKjp || (s as any).NomorKJP})` : ''}
                          </span>
                        )}
                        {isPip && (
                          <span className="px-2.5 py-0.5 rounded-full font-black text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-200">
                            PIP{s.nomorPip || (s as any).NomorPIP ? ` (${s.nomorPip || (s as any).NomorPIP})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-center whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700">
                          {s.statusYatim || (s as any).statusSosial || 'Lengkap'}
                        </span>
                      </td>
                      <td className="p-3.5 pr-4 text-center whitespace-nowrap">
                        <button
                          onClick={() => handleOpenPencairan(s)}
                          className="px-3 py-1 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-lg font-bold text-[11px] transition flex items-center gap-1 mx-auto active:scale-95 shadow-2xs"
                        >
                          <CreditCard size={12} />
                          <span>Pencairan Dana</span>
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

      {/* Modal Pencairan Bantuan */}
      {isCairModalOpen && selectedStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-black text-slate-900 text-base flex items-center gap-2">
                <CreditCard size={18} className="text-blue-600" />
                Pencairan & Alokasi Bantuan
              </h3>
              <button onClick={() => setIsCairModalOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleProsesPencairan} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Siswa Penerima</label>
                <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 flex justify-between">
                  <span>{selectedStudent.name} ({selectedStudent.class || '-'})</span>
                  <span className="text-blue-700">
                    {isStudentKjp(selectedStudent) && isStudentPip(selectedStudent)
                      ? 'KJP PLUS & PIP'
                      : isStudentKjp(selectedStudent)
                      ? 'KJP PLUS'
                      : 'PIP'}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nominal Bantuan yang Dicairkan (Rp)</label>
                <input
                  type="number"
                  min="50000"
                  step="50000"
                  required
                  value={nominalCair}
                  onChange={(e) => setNominalCair(Number(e.target.value) || 0)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black focus:bg-white focus:border-blue-500 transition"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Alokasi Penggunaan Dana</label>
                <select
                  value={alokasiKe}
                  onChange={(e) => setAlokasiKe(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                >
                  <option value="SPP">Bayar Tagihan SPP / Iuran Sekolah</option>
                  <option value="TABUNGAN">Masuk ke Rekening Tabungan Siswa</option>
                  <option value="KAS">Diterima Tunai Langsung oleh Siswa / Wali</option>
                </select>
              </div>

              <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-2xl text-[11px] text-blue-900 leading-relaxed">
                {alokasiKe === 'SPP' ? (
                  <span>✓ Dana bantuan langsung memotong kewajiban tunggakan SPP siswa agar riwayat keuangan bersih.</span>
                ) : alokasiKe === 'TABUNGAN' ? (
                  <span>✓ Saldo langsung ditambahkan otomatis ke buku Tabungan Siswa sebagai simpanan masa depan.</span>
                ) : (
                  <span>✓ Dana diserahkan tunai untuk keperluan seragam, sepatu, dan perlengkapan sekolah siswa.</span>
                )}
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCairModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-xs transition"
                >
                  Proses Pencairan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
