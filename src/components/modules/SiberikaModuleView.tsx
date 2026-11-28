import React, { useState, useEffect, useMemo } from 'react';
import { 
  Building2, Compass, Network, Award, CheckSquare, Stethoscope, 
  ShoppingBag, UtensilsCrossed, CalendarDays, MessageSquare, 
  FileText, Users, Eye, Flag, Gift, AlertCircle, Inbox, Coins, 
  Megaphone, Image, FileDown, Camera, DatabaseBackup, Plus, 
  Search, CheckCircle2, Download, Printer, ShieldCheck, HeartHandshake,
  Layers, Table, Save, X, Edit3, Trash2
} from 'lucide-react';
import Swal from 'sweetalert2';
import { findSiberikaMenuById } from '../../data/siberikaMenuData';
import { MASTER_TABLES_151 } from '../../data/masterDatabase137';
import { db } from '../../data/db';
import { useStore } from '../../store';
import StrukturOrganisasiView from './StrukturOrganisasiView';
import JadwalPiketModule from './JadwalPiketModule';

const MODULE_SUB_SHEET_MAP: Record<string, { sheet: string; dbKey: string }> = {
  // 8. Kesiswaan (submenus handled by SiberikaModuleView)
  'kesiswaan:jadwal-mpls': { sheet: 'MPLS', dbKey: 'mpls' },
  'kesiswaan:materi-mpls': { sheet: 'MPLS', dbKey: 'mpls' },
  'kesiswaan:kehadiran-mpls': { sheet: 'MPLS', dbKey: 'mpls' },
  'kesiswaan:evaluasi-mpls': { sheet: 'MPLS', dbKey: 'mpls' },
  'kesiswaan:pengumuman-keluarga': { sheet: 'PENGUMUMAN_KELUARGA', dbKey: 'pengumuman_keluarga' },
  'kesiswaan:catatan-khusus': { sheet: 'CATATAN_KHUSUS_SISWA', dbKey: 'catatan_khusus_siswa' },
  // 9. Monitoring & Supervisi
  'monitoring-supervisi:jadwal-supervisi': { sheet: 'MONITORING_SUPERVISI', dbKey: 'monitoring_supervisi' },
  'monitoring-supervisi:instrumen-supervisi': { sheet: 'MONITORING_SUPERVISI', dbKey: 'monitoring_supervisi' },
  'monitoring-supervisi:hasil-penilaian': { sheet: 'MONITORING_SUPERVISI', dbKey: 'monitoring_supervisi' },
  'monitoring-supervisi:rekomendasi': { sheet: 'MONITORING_SUPERVISI', dbKey: 'monitoring_supervisi' },
  // 10. Penjaminan Mutu Internal
  'penjaminan-mutu:rapor-mutu': { sheet: 'PENJAMINAN_MUTU', dbKey: 'penjaminan_mutu' },
  'penjaminan-mutu:eds': { sheet: 'PENJAMINAN_MUTU_AUDIT', dbKey: 'penjaminan_mutu_audit' },
  'penjaminan-mutu:audit-internal': { sheet: 'PENJAMINAN_MUTU_AUDIT', dbKey: 'penjaminan_mutu_audit' },
  'penjaminan-mutu:rencana-mutu': { sheet: 'PENJAMINAN_MUTU', dbKey: 'penjaminan_mutu' },
  // 14. Akreditasi
  'akreditasi:instrumen': { sheet: 'AKREDITASI', dbKey: 'akreditasi' },
  'akreditasi:upload': { sheet: 'AKREDITASI', dbKey: 'akreditasi' },
  'akreditasi:penilaian': { sheet: 'AKREDITASI', dbKey: 'akreditasi' },
  'akreditasi:status': { sheet: 'AKREDITASI', dbKey: 'akreditasi' },
  // 15. UKS
  'uks:rekam-medis': { sheet: 'UKS_REKAM_MEDIS', dbKey: 'uks_rekam_medis' },
  'uks:stok-obat': { sheet: 'UKS_STOK_OBAT', dbKey: 'uks_stok_obat' },
  'uks:pemeriksaan-fasilitas': { sheet: 'UKS_PEMERIKSAAN_FASILITAS', dbKey: 'uks_pemeriksaan_fasilitas' },
  'uks:rujukan-puskesmas': { sheet: 'UKS_RUJUKAN_PUSKESMAS', dbKey: 'uks_rujukan_puskesmas' },
  // 16. Koperasi
  'koperasi:katalog-produk': { sheet: 'KOPERASI_KATALOG', dbKey: 'koperasi_katalog' },
  'koperasi:penjualan-kasir': { sheet: 'KOPERASI', dbKey: 'koperasi' },
  'koperasi:simpan-pinjam': { sheet: 'KOPERASI_SIMPAN_PINJAM', dbKey: 'koperasi_simpan_pinjam' },
  'koperasi:laporan-shu': { sheet: 'KOPERASI', dbKey: 'koperasi' },
  // 17. Kantin
  'kantin:menu-stok': { sheet: 'KANTIN_MENU', dbKey: 'kantin_menu' },
  'kantin:penjualan': { sheet: 'KANTIN', dbKey: 'kantin' },
  'kantin:laporan': { sheet: 'KANTIN', dbKey: 'kantin' },
  // 19. Manajemen Rapat
  'manajemen-rapat:jadwal': { sheet: 'RAPAT', dbKey: 'manajemen_rapat' },
  'manajemen-rapat:notulen': { sheet: 'RAPAT', dbKey: 'manajemen_rapat' },
  'manajemen-rapat:presensi': { sheet: 'RAPAT_PRESENSI', dbKey: 'rapat_presensi' },
  'manajemen-rapat:follow-up': { sheet: 'RAPAT', dbKey: 'manajemen_rapat' },
  // 20. Organisasi Siswa
  'organisasi-siswa:struktur-osis': { sheet: 'ORGANISASI_SISWA', dbKey: 'organisasi_siswa' },
  'organisasi-siswa:proker': { sheet: 'PROGRAM_KERJA_OSIS', dbKey: 'program_kerja_osis' },
  'organisasi-siswa:anggaran': { sheet: 'PROGRAM_KERJA_OSIS', dbKey: 'program_kerja_osis' },
  'organisasi-siswa:lpj': { sheet: 'PROGRAM_KERJA_OSIS', dbKey: 'program_kerja_osis' },
  // 22. Komite Sekolah
  'komite-sekolah:pengurus': { sheet: 'KOMITE_SEKOLAH', dbKey: 'komite_sekolah' },
  'komite-sekolah:aspirasi': { sheet: 'KOMITE_ASPIRASI', dbKey: 'komite_aspirasi' },
  'komite-sekolah:kemitraan': { sheet: 'KOMITE_ASPIRASI', dbKey: 'komite_aspirasi' },
  'komite-sekolah:laporan': { sheet: 'KOMITE_SEKOLAH', dbKey: 'komite_sekolah' },
  // 28. Turnamen Edukatif
  'turnamen-edukatif:jadwal': { sheet: 'TURNAMEN_EDUKATIF', dbKey: 'turnamen_edukatif' },
  'turnamen-edukatif:bagan': { sheet: 'TURNAMEN_EDUKATIF', dbKey: 'turnamen_edukatif' },
  'turnamen-edukatif:skor': { sheet: 'TURNAMEN_EDUKATIF', dbKey: 'turnamen_edukatif' },
  'turnamen-edukatif:juara': { sheet: 'TURNAMEN_EDUKATIF', dbKey: 'turnamen_edukatif' },
  // 31. Pengaduan
  'pengaduan:pesan-masuk': { sheet: 'PENGADUAN', dbKey: 'pengaduan' },
  'pengaduan:tindak-lanjut': { sheet: 'PENGADUAN', dbKey: 'pengaduan' },
  'pengaduan:arsip': { sheet: 'PENGADUAN', dbKey: 'pengaduan' },
  // 32. Donasi & Wakaf
  'donasi-wakaf:wakaf-sarana': { sheet: 'DONASI_WAKAF', dbKey: 'donasi_wakaf' },
  'donasi-wakaf:infaq-digital': { sheet: 'DONASI_WAKAF', dbKey: 'donasi_wakaf' },
  'donasi-wakaf:rekap-donatur': { sheet: 'DONASI_WAKAF', dbKey: 'donasi_wakaf' },
  'donasi-wakaf:laporan': { sheet: 'DONASI_WAKAF', dbKey: 'donasi_wakaf' }
};

