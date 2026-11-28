import React, { useState, useMemo, useEffect } from 'react';
import { useStore } from '../store';
import { db } from '../data/db';
import { 
  Users, GraduationCap, School, CheckCircle2, CreditCard, Award, 
  Wallet, ShieldAlert, Package, FileText, UserPlus, 
  Bell, Calendar, Activity, TrendingUp, RefreshCw, HeartHandshake, BookOpen, Link2, Check
} from 'lucide-react';
import { useActiveRole } from '../lib/permissions';
import { getActiveClasses } from '../lib/utils';
import { 
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, 
  AreaChart, Area, Legend
} from 'recharts';
import RekapSiswaKelurahan from '../components/dashboard/RekapSiswaKelurahan';
import { 
  normalizeTabunganRow, 
  deduplicateTabunganList,
  summarizeTabunganTotals,
  normalizeTagihanRow,
  normalizePembayaranRow,
  deduplicatePembayaranList,
  parseNumeric
} from '../lib/keuanganNormalizers';
import { syncCoreSpreadsheetData } from '../utils/coreDataSync';
import { autoSyncEngine } from '../data/autoSyncEngine';
import BirthdayNotificationCard from '../components/dashboard/BirthdayNotificationCard';
import { calculateSchoolAttendanceSummary } from '../lib/attendanceKbmEngine';
import { showPenilaianShareModal } from '../utils/publicLink';

