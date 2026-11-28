import React, { useMemo, useState } from 'react';
import { MapPin, Users, Search, ChevronDown, ChevronUp } from 'lucide-react';

interface RekapSiswaKelurahanProps {
  students: any[];
}

interface RwGroup {
  rw: string;
  total: number;
  male: number;
  female: number;
}

interface KelurahanGroup {
  kelurahan: string;
  kecamatan: string;
  total: number;
  male: number;
  female: number;
  rwList: RwGroup[];
  students: any[];
}

function normalizeText(val: any): string {
  const s = String(val || '').trim();
  if (!s || s === '-' || s.toLowerCase() === 'undefined' || s.toLowerCase() === 'null') return '';
  return s;
}

function toTitleCase(str: string): string {
  return str
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function normalizeRw(val: any): string {
  const raw = normalizeText(val).replace(/^rw\.?\s*/i, '').trim();
  if (!raw) return 'Belum Diisi';
  if (/^\d+$/.test(raw)) {
    return `RW ${raw.padStart(2, '0')}`;
  }
  return `RW ${raw.toUpperCase()}`;
}

export default function RekapSiswaKelurahan({ students }: RekapSiswaKelurahanProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedKelurahan, setExpandedKelurahan] = useState<string | null>(null);

  const kelurahanGroups = useMemo<KelurahanGroup[]>(() => {
    if (!Array.isArray(students) || students.length === 0) return [];

    const map = new Map<string, {
      kelurahan: string;
      kecamatanCount: Map<string, number>;
      total: number;
      male: number;
      female: number;
      rwMap: Map<string, RwGroup>;
      students: any[];
    }>();

    students.forEach((s) => {
      if (!s) return;
      const rawKel = normalizeText(s.kelurahan || s.Kelurahan || s.desa || s.Desa);
      const kelDisplay = rawKel ? toTitleCase(rawKel) : 'Belum Diisi';
      const kelKey = kelDisplay.toLowerCase();

      const rawKec = normalizeText(s.kecamatan || s.Kecamatan);
      const kecDisplay = rawKec ? toTitleCase(rawKec) : '';

      const rwLabel = normalizeRw(s.rw || s.RW);
      const gender = String(s.gender || s.JenisKelamin || '').trim().toUpperCase();
      const isMale = gender.startsWith('L');
      const isFemale = gender.startsWith('P');

      if (!map.has(kelKey)) {
        map.set(kelKey, {
          kelurahan: kelDisplay,
          kecamatanCount: new Map(),
          total: 0,
          male: 0,
          female: 0,
          rwMap: new Map(),
          students: []
        });
      }

      const entry = map.get(kelKey)!;
      entry.total += 1;
      if (isMale) entry.male += 1;
      else if (isFemale) entry.female += 1;
      if (kecDisplay) {
        entry.kecamatanCount.set(kecDisplay, (entry.kecamatanCount.get(kecDisplay) || 0) + 1);
      }
      entry.students.push(s);

      if (!entry.rwMap.has(rwLabel)) {
        entry.rwMap.set(rwLabel, { rw: rwLabel, total: 0, male: 0, female: 0 });
      }
      const rwEntry = entry.rwMap.get(rwLabel)!;
      rwEntry.total += 1;
      if (isMale) rwEntry.male += 1;
      else if (isFemale) rwEntry.female += 1;
    });

    const result: KelurahanGroup[] = [];
    map.forEach((entry) => {
      let topKec = '-';
      let maxCount = 0;
      entry.kecamatanCount.forEach((cnt, kec) => {
        if (cnt > maxCount) {
          maxCount = cnt;
          topKec = kec;
        }
      });

      const rwList = Array.from(entry.rwMap.values()).sort((a, b) => a.rw.localeCompare(b.rw, 'id'));
      result.push({
        kelurahan: entry.kelurahan,
        kecamatan: topKec,
        total: entry.total,
        male: entry.male,
        female: entry.female,
        rwList,
        students: entry.students
      });
    });

    return result.sort((a, b) => b.total - a.total || a.kelurahan.localeCompare(b.kelurahan, 'id'));
  }, [students]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return kelurahanGroups;
    return kelurahanGroups.filter(g =>
      g.kelurahan.toLowerCase().includes(q) ||
      g.kecamatan.toLowerCase().includes(q) ||
      g.rwList.some(r => r.rw.toLowerCase().includes(q))
    );
  }, [kelurahanGroups, searchQuery]);

  return (
    <div className="bg-white/90 backdrop-blur-xl p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
            <MapPin className="text-indigo-600" size={22} />
            Rekap Siswa per Kelurahan & RW
          </h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Sebaran domisili siswa aktif berdasarkan Sheet SISWA (Google Spreadsheet)
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {kelurahanGroups.length > 0 && (
            <div className="relative flex-1 sm:w-56">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kelurahan / RW..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </div>
          )}
          <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-full whitespace-nowrap">
            {kelurahanGroups.length} Kelurahan • {students.length} Siswa
          </span>
        </div>
      </div>

      {students.length === 0 ? (
        <div className="p-6 text-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
          <Users size={24} className="mx-auto text-slate-300 mb-2" />
          <p className="text-xs font-bold text-slate-500">Belum Ada Data Siswa Aktif</p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Rekap sebaran kelurahan & RW akan muncul otomatis ketika Sheet SISWA pada Google Spreadsheet terisi.
          </p>
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="p-6 text-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 text-xs text-slate-500">
          Kelurahan atau RW "{searchQuery}" tidak ditemukan.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredGroups.map((group, gIdx) => {
            const isExpanded = expandedKelurahan === group.kelurahan;
            const pct = students.length > 0 ? Math.round((group.total / students.length) * 100) : 0;
            return (
              <div
                key={`kel-${group.kelurahan}-${gIdx}`}
                className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-white hover:shadow-sm transition flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">{group.kelurahan}</h3>
                      <p className="text-[11px] text-slate-500 font-medium">
                        {group.kecamatan !== '-' ? `Kec. ${group.kecamatan}` : 'Kecamatan belum diisi'}
                      </p>
                    </div>
                    <span className="text-lg font-black font-mono text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-xl">
                      {group.total}
                    </span>
                  </div>

                  <div className="mt-2.5 w-full bg-slate-200/70 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-indigo-600 h-full rounded-full" style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold mt-1.5">
                    <span>{group.male} L / {group.female} P</span>
                    <span>{pct}% dari siswa aktif</span>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setExpandedKelurahan(isExpanded ? null : group.kelurahan)}
                    className="w-full flex items-center justify-between text-[11px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50/70 px-3 py-1.5 rounded-xl transition cursor-pointer"
                  >
                    <span>Rincian {group.rwList.length} RW</span>
                    {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>

                  {isExpanded && (
                    <div className="mt-2 flex flex-wrap gap-1.5 pt-2 border-t border-slate-200/70">
                      {group.rwList.map((rw, rwIdx) => (
                        <span
                          key={`rw-${group.kelurahan}-${rw.rw}-${rwIdx}`}
                          className="inline-flex items-center gap-1 text-[10px] font-bold bg-white border border-slate-200 text-slate-700 px-2 py-1 rounded-lg"
                        >
                          <span>{rw.rw}:</span>
                          <span className="text-indigo-700 font-mono">{rw.total}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
