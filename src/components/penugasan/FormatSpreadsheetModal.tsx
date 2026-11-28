import React, { useState } from 'react';
import { 
  X, FileSpreadsheet, Download, Copy, Check, Info, HelpCircle, 
  ExternalLink, Layers, Award, Sparkles, AlertCircle 
} from 'lucide-react';
import { SOAL_SPREADSHEET_COLUMNS_INFO } from '../../types/penugasanSoal';
import { downloadExcelTemplateSoal15Kolom } from '../../utils/penugasanScoring';

interface FormatSpreadsheetModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function FormatSpreadsheetModal({ isOpen, onClose }: FormatSpreadsheetModalProps) {
  const [copiedType, setCopiedType] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'kolom' | 'contoh' | 'aturan'>('kolom');

  if (!isOpen) return null;

  const handleCopyText = (text: string, type: string) => {
    navigator.clipboard.writeText(text);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2500);
  };

  const sampleCsvSnippet = `SOAL_ID,MAPEL_ID,TIPE,PERTANYAAN,GAMBAR_URL,OPSI_A,OPSI_B,OPSI_C,OPSI_D,OPSI_E,KUNCI,POIN,KD,KESULITAN,ACAK
BACA-001,BACA-A4-TG-1,PG,"Huruf vokal apa saja yang terdapat pada kata ""TAMBORA""?",,A dan O,B dan T,M dan R,T dan M,,A,10,Membaca Permulaan,Mudah,TRUE
BACA-002,BACA-A4-TG-1,PG_KOMPLEKS,"Pilihlah huruf-huruf konsonan berikut ini!",,B,A,C,E,D,"A,C,E",15,Mengenal Huruf,Sedang,TRUE
BACA-003,BACA-A4-TG-1,BS,"Tentukan Benar (B) atau Salah (S) pernyataan berikut!",,1. Huruf 'B' adalah konsonan,2. Huruf 'A' adalah konsonan,3. Kata 'BACA' terdiri dari 4 huruf,,,{"1":"B","2":"S","3":"B"},15,Pemahaman Huruf,Sedang,FALSE
BACA-004,BACA-A4-TG-1,JODOH,"Jodohkan huruf besar dengan huruf kecil yang sesuai!",,1. Huruf B,2. Huruf D,3. Huruf M,A. Huruf b,B. Huruf d,{"1":"A","2":"B","3":"C"},20,Mencocokkan Huruf,Sedang,FALSE
BACA-005,BACA-A4-TG-1,Esai,"Tuliskan 3 kata yang diawali dengan huruf 'B' beserta artinya secara singkat!",,,,,,"buku, bola, baju",20,Menulis Kata,Sedang,FALSE`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150">
        
        {/* HEADER */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 text-indigo-400 border border-indigo-400/30 flex items-center justify-center shadow-xs">
              <FileSpreadsheet size={20} />
            </div>
            <div>
              <h3 className="text-base font-black tracking-tight text-white flex items-center gap-2">
                <span>Standar Format Soal Google Spreadsheet (15 Kolom Resmi)</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">
                  Database Ujian V3.3
                </span>
              </h3>
              <p className="text-xs text-slate-300">
                Format baku dan seragam yang digunakan di Google Spreadsheet, Apps Script (Code.gs), dan Player Ujian AKM.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* SUBNAV TABS */}
        <div className="px-6 pt-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('kolom')}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                activeTab === 'kolom' 
                  ? 'border-indigo-600 text-indigo-600' 
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Daftar 15 Kolom & Aturan
            </button>
            <button
              onClick={() => setActiveTab('contoh')}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                activeTab === 'contoh' 
                  ? 'border-indigo-600 text-indigo-600' 
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Contoh Data CSV / Excel
            </button>
            <button
              onClick={() => setActiveTab('aturan')}
              className={`px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer ${
                activeTab === 'aturan' 
                  ? 'border-indigo-600 text-indigo-600' 
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Format Kunci Tiap Tipe Soal
            </button>
          </div>

          <button
            onClick={() => downloadExcelTemplateSoal15Kolom()}
            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition active:scale-95 cursor-pointer shrink-0"
          >
            <Download size={13} />
            <span>Unduh Template .xlsx</span>
          </button>
        </div>

        {/* CONTENT BODY */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-700 flex-1">
          
          {/* TAB 1: 15 COLUMNS DEFINITION */}
          {activeTab === 'kolom' && (
            <div className="space-y-4">
              <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-start gap-3">
                <Info size={16} className="text-indigo-600 mt-0.5 shrink-0" />
                <div className="space-y-1">
                  <span className="font-bold text-indigo-950">Struktur 15 Kolom Google Spreadsheet (Header Wajib Baris 1)</span>
                  <p className="text-[11px] text-indigo-900 leading-relaxed">
                    Sistem membaca kolom berdasarkan header atau posisi 1 s/d 15. Pastikan nama header persis sama seperti di bawah agar sinkronisasi Google Apps Script berjalan 100% mulus.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="p-2.5 pl-3 text-center w-12">No</th>
                      <th className="p-2.5">Nama Header Kolom</th>
                      <th className="p-2.5">Tipe Data</th>
                      <th className="p-2.5">Deskripsi & Ketentuan</th>
                      <th className="p-2.5">Contoh Nilai</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {SOAL_SPREADSHEET_COLUMNS_INFO.map((col) => (
                      <tr key={col.id} className="hover:bg-slate-50">
                        <td className="p-2.5 pl-3 text-center font-bold text-slate-400 font-mono">{col.no}</td>
                        <td className="p-2.5 font-mono font-bold text-indigo-600">{col.id}</td>
                        <td className="p-2.5 text-slate-500 font-mono text-[11px]">{col.type}</td>
                        <td className="p-2.5 text-slate-700 leading-relaxed">{col.desc}</td>
                        <td className="p-2.5 font-mono text-[11px] text-slate-900 bg-slate-50/70">{col.example}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: CONTOH DATA CSV */}
          {activeTab === 'contoh' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-slate-900 text-sm">Contoh Cuplikan CSV Database Soal (Database Ujian V3.3)</h4>
                  <p className="text-slate-500 text-[11px]">Bisa disalin dan langsung di-paste ke Google Sheets atau Notepad</p>
                </div>
                <button
                  onClick={() => handleCopyText(sampleCsvSnippet, 'csv')}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                >
                  {copiedType === 'csv' ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  <span>{copiedType === 'csv' ? 'Tersalin!' : 'Salin CSV'}</span>
                </button>
              </div>

              <div className="p-4 bg-slate-900 text-slate-200 rounded-2xl font-mono text-[11px] overflow-x-auto leading-relaxed border border-slate-800 max-h-72">
                <pre>{sampleCsvSnippet}</pre>
              </div>

              <div className="pt-2 flex items-center justify-between text-xs text-slate-500">
                <span>Tip: Anda juga dapat menggunakan tombol "Unduh Template .xlsx" di pojok kanan atas untuk file Excel rapi siap pakai.</span>
              </div>
            </div>
          )}

          {/* TAB 3: ATURAN KUNCI JAWABAN */}
          {activeTab === 'aturan' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* 1. PG */}
                <div className="p-3.5 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-1.5">
                  <span className="font-bold text-sky-900 flex items-center gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-sky-600 text-white font-mono text-[10px]">PG</span>
                    Pilihan Ganda Biasa
                  </span>
                  <p className="text-[11px] text-sky-800">
                    Siswa memilih 1 opsi jawaban yang benar.
                  </p>
                  <div className="p-2 bg-white rounded-xl border border-sky-200 text-slate-800 font-mono text-[11px]">
                    <strong>Format Kunci:</strong> <code>A</code> atau <code>B</code> atau <code>C</code> atau <code>D</code> atau <code>E</code>
                  </div>
                  <p className="text-[10px] text-slate-500 italic">Poin penuh jika benar, 0 jika salah.</p>
                </div>

                {/* 2. PG_KOMPLEKS */}
                <div className="p-3.5 rounded-2xl bg-purple-50/70 border border-purple-200 space-y-1.5">
                  <span className="font-bold text-purple-900 flex items-center gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-purple-600 text-white font-mono text-[10px]">PG_KOMPLEKS</span>
                    Pilihan Ganda Kompleks
                  </span>
                  <p className="text-[11px] text-purple-800">
                    Siswa mencentang beberapa jawaban yang benar (multi-select).
                  </p>
                  <div className="p-2 bg-white rounded-xl border border-purple-200 text-slate-800 font-mono text-[11px]">
                    <strong>Format Kunci:</strong> <code>A,C,D</code> (pisahkan dengan koma)
                  </div>
                  <p className="text-[10px] text-slate-500 italic">Partial credit pintar: Nilai proporsional berdasarkan jawaban benar dikurangi penalti salah centang.</p>
                </div>

                {/* 3. BS */}
                <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
                  <span className="font-bold text-amber-900 flex items-center gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-amber-600 text-white font-mono text-[10px]">BS</span>
                    Benar / Salah AKM
                  </span>
                  <p className="text-[11px] text-amber-800">
                    Siswa menentukan Benar (B) atau Salah (S) untuk setiap pernyataan pada kolom OPSI.
                  </p>
                  <div className="p-2 bg-white rounded-xl border border-amber-200 text-slate-800 font-mono text-[11px]">
                    <strong>Format Kunci JSON:</strong> <code>&#123;"1":"B","2":"S","3":"B"&#125;</code>
                  </div>
                  <p className="text-[10px] text-slate-500 italic">Setiap butir dihitung bobotnya secara proporsional.</p>
                </div>

                {/* 4. JODOH */}
                <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200 space-y-1.5">
                  <span className="font-bold text-rose-900 flex items-center gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-mono text-[10px]">JODOH</span>
                    Menjodohkan / Matching
                  </span>
                  <p className="text-[11px] text-rose-800">
                    Siswa memasangkan premis di sisi kiri (1, 2, 3) dengan jawaban di sisi kanan (A, B, C).
                  </p>
                  <div className="p-2 bg-white rounded-xl border border-rose-200 text-slate-800 font-mono text-[11px]">
                    <strong>Format Kunci JSON:</strong> <code>&#123;"1":"A","2":"B","3":"C"&#125;</code>
                  </div>
                  <p className="text-[10px] text-slate-500 italic">Poin dihitung per pasangan yang cocok secara interaktif.</p>
                </div>

                {/* 5. Esai */}
                <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1.5 md:col-span-2">
                  <span className="font-bold text-emerald-900 flex items-center gap-1.5 text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono text-[10px]">Esai</span>
                    Uraian & Isian Singkat
                  </span>
                  <p className="text-[11px] text-emerald-800">
                    Siswa mengetik jawaban bebas pada lembar esai. Dilengkapi kunci rubrik acuan dan auto-save draft.
                  </p>
                  <div className="p-2 bg-white rounded-xl border border-emerald-200 text-slate-800 font-mono text-[11px]">
                    <strong>Format Kunci:</strong> Teks acuan jawaban guru atau kata kunci pembanding (misal: <code>buku, pensil, tas</code>)
                  </div>
                  <p className="text-[10px] text-slate-500 italic">Dapat dinilai otomatis dengan kemiripan kata kunci atau dinilai manual oleh guru.</p>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* FOOTER */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-[11px] text-slate-500">
            Kompatibel dengan Google Sheets, Apps Script <code>Code.gs</code>, dan Excel .xlsx
          </span>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Tutup Panduan
          </button>
        </div>

      </div>
    </div>
  );
}
