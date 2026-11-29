/**
 * ============================================================================
 * SISTEM INFORMASI TERPADU MANAJEMEN SEKOLAH (158 TABEL MASTER DATABASE)
 * Google Apps Script Backend (Code.gs) - Merged & Fully Integrated
 * ============================================================================
 * Kepatuhan Mutlak:
 * 1. Skema 158 tabel & urutan header persis sesuai OFFICIAL_137_SCHEMAS.
 * 2. Operasi massal memori (getDataRange().getValues()) - tanpa loop I/O sheet.
 * 3. Struktur 23 Sub-Folder Master Google Drive untuk penyimpanan tertata rapi.
 * 4. Penanganan error try-catch pada setiap fungsi backend dengan respon JSON standar.
 * ============================================================================
 */

var SPREADSHEET_ID = "1GM1G3objUiH7gLrW__DPsv4IL7YZTIMPWWxRnMWDnro";

function isCalendarDateHeader_(headerName) {
  var clean = String(headerName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean) return false;
  if (clean === 'createdat' || clean === 'updatedat' || clean === 'lastlogin' || clean === 'timestamp' ||
      clean === 'waktuselesai' || clean === 'waktukumpul' || clean === 'waktukirim' ||
      clean === 'waktumasuk' || clean === 'waktukeluar' || clean === 'waktuambil' || clean === 'waktupanggil') {
    return false;
  }
  return (
    clean === 'tanggal' ||
    clean === 'jatuhtempo' ||
    clean === 'tenggatwaktu' ||
    clean === 'tenggatkembali' ||
    clean === 'tmt' ||
    clean.indexOf('tanggal') === 0 ||
    clean.indexOf('tgl') === 0
  );
}

function formatSheetCellForJson_(val, headerName) {
  if (val === undefined || val === null) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' || (val instanceof Date)) {
    if (isNaN(val.getTime())) return '';
    if (isCalendarDateHeader_(headerName)) {
      return Utilities.formatDate(val, 'Asia/Jakarta', 'yyyy-MM-dd');
    }
    var hms = Utilities.formatDate(val, 'Asia/Jakarta', 'HH:mm:ss');
    if (hms === '00:00:00') {
      return Utilities.formatDate(val, 'Asia/Jakarta', 'yyyy-MM-dd');
    }
    return Utilities.formatDate(val, 'Asia/Jakarta', "yyyy-MM-dd'T'HH:mm:ssXXX");
  }
  return val;
}

function normalizeIsoDateForWrite_(strVal, headerName) {
  var s = String(strVal || '').trim();
  if (!s) return s;
  if (isCalendarDateHeader_(headerName) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    var d = new Date(s);
    if (!isNaN(d.getTime())) {
      return Utilities.formatDate(d, 'Asia/Jakarta', 'yyyy-MM-dd');
    }
  }
  return s;
}

function jsonOutput_(payload, callback) {
  var jsonStr = JSON.stringify(payload);
  if (callback) {
    return ContentService.createTextOutput(callback + '(' + jsonStr + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(jsonStr)
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Pemicu Otorisasi Izin Google Drive & Spreadsheet
 * Jalankan fungsi ini sekali di editor Apps Script (toolbar atas > pilih 'otorisasiDrive' > klik 'Jalankan / Run')
 * untuk mengaktifkan izin DriveApp & SpreadsheetApp sebelum men-deploy Web App.
 */
function otorisasiDrive() {
  try {
    var ss = getSpreadsheet(SPREADSHEET_ID);
    var ssName = ss ? ss.getName() : "Spreadsheet Master";
    var root = DriveApp.getRootFolder();
    Logger.log("Otorisasi Berhasil! Spreadsheet: " + ssName + ", Root Drive: " + root.getName());
    return { status: "success", success: true, spreadsheetId: SPREADSHEET_ID, message: "Otorisasi DriveApp & SpreadsheetApp berhasil diaktifkan!" };
  } catch(e) {
    Logger.log("Error otorisasi: " + e);
    throw e;
  }
}

/**
 * Menu otomatis di bilah menu Google Sheets
 */
function onOpen(e) {
  try {
    var ui = SpreadsheetApp.getUi();
    if (ui) {
      ui.createMenu('SISTA TAMBORA')
        .addItem('Otorisasi Akses Google Drive & Spreadsheet', 'otorisasiDrive')
        .addSeparator()
        .addItem('Generate & Sinkronkan REKAP SISWA PER KELURAHAN', 'autoPopulateRekapKelurahanFromSiswa')
        .addItem('Salin & Sinkronkan Data ORANG TUA & YATIM', 'autoPopulateOrangTuaAndYatimFromSiswa')
        .addItem('Salin & Audit Data DAPODIK VALIDASI', 'autoPopulateDapodikValidasiFromSiswa')
        .addSeparator()
        .addItem('Sinkronkan Kolom & Skema Spreadsheet yang Belum Ada', 'autoMigrateAndSyncMissingColumns')
        .addItem('Setup / Buat Seluruh 158 Sheet Master', 'initialize137SheetsDatabase')
        .addToUi();
    }
  } catch (err) {
    Logger.log("onOpen UI tidak dapat diakses dari context ini: " + err);
  }
}

function getSpreadsheet(idOptional) {
  var targetId = (idOptional && String(idOptional).trim().length >= 20) ? String(idOptional).trim() : SPREADSHEET_ID;
  if (targetId && String(targetId).trim().length >= 20) {
    try {
      return SpreadsheetApp.openById(String(targetId).trim());
    } catch(err) {
      Logger.log("openById error (" + targetId + "): " + err);
    }
  }
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss) return ss;
  } catch(e) {}
  return null;
}

/**
 * Entry point Web App GAS (HTTP GET)
 */
function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action || '';
    var callback = params.callback;
    var targetSsId = params.spreadsheetId || params.ssId || SPREADSHEET_ID;

    if (action === 'ping' || action === 'health' || action === 'status') {
      return jsonOutput_({
        status: 'success',
        success: true,
        online: true,
        spreadsheetId: targetSsId,
        totalSchemas: 158,
        timestamp: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss')
      }, callback);
    }

    // Inisialisasi Database Master Sheet via GET
    if (action === 'setup' || action === 'setupDatabase' || action === 'setupMasterDatabase' || action === 'init' || action === 'initialize137SheetsDatabase' || action === 'initialize88SheetsDatabase' || action === 'initialize84SheetsDatabase') {
      var setupRes = initialize137SheetsDatabase(params.spreadsheetId || params.ssId);
      var jsonStrSetup = JSON.stringify(setupRes);
      if (callback) {
        return ContentService.createTextOutput(callback + '(' + jsonStrSetup + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
      return ContentService.createTextOutput(jsonStrSetup)
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Sinkronisasi Kolom & Skema Baru via GET
    if (action === 'autoMigrate' || action === 'syncMissingColumns' || action === 'autoMigrateAndSyncMissingColumns' || action === 'autoMigrateDatabase') {
      var migRes = autoMigrateAndSyncMissingColumns(params.spreadsheetId || params.ssId);
      var jsonStrMig = JSON.stringify(migRes);
      if (callback) {
        return ContentService.createTextOutput(callback + '(' + jsonStrMig + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
      return ContentService.createTextOutput(jsonStrMig)
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Inisialisasi 23 Sub-Folder Google Drive via GET
    if (action === 'setupDriveFolders' || action === 'setupFolders') {
      var folderRes = setupDriveFolders(params);
      var jsonStrFolder = JSON.stringify(folderRes);
      if (callback) {
        return ContentService.createTextOutput(callback + '(' + jsonStrFolder + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
      return ContentService.createTextOutput(jsonStrFolder)
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Handle API Requests via GET
    if (action === 'GET_SHEET_GIDS' || action === 'get_sheet_gids') {
      var targetSsIdGet = (params && params.spreadsheetId) ? params.spreadsheetId : SPREADSHEET_ID;
      var ssGid = getSpreadsheet(targetSsIdGet);
      if (!ssGid) {
        var errOutput = JSON.stringify({ success: false, error: 'Spreadsheet tidak ditemukan atau tidak dapat diakses' });
        if (callback) return ContentService.createTextOutput(callback + '(' + errOutput + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(errOutput).setMimeType(ContentService.MimeType.JSON);
      }
      var sheetsList = ssGid.getSheets();
      var gidsMap = {};
      for (var gi = 0; gi < sheetsList.length; gi++) {
        gidsMap[sheetsList[gi].getName()] = sheetsList[gi].getSheetId();
      }
      var jsonGids = JSON.stringify({ success: true, gids: gidsMap });
      if (callback) {
        return ContentService.createTextOutput(callback + '(' + jsonGids + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
      return ContentService.createTextOutput(jsonGids)
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'GET_ALL_SHEETS') {
      var allData = getAllDatabaseData(targetSsId);
      return jsonOutput_(allData, callback);
    }

    if (action === 'GET_SHEET') {
      var sheetName = params.sheetName || params.table || 'SISWA';
      var sheetData = getTableData(sheetName, targetSsId);
      return jsonOutput_({
        status: sheetData.status || 'success',
        success: sheetData.status === 'success',
        sheetName: sheetName,
        data: sheetData.data || [],
        headers: sheetData.headers || [],
        message: sheetData.message || ''
      }, callback);
    }

    if (action === 'GET_TAHUN_AJARAN') {
      return jsonOutput_(getTahunAjaranMaster(targetSsId), callback);
    }

    if (action === 'GET_SEMESTER') {
      return jsonOutput_(getSemesterMaster(params.tahunAjaranId || params.taId, targetSsId), callback);
    }

    if (action === 'GET_KELAS' || action === 'GET_CLASSES' || action === 'GET_ROMBEL') {
      return jsonOutput_(getKelasMaster(params.jenjangId, params.tingkat, targetSsId), callback);
    }

    if (action === 'GET_JENJANG') {
      return jsonOutput_(getJenjangMaster(targetSsId), callback);
    }

    if (action === 'SET_ACTIVE_TAHUN_AJARAN') {
      return jsonOutput_(setActiveTahunAjaran(params.taId || params.TAID || params.id, targetSsId), callback);
    }

    if (action === 'SET_ACTIVE_SEMESTER') {
      return jsonOutput_(setActiveSemester(params.semesterId || params.SemesterID || params.id, targetSsId), callback);
    }

    if (action === 'GET_SILABUS') {
      return jsonOutput_(getSilabusMaster(params.paket, params.kelas, params.mapel, targetSsId), callback);
    }

    if (action === 'GET_KURIKULUM_MODUL') {
      return jsonOutput_(getKurikulumModul(params.paket, params.kelas, params.mapel, targetSsId), callback);
    }

    if (action === 'GET_KONFIGURASI' || action === 'getKonfigurasiAplikasi') {
      return jsonOutput_(getKonfigurasiAplikasi(targetSsId), callback);
    }

    if (action === 'GET_FORM_CONFIG' || action === 'getFormConfig') {
      return jsonOutput_({ status: 'success', success: true, data: getFormConfig(targetSsId) }, callback);
    }

    if (action === 'GET_JADWAL_UJIAN_SISWA') {
      return jsonOutput_({ status: 'success', success: true, data: getJadwalUjianSiswa(params.kelas, params.nisn, targetSsId) }, callback);
    }

    if (action === 'GET_RIWAYAT_UJIAN') {
      return jsonOutput_({ status: 'success', success: true, data: getRiwayatUjian(params.nisn, targetSsId) }, callback);
    }

    if (action === 'GET_DETAIL_HASIL_UJIAN') {
      return jsonOutput_(getDetailHasilUjian(params.idHasil, targetSsId), callback);
    }

    if (action === 'GURU_DASHBOARD') {
      return jsonOutput_({ status: 'success', success: true, data: GURU_getDashboardData(params.kelas, params.mapel, targetSsId) }, callback);
    }

    if (action === 'ADMIN_DASHBOARD') {
      return jsonOutput_({ status: 'success', success: true, data: getAdminDashboardData(targetSsId) }, callback);
    }

    if (action === 'AUTO_POPULATE_ORTU_YATIM') {
      return jsonOutput_(autoPopulateOrangTuaAndYatimFromSiswa(targetSsId), callback);
    }

    if (action === 'AUTO_POPULATE_KELURAHAN') {
      return jsonOutput_(autoPopulateRekapKelurahanFromSiswa(targetSsId), callback);
    }

    if (action === 'AUTO_POPULATE_DAPODIK') {
      return jsonOutput_(autoPopulateDapodikValidasiFromSiswa(targetSsId), callback);
    }

    if (action === 'LIST_DRIVE_FILES' || action === 'SCAN_DRIVE_FOLDER' || action === 'listDriveFiles' || action === 'scanDriveFolder' || action === 'getDriveFiles' || action === 'LIST_FILES' || action === 'GET_DRIVE_FILES' || action === 'SCAN_FOLDER') {
      var scanFolderIdGet = params.folderId || '1xaf825icvAaXO7T1YtxjbWQQw-sud_t0';
      var scanFolderNameGet = params.folderName || '11_MATERI_DAN_MODUL_DIGITAL';
      var sFolderGet = null;
      try {
        if (scanFolderIdGet && String(scanFolderIdGet).trim().length >= 20) {
          sFolderGet = DriveApp.getFolderById(String(scanFolderIdGet).trim());
        }
      } catch(e) {}
      if (!sFolderGet) {
        try {
          var sItrGet = DriveApp.getFoldersByName(scanFolderNameGet);
          if (sItrGet.hasNext()) sFolderGet = sItrGet.next();
        } catch(e) {}
      }
      var resScanGet = { status: 'error', success: false, message: 'Folder Google Drive tidak ditemukan.' };
      if (sFolderGet) {
        var fListGet = [];

        function collectFilesRecursively(folder, currentPath, depth) {
          if (!folder || depth > 3 || fListGet.length >= 150) return;
          try {
            var curFolderName = folder.getName();
            var files = folder.getFiles();
            while (files.hasNext()) {
              if (fListGet.length >= 150) return;
              var f = files.next();
              var fid = f.getId();
              var fname = f.getName();
              var fMime = 'application/pdf';
              try { fMime = f.getMimeType(); } catch(e) {}
              var fSize = 0;
              try { fSize = f.getSize(); } catch(e) {}
              fListGet.push({
                id: fid,
                name: fname,
                path: currentPath ? currentPath + ' / ' + fname : fname,
                folderName: curFolderName,
                mimeType: fMime,
                size: fSize,
                url: 'https://drive.google.com/file/d/' + fid + '/view?usp=sharing',
                directUrl: 'https://drive.google.com/uc?export=download&id=' + fid,
                updated: ''
              });
            }
            var subFolders = folder.getFolders();
            while (subFolders.hasNext()) {
              if (fListGet.length >= 150) return;
              var sub = subFolders.next();
              var subPath = currentPath ? currentPath + ' / ' + sub.getName() : sub.getName();
              collectFilesRecursively(sub, subPath, depth + 1);
            }
          } catch(errF) {}
        }

        collectFilesRecursively(sFolderGet, '', 0);

        resScanGet = {
          status: 'success',
          success: true,
          folderId: sFolderGet.getId(),
          folderName: sFolderGet.getName(),
          folderUrl: sFolderGet.getUrl(),
          count: fListGet.length,
          files: fListGet
        };
      }
      var jsonStrScanGet = JSON.stringify(resScanGet);
      if (callback) {
        return ContentService.createTextOutput(callback + '(' + jsonStrScanGet + ')')
          .setMimeType(ContentService.MimeType.JAVASCRIPT);
      }
      return ContentService.createTextOutput(jsonStrScanGet)
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'RENAME_DRIVE_FILE' || action === 'renameDriveFile' || action === 'RENAME_FILE' || action === 'renameFile') {
      var fileIdRenGet = params.fileId || params.id;
      var newNameRenGet = params.newName || params.name || params.fileName;
      if (!fileIdRenGet && params.url) {
        var matchIdGet = String(params.url).match(/[-w]{25,}/);
        if (matchIdGet) fileIdRenGet = matchIdGet[0];
      }
      if (!fileIdRenGet || !newNameRenGet) {
        var resErrRenGet = {
          status: 'error',
          success: false,
          message: 'ID Berkas (fileId) dan Nama Baru (newName) wajib diisi untuk mengubah nama di Google Drive.'
        };
        var jsonErrRenGet = JSON.stringify(resErrRenGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonErrRenGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonErrRenGet).setMimeType(ContentService.MimeType.JSON);
      }
      try {
        var targetFileRenGet = DriveApp.getFileById(String(fileIdRenGet).trim());
        var oldNameRenGet = targetFileRenGet.getName();
        targetFileRenGet.setName(String(newNameRenGet).trim());
        var resSuccessRenGet = {
          status: 'success',
          success: true,
          fileId: fileIdRenGet,
          oldName: oldNameRenGet,
          newName: String(newNameRenGet).trim(),
          url: targetFileRenGet.getUrl(),
          message: 'Nama berkas fisik di Google Drive berhasil diubah dari "' + oldNameRenGet + '" menjadi "' + newNameRenGet + '".'
        };
        var jsonSuccessRenGet = JSON.stringify(resSuccessRenGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonSuccessRenGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonSuccessRenGet).setMimeType(ContentService.MimeType.JSON);
      } catch(errRenGet) {
        var resFailRenGet = {
          status: 'error',
          success: false,
          message: 'Gagal mengubah nama berkas di Google Drive: ' + errRenGet.toString()
        };
        var jsonFailRenGet = JSON.stringify(resFailRenGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonFailRenGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonFailRenGet).setMimeType(ContentService.MimeType.JSON);
      }
    }

    if (action === 'GET_DRIVE_FILE_INFO' || action === 'getDriveFileInfo' || action === 'GET_FILE_INFO' || action === 'getFileInfo') {
      var fileIdInfoGet = params.fileId || params.id;
      if (!fileIdInfoGet && params.url) {
        var matchInfoGet = String(params.url).match(/[-w]{25,}/);
        if (matchInfoGet) fileIdInfoGet = matchInfoGet[0];
      }
      if (!fileIdInfoGet) {
        var resErrInfoGet = {
          status: 'error',
          success: false,
          message: 'fileId atau url tidak valid.'
        };
        var jsonErrInfoGet = JSON.stringify(resErrInfoGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonErrInfoGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonErrInfoGet).setMimeType(ContentService.MimeType.JSON);
      }
      try {
        var fileInfoObjGet = DriveApp.getFileById(String(fileIdInfoGet).trim());
        var resSuccessInfoGet = {
          status: 'success',
          success: true,
          fileId: fileInfoObjGet.getId(),
          id: fileInfoObjGet.getId(),
          name: fileInfoObjGet.getName(),
          fileName: fileInfoObjGet.getName(),
          mimeType: fileInfoObjGet.getMimeType(),
          size: fileInfoObjGet.getSize(),
          url: fileInfoObjGet.getUrl()
        };
        var jsonSuccessInfoGet = JSON.stringify(resSuccessInfoGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonSuccessInfoGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonSuccessInfoGet).setMimeType(ContentService.MimeType.JSON);
      } catch(errInfoGet) {
        var resFailInfoGet = {
          status: 'error',
          success: false,
          message: 'Gagal mengambil info berkas Google Drive: ' + errInfoGet.toString()
        };
        var jsonFailInfoGet = JSON.stringify(resFailInfoGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonFailInfoGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonFailInfoGet).setMimeType(ContentService.MimeType.JSON);
      }
    }

    if (action === 'GET_DRIVE_FILE_CONTENT' || action === 'getDriveFileContent' || action === 'GET_FILE_CONTENT' || action === 'getFileContent') {
      var fileIdContentGet = params.fileId || params.id;
      if (!fileIdContentGet && params.url) {
        var urlStrGet = String(params.url);
        var matchPathGet = urlStrGet.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || urlStrGet.match(/[?&]id=([a-zA-Z0-9_-]{20,})/) || urlStrGet.match(/([a-zA-Z0-9_-]{25,})/);
        if (matchPathGet) fileIdContentGet = matchPathGet[1];
      }
      if (!fileIdContentGet) {
        var resErrContentGet = { status: 'error', success: false, code: 'MATERI_TIDAK_DAPAT_DIAKSES', message: 'fileId atau url Drive tidak valid.' };
        var jsonErrContentGet = JSON.stringify(resErrContentGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonErrContentGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonErrContentGet).setMimeType(ContentService.MimeType.JSON);
      }
      try {
        var fileObjGet = DriveApp.getFileById(String(fileIdContentGet).trim());
        var mimeGet = fileObjGet.getMimeType();
        var blobGet = null;
        if (mimeGet === 'application/vnd.google-apps.document' || mimeGet === 'application/vnd.google-apps.presentation' || mimeGet === 'application/vnd.google-apps.spreadsheet') {
          blobGet = fileObjGet.getAs('application/pdf');
          mimeGet = 'application/pdf';
        } else {
          blobGet = fileObjGet.getBlob();
        }
        var bytesGet = blobGet.getBytes();
        if (bytesGet.length > 18 * 1024 * 1024) {
          var resTooBigGet = { status: 'error', success: false, code: 'FILE_TOO_LARGE', message: 'Ukuran file materi melebihi batas 18MB untuk pembacaan otomatis.' };
          var jsonTooBigGet = JSON.stringify(resTooBigGet);
          if (callback) return ContentService.createTextOutput(callback + '(' + jsonTooBigGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
          return ContentService.createTextOutput(jsonTooBigGet).setMimeType(ContentService.MimeType.JSON);
        }
        var resContentSuccessGet = {
          status: 'success',
          success: true,
          fileId: fileObjGet.getId(),
          fileName: fileObjGet.getName(),
          mimeType: mimeGet,
          size: bytesGet.length,
          base64: Utilities.base64Encode(bytesGet)
        };
        var jsonContentSuccessGet = JSON.stringify(resContentSuccessGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonContentSuccessGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonContentSuccessGet).setMimeType(ContentService.MimeType.JSON);
      } catch (errContentGet) {
        var resFailContentGet = {
          status: 'error',
          success: false,
          code: 'MATERI_TIDAK_DAPAT_DIAKSES',
          message: 'Gagal membaca isi berkas Google Drive: ' + errContentGet.toString()
        };
        var jsonFailContentGet = JSON.stringify(resFailContentGet);
        if (callback) return ContentService.createTextOutput(callback + '(' + jsonFailContentGet + ')').setMimeType(ContentService.MimeType.JAVASCRIPT);
        return ContentService.createTextOutput(jsonFailContentGet).setMimeType(ContentService.MimeType.JSON);
      }
    }

    // Print Invoice / PDF mode
    if (params.printInvoice) {
      return HtmlService.createHtmlOutput(generateInvoiceHtml_(params.printInvoice, targetSsId))
        .setTitle('Invoice ' + params.printInvoice)
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }

    // Try rendering Index.html if created by user
    try {
      var template = HtmlService.createTemplateFromFile('Index');
      template.konfigurasi = getKonfigurasiAplikasi(targetSsId).data || {};
      template.WEBAPP_URL = ScriptApp.getService().getUrl();
      template.INITIAL_PAGE = String((params && (params.page || params.form || params.tab)) || '').trim();
      return template.evaluate()
        .setTitle('Sistem Terpadu Sekolah - 158 Sheet')
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
        .addMetaTag('viewport', 'width=device-width, initial-scale=1.0');
    } catch (htmlErr) {
      // Friendly fallback status page if Index.html is not created
      return HtmlService.createHtmlOutput(
        '<div style="font-family:system-ui, sans-serif; padding:40px 20px; text-align:center; background:#0f172a; color:#f8fafc; min-height:100vh;">' +
        '<div style="max-width:600px; margin:0 auto; background:#1e293b; padding:32px; border-radius:24px; border:1px solid #334155; shadow:0 20px 25px -5px rgba(0,0,0,0.5);">' +
        '<h2 style="color:#38bdf8; margin-top:0;">⚡ Backend Google Apps Script Master Database Aktif!</h2>' +
        '<p style="color:#cbd5e1; line-height:1.6; font-size:14px;">' +
        'URL Web App ini telah aktif dan siap digunakan untuk <b>Sinkronisasi Realtime 2 Arah (158 Tabel Sheet & 23 Sub-Folder Drive)</b> dengan seluruh modul Sistem Sekolah.' +
        '</p>' +
        '<div style="background:#0284c7; color:#ffffff; padding:12px 20px; border-radius:12px; font-weight:bold; font-size:13px; margin:20px 0; display:inline-block;">' +
        '✓ Status API: Online & Siap Terhubung (158 Sheet Tersinkron)' +
        '</div>' +
        '<p style="font-size:12px; color:#94a3b8; margin-bottom:0;">' +
        'Seluruh modul (Absensi QR & Kehadiran, Guru & Leger Nilai, SPMB, CBT, Keuangan & Tabungan, Siswa & Dual Logo) siap digunakan.' +
        '</p>' +
        '</div>' +
        '</div>'
      )
      .setTitle('Backend API GAS Master Database (158 Sheet) - Online')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
    }
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * ⚡ SMART AUTO-MIGRATE & SYNC SPREADSHEET COLUMNS
 * Menyesuaikan isian dan header spreadsheet yang belum ada di Google Sheets pengguna.
 * Menjamin 100% data lama tetap utuh (zero data loss) dan hanya menambahkan kolom yang kurang.
 */
function getSheetCaseInsensitive_(ss, sheetName) {
  if (!ss || !sheetName) return null;
  var exact = ss.getSheetByName(sheetName);
  if (exact) return exact;
  var targetUpper = String(sheetName).trim().toUpperCase();
  var allSheets = ss.getSheets();
  for (var i = 0; i < allSheets.length; i++) {
    if (String(allSheets[i].getName() || '').trim().toUpperCase() === targetUpper) {
      return allSheets[i];
    }
  }
  return null;
}

function autoMigrateAndSyncMissingColumns(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) {
      return { status: 'error', success: false, message: 'Spreadsheet tidak ditemukan. Pastikan Google Apps Script dibuka melalui Google Sheets.' };
    }
    var schemas = [{"name":"LOG","headers":["LogID","UserID","Username","Tanggal","Aktivitas","Modul","IP","Device","Browser","CreatedAt"]},{"name":"AUDIT_LOG","headers":["AuditID","UserID","Username","Tabel","RecordID","Field","ValueLama","ValueBaru","Tanggal","CreatedAt"]},{"name":"SESSIONS","headers":["SessionID","UserID","Username","Token","IPAddress","Device","LoginAt","ExpiredAt","Status"]},{"name":"NOTIFIKASI","headers":["NotifID","UserID","Judul","Pesan","Tipe","Link","IsRead","DibacaPada","CreatedAt"]},{"name":"SISWA","headers":["NoPDKT","TahunMasuk","NISN","NamaLengkap","JenisKelamin","TempatLahir","TanggalLahir","NIK","AnakKe","Saudara","Agama","GolonganDarah","TinggiBadan","BeratBadan","Prestasi","Hobi","CatatanPenting","Alamat","RT","RW","Kelurahan","Kecamatan","Kota","Provinsi","KodePos","JenisTinggal","AlatTransportasi","NomorHP","Email","AsalSekolah","SKHUN","PenerimaKPS","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","NomorPIP","PenerimaSantunan","PasFoto","NomorKartuKeluarga","NamaAyah","NIKAyah","TempatLahirAyah","TanggalLahirAyah","PendidikanAyah","PekerjaanAyah","PenghasilanAyah","TeleponAyah","StatusAyah","NamaIbu","NIKIbu","TempatLahirIbu","TanggalLahirIbu","PendidikanIbu","PekerjaanIbu","PenghasilanIbu","TeleponIbu","StatusIbu","StatusYatim","NamaWali","TempatLahirWali","TanggalLahirWali","PendidikanWali","PekerjaanWali","PenghasilanWali","Hubungan","TeleponWali","AktaKelahiran","KartuKeluarga","KIA","KTPAyah","KTPIbu","Ijazah","KTPWali","Rapor","SuratPindah","SuratKeterangan","SuratDomisili","SKTMUrl","KartuKJPUrl","BukuRekeningKJPUrl","SuratKematianAyahUrl","SuratKematianIbuUrl","StatusBekerja","KelompokBelajar","CatatanSosial","FormPendaftaran","SPernyataan","SKesanggupan","BerkasLainnya","Status","KelasSaatIni","2023","2024","2025","2026","2027"]},{"name":"ORANG_TUA","headers":["OrtuID","SiswaID","NamaSiswa","NISN","Hubungan","Nama","NIK","TempatLahir","TanggalLahir","Pendidikan","Pekerjaan","Penghasilan","NoHP","Alamat","StatusHidup","CreatedAt","UpdatedAt"]},{"name":"YATIM_PIATU","headers":["YatimID","NoPDKT","NISN","NamaSiswa","Kelas","StatusYatim","NamaAyah","StatusAyah","NamaIbu","StatusIbu","NamaWali","NoHPWali","Alamat","PenerimaKPS_PIP","PenerimaPIP","NomorPIP","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaSantunan","SKTMUrl","Keterangan","CreatedAt","UpdatedAt"]},{"name":"REKAP_SISWA_KELURAHAN","headers":["RekapKelurahanID","NamaSiswa","NISN","RW","RT","Kelurahan","Kecamatan","Kota","Kelas","Status","JenisKelamin","Alamat","NamaAyah","NamaIbu","NoHP","StatusYatim","CreatedAt","UpdatedAt"]},{"name":"PRESTASI_SISWA","headers":["PrestasiID","SiswaID","NISN","NamaSiswa","Kelas","NamaPrestasi","Bidang","Tingkat","Peringkat","Tahun","Penyelenggara","NoSertifikat","SertifikatUrl","PoinReward","Status","CreatedAt"]},{"name":"KENAIKAN_KELAS","headers":["KenaikanID","SiswaID","NISN","NamaSiswa","KelasAsal","KelasTujuan","TahunAjaran","Semester","StatusKenaikan","CatatanKeputusan","TanggalProses","CreatedAt","UpdatedAt"]},{"name":"KELULUSAN","headers":["KelulusanID","SiswaID","NISN","NamaSiswa","KelasTerakhir","TahunLulus","NomorSKL","NomorIjazah","NilaiAkhir","Predikat","StatusKelulusan","Keterangan","TanggalLulus","CreatedAt","UpdatedAt"]},{"name":"ALUMNI","headers":["AlumniID","Nama","NISN","JenisKelamin","KelasTerakhir","TahunLulus","StatusLanjut","NamaKampus_Instansi","Jurusan_Pekerjaan","Kontak","Email","Alamat","CreatedAt"]},{"name":"GURU","headers":["GuruID","NIK","NIP","NUPTK","Nama","Gelar","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NoHP","Email","Jabatan","WaliKelas","StatusKepegawaian","Pendidikan","Jurusan","TMT","Status","Foto","CreatedAt","UpdatedAt"]},{"name":"JABATAN_GTK","headers":["JabatanID","NamaJabatan","TugasUtama","Eselon_Tingkat","BebanJam","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"RIWAYAT_MENGAJAR","headers":["RiwayatID","GuruID","NamaGuru","TahunAjaran","Semester","Mapel","Kelas","JumlahJam","StatusSK","NoSKMengajar","CreatedAt"]},{"name":"FORM_FIELDS","headers":["key","label","type","grid","required","show","options","modul","formId","placeholder","urutan","keterangan"]},{"name":"SPMB_PENDAFTAR","headers":["NoRegistrasi","NamaCalonSiswa","NISN","NIK","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NamaAyah","NamaIbu","Kontak","JalurMasuk","AsalSekolah","StatusBerkas","SkorSeleksi","HasilKeputusan","NoPDKT","KelompokMPLS","StatusDaftarUlang","UkuranSeragam","TanggalDaftar","CreatedAt"]},{"name":"SPMB_VERIFIKASI","headers":["VerifikasiID","NoRegistrasi","NamaCalonSiswa","NISN","StatusBerkas","AktaKelahiran","KartuKeluarga","Ijazah","KTPOrtu","PasFoto","SuratPernyataan","CatatanVerifikasi","Verifikator","TanggalVerifikasi"]},{"name":"SPMB_SELEKSI","headers":["SeleksiID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","NilaiAkademik","NilaiWawancara","NilaiPrestasi","NilaiTesTulis","SkorSeleksi","Ranking","Rekomendasi","StatusSeleksi"]},{"name":"SPMB_PENGUMUMAN","headers":["PengumumanID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","SkorSeleksi","HasilKeputusan","NomorSK","TanggalPengumuman","CatatanKelulusan"]},{"name":"SPMB_DAFTAR_ULANG","headers":["DaftarUlangID","NoRegistrasi","NamaCalonSiswa","NISN","NoPDKT","KelasDiterima","KelompokMPLS","StatusDaftarUlang","TanggalDaftarUlang","UkuranSeragam","PembayaranAwal","Catatan"]},{"name":"DAPODIK_VALIDASI","headers":["ValidasiID","SiswaID","NISN","NIK","NoKK","NamaSiswa","NamaIbuKandung","TanggalLahir","StatusDapodik","CatatanInvalid","TglValidasi","UpdatedAt","TahunAjaran","Buktiterdaftar"]},{"name":"TAHUN_AJARAN","headers":["TAID","Nama","TahunMulai","TahunSelesai","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"SEMESTER","headers":["SemesterID","Nama","TahunAjaranID","TahunPelajaran","Semester","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"JENJANG","headers":["JenjangID","Kode","NamaJenjang","TingkatAwal","TingkatTengah","TingkatAkhir","Keterangan","Aktif"]},{"name":"KELAS","headers":["KelasID","NamaKelas","JenjangID","Tingkat","WaliKelasID","NamaWaliKelas","NamaTutor","Ruangan","Kapasitas","TahunAjaran","Status"]},{"name":"MAPEL","headers":["MapelID","Kode","NamaMapel","Kategori","KKM","GuruID","GuruPengampu","Jenjang","Kelas","Kelompok","Fase","BebanJP","Status"]},{"name":"HARI_LIBUR","headers":["HariLiburID","Tanggal","TanggalSelesai","Nama","Jenis","TahunAjaran","Keterangan"]},{"name":"JADWAL","headers":["JadwalID","Hari","JamMulai","JamSelesai","KelasID","NamaKelas","MapelID","NamaMapel","GuruID","NamaGuru","Ruangan","TAID","SemesterID","Status","CreatedAt","UpdatedAt"]},{"name":"AGENDA","headers":["AgendaID","Tanggal","GuruID","NamaGuru","MapelID","NamaMapel","KelasID","NamaKelas","JamKe","MateriPokok","KegiatanPembelajaran","KehadiranSiswa","Hambatan","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"ABSENSI","headers":["AbsenID","Tanggal","SiswaID","NISN","NamaSiswa","KelasID","NamaKelas","JamMasuk","JamPulang","Status","Keterangan","Lokasi","Latitude","Longitude","QRCode","PetugasID","CreatedAt","UpdatedAt"]},{"name":"ABSENSI_GURU","headers":["AbsenGuruID","Tanggal","GuruID","NIP","NamaGuru","JamMasuk","JamPulang","Status","Lokasi","Latitude","Longitude","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PERIZINAN","headers":["IzinID","Tanggal","TipePengaju","SiswaID","NISN","NamaSiswa","Kelas","GuruID","NIP","NamaGuru","JenisIzin","Keterangan","TanggalMulai","TanggalSelesai","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","CreatedAt","UpdatedAt"]},{"name":"IZIN_SAKIT_SISWA","headers":["IzinID","SiswaID","NISN","NamaSiswa","Kelas","TanggalMulai","TanggalSelesai","JenisIzin","Alasan","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"IZIN_CUTI_GURU","headers":["CutiID","GuruID","NIP","NamaGuru","TanggalMulai","TanggalSelesai","JenisCuti","Alasan","LampiranUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"REKAP_PRESENSI","headers":["RekapID","PeriodeBulan","TahunAjaran","Semester","Kelas","SiswaID","NISN","NamaSiswa","Hadir","Izin","Sakit","Alpa","Terlambat","PersentaseHadir"]},{"name":"QR_LOG","headers":["QRLogID","Tanggal","Waktu","UserID","NISN_NIP","NamaPengguna","Peran","QRCode","TipeScan","Latitude","Longitude","Device","Browser","Status","Keterangan","CreatedAt"]},{"name":"BANK_SOAL","headers":["BankSoalID","Mapel","Kelas","Kurikulum","JenisAsesmen","Durasi","Guru","JumlahSoal","TipeSoal","Kesulitan","FolderDriveGambar","Status","SoalJSON","CreatedAt","UpdatedAt","KKM","AcakSoal","AcakOpsi","TampilkanNilai","Token","TahunAjaran","Semester","Jenjang","Topik"]},{"name":"UJIAN","headers":["UjianID","BankSoalID","NamaUjian","Mapel","Kelas","JenisUjian","Tanggal","JamMulai","JamSelesai","Durasi","Peserta","Proktor","JumlahSoal","AcakSoal","AcakOpsi","TampilkanNilai","Token","Status","NilaiRataRata","CreatedAt","UpdatedAt","KKM","TahunAjaran","Semester","Jenjang","DurasiMenit","BatasPelanggaran"]},{"name":"TOKEN","headers":["TokenID","UjianID","NamaUjian","Kelas","Token","Tanggal","JamMulai","JamSelesai","DurasiMenit","Status","CreatedAt"]},{"name":"SOAL","headers":["DetailSoalID","UjianID","BankSoalID","MataPelajaran","Kelas","Jenjang","NomorSoal","Pertanyaan","LinkGambar","GambarIlustrasiUrl","FolderDriveGambar","KategoriIlustrasi","TipeSoal","PilihanA","PilihanB","PilihanC","PilihanD","PilihanE","KunciJawaban","PembahasanRasional","Bobot","CreatedAt","TingkatKesulitan","Stimulus","Kompetensi","AcakOpsi","AudioUrl","KunciAlternatif","StatusSoal","UpdatedAt"]},{"name":"JAWABAN","headers":["JawabanID","UjianID","SiswaID","NISN","NamaSiswa","Kelas","BankSoalID","NomorSoal","JawabanSiswa","KunciJawaban","IsCorrect","Nilai","Tanggal","CreatedAt"]},{"name":"DRAFT_JAWABAN","headers":["DraftID","UjianID","SiswaID","NISN","Username","JawabanJSON","SisaWaktu","LastSync","Timestamp"]},{"name":"LOG_UJIAN","headers":["LogUjianID","UjianID","SiswaID","NISN","NamaSiswa","Jenjang","Kelas","Waktu","Aktivitas","Pelanggaran","Token","IPAddress","Status","DeviceInfo","Browser","Keterangan"]},{"name":"HASIL_UJIAN","headers":["HasilUjianID","UjianID","NamaUjian","SiswaID","NISN","NamaSiswa","Kelas","Benar","Salah","TotalSoal","Nilai","Ranking","StatusTuntas","WaktuSelesai","CreatedAt","NilaiMentah","Pelanggaran","Durasi","IdJadwal","JawabanDetailJSON","Kosong","Predikat","Penalti"]},{"name":"ANALISIS_SOAL","headers":["AnalisisID","UjianID","BankSoalID","SoalID","NomorSoal","TingkatKesukaran","DayaPembeda","StatusSoal","KunciJawaban","JumlahPeserta","BenarA","BenarB","BenarC","BenarD","BenarE","Rekomendasi","CreatedAt","UpdatedAt"]},{"name":"TUGAS","headers":["TugasID","Judul","Mapel","Kelas","Guru","Tenggat","Kategori","Petunjuk","Kumpul","TotalSiswa","Status","NilaiRataRata","CreatedAt","UpdatedAt"]},{"name":"PENGUMPULAN_TUGAS","headers":["PengumpulanID","TugasID","JudulTugas","SiswaID","NISN","NamaSiswa","Kelas","Status","Nilai","CatatanGuru","FileUrl","WaktuKumpul","CreatedAt"]},{"name":"MATERI_DIGITAL","headers":["MateriID","Judul","Mapel","Kelas","Guru","Deskripsi","FileUrl","TipeMateri","UkuranFile","Status","CreatedAt"]},{"name":"CP_ATP","headers":["CpaID","Mapel","Fase","Elemen","CapaianPembelajaran","TujuanPembelajaran","AlurTujuan","Kelas","Semester"]},{"name":"NILAI","headers":["NilaiID","SiswaID","NISN","NamaSiswa","Kelas","Mapel","Guru","Semester","TahunAjaran","TipePenilaian","SumberNilai","JudulPenilaian","NilaiAngka","NilaiFormatif_TP","NilaiUTS_STS","NilaiUAS_SAS","NilaiAkhir","KKM","Predikat","CapaianKompetensi","StatusTuntas","Keterangan","TanggalPenilaian","CreatedAt","UpdatedAt"]},{"name":"RAPOR","headers":["RaporID","SiswaID","NISN","NamaSiswa","Kelas","Semester","TahunAjaran","NilaiRataRata","Ranking","StatusKenaikan","CatatanWaliKelas","TanggalRapor","CreatedAt","UpdatedAt"]},{"name":"MASTER_SILABUS","headers":["id","no","kodeJenjang","Jenjang","kelas","semester","kodeMapel","NamaMapel","noModul","temaModul","subKe","kodeSubTugas","topikSubTugas","status","keterangan","fileUrl","fileName"]},{"name":"KURIKULUM_MODUL","headers":["id","noModul","kodeModul","judulModul","kodeMapel","NamaMapel","Jenjang","kelas","semester","Unit","materiPokok"]},{"name":"BIAYA","headers":["No","BiayaID","KodeBiaya","NamaBiaya","Kategori","Jenjang","Target_Kelas","KelasID","SiswaID","NamaSiswa","Nominal","Periode","Wajib","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"TAGIHAN","headers":["TagihanID","NoPDKT","NamaSiswa","Kelas","KodeBiaya","NamaBiaya","TahunAjaran","Semester","TanggalTagihan","JatuhTempo","Nominal","Diskon","TotalTagihan","TanggalBayar","TotalBayar","SisaTagihan","Status","Keterangan"]},{"name":"PEMBAYARAN","headers":["PembayaranID","TagihanID","InvoiceID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Nominal","Status","Catatan"]},{"name":"INVOICE","headers":["InvoiceID","PembayaranID","TagihanID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Total","Status","Catatan"]},{"name":"TABUNGAN","headers":["No","TabunganID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","Jenis","Debit","Kredit","SaldoSebelumnya","SaldoAkhir","PetugasID","Keterangan","Status","CreatedAt"]},{"name":"KAS","headers":["KasID","Tanggal","Kategori","Jenis","Masuk","Keluar","Nominal","Keterangan","Petugas","Referensi","Status","CreatedAt","UpdatedAt"]},{"name":"PENGELUARAN","headers":["PengeluaranID","Tanggal","Kategori","NamaPengeluaran","Nominal","Penerima","MetodePembayaran","BuktiUrl","PetugasID","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"JURNAL_UMUM","headers":["JurnalID","Tanggal","KodeAkun","NamaAkun","Keterangan","Debit","Kredit","Referensi","UserID","CreatedAt","UpdatedAt"]},{"name":"BIMBINGAN","headers":["BimbinganID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","GuruBKID","Konselor","JenisBimbingan","PokokMasalah","Urgensi","HasilTindakLanjut","Status","CatatanRahasia","CreatedAt","UpdatedAt"]},{"name":"PELANGGARAN","headers":["PelanggaranID","Tanggal","Jam","SiswaID","NISN","NamaSiswa","Kelas","Klasifikasi","BentukPelanggaran","Poin","Sanksi","PetugasPelapor","Status","TindakLanjutOrtu","CreatedAt","UpdatedAt"]},{"name":"KARTU_POIN_SISWA","headers":["KartuID","SiswaID","NISN","NamaSiswa","Kelas","TotalPoinPelanggaran","TotalPoinPrestasi","PoinBersih","StatusPeringatan","RekomendasiTindakan","UpdatedAt"]},{"name":"BARANG","headers":["BarangID","KodeBarang","NamaBarang","Kategori","KlasifikasiKib","Jumlah","Satuan","Lokasi","Kondisi","SumberDana","TahunPerolehan","HargaPerolehan","PenanggungJawab","Spesifikasi","QRCode","Status","CreatedAt","UpdatedAt"]},{"name":"PEMELIHARAAN","headers":["PemeliharaanID","NoTiket","BarangID","KodeBarang","NamaBarang","Lokasi","TglLapor","Pelapor","DeskripsiKerusakan","TingkatKerusakan","TindakanPerbaikan","TeknisiVendor","EstimasiBiaya","Status","TglSelesai","KeteranganHasil","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN_BARANG","headers":["PeminjamanBarangID","NoPeminjaman","NamaPeminjam","RolePeminjam","KelasAtauUnit","Kontak","BarangID","NamaBarang","Jumlah","TglPinjam","TglKembaliRencana","TglKembaliRealisasi","Keperluan","Status","Petugas","CatatanKondisi","CreatedAt","UpdatedAt"]},{"name":"SURAT_MASUK","headers":["SuratMasukID","NoAgenda","NoSuratAsal","TanggalSurat","TanggalDiterima","Pengirim","KategoriPengirim","Perihal","Sifat","StatusDisposisi","InstruksiDisposisi","DiteruskanKepada","TenggatWaktu","CatatanKepsek","LampiranNama","LampiranUrl","PenerimaBerkas","CreatedAt"]},{"name":"SURAT_KELUAR","headers":["SuratKeluarID","NoSurat","KodeKlasifikasi","TanggalSurat","JenisSurat","Penerima","AlamatPenerima","Perihal","IsiSurat","Penandatangan","JabatanPenandatangan","Status","SiswaID","NamaSiswa","NISN","Kelas","Keperluan","Tembusan","CreatedAt"]},{"name":"FILE","headers":["FileID","Kategori","Modul","NamaFile","NamaAsli","URL","Ukuran","TipeFile","UploadBy","TanggalUpload","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"ARSIP","headers":["ArsipID","NomorDokumen","JudulDokumen","Kategori","TahunAjaran","TahunTerbit","FormatFile","UkuranFile","FileUrl","Pengunggah","TingkatAkses","Deskripsi","Tags","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"BUKU","headers":["BukuID","KodeBuku","ISBN","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","LokasiRak","StokTotal","StokTersedia","Deskripsi","CoverUrl","Status","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN","headers":["PeminjamanID","KodePeminjaman","BukuID","JudulBuku","PeminjamID","NamaPeminjam","TipePeminjam","KelasOrDepartemen","TanggalPinjam","TenggatKembali","TanggalKembali","Status","Denda","Catatan","PetugasID","CreatedAt","UpdatedAt"]},{"name":"DENDA","headers":["DendaID","PeminjamanID","KodePeminjaman","NamaPeminjam","JudulBuku","Tanggal","Nominal","Status","TanggalBayar","PetugasID","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGUNJUNG_PERPUS","headers":["PengunjungID","Tanggal","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","Keperluan","WaktuMasuk","WaktuKeluar","CreatedAt"]},{"name":"WA_LOG","headers":["IDPesan","Kategori","NamaPenerima","PeranPenerima","NomorWhatsApp","IsiPesan","Status","WaktuKirim","Pengirim"]},{"name":"EKSKUL","headers":["KodeEkskul","NamaEkskul","Kategori","NamaPembina","HariLatihan","WaktuLatihan","TempatLatihan","Kuota","Deskripsi","Status","CreatedAt","UpdatedAt"]},{"name":"EKSKUL_ANGGOTA","headers":["KodeEkskul","NamaEkskul","SiswaID","NIS","NamaSiswa","Kelas","Jabatan","TanggalBergabung","NilaiRapor","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"MADING_BERITA","headers":["IDMading","Judul","Kategori","Konten","Penulis","PeranPenulis","TanggalPublikasi","Status","Prioritas","TargetAudiens","GambarUrl","LampiranUrl","CreatedAt"]},{"name":"WEB_CONFIG","headers":["appName","subJudulNavbar","judulSidebar","logoUrl","heroImageUrl","teksHero","heroBaris1","heroBaris2","heroSubteks","heroHeadline","heroSubheadline","sambutanKepsek","visiSekolah","misiSekolah","videoProfilUrl","waConsultation","instagramUrl","facebookUrl","youtubeUrl","npsn","kepalaSekolah","academicYearActive","footerJudul","footerAlamat","footerTelepon","footerEmail","footerHakCipta","linkFb","linkIg","linkYt","linkTg","pendaftaranStatus","runningText","alur1_judul","alur1_desc","alur2_judul","alur2_desc","alur3_judul","alur3_desc","alur4_judul","alur4_desc","visi","misi"]},{"name":"SUARA_KOMUNITAS","headers":["id","nama","peran","teks","status","tanggal","createdAt"]},{"name":"STRUKTUR_ORGANISASI","headers":["PejabatID","NamaLengkap","Jabatan","Kategori","HierarkiLevel","ParentJabatan","NoHP","Email","FotoUrl","Tupoksi","Status","Urutan","CreatedAt","UpdatedAt"]},{"name":"JADWAL_PIKET","headers":["PiketID","Tipe","Hari","NamaPetugas","Peran","LokasiTugas","JamMulai","JamSelesai","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"RAPAT","headers":["RapatID","Tanggal","Waktu","JudulRapat","Kategori","Tempat","PemimpinRapat","Notulis","Agenda","HasilNotulen","DaftarHadirUrl","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"E_VOTING","headers":["VotingID","NoKandidat","NamaKetua","NamaWakil","Visi","Misi","FotoKandidatUrl","TotalSuara","Persentase","Status","TahunPeriode","CreatedAt","UpdatedAt"]},{"name":"KOMITE_SEKOLAH","headers":["AnggotaID","Nama","Jabatan","Unsur","NoHP","Email","Periode","ProgramKerja","Status","CreatedAt","UpdatedAt"]},{"name":"UKS","headers":["UksID","Tanggal","SiswaID","NamaSiswa","Kelas","Keluhan","DiagnosaAwal","Tindakan","ObatDiberikan","PetugasPiket","Rujukan","Status","CreatedAt","UpdatedAt"]},{"name":"KOPERASI","headers":["TransaksiID","Tanggal","TipeTransaksi","AnggotaID","NamaAnggota","Kategori","NamaBarang","Jumlah","HargaSatuan","Total","MetodeBayar","Petugas","Keterangan","CreatedAt","UpdatedAt"]},{"name":"KANTIN","headers":["KantinID","Tanggal","NamaStan","MenuMakanan","Kategori","StokAwal","Terjual","Sisa","Harga","TotalOmset","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGADUAN","headers":["AduanID","Tanggal","PengirimNama","Kategori","Subjek","IsiPengaduan","BuktiFotoUrl","Kontak","Status","Tanggapan","PetugasTindakLanjut","WaktuSelesai","CreatedAt","UpdatedAt"]},{"name":"DONASI_WAKAF","headers":["DonasiID","Tanggal","NamaDonatur","Tipe","ProgramDonasi","Nominal","BarangBentuk","MetodePembayaran","BuktiTransferUrl","DoaHarapan","StatusVerifikasi","PenyaluranStatus","Petugas","CreatedAt","UpdatedAt"]},{"name":"ANTRIAN","headers":["AntrianID","Tanggal","NomorAntrian","KodeLayanan","NamaLayanan","NamaPemohon","NoLoket","Petugas","WaktuAmbil","WaktuPanggil","WaktuSelesai","Status","Catatan","CreatedAt","UpdatedAt"]},{"name":"ORGANISASI_SISWA","headers":["OsisID","TahunAjaran","Jabatan","SiswaID","NamaSiswa","Kelas","NoHP","ProgramKerjaUtama","Status","CreatedAt","UpdatedAt"]},{"name":"MONITORING_SUPERVISI","headers":["SupervisiID","Tanggal","GuruID","NamaGuru","Mapel","Kelas","Supervisor","AspekPerencanaan","AspekPelaksanaan","AspekEvaluasi","SkorAkhir","Predikat","CatatanRekomendasi","CreatedAt","UpdatedAt"]},{"name":"PENJAMINAN_MUTU","headers":["PmiID","TahunAjaran","StandarNasional","IndikatorMutu","KondisiSekolah","NilaiCapaian","TargetMutu","RencanaTindakLanjut","PenanggungJawab","Status","CreatedAt","UpdatedAt"]},{"name":"AKREDITASI","headers":["AkreditasiID","Komponen","ButirInstrumen","DeskripsiKriteria","BuktiFisikNama","BuktiFisikUrl","SkorAuditInternal","StatusVerifikasi","CatatanAsesor","UpdatedAt"]},{"name":"KOKURIKULER","headers":["KegiatanID","NamaProyek","TemaP5","Fasilitator","TargetKelas","Semester","TahunAjaran","DeskripsiProyek","Status","CreatedAt","UpdatedAt"]},{"name":"SETTING","headers":["Key","Value","Deskripsi","Kategori","UpdatedAt"]},{"name":"REFERENSI","headers":["Kategori","Kode","Nama","Urutan","Keterangan","Aktif"]},{"name":"USERS","headers":["UserID","Username","Password","RoleID","Nama","NIP_NISN","Email","NoHP","Status","LastLogin","Token","CreatedAt","UpdatedAt"]},{"name":"ROLE","headers":["RoleID","NamaRole","Kategori","Keterangan","JumlahUser","Aktif"]},{"name":"HAK_AKSES","headers":["HakAksesID","RoleID","MenuID","Create","Read","Update","Delete","Approve","Export","Import"]},{"name":"MENU","headers":["MenuID","ParentID","NamaMenu","Icon","URL","Urutan","Status"]},{"name":"RAPOR_PENDIDIKAN","headers":["RaporMutuID","Tahun","Jenjang","KodeIndikator","NamaIndikator","SkorCapaian","LabelCapaian","Kategori","SkorTahunLalu","DeltaPerubahan","RekomendasiPBD","UpdatedAt"]},{"name":"JADWAL_UJIAN","headers":["JadwalUjianID","UjianID","NamaUjian","Mapel","Kelas","Tanggal","JamMulai","JamSelesai","Ruang","Proktor","Token","Status","CreatedAt"]},{"name":"E_MONEY","headers":["EMoneyID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","JenisTransaksi","Masuk","Keluar","SaldoSebelumnya","SaldoAkhir","Merchant_Kantin","Keterangan","Petugas","Status","CreatedAt"]},{"name":"RKAS","headers":["RkasID","TahunAjaran","KodeKegiatan","Program","NamaKegiatan","SumberDana","KategoriBelanja","Volume","Satuan","HargaSatuan","JumlahAnggaran","Realisasi","SisaAnggaran","Triwulan","PenanggungJawab","Status","CreatedAt"]},{"name":"PENDAPATAN","headers":["PendapatanID","Tanggal","SumberDana","Kategori","Uraian","Nominal","MetodePembayaran","NoBukti","PenanggungJawab","Keterangan","Status","CreatedAt"]},{"name":"HONORARIUM","headers":["HonorID","PeriodeBulan","TahunAjaran","GuruID","NIP","NamaGuru","Jabatan","JamMengajar","TarifPerJam","Tunjangan","Potongan","TotalDiterima","StatusBayar","TanggalBayar","MetodeBayar","Keterangan","CreatedAt"]},{"name":"PIP","headers":["PipID","JenisProgram","SiswaID","NISN","NamaSiswa","Kelas","NomorKartu","BankPenyalur","NoRekening","Tahap_Periode","NominalBantuan","TanggalCair","StatusPenyaluran","BuktiUrl","Keterangan","CreatedAt"]},{"name":"SANTUNAN_LOG","headers":["SantunanID","BantuanID","Tanggal","TanggalPenyaluran","TahunAjaran","Semester","KategoriProgram","JenisBantuan","KategoriPenerima","SiswaID","NoPDKT","NISN","NamaSiswa","Kelas","Kelurahan","StatusYatim","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","TahapPeriode","Nominal","BentukBantuan","Donatur_Sumber","SumberDana_Donatur","Penyalur","BuktiUrl","BuktiPenyaluranUrl","Keterangan","Status","StatusPenyaluran","CreatedAt"]},{"name":"MPLS","headers":["MplsID","KategoriMPLS","Tanggal","Waktu","JudulKegiatan_Materi","Narasumber_Pembina","Gugus_Kelompok","SiswaID","NISN","NamaSiswa","StatusKehadiran","SkorEvaluasi","LampiranUrl","Keterangan","Status","CreatedAt"]},{"name":"TATA_TERTIB","headers":["AturanID","Kategori","Pasal_Kode","UraianAturan","TingkatPelanggaran","PoinSanksi","TindakLanjut","Status","UpdatedAt"]},{"name":"MUTASI_SISWA","headers":["MutasiID","TanggalMutasi","JenisMutasi","SiswaID","NISN","NamaSiswa","KelasAsal","SekolahAsal_Tujuan","NoSuratPindah","AlasanMutasi","Status","Petugas","CreatedAt"]},{"name":"SARPRAS_RUANGAN","headers":["RuanganID","KodeRuang","NamaRuang","Gedung_Lantai","LuasM2","Kapasitas","Kondisi","PenanggungJawab","FotoUrl","Keterangan","Status","CreatedAt"]},{"name":"SARPRAS_USULAN","headers":["UsulanID","Tanggal","Jenis","NamaBarang","Kategori","Jumlah","Satuan","EstimasiHarga","TotalEstimasi","UnitPengusul","Prioritas","AlasanKebutuhan","StatusPersetujuan","DisetujuiOleh","CreatedAt"]},{"name":"PERPUS_PERMINTAAN","headers":["PermintaanID","TanggalAjuan","PemohonID","NamaPemohon","KelasOrUnit","BukuID","JudulBuku","KodeDDC","TanggalDibutuhkan","Status","Petugas","Catatan","CreatedAt"]},{"name":"BUKU_DIGITAL","headers":["EbookID","KodeDDC","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","Jenjang","FormatFile","FileUrl","CoverUrl","JumlahBaca","Status","CreatedAt"]},{"name":"GURU_ARSIP","headers":["ArsipID","GuruID","NIP","NamaGuru","JudulDokumen","Kategori","TahunAjaran","Semester","FileUrl","Keterangan","TanggalUpload","Status"]},{"name":"GURU_WALI","headers":["BinaanID","TahunAjaran","GuruID","NamaGuruWali","SiswaID","NISN","NamaSiswa","Kelas","TopikBimbingan","CatatanPerkembangan","TanggalBimbingan","Status"]},{"name":"UKS_REKAM_MEDIS","headers":["RekamMedisID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","Keluhan","SuhuTubuh","Tensi","DiagnosaAwal","Tindakan","ObatDiberikan","Petugas","Status","CreatedAt"]},{"name":"UKS_STOK_OBAT","headers":["ObatID","KodeObat","NamaObat","Kategori","Stok","Satuan","MinimalStok","TanggalKadaluarsa","LokasiSimpan","Status","UpdatedAt"]},{"name":"UKS_RUJUKAN_PUSKESMAS","headers":["RujukanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KeluhanUtama","TindakanAwal","TujuanFaskes","NamaPendamping","KontakOrtu","Status","CreatedAt"]},{"name":"PIKET_GURU","headers":["PiketGuruID","Hari","Tanggal","GuruID","NamaGuru","LokasiPos","Shift_Jam","StatusHadir","CatatanKejadian","CreatedAt"]},{"name":"PIKET_SISWA","headers":["PiketSiswaID","Hari","Kelas","SiswaID","NamaSiswa","TugasPiket","Keterangan","Status","CreatedAt"]},{"name":"BUKU_TAMU_GERBANG","headers":["TamuID","Tanggal","JamMasuk","JamKeluar","NamaTamu","Instansi_Alamat","NoHP","BertemuDengan","Keperluan","PetugasPiket","Foto_TTD","Status","CreatedAt"]},{"name":"SURAT_PENGAJUAN","headers":["PengajuanID","TanggalPengajuan","PemohonID","NamaPemohon","Peran","Kelas","JenisSurat","Keperluan","DataPendukungJSON","StatusPengajuan","NomorSuratTerbit","FileSuratUrl","DiprosesOleh","Catatan","CreatedAt"]},{"name":"TEMPLATE_SURAT","headers":["TemplateID","KodeTemplate","NamaTemplate","Kategori","IsiTemplateHTML","Variabel","Status","UpdatedAt"]},{"name":"TURNAMEN_EDUKATIF","headers":["TurnamenID","NamaTurnamen","Kategori","Tanggal","Babak","PesertaA","PesertaB","SkorA","SkorB","Pemenang","PiagamUrl","Status","CreatedAt"]},{"name":"KAHOOT_LIVE","headers":["RoomID","PinRoom","JudulKuis","Mapel","Host","SoalJSON","JumlahPeserta","PeringkatJSON","StatusRoom","CreatedAt"]},{"name":"GAME_EDUKATIF_SKOR","headers":["SkorID","NamaGame","Kategori","SiswaID","NamaSiswa","Kelas","Skor","Level","WaktuDetik","Tanggal","CreatedAt"]},{"name":"WEB_DOWNLOADS","headers":["DownloadID","Judul","Kategori","Deskripsi","FileUrl","UkuranFile","TanggalUpload","JumlahUnduhan","Status"]},{"name":"WEB_GALLERY","headers":["GaleriID","JudulFoto","Kategori","Deskripsi","ImageUrl","TanggalKegiatan","Fotografer","Status"]},{"name":"BEL_SEKOLAH","headers":["BelID","Hari","Jam","NamaSesi","TipeSuara","TeksPengumumanTTS","AudioUrl","Aktif","CreatedAt"]},{"name":"BACKUP_LOG","headers":["BackupID","Tanggal","Waktu","TipeOperasi","CakupanSheet","JumlahRecord","UkuranFile","Pelaku","Status","Keterangan"]},{"name":"PROGRAM_KERJA_OSIS","headers":["ProkerID","TahunAjaran","NamaKegiatan","BidangSekbid","TanggalPelaksanaan","AnggaranDiajukan","RealisasiAnggaran","PenanggungJawab","LPJUrl","Status","CreatedAt"]},{"name":"UKS_PEMERIKSAAN_FASILITAS","headers":["PemeriksaanID","Tanggal","LokasiUKS","ChecklistKebersihan","KelengkapanAlat","KetersediaanAir","KondisiKasur_Tandu","PetugasPemeriksa","Temuan","TindakLanjut","Status","CreatedAt"]},{"name":"KOPERASI_KATALOG","headers":["ProdukID","KodeProduk","NamaProduk","Kategori","Ukuran_Atribut","HargaBeli","HargaJual","Stok","Satuan","Supplier","Status","UpdatedAt"]},{"name":"KOPERASI_SIMPAN_PINJAM","headers":["SimpanPinjamID","Tanggal","GuruID","NamaGuru","JenisTransaksi","SimpananPokok","SimpananWajib","PinjamanPokok","AngsuranKe","Nominal","SisaPinjaman","Status","Petugas","CreatedAt"]},{"name":"KANTIN_MENU","headers":["MenuID","KodeMenu","NamaStan","NamaMenu","Kategori","Harga","StokHarian","Satuan","StatusHalal_Sehat","Status","UpdatedAt"]},{"name":"RAPAT_PRESENSI","headers":["PresensiRapatID","RapatID","Tanggal","JudulRapat","PesertaID","NamaPeserta","Jabatan","StatusHadir","WaktuHadir","TandaTanganUrl","Catatan","CreatedAt"]},{"name":"KOMITE_ASPIRASI","headers":["AspirasiID","Tanggal","NamaOrtu_Masyarakat","NamaSiswa","Kelas","Kategori","TopikAspirasi","Usulan_Masukan","TanggapanKomite","StatusTindakLanjut","CreatedAt"]},{"name":"ANTRIAN_LOKET","headers":["LoketID","KodeLayanan","NamaLayanan","NomorLoket","NamaPetugas","Deskripsi","StatusLoket","PengaturanSuaraTTS","UpdatedAt"]},{"name":"PENJAMINAN_MUTU_AUDIT","headers":["AuditMutuID","TahunAjaran","StandarSNP","AspekEDS","SkorEDS","TemuanAudit","AkarMasalah","RekomendasiPerbaikan","Auditor","TanggalAudit","Status"]},{"name":"SARPRAS_PEMERIKSAAN","headers":["PemeriksaanSarprasID","Tanggal","RuanganID","NamaRuangan","BarangID","NamaBarang","KondisiFisik","Kelayakan","Pemeriksa","CatatanTemuan","StatusTindakLanjut","CreatedAt"]},{"name":"SARPRAS_PENGADAAN","headers":["PengadaanID","Tanggal","UsulanID","NamaBarang","Kategori","Jumlah","Satuan","HargaSatuan","TotalBiaya","SumberDana","Vendor_Toko","NoFaktur_PO","StatusPengadaan","PenanggungJawab","CreatedAt"]},{"name":"JENIS_UJIAN","headers":["JenisUjianID","Kode","NamaJenisUjian","BobotNilai","MinimalKKM","DurasiDefaultMenit","Keterangan","Status"]},{"name":"PENGUMUMAN_KELUARGA","headers":["PengumumanKeluargaID","Tanggal","Judul","TargetKelas_Siswa","IsiPesan","Kategori","KirimWhatsApp","Pengirim","Status","CreatedAt"]},{"name":"CATATAN_KHUSUS_SISWA","headers":["CatatanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KategoriCatatan","UraianCatatan","TindakLanjut","Pencatat","SifatRahasia","CreatedAt"]},{"name":"ALAT_POLLING","headers":["PollingID","Tanggal","Pertanyaan","OpsiJSON","TotalPemilih","Kelas","Pembuat","Status","CreatedAt"]},{"name":"BERKAS_KEUANGAN","headers":["BerkasID","NomorBerkas","NamaBerkas","Kategori","TahunAnggaran","TanggalUpload","DiunggahOleh","FileUrl","FileSize","Status","Keterangan","CreatedAt"]},{"name":"EKSKUL_JADWAL","headers":["JadwalEkskulID","KodeEkskul","NamaEkskul","Hari","Tanggal","WaktuMulai","WaktuSelesai","Tempat","Pembina","MateriKegiatan","Status","Keterangan","CreatedAt"]},{"name":"ELEARNING_KUIS","headers":["KuisID","Tipe","Judul","Mapel","Kelas","Guru","DurasiMenit","SoalJSON","JumlahSoal","SkorTertinggi","Status","CreatedAt"]},{"name":"PERPUS_ANGGOTA","headers":["AnggotaPerpusID","NoKartuPerpus","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","TanggalDaftar","MasaBerlaku","Status","CreatedAt"]},{"name":"KODE_DDC","headers":["KodeDDC","RentangKelas","NamaKlasifikasi","SubBidang","LokasiRak","Keterangan","Status"]},{"name":"KALENDER_KEGIATAN","headers":["KegiatanID","Tanggal","TanggalSelesai","Judul","Kategori","Lokasi","PenanggungJawab","Status","Keterangan","CreatedAt"]},{"name":"WEB_FAQ","headers":["FaqID","Kategori","Pertanyaan","Jawaban","Urutan","Status","UpdatedAt"]},{"name":"RIWAYAT_GENERATOR","headers":["WAKTU","JENIS","JENJANG","KELAS","SEMESTER","MAPEL","JUMLAH","STATUS","CATATAN"]},{"name":"Penilaian_Non_Dapodik","headers":["Timestamp","Nama Pengisi","Kelas","Nama Siswa","NIS/ID Siswa","Kelurahan","Status","Kedisiplinan","Tanggung Jawab","Kesantunan","Etika","Integritas","Kerja Sama","Partisipasi","Kerapian","Kebersihan","Kreativitas","Inovasi","Pengembangan Diri","Kepemimpinan","Kemandirian","Empati","Toleransi","Komunikasi","Ketekunan","Religiusitas","Nasionalisme","Kejujuran","Inisiatif","Kepercayaan Diri","Pengendalian Diri","Sportivitas","Peduli Lingkungan","Gotong Royong","Adaptabilitas","Manajemen Waktu","Literasi Digital","Skor Mentah Aspek","Karakter & Etika (15%)","Disiplin & Kemandirian (10%)","Sosial & Kepemimpinan (5%)","Kreativitas & Pengembangan (5%)","Nilai Aspek (100)","Nilai Kehadiran","Nilai Tabungan","Nilai Keuangan (100)","Nilai Keseluruhan","Predikat Akhir","Rangking","Catatan Tambahan"]}];
    
    var report = {
      sheetsChecked: 0,
      columnsAdded: 0,
      sheetsCreated: 0,
      details: []
    };

    schemas.forEach(function(schema) {
      report.sheetsChecked++;
      var sheet = getSheetCaseInsensitive_(ss, schema.name);
      if (!sheet) {
        sheet = ss.insertSheet(schema.name);
        sheet.appendRow(schema.headers);
        sheet.getRange(1, 1, 1, schema.headers.length)
          .setFontWeight('bold')
          .setBackground('#1e293b')
          .setFontColor('#ffffff');
        sheet.setFrozenRows(1);
        try { sheet.autoResizeColumns(1, Math.min(schema.headers.length, 25)); } catch(e) {}
        report.sheetsCreated++;
        report.details.push('Sheet baru dibuat: ' + schema.name + ' (' + schema.headers.length + ' kolom)');
      } else {
        var lastCol = sheet.getLastColumn();
        var lastRow = sheet.getLastRow();
        if (lastCol === 0 || lastRow === 0) {
          sheet.appendRow(schema.headers);
          sheet.getRange(1, 1, 1, schema.headers.length)
            .setFontWeight('bold')
            .setBackground('#1e293b')
            .setFontColor('#ffffff');
          sheet.setFrozenRows(1);
          report.columnsAdded += schema.headers.length;
          report.details.push(schema.name + ': Inisialisasi ' + schema.headers.length + ' kolom header');
        } else {
          var firstRowVals = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
          var currentHeadersUpper = firstRowVals.map(function(h) { return String(h || '').toUpperCase().trim(); });
          var missingCols = [];
          schema.headers.forEach(function(h) {
            if (currentHeadersUpper.indexOf(String(h).toUpperCase().trim()) === -1) {
              missingCols.push(h);
            }
          });

          if (missingCols.length > 0) {
            var startCol = lastCol + 1;
            sheet.getRange(1, startCol, 1, missingCols.length).setValues([missingCols]);
            sheet.getRange(1, startCol, 1, missingCols.length)
              .setFontWeight('bold')
              .setBackground('#1e293b')
              .setFontColor('#ffffff');
            report.columnsAdded += missingCols.length;
            report.details.push(schema.name + ': Ditambahkan ' + missingCols.length + ' kolom (' + missingCols.join(', ') + ')');
          }
        }
      }
    });

    return {
      status: 'success',
      success: true,
      message: 'Migrasi kolom berhasil! ' + report.columnsAdded + ' kolom baru ditambahkan, ' + report.sheetsCreated + ' sheet dibuat dari total ' + report.sheetsChecked + ' tabel.',
      report: report
    };
  } catch(err) {
    return { status: 'error', success: false, message: 'Gagal sinkronisasi kolom: ' + err.toString() };
  }
}

/**
 * Inisialisasi Otomatis 158 Sheet beserta Header Resminya
 */
function initialize137SheetsDatabase(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) {
      return { status: 'error', success: false, message: 'Spreadsheet tidak ditemukan. Pastikan Google Apps Script dibuka melalui Google Sheets (Ekstensi > Apps Script).' };
    }
    var schemas = [{"name":"LOG","headers":["LogID","UserID","Username","Tanggal","Aktivitas","Modul","IP","Device","Browser","CreatedAt"]},{"name":"AUDIT_LOG","headers":["AuditID","UserID","Username","Tabel","RecordID","Field","ValueLama","ValueBaru","Tanggal","CreatedAt"]},{"name":"SESSIONS","headers":["SessionID","UserID","Username","Token","IPAddress","Device","LoginAt","ExpiredAt","Status"]},{"name":"NOTIFIKASI","headers":["NotifID","UserID","Judul","Pesan","Tipe","Link","IsRead","DibacaPada","CreatedAt"]},{"name":"SISWA","headers":["NoPDKT","TahunMasuk","NISN","NamaLengkap","JenisKelamin","TempatLahir","TanggalLahir","NIK","AnakKe","Saudara","Agama","GolonganDarah","TinggiBadan","BeratBadan","Prestasi","Hobi","CatatanPenting","Alamat","RT","RW","Kelurahan","Kecamatan","Kota","Provinsi","KodePos","JenisTinggal","AlatTransportasi","NomorHP","Email","AsalSekolah","SKHUN","PenerimaKPS","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","NomorPIP","PenerimaSantunan","PasFoto","NomorKartuKeluarga","NamaAyah","NIKAyah","TempatLahirAyah","TanggalLahirAyah","PendidikanAyah","PekerjaanAyah","PenghasilanAyah","TeleponAyah","StatusAyah","NamaIbu","NIKIbu","TempatLahirIbu","TanggalLahirIbu","PendidikanIbu","PekerjaanIbu","PenghasilanIbu","TeleponIbu","StatusIbu","StatusYatim","NamaWali","TempatLahirWali","TanggalLahirWali","PendidikanWali","PekerjaanWali","PenghasilanWali","Hubungan","TeleponWali","AktaKelahiran","KartuKeluarga","KIA","KTPAyah","KTPIbu","Ijazah","KTPWali","Rapor","SuratPindah","SuratKeterangan","SuratDomisili","SKTMUrl","KartuKJPUrl","BukuRekeningKJPUrl","SuratKematianAyahUrl","SuratKematianIbuUrl","StatusBekerja","KelompokBelajar","CatatanSosial","FormPendaftaran","SPernyataan","SKesanggupan","BerkasLainnya","Status","KelasSaatIni","2023","2024","2025","2026","2027"]},{"name":"ORANG_TUA","headers":["OrtuID","SiswaID","NamaSiswa","NISN","Hubungan","Nama","NIK","TempatLahir","TanggalLahir","Pendidikan","Pekerjaan","Penghasilan","NoHP","Alamat","StatusHidup","CreatedAt","UpdatedAt"]},{"name":"YATIM_PIATU","headers":["YatimID","NoPDKT","NISN","NamaSiswa","Kelas","StatusYatim","NamaAyah","StatusAyah","NamaIbu","StatusIbu","NamaWali","NoHPWali","Alamat","PenerimaKPS_PIP","PenerimaPIP","NomorPIP","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaSantunan","SKTMUrl","Keterangan","CreatedAt","UpdatedAt"]},{"name":"REKAP_SISWA_KELURAHAN","headers":["RekapKelurahanID","NamaSiswa","NISN","RW","RT","Kelurahan","Kecamatan","Kota","Kelas","Status","JenisKelamin","Alamat","NamaAyah","NamaIbu","NoHP","StatusYatim","CreatedAt","UpdatedAt"]},{"name":"PRESTASI_SISWA","headers":["PrestasiID","SiswaID","NISN","NamaSiswa","Kelas","NamaPrestasi","Bidang","Tingkat","Peringkat","Tahun","Penyelenggara","NoSertifikat","SertifikatUrl","PoinReward","Status","CreatedAt"]},{"name":"KENAIKAN_KELAS","headers":["KenaikanID","SiswaID","NISN","NamaSiswa","KelasAsal","KelasTujuan","TahunAjaran","Semester","StatusKenaikan","CatatanKeputusan","TanggalProses","CreatedAt","UpdatedAt"]},{"name":"KELULUSAN","headers":["KelulusanID","SiswaID","NISN","NamaSiswa","KelasTerakhir","TahunLulus","NomorSKL","NomorIjazah","NilaiAkhir","Predikat","StatusKelulusan","Keterangan","TanggalLulus","CreatedAt","UpdatedAt"]},{"name":"ALUMNI","headers":["AlumniID","Nama","NISN","JenisKelamin","KelasTerakhir","TahunLulus","StatusLanjut","NamaKampus_Instansi","Jurusan_Pekerjaan","Kontak","Email","Alamat","CreatedAt"]},{"name":"GURU","headers":["GuruID","NIK","NIP","NUPTK","Nama","Gelar","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NoHP","Email","Jabatan","WaliKelas","StatusKepegawaian","Pendidikan","Jurusan","TMT","Status","Foto","CreatedAt","UpdatedAt"]},{"name":"JABATAN_GTK","headers":["JabatanID","NamaJabatan","TugasUtama","Eselon_Tingkat","BebanJam","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"RIWAYAT_MENGAJAR","headers":["RiwayatID","GuruID","NamaGuru","TahunAjaran","Semester","Mapel","Kelas","JumlahJam","StatusSK","NoSKMengajar","CreatedAt"]},{"name":"FORM_FIELDS","headers":["key","label","type","grid","required","show","options","modul","formId","placeholder","urutan","keterangan"]},{"name":"SPMB_PENDAFTAR","headers":["NoRegistrasi","NamaCalonSiswa","NISN","NIK","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NamaAyah","NamaIbu","Kontak","JalurMasuk","AsalSekolah","StatusBerkas","SkorSeleksi","HasilKeputusan","NoPDKT","KelompokMPLS","StatusDaftarUlang","UkuranSeragam","TanggalDaftar","CreatedAt"]},{"name":"SPMB_VERIFIKASI","headers":["VerifikasiID","NoRegistrasi","NamaCalonSiswa","NISN","StatusBerkas","AktaKelahiran","KartuKeluarga","Ijazah","KTPOrtu","PasFoto","SuratPernyataan","CatatanVerifikasi","Verifikator","TanggalVerifikasi"]},{"name":"SPMB_SELEKSI","headers":["SeleksiID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","NilaiAkademik","NilaiWawancara","NilaiPrestasi","NilaiTesTulis","SkorSeleksi","Ranking","Rekomendasi","StatusSeleksi"]},{"name":"SPMB_PENGUMUMAN","headers":["PengumumanID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","SkorSeleksi","HasilKeputusan","NomorSK","TanggalPengumuman","CatatanKelulusan"]},{"name":"SPMB_DAFTAR_ULANG","headers":["DaftarUlangID","NoRegistrasi","NamaCalonSiswa","NISN","NoPDKT","KelasDiterima","KelompokMPLS","StatusDaftarUlang","TanggalDaftarUlang","UkuranSeragam","PembayaranAwal","Catatan"]},{"name":"DAPODIK_VALIDASI","headers":["ValidasiID","SiswaID","NISN","NIK","NoKK","NamaSiswa","NamaIbuKandung","TanggalLahir","StatusDapodik","CatatanInvalid","TglValidasi","UpdatedAt","TahunAjaran","Buktiterdaftar"]},{"name":"TAHUN_AJARAN","headers":["TAID","Nama","TahunMulai","TahunSelesai","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"SEMESTER","headers":["SemesterID","Nama","TahunAjaranID","TahunPelajaran","Semester","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"JENJANG","headers":["JenjangID","Kode","NamaJenjang","TingkatAwal","TingkatTengah","TingkatAkhir","Keterangan","Aktif"]},{"name":"KELAS","headers":["KelasID","NamaKelas","JenjangID","Tingkat","WaliKelasID","NamaWaliKelas","NamaTutor","Ruangan","Kapasitas","TahunAjaran","Status"]},{"name":"MAPEL","headers":["MapelID","Kode","NamaMapel","Kategori","KKM","GuruID","GuruPengampu","Jenjang","Kelas","Kelompok","Fase","BebanJP","Status"]},{"name":"HARI_LIBUR","headers":["HariLiburID","Tanggal","TanggalSelesai","Nama","Jenis","TahunAjaran","Keterangan"]},{"name":"JADWAL","headers":["JadwalID","Hari","JamMulai","JamSelesai","KelasID","NamaKelas","MapelID","NamaMapel","GuruID","NamaGuru","Ruangan","TAID","SemesterID","Status","CreatedAt","UpdatedAt"]},{"name":"AGENDA","headers":["AgendaID","Tanggal","GuruID","NamaGuru","MapelID","NamaMapel","KelasID","NamaKelas","JamKe","MateriPokok","KegiatanPembelajaran","KehadiranSiswa","Hambatan","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"ABSENSI","headers":["AbsenID","Tanggal","SiswaID","NISN","NamaSiswa","KelasID","NamaKelas","JamMasuk","JamPulang","Status","Keterangan","Lokasi","Latitude","Longitude","QRCode","PetugasID","CreatedAt","UpdatedAt"]},{"name":"ABSENSI_GURU","headers":["AbsenGuruID","Tanggal","GuruID","NIP","NamaGuru","JamMasuk","JamPulang","Status","Lokasi","Latitude","Longitude","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PERIZINAN","headers":["IzinID","Tanggal","TipePengaju","SiswaID","NISN","NamaSiswa","Kelas","GuruID","NIP","NamaGuru","JenisIzin","Keterangan","TanggalMulai","TanggalSelesai","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","CreatedAt","UpdatedAt"]},{"name":"IZIN_SAKIT_SISWA","headers":["IzinID","SiswaID","NISN","NamaSiswa","Kelas","TanggalMulai","TanggalSelesai","JenisIzin","Alasan","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"IZIN_CUTI_GURU","headers":["CutiID","GuruID","NIP","NamaGuru","TanggalMulai","TanggalSelesai","JenisCuti","Alasan","LampiranUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"REKAP_PRESENSI","headers":["RekapID","PeriodeBulan","TahunAjaran","Semester","Kelas","SiswaID","NISN","NamaSiswa","Hadir","Izin","Sakit","Alpa","Terlambat","PersentaseHadir"]},{"name":"QR_LOG","headers":["QRLogID","Tanggal","Waktu","UserID","NISN_NIP","NamaPengguna","Peran","QRCode","TipeScan","Latitude","Longitude","Device","Browser","Status","Keterangan","CreatedAt"]},{"name":"BANK_SOAL","headers":["BankSoalID","Mapel","Kelas","Kurikulum","JenisAsesmen","Durasi","Guru","JumlahSoal","TipeSoal","Kesulitan","FolderDriveGambar","Status","SoalJSON","CreatedAt","UpdatedAt","KKM","AcakSoal","AcakOpsi","TampilkanNilai","Token","TahunAjaran","Semester","Jenjang","Topik"]},{"name":"UJIAN","headers":["UjianID","BankSoalID","NamaUjian","Mapel","Kelas","JenisUjian","Tanggal","JamMulai","JamSelesai","Durasi","Peserta","Proktor","JumlahSoal","AcakSoal","AcakOpsi","TampilkanNilai","Token","Status","NilaiRataRata","CreatedAt","UpdatedAt","KKM","TahunAjaran","Semester","Jenjang","DurasiMenit","BatasPelanggaran"]},{"name":"TOKEN","headers":["TokenID","UjianID","NamaUjian","Kelas","Token","Tanggal","JamMulai","JamSelesai","DurasiMenit","Status","CreatedAt"]},{"name":"SOAL","headers":["DetailSoalID","UjianID","BankSoalID","MataPelajaran","Kelas","Jenjang","NomorSoal","Pertanyaan","LinkGambar","GambarIlustrasiUrl","FolderDriveGambar","KategoriIlustrasi","TipeSoal","PilihanA","PilihanB","PilihanC","PilihanD","PilihanE","KunciJawaban","PembahasanRasional","Bobot","CreatedAt","TingkatKesulitan","Stimulus","Kompetensi","AcakOpsi","AudioUrl","KunciAlternatif","StatusSoal","UpdatedAt"]},{"name":"JAWABAN","headers":["JawabanID","UjianID","SiswaID","NISN","NamaSiswa","Kelas","BankSoalID","NomorSoal","JawabanSiswa","KunciJawaban","IsCorrect","Nilai","Tanggal","CreatedAt"]},{"name":"DRAFT_JAWABAN","headers":["DraftID","UjianID","SiswaID","NISN","Username","JawabanJSON","SisaWaktu","LastSync","Timestamp"]},{"name":"LOG_UJIAN","headers":["LogUjianID","UjianID","SiswaID","NISN","NamaSiswa","Jenjang","Kelas","Waktu","Aktivitas","Pelanggaran","Token","IPAddress","Status","DeviceInfo","Browser","Keterangan"]},{"name":"HASIL_UJIAN","headers":["HasilUjianID","UjianID","NamaUjian","SiswaID","NISN","NamaSiswa","Kelas","Benar","Salah","TotalSoal","Nilai","Ranking","StatusTuntas","WaktuSelesai","CreatedAt","NilaiMentah","Pelanggaran","Durasi","IdJadwal","JawabanDetailJSON","Kosong","Predikat","Penalti"]},{"name":"ANALISIS_SOAL","headers":["AnalisisID","UjianID","BankSoalID","SoalID","NomorSoal","TingkatKesukaran","DayaPembeda","StatusSoal","KunciJawaban","JumlahPeserta","BenarA","BenarB","BenarC","BenarD","BenarE","Rekomendasi","CreatedAt","UpdatedAt"]},{"name":"TUGAS","headers":["TugasID","Judul","Mapel","Kelas","Guru","Tenggat","Kategori","Petunjuk","Kumpul","TotalSiswa","Status","NilaiRataRata","CreatedAt","UpdatedAt"]},{"name":"PENGUMPULAN_TUGAS","headers":["PengumpulanID","TugasID","JudulTugas","SiswaID","NISN","NamaSiswa","Kelas","Status","Nilai","CatatanGuru","FileUrl","WaktuKumpul","CreatedAt"]},{"name":"MATERI_DIGITAL","headers":["MateriID","Judul","Mapel","Kelas","Guru","Deskripsi","FileUrl","TipeMateri","UkuranFile","Status","CreatedAt"]},{"name":"CP_ATP","headers":["CpaID","Mapel","Fase","Elemen","CapaianPembelajaran","TujuanPembelajaran","AlurTujuan","Kelas","Semester"]},{"name":"NILAI","headers":["NilaiID","SiswaID","NISN","NamaSiswa","Kelas","Mapel","Guru","Semester","TahunAjaran","TipePenilaian","SumberNilai","JudulPenilaian","NilaiAngka","NilaiFormatif_TP","NilaiUTS_STS","NilaiUAS_SAS","NilaiAkhir","KKM","Predikat","CapaianKompetensi","StatusTuntas","Keterangan","TanggalPenilaian","CreatedAt","UpdatedAt"]},{"name":"RAPOR","headers":["RaporID","SiswaID","NISN","NamaSiswa","Kelas","Semester","TahunAjaran","NilaiRataRata","Ranking","StatusKenaikan","CatatanWaliKelas","TanggalRapor","CreatedAt","UpdatedAt"]},{"name":"MASTER_SILABUS","headers":["id","no","kodeJenjang","Jenjang","kelas","semester","kodeMapel","NamaMapel","noModul","temaModul","subKe","kodeSubTugas","topikSubTugas","status","keterangan","fileUrl","fileName"]},{"name":"KURIKULUM_MODUL","headers":["id","noModul","kodeModul","judulModul","kodeMapel","NamaMapel","Jenjang","kelas","semester","Unit","materiPokok"]},{"name":"BIAYA","headers":["No","BiayaID","KodeBiaya","NamaBiaya","Kategori","Jenjang","Target_Kelas","KelasID","SiswaID","NamaSiswa","Nominal","Periode","Wajib","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"TAGIHAN","headers":["TagihanID","NoPDKT","NamaSiswa","Kelas","KodeBiaya","NamaBiaya","TahunAjaran","Semester","TanggalTagihan","JatuhTempo","Nominal","Diskon","TotalTagihan","TanggalBayar","TotalBayar","SisaTagihan","Status","Keterangan"]},{"name":"PEMBAYARAN","headers":["PembayaranID","TagihanID","InvoiceID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Nominal","Status","Catatan"]},{"name":"INVOICE","headers":["InvoiceID","PembayaranID","TagihanID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Total","Status","Catatan"]},{"name":"TABUNGAN","headers":["No","TabunganID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","Jenis","Debit","Kredit","SaldoSebelumnya","SaldoAkhir","PetugasID","Keterangan","Status","CreatedAt"]},{"name":"KAS","headers":["KasID","Tanggal","Kategori","Jenis","Masuk","Keluar","Nominal","Keterangan","Petugas","Referensi","Status","CreatedAt","UpdatedAt"]},{"name":"PENGELUARAN","headers":["PengeluaranID","Tanggal","Kategori","NamaPengeluaran","Nominal","Penerima","MetodePembayaran","BuktiUrl","PetugasID","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"JURNAL_UMUM","headers":["JurnalID","Tanggal","KodeAkun","NamaAkun","Keterangan","Debit","Kredit","Referensi","UserID","CreatedAt","UpdatedAt"]},{"name":"BIMBINGAN","headers":["BimbinganID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","GuruBKID","Konselor","JenisBimbingan","PokokMasalah","Urgensi","HasilTindakLanjut","Status","CatatanRahasia","CreatedAt","UpdatedAt"]},{"name":"PELANGGARAN","headers":["PelanggaranID","Tanggal","Jam","SiswaID","NISN","NamaSiswa","Kelas","Klasifikasi","BentukPelanggaran","Poin","Sanksi","PetugasPelapor","Status","TindakLanjutOrtu","CreatedAt","UpdatedAt"]},{"name":"KARTU_POIN_SISWA","headers":["KartuID","SiswaID","NISN","NamaSiswa","Kelas","TotalPoinPelanggaran","TotalPoinPrestasi","PoinBersih","StatusPeringatan","RekomendasiTindakan","UpdatedAt"]},{"name":"BARANG","headers":["BarangID","KodeBarang","NamaBarang","Kategori","KlasifikasiKib","Jumlah","Satuan","Lokasi","Kondisi","SumberDana","TahunPerolehan","HargaPerolehan","PenanggungJawab","Spesifikasi","QRCode","Status","CreatedAt","UpdatedAt"]},{"name":"PEMELIHARAAN","headers":["PemeliharaanID","NoTiket","BarangID","KodeBarang","NamaBarang","Lokasi","TglLapor","Pelapor","DeskripsiKerusakan","TingkatKerusakan","TindakanPerbaikan","TeknisiVendor","EstimasiBiaya","Status","TglSelesai","KeteranganHasil","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN_BARANG","headers":["PeminjamanBarangID","NoPeminjaman","NamaPeminjam","RolePeminjam","KelasAtauUnit","Kontak","BarangID","NamaBarang","Jumlah","TglPinjam","TglKembaliRencana","TglKembaliRealisasi","Keperluan","Status","Petugas","CatatanKondisi","CreatedAt","UpdatedAt"]},{"name":"SURAT_MASUK","headers":["SuratMasukID","NoAgenda","NoSuratAsal","TanggalSurat","TanggalDiterima","Pengirim","KategoriPengirim","Perihal","Sifat","StatusDisposisi","InstruksiDisposisi","DiteruskanKepada","TenggatWaktu","CatatanKepsek","LampiranNama","LampiranUrl","PenerimaBerkas","CreatedAt"]},{"name":"SURAT_KELUAR","headers":["SuratKeluarID","NoSurat","KodeKlasifikasi","TanggalSurat","JenisSurat","Penerima","AlamatPenerima","Perihal","IsiSurat","Penandatangan","JabatanPenandatangan","Status","SiswaID","NamaSiswa","NISN","Kelas","Keperluan","Tembusan","CreatedAt"]},{"name":"FILE","headers":["FileID","Kategori","Modul","NamaFile","NamaAsli","URL","Ukuran","TipeFile","UploadBy","TanggalUpload","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"ARSIP","headers":["ArsipID","NomorDokumen","JudulDokumen","Kategori","TahunAjaran","TahunTerbit","FormatFile","UkuranFile","FileUrl","Pengunggah","TingkatAkses","Deskripsi","Tags","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"BUKU","headers":["BukuID","KodeBuku","ISBN","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","LokasiRak","StokTotal","StokTersedia","Deskripsi","CoverUrl","Status","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN","headers":["PeminjamanID","KodePeminjaman","BukuID","JudulBuku","PeminjamID","NamaPeminjam","TipePeminjam","KelasOrDepartemen","TanggalPinjam","TenggatKembali","TanggalKembali","Status","Denda","Catatan","PetugasID","CreatedAt","UpdatedAt"]},{"name":"DENDA","headers":["DendaID","PeminjamanID","KodePeminjaman","NamaPeminjam","JudulBuku","Tanggal","Nominal","Status","TanggalBayar","PetugasID","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGUNJUNG_PERPUS","headers":["PengunjungID","Tanggal","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","Keperluan","WaktuMasuk","WaktuKeluar","CreatedAt"]},{"name":"WA_LOG","headers":["IDPesan","Kategori","NamaPenerima","PeranPenerima","NomorWhatsApp","IsiPesan","Status","WaktuKirim","Pengirim"]},{"name":"EKSKUL","headers":["KodeEkskul","NamaEkskul","Kategori","NamaPembina","HariLatihan","WaktuLatihan","TempatLatihan","Kuota","Deskripsi","Status","CreatedAt","UpdatedAt"]},{"name":"EKSKUL_ANGGOTA","headers":["KodeEkskul","NamaEkskul","SiswaID","NIS","NamaSiswa","Kelas","Jabatan","TanggalBergabung","NilaiRapor","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"MADING_BERITA","headers":["IDMading","Judul","Kategori","Konten","Penulis","PeranPenulis","TanggalPublikasi","Status","Prioritas","TargetAudiens","GambarUrl","LampiranUrl","CreatedAt"]},{"name":"WEB_CONFIG","headers":["appName","subJudulNavbar","judulSidebar","logoUrl","heroImageUrl","teksHero","heroBaris1","heroBaris2","heroSubteks","heroHeadline","heroSubheadline","sambutanKepsek","visiSekolah","misiSekolah","videoProfilUrl","waConsultation","instagramUrl","facebookUrl","youtubeUrl","npsn","kepalaSekolah","academicYearActive","footerJudul","footerAlamat","footerTelepon","footerEmail","footerHakCipta","linkFb","linkIg","linkYt","linkTg","pendaftaranStatus","runningText","alur1_judul","alur1_desc","alur2_judul","alur2_desc","alur3_judul","alur3_desc","alur4_judul","alur4_desc","visi","misi"]},{"name":"SUARA_KOMUNITAS","headers":["id","nama","peran","teks","status","tanggal","createdAt"]},{"name":"STRUKTUR_ORGANISASI","headers":["PejabatID","NamaLengkap","Jabatan","Kategori","HierarkiLevel","ParentJabatan","NoHP","Email","FotoUrl","Tupoksi","Status","Urutan","CreatedAt","UpdatedAt"]},{"name":"JADWAL_PIKET","headers":["PiketID","Tipe","Hari","NamaPetugas","Peran","LokasiTugas","JamMulai","JamSelesai","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"RAPAT","headers":["RapatID","Tanggal","Waktu","JudulRapat","Kategori","Tempat","PemimpinRapat","Notulis","Agenda","HasilNotulen","DaftarHadirUrl","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"E_VOTING","headers":["VotingID","NoKandidat","NamaKetua","NamaWakil","Visi","Misi","FotoKandidatUrl","TotalSuara","Persentase","Status","TahunPeriode","CreatedAt","UpdatedAt"]},{"name":"KOMITE_SEKOLAH","headers":["AnggotaID","Nama","Jabatan","Unsur","NoHP","Email","Periode","ProgramKerja","Status","CreatedAt","UpdatedAt"]},{"name":"UKS","headers":["UksID","Tanggal","SiswaID","NamaSiswa","Kelas","Keluhan","DiagnosaAwal","Tindakan","ObatDiberikan","PetugasPiket","Rujukan","Status","CreatedAt","UpdatedAt"]},{"name":"KOPERASI","headers":["TransaksiID","Tanggal","TipeTransaksi","AnggotaID","NamaAnggota","Kategori","NamaBarang","Jumlah","HargaSatuan","Total","MetodeBayar","Petugas","Keterangan","CreatedAt","UpdatedAt"]},{"name":"KANTIN","headers":["KantinID","Tanggal","NamaStan","MenuMakanan","Kategori","StokAwal","Terjual","Sisa","Harga","TotalOmset","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGADUAN","headers":["AduanID","Tanggal","PengirimNama","Kategori","Subjek","IsiPengaduan","BuktiFotoUrl","Kontak","Status","Tanggapan","PetugasTindakLanjut","WaktuSelesai","CreatedAt","UpdatedAt"]},{"name":"DONASI_WAKAF","headers":["DonasiID","Tanggal","NamaDonatur","Tipe","ProgramDonasi","Nominal","BarangBentuk","MetodePembayaran","BuktiTransferUrl","DoaHarapan","StatusVerifikasi","PenyaluranStatus","Petugas","CreatedAt","UpdatedAt"]},{"name":"ANTRIAN","headers":["AntrianID","Tanggal","NomorAntrian","KodeLayanan","NamaLayanan","NamaPemohon","NoLoket","Petugas","WaktuAmbil","WaktuPanggil","WaktuSelesai","Status","Catatan","CreatedAt","UpdatedAt"]},{"name":"ORGANISASI_SISWA","headers":["OsisID","TahunAjaran","Jabatan","SiswaID","NamaSiswa","Kelas","NoHP","ProgramKerjaUtama","Status","CreatedAt","UpdatedAt"]},{"name":"MONITORING_SUPERVISI","headers":["SupervisiID","Tanggal","GuruID","NamaGuru","Mapel","Kelas","Supervisor","AspekPerencanaan","AspekPelaksanaan","AspekEvaluasi","SkorAkhir","Predikat","CatatanRekomendasi","CreatedAt","UpdatedAt"]},{"name":"PENJAMINAN_MUTU","headers":["PmiID","TahunAjaran","StandarNasional","IndikatorMutu","KondisiSekolah","NilaiCapaian","TargetMutu","RencanaTindakLanjut","PenanggungJawab","Status","CreatedAt","UpdatedAt"]},{"name":"AKREDITASI","headers":["AkreditasiID","Komponen","ButirInstrumen","DeskripsiKriteria","BuktiFisikNama","BuktiFisikUrl","SkorAuditInternal","StatusVerifikasi","CatatanAsesor","UpdatedAt"]},{"name":"KOKURIKULER","headers":["KegiatanID","NamaProyek","TemaP5","Fasilitator","TargetKelas","Semester","TahunAjaran","DeskripsiProyek","Status","CreatedAt","UpdatedAt"]},{"name":"SETTING","headers":["Key","Value","Deskripsi","Kategori","UpdatedAt"]},{"name":"REFERENSI","headers":["Kategori","Kode","Nama","Urutan","Keterangan","Aktif"]},{"name":"USERS","headers":["UserID","Username","Password","RoleID","Nama","NIP_NISN","Email","NoHP","Status","LastLogin","Token","CreatedAt","UpdatedAt"]},{"name":"ROLE","headers":["RoleID","NamaRole","Kategori","Keterangan","JumlahUser","Aktif"]},{"name":"HAK_AKSES","headers":["HakAksesID","RoleID","MenuID","Create","Read","Update","Delete","Approve","Export","Import"]},{"name":"MENU","headers":["MenuID","ParentID","NamaMenu","Icon","URL","Urutan","Status"]},{"name":"RAPOR_PENDIDIKAN","headers":["RaporMutuID","Tahun","Jenjang","KodeIndikator","NamaIndikator","SkorCapaian","LabelCapaian","Kategori","SkorTahunLalu","DeltaPerubahan","RekomendasiPBD","UpdatedAt"]},{"name":"JADWAL_UJIAN","headers":["JadwalUjianID","UjianID","NamaUjian","Mapel","Kelas","Tanggal","JamMulai","JamSelesai","Ruang","Proktor","Token","Status","CreatedAt"]},{"name":"E_MONEY","headers":["EMoneyID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","JenisTransaksi","Masuk","Keluar","SaldoSebelumnya","SaldoAkhir","Merchant_Kantin","Keterangan","Petugas","Status","CreatedAt"]},{"name":"RKAS","headers":["RkasID","TahunAjaran","KodeKegiatan","Program","NamaKegiatan","SumberDana","KategoriBelanja","Volume","Satuan","HargaSatuan","JumlahAnggaran","Realisasi","SisaAnggaran","Triwulan","PenanggungJawab","Status","CreatedAt"]},{"name":"PENDAPATAN","headers":["PendapatanID","Tanggal","SumberDana","Kategori","Uraian","Nominal","MetodePembayaran","NoBukti","PenanggungJawab","Keterangan","Status","CreatedAt"]},{"name":"HONORARIUM","headers":["HonorID","PeriodeBulan","TahunAjaran","GuruID","NIP","NamaGuru","Jabatan","JamMengajar","TarifPerJam","Tunjangan","Potongan","TotalDiterima","StatusBayar","TanggalBayar","MetodeBayar","Keterangan","CreatedAt"]},{"name":"PIP","headers":["PipID","JenisProgram","SiswaID","NISN","NamaSiswa","Kelas","NomorKartu","BankPenyalur","NoRekening","Tahap_Periode","NominalBantuan","TanggalCair","StatusPenyaluran","BuktiUrl","Keterangan","CreatedAt"]},{"name":"SANTUNAN_LOG","headers":["SantunanID","BantuanID","Tanggal","TanggalPenyaluran","TahunAjaran","Semester","KategoriProgram","JenisBantuan","KategoriPenerima","SiswaID","NoPDKT","NISN","NamaSiswa","Kelas","Kelurahan","StatusYatim","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","TahapPeriode","Nominal","BentukBantuan","Donatur_Sumber","SumberDana_Donatur","Penyalur","BuktiUrl","BuktiPenyaluranUrl","Keterangan","Status","StatusPenyaluran","CreatedAt"]},{"name":"MPLS","headers":["MplsID","KategoriMPLS","Tanggal","Waktu","JudulKegiatan_Materi","Narasumber_Pembina","Gugus_Kelompok","SiswaID","NISN","NamaSiswa","StatusKehadiran","SkorEvaluasi","LampiranUrl","Keterangan","Status","CreatedAt"]},{"name":"TATA_TERTIB","headers":["AturanID","Kategori","Pasal_Kode","UraianAturan","TingkatPelanggaran","PoinSanksi","TindakLanjut","Status","UpdatedAt"]},{"name":"MUTASI_SISWA","headers":["MutasiID","TanggalMutasi","JenisMutasi","SiswaID","NISN","NamaSiswa","KelasAsal","SekolahAsal_Tujuan","NoSuratPindah","AlasanMutasi","Status","Petugas","CreatedAt"]},{"name":"SARPRAS_RUANGAN","headers":["RuanganID","KodeRuang","NamaRuang","Gedung_Lantai","LuasM2","Kapasitas","Kondisi","PenanggungJawab","FotoUrl","Keterangan","Status","CreatedAt"]},{"name":"SARPRAS_USULAN","headers":["UsulanID","Tanggal","Jenis","NamaBarang","Kategori","Jumlah","Satuan","EstimasiHarga","TotalEstimasi","UnitPengusul","Prioritas","AlasanKebutuhan","StatusPersetujuan","DisetujuiOleh","CreatedAt"]},{"name":"PERPUS_PERMINTAAN","headers":["PermintaanID","TanggalAjuan","PemohonID","NamaPemohon","KelasOrUnit","BukuID","JudulBuku","KodeDDC","TanggalDibutuhkan","Status","Petugas","Catatan","CreatedAt"]},{"name":"BUKU_DIGITAL","headers":["EbookID","KodeDDC","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","Jenjang","FormatFile","FileUrl","CoverUrl","JumlahBaca","Status","CreatedAt"]},{"name":"GURU_ARSIP","headers":["ArsipID","GuruID","NIP","NamaGuru","JudulDokumen","Kategori","TahunAjaran","Semester","FileUrl","Keterangan","TanggalUpload","Status"]},{"name":"GURU_WALI","headers":["BinaanID","TahunAjaran","GuruID","NamaGuruWali","SiswaID","NISN","NamaSiswa","Kelas","TopikBimbingan","CatatanPerkembangan","TanggalBimbingan","Status"]},{"name":"UKS_REKAM_MEDIS","headers":["RekamMedisID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","Keluhan","SuhuTubuh","Tensi","DiagnosaAwal","Tindakan","ObatDiberikan","Petugas","Status","CreatedAt"]},{"name":"UKS_STOK_OBAT","headers":["ObatID","KodeObat","NamaObat","Kategori","Stok","Satuan","MinimalStok","TanggalKadaluarsa","LokasiSimpan","Status","UpdatedAt"]},{"name":"UKS_RUJUKAN_PUSKESMAS","headers":["RujukanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KeluhanUtama","TindakanAwal","TujuanFaskes","NamaPendamping","KontakOrtu","Status","CreatedAt"]},{"name":"PIKET_GURU","headers":["PiketGuruID","Hari","Tanggal","GuruID","NamaGuru","LokasiPos","Shift_Jam","StatusHadir","CatatanKejadian","CreatedAt"]},{"name":"PIKET_SISWA","headers":["PiketSiswaID","Hari","Kelas","SiswaID","NamaSiswa","TugasPiket","Keterangan","Status","CreatedAt"]},{"name":"BUKU_TAMU_GERBANG","headers":["TamuID","Tanggal","JamMasuk","JamKeluar","NamaTamu","Instansi_Alamat","NoHP","BertemuDengan","Keperluan","PetugasPiket","Foto_TTD","Status","CreatedAt"]},{"name":"SURAT_PENGAJUAN","headers":["PengajuanID","TanggalPengajuan","PemohonID","NamaPemohon","Peran","Kelas","JenisSurat","Keperluan","DataPendukungJSON","StatusPengajuan","NomorSuratTerbit","FileSuratUrl","DiprosesOleh","Catatan","CreatedAt"]},{"name":"TEMPLATE_SURAT","headers":["TemplateID","KodeTemplate","NamaTemplate","Kategori","IsiTemplateHTML","Variabel","Status","UpdatedAt"]},{"name":"TURNAMEN_EDUKATIF","headers":["TurnamenID","NamaTurnamen","Kategori","Tanggal","Babak","PesertaA","PesertaB","SkorA","SkorB","Pemenang","PiagamUrl","Status","CreatedAt"]},{"name":"KAHOOT_LIVE","headers":["RoomID","PinRoom","JudulKuis","Mapel","Host","SoalJSON","JumlahPeserta","PeringkatJSON","StatusRoom","CreatedAt"]},{"name":"GAME_EDUKATIF_SKOR","headers":["SkorID","NamaGame","Kategori","SiswaID","NamaSiswa","Kelas","Skor","Level","WaktuDetik","Tanggal","CreatedAt"]},{"name":"WEB_DOWNLOADS","headers":["DownloadID","Judul","Kategori","Deskripsi","FileUrl","UkuranFile","TanggalUpload","JumlahUnduhan","Status"]},{"name":"WEB_GALLERY","headers":["GaleriID","JudulFoto","Kategori","Deskripsi","ImageUrl","TanggalKegiatan","Fotografer","Status"]},{"name":"BEL_SEKOLAH","headers":["BelID","Hari","Jam","NamaSesi","TipeSuara","TeksPengumumanTTS","AudioUrl","Aktif","CreatedAt"]},{"name":"BACKUP_LOG","headers":["BackupID","Tanggal","Waktu","TipeOperasi","CakupanSheet","JumlahRecord","UkuranFile","Pelaku","Status","Keterangan"]},{"name":"PROGRAM_KERJA_OSIS","headers":["ProkerID","TahunAjaran","NamaKegiatan","BidangSekbid","TanggalPelaksanaan","AnggaranDiajukan","RealisasiAnggaran","PenanggungJawab","LPJUrl","Status","CreatedAt"]},{"name":"UKS_PEMERIKSAAN_FASILITAS","headers":["PemeriksaanID","Tanggal","LokasiUKS","ChecklistKebersihan","KelengkapanAlat","KetersediaanAir","KondisiKasur_Tandu","PetugasPemeriksa","Temuan","TindakLanjut","Status","CreatedAt"]},{"name":"KOPERASI_KATALOG","headers":["ProdukID","KodeProduk","NamaProduk","Kategori","Ukuran_Atribut","HargaBeli","HargaJual","Stok","Satuan","Supplier","Status","UpdatedAt"]},{"name":"KOPERASI_SIMPAN_PINJAM","headers":["SimpanPinjamID","Tanggal","GuruID","NamaGuru","JenisTransaksi","SimpananPokok","SimpananWajib","PinjamanPokok","AngsuranKe","Nominal","SisaPinjaman","Status","Petugas","CreatedAt"]},{"name":"KANTIN_MENU","headers":["MenuID","KodeMenu","NamaStan","NamaMenu","Kategori","Harga","StokHarian","Satuan","StatusHalal_Sehat","Status","UpdatedAt"]},{"name":"RAPAT_PRESENSI","headers":["PresensiRapatID","RapatID","Tanggal","JudulRapat","PesertaID","NamaPeserta","Jabatan","StatusHadir","WaktuHadir","TandaTanganUrl","Catatan","CreatedAt"]},{"name":"KOMITE_ASPIRASI","headers":["AspirasiID","Tanggal","NamaOrtu_Masyarakat","NamaSiswa","Kelas","Kategori","TopikAspirasi","Usulan_Masukan","TanggapanKomite","StatusTindakLanjut","CreatedAt"]},{"name":"ANTRIAN_LOKET","headers":["LoketID","KodeLayanan","NamaLayanan","NomorLoket","NamaPetugas","Deskripsi","StatusLoket","PengaturanSuaraTTS","UpdatedAt"]},{"name":"PENJAMINAN_MUTU_AUDIT","headers":["AuditMutuID","TahunAjaran","StandarSNP","AspekEDS","SkorEDS","TemuanAudit","AkarMasalah","RekomendasiPerbaikan","Auditor","TanggalAudit","Status"]},{"name":"SARPRAS_PEMERIKSAAN","headers":["PemeriksaanSarprasID","Tanggal","RuanganID","NamaRuangan","BarangID","NamaBarang","KondisiFisik","Kelayakan","Pemeriksa","CatatanTemuan","StatusTindakLanjut","CreatedAt"]},{"name":"SARPRAS_PENGADAAN","headers":["PengadaanID","Tanggal","UsulanID","NamaBarang","Kategori","Jumlah","Satuan","HargaSatuan","TotalBiaya","SumberDana","Vendor_Toko","NoFaktur_PO","StatusPengadaan","PenanggungJawab","CreatedAt"]},{"name":"JENIS_UJIAN","headers":["JenisUjianID","Kode","NamaJenisUjian","BobotNilai","MinimalKKM","DurasiDefaultMenit","Keterangan","Status"]},{"name":"PENGUMUMAN_KELUARGA","headers":["PengumumanKeluargaID","Tanggal","Judul","TargetKelas_Siswa","IsiPesan","Kategori","KirimWhatsApp","Pengirim","Status","CreatedAt"]},{"name":"CATATAN_KHUSUS_SISWA","headers":["CatatanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KategoriCatatan","UraianCatatan","TindakLanjut","Pencatat","SifatRahasia","CreatedAt"]},{"name":"ALAT_POLLING","headers":["PollingID","Tanggal","Pertanyaan","OpsiJSON","TotalPemilih","Kelas","Pembuat","Status","CreatedAt"]},{"name":"BERKAS_KEUANGAN","headers":["BerkasID","NomorBerkas","NamaBerkas","Kategori","TahunAnggaran","TanggalUpload","DiunggahOleh","FileUrl","FileSize","Status","Keterangan","CreatedAt"]},{"name":"EKSKUL_JADWAL","headers":["JadwalEkskulID","KodeEkskul","NamaEkskul","Hari","Tanggal","WaktuMulai","WaktuSelesai","Tempat","Pembina","MateriKegiatan","Status","Keterangan","CreatedAt"]},{"name":"ELEARNING_KUIS","headers":["KuisID","Tipe","Judul","Mapel","Kelas","Guru","DurasiMenit","SoalJSON","JumlahSoal","SkorTertinggi","Status","CreatedAt"]},{"name":"PERPUS_ANGGOTA","headers":["AnggotaPerpusID","NoKartuPerpus","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","TanggalDaftar","MasaBerlaku","Status","CreatedAt"]},{"name":"KODE_DDC","headers":["KodeDDC","RentangKelas","NamaKlasifikasi","SubBidang","LokasiRak","Keterangan","Status"]},{"name":"KALENDER_KEGIATAN","headers":["KegiatanID","Tanggal","TanggalSelesai","Judul","Kategori","Lokasi","PenanggungJawab","Status","Keterangan","CreatedAt"]},{"name":"WEB_FAQ","headers":["FaqID","Kategori","Pertanyaan","Jawaban","Urutan","Status","UpdatedAt"]},{"name":"RIWAYAT_GENERATOR","headers":["WAKTU","JENIS","JENJANG","KELAS","SEMESTER","MAPEL","JUMLAH","STATUS","CATATAN"]},{"name":"Penilaian_Non_Dapodik","headers":["Timestamp","Nama Pengisi","Kelas","Nama Siswa","NIS/ID Siswa","Kelurahan","Status","Kedisiplinan","Tanggung Jawab","Kesantunan","Etika","Integritas","Kerja Sama","Partisipasi","Kerapian","Kebersihan","Kreativitas","Inovasi","Pengembangan Diri","Kepemimpinan","Kemandirian","Empati","Toleransi","Komunikasi","Ketekunan","Religiusitas","Nasionalisme","Kejujuran","Inisiatif","Kepercayaan Diri","Pengendalian Diri","Sportivitas","Peduli Lingkungan","Gotong Royong","Adaptabilitas","Manajemen Waktu","Literasi Digital","Skor Mentah Aspek","Karakter & Etika (15%)","Disiplin & Kemandirian (10%)","Sosial & Kepemimpinan (5%)","Kreativitas & Pengembangan (5%)","Nilai Aspek (100)","Nilai Kehadiran","Nilai Tabungan","Nilai Keuangan (100)","Nilai Keseluruhan","Predikat Akhir","Rangking","Catatan Tambahan"]}];
    
    var createdCount = 0;
    var updatedCount = 0;
    schemas.forEach(function(schema) {
      var sheet = getSheetCaseInsensitive_(ss, schema.name);
      if (!sheet) {
        sheet = ss.insertSheet(schema.name);
        sheet.appendRow(schema.headers);
        sheet.getRange(1, 1, 1, schema.headers.length)
          .setFontWeight('bold')
          .setBackground('#1e293b')
          .setFontColor('#ffffff');
        sheet.setFrozenRows(1);
        try { sheet.autoResizeColumns(1, Math.min(schema.headers.length, 25)); } catch(e) {}
        createdCount++;
      } else {
        // Ensure header integrity (jika sheet sudah ada tapi baris 1 kosong / belum ada header)
        var existingCols = sheet.getLastColumn();
        var existingRows = sheet.getLastRow();
        if (existingCols === 0 || existingRows === 0) {
          sheet.appendRow(schema.headers);
          sheet.getRange(1, 1, 1, schema.headers.length)
            .setFontWeight('bold')
            .setBackground('#1e293b')
            .setFontColor('#ffffff');
          sheet.setFrozenRows(1);
        } else {
          // Periksa apakah baris 1 sudah berisi header
          var firstRowVals = sheet.getRange(1, 1, 1, Math.max(existingCols, schema.headers.length)).getValues()[0];
          var hasValidHeader = firstRowVals.some(function(v) { return v && String(v).trim() !== ''; });
          if (!hasValidHeader) {
            sheet.getRange(1, 1, 1, schema.headers.length).setValues([schema.headers]);
            sheet.getRange(1, 1, 1, schema.headers.length)
              .setFontWeight('bold')
              .setBackground('#1e293b')
              .setFontColor('#ffffff');
            sheet.setFrozenRows(1);
          } else {
            // Periksa dan lengkapi kolom header baru dari skema resmi jika belum ada di baris 1
            var currentHeadersUpper = firstRowVals.map(function(h) { return String(h || '').toUpperCase().trim(); });
            var missingOfficial = schema.headers.filter(function(h) {
              return currentHeadersUpper.indexOf(String(h).toUpperCase().trim()) === -1;
            });
            if (missingOfficial.length > 0) {
              var startCol = sheet.getLastColumn() + 1;
              sheet.getRange(1, startCol, 1, missingOfficial.length).setValues([missingOfficial]);
              sheet.getRange(1, startCol, 1, missingOfficial.length)
                .setFontWeight('bold')
                .setBackground('#1e293b')
                .setFontColor('#ffffff');
            }
          }
        }
        updatedCount++;
      }
    });

    // Clean default Sheet1 if exists and other sheets present
    var defaultSheet = ss.getSheetByName('Sheet1');
    if (defaultSheet && ss.getSheets().length > 1) {
      try { ss.deleteSheet(defaultSheet); } catch(e) {}
    }

    logAudit('SYSTEM', 'INIT_DATABASE', 'Inisialisasi ' + createdCount + ' sheet baru dari total ' + schemas.length + ' sheet.');
    return { 
      status: 'success', 
      success: true, 
      message: 'Inisialisasi ' + schemas.length + ' Sheet Master Database Berhasil! Total sheet terverifikasi: ' + schemas.length, 
      total: schemas.length, 
      created: createdCount, 
      updated: updatedCount 
    };
  } catch (err) {
    return { status: 'error', success: false, message: 'Gagal inisialisasi ' + schemas.length + ' sheet: ' + err.toString() };
  }
}

// ============================================================================
// FUNGSI ALIAS & KOMPATIBILITAS MUNDUR (BACKWARD COMPATIBILITY)
// ----------------------------------------------------------------------------
// Catatan Arsitektur:
// 1. initialize137SheetsDatabase() adalah fungsi UTAMA resmi untuk membuat seluruh 158 sheet master.
// 2. initialize88SheetsDatabase() dan initialize84SheetsDatabase() adalah fungsi ALIAS
//    dari versi sebelumnya agar tidak memutus integrasi script lama/webhook,
//    dan di dalamnya 100% otomatis memanggil initialize137SheetsDatabase().
// 3. setupMasterDatabase() dan setup() juga merupakan alias yang memanggil initialize137SheetsDatabase().
// ============================================================================
function initialize88SheetsDatabase(idOptional) {
  return initialize137SheetsDatabase(idOptional);
}

function initialize84SheetsDatabase(idOptional) {
  return initialize137SheetsDatabase(idOptional);
}

function setupMasterDatabase(idOptional) {
  return initialize137SheetsDatabase(idOptional);
}

function setup(idOptional) {
  return initialize137SheetsDatabase(idOptional);
}

/**
 * Otomatisasi Pembuatan & Penataan 24 Sub-Folder Master Google Drive
 * Termasuk Hierarki Lengkap Modul K13 & Silabus (Paket -> Kelas -> Mapel) pada Folder 11
 */
function setupDriveFolders(payload) {
  try {
    var root = null;
    var rawId = payload && (payload.folderId || payload.folderName || "");
    var targetFolderId = (rawId && String(rawId).trim().length >= 20) ? String(rawId).trim() : "13W6zz_g_nN-zGJdbquP4H4NvXrZZLk0j";
    
    if (targetFolderId && targetFolderId !== "BERKAS_SISWA_MASTER") {
      try {
        root = DriveApp.getFolderById(targetFolderId);
      } catch (e) {
        root = null;
      }
    }
    if (!root) {
      try {
        root = DriveApp.getFolderById("13W6zz_g_nN-zGJdbquP4H4NvXrZZLk0j");
      } catch (e) {
        root = null;
      }
    }
    if (!root) {
      var rootFolderName = (payload && payload.folderName && payload.folderName.length < 30) ? payload.folderName : "BERKAS_SISWA_MASTER";
      var folders = DriveApp.getFoldersByName(rootFolderName);
      if (folders.hasNext()) {
        root = folders.next();
      } else {
        root = DriveApp.createFolder(rootFolderName);
        try {
          root.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        } catch (e) {}
      }
    }

    function getSub(parent, name) {
      if (!name || !String(name).trim()) return parent;
      var cleanName = String(name).trim();
      var iter = parent.getFoldersByName(cleanName);
      if (iter.hasNext()) return iter.next();
      var created = parent.createFolder(cleanName);
      try {
        created.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (e) {}
      return created;
    }

    var standardFolders = [
      { name: "01_BERKAS_SISWA_AKTIF", desc: "Berkas pokok siswa (Akta Kelahiran, KK, KTP Ortu, KIA, Ijazah Asal, NISN per folder siswa)" },
      { name: "02_PAS_FOTO_SISWA", desc: "Pas Foto Formal 3x4 / 4x6 Background Merah/Biru Siswa" },
      { name: "03_PRESTASI_DAN_SERTIFIKAT_SISWA", desc: "Piagam Penghargaan, Sertifikat Lomba, Kejuaraan & Portofolio Siswa" },
      { name: "04_BERKAS_GURU_DAN_GTK", desc: "Berkas Pendidik & Tenaga Kependidikan (KTP, KK, Ijazah S1/S2, Sertifikat Pendidik per Guru)" },
      { name: "05_SK_DAN_DOKUMEN_KEPEGAWAIAN", desc: "SK Pengangkatan Yayasan/Dinas, SK Pembagian Tugas Mengajar, Surat Tugas & SPPD" },
      { name: "06_SPMB_PENDAFTARAN_DAN_VERIFIKASI", desc: "Berkas Pendaftar Calon Siswa Baru / PPDB Online & Bukti Verifikasi Berkas" },
      { name: "07_AKADEMIK_DAN_PERANGKAT_AJAR", desc: "Kalender Pendidikan, Capaian Pembelajaran CP/ATP, Modul Ajar, Silabus, RPP & Jadwal Pelajaran" },
      { name: "08_PRESENSI_SURAT_IZIN_DAN_CUTI", desc: "Surat Keterangan Sakit Dokter Siswa, Surat Izin Dispensasi, Surat Cuti Guru & Rekap Presensi" },
      { name: "09_CBT_BANK_SOAL_DAN_ASESMEN", desc: "Naskah Ujian, Bank Soal CBT, Kisi-kisi, Rubrik Penilaian, Kartu Soal & Berita Acara Ujian" },
      { name: "10_TUGAS_DAN_LEMBAR_KERJA_SISWA", desc: "Portofolio Tugas Siswa, LKPD Digital, Hasil Proyek P5 & Karya Belajar" },
      { name: "11_MATERI_DAN_MODUL_DIGITAL", desc: "Modul Pembelajaran Mandiri, E-Book Bahan Ajar, Video Pembelajaran & Presentasi Slide Guru" },
      { name: "12_RAPOR_DAN_LEGER_NILAI", desc: "Arsip E-Rapor Semester, Leger Nilai Hasil Belajar, Surat Keterangan Lulus SKL & Ijazah" },
      { name: "13_KEUANGAN_KWITANSI_DAN_BUKTI_BAYAR", desc: "Foto Bukti Transfer Pembayaran SPP/Iuran, Kwitansi Kasir Digital, Struk Pembayaran Siswa" },
      { name: "14_KAS_PENGELUARAN_DAN_BOS", desc: "Nota Belanja Operasional, Kwitansi Pengeluaran Kas, Laporan Pertanggungjawaban BOS/BOP" },
      { name: "15_TABUNGAN_SISWA_DAN_MUTASI", desc: "Buku Rekening Tabungan Digital, Slip Setoran & Penarikan Tabungan Siswa" },
      { name: "16_BK_DAN_KEDISIPLINAN_SISWA", desc: "Catatan Konseling Bimbingan Siswa, Surat Panggilan Orang Tua, Berita Acara Mediasi & Kasus" },
      { name: "17_SARANA_PRASARANA_DAN_ASET", desc: "Foto Fisik Gedung/Ruangan, Foto Inventaris Aset Barang, Berita Acara Pemeliharaan & Perbaikan" },
      { name: "18_PERSURATAN_DAN_ARSIP_TU", desc: "Scan Surat Masuk Dinas/Instansi, Arsip Surat Keluar Resmi Sekolah & Surat Rekomendasi" },
      { name: "19_PERPUSTAKAAN_DIGITAL_DAN_EBOOK", desc: "Cover Buku Pelajaran/Novel, File E-Book Perpustakaan, Form Peminjaman & Bebas Pustaka" },
      { name: "20_EKSKUL_DAN_DOKUMENTASI_KEGIATAN", desc: "Foto & Video Dokumentasi Upacara, Kegiatan Ekstrakurikuler, Lomba, Pentas Seni & Event Sekolah" },
      { name: "21_MADING_BERITA_DAN_BANNER_WEB", desc: "Banner Pengumuman, Majalah Dinding Digital, Foto Berita Portal Publik & Desain Logo" },
      { name: "22_AKREDITASI_DAN_DOKUMEN_LEMBAGA", desc: "Dokumen 4 Komponen Akreditasi IASP / BAN-S/M, Izin Operasional, NPSN, NPWP & Sertifikat Akreditasi" },
      { name: "23_BACKUP_DATABASE_DAN_LOG_SISTEM", desc: "File Backup JSON & Excel Master Database, Log Audit & Cadangan Sistem" },
      { name: "24_FOTO_DAN_ILUSTRASI_SOAL_CBT", desc: "Gambar ilustrasi soal CBT, grafik, diagram ujian dan media asesmen" }
    ];

    var createdList = [];
    var folder11Ref = null;

    for (var i = 0; i < standardFolders.length; i++) {
      var item = standardFolders[i];
      var f = getSub(root, item.name);
      if (item.name.indexOf("11_MATERI_DAN_MODUL_DIGITAL") !== -1) {
        folder11Ref = f;
      }
      createdList.push({
        name: item.name,
        desc: item.desc,
        id: f.getId(),
        url: f.getUrl()
      });
    }

    // Jika Folder 11 memiliki ID khusus (1xaf825icvAaXO7T1YtxjbWQQw-sud_t0), sinkronkan juga langsung ke sana
    if (!folder11Ref) {
      try {
        folder11Ref = DriveApp.getFolderById("1xaf825icvAaXO7T1YtxjbWQQw-sud_t0");
      } catch (e) {}
    }

    // Struktur Silabus Lengkap (Paket -> Kelas -> Mata Pelajaran)
    var silabusHierarchy = {
      "PAKET A (SD)": {
        "A4 (Kelas 4)": [
          "PAI - Pendidikan Agama Islam",
          "BIN - Bahasa Indonesia",
          "MTK - Matematika",
          "IPA - Ilmu Pengetahuan Alam",
          "IPS - Ilmu Pengetahuan Sosial",
          "PPKn - PPKn",
          "BAR - Bahasa Arab"
        ],
        "A5 (Kelas 5)": [
          "PAI - Pendidikan Agama Islam",
          "BIN - Bahasa Indonesia",
          "MTK - Matematika",
          "IPA - Ilmu Pengetahuan Alam",
          "IPS - Ilmu Pengetahuan Sosial",
          "PPKn - PPKn",
          "BAR - Bahasa Arab"
        ],
        "A6 (Kelas 6)": [
          "PAI - Pendidikan Agama Islam",
          "BIN - Bahasa Indonesia",
          "MTK - Matematika",
          "IPA - Ilmu Pengetahuan Alam",
          "IPS - Ilmu Pengetahuan Sosial",
          "PPKn - PPKn"
        ]
      },
      "PAKET B (SMP)": {
        "B7 (Kelas 7)": [
          "PAI - Pendidikan Agama Islam",
          "BIN - Bahasa Indonesia",
          "BIG - Bahasa Inggris",
          "MTK - Matematika",
          "IPA - Ilmu Pengetahuan Alam",
          "IPS - Ilmu Pengetahuan Sosial",
          "PPKn - PPKn"
        ],
        "B8 (Kelas 8)": [
          "PAI - Pendidikan Agama Islam",
          "BIN - Bahasa Indonesia",
          "BIG - Bahasa Inggris",
          "MTK - Matematika",
          "IPA - Ilmu Pengetahuan Alam",
          "IPS - Ilmu Pengetahuan Sosial",
          "PPKn - PPKn"
        ],
        "B9 (Kelas 9)": [
          "PAI - Pendidikan Agama Islam",
          "BIN - Bahasa Indonesia",
          "BIG - Bahasa Inggris",
          "MTK - Matematika",
          "IPA - Ilmu Pengetahuan Alam",
          "IPS - Ilmu Pengetahuan Sosial",
          "PPKn - PPKn"
        ]
      },
      "PAKET C (SMA)": {
        "C10 (Kelas 10)": [
          "BIN - Bahasa Indonesia",
          "BIG - Bahasa Inggris",
          "MTK - Matematika",
          "EKO - Ekonomi",
          "GEO - Geografi",
          "SOS - Sosiologi",
          "SJI - Sejarah Indonesia",
          "SJP - Sejarah Peminatan",
          "PPKn - PPKn",
          "PAI - Pendidikan Agama Islam"
        ],
        "C11 (Kelas 11)": [
          "BIN - Bahasa Indonesia",
          "BIG - Bahasa Inggris",
          "MTK - Matematika",
          "EKO - Ekonomi",
          "GEO - Geografi",
          "SOS - Sosiologi",
          "SJI - Sejarah Indonesia",
          "SJP - Sejarah Peminatan",
          "PPKn - PPKn",
          "PAI - Pendidikan Agama Islam"
        ],
        "C12 (Kelas 12)": [
          "BIN - Bahasa Indonesia",
          "BIG - Bahasa Inggris",
          "MTK - Matematika",
          "MTKP - Matematika Peminatan",
          "EKO - Ekonomi",
          "GEO - Geografi",
          "SOS - Sosiologi",
          "SJI - Sejarah Indonesia",
          "SJP - Sejarah Peminatan",
          "PPKn - PPKn"
        ]
      }
    };

    var subFolderModulCount = 0;
    if (folder11Ref) {
      for (var paketKey in silabusHierarchy) {
        var paketFolder = getSub(folder11Ref, paketKey);
        var kelasObj = silabusHierarchy[paketKey];
        for (var kelasKey in kelasObj) {
          var kelasFolder = getSub(paketFolder, kelasKey);
          var mapelArr = kelasObj[kelasKey];
          for (var m = 0; m < mapelArr.length; m++) {
            getSub(kelasFolder, mapelArr[m]);
            subFolderModulCount++;
          }
        }
      }
    }

    return {
      success: true,
      status: 'success',
      rootName: root.getName(),
      rootUrl: root.getUrl(),
      rootId: root.getId(),
      folders: createdList,
      totalSubFoldersCreated: createdList.length + subFolderModulCount,
      subFolderModulCount: subFolderModulCount,
      message: "Sukses! 24 Struktur Sub-Folder Master Google Drive & " + subFolderModulCount + " Sub-Folder Modul Digital (Paket > Kelas > Mapel) berhasil dibuat & tertata rapi."
    };
  } catch (err) {
    return {
      success: false,
      status: 'error',
      error: "Gagal membuat struktur folder di Google Drive: " + err.toString()
    };
  }
}
function setupFolders(payload) { return setupDriveFolders(payload); }

/**
 * Menjamin kolom riwayat tahunan (2023, 2024, 2025, 2026, 2027+) selalu berada di ujung kanan Sheet SISWA
 * tanpa menyisipkan atau menggeser posisi kolom lama.
 */
function ensureSiswaAnnualYearHeaders_(sheet, records) {
  if (!sheet) return [];
  var lastCol = sheet.getLastColumn();
  var headers = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  if (!headers || headers.length === 0) return headers;

  var baseYears = ['2023', '2024', '2025', '2026', '2027'];
  var yearMap = {};
  for (var bi = 0; bi < baseYears.length; bi++) {
    yearMap[baseYears[bi]] = true;
  }
  if (Array.isArray(records)) {
    for (var ri = 0; ri < Math.min(records.length, 30); ri++) {
      var rec = records[ri];
      if (!rec || typeof rec !== 'object') continue;
      var recKeys = Object.keys(rec);
      for (var ki = 0; ki < recKeys.length; ki++) {
        var kStr = String(recKeys[ki] || '').trim();
        if (/^20\d{2}$/.test(kStr)) {
          yearMap[kStr] = true;
        }
      }
    }
  }

  var existingHeaderMap = {};
  for (var hi = 0; hi < headers.length; hi++) {
    var hNorm = String(headers[hi] || '').trim();
    if (hNorm) existingHeaderMap[hNorm.toLowerCase()] = true;
  }

  var desiredYears = Object.keys(yearMap).sort(function(a, b) { return Number(a) - Number(b); });
  var missingYears = [];
  for (var di = 0; di < desiredYears.length; di++) {
    var yr = desiredYears[di];
    var taAlt = yr + '/' + (Number(yr) + 1);
    if (!existingHeaderMap[yr] && !existingHeaderMap[taAlt] && !existingHeaderMap['status_' + yr]) {
      missingYears.push(yr);
    }
  }

  if (missingYears.length > 0) {
    var startCol = sheet.getLastColumn() + 1;
    var rangeNew = sheet.getRange(1, startCol, 1, missingYears.length);
    var textFmts = [missingYears.map(function() { return '@'; })];
    rangeNew.setNumberFormats(textFmts);
    rangeNew.setValues([missingYears]);
    rangeNew
      .setFontWeight('bold')
      .setBackground('#1e293b')
      .setFontColor('#ffffff');
    headers = headers.concat(missingYears);
  }
  return headers;
}

/**
 * Universal Helper Top-Level for resolving values from record with flexible header mapping
 */
function resolveRowValue(record, header) {
  if (!record || typeof record !== 'object') return '';
  var rawVal = '';
  var headerStr = String(header || '').trim();

  if (record[header] !== undefined && record[header] !== null) {
    var v = record[header];
    rawVal = typeof v === 'object' ? JSON.stringify(v) : String(v);
  } else if (headerStr && record[headerStr] !== undefined && record[headerStr] !== null) {
    var vStr = record[headerStr];
    rawVal = typeof vStr === 'object' ? JSON.stringify(vStr) : String(vStr);
  } else {
    if (/^20\d{2}$/.test(headerStr)) {
      var taHeader = headerStr + '/' + (Number(headerStr) + 1);
      var altYearVal = record[taHeader] !== undefined ? record[taHeader] : record['Status_' + headerStr];
      if (altYearVal !== undefined && altYearVal !== null) {
        rawVal = String(altYearVal);
      }
    }
    var cleanH = String(header).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!rawVal) {
      var keys = Object.keys(record);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (k.toLowerCase().replace(/[^a-z0-9]/g, '') === cleanH) {
          var val = record[k];
          rawVal = (val !== undefined && val !== null) ? (typeof val === 'object' ? JSON.stringify(val) : String(val)) : '';
          break;
        }
      }
    }
    if (!rawVal) {
      if (cleanH === 'namabiaya' || cleanH === 'namapos' || cleanH === 'posbiaya') {
        var nb = record.NamaBiaya || record.namaBiaya || record.nama || record.namaPos || record.posBiaya;
        if (nb) rawVal = String(nb);
      } else if (cleanH === 'kodebiaya' || cleanH === 'kode') {
        var kb = record.KodeBiaya || record.kodeBiaya || record.kode || record.id || record.BiayaID;
        if (kb) rawVal = String(kb);
      } else if (cleanH === 'biayaid' || cleanH === 'idbiaya') {
        var bid = record.BiayaID || record.biayaId || record.id;
        if (bid) rawVal = String(bid);
      } else if (cleanH === 'targetkelas' || cleanH === 'target') {
        var tk = record.Target_Kelas || record.targetKelas || record.kelasNama || record.kelas;
        if (tk) rawVal = String(tk);
      } else if (cleanH === 'namasiswa' || cleanH === 'studentname') {
        var ns = record.NamaSiswa || record.namaSiswa || record.studentName || record.NamaLengkap || record.namaLengkap || record.nama || record.Nama || record.name;
        if (ns) rawVal = String(ns);
      } else if (cleanH === 'nama' || cleanH === 'namalengkap' || cleanH === 'name') {
        var n = record.NamaLengkap || record.namaLengkap || record.NamaSiswa || record.namaSiswa || record.nama || record.Nama || record.name;
        if (n) rawVal = String(n);
      } else if (cleanH === 'tagihanid' || cleanH === 'idtagihan') {
        var tid = record.TagihanID || record.tagihanId || record.id || record.ID;
        if (tid) rawVal = String(tid);
      } else if (cleanH === 'pembayaranid' || cleanH === 'idpembayaran') {
        var pid = record.PembayaranID || record.pembayaranId || record.id || record.ID;
        if (pid) rawVal = String(pid);
      } else if (cleanH === 'invoiceid' || cleanH === 'idinvoice' || cleanH === 'nokwitansi') {
        var invId = record.InvoiceID || record.invoiceId || record.id || record.ID;
        if (invId) rawVal = String(invId);
      } else if (cleanH === 'tabunganid' || cleanH === 'idtabungan') {
        var tabId = record.TabunganID || record.tabunganId || record.id || record.ID;
        if (tabId) rawVal = String(tabId);
      } else if (cleanH === 'kasid' || cleanH === 'idkas') {
        var kId = record.KasID || record.kasId || record.id || record.ID;
        if (kId) rawVal = String(kId);
      } else if (cleanH === 'totaltagihan') {
        var tt = record.TotalTagihan !== undefined ? record.TotalTagihan : (record.totalTagihan !== undefined ? record.totalTagihan : record.nominal);
        if (tt !== undefined && tt !== null) rawVal = String(tt);
      } else if (cleanH === 'totalbayar') {
        var tb = record.TotalBayar !== undefined ? record.TotalBayar : (record.totalBayar !== undefined ? record.totalBayar : record.paidAmount);
        if (tb !== undefined && tb !== null) rawVal = String(tb);
      } else if (cleanH === 'sisatagihan') {
        var st = record.SisaTagihan !== undefined ? record.SisaTagihan : (record.sisaTagihan !== undefined ? record.sisaTagihan : record.remainingAmount);
        if (st !== undefined && st !== null) rawVal = String(st);
      } else if (cleanH === 'saldosebelumnya') {
        var sPrev = record.SaldoSebelumnya !== undefined ? record.SaldoSebelumnya : record.saldoSebelumnya;
        if (sPrev !== undefined && sPrev !== null) rawVal = String(sPrev);
      } else if (cleanH === 'saldoakhir') {
        var sAfter = record.SaldoAkhir !== undefined ? record.SaldoAkhir : (record.saldoAkhir !== undefined ? record.saldoAkhir : (record.saldoSesudahnya !== undefined ? record.saldoSesudahnya : record.saldo));
        if (sAfter !== undefined && sAfter !== null) rawVal = String(sAfter);
      } else if (cleanH === 'metodepembayaran') {
        var mp = record.MetodePembayaran || record.metodePembayaran || record.metode;
        if (mp) rawVal = String(mp);
      } else if (cleanH === 'jatuhtempo') {
        var jt = record.JatuhTempo || record.jatuhTempo || record.tanggalJatuhTempo;
        if (jt) rawVal = String(jt);
      } else if (cleanH === 'tanggaltagihan') {
        var ttgl = record.TanggalTagihan || record.tanggalTagihan;
        if (ttgl) rawVal = String(ttgl);
      } else if (cleanH === 'tanggalbayar') {
        var tbay = record.TanggalBayar || record.tanggalBayar || record.paidAt;
        if (tbay) rawVal = String(tbay);
      } else if (cleanH === 'nopdkt') {
        var pdktVal = record.NoPDKT || record.noPdkt || record.nopdkt || record.nis || record.NIS || record.id || record.ID;
        if (pdktVal) rawVal = String(pdktVal);
      } else if (cleanH === 'nisn') {
        var nisnVal = record.nisn || record.NISN;
        if (nisnVal) rawVal = String(nisnVal);
      } else if (cleanH === 'nis') {
        var nisVal = record.nis || record.NIS || record.NoPDKT || record.noPdkt || record.nopdkt;
        if (nisVal) rawVal = String(nisVal);
      } else if (cleanH === 'siswaid' || cleanH === 'idsiswa' || cleanH === 'studentid') {
        var sId = record.SiswaID || record.siswaId || record.studentId || record.id || record.ID || record.nisn || record.NISN || record.nis || record.nopdkt;
        if (sId) rawVal = String(sId);
      } else if (cleanH === 'guruid' || cleanH === 'idguru' || cleanH === 'teacherid') {
        var gId = record.GuruID || record.guruId || record.teacherId || record.id || record.ID || record.nip || record.NIP;
        if (gId) rawVal = String(gId);
      } else if (cleanH === 'userid' || cleanH === 'iduser') {
        var uId = record.UserID || record.userId || record.id || record.ID;
        if (uId) rawVal = String(uId);
      } else if (cleanH === 'ortuid' || cleanH === 'idortu') {
        var oId = record.OrtuID || record.ortuId || record.id;
        if (oId) rawVal = String(oId);
      } else if (cleanH === 'yatimid' || cleanH === 'idyatim') {
        var yId = record.YatimID || record.yatimId || record.id;
        if (yId) rawVal = String(yId);
      } else if (cleanH === 'kelas' || cleanH === 'kelassaatini' || cleanH === 'rombel' || cleanH === 'namakelas') {
        var cVal = record.KelasSaatIni || record.kelasSaatIni || record.class || record.kelas || record.Kelas || record.rombel || record.Rombel || record.NamaKelas || record.namaKelas || record.name;
        if (cVal) rawVal = String(cVal);
      } else if (cleanH === 'kelasid' || cleanH === 'idkelas') {
        var cId = record.KelasID || record.kelasId || record.id || record.ID || record.kode;
        if (cId) rawVal = String(cId);
      } else if (cleanH === 'jenjangid' || cleanH === 'idjenjang') {
        var jId = record.JenjangID || record.jenjangId || record.jenjang || record.paket;
        if (jId) rawVal = String(jId);
      } else if (cleanH === 'namajenjang') {
        var nj = record.NamaJenjang || record.namaJenjang || record.nama || record.jenjang;
        if (nj) rawVal = String(nj);
      } else if (cleanH === 'tingkat' || cleanH === 'tingkatkelas') {
        var tkt = record.Tingkat || record.tingkat || record.level || record.grade;
        if (tkt !== undefined && tkt !== null) rawVal = String(tkt);
      } else if (cleanH === 'walikelas' || cleanH === 'wali') {
        var wk = record.WaliKelas || record.waliKelas || record.wali || record.guru;
        if (wk) rawVal = String(wk);
      } else if (cleanH === 'kapasitas') {
        var kpVal = record.Kapasitas || record.kapasitas || record.capacity || '';
        if (kpVal !== undefined && kpVal !== null) rawVal = String(kpVal);
      } else if (cleanH === 'jeniskelamin' || cleanH === 'lp' || cleanH === 'jk' || cleanH === 'gender') {
        var gVal = record.gender || record.jenisKelamin || record.JenisKelamin || record.jk || record.JK || record.lp;
        if (gVal) rawVal = String(gVal);
      } else if (cleanH === 'tempatlahir' || cleanH === 'birthplace' || cleanH === 'pob') {
        var pobVal = record.TempatLahir || record.tempatLahir || record.pob || record.birthPlace;
        if (pobVal) rawVal = String(pobVal);
      } else if (cleanH === 'tanggallahir' || cleanH === 'birthdate' || cleanH === 'dob') {
        var dobVal = record.TanggalLahir || record.tanggalLahir || record.dob || record.birthDate;
        if (dobVal) rawVal = String(dobVal);
      } else if (cleanH === 'alamat' || cleanH === 'address') {
        var adrVal = record.Alamat || record.alamat || record.address;
        if (adrVal) rawVal = String(adrVal);
      } else if (cleanH === 'nomorhp' || cleanH === 'nohp' || cleanH === 'telepon' || cleanH === 'phone' || cleanH === 'hp') {
        var pVal = record.NomorHP || record.nomorHp || record.noHp || record.NoHP || record.phone || record.telepon || record.parentPhone || record.tlpWali;
        if (pVal) rawVal = String(pVal);
      } else if (cleanH === 'asalsekolah' || cleanH === 'sekolahasal' || cleanH === 'previousschool') {
        var askVal = record.AsalSekolah || record.asalSekolah || record.sekolahAsal || record.previousSchool;
        if (askVal) rawVal = String(askVal);
      } else if (cleanH === 'nomorkartukeluarga' || cleanH === 'nokk') {
        var nkkVal = record.NomorKartuKeluarga || record.nomorKartuKeluarga || record.noKk || record.NoKK || record.kkNumber;
        if (nkkVal) rawVal = String(nkkVal);
      } else if (cleanH === 'pasfoto' || cleanH === 'foto' || cleanH === 'fotourl') {
        var pfVal = record.PasFoto || record.pasFoto || record.fotoUrl || record.foto || record.Foto || record.photo;
        if (pfVal) rawVal = String(pfVal);
      } else if (cleanH === 'aktakelahiran' || cleanH === 'aktakelahiranurl' || cleanH === 'akteurl') {
        var aktaVal = record.AktaKelahiran || record.aktaKelahiranUrl || record.akteUrl || record.aktaUrl;
        if (aktaVal) rawVal = String(aktaVal);
      } else if (cleanH === 'kartukeluarga' || cleanH === 'kartukeluargaurl' || cleanH === 'kkurl') {
        var kkUrlVal = record.KartuKeluarga || record.kartuKeluargaUrl || record.kkUrl;
        if (kkUrlVal) rawVal = String(kkUrlVal);
      } else if (cleanH === 'kia') {
        var kiaVal = record.KIA || record.kiaUrl || record.ktpAnakUrl;
        if (kiaVal) rawVal = String(kiaVal);
      } else if (cleanH === 'ktpayah') {
        var ktpAVal = record.KTPAyah || record.ktpAyahUrl || record.fatherKtpUrl;
        if (ktpAVal) rawVal = String(ktpAVal);
      } else if (cleanH === 'ktpibu') {
        var ktpIVal = record.KTPIbu || record.ktpIbuUrl || record.motherKtpUrl;
        if (ktpIVal) rawVal = String(ktpIVal);
      } else if (cleanH === 'ktpwali') {
        var ktpWVal = record.KTPWali || record.ktpWaliUrl;
        if (ktpWVal) rawVal = String(ktpWVal);
      } else if (cleanH === 'ijazah') {
        var ijzVal = record.Ijazah || record.ijazahUrl || record.linkIjazah;
        if (ijzVal) rawVal = String(ijzVal);
      } else if (cleanH === 'skl') {
        var sklVal = record.SKL || record.sklUrl || record.suratKeteranganLulusUrl;
        if (sklVal) rawVal = String(sklVal);
      } else if (cleanH === 'rapor') {
        var rprVal = record.Rapor || record.raporUrl || record.rapotUrl;
        if (rprVal) rawVal = String(rprVal);
      } else if (cleanH === 'suratpindah') {
        var spVal = record.SuratPindah || record.suratPindahUrl;
        if (spVal) rawVal = String(spVal);
      } else if (cleanH === 'suratketerangan') {
        var sktVal = record.SuratKeterangan || record.suKetUrl || record.dokumenLainUrl;
        if (sktVal) rawVal = String(sktVal);
      } else if (cleanH === 'suratdomisili') {
        var sdomVal = record.SuratDomisili || record.suratDomisiliUrl;
        if (sdomVal) rawVal = String(sdomVal);
      } else if (cleanH === 'formpendaftaran') {
        var frmVal = record.FormPendaftaran || record.formPendaftaranUrl || record.formUrl;
        if (frmVal) rawVal = String(frmVal);
      } else if (cleanH === 'spernyataan') {
        var sprVal = record.SPernyataan || record.suratPernyataanUrl || record.sPernyataanUrl;
        if (sprVal) rawVal = String(sprVal);
      } else if (cleanH === 'skesanggupan') {
        var sksVal = record.SKesanggupan || record.suratKesanggupanUrl || record.sKesanggupanUrl;
        if (sksVal) rawVal = String(sksVal);
      } else if (cleanH === 'berkaslainnya') {
        var blnVal = record.BerkasLainnya || record.berkasLainnyaUrl || record.dokumenLainUrl;
        if (blnVal) rawVal = String(blnVal);
      } else if (cleanH === 'status' || cleanH === 'statussiswa') {
        var stVal = record.status || record.Status || record.statusSiswa || record.statusKeaktifan;
        if (stVal) rawVal = String(stVal);
      } else if (cleanH === 'namaayah' || cleanH === 'ayah') {
        var fVal = record.fatherName || record.namaAyah || record.NamaAyah;
        if (fVal) rawVal = String(fVal);
      } else if (cleanH === 'teleponayah') {
        var taVal = record.TeleponAyah || record.tlpAyah || record.fatherPhone;
        if (taVal) rawVal = String(taVal);
      } else if (cleanH === 'namaibu' || cleanH === 'ibu') {
        var mVal = record.motherName || record.namaIbu || record.NamaIbu;
        if (mVal) rawVal = String(mVal);
      } else if (cleanH === 'teleponibu') {
        var tiVal = record.TeleponIbu || record.tlpIbu || record.motherPhone;
        if (tiVal) rawVal = String(tiVal);
      } else if (cleanH === 'tanggallahirwali') {
        var tlwVal = record.TanggalLahirWali || record.tglLahirWali || record.tanggalLahirWali;
        if (tlwVal) rawVal = String(tlwVal);
      } else if (cleanH === 'hubungan') {
        var hbwVal = record.Hubungan || record.hubunganWali || record.guardianRelation;
        if (hbwVal) rawVal = String(hbwVal);
      } else if (cleanH === 'teleponwali') {
        var twVal = record.TeleponWali || record.tlpWali || record.guardianPhone;
        if (twVal) rawVal = String(twVal);
      } else if (cleanH === 'penerimakjp' || cleanH === 'statuskjp') {
        var kjpVal = record.PenerimaKJP !== undefined ? record.PenerimaKJP : record.penerimaKjp;
        if (kjpVal !== undefined && kjpVal !== null) rawVal = (kjpVal === true || String(kjpVal).toLowerCase() === 'ya') ? 'Ya' : (kjpVal === false ? 'Tidak' : String(kjpVal));
      } else if (cleanH === 'nomorkjp' || cleanH === 'nokjp') {
        var nkjp = record.NomorKJP || record.nomorKjp || record.noKjp;
        if (nkjp) rawVal = String(nkjp);
      } else if (cleanH === 'bankkjp') {
        var bkjp = record.BankKJP || record.bankKjp;
        if (bkjp) rawVal = String(bkjp);
      } else if (cleanH === 'norekeningkjp' || cleanH === 'rekeningkjp') {
        var rkjp = record.NoRekeningKJP || record.noRekeningKjp;
        if (rkjp) rawVal = String(rkjp);
      } else if (cleanH === 'penerimapip' || cleanH === 'statuspip') {
        var pipVal = record.PenerimaPIP !== undefined ? record.PenerimaPIP : record.penerimaPip;
        if (pipVal !== undefined && pipVal !== null) rawVal = (pipVal === true || String(pipVal).toLowerCase() === 'ya') ? 'Ya' : (pipVal === false ? 'Tidak' : String(pipVal));
      } else if (cleanH === 'nomorpip' || cleanH === 'nopip') {
        var npip = record.NomorPIP || record.nomorPip || record.noKip;
        if (npip) rawVal = String(npip);
      } else if (cleanH === 'penerimasantunan') {
        var psan = record.PenerimaSantunan || record.penerimaSantunan;
        if (psan) rawVal = String(psan);
      } else if (cleanH === 'statusyatim') {
        var syVal = record.StatusYatim || record.statusYatim;
        if (syVal) rawVal = String(syVal);
      } else if (cleanH === 'sktmurl') {
        var sktm = record.SKTMUrl || record.sktmUrl;
        if (sktm) rawVal = String(sktm);
      } else if (cleanH === 'kartukjpurl') {
        var kkjp = record.KartuKJPUrl || record.kartuKjpUrl;
        if (kkjp) rawVal = String(kkjp);
      } else if (cleanH === 'bukurekeningkjpurl') {
        var brkjp = record.BukuRekeningKJPUrl || record.bukuRekeningKjpUrl;
        if (brkjp) rawVal = String(brkjp);
      } else if (cleanH === 'suratkematianayahurl') {
        var ska = record.SuratKematianAyahUrl || record.suratKematianAyahUrl;
        if (ska) rawVal = String(ska);
      } else if (cleanH === 'suratkematianibuurl') {
        var ski = record.SuratKematianIbuUrl || record.suratKematianIbuUrl;
        if (ski) rawVal = String(ski);
      } else if (cleanH === 'statusbekerja') {
        var sbk = record.StatusBekerja || record.statusBekerja;
        if (sbk) rawVal = String(sbk);
      } else if (cleanH === 'kelompokbelajar') {
        var kbl = record.KelompokBelajar || record.kelompokBelajar;
        if (kbl) rawVal = String(kbl);
      } else if (cleanH === 'catatansosial') {
        var cso = record.CatatanSosial || record.catatanSosial;
        if (cso) rawVal = String(cso);
      } else if (cleanH === 'matapelajaran' || cleanH === 'mapel' || cleanH === 'namamapel' || cleanH === 'subject') {
        var mpMap = record.MataPelajaran || record['Mata Pelajaran'] || record.mataPelajaran || record.Mapel || record.mapel || record.NamaMapel || record.namaMapel || record.nama;
        if (mpMap) rawVal = String(mpMap);
      } else if (cleanH === 'nomorsoal' || cleanH === 'nomor' || cleanH === 'nosoal') {
        var nsVal = record.NomorSoal !== undefined ? record.NomorSoal : (record.Nomor !== undefined ? record.Nomor : (record.nomorSoal !== undefined ? record.nomorSoal : (record.nomor !== undefined ? record.nomor : record.id)));
        if (nsVal !== undefined && nsVal !== null) rawVal = String(nsVal);
      } else if (cleanH === 'pertanyaan' || cleanH === 'soal' || cleanH === 'isisoal') {
        var pt = record.Pertanyaan || record.pertanyaan || record.Soal || record.soal;
        if (pt) rawVal = String(pt);
      } else if (cleanH === 'kuncijawaban' || cleanH === 'kunci' || cleanH === 'jawaban') {
        var kj = record.KunciJawaban || record.kunciJawaban || record.kunci || record.Kunci || record.Jawaban || record.jawaban;
        if (kj) rawVal = String(kj);
      } else if (cleanH === 'pembahasanrasional' || cleanH === 'pembahasan') {
        var pbVal = record.PembahasanRasional || record.pembahasanRasional || record.pembahasan || record.Pembahasan;
        if (pbVal) rawVal = String(pbVal);
      } else if (cleanH === 'singkatan' || cleanH === 'sing' || cleanH === 'singkatanmapel') {
        var sg = record.singkatan || record.sing || record.singkatanMapel;
        if (sg) rawVal = String(sg);
      } else if (cleanH === 'nomodul' || cleanH === 'modul' || cleanH === 'modulno' || cleanH === 'nomodulangka') {
        var nm = record.noModul !== undefined ? record.noModul : (record.noModulAngka !== undefined ? record.noModulAngka : (record.modulNo !== undefined ? record.modulNo : record.modul));
        if (nm !== undefined && nm !== null) rawVal = String(nm);
      } else if (cleanH === 'temamodul' || cleanH === 'namamodulbab' || cleanH === 'namamodullengkap') {
        var tm = record.temaModul || record.namaModulBab || record.namaModulLengkap || record.judulModul;
        if (tm) rawVal = String(tm);
      } else if (cleanH === 'subke' || cleanH === 'nosubmodul' || cleanH === 'submodulke') {
        var sk = record.subKe !== undefined ? record.subKe : (record.noSubModul !== undefined ? record.noSubModul : record.subModulKe);
        if (sk !== undefined && sk !== null) rawVal = String(sk);
      } else if (cleanH === 'kodesubtugas' || cleanH === 'kodesub') {
        var kst = record.kodeSubTugas || record.kodeSub || record.kode;
        if (kst) rawVal = String(kst);
      } else if (cleanH === 'topiksubtugas' || cleanH === 'judulsubmodul' || cleanH === 'topik') {
        var tst = record.topikSubTugas || record.judulSubModul || record.topik || record.judul;
        if (tst) rawVal = String(tst);
      } else if (cleanH === 'kodemodul') {
        var km = record.kodeModul || record.kode || record.id;
        if (km) rawVal = String(km);
      } else if (cleanH === 'judulmodul') {
        var jm = record.judulModul || record.nama || record.temaModul;
        if (jm) rawVal = String(jm);
      } else if (cleanH === 'babunit' || cleanH === 'bab' || cleanH === 'unit') {
        var bu = record.babUnit || record.bab || record.unit;
        if (bu) rawVal = String(bu);
      } else if (cleanH === 'subbab') {
        var sb = record.subBab ? (typeof record.subBab === 'object' ? JSON.stringify(record.subBab) : String(record.subBab)) : '';
        if (sb) rawVal = sb;
      } else if (cleanH === 'materipokok' || cleanH === 'materi') {
        var mpk = record.materiPokok ? (Array.isArray(record.materiPokok) ? record.materiPokok.join(', ') : String(record.materiPokok)) : '';
        if (mpk) rawVal = mpk;
      } else if (cleanH === 'kodepaket') {
        var kp = record.kodePaket || record.paket;
        if (kp) rawVal = String(kp);
      } else if (cleanH === 'taid' || cleanH === 'tahunajaranid' || cleanH === 'idta') {
        var tidTa = record.TAID || record.taId || record.TahunAjaranID || record.tahunAjaranId || record.id || record.ID;
        if (tidTa) rawVal = String(tidTa);
      } else if (cleanH === 'tahunmulai' || cleanH === 'tm') {
        var tmVal = record.TahunMulai || record.tahunMulai || (record.nama && String(record.nama).indexOf('/') !== -1 ? String(record.nama).split('/')[0] : '');
        if (tmVal) rawVal = String(tmVal);
      } else if (cleanH === 'tahunselesai' || cleanH === 'ts') {
        var tsVal = record.TahunSelesai || record.tahunSelesai || (record.nama && String(record.nama).indexOf('/') !== -1 ? String(record.nama).split('/')[1] : '');
        if (tsVal) rawVal = String(tsVal);
      } else if (cleanH === 'semesterid' || cleanH === 'idsemester') {
        var semIdVal = record.SemesterID || record.semesterId || record.id;
        if (semIdVal) rawVal = String(semIdVal);
      } else if (cleanH === 'tahunpelajaran' || cleanH === 'tahunajaran') {
        var tpVal = record.TahunPelajaran || record.tahunPelajaran || record.tahunAjaran || record.tahun || record.nama;
        if (tpVal) rawVal = String(tpVal);
      } else if (cleanH === 'semester' || cleanH === 'semestertype') {
        var semVal = record.Semester || record.semester || record.semesterType;
        if (semVal) rawVal = String(semVal);
      } else if (cleanH === 'aktif' || cleanH === 'isactive') {
        var akVal = record.Aktif !== undefined ? record.Aktif : (record.aktif !== undefined ? record.aktif : (record.isActive ? 'YA' : (record.status === 'Aktif' ? 'YA' : 'TIDAK')));
        if (akVal !== undefined && akVal !== null) rawVal = String(akVal);
      } else if (cleanH === 'linkgambar' || cleanH === 'gambar' || cleanH === 'urlgambar' || cleanH === 'gambarilustrasiurl' || cleanH === 'imageurl' || cleanH === 'gambarsoal') {
        var gUrl = record.LinkGambar || record['Link Gambar'] || record.GambarIlustrasiUrl || record.GambarUrl || record.gambarUrl || record.linkGambar || record.gambar || record.urlGambar;
        if (gUrl) rawVal = String(gUrl);
      } else if (cleanH === 'pilihan' || cleanH === 'pilihana' || cleanH === 'opsia') {
        var pa = record.PilihanA || record.opsiA || (record.opsi && record.opsi.a) || record.a;
        if (pa) rawVal = String(pa);
      } else if (cleanH === 'pilihanb' || cleanH === 'opsib') {
        var pbOpt = record.PilihanB || record.opsiB || (record.opsi && record.opsi.b) || record.b;
        if (pbOpt) rawVal = String(pbOpt);
      } else if (cleanH === 'pilihanc' || cleanH === 'opsic') {
        var pc = record.PilihanC || record.opsiC || (record.opsi && record.opsi.c) || record.c;
        if (pc) rawVal = String(pc);
      } else if (cleanH === 'pilihand' || cleanH === 'opsid') {
        var pd = record.PilihanD || record.opsiD || (record.opsi && record.opsi.d) || record.d;
        if (pd) rawVal = String(pd);
      } else if (cleanH === 'pilihane' || cleanH === 'opsie') {
        var pe = record.PilihanE || record.opsiE || (record.opsi && record.opsi.e) || record.e;
        if (pe) rawVal = String(pe);
      } else if (cleanH === 'fileurl' || cleanH === 'link' || cleanH === 'linkfile' || cleanH === 'linkmateri' || cleanH === 'linkmodul' || cleanH === 'linkberkas' || cleanH === 'pdfurl' || cleanH === 'pdf' || cleanH === 'tautan' || cleanH === 'url' || cleanH === 'driveurl' || cleanH === 'berkasurl') {
        var fUrl = record.fileUrl || record.FileUrl || record.pdfUrl || record.PdfUrl || record.linkMateri || record.link || record.Link || record.linkFile || record.linkModul || record.directUrl || record.url || record.URL || record.driveUrl || record.tautan;
        if (fUrl) rawVal = String(fUrl);
      } else if (cleanH === 'filename' || cleanH === 'namaberkas' || cleanH === 'namafile' || cleanH === 'judulfile') {
        var fName = record.fileName || record.FileName || record.namaBerkas || record.namaFile || record.judulFile;
        if (fName) rawVal = String(fName);
      } else if (cleanH === 'hasilujianid' || cleanH === 'idhasil') {
        var huId = record.HasilUjianID || record.idHasil || record.id || record.ID;
        if (huId) rawVal = String(huId);
      } else if (cleanH === 'ujianid' || cleanH === 'idujian') {
        var ujId = record.UjianID || record.idUjian || record.ujianId || record.examId || record.idJadwal || record.IdJadwal;
        if (ujId) rawVal = String(ujId);
      } else if (cleanH === 'namaujian') {
        var nuVal = record.NamaUjian || record.namaUjian || record.Mapel || record.mapel || record.examName;
        if (nuVal) rawVal = String(nuVal);
      } else if (cleanH === 'statustuntas') {
        var stT = record.StatusTuntas || record.statusTuntas || record.status || record.Status;
        if (stT) rawVal = String(stT);
      } else if (cleanH === 'waktuselesai') {
        var wsVal = record.WaktuSelesai || record.waktuSelesai || record.submittedAt || record.CreatedAt || record.createdAt;
        if (wsVal) rawVal = String(wsVal);
      } else if (cleanH === 'nilai' || cleanH === 'nilaiakhir') {
        var nlVal = record.Nilai !== undefined ? record.Nilai : (record.nilaiAkhir !== undefined ? record.nilaiAkhir : (record.NilaiAkhir !== undefined ? record.NilaiAkhir : record.nilai));
        if (nlVal !== undefined && nlVal !== null && nlVal !== '') rawVal = String(nlVal);
      } else if (cleanH === 'nilaimentah') {
        var nmVal = record.NilaiMentah !== undefined ? record.NilaiMentah : (record.nilaiMentah !== undefined ? record.nilaiMentah : record.Nilai);
        if (nmVal !== undefined && nmVal !== null && nmVal !== '') rawVal = String(nmVal);
      } else if (cleanH === 'idjadwal') {
        var jdVal = record.IdJadwal || record.idJadwal || record.UjianID || record.idUjian || record.ujianId || record.examId;
        if (jdVal) rawVal = String(jdVal);
      } else if (cleanH === 'jawabandetailjson') {
        var jdj = record.JawabanDetailJSON !== undefined ? record.JawabanDetailJSON : record.jawabanDetail;
        if (jdj !== undefined && jdj !== null) rawVal = typeof jdj === 'object' ? JSON.stringify(jdj) : String(jdj);
      }
    }
  }

  if (rawVal === undefined || rawVal === null || rawVal === '') return '';
  var cleanHFinal = String(header).toLowerCase().replace(/[^a-z0-9]/g, '');

  if (cleanHFinal === 'jawabandetailjson' && String(rawVal).length > 42000) {
    try {
      var parsedDetail = JSON.parse(String(rawVal));
      if (Array.isArray(parsedDetail)) {
        rawVal = JSON.stringify(parsedDetail.map(function(item, i) {
          return {
            no: item && (item.no !== undefined ? item.no : (item.nomorSoal !== undefined ? item.nomorSoal : i + 1)),
            jawabanSiswa: item && (item.jawabanSiswa !== undefined ? item.jawabanSiswa : (item.jawaban || '')),
            kunci: item && (item.kunci !== undefined ? item.kunci : (item.kunciJawaban || '')),
            isCorrect: Boolean(item && item.isCorrect),
            bobot: Number(item && item.bobot !== undefined ? item.bobot : 1) || 1
          };
        }));
      }
    } catch (eCompact) {}
    if (String(rawVal).length > 48000) {
      rawVal = String(rawVal).slice(0, 48000);
    }
  }

  if (cleanHFinal === 'rt') {
    var rtClean = String(rawVal).replace(/^RT[\s.:]*/i, '').trim();
    var numRt = rtClean.replace(/[^0-9]/g, '');
    return numRt ? (parseInt(numRt, 10) < 10 ? '0' + parseInt(numRt, 10) : numRt) : (rtClean === '-' ? '-' : rtClean);
  }
  if (cleanHFinal === 'rw') {
    var rwClean = String(rawVal).replace(/^RW[\s.:]*/i, '').trim();
    var numRw = rwClean.replace(/[^0-9]/g, '');
    return numRw ? (parseInt(numRw, 10) < 10 ? '0' + parseInt(numRw, 10) : numRw) : (rwClean === '-' ? '-' : rwClean);
  }

  var str = String(rawVal).trim();
  var isProtectedId = (
    cleanHFinal.indexOf('nisn') !== -1 ||
    cleanHFinal === 'nis' ||
    cleanHFinal === 'nik' ||
    cleanHFinal === 'nip' ||
    cleanHFinal.indexOf('siswaid') !== -1 ||
    cleanHFinal.indexOf('idsiswa') !== -1 ||
    cleanHFinal.indexOf('guruid') !== -1 ||
    cleanHFinal.indexOf('idguru') !== -1 ||
    cleanHFinal.indexOf('userid') !== -1 ||
    cleanHFinal.indexOf('iduser') !== -1 ||
    cleanHFinal.indexOf('ortuid') !== -1 ||
    cleanHFinal.indexOf('yatimid') !== -1 ||
    cleanHFinal.indexOf('nopdkt') !== -1 ||
    cleanHFinal.indexOf('nokk') !== -1 ||
    cleanHFinal.indexOf('noktp') !== -1 ||
    cleanHFinal.indexOf('nohp') !== -1 ||
    cleanHFinal.indexOf('telepon') !== -1 ||
    cleanHFinal.indexOf('phone') !== -1 ||
    cleanHFinal.indexOf('telp') !== -1 ||
    cleanHFinal.indexOf('noijazah') !== -1 ||
    cleanHFinal.indexOf('noregistrasi') !== -1 ||
    cleanHFinal.indexOf('nipnisn') !== -1 ||
    cleanHFinal.indexOf('nisnnip') !== -1 ||
    cleanHFinal.indexOf('rekapid') !== -1 ||
    cleanHFinal.indexOf('absenid') !== -1 ||
    cleanHFinal.indexOf('presensiid') !== -1 ||
    cleanHFinal.indexOf('tagihanid') !== -1 ||
    cleanHFinal.indexOf('pembayaranid') !== -1 ||
    cleanHFinal.indexOf('transaksiid') !== -1 ||
    cleanHFinal.indexOf('rekening') !== -1
  );

  if (isProtectedId && str && str !== '-') {
    return str.indexOf("'") === 0 ? str : ("'" + str);
  }

  return normalizeIsoDateForWrite_(str, header);
}

/**
 * Ambil Seluruh Data 158 Sheet Sekaligus untuk Inisialisasi Frontend SPA
 */
function getAllDatabaseData(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', success: false, message: 'Spreadsheet tidak dapat dibuka.' };
    var schemas = [{"name":"LOG","headers":["LogID","UserID","Username","Tanggal","Aktivitas","Modul","IP","Device","Browser","CreatedAt"]},{"name":"AUDIT_LOG","headers":["AuditID","UserID","Username","Tabel","RecordID","Field","ValueLama","ValueBaru","Tanggal","CreatedAt"]},{"name":"SESSIONS","headers":["SessionID","UserID","Username","Token","IPAddress","Device","LoginAt","ExpiredAt","Status"]},{"name":"NOTIFIKASI","headers":["NotifID","UserID","Judul","Pesan","Tipe","Link","IsRead","DibacaPada","CreatedAt"]},{"name":"SISWA","headers":["NoPDKT","TahunMasuk","NISN","NamaLengkap","JenisKelamin","TempatLahir","TanggalLahir","NIK","AnakKe","Saudara","Agama","GolonganDarah","TinggiBadan","BeratBadan","Prestasi","Hobi","CatatanPenting","Alamat","RT","RW","Kelurahan","Kecamatan","Kota","Provinsi","KodePos","JenisTinggal","AlatTransportasi","NomorHP","Email","AsalSekolah","SKHUN","PenerimaKPS","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","NomorPIP","PenerimaSantunan","PasFoto","NomorKartuKeluarga","NamaAyah","NIKAyah","TempatLahirAyah","TanggalLahirAyah","PendidikanAyah","PekerjaanAyah","PenghasilanAyah","TeleponAyah","StatusAyah","NamaIbu","NIKIbu","TempatLahirIbu","TanggalLahirIbu","PendidikanIbu","PekerjaanIbu","PenghasilanIbu","TeleponIbu","StatusIbu","StatusYatim","NamaWali","TempatLahirWali","TanggalLahirWali","PendidikanWali","PekerjaanWali","PenghasilanWali","Hubungan","TeleponWali","AktaKelahiran","KartuKeluarga","KIA","KTPAyah","KTPIbu","Ijazah","KTPWali","Rapor","SuratPindah","SuratKeterangan","SuratDomisili","SKTMUrl","KartuKJPUrl","BukuRekeningKJPUrl","SuratKematianAyahUrl","SuratKematianIbuUrl","StatusBekerja","KelompokBelajar","CatatanSosial","FormPendaftaran","SPernyataan","SKesanggupan","BerkasLainnya","Status","KelasSaatIni","2023","2024","2025","2026","2027"]},{"name":"ORANG_TUA","headers":["OrtuID","SiswaID","NamaSiswa","NISN","Hubungan","Nama","NIK","TempatLahir","TanggalLahir","Pendidikan","Pekerjaan","Penghasilan","NoHP","Alamat","StatusHidup","CreatedAt","UpdatedAt"]},{"name":"YATIM_PIATU","headers":["YatimID","NoPDKT","NISN","NamaSiswa","Kelas","StatusYatim","NamaAyah","StatusAyah","NamaIbu","StatusIbu","NamaWali","NoHPWali","Alamat","PenerimaKPS_PIP","PenerimaPIP","NomorPIP","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaSantunan","SKTMUrl","Keterangan","CreatedAt","UpdatedAt"]},{"name":"REKAP_SISWA_KELURAHAN","headers":["RekapKelurahanID","NamaSiswa","NISN","RW","RT","Kelurahan","Kecamatan","Kota","Kelas","Status","JenisKelamin","Alamat","NamaAyah","NamaIbu","NoHP","StatusYatim","CreatedAt","UpdatedAt"]},{"name":"PRESTASI_SISWA","headers":["PrestasiID","SiswaID","NISN","NamaSiswa","Kelas","NamaPrestasi","Bidang","Tingkat","Peringkat","Tahun","Penyelenggara","NoSertifikat","SertifikatUrl","PoinReward","Status","CreatedAt"]},{"name":"KENAIKAN_KELAS","headers":["KenaikanID","SiswaID","NISN","NamaSiswa","KelasAsal","KelasTujuan","TahunAjaran","Semester","StatusKenaikan","CatatanKeputusan","TanggalProses","CreatedAt","UpdatedAt"]},{"name":"KELULUSAN","headers":["KelulusanID","SiswaID","NISN","NamaSiswa","KelasTerakhir","TahunLulus","NomorSKL","NomorIjazah","NilaiAkhir","Predikat","StatusKelulusan","Keterangan","TanggalLulus","CreatedAt","UpdatedAt"]},{"name":"ALUMNI","headers":["AlumniID","Nama","NISN","JenisKelamin","KelasTerakhir","TahunLulus","StatusLanjut","NamaKampus_Instansi","Jurusan_Pekerjaan","Kontak","Email","Alamat","CreatedAt"]},{"name":"GURU","headers":["GuruID","NIK","NIP","NUPTK","Nama","Gelar","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NoHP","Email","Jabatan","WaliKelas","StatusKepegawaian","Pendidikan","Jurusan","TMT","Status","Foto","CreatedAt","UpdatedAt"]},{"name":"JABATAN_GTK","headers":["JabatanID","NamaJabatan","TugasUtama","Eselon_Tingkat","BebanJam","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"RIWAYAT_MENGAJAR","headers":["RiwayatID","GuruID","NamaGuru","TahunAjaran","Semester","Mapel","Kelas","JumlahJam","StatusSK","NoSKMengajar","CreatedAt"]},{"name":"FORM_FIELDS","headers":["key","label","type","grid","required","show","options","modul","formId","placeholder","urutan","keterangan"]},{"name":"SPMB_PENDAFTAR","headers":["NoRegistrasi","NamaCalonSiswa","NISN","NIK","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NamaAyah","NamaIbu","Kontak","JalurMasuk","AsalSekolah","StatusBerkas","SkorSeleksi","HasilKeputusan","NoPDKT","KelompokMPLS","StatusDaftarUlang","UkuranSeragam","TanggalDaftar","CreatedAt"]},{"name":"SPMB_VERIFIKASI","headers":["VerifikasiID","NoRegistrasi","NamaCalonSiswa","NISN","StatusBerkas","AktaKelahiran","KartuKeluarga","Ijazah","KTPOrtu","PasFoto","SuratPernyataan","CatatanVerifikasi","Verifikator","TanggalVerifikasi"]},{"name":"SPMB_SELEKSI","headers":["SeleksiID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","NilaiAkademik","NilaiWawancara","NilaiPrestasi","NilaiTesTulis","SkorSeleksi","Ranking","Rekomendasi","StatusSeleksi"]},{"name":"SPMB_PENGUMUMAN","headers":["PengumumanID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","SkorSeleksi","HasilKeputusan","NomorSK","TanggalPengumuman","CatatanKelulusan"]},{"name":"SPMB_DAFTAR_ULANG","headers":["DaftarUlangID","NoRegistrasi","NamaCalonSiswa","NISN","NoPDKT","KelasDiterima","KelompokMPLS","StatusDaftarUlang","TanggalDaftarUlang","UkuranSeragam","PembayaranAwal","Catatan"]},{"name":"DAPODIK_VALIDASI","headers":["ValidasiID","SiswaID","NISN","NIK","NoKK","NamaSiswa","NamaIbuKandung","TanggalLahir","StatusDapodik","CatatanInvalid","TglValidasi","UpdatedAt","TahunAjaran","Buktiterdaftar"]},{"name":"TAHUN_AJARAN","headers":["TAID","Nama","TahunMulai","TahunSelesai","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"SEMESTER","headers":["SemesterID","Nama","TahunAjaranID","TahunPelajaran","Semester","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"JENJANG","headers":["JenjangID","Kode","NamaJenjang","TingkatAwal","TingkatTengah","TingkatAkhir","Keterangan","Aktif"]},{"name":"KELAS","headers":["KelasID","NamaKelas","JenjangID","Tingkat","WaliKelasID","NamaWaliKelas","NamaTutor","Ruangan","Kapasitas","TahunAjaran","Status"]},{"name":"MAPEL","headers":["MapelID","Kode","NamaMapel","Kategori","KKM","GuruID","GuruPengampu","Jenjang","Kelas","Kelompok","Fase","BebanJP","Status"]},{"name":"HARI_LIBUR","headers":["HariLiburID","Tanggal","TanggalSelesai","Nama","Jenis","TahunAjaran","Keterangan"]},{"name":"JADWAL","headers":["JadwalID","Hari","JamMulai","JamSelesai","KelasID","NamaKelas","MapelID","NamaMapel","GuruID","NamaGuru","Ruangan","TAID","SemesterID","Status","CreatedAt","UpdatedAt"]},{"name":"AGENDA","headers":["AgendaID","Tanggal","GuruID","NamaGuru","MapelID","NamaMapel","KelasID","NamaKelas","JamKe","MateriPokok","KegiatanPembelajaran","KehadiranSiswa","Hambatan","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"ABSENSI","headers":["AbsenID","Tanggal","SiswaID","NISN","NamaSiswa","KelasID","NamaKelas","JamMasuk","JamPulang","Status","Keterangan","Lokasi","Latitude","Longitude","QRCode","PetugasID","CreatedAt","UpdatedAt"]},{"name":"ABSENSI_GURU","headers":["AbsenGuruID","Tanggal","GuruID","NIP","NamaGuru","JamMasuk","JamPulang","Status","Lokasi","Latitude","Longitude","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PERIZINAN","headers":["IzinID","Tanggal","TipePengaju","SiswaID","NISN","NamaSiswa","Kelas","GuruID","NIP","NamaGuru","JenisIzin","Keterangan","TanggalMulai","TanggalSelesai","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","CreatedAt","UpdatedAt"]},{"name":"IZIN_SAKIT_SISWA","headers":["IzinID","SiswaID","NISN","NamaSiswa","Kelas","TanggalMulai","TanggalSelesai","JenisIzin","Alasan","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"IZIN_CUTI_GURU","headers":["CutiID","GuruID","NIP","NamaGuru","TanggalMulai","TanggalSelesai","JenisCuti","Alasan","LampiranUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"REKAP_PRESENSI","headers":["RekapID","PeriodeBulan","TahunAjaran","Semester","Kelas","SiswaID","NISN","NamaSiswa","Hadir","Izin","Sakit","Alpa","Terlambat","PersentaseHadir"]},{"name":"QR_LOG","headers":["QRLogID","Tanggal","Waktu","UserID","NISN_NIP","NamaPengguna","Peran","QRCode","TipeScan","Latitude","Longitude","Device","Browser","Status","Keterangan","CreatedAt"]},{"name":"BANK_SOAL","headers":["BankSoalID","Mapel","Kelas","Kurikulum","JenisAsesmen","Durasi","Guru","JumlahSoal","TipeSoal","Kesulitan","FolderDriveGambar","Status","SoalJSON","CreatedAt","UpdatedAt","KKM","AcakSoal","AcakOpsi","TampilkanNilai","Token","TahunAjaran","Semester","Jenjang","Topik"]},{"name":"UJIAN","headers":["UjianID","BankSoalID","NamaUjian","Mapel","Kelas","JenisUjian","Tanggal","JamMulai","JamSelesai","Durasi","Peserta","Proktor","JumlahSoal","AcakSoal","AcakOpsi","TampilkanNilai","Token","Status","NilaiRataRata","CreatedAt","UpdatedAt","KKM","TahunAjaran","Semester","Jenjang","DurasiMenit","BatasPelanggaran"]},{"name":"TOKEN","headers":["TokenID","UjianID","NamaUjian","Kelas","Token","Tanggal","JamMulai","JamSelesai","DurasiMenit","Status","CreatedAt"]},{"name":"SOAL","headers":["DetailSoalID","UjianID","BankSoalID","MataPelajaran","Kelas","Jenjang","NomorSoal","Pertanyaan","LinkGambar","GambarIlustrasiUrl","FolderDriveGambar","KategoriIlustrasi","TipeSoal","PilihanA","PilihanB","PilihanC","PilihanD","PilihanE","KunciJawaban","PembahasanRasional","Bobot","CreatedAt","TingkatKesulitan","Stimulus","Kompetensi","AcakOpsi","AudioUrl","KunciAlternatif","StatusSoal","UpdatedAt"]},{"name":"JAWABAN","headers":["JawabanID","UjianID","SiswaID","NISN","NamaSiswa","Kelas","BankSoalID","NomorSoal","JawabanSiswa","KunciJawaban","IsCorrect","Nilai","Tanggal","CreatedAt"]},{"name":"DRAFT_JAWABAN","headers":["DraftID","UjianID","SiswaID","NISN","Username","JawabanJSON","SisaWaktu","LastSync","Timestamp"]},{"name":"LOG_UJIAN","headers":["LogUjianID","UjianID","SiswaID","NISN","NamaSiswa","Jenjang","Kelas","Waktu","Aktivitas","Pelanggaran","Token","IPAddress","Status","DeviceInfo","Browser","Keterangan"]},{"name":"HASIL_UJIAN","headers":["HasilUjianID","UjianID","NamaUjian","SiswaID","NISN","NamaSiswa","Kelas","Benar","Salah","TotalSoal","Nilai","Ranking","StatusTuntas","WaktuSelesai","CreatedAt","NilaiMentah","Pelanggaran","Durasi","IdJadwal","JawabanDetailJSON","Kosong","Predikat","Penalti"]},{"name":"ANALISIS_SOAL","headers":["AnalisisID","UjianID","BankSoalID","SoalID","NomorSoal","TingkatKesukaran","DayaPembeda","StatusSoal","KunciJawaban","JumlahPeserta","BenarA","BenarB","BenarC","BenarD","BenarE","Rekomendasi","CreatedAt","UpdatedAt"]},{"name":"TUGAS","headers":["TugasID","Judul","Mapel","Kelas","Guru","Tenggat","Kategori","Petunjuk","Kumpul","TotalSiswa","Status","NilaiRataRata","CreatedAt","UpdatedAt"]},{"name":"PENGUMPULAN_TUGAS","headers":["PengumpulanID","TugasID","JudulTugas","SiswaID","NISN","NamaSiswa","Kelas","Status","Nilai","CatatanGuru","FileUrl","WaktuKumpul","CreatedAt"]},{"name":"MATERI_DIGITAL","headers":["MateriID","Judul","Mapel","Kelas","Guru","Deskripsi","FileUrl","TipeMateri","UkuranFile","Status","CreatedAt"]},{"name":"CP_ATP","headers":["CpaID","Mapel","Fase","Elemen","CapaianPembelajaran","TujuanPembelajaran","AlurTujuan","Kelas","Semester"]},{"name":"NILAI","headers":["NilaiID","SiswaID","NISN","NamaSiswa","Kelas","Mapel","Guru","Semester","TahunAjaran","TipePenilaian","SumberNilai","JudulPenilaian","NilaiAngka","NilaiFormatif_TP","NilaiUTS_STS","NilaiUAS_SAS","NilaiAkhir","KKM","Predikat","CapaianKompetensi","StatusTuntas","Keterangan","TanggalPenilaian","CreatedAt","UpdatedAt"]},{"name":"RAPOR","headers":["RaporID","SiswaID","NISN","NamaSiswa","Kelas","Semester","TahunAjaran","NilaiRataRata","Ranking","StatusKenaikan","CatatanWaliKelas","TanggalRapor","CreatedAt","UpdatedAt"]},{"name":"MASTER_SILABUS","headers":["id","no","kodeJenjang","Jenjang","kelas","semester","kodeMapel","NamaMapel","noModul","temaModul","subKe","kodeSubTugas","topikSubTugas","status","keterangan","fileUrl","fileName"]},{"name":"KURIKULUM_MODUL","headers":["id","noModul","kodeModul","judulModul","kodeMapel","NamaMapel","Jenjang","kelas","semester","Unit","materiPokok"]},{"name":"BIAYA","headers":["No","BiayaID","KodeBiaya","NamaBiaya","Kategori","Jenjang","Target_Kelas","KelasID","SiswaID","NamaSiswa","Nominal","Periode","Wajib","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"TAGIHAN","headers":["TagihanID","NoPDKT","NamaSiswa","Kelas","KodeBiaya","NamaBiaya","TahunAjaran","Semester","TanggalTagihan","JatuhTempo","Nominal","Diskon","TotalTagihan","TanggalBayar","TotalBayar","SisaTagihan","Status","Keterangan"]},{"name":"PEMBAYARAN","headers":["PembayaranID","TagihanID","InvoiceID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Nominal","Status","Catatan"]},{"name":"INVOICE","headers":["InvoiceID","PembayaranID","TagihanID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Total","Status","Catatan"]},{"name":"TABUNGAN","headers":["No","TabunganID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","Jenis","Debit","Kredit","SaldoSebelumnya","SaldoAkhir","PetugasID","Keterangan","Status","CreatedAt"]},{"name":"KAS","headers":["KasID","Tanggal","Kategori","Jenis","Masuk","Keluar","Nominal","Keterangan","Petugas","Referensi","Status","CreatedAt","UpdatedAt"]},{"name":"PENGELUARAN","headers":["PengeluaranID","Tanggal","Kategori","NamaPengeluaran","Nominal","Penerima","MetodePembayaran","BuktiUrl","PetugasID","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"JURNAL_UMUM","headers":["JurnalID","Tanggal","KodeAkun","NamaAkun","Keterangan","Debit","Kredit","Referensi","UserID","CreatedAt","UpdatedAt"]},{"name":"BIMBINGAN","headers":["BimbinganID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","GuruBKID","Konselor","JenisBimbingan","PokokMasalah","Urgensi","HasilTindakLanjut","Status","CatatanRahasia","CreatedAt","UpdatedAt"]},{"name":"PELANGGARAN","headers":["PelanggaranID","Tanggal","Jam","SiswaID","NISN","NamaSiswa","Kelas","Klasifikasi","BentukPelanggaran","Poin","Sanksi","PetugasPelapor","Status","TindakLanjutOrtu","CreatedAt","UpdatedAt"]},{"name":"KARTU_POIN_SISWA","headers":["KartuID","SiswaID","NISN","NamaSiswa","Kelas","TotalPoinPelanggaran","TotalPoinPrestasi","PoinBersih","StatusPeringatan","RekomendasiTindakan","UpdatedAt"]},{"name":"BARANG","headers":["BarangID","KodeBarang","NamaBarang","Kategori","KlasifikasiKib","Jumlah","Satuan","Lokasi","Kondisi","SumberDana","TahunPerolehan","HargaPerolehan","PenanggungJawab","Spesifikasi","QRCode","Status","CreatedAt","UpdatedAt"]},{"name":"PEMELIHARAAN","headers":["PemeliharaanID","NoTiket","BarangID","KodeBarang","NamaBarang","Lokasi","TglLapor","Pelapor","DeskripsiKerusakan","TingkatKerusakan","TindakanPerbaikan","TeknisiVendor","EstimasiBiaya","Status","TglSelesai","KeteranganHasil","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN_BARANG","headers":["PeminjamanBarangID","NoPeminjaman","NamaPeminjam","RolePeminjam","KelasAtauUnit","Kontak","BarangID","NamaBarang","Jumlah","TglPinjam","TglKembaliRencana","TglKembaliRealisasi","Keperluan","Status","Petugas","CatatanKondisi","CreatedAt","UpdatedAt"]},{"name":"SURAT_MASUK","headers":["SuratMasukID","NoAgenda","NoSuratAsal","TanggalSurat","TanggalDiterima","Pengirim","KategoriPengirim","Perihal","Sifat","StatusDisposisi","InstruksiDisposisi","DiteruskanKepada","TenggatWaktu","CatatanKepsek","LampiranNama","LampiranUrl","PenerimaBerkas","CreatedAt"]},{"name":"SURAT_KELUAR","headers":["SuratKeluarID","NoSurat","KodeKlasifikasi","TanggalSurat","JenisSurat","Penerima","AlamatPenerima","Perihal","IsiSurat","Penandatangan","JabatanPenandatangan","Status","SiswaID","NamaSiswa","NISN","Kelas","Keperluan","Tembusan","CreatedAt"]},{"name":"FILE","headers":["FileID","Kategori","Modul","NamaFile","NamaAsli","URL","Ukuran","TipeFile","UploadBy","TanggalUpload","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"ARSIP","headers":["ArsipID","NomorDokumen","JudulDokumen","Kategori","TahunAjaran","TahunTerbit","FormatFile","UkuranFile","FileUrl","Pengunggah","TingkatAkses","Deskripsi","Tags","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"BUKU","headers":["BukuID","KodeBuku","ISBN","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","LokasiRak","StokTotal","StokTersedia","Deskripsi","CoverUrl","Status","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN","headers":["PeminjamanID","KodePeminjaman","BukuID","JudulBuku","PeminjamID","NamaPeminjam","TipePeminjam","KelasOrDepartemen","TanggalPinjam","TenggatKembali","TanggalKembali","Status","Denda","Catatan","PetugasID","CreatedAt","UpdatedAt"]},{"name":"DENDA","headers":["DendaID","PeminjamanID","KodePeminjaman","NamaPeminjam","JudulBuku","Tanggal","Nominal","Status","TanggalBayar","PetugasID","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGUNJUNG_PERPUS","headers":["PengunjungID","Tanggal","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","Keperluan","WaktuMasuk","WaktuKeluar","CreatedAt"]},{"name":"WA_LOG","headers":["IDPesan","Kategori","NamaPenerima","PeranPenerima","NomorWhatsApp","IsiPesan","Status","WaktuKirim","Pengirim"]},{"name":"EKSKUL","headers":["KodeEkskul","NamaEkskul","Kategori","NamaPembina","HariLatihan","WaktuLatihan","TempatLatihan","Kuota","Deskripsi","Status","CreatedAt","UpdatedAt"]},{"name":"EKSKUL_ANGGOTA","headers":["KodeEkskul","NamaEkskul","SiswaID","NIS","NamaSiswa","Kelas","Jabatan","TanggalBergabung","NilaiRapor","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"MADING_BERITA","headers":["IDMading","Judul","Kategori","Konten","Penulis","PeranPenulis","TanggalPublikasi","Status","Prioritas","TargetAudiens","GambarUrl","LampiranUrl","CreatedAt"]},{"name":"WEB_CONFIG","headers":["appName","subJudulNavbar","judulSidebar","logoUrl","heroImageUrl","teksHero","heroBaris1","heroBaris2","heroSubteks","heroHeadline","heroSubheadline","sambutanKepsek","visiSekolah","misiSekolah","videoProfilUrl","waConsultation","instagramUrl","facebookUrl","youtubeUrl","npsn","kepalaSekolah","academicYearActive","footerJudul","footerAlamat","footerTelepon","footerEmail","footerHakCipta","linkFb","linkIg","linkYt","linkTg","pendaftaranStatus","runningText","alur1_judul","alur1_desc","alur2_judul","alur2_desc","alur3_judul","alur3_desc","alur4_judul","alur4_desc","visi","misi"]},{"name":"SUARA_KOMUNITAS","headers":["id","nama","peran","teks","status","tanggal","createdAt"]},{"name":"STRUKTUR_ORGANISASI","headers":["PejabatID","NamaLengkap","Jabatan","Kategori","HierarkiLevel","ParentJabatan","NoHP","Email","FotoUrl","Tupoksi","Status","Urutan","CreatedAt","UpdatedAt"]},{"name":"JADWAL_PIKET","headers":["PiketID","Tipe","Hari","NamaPetugas","Peran","LokasiTugas","JamMulai","JamSelesai","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"RAPAT","headers":["RapatID","Tanggal","Waktu","JudulRapat","Kategori","Tempat","PemimpinRapat","Notulis","Agenda","HasilNotulen","DaftarHadirUrl","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"E_VOTING","headers":["VotingID","NoKandidat","NamaKetua","NamaWakil","Visi","Misi","FotoKandidatUrl","TotalSuara","Persentase","Status","TahunPeriode","CreatedAt","UpdatedAt"]},{"name":"KOMITE_SEKOLAH","headers":["AnggotaID","Nama","Jabatan","Unsur","NoHP","Email","Periode","ProgramKerja","Status","CreatedAt","UpdatedAt"]},{"name":"UKS","headers":["UksID","Tanggal","SiswaID","NamaSiswa","Kelas","Keluhan","DiagnosaAwal","Tindakan","ObatDiberikan","PetugasPiket","Rujukan","Status","CreatedAt","UpdatedAt"]},{"name":"KOPERASI","headers":["TransaksiID","Tanggal","TipeTransaksi","AnggotaID","NamaAnggota","Kategori","NamaBarang","Jumlah","HargaSatuan","Total","MetodeBayar","Petugas","Keterangan","CreatedAt","UpdatedAt"]},{"name":"KANTIN","headers":["KantinID","Tanggal","NamaStan","MenuMakanan","Kategori","StokAwal","Terjual","Sisa","Harga","TotalOmset","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGADUAN","headers":["AduanID","Tanggal","PengirimNama","Kategori","Subjek","IsiPengaduan","BuktiFotoUrl","Kontak","Status","Tanggapan","PetugasTindakLanjut","WaktuSelesai","CreatedAt","UpdatedAt"]},{"name":"DONASI_WAKAF","headers":["DonasiID","Tanggal","NamaDonatur","Tipe","ProgramDonasi","Nominal","BarangBentuk","MetodePembayaran","BuktiTransferUrl","DoaHarapan","StatusVerifikasi","PenyaluranStatus","Petugas","CreatedAt","UpdatedAt"]},{"name":"ANTRIAN","headers":["AntrianID","Tanggal","NomorAntrian","KodeLayanan","NamaLayanan","NamaPemohon","NoLoket","Petugas","WaktuAmbil","WaktuPanggil","WaktuSelesai","Status","Catatan","CreatedAt","UpdatedAt"]},{"name":"ORGANISASI_SISWA","headers":["OsisID","TahunAjaran","Jabatan","SiswaID","NamaSiswa","Kelas","NoHP","ProgramKerjaUtama","Status","CreatedAt","UpdatedAt"]},{"name":"MONITORING_SUPERVISI","headers":["SupervisiID","Tanggal","GuruID","NamaGuru","Mapel","Kelas","Supervisor","AspekPerencanaan","AspekPelaksanaan","AspekEvaluasi","SkorAkhir","Predikat","CatatanRekomendasi","CreatedAt","UpdatedAt"]},{"name":"PENJAMINAN_MUTU","headers":["PmiID","TahunAjaran","StandarNasional","IndikatorMutu","KondisiSekolah","NilaiCapaian","TargetMutu","RencanaTindakLanjut","PenanggungJawab","Status","CreatedAt","UpdatedAt"]},{"name":"AKREDITASI","headers":["AkreditasiID","Komponen","ButirInstrumen","DeskripsiKriteria","BuktiFisikNama","BuktiFisikUrl","SkorAuditInternal","StatusVerifikasi","CatatanAsesor","UpdatedAt"]},{"name":"KOKURIKULER","headers":["KegiatanID","NamaProyek","TemaP5","Fasilitator","TargetKelas","Semester","TahunAjaran","DeskripsiProyek","Status","CreatedAt","UpdatedAt"]},{"name":"SETTING","headers":["Key","Value","Deskripsi","Kategori","UpdatedAt"]},{"name":"REFERENSI","headers":["Kategori","Kode","Nama","Urutan","Keterangan","Aktif"]},{"name":"USERS","headers":["UserID","Username","Password","RoleID","Nama","NIP_NISN","Email","NoHP","Status","LastLogin","Token","CreatedAt","UpdatedAt"]},{"name":"ROLE","headers":["RoleID","NamaRole","Kategori","Keterangan","JumlahUser","Aktif"]},{"name":"HAK_AKSES","headers":["HakAksesID","RoleID","MenuID","Create","Read","Update","Delete","Approve","Export","Import"]},{"name":"MENU","headers":["MenuID","ParentID","NamaMenu","Icon","URL","Urutan","Status"]},{"name":"RAPOR_PENDIDIKAN","headers":["RaporMutuID","Tahun","Jenjang","KodeIndikator","NamaIndikator","SkorCapaian","LabelCapaian","Kategori","SkorTahunLalu","DeltaPerubahan","RekomendasiPBD","UpdatedAt"]},{"name":"JADWAL_UJIAN","headers":["JadwalUjianID","UjianID","NamaUjian","Mapel","Kelas","Tanggal","JamMulai","JamSelesai","Ruang","Proktor","Token","Status","CreatedAt"]},{"name":"E_MONEY","headers":["EMoneyID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","JenisTransaksi","Masuk","Keluar","SaldoSebelumnya","SaldoAkhir","Merchant_Kantin","Keterangan","Petugas","Status","CreatedAt"]},{"name":"RKAS","headers":["RkasID","TahunAjaran","KodeKegiatan","Program","NamaKegiatan","SumberDana","KategoriBelanja","Volume","Satuan","HargaSatuan","JumlahAnggaran","Realisasi","SisaAnggaran","Triwulan","PenanggungJawab","Status","CreatedAt"]},{"name":"PENDAPATAN","headers":["PendapatanID","Tanggal","SumberDana","Kategori","Uraian","Nominal","MetodePembayaran","NoBukti","PenanggungJawab","Keterangan","Status","CreatedAt"]},{"name":"HONORARIUM","headers":["HonorID","PeriodeBulan","TahunAjaran","GuruID","NIP","NamaGuru","Jabatan","JamMengajar","TarifPerJam","Tunjangan","Potongan","TotalDiterima","StatusBayar","TanggalBayar","MetodeBayar","Keterangan","CreatedAt"]},{"name":"PIP","headers":["PipID","JenisProgram","SiswaID","NISN","NamaSiswa","Kelas","NomorKartu","BankPenyalur","NoRekening","Tahap_Periode","NominalBantuan","TanggalCair","StatusPenyaluran","BuktiUrl","Keterangan","CreatedAt"]},{"name":"SANTUNAN_LOG","headers":["SantunanID","BantuanID","Tanggal","TanggalPenyaluran","TahunAjaran","Semester","KategoriProgram","JenisBantuan","KategoriPenerima","SiswaID","NoPDKT","NISN","NamaSiswa","Kelas","Kelurahan","StatusYatim","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","TahapPeriode","Nominal","BentukBantuan","Donatur_Sumber","SumberDana_Donatur","Penyalur","BuktiUrl","BuktiPenyaluranUrl","Keterangan","Status","StatusPenyaluran","CreatedAt"]},{"name":"MPLS","headers":["MplsID","KategoriMPLS","Tanggal","Waktu","JudulKegiatan_Materi","Narasumber_Pembina","Gugus_Kelompok","SiswaID","NISN","NamaSiswa","StatusKehadiran","SkorEvaluasi","LampiranUrl","Keterangan","Status","CreatedAt"]},{"name":"TATA_TERTIB","headers":["AturanID","Kategori","Pasal_Kode","UraianAturan","TingkatPelanggaran","PoinSanksi","TindakLanjut","Status","UpdatedAt"]},{"name":"MUTASI_SISWA","headers":["MutasiID","TanggalMutasi","JenisMutasi","SiswaID","NISN","NamaSiswa","KelasAsal","SekolahAsal_Tujuan","NoSuratPindah","AlasanMutasi","Status","Petugas","CreatedAt"]},{"name":"SARPRAS_RUANGAN","headers":["RuanganID","KodeRuang","NamaRuang","Gedung_Lantai","LuasM2","Kapasitas","Kondisi","PenanggungJawab","FotoUrl","Keterangan","Status","CreatedAt"]},{"name":"SARPRAS_USULAN","headers":["UsulanID","Tanggal","Jenis","NamaBarang","Kategori","Jumlah","Satuan","EstimasiHarga","TotalEstimasi","UnitPengusul","Prioritas","AlasanKebutuhan","StatusPersetujuan","DisetujuiOleh","CreatedAt"]},{"name":"PERPUS_PERMINTAAN","headers":["PermintaanID","TanggalAjuan","PemohonID","NamaPemohon","KelasOrUnit","BukuID","JudulBuku","KodeDDC","TanggalDibutuhkan","Status","Petugas","Catatan","CreatedAt"]},{"name":"BUKU_DIGITAL","headers":["EbookID","KodeDDC","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","Jenjang","FormatFile","FileUrl","CoverUrl","JumlahBaca","Status","CreatedAt"]},{"name":"GURU_ARSIP","headers":["ArsipID","GuruID","NIP","NamaGuru","JudulDokumen","Kategori","TahunAjaran","Semester","FileUrl","Keterangan","TanggalUpload","Status"]},{"name":"GURU_WALI","headers":["BinaanID","TahunAjaran","GuruID","NamaGuruWali","SiswaID","NISN","NamaSiswa","Kelas","TopikBimbingan","CatatanPerkembangan","TanggalBimbingan","Status"]},{"name":"UKS_REKAM_MEDIS","headers":["RekamMedisID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","Keluhan","SuhuTubuh","Tensi","DiagnosaAwal","Tindakan","ObatDiberikan","Petugas","Status","CreatedAt"]},{"name":"UKS_STOK_OBAT","headers":["ObatID","KodeObat","NamaObat","Kategori","Stok","Satuan","MinimalStok","TanggalKadaluarsa","LokasiSimpan","Status","UpdatedAt"]},{"name":"UKS_RUJUKAN_PUSKESMAS","headers":["RujukanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KeluhanUtama","TindakanAwal","TujuanFaskes","NamaPendamping","KontakOrtu","Status","CreatedAt"]},{"name":"PIKET_GURU","headers":["PiketGuruID","Hari","Tanggal","GuruID","NamaGuru","LokasiPos","Shift_Jam","StatusHadir","CatatanKejadian","CreatedAt"]},{"name":"PIKET_SISWA","headers":["PiketSiswaID","Hari","Kelas","SiswaID","NamaSiswa","TugasPiket","Keterangan","Status","CreatedAt"]},{"name":"BUKU_TAMU_GERBANG","headers":["TamuID","Tanggal","JamMasuk","JamKeluar","NamaTamu","Instansi_Alamat","NoHP","BertemuDengan","Keperluan","PetugasPiket","Foto_TTD","Status","CreatedAt"]},{"name":"SURAT_PENGAJUAN","headers":["PengajuanID","TanggalPengajuan","PemohonID","NamaPemohon","Peran","Kelas","JenisSurat","Keperluan","DataPendukungJSON","StatusPengajuan","NomorSuratTerbit","FileSuratUrl","DiprosesOleh","Catatan","CreatedAt"]},{"name":"TEMPLATE_SURAT","headers":["TemplateID","KodeTemplate","NamaTemplate","Kategori","IsiTemplateHTML","Variabel","Status","UpdatedAt"]},{"name":"TURNAMEN_EDUKATIF","headers":["TurnamenID","NamaTurnamen","Kategori","Tanggal","Babak","PesertaA","PesertaB","SkorA","SkorB","Pemenang","PiagamUrl","Status","CreatedAt"]},{"name":"KAHOOT_LIVE","headers":["RoomID","PinRoom","JudulKuis","Mapel","Host","SoalJSON","JumlahPeserta","PeringkatJSON","StatusRoom","CreatedAt"]},{"name":"GAME_EDUKATIF_SKOR","headers":["SkorID","NamaGame","Kategori","SiswaID","NamaSiswa","Kelas","Skor","Level","WaktuDetik","Tanggal","CreatedAt"]},{"name":"WEB_DOWNLOADS","headers":["DownloadID","Judul","Kategori","Deskripsi","FileUrl","UkuranFile","TanggalUpload","JumlahUnduhan","Status"]},{"name":"WEB_GALLERY","headers":["GaleriID","JudulFoto","Kategori","Deskripsi","ImageUrl","TanggalKegiatan","Fotografer","Status"]},{"name":"BEL_SEKOLAH","headers":["BelID","Hari","Jam","NamaSesi","TipeSuara","TeksPengumumanTTS","AudioUrl","Aktif","CreatedAt"]},{"name":"BACKUP_LOG","headers":["BackupID","Tanggal","Waktu","TipeOperasi","CakupanSheet","JumlahRecord","UkuranFile","Pelaku","Status","Keterangan"]},{"name":"PROGRAM_KERJA_OSIS","headers":["ProkerID","TahunAjaran","NamaKegiatan","BidangSekbid","TanggalPelaksanaan","AnggaranDiajukan","RealisasiAnggaran","PenanggungJawab","LPJUrl","Status","CreatedAt"]},{"name":"UKS_PEMERIKSAAN_FASILITAS","headers":["PemeriksaanID","Tanggal","LokasiUKS","ChecklistKebersihan","KelengkapanAlat","KetersediaanAir","KondisiKasur_Tandu","PetugasPemeriksa","Temuan","TindakLanjut","Status","CreatedAt"]},{"name":"KOPERASI_KATALOG","headers":["ProdukID","KodeProduk","NamaProduk","Kategori","Ukuran_Atribut","HargaBeli","HargaJual","Stok","Satuan","Supplier","Status","UpdatedAt"]},{"name":"KOPERASI_SIMPAN_PINJAM","headers":["SimpanPinjamID","Tanggal","GuruID","NamaGuru","JenisTransaksi","SimpananPokok","SimpananWajib","PinjamanPokok","AngsuranKe","Nominal","SisaPinjaman","Status","Petugas","CreatedAt"]},{"name":"KANTIN_MENU","headers":["MenuID","KodeMenu","NamaStan","NamaMenu","Kategori","Harga","StokHarian","Satuan","StatusHalal_Sehat","Status","UpdatedAt"]},{"name":"RAPAT_PRESENSI","headers":["PresensiRapatID","RapatID","Tanggal","JudulRapat","PesertaID","NamaPeserta","Jabatan","StatusHadir","WaktuHadir","TandaTanganUrl","Catatan","CreatedAt"]},{"name":"KOMITE_ASPIRASI","headers":["AspirasiID","Tanggal","NamaOrtu_Masyarakat","NamaSiswa","Kelas","Kategori","TopikAspirasi","Usulan_Masukan","TanggapanKomite","StatusTindakLanjut","CreatedAt"]},{"name":"ANTRIAN_LOKET","headers":["LoketID","KodeLayanan","NamaLayanan","NomorLoket","NamaPetugas","Deskripsi","StatusLoket","PengaturanSuaraTTS","UpdatedAt"]},{"name":"PENJAMINAN_MUTU_AUDIT","headers":["AuditMutuID","TahunAjaran","StandarSNP","AspekEDS","SkorEDS","TemuanAudit","AkarMasalah","RekomendasiPerbaikan","Auditor","TanggalAudit","Status"]},{"name":"SARPRAS_PEMERIKSAAN","headers":["PemeriksaanSarprasID","Tanggal","RuanganID","NamaRuangan","BarangID","NamaBarang","KondisiFisik","Kelayakan","Pemeriksa","CatatanTemuan","StatusTindakLanjut","CreatedAt"]},{"name":"SARPRAS_PENGADAAN","headers":["PengadaanID","Tanggal","UsulanID","NamaBarang","Kategori","Jumlah","Satuan","HargaSatuan","TotalBiaya","SumberDana","Vendor_Toko","NoFaktur_PO","StatusPengadaan","PenanggungJawab","CreatedAt"]},{"name":"JENIS_UJIAN","headers":["JenisUjianID","Kode","NamaJenisUjian","BobotNilai","MinimalKKM","DurasiDefaultMenit","Keterangan","Status"]},{"name":"PENGUMUMAN_KELUARGA","headers":["PengumumanKeluargaID","Tanggal","Judul","TargetKelas_Siswa","IsiPesan","Kategori","KirimWhatsApp","Pengirim","Status","CreatedAt"]},{"name":"CATATAN_KHUSUS_SISWA","headers":["CatatanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KategoriCatatan","UraianCatatan","TindakLanjut","Pencatat","SifatRahasia","CreatedAt"]},{"name":"ALAT_POLLING","headers":["PollingID","Tanggal","Pertanyaan","OpsiJSON","TotalPemilih","Kelas","Pembuat","Status","CreatedAt"]},{"name":"BERKAS_KEUANGAN","headers":["BerkasID","NomorBerkas","NamaBerkas","Kategori","TahunAnggaran","TanggalUpload","DiunggahOleh","FileUrl","FileSize","Status","Keterangan","CreatedAt"]},{"name":"EKSKUL_JADWAL","headers":["JadwalEkskulID","KodeEkskul","NamaEkskul","Hari","Tanggal","WaktuMulai","WaktuSelesai","Tempat","Pembina","MateriKegiatan","Status","Keterangan","CreatedAt"]},{"name":"ELEARNING_KUIS","headers":["KuisID","Tipe","Judul","Mapel","Kelas","Guru","DurasiMenit","SoalJSON","JumlahSoal","SkorTertinggi","Status","CreatedAt"]},{"name":"PERPUS_ANGGOTA","headers":["AnggotaPerpusID","NoKartuPerpus","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","TanggalDaftar","MasaBerlaku","Status","CreatedAt"]},{"name":"KODE_DDC","headers":["KodeDDC","RentangKelas","NamaKlasifikasi","SubBidang","LokasiRak","Keterangan","Status"]},{"name":"KALENDER_KEGIATAN","headers":["KegiatanID","Tanggal","TanggalSelesai","Judul","Kategori","Lokasi","PenanggungJawab","Status","Keterangan","CreatedAt"]},{"name":"WEB_FAQ","headers":["FaqID","Kategori","Pertanyaan","Jawaban","Urutan","Status","UpdatedAt"]},{"name":"RIWAYAT_GENERATOR","headers":["WAKTU","JENIS","JENJANG","KELAS","SEMESTER","MAPEL","JUMLAH","STATUS","CATATAN"]},{"name":"Penilaian_Non_Dapodik","headers":["Timestamp","Nama Pengisi","Kelas","Nama Siswa","NIS/ID Siswa","Kelurahan","Status","Kedisiplinan","Tanggung Jawab","Kesantunan","Etika","Integritas","Kerja Sama","Partisipasi","Kerapian","Kebersihan","Kreativitas","Inovasi","Pengembangan Diri","Kepemimpinan","Kemandirian","Empati","Toleransi","Komunikasi","Ketekunan","Religiusitas","Nasionalisme","Kejujuran","Inisiatif","Kepercayaan Diri","Pengendalian Diri","Sportivitas","Peduli Lingkungan","Gotong Royong","Adaptabilitas","Manajemen Waktu","Literasi Digital","Skor Mentah Aspek","Karakter & Etika (15%)","Disiplin & Kemandirian (10%)","Sosial & Kepemimpinan (5%)","Kreativitas & Pengembangan (5%)","Nilai Aspek (100)","Nilai Kehadiran","Nilai Tabungan","Nilai Keuangan (100)","Nilai Keseluruhan","Predikat Akhir","Rangking","Catatan Tambahan"]}];
    var result = {};

    schemas.forEach(function(schema) {
      var sheet = getSheetCaseInsensitive_(ss, schema.name);
      if (!sheet) {
        result[schema.name] = [];
        return;
      }
      var data = sheet.getDataRange().getValues();
      if (data.length <= 1) {
        result[schema.name] = [];
        return;
      }
      var headers = data[0];
      var rows = data.slice(1).map(function(row) {
        var obj = {};
        headers.forEach(function(h, idx) {
          obj[h] = formatSheetCellForJson_(row[idx], h);
        });
        return obj;
      });
      result[schema.name] = rows;
    });

    return { status: 'success', success: true, data: result };
  } catch (err) {
    return { status: 'error', success: false, message: err.toString() };
  }
}

/**
 * Read Single Sheet Data as Object Array
 */
function getTableData(sheetName, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', success: false, message: 'Spreadsheet tidak dapat dibuka.' };
    var sheet = getSheetCaseInsensitive_(ss, sheetName);
    if (!sheet) {
      if (String(sheetName || '').trim().toUpperCase() === 'PENILAIAN_NON_DAPODIK') {
        return {
          status: 'success',
          success: true,
          data: [],
          headers: ["Timestamp","Nama Pengisi","Kelas","Nama Siswa","NIS/ID Siswa","Kelurahan","Status","Kedisiplinan","Tanggung Jawab","Kesantunan","Etika","Integritas","Kerja Sama","Partisipasi","Kerapian","Kebersihan","Kreativitas","Inovasi","Pengembangan Diri","Kepemimpinan","Kemandirian","Empati","Toleransi","Komunikasi","Ketekunan","Religiusitas","Nasionalisme","Kejujuran","Inisiatif","Kepercayaan Diri","Pengendalian Diri","Sportivitas","Peduli Lingkungan","Gotong Royong","Adaptabilitas","Manajemen Waktu","Literasi Digital","Skor Mentah Aspek","Karakter & Etika (15%)","Disiplin & Kemandirian (10%)","Sosial & Kepemimpinan (5%)","Kreativitas & Pengembangan (5%)","Nilai Aspek (100)","Nilai Kehadiran","Nilai Tabungan","Nilai Keuangan (100)","Nilai Keseluruhan","Predikat Akhir","Rangking","Catatan Tambahan"]
        };
      }
      return { status: 'error', success: false, message: 'Sheet ' + sheetName + ' tidak ditemukan.' };
    }
    
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) {
      return { status: 'success', success: true, data: [], headers: data[0] || [] };
    }
    
    var headers = data[0];
    var rows = data.slice(1).map(function(row) {
      var obj = {};
      headers.forEach(function(h, idx) {
        obj[h] = formatSheetCellForJson_(row[idx], h);
      });
      return obj;
    });

    return { status: 'success', success: true, data: rows, headers: headers };
  } catch (err) {
    return { status: 'error', success: false, message: err.toString() };
  }
}

/**
 * Insert Single Record into Specified Sheet
 */
function insertTableRecord(sheetName, recordData, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', success: false, message: 'Spreadsheet tidak ditemukan.' };
    var sheet = getSheetCaseInsensitive_(ss, sheetName);
    if (!sheet) {
      var resolvedInsertName = String(sheetName || '').trim().toUpperCase() === 'PENILAIAN_NON_DAPODIK' ? 'Penilaian_Non_Dapodik' : sheetName;
      sheet = ss.insertSheet(resolvedInsertName);
      var schemas = [{"name":"LOG","headers":["LogID","UserID","Username","Tanggal","Aktivitas","Modul","IP","Device","Browser","CreatedAt"]},{"name":"AUDIT_LOG","headers":["AuditID","UserID","Username","Tabel","RecordID","Field","ValueLama","ValueBaru","Tanggal","CreatedAt"]},{"name":"SESSIONS","headers":["SessionID","UserID","Username","Token","IPAddress","Device","LoginAt","ExpiredAt","Status"]},{"name":"NOTIFIKASI","headers":["NotifID","UserID","Judul","Pesan","Tipe","Link","IsRead","DibacaPada","CreatedAt"]},{"name":"SISWA","headers":["NoPDKT","TahunMasuk","NISN","NamaLengkap","JenisKelamin","TempatLahir","TanggalLahir","NIK","AnakKe","Saudara","Agama","GolonganDarah","TinggiBadan","BeratBadan","Prestasi","Hobi","CatatanPenting","Alamat","RT","RW","Kelurahan","Kecamatan","Kota","Provinsi","KodePos","JenisTinggal","AlatTransportasi","NomorHP","Email","AsalSekolah","SKHUN","PenerimaKPS","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","NomorPIP","PenerimaSantunan","PasFoto","NomorKartuKeluarga","NamaAyah","NIKAyah","TempatLahirAyah","TanggalLahirAyah","PendidikanAyah","PekerjaanAyah","PenghasilanAyah","TeleponAyah","StatusAyah","NamaIbu","NIKIbu","TempatLahirIbu","TanggalLahirIbu","PendidikanIbu","PekerjaanIbu","PenghasilanIbu","TeleponIbu","StatusIbu","StatusYatim","NamaWali","TempatLahirWali","TanggalLahirWali","PendidikanWali","PekerjaanWali","PenghasilanWali","Hubungan","TeleponWali","AktaKelahiran","KartuKeluarga","KIA","KTPAyah","KTPIbu","Ijazah","KTPWali","Rapor","SuratPindah","SuratKeterangan","SuratDomisili","SKTMUrl","KartuKJPUrl","BukuRekeningKJPUrl","SuratKematianAyahUrl","SuratKematianIbuUrl","StatusBekerja","KelompokBelajar","CatatanSosial","FormPendaftaran","SPernyataan","SKesanggupan","BerkasLainnya","Status","KelasSaatIni","2023","2024","2025","2026","2027"]},{"name":"ORANG_TUA","headers":["OrtuID","SiswaID","NamaSiswa","NISN","Hubungan","Nama","NIK","TempatLahir","TanggalLahir","Pendidikan","Pekerjaan","Penghasilan","NoHP","Alamat","StatusHidup","CreatedAt","UpdatedAt"]},{"name":"YATIM_PIATU","headers":["YatimID","NoPDKT","NISN","NamaSiswa","Kelas","StatusYatim","NamaAyah","StatusAyah","NamaIbu","StatusIbu","NamaWali","NoHPWali","Alamat","PenerimaKPS_PIP","PenerimaPIP","NomorPIP","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaSantunan","SKTMUrl","Keterangan","CreatedAt","UpdatedAt"]},{"name":"REKAP_SISWA_KELURAHAN","headers":["RekapKelurahanID","NamaSiswa","NISN","RW","RT","Kelurahan","Kecamatan","Kota","Kelas","Status","JenisKelamin","Alamat","NamaAyah","NamaIbu","NoHP","StatusYatim","CreatedAt","UpdatedAt"]},{"name":"PRESTASI_SISWA","headers":["PrestasiID","SiswaID","NISN","NamaSiswa","Kelas","NamaPrestasi","Bidang","Tingkat","Peringkat","Tahun","Penyelenggara","NoSertifikat","SertifikatUrl","PoinReward","Status","CreatedAt"]},{"name":"KENAIKAN_KELAS","headers":["KenaikanID","SiswaID","NISN","NamaSiswa","KelasAsal","KelasTujuan","TahunAjaran","Semester","StatusKenaikan","CatatanKeputusan","TanggalProses","CreatedAt","UpdatedAt"]},{"name":"KELULUSAN","headers":["KelulusanID","SiswaID","NISN","NamaSiswa","KelasTerakhir","TahunLulus","NomorSKL","NomorIjazah","NilaiAkhir","Predikat","StatusKelulusan","Keterangan","TanggalLulus","CreatedAt","UpdatedAt"]},{"name":"ALUMNI","headers":["AlumniID","Nama","NISN","JenisKelamin","KelasTerakhir","TahunLulus","StatusLanjut","NamaKampus_Instansi","Jurusan_Pekerjaan","Kontak","Email","Alamat","CreatedAt"]},{"name":"GURU","headers":["GuruID","NIK","NIP","NUPTK","Nama","Gelar","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NoHP","Email","Jabatan","WaliKelas","StatusKepegawaian","Pendidikan","Jurusan","TMT","Status","Foto","CreatedAt","UpdatedAt"]},{"name":"JABATAN_GTK","headers":["JabatanID","NamaJabatan","TugasUtama","Eselon_Tingkat","BebanJam","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"RIWAYAT_MENGAJAR","headers":["RiwayatID","GuruID","NamaGuru","TahunAjaran","Semester","Mapel","Kelas","JumlahJam","StatusSK","NoSKMengajar","CreatedAt"]},{"name":"FORM_FIELDS","headers":["key","label","type","grid","required","show","options","modul","formId","placeholder","urutan","keterangan"]},{"name":"SPMB_PENDAFTAR","headers":["NoRegistrasi","NamaCalonSiswa","NISN","NIK","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NamaAyah","NamaIbu","Kontak","JalurMasuk","AsalSekolah","StatusBerkas","SkorSeleksi","HasilKeputusan","NoPDKT","KelompokMPLS","StatusDaftarUlang","UkuranSeragam","TanggalDaftar","CreatedAt"]},{"name":"SPMB_VERIFIKASI","headers":["VerifikasiID","NoRegistrasi","NamaCalonSiswa","NISN","StatusBerkas","AktaKelahiran","KartuKeluarga","Ijazah","KTPOrtu","PasFoto","SuratPernyataan","CatatanVerifikasi","Verifikator","TanggalVerifikasi"]},{"name":"SPMB_SELEKSI","headers":["SeleksiID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","NilaiAkademik","NilaiWawancara","NilaiPrestasi","NilaiTesTulis","SkorSeleksi","Ranking","Rekomendasi","StatusSeleksi"]},{"name":"SPMB_PENGUMUMAN","headers":["PengumumanID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","SkorSeleksi","HasilKeputusan","NomorSK","TanggalPengumuman","CatatanKelulusan"]},{"name":"SPMB_DAFTAR_ULANG","headers":["DaftarUlangID","NoRegistrasi","NamaCalonSiswa","NISN","NoPDKT","KelasDiterima","KelompokMPLS","StatusDaftarUlang","TanggalDaftarUlang","UkuranSeragam","PembayaranAwal","Catatan"]},{"name":"DAPODIK_VALIDASI","headers":["ValidasiID","SiswaID","NISN","NIK","NoKK","NamaSiswa","NamaIbuKandung","TanggalLahir","StatusDapodik","CatatanInvalid","TglValidasi","UpdatedAt","TahunAjaran","Buktiterdaftar"]},{"name":"TAHUN_AJARAN","headers":["TAID","Nama","TahunMulai","TahunSelesai","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"SEMESTER","headers":["SemesterID","Nama","TahunAjaranID","TahunPelajaran","Semester","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"JENJANG","headers":["JenjangID","Kode","NamaJenjang","TingkatAwal","TingkatTengah","TingkatAkhir","Keterangan","Aktif"]},{"name":"KELAS","headers":["KelasID","NamaKelas","JenjangID","Tingkat","WaliKelasID","NamaWaliKelas","NamaTutor","Ruangan","Kapasitas","TahunAjaran","Status"]},{"name":"MAPEL","headers":["MapelID","Kode","NamaMapel","Kategori","KKM","GuruID","GuruPengampu","Jenjang","Kelas","Kelompok","Fase","BebanJP","Status"]},{"name":"HARI_LIBUR","headers":["HariLiburID","Tanggal","TanggalSelesai","Nama","Jenis","TahunAjaran","Keterangan"]},{"name":"JADWAL","headers":["JadwalID","Hari","JamMulai","JamSelesai","KelasID","NamaKelas","MapelID","NamaMapel","GuruID","NamaGuru","Ruangan","TAID","SemesterID","Status","CreatedAt","UpdatedAt"]},{"name":"AGENDA","headers":["AgendaID","Tanggal","GuruID","NamaGuru","MapelID","NamaMapel","KelasID","NamaKelas","JamKe","MateriPokok","KegiatanPembelajaran","KehadiranSiswa","Hambatan","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"ABSENSI","headers":["AbsenID","Tanggal","SiswaID","NISN","NamaSiswa","KelasID","NamaKelas","JamMasuk","JamPulang","Status","Keterangan","Lokasi","Latitude","Longitude","QRCode","PetugasID","CreatedAt","UpdatedAt"]},{"name":"ABSENSI_GURU","headers":["AbsenGuruID","Tanggal","GuruID","NIP","NamaGuru","JamMasuk","JamPulang","Status","Lokasi","Latitude","Longitude","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PERIZINAN","headers":["IzinID","Tanggal","TipePengaju","SiswaID","NISN","NamaSiswa","Kelas","GuruID","NIP","NamaGuru","JenisIzin","Keterangan","TanggalMulai","TanggalSelesai","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","CreatedAt","UpdatedAt"]},{"name":"IZIN_SAKIT_SISWA","headers":["IzinID","SiswaID","NISN","NamaSiswa","Kelas","TanggalMulai","TanggalSelesai","JenisIzin","Alasan","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"IZIN_CUTI_GURU","headers":["CutiID","GuruID","NIP","NamaGuru","TanggalMulai","TanggalSelesai","JenisCuti","Alasan","LampiranUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"REKAP_PRESENSI","headers":["RekapID","PeriodeBulan","TahunAjaran","Semester","Kelas","SiswaID","NISN","NamaSiswa","Hadir","Izin","Sakit","Alpa","Terlambat","PersentaseHadir"]},{"name":"QR_LOG","headers":["QRLogID","Tanggal","Waktu","UserID","NISN_NIP","NamaPengguna","Peran","QRCode","TipeScan","Latitude","Longitude","Device","Browser","Status","Keterangan","CreatedAt"]},{"name":"BANK_SOAL","headers":["BankSoalID","Mapel","Kelas","Kurikulum","JenisAsesmen","Durasi","Guru","JumlahSoal","TipeSoal","Kesulitan","FolderDriveGambar","Status","SoalJSON","CreatedAt","UpdatedAt","KKM","AcakSoal","AcakOpsi","TampilkanNilai","Token","TahunAjaran","Semester","Jenjang","Topik"]},{"name":"UJIAN","headers":["UjianID","BankSoalID","NamaUjian","Mapel","Kelas","JenisUjian","Tanggal","JamMulai","JamSelesai","Durasi","Peserta","Proktor","JumlahSoal","AcakSoal","AcakOpsi","TampilkanNilai","Token","Status","NilaiRataRata","CreatedAt","UpdatedAt","KKM","TahunAjaran","Semester","Jenjang","DurasiMenit","BatasPelanggaran"]},{"name":"TOKEN","headers":["TokenID","UjianID","NamaUjian","Kelas","Token","Tanggal","JamMulai","JamSelesai","DurasiMenit","Status","CreatedAt"]},{"name":"SOAL","headers":["DetailSoalID","UjianID","BankSoalID","MataPelajaran","Kelas","Jenjang","NomorSoal","Pertanyaan","LinkGambar","GambarIlustrasiUrl","FolderDriveGambar","KategoriIlustrasi","TipeSoal","PilihanA","PilihanB","PilihanC","PilihanD","PilihanE","KunciJawaban","PembahasanRasional","Bobot","CreatedAt","TingkatKesulitan","Stimulus","Kompetensi","AcakOpsi","AudioUrl","KunciAlternatif","StatusSoal","UpdatedAt"]},{"name":"JAWABAN","headers":["JawabanID","UjianID","SiswaID","NISN","NamaSiswa","Kelas","BankSoalID","NomorSoal","JawabanSiswa","KunciJawaban","IsCorrect","Nilai","Tanggal","CreatedAt"]},{"name":"DRAFT_JAWABAN","headers":["DraftID","UjianID","SiswaID","NISN","Username","JawabanJSON","SisaWaktu","LastSync","Timestamp"]},{"name":"LOG_UJIAN","headers":["LogUjianID","UjianID","SiswaID","NISN","NamaSiswa","Jenjang","Kelas","Waktu","Aktivitas","Pelanggaran","Token","IPAddress","Status","DeviceInfo","Browser","Keterangan"]},{"name":"HASIL_UJIAN","headers":["HasilUjianID","UjianID","NamaUjian","SiswaID","NISN","NamaSiswa","Kelas","Benar","Salah","TotalSoal","Nilai","Ranking","StatusTuntas","WaktuSelesai","CreatedAt","NilaiMentah","Pelanggaran","Durasi","IdJadwal","JawabanDetailJSON","Kosong","Predikat","Penalti"]},{"name":"ANALISIS_SOAL","headers":["AnalisisID","UjianID","BankSoalID","SoalID","NomorSoal","TingkatKesukaran","DayaPembeda","StatusSoal","KunciJawaban","JumlahPeserta","BenarA","BenarB","BenarC","BenarD","BenarE","Rekomendasi","CreatedAt","UpdatedAt"]},{"name":"TUGAS","headers":["TugasID","Judul","Mapel","Kelas","Guru","Tenggat","Kategori","Petunjuk","Kumpul","TotalSiswa","Status","NilaiRataRata","CreatedAt","UpdatedAt"]},{"name":"PENGUMPULAN_TUGAS","headers":["PengumpulanID","TugasID","JudulTugas","SiswaID","NISN","NamaSiswa","Kelas","Status","Nilai","CatatanGuru","FileUrl","WaktuKumpul","CreatedAt"]},{"name":"MATERI_DIGITAL","headers":["MateriID","Judul","Mapel","Kelas","Guru","Deskripsi","FileUrl","TipeMateri","UkuranFile","Status","CreatedAt"]},{"name":"CP_ATP","headers":["CpaID","Mapel","Fase","Elemen","CapaianPembelajaran","TujuanPembelajaran","AlurTujuan","Kelas","Semester"]},{"name":"NILAI","headers":["NilaiID","SiswaID","NISN","NamaSiswa","Kelas","Mapel","Guru","Semester","TahunAjaran","TipePenilaian","SumberNilai","JudulPenilaian","NilaiAngka","NilaiFormatif_TP","NilaiUTS_STS","NilaiUAS_SAS","NilaiAkhir","KKM","Predikat","CapaianKompetensi","StatusTuntas","Keterangan","TanggalPenilaian","CreatedAt","UpdatedAt"]},{"name":"RAPOR","headers":["RaporID","SiswaID","NISN","NamaSiswa","Kelas","Semester","TahunAjaran","NilaiRataRata","Ranking","StatusKenaikan","CatatanWaliKelas","TanggalRapor","CreatedAt","UpdatedAt"]},{"name":"MASTER_SILABUS","headers":["id","no","kodeJenjang","Jenjang","kelas","semester","kodeMapel","NamaMapel","noModul","temaModul","subKe","kodeSubTugas","topikSubTugas","status","keterangan","fileUrl","fileName"]},{"name":"KURIKULUM_MODUL","headers":["id","noModul","kodeModul","judulModul","kodeMapel","NamaMapel","Jenjang","kelas","semester","Unit","materiPokok"]},{"name":"BIAYA","headers":["No","BiayaID","KodeBiaya","NamaBiaya","Kategori","Jenjang","Target_Kelas","KelasID","SiswaID","NamaSiswa","Nominal","Periode","Wajib","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"TAGIHAN","headers":["TagihanID","NoPDKT","NamaSiswa","Kelas","KodeBiaya","NamaBiaya","TahunAjaran","Semester","TanggalTagihan","JatuhTempo","Nominal","Diskon","TotalTagihan","TanggalBayar","TotalBayar","SisaTagihan","Status","Keterangan"]},{"name":"PEMBAYARAN","headers":["PembayaranID","TagihanID","InvoiceID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Nominal","Status","Catatan"]},{"name":"INVOICE","headers":["InvoiceID","PembayaranID","TagihanID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Total","Status","Catatan"]},{"name":"TABUNGAN","headers":["No","TabunganID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","Jenis","Debit","Kredit","SaldoSebelumnya","SaldoAkhir","PetugasID","Keterangan","Status","CreatedAt"]},{"name":"KAS","headers":["KasID","Tanggal","Kategori","Jenis","Masuk","Keluar","Nominal","Keterangan","Petugas","Referensi","Status","CreatedAt","UpdatedAt"]},{"name":"PENGELUARAN","headers":["PengeluaranID","Tanggal","Kategori","NamaPengeluaran","Nominal","Penerima","MetodePembayaran","BuktiUrl","PetugasID","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"JURNAL_UMUM","headers":["JurnalID","Tanggal","KodeAkun","NamaAkun","Keterangan","Debit","Kredit","Referensi","UserID","CreatedAt","UpdatedAt"]},{"name":"BIMBINGAN","headers":["BimbinganID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","GuruBKID","Konselor","JenisBimbingan","PokokMasalah","Urgensi","HasilTindakLanjut","Status","CatatanRahasia","CreatedAt","UpdatedAt"]},{"name":"PELANGGARAN","headers":["PelanggaranID","Tanggal","Jam","SiswaID","NISN","NamaSiswa","Kelas","Klasifikasi","BentukPelanggaran","Poin","Sanksi","PetugasPelapor","Status","TindakLanjutOrtu","CreatedAt","UpdatedAt"]},{"name":"KARTU_POIN_SISWA","headers":["KartuID","SiswaID","NISN","NamaSiswa","Kelas","TotalPoinPelanggaran","TotalPoinPrestasi","PoinBersih","StatusPeringatan","RekomendasiTindakan","UpdatedAt"]},{"name":"BARANG","headers":["BarangID","KodeBarang","NamaBarang","Kategori","KlasifikasiKib","Jumlah","Satuan","Lokasi","Kondisi","SumberDana","TahunPerolehan","HargaPerolehan","PenanggungJawab","Spesifikasi","QRCode","Status","CreatedAt","UpdatedAt"]},{"name":"PEMELIHARAAN","headers":["PemeliharaanID","NoTiket","BarangID","KodeBarang","NamaBarang","Lokasi","TglLapor","Pelapor","DeskripsiKerusakan","TingkatKerusakan","TindakanPerbaikan","TeknisiVendor","EstimasiBiaya","Status","TglSelesai","KeteranganHasil","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN_BARANG","headers":["PeminjamanBarangID","NoPeminjaman","NamaPeminjam","RolePeminjam","KelasAtauUnit","Kontak","BarangID","NamaBarang","Jumlah","TglPinjam","TglKembaliRencana","TglKembaliRealisasi","Keperluan","Status","Petugas","CatatanKondisi","CreatedAt","UpdatedAt"]},{"name":"SURAT_MASUK","headers":["SuratMasukID","NoAgenda","NoSuratAsal","TanggalSurat","TanggalDiterima","Pengirim","KategoriPengirim","Perihal","Sifat","StatusDisposisi","InstruksiDisposisi","DiteruskanKepada","TenggatWaktu","CatatanKepsek","LampiranNama","LampiranUrl","PenerimaBerkas","CreatedAt"]},{"name":"SURAT_KELUAR","headers":["SuratKeluarID","NoSurat","KodeKlasifikasi","TanggalSurat","JenisSurat","Penerima","AlamatPenerima","Perihal","IsiSurat","Penandatangan","JabatanPenandatangan","Status","SiswaID","NamaSiswa","NISN","Kelas","Keperluan","Tembusan","CreatedAt"]},{"name":"FILE","headers":["FileID","Kategori","Modul","NamaFile","NamaAsli","URL","Ukuran","TipeFile","UploadBy","TanggalUpload","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"ARSIP","headers":["ArsipID","NomorDokumen","JudulDokumen","Kategori","TahunAjaran","TahunTerbit","FormatFile","UkuranFile","FileUrl","Pengunggah","TingkatAkses","Deskripsi","Tags","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"BUKU","headers":["BukuID","KodeBuku","ISBN","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","LokasiRak","StokTotal","StokTersedia","Deskripsi","CoverUrl","Status","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN","headers":["PeminjamanID","KodePeminjaman","BukuID","JudulBuku","PeminjamID","NamaPeminjam","TipePeminjam","KelasOrDepartemen","TanggalPinjam","TenggatKembali","TanggalKembali","Status","Denda","Catatan","PetugasID","CreatedAt","UpdatedAt"]},{"name":"DENDA","headers":["DendaID","PeminjamanID","KodePeminjaman","NamaPeminjam","JudulBuku","Tanggal","Nominal","Status","TanggalBayar","PetugasID","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGUNJUNG_PERPUS","headers":["PengunjungID","Tanggal","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","Keperluan","WaktuMasuk","WaktuKeluar","CreatedAt"]},{"name":"WA_LOG","headers":["IDPesan","Kategori","NamaPenerima","PeranPenerima","NomorWhatsApp","IsiPesan","Status","WaktuKirim","Pengirim"]},{"name":"EKSKUL","headers":["KodeEkskul","NamaEkskul","Kategori","NamaPembina","HariLatihan","WaktuLatihan","TempatLatihan","Kuota","Deskripsi","Status","CreatedAt","UpdatedAt"]},{"name":"EKSKUL_ANGGOTA","headers":["KodeEkskul","NamaEkskul","SiswaID","NIS","NamaSiswa","Kelas","Jabatan","TanggalBergabung","NilaiRapor","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"MADING_BERITA","headers":["IDMading","Judul","Kategori","Konten","Penulis","PeranPenulis","TanggalPublikasi","Status","Prioritas","TargetAudiens","GambarUrl","LampiranUrl","CreatedAt"]},{"name":"WEB_CONFIG","headers":["appName","subJudulNavbar","judulSidebar","logoUrl","heroImageUrl","teksHero","heroBaris1","heroBaris2","heroSubteks","heroHeadline","heroSubheadline","sambutanKepsek","visiSekolah","misiSekolah","videoProfilUrl","waConsultation","instagramUrl","facebookUrl","youtubeUrl","npsn","kepalaSekolah","academicYearActive","footerJudul","footerAlamat","footerTelepon","footerEmail","footerHakCipta","linkFb","linkIg","linkYt","linkTg","pendaftaranStatus","runningText","alur1_judul","alur1_desc","alur2_judul","alur2_desc","alur3_judul","alur3_desc","alur4_judul","alur4_desc","visi","misi"]},{"name":"SUARA_KOMUNITAS","headers":["id","nama","peran","teks","status","tanggal","createdAt"]},{"name":"STRUKTUR_ORGANISASI","headers":["PejabatID","NamaLengkap","Jabatan","Kategori","HierarkiLevel","ParentJabatan","NoHP","Email","FotoUrl","Tupoksi","Status","Urutan","CreatedAt","UpdatedAt"]},{"name":"JADWAL_PIKET","headers":["PiketID","Tipe","Hari","NamaPetugas","Peran","LokasiTugas","JamMulai","JamSelesai","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"RAPAT","headers":["RapatID","Tanggal","Waktu","JudulRapat","Kategori","Tempat","PemimpinRapat","Notulis","Agenda","HasilNotulen","DaftarHadirUrl","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"E_VOTING","headers":["VotingID","NoKandidat","NamaKetua","NamaWakil","Visi","Misi","FotoKandidatUrl","TotalSuara","Persentase","Status","TahunPeriode","CreatedAt","UpdatedAt"]},{"name":"KOMITE_SEKOLAH","headers":["AnggotaID","Nama","Jabatan","Unsur","NoHP","Email","Periode","ProgramKerja","Status","CreatedAt","UpdatedAt"]},{"name":"UKS","headers":["UksID","Tanggal","SiswaID","NamaSiswa","Kelas","Keluhan","DiagnosaAwal","Tindakan","ObatDiberikan","PetugasPiket","Rujukan","Status","CreatedAt","UpdatedAt"]},{"name":"KOPERASI","headers":["TransaksiID","Tanggal","TipeTransaksi","AnggotaID","NamaAnggota","Kategori","NamaBarang","Jumlah","HargaSatuan","Total","MetodeBayar","Petugas","Keterangan","CreatedAt","UpdatedAt"]},{"name":"KANTIN","headers":["KantinID","Tanggal","NamaStan","MenuMakanan","Kategori","StokAwal","Terjual","Sisa","Harga","TotalOmset","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGADUAN","headers":["AduanID","Tanggal","PengirimNama","Kategori","Subjek","IsiPengaduan","BuktiFotoUrl","Kontak","Status","Tanggapan","PetugasTindakLanjut","WaktuSelesai","CreatedAt","UpdatedAt"]},{"name":"DONASI_WAKAF","headers":["DonasiID","Tanggal","NamaDonatur","Tipe","ProgramDonasi","Nominal","BarangBentuk","MetodePembayaran","BuktiTransferUrl","DoaHarapan","StatusVerifikasi","PenyaluranStatus","Petugas","CreatedAt","UpdatedAt"]},{"name":"ANTRIAN","headers":["AntrianID","Tanggal","NomorAntrian","KodeLayanan","NamaLayanan","NamaPemohon","NoLoket","Petugas","WaktuAmbil","WaktuPanggil","WaktuSelesai","Status","Catatan","CreatedAt","UpdatedAt"]},{"name":"ORGANISASI_SISWA","headers":["OsisID","TahunAjaran","Jabatan","SiswaID","NamaSiswa","Kelas","NoHP","ProgramKerjaUtama","Status","CreatedAt","UpdatedAt"]},{"name":"MONITORING_SUPERVISI","headers":["SupervisiID","Tanggal","GuruID","NamaGuru","Mapel","Kelas","Supervisor","AspekPerencanaan","AspekPelaksanaan","AspekEvaluasi","SkorAkhir","Predikat","CatatanRekomendasi","CreatedAt","UpdatedAt"]},{"name":"PENJAMINAN_MUTU","headers":["PmiID","TahunAjaran","StandarNasional","IndikatorMutu","KondisiSekolah","NilaiCapaian","TargetMutu","RencanaTindakLanjut","PenanggungJawab","Status","CreatedAt","UpdatedAt"]},{"name":"AKREDITASI","headers":["AkreditasiID","Komponen","ButirInstrumen","DeskripsiKriteria","BuktiFisikNama","BuktiFisikUrl","SkorAuditInternal","StatusVerifikasi","CatatanAsesor","UpdatedAt"]},{"name":"KOKURIKULER","headers":["KegiatanID","NamaProyek","TemaP5","Fasilitator","TargetKelas","Semester","TahunAjaran","DeskripsiProyek","Status","CreatedAt","UpdatedAt"]},{"name":"SETTING","headers":["Key","Value","Deskripsi","Kategori","UpdatedAt"]},{"name":"REFERENSI","headers":["Kategori","Kode","Nama","Urutan","Keterangan","Aktif"]},{"name":"USERS","headers":["UserID","Username","Password","RoleID","Nama","NIP_NISN","Email","NoHP","Status","LastLogin","Token","CreatedAt","UpdatedAt"]},{"name":"ROLE","headers":["RoleID","NamaRole","Kategori","Keterangan","JumlahUser","Aktif"]},{"name":"HAK_AKSES","headers":["HakAksesID","RoleID","MenuID","Create","Read","Update","Delete","Approve","Export","Import"]},{"name":"MENU","headers":["MenuID","ParentID","NamaMenu","Icon","URL","Urutan","Status"]},{"name":"RAPOR_PENDIDIKAN","headers":["RaporMutuID","Tahun","Jenjang","KodeIndikator","NamaIndikator","SkorCapaian","LabelCapaian","Kategori","SkorTahunLalu","DeltaPerubahan","RekomendasiPBD","UpdatedAt"]},{"name":"JADWAL_UJIAN","headers":["JadwalUjianID","UjianID","NamaUjian","Mapel","Kelas","Tanggal","JamMulai","JamSelesai","Ruang","Proktor","Token","Status","CreatedAt"]},{"name":"E_MONEY","headers":["EMoneyID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","JenisTransaksi","Masuk","Keluar","SaldoSebelumnya","SaldoAkhir","Merchant_Kantin","Keterangan","Petugas","Status","CreatedAt"]},{"name":"RKAS","headers":["RkasID","TahunAjaran","KodeKegiatan","Program","NamaKegiatan","SumberDana","KategoriBelanja","Volume","Satuan","HargaSatuan","JumlahAnggaran","Realisasi","SisaAnggaran","Triwulan","PenanggungJawab","Status","CreatedAt"]},{"name":"PENDAPATAN","headers":["PendapatanID","Tanggal","SumberDana","Kategori","Uraian","Nominal","MetodePembayaran","NoBukti","PenanggungJawab","Keterangan","Status","CreatedAt"]},{"name":"HONORARIUM","headers":["HonorID","PeriodeBulan","TahunAjaran","GuruID","NIP","NamaGuru","Jabatan","JamMengajar","TarifPerJam","Tunjangan","Potongan","TotalDiterima","StatusBayar","TanggalBayar","MetodeBayar","Keterangan","CreatedAt"]},{"name":"PIP","headers":["PipID","JenisProgram","SiswaID","NISN","NamaSiswa","Kelas","NomorKartu","BankPenyalur","NoRekening","Tahap_Periode","NominalBantuan","TanggalCair","StatusPenyaluran","BuktiUrl","Keterangan","CreatedAt"]},{"name":"SANTUNAN_LOG","headers":["SantunanID","BantuanID","Tanggal","TanggalPenyaluran","TahunAjaran","Semester","KategoriProgram","JenisBantuan","KategoriPenerima","SiswaID","NoPDKT","NISN","NamaSiswa","Kelas","Kelurahan","StatusYatim","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","TahapPeriode","Nominal","BentukBantuan","Donatur_Sumber","SumberDana_Donatur","Penyalur","BuktiUrl","BuktiPenyaluranUrl","Keterangan","Status","StatusPenyaluran","CreatedAt"]},{"name":"MPLS","headers":["MplsID","KategoriMPLS","Tanggal","Waktu","JudulKegiatan_Materi","Narasumber_Pembina","Gugus_Kelompok","SiswaID","NISN","NamaSiswa","StatusKehadiran","SkorEvaluasi","LampiranUrl","Keterangan","Status","CreatedAt"]},{"name":"TATA_TERTIB","headers":["AturanID","Kategori","Pasal_Kode","UraianAturan","TingkatPelanggaran","PoinSanksi","TindakLanjut","Status","UpdatedAt"]},{"name":"MUTASI_SISWA","headers":["MutasiID","TanggalMutasi","JenisMutasi","SiswaID","NISN","NamaSiswa","KelasAsal","SekolahAsal_Tujuan","NoSuratPindah","AlasanMutasi","Status","Petugas","CreatedAt"]},{"name":"SARPRAS_RUANGAN","headers":["RuanganID","KodeRuang","NamaRuang","Gedung_Lantai","LuasM2","Kapasitas","Kondisi","PenanggungJawab","FotoUrl","Keterangan","Status","CreatedAt"]},{"name":"SARPRAS_USULAN","headers":["UsulanID","Tanggal","Jenis","NamaBarang","Kategori","Jumlah","Satuan","EstimasiHarga","TotalEstimasi","UnitPengusul","Prioritas","AlasanKebutuhan","StatusPersetujuan","DisetujuiOleh","CreatedAt"]},{"name":"PERPUS_PERMINTAAN","headers":["PermintaanID","TanggalAjuan","PemohonID","NamaPemohon","KelasOrUnit","BukuID","JudulBuku","KodeDDC","TanggalDibutuhkan","Status","Petugas","Catatan","CreatedAt"]},{"name":"BUKU_DIGITAL","headers":["EbookID","KodeDDC","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","Jenjang","FormatFile","FileUrl","CoverUrl","JumlahBaca","Status","CreatedAt"]},{"name":"GURU_ARSIP","headers":["ArsipID","GuruID","NIP","NamaGuru","JudulDokumen","Kategori","TahunAjaran","Semester","FileUrl","Keterangan","TanggalUpload","Status"]},{"name":"GURU_WALI","headers":["BinaanID","TahunAjaran","GuruID","NamaGuruWali","SiswaID","NISN","NamaSiswa","Kelas","TopikBimbingan","CatatanPerkembangan","TanggalBimbingan","Status"]},{"name":"UKS_REKAM_MEDIS","headers":["RekamMedisID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","Keluhan","SuhuTubuh","Tensi","DiagnosaAwal","Tindakan","ObatDiberikan","Petugas","Status","CreatedAt"]},{"name":"UKS_STOK_OBAT","headers":["ObatID","KodeObat","NamaObat","Kategori","Stok","Satuan","MinimalStok","TanggalKadaluarsa","LokasiSimpan","Status","UpdatedAt"]},{"name":"UKS_RUJUKAN_PUSKESMAS","headers":["RujukanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KeluhanUtama","TindakanAwal","TujuanFaskes","NamaPendamping","KontakOrtu","Status","CreatedAt"]},{"name":"PIKET_GURU","headers":["PiketGuruID","Hari","Tanggal","GuruID","NamaGuru","LokasiPos","Shift_Jam","StatusHadir","CatatanKejadian","CreatedAt"]},{"name":"PIKET_SISWA","headers":["PiketSiswaID","Hari","Kelas","SiswaID","NamaSiswa","TugasPiket","Keterangan","Status","CreatedAt"]},{"name":"BUKU_TAMU_GERBANG","headers":["TamuID","Tanggal","JamMasuk","JamKeluar","NamaTamu","Instansi_Alamat","NoHP","BertemuDengan","Keperluan","PetugasPiket","Foto_TTD","Status","CreatedAt"]},{"name":"SURAT_PENGAJUAN","headers":["PengajuanID","TanggalPengajuan","PemohonID","NamaPemohon","Peran","Kelas","JenisSurat","Keperluan","DataPendukungJSON","StatusPengajuan","NomorSuratTerbit","FileSuratUrl","DiprosesOleh","Catatan","CreatedAt"]},{"name":"TEMPLATE_SURAT","headers":["TemplateID","KodeTemplate","NamaTemplate","Kategori","IsiTemplateHTML","Variabel","Status","UpdatedAt"]},{"name":"TURNAMEN_EDUKATIF","headers":["TurnamenID","NamaTurnamen","Kategori","Tanggal","Babak","PesertaA","PesertaB","SkorA","SkorB","Pemenang","PiagamUrl","Status","CreatedAt"]},{"name":"KAHOOT_LIVE","headers":["RoomID","PinRoom","JudulKuis","Mapel","Host","SoalJSON","JumlahPeserta","PeringkatJSON","StatusRoom","CreatedAt"]},{"name":"GAME_EDUKATIF_SKOR","headers":["SkorID","NamaGame","Kategori","SiswaID","NamaSiswa","Kelas","Skor","Level","WaktuDetik","Tanggal","CreatedAt"]},{"name":"WEB_DOWNLOADS","headers":["DownloadID","Judul","Kategori","Deskripsi","FileUrl","UkuranFile","TanggalUpload","JumlahUnduhan","Status"]},{"name":"WEB_GALLERY","headers":["GaleriID","JudulFoto","Kategori","Deskripsi","ImageUrl","TanggalKegiatan","Fotografer","Status"]},{"name":"BEL_SEKOLAH","headers":["BelID","Hari","Jam","NamaSesi","TipeSuara","TeksPengumumanTTS","AudioUrl","Aktif","CreatedAt"]},{"name":"BACKUP_LOG","headers":["BackupID","Tanggal","Waktu","TipeOperasi","CakupanSheet","JumlahRecord","UkuranFile","Pelaku","Status","Keterangan"]},{"name":"PROGRAM_KERJA_OSIS","headers":["ProkerID","TahunAjaran","NamaKegiatan","BidangSekbid","TanggalPelaksanaan","AnggaranDiajukan","RealisasiAnggaran","PenanggungJawab","LPJUrl","Status","CreatedAt"]},{"name":"UKS_PEMERIKSAAN_FASILITAS","headers":["PemeriksaanID","Tanggal","LokasiUKS","ChecklistKebersihan","KelengkapanAlat","KetersediaanAir","KondisiKasur_Tandu","PetugasPemeriksa","Temuan","TindakLanjut","Status","CreatedAt"]},{"name":"KOPERASI_KATALOG","headers":["ProdukID","KodeProduk","NamaProduk","Kategori","Ukuran_Atribut","HargaBeli","HargaJual","Stok","Satuan","Supplier","Status","UpdatedAt"]},{"name":"KOPERASI_SIMPAN_PINJAM","headers":["SimpanPinjamID","Tanggal","GuruID","NamaGuru","JenisTransaksi","SimpananPokok","SimpananWajib","PinjamanPokok","AngsuranKe","Nominal","SisaPinjaman","Status","Petugas","CreatedAt"]},{"name":"KANTIN_MENU","headers":["MenuID","KodeMenu","NamaStan","NamaMenu","Kategori","Harga","StokHarian","Satuan","StatusHalal_Sehat","Status","UpdatedAt"]},{"name":"RAPAT_PRESENSI","headers":["PresensiRapatID","RapatID","Tanggal","JudulRapat","PesertaID","NamaPeserta","Jabatan","StatusHadir","WaktuHadir","TandaTanganUrl","Catatan","CreatedAt"]},{"name":"KOMITE_ASPIRASI","headers":["AspirasiID","Tanggal","NamaOrtu_Masyarakat","NamaSiswa","Kelas","Kategori","TopikAspirasi","Usulan_Masukan","TanggapanKomite","StatusTindakLanjut","CreatedAt"]},{"name":"ANTRIAN_LOKET","headers":["LoketID","KodeLayanan","NamaLayanan","NomorLoket","NamaPetugas","Deskripsi","StatusLoket","PengaturanSuaraTTS","UpdatedAt"]},{"name":"PENJAMINAN_MUTU_AUDIT","headers":["AuditMutuID","TahunAjaran","StandarSNP","AspekEDS","SkorEDS","TemuanAudit","AkarMasalah","RekomendasiPerbaikan","Auditor","TanggalAudit","Status"]},{"name":"SARPRAS_PEMERIKSAAN","headers":["PemeriksaanSarprasID","Tanggal","RuanganID","NamaRuangan","BarangID","NamaBarang","KondisiFisik","Kelayakan","Pemeriksa","CatatanTemuan","StatusTindakLanjut","CreatedAt"]},{"name":"SARPRAS_PENGADAAN","headers":["PengadaanID","Tanggal","UsulanID","NamaBarang","Kategori","Jumlah","Satuan","HargaSatuan","TotalBiaya","SumberDana","Vendor_Toko","NoFaktur_PO","StatusPengadaan","PenanggungJawab","CreatedAt"]},{"name":"JENIS_UJIAN","headers":["JenisUjianID","Kode","NamaJenisUjian","BobotNilai","MinimalKKM","DurasiDefaultMenit","Keterangan","Status"]},{"name":"PENGUMUMAN_KELUARGA","headers":["PengumumanKeluargaID","Tanggal","Judul","TargetKelas_Siswa","IsiPesan","Kategori","KirimWhatsApp","Pengirim","Status","CreatedAt"]},{"name":"CATATAN_KHUSUS_SISWA","headers":["CatatanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KategoriCatatan","UraianCatatan","TindakLanjut","Pencatat","SifatRahasia","CreatedAt"]},{"name":"ALAT_POLLING","headers":["PollingID","Tanggal","Pertanyaan","OpsiJSON","TotalPemilih","Kelas","Pembuat","Status","CreatedAt"]},{"name":"BERKAS_KEUANGAN","headers":["BerkasID","NomorBerkas","NamaBerkas","Kategori","TahunAnggaran","TanggalUpload","DiunggahOleh","FileUrl","FileSize","Status","Keterangan","CreatedAt"]},{"name":"EKSKUL_JADWAL","headers":["JadwalEkskulID","KodeEkskul","NamaEkskul","Hari","Tanggal","WaktuMulai","WaktuSelesai","Tempat","Pembina","MateriKegiatan","Status","Keterangan","CreatedAt"]},{"name":"ELEARNING_KUIS","headers":["KuisID","Tipe","Judul","Mapel","Kelas","Guru","DurasiMenit","SoalJSON","JumlahSoal","SkorTertinggi","Status","CreatedAt"]},{"name":"PERPUS_ANGGOTA","headers":["AnggotaPerpusID","NoKartuPerpus","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","TanggalDaftar","MasaBerlaku","Status","CreatedAt"]},{"name":"KODE_DDC","headers":["KodeDDC","RentangKelas","NamaKlasifikasi","SubBidang","LokasiRak","Keterangan","Status"]},{"name":"KALENDER_KEGIATAN","headers":["KegiatanID","Tanggal","TanggalSelesai","Judul","Kategori","Lokasi","PenanggungJawab","Status","Keterangan","CreatedAt"]},{"name":"WEB_FAQ","headers":["FaqID","Kategori","Pertanyaan","Jawaban","Urutan","Status","UpdatedAt"]},{"name":"RIWAYAT_GENERATOR","headers":["WAKTU","JENIS","JENJANG","KELAS","SEMESTER","MAPEL","JUMLAH","STATUS","CATATAN"]},{"name":"Penilaian_Non_Dapodik","headers":["Timestamp","Nama Pengisi","Kelas","Nama Siswa","NIS/ID Siswa","Kelurahan","Status","Kedisiplinan","Tanggung Jawab","Kesantunan","Etika","Integritas","Kerja Sama","Partisipasi","Kerapian","Kebersihan","Kreativitas","Inovasi","Pengembangan Diri","Kepemimpinan","Kemandirian","Empati","Toleransi","Komunikasi","Ketekunan","Religiusitas","Nasionalisme","Kejujuran","Inisiatif","Kepercayaan Diri","Pengendalian Diri","Sportivitas","Peduli Lingkungan","Gotong Royong","Adaptabilitas","Manajemen Waktu","Literasi Digital","Skor Mentah Aspek","Karakter & Etika (15%)","Disiplin & Kemandirian (10%)","Sosial & Kepemimpinan (5%)","Kreativitas & Pengembangan (5%)","Nilai Aspek (100)","Nilai Kehadiran","Nilai Tabungan","Nilai Keuangan (100)","Nilai Keseluruhan","Predikat Akhir","Rangking","Catatan Tambahan"]}];
      var matchedSchema = schemas.find(function(s) { return s.name.toUpperCase() === String(sheetName).toUpperCase(); });
      var defaultHeaders = matchedSchema ? matchedSchema.headers : Object.keys(recordData || {});
      if (defaultHeaders.length > 0) {
        sheet.appendRow(defaultHeaders);
        sheet.getRange(1, 1, 1, defaultHeaders.length)
          .setFontWeight('bold')
          .setBackground('#1e293b')
          .setFontColor('#ffffff');
        sheet.setFrozenRows(1);
      }
    }
    
    var schemasMap = {
      PENILAIAN_NON_DAPODIK: ["Timestamp","Nama Pengisi","Kelas","Nama Siswa","NIS/ID Siswa","Kelurahan","Status","Kedisiplinan","Tanggung Jawab","Kesantunan","Etika","Integritas","Kerja Sama","Partisipasi","Kerapian","Kebersihan","Kreativitas","Inovasi","Pengembangan Diri","Kepemimpinan","Kemandirian","Empati","Toleransi","Komunikasi","Ketekunan","Religiusitas","Nasionalisme","Kejujuran","Inisiatif","Kepercayaan Diri","Pengendalian Diri","Sportivitas","Peduli Lingkungan","Gotong Royong","Adaptabilitas","Manajemen Waktu","Literasi Digital","Skor Mentah Aspek","Karakter & Etika (15%)","Disiplin & Kemandirian (10%)","Sosial & Kepemimpinan (5%)","Kreativitas & Pengembangan (5%)","Nilai Aspek (100)","Nilai Kehadiran","Nilai Tabungan","Nilai Keuangan (100)","Nilai Keseluruhan","Predikat Akhir","Rangking","Catatan Tambahan"],
      SANTUNAN_LOG: ["SantunanID","BantuanID","Tanggal","TanggalPenyaluran","TahunAjaran","Semester","KategoriProgram","JenisBantuan","KategoriPenerima","SiswaID","NoPDKT","NISN","NamaSiswa","Kelas","Kelurahan","StatusYatim","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","TahapPeriode","Nominal","BentukBantuan","Donatur_Sumber","SumberDana_Donatur","Penyalur","BuktiUrl","BuktiPenyaluranUrl","Keterangan","Status","StatusPenyaluran","CreatedAt"]
    };

    var upperSheet = String(sheetName || '').trim().toUpperCase();
    var data = sheet.getDataRange().getValues();
    var headers = data[0];
    if (!headers || headers.length === 0 || !headers[0]) {
      headers = schemasMap[upperSheet] ? schemasMap[upperSheet].slice() : Object.keys(recordData || {});
      if (headers.length > 0) {
        sheet.appendRow(headers);
        sheet.getRange(1, 1, 1, headers.length)
          .setFontWeight('bold')
          .setBackground('#1e293b')
          .setFontColor('#ffffff');
        sheet.setFrozenRows(1);
      }
    } else {
      // Otomatis tambahkan kolom baru jika skema atau recordData memiliki field yang belum ada di Sheet
      var expectedCols = (schemasMap[upperSheet] || []).concat(Object.keys(recordData || {}));
      var headersUpperSet = {};
      for (var hi = 0; hi < headers.length; hi++) {
        var normH = String(headers[hi] || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
        if (normH) headersUpperSet[normH] = true;
      }
      var missingCols = [];
      for (var ei = 0; ei < expectedCols.length; ei++) {
        var candidateCol = String(expectedCols[ei] || '').trim();
        var normCandidate = candidateCol.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (candidateCol && normCandidate && !headersUpperSet[normCandidate]) {
          headersUpperSet[normCandidate] = true;
          missingCols.push(candidateCol);
        }
      }
      if (missingCols.length > 0) {
        var startCol = headers.length + 1;
        sheet.getRange(1, startCol, 1, missingCols.length)
          .setValues([missingCols])
          .setFontWeight('bold')
          .setBackground('#1e293b')
          .setFontColor('#ffffff');
        headers = headers.concat(missingCols);
      }
    }

    // Proteksi idempoten terhadap retry jaringan: cegah duplikasi baris berdasarkan primary ID sheet
    var primaryIdKeyMap = {
      TABUNGAN: 'TabunganID',
      KAS: 'KasID',
      PEMBAYARAN: 'PembayaranID',
      INVOICE: 'InvoiceID',
      TAGIHAN: 'TagihanID',
      PENGELUARAN: 'PengeluaranID',
      ABSENSI: 'AbsenID',
      ABSENSI_GURU: 'AbsenGuruID'
    };
    var pkName = primaryIdKeyMap[upperSheet];
    if (pkName && data.length > 1) {
      var pkIdx = findHeaderIndexCaseInsensitive_(headers, pkName);
      if (pkIdx !== -1) {
        var incomingPk = String(resolveRowValue(recordData, headers[pkIdx]) || '').replace(/^'+/, '').trim().toUpperCase();
        if (incomingPk) {
          for (var dupI = 1; dupI < data.length; dupI++) {
            var existingPk = String(data[dupI][pkIdx] || '').replace(/^'+/, '').trim().toUpperCase();
            if (existingPk && existingPk === incomingPk) {
              return { status: 'success', success: true, deduplicated: true, message: 'Data dengan ' + pkName + ' ' + incomingPk + ' sudah tercatat di ' + sheetName };
            }
          }
        }
      }
    }

    var newRow = headers.map(function(h) {
      return resolveRowValue(recordData, h);
    });

    var appendedRowNum = sheet.getLastRow() + 1;
    var rowRange = sheet.getRange(appendedRowNum, 1, 1, headers.length);
    var rowFormats = [headers.map(function(h) {
      var ch = String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (ch === 'nominal' || ch === 'jumlah' || ch === 'total' || ch === 'tarif' || ch === 'debit' || ch === 'kredit' || ch === 'masuk' || ch === 'keluar' || ch === 'totaltagihan' || ch === 'totalbayar' || ch === 'sisatagihan' || ch === 'saldosebelumnya' || ch === 'saldoakhir' || ch === 'diskon' || ch === 'denda' || ch === 'paidamount' || ch === 'nilaitabungan' || ch === 'sisatabungan') {
        return '#,##0';
      }
      if (ch === 'nilaiaspek100' || ch === 'nilaikehadiran' || ch === 'nilaikehadiran100' || ch === 'nilaikeuangan100' || ch === 'nilaikeseluruhan' || ch === 'karakteretika15' || ch === 'disiplinkemandirian10' || ch === 'sosialkepemimpinan5' || ch === 'kreativitaspengembangan5') {
        return '0.00';
      }
      if (ch === 'peringkat' || ch === 'ranking' || ch === 'rangking') {
        return '0';
      }
      return '@';
    })];
    rowRange.setNumberFormats(rowFormats);
    rowRange.setValues([newRow]);
    if (upperSheet === 'PENILAIAN_NON_DAPODIK') {
      try { recalculatePenilaianNonDapodikRanking_(sheet); } catch (rankErr) {}
    }
    logAudit((recordData && (recordData.username || recordData.createdBy)) || 'System', 'INSERT_' + sheetName, 'Menambah data di ' + sheetName, idOptional);

    return { status: 'success', success: true, sheetRow: appendedRowNum, message: 'Data berhasil disimpan ke ' + sheetName };
  } catch (err) {
    return { status: 'error', success: false, message: err.toString() };
  }
}

function recalculatePenilaianNonDapodikRanking_(sheet) {
  if (!sheet) return;
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol <= 0) return;

  var allValues = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = allValues[0];
  var idxOverall = findHeaderIndexCaseInsensitive_(headers, 'Nilai Keseluruhan');
  var idxAspek100 = findHeaderIndexCaseInsensitive_(headers, 'Nilai Aspek (100)');
  var idxRank = findHeaderIndexCaseInsensitive_(headers, 'Rangking');
  if (idxRank === -1) idxRank = findHeaderIndexCaseInsensitive_(headers, 'Ranking');
  if (idxRank === -1) idxRank = findHeaderIndexCaseInsensitive_(headers, 'Peringkat');
  if (idxRank === -1 || idxOverall === -1) return;

  var scoredRows = [];
  for (var r = 1; r < allValues.length; r++) {
    var row = allValues[r];
    var rawScore = Number(String(row[idxOverall] || '0').replace(',', '.'));
    var rawAspek = idxAspek100 !== -1 ? Number(String(row[idxAspek100] || '0').replace(',', '.')) : 0;
    scoredRows.push({
      rowIndex: r,
      score: isNaN(rawScore) ? 0 : rawScore,
      aspek: isNaN(rawAspek) ? 0 : rawAspek
    });
  }

  scoredRows.sort(function(a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return b.aspek - a.aspek;
  });

  var rankColValues = [];
  for (var i = 0; i < allValues.length - 1; i++) {
    rankColValues.push(['']);
  }
  for (var k = 0; k < scoredRows.length; k++) {
    rankColValues[scoredRows[k].rowIndex - 1] = [k + 1];
  }
  sheet.getRange(2, idxRank + 1, rankColValues.length, 1).setValues(rankColValues);
}

function findHeaderIndexCaseInsensitive_(headers, targetKey) {
  var targetClean = String(targetKey || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  var exactIdx = headers.indexOf(targetKey);
  if (exactIdx !== -1) return exactIdx;
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '') === targetClean) {
      return i;
    }
  }
  return -1;
}

/**
 * Update Existing Record by Matching ID Key & Value
 */
function updateTableRecord(sheetName, idColumn, idValue, updateData, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', success: false, message: 'Spreadsheet tidak ditemukan.' };
    var sheet = getSheetCaseInsensitive_(ss, sheetName);
    if (!sheet) return { status: 'error', success: false, message: 'Sheet ' + sheetName + ' tidak ditemukan.' };

    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { status: 'error', success: false, message: 'Sheet ' + sheetName + ' kosong.' };

    var headers = data[0];
    var idxId = findHeaderIndexCaseInsensitive_(headers, idColumn);
    if (idxId === -1) idxId = 0;

    var cleanTargetId = String(idValue || '').replace(/^'+/, '').trim().toUpperCase();
    var rowIndex = -1;
    for (var i = 1; i < data.length; i++) {
      var cellVal = String(data[i][idxId] || '').replace(/^'+/, '').trim().toUpperCase();
      if (cellVal && cellVal === cleanTargetId) {
        rowIndex = i + 1;
        break;
      }
    }

    if (rowIndex === -1) {
      return { status: 'error', success: false, message: 'Record dengan ' + idColumn + ' = ' + idValue + ' tidak ditemukan.' };
    }

    var updatedRow = headers.map(function(h, colIdx) {
      var resolved = resolveRowValue(updateData, h);
      if (resolved !== '' && resolved !== undefined) {
        return resolved;
      }
      var hasExplicitEmpty = updateData && Object.prototype.hasOwnProperty.call(updateData, h) && updateData[h] === '';
      if (hasExplicitEmpty) return '';
      return data[rowIndex - 1][colIdx];
    });

    sheet.getRange(rowIndex, 1, 1, updatedRow.length).setValues([updatedRow]);
    logAudit((updateData && updateData.updatedBy) || 'System', 'UPDATE_' + sheetName, 'Mengubah data ' + idColumn + ': ' + idValue, idOptional);

    return { status: 'success', success: true, message: 'Data ' + sheetName + ' berhasil diperbarui.' };
  } catch (err) {
    return { status: 'error', success: false, message: err.toString() };
  }
}

/**
 * Delete Record from Specified Sheet by ID
 */
function deleteTableRecord(sheetName, idColumn, idValue, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', success: false, message: 'Spreadsheet tidak ditemukan.' };
    var sheet = getSheetCaseInsensitive_(ss, sheetName);
    if (!sheet) return { status: 'error', success: false, message: 'Sheet ' + sheetName + ' tidak ditemukan.' };

    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { status: 'error', success: false, message: 'Sheet ' + sheetName + ' kosong.' };

    var headers = data[0];
    var idxId = findHeaderIndexCaseInsensitive_(headers, idColumn);
    if (idxId === -1) idxId = 0;

    var cleanTargetId = String(idValue || '').replace(/^'+/, '').trim().toUpperCase();
    var rowsToDelete = [];
    for (var i = 1; i < data.length; i++) {
      var cellVal = String(data[i][idxId] || '').replace(/^'+/, '').trim().toUpperCase();
      if (cellVal && cellVal === cleanTargetId) {
        rowsToDelete.push(i + 1);
      }
    }

    if (rowsToDelete.length === 0) {
      return { status: 'error', success: false, message: 'Data tidak ditemukan.' };
    }

    for (var d = rowsToDelete.length - 1; d >= 0; d--) {
      sheet.deleteRow(rowsToDelete[d]);
    }
    logAudit('System', 'DELETE_' + sheetName, 'Menghapus data ' + idColumn + ': ' + idValue + ' (' + rowsToDelete.length + ' baris)', idOptional);

    return {
      status: 'success',
      success: true,
      deletedCount: rowsToDelete.length,
      message: 'Data ' + sheetName + ' berhasil dihapus (' + rowsToDelete.length + ' baris).'
    };
  } catch (err) {
    return { status: 'error', success: false, message: err.toString() };
  }
}

/**
 * Unified CRUD Router for Frontend SPA
 */
function saveSheetRecord(sheetName, action, recordData, idKey, idValue, idOptional) {
  if (action === 'CREATE') {
    return insertTableRecord(sheetName, recordData, idOptional);
  } else if (action === 'UPDATE') {
    return updateTableRecord(sheetName, idKey || 'id', idValue || (recordData && recordData[idKey || 'id']), recordData, idOptional);
  } else if (action === 'DELETE') {
    return deleteTableRecord(sheetName, idKey || 'id', idValue, idOptional);
  }
  return { status: 'error', success: false, message: 'Aksi CRUD tidak valid: ' + action };
}

/**
 * Log Audit Handler (Sesuai 10 Kolom AUDIT_LOG)
 */
function logAudit(username, action, detail, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return;
    var sheet = ss.getSheetByName('AUDIT_LOG');
    if (sheet) {
      var now = new Date();
      sheet.appendRow([
        'AUD-' + now.getTime(),
        username || 'System',
        username || 'System',
        action || 'SYSTEM',
        '-',
        action || 'EVENT',
        '',
        detail || '',
        Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy-MM-dd'),
        Utilities.formatDate(now, 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss')
      ]);
    }
  } catch (e) {}
}

/**
 * Autentikasi Pengguna Terintegrasi (Tabel USERS & SISWA)
 */
function loginUser(username, password, nopdkt) {
  try {
    var ss = getSpreadsheet();
    
    // Login Siswa menggunakan NOPDKT / NISN
    if (nopdkt) {
      var sheetSiswa = ss.getSheetByName('SISWA');
      if (!sheetSiswa) return { status: 'error', message: 'Sheet SISWA belum diinisialisasi' };
      
      var siswaData = sheetSiswa.getDataRange().getValues();
      var headersSiswa = siswaData[0];
      var idxNopdkt = headersSiswa.indexOf('nopdkt');
      var idxNisn = headersSiswa.indexOf('NISN');
      var idxNama = headersSiswa.indexOf('Nama Lengkap');
      var idxKelas = headersSiswa.indexOf('Kelas Saat ini');

      for (var i = 1; i < siswaData.length; i++) {
        var row = siswaData[i];
        if (String(row[idxNopdkt]) === String(nopdkt) || String(row[idxNisn]) === String(nopdkt)) {
          return {
            status: 'success',
            user: {
              id: 'SIS-' + row[idxNisn],
              username: String(row[idxNisn]),
              name: row[idxNama],
              role: 'SISWA',
              nopdkt: row[idxNopdkt],
              kelasId: row[idxKelas]
            }
          };
        }
      }
      return { status: 'error', message: 'Nopdkt / NISN siswa tidak ditemukan.' };
    }

    // Login Admin / Guru / Staf via USERS
    var sheetUsers = ss.getSheetByName('USERS');
    if (!sheetUsers) return { status: 'error', message: 'Sheet USERS belum diinisialisasi' };

    var usersData = sheetUsers.getDataRange().getValues();
    if (usersData.length <= 1) return { status: 'error', message: 'Data USERS kosong.' };

    var headersU = usersData[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
    var idxU = headersU.indexOf('username');
    var idxP = headersU.indexOf('password');
    var idxR = headersU.indexOf('roleid') !== -1 ? headersU.indexOf('roleid') : headersU.indexOf('role');
    var idxN = headersU.indexOf('nama') !== -1 ? headersU.indexOf('nama') : headersU.indexOf('name');
    var idxPdkt = headersU.indexOf('nip_nisn') !== -1 ? headersU.indexOf('nip_nisn') : (headersU.indexOf('nopdkt') !== -1 ? headersU.indexOf('nopdkt') : headersU.indexOf('nip'));
    var idxEmail = headersU.indexOf('email');
    var idxNoHp = headersU.indexOf('nohp');
    var idxStatus = headersU.indexOf('status');

    if (idxU === -1 || idxP === -1) {
      idxU = 1; // Fallback kolom 2
      idxP = 2; // Fallback kolom 3
    }

    for (var j = 1; j < usersData.length; j++) {
      var uRow = usersData[j];
      var rowUser = String(uRow[idxU] || '').trim().toLowerCase();
      var rowEmail = idxEmail !== -1 ? String(uRow[idxEmail] || '').trim().toLowerCase() : '';
      var inputUser = String(username || '').trim().toLowerCase();
      var rowPass = String(uRow[idxP] || '').trim();
      var inputPass = String(password || '').trim();

      if ((rowUser === inputUser || (rowEmail && rowEmail === inputUser)) && rowPass === inputPass) {
        var statusVal = idxStatus !== -1 ? String(uRow[idxStatus] || 'Aktif').trim().toUpperCase() : 'AKTIF';
        if (statusVal === 'NONAKTIF' || statusVal === 'TIDAK' || statusVal === 'BLOCKED') {
          return { status: 'error', message: 'Akun Anda dinonaktifkan. Silakan hubungi Administrator.' };
        }

        // Update LastLogin
        try {
          var idxLastLogin = headersU.indexOf('lastlogin');
          if (idxLastLogin !== -1) {
            sheetUsers.getRange(j + 1, idxLastLogin + 1).setValue(formatWaktuSheet(new Date(), 'yyyy-MM-dd HH:mm:ss'));
          }
        } catch (eLog) {}

        // Ambil Hak Akses Role dari Sheet HAK_AKSES jika tersedia
        var userRoleId = idxR !== -1 ? String(uRow[idxR]).trim().toUpperCase() : 'RL-019';
        var permissions = [];
        try {
          var sheetAkses = ss.getSheetByName('HAK_AKSES');
          if (sheetAkses) {
            var aksesData = sheetAkses.getDataRange().getValues();
            if (aksesData.length > 1) {
              var headersA = aksesData[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
              var idxRoleA = headersA.indexOf('roleid') !== -1 ? headersA.indexOf('roleid') : headersA.indexOf('role');
              var idxMenuA = headersA.indexOf('menuid') !== -1 ? headersA.indexOf('menuid') : headersA.indexOf('menu');
              var idxView = headersA.indexOf('read') !== -1 ? headersA.indexOf('read') : headersA.indexOf('dapatlihat');
              var idxCreate = headersA.indexOf('create') !== -1 ? headersA.indexOf('create') : headersA.indexOf('dapattambah');
              var idxUpdate = headersA.indexOf('update') !== -1 ? headersA.indexOf('update') : headersA.indexOf('dapatedit');
              var idxDelete = headersA.indexOf('delete') !== -1 ? headersA.indexOf('delete') : headersA.indexOf('dapathapus');
              var idxApprove = headersA.indexOf('approve');
              var idxExport = headersA.indexOf('export');
              var idxImport = headersA.indexOf('import');

              for (var k = 1; k < aksesData.length; k++) {
                var aRow = aksesData[k];
                var rowRoleId = String(aRow[idxRoleA] || '').trim().toUpperCase();
                if (rowRoleId === userRoleId || rowRoleId === 'ALL' || userRoleId === 'RL-001' || userRoleId === 'SUPERADMIN') {
                  permissions.push({
                    hakAksesId: aRow[0],
                    menuId: aRow[idxMenuA],
                    canView: idxView !== -1 ? (String(aRow[idxView]).toUpperCase() === 'YA') : true,
                    canCreate: idxCreate !== -1 ? (String(aRow[idxCreate]).toUpperCase() === 'YA') : false,
                    canUpdate: idxUpdate !== -1 ? (String(aRow[idxUpdate]).toUpperCase() === 'YA') : false,
                    canDelete: idxDelete !== -1 ? (String(aRow[idxDelete]).toUpperCase() === 'YA') : false,
                    canApprove: idxApprove !== -1 ? (String(aRow[idxApprove]).toUpperCase() === 'YA') : false,
                    canExport: idxExport !== -1 ? (String(aRow[idxExport]).toUpperCase() === 'YA') : true,
                    canImport: idxImport !== -1 ? (String(aRow[idxImport]).toUpperCase() === 'YA') : false
                  });
                }
              }
            }
          }
        } catch (eAkses) {}

        return {
          status: 'success',
          user: {
            id: uRow[0] || ('USR_' + j),
            userId: uRow[0] || ('USR_' + j),
            username: uRow[idxU],
            name: idxN !== -1 ? uRow[idxN] : uRow[idxU],
            nama: idxN !== -1 ? uRow[idxN] : uRow[idxU],
            role: userRoleId,
            roleId: userRoleId,
            nopdkt: idxPdkt !== -1 ? uRow[idxPdkt] : '',
            nip_nisn: idxPdkt !== -1 ? uRow[idxPdkt] : '',
            email: idxEmail !== -1 ? uRow[idxEmail] : '',
            noHp: idxNoHp !== -1 ? uRow[idxNoHp] : '',
            permissions: permissions
          }
        };
      }
    }

    return { status: 'error', message: 'Username/Email atau password salah.' };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul Absensi: Submit Scan / Input Massal
 */
function submitAbsensi(absensiList, tanggal, operator) {
  try {
    var ss = getSpreadsheet();
    var sheetAbsensi = ss.getSheetByName('ABSENSI');
    if (!sheetAbsensi) return { status: 'error', message: 'Sheet ABSENSI tidak ada.' };

    var now = new Date();
    var jamStr = Utilities.formatDate(now, 'Asia/Jakarta', 'HH:mm:ss');
    
    var rowsToAppend = absensiList.map(function(item) {
      return [
        'ABS-' + new Date().getTime() + '-' + Math.floor(Math.random()*1000),
        tanggal,
        item.nopdkt,
        item.kelasId,
        item.jamDatang || jamStr,
        item.jamPulang || '',
        item.keterangan || 'Hadir',
        item.status || 'Hadir',
        '', '', '', '', item.catatanIzin || '', ''
      ];
    });

    if (rowsToAppend.length > 0) {
      sheetAbsensi.getRange(sheetAbsensi.getLastRow() + 1, 1, rowsToAppend.length, rowsToAppend[0].length)
        .setValues(rowsToAppend);
    }

    logAudit(operator || 'System', 'SUBMIT_ABSENSI', 'Input presensi ' + rowsToAppend.length + ' siswa');
    return { status: 'success', message: 'Berhasil mencatat ' + rowsToAppend.length + ' absensi.' };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul Keuangan & Pembayaran: Input Pembayaran
 */
function submitPembayaran(payload, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', success: false, message: 'Spreadsheet tidak ditemukan.' };
    var shBayar = ss.getSheetByName('PEMBAYARAN');
    var shTagihan = ss.getSheetByName('TAGIHAN');
    var shInvoice = ss.getSheetByName('INVOICE');

    var nopdktClean = String(payload.nopdkt || payload.siswaId || '000').replace(/^'+/, '').replace(/^SIS_?/i, '').replace(/[^a-zA-Z0-9-]/g, '').trim().toUpperCase();
    if (/^\d+$/.test(nopdktClean) && nopdktClean.length < 3) {
      while (nopdktClean.length < 3) nopdktClean = '0' + nopdktClean;
    }
    var nextSequentialCode = function(sheet, prefixStart) {
      var used = {};
      var count = 0;
      var maxSeq = 0;
      if (sheet && sheet.getLastRow() > 1) {
        var vals = sheet.getDataRange().getValues();
        var hdrs = vals[0] || [];
        var idCol = 0;
        for (var c = 0; c < hdrs.length; c++) {
          var hName = String(hdrs[c] || '').trim().toLowerCase();
          if (hName === 'invoiceid' || hName === 'pembayaranid' || hName === 'id') {
            idCol = c;
            break;
          }
        }
        for (var r = 1; r < vals.length; r++) {
          var cellId = String(vals[r][idCol] || '').trim().toUpperCase();
          if (!cellId) continue;
          used[cellId] = true;
          if (cellId.indexOf(prefixStart) === 0) {
            count++;
            var rest = cellId.slice(prefixStart.length).replace(/^\d{8}_/, '').replace(/_[A-Z0-9]{4}$/, '');
            var m = rest.match(/^(\d+)/);
            if (m) {
              var parsed = parseInt(m[1], 10);
              if (!isNaN(parsed) && parsed > maxSeq) maxSeq = parsed;
            }
          }
        }
      }
      var seq = Math.max(count + 1, maxSeq + 1, 1);
      var pad = function(n) { return (n < 10 ? '00' : (n < 100 ? '0' : '')) + n; };
      var cand = prefixStart + pad(seq);
      while (used[cand]) {
        seq++;
        cand = prefixStart + pad(seq);
      }
      return cand;
    };
    var invId = payload.invoiceId || nextSequentialCode(shInvoice, 'INV_' + nopdktClean + '_');
    var payId = payload.pembayaranId || nextSequentialCode(shBayar, 'BAY_' + nopdktClean + '_');
    var tglBayar = payload.tglBayar || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');

    if (shBayar) {
      insertTableRecord('PEMBAYARAN', {
        PembayaranID: payId,
        TagihanID: payload.tagihanId || '',
        InvoiceID: invId,
        SiswaID: nopdktClean,
        NamaSiswa: payload.namaSiswa || '',
        Kelas: payload.kelasId || payload.kelas || '',
        Tanggal: tglBayar,
        MetodePembayaran: payload.metode || 'Tunai',
        Nominal: Number(payload.jumlah || 0),
        Status: 'LUNAS',
        Catatan: payload.catatan || ''
      }, idOptional);
    }

    if (shInvoice) {
      insertTableRecord('INVOICE', {
        InvoiceID: invId,
        PembayaranID: payId,
        TagihanID: payload.tagihanId || '',
        SiswaID: nopdktClean,
        NamaSiswa: payload.namaSiswa || '',
        Kelas: payload.kelasId || payload.kelas || '',
        Tanggal: tglBayar,
        MetodePembayaran: payload.metode || 'Tunai',
        Total: Number(payload.jumlah || 0),
        Status: 'LUNAS',
        Catatan: payload.catatan || ''
      }, idOptional);
    }

    if (shTagihan && payload.tagihanId) {
      var tagihanData = shTagihan.getDataRange().getValues();
      if (tagihanData.length > 1) {
        var hT = tagihanData[0];
        var idxId = findHeaderIndexCaseInsensitive_(hT, 'TagihanID');
        if (idxId === -1) idxId = findHeaderIndexCaseInsensitive_(hT, 'id');
        if (idxId === -1) idxId = 0;

        var idxStatus = findHeaderIndexCaseInsensitive_(hT, 'Status');
        var idxPaid = findHeaderIndexCaseInsensitive_(hT, 'TotalBayar');
        if (idxPaid === -1) idxPaid = findHeaderIndexCaseInsensitive_(hT, 'paidAmount');
        var idxRem = findHeaderIndexCaseInsensitive_(hT, 'SisaTagihan');
        if (idxRem === -1) idxRem = findHeaderIndexCaseInsensitive_(hT, 'remainingAmount');
        var idxNominal = findHeaderIndexCaseInsensitive_(hT, 'TotalTagihan');
        if (idxNominal === -1) idxNominal = findHeaderIndexCaseInsensitive_(hT, 'Nominal');
        var idxTglBayar = findHeaderIndexCaseInsensitive_(hT, 'TanggalBayar');

        var targetTagId = String(payload.tagihanId).replace(/^'+/, '').trim();
        for (var i = 1; i < tagihanData.length; i++) {
          var rowTagId = String(tagihanData[i][idxId] || '').replace(/^'+/, '').trim();
          if (rowTagId === targetTagId) {
            var currentPaid = (idxPaid !== -1 ? Number(tagihanData[i][idxPaid] || 0) : 0) + Number(payload.jumlah || 0);
            var totalTag = idxNominal !== -1 ? Number(tagihanData[i][idxNominal] || 0) : currentPaid;
            var remaining = Math.max(0, totalTag - currentPaid);
            var newStatus = remaining <= 0 ? 'LUNAS' : 'SEBAGIAN';

            if (idxStatus !== -1) shTagihan.getRange(i + 1, idxStatus + 1).setValue(newStatus);
            if (idxPaid !== -1) shTagihan.getRange(i + 1, idxPaid + 1).setValue(currentPaid);
            if (idxRem !== -1) shTagihan.getRange(i + 1, idxRem + 1).setValue(remaining);
            if (idxTglBayar !== -1) shTagihan.getRange(i + 1, idxTglBayar + 1).setValue(tglBayar);
            break;
          }
        }
      }
    }

    return { status: 'success', success: true, message: 'Pembayaran berhasil dicatat. Invoice: ' + invId, invoiceId: invId, pembayaranId: payId };
  } catch (err) {
    return { status: 'error', success: false, message: err.toString() };
  }
}

function upsertCanonicalHasilUjian_(ss, shHasil, recordObj) {
  if (!ss) return null;
  var canonicalHeaders = [
    'HasilUjianID', 'UjianID', 'NamaUjian', 'SiswaID', 'NISN', 'NamaSiswa', 'Kelas',
    'Benar', 'Salah', 'TotalSoal', 'Nilai', 'Ranking', 'StatusTuntas', 'WaktuSelesai',
    'CreatedAt', 'NilaiMentah', 'Pelanggaran', 'Durasi', 'IdJadwal', 'JawabanDetailJSON',
    'Kosong', 'Predikat', 'Penalti'
  ];
  if (!shHasil) {
    shHasil = ss.insertSheet('HASIL_UJIAN');
  }
  var lastCol = shHasil.getLastColumn();
  var headers = lastCol > 0 ? shHasil.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  if (!headers || headers.length === 0 || !String(headers[0] || '').trim()) {
    headers = canonicalHeaders.slice();
    shHasil.getRange(1, 1, 1, headers.length).setValues([headers]);
    shHasil.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    shHasil.setFrozenRows(1);
  }

  var cleanHeaders = headers.map(function(h) { return String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''); });
  var idxUjian = cleanHeaders.indexOf('ujianid');
  if (idxUjian === -1) idxUjian = cleanHeaders.indexOf('idujian');
  var idxJadwal = cleanHeaders.indexOf('idjadwal');
  var idxNisn = cleanHeaders.indexOf('nisn');
  var idxSiswa = cleanHeaders.indexOf('siswaid');
  var idxHasilId = cleanHeaders.indexOf('hasilujianid');
  var idxCreated = cleanHeaders.indexOf('createdat');

  var targetNisn = String(recordObj.NISN || recordObj.nisn || '').replace(/^'+/, '').trim();
  var targetSiswaId = String(recordObj.SiswaID || recordObj.siswaId || '').replace(/^'+/, '').replace(/^SIS_/, '').trim();
  var targetUjian = String(recordObj.UjianID || recordObj.idUjian || '').trim();
  var targetJadwal = String(recordObj.IdJadwal || recordObj.idJadwal || targetUjian).trim();

  var lastRow = shHasil.getLastRow();
  var duplicateRow = -1;
  if (lastRow > 1) {
    var hData = shHasil.getRange(1, 1, lastRow, headers.length).getValues();
    for (var hr = 1; hr < hData.length; hr++) {
      var rUjian = idxUjian !== -1 ? String(hData[hr][idxUjian] || '').trim() : String(hData[hr][1] || '').trim();
      var rJadwal = idxJadwal !== -1 ? String(hData[hr][idxJadwal] || '').trim() : '';
      var rNisn = idxNisn !== -1 ? String(hData[hr][idxNisn] || '').replace(/^'+/, '').trim() : String(hData[hr][4] || '').replace(/^'+/, '').trim();
      var rSiswa = idxSiswa !== -1 ? String(hData[hr][idxSiswa] || '').replace(/^'+/, '').replace(/^SIS_/, '').trim() : '';
      var sameExam = Boolean((targetUjian && (rUjian === targetUjian || rJadwal === targetUjian)) || (targetJadwal && (rUjian === targetJadwal || rJadwal === targetJadwal)));
      var sameStudent = Boolean((targetNisn && (rNisn === targetNisn || rSiswa === targetNisn)) || (targetSiswaId && rSiswa === targetSiswaId));
      if (sameExam && sameStudent) {
        duplicateRow = hr + 1;
        if (idxHasilId !== -1 && hData[hr][idxHasilId]) {
          recordObj.HasilUjianID = String(hData[hr][idxHasilId]).trim();
        }
        if (idxCreated !== -1 && hData[hr][idxCreated]) {
          recordObj.CreatedAt = String(hData[hr][idxCreated]).trim();
        }
        break;
      }
    }
  }

  var rowValues = headers.map(function(h) {
    return resolveRowValue(recordObj, h);
  });
  var rowFormats = headers.map(function() { return '@'; });
  var targetRowNum = duplicateRow > 1 ? duplicateRow : (Math.max(1, lastRow) + 1);
  var writeRange = shHasil.getRange(targetRowNum, 1, 1, headers.length);
  writeRange.setNumberFormats([rowFormats]);
  writeRange.setValues([rowValues]);
  return recordObj.HasilUjianID;
}

/**
 * Modul CBT Ujian: Submit Hasil Ujian
 */
function submitHasilUjian(dataUjian) {
  try {
    var ss = getSpreadsheet();
    var shHasil = ss.getSheetByName('HASIL_UJIAN');
    var shLog = ss.getSheetByName('LOG_UJIAN');

    var nowFormatted = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
    var cleanNisn = String(dataUjian.nisn || '').replace(/^'+/, '').trim();
    var cleanSiswaId = String(dataUjian.siswaId || cleanNisn || '-').replace(/^SIS_/, '').trim();
    var ujianId = String(dataUjian.idUjian || dataUjian.ujianId || dataUjian.idJadwal || 'UJN').trim();
    var idHasil = String(dataUjian.idHasil || dataUjian.HasilUjianID || ('HSL-' + new Date().getTime())).trim();
    var nilaiVal = Number(dataUjian.nilaiAkhir !== undefined ? dataUjian.nilaiAkhir : (dataUjian.nilai || 0));
    var totalSoalVal = Number(dataUjian.totalSoal || 0);
    var benarVal = Number(dataUjian.benar || 0);
    var salahVal = Number(dataUjian.salah || 0);
    var kosongVal = Number(dataUjian.kosong !== undefined ? dataUjian.kosong : Math.max(0, totalSoalVal - (benarVal + salahVal)));
    var predikatVal = dataUjian.predikat || (nilaiVal >= 90 ? 'A' : (nilaiVal >= 80 ? 'B' : (nilaiVal >= 70 ? 'C' : 'D')));

    var hasilRecord = {
      HasilUjianID: idHasil,
      UjianID: ujianId,
      NamaUjian: dataUjian.namaUjian || dataUjian.mapel || 'Ujian CBT',
      SiswaID: cleanSiswaId || cleanNisn || '-',
      NISN: cleanNisn ? ("'" + cleanNisn) : '-',
      NamaSiswa: dataUjian.namaSiswa || 'Siswa',
      Kelas: dataUjian.kelas || '-',
      Benar: benarVal,
      Salah: salahVal,
      TotalSoal: totalSoalVal,
      Nilai: nilaiVal,
      Ranking: Number(dataUjian.ranking || 1),
      StatusTuntas: dataUjian.status || (nilaiVal >= 75 ? 'TUNTAS' : 'REMEDIAL'),
      WaktuSelesai: nowFormatted,
      CreatedAt: nowFormatted,
      NilaiMentah: Number(dataUjian.nilaiMentah !== undefined ? dataUjian.nilaiMentah : nilaiVal),
      Pelanggaran: Number(dataUjian.pelanggaran || 0),
      Durasi: dataUjian.durasi || '30 Menit',
      IdJadwal: dataUjian.idJadwal || ujianId,
      JawabanDetailJSON: typeof dataUjian.jawabanDetail === 'string' ? dataUjian.jawabanDetail : JSON.stringify(dataUjian.jawabanDetail || []),
      Kosong: kosongVal,
      Predikat: predikatVal,
      Penalti: Number(dataUjian.penalti || 0)
    };
    idHasil = upsertCanonicalHasilUjian_(ss, shHasil, hasilRecord) || idHasil;

    if (shLog) {
      var lData = shLog.getDataRange().getValues();
      var dupLogRow = -1;
      for (var lr = 1; lr < lData.length; lr++) {
        var lUjian = String(lData[lr][1] || '').trim();
        var lNisn = String(lData[lr][3] || '').replace(/^'+/, '').trim();
        var lAct = String(lData[lr][8] || lData[lr][12] || '').toUpperCase();
        if (cleanNisn && lNisn === cleanNisn && lUjian === ujianId && lAct.indexOf('SELESAI') !== -1) {
          dupLogRow = lr + 1;
          break;
        }
      }

      var logRow = [
        'LOG-' + new Date().getTime(),
        ujianId,
        dataUjian.siswaId || cleanNisn,
        cleanNisn ? "'" + cleanNisn : '',
        dataUjian.namaSiswa || 'Siswa',
        dataUjian.jenjang || 'SMA',
        dataUjian.kelas || '-',
        nowFormatted,
        'SELESAI',
        Number(dataUjian.pelanggaran || 0),
        dataUjian.token || '-',
        dataUjian.ipAddress || '-',
        'SELESAI',
        dataUjian.deviceInfo || 'Web CBT',
        dataUjian.browser || 'Browser',
        'Submit Ujian CBT (Nilai: ' + Number(dataUjian.nilaiAkhir || 0) + ')'
      ];

      if (dupLogRow > 1) {
        shLog.getRange(dupLogRow, 1, 1, logRow.length).setValues([logRow]);
      } else {
        shLog.appendRow(logRow);
      }
    }

    return { status: 'success', message: 'Hasil ujian berhasil disimpan!', idHasil: idHasil, nilaiAkhir: dataUjian.nilaiAkhir };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul SPMB: Submit Pendaftaran Calon Siswa
 */
function submitPendaftaranSpmb(payload) {
  try {
    var ss = getSpreadsheet();
    var shSpmb = ss.getSheetByName('SPMB_PESERTA');
    if (!shSpmb) return { status: 'error', message: 'Sheet SPMB_PESERTA tidak ditemukan.' };

    var regId = 'REG-' + new Date().getTime();
    shSpmb.appendRow([
      regId,
      payload.namaLengkap,
      payload.nisn || '',
      payload.nik || '',
      payload.tempatLahir || '',
      payload.tanggalLahir || '',
      payload.jenisKelamin || 'L',
      payload.asalSekolah || '',
      payload.noHp || '',
      payload.email || '',
      payload.namaOrtu || '',
      payload.gelombangId || 'GEL-1',
      'TERDAFTAR',
      Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss')
    ]);

    logAudit('PublicPortal', 'REGISTER_SPMB', 'Pendaftaran calon siswa baru: ' + payload.namaLengkap);
    return { status: 'success', message: 'Pendaftaran berhasil! Nomor Registrasi: ' + regId, registrationId: regId };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul Master Akademik: Get Tahun Ajaran
 */
function getTahunAjaranMaster(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', message: 'Spreadsheet tidak ditemukan.' };
    var sheet = ss.getSheetByName('TAHUN_AJARAN');
    if (!sheet) return { status: 'error', message: 'Sheet TAHUN_AJARAN tidak ditemukan.' };
    
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { status: 'success', data: [] };
    
    var headers = data[0];
    var results = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      var item = {};
      for (var h = 0; h < headers.length; h++) {
        item[headers[h]] = row[h];
      }
      results.push(item);
    }
    return { status: 'success', data: results };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul Master Akademik: Get Semester
 */
function getSemesterMaster(filterTaId, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', message: 'Spreadsheet tidak ditemukan.' };
    var sheet = ss.getSheetByName('SEMESTER');
    if (!sheet) return { status: 'error', message: 'Sheet SEMESTER tidak ditemukan.' };
    
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { status: 'success', data: [] };
    
    var headers = data[0];
    var idxTA = findHeaderIndexCaseInsensitive_(headers, 'TahunAjaranID');
    if (idxTA === -1) idxTA = findHeaderIndexCaseInsensitive_(headers, 'taId');
    
    var results = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (filterTaId && idxTA !== -1 && String(row[idxTA]).trim() !== String(filterTaId).trim()) {
        continue;
      }
      var item = {};
      for (var h = 0; h < headers.length; h++) {
        item[headers[h]] = row[h];
      }
      results.push(item);
    }
    return { status: 'success', data: results };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul Master Akademik: Set Active Tahun Ajaran
 */
function setActiveTahunAjaran(targetTaId, idOptional) {
  try {
    if (!targetTaId) return { status: 'error', message: 'TAID harus diisi.' };
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', message: 'Spreadsheet tidak ditemukan.' };
    var sheet = ss.getSheetByName('TAHUN_AJARAN');
    if (!sheet) return { status: 'error', message: 'Sheet TAHUN_AJARAN tidak ditemukan.' };
    
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { status: 'error', message: 'Data sheet TAHUN_AJARAN kosong.' };
    
    var headers = data[0];
    var idxId = findHeaderIndexCaseInsensitive_(headers, 'TAID');
    if (idxId === -1) idxId = 0;
    var idxAktif = findHeaderIndexCaseInsensitive_(headers, 'Aktif');
    if (idxAktif === -1) idxAktif = headers.length - 1;
    
    for (var i = 1; i < data.length; i++) {
      var rowId = String(data[i][idxId]).trim();
      var isTarget = (rowId.toLowerCase() === String(targetTaId).trim().toLowerCase());
      sheet.getRange(i + 1, idxAktif + 1).setValue(isTarget ? 'YA' : 'TIDAK');
    }
    
    logAudit('ADMIN', 'SET_ACTIVE_TA', 'Tahun Ajaran aktif diubah ke: ' + targetTaId, idOptional);
    return { status: 'success', message: 'Tahun Ajaran aktif berhasil diperbarui.', targetTaId: targetTaId };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul Master Akademik: Set Active Semester
 */
function setActiveSemester(targetSemesterId, idOptional) {
  try {
    if (!targetSemesterId) return { status: 'error', message: 'SemesterID harus diisi.' };
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', message: 'Spreadsheet tidak ditemukan.' };
    var sheet = ss.getSheetByName('SEMESTER');
    if (!sheet) return { status: 'error', message: 'Sheet SEMESTER tidak ditemukan.' };
    
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { status: 'error', message: 'Data sheet SEMESTER kosong.' };
    
    var headers = data[0];
    var idxId = findHeaderIndexCaseInsensitive_(headers, 'SemesterID');
    if (idxId === -1) idxId = 0;
    var idxAktif = findHeaderIndexCaseInsensitive_(headers, 'Aktif');
    if (idxAktif === -1) idxAktif = headers.length - 1;
    
    for (var i = 1; i < data.length; i++) {
      var rowId = String(data[i][idxId]).trim();
      var isTarget = (rowId.toLowerCase() === String(targetSemesterId).trim().toLowerCase());
      sheet.getRange(i + 1, idxAktif + 1).setValue(isTarget ? 'YA' : 'TIDAK');
    }
    
    logAudit('ADMIN', 'SET_ACTIVE_SEMESTER', 'Semester aktif diubah ke: ' + targetSemesterId, idOptional);
    return { status: 'success', message: 'Semester aktif berhasil diperbarui.', targetSemesterId: targetSemesterId };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul Master Akademik: Get Kelas / Rombel Master
 */
function getKelasMaster(filterJenjangId, filterTingkat, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', message: 'Spreadsheet tidak ditemukan.' };
    var sheet = ss.getSheetByName('KELAS');
    if (!sheet) return { status: 'error', message: 'Sheet KELAS tidak ditemukan.' };
    
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { status: 'success', data: [] };
    
    var headers = data[0];
    var idxJenjang = findHeaderIndexCaseInsensitive_(headers, 'JenjangID');
    if (idxJenjang === -1) idxJenjang = findHeaderIndexCaseInsensitive_(headers, 'Jenjang');
    var idxTingkat = findHeaderIndexCaseInsensitive_(headers, 'Tingkat');
    
    var results = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (filterJenjangId && idxJenjang !== -1 && String(row[idxJenjang]).trim() !== String(filterJenjangId).trim()) {
        continue;
      }
      if (filterTingkat && idxTingkat !== -1 && String(row[idxTingkat]).trim() !== String(filterTingkat).trim()) {
        continue;
      }
      var item = {};
      for (var h = 0; h < headers.length; h++) {
        item[headers[h]] = row[h];
      }
      results.push(item);
    }
    return { status: 'success', data: results };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Modul Master Akademik: Get Jenjang Master
 */
function getJenjangMaster(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', message: 'Spreadsheet tidak ditemukan.' };
    var sheet = ss.getSheetByName('JENJANG');
    if (!sheet) return { status: 'error', message: 'Sheet JENJANG tidak ditemukan.' };
    
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { status: 'success', data: [] };
    
    var headers = data[0];
    var results = [];
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      var item = {};
      for (var h = 0; h < headers.length; h++) {
        item[headers[h]] = row[h];
      }
      results.push(item);
    }
    return { status: 'success', data: results };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  }
}

/**
 * Direct GAS Sync Helper for HTML Service (google.script.run.syncSheetData)
 */
function syncSheetData(sheetName, dataJsonRaw, idOptional, forceTruncate) {
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    try { hasLock = lock.tryLock(25000); } catch(eL) { hasLock = false; }
    var dataJson = typeof dataJsonRaw === 'string' ? JSON.parse(dataJsonRaw) : dataJsonRaw;
    var isTruncateRequested = forceTruncate === true || forceTruncate === 'true';
    if (!Array.isArray(dataJson) || dataJson.length === 0) {
      if (isTruncateRequested) {
        var ssTrunc = getSpreadsheet(idOptional);
        var shTrunc = ssTrunc ? getSheetCaseInsensitive_(ssTrunc, sheetName) : null;
        if (shTrunc && shTrunc.getLastRow() > 1) {
          shTrunc.getRange(2, 1, shTrunc.getLastRow() - 1, shTrunc.getLastColumn()).clearContent();
        }
        return { status: 'success', success: true, message: 'Sheet ' + sheetName + ' berhasil dikosongkan (forceTruncate aktif).' };
      }
      return { status: 'skipped', message: 'Data kosong diabaikan. Sheet ' + sheetName + ' dipertahankan tanpa perubahan untuk mencegah kehilangan data.' };
    }
    var ss = getSpreadsheet(idOptional);
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();

    var headers = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
    if (!headers || headers.length === 0 || !headers[0]) {
      headers = Object.keys(dataJson[0]);
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
      sheet.setFrozenRows(1);
    } else if (String(sheetName || '').toUpperCase() === 'SISWA') {
      headers = ensureSiswaAnnualYearHeaders_(sheet, dataJson);
    }

    // Proteksi Circuit Breaker Anti-Hapus: Jangan timpa jika data baru jauh lebih sedikit dari data lama (>15 baris), kecuali forceTruncate aktif
    if (!isTruncateRequested && lastRow > 15 && dataJson.length < (lastRow - 1) * 0.2) {
      return {
        status: 'skipped',
        success: false,
        message: 'Proteksi Anti-Hapus Aktif: Data baru (' + dataJson.length + ') jauh lebih sedikit dibanding data lama di spreadsheet (' + (lastRow - 1) + ' baris). Operasi penimpaan dibatalkan demi keamanan data.'
      };
    }

    var rowsToAppend = dataJson.map(function(rowObj) {
      return headers.map(function(h) {
        return resolveRowValue(rowObj, h);
      });
    });

    // Tulis data baru LANGSUNG menimpa mulai dari baris 2 tanpa mengosongkan sheet terlebih dahulu (atomic overwrite)
    var rangeDirectSync = sheet.getRange(2, 1, rowsToAppend.length, headers.length);
    var directFormats = [];
    for (var dfr = 0; dfr < rowsToAppend.length; dfr++) {
      var dfRow = [];
      for (var dfc = 0; dfc < headers.length; dfc++) {
        dfRow.push('@');
      }
      directFormats.push(dfRow);
    }
    rangeDirectSync.setNumberFormats(directFormats);
    rangeDirectSync.setValues(rowsToAppend);

    // HANYA bersihkan baris sisa di bawah jika data lama lebih banyak daripada data baru
    if (lastRow > (rowsToAppend.length + 1)) {
      sheet.getRange(2 + rowsToAppend.length, 1, lastRow - (rowsToAppend.length + 1), sheet.getLastColumn()).clearContent();
    }

    return { status: 'success', message: 'Sheet ' + sheetName + ' berhasil disinkronkan aman (' + rowsToAppend.length + ' baris)' };
  } catch (err) {
    return { status: 'error', message: err.toString() };
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch(eRel) {}
    }
  }
}

/**
 * Entry Point HTTP POST Endpoint (Web App Integration Router for Realtime Sync)
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    var params = {};
    if (e && e.parameter) {
      for (var k in e.parameter) { params[k] = e.parameter[k]; }
    }
    if (e && e.postData && e.postData.contents) {
      try {
        var bodyObj = JSON.parse(e.postData.contents);
        for (var bk in bodyObj) { params[bk] = bodyObj[bk]; }
      } catch (pErr) {}
    }
    var action = params.action || 'GET_ALL_SHEETS';
    var targetSsId = params.spreadsheetId || params.ssId || SPREADSHEET_ID;

    // Kunci proses tulis/sinkron untuk mencegah tabrakan/race condition antar user
    var writeActions = [
      'sync', 'SYNC', 'syncAll', 'SYNC_ALL', 'SYNC_SHEET', 'MASS_SYNC_ALL',
      'syncTable', 'syncData', 'SYNC_DATA', 'SYNC_TABLE', 'SAVE_SETTING',
      'saveSettings', 'SAVE_SETTINGS', 'update_profile', 'upload_pdf_drive',
      'resetDatabaseToProduction', 'bayar_add', 'tabungan_add', 'APPEND_ROW',
      'appendRow', 'CREATE', 'UPDATE', 'DELETE', 'SAVE_RECORD', 'SAVE_SUARA_KOMUNITAS',
      'submitAbsensi', 'submitPembayaran', 'submitHasilUjian', 'SUBMIT_JAWABAN_UJIAN',
      'submitPendaftaranSpmb', 'REGISTER_SISWA', 'CATAT_PELANGGARAN'
    ];
    if (writeActions.indexOf(action) !== -1) {
      try { hasLock = lock.tryLock(30000); } catch (eLock) { hasLock = false; }
    }

    if (action === 'ping' || action === 'health' || action === 'status') {
      return jsonOutput_({
        status: 'success',
        success: true,
        online: true,
        spreadsheetId: targetSsId,
        totalSchemas: 158,
        timestamp: Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss')
      });
    }

    if (action === 'autoMigrateDatabase' || action === 'syncMissingColumns' || action === 'autoMigrateAndSyncMissingColumns' || action === 'autoMigrate' || action === 'SYNC_MISSING_COLUMNS') {
      return jsonOutput_(autoMigrateAndSyncMissingColumns(targetSsId));
    }

    if (action === 'pull' || action === 'PULL') {
      var allDbRes = getAllDatabaseData(targetSsId);
      var allDb = (allDbRes && allDbRes.data) ? allDbRes.data : {};
      return jsonOutput_({
        status: 'success',
        success: true,
        data: allDb.SISWA || [],
        students: allDb.SISWA || [],
        teachers: allDb.GURU || [],
        allData: allDb
      });
    }

    if (action === 'sync' || action === 'SYNC') {
      var ssSync = getSpreadsheet(targetSsId);
      if (!ssSync) {
        return jsonOutput_({
          status: 'error',
          success: false,
          message: 'Spreadsheet tidak dapat dibuka. Pastikan ID Spreadsheet valid dan izin otorisasi telah diberikan: ' + targetSsId
        });
      }
      var sSiswa = getSheetCaseInsensitive_(ssSync, 'SISWA');
      var sGuru = getSheetCaseInsensitive_(ssSync, 'GURU');

      if (params.data || params.students) {
        var studentRecords = params.data || params.students;
        if (Array.isArray(studentRecords) && sSiswa) {
          var sLastRow = sSiswa.getLastRow();
          if (studentRecords.length === 0) {
            if (params.forceTruncate && sLastRow > 1) {
              sSiswa.getRange(2, 1, sLastRow - 1, sSiswa.getLastColumn()).clearContent();
            }
          } else {
            // Circuit Breaker Anti-Hapus
            if (sLastRow > 15 && studentRecords.length < (sLastRow - 1) * 0.2 && !params.forceTruncate) {
              return jsonOutput_({
                status: 'skipped',
                success: false,
                message: 'Proteksi Anti-Hapus Aktif: Data siswa baru (' + studentRecords.length + ') jauh lebih sedikit dibanding data lama di spreadsheet (' + (sLastRow - 1) + ' baris). Operasi penimpaan ditolak demi keamanan.'
              });
            }

            var sHeaders = ensureSiswaAnnualYearHeaders_(sSiswa, studentRecords);
            if (!sHeaders || sHeaders.length === 0) {
              sHeaders = sSiswa.getRange(1, 1, 1, sSiswa.getLastColumn()).getValues()[0];
            }
            var sRows = studentRecords.map(function(st) {
              return sHeaders.map(function(h) {
                return resolveRowValue(st, h);
              });
            });
            var sRange = sSiswa.getRange(2, 1, sRows.length, sHeaders.length);
            var sFormats = [];
            for (var sr = 0; sr < sRows.length; sr++) {
              var sfRow = [];
              for (var sc = 0; sc < sHeaders.length; sc++) {
                sfRow.push('@');
              }
              sFormats.push(sfRow);
            }
            sRange.setNumberFormats(sFormats);
            sRange.setValues(sRows);

            if (sLastRow > (1 + sRows.length)) {
              sSiswa.getRange(2 + sRows.length, 1, sLastRow - (1 + sRows.length), sHeaders.length).clearContent();
            }
          }
        }
      }

      try {
        autoPopulateOrangTuaAndYatimFromSiswa(targetSsId);
        autoPopulateRekapKelurahanFromSiswa(targetSsId);
      } catch (ePop) {}

      if (params.teachers && Array.isArray(params.teachers) && params.teachers.length > 0 && sGuru) {
        var tRecords = params.teachers;
        var gLastRow = sGuru.getLastRow();
        if (!(gLastRow > 15 && tRecords.length < (gLastRow - 1) * 0.2 && !params.forceTruncate)) {
          var gHeaders = sGuru.getRange(1, 1, 1, sGuru.getLastColumn()).getValues()[0];
          var gRows = tRecords.map(function(tc) {
            return gHeaders.map(function(h) {
              return resolveRowValue(tc, h);
            });
          });
          var gRange = sGuru.getRange(2, 1, gRows.length, gHeaders.length);
          var gFormats = [];
          for (var gr = 0; gr < gRows.length; gr++) {
            var gfRow = [];
            for (var gc = 0; gc < gHeaders.length; gc++) {
              gfRow.push('@');
            }
            gFormats.push(gfRow);
          }
          gRange.setNumberFormats(gFormats);
          gRange.setValues(gRows);

          if (gLastRow > (1 + gRows.length)) {
            sGuru.getRange(2 + gRows.length, 1, gLastRow - (1 + gRows.length), gHeaders.length).clearContent();
          }
        }
      }

      return jsonOutput_({ status: 'success', success: true, message: 'Sinkronisasi berhasil aman!' });
    }

    if (action === 'SAVE_SUARA_KOMUNITAS' || action === 'SAVE_RECORD') {
      var sName = params.sheetName || 'SUARA_KOMUNITAS';
      var recordData = params.recordData || params.data || params;
      return jsonOutput_(insertTableRecord(sName, recordData, targetSsId));
    }

    if (action === 'tabungan_add' || action === 'TABUNGAN_ADD' || action === 'tambah_tabungan' || action === 'APPEND_ROW' || action === 'appendRow') {
      var sNameTab = params.table || params.sheetName || 'TABUNGAN';
      var rDataTab = params.recordData || params.data || params;
      return jsonOutput_(insertTableRecord(sNameTab, rDataTab, targetSsId));
    }

    if (action === 'CREATE' || action === 'UPDATE' || action === 'DELETE') {
      var sNameCrud = params.sheetName || params.table || 'SUARA_KOMUNITAS';
      var rDataCrud = params.recordData || params.data || params;
      var idKeyCrud = params.idKey || 'id';
      var idValCrud = params.idValue || (rDataCrud && rDataCrud[idKeyCrud]);
      return jsonOutput_(saveSheetRecord(sNameCrud, action, rDataCrud, idKeyCrud, idValCrud, targetSsId));
    }

    if (action === 'GET_SHEET_GIDS' || action === 'get_sheet_gids') {
      var ssGidPost = getSpreadsheet(targetSsId);
      if (!ssGidPost) {
        return jsonOutput_({ success: false, error: 'Spreadsheet tidak ditemukan atau tidak dapat diakses' });
      }
      var sheetsListPost = ssGidPost.getSheets();
      var gidsMapPost = {};
      for (var gp = 0; gp < sheetsListPost.length; gp++) {
        gidsMapPost[sheetsListPost[gp].getName()] = sheetsListPost[gp].getSheetId();
      }
      return jsonOutput_({ success: true, gids: gidsMapPost });
    }

    if (action === 'GET_ALL_SHEETS') {
      return jsonOutput_(getAllDatabaseData(targetSsId));
    }

    if (action === 'GET_TAHUN_AJARAN') {
      return jsonOutput_(getTahunAjaranMaster(targetSsId));
    }

    if (action === 'GET_SEMESTER') {
      return jsonOutput_(getSemesterMaster(params.tahunAjaranId || params.taId, targetSsId));
    }

    if (action === 'GET_KELAS' || action === 'GET_CLASSES' || action === 'GET_ROMBEL') {
      return jsonOutput_(getKelasMaster(params.jenjangId, params.tingkat, targetSsId));
    }

    if (action === 'GET_JENJANG') {
      return jsonOutput_(getJenjangMaster(targetSsId));
    }

    if (action === 'SET_ACTIVE_TAHUN_AJARAN') {
      return jsonOutput_(setActiveTahunAjaran(params.taId || params.TAID || params.id, targetSsId));
    }

    if (action === 'SET_ACTIVE_SEMESTER') {
      return jsonOutput_(setActiveSemester(params.semesterId || params.SemesterID || params.id, targetSsId));
    }

    if (action === 'GET_SHEET') {
      return jsonOutput_(getTableData(params.sheetName || params.table || 'SISWA', targetSsId));
    }

    if (action === 'GET_SILABUS') {
      return jsonOutput_(getSilabusMaster(params.paket, params.kelas, params.mapel, targetSsId));
    }

    if (action === 'GET_KURIKULUM_MODUL') {
      return jsonOutput_(getKurikulumModul(params.paket, params.kelas, params.mapel, targetSsId));
    }

    if (action === 'GET_KONFIGURASI' || action === 'getKonfigurasiAplikasi') {
      return jsonOutput_(getKonfigurasiAplikasi(targetSsId));
    }

    if (action === 'GET_FORM_CONFIG' || action === 'getFormConfig') {
      return jsonOutput_({ status: 'success', success: true, data: getFormConfig(targetSsId) });
    }

    if (action === 'LOGIN_USER' || action === 'loginUser') {
      return jsonOutput_(loginUser(params.username, params.password, params.nopdkt));
    }

    if (action === 'LOGIN_TERPADU' || action === 'loginTerpadu') {
      return jsonOutput_(loginTerpadu(params.username, params.password, params.nisn));
    }

    if (action === 'REGISTER_SISWA' || action === 'registrasiAkunSiswaMandiri') {
      return jsonOutput_(registrasiAkunSiswaMandiri(params.nisn || params.nisnInput));
    }

    if (action === 'submitAbsensi' || action === 'SUBMIT_ABSENSI') {
      return jsonOutput_(submitAbsensi(params.absensiList || params.data || [], params.tanggal, params.operator));
    }

    if (action === 'submitPembayaran' || action === 'bayar_add' || action === 'SUBMIT_PEMBAYARAN') {
      return jsonOutput_(submitPembayaran(params.payload || params.data || params, targetSsId));
    }

    if (action === 'submitHasilUjian' || action === 'SUBMIT_HASIL_UJIAN') {
      return jsonOutput_(submitHasilUjian(params.dataUjian || params.data || params));
    }

    if (action === 'SUBMIT_JAWABAN_UJIAN' || action === 'submitJawabanDanNilai') {
      return jsonOutput_(submitJawabanDanNilai(params.payload || params.data || params));
    }

    if (action === 'submitPendaftaranSpmb' || action === 'SUBMIT_PENDAFTARAN_SPMB') {
      return jsonOutput_(submitPendaftaranSpmb(params.payload || params.data || params));
    }

    if (action === 'VERIFY_TOKEN_UJIAN' || action === 'verifyTokenAndFetchExam') {
      return jsonOutput_(verifyTokenAndFetchExam(params.idJadwal, params.token || params.tokenInput, params.nisn));
    }

    if (action === 'GET_SOAL_UJIAN' || action === 'getSoalUjian') {
      return jsonOutput_({ status: 'success', success: true, data: getSoalUjian(params.idJadwal) });
    }

    if (action === 'GET_JADWAL_UJIAN_SISWA') {
      return jsonOutput_({ status: 'success', success: true, data: getJadwalUjianSiswa(params.kelas, params.nisn, targetSsId) });
    }

    if (action === 'GET_RIWAYAT_UJIAN') {
      return jsonOutput_({ status: 'success', success: true, data: getRiwayatUjian(params.nisn, targetSsId) });
    }

    if (action === 'GET_DETAIL_HASIL_UJIAN') {
      return jsonOutput_(getDetailHasilUjian(params.idHasil, targetSsId));
    }

    if (action === 'GURU_DASHBOARD') {
      return jsonOutput_({ status: 'success', success: true, data: GURU_getDashboardData(params.kelas, params.mapel, targetSsId) });
    }

    if (action === 'ADMIN_DASHBOARD') {
      return jsonOutput_({ status: 'success', success: true, data: getAdminDashboardData(targetSsId) });
    }

    if (action === 'CATAT_PELANGGARAN') {
      catatPelanggaranSiswa(params.idUjian, params.nisn, params.nama, params.jenjang, params.kelas, params.jenisPelanggaran, params.token);
      return jsonOutput_({ status: 'success', success: true, message: 'Log pelanggaran tercatat.' });
    }

    if (action === 'syncAll' || action === 'SYNC_ALL') {
      if (params.allDataJson || params.allData || params.data) {
        params.action = 'MASS_SYNC_ALL';
        if (!params.allDataJson) {
          params.allDataJson = JSON.stringify(params.allData || params.data);
        }
      } else {
        var ssCheckAll = getSpreadsheet(targetSsId);
        if (!ssCheckAll) {
          return jsonOutput_({ status: 'error', success: false, message: 'Spreadsheet tidak dapat diakses.' });
        }
        return jsonOutput_({
          status: 'success',
          success: true,
          spreadsheetId: targetSsId,
          sheetCount: ssCheckAll.getSheets().length,
          message: 'Koneksi sinkronisasi Spreadsheet aktif dan siap (' + ssCheckAll.getSheets().length + ' sheet).'
        });
      }
    }

    if (action === 'saveSettings' || action === 'SAVE_SETTINGS') {
      var ssSet = getSpreadsheet(targetSsId);
      if (!ssSet) return jsonOutput_({ status: 'error', success: false, message: 'Spreadsheet tidak ditemukan.' });
      var shSet = ssSet.getSheetByName('SETTING');
      if (!shSet) {
        shSet = ssSet.insertSheet('SETTING');
        shSet.appendRow(['Key', 'Value', 'Deskripsi', 'Kategori', 'UpdatedAt']);
        shSet.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
        shSet.setFrozenRows(1);
      }
      var settingsObj = params.settings || params.data || {};
      var nowIsoSet = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
      var existingSet = shSet.getDataRange().getValues();
      var keyRowMap = {};
      for (var si = 1; si < existingSet.length; si++) {
        var kExisting = String(existingSet[si][0] || '').trim();
        if (kExisting) keyRowMap[kExisting] = si + 1;
      }
      for (var sKey in settingsObj) {
        if (!Object.prototype.hasOwnProperty.call(settingsObj, sKey)) continue;
        var sVal = settingsObj[sKey];
        var valStr = (sVal !== undefined && sVal !== null) ? (typeof sVal === 'object' ? JSON.stringify(sVal) : String(sVal)) : '';
        if (keyRowMap[sKey]) {
          shSet.getRange(keyRowMap[sKey], 2).setValue(valStr);
          shSet.getRange(keyRowMap[sKey], 5).setValue(nowIsoSet);
        } else {
          shSet.appendRow([sKey, valStr, 'Pengaturan Aplikasi', 'SISTEM', nowIsoSet]);
        }
      }
      return jsonOutput_({ status: 'success', success: true, message: 'Pengaturan sistem berhasil disimpan ke sheet SETTING.' });
    }

    if (action === 'update_profile') {
      var ssProf = getSpreadsheet(targetSsId);
      if (!ssProf) return jsonOutput_({ status: 'error', success: false, message: 'Spreadsheet tidak ditemukan.' });
      var profileObj = params.profile || params.data || {};
      var photoUrlSaved = '';
      if (params.photoBase64) {
        try {
          var cleanPhotoB64 = String(params.photoBase64).replace(/^data:[^;]+;base64,/, '');
          var photoFolder = null;
          try { photoFolder = DriveApp.getFolderById('1nc06GS54V8zdywZmLHnvK8JoRkIuuSsh'); } catch(eF) {}
          if (!photoFolder) {
            var pFIt = DriveApp.getFoldersByName('02_PAS_FOTO_SISWA');
            photoFolder = pFIt.hasNext() ? pFIt.next() : DriveApp.createFolder('02_PAS_FOTO_SISWA');
          }
          var pBytes = Utilities.base64Decode(cleanPhotoB64);
          var pName = params.photoFileName || ((profileObj.nopdkt || profileObj.nisn || 'siswa') + '.jpg');
          var pFile = photoFolder.createFile(Utilities.newBlob(pBytes, 'image/jpeg', pName));
          try { pFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch(eS) {}
          photoUrlSaved = 'https://lh3.googleusercontent.com/d/' + pFile.getId();
          profileObj.PasFoto = photoUrlSaved;
          profileObj.foto = photoUrlSaved;
        } catch(eUp) {}
      }
      var idLookup = profileObj.NoPDKT || profileObj.nopdkt || profileObj.NISN || profileObj.nisn || '';
      var idColLookup = (profileObj.NoPDKT || profileObj.nopdkt) ? 'NoPDKT' : 'NISN';
      var profRes = idLookup ? updateTableRecord('SISWA', idColLookup, idLookup, profileObj, targetSsId) : { status: 'error', message: 'ID Siswa tidak ditemukan' };
      profRes.photoUrl = photoUrlSaved;
      return jsonOutput_(profRes);
    }

    if (action === 'upload_pdf_drive') {
      var pdfB64Raw = String(params.pdfBase64 || params.base64 || '').replace(/^data:[^;]+;base64,/, '');
      if (!pdfB64Raw) {
        return jsonOutput_({ status: 'error', success: false, message: 'Data PDF base64 kosong.' });
      }
      var pdfFolderId = params.folderId || '1J3Lfj6unmwWuaAf0xptN0BH5nQkXyWi5';
      var pdfFolder = null;
      try { pdfFolder = DriveApp.getFolderById(String(pdfFolderId).trim()); } catch(ePf) {}
      if (!pdfFolder) {
        var fPdfIt = DriveApp.getFoldersByName('12_RAPOR_DAN_LEGER_NILAI');
        pdfFolder = fPdfIt.hasNext() ? fPdfIt.next() : DriveApp.createFolder('12_RAPOR_DAN_LEGER_NILAI');
      }
      var pdfName = params.fileName || ('dokumen_' + new Date().getTime() + '.pdf');
      var pdfBytes = Utilities.base64Decode(pdfB64Raw);
      var pdfFile = pdfFolder.createFile(Utilities.newBlob(pdfBytes, params.mimeType || 'application/pdf', pdfName));
      try { pdfFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch(eSp) {}
      var pdfId = pdfFile.getId();
      var pdfViewUrl = 'https://drive.google.com/file/d/' + pdfId + '/view?usp=sharing';
      var pdfDirectUrl = 'https://drive.google.com/uc?export=download&id=' + pdfId;
      if (params.studentNopdkt || params.studentNisn) {
        try {
          var idColPdf = params.studentNopdkt ? 'NoPDKT' : 'NISN';
          var idValPdf = params.studentNopdkt || params.studentNisn;
          updateTableRecord('SISWA', idColPdf, idValPdf, { SKesanggupan: pdfViewUrl }, targetSsId);
        } catch(eUpdPdf) {}
      }
      return jsonOutput_({
        status: 'success',
        success: true,
        fileId: pdfId,
        fileName: pdfName,
        fileUrl: pdfViewUrl,
        directUrl: pdfDirectUrl,
        message: 'File PDF berhasil diunggah ke Google Drive.'
      });
    }

    if (action === 'resetDatabaseToProduction') {
      var ssReset = getSpreadsheet(targetSsId);
      if (!ssReset) return jsonOutput_({ status: 'error', success: false, message: 'Spreadsheet tidak ditemukan.' });
      var protectedStructSheets = ['ROLE', 'MENU', 'HAK_AKSES', 'FORM_FIELDS', 'SETTING', 'WEB_CONFIG'];
      var removedTotal = 0;
      var sheetsCleaned = [];
      var allResetSheets = ssReset.getSheets();
      for (var ri = 0; ri < allResetSheets.length; ri++) {
        var rSheet = allResetSheets[ri];
        var rName = rSheet.getName();
        if (protectedStructSheets.indexOf(rName.toUpperCase()) !== -1) continue;
        var rVals = rSheet.getDataRange().getValues();
        if (rVals.length <= 1) continue;
        var rowsRemovedThisSheet = 0;
        for (var rr = rVals.length - 1; rr >= 1; rr--) {
          var rowJoined = rVals[rr].join(' ').toLowerCase();
          if (
            rowJoined.indexOf('sis-demo-') !== -1 ||
            rowJoined.indexOf('tgs-demo-') !== -1 ||
            rowJoined.indexOf('siswa contoh') !== -1 ||
            rowJoined.indexOf('contoh data') !== -1 ||
            rowJoined.indexOf('dummy') !== -1 ||
            rowJoined.indexOf('fiktif') !== -1 ||
            rowJoined.indexOf('0081234567') !== -1
          ) {
            rSheet.deleteRow(rr + 1);
            rowsRemovedThisSheet++;
            removedTotal++;
          }
        }
        if (rowsRemovedThisSheet > 0) {
          sheetsCleaned.push(rName + ' (' + rowsRemovedThisSheet + ')');
        }
      }
      logAudit('ADMIN', 'RESET_TO_PRODUCTION', 'Pembersihan ' + removedTotal + ' baris dummy/simulasi.', targetSsId);
      return jsonOutput_({
        status: 'success',
        success: true,
        removedCount: removedTotal,
        sheetsCleaned: sheetsCleaned,
        message: 'Pembersihan database produksi selesai. ' + removedTotal + ' baris simulasi/dummy dihapus.'
      });
    }

    if (action === 'SYNC_SHEET') {
      var sheetName = params.sheetName || params.sheet || params.table;
      var dataJson = params.data || params.records;
      if (!dataJson && params.dataJson) {
        try {
          dataJson = typeof params.dataJson === 'string' ? JSON.parse(params.dataJson) : params.dataJson;
        } catch (eParse) {
          dataJson = [];
        }
      }
      if (!Array.isArray(dataJson) || dataJson.length === 0) {
        if (params.forceTruncate === true || params.forceTruncate === 'true' || params.forceWipeEmpty === true) {
          var ssTruncSync = getSpreadsheet(targetSsId);
          var shTruncSync = ssTruncSync ? getSheetCaseInsensitive_(ssTruncSync, sheetName) : null;
          if (shTruncSync && shTruncSync.getLastRow() > 1) {
            shTruncSync.getRange(2, 1, shTruncSync.getLastRow() - 1, shTruncSync.getLastColumn()).clearContent();
          }
          return ContentService.createTextOutput(JSON.stringify({
            status: 'success',
            success: true,
            message: 'Sheet ' + sheetName + ' berhasil dikosongkan (forceTruncate aktif).'
          })).setMimeType(ContentService.MimeType.JSON);
        }
        return ContentService.createTextOutput(JSON.stringify({ 
          status: 'skipped', 
          success: true, 
          message: 'Data kosong diabaikan untuk melindungi sheet ' + sheetName + ' dari penghapusan tidak disengaja.' 
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var ss = getSpreadsheet(targetSsId);
      var sheet = getSheetCaseInsensitive_(ss, sheetName);
      if (!sheet) {
        var resolvedName = String(sheetName || '').trim().toUpperCase() === 'PENILAIAN_NON_DAPODIK' ? 'Penilaian_Non_Dapodik' : sheetName;
        sheet = ss.insertSheet(resolvedName);
      }
      
      var lastCol = sheet.getLastColumn();
      var lastRow = sheet.getLastRow();
      
      // If append mode is not requested, preserve existing link cells before clearing
      var isAppend = params.append === true || params.isAppend === true;
      var existingRows = (!isAppend && lastRow > 1 && lastCol > 0) ? sheet.getRange(1, 1, lastRow, lastCol).getValues() : [];
      var existingHeaders = existingRows.length > 0 ? existingRows[0] : [];

      // Circuit Breaker Anti-Hapus: Jangan timpa jika data baru berkurang drastis
      var upperSyncName = String(sheetName || '').toUpperCase().trim();
      var isProtectedSmallMasterSync = ['KELAS', 'JENJANG', 'TAHUN_AJARAN', 'TAHUNAJARAN', 'SEMESTER', 'BIAYA', 'SISWA', 'GURU', 'MAPEL', 'JURUSAN', 'USERS'].indexOf(upperSyncName) !== -1;
      var syncDropBlocked = isProtectedSmallMasterSync
        ? (lastRow >= 4 && dataJson.length <= (lastRow - 1) * 0.5)
        : (lastRow > 15 && dataJson.length < (lastRow - 1) * 0.2);
      if (!isAppend && syncDropBlocked && !params.forceTruncate) {
        return ContentService.createTextOutput(JSON.stringify({ 
          status: 'skipped', 
          success: false, 
          message: 'Proteksi Anti-Hapus Aktif: Data baru (' + dataJson.length + ') jauh lebih sedikit dibanding data sheet ' + sheetName + ' (' + (lastRow - 1) + ' baris). Operasi penimpaan ditolak demi keamanan.' 
        })).setMimeType(ContentService.MimeType.JSON);
      }

      // Check or initialize headers
      var schemas = [{"name":"LOG","headers":["LogID","UserID","Username","Tanggal","Aktivitas","Modul","IP","Device","Browser","CreatedAt"]},{"name":"AUDIT_LOG","headers":["AuditID","UserID","Username","Tabel","RecordID","Field","ValueLama","ValueBaru","Tanggal","CreatedAt"]},{"name":"SESSIONS","headers":["SessionID","UserID","Username","Token","IPAddress","Device","LoginAt","ExpiredAt","Status"]},{"name":"NOTIFIKASI","headers":["NotifID","UserID","Judul","Pesan","Tipe","Link","IsRead","DibacaPada","CreatedAt"]},{"name":"SISWA","headers":["NoPDKT","TahunMasuk","NISN","NamaLengkap","JenisKelamin","TempatLahir","TanggalLahir","NIK","AnakKe","Saudara","Agama","GolonganDarah","TinggiBadan","BeratBadan","Prestasi","Hobi","CatatanPenting","Alamat","RT","RW","Kelurahan","Kecamatan","Kota","Provinsi","KodePos","JenisTinggal","AlatTransportasi","NomorHP","Email","AsalSekolah","SKHUN","PenerimaKPS","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","NomorPIP","PenerimaSantunan","PasFoto","NomorKartuKeluarga","NamaAyah","NIKAyah","TempatLahirAyah","TanggalLahirAyah","PendidikanAyah","PekerjaanAyah","PenghasilanAyah","TeleponAyah","StatusAyah","NamaIbu","NIKIbu","TempatLahirIbu","TanggalLahirIbu","PendidikanIbu","PekerjaanIbu","PenghasilanIbu","TeleponIbu","StatusIbu","StatusYatim","NamaWali","TempatLahirWali","TanggalLahirWali","PendidikanWali","PekerjaanWali","PenghasilanWali","Hubungan","TeleponWali","AktaKelahiran","KartuKeluarga","KIA","KTPAyah","KTPIbu","Ijazah","KTPWali","Rapor","SuratPindah","SuratKeterangan","SuratDomisili","SKTMUrl","KartuKJPUrl","BukuRekeningKJPUrl","SuratKematianAyahUrl","SuratKematianIbuUrl","StatusBekerja","KelompokBelajar","CatatanSosial","FormPendaftaran","SPernyataan","SKesanggupan","BerkasLainnya","Status","KelasSaatIni","2023","2024","2025","2026","2027"]},{"name":"ORANG_TUA","headers":["OrtuID","SiswaID","NamaSiswa","NISN","Hubungan","Nama","NIK","TempatLahir","TanggalLahir","Pendidikan","Pekerjaan","Penghasilan","NoHP","Alamat","StatusHidup","CreatedAt","UpdatedAt"]},{"name":"YATIM_PIATU","headers":["YatimID","NoPDKT","NISN","NamaSiswa","Kelas","StatusYatim","NamaAyah","StatusAyah","NamaIbu","StatusIbu","NamaWali","NoHPWali","Alamat","PenerimaKPS_PIP","PenerimaPIP","NomorPIP","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaSantunan","SKTMUrl","Keterangan","CreatedAt","UpdatedAt"]},{"name":"REKAP_SISWA_KELURAHAN","headers":["RekapKelurahanID","NamaSiswa","NISN","RW","RT","Kelurahan","Kecamatan","Kota","Kelas","Status","JenisKelamin","Alamat","NamaAyah","NamaIbu","NoHP","StatusYatim","CreatedAt","UpdatedAt"]},{"name":"PRESTASI_SISWA","headers":["PrestasiID","SiswaID","NISN","NamaSiswa","Kelas","NamaPrestasi","Bidang","Tingkat","Peringkat","Tahun","Penyelenggara","NoSertifikat","SertifikatUrl","PoinReward","Status","CreatedAt"]},{"name":"KENAIKAN_KELAS","headers":["KenaikanID","SiswaID","NISN","NamaSiswa","KelasAsal","KelasTujuan","TahunAjaran","Semester","StatusKenaikan","CatatanKeputusan","TanggalProses","CreatedAt","UpdatedAt"]},{"name":"KELULUSAN","headers":["KelulusanID","SiswaID","NISN","NamaSiswa","KelasTerakhir","TahunLulus","NomorSKL","NomorIjazah","NilaiAkhir","Predikat","StatusKelulusan","Keterangan","TanggalLulus","CreatedAt","UpdatedAt"]},{"name":"ALUMNI","headers":["AlumniID","Nama","NISN","JenisKelamin","KelasTerakhir","TahunLulus","StatusLanjut","NamaKampus_Instansi","Jurusan_Pekerjaan","Kontak","Email","Alamat","CreatedAt"]},{"name":"GURU","headers":["GuruID","NIK","NIP","NUPTK","Nama","Gelar","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NoHP","Email","Jabatan","WaliKelas","StatusKepegawaian","Pendidikan","Jurusan","TMT","Status","Foto","CreatedAt","UpdatedAt"]},{"name":"JABATAN_GTK","headers":["JabatanID","NamaJabatan","TugasUtama","Eselon_Tingkat","BebanJam","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"RIWAYAT_MENGAJAR","headers":["RiwayatID","GuruID","NamaGuru","TahunAjaran","Semester","Mapel","Kelas","JumlahJam","StatusSK","NoSKMengajar","CreatedAt"]},{"name":"FORM_FIELDS","headers":["key","label","type","grid","required","show","options","modul","formId","placeholder","urutan","keterangan"]},{"name":"SPMB_PENDAFTAR","headers":["NoRegistrasi","NamaCalonSiswa","NISN","NIK","JenisKelamin","TempatLahir","TanggalLahir","Agama","Alamat","NamaAyah","NamaIbu","Kontak","JalurMasuk","AsalSekolah","StatusBerkas","SkorSeleksi","HasilKeputusan","NoPDKT","KelompokMPLS","StatusDaftarUlang","UkuranSeragam","TanggalDaftar","CreatedAt"]},{"name":"SPMB_VERIFIKASI","headers":["VerifikasiID","NoRegistrasi","NamaCalonSiswa","NISN","StatusBerkas","AktaKelahiran","KartuKeluarga","Ijazah","KTPOrtu","PasFoto","SuratPernyataan","CatatanVerifikasi","Verifikator","TanggalVerifikasi"]},{"name":"SPMB_SELEKSI","headers":["SeleksiID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","NilaiAkademik","NilaiWawancara","NilaiPrestasi","NilaiTesTulis","SkorSeleksi","Ranking","Rekomendasi","StatusSeleksi"]},{"name":"SPMB_PENGUMUMAN","headers":["PengumumanID","NoRegistrasi","NamaCalonSiswa","NISN","JalurMasuk","SkorSeleksi","HasilKeputusan","NomorSK","TanggalPengumuman","CatatanKelulusan"]},{"name":"SPMB_DAFTAR_ULANG","headers":["DaftarUlangID","NoRegistrasi","NamaCalonSiswa","NISN","NoPDKT","KelasDiterima","KelompokMPLS","StatusDaftarUlang","TanggalDaftarUlang","UkuranSeragam","PembayaranAwal","Catatan"]},{"name":"DAPODIK_VALIDASI","headers":["ValidasiID","SiswaID","NISN","NIK","NoKK","NamaSiswa","NamaIbuKandung","TanggalLahir","StatusDapodik","CatatanInvalid","TglValidasi","UpdatedAt","TahunAjaran","Buktiterdaftar"]},{"name":"TAHUN_AJARAN","headers":["TAID","Nama","TahunMulai","TahunSelesai","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"SEMESTER","headers":["SemesterID","Nama","TahunAjaranID","TahunPelajaran","Semester","TanggalMulai","TanggalSelesai","Aktif"]},{"name":"JENJANG","headers":["JenjangID","Kode","NamaJenjang","TingkatAwal","TingkatTengah","TingkatAkhir","Keterangan","Aktif"]},{"name":"KELAS","headers":["KelasID","NamaKelas","JenjangID","Tingkat","WaliKelasID","NamaWaliKelas","NamaTutor","Ruangan","Kapasitas","TahunAjaran","Status"]},{"name":"MAPEL","headers":["MapelID","Kode","NamaMapel","Kategori","KKM","GuruID","GuruPengampu","Jenjang","Kelas","Kelompok","Fase","BebanJP","Status"]},{"name":"HARI_LIBUR","headers":["HariLiburID","Tanggal","TanggalSelesai","Nama","Jenis","TahunAjaran","Keterangan"]},{"name":"JADWAL","headers":["JadwalID","Hari","JamMulai","JamSelesai","KelasID","NamaKelas","MapelID","NamaMapel","GuruID","NamaGuru","Ruangan","TAID","SemesterID","Status","CreatedAt","UpdatedAt"]},{"name":"AGENDA","headers":["AgendaID","Tanggal","GuruID","NamaGuru","MapelID","NamaMapel","KelasID","NamaKelas","JamKe","MateriPokok","KegiatanPembelajaran","KehadiranSiswa","Hambatan","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"ABSENSI","headers":["AbsenID","Tanggal","SiswaID","NISN","NamaSiswa","KelasID","NamaKelas","JamMasuk","JamPulang","Status","Keterangan","Lokasi","Latitude","Longitude","QRCode","PetugasID","CreatedAt","UpdatedAt"]},{"name":"ABSENSI_GURU","headers":["AbsenGuruID","Tanggal","GuruID","NIP","NamaGuru","JamMasuk","JamPulang","Status","Lokasi","Latitude","Longitude","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PERIZINAN","headers":["IzinID","Tanggal","TipePengaju","SiswaID","NISN","NamaSiswa","Kelas","GuruID","NIP","NamaGuru","JenisIzin","Keterangan","TanggalMulai","TanggalSelesai","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","CreatedAt","UpdatedAt"]},{"name":"IZIN_SAKIT_SISWA","headers":["IzinID","SiswaID","NISN","NamaSiswa","Kelas","TanggalMulai","TanggalSelesai","JenisIzin","Alasan","BuktiSuratUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"IZIN_CUTI_GURU","headers":["CutiID","GuruID","NIP","NamaGuru","TanggalMulai","TanggalSelesai","JenisCuti","Alasan","LampiranUrl","StatusPersetujuan","DisetujuiOleh","Catatan","CreatedAt"]},{"name":"REKAP_PRESENSI","headers":["RekapID","PeriodeBulan","TahunAjaran","Semester","Kelas","SiswaID","NISN","NamaSiswa","Hadir","Izin","Sakit","Alpa","Terlambat","PersentaseHadir"]},{"name":"QR_LOG","headers":["QRLogID","Tanggal","Waktu","UserID","NISN_NIP","NamaPengguna","Peran","QRCode","TipeScan","Latitude","Longitude","Device","Browser","Status","Keterangan","CreatedAt"]},{"name":"BANK_SOAL","headers":["BankSoalID","Mapel","Kelas","Kurikulum","JenisAsesmen","Durasi","Guru","JumlahSoal","TipeSoal","Kesulitan","FolderDriveGambar","Status","SoalJSON","CreatedAt","UpdatedAt","KKM","AcakSoal","AcakOpsi","TampilkanNilai","Token","TahunAjaran","Semester","Jenjang","Topik"]},{"name":"UJIAN","headers":["UjianID","BankSoalID","NamaUjian","Mapel","Kelas","JenisUjian","Tanggal","JamMulai","JamSelesai","Durasi","Peserta","Proktor","JumlahSoal","AcakSoal","AcakOpsi","TampilkanNilai","Token","Status","NilaiRataRata","CreatedAt","UpdatedAt","KKM","TahunAjaran","Semester","Jenjang","DurasiMenit","BatasPelanggaran"]},{"name":"TOKEN","headers":["TokenID","UjianID","NamaUjian","Kelas","Token","Tanggal","JamMulai","JamSelesai","DurasiMenit","Status","CreatedAt"]},{"name":"SOAL","headers":["DetailSoalID","UjianID","BankSoalID","MataPelajaran","Kelas","Jenjang","NomorSoal","Pertanyaan","LinkGambar","GambarIlustrasiUrl","FolderDriveGambar","KategoriIlustrasi","TipeSoal","PilihanA","PilihanB","PilihanC","PilihanD","PilihanE","KunciJawaban","PembahasanRasional","Bobot","CreatedAt","TingkatKesulitan","Stimulus","Kompetensi","AcakOpsi","AudioUrl","KunciAlternatif","StatusSoal","UpdatedAt"]},{"name":"JAWABAN","headers":["JawabanID","UjianID","SiswaID","NISN","NamaSiswa","Kelas","BankSoalID","NomorSoal","JawabanSiswa","KunciJawaban","IsCorrect","Nilai","Tanggal","CreatedAt"]},{"name":"DRAFT_JAWABAN","headers":["DraftID","UjianID","SiswaID","NISN","Username","JawabanJSON","SisaWaktu","LastSync","Timestamp"]},{"name":"LOG_UJIAN","headers":["LogUjianID","UjianID","SiswaID","NISN","NamaSiswa","Jenjang","Kelas","Waktu","Aktivitas","Pelanggaran","Token","IPAddress","Status","DeviceInfo","Browser","Keterangan"]},{"name":"HASIL_UJIAN","headers":["HasilUjianID","UjianID","NamaUjian","SiswaID","NISN","NamaSiswa","Kelas","Benar","Salah","TotalSoal","Nilai","Ranking","StatusTuntas","WaktuSelesai","CreatedAt","NilaiMentah","Pelanggaran","Durasi","IdJadwal","JawabanDetailJSON","Kosong","Predikat","Penalti"]},{"name":"ANALISIS_SOAL","headers":["AnalisisID","UjianID","BankSoalID","SoalID","NomorSoal","TingkatKesukaran","DayaPembeda","StatusSoal","KunciJawaban","JumlahPeserta","BenarA","BenarB","BenarC","BenarD","BenarE","Rekomendasi","CreatedAt","UpdatedAt"]},{"name":"TUGAS","headers":["TugasID","Judul","Mapel","Kelas","Guru","Tenggat","Kategori","Petunjuk","Kumpul","TotalSiswa","Status","NilaiRataRata","CreatedAt","UpdatedAt"]},{"name":"PENGUMPULAN_TUGAS","headers":["PengumpulanID","TugasID","JudulTugas","SiswaID","NISN","NamaSiswa","Kelas","Status","Nilai","CatatanGuru","FileUrl","WaktuKumpul","CreatedAt"]},{"name":"MATERI_DIGITAL","headers":["MateriID","Judul","Mapel","Kelas","Guru","Deskripsi","FileUrl","TipeMateri","UkuranFile","Status","CreatedAt"]},{"name":"CP_ATP","headers":["CpaID","Mapel","Fase","Elemen","CapaianPembelajaran","TujuanPembelajaran","AlurTujuan","Kelas","Semester"]},{"name":"NILAI","headers":["NilaiID","SiswaID","NISN","NamaSiswa","Kelas","Mapel","Guru","Semester","TahunAjaran","TipePenilaian","SumberNilai","JudulPenilaian","NilaiAngka","NilaiFormatif_TP","NilaiUTS_STS","NilaiUAS_SAS","NilaiAkhir","KKM","Predikat","CapaianKompetensi","StatusTuntas","Keterangan","TanggalPenilaian","CreatedAt","UpdatedAt"]},{"name":"RAPOR","headers":["RaporID","SiswaID","NISN","NamaSiswa","Kelas","Semester","TahunAjaran","NilaiRataRata","Ranking","StatusKenaikan","CatatanWaliKelas","TanggalRapor","CreatedAt","UpdatedAt"]},{"name":"MASTER_SILABUS","headers":["id","no","kodeJenjang","Jenjang","kelas","semester","kodeMapel","NamaMapel","noModul","temaModul","subKe","kodeSubTugas","topikSubTugas","status","keterangan","fileUrl","fileName"]},{"name":"KURIKULUM_MODUL","headers":["id","noModul","kodeModul","judulModul","kodeMapel","NamaMapel","Jenjang","kelas","semester","Unit","materiPokok"]},{"name":"BIAYA","headers":["No","BiayaID","KodeBiaya","NamaBiaya","Kategori","Jenjang","Target_Kelas","KelasID","SiswaID","NamaSiswa","Nominal","Periode","Wajib","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"TAGIHAN","headers":["TagihanID","NoPDKT","NamaSiswa","Kelas","KodeBiaya","NamaBiaya","TahunAjaran","Semester","TanggalTagihan","JatuhTempo","Nominal","Diskon","TotalTagihan","TanggalBayar","TotalBayar","SisaTagihan","Status","Keterangan"]},{"name":"PEMBAYARAN","headers":["PembayaranID","TagihanID","InvoiceID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Nominal","Status","Catatan"]},{"name":"INVOICE","headers":["InvoiceID","PembayaranID","TagihanID","SiswaID","NamaSiswa","Kelas","Tanggal","MetodePembayaran","Total","Status","Catatan"]},{"name":"TABUNGAN","headers":["No","TabunganID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","Jenis","Debit","Kredit","SaldoSebelumnya","SaldoAkhir","PetugasID","Keterangan","Status","CreatedAt"]},{"name":"KAS","headers":["KasID","Tanggal","Kategori","Jenis","Masuk","Keluar","Nominal","Keterangan","Petugas","Referensi","Status","CreatedAt","UpdatedAt"]},{"name":"PENGELUARAN","headers":["PengeluaranID","Tanggal","Kategori","NamaPengeluaran","Nominal","Penerima","MetodePembayaran","BuktiUrl","PetugasID","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"JURNAL_UMUM","headers":["JurnalID","Tanggal","KodeAkun","NamaAkun","Keterangan","Debit","Kredit","Referensi","UserID","CreatedAt","UpdatedAt"]},{"name":"BIMBINGAN","headers":["BimbinganID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","GuruBKID","Konselor","JenisBimbingan","PokokMasalah","Urgensi","HasilTindakLanjut","Status","CatatanRahasia","CreatedAt","UpdatedAt"]},{"name":"PELANGGARAN","headers":["PelanggaranID","Tanggal","Jam","SiswaID","NISN","NamaSiswa","Kelas","Klasifikasi","BentukPelanggaran","Poin","Sanksi","PetugasPelapor","Status","TindakLanjutOrtu","CreatedAt","UpdatedAt"]},{"name":"KARTU_POIN_SISWA","headers":["KartuID","SiswaID","NISN","NamaSiswa","Kelas","TotalPoinPelanggaran","TotalPoinPrestasi","PoinBersih","StatusPeringatan","RekomendasiTindakan","UpdatedAt"]},{"name":"BARANG","headers":["BarangID","KodeBarang","NamaBarang","Kategori","KlasifikasiKib","Jumlah","Satuan","Lokasi","Kondisi","SumberDana","TahunPerolehan","HargaPerolehan","PenanggungJawab","Spesifikasi","QRCode","Status","CreatedAt","UpdatedAt"]},{"name":"PEMELIHARAAN","headers":["PemeliharaanID","NoTiket","BarangID","KodeBarang","NamaBarang","Lokasi","TglLapor","Pelapor","DeskripsiKerusakan","TingkatKerusakan","TindakanPerbaikan","TeknisiVendor","EstimasiBiaya","Status","TglSelesai","KeteranganHasil","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN_BARANG","headers":["PeminjamanBarangID","NoPeminjaman","NamaPeminjam","RolePeminjam","KelasAtauUnit","Kontak","BarangID","NamaBarang","Jumlah","TglPinjam","TglKembaliRencana","TglKembaliRealisasi","Keperluan","Status","Petugas","CatatanKondisi","CreatedAt","UpdatedAt"]},{"name":"SURAT_MASUK","headers":["SuratMasukID","NoAgenda","NoSuratAsal","TanggalSurat","TanggalDiterima","Pengirim","KategoriPengirim","Perihal","Sifat","StatusDisposisi","InstruksiDisposisi","DiteruskanKepada","TenggatWaktu","CatatanKepsek","LampiranNama","LampiranUrl","PenerimaBerkas","CreatedAt"]},{"name":"SURAT_KELUAR","headers":["SuratKeluarID","NoSurat","KodeKlasifikasi","TanggalSurat","JenisSurat","Penerima","AlamatPenerima","Perihal","IsiSurat","Penandatangan","JabatanPenandatangan","Status","SiswaID","NamaSiswa","NISN","Kelas","Keperluan","Tembusan","CreatedAt"]},{"name":"FILE","headers":["FileID","Kategori","Modul","NamaFile","NamaAsli","URL","Ukuran","TipeFile","UploadBy","TanggalUpload","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"ARSIP","headers":["ArsipID","NomorDokumen","JudulDokumen","Kategori","TahunAjaran","TahunTerbit","FormatFile","UkuranFile","FileUrl","Pengunggah","TingkatAkses","Deskripsi","Tags","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"BUKU","headers":["BukuID","KodeBuku","ISBN","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","LokasiRak","StokTotal","StokTersedia","Deskripsi","CoverUrl","Status","CreatedAt","UpdatedAt"]},{"name":"PEMINJAMAN","headers":["PeminjamanID","KodePeminjaman","BukuID","JudulBuku","PeminjamID","NamaPeminjam","TipePeminjam","KelasOrDepartemen","TanggalPinjam","TenggatKembali","TanggalKembali","Status","Denda","Catatan","PetugasID","CreatedAt","UpdatedAt"]},{"name":"DENDA","headers":["DendaID","PeminjamanID","KodePeminjaman","NamaPeminjam","JudulBuku","Tanggal","Nominal","Status","TanggalBayar","PetugasID","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGUNJUNG_PERPUS","headers":["PengunjungID","Tanggal","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","Keperluan","WaktuMasuk","WaktuKeluar","CreatedAt"]},{"name":"WA_LOG","headers":["IDPesan","Kategori","NamaPenerima","PeranPenerima","NomorWhatsApp","IsiPesan","Status","WaktuKirim","Pengirim"]},{"name":"EKSKUL","headers":["KodeEkskul","NamaEkskul","Kategori","NamaPembina","HariLatihan","WaktuLatihan","TempatLatihan","Kuota","Deskripsi","Status","CreatedAt","UpdatedAt"]},{"name":"EKSKUL_ANGGOTA","headers":["KodeEkskul","NamaEkskul","SiswaID","NIS","NamaSiswa","Kelas","Jabatan","TanggalBergabung","NilaiRapor","Keterangan","Status","CreatedAt","UpdatedAt"]},{"name":"MADING_BERITA","headers":["IDMading","Judul","Kategori","Konten","Penulis","PeranPenulis","TanggalPublikasi","Status","Prioritas","TargetAudiens","GambarUrl","LampiranUrl","CreatedAt"]},{"name":"WEB_CONFIG","headers":["appName","subJudulNavbar","judulSidebar","logoUrl","heroImageUrl","teksHero","heroBaris1","heroBaris2","heroSubteks","heroHeadline","heroSubheadline","sambutanKepsek","visiSekolah","misiSekolah","videoProfilUrl","waConsultation","instagramUrl","facebookUrl","youtubeUrl","npsn","kepalaSekolah","academicYearActive","footerJudul","footerAlamat","footerTelepon","footerEmail","footerHakCipta","linkFb","linkIg","linkYt","linkTg","pendaftaranStatus","runningText","alur1_judul","alur1_desc","alur2_judul","alur2_desc","alur3_judul","alur3_desc","alur4_judul","alur4_desc","visi","misi"]},{"name":"SUARA_KOMUNITAS","headers":["id","nama","peran","teks","status","tanggal","createdAt"]},{"name":"STRUKTUR_ORGANISASI","headers":["PejabatID","NamaLengkap","Jabatan","Kategori","HierarkiLevel","ParentJabatan","NoHP","Email","FotoUrl","Tupoksi","Status","Urutan","CreatedAt","UpdatedAt"]},{"name":"JADWAL_PIKET","headers":["PiketID","Tipe","Hari","NamaPetugas","Peran","LokasiTugas","JamMulai","JamSelesai","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"RAPAT","headers":["RapatID","Tanggal","Waktu","JudulRapat","Kategori","Tempat","PemimpinRapat","Notulis","Agenda","HasilNotulen","DaftarHadirUrl","TindakLanjut","Status","CreatedAt","UpdatedAt"]},{"name":"E_VOTING","headers":["VotingID","NoKandidat","NamaKetua","NamaWakil","Visi","Misi","FotoKandidatUrl","TotalSuara","Persentase","Status","TahunPeriode","CreatedAt","UpdatedAt"]},{"name":"KOMITE_SEKOLAH","headers":["AnggotaID","Nama","Jabatan","Unsur","NoHP","Email","Periode","ProgramKerja","Status","CreatedAt","UpdatedAt"]},{"name":"UKS","headers":["UksID","Tanggal","SiswaID","NamaSiswa","Kelas","Keluhan","DiagnosaAwal","Tindakan","ObatDiberikan","PetugasPiket","Rujukan","Status","CreatedAt","UpdatedAt"]},{"name":"KOPERASI","headers":["TransaksiID","Tanggal","TipeTransaksi","AnggotaID","NamaAnggota","Kategori","NamaBarang","Jumlah","HargaSatuan","Total","MetodeBayar","Petugas","Keterangan","CreatedAt","UpdatedAt"]},{"name":"KANTIN","headers":["KantinID","Tanggal","NamaStan","MenuMakanan","Kategori","StokAwal","Terjual","Sisa","Harga","TotalOmset","Status","Keterangan","CreatedAt","UpdatedAt"]},{"name":"PENGADUAN","headers":["AduanID","Tanggal","PengirimNama","Kategori","Subjek","IsiPengaduan","BuktiFotoUrl","Kontak","Status","Tanggapan","PetugasTindakLanjut","WaktuSelesai","CreatedAt","UpdatedAt"]},{"name":"DONASI_WAKAF","headers":["DonasiID","Tanggal","NamaDonatur","Tipe","ProgramDonasi","Nominal","BarangBentuk","MetodePembayaran","BuktiTransferUrl","DoaHarapan","StatusVerifikasi","PenyaluranStatus","Petugas","CreatedAt","UpdatedAt"]},{"name":"ANTRIAN","headers":["AntrianID","Tanggal","NomorAntrian","KodeLayanan","NamaLayanan","NamaPemohon","NoLoket","Petugas","WaktuAmbil","WaktuPanggil","WaktuSelesai","Status","Catatan","CreatedAt","UpdatedAt"]},{"name":"ORGANISASI_SISWA","headers":["OsisID","TahunAjaran","Jabatan","SiswaID","NamaSiswa","Kelas","NoHP","ProgramKerjaUtama","Status","CreatedAt","UpdatedAt"]},{"name":"MONITORING_SUPERVISI","headers":["SupervisiID","Tanggal","GuruID","NamaGuru","Mapel","Kelas","Supervisor","AspekPerencanaan","AspekPelaksanaan","AspekEvaluasi","SkorAkhir","Predikat","CatatanRekomendasi","CreatedAt","UpdatedAt"]},{"name":"PENJAMINAN_MUTU","headers":["PmiID","TahunAjaran","StandarNasional","IndikatorMutu","KondisiSekolah","NilaiCapaian","TargetMutu","RencanaTindakLanjut","PenanggungJawab","Status","CreatedAt","UpdatedAt"]},{"name":"AKREDITASI","headers":["AkreditasiID","Komponen","ButirInstrumen","DeskripsiKriteria","BuktiFisikNama","BuktiFisikUrl","SkorAuditInternal","StatusVerifikasi","CatatanAsesor","UpdatedAt"]},{"name":"KOKURIKULER","headers":["KegiatanID","NamaProyek","TemaP5","Fasilitator","TargetKelas","Semester","TahunAjaran","DeskripsiProyek","Status","CreatedAt","UpdatedAt"]},{"name":"SETTING","headers":["Key","Value","Deskripsi","Kategori","UpdatedAt"]},{"name":"REFERENSI","headers":["Kategori","Kode","Nama","Urutan","Keterangan","Aktif"]},{"name":"USERS","headers":["UserID","Username","Password","RoleID","Nama","NIP_NISN","Email","NoHP","Status","LastLogin","Token","CreatedAt","UpdatedAt"]},{"name":"ROLE","headers":["RoleID","NamaRole","Kategori","Keterangan","JumlahUser","Aktif"]},{"name":"HAK_AKSES","headers":["HakAksesID","RoleID","MenuID","Create","Read","Update","Delete","Approve","Export","Import"]},{"name":"MENU","headers":["MenuID","ParentID","NamaMenu","Icon","URL","Urutan","Status"]},{"name":"RAPOR_PENDIDIKAN","headers":["RaporMutuID","Tahun","Jenjang","KodeIndikator","NamaIndikator","SkorCapaian","LabelCapaian","Kategori","SkorTahunLalu","DeltaPerubahan","RekomendasiPBD","UpdatedAt"]},{"name":"JADWAL_UJIAN","headers":["JadwalUjianID","UjianID","NamaUjian","Mapel","Kelas","Tanggal","JamMulai","JamSelesai","Ruang","Proktor","Token","Status","CreatedAt"]},{"name":"E_MONEY","headers":["EMoneyID","SiswaID","NISN","NamaSiswa","Kelas","Tanggal","JenisTransaksi","Masuk","Keluar","SaldoSebelumnya","SaldoAkhir","Merchant_Kantin","Keterangan","Petugas","Status","CreatedAt"]},{"name":"RKAS","headers":["RkasID","TahunAjaran","KodeKegiatan","Program","NamaKegiatan","SumberDana","KategoriBelanja","Volume","Satuan","HargaSatuan","JumlahAnggaran","Realisasi","SisaAnggaran","Triwulan","PenanggungJawab","Status","CreatedAt"]},{"name":"PENDAPATAN","headers":["PendapatanID","Tanggal","SumberDana","Kategori","Uraian","Nominal","MetodePembayaran","NoBukti","PenanggungJawab","Keterangan","Status","CreatedAt"]},{"name":"HONORARIUM","headers":["HonorID","PeriodeBulan","TahunAjaran","GuruID","NIP","NamaGuru","Jabatan","JamMengajar","TarifPerJam","Tunjangan","Potongan","TotalDiterima","StatusBayar","TanggalBayar","MetodeBayar","Keterangan","CreatedAt"]},{"name":"PIP","headers":["PipID","JenisProgram","SiswaID","NISN","NamaSiswa","Kelas","NomorKartu","BankPenyalur","NoRekening","Tahap_Periode","NominalBantuan","TanggalCair","StatusPenyaluran","BuktiUrl","Keterangan","CreatedAt"]},{"name":"SANTUNAN_LOG","headers":["SantunanID","BantuanID","Tanggal","TanggalPenyaluran","TahunAjaran","Semester","KategoriProgram","JenisBantuan","KategoriPenerima","SiswaID","NoPDKT","NISN","NamaSiswa","Kelas","Kelurahan","StatusYatim","PenerimaKJP","NomorKJP","BankKJP","NoRekeningKJP","PenerimaPIP","TahapPeriode","Nominal","BentukBantuan","Donatur_Sumber","SumberDana_Donatur","Penyalur","BuktiUrl","BuktiPenyaluranUrl","Keterangan","Status","StatusPenyaluran","CreatedAt"]},{"name":"MPLS","headers":["MplsID","KategoriMPLS","Tanggal","Waktu","JudulKegiatan_Materi","Narasumber_Pembina","Gugus_Kelompok","SiswaID","NISN","NamaSiswa","StatusKehadiran","SkorEvaluasi","LampiranUrl","Keterangan","Status","CreatedAt"]},{"name":"TATA_TERTIB","headers":["AturanID","Kategori","Pasal_Kode","UraianAturan","TingkatPelanggaran","PoinSanksi","TindakLanjut","Status","UpdatedAt"]},{"name":"MUTASI_SISWA","headers":["MutasiID","TanggalMutasi","JenisMutasi","SiswaID","NISN","NamaSiswa","KelasAsal","SekolahAsal_Tujuan","NoSuratPindah","AlasanMutasi","Status","Petugas","CreatedAt"]},{"name":"SARPRAS_RUANGAN","headers":["RuanganID","KodeRuang","NamaRuang","Gedung_Lantai","LuasM2","Kapasitas","Kondisi","PenanggungJawab","FotoUrl","Keterangan","Status","CreatedAt"]},{"name":"SARPRAS_USULAN","headers":["UsulanID","Tanggal","Jenis","NamaBarang","Kategori","Jumlah","Satuan","EstimasiHarga","TotalEstimasi","UnitPengusul","Prioritas","AlasanKebutuhan","StatusPersetujuan","DisetujuiOleh","CreatedAt"]},{"name":"PERPUS_PERMINTAAN","headers":["PermintaanID","TanggalAjuan","PemohonID","NamaPemohon","KelasOrUnit","BukuID","JudulBuku","KodeDDC","TanggalDibutuhkan","Status","Petugas","Catatan","CreatedAt"]},{"name":"BUKU_DIGITAL","headers":["EbookID","KodeDDC","Judul","Pengarang","Penerbit","TahunTerbit","Kategori","Jenjang","FormatFile","FileUrl","CoverUrl","JumlahBaca","Status","CreatedAt"]},{"name":"GURU_ARSIP","headers":["ArsipID","GuruID","NIP","NamaGuru","JudulDokumen","Kategori","TahunAjaran","Semester","FileUrl","Keterangan","TanggalUpload","Status"]},{"name":"GURU_WALI","headers":["BinaanID","TahunAjaran","GuruID","NamaGuruWali","SiswaID","NISN","NamaSiswa","Kelas","TopikBimbingan","CatatanPerkembangan","TanggalBimbingan","Status"]},{"name":"UKS_REKAM_MEDIS","headers":["RekamMedisID","Tanggal","Waktu","SiswaID","NISN","NamaSiswa","Kelas","Keluhan","SuhuTubuh","Tensi","DiagnosaAwal","Tindakan","ObatDiberikan","Petugas","Status","CreatedAt"]},{"name":"UKS_STOK_OBAT","headers":["ObatID","KodeObat","NamaObat","Kategori","Stok","Satuan","MinimalStok","TanggalKadaluarsa","LokasiSimpan","Status","UpdatedAt"]},{"name":"UKS_RUJUKAN_PUSKESMAS","headers":["RujukanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KeluhanUtama","TindakanAwal","TujuanFaskes","NamaPendamping","KontakOrtu","Status","CreatedAt"]},{"name":"PIKET_GURU","headers":["PiketGuruID","Hari","Tanggal","GuruID","NamaGuru","LokasiPos","Shift_Jam","StatusHadir","CatatanKejadian","CreatedAt"]},{"name":"PIKET_SISWA","headers":["PiketSiswaID","Hari","Kelas","SiswaID","NamaSiswa","TugasPiket","Keterangan","Status","CreatedAt"]},{"name":"BUKU_TAMU_GERBANG","headers":["TamuID","Tanggal","JamMasuk","JamKeluar","NamaTamu","Instansi_Alamat","NoHP","BertemuDengan","Keperluan","PetugasPiket","Foto_TTD","Status","CreatedAt"]},{"name":"SURAT_PENGAJUAN","headers":["PengajuanID","TanggalPengajuan","PemohonID","NamaPemohon","Peran","Kelas","JenisSurat","Keperluan","DataPendukungJSON","StatusPengajuan","NomorSuratTerbit","FileSuratUrl","DiprosesOleh","Catatan","CreatedAt"]},{"name":"TEMPLATE_SURAT","headers":["TemplateID","KodeTemplate","NamaTemplate","Kategori","IsiTemplateHTML","Variabel","Status","UpdatedAt"]},{"name":"TURNAMEN_EDUKATIF","headers":["TurnamenID","NamaTurnamen","Kategori","Tanggal","Babak","PesertaA","PesertaB","SkorA","SkorB","Pemenang","PiagamUrl","Status","CreatedAt"]},{"name":"KAHOOT_LIVE","headers":["RoomID","PinRoom","JudulKuis","Mapel","Host","SoalJSON","JumlahPeserta","PeringkatJSON","StatusRoom","CreatedAt"]},{"name":"GAME_EDUKATIF_SKOR","headers":["SkorID","NamaGame","Kategori","SiswaID","NamaSiswa","Kelas","Skor","Level","WaktuDetik","Tanggal","CreatedAt"]},{"name":"WEB_DOWNLOADS","headers":["DownloadID","Judul","Kategori","Deskripsi","FileUrl","UkuranFile","TanggalUpload","JumlahUnduhan","Status"]},{"name":"WEB_GALLERY","headers":["GaleriID","JudulFoto","Kategori","Deskripsi","ImageUrl","TanggalKegiatan","Fotografer","Status"]},{"name":"BEL_SEKOLAH","headers":["BelID","Hari","Jam","NamaSesi","TipeSuara","TeksPengumumanTTS","AudioUrl","Aktif","CreatedAt"]},{"name":"BACKUP_LOG","headers":["BackupID","Tanggal","Waktu","TipeOperasi","CakupanSheet","JumlahRecord","UkuranFile","Pelaku","Status","Keterangan"]},{"name":"PROGRAM_KERJA_OSIS","headers":["ProkerID","TahunAjaran","NamaKegiatan","BidangSekbid","TanggalPelaksanaan","AnggaranDiajukan","RealisasiAnggaran","PenanggungJawab","LPJUrl","Status","CreatedAt"]},{"name":"UKS_PEMERIKSAAN_FASILITAS","headers":["PemeriksaanID","Tanggal","LokasiUKS","ChecklistKebersihan","KelengkapanAlat","KetersediaanAir","KondisiKasur_Tandu","PetugasPemeriksa","Temuan","TindakLanjut","Status","CreatedAt"]},{"name":"KOPERASI_KATALOG","headers":["ProdukID","KodeProduk","NamaProduk","Kategori","Ukuran_Atribut","HargaBeli","HargaJual","Stok","Satuan","Supplier","Status","UpdatedAt"]},{"name":"KOPERASI_SIMPAN_PINJAM","headers":["SimpanPinjamID","Tanggal","GuruID","NamaGuru","JenisTransaksi","SimpananPokok","SimpananWajib","PinjamanPokok","AngsuranKe","Nominal","SisaPinjaman","Status","Petugas","CreatedAt"]},{"name":"KANTIN_MENU","headers":["MenuID","KodeMenu","NamaStan","NamaMenu","Kategori","Harga","StokHarian","Satuan","StatusHalal_Sehat","Status","UpdatedAt"]},{"name":"RAPAT_PRESENSI","headers":["PresensiRapatID","RapatID","Tanggal","JudulRapat","PesertaID","NamaPeserta","Jabatan","StatusHadir","WaktuHadir","TandaTanganUrl","Catatan","CreatedAt"]},{"name":"KOMITE_ASPIRASI","headers":["AspirasiID","Tanggal","NamaOrtu_Masyarakat","NamaSiswa","Kelas","Kategori","TopikAspirasi","Usulan_Masukan","TanggapanKomite","StatusTindakLanjut","CreatedAt"]},{"name":"ANTRIAN_LOKET","headers":["LoketID","KodeLayanan","NamaLayanan","NomorLoket","NamaPetugas","Deskripsi","StatusLoket","PengaturanSuaraTTS","UpdatedAt"]},{"name":"PENJAMINAN_MUTU_AUDIT","headers":["AuditMutuID","TahunAjaran","StandarSNP","AspekEDS","SkorEDS","TemuanAudit","AkarMasalah","RekomendasiPerbaikan","Auditor","TanggalAudit","Status"]},{"name":"SARPRAS_PEMERIKSAAN","headers":["PemeriksaanSarprasID","Tanggal","RuanganID","NamaRuangan","BarangID","NamaBarang","KondisiFisik","Kelayakan","Pemeriksa","CatatanTemuan","StatusTindakLanjut","CreatedAt"]},{"name":"SARPRAS_PENGADAAN","headers":["PengadaanID","Tanggal","UsulanID","NamaBarang","Kategori","Jumlah","Satuan","HargaSatuan","TotalBiaya","SumberDana","Vendor_Toko","NoFaktur_PO","StatusPengadaan","PenanggungJawab","CreatedAt"]},{"name":"JENIS_UJIAN","headers":["JenisUjianID","Kode","NamaJenisUjian","BobotNilai","MinimalKKM","DurasiDefaultMenit","Keterangan","Status"]},{"name":"PENGUMUMAN_KELUARGA","headers":["PengumumanKeluargaID","Tanggal","Judul","TargetKelas_Siswa","IsiPesan","Kategori","KirimWhatsApp","Pengirim","Status","CreatedAt"]},{"name":"CATATAN_KHUSUS_SISWA","headers":["CatatanID","Tanggal","SiswaID","NISN","NamaSiswa","Kelas","KategoriCatatan","UraianCatatan","TindakLanjut","Pencatat","SifatRahasia","CreatedAt"]},{"name":"ALAT_POLLING","headers":["PollingID","Tanggal","Pertanyaan","OpsiJSON","TotalPemilih","Kelas","Pembuat","Status","CreatedAt"]},{"name":"BERKAS_KEUANGAN","headers":["BerkasID","NomorBerkas","NamaBerkas","Kategori","TahunAnggaran","TanggalUpload","DiunggahOleh","FileUrl","FileSize","Status","Keterangan","CreatedAt"]},{"name":"EKSKUL_JADWAL","headers":["JadwalEkskulID","KodeEkskul","NamaEkskul","Hari","Tanggal","WaktuMulai","WaktuSelesai","Tempat","Pembina","MateriKegiatan","Status","Keterangan","CreatedAt"]},{"name":"ELEARNING_KUIS","headers":["KuisID","Tipe","Judul","Mapel","Kelas","Guru","DurasiMenit","SoalJSON","JumlahSoal","SkorTertinggi","Status","CreatedAt"]},{"name":"PERPUS_ANGGOTA","headers":["AnggotaPerpusID","NoKartuPerpus","UserID","NISN_NIP","Nama","Peran","KelasOrUnit","TanggalDaftar","MasaBerlaku","Status","CreatedAt"]},{"name":"KODE_DDC","headers":["KodeDDC","RentangKelas","NamaKlasifikasi","SubBidang","LokasiRak","Keterangan","Status"]},{"name":"KALENDER_KEGIATAN","headers":["KegiatanID","Tanggal","TanggalSelesai","Judul","Kategori","Lokasi","PenanggungJawab","Status","Keterangan","CreatedAt"]},{"name":"WEB_FAQ","headers":["FaqID","Kategori","Pertanyaan","Jawaban","Urutan","Status","UpdatedAt"]},{"name":"RIWAYAT_GENERATOR","headers":["WAKTU","JENIS","JENJANG","KELAS","SEMESTER","MAPEL","JUMLAH","STATUS","CATATAN"]},{"name":"Penilaian_Non_Dapodik","headers":["Timestamp","Nama Pengisi","Kelas","Nama Siswa","NIS/ID Siswa","Kelurahan","Status","Kedisiplinan","Tanggung Jawab","Kesantunan","Etika","Integritas","Kerja Sama","Partisipasi","Kerapian","Kebersihan","Kreativitas","Inovasi","Pengembangan Diri","Kepemimpinan","Kemandirian","Empati","Toleransi","Komunikasi","Ketekunan","Religiusitas","Nasionalisme","Kejujuran","Inisiatif","Kepercayaan Diri","Pengendalian Diri","Sportivitas","Peduli Lingkungan","Gotong Royong","Adaptabilitas","Manajemen Waktu","Literasi Digital","Skor Mentah Aspek","Karakter & Etika (15%)","Disiplin & Kemandirian (10%)","Sosial & Kepemimpinan (5%)","Kreativitas & Pengembangan (5%)","Nilai Aspek (100)","Nilai Kehadiran","Nilai Tabungan","Nilai Keuangan (100)","Nilai Keseluruhan","Predikat Akhir","Rangking","Catatan Tambahan"]}];
      var targetSchema = schemas.find(function(s) { return s.name.toUpperCase() === sheetName.toUpperCase(); });

      if (lastCol === 0 || lastRow === 0) {
        var defaultHeaders = targetSchema ? targetSchema.headers : Object.keys(dataJson[0]);
        sheet.appendRow(defaultHeaders);
        sheet.getRange(1, 1, 1, defaultHeaders.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
        sheet.setFrozenRows(1);
      }

      lastCol = sheet.getLastColumn();
      var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];

      // Auto expand missing headers if dataJson has new fields (e.g. fileUrl, fileName)
      if (lastCol > 0 && headers.length > 0 && dataJson.length > 0 && typeof dataJson[0] === 'object') {
        var existingHeadersUpper = headers.map(function(h) { return String(h || '').toUpperCase().trim(); });
        var missingKeys = Object.keys(dataJson[0]).filter(function(k) {
          return existingHeadersUpper.indexOf(String(k).toUpperCase().trim()) === -1;
        });
        if (missingKeys.length > 0) {
          var startCol = sheet.getLastColumn() + 1;
          sheet.getRange(1, startCol, 1, missingKeys.length).setValues([missingKeys]);
          sheet.getRange(1, startCol, 1, missingKeys.length)
            .setFontWeight('bold')
            .setBackground('#1e293b')
            .setFontColor('#ffffff');
          headers = headers.concat(missingKeys);
        }
      }

      var rowsToAppend = dataJson.map(function(rowObj, rIdx) {
        return headers.map(function(h) {
          var val = resolveRowValue(rowObj, h);
          // Link Preservation Protection: jika nilai baru kosong, tetapi kolom adalah tautan berkas dan data sheet sebelumnya sudah memiliki tautan URL, pertahankan tautan lama!
          var cleanH = String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          var isLinkCol = cleanH === 'fileurl' || cleanH === 'link' || cleanH === 'pdfurl' || cleanH === 'url' || cleanH === 'driveurl' || cleanH === 'tautan' || cleanH === 'linkmodul' || cleanH === 'linkfile' || cleanH === 'linkberkas';
          if (!val && isLinkCol && existingRows.length > (rIdx + 1)) {
            var origColIdx = -1;
            for (var ec = 0; ec < existingHeaders.length; ec++) {
              if (String(existingHeaders[ec] || '').toLowerCase().replace(/[^a-z0-9]/g, '') === cleanH) {
                origColIdx = ec;
                break;
              }
            }
            if (origColIdx !== -1) {
              var oldVal = existingRows[rIdx + 1][origColIdx];
              if (oldVal && String(oldVal).trim()) {
                val = String(oldVal).trim();
              }
            }
          }
          return val;
        });
      });

      var startRow = isAppend ? (sheet.getLastRow() + 1) : 2;
      var rangeToSet = sheet.getRange(startRow, 1, rowsToAppend.length, headers.length);
      var formatsSync = [];
      for (var fsR = 0; fsR < rowsToAppend.length; fsR++) {
        var rowF = [];
        for (var fsC = 0; fsC < headers.length; fsC++) {
          rowF.push('@');
        }
        formatsSync.push(rowF);
      }
      rangeToSet.setNumberFormats(formatsSync);
      rangeToSet.setValues(rowsToAppend);

      // HANYA bersihkan baris sisa di bawah jika data lama lebih panjang daripada data baru
      if (!isAppend && lastRow > (startRow + rowsToAppend.length - 1)) {
        sheet.getRange(startRow + rowsToAppend.length, 1, lastRow - (startRow + rowsToAppend.length - 1), headers.length).clearContent();
      }

      return ContentService.createTextOutput(JSON.stringify({ 
        status: 'success', 
        success: true, 
        message: 'Sheet ' + sheetName + ' berhasil disinkronkan aman (' + dataJson.length + ' baris)' 
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'MASS_SYNC_ALL') {
      var allDataObj = JSON.parse(params.allDataJson || '{}');
      var ss = getSpreadsheet(targetSsId);
      var totalSynced = 0;

      Object.keys(allDataObj).forEach(function(sName) {
        var rows = allDataObj[sName];
        if (!Array.isArray(rows) || rows.length === 0) return; // Strict data loss prevention: do not clear sheets if array is empty!
        var sheet = getSheetCaseInsensitive_(ss, sName);
        if (!sheet) {
          var resolvedMassName = String(sName || '').trim().toUpperCase() === 'PENILAIAN_NON_DAPODIK' ? 'Penilaian_Non_Dapodik' : sName;
          sheet = ss.insertSheet(resolvedMassName);
        }

        var lastRow = sheet.getLastRow();
        var lastCol = sheet.getLastColumn();
        var existingRowsMass = (lastRow > 1 && lastCol > 0) ? sheet.getRange(1, 1, lastRow, lastCol).getValues() : [];
        var existingHeadersMass = existingRowsMass.length > 0 ? existingRowsMass[0] : [];

        // Proteksi Anti-Hapus: lewati sheet jika data yang dikirim berkurang drastis
        var upperMassName = String(sName || '').toUpperCase().trim();
        var isProtectedMassSheet = ['KELAS', 'JENJANG', 'TAHUN_AJARAN', 'TAHUNAJARAN', 'SEMESTER', 'BIAYA', 'SISWA', 'GURU', 'MAPEL', 'JURUSAN', 'USERS'].indexOf(upperMassName) !== -1;
        var massDropBlocked = isProtectedMassSheet
          ? (lastRow >= 4 && rows.length <= (lastRow - 1) * 0.5)
          : (lastRow > 15 && rows.length < (lastRow - 1) * 0.2);
        if (massDropBlocked && !params.forceTruncate) {
          return;
        }

        var protectedMassMasterCols = ['BIAYA', 'SISWA', 'GURU', 'KELAS', 'JENJANG', 'MAPEL', 'JURUSAN', 'TAHUN_AJARAN', 'TAHUNAJARAN', 'SEMESTER', 'TAGIHAN', 'PEMBAYARAN', 'TABUNGAN', 'KAS', 'USERS', 'HASIL_UJIAN', 'NILAI', 'LOG_UJIAN', 'JAWABAN', 'DRAFT_JAWABAN'];
        var headers = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
        if (!headers || headers.length === 0 || !headers[0]) {
          if (upperMassName === 'HASIL_UJIAN') {
            headers = ['HasilUjianID', 'UjianID', 'NamaUjian', 'SiswaID', 'NISN', 'NamaSiswa', 'Kelas', 'Benar', 'Salah', 'TotalSoal', 'Nilai', 'Ranking', 'StatusTuntas', 'WaktuSelesai', 'CreatedAt', 'NilaiMentah', 'Pelanggaran', 'Durasi', 'IdJadwal', 'JawabanDetailJSON', 'Kosong', 'Predikat', 'Penalti'];
          } else {
            headers = Object.keys(rows[0]);
          }
          sheet.appendRow(headers);
          sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
          sheet.setFrozenRows(1);
        } else if (String(sName || '').toUpperCase() === 'SISWA') {
          headers = ensureSiswaAnnualYearHeaders_(sheet, rows);
        } else if (rows.length > 0 && typeof rows[0] === 'object' && protectedMassMasterCols.indexOf(upperMassName) === -1) {
          var existingHeadersUpper = headers.map(function(h) { return String(h || '').toUpperCase().trim(); });
          var missingKeys = Object.keys(rows[0]).filter(function(k) {
            return existingHeadersUpper.indexOf(String(k).toUpperCase().trim()) === -1;
          });
          if (missingKeys.length > 0) {
            var startCol = sheet.getLastColumn() + 1;
            sheet.getRange(1, startCol, 1, missingKeys.length).setValues([missingKeys]);
            sheet.getRange(1, startCol, 1, missingKeys.length)
              .setFontWeight('bold')
              .setBackground('#1e293b')
              .setFontColor('#ffffff');
            headers = headers.concat(missingKeys);
          }
        }

        var rowMatrix = rows.map(function(r, rIdx) {
          return headers.map(function(h) {
            var val = resolveRowValue(r, h);
            // Link Preservation Protection
            var cleanH = String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            var isLinkCol = cleanH === 'fileurl' || cleanH === 'link' || cleanH === 'pdfurl' || cleanH === 'url' || cleanH === 'driveurl' || cleanH === 'tautan' || cleanH === 'linkmodul' || cleanH === 'linkfile' || cleanH === 'linkberkas';
            if (!val && isLinkCol && existingRowsMass.length > (rIdx + 1)) {
              var origColIdx = -1;
              for (var ec = 0; ec < existingHeadersMass.length; ec++) {
                if (String(existingHeadersMass[ec] || '').toLowerCase().replace(/[^a-z0-9]/g, '') === cleanH) {
                  origColIdx = ec;
                  break;
                }
              }
              if (origColIdx !== -1) {
                var oldVal = existingRowsMass[rIdx + 1][origColIdx];
                if (oldVal && String(oldVal).trim()) {
                  val = String(oldVal).trim();
                }
              }
            }
            return val;
          });
        });

        // Set number format '@' (Plain Text) to prevent leading zeros from being stripped by Google Sheets
        var targetRange = sheet.getRange(2, 1, rowMatrix.length, headers.length);
        var formats = [];
        for (var fRow = 0; fRow < rowMatrix.length; fRow++) {
          var rowFormats = [];
          for (var fCol = 0; fCol < headers.length; fCol++) {
            var headName = String(headers[fCol] || '').toUpperCase();
            if (headName.indexOf('NISN') !== -1 || headName.indexOf('NIS') !== -1 || headName.indexOf('NIK') !== -1 || headName.indexOf('NIP') !== -1 || headName.indexOf('NO') !== -1 || headName.indexOf('ID') !== -1 || headName.indexOf('TEL') !== -1 || headName.indexOf('HP') !== -1) {
              rowFormats.push('@');
            } else {
              rowFormats.push('@');
            }
          }
          formats.push(rowFormats);
        }
        targetRange.setNumberFormats(formats);
        targetRange.setValues(rowMatrix);

        // HANYA bersihkan baris berlebih di bawahnya
        if (lastRow > (1 + rowMatrix.length)) {
          sheet.getRange(2 + rowMatrix.length, 1, lastRow - (1 + rowMatrix.length), headers.length).clearContent();
        }

        totalSynced++;
      });

      return ContentService.createTextOutput(JSON.stringify({ status: 'success', message: totalSynced + ' Sheet Master Database berhasil disinkronkan massal aman!' }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'syncTable' || action === 'syncData' || action === 'SYNC_DATA' || action === 'SYNC_TABLE' || action === 'SAVE_SETTING') {
      var sTableName = params.table || params.sheetName || 'SETTING';
      var sRecords = params.data || params.records || [];
      if (typeof sRecords === 'string') {
        try { sRecords = JSON.parse(sRecords); } catch (e) { sRecords = []; }
      }
      var ssTable = getSpreadsheet(params.spreadsheetId || params.ssId);
      if (!ssTable) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          success: false,
          message: 'Spreadsheet tidak dapat dibuka. Pastikan ID Spreadsheet valid dan izin otorisasi telah diberikan: ' + (params.spreadsheetId || SPREADSHEET_ID)
        })).setMimeType(ContentService.MimeType.JSON);
      }
      if (!Array.isArray(sRecords) || sRecords.length === 0) {
        if (params.forceTruncate === true || params.forceTruncate === 'true' || params.forceWipeEmpty === true) {
          var sheetToTruncate = getSheetCaseInsensitive_(ssTable, sTableName);
          if (sheetToTruncate && sheetToTruncate.getLastRow() > 1) {
            sheetToTruncate.getRange(2, 1, sheetToTruncate.getLastRow() - 1, sheetToTruncate.getLastColumn()).clearContent();
          }
          return ContentService.createTextOutput(JSON.stringify({
            status: 'success',
            success: true,
            message: 'Tabel ' + sTableName + ' berhasil dikosongkan (forceTruncate aktif).'
          })).setMimeType(ContentService.MimeType.JSON);
        }
        return ContentService.createTextOutput(JSON.stringify({
          status: 'skipped',
          success: true,
          message: 'Tabel ' + sTableName + ' dipertahankan (data kiriman kosong).'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      var targetSheet = getSheetCaseInsensitive_(ssTable, sTableName);
      if (!targetSheet) {
        var resolvedTruncName = String(sTableName || '').trim().toUpperCase() === 'PENILAIAN_NON_DAPODIK' ? 'Penilaian_Non_Dapodik' : sTableName;
        targetSheet = ssTable.insertSheet(resolvedTruncName);
      }
      var sHeaders = targetSheet.getLastColumn() > 0 ? targetSheet.getRange(1, 1, 1, targetSheet.getLastColumn()).getValues()[0] : [];
      if (!sHeaders || sHeaders.length === 0 || !sHeaders[0]) {
        if (sTableName === 'SETTING') {
          sHeaders = ['Key', 'Value', 'Deskripsi', 'Kategori', 'UpdatedAt'];
        } else {
          sHeaders = Object.keys(sRecords[0]);
        }
        targetSheet.appendRow(sHeaders);
        targetSheet.getRange(1, 1, 1, sHeaders.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
        targetSheet.setFrozenRows(1);
      } else if (sRecords.length > 0 && typeof sRecords[0] === 'object') {
        if (sTableName === 'SISWA') {
          sHeaders = ensureSiswaAnnualYearHeaders_(targetSheet, sRecords);
        }
        // Otomatis tambahkan kolom header baru hanya jika sheet bukan sheet master inti terproteksi
        var protectedMasterSheets = ['BIAYA', 'SISWA', 'GURU', 'KELAS', 'JENJANG', 'MAPEL', 'JURUSAN', 'TAHUN_AJARAN', 'TAHUNAJARAN', 'SEMESTER', 'TAGIHAN', 'PEMBAYARAN', 'TABUNGAN', 'KAS', 'USERS', 'HASIL_UJIAN', 'NILAI', 'LOG_UJIAN', 'JAWABAN', 'DRAFT_JAWABAN'];
        var upperTblSync = String(sTableName || '').toUpperCase().trim();
        if (protectedMasterSheets.indexOf(upperTblSync) === -1) {
          var existingHeadersUpper = sHeaders.map(function(h) { return String(h || '').toUpperCase().trim(); });
          var missingKeys = Object.keys(sRecords[0]).filter(function(k) {
            var cleanKey = String(k).toUpperCase().trim();
            return existingHeadersUpper.indexOf(cleanKey) === -1;
          });
          if (missingKeys.length > 0) {
            var startCol = targetSheet.getLastColumn() + 1;
            targetSheet.getRange(1, startCol, 1, missingKeys.length).setValues([missingKeys]);
            targetSheet.getRange(1, startCol, 1, missingKeys.length)
              .setFontWeight('bold')
              .setBackground('#1e293b')
              .setFontColor('#ffffff');
            sHeaders = sHeaders.concat(missingKeys);
          }
        }
      }

      var lastR = targetSheet.getLastRow();

      // Proteksi Anti-Hapus Massal (juga melindungi master tabel kecil seperti KELAS / JENJANG / TAHUN_AJARAN / SEMESTER)
      var isProtectedSmallSync = protectedMasterSheets.indexOf(String(sTableName || '').toUpperCase().trim()) !== -1;
      var tableDropBlocked = isProtectedSmallSync
        ? (lastR >= 4 && sRecords.length <= (lastR - 1) * 0.5)
        : (lastR > 15 && sRecords.length < (lastR - 1) * 0.2);
      if (tableDropBlocked && !params.forceTruncate) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'skipped',
          success: false,
          message: 'Proteksi Anti-Hapus Aktif: Data baru (' + sRecords.length + ') jauh lebih sedikit dibanding data lama di sheet ' + sTableName + ' (' + (lastR - 1) + ' baris). Operasi dibatalkan demi keamanan.'
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var rowsData = sRecords.map(function(item) {
        return sHeaders.map(function(h) {
          return resolveRowValue(item, h);
        });
      });
      var targetRangeTable = targetSheet.getRange(2, 1, rowsData.length, sHeaders.length);
      var tableFormats = [];
      for (var tfr = 0; tfr < rowsData.length; tfr++) {
        var tfRow = [];
        for (var tfc = 0; tfc < sHeaders.length; tfc++) {
          var cleanHCol = String(sHeaders[tfc] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          if (cleanHCol === 'nominal' || cleanHCol === 'jumlah' || cleanHCol === 'total' || cleanHCol === 'tarif' || cleanHCol === 'debit' || cleanHCol === 'kredit' || cleanHCol === 'masuk' || cleanHCol === 'keluar' || cleanHCol === 'totaltagihan' || cleanHCol === 'totalbayar' || cleanHCol === 'sisatagihan' || cleanHCol === 'saldosebelumnya' || cleanHCol === 'saldoakhir' || cleanHCol === 'diskon' || cleanHCol === 'denda' || cleanHCol === 'paidamount') {
            tfRow.push('#,##0');
          } else {
            tfRow.push('@');
          }
        }
        tableFormats.push(tfRow);
      }
      targetRangeTable.setNumberFormats(tableFormats);
      targetRangeTable.setValues(rowsData);

      // HANYA bersihkan baris sisa di bawahnya jika data lama lebih banyak dari data baru
      if (lastR > (1 + rowsData.length)) {
        targetSheet.getRange(2 + rowsData.length, 1, lastR - (1 + rowsData.length), sHeaders.length).clearContent();
      }

      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        success: true,
        message: 'Tabel ' + sTableName + ' berhasil disimpan & disinkronkan aman (' + sRecords.length + ' baris)!'
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'setup' || action === 'setupDatabase' || action === 'setupMasterDatabase' || action === 'initialize137SheetsDatabase' || action === 'initialize88SheetsDatabase' || action === 'initialize84SheetsDatabase' || action === 'initDatabase') {
      return jsonOutput_(initialize137SheetsDatabase(targetSsId));
    }

    if (action === 'setupDriveFolders' || action === 'setupFolders') {
      return jsonOutput_(setupDriveFolders(params));
    }

    if (action === 'AUTO_POPULATE_ORTU_YATIM') {
      return jsonOutput_(autoPopulateOrangTuaAndYatimFromSiswa(targetSsId));
    }

    if (action === 'AUTO_POPULATE_KELURAHAN') {
      return jsonOutput_(autoPopulateRekapKelurahanFromSiswa(targetSsId));
    }

    if (action === 'AUTO_POPULATE_DAPODIK') {
      return jsonOutput_(autoPopulateDapodikValidasiFromSiswa(targetSsId));
    }

    if (action === 'upload' || action === 'UPLOAD' || action === 'uploadFile') {
      var b64 = String(params.base64 || params.file || '').replace(/^data:[^;]+;base64,/, '');
      var fname = params.filename || params.fileName || ('berkas_' + new Date().getTime() + '.png');
      var mtype = params.mimeType || 'image/png';
      var fId = params.folderId || '';
      var targetFolder = null;
      try {
        if (fId && String(fId).trim().length >= 20) {
          targetFolder = DriveApp.getFolderById(String(fId).trim());
        }
      } catch(e) {}
      if (!targetFolder) {
        var fName = params.folderName || '09_CBT_BANK_SOAL_DAN_ASESMEN';
        var fItr = DriveApp.getFoldersByName(fName);
        if (fItr.hasNext()) {
          targetFolder = fItr.next();
        } else {
          targetFolder = DriveApp.createFolder(fName);
          try { targetFolder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch(e) {}
        }
      }
      var decodedBytes = Utilities.base64Decode(b64);
      var blobObj = Utilities.newBlob(decodedBytes, mtype, fname);
      var createdFile = targetFolder.createFile(blobObj);
      try {
        createdFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch(e) {}
      var fIdCreated = createdFile.getId();
      var directUc = 'https://drive.google.com/uc?export=view&id=' + fIdCreated;
      var directLh3 = 'https://lh3.googleusercontent.com/d/' + fIdCreated;
      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        success: true,
        url: directUc,
        directUrl: directLh3,
        viewUrl: directUc,
        fileId: fIdCreated,
        folderId: targetFolder.getId(),
        folderUrl: targetFolder.getUrl()
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'LIST_DRIVE_FILES' || action === 'SCAN_DRIVE_FOLDER' || action === 'listDriveFiles' || action === 'scanDriveFolder' || action === 'getDriveFiles' || action === 'LIST_FILES' || action === 'GET_DRIVE_FILES' || action === 'SCAN_FOLDER') {
      var scanFolderIdPost = params.folderId || '1xaf825icvAaXO7T1YtxjbWQQw-sud_t0';
      var scanFolderNamePost = params.folderName || '11_MATERI_DAN_MODUL_DIGITAL';
      var sFolderPost = null;
      try {
        if (scanFolderIdPost && String(scanFolderIdPost).trim().length >= 20) {
          sFolderPost = DriveApp.getFolderById(String(scanFolderIdPost).trim());
        }
      } catch(e) {}
      if (!sFolderPost) {
        try {
          var sItrPost = DriveApp.getFoldersByName(scanFolderNamePost);
          if (sItrPost.hasNext()) sFolderPost = sItrPost.next();
        } catch(e) {}
      }
      if (!sFolderPost) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          success: false,
          message: 'Folder Google Drive tidak ditemukan.'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      var fListPost = [];

      function collectFilesRecursivelyPost(folder, currentPath, depth) {
        if (!folder || depth > 3 || fListPost.length >= 150) return;
        try {
          var curFolderName = folder.getName();
          var files = folder.getFiles();
          while (files.hasNext()) {
            if (fListPost.length >= 150) return;
            var f = files.next();
            var fid = f.getId();
            var fname = f.getName();
            var fMime = 'application/pdf';
            try { fMime = f.getMimeType(); } catch(e) {}
            var fSize = 0;
            try { fSize = f.getSize(); } catch(e) {}
            fListPost.push({
              id: fid,
              name: fname,
              path: currentPath ? currentPath + ' / ' + fname : fname,
              folderName: curFolderName,
              mimeType: fMime,
              size: fSize,
              url: 'https://drive.google.com/file/d/' + fid + '/view?usp=sharing',
              directUrl: 'https://drive.google.com/uc?export=download&id=' + fid,
              updated: ''
            });
          }
          var subFolders = folder.getFolders();
          while (subFolders.hasNext()) {
            if (fListPost.length >= 150) return;
            var sub = subFolders.next();
            var subPath = currentPath ? currentPath + ' / ' + sub.getName() : sub.getName();
            collectFilesRecursivelyPost(sub, subPath, depth + 1);
          }
        } catch(errF) {}
      }

      collectFilesRecursivelyPost(sFolderPost, '', 0);

      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        success: true,
        folderId: sFolderPost.getId(),
        folderName: sFolderPost.getName(),
        folderUrl: sFolderPost.getUrl(),
        count: fListPost.length,
        files: fListPost
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'RENAME_DRIVE_FILE' || action === 'renameDriveFile' || action === 'RENAME_FILE' || action === 'renameFile') {
      var fileIdRenPost = params.fileId || params.id;
      var newNameRenPost = params.newName || params.name || params.fileName;
      if (!fileIdRenPost && params.url) {
        var matchIdPost = String(params.url).match(/[-w]{25,}/);
        if (matchIdPost) fileIdRenPost = matchIdPost[0];
      }
      if (!fileIdRenPost || !newNameRenPost) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          success: false,
          message: 'ID Berkas (fileId) dan Nama Baru (newName) wajib diisi untuk mengubah nama di Google Drive.'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      try {
        var targetFileRenPost = DriveApp.getFileById(String(fileIdRenPost).trim());
        var oldNameRenPost = targetFileRenPost.getName();
        targetFileRenPost.setName(String(newNameRenPost).trim());
        return ContentService.createTextOutput(JSON.stringify({
          status: 'success',
          success: true,
          fileId: fileIdRenPost,
          oldName: oldNameRenPost,
          newName: String(newNameRenPost).trim(),
          url: targetFileRenPost.getUrl(),
          message: 'Nama berkas fisik di Google Drive berhasil diubah dari "' + oldNameRenPost + '" menjadi "' + newNameRenPost + '".'
        })).setMimeType(ContentService.MimeType.JSON);
      } catch(errRenPost) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          success: false,
          message: 'Gagal mengubah nama berkas di Google Drive: ' + errRenPost.toString()
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }

    if (action === 'GET_DRIVE_FILE_INFO' || action === 'getDriveFileInfo' || action === 'GET_FILE_INFO' || action === 'getFileInfo') {
      var fileIdInfoPost = params.fileId || params.id;
      if (!fileIdInfoPost && params.url) {
        var matchInfoPost = String(params.url).match(/[-w]{25,}/);
        if (matchInfoPost) fileIdInfoPost = matchInfoPost[0];
      }
      if (!fileIdInfoPost) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          success: false,
          message: 'fileId atau url tidak valid.'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      try {
        var fileInfoObjPost = DriveApp.getFileById(String(fileIdInfoPost).trim());
        return ContentService.createTextOutput(JSON.stringify({
          status: 'success',
          success: true,
          fileId: fileInfoObjPost.getId(),
          id: fileInfoObjPost.getId(),
          name: fileInfoObjPost.getName(),
          fileName: fileInfoObjPost.getName(),
          mimeType: fileInfoObjPost.getMimeType(),
          size: fileInfoObjPost.getSize(),
          url: fileInfoObjPost.getUrl()
        })).setMimeType(ContentService.MimeType.JSON);
      } catch(errInfoPost) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          success: false,
          message: 'Gagal mengambil info berkas Google Drive: ' + errInfoPost.toString()
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }

    if (action === 'GET_DRIVE_FILE_CONTENT' || action === 'getDriveFileContent' || action === 'GET_FILE_CONTENT' || action === 'getFileContent') {
      var fileIdContentPost = params.fileId || params.id;
      if (!fileIdContentPost && params.url) {
        var urlStrPost = String(params.url);
        var matchPathPost = urlStrPost.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || urlStrPost.match(/[?&]id=([a-zA-Z0-9_-]{20,})/) || urlStrPost.match(/([a-zA-Z0-9_-]{25,})/);
        if (matchPathPost) fileIdContentPost = matchPathPost[1];
      }
      if (!fileIdContentPost) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          success: false,
          code: 'MATERI_TIDAK_DAPAT_DIAKSES',
          message: 'fileId atau url Drive tidak valid.'
        })).setMimeType(ContentService.MimeType.JSON);
      }
      try {
        var fileObjPost = DriveApp.getFileById(String(fileIdContentPost).trim());
        var mimePost = fileObjPost.getMimeType();
        var blobPost = null;
        if (mimePost === 'application/vnd.google-apps.document' || mimePost === 'application/vnd.google-apps.presentation' || mimePost === 'application/vnd.google-apps.spreadsheet') {
          blobPost = fileObjPost.getAs('application/pdf');
          mimePost = 'application/pdf';
        } else {
          blobPost = fileObjPost.getBlob();
        }
        var bytesPost = blobPost.getBytes();
        if (bytesPost.length > 18 * 1024 * 1024) {
          return ContentService.createTextOutput(JSON.stringify({
            status: 'error',
            success: false,
            code: 'FILE_TOO_LARGE',
            message: 'Ukuran file materi melebihi batas 18MB untuk pembacaan otomatis.'
          })).setMimeType(ContentService.MimeType.JSON);
        }
        return ContentService.createTextOutput(JSON.stringify({
          status: 'success',
          success: true,
          fileId: fileObjPost.getId(),
          fileName: fileObjPost.getName(),
          mimeType: mimePost,
          size: bytesPost.length,
          base64: Utilities.base64Encode(bytesPost)
        })).setMimeType(ContentService.MimeType.JSON);
      } catch (errContentPost) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          success: false,
          code: 'MATERI_TIDAK_DAPAT_DIAKSES',
          message: 'Gagal membaca isi berkas Google Drive: ' + errContentPost.toString()
        })).setMimeType(ContentService.MimeType.JSON);
      }
    }

    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: 'Aksi tidak dikenal' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch(eRel) {}
    }
  }
}

/**
 * Otomatisasi Ekstraksi & Sinkronisasi Sheet ORANG_TUA dan YATIM_PIATU dari Data SISWA
 */
function autoPopulateOrangTuaAndYatimFromSiswa(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    var sheetSiswa = ss.getSheetByName('SISWA');
    if (!sheetSiswa) {
      return { status: 'error', message: 'Sheet SISWA belum tersedia' };
    }

    var sDataRange = sheetSiswa.getDataRange();
    var siswaValues = sDataRange.getValues();
    var siswaDisplayValues = sDataRange.getDisplayValues();
    if (siswaValues.length <= 1) {
      return { status: 'error', message: 'Sheet SISWA masih kosong' };
    }

    var sHeaders = siswaValues[0];
    var colMap = {};
    sHeaders.forEach(function(h, idx) {
      colMap[String(h).toLowerCase().trim()] = idx;
    });

    function formatDateClean(val, displayVal) {
      if (displayVal && typeof displayVal === 'string' && displayVal.trim() !== '') {
        var dStr = displayVal.trim();
        if (!dStr.includes('GMT') && !dStr.includes('00:00:00')) {
          return dStr;
        }
      }
      if (val instanceof Date && !isNaN(val.getTime())) {
        var y = val.getFullYear();
        if (y === 1970 && val.getMonth() === 0 && val.getDate() === 1) return '-';
        var m = String(val.getMonth() + 1).padStart(2, '0');
        var d = String(val.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + d;
      }
      if (typeof val === 'string' && (val.includes('GMT') || val.includes('Western Indonesia Time'))) {
        var parsed = new Date(val);
        if (!isNaN(parsed.getTime())) {
          var py = parsed.getFullYear();
          if (py === 1970 && parsed.getMonth() === 0 && parsed.getDate() === 1) return '-';
          var pm = String(parsed.getMonth() + 1).padStart(2, '0');
          var pd = String(parsed.getDate()).padStart(2, '0');
          return py + '-' + pm + '-' + pd;
        }
      }
      return val !== undefined && val !== null ? String(val).trim() : '';
    }

    function getVal(row, rowIdx, possibleKeys) {
      for (var i = 0; i < possibleKeys.length; i++) {
        var k = possibleKeys[i].toLowerCase();
        if (colMap.hasOwnProperty(k)) {
          var colIdx = colMap[k];
          var rawVal = row[colIdx];
          var dispVal = (siswaDisplayValues && siswaDisplayValues[rowIdx]) ? siswaDisplayValues[rowIdx][colIdx] : '';

          if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
            if (k.includes('tgl') || k.includes('tanggal') || k.includes('lahir') || k.includes('date')) {
              var formattedDate = formatDateClean(rawVal, dispVal);
              if (formattedDate) return formattedDate;
            }
            if (dispVal && typeof dispVal === 'string' && dispVal.trim() !== '') {
              return dispVal.trim();
            }
            return String(rawVal).trim();
          }
        }
      }
      return '';
    }

    var ortuRows = [];
    var yatimRows = [];
    var ortuCounter = 1;
    var yatimCounter = 1;

    for (var r = 1; r < siswaValues.length; r++) {
      var row = siswaValues[r];
      var siswaId = getVal(row, r, ['siswai', 'id', 'nopdkt', 'nisn', 'nis', 'no']);
      var namaSiswa = getVal(row, r, ['namalengkap', 'namasiswa', 'nama']);
      if (!namaSiswa && !siswaId) continue;

      var kelas = getVal(row, r, ['kelas', 'rombel', 'tingkat']);
      var nisn = getVal(row, r, ['nisn', 'nis']);
      var jalan = getVal(row, r, ['alamat', 'alamatdomisili', 'tempattinggal', 'jalan', 'dusun']);
      var rtVal = getVal(row, r, ['rt']);
      var rwVal = getVal(row, r, ['rw']);
      var kelVal = getVal(row, r, ['kelurahan', 'desa', 'kel']);
      var kecVal = getVal(row, r, ['kecamatan', 'kec']);
      var kotaVal = getVal(row, r, ['kota', 'kabupaten', 'kotakab']);
      var posVal = getVal(row, r, ['kodepos']);

      var addrParts = [];
      if (jalan && jalan !== '-') addrParts.push(jalan);
      var cleanRtVal = rtVal && rtVal !== '-' ? String(rtVal).replace(/^RT[s.:]*/i, '').trim() : '';
      var cleanRwVal = rwVal && rwVal !== '-' ? String(rwVal).replace(/^RW[s.:]*/i, '').trim() : '';
      if (cleanRtVal && cleanRwVal) addrParts.push('RT ' + cleanRtVal + '/RW ' + cleanRwVal);
      else if (cleanRtVal) addrParts.push('RT ' + cleanRtVal);
      else if (cleanRwVal) addrParts.push('RW ' + cleanRwVal);

      if (kelVal && kelVal !== '-') {
        addrParts.push(kelVal.toLowerCase().indexOf('kel') === 0 || kelVal.toLowerCase().indexOf('desa') === 0 ? kelVal : ('Kel. ' + kelVal));
      }
      if (kecVal && kecVal !== '-') {
        addrParts.push(kecVal.toLowerCase().indexOf('kec') === 0 ? kecVal : ('Kec. ' + kecVal));
      }
      if (kotaVal && kotaVal !== '-') addrParts.push(kotaVal);
      if (posVal && posVal !== '-') addrParts.push(posVal);

      var alamat = addrParts.length > 0 ? addrParts.join(', ') : (jalan || '-');

      var namaAyah = getVal(row, r, ['namaayah', 'ayah', 'fathername']);
      var statusAyah = getVal(row, r, ['statusayah', 'kondisiayah']) || 'Masih Hidup';
      var nikAyah = getVal(row, r, ['nikayah', 'nik_ayah']);
      var tempatLahirAyah = getVal(row, r, ['tempatlahirayah', 'tmplahirayah']);
      var tglLahirAyah = getVal(row, r, ['tanggallahirayah', 'tgllahirayah']);
      var pendidikanAyah = getVal(row, r, ['pendidikanayah', 'pendidikanterakhirayah']);
      var jobAyah = getVal(row, r, ['pekerjaanayah', 'jobayah', 'fatherjob']);
      var penghasilanAyah = getVal(row, r, ['penghasilanayah', 'gajiayah', 'incomereportayah']);
      var phoneAyah = getVal(row, r, ['nohpayah', 'tlpayah', 'no_hp_ayah', 'nohp', 'telepon', 'phone']);

      var namaIbu = getVal(row, r, ['namaibu', 'ibu', 'NamaIbu']);
      var statusIbu = getVal(row, r, ['statusibu', 'kondisiibu']) || 'Masih Hidup';
      var nikIbu = getVal(row, r, ['nikibu', 'nik_ibu']);
      var tempatLahirIbu = getVal(row, r, ['tempatlahiribu', 'tmplahiribu']);
      var tglLahirIbu = getVal(row, r, ['tanggallahiribu', 'tgllahiribu']);
      var pendidikanIbu = getVal(row, r, ['pendidikanibu', 'pendidikanterakhiribu']);
      var jobIbu = getVal(row, r, ['pekerjaanibu', 'jobibu', 'motherjob']);
      var penghasilanIbu = getVal(row, r, ['penghasilanibu', 'gajiibu']);
      var phoneIbu = getVal(row, r, ['nohpibu', 'tlpibu', 'no_hp_ibu', 'nohp', 'telepon', 'phone']);

      var namaWali = getVal(row, r, ['namawali', 'wali', 'parentname']);
      var hubWali = getVal(row, r, ['hubunganwali', 'statuswali']) || 'Wali Murid';
      var nikWali = getVal(row, r, ['nikwali', 'nik_wali']);
      var tempatLahirWali = getVal(row, r, ['tempatlahirwali', 'tmplahirwali']);
      var tglLahirWali = getVal(row, r, ['tanggallahirwali', 'tgllahirwali']);
      var pendidikanWali = getVal(row, r, ['pendidikanwali', 'pendidikanterakhirwali']);
      var jobWali = getVal(row, r, ['pekerjaanwali', 'jobwali']);
      var penghasilanWali = getVal(row, r, ['penghasilanwali', 'gajiwali']);
      var phoneWali = getVal(row, r, ['nohpwali', 'tlpwali', 'parentphone', 'nohp', 'telepon']);
      var statusWali = getVal(row, r, ['statuswali', 'kondisiwali']) || 'Masih Hidup';

      var rawYatim = getVal(row, r, ['statusyatim', 'yatim', 'piatu', 'kondisiortu']).toLowerCase();
      var kpsPip = getVal(row, r, ['penerimakps', 'penerimapip', 'kip', 'kps', 'pip', 'kps_pip']);
      var nowIso = new Date().toISOString();
      var cleanNisn = nisn ? (String(nisn).startsWith("'") ? String(nisn) : "'" + String(nisn)) : '-';
      var cleanSiswaId = siswaId ? (String(siswaId).startsWith("'") ? String(siswaId) : "'" + String(siswaId)) : ('SISWA-' + r);

      // 1. Ekstraksi Baris ORANG_TUA (17 Kolom)
      // Headers: ["OrtuID", "SiswaID", "NamaSiswa", "NISN", "Hubungan", "Nama", "NIK", "TempatLahir", "TanggalLahir", "Pendidikan", "Pekerjaan", "Penghasilan", "NoHP", "Alamat", "StatusHidup", "CreatedAt", "UpdatedAt"]
      if (namaAyah) {
        ortuRows.push([
          'ORTU-' + String(ortuCounter++).padStart(4, '0'),
          cleanSiswaId,
          namaSiswa || '-',
          cleanNisn,
          'Ayah Kandung',
          namaAyah,
          nikAyah ? (String(nikAyah).startsWith("'") ? String(nikAyah) : "'" + String(nikAyah)) : '-',
          tempatLahirAyah || '-',
          tglLahirAyah || '-',
          pendidikanAyah || '-',
          jobAyah || '-',
          penghasilanAyah || '-',
          phoneAyah ? (String(phoneAyah).startsWith("'") ? String(phoneAyah) : "'" + String(phoneAyah)) : '-',
          alamat || '-',
          statusAyah || 'Masih Hidup',
          nowIso,
          nowIso
        ]);
      }
      if (namaIbu) {
        ortuRows.push([
          'ORTU-' + String(ortuCounter++).padStart(4, '0'),
          cleanSiswaId,
          namaSiswa || '-',
          cleanNisn,
          'Ibu Kandung',
          namaIbu,
          nikIbu ? (String(nikIbu).startsWith("'") ? String(nikIbu) : "'" + String(nikIbu)) : '-',
          tempatLahirIbu || '-',
          tglLahirIbu || '-',
          pendidikanIbu || '-',
          jobIbu || '-',
          penghasilanIbu || '-',
          phoneIbu ? (String(phoneIbu).startsWith("'") ? String(phoneIbu) : "'" + String(phoneIbu)) : '-',
          alamat || '-',
          statusIbu || 'Masih Hidup',
          nowIso,
          nowIso
        ]);
      }
      if (namaWali && namaWali !== namaAyah && namaWali !== namaIbu) {
        ortuRows.push([
          'ORTU-' + String(ortuCounter++).padStart(4, '0'),
          cleanSiswaId,
          namaSiswa || '-',
          cleanNisn,
          hubWali || 'Wali Murid',
          namaWali,
          nikWali ? (String(nikWali).startsWith("'") ? String(nikWali) : "'" + String(nikWali)) : '-',
          tempatLahirWali || '-',
          tglLahirWali || '-',
          pendidikanWali || '-',
          jobWali || '-',
          penghasilanWali || '-',
          phoneWali ? (String(phoneWali).startsWith("'") ? String(phoneWali) : "'" + String(phoneWali)) : '-',
          alamat || '-',
          statusWali || 'Masih Hidup',
          nowIso,
          nowIso
        ]);
      }
      if (!namaAyah && !namaIbu && !namaWali) {
        var pName = getVal(row, r, ['parentname', 'orangtua', 'namaortu']) || 'Orang Tua Siswa';
        ortuRows.push([
          'ORTU-' + String(ortuCounter++).padStart(4, '0'),
          cleanSiswaId,
          namaSiswa || '-',
          cleanNisn,
          'Orang Tua / Wali',
          pName,
          '-',
          '-',
          '-',
          '-',
          '-',
          '-',
          (phoneAyah || phoneIbu || phoneWali) ? "'" + (phoneAyah || phoneIbu || phoneWali) : '-',
          alamat || '-',
          'Masih Hidup',
          nowIso,
          nowIso
        ]);
      }

      // 2. Ekstraksi Data YATIM_PIATU (HANYA UNTUK SISWA AKTIF - SISWA TIDAK AKTIF DILARANG DIHITUNG)
      var rawStatusSiswa = getVal(row, r, ['status', 'statussiswa', 'status_siswa', 'statusaktif']) || 'Aktif';
      var cleanStatusSiswa = String(rawStatusSiswa).toLowerCase().trim();
      var isSiswaInactive = cleanStatusSiswa.indexOf('tidak') !== -1 || 
                           cleanStatusSiswa.indexOf('non') !== -1 || 
                           cleanStatusSiswa.indexOf('pindah') !== -1 || 
                           cleanStatusSiswa.indexOf('mutasi') !== -1 || 
                           cleanStatusSiswa.indexOf('lulus') !== -1 || 
                           cleanStatusSiswa.indexOf('alumni') !== -1 || 
                           cleanStatusSiswa.indexOf('keluar') !== -1 || 
                           cleanStatusSiswa.indexOf('do') !== -1 ||
                           cleanStatusSiswa.indexOf('drop') !== -1;

      if (!isSiswaInactive) {
        var isAyahDead = statusAyah.toLowerCase().indexOf('meninggal') !== -1 || statusAyah.toLowerCase().indexOf('almarhum') !== -1 || statusAyah.toLowerCase().indexOf('wafat') !== -1;
        var isIbuDead = statusIbu.toLowerCase().indexOf('meninggal') !== -1 || statusIbu.toLowerCase().indexOf('almarhumah') !== -1 || statusIbu.toLowerCase().indexOf('wafat') !== -1;
        
        var calculatedYatim = 'Lengkap';
        if (rawYatim.indexOf('yatim piatu') !== -1 || (isAyahDead && isIbuDead)) {
          calculatedYatim = 'Yatim Piatu';
        } else if (rawYatim.indexOf('yatim') !== -1 || isAyahDead) {
          calculatedYatim = 'Yatim';
        } else if (rawYatim.indexOf('piatu') !== -1 || isIbuDead) {
          calculatedYatim = 'Piatu';
        }

        var rawKjp = getVal(row, r, ['penerimakjp', 'kjp', 'kjpplus', 'penerimakjpplus']) || 'Tidak';
        var isKjp = String(rawKjp).toLowerCase().indexOf('ya') !== -1 || String(rawKjp).toLowerCase().indexOf('kjp') !== -1 || String(rawKjp).toLowerCase() === 'true';
        var noKjp = getVal(row, r, ['nomorkjp', 'nokjp']) || '-';
        var bankKjpVal = getVal(row, r, ['bankkjp']) || '-';
        var noRekKjpVal = getVal(row, r, ['norekeningkjp', 'rekeningkjp']) || '-';
        var rawPip = getVal(row, r, ['penerimapip', 'pip', 'statuspip', 'penerimapip_kip']) || 'Tidak';
        var isPip = String(rawPip).toLowerCase().indexOf('ya') !== -1 || String(rawPip).toLowerCase().indexOf('pip') !== -1 || String(rawPip).toLowerCase() === 'true';
        var noPip = getVal(row, r, ['nomorpip', 'nopip']) || '-';
        var santunanVal = getVal(row, r, ['penerimasantunan', 'santunan']) || 'Tidak';
        var sktmDoc = getVal(row, r, ['sktmurl', 'sktm', 'linksktm']) || '-';

        yatimRows.push([
          'YTM-' + String(yatimCounter++).padStart(4, '0'),
          siswaId ? (String(siswaId).startsWith("'") ? String(siswaId) : "'" + String(siswaId)) : ('SISWA-' + r),
          nisn ? (String(nisn).startsWith("'") ? String(nisn) : "'" + String(nisn)) : '-',
          namaSiswa,
          kelas || '-',
          calculatedYatim,
          namaAyah || '-',
          statusAyah || (isAyahDead ? 'Meninggal' : 'Masih Hidup'),
          namaIbu || '-',
          statusIbu || (isIbuDead ? 'Meninggal' : 'Masih Hidup'),
          namaWali || (calculatedYatim === 'Yatim' ? (namaIbu || '-') : calculatedYatim === 'Piatu' ? (namaAyah || '-') : (namaAyah || namaIbu || '-')),
          (phoneWali || phoneIbu || phoneAyah) ? "'" + (phoneWali || phoneIbu || phoneAyah) : '-',
          alamat || '-',
          kpsPip || (calculatedYatim !== 'Lengkap' ? 'Ya (Prioritas)' : 'Tidak'),
          isPip ? 'Ya' : 'Tidak',
          noPip,
          isKjp ? 'Ya' : 'Tidak',
          noKjp,
          bankKjpVal,
          noRekKjpVal,
          santunanVal,
          sktmDoc,
          calculatedYatim !== 'Lengkap' ? ('Prioritas Bantuan Sosial - ' + calculatedYatim + (isKjp ? ' [KJP PLUS]' : '') + (isPip ? ' [PIP]' : '')) : (isKjp && isPip ? 'Penerima KJP PLUS & PIP' : isKjp ? 'Penerima KJP PLUS' : isPip ? 'Penerima PIP' : 'Reguler'),
          new Date().toISOString(),
          new Date().toISOString()
        ]);
      }
    }

    // Tulis ke Sheet ORANG_TUA
    var sheetOrtu = ss.getSheetByName('ORANG_TUA');
    if (!sheetOrtu) sheetOrtu = ss.insertSheet('ORANG_TUA');
    var ortuHeaders = ['OrtuID', 'SiswaID', 'NamaSiswa', 'NISN', 'Hubungan', 'Nama', 'NIK', 'TempatLahir', 'TanggalLahir', 'Pendidikan', 'Pekerjaan', 'Penghasilan', 'NoHP', 'Alamat', 'StatusHidup', 'CreatedAt', 'UpdatedAt'];
    sheetOrtu.clear();
    sheetOrtu.appendRow(ortuHeaders);
    sheetOrtu.getRange(1, 1, 1, ortuHeaders.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    if (ortuRows.length > 0) {
      var ortuRange = sheetOrtu.getRange(2, 1, ortuRows.length, ortuHeaders.length);
      ortuRange.setNumberFormat("@");
      ortuRange.setValues(ortuRows);
    }
    sheetOrtu.setFrozenRows(1);

    // Tulis ke Sheet YATIM_PIATU
    var sheetYatim = ss.getSheetByName('YATIM_PIATU');
    if (!sheetYatim) sheetYatim = ss.insertSheet('YATIM_PIATU');
    var yatimHeaders = ['YatimID', 'NoPDKT', 'NISN', 'NamaSiswa', 'Kelas', 'StatusYatim', 'NamaAyah', 'StatusAyah', 'NamaIbu', 'StatusIbu', 'NamaWali', 'NoHPWali', 'Alamat', 'PenerimaKPS_PIP', 'PenerimaPIP', 'NomorPIP', 'PenerimaKJP', 'NomorKJP', 'BankKJP', 'NoRekeningKJP', 'PenerimaSantunan', 'SKTMUrl', 'Keterangan', 'CreatedAt', 'UpdatedAt'];
    sheetYatim.clear();
    sheetYatim.appendRow(yatimHeaders);
    sheetYatim.getRange(1, 1, 1, yatimHeaders.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    if (yatimRows.length > 0) {
      var yatimRange = sheetYatim.getRange(2, 1, yatimRows.length, yatimHeaders.length);
      yatimRange.setNumberFormat("@");
      yatimRange.setValues(yatimRows);
    }
    sheetYatim.setFrozenRows(1);

    logAudit('SYSTEM', 'SYNC_ORTU_YATIM', 'Auto-populate ' + ortuRows.length + ' data Orang Tua & ' + yatimRows.length + ' data Yatim Piatu dari SISWA.');
    return {
      status: 'success',
      message: 'Berhasil sinkronisasi otomatis ' + ortuRows.length + ' record Orang Tua dan ' + yatimRows.length + ' record Yatim Piatu dari Sheet SISWA!',
      totalOrtu: ortuRows.length,
      totalYatim: yatimRows.length
    };
  } catch (err) {
    return { status: 'error', message: 'Gagal auto-populate Ortu & Yatim: ' + err.toString() };
  }
}

/**
 * Otomatis Generasi & Sinkronisasi Sheet REKAP_SISWA_KELURAHAN dari Sheet SISWA
 * Menampilkan: RekapKelurahanID, NamaSiswa, NISN, RW, RT, Kelurahan, Kecamatan, Kota, Kelas, Status, JenisKelamin, Alamat, NamaAyah, NamaIbu, NoHP, StatusYatim
 */
function autoPopulateRekapKelurahanFromSiswa(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', message: 'Spreadsheet tidak ditemukan.' };

    var sheetSiswa = ss.getSheetByName('SISWA');
    if (!sheetSiswa) return { status: 'error', message: 'Sheet SISWA tidak ditemukan.' };

    var rawData = sheetSiswa.getDataRange().getValues();
    if (rawData.length <= 1) return { status: 'error', message: 'Sheet SISWA masih kosong.' };

    var headers = rawData[0].map(function(h) {
      return String(h || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    });

    function getVal(row, possibleNames) {
      for (var i = 0; i < possibleNames.length; i++) {
        var cleanName = possibleNames[i].toLowerCase().replace(/[^a-z0-9]/g, '');
        var idx = headers.indexOf(cleanName);
        if (idx !== -1 && row[idx] !== undefined && row[idx] !== null && String(row[idx]).trim() !== '') {
          return String(row[idx]).trim();
        }
      }
      return '';
    }

    var rekapRows = [];
    var nowIso = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');

    for (var r = 1; r < rawData.length; r++) {
      var row = rawData[r];
      var namaSiswa = getVal(row, ['namalengkap', 'nama', 'name', 'namasantri']);
      if (!namaSiswa && !row[0]) continue;

      var nisn = getVal(row, ['nisn', 'nomorinduksiswanasional', 'nis', 'id']);
      var alamat = getVal(row, ['alamat', 'address', 'domisili', 'tempattinggal']);
      var kelurahan = getVal(row, ['kelurahan', 'kel', 'desa']);
      var rw = getVal(row, ['rw']);
      var rt = getVal(row, ['rt']);
      var kelas = getVal(row, ['kelassaatini', 'kelas', 'class', 'rombel']) || '1A';
      var status = getVal(row, ['status']) || 'Aktif';
      var stLow = String(status).toLowerCase().trim();

      // Rekap Siswa per Kelurahan: Hanya tampilkan siswa yang AKTIF saja
      if (
        stLow.indexOf('tidak') !== -1 ||
        stLow.indexOf('non') !== -1 ||
        stLow.indexOf('lulus') !== -1 ||
        stLow.indexOf('alumni') !== -1 ||
        stLow.indexOf('pindah') !== -1 ||
        stLow.indexOf('mutasi') !== -1 ||
        stLow.indexOf('keluar') !== -1 ||
        stLow.indexOf('drop') !== -1 ||
        stLow.indexOf('do') !== -1 ||
        stLow === 'belum' ||
        stLow === 'pending'
      ) {
        continue;
      }

      var jk = getVal(row, ['jeniskelamin', 'gender', 'jk', 'lp']) || 'L';
      var namaAyah = getVal(row, ['namaayah', 'ayah', 'fathername']);
      var namaIbu = getVal(row, ['namaibu', 'ibu', 'mothername']);
      var noHp = getVal(row, ['nomorhp', 'nohp', 'phone', 'telepon', 'tlpayah', 'tlpibu', 'tlpwali']);
      var statusYatim = getVal(row, ['statusyatim', 'yatim', 'yatimpiatu']) || 'Lengkap';

      // Mengambil kelurahan murni dari kolom Sheet
      if (!kelurahan && alamat) {
        var matchKel = alamat.match(/(?:Kelurahan|Desa|Kel.)s+([A-Za-zs]+?)(?:,|$|s+RT|s+RW)/i);
        if (matchKel && matchKel[1]) {
          kelurahan = matchKel[1].trim();
        }
      }
      if (!kelurahan) kelurahan = 'Belum Terdata';

      // Ekstraksi RW murni dari Sheet (Hanya angka murni sesuai standar Dapodik, tanpa awalan 'RW')
      if (!rw && alamat) {
        var matchRw = alamat.match(/RW[s.:]*0?([0-9]+)/i);
        if (matchRw && matchRw[1]) {
          var nRw = parseInt(matchRw[1], 10);
          rw = !isNaN(nRw) ? (nRw < 10 ? '0' + nRw : String(nRw)) : matchRw[1];
        }
      } else if (rw && rw !== '-') {
        var cleanRw = String(rw).replace(/^RW[s.:]*/i, '').trim();
        var numRw = cleanRw.replace(/[^0-9]/g, '');
        if (numRw) {
          var nRw2 = parseInt(numRw, 10);
          rw = !isNaN(nRw2) ? (nRw2 < 10 ? '0' + nRw2 : String(nRw2)) : numRw;
        } else {
          rw = cleanRw;
        }
      }
      if (!rw) rw = '-';

      // Ekstraksi RT murni dari Sheet (Hanya angka murni sesuai standar Dapodik, tanpa awalan 'RT')
      if (!rt && alamat) {
        var matchRt = alamat.match(/RT[s.:]*0?([0-9]+)/i);
        if (matchRt && matchRt[1]) {
          var nRt = parseInt(matchRt[1], 10);
          rt = !isNaN(nRt) ? (nRt < 10 ? '0' + nRt : String(nRt)) : matchRt[1];
        }
      } else if (rt && rt !== '-') {
        var cleanRt = String(rt).replace(/^RT[s.:]*/i, '').trim();
        var numRt = cleanRt.replace(/[^0-9]/g, '');
        if (numRt) {
          var nRt2 = parseInt(numRt, 10);
          rt = !isNaN(nRt2) ? (nRt2 < 10 ? '0' + nRt2 : String(nRt2)) : numRt;
        } else {
          rt = cleanRt;
        }
      }
      if (!rt) rt = '-';

      rekapRows.push([
        'RKL-' + String(r).padStart(4, '0'),
        namaSiswa || 'Siswa ' + r,
        nisn ? (String(nisn).startsWith("'") ? String(nisn) : "'" + String(nisn)) : '-',
        rw,
        rt,
        kelurahan,
        'Tambora',
        'Jakarta Barat',
        kelas,
        status,
        jk.toUpperCase().indexOf('P') === 0 ? 'P' : 'L',
        alamat || '-',
        namaAyah || '-',
        namaIbu || '-',
        noHp ? (String(noHp).startsWith("'") ? String(noHp) : "'" + String(noHp)) : '-',
        statusYatim,
        nowIso,
        nowIso
      ]);
    }

    // Tulis ke Sheet REKAP_SISWA_KELURAHAN
    var sheetRekap = ss.getSheetByName('REKAP_SISWA_KELURAHAN');
    if (!sheetRekap) sheetRekap = ss.insertSheet('REKAP_SISWA_KELURAHAN');
    var rekapHeaders = ['RekapKelurahanID', 'NamaSiswa', 'NISN', 'RW', 'RT', 'Kelurahan', 'Kecamatan', 'Kota', 'Kelas', 'Status', 'JenisKelamin', 'Alamat', 'NamaAyah', 'NamaIbu', 'NoHP', 'StatusYatim', 'CreatedAt', 'UpdatedAt'];
    sheetRekap.clear();
    sheetRekap.appendRow(rekapHeaders);
    sheetRekap.getRange(1, 1, 1, rekapHeaders.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    if (rekapRows.length > 0) {
      var rekapRange = sheetRekap.getRange(2, 1, rekapRows.length, rekapHeaders.length);
      rekapRange.setNumberFormat("@");
      rekapRange.setValues(rekapRows);
    }
    sheetRekap.setFrozenRows(1);

    logAudit('SYSTEM', 'SYNC_REKAP_KELURAHAN', 'Auto-populate ' + rekapRows.length + ' data Rekap Siswa per Kelurahan dari SISWA.');
    return {
      status: 'success',
      message: 'Berhasil generate ' + rekapRows.length + ' baris Rekap Siswa per Kelurahan ke Sheet REKAP_SISWA_KELURAHAN!',
      total: rekapRows.length
    };
  } catch (err) {
    return { status: 'error', message: 'Gagal generate Rekap Kelurahan: ' + err.toString() };
  }
}

/**
 * Otomatisasi Ekstraksi & Audit Validasi Sheet DAPODIK_VALIDASI dari Sheet SISWA
 */
function autoPopulateDapodikValidasiFromSiswa(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { status: 'error', message: 'Spreadsheet tidak ditemukan.' };

    var sheetSiswa = ss.getSheetByName('SISWA');
    if (!sheetSiswa) return { status: 'error', message: 'Sheet SISWA tidak ditemukan.' };

    var sDataRange = sheetSiswa.getDataRange();
    var siswaValues = sDataRange.getValues();
    var siswaDisplayValues = sDataRange.getDisplayValues();
    if (siswaValues.length <= 1) return { status: 'error', message: 'Sheet SISWA masih kosong.' };

    var sHeaders = siswaValues[0];
    var colMap = {};
    sHeaders.forEach(function(h, idx) {
      colMap[String(h || '').toLowerCase().trim().replace(/[^a-z0-9]/g, '')] = idx;
    });

    function getVal(row, rowIdx, possibleKeys) {
      for (var i = 0; i < possibleKeys.length; i++) {
        var k = possibleKeys[i].toLowerCase().replace(/[^a-z0-9]/g, '');
        if (colMap.hasOwnProperty(k)) {
          var colIdx = colMap[k];
          var rawVal = row[colIdx];
          var dispVal = (siswaDisplayValues && siswaDisplayValues[rowIdx]) ? siswaDisplayValues[rowIdx][colIdx] : '';

          if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
            if (dispVal && typeof dispVal === 'string' && dispVal.trim() !== '') {
              return dispVal.trim();
            }
            return String(rawVal).trim();
          }
        }
      }
      return '';
    }

    var nowIso = new Date().toISOString();
    var nowTgl = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
    var dapodikRows = [];

    for (var r = 1; r < siswaValues.length; r++) {
      var sRow = siswaValues[r];
      var pdkt = getVal(sRow, r, ['nopdkt', 'pdkt', 'id', 'siswaid']);
      var nama = getVal(sRow, r, ['namalengkap', 'nama', 'namasiswa']);
      if (!pdkt && !nama) continue;

      var nisn = getVal(sRow, r, ['nisn']);
      var nik = getVal(sRow, r, ['nik', 'niksiswa']);
      var noKk = getVal(sRow, r, ['nomorkartukeluarga', 'nokk', 'kartukeluarga', 'kk']);
      var namaIbu = getVal(sRow, r, ['namaibu', 'namaibukandung', 'ibu']);
      var tglLahir = getVal(sRow, r, ['tanggallahir', 'tgllahir', 'tgllahirsiswa', 'birthdate']);

      // Format clean tanggal lahir
      if (tglLahir.includes('GMT') || tglLahir.includes('00:00:00')) {
        try {
          var parsedDate = new Date(tglLahir);
          if (!isNaN(parsedDate.getTime())) {
            tglLahir = Utilities.formatDate(parsedDate, 'Asia/Jakarta', 'yyyy-MM-dd');
          }
        } catch(e) {}
      }

      // Validasi audit Dapodik
      var catatanList = [];
      var cleanNisn = nisn.replace(/[^0-9]/g, '');
      var cleanNik = nik.replace(/[^0-9]/g, '');
      var cleanKk = noKk.replace(/[^0-9]/g, '');

      if (!cleanNisn || cleanNisn.length !== 10) {
        catatanList.push('NISN harus 10 digit angka');
      }
      if (!cleanNik || cleanNik.length !== 16) {
        catatanList.push('NIK Siswa harus 16 digit');
      }
      if (!cleanKk || cleanKk.length !== 16) {
        catatanList.push('No KK harus 16 digit');
      }
      if (!namaIbu || namaIbu === '-' || namaIbu.length < 2) {
        catatanList.push('Nama Ibu Kandung belum lengkap');
      }
      if (!tglLahir || tglLahir === '-') {
        catatanList.push('Tanggal Lahir belum valid');
      }

      var statusDapodik = catatanList.length === 0 ? 'VALID' : 'INVALID';
      var catatanInvalid = catatanList.length > 0 ? catatanList.join('; ') : 'Data Lengkap & Valid';

      dapodikRows.push([
        'DPK-' + String(r).padStart(4, '0'),
        pdkt ? (String(pdkt).startsWith("'") ? String(pdkt) : "'" + String(pdkt)) : ('SISWA-' + r),
        cleanNisn ? "'" + cleanNisn : (nisn || '-'),
        cleanNik ? "'" + cleanNik : (nik || '-'),
        cleanKk ? "'" + cleanKk : (noKk || '-'),
        nama || '-',
        namaIbu || '-',
        tglLahir || '-',
        statusDapodik,
        catatanInvalid,
        nowTgl,
        nowIso,
        '2026/2027',
        statusDapodik === 'VALID' ? 'Terdaftar di Dapodik' : 'Perlu Perbaikan'
      ]);
    }

    // Tulis ke Sheet DAPODIK_VALIDASI
    var sheetDapodik = ss.getSheetByName('DAPODIK_VALIDASI');
    if (!sheetDapodik) sheetDapodik = ss.insertSheet('DAPODIK_VALIDASI');
    var dpkHeaders = ["ValidasiID", "SiswaID", "NISN", "NIK", "NoKK", "NamaSiswa", "NamaIbuKandung", "TanggalLahir", "StatusDapodik", "CatatanInvalid", "TglValidasi", "UpdatedAt", "TahunAjaran", "Buktiterdaftar"];
    sheetDapodik.clear();
    sheetDapodik.appendRow(dpkHeaders);
    sheetDapodik.getRange(1, 1, 1, dpkHeaders.length).setFontWeight('bold').setBackground('#1e293b').setFontColor('#ffffff');
    if (dapodikRows.length > 0) {
      var dpkRange = sheetDapodik.getRange(2, 1, dapodikRows.length, dpkHeaders.length);
      dpkRange.setNumberFormat("@");
      dpkRange.setValues(dapodikRows);
    }
    sheetDapodik.setFrozenRows(1);

    logAudit('SYSTEM', 'SYNC_DAPODIK', 'Auto-populate ' + dapodikRows.length + ' data audit DAPODIK_VALIDASI dari SISWA.');
    return {
      status: 'success',
      message: 'Berhasil audit & sinkronisasi ' + dapodikRows.length + ' data Siswa ke Sheet DAPODIK_VALIDASI!',
      total: dapodikRows.length
    };
  } catch (err) {
    return { status: 'error', message: 'Gagal auto-populate Dapodik: ' + err.toString() };
  }
}

// Alias agar kompatibel dengan pemanggilan fungsi lama
function autoPopulateDapodik(idOptional) {
  return autoPopulateDapodikValidasiFromSiswa(idOptional);
}

/**
 * ============================================================================
 * MODUL 1: PRESENSI, QR & JADWAL HARIAN TERPADU
 * ============================================================================
 */

function formatWaktuSheet(waktu, formatPola) {
  try {
    if (!waktu) return "-";
    var dateObj = (waktu instanceof Date) ? waktu : new Date(waktu);
    return Utilities.formatDate(dateObj, 'Asia/Jakarta', formatPola);
  } catch (e) {
    return String(waktu || "-");
  }
}

function calculateTimeDiff(startTime, endTime) {
  try {
    if (!startTime || !endTime) return 0;
    var s1 = (startTime instanceof Date) ? formatWaktuSheet(startTime, 'HH:mm') : String(startTime).trim();
    var s2 = (endTime instanceof Date) ? formatWaktuSheet(endTime, 'HH:mm') : String(endTime).trim();
    if (!s1.includes(':') || !s2.includes(':')) return 0;
    var p1 = s1.split(':').map(Number);
    var p2 = s2.split(':').map(Number);
    return (p2[0] * 60 + (p2[1] || 0)) - (p1[0] * 60 + (p1[1] || 0));
  } catch (e) {
    return 0;
  }
}

function getAppConfig() {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('SETTING') || ss.getSheetByName('konfigurasi');
    var defaultJadwal = {
      "1": {"libur":false,"masuk_mulai":"06:00","masuk_akhir":"07:15","pulang_mulai":"15:00","pulang_akhir":"17:00"},
      "2": {"libur":false,"masuk_mulai":"06:00","masuk_akhir":"07:15","pulang_mulai":"15:00","pulang_akhir":"17:00"},
      "3": {"libur":false,"masuk_mulai":"06:00","masuk_akhir":"07:15","pulang_mulai":"15:00","pulang_akhir":"17:00"},
      "4": {"libur":false,"masuk_mulai":"06:00","masuk_akhir":"07:15","pulang_mulai":"15:00","pulang_akhir":"17:00"},
      "5": {"libur":false,"masuk_mulai":"06:00","masuk_akhir":"07:15","pulang_mulai":"15:00","pulang_akhir":"17:00"},
      "6": {"libur":false,"masuk_mulai":"06:00","masuk_akhir":"07:15","pulang_mulai":"15:00","pulang_akhir":"17:00"},
      "7": {"libur":true,"masuk_mulai":"06:00","masuk_akhir":"07:15","pulang_mulai":"15:00","pulang_akhir":"17:00"}
    };
    var config = {
      jam_masuk_mulai: '06:00',
      jam_masuk_akhir: '07:15',
      jam_pulang_mulai: '15:00',
      jam_pulang_akhir: '17:00',
      jadwal_harian: defaultJadwal,
      mode_absen: 'masuk_pulang'
    };
    
    if (sheet) {
      var data = sheet.getDataRange().getValues();
      for (var i = 1; i < data.length; i++) {
        var key = data[i][0];
        var val = data[i][1];
        if (key === 'jadwal_harian') {
          try { config.jadwal_harian = JSON.parse(String(val)); } catch(e) { config.jadwal_harian = defaultJadwal; }
        } else if (config.hasOwnProperty(key)) {
          config[key] = (val instanceof Date) ? formatWaktuSheet(val, 'HH:mm') : String(val);
        }
      }
    }
    return { success: true, data: config };
  } catch (e) {
    return { success: false, message: e.toString() };
  }
}

function saveAppConfig(newConfig) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('SETTING') || ss.getSheetByName('konfigurasi');
    if (!sheet) {
      sheet = ss.insertSheet('SETTING');
      sheet.appendRow(['Key', 'Value']);
    }
    
    var data = sheet.getDataRange().getValues();
    var updateRow = function(key, val) {
      for (var i = 1; i < data.length; i++) {
        if (data[i][0] === key) {
          sheet.getRange(i + 1, 2).setValue(val); 
          return true;
        }
      }
      return false;
    };

    if (newConfig.jam_masuk_mulai) updateRow('jam_masuk_mulai', "'" + newConfig.jam_masuk_mulai);
    if (newConfig.jam_masuk_akhir) updateRow('jam_masuk_akhir', "'" + newConfig.jam_masuk_akhir);
    if (newConfig.jam_pulang_mulai) updateRow('jam_pulang_mulai', "'" + newConfig.jam_pulang_mulai);
    if (newConfig.jam_pulang_akhir) updateRow('jam_pulang_akhir', "'" + newConfig.jam_pulang_akhir);
    if (newConfig.mode_absen) updateRow('mode_absen', newConfig.mode_absen);
    if (newConfig.jadwal_harian) {
      var jsonStr = typeof newConfig.jadwal_harian === 'string' ? newConfig.jadwal_harian : JSON.stringify(newConfig.jadwal_harian);
      if (!updateRow('jadwal_harian', jsonStr)) {
        sheet.appendRow(['jadwal_harian', jsonStr]);
      }
    }

    return { success: true, message: 'Konfigurasi sistem berhasil disimpan' };
  } catch (e) {
    return { success: false, message: e.toString() };
  }
}

function getHariLibur() {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('HARI_LIBUR') || ss.getSheetByName('hari_libur');
    if (!sheet) return { success: true, data: [] };
    var data = sheet.getDataRange().getValues();
    var list = [];
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] || data[i][1]) {
        var tglRaw = data[i][1] || data[i][0];
        var tgl = formatWaktuSheet(new Date(tglRaw), 'yyyy-MM-dd');
        list.push({
          tanggal: tgl,
          keterangan: data[i][2] || data[i][1] || 'Hari Libur'
        });
      }
    }
    list.sort(function(a, b) { return b.tanggal.localeCompare(a.tanggal); });
    return { success: true, data: list };
  } catch (error) {
    return { success: false, message: error.toString() };
  }
}

function addHariLiburRange(tanggalMulai, tanggalAkhir, keterangan) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('HARI_LIBUR') || ss.getSheetByName('hari_libur');
    if (!sheet) {
      sheet = ss.insertSheet('HARI_LIBUR');
      sheet.appendRow(['HariLiburID', 'Tanggal', 'Nama', 'Jenis', 'Keterangan']);
    }

    var dMulai = new Date(tanggalMulai + 'T00:00:00');
    var dAkhir = new Date(tanggalAkhir + 'T00:00:00');
    var rowsToAdd = [];

    for (var d = new Date(dMulai); d <= dAkhir; d.setDate(d.getDate() + 1)) {
      var dStr = formatWaktuSheet(d, 'yyyy-MM-dd');
      rowsToAdd.push([
        'LIB-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000),
        dStr,
        keterangan,
        'Nasional/Sekolah',
        keterangan
      ]);
    }

    if (rowsToAdd.length > 0) {
      var libRange = sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAdd.length, rowsToAdd[0].length);
      libRange.setNumberFormat("@");
      libRange.setValues(rowsToAdd);
    }

    return { success: true, message: rowsToAdd.length + ' hari libur berhasil ditambahkan.', added: rowsToAdd.length };
  } catch (error) {
    return { success: false, message: error.toString() };
  }
}

/**
 * ============================================================================
 * MODUL 2: ADMINISTRASI GURU, JURNAL AGENDA, NILAI & LEGER
 * ============================================================================
 */

function simpanAbsensiServer(kelas, mapel, pert, tgl, guru, data) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('ABSENSI') || ss.getSheetByName('absensi');
    if (!sheet) return { success: false, message: 'Sheet ABSENSI tidak ditemukan' };
    
    var time = new Date();
    var nowStr = formatWaktuSheet(time, 'HH:mm:ss');
    var rows = data.map(function(d) {
      return [
        'ABS-' + time.getTime() + '-' + Math.floor(Math.random()*1000),
        tgl,
        d.nama,
        kelas,
        nowStr,
        '',
        mapel + ' - Pertemuan ' + pert,
        d.status,
        '', '', '', '', '', nowStr
      ];
    });

    var absRange = sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length);
    absRange.setNumberFormat("@");
    absRange.setValues(rows);
    return { success: true, message: 'Absensi pertemuan ' + pert + ' berhasil disimpan!' };
  } catch (err) {
    return { success: false, message: err.toString() };
  }
}

function simpanNilaiServer(judul, mapel, kelas, guru, dataNilai) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('NILAI') || ss.getSheetByName('nilai');
    if (!sheet) return { success: false, message: 'Sheet NILAI tidak ditemukan' };

    var nowStr = formatWaktuSheet(new Date(), 'yyyy-MM-dd HH:mm:ss');
    var rows = dataNilai.map(function(d) {
      return [
        'NIL-' + new Date().getTime() + '-' + Math.floor(Math.random()*1000),
        d.nama,
        mapel,
        guru,
        kelas,
        '1',
        '2026/2027',
        judul,
        d.nilai,
        75,
        Number(d.nilai) >= 75 ? 'A' : 'C',
        judul,
        nowStr,
        nowStr,
        nowStr
      ];
    });

    var nilRange = sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length);
    nilRange.setNumberFormat("@");
    nilRange.setValues(rows);
    return { success: true, message: 'Nilai ' + judul + ' berhasil disimpan!' };
  } catch (err) {
    return { success: false, message: err.toString() };
  }
}

function getLegerDinamis(kelas, mapel) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('NILAI') || ss.getSheetByName('nilai');
    if (!sheet) return { headers: [], data: [] };

    var data = sheet.getDataRange().getValues();
    var filtered = data.slice(1).filter(function(r) {
      return String(r[4]).toUpperCase() === String(kelas).toUpperCase() && String(r[2]).toUpperCase() === String(mapel).toUpperCase();
    });

    var headersSet = {};
    filtered.forEach(function(r) { if (r[7]) headersSet[String(r[7])] = true; });
    var headers = Object.keys(headersSet).sort();

    var siswaMap = {};
    filtered.forEach(function(r) {
      var sNama = String(r[1]);
      if (!siswaMap[sNama]) siswaMap[sNama] = { nama: sNama, total: 0, count: 0 };
      siswaMap[sNama][String(r[7])] = Number(r[8] || 0);
      siswaMap[sNama].total += Number(r[8] || 0);
      siswaMap[sNama].count++;
    });

    var rows = Object.keys(siswaMap).map(function(sNama, idx) {
      var item = siswaMap[sNama];
      item.no = idx + 1;
      item.rata = item.count > 0 ? (item.total / (headers.length || 1)).toFixed(1) : '0';
      return item;
    });

    return { success: true, headers: headers, data: rows };
  } catch (err) {
    return { success: false, message: err.toString() };
  }
}

function tambahAgenda(d) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('AGENDA') || ss.getSheetByName('agenda');
    if (!sheet) return { success: false, message: 'Sheet AGENDA tidak ditemukan' };
    sheet.appendRow(d);
    return { success: true, message: 'Jurnal agenda mengajar berhasil disimpan' };
  } catch (err) {
    return { success: false, message: err.toString() };
  }
}

function getAgenda(g) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('AGENDA') || ss.getSheetByName('agenda');
    if (!sheet) return [];
    var data = sheet.getDataRange().getValues();
    return data.slice(1).filter(function(r) { return !g || String(r[2]) === String(g) || String(r[10]) === String(g); });
  } catch (e) {
    return [];
  }
}

function simpanCatatanBimbingan(d) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('BIMBINGAN') || ss.getSheetByName('bimbingan');
    if (!sheet) return { success: false, message: 'Sheet BIMBINGAN tidak ditemukan' };
    sheet.appendRow(d);
    return { success: true, message: 'Catatan bimbingan siswa berhasil disimpan' };
  } catch (err) {
    return { success: false, message: err.toString() };
  }
}

function getRiwayatBimbingan(g) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('BIMBINGAN') || ss.getSheetByName('bimbingan');
    if (!sheet) return [];
    var data = sheet.getDataRange().getValues();
    return data.slice(1).filter(function(r) { return !g || String(r[3]) === String(g) || String(r[6]) === String(g); });
  } catch (e) {
    return [];
  }
}

/**
 * ============================================================================
 * MODUL 3: SPMB / PPDB ONLINE & FORM BUILDER
 * ============================================================================
 */

function getFormConfig() {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('FORM_FIELDS') || ss.getSheetByName('Config');
    if (!sheet) return [];
    var data = sheet.getDataRange().getValues();
    return data.slice(1).map(function(r) {
      return { label: r[1] || r[0], type: r[2] || 'text', options: r[6] || r[2] || '', width: r[3] || '12', required: Boolean(r[4]) };
    });
  } catch (e) {
    return [];
  }
}

function getKonfigurasiAplikasi(idOptional) {
  var emptyConf = {
    appName: '',
    subJudulNavbar: '',
    judulSidebar: '',
    logoUrl: '',
    heroImageUrl: '',
    teksHero: '',
    heroBaris1: '',
    heroBaris2: '',
    heroSubteks: '',
    footerJudul: '',
    footerAlamat: '',
    footerTelepon: '',
    footerEmail: '',
    footerHakCipta: '',
    linkFb: '',
    linkIg: '',
    linkYt: '',
    pendaftaranStatus: '',
    alur1_judul: '', alur1_desc: '',
    alur2_judul: '', alur2_desc: '',
    alur3_judul: '', alur3_desc: '',
    alur4_judul: '', alur4_desc: ''
  };

  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { success: true, data: emptyConf };
    var sheet = ss.getSheetByName('WEB_CONFIG') || ss.getSheetByName('Konfigurasi');
    if (!sheet) return { success: true, data: emptyConf };
    var data = sheet.getDataRange().getValues();
    if (data.length <= 1) return { success: true, data: emptyConf };

    var headers = data[0];
    var r = data[1];
    var conf = {};
    for (var k in emptyConf) { conf[k] = emptyConf[k]; }
    for (var h = 0; h < headers.length; h++) {
      var hKey = String(headers[h] || '').trim();
      if (hKey) {
        conf[hKey] = r[h] !== undefined && r[h] !== null ? String(r[h]) : '';
      }
    }
    return { success: true, data: conf };
  } catch (e) {
    return { success: true, data: emptyConf };
  }
}

/**
 * ============================================================================
 * MODUL 4: CBT & ASESMEN UJIAN ONLINE (SMART EXAM ENGINE & LIVE SCORE SYSTEM)
 * ============================================================================
 */

/**
 * Autentikasi Login Terpadu untuk Siswa (NISN) & Akun Pengguna (Username/Pass)
 */
function loginTerpadu(username, password, nisn) {
  try {
    var ss = getSpreadsheet();
    
    // 1. Mode Login Cepat via NISN Siswa
    if (nisn) {
      var sheetSiswa = ss.getSheetByName('SISWA');
      if (!sheetSiswa) return { success: false, message: 'Sheet SISWA belum tersedia di database' };
      
      var cleanNisn = String(nisn || '').trim();
      var sData = sheetSiswa.getDataRange().getValues();
      if (sData.length <= 1) return { success: false, message: 'Data siswa belum terisi di spreadsheet' };
      
      var hS = sData[0].map(function(h) { return String(h || '').trim(); });
      var idxNisn = findHeaderIndexCaseInsensitive_(hS, 'NISN');
      if (idxNisn === -1) idxNisn = 2;
      var idxPdkt = findHeaderIndexCaseInsensitive_(hS, 'NoPDKT');
      if (idxPdkt === -1) idxPdkt = 0;
      var idxNama = findHeaderIndexCaseInsensitive_(hS, 'NamaLengkap');
      if (idxNama === -1) idxNama = findHeaderIndexCaseInsensitive_(hS, 'Nama Lengkap');
      if (idxNama === -1) idxNama = 3;
      var idxKelas = findHeaderIndexCaseInsensitive_(hS, 'KelasSaatIni');
      if (idxKelas === -1) idxKelas = findHeaderIndexCaseInsensitive_(hS, 'Kelas');
      if (idxKelas === -1) idxKelas = hS.length - 1;
      var idxFoto = findHeaderIndexCaseInsensitive_(hS, 'PasFoto');
      if (idxFoto === -1) idxFoto = findHeaderIndexCaseInsensitive_(hS, 'Link Foto');

      for (var i = 1; i < sData.length; i++) {
        var row = sData[i];
        var rowNisn = String(row[idxNisn] || '').replace(/^'+/, '').trim();
        var rowPdkt = String(row[idxPdkt] || '').replace(/^'+/, '').trim();
        if ((rowNisn && rowNisn === cleanNisn) || (rowPdkt && rowPdkt === cleanNisn)) {
          var nama = String(row[idxNama] || 'Siswa');
          var kelas = String(row[idxKelas] || '');
          var linkFoto = (idxFoto !== -1 && row[idxFoto]) ? String(row[idxFoto]) : '';
          
          return {
            success: true,
            role: 'SISWA',
            userData: {
              id: 'SIS-' + (rowNisn || rowPdkt),
              username: rowNisn || rowPdkt,
              nama: nama,
              name: nama,
              kelas: kelas,
              role: 'SISWA',
              linkFoto: linkFoto
            }
          };
        }
      }
      return { success: false, message: 'NISN ' + cleanNisn + ' tidak ditemukan di database SISWA.' };
    }

    // 2. Mode Login Akun Pengguna via Username & Password
    var sheetUsers = ss.getSheetByName('USERS');
    if (!sheetUsers) return { success: false, message: 'Sheet USERS belum tersedia di database' };

    var uData = sheetUsers.getDataRange().getValues();
    if (uData.length <= 1) return { success: false, message: 'Tabel USERS kosong' };

    var hU = uData[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
    var idxU = hU.indexOf('username') !== -1 ? hU.indexOf('username') : 1;
    var idxP = hU.indexOf('password') !== -1 ? hU.indexOf('password') : 2;
    var idxR = hU.indexOf('roleid') !== -1 ? hU.indexOf('roleid') : (hU.indexOf('role') !== -1 ? hU.indexOf('role') : 3);
    var idxN = hU.indexOf('nama') !== -1 ? hU.indexOf('nama') : (hU.indexOf('name') !== -1 ? hU.indexOf('name') : 4);
    var idxEmail = hU.indexOf('email');
    var idxStatus = hU.indexOf('status');

    var cleanUser = String(username || '').trim().toLowerCase();
    var cleanPass = String(password || '').trim();

    for (var j = 1; j < uData.length; j++) {
      var uRow = uData[j];
      var uName = String(uRow[idxU] || '').trim().toLowerCase();
      var uEmail = idxEmail !== -1 ? String(uRow[idxEmail] || '').trim().toLowerCase() : '';
      var uPass = String(uRow[idxP] || '').trim();

      if ((uName === cleanUser || (uEmail && uEmail === cleanUser)) && uPass === cleanPass) {
        var status = idxStatus !== -1 ? String(uRow[idxStatus] || 'AKTIF').trim().toUpperCase() : 'AKTIF';
        if (status === 'NONAKTIF' || status === 'BLOCKED') {
          return { success: false, message: 'Akun Anda dinonaktifkan. Hubungi Administrator.' };
        }

        var rawRole = idxR !== -1 ? String(uRow[idxR] || 'SISWA').trim().toUpperCase() : 'SISWA';
        var appRole = 'SISWA';
        if (rawRole.indexOf('ADMIN') !== -1 || rawRole.indexOf('SUPER') !== -1 || rawRole === 'RL-001' || rawRole === 'RL-002') {
          appRole = 'ADMIN';
        } else if (rawRole.indexOf('GURU') !== -1 || rawRole.indexOf('TUTOR') !== -1 || rawRole === 'RL-003' || rawRole === 'RL-004') {
          appRole = 'GURU';
        } else if (rawRole.indexOf('ORTU') !== -1 || rawRole.indexOf('WALI') !== -1 || rawRole === 'RL-005') {
          appRole = 'ORTU';
        }

        var namaLengkap = String(uRow[idxN] || uName);
        return {
          success: true,
          role: appRole,
          userData: {
            id: String(uRow[0] || ('USR-' + j)),
            username: uName,
            nama: namaLengkap,
            name: namaLengkap,
            kelas: 'Semua',
            role: appRole,
            linkFoto: ''
          }
        };
      }
    }

    return { success: false, message: 'Username atau Password salah!' };
  } catch (err) {
    return { success: false, message: 'Terjadi error autentikasi: ' + err.toString() };
  }
}

/**
 * Registrasi Mandiri Siswa
 */
function registrasiAkunSiswaMandiri(nisnInput) {
  try {
    var ss = getSpreadsheet();
    var sheetSiswa = ss.getSheetByName('SISWA');
    var sheetUsers = ss.getSheetByName('USERS');
    if (!sheetSiswa || !sheetUsers) return { success: false, message: 'Sheet SISWA/USERS tidak ditemukan' };

    var cleanNisn = String(nisnInput || '').trim();
    var dataSiswa = sheetSiswa.getDataRange().getValues();
    var hS = dataSiswa[0].map(function(h) { return String(h || '').trim(); });
    var idxNisn = hS.indexOf('NISN') !== -1 ? hS.indexOf('NISN') : 4;
    var idxNama = hS.indexOf('Nama Lengkap') !== -1 ? hS.indexOf('Nama Lengkap') : 5;
    var idxPdkt = hS.indexOf('nopdkt') !== -1 ? hS.indexOf('nopdkt') : 3;

    var siswaFound = null;
    for (var i = 1; i < dataSiswa.length; i++) {
      if (String(dataSiswa[i][idxNisn]).trim() === cleanNisn || String(dataSiswa[i][idxPdkt]).trim() === cleanNisn) {
        siswaFound = dataSiswa[i];
        break;
      }
    }

    if (!siswaFound) return { success: false, message: 'NISN ' + cleanNisn + ' tidak terdaftar dalam database siswa.' };

    var nama = String(siswaFound[idxNama] || 'Siswa');
    var pdkt = String(siswaFound[idxPdkt] || '123');
    var password = nama.split(' ')[0].toLowerCase() + pdkt;

    sheetUsers.appendRow([
      'USR-' + new Date().getTime(),
      cleanNisn,
      password,
      'SISWA',
      nama,
      cleanNisn,
      '',
      '',
      'AKTIF',
      '',
      '',
      formatWaktuSheet(new Date(), 'yyyy-MM-dd HH:mm:ss'),
      formatWaktuSheet(new Date(), 'yyyy-MM-dd HH:mm:ss')
    ]);

    return { success: true, username: cleanNisn, password: password, nama: nama };
  } catch (e) {
    return { success: false, message: e.toString() };
  }
}

/**
 * Mengambil Jadwal Ujian Aktif Siswa dengan Indikator Status & Nilai Jika Sudah Dikerjakan
 */
function getJadwalUjianSiswa(kelas, nisn) {
  try {
    var ss = getSpreadsheet();
    var shBank = ss.getSheetByName('BANK_SOAL');
    var shHasil = ss.getSheetByName('HASIL_UJIAN') || ss.getSheetByName('HASIL');

    var cleanNisn = String(nisn || '').trim();
    var cleanKelas = String(kelas || '').trim().toLowerCase().replace(/[^0-9]/g, '');

    // Map riwayat hasil ujian untuk NISN ini
    var riwayatMap = {};
    if (shHasil) {
      var hData = shHasil.getDataRange().getValues();
      if (hData.length > 1) {
        var hCols = hData[0].map(function(c) { return String(c || '').trim().toLowerCase(); });
        var idxHNisn = hCols.indexOf('nisn') !== -1 ? hCols.indexOf('nisn') : 4;
        var idxHUjian = hCols.indexOf('ujianid') !== -1 ? hCols.indexOf('ujianid') : 1;
        var idxHNilai = hCols.indexOf('nilai') !== -1 ? hCols.indexOf('nilai') : (hCols.indexOf('nilaiakhir') !== -1 ? hCols.indexOf('nilaiakhir') : 10);
        var idxHStatus = hCols.indexOf('statustuntas') !== -1 ? hCols.indexOf('statustuntas') : 12;
        var idxHHasilId = hCols.indexOf('hasilujianid') !== -1 ? hCols.indexOf('hasilujianid') : 0;
        var idxHWaktu = hCols.indexOf('waktuselesai') !== -1 ? hCols.indexOf('waktuselesai') : 13;

        for (var r = 1; r < hData.length; r++) {
          var rowH = hData[r];
          var rowNisn = String(rowH[idxHNisn] || '').replace(/^'+/, '').trim();
          if (cleanNisn && rowNisn === cleanNisn) {
            var uId = String(rowH[idxHUjian] || '').trim();
            riwayatMap[uId] = {
              sudahDikerjakan: true,
              nilaiAkhir: Number(rowH[idxHNilai] || 0),
              status: String(rowH[idxHStatus] || 'TUNTAS'),
              idHasil: String(rowH[idxHHasilId] || ''),
              waktuSelesai: String(rowH[idxHWaktu] || '')
            };
          }
        }
      }
    }

    var list = [];
    if (shBank) {
      var bData = shBank.getDataRange().getValues();
      if (bData.length > 1) {
        var bCols = bData[0].map(function(c) { return String(c || '').trim().toLowerCase(); });
        var idxBId = bCols.indexOf('banksoalid') !== -1 ? bCols.indexOf('banksoalid') : 0;
        var idxBMapel = bCols.indexOf('mapel') !== -1 ? bCols.indexOf('mapel') : 1;
        var idxBKelas = bCols.indexOf('kelas') !== -1 ? bCols.indexOf('kelas') : 2;
        var idxBDurasi = bCols.indexOf('durasi') !== -1 ? bCols.indexOf('durasi') : 5;
        var idxBJumlah = bCols.indexOf('jumlahsoal') !== -1 ? bCols.indexOf('jumlahsoal') : 12;
        var idxBGuru = bCols.indexOf('guru') !== -1 ? bCols.indexOf('guru') : 6;
        var idxBAsesmen = bCols.indexOf('jenisasesmen') !== -1 ? bCols.indexOf('jenisasesmen') : 4;

        for (var b = 1; b < bData.length; b++) {
          var bRow = bData[b];
          var bId = String(bRow[idxBId] || '').trim();
          var bKelas = String(bRow[idxBKelas] || '').trim();
          var bKelasClean = bKelas.toLowerCase().replace(/[^0-9]/g, '');

          // Filter kelas: cocokkan angka kelas (misal '4', '5', '6', dst.)
          if (!cleanKelas || !bKelasClean || cleanKelas === bKelasClean || bKelas.toUpperCase() === 'ALL') {
            var riwayat = riwayatMap[bId] || null;
            list.push({
              idJadwal: bId,
              idUjian: bId,
              mapel: String(bRow[idxBMapel] || 'Mata Pelajaran'),
              kelas: bKelas || 'Semua Kelas',
              jenjang: Number(bKelasClean) <= 6 ? 'SD' : (Number(bKelasClean) <= 9 ? 'SMP' : 'SMA'),
              durasi: Number(bRow[idxBDurasi] || 45),
              jumlahSoal: Number(bRow[idxBJumlah] || 30),
              guru: String(bRow[idxBGuru] || 'Guru Pengampu'),
              jenisAsesmen: String(bRow[idxBAsesmen] || 'Sumatif'),
              tanggal: formatWaktuSheet(new Date(), 'yyyy-MM-dd'),
              jamMulai: '08:00',
              sudahDikerjakan: Boolean(riwayat),
              nilaiAkhir: riwayat ? riwayat.nilaiAkhir : null,
              status: riwayat ? riwayat.status : null,
              idHasil: riwayat ? riwayat.idHasil : null,
              waktuSelesai: riwayat ? riwayat.waktuSelesai : null
            });
          }
        }
      }
    }

    return list;
  } catch (err) {
    return [];
  }
}

/**
 * Validasi Token Ujian & Persiapan Masuk Ruang Ujian
 */
function verifyTokenAndFetchExam(idJadwal, tokenInput, nisn) {
  try {
    var ss = getSpreadsheet();
    var cleanToken = String(tokenInput || '').trim().toUpperCase();
    var cleanNisn = String(nisn || '').trim();

    // 1. Cek apakah siswa sudah pernah mengerjakan ujian ini di Sheet HASIL_UJIAN
    var shHasil = ss.getSheetByName('HASIL_UJIAN') || ss.getSheetByName('HASIL');
    if (shHasil && cleanNisn) {
      var hData = shHasil.getDataRange().getValues();
      for (var h = 1; h < hData.length; h++) {
        var rH = hData[h];
        var rNisn = String(rH[4] || rH[5] || '').replace(/^'+/, '').trim();
        var rUjian = String(rH[1] || rH[0] || '').trim();
        if (rNisn === cleanNisn && (rUjian === idJadwal || String(rH[18] || '') === idJadwal)) {
          var nilai = rH[10] || rH[15] || 0;
          return {
            success: false,
            sudahSelesai: true,
            nilai: nilai,
            message: 'Anda sudah menyelesaikan ujian ini dengan perolehan nilai ' + nilai + '. Hasil dapat dilihat di Riwayat Ujian.'
          };
        }
      }
    }

    // 2. Verifikasi Token Ujian (Mendukung token master ASAS26, KTCT26, UJIAN, atau token di sheet)
    var masterTokens = ['ASAS26', 'KTCT26', 'KTCT', 'UJIAN', '2026', 'TAMBORA', 'ROMBEL'];
    var tokenValid = masterTokens.indexOf(cleanToken) !== -1;

    // Cari info ujian di BANK_SOAL atau JADWAL
    var shBank = ss.getSheetByName('BANK_SOAL');
    var mapel = 'Ujian Terpadu';
    var kelas = '4';
    var durasi = 45;

    if (shBank) {
      var bData = shBank.getDataRange().getValues();
      for (var b = 1; b < bData.length; b++) {
        if (String(bData[b][0]).trim() === String(idJadwal).trim()) {
          mapel = String(bData[b][1] || 'Ujian');
          kelas = String(bData[b][2] || '4');
          durasi = Number(bData[b][5] || 45);
          tokenValid = true;
          break;
        }
      }
    }

    if (!tokenValid && cleanToken.length < 3) {
      return { success: false, message: 'Token ujian tidak valid! Masukkan token resmi yang diberikan oleh Pengawas/Guru.' };
    }

    return {
      success: true,
      mapel: mapel,
      kelas: kelas,
      durasi: durasi,
      idJadwal: idJadwal,
      message: 'Token Valid! Membuka lembar soal...'
    };
  } catch (e) {
    return { success: false, message: 'Gagal memverifikasi token: ' + e.toString() };
  }
}

/**
 * Mengambil Paket Butir Soal Ujian (Soal diambil dari Sheet SOAL atau BANK_SOAL)
 * Keamanan: Kunci jawaban sengaja TIDAK dikirim ke browser siswa untuk mencegah kecurangan inspect element!
 */
function getSoalUjian(idJadwal) {
  try {
    var ss = getSpreadsheet();
    var cleanId = String(idJadwal || '').trim();

    // 1. Ambil dari Sheet SOAL (3.408 butir soal resmi)
    var shSoal = ss.getSheetByName('SOAL');
    if (shSoal) {
      var sData = shSoal.getDataRange().getValues();
      if (sData.length > 1) {
        var hCols = sData[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
        var idxDetailId = hCols.indexOf('detailsoalid') !== -1 ? hCols.indexOf('detailsoalid') : 0;
        var idxUjianId = hCols.indexOf('ujianid') !== -1 ? hCols.indexOf('ujianid') : 1;
        var idxBankId = hCols.indexOf('banksoalid') !== -1 ? hCols.indexOf('banksoalid') : 2;
        var idxMapel = hCols.indexOf('mapel') !== -1 ? hCols.indexOf('mapel') : (hCols.indexOf('matapelajaran') !== -1 ? hCols.indexOf('matapelajaran') : 3);
        var idxKelas = hCols.indexOf('kelas') !== -1 ? hCols.indexOf('kelas') : 6;
        var idxNomor = hCols.indexOf('nomor') !== -1 ? hCols.indexOf('nomor') : (hCols.indexOf('nomorsoal') !== -1 ? hCols.indexOf('nomorsoal') : 10);
        var idxPertanyaan = hCols.indexOf('pertanyaan') !== -1 ? hCols.indexOf('pertanyaan') : (hCols.indexOf('soal') !== -1 ? hCols.indexOf('soal') : 12);
        var idxA = hCols.indexOf('pilihana') !== -1 ? hCols.indexOf('pilihana') : 15;
        var idxB = hCols.indexOf('pilihanb') !== -1 ? hCols.indexOf('pilihanb') : 16;
        var idxC = hCols.indexOf('pilihanc') !== -1 ? hCols.indexOf('pilihanc') : 17;
        var idxD = hCols.indexOf('pilihand') !== -1 ? hCols.indexOf('pilihand') : 18;
        var idxBobot = hCols.indexOf('bobot') !== -1 ? hCols.indexOf('bobot') : 22;
        var idxGambar = hCols.indexOf('linkgambar') !== -1 ? hCols.indexOf('linkgambar') : (hCols.indexOf('gambarilustrasiurl') !== -1 ? hCols.indexOf('gambarilustrasiurl') : 24);

        var matchedSoal = [];
        for (var i = 1; i < sData.length; i++) {
          var row = sData[i];
          var rBankId = String(row[idxBankId] || '').trim();
          var rUjianId = String(row[idxUjianId] || '').trim();
          var rDetailId = String(row[idxDetailId] || '').trim();

          if (rBankId === cleanId || rUjianId === cleanId || rDetailId.indexOf(cleanId) !== -1) {
            matchedSoal.push({
              idSoal: rDetailId || ('SOAL-' + i),
              nomor: Number(row[idxNomor] || matchedSoal.length + 1),
              mapel: String(row[idxMapel] || 'Mapel'),
              kelas: String(row[idxKelas] || '-'),
              soal: String(row[idxPertanyaan] || '-'),
              a: String(row[idxA] || '-'),
              b: String(row[idxB] || '-'),
              c: String(row[idxC] || '-'),
              d: String(row[idxD] || '-'),
              bobot: Number(row[idxBobot] || 5),
              gambar: String(row[idxGambar] || '')
            });
          }
        }

        if (matchedSoal.length > 0) {
          return matchedSoal;
        }
      }
    }

    // 2. Fallback: Cek JSON di BANK_SOAL jika ada
    var shBank = ss.getSheetByName('BANK_SOAL');
    if (shBank) {
      var bData = shBank.getDataRange().getValues();
      for (var b = 1; b < bData.length; b++) {
        if (String(bData[b][0]).trim() === cleanId) {
          var jsonStr = bData[b][16] || '';
          if (jsonStr && typeof jsonStr === 'string' && jsonStr.indexOf('[') !== -1) {
            try {
              var parsed = JSON.parse(jsonStr);
              if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed.map(function(p, pIdx) {
                  return {
                    idSoal: p.id || ('SOAL-' + (pIdx + 1)),
                    nomor: pIdx + 1,
                    soal: p.pertanyaan || p.soal || '-',
                    a: p.a || p.pilihanA || '-',
                    b: p.b || p.pilihanB || '-',
                    c: p.c || p.pilihanC || '-',
                    d: p.d || p.pilihanD || '-',
                    bobot: Number(p.bobot || 5),
                    gambar: p.gambar || ''
                  };
                });
              }
            } catch (pE) {}
          }
        }
      }
    }

    return [];
  } catch (err) {
    return [];
  }
}

/**
 * SMART EVALUATION & AUTOMATIC GRADING ENGINE (LOGIKA PINTAR PENILAIAN UJIAN)
 * Mengoreksi jawaban siswa secara otomatis berdasarkan kunci jawaban resmi di Sheet SOAL / BANK_SOAL,
 * menghitung bobot nilai, mendeteksi penalti pelanggaran, mencatat ketuntasan,
 * dan menyimpan ke Sheet HASIL_UJIAN, NILAI (Buku Nilai Guru/Rapor), serta LOG_UJIAN.
 */
function submitJawabanDanNilai(payload) {
  try {
    var ss = getSpreadsheet();
    var shSoal = ss.getSheetByName('SOAL');
    var shHasil = ss.getSheetByName('HASIL_UJIAN') || ss.getSheetByName('HASIL');
    var shNilai = ss.getSheetByName('NILAI');
    var shLog = ss.getSheetByName('LOG_UJIAN');

    var jawabanUser = payload.jawabanUser || [];
    var cleanNisn = String(payload.nisn || '').replace(/^'+/, '').trim();
    var idUjian = String(payload.idUjian || payload.idJadwal || 'AS-01').trim();

    // 1. Ambil Kunci Jawaban Resmi & Bobot dari Sheet SOAL
    var kunciMap = {};
    if (shSoal) {
      var sData = shSoal.getDataRange().getValues();
      var hCols = sData[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
      var idxDetailId = hCols.indexOf('detailsoalid') !== -1 ? hCols.indexOf('detailsoalid') : 0;
      var idxKunci = hCols.indexOf('kuncijawaban') !== -1 ? hCols.indexOf('kuncijawaban') : 20;
      var idxBobot = hCols.indexOf('bobot') !== -1 ? hCols.indexOf('bobot') : 22;
      var idxSoal = hCols.indexOf('pertanyaan') !== -1 ? hCols.indexOf('pertanyaan') : (hCols.indexOf('soal') !== -1 ? hCols.indexOf('soal') : 12);
      var idxA = hCols.indexOf('pilihana') !== -1 ? hCols.indexOf('pilihana') : 15;
      var idxB = hCols.indexOf('pilihanb') !== -1 ? hCols.indexOf('pilihanb') : 16;
      var idxC = hCols.indexOf('pilihanc') !== -1 ? hCols.indexOf('pilihanc') : 17;
      var idxD = hCols.indexOf('pilihand') !== -1 ? hCols.indexOf('pilihand') : 18;
      var idxRasional = hCols.indexOf('pembahasanrasional') !== -1 ? hCols.indexOf('pembahasanrasional') : 21;

      for (var s = 1; s < sData.length; s++) {
        var sRow = sData[s];
        var sId = String(sRow[idxDetailId] || '').trim();
        if (sId) {
          kunciMap[sId] = {
            kunci: String(sRow[idxKunci] || 'A').trim().toUpperCase(),
            bobot: Number(sRow[idxBobot] || 5),
            pertanyaan: String(sRow[idxSoal] || ''),
            pilihanA: String(sRow[idxA] || ''),
            pilihanB: String(sRow[idxB] || ''),
            pilihanC: String(sRow[idxC] || ''),
            pilihanD: String(sRow[idxD] || ''),
            pembahasan: String(sRow[idxRasional] || 'Pembahasan terstandarisasi KTCT.')
          };
        }
      }
    }

    // 2. Evaluasi Koreksi Jawaban Berbobot (Smart Scoring)
    var jmlBenar = 0;
    var jmlSalah = 0;
    var jmlKosong = 0;
    var totalBobotSoal = 0;
    var totalBobotDiperoleh = 0;
    var jawabanDetail = [];

    for (var j = 0; j < jawabanUser.length; j++) {
      var item = jawabanUser[j];
      var qId = String(item.idSoal || '').trim();
      var qInfo = kunciMap[qId] || { kunci: 'A', bobot: 5, pertanyaan: 'Soal No. ' + (j + 1) };
      
      var bobotItem = Number(qInfo.bobot || 5);
      totalBobotSoal += bobotItem;

      var userAns = String(item.jawaban || '').trim().toUpperCase();
      var kunciAns = String(qInfo.kunci || 'A').trim().toUpperCase();

      var isCorrect = false;
      if (!userAns) {
        jmlKosong++;
      } else if (userAns === kunciAns) {
        isCorrect = true;
        jmlBenar++;
        totalBobotDiperoleh += bobotItem;
      } else {
        jmlSalah++;
      }

      jawabanDetail.push({
        nomor: j + 1,
        idSoal: qId,
        soal: qInfo.pertanyaan,
        pilihanA: qInfo.pilihanA,
        pilihanB: qInfo.pilihanB,
        pilihanC: qInfo.pilihanC,
        pilihanD: qInfo.pilihanD,
        jawabanSiswa: userAns || '(Tidak Dijawab)',
        kunci: kunciAns,
        isCorrect: isCorrect,
        bobot: bobotItem,
        pembahasan: qInfo.pembahasan
      });
    }

    var totalSoal = jawabanUser.length > 0 ? jawabanUser.length : 1;
    var nilaiMentah = totalBobotSoal > 0 
      ? Math.round((totalBobotDiperoleh / totalBobotSoal) * 100) 
      : Math.round((jmlBenar / totalSoal) * 100);

    // Penalti Anti-Kecurangan (Pindah tab / blur window)
    var pelanggaran = Number(payload.pelanggaran || 0);
    var penalti = Math.min(20, pelanggaran * 2);
    var nilaiAkhir = Math.max(0, nilaiMentah - penalti);

    // Standar KKTP Rombel KTCT: >= 75 Tuntas / Lulus
    var status = nilaiAkhir >= 75 ? 'LULUS' : 'REMEDIAL';
    var predikat = nilaiAkhir >= 90 ? 'A (Sangat Baik)' : (nilaiAkhir >= 80 ? 'B (Baik)' : (nilaiAkhir >= 75 ? 'C (Cukup)' : 'D (Perlu Remedial)'));

    var nowFormatted = formatWaktuSheet(new Date(), 'yyyy-MM-dd HH:mm:ss');
    var idHasil = 'HSL-' + new Date().getTime();

    // 3. Simpan ke Sheet HASIL_UJIAN (23 Kolom Kanonik dipetakan per-Header)
    var compactJawabanDetail = jawabanDetail.map(function(jd) {
      return {
        no: jd.nomorSoal || jd.no || 1,
        nomorSoal: jd.nomorSoal || jd.no || 1,
        jawabanSiswa: jd.jawabanSiswa,
        kunci: jd.kunci,
        isCorrect: jd.isCorrect,
        bobot: jd.bobot
      };
    });
    var hasilCanonicalObj = {
      HasilUjianID: idHasil,
      UjianID: idUjian,
      NamaUjian: payload.namaUjian || payload.mapel || 'Ujian Terpadu',
      SiswaID: String(payload.siswaId || cleanNisn || '-').replace(/^SIS_/, '').trim(),
      NISN: cleanNisn ? ("'" + cleanNisn) : '-',
      NamaSiswa: payload.namaSiswa || 'Siswa',
      Kelas: payload.kelas || 'Kelas 4',
      Benar: jmlBenar,
      Salah: jmlSalah,
      TotalSoal: totalSoal,
      Nilai: nilaiAkhir,
      Ranking: 1,
      StatusTuntas: status,
      WaktuSelesai: nowFormatted,
      CreatedAt: nowFormatted,
      NilaiMentah: nilaiMentah,
      Pelanggaran: pelanggaran,
      Durasi: payload.durasi || '45 Menit',
      IdJadwal: payload.idJadwal || idUjian,
      JawabanDetailJSON: JSON.stringify(compactJawabanDetail),
      Kosong: jmlKosong,
      Predikat: predikat.charAt(0),
      Penalti: penalti
    };
    idHasil = upsertCanonicalHasilUjian_(ss, shHasil, hasilCanonicalObj) || idHasil;

    // 4. Sinkronisasi Otomatis ke Sheet NILAI (Buku Nilai Guru & Rapor)
    if (shNilai) {
      try {
        var nData = shNilai.getDataRange().getValues();
        var targetNilaiRow = -1;
        for (var nr = 1; nr < nData.length; nr++) {
          var nNisn = String(nData[nr][2] || nData[nr][1] || '').replace(/^'+/, '').trim();
          var nMapel = String(nData[nr][4] || nData[nr][3] || '').trim();
          if (cleanNisn && nNisn === cleanNisn && nMapel === (payload.mapel || 'Ujian Terpadu')) {
            targetNilaiRow = nr + 1;
            break;
          }
        }

        if (targetNilaiRow > 1) {
          shNilai.getRange(targetNilaiRow, 10).setValue(nilaiAkhir);
          shNilai.getRange(targetNilaiRow, 12).setValue(predikat.charAt(0));
          shNilai.getRange(targetNilaiRow, 13).setValue(status);
        } else {
          shNilai.appendRow([
            'NIL-' + new Date().getTime(),
            cleanNisn,
            "'" + cleanNisn,
            payload.namaSiswa || 'Siswa',
            payload.mapel || 'Ujian Terpadu',
            payload.kelas || 'Kelas 4',
            'Ganjil',
            '2026/2027',
            nilaiMentah,
            nilaiAkhir,
            nilaiAkhir,
            predikat.charAt(0),
            status,
            'Penilaian CBT Terpadu ASAS',
            nowFormatted
          ]);
        }
      } catch (errNilai) {}
    }

    // 5. Catat ke Sheet LOG_UJIAN (16 kolom kanonik + anti-duplikat)
    if (shLog) {
      var lData2 = shLog.getDataRange().getValues();
      var dupLogRow2 = -1;
      for (var lr2 = 1; lr2 < lData2.length; lr2++) {
        var lUjian2 = String(lData2[lr2][1] || '').trim();
        var lNisn2 = String(lData2[lr2][3] || '').replace(/^'+/, '').trim();
        var lAct2 = String(lData2[lr2][8] || lData2[lr2][12] || '').toUpperCase();
        if (cleanNisn && lNisn2 === cleanNisn && lUjian2 === idUjian && lAct2.indexOf('SELESAI') !== -1) {
          dupLogRow2 = lr2 + 1;
          break;
        }
      }

      var logRow2 = [
        'LOG-' + new Date().getTime(),
        idUjian,
        payload.siswaId || cleanNisn,
        cleanNisn ? "'" + cleanNisn : '',
        payload.namaSiswa || 'Siswa',
        payload.jenjang || 'SD',
        payload.kelas || 'Kelas 4',
        nowFormatted,
        'SELESAI',
        pelanggaran,
        payload.token || '-',
        '-',
        'SELESAI',
        'Web CBT',
        'Browser',
        'Smart Eval CBT (' + status + ': ' + nilaiAkhir + ')'
      ];

      if (dupLogRow2 > 1) {
        shLog.getRange(dupLogRow2, 1, 1, logRow2.length).setValues([logRow2]);
      } else {
        shLog.appendRow(logRow2);
      }
    }

    return {
      success: true,
      idHasil: idHasil,
      nilaiMentah: nilaiMentah,
      nilaiAkhir: nilaiAkhir,
      penalti: penalti,
      jmlBenar: jmlBenar,
      jmlSalah: jmlSalah,
      jmlKosong: jmlKosong,
      totalSoal: totalSoal,
      status: status,
      predikat: predikat,
      pelanggaran: pelanggaran,
      jawabanDetail: jawabanDetail,
      message: 'Ujian berhasil diselesaikan! Skor Anda: ' + nilaiAkhir + ' (' + status + ')'
    };
  } catch (e) {
    return { success: false, message: 'Gagal mengoreksi jawaban: ' + e.toString() };
  }
}

/**
 * Mengambil Riwayat Hasil Ujian Siswa (Untuk Tampilan Hasil Nilai Siswa)
 */
function getRiwayatUjian(nisn) {
  try {
    var ss = getSpreadsheet();
    var shHasil = ss.getSheetByName('HASIL_UJIAN') || ss.getSheetByName('HASIL');
    if (!shHasil) return [];

    var cleanNisn = String(nisn || '').replace(/^'+/, '').trim();
    var data = shHasil.getDataRange().getValues();
    if (data.length <= 1) return [];

    var cols = data[0].map(function(c) { return String(c || '').trim().toLowerCase(); });
    var idxId = cols.indexOf('hasilujianid') !== -1 ? cols.indexOf('hasilujianid') : 0;
    var idxUjianId = cols.indexOf('ujianid') !== -1 ? cols.indexOf('ujianid') : 1;
    var idxNamaUjian = cols.indexOf('namaujian') !== -1 ? cols.indexOf('namaujian') : 2;
    var idxNisn = cols.indexOf('nisn') !== -1 ? cols.indexOf('nisn') : 4;
    var idxNamaSiswa = cols.indexOf('namasiswa') !== -1 ? cols.indexOf('namasiswa') : 5;
    var idxKelas = cols.indexOf('kelas') !== -1 ? cols.indexOf('kelas') : 6;
    var idxBenar = cols.indexOf('benar') !== -1 ? cols.indexOf('benar') : 7;
    var idxSalah = cols.indexOf('salah') !== -1 ? cols.indexOf('salah') : 8;
    var idxTotal = cols.indexOf('totalsoal') !== -1 ? cols.indexOf('totalsoal') : 9;
    var idxNilai = cols.indexOf('nilai') !== -1 ? cols.indexOf('nilai') : 10;
    var idxStatus = cols.indexOf('statustuntas') !== -1 ? cols.indexOf('statustuntas') : 12;
    var idxWaktu = cols.indexOf('waktuselesai') !== -1 ? cols.indexOf('waktuselesai') : 13;
    var idxDetail = 19;

    var riwayatList = [];
    for (var i = data.length - 1; i >= 1; i--) {
      var row = data[i];
      var rowNisn = String(row[idxNisn] || '').replace(/^'+/, '').trim();
      if (!cleanNisn || rowNisn === cleanNisn) {
        var detailArr = null;
        if (row[idxDetail]) {
          try { detailArr = JSON.parse(row[idxDetail]); } catch (eJ) {}
        }

        var nilaiVal = Number(row[idxNilai] || 0);
        riwayatList.push({
          idHasil: String(row[idxId] || ('HSL-' + i)),
          idUjian: String(row[idxUjianId] || '-'),
          namaUjian: String(row[idxNamaUjian] || 'Ujian Online'),
          mapel: String(row[idxNamaUjian] || 'Mapel'),
          namaSiswa: String(row[idxNamaSiswa] || 'Siswa'),
          nisn: rowNisn,
          kelas: String(row[idxKelas] || '-'),
          benar: Number(row[idxBenar] || 0),
          salah: Number(row[idxSalah] || 0),
          totalSoal: Number(row[idxTotal] || 30),
          nilaiMentah: Number(row[15] || nilaiVal),
          nilaiAkhir: nilaiVal,
          status: String(row[idxStatus] || (nilaiVal >= 75 ? 'LULUS' : 'REMEDIAL')),
          waktuSelesai: String(row[idxWaktu] || '-'),
          jawabanDetail: detailArr
        });
      }
    }

    return riwayatList;
  } catch (err) {
    return [];
  }
}

/**
 * Mengambil Rincian Lembar Jawaban & Pembahasan per Nomor (Koreksi Sah)
 */
function getDetailHasilUjian(idHasil) {
  try {
    var ss = getSpreadsheet();
    var shHasil = ss.getSheetByName('HASIL_UJIAN') || ss.getSheetByName('HASIL');
    if (!shHasil) return { success: false, message: 'Sheet HASIL_UJIAN tidak ditemukan' };

    var data = shHasil.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (String(row[0]).trim() === String(idHasil).trim()) {
        var detailArr = [];
        if (row[19]) {
          try { detailArr = JSON.parse(row[19]); } catch (e) {}
        }

        return {
          success: true,
          idHasil: row[0],
          idUjian: row[1],
          mapel: row[2],
          namaSiswa: row[5],
          nisn: String(row[4] || '').replace(/^'+/, ''),
          kelas: row[6],
          benar: row[7],
          salah: row[8],
          totalSoal: row[9],
          nilaiAkhir: row[10],
          status: row[12],
          waktuSelesai: row[13],
          pelanggaran: row[16] || 0,
          jawabanDetail: detailArr
        };
      }
    }
    return { success: false, message: 'Hasil ujian tidak ditemukan' };
  } catch (err) {
    return { success: false, message: err.toString() };
  }
}

/**
 * Dashboard Guru: Monitoring Hasil Nilai Siswa & Log Pelanggaran Ujian
 */
function GURU_getDashboardData(kelasFilter, mapelFilter) {
  try {
    var ss = getSpreadsheet();
    var shHasil = ss.getSheetByName('HASIL_UJIAN') || ss.getSheetByName('HASIL');
    var shLog = ss.getSheetByName('LOG_UJIAN') || ss.getSheetByName('PELANGGARAN');

    var cleanK = String(kelasFilter || 'ALL').toUpperCase().replace(/[^0-9]/g, '');
    var cleanM = String(mapelFilter || 'ALL').toLowerCase();

    var tabelHasil = [];
    var countMengerjakan = 0;
    var countLulus = 0;
    var countTuntas = 0;
    var countSelesai = 0;
    var countTidakTuntas = 0;
    var countRemedial = 0;

    if (shHasil) {
      var hData = shHasil.getDataRange().getValues();
      for (var h = 1; h < hData.length; h++) {
        var row = hData[h];
        var rowKelas = String(row[6] || '').replace(/[^0-9]/g, '');
        var rowMapel = String(row[2] || '').toLowerCase();

        var matchK = !cleanK || cleanK === 'ALL' || rowKelas === cleanK;
        var matchM = !cleanM || cleanM === 'all' || rowMapel.indexOf(cleanM) !== -1;

        if (matchK && matchM) {
          countMengerjakan++;
          var nilai = Number(row[10] || 0);
          var status = String(row[12] || (nilai >= 75 ? 'LULUS' : 'REMEDIAL')).toUpperCase();

          if (nilai >= 75 || status.indexOf('LULUS') !== -1) {
            countLulus++;
            countTuntas++;
          } else {
            countTidakTuntas++;
            countRemedial++;
          }
          countSelesai++;

          tabelHasil.push({
            idHasil: String(row[0] || ''),
            identitas: String(row[5] || 'Siswa') + ' (' + String(row[4] || '').replace(/^'+/, '') + ')',
            nama: String(row[5] || 'Siswa'),
            nisn: String(row[4] || '').replace(/^'+/, ''),
            mapel: String(row[2] || 'Mapel'),
            kelas: String(row[6] || '-'),
            nilaiAkhir: nilai,
            benar: Number(row[7] || 0),
            salah: Number(row[8] || 0),
            status: status,
            waktuSelesai: String(row[13] || '-')
          });
        }
      }
    }

    var tabelLog = [];
    if (shLog) {
      var lData = shLog.getDataRange().getValues();
      for (var l = lData.length - 1; l >= 1 && tabelLog.length < 30; l--) {
        var lRow = lData[l];
        var lPelanggaran = Number(lRow[7] || lRow[6] || 0);
        if (lPelanggaran > 0 || String(lRow[5] || '').indexOf('Pindah') !== -1) {
          tabelLog.push({
            identitas: String(lRow[2] || lRow[1] || 'Siswa') + ' (' + String(lRow[1] || '').replace(/^'+/, '') + ')',
            kelas: String(lRow[4] || lRow[3] || '-'),
            pelanggaran: (lPelanggaran > 0 ? (lPelanggaran + 'x Pindah Tab') : String(lRow[6] || 'Deteksi Layar')),
            waktu: String(lRow[6] || lRow[7] || '-')
          });
        }
      }
    }

    return {
      statistik: [countMengerjakan, countLulus, countTuntas, countSelesai, countTidakTuntas, countRemedial],
      tabelHasil: tabelHasil,
      tabelLog: tabelLog
    };
  } catch (err) {
    return {
      statistik: [0, 0, 0, 0, 0, 0],
      tabelHasil: [],
      tabelLog: []
    };
  }
}

/**
 * Dashboard Admin: Metrik Ringkasan Terpadu
 */
function getAdminDashboardData(idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { totalSiswaGlobal: 0, siswaAktif: 0, totalUserSiswa: 0, ujianAktif: 0, kelasCount: {} };
    var shSiswa = ss.getSheetByName('SISWA');
    var shBank = ss.getSheetByName('BANK_SOAL');
    var shUsers = ss.getSheetByName('USERS');

    var totalSiswaGlobal = 0;
    var siswaAktif = 0;
    var kelasCount = { 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 10: 0, 11: 0, 12: 0 };

    if (shSiswa) {
      var sData = shSiswa.getDataRange().getValues();
      totalSiswaGlobal = Math.max(0, sData.length - 1);
      if (sData.length > 1) {
        var hS = sData[0];
        var idxStatus = findHeaderIndexCaseInsensitive_(hS, 'Status');
        var idxKelas = findHeaderIndexCaseInsensitive_(hS, 'KelasSaatIni');
        if (idxKelas === -1) idxKelas = findHeaderIndexCaseInsensitive_(hS, 'Kelas');
        for (var s = 1; s < sData.length; s++) {
          var status = idxStatus !== -1 ? String(sData[s][idxStatus] || 'AKTIF').toUpperCase() : 'AKTIF';
          if (status.indexOf('TIDAK') === -1 && status.indexOf('NON') === -1 && status.indexOf('KELUAR') === -1 && status.indexOf('LULUS') === -1 && status.indexOf('PINDAH') === -1) {
            siswaAktif++;
          }
          var kStr = idxKelas !== -1 ? String(sData[s][idxKelas] || '').replace(/[^0-9]/g, '') : '';
          var kNum = parseInt(kStr, 10);
          if (kNum >= 4 && kNum <= 12) {
            kelasCount[kNum] = (kelasCount[kNum] || 0) + 1;
          }
        }
      }
    }

    var totalUserSiswa = shUsers ? Math.max(0, shUsers.getLastRow() - 1) : 0;
    var ujianAktif = shBank ? Math.max(0, shBank.getLastRow() - 1) : 0;

    return {
      totalSiswaGlobal: totalSiswaGlobal,
      siswaAktif: siswaAktif,
      totalUserSiswa: totalUserSiswa,
      ujianAktif: ujianAktif,
      kelasCount: kelasCount
    };
  } catch (err) {
    return { totalSiswaGlobal: 0, siswaAktif: 0, totalUserSiswa: 0, ujianAktif: 0, kelasCount: {} };
  }
}

/**
 * Modul Informasi Keuangan Orang Tua
 */
function SPP_ortuOverview(payload, idOptional) {
  try {
    var ss = getSpreadsheet(idOptional);
    if (!ss) return { siswa: [] };
    var cleanUser = String((payload && payload.username) || '').replace(/^'+/, '').trim();
    var shSiswa = ss.getSheetByName('SISWA');

    var siswaList = [];
    if (shSiswa && cleanUser) {
      var data = shSiswa.getDataRange().getValues();
      if (data.length > 1) {
        var hS = data[0];
        var idxPdkt = findHeaderIndexCaseInsensitive_(hS, 'NoPDKT');
        if (idxPdkt === -1) idxPdkt = 0;
        var idxNisn = findHeaderIndexCaseInsensitive_(hS, 'NISN');
        if (idxNisn === -1) idxNisn = 2;
        var idxNama = findHeaderIndexCaseInsensitive_(hS, 'NamaLengkap');
        if (idxNama === -1) idxNama = findHeaderIndexCaseInsensitive_(hS, 'Nama Lengkap');
        if (idxNama === -1) idxNama = 3;
        var idxKelas = findHeaderIndexCaseInsensitive_(hS, 'KelasSaatIni');
        if (idxKelas === -1) idxKelas = findHeaderIndexCaseInsensitive_(hS, 'Kelas');

        for (var i = 1; i < data.length; i++) {
          var row = data[i];
          var pdktVal = String(row[idxPdkt] || '').replace(/^'+/, '').trim();
          var nisnVal = String(row[idxNisn] || '').replace(/^'+/, '').trim();
          if (pdktVal === cleanUser || nisnVal === cleanUser) {
            siswaList.push({
              id: 'SIS-' + (nisnVal || pdktVal),
              nama: String(row[idxNama] || 'Siswa'),
              nis: nisnVal || pdktVal,
              kelasId: idxKelas !== -1 ? String(row[idxKelas] || '-') : '-'
            });
            break;
          }
        }
      }
    }

    return { siswa: siswaList };
  } catch (err) {
    return { siswa: [] };
  }
}

function catatPelanggaranSiswa(idUjian, nisn, nama, jenjang, kelas, jenisPelanggaran, token) {
  try {
    var ss = getSpreadsheet();
    var sheet = ss.getSheetByName('PELANGGARAN');
    if (sheet) {
      sheet.appendRow([
        'PLG-' + new Date().getTime(),
        idUjian || '-',
        "'" + nisn,
        nama,
        jenjang || '-',
        kelas || '-',
        jenisPelanggaran || 'Pindah Layar',
        formatWaktuSheet(new Date(), 'yyyy-MM-dd HH:mm:ss'),
        token || '-',
        'Deteksi Otomatis Sistem'
      ]);
    }
  } catch (e) {}
}

/**
 * Mengambil dataset MASTER_SILABUS lengkap atau terfilter
 */
function getSilabusMaster(paketFilter, kelasFilter, mapelFilter, idOptional) {
  try {
    var raw = getTableData('MASTER_SILABUS', idOptional);
    if (raw.status !== 'success' || !Array.isArray(raw.data)) {
      return raw;
    }
    var list = raw.data;
    if (paketFilter) {
      list = list.filter(function(r) { return String(r.Jenjang || r.paket || '').toUpperCase() === String(paketFilter).toUpperCase(); });
    }
    if (kelasFilter) {
      list = list.filter(function(r) { return String(r.kelas || r.Kelas || '') === String(kelasFilter); });
    }
    if (mapelFilter) {
      list = list.filter(function(r) { return String(r.NamaMapel || r.mataPelajaran || r.mapel || '').toLowerCase().indexOf(String(mapelFilter).toLowerCase()) !== -1; });
    }
    return { status: 'success', data: list, total: list.length };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  }
}

/**
 * Mengambil dataset KURIKULUM_MODUL lengkap atau terfilter
 */
function getKurikulumModul(paketFilter, kelasFilter, mapelFilter, idOptional) {
  try {
    var raw = getTableData('KURIKULUM_MODUL', idOptional);
    if (raw.status !== 'success' || !Array.isArray(raw.data)) {
      return raw;
    }
    var list = raw.data;
    if (paketFilter) {
      list = list.filter(function(r) { return String(r.Jenjang || r.paket || '').toUpperCase() === String(paketFilter).toUpperCase(); });
    }
    if (kelasFilter) {
      list = list.filter(function(r) { return String(r.kelas || r.Kelas || '') === String(kelasFilter); });
    }
    if (mapelFilter) {
      list = list.filter(function(r) { return String(r.NamaMapel || r.mataPelajaran || r.mapel || '').toLowerCase().indexOf(String(mapelFilter).toLowerCase()) !== -1; });
    }
    return { status: 'success', data: list, total: list.length };
  } catch(e) {
    return { status: 'error', message: e.toString() };
  }
}

function generateInvoiceHtml_(invoiceId, idOptional) {
  var invIdStr = String(invoiceId || '').trim();
  var invRow = null;
  var paymentRows = [];
  var siswaName = '-';
  var kelasName = '-';
  var nopdkt = '-';
  var tglBayar = '-';
  var metode = '-';
  var status = 'LUNAS';
  var total = 0;

  try {
    var invRes = getTableData('INVOICE', idOptional);
    if (invRes && invRes.status === 'success' && Array.isArray(invRes.data)) {
      for (var i = 0; i < invRes.data.length; i++) {
        var row = invRes.data[i];
        var cand = String(row.invoiceId || row.InvoiceID || row.id || '').trim();
        if (cand && cand === invIdStr) {
          invRow = row;
          break;
        }
      }
    }

    var payRes = getTableData('PEMBAYARAN', idOptional);
    if (payRes && payRes.status === 'success' && Array.isArray(payRes.data)) {
      for (var j = 0; j < payRes.data.length; j++) {
        var p = payRes.data[j];
        var pInv = String(p.invoiceId || p.InvoiceID || p.id || '').trim();
        if (pInv && pInv === invIdStr) {
          paymentRows.push(p);
        }
      }
    }

    if (invRow) {
      nopdkt = String(invRow.nopdkt || invRow.NoPDKT || '-');
      siswaName = String(invRow['NAma Siswa'] || invRow.namaSiswa || invRow.namasiswa || '-');
      kelasName = String(invRow.kelasId || invRow.Kelas || '-');
      tglBayar = String(invRow.tglBayar || invRow.Tanggal || '-');
      metode = String(invRow.metode || invRow.Metode || '-');
      status = String(invRow.status || invRow.Status || 'LUNAS');
      total = Number(invRow.total || invRow.Total || 0);
    } else if (paymentRows.length > 0) {
      var first = paymentRows[0];
      nopdkt = String(first.nopdkt || first['Kode PDKT'] || '-');
      siswaName = String(first.namasiswa || first.namaSiswa || '-');
      kelasName = String(first.kelasId || '-');
      tglBayar = String(first.tglBayar || '-');
      metode = String(first.metode || '-');
      for (var k = 0; k < paymentRows.length; k++) {
        total += Number(paymentRows[k].jumlah || 0);
      }
    }
  } catch (e) {}

  var escapeHtml = function(val) {
    return String(val === undefined || val === null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  var rowsHtml = '';
  if (paymentRows.length > 0) {
    for (var m = 0; m < paymentRows.length; m++) {
      var item = paymentRows[m];
      rowsHtml += '<tr>' +
        '<td style="padding:8px;border-bottom:1px solid #e2e8f0;">' + escapeHtml(item.tagihanId || item.id || ('Item #' + (m + 1))) + '</td>' +
        '<td style="padding:8px;border-bottom:1px solid #e2e8f0;">' + escapeHtml(item.catatan || 'Pembayaran Tagihan') + '</td>' +
        '<td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">Rp ' + Number(item.jumlah || 0).toLocaleString('id-ID') + '</td>' +
        '</tr>';
    }
  } else if (invRow) {
    rowsHtml = '<tr>' +
      '<td style="padding:8px;border-bottom:1px solid #e2e8f0;">' + escapeHtml(invIdStr) + '</td>' +
      '<td style="padding:8px;border-bottom:1px solid #e2e8f0;">Pembayaran Administrasi Sekolah</td>' +
      '<td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">Rp ' + total.toLocaleString('id-ID') + '</td>' +
      '</tr>';
  } else {
    rowsHtml = '<tr><td colspan="3" style="padding:16px;text-align:center;color:#64748b;">Data invoice tidak ditemukan di Google Spreadsheet.</td></tr>';
  }

  return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Kwitansi ' + escapeHtml(invIdStr) + '</title></head>' +
    '<body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;">' +
    '<div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:16px;margin-bottom:20px;">' +
    '<div><h2 style="margin:0;font-size:20px;">KWITANSI PEMBAYARAN RESMI</h2>' +
    '<p style="margin:4px 0 0;color:#475569;font-size:13px;">Rombel KTCT Tambora</p></div>' +
    '<div style="text-align:right;font-size:13px;"><strong>No. Invoice: ' + escapeHtml(invIdStr) + '</strong><br>' +
    '<span>Status: ' + escapeHtml(status) + '</span></div></div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:20px;font-size:13px;">' +
    '<div><strong>Nama Siswa:</strong> ' + escapeHtml(siswaName) + '<br><strong>No. PDKT:</strong> ' + escapeHtml(nopdkt) + '</div>' +
    '<div style="text-align:right;"><strong>Kelas:</strong> ' + escapeHtml(kelasName) + '<br><strong>Tanggal:</strong> ' + escapeHtml(tglBayar) + ' (' + escapeHtml(metode) + ')</div>' +
    '</div>' +
    '<table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:20px;">' +
    '<thead><tr style="background:#f1f5f9;text-align:left;"><th style="padding:8px;">Referensi</th><th style="padding:8px;">Keterangan</th><th style="padding:8px;text-align:right;">Nominal</th></tr></thead>' +
    '<tbody>' + rowsHtml + '</tbody></table>' +
    '<div style="text-align:right;font-size:16px;font-weight:700;padding-top:12px;border-top:2px solid #0f172a;">Total: Rp ' + total.toLocaleString('id-ID') + '</div>' +
    '<div style="margin-top:20px;text-align:center;"><button onclick="window.print()" style="background:#0f172a;color:#fff;border:none;padding:10px 20px;border-radius:8px;cursor:pointer;font-weight:600;">Cetak Kwitansi</button></div>' +
    '</div></body></html>';
}

