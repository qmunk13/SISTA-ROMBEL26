import React, { useState, useMemo, useEffect } from 'react';
import { 
  CreditCard, Search, Plus, ArrowUpRight, ArrowDownRight, 
  Wallet, RefreshCw, CheckCircle2, AlertCircle, Sparkles, Filter, 
  RotateCcw, ShieldCheck, QrCode, Smartphone, Store
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import StudentPhoto from '../akademik/StudentPhoto';
import { formatClassLabel } from '../../lib/utils';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';

export interface EMoneyTransaction {
  id: string;
  tanggal: string;
  siswaId: string;
  namaSiswa: string;
  kelas: string;
  tipe: 'TOPUP' | 'PAYMENT' | 'REFUND';
  merchant: string;
  nominal: number;
  saldoSebelum: number;
  saldoSesudah: number;
  petugas: string;
  keterangan: string;
}

export default function EMoneyTab() {
  const { students } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterTipe, setFilterTipe] = useState('');
  const [isTopUpOpen, setIsTopUpOpen] = useState(false);
  const [selectedSiswaId, setSelectedSiswaId] = useState('');
  const [topUpNominal, setTopUpNominal] = useState(0);
  const [topUpMetode, setTopUpMetode] = useState('TUNAI');
  const [topUpCatatan, setTopUpCatatan] = useState('');

  // Load EMoney transactions from Google Spreadsheet cache
  const [transactions, setTransactions] = useState<EMoneyTransaction[]>(() => {
    const saved = db.get<EMoneyTransaction>('keuangan_emoney') || db.get<EMoneyTransaction>('E_MONEY') || [];
    return Array.isArray(saved) ? saved : [];
  });

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!active) return;
      const saved = db.get<EMoneyTransaction>('keuangan_emoney') || db.get<EMoneyTransaction>('E_MONEY') || [];
      setTransactions(Array.isArray(saved) ? saved : []);
    };

    pullSpecificSheetFromGas('E_MONEY')
      .then((res) => {
        if (active && res.success && Array.isArray(res.data)) {
          db.set('keuangan_emoney', res.data, { skipPush: true });
          db.set('E_MONEY', res.data, { skipPush: true });
          setTransactions(res.data);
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

  const saveTransactions = (newTxList: EMoneyTransaction[]) => {
    setTransactions(newTxList);
    db.set('keuangan_emoney', newTxList);
    db.set('E_MONEY', newTxList, { skipPush: true });
  };

  // Calculate balances per student
  const studentBalances = useMemo(() => {
    const balances: Record<string, number> = {};
    transactions.forEach(tx => {
      const current = balances[tx.siswaId] || 0;
      if (tx.tipe === 'TOPUP' || tx.tipe === 'REFUND') {
        balances[tx.siswaId] = current + tx.nominal;
      } else {
        balances[tx.siswaId] = Math.max(0, current - tx.nominal);
      }
    });
    return balances;
  }, [transactions]);

  const activeStudents = useMemo(() => {
    return students.filter(s => {
      const st = String(s.status || '').toLowerCase();
      return st === 'aktif' || !st;
    });
  }, [students]);

  const availableClasses = useMemo(() => {
    const setCls = new Set<string>();
    activeStudents.forEach(s => {
      if (s.class) setCls.add(s.class);
    });
    return Array.from(setCls).sort();
  }, [activeStudents]);

  const filteredStudents = useMemo(() => {
    return activeStudents.filter(s => {
      if (filterKelas && s.class !== filterKelas) return false;
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matchName = String(s.name || '').toLowerCase().includes(q);
        const matchNopdkt = String(s.nopdkt || s.nis || '').toLowerCase().includes(q);
        if (!matchName && !matchNopdkt) return false;
      }
      return true;
    });
  }, [activeStudents, filterKelas, searchTerm]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter(tx => {
      if (filterTipe && tx.tipe !== filterTipe) return false;
      if (filterKelas && tx.kelas !== filterKelas) return false;
      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matchName = tx.namaSiswa.toLowerCase().includes(q);
        const matchId = tx.id.toLowerCase().includes(q);
        if (!matchName && !matchId) return false;
      }
      return true;
    });
  }, [transactions, filterTipe, filterKelas, searchTerm]);

  // Statistics
  const totalBalanceAll = useMemo(() => {
    return Object.values(studentBalances).reduce((acc, b) => acc + b, 0);
  }, [studentBalances]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const totalTopUpToday = useMemo(() => {
    return transactions
      .filter(tx => tx.tanggal === todayStr && tx.tipe === 'TOPUP')
      .reduce((acc, tx) => acc + tx.nominal, 0);
  }, [transactions, todayStr]);

  const totalBelanjaToday = useMemo(() => {
    return transactions
      .filter(tx => tx.tanggal === todayStr && tx.tipe === 'PAYMENT')
      .reduce((acc, tx) => acc + tx.nominal, 0);
  }, [transactions, todayStr]);

  const handleProcessTopUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSiswaId) {
      Swal.fire('Pilih Siswa', 'Silakan pilih siswa yang akan menerima top-up e-money.', 'warning');
      return;
    }
    if (topUpNominal <= 0) {
      Swal.fire('Nominal Tidak Valid', 'Nominal top-up harus lebih dari Rp 0.', 'warning');
      return;
    }

    const st = students.find(s => s.id === selectedSiswaId);
    if (!st) return;

    const currentBal = studentBalances[st.id] || 0;
    const newBal = currentBal + topUpNominal;
    const cleanNopdkt = st.nopdkt || st.nis || 'EMN';
    const txId = `EMN_${cleanNopdkt}_${String(transactions.length + 1).padStart(3, '0')}`;

    const newTx: EMoneyTransaction = {
      id: txId,
      tanggal: new Date().toISOString().slice(0, 10),
      siswaId: st.id,
      namaSiswa: st.name,
      kelas: st.class || 'Kelas 4',
      tipe: 'TOPUP',
      merchant: `Top-up Kasir (${topUpMetode})`,
      nominal: topUpNominal,
      saldoSebelum: currentBal,
      saldoSesudah: newBal,
      petugas: 'Kasir Keuangan',
      keterangan: topUpCatatan || `Isi ulang saldo kartu via ${topUpMetode}`
    };

    saveTransactions([newTx, ...transactions]);
    setIsTopUpOpen(false);
    setSelectedSiswaId('');
    setTopUpCatatan('');

    Swal.fire({
      icon: 'success',
      title: 'Top-Up Berhasil!',
      html: `Saldo E-Money <b>${st.name}</b> bertambah <b>Rp ${topUpNominal.toLocaleString('id-ID')}</b>.<br>Saldo baru: <b>Rp ${newBal.toLocaleString('id-ID')}</b>.`,
      timer: 2000,
      showConfirmButton: false
    });
  };

  const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-gradient-to-br from-indigo-900 to-slate-900 text-white p-5 rounded-3xl border border-indigo-700/50 shadow-lg relative overflow-hidden">
          <div className="flex items-center justify-between pb-3">
            <span className="text-xs font-bold text-indigo-300">Total Saldo E-Money Siswa</span>
            <div className="w-9 h-9 rounded-2xl bg-indigo-500/20 text-indigo-300 flex items-center justify-center">
              <Wallet size={18} />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-white">
            {fmtRp(totalBalanceAll)}
          </div>
          <p className="text-[11px] text-indigo-300/80 mt-1">Saldo aktif mengendap di kartu siswa</p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between pb-3">
            <span className="text-xs font-bold text-slate-500">Top-Up Hari Ini</span>
            <div className="w-9 h-9 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowUpRight size={18} />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-emerald-600">
            {fmtRp(totalTopUpToday)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Penerimaan dana isi ulang kartu</p>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between pb-3">
            <span className="text-xs font-bold text-slate-500">Belanja Kantin / Tap Hari Ini</span>
            <div className="w-9 h-9 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Store size={18} />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono text-blue-600">
            {fmtRp(totalBelanjaToday)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Transaksi pembelanjaan non-tunai</p>
        </div>
      </div>

      {/* Action Header & Filter */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari siswa atau ID transaksi e-money..."
              className="w-full pl-9 pr-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500"
            />
          </div>

          <select
            value={filterKelas}
            onChange={(e) => setFilterKelas(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
          >
            <option value="">Semua Kelas</option>
            {availableClasses.map(c => (
              <option key={c} value={c}>{formatClassLabel(c)}</option>
            ))}
          </select>

          <select
            value={filterTipe}
            onChange={(e) => setFilterTipe(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
          >
            <option value="">Semua Jenis Transaksi</option>
            <option value="TOPUP">Isi Ulang (Top-up)</option>
            <option value="PAYMENT">Belanja Kantin (Payment)</option>
            <option value="REFUND">Pengembalian (Refund)</option>
          </select>
        </div>

        <button
          onClick={() => setIsTopUpOpen(true)}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-xs transition flex items-center gap-1.5 active:scale-95 shrink-0"
        >
          <Plus size={15} />
          <span>+ Top-Up E-Money</span>
        </button>
      </div>

      {/* Student E-Money Cards Overview */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <CreditCard size={16} className="text-indigo-600" />
            <span>Kartu Digital & Saldo Siswa ({filteredStudents.length} Siswa)</span>
          </h3>
          <span className="text-[11px] text-slate-500">Mendukung tap barcode & kartu RFID</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredStudents.slice(0, 9).map(st => {
            const bal = studentBalances[st.id] || 0;
            return (
              <div 
                key={st.id} 
                className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-xs transition space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <StudentPhoto student={st} name={st.name} size="sm" shape="rounded" className="w-10 h-10 border border-slate-200 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-black text-slate-900 text-xs truncate">{st.name}</div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {st.class || '-'} • {st.nopdkt || st.nis || 'NIS -'}
                      </div>
                    </div>
                  </div>
                  <span className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600 shrink-0">
                    <QrCode size={16} />
                  </span>
                </div>

                <div className="p-2.5 bg-slate-50 rounded-xl flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-500">Saldo Kartu:</span>
                  <span className="text-sm font-mono font-black text-indigo-700">{fmtRp(bal)}</span>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={() => {
                      setSelectedSiswaId(st.id);
                      setIsTopUpOpen(true);
                    }}
                    className="flex-1 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1"
                  >
                    <Plus size={12} />
                    <span>Top Up</span>
                  </button>
                  <button
                    onClick={() => {
                      Swal.fire({
                        title: 'Kartu E-Money Digital',
                        html: `
                          <div class="p-4 bg-gradient-to-tr from-indigo-900 to-slate-900 text-white rounded-2xl text-left space-y-3">
                            <div class="flex justify-between items-center text-xs">
                              <span class="font-bold text-indigo-300">ROMBEL KTCT TAMBORA</span>
                              <span class="font-mono text-[10px]">SMART CARD</span>
                            </div>
                            <div class="pt-2 font-mono text-sm tracking-wider font-black">
                              ${st.nopdkt || st.nis || 'ID CARD'}
                            </div>
                            <div class="flex justify-between items-end text-xs pt-2">
                              <div>
                                <span class="text-[9px] text-slate-400 block">NAMA SISWA:</span>
                                <span class="font-bold text-white">${st.name}</span>
                              </div>
                              <div class="text-right">
                                <span class="text-[9px] text-slate-400 block">SALDO:</span>
                                <span class="font-bold text-emerald-400">Rp ${bal.toLocaleString('id-ID')}</span>
                              </div>
                            </div>
                          </div>
                        `,
                        confirmButtonText: 'Tutup',
                        confirmButtonColor: '#4f46e5'
                      });
                    }}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition"
                  >
                    Lihat Kartu
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Transaction History Table */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
            Riwayat Mutasi & Transaksi Tap E-Money ({filteredTransactions.length})
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[700px]">
            <thead className="bg-slate-50 text-slate-600 uppercase font-black text-[10px] border-b border-slate-200 tracking-wider">
              <tr>
                <th className="p-3.5 pl-4">ID & Tanggal</th>
                <th className="p-3.5">Nama Siswa</th>
                <th className="p-3.5">Jenis</th>
                <th className="p-3.5">Merchant / Kasir</th>
                <th className="p-3.5 text-right">Nominal</th>
                <th className="p-3.5 text-right">Saldo Sesudah</th>
                <th className="p-3.5 pr-4">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400 space-y-2">
                    <CreditCard size={32} className="mx-auto text-slate-300" />
                    <p className="font-bold text-slate-700">Belum Ada Transaksi E-Money</p>
                    <p className="text-xs text-slate-400">Gunakan tombol "+ Top-Up E-Money" untuk mengisi saldo siswa.</p>
                  </td>
                </tr>
              ) : (
                filteredTransactions.map(tx => (
                  <tr key={tx.id} className="hover:bg-slate-50/80 transition">
                    <td className="p-3.5 pl-4 font-mono">
                      <div className="font-bold text-slate-900">{tx.tanggal}</div>
                      <div className="text-[10px] text-slate-400">{tx.id}</div>
                    </td>
                    <td className="p-3.5">
                      <div className="font-black text-slate-900">{tx.namaSiswa}</div>
                      <div className="text-[10px] text-slate-400">{tx.kelas}</div>
                    </td>
                    <td className="p-3.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        tx.tipe === 'TOPUP' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'
                      }`}>
                        {tx.tipe === 'TOPUP' ? 'ISI ULANG' : 'TAP BELANJA'}
                      </span>
                    </td>
                    <td className="p-3.5 font-bold text-slate-800">{tx.merchant}</td>
                    <td className={`p-3.5 text-right font-mono font-black ${
                      tx.tipe === 'TOPUP' ? 'text-emerald-700' : 'text-slate-900'
                    }`}>
                      {tx.tipe === 'TOPUP' ? '+' : '-'}{fmtRp(tx.nominal)}
                    </td>
                    <td className="p-3.5 text-right font-mono font-bold text-indigo-700">{fmtRp(tx.saldoSesudah)}</td>
                    <td className="p-3.5 pr-4 text-slate-500">{tx.keterangan || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top Up Modal */}
      {isTopUpOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  <CreditCard size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Top-Up Saldo E-Money</h3>
                  <p className="text-[11px] text-slate-500">Pengisian saldo dompet digital non-tunai siswa</p>
                </div>
              </div>
              <button onClick={() => setIsTopUpOpen(false)} className="text-slate-400 hover:text-slate-700">✕</button>
            </div>

            <form onSubmit={handleProcessTopUp} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Pilih Siswa *</label>
                <select
                  required
                  value={selectedSiswaId}
                  onChange={(e) => setSelectedSiswaId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                >
                  <option value="">-- Pilih Siswa Penerima Saldo --</option>
                  {activeStudents.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.class}) — Saldo Saat Ini: {fmtRp(studentBalances[s.id] || 0)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nominal Top-Up (Rp) *</label>
                <div className="grid grid-cols-3 gap-1.5 pb-2">
                  {[10000, 20000, 50000, 100000, 150000, 200000].map(nom => (
                    <button
                      key={nom}
                      type="button"
                      onClick={() => setTopUpNominal(nom)}
                      className={`py-1.5 rounded-lg text-xs font-bold transition border ${
                        topUpNominal === nom ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {fmtRp(nom)}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min="1000"
                  step="1000"
                  value={topUpNominal}
                  onChange={(e) => setTopUpNominal(Number(e.target.value) || 0)}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Metode Pembayaran</label>
                <select
                  value={topUpMetode}
                  onChange={(e) => setTopUpMetode(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900"
                >
                  <option value="TUNAI">Tunai di Kasir</option>
                  <option value="TRANSFER">Transfer Bank</option>
                  <option value="QRIS">QRIS Statis/Dinamis</option>
                  <option value="TABUNGAN">Debet dari Tabungan Siswa</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Catatan Tambahan (Opsional)</label>
                <input
                  type="text"
                  value={topUpCatatan}
                  onChange={(e) => setTopUpCatatan(e.target.value)}
                  placeholder="Contoh: Titipan orang tua"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsTopUpOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-200 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black shadow-xs transition"
                >
                  Proses Top-Up
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
