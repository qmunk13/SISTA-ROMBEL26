import React, { useMemo } from 'react';
import {
  Laptop, Calendar, FileQuestion, Key, Eye,
  CheckCircle2, Award, ArrowRight, ShieldCheck,
  Users, Sparkles, Clock
} from 'lucide-react';
import { db } from '../../data/db';
import { useStore } from '../../store';
import { formatClassLabel, matchStatusActive } from '../../lib/utils';

interface CbtDashboardTabProps {
  onNavigateTab: (tabId: string, context?: any) => void;
  ujianList: any[];
  bankSoalList: any[];
  tokenActive: string;
}

export default function CbtDashboardTab({
  onNavigateTab,
  ujianList,
  bankSoalList,
  tokenActive
}: CbtDashboardTabProps) {
  const { students } = useStore();
  const activeStudents = useMemo(() => (students || []).filter(s => matchStatusActive(s?.status)), [students]);

  const totalUjian = ujianList.length;
  const ujianAktif = ujianList.filter((u) => {
    const st = String(u.status || u.Status || '').trim().toUpperCase();
    return st === 'AKTIF' || st === 'BERLANGSUNG';
  }).length;
  const ujianTerjadwal = ujianList.filter((u) => {
    const st = String(u.status || u.Status || '').trim().toUpperCase();
    return st === 'TERJADWAL' || st === 'BELUM MULAI';
  }).length;
  const ujianSelesai = ujianList.filter((u) => {
    const st = String(u.status || u.Status || '').trim().toUpperCase();
    return st === 'SELESAI';
  }).length;

  const pesertaSudahMengikuti = useMemo(() => {
    const rawResults = [
      ...(db.get<any>('hasil_ujian') || []),
      ...(db.get<any>('cbt_exam_results') || []),
      ...(db.get<any>('HASIL_UJIAN') || [])
    ];
    const uniqueStudents = new Set<string>();
    rawResults.forEach((r: any) => {
      const id = String(r?.NISN || r?.nisn || r?.SiswaID || r?.siswaId || r?.NamaSiswa || '').trim().toUpperCase();
      if (id) uniqueStudents.add(id);
    });
    return uniqueStudents.size;
  }, [ujianList]);

  const totalButirSoal = bankSoalList.reduce(
    (acc, curr) => acc + (Number(curr.jumlahSoal) || (Array.isArray(curr.soalList) ? curr.soalList.length : 0)),
    0
  );

  const kpiCards = [
    {
      label: 'Total Ujian',
      value: totalUjian,
      sub: `${bankSoalList.length} Paket Bank Soal`,
      icon: Laptop,
      accent: 'text-blue-600 bg-blue-50 border-blue-100',
      target: 'daftar-ujian'
    },
    {
      label: 'Ujian Aktif',
      value: ujianAktif,
      sub: tokenActive && tokenActive !== '-' ? `Token: ${tokenActive}` : 'Belum ada token aktif',
      icon: Clock,
      accent: 'text-emerald-600 bg-emerald-50 border-emerald-100',
      target: 'proktor'
    },
    {
      label: 'Ujian Terjadwal',
      value: ujianTerjadwal,
      sub: 'Siap dilaksanakan',
      icon: Calendar,
      accent: 'text-sky-600 bg-sky-50 border-sky-100',
      target: 'daftar-ujian'
    },
    {
      label: 'Ujian Selesai',
      value: ujianSelesai,
      sub: 'Hasil & koreksi tersedia',
      icon: CheckCircle2,
      accent: 'text-indigo-600 bg-indigo-50 border-indigo-100',
      target: 'hasil-ujian'
    },
    {
      label: 'Total Peserta',
      value: activeStudents.length,
      sub: 'Siswa aktif terdaftar',
      icon: Users,
      accent: 'text-slate-700 bg-slate-100 border-slate-200',
      target: 'proktor'
    },
    {
      label: 'Sudah Mengikuti Ujian',
      value: pesertaSudahMengikuti,
      sub: `${totalButirSoal} Total butir soal`,
      icon: Award,
      accent: 'text-blue-700 bg-blue-50 border-blue-100',
      target: 'hasil-ujian'
    }
  ];

  const quickActions = [
    { id: 'buat-paket-soal', label: 'Generator Soal Semester', desc: 'Susun soal Ganjil / Genap dari MASTER_SILABUS', icon: Sparkles },
    { id: 'bank-soal', label: 'Bank Soal Ujian', desc: `${bankSoalList.length} paket soal tersimpan`, icon: FileQuestion },
    { id: 'daftar-ujian', label: 'Daftar & Jadwal Ujian', desc: 'Buat & kelola pelaksanaan ujian CBT', icon: Calendar },
    { id: 'token-ujian', label: 'Token & Keamanan', desc: `Token aktif saat ini: ${tokenActive || '-'}`, icon: Key },
    { id: 'proktor', label: 'Monitoring Peserta', desc: 'Pantau status pengerjaan peserta live', icon: Eye },
    { id: 'hasil-ujian', label: 'Hasil & Nilai Ujian', desc: 'Koreksi esai & ekspor nilai', icon: CheckCircle2 }
  ];

  return (
    <div className="space-y-5">
      {/* 6 Real-Data KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigateTab(card.target)}
              className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-blue-300 transition text-left flex flex-col justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 leading-snug">{card.label}</span>
                <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${card.accent}`}>
                  <Icon size={16} />
                </div>
              </div>
              <div>
                <div className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">{card.value}</div>
                <p className="text-[11px] text-slate-500 mt-1 truncate">{card.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Quick Action Bar + Recent Exams */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Daftar Ujian Terbaru */}
        <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">Daftar Ujian Terbaru</h2>
              <p className="text-xs text-slate-500">Pelaksanaan ujian CBT terjadwal, berlangsung, dan selesai</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab('buat-paket-soal')}
                className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles size={14} />
                <span>Generator Semester</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('daftar-ujian')}
                className="px-3 py-2 bg-slate-50 hover:bg-slate-100 text-blue-700 border border-slate-200 text-xs font-semibold rounded-xl transition inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Semua ({totalUjian})</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {ujianList.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200/80 text-slate-500 space-y-2">
                <Calendar size={28} className="mx-auto text-slate-300" />
                <p className="text-sm font-semibold text-slate-700">Belum ada ujian CBT terdaftar</p>
                <p className="text-xs text-slate-500">Susun soal dari MASTER_SILABUS atau buat ujian baru dari Bank Soal.</p>
                <button
                  type="button"
                  onClick={() => onNavigateTab('daftar-ujian')}
                  className="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  Buat Ujian Baru
                </button>
              </div>
            ) : (
              ujianList.slice(0, 5).map((u: any, idx: number) => {
                const soalCount = u.soalList?.length || u.jumlahSoal || 0;
                const st = String(u.status || u.Status || 'TERJADWAL').toUpperCase();
                const statusClass =
                  st === 'AKTIF' || st === 'BERLANGSUNG'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : st === 'SELESAI'
                      ? 'bg-slate-100 text-slate-700 border-slate-200'
                      : st === 'DIBATALKAN'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-blue-50 text-blue-700 border-blue-200';

                return (
                  <div
                    key={u.id ? `${u.id}-${idx}` : `dashboard-sesi-${idx}`}
                    className="p-4 rounded-xl bg-slate-50/70 hover:bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusClass}`}>
                          {st}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">{u.id || u.UjianID}</span>
                        {u.token && (
                          <span className="text-[11px] font-mono font-semibold text-amber-700">
                            · Token: {u.token}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 truncate">
                        {u.namaUjian || u.judul || u.mapel}
                      </h3>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {u.mapel} · Kelas {formatClassLabel(u.kelas, true)} · {u.tgl || u.tanggal || '-'} · {soalCount} Soal
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onNavigateTab('proktor', { session: u, sesiId: u.id })}
                        className="px-3 py-2 bg-white hover:bg-blue-50 text-blue-700 rounded-xl border border-slate-200 font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye size={14} />
                        <span>Monitor</span>
                      </button>
                      {u.bankSoalId && (
                        <button
                          type="button"
                          onClick={() => onNavigateTab('bank-soal', { bankId: u.bankSoalId })}
                          className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-xl border border-slate-200 font-semibold text-xs transition inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileQuestion size={14} />
                          <span>Bank Soal</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Shortcut Navigasi Cepat */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="pb-2 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">Akses Cepat Modul Ujian</h2>
              <p className="text-xs text-slate-500">Alur ringkas pengelolaan ujian semester</p>
            </div>

            <div className="space-y-2">
              {quickActions.map((act) => {
                const Icon = act.icon;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onNavigateTab(act.id)}
                    className="w-full p-3 rounded-xl bg-slate-50/70 hover:bg-blue-50/70 border border-slate-200 hover:border-blue-200 text-left flex items-center justify-between gap-3 transition group cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                        <Icon size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">{act.label}</div>
                        <div className="text-[11px] text-slate-500 truncate">{act.desc}</div>
                      </div>
                    </div>
                    <ArrowRight size={14} className="text-slate-400 group-hover:text-blue-600 shrink-0 transition" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
            <ShieldCheck size={16} className="text-blue-600 shrink-0" />
            <span>Terhubung ke Bank Soal, Token Sesi, dan Sheet UJIAN / HASIL_UJIAN.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
