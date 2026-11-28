import { db } from '../data/db';
import { matchClass } from './utils';

export interface MapelRecord {
  id?: string;
  mapelId?: string;
  kode?: string;
  nama?: string;
  namaMapel?: string;
  kategori?: string;
  kkm?: number;
  guruId?: string;
  guruPengampu?: string;
  guru?: string;
  jenjang?: string;
  kelas?: string;
  kelompok?: string;
  fase?: string;
  bebanJp?: number;
  jp?: number;
  status?: string;
}

function getFirstNonEmptyArray(keys: string[]): any[] {
  for (const key of keys) {
    try {
      const val = db.get(key) as any[];
      if (Array.isArray(val) && val.length > 0) return val;
    } catch {
      // ignore read errors on single key
    }
  }
  return [];
}

function isMapelActive(m: any): boolean {
  const status = String(m?.status ?? m?.Status ?? m?.aktif ?? '').trim().toLowerCase();
  if (!status) return true;
  if (
    status.includes('nonaktif') ||
    status.includes('non-aktif') ||
    status.includes('non aktif') ||
    status.includes('tidak aktif') ||
    status.includes('inactive') ||
    status.includes('arsip') ||
    status.includes('hapus') ||
    status.includes('deleted')
  ) {
    return false;
  }
  return true;
}

function inferPaketCodeFromGrade(gradeNum: number): 'A' | 'B' | 'C' | null {
  if (!Number.isFinite(gradeNum) || gradeNum <= 0) return null;
  if (gradeNum <= 6) return 'A';
  if (gradeNum <= 9) return 'B';
  return 'C';
}

function inferPaketCodesFromText(raw: string): Set<'A' | 'B' | 'C'> {
  const result = new Set<'A' | 'B' | 'C'>();
  const s = raw.toLowerCase().trim();
  if (!s || s === 'umum' || s === 'semua' || s === 'semua jenjang' || s === 'all' || s === '-') {
    return result;
  }

  // Handle "Paket A, B, C" / "Paket B, C" / "Paket A/B/C"
  const paketMultiMatch = s.match(/paket\s+([a-c](?:\s*[,/&dan]+\s*[a-c])+)/i);
  if (paketMultiMatch && paketMultiMatch[1]) {
    const letters = paketMultiMatch[1].toUpperCase().match(/[A-C]/g) || [];
    letters.forEach((l) => result.add(l as 'A' | 'B' | 'C'));
  }

  const tokens = s.split(/[,;/|]+/).map((t) => t.trim()).filter(Boolean);
  for (const token of tokens.length > 0 ? tokens : [s]) {
    if (
      token.includes('paket a') ||
      token === 'a' ||
      token === 'pa' ||
      token === 'j001' ||
      /\bsd\b/.test(token) ||
      /\bmi\b/.test(token) ||
      token.includes('sekolah dasar')
    ) {
      result.add('A');
    }
    if (
      token.includes('paket b') ||
      token === 'b' ||
      token === 'pb' ||
      token === 'j002' ||
      /\bsmp\b/.test(token) ||
      /\bmts\b/.test(token) ||
      token.includes('menengah pertama')
    ) {
      result.add('B');
    }
    if (
      token.includes('paket c') ||
      token === 'c' ||
      token === 'pc' ||
      token === 'j003' ||
      /\bsma\b/.test(token) ||
      /\bsmk\b/.test(token) ||
      /\bma\b/.test(token) ||
      token.includes('menengah atas') ||
      token.includes('kejuruan')
    ) {
      result.add('C');
    }
  }

  return result;
}

function inferPaketCodeFromText(raw: string): 'A' | 'B' | 'C' | null {
  const codes = inferPaketCodesFromText(raw);
  if (codes.has('A')) return 'A';
  if (codes.has('B')) return 'B';
  if (codes.has('C')) return 'C';
  return null;
}

/**
 * Mengambil seluruh data Mata Pelajaran langsung dari database Spreadsheet (MAPEL / subjects),
 * dilengkapi fallback MASTER_SILABUS & kurikulum dasar jika data sheet kosong/minim.
 */
