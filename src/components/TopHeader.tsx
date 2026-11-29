import React, { useState, useEffect } from 'react';
import { 
  Menu, 
  Clock, 
  Calendar,
  Download, 
  Upload, 
  RotateCcw,
  ChevronRight
} from 'lucide-react';
import { ActiveTab, GoogleSheetConfig } from '../types/coal';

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
}

const TAB_TITLES: Record<ActiveTab, { section: string; title: string }> = {
  dashboard: { section: 'Dashboard & Perencanaan', title: 'DASHBOARD' },
  po: { section: 'Perencanaan', title: 'Purchase Order (PO)' },
  schedules: { section: 'Perencanaan', title: 'Jadwal Pengiriman Batubara' },
  security: { section: 'Alur Operasional Penerimaan', title: 'Pos Security (Gate In & Gate Out)' },
  'weigh-in': { section: 'Alur Operasional Penerimaan', title: 'Timbang Masuk (Gross & SJ)' },
  unloading: { section: 'Alur Operasional Penerimaan', title: 'Bongkar Muatan' },
  'weigh-out': { section: 'Alur Operasional Penerimaan', title: 'Timbang Keluar (Tare & Netto)' },
  qc: { section: 'Uji Lab Independen', title: 'QC-PA (Update Lab ≥24 Jam · Diluar Alur)' },
  transactions: { section: 'Laporan', title: 'Riwayat Operasional Penerimaan Batubara' },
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
  isAdminUser = true,
}) => {
  const [currentDate, setCurrentDate] = useState<string>('');
  const [currentTime, setCurrentTime] = useState<string>('');
  const fileInputRef = React.useRef<HTMLInputElement>(null);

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

      {/* Right: Live Date & Clock, Data Backup Tools */}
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
