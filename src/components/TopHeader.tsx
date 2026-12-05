import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Menu,
  Clock,
  Calendar,
  Download,
  Upload,
  RotateCcw,
  ChevronRight,
  Bell,
  AlertTriangle,
  Truck,
  FlaskConical,
  FileText,
  RefreshCw,
  CheckCircle2,
  CheckCheck,
  X,
  ArrowRight,
  ShieldAlert,
} from 'lucide-react';
import {
  ActiveTab,
  ArrivalSchedule,
  CoalOutgoingRecord,
  CoalTransaction,
  GoogleSheetConfig,
  PurchaseOrder,
} from '../types/coal';
import {
  AppNotification,
  buildAppNotifications,
} from '../utils/notificationUtils';
import { loadStockSafetyConfig } from '../utils/stockEnduranceUtils';

interface TopHeaderProps {
  activeTab: ActiveTab;
  onToggleSidebarMobile: () => void;
  onToggleSidebarCollapse: () => void;
  isSidebarCollapsed: boolean;
  sheetConfig?: GoogleSheetConfig;
  onTriggerSync?: () => void;
  isSyncing?: boolean;
  onResetData: () => void;
  onExportBackup: () => void;
  onImportBackup: (json: string) => void;
  pendingSheetSync?: boolean;
  onOpenSheetsHub?: () => void;
  isAdminUser?: boolean;
  purchaseOrders?: PurchaseOrder[];
  schedules?: ArrivalSchedule[];
  transactions?: CoalTransaction[];
  coalOutgoing?: CoalOutgoingRecord[];
  onNavigate?: (tab: ActiveTab, filterId?: string) => void;
}

type NotificationFilterTab = 'ALL' | 'ALERT' | 'SCHEDULE' | 'OPS';

const READ_STORAGE_KEY = 'simotuba_read_notification_ids_v1';

