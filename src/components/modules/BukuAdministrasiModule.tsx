import React, { useState, useEffect, useMemo } from 'react';
import { 
  BookMarked, 
  Search, 
  Download, 
  Printer, 
  Plus, 
  FileText, 
  Users, 
  Building2, 
  ShieldCheck, 
  CheckCircle2,
  Calendar,
  Layers
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { exportToExcel } from '../../lib/excel';

const DAFTAR_21_BUKU = [
  { no: 1, id: 'buku-induk-siswa', nama: 'Buku Induk Siswa', kategori: 'Kesiswaan', deskripsi: 'Pencatatan nomor induk siswa, biodata lengkap, riwayat pendidikan, dan wali murid.' },
  { no: 2, id: 'buku-klapper', nama: 'Buku Klapper Siswa', kategori: 'Kesiswaan', deskripsi: 'Daftar nama siswa menurut abjad A-Z beserta nomor induk dan kelas.' },
  { no: 3, id: 'buku-induk-guru', nama: 'Buku Induk Guru & Tenaga Kependidikan', kategori: 'Kepegawaian', deskripsi: 'Data riwayat pengangkatan, ijazah, masa kerja, dan penugasan guru/staf.' },
  { no: 4, id: 'buku-mutasi-siswa', nama: 'Buku Mutasi Siswa Masuk & Keluar', kategori: 'Kesiswaan', deskripsi: 'Catatan siswa pindah masuk, pindah keluar sekolah, dan surat pengantar.' },
  { no: 5, id: 'buku-kelulusan-siswa', nama: 'Buku Kelulusan & Penyerahan Ijazah', kategori: 'Kesiswaan', deskripsi: 'Rekapitulasi nomor seri ijazah, tanggal kelulusan, dan tanda terima siswa.' },
  { no: 6, id: 'buku-prestasi-siswa', nama: 'Buku Catatan Prestasi Siswa', kategori: 'Kesiswaan', deskripsi: 'Prestasi akademik, kejuaraan olahraga, seni, dan piagam penghargaan.' },
  { no: 7, id: 'buku-leger-nilai', nama: 'Buku Leger Nilai Hasil Belajar', kategori: 'Akademik', deskripsi: 'Rekapitulasi nilai seluruh mata pelajaran per kelas per semester.' },
  { no: 8, id: 'buku-catatan-bk', nama: 'Buku Kasus & Bimbingan Konseling (BK)', kategori: 'Kesiswaan', deskripsi: 'Catatan bimbingan siswa, pembinaan masalah, dan konseling wali murid.' },
  { no: 9, id: 'buku-daftar-hadir', nama: 'Buku Daftar Hadir Siswa (Presensi KBM)', kategori: 'Akademik', deskripsi: 'Rekap kehadiran harian, sakit, izin, dan tanpa keterangan per rombel.' },
  { no: 10, id: 'buku-piket-guru', nama: 'Buku Jurnal Piket Harian Guru', kategori: 'Tata Tertib', deskripsi: 'Laporan pergantian jam, guru berhalangan hadir, dan ketertiban sekolah.' },
  { no: 11, id: 'buku-supervisi-kelas', nama: 'Buku Supervisi Akademik Kelas', kategori: 'Manajemen', deskripsi: 'Penilaian pelaksanaan pembelajaran kelas oleh Kepala Sekolah dan Pengawas.' },
  { no: 12, id: 'buku-mutasi-guru', nama: 'Buku Mutasi Guru & Staf', kategori: 'Kepegawaian', deskripsi: 'Pencatatan guru pindah tugas, pensiun, atau mutasi dinas luar.' },
  { no: 13, id: 'buku-aset-bmn', nama: 'Buku Inventaris Barang Milik Negara / Aset', kategori: 'Sarpras', deskripsi: 'Buku induk barang inventaris, register perolehan, dan kondisi barang.' },
  { no: 14, id: 'buku-inventaris-kelas', nama: 'Buku Inventarisasi Ruang Kelas', kategori: 'Sarpras', deskripsi: 'Daftar meja, kursi, papan tulis, dan perlengkapan tiap rombel.' },
  { id: 'buku-agenda-surat', no: 15, nama: 'Buku Agenda Surat Masuk & Keluar', kategori: 'Persuratan', deskripsi: 'Penomoran surat dinas resmi, asal surat, perihal, dan disposisi pimpinan.' },
  { no: 16, id: 'buku-notulen-rapat', nama: 'Buku Notulen & Risalah Rapat Dinas', kategori: 'Manajemen', deskripsi: 'Catatan pembahasan rapat dewan guru, komite, dan keputusan musyawarah.' },
  { no: 17, id: 'buku-tamu-dinas', nama: 'Buku Tamu Kedinasan & Umum', kategori: 'Pelayanan', deskripsi: 'Catatan kunjungan tamu dinas, pejabat instansi, yayasan, dan orang tua.' },
  { no: 18, id: 'buku-kunjungan-siswa', nama: 'Buku Kunjungan Perpustakaan & UKS', kategori: 'Pelayanan', deskripsi: 'Frekuensi kunjungan siswa membaca dan layanan fasilitas pendukung.' },
  { no: 19, id: 'buku-alumni', nama: 'Buku Induk Alumni Lulusan', kategori: 'Alumni', deskripsi: 'Penelusuran tamatan (tracer study), kelanjutan studi, dan dunia kerja.' },
  { no: 20, id: 'arsip-ijazah', nama: 'Buku Arsip Salinan Ijazah', kategori: 'Dokumen', deskripsi: 'Penyimpanan salinan digital ijazah dan transkrip nilai alumni.' },
  { no: 21, id: 'arsip-rapor', nama: 'Buku Arsip Rapor Tahunan', kategori: 'Akademik', deskripsi: 'Penyimpanan buku laporan hasil belajar seluruh angkatan tahunan.' }
];

interface BukuAdministrasiModuleProps {
  initialSubTab?: string;
}

export default function BukuAdministrasiModule({ initialSubTab }: BukuAdministrasiModuleProps = {}) {
  const { students, teachers } = useStore();
  const [selectedBukuId, setSelectedBukuId] = useState<string>(initialSubTab || 'buku-induk-siswa');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterKategori, setFilterKategori] = useState('Semua');

  useEffect(() => {
    if (initialSubTab && DAFTAR_21_BUKU.some(b => b.id === initialSubTab)) {
      setSelectedBukuId(initialSubTab);
    }
  }, [initialSubTab]);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [entryNama, setEntryNama] = useState('');
  const [entryNoId, setEntryNoId] = useState('');
  const [entryKelas, setEntryKelas] = useState('');
  const [entryStatus, setEntryStatus] = useState('Tercatat');
  const [refreshTick, setRefreshTick] = useState(0);

  const BUKU_SHEET_MAP: Record<string, { sheet: string; dbKey: string }> = {
    'buku-induk-siswa': { sheet: 'SISWA', dbKey: 'students' },
    'buku-klapper': { sheet: 'SISWA', dbKey: 'students' },
    'buku-induk-guru': { sheet: 'GURU', dbKey: 'teachers' },
    'buku-mutasi-siswa': { sheet: 'MUTASI_SISWA', dbKey: 'mutasi_siswa' },
    'buku-kelulusan-siswa': { sheet: 'KELULUSAN', dbKey: 'academic_graduations' },
    'buku-prestasi-siswa': { sheet: 'PRESTASI_SISWA', dbKey: 'ekskul_prestasi' },
    'buku-leger-nilai': { sheet: 'NILAI', dbKey: 'academic_grades' },
    'buku-catatan-bk': { sheet: 'BIMBINGAN', dbKey: 'bk_counselings' },
    'buku-daftar-hadir': { sheet: 'ABSENSI', dbKey: 'absensi' },
    'buku-piket-guru': { sheet: 'PIKET_GURU', dbKey: 'piket_guru' },
    'buku-supervisi-kelas': { sheet: 'MONITORING_SUPERVISI', dbKey: 'monitoring_supervisi' },
    'buku-mutasi-guru': { sheet: 'GURU', dbKey: 'teachers' },
    'buku-aset-bmn': { sheet: 'BARANG', dbKey: 'sarpras_items' },
    'buku-inventaris-kelas': { sheet: 'SARPRAS_RUANGAN', dbKey: 'sarpras_ruangan' },
    'buku-agenda-surat': { sheet: 'SURAT_MASUK', dbKey: 'letters_incoming' },
    'buku-notulen-rapat': { sheet: 'RAPAT', dbKey: 'manajemen_rapat' },
    'buku-tamu-dinas': { sheet: 'BUKU_TAMU_GERBANG', dbKey: 'buku_tamu_gerbang' },
    'buku-kunjungan-siswa': { sheet: 'PENGUNJUNG_PERPUS', dbKey: 'PENGUNJUNG_PERPUS' },
    'buku-alumni': { sheet: 'ALUMNI', dbKey: 'alumni' },
    'arsip-ijazah': { sheet: 'ARSIP', dbKey: 'archived_documents' },
    'arsip-rapor': { sheet: 'RAPOR', dbKey: 'academic_reports' },
  };

  const activeRows = useMemo(() => {
    if (selectedBukuId === 'buku-induk-guru' || selectedBukuId === 'buku-mutasi-guru') {
      return teachers.map((t, i) => ({
        id: t.id || String(i),
        nama: t.name || t.nama || '-',
        noId: t.nip || t.nuptk || '-',
        kelas: t.role || t.jabatan || 'Guru',
        tgl: t.tmt || '-',
        status: t.status || 'Aktif',
      }));
    }
    if (selectedBukuId === 'buku-induk-siswa') {
      return students.map((s, i) => ({
        id: s.id || String(i),
        nama: s.name || s.nama || '-',
        noId: s.nisn || s.nopdkt || '-',
        kelas: `Kelas ${s.class || s.kelas || '-'}`,
        tgl: s.tanggalMasuk || '-',
        status: s.status || 'Aktif',
      }));
    }
    if (selectedBukuId === 'buku-klapper') {
      return [...students]
        .sort((a, b) => String(a.name || a.nama || '').localeCompare(String(b.name || b.nama || '')))
        .map((s, i) => ({
          id: s.id || String(i),
          nama: s.name || s.nama || '-',
          noId: s.nisn || s.nopdkt || '-',
          kelas: `Kelas ${s.class || s.kelas || '-'}`,
          tgl: s.tanggalMasuk || '-',
          status: s.status || 'Aktif',
        }));
    }
    const mapCfg = BUKU_SHEET_MAP[selectedBukuId];
    const rows = (mapCfg ? (db.get<any>(mapCfg.dbKey) || db.get<any>(mapCfg.sheet)) : []) as any[];
    if (Array.isArray(rows) && rows.length > 0) {
      return rows.map((r: any, i: number) => ({
        id: r.id || r.ID || r.ArsipID || r.MutasiID || r.KelulusanID || r.PrestasiID || r.BarangID || r.RapatID || String(i),
        nama: r.NamaSiswa || r.namaSiswa || r.NamaLengkap || r.Nama || r.NamaBarang || r.JudulRapat || r.JudulDokumen || r.NamaTamu || r.Perihal || r.NamaPrestasi || r.NamaGuru || r.perihal || '-',
        noId: r.NISN || r.nisn || r.NoPDKT || r.NoSurat || r.NomorDokumen || r.KodeBarang || r.NoSuratPindah || r.NIP || '-',
        kelas: r.Kelas || r.kelas || r.Kategori || r.Lokasi || r.Instansi_Alamat || r.Mapel || r.TahunLulus || '-',
        tgl: r.Tanggal || r.tanggal || r.TanggalMutasi || r.TanggalLulus || r.TanggalSurat || r.CreatedAt?.slice(0, 10) || '-',
        status: r.Status || r.status || r.StatusKelulusan || r.Kondisi || 'Tercatat',
      }));
    }
    return [];
  }, [selectedBukuId, students, teachers, refreshTick]);

  const filteredBukuList = DAFTAR_21_BUKU.filter(b => {
    const matchSearch = b.nama.toLowerCase().includes(searchQuery.toLowerCase()) || b.deskripsi.toLowerCase().includes(searchQuery.toLowerCase());
    const matchCat = filterKategori === 'Semua' || b.kategori === filterKategori;
    return matchSearch && matchCat;
  });

  const selectedBuku = DAFTAR_21_BUKU.find(b => b.id === selectedBukuId) || DAFTAR_21_BUKU[0];
  const activeSheetName = BUKU_SHEET_MAP[selectedBukuId]?.sheet || 'ARSIP';

  const handleCetak = () => {
    window.print();
  };

  const handleEksporExcel = () => {
    if (activeRows.length === 0) {
      Swal.fire('Data Kosong', `Belum ada baris data pada Sheet ${activeSheetName} untuk diekspor.`, 'info');
      return;
    }
    const rows = activeRows.map((item, idx) => ({
      No: idx + 1,
      Nama: item.nama,
      NomorIdentitas: item.noId,
      KelasAtauKategori: item.kelas,
      Tanggal: item.tgl,
      Status: item.status,
    }));
    exportToExcel(rows, `${selectedBuku.id.toUpperCase()}_KTCT`, selectedBuku.nama.slice(0, 30));
    Swal.fire('Berhasil!', `Berkas Excel untuk ${selectedBuku.nama} (Sheet: ${activeSheetName}) telah diunduh.`, 'success');
  };

  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryNama.trim()) return;
    const cfg = BUKU_SHEET_MAP[selectedBukuId] || { sheet: 'ARSIP', dbKey: 'archived_documents' };
    const existing = (db.get<any>(cfg.dbKey) || db.get<any>(cfg.sheet) || []) as any[];
    const today = new Date().toISOString().slice(0, 10);
    const newRec = {
      id: `BUKU_${Date.now().toString().slice(-6)}`,
      NamaSiswa: entryNama.trim(),
      Nama: entryNama.trim(),
      JudulDokumen: entryNama.trim(),
      NISN: entryNoId.trim() || '-',
      NomorDokumen: entryNoId.trim() || '-',
      Kelas: entryKelas.trim() || selectedBuku.kategori,
      Kategori: entryKelas.trim() || selectedBuku.nama,
      Tanggal: today,
      Status: entryStatus,
      CreatedAt: new Date().toISOString()
    };
    const updated = [newRec, ...(Array.isArray(existing) ? existing : [])];
    db.set(cfg.dbKey, updated);
    if (cfg.sheet !== cfg.dbKey) {
      db.set(cfg.sheet, updated, { skipPush: true });
    }
    setEntryNama('');
    setEntryNoId('');
    setEntryKelas('');
    setIsAddModalOpen(false);
    setRefreshTick(t => t + 1);
    Swal.fire('Tersimpan!', `Entri baru ${selectedBuku.nama} berhasil ditambahkan ke Sheet ${cfg.sheet}.`, 'success');
  };

  return (
    <div className="space-y-6 w-full animate-in fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shadow-2xs">
            <BookMarked size={24} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">Buku Administrasi Sekolah (21 Buku)</h1>
            <p className="text-xs text-slate-500 font-medium">
              Buku administrasi resmi standar Kemendikdasmen untuk tata kelola kesiswaan, kepegawaian, dan akademik.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleEksporExcel}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Download size={14} />
            <span>Ekspor Excel</span>
          </button>
          <button
            type="button"
            onClick={handleCetak}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Printer size={14} />
            <span>Cetak Buku</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left: 21 Books List */}
        <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="space-y-2">
            <input
              type="text"
              placeholder="Cari buku administrasi..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs"
            />
            <select
              value={filterKategori}
              onChange={(e) => setFilterKategori(e.target.value)}
              className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-700 font-medium"
            >
              <option value="Semua">Semua Kategori (21 Buku)</option>
              <option value="Kesiswaan">Kesiswaan</option>
              <option value="Akademik">Akademik</option>
              <option value="Kepegawaian">Kepegawaian</option>
              <option value="Sarpras">Sarpras</option>
              <option value="Manajemen">Manajemen</option>
              <option value="Persuratan">Persuratan</option>
            </select>
          </div>

          <div className="space-y-1 max-h-[500px] overflow-y-auto pr-1">
            {filteredBukuList.map(buku => (
              <button
                key={buku.id}
                onClick={() => setSelectedBukuId(buku.id)}
                className={`w-full p-2.5 rounded-xl text-left transition flex items-center justify-between text-xs ${
                  selectedBukuId === buku.id
                    ? 'bg-indigo-600 text-white font-bold shadow-xs'
                    : 'hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <span className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-mono shrink-0 ${
                    selectedBukuId === buku.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {buku.no}
                  </span>
                  <span className="truncate">{buku.nama}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Right: Active Book Detail & Data Sheet View */}
        <div className="lg:col-span-3 bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-100">
            <div>
              <span className="text-[10px] font-black uppercase text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-md border border-indigo-100">
                BUKU #{selectedBuku.no} &bull; {selectedBuku.kategori}
              </span>
              <span className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 ml-1">
                Sheet: {activeSheetName}
              </span>
              <h2 className="text-lg font-black text-slate-900 mt-1">{selectedBuku.nama}</h2>
              <p className="text-xs text-slate-500 mt-0.5">{selectedBuku.deskripsi}</p>
            </div>

            <button
              onClick={() => setIsAddModalOpen(true)}
              className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border border-indigo-200 cursor-pointer"
            >
              <Plus size={14} />
              <span>+ Entri Baris Baru</span>
            </button>
          </div>

          {/* Sample Interactive Table based on active book */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200 text-[10px] uppercase">
                <tr>
                  <th className="p-3 pl-4">No</th>
                  <th className="p-3">Nama Lengkap</th>
                  <th className="p-3">Nomor Identitas (NISN / NIP)</th>
                  <th className="p-3">Kelas / Jabatan</th>
                  <th className="p-3">Tanggal Pencatatan</th>
                  <th className="p-3 text-center">Status Berkas</th>
                  <th className="p-3 pr-4 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {activeRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      Belum ada data tercatat di Google Spreadsheet untuk {selectedBuku.nama}.
                    </td>
                  </tr>
                ) : (
                  activeRows.slice(0, 50).map((item, idx) => (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition">
                      <td className="p-3 pl-4 font-mono font-bold text-slate-600">{idx + 1}</td>
                      <td className="p-3 font-bold text-slate-900">{item.nama}</td>
                      <td className="p-3 font-mono text-indigo-700 font-bold">{item.noId}</td>
                      <td className="p-3 text-slate-700">{item.kelas}</td>
                      <td className="p-3 text-slate-500 font-mono text-[11px]">{item.tgl}</td>
                      <td className="p-3 text-center">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {item.status}
                        </span>
                      </td>
                      <td className="p-3 pr-4 text-center">
                        <button
                          onClick={() => Swal.fire('Rincian Entri', `Data: ${item.nama} (${item.noId})`, 'info')}
                          className="text-xs font-bold text-indigo-600 hover:text-indigo-800"
                        >
                          Detail
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {isAddModalOpen && (
        <div className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-slate-900">Tambah Entri: {selectedBuku.nama}</h3>
            <p className="text-[11px] text-slate-500">Data akan langsung disimpan & disinkronkan ke Sheet <code className="font-mono font-bold text-indigo-600">{activeSheetName}</code>.</p>
            <form onSubmit={handleSaveEntry} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nama / Judul Item *</label>
                <input
                  type="text"
                  required
                  value={entryNama}
                  onChange={(e) => setEntryNama(e.target.value)}
                  placeholder="Nama siswa, guru, aset, atau perihal surat..."
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nomor Identitas / Dokumen (NISN/NIP/No. Surat)</label>
                <input
                  type="text"
                  value={entryNoId}
                  onChange={(e) => setEntryNoId(e.target.value)}
                  placeholder="Opsional..."
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Kelas / Unit / Kategori</label>
                <input
                  type="text"
                  value={entryKelas}
                  onChange={(e) => setEntryKelas(e.target.value)}
                  placeholder="Contoh: Kelas 8A / Umum"
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Status</label>
                <select
                  value={entryStatus}
                  onChange={(e) => setEntryStatus(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                >
                  <option value="Tercatat">Tercatat</option>
                  <option value="Aktif">Aktif</option>
                  <option value="Terverifikasi">Terverifikasi</option>
                </select>
              </div>
              <div className="flex gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="flex-1 py-2.5 bg-slate-100 text-slate-700 rounded-xl font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  Simpan ke Sheet
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
