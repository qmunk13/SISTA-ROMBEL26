import * as XLSX from 'xlsx';
import { calculateSmartWeight } from '../utils/smartBobotHelper';

export const GOOGLE_DRIVE_MODUL_FOLDER_ID = '1xaf825icvAaXO7T1YtxjbWQQw-sud_t0';
export const GOOGLE_DRIVE_MODUL_FOLDER_URL = 'https://drive.google.com/drive/folders/1xaf825icvAaXO7T1YtxjbWQQw-sud_t0';

export interface SoalPilihanGanda {
  id: number | string;
  nomorSoal?: number;
  NomorSoal?: number;
  SOAL_ID?: string;
  MAPEL_ID?: string;
  TIPE?: string;
  PERTANYAAN?: string;
  GAMBAR_URL?: string;
  Options?: any;
  options?: any;
  CorrectAnswer?: any;
  correctAnswer?: any;
  IsRequired?: boolean | string;
  isRequired?: boolean | string;
  BOBOT?: number;
  MAPEL?: string;
  'tema Modul'?: string;
  temaModul?: string;
  'sub Ke'?: string | number;
  subKe?: string | number;
  'kode Sub Tugas'?: string;
  kodeSubTugas?: string;
  'topik Sub Tugas'?: string;
  topikSubTugas?: string;
  KELAS?: string;
  mapel?: string;
  Mapel?: string;
  MataPelajaran?: string;
  'Mata Pelajaran'?: string;
  kelas?: string;
  Kelas?: string;
  jenjang?: string;
  Jenjang?: string;
  pertanyaan: string;
  tipe: 'Pilihan Ganda' | 'PG' | 'PG_KOMPLEKS' | 'BS' | 'JODOH' | 'Esai' | string;
  opsi: {
    a: string;
    b: string;
    c: string;
    d: string;
    e?: string;
  };
  kunci: string | any;
  bobot: number;
  pembahasan: string;
  gambar?: string;
  gambarUrl?: string;
  imageUrl?: string;
  LinkGambar?: string;
  'Link Gambar'?: string;
  tingkatKesulitan?: string;
  stimulus?: string;
  kompetensi?: string;
  acakOpsi?: string;
  audioUrl?: string;
  kunciAlternatif?: string;
  statusSoal?: string;
}

export interface BankSoalPackage {
  id: string;
  BankSoalID: string;
  mapel: string;
  Mapel: string;
  kelas: string;
  Kelas: string;
  kurikulum: string;
  Kurikulum: string;
  guru: string;
  Guru: string;
  jumlahSoal: number;
  JumlahSoal: number;
  tipeSoal: string;
  TipeSoal: string;
  kesulitan: string;
  Kesulitan: string;
  status: string;
  Status: string;
  createdAt: string;
  updatedAt: string;
  topik: string;
  temaModul: string;
  kodeSubTugas: string;
  silabusNo?: number;
  SilabusNo?: number;
  jenisUjian?: string;
  JenisUjian?: string;
  jenisAsesmen?: string;
  JenisAsesmen?: string;
  durasi?: number;
  Durasi?: number;
  durasiMenit?: number;
  DurasiMenit?: number;
  semester?: string;
  Semester?: string;
  jadwalId?: string;
  sesiId?: string;
  soalList: SoalPilihanGanda[];
}

export const MAIN_SUBJECTS = [
  'Pendidikan Agama dan Budi Pekerti',
  'Pendidikan Pancasila / Kewarganegaraan',
  'Bahasa Indonesia',
  'Matematika',
  'Ilmu Pengetahuan Alam',
  'Ilmu Pengetahuan Sosial',
  'Pendidikan Jasmani Olahraga dan Kesehatan',
  'Bahasa Inggris'
];

export const COMPREHENSIVE_SUBJECTS = [
  'Pendidikan Agama dan Budi Pekerti',
  'Pendidikan Pancasila / Kewarganegaraan',
  'Bahasa Indonesia',
  'Matematika',
  'Ilmu Pengetahuan Alam',
  'Ilmu Pengetahuan Sosial',
  'Pendidikan Jasmani Olahraga dan Kesehatan',
  'Bahasa Inggris',
  'Pendidikan Lingkungan dan Budaya Jakarta',
  'Baca Tulis',
  'Teknologi Informasi dan Komunikasi',
  'Ujian Praktek',
  'Ujian Vokasi',
  'Seni Budaya',
  'Prakarya',
  'Pemberdayaan',
  'Sejarah',
  'Sejarah Indonesia',
  'Geografi',
  'Ekonomi',
  'Sosiologi'
];

