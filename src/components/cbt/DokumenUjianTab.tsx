import React, { useState, useMemo } from 'react';
import { Printer, Search, X, FileText, Users, CreditCard, ClipboardCheck, Filter } from 'lucide-react';
import { db } from '../../data/db';
import { useStore } from '../../store';
import {
  getAllClasses,
  formatClassLabel,
  matchClass,
  matchStatusActive,
  STANDARD_CLASSES,
  triggerPrint,
} from '../../lib/utils';
import HasilUjianTab from './HasilUjianTab';

export type DokumenCbtMode = 'kartu-ujian' | 'berita-acara' | 'daftar-hadir' | 'lembar-jawaban';

interface DokumenUjianTabProps {
  docMode: DokumenCbtMode;
  setDocMode: React.Dispatch<React.SetStateAction<DokumenCbtMode>>;
  ujianList: any[];
}

function extractNum(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
  const m = String(val || '').trim().match(/\d+/);
  return m ? parseInt(m[0], 10) || 0 : 0;
}

function resolveSessionMeta(u: any, bankMap: Map<string, any>) {
  const bankId = String(u?.bankSoalId || u?.BankSoalID || '').trim().toLowerCase();
  const bank = bankId ? bankMap.get(bankId) : undefined;
  const jumlahSoal =
    (Array.isArray(u?.soalList) && u.soalList.length) ||
    (Array.isArray(bank?.soalList) && bank.soalList.length) ||
    extractNum(u?.jumlahSoal ?? u?.JumlahSoal ?? u?.soal) ||
    extractNum(bank?.jumlahSoal ?? bank?.JumlahSoal);
  const durasiMenit =
    extractNum(u?.durasiMenit ?? u?.DurasiMenit ?? u?.durasi ?? u?.Durasi) ||
    extractNum(bank?.durasiMenit ?? bank?.DurasiMenit ?? bank?.durasi ?? bank?.Durasi);

  return {
    id: String(u?.id || u?.UjianID || '-'),
    namaUjian: String(u?.namaUjian || u?.NamaUjian || u?.mapel || u?.Mapel || 'Ujian CBT'),
    mapel: String(u?.mapel || u?.Mapel || '-'),
    kelas: String(u?.kelas || u?.Kelas || '-'),
    tanggal: String(u?.tanggal || u?.Tanggal || u?.tglDisplay || u?.tgl || '-'),
    jamMulai: String(u?.jamMulai || u?.JamMulai || '-'),
    jamSelesai: String(u?.jamSelesai || u?.JamSelesai || '-'),
    durasiLabel: durasiMenit > 0 ? `${durasiMenit} Menit` : (String(u?.durasi || u?.Durasi || '-')),
    soalLabel: jumlahSoal > 0 ? `${jumlahSoal} Soal` : (String(u?.jumlahSoal || u?.JumlahSoal || '-')),
    token: String(u?.token || u?.Token || '-'),
    proktor: String(u?.proktor || u?.Proktor || u?.pengawas || 'Proktor / Pengawas Ruang'),
    status: String(u?.status || u?.Status || 'Terjadwal'),
  };
}

