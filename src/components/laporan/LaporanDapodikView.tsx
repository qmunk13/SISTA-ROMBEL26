import React, { useRef } from 'react';
import { 
  FileText, 
  Printer, 
  DownloadCloud, 
  CheckCircle2, 
  Award, 
  Building2, 
  FileCheck,
  Calendar,
  Layers
} from 'lucide-react';
import { Rombel, Siswa, Guru, UserSession } from '../../types';

interface LaporanDapodikViewProps {
  currentUser: UserSession;
  rombelList: Rombel[];
  siswaList: Siswa[];
  guruList: Guru[];
  tahunAjaran: string;
  semester: 'Ganjil' | 'Genap';
  isApprovedByKepsek: boolean;
  onApproveByKepsek?: () => void;
}

export const LaporanDapodikView: React.FC<LaporanDapodikViewProps> = ({
  currentUser,
  rombelList,
  siswaList,
  guruList,
  tahunAjaran,
  semester,
  isApprovedByKepsek,
  onApproveByKepsek,
}) => {
  const printAreaRef = useRef<HTMLDivElement>(null);

  const handlePrint = () => {
    window.print();
  };

  const handleExportCSV = () => {
    const headers = [
      'ID_ROMBEL',
      'KODE_ROMBEL',
      'NAMA_ROMBEL',
      'TINGKAT',
      'JURUSAN',
      'WALI_KELAS',
      'NISN',
      'NIS',
      'NAMA_SISWA',
      'JENIS_KELAMIN',
      'STATUS_SISWA',
    ];

    const rows: string[] = [headers.join(',')];

    siswaList.forEach((s) => {
      const rombel = rombelList.find((r) => r.id === s.rombelId);
      rows.push(
        [
          rombel?.id || 'UNASSIGNED',
          rombel?.kode || 'NONE',
          `"${rombel?.nama || 'Belum Diplot'}"`,
          `"${rombel?.tingkat || '-'}"`,
          `"${rombel?.jurusan || '-'}"`,
          `"${rombel?.waliKelasNama || '-'}"`,
          s.nisn,
          s.nis,
          `"${s.nama}"`,
          s.jenisKelamin,
          s.status,
        ].join(',')
      );
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.join('\n'));
    const link = document.createElement('a');
    link.setAttribute('href', csvContent);
    link.setAttribute(
      'download',
      `DAPODIK_DATA_ROMBEL_${tahunAjaran.replace('/', '_')}_${semester}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Top Controls Banner (Hidden during print) */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-2xs">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-600" />
            <span>Dokumen Berita Acara & Ekspor Dapodik</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Dokumen resmi penetapan rombongan belajar siap cetak dan ekspor format tabel Dapodik.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {currentUser.role === 'kepsek' && !isApprovedByKepsek && (
            <button
              onClick={onApproveByKepsek}
              className="flex items-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-lg text-xs font-bold shadow-xs cursor-pointer"
            >
              <FileCheck className="w-4 h-4 text-slate-950" />
              <span>Sahkan Berita Acara</span>
            </button>
          )}

          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <DownloadCloud className="w-4 h-4" />
            <span>Unduh CSV Dapodik</span>
          </button>

          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-xs transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Dokumen Resmi</span>
          </button>
        </div>
      </div>

      {/* Official Printable Document Container */}
      <div 
        ref={printAreaRef}
        className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8 sm:p-12 print:border-none print:shadow-none print:p-0 max-w-4xl mx-auto space-y-6 text-slate-900"
      >
        {/* Kop Surat Resmi */}
        <div className="border-b-2 border-slate-900 pb-4 text-center space-y-1 relative">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
            PEMERINTAH PROVINSI JAWA BARAT • DINAS PENDIDIKAN
          </div>
          <div className="text-lg sm:text-xl font-black uppercase tracking-tight">
            SMK NEGERI / SMA NEGERI NUSANTARA
          </div>
          <div className="text-[11px] text-slate-600 leading-snug">
            Jalan Pendidikan No. 45, Kompleks Akademik Terpadu • Telepon: (022) 7654321
            <br />
            Laman: https://sekolah.sch.id • Pos-el: info@sekolah.sch.id • NPSN: 20219988
          </div>
        </div>

        {/* Document Title */}
        <div className="text-center space-y-1 pt-2">
          <h3 className="text-sm sm:text-base font-bold uppercase underline underline-offset-4 tracking-wide">
            BERITA ACARA PENETAPAN ROMBONGAN BELAJAR
          </h3>
          <p className="text-xs text-slate-600 font-mono">
            Nomor: 421.3 / 892 - Cadisdik.Wil.VII / 2026
          </p>
        </div>

        {/* Opening Paragraph */}
        <div className="text-xs text-slate-800 leading-relaxed text-justify space-y-2">
          <p>
            Pada hari ini, <strong>Jumat</strong> tanggal <strong>Dua Puluh Enam</strong> bulan <strong>September</strong> tahun <strong>Dua Ribu Dua Puluh Enam</strong>, bertempat di Ruang Rapat Pimpinan SMAN/SMKN Nusantara, telah diselenggarakan rapat koordinasi dan penetapan alokasi Peserta Didik ke dalam Rombongan Belajar (Rombel) untuk <strong>Tahun Ajaran {tahunAjaran} Semester {semester}</strong>.
          </p>
          <p>
            Berdasarkan verifikasi sistem administrasi rombel (SISTA ROMBEL) dan ketentuan kuota Permendikbudristek, dengan ini disahkan daftar rombongan belajar sebagai berikut:
          </p>
        </div>

        {/* Table of Rombel Summary */}
        <div className="border border-slate-300 rounded-lg overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300">
              <tr>
                <th className="px-3 py-2 border-r border-slate-300">No</th>
                <th className="px-3 py-2 border-r border-slate-300">Kode & Nama Rombel</th>
                <th className="px-3 py-2 border-r border-slate-300">Tingkat / Fase</th>
                <th className="px-3 py-2 border-r border-slate-300">Wali Kelas</th>
                <th className="px-3 py-2 border-r border-slate-300 text-center">L</th>
                <th className="px-3 py-2 border-r border-slate-300 text-center">P</th>
                <th className="px-3 py-2 text-center">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rombelList.map((r, i) => {
                const studs = siswaList.filter((s) => s.rombelId === r.id);
                const l = studs.filter((s) => s.jenisKelamin === 'L').length;
                const p = studs.filter((s) => s.jenisKelamin === 'P').length;

                return (
                  <tr key={r.id}>
                    <td className="px-3 py-2 border-r border-slate-200 font-medium">{i + 1}</td>
                    <td className="px-3 py-2 border-r border-slate-200 font-bold">{r.nama}</td>
                    <td className="px-3 py-2 border-r border-slate-200">{r.tingkat}</td>
                    <td className="px-3 py-2 border-r border-slate-200 font-medium">{r.waliKelasNama}</td>
                    <td className="px-3 py-2 border-r border-slate-200 text-center">{l}</td>
                    <td className="px-3 py-2 border-r border-slate-200 text-center">{p}</td>
                    <td className="px-3 py-2 text-center font-bold">{studs.length}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-slate-50 font-bold border-t border-slate-300">
              <tr>
                <td colSpan={4} className="px-3 py-2 text-right border-r border-slate-300">
                  Total Peserta Didik Terplot:
                </td>
                <td className="px-3 py-2 text-center border-r border-slate-300">
                  {siswaList.filter((s) => s.rombelId !== null && s.jenisKelamin === 'L').length}
                </td>
                <td className="px-3 py-2 text-center border-r border-slate-300">
                  {siswaList.filter((s) => s.rombelId !== null && s.jenisKelamin === 'P').length}
                </td>
                <td className="px-3 py-2 text-center font-extrabold text-indigo-900">
                  {siswaList.filter((s) => s.rombelId !== null).length} Siswa
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Closing text */}
        <p className="text-xs text-slate-800 leading-relaxed text-justify">
          Demikian Berita Acara ini dibuat dengan sebenarnya dalam rangkap 3 (tiga) untuk dipergunakan sebagai acuan penetapan SK Pembagian Tugas Mengajar, sinkronisasi aplikasi Dapodikdasmen Kementerian Pendidikan Kebudayaan Riset dan Teknologi, serta arsip satuan pendidikan.
        </p>

        {/* Signatures */}
        <div className="pt-6 grid grid-cols-2 gap-8 text-xs text-center">
          <div className="space-y-16">
            <div>
              <p className="text-slate-600">Mengetahui & Menyetujui,</p>
              <p className="font-bold text-slate-900">Operator Pendataan Dapodik</p>
            </div>
            <div>
              <p className="font-bold underline text-slate-900">Raden Fajar Pratama, S.Kom.</p>
              <p className="text-[11px] text-slate-600 font-mono">NUPTK: 8245763665200032</p>
            </div>
          </div>

          <div className="space-y-16">
            <div>
              <p className="text-slate-600">Bandung, 26 September 2026</p>
              <p className="font-bold text-slate-900">Kepala Sekolah</p>
            </div>
            <div className="relative">
              {isApprovedByKepsek && (
                <div className="absolute -top-10 left-1/2 -translate-x-1/2 px-3 py-1 border-2 border-emerald-600 rounded-lg text-emerald-700 font-black tracking-widest uppercase text-[11px] rotate-[-8deg] opacity-80 pointer-events-none">
                  TELAH DISAHKAN RESMI
                </div>
              )}
              <p className="font-bold underline text-slate-900">Dr. H. Mulyadi Kusuma, M.Pd.</p>
              <p className="text-[11px] text-slate-600 font-mono">NIP: 196811201994121001</p>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
