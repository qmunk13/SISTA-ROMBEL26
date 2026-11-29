import React, { useState, useMemo, useEffect } from 'react';
import { triggerPrint } from '../../lib/utils';
import { 
  CheckCircle2, Search, X, Award, Eye, Printer, 
  Download, FileText, BarChart3, TrendingUp, 
  HelpCircle, Check, AlertCircle, ArrowUpDown,
  CloudDownload, RefreshCw, Wrench
} from 'lucide-react';
import { db } from '../../data/db';
import { useStore } from '../../store';
import { getAllClasses, formatClassLabel, matchClass, matchStatusActive, STANDARD_CLASSES } from '../../lib/utils';
import { pullSpecificSheetFromGas } from '../../utils/gasSync';
import Swal from 'sweetalert2';

interface StudentExamResult {
  id: string;
  examId: string;
  mapel: string;
  rank: number;
  nisn: string;
  name: string;
  class: string;
  benar: number;
  salah: number;
  totalSoal: number;
  nilai: number;
  status: 'Tuntas' | 'Remedial';
  waktuSelesai: string;
  skorEsai?: number | null;
  statusPenilaianEsai?: string;
  alasanNilaiAi?: string;
  jawabanDetail?: Array<{
    no: number;
    jawabanSiswa: string;
    kunci: string;
    isCorrect: boolean;
  }>;
}

// Helper mendeteksi apakah suatu baris data adalah hasil penugasan (BUKAN ujian CBT peserta)
function isAssignmentResult(r: any): boolean {
  if (!r) return false;
  if (r.isTugas === true || r.isPenugasan === true || r.type === 'PENUGASAN') return true;
  const examId = String(r.examId || r.UjianID || r.idUjian || r.id || '');
  const idHasil = String(r.id || r.HasilUjianID || r.idHasil || '');
  const examName = String(r.examName || r.NamaUjian || r.namaUjian || r.mapel || '').toLowerCase();
  
  if (examId.startsWith('TGS') || examId.startsWith('PST') || examId.includes('TUGAS')) return true;
  if (idHasil.includes('TGS') || idHasil.includes('PST') || idHasil.includes('SUB-')) return true;
  if (examName.startsWith('tugas ') || examName.includes('tugas kbm') || examName.includes('penugasan')) return true;
  return false;
}

function extractQuestionCount(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
  const str = String(val || '').trim();
  if (!str) return 0;
  const m = str.match(/\d+/);
  return m ? parseInt(m[0], 10) || 0 : 0;
}

