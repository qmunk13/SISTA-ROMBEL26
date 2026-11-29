import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
} from 'recharts';
import { RaporSiswaBundle, getDefaultKktpConfig } from '../../../lib/raporMerdekaEngine';

interface CoverProps {
  bundle: RaporSiswaBundle;
}

export const CoverRaporView: React.FC<CoverProps> = ({ bundle }) => {
  const { jenjangInfo, identitasMurid, identitasSekolah } = bundle;
  const coverLines = jenjangInfo.coverTitle.split('\n');

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-md overflow-hidden text-slate-950 printable-card page-break-after max-w-[794px] mx-auto">
      <div className="relative p-10 sm:p-14 min-h-[1040px] flex flex-col justify-between items-center text-center bg-white">
        {/* Ornate Floral Frame matching Cover.html */}
        <img
          src="/rapor-cover-frame.jpg"
          alt="Bingkai Rapor"
          className="absolute inset-3 w-[calc(100%-1.5rem)] h-[calc(100%-1.5rem)] object-fill pointer-events-none select-none opacity-95"
        />

        {/* Top Emblem + Title */}
        <div className="relative z-10 flex flex-col items-center pt-10 space-y-5">
          <img
            src="/rapor-tutwuri.jpg"
            alt="Tut Wuri Handayani"
            className="w-32 h-32 object-contain mx-auto"
          />

          <div className="space-y-1 pt-2">
            <h1 className="text-3xl sm:text-4xl font-black tracking-wider text-slate-950 uppercase">
              RAPOR
            </h1>
            <h2 className="text-2xl sm:text-3xl font-black tracking-wider text-slate-950 uppercase">
              MURID
            </h2>
          </div>

          <div className="pt-2 space-y-0.5">
            {coverLines.map((line, i) => (
              <p key={i} className="text-lg sm:text-xl font-extrabold tracking-wide text-slate-900 uppercase">
                {line}
              </p>
            ))}
            <p className="text-sm font-bold text-slate-600 uppercase pt-2 tracking-wider">
              {identitasSekolah.namaSekolah}
            </p>
          </div>
        </div>

        {/* Center Identity Box */}
        <div className="relative z-10 w-full max-w-md space-y-5 py-6">
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-slate-700">Nama Murid:</p>
            <div className="border-2 border-slate-900 bg-white px-5 py-3 text-base sm:text-lg font-black uppercase tracking-wide text-slate-950">
              {identitasMurid.namaLengkap}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-slate-700">NISN / NIS:</p>
            <div className="border-2 border-slate-900 bg-white px-5 py-2.5 text-sm sm:text-base font-bold font-mono tracking-wider text-slate-950">
              {identitasMurid.nisn} / {identitasMurid.nis}
            </div>
          </div>
        </div>

        {/* Bottom Ministry Footer */}
        <div className="relative z-10 pb-12 space-y-0.5">
          <p className="text-sm sm:text-base font-black tracking-wide text-slate-950 uppercase">
            KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH
          </p>
          <p className="text-sm sm:text-base font-black tracking-wide text-slate-950 uppercase">
            REPUBLIK INDONESIA
          </p>
        </div>
      </div>
    </div>
  );
};

interface IdentitasProps {
  bundle: RaporSiswaBundle;
  includePindahSheet?: boolean;
}

