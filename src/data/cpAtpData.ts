/**
 * DATASET RESMI CAPAIAN PEMBELAJARAN (CP) & ALUR TUJUAN PEMBELAJARAN (ATP)
 * Berlandaskan Permendikdasmen No. 12/2024 & Keputusan Kepala BSKAP No. 032/H/KR/2024
 * Kurikulum Merdeka Pendidikan Formal & Pendidikan Kesetaraan (Paket A, Paket B, Paket C)
 */

export interface CpAtpItem {
  CpaID: string;
  Mapel: string;
  Fase: 'Fase A' | 'Fase B' | 'Fase C' | 'Fase D' | 'Fase E' | 'Fase F' | string;
  Elemen: string;
  CapaianPembelajaran: string;
  TujuanPembelajaran: string;
  AlurTujuan: string;
  Kelas: string;
  Semester: 'Ganjil' | 'Genap' | 'Ganjil / Genap';
  Jenjang?: string;
  AlokasiWaktuJP?: number;
  MateriPokok?: string;
}

export const OFFICIAL_CP_ATP_DATA: CpAtpItem[] = [];

/**
 * Helper untuk mengambil list CP & ATP berdasarkan filter
 */
export function getFilteredCpAtp(options?: {
  fase?: string;
  mapel?: string;
  kelas?: string;
  semester?: string;
  search?: string;
}): CpAtpItem[] {
  let list = [...OFFICIAL_CP_ATP_DATA];

  if (!options) return list;

  if (options.fase && options.fase !== 'SEMUA') {
    list = list.filter(i => i.Fase.toLowerCase() === options.fase!.toLowerCase());
  }

  if (options.mapel && options.mapel !== 'SEMUA') {
    list = list.filter(i => i.Mapel.toLowerCase().includes(options.mapel!.toLowerCase()));
  }

  if (options.kelas && options.kelas !== 'SEMUA') {
    list = list.filter(i => i.Kelas.toLowerCase().includes(options.kelas!.toLowerCase()));
  }

  if (options.semester && options.semester !== 'SEMUA') {
    list = list.filter(i => i.Semester.toLowerCase().includes(options.semester!.toLowerCase()));
  }

  if (options.search && options.search.trim() !== '') {
    const q = options.search.toLowerCase().trim();
    list = list.filter(i => 
      i.Mapel.toLowerCase().includes(q) ||
      i.Elemen.toLowerCase().includes(q) ||
      i.CapaianPembelajaran.toLowerCase().includes(q) ||
      i.TujuanPembelajaran.toLowerCase().includes(q) ||
      i.AlurTujuan.toLowerCase().includes(q) ||
      i.CpaID.toLowerCase().includes(q) ||
      (i.MateriPokok && i.MateriPokok.toLowerCase().includes(q))
    );
  }

  return list;
}

/**
 * Otomatis menentukan Fase berdasarkan Kelas atau Jenjang
 */
export function inferFaseFromKelasAndJenjang(kelasRaw?: string | number, jenjangRaw?: string): string {
  const kelasStr = String(kelasRaw || '').replace(/[^0-9]/g, '');
  const jenjangStr = String(jenjangRaw || '').toUpperCase();

  if (kelasStr === '1' || kelasStr === '2') return 'Fase A';
  if (kelasStr === '3' || kelasStr === '4') return 'Fase B';
  if (kelasStr === '5' || kelasStr === '6') return 'Fase C';
  if (kelasStr === '7' || kelasStr === '8' || kelasStr === '9') return 'Fase D';
  if (kelasStr === '10') return 'Fase E';
  if (kelasStr === '11' || kelasStr === '12') return 'Fase F';

  if (jenjangStr.includes('PAKET A') || jenjangStr === 'A' || jenjangStr.includes('SD')) {
    return (kelasStr === '5' || kelasStr === '6') ? 'Fase C' : 'Fase B';
  }
  if (jenjangStr.includes('PAKET B') || jenjangStr === 'B' || jenjangStr.includes('SMP')) {
    return 'Fase D';
  }
  if (jenjangStr.includes('PAKET C') || jenjangStr === 'C' || jenjangStr.includes('SMA') || jenjangStr.includes('SMK')) {
    return (kelasStr === '11' || kelasStr === '12') ? 'Fase F' : 'Fase E';
  }

  return 'Fase B';
}

