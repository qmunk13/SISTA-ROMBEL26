import type { KeuanganBiaya, KeuanganTagihan } from '../data/keuanganSeed';
import {
  cleanKeterangan,
  generateStructuredTagihanId,
  isStudentFinanceMatch,
  parseNumeric,
} from './keuanganNormalizers';
import { matchClass, matchStatusActive, normalizeClassName } from './utils';

export type PaketJenjang = 'Paket A' | 'Paket B' | 'Paket C';

export interface RaporBiayaTemplate {
  biayaId: string;
  kodeBiaya: string;
  namaBiaya: string;
  kategori: string;
  jenjang: PaketJenjang;
  targetKelas: PaketJenjang;
  kelasId: string;
  nominal: number;
  periode: string;
  wajib: string;
  status: string;
  keterangan: string;
}

export const DEFAULT_RAPOR_BIAYA_TEMPLATES: RaporBiayaTemplate[] = [
  {
    biayaId: 'BIAYA_043',
    kodeBiaya: 'BYA_Rapor_A',
    namaBiaya: 'Buku Rapor Paket A',
    kategori: 'Modul/Buku',
    jenjang: 'Paket A',
    targetKelas: 'Paket A',
    kelasId: 'A4-A6',
    nominal: 70000,
    periode: 'Sekali per Jenjang',
    wajib: 'Wajib',
    status: 'AKTIF',
    keterangan: 'Buku Rapor Paket A (Kelas 4-6)',
  },
  {
    biayaId: 'BIAYA_044',
    kodeBiaya: 'BYA_Rapor_B',
    namaBiaya: 'Buku Rapor Paket B',
    kategori: 'Modul/Buku',
    jenjang: 'Paket B',
    targetKelas: 'Paket B',
    kelasId: 'B7-B9',
    nominal: 70000,
    periode: 'Sekali per Jenjang',
    wajib: 'Wajib',
    status: 'AKTIF',
    keterangan: 'Buku Rapor Paket B (Kelas 7-9)',
  },
  {
    biayaId: 'BIAYA_045',
    kodeBiaya: 'BYA_Rapor_C',
    namaBiaya: 'Buku Rapor Paket C',
    kategori: 'Modul/Buku',
    jenjang: 'Paket C',
    targetKelas: 'Paket C',
    kelasId: 'C10-C12',
    nominal: 70000,
    periode: 'Sekali per Jenjang',
    wajib: 'Wajib',
    status: 'AKTIF',
    keterangan: 'Buku Rapor Paket C (Kelas 10-12)',
  },
];

/**
 * Menentukan jenjang PKBM (Paket A / B / C) dari string kelas atau jenjang.
 */
export function resolveJenjangFromClass(rawClassOrJenjang?: string | number | null): PaketJenjang | '' {
  if (rawClassOrJenjang === null || rawClassOrJenjang === undefined) return '';
  const str = String(rawClassOrJenjang).trim();
  if (!str) return '';
  const lower = str.toLowerCase();

  if (/semua|all|alumni|lulus/i.test(lower)) return '';

  if (lower.includes('paket a') || /\bsd\b/.test(lower) || /\ba[456]\b/.test(lower)) {
    return 'Paket A';
  }
  if (lower.includes('paket b') || /\bsmp\b/.test(lower) || /\bb[789]\b/.test(lower)) {
    return 'Paket B';
  }
  if (lower.includes('paket c') || /\bsma\b/.test(lower) || /\bc1[012]\b/.test(lower)) {
    return 'Paket C';
  }

  const clean = normalizeClassName(str);
  const digitsMatch = clean.match(/\d+/);
  if (digitsMatch) {
    const num = parseInt(digitsMatch[0], 10);
    if (num >= 4 && num <= 6) return 'Paket A';
    if (num >= 7 && num <= 9) return 'Paket B';
    if (num >= 10 && num <= 12) return 'Paket C';
  }

  return '';
}

/**
 * Mengecek apakah sebuah Pos Biaya adalah komponen Buku Rapor.
 */
export function isBukuRaporBiaya(biaya?: Partial<KeuanganBiaya> | any | null): boolean {
  if (!biaya) return false;
  const nama = String(biaya.namaBiaya || biaya.NamaBiaya || biaya.nama || '').toLowerCase();
  const kode = String(biaya.kodeBiaya || biaya.KodeBiaya || '').toLowerCase();
  const id = String(biaya.biayaId || biaya.BiayaID || biaya.id || '').toLowerCase();
  return (
    nama.includes('rapor') ||
    nama.includes('rapot') ||
    kode.includes('rapor') ||
    kode.includes('rapot') ||
    id.includes('rapor')
  );
}

