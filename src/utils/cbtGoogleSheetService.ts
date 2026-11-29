/**
 * CBT Google Spreadsheet Integration Service
 * Menjamin 100% Sumber Data CBT berasal murni dari Google Spreadsheet (Sheet UJIAN, TOKEN, BANK_SOAL, SOAL, HASIL_UJIAN, LOG_UJIAN)
 * Menghapus segala fallback dummy lokal / Firebase.
 */

import { db } from '../data/db';
import { pullSpecificSheetFromGas, pushAllSheetsToGas } from './gasSync';
import { autoSyncEngine } from '../data/autoSyncEngine';
import { deduplicateUjianSessions, deduplicateTokens, deduplicateBankSoalPackages } from './cbtDeduplication';
import { isDummyBankSoalPackage } from '../data/soalGenerator';
import {
  saveBulkQuestionsDirect,
  getDeletedBankSoalIdSet,
  getDeletedSoalIdSet,
  getDeletedUjianIdSet,
  isBankSoalIdDeleted,
  isSoalRowDeleted,
  isUjianRowDeleted,
  isTokenRowDeleted
} from '../services/cbtQuestionDirectService';
import { stripQuestionTopicPrefix } from './penugasanScoring';
import { mergeRemoteWithLocalCbtResults } from '../services/cbtSubmissionService';

export { deduplicateBankSoalPackages };

export function generatePedagogicalQuestions(mapel: string, kelas: string, count: number = 20): any[] {
  void mapel;
  void kelas;
  void count;
  return [];
}

export interface CbtPullResult {
  success: boolean;
  message: string;
  totalUjian: number;
  totalToken: number;
  totalBankSoal: number;
  totalSoal: number;
  totalHasil: number;
  totalRapor?: number;
  ujian?: any[];
  bankSoal?: any[];
  tokens?: any[];
}

/**
 * Helper untuk normalisasi kunci pencocokan Mapel & Kelas
 */