/**
 * Otomatis mendeteksi Elemen CP berdasarkan Mata Pelajaran dan Judul / Materi
 */
export function inferElemenFromMapelAndTitle(mapelRaw: string, judulRaw: string, materiRaw?: string): string {
  const mapel = String(mapelRaw || '').toLowerCase();
  const text = `${judulRaw || ''} ${materiRaw || ''}`.toLowerCase();

  if (mapel.includes('matematika') || mapel.includes('mtk') || mapel.includes('mat')) {
    if (text.includes('bilangan') || text.includes('angka') || text.includes('cacah') || text.includes('pecahan') || text.includes('desimal') || text.includes('hitung') || text.includes('persen')) {
      return 'Bilangan & Operasi Hitung';
    }
    if (text.includes('geometri') || text.includes('bangun') || text.includes('ruang') || text.includes('datar') || text.includes('sudut') || text.includes('luas') || text.includes('keliling') || text.includes('ukur')) {
      return 'Geometri & Pengukuran';
    }
    if (text.includes('aljabar') || text.includes('variabel') || text.includes('persamaan') || text.includes('fungsi') || text.includes('pola')) {
      return 'Aljabar & Pemodelan';
    }
    if (text.includes('data') || text.includes('peluang') || text.includes('diagram') || text.includes('tabel') || text.includes('statistik')) {
      return 'Analisis Data & Peluang';
    }
    return 'Bilangan & Geometri';
  }

  if (mapel.includes('indonesia') || mapel.includes('indo') || mapel.includes('bin') || mapel.includes('bahasa')) {
    if (text.includes('simak') || text.includes('dengar') || text.includes('lisan') || text.includes('dongeng') || text.includes('cerita')) {
      return 'Menyimak';
    }
    if (text.includes('baca') || text.includes('memirsa') || text.includes('paragraf') || text.includes('teks') || text.includes('lho') || text.includes('observasi') || text.includes('narasi')) {
      return 'Membaca dan Memirsa';
    }
    if (text.includes('bicara') || text.includes('presentasi') || text.includes('dialog') || text.includes('wawancara') || text.includes('negosiasi') || text.includes('debat')) {
      return 'Berbicara dan Mempresentasikan';
    }
    if (text.includes('tulis') || text.includes('prosedur') || text.includes('surat') || text.includes('karangan') || text.includes('eyd') || text.includes('ejaan') || text.includes('puisi')) {
      return 'Menulis';
    }
    return 'Membaca, Memirsa & Menulis';
  }

  if (mapel.includes('ipas') || mapel.includes('ipa') || mapel.includes('sains')) {
    if (text.includes('tumbuhan') || text.includes('hewan') || text.includes('sel') || text.includes('tubuh') || text.includes('makhluk') || text.includes('ekosistem') || text.includes('hidup')) {
      return 'Pemahaman IPAS (Biologi & Lingkungan)';
    }
    if (text.includes('gaya') || text.includes('energi') || text.includes('gerak') || text.includes('listrik') || text.includes('magnet') || text.includes('panas') || text.includes('cahaya') || text.includes('materi')) {
      return 'Pemahaman IPAS (Fisika & Energi)';
    }
    if (text.includes('bumi') || text.includes('tata surya') || text.includes('cuaca') || text.includes('lingkungan') || text.includes('alam')) {
      return 'Pemahaman IPAS (Bumi & Antariksa)';
    }
    return 'Pemahaman IPAS & Keterampilan Proses';
  }

  if (mapel.includes('ips') || mapel.includes('sosial')) {
    if (text.includes('peta') || text.includes('wilayah') || text.includes('geografi') || text.includes('ruang') || text.includes('maritim')) {
      return 'Keruangan dan Konektivitas Antarruang';
    }
    if (text.includes('ekonomi') || text.includes('pasar') || text.includes('uang') || text.includes('produksi') || text.includes('konsumsi') || text.includes('jual')) {
      return 'Kegiatan Ekonomi & Kesejahteraan';
    }
    if (text.includes('sosial') || text.includes('budaya') || text.includes('masyarakat') || text.includes('interaksi') || text.includes('sejarah')) {
      return 'Interaksi Sosial & Keragaman Budaya';
    }
    return 'Pemahaman IPS & Kehidupan Bermasyarakat';
  }

  if (mapel.includes('pancasila') || mapel.includes('pkn') || mapel.includes('kewarganegaraan')) {
    if (text.includes('pancasila') || text.includes('garuda') || text.includes('sila') || text.includes('gotong royong')) {
      return 'Pancasila';
    }
    if (text.includes('uud') || text.includes('hukum') || text.includes('aturan') || text.includes('norma') || text.includes('hak') || text.includes('kewajiban')) {
      return 'Undang-Undang Dasar Negara Republik Indonesia 1945';
    }
    if (text.includes('bhinneka') || text.includes('ragam') || text.includes('toleransi') || text.includes('adat') || text.includes('budaya')) {
      return 'Bhinneka Tunggal Ika';
    }
    if (text.includes('nkri') || text.includes('persatuan') || text.includes('tanah air') || text.includes('wilayah') || text.includes('bangsa')) {
      return 'Negara Kesatuan Republik Indonesia (NKRI)';
    }
    return 'Pancasila & Norma Kebangsaan';
  }

  if (mapel.includes('inggris') || mapel.includes('english') || mapel.includes('ing')) {
    if (text.includes('speak') || text.includes('listen') || text.includes('dialog') || text.includes('conversation') || text.includes('greeting')) {
      return 'Listening & Speaking';
    }
    if (text.includes('read') || text.includes('view') || text.includes('text') || text.includes('narrative') || text.includes('descriptive')) {
      return 'Reading & Viewing';
    }
    if (text.includes('write') || text.includes('present') || text.includes('essay') || text.includes('letter')) {
      return 'Writing & Presenting';
    }
    return 'Interpersonal English Communication';
  }

  if (mapel.includes('informatika') || mapel.includes('komputer') || mapel.includes('tik') || mapel.includes('inf')) {
    if (text.includes('algoritma') || text.includes('komputasional') || text.includes('logika') || text.includes('sort') || text.includes('scratch')) {
      return 'Berpikir Komputasional (BK)';
    }
    if (text.includes('data') || text.includes('analisis') || text.includes('excel') || text.includes('tabel')) {
      return 'Analisis Data (AD)';
    }
    if (text.includes('python') || text.includes('koding') || text.includes('coding') || text.includes('program')) {
      return 'Algoritma & Pemrograman (AP)';
    }
    return 'Teknologi Informasi & Komunikasi (TIK)';
  }

  if (mapel.includes('agama') || mapel.includes('pai')) {
    return 'Al-Qur\'an Hadis, Akidah Akhlak & Budi Pekerti';
  }

  if (mapel.includes('seni') || mapel.includes('rupa') || mapel.includes('musik') || mapel.includes('prakarya')) {
    return 'Mengalami, Menciptakan & Merefleksikan Karya Seni';
  }

  if (mapel.includes('pjok') || mapel.includes('olahraga') || mapel.includes('jasmani')) {
    return 'Keterampilan Gerak & Pola Hidup Sehat';
  }

  return 'Pemahaman Konsep & Aplikasi Praktis';
}

