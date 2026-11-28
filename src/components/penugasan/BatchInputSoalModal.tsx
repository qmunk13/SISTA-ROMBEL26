import React, { useState } from 'react';
import { 
  X, FileCode, CheckCircle2, AlertTriangle, Sparkles, Download, 
  HelpCircle, Copy, Layers, Save 
} from 'lucide-react';
import { PenugasanSoalItem } from '../../types/penugasanSoal';
import { parseBatchInputText } from '../../utils/penugasanScoring';

interface BatchInputSoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onQuestionsSaved: (newQuestions: PenugasanSoalItem[]) => void;
  targetMapelId?: string;
}

export default function BatchInputSoalModal({
  isOpen,
  onClose,
  onQuestionsSaved,
  targetMapelId = ''
}: BatchInputSoalModalProps) {
  const [inputText, setInputText] = useState<string>('');
  const [mapelId, setMapelId] = useState<string>(targetMapelId);

  if (!isOpen) return null;

  const sampleBatchLines = `PG | Ibu kota negara Indonesia yang baru bernama... | Jakarta | Nusantara | Surabaya | Bandung | Medan | B | 10
PG_KOMPLEKS | Manakah yang termasuk huruf vokal dalam alfabet bahasa Indonesia? | A | B | I | K | U | A,C,E | 15
BS | Perhatikan pernyataan berikut! | 1. Matahari terbit dari sebelah barat | 2. Air mendidih pada suhu 100 derajat Celsius | 3. Indonesia merdeka pada tahun 1945 | | | {"1":"S","2":"B","3":"B"} | 15
JODOH | Pasangkan nama kota dengan provinsinya! | 1. Surabaya | 2. Bandung | 3. Semarang | A. Jawa Timur | B. Jawa Barat | {"1":"A","2":"B","3":"C"} | 20
Esai | Jelaskan secara singkat mengapa kita harus menjaga kebersihan lingkungan sekolah! | | | | | | lingkungan sehat, bebas penyakit, nyaman belajar | 20`;

  const handleFillSample = () => {
    setInputText(sampleBatchLines);
  };

  const parsedPreview: PenugasanSoalItem[] = React.useMemo(() => {
    if (!inputText.trim()) return [];
    const res = parseBatchInputText(inputText, mapelId);
    return Array.isArray(res) ? res : (res?.results || []);
  }, [inputText, mapelId]);

  const handleCommit = () => {
    if (parsedPreview.length === 0) {
      alert('Belum ada baris soal yang valid terdeteksi. Silakan periksa format teks Anda.');
      return;
    }
    onQuestionsSaved(parsedPreview);
    setInputText('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/75 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150">
        
        {/* HEADER */}
        <div className="px-6 py-4 bg-gradient-to-r from-amber-950 via-slate-900 to-amber-950 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-400/30 flex items-center justify-center shadow-xs">
              <FileCode size={20} />
            </div>
            <div>
              <h3 className="text-base font-black tracking-tight text-white flex items-center gap-2">
                <span>Input Soal Batch Sekaligus (Code.gs Mode)</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/30 text-amber-200 border border-amber-400/30">
                  Separator Baris & Pipa (|)
                </span>
              </h3>
              <p className="text-xs text-slate-300">
                Tempelkan puluhan butir soal sekaligus. Sistem otomatis mendeteksi kolom tipe, pertanyaan, opsi, kunci, dan poin.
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

        {/* BODY */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs text-slate-700 flex-1">
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 bg-amber-50/80 border border-amber-200 rounded-2xl">
            <div className="space-y-0.5">
              <span className="font-bold text-amber-950 block">Aturan Penulisan Baris (Dipisahkan Karakter Pipa "|")</span>
              <p className="text-[11px] text-amber-900 font-mono">
                TIPE | PERTANYAAN | OPSI A | OPSI B | OPSI C | OPSI D | OPSI E | KUNCI | POIN
              </p>
            </div>
            <button
              onClick={handleFillSample}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 transition active:scale-95 cursor-pointer shrink-0"
            >
              <Sparkles size={13} />
              <span>Muat Contoh 5 Tipe</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="font-bold text-slate-700 block">
              Kode Modul / Mapel ID:
            </label>
            <input
              type="text"
              value={mapelId}
              onChange={(e) => setMapelId(e.target.value)}
              placeholder="Contoh: BACA-A4-TG-1"
              className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-bold text-slate-700">
                Tempel Teks Soal Di Sini (1 Baris = 1 Butir Soal):
              </label>
              <span className="text-[11px] font-bold text-slate-500">
                Terdeteksi: <strong className="text-amber-700 font-black">{parsedPreview.length} Butir Soal Valid</strong>
              </span>
            </div>
            <textarea
              rows={9}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`PG | Apa nama ibukota Indonesia? | Jakarta | Bandung | Surabaya | Medan | Bali | A | 10\nPG_KOMPLEKS | Pilih bilangan genap | 2 | 3 | 4 | 5 | 6 | A,C,E | 15`}
              className="w-full p-3.5 bg-slate-900 text-slate-100 font-mono text-xs rounded-2xl border border-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30 leading-relaxed"
            />
          </div>

          {/* PREVIEW DETECTED QUESTIONS */}
          {parsedPreview.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <span className="font-bold text-slate-800 text-xs block">
                Hasil Parsing Preview ({parsedPreview.length} Butir Soal):
              </span>
              <div className="max-h-48 overflow-y-auto rounded-2xl border border-slate-200 divide-y divide-slate-100 bg-white">
                {parsedPreview.map((q, idx) => (
                  <div key={idx} className="p-2.5 text-xs flex items-start justify-between gap-3 hover:bg-slate-50">
                    <div className="flex items-start gap-2">
                      <span className="px-1.5 py-0.5 rounded font-mono font-bold text-[10px] bg-slate-100 text-slate-600">
                        #{idx + 1}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                        q.TIPE === 'PG' ? 'bg-sky-100 text-sky-800' :
                        q.TIPE === 'PG_KOMPLEKS' ? 'bg-purple-100 text-purple-800' :
                        q.TIPE === 'BS' ? 'bg-amber-100 text-amber-800' :
                        q.TIPE === 'JODOH' ? 'bg-rose-100 text-rose-800' :
                        'bg-emerald-100 text-emerald-800'
                      }`}>
                        {q.TIPE}
                      </span>
                      <span className="font-semibold text-slate-800 line-clamp-1">{q.PERTANYAAN}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                        Kunci: {q.KUNCI}
                      </span>
                      <span className="font-bold text-emerald-700 font-mono">
                        {q.POIN} Poin
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>

        {/* FOOTER */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={parsedPreview.length === 0}
            onClick={handleCommit}
            className="px-5 py-2 bg-amber-600 hover:bg-amber-500 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl text-xs font-black shadow-xs transition active:scale-95 flex items-center gap-1.5 cursor-pointer"
          >
            <Save size={14} />
            <span>Simpan {parsedPreview.length} Soal ke Master Database</span>
          </button>
        </div>

      </div>
    </div>
  );
}