// Clean a single concept title from code, module, unit, index prefixes, and action verbs
export function cleanIndividualConcept(raw: string): string {
  if (!raw) return '';
  let s = String(raw).trim();
  // Strip syllabus code prefixes e.g. "A4 - PAI - MODUL 1 - 2 ", "A4 - PAI - MODUL 1 - 1 -", "B7 - PPKn - MODUL 3 -"
  s = s.replace(/^[A-Z]\d+\s*-\s*[A-Z]+\s*-\s*MODUL\s*\d+\s*-\s*(\d+\s*-?)?/gi, '');
  s = s.replace(/^[A-Z0-9]+(\s*-\s*[A-Z0-9]+)*\s*-\s*/i, '');
  s = s.replace(/\b[A-Z]{2,5}-\d{1,2}-\d{1,2}\b/gi, '');
  s = s.replace(/\bSUB-\d{1,3}\b/gi, '');

  // Strip (1): or (2): or 1. or [1]
  s = s.replace(/^\s*(\(\d+\)|\d+[\.\)]|\[\d+\]|\d+:)\s*[:\-–—]?\s*/gi, '');
  s = s.replace(/\(\d+\)\s*[:\-–—]?\s*/gi, '');

  // Strip Modul X (Unit Y): or Modul X:
  s = s.replace(/\bmodul\s*\d*(\s*\([^)]*\))?\s*[:\-–—]?\s*/gi, '');
  s = s.replace(/\b(bab\s*\d*|unit\s*\d*|sub-?modul\s*\d*|topik\s*bahasan|topik|materi\s*pembelajaran|materi\s*pokok|materi|tema|sub-tema|sub-topik|subtopik|judul)\s*[:\-–—]?\s*/gi, '');

  // Strip action verbs and syllabus headings at the beginning
  s = s.replace(/^(mengkaji|membahas|memahami|mempelajari|menyimak|menganalisis|menelaah|mengenal|menjelaskan|mengidentifikasi|menyambut|meneladani|menerapkan|indahnya)\s+/gi, '');
  s = s.replace(/^(teladan\s+mulia|teladan)\s+/gi, '');

  s = s.replace(/["“”'']/g, '');
  s = s.replace(/\s{2,}/g, ' ').trim();
  return s;
}

// Extract array of clean subtopics from a raw topic string that may contain multiple semicolon-separated items
export function extractSubTopics(raw: string): string[] {
  if (!raw) return [];
  const s = String(raw).trim();
  const rawParts = s.split(/;\s*|\n+|\(\d+\)\s*:\s*/);
  const cleaned = rawParts
    .map(p => cleanIndividualConcept(p))
    .filter(p => p.length >= 2 && !/^(pokok bahasan|materi|modul)$/i.test(p));

  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : [cleanIndividualConcept(s) || 'Pokok Bahasan'];
}

// Helper to clean topic / subject name
export function cleanConceptName(raw: string): string {
  if (!raw) return 'Pokok Bahasan';
  const subTopics = extractSubTopics(raw);
  if (subTopics.length === 0) return 'Pokok Bahasan';
  if (subTopics.length === 1) return subTopics[0];
  return subTopics.slice(0, 3).join(', ');
}

// Function to strictly remove all occurrences of "modul", "dalam materi...", "pada materi...", etc. from questions, options, and explanations
export function sanitizeNoModul(text: string): string {
  if (!text) return '';
  let s = String(text);

  // 0. Remove list numbering, bracketed [Topik: ...] tags, and syllabus code patterns: "(1):", "(2):", etc.
  s = s.replace(/^\s*(?:\d+[\.\)]\s*)?\[\s*(?:Topik|Materi|Tema|Bab|Sub\s*Topik|Subtopik|Kode|Sumber)\s*:\s*[^\]]*\]\s*[:\-–—]?\s*/gi, '');
  s = s.replace(/\[\s*(?:Topik|Materi|Tema|Bab|Sub\s*Topik|Subtopik|Kode|Sumber)\s*:\s*[^\]]*\]\s*/gi, '');
  s = s.replace(/\(\d+\):?\s*/g, '');
  s = s.replace(/;\s*\(\d+\):?/g, ', ');
  s = s.replace(/\b(dalam|pada)\s*\(\d+\)\s*[:\-–—]?\s*/gi, '');
  s = s.replace(/\b[A-Z]\d+\s*-\s*[A-Z]+\s*-\s*MODUL\s*\d+\s*-\s*\d+\s*-\s*/gi, '');

  // If a question accidentally includes a semicolon-separated list of multiple titles:
  s = s.replace(/(?:mengkaji\s+)?q\.s\.\s*al-[ḥh]ujur[āa]t\/49:13[;\s]+(?:teladan\s+mulia\s+)?asmaulhusna[;\s]+(?:indahnya\s+)?saling\s+menghargai[^\.;?]*[;\s]+(?:menyambut\s+)?usia\s+balig/gi, 'Pendidikan Agama Islam');

  // 1. Remove leading meta phrases
  s = s.replace(/^(menurut|berdasarkan|sesuai|pada|dalam)\s+(isi\s+)?(modul(\s+(ke-)?\d+)?|materi(\s+pembelajaran|\s+ajar|\s+bacaan|\s+teks|\s+ini)?)\s*(di\s+atas)?\s*[,:\-–—]?\s*/gi, '');
  s = s.replace(/^(menurut|berdasarkan|pada|dalam)\s+(bacaan|teks|uraian|penjelasan)\s*(ini|di\s+atas)?\s*[,:\-–—]?\s*/gi, '');

  // If question starts with "Dalam materi <Topik>, " -> strip meta prefix
  s = s.replace(/^(dalam|pada)\s+(materi|modul)\s+([^,]+?),\s*/gi, '');
  s = s.replace(/^(dalam|pada)\s+(materi|modul)\s*[,:\-–—]?\s*/gi, '');

  // 2. Remove mid-sentence meta references
  s = s.replace(/\b(sebagaimana\s+diajarkan|yang\s+diajarkan|yang\s+disampaikan|yang\s+dipelajari)\s+(dalam|pada)\s+(materi|modul)\s*/gi, 'tentang ');
  s = s.replace(/\b(dalam|pada)\s+(materi|modul)\s+(pembelajaran|ajar|ini)\b/gi, '');
  s = s.replace(/\b(dalam|pada)\s+(materi|modul)\s+(adalah|yang|merupakan)\b/gi, '$3');
  s = s.replace(/\b(dalam|pada)\s+(materi|modul)\s+/gi, 'pada ');
  s = s.replace(/\b(dalam|pada)\s+(materi|modul)\b/gi, '');
  s = s.replace(/\b(berdasarkan|menurut)\s+(materi|modul)\s+/gi, 'menurut ');
  s = s.replace(/\b(terkait|sesuai)\s+(materi|modul)\s+/gi, 'tentang ');
  s = s.replace(/\b(isi\s+modul|isi\s+materi)\b/gi, 'pokok bahasan');
  s = s.replace(/\b(buku\s+modul|buku\s+materi|bab\s+modul)\b/gi, 'buku pelajaran');
  s = s.replace(/\b(modul\s+ajar|modul\s+pembelajaran|modul(\s+(ke-)?\d+)?)\b/gi, 'pokok bahasan');
  s = s.replace(/\b(modul)\b/gi, '');

  // 3. Clean up formatting
  s = s.replace(/\s{2,}/g, ' ');
  s = s.replace(/\s*([,;:\-–—])\s*\1+/g, '$1');
  s = s.replace(/^[,;:\-–—\s]+/, '');
  s = s.trim();
  if (s.length > 0) {
    s = s.charAt(0).toUpperCase() + s.slice(1);
  }
  return s;
}