export function getAllMasterMapel(): MapelRecord[] {
  const mapelMap = new Map<string, MapelRecord>();

  // 1. Utamakan sheet MAPEL / subjects sebagai acuan resmi mata pelajaran per kelas & jenjang
  try {
    const fromMapel = getFirstNonEmptyArray([
      'mapel',
      'MAPEL',
      'academic_subjects',
      'subjects',
      'master_mapel',
      'MASTER_MAPEL',
    ]);

    if (fromMapel.length > 0) {
      fromMapel.forEach((m: any) => {
        if (!isMapelActive(m)) return;
        const name = String(m.nama || m.namaMapel || m.NamaMapel || m.Nama || '').trim();
        if (!name) return;

        const kelasVal = String(m.kelas ?? m.Kelas ?? m.target_Kelas ?? m.kelasId ?? '').trim();
        const jenjangVal = String(m.jenjang ?? m.Jenjang ?? m.jenjangId ?? '').trim();
        const compositeKey = `${name.toLowerCase()}::${kelasVal.toLowerCase()}::${jenjangVal.toLowerCase()}`;

        const existing = mapelMap.get(compositeKey);
        mapelMap.set(compositeKey, {
          ...(existing || {}),
          ...m,
          nama: name,
          kelas: kelasVal,
          jenjang: jenjangVal,
        });
      });
    }
  } catch (e) {
    console.warn('Gagal membaca db mapel:', e);
  }

  // 2. Fallback ke master_silabus jika sheet MAPEL masih kosong
  if (mapelMap.size === 0) {
    try {
      const silabusList = (db.get('master_silabus') as any[]) || (db.get('MASTER_SILABUS') as any[]) || [];
      if (Array.isArray(silabusList)) {
        silabusList.forEach((s: any) => {
          const name = String(s.mataPelajaran || s.mapel || s.NamaMapel || '').trim();
          if (!name) return;
          const kelasVal = String(s.kelas || s.Kelas || '').trim();
          const jenjangVal = String(s.jenjang || s.Jenjang || '').trim();
          const compositeKey = `${name.toLowerCase()}::${kelasVal.toLowerCase()}::${jenjangVal.toLowerCase()}`;
          if (!mapelMap.has(compositeKey)) {
            mapelMap.set(compositeKey, {
              id: `MPL-SIL-${mapelMap.size + 1}`,
              nama: name,
              kelas: kelasVal,
              jenjang: jenjangVal,
              kkm: 75,
            });
          }
        });
      }
    } catch (e) {
      console.warn('Gagal membaca master_silabus:', e);
    }
  }

  return Array.from(mapelMap.values());
}

/**
 * Mencocokkan 1 record MAPEL terhadap kelas siswa secara presisi (kelas + jenjang).
 */
