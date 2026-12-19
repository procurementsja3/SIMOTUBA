import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Calendar, 
  Clock, 
  Plus, 
  Search, 
  Building2, 
  AlertTriangle,
  CheckCircle2, 
  Layers,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Pencil,
  FileSpreadsheet,
  RotateCcw,
  FilterX,
  Sparkles,
  Truck,
  Loader2,
  Check,
  SlidersHorizontal,
  Copy,
  ArrowDown,
  ArrowUp,
  FileDown,
  FileText,
  Eye,
  Lock,
  Unlock
} from 'lucide-react';
import { PurchaseOrder, ArrivalSchedule, CoalTransaction } from '../types/coal';
import {
  exportScheduleArrivalsPdf,
  SchedulePdfExportScope,
  SchedulePdfItem,
} from '../utils/scheduleArrivalsPdfUtils';
import { extractRitNumberFromText } from '../utils/ritUtils';
import { normalizeRitRemarksFormat } from '../utils/scheduleSyncUtils';
import { normalizeSupplierName } from '../utils/supplierUtils';
import { getISOWeekInfo } from '../utils/weeklySupplierPdfUtils';
import {
  getLocalTodayDateKey,
  extractScheduleEtaDateKey,
  getLinkedTransactionForSchedule,
  getEffectiveScheduleStatus as computeEffectiveScheduleStatus,
} from '../utils/scheduleStatusUtils';
import { downloadCsvFile } from '../utils/csvUtils';
import { computePoOperationalSummary } from '../utils/poStatusUtils';

interface SupplierColorTheme {
  dot: string;
  pillIdle: string;
  pillIdleText: string;
  pillIdleBadge: string;
  pillActive: string;
  pillActiveBadge: string;
  tableBadge: string;
  tableIcon: string;
  cardAccent: string;
  summaryBar: string;
}

const SUPPLIER_COLOR_PALETTE: SupplierColorTheme[] = [
  {
    dot: 'bg-blue-600',
    pillIdle: 'bg-blue-50 hover:bg-blue-100 border-blue-300 hover:border-blue-500',
    pillIdleText: 'text-blue-950!',
    pillIdleBadge: 'bg-blue-600 text-white! border-blue-700',
    pillActive: 'bg-blue-600 hover:bg-blue-700 border-blue-700 ring-2 ring-blue-300 shadow-xs',
    pillActiveBadge: 'bg-white text-blue-800! border-blue-200',
    tableBadge: 'bg-blue-50 border-blue-300 text-blue-950!',
    tableIcon: 'text-blue-600!',
    cardAccent: 'border-l-4 border-l-blue-600',
    summaryBar: 'bg-blue-50 border-blue-300 text-blue-950!',
  },
  {
    dot: 'bg-emerald-600',
    pillIdle: 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 hover:border-emerald-500',
    pillIdleText: 'text-emerald-950!',
    pillIdleBadge: 'bg-emerald-600 text-white! border-emerald-700',
    pillActive: 'bg-emerald-600 hover:bg-emerald-700 border-emerald-700 ring-2 ring-emerald-300 shadow-xs',
    pillActiveBadge: 'bg-white text-emerald-800! border-emerald-200',
    tableBadge: 'bg-emerald-50 border-emerald-300 text-emerald-950!',
    tableIcon: 'text-emerald-600!',
    cardAccent: 'border-l-4 border-l-emerald-600',
    summaryBar: 'bg-emerald-50 border-emerald-300 text-emerald-950!',
  },
  {
    dot: 'bg-violet-600',
    pillIdle: 'bg-violet-50 hover:bg-violet-100 border-violet-300 hover:border-violet-500',
    pillIdleText: 'text-violet-950!',
    pillIdleBadge: 'bg-violet-600 text-white! border-violet-700',
    pillActive: 'bg-violet-600 hover:bg-violet-700 border-violet-700 ring-2 ring-violet-300 shadow-xs',
    pillActiveBadge: 'bg-white text-violet-800! border-violet-200',
    tableBadge: 'bg-violet-50 border-violet-300 text-violet-950!',
    tableIcon: 'text-violet-600!',
    cardAccent: 'border-l-4 border-l-violet-600',
    summaryBar: 'bg-violet-50 border-violet-300 text-violet-950!',
  },
  {
    dot: 'bg-rose-600',
    pillIdle: 'bg-rose-50 hover:bg-rose-100 border-rose-300 hover:border-rose-500',
    pillIdleText: 'text-rose-950!',
    pillIdleBadge: 'bg-rose-600 text-white! border-rose-700',
    pillActive: 'bg-rose-600 hover:bg-rose-700 border-rose-700 ring-2 ring-rose-300 shadow-xs',
    pillActiveBadge: 'bg-white text-rose-800! border-rose-200',
    tableBadge: 'bg-rose-50 border-rose-300 text-rose-950!',
    tableIcon: 'text-rose-600!',
    cardAccent: 'border-l-4 border-l-rose-600',
    summaryBar: 'bg-rose-50 border-rose-300 text-rose-950!',
  },
  {
    dot: 'bg-orange-600',
    pillIdle: 'bg-orange-50 hover:bg-orange-100 border-orange-300 hover:border-orange-500',
    pillIdleText: 'text-orange-950!',
    pillIdleBadge: 'bg-orange-600 text-white! border-orange-700',
    pillActive: 'bg-orange-600 hover:bg-orange-700 border-orange-700 ring-2 ring-orange-300 shadow-xs',
    pillActiveBadge: 'bg-white text-orange-800! border-orange-200',
    tableBadge: 'bg-orange-50 border-orange-300 text-orange-950!',
    tableIcon: 'text-orange-600!',
    cardAccent: 'border-l-4 border-l-orange-600',
    summaryBar: 'bg-orange-50 border-orange-300 text-orange-950!',
  },
  {
    dot: 'bg-teal-600',
    pillIdle: 'bg-teal-50 hover:bg-teal-100 border-teal-300 hover:border-teal-500',
    pillIdleText: 'text-teal-950!',
    pillIdleBadge: 'bg-teal-600 text-white! border-teal-700',
    pillActive: 'bg-teal-600 hover:bg-teal-700 border-teal-700 ring-2 ring-teal-300 shadow-xs',
    pillActiveBadge: 'bg-white text-teal-800! border-teal-200',
    tableBadge: 'bg-teal-50 border-teal-300 text-teal-950!',
    tableIcon: 'text-teal-600!',
    cardAccent: 'border-l-4 border-l-teal-600',
    summaryBar: 'bg-teal-50 border-teal-300 text-teal-950!',
  },
  {
    dot: 'bg-indigo-600',
    pillIdle: 'bg-indigo-50 hover:bg-indigo-100 border-indigo-300 hover:border-indigo-500',
    pillIdleText: 'text-indigo-950!',
    pillIdleBadge: 'bg-indigo-600 text-white! border-indigo-700',
    pillActive: 'bg-indigo-600 hover:bg-indigo-700 border-indigo-700 ring-2 ring-indigo-300 shadow-xs',
    pillActiveBadge: 'bg-white text-indigo-800! border-indigo-200',
    tableBadge: 'bg-indigo-50 border-indigo-300 text-indigo-950!',
    tableIcon: 'text-indigo-600!',
    cardAccent: 'border-l-4 border-l-indigo-600',
    summaryBar: 'bg-indigo-50 border-indigo-300 text-indigo-950!',
  },
  {
    dot: 'bg-cyan-600',
    pillIdle: 'bg-cyan-50 hover:bg-cyan-100 border-cyan-300 hover:border-cyan-500',
    pillIdleText: 'text-cyan-950!',
    pillIdleBadge: 'bg-cyan-600 text-white! border-cyan-700',
    pillActive: 'bg-cyan-600 hover:bg-cyan-700 border-cyan-700 ring-2 ring-cyan-300 shadow-xs',
    pillActiveBadge: 'bg-white text-cyan-800! border-cyan-200',
    tableBadge: 'bg-cyan-50 border-cyan-300 text-cyan-950!',
    tableIcon: 'text-cyan-600!',
    cardAccent: 'border-l-4 border-l-cyan-600',
    summaryBar: 'bg-cyan-50 border-cyan-300 text-cyan-950!',
  },
];

interface MultiRowItem {
  id: string;
  etaDateTime: string;
  estimatedTonnage: string | number;
  estimatedTruckCount: string | number;
  remarks: string;
}

interface ScheduleArrivalsProps {
  schedules: ArrivalSchedule[];
  purchaseOrders: PurchaseOrder[];
  transactions?: CoalTransaction[];
  isAdmin?: boolean;
  onSaveSchedule: (schedule: ArrivalSchedule | ArrivalSchedule[]) => void;
  onCheckInToSecurity?: (schedule: ArrivalSchedule) => void;
  onUpdateSchedule?: (schedule: ArrivalSchedule) => void;
  onDeleteSchedule?: (scheduleId: string) => void;
  onToggleScheduleLock?: (scheduleId: string) => void;
  onLockAllSchedules?: () => void;
  initialPoId?: string | null;
  onClearInitialPoId?: () => void;
  initialStatusFilter?: string | null;
  onClearInitialStatusFilter?: () => void;
}