/**
 * Generate 20 authentic, pedagogical multiple-choice questions tailored to a specific topic and subject
 * Berlandaskan Taksonomi Bloom (C1-C4) & Capaian Pembelajaran (CP/TP) Kurikulum Merdeka
 */
export function generate20SoalPilihanGanda(params: {
  mapel: string;
  topik: string;
  tema?: string;
  kelas?: string;
  paket?: string;
  subKe?: string;
  kodeSubTugas?: string;
}): SoalPilihanGanda[] {
  void params;
  return [];
}
/**
 * Creates a standard BankSoalPackage object from a Silabus row with 20 multiple choice questions
 */
export function createBankSoalPackageFromSilabus(r: any, defaultTeacher = 'Guru Mata Pelajaran'): BankSoalPackage {
  const mapel = r.mataPelajaran || r.NamaMapel || r.mapel || 'Mata Pelajaran';
  const topik = r.topikSubTugas || r.judulSubModul || r.topik || 'Materi Pembelajaran';
  const tema = r.temaModul || r.namaModulBab || 'Modul Pembelajaran';
  const kelas = String(r.kelas || '4').replace(/[A-Za-z]/g, '').trim() || '4';
  const paket = r.paket || (['4', '5', '6'].includes(kelas) ? 'A' : ['7', '8', '9'].includes(kelas) ? 'B' : 'C');
  const kodeSubTugas = r.kodeSubTugas || r.singkatanDanJudul || `SUB-${r.no || '01'}`;
  const bankId = `BNK-${paket}${kelas}-${String(r.no || Date.now()).padStart(3, '0')}`;

  const existingSoal: SoalPilihanGanda[] = Array.isArray(r.soalList) ? r.soalList : [];

  const explicitJenis = r.jenisAsesmen || r.JenisAsesmen || r.jenisUjian || r.JenisUjian;
  let rawJenis = explicitJenis;
  if (!rawJenis) {
    const combinedStr = `${r.no || ''} ${r.topikSubTugas || ''} ${r.temaModul || ''} ${r.kodeSubTugas || ''} ${r.bentukAsesmen || ''} ${r.tipeAsesmen || ''}`.toUpperCase();
    if (combinedStr.includes('STS') || combinedStr.includes('TENGAH SEMESTER')) {
      rawJenis = 'Sumatif Tengah Semester (STS)';
    } else if (combinedStr.includes('SAS') || combinedStr.includes('AKHIR SEMESTER')) {
      rawJenis = 'Sumatif Akhir Semester (SAS)';
    } else if (combinedStr.includes('PAT') || combinedStr.includes('AKHIR TAHUN') || combinedStr.includes('SAT')) {
      rawJenis = 'Penilaian Akhir Tahun (PAT / SAT)';
    } else if (r.tipeAsesmen === 'FORMATIF' || combinedStr.includes('FORMATIF')) {
      rawJenis = 'Asesmen Formatif Harian';
    } else {
      rawJenis = 'Sumatif Harian';
    }
  }

  return {
    id: bankId,
    BankSoalID: bankId,
    mapel,
    Mapel: mapel,
    kelas: kelas,
    Kelas: kelas,
    kurikulum: 'Kurikulum Merdeka',
    Kurikulum: 'Kurikulum Merdeka',
    jenisUjian: rawJenis,
    JenisUjian: rawJenis,
    jenisAsesmen: rawJenis,
    JenisAsesmen: rawJenis,
    durasi: 60,
    Durasi: 60,
    semester: r.semester || r.Semester || '1 (Ganjil)',
    Semester: r.semester || r.Semester || '1 (Ganjil)',
    guru: r.guru || defaultTeacher,
    Guru: r.guru || defaultTeacher,
    jumlahSoal: existingSoal.length,
    JumlahSoal: existingSoal.length,
    tipeSoal: 'Pilihan Ganda',
    TipeSoal: 'Pilihan Ganda',
    kesulitan: 'Sedang',
    Kesulitan: 'Sedang',
    status: existingSoal.length > 0 ? 'Siap Digunakan' : 'Menunggu Input Soal',
    Status: existingSoal.length > 0 ? 'Siap Digunakan' : 'Menunggu Input Soal',
    createdAt: new Date().toISOString().slice(0, 10),
    updatedAt: new Date().toISOString().slice(0, 10),
    topik,
    temaModul: tema,
    kodeSubTugas,
    silabusNo: r.no,
    SilabusNo: r.no,
    soalList: existingSoal
  };
}