/**
 * Mengecek apakah sebuah baris Tagihan adalah tagihan Buku Rapor.
 */
export function isBukuRaporTagihan(tagihan?: Partial<KeuanganTagihan> | any | null): boolean {
  if (!tagihan) return false;
  const nama = String(tagihan.namaBiaya || tagihan.NamaBiaya || '').toLowerCase();
  const kode = String(tagihan.kodeBiaya || tagihan.KodeBiaya || tagihan.biayaId || tagihan.BiayaID || '').toLowerCase();
  return (
    nama.includes('rapor') ||
    nama.includes('rapot') ||
    kode.includes('rapor') ||
    kode.includes('rapot')
  );
}

/**
 * Menentukan jenjang Pos Biaya (Paket A / B / C) bila spesifik jenjang.
 */
export function resolveBiayaJenjang(biaya?: Partial<KeuanganBiaya> | any | null): PaketJenjang | '' {
  if (!biaya) return '';
  const fields = [
    biaya.jenjang,
    biaya.Jenjang,
    biaya.targetKelas,
    biaya.Target_Kelas,
    biaya.kelasNama,
    biaya.kelasId,
    biaya.KelasID,
    biaya.namaBiaya,
    biaya.NamaBiaya,
    biaya.nama,
    biaya.kodeBiaya,
    biaya.KodeBiaya,
  ];
  for (const val of fields) {
    if (!val) continue;
    const s = String(val).trim();
    const lower = s.toLowerCase();
    if (lower.includes('paket a') || /rapor[\s_-]*a\b/i.test(lower) || /\ba[456]\b/i.test(lower)) {
      return 'Paket A';
    }
    if (lower.includes('paket b') || /rapor[\s_-]*b\b/i.test(lower) || /\bb[789]\b/i.test(lower)) {
      return 'Paket B';
    }
    if (lower.includes('paket c') || /rapor[\s_-]*c\b/i.test(lower) || /\bc1[012]\b/i.test(lower)) {
      return 'Paket C';
    }
  }

  // Fallback: jika Target_Kelas menunjukkan kelas tunggal (misal "Kelas 4" atau "7")
  const fromTarget = resolveJenjangFromClass(biaya.targetKelas || biaya.Target_Kelas || biaya.kelasNama);
  if (fromTarget) return fromTarget;

  return resolveJenjangFromClass(biaya.jenjang || biaya.Jenjang);
}

/**
 * Menentukan jenjang yang dicakup oleh tagihan Buku Rapor yang sudah ada
 * (mendukung nama pos baru 'Buku Rapor Paket A/B/C' maupun tagihan historis 'Buku Rapor' berdasarkan kelasnya).
 */
export function resolveTagihanRaporJenjang(tagihan?: Partial<KeuanganTagihan> | any | null): PaketJenjang | '' {
  if (!tagihan) return '';
  const nama = String(tagihan.namaBiaya || tagihan.NamaBiaya || '').toLowerCase();
  const kode = String(tagihan.kodeBiaya || tagihan.KodeBiaya || tagihan.biayaId || tagihan.BiayaID || '').toLowerCase();

  const text = `${nama} ${kode}`;
  if (text.includes('paket a') || /rapor[\s_-]*a\b/.test(text)) return 'Paket A';
  if (text.includes('paket b') || /rapor[\s_-]*b\b/.test(text)) return 'Paket B';
  if (text.includes('paket c') || /rapor[\s_-]*c\b/.test(text)) return 'Paket C';

  // Fallback untuk tagihan lama "Buku Rapor" (BYA_Rapor): lihat kelas pada saat tagihan diterbitkan
  return resolveJenjangFromClass(
    tagihan.kelasNama || tagihan.Kelas || tagihan.kelas || tagihan.kelasId || tagihan.KelasID
  );
}

/**
 * Mengecek apakah sebuah Pos Biaya bersifat 1x per jenjang.
 */
export function isOncePerJenjangBiaya(biaya?: Partial<KeuanganBiaya> | any | null): boolean {
  if (!biaya) return false;
  if (isBukuRaporBiaya(biaya)) return true;
  const p = String(biaya.periode || biaya.Periode || '').toLowerCase();
  return p.includes('jenjang');
}

/**
 * Mengecek kecocokan Pos Biaya dengan kelas filter atau kelas siswa,
 * mempertimbangkan kolom Target_Kelas maupun Jenjang (Paket A/B/C).
 */
