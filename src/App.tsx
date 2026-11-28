import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { 
  Home, Database, ClipboardList, GraduationCap, Laptop, CheckSquare, 
  CreditCard, ShieldAlert, Package, FileText, BarChart, Archive, 
  Settings as SettingsIcon, Menu, X, LogOut, RefreshCw, Globe,
  LayoutGrid, Search, Shield, UserCheck, ArrowLeft,
  BookOpen, Smartphone, Trophy, Newspaper, Library,
  Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, FileSpreadsheet, ShieldCheck
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from './lib/utils';
import { db } from './data/db';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Footer from './components/common/Footer';
import PenilaianNonDapodikPage from './pages/PenilaianNonDapodikPage';
const PublicPortal = lazyWithRetry(() => import('./pages/PublicPortal'));
const AkademikPage = lazyWithRetry(() => import('./pages/AkademikPage'));
const KeuanganPage = lazyWithRetry(() => import('./pages/KeuanganPage'));
const MasterDataPage = lazyWithRetry(() => import('./pages/MasterDataPage'));

// Resilient lazy loader with auto-retry and chunk failure recovery
function lazyWithRetry<T extends React.ComponentType<any>>(
  componentImport: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await componentImport();
    } catch (error: any) {
      console.warn('Lazy module import attempt 1 failed, retrying in 500ms...', error);
      await new Promise(resolve => setTimeout(resolve, 500));
      try {
        return await componentImport();
      } catch (retryError: any) {
        console.warn('Lazy module import attempt 2 failed, retrying in 1200ms...', retryError);
        await new Promise(resolve => setTimeout(resolve, 1200));
        try {
          return await componentImport();
        } catch (finalError: any) {
          console.error('Dynamic import failed after 3 attempts. Auto-recovering...', finalError);
          const retryKey = 'last_dynamic_import_retry';
          const now = Date.now();
          const lastRetry = Number(sessionStorage.getItem(retryKey) || 0);
          if (now - lastRetry > 8000) {
            sessionStorage.setItem(retryKey, String(now));
            window.location.reload();
          }
          throw finalError;
        }
      }
    }
  });
}

const SpmbPage = lazyWithRetry(() => import('./pages/SpmbPage'));
const UjianCbtPage = lazyWithRetry(() => import('./pages/UjianCbtPage'));
const PenugasanPage = lazyWithRetry(() => import('./pages/PenugasanPage'));
const SilabusMateriPage = lazyWithRetry(() => import('./pages/SilabusMateriPage'));
const PortalSpmbApplicant = lazyWithRetry(() => import('./pages/PortalSpmbApplicant'));
const PortalSiswa = lazyWithRetry(() => import('./pages/PortalSiswa'));
const PortalOrangTua = lazyWithRetry(() => import('./pages/PortalOrangTua'));
const PerpustakaanPage = lazyWithRetry(() => import('./pages/PerpustakaanPage'));
const InventarisPage = lazyWithRetry(() => import('./pages/InventarisPage'));
const PengaturanPage = lazyWithRetry(() => import('./pages/PengaturanPage'));
const EkskulPage = lazyWithRetry(() => import('./pages/EkskulPage'));
const DokumenSuratPage = lazyWithRetry(() => import('./pages/DokumenSuratPage'));
const WhatsAppPage = lazyWithRetry(() => import('./pages/WhatsAppPage'));
const MadingBeritaPage = lazyWithRetry(() => import('./pages/MadingBeritaPage'));
const RiwayatArsipPage = lazyWithRetry(() => import('./pages/RiwayatArsipPage'));
const BkPage = lazyWithRetry(() => import('./pages/BkPage'));
const LaporanSiswaPage = lazyWithRetry(() => import('./pages/LaporanSiswaPage'));

import EnterpriseSidebar from './components/navigation/EnterpriseSidebar';
const AntrianLoketModule = lazyWithRetry(() => import('./components/modules/AntrianLoketModule'));
const BelSekolahModule = lazyWithRetry(() => import('./components/modules/BelSekolahModule'));
const GameEdukatifModule = lazyWithRetry(() => import('./components/modules/GameEdukatifModule'));
const AlatPembelajaranModule = lazyWithRetry(() => import('./components/modules/AlatPembelajaranModule'));
const EVotingOsisModule = lazyWithRetry(() => import('./components/modules/EVotingOsisModule'));
const BukuAdministrasiModule = lazyWithRetry(() => import('./components/modules/BukuAdministrasiModule'));
const LayananSosialYatimModule = lazyWithRetry(() => import('./components/modules/LayananSosialYatimModule'));
const GuruPintarModule = lazyWithRetry(() => import('./components/modules/GuruPintarModule'));
const KahootCloneModule = lazyWithRetry(() => import('./components/modules/KahootCloneModule'));
const SiberikaModuleView = lazyWithRetry(() => import('./components/modules/SiberikaModuleView'));
const JadwalPiketModule = lazyWithRetry(() => import('./components/modules/JadwalPiketModule'));
const ELearningModule = lazyWithRetry(() => import('./components/modules/ELearningModule'));
const KesiswaanModule = lazyWithRetry(() => import('./components/modules/KesiswaanModule'));
const WebsiteSekolahModule = lazyWithRetry(() => import('./components/modules/WebsiteSekolahModule'));
const BackupHapusDataModule = lazyWithRetry(() => import('./components/modules/BackupHapusDataModule'));
import { SIBERIKA_ALL_35_MENUS, SIBERIKA_ALL_53_MENUS } from './data/siberikaMenuData';
const SmartPlotingView = lazyWithRetry(() => import('./components/akademik/SmartPlotingView').then((m) => ({ default: m.SmartPlotingView })));
const LaporanDapodikView = lazyWithRetry(() => import('./components/laporan/LaporanDapodikView').then((m) => ({ default: m.LaporanDapodikView })));
const SmartSheetAuditor = lazyWithRetry(() => import('./components/audit/SmartSheetAuditor'));
import { useStore } from './store';
import { fetchFromGAS } from './lib/api';
import { useActiveRole } from './lib/permissions';
import { ALL_32_ROLES } from './data/rolesData';
import VercelEnvModal from './components/common/VercelEnvModal';
import SpreadsheetMasterHubModal from './components/common/SpreadsheetMasterHubModal';
const StrukturOrganisasiView = lazyWithRetry(() => import('./components/modules/StrukturOrganisasiView'));
import { autoSyncEngine } from './data/autoSyncEngine';
import { syncCoreSpreadsheetData } from './utils/coreDataSync';
import { saveStoredGasUrl } from './utils/gasSync';
import { normalizeProductionGasUrl } from './data/config';

type TabType = string;