/**
 * Mendeteksi apakah butir soal merupakan butir soal dummy / placeholder percobaan
 */
export function isDummyQuestion(q: any): boolean {
  if (!q) return true;
  if (q.isDummy === true) return true;
  const p = (q.pertanyaan || q.Pertanyaan || q.soal || q.q || '').trim();
  if (!p || p === '-' || p === '...' || p === 'soal' || p === 'pertanyaan') return true;

  const dummyPatterns = [
    /Berapakah hasil dari 15 x 6\?/i,
    /Ibu kota negara Indonesia saat ini/i,
    /^pertanyaan soal\s*\d+/i,
    /^soal dummy/i,
    /dummy/i,
    /^test soal/i,
    /^sample question/i,
    /^dummy question/i,
    /^contoh butir soal/i,
    /^lorem ipsum/i,
    /percobaan/i,
    /simulasi cbt/i
  ];

  return dummyPatterns.some(pat => pat.test(p));
}

/**
 * Mendeteksi apakah paket bank soal merupakan paket dummy/standar otomatis
 */
export function isDummyBankSoalPackage(pkg: any): boolean {
  if (!pkg) return true;
  // Jika secara eksplisit ditandai isDummy atau isSimulation
  if (pkg.isDummy === true || pkg.isSimulation === true) return true;
  const id = String(pkg.id || pkg.BankSoalID || '').trim();
  const idUpper = id.toUpperCase();
  if (
    idUpper.startsWith('DUMMY-') || 
    idUpper.startsWith('SIM-') || 
    idUpper.includes('DUMMY') || 
    idUpper.includes('MOCK') ||
    idUpper.startsWith('TEST-') ||
    idUpper.startsWith('SAMPLE-')
  ) {
    return true;
  }

  const mapel = String(pkg.mapel || pkg.Mapel || '').trim();
  if (mapel === 'Mata Pelajaran Dummy' || mapel.toLowerCase().includes('dummy') || mapel.toLowerCase().includes('simulasi')) {
    return true;
  }

  const soalList = Array.isArray(pkg.soalList) ? pkg.soalList : [];
  const jumlahSoal = Number(pkg.jumlahSoal || pkg.JumlahSoal || soalList.length || 0);

  // Jika mapel kosong atau placeholder default tanpa butir soal
  if ((!mapel || mapel === 'Mata Pelajaran') && (jumlahSoal === 0 || soalList.length === 0)) {
    return true;
  }

  // Jika paket hanya berisi soal-soal dummy
  if (soalList.length > 0) {
    const allDummy = soalList.every(q => isDummyQuestion(q));
    if (allDummy) return true;
  }

  return false;
}

/**
 * Membersihkan paket bank soal dari seluruh butir soal dummy.
 * Jika paket hanya berisi soal dummy atau merupakan paket standar dummy, paket dibuang.
 * Jika paket memiliki soal riil non-dummy, butir soal dummy di dalamnya dibersihkan.
 */
export function purgeDummySoalAndPackages(packages: any[]): { cleanedPackages: any[]; removedCount: number } {
  if (!Array.isArray(packages)) return { cleanedPackages: [], removedCount: 0 };
  let removedCount = 0;
  const cleanedPackages: any[] = [];

  packages.forEach(pkg => {
    if (isDummyBankSoalPackage(pkg)) {
      removedCount += Array.isArray(pkg.soalList) ? pkg.soalList.length : 1;
      return;
    }

    const rawSoal = Array.isArray(pkg.soalList) ? pkg.soalList : [];
    const filteredSoal = rawSoal.filter(s => {
      const isDum = isDummyQuestion(s);
      if (isDum) removedCount++;
      return !isDum;
    });

    cleanedPackages.push({
      ...pkg,
      jumlahSoal: filteredSoal.length,
      JumlahSoal: filteredSoal.length,
      soalList: filteredSoal,
      SoalJSON: JSON.stringify(filteredSoal)
    });
  });

  return { cleanedPackages, removedCount };
}