/**
 * Menghasilkan rumusan Capaian Pembelajaran (CP) komprehensif berdasarkan modul
 */
export function synthesizeCapaianPembelajaran(
  mapel: string,
  elemen: string,
  judulModul: string,
  materiPokok: string,
  fase: string,
  kelas: string
): string {
  const cleanJudul = judulModul.replace(/^(Modul|Unit|Bab)\s*\d*[:.-]?\s*/i, '').trim();
  const cleanMateri = materiPokok ? materiPokok.replace(/[;]/g, ', ') : cleanJudul;

  return `Pada akhir ${fase} (${kelas}), peserta didik memiliki kemampuan dalam elemen ${elemen} untuk menguasai kompetensi dasar materi ${cleanJudul}. Peserta didik mampu mengidentifikasi konsep esensial, menganalisis hubungan antar gagasan (${cleanMateri}), memecahkan masalah kontekstual dalam kehidupan sehari-hari secara kritis, mandiri, dan bergotong royong sesuai prinsip Profil Pelajar Pancasila.`;
}

/**
 * Menghasilkan butir Tujuan Pembelajaran (TP 1, TP 2, TP 3, TP 4) dari topik & materi modul
 */
export function synthesizeTujuanPembelajaran(
  judulModul: string,
  unitRaw?: string,
  materiPokokRaw?: string
): string {
  const cleanJudul = judulModul.replace(/^(Modul|Unit|Bab)\s*\d*[:.-]?\s*/i, '').trim();
  let parts: string[] = [];

  if (materiPokokRaw && materiPokokRaw.trim() !== '') {
    parts = materiPokokRaw.split(/[,;\n]/).map(p => p.trim()).filter(p => p.length > 2);
  }

  if (parts.length < 2 && unitRaw && unitRaw.trim() !== '') {
    const unitParts = unitRaw.split(/[,;\n]/).map(u => u.trim()).filter(u => u.length > 2);
    parts.push(...unitParts);
  }

  if (parts.length === 0) {
    parts = [
      `Konsep dasar dan definisi ${cleanJudul}`,
      `Analisis dan prosedur penerapan ${cleanJudul}`,
      `Pemecahan masalah soal kontekstual ${cleanJudul}`,
      `Evaluasi dan penyajian hasil proyek ${cleanJudul}`
    ];
  }

  const tp1 = parts[0] ? `TP 1: Mengidentifikasi dan memahami konsep dasar ${parts[0]};` : `TP 1: Mengidentifikasi konsep dasar ${cleanJudul};`;
  const tp2 = parts[1] ? `TP 2: Menganalisis dan menguraikan keterkaitan ${parts[1]};` : `TP 2: Menerapkan prosedur pemecahan masalah ${cleanJudul};`;
  const tp3 = parts[2] ? `TP 3: Menyelesaikan masalah kontekstual terkait ${parts[2]};` : `TP 3: Mengembangkan solusi kreatif berbasis ${cleanJudul};`;
  const tp4 = parts[3] ? `TP 4: Mempresentasikan dan menyimpulkan hasil kajian ${parts[3]}.` : `TP 4: Merefleksikan dan menyajikan karya/laporan terkait ${cleanJudul}.`;

  return `${tp1} ${tp2} ${tp3} ${tp4}`;
}