export function doesMapelMatchClass(m: MapelRecord, selectedClass: string): boolean {
  const rawTarget = String(selectedClass || '').trim();
  if (!rawTarget || rawTarget === 'ALL' || rawTarget === 'Semua' || rawTarget === 'Semua Kelas') {
    return true;
  }

  const rawKelas = String(
    m.kelas ?? (m as any).Kelas ?? (m as any).target_Kelas ?? (m as any).kelasId ?? ''
  ).trim();
  const rawJenjang = String(
    m.jenjang ?? (m as any).Jenjang ?? (m as any).jenjangId ?? ''
  ).trim();

  const targetDigitsMatch = rawTarget.match(/\d+/);
  const targetGradeNum = targetDigitsMatch ? parseInt(targetDigitsMatch[0], 10) : NaN;
  const targetPaket =
    inferPaketCodeFromText(rawTarget) ||
    (!Number.isNaN(targetGradeNum) ? inferPaketCodeFromGrade(targetGradeNum) : null);

  const jenjangPakets = inferPaketCodesFromText(rawJenjang);
  const kelasPakets = inferPaketCodesFromText(rawKelas);
  const mapelPakets = new Set<'A' | 'B' | 'C'>([...jenjangPakets, ...kelasPakets]);

  // Jika record memiliki Jenjang/Paket spesifik yang tidak mencakup paket target, tolak!
  if (targetPaket && mapelPakets.size > 0 && !mapelPakets.has(targetPaket)) {
    return false;
  }

  const lowerKelas = rawKelas.toLowerCase();
  const isWildcardClass =
    !rawKelas ||
    rawKelas === '-' ||
    lowerKelas === 'semua' ||
    lowerKelas === 'semua kelas' ||
    lowerKelas === 'semua jenjang' ||
    lowerKelas === 'all' ||
    lowerKelas === 'umum';

  if (isWildcardClass) {
    // Jika kelas kosong/semua, izinkan jika jenjang umum atau mencakup targetPaket
    return mapelPakets.size === 0 || !targetPaket || mapelPakets.has(targetPaket);
  }

  // Tangani rentang kelas seperti "4-6", "7 - 9", "10-12"
  const rangeMatch = rawKelas.match(/(\d+)\s*[-–—]\s*(\d+)/);
  if (rangeMatch && !Number.isNaN(targetGradeNum)) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (targetGradeNum >= start && targetGradeNum <= end) {
      return true;
    }
  }

  // Ekstrak semua angka kelas eksplisit (misal "4, 5, 6" atau "Kelas 10" atau "7A, 7B")
  const explicitNums = (rawKelas.match(/\d+/g) || []).map((n) => parseInt(n, 10));
  if (!Number.isNaN(targetGradeNum) && explicitNums.length > 0) {
    return explicitNums.includes(targetGradeNum);
  }

  // Fallback jika m.kelas menyebut paket atau teks non-angka ("Paket A")
  if (mapelPakets.size > 0 && targetPaket) {
    return mapelPakets.has(targetPaket);
  }

  return matchClass(rawKelas, rawTarget);
}

/**
 * Mengambil daftar record MAPEL unik sesuai kelas/rombel (lengkap dengan kategori, kelompok, kkm).
 */
export function getMasterMapelForClass(selectedClass?: string): MapelRecord[] {
  const all = getAllMasterMapel();

  const filtered =
    !selectedClass || selectedClass === 'ALL' || selectedClass === 'Semua' || selectedClass === 'Semua Kelas'
      ? all
      : all.filter((m) => doesMapelMatchClass(m, selectedClass));

  // Deduplikasi berdasarkan nama mapel (mempertahankan urutan dari Master Data MAPEL)
  const uniqueByName = new Map<string, MapelRecord>();
  filtered.forEach((m) => {
    const name = String(m.nama || m.namaMapel || '').trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!uniqueByName.has(key)) {
      uniqueByName.set(key, { ...m, nama: name });
    }
  });

  // Jika hasil filter per kelas sangat minim (mis. Sheet MAPEL baru berisi Ujian Praktek saja),
  // lengkapi otomatis dari MASTER_SILABUS kelas tersebut dan kurikulum dasar initialMapel
  if (uniqueByName.size <= 2 && selectedClass && selectedClass !== 'ALL' && selectedClass !== 'Semua' && selectedClass !== 'Semua Kelas') {
    try {
      const silabusList = (db.get('master_silabus') as any[]) || (db.get('MASTER_SILABUS') as any[]) || [];
      if (Array.isArray(silabusList)) {
        silabusList.forEach((s: any) => {
          const name = String(s.NamaMapel || s.namaMapel || s.mataPelajaran || s.mapel || '').trim();
          if (!name) return;
          const rec: MapelRecord = {
            id: s.kodeMapel || `MPL-SIL-${uniqueByName.size + 1}`,
            nama: name,
            kelas: String(s.kelas || s.Kelas || '').trim(),
            jenjang: String(s.Jenjang || s.jenjang || '').trim(),
            kkm: 75,
          };
          if (doesMapelMatchClass(rec, selectedClass) && !uniqueByName.has(name.toLowerCase())) {
            uniqueByName.set(name.toLowerCase(), rec);
          }
        });
      }
    } catch {
      // ignore silabus fallback error
    }
  }

  return Array.from(uniqueByName.values());
}

/**
 * Mengambil daftar nama mata pelajaran unik sesuai kelas/rombel dari Spreadsheet
 */