// Helper to normalize and sanitize exam results from DB
function normalizeStudentResults(rawList: any[], ujianList: any[] = []): StudentExamResult[] {
  if (!Array.isArray(rawList)) return [];
  const ujianById = new Map<string, any>();
  ujianList.forEach((u: any) => {
    const id = String(u?.id || u?.UjianID || '').trim().toLowerCase();
    if (id) ujianById.set(id, u);
  });

  // Khusus Hasil Ujian Peserta: KELUARKAN seluruh hasil penugasan & dummy simulasi agar tidak tercampur!
  const examOnly = rawList.filter(r => 
    !isAssignmentResult(r) && 
    !r.isSimulation && 
    !String(r.id || r.HasilUjianID || '').startsWith('SIM-') &&
    !String(r.examId || r.UjianID || '').startsWith('SIM-')
  );

  const normalizedAll: StudentExamResult[] = examOnly.map((r: any, idx: number) => {
    const rawNilai = Number(r.nilai ?? r.Nilai ?? r.nilaiAkhir ?? r.score ?? 0);
    const nilai = Number.isFinite(rawNilai) ? rawNilai : 0;
    const rawBenar = Number(r.benar ?? r.Benar ?? 0);
    const benar = Number.isFinite(rawBenar) ? rawBenar : 0;
    const rawSalah = Number(r.salah ?? r.Salah ?? 0);
    const salah = Number.isFinite(rawSalah) ? rawSalah : 0;

    let jawabanDetail = r.jawabanDetail;
    if (!Array.isArray(jawabanDetail) && r.JawabanDetailJSON) {
      try {
        jawabanDetail = JSON.parse(r.JawabanDetailJSON);
      } catch {
        jawabanDetail = undefined;
      }
    }

    const examId = String(r.UjianID || r.idUjian || r.ujianId || r.examId || r.idJadwal || '').trim();
    const matchedUjian = examId ? ujianById.get(examId.toLowerCase()) : undefined;

    const rawTotal =
      extractQuestionCount(r.totalSoal ?? r.TotalSoal) ||
      (benar + salah > 0 ? benar + salah : 0) ||
      (Array.isArray(jawabanDetail) && jawabanDetail.length > 0 ? jawabanDetail.length : 0) ||
      extractQuestionCount(matchedUjian?.jumlahSoal ?? matchedUjian?.JumlahSoal ?? matchedUjian?.soal);
    const totalSoal = rawTotal > 0 ? rawTotal : 0;

    const id = String(r.id || r.HasilUjianID || `RES-${idx + 1}`);
    const name = String(r.name || r.NamaSiswa || r.studentName || r.nama || `Siswa ${idx + 1}`);
    const nisn = String(r.nisn || r.NISN || '-').replace(/^'+/, '');
    const cls = String(r.class || r.kelas || r.Kelas || matchedUjian?.kelas || matchedUjian?.Kelas || '-');
    const mapel = String(r.mapel || r.Mapel || matchedUjian?.mapel || matchedUjian?.Mapel || r.NamaUjian || r.namaUjian || '-').trim();

    const rawStatusUpper = String(r.status || r.Status || r.StatusTuntas || '').trim().toUpperCase();
    let status: 'Tuntas' | 'Remedial';
    if (rawStatusUpper === 'REMEDIAL' || rawStatusUpper === 'BELUM TUNTAS' || rawStatusUpper === 'TIDAK LULUS') {
      status = 'Remedial';
    } else if (rawStatusUpper === 'TUNTAS' || rawStatusUpper === 'LULUS') {
      status = 'Tuntas';
    } else {
      status = nilai >= 75 ? 'Tuntas' : 'Remedial';
    }

    const waktuSelesai = String(r.waktuSelesai || r.WaktuSelesai || r.submittedAt || r.createdAt || '-');

    return {
      id,
      examId,
      mapel,
      rank: idx + 1,
      nisn,
      name,
      class: cls,
      benar,
      salah,
      totalSoal,
      nilai,
      status,
      waktuSelesai,
      skorEsai: r.skorEsai ?? r.SkorEsai ?? null,
      statusPenilaianEsai: r.statusPenilaianEsai || r.StatusPenilaianEsai || '',
      alasanNilaiAi: r.alasanNilaiAi || r.AlasanNilaiAi || '',
      jawabanDetail
    };
  });

  // Deduplikasi per (examId / mapel) + (nisn / name) agar baris ganda dari Sheet tidak menumpuk
  const dedupedMap = new Map<string, StudentExamResult>();
  normalizedAll.forEach((item) => {
    const examKey = (item.examId && item.examId !== '-') ? item.examId.toLowerCase() : `mapel:${item.mapel.toLowerCase()}`;
    const studentKey = (item.nisn && item.nisn !== '-') ? item.nisn.toLowerCase() : item.name.toLowerCase();
    const key = `${examKey}::${studentKey}`;
    const prev = dedupedMap.get(key);
    if (!prev) {
      dedupedMap.set(key, item);
      return;
    }
    const prevRich = (prev.examId && prev.examId !== '-' ? 2 : 0) + (Array.isArray(prev.jawabanDetail) && prev.jawabanDetail.length > 0 ? 1 : 0);
    const currRich = (item.examId && item.examId !== '-' ? 2 : 0) + (Array.isArray(item.jawabanDetail) && item.jawabanDetail.length > 0 ? 1 : 0);
    const prevTime = Date.parse(prev.waktuSelesai) || 0;
    const currTime = Date.parse(item.waktuSelesai) || 0;
    if (currRich > prevRich || (currRich === prevRich && currTime >= prevTime)) {
      dedupedMap.set(key, {
        ...prev,
        ...item,
        jawabanDetail: (Array.isArray(item.jawabanDetail) && item.jawabanDetail.length > 0) ? item.jawabanDetail : prev.jawabanDetail
      });
    }
  });

  const sorted = Array.from(dedupedMap.values()).sort((a, b) => b.nilai - a.nilai);
  return sorted.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

export default function HasilUjianTab() {
  const { settings, students } = useStore();
  const rawUjian = db.get('ujian_cbt');
  const ujianList = useMemo(() => {
    return (Array.isArray(rawUjian) ? rawUjian : []).filter((u: any) => {
      const t = String(u.Tanggal || u.tgl || u.tanggal || u.tglDisplay || '');
      return !t.includes('10-01') && !t.includes('01 Okt') && !t.includes('2026-10-01');
    });
  }, [rawUjian]);

  const [isPullingResults, setIsPullingResults] = useState(false);
  const [isRepairingSheet, setIsRepairingSheet] = useState(false);

  const activeStudents = useMemo(() => {
    return (students || []).filter(s => matchStatusActive(s?.status));
  }, [students]);

  const inactiveStudentNisns = useMemo(() => {
    return new Set((students || []).filter(s => !matchStatusActive(s?.status)).map(s => String(s.nisn || s.nis || s.id || '').trim().toLowerCase()));
  }, [students]);

  const availableClasses = useMemo(() => {
    const examClasses = ujianList.map((u: any) => String(u.kelas || u.Kelas || '').trim()).filter(Boolean);
    return Array.from(new Set([...getAllClasses(activeStudents), ...examClasses, ...STANDARD_CLASSES])).filter(Boolean).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [activeStudents, ujianList]);

  // Default semua filter = '' ("Semua / Tanpa Filter")
  const [selectedSession, setSelectedSession] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterMapel, setFilterMapel] = useState('');

  // Modals
  const [viewLembarModal, setViewLembarModal] = useState<StudentExamResult | null>(null);
  const [overrideNilaiInput, setOverrideNilaiInput] = useState<string>('');
  const [printBeritaAcara, setPrintBeritaAcara] = useState(false);

  // Results loaded from DB (no dummy data fallback)
  const [resultsList, setResultsList] = useState<StudentExamResult[]>(() => {
    const fromDb = db.get('cbt_exam_results');
    return normalizeStudentResults(Array.isArray(fromDb) ? fromDb : [], ujianList);
  });

  // Bersihkan data penugasan dari cbt_exam_results agar tidak tersimpan/tercampur di hasil ujian peserta
  useEffect(() => {
    const current = db.get('cbt_exam_results');
    if (Array.isArray(current)) {
      const pureExams = current.filter(r => !isAssignmentResult(r));
      if (pureExams.length !== current.length) {
        db.set('cbt_exam_results', pureExams);
        db.set('cbt_results', pureExams);
        setResultsList(normalizeStudentResults(pureExams, ujianList));
      }
    }
  }, [ujianList]);

  // Listen to erp-db-updated for real-time sheet sync
  useEffect(() => {
    const handleDbUpdate = (e: any) => {
      if (!e?.detail?.key || e.detail.key === 'cbt_exam_results' || e.detail.key === 'cbt_results' || e.detail.key === 'hasil_ujian' || e.detail.key === 'ujian_cbt') {
        const fromDb = db.get('cbt_exam_results');
        const pure = (Array.isArray(fromDb) ? fromDb : []).filter(r => !isAssignmentResult(r));
        setResultsList(normalizeStudentResults(pure, ujianList));
      }
    };
    window.addEventListener('erp-db-updated', handleDbUpdate);
    window.addEventListener('storage', handleDbUpdate);
    return () => {
      window.removeEventListener('erp-db-updated', handleDbUpdate);
      window.removeEventListener('storage', handleDbUpdate);
    };
  }, [ujianList]);

  // Tarik Hasil Ujian Murni Langsung dari Google Spreadsheet (Sheet HASIL_UJIAN)
  const handlePullResultsFromSheets = async (silent: boolean = false) => {
    setIsPullingResults(true);
    try {
      let examData: any[] = [];
      // 1. Coba tarik via API backend langsung (/api/sheet-data/HASIL_UJIAN?refresh=true)
      try {
        const fetchRes = await fetch('/api/sheet-data/HASIL_UJIAN?refresh=true');
        if (fetchRes.ok) {
          const json = await fetchRes.json();
          if (json?.data && Array.isArray(json.data) && json.data.length > 0) {
            examData = json.data;
          }
        }
      } catch (eDirect) {
        console.warn('Direct sheet-data HASIL_UJIAN fetch failed, trying GAS:', eDirect);
      }

      // 2. Jika belum dapat, coba tarik via GAS sync
      if (examData.length === 0) {
        const res = await pullSpecificSheetFromGas('HASIL_UJIAN');
        if (res.success && Array.isArray(res.data) && res.data.length > 0) {
          examData = res.data;
        }
      }

      if (examData.length > 0) {
        const pureExams = examData.filter(r => !isAssignmentResult(r));
        db.set('cbt_exam_results', pureExams, { skipPush: true });
        db.set('cbt_results', pureExams, { skipPush: true });
        db.set('hasil_ujian', pureExams, { skipPush: true });
        setResultsList(normalizeStudentResults(pureExams, ujianList));

        window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_results', skipPush: true } }));

        if (!silent) {
          await Swal.fire({
            title: 'Sinkronisasi Berhasil!',
            text: `Berhasil menarik ${pureExams.length} data nilai hasil ujian siswa dari Sheet HASIL_UJIAN.`,
            icon: 'success',
            confirmButtonColor: '#059669'
          });
        }
      } else if (!silent) {
        await Swal.fire({
          title: 'Sheet HASIL_UJIAN Kosong',
          text: 'Belum ada data nilai ujian di Google Spreadsheet atau lembar masih kosong.',
          icon: 'info',
          confirmButtonColor: '#059669'
        });
      }
    } catch (err: any) {
      console.error('Error pulling HASIL_UJIAN:', err);
      if (!silent) {
        Swal.fire({
          title: 'Gagal Menarik Data',
          text: err?.message || 'Terjadi kesalahan saat menghubungi Google Spreadsheet.',
          icon: 'error',
          confirmButtonColor: '#059669'
        });
      }
    } finally {
      setIsPullingResults(false);
    }
  };

  // Rapikan & deduplikasi Sheet HASIL_UJIAN langsung di Google Spreadsheet
  const handleRepairHasilSheet = async () => {
    const confirmRes = await Swal.fire({
      title: 'Rapikan Sheet HASIL_UJIAN?',
      text: 'Sistem akan membersihkan baris duplikat/non-CBT, menyamakan 23 kolom kanonik, dan menghitung ulang ranking per ujian pada Sheet HASIL_UJIAN.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Rapikan Sekarang',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#059669'
    });
    if (!confirmRes.isConfirmed) return;

    setIsRepairingSheet(true);
    try {
      const currentLocal = db.get('cbt_exam_results');
      const res = await fetch('/api/cbt/repair-hasil-ujian', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spreadsheetId: settings?.spreadsheetId,
          scriptUrl: settings?.scriptUrl,
          fallbackRows: Array.isArray(currentLocal) ? currentLocal : []
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Gagal merapikan Sheet HASIL_UJIAN');
      }
      const cleaned = Array.isArray(json.data) ? json.data : [];
      db.set('cbt_exam_results', cleaned, { skipPush: true });
      db.set('cbt_results', cleaned, { skipPush: true });
      db.set('hasil_ujian', cleaned, { skipPush: true });
      setResultsList(normalizeStudentResults(cleaned, ujianList));
      window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_results', skipPush: true } }));

      await Swal.fire({
        title: 'Sheet HASIL_UJIAN Dirapikan!',
        text: json.message || `Data dirapikan menjadi ${cleaned.length} baris kanonik.`,
        icon: 'success',
        confirmButtonColor: '#059669'
      });
    } catch (err: any) {
      await Swal.fire({
        title: 'Gagal Merapikan Sheet',
        text: err?.message || 'Terjadi kesalahan saat merapikan Sheet HASIL_UJIAN.',
        icon: 'error',
        confirmButtonColor: '#059669'
      });
    } finally {
      setIsRepairingSheet(false);
    }
  };

  // Auto-pull live results on mount
  useEffect(() => {
    handlePullResultsFromSheets(true);
  }, []);

  const availableMapel = useMemo(() => {
    const rawMapel = db.get('mapel') || db.get('MAPEL') || db.get('master_mapel') || [];
    const set = new Set<string>();
    ujianList.forEach((u: any) => {
      const m = String(u.mapel || u.Mapel || '').trim();
      if (m) set.add(m);
    });
    resultsList.forEach((r) => {
      if (r.mapel && r.mapel !== '-') set.add(r.mapel);
    });
    if (Array.isArray(rawMapel)) {
      rawMapel.forEach((m: any) => {
        const name = String(m.nama || m.Nama || m.namaMapel || m.NamaMapel || m.mapel || m.Mapel || m.Nama_Mapel || '').trim();
        if (name) set.add(name);
      });
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [ujianList, resultsList]);

  const filteredUjianOptions = useMemo(() => {
    return ujianList.filter((u: any) => {
      const uKelas = String(u.kelas || u.Kelas || '').trim();
      const uMapel = String(u.mapel || u.Mapel || '').trim();
      const okKelas = !filterKelas || !uKelas || uKelas.toLowerCase().includes('semua') || matchClass(uKelas, filterKelas);
      const okMapel = !filterMapel || uMapel.toLowerCase() === filterMapel.toLowerCase();
      return okKelas && okMapel;
    });
  }, [ujianList, filterKelas, filterMapel]);

  const selectedExamId = useMemo(() => {
    if (!selectedSession) return '';
    return selectedSession.split(' - ')[0].trim();
  }, [selectedSession]);

  const selectedExamObj = useMemo(() => {
    if (!selectedExamId) return null;
    return ujianList.find((u: any) => String(u.id || u.UjianID || '').trim() === selectedExamId) || null;
  }, [selectedExamId, ujianList]);

  useEffect(() => {
    if (!selectedExamId) return;
    const stillValid = filteredUjianOptions.some(
      (u: any) => String(u.id || u.UjianID || '').trim() === selectedExamId
    );
    if (!stillValid) setSelectedSession('');
  }, [filteredUjianOptions, selectedExamId]);

  const filteredResults = useMemo(() => {
    const matched = resultsList.filter(r => {
      const rNisn = String(r.nisn || '').trim().toLowerCase();
      const rId = String(r.id || '').trim().toLowerCase();
      if (rNisn && inactiveStudentNisns.has(rNisn)) return false;
      if (rId && inactiveStudentNisns.has(rId)) return false;

      if (selectedExamId) {
        const rExamId = String(r.examId || '').trim().toLowerCase();
        const targetId = selectedExamId.toLowerCase();
        const matchesExamId = rExamId === targetId;
        const matchesExamMeta = Boolean(
          selectedExamObj &&
          r.mapel.toLowerCase() === String(selectedExamObj.mapel || selectedExamObj.Mapel || '').trim().toLowerCase() &&
          matchClass(r.class, String(selectedExamObj.kelas || selectedExamObj.Kelas || ''))
        );
        if (!matchesExamId && !matchesExamMeta) return false;
      }

      const q = searchTerm.toLowerCase();
      const matchesQ =
        !searchTerm ||
        (r.name && r.name.toLowerCase().includes(q)) ||
        (r.nisn && r.nisn.includes(q)) ||
        (r.mapel && r.mapel.toLowerCase().includes(q));
      const matchesStatus = !filterStatus || r.status === filterStatus;
      const matchesKelas = !filterKelas || matchClass(r.class, filterKelas);
      const matchesMapel = !filterMapel || r.mapel.toLowerCase() === filterMapel.toLowerCase();
      return matchesQ && matchesStatus && matchesKelas && matchesMapel;
    });

    return matched.map((item, idx) => ({
      ...item,
      rank: idx + 1
    }));
  }, [resultsList, searchTerm, filterStatus, filterKelas, filterMapel, selectedExamId, selectedExamObj, inactiveStudentNisns]);

  // Summary Metrics computed on filteredResults with NaN guards
  const totalPeserta = filteredResults.length;
  const nilaiList = filteredResults.map(r => Number(r.nilai) || 0);
  const avgNilaiNumber = totalPeserta > 0
    ? (nilaiList.reduce((acc, curr) => acc + curr, 0) / totalPeserta)
    : 0;
  const avgNilai = Number.isFinite(avgNilaiNumber) ? avgNilaiNumber.toFixed(1) : '0';
  
  const rawHighest = nilaiList.length > 0 ? Math.max(...nilaiList) : 0;
  const highest = Number.isFinite(rawHighest) ? rawHighest : 0;
  
  const rawLowest = nilaiList.length > 0 ? Math.min(...nilaiList) : 0;
  const lowest = Number.isFinite(rawLowest) ? rawLowest : 0;
  
  const totalTuntas = filteredResults.filter(r => r.status === 'Tuntas').length;
  const rawTuntasPercent = totalPeserta > 0 ? Math.round((totalTuntas / totalPeserta) * 100) : 0;
  const tuntasPercent = Number.isFinite(rawTuntasPercent) ? rawTuntasPercent : 0;

  const handlePrint = () => {
    triggerPrint();
  };

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Header */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 no-print">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-200 shrink-0">
            <CheckCircle2 size={18} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Rekapitulasi & Hasil Ujian Peserta</h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Analisis skor, capaian kompetensi (KKTP), dan koreksi lembar jawaban siswa.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedSession}
            onChange={(e) => setSelectedSession(e.target.value)}
            className="px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-w-xs"
          >
            <option value="">Semua Sesi Ujian (Tanpa Filter)</option>
            {filteredUjianOptions.map((u: any, uIdx: number) => {
              const uId = u.id || u.UjianID || `sesi-${uIdx}`;
              const uMapel = u.mapel || u.Mapel || 'Ujian';
              const uKelas = u.kelas || u.Kelas || '-';
              return (
                <option key={`opt-ujian-${uId}-${uIdx}`} value={`${uId} - ${uMapel} (${uKelas})`}>
                  {uId} - {uMapel} ({uKelas})
                </option>
              );
            })}
          </select>

          <button
            onClick={() => handlePullResultsFromSheets(false)}
            disabled={isPullingResults || isRepairingSheet}
            className="px-3.5 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            title="Tarik data hasil ujian peserta dari Sheet HASIL_UJIAN"
          >
            {isPullingResults ? <RefreshCw size={15} className="animate-spin" /> : <CloudDownload size={15} />}
            <span>{isPullingResults ? 'Menarik...' : 'Tarik dari Sheet'}</span>
          </button>

          <button
            onClick={handleRepairHasilSheet}
            disabled={isRepairingSheet || isPullingResults}
            className="px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            title="Bersihkan duplikat dan rapikan format 23 kolom pada Sheet HASIL_UJIAN"
          >
            {isRepairingSheet ? <RefreshCw size={15} className="animate-spin" /> : <Wrench size={15} />}
            <span>{isRepairingSheet ? 'Merapikan...' : 'Rapikan Sheet'}</span>
          </button>

          <button
            onClick={() => setPrintBeritaAcara(true)}
            disabled={filteredResults.length === 0}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Printer size={15} />
            <span>Cetak Berita Acara</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 no-print">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-xs font-semibold text-slate-500">Nilai Rata-rata</span>
          <div className="text-3xl font-bold text-blue-600 tabular-nums">{avgNilai}</div>
          <span className="text-[11px] text-slate-400">Dari {totalPeserta} Peserta</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-xs font-semibold text-slate-500">Nilai Tertinggi</span>
          <div className="text-3xl font-bold text-emerald-600 tabular-nums">{highest}</div>
          <span className="text-[11px] text-slate-400">Skor Maksimal</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-xs font-semibold text-slate-500">Nilai Terendah</span>
          <div className="text-3xl font-bold text-amber-600 tabular-nums">{lowest}</div>
          <span className="text-[11px] text-slate-400">Batas Bawah</span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-1">
          <span className="text-xs font-semibold text-slate-500">Ketuntasan (KKTP &ge;75)</span>
          <div className="text-3xl font-bold text-blue-700 tabular-nums">{tuntasPercent}%</div>
          <span className="text-[11px] text-emerald-600 font-semibold tabular-nums">{totalTuntas} dari {totalPeserta} Tuntas</span>
        </div>
      </div>

      {/* Filter & Search */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4 no-print">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div className="relative flex-1 w-full sm:w-80">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input 
              type="text" 
              placeholder="Cari nama siswa atau NISN..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <select
              value={filterKelas}
              onChange={(e) => setFilterKelas(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Semua Kelas</option>
              {availableClasses.map((c, cIdx) => (
                <option key={`opt-kelas-${c}-${cIdx}`} value={c}>{formatClassLabel(c, true)}</option>
              ))}
            </select>

            <select
              value={filterMapel}
              onChange={(e) => setFilterMapel(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-w-[200px]"
            >
              <option value="">Semua Mata Pelajaran</option>
              {availableMapel.map((m, mIdx) => (
                <option key={`opt-mapel-${m}-${mIdx}`} value={m}>{m}</option>
              ))}
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Semua Ketuntasan</option>
              <option value="Tuntas">Tuntas (KKTP Tercapai)</option>
              <option value="Remedial">Perlu Remedial</option>
            </select>

            {(filterKelas || filterMapel || filterStatus || selectedSession || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setFilterKelas('');
                  setFilterMapel('');
                  setFilterStatus('');
                  setSelectedSession('');
                  setSearchTerm('');
                }}
                className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold transition cursor-pointer"
              >
                Reset Filter
              </button>
            )}

            <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-2 rounded-xl tabular-nums">
              {filteredResults.length} Siswa
            </span>
          </div>
        </div>

        {/* Mobile Cards View */}
        <div className="md:hidden space-y-3">
          {filteredResults.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-slate-500">
              <Award size={28} className="mx-auto text-slate-300 mb-2" />
              <p className="font-bold text-slate-700 text-sm">Belum Ada Rekapitulasi Hasil Ujian</p>
              <p className="text-xs text-slate-400 mt-0.5">Hasil ujian akan terdata otomatis setelah siswa selesai mengerjakan.</p>
            </div>
          ) : (
            filteredResults.map((r, rIdx) => {
              const itemKey = r.id ? `mob-res-${r.id}-${rIdx}` : `mob-res-${r.nisn || rIdx}-${rIdx}`;
              return (
                <div key={itemKey} className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono font-bold text-[11px] tabular-nums">
                          #{r.rank}
                        </span>
                        <h4 className="font-bold text-slate-900 text-sm truncate">{r.name}</h4>
                      </div>
                      <p className="text-xs text-slate-500 font-mono mt-0.5">
                        NISN: {r.nisn} &bull; {formatClassLabel(r.class, true)}
                      </p>
                      {r.mapel && r.mapel !== '-' && (
                        <p className="text-[11px] font-semibold text-blue-700 mt-0.5 truncate">{r.mapel}</p>
                      )}
                    </div>
                    <span className="font-mono font-bold text-lg text-blue-700 bg-blue-50 px-2.5 py-1 rounded-xl border border-blue-200 tabular-nums shrink-0">
                      {r.nilai}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="font-semibold text-emerald-700">Benar: {r.benar}</span>
                      <span className="font-semibold text-rose-600">Salah: {r.salah}</span>
                      {r.totalSoal > 0 && (
                        <span className="text-slate-500">/{r.totalSoal} Soal</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-lg font-semibold text-[11px] ${
                        r.status === 'Tuntas' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}>
                        {r.status}
                      </span>
                      {r.statusPenilaianEsai && (
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-slate-100 text-slate-700">
                          {r.statusPenilaianEsai}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setOverrideNilaiInput(String(r.nilai));
                      setViewLembarModal(r);
                    }}
                    className="w-full min-h-[42px] px-3 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye size={14} />
                    <span>Lembar &amp; Koreksi Jawaban</span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Results Table (Desktop) */}
        <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 uppercase font-bold text-[11px] border-b border-slate-200">
              <tr>
                <th className="p-3.5 pl-4 text-center">Rank</th>
                <th className="p-3.5">NISN & Nama Siswa</th>
                <th className="p-3.5">Rombel</th>
                <th className="p-3.5 text-center">Benar</th>
                <th className="p-3.5 text-center">Salah</th>
                <th className="p-3.5 text-center font-bold text-slate-900">Nilai Akhir</th>
                <th className="p-3.5 text-center">Status</th>
                <th className="p-3.5">Waktu Selesai</th>
                <th className="p-3.5 pr-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredResults.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-10 text-center text-slate-400">
                    <Award size={32} className="mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-slate-600 text-sm">Belum Ada Rekapitulasi Hasil Ujian</p>
                    <p className="text-xs text-slate-400 mt-0.5">Hasil ujian akan otomatis terdata setelah peserta menyelesaikan asesmen online.</p>
                  </td>
                </tr>
              ) : (
                filteredResults.map((r, rIdx) => {
                  const itemKey = r.id ? `res-row-${r.id}-${rIdx}` : `res-row-${r.nisn || rIdx}-${rIdx}`;
                  return (
                    <tr key={itemKey} className="hover:bg-slate-50/80 transition">
                      <td className="p-3.5 pl-4 text-center">
                        <span className={`w-7 h-7 rounded-lg inline-flex items-center justify-center font-mono font-bold text-xs tabular-nums ${
                          r.rank === 1 ? 'bg-blue-600 text-white' :
                          r.rank === 2 ? 'bg-blue-100 text-blue-800' :
                          r.rank === 3 ? 'bg-slate-200 text-slate-800' :
                          'bg-slate-100 text-slate-600'
                        }`}>
                          {r.rank}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <div className="font-bold text-slate-900 text-sm">{r.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">NISN: {r.nisn}</div>
                        {r.mapel && r.mapel !== '-' && (
                          <div className="text-[11px] font-semibold text-blue-700 mt-0.5">{r.mapel}</div>
                        )}
                      </td>
                      <td className="p-3.5 font-semibold text-slate-800">{formatClassLabel(r.class, true)}</td>
                      <td className="p-3.5 text-center font-bold text-emerald-700 tabular-nums">{r.benar}</td>
                      <td className="p-3.5 text-center font-bold text-rose-600 tabular-nums">{r.salah}</td>
                      <td className="p-3.5 text-center">
                        <span className="font-mono font-bold text-base text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 tabular-nums">
                          {r.nilai}
                        </span>
                      </td>
                      <td className="p-3.5 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <span className={`px-2.5 py-0.5 rounded-lg font-semibold text-[11px] ${
                            r.status === 'Tuntas' 
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}>
                            {r.status}
                          </span>
                          {r.statusPenilaianEsai && (
                            <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              r.statusPenilaianEsai === 'MENUNGGU_PENILAIAN'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : r.statusPenilaianEsai === 'DINILAI_GURU'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-blue-50 text-blue-700 border border-blue-200'
                            }`}>
                              {r.statusPenilaianEsai}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3.5 font-mono text-slate-600 tabular-nums">{r.waktuSelesai}</td>
                      <td className="p-3.5 pr-4 text-center">
                        <button
                          onClick={() => {
                            setOverrideNilaiInput(String(r.nilai));
                            setViewLembarModal(r);
                          }}
                          className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl font-semibold text-xs transition flex items-center gap-1 mx-auto cursor-pointer"
                          title="Lihat & Koreksi Lembar Jawaban Siswa"
                        >
                          <Eye size={13} />
                          <span>Lembar &amp; Koreksi</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL LEMBAR JAWABAN SISWA */}
      {viewLembarModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-5 animate-in zoom-in-95 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                  <FileText size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    Lembar Jawaban: {viewLembarModal.name}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    NISN: {viewLembarModal.nisn} • Nilai: <strong className="text-emerald-600">{viewLembarModal.nilai}</strong> ({viewLembarModal.benar} Benar, {viewLembarModal.salah} Salah)
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setViewLembarModal(null)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            {/* Matrix of Questions 1 to 30 */}
            <div className="flex-1 overflow-y-auto pr-1 space-y-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between">
                <span className="font-bold text-slate-700">Analisis Butir Jawaban Siswa</span>
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1 font-bold text-emerald-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Benar ({viewLembarModal.benar})
                  </span>
                  <span className="flex items-center gap-1 font-bold text-rose-700">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Salah ({viewLembarModal.salah})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {viewLembarModal.jawabanDetail?.map((j, jIdx) => (
                  <div 
                    key={`modal-jawaban-${j.no ?? jIdx}-${jIdx}`}
                    className={`p-3 rounded-2xl border text-center space-y-1 transition ${
                      j.isCorrect 
                        ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' 
                        : 'bg-rose-50/70 border-rose-200 text-rose-900'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-bold">
                      <span>No. {j.no ?? jIdx + 1}</span>
                      {j.isCorrect ? <Check size={12} className="text-emerald-600" /> : <X size={12} className="text-rose-600" />}
                    </div>
                    <div className="font-mono text-base font-black">
                      {j.jawabanSiswa || '-'}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Kunci: <strong>{j.kunci || '-'}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {viewLembarModal.alasanNilaiAi && (
                  <span className="text-[11px] text-slate-600 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg max-w-sm truncate" title={viewLembarModal.alasanNilaiAi}>
                    AI Esai: {viewLembarModal.alasanNilaiAi}
                  </span>
                )}
                <div className="flex items-center gap-1.5">
                  <label className="font-bold text-slate-700">Koreksi Nilai Akhir:</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={overrideNilaiInput}
                    onChange={(e) => setOverrideNilaiInput(e.target.value)}
                    className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 font-mono font-bold text-center text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const nextScore = Math.max(0, Math.min(100, Number(overrideNilaiInput) || 0));
                      const nextStatus: 'Tuntas' | 'Remedial' = nextScore >= 75 ? 'Tuntas' : 'Remedial';
                      const nextStatusSheet = nextScore >= 75 ? 'TUNTAS' : 'REMEDIAL';
                      const nextPredikat = nextScore >= 90 ? 'A' : nextScore >= 80 ? 'B' : nextScore >= 70 ? 'C' : 'D';
                      const raw = (db.get('cbt_exam_results') as any[]) || [];
                      const updated = raw.map((item: any) => {
                        const itemId = String(item.id || item.HasilUjianID || '');
                        if (itemId === viewLembarModal.id || (String(item.nisn || item.NISN || '').replace(/^'+/, '') === viewLembarModal.nisn && String(item.waktuSelesai || item.WaktuSelesai || '') === viewLembarModal.waktuSelesai)) {
                          return {
                            ...item,
                            nilai: nextScore,
                            Nilai: nextScore,
                            nilaiAkhir: nextScore,
                            status: nextStatus,
                            Status: nextStatus,
                            StatusTuntas: nextStatusSheet,
                            Predikat: nextPredikat,
                            statusPenilaianEsai: 'DINILAI_GURU',
                            StatusPenilaianEsai: 'DINILAI_GURU'
                          };
                        }
                        return item;
                      });
                      db.set('cbt_exam_results', updated);
                      db.set('cbt_results', updated);
                      db.set('hasil_ujian', updated);
                      setResultsList(normalizeStudentResults(updated, ujianList));
                      setViewLembarModal({ ...viewLembarModal, nilai: nextScore, status: nextStatus, statusPenilaianEsai: 'DINILAI_GURU' });
                      Swal.fire({ icon: 'success', title: 'Nilai Diperbarui', text: `Nilai akhir ${viewLembarModal.name} diset ke ${nextScore} (DINILAI_GURU).`, timer: 1800, showConfirmButton: false });
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs cursor-pointer"
                  >
                    Simpan Koreksi
                  </button>
                </div>
              </div>
              <button
                onClick={() => setViewLembarModal(null)}
                className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition self-end sm:self-auto cursor-pointer"
              >
                Tutup Lembar Jawaban
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BERITA ACARA PRINT MODAL */}
      {printBeritaAcara && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in print-modal-container">
          <div id="printable-area" className="bg-white rounded-3xl max-w-3xl w-full p-8 shadow-2xl border border-slate-200 space-y-6 max-h-[90vh] overflow-y-auto printable-container print-modal-content print:border-none print:shadow-none print:p-0 print:m-0">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 no-print">
              <h3 className="text-base font-black text-slate-900">Cetak Berita Acara & Daftar Nilai CBT</h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePrint}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Printer size={15} /> Cetak Dokumen
                </button>
                <button
                  onClick={() => setPrintBeritaAcara(false)}
                  className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Official Paper Layout */}
            <div className="p-6 bg-white border border-slate-300 rounded-2xl space-y-6 text-slate-900 text-xs font-serif leading-relaxed printable-card print:border-none print:p-0 print:m-0">
              <div className="text-center pb-4 border-b-2 border-slate-900 space-y-1">
                <h4 className="text-sm font-bold uppercase tracking-widest">{settings.schoolName || 'ROMBEL TAMBORA'}</h4>
                <h5 className="text-base font-extrabold uppercase">BERITA ACARA PELAKSANAAN ASESMEN CBT</h5>
                <p className="text-[11px] font-sans text-slate-600">Tahun Ajaran {settings.tahunPelajaran || '2026/2027'}</p>
              </div>

              <div className="space-y-1 font-sans text-xs">
                <p>Pada hari ini tanggal <strong>{new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })}</strong>, telah dilaksanakan asesmen online dengan rincian:</p>
                <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
                  <div>• Mata Pelajaran: <strong>{selectedExamObj?.mapel || selectedExamObj?.Mapel || filterMapel || 'Semua Mata Pelajaran'}</strong></div>
                  <div>• Kelas / Rombel: <strong>{selectedExamObj?.kelas ? formatClassLabel(selectedExamObj.kelas, true) : (filterKelas ? formatClassLabel(filterKelas, true) : 'Semua Kelas / Rombel')}</strong></div>
                  <div>• Jumlah Peserta Terdata: <strong>{totalPeserta} Siswa</strong></div>
                  <div>• Nilai Rata-rata: <strong>{avgNilai} Poin ({tuntasPercent}% Tuntas)</strong></div>
                </div>
              </div>

              <table className="w-full text-left border-collapse border border-slate-400 font-sans text-[11px]">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-400">
                    <th className="p-2 border border-slate-400 text-center">No</th>
                    <th className="p-2 border border-slate-400">NISN</th>
                    <th className="p-2 border border-slate-400">Nama Siswa</th>
                    <th className="p-2 border border-slate-400">Kelas</th>
                    <th className="p-2 border border-slate-400">Mata Pelajaran</th>
                    <th className="p-2 border border-slate-400 text-center">Benar</th>
                    <th className="p-2 border border-slate-400 text-center">Salah</th>
                    <th className="p-2 border border-slate-400 text-center">Nilai</th>
                    <th className="p-2 border border-slate-400 text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredResults.map((r, idx) => (
                    <tr key={r.id ? `ba-${r.id}-${idx}` : `ba-${r.nisn || idx}-${idx}`}>
                      <td className="p-2 border border-slate-400 text-center">{idx + 1}</td>
                      <td className="p-2 border border-slate-400 font-mono">{r.nisn}</td>
                      <td className="p-2 border border-slate-400 font-bold">{r.name}</td>
                      <td className="p-2 border border-slate-400">{formatClassLabel(r.class, true)}</td>
                      <td className="p-2 border border-slate-400">{r.mapel}</td>
                      <td className="p-2 border border-slate-400 text-center">{r.benar}</td>
                      <td className="p-2 border border-slate-400 text-center">{r.salah}</td>
                      <td className="p-2 border border-slate-400 text-center font-bold">{r.nilai}</td>
                      <td className="p-2 border border-slate-400 text-center">{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="grid grid-cols-2 gap-6 pt-6 font-sans text-xs">
                <div className="space-y-12">
                  <p>Guru Pengawas / Proktor</p>
                  <div>
                    <p className="font-bold underline">( ............................................ )</p>
                    <p className="text-[10px] text-slate-500 font-mono">NIP. -</p>
                  </div>
                </div>
                <div className="space-y-12">
                  <p>Mengetahui, Kepala Sekolah</p>
                  <div>
                    <p className="font-bold underline">{settings.headmasterName || 'Kepala Sekolah'}</p>
                    <p className="text-[10px] text-slate-500 font-mono">NIP. {settings.headmasterNip || '-'}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