/**
 * Menghasilkan Alur Tujuan Pembelajaran (ATP) berjenjang
 */
export function synthesizeAlurTujuan(
  judulModul: string,
  unitRaw?: string,
  materiPokokRaw?: string
): string {
  const cleanJudul = judulModul.replace(/^(Modul|Unit|Bab)\s*\d*[:.-]?\s*/i, '').trim();
  let parts: string[] = [];

  if (materiPokokRaw && materiPokokRaw.trim() !== '') {
    parts = materiPokokRaw.split(/[,;\n]/).map(p => p.trim()).filter(p => p.length > 2);
  }

  const p1 = parts[0] || `Eksplorasi Konsep ${cleanJudul}`;
  const p2 = parts[1] || `Investigasi & Analisis Komparatif`;
  const p3 = parts[2] || `Aplikasi Pemecahan Masalah Nyata`;
  const p4 = parts[3] || `Refleksi, Proyek Kolaboratif & Penilaian`;

  return `Tahap 1 (${p1}) -> Tahap 2 (${p2}) -> Tahap 3 (${p3}) -> Tahap 4 (${p4}).`;
}

/**
 * Mengubah 1 Item KURIKULUM_MODUL menjadi 1 Item CP_ATP terstruktur
 */
export function convertKurikulumModulToCpAtp(modul: any, index: number = 0): CpAtpItem {
  const mapel = String(modul.NamaMapel || modul.mataPelajaran || modul.mapel || 'Matematika').trim();
  const kodeMapel = String(modul.kodeMapel || modul.singkatan || modul.sing || 'MP').trim().toUpperCase();
  const kelasVal = String(modul.kelas || '4').replace(/[^0-9]/g, '') || '4';
  const jenjangVal = String(modul.Jenjang || modul.paket || 'A').trim();
  const judulModul = String(modul.judulModul || modul.temaModul || modul.nama || `Modul Pembelajaran ${index + 1}`).trim();
  const unit = String(modul.Unit || modul.babUnit || '').trim();
  const materiPokok = String(
    Array.isArray(modul.materiPokok) ? modul.materiPokok.join(', ') : (modul.materiPokok || modul.topikSubTugas || judulModul)
  ).trim();
  const semesterVal = String(modul.semester || (index % 2 === 0 ? 'Ganjil' : 'Genap')).trim();
  const noModul = modul.noModul || modul.modulNo || modul.modul || (index + 1);

  const fase = inferFaseFromKelasAndJenjang(kelasVal, jenjangVal);
  const faseCode = fase.replace(/\s+/g, '').toUpperCase();
  const elemen = inferElemenFromMapelAndTitle(mapel, judulModul, materiPokok);

  // Buat ID CpaID unik yang rapi
  const safeModulId = modul.kodeModul 
    ? `CP-${modul.kodeModul.replace(/[^a-zA-Z0-9_-]/g, '')}`
    : `CP-${kodeMapel}-${faseCode}-K${kelasVal}-M${noModul}`;

  const cpDeskripsi = synthesizeCapaianPembelajaran(mapel, elemen, judulModul, materiPokok, fase, `Kelas ${kelasVal}`);
  const tpDeskripsi = synthesizeTujuanPembelajaran(judulModul, unit, materiPokok);
  const atpDeskripsi = synthesizeAlurTujuan(judulModul, unit, materiPokok);

  return {
    CpaID: safeModulId,
    Mapel: mapel,
    Fase: fase,
    Elemen: elemen,
    CapaianPembelajaran: cpDeskripsi,
    TujuanPembelajaran: tpDeskripsi,
    AlurTujuan: atpDeskripsi,
    Kelas: `Kelas ${kelasVal}`,
    Semester: semesterVal.toLowerCase().includes('genap') || semesterVal === 'SM-II' ? 'Genap' : 'Ganjil',
    Jenjang: jenjangVal.toUpperCase().includes('A') ? 'SD / Paket A' : jenjangVal.toUpperCase().includes('B') ? 'SMP / Paket B' : 'SMA / Paket C',
    AlokasiWaktuJP: 36,
    MateriPokok: materiPokok || judulModul
  };
}

