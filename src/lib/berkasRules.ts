import { Student } from '../types';

export interface DocItemConfig {
  key: keyof Student | string;
  label: string;
  shortLabel: string;
  category: 'Identitas Siswa' | 'Identitas Pokok' | 'Identitas Orang Tua' | 'Riwayat Pendidikan' | 'Mutasi & Legalitas' | 'Administrasi Pendaftaran' | 'Pendukung Tambahan' | 'Dokumen Sosial & Keluarga';
  defaultRequired: boolean;
  color: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  description: string;
  iconName?: string;
}

export const STUDENT_DOC_CONFIGS: DocItemConfig[] = [
  {
    key: 'fotoUrl',
    label: '1. Pas Foto Siswa',
    shortLabel: 'Pas Foto',
    category: 'Identitas Siswa',
    defaultRequired: true,
    color: 'amber',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    badgeBorder: 'border-amber-200',
    description: 'Pas Foto resmi siswa berseragam rapi (3x4 atau 4x6)'
  },
  {
    key: 'aktaKelahiranUrl',
    label: '2. Akta Kelahiran',
    shortLabel: 'Akta',
    category: 'Identitas Pokok',
    defaultRequired: true,
    color: 'emerald',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    badgeBorder: 'border-emerald-200',
    description: 'Surat Akta Kelahiran resmi dari Dukcapil'
  },
  {
    key: 'kartuKeluargaUrl',
    label: '3. Kartu Keluarga',
    shortLabel: 'KK',
    category: 'Identitas Pokok',
    defaultRequired: true,
    color: 'indigo',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-700',
    badgeBorder: 'border-indigo-200',
    description: 'Kartu Keluarga terbaru yang memuat nama siswa'
  },
  {
    key: 'kiaUrl',
    label: '4. KIA / KTP Anak',
    shortLabel: 'KIA',
    category: 'Identitas Siswa',
    defaultRequired: false,
    color: 'blue',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    badgeBorder: 'border-blue-200',
    description: 'Kartu Identitas Anak (KIA) usia di bawah 17 tahun'
  },
  {
    key: 'ktpAyahUrl',
    label: '5. KTP Ayah Kandung',
    shortLabel: 'KTP Ayah',
    category: 'Identitas Orang Tua',
    defaultRequired: false,
    color: 'sky',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-700',
    badgeBorder: 'border-sky-200',
    description: 'KTP Asli / Scan Ayah Kandung (Cukup salah satu: KTP Ayah atau KTP Ibu; jika keduanya tidak ada, wajib KTP Wali)'
  },
  {
    key: 'ktpIbuUrl',
    label: '6. KTP Ibu Kandung',
    shortLabel: 'KTP Ibu',
    category: 'Identitas Orang Tua',
    defaultRequired: false,
    color: 'pink',
    badgeBg: 'bg-pink-50',
    badgeText: 'text-pink-700',
    badgeBorder: 'border-pink-200',
    description: 'KTP Asli / Scan Ibu Kandung (Cukup salah satu: KTP Ayah atau KTP Ibu; jika keduanya tidak ada, wajib KTP Wali)'
  },
  {
    key: 'ijazahUrl',
    label: '7. Ijazah',
    shortLabel: 'Ijazah',
    category: 'Riwayat Pendidikan',
    defaultRequired: false,
    color: 'purple',
    badgeBg: 'bg-purple-50',
    badgeText: 'text-purple-700',
    badgeBorder: 'border-purple-200',
    description: 'Scan Ijazah resmi/permanen jenjang sebelumnya — terpisah dari SKL (Wajib untuk Kelas 7-12)'
  },
  {
    key: 'ktpWaliUrl',
    label: '8. KTP Wali Murid',
    shortLabel: 'KTP Wali',
    category: 'Identitas Orang Tua',
    defaultRequired: false,
    color: 'amber',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    badgeBorder: 'border-amber-200',
    description: 'KTP Wali Murid (Wajib apabila KTP Ayah dan KTP Ibu dua-duanya tidak ada)'
  },
  {
    key: 'raporUrl',
    label: '9. Buku Rapor',
    shortLabel: 'Rapor',
    category: 'Riwayat Pendidikan',
    defaultRequired: false,
    color: 'cyan',
    badgeBg: 'bg-cyan-50',
    badgeText: 'text-cyan-700',
    badgeBorder: 'border-cyan-200',
    description: 'Scan / Foto lembar buku rapor semester terakhir'
  },
  {
    key: 'suratPindahUrl',
    label: '10. Surat Pindah',
    shortLabel: 'S.Pindah',
    category: 'Mutasi & Legalitas',
    defaultRequired: false,
    color: 'rose',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    badgeBorder: 'border-rose-200',
    description: 'Surat Keterangan Pindah/Mutasi resmi dari sekolah asal (Wajib jika status Belum Dapodik)'
  },
  {
    key: 'suKetUrl',
    label: '11. Surat Keterangan',
    shortLabel: 'SuKet',
    category: 'Pendukung Tambahan',
    defaultRequired: false,
    color: 'teal',
    badgeBg: 'bg-teal-50',
    badgeText: 'text-teal-700',
    badgeBorder: 'border-teal-200',
    description: 'KIP, KPS, PKH, Piagam Prestasi, atau Surat Keterangan Sekolah'
  },
  {
    key: 'suratDomisiliUrl',
    label: '12. Surat Domisili',
    shortLabel: 'S.Domisili',
    category: 'Identitas Pokok',
    defaultRequired: false,
    color: 'violet',
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-700',
    badgeBorder: 'border-violet-200',
    description: 'Surat Keterangan Domisili atau Kartu Indonesia Pintar'
  },
  {
    key: 'formPendaftaranUrl',
    label: '13. Form Pendaftaran',
    shortLabel: 'Form',
    category: 'Administrasi Pendaftaran',
    defaultRequired: false,
    color: 'blue',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    badgeBorder: 'border-blue-200',
    description: 'Formulir Pendaftaran Siswa Baru (Fisik / Digital Scan)'
  },
  {
    key: 'suratPernyataanUrl',
    label: '14. Surat Pernyataan',
    shortLabel: 'S.Pernyataan',
    category: 'Administrasi Pendaftaran',
    defaultRequired: false,
    color: 'emerald',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    badgeBorder: 'border-emerald-200',
    description: 'Surat Pernyataan Tata Tertib & Ketaatan Orang Tua / Siswa'
  },
  {
    key: 'suratKesanggupanUrl',
    label: '15. Surat Kesanggupan',
    shortLabel: 'S.Kesanggupan',
    category: 'Administrasi Pendaftaran',
    defaultRequired: false,
    color: 'amber',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-700',
    badgeBorder: 'border-amber-200',
    description: 'Surat Kesanggupan Pembiayaan & Keikutsertaan KBM Siswa'
  },
  {
    key: 'berkasLainnyaUrl',
    label: '16. Berkas Lainnya',
    shortLabel: 'Berkas Lain',
    category: 'Pendukung Tambahan',
    defaultRequired: false,
    color: 'purple',
    badgeBg: 'bg-purple-50',
    badgeText: 'text-purple-700',
    badgeBorder: 'border-purple-200',
    description: 'Dokumen lampiran tambahan, piagam penghargaan, atau berkas medis'
  },
  {
    key: 'sklUrl',
    label: '17. Surat Keterangan Lulus',
    shortLabel: 'SKL',
    category: 'Riwayat Pendidikan',
    defaultRequired: false,
    color: 'sky',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-700',
    badgeBorder: 'border-sky-200',
    description: 'Surat Keterangan Lulus sementara sebelum Ijazah resmi terbit (terpisah dari Ijazah)'
  }
];

export const STUDENT_SUPPORT_DOC_CONFIGS: DocItemConfig[] = [
  {
    key: 'sktmUrl',
    label: 'S1. Surat Keterangan Tidak Mampu',
    shortLabel: 'SKTM',
    category: 'Dokumen Sosial & Keluarga',
    defaultRequired: false,
    color: 'emerald',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    badgeBorder: 'border-emerald-200',
    description: 'SKTM dari Kelurahan/RT/RW untuk pengajuan keringanan biaya, santunan, atau bansos'
  },
  {
    key: 'kartuKjpUrl',
    label: 'S2. Kartu KJP Plus',
    shortLabel: 'Kartu KJP',
    category: 'Dokumen Sosial & Keluarga',
    defaultRequired: false,
    color: 'sky',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-700',
    badgeBorder: 'border-sky-200',
    description: 'Scan/foto Kartu Jakarta Pintar (KJP Plus) milik siswa penerima'
  },
  {
    key: 'bukuRekeningKjpUrl',
    label: 'S3. Buku Rekening KJP Bank DKI',
    shortLabel: 'Rek. KJP',
    category: 'Dokumen Sosial & Keluarga',
    defaultRequired: false,
    color: 'indigo',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-700',
    badgeBorder: 'border-indigo-200',
    description: 'Scan halaman identitas Buku Tabungan Bank DKI untuk KJP Plus siswa'
  },
  {
    key: 'suratKematianAyahUrl',
    label: 'S4. Akta Kematian Ayah',
    shortLabel: 'S.Kematian Ayah',
    category: 'Dokumen Sosial & Keluarga',
    defaultRequired: false,
    color: 'rose',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    badgeBorder: 'border-rose-200',
    description: 'Akta atau Surat Keterangan Kematian Ayah (untuk validasi data yatim & santunan)'
  },
  {
    key: 'suratKematianIbuUrl',
    label: 'S5. Akta Kematian Ibu',
    shortLabel: 'S.Kematian Ibu',
    category: 'Dokumen Sosial & Keluarga',
    defaultRequired: false,
    color: 'pink',
    badgeBg: 'bg-pink-50',
    badgeText: 'text-pink-700',
    badgeBorder: 'border-pink-200',
    description: 'Akta atau Surat Keterangan Kematian Ibu (untuk validasi data piatu & santunan)'
  }
];