function App() {
  const { isAuthenticated, logout, settings, setSettings, students, teachers, setStudents, setTeachers, lastSyncedAt, isSyncingGlobal, setLastSyncedAt, setIsSyncingGlobal } = useStore();
  const { role: currentRole, switchRole, canAccess } = useActiveRole();
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    try {
      const savedTab = sessionStorage.getItem('ERP_active_tab') || localStorage.getItem('ERP_active_tab');
      if (savedTab) return savedTab as TabType;
    } catch {}
    return 'dashboard';
  });
  const [activeSubTab, setActiveSubTab] = useState<string>('');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isAllAppsSheetOpen, setIsAllAppsSheetOpen] = useState(false);
  const [isSpreadsheetHubOpen, setIsSpreadsheetHubOpen] = useState(false);
  const [mobileMenuSearch, setMobileMenuSearch] = useState('');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('ERP_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isWideMode, setIsWideMode] = useState(() => {
    try {
      return localStorage.getItem('ERP_wide_mode') !== 'false';
    } catch {
      return true;
    }
  });
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [unauthView, setUnauthView] = useState<'portal' | 'login'>('portal');
  const [portalMode, setPortalMode] = useState<'public' | 'spmb-applicant' | 'erp'>(() => {
    try {
      const isAuth = typeof window !== 'undefined' && (
        localStorage.getItem('sista_is_authenticated') === 'true' ||
        sessionStorage.getItem('sista_is_authenticated') === 'true' ||
        !!(sessionStorage.getItem('authenticated_user') || localStorage.getItem('authenticated_user'))
      );
      const saved = sessionStorage.getItem('ERP_active_portal') || localStorage.getItem('ERP_active_portal');
      if (saved === 'spmb-applicant') return 'spmb-applicant';
      if (isAuth) return 'erp';
      if (saved === 'public') return 'public';
      if (saved === 'erp') return 'erp';
      return isAuth ? 'erp' : 'public';
    } catch {}
    return 'public';
  });
  const [selectedApplicantRegCode, setSelectedApplicantRegCode] = useState<string>('');
  const [showPublicPenilaian, setShowPublicPenilaian] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const path = window.location.pathname.toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const qPage = (params.get('page') || params.get('form') || '').toLowerCase().trim();
      const gasPage = String((window as any).__GAS_INITIAL_PAGE__ || '').toLowerCase().trim();
      const hash = window.location.hash.toLowerCase();
      return (
        path === '/penilaian-non-dapodik' ||
        path.endsWith('/penilaian-non-dapodik') ||
        qPage === 'penilaian-non-dapodik' ||
        gasPage === 'penilaian-non-dapodik' ||
        hash.includes('penilaian-non-dapodik')
      );
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('ERP_active_portal', portalMode);
      localStorage.setItem('ERP_active_portal', portalMode);
    } catch {}
  }, [portalMode]);

  useEffect(() => {
    try {
      sessionStorage.setItem('ERP_active_tab', activeTab);
      localStorage.setItem('ERP_active_tab', activeTab);
    } catch {}
  }, [activeTab]);

  useEffect(() => {
    if (isAuthenticated && portalMode === 'public') {
      setPortalMode('erp');
    }
  }, [isAuthenticated, portalMode]);

  useEffect(() => {
    try {
      localStorage.setItem('ERP_sidebar_collapsed', String(isSidebarCollapsed));
    } catch {}
  }, [isSidebarCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem('ERP_wide_mode', String(isWideMode));
    } catch {}
  }, [isWideMode]);

  const mainContentRef = useRef<HTMLDivElement>(null);

  const navigateToTab = useCallback((tab: TabType, subTab?: string) => {
    setActiveTab(tab);
    setActiveSubTab(subTab || '');
    setIsMobileMenuOpen(false);
    setIsAllAppsSheetOpen(false);
    // Instant focus & scroll to the very top of page
    if (mainContentRef.current) {
      mainContentRef.current.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, []);

  // Ensure scroll to top whenever activeTab changes
  useEffect(() => {
    if (mainContentRef.current) {
      mainContentRef.current.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [activeTab]);

  // Global event listener for internal tab navigation
  useEffect(() => {
    const handleNavigate = (e: any) => {
      if (e.detail?.tab) {
        navigateToTab(e.detail.tab as TabType);
      }
    };
    window.addEventListener('erp-navigate', handleNavigate);
    return () => window.removeEventListener('erp-navigate', handleNavigate);
  }, [navigateToTab]);

  // Load settings from server on mount & Initialize AutoSync Engine
  useEffect(() => {
    let isMounted = true;

    const loadServerSettings = async (retryCount = 0) => {
      try {
        const response = await fetch('/api/settings');
        if (response.ok) {
          const serverSettings = await response.json();
          const effectiveUrl = normalizeProductionGasUrl(serverSettings?.scriptUrl || serverSettings?.gasUrl || '');
          if (isMounted && serverSettings && effectiveUrl) {
            if (serverSettings.kbmEffectiveDaysMonthly && !db.isCanonKeyExplicitlySet('kbm_effective_days_monthly')) {
              db.set('kbm_effective_days_monthly', serverSettings.kbmEffectiveDaysMonthly, { skipPush: true, silentEvent: true });
              try { localStorage.setItem('kbm_effective_days_monthly', JSON.stringify(serverSettings.kbmEffectiveDaysMonthly)); } catch {}
            }
            if (serverSettings.kbmMeetingDatesMonthly && !db.isCanonKeyExplicitlySet('kbm_meeting_dates_monthly')) {
              db.set('kbm_meeting_dates_monthly', serverSettings.kbmMeetingDatesMonthly, { skipPush: true, silentEvent: true });
              try { localStorage.setItem('kbm_meeting_dates_monthly', JSON.stringify(serverSettings.kbmMeetingDatesMonthly)); } catch {}
            }
            if (serverSettings.kbmReferenceAllMonths && !db.isCanonKeyExplicitlySet('kbm_reference_all_months')) {
              db.set('kbm_reference_all_months', serverSettings.kbmReferenceAllMonths, { skipPush: true, silentEvent: true });
              try { localStorage.setItem('sista_kbm_reference_all_months', JSON.stringify(serverSettings.kbmReferenceAllMonths)); } catch {}
            }
            setSettings({
              ...useStore.getState().settings,
              ...serverSettings,
              scriptUrl: effectiveUrl,
              gasUrl: effectiveUrl
            });
            saveStoredGasUrl(effectiveUrl);
            window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_effective_days_monthly', skipPush: true } }));
            window.dispatchEvent(new CustomEvent('erp-db-updated', { detail: { key: 'kbm_meeting_dates_monthly', skipPush: true } }));
          }
        }
      } catch (e: any) {
        // Server endpoint may briefly be starting or unreachable; retry quietly up to 2 times
        if (retryCount < 2) {
          setTimeout(() => {
            if (isMounted) {
              loadServerSettings(retryCount + 1);
            }
          }, 1500 * (retryCount + 1));
        } else {
          // Graceful fallback to default/local settings without throwing an error
          console.info("Using local configuration settings (server settings sync deferred).");
        }
      }
    };

    const isGasIframeHost =
      typeof window !== 'undefined' &&
      (Boolean((window as any).google?.script?.run) ||
        window.location.hostname.includes('googleusercontent.com') ||
        window.location.hostname.includes('script.google.com'));

    if (!isGasIframeHost) {
      loadServerSettings();
    } else if ((window as any).__GAS_WEBAPP_URL__) {
      const gasWebUrl = normalizeProductionGasUrl(String((window as any).__GAS_WEBAPP_URL__));
      if (gasWebUrl) {
        saveStoredGasUrl(gasWebUrl);
      }
    }

    // Start autoSyncEngine to monitor all database mutations
    autoSyncEngine.init();

    // Immediately fetch core real data from Google Spreadsheet & pull all sheets (reusing fresh cache without redundant force storms)
    syncCoreSpreadsheetData({ force: true })
      .then(() => autoSyncEngine.pullAndApplyAllSheets({ silent: true, force: false }))
      .catch(() => {});

    // Listen for autoSyncEngine events
    const handleAutoSyncUpdate = (e: any) => {
      if (e.detail) {
        const { state, lastSyncedAt: syncedTime } = e.detail;
        if (state === 'syncing') {
          setIsSyncingGlobal(true);
        } else {
          setIsSyncingGlobal(false);
          if (syncedTime) {
            setLastSyncedAt(syncedTime);
          }
        }
      }
    };

    const handleSwitchTab = (e: any) => {
      if (e.detail) {
        navigateToTab(e.detail as TabType);
      }
    };

    const handleErpNavigateTab = (e: any) => {
      if (e.detail) {
        if (typeof e.detail === 'string') {
          navigateToTab(e.detail as TabType);
        } else if (e.detail.tab) {
          navigateToTab(e.detail.tab, e.detail.subTab);
        }
      }
    };

    const handleOpenSpreadsheetHub = () => {
      setIsSpreadsheetHubOpen(true);
    };

    window.addEventListener('erp-auto-sync-status', handleAutoSyncUpdate);
    window.addEventListener('switch-erp-tab', handleSwitchTab);
    window.addEventListener('ERP_navigate_tab', handleErpNavigateTab);
    window.addEventListener('open-spreadsheet-hub', handleOpenSpreadsheetHub);
    return () => {
      isMounted = false;
      window.removeEventListener('erp-auto-sync-status', handleAutoSyncUpdate);
      window.removeEventListener('switch-erp-tab', handleSwitchTab);
      window.removeEventListener('ERP_navigate_tab', handleErpNavigateTab);
      window.removeEventListener('open-spreadsheet-hub', handleOpenSpreadsheetHub);
    };
  }, [setSettings, setIsSyncingGlobal, setLastSyncedAt, navigateToTab]);

  // Initial background sync check on login (respects 5-min freshness cache to avoid duplicate startup/login storms)
  useEffect(() => {
    if (!isAuthenticated) return;

    syncCoreSpreadsheetData({ force: false })
      .then(() => autoSyncEngine.pullAndApplyAllSheets({ silent: true, force: false }))
      .catch(() => {});

    return () => {};
  }, [isAuthenticated, settings.scriptUrl]);

  // Auto-switch tab if current tab is not accessible for the active role
  useEffect(() => {
    if (isAuthenticated) {
      if (currentRole.id === 'RL-026' || currentRole.id === 'RL-027') {
        return;
      }
      if (!canAccess(activeTab)) {
        const targetTab = (currentRole.defaultLandingTab && canAccess(currentRole.defaultLandingTab as TabType))
          ? (currentRole.defaultLandingTab as TabType)
          : ((currentRole.allowedTabs.find(t => canAccess(t as TabType)) || 'dashboard') as TabType);
        setActiveTab(targetTab);
      }
    }
  }, [currentRole.id, isAuthenticated]);

  // Public / Direct Evaluation Route (Tanpa Login, juga bisa dibuka dari Sidebar, Portal Publik & Login)
  useEffect(() => {
    const syncUrlPenilaian = () => {
      try {
        const path = window.location.pathname.toLowerCase();
        const params = new URLSearchParams(window.location.search);
        const qPage = (params.get('page') || params.get('form') || params.get('tab') || '').toLowerCase().trim();
        const gasPage = String((window as any).__GAS_INITIAL_PAGE__ || '').toLowerCase().trim();
        const hash = window.location.hash.toLowerCase();
        if (
          path === '/penilaian-non-dapodik' ||
          path.endsWith('/penilaian-non-dapodik') ||
          qPage === 'penilaian-non-dapodik' ||
          gasPage === 'penilaian-non-dapodik' ||
          hash.includes('penilaian-non-dapodik')
        ) {
          setShowPublicPenilaian(true);
        }
      } catch {}
    };

    syncUrlPenilaian();

    // Support Google Apps Script HtmlService top-frame URL parameters via google.script.url.getLocation
    try {
      const gasUrlApi = (window as any).google?.script?.url;
      if (gasUrlApi && typeof gasUrlApi.getLocation === 'function') {
        gasUrlApi.getLocation((loc: any) => {
          try {
            const p = loc?.parameter || {};
            const ps = loc?.parameters || {};
            const pageVal = String(
              p.page ||
                p.form ||
                p.tab ||
                (Array.isArray(ps.page) ? ps.page[0] : '') ||
                (Array.isArray(ps.form) ? ps.form[0] : '') ||
                ''
            )
              .toLowerCase()
              .trim();
            const locHash = String(loc?.hash || '').toLowerCase();
            if (pageVal === 'penilaian-non-dapodik' || locHash.includes('penilaian-non-dapodik')) {
              setShowPublicPenilaian(true);
            }
          } catch {}
        });
      }
    } catch {}

    window.addEventListener('hashchange', syncUrlPenilaian);
    window.addEventListener('popstate', syncUrlPenilaian);
    return () => {
      window.removeEventListener('hashchange', syncUrlPenilaian);
      window.removeEventListener('popstate', syncUrlPenilaian);
    };
  }, []);

  const clearPenilaianUrlIfPresent = () => {
    try {
      const url = new URL(window.location.href);
      let changed = false;
      if (url.searchParams.get('page')?.toLowerCase() === 'penilaian-non-dapodik') {
        url.searchParams.delete('page');
        changed = true;
      }
      if (url.searchParams.get('form')?.toLowerCase() === 'penilaian-non-dapodik') {
        url.searchParams.delete('form');
        changed = true;
      }
      if (url.hash.toLowerCase().includes('penilaian-non-dapodik')) {
        url.hash = '';
        changed = true;
      }
      if (url.pathname.toLowerCase().endsWith('/penilaian-non-dapodik')) {
        url.pathname = '/';
        changed = true;
      }
      if (changed) {
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {}
  };

  if (showPublicPenilaian) {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300 text-sm font-semibold">Memuat Formulir Penilaian Non-Dapodik...</div>}>
        <PenilaianNonDapodikPage
          onBack={() => {
            clearPenilaianUrlIfPresent();
            setShowPublicPenilaian(false);
          }}
          onOpenLogin={() => {
            clearPenilaianUrlIfPresent();
            setShowPublicPenilaian(false);
            setPortalMode('erp');
            setUnauthView('login');
          }}
        />
      </Suspense>
    );
  }

  // Three-Portal Router Resolution
  if (portalMode === 'spmb-applicant') {
    return (
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300 text-sm font-semibold">Memuat Portal SPMB...</div>}>
        <PortalSpmbApplicant
          initialRegCode={selectedApplicantRegCode}
          onBackToPublic={() => setPortalMode('public')}
          onOpenErpLogin={() => {
            setPortalMode('erp');
            setUnauthView('login');
          }}
        />
      </Suspense>
    );
  }

  if (!isAuthenticated) {
    if (unauthView === 'login' || portalMode === 'erp') {
      return (
        <Login 
          onOpenPublicPortal={() => {
            setPortalMode('public');
            setUnauthView('portal');
          }}
        />
      );
    }
    return (
      <PublicPortal 
        onOpenLogin={() => {
          setPortalMode('erp');
          setUnauthView('login');
        }} 
        onOpenSpmbPortal={(regCode) => {
          setSelectedApplicantRegCode(regCode || '');
          setPortalMode('spmb-applicant');
        }}
        onLogin={() => {
          useStore.getState().login();
          setPortalMode('erp');
        }}
      />
    );
  }

  const displayName = settings.appName || settings.schoolName || 'SISTA ROMBEL';

  const handleLogout = () => {
    setShowLogoutConfirm(true);
  };

  const handleConfirmLogout = () => {
    setShowLogoutConfirm(false);
    setIsLoggingOut(true);
    try {
      sessionStorage.removeItem('portal_active_student_id');
      sessionStorage.removeItem('current_auth_student_id');
      sessionStorage.removeItem('portal_parent_student_id');
      sessionStorage.removeItem('authenticated_user');
      sessionStorage.removeItem('current_user_session');
      sessionStorage.removeItem('sista_is_authenticated');
      sessionStorage.removeItem('current_active_role_id');
      sessionStorage.removeItem('ERP_active_tab');

      localStorage.removeItem('portal_active_student_id');
      localStorage.removeItem('current_auth_student_id');
      localStorage.removeItem('portal_parent_student_id');
      localStorage.removeItem('authenticated_user');
      localStorage.removeItem('current_user_session');
      localStorage.removeItem('sista_is_authenticated');
      localStorage.removeItem('current_active_role_id');
      localStorage.removeItem('ERP_active_tab');

      sessionStorage.setItem('ERP_active_portal', 'public');
      localStorage.setItem('ERP_active_portal', 'public');
    } catch {}
    setTimeout(() => {
      setIsLoggingOut(false);
      logout();
      setPortalMode('public');
      setUnauthView('portal');
    }, 700);
  };

  const renderLogoutConfirmModal = () => (
    <div className="fixed inset-0 z-[9999] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
      <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-6 border border-slate-100 text-center space-y-6 animate-in zoom-in-95">
        <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto border border-rose-100">
          <LogOut size={28} />
        </div>
        <div>
          <h3 className="text-xl font-extrabold text-slate-900">Konfirmasi Keluar</h3>
          <p className="text-slate-500 text-xs mt-1">Apakah Anda yakin ingin keluar dari aplikasi dan mengakhiri sesi?</p>
        </div>
        <div className="flex gap-3">
          <button 
            type="button" 
            onClick={() => setShowLogoutConfirm(false)}
            className="flex-1 py-3 border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-50 font-bold text-xs transition cursor-pointer"
          >
            Batal
          </button>
          <button 
            type="button" 
            onClick={handleConfirmLogout}
            className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs shadow-md transition cursor-pointer"
          >
            Ya, Keluar
          </button>
        </div>
      </div>
    </div>
  );

  // DEDICATED STUDENT PORTAL VIEW (ROLE RL-026) - Full-bleed SISTA ROMBEL Responsive Shell
  if (currentRole.id === 'RL-026') {
    const authStudentId = typeof window !== 'undefined' && window.sessionStorage
      ? (sessionStorage.getItem('portal_active_student_id') || sessionStorage.getItem('current_auth_student_id') || undefined)
      : undefined;
    return (
      <div className="min-h-screen bg-[#eef5fc] text-slate-900 flex flex-col font-sans selection:bg-sky-500 selection:text-white overflow-x-clip">
        {isLoggingOut && (
          <div className="fixed inset-0 z-[9999] bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center px-4">
            <div className="w-12 h-12 border-4 border-sky-300 border-t-blue-600 rounded-full animate-spin mb-4" />
            <p className="text-white font-bold text-sm text-center">Sedang keluar dari sesi siswa...</p>
          </div>
        )}

        <PortalSiswa studentOverrideId={authStudentId} isLockedStudent={true} onLogout={handleLogout} />

        {/* Logout Confirm */}
        {showLogoutConfirm && renderLogoutConfirmModal()}
      </div>
    );
  }

  // DEDICATED PARENT PORTAL VIEW (ROLE RL-027) - Mobile-friendly clean light wrapper
  if (currentRole.id === 'RL-027') {
    return (
      <div className="min-h-screen bg-[#f2f6fc] text-slate-900 flex flex-col font-sans selection:bg-amber-500 selection:text-white overflow-x-clip">
        {isLoggingOut && (
          <div className="fixed inset-0 z-[9999] bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center px-4">
            <div className="w-12 h-12 border-4 border-amber-300 border-t-amber-600 rounded-full animate-spin mb-4" />
            <p className="text-white font-bold text-sm text-center">Sedang keluar dari sesi orang tua...</p>
          </div>
        )}

        {/* Parent Top App Bar - Compact on Mobile */}
        <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-xl border-b border-sky-100 px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#0b3c7d] flex items-center justify-center shadow-xs overflow-hidden shrink-0 border border-sky-200">
              <img
                src={settings.schoolLogoUrl || '/logo-rombel.png'}
                alt="Logo SISTA ROMBEL"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                className="w-full h-full object-cover bg-white"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="font-extrabold text-xs sm:text-base tracking-tight text-[#0b2a5b] truncate">
                  {displayName}
                </h1>
                <span className="hidden sm:inline-block text-[10px] font-extrabold uppercase px-2 py-0.5 bg-amber-100 text-amber-800 border border-amber-200 rounded-full shrink-0">
                  Portal Wali Murid
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium truncate">
                SISTA ROMBEL • Monitoring Prestasi &amp; Administrasi
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleLogout}
              className="min-h-[38px] px-3 py-1.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 border border-rose-200 cursor-pointer"
              title="Keluar Sesi Orang Tua"
            >
              <LogOut size={14} />
              <span>Keluar</span>
            </button>
          </div>
        </header>

        {/* Parent Content */}
        <main className="flex-1 p-2.5 sm:p-5 lg:p-8 max-w-7xl w-full mx-auto">
          <PortalOrangTua isLockedParent={true} onLogout={handleLogout} />
        </main>

        {/* Logout Confirm */}
        {showLogoutConfirm && renderLogoutConfirmModal()}
      </div>
    );
  }

  const tabs = [
    { id: 'dashboard', label: 'Dashboard Utama', icon: Home, color: 'text-blue-500', activeBg: 'bg-blue-600 text-white', iconBg: 'bg-blue-50 text-blue-600' },
    { id: 'master-data', label: 'Master Data', icon: Database, color: 'text-indigo-500', activeBg: 'bg-indigo-600 text-white', iconBg: 'bg-indigo-50 text-indigo-600' },
    { id: 'spmb', label: 'SPMB', icon: ClipboardList, color: 'text-amber-500', activeBg: 'bg-amber-600 text-white', iconBg: 'bg-amber-50 text-amber-600' },
    { id: 'akademik', label: 'Akademik', icon: GraduationCap, color: 'text-purple-500', activeBg: 'bg-purple-600 text-white', iconBg: 'bg-purple-50 text-purple-600' },
    { id: 'penugasan', label: 'Penugasan', icon: CheckSquare, color: 'text-rose-500', activeBg: 'bg-rose-600 text-white', iconBg: 'bg-rose-50 text-rose-600' },
    { id: 'silabus-materi', label: 'Silabus & Kurikulum', icon: FileSpreadsheet, color: 'text-violet-500', activeBg: 'bg-violet-600 text-white', iconBg: 'bg-violet-50 text-violet-600' },
    { id: 'ujian-cbt', label: 'Ujian Online', icon: Laptop, color: 'text-cyan-500', activeBg: 'bg-cyan-600 text-white', iconBg: 'bg-cyan-50 text-cyan-600' },
    { id: 'keuangan', label: 'Keuangan', icon: CreditCard, color: 'text-emerald-500', activeBg: 'bg-emerald-600 text-white', iconBg: 'bg-emerald-50 text-emerald-600' },
    { id: 'perpustakaan', label: 'Perpustakaan', icon: Library, color: 'text-teal-500', activeBg: 'bg-teal-600 text-white', iconBg: 'bg-teal-50 text-teal-600' },
    { id: 'inventaris', label: 'Inventaris & Sarpras', icon: Package, color: 'text-orange-500', activeBg: 'bg-orange-600 text-white', iconBg: 'bg-orange-50 text-orange-600' },
    { id: 'portal-publik', label: 'Portal Publik', icon: Globe, color: 'text-sky-500', activeBg: 'bg-sky-600 text-white', iconBg: 'bg-sky-50 text-sky-600' },
    { id: 'portal-siswa', label: 'Portal Siswa', icon: BookOpen, color: 'text-blue-500', activeBg: 'bg-blue-600 text-white', iconBg: 'bg-blue-50 text-blue-600' },
    { id: 'portal-orang-tua', label: 'Portal Orang Tua', icon: UserCheck, color: 'text-amber-500', activeBg: 'bg-amber-600 text-white', iconBg: 'bg-amber-50 text-amber-600' },
    { id: 'laporan-siswa', label: 'Laporan Siswa', icon: FileText, color: 'text-sky-500', activeBg: 'bg-sky-600 text-white', iconBg: 'bg-sky-50 text-sky-600' },
    { id: 'pengaturan', label: 'Pengaturan', icon: SettingsIcon, color: 'text-slate-600', activeBg: 'bg-slate-800 text-white', iconBg: 'bg-slate-100 text-slate-700' },
  ] as const;

  return (
    <div className="h-screen w-full bg-gradient-to-br from-indigo-50/70 via-slate-50 to-purple-50/50 flex flex-col md:flex-row font-sans text-slate-800 print:h-auto print:overflow-visible print:bg-white">
      {isLoggingOut && (
        <div className="fixed inset-0 z-[9999] bg-white/80 backdrop-blur-sm flex flex-col items-center justify-center">
          <div className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mb-4"></div>
          <p className="text-indigo-900 font-medium">Sedang keluar...</p>
        </div>
      )}
      
      {/* Mobile Backdrop Overlay */}
      {isMobileMenuOpen && (
        <div 
          onClick={() => setIsMobileMenuOpen(false)}
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-40 md:hidden animate-in fade-in transition-opacity"
        />
      )}

      {/* Mobile Top Bar */}
      <div className="md:hidden bg-indigo-700 text-white p-3 px-4 flex justify-between items-center z-40 shadow-md sticky top-0 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
          {settings.schoolLogoUrl ? (
            <img src={settings.schoolLogoUrl} alt="Logo" className="w-8 h-8 rounded-xl object-cover bg-white flex-shrink-0" referrerPolicy="no-referrer" />
          ) : (
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center flex-shrink-0">
              <Home size={16} className="text-white" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="font-black text-sm tracking-tight truncate">{displayName}</h1>
            <div className="flex items-center gap-1.5 text-[10px] text-indigo-100/90 font-medium">
              <span className="font-bold bg-white/20 px-1.5 py-0.2 rounded text-[9px] uppercase tracking-wide">
                {SIBERIKA_ALL_35_MENUS.find(m => m.id === activeTab)?.label || tabs.find(t => t.id === activeTab)?.label || activeTab}
              </span>
              <span>•</span>
              <span>TP {settings.tahunPelajaran || '2026/2027'}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0">
          <div 
            className="px-2 py-1 bg-white/20 text-white rounded-xl text-[10px] font-bold flex items-center gap-1 shadow-2xs select-none"
            title={`Role Akun: ${currentRole.namaRole}`}
          >
            <Shield size={12} />
            <span className="truncate max-w-[80px]">{currentRole.namaRole}</span>
          </div>
          <button 
            onClick={() => setIsAllAppsSheetOpen(true)} 
            className="p-2 bg-white/20 hover:bg-white/30 active:bg-white/40 text-white rounded-xl transition flex items-center shadow-2xs"
            title="Buka Grid Menu"
          >
            <LayoutGrid size={16} />
          </button>
          <button 
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} 
            className="p-2 bg-white/10 hover:bg-white/20 rounded-xl text-white transition"
            title="Menu Sidebar"
          >
            {isMobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
        </div>
      </div>

      {/* Floating Toggle Button Desktop */}
      {!isMobileMenuOpen && isSidebarCollapsed && (
        <button 
          onClick={() => setIsSidebarCollapsed(false)} 
          className="hidden md:flex fixed top-6 left-6 z-[45] p-3 bg-white/90 backdrop-blur-md border border-slate-200 rounded-2xl shadow-lg text-indigo-600 hover:bg-indigo-50 transition"
          title="Tampilkan Sidebar"
        >
          <Menu size={20} />
        </button>
      )}

      {/* Enterprise Responsive Sidebar (53 Modules, Dark/Light Mode, Search & Accordion) */}
      <EnterpriseSidebar
        activeTab={activeTab}
        activeSubTab={activeSubTab}
        onSelectTab={(tabId, subTabId) => {
          navigateToTab(tabId, subTabId);
        }}
        onLogout={handleLogout}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        currentRole={currentRole}
        schoolLogoUrl={settings.schoolLogoUrl}
        displayName={displayName}
      />

      {/* Main Content Render */}
      <div ref={mainContentRef} className="flex-1 overflow-y-auto p-3 sm:p-5 lg:p-6 pb-28 md:pb-8 h-full scroll-smooth flex flex-col print:h-auto print:overflow-visible print:p-0">
        {/* Desktop Quick Header & Viewport Controls */}
        <div className="hidden md:flex items-center justify-between pb-3 mb-4 border-b border-slate-200/80 gap-3 flex-shrink-0 no-print">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 rounded-xl border border-slate-200/90 shadow-2xs transition flex items-center gap-2 text-xs font-bold active:scale-95 cursor-pointer"
              title={isSidebarCollapsed ? "Buka Sidebar Menu" : "Sembunyikan Sidebar untuk Memperluas Ruang Kerja"}
            >
              {isSidebarCollapsed ? (
                <>
                  <PanelLeftOpen size={16} className="text-indigo-600" />
                  <span>Buka Sidebar</span>
                </>
              ) : (
                <>
                  <PanelLeftClose size={16} className="text-slate-500" />
                  <span>Perluas Layar (Tutup Sidebar)</span>
                </>
              )}
            </button>

            <div className="h-4 w-[1px] bg-slate-200" />

            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-400">Modul</span>
              <span className="text-slate-300">/</span>
              <span className="font-extrabold text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200/80 shadow-2xs">
                {SIBERIKA_ALL_35_MENUS.find(m => m.id === activeTab)?.label || tabs.find(t => t.id === activeTab)?.label || activeTab}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Live Database Sync Indicator */}
            <div 
              className="hidden lg:flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200/90 rounded-xl text-xs font-semibold text-slate-600 shadow-2xs"
              title="Status sinkronisasi real-time dengan Google Spreadsheet"
            >
              <span className={cn(
                "w-2 h-2 rounded-full",
                isSyncingGlobal ? "bg-amber-500 animate-ping" : "bg-emerald-500 animate-pulse"
              )} />
              <span className="text-[11px] font-bold text-slate-700">
                {isSyncingGlobal ? "Sinkronisasi..." : "Cloud DB Aktif"}
              </span>
              {lastSyncedAt && (
                <span className="text-[10px] text-slate-400 font-mono hidden xl:inline">
                  • {lastSyncedAt}
                </span>
              )}
            </div>

            {/* Vercel ENV Diagnostics Trigger */}
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('erp-open-env-check'))}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition shadow-2xs cursor-pointer"
              title="Periksa Konfigurasi Variabel Lingkungan (ENV) & Kesiapan Vercel"
            >
              <ShieldCheck size={13} className="text-emerald-600" />
              <span>Status ENV</span>
            </button>

            <button
              onClick={() => {
                setSelectedApplicantRegCode('');
                setPortalMode('spmb-applicant');
              }}
              className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
              title="Buka Portal Calon Siswa (SPMB)"
            >
              <GraduationCap size={13} className="text-amber-500" />
              <span>Portal SPMB</span>
            </button>

            <button
              onClick={() => setIsWideMode(!isWideMode)}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 active:scale-95 shadow-2xs cursor-pointer",
                isWideMode 
                  ? "bg-indigo-50 border-indigo-200 text-indigo-700" 
                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              )}
              title={isWideMode ? "Kembali ke batas lebar standar (1280px)" : "Aktifkan tampilan lebar penuh (100% monitor)"}
            >
              {isWideMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              <span>{isWideMode ? "Layar Penuh" : "Mode Standar"}</span>
            </button>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${activeTab}_${activeSubTab || 'root'}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.15, ease: "easeInOut" }}
            className={cn("w-full transition-all duration-150", !isWideMode && "max-w-7xl mx-auto")}
          >
            {!canAccess(activeTab) ? (
              <div className="bg-white rounded-3xl p-8 sm:p-12 border border-slate-200 shadow-sm max-w-xl mx-auto text-center space-y-6 my-10 animate-in fade-in zoom-in-95">
                <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-3xl flex items-center justify-center mx-auto border border-amber-100 shadow-xs">
                  <Shield size={32} />
                </div>
                <div className="space-y-2">
                  <span className="text-[10px] font-black tracking-widest text-amber-700 bg-amber-100/70 uppercase px-3 py-1 rounded-full border border-amber-200">
                    Otorisasi Hak Akses RBAC
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black text-slate-900">Akses Modul Dibatasi</h2>
                  <p className="text-xs sm:text-sm text-slate-500 leading-relaxed max-w-md mx-auto">
                    Role aktif Anda saat ini <strong className="text-slate-800 font-bold">{currentRole.namaRole} (Level {currentRole.level})</strong> tidak memiliki izin untuk membuka modul <strong className="text-indigo-600 font-mono">[{activeTab}]</strong>.
                  </p>
                </div>
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-left text-xs space-y-1">
                  <p className="text-slate-600 font-semibold text-[11px]">Modul yang diizinkan untuk jabatan Anda:</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {currentRole.allowedTabs.map((t, tIdx) => (
                      <span key={`role-tab-${t}-${tIdx}`} className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-[10px] font-bold text-indigo-700">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 justify-center pt-2">
                  <button
                    onClick={() => navigateToTab(currentRole.defaultLandingTab as TabType)}
                    className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition shadow-xs"
                  >
                    Kembali ke {currentRole.defaultLandingTab}
                  </button>
                </div>
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="bg-white rounded-3xl p-8 border border-slate-200 shadow-xs space-y-4 animate-pulse">
                    <div className="h-7 w-56 bg-slate-200 rounded-xl" />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="h-24 bg-slate-100 rounded-2xl" />
                      <div className="h-24 bg-slate-100 rounded-2xl" />
                      <div className="h-24 bg-slate-100 rounded-2xl" />
                    </div>
                    <div className="h-64 bg-slate-100 rounded-2xl" />
                  </div>
                }
              >
                {currentRole.id === 'RL-026' ? (
                  <PortalSiswa isLockedStudent={true} onLogout={logout} />
                ) : currentRole.id === 'RL-027' ? (
                  <PortalOrangTua isLockedParent={true} onLogout={logout} />
                ) : (
                  <>
                    {activeTab === 'dashboard' && (
                      activeSubTab === 'profil-sekolah' || activeSubTab === 'visi-misi' ? (
                        <SiberikaModuleView moduleId={activeSubTab} subTabId={activeSubTab} onNavigateTab={navigateToTab} />
                      ) : activeSubTab === 'struktur-organisasi' ? (
                        <StrukturOrganisasiView initialSubTab={activeSubTab} onBack={() => navigateToTab('dashboard', 'ringkasan')} />
                      ) : (
                        <Dashboard />
                      )
                    )}
                    {activeTab === 'master-data' && <MasterDataPage initialSubTab={activeSubTab} />}
                    {activeTab === 'spmb' && <SpmbPage initialSubTab={activeSubTab} />}
                    {activeTab === 'akademik' && <AkademikPage initialSubTab={activeSubTab} />}
                    {activeTab === 'elearning' && <ELearningModule initialSubTab={activeSubTab} />}
                    {activeTab === 'ujian-cbt' && <UjianCbtPage initialSubTab={activeSubTab} />}
                    {activeTab === 'kesiswaan' && <KesiswaanModule initialSubTab={activeSubTab} onNavigateTab={navigateToTab} />}
                    {activeTab === 'penugasan' && <PenugasanPage />}
                    {activeTab === 'silabus-materi' && <SilabusMateriPage />}
                    {activeTab === 'keuangan' && <KeuanganPage initialSubTab={activeSubTab} />}
                    {activeTab === 'perpustakaan' && <PerpustakaanPage initialSubTab={activeSubTab} />}
                    {(activeTab === 'inventaris' || activeTab === 'sarpras') && <InventarisPage initialSubTab={activeSubTab} />}
                    {activeTab === 'portal-publik' && (
                      <PublicPortal 
                        onOpenLogin={() => {}} 
                        onLogin={() => {}} 
                        isAdminView={true} 
                        onOpenSpmbPortal={(regCode) => {
                          setSelectedApplicantRegCode(regCode || '');
                          setPortalMode('spmb-applicant');
                        }}
                        onBackToDashboard={() => setActiveTab('dashboard')} 
                      />
                    )}
                    {activeTab === 'portal-siswa' && <PortalSiswa onLogout={logout} />}
                    {activeTab === 'portal-orang-tua' && <PortalOrangTua onLogout={logout} />}
                    {activeTab === 'pengaturan' && <PengaturanPage initialSubTab={activeSubTab} />}

                    {/* Modul Cerdas & Tools SISTA ROMBEL */}
                    {activeTab === 'sistem-antrian' && <AntrianLoketModule initialSubTab={activeSubTab} />}
                    {activeTab === 'bel-sekolah' && <BelSekolahModule />}
                    {activeTab === 'game-edukatif' && <GameEdukatifModule initialSubTab={activeSubTab} />}
                    {activeTab === 'alat-pembelajaran' && <AlatPembelajaranModule initialSubTab={activeSubTab} />}
                    {(activeTab === 'pemilihan-umum' || activeTab === 'pemilihan-ketua-osis') && (
                      <EVotingOsisModule initialSubTab={activeSubTab} />
                    )}
                    {activeTab === 'buku-administrasi' && <BukuAdministrasiModule initialSubTab={activeSubTab} />}
                    {(activeTab === 'penyaluran-program' || activeTab === 'layanan-sosial-yatim') && (
                      <LayananSosialYatimModule initialSubTab={activeSubTab} />
                    )}
                    {activeTab === 'guru-pintar' && <GuruPintarModule initialSubTab={activeSubTab} />}
                    {activeTab === 'kahoot-clone' && <KahootCloneModule initialSubTab={activeSubTab} />}
                    {activeTab === 'website-sekolah' && <WebsiteSekolahModule initialSubTab={activeSubTab} />}
                    {activeTab === 'backup-hapus-data' && <BackupHapusDataModule initialSubTab={activeSubTab} />}
                    {activeTab === 'manajemen-rombel' && (
                      <SmartPlotingView
                        currentUser={{ username: currentRole.namaRole, name: currentRole.namaRole, role: currentRole.namaRole, roleId: currentRole.id }}
                        siswaList={students}
                        rombelList={[]}
                        onApplyPloting={() => {}}
                      />
                    )}
                    {activeTab === 'validasi-dapodik' && (
                      <LaporanDapodikView
                        currentUser={{ username: currentRole.namaRole, name: currentRole.namaRole, role: currentRole.namaRole, roleId: currentRole.id }}
                        siswaList={students}
                        guruList={teachers || []}
                        rombelList={[]}
                        tahunAjaran={settings.tahunPelajaran}
                        semester={(settings.semester as any) || "Ganjil"}
                        isApprovedByKepsek={true}
                      />
                    )}
                    {activeTab === 'inspektor-sheet' && (
                      <SmartSheetAuditor onNavigateToTab={(tab) => navigateToTab(tab)} />
                    )}
                    {activeTab === 'ekskul-kokurikuler' && <EkskulPage initialSubTab={activeSubTab} />}
                    {activeTab === 'surat-menyurat' && <DokumenSuratPage initialSubTab={activeSubTab} />}
                    {activeTab === 'school-chat' && <WhatsAppPage />}
                    {activeTab === 'berita-artikel' && <MadingBeritaPage />}
                    {activeTab === 'arsip-data' && <RiwayatArsipPage />}
                    {(activeTab === 'bk' || activeTab === 'bimbingan-konseling') && <BkPage initialSubTab={activeSubTab} />}
                    {(activeTab === 'struktur-organisasi' || activeTab === 'organisasi' || activeTab === 'bagan-organisasi') && (
                      <StrukturOrganisasiView initialSubTab={activeSubTab} onBack={() => navigateToTab('dashboard')} />
                    )}
                    {(activeTab === 'jadwal-piket' || activeTab === 'piket') && (
                      <JadwalPiketModule initialSubTab={activeSubTab} />
                    )}
                    {activeTab === 'laporan-siswa' && <LaporanSiswaPage />}
                    {activeTab === 'penilaian-non-dapodik' && (
                      <PenilaianNonDapodikPage embedded={true} initialSubTab={activeSubTab} />
                    )}

                    {/* Dedicated Dynamic View for Remaining 35 Modules */}
                    {![
                      'dashboard', 'master-data', 'spmb', 'akademik', 'elearning', 'ujian-cbt', 'kesiswaan', 'penugasan',
                      'silabus-materi', 'keuangan', 'perpustakaan', 'inventaris', 'sarpras', 'portal-publik',
                      'portal-siswa', 'portal-orang-tua', 'pengaturan', 'sistem-antrian',
                      'bel-sekolah', 'game-edukatif', 'alat-pembelajaran', 'pemilihan-umum', 'pemilihan-ketua-osis',
                      'buku-administrasi', 'penyaluran-program', 'layanan-sosial-yatim', 'guru-pintar', 'kahoot-clone',
                      'website-sekolah', 'backup-hapus-data',
                      'manajemen-rombel', 'validasi-dapodik', 'inspektor-sheet', 'ekskul-kokurikuler',
                      'surat-menyurat', 'school-chat', 'berita-artikel', 'arsip-data', 'bk', 'bimbingan-konseling',
                      'struktur-organisasi', 'organisasi', 'bagan-organisasi', 'jadwal-piket', 'piket', 'laporan-siswa',
                      'penilaian-non-dapodik'
                    ].includes(activeTab) && (
                      <SiberikaModuleView moduleId={activeTab} subTabId={activeSubTab} onNavigateTab={navigateToTab} />
                    )}
                  </>
                )}
                <div className="no-print">
                  <Footer />
                </div>
              </Suspense>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* ========================================================================= */}
      {/* MOBILE BOTTOM NAVIGATION BAR (Ergonomic Thumb Access - No Sliding Needed) */}
      {/* ========================================================================= */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-xl border-t border-slate-200/90 shadow-[0_-4px_24px_rgba(0,0,0,0.08)] px-2 py-1.5 flex items-center justify-around no-print">
        {/* 1. Dashboard */}
        <button
          onClick={() => navigateToTab('dashboard')}
          className={cn(
            "flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-2xl transition-all duration-150 active:scale-90",
            activeTab === 'dashboard' ? "text-blue-600 font-extrabold" : "text-slate-500 font-medium hover:text-slate-800"
          )}
        >
          <div className={cn(
            "w-8 h-8 rounded-xl flex items-center justify-center transition-all",
            activeTab === 'dashboard' ? "bg-blue-100/90 text-blue-700 shadow-xs" : "text-slate-500"
          )}>
            <Home size={18} />
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight truncate max-w-[62px]">Beranda</span>
        </button>

        {/* 2. Master Data */}
        <button
          onClick={() => navigateToTab('master-data')}
          className={cn(
            "flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-2xl transition-all duration-150 active:scale-90",
            activeTab === 'master-data' ? "text-indigo-600 font-extrabold" : "text-slate-500 font-medium hover:text-slate-800"
          )}
        >
          <div className={cn(
            "w-8 h-8 rounded-xl flex items-center justify-center transition-all",
            activeTab === 'master-data' ? "bg-indigo-100/90 text-indigo-700 shadow-xs" : "text-slate-500"
          )}>
            <Database size={18} />
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight truncate max-w-[62px]">Data</span>
        </button>

        {/* 3. Penugasan */}
        <button
          onClick={() => navigateToTab('penugasan')}
          className={cn(
            "flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-2xl transition-all duration-150 active:scale-90 relative",
            activeTab === 'penugasan' ? "text-rose-600 font-extrabold" : "text-slate-500 font-medium hover:text-slate-800"
          )}
        >
          <div className={cn(
            "w-8 h-8 rounded-xl flex items-center justify-center transition-all",
            activeTab === 'penugasan' ? "bg-rose-100/90 text-rose-700 shadow-xs" : "text-slate-500"
          )}>
            <CheckSquare size={18} />
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight truncate max-w-[62px]">Tugas</span>
        </button>

        {/* 4. Akademik */}
        <button
          onClick={() => navigateToTab('akademik')}
          className={cn(
            "flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-2xl transition-all duration-150 active:scale-90",
            activeTab === 'akademik' ? "text-purple-600 font-extrabold" : "text-slate-500 font-medium hover:text-slate-800"
          )}
        >
          <div className={cn(
            "w-8 h-8 rounded-xl flex items-center justify-center transition-all",
            activeTab === 'akademik' ? "bg-purple-100/90 text-purple-700 shadow-xs" : "text-slate-500"
          )}>
            <GraduationCap size={18} />
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight truncate max-w-[62px]">Akademik</span>
        </button>

        {/* 5. Semua Menu (App Launcher Bottom Sheet) */}
        <button
          onClick={() => setIsAllAppsSheetOpen(true)}
          className={cn(
            "flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-2xl transition-all duration-150 active:scale-90",
            isAllAppsSheetOpen ? "text-slate-900 font-extrabold" : "text-slate-600 font-medium hover:text-slate-900"
          )}
        >
          <div className={cn(
            "w-8 h-8 rounded-xl flex items-center justify-center transition-all",
            isAllAppsSheetOpen ? "bg-slate-900 text-white shadow-xs" : "bg-slate-100 text-slate-700"
          )}>
            <LayoutGrid size={17} />
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight truncate max-w-[62px]">Semua</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* MOBILE BOTTOM SHEET "SEMUA MENU & MODUL" (App Drawer Grid)               */}
      {/* ========================================================================= */}
      {isAllAppsSheetOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div 
            className="flex-1 w-full"
            onClick={() => setIsAllAppsSheetOpen(false)}
          />
          <div className="bg-white rounded-t-[32px] p-5 pb-8 shadow-2xl border-t border-slate-200 max-h-[85vh] flex flex-col animate-in slide-in-from-bottom duration-250">
            {/* Sheet Handle */}
            <div className="w-12 h-1.5 bg-slate-300 rounded-full mx-auto mb-4 flex-shrink-0" />

            {/* Sheet Header */}
            <div className="flex items-center justify-between gap-3 mb-4 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                  <LayoutGrid size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Semua Menu & Modul</h3>
                  <p className="text-[11px] text-slate-400 font-medium">Pilih modul untuk berpindah seketika</p>
                </div>
              </div>
              <button
                onClick={() => setIsAllAppsSheetOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition"
              >
                <X size={16} />
              </button>
            </div>

            {/* Quick Search inside Menu Sheet */}
            <div className="relative mb-3 flex-shrink-0">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Cari menu / modul..."
                value={mobileMenuSearch}
                onChange={(e) => setMobileMenuSearch(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {mobileMenuSearch && (
                <button onClick={() => setMobileMenuSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                  <X size={13} />
                </button>
              )}
            </div>

            {/* App Grid Launcher (3 Columns on Mobile) */}
            <div className="overflow-y-auto flex-1 pr-1 grid grid-cols-3 gap-2.5 py-1">
              {SIBERIKA_ALL_53_MENUS
                .filter(tab => canAccess(tab.id))
                .filter(tab => {
                  const q = String(mobileMenuSearch || '').toLowerCase().trim();
                  if (!q) return true;
                  return String(tab.label || '').toLowerCase().includes(q) ||
                    String(tab.category || '').toLowerCase().includes(q) ||
                    tab.subMenus.some(s => s.label.toLowerCase().includes(q));
                })
                .map((tab, tabIdx) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={`drawer-tab-${tab.id}-${tabIdx}`}
                      onClick={() => {
                        navigateToTab(tab.id as TabType);
                        setIsAllAppsSheetOpen(false);
                        setMobileMenuSearch('');
                      }}
                      className={cn(
                        "flex flex-col items-center justify-center p-2.5 rounded-2xl border transition-all text-center group active:scale-95 duration-100",
                        isActive 
                          ? "bg-indigo-50/90 border-indigo-500 text-indigo-900 shadow-xs ring-2 ring-indigo-400" 
                          : "bg-slate-50/80 hover:bg-slate-100/90 border-slate-200/90 text-slate-800"
                      )}
                    >
                      <div className={cn(
                        "w-10 h-10 rounded-2xl flex items-center justify-center mb-1.5 shadow-2xs transition-transform group-hover:scale-105",
                        isActive ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-600"
                      )}>
                        <Icon size={18} />
                      </div>
                      <span className="text-[10px] font-bold tracking-tight leading-tight line-clamp-2">
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
            </div>

            {/* Quick Actions Footer inside Sheet */}
            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-shrink-0">
              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-medium">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span>Sistem Terhubung</span>
              </div>

              <button
                onClick={() => {
                  setIsAllAppsSheetOpen(false);
                  handleLogout();
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs font-bold transition flex items-center gap-1.5 border border-rose-200/70"
              >
                <LogOut size={13} />
                <span>Keluar Akun</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Automated Vercel & Environment Checker Modal */}
      <VercelEnvModal />

      {/* Official 137 Sheets Spreadsheet Master Hub & Generator Modal */}
      <SpreadsheetMasterHubModal
        isOpen={isSpreadsheetHubOpen}
        onClose={() => setIsSpreadsheetHubOpen(false)}
      />

      {/* Logout Confirmation Modal */}
      {showLogoutConfirm && renderLogoutConfirmModal()}
    </div>
  );
}

export default App;