/**
 * Ekspor file Excel (.xlsx) Template Soal CBT dengan contoh isian rapi
 */
export function exportExcelTemplateSoal(mapel = 'Mata_Pelajaran', kelas = '1A') {
  const headers = [
    'No', 'Pertanyaan', 'Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D', 'Pilihan E',
    'Kunci Jawaban', 'Pembahasan', 'Bobot', 'Link Gambar (Opsional)'
  ];
  const ws = XLSX.utils.aoa_to_sheet([headers]);
  ws['!cols'] = [
    { wch: 6 }, { wch: 45 }, { wch: 22 }, { wch: 22 }, { wch: 22 }, { wch: 22 }, { wch: 22 },
    { wch: 15 }, { wch: 35 }, { wch: 10 }, { wch: 28 }
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'TEMPLATE_SOAL_CBT');
  const safeMapel = mapel.replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `Template_Soal_CBT_${safeMapel}_Kelas_${kelas}.xlsx`;
  XLSX.writeFile(wb, filename);
}

/**
 * Helper untuk memetakan array of objects (dari XLSX atau TSV/CSV) ke SoalPilihanGanda[]
 */
export function parseRowObjectsToSoal(rows: Record<string, any>[], defaultBobot = 5): SoalPilihanGanda[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const result: SoalPilihanGanda[] = [];

  rows.forEach((row, idx) => {
    let pertanyaan = '';
    let opsiA = '';
    let opsiB = '';
    let opsiC = '';
    let opsiD = '';
    let opsiE = '';
    let kunciRaw: any = '';
    let pembahasan = '';
    let gambar = '';
    let bobot = defaultBobot;
    let tingkatKesulitan = '';
    let stimulus = '';
    let kompetensi = '';
    let acakOpsi = '';
    let audioUrl = '';
    let kunciAlternatif = '';
    let statusSoal = 'Aktif';

    let soalId = '';
    let mapelId = '';
    let tipeVal = 'Pilihan Ganda';
    let parsedOptions: any[] = [];
    let isRequired = true;
    let mapelName = '';
    let temaModul = '';
    let subKe = '1';
    let kodeSubTugas = '';
    let topikSubTugas = '';
    let kelasName = '';

    for (const [rawKey, val] of Object.entries(row)) {
      const k = rawKey.trim().toLowerCase().replace(/[\s_\-]/g, '');
      const stringVal = String(val ?? '').trim();

      if (k === 'soalid' || k === 'detailsoalid' || k === 'idsoal') {
        soalId = stringVal;
      } else if (k === 'mapelid' || k === 'banksoalid' || k === 'ujianid' || k === 'examid') {
        mapelId = stringVal;
      } else if (k === 'tipe' || k === 'type' || k === 'tipesoal') {
        tipeVal = stringVal || 'Pilihan Ganda';
      } else if (k === 'options' || k === 'opsilist') {
        if (Array.isArray(val)) {
          parsedOptions = val;
        } else if (typeof val === 'string' && val.trim().length > 0) {
          try {
            parsedOptions = JSON.parse(val);
          } catch {
            parsedOptions = [];
          }
        }
        if (parsedOptions.length > 0 && typeof parsedOptions[0] === 'string') {
          opsiA = parsedOptions[0] || '';
          opsiB = parsedOptions[1] || '';
          opsiC = parsedOptions[2] || '';
          opsiD = parsedOptions[3] || '';
          opsiE = parsedOptions[4] || '';
        }
      } else if (k === 'correctanswer') {
        kunciRaw = val;
      } else if (k === 'isrequired' || k === 'wajib') {
        isRequired = String(val).toUpperCase() === 'TRUE' || val === true;
      } else if (k === 'mapel' || k === 'matapelajaran') {
        mapelName = stringVal;
      } else if (k === 'temamodul' || k === 'tema') {
        temaModul = stringVal;
      } else if (k === 'subke') {
        subKe = stringVal || '1';
      } else if (k === 'kodesubtugas' || k === 'kodesub') {
        kodeSubTugas = stringVal;
      } else if (k === 'topiksubtugas' || k === 'topik') {
        topikSubTugas = stringVal;
      } else if (k === 'kelas') {
        kelasName = stringVal;
      } else if (k === 'pertanyaan' || k === 'soal' || k === 'butirsoal' || k === 'tekssoal' || k.includes('pertanyaan') || k.includes('soal')) {
        pertanyaan = stringVal;
      } else if (k === 'pilihana' || k === 'opsia' || k === 'jawabana' || k === 'a' || k.endsWith('a')) {
        opsiA = stringVal;
      } else if (k === 'pilihanb' || k === 'opsib' || k === 'jawabanb' || k === 'b' || k.endsWith('b')) {
        opsiB = stringVal;
      } else if (k === 'pilihanc' || k === 'opsic' || k === 'jawabanc' || k === 'c' || k.endsWith('c')) {
        opsiC = stringVal;
      } else if (k === 'pilihand' || k === 'opsid' || k === 'jawaband' || k === 'd' || k.endsWith('d')) {
        opsiD = stringVal;
      } else if (k === 'pilihane' || k === 'opsie' || k === 'jawabane' || k === 'e' || k.endsWith('e')) {
        opsiE = stringVal;
      } else if (k === 'kunci' || k === 'kuncijawaban' || k === 'jawaban' || k === 'jawabanbenar' || k.includes('kunci')) {
        kunciRaw = stringVal;
      } else if (k === 'pembahasan' || k === 'penjelasan' || k === 'rasional' || k.includes('pembahasan')) {
        pembahasan = stringVal;
      } else if (k === 'gambar' || k === 'linkgambar' || k === 'image' || k === 'foto' || k === 'diagram' || k === 'urlgambar' || k === 'imageurl' || k === 'gambarurl' || k.includes('gambar') || k.includes('image')) {
        gambar = stringVal;
      } else if (k === 'bobot' || k === 'skor' || k === 'nilai' || k === 'poin') {
        const parsed = Number(stringVal);
        if (!isNaN(parsed) && parsed > 0) bobot = parsed;
      } else if (k === 'tingkatkesulitan' || k === 'kesulitan' || k === 'difficulty' || k === 'tingkatkesukaran') {
        tingkatKesulitan = stringVal;
      } else if (k === 'stimulus' || k === 'wacana' || k === 'konteks' || k === 'bacaan') {
        stimulus = stringVal;
      } else if (k === 'kompetensi' || k === 'kd' || k === 'cp' || k === 'tp' || k === 'capaianpembelajaran') {
        kompetensi = stringVal;
      } else if (k === 'acakopsi' || k === 'opsiacak') {
        acakOpsi = stringVal;
      } else if (k === 'audio' || k === 'audiourl' || k === 'linkaudio' || k === 'listening') {
        audioUrl = stringVal;
      } else if (k === 'kuncialternatif' || k === 'alternatif') {
        kunciAlternatif = stringVal;
      } else if (k === 'statussoal' || k === 'status') {
        statusSoal = stringVal;
      }
    }

    // Dukungan Soal Benar / Salah (True-False)
    const upperKunci = String(kunciRaw || '').toUpperCase().trim();
    if (upperKunci === 'BENAR' || upperKunci === 'TRUE' || upperKunci === 'B') {
      if (!opsiA && !opsiB) {
        opsiA = 'Benar';
        opsiB = 'Salah';
      }
      kunciRaw = 'A';
    } else if (upperKunci === 'SALAH' || upperKunci === 'FALSE' || upperKunci === 'S') {
      if (!opsiA && !opsiB) {
        opsiA = 'Benar';
        opsiB = 'Salah';
      }
      kunciRaw = 'B';
    }

    // Jika pertanyaan belum ketemu dari named key, cek value kolom terpanjang
    if (!pertanyaan) {
      const values = Object.values(row).map(v => String(v).trim()).filter(Boolean);
      const longest = values.reduce((a, b) => a.length > b.length ? a : b, '');
      if (longest && longest.length > 15) {
        pertanyaan = longest;
      }
    }

    // Normalisasi kunci jawaban
    let kunci: string = 'a';
    const cleanedKunci = String(kunciRaw || '').toUpperCase().replace(/[^A-E1-5]/g, '');
    if (cleanedKunci === 'A' || cleanedKunci === '1') kunci = 'a';
    else if (cleanedKunci === 'B' || cleanedKunci === '2') kunci = 'b';
    else if (cleanedKunci === 'C' || cleanedKunci === '3') kunci = 'c';
    else if (cleanedKunci === 'D' || cleanedKunci === '4') kunci = 'd';
    else if (cleanedKunci === 'E' || cleanedKunci === '5') kunci = 'e';
    else if (kunciRaw) kunci = String(kunciRaw);

    const hasContent = pertanyaan && (opsiA || opsiB || tipeVal === 'Esai' || tipeVal === 'JODOH' || tipeVal === 'BS' || parsedOptions.length > 0 || String(row.type || row.TIPE || '').toUpperCase() === 'ESAI');

    if (hasContent) {
      result.push({
        id: soalId || idx + 1,
        nomorSoal: idx + 1,
        NomorSoal: idx + 1,
        SOAL_ID: soalId || `Q-${String(idx + 1).padStart(6, '0')}`,
        MAPEL_ID: mapelId,
        TIPE: tipeVal,
        PERTANYAAN: pertanyaan,
        GAMBAR_URL: gambar,
        Options: parsedOptions.length > 0 ? parsedOptions : [opsiA, opsiB, opsiC, opsiD, opsiE].filter(Boolean),
        options: parsedOptions.length > 0 ? parsedOptions : [opsiA, opsiB, opsiC, opsiD, opsiE].filter(Boolean),
        CorrectAnswer: kunciRaw || kunci,
        correctAnswer: kunciRaw || kunci,
        IsRequired: isRequired,
        isRequired,
        BOBOT: bobot,
        MAPEL: mapelName,
        'tema Modul': temaModul,
        temaModul,
        'sub Ke': subKe,
        subKe,
        'kode Sub Tugas': kodeSubTugas,
        kodeSubTugas,
        'topik Sub Tugas': topikSubTugas,
        topikSubTugas,
        KELAS: kelasName,
        pertanyaan,
        tipe: tipeVal,
        opsi: {
          a: opsiA || (parsedOptions[0] ? String(parsedOptions[0]) : 'Pilihan A'),
          b: opsiB || (parsedOptions[1] ? String(parsedOptions[1]) : 'Pilihan B'),
          c: opsiC || (parsedOptions[2] ? String(parsedOptions[2]) : 'Pilihan C'),
          d: opsiD || (parsedOptions[3] ? String(parsedOptions[3]) : 'Pilihan D'),
          ...(opsiE || parsedOptions[4] ? { e: opsiE || String(parsedOptions[4]) } : {})
        },
        kunci,
        bobot,
        pembahasan,
        gambar: gambar || undefined,
        LinkGambar: gambar || undefined,
        tingkatKesulitan: tingkatKesulitan || undefined,
        stimulus: stimulus || undefined,
        kompetensi: kompetensi || undefined,
        acakOpsi: acakOpsi || undefined,
        audioUrl: audioUrl || undefined,
        kunciAlternatif: kunciAlternatif || undefined,
        statusSoal: statusSoal || 'Aktif'
      });
    }
  });

  return result;
}

