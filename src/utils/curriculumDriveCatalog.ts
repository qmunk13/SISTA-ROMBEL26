import { GOOGLE_DRIVE_MODUL_FOLDER_URL } from '../data/soalGenerator';

export interface ScannedDriveFile {
  id: string;
  name: string;
  path?: string;
  folderName?: string;
  mimeType?: string;
  size?: number;
  url: string;
  directUrl?: string;
  updated?: any;
}

export function deriveFileNameFromUrlAndItem(
  _url: string,
  item: any,
  _availableDriveFiles: any[] = [],
  mode: 'SINGLE_UNIT' | 'BULK_MODUL' | 'AUTO' = 'SINGLE_UNIT'
): { fileName: string; source: 'CATALOG_MATCH' | 'URL_FILENAME' | 'SILABUS_STANDARD' } {
  let rawKode = String(item?.kodeMapel || item?.KodeMapel || '').trim();
  if (!rawKode) {
    const matchPrefix = String(item?.kodePaket || item?.namaModulLengkap || '').match(/^([A-Za-z]\d+)\s*-\s*([A-Za-z0-9]+)/);
    if (matchPrefix && matchPrefix[1] && matchPrefix[2]) {
      rawKode = `${matchPrefix[1]}-${matchPrefix[2]}`;
    } else {
      const paketCode = item?.paket || (String(item?.Jenjang || '').includes('Paket B') ? 'B' : String(item?.Jenjang || '').includes('Paket C') ? 'C' : 'A');
      const kelasNum = String(item?.kelas || item?.tingkat || '').replace(/\D/g, '');
      const singk = String(item?.singkatan || item?.sing || '').trim();
      if (paketCode && kelasNum && singk) {
        rawKode = `${paketCode}${kelasNum}-${singk}`;
      } else {
        const fullMapel = String(item?.mataPelajaran || item?.mapel || item?.NamaMapel || 'MAPEL').trim();
        const parenMatch = fullMapel.match(/\(([^)]+)\)/);
        rawKode = (parenMatch && parenMatch[1]) ? parenMatch[1].trim() : (singk || fullMapel);
      }
    }
  }
  const cleanKode = rawKode
    .replace(/\s*-\s*/g, '-')
    .replace(/[\/\\?%*:|"<>]/g, '')
    .trim() || 'MAPEL';

  let rawNo = '';
  if (item?.noModulAngka !== undefined && item?.noModulAngka !== null && String(item.noModulAngka).trim() !== '') {
    rawNo = String(item.noModulAngka).trim();
  } else if (item?.modul !== undefined && item?.modul !== null && String(item.modul).trim() !== '') {
    rawNo = String(item.modul).trim();
  } else if (item?.noModul !== undefined && item?.noModul !== null && String(item.noModul).trim() !== '') {
    const matchModul = String(item?.namaModulLengkap || item?.kodePaket || '').match(/MODUL\s*(\d+)/i);
    if (matchModul && matchModul[1] && Number(item.noModul) > 50) {
      rawNo = matchModul[1];
    } else {
      rawNo = String(item.noModul).trim();
    }
  } else {
    const matchModul = String(item?.namaModulLengkap || item?.kodePaket || '').match(/MODUL\s*(\d+)/i);
    rawNo = matchModul ? matchModul[1] : String(item?.no || '1').trim();
  }
  const cleanNo = String(rawNo).replace(/[^\d]/g, '') || '1';

  if (mode === 'BULK_MODUL') {
    const rawTema = String(item?.temaModul || item?.namaModulBab || item?.topikSubTugas || 'Modul').trim();
    let cleanTema = rawTema.replace(/[\/\\?%*:|"<>]/g, '').trim() || 'Modul';
    if (cleanTema.toLowerCase().endsWith('.pdf')) {
      cleanTema = cleanTema.slice(0, -4).trim();
    }
    const standardName = `${cleanKode}-${cleanNo}-${cleanTema}.pdf`;
    return { fileName: standardName, source: 'SILABUS_STANDARD' };
  }

  let rawSub = '';
  if (item?.noSubModul !== undefined && item?.noSubModul !== null && String(item.noSubModul).trim() !== '') {
    rawSub = String(item.noSubModul).trim();
  } else if (item?.subKe) {
    const m = String(item.subKe).match(/\d+/);
    rawSub = m ? m[0] : '1';
  } else {
    const matchSub = String(item?.kodeSubTugas || '').match(/MODUL\s*\d+\s*-\s*(\d+)/i);
    rawSub = matchSub ? matchSub[1] : '1';
  }
  const cleanSub = String(rawSub).replace(/[^\d]/g, '') || '1';

  const rawTopik = String(item?.topikSubTugas || item?.judulSubModul || item?.materiPokok || item?.temaModul || 'Materi').trim();
  let cleanTopik = rawTopik.replace(/[\/\\?%*:|"<>]/g, '').trim() || 'Materi';
  if (cleanTopik.toLowerCase().endsWith('.pdf')) {
    cleanTopik = cleanTopik.slice(0, -4).trim();
  }

  const standardName = `${cleanKode}-${cleanNo}-${cleanSub}-${cleanTopik}.pdf`;
  return { fileName: standardName, source: 'SILABUS_STANDARD' };
}

export const sanitizeScannedDriveFiles = (files: any[]): ScannedDriveFile[] => {
  if (!Array.isArray(files)) return [];
  const seenIds = new Set<string>();
  return files.map((f, idx) => {
    let id = String(f?.id || `DRV-FILE-${idx}`);
    if (seenIds.has(id)) {
      id = `${id}-${idx + 1}`;
    }
    seenIds.add(id);
    return {
      ...f,
      id
    };
  });
};

export function generateCurriculumDriveCatalog(items: any[]): ScannedDriveFile[] {
  const modMap = new Map<string, ScannedDriveFile>();
  const source = Array.isArray(items) ? items : [];
  const usedIds = new Set<string>();

  source.forEach((item: any, idx: number) => {
    const rawPaket = item.paket || (item.Jenjang?.includes('Paket B') ? 'B' : item.Jenjang?.includes('Paket C') ? 'C' : 'A');
    const cleanPaket = String(rawPaket).replace(/[^a-zA-Z0-9]/g, '');
    const kelas = String(item.kelas || item.Kelas || '4').replace(/[A-Za-z]/g, '').trim();
    const mapel = item.mataPelajaran || item.NamaMapel || item.mapel || 'Mata Pelajaran';
    const singkatan = item.singkatan || item.sing || mapel;
    const cleanMapel = String(singkatan || mapel).replace(/[^a-zA-Z0-9]/g, '');
    const noModul = String(item.noModul || item.no || '1').trim();
    const tema = item.temaModul || item.namaModulBab || item.judulSubModul || 'Materi Belajar';
    const key = `${cleanPaket}_Kls${kelas}_${mapel}_Modul${noModul}`;

    if (!modMap.has(key)) {
      const fileName = `[Modul ${noModul}] ${mapel} Kelas ${kelas} - ${tema}.pdf`;
      const pathStr = `11_MATERI_DAN_MODUL_DIGITAL / Kelas ${kelas} / ${singkatan} / ${fileName}`;
      let uniqueId = `DRV-MOD-${cleanPaket}-${kelas}-${cleanMapel}-${noModul}`;
      if (usedIds.has(uniqueId)) {
        uniqueId = `${uniqueId}-${idx + 1}`;
      }
      usedIds.add(uniqueId);

      modMap.set(key, {
        id: uniqueId,
        name: fileName,
        path: pathStr,
        folderName: '11_MATERI_DAN_MODUL_DIGITAL',
        mimeType: 'application/pdf',
        size: 2 * 1024 * 1024,
        url: GOOGLE_DRIVE_MODUL_FOLDER_URL,
        directUrl: GOOGLE_DRIVE_MODUL_FOLDER_URL,
        updated: new Date().toLocaleDateString('id-ID')
      });
    }
  });

  return Array.from(modMap.values());
}