export function isBiayaMatchingFilterClass(
  biaya: Partial<KeuanganBiaya> | any | null | undefined,
  filterClass: string | number | null | undefined
): boolean {
  if (!biaya) return true;
  const fClass = String(filterClass || '').trim();
  if (!fClass) return true;

  const targetK = String(biaya.targetKelas || biaya.Target_Kelas || biaya.kelasNama || '').trim();
  const jenjang = String(biaya.jenjang || biaya.Jenjang || '').trim();

  const isTargetUniversal = !targetK || /^(semua|semua kelas|semua jenjang|all)$/i.test(targetK);
  const isJenjangUniversal = !jenjang || /^(semua|semua kelas|semua jenjang|all)$/i.test(jenjang);

  if (!isTargetUniversal) {
    return matchClass(fClass, targetK);
  }
  if (!isJenjangUniversal) {
    return matchClass(fClass, jenjang);
  }
  return true;
}

/**
 * Mengecek apakah siswa sesuai untuk menerima Pos Biaya tertentu
 * (berdasarkan siswaId khusus, kelas spesifik, atau jenjang Paket A/B/C).
 */
export function isStudentEligibleForBiaya(
  student: any,
  biaya: Partial<KeuanganBiaya> | any | null | undefined
): boolean {
  if (!student || !biaya) return true;
  const bSiswaId = String(biaya.siswaId || biaya.SiswaID || '').trim();
  if (bSiswaId && bSiswaId !== '-' && bSiswaId !== String(student.id || '').trim()) {
    return false;
  }

  const studentClass = String(student.class || student.kelas || student.KelasSaatIni || '').trim();
  const targetK = String(biaya.targetKelas || biaya.Target_Kelas || biaya.kelasNama || '').trim();
  const jenjang = resolveBiayaJenjang(biaya);

  const isTargetUniversal = !targetK || /^(semua|semua kelas|semua jenjang|all)$/i.test(targetK);
  if (!isTargetUniversal) {
    return matchClass(studentClass, targetK);
  }
  if (jenjang) {
    return matchClass(studentClass, jenjang);
  }
  return true;
}

/**
 * Mengecek kesamaan identitas siswa antara baris tagihan dan profil siswa (strict ID-first, tanpa menyamakan NamaSiswa).
 */
export function isStudentMatchingTagihanRow(tagihan: any, student: any): boolean {
  if (!tagihan || !student) return false;
  if (isStudentFinanceMatch(tagihan, student)) return true;

  const stIds = new Set(
    [student.id, student.nopdkt, student.noPdkt, student.NoPDKT, student.nis, student.NIS, student.nisn, student.NISN]
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase())
  );
  const rowIds = [
    tagihan.siswaId,
    tagihan.SiswaID,
    tagihan.nopdkt,
    tagihan.NoPDKT,
    tagihan.nis,
    tagihan.NIS,
    tagihan.nisn,
    tagihan.NISN,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());

  return rowIds.some((rid) => stIds.has(rid));
}

/**
 * Mengecek apakah siswa sudah memiliki tagihan Buku Rapor pada jenjang tertentu.
 */
export function hasStudentRaporForJenjang(
  tagihanList: any[],
  student: any,
  targetJenjang: PaketJenjang | ''
): boolean {
  if (!student || !targetJenjang) return false;
  return (tagihanList || []).some((t) => {
    if (!isBukuRaporTagihan(t)) return false;
    if (!isStudentMatchingTagihanRow(t, student)) return false;
    const existingJenjang = resolveTagihanRaporJenjang(t);
    return existingJenjang === targetJenjang;
  });
}

/**
 * Cek anti-duplikasi menyeluruh sebelum menerbitkan tagihan baru.
 * - Untuk Buku Rapor / Sekali per Jenjang: cegah duplikasi di jenjang yang SAMA,
 *   tetapi TETAP IZINKAN jika siswa naik ke jenjang berikutnya (Paket A -> B, atau Paket B -> C).
 * - Untuk pos biaya lainnya: cek kesamaan siswa + biayaId/kodeBiaya + periode.
 */
