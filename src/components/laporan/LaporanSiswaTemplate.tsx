import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Coins,
  FileText,
  Info,
  List,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import StudentPhoto from '../akademik/StudentPhoto';
import {
  formatLaporanHeaderSubtitle,
  formatRupiah,
  LaporanSiswaReport,
} from '../../lib/laporanSiswaEngine';

export type LaporanPaperSize = 'F4' | 'A4';

interface LaporanSiswaTemplateProps {
  report: LaporanSiswaReport;
  paperSize?: LaporanPaperSize;
  className?: string;
  pageBatchBreak?: boolean;
}

function getPredicateVisual(predicate: string) {
  switch (predicate) {
    case 'Sangat Baik':
      return {
        stroke: '#10b981',
        track: '#d1fae5',
        bannerBg: 'bg-emerald-100/90 border-emerald-300 text-emerald-950',
        iconBg: 'bg-emerald-600 text-white',
        text: 'text-emerald-700',
        label: 'Sangat Baik!',
      };
    case 'Baik':
      return {
        stroke: '#2563eb',
        track: '#dbeafe',
        bannerBg: 'bg-blue-100/90 border-blue-300 text-blue-950',
        iconBg: 'bg-blue-600 text-white',
        text: 'text-blue-700',
        label: 'Baik!',
      };
    case 'Cukup':
      return {
        stroke: '#d97706',
        track: '#fef3c7',
        bannerBg: 'bg-amber-100/90 border-amber-300 text-amber-950',
        iconBg: 'bg-amber-600 text-white',
        text: 'text-amber-700',
        label: 'Cukup',
      };
    case 'Perlu Perhatian':
      return {
        stroke: '#dc2626',
        track: '#fee2e2',
        bannerBg: 'bg-red-100/90 border-red-300 text-red-950',
        iconBg: 'bg-red-600 text-white',
        text: 'text-red-700',
        label: 'Perlu Perhatian',
      };
    default:
      return {
        stroke: '#94a3b8',
        track: '#e2e8f0',
        bannerBg: 'bg-slate-100 border-slate-300 text-slate-800',
        iconBg: 'bg-slate-500 text-white',
        text: 'text-slate-600',
        label: 'Belum Ada Data',
      };
  }
}

