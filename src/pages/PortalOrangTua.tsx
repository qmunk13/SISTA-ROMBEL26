import React, { useState, useMemo, useEffect } from 'react';
import { useStore, cleanStudentClass } from '../store';
import { db } from '../data/db';
import { 
  HeartHandshake, GraduationCap, Calendar, CheckSquare, 
  CreditCard, Award, ShieldAlert, CheckCircle2, 
  User, Printer, Sparkles, Wallet, Bell, Clock, LogOut,
  ShieldCheck, Lock, Phone, MessageSquare, BookOpen, AlertCircle, FileText,
  Laptop, Check, ChevronRight, Download, Eye, ExternalLink, RefreshCw, CalendarCheck, Receipt
} from 'lucide-react';
import { getActiveRole } from '../lib/permissions';
import { 
  getGoogleDriveDirectImageUrl, 
  matchClass, 
  formatClassLabel, 
  normalizeClassName 
} from '../lib/utils';
import { getStudentPersonalJadwal } from '../data/masterJadwalData';
import { DEFAULT_APP_CONFIG } from '../data/config';
import { getStudentBerkasRaporList } from '../lib/berkasRules';
import { normalizeTabunganRow, getStudentFinanceData } from '../lib/keuanganNormalizers';
import KwitansiInvoiceModal from '../components/keuangan/KwitansiInvoiceModal';
import { resolveStudentPhoto } from '../components/akademik/StudentPhoto';
import PengajuanIzinPortal from '../components/portal/PengajuanIzinPortal';
import { 
  calculateStudentKbmAttendance, 
  MONTH_NAMES_ID,
  getStudentAttendanceRecords,
  isStudentAttendanceMatch
} from '../lib/attendanceKbmEngine';

interface PortalOrangTuaProps {
  studentOverrideId?: string;
  isLockedParent?: boolean;
  onLogout?: () => void;
}

export type PortalOrangTuaTab = 
  | 'ringkasan' 
  | 'presensi' 
  | 'perizinan' 
  | 'nilai' 
  | 'cbt-ujian' 
  | 'tugas-anak' 
  | 'keuangan-biaya' 
  | 'biodata-anak' 
  | 'wali-kelas'
  | 'spmb-anak';

