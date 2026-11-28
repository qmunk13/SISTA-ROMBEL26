import React, { useState, useMemo, useEffect } from 'react';
import {
  HeartHandshake,
  Users,
  FileCheck,
  Gift,
  Plus,
  Search,
  Download,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  CreditCard,
  ExternalLink,
  Calendar,
  X,
  MapPin,
  FileSpreadsheet
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStore } from '../../store';
import { Student, RiwayatSantunanItem } from '../../types';
import { DEFAULT_APP_CONFIG } from '../../data/config';
import { db } from '../../data/db';
import { StudentAvatar, normalizePhotoUrl } from '../akademik/StudentAvatar';
import { exportToExcel } from '../../lib/excel';

interface LayananSosialYatimModuleProps {
  initialSubTab?: string;
}

const normalizeSosialSubTab = (sub?: string): 'daftar' | 'kjp' | 'santunan' | 'audit' => {
  const clean = String(sub || '').toLowerCase().trim();
  if (clean === 'beasiswa-pip' || clean === 'kjp') return 'kjp';
  if (clean === 'santunan-yatim' || clean === 'santunan') return 'santunan';
  if (clean === 'laporan' || clean === 'audit') return 'audit';
  return 'daftar';
};

const extractStartYear = (taOrDate?: string): number | null => {
  const clean = String(taOrDate || '').trim();
  const m = clean.match(/(20\d{2})/);
  return m ? Number(m[1]) : null;
};

const normalizeSemesterLabel = (val?: string): 'Ganjil' | 'Genap' | '' => {
  const s = String(val || '').toLowerCase().trim();
  if (!s) return '';
  if (s.includes('ganjil') || s === '1' || s === 'i') return 'Ganjil';
  if (s.includes('genap') || s === '2' || s === 'ii') return 'Genap';
  return '';
};

const cleanKelurahanText = (rawVal: any, fallbackAlamat?: string): string => {
  const raw = String(rawVal ?? '').trim();
  const low = raw.toLowerCase();
  if (raw && raw !== '-' && raw !== '--' && low !== 'null' && low !== 'undefined' && low !== 'belum terdata') {
    const cleaned = raw.replace(/^(kelurahan|kel\.?|desa)\s+/i, '').trim();
    if (cleaned === cleaned.toUpperCase() || cleaned === cleaned.toLowerCase()) {
      return cleaned.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
    }
    return cleaned;
  }
  const addr = String(fallbackAlamat || '').trim();
  if (addr) {
    const matchKel = addr.match(/(?:Kelurahan|Desa|Kel\.?)\s+([A-Za-z\s]+?)(?:,|$|\s+RT|\s+RW)/i);
    if (matchKel && matchKel[1]) {
      const ext = matchKel[1].trim();
      return ext.replace(/\w\S*/g, (txt) => txt.charAt(0).toUpperCase() + txt.substring(1).toLowerCase());
    }
  }
  return '';
};

const getStudentKelurahan = (s: Student): string => {
  return cleanKelurahanText(
    s.kelurahan ?? (s as any).Kelurahan ?? (s as any).kel ?? (s as any).desa ?? (s as any).Desa,
    s.alamat || (s as any).address || (s as any).Alamat
  );
};

const getStudentPhotoRaw = (s: Student): string => {
  return String(
    s.fotoUrl ||
      (s as any).foto ||
      (s as any).PasFoto ||
      (s as any).photo ||
      (s as any).Photo ||
      (s as any).avatar ||
      ''
  ).trim();
};

const derivePeriodFromDate = (dateStr?: string): { tahunAjaran: string; semester: 'Ganjil' | 'Genap' } | null => {
  const s = String(dateStr || '').trim();
  if (!s) return null;
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})/);
  let year: number | null = null;
  let month: number | null = null;
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
  } else {
    const dmyMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dmyMatch) {
      month = Number(dmyMatch[2]);
      year = Number(dmyMatch[3]);
    }
  }
  if (!year || !month) return null;
  if (month >= 7) {
    return { tahunAjaran: `${year}/${year + 1}`, semester: 'Ganjil' };
  }
  return { tahunAjaran: `${year - 1}/${year}`, semester: 'Genap' };
};