export default function LaporanSiswaTemplate({
  report,
  paperSize = 'F4',
  className = '',
  pageBatchBreak = false,
}: LaporanSiswaTemplateProps) {
  const { kehadiran, keuangan, berkas, tabungan, tandaTangan } = report;
  const predStyle = getPredicateVisual(kehadiran.predicate);

  // Circular SVG Donut Calculation
  const radius = 41;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.min(100, Math.max(0, kehadiran.percentage));
  const dashOffset = circumference - (clampedPct / 100) * circumference;

  const isLunas = keuangan.statusPembayaran === 'LUNAS';
  const isBelumLunas = keuangan.statusPembayaran === 'BELUM LUNAS';

  const paperDimClasses =
    paperSize === 'F4'
      ? 'w-[215mm] min-h-[330mm]'
      : 'w-[210mm] min-h-[297mm]';

  const headerSubtitle = formatLaporanHeaderSubtitle(report);

  return (
    <div
      className={`laporan-siswa-print-root bg-white text-slate-900 ${paperDimClasses} mx-auto shadow-xl border border-slate-200 print:border-0 print:shadow-none flex flex-col justify-between overflow-hidden ${
        pageBatchBreak ? 'laporan-siswa-batch-page' : ''
      } ${className}`}
    >
      {/* ================================================================= */}
      {/* A. HEADER TUNGGAL COMPACT (Logo Kiri + Judul & TA Pojok Kanan)    */}
      {/* ================================================================= */}
      <header className="laporan-siswa-avoid-break relative w-full overflow-hidden">
        <div
          className="relative px-[10mm] pt-2.5 pb-4 text-white overflow-hidden"
          style={{
            background:
              'linear-gradient(115deg, #072056 0%, #0d3b8c 45%, #1d6ce0 82%, #3b82f6 100%)',
          }}
        >
          {/* Decorative top-right soft highlight */}
          <div
            className="pointer-events-none absolute -top-10 -right-10 w-56 h-36 rounded-full opacity-25 blur-xl"
            style={{
              background:
                'radial-gradient(circle, rgba(255,255,255,0.85) 0%, rgba(147,197,253,0.15) 70%, transparent 100%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between gap-3">
            {/* KIRI: SATU-SATUNYA LOGO RESMI ROMBEL + Identitas Lembaga */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-[60px] h-[60px] rounded-full bg-white p-0.5 shadow-md flex items-center justify-center shrink-0">
                <img
                  src="/logo-rombel.png"
                  alt="Logo Resmi Rombel KTCT Tambora"
                  className="w-full h-full object-contain rounded-full"
                />
              </div>

              {/* Garis Vertikal Kuning Pembatas */}
              <div className="w-[3px] h-[48px] rounded-full bg-[#facc15] shrink-0" />

              {/* Identitas Lembaga & Slogan */}
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold leading-tight tracking-wide text-white">
                  Rombongan Belajar
                </p>
                <p className="text-[18px] font-black leading-[1.05] tracking-tight text-[#fde047]">
                  Karang Taruna
                </p>
                <p className="text-[11.5px] font-extrabold leading-tight tracking-wide text-white mt-0.5">
                  Kecamatan Tambora
                </p>

                <div className="mt-1 inline-block rounded-full bg-gradient-to-r from-[#fde047] via-[#facc15] to-[#eab308] px-3 py-0.5 shadow-xs">
                  <p className="text-[8.2px] font-black tracking-wide text-[#072056] whitespace-nowrap">
                    Belajar • Berkarya • Berkembang • Bersama • Berdampak
                  </p>
                </div>
              </div>
            </div>

            {/* POJOK KANAN ATAS: LAPORAN SISWA + TAHUN AJARAN & SEMESTER (Tunggal) */}
            <div className="shrink-0 text-right border-l-2 border-[#facc15]/80 pl-3.5 py-1 flex flex-col justify-center items-end">
              <h1 className="text-[19px] font-black tracking-[0.05em] uppercase leading-none text-white drop-shadow-xs">
                LAPORAN SISWA
              </h1>
              <div className="mt-1.5 inline-flex items-center justify-end rounded-md bg-[#facc15] px-2.5 py-0.5 shadow-xs">
                <span className="text-[9.5px] font-black tracking-wide text-[#072056] whitespace-nowrap">
                  {headerSubtitle}
                </span>
              </div>
            </div>
          </div>

          {/* Gelombang Tipis Kuning + Putih Bawah Header */}
          <svg
            viewBox="0 0 1000 44"
            preserveAspectRatio="none"
            className="pointer-events-none absolute bottom-0 left-0 w-full h-[13px]"
          >
            <path
              d="M0,12 C240,40 580,38 1000,4 L1000,44 L0,44 Z"
              fill="#facc15"
            />
            <path
              d="M0,22 C280,44 640,42 1000,14 L1000,44 L0,44 Z"
              fill="#ffffff"
            />
          </svg>
        </div>
      </header>

      {/* ================================================================= */}
      {/* BODY CONTENT                                                      */}
      {/* ================================================================= */}
      <main className="px-[10mm] pt-1.5 pb-1.5 space-y-2 flex-1">
        {/* --------------------------------------------------------------- */}
        {/* B. IDENTITAS SISWA (Foto Asli + Biodata + Rincian Tagihan)      */}
        {/* --------------------------------------------------------------- */}
        <section className="laporan-siswa-avoid-break grid grid-cols-12 gap-2.5 items-stretch">
          {/* Foto Asli Siswa (Bingkai Biru Muda) */}
          <div className="col-span-2 flex items-center justify-center">
            <div className="w-[25mm] h-[32mm] rounded-xl border-2 border-[#38bdf8] bg-sky-50 p-1 shadow-xs overflow-hidden">
              <StudentPhoto
                student={report.studentRaw}
                photoUrl={report.fotoUrl}
                name={report.namaLengkap}
                gender={report.jenisKelamin}
                size="full"
                shape="rounded"
                className="w-full h-full rounded-lg"
              />
            </div>
          </div>

          {/* Kartu Biodata Siswa */}
          <div className="col-span-5 rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50/90 via-white to-blue-50/60 px-3 py-1.5 shadow-2xs flex items-center">
            <table className="w-full text-[9.5px] leading-snug border-collapse">
              <tbody>
                <tr>
                  <td className="font-extrabold text-[#0c234d] w-[66px] py-0.5 align-top">
                    Nama
                  </td>
                  <td className="font-extrabold text-[#0c234d] w-[8px] py-0.5 align-top">
                    :
                  </td>
                  <td className="font-black text-[#0b2c70] py-0.5 align-top">
                    <span>{report.namaLengkap}</span>
                    <span className="ml-1 inline-block px-1 py-0 rounded bg-[#0b2c70] text-[#fde047] text-[7.5px] font-mono font-bold align-middle">
                      ID: {report.siswaId || '-'}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td className="font-bold text-slate-700 py-0.5">NISN</td>
                  <td className="font-bold text-slate-700 py-0.5">:</td>
                  <td className="font-bold text-slate-900 font-mono py-0.5">
                    {report.nisn}
                  </td>
                </tr>
                <tr>
                  <td className="font-bold text-slate-700 py-0.5">Jenjang</td>
                  <td className="font-bold text-slate-700 py-0.5">:</td>
                  <td className="font-bold text-slate-900 py-0.5">
                    {report.jenjang}
                  </td>
                </tr>
                <tr>
                  <td className="font-bold text-slate-700 py-0.5">Kelas</td>
                  <td className="font-bold text-slate-700 py-0.5">:</td>
                  <td className="font-bold text-slate-900 py-0.5">
                    {report.kelas}
                  </td>
                </tr>
                <tr>
                  <td className="font-bold text-slate-700 py-0.5">Tahun Ajaran</td>
                  <td className="font-bold text-slate-700 py-0.5">:</td>
                  <td className="font-bold text-slate-900 py-0.5">
                    {report.tahunAjaran}
                  </td>
                </tr>
                <tr>
                  <td className="font-bold text-slate-700 py-0.5">Semester</td>
                  <td className="font-bold text-slate-700 py-0.5">:</td>
                  <td className="font-bold text-slate-900 py-0.5">
                    {report.semester}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Panel Kanan Row 2: PERSENTASE KEHADIRAN (Ditukar dari Row 3) */}
          <div className="col-span-5 rounded-xl border-2 border-[#3b82f6]/65 bg-white overflow-hidden flex flex-col">
            <div
              className="px-2.5 py-1 text-white flex items-center gap-1.5"
              style={{
                background: 'linear-gradient(90deg, #0b3c8a 0%, #1d6ce0 100%)',
              }}
            >
              <Calendar size={12.5} className="text-sky-200 shrink-0" />
              <h3 className="text-[9.5px] font-black tracking-wide uppercase">
                PERSENTASE KEHADIRAN
              </h3>
            </div>

            <div className="p-2 flex-1 flex flex-col justify-between items-center gap-1.5">
              {/* Grafik Lingkaran SVG (Terpusat, tanpa rincian H/I/S/A) */}
              <div className="flex-1 flex items-center justify-center">
                <div className="relative w-[84px] h-[84px] shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
                    <circle
                      cx="55"
                      cy="55"
                      r={radius}
                      fill="none"
                      stroke={predStyle.track}
                      strokeWidth="12"
                    />
                    {kehadiran.hasData && clampedPct > 0 && (
                      <circle
                        cx="55"
                        cy="55"
                        r={radius}
                        fill="none"
                        stroke={predStyle.stroke}
                        strokeWidth="12"
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                      />
                    )}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[18px] font-black text-slate-900 tabular-nums leading-none">
                      {kehadiran.percentage}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Indikator Kualitas Kehadiran Bawah */}
              <div
                className={`w-full rounded-lg border px-2 py-1 flex items-center justify-center gap-1.5 ${predStyle.bannerBg}`}
              >
                <span
                  className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${predStyle.iconBg}`}
                >
                  <Check size={10} strokeWidth={3} />
                </span>
                <span className="text-[10px] font-black tracking-wide">
                  {predStyle.label}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------------- */}
        {/* C. RINCIAN TAGIHAN & D. RINGKASAN KEUANGAN (Berdampingan)       */}
        {/* --------------------------------------------------------------- */}
        <section className="laporan-siswa-avoid-break grid grid-cols-12 gap-2.5 items-stretch">
          {/* PANEL C: RINCIAN TAGIHAN (5 kolom, ditukar ke posisi Kehadiran) */}
          <div className="col-span-5 rounded-xl border-2 border-[#3b82f6]/65 bg-white overflow-hidden flex flex-col">
            <div
              className="px-3 py-1.5 text-white flex items-center justify-between gap-2"
              style={{
                background: 'linear-gradient(90deg, #0b3c8a 0%, #1d6ce0 100%)',
              }}
            >
              <div className="flex items-center gap-2">
                <FileText size={14} className="text-[#fde047] shrink-0" />
                <h3 className="text-[10.5px] font-black tracking-wide uppercase">
                  RINCIAN TAGIHAN
                </h3>
              </div>
              <span className="px-1.5 py-0 rounded bg-white/20 text-white text-[8px] font-black">
                {keuangan.tagihanItems.length} Pos
              </span>
            </div>

            <div className="px-2.5 py-2 flex-1 flex flex-col justify-center">
              {keuangan.tagihanItems.length === 0 ? (
                <p className="text-[9.5px] font-semibold text-slate-500 italic text-center py-4">
                  Belum ada catatan tagihan.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {keuangan.tagihanItems.map((item, idx) => {
                    const st = String(item.status || '').toUpperCase();
                    const isPaid = st === 'LUNAS';
                    const isPartial = st === 'SEBAGIAN';
                    return (
                      <div
                        key={`${item.tagihanId}_${idx}`}
                        className="py-[2.5px] flex items-center justify-between gap-1.5 text-[8.8px] leading-tight"
                      >
                        <div className="min-w-0 flex-1 truncate">
                          <span className="font-bold text-slate-800">
                            {item.namaBiaya}
                          </span>
                          {item.periode && (
                            <span className="ml-1 text-[7.8px] font-semibold text-slate-500">
                              ({item.periode})
                            </span>
                          )}
                        </div>
                        <span className="font-extrabold text-[#0b2c70] tabular-nums shrink-0">
                          {formatRupiah(item.totalTagihan)}
                        </span>
                        <span
                          className={`px-1.5 py-[0.5px] rounded text-[7.2px] font-black shrink-0 ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800'
                              : isPartial
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {isPaid ? 'LUNAS' : isPartial ? 'SEBAGIAN' : 'BELUM'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* PANEL D: RINGKASAN KEUANGAN (7 kolom) */}
          <div className="col-span-7 rounded-xl border-2 border-[#3b82f6]/65 bg-white overflow-hidden flex flex-col">
            <div
              className="px-3 py-1.5 text-white flex items-center gap-2"
              style={{
                background: 'linear-gradient(90deg, #0b3c8a 0%, #1d6ce0 100%)',
              }}
            >
              <Coins size={14} className="text-[#fde047] shrink-0" />
              <h3 className="text-[10.5px] font-black tracking-wide uppercase">
                RINGKASAN KEUANGAN
              </h3>
            </div>

            <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
              {/* Baris Atas: 3 Kartu Berwarna Menonjol (Total Tagihan, Total Pembayaran, Sisa Tagihan) */}
              <div className="grid grid-cols-3 gap-2">
                {/* 1. Total Tagihan (Biru) */}
                <div className="rounded-lg border border-sky-400 overflow-hidden bg-white shadow-2xs flex flex-col">
                  <div
                    className="px-2 py-1.5 text-white text-center flex flex-col items-center gap-1"
                    style={{
                      background:
                        'linear-gradient(180deg, #0ea5e9 0%, #0284c7 100%)',
                    }}
                  >
                    <span className="text-[9.5px] font-extrabold leading-none">
                      Total Tagihan
                    </span>
                    <span className="w-5 h-5 rounded-full bg-white text-[#0284c7] flex items-center justify-center shadow-2xs">
                      <FileText size={11} strokeWidth={2.5} />
                    </span>
                  </div>
                  <div className="py-1.5 px-1.5 text-center bg-sky-50/40 flex-1 flex items-center justify-center">
                    <span className="text-[12px] font-black text-[#0b2c70] tabular-nums leading-none">
                      {formatRupiah(keuangan.totalTagihan)}
                    </span>
                  </div>
                </div>

                {/* 2. Total Pembayaran (Hijau) */}
                <div className="rounded-lg border border-emerald-400 overflow-hidden bg-white shadow-2xs flex flex-col">
                  <div
                    className="px-2 py-1.5 text-white text-center flex flex-col items-center gap-1"
                    style={{
                      background:
                        'linear-gradient(180deg, #10b981 0%, #059669 100%)',
                    }}
                  >
                    <span className="text-[9.5px] font-extrabold leading-none">
                      Total Pembayaran
                    </span>
                    <span className="w-5 h-5 rounded-full bg-white text-[#059669] flex items-center justify-center shadow-2xs">
                      <Check size={11} strokeWidth={3} />
                    </span>
                  </div>
                  <div className="py-1.5 px-1.5 text-center bg-emerald-50/40 flex-1 flex items-center justify-center">
                    <span className="text-[12px] font-black text-emerald-900 tabular-nums leading-none">
                      {formatRupiah(keuangan.totalPembayaran)}
                    </span>
                  </div>
                </div>

                {/* 3. Sisa Tagihan (Oranye) */}
                <div className="rounded-lg border border-orange-400 overflow-hidden bg-white shadow-2xs flex flex-col">
                  <div
                    className="px-2 py-1.5 text-white text-center flex flex-col items-center gap-1"
                    style={{
                      background:
                        'linear-gradient(180deg, #fb923c 0%, #ea580c 100%)',
                    }}
                  >
                    <span className="text-[9.5px] font-extrabold leading-none">
                      Sisa Tagihan
                    </span>
                    <span className="w-5 h-5 rounded-full bg-white text-[#ea580c] flex items-center justify-center shadow-2xs">
                      <AlertCircle size={11} strokeWidth={2.8} />
                    </span>
                  </div>
                  <div className="py-1.5 px-1.5 text-center bg-orange-50/40 flex-1 flex items-center justify-center">
                    <span
                      className={`text-[12px] font-black tabular-nums leading-none ${
                        keuangan.sisaTagihan > 0
                          ? 'text-red-600'
                          : 'text-emerald-700'
                      }`}
                    >
                      {formatRupiah(keuangan.sisaTagihan)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Baris Bawah: Saldo Tabungan (Ungu) & Status Pembayaran */}
              <div className="grid grid-cols-12 gap-2 items-stretch">
                {/* 4. Saldo Tabungan (Ungu) */}
                <div className="col-span-7 rounded-lg border border-purple-500 overflow-hidden bg-white flex flex-col">
                  <div
                    className="px-2 py-0.5 text-white text-center"
                    style={{
                      background:
                        'linear-gradient(90deg, #7e22ce 0%, #9333ea 100%)',
                    }}
                  >
                    <span className="text-[9.5px] font-extrabold tracking-wide">
                      Saldo Tabungan
                    </span>
                  </div>
                  <div className="flex items-center gap-2 px-2 py-1.5 flex-1 bg-purple-50/30">
                    <div className="w-7 h-7 rounded-md bg-purple-700 text-white flex items-center justify-center shrink-0">
                      <Wallet size={15} />
                    </div>
                    <span className="text-[13px] font-black text-purple-950 tabular-nums leading-none">
                      {formatRupiah(keuangan.saldoTabungan)}
                    </span>
                  </div>
                </div>

                {/* Status Pembayaran */}
                <div
                  className={`col-span-5 rounded-lg border px-2.5 py-2 flex items-center justify-center gap-2.5 ${
                    isLunas
                      ? 'bg-lime-100/90 border-lime-400 text-emerald-950'
                      : isBelumLunas
                      ? 'bg-red-100/90 border-red-300 text-red-900'
                      : 'bg-slate-100 border-slate-300 text-slate-800'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                      isLunas
                        ? 'bg-emerald-600 text-white'
                        : isBelumLunas
                        ? 'bg-red-600 text-white'
                        : 'bg-slate-500 text-white'
                    }`}
                  >
                    {isLunas ? (
                      <Check size={15} strokeWidth={3} />
                    ) : (
                      <AlertCircle size={15} strokeWidth={2.8} />
                    )}
                  </span>
                  <div className="leading-none text-left min-w-0">
                    <p className="text-[11px] font-black tracking-wide leading-tight">
                      {isLunas
                        ? 'Pembayaran'
                        : isBelumLunas
                        ? 'Tagihan'
                        : 'Status'}
                    </p>
                    <p
                      className={`font-black tracking-tight mt-0.5 whitespace-nowrap ${
                        isLunas
                          ? 'text-[15.5px] leading-none'
                          : isBelumLunas
                          ? 'text-[14px] leading-none'
                          : 'text-[11.5px] leading-tight whitespace-normal'
                      }`}
                    >
                      {isLunas
                        ? 'Lunas!'
                        : isBelumLunas
                        ? 'Belum Lunas!'
                        : 'Belum Ada Tagihan'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------------- */}
        {/* E. KELENGKAPAN BERKAS (Titik Hijau = Ada, Titik Merah = Belum)  */}
        {/* --------------------------------------------------------------- */}
        <section className="laporan-siswa-avoid-break grid grid-cols-12 gap-2.5 items-stretch">
          <div
            className={`col-span-8 rounded-xl border-2 overflow-hidden flex flex-col ${
              berkas.missingItems.length > 0
                ? 'border-red-500 bg-red-50/20'
                : 'border-emerald-500 bg-emerald-50/20'
            }`}
          >
            <div
              className="px-3 py-1 text-white flex items-center justify-between gap-2"
              style={{
                background:
                  berkas.missingItems.length > 0
                    ? 'linear-gradient(90deg, #b91c1c 0%, #ef4444 100%)'
                    : 'linear-gradient(90deg, #047857 0%, #10b981 100%)',
              }}
            >
              <div className="flex items-center gap-1.5">
                {berkas.missingItems.length > 0 ? (
                  <AlertTriangle size={13} className="text-white shrink-0" />
                ) : (
                  <CheckCircle2 size={13} className="text-white shrink-0" />
                )}
                <h3 className="text-[10px] font-black tracking-wide uppercase">
                  STATUS BERKAS SISWA
                </h3>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-white/20 text-white text-[7.8px] font-black">
                  {berkas.allItems.filter((d) => d.hasFile).length}/{berkas.allItems.length} Ada
                </span>
                <span className="px-1.5 py-0.5 rounded bg-black/20 text-white text-[7.8px] font-black">
                  Wajib: {berkas.requiredUploaded}/{berkas.requiredTotal}
                </span>
              </div>
            </div>

            <div className="px-2.5 py-2 flex-1 bg-white/90">
              <div className="grid grid-cols-4 gap-x-2 gap-y-1">
                {berkas.allItems.map((doc) => (
                  <div
                    key={doc.key}
                    title={`${doc.label} (${doc.ruleLabel}) — ${doc.keterangan}`}
                    className="flex items-center gap-1.5 min-w-0 text-[8.4px] leading-tight"
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        doc.hasFile
                          ? 'bg-emerald-600'
                          : doc.required
                          ? 'bg-red-600'
                          : 'bg-slate-300'
                      }`}
                    />
                    <span
                      className={`truncate ${
                        doc.hasFile
                          ? 'font-bold text-emerald-900'
                          : doc.required
                          ? 'font-extrabold text-red-800'
                          : 'font-medium text-slate-400'
                      }`}
                    >
                      {doc.shortLabel}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Info Box & Keterangan Titik Kanan */}
          <div
            className={`col-span-4 rounded-xl border px-3 py-2 flex flex-col justify-between gap-1.5 ${
              berkas.missingItems.length > 0
                ? 'border-amber-300 bg-amber-50/75'
                : 'border-emerald-300 bg-emerald-50/75'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pb-1 border-b border-slate-300/60 text-[7.6px] font-extrabold">
              <span className="inline-flex items-center gap-1 text-emerald-800">
                <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                Hijau: Ada
              </span>
              <span className="inline-flex items-center gap-1 text-red-700">
                <span className="w-2 h-2 rounded-full bg-red-600 shrink-0" />
                Merah: Wajib Belum
              </span>
              <span className="inline-flex items-center gap-1 text-slate-500">
                <span className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
                Abu: Opsional
              </span>
            </div>
            <div className="flex items-start gap-2 flex-1 pt-0.5">
              <div className="w-6 h-6 rounded-full bg-[#0e4da4] text-white flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                <Info size={13} />
              </div>
              {berkas.missingItems.length > 0 ? (
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[8.4px] font-extrabold text-slate-900 leading-tight">
                    Segera lengkapi {berkas.missingItems.length} berkas wajib:
                  </p>
                  <p className="text-[8px] font-bold text-red-800 leading-snug">
                    {berkas.missingItems.map((m) => m.label || m.shortLabel).join(', ')}
                  </p>
                </div>
              ) : (
                <p className="text-[8.6px] font-bold text-slate-800 leading-snug my-auto">
                  Seluruh berkas wajib peserta didik telah lengkap dan tersedia.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* --------------------------------------------------------------- */}
        {/* F. RINCIAN MUTASI TABUNGAN (Semua Transaksi, Multi-Page Safe)   */}
        {/* --------------------------------------------------------------- */}
        <section className="rounded-xl border-2 border-[#3b82f6]/65 bg-white overflow-hidden">
          <div
            className="px-3 py-1.5 text-white flex flex-wrap items-center justify-between gap-2"
            style={{
              background: 'linear-gradient(90deg, #0b3c8a 0%, #1d6ce0 100%)',
            }}
          >
            <div className="flex items-center gap-2">
              <List size={14} className="text-sky-200 shrink-0" />
              <h3 className="text-[10.5px] font-black tracking-wide uppercase">
                RINCIAN MUTASI TABUNGAN
              </h3>
            </div>
            <div className="flex items-center gap-3 text-[8.5px] font-bold">
              <span>
                Saldo Awal:{' '}
                <strong className="text-[#fde047] tabular-nums">
                  {formatRupiah(tabungan.openingSaldo)}
                </strong>
              </span>
              <span>
                Setor:{' '}
                <strong className="text-emerald-200 tabular-nums">
                  {formatRupiah(tabungan.totalSetor)}
                </strong>
              </span>
              <span>
                Tarik:{' '}
                <strong className="text-amber-200 tabular-nums">
                  {formatRupiah(tabungan.totalTarik)}
                </strong>
              </span>
              <span>
                Saldo Akhir:{' '}
                <strong className="text-white tabular-nums">
                  {formatRupiah(tabungan.closingSaldo)}
                </strong>
              </span>
            </div>
          </div>

          <table className="laporan-siswa-table w-full border-collapse text-[9.2px]">
            <thead>
              <tr className="bg-[#0b3c8a] text-white border-b border-blue-900">
                <th className="py-1.5 px-2 text-center font-extrabold w-[26px] border-r border-blue-800/70">
                  No
                </th>
                <th className="py-1.5 px-2 text-left font-extrabold w-[70px] border-r border-blue-800/70">
                  Tanggal
                </th>
                <th className="py-1.5 px-2 text-center font-extrabold w-[52px] border-r border-blue-800/70">
                  Jenis
                </th>
                <th className="py-1.5 px-2 text-right font-extrabold w-[74px] border-r border-blue-800/70">
                  Nominal
                </th>
                <th className="py-1.5 px-2 text-right font-extrabold w-[80px] border-r border-blue-800/70">
                  Saldo Sebelumnya
                </th>
                <th className="py-1.5 px-2 text-right font-extrabold w-[76px] border-r border-blue-800/70">
                  Saldo Akhir
                </th>
                <th className="py-1.5 px-2 text-left font-extrabold">
                  Keterangan
                </th>
              </tr>
            </thead>
            <tbody>
              {tabungan.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-4 px-3 text-center text-slate-500 font-semibold italic"
                  >
                    Belum ada transaksi mutasi tabungan tercatat. Saldo aktif saat ini:{' '}
                    {formatRupiah(tabungan.closingSaldo)}.
                  </td>
                </tr>
              ) : (
                tabungan.rows.map((row, idx) => (
                  <tr
                    key={`${row.tabunganId}_${row.nomor}_${idx}`}
                    className={`border-b border-slate-200 ${
                      idx % 2 === 1 ? 'bg-sky-50/55' : 'bg-white'
                    }`}
                  >
                    <td className="py-1 px-2 text-center font-bold text-slate-700 tabular-nums border-r border-slate-200">
                      {row.nomor}
                    </td>
                    <td className="py-1 px-2 text-left font-semibold text-slate-800 whitespace-nowrap border-r border-slate-200">
                      {row.tanggalDisplay}
                    </td>
                    <td className="py-1 px-2 text-center border-r border-slate-200">
                      <span
                        className={`font-black text-[8.5px] ${
                          row.jenis === 'SETOR'
                            ? 'text-emerald-700'
                            : 'text-orange-700'
                        }`}
                      >
                        {row.jenis}
                      </span>
                    </td>
                    <td
                      className={`py-1 px-2 text-right font-bold tabular-nums whitespace-nowrap border-r border-slate-200 ${
                        row.jenis === 'SETOR'
                          ? 'text-emerald-700'
                          : 'text-orange-700'
                      }`}
                    >
                      {formatRupiah(row.nominal)}
                    </td>
                    <td className="py-1 px-2 text-right font-medium text-slate-600 tabular-nums whitespace-nowrap border-r border-slate-200">
                      {formatRupiah(row.saldoSebelumnya)}
                    </td>
                    <td className="py-1 px-2 text-right font-black text-[#0b2c70] tabular-nums whitespace-nowrap border-r border-slate-200">
                      {formatRupiah(row.saldoAkhir)}
                    </td>
                    <td className="py-1 px-2 text-left text-slate-800 leading-snug break-words">
                      {row.keterangan}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>

        {/* --------------------------------------------------------------- */}
        {/* G. AREA TANDA TANGAN (Diletakkan SETELAH seluruh tabel selesai) */}
        {/* --------------------------------------------------------------- */}
        <section className="laporan-siswa-avoid-break pt-1.5 pb-1">
          <div className="grid grid-cols-2 gap-4">
            {/* Sebelah Kiri: Pengurus Rombel */}
            <div className="rounded-xl border-2 border-[#3b82f6]/65 bg-white overflow-hidden flex flex-col justify-between">
              <div className="px-3">
                <div
                  className="rounded-b-xl px-3 py-1.5 text-white flex items-center gap-2.5 shadow-2xs"
                  style={{
                    background:
                      'linear-gradient(90deg, #0b3c8a 0%, #1d6ce0 100%)',
                  }}
                >
                  <Users size={16} className="text-sky-200 shrink-0" />
                  <div className="leading-tight text-center flex-1">
                    <p className="text-[9px] font-black tracking-wide uppercase">
                      MENGETAHUI,
                    </p>
                    <p className="text-[8.5px] font-bold">
                      Pengurus Rombongan Belajar
                    </p>
                    <p className="text-[8.5px] font-bold">
                      Karang Taruna Kecamatan Tambora
                    </p>
                  </div>
                </div>
              </div>

              <div className="h-[16mm]" />

              <div className="px-4 pb-2.5 text-center">
                <p className="text-[10.5px] font-black text-[#0b2c70] border-b border-slate-400 inline-block min-w-[46mm] pb-0.5">
                  {tandaTangan.pengurusNama || '\u00A0'}
                </p>
                <p className="text-[8.5px] font-bold text-slate-600 mt-0.5">
                  {tandaTangan.pengurusJabatan}
                </p>
              </div>
            </div>

            {/* Sebelah Kanan: Orang Tua Murid */}
            <div className="rounded-xl border-2 border-[#3b82f6]/65 bg-white overflow-hidden flex flex-col justify-between">
              <div className="px-5">
                <div
                  className="rounded-b-xl px-3 py-1.5 text-white flex items-center gap-2.5 shadow-2xs"
                  style={{
                    background:
                      'linear-gradient(90deg, #0b3c8a 0%, #1d6ce0 100%)',
                  }}
                >
                  <User size={16} className="text-sky-200 shrink-0" />
                  <div className="leading-tight text-center flex-1">
                    <p className="text-[10px] font-black tracking-wide">
                      Orang Tua Murid
                    </p>
                  </div>
                </div>
              </div>

              <p className="text-[8.5px] font-semibold text-slate-600 text-center mt-1">
                {tandaTangan.tempatCetak}, {tandaTangan.tanggalCetak}
              </p>

              <div className="h-[13mm]" />

              <div className="px-4 pb-2.5 text-center">
                <p className="text-[10.5px] font-black text-[#0b2c70] border-b border-slate-400 inline-block min-w-[46mm] pb-0.5">
                  {tandaTangan.orangTuaNama || '\u00A0'}
                </p>
                <p className="text-[8.5px] font-bold text-slate-600 mt-0.5">
                  Orang Tua / Wali Murid
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ================================================================= */}
      {/* H. FOOTER RINGKAS GELOMBANG BIRU TUA + KUNING (TANPA LOGO KEDUA!) */}
      {/* ================================================================= */}
      <footer className="laporan-siswa-avoid-break relative mt-auto w-full h-[12mm] overflow-hidden flex items-end justify-center pb-1.5 px-6">
        <svg
          viewBox="0 0 1000 60"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full"
        >
          <defs>
            <linearGradient id="rombelFooterBlue" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#072056" />
              <stop offset="55%" stopColor="#0d3b8c" />
              <stop offset="100%" stopColor="#1d6ce0" />
            </linearGradient>
            <linearGradient id="rombelFooterGold" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#eab308" />
              <stop offset="50%" stopColor="#fde047" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
          </defs>
          <path
            d="M0,26 C260,4 650,42 1000,8 L1000,60 L0,60 Z"
            fill="url(#rombelFooterGold)"
          />
          <path
            d="M0,34 C280,14 650,52 1000,16 L1000,60 L0,60 Z"
            fill="url(#rombelFooterBlue)"
          />
        </svg>

        <div className="relative z-10 w-full flex items-center justify-between gap-4">
          <span className="text-[7.5px] font-semibold text-blue-200/90 hidden sm:inline">
            {headerSubtitle}
          </span>
          <p className="text-[10px] font-extrabold italic tracking-wide text-white text-center flex-1 drop-shadow-xs">
            Bersama Membangun Generasi Cerdas, Berakhlak Mulia dan Mandiri
          </p>
          <span className="text-[7.5px] font-semibold text-blue-200/90 hidden sm:inline">
            Rombel KTCT Tambora
          </span>
        </div>
      </footer>
    </div>
  );
}
