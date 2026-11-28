import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatLaporanHeaderSubtitle,
  formatRupiah,
  LaporanSiswaReport,
} from './laporanSiswaEngine';

export type LaporanPdfPaperSize = 'F4' | 'A4';

function getPdfFormatDimensions(paperSize: LaporanPdfPaperSize = 'F4'): [number, number] {
  return paperSize === 'F4' ? [215, 330] : [210, 297];
}

let cachedLogoDataUrl: string | null = null;
const photoCache = new Map<string, string | null>();

async function blobToJpegDataUrl(blob: Blob, maxWidth = 360): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/png');
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch {
        URL.revokeObjectURL(url);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

async function preloadOfficialLogo(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  if (typeof window === 'undefined') return null;
  try {
    const resp = await fetch('/logo-rombel.png');
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const dataUrl = await blobToJpegDataUrl(blob, 320);
    cachedLogoDataUrl = dataUrl;
    return dataUrl;
  } catch {
    return null;
  }
}

async function preloadStudentPhoto(rawUrl: string): Promise<string | null> {
  if (!rawUrl) return null;
  if (photoCache.has(rawUrl)) return photoCache.get(rawUrl) ?? null;
  if (typeof window === 'undefined') return null;

  try {
    if (rawUrl.startsWith('data:image/')) {
      photoCache.set(rawUrl, rawUrl);
      return rawUrl;
    }

    const candidates: string[] = [];
    if (rawUrl.startsWith('https://')) {
      candidates.push(`/api/proxy-image?url=${encodeURIComponent(rawUrl)}`);
    } else if (rawUrl.startsWith('/')) {
      candidates.push(rawUrl);
    }

    for (const url of candidates) {
      try {
        const resp = await fetch(url);
        if (resp.ok) {
          const blob = await resp.blob();
          const dataUrl = await blobToJpegDataUrl(blob, 320);
          if (dataUrl) {
            photoCache.set(rawUrl, dataUrl);
            return dataUrl;
          }
        }
      } catch {
        // try next candidate
      }
    }
  } catch {
    // fallback handled below
  }

  photoCache.set(rawUrl, null);
  return null;
}

function drawVectorDonut(
  doc: jsPDF,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  percentage: number,
  colorRgb: [number, number, number],
  trackRgb: [number, number, number]
) {
  doc.setFillColor(trackRgb[0], trackRgb[1], trackRgb[2]);
  doc.circle(cx, cy, outerR, 'F');

  const pct = Math.min(100, Math.max(0, percentage));
  if (pct > 0) {
    doc.setFillColor(colorRgb[0], colorRgb[1], colorRgb[2]);
    const steps = Math.max(4, Math.ceil((pct / 100) * 72));
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + (pct / 100) * Math.PI * 2;
    for (let i = 0; i < steps; i++) {
      const a1 = startAngle + ((endAngle - startAngle) * i) / steps;
      const a2 = startAngle + ((endAngle - startAngle) * (i + 1)) / steps;
      const x1 = cx + outerR * Math.cos(a1);
      const y1 = cy + outerR * Math.sin(a1);
      const x2 = cx + outerR * Math.cos(a2);
      const y2 = cy + outerR * Math.sin(a2);
      doc.triangle(cx, cy, x1, y1, x2, y2, 'F');
    }
  }

  doc.setFillColor(255, 255, 255);
  doc.circle(cx, cy, innerR, 'F');
}

function getPredicateRgb(predicate: string): {
  stroke: [number, number, number];
  track: [number, number, number];
  badgeFill: [number, number, number];
  badgeBorder: [number, number, number];
  badgeText: [number, number, number];
  label: string;
} {
  switch (predicate) {
    case 'Sangat Baik':
      return {
        stroke: [16, 185, 129],
        track: [209, 250, 229],
        badgeFill: [209, 250, 229],
        badgeBorder: [110, 231, 183],
        badgeText: [6, 95, 70],
        label: 'Sangat Baik!',
      };
    case 'Baik':
      return {
        stroke: [37, 99, 235],
        track: [219, 234, 254],
        badgeFill: [219, 234, 254],
        badgeBorder: [147, 197, 253],
        badgeText: [30, 64, 175],
        label: 'Baik!',
      };
    case 'Cukup':
      return {
        stroke: [217, 119, 6],
        track: [254, 243, 199],
        badgeFill: [254, 243, 199],
        badgeBorder: [252, 211, 77],
        badgeText: [146, 64, 14],
        label: 'Cukup',
      };
    case 'Perlu Perhatian':
      return {
        stroke: [220, 38, 38],
        track: [254, 226, 226],
        badgeFill: [254, 226, 226],
        badgeBorder: [252, 165, 165],
        badgeText: [153, 27, 27],
        label: 'Perlu Perhatian',
      };
    default:
      return {
        stroke: [148, 163, 184],
        track: [226, 232, 240],
        badgeFill: [241, 245, 249],
        badgeBorder: [203, 213, 225],
        badgeText: [71, 85, 105],
        label: 'Belum Ada Data',
      };
  }
}

// Smooth vector wave strip at bottom of header using sampled cubic points
function drawHeaderWave(doc: jsPDF, pageWidth: number, bottomY: number) {
  // Golden yellow wave ribbon
  doc.setFillColor(250, 204, 21);
  const steps = 28;
  for (let i = 0; i < steps; i++) {
    const t1 = i / steps;
    const t2 = (i + 1) / steps;
    const x1 = t1 * pageWidth;
    const x2 = t2 * pageWidth;
    const yWave1 = bottomY - 2.9 + Math.sin(t1 * Math.PI * 1.1) * 2.1 - t1 * 1.1;
    const yWave2 = bottomY - 2.9 + Math.sin(t2 * Math.PI * 1.1) * 2.1 - t2 * 1.1;
    doc.triangle(x1, yWave1, x2, yWave2, x1, bottomY + 0.8, 'F');
    doc.triangle(x2, yWave2, x2, bottomY + 0.8, x1, bottomY + 0.8, 'F');
  }

  // White inner bottom wave cutout
  doc.setFillColor(255, 255, 255);
  for (let i = 0; i < steps; i++) {
    const t1 = i / steps;
    const t2 = (i + 1) / steps;
    const x1 = t1 * pageWidth;
    const x2 = t2 * pageWidth;
    const yWave1 = bottomY - 1.5 + Math.sin(t1 * Math.PI * 1.1) * 1.8 - t1 * 0.8;
    const yWave2 = bottomY - 1.5 + Math.sin(t2 * Math.PI * 1.1) * 1.8 - t2 * 0.8;
    doc.triangle(x1, yWave1, x2, yWave2, x1, bottomY + 1.2, 'F');
    doc.triangle(x2, yWave2, x2, bottomY + 1.2, x1, bottomY + 1.2, 'F');
  }
}

function drawContinuationHeader(doc: jsPDF, report: LaporanSiswaReport, pageWidth: number) {
  doc.setFillColor(11, 44, 112);
  doc.rect(10, 6, pageWidth - 20, 8.5, 'F');
  doc.setFillColor(250, 204, 21);
  doc.rect(10, 14.5, pageWidth - 20, 1, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(253, 224, 71);
  doc.text('ROMBONGAN BELAJAR KARANG TARUNA KECAMATAN TAMBORA', 13, 11.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(255, 255, 255);
  const headerSub = formatLaporanHeaderSubtitle(report);
  doc.text(
    `Lanjutan: ${report.namaLengkap} (${report.siswaId}) • ${headerSub}`,
    pageWidth - 13,
    11.5,
    { align: 'right' }
  );
}

function drawReportFooterOnPage(
  doc: jsPDF,
  report: LaporanSiswaReport,
  pageIdxWithinStudent: number,
  totalStudentPages: number
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const footerH = 11;
  const footerTop = pageHeight - footerH;

  // Sweeping golden yellow wave ribbon along top edge of footer (NO second logo!)
  const steps = 28;
  doc.setFillColor(250, 204, 21);
  for (let i = 0; i < steps; i++) {
    const t1 = i / steps;
    const t2 = (i + 1) / steps;
    const x1 = t1 * pageWidth;
    const x2 = t2 * pageWidth;
    const y1 = footerTop + 2.0 - Math.sin(t1 * Math.PI * 1.4) * 1.6;
    const y2 = footerTop + 2.0 - Math.sin(t2 * Math.PI * 1.4) * 1.6;
    doc.triangle(x1, y1, x2, y2, x1, pageHeight, 'F');
    doc.triangle(x2, y2, x2, pageHeight, x1, pageHeight, 'F');
  }

  // Deep navy-to-blue curved bottom wave
  doc.setFillColor(11, 44, 112);
  for (let i = 0; i < steps; i++) {
    const t1 = i / steps;
    const t2 = (i + 1) / steps;
    const x1 = t1 * pageWidth;
    const x2 = t2 * pageWidth;
    const y1 = footerTop + 3.4 - Math.sin(t1 * Math.PI * 1.35) * 1.4;
    const y2 = footerTop + 3.4 - Math.sin(t2 * Math.PI * 1.35) * 1.4;
    doc.triangle(x1, y1, x2, y2, x1, pageHeight, 'F');
    doc.triangle(x2, y2, x2, pageHeight, x1, pageHeight, 'F');
  }

  // Centered italic slogan
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text(
    'Bersama Membangun Generasi Cerdas, Berakhlak Mulia dan Mandiri',
    pageWidth / 2,
    pageHeight - 2.6,
    { align: 'center' }
  );

  // Subtle right page number
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(219, 234, 254);
  doc.text(
    `Hal. ${pageIdxWithinStudent}/${totalStudentPages}`,
    pageWidth - 10,
    pageHeight - 2.6,
    { align: 'right' }
  );
}

async function renderStudentReportIntoDoc(
  doc: jsPDF,
  report: LaporanSiswaReport,
  logoDataUrl: string | null,
  isFirstStudentInDoc: boolean,
  paperSize: LaporanPdfPaperSize
): Promise<void> {
  const dims = getPdfFormatDimensions(paperSize);
  if (!isFirstStudentInDoc) {
    doc.addPage(dims, 'portrait');
  }

  const startPage = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 10;
  const contentW = pageWidth - marginX * 2;

  const photoDataUrl = await preloadStudentPhoto(report.fotoUrl);

  // =========================================================================
  // A. HEADER TUNGGAL COMPACT (Logo Kiri + LAPORAN SISWA & TA Pojok Kanan)
  // =========================================================================
  const headerTopH = 24.5;
  doc.setFillColor(11, 44, 112);
  doc.rect(0, 0, pageWidth, headerTopH, 'F');
  doc.setFillColor(23, 78, 166);
  doc.rect(pageWidth * 0.42, 0, pageWidth * 0.58, headerTopH, 'F');
  doc.setFillColor(37, 99, 235);
  doc.rect(pageWidth * 0.74, 0, pageWidth * 0.26, headerTopH, 'F');

  drawHeaderWave(doc, pageWidth, headerTopH);

  // SATU LOGO TUNGGAL kiri atas
  const logoCx = marginX + 9;
  const logoCy = 11;
  doc.setFillColor(255, 255, 255);
  doc.circle(logoCx, logoCy, 8.5, 'F');
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', logoCx - 7.8, logoCy - 7.8, 15.6, 15.6);
    } catch {
      // ignore logo error
    }
  }

  // Garis vertikal kuning pemisah kiri
  doc.setFillColor(250, 204, 21);
  doc.roundedRect(marginX + 19.8, 4, 1.0, 14.5, 0.4, 0.4, 'F');

  // Identitas Lembaga
  const textStartX = marginX + 23;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text('Rombongan Belajar', textStartX, 6.8);

  doc.setFontSize(14.5);
  doc.setTextColor(253, 224, 71);
  doc.text('Karang Taruna', textStartX, 12.2);

  doc.setFontSize(9.8);
  doc.setTextColor(255, 255, 255);
  doc.text('Kecamatan Tambora', textStartX, 16.4);

  // Slogan yellow pill
  doc.setFillColor(250, 204, 21);
  doc.roundedRect(textStartX, 17.7, 78, 3.8, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.3);
  doc.setTextColor(7, 32, 86);
  doc.text(
    'Belajar • Berkarya • Berkembang • Bersama • Berdampak',
    textStartX + 39,
    20.3,
    { align: 'center' }
  );

  // POJOK KANAN ATAS: LAPORAN SISWA + TAHUN AJARAN & SEMESTER (Tunggal, Dinamis)
  const rightEdgeX = pageWidth - marginX;
  const taBadgeText = formatLaporanHeaderSubtitle(report);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  const pillW = Math.min(82, Math.max(52, doc.getTextWidth(taBadgeText) + 7));
  const divRightX = rightEdgeX - Math.max(66, pillW + 3.5);

  doc.setFillColor(250, 204, 21);
  doc.roundedRect(divRightX, 4.6, 0.9, 13.8, 0.3, 0.3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.8);
  doc.setTextColor(255, 255, 255);
  doc.text('LAPORAN SISWA', rightEdgeX, 10.8, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.0);
  doc.setFillColor(250, 204, 21);
  doc.roundedRect(rightEdgeX - pillW, 12.8, pillW, 5.2, 1.4, 1.4, 'F');
  doc.setTextColor(7, 32, 86);
  doc.text(taBadgeText, rightEdgeX - pillW / 2, 16.4, { align: 'center' });

  let y = headerTopH + 2.5;

  // =========================================================================
  // B. IDENTITAS SISWA (Foto Asli + Biodata + Panel PERSENTASE KEHADIRAN)
  // =========================================================================
  const photoX = marginX;
  const photoW = 23;
  const photoH = 30;
  const bioX = photoX + photoW + 2.5;
  const bioW = 73;
  const attX = bioX + bioW + 2.5;
  const attW = pageWidth - marginX - attX;
  const row2H = 35.5;

  // Foto Asli Siswa
  const photoTopY = y + (row2H - photoH) / 2;
  doc.setFillColor(240, 249, 255);
  doc.setDrawColor(56, 189, 248);
  doc.setLineWidth(0.6);
  doc.roundedRect(photoX, photoTopY, photoW, photoH, 2, 2, 'FD');

  if (photoDataUrl) {
    try {
      doc.addImage(photoDataUrl, 'PNG', photoX + 0.9, photoTopY + 0.9, photoW - 1.8, photoH - 1.8);
    } catch {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(11, 44, 112);
      doc.text(
        report.namaLengkap.charAt(0).toUpperCase() || 'S',
        photoX + photoW / 2,
        photoTopY + photoH / 2 + 2,
        { align: 'center' }
      );
    }
  } else {
    doc.setFillColor(29, 78, 216);
    doc.roundedRect(photoX + 1, photoTopY + 1, photoW - 2, photoH - 2, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(255, 255, 255);
    doc.text(
      report.namaLengkap.charAt(0).toUpperCase() || 'S',
      photoX + photoW / 2,
      photoTopY + photoH / 2 + 2,
      { align: 'center' }
    );
  }

  // Biodata Card
  doc.setFillColor(240, 249, 255);
  doc.setDrawColor(186, 230, 253);
  doc.setLineWidth(0.35);
  doc.roundedRect(bioX, y, bioW, row2H, 2, 2, 'FD');

  const bioRows: Array<[string, string, boolean?]> = [
    ['Nama', report.namaLengkap, true],
    ['NISN', report.nisn],
    ['Jenjang', report.jenjang],
    ['Kelas', report.kelas],
    ['Tahun Ajaran', report.tahunAjaran],
    ['Semester', report.semester],
  ];

  const bioStartY = y + (row2H - 25) / 2 + 3;
  bioRows.forEach(([lbl, val, isName], rIdx) => {
    const ry = bioStartY + rIdx * 4.3;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(30, 41, 59);
    doc.text(lbl, bioX + 2.5, ry);
    doc.text(':', bioX + 21, ry);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isName ? 7.7 : 7.3);
    doc.setTextColor(isName ? 11 : 15, isName ? 44 : 23, isName ? 112 : 42);
    const maxChars = isName ? 20 : 25;
    doc.text(String(val || '-').slice(0, maxChars), bioX + 23, ry);
  });

  // SiswaID badge in top-right of biodata card
  doc.setFillColor(11, 44, 112);
  doc.roundedRect(bioX + bioW - 21, y + 1.5, 19.5, 3.8, 0.9, 0.9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.7);
  doc.setTextColor(253, 224, 71);
  doc.text(`ID: ${report.siswaId || '-'}`, bioX + bioW - 11.25, y + 4.1, { align: 'center' });

  // Panel Kanan Row 2: PERSENTASE KEHADIRAN (Ditukar dari Row 3)
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(59, 130, 246);
  doc.setLineWidth(0.5);
  doc.roundedRect(attX, y, attW, row2H, 2, 2, 'FD');

  doc.setFillColor(11, 60, 138);
  doc.roundedRect(attX, y, attW, 5.6, 1.8, 1.8, 'F');
  doc.rect(attX, y + 3.2, attW, 2.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(255, 255, 255);
  doc.text('KEHADIRAN', attX + 3, y + 3.9);

  const predRgb = getPredicateRgb(report.kehadiran.predicate);
  const donutCx = attX + attW / 2;
  const donutCy = y + 16.8;
  drawVectorDonut(
    doc,
    donutCx,
    donutCy,
    10.0,
    6.2,
    report.kehadiran.hasData ? report.kehadiran.percentage : 0,
    predRgb.stroke,
    predRgb.track
  );
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`${report.kehadiran.percentage}%`, donutCx, donutCy + 1.4, { align: 'center' });

  // Predicate banner bottom inside Row 2 Kehadiran card
  doc.setFillColor(predRgb.badgeFill[0], predRgb.badgeFill[1], predRgb.badgeFill[2]);
  doc.setDrawColor(predRgb.badgeBorder[0], predRgb.badgeBorder[1], predRgb.badgeBorder[2]);
  doc.roundedRect(attX + 2.5, y + 28.2, attW - 5, 5.5, 1.3, 1.3, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(predRgb.badgeText[0], predRgb.badgeText[1], predRgb.badgeText[2]);
  doc.text(predRgb.label, attX + attW / 2, y + 31.9, { align: 'center' });

  y += row2H + 3;

  // =========================================================================
  // C. RINCIAN TAGIHAN (Kiri) & D. RINGKASAN KEUANGAN (Kanan)
  // =========================================================================
  const tagItems = report.keuangan.tagihanItems || [];
  const tagRowH = 3.8;
  const tagHeaderH = 6.8;
  const neededTagH =
    tagItems.length === 0 ? 44 : tagHeaderH + 2.4 + tagItems.length * tagRowH + 2.0;
  const row3H = Math.max(44, neededTagH);
  const tagW = 82;
  const finW = contentW - tagW - 3;
  const finX = marginX + tagW + 3;

  // --- PANEL C: RINCIAN TAGIHAN (Ditukar ke Row 3 Kiri) ---
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(59, 130, 246);
  doc.setLineWidth(0.5);
  doc.roundedRect(marginX, y, tagW, row3H, 2.2, 2.2, 'FD');

  doc.setFillColor(11, 60, 138);
  doc.roundedRect(marginX, y, tagW, tagHeaderH, 2, 2, 'F');
  doc.rect(marginX, y + 4, tagW, 2.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('RINCIAN TAGIHAN', marginX + 3.2, y + 4.7);

  doc.setFontSize(6.6);
  doc.setTextColor(253, 224, 71);
  doc.text(`${tagItems.length} Pos`, marginX + tagW - 3, y + 4.7, { align: 'right' });

  if (tagItems.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.4);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada catatan tagihan.', marginX + tagW / 2, y + row3H / 2 + 2.5, {
      align: 'center',
    });
  } else {
    tagItems.forEach((item, idx) => {
      const itemY = y + tagHeaderH + 3.6 + idx * tagRowH;
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX + 0.8, itemY - 2.6, tagW - 1.6, tagRowH - 0.1, 'F');
      }

      const nameLabel = item.periode
        ? `${item.namaBiaya} (${item.periode})`
        : item.namaBiaya;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(30, 41, 59);
      doc.text(nameLabel.slice(0, 24), marginX + 2.5, itemY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(11, 44, 112);
      doc.text(formatRupiah(item.totalTagihan), marginX + tagW - 15.2, itemY, {
        align: 'right',
      });

      const st = String(item.status || '').toUpperCase();
      const isPaid = st === 'LUNAS';
      const isPartial = st === 'SEBAGIAN';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.8);
      doc.setTextColor(
        isPaid ? 4 : isPartial ? 180 : 220,
        isPaid ? 120 : isPartial ? 83 : 38,
        isPaid ? 87 : isPartial ? 9 : 38
      );
      doc.text(isPaid ? 'LUNAS' : isPartial ? 'SEBAGIAN' : 'BELUM', marginX + tagW - 2.2, itemY, {
        align: 'right',
      });
    });
  }

  // --- PANEL D: RINGKASAN KEUANGAN ---
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(59, 130, 246);
  doc.setLineWidth(0.5);
  doc.roundedRect(finX, y, finW, row3H, 2.2, 2.2, 'FD');

  doc.setFillColor(11, 60, 138);
  doc.roundedRect(finX, y, finW, 6.8, 2, 2, 'F');
  doc.rect(finX, y + 4, finW, 2.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('RINGKASAN KEUANGAN', finX + 3.5, y + 4.7);

  // Top 3 color-capped cards
  const c3Gap = 2;
  const c3W = (finW - 5 - c3Gap * 2) / 3;
  const c3H = 17.5;
  const c3Y = y + 9;
  const topFinCards = [
    {
      title: 'Total Tagihan',
      val: formatRupiah(report.keuangan.totalTagihan),
      topRgb: [2, 132, 199] as [number, number, number],
      borderRgb: [56, 189, 248] as [number, number, number],
      valRgb: [11, 44, 112] as [number, number, number],
    },
    {
      title: 'Total Pembayaran',
      val: formatRupiah(report.keuangan.totalPembayaran),
      topRgb: [5, 150, 105] as [number, number, number],
      borderRgb: [52, 211, 153] as [number, number, number],
      valRgb: [6, 95, 70] as [number, number, number],
    },
    {
      title: 'Sisa Tagihan',
      val: formatRupiah(report.keuangan.sisaTagihan),
      topRgb: [234, 88, 12] as [number, number, number],
      borderRgb: [251, 146, 60] as [number, number, number],
      valRgb: report.keuangan.sisaTagihan > 0
        ? ([220, 38, 38] as [number, number, number])
        : ([6, 95, 70] as [number, number, number]),
    },
  ];

  topFinCards.forEach((fc, idx) => {
    const cx = finX + 2.5 + idx * (c3W + c3Gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(fc.borderRgb[0], fc.borderRgb[1], fc.borderRgb[2]);
    doc.setLineWidth(0.35);
    doc.roundedRect(cx, c3Y, c3W, c3H, 1.5, 1.5, 'FD');

    doc.setFillColor(fc.topRgb[0], fc.topRgb[1], fc.topRgb[2]);
    doc.roundedRect(cx, c3Y, c3W, 9.2, 1.5, 1.5, 'F');
    doc.rect(cx, c3Y + 5, c3W, 4.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(255, 255, 255);
    doc.text(fc.title, cx + c3W / 2, c3Y + 6, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(fc.valRgb[0], fc.valRgb[1], fc.valRgb[2]);
    doc.text(fc.val, cx + c3W / 2, c3Y + 14.5, { align: 'center' });
  });

  // Bottom 2 cards: Saldo Tabungan (Ungu) & Status Pembayaran
  const btmY = y + 28.5;
  const btmH = 13;
  const savW = (finW - 7) * 0.58;
  const stW = finW - 7 - savW;
  const stX = finX + 2.5 + savW + 2;

  doc.setFillColor(250, 245, 255);
  doc.setDrawColor(147, 51, 234);
  doc.setLineWidth(0.35);
  doc.roundedRect(finX + 2.5, btmY, savW, btmH, 1.5, 1.5, 'FD');

  doc.setFillColor(126, 34, 206);
  doc.roundedRect(finX + 2.5, btmY, savW, 4.6, 1.5, 1.5, 'F');
  doc.rect(finX + 2.5, btmY + 2.5, savW, 2.1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(255, 255, 255);
  doc.text('Saldo Tabungan', finX + 2.5 + savW / 2, btmY + 3.4, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(88, 28, 135);
  doc.text(formatRupiah(report.keuangan.saldoTabungan), finX + 2.5 + savW / 2, btmY + 10.2, {
    align: 'center',
  });

  // Status Pembayaran card
  const isLunas = report.keuangan.statusPembayaran === 'LUNAS';
  const isBelum = report.keuangan.statusPembayaran === 'BELUM LUNAS';
  if (isLunas) {
    doc.setFillColor(236, 252, 203);
    doc.setDrawColor(163, 230, 53);
  } else if (isBelum) {
    doc.setFillColor(254, 226, 226);
    doc.setDrawColor(252, 165, 165);
  } else {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
  }
  doc.roundedRect(stX, btmY, stW, btmH, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(isLunas ? 6 : isBelum ? 153 : 71, isLunas ? 95 : isBelum ? 27 : 85, isLunas ? 70 : isBelum ? 27 : 105);
  doc.text(
    isLunas ? 'Pembayaran' : isBelum ? 'Tagihan' : 'Status',
    stX + stW / 2,
    btmY + 5.0,
    { align: 'center' }
  );
  doc.setFontSize(isLunas ? 13.5 : isBelum ? 11.8 : 9.2);
  doc.text(
    isLunas ? 'Lunas!' : isBelum ? 'Belum Lunas!' : 'Belum Ada Tagihan',
    stX + stW / 2,
    btmY + 10.6,
    { align: 'center' }
  );

  y += row3H + 3.5;

  // =========================================================================
  // E. STATUS BERKAS SISWA (Hijau = Ada, Merah = Wajib Belum, Abu = Opsional)
  // =========================================================================
  const allDocs = report.berkas.allItems || [];
  const hasMissingRequired = report.berkas.missingItems.length > 0;
  const uploadedTotal = allDocs.filter((d) => d.hasFile).length;
  const colsB = 4;
  const rowsNeeded = Math.max(1, Math.ceil(allDocs.length / colsB));
  const bLeftW = contentW * 0.65;
  const bRightW = contentW - bLeftW - 3;
  const bRightX = marginX + bLeftW + 3;

  const missingDocNames = report.berkas.missingItems
    .map((m) => m.label || m.shortLabel)
    .join(', ');
  const infoTitle = hasMissingRequired
    ? `Segera lengkapi ${report.berkas.missingItems.length} berkas wajib:`
    : 'Seluruh berkas wajib peserta didik telah lengkap dan tersedia.';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  const titleLines = doc.splitTextToSize(infoTitle, bRightW - 12.5) as string[];
  doc.setFontSize(6.2);
  const detailLines = hasMissingRequired
    ? (doc.splitTextToSize(missingDocNames, bRightW - 12.5) as string[])
    : [];

  const baseBerkasH = Math.max(21, 6.4 + 2.2 + rowsNeeded * 3.8 + 1.4);
  const neededRightH =
    8.2 + titleLines.length * 2.8 + (detailLines.length > 0 ? 0.8 + detailLines.length * 2.7 : 0) + 2.4;
  const berkasH = Math.max(baseBerkasH, neededRightH);

  doc.setFillColor(255, 255, 255);
  if (hasMissingRequired) {
    doc.setDrawColor(239, 68, 68);
  } else {
    doc.setDrawColor(16, 185, 129);
  }
  doc.setLineWidth(0.5);
  doc.roundedRect(marginX, y, bLeftW, berkasH, 2, 2, 'FD');

  if (hasMissingRequired) {
    doc.setFillColor(220, 38, 38);
  } else {
    doc.setFillColor(5, 150, 105);
  }
  doc.roundedRect(marginX, y, bLeftW, 6.2, 2, 2, 'F');
  doc.rect(marginX, y + 3.8, bLeftW, 2.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(255, 255, 255);
  doc.text('STATUS BERKAS SISWA', marginX + 3.2, y + 4.3);

  doc.setFontSize(6.4);
  doc.text(
    `${uploadedTotal}/${allDocs.length} Ada • Wajib: ${report.berkas.requiredUploaded}/${report.berkas.requiredTotal}`,
    marginX + bLeftW - 3,
    y + 4.3,
    { align: 'right' }
  );

  const colWidthB = (bLeftW - 4.5) / colsB;
  allDocs.forEach((item, idx) => {
    const col = idx % colsB;
    const row = Math.floor(idx / colsB);
    const bx = marginX + 2.6 + col * colWidthB;
    const by = y + 9.7 + row * 3.8;

    if (item.hasFile) {
      doc.setFillColor(22, 163, 74); // Titik Hijau = Ada
    } else if (item.required) {
      doc.setFillColor(220, 38, 38); // Titik Merah = Wajib Belum
    } else {
      doc.setFillColor(148, 163, 184); // Titik Abu = Opsional
    }
    doc.circle(bx + 1.0, by - 0.9, 1.0, 'F');

    doc.setFont('helvetica', item.hasFile || item.required ? 'bold' : 'normal');
    doc.setFontSize(6.4);
    if (item.hasFile) {
      doc.setTextColor(6, 95, 70);
    } else if (item.required) {
      doc.setTextColor(153, 27, 27);
    } else {
      doc.setTextColor(148, 163, 184);
    }
    doc.text(item.shortLabel.slice(0, 16), bx + 2.9, by);
  });

  // Right Info Box + Keterangan Titik
  if (hasMissingRequired) {
    doc.setFillColor(255, 251, 235);
    doc.setDrawColor(252, 211, 77);
  } else {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(110, 231, 183);
  }
  doc.setLineWidth(0.35);
  doc.roundedRect(bRightX, y, bRightW, berkasH, 2, 2, 'FD');

  // Top legend inside Right Info Box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.9);

  doc.setFillColor(22, 163, 74);
  doc.circle(bRightX + 3.2, y + 4.0, 0.9, 'F');
  doc.setTextColor(6, 95, 70);
  doc.text('Hijau: Ada', bRightX + 5.0, y + 4.7);

  doc.setFillColor(220, 38, 38);
  doc.circle(bRightX + 20.5, y + 4.0, 0.9, 'F');
  doc.setTextColor(185, 28, 28);
  doc.text('Merah: Wajib', bRightX + 22.3, y + 4.7);

  doc.setFillColor(148, 163, 184);
  doc.circle(bRightX + 41.0, y + 4.0, 0.9, 'F');
  doc.setTextColor(100, 116, 139);
  doc.text('Abu: Opsional', bRightX + 42.8, y + 4.7);

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(bRightX + 2.5, y + 7.2, bRightX + bRightW - 2.5, y + 7.2);

  const bodyBlockH =
    titleLines.length * 2.8 + (detailLines.length > 0 ? 0.8 + detailLines.length * 2.7 : 0);
  const startTextY = y + 7.2 + Math.max(3.2, (berkasH - 7.2 - bodyBlockH) / 2 + 2.1);

  doc.setFillColor(14, 77, 164);
  doc.circle(bRightX + 5.8, startTextY - 0.5, 2.7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(255, 255, 255);
  doc.text('i', bRightX + 5.8, startTextY + 0.5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(15, 23, 42);
  doc.text(titleLines, bRightX + 10.2, startTextY);

  if (detailLines.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(153, 27, 27);
    doc.text(detailLines, bRightX + 10.2, startTextY + titleLines.length * 2.8 + 0.6);
  }

  y += berkasH + 3.5;

  // =========================================================================
  // F. RINCIAN MUTASI TABUNGAN (Header Biru + AutoTable Multi-Page)
  // =========================================================================
  doc.setFillColor(11, 60, 138);
  doc.roundedRect(marginX, y, contentW, 7.6, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text('RINCIAN MUTASI TABUNGAN', marginX + 3.5, y + 5.1);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(253, 224, 71);
  doc.text(
    `Total: ${report.tabungan.rows.length} transaksi • Setor: ${formatRupiah(
      report.tabungan.totalSetor
    )} • Tarik: ${formatRupiah(report.tabungan.totalTarik)} • Saldo Akhir: ${formatRupiah(
      report.tabungan.closingSaldo
    )}`,
    pageWidth - marginX - 3.5,
    y + 5.1,
    { align: 'right' }
  );

  y += 8.2;

  const tableRows =
    report.tabungan.rows.length > 0
      ? report.tabungan.rows.map((r) => [
          String(r.nomor),
          r.tanggalDisplay,
          r.jenis,
          formatRupiah(r.nominal),
          formatRupiah(r.saldoSebelumnya),
          formatRupiah(r.saldoAkhir),
          r.keterangan,
        ])
      : [
          [
            '-',
            '-',
            '-',
            'Rp 0',
            formatRupiah(report.tabungan.openingSaldo),
            formatRupiah(report.tabungan.closingSaldo),
            'Belum ada transaksi mutasi tabungan tercatat.',
          ],
        ];

  autoTable(doc, {
    startY: y,
    margin: { top: 18, bottom: 14, left: marginX, right: marginX },
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    theme: 'grid',
    head: [
      [
        'No',
        'Tanggal',
        'Jenis',
        'Nominal',
        'Saldo Sebelumnya',
        'Saldo Akhir',
        'Keterangan',
      ],
    ],
    body: tableRows,
    styles: {
      font: 'helvetica',
      fontSize: 7.3,
      cellPadding: { top: 1.5, right: 1.8, bottom: 1.5, left: 1.8 },
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [30, 41, 59],
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: {
      fillColor: [11, 60, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.4,
      halign: 'center',
    },
    alternateRowStyles: {
      fillColor: [240, 249, 255],
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 21, halign: 'left' },
      2: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
      4: { cellWidth: 25, halign: 'right' },
      5: { cellWidth: 24, halign: 'right', fontStyle: 'bold', textColor: [11, 44, 112] },
      6: { cellWidth: contentW - (9 + 21 + 16 + 22 + 25 + 24), halign: 'left' },
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        const jenisVal = String((data.row.raw as any)?.[2] || '').toUpperCase();
        if (data.column.index === 2 || data.column.index === 3) {
          if (jenisVal === 'SETOR') {
            data.cell.styles.textColor = [4, 120, 87];
          } else if (jenisVal === 'TARIK') {
            data.cell.styles.textColor = [194, 65, 12];
          }
        }
      }
    },
    willDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawContinuationHeader(doc, report, pageWidth);
      }
    },
  });

  // =========================================================================
  // G. KARTU TANDA TANGAN BERBINGKAI BIRU (SETELAH seluruh tabel selesai)
  // =========================================================================
  let finalY = ((doc as any).lastAutoTable?.finalY ?? y + 18) + 4;
  const sigBoxH = 36;
  const maxContentY = pageHeight - 13;

  if (finalY + sigBoxH > maxContentY) {
    doc.addPage(dims, 'portrait');
    drawContinuationHeader(doc, report, pageWidth);
    finalY = 20;
  }

  const sigGap = 4;
  const sigBoxW = (contentW - sigGap) / 2;
  const leftCardX = marginX;
  const rightCardX = marginX + sigBoxW + sigGap;

  // Left card: Pengurus Rombel
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(59, 130, 246);
  doc.setLineWidth(0.5);
  doc.roundedRect(leftCardX, finalY, sigBoxW, sigBoxH, 2.2, 2.2, 'FD');

  doc.setFillColor(11, 60, 138);
  doc.roundedRect(leftCardX + 5, finalY, sigBoxW - 10, 11, 2, 2, 'F');
  doc.rect(leftCardX + 5, finalY, sigBoxW - 10, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(255, 255, 255);
  doc.text('MENGETAHUI,', leftCardX + sigBoxW / 2, finalY + 3.6, { align: 'center' });
  doc.setFontSize(6.9);
  doc.text('Pengurus Rombongan Belajar', leftCardX + sigBoxW / 2, finalY + 6.9, { align: 'center' });
  doc.text('Karang Taruna Kecamatan Tambora', leftCardX + sigBoxW / 2, finalY + 9.8, { align: 'center' });

  // Right card: Orang Tua Murid
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(59, 130, 246);
  doc.setLineWidth(0.5);
  doc.roundedRect(rightCardX, finalY, sigBoxW, sigBoxH, 2.2, 2.2, 'FD');

  doc.setFillColor(11, 60, 138);
  doc.roundedRect(rightCardX + 10, finalY, sigBoxW - 20, 7.6, 2, 2, 'F');
  doc.rect(rightCardX + 10, finalY, sigBoxW - 20, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text('Orang Tua Murid', rightCardX + sigBoxW / 2, finalY + 5.1, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${report.tandaTangan.tempatCetak}, ${report.tandaTangan.tanggalCetak}`,
    rightCardX + sigBoxW / 2,
    finalY + 12.2,
    { align: 'center' }
  );

  // Manual signature lines & real names (NO fake digital scribble signatures)
  const sigLineY = finalY + 30.5;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(leftCardX + 18, sigLineY, leftCardX + sigBoxW - 18, sigLineY);
  doc.line(rightCardX + 18, sigLineY, rightCardX + sigBoxW - 18, sigLineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(11, 44, 112);
  if (report.tandaTangan.pengurusNama) {
    doc.text(report.tandaTangan.pengurusNama, leftCardX + sigBoxW / 2, sigLineY - 1.2, {
      align: 'center',
    });
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text(report.tandaTangan.pengurusJabatan.slice(0, 48), leftCardX + sigBoxW / 2, sigLineY + 4, {
    align: 'center',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(11, 44, 112);
  if (report.tandaTangan.orangTuaNama) {
    doc.text(report.tandaTangan.orangTuaNama, rightCardX + sigBoxW / 2, sigLineY - 1.2, {
      align: 'center',
    });
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text('Orang Tua / Wali Murid', rightCardX + sigBoxW / 2, sigLineY + 4, { align: 'center' });

  // =========================================================================
  // H. FOOTER PADA SETIAP HALAMAN (TANPA LOGO KEDUA!)
  // =========================================================================
  const endPage = doc.getNumberOfPages();
  const studentTotalPages = endPage - startPage + 1;
  for (let p = startPage; p <= endPage; p++) {
    doc.setPage(p);
    drawReportFooterOnPage(doc, report, p - startPage + 1, studentTotalPages);
  }
  doc.setPage(endPage);
}

export async function generateSingleLaporanPdfDoc(
  report: LaporanSiswaReport,
  paperSize: LaporanPdfPaperSize = 'F4'
): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: getPdfFormatDimensions(paperSize),
    compress: true,
  });
  const logoDataUrl = await preloadOfficialLogo();
  await renderStudentReportIntoDoc(doc, report, logoDataUrl, true, paperSize);
  return doc;
}

export async function downloadSingleLaporanPdf(
  report: LaporanSiswaReport,
  paperSize: LaporanPdfPaperSize = 'F4'
): Promise<{ pageCount: number; fileName: string }> {
  const doc = await generateSingleLaporanPdfDoc(report, paperSize);
  const safeName = report.namaLengkap.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeId = (report.siswaId || 'SISWA').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `Laporan_Siswa_${safeId}_${safeName}_${paperSize}.pdf`;
  doc.save(fileName);
  return { pageCount: doc.getNumberOfPages(), fileName };
}

export async function downloadBatchLaporanPdf(
  reports: LaporanSiswaReport[],
  onProgress?: (current: number, total: number, studentName: string) => void,
  paperSize: LaporanPdfPaperSize = 'F4',
  fileLabel?: string
): Promise<{ pageCount: number; fileName: string }> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: getPdfFormatDimensions(paperSize),
    compress: true,
  });
  const logoDataUrl = await preloadOfficialLogo();

  for (let i = 0; i < reports.length; i++) {
    const rep = reports[i];
    onProgress?.(i + 1, reports.length, rep.namaLengkap);
    if (i > 0 && i % 3 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await renderStudentReportIntoDoc(doc, rep, logoDataUrl, i === 0, paperSize);
  }

  const taSlug = (reports[0]?.tahunAjaran || 'TA').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const safeCustomLabel = fileLabel
    ? fileLabel.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')
    : '';
  const fileName = safeCustomLabel
    ? `Laporan_Siswa_${safeCustomLabel}_${reports.length}_Siswa_${paperSize}.pdf`
    : `Laporan_Semua_Siswa_${taSlug}_${reports.length}_Siswa_${paperSize}.pdf`;
  doc.save(fileName);
  return { pageCount: doc.getNumberOfPages(), fileName };
}

// ===========================================================================
// REKAP TABEL SISWA KESELURUHAN / PER KELAS (UKURAN F4)
// ===========================================================================

export type RekapF4Orientation = 'landscape' | 'portrait';

export interface RekapTabelRow {
  no: number;
  siswaId: string;
  nopdkt: string;
  namaSiswa: string;
  kelas: string;
  jenjang: string;
  statusSaatIni: string;
  kehadiranPct: number;
  kehadiranHasData: boolean;
  kewajiban: number;
  pembayaran: number;
  sisa: number;
  tabungan: number;
  berkasKurangList: string[];
  berkasKurangText: string;
}

export interface RekapTabelPdfOptions {
  rows: RekapTabelRow[];
  scopeMode: 'semua' | 'per-kelas';
  scopeLabel: string;
  statusLabel: string;
  periodeSubtitle: string;
  pengurusNama: string;
  pengurusJabatan: string;
  tempatCetak: string;
  tanggalCetak: string;
  orientation: RekapF4Orientation;
  groupByClass?: boolean;
  fileLabel?: string;
}

function drawRekapFirstPageHeader(
  doc: jsPDF,
  logoDataUrl: string | null,
  options: RekapTabelPdfOptions,
  pageWidth: number
) {
  const headerH = 22.5;
  doc.setFillColor(11, 44, 112);
  doc.rect(0, 0, pageWidth, headerH, 'F');
  doc.setFillColor(23, 78, 166);
  doc.rect(pageWidth * 0.45, 0, pageWidth * 0.55, headerH, 'F');

  // Golden ribbon line at bottom of header
  doc.setFillColor(250, 204, 21);
  doc.rect(0, headerH - 1.2, pageWidth, 1.2, 'F');

  // Official Logo
  const logoCx = 16;
  const logoCy = 10.6;
  doc.setFillColor(255, 255, 255);
  doc.circle(logoCx, logoCy, 7.6, 'F');
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', logoCx - 6.8, logoCy - 6.8, 13.6, 13.6);
    } catch {
      // ignore logo draw failure
    }
  }

  // Vertical yellow accent bar
  doc.setFillColor(250, 204, 21);
  doc.roundedRect(25.5, 3.6, 0.9, 13.8, 0.3, 0.3, 'F');

  // Left Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(219, 234, 254);
  doc.text('ROMBONGAN BELAJAR KARANG TARUNA KECAMATAN TAMBORA', 28.5, 7.4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(253, 224, 71);
  doc.text('LAPORAN REKAPITULASI DATA SISWA', 28.5, 13.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(255, 255, 255);
  doc.text(
    `Cakupan: ${options.scopeLabel}  •  ${options.statusLabel}  •  Total: ${options.rows.length} Siswa`,
    28.5,
    18.0
  );

  // Right Metadata Pill (Scope + Periode)
  const rightX = pageWidth - 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text(
    options.scopeMode === 'per-kelas'
      ? options.scopeLabel.toUpperCase()
      : 'REKAP KESELURUHAN',
    rightX,
    8.2,
    { align: 'right' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  const periodeText = options.periodeSubtitle || 'Semua Periode';
  const pillW = Math.min(95, Math.max(52, doc.getTextWidth(periodeText) + 8));
  doc.setFillColor(250, 204, 21);
  doc.roundedRect(rightX - pillW, 11.2, pillW, 5.6, 1.4, 1.4, 'F');
  doc.setTextColor(11, 44, 112);
  doc.text(periodeText, rightX - pillW / 2, 15.0, { align: 'center' });
}

function drawRekapContinuationHeader(
  doc: jsPDF,
  options: RekapTabelPdfOptions,
  pageWidth: number
) {
  doc.setFillColor(11, 44, 112);
  doc.rect(8, 5, pageWidth - 16, 7.8, 'F');
  doc.setFillColor(250, 204, 21);
  doc.rect(8, 12.8, pageWidth - 16, 0.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(253, 224, 71);
  doc.text(
    `REKAP DATA SISWA — ROMBEL KTCT TAMBORA`,
    11,
    10.1
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(255, 255, 255);
  doc.text(
    `${options.scopeLabel} • ${options.statusLabel} • ${options.periodeSubtitle}`,
    pageWidth - 11,
    10.1,
    { align: 'right' }
  );
}

export async function downloadRekapTabelSiswaPdf(
  options: RekapTabelPdfOptions
): Promise<{ pageCount: number; fileName: string }> {
  const isLandscape = options.orientation === 'landscape';
  // F4 dimensions: 215 x 330 mm (jsPDF landscape flips format or accepts [330, 215])
  const formatDims: [number, number] = isLandscape ? [330, 215] : [215, 330];
  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: formatDims,
    compress: true,
  });

  const logoDataUrl = await preloadOfficialLogo();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 8;
  const contentW = pageWidth - marginX * 2;

  drawRekapFirstPageHeader(doc, logoDataUrl, options, pageWidth);

  const showClassGroups = options.scopeMode === 'semua' && Boolean(options.groupByClass);

  type BuiltBodyRow = {
    cells: string[];
    isGroupHeader?: boolean;
    rawRow?: RekapTabelRow;
  };

  const builtRows: BuiltBodyRow[] = [];

  if (showClassGroups) {
    const classMap = new Map<string, RekapTabelRow[]>();
    options.rows.forEach((r) => {
      const k = r.kelas || 'Tanpa Kelas';
      if (!classMap.has(k)) classMap.set(k, []);
      classMap.get(k)!.push(r);
    });

    classMap.forEach((classRows, kelasName) => {
      const sumKewajibanKls = classRows.reduce((a, b) => a + b.kewajiban, 0);
      const sumBayarKls = classRows.reduce((a, b) => a + b.pembayaran, 0);
      const sumSisaKls = classRows.reduce((a, b) => a + b.sisa, 0);
      const sumTabKls = classRows.reduce((a, b) => a + b.tabungan, 0);
      builtRows.push({
        isGroupHeader: true,
        cells: [
          `KELAS ${kelasName} (${classRows.length} Siswa) — Kewajiban: ${formatRupiah(
            sumKewajibanKls
          )} | Bayar: ${formatRupiah(sumBayarKls)} | Sisa: ${formatRupiah(
            sumSisaKls
          )} | Tabungan: ${formatRupiah(sumTabKls)}`,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
        ],
      });

      classRows.forEach((r, idx) => {
        builtRows.push({
          rawRow: r,
          cells: [
            String(idx + 1),
            r.nopdkt || '-',
            r.namaSiswa,
            r.statusSaatIni,
            `${r.kehadiranPct}%`,
            formatRupiah(r.kewajiban),
            formatRupiah(r.pembayaran),
            formatRupiah(r.sisa),
            formatRupiah(r.tabungan),
            r.berkasKurangText,
          ],
        });
      });
    });
  } else {
    options.rows.forEach((r) => {
      const namaCell =
        options.scopeMode === 'semua' && r.kelas && r.kelas !== '-'
          ? `${r.namaSiswa}\n[${r.kelas}]`
          : r.namaSiswa;
      builtRows.push({
        rawRow: r,
        cells: [
          String(r.no),
          r.nopdkt || '-',
          namaCell,
          r.statusSaatIni,
          `${r.kehadiranPct}%`,
          formatRupiah(r.kewajiban),
          formatRupiah(r.pembayaran),
          formatRupiah(r.sisa),
          formatRupiah(r.tabungan),
          r.berkasKurangText,
        ],
      });
    });
  }

  if (builtRows.length === 0) {
    builtRows.push({
      cells: ['-', '-', 'Tidak ada data siswa yang cocok dengan filter.', '-', '-', '-', '-', '-', '-', '-'],
    });
  }

  // Totals Calculation
  const totalKewajiban = options.rows.reduce((a, r) => a + r.kewajiban, 0);
  const totalPembayaran = options.rows.reduce((a, r) => a + r.pembayaran, 0);
  const totalSisa = options.rows.reduce((a, r) => a + r.sisa, 0);
  const totalTabungan = options.rows.reduce((a, r) => a + r.tabungan, 0);
  const avgKehadiran =
    options.rows.length > 0
      ? Math.round(options.rows.reduce((a, r) => a + r.kehadiranPct, 0) / options.rows.length)
      : 0;
  const totalLengkap = options.rows.filter((r) => r.berkasKurangList.length === 0).length;
  const totalKurang = options.rows.length - totalLengkap;

  // Column widths tuned cleanly to fill F4 content width
  const colWidths = isLandscape
    ? [9, 22, 50, 22, 18, 28, 28, 28, 28, contentW - (9 + 22 + 50 + 22 + 18 + 28 * 4)]
    : [7, 16, 33, 16, 13, 21, 21, 21, 21, contentW - (7 + 16 + 33 + 16 + 13 + 21 * 4)];

  autoTable(doc, {
    startY: 25.5,
    margin: { top: 16.5, bottom: 13.5, left: marginX, right: marginX },
    showHead: 'everyPage',
    showFoot: 'lastPage',
    rowPageBreak: 'avoid',
    theme: 'grid',
    head: [
      [
        'No',
        'No PDKT',
        'Nama Siswa',
        'Status',
        'Kehadiran',
        'Kewajiban',
        'Pembayaran',
        'Sisa',
        'Tabungan',
        'Berkas Kurang',
      ],
    ],
    body: builtRows.map((b) => b.cells),
    foot: [
      [
        '',
        'TOTAL',
        `${options.rows.length} Siswa`,
        'Rata² Hadir',
        `${avgKehadiran}%`,
        formatRupiah(totalKewajiban),
        formatRupiah(totalPembayaran),
        formatRupiah(totalSisa),
        formatRupiah(totalTabungan),
        `${totalLengkap} Lengkap • ${totalKurang} Kurang`,
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: isLandscape ? 7.4 : 6.1,
      cellPadding: isLandscape
        ? { top: 1.7, right: 1.8, bottom: 1.7, left: 1.8 }
        : { top: 1.3, right: 1.2, bottom: 1.3, left: 1.2 },
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [11, 60, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: isLandscape ? 7.4 : 6.0,
      halign: 'center',
      valign: 'middle',
    },
    footStyles: {
      fillColor: [239, 246, 255],
      textColor: [11, 44, 112],
      fontStyle: 'bold',
      fontSize: isLandscape ? 7.4 : 6.0,
      lineColor: [59, 130, 246],
      lineWidth: 0.3,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: colWidths[0], halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: colWidths[1], halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: colWidths[2], halign: 'left', fontStyle: 'bold' },
      3: { cellWidth: colWidths[3], halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: colWidths[4], halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: colWidths[5], halign: 'right' },
      6: { cellWidth: colWidths[6], halign: 'right', textColor: [4, 120, 87] },
      7: { cellWidth: colWidths[7], halign: 'right', fontStyle: 'bold' },
      8: { cellWidth: colWidths[8], halign: 'right', textColor: [107, 33, 168], fontStyle: 'bold' },
      9: { cellWidth: colWidths[9], halign: 'left' },
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        const meta = builtRows[data.row.index];
        if (meta?.isGroupHeader) {
          if (data.column.index === 0) {
            data.cell.colSpan = 10;
            data.cell.styles.fillColor = [219, 234, 254];
            data.cell.styles.textColor = [11, 44, 112];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.halign = 'left';
            data.cell.styles.fontSize = isLandscape ? 7.6 : 6.4;
          }
          return;
        }

        const r = meta?.rawRow;
        if (!r) return;

        // Status coloring
        if (data.column.index === 3) {
          const stLow = r.statusSaatIni.toLowerCase();
          if (stLow === 'aktif') {
            data.cell.styles.textColor = [4, 120, 87];
          } else if (stLow.includes('tidak') || stLow.includes('keluar')) {
            data.cell.styles.textColor = [185, 28, 28];
          } else if (stLow.includes('belum') || stLow.includes('pindah')) {
            data.cell.styles.textColor = [180, 83, 9];
          }
        }

        // Kehadiran coloring
        if (data.column.index === 4) {
          if (!r.kehadiranHasData) {
            data.cell.styles.textColor = [100, 116, 139];
          } else if (r.kehadiranPct >= 85) {
            data.cell.styles.textColor = [4, 120, 87];
          } else if (r.kehadiranPct >= 70) {
            data.cell.styles.textColor = [180, 83, 9];
          } else {
            data.cell.styles.textColor = [185, 28, 28];
          }
        }

        // Sisa Tagihan coloring
        if (data.column.index === 7) {
          if (r.sisa > 0) {
            data.cell.styles.textColor = [185, 28, 28];
          } else {
            data.cell.styles.textColor = [4, 120, 87];
          }
        }

        // Berkas Kurang coloring
        if (data.column.index === 9) {
          if (r.berkasKurangList.length === 0) {
            data.cell.styles.textColor = [4, 120, 87];
            data.cell.styles.fontStyle = 'bold';
          } else {
            data.cell.styles.textColor = [185, 28, 28];
          }
        }
      } else if (data.section === 'foot') {
        if (data.column.index >= 5 && data.column.index <= 8) {
          data.cell.styles.halign = 'right';
        } else if (data.column.index === 4 || data.column.index === 3) {
          data.cell.styles.halign = 'center';
        }
      }
    },
    willDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawRekapContinuationHeader(doc, options, pageWidth);
      }
    },
  });

  // Draw Signatory Section after Table
  let finalY = ((doc as any).lastAutoTable?.finalY ?? 40) + 6;
  const sigBlockH = 32;
  if (finalY + sigBlockH > pageHeight - 13) {
    doc.addPage(formatDims, isLandscape ? 'landscape' : 'portrait');
    drawRekapContinuationHeader(doc, options, pageWidth);
    finalY = 20;
  }

  // Left Summary Card
  const leftSummaryW = isLandscape ? 145 : 105;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, finalY, leftSummaryW, 27, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(11, 44, 112);
  doc.text('RINGKASAN REKAPITULASI', marginX + 4, finalY + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  doc.setTextColor(51, 65, 85);
  doc.text(`• Jumlah Siswa Direkap : ${options.rows.length} Siswa (Rata² Kehadiran ${avgKehadiran}%)`, marginX + 4, finalY + 10.8);
  doc.text(`• Berkas Wajib Lengkap : ${totalLengkap} Siswa  |  Kurang Berkas Wajib: ${totalKurang} Siswa`, marginX + 4, finalY + 15.6);
  doc.text(`• Sisa Piutang / Tagihan : ${formatRupiah(totalSisa)}  |  Saldo Tabungan: ${formatRupiah(totalTabungan)}`, marginX + 4, finalY + 20.4);

  // Right Pengurus Signature Block
  const sigX = pageWidth - marginX - 74;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`${options.tempatCetak || 'Jakarta'}, ${options.tanggalCetak}`, sigX + 37, finalY + 4.5, {
    align: 'center',
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text('Mengetahui,', sigX + 37, finalY + 8.8, { align: 'center' });
  doc.text('Pengurus Rombel KTCT Tambora', sigX + 37, finalY + 12.6, { align: 'center' });

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(sigX + 6, finalY + 24.5, sigX + 68, finalY + 24.5);

  if (options.pengurusNama) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(11, 44, 112);
    doc.text(options.pengurusNama, sigX + 37, finalY + 23.6, { align: 'center' });
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.setTextColor(71, 85, 105);
  doc.text((options.pengurusJabatan || 'Ketua Pengurus').slice(0, 46), sigX + 37, finalY + 28.2, {
    align: 'center',
  });

  // Add subtle bottom page footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFillColor(11, 44, 112);
    doc.rect(0, pageHeight - 9.5, pageWidth, 9.5, 'F');
    doc.setFillColor(250, 204, 21);
    doc.rect(0, pageHeight - 10.3, pageWidth, 0.8, 'F');

    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(7.3);
    doc.setTextColor(255, 255, 255);
    doc.text(
      'Rombongan Belajar Karang Taruna Kecamatan Tambora • Rekap Resmi Siswa',
      marginX,
      pageHeight - 3.6
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(253, 224, 71);
    doc.text(
      `Hal. ${p} / ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 3.6,
      { align: 'right' }
    );
  }

  const cleanLabel = (options.fileLabel || options.scopeLabel || 'Keseluruhan')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const fileName = `Rekap_Siswa_F4_${isLandscape ? 'Landscape' : 'Portrait'}_${cleanLabel}_${options.rows.length}_Siswa.pdf`;
  doc.save(fileName);
  return { pageCount: totalPages, fileName };
}

// ===========================================================================
// REKAP KEUANGAN, KEHADIRAN & TABUNGAN SEKARANG (UKURAN F4)
// Kolom: No, Nopdkt, Nama Lengkap, Kelas, Kehadiran, Tagihan, Terbayar,
//        Sisa Bayar, Tabungan, Sisa Tabungan (Tabungan Sekarang), Berkas Kurang
// ===========================================================================

export interface RekapKeuanganRow {
  no: number;
  siswaId: string;
  nopdkt: string;
  namaLengkap: string;
  kelas: string;
  kehadiranPct: number;
  kehadiranHasData: boolean;
  kehadiranLabel: string;
  tagihan: number;
  terbayar: number;
  sisaBayar: number; // Tagihan - Terbayar
  tabungan: number;
  sisaTabungan: number; // Tabungan - Sisa Bayar (Tabungan Sekarang)
  berkasKurangCount: number;
  berkasKurangLabel: string;
}

export interface RekapKeuanganPdfOptions {
  rows: RekapKeuanganRow[];
  scopeMode: 'semua' | 'per-kelas';
  scopeLabel: string;
  statusLabel: string;
  periodeSubtitle: string;
  pengurusNama: string;
  pengurusJabatan: string;
  tempatCetak: string;
  tanggalCetak: string;
  orientation: RekapF4Orientation;
  groupByClass?: boolean;
  fileLabel?: string;
}

export async function downloadRekapKeuanganTabunganPdf(
  options: RekapKeuanganPdfOptions
): Promise<{ pageCount: number; fileName: string }> {
  const isLandscape = options.orientation === 'landscape';
  const formatDims: [number, number] = isLandscape ? [330, 215] : [215, 330];
  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: formatDims,
    compress: true,
  });

  const logoDataUrl = await preloadOfficialLogo();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 8;
  const contentW = pageWidth - marginX * 2;

  // Custom First Page Header
  const headerH = 22.5;
  doc.setFillColor(11, 44, 112);
  doc.rect(0, 0, pageWidth, headerH, 'F');
  doc.setFillColor(23, 78, 166);
  doc.rect(pageWidth * 0.45, 0, pageWidth * 0.55, headerH, 'F');
  doc.setFillColor(250, 204, 21);
  doc.rect(0, headerH - 1.2, pageWidth, 1.2, 'F');

  const logoCx = 16;
  const logoCy = 10.6;
  doc.setFillColor(255, 255, 255);
  doc.circle(logoCx, logoCy, 7.6, 'F');
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', logoCx - 6.8, logoCy - 6.8, 13.6, 13.6);
    } catch {
      // ignore logo error
    }
  }
  doc.setFillColor(250, 204, 21);
  doc.roundedRect(25.5, 3.6, 0.9, 13.8, 0.3, 0.3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(219, 234, 254);
  doc.text('ROMBONGAN BELAJAR KARANG TARUNA KECAMATAN TAMBORA', 28.5, 7.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(253, 224, 71);
  doc.text('REKAPITULASI TAGIHAN, PEMBAYARAN & SISA TABUNGAN SISWA', 28.5, 13.0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(255, 255, 255);
  doc.text(
    `Cakupan: ${options.scopeLabel}  •  ${options.statusLabel}  •  Total: ${options.rows.length} Siswa`,
    28.5,
    18.0
  );

  const rightX = pageWidth - 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(255, 255, 255);
  doc.text(
    options.scopeMode === 'per-kelas' ? options.scopeLabel.toUpperCase() : 'REKAP KEUANGAN',
    rightX,
    8.2,
    { align: 'right' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  const periodeText = options.periodeSubtitle || 'Semua Periode';
  const pillW = Math.min(95, Math.max(52, doc.getTextWidth(periodeText) + 8));
  doc.setFillColor(250, 204, 21);
  doc.roundedRect(rightX - pillW, 11.2, pillW, 5.6, 1.4, 1.4, 'F');
  doc.setTextColor(11, 44, 112);
  doc.text(periodeText, rightX - pillW / 2, 15.0, { align: 'center' });

  const showClassGroups = options.scopeMode === 'semua' && Boolean(options.groupByClass);

  type BuiltKeuanganRow = {
    cells: string[];
    isGroupHeader?: boolean;
    rawRow?: RekapKeuanganRow;
  };

  const builtRows: BuiltKeuanganRow[] = [];

  if (showClassGroups) {
    const classMap = new Map<string, RekapKeuanganRow[]>();
    options.rows.forEach((r) => {
      const k = r.kelas || 'Tanpa Kelas';
      if (!classMap.has(k)) classMap.set(k, []);
      classMap.get(k)!.push(r);
    });

    classMap.forEach((classRows, kelasName) => {
      const sumTag = classRows.reduce((a, b) => a + b.tagihan, 0);
      const sumBay = classRows.reduce((a, b) => a + b.terbayar, 0);
      const sumSisa = classRows.reduce((a, b) => a + b.sisaBayar, 0);
      const sumTab = classRows.reduce((a, b) => a + b.tabungan, 0);
      const sumSisaTab = classRows.reduce((a, b) => a + b.sisaTabungan, 0);
      const sumKurangBerkas = classRows.filter((b) => b.berkasKurangCount > 0).length;
      builtRows.push({
        isGroupHeader: true,
        cells: [
          `KELAS ${kelasName} (${classRows.length} Siswa) — Tagihan: ${formatRupiah(sumTag)} | Terbayar: ${formatRupiah(sumBay)} | Sisa Bayar: ${formatRupiah(sumSisa)} | Tabungan: ${formatRupiah(sumTab)} | Sisa Tabungan: ${formatRupiah(sumSisaTab)} | Berkas Kurang: ${sumKurangBerkas} Siswa`,
          '', '', '', '', '', '', '', '', '', '',
        ],
      });

      classRows.forEach((r, idx) => {
        builtRows.push({
          rawRow: r,
          cells: [
            String(idx + 1),
            r.nopdkt || '-',
            r.namaLengkap,
            r.kelas || '-',
            `${r.kehadiranPct}%`,
            formatRupiah(r.tagihan),
            formatRupiah(r.terbayar),
            formatRupiah(r.sisaBayar),
            formatRupiah(r.tabungan),
            formatRupiah(r.sisaTabungan),
            r.berkasKurangLabel || 'Lengkap',
          ],
        });
      });
    });
  } else {
    options.rows.forEach((r) => {
      builtRows.push({
        rawRow: r,
        cells: [
          String(r.no),
          r.nopdkt || '-',
          r.namaLengkap,
          r.kelas || '-',
          `${r.kehadiranPct}%`,
          formatRupiah(r.tagihan),
          formatRupiah(r.terbayar),
          formatRupiah(r.sisaBayar),
          formatRupiah(r.tabungan),
          formatRupiah(r.sisaTabungan),
          r.berkasKurangLabel || 'Lengkap',
        ],
      });
    });
  }

  if (builtRows.length === 0) {
    builtRows.push({
      cells: ['-', '-', 'Tidak ada data siswa yang cocok dengan filter.', '-', '-', '-', '-', '-', '-', '-', '-'],
    });
  }

  const totalTagihan = options.rows.reduce((a, r) => a + r.tagihan, 0);
  const totalTerbayar = options.rows.reduce((a, r) => a + r.terbayar, 0);
  const totalSisaBayar = options.rows.reduce((a, r) => a + r.sisaBayar, 0);
  const totalTabungan = options.rows.reduce((a, r) => a + r.tabungan, 0);
  const totalSisaTabungan = options.rows.reduce((a, r) => a + r.sisaTabungan, 0);
  const totalKurangBerkas = options.rows.filter((r) => r.berkasKurangCount > 0).length;
  const avgKehadiran =
    options.rows.length > 0
      ? Math.round(options.rows.reduce((a, r) => a + r.kehadiranPct, 0) / options.rows.length)
      : 0;

  // 11 columns tuned cleanly for F4 Landscape (314mm) and Portrait (199mm)
  const colWidths = isLandscape
    ? [9, 21, 45, 22, 17, 29, 29, 29, 29, 31, contentW - (9 + 21 + 45 + 22 + 17 + 29 * 4 + 31)]
    : [6.5, 13.5, 28, 13.5, 11.5, 19.5, 19.5, 19.5, 19.5, 20.5, contentW - (6.5 + 13.5 + 28 + 13.5 + 11.5 + 19.5 * 4 + 20.5)];

  const drawKeuanganContHeader = (pdfDoc: jsPDF) => {
    pdfDoc.setFillColor(11, 44, 112);
    pdfDoc.rect(8, 5, pageWidth - 16, 7.8, 'F');
    pdfDoc.setFillColor(250, 204, 21);
    pdfDoc.rect(8, 12.8, pageWidth - 16, 0.8, 'F');

    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(7.5);
    pdfDoc.setTextColor(253, 224, 71);
    pdfDoc.text('REKAP TAGIHAN, PEMBAYARAN & SISA TABUNGAN — ROMBEL KTCT TAMBORA', 11, 10.1);

    pdfDoc.setFont('helvetica', 'bold');
    pdfDoc.setFontSize(7.1);
    pdfDoc.setTextColor(255, 255, 255);
    pdfDoc.text(
      `${options.scopeLabel} • ${options.statusLabel} • ${options.periodeSubtitle}`,
      pageWidth - 11,
      10.1,
      { align: 'right' }
    );
  };

  autoTable(doc, {
    startY: 25.5,
    margin: { top: 16.5, bottom: 13.5, left: marginX, right: marginX },
    showHead: 'everyPage',
    showFoot: 'lastPage',
    rowPageBreak: 'avoid',
    theme: 'grid',
    head: [
      [
        'No',
        'Nopdkt',
        'Nama Lengkap',
        'Kelas',
        'Kehadiran',
        'Tagihan',
        'Terbayar',
        'Sisa Bayar',
        'Tabungan',
        'Sisa Tabungan',
        'Berkas Kurang',
      ],
    ],
    body: builtRows.map((b) => b.cells),
    foot: [
      [
        '',
        'TOTAL',
        `${options.rows.length} Siswa`,
        'Rata²',
        `${avgKehadiran}%`,
        formatRupiah(totalTagihan),
        formatRupiah(totalTerbayar),
        formatRupiah(totalSisaBayar),
        formatRupiah(totalTabungan),
        formatRupiah(totalSisaTabungan),
        totalKurangBerkas > 0 ? `${totalKurangBerkas} Kurang` : 'Lengkap',
      ],
    ],
    styles: {
      font: 'helvetica',
      fontSize: isLandscape ? 7.2 : 5.7,
      cellPadding: isLandscape
        ? { top: 1.6, right: 1.5, bottom: 1.6, left: 1.5 }
        : { top: 1.1, right: 0.9, bottom: 1.1, left: 0.9 },
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      textColor: [15, 23, 42],
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [11, 60, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: isLandscape ? 7.1 : 5.6,
      halign: 'center',
      valign: 'middle',
    },
    footStyles: {
      fillColor: [239, 246, 255],
      textColor: [11, 44, 112],
      fontStyle: 'bold',
      fontSize: isLandscape ? 7.1 : 5.6,
      lineColor: [59, 130, 246],
      lineWidth: 0.3,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: colWidths[0], halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: colWidths[1], halign: 'center', fontStyle: 'bold' },
      2: { cellWidth: colWidths[2], halign: 'left', fontStyle: 'bold' },
      3: { cellWidth: colWidths[3], halign: 'center', fontStyle: 'bold' },
      4: { cellWidth: colWidths[4], halign: 'center', fontStyle: 'bold' },
      5: { cellWidth: colWidths[5], halign: 'right' },
      6: { cellWidth: colWidths[6], halign: 'right', textColor: [4, 120, 87] },
      7: { cellWidth: colWidths[7], halign: 'right', fontStyle: 'bold' },
      8: { cellWidth: colWidths[8], halign: 'right', textColor: [107, 33, 168], fontStyle: 'bold' },
      9: { cellWidth: colWidths[9], halign: 'right', fontStyle: 'bold' },
      10: { cellWidth: colWidths[10], halign: 'left', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        const meta = builtRows[data.row.index];
        if (meta?.isGroupHeader) {
          if (data.column.index === 0) {
            data.cell.colSpan = 11;
            data.cell.styles.fillColor = [219, 234, 254];
            data.cell.styles.textColor = [11, 44, 112];
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.halign = 'left';
            data.cell.styles.fontSize = isLandscape ? 7.3 : 6.0;
          }
          return;
        }

        const r = meta?.rawRow;
        if (!r) return;

        if (data.column.index === 4) {
          if (!r.kehadiranHasData) {
            data.cell.styles.textColor = [100, 116, 139];
          } else if (r.kehadiranPct >= 85) {
            data.cell.styles.textColor = [4, 120, 87];
          } else if (r.kehadiranPct >= 70) {
            data.cell.styles.textColor = [180, 83, 9];
          } else {
            data.cell.styles.textColor = [185, 28, 28];
          }
        }

        if (data.column.index === 7) {
          data.cell.styles.textColor = r.sisaBayar > 0 ? [185, 28, 28] : [4, 120, 87];
        }

        if (data.column.index === 9) {
          data.cell.styles.textColor = r.sisaTabungan < 0 ? [185, 28, 28] : [13, 148, 136];
        }

        if (data.column.index === 10) {
          data.cell.styles.textColor = r.berkasKurangCount > 0 ? [185, 28, 28] : [4, 120, 87];
          data.cell.styles.halign = r.berkasKurangCount > 0 ? 'left' : 'center';
        }
      } else if (data.section === 'foot') {
        if (data.column.index >= 5 && data.column.index <= 9) {
          data.cell.styles.halign = 'right';
        } else if (data.column.index === 4 || data.column.index === 3 || data.column.index === 10) {
          data.cell.styles.halign = 'center';
        }
        if (data.column.index === 7) {
          data.cell.styles.textColor = totalSisaBayar > 0 ? [185, 28, 28] : [4, 120, 87];
        }
        if (data.column.index === 9) {
          data.cell.styles.textColor = totalSisaTabungan < 0 ? [185, 28, 28] : [13, 148, 136];
        }
        if (data.column.index === 10) {
          data.cell.styles.textColor = totalKurangBerkas > 0 ? [185, 28, 28] : [4, 120, 87];
        }
      }
    },
    willDrawPage: (data) => {
      if (data.pageNumber > 1) {
        drawKeuanganContHeader(doc);
      }
    },
  });

  let finalY = ((doc as any).lastAutoTable?.finalY ?? 40) + 6;
  const sigBlockH = 32;
  if (finalY + sigBlockH > pageHeight - 13) {
    doc.addPage(formatDims, isLandscape ? 'landscape' : 'portrait');
    drawKeuanganContHeader(doc);
    finalY = 20;
  }

  const leftSummaryW = isLandscape ? 175 : 112;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, finalY, leftSummaryW, 29, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(11, 44, 112);
  doc.text('RINGKASAN & RUMUS PERHITUNGAN', marginX + 4, finalY + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.0);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `• Rumus: Tagihan - Terbayar = Sisa Bayar  |  Tabungan - Sisa Bayar = Sisa Tabungan (Tabungan Sekarang)`,
    marginX + 4,
    finalY + 10.2
  );
  doc.text(
    `• Total Tagihan: ${formatRupiah(totalTagihan)}  |  Terbayar: ${formatRupiah(totalTerbayar)}  |  Sisa Bayar: ${formatRupiah(totalSisaBayar)}`,
    marginX + 4,
    finalY + 15.2
  );
  doc.text(
    `• Total Tabungan: ${formatRupiah(totalTabungan)}  |  Sisa Tabungan: ${formatRupiah(totalSisaTabungan)}`,
    marginX + 4,
    finalY + 20.2
  );
  doc.text(
    `• Jumlah Siswa: ${options.rows.length} (Rata² Hadir ${avgKehadiran}%)  |  Berkas Wajib Kurang: ${totalKurangBerkas} Siswa`,
    marginX + 4,
    finalY + 25.0
  );

  const sigX = pageWidth - marginX - 74;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`${options.tempatCetak || 'Jakarta'}, ${options.tanggalCetak}`, sigX + 37, finalY + 4.5, {
    align: 'center',
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(15, 23, 42);
  doc.text('Mengetahui,', sigX + 37, finalY + 8.8, { align: 'center' });
  doc.text('Pengurus Rombel KTCT Tambora', sigX + 37, finalY + 12.6, { align: 'center' });

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(sigX + 6, finalY + 24.5, sigX + 68, finalY + 24.5);

  if (options.pengurusNama) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(11, 44, 112);
    doc.text(options.pengurusNama, sigX + 37, finalY + 23.6, { align: 'center' });
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.setTextColor(71, 85, 105);
  doc.text((options.pengurusJabatan || 'Ketua Pengurus').slice(0, 46), sigX + 37, finalY + 28.2, {
    align: 'center',
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFillColor(11, 44, 112);
    doc.rect(0, pageHeight - 9.5, pageWidth, 9.5, 'F');
    doc.setFillColor(250, 204, 21);
    doc.rect(0, pageHeight - 10.3, pageWidth, 0.8, 'F');

    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(7.3);
    doc.setTextColor(255, 255, 255);
    doc.text(
      'Rombongan Belajar Karang Taruna Kecamatan Tambora • Rekap Tagihan & Tabungan Siswa',
      marginX,
      pageHeight - 3.6
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(253, 224, 71);
    doc.text(
      `Hal. ${p} / ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 3.6,
      { align: 'right' }
    );
  }

  const cleanLabel = (options.fileLabel || options.scopeLabel || 'Keseluruhan')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const fileName = `Rekap_Keuangan_Tabungan_${isLandscape ? 'Landscape' : 'Portrait'}_${cleanLabel}_${options.rows.length}_Siswa.pdf`;
  doc.save(fileName);
  return { pageCount: totalPages, fileName };
}