export default function DokumenUjianTab({ docMode, setDocMode, ujianList }: DokumenUjianTabProps) {
  const { students, settings } = useStore();

  // Default semua filter = '' ("Semua / Tanpa Filter")
  const [filterKelas, setFilterKelas] = useState('');
  const [filterMapel, setFilterMapel] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const activeStudents = useMemo(() => {
    return (students || [])
      .filter((s) => matchStatusActive(s?.status))
      .sort((a, b) => {
        const clsCmp = String(a.class || a.kelas || '').localeCompare(String(b.class || b.kelas || ''), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
        if (clsCmp !== 0) return clsCmp;
        return String(a.name || a.nama || '').localeCompare(String(b.name || b.nama || ''), 'id');
      });
  }, [students]);

  const availableClasses = useMemo(() => {
    const examClasses = (ujianList || []).map((u: any) => String(u.kelas || u.Kelas || '').trim()).filter(Boolean);
    return Array.from(new Set([...getAllClasses(activeStudents), ...examClasses, ...STANDARD_CLASSES]))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  }, [activeStudents, ujianList]);

  const availableMapel = useMemo(() => {
    const rawMapel = db.get('mapel') || db.get('MAPEL') || db.get('master_mapel') || [];
    const set = new Set<string>();
    (ujianList || []).forEach((u: any) => {
      const m = String(u.mapel || u.Mapel || '').trim();
      if (m) set.add(m);
    });
    if (Array.isArray(rawMapel)) {
      rawMapel.forEach((m: any) => {
        const name = String(m.nama || m.Nama || m.namaMapel || m.NamaMapel || m.mapel || m.Mapel || m.Nama_Mapel || '').trim();
        if (name) set.add(name);
      });
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [ujianList]);

  const bankMap = useMemo(() => {
    const rawBank = (db.get('cbt_bank_soal') || []) as any[];
    const map = new Map<string, any>();
    if (Array.isArray(rawBank)) {
      rawBank.forEach((b) => {
        const id = String(b?.id || b?.BankSoalID || '').trim().toLowerCase();
        if (id) map.set(id, b);
      });
    }
    return map;
  }, [ujianList]);

  const filteredUjianList = useMemo(() => {
    return (ujianList || []).filter((u: any) => {
      const uId = String(u.id || u.UjianID || '').trim();
      const uKelas = String(u.kelas || u.Kelas || '').trim();
      const uMapel = String(u.mapel || u.Mapel || '').trim();
      const okSession = !selectedSessionId || uId === selectedSessionId;
      const okKelas = !filterKelas || !uKelas || uKelas.toLowerCase().includes('semua') || matchClass(uKelas, filterKelas);
      const okMapel = !filterMapel || uMapel.toLowerCase() === filterMapel.toLowerCase();
      return okSession && okKelas && okMapel;
    });
  }, [ujianList, selectedSessionId, filterKelas, filterMapel]);

  const selectedExamObj = useMemo(() => {
    if (!selectedSessionId) return null;
    return (ujianList || []).find((u: any) => String(u.id || u.UjianID || '').trim() === selectedSessionId) || null;
  }, [ujianList, selectedSessionId]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeStudents.filter((s) => {
      const sClass = String(s.class || s.kelas || '').trim();
      const sName = String(s.name || s.nama || '').toLowerCase();
      const sNisn = String(s.nisn || s.nopdkt || '').toLowerCase();

      if (filterKelas && !matchClass(sClass, filterKelas)) return false;

      if (selectedExamObj) {
        const exClass = String(selectedExamObj.kelas || selectedExamObj.Kelas || '').trim();
        if (exClass && !exClass.toLowerCase().includes('semua') && !matchClass(sClass, exClass)) {
          return false;
        }
      } else if (filterMapel) {
        const hasExamForClass = filteredUjianList.some((u: any) => {
          const uKelas = String(u.kelas || u.Kelas || '').trim();
          return !uKelas || uKelas.toLowerCase().includes('semua') || matchClass(sClass, uKelas);
        });
        if (!hasExamForClass) return false;
      }

      if (q && !sName.includes(q) && !sNisn.includes(q)) return false;
      return true;
    });
  }, [activeStudents, filterKelas, filterMapel, selectedExamObj, filteredUjianList, searchTerm]);

  // Real attendance/completion lookup from cbt_exam_results & cbt_live_monitoring
  const examResults = useMemo(() => {
    const raw = (db.get('cbt_exam_results') || db.get('hasil_ujian') || []) as any[];
    return Array.isArray(raw) ? raw.filter((r) => !r?.isSimulation && !r?.isTugas && !r?.isPenugasan) : [];
  }, [ujianList, docMode]);

  const liveMonitor = useMemo(() => {
    const raw = (db.get('cbt_live_monitoring') || []) as any[];
    return Array.isArray(raw) ? raw : [];
  }, [ujianList, docMode]);

  const getStudentAttendanceStatus = (student: any): string => {
    const cleanNisn = String(student.nisn || '').replace(/^'+/, '').trim();
    const sId = String(student.id || '').trim();
    const targetExamId = selectedSessionId ? selectedSessionId.toLowerCase() : '';

    const hasResult = examResults.some((r) => {
      const rEx = String(r.UjianID || r.idUjian || r.ujianId || r.examId || '').trim().toLowerCase();
      if (targetExamId && rEx !== targetExamId) return false;
      const rNisn = String(r.nisn || r.NISN || '').replace(/^'+/, '').trim();
      const rSid = String(r.studentId || r.siswaId || '').trim();
      return (cleanNisn && rNisn === cleanNisn) || (sId && rSid === sId);
    });
    if (hasResult) return 'Hadir (Selesai)';

    const live = liveMonitor.find((p) => {
      const pEx = String(p.examId || '').trim().toLowerCase();
      if (targetExamId && pEx !== targetExamId) return false;
      return (cleanNisn && String(p.nisn || '').trim() === cleanNisn) || (sId && String(p.studentId || '').trim() === sId);
    });
    if (live) return live.status === 'Selesai' ? 'Hadir (Selesai)' : 'Hadir (Online)';
    return '-';
  };

  const resetAllFilters = () => {
    setFilterKelas('');
    setFilterMapel('');
    setSelectedSessionId('');
    setSearchTerm('');
  };

  const hasActiveFilter = Boolean(filterKelas || filterMapel || selectedSessionId || searchTerm);

  return (
    <div className="space-y-4">
      {/* Document Mode Sub-Tabs */}
      <div className="bg-white p-2 rounded-2xl border border-slate-200 flex flex-wrap items-center gap-1.5 no-print">
        {[
          { id: 'kartu-ujian', label: 'Kartu Peserta Ujian', icon: CreditCard },
          { id: 'berita-acara', label: 'Berita Acara Ujian', icon: FileText },
          { id: 'daftar-hadir', label: 'Daftar Hadir Peserta', icon: ClipboardCheck },
          { id: 'lembar-jawaban', label: 'Lembar Jawaban Siswa', icon: Users },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setDocMode(item.id as DokumenCbtMode)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
                docMode === item.id
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon size={14} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Shared Filter Bar (for Kartu Ujian, Berita Acara, Daftar Hadir; Lembar Jawaban has its own built-in filter bar) */}
      {docMode !== 'lembar-jawaban' && (
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 mr-1">
              <Filter size={14} className="text-blue-600" />
              <span>Filter:</span>
            </div>

            <select
              value={filterKelas}
              onChange={(e) => {
                setFilterKelas(e.target.value);
                setSelectedSessionId('');
              }}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="">Semua Kelas</option>
              {availableClasses.map((c) => (
                <option key={c} value={c}>
                  {formatClassLabel(c, true)}
                </option>
              ))}
            </select>

            <select
              value={filterMapel}
              onChange={(e) => {
                setFilterMapel(e.target.value);
                setSelectedSessionId('');
              }}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-w-[200px]"
            >
              <option value="">Semua Mata Pelajaran</option>
              {availableMapel.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 max-w-xs"
            >
              <option value="">Semua Sesi Ujian (Tanpa Filter)</option>
              {ujianList
                .filter((u: any) => {
                  const uK = String(u.kelas || u.Kelas || '');
                  const uM = String(u.mapel || u.Mapel || '');
                  const okK = !filterKelas || !uK || uK.toLowerCase().includes('semua') || matchClass(uK, filterKelas);
                  const okM = !filterMapel || uM.toLowerCase() === filterMapel.toLowerCase();
                  return okK && okM;
                })
                .map((u: any, idx: number) => {
                  const uId = String(u.id || u.UjianID || `UJN-${idx + 1}`);
                  return (
                    <option key={`${uId}-${idx}`} value={uId}>
                      {uId} - {u.mapel || u.Mapel} ({u.kelas || u.Kelas})
                    </option>
                  );
                })}
            </select>

            {(docMode === 'kartu-ujian' || docMode === 'daftar-hadir') && (
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama atau NISN..."
                  className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-semibold transition cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-2 rounded-xl tabular-nums">
            {docMode === 'berita-acara'
              ? `${filteredUjianList.length} Sesi Ujian`
              : `${filteredStudents.length} Peserta Aktif`}
          </div>
        </div>
      )}

      {/* 1. KARTU PESERTA UJIAN */}
      {docMode === 'kartu-ujian' && (
        <div
          id="printable-area"
          className="printable-container bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5 print:border-none print:shadow-none print:p-0"
        >
          <div className="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-slate-100 no-print">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Cetak Kartu Peserta Ujian CBT</h2>
              <p className="text-xs text-slate-500">
                Menampilkan seluruh {filteredStudents.length} peserta aktif sesuai filter (siap cetak A4/F4).
              </p>
            </div>
            <button
              type="button"
              onClick={triggerPrint}
              disabled={filteredStudents.length === 0}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 no-print"
            >
              <Printer size={14} />
              <span>Cetak Semua Kartu ({filteredStudents.length})</span>
            </button>
          </div>

          {filteredStudents.length === 0 ? (
            <p className="text-xs text-slate-400 p-8 text-center">
              Tidak ada peserta didik aktif yang sesuai filter kelas/mata pelajaran.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 print:grid-cols-2 print:gap-3">
              {filteredStudents.map((s, idx) => {
                const sClass = String(s.class || s.kelas || '-');
                const cleanNisn = String(s.nisn || '-').replace(/^'+/, '');
                const noPeserta = `CBT-${String(settings.tahunPelajaran || '2627').replace(/\D/g, '').slice(0, 4)}-${String(idx + 1).padStart(4, '0')}`;
                const sessionInfo = selectedExamObj ? resolveSessionMeta(selectedExamObj, bankMap) : null;

                return (
                  <div
                    key={s.id || idx}
                    className="p-4 rounded-xl border-2 border-slate-300 bg-white space-y-2.5 text-xs break-inside-avoid print:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-2 border-b-2 border-slate-800 pb-2">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          {settings.schoolName || 'ROMBEL TAMBORA'}
                        </p>
                        <p className="font-black text-blue-800 text-xs uppercase">KARTU PESERTA UJIAN CBT</p>
                        <p className="text-[10px] text-slate-500">TA {settings.tahunPelajaran || '2026/2027'}</p>
                      </div>
                      <span className="font-mono font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 tabular-nums">
                        #{idx + 1}
                      </span>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">No. Peserta</span>
                        <span className="font-mono font-bold text-slate-900">{noPeserta}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Nama Lengkap</span>
                        <span className="font-bold text-slate-900 text-right">{s.name || s.nama}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">NISN / Login</span>
                        <span className="font-mono font-semibold text-slate-800 tabular-nums">{cleanNisn}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Kelas / Rombel</span>
                        <span className="font-semibold text-slate-800">{formatClassLabel(sClass, true)}</span>
                      </div>
                      {sessionInfo && (
                        <>
                          <div className="flex justify-between gap-2 pt-1 border-t border-dashed border-slate-200">
                            <span className="text-slate-500">Mata Pelajaran</span>
                            <span className="font-bold text-blue-800 text-right">{sessionInfo.mapel}</span>
                          </div>
                          <div className="flex justify-between gap-2">
                            <span className="text-slate-500">Jadwal / Token</span>
                            <span className="font-mono font-bold text-slate-800">
                              {sessionInfo.tanggal} ({sessionInfo.token})
                            </span>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex items-end justify-between text-[10px] text-slate-500">
                      <span>Simpan kartu ini selama asesmen.</span>
                      <div className="text-right">
                        <p>Kepala Sekolah</p>
                        <p className="font-bold text-slate-800 mt-4 underline">
                          {settings.headmasterName || 'Kepala Sekolah'}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. BERITA ACARA PELAKSANAAN UJIAN */}
      {docMode === 'berita-acara' && (
        <div
          id="printable-area"
          className="printable-container bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6 print:border-none print:shadow-none print:p-0"
        >
          <div className="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-slate-100 no-print">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Berita Acara Pelaksanaan Ujian</h2>
              <p className="text-xs text-slate-500">
                Dokumen resmi berita acara per sesi ujian ({filteredUjianList.length} sesi ditampilkan).
              </p>
            </div>
            <button
              type="button"
              onClick={triggerPrint}
              disabled={filteredUjianList.length === 0}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 no-print"
            >
              <Printer size={14} />
              <span>Cetak Berita Acara</span>
            </button>
          </div>

          {filteredUjianList.length === 0 ? (
            <p className="text-xs text-slate-400 p-8 text-center">
              Belum ada sesi ujian yang sesuai dengan filter.
            </p>
          ) : (
            <div className="space-y-6">
              {filteredUjianList.map((u, idx) => {
                const meta = resolveSessionMeta(u, bankMap);
                const registeredForClass = activeStudents.filter((s) => {
                  const sCls = String(s.class || s.kelas || '').trim();
                  return !meta.kelas || meta.kelas === '-' || meta.kelas.toLowerCase().includes('semua') || matchClass(sCls, meta.kelas);
                });
                const finishedForSession = examResults.filter((r) => {
                  const rEx = String(r.UjianID || r.idUjian || r.ujianId || r.examId || '').trim().toLowerCase();
                  return rEx === meta.id.toLowerCase();
                });
                const onlineForSession = liveMonitor.filter((p) => {
                  const pEx = String(p.examId || '').trim().toLowerCase();
                  return pEx === meta.id.toLowerCase();
                });

                const hadirCount = new Set([
                  ...finishedForSession.map((r) => String(r.nisn || r.NISN || r.studentId || r.NamaSiswa || '').trim()),
                  ...onlineForSession.map((p) => String(p.nisn || p.studentId || p.name || '').trim()),
                ].filter(Boolean)).size;
                const totalTerdaftar = registeredForClass.length || Number(u.peserta || u.Peserta || 0);
                const tidakHadirCount = Math.max(0, totalTerdaftar - hadirCount);

                return (
                  <div
                    key={meta.id + idx}
                    className={`p-6 rounded-2xl border border-slate-300 bg-white space-y-5 text-xs text-slate-900 break-inside-avoid print:border-none print:p-2 ${
                      idx < filteredUjianList.length - 1 ? 'print:page-break-after' : ''
                    }`}
                  >
                    <div className="text-center pb-3 border-b-2 border-slate-900 space-y-0.5">
                      <p className="text-xs font-bold uppercase tracking-widest text-slate-700">
                        {settings.schoolName || 'ROMBEL TAMBORA'}
                      </p>
                      <h3 className="text-sm sm:text-base font-extrabold uppercase">
                        BERITA ACARA PELAKSANAAN UJIAN CBT
                      </h3>
                      <p className="text-[11px] text-slate-600">
                        Tahun Pelajaran {settings.tahunPelajaran || '2026/2027'} &bull; Kode Sesi: <span className="font-mono font-bold">{meta.id}</span>
                      </p>
                    </div>

                    <p className="leading-relaxed">
                      Pada tanggal <strong>{meta.tanggal}</strong> pukul <strong>{meta.jamMulai} - {meta.jamSelesai} WIB</strong>, telah diselenggarakan Asesmen Berbasis Komputer (CBT) dengan rincian sebagai berikut:
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 bg-slate-50 p-4 rounded-xl border border-slate-200 print:bg-white">
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Nama Ujian</span>
                        <span className="font-bold text-right">{meta.namaUjian}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Mata Pelajaran</span>
                        <span className="font-bold text-right">{meta.mapel}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Kelas / Rombel</span>
                        <span className="font-bold">{formatClassLabel(meta.kelas, true)}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Durasi &amp; Jumlah Soal</span>
                        <span className="font-bold">{meta.durasiLabel} &bull; {meta.soalLabel}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Token Sesi</span>
                        <span className="font-mono font-bold">{meta.token}</span>
                      </div>
                      <div className="flex justify-between border-b border-slate-200/70 pb-1">
                        <span className="text-slate-500">Status Sesi</span>
                        <span className="font-bold uppercase">{meta.status}</span>
                      </div>
                      <div className="flex justify-between pt-1">
                        <span className="text-slate-500">Peserta Terdaftar</span>
                        <span className="font-bold tabular-nums">{totalTerdaftar} Peserta</span>
                      </div>
                      <div className="flex justify-between pt-1">
                        <span className="text-slate-500">Hadir / Tidak Hadir</span>
                        <span className="font-bold tabular-nums">{hadirCount} Hadir / {tidakHadirCount} Belum Hadir</span>
                      </div>
                    </div>

                    <div className="border border-slate-300 rounded-xl p-3 space-y-1">
                      <p className="font-bold text-[11px] uppercase text-slate-600">Catatan Pelaksanaan Ujian:</p>
                      <p className="text-slate-600 italic">
                        Pelaksanaan ujian berjalan dengan tertib dan lancar sesuai tata tertib pengawasan CBT.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-6 pt-4 text-xs">
                      <div className="space-y-12">
                        <p>Proktor / Pengawas Ruang</p>
                        <div>
                          <p className="font-bold underline">{meta.proktor}</p>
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
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. DAFTAR HADIR PESERTA UJIAN */}
      {docMode === 'daftar-hadir' && (
        <div
          id="printable-area"
          className="printable-container bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5 print:border-none print:shadow-none print:p-0"
        >
          <div className="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-slate-100 no-print">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Daftar Hadir Peserta Ujian</h2>
              <p className="text-xs text-slate-500">
                Presensi peserta aktif ({filteredStudents.length} peserta) tersinkron dengan status CBT.
              </p>
            </div>
            <button
              type="button"
              onClick={triggerPrint}
              disabled={filteredStudents.length === 0}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 no-print"
            >
              <Printer size={14} />
              <span>Cetak Daftar Hadir</span>
            </button>
          </div>

          {/* Printable Header */}
          <div className="text-center pb-3 border-b-2 border-slate-900 space-y-0.5">
            <p className="text-xs font-bold uppercase tracking-widest text-slate-700">
              {settings.schoolName || 'ROMBEL TAMBORA'}
            </p>
            <h3 className="text-base font-extrabold uppercase text-slate-900">DAFTAR HADIR PESERTA UJIAN CBT</h3>
            <p className="text-[11px] text-slate-600">
              TA {settings.tahunPelajaran || '2026/2027'}
              {filterKelas ? ` · ${formatClassLabel(filterKelas, true)}` : ' · Semua Kelas'}
              {filterMapel ? ` · ${filterMapel}` : ' · Semua Mata Pelajaran'}
              {selectedExamObj ? ` · Sesi ${selectedExamObj.id || selectedExamObj.UjianID} (${selectedExamObj.tanggal || ''})` : ''}
            </p>
          </div>

          {filteredStudents.length === 0 ? (
            <p className="text-xs text-slate-400 p-8 text-center">
              Tidak ada peserta aktif yang sesuai filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse border border-slate-300">
                <thead className="bg-slate-50 text-slate-700 font-bold uppercase text-[10px]">
                  <tr>
                    <th className="p-2.5 border border-slate-300 text-center w-10">No</th>
                    <th className="p-2.5 border border-slate-300">No. PDKT / NISN</th>
                    <th className="p-2.5 border border-slate-300">Nama Peserta</th>
                    <th className="p-2.5 border border-slate-300">Kelas</th>
                    <th className="p-2.5 border border-slate-300 text-center">Status CBT</th>
                    <th className="p-2.5 border border-slate-300 text-center w-44">Tanda Tangan</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.map((s, idx) => {
                    const attendanceStatus = getStudentAttendanceStatus(s);
                    const cleanNisn = String(s.nisn || s.nopdkt || '-').replace(/^'+/, '');
                    return (
                      <tr key={s.id || idx} className="hover:bg-slate-50/70">
                        <td className="p-2.5 border border-slate-300 text-center tabular-nums">{idx + 1}</td>
                        <td className="p-2.5 border border-slate-300 font-mono tabular-nums">{cleanNisn}</td>
                        <td className="p-2.5 border border-slate-300 font-semibold text-slate-900">{s.name || s.nama}</td>
                        <td className="p-2.5 border border-slate-300">{formatClassLabel(s.class || s.kelas || '-', true)}</td>
                        <td className="p-2.5 border border-slate-300 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              attendanceStatus.includes('Selesai')
                                ? 'bg-emerald-50 text-emerald-700'
                                : attendanceStatus.includes('Online')
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'text-slate-400'
                            }`}
                          >
                            {attendanceStatus}
                          </span>
                        </td>
                        <td className="p-2.5 border border-slate-300 text-[11px] text-slate-500 font-mono">
                          {idx % 2 === 0 ? `${idx + 1}. ....................` : `\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0${idx + 1}. ....................`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Print Signature Footer */}
          <div className="grid grid-cols-2 gap-6 pt-4 text-xs text-slate-900">
            <div className="space-y-12">
              <p>Pengawas Ruang / Proktor</p>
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
      )}

      {/* 4. LEMBAR JAWABAN SISWA */}
      {docMode === 'lembar-jawaban' && <HasilUjianTab />}
    </div>
  );
}
