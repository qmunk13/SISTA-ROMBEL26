import * as XLSX from 'xlsx';
import { Student } from '../types';
import { standardizeDate } from './utils';
import { MONTH_NAMES_ID } from './attendanceKbmEngine';
import {
  autoSyncEngine,
  normalizeAndMergeAbsensi,
  normalizeAttendanceStatus,
  standardizeDateString,
} from '../data/autoSyncEngine';
import { db } from '../data/db';

export type ParsedMatrixStatus = 'H' | 'S' | 'I' | 'A';

export interface ParsedAttendanceCell {
  studentId: string;
  studentName: string;
  ymd: string;
  status: ParsedMatrixStatus;
  note?: string;
}

export interface ParseAttendanceResult {
  format: 'matrix' | 'flat-absensi' | 'unknown';
  entries: ParsedAttendanceCell[];
  matchedStudentCount: number;
  unmatchedRows: string[];
  detectedDays: number[];
  error?: string;
}

function cleanNisnStr(val: any): string {
  return String(val ?? '').trim().replace(/^'+/, '');
}

function parseColumnDateHeader(
  headerCell: any,
  selectedYear: number,
  selectedMonth: number
): string | null {
  if (headerCell === null || headerCell === undefined) return null;

  // Excel serial number as header
  if (typeof headerCell === 'number' && headerCell > 1000 && headerCell < 100000) {
    const std = standardizeDate(headerCell);
    if (/^\d{4}-\d{2}-\d{2}$/.test(std)) return std;
  }

  const raw = String(headerCell).trim();
  if (!raw) return null;

  // YYYY-MM-DD (e.g. "2026-11-07" or "2026-11-07 (Sb)")
  const ymdPrefix = raw.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/);
  if (ymdPrefix) {
    return `${ymdPrefix[1]}-${ymdPrefix[2].padStart(2, '0')}-${ymdPrefix[3].padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyFull = raw.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})\b/);
  if (dmyFull) {
    return `${dmyFull[3]}-${dmyFull[2].padStart(2, '0')}-${dmyFull[1].padStart(2, '0')}`;
  }

  // DD/MM or DD-MM (assumes selectedYear)
  const dmOnly = raw.match(/^(\d{1,2})[-\/.](\d{1,2})(?:\s|$|\()/);
  if (dmOnly) {
    const d = parseInt(dmOnly[1], 10);
    const m = parseInt(dmOnly[2], 10);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${selectedYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Day number only e.g. "7", "07", "Tgl 7", "07 (Sb)", "Sb 07"
  const dayWithLabel = raw.match(/^(?:tgl\.?\s*)?(\d{1,2})(?:\s*\([^)]+\))?$/i);
  if (dayWithLabel) {
    const d = parseInt(dayWithLabel[1], 10);
    const maxDay = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    if (d >= 1 && d <= maxDay) {
      return `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  const shortPrefix = raw.match(/^(?:mg|sn|sl|rb|km|jm|sb)\s*(\d{1,2})$/i);
  if (shortPrefix) {
    const d = parseInt(shortPrefix[1], 10);
    const maxDay = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    if (d >= 1 && d <= maxDay) {
      return `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}

function splitDelimitedTextToGrid(text: string): string[][] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const firstLines = lines.slice(0, 5).join('\n');
  const tabCount = (firstLines.match(/\t/g) || []).length;
  const semiCount = (firstLines.match(/;/g) || []).length;
  const commaCount = (firstLines.match(/,/g) || []).length;
  const delimiter = tabCount > 0 ? '\t' : semiCount > commaCount ? ';' : ',';

  return lines.map((line) => {
    const row: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        row.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    row.push(cur.trim());
    return row;
  });
}

function findStudentInList(
  students: Student[],
  rawId: any,
  rawNisn: any,
  rawName: any
): Student | undefined {
  const sid = String(rawId ?? '').trim();
  const nisn = cleanNisnStr(rawNisn);
  const name = String(rawName ?? '').trim().toLowerCase();

  if (sid && sid !== '-') {
    const byId = students.find((s) => String(s.id || '').trim().toLowerCase() === sid.toLowerCase());
    if (byId) return byId;
  }
  if (nisn && nisn !== '-') {
    const byNisn = students.find(
      (s) => cleanNisnStr(s.nisn || (s as any).NISN || s.nis || '') === nisn
    );
    if (byNisn) return byNisn;
  }
  if (name && name !== '-') {
    const byExactName = students.find(
      (s) => String(s.name || '').trim().toLowerCase() === name
    );
    if (byExactName) return byExactName;
    const byContains = students.find(
      (s) =>
        String(s.name || '').trim().toLowerCase().includes(name) ||
        name.includes(String(s.name || '').trim().toLowerCase())
    );
    if (byContains) return byContains;
  }
  return undefined;
}

export function downloadMonthlyAttendanceTemplateExcel(params: {
  className: string;
  monthIdx: number;
  year: number;
  students: Student[];
  activeDays: number[];
  matrixMap: Record<string, string>;
}) {
  const { className, monthIdx, year, students, activeDays, matrixMap } = params;
  const days =
    activeDays.length > 0
      ? [...activeDays].sort((a, b) => a - b)
      : Array.from(
          { length: new Date(year, monthIdx + 1, 0).getDate() },
          (_, i) => i + 1
        );

  const dateHeaders = days.map(
    (d) => `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  );

  const rows = students.map((stu, idx) => {
    const row: Record<string, any> = {
      No: idx + 1,
      SiswaID: stu.id,
      NISN: cleanNisnStr(stu.nisn || (stu as any).NISN || stu.nis || ''),
      'Nama Siswa': stu.name,
      Kelas: stu.class || className,
    };
    dateHeaders.forEach((ymd) => {
      row[ymd] = matrixMap[`${stu.id}__${ymd}`] || '';
    });
    return row;
  });

  const headers = ['No', 'SiswaID', 'NISN', 'Nama Siswa', 'Kelas', ...dateHeaders];
  const ws = XLSX.utils.json_to_sheet(rows, { header: headers });
  ws['!cols'] = [
    { wch: 5 },
    { wch: 16 },
    { wch: 15 },
    { wch: 28 },
    { wch: 12 },
    ...dateHeaders.map(() => ({ wch: 12 })),
  ];

  const guideRows = [
    { Kode: 'H', Arti: 'Hadir (boleh tulis H, Hadir, v, atau 1)' },
    { Kode: 'S', Arti: 'Sakit (boleh tulis S atau Sakit)' },
    { Kode: 'I', Arti: 'Izin (boleh tulis I, Izin, atau Ijin)' },
    { Kode: 'A', Arti: 'Alpa (boleh tulis A, Alpa, atau Alpha)' },
    {
      Kode: 'TIPS',
      Arti: 'Isi huruf H/S/I/A pada kolom tanggal. Setelah selesai, Upload file ini ATAU Blok & Copy semua sel (Ctrl+C) lalu Paste di menu Impor / Paste Spreadsheet.',
    },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 10 }, { wch: 75 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'ABSEN_MATRIKS');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'PANDUAN_ISI');

  const safeClass = String(className || 'Kelas').replace(/[^a-zA-Z0-9_-]/g, '_');
  const monthName = MONTH_NAMES_ID[monthIdx] || String(monthIdx + 1);
  XLSX.writeFile(wb, `Template_Absen_${safeClass}_${monthName}_${year}.xlsx`);
}

export function parseAttendanceFromGrid(params: {
  grid: any[][];
  students: Student[];
  selectedYear: number;
  selectedMonth: number;
}): ParseAttendanceResult {
  const { grid, students, selectedYear, selectedMonth } = params;
  if (!Array.isArray(grid) || grid.length < 2) {
    return {
      format: 'unknown',
      entries: [],
      matchedStudentCount: 0,
      unmatchedRows: [],
      detectedDays: [],
      error: 'Data minimal harus berisi 1 baris judul kolom (header) dan 1 baris data siswa.',
    };
  }

  // Locate header row (first row with >= 2 non-empty cells that mentions Nama/NISN/SiswaID/Tanggal)
  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(5, grid.length); r++) {
    const joined = (grid[r] || []).map((c) => String(c ?? '').toLowerCase()).join(' | ');
    if (
      joined.includes('nama') ||
      joined.includes('nisn') ||
      joined.includes('siswaid') ||
      joined.includes('tanggal')
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const headers = (grid[headerRowIdx] || []).map((c) => c);
  const normHeaders = headers.map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
  );

  const findColIdx = (candidates: string[]) =>
    normHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const colSiswaId = findColIdx(['siswaid', 'studentid', 'id']);
  const colNisn = findColIdx(['nisn', 'nis']);
  const colNama = findColIdx(['namasiswa', 'namalengkap', 'nama', 'name', 'siswa']);
  const colTanggal = findColIdx(['tanggal', 'tgl', 'date']);
  const colStatus = findColIdx(['status', 'ketkehadiran', 'absen']);
  const colNote = findColIdx(['keterangan', 'catatan', 'note']);

  // Detect date columns for matrix format
  const dateColumns: Array<{ colIdx: number; ymd: string }> = [];
  headers.forEach((h, idx) => {
    if (idx === colSiswaId || idx === colNisn || idx === colNama || idx === colTanggal || idx === colStatus) {
      return;
    }
    const norm = normHeaders[idx];
    if (norm === 'no' || norm === 'kelas' || norm === 'class' || norm === 'jk' || norm === 'lp') return;
    const parsedYmd = parseColumnDateHeader(h, selectedYear, selectedMonth);
    if (parsedYmd) {
      dateColumns.push({ colIdx: idx, ymd: parsedYmd });
    }
  });

  const entries: ParsedAttendanceCell[] = [];
  const unmatchedRows: string[] = [];
  const matchedStudentSet = new Set<string>();
  const detectedDaySet = new Set<number>();
  const targetYmPrefix = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-`;

  if (dateColumns.length >= 1 && (colSiswaId >= 0 || colNisn >= 0 || colNama >= 0)) {
    // FORMAT A: Monthly Matrix (Rows = Students, Cols = Dates)
    for (let r = headerRowIdx + 1; r < grid.length; r++) {
      const row = grid[r];
      if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;

      const rawId = colSiswaId >= 0 ? row[colSiswaId] : '';
      const rawNisn = colNisn >= 0 ? row[colNisn] : '';
      const rawName = colNama >= 0 ? row[colNama] : '';
      if (!String(rawId ?? '').trim() && !cleanNisnStr(rawNisn) && !String(rawName ?? '').trim()) {
        continue;
      }

      const stu = findStudentInList(students, rawId, rawNisn, rawName);
      if (!stu) {
        unmatchedRows.push(String(rawName || rawNisn || rawId || `Baris ${r + 1}`));
        continue;
      }

      matchedStudentSet.add(stu.id);
      dateColumns.forEach(({ colIdx, ymd }) => {
        const cellVal = row[colIdx];
        const cleanSt = normalizeAttendanceStatus(cellVal);
        if (cleanSt === 'H' || cleanSt === 'S' || cleanSt === 'I' || cleanSt === 'A' || cleanSt === 'T') {
          const finalSt: ParsedMatrixStatus = cleanSt === 'T' ? 'H' : cleanSt;
          entries.push({
            studentId: stu.id,
            studentName: stu.name,
            ymd,
            status: finalSt,
          });
          if (ymd.startsWith(targetYmPrefix)) {
            const dNum = parseInt(ymd.slice(8, 10), 10);
            if (!isNaN(dNum)) detectedDaySet.add(dNum);
          }
        }
      });
    }

    return {
      format: 'matrix',
      entries,
      matchedStudentCount: matchedStudentSet.size,
      unmatchedRows,
      detectedDays: Array.from(detectedDaySet).sort((a, b) => a - b),
    };
  }

  if (colTanggal >= 0 && colStatus >= 0 && (colSiswaId >= 0 || colNisn >= 0 || colNama >= 0)) {
    // FORMAT B: Vertical Sheet ABSENSI rows (Tanggal, SiswaID/NISN/Nama, Status)
    for (let r = headerRowIdx + 1; r < grid.length; r++) {
      const row = grid[r];
      if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;

      const rawDate = row[colTanggal];
      const stdYmd = standardizeDateString(rawDate) || standardizeDate(rawDate);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(stdYmd)) continue;

      const rawSt = row[colStatus];
      const cleanSt = normalizeAttendanceStatus(rawSt);
      if (!cleanSt) continue;
      const finalSt: ParsedMatrixStatus = cleanSt === 'T' ? 'H' : cleanSt;

      const rawId = colSiswaId >= 0 ? row[colSiswaId] : '';
      const rawNisn = colNisn >= 0 ? row[colNisn] : '';
      const rawName = colNama >= 0 ? row[colNama] : '';
      const rawNote = colNote >= 0 ? String(row[colNote] ?? '').trim() : '';

      const stu = findStudentInList(students, rawId, rawNisn, rawName);
      if (!stu) {
        unmatchedRows.push(String(rawName || rawNisn || rawId || `Baris ${r + 1}`));
        continue;
      }

      matchedStudentSet.add(stu.id);
      entries.push({
        studentId: stu.id,
        studentName: stu.name,
        ymd: stdYmd,
        status: finalSt,
        note: rawNote || undefined,
      });
      if (stdYmd.startsWith(targetYmPrefix)) {
        const dNum = parseInt(stdYmd.slice(8, 10), 10);
        if (!isNaN(dNum)) detectedDaySet.add(dNum);
      }
    }

    return {
      format: 'flat-absensi',
      entries,
      matchedStudentCount: matchedStudentSet.size,
      unmatchedRows,
      detectedDays: Array.from(detectedDaySet).sort((a, b) => a - b),
    };
  }

  return {
    format: 'unknown',
    entries: [],
    matchedStudentCount: 0,
    unmatchedRows: [],
    detectedDays: [],
    error:
      'Format kolom tidak dikenali. Gunakan "Template Excel (.xlsx)" atau sertakan kolom "Nama Siswa" (atau "NISN") beserta kolom tanggal ("2026-11-07", "07/11", atau angka "7"), maupun format Sheet ABSENSI ("Tanggal", "NamaSiswa"/"NISN", "Status").',
  };
}

export async function parseAttendanceSpreadsheetFile(params: {
  file: File;
  students: Student[];
  selectedYear: number;
  selectedMonth: number;
}): Promise<ParseAttendanceResult> {
  const { file, students, selectedYear, selectedMonth } = params;
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    return {
      format: 'unknown',
      entries: [],
      matchedStudentCount: 0,
      unmatchedRows: [],
      detectedDays: [],
      error: 'File Excel/CSV tidak memiliki sheet data.',
    };
  }
  const ws = wb.Sheets[firstSheetName];
  const grid = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, raw: true, defval: '' });
  return parseAttendanceFromGrid({ grid, students, selectedYear, selectedMonth });
}

export function parseAttendancePastedText(params: {
  text: string;
  students: Student[];
  selectedYear: number;
  selectedMonth: number;
}): ParseAttendanceResult {
  const grid = splitDelimitedTextToGrid(params.text);
  return parseAttendanceFromGrid({
    grid,
    students: params.students,
    selectedYear: params.selectedYear,
    selectedMonth: params.selectedMonth,
  });
}

/**
 * Tarik ulang segar langsung dari Sheet ABSENSI Google Spreadsheet (bypass cache & recent updates)
 * agar data yang diedit langsung di Google Sheet segera tampil di aplikasi.
 */
export async function pullFreshAbsensiFromSheets(students: Student[]): Promise<{
  success: boolean;
  totalRows: number;
  message: string;
}> {
  const resp = await fetch('/api/sheet-data/ABSENSI?force=true&bypassRecent=true');
  if (!resp.ok) {
    throw new Error(`Gagal menghubungi server (HTTP ${resp.status})`);
  }
  const json = await resp.json();
  if (!json?.success || !Array.isArray(json.data)) {
    throw new Error(json?.error || 'Data Sheet ABSENSI tidak dapat dibaca.');
  }

  const localAbsensi = (db.get('absensi') as any[]) || [];
  const merged = normalizeAndMergeAbsensi(localAbsensi, json.data, students || []);
  db.set('absensi', merged, { skipPush: true });
  db.set('attendances', merged, { skipPush: true });
  db.set('ABSENSI', merged, { skipPush: true });
  autoSyncEngine.markTableSavedLocally('ABSENSI', 10000);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'absensi', skipPush: true } }));
  }

  return {
    success: true,
    totalRows: merged.length,
    message: `Berhasil menarik ${merged.length} catatan kehadiran terbaru dari Sheet ABSENSI Google Spreadsheet.`,
  };
}
