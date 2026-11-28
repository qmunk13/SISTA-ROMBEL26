/**
 * clearAllPersistentStorage.ts
 * Utilitas untuk membersihkan secara paksa semua data lokal lama, cache mock/dummy,
 * serta penyimpanan lokal aplikasi (localStorage, sessionStorage, IndexedDB, MemoryStore)
 * agar sistem beroperasi 100% murni menggunakan data riil dari Google Spreadsheet.
 */
import { db } from '../data/db';
import { idbClear } from '../data/idbStorage';

export async function clearAllPersistentStorage(): Promise<boolean> {
  if (typeof window === 'undefined') return true;

  try {
    // 0. Bersihkan memori internal Map (memoryStore) SEBELUM operasi async agar tidak terjadi race condition dengan boot sync
    db.clearAll();

    // 1. Simpan konfigurasi, sesi login, & preferensi tampilan pengguna yang wajib dipertahankan
    const gasUrl = localStorage.getItem('erp_gas_url') || localStorage.getItem('ERP_gas_script_url') || localStorage.getItem('sista_gas_url');
    const gasScriptUrl = localStorage.getItem('ERP_gas_script_url');
    const isAuth = localStorage.getItem('sista_is_authenticated') || sessionStorage.getItem('sista_is_authenticated');
    const authUser = localStorage.getItem('authenticated_user') || sessionStorage.getItem('authenticated_user');
    const currentUserSession = localStorage.getItem('current_user_session') || sessionStorage.getItem('current_user_session');
    const activeRole = localStorage.getItem('current_active_role_id') || sessionStorage.getItem('current_active_role_id');
    const activePortal = localStorage.getItem('ERP_active_portal') || sessionStorage.getItem('ERP_active_portal');
    const activeTab = sessionStorage.getItem('ERP_active_tab') || localStorage.getItem('ERP_active_tab');
    const sidebarCollapsed = localStorage.getItem('ERP_sidebar_collapsed');
    const wideMode = localStorage.getItem('ERP_wide_mode');
    const activeStudentId = localStorage.getItem('portal_active_student_id') || sessionStorage.getItem('portal_active_student_id');
    const authStudentId = localStorage.getItem('current_auth_student_id') || sessionStorage.getItem('current_auth_student_id');
    const parentStudentId = localStorage.getItem('portal_parent_student_id') || sessionStorage.getItem('portal_parent_student_id');
    const ktctSession = localStorage.getItem('KTCT_CURRENT_SESSION_V1') || sessionStorage.getItem('KTCT_CURRENT_SESSION_V1');
    const autoSyncPref = localStorage.getItem('erp_auto_sync_enabled');
    const erpSettings = localStorage.getItem('erp_settings');

    // 2. Hapus seluruh data operasional di localStorage
    localStorage.clear();

    // 3. Kembalikan URL GAS, sesi, konfigurasi server, dan preferensi UI
    if (gasUrl) {
      localStorage.setItem('erp_gas_url', gasUrl);
      localStorage.setItem('sista_gas_url', gasUrl);
    }
    if (gasScriptUrl) localStorage.setItem('ERP_gas_script_url', gasScriptUrl);
    if (isAuth) localStorage.setItem('sista_is_authenticated', isAuth);
    if (authUser) localStorage.setItem('authenticated_user', authUser);
    if (currentUserSession) localStorage.setItem('current_user_session', currentUserSession);
    if (activeRole) localStorage.setItem('current_active_role_id', activeRole);
    if (activePortal) localStorage.setItem('ERP_active_portal', activePortal);
    if (activeTab) localStorage.setItem('ERP_active_tab', activeTab);
    if (sidebarCollapsed !== null) localStorage.setItem('ERP_sidebar_collapsed', sidebarCollapsed);
    if (wideMode !== null) localStorage.setItem('ERP_wide_mode', wideMode);
    if (activeStudentId) localStorage.setItem('portal_active_student_id', activeStudentId);
    if (authStudentId) localStorage.setItem('current_auth_student_id', authStudentId);
    if (parentStudentId) localStorage.setItem('portal_parent_student_id', parentStudentId);
    if (ktctSession) localStorage.setItem('KTCT_CURRENT_SESSION_V1', ktctSession);
    if (autoSyncPref !== null) localStorage.setItem('erp_auto_sync_enabled', autoSyncPref);
    if (erpSettings) localStorage.setItem('erp_settings', erpSettings);

    // 4. Hapus seluruh data di sessionStorage kecuali sesi login & tab aktif
    try {
      sessionStorage.clear();
      if (isAuth) sessionStorage.setItem('sista_is_authenticated', isAuth);
      if (authUser) sessionStorage.setItem('authenticated_user', authUser);
      if (currentUserSession) sessionStorage.setItem('current_user_session', currentUserSession);
      if (activeRole) sessionStorage.setItem('current_active_role_id', activeRole);
      if (activePortal) sessionStorage.setItem('ERP_active_portal', activePortal);
      if (activeTab) sessionStorage.setItem('ERP_active_tab', activeTab);
      if (activeStudentId) sessionStorage.setItem('portal_active_student_id', activeStudentId);
      if (authStudentId) sessionStorage.setItem('current_auth_student_id', authStudentId);
      if (parentStudentId) sessionStorage.setItem('portal_parent_student_id', parentStudentId);
      if (ktctSession) sessionStorage.setItem('KTCT_CURRENT_SESSION_V1', ktctSession);
    } catch {}

    // 5. Set flag pembersihan pure spreadsheet & hapus flag blokir keuangan
    localStorage.removeItem('erp_keuangan_cleared');
    localStorage.removeItem('erp_lock_official_tagihan_count');
    localStorage.setItem('erp_pure_spreadsheet_source_v5_clean', 'true');

    // 6. Hapus seluruh data di IndexedDB internal dan daftar DB browser (async di background)
    await idbClear().catch(() => {});
    if (window.indexedDB && window.indexedDB.databases) {
      try {
        const dbs = await window.indexedDB.databases();
        for (const dbInfo of dbs) {
          if (dbInfo.name) {
            window.indexedDB.deleteDatabase(dbInfo.name);
          }
        }
      } catch (idbErr) {
        console.warn('IndexedDB database clearance notice:', idbErr);
      }
    }

    // 7. Beri tahu seluruh komponen UI bahwa data lokal telah dibersihkan
    window.dispatchEvent(new CustomEvent('erp-db-cleared'));
    window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'all', skipPush: true } }));

    return true;
  } catch (err) {
    console.error('Failed to clear persistent storage:', err);
    return false;
  }
}
