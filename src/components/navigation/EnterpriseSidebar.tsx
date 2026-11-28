import React, { useState, useMemo, useEffect } from 'react';
import { 
  Search, 
  X, 
  ChevronDown, 
  ChevronRight, 
  LogOut, 
  Shield, 
  Sparkles, 
  GraduationCap,
  Home,
  CheckCircle2
} from 'lucide-react';
import { SIBERIKA_ALL_53_MENUS, SIBERIKA_CATEGORIES, SiberikaMenuItem } from '../../data/siberikaMenuData';
import { canRoleAccessTab, getActiveRole } from '../../lib/permissions';

interface EnterpriseSidebarProps {
  activeTab: string;
  activeSubTab?: string;
  onSelectTab: (tabId: string, subTabId?: string) => void;
  onLogout: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  currentRole: {
    id: string;
    namaRole: string;
    level: number;
    kategori?: string;
  };
  schoolLogoUrl?: string;
  displayName?: string;
}

export default function EnterpriseSidebar({
  activeTab,
  activeSubTab,
  onSelectTab,
  onLogout,
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onCloseMobile,
  currentRole,
  schoolLogoUrl,
  displayName = 'SISTA ROMBEL'
}: EnterpriseSidebarProps) {
  // Uniform Cosmic Dark theme locked per system rule
  const isDark = true;

  // Dynamic menu search query
  const [searchQuery, setSearchQuery] = useState('');

  // Accordion state: which menu IDs are currently expanded
  const [expandedMenuIds, setExpandedMenuIds] = useState<Record<string, boolean>>(() => {
    return { [activeTab]: true };
  });

  useEffect(() => {
    if (activeTab) {
      setExpandedMenuIds(prev => ({ ...prev, [activeTab]: true }));
    }
  }, [activeTab]);

  const toggleAccordion = (menuId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedMenuIds(prev => ({
      ...prev,
      [menuId]: !prev[menuId]
    }));
  };

  // Filter menus dynamically based on active role + search + obsolete menu exclusion
  const activeRoleObj = useMemo(() => {
    const base = getActiveRole();
    return {
      ...base,
      id: currentRole.id || base.id,
      namaRole: currentRole.namaRole || base.namaRole,
      level: currentRole.level ?? base.level
    };
  }, [currentRole.id, currentRole.namaRole, currentRole.level]);

  const filteredCategories = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    return SIBERIKA_CATEGORIES.map(category => {
      const itemsInCategory = SIBERIKA_ALL_53_MENUS.filter(item => {
        if (item.category !== category) return false;
        if (!canRoleAccessTab(activeRoleObj, item.id)) return false;

        const cleanSubMenus = item.subMenus.filter(s => {
          const lbl = s.label.toLowerCase();
          return s.id !== 'jadwal-ujian' && !lbl.includes('jadwal & sesi');
        });

        if (!q) return true;

        const matchMenu = item.label.toLowerCase().includes(q) || 
                          item.description.toLowerCase().includes(q) ||
                          String(item.no).includes(q) ||
                          (item.badge && item.badge.toLowerCase().includes(q));

        const matchSub = cleanSubMenus.some(s => s.label.toLowerCase().includes(q) || s.id.toLowerCase().includes(q));

        return matchMenu || matchSub;
      }).map(item => ({
        ...item,
        subMenus: item.subMenus.filter(s => {
          const lbl = s.label.toLowerCase();
          return s.id !== 'jadwal-ujian' && !lbl.includes('jadwal & sesi');
        })
      }));

      return {
        category,
        items: itemsInCategory
      };
    }).filter(cat => cat.items.length > 0);
  }, [searchQuery, activeRoleObj]);

  const visibleMenuCount = useMemo(
    () => filteredCategories.reduce((acc, c) => acc + c.items.length, 0),
    [filteredCategories]
  );

  // When search query is active, auto expand matching accordions
  useEffect(() => {
    if (searchQuery.trim().length > 1) {
      const newExpanded: Record<string, boolean> = {};
      SIBERIKA_ALL_53_MENUS.forEach(m => {
        newExpanded[m.id] = true;
      });
      setExpandedMenuIds(newExpanded);
    }
  }, [searchQuery]);

  return (
    <>
      {/* Mobile Drawer Overlay */}
      {isMobileOpen && (
        <div 
          onClick={onCloseMobile}
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 md:hidden animate-in fade-in"
        />
      )}

      {/* Main Sidebar Aside */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 transition-all duration-300 ease-in-out md:static flex flex-col no-print ${
          isMobileOpen ? 'translate-x-0 w-80' : '-translate-x-full md:translate-x-0'
        } ${
          isCollapsed ? 'md:w-20' : 'md:w-72'
        } ${
          isDark 
            ? 'bg-slate-900 text-slate-300 border-r border-slate-800 shadow-2xl' 
            : 'bg-white text-slate-800 border-r border-slate-200/90 shadow-xl'
        }`}
      >
        {/* Brand Header */}
        <div className={`p-4 border-b flex items-center justify-between gap-3 shrink-0 ${
          isDark ? 'border-slate-800/80 bg-slate-950/40' : 'border-slate-100 bg-slate-50/60'
        }`}>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white flex items-center justify-center font-black shadow-md shrink-0 overflow-hidden">
              {schoolLogoUrl ? (
                <img src={schoolLogoUrl} alt="Logo" className="w-full h-full object-cover bg-white" referrerPolicy="no-referrer" />
              ) : (
                <GraduationCap size={20} />
              )}
            </div>

            {(!isCollapsed || isMobileOpen) && (
              <div className="min-w-0 flex flex-col">
                <span className={`font-black text-sm tracking-tight truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  SISTA ROMBEL
                </span>
                <span className={`text-[10px] font-bold truncate flex items-center gap-1 ${isDark ? 'text-indigo-400' : 'text-indigo-600'}`}>
                  <span>{displayName}</span>
                  <span>&bull;</span>
                  <span>{visibleMenuCount} Modul</span>
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Mobile Close Button */}
            <button
              onClick={onCloseMobile}
              className={`md:hidden p-2 rounded-xl transition ${
                isDark ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Dynamic Search Box */}
        {(!isCollapsed || isMobileOpen) && (
          <div className={`p-3 border-b shrink-0 ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
            <div className={`relative flex items-center rounded-xl border transition-all ${
              isDark 
                ? 'bg-slate-800/80 border-slate-700 text-white focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500/20' 
                : 'bg-slate-50 border-slate-200 text-slate-900 focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500/20'
            }`}>
              <Search size={14} className="ml-3 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari menu atau fitur..."
                className="w-full px-2.5 py-2 bg-transparent text-xs outline-none placeholder:text-slate-400"
              />
              {searchQuery && (
                <button 
                  onClick={() => setSearchQuery('')}
                  className="mr-2 text-slate-400 hover:text-slate-200 p-0.5"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Navigation Menu List with Accordion */}
        <nav className="flex-1 overflow-y-auto p-2.5 space-y-4 [scrollbar-width:thin]">
          {filteredCategories.map(({ category, items }, catIdx) => (
            <div key={`cat-${category}-${catIdx}`} className="space-y-1">
              {(!isCollapsed || isMobileOpen) && (
                <div className={`text-[9px] font-black uppercase tracking-widest px-2.5 py-1 ${
                  isDark ? 'text-slate-500' : 'text-slate-400'
                }`}>
                  {category}
                </div>
              )}

              <div className="space-y-0.5">
                {items.map((item, itemIdx) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const isExpanded = expandedMenuIds[item.id] !== undefined ? !!expandedMenuIds[item.id] : isActive;
                  const hasSub = item.subMenus.length > 0;

                  return (
                    <div key={`menu-${item.id}-${itemIdx}`} className="space-y-0.5">
                      <div
                        className={`w-full flex items-center justify-between rounded-xl text-xs font-bold transition-all group ${
                          isActive 
                            ? isDark
                              ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md shadow-indigo-900/50' 
                              : 'bg-indigo-600 text-white shadow-md shadow-indigo-100'
                            : isDark
                              ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (hasSub) {
                              if (!isExpanded) {
                                setExpandedMenuIds(prev => ({ ...prev, [item.id]: true }));
                              }
                              // Directly navigate to default first subview
                              const targetSub = item.subMenus[0]?.id || '';
                              onSelectTab(item.id, targetSub);
                            } else {
                              onSelectTab(item.id);
                            }
                            if (isMobileOpen && !hasSub) {
                              onCloseMobile();
                            }
                          }}
                          title={item.label}
                          className="flex-1 flex items-center gap-2.5 px-3 py-2 min-w-0 text-left cursor-pointer"
                        >
                          <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-105 ${
                            isActive 
                              ? 'bg-white/20 text-white' 
                              : isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                          }`}>
                            <Icon size={14} className={isActive ? 'text-white' : item.color} />
                          </span>

                          {(!isCollapsed || isMobileOpen) && (
                            <span className="truncate text-xs font-semibold">{item.label}</span>
                          )}
                        </button>

                        {(!isCollapsed || isMobileOpen) && (
                          <div className="flex items-center gap-1 shrink-0 pr-2">
                            {item.badge && (
                              <span className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded-md ${
                                isActive 
                                  ? 'bg-white/20 text-white' 
                                  : isDark ? 'bg-indigo-950 text-indigo-300 border border-indigo-800' : 'bg-indigo-50 text-indigo-700'
                              }`}>
                                {item.badge}
                              </span>
                            )}

                            {hasSub && (
                              <button
                                type="button"
                                onClick={(e) => toggleAccordion(item.id, e)}
                                className={`p-1 rounded-md transition cursor-pointer ${
                                  isActive 
                                    ? 'text-white/80 hover:text-white hover:bg-white/10' 
                                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
                                }`}
                                title={isExpanded ? 'Tutup sub-menu' : 'Buka sub-menu'}
                              >
                                {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Accordion Submenu Items */}
                      {hasSub && isExpanded && (!isCollapsed || isMobileOpen) && (
                        <div className={`ml-8 pl-2 space-y-0.5 border-l my-1 animate-in fade-in ${
                          isDark ? 'border-slate-800' : 'border-slate-200'
                        }`}>
                          {item.subMenus.map((sub, subIdx) => {
                            const isSubActive = isActive && (
                              activeSubTab === sub.id ||
                              (sub.id === 'daftar-ujian' && (activeSubTab === 'ujian' || activeSubTab === 'jadwal-ujian')) ||
                              (sub.id === 'kelas-wali' && (activeSubTab === 'kelas' || activeSubTab === 'rombel')) ||
                              (sub.id === 'orangtua' && (activeSubTab === 'ortu' || activeSubTab === 'orang-tua')) ||
                              (sub.id === 'yatim-piatu' && activeSubTab === 'yatim') ||
                              (sub.id === 'berkas-siswa' && activeSubTab === 'berkas') ||
                              (sub.id === 'hari-libur' && activeSubTab === 'libur') ||
                              (sub.id === 'dapodik-2027' && activeSubTab === 'dapodik') ||
                              (sub.id === 'tahun-ajaran' && activeSubTab === 'tahun') ||
                              (sub.id === 'absensi-siswa' && activeSubTab === 'absensi_siswa') ||
                              (sub.id === 'qr-scanner' && activeSubTab === 'qr_scanner') ||
                              (sub.id === 'input-nilai' && activeSubTab === 'input_nilai') ||
                              (sub.id === 'pembayaran' && activeSubTab === 'tagihan') ||
                              (sub.id === 'neraca' && activeSubTab === 'laporan')
                            );
                            return (
                              <button
                                key={`sub-${item.id}-${sub.id}-${subIdx}`}
                                onClick={() => {
                                  onSelectTab(item.id, sub.id);
                                  if (isMobileOpen) onCloseMobile();
                                }}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-left transition ${
                                  isSubActive
                                    ? isDark 
                                      ? 'text-indigo-400 bg-indigo-950/60 font-bold' 
                                      : 'text-indigo-700 bg-indigo-50 font-bold'
                                    : isDark 
                                      ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60' 
                                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/60'
                                }`}
                              >
                                <span className="truncate">{sub.label}</span>
                                {isSubActive && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User Role & Footer */}
        <div className={`p-3 border-t shrink-0 space-y-2 ${
          isDark ? 'border-slate-800 bg-slate-950/40' : 'border-slate-100 bg-slate-50/60'
        }`}>
          {(!isCollapsed || isMobileOpen) && (
            <div className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
              isDark ? 'bg-slate-800/80 border-slate-700' : 'bg-white border-slate-200'
            }`}>
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-[10px] font-bold">
                  <Shield size={12} />
                </div>
                <div className="min-w-0">
                  <p className="font-black text-[11px] truncate">{currentRole.namaRole}</p>
                  <p className="text-[9px] text-slate-400 truncate">Level {currentRole.level}</p>
                </div>
              </div>
            </div>
          )}

          <button
            onClick={onLogout}
            className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-500 transition cursor-pointer ${
              isDark ? 'hover:bg-rose-950/40 hover:text-rose-400' : 'hover:bg-rose-50'
            }`}
          >
            <LogOut size={14} />
            {(!isCollapsed || isMobileOpen) && <span>Keluar Akun</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