export function hasStudentAlreadyBilledBiaya(
  tagihanList: any[],
  student: any,
  biaya: Partial<KeuanganBiaya> | any,
  period: string
): boolean {
  if (!student || !biaya) return false;

  if (isBukuRaporBiaya(biaya)) {
    const targetJenjang = resolveBiayaJenjang(biaya) || resolveJenjangFromClass(student.class || student.kelas);
    if (targetJenjang) {
      return hasStudentRaporForJenjang(tagihanList, student, targetJenjang);
    }
  }

  if (isOncePerJenjangBiaya(biaya)) {
    const targetJenjang = resolveBiayaJenjang(biaya) || resolveJenjangFromClass(student.class || student.kelas);
    const bIds = new Set(
      [biaya.id, biaya.biayaId, biaya.BiayaID, biaya.kodeBiaya, biaya.KodeBiaya]
        .filter(Boolean)
        .map((v) => String(v).trim().toLowerCase())
    );
    return (tagihanList || []).some((t) => {
      if (!isStudentMatchingTagihanRow(t, student)) return false;
      const tBiayaIds = [t.biayaId, t.BiayaID, t.kodeBiaya, t.KodeBiaya]
        .filter(Boolean)
        .map((v) => String(v).trim().toLowerCase());
      const sameFee = tBiayaIds.some((tid) => bIds.has(tid));
      if (!sameFee) return false;
      if (!targetJenjang) return true;
      const tJen = resolveJenjangFromClass(t.kelasNama || t.Kelas || t.kelas || t.kelasId);
      return !tJen || tJen === targetJenjang;
    });
  }

  const bId = String(biaya.id || '').trim().toLowerCase();
  const bBiayaId = String(biaya.biayaId || biaya.BiayaID || '').trim().toLowerCase();
  const bKode = String(biaya.kodeBiaya || biaya.KodeBiaya || '').trim().toLowerCase();

  return (tagihanList || []).some((t) => {
    if (!isStudentMatchingTagihanRow(t, student)) return false;
    if (String(t.periode || '').trim() !== String(period || '').trim()) return false;
    const tBid = String(t.biayaId || t.BiayaID || '').trim().toLowerCase();
    const tKode = String(t.kodeBiaya || t.KodeBiaya || '').trim().toLowerCase();
    return (
      (bId && (tBid === bId || tKode === bId)) ||
      (bBiayaId && (tBid === bBiayaId || tKode === bBiayaId)) ||
      (bKode && (tBid === bKode || tKode === bKode))
    );
  });
}

/**
 * Memastikan pos biaya Rapor terpisah menjadi Buku Rapor Paket A, Paket B, dan Paket C pada daftar Master Biaya.
 */