export default function PortalOrangTua({ studentOverrideId, isLockedParent, onLogout }: PortalOrangTuaProps) {
  const { students, teachers, settings } = useStore();
  const currentRole = getActiveRole();
  const isActualParentRole = currentRole.id === 'RL-027' || !!isLockedParent || !!studentOverrideId;

  const [dataRefreshTrigger, setDataRefreshTrigger] = useState(0);
  const [selectedKwitansi, setSelectedKwitansi] = useState<any | null>(null);

  // Auto-listen to database updates across tabs & modules + hydrate BERKAS_RAPOR
  useEffect(() => {
    const savedRaporRows = db.get('berkas_rapor') as any[];
    if (!Array.isArray(savedRaporRows) || savedRaporRows.length === 0) {
      const spreadsheetId = settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId;
      const scriptUrl = (settings?.scriptUrl || (settings as any)?.gasUrl || DEFAULT_APP_CONFIG.scriptUrl || '').trim();
      const params = new URLSearchParams();
      if (spreadsheetId) params.set('spreadsheetId', spreadsheetId);
      if (scriptUrl) params.set('scriptUrl', scriptUrl);
      fetch(`/api/sheet-data/BERKAS_RAPOR?${params.toString()}`)
        .then(r => (r.ok ? r.json() : null))
        .then(json => {
          if (Array.isArray(json?.data) && json.data.length > 0) {
            db.set('berkas_rapor', json.data, { skipPush: true });
            setDataRefreshTrigger(prev => prev + 1);
          }
        })
        .catch(() => {});
    }

    const handleUpdate = () => setDataRefreshTrigger(prev => prev + 1);
    window.addEventListener('erp-db-updated', handleUpdate);
    window.addEventListener('erp-db-synced', handleUpdate);
    window.addEventListener('erp-keuangan-updated', handleUpdate);
    window.addEventListener('erp-keuangan-cleared', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('erp-db-updated', handleUpdate);
      window.removeEventListener('erp-db-synced', handleUpdate);
      window.removeEventListener('erp-keuangan-updated', handleUpdate);
      window.removeEventListener('erp-keuangan-cleared', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  // Universal clean student list
  const allActiveStudents = useMemo(() => {
    let list: any[] = [];
    if (students && students.length > 0) {
      list = [...students];
    } else {
      const fromDb = (db.get('students') as any[]) || [];
      const fromSiswaSheet = (db.get('SISWA') as any[]) || [];
      const fromSiswaLower = (db.get('siswa') as any[]) || [];
      list = [...fromDb, ...fromSiswaSheet, ...fromSiswaLower];
    }

    const cleaned = list
      .map(cleanStudentClass)
      .filter((s: any) => s && (s.name || s.nama) && s.name !== '-' && s.name !== 'undefined');

    const seen = new Set<string>();
    const unique: any[] = [];
    cleaned.forEach(s => {
      const key = s.id || s.nisn || s.nopdkt;
      if (key && !seen.has(key)) {
        seen.add(key);
        unique.push(s);
      }
    });
    return unique;
  }, [students, dataRefreshTrigger]);

  // Selected Student state (Synchronized with Portal Siswa)
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    if (studentOverrideId) return studentOverrideId;
    const saved = typeof window !== 'undefined' 
      ? (sessionStorage.getItem('portal_parent_student_id') || 
         localStorage.getItem('portal_parent_student_id') ||
         sessionStorage.getItem('portal_active_student_id') ||
         localStorage.getItem('portal_active_student_id')) 
      : null;
    if (saved && allActiveStudents.some(s => s.id === saved || s.nisn === saved || s.nopdkt === saved)) {
      const match = allActiveStudents.find(s => s.id === saved || s.nisn === saved || s.nopdkt === saved);
      return match ? match.id : saved;
    }
    return allActiveStudents.length > 0 ? allActiveStudents[0].id : '';
  });

  useEffect(() => {
    const handleStudentSync = (e: any) => {
      const targetId = e?.detail?.studentId;
      if (targetId && !isLockedParent) {
        setSelectedStudentId(targetId);
      }
    };
    window.addEventListener('erp-student-changed', handleStudentSync);
    return () => window.removeEventListener('erp-student-changed', handleStudentSync);
  }, [isLockedParent]);

  useEffect(() => {
    if (studentOverrideId) {
      setSelectedStudentId(studentOverrideId);
    } else if (allActiveStudents.length > 0 && !selectedStudentId) {
      setSelectedStudentId(allActiveStudents[0].id);
    }
  }, [studentOverrideId, allActiveStudents]);

  const activeChild = useMemo(() => {
    const found = allActiveStudents.find(s => s.id === selectedStudentId || s.nisn === selectedStudentId);
    if (found) return found;
    return allActiveStudents.length > 0 ? allActiveStudents[0] : null;
  }, [allActiveStudents, selectedStudentId]);

  // If locked parent, find all children belonging to this parent (by phone, parent name, or active child)
  const parentChildren = useMemo(() => {
    if (!activeChild) return [];
    if (!isActualParentRole) return allActiveStudents; // Admin view can select anyone
    
    const parentPhone = (activeChild.parentPhone || activeChild.phone || '').trim();
    const parentName = (activeChild.parentName || activeChild.fatherName || activeChild.NamaIbu || '').trim().toLowerCase();

    const siblings = allActiveStudents.filter(s => {
      if (s.id === activeChild.id) return true;
      if (parentPhone && (s.parentPhone === parentPhone || s.phone === parentPhone)) return true;
      if (parentName && parentName.length > 3 && (
        (s.parentName && s.parentName.toLowerCase() === parentName) ||
        (s.fatherName && s.fatherName.toLowerCase() === parentName) ||
        (s.NamaIbu && s.NamaIbu.toLowerCase() === parentName)
      )) return true;
      return false;
    });

    return siblings.length > 0 ? siblings : [activeChild];
  }, [allActiveStudents, activeChild, isActualParentRole]);

  // Sub-Tab Navigation State with persistent sync
  const [activeTab, setActiveTabState] = useState<PortalOrangTuaTab>(() => {
    try {
      const saved = localStorage.getItem('erp_subtab_portal-orang-tua') || localStorage.getItem('erp_subtab_portal-ortu');
      if (saved) {
        if (saved === 'presensi' || saved === 'absensi' || saved === 'jadwal') return 'presensi';
        if (saved === 'perizinan' || saved === 'izin') return 'perizinan';
        if (saved === 'nilai' || saved === 'rapor') return 'nilai';
        if (saved === 'cbt' || saved === 'cbt-ujian' || saved === 'ujian') return 'cbt-ujian';
        if (saved === 'tugas' || saved === 'penugasan' || saved === 'tugas-anak') return 'tugas-anak';
        if (saved === 'tagihan' || saved === 'keuangan' || saved === 'tabungan' || saved === 'keuangan-biaya') return 'keuangan-biaya';
        if (saved === 'biodata' || saved === 'profil' || saved === 'biodata-anak') return 'biodata-anak';
        if (saved === 'wali-kelas' || saved === 'konseling' || saved === 'kontak' || saved === 'rombel') return 'wali-kelas';
        if (saved === 'spmb' || saved === 'spmb-anak') return 'spmb-anak';
        return saved as PortalOrangTuaTab;
      }
    } catch {}
    return 'ringkasan';
  });

  const setActiveTab = (tab: PortalOrangTuaTab) => {
    setActiveTabState(tab);
    try {
      localStorage.setItem('erp_subtab_portal-orang-tua', tab);
      window.dispatchEvent(new CustomEvent('erp-subtab-change', {
        detail: { tab: 'portal-orang-tua', subTab: tab }
      }));
    } catch {}
  };

  // Synchronize reactively when sidebar or external menu clicks subTab
  useEffect(() => {
    const handleSubTabEvent = (e: any) => {
      const d = e.detail;
      if (!d) return;
      if (d.tab === 'portal-orang-tua' || d.tab === 'portal-ortu' || d.tab === 'ortu') {
        const sub = d.subTab;
        if (sub === 'presensi' || sub === 'absensi' || sub === 'jadwal') setActiveTabState('presensi');
        else if (sub === 'perizinan' || sub === 'izin') setActiveTabState('perizinan');
        else if (sub === 'nilai' || sub === 'rapor') setActiveTabState('nilai');
        else if (sub === 'cbt' || sub === 'cbt-ujian' || sub === 'ujian') setActiveTabState('cbt-ujian');
        else if (sub === 'tugas' || sub === 'penugasan' || sub === 'tugas-anak') setActiveTabState('tugas-anak');
        else if (sub === 'tagihan' || sub === 'keuangan' || sub === 'tabungan' || sub === 'keuangan-biaya') setActiveTabState('keuangan-biaya');
        else if (sub === 'biodata' || sub === 'profil' || sub === 'biodata-anak') setActiveTabState('biodata-anak');
        else if (sub === 'wali-kelas' || sub === 'konseling' || sub === 'kontak' || sub === 'rombel') setActiveTabState('wali-kelas');
        else if (sub === 'spmb' || sub === 'spmb-anak') setActiveTabState('spmb-anak');
        else if (sub === 'ringkasan' || sub === 'dashboard') setActiveTabState('ringkasan');
      }
    };

    window.addEventListener('erp-subtab-change', handleSubTabEvent);
    return () => window.removeEventListener('erp-subtab-change', handleSubTabEvent);
  }, []);

  // Helper to normalize PDKT to minimal 3 digits (e.g. 8 -> 008, 61 -> 061, 008 -> 008)
  const to3DigitPdkt = (val: any): string => {
    if (!val) return '';
    const digits = String(val).replace(/\D/g, '');
    if (!digits) return '';
    return digits.length < 3 ? digits.padStart(3, '0') : digits;
  };

  // Helper matcher across records strictly using universal student matching logic
  const matchStudent = (row: any): boolean => {
    if (!row || !activeChild) return false;
    return isStudentAttendanceMatch(row, activeChild);
  };

  // Homeroom teacher for active child
  const waliKelas = useMemo(() => {
    if (!activeChild) return { name: 'Belum Ditentukan', phone: '' };
    const classesList = [
      ...((db.get('classes') as any[]) || []),
      ...((db.get('KELAS') as any[]) || []),
      ...((db.get('kelas') as any[]) || []),
      ...((db.get('rombel') as any[]) || [])
    ];
    const cleanClass = normalizeClassName(activeChild.class);
    const matched = classesList.find(c => {
      const cName = normalizeClassName(c.NamaKelas || c.name || c.nama || c.KelasID || '');
      return cName === cleanClass || String(cName).replace(/\D/g, '') === String(cleanClass).replace(/\D/g, '');
    });

    if (matched && (matched.NamaWaliKelas || matched.NamaTutor || matched.homeroomTeacher || matched.walikelasName)) {
      const name = matched.NamaWaliKelas || matched.NamaTutor || matched.homeroomTeacher || matched.walikelasName;
      const t = teachers.find(teach => teach.name === name);
      return { name, phone: t?.phone || '' };
    }

    const t = teachers.find(teach => normalizeClassName(teach.assignedClass) === cleanClass || teach.assignedClass === activeChild.class);
    return {
      name: t ? t.name : `Wali Kelas ${activeChild.class}`,
      phone: t?.phone || ''
    };
  }, [activeChild, teachers, dataRefreshTrigger]);

  // Attendance Scope & View States (Bulanan, Semester, Tahun Ajaran)
  const [attendanceScope, setAttendanceScope] = useState<'monthly' | 'semester' | 'yearly'>('monthly');
  const [selectedAttendanceMonth, setSelectedAttendanceMonth] = useState<number>(() => new Date().getMonth());
  const [show12MonthsTable, setShow12MonthsTable] = useState<boolean>(false);

  // Attendance for active child (Real-time DB synchronized with Modul Hari Efektif KBM)
  const childAbsensi = useMemo(() => {
    const activeSemType: 'Ganjil' | 'Genap' = (settings.semester === 'Genap' || settings.semester === 'Semester 2') ? 'Genap' : 'Ganjil';
    const perizinanSources = [
      ...((db.get('PERIZINAN') as any[]) || []),
      ...((db.get('perizinan_siswa') as any[]) || []),
      ...((db.get('perizinan') as any[]) || []),
    ];
    if (!activeChild) {
      return calculateStudentKbmAttendance(
        [],
        undefined,
        selectedAttendanceMonth,
        activeSemType,
        attendanceScope,
        { tahunAjaran: settings.tahunPelajaran }
      );
    }
    const myAbsen = getStudentAttendanceRecords(activeChild);
    return calculateStudentKbmAttendance(
      myAbsen,
      undefined,
      selectedAttendanceMonth,
      activeSemType,
      attendanceScope,
      {
        tahunAjaran: settings.tahunPelajaran,
        student: activeChild,
        perizinanLogs: perizinanSources
      }
    );
  }, [activeChild, dataRefreshTrigger, attendanceScope, selectedAttendanceMonth, settings.semester, settings.tahunPelajaran]);

  // Jadwal Mingguan Anak
  const childJadwal = useMemo(() => {
    if (!activeChild) return [];
    const cleanClassDigit = String(activeChild.class || '4').replace(/\D/g, '') || '4';
    const sessions = getStudentPersonalJadwal(
      cleanClassDigit,
      activeChild.statusBekerja || '',
      settings.tahunPelajaran || '2026/2027',
      (settings.semester === 'Genap' || settings.semester === 'Semester 2') ? 'Genap' : 'Ganjil'
    );
    return sessions;
  }, [activeChild, settings.tahunPelajaran, settings.semester, dataRefreshTrigger]);

  // CBT / Ujian Online Anak
  const childCbtList = useMemo(() => {
    if (!activeChild) return { exams: [], results: [] };
    const allUjian = [
      ...((db.get('UJIAN') as any[]) || []),
      ...((db.get('ujian') as any[]) || []),
      ...((db.get('cbt_jadwal_ujian') as any[]) || []),
      ...((db.get('ujian_cbt') as any[]) || [])
    ];

    const allHasil = [
      ...((db.get('HASIL_UJIAN') as any[]) || []),
      ...((db.get('hasil_ujian') as any[]) || []),
      ...((db.get('cbt_exam_results') as any[]) || []),
      ...((db.get('cbt_results') as any[]) || [])
    ];

    const myResults = allHasil.filter(h => matchStudent(h)).map(h => ({
      id: h.HasilUjianID || h.id || h.examId,
      nama: h.NamaUjian || h.examName || h.judul || 'Ujian CBT',
      mapel: h.Mapel || h.mapel || 'Mata Pelajaran',
      nilai: Number(h.Nilai ?? h.nilai ?? h.score ?? 0),
      benar: Number(h.Benar ?? h.benar ?? 0),
      salah: Number(h.Salah ?? h.salah ?? 0),
      totalSoal: Number(h.TotalSoal ?? h.totalSoal ?? 0),
      status: h.Status || (Number(h.Nilai ?? h.nilai ?? 0) >= 75 ? 'Tuntas' : 'Remedial'),
      tanggal: h.WaktuSelesai || h.submittedAt || h.tanggal || '-'
    }));

    const myExams = allUjian.filter(u => {
      const uK = u.Kelas || u.kelas || u.tingkatKelas;
      return matchClass(activeChild.class, uK);
    }).map(u => ({
      id: u.UjianID || u.id || u.examId,
      judul: u.JudulUjian || u.judul || u.NamaUjian || `Ujian CBT ${u.Mapel || u.mapel || ''}`,
      mapel: u.Mapel || u.mapel || 'Mata Pelajaran',
      durasi: u.Waktu || u.durasi || 30,
      soal: u.JumlahSoal || (u.soalList ? u.soalList.length : 20),
      tanggal: u.Tanggal || u.tgl || '-'
    }));

    return { exams: myExams, results: myResults };
  }, [activeChild, dataRefreshTrigger]);

  // Tugas Belajar Anak (Penugasan)
  const childTugas = useMemo(() => {
    if (!activeChild) return { tasks: [], submissions: [] };
    const allTasks = [
      ...((db.get('TUGAS') as any[]) || []),
      ...((db.get('tugas') as any[]) || []),
      ...((db.get('penugasan') as any[]) || []),
      ...((db.get('tugas_kbm') as any[]) || [])
    ];

    const allSubs = [
      ...((db.get('PENGUMPULAN_TUGAS') as any[]) || []),
      ...((db.get('pengumpulan_tugas') as any[]) || []),
      ...((db.get('hasil_tugas_kbm') as any[]) || []),
      ...((db.get('assignment_submissions') as any[]) || [])
    ];

    const mySubs = allSubs.filter(s => matchStudent(s));

    const myTasks = allTasks.filter(t => matchClass(activeChild.class, t.Kelas || t.kelas)).map(t => {
      const sub = mySubs.find(s => (s.TugasID || s.tugasId) === (t.TugasID || t.id));
      return {
        id: t.TugasID || t.id,
        judul: t.Judul || t.judul || t.namaTugas || 'Tugas KBM',
        mapel: t.Mapel || t.mapel || 'Mata Pelajaran',
        guru: t.Guru || t.guru || 'Tim Guru',
        tenggat: t.Tenggat || t.tenggat || '-',
        isSubmitted: !!sub,
        nilai: sub ? (sub.Nilai ?? sub.nilai) : null,
        catatanGuru: sub?.CatatanGuru || sub?.catatanGuru || ''
      };
    });

    return { tasks: myTasks, submissions: mySubs };
  }, [activeChild, dataRefreshTrigger]);

  // Nilai & Rapor Anak
  const childGrades = useMemo(() => {
    if (!activeChild) return [];
    const allGrades = [
      ...((db.get('RAPOR') as any[]) || []),
      ...((db.get('rapor') as any[]) || []),
      ...((db.get('academic_reports') as any[]) || []),
      ...((db.get('NILAI') as any[]) || []),
      ...((db.get('academic_grades') as any[]) || []),
      ...((db.get('nilai_rapor') as any[]) || []),
      ...((db.get('nilai_siswa') as any[]) || []),
      ...((db.get('nilai') as any[]) || [])
    ];
    const gradesMap = (db.get('nilai_akademik_map') as any) || {};

    const map = new Map<string, any>();

    // 1. Check nilai_akademik_map
    Object.entries(gradesMap).forEach(([key, g]: [string, any]) => {
      const isMine = matchStudent(g) || key.startsWith(activeChild.id);
      if (isMine) {
        const mapel = g.mapel || g.Mapel || key.split('_')[2] || 'Mata Pelajaran';
        if (!map.has(mapel)) {
          const tp1 = Number(g.tp1) || 0;
          const sts = Number(g.sts) || 0;
          const sas = Number(g.sas) || 0;
          const rawScore = g.nilaiAkhir ?? (sts || sas ? Math.round((tp1 + sts + 2 * sas) / 4) : (tp1 > 0 ? tp1 : null));
          const numScore = rawScore !== null && rawScore !== undefined && rawScore !== '' && !isNaN(Number(rawScore)) ? Number(rawScore) : null;
          const pred = numScore !== null ? (numScore >= 90 ? 'A' : numScore >= 80 ? 'B' : numScore >= 70 ? 'C' : 'D') : '-';
          map.set(mapel, {
            mapel,
            tp1: tp1 > 0 ? tp1 : (g.tp1 ?? '-'),
            sts: sts > 0 ? sts : (g.sts ?? '-'),
            sas: sas > 0 ? sas : (g.sas ?? '-'),
            nilaiAkhir: numScore !== null ? numScore : '-',
            predikat: pred,
            kkm: g.kkm || g.KKM || 75,
            deskripsi: g.deskripsiTinggi || g.CapaianKompetensi || (numScore !== null ? `Mencapai kompetensi dalam pembelajaran ${mapel}.` : 'Menunggu input penilaian guru.')
          });
        }
      }
    });

    // 2. Check sheet NILAI & RAPOR (Real data only, no mock/dummy fallbacks)
    const myGrades = allGrades.filter(g => matchStudent(g));
    myGrades.forEach(g => {
      const mapel = g.Mapel || g.mapel || g.mataPelajaran || g.MataPelajaran || 'Mata Pelajaran';
      if (!map.has(mapel)) {
        const rawScore = g.NilaiAkhir ?? g.nilaiAkhir ?? g.nilai ?? g.akhir ?? null;
        const numScore = rawScore !== null && rawScore !== undefined && rawScore !== '' && !isNaN(Number(rawScore)) ? Number(rawScore) : null;
        const pred = numScore !== null ? (numScore >= 90 ? 'A' : numScore >= 80 ? 'B' : numScore >= 70 ? 'C' : 'D') : '-';
        map.set(mapel, {
          mapel,
          tp1: g.TP1 ?? g.tp1 ?? g.tugas ?? '-',
          sts: g.STS ?? g.sts ?? g.pts ?? '-',
          sas: g.SAS ?? g.sas ?? g.pas ?? '-',
          nilaiAkhir: numScore !== null ? numScore : '-',
          predikat: pred,
          kkm: g.KKM || g.kkm || 75,
          deskripsi: g.CapaianKompetensi || g.deskripsi || (numScore !== null ? `Mencapai kompetensi dalam pembelajaran ${mapel}.` : 'Menunggu input penilaian guru.')
        });
      }
    });

    return Array.from(map.values());
  }, [activeChild, dataRefreshTrigger]);

  const averageGrade = useMemo(() => {
    const validScores = childGrades
      .map(g => typeof g.nilaiAkhir === 'number' ? g.nilaiAkhir : Number(g.nilaiAkhir))
      .filter(s => !isNaN(s) && s > 0);
    if (validScores.length === 0) return '-';
    const sum = validScores.reduce((acc, curr) => acc + curr, 0);
    return Math.round((sum / validScores.length) * 10) / 10;
  }, [childGrades]);

  // Keuangan Anak (Real-time Single Source of Truth via getStudentFinanceData)
  const childFinance = useMemo(() => {
    if (!activeChild) {
      return {
        tagihan: [],
        pembayaran: [],
        tabungan: { saldo: 0, riwayat: [] },
        totalTagihan: 0,
        totalBayar: 0,
        sisaTagihan: 0,
        isLunas: true,
        unpaidCount: 0
      };
    }
    return getStudentFinanceData(activeChild, allActiveStudents);
  }, [activeChild, allActiveStudents, dataRefreshTrigger]);

  const childKeuangan = useMemo(() => {
    return {
      tagihan: childFinance.tagihan,
      pembayaran: childFinance.pembayaran,
      tabungan: childFinance.tabungan,
      totalTagihan: childFinance.totalTagihan,
      totalBayar: childFinance.totalBayar,
      sisa: childFinance.sisaTagihan,
      sisaTagihan: childFinance.sisaTagihan,
      isLunas: childFinance.isLunas,
      unpaidCount: childFinance.unpaidCount
    };
  }, [childFinance]);

  // SPMB Status Anak jika calon siswa / pendaftar
  const childSpmb = useMemo(() => {
    if (!activeChild) return null;
    const allApplicants = [
      ...((db.get('spmb_applicants') as any[]) || []),
      ...((db.get('SPMB') as any[]) || []),
      ...((db.get('pendaftar_spmb') as any[]) || [])
    ];
    const matched = allApplicants.find(a => matchStudent(a));
    return matched || null;
  }, [activeChild, dataRefreshTrigger]);

  const fmtRupiah = (num: number) => 'Rp ' + Number(num || 0).toLocaleString('id-ID');

  if (!activeChild) {
    return (
      <div className="p-8 bg-white rounded-3xl border border-slate-200 text-center space-y-3">
        <AlertCircle className="w-12 h-12 text-amber-500 mx-auto" />
        <p className="text-sm font-bold text-slate-700">Data Siswa / Anak Belum Ditemukan</p>
        <p className="text-xs text-slate-400">Silakan hubungi bagian Tata Usaha sekolah untuk konfirmasi data.</p>
      </div>
    );
  }

  // 10 Synchronized Menus matching system modules
  const SYNCHRONIZED_PORTAL_TABS = [
    { id: 'ringkasan', label: '1. Ringkasan Anak', icon: Sparkles },
    { id: 'presensi', label: '2. Presensi & Jadwal', icon: Calendar },
    { id: 'perizinan', label: '3. Surat Izin & Sakit', icon: FileText },
    { id: 'nilai', label: '4. Nilai & Rapor Anak', icon: Award },
    { id: 'cbt-ujian', label: '5. Ujian CBT Online', icon: Laptop },
    { id: 'tugas-anak', label: '6. Tugas Belajar Anak', icon: CheckSquare },
    { id: 'keuangan-biaya', label: '7. Biaya & Tabungan', icon: CreditCard },
    { id: 'biodata-anak', label: '8. Biodata Anak', icon: User },
    { id: 'wali-kelas', label: '9. Kontak Wali Kelas', icon: MessageSquare },
    { id: 'spmb-anak', label: '10. Status SPMB', icon: BookOpen }
  ];

  const studentPhotoUrl = resolveStudentPhoto(activeChild);

  return (
    <div className="space-y-4 sm:space-y-6 pb-10 sm:pb-16 animate-in fade-in max-w-7xl mx-auto w-full min-w-0">
      {/* 1. HERO HEADER WALI MURID */}
      <div className="bg-gradient-to-r from-[#083473] via-[#1354b2] to-[#1e6dd6] rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-7 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-8 -translate-y-8 w-64 h-64 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="w-14 h-16 sm:w-18 sm:h-22 rounded-2xl bg-white/20 backdrop-blur-md p-1 border-2 border-white/30 shadow-lg overflow-hidden shrink-0 flex items-center justify-center">
              {studentPhotoUrl ? (
                <img src={studentPhotoUrl} alt={activeChild.name} className="w-full h-full object-cover rounded-xl bg-slate-800" referrerPolicy="no-referrer" />
              ) : (
                <div className="w-full h-full rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center text-xl sm:text-2xl font-black">
                  {activeChild.name.charAt(0)}
                </div>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] bg-emerald-400/20 text-emerald-200 border border-emerald-300/30 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                  <Lock size={10} /> Terverifikasi
                </span>
              </div>
              <h1 className="text-lg sm:text-2xl font-black mt-1 text-white truncate">{activeChild.name}</h1>
              <p className="text-[11px] sm:text-xs text-sky-100 mt-0.5 leading-snug break-words">
                Kelas <strong>{activeChild.class}</strong> • NISN: <strong>{activeChild.nisn || activeChild.nis || '-'}</strong>
                <span className="hidden sm:inline"> • </span>
                <span className="block sm:inline">Wali Kelas: <strong>{waliKelas.name}</strong></span>
              </p>
            </div>
          </div>

          {/* Child Selector or Verified Badge */}
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {parentChildren.length > 1 ? (
              <div className="bg-white/15 backdrop-blur-md p-2 rounded-2xl border border-white/20 flex flex-col sm:flex-row sm:items-center gap-1.5 w-full sm:w-auto">
                <span className="text-[11px] text-sky-100 font-semibold px-1">Pilih Anak ({parentChildren.length}):</span>
                <select 
                  value={selectedStudentId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedStudentId(id);
                    if (typeof window !== 'undefined') {
                      sessionStorage.setItem('portal_parent_student_id', id);
                      sessionStorage.setItem('portal_active_student_id', id);
                      localStorage.setItem('portal_parent_student_id', id);
                      localStorage.setItem('portal_active_student_id', id);
                      window.dispatchEvent(new CustomEvent('erp-student-changed', { detail: { studentId: id } }));
                    }
                  }}
                  className="bg-white text-slate-900 text-xs font-bold px-3 py-2 rounded-xl outline-hidden min-h-[38px] w-full sm:w-auto"
                >
                  {parentChildren.map((s, idx) => (
                    <option key={`po-child-${s.id || 'row'}-${idx}`} value={s.id}>{s.name} ({s.class})</option>
                  ))}
                </select>
              </div>
            ) : !isActualParentRole ? (
              <div className="bg-amber-500/20 backdrop-blur-md p-2 rounded-2xl border border-amber-300/40 flex flex-col sm:flex-row sm:items-center gap-1.5 w-full sm:w-auto">
                <span className="text-[10px] text-amber-200 font-extrabold uppercase px-1">Pratinjau Siswa:</span>
                <select 
                  value={selectedStudentId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedStudentId(id);
                    if (typeof window !== 'undefined') {
                      sessionStorage.setItem('portal_parent_student_id', id);
                      sessionStorage.setItem('portal_active_student_id', id);
                      localStorage.setItem('portal_parent_student_id', id);
                      localStorage.setItem('portal_active_student_id', id);
                      window.dispatchEvent(new CustomEvent('erp-student-changed', { detail: { studentId: id } }));
                    }
                  }}
                  className="bg-white text-slate-900 text-xs font-bold px-3 py-2 rounded-xl outline-hidden min-h-[38px] w-full sm:w-auto"
                >
                  {allActiveStudents.map((s, idx) => (
                    <option key={`po-all-${s.id || 'row'}-${idx}`} value={s.id}>{s.name} ({s.class})</option>
                  ))}
                </select>
              </div>
            ) : null}

            {onLogout && (
              <button
                onClick={onLogout}
                className="min-h-[40px] px-3.5 py-2 bg-rose-500/85 hover:bg-rose-600 active:scale-95 text-white rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer shrink-0"
                title="Keluar Sesi Orang Tua"
              >
                <LogOut size={14} />
                <span>Keluar</span>
              </button>
            )}
          </div>
        </div>

        {/* Quick Highlights Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 mt-5 pt-4 border-t border-white/20 text-white">
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl p-3 border border-white/10">
            <p className="text-[10px] uppercase font-bold text-sky-200">Kehadiran Anak</p>
            <p className="text-base sm:text-lg font-black mt-0.5 tabular-nums">{childAbsensi.percentage}% <span className="text-[11px] font-normal text-sky-200">({childAbsensi.hadir} Hadir)</span></p>
          </div>
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl p-3 border border-white/10">
            <p className="text-[10px] uppercase font-bold text-sky-200">Rata-Rata Nilai</p>
            <p className="text-base sm:text-lg font-black mt-0.5 tabular-nums">
              {averageGrade}{' '}
              <span className="text-[11px] font-normal text-sky-200">
                {typeof averageGrade === 'number' ? `(${averageGrade >= 90 ? 'A' : averageGrade >= 80 ? 'B' : averageGrade >= 70 ? 'C' : 'D'})` : 'Belum Terisi'}
              </span>
            </p>
          </div>
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl p-3 border border-white/10">
            <p className="text-[10px] uppercase font-bold text-sky-200">Tugas Belajar</p>
            <p className="text-base sm:text-lg font-black mt-0.5 tabular-nums">{childTugas.tasks.length} <span className="text-[11px] font-normal text-sky-200">KBM</span></p>
          </div>
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl p-3 border border-white/10">
            <p className="text-[10px] uppercase font-bold text-sky-200">Ujian CBT</p>
            <p className="text-base sm:text-lg font-black mt-0.5 tabular-nums">{childCbtList.exams.length} <span className="text-[11px] font-normal text-sky-200">Jadwal</span></p>
          </div>
          <div className={`col-span-2 sm:col-span-1 rounded-2xl p-3 border transition-all ${
            childKeuangan.sisa > 0 ? 'bg-rose-600/45 border-rose-300/70' : 'bg-emerald-600/45 border-emerald-300/70'
          }`}>
            <p className="text-[10px] uppercase font-bold text-white/90">Status Biaya</p>
            <p className="text-base sm:text-lg font-black mt-0.5 tabular-nums">
              {childKeuangan.sisa > 0 ? (
                <span className="text-rose-100">-{fmtRupiah(childKeuangan.sisa)}</span>
              ) : (
                <span className="text-emerald-100">LUNAS</span>
              )}
            </p>
          </div>
        </div>
      </div>

      {/* 2. SYNCHRONIZED NAVIGATION SUB-TABS */}
      <div className="space-y-2">
        {/* Mobile Dropdown */}
        <div className="sm:hidden bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
          <label className="text-[11px] font-black uppercase tracking-wider text-slate-500 block mb-1.5">
            Menu Monitoring Orang Tua:
          </label>
          <select
            value={activeTab}
            onChange={(e) => setActiveTab(e.target.value as any)}
            className="w-full min-h-[44px] bg-slate-50 border border-slate-200 text-slate-900 text-xs font-bold py-2.5 px-3 rounded-xl outline-hidden focus:ring-2 focus:ring-[#1972e6]"
          >
            {SYNCHRONIZED_PORTAL_TABS.map(t => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </div>

        {/* Desktop Horizontal Tab Bar */}
        <div className="hidden sm:flex w-full overflow-x-auto pb-1.5 scrollbar-none items-center gap-1.5 border-b border-slate-200">
          {SYNCHRONIZED_PORTAL_TABS.map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`min-h-[42px] flex items-center gap-2 px-3.5 py-2 rounded-2xl font-bold text-xs whitespace-nowrap transition cursor-pointer shrink-0 ${
                  isActive 
                    ? 'bg-[#083473] text-white shadow-md shadow-sky-900/15' 
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 bg-white border border-slate-200/70'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. TAB CONTENTS */}

      {/* Tab 1: Ringkasan Anak (Dashboard Utama) */}
      {activeTab === 'ringkasan' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-3xl border border-slate-200 space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold text-slate-400">Kehadiran Anak</span>
                <CheckCircle2 size={16} className="text-emerald-500" />
              </div>
              <p className="text-2xl font-black text-emerald-600">{childAbsensi.percentage}%</p>
              <p className="text-xs text-slate-500">{childAbsensi.hadir} Hadir • {childAbsensi.sakit} Sakit • {childAbsensi.izin} Izin • {childAbsensi.alpa} Alpa</p>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold text-slate-400">Rata-Rata Capaian Nilai</span>
                <Award size={16} className="text-indigo-500" />
              </div>
              <p className="text-2xl font-black text-indigo-600">
                {averageGrade}{' '}
                {typeof averageGrade === 'number' && (
                  <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded">
                    Predikat {averageGrade >= 90 ? 'A' : averageGrade >= 80 ? 'B' : averageGrade >= 70 ? 'C' : 'D'}
                  </span>
                )}
              </p>
              <p className="text-xs text-slate-500">Capaian Akademik Kurikulum TP {settings.tahunPelajaran || '2026/2027'}</p>
            </div>

            <div className="bg-white p-5 rounded-3xl border border-slate-200 space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-bold text-slate-400">Status Pembayaran & Tabungan</span>
                <CreditCard size={16} className={childKeuangan.sisa > 0 ? "text-rose-500" : "text-emerald-500"} />
              </div>
              <p className={`text-2xl font-black ${childKeuangan.sisa > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                {childKeuangan.sisa > 0 ? `Sisa ${fmtRupiah(childKeuangan.sisa)}` : 'Lunas'}
              </p>
              <p className="text-xs text-slate-500">Saldo Tabungan: <strong>{fmtRupiah(childKeuangan.tabungan.saldo)}</strong></p>
            </div>
          </div>

          {/* Quick Notice from Homeroom Teacher */}
          <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 p-5 rounded-3xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[10px] font-black text-blue-800 uppercase tracking-wider bg-blue-100 px-2.5 py-0.5 rounded-full">
                Pesan Wali Kelas {activeChild.class}
              </span>
              <h4 className="text-sm font-black text-slate-900">{waliKelas.name}</h4>
              <p className="text-xs text-slate-600 max-w-xl">
                Ananda {activeChild.name} aktif mengikuti pembelajaran di kelas. Bapak/Ibu dapat memantau presensi, tugas harian, dan hasil tes CBT secara langsung di portal ini.
              </p>
            </div>
            <button
              onClick={() => setActiveTab('wali-kelas')}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Phone size={13} />
              <span>Hubungi Wali Kelas</span>
            </button>
          </div>

          {/* Quick Shortcuts to other modules */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button 
              onClick={() => setActiveTab('presensi')}
              className="p-4 bg-white hover:bg-slate-50 border border-slate-200 rounded-2xl text-left transition group cursor-pointer"
            >
              <Calendar className="w-5 h-5 text-purple-600 mb-2 group-hover:scale-110 transition" />
              <p className="font-extrabold text-xs text-slate-900">Jadwal & Presensi</p>
              <p className="text-[10px] text-slate-500">Pantau kehadiran harian</p>
            </button>
            <button 
              onClick={() => setActiveTab('cbt-ujian')}
              className="p-4 bg-white hover:bg-slate-50 border border-slate-200 rounded-2xl text-left transition group cursor-pointer"
            >
              <Laptop className="w-5 h-5 text-cyan-600 mb-2 group-hover:scale-110 transition" />
              <p className="font-extrabold text-xs text-slate-900">Ujian Online (CBT)</p>
              <p className="text-[10px] text-slate-500">Hasil & jadwal ujian anak</p>
            </button>
            <button 
              onClick={() => setActiveTab('tugas-anak')}
              className="p-4 bg-white hover:bg-slate-50 border border-slate-200 rounded-2xl text-left transition group cursor-pointer"
            >
              <CheckSquare className="w-5 h-5 text-rose-600 mb-2 group-hover:scale-110 transition" />
              <p className="font-extrabold text-xs text-slate-900">Tugas Belajar</p>
              <p className="text-[10px] text-slate-500">Cek tugas & PR sekolah</p>
            </button>
            <button 
              onClick={() => setActiveTab('keuangan-biaya')}
              className="p-4 bg-white hover:bg-slate-50 border border-slate-200 rounded-2xl text-left transition group cursor-pointer"
            >
              <CreditCard className="w-5 h-5 text-emerald-600 mb-2 group-hover:scale-110 transition" />
              <p className="font-extrabold text-xs text-slate-900">Keuangan & SPP</p>
              <p className="text-[10px] text-slate-500">Cek tagihan & tabungan</p>
            </button>
          </div>
        </div>
      )}

      {/* Tab 2: Presensi & Jadwal (Akademik) */}
      {activeTab === 'presensi' && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Calendar size={16} className="text-indigo-600" />
                  <span>Rekap Presensi Kehadiran {activeChild.name}</span>
                </h3>
                <p className="text-xs text-slate-500">Data terhubung langsung dengan sistem absensi QR & presensi mandiri.</p>
              </div>
              <button
                onClick={() => setActiveTab('perizinan')}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs transition active:scale-95 cursor-pointer self-start sm:self-auto"
              >
                <FileText size={14} />
                <span>+ Buat Surat Izin / Sakit</span>
              </button>
            </div>

            {/* 3 Scope Interactive Selector: Bulanan, Semester, Tahun Ajaran */}
            <div className="space-y-4">
              <div className="p-4 bg-gradient-to-r from-indigo-50/90 via-sky-50/80 to-emerald-50/80 border border-indigo-200/90 rounded-2xl space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-indigo-100 pb-2.5">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white shadow-xs">
                        🧠 Logika Pintar Aktif
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-indigo-600 text-white shadow-xs">
                        Scope Terpilih: {attendanceScope === 'monthly' ? `Bulanan (${childAbsensi.currentMonth.label})` : attendanceScope === 'semester' ? `Semester (${childAbsensi.semester.label})` : '1 Tahun Ajaran'}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-800 mt-1">
                      Hari Efektif KBM & Persentase Kehadiran Berjenjang
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Tiap bulan memiliki Hari Efektif KBM tersendiri dengan persentase kehadiran masing-masing, diakumulasikan berjenjang ke Semester dan Tahun Ajaran.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShow12MonthsTable(prev => !prev)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 border shrink-0 ${
                      show12MonthsTable
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                        : 'bg-white text-indigo-700 hover:bg-indigo-50 border-indigo-200'
                    }`}
                  >
                    <Calendar size={13} />
                    <span>{show12MonthsTable ? 'Tutup Rincian 12 Bulan' : 'Lihat Rincian 12 Bulan'}</span>
                  </button>
                </div>

                {/* 3 Scope Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* 1. Bulanan */}
                  <div className={`p-3.5 rounded-2xl border transition-all ${
                    attendanceScope === 'monthly'
                      ? 'bg-white border-2 border-indigo-500 shadow-md ring-2 ring-indigo-200'
                      : 'bg-white/80 border-slate-200 hover:border-indigo-300 hover:bg-white'
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black uppercase text-indigo-700">
                        🗓️ 1. Persentase Bulanan
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttendanceScope('monthly')}
                        className={`text-[10px] font-black px-2 py-0.5 rounded-md cursor-pointer transition ${
                          attendanceScope === 'monthly'
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700'
                        }`}
                      >
                        {attendanceScope === 'monthly' ? '✓ Aktif' : 'Pilih Scope'}
                      </button>
                    </div>

                    {/* Month Picker */}
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <select
                        value={selectedAttendanceMonth}
                        onChange={(e) => setSelectedAttendanceMonth(Number(e.target.value))}
                        className="text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 focus:ring-1 focus:ring-indigo-500 focus:outline-none"
                      >
                        {MONTH_NAMES_ID.map((name, idx) => (
                          <option key={idx} value={idx}>
                            Bulan {name}
                          </option>
                        ))}
                      </select>
                      <span className="text-[10px] font-bold text-slate-500">
                        {childAbsensi.currentMonth.effectiveDays} Hari Efektif
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between mt-2 pt-2 border-t border-slate-100">
                      <div>
                        <span className="text-[10px] text-slate-400 block font-bold">Kehadiran:</span>
                        <span className="text-xs font-bold text-slate-700">
                          {childAbsensi.currentMonth.hadir} Hadir • {childAbsensi.currentMonth.sakit} S • {childAbsensi.currentMonth.izin} I • {childAbsensi.currentMonth.alpa} A
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-lg font-black text-indigo-700 font-mono">
                          {childAbsensi.monthlyPercentage}%
                        </span>
                        <span className="text-[9px] font-bold block text-slate-500">
                          {childAbsensi.currentMonth.predicate}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 2. Semester */}
                  <div className={`p-3.5 rounded-2xl border transition-all ${
                    attendanceScope === 'semester'
                      ? 'bg-white border-2 border-emerald-500 shadow-md ring-2 ring-emerald-200'
                      : 'bg-white/80 border-slate-200 hover:border-emerald-300 hover:bg-white'
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black uppercase text-emerald-800">
                        🎓 2. Akumulasi Semester
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttendanceScope('semester')}
                        className={`text-[10px] font-black px-2 py-0.5 rounded-md cursor-pointer transition ${
                          attendanceScope === 'semester'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                        }`}
                      >
                        {attendanceScope === 'semester' ? '✓ Aktif' : 'Pilih Scope'}
                      </button>
                    </div>

                    <p className="text-xs font-bold text-slate-600 mt-1.5">
                      {childAbsensi.semester.label}
                    </p>

                    <div className="flex items-baseline justify-between mt-2 pt-2 border-t border-slate-100">
                      <div>
                        <span className="text-[10px] text-slate-400 block font-bold">Total Efektif Semester:</span>
                        <span className="text-xs font-bold text-emerald-900 font-mono">
                          {childAbsensi.semester.effectiveDays} Hari ({childAbsensi.semester.hadir} Hadir)
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-lg font-black text-emerald-700 font-mono">
                          {childAbsensi.semesterPercentage}%
                        </span>
                        <span className="text-[9px] font-bold block text-slate-500">
                          {childAbsensi.semester.predicate}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 3. Tahun Ajaran */}
                  <div className={`p-3.5 rounded-2xl border transition-all ${
                    attendanceScope === 'yearly'
                      ? 'bg-white border-2 border-sky-500 shadow-md ring-2 ring-sky-200'
                      : 'bg-white/80 border-slate-200 hover:border-sky-300 hover:bg-white'
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black uppercase text-sky-800">
                        🏫 3. Akumulasi Tahun Ajaran
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttendanceScope('yearly')}
                        className={`text-[10px] font-black px-2 py-0.5 rounded-md cursor-pointer transition ${
                          attendanceScope === 'yearly'
                            ? 'bg-sky-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-sky-50 hover:text-sky-700'
                        }`}
                      >
                        {attendanceScope === 'yearly' ? '✓ Aktif' : 'Pilih Scope'}
                      </button>
                    </div>

                    <p className="text-xs font-bold text-slate-600 mt-1.5">
                      TP {settings.tahunPelajaran || '2026/2027'} (12 Bulan)
                    </p>

                    <div className="flex items-baseline justify-between mt-2 pt-2 border-t border-slate-100">
                      <div>
                        <span className="text-[10px] text-slate-400 block font-bold">Total Efektif 1 Tahun:</span>
                        <span className="text-xs font-bold text-sky-900 font-mono">
                          {childAbsensi.yearly.effectiveDays} Hari ({childAbsensi.yearly.hadir} Hadir)
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-lg font-black text-sky-700 font-mono">
                          {childAbsensi.yearlyPercentage}%
                        </span>
                        <span className="text-[9px] font-bold block text-slate-500">
                          {childAbsensi.yearly.predicate}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Expandable 12-Month Table */}
                {show12MonthsTable && (
                  <div className="p-3.5 sm:p-4 bg-white rounded-2xl border border-indigo-200/90 shadow-xs space-y-3 mt-3 animate-in fade-in">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
                      <div>
                        <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                          <CalendarCheck size={14} className="text-indigo-600" />
                          <span>Rincian Hari Efektif & Kehadiran Per-Bulan (TP {settings.tahunPelajaran || '2026/2027'})</span>
                        </h4>
                        <p className="text-[10px] text-slate-500">
                          Setiap bulan dihitung berdasarkan hari efektif KBM masing-masing dengan persentase tersendiri sebelum diakumulasikan.
                        </p>
                      </div>
                    </div>

                    {/* Mobile 12-Month Cards */}
                    <div className="md:hidden space-y-2">
                      {childAbsensi.monthlyBreakdown.map((mb) => (
                        <div
                          key={`po-mb-mob-${mb.monthIdx}`}
                          className={`p-3 rounded-xl border space-y-2 ${
                            mb.monthIdx === selectedAttendanceMonth ? 'bg-indigo-50/70 border-indigo-300' : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-black text-xs text-slate-900">{mb.monthName}</span>
                              {mb.monthIdx === selectedAttendanceMonth && (
                                <span className="text-[9px] bg-indigo-600 text-white px-1.5 py-0.5 rounded font-black">Bulan Ini</span>
                              )}
                            </div>
                            <span className="font-mono font-black text-xs text-indigo-700">{mb.percentage}%</span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-600">
                            <span>{mb.semester} • {mb.effectiveDays} Hari Efektif</span>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-black border ${mb.predicateColor}`}>
                              {mb.predicate}
                            </span>
                          </div>
                          <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] font-bold">
                            <div className="bg-white rounded-lg py-1 text-emerald-700 border border-emerald-100">H: {mb.hadir}</div>
                            <div className="bg-white rounded-lg py-1 text-amber-700 border border-amber-100">S: {mb.sakit}</div>
                            <div className="bg-white rounded-lg py-1 text-blue-700 border border-blue-100">I: {mb.izin}</div>
                            <div className="bg-white rounded-lg py-1 text-rose-700 border border-rose-100">A: {mb.alpa}</div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 text-slate-600 uppercase text-[10px] font-black border-b border-slate-200">
                            <th className="py-2 px-2.5">Bulan</th>
                            <th className="py-2 px-2 text-center">Semester</th>
                            <th className="py-2 px-2 text-center">Hari Efektif</th>
                            <th className="py-2 px-2 text-center text-emerald-700">Hadir</th>
                            <th className="py-2 px-2 text-center text-amber-700">Sakit</th>
                            <th className="py-2 px-2 text-center text-blue-700">Izin</th>
                            <th className="py-2 px-2 text-center text-rose-700">Alpa</th>
                            <th className="py-2 px-3 text-center">Persentase (%)</th>
                            <th className="py-2 px-2 text-center">Predikat</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {childAbsensi.monthlyBreakdown.map((mb) => (
                            <tr
                              key={mb.monthIdx}
                              className={`hover:bg-slate-50 transition-colors ${
                                mb.monthIdx === selectedAttendanceMonth ? 'bg-indigo-50/50 font-bold' : ''
                              }`}
                            >
                              <td className="py-2 px-2.5 font-bold text-slate-900 flex items-center gap-1.5">
                                <span>{mb.monthName}</span>
                                {mb.monthIdx === selectedAttendanceMonth && (
                                  <span className="text-[9px] bg-indigo-600 text-white px-1.5 py-0.2 rounded font-black">
                                    Bulan Ini
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-center">
                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                                  mb.semester === 'Ganjil' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'
                                }`}>
                                  {mb.semester}
                                </span>
                              </td>
                              <td className="py-2 px-2 text-center font-mono font-bold text-slate-700">
                                {mb.effectiveDays} Hari
                              </td>
                              <td className="py-2 px-2 text-center font-mono font-bold text-emerald-700">
                                {mb.hadir}
                              </td>
                              <td className="py-2 px-2 text-center font-mono font-bold text-amber-700">
                                {mb.sakit}
                              </td>
                              <td className="py-2 px-2 text-center font-mono font-bold text-blue-700">
                                {mb.izin}
                              </td>
                              <td className="py-2 px-2 text-center font-mono font-bold text-rose-700">
                                {mb.alpa}
                              </td>
                              <td className="py-2 px-3 text-center font-mono font-black text-indigo-700">
                                {mb.percentage}%
                              </td>
                              <td className="py-2 px-2 text-center">
                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-black border ${mb.predicateColor}`}>
                                  {mb.predicate}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="bg-slate-50 font-black text-slate-800 border-t border-slate-200 text-[11px]">
                          <tr>
                            <td colSpan={2} className="py-2 px-2.5 uppercase">
                              Akumulasi 1 Tahun Ajaran:
                            </td>
                            <td className="py-2 px-2 text-center font-mono">
                              {childAbsensi.yearly.effectiveDays} Hari
                            </td>
                            <td className="py-2 px-2 text-center font-mono text-emerald-700">
                              {childAbsensi.yearly.hadir}
                            </td>
                            <td className="py-2 px-2 text-center font-mono text-amber-700">
                              {childAbsensi.yearly.sakit}
                            </td>
                            <td className="py-2 px-2 text-center font-mono text-blue-700">
                              {childAbsensi.yearly.izin}
                            </td>
                            <td className="py-2 px-2 text-center font-mono text-rose-700">
                              {childAbsensi.yearly.alpa}
                            </td>
                            <td className="py-2 px-3 text-center font-mono text-sky-700 text-xs">
                              {childAbsensi.yearlyPercentage}%
                            </td>
                            <td className="py-2 px-2 text-center">
                              <span className={`text-[10px] px-2 py-0.5 rounded-full font-black border ${childAbsensi.yearly.predicateColor}`}>
                                {childAbsensi.yearly.predicate}
                              </span>
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* 4 Metric Cards for Active Selected Scope (No Terlambat) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-2xl text-center">
                  <p className="text-[11px] font-bold text-emerald-800">Hadir (100%)</p>
                  <p className="text-xl font-black text-emerald-950 mt-0.5">{childAbsensi.hadir} Hari</p>
                </div>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-center">
                  <p className="text-[11px] font-bold text-amber-900">Sakit (80%)</p>
                  <p className="text-xl font-black text-amber-950 mt-0.5">{childAbsensi.sakit} Hari</p>
                </div>
                <div className="p-3 bg-blue-50/70 border border-blue-200/70 rounded-2xl text-center">
                  <p className="text-[11px] font-bold text-blue-900">Dispensasi & Izin (60%)</p>
                  <p className="text-xl font-black text-blue-950 mt-0.5">{childAbsensi.izin} Hari</p>
                </div>
                <div className="p-3 bg-rose-50 border border-rose-100 rounded-2xl text-center">
                  <p className="text-[11px] font-bold text-rose-800">Alpa (0%)</p>
                  <p className="text-xl font-black text-rose-950 mt-0.5">{childAbsensi.alpa} Hari</p>
                </div>
              </div>
            </div>
          </div>

          {/* Jadwal Pelajaran Mingguan */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Clock size={16} className="text-indigo-600" />
              <span>Jadwal Belajar Rombel Kelas {activeChild.class} (3x Pertemuan per Minggu)</span>
            </h3>

            {childJadwal.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">Jadwal belajar untuk kelas ini belum ditentukan oleh waka kurikulum.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {childJadwal.map((sesi, idx) => (
                  <div key={idx} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
                    <span className="text-[10px] font-black uppercase text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
                      {sesi.hari} • {sesi.jam}
                    </span>
                    <h4 className="font-extrabold text-xs text-slate-900 mt-1">{sesi.mapel}</h4>
                    <p className="text-[11px] text-slate-500">Tutor/Guru: {sesi.guru}</p>
                    <p className="text-[10px] text-slate-400">Ruangan: {sesi.ruang}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Surat Izin & Sakit (Akademik) */}
      {activeTab === 'perizinan' && (
        <PengajuanIzinPortal
          student={activeChild}
          submittedBy="Orang Tua"
          parentDefaultName={activeChild.parentName || activeChild.fatherName || activeChild.NamaIbu}
          parentDefaultPhone={activeChild.parentPhone || activeChild.phone}
        />
      )}

      {/* Tab 4: Nilai & Rapor Anak (Akademik) */}
      {activeTab === 'nilai' && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Award size={16} className="text-amber-500" />
                  <span>Hasil Capaian Belajar & Rapor Digital {activeChild.name}</span>
                </h3>
                <p className="text-xs text-slate-500">TP {settings.tahunPelajaran || '2026/2027'} • Nilai Rata-Rata: <strong>{averageGrade !== '-' && averageGrade > 0 ? averageGrade : '-'}</strong></p>
              </div>
              {childGrades.length > 0 && (
                <button onClick={() => window.print()} className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition cursor-pointer self-start sm:self-auto">
                  <Printer size={14} />
                  <span>Cetak Rapor Siswa</span>
                </button>
              )}
            </div>

            {childGrades.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
                <Award size={32} className="mx-auto text-slate-400" />
                <p className="text-sm font-bold text-slate-700">Belum Ada Lembar Nilai Rapor</p>
                <p className="text-xs text-slate-500">Nilai capaian belajar & rapor digital ananda akan tampil otomatis setelah dewan guru menginput nilai semester ini ke database spreadsheet.</p>
              </div>
            ) : (
              <>
                {/* Mobile Rapor Cards */}
                <div className="md:hidden space-y-2.5">
                  {childGrades.map((g, idx) => (
                    <div key={`po-grd-mob-${idx}`} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-bold text-sm text-slate-900 leading-snug">{g.mapel}</h4>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-black text-lg text-indigo-700 block leading-none">{g.nilaiAkhir}</span>
                          <span className="inline-block mt-1 font-extrabold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px]">
                            Predikat {g.predikat}
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                        <div className="bg-white rounded-xl py-1.5 border border-slate-200/70">
                          <span className="block text-[10px] text-slate-400">Formatif</span>
                          <strong className="font-mono text-slate-800">{g.tp1}</strong>
                        </div>
                        <div className="bg-white rounded-xl py-1.5 border border-slate-200/70">
                          <span className="block text-[10px] text-slate-400">STS</span>
                          <strong className="font-mono text-slate-800">{g.sts}</strong>
                        </div>
                        <div className="bg-white rounded-xl py-1.5 border border-slate-200/70">
                          <span className="block text-[10px] text-slate-400">SAS</span>
                          <strong className="font-mono text-slate-800">{g.sas}</strong>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">{g.deskripsi}</p>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 font-extrabold uppercase text-[10px] border-y border-slate-200">
                      <tr>
                        <th className="py-3 px-3">No</th>
                        <th className="py-3 px-3">Mata Pelajaran</th>
                        <th className="py-3 px-2 text-center">Formatif</th>
                        <th className="py-3 px-2 text-center">STS</th>
                        <th className="py-3 px-2 text-center">SAS</th>
                        <th className="py-3 px-3 text-center">Nilai Akhir</th>
                        <th className="py-3 px-2 text-center">Predikat</th>
                        <th className="py-3 px-3">Capaian Kompetensi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {childGrades.map((g, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/60 transition">
                          <td className="py-3 px-3 text-slate-400 font-mono">{idx + 1}</td>
                          <td className="py-3 px-3 font-bold text-slate-800">{g.mapel}</td>
                          <td className="py-3 px-2 text-center font-mono">{g.tp1}</td>
                          <td className="py-3 px-2 text-center font-mono">{g.sts}</td>
                          <td className="py-3 px-2 text-center font-mono">{g.sas}</td>
                          <td className="py-3 px-3 text-center font-black text-indigo-700">{g.nilaiAkhir}</td>
                          <td className="py-3 px-2 text-center">
                            <span className="font-extrabold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px]">
                              {g.predikat}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-slate-600 text-[11px] max-w-xs">{g.deskripsi}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {(() => {
            const childRapors = getStudentBerkasRaporList((db.get('berkas_rapor') as any[]) || [], activeChild);
            return (
              <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <BookOpen size={16} className="text-indigo-600" />
                      <span>Arsip File Rapor Digital {activeChild.name} per Kelas &amp; Semester</span>
                    </h3>
                    <p className="text-xs text-slate-500">Dokumen scan/PDF resmi buku rapor ananda per jenjang kelas &amp; semester</p>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-black self-start sm:self-auto">
                    {childRapors.length} Berkas Rapor
                  </span>
                </div>

                {childRapors.length === 0 ? (
                  <div className="p-6 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
                    Belum ada file scan/PDF rapor per kelas yang diunggah oleh sekolah untuk ananda.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {childRapors.map(r => (
                      <div key={r.BerkasRaporID} className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200/90 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 text-[10px] font-black">
                              {formatClassLabel(r.Kelas, true)}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 text-[10px] font-bold">
                              {r.Semester} • TP {r.TahunPelajaran}
                            </span>
                          </div>
                          <p className="text-xs font-black text-slate-900 line-clamp-2">{r.NamaDokumen}</p>
                          <p className="text-[11px] text-slate-500">{r.JenisRapor} • {r.TanggalUpload || '-'}</p>
                        </div>
                        <a
                          href={r.FileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition shadow-2xs"
                        >
                          <ExternalLink size={13} />
                          <span>Buka / Unduh Rapor</span>
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Tab 5: Ujian Online CBT Anak */}
      {activeTab === 'cbt-ujian' && (
        <div className="space-y-6">
          {/* Hasil Nilai Ujian */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Laptop size={16} className="text-cyan-600" />
              <span>Riwayat & Hasil Nilai Ujian CBT {activeChild.name}</span>
            </h3>

            {childCbtList.results.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-400 text-xs">
                Belum ada rekaman nilai ujian CBT yang diselesaikan ananda.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {childCbtList.results.map((res, idx) => (
                  <div key={idx} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between gap-3">
                    <div>
                      <h4 className="font-extrabold text-xs text-slate-900">{res.nama}</h4>
                      <p className="text-[11px] text-slate-500">{res.mapel} • {res.tanggal}</p>
                      <p className="text-[10px] text-slate-400 mt-1">Benar: {res.benar} / Salah: {res.salah} ({res.totalSoal} Soal)</p>
                    </div>
                    <div className="text-right">
                      <span className="text-xl font-black text-indigo-600 block">{res.nilai}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        res.status === 'Tuntas' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                      }`}>
                        {res.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Jadwal Ujian Aktif Rombel */}
          <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
            <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Clock size={16} className="text-indigo-600" />
              <span>Jadwal Ujian CBT Kelas {activeChild.class}</span>
            </h3>

            {childCbtList.exams.length === 0 ? (
              <div className="p-6 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-400 text-xs">
                Tidak ada agenda ujian aktif saat ini untuk rombel kelas ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {childCbtList.exams.map((u, idx) => (
                  <div key={idx} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-1">
                    <span className="text-[10px] font-black uppercase text-cyan-700 bg-cyan-50 px-2 py-0.5 rounded">
                      {u.mapel}
                    </span>
                    <h4 className="font-extrabold text-xs text-slate-900 mt-1">{u.judul}</h4>
                    <p className="text-[11px] text-slate-500">Durasi: {u.durasi} menit • {u.soal} Soal</p>
                    <p className="text-[10px] text-slate-400">Jadwal: {u.tanggal}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 6: Tugas Belajar Anak (Penugasan) */}
      {activeTab === 'tugas-anak' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <CheckSquare size={16} className="text-rose-600" />
            <span>Monitoring Penugasan Belajar (PR & Tugas KBM)</span>
          </h3>

          {childTugas.tasks.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 text-slate-400 text-xs">
              Belum ada tugas belajar aktif yang diberikan oleh guru untuk kelas ini.
            </div>
          ) : (
            <div className="space-y-3">
              {childTugas.tasks.map((task, idx) => (
                <div key={idx} className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold bg-rose-50 text-rose-700 px-2 py-0.5 rounded">
                        {task.mapel}
                      </span>
                      <span className="text-[11px] text-slate-400">• Tenggat: {task.tenggat}</span>
                    </div>
                    <h4 className="font-extrabold text-xs text-slate-900 mt-1">{task.judul}</h4>
                    <p className="text-[11px] text-slate-500">Guru: {task.guru}</p>
                    {task.catatanGuru && (
                      <p className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded mt-1 inline-block">
                        Catatan Guru: "{task.catatanGuru}"
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center">
                    {task.isSubmitted ? (
                      <div className="text-right">
                        <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full block">
                          ✓ Sudah Dikumpulkan
                        </span>
                        {task.nilai !== null && task.nilai !== undefined && (
                          <span className="text-xs font-black text-indigo-700 mt-0.5 block">
                            Nilai: {task.nilai}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[10px] font-black bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">
                        Belum Dikumpulkan
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 7: Biaya & Tabungan (Keuangan) */}
      {activeTab === 'keuangan-biaya' && (
        <div className="space-y-6">
          {/* Status Keuangan Card - 4 Metric Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Total Tagihan Biaya</span>
              <p className="text-lg sm:text-xl font-black text-slate-900 font-mono mt-0.5">{fmtRupiah(childKeuangan.totalTagihan)}</p>
              <p className="text-[10px] text-slate-400">Kewajiban Biaya Pendidikan</p>
            </div>
            <div className="bg-emerald-50/70 p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-emerald-200/80 shadow-2xs space-y-1">
              <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider block">Total Terbayar Sah</span>
              <p className="text-lg sm:text-xl font-black text-emerald-700 font-mono mt-0.5">{fmtRupiah(childKeuangan.totalBayar)}</p>
              <p className="text-[10px] text-emerald-600">Kwitansi Kasir & Sah</p>
            </div>
            <div className={`p-4 sm:p-5 rounded-2xl sm:rounded-3xl border shadow-2xs space-y-1 ${
              childKeuangan.sisa > 0 ? 'bg-rose-100/90 border-rose-300' : 'bg-emerald-100/90 border-emerald-300'
            }`}>
              <span className={`text-[11px] font-bold uppercase tracking-wider block ${
                childKeuangan.sisa > 0 ? 'text-rose-900' : 'text-emerald-900'
              }`}>
                Sisa Tunggakan
              </span>
              <p className={`text-lg sm:text-xl font-black font-mono mt-0.5 ${
                childKeuangan.sisa > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}>
                {childKeuangan.sisa > 0 ? `-${fmtRupiah(childKeuangan.sisa)}` : 'LUNAS (Rp 0)'}
              </p>
              <p className={`text-[10px] font-medium ${
                childKeuangan.sisa > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}>
                {childKeuangan.sisa > 0 ? 'Harap diselesaikan tepat waktu' : 'Bebas Tanggungan Biaya (LUNAS)'}
              </p>
            </div>
            <div className="bg-indigo-50/70 p-4 sm:p-5 rounded-2xl sm:rounded-3xl border border-indigo-200/80 shadow-2xs space-y-1">
              <span className="text-[11px] font-bold text-indigo-800 uppercase tracking-wider block">Saldo Tabungan Anak</span>
              <p className="text-lg sm:text-xl font-black text-indigo-700 font-mono mt-0.5">{fmtRupiah(childKeuangan.tabungan.saldo)}</p>
              <p className="text-[10px] text-indigo-600">Buku Tabungan Siswa</p>
            </div>
          </div>

          {/* 3-Column Responsive Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Kolom 1: Daftar Tagihan Siswa */}
            <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <CreditCard size={17} className="text-emerald-600" />
                  <span>Daftar Tagihan Siswa</span>
                </h3>
                <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-lg">
                  {childKeuangan.tagihan.length} Pos Biaya
                </span>
              </div>

              {childKeuangan.tagihan.length === 0 ? (
                <div className="p-6 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-1">
                  <CreditCard size={28} className="mx-auto text-slate-400" />
                  <p className="text-xs font-bold text-slate-700">Tidak Ada Tagihan Aktif</p>
                  <p className="text-[11px] text-slate-500">Tidak ada tanggungan biaya yang perlu dibayar.</p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                  {childKeuangan.tagihan.map((t, idx) => {
                    const isLunas = t.status === 'Lunas';
                    return (
                      <div key={idx} className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-bold text-xs text-slate-900 truncate block">
                              {t.namaBiaya || 'Biaya Pendidikan'}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              Tempo: {t.jatuhTempo || '-'}
                            </span>
                          </div>
                          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${
                            isLunas ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-rose-100 text-rose-800 border border-rose-200'
                          }`}>
                            {t.status}
                          </span>
                        </div>
                        <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-xs">
                          <span className="text-[11px] text-slate-500">Total: <strong>{fmtRupiah(t.nominal)}</strong></span>
                          {!isLunas && (
                            <span className="font-bold text-rose-600 font-mono text-[11px]">Sisa: {fmtRupiah(t.sisaTagihan)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Kolom 2: Riwayat Pembayaran Sah & Kwitansi Resmi */}
            <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Receipt size={17} className="text-sky-600" />
                  <span>Riwayat Bayar & Kwitansi</span>
                </h3>
                <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-lg">
                  {childKeuangan.pembayaran.length} Transaksi
                </span>
              </div>

              {childKeuangan.pembayaran.length === 0 ? (
                <div className="p-6 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-1">
                  <Receipt size={28} className="mx-auto text-slate-400" />
                  <p className="text-xs font-bold text-slate-700">Belum Ada Riwayat Bayar</p>
                  <p className="text-[11px] text-slate-500">Bukti pembayaran dan kwitansi resmi kasir sekolah akan muncul di sini setelah transaksi disahkan.</p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                  {childKeuangan.pembayaran.map((p, idx) => (
                    <div key={idx} className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-bold text-xs text-slate-900 truncate block">
                            {p.namaBiaya || 'Biaya Pendidikan'}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {p.noKwitansi} • {p.tanggal}
                          </span>
                        </div>
                        <span className="font-mono font-black text-xs text-emerald-700 shrink-0">
                          {fmtRupiah(p.nominal)}
                        </span>
                      </div>
                      <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
                        <span className="text-slate-500 truncate max-w-[140px]">{p.metode}</span>
                        <button
                          type="button"
                          onClick={() => setSelectedKwitansi(p)}
                          className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-[10px] font-black flex items-center gap-1 transition cursor-pointer"
                        >
                          <Printer size={11} />
                          <span>Cetak Kwitansi</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Kolom 3: Tabungan Siswa */}
            <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Wallet size={17} className="text-indigo-600" />
                  <span>Buku Tabungan Siswa</span>
                </h3>
                <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-100">
                  {childKeuangan.tabungan.riwayat.length} Mutasi
                </span>
              </div>

              {childKeuangan.tabungan.riwayat.length === 0 ? (
                <div className="p-6 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-1">
                  <Wallet size={28} className="mx-auto text-slate-400" />
                  <p className="text-xs font-bold text-slate-700">Belum Ada Transaksi Tabungan</p>
                  <p className="text-[11px] text-slate-500">Saldo tabungan anak yang tersimpan aman di kas sekolah akan muncul di sini.</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {childKeuangan.tabungan.riwayat.map((tr, idx) => (
                    <div key={idx} className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-bold text-slate-800">{tr.keterangan}</p>
                        <p className="text-[10px] text-slate-400">{tr.tanggal}</p>
                      </div>
                      <span className={`font-mono font-black ${tr.isSetor ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {tr.isSetor ? '+' : '-'}{fmtRupiah(tr.nominal)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 8: Biodata Anak (Master Data) */}
      {activeTab === 'biodata-anak' && (
        <div className="bg-white p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-slate-200 space-y-4">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <User size={16} className="text-indigo-600" />
            <span>Biodata Lengkap Siswa & Data Keluarga</span>
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-slate-50 rounded-2xl space-y-2 border border-slate-200 min-w-0">
              <h4 className="font-extrabold text-xs uppercase tracking-wider text-indigo-700">Identitas Siswa</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5 border-b border-slate-200">
                <span className="text-slate-500">Nama Lengkap</span>
                <span className="sm:col-span-2 font-bold text-slate-900 break-words">{activeChild.name}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5 border-b border-slate-200">
                <span className="text-slate-500">NISN</span>
                <span className="sm:col-span-2 font-mono font-bold text-slate-900">{activeChild.nisn || '-'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5 border-b border-slate-200">
                <span className="text-slate-500">Kelas / Rombel</span>
                <span className="sm:col-span-2 font-bold text-slate-900">{activeChild.class}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5 border-b border-slate-200">
                <span className="text-slate-500">Jenis Kelamin</span>
                <span className="sm:col-span-2 font-bold text-slate-900">{activeChild.gender === 'P' ? 'Perempuan' : 'Laki-Laki'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5">
                <span className="text-slate-500">Status</span>
                <span className="sm:col-span-2 font-bold text-emerald-600">{activeChild.status || 'Aktif'}</span>
              </div>
            </div>

            <div className="p-4 bg-slate-50 rounded-2xl space-y-2 border border-slate-200 min-w-0">
              <h4 className="font-extrabold text-xs uppercase tracking-wider text-indigo-700">Data Orang Tua / Kontak</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5 border-b border-slate-200">
                <span className="text-slate-500">Nama Orang Tua</span>
                <span className="sm:col-span-2 font-bold text-slate-900 break-words">{activeChild.parentName || activeChild.fatherName || activeChild.NamaIbu || '-'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5 border-b border-slate-200">
                <span className="text-slate-500">No. HP / WA</span>
                <span className="sm:col-span-2 font-bold text-slate-900">{activeChild.parentPhone || activeChild.phone || '-'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5 border-b border-slate-200">
                <span className="text-slate-500">Wali Kelas</span>
                <span className="sm:col-span-2 font-bold text-indigo-700 break-words">{waliKelas.name}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-0.5 sm:gap-2 py-1.5">
                <span className="text-slate-500">Tahun Ajaran</span>
                <span className="sm:col-span-2 font-bold text-slate-900">{settings.tahunPelajaran || '2026/2027'}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 9: Kontak Wali Kelas */}
      {activeTab === 'wali-kelas' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <MessageSquare size={16} className="text-indigo-600" />
            <span>Kontak & Konsultasi dengan Wali Kelas</span>
          </h3>

          <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-black text-lg">
                {waliKelas.name.charAt(0)}
              </div>
              <div>
                <h4 className="font-extrabold text-sm text-slate-900">{waliKelas.name}</h4>
                <p className="text-xs text-slate-500">Wali Kelas {activeChild.class}</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Bapak/Ibu wali murid dapat berkonsultasi mengenai perkembangan akademik, kedisiplinan, izin sakit, maupun administrasi sekolah ananda {activeChild.name}.
            </p>

            <div className="flex flex-wrap gap-2 pt-2">
              {waliKelas.phone ? (
                <a
                  href={`https://wa.me/${waliKelas.phone.replace(/[^0-9]/g, '')}?text=Assalamu%27alaikum%20Bapak%2FIbu%20${encodeURIComponent(waliKelas.name)}%2C%20saya%20orang%20tua%20dari%20${encodeURIComponent(activeChild.name)}%20(Kelas%20${encodeURIComponent(activeChild.class)})`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-xs"
                >
                  <Phone size={13} />
                  <span>Hubungi via WhatsApp ({waliKelas.phone})</span>
                </a>
              ) : (
                <span className="px-4 py-2.5 bg-slate-100 text-slate-500 text-xs font-bold rounded-xl border border-slate-200 flex items-center gap-1.5">
                  <Phone size={13} />
                  <span>Nomor WhatsApp wali kelas belum diisi</span>
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 10: Status SPMB Anak (Jika pendaftar baru) */}
      {activeTab === 'spmb-anak' && (
        <div className="bg-white p-6 rounded-3xl border border-slate-200 space-y-4">
          <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <BookOpen size={16} className="text-amber-600" />
            <span>Status Penerimaan & Pendaftaran Siswa Baru (SPMB)</span>
          </h3>

          <div className="p-5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400">Status Pendaftaran SPMB</span>
                <h4 className="font-extrabold text-sm text-slate-900 mt-0.5">{activeChild.name}</h4>
              </div>
              <span className="px-3 py-1 bg-emerald-100 text-emerald-800 rounded-xl text-xs font-black">
                {childSpmb?.status || 'Terverifikasi & Diterima'}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Ananda telah resmi tercatat sebagai siswa aktif pada Rombongan Belajar Karang Taruna Tambora Kelas <strong>{activeChild.class}</strong>.
            </p>
          </div>
        </div>
      )}

      {/* MODAL KWITANSI PEMBAYARAN RESMI ORANG TUA */}
      {selectedKwitansi && (
        <KwitansiInvoiceModal
          invoiceId={selectedKwitansi.invoiceId || selectedKwitansi.id}
          invoiceData={selectedKwitansi}
          onClose={() => setSelectedKwitansi(null)}
        />
      )}
    </div>
  );
}