export function getMapelNamesForClass(selectedClass?: string): string[] {
  return getMasterMapelForClass(selectedClass)
    .map((m) => String(m.nama || m.namaMapel || '').trim())
    .filter(Boolean);
}

/**
 * Membandingkan dua nama/kode mata pelajaran secara cerdas & toleran (loose match).
 * Mampu mengenali singkatan seperti IPS vs Ilmu Pengetahuan Sosial, PAI vs Pendidikan Agama Islam, dll.
 */
export function matchSubjectLoose(subj1?: string, subj2?: string): boolean {
  if (!subj1 || !subj2) return false;
  const normalizeCompact = (raw: string): string =>
    String(raw)
      .toLowerCase()
      .trim()
      .replace(/^[a-c]\d{1,2}[-_\s]+/i, '')
      .replace(/\((umum|wajib)\)/gi, '')
      .replace(/[^a-z0-9]/g, '');

  const s1 = normalizeCompact(subj1);
  const s2 = normalizeCompact(subj2);
  if (!s1 || !s2) return false;
  if (s1 === s2) return true;

  const aliasGroups: string[][] = [
    ['pabp', 'pai', 'pendidikanagama', 'pendidikanagamadanbudipekerti', 'pendidikanagamaislamdanbudipekerti', 'agamadanbudipekerti', 'pendidikanagamaislam', 'agamaislam', 'budipekerti'],
    ['ppkn', 'pendidikanpancasila', 'pendidikanpancasilakewarganegaraan', 'pendidikanpancasiladankewarganegaraan', 'pendidikankewarganegaraan', 'pancasila', 'kewarganegaraan', 'pkn'],
    ['ind', 'bahasaindonesia', 'indonesia', 'bind', 'bindo', 'bina'],
    ['mtk', 'matematika', 'math', 'matematik', 'matematikaumum', 'matematikawajib'],
    ['mtkp', 'matematikapeminatan', 'matematikalanjut', 'matematikatingkatlanjut'],
    ['ipa', 'ilmupengetahuanalam'],
    ['ips', 'ilmupengetahuansosial'],
    ['ipas', 'ilmupengetahuanalamdansosial'],
    ['ing', 'bahasainggris', 'inggris', 'bing', 'english'],
    ['bar', 'bahasaarab', 'arab'],
    ['pjok', 'penjas', 'pendidikanjasmani', 'pendidikanjasmaniolahragadankesehatan', 'olahraga', 'penjaskes', 'jasmani'],
    ['sbd', 'sbdp', 'seni', 'senibudaya', 'senibudayadanprakarya', 'senirupa', 'senimusik', 'senitari', 'seniteater'],
    ['plbj', 'pendidikanlingkungandanbudayajakarta', 'lingkunganbudayajakarta', 'lingkungandanbudayajakarta'],
    ['bt', 'bacatulis', 'bacaantulis', 'calistung', 'literasi'],
    ['tik', 'teknologiinformasidankomunikasi', 'inf', 'informatika', 'komputer', 'koding', 'ai', 'kodingdankecerdasanartifisial'],
    ['prak', 'ujianpraktek', 'ujianpraktik', 'praktek', 'praktik'],
    ['vok', 'ujianvokasi', 'vokasi', 'keterampilanvokasional', 'kewirausahaan'],
    ['sej', 'sejarah', 'sejarahindonesia', 'sji', 'seji', 'sejarahwajib'],
    ['sjr', 'sejarahpeminatan', 'sejarahdunia'],
    ['geo', 'geografi'],
    ['eko', 'ekonomi'],
    ['sos', 'sosiologi'],
    ['bio', 'biologi'],
    ['fsk', 'fis', 'fisika'],
    ['kim', 'kimia'],
    ['pbd', 'daya', 'pemberdayaan'],
    ['pra', 'karya', 'pkwu', 'prakarya', 'prakaryadankewirausahaan'],
    ['mulok', 'muatanlokal', 'bahasadaerah', 'bahasasunda', 'bahasajawa'],
    ['kt', 'karangtaruna', 'ekstrakurikulerkarangtaruna']
  ];

  for (const group of aliasGroups) {
    if (group.includes(s1) && group.includes(s2)) return true;
  }
  return false;
}