export function ensureRaporPerJenjangInBiayaList(biayaList: KeuanganBiaya[]): {
  updatedList: KeuanganBiaya[];
  addedItems: KeuanganBiaya[];
  deactivatedLegacyCount: number;
  changed: boolean;
} {
  const existing = Array.isArray(biayaList) ? [...biayaList] : [];
  const baseLegacyRapor = existing.find(
    (b) =>
      isBukuRaporBiaya(b) &&
      !resolveBiayaJenjang(b) &&
      (String(b.kodeBiaya || '').toUpperCase() === 'BYA_RAPOR' || String(b.id || '').toUpperCase() === 'BIAYA_024')
  );
  const fallbackNominal = parseNumeric(baseLegacyRapor?.nominal) || 70000;
  const nowIso = new Date().toISOString();

  // Cari nomor urut BIAYA_XXX terbesar agar ID baru terurut rapi
  let maxSeq = 0;
  const usedIds = new Set<string>();
  existing.forEach((b) => {
    [b.id, b.biayaId, b.kodeBiaya].forEach((val) => {
      if (!val) return;
      const s = String(val).trim();
      usedIds.add(s.toUpperCase());
      const m = s.match(/^BIAYA_(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!isNaN(n) && n > maxSeq) maxSeq = n;
      }
    });
  });

  const allocateNextId = (preferred: string): string => {
    if (!usedIds.has(preferred.toUpperCase())) {
      usedIds.add(preferred.toUpperCase());
      return preferred;
    }
    let next = Math.max(maxSeq + 1, 43);
    let cand = `BIAYA_${String(next).padStart(3, '0')}`;
    while (usedIds.has(cand.toUpperCase())) {
      next++;
      cand = `BIAYA_${String(next).padStart(3, '0')}`;
    }
    maxSeq = next;
    usedIds.add(cand.toUpperCase());
    return cand;
  };

  let changed = false;
  let deactivatedLegacyCount = 0;
  const updatedList = existing.map((b) => {
    if (
      isBukuRaporBiaya(b) &&
      !resolveBiayaJenjang(b) &&
      (String(b.status || '').toUpperCase() === 'AKTIF' || b.aktif !== false)
    ) {
      changed = true;
      deactivatedLegacyCount++;
      return {
        ...b,
        status: 'NONAKTIF',
        aktif: false,
        keterangan:
          b.keterangan && String(b.keterangan).includes('Digantikan')
            ? b.keterangan
            : `${b.keterangan ? `${b.keterangan} — ` : ''}Digantikan pos terpisah per jenjang (Paket A, B, C)`,
        updatedAt: nowIso,
      };
    }
    return b;
  });

  const addedItems: KeuanganBiaya[] = [];

  for (const tpl of DEFAULT_RAPOR_BIAYA_TEMPLATES) {
    const alreadyExists = updatedList.some((b) => {
      if (!isBukuRaporBiaya(b)) return false;
      const jen = resolveBiayaJenjang(b);
      const sameKode = String(b.kodeBiaya || '').toUpperCase() === tpl.kodeBiaya.toUpperCase();
      return sameKode || jen === tpl.jenjang;
    });

    if (!alreadyExists) {
      const assignedId = allocateNextId(tpl.biayaId);
      const newItem: KeuanganBiaya = {
        id: assignedId,
        biayaId: assignedId,
        kodeBiaya: tpl.kodeBiaya,
        nama: tpl.namaBiaya,
        namaBiaya: tpl.namaBiaya,
        kategori: tpl.kategori,
        jenjang: tpl.jenjang,
        targetKelas: tpl.targetKelas,
        kelasId: tpl.kelasId,
        kelasNama: tpl.targetKelas,
        siswaId: '',
        namaSiswa: 'Semua Siswa',
        nominal: fallbackNominal,
        periode: tpl.periode,
        wajib: tpl.wajib,
        status: tpl.status,
        aktif: true,
        keterangan: tpl.keterangan,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      updatedList.push(newItem);
      addedItems.push(newItem);
      changed = true;
    }
  }

  return {
    updatedList,
    addedItems,
    deactivatedLegacyCount,
    changed,
  };
}

export interface RaporBatchCandidateDetail {
  student: any;
  jenjang: PaketJenjang;
  biaya: KeuanganBiaya;
  isUpgradedFromLowerJenjang: boolean;
  previousRaporInfo: string[];
}

export interface BuildRaporBatchResult {
  newTagihanRows: KeuanganTagihan[];
  candidates: RaporBatchCandidateDetail[];
  byJenjang: Record<PaketJenjang, number>;
  upgradedCount: number;
  skippedAlreadyHasCurrentJenjang: number;
  skippedInactive: number;
  skippedNoJenjang: number;
  effectiveBiayaList: KeuanganBiaya[];
}

/**
 * Menghitung & menyiapkan tagihan Buku Rapor (Paket A / B / C) untuk siswa yang belum memiliki
 * tagihan rapor di jenjang saat ini (termasuk siswa yang naik dari Paket A -> B atau Paket B -> C).
 */
export function buildMissingRaporTagihanBatch(params: {
  students: any[];
  tagihanList: KeuanganTagihan[];
  biayaList: KeuanganBiaya[];
  tahunAjaranId: string;
  semesterId: string;
  tanggalTagihan: string;
  jatuhTempo?: string;
  petugasId?: string;
  onlyActive?: boolean;
  filterKelas?: string;
  targetJenjangFilter?: PaketJenjang | '';
}): BuildRaporBatchResult {
  const {
    students,
    tagihanList,
    biayaList,
    tahunAjaranId,
    semesterId,
    tanggalTagihan,
    jatuhTempo,
    petugasId = 'Admin / Kasir Keuangan',
    onlyActive = true,
    filterKelas = '',
    targetJenjangFilter = '',
  } = params;

  const ensured = ensureRaporPerJenjangInBiayaList(biayaList);
  const effectiveBiayaList = ensured.updatedList;

  const findBiayaForJenjang = (jenjang: PaketJenjang): KeuanganBiaya | undefined => {
    const activeMatch = effectiveBiayaList.find(
      (b) =>
        isBukuRaporBiaya(b) &&
        resolveBiayaJenjang(b) === jenjang &&
        (b.status === 'AKTIF' || b.aktif !== false)
    );
    if (activeMatch) return activeMatch;
    return effectiveBiayaList.find((b) => isBukuRaporBiaya(b) && resolveBiayaJenjang(b) === jenjang);
  };

  const byJenjang: Record<PaketJenjang, number> = {
    'Paket A': 0,
    'Paket B': 0,
    'Paket C': 0,
  };
  let upgradedCount = 0;
  let skippedAlreadyHasCurrentJenjang = 0;
  let skippedInactive = 0;
  let skippedNoJenjang = 0;

  const newTagihanRows: KeuanganTagihan[] = [];
  const candidates: RaporBatchCandidateDetail[] = [];
  const workingTagihanPool: any[] = [...(tagihanList || [])];
  const nowStr = new Date().toISOString();
  const resolvedJatuhTempo = jatuhTempo || tanggalTagihan;

  for (const st of students || []) {
    if (!st) continue;

    if (onlyActive && !matchStatusActive(st.status || st.Status)) {
      skippedInactive++;
      continue;
    }

    const studentClass = String(st.class || st.kelas || st.KelasSaatIni || '').trim();
    if (filterKelas && !matchClass(studentClass, filterKelas)) {
      continue;
    }

    const jenjang = resolveJenjangFromClass(studentClass);
    if (!jenjang) {
      skippedNoJenjang++;
      continue;
    }

    if (targetJenjangFilter && jenjang !== targetJenjangFilter) {
      continue;
    }

    if (hasStudentRaporForJenjang(workingTagihanPool, st, jenjang)) {
      skippedAlreadyHasCurrentJenjang++;
      continue;
    }

    const posBiaya = findBiayaForJenjang(jenjang);
    if (!posBiaya) continue;

    // Cek riwayat rapor dari jenjang sebelumnya (misal dulu di Paket A, sekarang di Paket B)
    const prevRapors = (tagihanList || [])
      .filter((t) => isBukuRaporTagihan(t) && isStudentMatchingTagihanRow(t, st))
      .map((t) => {
        const pJen = resolveTagihanRaporJenjang(t) || String(t.kelasNama || '-');
        return `${t.namaBiaya || 'Buku Rapor'} (Kls ${t.kelasNama || '-'} • ${pJen})`;
      });

    const isUpgraded = prevRapors.length > 0;
    if (isUpgraded) upgradedCount++;

    const rawNominal = parseNumeric(posBiaya.nominal) || 70000;
    const stNopdkt = String(
      st.nopdkt || st.noPdkt || st.NoPDKT || st.nis || st.NIS || (st.id && !String(st.id).startsWith('SIS_') ? st.id : '')
    ).trim();
    const tagihanId = generateStructuredTagihanId(tanggalTagihan || nowStr.slice(0, 10), stNopdkt, workingTagihanPool);

    const ketNote = isUpgraded
      ? `Tagihan Rapor ${jenjang} (Naik Jenjang)`
      : `Tagihan Rapor ${jenjang}`;

    const newRow: KeuanganTagihan = {
      id: tagihanId,
      tagihanId,
      invoiceId: '-',
      siswaId: st.id || stNopdkt,
      nopdkt: stNopdkt || st.nopdkt || st.nis || '',
      namaSiswa: st.name || st.nama || '',
      nis: st.nis || st.nisn || stNopdkt || '-',
      kelasId: studentClass || jenjang,
      kelasNama: studentClass || jenjang,
      kodeBiaya: posBiaya.kodeBiaya || posBiaya.biayaId || posBiaya.id,
      biayaId: posBiaya.biayaId || posBiaya.id,
      namaBiaya: posBiaya.namaBiaya || posBiaya.nama,
      tahunAjaranId,
      semesterId,
      tanggalTagihan,
      tanggalJatuhTempo: resolvedJatuhTempo,
      jatuhTempo: resolvedJatuhTempo,
      nominal: rawNominal,
      nominalAsli: rawNominal,
      diskon: 0,
      denda: 0,
      totalTagihan: rawNominal,
      totalBayar: 0,
      paidAmount: 0,
      sisaTagihan: rawNominal,
      periode: 'Sekali per Jenjang',
      status: 'BELUM',
      keterangan: cleanKeterangan(ketNote),
      petugasId,
      createdAt: nowStr,
      updatedAt: nowStr,
    };

    workingTagihanPool.push(newRow);
    newTagihanRows.push(newRow);
    byJenjang[jenjang]++;
    candidates.push({
      student: st,
      jenjang,
      biaya: posBiaya,
      isUpgradedFromLowerJenjang: isUpgraded,
      previousRaporInfo: prevRapors,
    });
  }

  return {
    newTagihanRows,
    candidates,
    byJenjang,
    upgradedCount,
    skippedAlreadyHasCurrentJenjang,
    skippedInactive,
    skippedNoJenjang,
    effectiveBiayaList,
  };
}