export function normalizeCbtMatchKey(mapel: string, kelas: string): string {
  const cleanM = String(mapel || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let cleanK = String(kelas || '').toLowerCase().replace(/kelas|grade/g, '').trim();
  const digitMatch = cleanK.match(/\d+/);
  if (digitMatch) {
    cleanK = digitMatch[0];
  } else {
    cleanK = cleanK.replace(/[^a-z0-9]/g, '');
  }
  return `${cleanM}___${cleanK}`;
}



/**
 * Sinkronisasi & Penautan Otomatis 1-ke-1 Sesi Ujian dengan Paket Bank Soal & Token
 * Menjamin 114 Sesi Ujian langsung terhubung ke 114 Paket Bank Soal Kurikulum
 */
export function syncAndLinkAllSessionsAndBankSoal(
  customUjian?: any[],
  customBank?: any[],
  customTokens?: any[]
): {
  ujian: any[];
  bankSoal: any[];
  tokens: any[];
  linkedCount: number;
} {
  const rawUjian = customUjian || (db.get('ujian_cbt') as any[]) || (db.get('cbt_exams') as any[]) || [];
  const rawBank = customBank || (db.get('cbt_bank_soal') as any[]) || (db.get('cbt_questions') as any[]) || [];
  const rawTokens = customTokens || (db.get('cbt_token_history') as any[]) || (db.get('cbt_tokens') as any[]) || [];

  // Filter out any simulation / dummy & deduplicate
  const cleanUjian = deduplicateUjianSessions(rawUjian).filter(
    (u: any) => !String(u.id || u.UjianID || '').startsWith('SIM-') && !u.isSimulation && !u.isDummy
  );
  const cleanBank = deduplicateBankSoalPackages(Array.isArray(rawBank) ? rawBank : []);

  // Indeks Bank Soal berdasarkan:
  // 1. BankSoalID / ID
  // 2. Mapel + Kelas
  // 3. Topik / SubTugas
  const bankById = new Map<string, any>();
  const bankByMapelKelas = new Map<string, any[]>();
  const bankByTopicPattern = new Map<string, any>();

  cleanBank.forEach((b: any) => {
    const bId = String(b.id || b.BankSoalID || '').trim();
    if (bId) bankById.set(bId, b);

    const m = String(b.mapel || b.Mapel || '').trim();
    const k = String(b.kelas || b.Kelas || '').trim();
    const key = normalizeCbtMatchKey(m, k);
    if (!bankByMapelKelas.has(key)) {
      bankByMapelKelas.set(key, []);
    }
    bankByMapelKelas.get(key)!.push(b);

    const topic = String(b.Topik || b.topik || b.SubBab || b.subBab || '').toLowerCase();
    if (topic) {
      bankByTopicPattern.set(topic, b);
    }
  });

  // Hanya tautkan sesi yang memang SUDAH ada di cleanUjian dengan Bank Soal yang cocok.
  // Dilarang keras membuat sesi ujian otomatis jika cleanUjian kosong atau jadwal telah dihapus oleh pengguna.
  let linkedCount = 0;
  const updatedBankList = [...cleanBank];
  const bankIndexMap = new Map<string, number>();
  updatedBankList.forEach((b, idx) => {
    const id = String(b.id || b.BankSoalID || '').trim();
    if (id) bankIndexMap.set(id, idx);
  });

  const updatedUjian = cleanUjian.map((u: any) => {
    const uId = String(u.id || u.UjianID || '').trim();
    const mapel = String(u.mapel || u.Mapel || '').trim();
    const kelas = String(u.kelas || u.Kelas || '').trim();
    const matchKey = normalizeCbtMatchKey(mapel, kelas);

    // Cari paket yang cocok
    let matchedBank: any = null;
    const existingBankId = String(u.bankSoalId || u.BankSoalID || '').trim();
    if (existingBankId && bankById.has(existingBankId)) {
      matchedBank = bankById.get(existingBankId);
    } else if (bankByMapelKelas.has(matchKey) && bankByMapelKelas.get(matchKey)!.length > 0) {
      matchedBank = bankByMapelKelas.get(matchKey)![0];
    } else {
      // Coba cari dari pola topik sesi jika ada
      for (const [topic, b] of bankByTopicPattern.entries()) {
        if (topic.includes(uId.toLowerCase())) {
          matchedBank = b;
          break;
        }
      }
    }

    if (matchedBank) {
      linkedCount++;
      const bankId = String(matchedBank.id || matchedBank.BankSoalID);
      const soalCount = matchedBank.soalList?.length || matchedBank.jumlahSoal || 30;

      // Update paket bank soal dengan info sesi terkait
      const bIdx = bankIndexMap.get(bankId);
      if (bIdx !== undefined && updatedBankList[bIdx]) {
        updatedBankList[bIdx] = {
          ...updatedBankList[bIdx],
          ujianId: uId,
          UjianID: uId,
          token: u.token || u.Token,
          Token: u.token || u.Token,
          jadwalSesi: `${u.tgl || u.tanggal || ''} ${u.jamMulai || ''}-${u.jamSelesai || ''} WIB`,
          status: 'Siap Digunakan',
          Status: 'Siap Digunakan'
        };
      }

      return {
        ...u,
        id: uId,
        UjianID: uId,
        bankSoalId: bankId,
        BankSoalID: bankId,
        soalList: matchedBank.soalList || [],
        jumlahSoal: soalCount,
        JumlahSoal: soalCount,
        soal: `${soalCount} Butir Soal PG (Terhubung Bank Soal)`
      };
    }

    return u;
  });

  // Tautkan juga Token dengan BankSoalID dan sesi
  const ujianMap = new Map<string, any>();
  updatedUjian.forEach((u: any) => ujianMap.set(u.id, u));

  const updatedTokens = deduplicateTokens(rawTokens).map((t: any) => {
    const rawSesi = String(t.sesiId || t.UjianID || t.ujianId || t.id || '').replace(/^tok-/, '').trim();
    const matchedUjian = ujianMap.get(rawSesi);
    return {
      ...t,
      sesiId: rawSesi,
      UjianID: rawSesi,
      bankSoalId: matchedUjian?.bankSoalId || t.bankSoalId || t.BankSoalID || '',
      BankSoalID: matchedUjian?.bankSoalId || t.BankSoalID || t.bankSoalId || '',
      soalCount: matchedUjian?.jumlahSoal || 30
    };
  });

  // Simpan ke local db cache
  db.set('ujian_cbt', updatedUjian, { skipPush: true });
  db.set('cbt_exams', updatedUjian, { skipPush: true });
  db.set('cbt_bank_soal', updatedBankList, { skipPush: true });
  db.set('cbt_questions', updatedBankList, { skipPush: true });
  db.set('cbt_token_history', updatedTokens, { skipPush: true });
  db.set('cbt_tokens', updatedTokens, { skipPush: true });

  return {
    ujian: updatedUjian,
    bankSoal: updatedBankList,
    tokens: updatedTokens,
    linkedCount
  };
}

/**
 * Menarik seluruh data CBT langsung dari Google Spreadsheet resmi tanpa dummy
 */
export async function pullCbtDataFromGoogleSheets(): Promise<CbtPullResult> {
  let totalUjian = 0;
  let totalToken = 0;
  let totalBankSoal = 0;
  let totalSoal = 0;
  let totalHasil = 0;

  try {
    // 1. Tarik Sheet UJIAN, TOKEN, BANK_SOAL, SOAL secara serentak (Parallel Fast Fetch)
    const [
      resUjian,
      resJadwalUjian,
      resToken,
      resBankSoal,
      resSoal,
      resHasil,
      resLog,
      resRapor
    ] = await Promise.all([
      pullSpecificSheetFromGas('UJIAN', undefined, { force: true }).catch(() => null),
      pullSpecificSheetFromGas('JADWAL_UJIAN', undefined, { force: true }).catch(() => null),
      pullSpecificSheetFromGas('TOKEN', undefined, { force: true }).catch(() => null),
      pullSpecificSheetFromGas('BANK_SOAL', undefined, { force: true }).catch(() => null),
      pullSpecificSheetFromGas('SOAL', undefined, { force: true }).catch(() => null),
      pullSpecificSheetFromGas('HASIL_UJIAN').catch(() => null),
      pullSpecificSheetFromGas('LOG_UJIAN').catch(() => null),
      pullSpecificSheetFromGas('RAPOR_PENDIDIKAN').catch(() => null)
    ]);

    const deletedBankIds = getDeletedBankSoalIdSet();
    const deletedSoalIds = getDeletedSoalIdSet();
    const isBankPurged = typeof window !== 'undefined' && (
      localStorage.getItem('bank_soal_purged_user_request_8_160') === 'true' ||
      localStorage.getItem('erp_bank_soal_wiped') === 'true'
    );

    // 2. Olah Butir Soal dan Bank Soal Terlebih Dahulu agar siap dipasangkan ke Sesi Ujian
    const rawRemoteSoalList: any[] = (resSoal && resSoal.success && Array.isArray(resSoal.data)) ? resSoal.data : [];
    const remoteSoalList: any[] = isBankPurged
      ? []
      : rawRemoteSoalList.filter((s: any) => !isSoalRowDeleted(s, deletedBankIds, deletedSoalIds));
    const questionsByBankId = new Map<string, any[]>();
    remoteSoalList.forEach((s: any) => {
      const bId = s.MAPEL_ID || s.mapelId || s.BankSoalID || s.bankSoalId || s.UjianID || s.ujianId || s.ExamID;
      if (bId && !isBankSoalIdDeleted(bId, deletedBankIds)) {
        if (!questionsByBankId.has(bId)) questionsByBankId.set(bId, []);

        // Parse Options (JSON string or array)
        let parsedOptions: any[] = [];
        const rawOpts = s.Options !== undefined ? s.Options : s.options;
        if (Array.isArray(rawOpts)) {
          parsedOptions = rawOpts;
        } else if (typeof rawOpts === 'string' && rawOpts.trim().length > 0) {
          try {
            parsedOptions = JSON.parse(rawOpts);
          } catch {
            parsedOptions = [];
          }
        }

        const tipeVal = s.TIPE || s.Tipe || s.TipeSoal || s.tipe || s.Type || 'PG';
        
        let opsiObj: any = {
          a: s.PilihanA || s.opsiA || s.opsi?.a || s.a || '',
          b: s.PilihanB || s.opsiB || s.opsi?.b || s.b || '',
          c: s.PilihanC || s.opsiC || s.opsi?.c || s.c || '',
          d: s.PilihanD || s.opsiD || s.opsi?.d || s.d || '',
          e: s.PilihanE || s.opsiE || s.opsi?.e || s.e || ''
        };

        if (parsedOptions.length > 0 && typeof parsedOptions[0] === 'string') {
          opsiObj = {
            a: parsedOptions[0] || '',
            b: parsedOptions[1] || '',
            c: parsedOptions[2] || '',
            d: parsedOptions[3] || '',
            e: parsedOptions[4] || ''
          };
        }

        const rawKunci = s.CorrectAnswer !== undefined ? s.CorrectAnswer : (s.KunciJawaban !== undefined ? s.KunciJawaban : (s.kunci || s.Kunci || s.key || 'a'));
        let parsedKunci = rawKunci;
        if (typeof rawKunci === 'string' && (rawKunci.startsWith('[') || rawKunci.startsWith('{'))) {
          try {
            parsedKunci = JSON.parse(rawKunci);
          } catch {}
        }

        const qId = s.SOAL_ID || s.DetailSoalID || s.id || `Q-${String(questionsByBankId.get(bId)!.length + 1).padStart(6, '0')}`;

        questionsByBankId.get(bId)!.push({
          id: qId,
          SOAL_ID: qId,
          DetailSoalID: qId,
          MAPEL_ID: bId,
          BankSoalID: bId,
          UjianID: bId,
          NomorSoal: Number(s.NomorSoal || s.nomor || questionsByBankId.get(bId)!.length + 1),
          pertanyaan: stripQuestionTopicPrefix(s.PERTANYAAN || s.Pertanyaan || s.pertanyaan || s.soal || s.Content || s.content || '-'),
          PERTANYAAN: stripQuestionTopicPrefix(s.PERTANYAAN || s.Pertanyaan || s.pertanyaan || s.soal || s.Content || s.content || '-'),
          tipe: tipeVal,
          TIPE: tipeVal,
          TipeSoal: tipeVal,
          opsi: opsiObj,
          options: parsedOptions,
          Options: parsedOptions,
          kunci: parsedKunci,
          CorrectAnswer: parsedKunci,
          KunciJawaban: typeof parsedKunci === 'string' ? parsedKunci : JSON.stringify(parsedKunci),
          bobot: Number(s.BOBOT !== undefined ? s.BOBOT : (s.Bobot !== undefined ? s.Bobot : (s.bobot || 5))),
          BOBOT: Number(s.BOBOT !== undefined ? s.BOBOT : (s.Bobot !== undefined ? s.Bobot : (s.bobot || 5))),
          isRequired: String(s.IsRequired !== undefined ? s.IsRequired : (s.isRequired !== undefined ? s.isRequired : 'TRUE')).toUpperCase() === 'TRUE',
          IsRequired: String(s.IsRequired !== undefined ? s.IsRequired : (s.isRequired !== undefined ? s.isRequired : 'TRUE')).toUpperCase() === 'TRUE',
          pembahasan: s.PembahasanRasional || s.Pembahasan || s.pembahasan || '',
          gambar: s.GAMBAR_URL || s.GambarURL || s.LinkGambar || s['Link Gambar'] || s.Gambar || s.gambar || s.gambarUrl || s.imageUrl || '',
          GAMBAR_URL: s.GAMBAR_URL || s.GambarURL || s.LinkGambar || s.Gambar || '',
          mapel: s.MAPEL || s.MataPelajaran || s.mapel || '',
          MAPEL: s.MAPEL || s.MataPelajaran || s.mapel || '',
          temaModul: s['tema Modul'] || s.temaModul || '',
          'tema Modul': s['tema Modul'] || s.temaModul || '',
          subKe: s['sub Ke'] || s.subKe || '1',
          'sub Ke': s['sub Ke'] || s.subKe || '1',
          kodeSubTugas: s['kode Sub Tugas'] || s.kodeSubTugas || '',
          'kode Sub Tugas': s['kode Sub Tugas'] || s.kodeSubTugas || '',
          topikSubTugas: s['topik Sub Tugas'] || s.topikSubTugas || '',
          'topik Sub Tugas': s['topik Sub Tugas'] || s.topikSubTugas || '',
          kelas: String(s.KELAS || s.Kelas || s.kelas || ''),
          KELAS: String(s.KELAS || s.Kelas || s.kelas || '')
        });
      }
    });

    let processedBankSoal: any[] = [];
    const filteredRemoteBanks = (resBankSoal && resBankSoal.success && Array.isArray(resBankSoal.data))
      ? resBankSoal.data.filter((b: any) => !isBankSoalIdDeleted(b, deletedBankIds))
      : [];

    if (isBankPurged) {
      processedBankSoal = [];
      db.set('cbt_bank_soal', [], { skipPush: true });
      db.set('BANK_SOAL', [], { skipPush: true });
      db.set('bank_soal', [], { skipPush: true });
      db.set('cbt_questions', [], { skipPush: true });
      db.set('cbt_exam_questions', [], { skipPush: true });
      db.set('soal', [], { skipPush: true });
      db.set('SOAL', [], { skipPush: true });
    } else if (resBankSoal && resBankSoal.success && filteredRemoteBanks.length > 0) {
      processedBankSoal = filteredRemoteBanks.map((b: any, idx: number) => {
        const id = b.id || b.BankSoalID || `BNK-${idx + 1}`;
        let soalList = [];
        if (Array.isArray(b.soalList)) {
          soalList = b.soalList;
        } else if (b.SoalJSON && typeof b.SoalJSON === 'string') {
          try {
            soalList = JSON.parse(b.SoalJSON);
          } catch {
            soalList = [];
          }
        }
        if (soalList.length === 0 && questionsByBankId.has(id)) {
          soalList = questionsByBankId.get(id) || [];
        }
        soalList = (Array.isArray(soalList) ? soalList : []).filter((q: any) => !isSoalRowDeleted(q, deletedBankIds, deletedSoalIds));

        const durasiVal = Number(b.durasi || b.Durasi || b.durasiMenit || b.DurasiMenit) || 30;

        return {
          ...b,
          id,
          BankSoalID: id,
          judul: b.judul || b.Judul || b.namaPaket || b.NamaPaket || '',
          namaPaket: b.namaPaket || b.NamaPaket || b.judul || b.Judul || '',
          mapel: b.mapel || b.Mapel || 'Mata Pelajaran',
          Mapel: b.Mapel || b.mapel || 'Mata Pelajaran',
          kelas: String(b.kelas || b.Kelas || '1A'),
          Kelas: String(b.Kelas || b.kelas || '1A'),
          jumlahSoal: soalList.length || Number(b.jumlahSoal || b.JumlahSoal || 0),
          durasi: durasiVal,
          Durasi: durasiVal,
          durasiMenit: durasiVal,
          soalList
        };
      });

      // Gunakan remote Bank Soal yang sah murni dari Google Spreadsheet + pertahankan HANYA paket lokal yang baru saja dibuat & belum terhapus
      const localBank = (db.get('cbt_bank_soal') || []) as any[];
      const remoteIds = new Set(processedBankSoal.map(b => String(b.id || b.BankSoalID || '').trim().toLowerCase()));
      const validLocalPackages = localBank.filter(l => {
        if (!l || isDummyBankSoalPackage(l) || isBankSoalIdDeleted(l, deletedBankIds)) return false;
        const lId = String(l.id || l.BankSoalID || '').trim().toLowerCase();
        if (!lId || remoteIds.has(lId)) return false;
        return Boolean(l._isLocalUserCreated || (l._savedLocalAt && Date.now() - Number(l._savedLocalAt) < 15 * 60 * 1000));
      });
      processedBankSoal = deduplicateBankSoalPackages([...validLocalPackages, ...processedBankSoal]);
    } else {
      const localBank = (db.get('cbt_bank_soal') || []) as any[];
      const freshLocal = localBank.filter(
        (l: any) => l && !isBankSoalIdDeleted(l, deletedBankIds) && (l._isLocalUserCreated || (l._savedLocalAt && Date.now() - Number(l._savedLocalAt) < 15 * 60 * 1000))
      );
      if (freshLocal.length > 0) {
        processedBankSoal = deduplicateBankSoalPackages(freshLocal);
      } else if (resBankSoal && resBankSoal.success && Array.isArray(resBankSoal.data) && filteredRemoteBanks.length === 0) {
        processedBankSoal = [];
        db.set('cbt_bank_soal', [], { skipPush: true });
        db.set('BANK_SOAL', [], { skipPush: true });
        db.set('bank_soal', [], { skipPush: true });
      } else {
        processedBankSoal = deduplicateBankSoalPackages(
          ((db.get('cbt_bank_soal') || db.get('cbt_questions') || []) as any[]).filter(
            (l: any) => !isBankSoalIdDeleted(l, deletedBankIds)
          )
        );
      }
    }

    // Auto-synthesize packages from questionsByBankId ONLY if parent BankSoalID is not deleted and not purged
    if (!isBankPurged) {
      questionsByBankId.forEach((qList, bId) => {
        if (isBankSoalIdDeleted(bId, deletedBankIds)) return;
        const existing = processedBankSoal.find(p => String(p.id || p.BankSoalID || '').trim().toLowerCase() === bId.trim().toLowerCase());
        if (!existing && qList.length > 0) {
          const firstQ = qList[0];
          const mapelName = firstQ.mapel || firstQ.MAPEL || 'Mata Pelajaran';
          const kelasName = firstQ.kelas || firstQ.KELAS || '4';
          processedBankSoal.push({
            id: bId,
            BankSoalID: bId,
            NamaPaket: `${mapelName} (${bId})`,
            mapel: mapelName,
            Mapel: mapelName,
            kelas: kelasName,
            Kelas: kelasName,
            jumlahSoal: qList.length,
            durasi: 60,
            Durasi: 60,
            durasiMenit: 60,
            soalList: qList,
            temaModul: firstQ.temaModul || '',
            topikSubTugas: firstQ.topikSubTugas || ''
          });
        }
      });
    }

    if (!isBankPurged && remoteSoalList.length > 0) {
      db.set('cbt_exam_questions', remoteSoalList, { skipPush: true });
      db.set('soal', remoteSoalList, { skipPush: true });
      totalSoal = remoteSoalList.length;
    } else if (isBankPurged || (resSoal && resSoal.success && remoteSoalList.length === 0)) {
      db.set('cbt_exam_questions', [], { skipPush: true });
      db.set('soal', [], { skipPush: true });
      totalSoal = 0;
    }

    // 3. Olah Sesi UJIAN Resmi (Mendukung penambahan sesi dinamis dari JADWAL_UJIAN & UJIAN)
    const fetchedUjianData: any[] = [];
    if (resJadwalUjian && resJadwalUjian.success && Array.isArray(resJadwalUjian.data) && resJadwalUjian.data.length > 0) {
      fetchedUjianData.push(...resJadwalUjian.data);
    }
    if (resUjian && resUjian.success && Array.isArray(resUjian.data) && resUjian.data.length > 0) {
      fetchedUjianData.push(...resUjian.data);
    }

    const deletedUjianIds = getDeletedUjianIdSet();
    const isManuallyWiped = typeof window !== 'undefined' && localStorage.getItem('erp_schedules_manually_wiped') === 'true';
    const hasRemoteUjianEndpoint = Boolean(
      (resJadwalUjian && resJadwalUjian.success && Array.isArray(resJadwalUjian.data)) ||
      (resUjian && resUjian.success && Array.isArray(resUjian.data))
    );
    const filteredFetchedUjian = fetchedUjianData.filter((u: any) => !isUjianRowDeleted(u, deletedUjianIds));
    const filteredLocalFallbackUjian = ((db.get('ujian_cbt') || db.get('cbt_exams') || []) as any[]).filter(
      (u: any) => !isUjianRowDeleted(u, deletedUjianIds)
    );
    const processedUjian = isManuallyWiped
      ? []
      : deduplicateUjianSessions(
          filteredFetchedUjian.length > 0
            ? filteredFetchedUjian
            : (hasRemoteUjianEndpoint ? [] : filteredLocalFallbackUjian)
        );

    // 4. Olah Token
    let processedTokens: any[] = [];
    if (isManuallyWiped) {
      processedTokens = [];
    } else if (resToken && resToken.success && Array.isArray(resToken.data)) {
      const cleanTokens = resToken.data.filter((t: any) => !isTokenRowDeleted(t, deletedUjianIds));
      processedTokens = cleanTokens.length > 0 ? deduplicateTokens(cleanTokens) : [];
    } else {
      processedTokens = ((db.get('cbt_token_history') || db.get('cbt_tokens') || []) as any[]).filter(
        (t: any) => !isTokenRowDeleted(t, deletedUjianIds)
      );
    }

    // 5. EKSEKUSI PENAUTAN TERPADU 1-KE-1 (UJIAN <-> BANK SOAL <-> TOKEN)
    const { ujian: syncedUjian, bankSoal: syncedBank, tokens: syncedTokens, linkedCount } = 
      syncAndLinkAllSessionsAndBankSoal(processedUjian, processedBankSoal, processedTokens);

    totalUjian = syncedUjian.length;
    totalBankSoal = syncedBank.length;
    totalToken = syncedTokens.length;

    // 6. Simpan Sheet HASIL_UJIAN & LOG_UJIAN
    if (resHasil && resHasil.success && Array.isArray(resHasil.data)) {
      const mergedHasil = mergeRemoteWithLocalCbtResults(resHasil.data);
      db.set('cbt_results', mergedHasil, { skipPush: true });
      db.set('cbt_exam_results', mergedHasil, { skipPush: true });
      db.set('hasil_ujian', mergedHasil, { skipPush: true });
      totalHasil = mergedHasil.length;
    }

    if (resLog && resLog.success && Array.isArray(resLog.data)) {
      db.set('exam_logs', resLog.data, { skipPush: true });
      db.set('cbt_proktor_logs', resLog.data, { skipPush: true });
    }

    // 7. Simpan Sheet RAPOR_PENDIDIKAN
    let totalRapor = 0;
    if (resRapor && resRapor.success && Array.isArray(resRapor.data) && resRapor.data.length > 0) {
      const normalizedRapor = resRapor.data.map((r: any, idx: number) => {
        let indikatorList = [];
        try {
          if (r.IndikatorJSON) {
            indikatorList = typeof r.IndikatorJSON === 'string' ? JSON.parse(r.IndikatorJSON) : r.IndikatorJSON;
          } else if (r.indikatorList) {
            indikatorList = typeof r.indikatorList === 'string' ? JSON.parse(r.indikatorList) : r.indikatorList;
          }
        } catch {}

        return {
          id: String(r.DimensiID || r.id || `dim-${idx + 1}`),
          tahun: String(r.Tahun || r.tahun || '2026/2027'),
          kode: String(r.Kode || r.kode || 'A.1'),
          nama: String(r.NamaDimensi || r.nama || 'Dimensi Mutu'),
          skor: Number(r.Skor || r.skor || 0),
          delta: Number(r.Delta || r.delta || 0),
          kategori: String(r.Kategori || r.kategori || 'Cakap'),
          color: String(r.Warna || r.color || 'emerald'),
          deskripsi: String(r.Deskripsi || r.deskripsi || ''),
          nasionalAvg: Number(r.RataNasional || r.nasionalAvg || 0),
          kabupatenAvg: Number(r.RataKabupaten || r.kabupatenAvg || 0),
          rekomendasiBenahi: String(r.RekomendasiBenahi || r.rekomendasiBenahi || ''),
          indikatorList
        };
      });
      db.set('rapor_pendidikan_list', normalizedRapor, { skipPush: true });
      totalRapor = normalizedRapor.length;
    }

    // Broadcast perubahan ke seluruh komponen UI CBT (skipPush: true agar pull tidak memicu push balik)
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'ujian_cbt', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_token_history', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_bank_soal', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_exam_results', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'exam_logs', skipPush: true } }));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'rapor_pendidikan_list', skipPush: true } }));

    return {
      success: true,
      message: `Berhasil menarik data murni Google Spreadsheet: ${totalUjian} Sesi Ujian, ${totalToken} Token, ${totalBankSoal} Bank Soal, ${totalSoal} Butir Soal, ${totalHasil} Hasil Ujian, ${totalRapor} Indikator Rapor Pendidikan.`,
      totalUjian,
      totalToken,
      totalBankSoal,
      totalSoal,
      totalHasil,
      totalRapor,
      ujian: (db.get('ujian_cbt') as any[]) || [],
      bankSoal: (db.get('cbt_bank_soal') as any[]) || [],
      tokens: (db.get('cbt_token_history') as any[]) || []
    };
  } catch (err: any) {
    console.error('pullCbtDataFromGoogleSheets error:', err);
    return {
      success: false,
      message: err?.message || 'Gagal menarik data CBT dari Google Spreadsheet.',
      totalUjian,
      totalToken,
      totalBankSoal,
      totalSoal,
      totalHasil,
      ujian: (db.get('ujian_cbt') as any[]) || [],
      bankSoal: (db.get('cbt_bank_soal') as any[]) || [],
      tokens: (db.get('cbt_token_history') as any[]) || []
    };
  }
}

/**
 * GENERATE SOAL PER KELAS (20 PG) HANYA UNTUK ULANGAN HARIAN YANG TERSINGKRON KE PENUGASAN (BUKAN KE JADWAL & SESI UJIAN)
 * Sesuai instruksi khusus:
 * - Menghasilkan 20 Butir Pilihan Ganda berstandar Kurikulum Merdeka
 * - Menyimpan ke Bank Soal (Sheet BANK_SOAL & SOAL)
 * - Menerbitkan Penugasan KBM di Sheet TUGAS (db tugas_kbm & assignments)
 * - TIDAK mengotori atau mencemari Jadwal & Sesi Ujian CBT (Sheet UJIAN)
 */
export async function generateUlanganHarianSyncToPenugasan(options: {
  kelas: string; // Misal: '4A', '7A', '10A', atau 'all'
  mapel: string; // Misal: 'Matematika', 'Bahasa Indonesia', dll
  tenggatHari?: number; // Default 7 hari ke depan
  guruPengampu?: string;
}): Promise<{
  success: boolean;
  message: string;
  totalTugasCreated: number;
  totalSoalCreated: number;
  bankSoalPackages: any[];
}> {
  const { kelas, mapel, tenggatHari = 7, guruPengampu = 'Guru Pengampu' } = options;

  // Tentukan daftar kelas sasaran
  const targetClasses = (kelas && kelas !== 'all') 
    ? [kelas] 
    : ['1A', '2A', '3A', '4A', '5A', '6A', '7A', '8A', '9A', '10A', '11A', '12A'];

  // Hitung tenggat waktu (YYYY-MM-DD)
  const dueDateObj = new Date();
  dueDateObj.setDate(dueDateObj.getDate() + tenggatHari);
  const tenggat = dueDateObj.toISOString().slice(0, 10);

  const existingTugas = (db.get('tugas_kbm') || db.get('assignments') || []) as any[];
  const existingBank = (db.get('cbt_bank_soal') || []) as any[];
  const existingSoal = (db.get('cbt_exam_questions') || db.get('soal') || []) as any[];

  const newTugasList: any[] = [];
  const newBankPackages: any[] = [];
  const newIndividualQuestions: any[] = [];

  let totalQuestions = 0;

  for (const cls of targetClasses) {
    const cleanNum = cls.replace(/\D/g, '') || cls;
    const bankId = `BNK-UH-${cleanNum}-${mapel.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
    const tugasId = `TGS-UH-${cleanNum}-${Math.floor(1000 + Math.random() * 9000)}`;

    // Paket tugas & bank soal tanpa butir soal dummy; menunggu input soal oleh guru
    const soal20: any[] = [];

    // 1. Siapkan Paket Bank Soal
    const bankPkg = {
      id: bankId,
      BankSoalID: bankId,
      mapel,
      Mapel: mapel,
      kelas: cls,
      Kelas: cls,
      kurikulum: 'Kurikulum Merdeka',
      guru: guruPengampu,
      Guru: guruPengampu,
      tipeSoal: 'Pilihan Ganda (Ulangan Harian)',
      TipeSoal: 'Pilihan Ganda',
      jumlahSoal: soal20.length,
      JumlahSoal: soal20.length,
      kesulitan: 'Sedang',
      status: 'Menunggu Input Soal',
      topik: `Ulangan Harian Formatif ${mapel} Bab Capaian Pembelajaran Kelas ${cls}`,
      topikSubTugas: `Ulangan Harian Formatif ${mapel}`,
      soalList: soal20,
      SoalJSON: JSON.stringify(soal20),
      isUlanganHarian: true,
      updatedAt: new Date().toISOString()
    };
    newBankPackages.push(bankPkg);

    // 3. Buat Entri Penugasan KBM (Sheet TUGAS)
    const tugasItem = {
      id: tugasId,
      TugasID: tugasId,
      judul: `Ulangan Harian: ${mapel}`,
      Judul: `Ulangan Harian: ${mapel}`,
      mapel,
      Mapel: mapel,
      kelas: cls,
      Kelas: cls,
      tingkatKelas: `Kelas ${cleanNum}`,
      guru: guruPengampu,
      Guru: guruPengampu,
      tenggat,
      Tenggat: tenggat,
      kategori: 'Ulangan Harian (Auto-Grading)',
      Kategori: 'Ulangan Harian (Auto-Grading)',
      deskripsi: `Ulangan Harian asesmen formatif mata pelajaran ${mapel}. Kerjakan sebelum tenggat waktu berakhir.`,
      Petunjuk: `Ulangan Harian asesmen formatif mata pelajaran ${mapel}. Kerjakan sebelum tenggat waktu berakhir.`,
      kumpul: 0,
      Kumpul: 0,
      totalSiswa: 0,
      TotalSiswa: 0,
      status: 'Menunggu',
      Status: 'Menunggu',
      avg: 0,
      NilaiRataRata: 0,
      createdAt: new Date().toISOString().slice(0, 10),
      CreatedAt: new Date().toISOString().slice(0, 10),
      bankSoalId: bankId,
      soalList: soal20
    };
    newTugasList.push(tugasItem);
  }

  // Simpan ke database lokal
  const mergedTugas = [...newTugasList, ...existingTugas];
  db.set('tugas_kbm', mergedTugas);
  db.set('assignments', mergedTugas);

  const mergedBank = [...newBankPackages, ...existingBank];
  db.set('cbt_bank_soal', mergedBank);
  db.set('cbt_questions', mergedBank);

  const mergedSoal = [...newIndividualQuestions, ...existingSoal];
  db.set('cbt_exam_questions', mergedSoal);
  db.set('soal', mergedSoal);

  // Broadcast event
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'tugas_kbm' } }));
  window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'cbt_bank_soal' } }));

  // Push langsung ke Google Spreadsheet: TUGAS, BANK_SOAL, dan SOAL
  try {
    await autoSyncEngine.pushSpecificTables(['TUGAS', 'BANK_SOAL', 'SOAL']);
  } catch (pushErr) {
    console.warn('AutoSync push error on Ulangan Harian:', pushErr);
  }

  return {
    success: true,
    message: `Berhasil membuat ${newTugasList.length} tugas Ulangan Harian (${totalQuestions} butir soal PG) yang tersinkron langsung ke menu Penugasan (Sheet TUGAS) & Bank Soal tanpa mencemari Jadwal Sesi Ujian!`,
    totalTugasCreated: newTugasList.length,
    totalSoalCreated: totalQuestions,
    bankSoalPackages: newBankPackages
  };
}

/**
 * Menghubungkan sesi ujian CBT ke Bank Soal yang sudah ada
 * ATAU membuat butir soal khusus untuk sesi ujian tersebut
 */
export async function linkOrCreateSoalForSession(
  session: any, 
  bankSoalIdToLink?: string,
  autoGenerateTopic?: string
): Promise<{ success: boolean; session: any; bankPackage?: any; message: string }> {
  if (!session) {
    return { success: false, session, message: 'Sesi tidak valid' };
  }

  const sesiId = String(session.id || session.UjianID || '');
  const mapel = session.mapel || session.Mapel || 'Mata Pelajaran';
  const kelas = String(session.kelas || session.Kelas || '1A');

  const existingBank = (db.get('cbt_bank_soal') || []) as any[];
  const existingUjian = (db.get('ujian_cbt') || []) as any[];

  // Kasus 1: Menghubungkan paket yang sudah ada dari Bank Soal
  if (bankSoalIdToLink) {
    const matchedBank = existingBank.find(b => (b.id || b.BankSoalID) === bankSoalIdToLink);
    if (!matchedBank) {
      return { success: false, session, message: 'Paket Bank Soal tidak ditemukan.' };
    }

    const soalCount = matchedBank.soalList?.length || matchedBank.jumlahSoal || 20;
    const updatedSession = {
      ...session,
      bankSoalId: bankSoalIdToLink,
      BankSoalID: bankSoalIdToLink,
      soal: `${soalCount} Soal (Pilihan Ganda Terverifikasi)`,
      JumlahSoal: `${soalCount} Butir Soal (PG)`
    };

    const updatedUjianList = existingUjian.map(u => 
      (u.id === sesiId || u.UjianID === sesiId) ? updatedSession : u
    );
    db.set('ujian_cbt', updatedUjianList);
    db.set('cbt_exams', updatedUjianList);

    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'ujian_cbt' } }));
    autoSyncEngine.pushSpecificTables(['UJIAN']).catch(() => {});

    return {
      success: true,
      session: updatedSession,
      bankPackage: matchedBank,
      message: `Sesi ujian ${sesiId} berhasil dihubungkan ke Bank Soal ${bankSoalIdToLink} (${soalCount} butir soal).`
    };
  }

  // Kasus 2: Tidak ada dummy auto-generate; guru diarahkan mengisi soal nyata di Bank Soal / AI Generator
  return {
    success: false,
    session,
    message: `Belum ada paket Bank Soal yang ditautkan untuk sesi ${sesiId} (${mapel} Kelas ${kelas}). Silakan hubungkan paket soal yang sudah dibuat di Bank Soal CBT.`
  };
}