export default function Dashboard() {
  const { students, teachers, settings, lastSyncedAt } = useStore();
  const { role } = useActiveRole();
  const isAdminRole =
    role.level <= 2 ||
    ['RL-001', 'RL-002', 'RL-003', 'RL-004'].includes(role.id) ||
    Boolean(role.generalActions?.canManageSettings);
  const [copiedPenilaianLink, setCopiedPenilaianLink] = useState(false);
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const handleCopyPenilaianLink = async () => {
    setCopiedPenilaianLink(true);
    setTimeout(() => setCopiedPenilaianLink(false), 2500);
    await showPenilaianShareModal({
      scriptUrl: settings.scriptUrl,
      publicAppUrl: (settings as any).publicAppUrl,
      sharedAppLive: Boolean((settings as any).sharedAppLive),
    });
  };

  const handleManualSync = async () => {
    setIsManualSyncing(true);
    setSyncFeedback({ type: 'info', text: 'Menghubungkan ke Google Spreadsheet utama...' });
    try {
      const [res] = await Promise.all([
        syncCoreSpreadsheetData({ force: true }),
        autoSyncEngine.pullAndApplyAllSheets({ force: true, silent: true })
      ]);
      if (res.success) {
        setSyncFeedback({ type: 'success', text: `Sinkronisasi berhasil! ${res.counts.siswa} Siswa, ${res.counts.tagihan} Tagihan, ${res.counts.tabungan} Tabungan terdata.` });
        setTimeout(() => setSyncFeedback(null), 5000);
      } else {
        setSyncFeedback({ type: 'error', text: 'Gagal terhubung ke database. Silakan periksa koneksi.' });
        setTimeout(() => setSyncFeedback(null), 5000);
      }
    } catch {
      setSyncFeedback({ type: 'error', text: 'Gagal terhubung ke database. Silakan periksa koneksi.' });
      setTimeout(() => setSyncFeedback(null), 5000);
    } finally {
      setIsManualSyncing(false);
    }
  };

  // Total Siswa Aktif: HANYA siswa yang berstatus AKTIF (siswa Tidak Aktif, Nonaktif, Lulus, Pindah, Keluar, Belum DILARANG DIHITUNG)
  const activeStudents = useMemo(() => {
    return students.filter(s => {
      if (!s) return false;
      const statusUpper = String(s.status || '').toUpperCase().trim();
      if (
        statusUpper === 'TIDAK AKTIF' ||
        statusUpper === 'NONAKTIF' ||
        statusUpper === 'NON-AKTIF' ||
        statusUpper === 'INACTIVE' ||
        statusUpper === 'BELUM' ||
        statusUpper === 'PENDING' ||
        statusUpper.includes('TIDAK') ||
        statusUpper.includes('NON') ||
        statusUpper.includes('LULUS') ||
        statusUpper.includes('ALUMNI') ||
        statusUpper.includes('PINDAH') ||
        statusUpper.includes('MUTASI') ||
        statusUpper.includes('KELUAR') ||
        statusUpper.includes('DROP') ||
        statusUpper.includes('DO')
      ) {
        return false;
      }
      return statusUpper === 'AKTIF' || statusUpper === 'ACTIVE' || statusUpper === '';
    });
  }, [students]);

  const totalSiswa = activeStudents.length;
  const totalGuru = teachers.length;
  const activeClasses = useMemo(() => getActiveClasses(activeStudents), [activeStudents]);
  const totalRombel = activeClasses.length;

  const maleCount = activeStudents.filter(s => String(s.gender || '').toUpperCase().startsWith('L')).length;
  const femaleCount = activeStudents.filter(s => String(s.gender || '').toUpperCase().startsWith('P')).length;

  // Statistik Sosial & Bantuan Siswa: HANYA untuk siswa AKTIF (100% dari sheet SISWA)
  const socialStats = useMemo(() => {
    let lengkap = 0;
    let yatim = 0;
    let piatu = 0;
    let yatimPiatu = 0;
    let penerimaKjp = 0;
    let penerimaPip = 0;
    let penerimaKps = 0;
    let penerimaSantunan = 0;
    let orphanTanpaBantuan = 0;

    activeStudents.forEach(s => {
      const sYatim = String(s.statusYatim || (s as any)['StatusYatim'] || (s as any)['Yatim/Piatu'] || '').trim().toLowerCase();
      const sAyah = String(s.statusAyah || (s as any)['StatusAyah'] || '').trim().toLowerCase();
      const sIbu = String(s.statusIbu || (s as any)['StatusIbu'] || '').trim().toLowerCase();

      const isAyahDead = sAyah === 'meninggal' || sAyah === 'almarhum' || sAyah.includes('wafat');
      const isIbuDead = sIbu === 'meninggal' || sIbu === 'almarhumah' || sIbu.includes('wafat');

      let isOrphan = true;
      if (sYatim === 'yatim piatu' || (isAyahDead && isIbuDead)) {
        yatimPiatu++;
      } else if (sYatim === 'yatim' || isAyahDead) {
        yatim++;
      } else if (sYatim === 'piatu' || isIbuDead) {
        piatu++;
      } else {
        lengkap++;
        isOrphan = false;
      }

      const rawKjp = String(s.penerimaKjp ?? (s as any).PenerimaKJP ?? '').trim().toLowerCase();
      const hasKjp = s.penerimaKjp === true || ['ya', 'true', 'yes', '1', 'kjp'].includes(rawKjp) || Boolean(s.nomorKjp || (s as any).NomorKJP);
      const rawPip = String((s as any).penerimaPip ?? (s as any).PenerimaPIP ?? '').trim().toLowerCase();
      const hasPip = (s as any).penerimaPip === true || ['ya', 'true', 'yes', '1', 'pip'].includes(rawPip) || Boolean((s as any).nomorPip || (s as any).NomorPIP);
      const hasKps = String(s.penerimaKps || '').toLowerCase().includes('ya') || Boolean(s.kipUrl || s.noKip);
      const hasSantunan = String(s.penerimaSantunan || (s as any).PenerimaSantunan || '').toLowerCase().includes('ya');

      if (hasKjp) penerimaKjp++;
      if (hasPip) penerimaPip++;
      if (hasKps) penerimaKps++;
      if (hasSantunan) penerimaSantunan++;
      if (isOrphan && !hasKjp && !hasPip && !hasKps && !hasSantunan) orphanTanpaBantuan++;
    });

    const totalOrphan = yatim + piatu + yatimPiatu;
    return {
      lengkap,
      yatim,
      piatu,
      yatimPiatu,
      totalOrphan,
      total: activeStudents.length,
      penerimaKjp,
      penerimaPip,
      penerimaKps,
      penerimaSantunan,
      orphanTanpaBantuan
    };
  }, [activeStudents]);

  // Real data from DB with dynamic update trigger
  const [dbVersion, setDbVersion] = useState(0);

  useEffect(() => {
    const handleDbUpdate = () => setDbVersion(v => v + 1);
    window.addEventListener('erp-db-updated', handleDbUpdate);
    window.addEventListener('erp-db-synced', handleDbUpdate);
    window.addEventListener('erp-keuangan-cleared', handleDbUpdate);

    // Sinkronkan ulang secara menyeluruh saat Menu Utama dibuka agar 100% akurat sesuai Spreadsheet
    syncCoreSpreadsheetData({ force: true })
      .then(() => autoSyncEngine.pullAndApplyAllSheets({ force: true, silent: true }))
      .catch(() => {});

    return () => {
      window.removeEventListener('erp-db-updated', handleDbUpdate);
      window.removeEventListener('erp-db-synced', handleDbUpdate);
      window.removeEventListener('erp-keuangan-cleared', handleDbUpdate);
    };
  }, []);

  const pickFirstNonEmpty = (keys: string[]) => {
    for (const k of keys) {
      const val = db.get(k);
      if (Array.isArray(val) && val.length > 0) return val;
    }
    return [];
  };

  const spmbList = useMemo(() => pickFirstNonEmpty(['spmb_applicants', 'spmb_pendaftar']), [dbVersion]);
  const barangList = useMemo(() => pickFirstNonEmpty(['sarpras_items', 'barang']), [dbVersion]);
  const arsipList = useMemo(() => pickFirstNonEmpty(['archived_documents', 'arsip']), [dbVersion]);
  const kasList = useMemo(() => pickFirstNonEmpty(['keuangan_kas', 'kas', 'KAS']), [dbVersion]);
  const bkList = useMemo(() => pickFirstNonEmpty(['bk_counselings', 'bimbingan']), [dbVersion]);
  const absensiList = useMemo(() => pickFirstNonEmpty(['absensi', 'ABSENSI', 'attendances']), [dbVersion]);

  // Rekap Jenjang Pendidikan & Kualitas Data Induk Siswa
  const jenjangAndDataAudit = useMemo(() => {
    const counts = {
      paketA: { total: 0, l: 0, p: 0, rombel: new Set<string>() },
      paketB: { total: 0, l: 0, p: 0, rombel: new Set<string>() },
      paketC: { total: 0, l: 0, p: 0, rombel: new Set<string>() },
      lainnya: { total: 0, l: 0, p: 0, rombel: new Set<string>() }
    };
    let nikValid = 0;
    let nisnValid = 0;
    let kkValid = 0;
    let dobValid = 0;
    let kelurahanValid = 0;
    let dokumenPokokValid = 0;

    activeStudents.forEach((s: any) => {
      const clsRaw = String(s.class || s.kelas || '').trim();
      const clsNumMatch = clsRaw.match(/\d+/);
      const clsNum = clsNumMatch ? Number(clsNumMatch[0]) : 0;
      const clsUpper = clsRaw.toUpperCase();
      const isP = String(s.gender || '').toUpperCase().startsWith('P');

      let bucket = counts.lainnya;
      if ((clsNum >= 1 && clsNum <= 6) || clsUpper.includes('PAKET A') || clsUpper.startsWith('A')) {
        bucket = counts.paketA;
      } else if ((clsNum >= 7 && clsNum <= 9) || clsUpper.includes('PAKET B') || clsUpper.startsWith('B')) {
        bucket = counts.paketB;
      } else if ((clsNum >= 10 && clsNum <= 12) || clsUpper.includes('PAKET C') || clsUpper.startsWith('C')) {
        bucket = counts.paketC;
      }
      bucket.total++;
      if (isP) bucket.p++;
      else bucket.l++;
      if (clsRaw) bucket.rombel.add(clsRaw);

      if (/^\d{16}$/.test(String(s.nik || '').replace(/\D/g, ''))) nikValid++;
      if (/^\d{10}$/.test(String(s.nisn || '').replace(/\D/g, ''))) nisnValid++;
      if (/^\d{16}$/.test(String(s.noKk || '').replace(/\D/g, ''))) kkValid++;
      if (String(s.dob || s.tanggalLahir || '').trim() && String(s.dob || '').trim() !== '-') dobValid++;
      if (String(s.kelurahan || '').trim() && String(s.kelurahan || '').trim() !== '-') kelurahanValid++;
      if ((s.aktaKelahiranUrl || s.akteUrl) && (s.kartuKeluargaUrl || s.kkUrl)) dokumenPokokValid++;
    });

    return {
      paketA: { ...counts.paketA, rombelCount: counts.paketA.rombel.size },
      paketB: { ...counts.paketB, rombelCount: counts.paketB.rombel.size },
      paketC: { ...counts.paketC, rombelCount: counts.paketC.rombel.size },
      lainnya: { ...counts.lainnya, rombelCount: counts.lainnya.rombel.size },
      audit: {
        total: activeStudents.length,
        nikValid,
        nisnValid,
        kkValid,
        dobValid,
        kelurahanValid,
        dokumenPokokValid
      }
    };
  }, [activeStudents]);

  // Rekap Layanan Operasional & Program Sekolah Terpadu (dari semua modul Spreadsheet)
  const operationalRecaps = useMemo(() => {
    const absenGuru = pickFirstNonEmpty(['absensi_guru', 'teacher_attendances']);
    const guruHadir = absenGuru.filter((g: any) => String(g.status || g.Status || '').toUpperCase().startsWith('H')).length;

    const perpusBuku = pickFirstNonEmpty(['perpus_buku', 'library_books']);
    const perpusPinjam = pickFirstNonEmpty(['perpus_pinjam', 'library_borrowings']);
    const pinjamAktif = perpusPinjam.filter((p: any) => !String(p.status || p.Status || '').toLowerCase().includes('kembali')).length;

    const ekskulList = pickFirstNonEmpty(['ekskul_list']);
    const ekskulAnggota = pickFirstNonEmpty(['ekskul_members']);
    const prestasiSiswa = pickFirstNonEmpty(['ekskul_prestasi', 'student_achievements']);

    const uksMedis = pickFirstNonEmpty(['uks_rekam_medis']);
    const uksObat = pickFirstNonEmpty(['uks_stok_obat']);

    const pipCair = pickFirstNonEmpty(['keuangan_pip_kjp_cair']);
    const santunanLog = pickFirstNonEmpty(['santunan_log']);

    const koperasiRows = pickFirstNonEmpty(['koperasi']);
    const kantinRows = pickFirstNonEmpty(['kantin']);

    const suratMasuk = pickFirstNonEmpty(['letters_incoming']);
    const suratKeluar = pickFirstNonEmpty(['letters_outgoing']);
    const suratPengajuan = pickFirstNonEmpty(['surat_pengajuan']);

    const donasiWakaf = pickFirstNonEmpty(['donasi_wakaf']);
    const pengaduanRows = pickFirstNonEmpty(['pengaduan']);
    const antrianRows = pickFirstNonEmpty(['antrian']);

    return [
      {
        title: 'Presensi Guru & Piket',
        value: `${absenGuru.length} Catatan`,
        sub: absenGuru.length > 0 ? `${guruHadir} Guru Hadir Tercatat` : 'Sheet ABSENSI_GURU kosong',
        color: 'text-sky-700'
      },
      {
        title: 'Perpustakaan & Sirkulasi',
        value: `${perpusBuku.length} Judul Buku`,
        sub: perpusPinjam.length > 0 ? `${pinjamAktif} Peminjaman Aktif` : '0 Transaksi Pinjam',
        color: 'text-indigo-700'
      },
      {
        title: 'Ekskul & Prestasi Siswa',
        value: `${ekskulList.length} Ekskul`,
        sub: `${ekskulAnggota.length} Anggota • ${prestasiSiswa.length} Prestasi`,
        color: 'text-amber-700'
      },
      {
        title: 'UKS & Stok Obat P3K',
        value: `${uksMedis.length} Pemeriksaan`,
        sub: `${uksObat.length} Item Obat Terdata`,
        color: 'text-rose-700'
      },
      {
        title: 'Penyaluran PIP & Santunan',
        value: `${pipCair.length} PIP / ${santunanLog.length} Santunan`,
        sub: (pipCair.length + santunanLog.length) > 0 ? 'Data Penyaluran Tersinkron' : 'Belum ada transaksi penyaluran',
        color: 'text-emerald-700'
      },
      {
        title: 'Koperasi & Kantin Sekolah',
        value: `${koperasiRows.length + kantinRows.length} Record`,
        sub: `${koperasiRows.length} Koperasi • ${kantinRows.length} Kantin`,
        color: 'text-teal-700'
      },
      {
        title: 'Administrasi Surat Menyurat',
        value: `${suratMasuk.length + suratKeluar.length} Surat`,
        sub: `${suratMasuk.length} Masuk • ${suratKeluar.length} Keluar • ${suratPengajuan.length} Ajuan`,
        color: 'text-violet-700'
      },
      {
        title: 'Donasi, Pengaduan & Antrian',
        value: `${donasiWakaf.length} Donasi`,
        sub: `${pengaduanRows.length} Pengaduan • ${antrianRows.length} Antrian`,
        color: 'text-slate-800'
      }
    ];
  }, [dbVersion]);

  // Live Finance Data from unified Keuangan DB dengan fallback bertingkat
  const keuanganTagihanList = useMemo(() => {
    const k = db.get('keuangan_tagihan') as any[];
    if (Array.isArray(k) && k.length > 0) return k;
    const t = db.get('TAGIHAN') as any[];
    if (Array.isArray(t) && t.length > 0) return t;
    return [];
  }, [dbVersion]);

  const keuanganInvoiceList = useMemo(() => {
    const k = (db.get('keuangan_invoices') as any[]) || [];
    const p = (db.get('PEMBAYARAN') as any[]) || [];
    const kp = (db.get('keuangan_pembayaran') as any[]) || [];
    const combined = [...k, ...p, ...kp];
    if (combined.length === 0) return [];
    const norm = combined.map((r, i) => normalizePembayaranRow(r, i, students));
    return deduplicatePembayaranList(norm);
  }, [dbVersion, students]);

  const keuanganTabunganList = useMemo(() => {
    const k = (db.get('keuangan_tabungan') as any[]) || [];
    const t = (db.get('TABUNGAN') as any[]) || [];
    const l = (db.get('tabungan') as any[]) || [];
    const combined = [...k, ...t, ...l];
    if (combined.length === 0) return [];
    return combined.map((row: any, idx: number) => normalizeTabunganRow(row, idx, students));
  }, [dbVersion, students]);

  // Deduplicate tabungan transactions to guarantee exact single calculation & count
  const uniqueTabunganList = useMemo(() => {
    return deduplicateTabunganList(keuanganTabunganList);
  }, [keuanganTabunganList]);

  // 1. 💰 Total Tabungan (Akumulasi saldo kas tabungan: Jumlah SETOR - Jumlah TARIK)
  const mainTabunganStats = useMemo(() => {
    return summarizeTabunganTotals(uniqueTabunganList);
  }, [uniqueTabunganList]);

  const mainTotalTabungan = mainTabunganStats.totalNet;

  // 2. 🗒️ Total Tagihan (Nilai Bruto sebelum potongan)
  const mainTotalTagihan = useMemo(() => {
    return keuanganTagihanList.reduce((acc: number, t: any, idx: number) => {
      const norm = normalizeTagihanRow(t, idx, students);
      return acc + (Number(norm.totalTagihan || norm.nominalAsli || norm.nominal) || 0);
    }, 0);
  }, [keuanganTagihanList, students]);

  // 3. 💳 Sudah Bayar
  const mainTotalSudahBayar = useMemo(() => {
    const fromInvoices = keuanganInvoiceList.reduce((acc: number, inv: any, idx: number) => {
      const norm = normalizePembayaranRow(inv, idx, students);
      return acc + (Number(norm.total || norm.nominal) || 0);
    }, 0);
    const fromTagihan = keuanganTagihanList.reduce((acc: number, t: any, idx: number) => {
      const norm = normalizeTagihanRow(t, idx, students);
      return acc + (Number(norm.totalBayar || norm.paidAmount) || 0);
    }, 0);
    return Math.max(fromInvoices, fromTagihan);
  }, [keuanganInvoiceList, keuanganTagihanList, students]);

  // 4. ⚠️ Sisa Tunggakan (Hanya tagihan yang berstatus belum lunas dan memiliki sisa riil)
  const mainSisaTunggakan = useMemo(() => {
    return keuanganTagihanList.reduce((acc: number, t: any, idx: number) => {
      const norm = normalizeTagihanRow(t, idx, students);
      if (norm.status === 'LUNAS' || Number(norm.sisaTagihan) <= 0) return acc;
      return acc + (Number(norm.sisaTagihan) || 0);
    }, 0);
  }, [keuanganTagihanList, students]);

  const fmtRupiah = (n: number) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');

  // Kas total
  const totalKas = useMemo(() => {
    return kasList.reduce((acc: number, item: any) => {
      const nominal = parseNumeric(item.Nominal ?? item.nominal ?? item.Debit ?? item.Kredit ?? 0);
      const jenisStr = String(item.Jenis || item.jenis || '').trim().toUpperCase();
      const kasId = String(item.KasID || item.kasId || item.id || '').trim().toUpperCase();
      const isMasuk = jenisStr === 'MASUK' || (!jenisStr.includes('KELUAR') && kasId.startsWith('KM_'));
      return isMasuk ? acc + nominal : acc - nominal;
    }, 0);
  }, [kasList]);

  // 12 Metrik Utama Calculations
  const allNormalizedTagihan = useMemo(() => {
    const list = keuanganTagihanList.length > 0 ? keuanganTagihanList : (db.get('TAGIHAN') || db.get('tagihan') || []);
    return list.map((t: any, idx: number) => normalizeTagihanRow(t, idx, students));
  }, [keuanganTagihanList, students, dbVersion]);

  const lunasTagihanCount = useMemo(() => {
    return allNormalizedTagihan.filter((t: any) => {
      const statusUpper = String(t.status || '').toUpperCase().trim();
      const sisa = Number(t.sisaTagihan ?? (Number(t.totalTagihan || t.nominal) - Number(t.totalBayar || 0)));
      return statusUpper === 'LUNAS' || statusUpper === 'PAID' || sisa <= 0;
    }).length;
  }, [allNormalizedTagihan]);

  const totalTagihanItems = allNormalizedTagihan.length;

  const siswaBebasTunggakan = useMemo(() => {
    if (allNormalizedTagihan.length === 0) {
      return { bebasCount: 0, total: activeStudents.length, pct: 0 };
    }
    const tunggakanPerStudent = new Map<string, number>();
    allNormalizedTagihan.forEach((t: any) => {
      const statusUpper = String(t.status || '').toUpperCase().trim();
      const sisa = Number(t.sisaTagihan ?? (Number(t.totalTagihan || t.nominal) - Number(t.totalBayar || 0)));
      if (statusUpper !== 'LUNAS' && statusUpper !== 'PAID' && sisa > 0) {
        const key = String(t.nopdkt || t.siswaId || t.name || '').trim().toLowerCase();
        if (key) {
          tunggakanPerStudent.set(key, (tunggakanPerStudent.get(key) || 0) + sisa);
        }
      }
    });

    const bebasCount = activeStudents.filter((s: any) => {
      const keyId = String(s.id || '').trim().toLowerCase();
      const keyNopdkt = String(s.nopdkt || s.nis || '').trim().toLowerCase();
      const keyName = String(s.name || '').trim().toLowerCase();
      const tunggakan = (tunggakanPerStudent.get(keyId) || 0) + (tunggakanPerStudent.get(keyNopdkt) || 0) + (tunggakanPerStudent.get(keyName) || 0);
      return tunggakan === 0;
    }).length;

    const total = activeStudents.length;
    const pct = total > 0 ? Math.round((bebasCount / total) * 100) : 0;
    return { bebasCount, total, pct };
  }, [allNormalizedTagihan, activeStudents]);

  const schoolAttendanceSummary = useMemo(() => {
    return calculateSchoolAttendanceSummary(activeStudents, settings, 'semester');
  }, [activeStudents, settings, absensiList, dbVersion]);

  const kehadiranMetrics = useMemo(() => {
    return {
      pct: schoolAttendanceSummary.avgPercentage,
      hadir: schoolAttendanceSummary.totalHadir,
      total: schoolAttendanceSummary.totalRecords
    };
  }, [schoolAttendanceSummary]);

  const cbtMetrics = useMemo(() => {
    const rawCbtResults = (db.get('hasil_ujian') as any[]) || (db.get('cbt_results') as any[]) || (db.get('HASIL_UJIAN') as any[]) || [];
    const cbtResults = (Array.isArray(rawCbtResults) ? rawCbtResults : []).filter((r: any) => {
      if (!r || r.isDummy || r.isSimulation) return false;
      const examId = String(r.UjianID || r.idUjian || r.ID_UJIAN || r.HasilUjianID || r.id || '').trim().toUpperCase();
      if (examId.startsWith('SIM-') || examId.startsWith('DUMMY-')) return false;
      const hasStudentOrResult = Boolean(
        String(r.NamaSiswa || r.namaSiswa || r.nama || r.NAMA_SISWA || r.NISN || r.nisn || r.HasilUjianID || r.ID_HASIL || '').trim()
      );
      return hasStudentOrResult;
    });
    const rawNilaiList = (db.get('nilai') as any[]) || [];
    const nilaiList = (Array.isArray(rawNilaiList) ? rawNilaiList : []).filter((n: any) => {
      if (!n || n.isDummy || n.isSimulation) return false;
      return Boolean(String(n.SiswaID || n.NamaSiswa || n.namaSiswa || n.NISN || n.nisn || '').trim());
    });
    const scores = [
      ...cbtResults.map(r => Number(r.Nilai ?? r.NILAI ?? r.NilaiAkhir ?? r.nilaiAkhir ?? r.NILAI_AKHIR ?? r.nilai ?? r.score ?? 0)),
      ...nilaiList.map(n => Number(n.NilaiAkhir ?? n.NilaiAngka ?? n.Nilai ?? n.nilai ?? 0))
    ].filter(s => Number.isFinite(s) && s > 0);
    const avg = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
    return {
      avg,
      totalExam: cbtResults.length
    };
  }, [dbVersion]);

  const bkMetrics = useMemo(() => {
    if (bkList.length === 0) return { pct: 0, tuntas: 0, total: 0 };
    const tuntas = bkList.filter((b: any) => {
      const st = String(b.status || b.statusKasus || '').toLowerCase();
      return st === 'selesai' || st === 'tuntas' || st === 'closed';
    }).length;
    return {
      pct: Math.round((tuntas / bkList.length) * 100),
      tuntas,
      total: bkList.length
    };
  }, [bkList]);

  const metrics = [
    { 
      title: 'Total Siswa Aktif', 
      value: `${totalSiswa} Siswa`, 
      sub: totalSiswa > 0 ? `${maleCount} L / ${femaleCount} P` : 'Data Siswa Kosong', 
      icon: Users, 
      color: 'text-indigo-600', 
      bg: 'bg-indigo-50 border-indigo-100' 
    },
    { 
      title: 'Guru & Staf', 
      value: `${totalGuru} Pendidik`, 
      sub: totalGuru > 0 ? `${teachers.filter(t => t.status === 'Aktif').length} Aktif` : 'Data Guru Kosong', 
      icon: GraduationCap, 
      color: 'text-blue-600', 
      bg: 'bg-blue-50 border-blue-100' 
    },
    { 
      title: 'Kelas Belajar', 
      value: `${totalRombel} Kelas`, 
      sub: totalRombel > 0 ? activeClasses.join(', ') : 'Kelas Belum Diisi', 
      icon: School, 
      color: 'text-emerald-600', 
      bg: 'bg-emerald-50 border-emerald-100' 
    },
    { 
      title: 'Kehadiran Siswa', 
      value: `${kehadiranMetrics.pct}%`, 
      sub: kehadiranMetrics.total > 0 ? `${kehadiranMetrics.hadir} Hadir (${kehadiranMetrics.total} Catatan)` : 'Belum ada data presensi', 
      icon: CheckCircle2, 
      color: 'text-teal-600', 
      bg: 'bg-teal-50 border-teal-100' 
    },
    { 
      title: 'Status Lunas Tagihan', 
      value: totalTagihanItems > 0 ? `${siswaBebasTunggakan.pct}% Siswa Bebas Tunggakan` : 'Belum Ada Tagihan', 
      sub: totalTagihanItems > 0 ? `${siswaBebasTunggakan.bebasCount} / ${totalSiswa} Siswa Lunas (${lunasTagihanCount} Tagihan Lunas)` : '0 Tagihan Tercatat', 
      icon: CreditCard, 
      color: 'text-purple-600', 
      bg: 'bg-purple-50 border-purple-100' 
    },
    { 
      title: 'Rata-Rata Nilai CBT', 
      value: `${cbtMetrics.avg} / 100`, 
      sub: cbtMetrics.totalExam > 0 ? `${cbtMetrics.totalExam} Sesi Ujian Selesai` : 'Belum ada data ujian/nilai', 
      icon: Award, 
      color: 'text-amber-600', 
      bg: 'bg-amber-50 border-amber-100' 
    },
    { 
      title: 'Saldo Kas Operasional', 
      value: `Rp ${totalKas.toLocaleString('id-ID')}`, 
      sub: totalKas > 0 ? 'Surplus Kas Masuk' : (totalKas < 0 ? 'Defisit Anggaran' : 'Belum ada transaksi kas'), 
      icon: Wallet, 
      color: 'text-emerald-700', 
      bg: 'bg-emerald-50 border-emerald-100' 
    },
    { 
      title: 'Kasus BK Tuntas', 
      value: bkList.length > 0 ? `${bkMetrics.pct}%` : '0 Kasus', 
      sub: bkList.length > 0 ? `${bkMetrics.tuntas} / ${bkMetrics.total} Kasus Selesai` : 'Belum ada catatan BK', 
      icon: ShieldAlert, 
      color: 'text-rose-600', 
      bg: 'bg-rose-50 border-rose-100' 
    },
    { 
      title: 'Inventaris & Aset', 
      value: `${barangList.length} Unit Aset`, 
      sub: barangList.length > 0 ? `${barangList.filter((b: any) => b.kondisi !== 'Rusak').length} Kondisi Baik` : 'Belum ada data sarpras', 
      icon: Package, 
      color: 'text-cyan-600', 
      bg: 'bg-cyan-50 border-cyan-100' 
    },
    { 
      title: 'Dokumen Digital', 
      value: `${arsipList.length} Berkas`, 
      sub: arsipList.length > 0 ? 'Arsip Surat & Dokumen' : 'Belum ada dokumen arsip', 
      icon: FileText, 
      color: 'text-indigo-700', 
      bg: 'bg-indigo-50 border-indigo-100' 
    },
    { 
      title: 'Pendaftar SPMB', 
      value: `${spmbList.length} Calon`, 
      sub: spmbList.length > 0 ? `${spmbList.filter((s: any) => s.status === 'Diterima' || s.status === 'Lulus').length} Terverifikasi Masuk` : 'Belum ada calon pendaftar', 
      icon: UserPlus, 
      color: 'text-orange-600', 
      bg: 'bg-orange-50 border-orange-100' 
    },
    { 
      title: 'Status Dapodik 2027', 
      value: totalSiswa > 0 ? `${totalSiswa} Siswa Valid` : 'Belum ada data', 
      sub: totalSiswa > 0 ? 'Siap Sinkronisasi Dapodik' : 'Silakan input atau sinkronkan data siswa', 
      icon: RefreshCw, 
      color: 'text-green-700', 
      bg: 'bg-green-50 border-green-100' 
    }
  ];

  const pengumumanList = useMemo(() => pickFirstNonEmpty(['pengumuman', 'notifikasi', 'mading_articles']), [dbVersion]);
  const agendaList = useMemo(() => pickFirstNonEmpty(['academic_agendas', 'agenda', 'manajemen_rapat', 'hari_libur']), [dbVersion]);
  const activityLogs = useMemo(() => pickFirstNonEmpty(['activity_logs', 'audit_logs']), [dbVersion]);

  // Grafik 1: Kehadiran Siswa per Kelas (Single Source of Truth KBM)
  const attendanceChartData = useMemo(() => {
    if (schoolAttendanceSummary.totalRecords === 0) {
      return [];
    }
    return schoolAttendanceSummary.classChartData;
  }, [schoolAttendanceSummary]);

  // Grafik 2: Arus Keuangan (Penerimaan Biaya vs Pengeluaran Operational)
  const financeChartData = useMemo(() => {
    if (kasList.length === 0) {
      return [];
    }
    const monthMap: Record<string, { Masuk: number; Keluar: number }> = {};
    kasList.forEach((item: any) => {
      const dateStr = item.Tanggal || item.tanggal || item.tgl || '';
      const month = dateStr ? new Date(dateStr).toLocaleString('id-ID', { month: 'short' }) : 'Bulan Ini';
      if (!monthMap[month]) monthMap[month] = { Masuk: 0, Keluar: 0 };
      const nominal = parseNumeric(item.Nominal ?? item.nominal ?? item.Debit ?? item.Kredit ?? 0) / 1000000;
      const jenisStr = String(item.Jenis || item.jenis || '').trim().toUpperCase();
      const kasId = String(item.KasID || item.kasId || item.id || '').trim().toUpperCase();
      if (jenisStr === 'MASUK' || (!jenisStr.includes('KELUAR') && kasId.startsWith('KM_'))) {
        monthMap[month].Masuk += nominal;
      } else {
        monthMap[month].Keluar += nominal;
      }
    });
    return Object.keys(monthMap).map(m => ({ month: m, ...monthMap[m] }));
  }, [kasList]);

  // Grafik 3: Capaian Nilai per Mata Pelajaran
  const scoreChartData = useMemo(() => {
    const nilaiDb = (db.get('nilai') as any[]) || [];
    if (nilaiDb.length === 0) {
      return [];
    }
    const mapelScores: Record<string, { total: number; count: number }> = {};
    nilaiDb.forEach((n: any) => {
      const m = n.mapel || n.Mapel || n.subject || 'Lainnya';
      const val = Number(n.NilaiAkhir || n.NilaiAngka || n.nilai || n.score || 0);
      if (!mapelScores[m]) mapelScores[m] = { total: 0, count: 0 };
      mapelScores[m].total += val;
      mapelScores[m].count += 1;
    });
    return Object.keys(mapelScores).map(m => ({
      mapel: m,
      RataRata: Number((mapelScores[m].total / mapelScores[m].count).toFixed(1))
    }));
  }, [dbVersion]);

  return (
    <div className="space-y-6 w-full pb-12">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-700 via-indigo-800 to-slate-900 text-white p-6 sm:p-8 rounded-[2rem] shadow-xl relative overflow-hidden flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 bg-indigo-500/30 border border-indigo-400/30 px-3.5 py-1 rounded-full text-xs font-semibold text-indigo-200 backdrop-blur-md">
            <Activity size={14} className="text-emerald-400" />
            <span>Sistem Informasi Terpadu Cerdas 2027</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
            {settings.schoolName || 'ROMBEL TAMBORA'} 
          </h1>

        </div>
        {settings.schoolLogoUrl && (
          <img 
            src={settings.schoolLogoUrl} 
            alt="Logo" 
            className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover bg-white/90 p-1 shadow-2xl border border-white/20 self-end md:self-center"
            referrerPolicy="no-referrer"
          />
        )}
      </div>

      {/* 🟢 Bar Status Koneksi Database Google Spreadsheet & Sinkronisasi Real-Time */}
      <div className="bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-2xl p-3.5 sm:p-4 text-white shadow-lg flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div className="flex items-center gap-3">
          <div className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-200">Database Utama: Google Spreadsheet</span>
              <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/70 border border-emerald-800/80 px-2 py-0.5 rounded-full">
                1GM1G3ob••••••••RnMWDnro
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Status: <span className="text-emerald-400 font-semibold">Terhubung</span> • Terakhir Sinkron: <span className="text-slate-300 font-mono">{lastSyncedAt || 'Aktif'}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          {syncFeedback && (
            <span className={`text-xs px-2.5 py-1 rounded-lg font-medium animate-fadeIn ${
              syncFeedback.type === 'success' ? 'bg-emerald-900/60 text-emerald-300 border border-emerald-700/60' :
              syncFeedback.type === 'error' ? 'bg-rose-900/60 text-rose-300 border border-rose-700/60' :
              'bg-indigo-900/60 text-indigo-300 border border-indigo-700/60'
            }`}>
              {syncFeedback.text}
            </span>
          )}
          {isAdminRole && (
            <button
              type="button"
              onClick={handleCopyPenilaianLink}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white transition-all shadow-md active:scale-95 cursor-pointer shrink-0"
              title="Salin tautan unlisted form Penilaian Non-Dapodik (tanpa login)"
            >
              {copiedPenilaianLink ? <Check size={14} /> : <Link2 size={14} />}
              <span>{copiedPenilaianLink ? 'Link Penilaian Tersalin!' : 'Salin Link Penilaian'}</span>
            </button>
          )}
          <button
            onClick={handleManualSync}
            disabled={isManualSyncing}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 text-xs font-bold text-white transition-all shadow-md hover:shadow-indigo-500/20 active:scale-95 cursor-pointer disabled:cursor-not-allowed"
          >
            <RefreshCw size={14} className={isManualSyncing ? 'animate-spin' : ''} />
            <span>{isManualSyncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}</span>
          </button>
        </div>
      </div>

      {/* 🎂 Notifikasi & Kalender Siswa Berulang Tahun Bulan Ini & Hari Ini (Real Google Spreadsheet Sync) */}
      <BirthdayNotificationCard />

      {/* Ringkasan Keuangan Utama (4 Kartu Keuangan) */}
      <div className="bg-white/90 backdrop-blur-xl p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
              <CreditCard className="text-emerald-600" size={22} />
              Sistem Keuangan
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Pantauan real-time saldo tabungan santri, total tagihan, pembayaran kasir, dan tunggakan
            </p>
          </div>
          <span className="text-[11px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
            Kasir & POS Aktif
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* 💰 Total Tabungan (Jumlah SETOR - TARIK) */}
          <div className="p-4 sm:p-5 rounded-2xl border border-emerald-200/90 bg-emerald-50/70 shadow-xs flex flex-col justify-between transition hover:shadow-md">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-black uppercase text-emerald-800 tracking-wider">Total Tabungan</span>
              <span className="text-2xl">💰</span>
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black font-mono text-emerald-950">
                {fmtRupiah(mainTotalTabungan)}
              </div>
              <p className="text-[11px] font-semibold text-emerald-700/90 mt-0.5">
                {uniqueTabunganList.length.toLocaleString('id-ID')} Mutasi ({mainTabunganStats.setorCount} Setor • {mainTabunganStats.tarikCount} Tarik)
              </p>
              <p className="text-[10px] font-mono font-bold text-emerald-800/80 mt-0.5 truncate" title={`Setor ${fmtRupiah(mainTabunganStats.totalSetor)} - Tarik ${fmtRupiah(mainTabunganStats.totalTarik)}`}>
                Setor {fmtRupiah(mainTabunganStats.totalSetor)} - Tarik {fmtRupiah(mainTabunganStats.totalTarik)}
              </p>
            </div>
          </div>

          {/* 🗒️ Total Tagihan */}
          <div className="p-4 sm:p-5 rounded-2xl border border-amber-200/90 bg-amber-50/70 shadow-xs flex flex-col justify-between transition hover:shadow-md">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-black uppercase text-amber-800 tracking-wider">Total Tagihan (Bruto)</span>
              <span className="text-2xl">🗒️</span>
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black font-mono text-amber-950">
                {fmtRupiah(mainTotalTagihan)}
              </div>
              <p className="text-[11px] font-semibold text-amber-700/90 mt-0.5">
                {keuanganTagihanList.length} Item Tagihan Siswa
              </p>
            </div>
          </div>

          {/* 💳 Sudah Bayar */}
          <div className="p-4 sm:p-5 rounded-2xl border border-blue-200/90 bg-blue-50/70 shadow-xs flex flex-col justify-between transition hover:shadow-md">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-black uppercase text-blue-800 tracking-wider">Sudah Bayar</span>
              <span className="text-2xl">💳</span>
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black font-mono text-blue-950">
                {fmtRupiah(mainTotalSudahBayar)}
              </div>
              <p className="text-[11px] font-semibold text-blue-700/90 mt-0.5">
                {keuanganInvoiceList.length} Kwitansi Penerimaan
              </p>
            </div>
          </div>

          {/* ⚠️ Sisa Tunggakan */}
          <div className="p-4 sm:p-5 rounded-2xl border border-rose-200/90 bg-rose-50/70 shadow-xs flex flex-col justify-between transition hover:shadow-md">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-black uppercase text-rose-800 tracking-wider">Sisa Tunggakan</span>
              <span className="text-2xl">⚠️</span>
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black font-mono text-rose-950">
                {fmtRupiah(mainSisaTunggakan)}
              </div>
              <p className="text-[11px] font-semibold text-rose-700/90 mt-0.5">
                {keuanganTagihanList.filter((t: any) => t.status !== 'LUNAS').length} Tagihan Belum Lunas
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Social Statistics Card: Yatim/Piatu, KJP Plus, PIP, KPS & Santunan */}
      <div className="bg-white/95 p-5 sm:p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
              <HeartHandshake className="text-rose-600" size={22} />
              Social Statistics: Yatim / Piatu & Penerima KJP Plus / PIP
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Dihitung langsung dari Sheet <span className="font-mono font-semibold text-slate-700">SISWA</span> aktif: klasifikasi kondisi keluarga serta kepemilikan KJP Plus, PIP, KPS/PKH, dan Santunan
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {socialStats.totalOrphan > 0 && (
              <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1 rounded-lg tabular-nums">
                {socialStats.totalOrphan} Siswa Yatim / Piatu
              </span>
            )}
            <span className="text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-3 py-1 rounded-lg tabular-nums">
              Total {socialStats.total} Siswa Aktif
            </span>
          </div>
        </div>

        {/* Baris 1: Kondisi Keluarga Siswa */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          {/* Lengkap */}
          <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-black text-emerald-950 block">Ortu Lengkap</span>
              <span className="text-[11px] text-emerald-700 font-medium block mt-0.5">Ayah & Ibu Ada</span>
            </div>
            <div className="text-right tabular-nums">
              <span className="text-2xl font-black font-mono text-emerald-950 block">{socialStats.lengkap}</span>
              <span className="text-[10px] font-bold text-emerald-700 font-mono">
                {socialStats.total > 0 ? `${Math.round((socialStats.lengkap / socialStats.total) * 100)}%` : '0%'}
              </span>
            </div>
          </div>

          {/* Yatim */}
          <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-black text-amber-950 block">Yatim</span>
              <span className="text-[11px] text-amber-700 font-medium block mt-0.5">Ayah Telah Wafat</span>
            </div>
            <div className="text-right tabular-nums">
              <span className="text-2xl font-black font-mono text-amber-950 block">{socialStats.yatim}</span>
              <span className="text-[10px] font-bold text-amber-700 font-mono">
                {socialStats.total > 0 ? `${Math.round((socialStats.yatim / socialStats.total) * 100)}%` : '0%'}
              </span>
            </div>
          </div>

          {/* Piatu */}
          <div className="p-4 rounded-2xl border border-purple-200 bg-purple-50/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-black text-purple-950 block">Piatu</span>
              <span className="text-[11px] text-purple-700 font-medium block mt-0.5">Ibu Telah Wafat</span>
            </div>
            <div className="text-right tabular-nums">
              <span className="text-2xl font-black font-mono text-purple-950 block">{socialStats.piatu}</span>
              <span className="text-[10px] font-bold text-purple-700 font-mono">
                {socialStats.total > 0 ? `${Math.round((socialStats.piatu / socialStats.total) * 100)}%` : '0%'}
              </span>
            </div>
          </div>

          {/* Yatim Piatu */}
          <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-black text-rose-950 block">Yatim Piatu</span>
              <span className="text-[11px] text-rose-700 font-medium block mt-0.5">Ayah & Ibu Wafat</span>
            </div>
            <div className="text-right tabular-nums">
              <span className="text-2xl font-black font-mono text-rose-950 block">{socialStats.yatimPiatu}</span>
              <span className="text-[10px] font-bold text-rose-700 font-mono">
                {socialStats.total > 0 ? `${Math.round((socialStats.yatimPiatu / socialStats.total) * 100)}%` : '0%'}
              </span>
            </div>
          </div>
        </div>

        {/* Baris 2: Bantuan Pendidikan KJP Plus, PIP, KPS & Prioritas Santunan */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 pt-1">
          <div className="p-3.5 rounded-2xl border border-cyan-200 bg-cyan-50/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-black text-cyan-950 block">Penerima KJP Plus</span>
              <span className="text-[11px] text-cyan-700 font-medium block mt-0.5">Pemegang Kartu DKI</span>
            </div>
            <span className="text-xl font-black font-mono text-cyan-950 tabular-nums">{socialStats.penerimaKjp}</span>
          </div>

          <div className="p-3.5 rounded-2xl border border-teal-200 bg-teal-50/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-black text-teal-950 block">Penerima PIP / KIP</span>
              <span className="text-[11px] text-teal-700 font-medium block mt-0.5">Kemendikdasmen</span>
            </div>
            <span className="text-xl font-black font-mono text-teal-950 tabular-nums">{socialStats.penerimaPip}</span>
          </div>

          <div className="p-3.5 rounded-2xl border border-blue-200 bg-blue-50/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-black text-blue-950 block">KPS / PKH & Santunan</span>
              <span className="text-[11px] text-blue-700 font-medium block mt-0.5">KPS: {socialStats.penerimaKps} • Santunan: {socialStats.penerimaSantunan}</span>
            </div>
            <span className="text-xl font-black font-mono text-blue-950 tabular-nums">{socialStats.penerimaKps + socialStats.penerimaSantunan}</span>
          </div>

          <div className="p-3.5 rounded-2xl border border-orange-200 bg-orange-50/60 flex items-center justify-between">
            <div>
              <span className="text-xs font-black text-orange-950 block">Prioritas Belum Terbantu</span>
              <span className="text-[11px] text-orange-700 font-medium block mt-0.5">Yatim/Piatu tanpa KJP/PIP</span>
            </div>
            <span className="text-xl font-black font-mono text-orange-950 tabular-nums">{socialStats.orphanTanpaBantuan}</span>
          </div>
        </div>
      </div>

      {/* Rekap Jenjang Pendidikan (Paket A / B / C) & Audit Kelengkapan Data Induk Siswa */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white/95 p-5 sm:p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <BookOpen size={18} className="text-indigo-600" />
                Rekap Jenjang Pendidikan (Paket A / B / C)
              </h3>
              <p className="text-xs text-slate-500">Distribusi siswa aktif & rombel per jenjang pendidikan kesetaraan</p>
            </div>
            <span className="text-[11px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-lg tabular-nums">
              {totalRombel} Rombel
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Paket A (Kelas 1–6)', d: jenjangAndDataAudit.paketA, cls: 'bg-emerald-50/60 border-emerald-200 text-emerald-950' },
              { label: 'Paket B (Kelas 7–9)', d: jenjangAndDataAudit.paketB, cls: 'bg-blue-50/60 border-blue-200 text-blue-950' },
              { label: 'Paket C (Kelas 10–12)', d: jenjangAndDataAudit.paketC, cls: 'bg-purple-50/60 border-purple-200 text-purple-950' },
              { label: 'Kelas Khusus / Lainnya', d: jenjangAndDataAudit.lainnya, cls: 'bg-slate-50 border-slate-200 text-slate-900' }
            ].map((row, rIdx) => (
              <div key={`jenjang-${row.label}-${rIdx}`} className={`p-3.5 rounded-2xl border ${row.cls} flex flex-col justify-between`}>
                <span className="text-xs font-bold">{row.label}</span>
                <div className="mt-2 flex items-baseline justify-between tabular-nums">
                  <span className="text-xl font-black font-mono">{row.d.total}</span>
                  <span className="text-[11px] opacity-80">{row.d.l}L / {row.d.p}P • {row.d.rombelCount} Rombel</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white/95 p-5 sm:p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                <CheckCircle2 size={18} className="text-emerald-600" />
                Audit Kelengkapan Data Induk Siswa
              </h3>
              <p className="text-xs text-slate-500">Keterisian kolom pokok Dapodik, tanggal lahir, domisili & berkas wajib</p>
            </div>
            <span className="text-[11px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-lg tabular-nums">
              {jenjangAndDataAudit.audit.total} Siswa
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 tabular-nums">
            {[
              { label: 'NIK (16 Digit)', val: jenjangAndDataAudit.audit.nikValid },
              { label: 'NISN (10 Digit)', val: jenjangAndDataAudit.audit.nisnValid },
              { label: 'No. KK (16 Digit)', val: jenjangAndDataAudit.audit.kkValid },
              { label: 'Tanggal Lahir', val: jenjangAndDataAudit.audit.dobValid },
              { label: 'Kelurahan / Domisili', val: jenjangAndDataAudit.audit.kelurahanValid },
              { label: 'Akta & KK Digital', val: jenjangAndDataAudit.audit.dokumenPokokValid }
            ].map((item, aIdx) => {
              const total = jenjangAndDataAudit.audit.total;
              const pct = total > 0 ? Math.round((item.val / total) * 100) : 0;
              return (
                <div key={`audit-${item.label}-${aIdx}`} className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70">
                  <span className="text-[11px] font-bold text-slate-600 block">{item.label}</span>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-lg font-black font-mono text-slate-900">{item.val}</span>
                    <span className="text-[11px] font-bold text-indigo-700 font-mono">{pct}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Rekap Layanan Operasional & Program Sekolah Terpadu */}
      <div className="bg-white/95 p-5 sm:p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 className="text-lg font-black text-slate-900">Rekap Layanan Operasional & Program Sekolah</h2>
            <p className="text-xs text-slate-500">Pemantauan langsung sheet GTK, Perpustakaan, Ekskul, UKS, Penyaluran PIP, Koperasi, Surat, dan Layanan Publik</p>
          </div>
          <span className="text-[11px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-3 py-1 rounded-lg">
            Sinkron Multi-Sheet
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 tabular-nums">
          {operationalRecaps.map((op, opIdx) => (
            <div key={`op-${op.title}-${opIdx}`} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between">
              <span className="text-xs font-bold text-slate-600">{op.title}</span>
              <div className="mt-2">
                <div className={`text-lg font-black font-mono ${op.color}`}>{op.value}</div>
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">{op.sub}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* REKAP SISWA PER KELURAHAN & RW (Hanya Siswa Aktif) */}
      <RekapSiswaKelurahan students={activeStudents} />

      {/* 12 Metrik Utama */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">12 Metrik Utama</h2>
            <p className="text-xs text-slate-500 font-medium">Ringkasan cepat performa operasional & akademik terpadu</p>
          </div>
          <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full">Updated Live</span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {metrics.map((m, idx) => {
            const Icon = m.icon;
            return (
              <div 
                key={`dash-metric-${m.title || 'item'}-${idx}`} 
                className={`p-4 sm:p-5 rounded-2xl border bg-white/80 backdrop-blur-md shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between ${m.bg}`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-semibold text-slate-600 line-clamp-1">{m.title}</span>
                  <div className={`p-2 rounded-xl bg-white shadow-xs ${m.color}`}>
                    <Icon size={18} />
                  </div>
                </div>
                <div>
                  <div className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight">{m.value}</div>
                  <p className="text-[11px] font-medium text-slate-500 mt-0.5 truncate">{m.sub}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3 Grafik Recharts Terpadu */}
      <div className="space-y-6">
        <h2 className="text-xl font-bold text-slate-900">3 Grafik Recharts Terpadu</h2>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Grafik 1: Kehadiran Siswa per Kelas */}
          <div className="lg:col-span-2 bg-white/90 backdrop-blur-xl p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle2 size={18} className="text-emerald-600" />
                  Grafik 1: Kehadiran Siswa Hari Ini (per Kelas)
                </h3>
                <p className="text-xs text-slate-500">Perbandingan jumlah siswa hadir vs izin/sakit per kelas</p>
              </div>
            </div>
            <div className="h-64 sm:h-72 w-full">
              {attendanceChartData.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
                  <p className="font-semibold text-slate-500">Belum Ada Data Presensi</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Grafik kehadiran akan tampil otomatis saat Sheet ABSENSI terisi</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={attendanceChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="class" stroke="#64748b" fontSize={11} tickLine={false} />
                    <YAxis stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="Hadir" name="Siswa Hadir" fill="#10b981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="SakitIzin" name="Izin / Sakit" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Alpha" name="Alpa" fill="#ef4444" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Grafik 3: Capaian Nilai per Mata Pelajaran */}
          <div className="bg-white/90 backdrop-blur-xl p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
            <div className="mb-4">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Award size={18} className="text-indigo-600" />
                Grafik 3: Capaian Nilai Mapel
              </h3>
              <p className="text-xs text-slate-500">Rata-rata evaluasi sumatif Kurikulum Merdeka</p>
            </div>
            <div className="h-64 sm:h-72 w-full">
              {scoreChartData.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 text-center px-4">
                  <p className="font-semibold text-slate-500">Belum Ada Data Nilai Mapel</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Grafik nilai akan tampil otomatis saat Sheet NILAI terisi</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart layout="vertical" data={scoreChartData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" domain={[0, 100]} stroke="#64748b" fontSize={10} />
                    <YAxis type="category" dataKey="mapel" stroke="#64748b" fontSize={10} width={80} />
                    <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }} />
                    <Bar dataKey="RataRata" name="Rata-rata Nilai" fill="#6366f1" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* Grafik 2: Arus Keuangan (Penerimaan vs Pengeluaran) */}
          <div className="lg:col-span-3 bg-white/90 backdrop-blur-xl p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <TrendingUp size={18} className="text-emerald-600" />
                  Grafik 2: Arus Keuangan (Penerimaan vs Pengeluaran dalam Juta Rp)
                </h3>
                <p className="text-xs text-slate-500">Tren kumulatif pemasukan kas & pengeluaran operasional per bulan</p>
              </div>
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                {totalKas > 0 ? `Surplus Kas Rp ${totalKas.toLocaleString('id-ID')}` : 'Belum Ada Transaksi Kas'}
              </span>
            </div>
            <div className="h-64 sm:h-72 w-full">
              {financeChartData.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 text-xs bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
                  <p className="font-semibold text-slate-500">Belum Ada Transaksi Kas</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">Grafik arus keuangan akan tampil otomatis saat Sheet KAS terisi</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={financeChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorMasuk" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.4}/>
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                      </linearGradient>
                      <linearGradient id="colorKeluar" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ef4444" stopOpacity={0.4}/>
                        <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="month" stroke="#64748b" fontSize={11} tickLine={false} />
                    <YAxis stroke="#64748b" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Area type="monotone" dataKey="Masuk" name="Penerimaan Kas (Juta)" stroke="#10b981" fillOpacity={1} fill="url(#colorMasuk)" strokeWidth={2} />
                    <Area type="monotone" dataKey="Keluar" name="Pengeluaran Operasional (Juta)" stroke="#ef4444" fillOpacity={1} fill="url(#colorKeluar)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Ringkasan Operasional & Log */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Pengumuman Penting */}
        <div className="bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
              <Bell size={16} className="text-amber-500" />
              Pengumuman
            </h3>
            <span className="text-[10px] bg-amber-50 text-amber-600 px-2 py-0.5 rounded font-bold">Terbaru</span>
          </div>
          {pengumumanList.length === 0 ? (
            <div className="p-4 text-center text-slate-400 text-xs">
              <p className="font-semibold text-slate-500">Belum Ada Pengumuman</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Pengumuman akan muncul di sini</p>
            </div>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {pengumumanList.map((p: any, idx: number) => (
                <li key={`dash-pengumuman-${p.id || idx}-${idx}`} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                  <span className="font-bold text-slate-800">{p.judul || p.title}</span>
                  <p className="text-slate-500 text-[11px]">{p.isi || p.deskripsi || p.description}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Agenda Hari Ini */}
        <div className="bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
              <Calendar size={16} className="text-indigo-600" />
              Agenda Hari Ini
            </h3>
            <span className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded font-bold">Live Agenda</span>
          </div>
          {agendaList.length === 0 ? (
            <div className="p-4 text-center text-slate-400 text-xs">
              <p className="font-semibold text-slate-500">Belum Ada Agenda Hari Ini</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Jadwal kegiatan harian akan muncul di sini</p>
            </div>
          ) : (
            <ul className="space-y-2 text-xs">
              {agendaList.map((a: any, idx: number) => (
                <li key={`dash-agenda-${a.id || idx}-${idx}`} className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-50">
                  <span className="font-medium text-slate-700">{a.waktu || '08:00'} - {a.kegiatan || a.title}</span>
                  <span className="text-[10px] bg-indigo-100 text-indigo-700 font-bold px-2 py-0.5 rounded">{a.status || 'Terjadwal'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Audit Log Aktivitas */}
        <div className="bg-white/90 p-5 rounded-3xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
              <Activity size={16} className="text-teal-600" />
              Log Aktivitas Terbaru
            </h3>
            <span className="text-[10px] text-slate-400">Realtime</span>
          </div>
          {activityLogs.length === 0 ? (
            <div className="p-4 text-center text-slate-400 text-xs">
              <p className="font-semibold text-slate-500">Belum Ada Aktivitas Sistem</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Catatan aktivitas pengguna akan muncul di sini</p>
            </div>
          ) : (
            <ul className="space-y-2 text-xs text-slate-600">
              {activityLogs.map((log: any, idx: number) => (
                <li key={`dash-log-${log.id || idx}-${idx}`} className="flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  <span className="font-semibold text-slate-800">{log.user || 'Sistem'}:</span> {log.action || log.aktivitas}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