/**
 * Parsing teks tab-delimited (hasil Copy-Paste tabel langsung dari sel Excel ke textarea)
 */
export function parseExcelPasteTable(tsvText: string, defaultBobot = 5): SoalPilihanGanda[] {
  if (!tsvText || !tsvText.trim()) return [];
  const lines = tsvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];

  const firstLineCols = lines[0].split('\t').map(c => c.trim());
  const isHeader = firstLineCols.some(c => /soal|pertanyaan|opsi|pilihan|kunci|jawaban/i.test(c));

  const headers = isHeader ? firstLineCols : [];
  const dataLines = isHeader ? lines.slice(1) : lines;

  const rows: Record<string, any>[] = [];
  dataLines.forEach((line) => {
    const cols = line.split('\t').map(c => c.trim());
    if (cols.length < 2) return;

    const rowObj: Record<string, any> = {};
    if (headers.length > 0) {
      headers.forEach((h, i) => {
        rowObj[h] = cols[i] || '';
      });
    } else {
      if (cols.length >= 6) {
        rowObj['no'] = cols[0];
        rowObj['pertanyaan'] = cols[1];
        rowObj['pilihan a'] = cols[2];
        rowObj['pilihan b'] = cols[3];
        rowObj['pilihan c'] = cols[4];
        rowObj['pilihan d'] = cols[5];
        if (cols.length >= 7) rowObj['kunci'] = cols[6];
        if (cols.length >= 8) rowObj['pembahasan'] = cols[7];
      } else if (cols.length >= 5) {
        rowObj['pertanyaan'] = cols[0];
        rowObj['pilihan a'] = cols[1];
        rowObj['pilihan b'] = cols[2];
        rowObj['pilihan c'] = cols[3];
        rowObj['pilihan d'] = cols[4];
        if (cols.length >= 6) rowObj['kunci'] = cols[5];
      }
    }
    rows.push(rowObj);
  });

  return parseRowObjectsToSoal(rows, defaultBobot);
}

