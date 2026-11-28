import React, { useState, useMemo } from 'react';
import { Printer, X, ShieldCheck, Scissors } from 'lucide-react';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { KeuanganInvoice } from '../../data/keuanganSeed';
import { triggerPrint } from '../../lib/utils';
import { normalizePembayaranRow, deduplicatePembayaranList } from '../../lib/keuanganNormalizers';

interface KwitansiInvoiceModalProps {
  invoiceId?: string;
  invoiceData?: any;
  onClose: () => void;
}

// Konversi Angka ke Kalimat Terbilang Rupiah Resmi
function terbilangRupiah(nominal: number): string {
  const angka = Math.floor(Math.abs(nominal || 0));
  if (angka === 0) return 'Nol Rupiah';

  const satuan = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];

  function toWords(n: number): string {
    if (n < 12) return satuan[n];
    if (n < 20) return toWords(n - 10) + ' Belas';
    if (n < 100) return toWords(Math.floor(n / 10)) + ' Puluh' + (n % 10 !== 0 ? ' ' + toWords(n % 10) : '');
    if (n < 200) return 'Seratus' + (n % 100 !== 0 ? ' ' + toWords(n % 100) : '');
    if (n < 1000) return toWords(Math.floor(n / 100)) + ' Ratus' + (n % 100 !== 0 ? ' ' + toWords(n % 100) : '');
    if (n < 2000) return 'Seribu' + (n % 1000 !== 0 ? ' ' + toWords(n % 1000) : '');
    if (n < 1000000) return toWords(Math.floor(n / 1000)) + ' Ribu' + (n % 1000 !== 0 ? ' ' + toWords(n % 1000) : '');
    if (n < 1000000000) return toWords(Math.floor(n / 1000000)) + ' Juta' + (n % 1000000 !== 0 ? ' ' + toWords(n % 1000000) : '');
    if (n < 1000000000000) return toWords(Math.floor(n / 1000000000)) + ' Miliar' + (n % 1000000000 !== 0 ? ' ' + toWords(n % 1000000000) : '');
    return toWords(Math.floor(n / 1000000000000)) + ' Triliun' + (n % 1000000000000 !== 0 ? ' ' + toWords(n % 1000000000000) : '');
  }

  return toWords(angka).trim() + ' Rupiah';
}

