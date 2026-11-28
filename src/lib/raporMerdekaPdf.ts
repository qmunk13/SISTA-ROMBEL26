import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { RaporSiswaBundle } from './raporMerdekaEngine';

const imageDataUrlCache: Record<string, string | null> = {};

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  if (url in imageDataUrlCache) return imageDataUrlCache[url];
  try {
    const res = await fetch(url);
    if (!res.ok) {
      imageDataUrlCache[url] = null;
      return null;
    }
    const blob = await res.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    imageDataUrlCache[url] = dataUrl;
    return dataUrl;
  } catch {
    imageDataUrlCache[url] = null;
    return null;
  }
}

export async function preloadRaporAssets() {
  const [frameDataUrl, tutwuriDataUrl] = await Promise.all([
    loadImageAsDataUrl('/rapor-cover-frame.jpg'),
    loadImageAsDataUrl('/rapor-tutwuri.jpg'),
  ]);
  return { frameDataUrl, tutwuriDataUrl };
}

export function appendCoverPage(
  doc: jsPDF,
  bundle: RaporSiswaBundle,
  assets: { frameDataUrl: string | null; tutwuriDataUrl: string | null },
  isFirstPage: boolean
) {
  if (!isFirstPage) doc.addPage();

  const pw = doc.internal.pageSize.getWidth(); // 210
  const ph = doc.internal.pageSize.getHeight(); // 297

  // Ornate border frame matching Cover.html
  if (assets.frameDataUrl) {
    doc.addImage(assets.frameDataUrl, 'JPEG', 10, 10, pw - 20, ph - 20);
  } else {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(1.2);
    doc.rect(14, 14, pw - 28, ph - 28);
    doc.setLineWidth(0.35);
    doc.rect(16.5, 16.5, pw - 33, ph - 33);
  }

  // Tut Wuri Handayani Emblem
  if (assets.tutwuriDataUrl) {
    doc.addImage(assets.tutwuriDataUrl, 'JPEG', (pw - 36) / 2, 34, 36, 36);
  }

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(22);
  doc.text('RAPOR', pw / 2, 88, { align: 'center' });
  doc.text('MURID', pw / 2, 98, { align: 'center' });

  doc.setFontSize(14);
  const coverLines = bundle.jenjangInfo.coverTitle.split('\n');
  let titleY = 112;
  coverLines.forEach((ln) => {
    doc.text(ln, pw / 2, titleY, { align: 'center' });
    titleY += 7.5;
  });

  // Nama Sekolah subtitled cleanly
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(51, 65, 85);
  doc.text(bundle.identitasSekolah.namaSekolah.toUpperCase(), pw / 2, titleY + 6, { align: 'center' });

  // Student Name Box
  const boxW = 128;
  const boxX = (pw - boxW) / 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  doc.text('Nama Murid:', pw / 2, 162, { align: 'center' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.setFillColor(255, 255, 255);
  doc.rect(boxX, 166, boxW, 13, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text(String(bundle.identitasMurid.namaLengkap).toUpperCase(), pw / 2, 174.5, { align: 'center' });

  // NISN / NIS Box
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  doc.text('NISN / NIS:', pw / 2, 193, { align: 'center' });

  doc.setDrawColor(15, 23, 42);
  doc.setFillColor(255, 255, 255);
  doc.rect(boxX, 197, boxW, 12, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`${bundle.identitasMurid.nisn} / ${bundle.identitasMurid.nis}`, pw / 2, 205, { align: 'center' });

  // Bottom Kementerian
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text('KEMENTERIAN PENDIDIKAN DASAR DAN MENENGAH', pw / 2, 248, { align: 'center' });
  doc.text('REPUBLIK INDONESIA', pw / 2, 255, { align: 'center' });
}

export function appendIdentitasPages(
  doc: jsPDF,
  bundle: RaporSiswaBundle,
  isFirstPage: boolean
) {
  // PAGE 1: Identitas Satuan Pendidikan
  if (!isFirstPage) doc.addPage();
  const pw = doc.internal.pageSize.getWidth();
  const margin = 20;
  const { identitasSekolah, jenjangInfo, identitasMurid } = bundle;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('RAPOR', pw / 2, 34, { align: 'center' });
  doc.setFontSize(13.5);
  doc.text(jenjangInfo.identitasTitle, pw / 2, 42, { align: 'center' });

  const schoolRows = [
    ['Nama Sekolah', ':', identitasSekolah.namaSekolah],
    ['NPSN', ':', identitasSekolah.npsn],
    ['NIS/NSS/NDS', ':', identitasSekolah.nisNssNds],
    ['Alamat Sekolah', ':', identitasSekolah.alamatSekolah],
    ['', '', `Kode Pos : ${identitasSekolah.kodePos}, Telp. ${identitasSekolah.telp}`],
    ['Kelurahan / Desa', ':', identitasSekolah.kelurahan],
    ['Kecamatan', ':', identitasSekolah.kecamatan],
    ['Kota/Kabupaten', ':', identitasSekolah.kota],
    ['Provinsi', ':', identitasSekolah.provinsi],
    ['Website', ':', identitasSekolah.website],
    ['E-mail', ':', identitasSekolah.email],
  ];

  autoTable(doc, {
    startY: 56,
    margin: { left: margin, right: margin },
    body: schoolRows,
    theme: 'plain',
    styles: {
      fontSize: 10.5,
      cellPadding: 3,
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'normal' },
      1: { cellWidth: 6, halign: 'center' },
      2: { cellWidth: pw - margin * 2 - 58, fontStyle: 'bold' },
    },
  });

  // PAGE 2: KETERANGAN DIRI MURID (1 - 18)
  doc.addPage();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('KETERANGAN DIRI MURID', pw / 2, 24, { align: 'center' });

  const muridRows = [
    ['1.', 'Nama Peserta Didik (Lengkap)', ':', identitasMurid.namaLengkap],
    ['2.', 'Nomor Induk / NISN', ':', identitasMurid.noIndukNisn],
    ['3.', 'Tempat, Tanggal Lahir', ':', identitasMurid.ttl],
    ['4.', 'Jenis Kelamin', ':', identitasMurid.jenisKelamin],
    ['5.', 'Agama', ':', identitasMurid.agama],
    ['6.', 'Status dalam Keluarga', ':', identitasMurid.statusDalamKeluarga],
    ['7.', 'Anak ke', ':', identitasMurid.anakKe],
    ['8.', 'Alamat Peserta Didik', ':', identitasMurid.alamatPesertaDidik],
    ['9.', 'Kecamatan', ':', identitasMurid.kecamatan],
    ['10.', 'Kabupaten/Kota', ':', identitasMurid.kabupatenKota],
    ['11.', 'Nama Orang Tua', '', ''],
    ['', 'a. Ayah', ':', identitasMurid.namaAyah],
    ['', 'b. Ibu', ':', identitasMurid.namaIbu],
    ['12.', 'Alamat Orang Tua', ':', identitasMurid.alamatOrangTua],
    ['13.', 'Nomor Telepon Rumah', ':', identitasMurid.teleponRumah],
    ['14.', 'Pekerjaan Orang Tua', '', ''],
    ['', 'a. Ayah', ':', identitasMurid.pekerjaanAyah],
    ['', 'b. Ibu', ':', identitasMurid.pekerjaanIbu],
    ['15.', 'Nama Wali Siswa', ':', identitasMurid.namaWali],
    ['16.', 'Alamat Wali Siswa', ':', identitasMurid.alamatWali],
    ['17.', 'Nomor Telepon Wali Siswa', ':', identitasMurid.teleponWali],
    ['18.', 'Pekerjaan Wali Siswa', ':', identitasMurid.pekerjaanWali],
  ];

  autoTable(doc, {
    startY: 34,
    margin: { left: 18, right: 18 },
    body: muridRows,
    theme: 'plain',
    styles: {
      fontSize: 9.5,
      cellPadding: 1.8,
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'left' },
      1: { cellWidth: 56 },
      2: { cellWidth: 5, halign: 'center' },
      3: { cellWidth: pw - 36 - 70 },
    },
  });

  const afterTableY = Math.min((doc as any).lastAutoTable.finalY + 12, 238);

  // Pas Foto 3x4 frame (left) + Kepala Sekolah signature (right)
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.4);
  doc.rect(52, afterTableY, 27, 36); // 3x4 proportion
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Pas Foto', 65.5, afterTableY + 16, { align: 'center' });
  doc.text('3 x 4', 65.5, afterTableY + 21, { align: 'center' });

  const sigX = 122;
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${identitasSekolah.kota}, ${identitasSekolah.tanggalIdentitas}`, sigX, afterTableY + 4);
  doc.text('Kepala Sekolah,', sigX, afterTableY + 9);
  doc.setFont('helvetica', 'bold');
  doc.text(bundle.kepsekName, sigX, afterTableY + 30);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`NIP ${bundle.kepsekNip}`, sigX, afterTableY + 35);
}

export function appendRaporSemesterPages(
  doc: jsPDF,
  bundle: RaporSiswaBundle,
  options: { showDetailedScores?: boolean; isFirstPage?: boolean } = {}
) {
  const { showDetailedScores = false, isFirstPage = true } = options;
  if (!isFirstPage) doc.addPage();

  const pw = doc.internal.pageSize.getWidth(); // 210
  const ph = doc.internal.pageSize.getHeight(); // 297
  const margin = 13;
  const usableW = pw - margin * 2;

  // Title centered exactly like Cetak Rapor Sem1/Sem2.html
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text('LAPORAN HASIL BELAJAR MURID', pw / 2, 15, { align: 'center' });
  doc.setFontSize(10.5);
  doc.text('(RAPOR)', pw / 2, 20, { align: 'center' });

  // 2-Column Metadata Header
  const metaStartY = 26;
  const c1L = margin;
  const c1C = margin + 27;
  const c1V = margin + 30;
  const c2L = margin + usableW * 0.6;
  const c2C = c2L + 26;
  const c2V = c2L + 29;

  const metaRowsLeft = [
    ['Nama Murid', bundle.identitasMurid.namaLengkap],
    ['NIS / NISN', bundle.identitasMurid.noIndukNisn],
    ['Sekolah', bundle.identitasSekolah.namaSekolah],
    ['Alamat', bundle.identitasSekolah.alamatSekolah],
  ];
  const metaRowsRight = [
    ['Kelas', bundle.jenjangInfo.kelasLabel],
    ['Fase', bundle.jenjangInfo.fase],
    ['Semester', bundle.isGenap ? '2 (Genap)' : '1 (Ganjil)'],
    ['Tahun Ajaran', bundle.semesterObj.tahunPelajaran],
  ];

  doc.setFontSize(8.5);
  metaRowsLeft.forEach((row, i) => {
    const y = metaStartY + i * 4.7;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(row[0], c1L, y);
    doc.text(':', c1C, y);
    doc.setFont('helvetica', i === 0 ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    const clipped = doc.splitTextToSize(row[1] || '-', 76)[0];
    doc.text(clipped, c1V, y);
  });

  metaRowsRight.forEach((row, i) => {
    const y = metaStartY + i * 4.7;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(row[0], c2L, y);
    doc.text(':', c2C, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(row[1] || '-', c2V, y);
  });

  // Academic Table grouped into Mata Pelajaran Wajib / Pilihan / Muatan Lokal
  const headRow = showDetailedScores
    ? [['No.', 'Mata Pelajaran', 'Fmt', 'STS', 'SAS', 'Nilai\nAkhir', 'Capaian Kompetensi']]
    : [['No.', 'Mata Pelajaran', 'Nilai\nAkhir', 'Capaian Kompetensi']];

  const colSpanTotal = showDetailedScores ? 7 : 4;
  const bodyRows: any[] = [];

  bundle.groupedGrades.forEach((grp) => {
    bodyRows.push([
      {
        content: grp.group,
        colSpan: colSpanTotal,
        styles: {
          fillColor: [241, 245, 249],
          fontStyle: 'bold',
          textColor: [15, 23, 42],
          fontSize: 8,
          cellPadding: 1.8,
        },
      },
    ]);

    grp.items.forEach((item) => {
      if (showDetailedScores) {
        bodyRows.push([
          item.noLabel,
          item.mapel,
          item.formatif !== null ? item.formatif : '-',
          item.sts !== null ? item.sts : '-',
          item.sas !== null ? item.sas : '-',
          item.nilaiAkhir !== null ? item.nilaiAkhir : '-',
          item.capaianKompetensi,
        ]);
      } else {
        bodyRows.push([
          item.noLabel,
          item.mapel,
          item.nilaiAkhir !== null ? item.nilaiAkhir : '-',
          item.capaianKompetensi,
        ]);
      }
    });
  });

  const columnStyles: any = showDetailedScores
    ? {
        0: { halign: 'center', cellWidth: 9 },
        1: { fontStyle: 'bold', cellWidth: 42 },
        2: { halign: 'center', cellWidth: 10 },
        3: { halign: 'center', cellWidth: 10 },
        4: { halign: 'center', cellWidth: 10 },
        5: { halign: 'center', fontStyle: 'bold', cellWidth: 13 },
        6: { cellWidth: usableW - 94, fontSize: 7.3 },
      }
    : {
        0: { halign: 'center', cellWidth: 9 },
        1: { fontStyle: 'bold', cellWidth: 48 },
        2: { halign: 'center', fontStyle: 'bold', cellWidth: 15 },
        3: { cellWidth: usableW - 72, fontSize: 7.6 },
      };

  autoTable(doc, {
    startY: metaStartY + 19,
    margin: { left: margin, right: margin, bottom: 16 },
    head: headRow,
    body: bodyRows,
    theme: 'grid',
    headStyles: {
      fillColor: [226, 232, 240],
      textColor: [15, 23, 42],
      fontSize: 8,
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
      lineColor: [100, 116, 139],
      lineWidth: 0.25,
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 2,
      valign: 'middle',
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
    },
    columnStyles,
    didDrawPage: () => {
      // Footer line matching Cetak Rapor Sem1/2
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Rapor Tahun Ajaran ${bundle.semesterObj.tahunPelajaran} - ${bundle.jenjangInfo.kelasLabel} - ${
          bundle.isGenap ? 'Semester 2 (Genap)' : 'Semester 1 (Ganjil)'
        } - ${bundle.identitasMurid.namaLengkap}`,
        margin,
        ph - 7
      );
    },
  });

  let curY = (doc as any).lastAutoTable.finalY + 4;

  // Ensure Kokurikuler box fits nicely or break page cleanly
  const kokurikulerLines = doc.splitTextToSize(bundle.kokurikulerText, usableW - 6);
  const kokuHeight = 8 + kokurikulerLines.length * 3.8;
  if (curY + kokuHeight > ph - 20) {
    doc.addPage();
    curY = 16;
  }

  // Kokurikuler Section (bordered box matching Kemendikdasmen 2025)
  autoTable(doc, {
    startY: curY,
    margin: { left: margin, right: margin },
    head: [['Kokurikuler']],
    body: [[bundle.kokurikulerText]],
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontSize: 8.5,
      fontStyle: 'bold',
      halign: 'left',
      lineColor: [100, 116, 139],
      lineWidth: 0.25,
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
    },
  });

  curY = (doc as any).lastAutoTable.finalY + 4;
  if (curY + 35 > ph - 20) {
    doc.addPage();
    curY = 16;
  }

  // Ekstrakurikuler Table (No. | Ekstrakurikuler | Keterangan)
  autoTable(doc, {
    startY: curY,
    margin: { left: margin, right: margin },
    head: [['No.', 'Ekstrakurikuler', 'Keterangan']],
    body:
      bundle.ekskulRows.length > 0
        ? bundle.ekskulRows.map((e) => [e.no, e.nama, e.keterangan])
        : [[1, '-', '-']],
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontSize: 8.2,
      fontStyle: 'bold',
      halign: 'center',
      lineColor: [100, 116, 139],
      lineWidth: 0.25,
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 2,
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { fontStyle: 'bold', cellWidth: 52 },
      2: { cellWidth: usableW - 62 },
    },
  });

  curY = (doc as any).lastAutoTable.finalY + 4;
  if (curY + 85 > ph - 15) {
    doc.addPage();
    curY = 16;
  }

  // Ketidakhadiran (Left) + Keputusan Kenaikan (Right if Semester 2 / Genap)
  const absW = bundle.isGenap ? usableW * 0.46 : usableW * 0.55;
  autoTable(doc, {
    startY: curY,
    margin: { left: margin, right: pw - margin - absW },
    head: [[{ content: 'Ketidakhadiran', colSpan: 3 }]],
    body: [
      ['Sakit', ':', `${bundle.absence.sakit} hari`],
      ['Izin', ':', `${bundle.absence.izin} hari`],
      ['Tanpa Keterangan', ':', `${bundle.absence.alpa} hari`],
    ],
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontSize: 8.2,
      fontStyle: 'bold',
      halign: 'center',
      lineColor: [100, 116, 139],
      lineWidth: 0.25,
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 1.8,
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { cellWidth: absW * 0.54 },
      1: { halign: 'center', cellWidth: 6 },
      2: { cellWidth: absW * 0.46 - 6 },
    },
  });

  const absEndY = (doc as any).lastAutoTable.finalY;

  if (bundle.isGenap && bundle.keputusanText) {
    const kepX = margin + absW + 6;
    const kepW = usableW - absW - 6;
    autoTable(doc, {
      startY: curY,
      margin: { left: kepX, right: margin },
      head: [['Keputusan:']],
      body: [
        [
          `Berdasarkan seluruh capaian kompetensi,\nmurid dinyatakan:\n\n${bundle.keputusanText}`,
        ],
      ],
      theme: 'grid',
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontSize: 8.2,
        fontStyle: 'bold',
        lineColor: [100, 116, 139],
        lineWidth: 0.25,
      },
      styles: {
        fontSize: 7.8,
        cellPadding: 2,
        textColor: [15, 23, 42],
        fontStyle: 'bold',
        lineColor: [148, 163, 184],
        lineWidth: 0.2,
        minCellHeight: absEndY - curY - 6.5,
      },
    });
    curY = Math.max(absEndY, (doc as any).lastAutoTable.finalY) + 4;
  } else {
    curY = absEndY + 4;
  }

  // Catatan Wali Kelas
  autoTable(doc, {
    startY: curY,
    margin: { left: margin, right: margin },
    head: [['Catatan Wali Kelas']],
    body: [[bundle.catatanWaliKelas]],
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontSize: 8.2,
      fontStyle: 'bold',
      lineColor: [100, 116, 139],
      lineWidth: 0.25,
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
    },
  });

  curY = (doc as any).lastAutoTable.finalY + 3.5;

  // Tanggapan Orang Tua / Wali Murid
  autoTable(doc, {
    startY: curY,
    margin: { left: margin, right: margin },
    head: [['Tanggapan Orang Tua / Wali Murid']],
    body: [['']],
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontSize: 8.2,
      fontStyle: 'bold',
      lineColor: [100, 116, 139],
      lineWidth: 0.25,
    },
    styles: {
      fontSize: 7.8,
      minCellHeight: 13,
      lineColor: [148, 163, 184],
      lineWidth: 0.2,
    },
  });

  curY = (doc as any).lastAutoTable.finalY + 6;
  if (curY + 42 > ph - 10) {
    doc.addPage();
    curY = 18;
  }

  // Signatures matching Cetak Rapor Sem1/Sem2.html
  const leftSigX = margin + 12;
  const rightSigX = margin + usableW * 0.6;
  const dateLine = `${bundle.identitasSekolah.kota}, ${bundle.tanggalPembagian}`;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);

  doc.text('Mengetahui,', leftSigX, curY);
  doc.text('Orang Tua Murid', leftSigX, curY + 4.5);
  doc.text('..........................................', leftSigX, curY + 21);

  doc.text(dateLine, rightSigX, curY);
  doc.text(`Wali ${bundle.jenjangInfo.kelasLabel}`, rightSigX, curY + 4.5);
  doc.setFont('helvetica', 'bold');
  doc.text(bundle.waliKelasName, rightSigX, curY + 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`NIP ${bundle.waliKelasNip}`, rightSigX, curY + 24.5);

  // Kepala Sekolah centered below
  const ksY = curY + 30;
  doc.setFontSize(8.5);
  doc.text('Mengetahui,', pw / 2, ksY, { align: 'center' });
  doc.text('Kepala Sekolah', pw / 2, ksY + 4.5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.text(bundle.kepsekName, pw / 2, ksY + 20, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`NIP ${bundle.kepsekNip}`, pw / 2, ksY + 24.5, { align: 'center' });
}

