import React, { useEffect, useMemo, useState } from 'react';
import { Cake, Search, Calendar, X, GraduationCap, Users } from 'lucide-react';
import { useStore } from '../../store';
import { db } from '../../data/db';
import { syncCoreSpreadsheetData } from '../../utils/coreDataSync';

interface ParsedBirthday {
  id: string;
  role: 'Siswa' | 'Guru';
  name: string;
  subLabel: string;
  day: number;
  month: number;
  year: number | null;
  ageThisYear: number | null;
  ageUpcoming: number | null;
  daysUntil: number;
  isToday: boolean;
  fotoUrl?: string;
  rawDate: string;
}

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const ID_MONTH_MAP: Record<string, number> = {
  januari: 0, jan: 0,
  februari: 1, feb: 1, pebruari: 1,
  maret: 2, mar: 2,
  april: 3, apr: 3,
  mei: 4, may: 4,
  juni: 5, jun: 5,
  juli: 6, jul: 6,
  agustus: 7, agt: 7, agus: 7, aug: 7,
  september: 8, sep: 8, sept: 8,
  oktober: 9, okt: 9, oct: 9,
  november: 10, nov: 10, nopember: 10,
  desember: 11, des: 11, dec: 11
};

function extractBirthdateRaw(record: any): any {
  if (!record || typeof record !== 'object') return '';
  const candidates = [
    record.dob,
    record.TanggalLahir,
    record.tanggalLahir,
    record.tglLahir,
    record['Tanggal Lahir'],
    record.TglLahir,
    record['Tgl Lahir'],
    record['Tgl. Lahir'],
    record.birthDate,
    record.tgl_lahir,
    record.tanggal_lahir,
    record.TANGGAL_LAHIR,
    record['TANGGAL LAHIR'],
    record.DOB
  ];
  for (const val of candidates) {
    if (val !== null && val !== undefined && String(val).trim() !== '' && String(val).trim() !== '-') {
      return val;
    }
  }
  const ttl = record.TTL || record.ttl || record.TempatTanggalLahir || record['Tempat, Tanggal Lahir'];
  if (ttl && typeof ttl === 'string' && ttl.trim() && ttl.trim() !== '-') {
    const commaIdx = ttl.indexOf(',');
    return commaIdx >= 0 ? ttl.slice(commaIdx + 1).trim() : ttl.trim();
  }
  return '';
}

