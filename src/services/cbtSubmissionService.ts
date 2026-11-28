import { db } from '../data/db';
import { getStoredGasUrl } from '../utils/gasSync';
import { DEFAULT_APP_CONFIG } from '../data/config';

export interface CbtSubmissionPayload {
  idHasil?: string;
  HasilUjianID?: string;
  idUjian?: string;
  UjianID?: string;
  ujianId?: string;
  idJadwal?: string;
  bankSoalId?: string;
  mapel?: string;
  namaUjian?: string;
  jenjang?: string;
  kelas?: string;
  nisn?: string;
  namaSiswa?: string;
  studentId?: string;
  siswaId?: string;
  nilaiMentah?: number;
  nilaiAkhir?: number;
  nilai?: number;
  benar?: number;
  salah?: number;
  totalSoal?: number;
  pelanggaran?: number;
  status?: string;
  durasi?: string;
  durasiPengerjaan?: string;
  tahunAjaran?: string;
  semester?: string;
  jenisAsesmen?: string;
  token?: string;
  guru?: string;
  waktuMulai?: string;
  waktuSelesai?: string;
  jawabanDetail?: Array<{
    nomorSoal: number;
    jawabanSiswa: string;
    kunci: string;
    isCorrect: boolean;
    bobot?: number;
  }>;
  [key: string]: any;
}