export function isAyahDeceased(student?: Partial<Student> | null): boolean {
  if (!student) return false;
  const sAyah = String(student.statusAyah || (student as any)['StatusAyah'] || '').trim().toLowerCase();
  const sYatim = String(student.statusYatim || (student as any)['StatusYatim'] || (student as any)['Yatim/Piatu'] || '').trim().toLowerCase();
  return sAyah === 'meninggal' || sAyah === 'almarhum' || sAyah.includes('wafat') || sYatim === 'yatim' || sYatim === 'yatim piatu';
}

export function isIbuDeceased(student?: Partial<Student> | null): boolean {
  if (!student) return false;
  const sIbu = String(student.statusIbu || (student as any)['StatusIbu'] || '').trim().toLowerCase();
  const sYatim = String(student.statusYatim || (student as any)['StatusYatim'] || (student as any)['Yatim/Piatu'] || '').trim().toLowerCase();
  return sIbu === 'meninggal' || sIbu === 'almarhumah' || sIbu.includes('wafat') || sYatim === 'piatu' || sYatim === 'yatim piatu';
}

export function hasNoParents(student?: Partial<Student> | null): boolean {
  if (!student) return false;
  const ayahDead = isAyahDeceased(student);
  const ibuDead = isIbuDeceased(student);
  if (ayahDead && ibuDead) return true;
  const sYatim = String(student.statusYatim || (student as any)['StatusYatim'] || (student as any)['Yatim/Piatu'] || '').trim().toLowerCase();
  if (sYatim.includes('yatim') && sYatim.includes('piatu')) return true;
  const ayahNama = String(student.namaAyah || (student as any).NamaAyah || '').trim();
  const ibuNama = String(student.namaIbu || (student as any).NamaIbu || '').trim();
  const noAyahNama = !ayahNama || ayahNama === '-' || ayahNama.toLowerCase() === 'almarhum';
  const noIbuNama = !ibuNama || ibuNama === '-' || ibuNama.toLowerCase() === 'almarhumah';
  const waliNama = String((student as any).namaWali || (student as any).NamaWali || '').trim();
  if (noAyahNama && noIbuNama && (ayahDead || ibuDead || (waliNama !== '' && waliNama !== '-'))) {
    return true;
  }
  return false;
}

export function isGrade7To12(studentClass?: string): boolean {
  if (!studentClass) return false;
  const s = String(studentClass).trim().toUpperCase();
  if (/\b(VII|VIII|IX|X|XI|XII)\b/.test(s)) return true;
  if (s.includes('SMP') || s.includes('MTS') || s.includes('SMA') || s.includes('SMK') || s.includes('MA')) return true;
  const match = s.match(/\b(7|8|9|10|11|12)\b/) || s.match(/^([7-9]|1[0-2])/);
  if (match) {
    const num = parseInt(match[1], 10);
    return num >= 7 && num <= 12;
  }
  const digits = s.replace(/[^0-9]/g, '');
  if (digits) {
    const num = parseInt(digits, 10);
    if (num >= 7 && num <= 12) return true;
  }
  return false;
}

export function isStudentBelumDapodik(student?: Partial<Student> | null): boolean {
  if (!student) return false;
  const rawStatus = String(
    student.status ||
    (student as any).Status ||
    (student as any)['Status Terbaru'] ||
    ''
  ).trim().toLowerCase();

  if (
    rawStatus === 'belum' ||
    rawStatus === 'pending' ||
    rawStatus.includes('belum dapodik') ||
    rawStatus.includes('belum masuk dapodik') ||
    rawStatus.includes('belum terdata') ||
    rawStatus.includes('non-dapodik') ||
    rawStatus.includes('nondapodik')
  ) {
    return true;
  }

  const rawDapodikStatus = String(
    (student as any).statusDapodik ||
    (student as any).StatusDapodik ||
    (student as any).dapodikStatus ||
    (student as any).DapodikStatus ||
    (student as any).ketDapodik ||
    (student as any).keteranganDapodik ||
    ''
  ).trim().toLowerCase();

  if (
    rawDapodikStatus &&
    (rawDapodikStatus === 'belum' ||
      rawDapodikStatus.includes('belum dapodik') ||
      rawDapodikStatus.includes('belum masuk') ||
      rawDapodikStatus.includes('belum terdata') ||
      rawDapodikStatus.includes('non-dapodik') ||
      rawDapodikStatus.includes('nondapodik'))
  ) {
    return true;
  }

  return false;
}