export default function KwitansiInvoiceModal({ invoiceId, invoiceData, onClose }: KwitansiInvoiceModalProps) {
  const { settings, students } = useStore();
  const [paperSize, setPaperSize] = useState<'A4' | 'F4'>('A4');
  const [printLayout, setPrintLayout] = useState<'half' | 'full'>('half'); // 'half' = 2 rangkap (arsip & siswa), 'full' = 1 lembar

  const allInvoices = useMemo(() => {
    const raw = [
      ...((db.get('keuangan_invoices') as any[]) || []),
      ...((db.get('keuangan_pembayaran') as any[]) || []),
      ...((db.get('PEMBAYARAN') as any[]) || []),
      ...((db.get('INVOICE') as any[]) || []),
      ...((db.get('pembayaran') as any[]) || [])
    ];
    const normalized = raw.map((r: any, idx: number) => normalizePembayaranRow(r, idx, students));
    return deduplicatePembayaranList(normalized);
  }, [students]);

  const schoolProfile = useMemo(() => {
    const savedProfile = (db.getSingle<any>('profil_sekolah') || {}) as any;
    const st = (settings || {}) as any;
    const name = savedProfile.schoolName || st.namaSekolah || st.schoolName || 'ROMBEL TAMBORA';
    const address = savedProfile.schoolAddress || st.schoolAddress || st.alamat || st.address || '';
    const phone = savedProfile.schoolPhone || st.schoolPhone || st.telepon || st.phone || '';
    const email = savedProfile.schoolEmail || st.schoolEmail || st.email || '';
    const npsn = savedProfile.npsn || st.npsn || st.schoolNpsn || '';
    const city = savedProfile.city || st.city || st.kota || '';
    const bendahara = savedProfile.bendaharaName || st.bendaharaName || 'Bendahara Sekolah';
    return { name, address, phone, email, npsn, city, bendahara };
  }, [settings]);

  const invoice = useMemo(() => {
    if (invoiceData) {
      const candidate = invoiceData.raw && invoiceData.raw.namaSiswa ? invoiceData.raw : invoiceData;
      if (candidate.invoiceId && candidate.total !== undefined && candidate.namaSiswa && !String(candidate.namaSiswa).startsWith('Siswa (')) {
        return candidate as KeuanganInvoice;
      }
      const norm = normalizePembayaranRow(candidate, 0, students);
      if (norm.namaSiswa && !String(norm.namaSiswa).startsWith('Siswa (')) {
        return norm;
      }
    }
    const lookupKey = invoiceId || invoiceData?.invoiceId || invoiceData?.pembayaranId || invoiceData?.id;
    if (lookupKey) {
      const cleanTarget = String(lookupKey).trim().toLowerCase();
      const alphaTarget = cleanTarget.replace(/[^a-z0-9]/g, '');

      const found = allInvoices.find(i => {
        const invId = String(i.invoiceId || i.id || (i as any).pembayaranId || (i as any).PembayaranID || (i as any).noKwitansi || '').trim().toLowerCase();
        const invAlpha = invId.replace(/[^a-z0-9]/g, '');
        return invId === cleanTarget || invAlpha === alphaTarget || (invAlpha.length >= 6 && alphaTarget.includes(invAlpha)) || (alphaTarget.length >= 6 && invAlpha.includes(alphaTarget));
      });

      if (found) return found;
    }

    if (invoiceData) {
      return normalizePembayaranRow(invoiceData.raw || invoiceData, 0, students);
    }

    // Fallback: check any payments in memory
    if (!invoiceId) return null;
    const cleanTarget = String(invoiceId).trim().toLowerCase();
    const rawAll = [
      ...((db.get('keuangan_pembayaran') as any[]) || []),
      ...((db.get('PEMBAYARAN') as any[]) || []),
      ...((db.get('keuangan_invoices') as any[]) || []),
      ...((db.get('INVOICE') as any[]) || [])
    ];
    for (let idx = 0; idx < rawAll.length; idx++) {
      const r = rawAll[idx];
      const rId = String(r.id || r.PembayaranID || r.pembayaranId || r.InvoiceID || r.invoiceId || r.noKwitansi || '').toLowerCase();
      if (rId && (rId === cleanTarget || rId.includes(cleanTarget) || cleanTarget.includes(rId))) {
        return normalizePembayaranRow(r, idx, students);
      }
    }

    return null;
  }, [allInvoices, invoiceId, invoiceData, students]);

  const handlePrint = () => {
    triggerPrint();
  };

  const fmtRp = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

  if (!invoice) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-6 text-center max-w-sm w-full space-y-4">
          <p className="text-sm font-bold text-slate-800">Invoice tidak ditemukan</p>
          <button onClick={onClose} className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer">
            Tutup
          </button>
        </div>
      </div>
    );
  }

  const terbilangText = terbilangRupiah(invoice.total);
  const contactLine = [
    schoolProfile.address,
    schoolProfile.phone ? `Telp: ${schoolProfile.phone}` : '',
  ].filter(Boolean).join(' • ');
  const metaLine = [
    schoolProfile.npsn ? `NPSN: ${schoolProfile.npsn}` : '',
    schoolProfile.email ? `Email: ${schoolProfile.email}` : '',
  ].filter(Boolean).join(' • ');
  const dateLocationLine = [schoolProfile.city, invoice.tglBayar || '-'].filter(Boolean).join(', ');
  const displayStudentName = invoice.namaSiswa || '-';

  // Komponen Tunggal Kwitansi Resmi
  const SingleKwitansi = ({ rangkapLabel }: { rangkapLabel?: string }) => (
    <div className="receipt-box border border-slate-300 rounded-xl p-3.5 sm:p-5 bg-white text-slate-900 space-y-3 print:rounded-none print:border print:border-black print:p-4 text-xs">
      {/* Header & Kop Resmi */}
      <div className="border-b-2 border-slate-900 pb-2.5">
        <div className="flex flex-col sm:flex-row justify-between items-start gap-2 sm:gap-4">
          <div className="space-y-0.5 min-w-0">
            <h1 className="text-sm sm:text-base font-black uppercase tracking-tight text-slate-950">
              {schoolProfile.name}
            </h1>
            {contactLine && (
              <p className="text-[11px] text-slate-600 font-medium break-words">
                {contactLine}
              </p>
            )}
            {metaLine && (
              <p className="text-[10px] text-slate-500 font-mono break-all">
                {metaLine}
              </p>
            )}
          </div>
          <div className="sm:text-right shrink-0">
            <div className="inline-block border-2 border-emerald-700 bg-emerald-50 text-emerald-800 font-black px-2 py-0.5 rounded text-[10px] uppercase tracking-wider print:border-black print:bg-white print:text-black">
              KWITANSI SAH
            </div>
            {rangkapLabel && (
              <div className="text-[9px] font-bold text-slate-500 uppercase tracking-wider mt-0.5 block print:text-black">
                {rangkapLabel}
              </div>
            )}
            <div className="text-[11px] font-mono font-bold text-slate-600 mt-1">
              No: <span className="text-slate-950 font-black">{invoice.invoiceId}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Identitas Siswa & Transaksi */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 bg-slate-50 p-2.5 sm:p-3 rounded-xl border border-slate-200 text-xs print:bg-transparent print:border print:border-black">
        <div className="space-y-1">
          <div className="flex gap-1.5">
            <span className="w-24 shrink-0 text-slate-500 font-medium">Telah Terima Dari</span>
            <span className="text-slate-900 font-bold break-words">: {displayStudentName}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="w-24 shrink-0 text-slate-500 font-medium">Kelas / Rombel</span>
            <span className="text-slate-800 font-semibold">: {invoice.namaKelas || '-'}</span>
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex gap-1.5">
            <span className="w-24 shrink-0 text-slate-500 font-medium">Tanggal Bayar</span>
            <span className="text-slate-900 font-bold font-mono">: {invoice.tglBayar || '-'}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="w-24 shrink-0 text-slate-500 font-medium">Metode Bayar</span>
            <span className="text-emerald-700 font-black uppercase">: {invoice.metode || '-'}</span>
          </div>
        </div>
      </div>

      {/* Terbilang */}
      <div className="p-2.5 bg-slate-100/70 border border-slate-200 rounded-lg text-[11px] sm:text-xs italic font-serif text-slate-800 print:bg-transparent print:border print:border-black">
        <span className="font-sans font-bold not-italic text-slate-600 mr-2">Uang Sejumlah:</span>
        &ldquo;{terbilangText}&rdquo;
      </div>

      {/* Tabel Rincian Pos Pembayaran */}
      <div className="overflow-x-auto">
        <table className="w-full text-[11px] sm:text-xs border-collapse border border-slate-300 print:border-black">
          <thead>
            <tr className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] print:bg-transparent print:border-b print:border-black">
              <th className="py-1.5 px-2 border border-slate-300 print:border-black text-center w-8">No</th>
              <th className="py-1.5 px-2 border border-slate-300 print:border-black text-left">Rincian Pos Biaya / Keterangan</th>
              <th className="py-1.5 px-2 border border-slate-300 print:border-black text-center w-20 sm:w-24">Periode</th>
              <th className="py-1.5 px-2 border border-slate-300 print:border-black text-right w-28 sm:w-32">Nominal (Rp)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 print:divide-black">
            {invoice.items && invoice.items.length > 0 ? (
              invoice.items.map((it, idx) => (
                <tr key={idx}>
                  <td className="py-1.5 px-2 text-center border border-slate-300 print:border-black font-mono">{idx + 1}</td>
                  <td className="py-1.5 px-2 border border-slate-300 print:border-black font-semibold text-slate-900">{it.namaBiaya}</td>
                  <td className="py-1.5 px-2 text-center border border-slate-300 print:border-black font-mono text-slate-700">{it.periode || '-'}</td>
                  <td className="py-1.5 px-2 text-right border border-slate-300 print:border-black font-mono font-bold text-slate-900">{fmtRp(it.nominal)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="py-1.5 px-2 text-center border border-slate-300 print:border-black font-mono">1</td>
                <td className="py-1.5 px-2 border border-slate-300 print:border-black font-semibold text-slate-900">
                  {invoice.catatan || invoice.keterangan || 'Pembayaran Biaya Pendidikan'}
                </td>
                <td className="py-1.5 px-2 text-center border border-slate-300 print:border-black font-mono text-slate-700">
                  {invoice.tglBayar ? String(invoice.tglBayar).slice(0, 7) : '-'}
                </td>
                <td className="py-1.5 px-2 text-right border border-slate-300 print:border-black font-mono font-bold text-slate-900">{fmtRp(invoice.total)}</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="bg-slate-50 font-black print:bg-transparent">
              <td colSpan={3} className="py-1.5 px-2 text-right uppercase border border-slate-300 print:border-black text-slate-800">
                Total Penerimaan:
              </td>
              <td className="py-1.5 px-2 text-right border border-slate-300 print:border-black font-mono text-emerald-800 text-xs sm:text-sm print:text-black">
                {fmtRp(invoice.total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {invoice.catatan && (
        <div className="text-[11px] text-slate-600">
          <span className="font-bold text-slate-700">Catatan: </span>
          {invoice.catatan}
        </div>
      )}

      {/* Titimangsa & Tanda Tangan */}
      <div className="pt-1.5 grid grid-cols-2 gap-4 text-[11px] sm:text-xs text-center">
        <div className="space-y-6 sm:space-y-8">
          <p className="text-slate-600">Penyetor / Siswa / Wali Murid,</p>
          <div className="font-bold text-slate-950 border-b border-slate-400 inline-block px-3 pb-0.5">
            ( {displayStudentName} )
          </div>
        </div>

        <div className="space-y-6 sm:space-y-8">
          <p className="text-slate-600">
            {dateLocationLine}
            <br />
            <span className="font-medium text-[11px]">Bendahara / Kasir Sekolah,</span>
          </p>
          <div className="font-bold text-slate-950 border-b border-slate-400 inline-block px-3 pb-0.5">
            ( {invoice.createdBy || schoolProfile.bendahara} )
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 print:p-0 print:bg-white print:static print:overflow-visible"
    >
      {/* Dynamic Print CSS for A4 & F4 page geometry */}
      <style>{`
        @page {
          size: ${paperSize === 'F4' ? '215mm 330mm' : 'A4'} portrait;
          margin: 8mm;
        }
        @media print {
          body {
            background-color: white !important;
            color: black !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .no-print {
            display: none !important;
          }
          .print-area {
            width: 100% !important;
            max-width: none !important;
            max-height: none !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
            overflow: visible !important;
          }
        }
      `}</style>

      <div
        onClick={(e) => e.stopPropagation()}
        className="print-area bg-white w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl sm:rounded-3xl border border-slate-200 shadow-2xl overflow-hidden print:shadow-none print:border-none print:m-0 print:w-full print:max-w-none print:max-h-none animate-in fade-in zoom-in-95"
      >
        {/* Modal Controls Bar - Sticky & Hidden when Printing */}
        <div className="no-print shrink-0 bg-slate-900 text-white px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck size={17} className="text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <span className="text-xs font-black uppercase tracking-wider block truncate">Kwitansi Sah</span>
              <span className="text-[10px] text-slate-400 font-mono block truncate">
                {printLayout === 'half' ? 'Pratinjau (Cetak 2 Rangkap)' : 'Pratinjau (1 Lembar Penuh)'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Compact Paper Size & Layout Switcher */}
            <div className="hidden sm:flex items-center bg-slate-800 rounded-lg p-0.5 border border-slate-700 text-[10px]">
              <button
                type="button"
                onClick={() => setPaperSize('A4')}
                className={`px-2 py-1 rounded-md font-bold transition cursor-pointer ${paperSize === 'A4' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'}`}
              >
                A4
              </button>
              <button
                type="button"
                onClick={() => setPaperSize('F4')}
                className={`px-2 py-1 rounded-md font-bold transition cursor-pointer ${paperSize === 'F4' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'}`}
              >
                F4
              </button>
            </div>

            <div className="hidden sm:flex items-center bg-slate-800 rounded-lg p-0.5 border border-slate-700 text-[10px]">
              <button
                type="button"
                onClick={() => setPrintLayout('half')}
                className={`px-2 py-1 rounded-md font-bold transition cursor-pointer ${printLayout === 'half' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'}`}
              >
                2 Rangkap
              </button>
              <button
                type="button"
                onClick={() => setPrintLayout('full')}
                className={`px-2 py-1 rounded-md font-bold transition cursor-pointer ${printLayout === 'full' ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'}`}
              >
                1 Hal
              </button>
            </div>

            <button
              onClick={handlePrint}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black transition flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
            >
              <Printer size={14} />
              <span>Cetak</span>
            </button>

            <button
              onClick={onClose}
              className="px-2.5 py-1.5 bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white rounded-xl text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
              title="Tutup Kwitansi"
            >
              <X size={15} />
              <span className="hidden sm:inline">Tutup</span>
            </button>
          </div>
        </div>

        {/* Printable & Internally Scrollable Area */}
        <div id="printable-area" className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4 print:p-0 print:m-0 print:overflow-visible print:space-y-4">
          {printLayout === 'half' ? (
            <div className="space-y-4">
              <SingleKwitansi rangkapLabel="BUKTI PEMBAYARAN SAH KASIR" />

              {/* Lembar 2 hanya muncul saat dicetak agar tampilan layar tetap ringkas dan nyaman */}
              <div className="hidden print:block space-y-4">
                <div className="flex items-center justify-center gap-2 text-black font-mono text-[10px] py-1">
                  <Scissors size={14} className="rotate-180" />
                  <span className="tracking-widest">------------------ POTONG DI SINI ------------------</span>
                  <Scissors size={14} />
                </div>
                <SingleKwitansi rangkapLabel="LEMBAR 2: UNTUK ARSIP SEKOLAH / BENDAHARA" />
              </div>
            </div>
          ) : (
            <SingleKwitansi rangkapLabel="BUKTI PEMBAYARAN SAH KASIR" />
          )}
        </div>
      </div>
    </div>
  );
}