/**
 * Parsing data file Excel (.xlsx / .xls / .csv) menjadi kumpulan SoalPilihanGanda[]
 */
export function parseExcelQuestions(data: ArrayBuffer | Uint8Array, defaultBobot = 5): SoalPilihanGanda[] {
  try {
    const workbook = XLSX.read(data, { type: 'array' });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) return [];
    
    const worksheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '', raw: false });
    
    return parseRowObjectsToSoal(rows, defaultBobot);
  } catch (err) {
    console.error('Error parsing Excel questions:', err);
    return [];
  }
}

/**
 * Mem-parsing teks butiran soal mentah (misalnya hasil ketikan dari Word / Notepad / WA / Copy-Paste Excel)
 * menjadi array SoalPilihanGanda yang siap dibundel menjadi Paket Soal.
 */
export function parseBulkQuestions(rawText: string, defaultBobot = 5): SoalPilihanGanda[] {
  if (!rawText || !rawText.trim()) return [];

  // Jika teks mengandung karakter tab ('\t'), kemungkinan besar disalin langsung dari sel Excel!
  if (rawText.includes('\t')) {
    const tableResult = parseExcelPasteTable(rawText, defaultBobot);
    if (tableResult.length > 0) {
      return tableResult;
    }
  }
  
  const text = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const lines = text.split('\n');
  const blocks: string[][] = [];
  let currentBlock: string[] = [];

  const isQuestionStart = (line: string) => {
    const trimmed = line.trim();
    return /^(?:(?:No\.?|Nomor)?\s*\d+[\.\)]|\(\d+\))\s+/i.test(trimmed);
  };

  for (const line of lines) {
    if (isQuestionStart(line) && currentBlock.length > 0) {
      blocks.push(currentBlock);
      currentBlock = [line];
    } else {
      currentBlock.push(line);
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  const rawBlocks = blocks.length > 0 ? blocks : text.split(/\n\s*\n/).map(b => b.split('\n'));
  const parsedSoal: SoalPilihanGanda[] = [];

  rawBlocks.forEach((blockLines, idx) => {
    const fullBlock = blockLines.join('\n').trim();
    if (!fullBlock) return;

    let pertanyaan = '';
    const opsi: { a: string; b: string; c: string; d: string; e?: string } = {
      a: '',
      b: '',
      c: '',
      d: ''
    };
    let kunci: 'a' | 'b' | 'c' | 'd' | 'e' = 'a';
    let pembahasan = '';
    let gambar = '';
    let bobot = defaultBobot;

    const bLines = fullBlock.split('\n').map(l => l.trim()).filter(Boolean);
    let collectingQuestion = true;

    for (const line of bLines) {
      const imgMatch = line.match(/^(?:\[?(?:Gambar|Image|Foto|Link\s*Gambar|Diagram)\]?\s*[:=\-]\s*|<img[^>]+src=["']([^"']+)["']|\((https?:\/\/[^\)]+\.(?:png|jpg|jpeg|gif|webp|svg)[^\)]*)\)|(https?:\/\/[^\s]+\.(?:png|jpg|jpeg|gif|webp|svg)))/i);
      if (imgMatch) {
        gambar = (imgMatch[1] || imgMatch[2] || imgMatch[3] || line.replace(/^(?:\[?(?:Gambar|Image|Foto|Link\s*Gambar|Diagram)\]?\s*[:=\-]\s*)/i, '')).trim();
        collectingQuestion = false;
        continue;
      }

      const keyMatch = line.match(/^(?:Kunci(?:\s*Jawaban)?|Jawaban|Ans(?:wer)?)\s*[:=\-]\s*([A-Ea-e])/i);
      if (keyMatch) {
        kunci = keyMatch[1].toLowerCase() as any;
        collectingQuestion = false;
        continue;
      }

      const pembMatch = line.match(/^(?:Pembahasan|Keterangan|Catatan|Rasional)\s*[:=\-]\s*(.*)$/i);
      if (pembMatch) {
        pembahasan = pembMatch[1] || '';
        collectingQuestion = false;
        continue;
      }

      const bobotMatch = line.match(/^(?:Bobot|Poin|Nilai)\s*[:=\-]\s*(\d+)/i);
      if (bobotMatch) {
        bobot = Number(bobotMatch[1]) || defaultBobot;
        collectingQuestion = false;
        continue;
      }

      const optMatch = line.match(/^[\(\[]?([A-Ea-e])[\)\]\.\:\-]\s+(.*)$/);
      if (optMatch) {
        const letter = optMatch[1].toLowerCase() as 'a' | 'b' | 'c' | 'd' | 'e';
        opsi[letter] = optMatch[2].trim();
        collectingQuestion = false;
        continue;
      }

      if (collectingQuestion) {
        const cleanedLine = line.replace(/^(?:(?:No\.?|Nomor)?\s*\d+[\.\)]|\(\d+\))\s*/i, '');
        pertanyaan += (pertanyaan ? ' ' : '') + cleanedLine;
      } else {
        if (pembahasan) {
          pembahasan += ' ' + line;
        }
      }
    }

    if (pertanyaan && (opsi.a || opsi.b)) {
      parsedSoal.push({
        id: idx + 1,
        pertanyaan: pertanyaan.trim(),
        tipe: 'Pilihan Ganda',
        opsi: {
          a: opsi.a || 'Pilihan A',
          b: opsi.b || 'Pilihan B',
          c: opsi.c || 'Pilihan C',
          d: opsi.d || 'Pilihan D',
          ...(opsi.e ? { e: opsi.e } : {})
        },
        kunci,
        bobot,
        pembahasan: pembahasan.trim(),
        gambar: gambar || undefined,
        LinkGambar: gambar || undefined
      });
    }
  });

  // Fitur Cerdas: Jika bobot belum diatur per soal (masih nilai default)
  // Hitung bobot otomatis berdasarkan total jumlah soal agar pas 100 poin (misal 20 soal -> 5, 30 soal -> 3.33, 25 soal -> 4)
  if (parsedSoal.length > 0 && defaultBobot === 5) {
    const hasCustomBobotInText = rawBlocks.some(b => b.some(l => /^(?:Bobot|Poin|Nilai)\s*[:=\-]/i.test(l)));
    if (!hasCustomBobotInText) {
      const smartWeight = calculateSmartWeight(parsedSoal.length, 100);
      parsedSoal.forEach(s => {
        s.bobot = smartWeight;
      });
    }
  }

  return parsedSoal;
}

/**
 * Menghasilkan kumpulan paket Bank Soal standar (hanya jika diminta secara eksplisit)
 */
export function generateStandardBankSoalPackages(): BankSoalPackage[] {
  return [];
}