function parseBirthdate(raw: any): { day: number; month: number; year: number | null } | null {
  if (raw === null || raw === undefined) return null;

  // Handle Excel serial date numbers (e.g. 40495)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000 && raw < 90000) {
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!isNaN(d.getTime())) {
      return { day: d.getUTCDate(), month: d.getUTCMonth(), year: d.getUTCFullYear() };
    }
  }

  const s = String(raw).trim();
  if (!s || s === '-' || s.toLowerCase() === 'undefined' || s.toLowerCase() === 'null') return null;

  if (/^\d{4,5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 1000 && serial < 90000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      if (!isNaN(d.getTime())) {
        return { day: d.getUTCDate(), month: d.getUTCMonth(), year: d.getUTCFullYear() };
      }
    }
  }

  // Google Sheets GViz Date(YYYY, M, D) where M is 0-indexed
  const gvizMatch = s.match(/^Date\((\d{4}),\s*(\d{1,2}),\s*(\d{1,2})\)/i);
  if (gvizMatch) {
    const year = Number(gvizMatch[1]);
    const month = Number(gvizMatch[2]);
    const day = Number(gvizMatch[3]);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return { day, month, year: year > 1900 ? year : null };
    }
  }

  // ISO Timestamp with timezone (e.g. "2010-08-16T17:00:00.000Z" from Apps Script WIB -> UTC)
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && (s.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(s))) {
    const parsed = new Date(s);
    if (!isNaN(parsed.getTime())) {
      // Shift to Asia/Jakarta (+7h) so UTC midnight shift from Google Sheets does not move day backward
      const wibMs = parsed.getTime() + (7 * 60 * 60 * 1000);
      const wib = new Date(wibMs);
      return {
        day: wib.getUTCDate(),
        month: wib.getUTCMonth(),
        year: wib.getUTCFullYear() > 1900 ? wib.getUTCFullYear() : null
      };
    }
  }

  // Plain YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return { day, month, year: year > 1900 ? year : null };
    }
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (or MM/DD/YYYY when middle > 12)
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    const p1 = Number(dmyMatch[1]);
    const p2 = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += year >= 30 ? 1900 : 2000;

    let day = p1;
    let month = p2 - 1;
    if (p2 > 12 && p1 <= 12) {
      month = p1 - 1;
      day = p2;
    }
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return { day, month, year: year > 1900 ? year : null };
    }
  }

  // Text month e.g. "17 Agustus 2010", "03-Mar-2009", "Jakarta, 17 Agustus 2010"
  const textMatch = s.match(/(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]*(\d{2,4})?/);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const mKey = textMatch[2].toLowerCase();
    let year = textMatch[3] ? Number(textMatch[3]) : null;
    if (year !== null && year < 100) year += year >= 30 ? 1900 : 2000;
    if (mKey in ID_MONTH_MAP && day >= 1 && day <= 31) {
      return { day, month: ID_MONTH_MAP[mKey], year };
    }
  }

  // Fallback native Date parse
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return {
      day: parsed.getDate(),
      month: parsed.getMonth(),
      year: parsed.getFullYear() > 1900 ? parsed.getFullYear() : null
    };
  }

  return null;
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function computeNextBirthdayInfo(
  day: number,
  month: number,
  birthYear: number | null,
  currentYear: number,
  currentMonth: number,
  currentDay: number
): { daysUntil: number; targetYear: number; ageUpcoming: number | null } {
  const today = new Date(currentYear, currentMonth, currentDay);
  const safeDayThisYear = month === 1 && day === 29 && !isLeapYear(currentYear) ? 28 : day;
  let target = new Date(currentYear, month, safeDayThisYear);
  let targetYear = currentYear;

  if (target.getTime() < today.getTime()) {
    targetYear = currentYear + 1;
    const safeDayNextYear = month === 1 && day === 29 && !isLeapYear(targetYear) ? 28 : day;
    target = new Date(targetYear, month, safeDayNextYear);
  }

  const daysUntil = Math.round((target.getTime() - today.getTime()) / 86400000);
  const ageUpcoming = birthYear ? targetYear - birthYear : null;
  return { daysUntil, targetYear, ageUpcoming };
}

function isStudentActive(s: any): boolean {
  if (!s) return false;
  const statusUpper = String(s.status || s.Status || '').toUpperCase().trim();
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
}

function isTeacherActive(t: any): boolean {
  if (!t) return false;
  const statusUpper = String(t.status || t.Status || '').toUpperCase().trim();
  if (
    statusUpper.includes('TIDAK') ||
    statusUpper.includes('NON') ||
    statusUpper.includes('KELUAR') ||
    statusUpper.includes('PENSIUN')
  ) {
    return false;
  }
  return true;
}