export async function exportBundlesToPdf(
  bundles: RaporSiswaBundle[],
  mode: 'rapor' | 'cover-identitas' | 'bundel',
  showDetailedScores: boolean,
  filename: string
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const assets = mode === 'rapor' ? { frameDataUrl: null, tutwuriDataUrl: null } : await preloadRaporAssets();

  let isVeryFirstPage = true;
  bundles.forEach((bundle) => {
    if (mode === 'cover-identitas' || mode === 'bundel') {
      appendCoverPage(doc, bundle, assets, isVeryFirstPage);
      isVeryFirstPage = false;
      appendIdentitasPages(doc, bundle, false);
    }
    if (mode === 'rapor' || mode === 'bundel') {
      appendRaporSemesterPages(doc, bundle, {
        showDetailedScores,
        isFirstPage: isVeryFirstPage,
      });
      isVeryFirstPage = false;
    }
  });

  doc.save(filename);
}

export function exportPenerimaanRaporPdf(
  bundles: RaporSiswaBundle[],
  classLabel: string,
  semesterLabel: string,
  tahunPelajaran: string,
  filename: string
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const margin = 15;
  const first = bundles[0];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`DAFTAR PENERIMAAN RAPOR SEMESTER ${semesterLabel.toUpperCase()}`, pw / 2, 16, { align: 'center' });
  doc.setFontSize(11);
  doc.text(`KELAS ${classLabel.toUpperCase()}`, pw / 2, 22, { align: 'center' });
  doc.setFontSize(10.5);
  doc.text(
    `${(first?.identitasSekolah.namaSekolah || 'SEKOLAH').toUpperCase()} TAHUN AJARAN ${tahunPelajaran}`,
    pw / 2,
    27.5,
    { align: 'center' }
  );

  autoTable(doc, {
    startY: 34,
    margin: { left: margin, right: margin },
    head: [['No', 'Nama Siswa', 'Nama Orangtua / Wali', 'Tanda Tangan']],
    body: bundles.map((b, i) => [
      i + 1,
      b.identitasMurid.namaLengkap,
      b.identitasMurid.namaAyah !== '-' ? b.identitasMurid.namaAyah : b.identitasMurid.namaIbu,
      `${i + 1}. ............................`,
    ]),
    theme: 'grid',
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 9,
      halign: 'center',
    },
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [15, 23, 42] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      1: { cellWidth: 62 },
      2: { cellWidth: 55 },
      3: { cellWidth: 51 },
    },
  });

  let curY = (doc as any).lastAutoTable.finalY + 10;
  if (curY + 35 > 282) {
    doc.addPage();
    curY = 20;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Mengetahui,', 32, curY);
  doc.text('Kepala Sekolah', 32, curY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(first?.kepsekName || 'Kepala Sekolah', 32, curY + 23);
  doc.setFont('helvetica', 'normal');
  doc.text(`NIP ${first?.kepsekNip || '-'}`, 32, curY + 27.5);

  doc.text(`${first?.identitasSekolah.kota || 'Jakarta'}, ${first?.tanggalPembagian || ''}`, 132, curY);
  doc.text(`Wali ${classLabel}`, 132, curY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(first?.waliKelasName || 'Wali Kelas', 132, curY + 23);
  doc.setFont('helvetica', 'normal');
  doc.text(`NIP ${first?.waliKelasNip || '-'}`, 132, curY + 27.5);

  doc.save(filename);
}

export function exportLabelSampulPdf(bundles: RaporSiswaBundle[], filename: string) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margin = 14;
  const colW = 86;
  const rowH = 29;
  const gapX = 10;
  const gapY = 5;

  let col = 0;
  let row = 0;

  bundles.forEach((b) => {
    if (row >= 8) {
      doc.addPage();
      row = 0;
      col = 0;
    }
    const x = margin + col * (colW + gapX);
    const y = margin + row * (rowH + gapY);

    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.4);
    doc.roundedRect(x, y, colW, rowH, 1.5, 1.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    const nameLines = doc.splitTextToSize(b.identitasMurid.namaLengkap.toUpperCase(), colW - 8);
    doc.text(nameLines[0] || '-', x + colW / 2, y + 10.5, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`NISN / NIS: ${b.identitasMurid.nisn} / ${b.identitasMurid.nis}`, x + colW / 2, y + 17.5, {
      align: 'center',
    });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(b.jenjangInfo.kelasLabel, x + colW / 2, y + 23.5, { align: 'center' });

    col += 1;
    if (col >= 2) {
      col = 0;
      row += 1;
    }
  });

  doc.save(filename);
}