export default function LayananSosialYatimModule({ initialSubTab }: LayananSosialYatimModuleProps = {}) {
  const { students, updateStudent, settings } = useStore();
  const [activeTab, setActiveTab] = useState<'daftar' | 'kjp' | 'santunan' | 'audit'>(() => normalizeSosialSubTab(initialSubTab));

  useEffect(() => {
    if (initialSubTab) {
      setActiveTab(normalizeSosialSubTab(initialSubTab));
    }
  }, [initialSubTab]);

  const activeTaDefault = String(settings?.tahunPelajaran || '2026/2027').trim() || '2026/2027';
  const activeSemDefault = normalizeSemesterLabel(settings?.semester) || 'Ganjil';

  const [selectedTahunAjaran, setSelectedTahunAjaran] = useState<string>(activeTaDefault);
  const [selectedSemester, setSelectedSemester] = useState<string>(activeSemDefault);
  const [filterKeaktifan, setFilterKeaktifan] = useState<'semua' | 'aktif' | 'nonaktif'>('semua');
  const [filterKelurahan, setFilterKelurahan] = useState<string>('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatusAnak, setFilterStatusAnak] = useState<string>('semua');
  const [filterKelas, setFilterKelas] = useState<string>('semua');
  const [isSyncing, setIsSyncing] = useState(false);

  // Modal State for adding/editing KJP
  const [isKjpModalOpen, setIsKjpModalOpen] = useState(false);
  const [selectedStudentForKjp, setSelectedStudentForKjp] = useState<Student | null>(null);
  const [kjpFormData, setKjpFormData] = useState({
    penerimaKjp: true,
    nomorKjp: '',
    bankKjp: 'Bank DKI',
    noRekeningKjp: '',
    sktmUrl: '',
    kartuKjpUrl: '',
    bukuRekeningKjpUrl: ''
  });

  // Modal State for recording Santunan
  const [isSantunanModalOpen, setIsSantunanModalOpen] = useState(false);
  const [santunanForm, setSantunanForm] = useState<{
    targetType: 'single' | 'semua_yatim' | 'semua_kjp';
    siswaId: string;
    tahunAjaran: string;
    semester: string;
    jenisBantuan: string;
    nominal: number;
    bentukBantuan: string;
    sumberDana: string;
    tanggalPenyaluran: string;
    buktiPenyaluranUrl: string;
    keterangan: string;
  }>({
    targetType: 'single',
    siswaId: '',
    tahunAjaran: activeTaDefault,
    semester: activeSemDefault,
    jenisBantuan: 'Santunan Yatim & Piatu',
    nominal: 500000,
    bentukBantuan: 'Uang Tunai',
    sumberDana: 'Kas Sosial Yayasan & Donatur',
    tanggalPenyaluran: new Date().toISOString().slice(0, 10),
    buktiPenyaluranUrl: '',
    keterangan: 'Penyaluran santunan berkala'
  });

  // Keep santunan modal period synced when active global filter changes
  useEffect(() => {
    setSantunanForm(prev => ({
      ...prev,
      tahunAjaran: selectedTahunAjaran === 'Semua' ? activeTaDefault : selectedTahunAjaran,
      semester: selectedSemester === 'Semua' ? activeSemDefault : selectedSemester
    }));
  }, [selectedTahunAjaran, selectedSemester, activeTaDefault, activeSemDefault]);

  // Riwayat Santunan Log state (Loaded from sheet SANTUNAN_LOG and db)
  const [santunanList, setSantunanList] = useState<RiwayatSantunanItem[]>(() => {
    return db.get<any>('SANTUNAN_LOG') || db.get<any>('santunan_log') || [];
  });

  useEffect(() => {
    // Fetch live SANTUNAN_LOG from server/spreadsheet
    fetch('/api/sheet-data/SANTUNAN_LOG')
      .then(r => r.ok ? r.json() : null)
      .then(res => {
        if (res?.success && Array.isArray(res.data) && res.data.length > 0) {
          const mapped: RiwayatSantunanItem[] = res.data.map((r: any, idx: number) => {
            const tgl = String(r.TanggalPenyaluran || r.tanggalPenyaluran || r.Tanggal || '-').trim();
            const derived = derivePeriodFromDate(tgl);
            const rawTa = String(r.TahunAjaran || r.tahunAjaran || derived?.tahunAjaran || '').trim();
            const rawSem = normalizeSemesterLabel(r.Semester || r.semester || r.TahapPeriode) || derived?.semester || '';
            return {
              id: r.BantuanID || r.SantunanID || r.bantuanId || `SNT-${idx + 1}`,
              bantuanId: r.BantuanID || r.SantunanID || r.bantuanId,
              siswaId: r.SiswaID || r.siswaId || '',
              noPdkt: r.NoPDKT || r.noPdkt || '',
              nisn: r.NISN || r.nisn || '',
              namaSiswa: r.NamaSiswa || r.namaSiswa || '-',
              kelas: r.Kelas || r.kelas || '-',
              kelurahan: cleanKelurahanText(r.Kelurahan || r.kelurahan || '') || '-',
              tahunAjaran: rawTa || activeTaDefault,
              semester: rawSem || activeSemDefault,
              jenisBantuan: r.JenisBantuan || r.jenisBantuan || 'Santunan',
              kategoriPenerima: r.KategoriPenerima || r.kategoriPenerima || 'Yatim',
              nominal: Number(r.Nominal || r.nominal || 0),
              bentukBantuan: r.BentukBantuan || r.bentukBantuan || 'Uang Tunai',
              sumberDana: r.SumberDana_Donatur || r.Donatur_Sumber || r.sumberDana || '-',
              tanggalPenyaluran: tgl,
              statusPenyaluran: r.StatusPenyaluran || r.statusPenyaluran || 'Tersalurkan',
              buktiPenyaluranUrl: r.BuktiPenyaluranUrl || r.BuktiUrl || r.buktiPenyaluranUrl || '',
              keterangan: r.Keterangan || r.keterangan || ''
            };
          });
          setSantunanList(mapped);
          db.set('SANTUNAN_LOG', mapped, { skipPush: true });
        }
      })
      .catch(() => {});
  }, [activeTaDefault, activeSemDefault]);

  // Master data untuk Tahun Ajaran, Kelulusan, Alumni, Mutasi
  const availableTahunAjaran = useMemo(() => {
    const taSet = new Set<string>();
    taSet.add(activeTaDefault);
    taSet.add('2025/2026');
    taSet.add('2026/2027');

    const masterTa = db.get<any>('TAHUN_AJARAN') || [];
    masterTa.forEach((row: any) => {
      const nm = String(row.Nama || row.nama || '').trim();
      if (nm && /\d{4}/.test(nm)) taSet.add(nm);
    });

    const masterSem = db.get<any>('SEMESTER') || [];
    masterSem.forEach((row: any) => {
      const ta = String(row.TahunPelajaran || row.TahunAjaran || row.tahunPelajaran || '').trim();
      if (ta && /\d{4}/.test(ta)) taSet.add(ta);
    });

    santunanList.forEach(item => {
      const derived = derivePeriodFromDate(item.tanggalPenyaluran);
      const ta = String(item.tahunAjaran || derived?.tahunAjaran || '').trim();
      if (ta && /\d{4}/.test(ta)) taSet.add(ta);
    });

    students.forEach(s => {
      const y = extractStartYear(String(s.tahunMasuk || (s as any).TahunMasuk || ''));
      if (y && y >= 2018 && y <= 2035) {
        taSet.add(`${y}/${y + 1}`);
      }
    });

    return Array.from(taSet).sort((a, b) => (extractStartYear(b) || 0) - (extractStartYear(a) || 0));
  }, [activeTaDefault, santunanList, students]);

  const kelulusanMap = useMemo(() => {
    const map = new Map<string, number>();
    const kelulusanRows = [...(db.get<any>('KELULUSAN') || []), ...(db.get<any>('ALUMNI') || [])];
    kelulusanRows.forEach((row: any) => {
      const y = Number(row.TahunLulus || row.tahunLulus || 0);
      if (!y) return;
      [row.SiswaID, row.NoPDKT, row.NISN, row.NamaSiswa, row.Nama].forEach(tok => {
        const clean = String(tok || '').trim().toUpperCase();
        if (clean && clean !== '-') map.set(clean, y);
      });
    });
    return map;
  }, []);

  // Determine student active status in the selected Academic Year
  const getStudentStatusInPeriod = (s: Student, targetTa: string): {
    label: 'Aktif' | 'Tidak Aktif' | 'Lulus' | 'Keluar / Mutasi' | 'Belum Masuk';
    isActive: boolean;
    badgeClass: string;
    detail: string;
  } => {
    const rawStatus = String(s.status || 'Aktif').trim();
    const statUp = rawStatus.toUpperCase();
    const taStart = targetTa === 'Semua' ? null : extractStartYear(targetTa);

    const masukYear = extractStartYear(String(s.tahunMasuk || (s as any).TahunMasuk || ''));
    if (taStart && masukYear && masukYear > taStart) {
      return {
        label: 'Belum Masuk',
        isActive: false,
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-300',
        detail: `Masuk TA ${masukYear}/${masukYear + 1}`
      };
    }

    const tokKeys = [s.id, s.nopdkt, s.nisn, s.name]
      .map(v => String(v || '').trim().toUpperCase())
      .filter(Boolean);
    let lulusYear: number | undefined;
    for (const k of tokKeys) {
      if (kelulusanMap.has(k)) {
        lulusYear = kelulusanMap.get(k);
        break;
      }
    }
    if (lulusYear && taStart && lulusYear <= taStart) {
      return {
        label: 'Lulus',
        isActive: false,
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        detail: `Lulus ${lulusYear}`
      };
    }

    if (statUp.includes('LULUS') || statUp.includes('ALUMNI')) {
      return {
        label: 'Lulus',
        isActive: false,
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        detail: targetTa === 'Semua' ? 'Alumni / Lulus' : `Sudah Lulus`
      };
    }

    if (statUp.includes('KELUAR') || statUp.includes('PINDAH') || statUp.includes('MUTASI') || statUp.includes('DROP')) {
      return {
        label: 'Keluar / Mutasi',
        isActive: false,
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        detail: rawStatus
      };
    }

    if (statUp.includes('TIDAK') || statUp.includes('NONAKTIF') || statUp.includes('NON-AKTIF') || statUp.includes('CUTI') || statUp === 'BELUM') {
      return {
        label: 'Tidak Aktif',
        isActive: false,
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
        detail: rawStatus
      };
    }

    return {
      label: 'Aktif',
      isActive: true,
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      detail: targetTa === 'Semua' ? 'Terdaftar Aktif' : `Aktif di TA ${targetTa}`
    };
  };

  // Preserve ALL students so user can inspect both Aktif & Tidak Aktif per Tahun Ajaran
  const allStudents = useMemo(() => {
    return (students || []).filter(Boolean);
  }, [students]);

  const activeStudents = useMemo(() => {
    return allStudents.filter(s => getStudentStatusInPeriod(s, selectedTahunAjaran).isActive);
  }, [allStudents, selectedTahunAjaran, kelulusanMap]);

  // Normalize student orphan status
  const getCalculatedStatus = (s: Student): 'Yatim' | 'Piatu' | 'Yatim Piatu' | 'Lengkap' => {
    const rawYatim = String(s.statusYatim || '').toLowerCase().trim();
    const isAyahDead = String(s.statusAyah || '').toLowerCase().includes('meninggal') || String(s.statusAyah || '').toLowerCase().includes('wafat');
    const isIbuDead = String(s.statusIbu || '').toLowerCase().includes('meninggal') || String(s.statusIbu || '').toLowerCase().includes('wafat');

    if (rawYatim === 'yatim piatu' || (isAyahDead && isIbuDead)) return 'Yatim Piatu';
    if (rawYatim === 'yatim' || isAyahDead) return 'Yatim';
    if (rawYatim === 'piatu' || isIbuDead) return 'Piatu';
    return 'Lengkap';
  };

  const isStudentKjp = (s: Student): boolean => {
    return (
      s.penerimaKjp === true ||
      s.penerimaKjp === 'Ya' ||
      s.penerimaKjp === 'ya' ||
      (s as any).isKjp === true ||
      String(s.penerimaKjp || '').toLowerCase().includes('kjp') ||
      String((s as any).penerimaKps || '').toLowerCase().includes('kjp')
    );
  };

  // Santunan filtered by selected Tahun Ajaran & Semester (and Kelurahan if selected)
  const getSantunanPeriodInfo = (item: RiwayatSantunanItem): { tahunAjaran: string; semester: string } => {
    const derived = derivePeriodFromDate(item.tanggalPenyaluran);
    const ta = String(item.tahunAjaran || derived?.tahunAjaran || activeTaDefault).trim();
    const sem = normalizeSemesterLabel(item.semester) || derived?.semester || activeSemDefault;
    return { tahunAjaran: ta, semester: sem };
  };

  const studentKelurahanLookup = useMemo(() => {
    const map = new Map<string, string>();
    allStudents.forEach(s => {
      const kel = getStudentKelurahan(s);
      if (!kel) return;
      [s.id, s.nopdkt, s.nisn, s.name].forEach(tok => {
        const clean = String(tok || '').trim().toUpperCase();
        if (clean && clean !== '-') map.set(clean, kel);
      });
    });
    return map;
  }, [allStudents]);

  const studentPhotoLookup = useMemo(() => {
    const map = new Map<string, string>();
    allStudents.forEach(s => {
      const p = getStudentPhotoRaw(s);
      if (!p) return;
      [s.id, s.nopdkt, s.nisn, s.name].forEach(tok => {
        const clean = String(tok || '').trim().toUpperCase();
        if (clean && clean !== '-') map.set(clean, p);
      });
    });
    return map;
  }, [allStudents]);

  const filteredSantunanList = useMemo(() => {
    return santunanList.filter(item => {
      const period = getSantunanPeriodInfo(item);
      if (selectedTahunAjaran !== 'Semua' && period.tahunAjaran !== selectedTahunAjaran) {
        return false;
      }
      if (selectedSemester !== 'Semua' && period.semester.toLowerCase() !== selectedSemester.toLowerCase()) {
        return false;
      }
      if (filterKelurahan !== 'semua') {
        const itemKel =
          cleanKelurahanText(item.kelurahan) ||
          studentKelurahanLookup.get(String(item.siswaId || '').trim().toUpperCase()) ||
          studentKelurahanLookup.get(String(item.noPdkt || '').trim().toUpperCase()) ||
          studentKelurahanLookup.get(String(item.nisn || '').trim().toUpperCase()) ||
          studentKelurahanLookup.get(String(item.namaSiswa || '').trim().toUpperCase()) ||
          '';
        if (filterKelurahan === '__KOSONG__') {
          if (itemKel) return false;
        } else if (itemKel.toLowerCase() !== filterKelurahan.toLowerCase()) {
          return false;
        }
      }
      return true;
    });
  }, [santunanList, selectedTahunAjaran, selectedSemester, filterKelurahan, studentKelurahanLookup]);

  const santunanSummaryPeriod = useMemo(() => {
    const uniqueRecipients = new Set<string>();
    let totalNominal = 0;
    filteredSantunanList.forEach(item => {
      const key = String(item.noPdkt || item.siswaId || item.nisn || item.namaSiswa || '').trim().toUpperCase();
      if (key) uniqueRecipients.add(key);
      totalNominal += Number(item.nominal || 0);
    });
    return {
      totalTransaksi: filteredSantunanList.length,
      totalPenerimaUnik: uniqueRecipients.size,
      totalNominal
    };
  }, [filteredSantunanList]);

  // Map student -> jumlah santunan diterima di periode aktif
  const studentPeriodSantunanCount = useMemo(() => {
    const counts = new Map<string, number>();
    filteredSantunanList.forEach(item => {
      [item.siswaId, item.noPdkt, item.nisn, item.namaSiswa].forEach(tok => {
        const k = String(tok || '').trim().toUpperCase();
        if (k && k !== '-') counts.set(k, (counts.get(k) || 0) + 1);
      });
    });
    return counts;
  }, [filteredSantunanList]);

  const getStudentSantunanCount = (s: Student): number => {
    const keys = [s.id, s.nopdkt, s.nisn, s.name]
      .map(v => String(v || '').trim().toUpperCase())
      .filter(Boolean);
    for (const k of keys) {
      const c = studentPeriodSantunanCount.get(k);
      if (c) return c;
    }
    return 0;
  };

  // Discrepancy & Inconsistency Auditor ("Peringatan jika ada ketidaksamaan data")
  const dataAnomalies = useMemo(() => {
    const list: Array<{
      student: Student;
      issue: string;
      severity: 'high' | 'medium' | 'low';
      suggestion: string;
      suggestedAction: 'set_yatim' | 'set_piatu' | 'set_yatim_piatu' | 'isi_kjp' | 'upload_sktm';
    }> = [];

    activeStudents.forEach(s => {
      const rawYatim = String(s.statusYatim || 'Lengkap').trim();
      const isAyahDead = String(s.statusAyah || '').toLowerCase().includes('meninggal') || String(s.statusAyah || '').toLowerCase().includes('wafat');
      const isIbuDead = String(s.statusIbu || '').toLowerCase().includes('meninggal') || String(s.statusIbu || '').toLowerCase().includes('wafat');
      const kjpActive = isStudentKjp(s);

      if (isAyahDead && !isIbuDead && rawYatim !== 'Yatim') {
        list.push({
          student: s,
          issue: `Ayah berstatus 'Meninggal', namun status siswa tercatat '${rawYatim}' (seharusnya 'Yatim').`,
          severity: 'high',
          suggestion: 'Perbarui Status Anak menjadi Yatim',
          suggestedAction: 'set_yatim'
        });
      }

      if (isIbuDead && !isAyahDead && rawYatim !== 'Piatu') {
        list.push({
          student: s,
          issue: `Ibu berstatus 'Meninggal', namun status siswa tercatat '${rawYatim}' (seharusnya 'Piatu').`,
          severity: 'high',
          suggestion: 'Perbarui Status Anak menjadi Piatu',
          suggestedAction: 'set_piatu'
        });
      }

      if (isAyahDead && isIbuDead && rawYatim !== 'Yatim Piatu') {
        list.push({
          student: s,
          issue: `Kedua orang tua berstatus 'Meninggal', namun status siswa belum dicatat sebagai 'Yatim Piatu'.`,
          severity: 'high',
          suggestion: 'Perbarui Status Anak menjadi Yatim Piatu',
          suggestedAction: 'set_yatim_piatu'
        });
      }

      if ((rawYatim === 'Yatim' || rawYatim === 'Piatu' || rawYatim === 'Yatim Piatu') && !isAyahDead && !isIbuDead && s.statusAyah && s.statusIbu) {
        list.push({
          student: s,
          issue: `Status anak dicatat '${rawYatim}', tetapi data orang tua tercatat 'Masih Hidup'.`,
          severity: 'medium',
          suggestion: 'Verifikasi surat kematian orang tua atau selaraskan data',
          suggestedAction: 'upload_sktm'
        });
      }

      if (kjpActive && (!s.nomorKjp || !s.noRekeningKjp)) {
        list.push({
          student: s,
          issue: `Ditandai Penerima KJP PLUS, namun Nomor KJP atau No Rekening Bank DKI belum dilengkapi.`,
          severity: 'medium',
          suggestion: 'Lengkapi No. KJP & No. Rekening Bank DKI',
          suggestedAction: 'isi_kjp'
        });
      }

      if ((rawYatim === 'Yatim' || rawYatim === 'Piatu' || rawYatim === 'Yatim Piatu') && !s.sktmUrl) {
        list.push({
          student: s,
          issue: `Siswa ${rawYatim} belum memiliki link Berkas SKTM / Surat Kematian di sistem.`,
          severity: 'low',
          suggestion: 'Unggah Berkas SKTM / Surat Keterangan Kematian',
          suggestedAction: 'upload_sktm'
        });
      }
    });

    return list;
  }, [activeStudents]);

  // Statistics for Selected Period (Active vs Inactive + Penerima Manfaat)
  const stats = useMemo(() => {
    let yatim = 0;
    let piatu = 0;
    let yatimPiatu = 0;
    let lengkap = 0;
    let kjpCount = 0;
    let sktmCount = 0;
    let inactiveCount = 0;
    let penerimaManfaatAktif = 0;

    allStudents.forEach(s => {
      const periodStatus = getStudentStatusInPeriod(s, selectedTahunAjaran);
      if (!periodStatus.isActive) {
        inactiveCount++;
        return;
      }

      const st = getCalculatedStatus(s);
      if (st === 'Yatim') yatim++;
      else if (st === 'Piatu') piatu++;
      else if (st === 'Yatim Piatu') yatimPiatu++;
      else lengkap++;

      const hasKjp = isStudentKjp(s);
      const hasSktm = Boolean(s.sktmUrl);
      if (hasKjp) kjpCount++;
      if (hasSktm) sktmCount++;
      if (st !== 'Lengkap' || hasKjp || hasSktm || getStudentSantunanCount(s) > 0) {
        penerimaManfaatAktif++;
      }
    });

    const totalOrphan = yatim + piatu + yatimPiatu;
    return {
      totalAll: allStudents.length,
      totalActive: activeStudents.length,
      inactiveCount,
      penerimaManfaatAktif,
      totalOrphan,
      yatim,
      piatu,
      yatimPiatu,
      lengkap,
      kjpCount,
      sktmCount,
      anomalyCount: dataAnomalies.length
    };
  }, [allStudents, activeStudents, selectedTahunAjaran, dataAnomalies, studentPeriodSantunanCount]);

  // Available classes & kelurahan for filtering
  const availableClasses = useMemo(() => {
    const setCls = new Set<string>();
    allStudents.forEach(s => {
      if (s.class) setCls.add(String(s.class));
    });
    return Array.from(setCls).sort();
  }, [allStudents]);

  const availableKelurahan = useMemo(() => {
    const counts = new Map<string, number>();
    let missingCount = 0;
    allStudents.forEach(s => {
      if (filterKeaktifan === 'aktif' && !getStudentStatusInPeriod(s, selectedTahunAjaran).isActive) return;
      if (filterKeaktifan === 'nonaktif' && getStudentStatusInPeriod(s, selectedTahunAjaran).isActive) return;
      const kel = getStudentKelurahan(s);
      if (kel) {
        counts.set(kel, (counts.get(kel) || 0) + 1);
      } else {
        missingCount++;
      }
    });
    const list = Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { list, missingCount };
  }, [allStudents, filterKeaktifan, selectedTahunAjaran]);

  // Filtered lists for Tab 1 (Daftar Siswa)
  const filteredStudents = useMemo(() => {
    return allStudents.filter(s => {
      const periodStatus = getStudentStatusInPeriod(s, selectedTahunAjaran);
      if (filterKeaktifan === 'aktif' && !periodStatus.isActive) return false;
      if (filterKeaktifan === 'nonaktif' && periodStatus.isActive) return false;

      const kel = getStudentKelurahan(s);
      if (filterKelurahan === '__KOSONG__' && kel) return false;
      if (filterKelurahan !== 'semua' && filterKelurahan !== '__KOSONG__' && kel.toLowerCase() !== filterKelurahan.toLowerCase()) {
        return false;
      }

      const q = searchQuery.toLowerCase().trim();
      const matchQ =
        !q ||
        (s.name && s.name.toLowerCase().includes(q)) ||
        (s.nisn && s.nisn.includes(q)) ||
        (s.nopdkt && s.nopdkt.toLowerCase().includes(q)) ||
        (s.namaWali && s.namaWali.toLowerCase().includes(q)) ||
        (kel && kel.toLowerCase().includes(q));

      if (!matchQ) return false;

      if (filterKelas !== 'semua' && s.class !== filterKelas) return false;

      const st = getCalculatedStatus(s);
      if (filterStatusAnak === 'yatim' && st !== 'Yatim') return false;
      if (filterStatusAnak === 'piatu' && st !== 'Piatu') return false;
      if (filterStatusAnak === 'yatim-piatu' && st !== 'Yatim Piatu') return false;
      if (filterStatusAnak === 'orphan' && st === 'Lengkap') return false;
      if (filterStatusAnak === 'kjp' && !isStudentKjp(s)) return false;
      if (filterStatusAnak === 'sktm' && !s.sktmUrl) return false;
      if (filterStatusAnak === 'penerima-manfaat') {
        const isPM = st !== 'Lengkap' || isStudentKjp(s) || Boolean(s.sktmUrl) || getStudentSantunanCount(s) > 0;
        if (!isPM) return false;
      }

      return true;
    });
  }, [allStudents, selectedTahunAjaran, filterKeaktifan, filterKelurahan, searchQuery, filterStatusAnak, filterKelas, studentPeriodSantunanCount]);

  // Filtered KJP students for Tab 2
  const kjpStudents = useMemo(() => {
    return allStudents.filter(s => {
      if (!isStudentKjp(s)) return false;
      const periodStatus = getStudentStatusInPeriod(s, selectedTahunAjaran);
      if (filterKeaktifan === 'aktif' && !periodStatus.isActive) return false;
      if (filterKeaktifan === 'nonaktif' && periodStatus.isActive) return false;
      const kel = getStudentKelurahan(s);
      if (filterKelurahan !== 'semua' && filterKelurahan !== '__KOSONG__' && kel.toLowerCase() !== filterKelurahan.toLowerCase()) {
        return false;
      }
      return true;
    });
  }, [allStudents, selectedTahunAjaran, filterKeaktifan, filterKelurahan]);

  // Export data khusus Karang Taruna Kelurahan (Excel/CSV)
  const handleExportKarangTaruna = () => {
    if (filteredStudents.length === 0) {
      Swal.fire('Info', 'Tidak ada data siswa yang cocok dengan filter saat ini untuk diekspor.', 'info');
      return;
    }

    const rows = filteredStudents.map((s, idx) => {
      const stAnak = getCalculatedStatus(s);
      const periodStatus = getStudentStatusInPeriod(s, selectedTahunAjaran);
      const kel = getStudentKelurahan(s) || '-';
      const rt = String(s.rt || (s as any).RT || '-').trim();
      const rw = String(s.rw || (s as any).RW || '-').trim();
      const santunanCnt = getStudentSantunanCount(s);

      return {
        No: idx + 1,
        'Tahun Ajaran': selectedTahunAjaran,
        Semester: selectedSemester,
        'Status Siswa di TA': `${periodStatus.label} (${periodStatus.detail})`,
        NoPDKT: s.nopdkt || '-',
        NISN: s.nisn || '-',
        'Nama Siswa': s.name || '-',
        Kelas: s.class || '-',
        Kelurahan: kel,
        RT: rt,
        RW: rw,
        'Alamat Lengkap': s.alamat || (s as any).address || '-',
        'Status Anak': stAnak,
        'Nama Wali / Orang Tua': s.namaWali || s.namaIbu || s.namaAyah || '-',
        'Kontak Wali': s.tlpWali || s.tlpIbu || s.phone || '-',
        'Penerima KJP PLUS': isStudentKjp(s) ? 'Ya' : 'Tidak',
        'Nomor KJP': s.nomorKjp || '-',
        'Berkas SKTM': s.sktmUrl ? 'Ada' : 'Belum Ada',
        'Santunan Diterima (Periode Ini)': santunanCnt > 0 ? `${santunanCnt}x` : 'Belum',
        'Link Foto Siswa': normalizePhotoUrl(getStudentPhotoRaw(s)) || '-'
      };
    });

    const kelSlug = filterKelurahan === 'semua' ? 'semua-kelurahan' : filterKelurahan.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const taSlug = selectedTahunAjaran.replace(/[^0-9]+/g, '-');
    const filename = `karang-taruna-yatim-sosial-${kelSlug}-TA-${taSlug}-${selectedSemester}.xlsx`;
    exportToExcel(rows, filename, 'KARANG_TARUNA');

    Swal.fire({
      icon: 'success',
      title: 'Rekap Karang Taruna Diunduh!',
      text: `Berhasil mengekspor ${rows.length} data siswa (${filterKelurahan === 'semua' ? 'Semua Kelurahan' : 'Kel. ' + filterKelurahan}) untuk TA ${selectedTahunAjaran} Semester ${selectedSemester}.`,
      timer: 2600,
      showConfirmButton: false
    });
  };

  // 1-Click Quick Toggle KJP Plus Status
  const handleToggleKjp = (s: Student) => {
    const current = isStudentKjp(s);
    const updated = !current;

    updateStudent(s.id || s.nopdkt || s.nisn || '', {
      penerimaKjp: updated ? 'Ya' : 'Tidak',
      isKjp: updated
    });

    Swal.fire({
      icon: 'success',
      title: updated ? 'Ditandai Sebagai Penerima KJP PLUS' : 'Status KJP PLUS Dihapus',
      text: `${s.name} ${updated ? 'kini terdaftar sebagai penerima KJP PLUS dan siap difilter pada tagihan keuangan.' : 'telah dikeluarkan dari daftar penerima KJP PLUS.'}`,
      timer: 2000,
      showConfirmButton: false
    });
  };

  // Open Edit KJP Modal
  const handleOpenKjpModal = (s: Student) => {
    setSelectedStudentForKjp(s);
    setKjpFormData({
      penerimaKjp: isStudentKjp(s),
      nomorKjp: s.nomorKjp || '',
      bankKjp: s.bankKjp || 'Bank DKI',
      noRekeningKjp: s.noRekeningKjp || '',
      sktmUrl: s.sktmUrl || '',
      kartuKjpUrl: s.kartuKjpUrl || '',
      bukuRekeningKjpUrl: s.bukuRekeningKjpUrl || ''
    });
    setIsKjpModalOpen(true);
  };

  // Save KJP Details
  const handleSaveKjpModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudentForKjp) return;

    updateStudent(selectedStudentForKjp.id || selectedStudentForKjp.nopdkt || selectedStudentForKjp.nisn || '', {
      penerimaKjp: kjpFormData.penerimaKjp ? 'Ya' : 'Tidak',
      isKjp: kjpFormData.penerimaKjp,
      nomorKjp: kjpFormData.nomorKjp,
      bankKjp: kjpFormData.bankKjp,
      noRekeningKjp: kjpFormData.noRekeningKjp,
      sktmUrl: kjpFormData.sktmUrl,
      kartuKjpUrl: kjpFormData.kartuKjpUrl,
      bukuRekeningKjpUrl: kjpFormData.bukuRekeningKjpUrl
    });

    setIsKjpModalOpen(false);
    Swal.fire({
      icon: 'success',
      title: 'Data KJP PLUS Diperbarui',
      text: `Informasi rekening dan berkas KJP untuk ${selectedStudentForKjp.name} berhasil disimpan.`,
      timer: 2000,
      showConfirmButton: false
    });
  };

  // Tombol "Sync Sekarang" untuk menyelaraskan data sosial dan siswa
  const handleSyncSekarang = async () => {
    setIsSyncing(true);
    try {
      let fixedCount = 0;
      activeStudents.forEach(s => {
        const calculated = getCalculatedStatus(s);
        if (s.statusYatim !== calculated) {
          updateStudent(s.id || s.nopdkt || s.nisn || '', { statusYatim: calculated });
          fixedCount++;
        }
      });

      const payload = activeStudents.map(s => ({
        ...s,
        statusYatim: getCalculatedStatus(s),
        penerimaKjp: isStudentKjp(s) ? 'Ya' : 'Tidak'
      }));

      await fetch('/api/sosial/sync-yatim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          students: payload,
          spreadsheetId: settings?.spreadsheetId || DEFAULT_APP_CONFIG.spreadsheetId
        })
      });

      Swal.fire({
        icon: 'success',
        title: 'Sinkronisasi Berhasil!',
        html: `
          <div class="text-left text-xs space-y-2">
            <p>Data sosial berhasil disinkronkan dengan basis data <strong>SISWA</strong> dan <strong>YATIM_PIATU</strong> di Google Spreadsheet.</p>
            <ul class="list-disc pl-5 text-slate-600">
              <li>Siswa Aktif (${selectedTahunAjaran}): <b>${activeStudents.length}</b> siswa</li>
              <li>Siswa Yatim & Piatu: <b>${stats.totalOrphan}</b> siswa</li>
              <li>Penerima KJP PLUS: <b>${stats.kjpCount}</b> siswa</li>
              <li>Status Diperbarui: <b>${fixedCount}</b> siswa</li>
              <li>Anomali Terdeteksi: <b>${dataAnomalies.length}</b> peringatan</li>
            </ul>
          </div>
        `
      });
    } catch (err: any) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Sinkronisasi',
        text: err.message || 'Terjadi gangguan koneksi saat menyelaraskan data.'
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // Handle Recording New Santunan
  const handleSaveSantunan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (santunanForm.targetType === 'single' && !santunanForm.siswaId) {
      Swal.fire('Peringatan', 'Silakan pilih siswa penerima santunan.', 'warning');
      return;
    }

    try {
      let recipients: Student[] = [];
      if (santunanForm.targetType === 'single') {
        const target = allStudents.find(s => (s.id || s.nopdkt || s.nisn) === santunanForm.siswaId);
        if (target) recipients = [target];
      } else if (santunanForm.targetType === 'semua_yatim') {
        recipients = activeStudents.filter(s => getCalculatedStatus(s) !== 'Lengkap');
      } else if (santunanForm.targetType === 'semua_kjp') {
        recipients = activeStudents.filter(s => isStudentKjp(s));
      }

      if (recipients.length === 0) {
        Swal.fire('Peringatan', 'Tidak ditemukan siswa pada kriteria target yang dipilih.', 'warning');
        return;
      }

      const newLogs: RiwayatSantunanItem[] = recipients.map((s, idx) => ({
        id: `SNT-${Date.now()}-${idx + 1}`,
        bantuanId: `SNT-${Date.now()}-${idx + 1}`,
        siswaId: s.id || s.nopdkt || s.nisn || '',
        noPdkt: s.nopdkt || '',
        nisn: s.nisn || '',
        namaSiswa: s.name || '',
        kelas: String(s.class || '-'),
        kelurahan: getStudentKelurahan(s) || '-',
        tahunAjaran: santunanForm.tahunAjaran || activeTaDefault,
        semester: santunanForm.semester || activeSemDefault,
        jenisBantuan: santunanForm.jenisBantuan,
        kategoriPenerima: getCalculatedStatus(s),
        nominal: Number(santunanForm.nominal),
        bentukBantuan: santunanForm.bentukBantuan,
        sumberDana: santunanForm.sumberDana,
        tanggalPenyaluran: santunanForm.tanggalPenyaluran,
        statusPenyaluran: 'Tersalurkan',
        buktiPenyaluranUrl: santunanForm.buktiPenyaluranUrl,
        keterangan: santunanForm.keterangan,
        petugas: 'Admin Layanan Sosial'
      }));

      for (const logItem of newLogs) {
        fetch('/api/sosial/santunan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ item: logItem })
        }).catch(err => console.warn('[Log Santunan failed]:', err));
      }

      const updatedAll = [...newLogs, ...santunanList];
      setSantunanList(updatedAll);
      db.set('SANTUNAN_LOG', updatedAll);

      setIsSantunanModalOpen(false);
      Swal.fire({
        icon: 'success',
        title: 'Penyaluran Santunan Dicatat!',
        text: `Berhasil mencatat penyaluran ${santunanForm.jenisBantuan} (TA ${santunanForm.tahunAjaran} • ${santunanForm.semester}) untuk ${recipients.length} siswa ke Sheet SANTUNAN_LOG.`
      });
    } catch (err: any) {
      Swal.fire('Error', err.message || 'Gagal menyimpan catatan santunan.', 'error');
    }
  };

  // Shortcut to Keuangan Tagihan Tab
  const handleNavigasiKeuanganKjp = () => {
    localStorage.setItem('erp_subtab_keuangan', 'tagihan');
    localStorage.setItem('erp_keuangan_filter_kjp', 'true');
    window.dispatchEvent(new CustomEvent('erp-subtab-change', {
      detail: { tab: 'keuangan', subTab: 'tagihan', filterKjp: true }
    }));
    Swal.fire({
      icon: 'info',
      title: 'Menuju Modul Keuangan',
      text: 'Buka menu Keuangan > Tagihan & Bayar Siswa, lalu pilih opsi "[x] Khusus Siswa Penerima KJP PLUS" untuk membuat atau memproses tagihan serentak.',
      confirmButtonText: 'Buka Sekarang',
      showCancelButton: true
    }).then(r => {
      if (r.isConfirmed) {
        const navEvent = new CustomEvent('erp-navigate-tab', { detail: { tab: 'keuangan', subTab: 'tagihan' } });
        window.dispatchEvent(navEvent);
      }
    });
  };

  const escapeHtml = (str: string): string =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const showStudentDetailSwal = (s: Student) => {
    const st = getCalculatedStatus(s);
    const isKjp = isStudentKjp(s);
    const periodStatus = getStudentStatusInPeriod(s, selectedTahunAjaran);
    const kel = getStudentKelurahan(s) || '-';
    const rtRw = `${s.rt || (s as any).RT || '-'} / ${s.rw || (s as any).RW || '-'}`;
    const photoUrl = normalizePhotoUrl(getStudentPhotoRaw(s));

    Swal.fire({
      title: `Biodata ${escapeHtml(s.name)}`,
      width: 560,
      html: `
        <div class="text-left text-xs space-y-2.5 p-1">
          <div class="flex items-center gap-3 p-3 bg-slate-50 rounded-2xl border border-slate-200">
            ${
              photoUrl
                ? `<img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(s.name)}" class="w-16 h-16 rounded-full object-cover border border-slate-300 shrink-0" />`
                : `<div class="w-16 h-16 rounded-full bg-rose-100 text-rose-700 font-black text-lg flex items-center justify-center border border-rose-200 shrink-0">${escapeHtml((s.name || 'SS').substring(0, 2).toUpperCase())}</div>`
            }
            <div>
              <p class="text-sm font-black text-slate-900">${escapeHtml(s.name)}</p>
              <p class="text-[11px] text-slate-500 font-mono">NISN: ${escapeHtml(s.nisn || '-')} • PDKT: ${escapeHtml(s.nopdkt || '-')}</p>
              <div class="flex flex-wrap items-center gap-1.5 mt-1">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">${escapeHtml(periodStatus.label)} (${escapeHtml(selectedTahunAjaran)})</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">${escapeHtml(st)}</span>
              </div>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2 p-3 bg-white rounded-2xl border border-slate-200">
            <p><strong>Kelas:</strong> ${escapeHtml(s.class || '-')}</p>
            <p><strong>Kelurahan:</strong> ${escapeHtml(kel)}</p>
            <p><strong>RT / RW:</strong> ${escapeHtml(rtRw)}</p>
            <p><strong>Santunan (Periode Ini):</strong> ${getStudentSantunanCount(s)}x tercatat</p>
          </div>
          <div class="p-3 bg-white rounded-2xl border border-slate-200 space-y-1">
            <p><strong>Alamat Lengkap:</strong> ${escapeHtml(s.alamat || (s as any).address || '-')}</p>
            <p><strong>Nama Ayah:</strong> ${escapeHtml(s.namaAyah || '-')} (${escapeHtml(s.statusAyah || 'Masih Hidup')})</p>
            <p><strong>Nama Ibu:</strong> ${escapeHtml(s.namaIbu || '-')} (${escapeHtml(s.statusIbu || 'Masih Hidup')})</p>
            <p><strong>Wali Murid:</strong> ${escapeHtml(s.namaWali || '-')} (${escapeHtml(s.tlpWali || s.phone || '-')})</p>
            <p><strong>Penerima KJP:</strong> ${isKjp ? 'Ya (No. ' + escapeHtml(s.nomorKjp || '-') + ')' : 'Tidak'}</p>
            <p><strong>Rekening Bank DKI:</strong> ${escapeHtml(s.noRekeningKjp || '-')}</p>
          </div>
        </div>
      `,
      confirmButtonText: 'Tutup',
      confirmButtonColor: '#e11d48'
    });
  };

  return (
    <div className="space-y-5 w-full animate-in fade-in pb-12">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-white/95 p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-rose-500 to-pink-600 text-white flex items-center justify-center border border-rose-400/30 shadow-md shrink-0">
            <HeartHandshake size={24} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                Manajemen Yatim, Piatu &amp; Layanan Sosial
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
                TA {selectedTahunAjaran} • Sem. {selectedSemester}
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Monitoring penerima manfaat per <strong>Tahun Ajaran &amp; Semester</strong>, status keaktifan siswa, foto, serta filter &amp; ekspor <strong>Kelurahan</strong> untuk Karang Taruna.
            </p>
          </div>
        </div>

        {/* Global Action Buttons */}
        <div className="flex items-center flex-wrap gap-2 w-full lg:w-auto">
          <button
            onClick={handleExportKarangTaruna}
            className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-xs cursor-pointer"
            title="Ekspor data siswa sesuai filter Kelurahan & Tahun Ajaran untuk Karang Taruna"
          >
            <FileSpreadsheet size={14} />
            <span>Ekspor Karang Taruna</span>
          </button>

          <button
            onClick={handleSyncSekarang}
            disabled={isSyncing}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
            title="Selaraskan status yatim dan KJP dengan basis data SISWA terbaru"
          >
            <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
            <span>{isSyncing ? 'Menyelaraskan...' : 'Sync Sekarang'}</span>
          </button>

          <button
            onClick={() => setIsSantunanModalOpen(true)}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-xs cursor-pointer"
          >
            <Gift size={14} />
            <span>+ Catat Santunan</span>
          </button>

          <button
            onClick={handleNavigasiKeuanganKjp}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-xs cursor-pointer"
            title="Buat tagihan serentak hanya untuk penerima KJP PLUS"
          >
            <CreditCard size={14} />
            <span>Tagihan Massal KJP</span>
          </button>
        </div>
      </div>

      {/* Period & Wilayah Filter Strip (Tahun Ajaran, Semester, Keaktifan, Kelurahan) */}
      <div className="bg-white/95 border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-700 mr-1">
            <Calendar size={15} className="text-rose-600" />
            <span>Periode &amp; Wilayah:</span>
          </div>

          <select
            value={selectedTahunAjaran}
            onChange={(e) => setSelectedTahunAjaran(e.target.value)}
            className="px-3 py-1.5 bg-rose-50/70 border border-rose-200 rounded-xl text-xs font-bold text-rose-900 cursor-pointer"
            aria-label="Pilih Tahun Ajaran"
          >
            <option value="Semua">Semua Tahun Ajaran</option>
            {availableTahunAjaran.map(ta => (
              <option key={ta} value={ta}>TA {ta}</option>
            ))}
          </select>

          <select
            value={selectedSemester}
            onChange={(e) => setSelectedSemester(e.target.value)}
            className="px-3 py-1.5 bg-rose-50/70 border border-rose-200 rounded-xl text-xs font-bold text-rose-900 cursor-pointer"
            aria-label="Pilih Semester"
          >
            <option value="Semua">Semua Semester</option>
            <option value="Ganjil">Semester Ganjil (Jul-Des)</option>
            <option value="Genap">Semester Genap (Jan-Jun)</option>
          </select>

          <select
            value={filterKeaktifan}
            onChange={(e) => setFilterKeaktifan(e.target.value as any)}
            className="px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 cursor-pointer"
            aria-label="Filter Keaktifan Siswa"
          >
            <option value="semua">Semua Status Keaktifan ({stats.totalAll})</option>
            <option value="aktif">Aktif di TA Ini ({stats.totalActive})</option>
            <option value="nonaktif">Tidak Aktif / Lulus / Keluar ({stats.inactiveCount})</option>
          </select>

          <div className="flex items-center gap-1.5">
            <MapPin size={14} className="text-teal-600 shrink-0" />
            <select
              value={filterKelurahan}
              onChange={(e) => setFilterKelurahan(e.target.value)}
              className="px-3 py-1.5 bg-teal-50/70 border border-teal-200 rounded-xl text-xs font-bold text-teal-900 cursor-pointer"
              aria-label="Filter Kelurahan"
            >
              <option value="semua">Semua Kelurahan</option>
              {availableKelurahan.list.map(k => (
                <option key={k.name} value={k.name}>
                  Kel. {k.name} ({k.count})
                </option>
              ))}
              {availableKelurahan.missingCount > 0 && (
                <option value="__KOSONG__">Belum Ada Kelurahan ({availableKelurahan.missingCount})</option>
              )}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200">
            Aktif di TA: {stats.totalActive} Siswa
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 border border-slate-200">
            Nonaktif/Lulus: {stats.inactiveCount} Siswa
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-rose-50 text-rose-800 border border-rose-200">
            Penerima Manfaat ({selectedTahunAjaran} • {selectedSemester}): {stats.penerimaManfaatAktif} Siswa
          </span>
        </div>
      </div>

      {/* Discrepancy Alert Banner ("Peringatan jika ada ketidaksamaan data") */}
      {dataAnomalies.length > 0 && (
        <div className="bg-amber-50/90 border border-amber-300/80 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
              <AlertTriangle size={18} />
            </div>
            <div>
              <h4 className="text-xs font-black text-amber-950">
                Peringatan: Ditemukan {dataAnomalies.length} Ketidaksamaan Data Sosial &amp; Orang Tua
              </h4>
              <p className="text-[11px] text-amber-800 leading-relaxed mt-0.5">
                Terdapat ketidaksesuaian antara status orang tua (meninggal/hidup) dengan status yatim/piatu siswa atau nomor rekening KJP yang belum lengkap.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-center">
            <button
              onClick={() => setActiveTab('audit')}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold rounded-xl shadow-xs transition"
            >
              Lihat Rincian ({dataAnomalies.length})
            </button>
            <button
              onClick={handleSyncSekarang}
              className="px-3 py-1.5 bg-white text-amber-900 border border-amber-300 hover:bg-amber-100 text-[11px] font-bold rounded-xl shadow-2xs transition"
            >
              Perbaiki Otomatis
            </button>
          </div>
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="p-3.5 bg-rose-50/90 rounded-2xl border border-rose-200 shadow-2xs">
          <p className="text-[10px] font-bold text-rose-700 uppercase tracking-wider">Total Yatim (Aktif)</p>
          <p className="text-xl font-black text-rose-950 mt-1">{stats.yatim} <span className="text-xs font-semibold text-rose-700">Siswa</span></p>
        </div>
        <div className="p-3.5 bg-amber-50/90 rounded-2xl border border-amber-200 shadow-2xs">
          <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Total Piatu (Aktif)</p>
          <p className="text-xl font-black text-amber-950 mt-1">{stats.piatu} <span className="text-xs font-semibold text-amber-700">Siswa</span></p>
        </div>
        <div className="p-3.5 bg-purple-50/90 rounded-2xl border border-purple-200 shadow-2xs">
          <p className="text-[10px] font-bold text-purple-700 uppercase tracking-wider">Yatim Piatu (Aktif)</p>
          <p className="text-xl font-black text-purple-950 mt-1">{stats.yatimPiatu} <span className="text-xs font-semibold text-purple-700">Siswa</span></p>
        </div>
        <div className="p-3.5 bg-blue-50/90 rounded-2xl border border-blue-200 shadow-2xs">
          <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">Penerima KJP PLUS</p>
          <p className="text-xl font-black text-blue-950 mt-1">{stats.kjpCount} <span className="text-xs font-semibold text-blue-700">Siswa</span></p>
        </div>
        <div className="p-3.5 bg-emerald-50/90 rounded-2xl border border-emerald-200 shadow-2xs">
          <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Berkas SKTM</p>
          <p className="text-xl font-black text-emerald-950 mt-1">{stats.sktmCount} <span className="text-xs font-semibold text-emerald-700">Berkas</span></p>
        </div>
        <div className="p-3.5 bg-indigo-50/90 rounded-2xl border border-indigo-200 shadow-2xs">
          <p className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider">Santunan ({selectedSemester})</p>
          <p className="text-xl font-black text-indigo-950 mt-1">
            {santunanSummaryPeriod.totalPenerimaUnik}{' '}
            <span className="text-xs font-semibold text-indigo-700">Siswa ({santunanSummaryPeriod.totalTransaksi}x)</span>
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 bg-slate-100 p-1.5 rounded-2xl w-fit overflow-x-auto max-w-full">
        <button
          onClick={() => setActiveTab('daftar')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            activeTab === 'daftar' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users size={14} />
          <span>Data Siswa Yatim &amp; Piatu ({stats.totalOrphan})</span>
        </button>

        <button
          onClick={() => setActiveTab('kjp')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            activeTab === 'kjp' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <CreditCard size={14} />
          <span>Pengelolaan KJP PLUS ({kjpStudents.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('santunan')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            activeTab === 'santunan' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Gift size={14} />
          <span>Riwayat Santunan ({filteredSantunanList.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('audit')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            activeTab === 'audit' ? 'bg-white text-amber-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <AlertTriangle size={14} />
          <span>Audit Ketidaksamaan Data ({dataAnomalies.length})</span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: DATA SISWA YATIM & PIATU (From SISWA Sheet)                    */}
      {/* ===================================================================== */}
      {activeTab === 'daftar' && (
        <div className="bg-white p-5 sm:p-7 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-72">
                <input
                  type="text"
                  placeholder="Cari nama, NISN, PDKT, kelurahan, wali..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-medium focus:bg-white focus:border-rose-500 transition"
                />
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>

              {/* Status Filter */}
              <select
                value={filterStatusAnak}
                onChange={(e) => setFilterStatusAnak(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="semua">Semua Siswa ({allStudents.length})</option>
                <option value="penerima-manfaat">Penerima Manfaat ({stats.penerimaManfaatAktif})</option>
                <option value="orphan">Semua Anak Yatim/Piatu ({stats.totalOrphan})</option>
                <option value="yatim">Yatim Saja ({stats.yatim})</option>
                <option value="piatu">Piatu Saja ({stats.piatu})</option>
                <option value="yatim-piatu">Yatim Piatu ({stats.yatimPiatu})</option>
                <option value="kjp">Penerima KJP PLUS ({stats.kjpCount})</option>
                <option value="sktm">Terverifikasi SKTM ({stats.sktmCount})</option>
              </select>

              {/* Kelas Filter */}
              <select
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-700"
              >
                <option value="semua">Semua Kelas</option>
                {availableClasses.map(c => (
                  <option key={c} value={c}>Kelas {c}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center">
              <span className="text-xs font-bold text-slate-500">
                Menampilkan {filteredStudents.length} siswa
              </span>
              <button
                onClick={handleExportKarangTaruna}
                className="px-3 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition cursor-pointer"
                title="Unduh data kelurahan untuk Karang Taruna"
              >
                <Download size={12} />
                <span>Rekap Kelurahan</span>
              </button>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase font-bold text-[10px] border-b border-slate-200">
                <tr>
                  <th className="p-3 pl-4">No</th>
                  <th className="p-3">Foto &amp; Nama Siswa</th>
                  <th className="p-3">Status di TA Ini</th>
                  <th className="p-3">Kelurahan / RT-RW</th>
                  <th className="p-3">Kelas</th>
                  <th className="p-3">Status Anak</th>
                  <th className="p-3">Nama &amp; Kontak Wali</th>
                  <th className="p-3">KJP &amp; SKTM</th>
                  <th className="p-3 pr-4 text-center">Aksi Cepat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-400">
                      Belum ada data siswa yang cocok dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s, idx) => {
                    const st = getCalculatedStatus(s);
                    const isKjp = isStudentKjp(s);
                    const periodStatus = getStudentStatusInPeriod(s, selectedTahunAjaran);
                    const kel = getStudentKelurahan(s);
                    const rt = String(s.rt || (s as any).RT || '-').trim();
                    const rw = String(s.rw || (s as any).RW || '-').trim();
                    const santunanCount = getStudentSantunanCount(s);

                    return (
                      <tr key={s.id || s.nopdkt || idx} className={`hover:bg-slate-50/80 transition ${!periodStatus.isActive ? 'opacity-75 bg-slate-50/40' : ''}`}>
                        <td className="p-3 pl-4 font-mono font-bold text-slate-500">{idx + 1}</td>
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            <StudentAvatar
                              name={s.name || 'Siswa'}
                              photoUrl={getStudentPhotoRaw(s)}
                              gender={s.gender}
                              size="md"
                            />
                            <div>
                              <p className="font-bold text-slate-900 leading-tight">{s.name}</p>
                              <p className="text-[10px] text-slate-400 font-mono">
                                {s.nopdkt ? `PDKT: ${s.nopdkt}` : ''} {s.nisn ? `• NISN: ${s.nisn}` : ''}
                              </p>
                              {santunanCount > 0 && (
                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-extrabold">
                                  Sudah Terima Santunan ({santunanCount}x)
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="p-3">
                          <span className={`inline-block px-2 py-0.5 rounded-full font-bold text-[10px] border ${periodStatus.badgeClass}`}>
                            {periodStatus.label}
                          </span>
                          <p className="text-[10px] text-slate-400 mt-0.5">{periodStatus.detail}</p>
                        </td>
                        <td className="p-3">
                          {kel ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-200 font-bold text-[11px]">
                                <MapPin size={10} />
                                Kel. {kel}
                              </span>
                              {(rt !== '-' || rw !== '-') && (
                                <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                                  RT {rt} / RW {rw}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">Belum terdata</span>
                          )}
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 font-bold text-slate-700 whitespace-nowrap">
                            Kelas {s.class || '-'}
                          </span>
                        </td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] border whitespace-nowrap ${
                            st === 'Yatim Piatu' ? 'bg-purple-50 text-purple-800 border-purple-200' :
                            st === 'Yatim' ? 'bg-rose-50 text-rose-800 border-rose-200' :
                            st === 'Piatu' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                            'bg-slate-50 text-slate-600 border-slate-200'
                          }`}>
                            {st}
                          </span>
                        </td>
                        <td className="p-3">
                          <p className="font-semibold text-slate-800">{s.namaWali || s.namaIbu || s.namaAyah || '-'}</p>
                          <p className="text-[10px] text-slate-500 font-mono">{s.tlpWali || s.tlpIbu || s.phone || '-'}</p>
                        </td>
                        <td className="p-3">
                          <div className="flex flex-col gap-1 items-start">
                            <button
                              onClick={() => handleToggleKjp(s)}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border flex items-center gap-1 transition cursor-pointer ${
                                isKjp
                                  ? 'bg-blue-50 text-blue-700 border-blue-300 hover:bg-blue-100'
                                  : 'bg-slate-50 text-slate-400 border-slate-200 hover:bg-slate-100 hover:text-slate-600'
                              }`}
                              title={isKjp ? 'Klik untuk melepas tanda KJP' : 'Klik untuk menandai sebagai penerima KJP'}
                            >
                              <CreditCard size={10} />
                              <span>{isKjp ? 'KJP PLUS' : '+ Tandai KJP'}</span>
                            </button>
                            {s.sktmUrl ? (
                              <a
                                href={s.sktmUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1 w-fit hover:bg-emerald-100 transition"
                              >
                                <FileCheck size={10} />
                                <span>Lihat SKTM</span>
                              </a>
                            ) : (
                              <span className="text-[10px] text-slate-400 italic">SKTM belum ada</span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 pr-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => handleOpenKjpModal(s)}
                              className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[11px] font-bold transition cursor-pointer"
                              title="Kelola Rekening & Dokumen KJP"
                            >
                              KJP Info
                            </button>
                            <button
                              onClick={() => showStudentDetailSwal(s)}
                              className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg text-[11px] font-bold transition cursor-pointer"
                            >
                              Detail
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: PENGELOLAAN BANTUAN KJP PLUS                                   */}
      {/* ===================================================================== */}
      {activeTab === 'kjp' && (
        <div className="bg-white p-5 sm:p-7 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <CreditCard className="text-blue-600" size={18} />
                <span>Pengelolaan Terpadu Bantuan KJP PLUS (Bank DKI)</span>
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Daftar siswa penerima Kartu Jakarta Pintar Plus (TA {selectedTahunAjaran}) beserta foto, kelurahan, dan status keaktifan.
              </p>
            </div>

            <button
              onClick={handleNavigasiKeuanganKjp}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <CreditCard size={14} />
              <span>Buka Tagihan Massal KJP</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-blue-50/70 text-blue-900 uppercase font-bold text-[10px] border-b border-blue-200">
                <tr>
                  <th className="p-3 pl-4">No</th>
                  <th className="p-3">Foto &amp; Nama Siswa</th>
                  <th className="p-3">Status di TA</th>
                  <th className="p-3">Kelurahan</th>
                  <th className="p-3">Kelas</th>
                  <th className="p-3">Nomor Kartu KJP</th>
                  <th className="p-3">Rekening Bank DKI</th>
                  <th className="p-3">Status Anak</th>
                  <th className="p-3">Berkas KJP / SKTM</th>
                  <th className="p-3 pr-4 text-center">Kelola</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {kjpStudents.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-400">
                      Belum ada siswa penerima KJP PLUS yang cocok dengan filter saat ini.
                    </td>
                  </tr>
                ) : (
                  kjpStudents.map((s, idx) => {
                    const periodStatus = getStudentStatusInPeriod(s, selectedTahunAjaran);
                    const kel = getStudentKelurahan(s) || '-';
                    return (
                      <tr key={s.id || s.nopdkt || idx} className="hover:bg-blue-50/30 transition">
                        <td className="p-3 pl-4 font-mono font-bold text-slate-500">{idx + 1}</td>
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            <StudentAvatar
                              name={s.name || 'Siswa'}
                              photoUrl={getStudentPhotoRaw(s)}
                              gender={s.gender}
                              size="sm"
                            />
                            <div>
                              <p className="font-bold text-slate-900">{s.name}</p>
                              <p className="text-[10px] text-slate-400 font-mono">NISN: {s.nisn || '-'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${periodStatus.badgeClass}`}>
                            {periodStatus.label}
                          </span>
                        </td>
                        <td className="p-3 text-slate-700 font-semibold">{kel !== '-' ? `Kel. ${kel}` : '-'}</td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 font-bold text-slate-700">
                            Kelas {s.class || '-'}
                          </span>
                        </td>
                        <td className="p-3 font-mono font-bold text-blue-700">
                          {s.nomorKjp || <span className="text-slate-400 italic font-normal">Belum diisi</span>}
                        </td>
                        <td className="p-3 font-mono">
                          <p className="font-bold text-slate-800">{s.noRekeningKjp || '-'}</p>
                          <p className="text-[10px] text-slate-400">{s.bankKjp || 'Bank DKI'}</p>
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                            {getCalculatedStatus(s)}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {s.sktmUrl && (
                              <a href={s.sktmUrl} target="_blank" rel="noreferrer" className="text-emerald-700 font-bold hover:underline flex items-center gap-0.5">
                                <CheckCircle2 size={11} /> SKTM
                              </a>
                            )}
                            {s.kartuKjpUrl && (
                              <a href={s.kartuKjpUrl} target="_blank" rel="noreferrer" className="text-blue-700 font-bold hover:underline flex items-center gap-0.5">
                                <CheckCircle2 size={11} /> Kartu KJP
                              </a>
                            )}
                            {!s.sktmUrl && !s.kartuKjpUrl && (
                              <span className="text-slate-400 italic text-[10px]">Belum ada berkas</span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 pr-4 text-center">
                          <button
                            onClick={() => handleOpenKjpModal(s)}
                            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold transition shadow-2xs"
                          >
                            Edit Rekening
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
      )}

      {/* ===================================================================== */}
      {/* TAB 3: RIWAYAT PENYALURAN SANTUNAN (Sheet: SANTUNAN_LOG)              */}
      {/* ===================================================================== */}
      {activeTab === 'santunan' && (
        <div className="bg-white p-5 sm:p-7 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Gift className="text-rose-600" size={18} />
                <span>Log Riwayat Penyaluran Santunan &amp; Bantuan Sosial</span>
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Periode <strong>TA {selectedTahunAjaran} • Semester {selectedSemester}</strong> &mdash;{' '}
                <strong>{santunanSummaryPeriod.totalPenerimaUnik} Penerima Manfaat Unik</strong> ({santunanSummaryPeriod.totalTransaksi} penyaluran &bull; Total Rp {santunanSummaryPeriod.totalNominal.toLocaleString('id-ID')}).
              </p>
            </div>

            <button
              onClick={() => setIsSantunanModalOpen(true)}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Plus size={14} />
              <span>Catat Penyaluran Baru</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase font-bold text-[10px] border-b border-slate-200">
                <tr>
                  <th className="p-3 pl-4">No</th>
                  <th className="p-3">Tanggal &amp; Periode</th>
                  <th className="p-3">Foto, Siswa &amp; Kelurahan</th>
                  <th className="p-3">Jenis Bantuan</th>
                  <th className="p-3">Nominal / Bentuk</th>
                  <th className="p-3">Sumber Dana / Donatur</th>
                  <th className="p-3">Status Penyaluran</th>
                  <th className="p-3 pr-4">Bukti &amp; Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {filteredSantunanList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-400">
                      Belum ada catatan penyaluran santunan pada periode TA {selectedTahunAjaran} ({selectedSemester}). Ubah filter periode di atas atau klik <strong>+ Catat Penyaluran Baru</strong>.
                    </td>
                  </tr>
                ) : (
                  filteredSantunanList.map((item, idx) => {
                    const period = getSantunanPeriodInfo(item);
                    const itemKel =
                      cleanKelurahanText(item.kelurahan) ||
                      studentKelurahanLookup.get(String(item.siswaId || '').trim().toUpperCase()) ||
                      studentKelurahanLookup.get(String(item.noPdkt || '').trim().toUpperCase()) ||
                      studentKelurahanLookup.get(String(item.nisn || '').trim().toUpperCase()) ||
                      studentKelurahanLookup.get(String(item.namaSiswa || '').trim().toUpperCase()) ||
                      '-';
                    const itemPhoto =
                      studentPhotoLookup.get(String(item.siswaId || '').trim().toUpperCase()) ||
                      studentPhotoLookup.get(String(item.noPdkt || '').trim().toUpperCase()) ||
                      studentPhotoLookup.get(String(item.nisn || '').trim().toUpperCase()) ||
                      studentPhotoLookup.get(String(item.namaSiswa || '').trim().toUpperCase()) ||
                      '';
                    return (
                      <tr key={item.id || idx} className="hover:bg-slate-50/80 transition">
                        <td className="p-3 pl-4 font-mono font-bold text-slate-500">{idx + 1}</td>
                        <td className="p-3 font-mono">
                          <span className="font-bold text-slate-800 block">{item.tanggalPenyaluran}</span>
                          <span className="text-[10px] text-rose-700 font-bold">
                            TA {period.tahunAjaran} • {period.semester}
                          </span>
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            <StudentAvatar name={item.namaSiswa} photoUrl={itemPhoto} size="sm" />
                            <div>
                              <p className="font-bold text-slate-900">{item.namaSiswa}</p>
                              <p className="text-[10px] text-slate-500">
                                Kelas {item.kelas} {itemKel !== '-' ? `• Kel. ${itemKel}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 font-bold text-[10px] border border-rose-200">
                            {item.jenisBantuan}
                          </span>
                        </td>
                        <td className="p-3">
                          <p className="font-black text-slate-900">
                            {item.nominal > 0 ? `Rp ${item.nominal.toLocaleString('id-ID')}` : '-'}
                          </p>
                          <p className="text-[10px] text-slate-500">{item.bentukBantuan}</p>
                        </td>
                        <td className="p-3">
                          <p className="font-semibold text-slate-800">{item.sumberDana}</p>
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded-full font-bold text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1 w-fit">
                            <CheckCircle2 size={10} />
                            <span>{item.statusPenyaluran}</span>
                          </span>
                        </td>
                        <td className="p-3 pr-4">
                          <p className="text-slate-600 text-[11px]">{item.keterangan || '-'}</p>
                          {item.buktiPenyaluranUrl && item.buktiPenyaluranUrl !== '-' && (
                            <a
                              href={item.buktiPenyaluranUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-rose-600 hover:underline text-[10px] font-bold flex items-center gap-0.5 mt-0.5"
                            >
                              <ExternalLink size={10} />
                              <span>Lihat Bukti Kwitansi</span>
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: AUDIT KETIDAKSAMAAN DATA & ANOMALI                             */}
      {/* ===================================================================== */}
      {activeTab === 'audit' && (
        <div className="bg-white p-5 sm:p-7 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <AlertTriangle className="text-amber-600" size={18} />
                <span>Inspeksi &amp; Sinkronisasi Ketidaksamaan Data Siswa</span>
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Mendeteksi ketidaksinkronan antara status hidup orang tua, status yatim siswa, dan kelengkapan administrasi KJP PLUS.
              </p>
            </div>

            <button
              onClick={handleSyncSekarang}
              disabled={isSyncing}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
              <span>Perbaiki &amp; Sync Otomatis Semua</span>
            </button>
          </div>

          {dataAnomalies.length === 0 ? (
            <div className="p-12 text-center bg-emerald-50/50 rounded-2xl border border-emerald-200">
              <CheckCircle2 size={36} className="text-emerald-600 mx-auto mb-2" />
              <h4 className="text-sm font-black text-emerald-950">Seluruh Data Sosial &amp; Siswa Sinkron!</h4>
              <p className="text-xs text-emerald-700 mt-1 max-w-md mx-auto">
                Tidak ditemukan anomali antara data orang tua di Sheet SISWA, status yatim/piatu, dan nomor rekening KJP PLUS.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {dataAnomalies.map((item, idx) => (
                <div key={idx} className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <StudentAvatar
                      name={item.student.name || 'Siswa'}
                      photoUrl={getStudentPhotoRaw(item.student)}
                      gender={item.student.gender}
                      size="md"
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                          item.severity === 'high' ? 'bg-rose-100 text-rose-800' :
                          item.severity === 'medium' ? 'bg-amber-100 text-amber-800' :
                          'bg-slate-200 text-slate-800'
                        }`}>
                          {item.severity}
                        </span>
                        <h4 className="text-xs font-black text-slate-900">
                          {item.student.name}{' '}
                          <span className="font-normal text-slate-500">
                            (Kelas {item.student.class || '-'} {getStudentKelurahan(item.student) ? `• Kel. ${getStudentKelurahan(item.student)}` : ''})
                          </span>
                        </h4>
                      </div>
                      <p className="text-[11px] text-slate-600">{item.issue}</p>
                      <p className="text-[11px] text-emerald-700 font-bold">Rekomendasi: {item.suggestion}</p>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      if (item.suggestedAction === 'set_yatim') {
                        updateStudent(item.student.id || item.student.nopdkt || item.student.nisn || '', { statusYatim: 'Yatim' });
                        Swal.fire('Berhasil', `Status ${item.student.name} diperbarui menjadi Yatim.`, 'success');
                      } else if (item.suggestedAction === 'set_piatu') {
                        updateStudent(item.student.id || item.student.nopdkt || item.student.nisn || '', { statusYatim: 'Piatu' });
                        Swal.fire('Berhasil', `Status ${item.student.name} diperbarui menjadi Piatu.`, 'success');
                      } else if (item.suggestedAction === 'set_yatim_piatu') {
                        updateStudent(item.student.id || item.student.nopdkt || item.student.nisn || '', { statusYatim: 'Yatim Piatu' });
                        Swal.fire('Berhasil', `Status ${item.student.name} diperbarui menjadi Yatim Piatu.`, 'success');
                      } else {
                        handleOpenKjpModal(item.student);
                      }
                    }}
                    className="px-3.5 py-1.5 bg-white border border-slate-300 hover:border-slate-400 text-slate-700 rounded-xl text-xs font-bold transition shadow-2xs whitespace-nowrap cursor-pointer"
                  >
                    Tindaki Sekarang
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: KELOLA KJP PLUS SISWA                                          */}
      {/* ===================================================================== */}
      {isKjpModalOpen && selectedStudentForKjp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <StudentAvatar
                  name={selectedStudentForKjp.name || 'Siswa'}
                  photoUrl={getStudentPhotoRaw(selectedStudentForKjp)}
                  size="md"
                />
                <div>
                  <h3 className="text-base font-black text-slate-900">Kelola Bantuan KJP PLUS</h3>
                  <p className="text-xs text-slate-500 font-medium">
                    {selectedStudentForKjp.name} • Kelas {selectedStudentForKjp.class}
                    {getStudentKelurahan(selectedStudentForKjp) ? ` • Kel. ${getStudentKelurahan(selectedStudentForKjp)}` : ''}
                  </p>
                </div>
              </div>
              <button onClick={() => setIsKjpModalOpen(false)} className="text-slate-400 hover:text-slate-700 transition">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveKjpModal} className="space-y-3.5 text-xs">
              <div className="flex items-center gap-2 p-3 bg-blue-50/70 border border-blue-200 rounded-2xl">
                <input
                  type="checkbox"
                  id="chkPenerimaKjp"
                  checked={kjpFormData.penerimaKjp}
                  onChange={(e) => setKjpFormData(prev => ({ ...prev, penerimaKjp: e.target.checked }))}
                  className="w-4 h-4 text-blue-600 rounded cursor-pointer"
                />
                <label htmlFor="chkPenerimaKjp" className="font-black text-blue-900 cursor-pointer">
                  Tandai Siswa ini sebagai Penerima KJP PLUS Aktif
                </label>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Nomor Kartu KJP PLUS</label>
                <input
                  type="text"
                  placeholder="Contoh: 3173-0501-XXXX-XXXX"
                  value={kjpFormData.nomorKjp}
                  onChange={(e) => setKjpFormData(prev => ({ ...prev, nomorKjp: e.target.value }))}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs focus:bg-white focus:border-blue-500 transition"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bank Penyalur</label>
                  <input
                    type="text"
                    value={kjpFormData.bankKjp}
                    onChange={(e) => setKjpFormData(prev => ({ ...prev, bankKjp: e.target.value }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. Rekening Bank DKI</label>
                  <input
                    type="text"
                    placeholder="Contoh: 102.23.XXXXX"
                    value={kjpFormData.noRekeningKjp}
                    onChange={(e) => setKjpFormData(prev => ({ ...prev, noRekeningKjp: e.target.value }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs focus:bg-white focus:border-blue-500 transition"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Link Berkas SKTM (Google Drive)</label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/..."
                  value={kjpFormData.sktmUrl}
                  onChange={(e) => setKjpFormData(prev => ({ ...prev, sktmUrl: e.target.value }))}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:border-blue-500 transition"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Link Foto Kartu KJP / Buku Rekening</label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/..."
                  value={kjpFormData.kartuKjpUrl}
                  onChange={(e) => setKjpFormData(prev => ({ ...prev, kartuKjpUrl: e.target.value }))}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:bg-white focus:border-blue-500 transition"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsKjpModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-bold hover:bg-slate-200 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black shadow-xs transition"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: CATAT PENYALURAN SANTUNAN BARU                                 */}
      {/* ===================================================================== */}
      {isSantunanModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center">
                  <Gift size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Catat Penyaluran Santunan / Bantuan</h3>
                  <p className="text-xs text-slate-500 font-medium">Tercatat ke Sheet SANTUNAN_LOG sesuai Tahun Ajaran &amp; Semester</p>
                </div>
              </div>
              <button onClick={() => setIsSantunanModalOpen(false)} className="text-slate-400 hover:text-slate-700 transition">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveSantunan} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tahun Ajaran</label>
                  <select
                    value={santunanForm.tahunAjaran}
                    onChange={(e) => setSantunanForm(prev => ({ ...prev, tahunAjaran: e.target.value }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  >
                    {availableTahunAjaran.map(ta => (
                      <option key={ta} value={ta}>{ta}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Semester</label>
                  <select
                    value={santunanForm.semester}
                    onChange={(e) => setSantunanForm(prev => ({ ...prev, semester: e.target.value }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Target Penerima Santunan</label>
                <select
                  value={santunanForm.targetType}
                  onChange={(e) => setSantunanForm(prev => ({ ...prev, targetType: e.target.value as any }))}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                >
                  <option value="single">Perorangan / 1 Siswa Spesifik</option>
                  <option value="semua_yatim">Massal: Seluruh Siswa Yatim &amp; Piatu Aktif ({stats.totalOrphan} Siswa)</option>
                  <option value="semua_kjp">Massal: Seluruh Penerima KJP PLUS Aktif ({stats.kjpCount} Siswa)</option>
                </select>
              </div>

              {santunanForm.targetType === 'single' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Pilih Siswa</label>
                  <select
                    required
                    value={santunanForm.siswaId}
                    onChange={(e) => setSantunanForm(prev => ({ ...prev, siswaId: e.target.value }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  >
                    <option value="">-- Pilih Siswa --</option>
                    {activeStudents.map((s, idx) => (
                      <option key={`lsy-st-${s.id || s.nopdkt || s.nisn || 'row'}-${idx}`} value={s.id || s.nopdkt || s.nisn}>
                        {s.name} ({s.class}) {getStudentKelurahan(s) ? `• Kel. ${getStudentKelurahan(s)}` : ''} • [{getCalculatedStatus(s)}] {isStudentKjp(s) ? '• KJP' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Jenis Bantuan</label>
                  <select
                    value={santunanForm.jenisBantuan}
                    onChange={(e) => setSantunanForm(prev => ({ ...prev, jenisBantuan: e.target.value }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  >
                    <option value="Santunan Yatim & Piatu">Santunan Yatim &amp; Piatu</option>
                    <option value="Bantuan KJP PLUS">Bantuan KJP PLUS</option>
                    <option value="Beasiswa Pendidikan">Beasiswa Pendidikan</option>
                    <option value="Bantuan Sembako / Logistik">Bantuan Sembako / Logistik</option>
                    <option value="Seragam & Alat Sekolah">Seragam &amp; Alat Sekolah</option>
                    <option value="Bansos PIP">Bansos PIP</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bentuk Bantuan</label>
                  <select
                    value={santunanForm.bentukBantuan}
                    onChange={(e) => setSantunanForm(prev => ({ ...prev, bentukBantuan: e.target.value }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  >
                    <option value="Uang Tunai">Uang Tunai</option>
                    <option value="Transfer Bank DKI">Transfer Bank DKI</option>
                    <option value="Barang / Sembako">Barang / Sembako</option>
                    <option value="Perlengkapan Sekolah">Perlengkapan Sekolah</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nominal per Siswa (Rp)</label>
                  <input
                    type="number"
                    min="0"
                    step="10000"
                    value={santunanForm.nominal}
                    onChange={(e) => setSantunanForm(prev => ({ ...prev, nominal: Number(e.target.value) }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-xs"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tanggal Penyaluran</label>
                  <input
                    type="date"
                    required
                    value={santunanForm.tanggalPenyaluran}
                    onChange={(e) => setSantunanForm(prev => ({ ...prev, tanggalPenyaluran: e.target.value }))}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Sumber Dana / Donatur</label>
                <input
                  type="text"
                  placeholder="Contoh: Pemprov DKI / BAZNAS / Karang Taruna / Kas Yayasan"
                  value={santunanForm.sumberDana}
                  onChange={(e) => setSantunanForm(prev => ({ ...prev, sumberDana: e.target.value }))}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Link Bukti Kwitansi / Tanda Terima (Opsional)</label>
                <input
                  type="url"
                  placeholder="https://drive.google.com/..."
                  value={santunanForm.buktiPenyaluranUrl}
                  onChange={(e) => setSantunanForm(prev => ({ ...prev, buktiPenyaluranUrl: e.target.value }))}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Keterangan / Catatan</label>
                <textarea
                  rows={2}
                  placeholder="Catatan tambahan penyaluran santunan..."
                  value={santunanForm.keterangan}
                  onChange={(e) => setSantunanForm(prev => ({ ...prev, keterangan: e.target.value }))}
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsSantunanModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl font-bold hover:bg-slate-200 transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-black shadow-xs transition"
                >
                  Simpan ke SANTUNAN_LOG
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