export default function BirthdayNotificationCard() {
  const { students, teachers } = useStore();
  const now = new Date();
  const realCurrentMonth = now.getMonth();
  const realCurrentDay = now.getDate();
  const currentYear = now.getFullYear();

  const [viewMode, setViewMode] = useState<'month' | 'all'>('month');
  const [selectedMonth, setSelectedMonth] = useState<number>(realCurrentMonth);
  const [roleFilter, setRoleFilter] = useState<'semua' | 'siswa' | 'guru' | 'hari-ini'>('semua');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dbVersion, setDbVersion] = useState(0);
  const [selectedItemForModal, setSelectedItemForModal] = useState<ParsedBirthday | null>(null);

  useEffect(() => {
    let isMounted = true;
    let updateTimer: ReturnType<typeof setTimeout> | null = null;
    const handleUpdate = () => {
      if (updateTimer) clearTimeout(updateTimer);
      updateTimer = setTimeout(() => {
        if (isMounted) setDbVersion(v => v + 1);
      }, 0);
    };
    window.addEventListener('erp-db-updated', handleUpdate);
    window.addEventListener('erp-db-synced', handleUpdate);

    const hasStudents = (students && students.length > 0) || (db.get('siswa') && db.get('siswa').length > 0);
    const hasTeachers = (teachers && teachers.length > 0) || (db.get('guru') && db.get('guru').length > 0);
    if (!hasStudents || !hasTeachers) {
      syncCoreSpreadsheetData().catch(() => {});
    }

    return () => {
      isMounted = false;
      if (updateTimer) clearTimeout(updateTimer);
      window.removeEventListener('erp-db-updated', handleUpdate);
      window.removeEventListener('erp-db-synced', handleUpdate);
    };
  }, []);

  const { allParsedBirthdays, stats } = useMemo(() => {
    const list: ParsedBirthday[] = [];

    // 1. SISWA AKTIF (100% dari Google Spreadsheet / Store)
    const studentMap = new Map<string, any>();
    [...(students || []), ...(db.get<any>('siswa') || []), ...(db.get<any>('SISWA') || [])].forEach(s => {
      if (!s || !isStudentActive(s)) return;
      const key = String(s.id || s.nisn || s.nopdkt || s.nis || s.name || s.nama || '').trim().toLowerCase();
      if (!key) return;
      const existing = studentMap.get(key);
      if (!existing) {
        studentMap.set(key, s);
      } else if (!extractBirthdateRaw(existing) && extractBirthdateRaw(s)) {
        studentMap.set(key, { ...existing, ...s });
      }
    });

    let activeStudentsWithDate = 0;
    let activeStudentsMissingDate = 0;
    let sIdx = 0;
    studentMap.forEach(s => {
      sIdx++;
      const name = String(s.name || s.nama || s.NamaLengkap || '').trim();
      if (!name || name === '-') return;
      const rawDate = extractBirthdateRaw(s);
      const parsed = parseBirthdate(rawDate);
      if (!parsed) {
        activeStudentsMissingDate++;
        return;
      }
      activeStudentsWithDate++;
      const kelas = String(s.class || s.kelas || s.KelasSaatIni || s.KelasSaatini || '').trim();
      const { daysUntil, ageUpcoming } = computeNextBirthdayInfo(
        parsed.day,
        parsed.month,
        parsed.year,
        currentYear,
        realCurrentMonth,
        realCurrentDay
      );
      list.push({
        id: `siswa-${sIdx}-${s.id || s.nopdkt || s.nisn || 'row'}`,
        role: 'Siswa',
        name,
        subLabel: kelas ? `Kelas ${kelas.replace(/^kelas\s*/i, '')}` : 'Siswa Aktif',
        day: parsed.day,
        month: parsed.month,
        year: parsed.year,
        ageThisYear: parsed.year ? currentYear - parsed.year : null,
        ageUpcoming,
        daysUntil,
        isToday: daysUntil === 0,
        fotoUrl: s.fotoUrl || s.pasFoto || s.PasFoto || s.Foto || s.foto || '',
        rawDate: String(rawDate || '')
      });
    });

    // 2. GURU AKTIF (100% dari Google Spreadsheet / Store)
    const teacherMap = new Map<string, any>();
    [...(teachers || []), ...(db.get<any>('guru') || []), ...(db.get<any>('GURU') || [])].forEach(t => {
      if (!t || !isTeacherActive(t)) return;
      const key = String(t.id || t.nip || t.nik || t.name || t.Nama || '').trim().toLowerCase();
      if (!key) return;
      const existing = teacherMap.get(key);
      if (!existing) {
        teacherMap.set(key, t);
      } else if (!extractBirthdateRaw(existing) && extractBirthdateRaw(t)) {
        teacherMap.set(key, { ...existing, ...t });
      }
    });

    let activeTeachersWithDate = 0;
    let activeTeachersMissingDate = 0;
    let tIdx = 0;
    teacherMap.forEach(t => {
      tIdx++;
      const name = String(t.name || t.Nama || t.NamaLengkap || '').trim();
      if (!name || name === '-') return;
      const rawDate = extractBirthdateRaw(t);
      const parsed = parseBirthdate(rawDate);
      if (!parsed) {
        activeTeachersMissingDate++;
        return;
      }
      activeTeachersWithDate++;
      const { daysUntil, ageUpcoming } = computeNextBirthdayInfo(
        parsed.day,
        parsed.month,
        parsed.year,
        currentYear,
        realCurrentMonth,
        realCurrentDay
      );
      list.push({
        id: `guru-${tIdx}-${t.id || t.nip || 'row'}`,
        role: 'Guru',
        name,
        subLabel: t.jabatan || t.Jabatan || 'Pendidik & Staf',
        day: parsed.day,
        month: parsed.month,
        year: parsed.year,
        ageThisYear: parsed.year ? currentYear - parsed.year : null,
        ageUpcoming,
        daysUntil,
        isToday: daysUntil === 0,
        fotoUrl: t.fotoUrl || t.Foto || t.foto || '',
        rawDate: String(rawDate || '')
      });
    });

    const sorted = list.sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name, 'id'));
    return {
      allParsedBirthdays: sorted,
      stats: {
        totalActiveStudents: studentMap.size,
        activeStudentsWithDate,
        activeStudentsMissingDate,
        totalActiveTeachers: teacherMap.size,
        activeTeachersWithDate,
        activeTeachersMissingDate
      }
    };
  }, [students, teachers, dbVersion, currentYear, realCurrentDay, realCurrentMonth]);

  const monthCounts = useMemo(() => {
    const counts = Array(12).fill(0) as number[];
    allParsedBirthdays.forEach(b => {
      if (b.month >= 0 && b.month < 12) counts[b.month]++;
    });
    return counts;
  }, [allParsedBirthdays]);

  const todayBirthdays = useMemo(() => allParsedBirthdays.filter(b => b.isToday), [allParsedBirthdays]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = allParsedBirthdays.filter(item => {
      if (roleFilter === 'hari-ini') {
        if (!item.isToday) return false;
      } else {
        if (viewMode === 'month' && item.month !== selectedMonth) return false;
        if (roleFilter === 'siswa' && item.role !== 'Siswa') return false;
        if (roleFilter === 'guru' && item.role !== 'Guru') return false;
      }
      if (q && !item.name.toLowerCase().includes(q) && !item.subLabel.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    return [...base].sort((a, b) => a.month - b.month || a.day - b.day || a.name.localeCompare(b.name, 'id'));
  }, [allParsedBirthdays, roleFilter, viewMode, selectedMonth, searchQuery]);

  const periodBadgeLabel = useMemo(() => {
    if (roleFilter === 'hari-ini') return `${todayBirthdays.length} Hari Ini`;
    if (viewMode === 'month') return `${monthCounts[selectedMonth]} di Bulan ${MONTH_NAMES[selectedMonth]}`;
    return `Total ${allParsedBirthdays.length} Terekap (Jan–Des)`;
  }, [roleFilter, todayBirthdays.length, viewMode, monthCounts, selectedMonth, allParsedBirthdays.length]);

  return (
    <div className="bg-white/95 p-5 sm:p-6 rounded-3xl border border-slate-200/90 shadow-xs space-y-4">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
            <Cake className="text-rose-500" size={22} />
Ulang Tahun
          </h2>
          
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {todayBirthdays.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1 rounded-lg tabular-nums">
              {todayBirthdays.length} Berulang Tahun Hari Ini
            </span>
          )}
          <span className="text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-3 py-1 rounded-lg tabular-nums">
            {periodBadgeLabel}
          </span>
        </div>
      </div>

      {/* Ringkasan Keterisian Data Sumber */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/70 text-[11px] text-slate-600 tabular-nums">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Siswa Aktif: <strong className="text-slate-900">{stats.activeStudentsWithDate}/{stats.totalActiveStudents}</strong> punya tgl lahir
          </span>
          <span>
            Guru Aktif: <strong className="text-slate-900">{stats.activeTeachersWithDate}/{stats.totalActiveTeachers}</strong> punya tgl lahir
          </span>
        </div>
        {(stats.activeStudentsMissingDate > 0 || stats.activeTeachersMissingDate > 0) && (
          <span className="text-amber-700 font-semibold">
            {stats.activeStudentsMissingDate + stats.activeTeachersMissingDate} data belum ada TanggalLahir
          </span>
        )}
      </div>

      {/* Kalender 12 Bulan */}
      {allParsedBirthdays.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (roleFilter === 'hari-ini') setRoleFilter('semua');
              setViewMode('all');
            }}
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer text-center tabular-nums ${
              viewMode === 'all' && roleFilter !== 'hari-ini'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            Semua Jan–Des ({allParsedBirthdays.length})
          </button>
          {MONTH_NAMES.map((m, idx) => {
            const cnt = monthCounts[idx];
            const isSelected = viewMode === 'month' && selectedMonth === idx && roleFilter !== 'hari-ini';
            return (
              <button
                key={m}
                type="button"
                onClick={() => {
                  if (roleFilter === 'hari-ini') setRoleFilter('semua');
                  setSelectedMonth(idx);
                  setViewMode('month');
                }}
                className={`px-2 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer text-center tabular-nums ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : cnt > 0
                      ? 'bg-emerald-50/70 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-white text-slate-400 border-slate-200/70 hover:bg-slate-50'
                }`}
              >
                {m.slice(0, 3)} ({cnt})
              </button>
            );
          })}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['semua', 'hari-ini', 'siswa', 'guru'] as const).map(f => (
            <button
              key={f}
              type="button"
              onClick={() => setRoleFilter(f)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer tabular-nums ${
                roleFilter === f
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f === 'semua' ? 'Semua' : f === 'hari-ini' ? `Hari Ini (${todayBirthdays.length})` : f === 'siswa' ? 'Siswa Aktif' : 'Guru'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-52">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau kelas..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
          </div>
          {roleFilter !== 'hari-ini' && (
            <select
              value={viewMode === 'all' ? 'all' : String(selectedMonth)}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'all') {
                  setViewMode('all');
                } else {
                  setSelectedMonth(Number(v));
                  setViewMode('month');
                }
              }}
              className="px-3 py-1.5 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none"
            >
              <option value="all">Semua Bulan ({allParsedBirthdays.length})</option>
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx}>{m} ({monthCounts[idx]})</option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Content */}
      {allParsedBirthdays.length === 0 ? (
        <div className="p-6 text-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
          <Calendar size={24} className="mx-auto text-slate-300 mb-2" />
          <p className="text-xs font-bold text-slate-600">
            {stats.totalActiveStudents === 0 && stats.totalActiveTeachers === 0
              ? 'Belum Ada Data di Sheet SISWA & GURU'
              : 'Belum Ada Tanggal Lahir yang Terbaca di Sheet SISWA / GURU'}
          </p>
          <p className="text-[11px] text-slate-400 mt-1 max-w-md mx-auto">
            {stats.totalActiveStudents === 0 && stats.totalActiveTeachers === 0
              ? 'Sheet SISWA dan GURU pada Google Spreadsheet saat ini masih kosong (0 data). Widget ulang tahun akan terisi otomatis setelah data siswa atau guru beserta TanggalLahir masuk.'
              : 'Pastikan kolom TanggalLahir pada Sheet SISWA atau GURU sudah terisi dengan format tanggal yang valid (contoh: 2010-08-17 atau 17/08/2010), lalu klik Sinkronkan Sekarang.'}
          </p>
        </div>
      ) : filteredList.length === 0 ? (
        <div className="p-5 text-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
          Tidak ada siswa aktif atau guru yang berulang tahun sesuai filter saat ini.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
          {filteredList.map((item, idx) => {
            const countdownLabel =
              item.daysUntil === 0
                ? 'Hari Ini'
                : item.daysUntil === 1
                  ? 'Besok'
                  : item.daysUntil <= 30
                    ? `H+${item.daysUntil} Hari`
                    : '';

            return (
              <button
                key={`bday-${item.id}-${idx}`}
                type="button"
                onClick={() => setSelectedItemForModal(item)}
                className={`text-left p-3.5 rounded-2xl border transition flex items-center gap-3 cursor-pointer ${
                  item.isToday
                    ? 'bg-rose-50/90 border-rose-200 hover:bg-rose-100/70'
                    : 'bg-slate-50/70 border-slate-200 hover:bg-white hover:shadow-xs'
                }`}
              >
                {item.fotoUrl ? (
                  <img
                    src={item.fotoUrl}
                    alt={item.name}
                    className="w-11 h-11 rounded-xl object-cover border border-white shadow-xs shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className={`w-11 h-11 rounded-xl flex items-center justify-center font-black text-sm shrink-0 ${
                    item.role === 'Guru' ? 'bg-blue-100 text-blue-700' : 'bg-indigo-100 text-indigo-700'
                  }`}>
                    {item.name.charAt(0).toUpperCase()}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-extrabold text-slate-900 truncate">{item.name}</span>
                    {countdownLabel && (
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 tabular-nums ${
                        item.daysUntil === 0
                          ? 'bg-rose-600 text-white'
                          : item.daysUntil <= 7
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-indigo-100 text-indigo-700'
                      }`}>
                        {countdownLabel}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-medium mt-0.5">
                    {item.role === 'Guru' ? <GraduationCap size={12} /> : <Users size={12} />}
                    <span className="truncate">{item.subLabel}</span>
                  </div>
                  <p className="text-[11px] font-bold text-indigo-700 mt-0.5 tabular-nums">
                    {item.day} {MONTH_NAMES[item.month]}
                    {item.ageUpcoming !== null && item.ageUpcoming > 0 ? ` • Ke-${item.ageUpcoming}` : ''}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Detail Modal */}
      {selectedItemForModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 max-w-sm w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-rose-600 flex items-center gap-1.5">
                <Cake size={16} /> Detail Ulang Tahun
              </span>
              <button
                type="button"
                onClick={() => setSelectedItemForModal(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex items-center gap-3.5">
              {selectedItemForModal.fotoUrl ? (
                <img
                  src={selectedItemForModal.fotoUrl}
                  alt={selectedItemForModal.name}
                  className="w-16 h-16 rounded-2xl object-cover border border-slate-200"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-black text-2xl">
                  {selectedItemForModal.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div>
                <h3 className="text-base font-black text-slate-900">{selectedItemForModal.name}</h3>
                <p className="text-xs font-semibold text-slate-500">
                  {selectedItemForModal.role} • {selectedItemForModal.subLabel}
                </p>
                <p className="text-xs font-bold text-rose-600 mt-1 tabular-nums">
                  {selectedItemForModal.day} {MONTH_NAMES[selectedItemForModal.month]} {selectedItemForModal.year || ''}
                  {selectedItemForModal.daysUntil <= 30 && (
                    <span className="ml-2 text-slate-600">
                      ({selectedItemForModal.daysUntil === 0 ? 'Hari Ini' : `${selectedItemForModal.daysUntil} hari lagi`})
                    </span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedItemForModal(null)}
              className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