/**
 * Mengonversi seluruh daftar KURIKULUM_MODUL dan MASTER_SILABUS menjadi dataset resmi CP_ATP
 */
export function generateCpAtpListFromKurikulumModul(
  modulList: any[] = [],
  silabusList: any[] = []
): CpAtpItem[] {
  const result: CpAtpItem[] = [];
  const seenMap = new Set<string>();

  // 1. Prioritaskan Modul dari KURIKULUM_MODUL
  if (Array.isArray(modulList) && modulList.length > 0) {
    modulList.forEach((m, idx) => {
      const converted = convertKurikulumModulToCpAtp(m, idx);
      const key = `${converted.Mapel.toLowerCase()}-${converted.Kelas.toLowerCase()}-${converted.Elemen.toLowerCase()}-${converted.Semester.toLowerCase()}`;
      if (!seenMap.has(key)) {
        seenMap.add(key);
        result.push(converted);
      }
    });
  }

  // 2. Jika ada silabus tambahan yang belum tercakup di modul
  if (Array.isArray(silabusList) && silabusList.length > 0) {
    silabusList.forEach((s, idx) => {
      const mapel = String(s.NamaMapel || s.mataPelajaran || s.mapel || '').trim();
      const kelas = String(s.kelas || '4').replace(/[^0-9]/g, '') || '4';
      const tema = String(s.temaModul || s.topikSubTugas || '').trim();
      if (mapel && tema) {
        const key = `${mapel.toLowerCase()}-kelas ${kelas.toLowerCase()}-${tema.toLowerCase()}`;
        if (!seenMap.has(key)) {
          seenMap.add(key);
          const converted = convertKurikulumModulToCpAtp({
            NamaMapel: mapel,
            kodeMapel: s.kodeMapel || s.singkatan || 'MP',
            kelas: kelas,
            Jenjang: s.Jenjang || s.paket || 'A',
            judulModul: s.temaModul || s.topikSubTugas,
            Unit: s.subKe || 'Unit 1',
            materiPokok: s.topikSubTugas || s.temaModul,
            semester: s.semester || 'Ganjil',
            noModul: s.noModul || idx + 1
          }, result.length);
          result.push(converted);
        }
      }
    });
  }

  // 3. Gabungkan dengan OFFICIAL_CP_ATP_DATA sebagai standar bila belum ada
  OFFICIAL_CP_ATP_DATA.forEach(off => {
    const key = `${off.Mapel.toLowerCase()}-${off.Kelas.toLowerCase()}-${off.Elemen.toLowerCase()}-${off.Semester.toLowerCase()}`;
    if (!seenMap.has(key)) {
      seenMap.add(key);
      result.push(off);
    }
  });

  return result;
}