export function getStudentDocRequirement(docKey: string, student: Student): { 
  required: boolean; 
  ruleLabel: string; 
  reason: string; 
  badgeType: 'mandatory' | 'conditional' | 'optional' 
} {
  switch (docKey) {
    case 'fotoUrl':
      return {
        required: true,
        ruleLabel: 'Wajib Ada',
        reason: 'Wajib ada untuk verifikasi profil resmi siswa',
        badgeType: 'mandatory'
      };
    case 'aktaKelahiranUrl':
      return {
        required: true,
        ruleLabel: 'Wajib Ada',
        reason: 'Wajib ada untuk validasi identitas pokok & NIK Dukcapil',
        badgeType: 'mandatory'
      };
    case 'kartuKeluargaUrl':
      return {
        required: true,
        ruleLabel: 'Wajib Ada',
        reason: 'Wajib ada untuk verifikasi nomor KK & susunan keluarga',
        badgeType: 'mandatory'
      };
    case 'ktpAyahUrl': {
      const noParents = hasNoParents(student);
      const ayahDead = isAyahDeceased(student) || noParents;
      const hasAyah = hasStudentDocValue(student, 'ktpAyahUrl');
      const hasIbu = hasStudentDocValue(student, 'ktpIbuUrl');
      const hasWali = hasStudentDocValue(student, 'ktpWaliUrl');

      if (hasAyah) {
        return {
          required: true,
          ruleLabel: 'Wajib Salah Satu (Ada)',
          reason: 'Sudah terpenuhi oleh KTP Ayah (cukup salah satu saja)',
          badgeType: 'conditional'
        };
      }
      if (ayahDead) {
        return {
          required: false,
          ruleLabel: noParents ? 'Tidak Wajib' : 'Tidak Wajib (Almarhum)',
          reason: 'Ayah telah almarhum / tidak ada',
          badgeType: 'optional'
        };
      }
      if (hasIbu) {
        return {
          required: false,
          ruleLabel: 'Opsional (KTP Ibu Ada)',
          reason: 'Sudah aman karena KTP Ibu sudah terisi (cukup salah satu saja)',
          badgeType: 'optional'
        };
      }
      if (hasWali) {
        return {
          required: false,
          ruleLabel: 'Opsional (KTP Wali Ada)',
          reason: 'Sudah terpenuhi oleh KTP Wali (KTP Ayah & Ibu tidak ada)',
          badgeType: 'optional'
        };
      }
      return {
        required: false,
        ruleLabel: 'Opsional (Salah Satu)',
        reason: 'Cukup salah satu KTP Ayah atau KTP Ibu; jika keduanya tidak ada, wajib KTP Wali',
        badgeType: 'optional'
      };
    }
    case 'ktpIbuUrl': {
      const noParents = hasNoParents(student);
      const ibuDead = isIbuDeceased(student) || noParents;
      const hasAyah = hasStudentDocValue(student, 'ktpAyahUrl');
      const hasIbu = hasStudentDocValue(student, 'ktpIbuUrl');
      const hasWali = hasStudentDocValue(student, 'ktpWaliUrl');

      if (hasAyah) {
        return {
          required: false,
          ruleLabel: hasIbu ? 'Pelengkap (KTP Ayah Ada)' : 'Opsional (KTP Ayah Ada)',
          reason: 'Sudah aman karena KTP Ayah sudah terisi (cukup salah satu saja)',
          badgeType: 'optional'
        };
      }
      if (hasIbu) {
        return {
          required: true,
          ruleLabel: 'Wajib Salah Satu (Ada)',
          reason: 'Sudah terpenuhi oleh KTP Ibu (cukup salah satu saja)',
          badgeType: 'conditional'
        };
      }
      if (ibuDead) {
        return {
          required: false,
          ruleLabel: noParents ? 'Tidak Wajib' : 'Tidak Wajib (Almarhumah)',
          reason: 'Ibu telah almarhumah / tidak ada',
          badgeType: 'optional'
        };
      }
      if (hasWali) {
        return {
          required: false,
          ruleLabel: 'Opsional (KTP Wali Ada)',
          reason: 'Sudah terpenuhi oleh KTP Wali (KTP Ayah & Ibu tidak ada)',
          badgeType: 'optional'
        };
      }
      return {
        required: false,
        ruleLabel: 'Opsional (Salah Satu)',
        reason: 'Cukup salah satu KTP Ayah atau KTP Ibu; jika keduanya tidak ada, wajib KTP Wali',
        badgeType: 'optional'
      };
    }
    case 'ijazahUrl': {
      const is7to12 = isGrade7To12(student.class);
      const hasIjazah = hasStudentDocValue(student, 'ijazahUrl');
      const hasSkl = hasStudentDocValue(student, 'sklUrl');
      return {
        required: is7to12,
        ruleLabel: is7to12 ? 'Wajib (Kelas 7-12)' : 'Tidak Wajib (SD)',
        reason: is7to12
          ? (!hasIjazah && hasSkl
              ? 'SKL sementara sudah ada, namun Ijazah resmi tetap wajib dilengkapi untuk Kelas 7-12'
              : 'Wajib ada Ijazah resmi jenjang sebelumnya untuk siswa Kelas 7-12 (SMP/SMA/SMK)')
          : 'Tidak wajib untuk jenjang SD (Kelas 1-6)',
        badgeType: 'conditional'
      };
    }
    case 'sklUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib (Sementara)',
        reason: 'Surat Keterangan Lulus sementara sebelum Ijazah resmi terbit (terpisah dari Ijazah)',
        badgeType: 'optional'
      };
    case 'ktpWaliUrl': {
      const noParents = hasNoParents(student);
      const hasAyah = hasStudentDocValue(student, 'ktpAyahUrl');
      const hasIbu = hasStudentDocValue(student, 'ktpIbuUrl');
      if (hasAyah || hasIbu) {
        return {
          required: false,
          ruleLabel: 'Tidak Wajib',
          reason: 'Sudah aman karena KTP Ayah / KTP Ibu sudah terisi',
          badgeType: 'optional'
        };
      }
      return {
        required: true,
        ruleLabel: noParents ? 'Wajib (Tanpa Ayah & Ibu)' : 'Wajib (KTP Ortu Kosong)',
        reason: noParents
          ? 'Wajib ada karena tidak ada Ayah maupun Ibu'
          : 'Wajib diunggah karena KTP Ayah dan KTP Ibu dua-duanya tidak ada',
        badgeType: 'conditional'
      };
    }
    case 'kiaUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Kartu Identitas Anak (Opsional)',
        badgeType: 'optional'
      };
    case 'raporUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Buku Rapor / Lembar Nilai (Opsional)',
        badgeType: 'optional'
      };
    case 'suratPindahUrl': {
      const belumDapodik = isStudentBelumDapodik(student);
      return {
        required: belumDapodik,
        ruleLabel: belumDapodik ? 'Wajib (Belum Dapodik)' : 'Tidak Wajib',
        reason: belumDapodik
          ? 'Wajib diunggah karena status siswa Belum Masuk Dapodik'
          : 'Surat Pindah / Mutasi (Wajib jika status Belum Dapodik)',
        badgeType: belumDapodik ? 'conditional' : 'optional'
      };
    }
    case 'suKetUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Surat Keterangan / KIP / PIP / Prestasi (Opsional)',
        badgeType: 'optional'
      };
    case 'suratDomisiliUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Surat Domisili / Surat Keterangan Tempat Tinggal (Opsional)',
        badgeType: 'optional'
      };
    case 'formPendaftaranUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Formulir Pendaftaran Siswa (Opsional)',
        badgeType: 'optional'
      };
    case 'suratPernyataanUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Surat Pernyataan Orang Tua / Siswa (Opsional)',
        badgeType: 'optional'
      };
    case 'suratKesanggupanUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Surat Kesanggupan Pembiayaan & KBM (Opsional)',
        badgeType: 'optional'
      };
    case 'berkasLainnyaUrl':
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Berkas Tambahan / Dokumen Lainnya (Opsional)',
        badgeType: 'optional'
      };
    default:
      return {
        required: false,
        ruleLabel: 'Tidak Wajib',
        reason: 'Berkas Tambahan Lainnya (Opsional)',
        badgeType: 'optional'
      };
  }
}

export function getSupportDocRequirement(docKey: string, student: Student): {
  required: boolean;
  ruleLabel: string;
  reason: string;
  badgeType: 'mandatory' | 'conditional' | 'optional';
} {
  const isKjp = Boolean(
    student.penerimaKjp === true ||
    student.isKjp === true ||
    String(student.penerimaKjp || student.PenerimaKJP || '').toLowerCase() === 'ya'
  );
  const isPip = Boolean(
    student.penerimaPip === true ||
    student.isPip === true ||
    String(student.penerimaPip || student.PenerimaPIP || '').toLowerCase() === 'ya'
  );

  switch (docKey) {
    case 'sktmUrl':
      return {
        required: false,
        ruleLabel: isKjp || isPip ? 'Disarankan (Bansos/KJP)' : 'Opsional (Sosial)',
        reason: 'Melengkapi berkas keringanan biaya atau verifikasi keluarga kurang mampu (Sheet SISWA: SKTMUrl)',
        badgeType: isKjp || isPip ? 'conditional' : 'optional'
      };
    case 'kartuKjpUrl':
      return {
        required: false,
        ruleLabel: isKjp ? 'Disarankan (Penerima KJP)' : 'Opsional (KJP)',
        reason: isKjp
          ? 'Siswa tercatat sebagai penerima KJP Plus — unggah foto Kartu KJP bila sudah tersedia'
          : 'Khusus siswa penerima bantuan Kartu Jakarta Pintar (KJP Plus)',
        badgeType: isKjp ? 'conditional' : 'optional'
      };
    case 'bukuRekeningKjpUrl':
      return {
        required: false,
        ruleLabel: isKjp ? 'Disarankan (Penerima KJP)' : 'Opsional (KJP)',
        reason: isKjp
          ? 'Siswa tercatat sebagai penerima KJP Plus — unggah foto halaman depan Buku Rekening Bank DKI'
          : 'Scan halaman depan Buku Rekening Bank DKI KJP Plus',
        badgeType: isKjp ? 'conditional' : 'optional'
      };
    case 'suratKematianAyahUrl': {
      const ayahDead = isAyahDeceased(student);
      return {
        required: false,
        ruleLabel: ayahDead ? 'Disarankan (Ayah Almarhum)' : 'Opsional (Khusus Yatim)',
        reason: ayahDead
          ? 'Status Ayah tercatat Almarhum — unggah Akta/Surat Kematian Ayah untuk validasi data yatim & santunan'
          : 'Diperlukan hanya apabila Ayah telah meninggal dunia',
        badgeType: ayahDead ? 'conditional' : 'optional'
      };
    }
    case 'suratKematianIbuUrl': {
      const ibuDead = isIbuDeceased(student);
      return {
        required: false,
        ruleLabel: ibuDead ? 'Disarankan (Ibu Almarhumah)' : 'Opsional (Khusus Piatu)',
        reason: ibuDead
          ? 'Status Ibu tercatat Almarhumah — unggah Akta/Surat Kematian Ibu untuk validasi data piatu & santunan'
          : 'Diperlukan hanya apabila Ibu telah meninggal dunia',
        badgeType: ibuDead ? 'conditional' : 'optional'
      };
    }
    default:
      return {
        required: false,
        ruleLabel: 'Opsional',
        reason: 'Dokumen pendukung sosial & keluarga',
        badgeType: 'optional'
      };
  }
}

export const DOC_KEY_TO_SHEET_COLUMN: Record<string, string> = {
  fotoUrl: 'PasFoto',
  pasFoto: 'PasFoto',
  Foto: 'PasFoto',
  foto: 'PasFoto',
  aktaKelahiranUrl: 'AktaKelahiran',
  kartuKeluargaUrl: 'KartuKeluarga',
  kiaUrl: 'KIA',
  ktpAyahUrl: 'KTPAyah',
  ktpIbuUrl: 'KTPIbu',
  ijazahUrl: 'Ijazah',
  sklUrl: 'SKL',
  ktpWaliUrl: 'KTPWali',
  raporUrl: 'Rapor',
  suratPindahUrl: 'SuratPindah',
  suKetUrl: 'SuratKeterangan',
  suratKeteranganLulusUrl: 'SKL',
  suratDomisiliUrl: 'SuratDomisili',
  formPendaftaranUrl: 'FormPendaftaran',
  suratPernyataanUrl: 'SPernyataan',
  suratKesanggupanUrl: 'SKesanggupan',
  berkasLainnyaUrl: 'BerkasLainnya',
  sktmUrl: 'SKTMUrl',
  kartuKjpUrl: 'KartuKJPUrl',
  bukuRekeningKjpUrl: 'BukuRekeningKJPUrl',
  suratKematianAyahUrl: 'SuratKematianAyahUrl',
  suratKematianIbuUrl: 'SuratKematianIbuUrl',
};

