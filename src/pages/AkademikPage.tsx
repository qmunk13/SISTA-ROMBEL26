import React, { useState, useMemo, useEffect } from 'react';
import { 
  GraduationCap, BookOpen, Calendar, Users, BookMarked, CalendarCheck, 
  UserCheck, QrCode, PenTool, FileSpreadsheet, Award, TrendingUp, CheckCircle,
  FileText, CheckSquare, Zap, Percent, SlidersHorizontal, CheckCircle2, ChevronDown
} from 'lucide-react';
import { useStore } from '../store';
import { db } from '../data/db';
import { getSemestersList, getActiveSemester, setSemesterAndTahunAjaran, SemesterEntity } from '../lib/semester';
import { getMasterTahunAjaranDropdown, setActiveTahunAjaranAndSemesterSync } from '../utils/masterDropdowns';
import { matchStatusActive } from '../lib/utils';
import Kurikulum from './Kurikulum';
import AttendancePrint from './AttendancePrint';
import KenaikanKelas from './KenaikanKelas';
import JadwalRombelTab from '../components/akademik/JadwalRombelTab';
import SiswaKelasTab from '../components/akademik/SiswaKelasTab';
import AgendaGuruTab from '../components/akademik/AgendaGuruTab';
import AbsensiGuruTab from '../components/akademik/AbsensiGuruTab';
import QrScannerTab from '../components/akademik/QrScannerTab';
import InputNilaiTab from '../components/akademik/InputNilaiTab';
import RaporAkhirTab from '../components/akademik/RaporAkhirTab';
import PeringkatRankingTab from '../components/akademik/PeringkatRankingTab';
import PerizinanSiswaTab from '../components/akademik/PerizinanSiswaTab';
import InputAbsensiKelasTab from '../components/akademik/InputAbsensiKelasTab';
import PersentaseAbsensiTab from '../components/akademik/PersentaseAbsensiTab';
import CustomDropdown from '../components/common/CustomDropdown';
import { calculateSchoolAttendanceSummary } from '../lib/attendanceKbmEngine';

export function normalizeAkademikSubTab(sub?: string): string {
  if (!sub) return 'persentase-absensi';
  const clean = String(sub).toLowerCase().trim();
  if (clean === 'jadwal' || clean === 'jadwal-rombel' || clean === 'jadwal-kbm') return 'jadwal';
  if (clean === 'absensi' || clean === 'absensi_siswa' || clean === 'absensi-siswa' || clean === 'kehadiran-siswa') return 'absensi-siswa';
  if (clean === 'absensi_guru' || clean === 'absensi-guru' || clean === 'kehadiran-guru') return 'absensi-guru';
  if (clean === 'qr' || clean === 'qr_scanner' || clean === 'qr-scanner') return 'qr-scanner';
  if (clean === 'input_nilai' || clean === 'input-nilai' || clean === 'nilai') return 'input-nilai';
  if (clean === 'katrol' || clean === 'katrol_nilai' || clean === 'katrol-nilai') return 'input-nilai';
  if (clean === 'rapor' || clean === 'rapor-digital') return 'rapor';
  if (clean === 'ranking' || clean === 'peringkat' || clean === 'leger') return 'peringkat';
  if (clean === 'kenaikan' || clean === 'kenaikan-kelas') return 'kenaikan';
  if (clean === 'agenda' || clean === 'jurnal' || clean === 'agenda-guru') return 'agenda';
  if (clean === 'kurikulum' || clean === 'p5') return 'kurikulum';
  if (clean === 'siswa' || clean === 'siswa-kelas') return 'siswa-kelas';
  if (clean === 'persentase' || clean === 'persentase-absensi') return 'persentase-absensi';
  if (clean === 'perizinan' || clean === 'perizinan-siswa') return 'perizinan-siswa';
  if (clean === 'input-absen' || clean === 'input-absensi-kelas') return 'input-absensi-kelas';
  return clean || 'persentase-absensi';
}

interface AkademikPageProps {
  initialSubTab?: string;
}

