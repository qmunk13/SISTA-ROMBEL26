import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CreditCard,
  Download,
  Image as ImageIcon,
  Loader2,
  Printer,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { db } from '../../data/db';
import { useStore } from '../../store';
import { AuthService } from '../../services/authService';
import { triggerPrint } from '../../lib/utils';
import {
  buildKartuUjianStudentData,
  DEFAULT_KARTU_UJIAN_CONFIG,
  downloadSingleKartuUjianJpg,
  downloadSingleKartuUjianPdf,
  KartuUjianConfig,
  preloadImageAsDataUrl,
} from '../../lib/kartuUjianEngine';
import {
  KartuUjianCard,
  KartuUjianViewSide,
  ScaledKartuUjianPreview,
} from './KartuUjianCard';

interface KartuUjianStudentWidgetProps {
  student: any;
  ujianList: any[];
}

export default function KartuUjianStudentWidget({
  student,
  ujianList,
}: KartuUjianStudentWidgetProps) {
  const { settings } = useStore();
  const [isExpanded, setIsExpanded] = useState(true);
  const [viewSide, setViewSide] = useState<KartuUjianViewSide>('both');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [usersRefreshTick, setUsersRefreshTick] = useState(0);
  const [isExporting, setIsExporting] = useState<'pdf' | 'jpg' | null>(null);

  const exportCardRef = useRef<HTMLDivElement>(null);

  const config: KartuUjianConfig = useMemo(
    () => ({
      ...DEFAULT_KARTU_UJIAN_CONFIG,
      semester: String(settings?.semester || 'GANJIL').toUpperCase(),
      tahunAjaran: String(settings?.tahunPelajaran || '2026/2027'),
    }),
    [settings?.semester, settings?.tahunPelajaran]
  );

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

  const cardData = useMemo(() => {
    return buildKartuUjianStudentData(student, ujianList, usersPool, config);
  }, [student, ujianList, usersPool, config]);

  useEffect(() => {
    let cancelled = false;
    if (!cardData.photoUrl) {
      setPhotoDataUrl('');
      return;
    }
    preloadImageAsDataUrl(cardData.photoUrl).then((d) => {
      if (!cancelled) setPhotoDataUrl(d);
    });
    return () => {
      cancelled = true;
    };
  }, [cardData.id, cardData.photoUrl]);

  const handleDownload = async (format: 'pdf' | 'jpg') => {
    if (!exportCardRef.current || isExporting) return;
    setIsExporting(format);
    try {
      if (format === 'pdf') {
        await downloadSingleKartuUjianPdf(exportCardRef.current, cardData);
      } else {
        await downloadSingleKartuUjianJpg(exportCardRef.current, cardData);
      }
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Mengunduh Kartu Ujian',
        text: err?.message || 'Silakan coba kembali beberapa saat lagi.',
      });
    } finally {
      setIsExporting(null);
    }
  };

  return (
    <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs"
            style={{ backgroundColor: cardData.theme.primary }}
          >
            <CreditCard size={18} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Kartu Peserta Ujian (Depan &amp; Belakang)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {cardData.jenjangKelasLabel} · NISN {cardData.nisn} · NOPDKT {cardData.nopdkt}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => handleDownload('pdf')}
            disabled={Boolean(isExporting)}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5"
          >
            {isExporting === 'pdf' ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Download size={14} />
            )}
            <span>Download PDF</span>
          </button>

          <button
            type="button"
            onClick={() => handleDownload('jpg')}
            disabled={Boolean(isExporting)}
            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5"
          >
            {isExporting === 'jpg' ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <ImageIcon size={14} />
            )}
            <span>Download JPG</span>
          </button>

          <button
            type="button"
            onClick={triggerPrint}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5"
          >
            <Printer size={14} />
            <span>Cetak</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1"
            aria-label={isExpanded ? 'Sembunyikan kartu' : 'Tampilkan kartu'}
          >
            {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="space-y-3 pt-2 border-t border-slate-100 no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {[
                { id: 'both', label: 'Depan & Belakang (210×160 mm)' },
                { id: 'front', label: 'Sisi Depan' },
                { id: 'back', label: 'Sisi Belakang' },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setViewSide(v.id as KartuUjianViewSide)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    viewSide === v.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500">
              Ukuran cetak standar: 210 mm × 160 mm
            </span>
          </div>

          <div className="bg-slate-50 p-2 sm:p-4 rounded-xl border border-slate-200">
            <ScaledKartuUjianPreview
              data={cardData}
              config={config}
              photoDataUrl={photoDataUrl}
              logoDataUrl={logoDataUrl}
              viewSide={viewSide}
            />
          </div>
        </div>
      )}

      {/* Off-screen full-size 210x160mm target for PDF/JPG capture */}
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
        <KartuUjianCard
          ref={exportCardRef}
          data={cardData}
          config={config}
          photoDataUrl={photoDataUrl}
          logoDataUrl={logoDataUrl}
          viewSide="both"
        />
      </div>

      {/* Print-only crisp 210x160mm page */}
      <div id="printable-area" className="hidden print:block kartu-ujian-print-batch">
        <div className="kartu-ujian-print-sheet">
          <KartuUjianCard
            data={cardData}
            config={config}
            photoDataUrl={photoDataUrl}
            logoDataUrl={logoDataUrl}
            viewSide="both"
          />
        </div>
      </div>
    </div>
  );
}