export const IdentitasRaporView: React.FC<IdentitasProps> = ({ bundle, includePindahSheet = false }) => {
  const { identitasSekolah, jenjangInfo, identitasMurid, kepsekName, kepsekNip } = bundle;

  const schoolRows = [
    { label: 'Nama Sekolah', val: identitasSekolah.namaSekolah, bold: true },
    { label: 'NPSN', val: identitasSekolah.npsn },
    { label: 'NIS/NSS/NDS', val: identitasSekolah.nisNssNds },
    { label: 'Alamat Sekolah', val: identitasSekolah.alamatSekolah },
    { label: '', val: `Kode Pos : ${identitasSekolah.kodePos}, Telp. ${identitasSekolah.telp}` },
    { label: 'Kelurahan / Desa', val: identitasSekolah.kelurahan },
    { label: 'Kecamatan', val: identitasSekolah.kecamatan },
    { label: 'Kota/Kabupaten', val: identitasSekolah.kota },
    { label: 'Provinsi', val: identitasSekolah.provinsi },
    { label: 'Website', val: identitasSekolah.website },
    { label: 'E-mail', val: identitasSekolah.email },
  ];

  return (
    <div className="space-y-8 print:space-y-0">
      {/* Page 1: Identitas Satuan Pendidikan */}
      <div className="bg-white p-10 sm:p-14 rounded-3xl border border-slate-200 shadow-md text-slate-950 printable-card page-break-after max-w-[794px] mx-auto min-h-[1000px] flex flex-col justify-between">
        <div className="space-y-12">
          <div className="text-center space-y-1.5 pt-4">
            <h2 className="text-2xl font-black tracking-widest uppercase">RAPOR</h2>
            <h3 className="text-lg font-extrabold tracking-wide uppercase text-slate-800">
              {jenjangInfo.identitasTitle}
            </h3>
          </div>

          <div className="max-w-xl mx-auto">
            <table className="w-full text-sm border-collapse">
              <tbody>
                {schoolRows.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 w-48 align-top font-medium text-slate-700">{row.label}</td>
                    <td className="py-2.5 w-6 align-top text-center font-bold">{row.label ? ':' : ''}</td>
                    <td className={`py-2.5 align-top ${row.bold ? 'font-bold text-slate-950' : 'text-slate-900'}`}>
                      {row.val}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="text-center text-xs text-slate-400 border-t border-slate-100 pt-4">
          Identitas Satuan Pendidikan — {identitasSekolah.namaSekolah}
        </div>
      </div>

      {/* Page 2: KETERANGAN DIRI MURID (1 - 18) */}
      <div className="bg-white p-10 sm:p-12 rounded-3xl border border-slate-200 shadow-md text-slate-950 printable-card page-break-after max-w-[794px] mx-auto">
        <h3 className="text-center text-base font-black uppercase tracking-wider mb-6">
          KETERANGAN DIRI MURID
        </h3>

        <table className="w-full text-xs sm:text-[13px] border-collapse">
          <tbody>
            {[
              ['1.', 'Nama Peserta Didik (Lengkap)', ':', identitasMurid.namaLengkap, true],
              ['2.', 'Nomor Induk / NISN', ':', identitasMurid.noIndukNisn, false],
              ['3.', 'Tempat, Tanggal Lahir', ':', identitasMurid.ttl, false],
              ['4.', 'Jenis Kelamin', ':', identitasMurid.jenisKelamin, false],
              ['5.', 'Agama', ':', identitasMurid.agama, false],
              ['6.', 'Status dalam Keluarga', ':', identitasMurid.statusDalamKeluarga, false],
              ['7.', 'Anak ke', ':', identitasMurid.anakKe, false],
              ['8.', 'Alamat Peserta Didik', ':', identitasMurid.alamatPesertaDidik, false],
              ['9.', 'Kecamatan', ':', identitasMurid.kecamatan, false],
              ['10.', 'Kabupaten/Kota', ':', identitasMurid.kabupatenKota, false],
              ['11.', 'Nama Orang Tua', '', '', false],
              ['', 'a. Ayah', ':', identitasMurid.namaAyah, false],
              ['', 'b. Ibu', ':', identitasMurid.namaIbu, false],
              ['12.', 'Alamat Orang Tua', ':', identitasMurid.alamatOrangTua, false],
              ['13.', 'Nomor Telepon Rumah', ':', identitasMurid.teleponRumah, false],
              ['14.', 'Pekerjaan Orang Tua', '', '', false],
              ['', 'a. Ayah', ':', identitasMurid.pekerjaanAyah, false],
              ['', 'b. Ibu', ':', identitasMurid.pekerjaanIbu, false],
              ['15.', 'Nama Wali Siswa', ':', identitasMurid.namaWali, false],
              ['16.', 'Alamat Wali Siswa', ':', identitasMurid.alamatWali, false],
              ['17.', 'Nomor Telepon Wali Siswa', ':', identitasMurid.teleponWali, false],
              ['18.', 'Pekerjaan Wali Siswa', ':', identitasMurid.pekerjaanWali, false],
            ].map(([no, lbl, colon, val, isBold], idx) => (
              <tr key={idx}>
                <td className="py-1 w-8 align-top text-slate-700">{no}</td>
                <td className="py-1 w-56 align-top text-slate-800">{lbl}</td>
                <td className="py-1 w-4 align-top text-center">{colon}</td>
                <td className={`py-1 align-top ${isBold ? 'font-bold text-slate-950 uppercase' : 'text-slate-900'}`}>
                  {val}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Pas Foto 3x4 & Signature Kepala Sekolah */}
        <div className="flex items-start justify-between pt-10 px-6 sm:px-12">
          <div className="w-24 h-32 border-2 border-slate-700 flex flex-col items-center justify-center text-[11px] text-slate-500 overflow-hidden bg-slate-50">
            {identitasMurid.fotoUrl ? (
              <img src={identitasMurid.fotoUrl} alt={identitasMurid.namaLengkap} className="w-full h-full object-cover" />
            ) : (
              <>
                <span>Pas Foto</span>
                <span className="font-bold">3 x 4</span>
              </>
            )}
          </div>

          <div className="text-xs sm:text-[13px] space-y-14 min-w-[220px]">
            <div>
              <p>
                {identitasSekolah.kota}, {identitasSekolah.tanggalIdentitas}
              </p>
              <p>Kepala Sekolah,</p>
            </div>
            <div>
              <p className="font-bold underline">{kepsekName}</p>
              <p className="text-xs text-slate-700">NIP {kepsekNip}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Optional Page 3: Keterangan Pindah Sekolah Keluar & Masuk */}
      {includePindahSheet && (
        <div className="bg-white p-10 sm:p-12 rounded-3xl border border-slate-200 shadow-md text-slate-950 printable-card page-break-after max-w-[794px] mx-auto space-y-8">
          <div className="space-y-3">
            <h3 className="text-center text-sm font-black uppercase tracking-wider">
              KETERANGAN PINDAH SEKOLAH
            </h3>
            <p className="text-xs font-medium">Nama Peserta Didik: {identitasMurid.namaLengkap}</p>
            <table className="w-full text-xs border border-slate-700 border-collapse">
              <thead>
                <tr className="bg-slate-100">
                  <th colSpan={4} className="border border-slate-700 p-1.5 text-center font-bold">
                    KELUAR
                  </th>
                </tr>
                <tr className="bg-slate-50 text-[11px]">
                  <th className="border border-slate-700 p-1.5 w-24">Tanggal</th>
                  <th className="border border-slate-700 p-1.5 w-28">Kelas yang ditinggalkan</th>
                  <th className="border border-slate-700 p-1.5">Sebab-sebab Keluar atau Atas Permintaan (Tertulis)</th>
                  <th className="border border-slate-700 p-1.5 w-52">
                    Tanda Tangan Kepala Sekolah, Stempel Sekolah, dan Tanda Tangan Orang Tua/Wali
                  </th>
                </tr>
              </thead>
              <tbody>
                {[1, 2, 3].map((row) => (
                  <tr key={row}>
                    <td className="border border-slate-700 p-2 align-top h-24"></td>
                    <td className="border border-slate-700 p-2 align-top"></td>
                    <td className="border border-slate-700 p-2 align-top"></td>
                    <td className="border border-slate-700 p-2 align-top text-[10px] space-y-8">
                      <p>....................., ....................</p>
                      <div>
                        <p>Kepala Sekolah</p>
                        <p className="mt-6">...........................................</p>
                        <p>NIP. ..................................</p>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3">
            <table className="w-full text-xs border border-slate-700 border-collapse">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-700 p-1.5 w-10">NO</th>
                  <th colSpan={3} className="border border-slate-700 p-1.5 text-center font-bold">
                    MASUK
                  </th>
                </tr>
              </thead>
              <tbody>
                {[1, 2].map((row) => (
                  <tr key={row}>
                    <td className="border border-slate-700 p-2 text-center align-top font-bold">{row}</td>
                    <td className="border border-slate-700 p-2 align-top w-48 space-y-1 text-[11px]">
                      <p>1. Nama Siswa</p>
                      <p>2. Nomor Induk</p>
                      <p>3. Nama Sekolah</p>
                      <p>4. Masuk di Sekolah ini:</p>
                      <p className="pl-3">a. Tanggal</p>
                      <p className="pl-3">b. Di Kelas</p>
                      <p>5. Tahun Pelajaran</p>
                    </td>
                    <td className="border border-slate-700 p-2 align-top space-y-1 text-[11px] text-slate-400">
                      <p>...........................................</p>
                      <p>...........................................</p>
                      <p>...........................................</p>
                      <p>&nbsp;</p>
                      <p>...........................................</p>
                      <p>...........................................</p>
                      <p>...........................................</p>
                    </td>
                    <td className="border border-slate-700 p-2 align-top text-[10px] w-48">
                      <p>....................., ....................</p>
                      <p>Kepala Sekolah</p>
                      <p className="mt-10">...........................................</p>
                      <p>NIP. ..................................</p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

interface RaporSemesterProps {
  bundle: RaporSiswaBundle;
  showDetailedScores: boolean;
}

export const RaporSemesterView: React.FC<RaporSemesterProps> = ({ bundle, showDetailedScores }) => {
  const {
    identitasMurid,
    identitasSekolah,
    jenjangInfo,
    semesterObj,
    isGenap,
    groupedGrades,
    kokurikulerText,
    ekskulRows,
    absence,
    keputusanText,
    catatanWaliKelas,
    tanggalPembagian,
    waliKelasName,
    waliKelasNip,
    kepsekName,
    kepsekNip,
  } = bundle;

  return (
    <div className="bg-white p-7 sm:p-11 rounded-3xl border border-slate-200 shadow-md space-y-5 text-slate-950 printable-card page-break-after max-w-[794px] mx-auto">
      {/* Header matching Cetak Rapor Sem1/Sem2.html */}
      <div className="text-center space-y-0.5 pb-1">
        <h2 className="text-base sm:text-lg font-black uppercase tracking-wide text-slate-950">
          LAPORAN HASIL BELAJAR MURID
        </h2>
        <p className="text-sm font-black uppercase tracking-wider text-slate-900">(RAPOR)</p>
      </div>

      {/* 2-Column Student & School Metadata Header */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-x-4 gap-y-1 text-xs pb-1">
        <div className="sm:col-span-7 space-y-1">
          <div className="flex">
            <span className="w-28 shrink-0 text-slate-700">Nama Murid</span>
            <span className="w-3 shrink-0">:</span>
            <span className="font-bold text-slate-950 uppercase">{identitasMurid.namaLengkap}</span>
          </div>
          <div className="flex">
            <span className="w-28 shrink-0 text-slate-700">NIS / NISN</span>
            <span className="w-3 shrink-0">:</span>
            <span className="font-mono text-slate-900">{identitasMurid.noIndukNisn}</span>
          </div>
          <div className="flex">
            <span className="w-28 shrink-0 text-slate-700">Sekolah</span>
            <span className="w-3 shrink-0">:</span>
            <span className="font-semibold text-slate-900">{identitasSekolah.namaSekolah}</span>
          </div>
          <div className="flex">
            <span className="w-28 shrink-0 text-slate-700">Alamat</span>
            <span className="w-3 shrink-0">:</span>
            <span className="text-slate-800">{identitasSekolah.alamatSekolah}</span>
          </div>
        </div>

        <div className="sm:col-span-5 space-y-1">
          <div className="flex">
            <span className="w-28 shrink-0 text-slate-700">Kelas</span>
            <span className="w-3 shrink-0">:</span>
            <span className="font-bold text-slate-950">{jenjangInfo.kelasLabel}</span>
          </div>
          <div className="flex">
            <span className="w-28 shrink-0 text-slate-700">Fase</span>
            <span className="w-3 shrink-0">:</span>
            <span className="font-bold text-slate-950">{jenjangInfo.fase}</span>
          </div>
          <div className="flex">
            <span className="w-28 shrink-0 text-slate-700">Semester</span>
            <span className="w-3 shrink-0">:</span>
            <span className="font-bold text-slate-950">{isGenap ? '2 (Genap)' : '1 (Ganjil)'}</span>
          </div>
          <div className="flex">
            <span className="w-28 shrink-0 text-slate-700">Tahun Ajaran</span>
            <span className="w-3 shrink-0">:</span>
            <span className="font-bold text-slate-950">{semesterObj.tahunPelajaran}</span>
          </div>
        </div>
      </div>

      {/* Academic Table (No. | Mata Pelajaran | [Formatif/STS/SAS optional] | Nilai Akhir | Capaian Kompetensi) */}
      <table className="w-full text-left text-xs border border-slate-700 border-collapse">
        <thead>
          <tr className="bg-slate-200/80 text-slate-950 font-bold text-[11px] text-center">
            <th className="p-2 border border-slate-700 w-9">No.</th>
            <th className="p-2 border border-slate-700 w-44">Mata Pelajaran</th>
            {showDetailedScores && (
              <>
                <th className="p-1.5 border border-slate-700 w-12">Fmt</th>
                <th className="p-1.5 border border-slate-700 w-11">STS</th>
                <th className="p-1.5 border border-slate-700 w-11">SAS</th>
              </>
            )}
            <th className="p-2 border border-slate-700 w-16 leading-tight">
              Nilai
              <br />
              Akhir
            </th>
            <th className="p-2 border border-slate-700">Capaian Kompetensi</th>
          </tr>
        </thead>
        <tbody>
          {groupedGrades.length === 0 ? (
            <tr>
              <td colSpan={showDetailedScores ? 7 : 4} className="p-4 text-center border border-slate-700 text-slate-500 italic">
                Belum ada mata pelajaran terdaftar pada kelas ini di Master Data Mapel.
              </td>
            </tr>
          ) : (
            groupedGrades.map((grp) => (
              <React.Fragment key={grp.group}>
                <tr className="bg-slate-100 font-bold text-slate-900 text-[11px]">
                  <td colSpan={showDetailedScores ? 7 : 4} className="px-2.5 py-1.5 border border-slate-700">
                    {grp.group}
                  </td>
                </tr>
                {grp.items.map((item, idx) => (
                  <tr key={`${grp.group}-${idx}`} className="align-middle">
                    <td className="p-2 text-center border border-slate-700 font-medium">{item.noLabel}</td>
                    <td className="p-2 border border-slate-700 font-semibold text-slate-900">{item.mapel}</td>
                    {showDetailedScores && (
                      <>
                        <td className="p-1.5 text-center border border-slate-700 font-mono text-[11px]">
                          {item.formatif ?? '-'}
                        </td>
                        <td className="p-1.5 text-center border border-slate-700 font-mono text-[11px]">
                          {item.sts ?? '-'}
                        </td>
                        <td className="p-1.5 text-center border border-slate-700 font-mono text-[11px]">
                          {item.sas ?? '-'}
                        </td>
                      </>
                    )}
                    <td className="p-2 text-center border border-slate-700 font-bold text-sm text-slate-950">
                      {item.nilaiAkhir ?? '-'}
                    </td>
                    <td className="p-2 border border-slate-700 text-[11px] leading-relaxed text-slate-800">
                      <p>{item.capaianMaksimal}</p>
                      {item.capaianMinimum && (
                        <p className="mt-1 border-t border-dotted border-slate-300 pt-1">{item.capaianMinimum}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </React.Fragment>
            ))
          )}
        </tbody>
      </table>

      {/* Kokurikuler (2025 Kemendikdasmen 8 Dimensi Profil Lulusan) */}
      <table className="w-full text-left text-xs border border-slate-700 border-collapse">
        <thead>
          <tr className="bg-slate-100 font-bold text-slate-950">
            <th className="px-3 py-1.5 border border-slate-700">Kokurikuler</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="px-3 py-2.5 border border-slate-700 text-[11.5px] leading-relaxed whitespace-pre-line text-slate-800">
              {kokurikulerText}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Ekstrakurikuler (No. | Ekstrakurikuler | Keterangan) */}
      <table className="w-full text-left text-xs border border-slate-700 border-collapse">
        <thead>
          <tr className="bg-slate-100 font-bold text-slate-950 text-center text-[11px]">
            <th className="p-1.5 border border-slate-700 w-9">No.</th>
            <th className="p-1.5 border border-slate-700 w-48">Ekstrakurikuler</th>
            <th className="p-1.5 border border-slate-700">Keterangan</th>
          </tr>
        </thead>
        <tbody>
          {ekskulRows.length === 0 ? (
            <tr>
              <td className="p-2 text-center border border-slate-700">1</td>
              <td className="p-2 border border-slate-700 text-slate-500">-</td>
              <td className="p-2 border border-slate-700 text-slate-500">-</td>
            </tr>
          ) : (
            ekskulRows.map((row) => (
              <tr key={row.no}>
                <td className="p-2 text-center border border-slate-700">{row.no}</td>
                <td className="p-2 border border-slate-700 font-semibold text-slate-900">{row.nama}</td>
                <td className="p-2 border border-slate-700 text-[11px] text-slate-800">{row.keterangan}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      {/* Ketidakhadiran + Keputusan (Genap) */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
        <div className={isGenap ? 'sm:col-span-6' : 'sm:col-span-7'}>
          <table className="w-full text-xs border border-slate-700 border-collapse h-full">
            <thead>
              <tr className="bg-slate-100 font-bold text-slate-950">
                <th colSpan={3} className="px-3 py-1.5 border border-slate-700 text-center">
                  Ketidakhadiran
                </th>
              </tr>
            </thead>
            <tbody className="text-[11.5px]">
              <tr>
                <td className="px-3 py-1.5 border border-slate-700 w-44">Sakit</td>
                <td className="px-2 py-1.5 border border-slate-700 text-center font-bold w-14">{absence.sakit}</td>
                <td className="px-3 py-1.5 border border-slate-700">hari</td>
              </tr>
              <tr>
                <td className="px-3 py-1.5 border border-slate-700">Izin</td>
                <td className="px-2 py-1.5 border border-slate-700 text-center font-bold">{absence.izin}</td>
                <td className="px-3 py-1.5 border border-slate-700">hari</td>
              </tr>
              <tr>
                <td className="px-3 py-1.5 border border-slate-700">Tanpa Keterangan</td>
                <td className="px-2 py-1.5 border border-slate-700 text-center font-bold">{absence.alpa}</td>
                <td className="px-3 py-1.5 border border-slate-700">hari</td>
              </tr>
            </tbody>
          </table>
        </div>

        {isGenap && (
          <div className="sm:col-span-6">
            <table className="w-full text-xs border border-slate-700 border-collapse h-full">
              <thead>
                <tr className="bg-slate-100 font-bold text-slate-950">
                  <th className="px-3 py-1.5 border border-slate-700 text-left">Keputusan:</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-3 py-2.5 border border-slate-700 text-[11.5px] leading-relaxed align-middle">
                    <p className="text-slate-700">Berdasarkan seluruh capaian kompetensi,</p>
                    <p className="text-slate-700">murid dinyatakan:</p>
                    <p className="font-black text-sm text-slate-950 uppercase mt-2 tracking-wide">
                      {keputusanText}
                    </p>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Catatan Wali Kelas */}
      <table className="w-full text-left text-xs border border-slate-700 border-collapse">
        <thead>
          <tr className="bg-slate-100 font-bold text-slate-950">
            <th className="px-3 py-1.5 border border-slate-700">Catatan Wali Kelas</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="px-3 py-2.5 border border-slate-700 text-[11.5px] leading-relaxed text-slate-800">
              {catatanWaliKelas}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Tanggapan Orang Tua / Wali Murid */}
      <table className="w-full text-left text-xs border border-slate-700 border-collapse">
        <thead>
          <tr className="bg-slate-100 font-bold text-slate-950">
            <th className="px-3 py-1.5 border border-slate-700">Tanggapan Orang Tua / Wali Murid</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="px-3 py-6 border border-slate-700"></td>
          </tr>
        </tbody>
      </table>

      {/* Kemendikdasmen Official Signatures */}
      <div className="pt-4 space-y-6 text-xs text-slate-950">
        <div className="grid grid-cols-2 gap-8 px-4 sm:px-10">
          <div className="space-y-14">
            <div>
              <p>Mengetahui,</p>
              <p>Orang Tua Murid</p>
            </div>
            <p className="font-medium">...........................................</p>
          </div>

          <div className="space-y-14 pl-4 sm:pl-12">
            <div>
              <p>
                {identitasSekolah.kota}, {tanggalPembagian}
              </p>
              <p>Wali {jenjangInfo.kelasLabel}</p>
            </div>
            <div>
              <p className="font-bold underline">{waliKelasName}</p>
              <p className="text-[11px] text-slate-700">NIP {waliKelasNip}</p>
            </div>
          </div>
        </div>

        <div className="text-center space-y-14 pt-1">
          <div>
            <p>Mengetahui,</p>
            <p>Kepala Sekolah</p>
          </div>
          <div>
            <p className="font-bold underline">{kepsekName}</p>
            <p className="text-[11px] text-slate-700">NIP {kepsekNip}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PenerimaanProps {
  bundles: RaporSiswaBundle[];
  classLabel: string;
  semesterLabel: string;
  tahunPelajaran: string;
}

export const PenerimaanRaporView: React.FC<PenerimaanProps> = ({
  bundles,
  classLabel,
  semesterLabel,
  tahunPelajaran,
}) => {
  const first = bundles[0];

  return (
    <div className="bg-white p-8 sm:p-12 rounded-3xl border border-slate-200 shadow-md text-slate-950 printable-card max-w-[794px] mx-auto space-y-6">
      <div className="text-center space-y-0.5">
        <h3 className="text-sm font-black uppercase tracking-wide">
          DAFTAR PENERIMAAN RAPOR {semesterLabel.toUpperCase()}
        </h3>
        <h4 className="text-sm font-bold uppercase">KELAS {classLabel.toUpperCase()}</h4>
        <p className="text-xs font-bold uppercase text-slate-700">
          {first?.identitasSekolah.namaSekolah || 'SEKOLAH'} TAHUN AJARAN {tahunPelajaran}
        </p>
      </div>

      <table className="w-full text-xs border border-slate-700 border-collapse">
        <thead>
          <tr className="bg-slate-100 font-bold text-center">
            <th className="p-2 border border-slate-700 w-10">No</th>
            <th className="p-2 border border-slate-700 text-left">Nama Siswa</th>
            <th className="p-2 border border-slate-700 text-left w-52">Nama Orangtua / Wali</th>
            <th className="p-2 border border-slate-700 w-44">Tanda Tangan</th>
          </tr>
        </thead>
        <tbody>
          {bundles.map((b, idx) => {
            const ortu =
              b.identitasMurid.namaAyah !== '-'
                ? b.identitasMurid.namaAyah
                : b.identitasMurid.namaIbu !== '-'
                ? b.identitasMurid.namaIbu
                : b.identitasMurid.namaWali;
            return (
              <tr key={b.student?.id || idx}>
                <td className="p-2 border border-slate-700 text-center">{idx + 1}</td>
                <td className="p-2 border border-slate-700 font-semibold">{b.identitasMurid.namaLengkap}</td>
                <td className="p-2 border border-slate-700">{ortu}</td>
                <td className="p-2 border border-slate-700 text-slate-500 text-[11px]">
                  {idx + 1}. ............................
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="grid grid-cols-2 gap-8 pt-6 px-6 text-xs">
        <div className="space-y-14">
          <div>
            <p>Mengetahui,</p>
            <p>Kepala Sekolah</p>
          </div>
          <div>
            <p className="font-bold underline">{first?.kepsekName || 'Kepala Sekolah'}</p>
            <p className="text-[11px] text-slate-700">NIP {first?.kepsekNip || '-'}</p>
          </div>
        </div>
        <div className="space-y-14 pl-8">
          <div>
            <p>
              {first?.identitasSekolah.kota || 'Jakarta'}, {first?.tanggalPembagian || ''}
            </p>
            <p>Wali {classLabel}</p>
          </div>
          <div>
            <p className="font-bold underline">{first?.waliKelasName || 'Wali Kelas'}</p>
            <p className="text-[11px] text-slate-700">NIP {first?.waliKelasNip || '-'}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

interface LabelProps {
  bundles: RaporSiswaBundle[];
}

export const LabelRaporView: React.FC<LabelProps> = ({ bundles }) => {
  return (
    <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-md text-slate-950 printable-card max-w-[794px] mx-auto space-y-4">
      <div className="text-center pb-2 border-b border-slate-200 no-print">
        <h3 className="text-sm font-black uppercase tracking-wide">
          Label Sampul / Map Rapor Peserta Didik ({bundles.length} Label)
        </h3>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {bundles.map((b, idx) => (
          <div
            key={b.student?.id || idx}
            className="border-2 border-slate-800 rounded-lg p-5 text-center space-y-1.5 bg-white"
          >
            <p className="text-sm font-black uppercase tracking-wide text-slate-950">
              {b.identitasMurid.namaLengkap}
            </p>
            <p className="text-xs font-mono text-slate-700">
              NISN / NIS: {b.identitasMurid.nisn} / {b.identitasMurid.nis}
            </p>
            <p className="text-xs font-bold text-slate-800">{b.jenjangInfo.kelasLabel}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

interface LegerProps {
  bundles: RaporSiswaBundle[];
  mapelList: string[];
  classLabel: string;
  semesterLabel: string;
  tahunPelajaran: string;
}

export const LegerNilaiView: React.FC<LegerProps> = ({
  bundles,
  mapelList,
  classLabel,
  semesterLabel,
  tahunPelajaran,
}) => {
  // Compute ranks
  const sortedByAvg = [...bundles]
    .map((b) => ({ id: b.student?.id || b.identitasMurid.namaLengkap, avg: b.averageScore ?? 0 }))
    .sort((a, b) => b.avg - a.avg);
  const rankMap = new Map<string, number>();
  sortedByAvg.forEach((x, idx) => rankMap.set(x.id, idx + 1));

  return (
    <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-md text-slate-950 space-y-4 overflow-x-auto">
      <div className="text-center space-y-0.5">
        <h3 className="text-sm font-black uppercase tracking-wide text-slate-950">
          LEGER NILAI RAPOR — {classLabel.toUpperCase()}
        </h3>
        <p className="text-xs text-slate-600 font-medium">
          Semester {semesterLabel} • Tahun Ajaran {tahunPelajaran} • {bundles.length} Siswa
        </p>
      </div>

      <table className="w-full text-[11px] border border-slate-400 border-collapse">
        <thead>
          <tr className="bg-slate-900 text-white font-bold text-center">
            <th className="p-2 border border-slate-600 w-8">No</th>
            <th className="p-2 border border-slate-600 w-24">NISN / NIS</th>
            <th className="p-2 border border-slate-600 text-left min-w-[160px]">Nama Murid</th>
            {mapelList.map((m) => (
              <th key={m} className="p-1.5 border border-slate-600 min-w-[72px]" title={m}>
                {m.length > 12 ? `${m.slice(0, 11)}…` : m}
              </th>
            ))}
            <th className="p-2 border border-slate-600 bg-indigo-900">Jumlah</th>
            <th className="p-2 border border-slate-600 bg-indigo-900">Rata2</th>
            <th className="p-2 border border-slate-600 bg-emerald-900">Rank</th>
            <th className="p-1.5 border border-slate-600 w-8">S</th>
            <th className="p-1.5 border border-slate-600 w-8">I</th>
            <th className="p-1.5 border border-slate-600 w-8">A</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {bundles.map((b, idx) => {
            const total = b.grades.reduce((sum, g) => sum + (g.nilaiAkhir ?? 0), 0);
            const rankKey = b.student?.id || b.identitasMurid.namaLengkap;
            return (
              <tr key={rankKey || idx} className="hover:bg-slate-50">
                <td className="p-1.5 border border-slate-300 text-center font-mono">{idx + 1}</td>
                <td className="p-1.5 border border-slate-300 text-center font-mono text-[10px]">
                  {b.identitasMurid.nisn !== '-' ? b.identitasMurid.nisn : b.identitasMurid.nis}
                </td>
                <td className="p-1.5 border border-slate-300 font-bold text-slate-900">
                  {b.identitasMurid.namaLengkap}
                </td>
                {mapelList.map((m) => {
                  const found = b.grades.find((g) => g.mapel === m);
                  const val = found?.nilaiAkhir;
                  return (
                    <td
                      key={m}
                      className={`p-1.5 border border-slate-300 text-center font-mono ${
                        typeof val === 'number' && val < 70
                          ? 'text-rose-700 font-bold bg-rose-50/50'
                          : 'text-slate-800'
                      }`}
                    >
                      {val ?? '-'}
                    </td>
                  );
                })}
                <td className="p-1.5 border border-slate-300 text-center font-mono font-bold bg-indigo-50/40">
                  {total > 0 ? total : '-'}
                </td>
                <td className="p-1.5 border border-slate-300 text-center font-mono font-black text-indigo-900 bg-indigo-50/70">
                  {b.averageScore ?? '-'}
                </td>
                <td className="p-1.5 border border-slate-300 text-center font-bold text-emerald-800 bg-emerald-50/50">
                  {b.averageScore !== null ? rankMap.get(rankKey) : '-'}
                </td>
                <td className="p-1.5 border border-slate-300 text-center font-mono">{b.absence.sakit}</td>
                <td className="p-1.5 border border-slate-300 text-center font-mono">{b.absence.izin}</td>
                <td className="p-1.5 border border-slate-300 text-center font-mono">{b.absence.alpa}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

interface GrafikNilaiProps {
  bundle: RaporSiswaBundle;
  semesterLabel: string;
  tahunPelajaran: string;
}

export const GrafikNilaiSiswaView: React.FC<GrafikNilaiProps> = ({
  bundle,
  semesterLabel,
  tahunPelajaran,
}) => {
  const kktp = getDefaultKktpConfig();
  const chartData = bundle.grades.map((g, idx) => ({
    no: idx + 1,
    mapel: g.mapel,
    shortMapel: g.mapel.length > 14 ? `${g.mapel.slice(0, 13)}…` : g.mapel,
    nilai: typeof g.nilaiAkhir === 'number' ? g.nilaiAkhir : 0,
    hasScore: typeof g.nilaiAkhir === 'number',
    predikat: g.predikat,
  }));

  return (
    <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-md text-slate-950 printable-card max-w-[920px] mx-auto space-y-6">
      <div className="text-center border-b-2 border-slate-900 pb-3 space-y-1">
        <p className="text-xs font-bold uppercase tracking-widest text-slate-600">
          {bundle.identitasSekolah.namaSekolah}
        </p>
        <h3 className="text-base font-black uppercase tracking-wide text-slate-950">
          GRAFIK CAPAIAN NILAI RAPOR MURID
        </h3>
        <p className="text-xs text-slate-600 font-medium">
          {bundle.identitasMurid.namaLengkap} &bull; {bundle.jenjangInfo.kelasLabel} &bull; Semester {semesterLabel} ({tahunPelajaran})
        </p>
      </div>

      <div className="h-[320px] w-full bg-slate-50/70 rounded-2xl border border-slate-200 p-4 print:bg-white">
        {chartData.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            Belum ada mata pelajaran untuk ditampilkan pada grafik.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 16, right: 20, left: 0, bottom: 48 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="shortMapel"
                angle={-25}
                textAnchor="end"
                height={60}
                tick={{ fontSize: 10, fill: '#334155', fontWeight: 600 }}
              />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#475569' }} />
              <Tooltip
                formatter={(value: any, _name: any, props: any) => [
                  props?.payload?.hasScore ? `${value} (${props?.payload?.predikat || '-'})` : 'Belum ada nilai',
                  props?.payload?.mapel || 'Nilai Akhir',
                ]}
              />
              <ReferenceLine
                y={kktp.kktpBatasTuntas}
                stroke="#ef4444"
                strokeDasharray="4 4"
                label={{
                  value: `KKTP ${kktp.kktpBatasTuntas}`,
                  position: 'right',
                  fill: '#dc2626',
                  fontSize: 10,
                  fontWeight: 700,
                }}
              />
              <Bar dataKey="nilai" radius={[6, 6, 0, 0]} maxBarSize={42}>
                {chartData.map((entry, idx) => (
                  <Cell
                    key={`cell-${idx}`}
                    fill={
                      !entry.hasScore
                        ? '#cbd5e1'
                        : entry.nilai >= kktp.sangatBaikMin
                          ? '#059669'
                          : entry.nilai >= kktp.kktpBatasTuntas
                            ? '#2563eb'
                            : '#f59e0b'
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      <table className="w-full text-xs border border-slate-300 border-collapse">
        <thead>
          <tr className="bg-slate-100 font-bold text-slate-800">
            <th className="p-2 border border-slate-300 text-center w-12">No</th>
            <th className="p-2 border border-slate-300 text-left">Mata Pelajaran</th>
            <th className="p-2 border border-slate-300 text-center w-24">Nilai Akhir</th>
            <th className="p-2 border border-slate-300 text-center w-24">Predikat</th>
            <th className="p-2 border border-slate-300 text-center w-36">Status KKTP ({kktp.kktpBatasTuntas})</th>
          </tr>
        </thead>
        <tbody>
          {bundle.grades.map((g, idx) => {
            const hasVal = typeof g.nilaiAkhir === 'number';
            const tuntas = hasVal && (g.nilaiAkhir as number) >= kktp.kktpBatasTuntas;
            return (
              <tr key={g.mapel + idx} className="hover:bg-slate-50">
                <td className="p-2 border border-slate-300 text-center font-mono">{idx + 1}</td>
                <td className="p-2 border border-slate-300 font-semibold text-slate-900">{g.mapel}</td>
                <td className="p-2 border border-slate-300 text-center font-mono font-bold">
                  {hasVal ? g.nilaiAkhir : '-'}
                </td>
                <td className="p-2 border border-slate-300 text-center font-bold">{g.predikat}</td>
                <td className="p-2 border border-slate-300 text-center">
                  {hasVal ? (
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        tuntas ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {tuntas ? 'Tuntas' : 'Perlu Bimbingan'}
                    </span>
                  ) : (
                    <span className="text-slate-400">-</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
