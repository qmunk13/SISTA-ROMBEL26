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

  const cleanNisn = String(payload.nisn || payload.NISN || '').replace(/^'+/, '').trim();
  const examId = String(payload.idUjian || payload.UjianID || payload.ujianId || payload.idJadwal || 'UJ-001').trim();
  const jawabanDetail = Array.isArray(payload.jawabanDetail) ? payload.jawabanDetail : [];

  const normalizedResult = {
    id: idHasil,
    HasilUjianID: idHasil,
    idHasil: idHasil,
    UjianID: examId,
    idUjian: examId,
    idJadwal: payload.idJadwal || examId || 'JDW-001',
    mapel: payload.mapel,
    NamaUjian: payload.namaUjian || payload.mapel,
    jenjang: payload.jenjang || 'SMA',
    kelas: payload.kelas,
    nisn: cleanNisn,
    NISN: cleanNisn,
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
    idAsesmen: examId || 'AS-01',
    jenisAsesmen: payload.jenisAsesmen || 'SUMATIF',
    token: payload.token || '-',
    JawabanDetailJSON: jawabanDetail.length > 0 ? JSON.stringify(jawabanDetail) : undefined,
    skorEsai: payload.skorEsai,
    statusPenilaianEsai: payload.statusPenilaianEsai,
    alasanNilaiAi: payload.alasanNilaiAi,
    allowOverwrite: payload.allowOverwrite,
    createdAt: nowIso,
    CreatedAt: nowIso
  };

  // 1. Simpan ke database lokal MockDb dengan skipPush: true agar tidak memicu AutoSync race (endpoint khusus /api/cbt/submit-ujian menangani push ke GAS)
  try {
    const existingHasil = (db.get('hasil_ujian') as any[]) || [];
    const filteredHasil = existingHasil.filter(h => {
      const hEx = String(h.idUjian || h.UjianID || '').trim();
      const hNisn = String(h.nisn || h.NISN || '').replace(/^'+/, '').trim();
      return !(hEx === examId && hNisn === cleanNisn);
    });
    db.set('hasil_ujian', [normalizedResult, ...filteredHasil], { skipPush: true });

    const existingCbtResults = (db.get('cbt_exam_results') as any[]) || [];
    const filteredCbtResults = existingCbtResults.filter(r => {
      const rEx = String(r.examId || r.UjianID || r.idUjian || '').trim();
      const rNisn = String(r.studentId || r.nisn || r.NISN || '').replace(/^'+/, '').trim();
      return !(rEx === examId && rNisn === cleanNisn);
    });
    db.set('cbt_exam_results', [normalizedResult, ...filteredCbtResults], { skipPush: true });
    db.set('cbt_results', [normalizedResult, ...filteredCbtResults], { skipPush: true });

    // Simpan rincian JAWABAN lokal agar Lembar Jawaban & cache sinkron
    if (jawabanDetail.length > 0) {
      const existingJwb = (db.get('cbt_answers') as any[]) || [];
      const newJwbRows = jawabanDetail.map((jd, idx) => ({
        JawabanID: `JAW-${examId}-${cleanNisn}-${jd.nomorSoal || idx + 1}`,
        UjianID: examId,
        SiswaID: payload.siswaId || payload.studentId || cleanNisn,
        NISN: cleanNisn,
        NamaSiswa: payload.namaSiswa || 'Siswa',
        Kelas: payload.kelas || '-',
        BankSoalID: payload.bankSoalId || examId,
        NomorSoal: jd.nomorSoal || idx + 1,
        JawabanSiswa: jd.jawabanSiswa || '-',
        KunciJawaban: jd.kunci || '-',
        IsCorrect: jd.isCorrect ? 'BENAR' : 'SALAH',
        Nilai: jd.isCorrect ? (jd.bobot || 1) : 0,
        Tanggal: nowDate,
        CreatedAt: nowIso
      }));
      const newJwbIds = new Set(newJwbRows.map(j => j.JawabanID));
      const mergedJwb = [...existingJwb.filter(j => !newJwbIds.has(j.JawabanID || j.id)), ...newJwbRows];
      db.set('cbt_answers', mergedJwb, { skipPush: true });
      db.set('jawaban_ujian', mergedJwb, { skipPush: true });
    }

    // Hapus draft lokal pada cache exam_drafts & cbt_draft_answers
    for (const draftKey of ['exam_drafts', 'cbt_draft_answers']) {
      const drafts = (db.get(draftKey) as any[]) || [];
      if (Array.isArray(drafts) && drafts.length > 0) {
        const cleanedDrafts = drafts.filter(d => {
          const dEx = String(d.UjianID || d.ujianId || d.TugasID || d.tugasId || '').trim();
          const dNisn = String(d.NISN || d.nisn || d.SiswaID || d.siswaId || '').replace(/^'+/, '').trim();
          return !(dEx === examId && dNisn === cleanNisn);
        });
        db.set(draftKey, cleanedDrafts, { skipPush: true });
      }
    }

    // Update log ujian lokal (deduplikasi per UjianID + NISN)
    const existingLogs = (db.get('exam_logs') as any[]) || [];
    const filteredLogs = existingLogs.filter(l => {
      const lEx = String(l.UjianID || l.ujianId || '').trim();
      const lNisn = String(l.NISN || l.nisn || '').replace(/^'+/, '').trim();
      const lStatus = String(l.Status || l.status || '').toUpperCase();
      return !(lEx === examId && lNisn === cleanNisn && lStatus === 'SELESAI');
    });
    const newLog = {
      LogUjianID: `LOG-CBT-${examId}-${cleanNisn}`,
      UjianID: examId,
      SiswaID: payload.siswaId || payload.studentId || cleanNisn,
      NISN: cleanNisn,
      NamaSiswa: payload.namaSiswa || 'Siswa',
      Jenjang: payload.jenjang || 'SMA',
      Kelas: payload.kelas || '-',
      Waktu: nowIso,
      Aktivitas: `Selesai mengerjakan ujian ${payload.mapel || 'CBT'} (Nilai: ${finalNilai})`,
      Pelanggaran: payload.pelanggaran || 0,
      Token: payload.token || '-',
      IPAddress: '127.0.0.1',
      Status: 'SELESAI'
    };
    const mergedLogs = [newLog, ...filteredLogs];
    db.set('exam_logs', mergedLogs, { skipPush: true });
    db.set('cbt_proktor_logs', mergedLogs, { skipPush: true });

    // 1.b. Sinkronisasi otomatis ke Buku Nilai Akademik & Rapor (hanya kolom kanonik 25 kolom NILAI)
    const mapel = normalizedResult.mapel || payload.mapel || 'Mata Pelajaran';
    const semester = normalizedResult.semester || payload.semester || 'Ganjil';
    const tahunAjaran = normalizedResult.tahunAjaran || payload.tahunAjaran || '2026/2027';
    const jenisUpper = String(payload.jenisAsesmen || payload.namaUjian || examId || '').toUpperCase();
    const isSts = jenisUpper.includes('STS') || jenisUpper.includes('UTS') || jenisUpper.includes('TENGAH');
    const isSas = jenisUpper.includes('SAS') || jenisUpper.includes('UAS') || jenisUpper.includes('AKHIR');

    const allStudents = (db.get('students') as any[]) || (db.get('users') as any[]) || [];
    const studentRef = allStudents.find((s: any) =>
      (cleanNisn && (String(s.nisn || '').replace(/^'+/, '') === cleanNisn || s.nis === cleanNisn || s.username === cleanNisn)) ||
      (payload.studentId && (s.id === payload.studentId || s.siswaId === payload.studentId)) ||
      (payload.namaSiswa && s.name && s.name.trim().toLowerCase() === payload.namaSiswa.trim().toLowerCase())
    );
    const targetStudentId = payload.studentId || payload.siswaId || studentRef?.id || cleanNisn || `SIS-${Date.now()}`;
    const targetKelas = payload.kelas || studentRef?.class || studentRef?.kelas || studentRef?.rombel || 'Kelas X';
    const targetNisn = cleanNisn || String(studentRef?.nisn || studentRef?.nis || '-').replace(/^'+/, '');
    const targetNama = payload.namaSiswa || studentRef?.name || studentRef?.nama || 'Siswa';

    const currentNilaiList = ((db.get('nilai') as any[]) || []).filter(Boolean);
    const existingNilaiIdx = currentNilaiList.findIndex((m: any) => {
      const mNisn = String(m.NISN || m.nisn || '').replace(/^'+/, '').trim();
      const matchS = m.SiswaID === targetStudentId || (targetNisn !== '-' && mNisn === targetNisn);
      const matchM = String(m.Mapel || m.mataPelajaran || '').trim().toLowerCase() === mapel.trim().toLowerCase();
      const matchSem = !m.Semester || String(m.Semester).toLowerCase() === semester.toLowerCase();
      const matchTipe = String(m.TipePenilaian || '').toUpperCase() === 'UJIAN_CBT';
      return matchS && matchM && matchSem && matchTipe;
    });

    const prevRecord = existingNilaiIdx >= 0 ? currentNilaiList[existingNilaiIdx] : {};
    const formatifVal = prevRecord.NilaiFormatif_TP ?? '';
    const stsVal = isSts ? finalNilai : (isSas ? (prevRecord.NilaiUTS_STS ?? '') : finalNilai);
    const sasVal = isSas ? finalNilai : (prevRecord.NilaiUAS_SAS ?? '');
    const calculatedNA = finalNilai;

    const capaianTinggi = calculatedNA >= 80
      ? `Menunjukkan penguasaan capaian pembelajaran yang sangat baik pada materi ${mapel}.`
      : calculatedNA >= 70
        ? `Menunjukkan penguasaan materi ${mapel} yang memadai, perlu pendampingan pada sub-kompetensi tertentu.`
        : '';
    const capaianRendah = calculatedNA < 70
      ? `Perlu peningkatan dan pendampingan remedial intensif pada kompetensi ${mapel}.`
      : '';

    const newNilaiRecord = {
      NilaiID: prevRecord.NilaiID || `NIL_CBT_${examId}_${targetNisn || targetStudentId}`,
      SiswaID: targetStudentId,
      NISN: targetNisn,
      NamaSiswa: targetNama,
      Kelas: targetKelas,
      Mapel: mapel,
      Guru: payload.guru || prevRecord.Guru || 'Guru Pengampu',
      Semester: semester,
      TahunAjaran: tahunAjaran,
      TipePenilaian: 'UJIAN_CBT',
      SumberNilai: 'Ujian CBT Online',
      JudulPenilaian: payload.namaUjian || mapel,
      NilaiAngka: calculatedNA,
      NilaiFormatif_TP: formatifVal,
      NilaiUTS_STS: stsVal,
      NilaiUAS_SAS: sasVal,
      NilaiAkhir: calculatedNA,
      KKM: 75,
      Predikat: calculatedNA >= 90 ? 'A' : calculatedNA >= 80 ? 'B' : calculatedNA >= 70 ? 'C' : 'D',
      CapaianKompetensi: `${capaianTinggi} ${capaianRendah}`.trim() || 'Tercapai sesuai standar kompetensi.',
      StatusTuntas: calculatedNA >= 75 ? 'TUNTAS' : 'REMEDIAL',
      Keterangan: `Selesai CBT (Benar: ${payload.benar ?? 0}, Salah: ${payload.salah ?? 0}, Pelanggaran: ${payload.pelanggaran ?? 0})`,
      TanggalPenilaian: nowDate,
      CreatedAt: prevRecord.CreatedAt || nowIso,
      UpdatedAt: nowIso
    };

    if (existingNilaiIdx >= 0) {
      currentNilaiList[existingNilaiIdx] = newNilaiRecord;
    } else {
      currentNilaiList.push(newNilaiRecord);
    }
    db.set('nilai', currentNilaiList, { skipPush: true });
    db.set('academic_grades', currentNilaiList, { skipPush: true });

    try {
      const rawGradesMap = db.get('nilai_akademik_map') as any;
      const currentGradesMap: Record<string, any> =
        rawGradesMap && typeof rawGradesMap === 'object' && !Array.isArray(rawGradesMap)
          ? { ...rawGradesMap }
          : {};
      const gradeKeys = [
        `${targetStudentId}_${semester}_${mapel}`,
        `${targetNisn}_${semester}_${mapel}`,
        `${targetNama}_${semester}_${mapel}`
      ];
      const entryMap = {
        nilaiAkhir: calculatedNA,
        rataFormatif: Number(formatifVal) || calculatedNA,
        sts: Number(stsVal) || 0,
        sas: Number(sasVal) || 0,
        deskripsiTinggi: capaianTinggi,
        deskripsiRendah: capaianRendah
      };
      gradeKeys.forEach(k => { currentGradesMap[k] = entryMap; });
      db.set('nilai_akademik_map', currentGradesMap, { skipPush: true });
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
        jawabanDetail,
        scriptUrl: getStoredGasUrl()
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

  // 3. Fallback darurat ke GAS submitHasilUjian HANYA jika backend API gagal (hindari double-write & duplikasi LOG_UJIAN)
  if (!backendSuccess) {
    try {
      const scriptUrl = getStoredGasUrl();
      if (scriptUrl) {
        const gasRes = await fetch(scriptUrl, {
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
        });
        if (gasRes.ok) {
          backendSuccess = true;
          backendMsg = 'Hasil ujian berhasil disimpan melalui jalur cadangan GAS!';
        }
      }
    } catch (errGas) {
      console.warn('[submitCbtExamResult] Direct GAS fallback error:', errGas);
    }
  }

  // 4. Trigger universal system events (skipPush: true agar tidak memicu AutoSync push ganda)
  window.dispatchEvent(new CustomEvent('erp-cbt-updated', { detail: { action: 'SUBMIT_UJIAN', idHasil, nilai: finalNilai, examId } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'hasil_ujian', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_results', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'nilai', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'nilai_akademik_map', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'exam_logs', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_answers', skipPush: true } }));
  window.dispatchEvent(new CustomEvent('erp-db-synced', { detail: { key: 'HASIL_UJIAN', skipPush: true } }));

  return {
    success: backendSuccess,
    message: backendMsg || 'Hasil ujian berhasil disimpan & disinkronkan ke Google Spreadsheet!',
    idHasil,
    nilai: finalNilai
  };
}