export const SHEET_COLUMN_TO_DOC_KEY: Record<string, string> = {
  PasFoto: 'fotoUrl',
  AktaKelahiran: 'aktaKelahiranUrl',
  KartuKeluarga: 'kartuKeluargaUrl',
  KIA: 'kiaUrl',
  KTPAyah: 'ktpAyahUrl',
  KTPIbu: 'ktpIbuUrl',
  Ijazah: 'ijazahUrl',
  SKL: 'sklUrl',
  KTPWali: 'ktpWaliUrl',
  Rapor: 'raporUrl',
  SuratPindah: 'suratPindahUrl',
  SuratKeterangan: 'suKetUrl',
  SuratDomisili: 'suratDomisiliUrl',
  FormPendaftaran: 'formPendaftaranUrl',
  SPernyataan: 'suratPernyataanUrl',
  SKesanggupan: 'suratKesanggupanUrl',
  BerkasLainnya: 'berkasLainnyaUrl',
  SKTMUrl: 'sktmUrl',
  KartuKJPUrl: 'kartuKjpUrl',
  BukuRekeningKJPUrl: 'bukuRekeningKjpUrl',
  BukuRekeningKJP: 'bukuRekeningKjpUrl',
  SuratKematianAyahUrl: 'suratKematianAyahUrl',
  SuratKematianIbuUrl: 'suratKematianIbuUrl',
};

export function getStudentDocValue(student: Student, docKey: keyof Student | string): string {
  if (!student) return '';
  const val = (student as any)[docKey];
  if (val && typeof val === 'string' && val.trim() !== '') return val.trim();

  switch (docKey) {
    case 'fotoUrl':
    case 'pasFoto':
    case 'PasFoto':
      return (
        student.fotoUrl ||
        student.pasFoto ||
        (student as any).PasFoto ||
        (student as any).foto ||
        (student as any).Foto ||
        (student as any)['Pas Foto'] ||
        (student as any)['Pas_Foto'] ||
        (student as any)['Foto Siswa'] ||
        (student as any)['FotoSiswa'] ||
        ''
      );
    case 'aktaKelahiranUrl':
    case 'AktaKelahiran':
      return student.aktaKelahiranUrl || student.akteUrl || (student as any).AktaKelahiran || (student as any).Akte || (student as any)['Akta Kelahiran'] || (student as any)['Akta'] || '';
    case 'kartuKeluargaUrl':
    case 'KartuKeluarga':
      return student.kartuKeluargaUrl || student.kkUrl || (student as any).KartuKeluarga || (student as any).KK || (student as any)['Kartu Keluarga'] || '';
    case 'kiaUrl':
    case 'KIA':
      return student.kiaUrl || student.ktpAnakUrl || (student as any).KIA || (student as any)['KTP Anak'] || (student as any)['Kartu Identitas Anak'] || '';
    case 'ktpAyahUrl':
    case 'KTPAyah':
      return student.ktpAyahUrl || (student as any).KTPAyah || (student as any)['KTP Ayah'] || (student as any).ktpAyah || '';
    case 'ktpIbuUrl':
    case 'KTPIbu':
      return student.ktpIbuUrl || (student as any).KTPIbu || (student as any)['KTP Ibu'] || (student as any).ktpIbu || '';
    case 'ijazahUrl':
    case 'Ijazah':
      return student.ijazahUrl || (student as any).Ijazah || (student as any)['Ijazah'] || (student as any).linkIjazah || '';
    case 'sklUrl':
    case 'SKL':
      return (student as any).sklUrl || (student as any).SKL || (student as any).skl || (student as any)['Surat Keterangan Lulus'] || (student as any).suratKeteranganLulusUrl || '';
    case 'ktpWaliUrl':
    case 'KTPWali':
      return student.ktpWaliUrl || (student as any).KTPWali || (student as any)['KTP Wali'] || (student as any).ktpWali || '';
    case 'raporUrl':
    case 'Rapor':
      return student.raporUrl || student.rapotUrl || (student as any).Rapor || (student as any).Rapot || (student as any)['Buku Rapor'] || '';
    case 'suratPindahUrl':
    case 'SuratPindah':
      return student.suratPindahUrl || (student as any).SuratPindah || (student as any)['S.Pindah'] || (student as any).SPindah || (student as any)['Surat Pindah'] || (student as any).suratPindah || '';
    case 'suKetUrl':
    case 'SuratKeterangan':
      return student.suKetUrl || (student as any).SuratKeterangan || (student as any).suKet || (student as any).SuKet || (student as any)['Surat Keterangan'] || student.dokumenLainUrl || student.berkasUrl || (student as any).suket || '';
    case 'suratDomisiliUrl':
    case 'SuratDomisili':
      return student.suratDomisiliUrl || (student as any).SuratDomisili || (student as any)['S.Domisili'] || (student as any).SDomisili || (student as any)['Surat Domisili'] || (student as any).domisili || student.kipUrl || '';
    case 'formPendaftaranUrl':
      return student.formPendaftaranUrl || student.formUrl || (student as any).FormPendaftaran || (student as any).Form || (student as any)['Form Pendaftaran'] || '';
    case 'suratPernyataanUrl':
      return student.suratPernyataanUrl || student.sPernyataanUrl || student.pernyataanUrl || (student as any).SPernyataan || (student as any)['S.Pernyataan'] || (student as any)['Surat Pernyataan'] || '';
    case 'suratKesanggupanUrl':
      return student.suratKesanggupanUrl || student.sKesanggupanUrl || student.kesanggupanUrl || (student as any).SKesanggupan || (student as any)['S.Kesanggupan'] || (student as any)['Surat Kesanggupan'] || '';
    case 'berkasLainnyaUrl':
      return student.berkasLainnyaUrl || (student as any).BerkasLainnya || (student as any)['Berkas Lainnya'] || (student as any).berkasLainnya || '';
    case 'sktmUrl':
    case 'SKTMUrl':
      return student.sktmUrl || (student as any).SKTMUrl || (student as any).sktm || (student as any).SKTM || '';
    case 'kartuKjpUrl':
    case 'KartuKJPUrl':
      return student.kartuKjpUrl || (student as any).KartuKJPUrl || (student as any).KartuKJP || (student as any)['Kartu KJP'] || '';
    case 'bukuRekeningKjpUrl':
    case 'BukuRekeningKJPUrl':
    case 'BukuRekeningKJP':
      return student.bukuRekeningKjpUrl || (student as any).BukuRekeningKJPUrl || (student as any).BukuRekeningKJP || (student as any)['Buku Rekening KJP'] || '';
    case 'suratKematianAyahUrl':
    case 'SuratKematianAyahUrl':
      return student.suratKematianAyahUrl || (student as any).SuratKematianAyahUrl || (student as any).SuratKematianAyah || (student as any)['Surat Kematian Ayah'] || '';
    case 'suratKematianIbuUrl':
    case 'SuratKematianIbuUrl':
      return student.suratKematianIbuUrl || (student as any).SuratKematianIbuUrl || (student as any).SuratKematianIbu || (student as any)['Surat Kematian Ibu'] || '';
    default:
      return '';
  }
}

const EMPTY_DOC_PLACEHOLDERS = new Set([
  '-',
  'null',
  'undefined',
  'no',
  'belum',
  'tidak ada',
  'kosong',
  'n/a'
]);

export function hasStudentDocValue(student: Partial<Student> | Student | null | undefined, docKey: keyof Student | string): boolean {
  if (!student) return false;
  const raw = getStudentDocValue(student as Student, docKey);
  if (!raw) return false;
  const s = String(raw).trim();
  if (!s) return false;
  if (EMPTY_DOC_PLACEHOLDERS.has(s.toLowerCase())) return false;
  return true;
}

export function getStudentCompleteness(student: Student) {
  let uploadedStandardCount = 0;
  let requiredUploaded = 0;
  let requiredTotal = 0;
  const missingRequiredDocs: Array<{ key: string; label: string; reason: string }> = [];

  STUDENT_DOC_CONFIGS.forEach(doc => {
    const docKey = String(doc.key);
    const isPresent = hasStudentDocValue(student, doc.key);

    if (isPresent) {
      uploadedStandardCount++;
    }

    const req = getStudentDocRequirement(docKey, student);
    if (req.required) {
      requiredTotal++;
      if (isPresent) {
        requiredUploaded++;
      } else {
        missingRequiredDocs.push({
          key: docKey,
          label: doc.shortLabel,
          reason: req.reason
        });
      }
    }
  });

  const customDocs = Array.isArray(student.customDocs) ? student.customDocs : [];
  const customDocsCount = customDocs.length;
  const totalUploaded = uploadedStandardCount + customDocsCount;
  const totalPossible = STUDENT_DOC_CONFIGS.length + customDocsCount;

  const isComplete = requiredTotal > 0 ? requiredUploaded === requiredTotal : uploadedStandardCount >= 3;
  const percent = requiredTotal > 0 ? Math.round((requiredUploaded / requiredTotal) * 100) : 100;
  const overallPercent = Math.round((totalUploaded / totalPossible) * 100);

  return {
    uploadedCount: totalUploaded,
    uploadedStandardCount,
    customDocsCount,
    totalPossible,
    requiredUploaded,
    requiredTotal,
    missingRequiredDocs,
    missingRequiredCount: requiredTotal - requiredUploaded,
    isComplete,
    percent,
    overallPercent
  };
}