export const ScheduleArrivals: React.FC<ScheduleArrivalsProps> = ({
  schedules,
  purchaseOrders,
  transactions = [],
  isAdmin = true,
  onSaveSchedule,
  onUpdateSchedule,
  onDeleteSchedule,
  onToggleScheduleLock,
  onLockAllSchedules,
  initialPoId,
  onClearInitialPoId,
  initialStatusFilter,
  onClearInitialStatusFilter,
}) => {
  const [statusFilter, setStatusFilter] = useState<string>(() => initialStatusFilter || 'ALL');
  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
      onClearInitialStatusFilter?.();
    }
  }, [initialStatusFilter, onClearInitialStatusFilter]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [deletingSchedule, setDeletingSchedule] = useState<ArrivalSchedule | null>(null);
  const [detailSchedule, setDetailSchedule] = useState<ArrivalSchedule | null>(null);
  const [inputMode, setInputMode] = useState<'MULTI'>('MULTI');
  const [isPdfDropdownOpen, setIsPdfDropdownOpen] = useState(false);
  const [pdfMenuAlign, setPdfMenuAlign] = useState<'left' | 'right'>('left');
  const [pdfSelectedSupplier, setPdfSelectedSupplier] = useState<string>('ALL');
  const pdfDropdownRef = useRef<HTMLDivElement | null>(null);
  const [isPoPdfDropdownOpen, setIsPoPdfDropdownOpen] = useState(false);
  const [poMenuAlign, setPoMenuAlign] = useState<'left' | 'right'>('left');
  const [poExportScope, setPoExportScope] = useState<SchedulePdfExportScope>('ALL_STATUS');
  const [poExportSearch, setPoExportSearch] = useState('');
  const poPdfDropdownRef = useRef<HTMLDivElement | null>(null);

  const computeDropdownAlign = (
    triggerWrapper: HTMLDivElement | null,
    menuWidth: number
  ): 'left' | 'right' => {
    if (!triggerWrapper || typeof window === 'undefined') return 'left';
    const triggerRect = triggerWrapper.getBoundingClientRect();
    const containerEl = triggerWrapper.closest('main');
    const containerRect = containerEl
      ? containerEl.getBoundingClientRect()
      : { left: 0, right: window.innerWidth };
    const maxRight = Math.min(containerRect.right, window.innerWidth) - 8;
    const minLeft = Math.max(containerRect.left, 0) + 8;
    const fitsLeftAligned = triggerRect.left + menuWidth <= maxRight;
    const fitsRightAligned = triggerRect.right - menuWidth >= minLeft;
    if (fitsLeftAligned) return 'left';
    if (fitsRightAligned) return 'right';
    return maxRight - triggerRect.left >= triggerRect.right - minLeft
      ? 'left'
      : 'right';
  };

  useEffect(() => {
    if (!detailSchedule) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDetailSchedule(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [detailSchedule]);

  useEffect(() => {
    if (!isPdfDropdownOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        pdfDropdownRef.current &&
        !pdfDropdownRef.current.contains(event.target as Node)
      ) {
        setIsPdfDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPdfDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPdfDropdownOpen]);

  useEffect(() => {
    if (!isPoPdfDropdownOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        poPdfDropdownRef.current &&
        !poPdfDropdownRef.current.contains(event.target as Node)
      ) {
        setIsPoPdfDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPoPdfDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPoPdfDropdownOpen]);

  // AI Schedule Advice state
  interface AiScheduleAdvice {
    ringkasanStrategi: string;
    rekomendasiDuaRitHarian: string;
    analisisAntreanDanStockpile: string;
    saranAksiCepat: string[];
    usulPembagianBaris?: Array<{
      tanggalEta: string;
      beratKg: number;
      jumlahArmada: number;
      keterangan: string;
    }>;
  }
  const [aiAdvice, setAiAdvice] = useState<AiScheduleAdvice | null>(null);
  const [isLoadingAiAdvice, setIsLoadingAiAdvice] = useState(false);
  const [aiAdviceError, setAiAdviceError] = useState<string | null>(null);

  // Manual Creation & Bulk Update Panel state
  const [isManualPanelOpen, setIsManualPanelOpen] = useState(true);
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);
  const [manualConfig, setManualConfig] = useState<{
    rowCount: string;
    startDate: string;
    ritsPerDay: number;
    tonnageKg: string;
    truckCount: string;
    remarksPrefix: string;
    startRitNumber: string;
    applyDate: boolean;
    applyTonnage: boolean;
    applyTruckCount: boolean;
    applyRemarks: boolean;
  }>({
    rowCount: '2',
    startDate: new Date().toISOString().slice(0, 10),
    ritsPerDay: 2,
    tonnageKg: '33000',
    truckCount: '1',
    remarksPrefix: 'PENGIRIMAN BATUBARA RIT KE-',
    startRitNumber: '1',
    applyDate: true,
    applyTonnage: true,
    applyTruckCount: true,
    applyRemarks: true,
  });

  // Per-column search filters for table headers
  const [colSearchId, setColSearchId] = useState('');
  const [colSearchPo, setColSearchPo] = useState('');
  const [colSearchEta, setColSearchEta] = useState('');
  const [colSearchWeek, setColSearchWeek] = useState('');
  const [colSearchTonnage, setColSearchTonnage] = useState('');
  const [colSearchTruck, setColSearchTruck] = useState('');
  const [colSearchSupplier, setColSearchSupplier] = useState('');
  const [colSearchStatus, setColSearchStatus] = useState('');
  const [colSearchRemarks, setColSearchRemarks] = useState('');
  const [isSupplierBreakdownOpen, setIsSupplierBreakdownOpen] = useState(false);

  const isAnyColFilterActive = Boolean(
    colSearchId ||
    colSearchPo ||
    colSearchEta ||
    colSearchWeek ||
    colSearchTonnage ||
    colSearchTruck ||
    colSearchSupplier ||
    colSearchStatus ||
    colSearchRemarks
  );

  const activeColFilterCount = [
    colSearchId,
    colSearchPo,
    colSearchEta,
    colSearchWeek,
    colSearchTonnage,
    colSearchTruck,
    colSearchSupplier,
    colSearchStatus,
    colSearchRemarks
  ].filter(Boolean).length;

  const handleResetColFilters = () => {
    setColSearchId('');
    setColSearchPo('');
    setColSearchEta('');
    setColSearchWeek('');
    setColSearchTonnage('');
    setColSearchTruck('');
    setColSearchSupplier('');
    setColSearchStatus('');
    setColSearchRemarks('');
  };

  // State for Revising / Editing an existing schedule
  const [editingSchedule, setEditingSchedule] = useState<ArrivalSchedule | null>(null);
  const [editScheduleData, setEditScheduleData] = useState<{
    poId: string;
    etaDateTime: string;
    estimatedTonnage: string | number;
    estimatedTruckCount: string | number;
    status: ArrivalSchedule['status'];
    remarks: string;
    isLocked: boolean;
  }>({
    poId: '',
    etaDateTime: '',
    estimatedTonnage: '',
    estimatedTruckCount: 1,
    status: 'ON_WAY',
    remarks: '',
    isLocked: true,
  });

  const activePos = purchaseOrders.filter(
    (po) =>
      po.status === 'ACTIVE' &&
      !computePoOperationalSummary(po, schedules, transactions).isClosedByQuota
  );

  // Date only formatter DD/MM/YYYY
  const formatDateOnly = (dateStr: string) => {
    if (!dateStr) return '-';
    const cleanStr = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
    const parts = cleanStr.split('-');
    if (parts.length === 3) {
      const [y, m, d] = parts;
      return `${d}/${m}/${y}`;
    }
    return dateStr;
  };

  const formatDateTimeDisplay = (dateStr?: string) => {
    if (!dateStr) return '-';
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) return dateStr;
    return parsed.toLocaleString('id-ID', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Selected PO in Modal (starts empty unless opened directly for a specific PO so user must pick a PO vendor first)
  const initialSelectedPoId = initialPoId || '';
  const [selectedPoId, setSelectedPoId] = useState<string>(initialSelectedPoId);

  // Single Form State (Allows fluid manual typing and revision)
  const [singleFormData, setSingleFormData] = useState<{
    etaDateTime: string;
    estimatedTonnage: string | number;
    estimatedTruckCount: string | number;
    originMine: string;
    remarks: string;
  }>({
    etaDateTime: new Date().toISOString().slice(0, 10),
    estimatedTonnage: '33000',
    estimatedTruckCount: 1,
    originMine: '',
    remarks: '',
  });

  // Multi Rows State for Batch Adding (starts empty until user adds/generates schedule rows)
  const [multiRows, setMultiRows] = useState<MultiRowItem[]>([]);

  // Default interval hours for subsequent rows
  const defaultIntervalHours = 2;

  // Batas minimum & standar 1 Ritase pengiriman (33.000 Kg = 33 Ton / 1 Rit)
  const STANDARD_RIT_KG = 33000;
  const MIN_PO_REMAINING_FOR_SCHEDULE_KG = STANDARD_RIT_KG;

  const getPoRemainingQuotaKg = (po?: PurchaseOrder | null) =>
    po ? computePoOperationalSummary(po, schedules, transactions).remainingKg : 0;

  // Hitung total jadwal aktif yang sudah tersimpan (belum selesai timbang/dibatalkan) agar tidak terjadi double-deduction
  const getPoPendingScheduledStats = (
    po?: PurchaseOrder | null,
    excludeScheduleId?: string
  ) => {
    if (!po) return { pendingCount: 0, pendingKg: 0 };
    const poSchs = schedules.filter(
      (s) =>
        s.poId === po.id &&
        s.id !== excludeScheduleId &&
        s.status !== 'CANCELLED' &&
        s.status !== 'REJECTED'
    );
    const completedSchIds = new Set<string>();
    poSchs.forEach((s) => {
      if (s.status === 'COMPLETED') completedSchIds.add(s.id);
    });
    let unlinkedCompletedTxCount = 0;
    transactions.forEach((t) => {
      if (t.status !== 'COMPLETED') return;
      const samePo =
        t.poId === po.id ||
        (Boolean(po.poNumber) &&
          (t.poNumber || '').trim().toUpperCase() === po.poNumber.trim().toUpperCase());
      if (!samePo) return;
      if (t.scheduleId && poSchs.some((s) => s.id === t.scheduleId)) {
        completedSchIds.add(t.scheduleId);
      } else {
        unlinkedCompletedTxCount += 1;
      }
    });
    const rawPending = poSchs
      .filter((s) => !completedSchIds.has(s.id))
      .sort(
        (a, b) =>
          new Date(b.createdAt || b.etaDateTime || 0).getTime() -
          new Date(a.createdAt || a.etaDateTime || 0).getTime()
      );
    const effectivePendingCount = Math.max(0, rawPending.length - unlinkedCompletedTxCount);
    const effectivePending = rawPending.slice(0, effectivePendingCount);
    const pendingKg = effectivePending.reduce(
      (sum, s) => sum + Math.max(0, Number(s.estimatedTonnage || 0)),
      0
    );
    return { pendingCount: effectivePendingCount, pendingKg };
  };

  // Sisa kuota siap dijadwalkan sebelum pengurangan draf input saat ini
  const getPoBaseAvailableKg = (po?: PurchaseOrder | null, excludeScheduleId?: string) => {
    if (!po) return 0;
    const actualRem = getPoRemainingQuotaKg(po);
    const { pendingKg } = getPoPendingScheduledStats(po, excludeScheduleId);
    return Math.max(0, actualRem - pendingKg);
  };

  const getPoClosedRejectionMessage = (po: PurchaseOrder) => {
    const actualRemKg = getPoRemainingQuotaKg(po);
    if (actualRemKg < MIN_PO_REMAINING_FOR_SCHEDULE_KG) {
      const remTons = (actualRemKg / 1000).toLocaleString('id-ID', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      return `Penambahan jadwal ditolak: Sisa kuota stok PO ${po.poNumber} (${po.supplierName}) tersisa ${actualRemKg.toLocaleString('id-ID')} Kg (${remTons} Ton), sudah kurang dari 33.000 Kg (33 Ton). PO dianggap sudah CLOSE sehingga supplier ini tidak dapat ditambahkan jadwal pengiriman lagi.`;
    }
    const { pendingCount } = getPoPendingScheduledStats(po);
    const baseAvailKg = getPoBaseAvailableKg(po);
    return `Penambahan jadwal ditolak: Seluruh estimasi ritase untuk PO ${po.poNumber} (${po.supplierName}) sudah terjadwal (${pendingCount} rit aktif). Saldo sisa kuota belum terjadwal tinggal ${baseAvailKg.toLocaleString('id-ID')} Kg (< 33.000 Kg / 1 Rit).`;
  };

  // Watch for initialPoId passed from PO Management
  useEffect(() => {
    if (initialPoId) {
      const targetPo = purchaseOrders.find((p) => p.id === initialPoId);
      const existingCount = schedules.filter((s) => s.poId === initialPoId).length;
      setSelectedPoId(initialPoId);
      setMultiRows([]);
      setManualConfig((prev) => ({
        ...prev,
        startRitNumber: String(existingCount + 1),
      }));
      setManualFeedback(null);
      if (targetPo && getPoBaseAvailableKg(targetPo) < MIN_PO_REMAINING_FOR_SCHEDULE_KG) {
        setIsManualPanelOpen(false);
        setCreateError(getPoClosedRejectionMessage(targetPo));
      } else {
        setCreateError(null);
      }
      setIsModalOpen(true);
      if (onClearInitialPoId) {
        onClearInitialPoId();
      }
    }
  }, [initialPoId, onClearInitialPoId]);

  // Selected PO object (only active once user explicitly selects a PO)
  const currentPo = selectedPoId
    ? purchaseOrders.find((p) => p.id === selectedPoId)
    : undefined;
  const hasSelectedPo = Boolean(currentPo);

  // Count existing schedules for the currently selected PO
  const poExistingSchedules = currentPo
    ? schedules.filter((s) => s.poId === currentPo.id)
    : [];
  const poScheduleCount = poExistingSchedules.length;

  const poRemainingKg = getPoRemainingQuotaKg(currentPo);
  const { pendingCount: poPendingScheduledCount, pendingKg: poPendingScheduledKg } =
    getPoPendingScheduledStats(currentPo);
  const poBaseAvailableKg = Math.max(0, poRemainingKg - poPendingScheduledKg);
  const draftScheduledKg = multiRows.reduce(
    (sum, r) => sum + Math.max(0, Number(r.estimatedTonnage || 0)),
    0
  );
  const poLiveRemainingKg = Math.max(0, poBaseAvailableKg - draftScheduledKg);
  const poBaseEstimatedRits = Math.floor(poBaseAvailableKg / STANDARD_RIT_KG);
  const poLiveRemainingRits = Math.floor(poLiveRemainingKg / STANDARD_RIT_KG);
  const maxSchedulableRits = poBaseEstimatedRits;

  const isPoClosedByMinQuota =
    Boolean(currentPo) && poRemainingKg < MIN_PO_REMAINING_FOR_SCHEDULE_KG;
  const isAllQuotaScheduled =
    Boolean(currentPo) && !isPoClosedByMinQuota && poBaseAvailableKg < MIN_PO_REMAINING_FOR_SCHEDULE_KG;
  const isSchedulingBlocked = !hasSelectedPo || isPoClosedByMinQuota || isAllQuotaScheduled;
  const poUnscheduledKg = poLiveRemainingKg;

  // Per-date aggregation (combining existing active schedules + current modal draft rows)
  const sameDayOverview = (() => {
    const map = new Map<
      string,
      {
        date: string;
        existingSchedulesSameDate: number;
        existingTrucksSameDate: number;
        existingTonnageSameDate: number;
        draftRowsSameDate: number;
        draftTrucksSameDate: number;
        draftTonnageSameDate: number;
      }
    >();

    const ensureEntry = (date: string) => {
      if (!map.has(date)) {
        map.set(date, {
          date,
          existingSchedulesSameDate: 0,
          existingTrucksSameDate: 0,
          existingTonnageSameDate: 0,
          draftRowsSameDate: 0,
          draftTrucksSameDate: 0,
          draftTonnageSameDate: 0,
        });
      }
      return map.get(date)!;
    };

    schedules.forEach((sch) => {
      if (sch.status === 'CANCELLED' || !sch.etaDateTime) return;
      const dateKey = sch.etaDateTime.slice(0, 10);
      const entry = ensureEntry(dateKey);
      entry.existingSchedulesSameDate += 1;
      entry.existingTrucksSameDate += Math.max(1, Number(sch.estimatedTruckCount || 1));
      entry.existingTonnageSameDate += Number(sch.estimatedTonnage || 0);
    });

    multiRows.forEach((row) => {
      if (!row.etaDateTime) return;
      const dateKey = row.etaDateTime.slice(0, 10);
      const entry = ensureEntry(dateKey);
      entry.draftRowsSameDate += 1;
      entry.draftTrucksSameDate += Math.max(1, Number(row.estimatedTruckCount || 1));
      entry.draftTonnageSameDate += Number(row.estimatedTonnage || 0);
    });

    return Array.from(map.values())
      .filter((d) => d.draftRowsSameDate > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
  })();

  const OPERATIONAL_PROGRESS_STATUSES = new Set([
    'ARRIVED_GATE',
    'GATE_IN',
    'TIMBANG_MASUK',
    'QC_CHECK',
    'BONGKAR',
    'TIMBANG_KELUAR',
    'GATE_OUT',
    'COMPLETED',
    'REJECTED',
  ]);

  // Temukan transaksi operasional terbaru yang terhubung dengan jadwal ini
  const getLinkedTransaction = (sch: ArrivalSchedule): CoalTransaction | undefined =>
    getLinkedTransactionForSchedule(sch, transactions);

  // Tanggal Hari Ini (waktu lokal perangkat, otomatis refresh jika berganti hari)
  const getLocalTodayKey = getLocalTodayDateKey;

  const [todayDateKey, setTodayDateKey] = useState<string>(() => getLocalTodayKey());

  useEffect(() => {
    const timer = window.setInterval(() => {
      const currentKey = getLocalTodayKey();
      setTodayDateKey((prev) => (prev === currentKey ? prev : currentKey));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const extractEtaDateKey = extractScheduleEtaDateKey;

  // Status kedatangan efektif (otomatis mengikuti transaksi operasional & perbandingan Tgl ETA vs hari ini)
  const getEffectiveScheduleStatus = (sch: ArrivalSchedule): string =>
    computeEffectiveScheduleStatus(sch, transactions, todayDateKey);

  // Helper to detect if a schedule is overdue (past ETA date and hasn't arrived)
  const isScheduleOverdue = (sch: ArrivalSchedule) => {
    const eff = getEffectiveScheduleStatus(sch);
    return eff === 'OVERDUE';
  };

  const getScheduleStatusBadge = (sch: ArrivalSchedule) => {
    const eff = getEffectiveScheduleStatus(sch);
    switch (eff) {
      case 'CANCELLED':
        return {
          label: 'Batal / No-Show',
          badgeStyle: 'text-rose-700 bg-rose-50 border-rose-300 font-semibold',
        };
      case 'OVERDUE':
        return {
          label: 'Lewat Jadwal (Overdue)',
          badgeStyle: 'text-amber-800 bg-amber-100 border-amber-400 font-bold',
        };
      case 'ARRIVED_GATE':
      case 'GATE_IN':
        return {
          label: 'Tiba di Pos Security',
          badgeStyle: 'text-blue-800 bg-blue-50 border-blue-300 font-semibold',
        };
      case 'TIMBANG_MASUK':
        return {
          label: 'Timbang Masuk (Gross)',
          badgeStyle: 'text-amber-800 bg-amber-50 border-amber-300 font-semibold',
        };
      case 'BONGKAR':
      case 'QC_CHECK':
        return {
          label: 'Bongkar di Stockpile',
          badgeStyle: 'text-sky-800 bg-sky-50 border-sky-300 font-semibold',
        };
      case 'TIMBANG_KELUAR':
        return {
          label: 'Timbang Keluar (Tare)',
          badgeStyle: 'text-teal-800 bg-teal-50 border-teal-300 font-semibold',
        };
      case 'GATE_OUT':
        return {
          label: 'Menunggu Gate Out',
          badgeStyle: 'text-indigo-800 bg-indigo-50 border-indigo-300 font-semibold',
        };
      case 'COMPLETED':
        return {
          label: 'Selesai (Sudah Keluar)',
          badgeStyle: 'text-emerald-800 bg-emerald-100 border-emerald-400 font-bold',
        };
      case 'REJECTED':
        return {
          label: 'Ditolak / Retur',
          badgeStyle: 'text-rose-800 bg-rose-100 border-rose-400 font-bold',
        };
      case 'ON_WAY':
        return {
          label: 'On Progress',
          badgeStyle: 'text-sky-800 bg-sky-50 border-sky-300 font-semibold',
        };
      default:
        return {
          label: 'Wait Progress',
          badgeStyle: 'text-amber-800 bg-amber-50 border-amber-300 font-semibold',
        };
    }
  };

  // Daftar nama supplier terdaftar (dari Jadwal, PO, dan Transaksi) diurutkan alfabetis
  const registeredSupplierOptions = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();

    const ensureSupplier = (rawName?: string | null) => {
      const normalized = normalizeSupplierName(rawName);
      if (!normalized) return null;
      const key = normalized.toUpperCase();
      if (!map.has(key)) {
        map.set(key, { name: normalized, count: 0 });
      }
      return map.get(key)!;
    };

    purchaseOrders.forEach((po) => ensureSupplier(po.supplierName));
    transactions.forEach((tx) => ensureSupplier(tx.supplierName));
    schedules.forEach((sch) => {
      const entry = ensureSupplier(sch.supplierName);
      if (entry) {
        entry.count += 1;
      }
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'id-ID'));
  }, [schedules, purchaseOrders, transactions]);

  // Urutan Tanggal ETA: default 'desc' (tanggal ETA paling akhir/terbaru di posisi atas)
  const [etaSortDir, setEtaSortDir] = useState<'desc' | 'asc'>('desc');

  // Tanggal hari ini (todayDateKey) & extractEtaDateKey sudah didefinisikan di atas untuk getEffectiveScheduleStatus

  const isScheduleEtaToday = (sch: ArrivalSchedule): boolean => {
    const effStatus = getEffectiveScheduleStatus(sch);
    if (effStatus === 'CANCELLED') return false;
    return extractEtaDateKey(sch.etaDateTime) === todayDateKey;
  };

  const todayFormattedLabel = (() => {
    const [y, m, d] = todayDateKey.split('-');
    return y && m && d ? `${d}/${m}/${y}` : todayDateKey;
  })();

  const todaySchedules = schedules.filter((sch) => isScheduleEtaToday(sch));
  const todayTotalKg = todaySchedules.reduce(
    (sum, s) => sum + (Number(s.estimatedTonnage) || 0),
    0
  );
  const isFilteringTodayEta = colSearchEta.trim() === todayFormattedLabel;

  const parseEtaSortValue = (raw?: string): number => {
    if (!raw) return 0;
    const trimmed = raw.trim();
    // Format YYYY-MM-DD atau ISO
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      const y = Number(isoMatch[1]);
      const m = Number(isoMatch[2]) - 1;
      const d = Number(isoMatch[3]);
      return new Date(y, m, d).getTime();
    }
    // Format DD/MM/YYYY
    const idMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (idMatch) {
      const d = Number(idMatch[1]);
      const m = Number(idMatch[2]) - 1;
      const y = Number(idMatch[3]);
      return new Date(y, m, d).getTime();
    }
    const parsed = new Date(trimmed).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  };

  const getScheduleWeekMeta = (etaDateTime?: string) => {
    if (!etaDateTime) return null;
    const datePart = etaDateTime.slice(0, 10);
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
    const parsed = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
      : new Date(etaDateTime);
    if (Number.isNaN(parsed.getTime())) return null;
    return getISOWeekInfo(parsed);
  };

  const matchesWeekSearchFilter = (sch: ArrivalSchedule, query: string): boolean => {
    const q = query.toLowerCase().trim();
    if (!q) return true;
    const wkInfo = getScheduleWeekMeta(sch.etaDateTime);
    if (!wkInfo) return false;
    const searchable = `w-${wkInfo.weekNumber} w${wkInfo.weekNumber} week ${wkInfo.weekNumber} minggu ${wkInfo.weekNumber} ${wkInfo.shortLabel} ${wkInfo.rangeShort}`.toLowerCase();
    return searchable.includes(q);
  };

  // Urutan kronologis konsisten (Tgl ETA naik → nomor RIT naik → createdAt naik → ID naik)
  const compareSchedulesChronologically = (a: ArrivalSchedule, b: ArrivalSchedule): number => {
    const etaA = parseEtaSortValue(a.etaDateTime);
    const etaB = parseEtaSortValue(b.etaDateTime);
    if (etaA !== etaB) return etaA - etaB;

    const ritA = extractRitNumberFromText(a.remarks);
    const ritB = extractRitNumberFromText(b.remarks);
    if (ritA !== null && ritB !== null && ritA !== ritB) {
      return ritA - ritB;
    }

    const createdA = new Date(a.createdAt || 0).getTime() || 0;
    const createdB = new Date(b.createdAt || 0).getTime() || 0;
    if (createdA !== createdB) return createdA - createdB;

    return a.id.localeCompare(b.id);
  };

  // Peta nomor urut (#1/N s/d #N/N) per PO berdasarkan urutan kronologis Tgl ETA & RIT
  const poSequenceMap = useMemo(() => {
    const grouped = new Map<string, ArrivalSchedule[]>();
    schedules.forEach((s) => {
      const key = s.poId || s.poNumber || 'UNKNOWN';
      const list = grouped.get(key) || [];
      list.push(s);
      grouped.set(key, list);
    });

    const seqMap = new Map<string, { index: number; total: number }>();
    grouped.forEach((list) => {
      const sorted = [...list].sort(compareSchedulesChronologically);
      const total = sorted.length;
      sorted.forEach((item, idx) => {
        seqMap.set(item.id, { index: idx, total });
      });
    });
    return seqMap;
  }, [schedules]);

  // Helper pencocokan filter selain filter Supplier (dipakai untuk daftar tabel & breakdown per supplier)
  const matchesNonSupplierFilters = (sch: ArrivalSchedule): boolean => {
    const effStatus = getEffectiveScheduleStatus(sch);

    // 1. Top Bar Status Filter
    if (statusFilter !== 'ALL') {
      if (statusFilter === 'IN_PROCESS') {
        if (!OPERATIONAL_PROGRESS_STATUSES.has(effStatus) || effStatus === 'COMPLETED' || effStatus === 'REJECTED') {
          return false;
        }
      } else if (effStatus !== statusFilter) {
        return false;
      }
    }

    // 3. Col Search: ID Jadwal
    if (colSearchId) {
      const q = colSearchId.toLowerCase().trim();
      if (!sch.id.toLowerCase().includes(q)) return false;
    }

    // 4. Col Search: Nomor PO & Kuota
    if (colSearchPo) {
      const q = colSearchPo.toLowerCase().trim();
      if (!sch.poNumber.toLowerCase().includes(q)) return false;
    }

    // 5. Col Search: Tanggal Estimasi Tiba (ETA)
    if (colSearchEta) {
      const q = colSearchEta.toLowerCase().trim();
      const rawEta = sch.etaDateTime || '';
      const formattedEta = formatDateOnly(rawEta).toLowerCase();
      if (!rawEta.toLowerCase().includes(q) && !formattedEta.includes(q)) return false;
    }

    // 5b. Col Search: Week berdasarkan Tgl ETA
    if (colSearchWeek && !matchesWeekSearchFilter(sch, colSearchWeek)) {
      return false;
    }

    // 6. Col Search: Estimasi Berat Muatan (Kg)
    if (colSearchTonnage) {
      const q = colSearchTonnage.toLowerCase().trim().replace(/[,.]/g, '');
      const rawTon = String(sch.estimatedTonnage);
      const formattedTon = Number(sch.estimatedTonnage).toLocaleString('id-ID');
      const tonVal = (Number(sch.estimatedTonnage) / 1000).toString();
      if (!rawTon.includes(q) && !formattedTon.includes(colSearchTonnage.trim()) && !tonVal.includes(q)) return false;
    }

    // 7. Col Search: Estimasi Ritase
    if (colSearchTruck) {
      const q = colSearchTruck.trim();
      const truckCount = String(sch.estimatedTruckCount || 1);
      if (!truckCount.includes(q)) return false;
    }

    // 9. Col Search: Status Kedatangan
    if (colSearchStatus) {
      if (colSearchStatus === 'IN_PROCESS') {
        if (!OPERATIONAL_PROGRESS_STATUSES.has(effStatus) || effStatus === 'COMPLETED' || effStatus === 'REJECTED') {
          return false;
        }
      } else if (effStatus !== colSearchStatus) {
        return false;
      }
    }

    // 10. Col Search: Keterangan
    if (colSearchRemarks) {
      const q = colSearchRemarks.toLowerCase().trim();
      const remarks = (sch.remarks || '').toLowerCase();
      if (!remarks.includes(q)) return false;
    }

    return true;
  };

  // Breakdown jumlah rit & tonase per supplier (mengikuti filter status & pencarian aktif selain filter supplier)
  const supplierBreakdownSchedules = schedules.filter(matchesNonSupplierFilters);
  const supplierRitBreakdown = (() => {
    const map = new Map<
      string,
      {
        supplierName: string;
        scheduleCount: number;
        ritCount: number;
        totalKg: number;
        completedCount: number;
        onProgressCount: number;
      }
    >();

    supplierBreakdownSchedules.forEach((sch) => {
      const name = (sch.supplierName || '').trim() || 'Tanpa Supplier';
      const key = name.toLowerCase();
      const rit = Math.max(1, Math.round(Number(sch.estimatedTruckCount || 1)));
      const kg = Math.max(0, Number(sch.estimatedTonnage || 0));
      const eff = getEffectiveScheduleStatus(sch);
      const existing = map.get(key) || {
        supplierName: name,
        scheduleCount: 0,
        ritCount: 0,
        totalKg: 0,
        completedCount: 0,
        onProgressCount: 0,
      };
      existing.scheduleCount += 1;
      existing.ritCount += rit;
      existing.totalKg += kg;
      if (eff === 'COMPLETED') {
        existing.completedCount += 1;
      } else if (eff !== 'CANCELLED' && eff !== 'REJECTED') {
        existing.onProgressCount += 1;
      }
      map.set(key, existing);
    });

    return Array.from(map.values()).sort(
      (a, b) => b.ritCount - a.ritCount || a.supplierName.localeCompare(b.supplierName, 'id')
    );
  })();
  const totalBreakdownRits = supplierRitBreakdown.reduce((acc, s) => acc + s.ritCount, 0);

  // Warna konsisten per supplier (berdasarkan daftar unik supplier di seluruh jadwal agar warna tidak berubah saat filter)
  const supplierColorMap = useMemo(() => {
    const uniqueNames = Array.from(
      new Set(
        schedules.map((sch) => ((sch.supplierName || '').trim() || 'Tanpa Supplier').toLowerCase())
      )
    ).sort((a, b) => a.localeCompare(b, 'id'));

    const map = new Map<string, SupplierColorTheme>();
    uniqueNames.forEach((key, idx) => {
      map.set(key, SUPPLIER_COLOR_PALETTE[idx % SUPPLIER_COLOR_PALETTE.length]);
    });
    return map;
  }, [schedules]);

  const getSupplierColor = (supplierName?: string): SupplierColorTheme => {
    const key = ((supplierName || '').trim() || 'Tanpa Supplier').toLowerCase();
    return supplierColorMap.get(key) || SUPPLIER_COLOR_PALETTE[0];
  };

  const selectedSupplierBreakdown = useMemo(() => {
    if (!colSearchSupplier.trim()) return null;
    const key = colSearchSupplier.trim().toLowerCase();
    return (
      supplierRitBreakdown.find(
        (item) => item.supplierName.trim().toLowerCase() === key
      ) || null
    );
  }, [colSearchSupplier, supplierRitBreakdown]);

  // Filtered schedules for table view & mobile cards, sorted by Tgl ETA
  const filteredSchedules = supplierBreakdownSchedules
    .filter((sch) => {
      // 8. Col Filter: Nama Supplier (Dropdown Supplier Terdaftar)
      if (colSearchSupplier) {
        const selectedSup = colSearchSupplier.trim().toLowerCase();
        if ((sch.supplierName || '').trim().toLowerCase() !== selectedSup) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const cmp = compareSchedulesChronologically(a, b);
      return etaSortDir === 'desc' ? -cmp : cmp;
    });

  // Helper filter non-status untuk Download PDF Jadwal (On Progress & Selesai)
  const matchesNonStatusColumnFilters = (sch: ArrivalSchedule): boolean => {
    if (colSearchId) {
      const q = colSearchId.toLowerCase().trim();
      if (!sch.id.toLowerCase().includes(q)) return false;
    }
    if (colSearchPo) {
      const q = colSearchPo.toLowerCase().trim();
      if (!sch.poNumber.toLowerCase().includes(q)) return false;
    }
    if (colSearchEta) {
      const q = colSearchEta.toLowerCase().trim();
      const rawEta = sch.etaDateTime || '';
      const formattedEta = formatDateOnly(rawEta).toLowerCase();
      if (!rawEta.toLowerCase().includes(q) && !formattedEta.includes(q)) return false;
    }
    if (colSearchWeek && !matchesWeekSearchFilter(sch, colSearchWeek)) {
      return false;
    }
    if (colSearchTonnage) {
      const q = colSearchTonnage.toLowerCase().trim().replace(/[,.]/g, '');
      const rawTon = String(sch.estimatedTonnage);
      const formattedTon = Number(sch.estimatedTonnage).toLocaleString('id-ID');
      const tonVal = (Number(sch.estimatedTonnage) / 1000).toString();
      if (!rawTon.includes(q) && !formattedTon.includes(colSearchTonnage.trim()) && !tonVal.includes(q)) return false;
    }
    if (colSearchTruck) {
      const q = colSearchTruck.trim();
      const truckCount = String(sch.estimatedTruckCount || 1);
      if (!truckCount.includes(q)) return false;
    }
    if (colSearchSupplier) {
      const selectedSup = colSearchSupplier.trim().toLowerCase();
      if ((sch.supplierName || '').trim().toLowerCase() !== selectedSup) return false;
    }
    if (colSearchRemarks) {
      const q = colSearchRemarks.toLowerCase().trim();
      const remarks = (sch.remarks || '').toLowerCase();
      if (!remarks.includes(q)) return false;
    }
    return true;
  };

  const pdfExportBaseSchedules = schedules
    .filter((sch) => {
      const eff = getEffectiveScheduleStatus(sch);
      if (eff !== 'SCHEDULED' && eff !== 'ON_WAY' && eff !== 'COMPLETED') return false;
      return matchesNonStatusColumnFilters(sch);
    })
    .sort(compareSchedulesChronologically);

  const pdfAllStatusTotalCount = pdfExportBaseSchedules.length;

  const pdfRegisteredSuppliers = (() => {
    const map = new Map<
      string,
      {
        supplierName: string;
        waitProgressCount: number;
        onProgressCount: number;
        completedCount: number;
        totalCount: number;
      }
    >();

    const ensureVendor = (rawName?: string | null) => {
      const normalized = normalizeSupplierName(rawName) || 'Vendor Tidak Diketahui';
      const key = normalized.toUpperCase();
      if (!map.has(key)) {
        map.set(key, {
          supplierName: normalized,
          waitProgressCount: 0,
          onProgressCount: 0,
          completedCount: 0,
          totalCount: 0,
        });
      }
      return map.get(key)!;
    };

    registeredSupplierOptions.forEach((opt) => ensureVendor(opt.name));

    pdfExportBaseSchedules.forEach((sch) => {
      const entry = ensureVendor(sch.supplierName);
      const eff = getEffectiveScheduleStatus(sch);
      entry.totalCount += 1;
      if (eff === 'SCHEDULED') {
        entry.waitProgressCount += 1;
      } else if (eff === 'ON_WAY') {
        entry.onProgressCount += 1;
      } else if (eff === 'COMPLETED') {
        entry.completedCount += 1;
      }
    });

    return Array.from(map.values()).sort((a, b) =>
      a.supplierName.localeCompare(b.supplierName, 'id-ID')
    );
  })();

  const pdfScopedSchedules =
    pdfSelectedSupplier === 'ALL'
      ? pdfExportBaseSchedules
      : pdfExportBaseSchedules.filter((sch) => {
          const sup = normalizeSupplierName(sch.supplierName) || 'Vendor Tidak Diketahui';
          return sup.toUpperCase() === pdfSelectedSupplier.toUpperCase();
        });

  const pdfWaitProgressCount = pdfScopedSchedules.filter(
    (s) => getEffectiveScheduleStatus(s) === 'SCHEDULED'
  ).length;
  const pdfOnProgressCount = pdfScopedSchedules.filter(
    (s) => getEffectiveScheduleStatus(s) === 'ON_WAY'
  ).length;
  const pdfCompletedCount = pdfScopedSchedules.filter(
    (s) => getEffectiveScheduleStatus(s) === 'COMPLETED'
  ).length;
  const pdfCombinedCount = pdfWaitProgressCount + pdfOnProgressCount + pdfCompletedCount;

  const pdfSchedulesByWeek = (() => {
    const map = new Map<
      string,
      {
        weekKey: string;
        weekNumber: number;
        shortLabel: string;
        rangeShort: string;
        fullLabel: string;
        count: number;
        waitProgressCount: number;
        onProgressCount: number;
        completedCount: number;
      }
    >();

    pdfScopedSchedules.forEach((sch) => {
      const info = getScheduleWeekMeta(sch.etaDateTime);
      if (!info) return;
      const eff = getEffectiveScheduleStatus(sch);
      const existing = map.get(info.weekKey) || {
        weekKey: info.weekKey,
        weekNumber: info.weekNumber,
        shortLabel: info.shortLabel,
        rangeShort: info.rangeShort,
        fullLabel: info.fullLabel,
        count: 0,
        waitProgressCount: 0,
        onProgressCount: 0,
        completedCount: 0,
      };
      existing.count += 1;
      if (eff === 'COMPLETED') {
        existing.completedCount += 1;
      } else if (eff === 'ON_WAY') {
        existing.onProgressCount += 1;
      } else {
        existing.waitProgressCount += 1;
      }
      map.set(info.weekKey, existing);
    });

    return Array.from(map.values()).sort((a, b) => b.weekKey.localeCompare(a.weekKey));
  })();

  const handleDownloadSchedulePdf = (
    scope: SchedulePdfExportScope,
    vendorName?: string,
    weeklyOptions?: {
      weekKey?: string;
      weekLabel?: string;
      groupByWeek?: boolean;
    }
  ) => {
    const effectiveVendorName =
      vendorName !== undefined
        ? vendorName
        : pdfSelectedSupplier !== 'ALL'
          ? pdfSelectedSupplier
          : undefined;

    const targetList = pdfExportBaseSchedules.filter((sch) => {
      const eff = getEffectiveScheduleStatus(sch);
      const matchesScope =
        scope === 'WAIT_PROGRESS'
          ? eff === 'SCHEDULED'
          : scope === 'ON_WAY'
            ? eff === 'ON_WAY'
            : scope === 'COMPLETED'
              ? eff === 'COMPLETED'
              : eff === 'SCHEDULED' || eff === 'ON_WAY' || eff === 'COMPLETED';
      if (!matchesScope) return false;
      if (effectiveVendorName) {
        const sup = normalizeSupplierName(sch.supplierName) || 'Vendor Tidak Diketahui';
        if (sup.toUpperCase() !== effectiveVendorName.trim().toUpperCase()) return false;
      }
      if (weeklyOptions?.weekKey) {
        const info = getScheduleWeekMeta(sch.etaDateTime);
        if (!info || info.weekKey !== weeklyOptions.weekKey) return false;
      }
      return true;
    });

    if (targetList.length === 0) return;

    const poGroups = new Map<string, ArrivalSchedule[]>();
    schedules.forEach((s) => {
      const list = poGroups.get(s.poId) || [];
      list.push(s);
      poGroups.set(s.poId, list);
    });

    const items: SchedulePdfItem[] = targetList.map((sch) => {
      const rawEff = getEffectiveScheduleStatus(sch);
      const eff: SchedulePdfItem['effectiveStatus'] =
        rawEff === 'COMPLETED'
          ? 'COMPLETED'
          : rawEff === 'ON_WAY'
            ? 'ON_WAY'
            : 'WAIT_PROGRESS';
      const seqInfo = poSequenceMap.get(sch.id);
      const poAll = poGroups.get(sch.poId) || [sch];
      const poIdx = poAll.findIndex((s) => s.id === sch.id);
      const badge = getScheduleStatusBadge(sch);
      const weekInfo = getScheduleWeekMeta(sch.etaDateTime);
      return {
        schedule: sch,
        effectiveStatus: eff,
        statusLabel: badge.label,
        poQuotaLabel: seqInfo
          ? `#${seqInfo.index + 1}/${seqInfo.total}`
          : `#${poIdx >= 0 ? poIdx + 1 : 1}/${poAll.length}`,
        etaLabel: formatDateOnly(sch.etaDateTime),
        weekKey: weekInfo?.weekKey,
        weekLabel: weekInfo?.fullLabel,
        linkedTransaction: getLinkedTransaction(sch),
      };
    });

    const filterParts: string[] = [];
    if (colSearchSupplier && !effectiveVendorName) filterParts.push(`Supplier: ${colSearchSupplier}`);
    if (colSearchPo) filterParts.push(`PO: ${colSearchPo}`);
    if (colSearchEta) filterParts.push(`ETA: ${colSearchEta}`);
    if (colSearchWeek) filterParts.push(`Week: ${colSearchWeek}`);
    if (colSearchId) filterParts.push(`ID: ${colSearchId}`);
    if (colSearchRemarks) filterParts.push(`Ket: ${colSearchRemarks}`);

    exportScheduleArrivalsPdf({
      scope,
      items,
      vendorName: effectiveVendorName,
      weekKey: weeklyOptions?.weekKey,
      weekLabel: weeklyOptions?.weekLabel,
      groupByWeek: weeklyOptions?.groupByWeek,
      activeFilterNote: filterParts.length > 0 ? filterParts.join(' · ') : undefined,
    });
  };

  const pdfSchedulesByPo = (() => {
    const map = new Map<
      string,
      {
        poKey: string;
        poNumber: string;
        supplierName: string;
        matchedPo?: PurchaseOrder;
        waitProgressCount: number;
        onProgressCount: number;
        completedCount: number;
        totalCount: number;
        totalEstimatedKg: number;
        latestEtaMs: number;
      }
    >();

    pdfExportBaseSchedules.forEach((sch) => {
      const matchedPo =
        (sch.poId ? purchaseOrders.find((p) => p.id === sch.poId) : undefined) ||
        purchaseOrders.find(
          (p) =>
            (p.poNumber || '').trim().toUpperCase() ===
            (sch.poNumber || '').trim().toUpperCase()
        );
      const poNumber = (sch.poNumber || matchedPo?.poNumber || sch.poId || 'TANPA-PO').trim();
      const poKey = poNumber.toUpperCase();
      const supplierName =
        normalizeSupplierName(sch.supplierName || matchedPo?.supplierName) ||
        'Vendor Tidak Diketahui';
      const eff = getEffectiveScheduleStatus(sch);
      const etaMs = parseEtaSortValue(sch.etaDateTime);

      const existing = map.get(poKey) || {
        poKey,
        poNumber,
        supplierName,
        matchedPo,
        waitProgressCount: 0,
        onProgressCount: 0,
        completedCount: 0,
        totalCount: 0,
        totalEstimatedKg: 0,
        latestEtaMs: 0,
      };

      existing.totalCount += 1;
      existing.totalEstimatedKg += Math.max(0, Number(sch.estimatedTonnage || 0));
      if (etaMs > existing.latestEtaMs) existing.latestEtaMs = etaMs;
      if (!existing.matchedPo && matchedPo) existing.matchedPo = matchedPo;
      if (eff === 'SCHEDULED') {
        existing.waitProgressCount += 1;
      } else if (eff === 'ON_WAY') {
        existing.onProgressCount += 1;
      } else if (eff === 'COMPLETED') {
        existing.completedCount += 1;
      }

      map.set(poKey, existing);
    });

    return Array.from(map.values()).sort((a, b) => {
      if (b.latestEtaMs !== a.latestEtaMs) return b.latestEtaMs - a.latestEtaMs;
      return a.poNumber.localeCompare(b.poNumber, 'id-ID');
    });
  })();

  const filteredPdfSchedulesByPo = (() => {
    const q = poExportSearch.trim().toLowerCase();
    return pdfSchedulesByPo.filter((grp) => {
      const scopeCount =
        poExportScope === 'WAIT_PROGRESS'
          ? grp.waitProgressCount
          : poExportScope === 'ON_WAY'
            ? grp.onProgressCount
            : poExportScope === 'COMPLETED'
              ? grp.completedCount
              : grp.totalCount;
      if (scopeCount === 0) return false;
      if (!q) return true;
      return (
        grp.poNumber.toLowerCase().includes(q) ||
        grp.supplierName.toLowerCase().includes(q)
      );
    });
  })();

  const handleDownloadScheduleByPo = (
    poNumber: string | undefined,
    scope: SchedulePdfExportScope,
    format: 'PDF' | 'CSV'
  ) => {
    const targetList = pdfExportBaseSchedules.filter((sch) => {
      const eff = getEffectiveScheduleStatus(sch);
      const matchesScope =
        scope === 'WAIT_PROGRESS'
          ? eff === 'SCHEDULED'
          : scope === 'ON_WAY'
            ? eff === 'ON_WAY'
            : scope === 'COMPLETED'
              ? eff === 'COMPLETED'
              : eff === 'SCHEDULED' || eff === 'ON_WAY' || eff === 'COMPLETED';
      if (!matchesScope) return false;
      if (poNumber) {
        const schPo = (sch.poNumber || sch.poId || '').trim().toUpperCase();
        if (schPo !== poNumber.trim().toUpperCase()) return false;
      }
      return true;
    });

    if (targetList.length === 0) return;

    const poGroups = new Map<string, ArrivalSchedule[]>();
    schedules.forEach((s) => {
      const list = poGroups.get(s.poId) || [];
      list.push(s);
      poGroups.set(s.poId, list);
    });

    if (format === 'CSV') {
      const headers = [
        'ID Jadwal',
        'Kode PO',
        'Supplier',
        'Status Jadwal',
        'Tanggal ETA',
        'Week',
        'Kuota RIT PO',
        'Estimasi Tonase (Kg)',
        'Estimasi (Ton)',
        'Armada (Rit)',
        'Nopol Armada',
        'Tiket Masuk',
        'Netto Realisasi (Kg)',
        'Keterangan',
      ];

      const rows = targetList.map((sch) => {
        const seqInfo = poSequenceMap.get(sch.id);
        const poAll = poGroups.get(sch.poId) || [sch];
        const poIdx = poAll.findIndex((s) => s.id === sch.id);
        const quotaLabel = seqInfo
          ? `#${seqInfo.index + 1}/${seqInfo.total}`
          : `#${poIdx >= 0 ? poIdx + 1 : 1}/${poAll.length}`;
        const badge = getScheduleStatusBadge(sch);
        const wkInfo = getScheduleWeekMeta(sch.etaDateTime);
        const linkedTx = getLinkedTransaction(sch);
        const estKg = Number(sch.estimatedTonnage || 0);
        return [
          sch.id,
          sch.poNumber || sch.poId || '',
          normalizeSupplierName(sch.supplierName) || sch.supplierName || '',
          badge.label,
          formatDateOnly(sch.etaDateTime),
          wkInfo ? `Week ${wkInfo.weekNumber} (${wkInfo.rangeShort})` : '',
          quotaLabel,
          estKg,
          Number((estKg / 1000).toFixed(2)),
          Math.max(1, Number(sch.estimatedTruckCount || 1)),
          linkedTx?.vehiclePlate || '',
          linkedTx?.ticketNumber || '',
          linkedTx?.nettoWeight || 0,
          sch.remarks || '',
        ];
      });

      const safeSlug = (val: string) =>
        val
          .replace(/[^a-zA-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 32) || 'Semua';
      const scopeSlug =
        scope === 'WAIT_PROGRESS'
          ? 'Wait_Progress'
          : scope === 'ON_WAY'
            ? 'On_Progress'
            : scope === 'COMPLETED'
              ? 'Selesai'
              : 'Semua_Status';
      const dateStamp = new Date().toISOString().slice(0, 10);
      const fileName = poNumber
        ? `SIMOTUBA_Jadwal_PO_${safeSlug(poNumber)}_${scopeSlug}_${dateStamp}.csv`
        : `SIMOTUBA_Jadwal_Semua_PO_${scopeSlug}_${dateStamp}.csv`;
      downloadCsvFile(fileName, headers, rows);
      return;
    }

    const items: SchedulePdfItem[] = targetList.map((sch) => {
      const rawEff = getEffectiveScheduleStatus(sch);
      const eff: SchedulePdfItem['effectiveStatus'] =
        rawEff === 'COMPLETED'
          ? 'COMPLETED'
          : rawEff === 'ON_WAY'
            ? 'ON_WAY'
            : 'WAIT_PROGRESS';
      const seqInfo = poSequenceMap.get(sch.id);
      const poAll = poGroups.get(sch.poId) || [sch];
      const poIdx = poAll.findIndex((s) => s.id === sch.id);
      const badge = getScheduleStatusBadge(sch);
      const weekInfo = getScheduleWeekMeta(sch.etaDateTime);
      return {
        schedule: sch,
        effectiveStatus: eff,
        statusLabel: badge.label,
        poQuotaLabel: seqInfo
          ? `#${seqInfo.index + 1}/${seqInfo.total}`
          : `#${poIdx >= 0 ? poIdx + 1 : 1}/${poAll.length}`,
        etaLabel: formatDateOnly(sch.etaDateTime),
        weekKey: weekInfo?.weekKey,
        weekLabel: weekInfo?.fullLabel,
        linkedTransaction: getLinkedTransaction(sch),
      };
    });

    exportScheduleArrivalsPdf({
      scope,
      items,
      poNumber,
    });
  };

  // Pagination Riwayat Jadwal Pengiriman (Maksimal 15 data per halaman)
  const SCHEDULE_PAGE_SIZE = 15;
  const [schedulePage, setSchedulePage] = useState<number>(1);

  useEffect(() => {
    setSchedulePage(1);
  }, [
    statusFilter,
    colSearchId,
    colSearchPo,
    colSearchEta,
    colSearchWeek,
    colSearchTonnage,
    colSearchTruck,
    colSearchSupplier,
    colSearchStatus,
    colSearchRemarks,
    etaSortDir,
  ]);

  const totalSchedulePages = Math.max(1, Math.ceil(filteredSchedules.length / SCHEDULE_PAGE_SIZE));
  const safeSchedulePage = Math.min(schedulePage, totalSchedulePages);
  const scheduleStartIdx = (safeSchedulePage - 1) * SCHEDULE_PAGE_SIZE;
  const scheduleEndIdx = Math.min(scheduleStartIdx + SCHEDULE_PAGE_SIZE, filteredSchedules.length);
  const paginatedSchedules = filteredSchedules.slice(scheduleStartIdx, scheduleEndIdx);

  const schedulePageNumbers: (number | 'ellipsis')[] = (() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalSchedulePages <= 7) {
      for (let i = 1; i <= totalSchedulePages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safeSchedulePage > 3) pages.push('ellipsis');
    const start = Math.max(2, safeSchedulePage - 1);
    const end = Math.min(totalSchedulePages - 1, safeSchedulePage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safeSchedulePage < totalSchedulePages - 2) pages.push('ellipsis');
    pages.push(totalSchedulePages);
    return pages;
  })();

  // Handle PO Change in modal
  const handlePoChange = (newPoId: string) => {
    setSelectedPoId(newPoId);
    setAiAdvice(null);
    setAiAdviceError(null);
    setManualFeedback(null);
    if (!newPoId) {
      setMultiRows([]);
      setIsManualPanelOpen(false);
      setCreateError(null);
      return;
    }
    const targetPo = purchaseOrders.find((p) => p.id === newPoId);
    const count = schedules.filter((s) => s.poId === newPoId).length;
    const targetBaseAvailKg = getPoBaseAvailableKg(targetPo);
    const targetMaxRits = Math.floor(targetBaseAvailKg / STANDARD_RIT_KG);

    setManualConfig((prev) => ({
      ...prev,
      startRitNumber: String(count + 1),
      rowCount:
        targetMaxRits > 0 && Number(prev.rowCount) > targetMaxRits
          ? String(targetMaxRits)
          : prev.rowCount,
    }));

    if (targetPo && targetBaseAvailKg < MIN_PO_REMAINING_FOR_SCHEDULE_KG) {
      setMultiRows([]);
      setIsManualPanelOpen(false);
      setCreateError(getPoClosedRejectionMessage(targetPo));
      return;
    }

    setCreateError(null);

    const nextRows =
      multiRows.length > targetMaxRits
        ? multiRows.slice(0, targetMaxRits)
        : multiRows;

    setMultiRows(
      nextRows.map((row, idx) => {
        const isAutoOrEmpty =
          !row.remarks.trim() || /^PENGIRIMAN BATUBARA RIT KE-\d+$/i.test(row.remarks.trim());
        return isAutoOrEmpty
          ? { ...row, remarks: `PENGIRIMAN BATUBARA RIT KE-${count + idx + 1}` }
          : row;
      })
    );
  };

  // Timezone-safe YYYY-MM-DD day offset helper
  const addDaysToDateStr = (baseDateStr: string, offsetDays: number): string => {
    const clean = (baseDateStr || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const parts = clean.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
      return new Date().toISOString().slice(0, 10);
    }
    const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + offsetDays));
    return dt.toISOString().slice(0, 10);
  };

  const computeManualDate = (startDate: string, ritsPerDay: number, index: number): string => {
    const cleanStart = (startDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    if (!ritsPerDay || ritsPerDay <= 0) return cleanStart;
    return addDaysToDateStr(cleanStart, Math.floor(index / ritsPerDay));
  };

  const formatManualRemark = (prefix: string, ritNum: number): string => {
    const trimmed = normalizeRitRemarksFormat(prefix).toUpperCase();
    if (!trimmed) return `PENGIRIMAN BATUBARA RIT KE-${ritNum}`;
    return /[-#]$/.test(trimmed) ? `${trimmed}${ritNum}` : `${trimmed} ${ritNum}`;
  };

  // Manual Generate / Replace entire draft schedule list with custom settings
  const handleManualGenerateList = () => {
    if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    if (maxSchedulableRits <= 0) {
      setCreateError(`Kuota ritase jadwal untuk PO ini sudah penuh.`);
      return;
    }
    const requestedCount = Math.floor(Number(manualConfig.rowCount) || 0);
    if (requestedCount < 1) {
      setCreateError('Jumlah jadwal manual minimal 1 baris.');
      return;
    }
    const tonnageNum = Number(manualConfig.tonnageKg);
    if (!tonnageNum || tonnageNum <= 0) {
      setCreateError('Estimasi berat muatan manual harus lebih dari 0 Kg.');
      return;
    }

    const maxAllowed = Math.floor(poBaseAvailableKg / tonnageNum);
    if (maxAllowed <= 0) {
      setCreateError(
        `Saldo sisa kuota (${poBaseAvailableKg.toLocaleString('id-ID')} Kg) tidak mencukupi untuk berat ${tonnageNum.toLocaleString('id-ID')} Kg per rit.`
      );
      return;
    }

    const finalCount = Math.min(requestedCount, maxAllowed);
    const truckNum = Math.max(1, Math.floor(Number(manualConfig.truckCount) || 1));
    const startRit = Math.max(1, Math.floor(Number(manualConfig.startRitNumber) || poScheduleCount + 1));
    const startDate = manualConfig.startDate || new Date().toISOString().slice(0, 10);

    setCreateError(null);
    const nowTs = Date.now();
    const generated: MultiRowItem[] = Array.from({ length: finalCount }, (_, i) => ({
      id: `row-manual-${nowTs}-${i}`,
      etaDateTime: computeManualDate(startDate, manualConfig.ritsPerDay, i),
      estimatedTonnage: tonnageNum,
      estimatedTruckCount: truckNum,
      remarks: formatManualRemark(manualConfig.remarksPrefix, startRit + i),
    }));

    setMultiRows(generated);
    const cappedNote =
      requestedCount > maxAllowed
        ? ` (disesuaikan dengan estimasi sisa ${maxAllowed} rit)`
        : '';
    setManualFeedback(
      `Daftar manual dibuat: ${finalCount} jadwal${cappedNote} · total ${(finalCount * tonnageNum).toLocaleString('id-ID')} Kg.`
    );
  };

  // Manual Append N rows to current draft schedule list
  const handleManualAppendRows = () => {
    if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    const requestedCount = Math.floor(Number(manualConfig.rowCount) || 0);
    if (requestedCount < 1) {
      setCreateError('Jumlah baris manual minimal 1.');
      return;
    }
    const tonnageNum = Number(manualConfig.tonnageKg);
    if (!tonnageNum || tonnageNum <= 0) {
      setCreateError('Estimasi berat muatan manual harus lebih dari 0 Kg.');
      return;
    }
    const availableToAdd = Math.floor(poLiveRemainingKg / tonnageNum);
    if (availableToAdd <= 0) {
      setCreateError(
        `Tidak dapat menambah baris lagi. Sisa saldo kuota tinggal ${poLiveRemainingKg.toLocaleString('id-ID')} Kg (tidak cukup untuk ${tonnageNum.toLocaleString('id-ID')} Kg / rit).`
      );
      return;
    }

    const addCount = Math.min(requestedCount, availableToAdd);
    const truckNum = Math.max(1, Math.floor(Number(manualConfig.truckCount) || 1));
    const baseStartRit = Math.max(1, Math.floor(Number(manualConfig.startRitNumber) || poScheduleCount + 1));
    const startDate = manualConfig.startDate || new Date().toISOString().slice(0, 10);
    const existingLen = multiRows.length;

    setCreateError(null);
    const nowTs = Date.now();
    const appended: MultiRowItem[] = Array.from({ length: addCount }, (_, i) => {
      const globalIdx = existingLen + i;
      return {
        id: `row-manual-add-${nowTs}-${i}`,
        etaDateTime: computeManualDate(startDate, manualConfig.ritsPerDay, globalIdx),
        estimatedTonnage: tonnageNum,
        estimatedTruckCount: truckNum,
        remarks: formatManualRemark(manualConfig.remarksPrefix, baseStartRit + globalIdx),
      };
    });

    setMultiRows([...multiRows, ...appended]);
    setManualFeedback(
      `Berhasil menambah ${addCount} baris manual ke daftar (total ${existingLen + addCount} jadwal).`
    );
  };

  // Manual Bulk Update all existing rows in multiRows (only selected fields)
  const handleManualBulkUpdateRows = () => {
    if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    if (multiRows.length === 0) {
      setCreateError('Belum ada baris jadwal di daftar untuk di-update.');
      return;
    }
    if (
      !manualConfig.applyDate &&
      !manualConfig.applyTonnage &&
      !manualConfig.applyTruckCount &&
      !manualConfig.applyRemarks
    ) {
      setCreateError('Centang minimal satu kolom yang ingin di-update secara manual.');
      return;
    }

    const tonnageNum = Number(manualConfig.tonnageKg);
    if (manualConfig.applyTonnage && (!tonnageNum || tonnageNum <= 0)) {
      setCreateError('Estimasi berat muatan manual harus lebih dari 0 Kg.');
      return;
    }
    if (manualConfig.applyTonnage && multiRows.length * tonnageNum > poBaseAvailableKg) {
      setCreateError(
        `Total muatan (${(multiRows.length * tonnageNum).toLocaleString('id-ID')} Kg) melebihi saldo sisa kuota tersedia (${poBaseAvailableKg.toLocaleString('id-ID')} Kg).`
      );
      return;
    }

    const truckNum = Math.max(1, Math.floor(Number(manualConfig.truckCount) || 1));
    const startRit = Math.max(1, Math.floor(Number(manualConfig.startRitNumber) || poScheduleCount + 1));
    const startDate = manualConfig.startDate || new Date().toISOString().slice(0, 10);

    setCreateError(null);
    setMultiRows(
      multiRows.map((row, idx) => ({
        ...row,
        etaDateTime: manualConfig.applyDate
          ? computeManualDate(startDate, manualConfig.ritsPerDay, idx)
          : row.etaDateTime,
        estimatedTonnage: manualConfig.applyTonnage ? tonnageNum : row.estimatedTonnage,
        estimatedTruckCount: manualConfig.applyTruckCount ? truckNum : row.estimatedTruckCount,
        remarks: manualConfig.applyRemarks
          ? formatManualRemark(manualConfig.remarksPrefix, startRit + idx)
          : row.remarks,
      }))
    );

    const updatedParts = [
      manualConfig.applyDate ? 'Tanggal ETA' : null,
      manualConfig.applyTonnage ? `Berat ${tonnageNum.toLocaleString('id-ID')} Kg` : null,
      manualConfig.applyTruckCount ? `${truckNum} Armada` : null,
      manualConfig.applyRemarks ? 'Keterangan RIT' : null,
    ].filter(Boolean);

    setManualFeedback(
      `Update manual diterapkan ke ${multiRows.length} baris (${updatedParts.join(', ')}).`
    );
  };

  // Duplicate a single row right below it
  const handleDuplicateMultiRow = (rowId: string) => {
    if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    const idx = multiRows.findIndex((r) => r.id === rowId);
    if (idx === -1) return;
    const source = multiRows[idx];
    const sourceKg = Math.max(1, Number(source.estimatedTonnage || STANDARD_RIT_KG));
    if (poLiveRemainingKg < sourceKg) {
      setCreateError(
        `Tidak dapat menduplikat baris: Sisa saldo kuota tinggal ${poLiveRemainingKg.toLocaleString('id-ID')} Kg (kurang dari ${sourceKg.toLocaleString('id-ID')} Kg).`
      );
      return;
    }
    setCreateError(null);
    const cloned: MultiRowItem = {
      ...source,
      id: `row-dup-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      remarks: `PENGIRIMAN BATUBARA RIT KE-${poScheduleCount + multiRows.length + 1}`,
    };
    const next = [...multiRows];
    next.splice(idx + 1, 0, cloned);
    setMultiRows(next);
  };

  // Add 1 row in multi mode
  const handleAddMultiRow = () => {
    if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    if (poLiveRemainingKg < STANDARD_RIT_KG) {
      setCreateError(
        `Tidak dapat menambah ritase lagi: Saldo sisa kuota tinggal ${poLiveRemainingKg.toLocaleString('id-ID')} Kg (< 33.000 Kg / 1 Rit).`
      );
      return;
    }
    setCreateError(null);

    const lastRow = multiRows[multiRows.length - 1];
    let nextDateStr = new Date().toISOString().slice(0, 10);
    if (lastRow && lastRow.etaDateTime) {
      nextDateStr = lastRow.etaDateTime.slice(0, 10);
    }

    const newRowIndex = poScheduleCount + multiRows.length + 1;
    const newRow: MultiRowItem = {
      id: `row-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      etaDateTime: nextDateStr,
      estimatedTonnage: STANDARD_RIT_KG,
      estimatedTruckCount: 1,
      remarks: `PENGIRIMAN BATUBARA RIT KE-${newRowIndex}`,
    };

    setMultiRows([...multiRows, newRow]);
  };

  // Quick Generate N Rows
  const handleQuickGenerateRows = (countToAdd: number) => {
    if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    const maxCanAdd = Math.min(countToAdd, maxSchedulableRits);
    if (maxCanAdd <= 0) {
      setCreateError(
        `Saldo sisa kuota (${poBaseAvailableKg.toLocaleString('id-ID')} Kg) tidak mencukupi untuk membuat jadwal @ 33.000 Kg.`
      );
      return;
    }
    setCreateError(null);

    const todayDateStr = new Date().toISOString().slice(0, 10);
    const generated: MultiRowItem[] = [];

    for (let i = 0; i < maxCanAdd; i++) {
      const rowNumber = poScheduleCount + i + 1;
      generated.push({
        id: `row-gen-${Date.now()}-${i}`,
        etaDateTime: todayDateStr,
        estimatedTonnage: STANDARD_RIT_KG,
        estimatedTruckCount: 1,
        remarks: `PENGIRIMAN BATUBARA RIT KE-${rowNumber}`,
      });
    }

    setMultiRows(generated);
  };

  // Remove a row in multi mode
  const handleRemoveMultiRow = (rowId: string) => {
    setCreateError(null);
    const filtered = multiRows.filter((r) => r.id !== rowId);
    setMultiRows(
      filtered.map((row, idx) => {
        const isAutoOrEmpty =
          !row.remarks.trim() || /^PENGIRIMAN BATUBARA RIT KE-\d+$/i.test(row.remarks.trim());
        return isAutoOrEmpty
          ? { ...row, remarks: `PENGIRIMAN BATUBARA RIT KE-${poScheduleCount + idx + 1}` }
          : row;
      })
    );
  };

  // Update a field in multi mode
  const handleUpdateMultiRow = (
    rowId: string,
    field: keyof MultiRowItem,
    value: string | number
  ) => {
    let cleanVal = value;
    if (field === 'estimatedTonnage' || field === 'estimatedTruckCount') {
      if (typeof cleanVal === 'string') {
        if (cleanVal.length > 1 && cleanVal.startsWith('0') && !cleanVal.startsWith('0.')) {
          cleanVal = cleanVal.replace(/^0+/, '');
        }
      }
    }
    setMultiRows(
      multiRows.map((r) => (r.id === rowId ? { ...r, [field]: cleanVal } : r))
    );
  };

  // Preset: 2 Rit Terpisah dalam 1 Hari (Sesi Pagi & Sesi Siang — Check-in Security terpisah per rit)
  const handleApplyTwoRitSplit = () => {
    if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    setCreateError(null);
    const targetDate =
      (multiRows[0]?.etaDateTime || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
    const targetDailyKg =
      poBaseAvailableKg > 0 && poBaseAvailableKg < 66000 ? poBaseAvailableKg : 66000;
    const rit1Kg = Math.round(targetDailyKg / 2);
    const rit2Kg = Math.max(1, targetDailyKg - rit1Kg);
    const baseIdx = poScheduleCount;

    setMultiRows([
      {
        id: `row-2rit-1-${Date.now()}`,
        etaDateTime: targetDate,
        estimatedTonnage: rit1Kg,
        estimatedTruckCount: 1,
        remarks: `PENGIRIMAN BATUBARA RIT KE-${baseIdx + 1} (ARMADA 1 - SESI PAGI 08:00)`,
      },
      {
        id: `row-2rit-2-${Date.now()}`,
        etaDateTime: targetDate,
        estimatedTonnage: rit2Kg,
        estimatedTruckCount: 1,
        remarks: `PENGIRIMAN BATUBARA RIT KE-${baseIdx + 2} (ARMADA 2 - SESI SIANG 13:00)`,
      },
    ]);
  };

  // Request AI Dispatch Advisor from backend Gemini endpoint
  const handleRequestAiAdvice = async () => {
    if (!currentPo) {
      setAiAdviceError('Pilih Purchase Order aktif terlebih dahulu.');
      return;
    }
    if (isPoClosedByMinQuota || isAllQuotaScheduled) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    setIsLoadingAiAdvice(true);
    setAiAdviceError(null);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch('/api/gemini/schedule-advice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          po: {
            poNumber: currentPo.poNumber,
            supplierName: currentPo.supplierName,
            targetTonnage: currentPo.targetTonnage,
            receivedTonnage: currentPo.receivedTonnage,
            remainingTonnage: poBaseAvailableKg,
            destinationStockpile: currentPo.destinationStockpile,
            tolerancePercentage: currentPo.tolerancePercentage,
            calorieMin: currentPo.specs?.calorieMin,
            existingScheduleCount: poScheduleCount,
            remainingSlotCount: maxSchedulableRits,
          },
          draftRows: multiRows.map((r) => ({
            etaDateTime: r.etaDateTime,
            estimatedTonnage: Number(r.estimatedTonnage || 0),
            estimatedTruckCount: Math.max(1, Number(r.estimatedTruckCount || 1)),
            remarks: r.remarks,
          })),
          sameDaySummary: sameDayOverview,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'Endpoint Saran AI (/api/gemini/schedule-advice) tidak tersedia pada hosting statis. Fitur Saran AI aktif otomatis saat dijalankan melalui server full-stack (AI Studio / Node.js).'
        );
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Permintaan Saran AI gagal (HTTP ${res.status}).`);
      }

      setAiAdvice(data.advice);
    } catch (err: unknown) {
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      const msg = isTimeout
        ? 'Waktu analisis AI habis (>15 detik). Silakan klik "Minta Saran AI" untuk mencoba lagi.'
        : err instanceof Error
          ? err.message
          : 'Gagal mengambil Saran AI. Periksa koneksi atau konfigurasi server.';
      setAiAdviceError(msg);
    } finally {
      window.clearTimeout(timeoutId);
      setIsLoadingAiAdvice(false);
    }
  };

  const handleApplyAiSuggestedRows = () => {
    const suggested = aiAdvice?.usulPembagianBaris || [];
    if (suggested.length === 0) return;
    if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }
    if (maxSchedulableRits <= 0) {
      setCreateError(`Kuota ritase jadwal untuk PO ini sudah penuh.`);
      return;
    }
    setCreateError(null);
    const usable = suggested.slice(0, maxSchedulableRits);
    setMultiRows(
      usable.map((item, idx) => ({
        id: `row-ai-${Date.now()}-${idx}`,
        etaDateTime:
          item.tanggalEta && /^\d{4}-\d{2}-\d{2}/.test(item.tanggalEta)
            ? item.tanggalEta.slice(0, 10)
            : new Date().toISOString().slice(0, 10),
        estimatedTonnage: Math.max(1, Math.round(Number(item.beratKg) || STANDARD_RIT_KG)),
        estimatedTruckCount: Math.max(1, Math.round(Number(item.jumlahArmada) || 1)),
        remarks: (item.keterangan || `PENGIRIMAN BATUBARA RIT KE-${poScheduleCount + idx + 1}`).toUpperCase(),
      }))
    );
  };

  // Daftar PO & Vendor yang masih memiliki kuota PO tersedia untuk opsi revisi jadwal
  const getEligibleEditPoOptions = (targetSchedule: ArrivalSchedule) => {
    return purchaseOrders
      .filter(
        (po) =>
          po.status === 'ACTIVE' &&
          !computePoOperationalSummary(po, schedules, transactions).isClosedByQuota
      )
      .map((po) => {
        const actualRemKg = getPoRemainingQuotaKg(po);
        const availKg = getPoBaseAvailableKg(po, targetSchedule.id);
        const estRits = Math.floor(availKg / STANDARD_RIT_KG);
        return {
          po,
          actualRemKg,
          availKg,
          estRits,
        };
      })
      .filter(
        (item) =>
          item.actualRemKg >= MIN_PO_REMAINING_FOR_SCHEDULE_KG &&
          item.availKg >= MIN_PO_REMAINING_FOR_SCHEDULE_KG
      )
      .sort((a, b) => {
        const supCmp = a.po.supplierName.localeCompare(b.po.supplierName, 'id-ID');
        if (supCmp !== 0) return supCmp;
        return a.po.poNumber.localeCompare(b.po.poNumber, 'id-ID');
      });
  };

  // Open Edit / Revisi Modal for existing schedule
  const handleOpenEditSchedule = (sch: ArrivalSchedule) => {
    setEditError(null);
    setEditingSchedule(sch);
    const matchedCurrentPo = purchaseOrders.find(
      (p) =>
        p.id === sch.poId ||
        (Boolean(sch.poNumber) &&
          p.poNumber.trim().toUpperCase() === sch.poNumber.trim().toUpperCase())
    );
    setEditScheduleData({
      poId: matchedCurrentPo?.id || sch.poId || '',
      etaDateTime: sch.etaDateTime ? sch.etaDateTime.slice(0, 10) : new Date().toISOString().slice(0, 10),
      estimatedTonnage: sch.estimatedTonnage,
      estimatedTruckCount: sch.estimatedTruckCount || 1,
      status: (sch.status as any) || 'ON_WAY',
      remarks: sch.remarks || '',
      isLocked: Boolean(sch.isLocked),
    });
  };

  // Save Edit / Revisi for schedule
  const handleSaveEditSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;
    setEditError(null);

    const nextWeightKg = Number(editScheduleData.estimatedTonnage);
    if (!editScheduleData.estimatedTonnage || nextWeightKg <= 0) {
      setEditError('Mohon isi Estimasi Berat Muatan (Kg) yang valid (> 0).');
      return;
    }

    const matchedCurrentPo = purchaseOrders.find(
      (p) =>
        p.id === editingSchedule.poId ||
        (Boolean(editingSchedule.poNumber) &&
          p.poNumber.trim().toUpperCase() === editingSchedule.poNumber.trim().toUpperCase())
    );
    const currentCanonicalPoId = matchedCurrentPo?.id || editingSchedule.poId;
    const isChangingPo = Boolean(
      editScheduleData.poId && editScheduleData.poId !== currentCanonicalPoId
    );
    const selectedTargetPo = purchaseOrders.find((p) => p.id === editScheduleData.poId);

    if (isChangingPo) {
      const targetPoSummary = selectedTargetPo
        ? computePoOperationalSummary(selectedTargetPo, schedules, transactions)
        : null;
      if (!selectedTargetPo || selectedTargetPo.status !== 'ACTIVE' || targetPoSummary?.isClosedByQuota) {
        setEditError('Vendor / PO tujuan tidak ditemukan atau sudah berstatus PO Close / tidak aktif.');
        return;
      }
      const actualRemKg = getPoRemainingQuotaKg(selectedTargetPo);
      const availKg = getPoBaseAvailableKg(selectedTargetPo, editingSchedule.id);
      if (
        actualRemKg < MIN_PO_REMAINING_FOR_SCHEDULE_KG ||
        availKg < MIN_PO_REMAINING_FOR_SCHEDULE_KG
      ) {
        setEditError(
          `Vendor ${selectedTargetPo.supplierName} (PO ${selectedTargetPo.poNumber}) tidak memiliki kuota PO yang cukup untuk menerima jadwal ini.`
        );
        return;
      }
      if (nextWeightKg > availKg) {
        setEditError(
          `Estimasi berat muatan (${nextWeightKg.toLocaleString('id-ID')} Kg) melebihi sisa kuota PO ${selectedTargetPo.poNumber} (${selectedTargetPo.supplierName}) yang tersedia (${availKg.toLocaleString('id-ID')} Kg).`
        );
        return;
      }
    }

    const resolvedPo = isChangingPo ? selectedTargetPo : undefined;
    const nowIso = new Date().toISOString();
    const updated: ArrivalSchedule = {
      ...editingSchedule,
      poId: resolvedPo ? resolvedPo.id : editingSchedule.poId,
      poNumber: resolvedPo ? resolvedPo.poNumber : editingSchedule.poNumber,
      supplierName: resolvedPo ? resolvedPo.supplierName : editingSchedule.supplierName,
      etaDateTime: editScheduleData.etaDateTime,
      estimatedTonnage: nextWeightKg,
      estimatedTruckCount: Number(editScheduleData.estimatedTruckCount) || 1,
      status: editScheduleData.status,
      remarks: editScheduleData.isLocked
        ? editScheduleData.remarks.trim()
        : normalizeRitRemarksFormat(editScheduleData.remarks),
      isLocked: editScheduleData.isLocked,
      lockedAt: editScheduleData.isLocked
        ? editingSchedule.lockedAt || nowIso
        : undefined,
    };

    if (onUpdateSchedule) {
      onUpdateSchedule(updated);
    }
    setEditingSchedule(null);
    setEditError(null);
  };

  // Submit Single Schedule
  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!currentPo) {
      setCreateError('Pilih Purchase Order aktif terlebih dahulu.');
      return;
    }

    if (isPoClosedByMinQuota || isAllQuotaScheduled) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }

    if (Number(singleFormData.estimatedTonnage) > poBaseAvailableKg) {
      setCreateError(
        `Estimasi berat (${Number(singleFormData.estimatedTonnage).toLocaleString('id-ID')} Kg) melebihi saldo sisa kuota tersedia (${poBaseAvailableKg.toLocaleString('id-ID')} Kg).`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const newSchedule: ArrivalSchedule = {
      id: `SCH-${Date.now()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      poId: currentPo.id,
      poNumber: currentPo.poNumber,
      supplierName: currentPo.supplierName,
      etaDateTime: singleFormData.etaDateTime,
      estimatedTonnage: Number(singleFormData.estimatedTonnage),
      estimatedTruckCount: Number(singleFormData.estimatedTruckCount) || 1,
      originMine: singleFormData.originMine,
      status: 'ON_WAY',
      remarks: normalizeRitRemarksFormat(singleFormData.remarks),
      isLocked: true,
      lockedAt: nowIso,
    };

    onSaveSchedule(newSchedule);
    setIsModalOpen(false);
  };

  // Submit Multi Schedules (Batch)
  const handleMultiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!currentPo) {
      setCreateError('Pilih Purchase Order aktif terlebih dahulu.');
      return;
    }

    if (isPoClosedByMinQuota || isAllQuotaScheduled) {
      setCreateError(getPoClosedRejectionMessage(currentPo));
      return;
    }

    if (multiRows.length === 0) {
      setCreateError('Tambahkan minimal 1 baris jadwal pengiriman.');
      return;
    }

    if (draftScheduledKg > poBaseAvailableKg) {
      setCreateError(
        `Total muatan yang diinput (${draftScheduledKg.toLocaleString('id-ID')} Kg) melebihi saldo sisa kuota PO yang tersedia (${poBaseAvailableKg.toLocaleString('id-ID')} Kg / Est. ${poBaseEstimatedRits} Rit).`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const timestamp = `${Date.now()}`;
    const newSchedules: ArrivalSchedule[] = multiRows.map((row, idx) => ({
      id: `SCH-${timestamp}-${(idx + 1).toString().padStart(2, '0')}`,
      poId: currentPo.id,
      poNumber: currentPo.poNumber,
      supplierName: currentPo.supplierName,
      etaDateTime: row.etaDateTime,
      estimatedTonnage: Number(row.estimatedTonnage),
      estimatedTruckCount: Number(row.estimatedTruckCount) || 1,
      originMine: currentPo.destinationStockpile || 'Pit Hauling',
      status: 'ON_WAY',
      remarks: normalizeRitRemarksFormat(row.remarks) || `PENGIRIMAN BATUBARA RIT KE-${poScheduleCount + idx + 1}`,
      isLocked: true,
      lockedAt: nowIso,
    }));

    onSaveSchedule(newSchedules);
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-300 rounded-xl p-5 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <Calendar className="w-5 h-5 text-amber-600 shrink-0" />
              Jadwal Pengiriman Batubara (Real-Time ETA Dispatch)
            </h2>
          </div>
          <p className="text-xs text-slate-600 mt-1">
            Monitoring perkiraan waktu tiba (ETA) pengiriman batubara per PO dari tambang/pelabuhan sesuai kuota tonase PO aktif.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {isAdmin ? (
            <button
              type="button"
              onClick={() => {
                // Wajib pilih PO dari data vendor terlebih dahulu sebelum input jadwal
                setSelectedPoId('');
                setCreateError(null);
                setIsManualPanelOpen(false);
                setAiAdvice(null);
                setAiAdviceError(null);
                setManualFeedback(null);
                setManualConfig((prev) => ({
                  ...prev,
                  startRitNumber: '1',
                }));
                setMultiRows([]);
                setIsModalOpen(true);
              }}
              className="flex items-center justify-center gap-1.5 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-lg transition-colors shadow-xs whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Jadwal Pengiriman</span>
            </button>
          ) : (
            <span className="px-3 py-1.5 bg-slate-100 border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg">
              Mode Lihat (Admin Only untuk Ubah Jadwal)
            </span>
          )}
        </div>
      </div>

      {/* Section Title: RIWAYAT JADWAL PENGIRIMAN */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-300">
        <h3 className="text-sm font-bold text-slate-900 tracking-wide uppercase flex items-center gap-2">
          <Calendar className="w-4 h-4 text-amber-600 shrink-0" />
          <span>RIWAYAT JADWAL PENGIRIMAN</span>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative" ref={pdfDropdownRef}>
            <button
              type="button"
              disabled={pdfAllStatusTotalCount === 0}
              onClick={() => {
                setIsPoPdfDropdownOpen(false);
                setIsPdfDropdownOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setPdfMenuAlign(computeDropdownAlign(pdfDropdownRef.current, 370));
                  }
                  return next;
                });
              }}
              aria-expanded={isPdfDropdownOpen}
              aria-haspopup="menu"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
                pdfAllStatusTotalCount > 0
                  ? 'bg-[#D7BCA0] hover:bg-[#C9A886] border-[#A67C52] text-[#2B170E] cursor-pointer shadow-2xs'
                  : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
              }`}
              title={
                pdfAllStatusTotalCount > 0
                  ? 'Pilih format rekap PDF jadwal pengiriman (Wait Progress, On Progress, Selesai, & Per Supplier)'
                  : 'Tidak ada data jadwal Wait Progress, On Progress, maupun Selesai'
              }
            >
              <FileDown className="w-3.5 h-3.5 shrink-0" />
              <span>Download Rekap Jadwal</span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                  isPdfDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isPdfDropdownOpen && pdfAllStatusTotalCount > 0 && (
              <div
                role="menu"
                className={`max-sm:fixed max-sm:inset-x-3 max-sm:top-24 max-sm:w-auto max-sm:max-h-[75vh] sm:absolute sm:top-full sm:mt-1.5 sm:w-[370px] sm:max-w-[calc(100vw-24px)] max-h-[82vh] overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-lg ring-1 ring-slate-900/5 p-2.5 z-40 space-y-1.5 ${
                  pdfMenuAlign === 'right'
                    ? 'sm:right-0 sm:left-auto'
                    : 'sm:left-0 sm:right-auto'
                }`}
              >
                <div className="px-1.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100 flex items-center justify-between gap-2">
                  <span>Pilih Data Rekap PDF</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {pdfSelectedSupplier !== 'ALL' && (
                      <button
                        type="button"
                        onClick={() => setPdfSelectedSupplier('ALL')}
                        className="text-[10px] font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer normal-case"
                      >
                        Reset Supplier
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsPdfDropdownOpen(false)}
                      className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                      aria-label="Tutup menu download rekap jadwal"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Filter Cakupan Supplier Terdaftar untuk Semua Model Download */}
                {pdfRegisteredSuppliers.length > 0 && (
                  <div className="px-1 py-1 space-y-1">
                    <label
                      htmlFor="pdf-registered-supplier-select"
                      className="text-[10px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5"
                    >
                      <Building2 className="w-3 h-3 text-amber-600 shrink-0" />
                      <span>Filter Supplier Terdaftar:</span>
                    </label>
                    <select
                      id="pdf-registered-supplier-select"
                      value={pdfSelectedSupplier}
                      onChange={(e) => setPdfSelectedSupplier(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:border-amber-400 focus:border-amber-500 focus:bg-white focus:outline-none text-[11px] font-semibold text-slate-900 cursor-pointer"
                    >
                      <option value="ALL">
                        Semua Supplier Terdaftar ({pdfRegisteredSuppliers.length} Supplier · {pdfAllStatusTotalCount} Jadwal)
                      </option>
                      {pdfRegisteredSuppliers.map((vendor) => (
                        <option key={vendor.supplierName} value={vendor.supplierName}>
                          {vendor.supplierName} ({vendor.totalCount} Jadwal)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Opsi Status Lengkap: Wait Progress, On Progress, Selesai, & Gabungan */}
                <button
                  type="button"
                  role="menuitem"
                  disabled={pdfWaitProgressCount === 0}
                  onClick={() => {
                    handleDownloadSchedulePdf('WAIT_PROGRESS');
                    setIsPdfDropdownOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                    pdfWaitProgressCount > 0
                      ? 'bg-amber-50/70 hover:bg-amber-100 text-amber-900 border border-amber-200 cursor-pointer'
                      : 'bg-slate-50 text-slate-400 border border-transparent cursor-not-allowed'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      PDF Wait Progress{pdfSelectedSupplier !== 'ALL' ? ` (${pdfSelectedSupplier})` : ''}
                    </span>
                  </span>
                  <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-white/80 border border-amber-200/80 shrink-0">
                    {pdfWaitProgressCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={pdfOnProgressCount === 0}
                  onClick={() => {
                    handleDownloadSchedulePdf('ON_WAY');
                    setIsPdfDropdownOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                    pdfOnProgressCount > 0
                      ? 'bg-sky-50/70 hover:bg-sky-100 text-sky-900 border border-sky-200 cursor-pointer'
                      : 'bg-slate-50 text-slate-400 border border-transparent cursor-not-allowed'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <FileDown className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      PDF On Progress{pdfSelectedSupplier !== 'ALL' ? ` (${pdfSelectedSupplier})` : ''}
                    </span>
                  </span>
                  <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-white/80 border border-sky-200/80 shrink-0">
                    {pdfOnProgressCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={pdfCompletedCount === 0}
                  onClick={() => {
                    handleDownloadSchedulePdf('COMPLETED');
                    setIsPdfDropdownOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                    pdfCompletedCount > 0
                      ? 'bg-emerald-50/70 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 cursor-pointer'
                      : 'bg-slate-50 text-slate-400 border border-transparent cursor-not-allowed'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <FileDown className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      PDF Selesai{pdfSelectedSupplier !== 'ALL' ? ` (${pdfSelectedSupplier})` : ''}
                    </span>
                  </span>
                  <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-white/80 border border-emerald-200/80 shrink-0">
                    {pdfCompletedCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  disabled={pdfCombinedCount === 0}
                  onClick={() => {
                    handleDownloadSchedulePdf('ALL_STATUS');
                    setIsPdfDropdownOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                    pdfCombinedCount > 0
                      ? 'bg-slate-900 hover:bg-slate-800 text-white border border-slate-900 cursor-pointer'
                      : 'bg-slate-50 text-slate-400 border border-transparent cursor-not-allowed'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                    <span className="truncate">
                      PDF Semua (Wait + On + Selesai)
                    </span>
                  </span>
                  <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-extrabold shrink-0">
                    {pdfCombinedCount}
                  </span>
                </button>

                {pdfSchedulesByWeek.length > 0 && (
                  <div className="pt-1.5 mt-1 border-t border-slate-200 space-y-1.5">
                    <div className="px-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3 h-3 text-amber-600" />
                        <span>Download Jadwal Per Week</span>
                      </span>
                      <span className="font-mono-num text-[10px] text-slate-500">
                        {pdfSchedulesByWeek.length} Week
                      </span>
                    </div>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        handleDownloadSchedulePdf('ALL_STATUS', undefined, {
                          groupByWeek: true,
                        });
                        setIsPdfDropdownOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-50 hover:bg-amber-50 text-slate-800 hover:text-amber-950 border border-slate-200 hover:border-amber-300 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <FileDown className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        <span className="truncate">
                          PDF Rekap Semua Per Week{pdfSelectedSupplier !== 'ALL' ? ` (${pdfSelectedSupplier})` : ''}
                        </span>
                      </span>
                      <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-700 shrink-0">
                        {pdfCombinedCount}
                      </span>
                    </button>

                    <div className="pl-2 pr-0.5 py-0.5 space-y-1 border-l-2 border-amber-200 ml-1.5 max-h-44 overflow-y-auto">
                      {pdfSchedulesByWeek.map((wk) => {
                        const wkStatusParts: string[] = [];
                        if (wk.waitProgressCount > 0) wkStatusParts.push(`${wk.waitProgressCount} Wait Progress`);
                        if (wk.onProgressCount > 0) wkStatusParts.push(`${wk.onProgressCount} On Progress`);
                        if (wk.completedCount > 0) wkStatusParts.push(`${wk.completedCount} Selesai`);
                        return (
                          <button
                            key={wk.weekKey}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              handleDownloadSchedulePdf('ALL_STATUS', undefined, {
                                weekKey: wk.weekKey,
                                weekLabel: wk.fullLabel,
                              });
                              setIsPdfDropdownOpen(false);
                            }}
                            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-[11px] font-semibold bg-white hover:bg-amber-50 text-slate-800 hover:text-amber-950 border border-slate-200 hover:border-amber-300 transition-colors cursor-pointer text-left"
                            title={`Download PDF jadwal khusus ${wk.fullLabel}`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono-num font-bold text-amber-800">
                                  W-{wk.weekNumber}
                                </span>
                                <span className="text-[10.5px] text-slate-600 font-mono-num truncate">
                                  ({wk.rangeShort})
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500 font-normal">
                                {wkStatusParts.join(' · ')}
                              </div>
                            </div>
                            <span className="font-mono-num text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 shrink-0">
                              {wk.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dropdown Download Data Per Kode PO */}
          <div className="relative" ref={poPdfDropdownRef}>
            <button
              type="button"
              disabled={pdfSchedulesByPo.length === 0}
              onClick={() => {
                setIsPdfDropdownOpen(false);
                setIsPoPdfDropdownOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setPoMenuAlign(computeDropdownAlign(poPdfDropdownRef.current, 390));
                  }
                  return next;
                });
              }}
              aria-expanded={isPoPdfDropdownOpen}
              aria-haspopup="menu"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
                pdfSchedulesByPo.length > 0
                  ? 'bg-white hover:bg-amber-50 border-slate-300 hover:border-amber-400 text-slate-800 cursor-pointer shadow-2xs'
                  : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
              }`}
              title={
                pdfSchedulesByPo.length > 0
                  ? 'Download data jadwal pengiriman (PDF / CSV) berdasarkan kode PO'
                  : 'Belum ada data jadwal kode PO'
              }
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>Download Data Kode PO</span>
              <span className="font-mono-num text-[10.5px] font-extrabold px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300">
                {pdfSchedulesByPo.length}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                  isPoPdfDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isPoPdfDropdownOpen && pdfSchedulesByPo.length > 0 && (
              <div
                role="menu"
                className={`max-sm:fixed max-sm:inset-x-3 max-sm:top-24 max-sm:w-auto max-sm:max-h-[75vh] sm:absolute sm:top-full sm:mt-1.5 sm:w-[390px] sm:max-w-[calc(100vw-24px)] max-h-[82vh] overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-lg ring-1 ring-slate-900/5 p-2.5 z-40 space-y-2 ${
                  poMenuAlign === 'right'
                    ? 'sm:right-0 sm:left-auto'
                    : 'sm:left-0 sm:right-auto'
                }`}
              >
                <div className="px-1 pb-1.5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
                      Download Data Jadwal Per Kode PO
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Pilih status lalu unduh PDF atau CSV per kode PO
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPoPdfDropdownOpen(false)}
                    className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                    aria-label="Tutup menu download data kode PO"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Filter Status untuk Download Data Kode PO */}
                <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200">
                  {[
                    { id: 'ALL_STATUS' as SchedulePdfExportScope, label: 'Semua' },
                    { id: 'WAIT_PROGRESS' as SchedulePdfExportScope, label: 'Wait' },
                    { id: 'ON_WAY' as SchedulePdfExportScope, label: 'On Progress' },
                    { id: 'COMPLETED' as SchedulePdfExportScope, label: 'Selesai' },
                  ].map((opt) => {
                    const isActive = poExportScope === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPoExportScope(opt.id)}
                        className={`px-1.5 py-1 rounded text-[10.5px] font-bold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-amber-100 text-amber-950 border border-amber-300 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/80 border border-transparent'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Cari Kode PO */}
                {pdfSchedulesByPo.length > 3 && (
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2.5 pointer-events-none" />
                    <input
                      type="text"
                      value={poExportSearch}
                      onChange={(e) => setPoExportSearch(e.target.value)}
                      placeholder="Cari kode PO atau supplier..."
                      className="w-full pl-7 pr-6 py-1.5 text-[11px] rounded-lg border border-slate-300 bg-slate-50 focus:bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                    />
                    {poExportSearch && (
                      <button
                        type="button"
                        onClick={() => setPoExportSearch('')}
                        className="absolute right-2 text-slate-400 hover:text-slate-700 text-xs cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                )}

                {/* Rekap Semua Kode PO */}
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-slate-900">
                      Semua Kode PO ({filteredPdfSchedulesByPo.length} PO)
                    </div>
                    <div className="text-[10px] font-mono-num text-slate-500">
                      {poExportScope === 'WAIT_PROGRESS'
                        ? 'Khusus Status Wait Progress'
                        : poExportScope === 'ON_WAY'
                          ? 'Khusus Status On Progress'
                          : poExportScope === 'COMPLETED'
                            ? 'Khusus Status Selesai'
                            : 'Wait Progress + On Progress + Selesai'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={filteredPdfSchedulesByPo.length === 0}
                      onClick={() => {
                        handleDownloadScheduleByPo(undefined, poExportScope, 'PDF');
                        setIsPoPdfDropdownOpen(false);
                      }}
                      className="px-2 py-1 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[10.5px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                      title="Download PDF semua kode PO"
                    >
                      PDF
                    </button>
                    <button
                      type="button"
                      disabled={filteredPdfSchedulesByPo.length === 0}
                      onClick={() => {
                        handleDownloadScheduleByPo(undefined, poExportScope, 'CSV');
                        setIsPoPdfDropdownOpen(false);
                      }}
                      className="px-2 py-1 rounded-md bg-emerald-100 hover:bg-emerald-200 text-emerald-950 border border-emerald-300 text-[10.5px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                      title="Download CSV/Excel semua kode PO"
                    >
                      CSV
                    </button>
                  </div>
                </div>

                {/* Daftar Masing-Masing Kode PO */}
                <div className="max-h-64 overflow-y-auto space-y-1.5 pr-0.5">
                  {filteredPdfSchedulesByPo.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-slate-500">
                      Tidak ada kode PO pada status atau pencarian ini.
                    </div>
                  ) : (
                    filteredPdfSchedulesByPo.map((grp) => {
                      const statusParts: string[] = [];
                      if (grp.waitProgressCount > 0) statusParts.push(`${grp.waitProgressCount} Wait`);
                      if (grp.onProgressCount > 0) statusParts.push(`${grp.onProgressCount} On`);
                      if (grp.completedCount > 0) statusParts.push(`${grp.completedCount} Selesai`);
                      const scopedCount =
                        poExportScope === 'WAIT_PROGRESS'
                          ? grp.waitProgressCount
                          : poExportScope === 'ON_WAY'
                            ? grp.onProgressCount
                            : poExportScope === 'COMPLETED'
                              ? grp.completedCount
                              : grp.totalCount;
                      const poSummary = grp.matchedPo
                        ? computePoOperationalSummary(grp.matchedPo, schedules, transactions)
                        : null;
                      const isPoClosed = Boolean(
                        poSummary?.isClosedByQuota || grp.matchedPo?.status === 'CLOSED'
                      );
                      return (
                        <div
                          key={grp.poKey}
                          className={`rounded-lg border p-2 flex items-center justify-between gap-2 transition-colors ${
                            isPoClosed
                              ? 'border-red-200 bg-red-50/75 hover:border-red-300 hover:bg-red-100/60'
                              : 'border-slate-200 hover:border-amber-300 bg-white hover:bg-amber-50/30'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono-num text-[11px] font-extrabold px-1.5 py-0.5 rounded bg-amber-50 text-amber-950 border border-amber-300">
                                {grp.poNumber}
                              </span>
                              <span className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                                {scopedCount} Jadwal
                              </span>
                              {grp.matchedPo?.status && (() => {
                                const badgeLabel = isPoClosed
                                  ? 'PO Close'
                                  : grp.matchedPo.status === 'HOLD'
                                    ? 'HOLD'
                                    : 'ACTIVE';
                                return (
                                  <span
                                    className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${
                                      isPoClosed
                                        ? 'bg-red-100/75 text-red-700 border-red-200'
                                        : grp.matchedPo.status === 'HOLD'
                                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                                          : 'bg-sky-50 text-sky-800 border-sky-200'
                                    }`}
                                    title={
                                      isPoClosed && poSummary
                                        ? `PO Close: realisasi ${poSummary.progressPct.toFixed(1)}% (sisa ${poSummary.remainingKg.toLocaleString('id-ID')} Kg)`
                                        : undefined
                                    }
                                  >
                                    {badgeLabel}
                                  </span>
                                );
                              })()}
                            </div>
                            <div
                              className="text-[10.5px] font-semibold text-slate-700 truncate mt-0.5"
                              title={grp.supplierName}
                            >
                              {grp.supplierName}
                            </div>
                            <div className="text-[10px] font-mono-num text-slate-500">
                              {statusParts.join(' · ')} ·{' '}
                              {(grp.totalEstimatedKg / 1000).toLocaleString('id-ID', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}{' '}
                              Ton
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                handleDownloadScheduleByPo(grp.poNumber, poExportScope, 'PDF');
                                setIsPoPdfDropdownOpen(false);
                              }}
                              className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[10.5px] font-bold transition-colors cursor-pointer"
                              title={`Download PDF jadwal kode PO ${grp.poNumber}`}
                            >
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                handleDownloadScheduleByPo(grp.poNumber, poExportScope, 'CSV');
                                setIsPoPdfDropdownOpen(false);
                              }}
                              className="px-2 py-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10.5px] font-bold transition-colors cursor-pointer"
                              title={`Download CSV/Excel jadwal kode PO ${grp.poNumber}`}
                            >
                              CSV
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setIsSupplierBreakdownOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 text-xs font-mono-num font-bold px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
              isSupplierBreakdownOpen
                ? 'bg-amber-50 text-amber-950 border-amber-400'
                : 'bg-white text-slate-700 border-slate-300 hover:border-amber-400'
            }`}
            title="Klik untuk menampilkan atau menyembunyikan rincian jumlah rit per supplier"
          >
            <span>{filteredSchedules.length} Data Jadwal</span>
            {supplierRitBreakdown.length > 0 && (
              <>
                <span className="text-slate-400">·</span>
                <span className="text-[11px] font-sans font-semibold text-amber-800">
                  {supplierRitBreakdown.length} Supplier
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-500 transition-transform ${
                    isSupplierBreakdownOpen ? 'rotate-180' : ''
                  }`}
                />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Breakdown Ritase Per Supplier (Klik untuk filter cepat per supplier dengan warna pembeda) */}
      {isSupplierBreakdownOpen && supplierRitBreakdown.length > 0 && (
        <div className="bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 shadow-2xs space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 uppercase tracking-wide mr-1">
              <Building2 className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>Breakdown Supplier:</span>
            </div>

            <button
              type="button"
              onClick={() => setColSearchSupplier('')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                !colSearchSupplier
                  ? 'bg-slate-700 hover:bg-slate-600 border-slate-700 ring-2 ring-slate-300 shadow-xs'
                  : 'bg-slate-50 hover:bg-slate-100 border-slate-300'
              }`}
            >
              <span className={!colSearchSupplier ? 'text-white! font-bold' : 'text-slate-700!'}>
                Semua
              </span>
              <span
                className={`font-mono-num font-bold px-1.5 py-0.5 rounded text-[10.5px] border ${
                  !colSearchSupplier
                    ? 'bg-amber-400 text-slate-950! border-amber-500'
                    : 'bg-white text-slate-800! border-slate-200'
                }`}
              >
                {totalBreakdownRits} Rit
              </span>
            </button>

            {supplierRitBreakdown.map((item) => {
              const isSelected =
                colSearchSupplier.trim().toLowerCase() === item.supplierName.trim().toLowerCase();
              const color = getSupplierColor(item.supplierName);
              return (
                <button
                  key={item.supplierName}
                  type="button"
                  onClick={() =>
                    setColSearchSupplier(isSelected ? '' : item.supplierName)
                  }
                  title={`${item.supplierName}: ${item.ritCount} Rit · On Progress: ${item.onProgressCount} · Selesai: ${item.completedCount}. Klik untuk lihat detail jadwal supplier ini.`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                    isSelected ? color.pillActive : color.pillIdle
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isSelected ? 'bg-white' : color.dot
                    }`}
                  />
                  <span
                    className={`max-w-[200px] truncate ${
                      isSelected ? 'text-white! font-bold' : color.pillIdleText
                    }`}
                  >
                    {item.supplierName}
                  </span>
                  <span
                    className={`font-mono-num font-bold px-1.5 py-0.5 rounded text-[10.5px] border ${
                      isSelected ? color.pillActiveBadge : color.pillIdleBadge
                    }`}
                  >
                    {item.ritCount} Rit
                  </span>
                </button>
              );
            })}
          </div>

          {selectedSupplierBreakdown && (() => {
            const activeColor = getSupplierColor(selectedSupplierBreakdown.supplierName);
            return (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg border text-[11.5px] ${activeColor.summaryBar}`}
              >
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${activeColor.dot}`} />
                  <span className="font-bold">Detail Filter Aktif: {selectedSupplierBreakdown.supplierName}</span>
                  <span className="opacity-50">•</span>
                  <span className="font-mono-num font-bold">{selectedSupplierBreakdown.ritCount} Rit</span>
                  <span className="opacity-50">•</span>
                  <span>On Progress: <strong className="font-mono-num">{selectedSupplierBreakdown.onProgressCount}</strong></span>
                  <span className="opacity-50">•</span>
                  <span>Selesai: <strong className="font-mono-num">{selectedSupplierBreakdown.completedCount}</strong></span>
                </div>
                <button
                  type="button"
                  onClick={() => setColSearchSupplier('')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/90 hover:bg-white border border-slate-300 text-[11px] font-bold text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Tampilkan Semua</span>
                </button>
              </div>
            );
          })()}
        </div>
      )}

      {/* Filter Tabs & Quick Action */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 text-xs py-1">
          <label
            htmlFor="schedule-status-filter-select"
            className="text-slate-700 font-bold shrink-0"
          >
            Filter Status:
          </label>
          {(() => {
            const onWayCount = schedules.filter((s) => getEffectiveScheduleStatus(s) === 'ON_WAY').length;
            const waitCount = schedules.filter((s) => getEffectiveScheduleStatus(s) === 'SCHEDULED').length;
            const inProcessCount = schedules.filter((s) => {
              const eff = getEffectiveScheduleStatus(s);
              return OPERATIONAL_PROGRESS_STATUSES.has(eff) && eff !== 'COMPLETED' && eff !== 'REJECTED';
            }).length;
            const completedCount = schedules.filter((s) => getEffectiveScheduleStatus(s) === 'COMPLETED').length;
            const overdueCount = schedules.filter((s) => isScheduleOverdue(s)).length;

            return (
              <div className="flex items-center gap-2">
                <div className="relative">
                  <select
                    id="schedule-status-filter-select"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className={`appearance-none pl-3 pr-8 py-2 rounded-lg border text-xs font-bold font-mono-num transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-500/40 ${
                      statusFilter === 'ALL'
                        ? 'bg-white border-slate-300 text-slate-900 hover:border-amber-400'
                        : 'bg-amber-50 border-amber-400 text-amber-950'
                    }`}
                  >
                    <option value="ALL">Semua Jadwal ({schedules.length})</option>
                    <option value="ON_WAY">On Progress ({onWayCount})</option>
                    <option value="SCHEDULED">Wait Progress ({waitCount})</option>
                    <option value="IN_PROCESS">Proses Operasional ({inProcessCount})</option>
                    <option value="COMPLETED">Selesai ({completedCount})</option>
                    <option value="OVERDUE">Lewat Jadwal ({overdueCount})</option>
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                </div>

                {statusFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('ALL')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 text-[11px] font-semibold transition-colors cursor-pointer"
                    title="Tampilkan semua jadwal"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            );
          })()}
        </div>

        {/* Marking Otomatis Jadwal Kedatangan Hari Ini */}
        {todaySchedules.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-amber-100/95 via-amber-50 to-amber-100/80 border border-amber-300 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-400/80 flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4 text-amber-800" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-extrabold text-amber-950 uppercase tracking-wide text-[11px]">
                    Marking Otomatis Kedatangan Hari Ini ({todayFormattedLabel})
                  </span>
                  <span className="font-mono-num font-black text-amber-900">
                    {todaySchedules.length} Jadwal / Rit
                  </span>
                  <span aria-hidden="true" className="text-amber-500">·</span>
                  <span className="font-mono-num font-bold text-emerald-800">
                    {todayTotalKg.toLocaleString('id-ID')} Kg ({(todayTotalKg / 1000).toFixed(2)} Ton)
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setColSearchEta(isFilteringTodayEta ? '' : todayFormattedLabel)
              }
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isFilteringTodayEta
                  ? 'bg-slate-700 text-white border-slate-700 hover:bg-slate-800'
                  : 'bg-amber-500 hover:bg-amber-600 text-slate-950 border-amber-600/30 shadow-2xs'
              }`}
            >
              {isFilteringTodayEta
                ? 'Tampilkan Semua Tanggal'
                : `Fokus Hari Ini (${todaySchedules.length})`}
            </button>
          </div>
        )}

        {/* Operational Note for Overdue / No-Show Vendor */}
        {schedules.some((s) => isScheduleOverdue(s)) && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-bold text-amber-300">Peringatan Keterlambatan Vendor:</span> Terdapat jadwal yang telah melewati tanggal estimasi tiba (ETA) namun belum masuk Pos Security. Anda dapat klik <span className="font-bold text-sky-300">Revisi</span> untuk memundurkan tanggal ETA (Reschedule) atau ubah status ke <span className="font-bold text-rose-300">CANCELLED (Batal)</span>.
            </div>
          </div>
        )}
      </div>

      {/* Schedules Mobile Cards List */}
      <div className="block md:hidden space-y-3">
        {filteredSchedules.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 text-center text-slate-500 text-xs">
            Tidak ada jadwal kedatangan sesuai kriteria filter.
          </div>
        ) : (
          paginatedSchedules.map((sch) => {
            const poSeq = poSequenceMap.get(sch.id);
            const poIndex = poSeq ? poSeq.index : 0;
            const poTotal = poSeq ? poSeq.total : 1;
            const badge = getScheduleStatusBadge(sch);
            const linkedTx = getLinkedTransaction(sch);
            const isTodayEta = isScheduleEtaToday(sch);

            const supplierColor = getSupplierColor(sch.supplierName);
            return (
              <div
                key={sch.id}
                className={`rounded-xl p-4 space-y-3 shadow-xs border ${
                  isTodayEta
                    ? 'bg-gradient-to-br from-amber-50 via-amber-100/75 to-amber-50 border-amber-400 ring-1 ring-amber-300/70'
                    : `bg-white border-slate-300 ${supplierColor.cardAccent}`
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono-num font-bold text-amber-800 text-sm">{sch.poNumber}</span>
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-300">
                        #{poIndex >= 0 ? poIndex + 1 : 1}/{poTotal}
                      </span>
                      {isTodayEta && (
                        <span className="px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider bg-amber-500 text-slate-950">
                          Kedatangan Hari Ini
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-bold ${supplierColor.tableBadge}`}
                      >
                        <span className={`w-2 h-2 rounded-full shrink-0 ${supplierColor.dot}`} />
                        <span>{sch.supplierName}</span>
                      </span>
                      {sch.isLocked && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-50 border border-emerald-300 text-emerald-800"
                          title="Data jadwal terkunci dari perubahan otomatis"
                        >
                          <Lock className="w-2.5 h-2.5 shrink-0" />
                          Terkunci
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 mt-0.5">{sch.id}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className={`inline-block px-2 py-0.5 text-[10px] rounded border ${badge.badgeStyle}`}>
                      {badge.label}
                    </span>
                    {linkedTx && (
                      <div className="text-[10px] font-mono font-semibold text-slate-600 mt-0.5">
                        {linkedTx.vehiclePlate}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-950/70 p-2.5 rounded-lg border border-slate-800/80 font-mono-num">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Estimasi Berat Muatan (Kg)</span>
                    <span className="font-bold text-emerald-400 text-sm">
                      {Number(sch.estimatedTonnage).toLocaleString('id-ID')} Kg
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Ritase / Armada</span>
                    <span className="font-bold text-slate-200">{sch.estimatedTruckCount || 1} Armada</span>
                  </div>
                  <div className="col-span-2 pt-1 border-t border-slate-900 flex items-center justify-between gap-2 text-[11px]">
                    <span className={`flex items-center gap-1 font-sans ${isTodayEta ? 'text-amber-950 font-black' : 'text-slate-400'}`}>
                      <Calendar className="w-3.5 h-3.5 text-amber-600" />
                      ETA: {formatDateOnly(sch.etaDateTime)}
                      {isTodayEta ? ' (Hari Ini)' : ''}
                    </span>
                    {(() => {
                      const wkInfo = getScheduleWeekMeta(sch.etaDateTime);
                      return wkInfo ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-900 text-[10px] font-bold">
                          Week {wkInfo.weekNumber}
                        </span>
                      ) : null;
                    })()}
                  </div>
                </div>

                {sch.remarks && (
                  <p className="text-[11px] text-slate-400 italic">
                    "{sch.remarks}"
                  </p>
                )}

                {isAdmin && (
                  <div className="flex items-center gap-2">
                    {onToggleScheduleLock && (
                      <button
                        type="button"
                        onClick={() => onToggleScheduleLock(sch.id)}
                        className={`flex items-center justify-center gap-1 px-3 py-2 font-semibold text-xs rounded-lg border transition-colors shadow-xs cursor-pointer ${
                          sch.isLocked
                            ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                        }`}
                        title={
                          sch.isLocked
                            ? 'Buka kunci jadwal ini'
                            : 'Kunci jadwal ini agar data tidak berubah otomatis'
                        }
                      >
                        {sch.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        <span>{sch.isLocked ? 'Terkunci' : 'Kunci'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenEditSchedule(sch)}
                      className="flex-1 flex items-center justify-center gap-1 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-sky-400 border border-sky-500/30 font-semibold text-xs rounded-lg transition-colors shadow-xs"
                      title="Revisi Estimasi Berat Muatan atau Tanggal ETA"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Revisi Jadwal</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Schedules List Table (Desktop/Tablet) */}
      <div className="hidden md:block bg-white border border-slate-300 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-700 border-b border-slate-300 font-bold uppercase text-[10px] tracking-wide">
              <tr>
                <th className="py-2.5 px-2 whitespace-nowrap w-[108px]">ID Jadwal</th>
                <th className="py-2.5 px-2 whitespace-nowrap w-[112px]">No. PO & Kuota</th>
                <th className="py-2.5 px-2 whitespace-nowrap w-[108px]">
                  <button
                    type="button"
                    onClick={() => setEtaSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                    className="inline-flex items-center gap-1 font-bold uppercase tracking-wide text-slate-700 hover:text-amber-700 transition-colors cursor-pointer"
                    title={
                      etaSortDir === 'desc'
                        ? 'Urut Tanggal ETA terbaru/terakhir di atas (klik untuk balik ke terlama di atas)'
                        : 'Urut Tanggal ETA terlama di atas (klik untuk balik ke terbaru/terakhir di atas)'
                    }
                  >
                    <span>Tgl ETA</span>
                    {etaSortDir === 'desc' ? (
                      <ArrowDown className="w-3 h-3 text-amber-700 shrink-0" />
                    ) : (
                      <ArrowUp className="w-3 h-3 text-amber-700 shrink-0" />
                    )}
                  </button>
                </th>
                <th className="py-2.5 px-2 whitespace-nowrap text-center w-[98px]">Week</th>
                <th className="py-2.5 px-2 whitespace-nowrap text-right w-[96px]">Est. Berat</th>
                <th className="py-2.5 px-2 whitespace-nowrap text-center w-[72px]">Ritase</th>
                <th className="py-2.5 px-2 whitespace-nowrap w-[155px]">Nama Supplier</th>
                <th className="py-2.5 px-2 whitespace-nowrap w-[142px]">Status</th>
                <th className="py-2.5 px-2.5 min-w-[185px]">Keterangan</th>
                <th className="py-2.5 px-2 text-center whitespace-nowrap w-[106px]">Aksi</th>
              </tr>
              {/* BARIS KOLOM PENCARIAN DI BAWAH MASING-MASING HEADER */}
              <tr className="bg-slate-50 border-t border-slate-200 font-normal lowercase tracking-normal">
                {/* 1. ID Jadwal */}
                <th className="px-1.5 py-2">
                  <div className="relative flex items-center">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
                    <input
                      type="text"
                      value={colSearchId}
                      onChange={(e) => setColSearchId(e.target.value)}
                      placeholder="Cari ID..."
                      className="w-full pl-7 pr-6 py-1 text-[11px] font-normal normal-case rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSearchId && (
                      <button
                        type="button"
                        onClick={() => setColSearchId('')}
                        className="absolute right-1.5 text-slate-400 hover:text-slate-600 text-xs px-1 cursor-pointer"
                        title="Hapus pencarian ID"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                {/* 2. Nomor PO & Kuota */}
                <th className="px-1.5 py-2">
                  <div className="relative flex items-center">
                    <Search className="w-3 h-3 text-slate-400 absolute left-1.5 pointer-events-none" />
                    <input
                      type="text"
                      value={colSearchPo}
                      onChange={(e) => setColSearchPo(e.target.value)}
                      placeholder="No PO..."
                      className="w-full pl-6 pr-5 py-1 text-[11px] font-normal normal-case rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSearchPo && (
                      <button
                        type="button"
                        onClick={() => setColSearchPo('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-600 text-xs px-0.5 cursor-pointer"
                        title="Hapus pencarian PO"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                {/* 3. Tanggal Estimasi Tiba (ETA) */}
                <th className="px-1.5 py-2">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={colSearchEta}
                      onChange={(e) => setColSearchEta(e.target.value)}
                      placeholder="Tgl ETA..."
                      className="w-full px-1.5 pr-5 py-1 text-[11px] font-normal normal-case rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSearchEta && (
                      <button
                        type="button"
                        onClick={() => setColSearchEta('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-600 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter ETA"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                {/* 3b. Week berdasarkan Tgl ETA */}
                <th className="px-1.5 py-2">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={colSearchWeek}
                      onChange={(e) => setColSearchWeek(e.target.value)}
                      placeholder="Week..."
                      className="w-full px-1.5 pr-4 py-1 text-[11px] text-center font-normal normal-case rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSearchWeek && (
                      <button
                        type="button"
                        onClick={() => setColSearchWeek('')}
                        className="absolute right-0.5 text-slate-400 hover:text-slate-600 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter Week"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                {/* 4. Estimasi Berat Muatan (Kg) */}
                <th className="px-1.5 py-2">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={colSearchTonnage}
                      onChange={(e) => setColSearchTonnage(e.target.value)}
                      placeholder="Berat..."
                      className="w-full px-1.5 pr-5 py-1 text-[11px] text-right font-normal normal-case rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSearchTonnage && (
                      <button
                        type="button"
                        onClick={() => setColSearchTonnage('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-600 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter berat"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                {/* 5. Estimasi Ritase */}
                <th className="px-1.5 py-2">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={colSearchTruck}
                      onChange={(e) => setColSearchTruck(e.target.value)}
                      placeholder="Rit..."
                      className="w-full px-1.5 pr-4 py-1 text-[11px] text-center font-normal normal-case rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSearchTruck && (
                      <button
                        type="button"
                        onClick={() => setColSearchTruck('')}
                        className="absolute right-0.5 text-slate-400 hover:text-slate-600 text-xs px-0.5 cursor-pointer"
                        title="Hapus filter ritase"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                {/* 6. Nama Supplier (Dropdown Supplier Terdaftar) */}
                <th className="px-1.5 py-2">
                  <select
                    value={colSearchSupplier}
                    onChange={(e) => setColSearchSupplier(e.target.value)}
                    title="Filter berdasarkan Nama Supplier terdaftar"
                    className={`w-full px-1.5 py-1 text-[11px] normal-case rounded border focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs cursor-pointer ${
                      colSearchSupplier
                        ? 'border-amber-500 bg-amber-50/50 text-slate-900 font-semibold'
                        : 'border-slate-300 bg-white text-slate-800 font-normal'
                    }`}
                  >
                    <option value="">Semua Supplier ({registeredSupplierOptions.length})</option>
                    {registeredSupplierOptions.map((sup) => (
                      <option key={sup.name} value={sup.name}>
                        {sup.name} ({sup.count})
                      </option>
                    ))}
                  </select>
                </th>

                {/* 7. Status Kedatangan */}
                <th className="px-1.5 py-2">
                  <select
                    value={colSearchStatus}
                    onChange={(e) => setColSearchStatus(e.target.value)}
                    className="w-full px-1.5 py-1 text-[11px] font-normal normal-case rounded border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs cursor-pointer"
                  >
                    <option value="">Semua Status</option>
                    <option value="ON_WAY">On Progress</option>
                    <option value="SCHEDULED">Wait Progress</option>
                    <option value="ARRIVED_GATE">Tiba di Pos Security</option>
                    <option value="TIMBANG_MASUK">Timbang Masuk (Gross)</option>
                    <option value="BONGKAR">Bongkar di Stockpile</option>
                    <option value="TIMBANG_KELUAR">Timbang Keluar (Tare)</option>
                    <option value="GATE_OUT">Menunggu Gate Out</option>
                    <option value="COMPLETED">Selesai (Sudah Keluar)</option>
                    <option value="OVERDUE">Lewat Jadwal</option>
                    <option value="CANCELLED">Batal / No-Show</option>
                  </select>
                </th>

                {/* 8. Keterangan */}
                <th className="px-1.5 py-2">
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={colSearchRemarks}
                      onChange={(e) => setColSearchRemarks(e.target.value)}
                      placeholder="Cari Keterangan..."
                      className="w-full px-2 pr-6 py-1 text-[11px] font-normal normal-case rounded border border-slate-300 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 shadow-2xs"
                    />
                    {colSearchRemarks && (
                      <button
                        type="button"
                        onClick={() => setColSearchRemarks('')}
                        className="absolute right-1 text-slate-400 hover:text-slate-600 text-xs px-1 cursor-pointer"
                        title="Hapus filter keterangan"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </th>

                {/* 9. Aksi / Filter & Kunci Semua */}
                <th className="px-1.5 py-2 text-center whitespace-nowrap">
                  <div className="flex items-center justify-center gap-1">
                    {isAnyColFilterActive ? (
                      <button
                        type="button"
                        onClick={handleResetColFilters}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                        title="Reset semua filter kolom"
                      >
                        <FilterX className="w-3 h-3 shrink-0" />
                        <span>Reset ({activeColFilterCount})</span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center justify-center gap-1 text-[10px] text-slate-600 font-medium py-1 px-1 whitespace-nowrap">
                        <Search className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>Filter</span>
                      </div>
                    )}
                    {isAdmin &&
                      onLockAllSchedules &&
                      (() => {
                        const unlockedCount = schedules.filter((s) => !s.isLocked).length;
                        if (unlockedCount === 0) return null;
                        return (
                          <button
                            type="button"
                            onClick={onLockAllSchedules}
                            className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[10px] font-bold normal-case transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                            title="Kunci seluruh jadwal yang belum terkunci agar tidak berubah otomatis"
                          >
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>Kunci Semua ({unlockedCount})</span>
                          </button>
                        );
                      })()}
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-slate-700 font-mono-num">
              {filteredSchedules.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center bg-slate-50/50">
                    <div className="flex flex-col items-center justify-center gap-2 max-w-md mx-auto">
                      <Search className="w-8 h-8 text-slate-400" />
                      <p className="text-sm font-bold text-slate-800 font-sans">Tidak Ada Jadwal Kedatangan Yang Cocok</p>
                      <p className="text-xs text-slate-500 font-sans">
                        Tidak ditemukan jadwal kedatangan yang sesuai dengan kriteria pencarian kolom atau filter.
                      </p>
                      {(isAnyColFilterActive || statusFilter !== 'ALL') && (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusFilter('ALL');
                            handleResetColFilters();
                          }}
                          className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg shadow-2xs transition-colors cursor-pointer font-sans"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reset Semua Filter Kolom
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedSchedules.map((sch) => {
                  const badge = getScheduleStatusBadge(sch);
                  const linkedTx = getLinkedTransaction(sch);
                  const isTodayEta = isScheduleEtaToday(sch);

                  // Nomor urut kronologis (#1/N s/d #N/N) per PO sesuai Tgl ETA & RIT
                  const poSeq = poSequenceMap.get(sch.id);
                  const poIndex = poSeq ? poSeq.index : 0;
                  const poTotal = poSeq ? poSeq.total : 1;

                  return (
                    <tr
                      key={sch.id}
                      className={`transition-colors ${
                        isTodayEta ? 'row-eta-today' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-2 max-w-[108px]">
                        <span
                          className={`inline-block max-w-full truncate font-mono-num font-bold px-1.5 py-0.5 rounded border text-[11px] ${
                            isTodayEta
                              ? 'text-amber-950 bg-white/90 border-amber-400'
                              : 'text-slate-900 bg-slate-100 border-slate-300'
                          }`}
                          title={sch.id}
                        >
                          {sch.id}
                        </span>
                      </td>

                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <div className="font-mono-num font-bold text-amber-800 flex items-center gap-1">
                          <span>{sch.poNumber}</span>
                          <span 
                            className={`px-1 py-0.2 rounded text-[10px] font-semibold border ${
                              isTodayEta
                                ? 'bg-white/90 text-amber-950 border-amber-400/90'
                                : 'bg-slate-100 text-slate-700 border-slate-300'
                            }`}
                            title={`Data ke-${poIndex >= 0 ? poIndex + 1 : 1} dari total ${poTotal} data di PO ini`}
                          >
                            #{poIndex >= 0 ? poIndex + 1 : 1}/{poTotal}
                          </span>
                        </div>
                      </td>

                      <td className="py-2.5 px-2 font-mono-num whitespace-nowrap">
                        {isTodayEta ? (
                          <div className="inline-flex flex-col items-start gap-0.5 px-2 py-1 rounded-md bg-amber-200/85 border border-amber-400/90">
                            <div className="text-amber-950 font-black flex items-center gap-1 leading-tight">
                              <Calendar className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                              <span>{formatDateOnly(sch.etaDateTime)}</span>
                            </div>
                            <span className="text-[9px] font-sans font-extrabold uppercase tracking-wider text-amber-900 leading-none">
                              Hari Ini
                            </span>
                          </div>
                        ) : (
                          <div className="text-slate-800 font-semibold flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>{formatDateOnly(sch.etaDateTime)}</span>
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-2 font-mono-num text-center whitespace-nowrap">
                        {(() => {
                          const wkInfo = getScheduleWeekMeta(sch.etaDateTime);
                          return wkInfo ? (
                            <div
                              className="inline-flex flex-col items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-300/80 text-amber-950"
                              title={wkInfo.fullLabel}
                            >
                              <span className="font-bold text-[11px] leading-tight">
                                Week {wkInfo.weekNumber}
                              </span>
                              <span className="text-[9.5px] font-sans text-slate-600 leading-tight">
                                {wkInfo.rangeShort.slice(0, 13)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          );
                        })()}
                      </td>

                      <td className="py-2.5 px-2 font-mono-num text-right whitespace-nowrap">
                        <span className="font-bold text-emerald-800 text-xs block">
                          {Number(sch.estimatedTonnage).toLocaleString('id-ID')} Kg
                        </span>
                        <span className="text-[10px] text-slate-500 block">
                          ({(Number(sch.estimatedTonnage) / 1000).toFixed(2)} Ton)
                        </span>
                      </td>

                      <td className="py-2.5 px-2 font-mono-num text-center whitespace-nowrap">
                        <span className="text-slate-800 font-medium">{sch.estimatedTruckCount || 1} Armada</span>
                      </td>

                      <td className="py-2.5 px-2 font-sans max-w-[185px]">
                        {(() => {
                          const supplierColor = getSupplierColor(sch.supplierName);
                          return (
                            <div className="space-y-1">
                              <div
                                className={`inline-flex items-start gap-1.5 px-2 py-1 rounded-md border font-bold text-[11px] leading-snug max-w-full ${supplierColor.tableBadge}`}
                                title={sch.supplierName}
                              >
                                <Building2 className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${supplierColor.tableIcon}`} />
                                <span className="break-words">{sch.supplierName}</span>
                              </div>
                              {sch.isLocked && (
                                <div>
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-50 border border-emerald-300 text-emerald-800"
                                    title="Nama supplier, PO, tanggal & berat terkunci dari perubahan otomatis"
                                  >
                                    <Lock className="w-2.5 h-2.5 shrink-0" />
                                    <span>Terkunci</span>
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-2.5 px-2 font-sans">
                        <div className="space-y-0.5">
                          <span className={`inline-block px-2 py-0.5 text-[10px] rounded border whitespace-nowrap ${badge.badgeStyle}`}>
                            {badge.label}
                          </span>
                          {linkedTx && (
                            <div className="text-[10px] font-mono text-slate-600 font-semibold flex items-center gap-1 whitespace-nowrap">
                              <span>{linkedTx.vehiclePlate}</span>
                              {linkedTx.nettoTons > 0 && (
                                <span className="text-emerald-700">· {linkedTx.nettoTons.toFixed(2)} T</span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-slate-800 text-[11px] min-w-[185px] whitespace-normal break-words leading-snug font-sans font-medium">
                        {sch.remarks || '-'}
                      </td>

                      <td className="py-2.5 px-2 text-center font-sans whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailSchedule(sch)}
                            className="inline-flex items-center gap-1 px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold text-[11px] rounded-lg transition-colors shadow-2xs cursor-pointer"
                            title="Lihat Rincian Data Jadwal & Realisasi Pengiriman"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Rincian</span>
                          </button>
                          {isAdmin && (
                            <>
                              {onToggleScheduleLock && (
                                <button
                                  type="button"
                                  onClick={() => onToggleScheduleLock(sch.id)}
                                  className={`inline-flex items-center justify-center p-1 border font-semibold text-xs rounded-lg transition-colors cursor-pointer ${
                                    sch.isLocked
                                      ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-300'
                                      : 'bg-slate-50 hover:bg-slate-100 text-slate-500 border-slate-300'
                                  }`}
                                  title={
                                    sch.isLocked
                                      ? 'Jadwal Terkunci — klik untuk membuka kunci'
                                      : 'Klik untuk mengunci data jadwal dari perubahan otomatis'
                                  }
                                >
                                  {sch.isLocked ? (
                                    <Lock className="w-3.5 h-3.5" />
                                  ) : (
                                    <Unlock className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenEditSchedule(sch)}
                                className="inline-flex items-center gap-1 px-2 py-1 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 font-semibold text-[11px] rounded-lg transition-colors shadow-2xs cursor-pointer"
                                title="Revisi Estimasi Berat Muatan atau Rincian Jadwal Ini"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Revisi</span>
                              </button>
                              {onDeleteSchedule && (
                                <button
                                  type="button"
                                  onClick={() => setDeletingSchedule(sch)}
                                  className="inline-flex items-center gap-1 p-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 font-semibold text-xs rounded-lg transition-colors cursor-pointer"
                                  title="Hapus Jadwal (Kembalikan Kuota)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination Bar Riwayat Jadwal Pengiriman (Maksimal 15 data per halaman) */}
      {filteredSchedules.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-white border border-slate-300 rounded-xl shadow-xs text-xs">
          <div className="text-slate-600 font-mono-num">
            Menampilkan{' '}
            <strong className="text-slate-900 font-bold">
              {scheduleStartIdx + 1}–{scheduleEndIdx}
            </strong>{' '}
            dari{' '}
            <strong className="text-slate-900 font-bold">{filteredSchedules.length}</strong> Data Jadwal
            <span className="text-slate-400 mx-1.5">·</span>
            <span>
              Halaman <strong className="text-slate-900 font-bold">{safeSchedulePage}</strong> / {totalSchedulePages}
            </span>
          </div>

          {totalSchedulePages > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={safeSchedulePage <= 1}
                onClick={() => setSchedulePage((p) => Math.max(1, p - 1))}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  safeSchedulePage <= 1
                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                    : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer shadow-2xs'
                }`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>

              <div className="flex items-center gap-1">
                {schedulePageNumbers.map((pageItem, idx) =>
                  pageItem === 'ellipsis' ? (
                    <span key={`sch-ellipsis-${idx}`} className="px-1.5 text-xs text-slate-500 select-none">
                      …
                    </span>
                  ) : (
                    <button
                      key={pageItem}
                      type="button"
                      onClick={() => setSchedulePage(pageItem)}
                      className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-mono-num font-bold border transition-colors cursor-pointer ${
                        pageItem === safeSchedulePage
                          ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-2xs'
                          : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      {pageItem}
                    </button>
                  )
                )}
              </div>

              <button
                type="button"
                disabled={safeSchedulePage >= totalSchedulePages}
                onClick={() => setSchedulePage((p) => Math.min(totalSchedulePages, p + 1))}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  safeSchedulePage >= totalSchedulePages
                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                    : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300 cursor-pointer shadow-2xs'
                }`}
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Full-Screen Modal Add Schedule (Supports Single & Multi/Batch up to 100 data per PO) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-white flex flex-col w-screen h-screen overflow-hidden text-slate-900">
          {/* Full-Width Sticky Header */}
          <div className="shrink-0 flex justify-between items-center px-4 sm:px-6 lg:px-8 py-3.5 border-b border-slate-200 bg-white">
            <div className="flex items-center gap-2.5">
              <Calendar className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
                  Input Jadwal Pengiriman
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Atur jadwal pengiriman batubara berdasarkan sisa kuota Purchase Order (PO)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 border border-slate-200 transition-colors text-xs font-semibold cursor-pointer"
              title="Tutup halaman input jadwal"
            >
              <X className="w-4 h-4" />
              <span className="hidden sm:inline">Tutup</span>
            </button>
          </div>

          {/* Schedule Entry Full-Screen Form */}
          <form onSubmit={handleMultiSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Scrollable Full-Width Workspace */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
              {/* PO Selector Field — Langkah Utama (Distinct Primary Highlight Card) */}
              <div className="space-y-3">
                {(() => {
                  const poSelectorState = !hasSelectedPo
                    ? 'is-unselected'
                    : isPoClosedByMinQuota || isAllQuotaScheduled
                      ? 'is-blocked'
                      : 'is-selected';
                  return (
                    <div className={`po-selector-primary-card ${poSelectorState} space-y-2.5`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="schedule-po-selector"
                          className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-2"
                        >
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black tracking-wide uppercase ${
                              !hasSelectedPo
                                ? 'po-step-badge-required'
                                : poSelectorState === 'is-blocked'
                                  ? 'po-step-badge-blocked'
                                  : 'po-step-badge-selected'
                            }`}
                          >
                            {!hasSelectedPo
                              ? 'Langkah 1 · Wajib Dipilih'
                              : poSelectorState === 'is-blocked'
                                ? 'Langkah 1 · PO Terkunci'
                                : 'Langkah 1 · PO Terpilih'}
                          </span>
                          <span>Pilih Purchase Order (PO) Aktif dari Vendor *</span>
                        </label>

                        <span className="text-[11px] font-semibold text-slate-700">
                          {!hasSelectedPo
                            ? 'Hal utama: pilih PO vendor dulu sebelum input jadwal'
                            : currentPo
                              ? `Vendor: ${currentPo.supplierName}`
                              : ''}
                        </span>
                      </div>

                      <select
                        id="schedule-po-selector"
                        required
                        value={selectedPoId}
                        onChange={(e) => handlePoChange(e.target.value)}
                        className={`po-selector-select ${poSelectorState} w-full rounded-lg px-3.5 py-2.5 text-xs sm:text-sm font-bold cursor-pointer`}
                      >
                        {activePos.length === 0 ? (
                          <option value="">(Belum ada PO aktif — Silakan buat PO baru terlebih dahulu)</option>
                        ) : (
                          <>
                            <option value="">
                              -- WAJIB PILIH PURCHASE ORDER (PO) &amp; VENDOR TERLEBIH DAHULU --
                            </option>
                            {activePos.map((po) => {
                              const actualRemKg = getPoRemainingQuotaKg(po);
                              const baseAvailKg = getPoBaseAvailableKg(po);
                              const isSelectedOption = po.id === selectedPoId;
                              const liveRemKg = isSelectedOption
                                ? Math.max(0, baseAvailKg - draftScheduledKg)
                                : baseAvailKg;
                              const baseEstRits = Math.floor(baseAvailKg / STANDARD_RIT_KG);
                              const liveEstRits = Math.floor(liveRemKg / STANDARD_RIT_KG);
                              const isPoClosedMin = actualRemKg < MIN_PO_REMAINING_FOR_SCHEDULE_KG;
                              const isPoAllScheduled = !isPoClosedMin && baseAvailKg < MIN_PO_REMAINING_FOR_SCHEDULE_KG;
                              const statusTag = isPoClosedMin
                                ? 'PO CLOSE (< 33 T)'
                                : isPoAllScheduled
                                  ? 'Est. 0 Rit - Terjadwal Penuh'
                                  : isSelectedOption && multiRows.length > 0
                                    ? `Est. ${liveEstRits} Rit · Input ${multiRows.length}/${baseEstRits} Rit`
                                    : `Est. ${liveEstRits} Rit @ 33 T`;
                              const shownRemKg = isPoClosedMin ? actualRemKg : liveRemKg;
                              return (
                                <option key={po.id} value={po.id}>
                                  [{statusTag}] {po.poNumber} — {po.supplierName} (Sisa Kuota: {shownRemKg.toLocaleString('id-ID')} Kg)
                                </option>
                              );
                            })}
                          </>
                        )}
                      </select>

                      {!hasSelectedPo && activePos.length > 0 && (
                        <p className="text-[11px] font-semibold text-amber-900 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>
                            Silakan pilih Purchase Order (PO) vendor pada kolom di atas untuk membuka estimasi ritase dan mulai mengisi jadwal pengiriman.
                          </span>
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Quota Progress Banner for Selected PO (Estimasi Ritase Kirim @ 33.000 Kg) */}
                {hasSelectedPo && (
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-300 font-semibold flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-amber-400" />
                      Status Estimasi Ritase Kirim PO Ini (@ 33.000 Kg/Rit):
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isPoClosedByMinQuota && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                          PO CLOSE · Sisa &lt; 33 Ton
                        </span>
                      )}
                      <span className={`px-2 py-0.5 rounded text-[11px] font-bold font-mono-num ${
                        isSchedulingBlocked
                          ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                          : poLiveRemainingRits <= 2
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      }`}>
                        {isPoClosedByMinQuota
                          ? '0 Rit Tersisa (DITUTUP / CLOSE)'
                          : isAllQuotaScheduled
                            ? `0 Rit Tersisa · Semua Kuota Sudah Terjadwal (${poBaseAvailableKg.toLocaleString('id-ID')} Kg)`
                            : `Est. ${poLiveRemainingRits} Rit Tersisa · Input ${multiRows.length}/${maxSchedulableRits} Rit`}
                      </span>
                    </div>
                  </div>

                  {/* Visual Progress Bar (Progress Input Ritase terhadap Saldo Sisa Kuota Tersedia) */}
                  <div className="w-full bg-slate-900 h-2.5 rounded-full overflow-hidden flex border border-slate-800 p-0.5">
                    <div 
                      className={`h-full rounded-full transition-all duration-300 ${
                        isSchedulingBlocked || poLiveRemainingKg < STANDARD_RIT_KG
                          ? 'bg-rose-500'
                          : poLiveRemainingRits <= 2
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                      }`}
                      style={{
                        width: `${
                          isSchedulingBlocked
                            ? 100
                            : poBaseAvailableKg > 0
                              ? Math.min(100, (draftScheduledKg / poBaseAvailableKg) * 100)
                              : 0
                        }%`,
                      }}
                    />
                  </div>

                  {currentPo && (
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-slate-400 font-mono-num pt-0.5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span>
                          Sisa PO Aktual: <strong className="text-slate-200">{poRemainingKg.toLocaleString('id-ID')} Kg</strong>
                        </span>
                        {poPendingScheduledKg > 0 && (
                          <span>
                            · Jadwal Aktif: <strong className="text-amber-300">-{poPendingScheduledKg.toLocaleString('id-ID')} Kg ({poPendingScheduledCount} Rit)</strong>
                          </span>
                        )}
                        {draftScheduledKg > 0 && (
                          <span>
                            · Draf Input: <strong className="text-sky-300">-{draftScheduledKg.toLocaleString('id-ID')} Kg ({multiRows.length} Rit)</strong>
                          </span>
                        )}
                      </div>
                      <span>
                        Saldo Sisa Kuota:{' '}
                        <strong className={poLiveRemainingKg < STANDARD_RIT_KG ? 'text-rose-400' : 'text-emerald-300'}>
                          {poLiveRemainingKg.toLocaleString('id-ID')} Kg (Est. {poLiveRemainingRits} Rit)
                        </strong>
                      </span>
                    </div>
                  )}
                </div>
                )}
              </div>
              {createError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs font-semibold text-rose-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}
                {/* Multi Entry Action Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                  <span className="text-xs font-bold text-slate-800">
                    Daftar Jadwal Pengiriman ({multiRows.length} Rit · {draftScheduledKg.toLocaleString('id-ID')} Kg):
                  </span>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (currentPo && (isPoClosedByMinQuota || isAllQuotaScheduled)) {
                          setCreateError(getPoClosedRejectionMessage(currentPo));
                          return;
                        }
                        setIsManualPanelOpen((prev) => !prev);
                      }}
                      disabled={isSchedulingBlocked}
                      className={`px-2.5 py-1 text-xs font-bold rounded border transition-colors flex items-center gap-1.5 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                        isManualPanelOpen
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>Update Manual</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleAddMultiRow()}
                      disabled={poLiveRemainingKg < STANDARD_RIT_KG || isSchedulingBlocked}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 text-xs font-semibold rounded border border-slate-300 transition-colors flex items-center gap-1 shadow-xs cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-amber-600" />
                      <span>Tambah 1 Baris</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickGenerateRows(5)}
                      disabled={maxSchedulableRits < 5 || isSchedulingBlocked}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 text-xs font-medium rounded border border-slate-300 transition-colors shadow-xs cursor-pointer"
                    >
                      + Isi 5 Rit
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickGenerateRows(10)}
                      disabled={maxSchedulableRits < 10 || isSchedulingBlocked}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 text-xs font-medium rounded border border-slate-300 transition-colors shadow-xs cursor-pointer"
                    >
                      + Isi 10 Rit
                    </button>

                    <button
                      type="button"
                      onClick={() => handleQuickGenerateRows(maxSchedulableRits)}
                      disabled={maxSchedulableRits <= 0 || isSchedulingBlocked}
                      className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed text-amber-900 text-xs font-semibold rounded border border-amber-300 transition-colors shadow-xs cursor-pointer"
                    >
                      Isi Sisa Rit ({maxSchedulableRits} Rit)
                    </button>
                  </div>
                </div>

                {/* Panel Pengisian & Update Manual Daftar Jadwal */}
                {isManualPanelOpen && (
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <SlidersHorizontal className="w-4 h-4 text-emerald-700 shrink-0" />
                        <div>
                          <div className="font-bold text-slate-900">
                            Pengisian &amp; Update Manual Daftar Jadwal
                          </div>
                          <div className="text-[11px] text-slate-600">
                            Atur jumlah jadwal, tanggal mulai, rit per hari, estimasi berat, dan penomoran RIT secara manual lalu terapkan ke daftar.
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsManualPanelOpen(false)}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-white/70 cursor-pointer"
                      >
                        Sembunyikan
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Jumlah Rit (Maks {maxSchedulableRits} Rit)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, maxSchedulableRits)}
                          value={manualConfig.rowCount}
                          onChange={(e) =>
                            setManualConfig((prev) => ({ ...prev, rowCount: e.target.value }))
                          }
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Tanggal Mulai (ETA)
                        </label>
                        <input
                          type="date"
                          value={manualConfig.startDate}
                          onClick={(e) => {
                            try {
                              (e.currentTarget as HTMLInputElement).showPicker?.();
                            } catch {
                              /* fallback */
                            }
                          }}
                          onChange={(e) =>
                            setManualConfig((prev) => ({ ...prev, startDate: e.target.value }))
                          }
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-emerald-600 cursor-pointer"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Pola Tanggal (Rit/Hari)
                        </label>
                        <select
                          value={manualConfig.ritsPerDay}
                          onChange={(e) =>
                            setManualConfig((prev) => ({
                              ...prev,
                              ritsPerDay: Number(e.target.value),
                            }))
                          }
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-600"
                        >
                          <option value={0}>Semua Tanggal Sama</option>
                          <option value={1}>1 Rit / Hari (+1 Hari)</option>
                          <option value={2}>2 Rit / Hari</option>
                          <option value={3}>3 Rit / Hari</option>
                          <option value={4}>4 Rit / Hari</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1 whitespace-nowrap truncate">
                          Berat / Jadwal (Kg)
                          {Number(manualConfig.tonnageKg) > 0 && (
                            <span className="ml-1 text-emerald-700 font-mono-num">
                              ({(Number(manualConfig.tonnageKg) / 1000).toLocaleString('id-ID', {
                                minimumFractionDigits: 1,
                                maximumFractionDigits: 2,
                              })} T)
                            </span>
                          )}
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={manualConfig.tonnageKg}
                          onChange={(e) =>
                            setManualConfig((prev) => ({ ...prev, tonnageKg: e.target.value }))
                          }
                          placeholder="33000"
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Armada / Baris
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={manualConfig.truckCount}
                          onChange={(e) =>
                            setManualConfig((prev) => ({ ...prev, truckCount: e.target.value }))
                          }
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Mulai RIT Ke-
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={manualConfig.startRitNumber}
                          onChange={(e) =>
                            setManualConfig((prev) => ({
                              ...prev,
                              startRitNumber: e.target.value,
                            }))
                          }
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono-num focus:outline-none focus:border-emerald-600"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end">
                      <div className="lg:col-span-5">
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Awalan Keterangan Pengiriman
                        </label>
                        <input
                          type="text"
                          value={manualConfig.remarksPrefix}
                          onChange={(e) =>
                            setManualConfig((prev) => ({
                              ...prev,
                              remarksPrefix: e.target.value.toUpperCase(),
                            }))
                          }
                          placeholder="PENGIRIMAN BATUBARA RIT KE-"
                          className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 uppercase focus:outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div className="lg:col-span-7 flex flex-wrap items-center gap-x-3 gap-y-1.5 bg-white/80 border border-emerald-200 rounded-lg px-3 py-2">
                        <span className="text-[11px] font-bold text-slate-700">
                          Kolom di-update:
                        </span>
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={manualConfig.applyDate}
                            onChange={(e) =>
                              setManualConfig((prev) => ({
                                ...prev,
                                applyDate: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-600"
                          />
                          <span>Tanggal ETA</span>
                        </label>
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={manualConfig.applyTonnage}
                            onChange={(e) =>
                              setManualConfig((prev) => ({
                                ...prev,
                                applyTonnage: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-600"
                          />
                          <span>Berat (Kg)</span>
                        </label>
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={manualConfig.applyTruckCount}
                            onChange={(e) =>
                              setManualConfig((prev) => ({
                                ...prev,
                                applyTruckCount: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-600"
                          />
                          <span>Armada</span>
                        </label>
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={manualConfig.applyRemarks}
                            onChange={(e) =>
                              setManualConfig((prev) => ({
                                ...prev,
                                applyRemarks: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-600"
                          />
                          <span>Keterangan RIT</span>
                        </label>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={handleManualBulkUpdateRows}
                        disabled={multiRows.length === 0 || isSchedulingBlocked}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors shadow-xs cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Terapkan Update Manual ({multiRows.length} Baris)</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleManualGenerateList}
                        disabled={maxSchedulableRits <= 0 || isSchedulingBlocked}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-100 disabled:opacity-50 text-emerald-900 border border-emerald-300 text-xs font-bold rounded-lg transition-colors shadow-xs cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 text-emerald-700" />
                        <span>
                          Buat / Ganti Daftar ({Math.min(Math.max(1, Math.floor(Number(manualConfig.rowCount) || 1)), Math.max(1, maxSchedulableRits))} Rit)
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={handleManualAppendRows}
                        disabled={
                          poLiveRemainingKg < Math.max(1, Number(manualConfig.tonnageKg || STANDARD_RIT_KG)) ||
                          isSchedulingBlocked
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-800 border border-slate-300 text-xs font-semibold rounded-lg transition-colors shadow-xs cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-amber-600" />
                        <span>
                          Tambah {Math.max(1, Math.floor(Number(manualConfig.rowCount) || 1))} Baris Manual
                        </span>
                      </button>
                    </div>

                    {manualFeedback && (
                      <div className="p-2 rounded-lg bg-white border border-emerald-300 text-emerald-900 text-[11px] font-semibold flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>{manualFeedback}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Rekomendasi Harian (2 Rit / 2 Armada) & Saran AI */}
                {currentPo && (
                  <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3.5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Truck className="w-4 h-4 text-sky-700 shrink-0" />
                        <div>
                          <div className="font-bold text-slate-900">
                            Rekomendasi Pengiriman 2 Rit / 2 Armada per Hari &amp; Saran AI
                          </div>
                          <div className="text-[11px] text-slate-600">
                            Saldo sisa kuota belum terjadwal:{' '}
                            <strong className="font-mono-num text-slate-900">
                              {poUnscheduledKg.toLocaleString('id-ID')} Kg
                            </strong>{' '}
                            (estimasi{' '}
                            <strong className="font-mono-num text-amber-800">
                              {poLiveRemainingRits} rit
                            </strong>{' '}
                            @ 33 Ton)
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleRequestAiAdvice}
                        disabled={isLoadingAiAdvice || isSchedulingBlocked}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors shadow-xs cursor-pointer"
                      >
                        {isLoadingAiAdvice ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        )}
                        <span>{isLoadingAiAdvice ? 'Menganalisis AI...' : 'Minta Saran AI'}</span>
                      </button>
                    </div>

                    {/* Quick Preset untuk 2 Rit / 2 Armada dalam 1 Hari */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleApplyTwoRitSplit}
                        disabled={isSchedulingBlocked}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white hover:bg-sky-100 disabled:opacity-50 disabled:cursor-not-allowed text-sky-900 border border-sky-300 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer"
                        title="Buat 2 baris terpisah di hari yang sama (Pagi & Siang) agar bisa Check-In Security per truk"
                      >
                        <Plus className="w-3.5 h-3.5 text-sky-700" />
                        <span>Rekomendasi: 2 Rit Terpisah (1 Hari)</span>
                      </button>
                    </div>

                    {/* Error dari Endpoint Saran AI */}
                    {aiAdviceError && (
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-[11px] flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>{aiAdviceError}</span>
                      </div>
                    )}

                    {/* Hasil Saran AI Gemini */}
                    {aiAdvice && (
                      <div className="p-3 rounded-xl bg-white border border-sky-300 space-y-2.5 shadow-2xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                          <span className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                            <Sparkles className="w-4 h-4 text-amber-500" />
                            <span>Hasil Analisis &amp; Saran AI</span>
                          </span>
                          {aiAdvice.usulPembagianBaris && aiAdvice.usulPembagianBaris.length > 0 && (
                            <button
                              type="button"
                              onClick={handleApplyAiSuggestedRows}
                              disabled={maxSchedulableRits <= 0 || isSchedulingBlocked}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Terapkan Usulan Baris AI ({Math.min(aiAdvice.usulPembagianBaris.length, Math.max(1, maxSchedulableRits))} Rit)</span>
                            </button>
                          )}
                        </div>

                        <div className="space-y-1.5 text-[11px] text-slate-700 leading-relaxed">
                          <div>
                            <strong className="text-slate-900">Strategi Kuota PO:</strong>{' '}
                            {aiAdvice.ringkasanStrategi}
                          </div>
                          <div>
                            <strong className="text-slate-900">Saran 2 Rit / 2 Armada per Hari:</strong>{' '}
                            {aiAdvice.rekomendasiDuaRitHarian}
                          </div>
                          <div>
                            <strong className="text-slate-900">Antrean &amp; Stockpile:</strong>{' '}
                            {aiAdvice.analisisAntreanDanStockpile}
                          </div>
                          {aiAdvice.saranAksiCepat && aiAdvice.saranAksiCepat.length > 0 && (
                            <div>
                              <strong className="text-slate-900 block mb-0.5">Langkah Disarankan:</strong>
                              <ul className="list-disc list-inside space-y-0.5 text-slate-700">
                                {aiAdvice.saranAksiCepat.map((item, i) => (
                                  <li key={i}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Rows List (only displayed once schedule rows have been added) */}
                {multiRows.length > 0 && (
                  <div className="space-y-3">
                    {multiRows.map((row, idx) => {
                      const rowSlotNumber = poScheduleCount + idx + 1;
                      return (
                        <div
                          key={row.id}
                          className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-2.5 relative group shadow-xs"
                        >
                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
                            <span className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2 font-mono-num">
                              <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-900 border border-amber-300 flex items-center justify-center text-[11px] font-bold">
                                {idx + 1}
                              </span>
                              Data Jadwal #{idx + 1} (Rit ke-{idx + 1} dari Est. {maxSchedulableRits} Rit · Jadwal #{rowSlotNumber})
                            </span>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDuplicateMultiRow(row.id)}
                                disabled={
                                  poLiveRemainingKg < Math.max(1, Number(row.estimatedTonnage || STANDARD_RIT_KG)) ||
                                  isSchedulingBlocked
                                }
                                className="p-1.5 text-slate-500 hover:text-sky-700 hover:bg-sky-50 rounded disabled:opacity-30 transition-colors cursor-pointer"
                                title="Duplikat baris jadwal ini"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveMultiRow(row.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                title="Hapus baris jadwal ini"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
                          <div className="md:col-span-3">
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Tanggal Estimasi Tiba (ETA) *
                            </label>
                            <div className="relative flex items-center">
                              <button
                                type="button"
                                onClick={(e) => {
                                  const input = (e.currentTarget.parentElement?.querySelector('input[type="date"]') as HTMLInputElement);
                                  try {
                                    input?.showPicker?.();
                                  } catch (err) {
                                    input?.focus();
                                  }
                                }}
                                className="absolute left-2.5 text-amber-600 hover:text-amber-700 p-0.5 hover:bg-amber-50 rounded transition-transform hover:scale-110 active:scale-95 cursor-pointer z-10"
                                title="Klik untuk membuka kalender otomatis"
                              >
                                <Calendar className="w-4 h-4" />
                              </button>
                              <input
                                type="date"
                                required
                                value={row.etaDateTime}
                                onClick={(e) => {
                                  try {
                                    (e.currentTarget as HTMLInputElement).showPicker?.();
                                  } catch (err) {}
                                }}
                                onChange={(e) => handleUpdateMultiRow(row.id, 'etaDateTime', e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-lg pl-9 pr-2.5 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-amber-500 font-mono-num cursor-pointer"
                              />
                            </div>
                          </div>

                          <div className="md:col-span-3">
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Estimasi Berat Muatan (Kg) *
                            </label>
                            <input
                              type="number"
                              min={1}
                              required
                              value={row.estimatedTonnage}
                              onChange={(e) => handleUpdateMultiRow(row.id, 'estimatedTonnage', e.target.value)}
                              placeholder="Contoh: 28201"
                              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-amber-500 font-mono-num"
                            />
                          </div>

                          <div className="md:col-span-2">
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Estimasi Rit / Truk
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={row.estimatedTruckCount}
                              onChange={(e) => handleUpdateMultiRow(row.id, 'estimatedTruckCount', Number(e.target.value))}
                              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-amber-500 font-mono-num"
                            />
                          </div>

                          <div className="md:col-span-4">
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Keterangan Pengiriman
                            </label>
                            <input
                              type="text"
                              placeholder="Catatan / keterangan pengiriman (opsional)"
                              value={row.remarks}
                              onChange={(e) => handleUpdateMultiRow(row.id, 'remarks', e.target.value.toUpperCase())}
                              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 uppercase"
                            />
                          </div>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
            </div>

            {/* Sticky Full-Width Footer Summary & Actions */}
            <div className="shrink-0 bg-slate-50 border-t border-slate-200 px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                <div>
                  <span className="text-slate-600">Total Jadwal Baru: </span>
                  <strong className="text-slate-900 font-mono-num font-bold">{multiRows.length} Rit</strong>
                  <span className="text-slate-500 text-[11px] ml-2">
                    (Estimasi tersedia: <strong className="text-amber-800 font-mono-num font-bold">{multiRows.length}/{maxSchedulableRits} Rit</strong>)
                  </span>
                </div>

                <div>
                  <span className="text-slate-600">Total Muatan: </span>
                  <strong className="text-emerald-800 font-mono-num font-bold">
                    {draftScheduledKg.toLocaleString('id-ID')} Kg
                  </strong>
                </div>

                <div>
                  <span className="text-slate-600">Saldo Sisa Kuota: </span>
                  <strong className={`font-mono-num font-bold ${poLiveRemainingKg < STANDARD_RIT_KG ? 'text-rose-700' : 'text-sky-800'}`}>
                    {poLiveRemainingKg.toLocaleString('id-ID')} Kg (Est. {poLiveRemainingRits} Rit)
                  </strong>
                </div>
              </div>

              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg transition-colors border border-slate-300 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    isSchedulingBlocked ||
                    multiRows.length === 0 ||
                    draftScheduledKg > poBaseAvailableKg
                  }
                  className={`px-5 py-2 font-bold text-xs rounded-lg transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer ${
                    isSchedulingBlocked ||
                    multiRows.length === 0 ||
                    draftScheduledKg > poBaseAvailableKg
                      ? 'bg-slate-200 text-slate-400 cursor-not-allowed border border-slate-300'
                      : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                  }`}
                >
                  {!hasSelectedPo ? (
                    <>
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      <span>Pilih PO Vendor Terlebih Dahulu</span>
                    </>
                  ) : isPoClosedByMinQuota ? (
                    <>
                      <AlertTriangle className="w-4 h-4 text-rose-500" />
                      <span>PO Close (&lt; 33 Ton) — Tidak Dapat Ditambahkan</span>
                    </>
                  ) : isAllQuotaScheduled ? (
                    <>
                      <AlertTriangle className="w-4 h-4 text-rose-500" />
                      <span>Semua Kuota Sudah Terjadwal (&lt; 33 Ton)</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>Simpan {multiRows.length} Jadwal Pengiriman</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ===================== MODAL REVISI JADWAL PENGIRIMAN ===================== */}
      {editingSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-3xl w-full p-5 sm:p-7 shadow-2xl my-4 flex flex-col max-h-[94vh] overflow-y-auto">
            {/* Header */}
            <div className="flex justify-between items-center pb-3.5 border-b border-slate-800 mb-5 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/20">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white tracking-tight">
                    Revisi Jadwal Pengiriman
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-400">
                    Revisi estimasi berat muatan atau jadwal ID <strong className="text-amber-400 font-mono-num">{editingSchedule.id}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingSchedule(null)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveEditSchedule} className="space-y-5">
              {editError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs sm:text-sm font-semibold text-rose-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}
              {/* Sync Notice Badge */}
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-emerald-950/40 border border-emerald-800/60 text-emerald-300 text-xs sm:text-sm">
                <FileSpreadsheet className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>
                  Perubahan data jadwal otomatis tersimpan dan disinkronkan ke <strong>Google Sheets</strong> (tab <em>JADWAL_KEDATANGAN</em>).
                </span>
              </div>

              {/* Info PO & Revisi Vendor (Hanya Vendor dengan Sisa Kuota PO) */}
              {(() => {
                const eligibleEditPos = getEligibleEditPoOptions(editingSchedule);
                const selectedEditPoOption = eligibleEditPos.find(
                  (item) => item.po.id === editScheduleData.poId
                );
                const selectedEditPo =
                  selectedEditPoOption?.po ||
                  purchaseOrders.find((p) => p.id === editScheduleData.poId);
                const activePoNumberDisplay =
                  selectedEditPo?.poNumber || editingSchedule.poNumber;
                const activeSupplierDisplay =
                  selectedEditPo?.supplierName || editingSchedule.supplierName;
                const supplierColor = getSupplierColor(activeSupplierDisplay);
                const matchedCurrentPo = purchaseOrders.find(
                  (p) =>
                    p.id === editingSchedule.poId ||
                    (Boolean(editingSchedule.poNumber) &&
                      p.poNumber.trim().toUpperCase() ===
                        editingSchedule.poNumber.trim().toUpperCase())
                );
                const currentCanonicalPoId =
                  matchedCurrentPo?.id || editingSchedule.poId;
                const isCurrentPoEligible = eligibleEditPos.some(
                  (item) => item.po.id === currentCanonicalPoId
                );
                const isPoChanged = Boolean(
                  selectedEditPo && selectedEditPo.id !== currentCanonicalPoId
                );
                const isEditPoLockedByProgress =
                  Boolean(getLinkedTransaction(editingSchedule)) ||
                  OPERATIONAL_PROGRESS_STATUSES.has(
                    getEffectiveScheduleStatus(editingSchedule)
                  );

                return (
                  <div className="bg-slate-950/70 p-4 rounded-xl border border-slate-800 text-xs sm:text-sm space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <span className="text-slate-400 block text-xs">Nomor PO:</span>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="font-bold text-amber-400 font-mono-num text-sm sm:text-base">
                            {activePoNumberDisplay}
                          </span>
                          {selectedEditPoOption && (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold font-mono-num">
                              Sisa Kuota: {selectedEditPoOption.availKg.toLocaleString('id-ID')} Kg
                            </span>
                          )}
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-xs">Supplier:</span>
                        <span
                          className={`inline-flex items-center gap-1.5 mt-0.5 px-2 py-0.5 rounded-md border font-bold text-xs sm:text-sm max-w-full ${supplierColor.tableBadge}`}
                        >
                          <span className={`w-2 h-2 rounded-full shrink-0 ${supplierColor.dot}`} />
                          <span className="truncate">{activeSupplierDisplay}</span>
                        </span>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-slate-200 space-y-1.5">
                      <label
                        htmlFor="edit-schedule-vendor-select"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Revisi Nama Vendor / PO (Hanya Vendor yang Masih Memiliki Kuota PO)
                      </label>
                      {isEditPoLockedByProgress ? (
                        <div className="px-3 py-2 rounded-lg bg-slate-100 border border-slate-300 text-xs text-slate-600 font-medium">
                          Vendor &amp; PO terkunci karena jadwal ini sudah masuk proses check-in / operasional timbangan.
                        </div>
                      ) : editScheduleData.isLocked ? (
                        <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 font-medium flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>Vendor &amp; PO terkunci. Nonaktifkan centang kunci di bawah jika ingin mengganti vendor/PO.</span>
                        </div>
                      ) : (
                        <>
                          <select
                            id="edit-schedule-vendor-select"
                            value={editScheduleData.poId}
                            onChange={(e) => {
                              setEditError(null);
                              setEditScheduleData({
                                ...editScheduleData,
                                poId: e.target.value,
                              });
                            }}
                            className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-amber-500 cursor-pointer"
                          >
                            {!isCurrentPoEligible && (
                              <option value={currentCanonicalPoId}>
                                [Pertahankan Data Saat Ini · Kuota PO Habis] {editingSchedule.supplierName} — PO {editingSchedule.poNumber}
                              </option>
                            )}
                            {eligibleEditPos.map((item) => (
                              <option key={item.po.id} value={item.po.id}>
                                {item.po.supplierName} — PO {item.po.poNumber} (Sisa Kuota: {item.availKg.toLocaleString('id-ID')} Kg · Est. {item.estRits} Rit)
                              </option>
                            ))}
                          </select>

                          {eligibleEditPos.length === 0 ? (
                            <p className="text-[11px] font-medium text-amber-700">
                              Tidak ada vendor yang masih memiliki sisa kuota PO tersedia (&ge; 33.000 Kg).
                            </p>
                          ) : isPoChanged && selectedEditPo ? (
                            <p className="text-[11px] font-semibold text-blue-700">
                              Vendor &amp; PO akan direvisi dari <strong>{editingSchedule.supplierName}</strong> ({editingSchedule.poNumber}) ke <strong>{selectedEditPo.supplierName}</strong> ({selectedEditPo.poNumber}).
                            </p>
                          ) : (
                            <p className="text-[11px] text-slate-500">
                              Hanya menampilkan {eligibleEditPos.length} vendor/PO yang masih memiliki sisa kuota PO. Vendor yang kuotanya sudah habis tidak dimasukkan ke pilihan.
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Editable Fields */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Estimasi Berat Muatan (Kg) <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={editScheduleData.estimatedTonnage}
                      onChange={(e) => {
                        let val = e.target.value;
                        if (val.length > 1 && val.startsWith('0') && !val.startsWith('0.')) {
                          val = val.replace(/^0+/, '');
                        }
                        setEditScheduleData({ ...editScheduleData, estimatedTonnage: val });
                      }}
                      placeholder="Contoh: 28201"
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-amber-400 font-bold focus:outline-none focus:border-amber-500 font-mono-num"
                    />
                    <span className="text-[11px] text-slate-500 mt-1 block">
                      {editScheduleData.estimatedTonnage && Number(editScheduleData.estimatedTonnage) > 0
                        ? `Setara dengan ${(Number(editScheduleData.estimatedTonnage) / 1000).toFixed(2)} Ton`
                        : 'Masukkan berat muatan batubara dalam satuan Kilogram'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Estimasi Ritase / Armada
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={editScheduleData.estimatedTruckCount}
                      onChange={(e) => setEditScheduleData({ ...editScheduleData, estimatedTruckCount: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 font-mono-num"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Tanggal Estimasi Tiba (ETA) <span className="text-rose-600">*</span>
                    </label>
                    <div className="relative flex items-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          const input = (e.currentTarget.parentElement?.querySelector('input[type="date"]') as HTMLInputElement);
                          try {
                            input?.showPicker?.();
                          } catch (err) {
                            input?.focus();
                          }
                        }}
                        className="absolute left-3 text-amber-600 hover:text-amber-700 p-0.5 hover:bg-amber-50 rounded transition-transform hover:scale-110 active:scale-95 cursor-pointer z-10"
                        title="Klik untuk membuka kalender otomatis"
                      >
                        <Calendar className="w-4 h-4" />
                      </button>
                      <input
                        type="date"
                        required
                        value={editScheduleData.etaDateTime}
                        onClick={(e) => {
                          try {
                            (e.currentTarget as HTMLInputElement).showPicker?.();
                          } catch (err) {}
                        }}
                        onChange={(e) => setEditScheduleData({ ...editScheduleData, etaDateTime: e.target.value })}
                        className="w-full bg-white border border-slate-300 rounded-lg pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-amber-500 font-mono-num cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Status Kedatangan
                    </label>
                    <select
                      value={editScheduleData.status}
                      onChange={(e) => setEditScheduleData({ ...editScheduleData, status: e.target.value as ArrivalSchedule['status'] })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500 font-semibold"
                    >
                      <option value="ON_WAY">On Progress (ON_WAY)</option>
                      <option value="SCHEDULED">Wait Progress (SCHEDULED)</option>
                      <option value="ARRIVED_GATE">Tiba di Pos Security (ARRIVED_GATE)</option>
                      <option value="TIMBANG_MASUK">Timbang Masuk / Gross (TIMBANG_MASUK)</option>
                      <option value="BONGKAR">Bongkar di Stockpile (BONGKAR)</option>
                      <option value="TIMBANG_KELUAR">Timbang Keluar / Tare (TIMBANG_KELUAR)</option>
                      <option value="GATE_OUT">Menunggu Gate Out (GATE_OUT)</option>
                      <option value="COMPLETED">Selesai / Keluar Pabrik (COMPLETED)</option>
                      <option value="OVERDUE">Lewat Jadwal / Terlambat (OVERDUE)</option>
                      <option value="CANCELLED">Batal Pengiriman / No-Show (CANCELLED)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Keterangan / Catatan Tambahan
                  </label>
                  <input
                    type="text"
                    value={editScheduleData.remarks}
                    onChange={(e) => setEditScheduleData({ ...editScheduleData, remarks: e.target.value })}
                    placeholder="Contoh: Pengiriman rit ke-1 atau instruksi khusus..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-emerald-300 bg-emerald-50 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editScheduleData.isLocked}
                    onChange={(e) =>
                      setEditScheduleData({ ...editScheduleData, isLocked: e.target.checked })
                    }
                    className="mt-0.5 w-4 h-4 accent-emerald-600 rounded cursor-pointer shrink-0"
                  />
                  <span className="text-xs text-emerald-950 leading-snug">
                    <span className="font-bold flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5 text-emerald-700" />
                      Kunci data jadwal ini
                    </span>
                    <span className="text-emerald-800">
                      Nama supplier, PO, tanggal ETA, berat, dan keterangan tidak akan diubah oleh normalisasi otomatis, perubahan PO, atau tarikan data lama.
                    </span>
                  </span>
                </label>
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-800">
                {onDeleteSchedule && (
                  <button
                    type="button"
                    onClick={() => setDeletingSchedule(editingSchedule)}
                    className="mr-auto px-4 py-2.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 border border-rose-500/30 rounded-lg text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Hapus Jadwal (Kembalikan Kuota)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingSchedule(null)}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-sky-500 hover:bg-sky-600 text-slate-950 font-bold text-xs sm:text-sm rounded-lg transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                  <span>Simpan Revisi &amp; Sinkronkan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================== MODAL RINCIAN DATA JADWAL ===================== */}
      {detailSchedule && (() => {
        const badge = getScheduleStatusBadge(detailSchedule);
        const linkedTx = getLinkedTransaction(detailSchedule);
        const matchedPo = purchaseOrders.find(
          (p) =>
            p.id === detailSchedule.poId ||
            (Boolean(detailSchedule.poNumber) &&
              p.poNumber.trim().toUpperCase() === detailSchedule.poNumber.trim().toUpperCase())
        );
        const poSeq = poSequenceMap.get(detailSchedule.id);
        const poIndex = poSeq ? poSeq.index : 0;
        const poTotal = poSeq ? poSeq.total : 1;
        const wkInfo = getScheduleWeekMeta(detailSchedule.etaDateTime);
        const isTodayEta = isScheduleEtaToday(detailSchedule);
        const isOverdue = isScheduleOverdue(detailSchedule);
        const supplierColor = getSupplierColor(detailSchedule.supplierName);
        const matchedPoSummary = matchedPo
          ? computePoOperationalSummary(matchedPo, schedules, transactions)
          : null;
        const poRemaining = matchedPoSummary ? matchedPoSummary.remainingKg : null;

        return (
          <div
            className="fixed inset-0 z-[55] flex items-center justify-center bg-black/65 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
            onClick={() => setDetailSchedule(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              className="bg-white border border-slate-300 rounded-2xl max-w-3xl w-full shadow-2xl my-4 flex flex-col max-h-[92vh] overflow-hidden text-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-xl bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                    <Eye className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                        Rincian Data Jadwal Pengiriman
                      </h3>
                      <span className={`px-2 py-0.5 text-[11px] rounded border ${badge.badgeStyle}`}>
                        {badge.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-600 font-mono-num">
                      <span className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-bold text-slate-800">
                        {detailSchedule.id}
                      </span>
                      <span>·</span>
                      <span className="font-bold text-amber-800">
                        PO {detailSchedule.poNumber} (#{poIndex >= 0 ? poIndex + 1 : 1}/{poTotal})
                      </span>
                      {wkInfo && (
                        <>
                          <span>·</span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-900 font-bold">
                            Week {wkInfo.weekNumber}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailSchedule(null)}
                  className="text-slate-500 hover:text-slate-800 p-1.5 rounded-lg hover:bg-slate-200/70 transition-colors cursor-pointer"
                  title="Tutup rincian"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Content */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
                {/* Section 1: Informasi Jadwal & PO */}
                <div className="space-y-3">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-amber-600" />
                    <span>Informasi Jadwal &amp; Purchase Order (PO)</span>
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <div className="sm:col-span-2 lg:col-span-2">
                      <div className="text-[11px] text-slate-500 font-medium mb-1">Vendor / Supplier</div>
                      <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-bold text-xs ${supplierColor.tableBadge}`}>
                        <Building2 className={`w-3.5 h-3.5 shrink-0 ${supplierColor.tableIcon}`} />
                        <span>{detailSchedule.supplierName}</span>
                        {matchedPo?.supplierCode && (
                          <span className="font-mono-num text-[10px] uppercase opacity-80">
                            ({matchedPo.supplierCode.toUpperCase()})
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500 font-medium mb-1">Tanggal Estimasi Tiba (ETA)</div>
                      <div className="font-mono-num font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                        <span>{formatDateOnly(detailSchedule.etaDateTime)}</span>
                        {isTodayEta && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] font-extrabold uppercase">
                            Hari Ini
                          </span>
                        )}
                        {isOverdue && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                            Overdue
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500 font-medium mb-0.5">Estimasi Muatan</div>
                      <div className="font-mono-num font-bold text-emerald-800 text-sm">
                        {Number(detailSchedule.estimatedTonnage || 0).toLocaleString('id-ID')} Kg
                        <span className="text-xs font-semibold text-slate-500 ml-1.5">
                          ({(Number(detailSchedule.estimatedTonnage || 0) / 1000).toFixed(2)} Ton)
                        </span>
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500 font-medium mb-0.5">Estimasi Armada</div>
                      <div className="font-mono-num font-bold text-slate-900">
                        {detailSchedule.estimatedTruckCount || 1} Armada
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500 font-medium mb-0.5">Periode Minggu</div>
                      <div className="font-semibold text-slate-800">
                        {wkInfo ? wkInfo.fullLabel : '-'}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500 font-medium mb-0.5">Asal Tambang / Pit</div>
                      <div className="font-semibold text-slate-800">
                        {detailSchedule.originMine || '-'}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500 font-medium mb-0.5">Stockpile Tujuan PO</div>
                      <div className="font-semibold text-slate-800">
                        {matchedPo?.destinationStockpile || '-'}
                      </div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500 font-medium mb-0.5">Status PO</div>
                      <div className="font-bold text-slate-800">
                        {matchedPo ? matchedPo.status : '-'}
                      </div>
                    </div>

                    <div className="sm:col-span-2 lg:col-span-3 pt-2 border-t border-slate-200">
                      <div className="text-[11px] text-slate-500 font-medium mb-0.5">Keterangan / Catatan Jadwal</div>
                      <div className="font-medium text-slate-900 bg-white border border-slate-200 rounded-lg px-3 py-2">
                        {detailSchedule.remarks || '-'}
                      </div>
                    </div>

                    {matchedPo && (
                      <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200 font-mono-num">
                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                          <div className="text-[10px] font-sans text-slate-500">Target Kuota PO</div>
                          <div className="font-bold text-slate-900">
                            {Number(matchedPo.targetTonnage || 0).toLocaleString('id-ID')} Kg
                          </div>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                          <div className="text-[10px] font-sans text-slate-500">Sudah Diterima PO</div>
                          <div className="font-bold text-emerald-700">
                            {Math.round(matchedPoSummary?.actualNettoKg ?? 0).toLocaleString('id-ID')} Kg
                          </div>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                          <div className="text-[10px] font-sans text-slate-500">Sisa Kuota PO</div>
                          <div className="font-bold text-amber-800">
                            {(poRemaining ?? 0).toLocaleString('id-ID')} Kg
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 2: Realisasi Operasional Lapangan */}
                <div className="space-y-3">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-sky-600" />
                    <span>Realisasi Operasional &amp; Timbangan Lapangan</span>
                  </h4>

                  {linkedTx ? (
                    <div className="bg-sky-50/50 border border-sky-200 rounded-xl p-4 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        <div>
                          <div className="text-[11px] text-slate-500 font-medium mb-0.5">No. Tiket &amp; Antrean</div>
                          <div className="font-mono-num font-bold text-slate-900">
                            {linkedTx.ticketNumber} · Antrean {linkedTx.queueNumber || '-'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 font-medium mb-0.5">No. Polisi &amp; Transporter</div>
                          <div className="font-bold text-slate-900">
                            <span className="font-mono-num">{linkedTx.vehiclePlate}</span>
                            {linkedTx.transporterName && (
                              <span className="text-slate-600 font-medium"> · {linkedTx.transporterName}</span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 font-medium mb-0.5">Driver &amp; No. Handphone</div>
                          <div className="font-semibold text-slate-900">
                            {linkedTx.driverName || '-'}
                            {linkedTx.driverPhone && (
                              <span className="block font-mono-num text-[11px] text-slate-600">
                                {linkedTx.driverPhone}
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 font-medium mb-0.5">No. Surat Jalan</div>
                          <div className="font-mono-num font-semibold text-slate-900">
                            {linkedTx.suratJalanNumber || '-'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 font-medium mb-0.5">Berat Surat Jalan</div>
                          <div className="font-mono-num font-bold text-slate-900">
                            {Number(linkedTx.suratJalanWeight || 0).toLocaleString('id-ID')} Kg
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 font-medium mb-0.5">Stockpile Penempatan</div>
                          <div className="font-semibold text-slate-900">
                            {linkedTx.unloadingStockpile || linkedTx.assignedStockpile || '-'}
                          </div>
                        </div>
                      </div>

                      {/* Timbangan Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-sky-200 font-mono-num">
                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                          <div className="text-[10px] font-sans text-slate-500">Timbang Gross</div>
                          <div className="font-bold text-slate-900">
                            {linkedTx.grossWeight > 0 ? `${linkedTx.grossWeight.toLocaleString('id-ID')} Kg` : '-'}
                          </div>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                          <div className="text-[10px] font-sans text-slate-500">Timbang Tare</div>
                          <div className="font-bold text-slate-900">
                            {linkedTx.tareWeight > 0 ? `${linkedTx.tareWeight.toLocaleString('id-ID')} Kg` : '-'}
                          </div>
                        </div>
                        <div className="bg-white border border-emerald-200 rounded-lg px-3 py-2">
                          <div className="text-[10px] font-sans text-slate-500">Berat Netto</div>
                          <div className="font-bold text-emerald-700">
                            {linkedTx.nettoWeight > 0
                              ? `${linkedTx.nettoWeight.toLocaleString('id-ID')} Kg (${linkedTx.nettoTons.toFixed(2)} T)`
                              : '-'}
                          </div>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                          <div className="text-[10px] font-sans text-slate-500">Selisih vs SJ</div>
                          <div className={`font-bold ${linkedTx.weightDifference < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                            {linkedTx.nettoWeight > 0
                              ? `${linkedTx.weightDifference > 0 ? '+' : ''}${linkedTx.weightDifference.toLocaleString('id-ID')} Kg`
                              : '-'}
                          </div>
                        </div>
                      </div>

                      {/* QC Info (if available) */}
                      {(linkedTx.qcStatus || linkedTx.labResults) && (
                        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-sky-200 text-[11px]">
                          <span className="font-bold text-slate-700">Hasil QC Lab:</span>
                          {linkedTx.qcStatus && (
                            <span className="px-2 py-0.5 rounded bg-white border border-slate-300 font-bold text-slate-800">
                              {linkedTx.qcStatus}
                            </span>
                          )}
                          {linkedTx.labResults && (
                            <span className="font-mono-num text-slate-700">
                              Kalori GAR: <strong>{linkedTx.labResults.calorieGAR} kcal/kg</strong> · TM:{' '}
                              <strong>{linkedTx.labResults.totalMoisture}%</strong> · Ash:{' '}
                              <strong>{linkedTx.labResults.ashContent}%</strong> · Sulfur:{' '}
                              <strong>{linkedTx.labResults.totalSulfur}%</strong>
                            </span>
                          )}
                        </div>
                      )}

                      {/* Operational Timestamps */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-sky-200 text-[11px]">
                        <div>
                          <span className="text-slate-500 block">Gate In (Security):</span>
                          <span className="font-mono-num font-semibold text-slate-800">
                            {formatDateTimeDisplay(linkedTx.gateInTime)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Timbang Masuk:</span>
                          <span className="font-mono-num font-semibold text-slate-800">
                            {formatDateTimeDisplay(linkedTx.weighInTime)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">QC &amp; Sampling:</span>
                          <span className="font-mono-num font-semibold text-slate-800">
                            {formatDateTimeDisplay(linkedTx.qcTime)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Selesai Bongkar:</span>
                          <span className="font-mono-num font-semibold text-slate-800">
                            {formatDateTimeDisplay(linkedTx.unloadingEndTime || linkedTx.unloadingStartTime)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Timbang Keluar:</span>
                          <span className="font-mono-num font-semibold text-slate-800">
                            {formatDateTimeDisplay(linkedTx.weighOutTime)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Gate Out (Selesai):</span>
                          <span className="font-mono-num font-semibold text-slate-800">
                            {formatDateTimeDisplay(linkedTx.gateOutTime)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-slate-600 flex items-center gap-2.5">
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        Armada pada jadwal ini belum melakukan check-in di Pos Security, sehingga data realisasi timbangan dan surat jalan belum tersedia.
                      </span>
                    </div>
                  )}
                </div>

                {/* Metadata Footer Info */}
                {(detailSchedule.createdAt || detailSchedule.updatedAt || detailSchedule.createdBy) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-2 border-t border-slate-200">
                    {detailSchedule.createdAt && (
                      <span>
                        Dibuat: <strong className="font-mono-num text-slate-700">{formatDateTimeDisplay(detailSchedule.createdAt)}</strong>
                      </span>
                    )}
                    {detailSchedule.updatedAt && (
                      <span>
                        Diperbarui: <strong className="font-mono-num text-slate-700">{formatDateTimeDisplay(detailSchedule.updatedAt)}</strong>
                      </span>
                    )}
                    {detailSchedule.createdBy && (
                      <span>
                        Oleh: <strong className="text-slate-700">{detailSchedule.createdBy}</strong>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50 shrink-0">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailSchedule;
                      setDetailSchedule(null);
                      handleOpenEditSchedule(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 font-semibold text-xs rounded-lg transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Revisi Jadwal</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailSchedule(null)}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ===================== MODAL KONFIRMASI HAPUS JADWAL ===================== */}
      {deletingSchedule && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 backdrop-blur-xs p-3">
          <div
            role="dialog"
            aria-modal="true"
            className="bg-white border border-rose-200 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-slate-900"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center border border-rose-200 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Hapus Jadwal Pengiriman?</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Kuota slot PO akan dikembalikan setelah jadwal dihapus.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-600">ID Jadwal:</span>
                <span className="font-bold font-mono-num text-slate-900">{deletingSchedule.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Nomor PO:</span>
                <span className="font-bold font-mono-num text-amber-700">{deletingSchedule.poNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Supplier:</span>
                <span className="font-semibold text-slate-900">{deletingSchedule.supplierName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Estimasi Berat:</span>
                <span className="font-mono-num text-emerald-700 font-bold">
                  {Number(deletingSchedule.estimatedTonnage).toLocaleString('id-ID')} Kg
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setDeletingSchedule(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onDeleteSchedule) {
                    onDeleteSchedule(deletingSchedule.id);
                  }
                  if (editingSchedule?.id === deletingSchedule.id) {
                    setEditingSchedule(null);
                  }
                  setDeletingSchedule(null);
                }}
                className="px-4 py-2 bg-rose-100 hover:bg-rose-200 text-rose-900 border border-rose-300 font-bold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Ya, Hapus Jadwal</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