export default function AkademikPage({ initialSubTab }: AkademikPageProps = {}) {
  const [activeSubTab, setActiveSubTab] = useState(() => normalizeAkademikSubTab(initialSubTab));
  const { students, teachers, settings, setSettings } = useStore();

  // Reactive subtab synchronization from sidebar menu navigation
  useEffect(() => {
    setActiveSubTab(normalizeAkademikSubTab(initialSubTab));
  }, [initialSubTab]);
  const currentTP = settings.tahunPelajaran || '2026/2027';
  const currentSem = (settings.semester === 'Genap' ? 'Genap' : 'Ganjil') as 'Ganjil' | 'Genap';
  
  const [semestersList, setSemestersList] = useState<SemesterEntity[]>(() => getSemestersList());
  const [activeSemester, setActiveSemester] = useState<SemesterEntity>(() => getActiveSemester(currentTP, currentSem));
  const masterTA = useMemo(() => getMasterTahunAjaranDropdown(), [settings.tahunPelajaran, semestersList]);

  useEffect(() => {
    const updated = getActiveSemester(settings.tahunPelajaran, settings.semester as any);
    setActiveSemester(updated);
    setSemestersList(getSemestersList());
  }, [settings.tahunPelajaran, settings.semester]);

  const handleSemesterChange = async (newTP: string, newSem: 'Ganjil' | 'Genap') => {
    const updatedSettings = {
      ...settings,
      tahunPelajaran: newTP,
      semester: newSem,
      activeAcademicYear: newTP,
      activeSemester: newSem
    };
    setSettings(updatedSettings);
    db.setSingle('settings', updatedSettings);

    const target = setSemesterAndTahunAjaran(newTP, newSem);
    setActiveSemester(target);
    setSemestersList(getSemestersList());
    await setActiveTahunAjaranAndSemesterSync(newTP, newSem);
  };

  const [refreshTrigger, setRefreshTrigger] = useState(0);

  useEffect(() => {
    let timer: any = null;
    const handleDbUpdate = (e?: any) => {
      // Ignore internal KBM effective days adjustments to avoid re-rendering parent page
      if (e?.detail?.key === 'kbm_effective_days' || e?.detail?.key === 'kbm_effective_days_monthly') {
        return;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setRefreshTrigger(prev => prev + 1);
        setActiveSemester(getActiveSemester(settings.tahunPelajaran, settings.semester as any));
        setSemestersList(getSemestersList());
      }, 50);
    };
    window.addEventListener('erp-db-updated', handleDbUpdate);
    window.addEventListener('academic-semester-changed', handleDbUpdate);
    window.addEventListener('focus', handleDbUpdate);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('erp-db-updated', handleDbUpdate);
      window.removeEventListener('academic-semester-changed', handleDbUpdate);
      window.removeEventListener('focus', handleDbUpdate);
    };
  }, [settings.tahunPelajaran, settings.semester]);

  const absensiList = useMemo(() => (db.get('absensi') as any[]) || [], [refreshTrigger]);
  const absensiGuruList = useMemo(() => (db.get('absensi_guru') as any[]) || [], [refreshTrigger]);
  const gradesMap = useMemo(() => (db.get('nilai_akademik_map') as any) || {}, [refreshTrigger]);

  const activeStudents = useMemo(() => students.filter(s => matchStatusActive(s.status)), [students]);

  // Calculate real metrics synchronized with Modul Hari Efektif KBM
  const presensiRate = useMemo(() => {
    const summary = calculateSchoolAttendanceSummary(activeStudents, settings, 'semester');
    return summary.avgPercentage;
  }, [activeStudents, settings, absensiList, refreshTrigger]);

  const gradedStudentsCount = useMemo(() => {
    const keys = Object.keys(gradesMap);
    return keys.length;
  }, [gradesMap]);

  const todayStr = new Date().toISOString().slice(0, 10);
  const guruHadirToday = useMemo(() => {
    return absensiGuruList.filter((g: any) => g.tanggal === todayStr && (g.status === 'Tepat Waktu' || g.status === 'Terlambat')).length;
  }, [absensiGuruList, todayStr]);

  type AkademikCategory = 'presensi' | 'penilaian' | 'kbm';

  const categories = useMemo(() => [
    {
      id: 'presensi' as AkademikCategory,
      label: 'Presensi & Kehadiran',
      badge: '6 Menu',
      icon: CalendarCheck,
      color: 'emerald',
      tabs: [
        { id: 'persentase-absensi', label: 'Persentase & Analisis (%)', icon: Percent },
        { id: 'input-absensi-kelas', label: 'Input Harian Kelas', icon: Zap },
        { id: 'absensi-siswa', label: 'Buku Presensi & Cetak', icon: CalendarCheck },
        { id: 'perizinan-siswa', label: 'Perizinan & Surat Sakit', icon: FileText },
        { id: 'qr-scanner', label: 'QR Scanner Portal', icon: QrCode },
        { id: 'absensi-guru', label: 'Absensi Guru', icon: UserCheck }
      ]
    },
    {
      id: 'penilaian' as AkademikCategory,
      label: 'Penilaian & Rapor',
      badge: '4 Menu',
      icon: Award,
      color: 'amber',
      tabs: [
        { id: 'input-nilai', label: 'Input Nilai Asesmen', icon: PenTool },
        { id: 'rapor', label: 'Rapor Digital Akhir', icon: FileSpreadsheet },
        { id: 'peringkat', label: 'Peringkat & Ranking', icon: Award },
        { id: 'kenaikan', label: 'Kenaikan Kelas', icon: TrendingUp }
      ]
    },
    {
      id: 'kbm' as AkademikCategory,
      label: 'KBM & Kurikulum',
      badge: '5 Menu',
      icon: BookOpen,
      color: 'indigo',
      tabs: [
        { id: 'jadwal', label: 'Jadwal Rombel', icon: Calendar },
        { id: 'agenda', label: 'Agenda & Jurnal Guru', icon: BookMarked },
        { id: 'kurikulum', label: 'Kurikulum Merdeka', icon: BookOpen },
        { id: 'siswa-kelas', label: 'Data Siswa Kelas', icon: Users },
        { id: 'dashboard', label: 'Ringkasan Akademik', icon: GraduationCap }
      ]
    }
  ], []);

  const currentCategory = useMemo(() => {
    for (const cat of categories) {
      if (cat.tabs.some(t => t.id === activeSubTab)) return cat.id;
    }
    return 'presensi';
  }, [activeSubTab, categories]);

  const activeCategoryObj = useMemo(() => {
    return categories.find(c => c.id === currentCategory) || categories[0];
  }, [categories, currentCategory]);

  const allSubTabsFlat = useMemo(() => {
    return categories.flatMap(c => c.tabs);
  }, [categories]);

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Title & Semester Selector */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs no-print">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100/80 shadow-2xs flex-shrink-0">
            <GraduationCap size={22} />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">
              Akademik & Kurikulum
            </h1>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Pengelolaan KBM, jadwal rombel, jurnal harian guru, presensi QR, penilaian Kurikulum Merdeka, rapor akhir, & promosi kelas.
            </p>
          </div>
        </div>

        {/* Interactive Semester & Tahun Ajaran Selector */}
        <div className="flex flex-wrap items-center gap-2 bg-gradient-to-r from-emerald-50 to-teal-50/80 border border-emerald-200/90 p-2 sm:p-2.5 rounded-2xl w-full sm:w-auto shadow-2xs">
          <div className="flex items-center gap-2 pl-1.5 pr-1">
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse flex-shrink-0"></div>
            <div className="text-left hidden lg:block">
              <span className="text-[10px] font-black text-emerald-800 uppercase tracking-wider block">Semester & T.A</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
            {/* Tahun Pelajaran Selector (Terhubung Langsung ke Sheet TAHUN_AJARAN) */}
            <div className="w-40">
              <CustomDropdown
                id="akademik-ta-select"
                value={activeSemester.tahunPelajaran || settings.tahunPelajaran || masterTA.activeYear}
                onChange={(val) => handleSemesterChange(val, (activeSemester.semesterType || 'Ganjil') as any)}
                options={masterTA.years.map((year) => ({
                  value: year,
                  label: `T.A ${year}`,
                  badge: year === masterTA.activeYear ? 'Aktif' : undefined
                }))}
                placeholder="Pilih Tahun Pelajaran..."
                buttonClassName="!py-1.5 !px-2.5 !bg-white !border-emerald-300 text-xs font-black text-emerald-950"
              />
            </div>

            {/* Semester Selector (Terhubung Langsung ke Sheet SEMESTER) */}
            <div className="flex items-center bg-white rounded-xl border border-emerald-300 p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => handleSemesterChange(activeSemester.tahunPelajaran || settings.tahunPelajaran || masterTA.activeYear, 'Ganjil')}
                className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                  (activeSemester.semesterType || 'Ganjil') === 'Ganjil'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-emerald-700 hover:bg-emerald-50'
                }`}
                title="Aktifkan Semester Ganjil (1) ke Sheet SEMESTER & SETTING"
              >
                Ganjil (1)
              </button>
              <button
                type="button"
                onClick={() => handleSemesterChange(activeSemester.tahunPelajaran || settings.tahunPelajaran || masterTA.activeYear, 'Genap')}
                className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                  (activeSemester.semesterType || 'Ganjil') === 'Genap'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-emerald-700 hover:bg-emerald-50'
                }`}
                title="Aktifkan Semester Genap (2) ke Sheet SEMESTER & SETTING"
              >
                Genap (2)
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modern Simplified Category Switcher (3 Utama: Presensi, Penilaian, KBM) */}
      <div className="bg-white p-3 sm:p-4 rounded-3xl border border-slate-200/80 shadow-xs space-y-3 no-print">
        {/* Tier 1: 3 Main Categories */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-slate-100/80 p-1.5 rounded-2xl border border-slate-200/60">
          {categories.map((cat) => {
            const Icon = cat.icon;
            const isCatActive = currentCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => {
                  if (currentCategory !== cat.id) {
                    setActiveSubTab(cat.tabs[0].id);
                  }
                }}
                className={`flex items-center justify-center sm:justify-between gap-2.5 px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                  isCatActive
                    ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80 scale-[1.01]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <div className="flex items-center gap-2">
                  <div className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                    cat.id === 'presensi' ? 'bg-emerald-100 text-emerald-700' :
                    cat.id === 'penilaian' ? 'bg-amber-100 text-amber-700' :
                    'bg-indigo-100 text-indigo-700'
                  }`}>
                    <Icon size={14} />
                  </div>
                  <span>{cat.label}</span>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-black ${
                  isCatActive ? 'bg-slate-900 text-white' : 'bg-slate-200/80 text-slate-600'
                }`}>
                  {cat.badge}
                </span>
              </button>
            );
          })}
        </div>

        {/* Tier 2: Sub-Menu Pills for the Active Category */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
          {activeCategoryObj.tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveSubTab(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer active:scale-95 ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-200'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/70'
                }`}
              >
                <Icon size={14} className={isActive ? 'text-white' : 'text-slate-500'} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Direct Jump Selector */}
      <div className="md:hidden bg-white p-3 rounded-2xl border border-slate-200/80 shadow-xs no-print">
        <CustomDropdown
          id="akademik-subtab-mobile"
          label="Lompat Langsung ke Menu Akademik:"
          value={activeSubTab}
          onChange={(val) => setActiveSubTab(val)}
          options={allSubTabsFlat.map(tab => ({ value: tab.id, label: tab.label }))}
          placeholder="Pilih Menu Akademik..."
        />
      </div>

      {/* SubTab Views */}
      {activeSubTab === 'dashboard' && (
        <div className="space-y-6 animate-in fade-in">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-1">
              <span className="text-xs font-bold text-slate-500">Rekap Nilai Terdata</span>
              <div className="text-3xl font-black text-indigo-600">
                {gradedStudentsCount > 0 ? `${gradedStudentsCount} Rekap` : '0 Data'}
              </div>
              <p className="text-[11px] text-slate-500">
                {gradedStudentsCount > 0 ? 'Asesmen TP/STS/SAS tersimpan' : 'Belum ada input nilai'}
              </p>
            </div>
            <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-1">
              <span className="text-xs font-bold text-slate-500">Tingkat Presensi Siswa</span>
              <div className="text-3xl font-black text-emerald-600">
                {absensiList.length > 0 ? `${presensiRate}%` : '0%'}
              </div>
              <p className="text-[11px] text-slate-500">
                {absensiList.length > 0 ? `${absensiList.length} Log Presensi Tercatat` : 'Belum ada log presensi'}
              </p>
            </div>
            <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-1">
              <span className="text-xs font-bold text-slate-500">Kehadiran Guru Hari Ini</span>
              <div className="text-3xl font-black text-purple-600">
                {teachers.length > 0 ? `${guruHadirToday} / ${teachers.length}` : '0 GTK'}
              </div>
              <p className="text-[11px] text-slate-500">
                {absensiGuruList.length > 0 ? `${absensiGuruList.length} Log Presensi Guru` : 'Presensi Guru Real-time'}
              </p>
            </div>
            <div className="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-1">
              <span className="text-xs font-bold text-slate-500">Total Siswa Aktif</span>
              <div className="text-3xl font-black text-slate-900">
                {activeStudents.length} Siswa
              </div>
              <p className="text-[11px] text-slate-500">
                T.A {settings.tahunPelajaran || '2026/2027'}
              </p>
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'persentase-absensi' && <PersentaseAbsensiTab />}
      {activeSubTab === 'input-absensi-kelas' && <InputAbsensiKelasTab />}
      {activeSubTab === 'kurikulum' && <Kurikulum />}
      {activeSubTab === 'jadwal' && <JadwalRombelTab />}
      {activeSubTab === 'siswa-kelas' && <SiswaKelasTab />}
      {activeSubTab === 'agenda' && <AgendaGuruTab />}
      {activeSubTab === 'absensi-siswa' && <AttendancePrint />}
      {activeSubTab === 'perizinan-siswa' && <PerizinanSiswaTab />}
      {activeSubTab === 'absensi-guru' && <AbsensiGuruTab />}
      {activeSubTab === 'qr-scanner' && <QrScannerTab />}
      {activeSubTab === 'input-nilai' && <InputNilaiTab />}
      {activeSubTab === 'rapor' && <RaporAkhirTab />}
      {activeSubTab === 'peringkat' && <PeringkatRankingTab />}
      {activeSubTab === 'kenaikan' && <KenaikanKelas />}
    </div>
  );
}