const loadReadNotificationIds = (): Set<string> => {
  try {
    const raw = window.localStorage.getItem(READ_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
};

const saveReadNotificationIds = (ids: Set<string>): void => {
  try {
    // Keep only latest 200 read IDs to avoid storage bloat
    const arr = Array.from(ids).slice(-200);
    window.localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
};

const TAB_TITLES: Record<ActiveTab, { section: string; title: string }> = {
  dashboard: { section: 'Dashboard & Perencanaan', title: 'DASHBOARD' },
  po: { section: 'Perencanaan', title: 'Purchase Order (PO)' },
  schedules: { section: 'Perencanaan', title: 'Jadwal Pengiriman Batubara' },
  security: { section: 'Alur Operasional Penerimaan', title: 'Pos Security (Gate In & Gate Out)' },
  'weigh-in': { section: 'Alur Operasional Penerimaan', title: 'Timbang Masuk (Gross & SJ)' },
  unloading: { section: 'Alur Operasional Penerimaan', title: 'Bongkar Muatan' },
  'weigh-out': { section: 'Alur Operasional Penerimaan', title: 'Timbang Keluar (Tare & Netto)' },
  qc: { section: 'Uji Lab Independen', title: 'QC-PA (Update Lab ≥24 Jam · Diluar Alur)' },
  transactions: { section: 'Laporan & Integrasi Data', title: 'Riwayat Operasional Penerimaan Batubara' },
  'driver-contacts': { section: 'Laporan & Integrasi Data', title: 'Kontak Driver' },
  googlesheet: { section: 'Database & Integrasi', title: 'Database Google Sheets (PO s/d PA)' },
  'coal-outgoing': { section: 'Daily Pengeluaran Operational Batubara', title: 'Operasional Pengeluaran Batubara' },
};

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeTab,
  onToggleSidebarMobile,
  onToggleSidebarCollapse,
  isSidebarCollapsed,
  onResetData,
  onExportBackup,
  onImportBackup,
  pendingSheetSync = false,
  isAdminUser = true,
  purchaseOrders = [],
  schedules = [],
  transactions = [],
  coalOutgoing = [],
  onNavigate,
}) => {
  const [currentDate, setCurrentDate] = useState<string>('');
  const [currentTime, setCurrentTime] = useState<string>('');
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<NotificationFilterTab>('ALL');
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadNotificationIds());
  const [safetyConfigVersion, setSafetyConfigVersion] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateDateTime = () => {
      const now = new Date();
      setCurrentDate(
        now.toLocaleDateString('id-ID', {
          weekday: 'long',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      );
      setCurrentTime(
        now.toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
    };
    updateDateTime();
    const interval = setInterval(updateDateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Refresh stock minimum alerts immediately whenever user updates safety stock settings
  useEffect(() => {
    const handleConfigChange = () => setSafetyConfigVersion((v) => v + 1);
    window.addEventListener('simotuba_stock_safety_config_updated', handleConfigChange);
    window.addEventListener('storage', handleConfigChange);
    return () => {
      window.removeEventListener('simotuba_stock_safety_config_updated', handleConfigChange);
      window.removeEventListener('storage', handleConfigChange);
    };
  }, []);

  // Close notification dropdown on click outside or Escape
  useEffect(() => {
    if (!isNotifOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setIsNotifOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsNotifOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isNotifOpen]);

  const notifications = useMemo(() => {
    const cfg = loadStockSafetyConfig();
    return buildAppNotifications({
      purchaseOrders,
      schedules,
      transactions,
      coalOutgoing,
      pendingSheetSync,
      safetyConfig: cfg,
    });
  }, [purchaseOrders, schedules, transactions, coalOutgoing, pendingSheetSync, safetyConfigVersion]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !readIds.has(n.id)),
    [notifications, readIds]
  );

  const unreadCount = unreadNotifications.length;
  const hasUnreadCritical = unreadNotifications.some((n) => n.severity === 'CRITICAL');
  const hasUnreadWarning = unreadNotifications.some((n) => n.severity === 'WARNING');

  const alertCount = useMemo(
    () =>
      notifications.filter(
        (n) => n.severity === 'CRITICAL' || n.category === 'STOCK' || n.category === 'PO'
      ).length,
    [notifications]
  );

  const scheduleCount = useMemo(
    () => notifications.filter((n) => n.category === 'SCHEDULE').length,
    [notifications]
  );

  const opsCount = useMemo(
    () =>
      notifications.filter(
        (n) => n.category === 'OPERATIONS' || n.category === 'QC' || n.category === 'SYNC'
      ).length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    if (notifFilter === 'ALERT') {
      return notifications.filter(
        (n) => n.severity === 'CRITICAL' || n.category === 'STOCK' || n.category === 'PO'
      );
    }
    if (notifFilter === 'SCHEDULE') {
      return notifications.filter((n) => n.category === 'SCHEDULE');
    }
    if (notifFilter === 'OPS') {
      return notifications.filter(
        (n) => n.category === 'OPERATIONS' || n.category === 'QC' || n.category === 'SYNC'
      );
    }
    return notifications;
  }, [notifications, notifFilter]);

  const markAsRead = (id: string) => {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      saveReadNotificationIds(next);
      return next;
    });
  };

  const handleMarkAllRead = () => {
    setReadIds((prev) => {
      const next = new Set(prev);
      notifications.forEach((n) => next.add(n.id));
      saveReadNotificationIds(next);
      return next;
    });
  };

  const handleNotificationClick = (item: AppNotification) => {
    markAsRead(item.id);
    setIsNotifOpen(false);
    if (onNavigate) {
      onNavigate(item.targetTab, item.targetFilterId);
    }
  };

  const renderNotifIcon = (item: AppNotification) => {
    if (item.category === 'STOCK') {
      return <ShieldAlert className={`w-4 h-4 ${item.severity === 'CRITICAL' ? 'text-red-600' : 'text-amber-600'}`} />;
    }
    if (item.category === 'SCHEDULE') {
      return item.severity === 'CRITICAL' ? (
        <AlertTriangle className="w-4 h-4 text-red-600" />
      ) : (
        <Calendar className={`w-4 h-4 ${item.severity === 'WARNING' ? 'text-amber-600' : 'text-blue-600'}`} />
      );
    }
    if (item.category === 'OPERATIONS') {
      return <Truck className="w-4 h-4 text-sky-600" />;
    }
    if (item.category === 'QC') {
      return <FlaskConical className="w-4 h-4 text-purple-600" />;
    }
    if (item.category === 'PO') {
      return <FileText className={`w-4 h-4 ${item.severity === 'CRITICAL' ? 'text-red-600' : 'text-amber-600'}`} />;
    }
    return <RefreshCw className="w-4 h-4 text-sky-600" />;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        onImportBackup(content);
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const breadcrumb = TAB_TITLES[activeTab] || { section: 'Menu', title: activeTab };

  return (
    <header className="sticky top-0 z-30 h-16 bg-slate-900 border-b border-slate-800 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 select-none">
      {/* Left: Mobile Hamburger & Desktop Toggle + Context Breadcrumb */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {/* Mobile Toggle */}
        <button
          type="button"
          onClick={onToggleSidebarMobile}
          className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg lg:hidden shrink-0"
          title="Buka Navigasi Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Desktop Toggle Button */}
        <button
          type="button"
          onClick={onToggleSidebarCollapse}
          className="hidden lg:flex p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors border border-transparent hover:border-slate-700 shrink-0"
          title={isSidebarCollapsed ? 'Perluas Sidebar Menu' : 'Ciutkan Sidebar Menu'}
        >
          <Menu className="w-4 h-4 text-amber-400" />
        </button>

        {/* Breadcrumb Trail */}
        <div className="flex items-center gap-2 text-xs min-w-0">
          <span className="text-slate-400 font-medium hidden sm:inline">{breadcrumb.section}</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-500 hidden sm:inline shrink-0" />
          <h1 className="text-xs sm:text-sm font-bold text-white tracking-tight truncate max-w-[140px] sm:max-w-none">
            {breadcrumb.title}
          </h1>
        </div>
      </div>

      {/* Right: Live Date & Clock, Notification Bell, Data Backup Tools */}
      <div className="flex items-center gap-2 sm:gap-2.5">
        {/* Live Date & Digital Clock */}
        <div className="hidden md:flex items-center gap-2.5 px-3 py-1.5 bg-slate-950 rounded-lg border border-slate-800 text-xs text-slate-200 shadow-xs whitespace-nowrap">
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="font-semibold text-slate-800">{currentDate}</span>
          </div>
          <span className="text-slate-400">|</span>
          <div className="flex items-center gap-1.5 font-mono-num">
            <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="font-bold">{currentTime} WIB</span>
          </div>
        </div>

        {/* Notification Bell & Dropdown Center */}
        <div className="relative" ref={notifContainerRef}>
          <button
            type="button"
            onClick={() => setIsNotifOpen((prev) => !prev)}
            title={
              unreadCount > 0
                ? `${unreadCount} notifikasi belum dibaca`
                : notifications.length > 0
                  ? `${notifications.length} notifikasi aktif`
                  : 'Pusat Notifikasi (Tidak ada alert)'
            }
            aria-label="Pusat Notifikasi"
            aria-expanded={isNotifOpen}
            className={`relative p-2 rounded-lg border transition-all cursor-pointer flex items-center justify-center ${
              isNotifOpen
                ? 'bg-amber-50 border-amber-400 text-amber-800 shadow-xs'
                : hasUnreadCritical
                  ? 'bg-red-50 border-red-300 text-red-700 hover:bg-red-100'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-amber-400 hover:bg-slate-50'
            }`}
          >
            <Bell className={`w-4 h-4 ${hasUnreadCritical ? 'text-red-600' : 'text-slate-700'}`} />
            {unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex items-center justify-center">
                {hasUnreadCritical && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
                )}
                <span
                  className={`relative min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black font-mono-num leading-none flex items-center justify-center shadow-sm ${
                    hasUnreadCritical
                      ? 'bg-red-600 text-white'
                      : hasUnreadWarning
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-blue-600 text-white'
                  }`}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              </span>
            )}
          </button>

          {isNotifOpen && (
            <div className="absolute right-0 mt-2 w-[340px] sm:w-[410px] max-w-[calc(100vw-20px)] bg-white border border-slate-200 rounded-xl shadow-2xl z-50 overflow-hidden">
              {/* Popover Header */}
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Bell className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="text-xs font-extrabold text-slate-900 truncate">
                    Pusat Notifikasi
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-800 text-[10px] font-bold font-mono-num">
                    {notifications.length}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] font-bold text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                      title="Tandai semua notifikasi sebagai sudah dibaca"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>Tandai Dibaca</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsNotifOpen(false)}
                    className="p-1 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors cursor-pointer"
                    title="Tutup"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="px-3 py-2 bg-white border-b border-slate-100 flex items-center gap-1 overflow-x-auto">
                {(
                  [
                    { id: 'ALL', label: 'Semua', count: notifications.length },
                    { id: 'ALERT', label: 'Alert', count: alertCount },
                    { id: 'SCHEDULE', label: 'Jadwal', count: scheduleCount },
                    { id: 'OPS', label: 'Operasional', count: opsCount },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNotifFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      notifFilter === tab.id
                        ? 'bg-amber-500 text-slate-950 shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              {/* Notification List */}
              <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100">
                {filteredNotifications.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <CheckCircle2 className="w-8 h-8 text-lime-600 mx-auto mb-2" />
                    <p className="text-xs font-bold text-slate-800">Tidak ada notifikasi</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {notifFilter === 'ALL'
                        ? 'Seluruh jadwal, stok, dan operasional berjalan normal.'
                        : 'Belum ada notifikasi aktif pada kategori ini.'}
                    </p>
                  </div>
                ) : (
                  filteredNotifications.map((item) => {
                    const isUnread = !readIds.has(item.id);
                    const iconWrapClass =
                      item.severity === 'CRITICAL'
                        ? 'bg-red-100 border-red-300'
                        : item.severity === 'WARNING'
                          ? 'bg-amber-100 border-amber-300'
                          : 'bg-sky-50 border-sky-200';
                    const metaPillClass =
                      item.severity === 'CRITICAL'
                        ? 'bg-red-100 text-red-900 border-red-300'
                        : item.severity === 'WARNING'
                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                          : 'bg-slate-100 text-slate-700 border-slate-200';

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNotificationClick(item)}
                        className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors cursor-pointer ${
                          isUnread
                            ? item.severity === 'CRITICAL'
                              ? 'bg-red-50/70 hover:bg-red-100/70'
                              : 'bg-amber-50/40 hover:bg-slate-50'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${iconWrapClass}`}
                        >
                          {renderNotifIcon(item)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-slate-900 leading-snug flex items-center gap-1.5">
                              {isUnread && (
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    item.severity === 'CRITICAL'
                                      ? 'bg-red-600'
                                      : item.severity === 'WARNING'
                                        ? 'bg-amber-500'
                                        : 'bg-blue-600'
                                  }`}
                                />
                              )}
                              <span className="line-clamp-2">{item.title}</span>
                            </p>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold font-mono-num border whitespace-nowrap shrink-0 ${metaPillClass}`}
                            >
                              {item.metaLabel}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                            {item.description}
                          </p>
                          <div className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] font-bold text-amber-800">
                            <span>Buka detail</span>
                            <ArrowRight className="w-3 h-3" />
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Backup / Export / Reset Controls */}
        <div className="flex items-center gap-1 border-l border-slate-800 pl-2">
          <button
            type="button"
            onClick={onExportBackup}
            title="Download Cadangan Data (JSON)"
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>
          {isAdminUser && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Pulihkan Cadangan Data (JSON)"
              className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
            </button>
          )}
          {isAdminUser && (
            <button
              type="button"
              onClick={onResetData}
              title="Reset & Kosongkan Semua Data (PO, Jadwal, Transaksi)"
              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept=".json"
            className="hidden"
          />
        </div>
      </div>
    </header>
  );
};

