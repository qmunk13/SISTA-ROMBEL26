import { 
  FileSpreadsheet, 
  UserCheck, 
  Users, 
  Sparkles, 
  BookOpen, 
  Camera, 
  Award, 
  Clock, 
  Home 
} from 'lucide-react';

export interface JenisTugasItem {
  id: string;
  nama: string;
  sub: string;
  deskripsi: string;
  singkatan: string;
  icon: any;
  colorClass: string;
  borderClass: string;
  badgeClass: string;
  bgLightClass: string;
  textColorClass: string;
}

export const DAFTAR_JENIS_TUGAS: JenisTugasItem[] = [
  {
    id: 'Tugas LKS',
    nama: 'Tugas LKS',
    sub: 'Tugas Harian',
    deskripsi: 'Tugas Harian berbasis lembar kerja siswa yang dikerjakan secara rutin untuk melatih pemahaman materi dasar.',
    singkatan: 'LKS',
    icon: FileSpreadsheet,
    colorClass: 'text-emerald-700 border-emerald-300 bg-emerald-50/70',
    borderClass: 'border-emerald-300',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    bgLightClass: 'bg-emerald-50',
    textColorClass: 'text-emerald-700'
  },
  {
    id: 'Tugas Mandiri',
    nama: 'Tugas Mandiri',
    sub: 'Pemahaman Personal',
    deskripsi: 'Tugas yang dikerjakan oleh satu siswa secara mandiri untuk mengukur pemahaman personal.',
    singkatan: 'Mandiri',
    icon: UserCheck,
    colorClass: 'text-indigo-700 border-indigo-300 bg-indigo-50/70',
    borderClass: 'border-indigo-300',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    bgLightClass: 'bg-indigo-50',
    textColorClass: 'text-indigo-700'
  },
  {
    id: 'Tugas Kelompok',
    nama: 'Tugas Kelompok',
    sub: 'Kerja Sama Tim',
    deskripsi: 'Tugas yang dikerjakan secara tim untuk melatih kemampuan komunikasi, pembagian peran, dan kerja sama.',
    singkatan: 'Kelompok',
    icon: Users,
    colorClass: 'text-blue-700 border-blue-300 bg-blue-50/70',
    borderClass: 'border-blue-300',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    bgLightClass: 'bg-blue-50',
    textColorClass: 'text-blue-700'
  },
  {
    id: 'Tugas Proyek',
    nama: 'Tugas Proyek',
    sub: 'Jangka Panjang & Masalah Nyata',
    deskripsi: 'Tugas jangka panjang di mana siswa menyelidiki, memecahkan masalah, dan menghasilkan produk nyata dalam kurun waktu tertentu.',
    singkatan: 'Proyek',
    icon: Sparkles,
    colorClass: 'text-amber-700 border-amber-300 bg-amber-50/70',
    borderClass: 'border-amber-300',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    bgLightClass: 'bg-amber-50',
    textColorClass: 'text-amber-700'
  },
  {
    id: 'Tugas Portofolio',
    nama: 'Tugas Portofolio',
    sub: 'Koleksi Hasil Belajar',
    deskripsi: 'Kumpulan hasil karya atau tugas-tugas siswa yang dijilid atau disatukan selama satu semester untuk melihat perkembangan belajar mereka.',
    singkatan: 'Portofolio',
    icon: BookOpen,
    colorClass: 'text-purple-700 border-purple-300 bg-purple-50/70',
    borderClass: 'border-purple-300',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
    bgLightClass: 'bg-purple-50',
    textColorClass: 'text-purple-700'
  },
  {
    id: 'Tugas Praktik',
    nama: 'Tugas Praktik',
    sub: 'Demonstrasi Keterampilan',
    deskripsi: 'Tugas yang meminta siswa mendemonstrasikan keterampilan atau bakat mereka secara langsung di depan guru atau kelas.',
    singkatan: 'Praktik',
    icon: Camera,
    colorClass: 'text-rose-700 border-rose-300 bg-rose-50/70',
    borderClass: 'border-rose-300',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    bgLightClass: 'bg-rose-50',
    textColorClass: 'text-rose-700'
  },
  {
    id: 'Tugas Produk',
    nama: 'Tugas Produk',
    sub: 'Karya Kreatif & Estetis',
    deskripsi: 'Tugas membuat suatu benda atau karya kreatif estetis yang dinilai dari hasil akhirnya.',
    singkatan: 'Produk',
    icon: Award,
    colorClass: 'text-teal-700 border-teal-300 bg-teal-50/70',
    borderClass: 'border-teal-300',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    bgLightClass: 'bg-teal-50',
    textColorClass: 'text-teal-700'
  },
  {
    id: 'Tugas Tatap Muka',
    nama: 'Tugas Tatap Muka',
    sub: 'Pengerjaan di Dalam Kelas',
    deskripsi: 'Tugas spontan atau terencana yang wajib diselesaikan di dalam kelas saat jam pelajaran berlangsung.',
    singkatan: 'Tatap Muka',
    icon: Clock,
    colorClass: 'text-cyan-700 border-cyan-300 bg-cyan-50/70',
    borderClass: 'border-cyan-300',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
    bgLightClass: 'bg-cyan-50',
    textColorClass: 'text-cyan-700'
  },
  {
    id: 'Pekerjaan Rumah',
    nama: 'Pekerjaan Rumah',
    sub: 'Penguatan Materi di Rumah',
    deskripsi: 'Tugas yang diberikan di sekolah namun diselesaikan di rumah untuk memperkuat ingatan materi yang telah dipelajari hari itu.',
    singkatan: 'PR',
    icon: Home,
    colorClass: 'text-orange-700 border-orange-300 bg-orange-50/70',
    borderClass: 'border-orange-300',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    bgLightClass: 'bg-orange-50',
    textColorClass: 'text-orange-700'
  }
];

export function getJenisTugasConfig(rawKategori?: string): JenisTugasItem {
  if (!rawKategori) return DAFTAR_JENIS_TUGAS[0];
  const s = rawKategori.toLowerCase().trim();

  if (s.includes('lks') || s.includes('harian')) return DAFTAR_JENIS_TUGAS[0];
  if (s.includes('mandiri')) return DAFTAR_JENIS_TUGAS[1];
  if (s.includes('kelompok') || s.includes('tim')) return DAFTAR_JENIS_TUGAS[2];
  if (s.includes('proyek') || s.includes('project')) return DAFTAR_JENIS_TUGAS[3];
  if (s.includes('portofolio') || s.includes('portfolio')) return DAFTAR_JENIS_TUGAS[4];
  if (s.includes('praktik') || s.includes('praktek') || s.includes('demonstrasi')) return DAFTAR_JENIS_TUGAS[5];
  if (s.includes('produk') || s.includes('karya')) return DAFTAR_JENIS_TUGAS[6];
  if (s.includes('tatap muka') || s.includes('kelas') || s.includes('spontan')) return DAFTAR_JENIS_TUGAS[7];
  if (s.includes('rumah') || s.includes('pr')) return DAFTAR_JENIS_TUGAS[8];

  const exact = DAFTAR_JENIS_TUGAS.find(j => j.id.toLowerCase() === s || j.nama.toLowerCase() === s);
  return exact || DAFTAR_JENIS_TUGAS[0];
}

export function getJenisTugasBadge(rawKategori?: string): string {
  return getJenisTugasConfig(rawKategori).badgeClass;
}
