import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CreditCard,
  Download,
  Eye,
  FileDown,
  Image as ImageIcon,
  Layers,
  Loader2,
  Printer,
  Settings2,
  X,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { useStore } from '../../store';
import { AuthService } from '../../services/authService';
import { formatClassLabel, matchClass, triggerPrint } from '../../lib/utils';
import {
  buildKartuUjianStudentData,
  captureCardElementToCanvas,
  DEFAULT_KARTU_UJIAN_CONFIG,
  downloadSingleKartuUjianJpg,
  downloadSingleKartuUjianPdf,
  formatKartuUjianFilename,
  KartuUjianConfig,
  KartuUjianJenjang,
  KartuUjianMapelSource,
  KartuUjianStudentData,
  preloadImageAsDataUrl,
} from '../../lib/kartuUjianEngine';
import {
  KartuUjianCard,
  KartuUjianViewSide,
  ScaledKartuUjianPreview,
} from './KartuUjianCard';

interface KartuUjianBatchPanelProps {
  students: any[];
  ujianList: any[];
  filterKelas: string;
  setFilterKelas: React.Dispatch<React.SetStateAction<string>>;
  availableClasses: string[];
}

export default function KartuUjianBatchPanel({
  students,
  ujianList,
  filterKelas,
  setFilterKelas,
  availableClasses,
}: KartuUjianBatchPanelProps) {
  const { settings } = useStore();
  const [filterJenjang, setFilterJenjang] = useState<'SEMUA' | KartuUjianJenjang>('SEMUA');
  const [viewSide, setViewSide] = useState<KartuUjianViewSide>('both');
  const [showConfigPanel, setShowConfigPanel] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [usersRefreshTick, setUsersRefreshTick] = useState(0);

  const [config, setConfig] = useState<KartuUjianConfig>(() => ({
    ...DEFAULT_KARTU_UJIAN_CONFIG,
    semester: String(settings?.semester || 'GANJIL').toUpperCase(),
    tahunAjaran: String(settings?.tahunPelajaran || '2026/2027'),
  }));

  // Asset caches for crisp CORS-free rendering
  const [logoDataUrl, setLogoDataUrl] = useState<string>('');
  const [previewPhotoDataUrl, setPreviewPhotoDataUrl] = useState<string>('');

  // Export states
  const [isExportingSingle, setIsExportingSingle] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    active: boolean;
    mode: 'pdf-combined' | 'pdf-separate' | 'jpg-separate';
    current: number;
    total: number;
    currentName: string;
  } | null>(null);
  const cancelBatchRef = useRef(false);

  // Off-screen staging for single/batch export capture (always full 210x160mm 'both')
  const stagingCardRef = useRef<HTMLDivElement>(null);
  const [stagingPayload, setStagingPayload] = useState<{
    data: KartuUjianStudentData;
    photoDataUrl: string;
  } | null>(null);

  // Ensure USERS data is loaded so "Sandi" resolves from real spreadsheet data
  useEffect(() => {
    preloadImageAsDataUrl('/logo-rombel.png').then((d) => {
      if (d) setLogoDataUrl(d);
    });

    const loaded = AuthService.getLoadedUsers();
    if (!loaded || loaded.length < 5) {
      AuthService.fetchUsersFromSpreadsheet(settings?.spreadsheetId)
        .then(() => setUsersRefreshTick((v) => v + 1))
        .catch(() => {});
    }
  }, [settings?.spreadsheetId]);

  const usersPool = useMemo(() => {
    const loaded = AuthService.getLoadedUsers();
    if (loaded.length > 0) return loaded;
    const raw = (db.get('users') as any[]) || (db.get('USERS') as any[]) || [];
    return Array.isArray(raw) ? raw : [];
  }, [usersRefreshTick]);

  // Build KartuUjianStudentData for all filtered students & apply Jenjang filter
  const allMappedCards = useMemo(() => {
    return (students || []).map((s) =>
      buildKartuUjianStudentData(s, ujianList, usersPool, config)
    );
  }, [students, ujianList, usersPool, config]);

  const filteredCards = useMemo(() => {
    return allMappedCards.filter((card) => {
      if (filterJenjang !== 'SEMUA' && card.jenjang !== filterJenjang) return false;
      if (filterKelas && !matchClass(String(card.kelasNum || card.kelasLabel), filterKelas)) {
        return false;
      }
      return true;
    });
  }, [allMappedCards, filterJenjang, filterKelas]);

  useEffect(() => {
    if (!filterKelas) return;
    const num = parseInt(filterKelas.replace(/\D/g, ''), 10);
    if (num >= 4 && num <= 6) setFilterJenjang('PAKET A');
    else if (num >= 7 && num <= 9) setFilterJenjang('PAKET B');
    else if (num >= 10 && num <= 12) setFilterJenjang('PAKET C');
  }, [filterKelas]);

  // Keep selected student valid
  const activePreviewCard = useMemo(() => {
    if (filteredCards.length === 0) return null;
    const found = filteredCards.find((c) => c.id === selectedStudentId);
    return found || filteredCards[0];
  }, [filteredCards, selectedStudentId]);

  // Preload active preview student photo via /api/proxy-image
  useEffect(() => {
    let cancelled = false;
    if (!activePreviewCard?.photoUrl) {
      setPreviewPhotoDataUrl('');
      return;
    }
    preloadImageAsDataUrl(activePreviewCard.photoUrl).then((d) => {
      if (!cancelled) setPreviewPhotoDataUrl(d);
    });
    return () => {
      cancelled = true;
    };
  }, [activePreviewCard?.id, activePreviewCard?.photoUrl]);

  const jenjangCounts = useMemo(() => {
    const counts = { all: allMappedCards.length, A: 0, B: 0, C: 0 };
    allMappedCards.forEach((c) => {
      if (c.jenjang === 'PAKET A') counts.A += 1;
      else if (c.jenjang === 'PAKET B') counts.B += 1;
      else counts.C += 1;
    });
    return counts;
  }, [allMappedCards]);

  const waitNextFrameSettle = () =>
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTimeout(resolve, 45);
        });
      });
    });

  const renderCardOffscreen = useCallback(
    async (card: KartuUjianStudentData): Promise<HTMLDivElement> => {
      const photoUrl = card.photoUrl ? await preloadImageAsDataUrl(card.photoUrl) : '';
      setStagingPayload({ data: card, photoDataUrl: photoUrl });
      await waitNextFrameSettle();
      if (!stagingCardRef.current) {
        throw new Error('Elemen render kartu ujian belum siap.');
      }
      return stagingCardRef.current;
    },
    []
  );

  const handleDownloadSingle = async (
    card: KartuUjianStudentData,
    format: 'pdf' | 'jpg'
  ) => {
    if (isExportingSingle || batchProgress?.active) return;
    setIsExportingSingle(true);
    try {
      const el = await renderCardOffscreen(card);
      if (format === 'pdf') {
        await downloadSingleKartuUjianPdf(el, card);
      } else {
        await downloadSingleKartuUjianJpg(el, card);
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mengunduh Kartu',
        text: err?.message || 'Terjadi kesalahan saat memproses file kartu ujian.',
      });
    } finally {
      setIsExportingSingle(false);
    }
  };

  const getScopeSlug = () => {
    if (filterKelas) return `Kelas_${filterKelas.replace(/\s+/g, '_')}`;
    if (filterJenjang !== 'SEMUA') return filterJenjang.replace(/\s+/g, '_');
    return 'Semua_Peserta';
  };

  const handleBatchDownloadCombinedPdf = async () => {
    if (filteredCards.length === 0 || batchProgress?.active) return;
    cancelBatchRef.current = false;
    setBatchProgress({
      active: true,
      mode: 'pdf-combined',
      current: 0,
      total: filteredCards.length,
      currentName: filteredCards[0]?.nama || '',
    });

    try {
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: [210, 160],
        compress: true,
      });

      for (let i = 0; i < filteredCards.length; i++) {
        if (cancelBatchRef.current) break;
        const card = filteredCards[i];
        setBatchProgress({
          active: true,
          mode: 'pdf-combined',
          current: i + 1,
          total: filteredCards.length,
          currentName: card.nama,
        });

        const el = await renderCardOffscreen(card);
        const canvas = await captureCardElementToCanvas(el, 2);
        try {
          const imgData = canvas.toDataURL('image/jpeg', 0.94);
          if (i > 0) pdf.addPage([210, 160], 'landscape');
          pdf.addImage(imgData, 'JPEG', 0, 0, 210, 160, undefined, 'FAST');
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      }

      if (!cancelBatchRef.current) {
        const taSlug = String(config.tahunAjaran || '2026_2027').replace(/[^\w]/g, '_');
        pdf.save(`Kartu_Ujian_${getScopeSlug()}_${taSlug}.pdf`);
        Swal.fire({
          icon: 'success',
          title: 'Batch PDF Selesai',
          text: `${filteredCards.length} kartu ujian ukuran 210×160 mm berhasil diunduh.`,
          timer: 2500,
          showConfirmButton: false,
        });
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Batch Export Gagal',
        text: err?.message || 'Gagal menghasilkan PDF massal.',
      });
    } finally {
      setBatchProgress(null);
    }
  };

  const handleBatchDownloadSeparateFiles = async (ext: 'pdf' | 'jpg') => {
    if (filteredCards.length === 0 || batchProgress?.active) return;

    if (filteredCards.length > 10) {
      const confirm = await Swal.fire({
        icon: 'question',
        title: `Unduh ${filteredCards.length} File ${ext.toUpperCase()} Terpisah?`,
        text: `Sistem akan mengunduh satu file per peserta (${formatKartuUjianFilename(
          filteredCards[0],
          ext
        )}, dst). Pastikan browser mengizinkan multiple downloads, atau gunakan "Batch PDF Gabungan" agar praktis dalam 1 file.`,
        showCancelButton: true,
        confirmButtonText: `Ya, Unduh ${filteredCards.length} File`,
        cancelButtonText: 'Batal',
      });
      if (!confirm.isConfirmed) return;
    }

    cancelBatchRef.current = false;
    setBatchProgress({
      active: true,
      mode: ext === 'pdf' ? 'pdf-separate' : 'jpg-separate',
      current: 0,
      total: filteredCards.length,
      currentName: filteredCards[0]?.nama || '',
    });

    try {
      for (let i = 0; i < filteredCards.length; i++) {
        if (cancelBatchRef.current) break;
        const card = filteredCards[i];
        setBatchProgress({
          active: true,
          mode: ext === 'pdf' ? 'pdf-separate' : 'jpg-separate',
          current: i + 1,
          total: filteredCards.length,
          currentName: card.nama,
        });
        const el = await renderCardOffscreen(card);
        if (ext === 'pdf') {
          await downloadSingleKartuUjianPdf(el, card);
        } else {
          await downloadSingleKartuUjianJpg(el, card);
        }
        await new Promise((r) => setTimeout(r, 180));
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mengunduh File Terpisah',
        text: err?.message || 'Proses dihentikan.',
      });
    } finally {
      setBatchProgress(null);
    }
  };

  // Preload batch print photos when printing directly via browser
  const [printPhotoMap, setPrintPhotoMap] = useState<Record<string, string>>({});
  const handlePrintAll = async () => {
    if (filteredCards.length === 0) return;
    const map: Record<string, string> = {};
    await Promise.all(
      filteredCards.slice(0, 120).map(async (c) => {
        if (c.photoUrl) {
          const d = await preloadImageAsDataUrl(c.photoUrl);
          if (d) map[c.id] = d;
        }
      })
    );
    setPrintPhotoMap(map);
    setTimeout(() => triggerPrint(), 120);
  };

  return (
    <div className="space-y-4">
      {/* Control & Batch Export Header */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <CreditCard size={18} className="text-blue-600" />
              <span>Kartu Ujian Depan &amp; Belakang (210 × 160 mm)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Desain kondisional otomatis (Paket A Merah · Paket B Biru · Paket C Abu-Abu) dengan tabel ujian &amp; sandi dinamis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowConfigPanel((v) => !v)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                showConfigPanel
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <Settings2 size={14} />
              <span>Pengaturan Template</span>
            </button>

            <button
              type="button"
              onClick={handleBatchDownloadCombinedPdf}
              disabled={filteredCards.length === 0 || Boolean(batchProgress?.active)}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileDown size={14} />
              <span>Download Batch PDF ({filteredCards.length})</span>
            </button>

            <button
              type="button"
              onClick={() => handleBatchDownloadSeparateFiles('pdf')}
              disabled={filteredCards.length === 0 || Boolean(batchProgress?.active)}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              title="Download satu file [Nama]_[NISN]_Kartu_Ujian.pdf per peserta"
            >
              <Layers size={14} />
              <span>PDF per Siswa</span>
            </button>

            <button
              type="button"
              onClick={handlePrintAll}
              disabled={filteredCards.length === 0}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <Printer size={14} />
              <span>Cetak Semua</span>
            </button>
          </div>
        </div>

        {/* Filter per Jenjang (Paket A / B / C) + Kelas */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'SEMUA', label: `Semua Jenjang (${jenjangCounts.all})`, dot: 'bg-slate-500' },
              { id: 'PAKET A', label: `Paket A · Merah (${jenjangCounts.A})`, dot: 'bg-red-600' },
              { id: 'PAKET B', label: `Paket B · Biru (${jenjangCounts.B})`, dot: 'bg-blue-600' },
              { id: 'PAKET C', label: `Paket C · Abu (${jenjangCounts.C})`, dot: 'bg-slate-500' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFilterJenjang(item.id as any);
                  setFilterKelas('');
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  filterJenjang === item.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${item.dot}`} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium">Per Kelas:</span>
            <select
              value={filterKelas}
              onChange={(e) => {
                const v = e.target.value;
                setFilterKelas(v);
                if (v) {
                  const num = parseInt(v.replace(/\D/g, ''), 10);
                  if (num >= 4 && num <= 6) setFilterJenjang('PAKET A');
                  else if (num >= 7 && num <= 9) setFilterJenjang('PAKET B');
                  else if (num >= 10 && num <= 12) setFilterJenjang('PAKET C');
                }
              }}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
            >
              <option value="">Semua Kelas</option>
              {availableClasses.map((c) => (
                <option key={c} value={c}>
                  {formatClassLabel(c, true)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Optional Template Settings */}
        {showConfigPanel && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Judul Asesmen</label>
              <input
                type="text"
                value={config.judulKartu}
                onChange={(e) => setConfig((prev) => ({ ...prev, judulKartu: e.target.value }))}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Singkatan</label>
                <input
                  type="text"
                  value={config.singkatan}
                  onChange={(e) => setConfig((prev) => ({ ...prev, singkatan: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Semester</label>
                <select
                  value={config.semester}
                  onChange={(e) => setConfig((prev) => ({ ...prev, semester: e.target.value }))}
                  className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
                >
                  <option value="GANJIL">GANJIL</option>
                  <option value="GENAP">GENAP</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Tahun Ajaran</label>
              <input
                type="text"
                value={config.tahunAjaran}
                onChange={(e) => setConfig((prev) => ({ ...prev, tahunAjaran: e.target.value }))}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Sumber Daftar Mapel</label>
              <select
                value={config.mapelSource}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    mapelSource: e.target.value as KartuUjianMapelSource,
                  }))
                }
                className="w-full px-2.5 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800"
              >
                <option value="auto">Gabungan (Jadwal CBT + Master Mapel)</option>
                <option value="cbt-only">Hanya Jadwal CBT Aktif</option>
                <option value="master-only">Daftar Master Mapel Jenjang</option>
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-5 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={config.includeTanggal}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, includeTanggal: e.target.checked }))
                  }
                  className="rounded border-slate-300"
                />
                <span>Isi kolom Tanggal otomatis dari jadwal CBT</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 font-medium">
                <input
                  type="checkbox"
                  checked={config.includeToken}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, includeToken: e.target.checked }))
                  }
                  className="rounded border-slate-300"
                />
                <span>Isi kolom Nomor Token otomatis jika tersedia</span>
              </label>
            </div>
          </div>
        )}

        {/* Batch Progress Banner */}
        {batchProgress?.active && (
          <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Loader2 size={18} className="animate-spin text-blue-600" />
              <div className="text-xs">
                <p className="font-bold text-blue-900 tabular-nums">
                  Memproses Kartu {batchProgress.current} / {batchProgress.total} ({Math.round((batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%)
                </p>
                <p className="text-blue-700">Peserta: {batchProgress.currentName}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                cancelBatchRef.current = true;
              }}
              className="px-3 py-1.5 bg-white border border-blue-300 text-blue-800 rounded-lg text-xs font-semibold hover:bg-blue-100 cursor-pointer flex items-center gap-1"
            >
              <X size={13} />
              <span>Batalkan</span>
            </button>
          </div>
        )}
      </div>

      {/* Interactive Split Workspace: Left = Active Preview (210x160mm), Right = Filtered Participant Queue */}
      {filteredCards.length === 0 ? (
        <div className="bg-white p-10 rounded-2xl border border-slate-200 text-center text-xs text-slate-500 no-print">
          Tidak ada peserta aktif yang cocok dengan filter jenjang/kelas saat ini.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 no-print">
          {/* Live Interactive 210x160mm Preview */}
          <div className="xl:col-span-8 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            {activePreviewCard && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: activePreviewCard.theme.primary }}
                      />
                      <h3 className="text-sm sm:text-base font-bold text-slate-900">
                        {activePreviewCard.nama}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                      {activePreviewCard.jenjangKelasLabel} · NISN {activePreviewCard.nisn} · NOPDKT{' '}
                      {activePreviewCard.nopdkt} · {activePreviewCard.rows.length} Mapel
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                      {[
                        { id: 'both', label: 'Depan & Belakang' },
                        { id: 'front', label: 'Depan' },
                        { id: 'back', label: 'Belakang' },
                      ].map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setViewSide(v.id as KartuUjianViewSide)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                            viewSide === v.id
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDownloadSingle(activePreviewCard, 'pdf')}
                      disabled={isExportingSingle || Boolean(batchProgress?.active)}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                    >
                      <Download size={13} />
                      <span>PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadSingle(activePreviewCard, 'jpg')}
                      disabled={isExportingSingle || Boolean(batchProgress?.active)}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                    >
                      <ImageIcon size={13} />
                      <span>JPG</span>
                    </button>
                  </div>
                </div>

                <div className="bg-slate-50/80 p-2 sm:p-4 rounded-xl border border-slate-200">
                  <ScaledKartuUjianPreview
                    data={activePreviewCard}
                    config={config}
                    photoDataUrl={previewPhotoDataUrl}
                    logoDataUrl={logoDataUrl}
                    viewSide={viewSide}
                  />
                </div>
              </>
            )}
          </div>

          {/* Participant List with Per-Student Quick Actions */}
          <div className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col max-h-[760px]">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Daftar Peserta Terfilter</h3>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {filteredCards.length} peserta siap diproses
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleBatchDownloadSeparateFiles('jpg')}
                disabled={filteredCards.length === 0 || Boolean(batchProgress?.active)}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-semibold cursor-pointer"
                title="Download JPG per siswa"
              >
                Batch JPG
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filteredCards.map((card, idx) => {
                const isSelected = activePreviewCard?.id === card.id;
                return (
                  <div
                    key={card.id || idx}
                    className={`p-3 flex items-center justify-between gap-2 transition ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedStudentId(card.id)}
                      className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <span
                        className="w-7 h-7 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums"
                        style={{ backgroundColor: card.theme.primary }}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{card.nama}</p>
                        <p className="text-[11px] text-slate-500 truncate tabular-nums">
                          {card.jenjangKelasLabel} · {card.nisn}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono truncate">
                          NOPDKT {card.nopdkt} · Sandi: {card.kataSandi}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedStudentId(card.id)}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                        title="Lihat Pratinjau"
                      >
                        <Eye size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSingle(card, 'pdf')}
                        disabled={isExportingSingle || Boolean(batchProgress?.active)}
                        className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-bold cursor-pointer"
                        title={`Unduh ${formatKartuUjianFilename(card, 'pdf')}`}
                      >
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSingle(card, 'jpg')}
                        disabled={isExportingSingle || Boolean(batchProgress?.active)}
                        className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                        title={`Unduh ${formatKartuUjianFilename(card, 'jpg')}`}
                      >
                        JPG
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Off-Screen Capture Staging (Exact 210x160mm rendered on demand for single/batch export) */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-99999px',
          top: 0,
          pointerEvents: 'none',
          opacity: 1,
          zIndex: -1,
        }}
      >
        {stagingPayload && (
          <KartuUjianCard
            ref={stagingCardRef}
            data={stagingPayload.data}
            config={config}
            photoDataUrl={stagingPayload.photoDataUrl}
            logoDataUrl={logoDataUrl}
            viewSide="both"
          />
        )}
      </div>

      {/* Hidden Print-Only Batch Sheets (Exact 210x160mm per page on window.print()) */}
      <div id="printable-area" className="hidden print:block kartu-ujian-print-batch">
        {filteredCards.map((card, idx) => (
          <div key={`print-${card.id}-${idx}`} className="kartu-ujian-print-sheet">
            <KartuUjianCard
              data={card}
              config={config}
              photoDataUrl={printPhotoMap[card.id] || ''}
              logoDataUrl={logoDataUrl}
              viewSide="both"
            />
          </div>
        ))}
      </div>
    </div>
  );
}