export async function submitCbtExamResult(payload: CbtSubmissionPayload): Promise<{
  success: boolean;
  message: string;
  idHasil?: string;
  nilai?: number;
}> {
  const nowIso = new Date().toISOString();
  const nowDate = nowIso.slice(0, 10);
  const idHasil = payload.HasilUjianID || payload.idHasil || `HSL-${Date.now()}`;
  const finalNilai = Number(payload.nilaiAkhir ?? payload.nilai ?? payload.nilaiMentah ?? 0);
  const finalStatus = payload.status || (finalNilai >= 65 ? 'LULUS' : 'REMEDIAL');

  const normalizedResult = {
    id: idHasil,
    HasilUjianID: idHasil,
    idHasil: idHasil,
    UjianID: payload.idUjian || payload.UjianID || payload.ujianId || payload.idJadwal || 'UJ-001',
    idUjian: payload.idUjian || payload.UjianID || payload.ujianId || payload.idJadwal || 'UJ-001',
    idJadwal: payload.idJadwal || payload.idUjian || 'JDW-001',
    mapel: payload.mapel,
    NamaUjian: payload.namaUjian || payload.mapel,
    jenjang: payload.jenjang || 'SMA',
    kelas: payload.kelas,
    nisn: payload.nisn,
    NISN: payload.nisn,
    namaSiswa: payload.namaSiswa,
    NamaSiswa: payload.namaSiswa,
    nilai: finalNilai,
    Nilai: finalNilai,
    nilaiMentah: payload.nilaiMentah ?? finalNilai,
    nilaiAkhir: finalNilai,
    NilaiAkhir: finalNilai,
    benar: payload.benar,
    Benar: payload.benar,
    salah: payload.salah,
    Salah: payload.salah,
    totalSoal: payload.totalSoal,
    TotalSoal: payload.totalSoal,
    pelanggaran: payload.pelanggaran || 0,
    Pelanggaran: payload.pelanggaran || 0,
    status: finalStatus,
    Status: finalStatus,
    StatusTuntas: finalStatus,
    waktuMulai: payload.waktuMulai || nowIso,
    waktuSelesai: payload.waktuSelesai || nowIso,
    WaktuSelesai: payload.waktuSelesai || nowIso,
    tanggal: nowDate,
    durasi: payload.durasi || payload.durasiPengerjaan || '30 Menit',
    tahunAjaran: payload.tahunAjaran || '2026/2027',
    semester: payload.semester || 'Ganjil',
    idAsesmen: payload.idUjian || 'AS-01',
    jenisAsesmen: payload.jenisAsesmen || 'SUMATIF',
    token: payload.token || '-',
    skorEsai: payload.skorEsai,
    statusPenilaianEsai: payload.statusPenilaianEsai,
    alasanNilaiAi: payload.alasanNilaiAi,
    allowOverwrite: payload.allowOverwrite,
    createdAt: nowIso,
    CreatedAt: nowIso
  };

  // 1. Simpan ke database lokal MockDb (hasil_ujian, cbt_exam_results, cbt_results)
  try {
    const existingHasil = (db.get('hasil_ujian') as any[]) || [];
    const filteredHasil = existingHasil.filter(h => 
      !(String(h.idUjian || h.UjianID) === String(normalizedResult.idUjian) && String(h.nisn || h.NISN) === String(payload.nisn))
    );
    db.set('hasil_ujian', [normalizedResult, ...filteredHasil]);

    const existingCbtResults = (db.get('cbt_exam_results') as any[]) || [];
    const filteredCbtResults = existingCbtResults.filter(r => 
      !(String(r.examId || r.UjianID) === String(normalizedResult.idUjian) && String(r.studentId || r.nisn || r.NISN) === String(payload.nisn))
    );
    db.set('cbt_exam_results', [normalizedResult, ...filteredCbtResults]);
    db.set('cbt_results', [normalizedResult, ...filteredCbtResults]);

    // 1.b. Sinkronisasi otomatis ke Buku Nilai Akademik & Rapor Kurikulum Merdeka (Sheet NILAI & nilai_akademik_map)
    const mapel = normalizedResult.mapel || payload.mapel || 'Mata Pelajaran';
    const semester = normalizedResult.semester || payload.semester || 'Ganjil';
    const tahunAjaran = normalizedResult.tahunAjaran || payload.tahunAjaran || '2026/2027';
    const jenisUpper = String(payload.jenisAsesmen || payload.namaUjian || payload.idUjian || '').toUpperCase();
    const isSts = jenisUpper.includes('STS') || jenisUpper.includes('UTS') || jenisUpper.includes('TENGAH');
    const isSas = jenisUpper.includes('SAS') || jenisUpper.includes('UAS') || jenisUpper.includes('AKHIR');

    const allStudents = (db.get('students') as any[]) || (db.get('users') as any[]) || [];
    const studentRef = allStudents.find((s: any) => 
      (payload.nisn && (s.nisn === payload.nisn || s.nis === payload.nisn || s.username === payload.nisn)) ||
      (payload.studentId && (s.id === payload.studentId || s.siswaId === payload.studentId)) ||
      (payload.namaSiswa && s.name && s.name.trim().toLowerCase() === payload.namaSiswa.trim().toLowerCase())
    );
    const targetStudentId = payload.studentId || payload.siswaId || studentRef?.id || payload.nisn || `SIS-${Date.now()}`;
    const targetKelas = payload.kelas || studentRef?.class || studentRef?.kelas || studentRef?.rombel || 'Kelas X';
    const targetNisn = payload.nisn || studentRef?.nisn || studentRef?.nis || '-';
    const targetNama = payload.namaSiswa || studentRef?.name || studentRef?.nama || 'Siswa';

    const currentNilaiList = (db.get('nilai') as any[]) || [];
    const existingNilaiIdx = currentNilaiList.findIndex((m: any) => {
      const matchS = m.SiswaID === targetStudentId || (targetNisn !== '-' && m.NISN === targetNisn) || (m.NamaSiswa && m.NamaSiswa.toLowerCase() === targetNama.toLowerCase());
      const matchM = m.Mapel === mapel || m.mataPelajaran === mapel;
      const matchSem = !m.Semester || m.Semester === semester;
      return matchS && matchM && matchSem;
    });

    const prevRecord = existingNilaiIdx >= 0 ? currentNilaiList[existingNilaiIdx] : {};
    const formatifVal = isSts || isSas ? (prevRecord.NilaiFormatif_TP ?? finalNilai) : finalNilai;
    const stsVal = isSts ? finalNilai : (prevRecord.NilaiUTS_STS ?? 0);
    const sasVal = isSas ? finalNilai : (prevRecord.NilaiUAS_SAS ?? 0);
    
    const calculatedNA = (isSts || isSas) 
      ? Math.round(((formatifVal || 75) * 0.4) + ((stsVal || formatifVal || 75) * 0.3) + ((sasVal || formatifVal || 75) * 0.3))
      : finalNilai;

    const capaianTinggi = calculatedNA >= 80 
      ? `Menunjukkan penguasaan capaian pembelajaran yang sangat baik pada materi ${mapel}.` 
      : calculatedNA >= 70 
      ? `Menunjukkan penguasaan materi ${mapel} yang memadai, perlu pendampingan pada sub-kompetensi tertentu.` 
      : '';
    const capaianRendah = calculatedNA < 70 
      ? `Perlu peningkatan dan pendampingan remedial intensif pada kompetensi ${mapel}.` 
      : '';

    const newNilaiRecord = {
      ...prevRecord,
      id: prevRecord.id || `NIL-${Date.now()}`,
      NilaiID: prevRecord.NilaiID || `NIL-${Date.now()}`,
      Key: `${targetStudentId}_${semester}_${mapel}`,
      SiswaID: targetStudentId,
      NISN: targetNisn,
      NamaSiswa: targetNama,
      Kelas: targetKelas,
      Mapel: mapel,
      mataPelajaran: mapel,
      Semester: semester,
      TahunAjaran: tahunAjaran,
      NilaiFormatif_TP: formatifVal,
      NilaiUTS_STS: stsVal,
      NilaiUAS_SAS: sasVal,
      NilaiAkhir: calculatedNA,
      NilaiAngka: calculatedNA,
      Predikat: calculatedNA >= 90 ? 'A' : calculatedNA >= 80 ? 'B' : calculatedNA >= 70 ? 'C' : 'D',
      CapaianKompetensi: `${capaianTinggi} ${capaianRendah}`.trim() || 'Tercapai sesuai standar kompetensi.',
      StatusTuntas: calculatedNA >= 75 ? 'TUNTAS' : 'BELUM TUNTAS',
      SumberPenilaian: 'CBT_ONLINE',
      IdUjianCBT: normalizedResult.idUjian,
      UpdatedAt: nowIso
    };

    if (existingNilaiIdx >= 0) {
      currentNilaiList[existingNilaiIdx] = newNilaiRecord;
    } else {
      currentNilaiList.push(newNilaiRecord);
    }
    db.set('nilai', currentNilaiList);
    db.set('academic_grades', currentNilaiList);

    try {
      const currentGradesMap = (db.get('nilai_akademik_map') as any) || {};
      const gradeKeys = [
        `${targetStudentId}_${semester}_${mapel}`,
        `${targetNisn}_${semester}_${mapel}`,
        `${targetNama}_${semester}_${mapel}`
      ];
      const entryMap = {
        nilaiAkhir: calculatedNA,
        rataFormatif: formatifVal,
        sts: stsVal,
        sas: sasVal,
        deskripsiTinggi: capaianTinggi,
        deskripsiRendah: capaianRendah
      };
      gradeKeys.forEach(k => { currentGradesMap[k] = entryMap; });
      db.set('nilai_akademik_map', currentGradesMap);
    } catch {}
  } catch (errDb) {
    console.warn('[submitCbtExamResult] Local DB store error:', errDb);
  }

  // 2. Kirim langsung ke Google Spreadsheet via Backend API (/api/cbt/submit-ujian)
  let backendSuccess = false;
  let backendMsg = '';
  try {
    const res = await fetch('/api/cbt/submit-ujian', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submission: normalizedResult,
        jawabanDetail: payload.jawabanDetail || []
      })
    });
    const data = await res.json();
    if (data?.success) {
      backendSuccess = true;
      backendMsg = data.message || '';
    }
  } catch (fetchErr) {
    console.warn('[submitCbtExamResult] Backend API push error:', fetchErr);
  }

  // 3. Fallback direct call to GAS submitHasilUjian if available
  try {
    const scriptUrl = getStoredGasUrl();
    if (scriptUrl) {
      fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'submitHasilUjian',
          idUjian: normalizedResult.idUjian,
          idJadwal: normalizedResult.idJadwal,
          mapel: normalizedResult.mapel,
          jenjang: normalizedResult.jenjang,
          kelas: normalizedResult.kelas,
          nisn: normalizedResult.nisn,
          namaSiswa: normalizedResult.namaSiswa,
          nilaiMentah: normalizedResult.nilaiMentah,
          nilaiAkhir: normalizedResult.nilaiAkhir,
          benar: normalizedResult.benar,
          salah: normalizedResult.salah,
          totalSoal: normalizedResult.totalSoal,
          pelanggaran: normalizedResult.pelanggaran,
          status: normalizedResult.status,
          durasi: normalizedResult.durasi,
          tahunAjaran: normalizedResult.tahunAjaran,
          token: normalizedResult.token
        })
      }).catch(errGas => console.warn('[submitCbtExamResult] Direct GAS push error:', errGas));
    }
  } catch {}

  // 4. Trigger universal system events so all CBT tabs & reports update automatically
  window.dispatchEvent(new CustomEvent('erp-cbt-updated', { detail: { action: 'SUBMIT_UJIAN', idHasil, nilai: finalNilai } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'hasil_ujian' } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_results' } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'nilai' } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'nilai_akademik_map' } }));
  window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'HASIL_UJIAN' } }));
  window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'NILAI' } }));
  window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'LOG_UJIAN' } }));

  return {
    success: backendSuccess,
    message: backendMsg || 'Hasil ujian berhasil disimpan & disinkronkan ke Google Spreadsheet!',
    idHasil,
    nilai: finalNilai
  };
}