interface SiberikaModuleViewProps {
  moduleId: string;
  subTabId?: string;
  onNavigateTab?: (tab: string, subTab?: string) => void;
}

export default function SiberikaModuleView({ moduleId, subTabId, onNavigateTab }: SiberikaModuleViewProps) {
  const menuInfo = findSiberikaMenuById(moduleId);
  const { settings } = useStore();

  // 1. STRUKTUR ORGANISASI (Dedicated 3D + Photos + CRUD Input)
  if (moduleId === 'struktur-organisasi') {
    return <StrukturOrganisasiView initialSubTab={subTabId} />;
  }

  // 2. JADWAL PIKET (Dedicated Multi-Tab Guru, Siswa, Pos Gerbang)
  if (moduleId === 'jadwal-piket') {
    return <JadwalPiketModule initialSubTab={subTabId} />;
  }

  // 3. PROFIL SEKOLAH (Live from Konfigurasi Profil & Identitas Lembaga + useStore settings)
  if (moduleId === 'profil-sekolah') {
    const profilSaved = (db.getSingle<any>('profil_sekolah') || {}) as any;
    const st = settings as any;
    const mergedProfil = {
      schoolName: profilSaved.schoolName || st.schoolName || st.namaSekolah || 'Rombel Karang Taruna Tambora (KTCT)',
      appName: profilSaved.appName || st.appName || '',
      npsn: profilSaved.npsn || st.npsn || '-',
      jenjang: profilSaved.jenjang || st.jenjang || 'Pendidikan Kesetaraan / Inklusif',
      statusSekolah: profilSaved.statusSekolah || st.statusSekolah || '-',
      principalName: profilSaved.principalName || st.principalName || st.schoolPrincipal || st.kepalaSekolah || '-',
      principalNip: profilSaved.principalNip || st.principalNip || '-',
      bendaharaName: profilSaved.bendaharaName || st.bendaharaName || '-',
      operatorName: profilSaved.operatorName || st.operatorName || '-',
      tahunPelajaran: profilSaved.tahunPelajaran || st.tahunPelajaran || '2026/2027',
      semester: profilSaved.semester || st.semester || 'Ganjil',
      schoolAddress: profilSaved.schoolAddress || st.schoolAddress || st.alamat || '',
      city: profilSaved.city || st.city || st.kabupaten || '',
      province: profilSaved.province || st.province || st.provinsi || '',
      postalCode: profilSaved.postalCode || st.postalCode || st.kodePos || '',
      schoolEmail: profilSaved.schoolEmail || st.schoolEmail || st.email || '-',
      schoolPhone: profilSaved.schoolPhone || st.schoolPhone || st.telepon || st.kontak || '-',
      schoolWebsite: profilSaved.schoolWebsite || st.schoolWebsite || st.website || '-',
    };
    const alamatGabungan = [
      mergedProfil.schoolAddress,
      st.desa,
      st.kecamatan,
      mergedProfil.city,
      mergedProfil.province,
      mergedProfil.postalCode
    ]
      .filter(Boolean)
      .join(', ');
    return (
      <div className="space-y-6 w-full animate-in fade-in pb-16">
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shadow-2xs">
              <Building2 size={24} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900">Profil Satuan Pendidikan</h1>
              <p className="text-xs text-slate-500 font-medium">Data pokok kelembagaan, NPSN, Pejabat Penandatangan, dan Kontak Resmi dari Konfigurasi Pengaturan.</p>
            </div>
          </div>
          <button
            onClick={() => onNavigateTab ? onNavigateTab('pengaturan', 'profil-npsn') : null}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
          >
            Edit di Menu Pengaturan &rarr;
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider pb-2 border-b border-slate-100">
              Identitas Satuan Pendidikan
            </h2>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Nama Resmi Lembaga:</span>
                <span className="font-bold text-slate-900 text-right">{mergedProfil.schoolName}</span>
              </div>
              {mergedProfil.appName && (
                <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                  <span className="text-slate-500">Nama Singkat / Brand:</span>
                  <span className="font-bold text-slate-800 text-right">{mergedProfil.appName}</span>
                </div>
              )}
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">NPSN:</span>
                <span className="font-mono font-bold text-indigo-600">{mergedProfil.npsn}</span>
              </div>
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Jenjang &amp; Akreditasi:</span>
                <span className="font-bold text-slate-800 text-right">{mergedProfil.jenjang} ({mergedProfil.statusSekolah})</span>
              </div>
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Pimpinan / Kepala Lembaga:</span>
                <span className="font-bold text-slate-800 text-right">{mergedProfil.principalName} {mergedProfil.principalNip && mergedProfil.principalNip !== '-' ? `(NIP: ${mergedProfil.principalNip})` : ''}</span>
              </div>
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Bendahara / Operator:</span>
                <span className="font-semibold text-slate-700 text-right">{mergedProfil.bendaharaName} / {mergedProfil.operatorName}</span>
              </div>
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Tahun Pelajaran &amp; Semester:</span>
                <span className="font-bold text-slate-900">{mergedProfil.tahunPelajaran} ({mergedProfil.semester})</span>
              </div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-sm font-black text-slate-900 uppercase tracking-wider pb-2 border-b border-slate-100">
              Alamat &amp; Kontak Resmi
            </h2>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500 shrink-0">Alamat Lengkap:</span>
                <span className="font-semibold text-slate-800 text-right max-w-xs">{alamatGabungan || '-'}</span>
              </div>
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Kota / Provinsi:</span>
                <span className="font-semibold text-slate-800 text-right">{[mergedProfil.city, mergedProfil.province, mergedProfil.postalCode].filter(Boolean).join(', ') || '-'}</span>
              </div>
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Email Resmi:</span>
                <span className="font-mono font-bold text-indigo-600">{mergedProfil.schoolEmail}</span>
              </div>
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Nomor Telepon / WA:</span>
                <span className="font-mono font-semibold text-slate-800">{mergedProfil.schoolPhone}</span>
              </div>
              <div className="flex justify-between gap-3 py-1 border-b border-slate-50">
                <span className="text-slate-500">Website Resmi:</span>
                <span className="font-mono text-indigo-600 font-semibold">{mergedProfil.schoolWebsite}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 4. VISI MISI
  if (moduleId === 'visi-misi') {
    const webCfg = (db.getSingle<any>('web_config') || {}) as any;
    const visiText = webCfg.visi || (settings as any).visi || 'Terwujudnya Lulusan yang Berakhlak Mulia, Cerdas, Terampil, Mandiri, Berwawasan Global, dan Berakar pada Karakter Bangsa.';
    const misiRaw = webCfg.misi || (settings as any).misi || '';
    const misiItems = misiRaw
      ? String(misiRaw).split(/\r?\n/).map(s => s.trim()).filter(Boolean)
      : [
          'Menyelenggarakan pembelajaran berkualitas yang berpusat pada potensi unik setiap peserta didik.',
          'Menumbuhkan budaya literasi, numerasi, dan kecakapan digital yang adaptif terhadap era Society 5.0.',
          'Membangun iklim sekolah yang aman, inklusif, toleran, dan bebas dari segala bentuk perundungan.',
          'Menjalin kemitraan sinergis dengan orang tua, masyarakat, dan dunia usaha untuk membekali kemandirian wirausaha.'
        ];

    return (
      <div className="space-y-6 w-full animate-in fade-in pb-16">
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shadow-2xs">
              <Compass size={24} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900">Visi & Misi Satuan Pendidikan</h1>
              <p className="text-xs text-slate-500 font-medium">Arah haluan strategis dan komitmen penyelenggaraan pendidikan berkualitas.</p>
            </div>
          </div>
          <button
            onClick={() => onNavigateTab ? onNavigateTab('pengaturan', 'profil-npsn') : null}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
          >
            Sesuaikan di Pengaturan &rarr;
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-gradient-to-br from-emerald-800 to-teal-900 text-white p-8 rounded-3xl shadow-xl space-y-4">
            <span className="px-3 py-1 bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 rounded-full text-[10px] font-black uppercase tracking-wider">
              VISI SATUAN PENDIDIKAN
            </span>
            <blockquote className="text-lg sm:text-xl font-black leading-relaxed">
              "{visiText}"
            </blockquote>
            <p className="text-xs text-emerald-200 pt-2 border-t border-emerald-700/60">
              Satuan Pendidikan: <strong className="text-white">{settings.schoolName || 'Rombel KTCT Tambora'}</strong>
            </p>
          </div>

          <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <span className="text-[10px] font-black uppercase tracking-wider text-teal-700 bg-teal-50 px-2.5 py-1 rounded-md border border-teal-200">
              MISI SEKOLAH
            </span>
            <ul className="text-xs text-slate-700 space-y-2.5 list-disc pl-4 font-medium leading-relaxed">
              {misiItems.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    );
  }

  // 5. UKS (USAHA KESEHATAN SEKOLAH) - Live counts + interactive workspace (NO hardcoded mock stats)
  if (moduleId === 'uks') {
    const rekamCount = ((db.get('UKS_REKAM_MEDIS') as any[]) || []).length;
    const obatCount = ((db.get('UKS_STOK_OBAT') as any[]) || []).length;
    const rujukanCount = ((db.get('UKS_RUJUKAN_PUSKESMAS') as any[]) || []).length;

    return (
      <div className="space-y-6 w-full animate-in fade-in">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-2xs">
            <p className="text-xs font-bold text-slate-500 uppercase">Rekam Medis Siswa</p>
            <p className="text-2xl font-black text-rose-600 mt-1">{rekamCount} Kasus</p>
            <p className="text-[10px] text-slate-400 mt-1">Tercatat pada Sheet UKS_REKAM_MEDIS</p>
          </div>
          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-2xs">
            <p className="text-xs font-bold text-slate-500 uppercase">Stok Obat-Obatan P3K</p>
            <p className="text-2xl font-black text-emerald-600 mt-1">{obatCount} Jenis</p>
            <p className="text-[10px] text-slate-400 mt-1">Tercatat pada Sheet UKS_STOK_OBAT</p>
          </div>
          <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-2xs">
            <p className="text-xs font-bold text-slate-500 uppercase">Rujukan Puskesmas</p>
            <p className="text-2xl font-black text-indigo-600 mt-1">{rujukanCount} Rujukan</p>
            <p className="text-[10px] text-slate-400 mt-1">Tercatat pada Sheet UKS_RUJUKAN_PUSKESMAS</p>
          </div>
        </div>
        <GenericInteractiveModuleView moduleId={moduleId} subTabId={subTabId} menuInfo={menuInfo} onNavigateTab={onNavigateTab} />
      </div>
    );
  }

  // 6. DEFAULT WORKSPACE WITH ACTUAL FUNCTIONAL SUBTABS & DATA TABLE
  return <GenericInteractiveModuleView moduleId={moduleId} subTabId={subTabId} menuInfo={menuInfo} onNavigateTab={onNavigateTab} />;
}

// Universal Component that renders actual functional subtab workspaces with data tables and spreadsheet export
function GenericInteractiveModuleView({
  moduleId,
  subTabId,
  menuInfo,
  onNavigateTab
}: {
  moduleId: string;
  subTabId?: string;
  menuInfo: any;
  onNavigateTab?: (tab: string, subTab?: string) => void;
}) {
  const { settings } = useStore();
  const subMenus = menuInfo?.subMenus || [];
  const [activeSub, setActiveSub] = useState<string>(() => {
    if (subTabId && subMenus.some((s: any) => s.id === subTabId)) return subTabId;
    return subMenus[0]?.id || 'ringkasan';
  });

  useEffect(() => {
    if (subTabId && subMenus.some((s: any) => s.id === subTabId)) {
      setActiveSub(subTabId);
    } else if (subMenus[0]?.id) {
      setActiveSub(subMenus[0].id);
    }
  }, [subTabId, moduleId]);

  const activeSubInfo = useMemo(() => {
    return subMenus.find((s: any) => s.id === activeSub) || subMenus[0];
  }, [subMenus, activeSub]);

  const sheetMeta = useMemo(() => {
    const mapped = MODULE_SUB_SHEET_MAP[`${moduleId}:${activeSub}`];
    if (mapped) {
      const schema = MASTER_TABLES_151.find(t => t.name === mapped.sheet);
      return {
        sheetName: mapped.sheet,
        dbKey: mapped.dbKey,
        primaryKey: schema?.primaryKey || 'ID',
        headers: schema?.headers || ['ID', 'Tanggal', 'Judul_Aktivitas', 'PenanggungJawab', 'Uraian_Keterangan', 'Kategori', 'Status', 'CreatedAt'],
        description: schema?.description || ''
      };
    }
    const raw = `${moduleId}_${activeSub}`.replace(/[^a-zA-Z0-9_]/g, '_').toUpperCase().slice(0, 30);
    const schema = MASTER_TABLES_151.find(t => t.name === raw);
    return {
      sheetName: raw,
      dbKey: schema ? raw.toLowerCase() : raw,
      primaryKey: schema?.primaryKey || 'ID',
      headers: schema?.headers || ['ID', 'Tanggal', 'Judul_Aktivitas', 'PenanggungJawab', 'Uraian_Keterangan', 'Kategori', 'Status', 'CreatedAt'],
      description: schema?.description || ''
    };
  }, [moduleId, activeSub]);

  const sheetName = sheetMeta.sheetName;
  const dbKey = sheetMeta.dbKey;
  const sheetHeaders = sheetMeta.headers;

  const readStoredList = () => {
    try {
      const fromKey = db.get(dbKey);
      if (Array.isArray(fromKey) && fromKey.length > 0) return fromKey;
      const fromSheet = db.get(sheetName);
      if (Array.isArray(fromSheet) && fromSheet.length > 0) return fromSheet;
      const fromModule = db.get(`${moduleId}_data`);
      if (Array.isArray(fromModule) && fromModule.length > 0) return fromModule;
    } catch {}
    return [];
  };

  // Data persistence for this module - reloaded whenever sheetName/dbKey changes
  const [dataList, setDataList] = useState<any[]>(readStoredList);

  useEffect(() => {
    setDataList(readStoredList());
  }, [sheetName, dbKey, moduleId]);

  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formJudul, setFormJudul] = useState('');
  const [formPJ, setFormPJ] = useState('');
  const [formUraian, setFormUraian] = useState('');
  const [formStatus, setFormStatus] = useState('Aktif');

  const saveData = (items: any[]) => {
    setDataList(items);
    db.set(dbKey, items);
    if (sheetName !== dbKey) {
      db.set(sheetName, items, { skipPush: true });
    }
  };

  const getRowDisplayTitle = (item: any) =>
    item.Judul_Aktivitas || item.Judul || item.JudulRapat || item.NamaKegiatan || item.NamaProduk || item.NamaMenu || item.NamaObat || item.NamaProgram || item.NamaTurnamen || item.TopikAspirasi || item.KategoriProgram || item.StandarSNP || item.Kriteria || item.Komponen || item.Keluhan || item.NamaPengurus || '-';

  const getRowDisplayPJ = (item: any) =>
    item.PenanggungJawab || item.NamaGuru || item.Pembina || item.Petugas || item.PetugasPemeriksa || item.Auditor || item.Pelapor || item.NamaDonatur || item.NamaOrtu_Masyarakat || item.Pengurus || 'Staf Koordinator';

  const getRowDisplayDesc = (item: any) =>
    item.Uraian_Keterangan || item.Keterangan || item.Deskripsi || item.UraianCatatan || item.TemuanAudit || item.Temuan || item.Catatan || item.Usulan_Masukan || item.TindakLanjut || '-';

  const getRowDisplayDate = (item: any) =>
    item.Tanggal || item.TanggalAudit || item.TanggalPelaksanaan || item.CreatedAt?.slice(0, 10) || '-';

  const getRowDisplayId = (item: any) =>
    item.ID || item[sheetMeta.primaryKey] || item.id || '-';

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formJudul.trim()) {
      Swal.fire('Error', 'Judul Aktivitas wajib diisi.', 'error');
      return;
    }
    const recId = `REC-${String(Date.now()).slice(-6)}`;
    const todayStr = new Date().toISOString().slice(0, 10);
    const judulVal = formJudul.trim();
    const pjVal = formPJ.trim() || 'Staf Koordinator';
    const uraianVal = formUraian.trim() || 'Catatan terdata di sistem.';

    const newItem: Record<string, any> = {
      ID: recId,
      [sheetMeta.primaryKey]: recId,
      Tanggal: todayStr,
      Judul_Aktivitas: judulVal,
      PenanggungJawab: pjVal,
      Uraian_Keterangan: uraianVal,
      Kategori: menuInfo?.category || activeSubInfo?.label || 'Operasional',
      Status: formStatus,
      CreatedAt: new Date().toISOString(),
      SubModul: activeSub
    };

    // Map values to official schema headers so CSV & Google Sheet sync match exact columns
    sheetHeaders.forEach((h) => {
      if (newItem[h] !== undefined) return;
      const hl = h.toLowerCase();
      if (hl.includes('tanggal')) newItem[h] = todayStr;
      else if (hl.includes('judul') || hl.includes('nama') || hl.includes('topik') || hl.includes('kriteria') || hl.includes('aspek') || hl.includes('komponen') || hl.includes('program') || hl.includes('keluhan')) newItem[h] = judulVal;
      else if (hl.includes('penanggung') || hl.includes('petugas') || hl.includes('pemeriksa') || hl.includes('auditor') || hl.includes('pemimpin') || hl.includes('pelapor') || hl.includes('supplier') || hl.includes('donatur') || hl.includes('guru')) newItem[h] = pjVal;
      else if (hl.includes('uraian') || hl.includes('keterangan') || hl.includes('deskripsi') || hl.includes('temuan') || hl.includes('catatan') || hl.includes('usulan') || hl.includes('tindak') || hl.includes('rekomendasi') || hl.includes('checklist')) newItem[h] = uraianVal;
      else if (hl.includes('status')) newItem[h] = formStatus;
      else if (hl === 'tahunajaran') newItem[h] = settings?.tahunPelajaran || '2026/2027';
      else if (hl === 'updatedat') newItem[h] = new Date().toISOString();
    });

    saveData([newItem, ...dataList]);
    setIsModalOpen(false);
    setFormJudul('');
    setFormPJ('');
    setFormUraian('');
    Swal.fire('Tersimpan!', `Data untuk ${activeSubInfo?.label} berhasil disimpan ke Sheet ${sheetName}.`, 'success');
  };

  const handleExportSpreadsheet = () => {
    const csvContent = [
      sheetHeaders.join(','),
      ...dataList.map(item => sheetHeaders.map(h => `"${String(item[h] ?? '-').replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${sheetName}_KTCT_TAMBORA_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    Swal.fire('Terekspor!', `Format Google Spreadsheet untuk Sheet "${sheetName}" berhasil diunduh.`, 'success');
  };

  const filteredItems = useMemo(() => {
    return dataList.filter(d => {
      const q = searchQuery.toLowerCase().trim();
      if (!q) return true;
      return (
        getRowDisplayTitle(d).toLowerCase().includes(q) ||
        getRowDisplayPJ(d).toLowerCase().includes(q) ||
        getRowDisplayDesc(d).toLowerCase().includes(q)
      );
    });
  }, [dataList, searchQuery]);

  return (
    <div className="space-y-6 w-full animate-in fade-in pb-16">
      {/* Module Title Banner */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shadow-2xs shrink-0">
            <Layers size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                MODUL #{menuInfo?.no || '-'}
              </span>
              <span className="text-xs text-slate-400 font-bold">&bull; {menuInfo?.category || 'Sistem Terpadu'}</span>
              <span className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                Sheet: {sheetName}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-0.5">
              {menuInfo?.label || moduleId}
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {sheetMeta.description || menuInfo?.description || 'Modul terintegrasi aplikasi ERP Rombel KTCT Tambora.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-auto">
          <button
            onClick={() => setIsModalOpen(true)}
            className="flex-1 sm:flex-initial px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
          >
            <Plus size={14} />
            <span>+ Tambah Catatan</span>
          </button>
          <button
            onClick={handleExportSpreadsheet}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            title="Unduh template Google Spreadsheet"
          >
            <Download size={14} className="text-emerald-600" />
            <span className="hidden sm:inline">Format Sheet</span>
          </button>
        </div>
      </div>

      {/* Sub-menu Tabs Selector */}
      {subMenus.length > 0 && (
        <div className="bg-white p-2 rounded-2xl border border-slate-200 shadow-xs flex items-center gap-1.5 overflow-x-auto scrollbar-none no-print">
          {subMenus.map((sub: any, sIdx: number) => {
            const isActive = activeSub === sub.id;
            return (
              <button
                key={`siberika-sub-${sub.id}-${sIdx}`}
                onClick={() => setActiveSub(sub.id)}
                className={`flex-1 min-w-[170px] px-3.5 py-2.5 rounded-xl font-bold text-xs transition cursor-pointer text-left flex items-center justify-between ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-transparent hover:bg-slate-50 text-slate-700'
                }`}
              >
                <span className="truncate">{sub.label}</span>
                {isActive && <CheckCircle2 size={13} className="shrink-0 text-white" />}
              </button>
            );
          })}
        </div>
      )}

      {/* Real Functional Workspace Table for Active SubMenu */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
              <Table size={16} className="text-indigo-600" />
              <span>Ruang Kerja Fitur: {activeSubInfo?.label || 'Daftar Catatan'}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Seluruh data tersinkronisasi murni dengan Google Spreadsheet (Sheet: <code className="font-mono text-indigo-600 font-bold">{sheetName}</code>).
            </p>
          </div>

          <div className="w-full sm:w-64">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari aktivitas atau keterangan..."
              className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 font-black border-b border-slate-200">
                <th className="p-3 rounded-l-xl">No</th>
                <th className="p-3">Kode Record</th>
                <th className="p-3">Tanggal</th>
                <th className="p-3">Judul / Item Data</th>
                <th className="p-3">Penanggung Jawab</th>
                <th className="p-3">Uraian / Keterangan</th>
                <th className="p-3 text-center">Status</th>
                <th className="p-3 rounded-r-xl text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400 font-semibold">
                    Belum ada data pada Sheet <span className="font-mono font-bold text-indigo-500">{sheetName}</span>. Klik "+ Tambah Catatan" untuk menambah data baru.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item, idx) => {
                  const rowId = getRowDisplayId(item);
                  return (
                    <tr key={`${rowId}-${idx}`} className="hover:bg-slate-50 transition">
                      <td className="p-3 font-bold text-slate-400">{idx + 1}</td>
                      <td className="p-3 font-mono font-bold text-indigo-600 text-[11px]">{rowId}</td>
                      <td className="p-3 font-mono text-slate-600">{getRowDisplayDate(item)}</td>
                      <td className="p-3 font-black text-slate-900">{getRowDisplayTitle(item)}</td>
                      <td className="p-3 text-slate-700 font-medium">{getRowDisplayPJ(item)}</td>
                      <td className="p-3 text-slate-600 max-w-xs">{getRowDisplayDesc(item)}</td>
                      <td className="p-3 text-center">
                        <span className="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-100 text-emerald-800">
                          {item.Status || item.StatusTindakLanjut || item.StatusLoket || 'Aktif'}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => {
                            const updated = dataList.filter((_, dIdx) => dIdx !== dataList.indexOf(item));
                            saveData(updated);
                          }}
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition"
                          title="Hapus"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Blueprint Schema Indicator */}
        <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
              Header Google Spreadsheet Resmi ({sheetHeaders.length} Kolom):
            </span>
            <p className="font-mono text-[11px] text-slate-700 break-words">
              {sheetHeaders.join(' | ')}
            </p>
          </div>
          <button
            onClick={handleExportSpreadsheet}
            className="px-3 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[11px] rounded-lg transition shrink-0"
          >
            Download CSV / Excel
          </button>
        </div>
      </div>

      {/* INPUT MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-black text-slate-900">
                Tambah Catatan: {activeSubInfo?.label}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="space-y-3.5 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Judul Aktivitas / Item *</label>
                <input
                  type="text"
                  required
                  value={formJudul}
                  onChange={(e) => setFormJudul(e.target.value)}
                  placeholder="Nama agenda, produk, atau kegiatan..."
                  className="w-full p-2 border rounded-xl"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Penanggung Jawab / Petugas</label>
                <input
                  type="text"
                  value={formPJ}
                  onChange={(e) => setFormPJ(e.target.value)}
                  placeholder="Koordinator / Staf Pengampu"
                  className="w-full p-2 border rounded-xl"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Uraian / Keterangan</label>
                <textarea
                  rows={3}
                  value={formUraian}
                  onChange={(e) => setFormUraian(e.target.value)}
                  placeholder="Rincian hasil, notulen, atau catatan..."
                  className="w-full p-2 border rounded-xl"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Status</label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value)}
                  className="w-full p-2 border rounded-xl bg-white"
                >
                  <option value="Aktif">Aktif</option>
                  <option value="Terverifikasi">Terverifikasi</option>
                  <option value="Selesai">Selesai</option>
                </select>
              </div>

              <div className="flex gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2 bg-slate-100 text-slate-700 rounded-xl font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center justify-center gap-1 shadow-md shadow-indigo-600/30"
                >
                  <Save size={13} />
                  <span>Simpan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