export type StudentCustomDoc = NonNullable<Student['customDocs']>[number];

export const DOC_KEY_TO_BERKAS_CODE: Record<string, string> = {
  fotoUrl: 'PAS_FOTO',
  aktaKelahiranUrl: 'AKTE',
  kartuKeluargaUrl: 'KK',
  kiaUrl: 'KIA',
  ktpAyahUrl: 'KTP_AYAH',
  ktpIbuUrl: 'KTP_IBU',
  ijazahUrl: 'IJAZAH',
  sklUrl: 'SKL',
  ktpWaliUrl: 'KTP_WALI',
  raporUrl: 'RAPOR',
  suratPindahUrl: 'SURAT_PINDAH',
  suKetUrl: 'SUKET',
  suratDomisiliUrl: 'SURAT_DOMISILI',
  formPendaftaranUrl: 'FORM_PENDAFTARAN',
  suratPernyataanUrl: 'SURAT_PERNYATAAN',
  suratKesanggupanUrl: 'SURAT_KESANGGUPAN',
  berkasLainnyaUrl: 'BERKAS_LAINNYA',
  sktmUrl: 'SKTM',
  kartuKjpUrl: 'KARTU_KJP',
  bukuRekeningKjpUrl: 'BUKU_REKENING_KJP',
  suratKematianAyahUrl: 'SURAT_KEMATIAN_AYAH',
  suratKematianIbuUrl: 'SURAT_KEMATIAN_IBU',
};

export const BERKAS_CODE_TO_DOC_KEY: Record<string, string> = {
  PAS_FOTO: 'fotoUrl',
  PASFOTO: 'fotoUrl',
  FOTO: 'fotoUrl',
  AKTE: 'aktaKelahiranUrl',
  AKTA: 'aktaKelahiranUrl',
  AKTA_KELAHIRAN: 'aktaKelahiranUrl',
  AKTE_KELAHIRAN: 'aktaKelahiranUrl',
  KK: 'kartuKeluargaUrl',
  KARTU_KELUARGA: 'kartuKeluargaUrl',
  KIA: 'kiaUrl',
  KTP_ANAK: 'kiaUrl',
  KTP_AYAH: 'ktpAyahUrl',
  KTPAYAH: 'ktpAyahUrl',
  KTP_IBU: 'ktpIbuUrl',
  KTPIBU: 'ktpIbuUrl',
  IJAZAH: 'ijazahUrl',
  IJASAH: 'ijazahUrl',
  SKL: 'sklUrl',
  SURAT_KETERANGAN_LULUS: 'sklUrl',
  KTP_WALI: 'ktpWaliUrl',
  KTPWALI: 'ktpWaliUrl',
  RAPOR: 'raporUrl',
  RAPOT: 'raporUrl',
  BUKU_RAPOR: 'raporUrl',
  SURAT_PINDAH: 'suratPindahUrl',
  S_PINDAH: 'suratPindahUrl',
  SUKET: 'suKetUrl',
  SURAT_KETERANGAN: 'suKetUrl',
  SURAT_DOMISILI: 'suratDomisiliUrl',
  S_DOMISILI: 'suratDomisiliUrl',
  DOMISILI: 'suratDomisiliUrl',
  FORM_PENDAFTARAN: 'formPendaftaranUrl',
  FORM: 'formPendaftaranUrl',
  SURAT_PERNYATAAN: 'suratPernyataanUrl',
  S_PERNYATAAN: 'suratPernyataanUrl',
  SURAT_KESANGGUPAN: 'suratKesanggupanUrl',
  S_KESANGGUPAN: 'suratKesanggupanUrl',
  BERKAS_LAINNYA: 'berkasLainnyaUrl',
  BERKAS_LAIN: 'berkasLainnyaUrl',
  SKTM: 'sktmUrl',
  SKTMURL: 'sktmUrl',
  KARTU_KJP: 'kartuKjpUrl',
  KARTUKJP: 'kartuKjpUrl',
  KARTUKJPURL: 'kartuKjpUrl',
  BUKU_REKENING_KJP: 'bukuRekeningKjpUrl',
  REK_KJP: 'bukuRekeningKjpUrl',
  BUKU_REK_KJP: 'bukuRekeningKjpUrl',
  SURAT_KEMATIAN_AYAH: 'suratKematianAyahUrl',
  S_KEMATIAN_AYAH: 'suratKematianAyahUrl',
  SURAT_KEMATIAN_IBU: 'suratKematianIbuUrl',
  S_KEMATIAN_IBU: 'suratKematianIbuUrl',
};

export const ALL_UNIFIED_DOC_CONFIGS: DocItemConfig[] = [
  ...STUDENT_DOC_CONFIGS,
  ...STUDENT_SUPPORT_DOC_CONFIGS
];

export function getStudentCleanNoPdkt(studentOrNopdkt?: Partial<Student> | string | null): string {
  const raw = typeof studentOrNopdkt === 'string'
    ? studentOrNopdkt
    : (studentOrNopdkt?.NoPDKT || (studentOrNopdkt as any)?.nopdkt || studentOrNopdkt?.nis || studentOrNopdkt?.id || '');
  const clean = String(raw || '').replace(/^'+/, '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return clean || 'SISWA';
}

export function formatBerkasDocNameSlug(docKeyOrTitle: string): string {
  const key = String(docKeyOrTitle || '').trim();
  if (DOC_KEY_TO_BERKAS_CODE[key]) {
    return DOC_KEY_TO_BERKAS_CODE[key];
  }
  const upper = key
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!upper) return 'DOKUMEN';
  if (BERKAS_CODE_TO_DOC_KEY[upper]) {
    return DOC_KEY_TO_BERKAS_CODE[BERKAS_CODE_TO_DOC_KEY[upper]] || upper;
  }
  return upper.slice(0, 42).replace(/_+$/, '') || 'DOKUMEN';
}

export function buildBerkasSiswaId(
  studentOrNopdkt: Partial<Student> | string | null | undefined,
  docKeyOrTitle: string,
  existingIds?: Set<string>
): string {
  const cleanPdkt = getStudentCleanNoPdkt(studentOrNopdkt);
  const slug = formatBerkasDocNameSlug(docKeyOrTitle);
  const baseId = `BRK_${cleanPdkt}_${slug}`;

  // Untuk 22 dokumen slot standar/sosial, ID selalu deterministik tanpa akhiran angka
  if (DOC_KEY_TO_BERKAS_CODE[String(docKeyOrTitle || '').trim()]) {
    return baseId;
  }

  if (!existingIds || !existingIds.has(baseId)) {
    return baseId;
  }
  let counter = 2;
  while (existingIds.has(`${baseId}_${counter}`)) {
    counter++;
  }
  return `${baseId}_${counter}`;
}

export function getDocDisplayTitle(doc: DocItemConfig): string {
  const cleaned = String(doc.label || doc.shortLabel || '')
    .replace(/^[S]?\d+\.\s*/i, '')
    .replace(/\s*\([^)]+\)\s*$/g, '')
    .trim();
  return cleaned || doc.shortLabel;
}

export function resolveStandardDocKeyFromBerkasRow(row: any): { docKey: string; sheetCol: string } | null {
  if (!row || typeof row !== 'object') return null;

  const rawId = String(row.BerkasID || row.berkasId || row.id || '').trim().toUpperCase();
  const idMatch = rawId.match(/^BRK_[^_]+_(.+?)(?:_\d+)?$/);
  if (idMatch && idMatch[1]) {
    const code = idMatch[1].replace(/^_+|_+$/g, '');
    const resolvedKey = BERKAS_CODE_TO_DOC_KEY[code];
    if (resolvedKey) {
      return { docKey: resolvedKey, sheetCol: DOC_KEY_TO_SHEET_COLUMN[resolvedKey] || resolvedKey };
    }
  }

  const rawDocKey = String(row.docKey || row.DocKey || '').trim();
  if (rawDocKey && DOC_KEY_TO_BERKAS_CODE[rawDocKey]) {
    return { docKey: rawDocKey, sheetCol: DOC_KEY_TO_SHEET_COLUMN[rawDocKey] || rawDocKey };
  }

  const rawName = String(row.NamaDokumen || row.namaDokumen || row.name || '').trim();
  if (rawName) {
    if (SHEET_COLUMN_TO_DOC_KEY[rawName]) {
      const k = SHEET_COLUMN_TO_DOC_KEY[rawName];
      return { docKey: k, sheetCol: DOC_KEY_TO_SHEET_COLUMN[k] || k };
    }
    const slug = rawName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (BERKAS_CODE_TO_DOC_KEY[slug]) {
      const k = BERKAS_CODE_TO_DOC_KEY[slug];
      return { docKey: k, sheetCol: DOC_KEY_TO_SHEET_COLUMN[k] || k };
    }
    const matchedCfg = ALL_UNIFIED_DOC_CONFIGS.find(
      cfg =>
        getDocDisplayTitle(cfg).toLowerCase() === rawName.toLowerCase() ||
        cfg.shortLabel.toLowerCase() === rawName.toLowerCase()
    );
    if (matchedCfg) {
      const k = String(matchedCfg.key);
      return { docKey: k, sheetCol: DOC_KEY_TO_SHEET_COLUMN[k] || k };
    }
  }

  return null;
}

export interface BerkasSiswaRowPayload {
  BerkasID: string;
  NoPDKT: string;
  NISN: string;
  NamaSiswa: string;
  Kelas: string;
  Kategori: string;
  NamaDokumen: string;
  FileUrl: string;
  TipeFile: string;
  Keterangan: string;
  TanggalUpload: string;
  DiunggahOleh: string;
  CreatedAt: string;
  UpdatedAt: string;
}

export function createBerkasSiswaRowPayload(
  student: Partial<Student>,
  params: {
    berkasId: string;
    category?: string;
    docName: string;
    fileUrl: string;
    fileType?: string;
    keterangan?: string;
    uploadDate?: string;
    uploadedBy?: string;
    createdAt?: string;
    updatedAt?: string;
  }
): BerkasSiswaRowPayload {
  const nopdkt = String(student.NoPDKT || (student as any).nopdkt || student.nis || student.id || '').replace(/^'+/, '').trim();
  const nisn = String(student.NISN || student.nisn || '').replace(/^'+/, '').trim();
  const nowIso = new Date().toISOString();

  return {
    BerkasID: params.berkasId,
    NoPDKT: nopdkt,
    NISN: nisn,
    NamaSiswa: String(student.name || (student as any).Nama || (student as any).NamaLengkap || '').trim(),
    Kelas: String(student.class || (student as any).KelasSaatIni || '').trim(),
    Kategori: params.category || 'Berkas Tambahan',
    NamaDokumen: params.docName || 'Berkas Siswa',
    FileUrl: params.fileUrl.trim(),
    TipeFile: params.fileType || 'pdf/image',
    Keterangan: params.keterangan || '',
    TanggalUpload: params.uploadDate || new Date().toLocaleDateString('id-ID'),
    DiunggahOleh: params.uploadedBy || 'Admin',
    CreatedAt: params.createdAt || nowIso,
    UpdatedAt: params.updatedAt || nowIso
  };
}

export function buildUnifiedBerkasSiswaRowsFromStudents(
  students: Student[],
  existingBerkasRows: any[] = [],
  uploadedBy = 'Admin'
): BerkasSiswaRowPayload[] {
  const rowMap = new Map<string, BerkasSiswaRowPayload>();
  const usedIds = new Set<string>();
  const studentUrlSeen = new Map<string, Set<string>>();

  const markUrlSeen = (cleanPdkt: string, url: string) => {
    const key = cleanPdkt || 'GLOBAL';
    if (!studentUrlSeen.has(key)) studentUrlSeen.set(key, new Set());
    studentUrlSeen.get(key)!.add(url.trim());
  };
  const hasUrlSeen = (cleanPdkt: string, url: string) => {
    return studentUrlSeen.get(cleanPdkt || 'GLOBAL')?.has(url.trim()) || false;
  };

  // Helper mencocokkan row lama BERKAS_SISWA ke siswa terbaru agar identitas & BerkasID selaras
  const cleanKey = (val: any) => String(val || '').replace(/^'+/, '').trim().toLowerCase();
  const studentByNoPdkt = new Map<string, Student>();
  const studentByNisn = new Map<string, Student>();
  const studentByName = new Map<string, Student>();
  (students || []).forEach(s => {
    const p = cleanKey(s.NoPDKT || s.nopdkt || s.nis || s.id);
    const n = cleanKey(s.NISN || s.nisn);
    const nm = cleanKey(s.name || (s as any).Nama);
    if (p) studentByNoPdkt.set(p, s);
    if (n) studentByNisn.set(n, s);
    if (nm) studentByName.set(nm, s);
  });

  // 1. Masukkan dulu seluruh berkas resmi & sosial dari setiap Siswa (format deterministik BRK_<NOPDKT>_<KODE>)
  (students || []).forEach(s => {
    const cleanPdkt = getStudentCleanNoPdkt(s);
    ALL_UNIFIED_DOC_CONFIGS.forEach(cfg => {
      const url = getStudentDocValue(s, cfg.key);
      if (!url || EMPTY_DOC_PLACEHOLDERS.has(url.trim().toLowerCase())) return;
      const berkasId = buildBerkasSiswaId(s, String(cfg.key));
      const existingMatch = (existingBerkasRows || []).find(
        r => String(r?.BerkasID || r?.id || '').trim().toUpperCase() === berkasId
      );
      const payload = createBerkasSiswaRowPayload(s, {
        berkasId,
        category: cfg.category,
        docName: getDocDisplayTitle(cfg),
        fileUrl: url,
        fileType: existingMatch?.TipeFile || existingMatch?.fileType || 'pdf/image',
        keterangan: existingMatch?.Keterangan || 'Berkas Resmi Siswa',
        uploadDate: existingMatch?.TanggalUpload || existingMatch?.uploadDate || new Date().toLocaleDateString('id-ID'),
        uploadedBy: existingMatch?.DiunggahOleh || uploadedBy,
        createdAt: existingMatch?.CreatedAt || s.createdAt,
        updatedAt: existingMatch?.UpdatedAt || s.updatedAt
      });
      rowMap.set(berkasId, payload);
      usedIds.add(berkasId);
      markUrlSeen(cleanPdkt, url);
    });

    // 2. Masukkan customDocs milik siswa (upgrade ID lama cd_* menjadi BRK_<NOPDKT>_<NAMA_DOKUMEN>)
    const customList = Array.isArray(s.customDocs) ? s.customDocs : [];
    customList.forEach(cd => {
      if (!cd || !cd.url || EMPTY_DOC_PLACEHOLDERS.has(String(cd.url).trim().toLowerCase())) return;
      const rawId = String(cd.id || '').trim();
      const alreadyBrk = /^BRK_[A-Z0-9_]+$/i.test(rawId) && !rawId.startsWith('cd_');
      const berkasId = alreadyBrk && !usedIds.has(rawId.toUpperCase())
        ? rawId.toUpperCase()
        : buildBerkasSiswaId(s, cd.name || 'Berkas Tambahan', usedIds);

      const payload = createBerkasSiswaRowPayload(s, {
        berkasId,
        category: cd.category || 'Berkas Tambahan',
        docName: cd.name || 'Berkas Tambahan',
        fileUrl: cd.url,
        fileType: cd.fileType || 'pdf/image',
        keterangan: (cd as any).notes || '',
        uploadDate: cd.uploadDate,
        uploadedBy: (cd as any).uploadedBy || uploadedBy,
        createdAt: (cd as any).createdAt,
        updatedAt: (cd as any).updatedAt
      });
      rowMap.set(berkasId, payload);
      usedIds.add(berkasId);
      markUrlSeen(cleanPdkt, cd.url);
    });
  });

  // 3. Pertahankan baris BERKAS_SISWA lain yang belum tercakup di atas (mis. siswa mutasi/tambahan)
  (existingBerkasRows || []).forEach(row => {
    if (!row || typeof row !== 'object') return;
    const url = String(row.FileUrl || row.fileUrl || row.url || row.Link || '').trim();
    if (!url || EMPTY_DOC_PLACEHOLDERS.has(url.toLowerCase())) return;

    const rPdktKey = cleanKey(row.NoPDKT || row.noPdkt || row.nopdkt || row.NIS || row.nis);
    const rNisnKey = cleanKey(row.NISN || row.nisn);
    const rNameKey = cleanKey(row.NamaSiswa || row.namaSiswa || row.name);
    const matchedStudent =
      (rPdktKey && studentByNoPdkt.get(rPdktKey)) ||
      (rNisnKey && studentByNisn.get(rNisnKey)) ||
      (rNameKey && studentByName.get(rNameKey));

    const cleanPdkt = matchedStudent
      ? getStudentCleanNoPdkt(matchedStudent)
      : getStudentCleanNoPdkt(String(row.NoPDKT || row.noPdkt || row.NamaSiswa || 'SISWA'));

    // Hindari duplikasi dokumen standar yang slotnya sudah tercakup pada step 1
    const stdResolved = resolveStandardDocKeyFromBerkasRow(row);
    if (stdResolved) {
      const stdId = buildBerkasSiswaId(matchedStudent || cleanPdkt, stdResolved.docKey);
      if (rowMap.has(stdId)) return;
    }

    if (hasUrlSeen(cleanPdkt, url)) return;

    const rawId = String(row.BerkasID || row.berkasId || row.id || '').trim();
    const docName = String(row.NamaDokumen || row.namaDokumen || row.name || 'Berkas Tambahan').trim();
    const alreadyBrk = /^BRK_[A-Z0-9_]+$/i.test(rawId);
    const berkasId = alreadyBrk && !usedIds.has(rawId.toUpperCase())
      ? rawId.toUpperCase()
      : buildBerkasSiswaId(matchedStudent || cleanPdkt, docName, usedIds);

    const payload = createBerkasSiswaRowPayload(
      matchedStudent || {
        NoPDKT: String(row.NoPDKT || row.noPdkt || '').replace(/^'+/, ''),
        NISN: String(row.NISN || row.nisn || '').replace(/^'+/, ''),
        name: String(row.NamaSiswa || row.namaSiswa || ''),
        class: String(row.Kelas || row.kelas || '')
      },
      {
        berkasId,
        category: String(row.Kategori || row.kategori || 'Berkas Tambahan'),
        docName,
        fileUrl: url,
        fileType: String(row.TipeFile || row.fileType || 'pdf/image'),
        keterangan: String(row.Keterangan || row.keterangan || ''),
        uploadDate: String(row.TanggalUpload || row.uploadDate || new Date().toLocaleDateString('id-ID')),
        uploadedBy: String(row.DiunggahOleh || row.uploadedBy || uploadedBy),
        createdAt: row.CreatedAt || row.createdAt,
        updatedAt: row.UpdatedAt || row.updatedAt
      }
    );

    rowMap.set(berkasId, payload);
    usedIds.add(berkasId);
    markUrlSeen(cleanPdkt, url);
  });

  return Array.from(rowMap.values()).sort((a, b) => {
    const pdktCmp = String(a.NoPDKT || '').localeCompare(String(b.NoPDKT || ''), undefined, { numeric: true });
    if (pdktCmp !== 0) return pdktCmp;
    return String(a.BerkasID || '').localeCompare(String(b.BerkasID || ''));
  });
}

export function mergeBerkasSiswaRowsIntoStudents(
  students: Student[],
  remoteRows: any[],
  options?: { replaceFromRemote?: boolean }
): Student[] {
  if (!Array.isArray(students) || students.length === 0) return students;
  if (!Array.isArray(remoteRows)) return students;

  const replaceFromRemote = Boolean(options?.replaceFromRemote);
  const cleanKey = (val: any) => String(val || '').replace(/^'+/, '').trim().toLowerCase();

  const docsByNoPdkt = new Map<string, StudentCustomDoc[]>();
  const docsByNisn = new Map<string, StudentCustomDoc[]>();
  const docsByName = new Map<string, StudentCustomDoc[]>();

  const stdDocsByNoPdkt = new Map<string, Array<{ docKey: string; sheetCol: string; url: string }>>();
  const stdDocsByNisn = new Map<string, Array<{ docKey: string; sheetCol: string; url: string }>>();
  const stdDocsByName = new Map<string, Array<{ docKey: string; sheetCol: string; url: string }>>();

  const pushUniqueCustom = (map: Map<string, StudentCustomDoc[]>, key: string, item: StudentCustomDoc) => {
    if (!key) return;
    const list = map.get(key) || [];
    if (!list.some(d => d.id === item.id || (d.url === item.url && d.name === item.name))) {
      list.push(item);
      map.set(key, list);
    }
  };

  const pushUniqueStd = (
    map: Map<string, Array<{ docKey: string; sheetCol: string; url: string }>>,
    key: string,
    item: { docKey: string; sheetCol: string; url: string }
  ) => {
    if (!key) return;
    const list = map.get(key) || [];
    const existingIdx = list.findIndex(d => d.docKey === item.docKey);
    if (existingIdx >= 0) {
      list[existingIdx] = item;
    } else {
      list.push(item);
    }
    map.set(key, list);
  };

  remoteRows.forEach((row: any, idx: number) => {
    if (!row || typeof row !== 'object') return;
    const url = String(row.FileUrl || row.fileUrl || row.url || row.Link || '').trim();
    if (!url || EMPTY_DOC_PLACEHOLDERS.has(url.toLowerCase())) return;

    const nopdkt = cleanKey(row.NoPDKT || row.noPdkt || row.nopdkt || row.NIS || row.nis || row.SiswaID);
    const nisn = cleanKey(row.NISN || row.nisn);
    const namaSiswa = cleanKey(row.NamaSiswa || row.namaSiswa || row.name);

    const stdMatch = resolveStandardDocKeyFromBerkasRow(row);
    if (stdMatch) {
      const stdPayload = { docKey: stdMatch.docKey, sheetCol: stdMatch.sheetCol, url };
      pushUniqueStd(stdDocsByNoPdkt, nopdkt, stdPayload);
      pushUniqueStd(stdDocsByNisn, nisn, stdPayload);
      pushUniqueStd(stdDocsByName, namaSiswa, stdPayload);
      return;
    }

    const id = String(row.BerkasID || row.berkasId || row.id || `bs_${idx}_${Date.now()}`).trim();
    const name = String(row.NamaDokumen || row.namaDokumen || row.name || row.NamaBerkas || 'Berkas Tambahan').trim();
    const category = String(row.Kategori || row.kategori || row.category || 'Berkas Tambahan').trim();
    const uploadDate = String(row.TanggalUpload || row.tanggalUpload || row.uploadDate || '').trim();
    const fileType = String(row.TipeFile || row.tipeFile || row.fileType || 'pdf/image').trim();

    const docObj: StudentCustomDoc = {
      id,
      name,
      url,
      category,
      uploadDate: uploadDate || undefined,
      fileType
    };

    pushUniqueCustom(docsByNoPdkt, nopdkt, docObj);
    pushUniqueCustom(docsByNisn, nisn, docObj);
    pushUniqueCustom(docsByName, namaSiswa, docObj);
  });

  return students.map((s) => {
    const nopdkt = cleanKey(s.NoPDKT || s.nopdkt || s.nis || s.id);
    const nisn = cleanKey(s.NISN || s.nisn);
    const nama = cleanKey(s.name || (s as any).Nama);

    const matchedStd =
      (nopdkt && stdDocsByNoPdkt.get(nopdkt)) ||
      (nisn && stdDocsByNisn.get(nisn)) ||
      (nama && stdDocsByName.get(nama)) ||
      [];

    let nextStudent: Student = s;
    let changed = false;

    // 1. Hydrate standard & social document slots from BERKAS_SISWA jika pada objek siswa masih kosong
    matchedStd.forEach(({ docKey, sheetCol, url }) => {
      const existingVal = getStudentDocValue(nextStudent, docKey);
      if (!existingVal || EMPTY_DOC_PLACEHOLDERS.has(existingVal.trim().toLowerCase())) {
        if (!changed) nextStudent = { ...nextStudent };
        (nextStudent as any)[docKey] = url;
        if (sheetCol) (nextStudent as any)[sheetCol] = url;
        if (docKey === 'fotoUrl') {
          (nextStudent as any).PasFoto = url;
          (nextStudent as any).pasFoto = url;
        }
        changed = true;
      }
    });

    // 2. Hydrate custom/extra documents from BERKAS_SISWA
    const matchedRemote =
      (nopdkt && docsByNoPdkt.get(nopdkt)) ||
      (nisn && docsByNisn.get(nisn)) ||
      (nama && docsByName.get(nama)) ||
      [];

    if (matchedRemote.length === 0) {
      if (replaceFromRemote && Array.isArray(nextStudent.customDocs) && nextStudent.customDocs.length > 0) {
        return { ...nextStudent, customDocs: [] };
      }
      return changed ? nextStudent : s;
    }

    if (replaceFromRemote) {
      return { ...nextStudent, customDocs: matchedRemote };
    }

    const existing = Array.isArray(nextStudent.customDocs) ? nextStudent.customDocs : [];
    const merged: StudentCustomDoc[] = [...existing];
    matchedRemote.forEach(r => {
      if (!merged.some(e => e.id === r.id || (e.url === r.url && e.name === r.name))) {
        merged.push(r);
      }
    });

    if (merged.length === existing.length && existing.length > 0 && !changed) return s;
    return { ...nextStudent, customDocs: merged };
  });
}

// ============================================================================
// BERKAS RAPOR PER KELAS TIAP SISWA (MULTI-ROW SHEET BERKAS_RAPOR)
// ============================================================================

export const RAPOR_SEMESTER_OPTIONS: Array<'Ganjil' | 'Genap'> = ['Ganjil', 'Genap'];

export const RAPOR_JENIS_OPTIONS: string[] = [
  'SAS / Akhir Semester',
  'STS / Tengah Semester',
  'Rapor Kenaikan Kelas',
  'Rapor Kelulusan',
  'Legalisir / Salinan Rapor'
];

export interface NormalizedBerkasRapor {
  id: string;
  BerkasRaporID: string;
  NoPDKT: string;
  NISN: string;
  NamaSiswa: string;
  Kelas: string;
  TahunPelajaran: string;
  Semester: string;
  JenisRapor: string;
  NamaDokumen: string;
  FileUrl: string;
  TipeFile: string;
  Catatan: string;
  TanggalUpload: string;
  DiunggahOleh: string;
  CreatedAt: string;
  UpdatedAt: string;
}

const cleanLeadQuote = (val: any) => String(val || '').replace(/^'+/, '').trim();

export function normalizeBerkasRaporRow(row: any, idx = 0): NormalizedBerkasRapor | null {
  if (!row || typeof row !== 'object') return null;
  const url = String(row.FileUrl || row.fileUrl || row.url || row.Link || '').trim();
  if (!url || EMPTY_DOC_PLACEHOLDERS.has(url.toLowerCase())) return null;

  const id = String(row.BerkasRaporID || row.berkasRaporId || row.BerkasID || row.id || `BR-${idx}-${Date.now()}`).trim();
  const semRaw = String(row.Semester || row.semester || 'Ganjil').trim().toLowerCase();
  const semester = semRaw.includes('genap') || semRaw === '2' ? 'Genap' : 'Ganjil';

  return {
    id,
    BerkasRaporID: id,
    NoPDKT: cleanLeadQuote(row.NoPDKT || row.noPdkt || row.nopdkt || row.NIS || row.nis || row.SiswaID),
    NISN: cleanLeadQuote(row.NISN || row.nisn),
    NamaSiswa: String(row.NamaSiswa || row.namaSiswa || row.Nama || row.name || '').trim(),
    Kelas: String(row.Kelas || row.kelas || row.Rombel || '').trim(),
    TahunPelajaran: String(row.TahunPelajaran || row.tahunPelajaran || row.TahunAjaran || '2026/2027').trim(),
    Semester: semester,
    JenisRapor: String(row.JenisRapor || row.jenisRapor || row.Kategori || 'SAS / Akhir Semester').trim(),
    NamaDokumen: String(row.NamaDokumen || row.namaDokumen || row.name || 'Buku Rapor').trim(),
    FileUrl: url,
    TipeFile: String(row.TipeFile || row.tipeFile || row.fileType || 'application/pdf').trim(),
    Catatan: String(row.Catatan || row.catatan || row.Keterangan || '').trim(),
    TanggalUpload: String(row.TanggalUpload || row.tanggalUpload || row.uploadDate || '').trim(),
    DiunggahOleh: String(row.DiunggahOleh || row.diunggahOleh || row.uploadedBy || 'Admin').trim(),
    CreatedAt: String(row.CreatedAt || row.createdAt || '').trim(),
    UpdatedAt: String(row.UpdatedAt || row.updatedAt || '').trim()
  };
}

export function doesBerkasRaporMatchStudent(row: NormalizedBerkasRapor, student: Partial<Student> | null | undefined): boolean {
  if (!row || !student) return false;
  const cleanId = (v: any) => cleanLeadQuote(v).toLowerCase();
  const cleanNum = (v: any) => cleanLeadQuote(v).replace(/\D/g, '').replace(/^0+/, '');

  const rNoPdkt = cleanId(row.NoPDKT);
  const rNoPdktNum = cleanNum(row.NoPDKT);
  const rNisn = cleanNum(row.NISN);
  const rName = String(row.NamaSiswa || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  const sNoPdkt = cleanId(student.NoPDKT || student.nopdkt || student.nis || student.id);
  const sNoPdktNum = cleanNum(student.NoPDKT || student.nopdkt || student.nis || student.id);
  const sNisn = cleanNum(student.NISN || student.nisn);
  const sName = String(student.name || (student as any).Nama || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  if (rNoPdkt && sNoPdkt && (rNoPdkt === sNoPdkt || (rNoPdktNum && sNoPdktNum && rNoPdktNum === sNoPdktNum))) {
    return true;
  }
  if (rNisn && sNisn && rNisn.length >= 6 && rNisn === sNisn) {
    return true;
  }
  if (rName && sName && rName.length >= 3 && rName === sName) {
    return true;
  }
  return false;
}

export function getStudentBerkasRaporList(rows: any[], student: Partial<Student> | null | undefined): NormalizedBerkasRapor[] {
  if (!Array.isArray(rows) || !student) return [];
  const seen = new Set<string>();
  const matched: NormalizedBerkasRapor[] = [];

  rows.forEach((raw, idx) => {
    const norm = normalizeBerkasRaporRow(raw, idx);
    if (!norm) return;
    if (!doesBerkasRaporMatchStudent(norm, student)) return;
    const dedupeKey = norm.BerkasRaporID || `${norm.Kelas}__${norm.TahunPelajaran}__${norm.Semester}__${norm.FileUrl}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    matched.push(norm);
  });

  return matched.sort((a, b) => {
    const tpCmp = b.TahunPelajaran.localeCompare(a.TahunPelajaran, undefined, { numeric: true });
    if (tpCmp !== 0) return tpCmp;
    if (a.Semester !== b.Semester) return a.Semester === 'Genap' ? -1 : 1;
    return (b.CreatedAt || b.TanggalUpload || '').localeCompare(a.CreatedAt || a.TanggalUpload || '');
  });
}

const RAPOR_FILENAME_STOPWORDS = new Set([
  'rapor', 'rapot', 'raport', 'nilai', 'sas', 'sts', 'pas', 'pts', 'uas', 'uts',
  'ganjil', 'genap', 'semester', 'smt', 'kelas', 'kls', 'tp', 'ta', 'tahun',
  'pelajaran', 'ajaran', 'kenaikan', 'kelulusan', 'scan', 'dokumen', 'file',
  'siswa', 'murid', 'pdf', 'jpg', 'jpeg', 'png', 'webp', 'img', 'doc', 'wa'
]);

export function matchStudentFromRaporFilename(
  filename: string,
  candidateStudents: Student[]
): { student: Student | null; confidence: 'id' | 'name-exact' | 'name-partial' | 'none' } {
  if (!filename || !Array.isArray(candidateStudents) || candidateStudents.length === 0) {
    return { student: null, confidence: 'none' };
  }

  const base = filename.replace(/\.[^/.]+$/, '');
  const lower = base.toLowerCase();
  const normalizedWords = lower.replace(/[^a-z0-9]+/g, ' ').trim();
  const tokenList = normalizedWords.split(/\s+/).filter(Boolean);
  const meaningfulTokens = tokenList.filter(t => !RAPOR_FILENAME_STOPWORDS.has(t) && !/^\d{4}$/.test(t));

  // 1. Cek kecocokan NISN (6+ digit) atau NoPDKT/NIS eksak di token
  for (const s of candidateStudents) {
    const nopdkt = cleanLeadQuote(s.nopdkt || s.nis || s.NoPDKT || '').toLowerCase();
    const nopdktNoZero = nopdkt.replace(/^0+/, '');
    const nisn = cleanLeadQuote(s.nisn || s.NISN || '').replace(/\D/g, '');

    if (nisn && nisn.length >= 6 && lower.includes(nisn)) {
      return { student: s, confidence: 'id' };
    }
    if (nopdkt && nopdkt.length >= 2) {
      const hasToken = tokenList.some(tok => tok === nopdkt || (nopdktNoZero.length >= 2 && tok.replace(/^0+/, '') === nopdktNoZero));
      if (hasToken) {
        return { student: s, confidence: 'id' };
      }
    }
  }

  // 2. Cek nama lengkap persis sebagai substring dalam filename bersih
  const compactFile = normalizedWords.replace(/\s+/g, '');
  let bestStudent: Student | null = null;
  let bestScore = 0;
  let secondBestScore = 0;

  for (const s of candidateStudents) {
    const sName = String(s.name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!sName) continue;
    const compactName = sName.replace(/\s+/g, '');
    if (compactName.length >= 4 && compactFile.includes(compactName)) {
      return { student: s, confidence: 'name-exact' };
    }

    const nameTokens = sName.split(/\s+/).filter(t => t.length >= 2);
    if (nameTokens.length === 0) continue;

    let matchCount = 0;
    nameTokens.forEach(nt => {
      if (meaningfulTokens.some(ft => ft === nt || (nt.length >= 4 && ft.includes(nt)))) {
        matchCount++;
      }
    });

    if (matchCount > 0) {
      const ratio = matchCount / nameTokens.length;
      const score = matchCount * 10 + Math.round(ratio * 10);
      if (score > bestScore) {
        secondBestScore = bestScore;
        bestScore = score;
        bestStudent = s;
      } else if (score > secondBestScore) {
        secondBestScore = score;
      }
    }
  }

  // Minimal 2 kata cocok atau 1 kata unik yang jelas lebih unggul dari kandidat ke-2
  if (bestStudent && bestScore >= 15 && bestScore > secondBestScore) {
    return { student: bestStudent, confidence: 'name-partial' };
  }

  return { student: null, confidence: 'none' };
}

